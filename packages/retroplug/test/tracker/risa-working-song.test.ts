// risa's working-song cases: Save to catalog over risa's in-battery working song (its link to a slot, the in-place and
// append saves, the legacy layout), and workingSongDirty's no-false-positive and fail-toward-warning rules over real
// risa batteries. They were the risa halves of saveWorking and workingSongDirty, whose shell cases now ride LSDj and
// trackfix; what is specific to risa's layout (the CURRENT_ENTRY link, the legacy catalog, the RSAV parse) stays here,
// with the cart, and leaves with it.
import "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import { workingSongTargets } from "@retroplug/tracker/songCatalog";
import { risaSongCatalog } from "@retroplug/risa/risaSongCatalog";
import { savBytes as risaSav } from "@retroplug/risa/testFixtures";
import {
  saveWorkingToCatalog as risaSaveWorking,
  loadSongToWorkingInSav,
  workingSongSlot,
} from "@retroplug/risa/risaSongOps";
import { normalizeSaveContainer } from "@retroplug/risa/risaSav";
import { BANK_DATA, WRAM_BANK_SIZE, SAVE_CURRENT_ENTRY_OFFSET } from "@retroplug/risa/codec/constants";

test("risa: Load links the working song to the slot it came from (the cart's own Load does the same)", () => {
  const sav = risaSav("v2_blumarbl");
  const first = risaSongCatalog.list(sav)[0];
  const loaded = loadSongToWorkingInSav(sav, first.index)!;
  // Without this the working song is orphaned from the slot it IS, and a save appends a byte-identical
  // duplicate - the state the whole working-song row used to be gated on.
  expect(workingSongSlot(loaded)).toBe(first.index);
  expect(risaSongCatalog.workingSongDirty!(loaded)).toBe(false); // nothing to lose, so no row and no prompt
});

test("risa: saving a LINKED working song updates in place instead of appending a duplicate", () => {
  const sav = risaSav("v2_blumarbl");
  const first = risaSongCatalog.list(sav)[0];
  const linked = loadSongToWorkingInSav(sav, first.index)!; // Load links it
  linked[0x40] ^= 0xff; // edited for an hour: linked, but no longer what the slot holds
  expect(risaSongCatalog.workingSongDirty!(linked)).toBe(true);

  const count = risaSongCatalog.list(linked).length;
  const saved = risaSaveWorking(linked);
  // In place: same slot count, still linked to the same slot, and clean.
  expect(risaSongCatalog.list(saved).length).toBe(count);
  expect(workingSongSlot(saved)).toBe(first.index);
  expect(risaSongCatalog.workingSongDirty!(saved)).toBe(false);
});

test("risa: saving an UNLINKED working song appends a new slot and links it", () => {
  const sav = risaSav("v2_blumarbl");
  const loaded = loadSongToWorkingInSav(sav, risaSongCatalog.list(sav)[0].index)!;
  loaded[0x2000 + 0x1e94] = 0xff; // arrived unlinked (an imported .sav, or a pre-stamp battery)...
  loaded[0x40] ^= 0xff; // ...and edited, so it matches no slot: genuinely uncommitted work
  expect(risaSongCatalog.workingSongDirty!(loaded)).toBe(true);

  const count = risaSongCatalog.list(loaded).length;
  const saved = risaSaveWorking(loaded);
  expect(risaSongCatalog.list(saved).length).toBe(count + 1);
  expect(workingSongSlot(saved)).toBe(count); // linked to the slot it landed in
  expect(risaSongCatalog.workingSongDirty!(saved)).toBe(false);
});

