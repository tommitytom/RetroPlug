#!/usr/bin/env node
// Emits the contract modules as declarations, with a tsconfig a pack extends to typecheck its halves
// (docs/downloadable-packs-part3c-plan.md, "The declarations are generated").
//
//   node tools/build-contract-types.mjs <outDir> [--types-root <dir>] [--react <dir>] [--zod <dir>]
//                                       [--emit-react <dir>] [--emit-zod <dir>]
//
// The union of SHELL_IMPORTS, UI_IMPORTS, CLI_UI_IMPORTS, PACK_IMPORTS, PACK_BUNDLED and NODE_API
// (packages/retroplug/scripts/lib/contracts.mjs) is mapped to source files through each owning package's `exports`,
// and the root's `typescript-5` emits their `.d.ts` into <outDir> with the repo as rootDir (the UI runtime's source is
// in the program, so nothing narrower holds every file). A pack bundles the last two lists and still typechecks them:
// the SDK ships their source for the bundle and their declarations for the check. tsc does not emit `.d.ts` inputs,
// so runtime.d.ts and lvgljs-ui.d.ts are copied, and cli/sdk-types.d.ts is copied as the `retroplug-cli` module.
// <outDir>/tsconfig.json maps every specifier to its declaration.
//
// React's and zod's types are not emitted: the tsconfig maps `react`, `react/jsx-runtime` and `zod` to
// `<types-root>/@types/react` and `<types-root>/zod`. The default types root is `<outDir>/../node_modules`, where the
// SDK installs them; `--types-root` names another node_modules directory, and `--react` / `--zod` name either package's
// directory directly (the in-tree proof points them at this repo's copies). `--emit-react` / `--emit-zod` name the
// copies tsc reads during the emit alone, for a stage whose tsconfig names directories not installed yet.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync,
  writeFileSync }
  from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const require = createRequire(import.meta.url);

const posix = (p) => p.split("\\").join("/");

/** Every workspace package's directory by name. */
function workspacePackages() {
  const byName = new Map();
  for (const entry of readdirSync(join(ROOT, "packages"), { withFileTypes: true })) {
    const file = join(ROOT, "packages", entry.name, "package.json");
    if (!entry.isDirectory() || !existsSync(file)) continue;
    const manifest = JSON.parse(readFileSync(file, "utf8"));
    if (manifest.name) byName.set(manifest.name, { dir: join(ROOT, "packages", entry.name), manifest });
  }
  return byName;
}

/** The source file (absolute) a contract specifier names, through its package's `exports`. */
function sourceOf(specifier, packages) {
  const parts = specifier.split("/");
  const name = parts.slice(0, 2).join("/");
  const subpath = parts.length > 2 ? `./${parts.slice(2).join("/")}` : ".";
  const pkg = packages.get(name);
  if (!pkg) throw new Error(`build-contract-types: no workspace package ${name} (for ${specifier})`);
  const target = pkg.manifest.exports?.[subpath];
  if (typeof target !== "string") {
    throw new Error(`build-contract-types: ${name} has no string export "${subpath}" (for ${specifier})`);
  }
  return join(pkg.dir, target);
}

/** The declaration path (under the output directory, relative to it) a source file emits to. */
function declarationOf(source) {
  return posix(relative(ROOT, source)).replace(/\.tsx?$/, ".d.ts");
}

function declarationsUnder(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...declarationsUnder(path));
    else if (entry.name.endsWith(".d.ts")) found.push(path);
  }
  return found;
}

/** Fails when an emitted declaration imports a relative file that is not inside `outDir`, or a bare specifier that is
 *  not a `paths` key: skipLibCheck would let either through as `any`. Returns the number of files scanned. */
export function checkEmittedImports(outDir, paths) {
  const problems = [];
  const files = declarationsUnder(outDir);
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g)) {
      const spec = m[1];
      if (spec.startsWith(".")) {
        const base = resolve(dirname(file), spec);
        const ok = [base, `${base}.d.ts`, join(base, "index.d.ts"), base.replace(/\.js$/, ".d.ts")]
          .some((c) => c.startsWith(outDir) && existsSync(c) && !statSync(c).isDirectory());
        if (!ok) problems.push(`${relative(outDir, file)}: ${spec} resolves to no file in the output`);
      } else if (!(spec in paths)) {
        problems.push(`${relative(outDir, file)}: ${spec} is not a contract or a mapped library`);
      }
    }
  }
  if (problems.length) throw new Error(`build-contract-types: the emitted declarations are not closed\n${problems.join("\n")}`);
  return files.length;
}

