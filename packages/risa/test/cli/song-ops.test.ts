// risa catalog write ops (M2 codec core): structural + round-trip + error checks on the synthetic catalogs of
// ./saves.ts, the five-song legacy catalog and a lone record for add/replace. The four "(synthetic catalog)" cases
// hold what the byte-identity cases of ./oracle.test.ts hold against risa's own tool, as far as a stand-in can: the
// names the op lists and a re-parse of the edited catalog.
// Moved from packages/risa/ts/test/songOps.test.ts (part 6d-1).
import { test, expect } from "retroplug-cli";
import { app } from "./rig.js";
import { FIVE, currentOne, extraRecord, legacyFive, songRecord, srm } from "./saves.js";

const {
  deleteSongInSav, moveSongInSav, addSongRecordToSav, replaceSongRecordInSav, songRecordBytes, workingSongRecord,
  saveWorkingToCatalog, listSongs, chooseCatalogLayout, normalizeSaveContainer, workingSongInfo, decodeRecord,
  parseCatalog, recordBytesAt, CURRENT_LAYOUT, kSaveSize, BANK_DATA, WRAM_BANK_SIZE, SAVE_CURRENT_ENTRY_OFFSET,
} = await app();

function sameBytes(a: Uint8Array, b: Uint8Array, label: string): void {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) throw new Error(`${label}: bytes differ at 0x${i.toString(16)} mine=${a[i]} gold=${b[i]}`);
  }
}
const names = (sav: Uint8Array): string[] => listSongs(sav).map((s: { name: string }) => s.name);

const MULTI = (): Uint8Array => legacyFive(); // ALPHA, BRAVO, CHARLIE, DELTA, ECHO (legacy v1)
const EXTRA = (): Uint8Array => extraRecord(); // a whole record (the stand-in for a song added or swapped in)

/** `sav` re-parses under its own layout, and each of `kept` of its records (by index) is byte for byte `before`'s. */
function reparses(sav: Uint8Array, before: Uint8Array, kept: [number, number][]): void {
  const image = normalizeSaveContainer(sav).save;
  const layout = chooseCatalogLayout(image)!;
  parseCatalog(image, layout); // throws if used/count desync
  const old = normalizeSaveContainer(before).save;
  const oldLayout = chooseCatalogLayout(old)!;
  for (const [from, to] of kept) {
    sameBytes(recordBytesAt(image, layout, to)!, recordBytesAt(old, oldLayout, from)!, `record ${from}`);
  }
}

test("deleteSongInSav removes+compacts a record and the edited catalog re-parses (synthetic catalog)", () => {
  const out = deleteSongInSav(MULTI(), 2);
  expect(names(out)).toEqual(["ALPHA", "BRAVO", "DELTA", "ECHO"]);
  reparses(out, MULTI(), [[0, 0], [1, 1], [3, 2], [4, 3]]);
});

test("moveSongInSav reorders records and the edited catalog re-parses (synthetic catalog)", () => {
  const out = moveSongInSav(MULTI(), 0, 3);
  expect(names(out)).toEqual(["BRAVO", "CHARLIE", "DELTA", "ALPHA", "ECHO"]);
  reparses(out, MULTI(), [[1, 0], [2, 1], [3, 2], [0, 3], [4, 4]]);
});

test("addSongRecordToSav appends a record and the edited catalog re-parses (synthetic catalog)", () => {
  const out = addSongRecordToSav(MULTI(), EXTRA());
  expect(names(out)).toEqual([...FIVE, "EXTRA"]);
  reparses(out, MULTI(), [[0, 0], [1, 1], [2, 2], [3, 3], [4, 4]]);
  sameBytes(songRecordBytes(out, 5)!, EXTRA(), "appended");
});

