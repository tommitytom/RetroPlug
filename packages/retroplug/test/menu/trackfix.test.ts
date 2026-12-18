// The trackfix instance submenu (packages/native/test/packs/console-fixture/tracker): gated on the `trackfix` marker
// role the ROM provider attaches, with a Songs submenu over the 32-byte battery and a Patches asset submenu of
// action-cycler rows. trackfix is the fixture-free vehicle for the shell's tracker menus, so this proves the shell
// builds them from a pack's ui half alone: the rows, the verbs each offers, the load guard of a working song outside
// the battery, and the two whole-ROM bake rows.
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { composeAppStores, type AppStores } from "../../src/appStores";
import { buildInstanceMenu, type MenuContext } from "../../ui/screens/menu/menuDefs";
import type { MenuAction, MenuItem } from "@retroplug/ui/menu";
import { commitTrackfixUi, packSongs, trackfixRam, trackfixRom } from "../_trackfix";
import { toneRom } from "../systems/fixtures";

commitTrackfixUi();

function ctxOf(stores: AppStores): MenuContext {
  return {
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
    beginSongImport: () => {},
    requestExit: () => {},
  };
}
const findItem = (items: MenuItem[], id: string) => items.find((i) => i.id === id);
function submenuChildren(items: MenuItem[], id: string): MenuItem[] {
  const sm = items.find((i) => i.id === id);
  return sm && sm.kind === "submenu" ? (sm.children ?? []) : [];
}
/** An inline action-cycler row's verbs: the form every asset row takes. */
function verbsOf(items: MenuItem[], id: string): MenuAction[] {
  const row = items.find((i) => i.id === id);
  return row && row.kind === "actionCycler" ? (row.actions ?? []) : [];
}
const labels = (verbs: MenuAction[]): string[] => verbs.map((v) => v.label);

const battery = () => packSongs([{ name: "ONE", note: 60 }, { name: "TWO", note: 62 }]);

function trackfixSystem(be: MockBackend, stores: AppStores): { id: number; items: () => MenuItem[] } {
  be.seed("/roms/t.rpfix", trackfixRom("TRAKFIX1"));
  const id = stores.project.systems.addSystem("/roms/t.rpfix")!;
  be.setSram(id, battery());
  const items = () => {
    const sys = stores.project.systems.view().find((s) => s.id === id)!;
    return buildInstanceMenu({ ...ctxOf(stores), system: sys }).items;
  };
  return { id, items };
}

test("the Trackfix submenu appears only for a trackfix ROM and holds Songs and Patches", () => {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/plain.rpfix", toneRom());
  const plainId = stores.project.systems.addSystem("/roms/plain.rpfix")!;
  const plain = stores.project.systems.view().find((s) => s.id === plainId)!;
  expect(plain.platform).toBe("fixture");
  expect(findItem(buildInstanceMenu({ ...ctxOf(stores), system: plain }).items, "inst-trackfix")).toBe(undefined);

  const { items } = trackfixSystem(be, stores);
  const sub = findItem(items(), "inst-trackfix")!;
  expect(sub.kind).toBe("submenu");
  expect(sub.label).toBe("Trackfix");
  const kids = submenuChildren(items(), "inst-trackfix");
  expect(findItem(kids, "trackfix-songs")?.kind).toBe("submenu");
  expect(findItem(kids, "trackfix-patchs")?.kind).toBe("submenu");
  expect(findItem(kids, "trackfix-patchs")?.label).toBe("Patches");
});

test("an unsupported trackfix build greys the submenu out as a disabled '(Unsupported Version)' row", () => {
  // The provider still attaches trackfix (the title's TRAKFIX prefix), so the cart is DETECTED; its integration has no
  // layout for build 0, so the shell offers a disabled row rather than Songs and Patches rows that read nothing.
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/old.rpfix", trackfixRom("TRAKFIX0"));
  const id = stores.project.systems.addSystem("/roms/old.rpfix")!;
  const sys = stores.project.systems.view().find((s) => s.id === id)!;
  expect(sys.roles.map((r) => r.kind).includes("trackfix")).toBe(true);
  const item = findItem(buildInstanceMenu({ ...ctxOf(stores), system: sys }).items, "inst-trackfix")!;
  expect(item.kind).toBe("action"); // a disabled leaf, not the submenu
  expect(item.label).toBe("Trackfix (Unsupported Version)");
  expect(item.disabled).toBe(true);
});

