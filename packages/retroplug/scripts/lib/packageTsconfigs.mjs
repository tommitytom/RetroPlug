// The generated typecheck configs' text: the shell program's paths (the desktop list's run) and a product's own program
// over its tree, from the product's model (lib/packageManifests.mjs).
import { existsSync, readdirSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { exportEntries, HOST_CONFIG, isObject, readJson } from "./packageManifests.mjs";

/** Every workspace package's published module, as a `paths` entry resolved from `fromDir`: a product's tree is not
 *  under the shell, so it has no node_modules of its own to resolve `@retroplug/*` through, and a symlink to the
 *  shell's would be a platform's business (Windows needs a privilege for one). The map is complete for the tree
 *  because it is built from the manifests: every export key a package publishes, mapped to the file the manifest
 *  publishes there. */
function workspacePathEntries(root, fromDir) {
  const entries = [];
  const dir = join(root, "packages");
  for (const name of readdirSync(dir).sort()) {
    const manifestPath = join(dir, name, "package.json");
    if (!existsSync(manifestPath)) continue;
    const manifest = readJson(manifestPath);
    if (typeof manifest.name !== "string" || !manifest.name.startsWith(`@retroplug/`)) continue;
    for (const { key, target } of exportEntries(manifest)) {
      if (typeof target !== "string" || !target.endsWith(".ts")) continue;
      const specifierName = key === "." ? manifest.name : `${manifest.name}/${key.replace(/^\.\//, "")}`;
      const file = relative(fromDir, join(dir, name, target)).split(/[\\/]/).join("/");
      entries.push({
        specifier: specifierName,
        target: file.startsWith(".") || isAbsolute(file) ? file : `./${file}`,
      });
    }
  }
  return entries;
}

/** The shell's host modules and aliases as `paths` entries resolved from `fromDir`, so a product's tree resolves them
 *  to the same files the shell's program does. */
function shellPathEntries(shellDir, hostList, fromDir) {
  const entries = [];
  for (const entry of hostList) {
    if (typeof entry.types !== "string" || entry.types === "") continue;
    const file = relative(fromDir, join(shellDir, entry.types)).split(/[\\/]/).join("/");
    entries.push({
      specifier: entry.module,
      target: file.startsWith(".") || isAbsolute(file) ? file : `./${file}`,
    });
  }
  for (const [specifier, targets] of Object.entries(shellAliases(shellDir))) {
    entries.push({
      specifier,
      target: targets
        .map((target) => relative(fromDir, join(shellDir, target)).split(/[\\/]/).join("/"))
        .map((target) => (target.startsWith(".") || isAbsolute(target) ? target : `./${target}`)),
    });
  }
  return entries;
}

/** A non-desktop product's typecheck program, written beside its tree: it extends the shell's tsconfig (the compiler
 *  options), includes the product's generated modules, and takes its paths from a file of its own (TypeScript
 *  replaces a child's paths with the extending config's, so the shell's could not be extended and added to). The
 *  shell's own sources come in through the generated modules' relative imports, which is what checks them against
 *  this product's registries: the shell program itself still resolves generated/* to the desktop list's tree, whose
 *  shapes are the same. */
function renderProductTsconfig(shell, productDir, pathsFile) {
  const rel = (path) => relative(productDir, path).split(/[\\/]/).join("/");
  return (
    JSON.stringify(
      {
        extends: [rel(join(shell.dir, "tsconfig.json")).replace(/\.json$/, ""), `./${pathsFile}`],
        include: ["./packages"],
        // The base config's ambient globals are reached through ${configDir}, which is THIS config's directory: the
        // product's tree is not under the shell, so the file is named again from here.
        files: [rel(join(shell.dir, "..", "core", "ts", "runtime.d.ts"))],
      },
      null,
      2,
    ) + "\n"
  );
}

/** A product's `paths` file: the workspace's published modules and the shell's host modules and aliases. */
function renderProductPaths(entries) {
  const unique = [...new Map(entries.map((entry) => [entry.specifier, entry])).values()];
  return (
    JSON.stringify(
      {
        compilerOptions: {
          paths: Object.fromEntries(
            unique.map(({ specifier: spec, target }) => [spec, Array.isArray(target) ? target : [target]]),
          ),
        },
      },
      null,
      2,
    ) + "\n"
  );
}

/** The shell's own typecheck aliases (`tsconfig.aliases.json`): the paths only its program needs, which must ride in
 *  the file it extends because a child's `paths` replace the parent's rather than merging with it. `ui-harness` is the
 *  test harness alias scripts/run-ui-tests.mjs gives esbuild. */
function shellAliases(shellDir) {
  const path = join(shellDir, "tsconfig.aliases.json");
  if (!existsSync(path)) throw new Error(`the shell has no ${path}: it names the aliases its own program adds`);
  const aliases = readJson(path);
  if (!isObject(aliases)) throw new Error(`${path} is not an object of specifier: [path]`);
  for (const [specifier, targets] of Object.entries(aliases)) {
    if (!Array.isArray(targets) || targets.some((target) => typeof target !== "string" || target === "")) {
      throw new Error(`${path}: ${specifier} is not a list of paths`);
    }
  }
  return aliases;
}

/** One `paths` entry, as the generated tsconfigs spell it. */
function pathEntry(specifier, targets) {
  return `      ${JSON.stringify(specifier)}: [${targets.map((target) => JSON.stringify(target)).join(", ")}]`;
}

/** The generated typecheck paths: each host module's `types` file, resolved from the shell (where the generated config
 *  lives), so a package's tsconfig can extend it and `tsc` reads the same declaration the binary serves. */
function renderHostModules(list) {
  const typed = list.filter((entry) => typeof entry.types === "string" && entry.types !== "");
  const entries = typed.map((entry) => pathEntry(entry.module, [`./${entry.types.replaceAll("\\", "/")}`]));
  return [
    "// Generated by packages/retroplug/scripts/lib/packages.mjs from the shell's host-modules.json. Do not edit; edit",
    "// the list and rebuild. A package whose tsconfig extends this resolves a host module to the declaration file a",
    "// consumer reads, exactly as their tsconfig does.",
    "{",
    '  "compilerOptions": {',
    '    "paths": {',
    ...entries.map((entry, i) => `${entry}${i === entries.length - 1 ? "" : ","}`),
    "    }",
    "  }",
    "}",
    "",
  ].join("\n");
}

/** The shell program's own generated config: the same host modules, plus the shell's aliases. It exists because
 *  TypeScript REPLACES a child's `paths` with the extending config's rather than merging them, so the shell cannot
 *  extend the package-facing file and add its aliases beside it. */
function renderShellPaths(list, aliases) {
  const typed = list.filter((entry) => typeof entry.types === "string" && entry.types !== "");
  const entries = [
    ...typed.map((entry) => pathEntry(entry.module, [`./${entry.types.replaceAll("\\", "/")}`])),
    ...Object.entries(aliases).map(([specifier, targets]) => pathEntry(specifier, targets)),
  ];
  return [
    "// Generated by packages/retroplug/scripts/lib/packages.mjs from the shell's host-modules.json and its",
    "// tsconfig.aliases.json. Do not edit; edit those and rebuild. This is the shell program's paths: the host modules",
    "// every package resolves, and the aliases only the shell's own tests use.",
    "{",
    '  "compilerOptions": {',
    '    "paths": {',
    ...entries.map((entry, i) => `${entry}${i === entries.length - 1 ? "" : ","}`),
    "    }",
    "  }",
    "}",
    "",
  ].join("\n");
}

/** The shell's own two files, as { path, content }: the desktop list's typecheck paths are the shell program's. */
export function renderShellConfigs({ shell, hostList }) {
  return [
    { path: join(shell.dir, HOST_CONFIG), content: renderHostModules(hostList) },
    { path: join(shell.dir, "tsconfig.paths.json"), content: renderShellPaths(hostList, shellAliases(shell.dir)) },
  ];
}

/** The two files of a product's own program over the tree in `productDir`, as { path, content }. */
export function renderProductConfigs({ shell, hostList }, { root, productDir }) {
  return [
    {
      path: join(productDir, "tsconfig.json"),
      content: renderProductTsconfig(shell, productDir, "tsconfig.paths.json"),
    },
    {
      path: join(productDir, "tsconfig.paths.json"),
      content: renderProductPaths([
        ...shellPathEntries(shell.dir, hostList, productDir),
        ...workspacePathEntries(root, productDir),
      ]),
    },
  ];
}