test("risa: saveWorkingToSlot overwrites the slot the user picked and links the working song there", () => {
  const sav = risaSav("v2_blumarbl");
  const first = risaSongCatalog.list(sav)[0];
  const detached = loadSongToWorkingInSav(sav, first.index)!;
  detached[0x2000 + 0x1e94] = 0xff; // the link was lost...
  detached[0x40] ^= 0xff; // ...and the song edited since: same name as slot 0, different content
  expect(workingSongTargets(risaSongCatalog, detached).map((s) => s.index)).toEqual([first.index]);

  const count = risaSongCatalog.list(detached).length;
  const saved = risaSongCatalog.saveWorkingToSlot!(detached, first.index)!;
  expect(risaSongCatalog.list(saved).length).toBe(count); // overwritten, not appended
  expect(workingSongSlot(saved)).toBe(first.index);
  expect(risaSongCatalog.workingSongDirty!(saved)).toBe(false);
  // The edit really did land in the stored song, not just in working memory.
  expect(risaSongCatalog.load(saved, first.index)![0x40]).toBe(detached[0x40]);
});

test("risa: saving an UNLINKED working song that a slot ALREADY holds adopts that slot, never duplicates", () => {
  const sav = risaSav("v2_blumarbl");
  const first = risaSongCatalog.list(sav)[0];
  const orphan = loadSongToWorkingInSav(sav, first.index)!;
  orphan[0x2000 + 0x1e94] = 0xff; // unlinked, but the content IS slot 0 - appending would clone it
  const count = risaSongCatalog.list(orphan).length;

  const saved = risaSaveWorking(orphan);
  expect(risaSongCatalog.list(saved).length).toBe(count); // no new song
  expect(workingSongSlot(saved)).toBe(first.index); // adopted the slot that already held it
  expect(risaSongCatalog.workingSongDirty!(saved)).toBe(false);
});

test("risa: a legacy-layout catalog is never updated in place (append or nothing)", () => {
  // A legacy catalog lives at 0x6000 and does not reserve bank 1, so the 'current entry' offset there holds
  // arbitrary working-song bytes. Treating that as a record index would overwrite a legacy record at a
  // meaningless position - the in-place branch must decline and leave every existing record intact.
  const legacy = normalizeSaveContainer(risaSav("multi_legacy")).save;
  legacy[0x2000 + 0x1e94] = 2; // a plausible-looking "current entry" that means nothing here
  const before = risaSongCatalog.list(legacy).map((s) => s.name);

  let after: string[];
  try {
    after = risaSongCatalog.list(risaSaveWorking(legacy)).map((s) => s.name);
  } catch {
    after = before; // declining outright is also acceptable - what matters is no in-place clobber
  }
  // Every original song survives, in order. An append may add one on the end; nothing may be overwritten.
  expect(after.slice(0, before.length)).toEqual(before);
});

test("risa: a freshly loaded song is NEVER reported dirty (no false positives)", () => {
  let checked = 0;
  for (const key of ["v2_blumarbl", "legacy_4xtreme", "multi_legacy"]) {
    const sav = risaSav(key);
    for (const s of risaSongCatalog.list(sav)) {
      const loaded = loadSongToWorkingInSav(sav, s.index);
      if (!loaded) continue; // legacy layout / malformed record - load declines, nothing to assert
      // Clean BOTH as loaded (risa's load leaves 'current entry' unstamped, so this is the unlinked-but-
      // committed path) and once linked - a Load must never warn about the song it just put there.
      expect(risaSongCatalog.workingSongDirty!(loaded)).toBe(false);
      const linked = loaded.slice();
      linked[BANK_DATA * WRAM_BANK_SIZE + SAVE_CURRENT_ENTRY_OFFSET] = s.index;
      expect(risaSongCatalog.workingSongDirty!(linked)).toBe(false);
      checked++;
    }
  }
  console.log(`[working-dirty] risa: ${checked} slot loads, all clean`);
  expect(checked > 0).toBe(true);
});