test("Songs leads with Add... and lists the battery's slots, each with its verbs", () => {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  const { items } = trackfixSystem(be, stores);
  const songs = submenuChildren(submenuChildren(items(), "inst-trackfix"), "trackfix-songs");
  expect(findItem(songs, "trackfix-song-add")?.kind).toBe("action");
  expect(songs.filter((s) => s.kind === "submenu").map((s) => s.label)).toEqual(["[0] ONE", "[1] TWO"]);
  const row = submenuChildren(songs, "trackfix-song-1");
  expect(findItem(row, "trackfix-song-1-load")?.kind).toBe("action"); // the working song is clean
  expect(findItem(row, "trackfix-song-1-export")?.kind).toBe("action");
  expect(findItem(row, "trackfix-song-1-replace")?.kind).toBe("prompt");
  expect(findItem(row, "trackfix-song-1-delete")?.kind).toBe("prompt");
  expect(findItem(row, "trackfix-song-1-up")?.kind).toBe("action");
  expect(findItem(row, "trackfix-song-1-down")?.disabled).toBe(true); // the last song cannot move down
  expect(findItem(submenuChildren(songs, "trackfix-song-0"), "trackfix-song-0-up")?.disabled).toBe(true);
  // This cart's working song is work RAM, so the menu builds no [working] row.
  expect(songs.some((s) => s.id === "trackfix-song-working")).toBe(false);
});

test("an unsaved working song in RAM turns Load into the discard guard, because it lives outside the battery", () => {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  const { id, items } = trackfixSystem(be, stores);
  const loadOf = () => {
    const songs = submenuChildren(submenuChildren(items(), "inst-trackfix"), "trackfix-songs");
    return findItem(submenuChildren(songs, "trackfix-song-0"), "trackfix-song-0-load")!;
  };
  be.setRam(id, trackfixRam({ booted: true, edited: true, name: "NEW", note: 70 }));
  expect(loadOf().kind).toBe("submenu"); // dirty: the two real answers
  be.setRam(id, trackfixRam({ booted: true, edited: false, name: "NEW", note: 70 }));
  expect(loadOf().kind).toBe("action"); // clean: load outright
  be.setRam(id, trackfixRam({ booted: true, edited: true, name: "ONE", note: 60 }));
  expect(loadOf().kind).toBe("action"); // edited but already saved in a slot
});

test("Patches shows [0] SQR and [1] PLS as action cyclers with Export, Replace, Delete, and Add... first", () => {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  const { items } = trackfixSystem(be, stores);
  const patches = submenuChildren(submenuChildren(items(), "inst-trackfix"), "trackfix-patchs");
  expect(patches[0].id).toBe("trackfix-patch-add");
  expect(patches[0].label).toBe("Add...");
  const rows = patches.filter((i) => i.kind === "actionCycler");
  expect(rows.map((r) => r.label)).toEqual(["[0] SQR", "[1] PLS"]);
  expect(labels(verbsOf(patches, "trackfix-patch-0"))).toEqual(["Export...", "Replace...", "Delete"]);
  expect(labels(verbsOf(patches, "trackfix-patch-1"))).toEqual(["Export...", "Replace...", "Delete"]);
});

test("an override adds Remove Override and a mark, and wakes the two whole-ROM rows", () => {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  const { id, items } = trackfixSystem(be, stores);
  const tracker = () => submenuChildren(items(), "inst-trackfix");
  // With nothing overridden the bake rows exist and are greyed.
  expect(findItem(tracker(), "trackfix-patch-rom")?.label).toBe("Patch ROM in Place");
  expect(findItem(tracker(), "trackfix-patch-rom")?.disabled).toBe(true);
  expect(findItem(tracker(), "trackfix-export-patched-rom")?.label).toBe("Export Patched ROM...");
  expect(findItem(tracker(), "trackfix-export-patched-rom")?.disabled).toBe(true);

  stores.project.systems.setRoleConfig(id, "trackfix-assets", { overrides: [{ type: "patch", slot: 1, name: "ZAP" }] });
  const patches = () => submenuChildren(tracker(), "trackfix-patchs");
  expect(patches().filter((i) => i.kind === "actionCycler").map((r) => r.label)).toEqual(["[0] SQR", "[1] ZAP ~"]);
  const overridden = labels(verbsOf(patches(), "trackfix-patch-1"));
  expect(overridden).toEqual(["Export...", "Replace...", "Delete", "Remove Override"]);
  expect(labels(verbsOf(patches(), "trackfix-patch-0"))).toEqual(["Export...", "Replace...", "Delete"]);
  expect(findItem(tracker(), "trackfix-patch-rom")?.disabled).toBeFalsy();
  expect(findItem(tracker(), "trackfix-export-patched-rom")?.disabled).toBeFalsy();
});

