// risa's own catalogs, over its synthetic ROM and real batteries: the tracker registry's resolution of the risa roles,
// the asset catalog's base-slot parse, the song catalog's list and working-song readers, and the cart's name marker.
// These cases were the risa halves of assetCatalog, songCatalog and romName, which now ride LSDj and trackfix; the
// risa-specific parse stays here, with the cart, and leaves with it.
import "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import { risaAssetCatalog } from "@retroplug/risa/risaAssetCatalog";
import { risaSongCatalog } from "@retroplug/risa/risaSongCatalog";
import { loadSongToWorkingInSav } from "@retroplug/risa/risaSongOps";
import { normalizeSaveContainer } from "@retroplug/risa/risaSav";
import { BANK_DATA, WRAM_BANK_SIZE, SAVE_CURRENT_ENTRY_OFFSET } from "@retroplug/risa/codec/constants";
import { savBytes } from "@retroplug/risa/testFixtures";
import { resolveTracker, resolveAssetCatalog, resolveSongCatalog } from "../../src/trackerRegistry";
import { gbRomBattery } from "../systems/fixtures";
import { risaRomFull } from "../systems/cartFixtures";

test("resolveAssetCatalog and resolveSongCatalog select risa's catalogs by its marker role", () => {
  const roles = [{ kind: "risa", config: {} }, { kind: "risa-assets", config: {} }];
  expect(resolveAssetCatalog(roles)).toBe(risaAssetCatalog);
  expect(resolveSongCatalog(roles)).toBe(risaSongCatalog);
  expect(risaAssetCatalog.assetRole).toBe("risa-assets");
  expect(risaAssetCatalog.types.map((t) => t.kind)).toEqual(["theme", "font", "kit"]);
  // only kits are addable (Add.../Delete)
  expect(risaAssetCatalog.types.filter((t) => t.addable).map((t) => t.kind)).toEqual(["kit"]);
  expect(risaSongCatalog.markerRole).toBe("risa");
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
  expect(risaAssetCatalog.baseSlots(gbRomBattery(), "theme")).toEqual([]); // not a risa image
});

test("risa catalog lists the RSAV catalog + reads the working-song name after a Load", () => {
  const battery = normalizeSaveContainer(savBytes("v2_blumarbl")).save;
  expect(risaSongCatalog.list(battery).map((s) => s.name)).toEqual(["BLUMARBL"]);
  // Promote song 0 into working memory → workingName reads the N8T working-song name back.
  const loaded = loadSongToWorkingInSav(battery, 0)!;
  expect(loaded).toBeTruthy();
  expect(risaSongCatalog.workingName(loaded)).toBe("BLUMARBL");
  expect(risaSongCatalog.workingSongOutsideBattery).toBe(undefined); // as LSDj's: part of the battery image
});

test("risaSongCatalog.workingSong reports name + LINK state, and leaves the show/hide call to workingSongDirty", () => {
  const curOff = BANK_DATA * WRAM_BANK_SIZE + SAVE_CURRENT_ENTRY_OFFSET;
  const saved = normalizeSaveContainer(savBytes("v2_blumarbl")).save; // curEntry 0 → linked to slot 0
  expect(risaSongCatalog.workingSong!(saved)).toEqual({ name: "BLUMARBL", linked: true });

  // Unlinking changes the LINK state it reports - and nothing else. It does not claim the song is worth a
  // row: on a battery whose working song IS slot 0 (what a Load leaves behind), the content is still
  // committed, and workingSongDirty - the row's actual gate - says so.
  const unlinked = loadSongToWorkingInSav(saved, 0)!;
  unlinked[curOff] = 0xff;
  expect(risaSongCatalog.workingSong!(unlinked)).toEqual({ name: "BLUMARBL", linked: false });
  expect(risaSongCatalog.workingSongDirty!(unlinked)).toBe(false); // committed to slot 0 → no row, no prompt
});

test("risa romName reads the embedded 'RISA V' PRG marker", () => {
  const risaTracker = resolveTracker([{ kind: "risa", config: {} }])!;
  const rom = new Uint8Array(0x400);
  const marker = "RISA V2.2.1";
  for (let i = 0; i < marker.length; i++) rom[0x100 + i] = marker.charCodeAt(i);
  expect(risaTracker.romName(rom)).toBe("risa v2.2.1");
  expect(risaTracker.romName(new Uint8Array(0x400))).toBe(null); // no marker → null
});
