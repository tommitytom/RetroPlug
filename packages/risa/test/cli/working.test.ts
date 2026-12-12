// risa working-RAM expansion: the record <-> working-song image (WRAM banks 0..3) codec. Structural asserts that
// objects land at their exact WRAM strides, and coverage of the pre-v7 instrument migration writeWorking applies
// (mirroring seq_data_save_load), on synthetic records of ./saves.ts. All pure-TS, no emulator. The byte-identity
// round trip of a record risa itself wrote, and the v5 upgrade of risa's own instrument, are ./oracle.test.ts.
// Moved from packages/risa/ts/test/working.test.ts (part 6d-1).
import { test, expect } from "retroplug-cli";
import { app } from "./rig.js";
import { DMC_KIT, songModel, songRecord } from "./saves.js";

const { decodeRecord, encodeRecord, writeWorking, readWorking, expandRecordToWorking, initWorkingDefaults } =
  await app();

// Working-image absolute offsets (bank * 0x2000 + within-bank offset), for the structural asserts.
const B1 = 0x2000; // bank 1 (data)
const MAGIC = B1 + 0x1e80;
const SETTINGS = B1 + 0x1e84;
const SONG = B1 + 0x1000; // track 0
const INST0 = B1 + 0x1280;

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// A current (v7) record: settings, a song cell, a chain and a phrase with notes.
const base = (): Uint8Array => songRecord("MYSONG", 7, 7);

test("initWorkingDefaults is a 32 KB image with sentinel defaults (empty phrase, groove 02 06 06)", () => {
  const w = initWorkingDefaults();
  expect(w.length).toBe(0x8000);
  // phrase 0 (bank 0, offset 0) default row.
  expect(Array.from(w.slice(0, 4))).toEqual([0xff, 0xff, 0x00, 0x00]);
  // groove 0 (bank 1, 0x1580) default = len 2, steps 6 6.
  expect(Array.from(w.slice(B1 + 0x1580, B1 + 0x1580 + 3))).toEqual([2, 6, 6]);
  // song cell (track 0 row 0) = CHAIN_EMPTY.
  expect(w[SONG]).toBe(0xff);
});

test("expandRecordToWorking places magic, settings, song, and a phrase row at their WRAM strides", () => {
  const bytes = base();
  const rec = decodeRecord(bytes);
  const w = expandRecordToWorking(bytes);
  expect(w.length).toBe(0x8000);

  // 'N8T' + version 0x0C at bank-1 0x1E80.
  expect(Array.from(w.slice(MAGIC, MAGIC + 4))).toEqual([0x4e, 0x38, 0x54, 0x0c]);
  // Project settings copied verbatim.
  expect(Array.from(w.slice(SETTINGS, SETTINGS + 8))).toEqual(Array.from(rec.settings));
  // Song track 0 (bank 1, 0x1000) matches the decoded grid.
  expect(Array.from(w.slice(SONG, SONG + 128))).toEqual(Array.from(rec.song[0]));

  // The first present phrase's row 0 lands at its bank-0/3 stride.
  const idx = rec.phrases.findIndex((p: Uint8Array | null) => p);
  const at = (idx & 0x80 ? 3 * 0x2000 : 0) + ((idx & 0x7f) << 6);
  expect(Array.from(w.slice(at, at + 4))).toEqual(Array.from(rec.phrases[idx]!.slice(0, 4)));
});

test("writeWorking/readWorking round-trip real aux notes into the shared WRAM lane (v7)", () => {
  // Neither fixture uses the aux/echo note lane, so inject one and prove it survives the round-trip.
  const rec = decodeRecord(base());
  const aux = new Uint8Array(16).fill(0xff);
  aux[0] = 0x24;
  aux[3] = 0x30;
  rec.auxPhrases[0][5] = aux;
  const canonical = encodeRecord(rec); // a valid v7 record carrying the aux notes

  const back = encodeRecord(readWorking(writeWorking(decodeRecord(canonical))));
  expect(sameBytes(back, canonical)).toBe(true);

  // The notes landed in bank 2 at AUX_SHARED (0x1000) + phrase 5 * 16.
  const auxBase = 0x4000 + 0x1000 + 5 * 16;
  const w = writeWorking(rec);
  expect(w[auxBase]).toBe(0x24);
  expect(w[auxBase + 3]).toBe(0x30);
});

