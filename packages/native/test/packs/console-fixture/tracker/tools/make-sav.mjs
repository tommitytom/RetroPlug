// Writes a trackfix battery through the cart's own codec (ts/format.ts), as make-rom.mjs writes its ROMs: nothing
// binary is committed, so a test that needs a battery on disk (the CLI's render leg, the render baseline's twin) has
// this write it.
//
//   node make-sav.mjs <out> <NAME:note>...      e.g.  node make-sav.mjs metro.sav PING:69 PONG:76
//
// Each argument is a 1 to 4 character name, a colon and a note (1 to 127); the songs are packed from slot 0 and no slot
// is tracked.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const esbuild = createRequire(import.meta.url)("esbuild");
// The codec (ts/format.ts imports nothing and is erasable TypeScript), transpiled once, as tools/stage-pack-roms.mjs
// loads packRoms.ts.
const formatUrl = new URL("../ts/format.ts", import.meta.url);
const { code } = esbuild.transformSync(readFileSync(formatUrl, "utf8"), {
  loader: "ts",
  format: "esm",
  sourcefile: fileURLToPath(formatUrl),
});
const { packSongs, TF_SAV } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

const [out, ...songArgs] = process.argv.slice(2);
const usage = () => {
  console.error("usage: node make-sav.mjs <out> <NAME:note>...");
  process.exit(2);
};
if (!out || songArgs.length === 0 || songArgs.length > TF_SAV.SLOT_COUNT) usage();
const songs = songArgs.map((a) => {
  const m = /^([\x20-\x7e]{1,4}):(\d{1,3})$/.exec(a);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 127) {
    console.error(`make-sav: ${JSON.stringify(a)} is not NAME:note (a 1 to 4 character name, a note 1 to 127)`);
    process.exit(2);
  }
  return { name: m[1], note: Number(m[2]) };
});
mkdirSync(dirname(resolve(out)), { recursive: true });
writeFileSync(out, packSongs(songs));