export async function buildContractTypes({ outDir, typesRoot, react, zod, emitReact, emitZod }) {
  outDir = resolve(outDir);
  typesRoot ??= join(outDir, "..", "node_modules");
  react ??= join(typesRoot, "@types", "react");
  zod ??= join(typesRoot, "zod");
  // What tsc reads while it emits, when the directories the tsconfig names are not installed yet (the SDK's stage runs
  // this before npm installs them): this repo's copies, which only the emit sees.
  emitReact ??= react;
  emitZod ??= zod;

  const contracts = await import(pathToFileURL(join(ROOT, "packages/retroplug/scripts/lib/contracts.mjs")).href);
  const specifiers = [...new Set(
    [...contracts.SHELL_IMPORTS, ...contracts.UI_IMPORTS, ...contracts.CLI_UI_IMPORTS, ...contracts.PACK_IMPORTS,
      ...contracts.PACK_BUNDLED, ...contracts.NODE_API].map((e) => e.specifier),
  )].sort();
  const packages = workspacePackages();
  const sources = new Map(specifiers.map((s) => [s, sourceOf(s, packages)]));

  // The output directory is emptied, so it must be none of the repo, its ancestors or the working directory.
  for (const guarded of [ROOT, process.cwd()]) {
    const r = relative(outDir, guarded);
    if (r === "" || !(r.startsWith("..") || isAbsolute(r))) {
      throw new Error(`build-contract-types: refusing to empty ${outDir}, which holds ${guarded}`);
    }
  }
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  // The program tsc emits from: the contract sources, the ambient runtime, and the stand-ins for the host modules the
  // contracts import, so the emitted files resolve the same way the shell's program does.
  const work = mkdtempSync(join(tmpdir(), "rp-contract-types-"));
  try {
    const tsconfig = {
      compilerOptions: {
        target: "ES2020", module: "ES2020", moduleResolution: "bundler", strict: true, jsx: "react-jsx",
        skipLibCheck: true, lib: ["ES2020", "ES2022.Array"], types: [], esModuleInterop: true,
        resolveJsonModule: true, declaration: true, emitDeclarationOnly: true, noEmit: false,
        rootDir: ROOT, outDir,
        baseUrl: ROOT,
        paths: {
          ...Object.fromEntries(specifiers.map((s) => [s, [sources.get(s)]])),
          "retroplug-cli": [join(ROOT, "packages/retroplug/cli/sdk-types.d.ts")],
          "react": [emitReact],
          "react/jsx-runtime": [join(emitReact, "jsx-runtime")],
          "zod": [emitZod],
          "lvgljs": [join(ROOT, "deps/dpf.js/runtime/lvgljs/index.ts")],
          "lvgljs-ui": [join(ROOT, "packages/retroplug/ui/types/lvgljs-ui.d.ts")],
        },
      },
      files: [join(ROOT, "packages/core/ts/runtime.d.ts"), ...specifiers.map((s) => sources.get(s))],
    };
    const file = join(work, "tsconfig.json");
    writeFileSync(file, JSON.stringify(tsconfig, null, 2));
    const run = spawnSync(process.execPath, [require.resolve("typescript-5/bin/tsc"), "-p", file],
      { stdio: "inherit" });
    if (run.status !== 0) throw new Error(`build-contract-types: tsc exited ${run.status}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

  // The inputs tsc does not emit.
  const copies = [
    ["packages/core/ts/runtime.d.ts", "runtime.d.ts"],
    ["packages/retroplug/ui/types/lvgljs-ui.d.ts", "lvgljs-ui.d.ts"],
    ["packages/retroplug/cli/sdk-types.d.ts", "retroplug-cli.d.ts"],
  ];
  for (const [from, to] of copies) copyFileSync(join(ROOT, from), join(outDir, to));

  const rel = (p) => {
    const r = posix(relative(outDir, resolve(p)));
    // Absolute when the paths are on different drives: kept as it is.
    return r.startsWith(".") || isAbsolute(r) ? r : `./${r}`;
  };
  const paths = {};
  for (const s of specifiers) {
    const decl = declarationOf(sources.get(s));
    if (!existsSync(join(outDir, decl))) throw new Error(`build-contract-types: tsc did not emit ${decl} (for ${s})`);
    paths[s] = [`./${decl}`];
  }
  paths["retroplug-cli"] = ["./retroplug-cli.d.ts"];
  paths["lvgljs-ui"] = ["./lvgljs-ui.d.ts"];
  paths["lvgljs"] = [`./${declarationOf(join(ROOT, "deps/dpf.js/runtime/lvgljs/index.ts"))}`];
  paths["react"] = [rel(react)];
  paths["react/jsx-runtime"] = [rel(join(react, "jsx-runtime"))];
  paths["zod"] = [rel(zod)];
  if (!existsSync(join(outDir, paths["lvgljs"][0]))) {
    throw new Error(`build-contract-types: tsc did not emit ${paths["lvgljs"][0]}`);
  }

  checkEmittedImports(outDir, paths);

  const out = {
    compilerOptions: {
      target: "ES2020", module: "ES2020", moduleResolution: "bundler", jsx: "react-jsx", strict: true,
      // The emitted configFields.d.ts fails lib checking under 5.7.
      skipLibCheck: true, esModuleInterop: true, lib: ["ES2020", "ES2022.Array"], types: [], noEmit: true, paths,
    },
    files: ["./runtime.d.ts"],
  };
  writeFileSync(join(outDir, "tsconfig.json"), `${JSON.stringify(out, null, 2)}\n`);
  return { outDir, specifiers };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opts = {};
  let outDir;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--types-root") opts.typesRoot = resolve(args[++i]);
    else if (a === "--react") opts.react = resolve(args[++i]);
    else if (a === "--zod") opts.zod = resolve(args[++i]);
    else if (a === "--emit-react") opts.emitReact = resolve(args[++i]);
    else if (a === "--emit-zod") opts.emitZod = resolve(args[++i]);
    else if (a.startsWith("-")) throw new Error(`build-contract-types: unknown option ${a}`);
    else outDir = a;
  }
  if (!outDir) {
    console.error("usage: build-contract-types.mjs <outDir> [--types-root <dir>] [--react <dir>] [--zod <dir>]\n" +
      "  [--emit-react <dir>] [--emit-zod <dir>]");
    process.exit(2);
  }
  const { specifiers } = await buildContractTypes({ outDir, ...opts });
  console.log(`build-contract-types: ${specifiers.length} contract modules into ${resolve(outDir)}`);
}
