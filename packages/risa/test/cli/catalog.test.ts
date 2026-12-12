// risa's half of RetroPlug's catalog, working-song and battery-listing tests: the catalog's answers the shell's tracker
// host asks for (the resolution of risa's roles, the asset catalog's base-slot parse, the song catalog's list and
// working-song readers, the cart's name marker, Save to catalog over the in-battery working song and the dirty rules
// that guard it, and the lines a battery listing prints). The store's flows are RetroPlug's, on its fixture tracker
// cart. Run on the synthetic batteries of ./saves.ts, at the record versions the real saves held.
// Moved from packages/retroplug/test/tracker/risa-catalogs.test.ts, risa-working-song.test.ts and
// hosts/battery-listing-risa.test.ts (part 6d-1).
import { test, expect, bootSession, menuModel, type MenuNode } from "retroplug-cli";
import { app, stage } from "./rig.js";
import { plainNes, risaRomBoot, risaRomFull } from "./fixtures.js";
import { currentOne, legacyFive, legacyOne, currentSave, srm } from "./saves.js";

const s = bootSession();
const {
  risaAssetCatalog, risaSongCatalog, risaIntegration, loadSongToWorkingInSav, normalizeSaveContainer, BANK_DATA,
  WRAM_BANK_SIZE, SAVE_CURRENT_ENTRY_OFFSET, workingSongTargets, saveWorkingToCatalog: risaSaveWorking,
  workingSongSlot, recordBytesAt, CURRENT_LAYOUT,
} = await app();

const rowOf = (items: readonly MenuNode[], id: string): MenuNode | undefined => {
  for (const i of items) {
    if (i.id === id) return i;
    const below = i.children ? rowOf(i.children, id) : undefined;
    if (below) return below;
  }
  return undefined;
};

test("resolveAssetCatalog and resolveSongCatalog select risa's catalogs by its marker role", async () => {
  const menu = await menuModel(s);
  const risaId = s.project.systems.addSystem(stage(s, "risa.nes", risaRomBoot()));
  const plainId = s.project.systems.addSystem(stage(s, "plain.nes", plainNes()));
  if (risaId == null || plainId == null) throw new Error("an image did not boot");
  try {
    // The shell resolves a system's catalogs by its marker role: a risa image gets the risa submenu with its Songs,
    // a plain NES image none.
    expect(rowOf(menu.instance(risaId).items, "inst-risa")?.kind).toBe("submenu");
    expect(rowOf(menu.instance(risaId).items, "risa-songs") != null).toBe(true);
    expect(rowOf(menu.instance(plainId).items, "inst-risa")).toBe(undefined);
  } finally {
    s.project.systems.removeSystem(risaId);
    s.project.systems.removeSystem(plainId);
  }
  expect(risaSongCatalog.markerRole).toBe("risa");
  expect(risaIntegration.markerRole).toBe("risa"); // the asset catalog resolves by it too: it names no role of its own
  expect(risaIntegration.songs).toBe(risaSongCatalog);
  expect(risaIntegration.assets).toBe(risaAssetCatalog);
  expect(risaAssetCatalog.assetRole).toBe("risa-assets");
  expect(risaAssetCatalog.types.map((t: { kind: string }) => t.kind)).toEqual(["theme", "font", "kit"]);
  // only kits are addable (Add.../Delete)
  expect(risaAssetCatalog.types.filter((t: { addable?: boolean }) => t.addable).map((t: { kind: string }) => t.kind))
    .toEqual(["kit"]);
  expect(risaSongCatalog.reorder != null).toBe(true); // risa is positional
});

test("risaAssetCatalog.baseSlots parses the base ROM's themes/fonts/kits (empty for a non-risa image)", () => {
  const rom = risaRomFull();
  const themes = risaAssetCatalog.baseSlots(rom, "theme");
  expect(themes.length).toBe(16);
  expect(themes[0]).toEqual({ slot: 0, name: "TH0" });
  const fonts = risaAssetCatalog.baseSlots(rom, "font");
  expect(fonts.length).toBe(4);
  expect(fonts[0]).toEqual({ slot: 0, name: "Font 0" }); // CHR has no name table → synthesized
  expect(risaAssetCatalog.baseSlots(rom, "kit")).toEqual([{ slot: 0, name: "TEST" }]); // only the populated slot
  expect(risaAssetCatalog.baseSlots(plainNes(), "theme")).toEqual([]); // not a risa image
});

