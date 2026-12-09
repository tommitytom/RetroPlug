// Writes one ROM of the console fixture's format (README.md, "The ROM"): "RPFX" 0x1a, version 1, the flags (bit 0 with
// --battery, bit 1 with --tracker), 0, then an 8-character ASCII title, 16 bytes in all. The cart's ROMs are written at
// build time (CMake cannot write a NUL byte), so no ROM of the cart is committed.
//
//   node make-rom.mjs <out> <title> [--battery] [--tracker]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const args = process.argv.slice(2);
const battery = args.includes("--battery");
const tracker = args.includes("--tracker");
const [out, title, ...rest] = args.filter((a) => a !== "--battery" && a !== "--tracker");
if (!out || title === undefined || rest.length > 0) {
  console.error("usage: node make-rom.mjs <out> <title> [--battery] [--tracker]");
  process.exit(2);
}
if (!/^[\x20-\x7e]{8}$/.test(title)) {
  console.error(`make-rom: the title must be exactly 8 ASCII characters, got ${JSON.stringify(title)}`);
  process.exit(2);
}
const rom = Buffer.concat([
  Buffer.from("RPFX"),
  Buffer.from([0x1a, 1, (battery ? 1 : 0) | (tracker ? 2 : 0), 0]),
  Buffer.from(title, "ascii"),
]);
mkdirSync(dirname(resolve(out)), { recursive: true });
writeFileSync(out, rom);