test("risa: an edit is caught whether or not the working song names a slot", () => {
  const sav = risaSav("v2_blumarbl");
  const first = risaSongCatalog.list(sav)[0];
  const loaded = loadSongToWorkingInSav(sav, first.index)!;

  // risa's load links 'current entry' to the slot it came from, so this is the linked path - and it is clean,
  // because the content is exactly what slot `first.index` holds.
  expect(workingSongSlot(loaded)).toBe(first.index);
  expect(risaSongCatalog.workingSongDirty!(loaded)).toBe(false);

  // The unlinked path must reach the same verdict by a different route: no slot NAMED, but the catalog scan
  // finds one whose content matches. (Batteries still arrive in this state from an imported .sav.)
  const unlinked = loaded.slice();
  unlinked[BANK_DATA * WRAM_BANK_SIZE + SAVE_CURRENT_ENTRY_OFFSET] = 0xff;
  expect(risaSongCatalog.workingSongDirty!(unlinked)).toBe(false);

  // Poke a song byte in bank 0 (chains) - a real edit the firmware would see. Caught on both paths: the
  // linked one compares against its own slot, the unlinked one finds no slot that matches.
  const editedLinked = normalizeSaveContainer(loaded).save;
  editedLinked[0x40] ^= 0xff;
  expect(risaSongCatalog.workingSongDirty!(editedLinked)).toBe(true);

  const editedUnlinked = normalizeSaveContainer(unlinked).save;
  editedUnlinked[0x40] ^= 0xff;
  expect(risaSongCatalog.workingSongDirty!(editedUnlinked)).toBe(true);
});

// --- robustness: this runs on EVERY menu build, so it must never throw --------------------------------
// decompressProject (LSDj) and parseCatalog (risa) both throw on malformed input, and a battery can be
// corrupt, hand-edited, or simply not the console we think it is. A throw here would take the whole menu
// down; the safe degraded answer is "dirty", which warns rather than silently discarding.

test("risa: an unrecognized container or legacy layout answers instead of throwing", () => {
  // Not a risa container size at all, and a blank 64 KB buffer: no catalog AND no working song ('N8T'
  // magic absent), so there is nothing to lose and nothing to warn about.
  expect(risaSongCatalog.workingSongDirty!(new Uint8Array(123))).toBe(false);
  expect(risaSongCatalog.workingSongDirty!(new Uint8Array(0x10000))).toBe(false);
  // Legacy layout overlaps the working-song banks, so there is nothing meaningful to compare.
  expect(risaSongCatalog.workingSongDirty!(risaSav("legacy_4xtreme"))).toBe(false);
});

test("risa: a working song with NO catalog at all is dirty - it is committed nowhere by definition", () => {
  // The let_go.srm shape: a cart carrying the artist's song only in working memory. Absent a catalog there
  // is no slot it could have been saved to, so it must warn on load and earn its synthetic Songs row - the
  // distinction between "no catalog" (dirty) and "legacy catalog" (unreasonable-about) that the shared
  // layout gate used to flatten into one answer.
  const save = normalizeSaveContainer(risaSav("v2_blumarbl")).save;
  save.fill(0, 0x8000); // wipe the catalog, keep the live working song in banks 0-3
  expect(risaSongCatalog.workingSongDirty!(save)).toBe(true);
});

test("risa: a catalog that fails to PARSE degrades to dirty (fail toward warning)", () => {
  // Reaches the unlinked scan and throws inside it, which the earlier layout-gate cases never do: valid
  // RSAV magic + version so chooseCatalogLayout accepts it, an unlinked working song so the scan runs, and
  // a record walk that parseCatalog rejects (a count claiming more records than `used` can hold).
  const save = normalizeSaveContainer(risaSav("v2_blumarbl")).save;
  save[BANK_DATA * WRAM_BANK_SIZE + SAVE_CURRENT_ENTRY_OFFSET] = 0xff;
  save[0x8000 + 5] = 0xff; // count = 255, far beyond the used-byte region
  expect(risaSongCatalog.workingSongDirty!(save)).toBe(true);
});
