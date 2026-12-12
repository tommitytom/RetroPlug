// The cases whose subject is risa's own bytes: a battery, a record or a catalog edit written by risa or its tools,
// which the pack's codec must read or reproduce exactly. No repo carries those bytes: they are the local resources
// tree, roms/risa/fixtures/, so every case here skips (counted) without `-- --resources <dir>`. The expected names,
// versions and lengths are read from the goldens there (risa's own analyzer and parser output), or derived from the
// input's own listing, so this file states none of risa's data. The structure these cases hold on a synthetic save is
// held in the public files beside it (sav, record, working, song-ops).
// Moved from packages/risa/ts/test/{sav,record,working,songOps}.test.ts and
// packages/retroplug/test/hosts/battery-listing-risa.test.ts (part 6d-1).
import { test, expect, bootSession } from "retroplug-cli";
import { app, oracleFile, oracleJson } from "./rig.js";

const {
  listSongs, normalizeSaveContainer, chooseCatalogLayout, decodeRecord, encodeRecord, recordBytesAt, writeWorking,
  readWorking, deleteSongInSav, moveSongInSav, addSongRecordToSav, replaceSongRecordInSav, risaIntegration,
  CURRENT_LAYOUT,
} = await app();

const s = bootSession();

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Equal byte for byte, naming the first offset that differs. */
function sameBytesAt(a: Uint8Array, b: Uint8Array, label: string): void {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) throw new Error(`${label}: bytes differ at 0x${i.toString(16)} mine=${a[i]} gold=${b[i]}`);
  }
}

const names = (sav: Uint8Array): string[] => listSongs(sav).map((x: { name: string }) => x.name);

// Kept in lockstep with the golden generator's `summarize` (tools/gen-risa-record-fixtures.mjs of the resources
// tree): a compact, JSON-comparable view of a decoded record (name/version/tempo, present-object counts, and two
// spot-checked objects).
function summarize(rec: any, byteLength: number) {
  const countNonNull = (arr: (Uint8Array | null)[]) => arr.reduce((n, x) => n + (x ? 1 : 0), 0);
  const songCells = rec.song.reduce(
    (n: number, track: Uint8Array) => n + Array.from(track).reduce((m, c) => m + (c !== 0xff ? 1 : 0), 0),
    0,
  );
  const firstPhrase = rec.phrases.findIndex((p: Uint8Array | null) => p);
  const firstInst = rec.instruments.findIndex((i: Uint8Array | null) => i);
  return {
    name: rec.name,
    version: rec.recordVersion,
    tempoBpm: (rec.settings[0] << 8) | rec.settings[1],
    present: {
      songCells,
      chains: countNonNull(rec.chains),
      phrases: countNonNull(rec.phrases),
      aux: countNonNull(rec.auxPhrases[0]),
      instruments: countNonNull(rec.instruments),
      tables: countNonNull(rec.tables),
      grooves: countNonNull(rec.grooves),
    },
    spot: {
      phrase: firstPhrase < 0 ? null : { idx: firstPhrase, row0: Array.from(rec.phrases[firstPhrase]!.slice(0, 4)) },
      instrument: firstInst < 0 ? null : { idx: firstInst, bytes: Array.from(rec.instruments[firstInst]!) },
    },
    length: byteLength,
  };
}

/** The v5 record inside the current-layout battery (catalog record 0). */
function v5Record(): Uint8Array {
  const save = normalizeSaveContainer(oracleFile(s, "v2_blumarbl.bin")).save;
  return recordBytesAt(save, CURRENT_LAYOUT, 0)!;
}

// --- the record codec against risa's own parser -------------------------------------------------------

test("decodeRecord matches the risa parseSongRecord oracle for the v7 song", () => {
  const bytes = oracleFile(s, "raver_v7.bin");
  const gold = oracleJson(s, "record_raver_v7");
  const rec = decodeRecord(bytes);
  expect(summarize(rec, bytes.length)).toEqual(gold);
  expect(rec.name).toBe(gold.name);
  expect(rec.recordVersion).toBe(gold.version);
});