test("Waves is a picker list: the live row has no Select, the other leads with it, and none is addable", () => {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  const { id, items } = trackfixSystem(be, stores);
  const tracker = () => submenuChildren(items(), "inst-trackfix");
  expect(findItem(tracker(), "trackfix-waves")?.label).toBe("Waves");
  const waves = () => submenuChildren(tracker(), "trackfix-waves");
  expect(findItem(waves(), "trackfix-wave-add")).toBe(undefined); // not addable
  expect(waves().map((r) => r.label)).toEqual(["[0] SINE *", "[1] SAW"]);
  expect(labels(verbsOf(waves(), "trackfix-wave-0"))).toEqual(["Export...", "Replace..."]);
  expect(labels(verbsOf(waves(), "trackfix-wave-1"))).toEqual(["Select", "Export...", "Replace..."]);

  // Select writes the live wave through the role config, so the mark and the verbs swap.
  const select = verbsOf(waves(), "trackfix-wave-1")[0];
  select.onSelect();
  expect(stores.project.systems.view().find((s) => s.id === id)!.roles.find((r) => r.kind === "trackfix-assets")!
    .config).toEqual({ overrides: [], settings: { wave: 1 } });
  expect(waves().map((r) => r.label)).toEqual(["[0] SINE", "[1] SAW *"]);
  expect(labels(verbsOf(waves(), "trackfix-wave-0"))).toEqual(["Select", "Export...", "Replace..."]);
  expect(labels(verbsOf(waves(), "trackfix-wave-1"))).toEqual(["Export...", "Replace..."]);

  // A wave override changes the list's mark and wakes Remove Override, but never the patch count (byte 7).
  stores.project.systems.setRoleConfig(id, "trackfix-assets", { overrides: [{ type: "wave", slot: 0, name: "ZZZZ" }] });
  expect(waves().map((r) => r.label)).toEqual(["[0] ZZZZ ~", "[1] SAW *"]);
  expect(labels(verbsOf(waves(), "trackfix-wave-0"))).toEqual(["Select", "Export...", "Replace...", "Remove Override"]);
});

test("Trackfix leads with a Live Wave cycler, and its Reset row exists exactly while the saw is pinned", () => {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  const { id, items } = trackfixSystem(be, stores);
  const tracker = () => submenuChildren(items(), "inst-trackfix");
  const wave = () => findItem(tracker(), "trackfix-set-wave")!;
  const roleConfigOf = () =>
    stores.project.systems.view().find((s) => s.id === id)!.roles.find((r) => r.kind === "trackfix-assets")!.config;

  // The rows lead the submenu, ahead of Songs and the asset lists, fenced off by their separator.
  expect(tracker().slice(0, 2).map((i) => i.id)).toEqual(["trackfix-set-wave", "trackfix-settings-sep"]);
  expect(wave().kind).toBe("cycler");
  expect(wave().label).toBe("Live Wave: SINE");
  expect(findItem(tracker(), "trackfix-set-reset")).toBe(undefined);

  // Stepping writes the role config, and Reset (with its own separator) appears while the saw is pinned.
  wave().onSelect!();
  expect(roleConfigOf()).toEqual({ overrides: [], settings: { wave: 1 } });
  expect(wave().label).toBe("Live Wave: SAW");
  expect(tracker().slice(0, 4).map((i) => i.id)).toEqual([
    "trackfix-set-wave",
    "trackfix-set-sep",
    "trackfix-set-reset",
    "trackfix-settings-sep",
  ]);
  const reset = findItem(tracker(), "trackfix-set-reset")!;
  expect(reset.label).toBe("Reset Live Wave");
  expect(reset.kind).toBe("action");
  expect(reset.keepOpen).toBeFalsy(); // an action row without keepOpen: the menu closes on it

  // The cycler steps back too, and the schema stores no wave 0, so Reset leaves with the pin.
  wave().onCycle!(-1);
  expect(wave().label).toBe("Live Wave: SINE");
  expect(roleConfigOf()).toEqual({ overrides: [] });
  expect(findItem(tracker(), "trackfix-set-reset")).toBe(undefined);

  // Reset itself clears the pin and reloads the system, which takes a new id, so the config is read off the only one.
  wave().onSelect!();
  findItem(tracker(), "trackfix-set-reset")!.onSelect!();
  const reloadedViews = stores.project.systems.view();
  expect(reloadedViews.length).toBe(1);
  const reloaded = reloadedViews[0];
  expect(reloaded.id === id).toBe(false); // Reset reloaded the system, which took a new id
  expect(reloaded.roles.find((r) => r.kind === "trackfix-assets")!.config).toEqual({ overrides: [] });
});
