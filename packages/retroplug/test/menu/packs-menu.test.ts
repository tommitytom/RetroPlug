// Settings > Packs' rows (docs/downloadable-packs-m4b-design.md section 3, and the part 4b plan): the page model as
// menu items, each pack a submenu of its details and its actions (Update), then Install from File..., the Available
// submenu, the Development Packs submenu and the launch-check cycler.
import { test, expect } from "@retroplug/testing";
import { packsMenuItems, packsSubmenu } from "../../ui/screens/menu/packsMenu";
import type { PackActions } from "../../ui/app/packActions";
import type { PackIndexActions } from "../../ui/app/packIndexActions";
import { packSettingsPage } from "../../src/packs/packSettings";
import { API_LEVEL } from "../../src/generated/apiLevel";
import { indexPage, type IndexPage } from "../../src/packs/packIndexPage";
import type { IndexVersion, PackIndex } from "../../src/packs/index/indexFormat";
import type { PackListing } from "../../src/packs/packListing";
import type { MenuItem } from "@retroplug/ui/menu";

function userConfigFake(calls: string[]) {
  return {
    addDevelopmentPack: () => "written" as const,
    removeDevelopmentPack: () => "written" as const,
    setCheckPackUpdatesAtLaunch: (on: boolean) => {
      calls.push(`checkAtLaunch ${on}`);
      return true;
    },
  };
}

function actions(calls: string[]): PackActions & PackIndexActions {
  return {
    installAvailable: async (id) => void calls.push(`installAvailable ${id}`),
    update: async (id) => void calls.push(`update ${id}`),
    checkNow: async () => void calls.push("checkNow"),
    loadCached: async () => void calls.push("loadCached"),
    setCheckAtLaunch: (on) => void calls.push(`checkAtLaunch ${on}`),
    installFromFile: async () => void calls.push("install"),
    addFolder: async () => void calls.push("add"),
    remove: (id) => void calls.push(`remove ${id}`),
    keep: (id) => void calls.push(`keep ${id}`),
    removeFolder: (dir) => void calls.push(`removeFolder ${dir}`),
  };
}

const shape = (items: readonly MenuItem[]): unknown[] =>
  items.map((i) => ({
    id: i.id,
    label: i.label,
    ...(i.warn ? { warn: true } : {}),
    ...(i.children ? { children: shape(i.children) } : {}),
  }));

const noIndex: IndexPage = { state: "Index: not checked yet", available: [], updates: new Map(), busy: false };

const withIndex: IndexPage = {
  state: "Index: checked 5 minutes ago",
  available: [
    {
      id: "pa",
      label: "Alpha 1.2.0",
      details: ["An alpha pack", "License: MIT", "Source: https://example.test/a"],
      version: "1.2.0",
    },
    {
      id: "pb",
      label: "Beta",
      details: ["A beta pack", "License: MIT", "Source: https://example.test/b"],
      reason: "no version of pb fits this RetroPlug",
    },
  ],
  updates: new Map(),
  busy: false,
};

// The named fields of an item, to compare on those alone.
const pick = (item: MenuItem | undefined, want: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.keys(want).map((k) => [k, (item as unknown as Record<string, unknown>)?.[k]]));

const availableOf = (items: readonly MenuItem[]): MenuItem => items.find((i) => i.id === "set-packs-available")!;