test("replaceSongRecordInSav overwrites a slot and the edited catalog re-parses (synthetic catalog)", () => {
  const out = replaceSongRecordInSav(MULTI(), 1, EXTRA());
  expect(names(out)).toEqual(["ALPHA", "EXTRA", "CHARLIE", "DELTA", "ECHO"]);
  reparses(out, MULTI(), [[0, 0], [2, 2], [3, 3], [4, 4]]);
  sameBytes(songRecordBytes(out, 1)!, EXTRA(), "replaced");
});

test("songRecordBytes extracts a whole record whose length header matches", () => {
  const rec = songRecordBytes(MULTI(), 2)!; // CHARLIE
  expect(rec != null).toBeTruthy();
  expect(rec[0] | (rec[1] << 8)).toBe(rec.length); // u16 length header == byte length
  expect(rec.length).toBe(songRecord("CHARLIE", 3, 3).length); // the record's own length
  // Re-adding an extracted record round-trips its name into the catalog.
  const readded = addSongRecordToSav(deleteSongInSav(MULTI(), 2), rec);
  expect(names(readded)).toEqual(["ALPHA", "BRAVO", "DELTA", "ECHO", "CHARLIE"]);
  expect(listSongs(readded).length).toBe(5);
});

test("the ops do not mutate the caller's input buffer", () => {
  const input = MULTI();
  const before = names(input);
  deleteSongInSav(input, 0);
  expect(names(input)).toEqual(before); // input untouched: ops clone via normalizeSaveContainer
});

test("addSongRecordToSav initializes a current (v2) catalog on a battery that has none", () => {
  const blank = new Uint8Array(kSaveSize); // no RSAV magic anywhere
  const out = addSongRecordToSav(blank, EXTRA());
  expect(names(out)).toEqual(["EXTRA"]);
  expect(chooseCatalogLayout(normalizeSaveContainer(out).save)?.key).toBe("current");
});

test("write ops reject out-of-range slots and no-op an equal move", () => {
  expect(() => deleteSongInSav(MULTI(), 9)).toThrow();
  expect(() => moveSongInSav(MULTI(), 0, 9)).toThrow();
  expect(() => replaceSongRecordInSav(MULTI(), 99, EXTRA())).toThrow();
  // move to the same slot is a no-op: result equals the normalized (unedited) input.
  sameBytes(moveSongInSav(MULTI(), 2, 2), normalizeSaveContainer(MULTI()).save, "move-noop");
});

test("replaceSongRecordInSav rejects a record whose length header lies", () => {
  const bad = EXTRA().slice();
  bad[0] = (bad[0] + 1) & 0xff; // corrupt the u16 length header so it != byte length
  expect(() => replaceSongRecordInSav(MULTI(), 1, bad)).toThrow();
});

test("workingSongRecord encodes the LIVE working song as a catalog record (name preserved)", () => {
  const rec = workingSongRecord(srm(currentOne())); // the cart's 65 KB .srm container
  expect(rec != null).toBe(true);
  expect(decodeRecord(rec!).name).toBe("MYSONG"); // banks 0-3 → a self-describing record
  expect(workingSongRecord(new Uint8Array(123))).toBe(null); // unrecognized container → null
});

test("saveWorkingToCatalog promotes an unsaved working song into a new saved slot + links it", () => {
  // Mimic a let_go-style battery: a real working song, unsaved (curEntry 0xFF), with an EMPTY catalog.
  const base = normalizeSaveContainer(srm(currentOne())).save;
  base[BANK_DATA * WRAM_BANK_SIZE + SAVE_CURRENT_ENTRY_OFFSET] = 0xff; // unlink the working song
  base.fill(0, CURRENT_LAYOUT.offset, kSaveSize); // wipe the catalog (banks 4-7); banks 0-3 (the song) untouched
  expect(listSongs(base).length).toBe(0);
  expect(workingSongInfo(base)).toEqual({ name: "MYSONG", unsaved: true });

  const out = saveWorkingToCatalog(base);
  expect(names(out)).toEqual(["MYSONG"]); // the working song is now a real saved slot
  expect(workingSongInfo(out)).toEqual({ name: "MYSONG", unsaved: false }); // linked → no longer "unsaved"
});
