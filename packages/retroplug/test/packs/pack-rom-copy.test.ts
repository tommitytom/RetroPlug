// copyPackRom and romsRootOf (docs/downloadable-packs-part6-design.md section 3): where a pack ROM's copy goes, which
// existing copy is reused, and what is never overwritten.
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { copyPackRom, romsRootOf } from "../../src/packs/roms/packRomCopy";
import type { PackRomEntry } from "../../src/packs/roms/packRomList";

const PACK = { id: "cart", version: "1.0.0" };
const ROM: PackRomEntry = {
  file: "roms/game.nes",
  name: "Game",
  license: "MIT",
  licenseFile: "roms/LICENSE",
  path: "/packs/cart/1.0.0/roms/game.nes",
};
const bytes = (...b: number[]): Uint8Array => new Uint8Array(b);
const writes = (be: MockBackend): number => be.log.filter((l) => l === "writeFileAtomic").length;

function setup(rom: Uint8Array | null = bytes(1, 2, 3)) {
  const be = new MockBackend("/cfg");
  if (rom) be.seed(ROM.path, rom);
  return be;
}

test("romsRootOf: beside the packs data root, separators stripped, a Windows path too, empty when none", () => {
  expect(romsRootOf("/d/retroplug/packs")).toBe("/d/retroplug/roms");
  expect(romsRootOf("/d/retroplug/packs/")).toBe("/d/retroplug/roms");
  expect(romsRootOf("C:\\Users\\me\\RetroPlug\\packs\\")).toBe("C:\\Users\\me\\RetroPlug/roms");
  expect(romsRootOf("")).toBe("");
  expect(romsRootOf("packs")).toBe("");
});

test("the first copy is written under <root>/<pack id>/", () => {
  const be = setup();
  const r = copyPackRom(be, "/data/roms", PACK, ROM);
  expect(r).toEqual({ path: "/data/roms/cart/game.nes", copied: true });
  expect(be.readFile("/data/roms/cart/game.nes")).toEqual(bytes(1, 2, 3));
});

test("the same bytes again reuse the copy and write nothing", () => {
  const be = setup();
  copyPackRom(be, "/data/roms", PACK, ROM);
  const before = writes(be);
  expect(copyPackRom(be, "/data/roms", PACK, ROM)).toEqual({ path: "/data/roms/cart/game.nes", copied: false });
  expect(writes(be)).toBe(before);
});

test("a changed copy leads to <name>-<version>, and the changed copy is untouched", () => {
  const be = setup();
  be.seed("/data/roms/cart/game.nes", bytes(9, 9));
  const r = copyPackRom(be, "/data/roms", PACK, ROM);
  expect(r).toEqual({ path: "/data/roms/cart/game-1.0.0.nes", copied: true });
  expect(be.readFile("/data/roms/cart/game.nes")).toEqual(bytes(9, 9));
  expect(be.readFile("/data/roms/cart/game-1.0.0.nes")).toEqual(bytes(1, 2, 3));
});

test("that name taken by other bytes leads to -2", () => {
  const be = setup();
  be.seed("/data/roms/cart/game.nes", bytes(9));
  be.seed("/data/roms/cart/game-1.0.0.nes", bytes(8));
  expect(copyPackRom(be, "/data/roms", PACK, ROM)).toEqual({
    path: "/data/roms/cart/game-1.0.0-2.nes",
    copied: true,
  });
});

test("with -1.0.0 absent and -1.0.0-2 holding the same bytes, -1.0.0-2 is used and nothing is written", () => {
  const be = setup();
  be.seed("/data/roms/cart/game.nes", bytes(9));
  be.seed("/data/roms/cart/game-1.0.0-2.nes", bytes(1, 2, 3));
  const before = writes(be);
  expect(copyPackRom(be, "/data/roms", PACK, ROM)).toEqual({
    path: "/data/roms/cart/game-1.0.0-2.nes",
    copied: false,
  });
  expect(writes(be)).toBe(before);
  expect(be.fileExists("/data/roms/cart/game-1.0.0.nes")).toBe(false);
});

test("nine taken names refuse the pick", () => {
  const be = setup();
  be.seed("/data/roms/cart/game.nes", bytes(9));
  be.seed("/data/roms/cart/game-1.0.0.nes", bytes(9));
  for (let n = 2; n <= 8; n++) be.seed(`/data/roms/cart/game-1.0.0-${n}.nes`, bytes(9));
  const r = copyPackRom(be, "/data/roms", PACK, ROM);
  expect(r).toEqual({ refused: "every copy name for game.nes in /data/roms/cart is taken" });
});

test("an empty root, a missing, an empty and an oversized pack file refuse and write nothing", () => {
  const none = setup();
  expect(copyPackRom(none, "", PACK, ROM)).toEqual({
    refused: "there is no user data folder to copy Game into (HOME or LOCALAPPDATA is unset)",
  });
  const missing = setup(null);
  expect(copyPackRom(missing, "/data/roms", PACK, ROM)).toEqual({ refused: `${ROM.path} cannot be read` });
  const empty = setup(new Uint8Array(0));
  expect(copyPackRom(empty, "/data/roms", PACK, ROM)).toEqual({ refused: `${ROM.path} is empty` });
  const big = setup(new Uint8Array(4194305));
  expect(copyPackRom(big, "/data/roms", PACK, ROM)).toEqual({ refused: `${ROM.path} is over 4194304 bytes` });
  for (const be of [none, missing, empty, big]) expect(writes(be)).toBe(0);
});
