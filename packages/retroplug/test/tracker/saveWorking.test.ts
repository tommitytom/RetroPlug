// "Save to catalog" - the third button on the Load confirm, and the only one that PRESERVES the work.
// The property that matters: after saving, the working song must read CLEAN (it is now committed), and
// every other saved song must be untouched. If saving didn't actually clear the dirty flag, the user
// would save, be prompted again, and reasonably conclude the save did nothing.
//
// LSDj keeps its working song in the battery; trackfix (the fixture tracker cart) keeps it in work RAM, as smsggdj
// does, and commits it into the battery's tracked slot or the first free one. risa's in-battery cases are in
// packages/risa/test/cli/catalog.test.ts.
import "../_trackfix";
import { test, expect } from "@retroplug/testing";
import { workingSongTargets } from "@retroplug/tracker/songCatalog";
import type { SongCatalog, WorkingSongImage } from "@retroplug/tracker/songCatalog";
import { lsdjSongCatalog } from "@retroplug/lsdj/lsdjSongCatalog";
import { savBytes as lsdjSav } from "@retroplug/lsdj/testFixtures";
import { loadSongToWorking, decompressSlot, savSongName } from "@retroplug/lsdj/codec/sav";
import { saveWorkingToCatalog, canSaveWorkingToCatalog } from "@retroplug/lsdj/lsdjSongOps";
import { sameBytes } from "@retroplug/testing/bytes";
import { blankSav, imageOf, packSongs, trackfixSongCatalog as tf, writeSlot } from "../_trackfix";

test("lsdj: saving a LINKED working song updates its own slot and clears the dirty flag", () => {
  const sav = lsdjSav("all");
  const slot = lsdjSongCatalog.list(sav)[0].index;
  const name = savSongName(sav, slot);
  const other = lsdjSongCatalog.list(sav)[1];
  const otherBefore = decompressSlot(sav, other.index)!;

  // Load, then edit - the "worked on it for an hour" state.
  const edited = loadSongToWorking(sav, slot)!;
  edited[0x100] ^= 0xff;
  expect(lsdjSongCatalog.workingSongDirty!(edited)).toBe(true);

  const saved = saveWorkingToCatalog(edited)!;
  expect(saved != null).toBeTruthy();
  // Now committed: the prompt must not fire again.
  expect(lsdjSongCatalog.workingSongDirty!(saved)).toBe(false);
  // It updated its OWN slot (no duplicate), keeping the name.
  expect(lsdjSongCatalog.list(saved).length).toBe(lsdjSongCatalog.list(sav).length);
  expect(savSongName(saved, slot)).toBe(name);
  // The stored slot now holds the edit.
  expect(sameBytes(decompressSlot(saved, slot)!, saved.subarray(0, 0x8000))).toBe(true);
  // Every other song is byte-for-byte untouched.
  expect(sameBytes(decompressSlot(saved, other.index)!, otherBefore)).toBe(true);
});

test("lsdj: saving an UNLINKED working song claims a free slot under the given name", () => {
  const sav = lsdjSav("all");
  const before = lsdjSongCatalog.list(sav).length;
  const unlinked = loadSongToWorking(sav, lsdjSongCatalog.list(sav)[0].index)!;
  unlinked[0x100] ^= 0xff; // edited, so it no longer matches ANY slot...
  unlinked[0x8140] = 0xff; // ...and names none either: committed nowhere
  expect(lsdjSongCatalog.workingSongDirty!(unlinked)).toBe(true);
  expect(canSaveWorkingToCatalog(unlinked)).toBe(true);

  const saved = saveWorkingToCatalog(unlinked, "NEWSONG")!;
  expect(saved != null).toBeTruthy();
  expect(lsdjSongCatalog.workingSongDirty!(saved)).toBe(false);
  expect(lsdjSongCatalog.list(saved).length).toBe(before + 1);
  expect(lsdjSongCatalog.list(saved).some((s) => s.name === "NEWSONG")).toBe(true);
});

test("lsdj: a full catalog reports it can't take an unlinked song rather than failing silently", () => {
  // 32 occupied slots: every alloc-table entry owned, so freeSongSlot finds nothing.
  const sav = lsdjSav("all").slice();
  for (let i = 0; i < 191; i++) sav[0x8100 + i] = i % 32;
  const unlinked = sav.slice();
  unlinked[0x8140] = 0xff;
  expect(canSaveWorkingToCatalog(unlinked)).toBe(false);
  expect(saveWorkingToCatalog(unlinked, "NOPE")).toBe(null);
});

test("workingSongTargets matches by name only, case/padding-insensitively, and is console-agnostic", () => {
  // It reads nothing but `workingName` + `list`, so a stub pins the matching rule itself rather than any
  // one console's bytes. A working song no saved song shares a name with has no overwrite target, and the
  // menu is then right to offer only "Save as New Song".
  const stub = (working: string | null, names: string[]): SongCatalog =>
    ({ workingName: () => working, list: () => names.map((name, index) => ({ index, name })) }) as unknown as SongCatalog;
  const sav = new Uint8Array(0);

  expect(workingSongTargets(stub("SUNDOWNS", ["OAK", "SUNDOWNS", "PINE0"]), sav)).toEqual([{ index: 1, name: "SUNDOWNS" }]);
  expect(workingSongTargets(stub("sundowns ", ["SUNDOWNS "]), sav)).toEqual([{ index: 0, name: "SUNDOWNS " }]);
  expect(workingSongTargets(stub("SUNDOWNS", ["OAK", "PINE0"]), sav)).toEqual([]); // nothing to overwrite
  expect(workingSongTargets(stub(null, ["OAK"]), sav)).toEqual([]); // no name to match on
  // Names are 8 chars and NOT unique. Both are offered; nothing picks between them.
  expect(workingSongTargets(stub("OAK", ["OAK", "PINE0", "OAK"]), sav).map((s) => s.index)).toEqual([0, 2]);
});

