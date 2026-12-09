// The Songs menu's "import from a .sav" feature: validate a source save against the loaded cart's console,
// then a checkbox picker imports the chosen songs. Covers the console-agnostic hook helpers (planImport /
// buildImportModal / applyImport in ui/app/songImport) plus the per-console SongCatalog validation +
// subset import, driven through the composed stores like the other menu tests.
//
// The write cycle (applyImport) is asserted against the last constructCall's sramBytes — the bytes handed
// to the rebuild — because MockBackend doesn't round-trip a loadSram back through readSram (see
// lsdj-songs.test.ts, which asserts the same way).
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { composeAppStores, type AppStores } from "../../src/appStores";
import { planImport, buildImportModal, applyImport, type PickState, type ImportPending } from "../../ui/app/songImport";
import { buildInstanceMenu, type MenuContext } from "../../ui/screens/menu/menuDefs";
import type { MenuItem } from "@retroplug/ui/menu";
import type { SystemView } from "../../src/systemsStore";
import { savFrom, injectSong, listProjects, isLsdjSav } from "@retroplug/lsdj";
import { sameBytes } from "@retroplug/testing/bytes";
import { ROM_SIZE, BANK_SIZE, PALETTE_SIZE, PALETTE_CHECK } from "@retroplug/lsdj/rom";
import { gbRomBattery } from "../systems/fixtures";
import { isValidSav as isTrackfixSav, packSongs, trackfixRom, trackfixSongCatalog } from "../_trackfix";

const findItem = (items: MenuItem[], id: string) => items.find((i) => i.id === id);
const noop = () => {};
const handlers = { toggle: noop, toggleAll: noop, apply: noop, onClose: noop };
const lastSram = (be: MockBackend): Uint8Array => be.lastBoot()!.sram!.bytes;

// --- fixtures ------------------------------------------------------------------------------------------

// A full 1 MiB LSDj ROM (title "LSDJ…" → the provider attaches lsdj-sync). Mirrors lsdj-songs.test.ts.
function lsdjRom1M(): Uint8Array {
  const b = new Uint8Array(ROM_SIZE);
  b.set(gbRomBattery(), 0);
  const title = "LSDJ-V9.4.2";
  for (let i = 0; i < title.length; i++) b[0x134 + i] = title.charCodeAt(i);
  const count = 2;
  b.set(PALETTE_CHECK, 1 * BANK_SIZE + 0x100 + count * PALETTE_SIZE);
  const nb = 27 * BANK_SIZE + 0x200;
  for (let i = 0; i < 3 + 2 * count; i++) for (let j = 0; j < 4; j++) b[nb + i * 5 + j] = 0x41 + j;
  b[nb + 15 + 2 * count * 5 + 4] = 0x01;
  return b;
}

// A source LSDj sav carrying three named songs at slots 0,1,2.
function lsdjSource(): Uint8Array {
  const song = savFrom({}).subarray(0, 0x8000).slice();
  let s = savFrom({});
  s = injectSong(s, 0, "AAA", 1, song)!;
  s = injectSong(s, 1, "BBB", 2, song)!;
  s = injectSong(s, 2, "CCC", 3, song)!;
  return s;
}

// A trackfix battery holding all four slots: HOU8, HOU, DBZ, FUNK.
const TF_SONGS = [
  { name: "HOU8", note: 60 },
  { name: "HOU", note: 62 },
  { name: "DBZ", note: 64 },
  { name: "FUNK", note: 65 },
];
const TF_CATALOG = () => packSongs(TF_SONGS);

function lsdjSystem(): { be: MockBackend; stores: AppStores; sys: () => SystemView; id: number } {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/song.gb", lsdjRom1M());
  const id = stores.project.systems.addSystem("/roms/song.gb")!;
  be.setSram(id, savFrom({})); // an empty target battery
  return { be, stores, id, sys: () => stores.project.systems.view().find((s) => s.id === id)! };
}

function trackfixSystem(
  battery: Uint8Array,
): { be: MockBackend; stores: AppStores; id: number; sys: () => SystemView } {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/song.rpfix", trackfixRom("TRAKFIX1"));
  const id = stores.project.systems.addSystem("/roms/song.rpfix")!;
  be.setSram(id, battery);
  return { be, stores, id, sys: () => stores.project.systems.view().find((s) => s.id === id)! };
}

// --- validation predicates ------------------------------------------------------------------------------

