// A pack's ROMs, staged by the pack build (docs/downloadable-packs-part6-design.md section 3). A pack.json may list the
// ROMs its repo built (a `roms` member: packages/retroplug/src/packs/packRoms.ts holds its grammar); this tool holds
// that list to the files the build names with --rom, copies them into <version dir>/roms/ by file name, and checks the
// folder against the limits, so an archive of the folder never holds a ROM that was not built, a path outside the pack,
// a missing licence file or a file over 4 MiB. It owns roms/ alone: the halves tool and the module build own the rest
// of the folder. A refusal removes roms/, so no later step archives a partial set.
//
//   node tools/stage-pack-roms.mjs <pack.json template> <version dir> [--rom <file>]...
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const esbuild = createRequire(import.meta.url)("esbuild");
// The roms grammar (packages/retroplug/src/packs/packRoms.ts: no imports, erasable TypeScript), loaded once.
const packRomsUrl = new URL("../packages/retroplug/src/packs/packRoms.ts", import.meta.url);
const { code: packRomsCode } = esbuild.transformSync(readFileSync(packRomsUrl, "utf8"), {
  loader: "ts", format: "esm", sourcefile: fileURLToPath(packRomsUrl),
});
const { packRomsProblems, packRomFileProblems, parsePackRoms } = await import(
  `data:text/javascript;base64,${Buffer.from(packRomsCode).toString("base64")}`,
);

function sameBytes(a, b) {
  return existsSync(b) && statSync(a).size === statSync(b).size && readFileSync(a).equals(readFileSync(b));
}

function fileSize(path) {
  try {
    const s = statSync(path);
    return s.isFile() ? s.size : undefined;
  } catch {
    return undefined;
  }
}

/** Stage the ROMs `roms` (absolute source files) into `<outDir>/roms`, held to the template's `roms` member. */
export function stagePackRoms({ template, outDir, roms }) {
  const pack = JSON.parse(readFileSync(template, "utf8"));
  const id = String(pack.id);
  const refuse = (problems) => {
    throw new Error(problems.map((p) => `${id}: ${p}`).join("\n"));
  };
  if (pack.roms === undefined) {
    if (roms.length > 0) refuse([`ROMS names ${roms.length} files, and pack.json lists no roms`]);
    return;
  }
  const grammar = packRomsProblems(pack.roms);
  if (grammar.length > 0) refuse(grammar.map((p) => `pack.json's ${p}`));
  const entries = parsePackRoms(pack.roms);
  const sources = new Map();
  const twice = [];
  for (const src of roms) {
    const name = basename(src);
    if (sources.has(name)) twice.push(`ROMS names two files called ${name}`);
    else sources.set(name, src);
  }
  if (twice.length > 0) refuse(twice);
  const listed = new Set();
  const problems = [];
  for (const e of entries) {
    const name = e.file.slice("roms/".length);
    listed.add(name);
    const src = sources.get(name);
    if (src === undefined) problems.push(`pack.json lists ${e.file}, which ROMS does not name`);
    else if (!existsSync(src)) problems.push(`${e.file} was not built: ${src} does not exist`);
  }
  const licences = new Set(entries.map((e) => e.licenseFile));
  for (const [name, src] of sources) {
    if (!listed.has(name) && !licences.has(`roms/${name}`)) {
      problems.push(`ROMS names ${src}, which pack.json's roms does not list`);
    }
  }
  if (problems.length > 0) refuse(problems);

  const dir = join(outDir, "roms");
  mkdirSync(dir, { recursive: true });
  for (const [name, src] of sources) {
    const dest = join(dir, name);
    if (!sameBytes(src, dest)) copyFileSync(src, dest);
  }
  for (const name of readdirSync(dir)) {
    if (!sources.has(name)) rmSync(join(dir, name), { recursive: true, force: true });
  }
  const fileProblems = packRomFileProblems(entries, (p) => fileSize(join(outDir, p)));
  if (fileProblems.length > 0) {
    rmSync(dir, { recursive: true, force: true });
    refuse(fileProblems);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const usage = () => {
    console.error("usage: node tools/stage-pack-roms.mjs <pack.json template> <version dir> [--rom <file>]...");
    process.exit(2);
  };
  const positional = [];
  const roms = [];
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--rom") {
      if (i + 1 >= argv.length) usage();
      roms.push(resolve(argv[++i]));
    } else if (argv[i].startsWith("--")) usage();
    else positional.push(argv[i]);
  }
  if (positional.length !== 2) usage();
  try {
    stagePackRoms({ template: resolve(positional[0]), outDir: resolve(positional[1]), roms });
  } catch (e) {
    console.error(e?.message ?? e);
    process.exit(1);
  }
}