test("risa catalog lists the RSAV catalog + reads the working-song name after a Load", () => {
  const battery = normalizeSaveContainer(currentOne()).save;
  expect(risaSongCatalog.list(battery).map((x: { name: string }) => x.name)).toEqual(["MYSONG"]);
  // Promote song 0 into working memory → workingName reads the N8T working-song name back.
  const loaded = loadSongToWorkingInSav(battery, 0)!;
  expect(loaded).toBeTruthy();
  expect(risaSongCatalog.workingName(loaded)).toBe("MYSONG");
  expect(risaSongCatalog.workingSongOutsideBattery).toBe(undefined); // as LSDj's: part of the battery image
});

test("risaSongCatalog.workingSong reports name + LINK state, and leaves the show/hide call to workingSongDirty", () => {
  const curOff = BANK_DATA * WRAM_BANK_SIZE + SAVE_CURRENT_ENTRY_OFFSET;
  const saved = normalizeSaveContainer(currentOne()).save; // curEntry 0 → linked to slot 0
  expect(risaSongCatalog.workingSong!(saved)).toEqual({ name: "MYSONG", linked: true });

  // Unlinking changes the LINK state it reports - and nothing else. It does not claim the song is worth a
  // row: on a battery whose working song IS slot 0 (what a Load leaves behind), the content is still
  // committed, and workingSongDirty - the row's actual gate - says so.
  const unlinked = loadSongToWorkingInSav(saved, 0)!;
  unlinked[curOff] = 0xff;
  expect(risaSongCatalog.workingSong!(unlinked)).toEqual({ name: "MYSONG", linked: false });
  expect(risaSongCatalog.workingSongDirty!(unlinked)).toBe(false); // committed to slot 0 → no row, no prompt
});

test("risa romName reads the embedded 'RISA V' PRG marker", () => {
  const rom = new Uint8Array(0x400);
  const marker = "RISA V2.2.1";
  for (let i = 0; i < marker.length; i++) rom[0x100 + i] = marker.charCodeAt(i);
  expect(risaIntegration.romName(rom)).toBe("risa v2.2.1");
  expect(risaIntegration.romName(new Uint8Array(0x400))).toBe(null); // no marker → null
});

// --- the working song: Save to catalog, its link to a slot, and the dirty rules -----------------------

test("risa: Load links the working song to the slot it came from (the cart's own Load does the same)", () => {
  const sav = currentOne();
  const first = risaSongCatalog.list(sav)[0];
  const loaded = loadSongToWorkingInSav(sav, first.index)!;
  // Without this the working song is orphaned from the slot it IS, and a save appends a byte-identical
  // duplicate - the state the whole working-song row used to be gated on.
  expect(workingSongSlot(loaded)).toBe(first.index);
  expect(risaSongCatalog.workingSongDirty!(loaded)).toBe(false); // nothing to lose, so no row and no prompt
});

test("risa: saving a LINKED working song updates in place instead of appending a duplicate", () => {
  const sav = currentOne();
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
  const sav = currentOne();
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
  const sav = currentOne();
  const first = risaSongCatalog.list(sav)[0];
  const detached = loadSongToWorkingInSav(sav, first.index)!;
  detached[0x2000 + 0x1e94] = 0xff; // the link was lost...
  detached[0x40] ^= 0xff; // ...and the song edited since: same name as slot 0, different content
  expect(workingSongTargets(risaSongCatalog, detached).map((x: { index: number }) => x.index)).toEqual([first.index]);

  const count = risaSongCatalog.list(detached).length;
  const saved = risaSongCatalog.saveWorkingToSlot!(detached, first.index)!;
  expect(risaSongCatalog.list(saved).length).toBe(count); // overwritten, not appended
  expect(workingSongSlot(saved)).toBe(first.index);
  expect(risaSongCatalog.workingSongDirty!(saved)).toBe(false);
  // The edit really did land in the stored song, not just in working memory.
  expect(risaSongCatalog.load(saved, first.index)![0x40]).toBe(detached[0x40]);
});