test("isLsdjSav / trackfix's isValidSav accept their own console and reject the other + garbage", () => {
  const lsdj = lsdjSource();
  const tf = TF_CATALOG();
  expect(isLsdjSav(lsdj)).toBe(true);
  expect(isLsdjSav(tf)).toBe(false);
  expect(isLsdjSav(new Uint8Array(16))).toBe(false);
  expect(isTrackfixSav(tf)).toBe(true);
  expect(isTrackfixSav(lsdj)).toBe(false);
  expect(isTrackfixSav(new Uint8Array(16))).toBe(false);
});

// --- planImport (validate + list) -----------------------------------------------------------------------

test("planImport lists a same-console source's songs (all checked) and rejects a wrong-console save", () => {
  const { sys } = lsdjSystem();
  const ok = planImport(sys(), lsdjSource());
  expect(ok.kind).toBe("pick");
  const pick = ok as PickState;
  expect(pick.songs.map((s) => s.name)).toEqual(["AAA", "BBB", "CCC"]);
  expect([...pick.checked].sort()).toEqual([0, 1, 2]); // every song checked by default

  const bad = planImport(sys(), TF_CATALOG()); // a trackfix sav in an LSDj cart
  expect(bad.kind).toBe("notice");
  expect((bad as { body: string }).body).toBe("Not a valid LSDj save.");
});

test("planImport rejects a wrong-console save for trackfix too, and reports a source with no songs", () => {
  const { sys } = trackfixSystem(TF_CATALOG());
  const bad = planImport(sys(), lsdjSource());
  expect(bad.kind).toBe("notice");
  expect((bad as { body: string }).body).toBe("Not a valid Trackfix save.");

  const empty = planImport(sys(), new Uint8Array(32)); // 32 zero bytes: a valid blank battery, no songs
  expect(empty.kind).toBe("notice");
  expect((empty as { body: string }).body).toBe("No songs found in that save.");
});

// --- buildImportModal (the checkbox tree) ---------------------------------------------------------------

test("buildImportModal renders ASCII checkbox rows, an Import(N) button, and the notice/OK tree", () => {
  const { sys } = lsdjSystem();
  const pick = planImport(sys(), lsdjSource()) as PickState;

  const tree = buildImportModal(pick, handlers);
  expect(tree.title).toBe("Import Songs");
  expect(findItem(tree.items, "import-song-0")?.label).toBe("[x] AAA"); // checked by default
  expect(findItem(tree.items, "import-all")?.label).toBe("Select None"); // all checked → offers "None"
  expect(findItem(tree.items, "import-do")?.label).toBe("Import (3)");
  expect(findItem(tree.items, "import-do")?.disabled).toBeFalsy();

  // None checked → an unchecked row + a disabled Import (0).
  const none: PickState = { ...pick, checked: new Set() };
  const t2 = buildImportModal(none, handlers);
  expect(findItem(t2.items, "import-song-1")?.label).toBe("[ ] BBB");
  expect(findItem(t2.items, "import-all")?.label).toBe("Select All");
  expect(findItem(t2.items, "import-do")?.disabled).toBe(true);

  // A notice → title + body + a single OK.
  const notice: ImportPending = { kind: "notice", title: "Cannot import", body: "Not a valid LSDj save." };
  const nt = buildImportModal(notice, handlers);
  expect(nt.title).toBe("Cannot import");
  expect(findItem(nt.items, "import-notice-ok")?.label).toBe("OK");
  // The body is a statement, not an option: disabled, so the cursor starts on OK and Enter dismisses.
  expect(findItem(nt.items, "import-notice-body")?.disabled).toBe(true);
});

// --- applyImport (the write cycle) ----------------------------------------------------------------------

test("applyImport writes only the checked LSDj songs into the live battery", () => {
  const { be, stores, sys } = lsdjSystem();
  const pick = planImport(sys(), lsdjSource()) as PickState;
  const subset: PickState = { ...pick, checked: new Set([0, 2]) }; // AAA + CCC, skip BBB

  expect(applyImport(stores, subset)).toEqual({ requested: 2, imported: 2 });
  expect(listProjects(lastSram(be)).map((p) => p.name)).toEqual(["AAA", "CCC"]); // BBB not imported
});

test("applyImport appends only the checked trackfix songs into the live catalog", () => {
  const target = packSongs(TF_SONGS.slice(0, 2)); // two of the four slots are free
  const { be, stores, sys } = trackfixSystem(target);
  const pick = planImport(sys(), TF_CATALOG()) as PickState;
  const subset: PickState = { ...pick, checked: new Set([0, 2]) }; // HOU8 + DBZ

  expect(applyImport(stores, subset)).toEqual({ requested: 2, imported: 2 });
  expect(trackfixSongCatalog.list(lastSram(be)).map((s) => s.name)).toEqual(["HOU8", "HOU", "HOU8", "DBZ"]);
});