test("a pack row opens to its details, a warning row is warned, and each action reaches its call", () => {
  const calls: string[] = [];
  const page = packSettingsPage(
    {
      rows: [{ id: "pa", name: "PA", version: "1.0.0", origin: "installed", status: "loaded", remove: true }],
      state: "state.json: newer",
    },
    ["/w/pb/1.0.0"],
  );
  const items = packsMenuItems(page, noIndex, actions(calls), false);
  expect(shape(items)).toEqual([
    {
      id: "set-pack-pa",
      label: "PA 1.0.0 - removed at next launch",
      warn: true,
      children: [
        { id: "set-pack-pa-d0", label: "Status: loaded" },
        { id: "set-pack-pa-d1", label: "Version: 1.0.0" },
        { id: "set-pack-pa-d2", label: "From: installed" },
        { id: "set-pack-pa-d3", label: "Next launch: removed" },
        { id: "set-pack-pa-keep", label: "Keep" },
      ],
    },
    { id: "set-packs-warning", label: "state.json: newer", warn: true },
    { id: "set-packs-sep", label: "" },
    { id: "set-packs-install", label: "Install from File..." },
    {
      id: "set-packs-available",
      label: "Available",
      children: [
        { id: "set-avail-state", label: "Index: not checked yet" },
        { id: "set-avail-refresh", label: "Check Now" },
        { id: "set-avail-none", label: "(Nothing Available)" },
      ],
    },
    {
      id: "set-packs-dev",
      label: "Development Packs",
      children: [
        {
          id: "set-packs-dev-0",
          label: "/w/pb/1.0.0 - not loaded",
          warn: true,
          children: [
            { id: "set-packs-dev-0-d0", label: "Folder: /w/pb/1.0.0" },
            { id: "set-packs-dev-0-d1", label: "Pack: (unknown)" },
            { id: "set-packs-dev-0-d2", label: "Status: not loaded" },
            { id: "set-packs-dev-0-d3", label: "Reason: added since this launch, or not matched to a loaded folder" },
            { id: "set-packs-dev-0-remove", label: "Remove from List" },
          ],
        },
        { id: "set-packs-dev-add", label: "Add Folder..." },
      ],
    },
    { id: "set-packs-check", label: "Check for Updates at Launch: Off" },
  ]);
  items[0].children!.find((i) => i.id === "set-pack-pa-keep")!.onSelect!();
  items[3].onSelect!();
  items[5].children![0].children!.find((i) => i.id === "set-packs-dev-0-remove")!.onSelect!();
  items[5].children![1].onSelect!();
  expect(calls).toEqual(["keep pa", "install", "removeFolder /w/pb/1.0.0", "add"]);
});

test("an empty page: no packs, the install row, Available, Development Packs and the launch cycler", () => {
  const items = packsMenuItems(packSettingsPage({ rows: [] }, []), noIndex, actions([]), false);
  expect(shape(items)).toEqual([
    { id: "set-packs-none", label: "(No Packs)" },
    { id: "set-packs-sep", label: "" },
    { id: "set-packs-install", label: "Install from File..." },
    {
      id: "set-packs-available",
      label: "Available",
      children: [
        { id: "set-avail-state", label: "Index: not checked yet" },
        { id: "set-avail-refresh", label: "Check Now" },
        { id: "set-avail-none", label: "(Nothing Available)" },
      ],
    },
    {
      id: "set-packs-dev",
      label: "Development Packs",
      children: [{ id: "set-packs-dev-add", label: "Add Folder..." }],
    },
    { id: "set-packs-check", label: "Check for Updates at Launch: Off" },
  ]);
});

test("each available pack is a submenu of its details and its Install, or the reason none fits", () => {
  const items = packsMenuItems(packSettingsPage({ rows: [] }, []), withIndex, actions([]), false);
  expect(shape(availableOf(items).children!)).toEqual([
    { id: "set-avail-state", label: "Index: checked 5 minutes ago" },
    { id: "set-avail-refresh", label: "Check Now" },
    {
      id: "set-avail-pa",
      label: "Alpha 1.2.0",
      children: [
        { id: "set-avail-pa-d0", label: "An alpha pack" },
        { id: "set-avail-pa-d1", label: "License: MIT" },
        { id: "set-avail-pa-d2", label: "Source: https://example.test/a" },
        { id: "set-avail-pa-install", label: "Install 1.2.0" },
      ],
    },
    {
      id: "set-avail-pb",
      label: "Beta",
      children: [
        { id: "set-avail-pb-d0", label: "A beta pack" },
        { id: "set-avail-pb-d1", label: "License: MIT" },
        { id: "set-avail-pb-d2", label: "Source: https://example.test/b" },
        { id: "set-avail-pb-reason", label: "no version of pb fits this RetroPlug" },
      ],
    },
  ]);
});

test("a download shows its percent on the available row, and every button is disabled while busy", () => {
  const busy: IndexPage = {
    ...withIndex,
    busy: true,
    available: [{ ...withIndex.available[0], percent: 42 }, withIndex.available[1]],
    download: { ids: ["pa"], id: "pa", name: "PA", version: "1.0.0", percent: 42, member: 1, of: 1 },
  };
  const items = packsMenuItems(packSettingsPage({ rows: [] }, []), busy, actions([]), false);
  const avail = availableOf(items).children!;
  const both = { disabled: true, keepOpen: true };
  expect(pick(avail.find((i) => i.id === "set-avail-refresh"), both)).toEqual(both);
  const pa = avail.find((i) => i.id === "set-avail-pa")!.children!;
  expect(pa.map((i) => i.id).slice(-2)).toEqual(["set-avail-pa-install", "set-avail-pa-progress"]);
  expect(pick(pa.find((i) => i.id === "set-avail-pa-install"), both)).toEqual(both);
  expect(pa.find((i) => i.id === "set-avail-pa-progress")!.label).toBe("Downloading PA 42%");
});

