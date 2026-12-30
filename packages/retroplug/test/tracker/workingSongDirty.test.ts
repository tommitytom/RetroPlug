// The confirm-on-Load gate: `workingSongDirty` must never cry wolf. A prompt that fires when nothing
// would be lost teaches users to dismiss it, which is worse than no prompt at all - so the headline
// property here is NO FALSE POSITIVES: immediately after loading a song into working memory, the working
// song IS that slot, and the catalog must say clean. The mirror property (a real edit is caught) guards
// the other direction, where the cost is silent data loss.
//
// Live-cart stability (the clock ticking under a running core) is the twin of this file in
// test-native/tracker-working-dirty.test.ts.
//
// LSDj's working song is in its battery; trackfix's (the fixture tracker cart) is in work RAM beside it, so its verdict
// reads both. risa's twins are in risa's repo, test/cli/catalog.test.ts.
import "../_trackfix";
import { test, expect } from "@retroplug/testing";
import { lsdjSongCatalog } from "@retroplug/lsdj/lsdjSongCatalog";
import { savBytes as lsdjSav } from "@retroplug/lsdj/testFixtures";
import { loadSongToWorking } from "@retroplug/lsdj/codec/sav";
import { blankSav, packSongs, trackfixIntegration, trackfixRam, trackfixSongCatalog as tf } from "../_trackfix";

const LSDJ_KEYS = ["all", "happy_birthday", "lsdj499", "lsdj620", "lsdj668", "lsdj671", "lsdj690", "lsdj732", "lsdj790", "lsdj798", "lsdj834", "lsdj888"];

test("lsdj: a freshly loaded song is NEVER reported dirty (no false positives, whole corpus)", () => {
  let checked = 0;
  for (const key of LSDJ_KEYS) {
    const sav = lsdjSav(key);
    for (const s of lsdjSongCatalog.list(sav)) {
      const loaded = loadSongToWorking(sav, s.index);
      if (!loaded) continue; // empty slot
      expect(lsdjSongCatalog.workingSongDirty!(loaded)).toBe(false);
      checked++;
    }
  }
  console.log(`[working-dirty] lsdj: ${checked} slot loads across ${LSDJ_KEYS.length} savs, all clean`);
  expect(checked > 0).toBe(true);
});

test("lsdj: an edit to working memory IS caught, and an unlinked working song is always dirty", () => {
  const sav = lsdjSav("all");
  const slot = lsdjSongCatalog.list(sav)[0].index;
  const loaded = loadSongToWorking(sav, slot)!;
  expect(lsdjSongCatalog.workingSongDirty!(loaded)).toBe(false);

  // Poke a byte of the working song (0x0000..0x8000) - the song no longer matches its slot.
  const edited = loaded.slice();
  edited[0x100] ^= 0xff;
  expect(lsdjSongCatalog.workingSongDirty!(edited)).toBe(true);

  // Unlinked is dirty for LSDj, WITHOUT scanning the catalog for a matching slot - unlike risa's twin,
  // which needs that scan because its load leaves the working song unlinked. LSDj's load always stamps
  // activeProjectIndex, so unlinked means a fresh sav or a deleted active slot: the content really is gone.
  // The scan costs some 74 ms on a full 32-song sav on a per-menu-build path, to suppress a prompt in a case
  // LSDj does not produce. Both a pristine and an edited working song answer dirty here.
  const unlinkedPristine = loaded.slice();
  unlinkedPristine[0x8140] = 0xff;
  expect(lsdjSongCatalog.workingSongDirty!(unlinkedPristine)).toBe(true);

  const unlinkedAndEdited = edited.slice();
  unlinkedAndEdited[0x8140] = 0xff;
  expect(lsdjSongCatalog.workingSongDirty!(unlinkedAndEdited)).toBe(true);
});

