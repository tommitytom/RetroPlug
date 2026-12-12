// risa save-catalog reader: the listings, the layout choice and the container normalization, on the synthetic
// batteries of ./saves.ts (written by the pack's own codec, at the record versions the real saves held). The cases
// that compare a listing with risa's own analyzer output are ./oracle.test.ts.
// Moved from packages/risa/ts/test/sav.test.ts (part 6d-1).
import { test, expect } from "retroplug-cli";
import { app } from "./rig.js";
import { currentOne, legacyOne, srm } from "./saves.js";

const {
  listSongs, parseCatalog, normalizeSaveContainer, chooseCatalogLayout, decodeSongName, workingSongInfo,
  CURRENT_LAYOUT, kSaveSize, BANK_DATA, WRAM_BANK_SIZE, SAVE_MAGIC_OFFSET, SAVE_CURRENT_ENTRY_OFFSET,
} = await app();

test("workingSongInfo reads the live working song's name + unsaved flag (curEntry 0xFF = unsaved)", () => {
  const magicOff = BANK_DATA * WRAM_BANK_SIZE + SAVE_MAGIC_OFFSET;
  const curOff = BANK_DATA * WRAM_BANK_SIZE + SAVE_CURRENT_ENTRY_OFFSET;
  const saved = normalizeSaveContainer(currentOne()).save; // curEntry 0x00 → linked to slot 0 (saved)
  expect(workingSongInfo(saved)).toEqual({ name: "MYSONG", unsaved: false });

  const unsaved = saved.slice();
  unsaved[curOff] = 0xff; // no linked catalog slot → the working song is unsaved
  expect(workingSongInfo(unsaved)).toEqual({ name: "MYSONG", unsaved: true });

  const noMagic = saved.slice();
  noMagic[magicOff] = 0; // clear the 'N8T' magic → no working song
  expect(workingSongInfo(noMagic)).toBe(null);
  expect(workingSongInfo(new Uint8Array(10))).toBe(null); // unrecognized container size
});

test("chooseCatalogLayout picks current over legacy and the right region per fixture", () => {
  const v2 = normalizeSaveContainer(currentOne()).save;
  const legacy = normalizeSaveContainer(legacyOne()).save;
  expect(chooseCatalogLayout(v2)?.key).toBe("current");
  expect(chooseCatalogLayout(legacy)?.key).toBe("legacy");
});

test("listSongs returns [] for a blank battery, a 32 KB rescue dump, and an unknown size", () => {
  expect(listSongs(new Uint8Array(kSaveSize)).length).toBe(0); // blank 64 KB: no RSAV magic
  expect(listSongs(new Uint8Array(0x8000)).length).toBe(0); // 32 KB rescue -> zero-extended, no catalog
  expect(listSongs(new Uint8Array(123)).length).toBe(0); // unrecognized container size -> tolerant []
});

test("normalizeSaveContainer maps every known container to a 64 KB image", () => {
  expect(normalizeSaveContainer(new Uint8Array(0x8000)).save.length).toBe(kSaveSize); // 32 KB rescue
  expect(normalizeSaveContainer(new Uint8Array(kSaveSize)).save.length).toBe(kSaveSize); // 64 KB
  expect(normalizeSaveContainer(srm(currentOne())).save.length).toBe(kSaveSize); // 65 KB + tail
  expect(normalizeSaveContainer(new Uint8Array(0x40000)).save.length).toBe(kSaveSize); // 256 KB Pocket
  expect(() => normalizeSaveContainer(new Uint8Array(999))).toThrow();
});

test("parseCatalog is strict: rejects a catalog whose used-count overflows the region", () => {
  const save = new Uint8Array(kSaveSize);
  save.set([0x52, 0x53, 0x41, 0x56], 0x8000); // "RSAV"
  save[0x8004] = 2; // version
  save[0x8005] = 1; // count
  save[0x8006] = 0xff; // used = 0xFFFF -> exceeds region (max 0x7F00)
  save[0x8007] = 0xff;
  expect(() => parseCatalog(save, CURRENT_LAYOUT)).toThrow();
  // listSongs swallows the parse failure and reports no songs rather than throwing.
  expect(listSongs(save).length).toBe(0);
});

test("parseCatalog rejects a record walk that doesn't fill exactly used bytes", () => {
  const save = new Uint8Array(kSaveSize);
  save.set([0x52, 0x53, 0x41, 0x56], 0x8000);
  save[0x8004] = 2; // version
  save[0x8005] = 1; // count = 1
  save[0x8006] = 0x20; // used = 0x20 (32) but the single record below is only 0x10
  save[0x8100] = 0x10; // record length = 0x10 -> walk ends at 0x110, not 0x120
  expect(() => parseCatalog(save, CURRENT_LAYOUT)).toThrow();
});

test("decodeSongName trims space-padding and falls back to UNTITLED", () => {
  expect(decodeSongName(new Uint8Array([0x41, 0x42, 0x20, 0x20, 0, 0, 0, 0]))).toBe("AB");
  expect(decodeSongName(new Uint8Array(8))).toBe("UNTITLED"); // all NUL
  expect(decodeSongName(new Uint8Array([0x20, 0x20, 0x20, 0x20, 0x20, 0x20, 0x20, 0x20]))).toBe("UNTITLED");
});
