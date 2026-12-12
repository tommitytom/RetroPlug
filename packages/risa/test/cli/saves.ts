// Synthetic risa batteries, written with the pack's own codec (pack:risa/app): no byte of them is risa's. They stand in
// for the real saves RetroPlug's tests once embedded, which now live only in the local resources tree, for the oracle
// cases: a current (v2 at 0x8000) catalog whose working song is linked to slot 0 and edited since, a legacy (v1 at
// 0x6000) catalog of five songs, a one-song legacy catalog, a lone record, and the 65 KB .srm container a cart's
// battery file is. Each record is at the version the real save's were (3 for the legacy five, 5 for the others), so the
// codec's version-gated decode and its instrument migrations run on them. The names are invented.
import { app } from "./rig.js";

const A = await app();

/** The five songs of the legacy stand-in, in catalog order. */
export const FIVE = ["ALPHA", "BRAVO", "CHARLIE", "DELTA", "ECHO"];

/** The DMC kit index a stand-in's instrument 1 carries: at byte 7 below record version 4, which expansion moves to
 *  byte 10 (codec/working.ts's migrateInstruments). */
export const DMC_KIT = 2;

/** A song model at record `version`: the blank working image's record, named, `seed` (1 to 126) setting its tempo, its
 *  first song cell, one chain, one phrase with notes on every third row, instrument 0 (a pulse) and instrument 1 (a
 *  DMC instrument whose kit index sits where `version` keeps it). */
export function songModel(name: string, seed: number, version = 7): any {
  const r = A.readWorking(A.initWorkingDefaults());
  r.recordVersion = version;
  r.name = name;
  r.settings[1] = 100 + seed;
  r.song[0][0] = seed;
  const chain = new Uint8Array(32).fill(0xff);
  chain[0] = seed;
  chain[1] = 0;
  r.chains[seed] = chain;
  const phrase = new Uint8Array(64);
  for (let row = 0; row < 16; row++) {
    phrase[row * 4] = row % 3 ? 0xff : 36 + (seed % 48);
    phrase[row * 4 + 1] = row % 3 ? 0xff : 0;
  }
  r.phrases[seed] = phrase;
  r.instruments[0] = Uint8Array.of(seed & 0x0f, 6, 6, 0, 0, 0, 0, 0xff, 0, 0, 0, 0);
  r.instruments[1] = version < 4
    ? Uint8Array.of(0, 0, 0, 0, 0, 0, 3, DMC_KIT, 0, 0, 0, 0)
    : Uint8Array.of(0, 0, 0, 0, 0, 0, 3, 0xff, 0, 0, DMC_KIT, 0);
  return r;
}

/** `songModel` encoded as a whole catalog record (its 16-byte header and payload), at record `version`. */
export const songRecord = (name: string, seed: number, version = 7): Uint8Array =>
  A.encodeRecord(songModel(name, seed, version));

/** A 64 KB current (v2) battery holding `names` at record `version` (seeds `first`, `first + 1`, ...), banks 0 to 3
 *  zero. */
export function currentSave(names: string[], version = 5, first = 1): Uint8Array {
  const save = A.makeEmptySave();
  names.forEach((n, i) => A.writeRecord(save, i, songRecord(n, first + i, version), A.CURRENT_LAYOUT));
  return save;
}

/** A 64 KB legacy (v1) battery holding `names` at record `version`: the RSAV header at 0x6000, as makeEmptySave writes
 *  the current one. */
export function legacySave(names: string[], version = 3, first = 1): Uint8Array {
  const save = new Uint8Array(A.kSaveSize);
  save.set([0x52, 0x53, 0x41, 0x56], A.LEGACY_LAYOUT.offset);
  save[A.LEGACY_LAYOUT.offset + 4] = A.LEGACY_LAYOUT.version;
  names.forEach((n, i) => A.writeRecord(save, i, songRecord(n, first + i, version), A.LEGACY_LAYOUT));
  return save;
}

/** `save` with `model` expanded into banks 0 to 3 as its working song, linked to slot `linkedTo` (null: unlinked). */
export function withWorking(save: Uint8Array, model: any, linkedTo: number | null): Uint8Array {
  const out = save.slice();
  out.set(A.writeWorking(model), 0);
  out[A.BANK_DATA * A.WRAM_BANK_SIZE + A.SAVE_CURRENT_ENTRY_OFFSET] = linkedTo ?? 0xff;
  return out;
}

/** `save` in a cart's 65 KB battery file (the 64 KB image and a 1 KB tail), the container the old fixtures were. */
export function srm(save: Uint8Array): Uint8Array {
  const out = new Uint8Array(0x10400);
  out.set(save, 0);
  return out;
}

/** The stand-ins, each named after the real save's shape it takes, at its records' version: one v5 song whose working
 *  song (the live RAM, so a v7 model) is linked to it and differs; five v3 songs; one v5 song; one v5 record. */
export const currentOne = (): Uint8Array => withWorking(currentSave(["MYSONG"], 5), songModel("MYSONG", 42), 0);
export const legacyFive = (): Uint8Array => legacySave(FIVE, 3);
export const legacyOne = (): Uint8Array => legacySave(["EXTRA"], 5, 9);
export const extraRecord = (): Uint8Array => songRecord("EXTRA", 9, 5);