test("risa: saving an UNLINKED working song that a slot ALREADY holds adopts that slot, never duplicates", () => {
  const sav = currentOne();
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
  const legacy = normalizeSaveContainer(legacyFive()).save;
  legacy[0x2000 + 0x1e94] = 2; // a plausible-looking "current entry" that means nothing here
  const before = risaSongCatalog.list(legacy).map((x: { name: string }) => x.name);

  let after: string[];
  try {
    after = risaSongCatalog.list(risaSaveWorking(legacy)).map((x: { name: string }) => x.name);
  } catch {
    after = before; // declining outright is also acceptable - what matters is no in-place clobber
  }
  // Every original song survives, in order. An append may add one on the end; nothing may be overwritten.
  expect(after.slice(0, before.length)).toEqual(before);
});

test("risa: a freshly loaded song is NEVER reported dirty (no false positives)", () => {
  let checked = 0;
  for (const sav of [currentOne(), legacyOne(), legacyFive()]) {
    for (const song of risaSongCatalog.list(sav)) {
      const loaded = loadSongToWorkingInSav(sav, song.index);
      if (!loaded) continue; // legacy layout / malformed record - load declines, nothing to assert
      // Clean BOTH as loaded (risa's load leaves 'current entry' unstamped, so this is the unlinked-but-
      // committed path) and once linked - a Load must never warn about the song it just put there.
      expect(risaSongCatalog.workingSongDirty!(loaded)).toBe(false);
      const linked = loaded.slice();
      linked[BANK_DATA * WRAM_BANK_SIZE + SAVE_CURRENT_ENTRY_OFFSET] = song.index;
      expect(risaSongCatalog.workingSongDirty!(linked)).toBe(false);
      checked++;
    }
  }
  console.log(`[working-dirty] risa: ${checked} slot loads, all clean`);
  expect(checked > 0).toBe(true);
});

test("risa: an edit is caught whether or not the working song names a slot", () => {
  const sav = currentOne();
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
  expect(risaSongCatalog.workingSongDirty!(legacyOne())).toBe(false);
  // ... and in the cart's own 65 KB .srm container, where the container strip runs first.
  expect(risaSongCatalog.workingSongDirty!(srm(legacyOne()))).toBe(false);
});

test("risa: a working song with NO catalog at all is dirty - it is committed nowhere by definition", () => {
  // The shape of a cart carrying the artist's song only in working memory. Absent a catalog there
  // is no slot it could have been saved to, so it must warn on load and earn its synthetic Songs row - the
  // distinction between "no catalog" (dirty) and "legacy catalog" (unreasonable-about) that the shared
  // layout gate used to flatten into one answer.
  const save = normalizeSaveContainer(currentOne()).save;
  save.fill(0, 0x8000); // wipe the catalog, keep the live working song in banks 0-3
  expect(risaSongCatalog.workingSongDirty!(save)).toBe(true);
});

test("risa: a catalog that fails to PARSE degrades to dirty (fail toward warning)", () => {
  // Reaches the unlinked scan and throws inside it, which the earlier layout-gate cases never do: valid
  // RSAV magic + version so chooseCatalogLayout accepts it, an unlinked working song so the scan runs, and
  // a record walk that parseCatalog rejects (a count claiming more records than `used` can hold).
  const save = normalizeSaveContainer(currentOne()).save;
  save[BANK_DATA * WRAM_BANK_SIZE + SAVE_CURRENT_ENTRY_OFFSET] = 0xff;
  save[0x8000 + 5] = 0xff; // count = 255, far beyond the used-byte region
  expect(risaSongCatalog.workingSongDirty!(save)).toBe(true);
});

// --- a battery's listing --------------------------------------------------------------------------------

test("a risa battery lists its songs as the old listing did", () => {
  // The header names the cart, and each row is the slot, the name, the record version and its length. The header's
  // composition is the shell's (hosts/battery-listing.test.ts); what is risa's is the rows and the cart's name and
  // noun.
  const save = currentSave(["ALPHA", "BRAVO"]); // v5 records
  const listing = risaIntegration.batteryListing;
  expect(listing.name).toBe("risa");
  expect(listing.noun).toBe("song");
  const len = (i: number): number => recordBytesAt(save, CURRENT_LAYOUT, i).length;
  expect(listing.describe(save)).toEqual([`  [ 0] ALPHA  v5  ${len(0)}B`, `  [ 1] BRAVO  v5  ${len(1)}B`]);
  expect(listing.describe(new Uint8Array(0x10000))).toBe(null); // not a risa battery
});