test("encodeRecord(decodeRecord(x)) is byte-identical for the canonical v7 record", () => {
  const bytes = oracleFile(s, "raver_v7.bin");
  expect(sameBytes(encodeRecord(decodeRecord(bytes)), bytes)).toBe(true);
});

test("decodeRecord reads the v5 battery record (pre-v6 phrase bitset + single aux lane)", () => {
  const bytes = v5Record();
  const gold = oracleJson(s, "record_blumarbl_v5");
  const rec = decodeRecord(bytes);
  expect(summarize(rec, bytes.length)).toEqual(gold);
  expect(rec.recordVersion).toBe(gold.version);
});

test("encodeRecord(decodeRecord(x)) is byte-identical for the v5 battery record", () => {
  const bytes = v5Record();
  expect(sameBytes(encodeRecord(decodeRecord(bytes)), bytes)).toBe(true);
});

// --- the catalog reader against risa's own analyzer ---------------------------------------------------

test("listSongs reads the current (v2 @0x8000) catalog and matches the oracle", () => {
  const gold = oracleJson(s, "v2_blumarbl");
  const songs = listSongs(oracleFile(s, "v2_blumarbl.bin"));
  expect(songs).toEqual(gold);
  expect(songs.length).toBe(1);
  expect(songs[0].name).toBe(gold[0].name);
  expect(songs[0].version).toBe(gold[0].version);
  expect(songs[0].length).toBe(gold[0].length);
});

test("listSongs falls back to the legacy (v1 @0x6000) catalog used by the demo .srm files", () => {
  const gold = oracleJson(s, "legacy_4xtreme");
  const songs = listSongs(oracleFile(s, "legacy_4xtreme.bin"));
  expect(songs).toEqual(gold);
  expect(songs[0].name).toBe(gold[0].name);
});

test("listSongs walks a multi-record legacy catalog in order", () => {
  const gold = oracleJson(s, "multi_legacy");
  const songs = listSongs(oracleFile(s, "multi_legacy.bin"));
  expect(songs).toEqual(gold);
  expect(songs.map((x: { name: string }) => x.name)).toEqual(gold.map((row: { name: string }) => row.name));
  // indices are the record ordinals, in walk order
  expect(songs.map((x: { index: number }) => x.index)).toEqual(songs.map((_: unknown, i: number) => i));
});

test("chooseCatalogLayout picks current over legacy and the right region per fixture (risa's own bytes)", () => {
  const v2 = normalizeSaveContainer(oracleFile(s, "v2_blumarbl.bin")).save;
  const legacy = normalizeSaveContainer(oracleFile(s, "legacy_4xtreme.bin")).save;
  expect(chooseCatalogLayout(v2)?.key).toBe("current");
  expect(chooseCatalogLayout(legacy)?.key).toBe("legacy");
});

// --- the working-RAM expansion against risa's own record ----------------------------------------------

test("readWorking(writeWorking(rec)) round-trips the v7 record byte-for-byte", () => {
  const bytes = oracleFile(s, "raver_v7.bin");
  const back = encodeRecord(readWorking(writeWorking(decodeRecord(bytes))));
  expect(sameBytes(back, bytes)).toBe(true);
});