test("applyImport into a full trackfix battery reports the shortfall (imported < requested)", () => {
  const { be, stores, sys } = trackfixSystem(TF_CATALOG()); // all four slots used
  const pick = planImport(sys(), TF_CATALOG()) as PickState;
  const before = be.bootedIds.length;
  expect(applyImport(stores, { ...pick, checked: new Set([0, 1]) })).toEqual({ requested: 2, imported: 0 });
  expect(be.bootedIds.length).toBe(before); // nothing landed, so nothing was rebuilt
});

test("applyImport preserves the target's existing songs AND live working song (end to end)", () => {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/song.gb", lsdjRom1M());
  const id = stores.project.systems.addSystem("/roms/song.gb")!;
  // Target: one existing saved song ("MINE") + a DISTINCT unsaved working song a clobber would destroy.
  const working = savFrom({ workingSong: { settings: { tempo: 200 } } }).subarray(0, 0x8000).slice();
  let target = injectSong(savFrom({}), 0, "MINE", 9, savFrom({}).subarray(0, 0x8000).slice())!;
  target = target.slice();
  target.set(working, 0);
  be.setSram(id, target);

  const sys = stores.project.systems.view().find((s) => s.id === id)!;
  const pick = planImport(sys, lsdjSource()) as PickState;
  expect(applyImport(stores, { ...pick, checked: new Set([1]) }).imported).toBe(1); // import BBB only

  const out = lastSram(be);
  expect(listProjects(out).map((p) => p.name)).toEqual(["MINE", "BBB"]); // existing kept + only BBB added
  expect(sameBytes(out.subarray(0, 0x8000), working)).toBe(true); // the user's working song survived the import
});

test("applyImport reports a PARTIAL import when the target fills up (imported < requested)", () => {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/song.gb", lsdjRom1M());
  const id = stores.project.systems.addSystem("/roms/song.gb")!;
  let target = savFrom({});
  for (let i = 0; i < 31; i++) target = injectSong(target, i, `S${i}`, 1, savFrom({}).subarray(0, 0x8000).slice())!; // 31/32 used
  be.setSram(id, target);

  const sys = stores.project.systems.view().find((s) => s.id === id)!;
  const pick = planImport(sys, lsdjSource()) as PickState; // 3 source songs, but only 1 free slot
  const res = applyImport(stores, { ...pick, checked: new Set([0, 1, 2]) });
  expect(res).toEqual({ requested: 3, imported: 1 }); // one landed, the caller surfaces the shortfall
  expect(listProjects(lastSram(be)).length).toBe(32); // filled to capacity, existing 31 intact + 1 imported
});

test("applyImport with nothing checked is a no-op (no write)", () => {
  const { be, stores, sys } = lsdjSystem();
  const pick = planImport(sys(), lsdjSource()) as PickState;
  const before = be.bootedIds.length;
  expect(applyImport(stores, { ...pick, checked: new Set() })).toEqual({ requested: 0, imported: 0 });
  expect(be.bootedIds.length).toBe(before); // no rebuild → nothing written
});

// --- menu wiring: the Songs "Add..." routes a picked .sav to beginSongImport --------------------------

const submenuChildren = (items: MenuItem[], id: string): MenuItem[] => {
  const sm = items.find((i) => i.id === id);
  return sm && sm.kind === "submenu" ? sm.children ?? [] : [];
};
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

test("Songs Add... hands a picked .sav to beginSongImport (not the single-file importer)", async () => {
  const { be, stores, sys } = lsdjSystem();
  be.seed("/src/other.sav", lsdjSource()); // the source the browser resolves to
  be.queueBrowse("/src/other.sav");

  let imported: { id: number; bytes: number } | null = null;
  const ctx: MenuContext = {
    stores,
    settings: stores.project.settings(),
    userConfig: stores.userConfig.config(),
    bindings: stores.bindings.resolvedBindings(),
    systems: stores.project.systems.view(),
    recent: stores.recent.view(),
    version: "",
    newProject: () => {},
    loadProject: () => {},
    loadRomAsProject: () => {},
    beginSongImport: (s, source) => (imported = { id: s.id, bytes: source.length }),
    requestExit: () => {},
  };

  const songs = submenuChildren(submenuChildren(buildInstanceMenu({ ...ctx, system: sys() }).items, "inst-lsdj"), "lsdj-songs");
  findItem(songs, "lsdj-song-add")!.onSelect!();
  await flush();

  expect(imported != null).toBe(true);
  expect(imported!.id).toBe(sys().id);
  expect(imported!.bytes).toBe(lsdjSource().length); // the whole .sav was handed off (not single-song import)
});
