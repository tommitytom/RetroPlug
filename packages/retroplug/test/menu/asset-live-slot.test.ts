// An asset list whose console has a LIVE slot (the slot the cart is set to), the shared asset builder's half of it:
// the live row is marked `*` (and `*~` when it is also overridden), it offers no Select (there is nothing to select)
// while every other row leads with one, a list that is not addable carries no Delete, so a live row's verbs are Export
// and Replace alone, and Select moves the mark. BlipToaster's themes and fonts are such lists
// (test-ui/menu-action-cycler-bliptoaster.test.ts drives its Fonts list on the display); this file holds the builder's
// rules with no cart, on a test-local tracker.
//
// `livefix` is that tracker on the fixture console: one asset kind, "tone", three base slots, not addable, and a live
// slot its assets role stores as `live` (1 when unset). A ROM titled LIVEFIX is its.
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { composeAppStores, type AppStores } from "../../src/appStores";
import { buildInstanceMenu, type MenuContext } from "../../ui/screens/menu/menuDefs";
import type { MenuAction, MenuItem } from "@retroplug/ui/menu";
import { defineUi, type AssetMenuSpec } from "@retroplug/ui/contribution";
import { definePackage } from "@retroplug/core/definePackage";
import { roleConfig } from "@retroplug/core/systemRoles";
import type { AssetCatalog, AssetTypeInfo } from "@retroplug/tracker/assetCatalog";
import { APP_BUILDERS } from "../../src/packs/loadPacks";
import { commitContributions } from "../../src/contributions/registry";
import { uiRegistry } from "../../ui/contributions/uiRegistries";
import { trackfixIntegration, trackfixRom, trackfixSongCatalog } from "../_trackfix";

const TITLE = "LIVEFIX";
const TONE: AssetTypeInfo = {
  kind: "tone",
  title: "Tones",
  noun: "Tone",
  patterns: ["*.tftone"],
  ext: ".tftone",
  addable: false,
  maxSlots: 3,
};
const isLivefixRom = (rom: Uint8Array): boolean =>
  rom.length === 16 && String.fromCharCode(...rom.subarray(8, 8 + TITLE.length)) === TITLE;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const livefixCatalog: AssetCatalog = {
  assetRole: "livefix-assets",
  types: [TONE],
  baseSlots: (rom, kind) =>
    isLivefixRom(rom) && kind === "tone" ? [0, 1, 2].map((slot) => ({ slot, name: `TONE${slot}` })) : [],
  applyRoleConfig: (rom) => rom,
};
const liveOf = (config: Record<string, unknown> | undefined): number =>
  typeof config?.live === "number" ? config.live : 1;
const noop = (): void => {};
const livefixAssetSpec: AssetMenuSpec = {
  id: "livefix",
  catalog: livefixCatalog,
  exportAsset: noop,
  replaceAsset: noop,
  selectedSlot: (_host, sys, kind) => (kind === "tone" ? liveOf(roleConfig(sys.roles, "livefix-assets")) : null),
  selectSlot: (host, sys, _kind, slot) => {
    const config = roleConfig(sys.roles, "livefix-assets") ?? {};
    host.systems.setRoleConfig(sys.id, "livefix-assets", { ...config, live: slot });
  },
};

commitContributions([
  ...APP_BUILDERS.app!(
    "livefix",
    definePackage({
      roles: [
        { kind: "livefix", category: "feature", schema: { parse: () => ({}) } },
        {
          kind: "livefix-assets",
          category: "feature",
          schema: {
            parse: (raw: unknown) => ({
              overrides: isRecord(raw) && Array.isArray(raw.overrides) ? raw.overrides : [],
              ...(isRecord(raw) && typeof raw.live === "number" ? { live: raw.live } : {}),
            }),
          },
        },
      ],
      romProviders: [
        (rom) =>
          rom.platform === "fixture" && isLivefixRom(rom.header.subarray(0, 16))
            ? [{ kind: "livefix", config: {} }, { kind: "livefix-assets", config: { overrides: [] } }]
            : [],
      ],
      trackerIntegrations: [
        {
          ...trackfixIntegration,
          id: "livefix",
          label: "Livefix",
          markerRole: "livefix",
          songs: { ...trackfixSongCatalog, markerRole: "livefix" },
          assets: livefixCatalog,
          romName: () => "livefix1",
          render: undefined,
          batteryListing: undefined,
        },
      ],
    }),
  ),
  {
    registry: uiRegistry,
    pkg: "livefix",
    items: [defineUi({ trackers: [{ id: "livefix", asset: livefixAssetSpec }] })],
  },
]);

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
function submenuChildren(items: MenuItem[], id: string): MenuItem[] {
  const sm = items.find((i) => i.id === id);
  return sm && sm.kind === "submenu" ? (sm.children ?? []) : [];
}