test("lsdj: a corrupt or undersized battery answers instead of throwing", () => {
  const good = loadSongToWorking(lsdjSav("all"), 0)!;

  // Block data that decompressProject THROWS on (verified: "decompress overflowed 0x8000 bytes"). Both
  // paths must land on DIRTY, because a slot that cannot be read cannot vouch for the working song.
  // Asserting the DIRECTION is the point: "fail toward warning" is the contract, and a weaker check like
  // `typeof x === "boolean"` holds just as well when a decode failure silently reports clean - which would
  // discard the song with no prompt, the one outcome that costs the user work.
  const linkedCorrupt = good.slice(); // activeProjectIndex still names slot 0
  linkedCorrupt.fill(0, 0x8200); // wipe the block area
  expect(lsdjSongCatalog.workingSongDirty!(linkedCorrupt)).toBe(true);

  const unlinkedCorrupt = linkedCorrupt.slice();
  unlinkedCorrupt[0x8140] = 0xff; // now the SCAN runs, and every slot it tries throws
  expect(lsdjSongCatalog.workingSongDirty!(unlinkedCorrupt)).toBe(true);

  // An active pointer naming a slot that owns nothing.
  const danglingActive = good.slice();
  danglingActive[0x8140] = 31; // no blocks are tagged 31 in this fixture
  expect(lsdjSongCatalog.workingSongDirty!(danglingActive)).toBe(true);

  // Too small to be a sav at all: no signal, so no warning.
  expect(lsdjSongCatalog.workingSongDirty!(new Uint8Array(16))).toBe(false);
  expect(lsdjSongCatalog.workingSongDirty!(new Uint8Array(0))).toBe(false);
});

const PING = { name: "PING", note: 69 };
const PONG = { name: "PONG", note: 76 };

test("trackfix: a freshly loaded song is NEVER reported dirty (no false positives, every slot)", () => {
  const sav = packSongs([PING, PONG, { name: "KICK", note: 36 }]);
  let checked = 0;
  for (const s of tf.list(sav)) {
    // The integration's live load is what a Songs-menu Load pokes into RAM: it writes the slot's name and note and
    // clears the edited flag, so the cart reads exactly what the slot holds.
    const writes = trackfixIntegration.liveLoad!(new Uint8Array(0), sav, s.index, trackfixRam({ booted: true }))!;
    const ram = trackfixRam({ booted: true });
    for (const w of writes) ram.set(w.bytes, w.offset);
    expect(tf.workingName(sav, ram)).toBe(s.name);
    expect(tf.workingSongDirty!(sav, ram)).toBe(false);
    // Even with the cart's edited flag raised, a song a slot already holds loses nothing: no row, no prompt.
    ram[10] = 1;
    expect(tf.workingSongDirty!(sav, ram)).toBe(false);
    checked++;
  }
  console.log(`[working-dirty] trackfix: ${checked} slot loads, all clean`);
  expect(checked).toBe(3);
});

test("trackfix: an edit to the working song IS caught, an unedited or blank one never is", () => {
  const sav = packSongs([PING, PONG]);
  // Edited, and a note no slot holds under that name: unsaved work.
  expect(tf.workingSongDirty!(sav, trackfixRam({ booted: true, edited: true, name: "PING", note: 70 }))).toBe(true);
  // A song nothing holds at all, edited.
  expect(tf.workingSongDirty!(sav, trackfixRam({ booted: true, edited: true, name: "NEWS", note: 60 }))).toBe(true);
  // The cart does not say it was edited: nothing to lose, whatever it holds.
  expect(tf.workingSongDirty!(sav, trackfixRam({ booted: true, edited: false, name: "NEWS", note: 60 }))).toBe(false);
  // A blank song (no note) is nothing to save even when flagged edited.
  expect(tf.workingSongDirty!(sav, trackfixRam({ booted: true, edited: true }))).toBe(false);
  // Before the boot latch the RAM is the boot sequence's, not the cart's: no verdict.
  expect(tf.workingSongDirty!(sav, trackfixRam({ booted: false, edited: true, name: "NEWS", note: 60 }))).toBe(false);
});

test("trackfix: a corrupt, undersized or absent battery or RAM answers instead of throwing", () => {
  const edited = trackfixRam({ booted: true, edited: true, name: "NEWS", note: 60 });
  // A battery that cannot vouch for the working song: fail toward warning, which is the direction that costs no work.
  expect(tf.workingSongDirty!(new Uint8Array(7), edited)).toBe(true);
  expect(tf.workingSongDirty!(new Uint8Array(0), edited)).toBe(true);
  const noMagic = blankSav();
  noMagic[10] = 0x55; // not blank, no magic
  expect(tf.workingSongDirty!(noMagic, edited)).toBe(true);
  // RAM too short to read, or none at all: no signal, so no warning.
  expect(tf.workingSongDirty!(packSongs([PING]), new Uint8Array(4))).toBe(false);
  expect(tf.workingSongDirty!(packSongs([PING]))).toBe(false);
});
