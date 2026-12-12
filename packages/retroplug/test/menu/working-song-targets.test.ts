// The Songs menu's [working] row for a working song that lives IN the battery and can be detached from its slot: the
// same-named slots it offers as overwrite targets (workingSongTargets, then the catalog's saveWorkingToSlot), the
// "Save Changes" / "Save as New Song" label that follows the link, and the content gate that shows no row for a
// working song a slot already holds (so the one save such a song could take is adopting that slot, never appending a
// clone). The shell's half of what risa's battery does (risa's pack holds the cart's, in test/cli/menu.test.ts and
// catalog.test.ts), on a test-local tracker with no real cart.
//
// `slotfix` is that tracker on the fixture console: trackfix's 32-byte battery (its four slots) with a working song in
// the bytes trackfix leaves zero, 26 to 29 its name, 30 its note (0 = none) and 31 its link (0 = unlinked, else the
// slot plus one). A ROM titled SLOTFIX is its.
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { composeAppStores, type AppStores } from "../../src/appStores";
import { buildInstanceMenu, type MenuContext } from "../../ui/screens/menu/menuDefs";
import type { MenuItem } from "@retroplug/ui/menu";
import { defineUi, type SongMenuSpec } from "@retroplug/ui/contribution";
import { definePackage } from "@retroplug/core/definePackage";
import { workingSongTargets, type SongCatalog } from "@retroplug/tracker/songCatalog";
import { APP_BUILDERS } from "../../src/packs/loadPacks";
import { commitContributions } from "../../src/contributions/registry";
import { uiRegistry } from "../../ui/contributions/uiRegistries";
import {
  decodeSlots,
  isValidSav,
  packSongs,
  trackfixAssetCatalog,
  trackfixIntegration,
  trackfixRom,
  trackfixSongCatalog,
  writeSlot,
  type TfSlot,
} from "../_trackfix";

const TITLE = "SLOTFIX";
const W_NAME = 26;
const W_NAME_LEN = 4;
const W_NOTE = 30;
const W_LINK = 31;

const nameText = (bytes: Uint8Array): string => String.fromCharCode(...bytes).replace(/[\0 ]+$/, "");

function workingOf(sav: Uint8Array): TfSlot | null {
  if (!isValidSav(sav) || sav[W_NOTE] === 0) return null;
  return { name: nameText(sav.subarray(W_NAME, W_NAME + W_NAME_LEN)), note: sav[W_NOTE] & 0x7f };
}
const linkOf = (sav: Uint8Array): number | null => (sav[W_LINK] ? sav[W_LINK] - 1 : null);
const same = (a: TfSlot | null, b: TfSlot | null): boolean => !!a && !!b && a.name === b.name && a.note === b.note;

/** `sav` with `song` as its working song, linked to `link` (null: unlinked). */
function withWorking(sav: Uint8Array, song: TfSlot, link: number | null): Uint8Array {
  const out = sav.slice();
  for (let i = 0; i < W_NAME_LEN; i++) out[W_NAME + i] = i < song.name.length ? song.name.charCodeAt(i) : 0x20;
  out[W_NOTE] = song.note & 0x7f;
  out[W_LINK] = link === null ? 0 : link + 1;
  return out;
}

const slotfixCatalog: SongCatalog = {
  markerRole: "slotfix",
  list: (sav) => trackfixSongCatalog.list(sav),
  isValidSav: (bytes) => isValidSav(bytes),
  importSongs: () => null,
  workingName: (sav) => workingOf(sav)?.name ?? null,
  workingSong: (sav) => {
    const w = workingOf(sav);
    return w ? { name: w.name, linked: linkOf(sav) !== null } : null;
  },
  // Dirty when no slot holds the working song: a linked song whose slot no longer matches it, or an unlinked one that
  // matches no slot at all.
  workingSongDirty: (sav) => {
    const w = workingOf(sav);
    if (!w) return false;
    const link = linkOf(sav);
    const slots = decodeSlots(sav);
    return link !== null ? !same(slots[link] ?? null, w) : !slots.some((s) => same(s, w));
  },
  load: (sav, index) => {
    const slot = decodeSlots(sav)[index];
    return slot ? withWorking(sav, slot, index) : null;
  },
  delete: (sav, index) => (decodeSlots(sav)[index] ? writeSlot(sav, index, null) : null),
  saveWorkingToSlot: (sav, index) => {
    const w = workingOf(sav);
    if (!w || !decodeSlots(sav)[index]) return null;
    return withWorking(writeSlot(sav, index, w), w, index);
  },
};

const noop = (): void => {};
const slotfixSongSpec: SongMenuSpec = {
  id: "slotfix",
  catalog: slotfixCatalog,
  exportSong: noop,
  replaceSong: noop,
  addSong: noop,
  // A save that names no slot: appended to the first free one and linked there.
  saveWorkingToCatalog: (host, sys) =>
    host.liveSongs.mutate(sys, (sav) => {
      const w = workingOf(sav);
      const free = decodeSlots(sav).findIndex((s) => s === null);
      return w && free >= 0 ? withWorking(writeSlot(sav, free, w), w, free) : null;
    }),
};