test("lsdj: an unlinked save with no name declines rather than creating a blank-named slot", () => {
  const sav = lsdjSav("all");
  const unlinked = loadSongToWorking(sav, lsdjSongCatalog.list(sav)[0].index)!;
  unlinked[0x100] ^= 0xff;
  unlinked[0x8140] = 0xff;
  // A song saved under a blank name is barely findable in the list again, so refuse instead.
  expect(saveWorkingToCatalog(unlinked)).toBe(null);
  expect(saveWorkingToCatalog(unlinked, "")).toBe(null);
  // A LINKED song still needs no name - it inherits its slot's.
  const linked = loadSongToWorking(sav, lsdjSongCatalog.list(sav)[0].index)!;
  linked[0x100] ^= 0xff;
  expect(saveWorkingToCatalog(linked) != null).toBe(true);
});

/** A trackfix working song as the shell holds it: the RAM's image, tracked to `slot` of `sav` when given. */
function working(sav: Uint8Array, name: string, note: number, slot?: number): WorkingSongImage {
  const image = imageOf(name, note, true);
  return slot === undefined ? image : { ...image, slot: tf.trackSlot!(sav, slot)! };
}

test("trackfix: saving a TRACKED working song updates its own slot, clears the dirty flag, spares the rest", () => {
  const sav = packSongs([{ name: "PING", note: 69 }, { name: "PONG", note: 76 }], 0);
  const edited = working(sav, "PING", 72, 0); // PING, played an hour, now a different note
  expect(tf.workingSongImageDirty!(sav, edited)).toBe(true);

  const done = tf.commitWorkingSong!(sav, edited);
  expect(done.ok).toBe(true);
  if (!done.ok) return;
  expect(done.index).toBe(0);
  expect(done.replaced).toBe(true);
  // In place: the same two songs, the first now holding the edit, the second byte for byte what it was.
  expect(tf.list(done.sav).map((s) => s.name)).toEqual(["PING", "PONG"]);
  expect(sameBytes(done.sav.subarray(5 + 5, 5 + 10), sav.subarray(5 + 5, 5 + 10))).toBe(true);
  expect(done.sav[5 + 4]).toBe(72);
  // Committed: the prompt must not fire again, and the save is tracked to the slot it landed in.
  expect(tf.workingSongImageDirty!(done.sav, edited)).toBe(false);
  expect(done.sav[25]).toBe(0);
});

test("trackfix: saving an UNTRACKED working song appends it to the first free slot and tracks it", () => {
  const sav = packSongs([{ name: "PING", note: 69 }], 0);
  const fresh = working(sav, "NEWS", 60); // no slot: a song the host cannot tie to one
  expect(tf.workingSongImageDirty!(sav, fresh)).toBe(true);

  const done = tf.commitWorkingSong!(sav, fresh);
  expect(done.ok && done.index).toBe(1);
  expect(done.ok && done.replaced).toBe(false);
  if (!done.ok) return;
  expect(tf.list(done.sav).map((s) => s.name)).toEqual(["PING", "NEWS"]);
  expect(done.sav[25]).toBe(1); // tracked to where it landed
  expect(tf.workingSongImageDirty!(done.sav, fresh)).toBe(false);
});

test("trackfix: a tracked slot that now holds another song is not overwritten; the save appends instead", () => {
  const sav = packSongs([{ name: "PING", note: 69 }, { name: "PONG", note: 76 }], 0);
  const mine = working(sav, "PING", 72, 0);
  // The cart's own FILES screen replaced slot 0 with a different song since the host tracked it.
  const swapped = writeSlot(sav, 0, { name: "ZZZZ", note: 50 });
  const done = tf.commitWorkingSong!(swapped, mine);
  expect(done.ok && done.replaced).toBe(false);
  if (!done.ok) return;
  expect(tf.list(done.sav).map((s) => s.name)).toEqual(["ZZZZ", "PONG", "PING"]);
});

test("trackfix: a full battery reports it can't take another song, and an unreadable one refuses by format", () => {
  const full = packSongs([
    { name: "AAAA", note: 60 },
    { name: "BBBB", note: 61 },
    { name: "CCCC", note: 62 },
    { name: "DDDD", note: 63 },
  ]);
  expect(tf.commitWorkingSong!(full, working(full, "NEWS", 70))).toEqual({ ok: false, reason: "full" });
  // Not the cart's battery: there is nothing to write a song into, and a blank song has nothing to write.
  const song = working(blankSav(), "NEWS", 70);
  expect(tf.commitWorkingSong!(new Uint8Array(7), song)).toEqual({ ok: false, reason: "format" });
  expect(tf.commitWorkingSong!(blankSav(), working(blankSav(), "NEWS", 0))).toEqual({ ok: false, reason: "format" });
});

test("trackfix: the save's own writes clear the cart's edited flag, so the cart agrees it is saved", () => {
  expect(tf.workingSongSavedWrites!()).toEqual([{ offset: 10, bytes: Uint8Array.of(0) }]);
});