test("writeWorking upgrades a pre-v7 pulse/noise instrument envelope in place (v5 battery song)", () => {
  const INST0 = 0x2000 + 0x1280; // bank 1, 0x1280
  const rec = decodeRecord(v5Record());
  const w = writeWorking(rec);

  // Instrument 0 is a pulse in this song; its v5 [vol,env] pack is re-encoded to the v7 A/D/R form.
  const src = rec.instruments[0]!;
  const vol = src[1] & 0x0f;
  const env = src[2] & 0x0f;
  const expected = Array.from(src);
  if (env === 0 || env === 8) {
    expected[1] = vol << 4;
    expected[2] = vol << 4;
    expected[10] = vol << 4;
  } else if (env < 8) {
    expected[1] = (vol << 4) | (env << 1);
    expected[2] = 0;
    expected[10] = 0;
  } else {
    expected[1] = (vol << 4) | ((16 - env) << 1);
    expected[2] = 0xf0;
    expected[10] = 0xf0;
  }
  expect(Array.from(w.slice(INST0, INST0 + 12))).toEqual(expected);

  // The read-back is a current (v7) record, and the musical structure survived the upgrade. (Aux count is
  // deliberately NOT compared: v5 stores an aux lane per present phrase, mostly empty, while the v7 model keeps aux
  // only for phrases with real notes, so empty lanes drop out. That's correct canonicalization.)
  const back = readWorking(w);
  expect(back.recordVersion).toBe(7);
  const count = (a: (Uint8Array | null)[]) => a.reduce((n, x) => n + (x ? 1 : 0), 0);
  expect(count(back.chains)).toBe(count(rec.chains));
  expect(count(back.phrases)).toBe(count(rec.phrases));
  expect(count(back.instruments)).toBe(count(rec.instruments));
});

// --- the catalog edits against risa's own tool --------------------------------------------------------

test("deleteSongInSav removes+compacts a record, byte-identical to the risa oracle", () => {
  const multi = oracleFile(s, "multi_legacy.bin");
  const base = names(multi);
  const out = deleteSongInSav(multi, 2);
  sameBytesAt(out, oracleFile(s, "del_multi_2.bin"), "delete");
  expect(names(out)).toEqual(base.filter((_: string, i: number) => i !== 2));
});

test("moveSongInSav reorders records, byte-identical to the oracle", () => {
  const multi = oracleFile(s, "multi_legacy.bin");
  const b = names(multi);
  const out = moveSongInSav(multi, 0, 3);
  sameBytesAt(out, oracleFile(s, "move_multi_0to3.bin"), "move");
  expect(names(out)).toEqual([b[1], b[2], b[3], b[0], b[4]]);
});

test("addSongRecordToSav appends a record, byte-identical to the oracle", () => {
  const multi = oracleFile(s, "multi_legacy.bin");
  const added = oracleJson(s, "legacy_4xtreme")[0].name; // the record's song
  const out = addSongRecordToSav(multi, oracleFile(s, "xtreme_record.bin"));
  sameBytesAt(out, oracleFile(s, "append_multi_4x.bin"), "append");
  expect(names(out)).toEqual([...names(multi), added]);
});

test("replaceSongRecordInSav overwrites a slot, byte-identical to the oracle", () => {
  const multi = oracleFile(s, "multi_legacy.bin");
  const b = names(multi);
  const added = oracleJson(s, "legacy_4xtreme")[0].name;
  const out = replaceSongRecordInSav(multi, 1, oracleFile(s, "xtreme_record.bin"));
  sameBytesAt(out, oracleFile(s, "replace_multi_1_4x.bin"), "replace");
  expect(names(out)).toEqual([b[0], added, b[2], b[3], b[4]]);
});

// --- the battery listing a CLI prints -----------------------------------------------------------------

test("a risa battery lists its songs as the old listing did (risa's own bytes)", () => {
  // Recorded from the old code: the header names the cart, and each row is the slot, the name, the record version and
  // its length, here the row's fields read from the analyzer's golden.
  const gold = oracleJson(s, "v2_blumarbl")[0];
  const listing = risaIntegration.batteryListing!;
  const rows = listing.describe(oracleFile(s, "v2_blumarbl.bin"))!;
  expect([`${listing.name} battery - ${rows.length} ${listing.noun}(s):`, ...rows]).toEqual([
    "risa battery - 1 song(s):",
    `  [ 0] ${gold.name}  v${gold.version}  ${gold.length}B`,
  ]);
});