commitContributions([
  ...APP_BUILDERS.app!(
    "slotfix",
    definePackage({
      roles: [{ kind: "slotfix", category: "feature", schema: { parse: () => ({}) } }],
      romProviders: [
        (rom) =>
          rom.platform === "fixture" && String.fromCharCode(...rom.header.subarray(8, 8 + TITLE.length)) === TITLE
            ? [{ kind: "slotfix", config: {} }]
            : [],
      ],
      trackerIntegrations: [
        {
          ...trackfixIntegration,
          id: "slotfix",
          label: "Slotfix",
          markerRole: "slotfix",
          songs: slotfixCatalog,
          assets: { ...trackfixAssetCatalog, assetRole: "slotfix-assets" },
          romName: () => "slotfix1",
          render: undefined,
          liveLoad: undefined,
          restoreWorkingSong: undefined,
          batteryListing: undefined,
        },
      ],
    }),
  ),
  { registry: uiRegistry, pkg: "slotfix", items: [defineUi({ trackers: [{ id: "slotfix", song: slotfixSongSpec }] })] },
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
const findItem = (items: MenuItem[], id: string) => items.find((i) => i.id === id);
function submenuChildren(items: MenuItem[], id: string): MenuItem[] {
  const sm = items.find((i) => i.id === id);
  return sm && sm.kind === "submenu" ? (sm.children ?? []) : [];
}

const SONGS: TfSlot[] = [
  { name: "ECO", note: 60 },
  { name: "BLU", note: 64 },
];

/** A slotfix system whose battery is `sav`, and its Songs submenu, read fresh each call. */
function slotfixSystem(sav: Uint8Array): { be: MockBackend; id: number; songs: () => MenuItem[] } {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/s.rpfix", trackfixRom(`${TITLE}1`));
  const id = stores.project.systems.addSystem("/roms/s.rpfix")!;
  be.setSram(id, sav);
  const songs = () =>
    submenuChildren(
      submenuChildren(
        buildInstanceMenu({ ...ctxOf(stores), system: stores.project.systems.view()[0] }).items,
        "inst-slotfix",
      ),
      "slotfix-songs",
    );
  return { be, id, songs };
}

test("workingSongTargets lists the saved slots that carry an unlinked working song's name, whatever its case", () => {
  const sav = withWorking(packSongs([...SONGS, { name: "eco", note: 70 }]), { name: "Eco", note: 61 }, null);
  expect(workingSongTargets(slotfixCatalog, sav).map((s) => s.index)).toEqual([0, 2]);
  // No working song, no targets.
  expect(workingSongTargets(slotfixCatalog, packSongs(SONGS))).toEqual([]);
});

test("an unlinked, edited working song named as a slot offers to overwrite it first, and taking it links it", () => {
  // The link was lost and the song edited since: same name as slot 0, other content. "Save as New Song" is still
  // offered, second; the overwrite is advisory and names the slot it writes.
  const detached = withWorking(packSongs(SONGS), { name: "ECO", note: 62 }, null);
  const { be, id, songs } = slotfixSystem(detached);
  expect(findItem(songs(), "slotfix-song-working")?.label).toBe("[working] ECO (unsaved)");
  const w = submenuChildren(songs(), "slotfix-song-working");
  expect(w.map((i) => i.id)).toEqual(["slotfix-song-working-save-0", "slotfix-song-working-save"]);
  expect(findItem(w, "slotfix-song-working-save-0")?.label).toBe("Save Changes to [0] ECO");
  expect(findItem(w, "slotfix-song-working-save")?.label).toBe("Save as New Song");

  findItem(w, "slotfix-song-working-save-0")!.onSelect!();
  const spec = be.lastBoot()!;
  expect(be.replacedBy(spec)).toBe(id);
  const out = new Uint8Array(spec.sram!.bytes);
  expect(slotfixCatalog.list(out).map((s) => s.name)).toEqual(["ECO", "BLU"]); // overwritten, not appended
  expect(decodeSlots(out)[0]).toEqual({ name: "ECO", note: 62 }); // the edit landed in the slot
  expect(linkOf(out)).toBe(0); // and the working song is linked there
  expect(slotfixCatalog.workingSongDirty!(out)).toBe(false); // so the row drops
});

test("a linked, edited working song offers Save Changes and no overwrite rows", () => {
  const linked = withWorking(packSongs(SONGS), { name: "BLU", note: 65 }, 1);
  const { songs } = slotfixSystem(linked);
  const w = submenuChildren(songs(), "slotfix-song-working");
  expect(w.map((i) => i.id)).toEqual(["slotfix-song-working-save"]);
  expect(findItem(w, "slotfix-song-working-save")?.label).toBe("Save Changes");
});

test("an unlinked working song a slot already holds shows no row, so nothing offers to append its clone", () => {
  // Exactly a Load that lost its link: the content IS slot 1. The only save that could be right is adopting slot 1,
  // which is the catalog's; the shell's part is to offer no Save as New Song for it.
  const orphan = withWorking(packSongs(SONGS), SONGS[1], null);
  const { songs } = slotfixSystem(orphan);
  expect(findItem(songs(), "slotfix-song-working")).toBe(undefined);
  expect(songs().filter((s) => s.kind === "submenu").map((s) => s.label)).toEqual(["[0] ECO", "[1] BLU"]);
  // With nothing to lose, Load is a plain action rather than the discard guard.
  expect(findItem(submenuChildren(songs(), "slotfix-song-1"), "slotfix-song-1-load")?.kind).toBe("action");
});