test("Install, Check Now and the launch cycler reach their calls, and Available's onOpen loads the cache", () => {
  const calls: string[] = [];
  const items = packsMenuItems(packSettingsPage({ rows: [] }, []), withIndex, actions(calls), false);
  const avail = availableOf(items);
  avail.onOpen!();
  avail.children!.find((i) => i.id === "set-avail-refresh")!.onSelect!();
  const pa = avail.children!.find((i) => i.id === "set-avail-pa")!;
  pa.children!.find((i) => i.id === "set-avail-pa-install")!.onSelect!();
  items.find((i) => i.id === "set-packs-check")!.onSelect!();
  expect(calls).toEqual(["loadCached", "checkNow", "installAvailable pa", "checkAtLaunch true"]);
});

test("the launch cycler reads On from the config and steps back to Off", () => {
  const calls: string[] = [];
  const items = packsMenuItems(packSettingsPage({ rows: [] }, []), noIndex, actions(calls), true);
  const row = items.find((i) => i.id === "set-packs-check")!;
  expect(row.label).toBe("Check for Updates at Launch: On");
  row.onSelect!();
  expect(calls).toEqual(["checkAtLaunch false"]);
});

test("an installed pack with an update gains Update before Remove; a downloading one shows its progress", () => {
  const calls: string[] = [];
  const page = packSettingsPage(
    { rows: [{ id: "pa", name: "PA", version: "1.0.0", origin: "installed", status: "loaded" }] },
    [],
  );
  const idx: IndexPage = { ...noIndex, updates: new Map([["pa", "1.1.0"]]) };
  const kids = packsMenuItems(page, idx, actions(calls), false)[0].children!;
  const ids = kids.map((i) => i.id);
  expect(ids.indexOf("set-pack-pa-update")).toBeGreaterThan(-1);
  expect(ids.indexOf("set-pack-pa-update")).toBeLessThan(ids.indexOf("set-pack-pa-remove"));
  const want = { label: "Update to 1.1.0", keepOpen: true };
  expect(pick(kids.find((i) => i.id === "set-pack-pa-update"), want)).toEqual(want);
  kids.find((i) => i.id === "set-pack-pa-update")!.onSelect!();
  expect(calls).toEqual(["update pa"]);

  const busy: IndexPage = {
    ...idx,
    busy: true,
    download: {
      ids: ["pa"],
      id: "pa",
      name: "PA",
      version: "1.1.0",
      percent: 100,
      member: 1,
      of: 1,
    },
  };
  const downloading = packsMenuItems(page, busy, actions([]), false)[0].children!;
  expect(pick(downloading.find((i) => i.id === "set-pack-pa-update"), { disabled: true })).toEqual({ disabled: true });
  expect(downloading.find((i) => i.id === "set-pack-pa-progress")!.label).toBe("Installing...");
});

test("no update row on a development-only row, even when the index offers a newer version", () => {
  const listing: PackListing = { rows: [{ id: "pa", name: "PA", version: "1.0.0", origin: "development", status: "loaded" }] };
  const newer: IndexVersion = {
    version: "1.1.0",
    apiLevel: API_LEVEL,
    archives: { "linux-x64": { url: "https://example.test/pa", sha256: "0".repeat(64), size: 10 } },
    provides: { platforms: [] },
    requires: { platforms: [], packs: [] },
    romRules: [],
  };
  const held: PackIndex = {
    schema: 1,
    sequence: 1,
    packs: [{ id: "pa", name: "PA", description: "d", license: "MIT", source: "s", versions: [newer] }],
  };
  const idx = indexPage({ checking: false, index: held }, listing, "linux-x64", 0);
  expect(idx.updates.size).toBe(0);
  const page = packSettingsPage(listing, []);
  const kids = packsMenuItems(page, idx, actions([]), false)[0].children!;
  expect(kids.some((i) => i.id === "set-pack-pa-update")).toBe(false);
});

test("the Packs row reads Packs (Updates) while an update is known, and has an onOpen hook", () => {
  const calls: string[] = [];
  const dep = packsSubmenu({
    development: [],
    browse: async () => null,
    notify: () => {},
    userConfig: userConfigFake(calls),
    checkAtLaunch: false,
    index: { ...noIndex, updates: new Map([["pa", "1.1.0"]]) },
  });
  expect(dep.label).toBe("Packs (Updates)");
  const plain = packsSubmenu({
    development: [],
    browse: async () => null,
    notify: () => {},
    userConfig: userConfigFake(calls),
    checkAtLaunch: false,
    index: noIndex,
  });
  expect(plain.label).toBe("Packs");
  expect(typeof plain.onOpen).toBe("function");
});