function livefix(path = "/roms/live.rpfix"): {
  be: MockBackend;
  stores: AppStores;
  id: number;
  inst: () => MenuItem[];
  tones: () => MenuItem[];
} {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed(path, trackfixRom(`${TITLE}1`));
  const id = stores.project.systems.addSystem(path)!;
  const inst = () =>
    submenuChildren(
      buildInstanceMenu({ ...ctxOf(stores), system: stores.project.systems.view()[0] }).items,
      "inst-livefix",
    );
  const tones = () => submenuChildren(inst(), "livefix-tones");
  return { be, stores, id, inst, tones };
}

const verbsOf = (row: MenuItem | undefined): string[] =>
  row && row.kind === "actionCycler" ? (row.actions ?? []).map((a: MenuAction) => a.label) : [];

test("the live row is marked `*` and offers Export and Replace alone; every other row leads with Select", () => {
  const { tones } = livefix();
  const rows = tones();
  // Not addable: no Add... row, and no row carries Delete.
  expect(rows.map((r) => r.label)).toEqual(["[0] TONE0", "[1] TONE1 *", "[2] TONE2"]);
  expect(rows.every((r) => r.kind === "actionCycler")).toBe(true);
  expect(verbsOf(rows[1])).toEqual(["Export...", "Replace..."]);
  expect(verbsOf(rows[0])).toEqual(["Select", "Export...", "Replace..."]);
  expect(verbsOf(rows[2])).toEqual(["Select", "Export...", "Replace..."]);
});

test("Select moves the live mark, keeps the menu open, and the row it left gains a Select", () => {
  const { tones } = livefix();
  const select = (tones()[2] as { actions?: MenuAction[] }).actions!.find((a) => a.label === "Select")!;
  expect(select.keepOpen).toBe(true);
  select.onSelect();
  const rows = tones();
  expect(rows.map((r) => r.label)).toEqual(["[0] TONE0", "[1] TONE1", "[2] TONE2 *"]);
  expect(verbsOf(rows[2])).toEqual(["Export...", "Replace..."]);
  expect(verbsOf(rows[1])).toEqual(["Select", "Export...", "Replace..."]);
});

test("a live row that is also overridden carries both marks, `*~`, and its Remove Override", () => {
  const { stores, id, tones } = livefix();
  stores.project.systems.setRoleConfig(id, "livefix-assets", {
    overrides: [{ type: "tone", slot: 1, name: "MINE" }],
  });
  const rows = tones();
  expect(rows[1].label).toBe("[1] MINE *~");
  expect(verbsOf(rows[1])).toEqual(["Export...", "Replace...", "Remove Override"]);
});

test("an asset-only tracker builds its asset submenu and no Songs", () => {
  // livefix declares an asset list and no song spec, so its instance submenu holds the tones and nothing to switch
  // songs in (menuDefs: the Songs submenu is built from a `song` spec).
  const { inst } = livefix();
  const ids = inst().map((i) => i.id);
  expect(ids.includes("livefix-tones")).toBe(true);
  expect(ids.includes("livefix-songs")).toBe(false);
  expect(inst().find((i) => i.id === "livefix-tones")?.kind).toBe("submenu");
});

test("a row's Export... closes the menu, its Select does not", () => {
  // Export opens a dialog the menu should get out of the way of; Select auditions a slot, so a run of them can be tried
  // without reopening the menu.
  const { tones } = livefix();
  const actions = (tones()[0] as { actions?: MenuAction[] }).actions!;
  expect(actions.find((a) => a.label === "Export...")!.keepOpen).toBe(undefined);
  expect(actions.find((a) => a.label === "Select")!.keepOpen).toBe(true);
});

test("a rebuild reads the asset ROM once, from the menu's cache", () => {
  // The `*` marker is read once per ROW, so reading the file there copied the whole image for every row on every menu
  // build (a synchronous native RPC in the plugin). The rows go through the shell's per-path cache, so a warm rebuild
  // reads nothing. The path is one no earlier case warmed (the cache is per path, per process).
  const path = "/roms/live-cache.rpfix";
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed(path, trackfixRom(`${TITLE}1`));
  stores.project.systems.addSystem(path);
  let reads = 0;
  const read = be.readFile.bind(be);
  be.readFile = (p: string): Uint8Array | null => {
    if (p === path) reads++;
    return read(p);
  };
  const build = () =>
    buildInstanceMenu({ ...ctxOf(stores), system: stores.project.systems.view()[0] }).items;
  build();
  // The positive control: the first build does read the file, so a count of zero below is the cache, not a dead hook.
  expect(reads >= 1).toBe(true);
  reads = 0;
  build();
  build();
  expect(reads).toBe(0);
});