// --- legacy WAVE -> Z-Saw normalization ----------------------------------------------------------------
// Instrument type 4 was WAVE up to 2.2.x and is Z-Saw from 2.3.0, in records of the SAME version (v7), so
// the marker byte at 11 is the only discriminator. risa normalizes on its own load paths; Songs > Load
// writes working RAM directly under a running core, so writeWorking has to do the same or a pre-2.3.0
// song's WAVE instruments read as Z-Saw garbage until the next reset.

// A record whose instrument 0 is type 4 with `byte11` in the legacy WAVE sound-selector slot.
function recordWithType4(byte11: number): ReturnType<typeof decodeRecord> {
  const rec = decodeRecord(base());
  const inst = new Uint8Array(12);
  inst[6] = 4; // INST_TYPE_ZSAW / legacy WAVE
  inst[11] = byte11;
  rec.instruments[0] = inst;
  return rec;
}

test("writeWorking converts a legacy WAVE instrument to Z-Saw (marker, timbre, default envelope)", () => {
  for (const [byte11, timbre] of [[0, 0], [1, 1], [3, 1], [2, 0]] as const) {
    const w = writeWorking(recordWithType4(byte11));
    const inst = Array.from(w.slice(INST0, INST0 + 12));
    expect(inst[6]).toBe(4); // still type 4
    expect(inst[11]).toBe(0xa5); // claimed by the Z-Saw marker
    expect(inst[0]).toBe(timbre); // sound selector's low bit picks the saw timbre
    expect([inst[1], inst[2], inst[10]]).toEqual([0x88, 0x00, 0x00]); // Z-Saw's fixed default envelope
  }
});

test("writeWorking leaves an already-marked Z-Saw instrument alone (idempotent)", () => {
  const rec = recordWithType4(0xa5);
  const inst = rec.instruments[0]!;
  inst[0] = 4; // triangle timbre
  inst[1] = 0x42; // a hand-set envelope the normalizer must not stomp
  const w = writeWorking(rec);
  expect(Array.from(w.slice(INST0, INST0 + 12))).toEqual(Array.from(inst));

  // And running it again over the already-converted image changes nothing further.
  const once = writeWorking(recordWithType4(1));
  const twice = writeWorking(readWorking(once));
  expect(Array.from(twice.slice(INST0, INST0 + 12))).toEqual(Array.from(once.slice(INST0, INST0 + 12)));
});

test("normalization is scoped to type 4 - other instrument types are untouched", () => {
  const rec = decodeRecord(base());
  const inst = new Uint8Array(12);
  inst[6] = 3; // DMC
  inst[11] = 0x07; // would be the WAVE sound selector, but this isn't type 4
  rec.instruments[0] = inst;
  expect(Array.from(writeWorking(rec).slice(INST0, INST0 + 12))).toEqual(Array.from(inst));
});

test("writeWorking upgrades a pre-v7 pulse instrument's envelope in place, every branch", () => {
  // Each branch of the pre-v7 [vol, env] pack: env 0 and 8 (no envelope), below 8 (a decay) and above 8 (a rise).
  const vol = 9;
  for (const env of [0, 8, 3, 12]) {
    const model = songModel("MYSONG", 7, 7);
    model.recordVersion = 5;
    const src = Uint8Array.of(0, vol, env, 0, 0, 0, 0 /* pulse */, 0xff, 0, 0, 0, 0);
    model.instruments[0] = src.slice();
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
    const w = writeWorking(model);
    expect(Array.from(w.slice(INST0, INST0 + 12)), `env ${env}`).toEqual(expected);
    // The read-back is a current (v7) record.
    expect(readWorking(w).recordVersion, `env ${env}: read back`).toBe(7);
  }
});

test("a pre-v4 DMC instrument's kit index moves to byte 10 on expansion", () => {
  const INST1 = INST0 + 12; // instrument 1 (a DMC instrument in every stand-in)
  const old = expandRecordToWorking(songRecord("OLD", 3, 3));
  const inst = Array.from(old.slice(INST1, INST1 + 12));
  expect(inst[6]).toBe(3); // still DMC
  expect(inst[10]).toBe(DMC_KIT); // the kit index now sits at byte 10
  // A v5 record already keeps it there, and expansion leaves it be.
  const current = expandRecordToWorking(songRecord("NEW", 3, 5));
  const cur = Array.from(current.slice(INST1, INST1 + 12));
  expect(cur[6]).toBe(3);
  expect(cur[10]).toBe(DMC_KIT);
  expect(inst).toEqual(cur);
});
