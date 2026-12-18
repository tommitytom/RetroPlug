// A TEST FIXTURE: trackfix's UI contribution, its Songs and Patches specs (Patches and Waves are its two asset lists,
// Waves the picker) with the file-dialog actions that own its formats (`.tfsong`, `.tfpatch`, `.tfwave`), and the debug
// overlay's action. It exists so the shell's menus (the Songs submenu,
// the action-cycler asset rows, Patch ROM in Place) have a vehicle with no real cart; it copies smsggdj's song spec and
// BlipToaster's asset spec, over formats that fit in a few bytes. The callbacks reach the shell through the UI host's
// groups only.
import type { FileBrowserOpts, Host, SystemInfo } from "@retroplug/core/host";
import { SAV_PATTERNS, isSavPath, sanitizeName, stem } from "@retroplug/core/path";
import { roleConfig } from "@retroplug/core/systemRoles";
import { action, browseThen, cycler, separator, type MenuItem } from "@retroplug/ui/menu";
import {
  defineUi,
  type AssetMenuSpec,
  type MenuBuildContext,
  type SongMenuSpec,
  type TrackerUi,
} from "@retroplug/ui/contribution";
import { readAssetOverrides } from "@retroplug/tracker/assetCatalog";
import { liveWave, trackfixAssetCatalog, type TrackfixOverride } from "../assets";
import { trackfixSongCatalog } from "../catalog";
import {
  TF_SAV,
  decodePatch,
  decodeSongFile,
  decodeWave,
  encodePatch,
  encodeSongFile,
  encodeWave,
  isTrackfixRom,
  packSongs,
  songsOf,
  trackedSlot,
} from "../format";
import { trackfixDebugOverlay } from "./debugOverlay";

/** The host groups this cart's rows reach: narrowed to what they use. */
type TrackfixUiHost = Host<"files" | "systems" | "liveSongs" | "dialogs">;

function exportSong(host: TrackfixUiHost, sys: SystemInfo, index: number, name: string): void {
  const opts: FileBrowserOpts = {
    title: `Export song ${index}`,
    patterns: ["*.tfsong"],
    saving: true,
    defaultName: `${sanitizeName(name)}.tfsong`,
  };
  browseThen(host, opts, (path) => {
    const sav = host.systems.readSram(sys.id);
    const song = sav ? songsOf(sav)[index] : undefined;
    if (song) host.files.writeFileAtomic(path, encodeSongFile(song));
  });
}

function replaceSong(host: TrackfixUiHost, sys: SystemInfo, index: number): void {
  browseThen(host, { title: `Replace song ${index}`, patterns: ["*.tfsong"] }, (path) => {
    const data = host.files.readFile(path);
    const song = data ? decodeSongFile(data) : null;
    if (!song) return; // a wrong magic or length is refused rather than imported
    host.liveSongs.mutate(sys, (sav) => {
      const songs = songsOf(sav);
      if (!songs[index]) return null;
      songs[index] = song;
      return packSongs(songs, trackedSlot(sav), sav);
    });
  });
}

function addSong(host: TrackfixUiHost, sys: SystemInfo): void {
  browseThen(host, { title: "Add Song", patterns: ["*.tfsong", ...SAV_PATTERNS] }, (path) => {
    const data = host.files.readFile(path);
    if (!data) return;
    if (isSavPath(path)) {
      host.liveSongs.beginImport(sys, data); // a whole .sav/.srm -> the checkbox picker
      return;
    }
    const song = decodeSongFile(data);
    if (!song) return;
    host.liveSongs.mutate(sys, (sav) => {
      const songs = songsOf(sav);
      if (songs.length >= TF_SAV.SLOT_COUNT) return null; // no room
      return packSongs([...songs, song], trackedSlot(sav), sav);
    });
  });
}

// No working-song rows: the working song is work RAM, so the catalog reports no unsaved working song to export or
// promote (as smsggdj's).
const songSpec: SongMenuSpec = { id: "trackfix", catalog: trackfixSongCatalog, exportSong, replaceSong, addSong };

const overrides = (sys: SystemInfo): TrackfixOverride[] =>
  readAssetOverrides(roleConfig(sys.roles, "trackfix-assets")) as TrackfixOverride[];

const assetSpec: AssetMenuSpec = {
  id: "trackfix",
  catalog: trackfixAssetCatalog,
  // The override's linked file when it has one, else a patch file named for the slot's label; a link whose file is gone
  // falls back to the base ROM's patch in that slot (the asset the cart boots with once the dead override goes), as the
  // carts' Export falls back to the ROM's own bank.
  exportAsset: (host, sys, type, slot, label) => {
    const opts: FileBrowserOpts = {
      title: `Export ${type.kind} ${slot}`,
      patterns: type.patterns,
      saving: true,
      defaultName: `${sanitizeName(label)}${type.ext}`,
    };
    browseThen(host, opts, (path) => {
      const ov = overrides(sys).find((o) => o.type === type.kind && o.slot === slot);
      const linked = ov?.path ? host.files.readFile(ov.path) : null;
      const rom = ov?.path && !linked ? host.files.readFile(sys.romPath) : null;
      const base = rom ? trackfixAssetCatalog.baseSlots(rom, type.kind).find((s) => s.slot === slot)?.name : undefined;
      host.files.writeFileAtomic(path, linked ?? (type.kind === "wave" ? encodeWave : encodePatch)(base ?? label));
    });
  },
  // Validated, recorded by PATH in the role's override list, and the system reloaded; the base ROM is never written.
  replaceAsset: (host, sys, type, slot) => {
    browseThen(host, { title: `Replace ${type.kind} ${slot}`, patterns: type.patterns }, (path) => {
      const data = host.files.readFile(path);
      const file = data ? (type.kind === "wave" ? decodeWave : decodePatch)(data) : null;
      if (!file) return;
      const entry: TrackfixOverride = { type: type.kind, slot, name: file.name || stem(path), path };
      const list = [...overrides(sys).filter((o) => !(o.type === type.kind && o.slot === slot)), entry];
      host.systems.setRoleConfig(sys.id, "trackfix-assets", { overrides: list });
      host.systems.reload(sys.id);
    });
  },
  // The waves are a picker list: the live one is the role config's `settings.wave`, written through the same
  // role-config edit the other rows use (no reload: nothing in the ROM reads it). Patches have no live slot.
  selectedSlot: (_host, sys, kind) => (kind === "wave" ? liveWave(roleConfig(sys.roles, "trackfix-assets")) : null),
  selectSlot: (host, sys, kind, slot) => {
    if (kind === "wave") host.systems.setRoleConfig(sys.id, "trackfix-assets", { settings: { wave: slot } });
  },
};

const LAYOUTS = ["mix", "split", "splitRef", "voices"] as const;
const LAYOUT_LABELS = ["MIX", "SPLIT", "SPLITREF", "VOICES"];
/** The 8-character title a trackfix ROM carries at byte 8. */
const titleOf = (rom: Uint8Array): string => String.fromCharCode(...rom.subarray(8, 16));
/** The index of the system's fixture-console layout (its construct-time field), the fallback `mix` when unset. */
function layoutIndex(sys: SystemInfo): number {
  const at = LAYOUTS.indexOf(roleConfig(sys.roles, "consolefix")?.layout as (typeof LAYOUTS)[number]);
  return at < 0 ? 0 : at;
}

/** The one setting trackfix has, as rows at the top of its submenu: a `Live Wave` cycler over the role config's
 *  `settings.wave` (written like the Waves picker's select, no reload) and, while the saw is pinned, a Reset row. They
 *  exist so the UI tier holds a pack's cycler writing role config and a pack row inserted into, and removed from, the
 *  open menu live (the area of the `insertChildBefore` gotcha) and, for a `TRAKFIXL` ROM, a construct-time `Tap Layout`
 *  row. A ROM that is not a trackfix image builds none. */
function settingsBuild(host: TrackfixUiHost, sys: SystemInfo, ctx: MenuBuildContext): MenuItem[] {
  const rom = ctx.assetRom(sys.romPath);
  if (!rom || !isTrackfixRom(rom)) return [];
  const live = liveWave(roleConfig(sys.roles, "trackfix-assets"));
  const pin = (wave: number): void => {
    host.systems.setRoleConfig(sys.id, "trackfix-assets", { settings: { wave } });
  };
  return [
    cycler("trackfix-set-wave", "Live Wave", ["SINE", "SAW"], live, pin),
    ...(live === 1
      ? [
          separator("trackfix-set-sep"),
          // Reset drops the pin (the schema stores no wave 0) and reloads the system; the menu closes because this is
          // an action row without keepOpen, as every pack action is.
          action("trackfix-set-reset", "Reset Live Wave", () => {
            host.systems.setRoleConfig(sys.id, "trackfix-assets", { settings: { wave: 0 } });
            host.systems.reload(sys.id);
          }),
        ]
      : []),
    // The fixture console's construct-time field as a row, for a ROM titled TRAKFIXL alone: a change rebuilds the
    // system under a new id (the console's node is built per layout), which the open menu has to follow. It stands for
    // a console's construct-time setting row (an SMS pack's FM Audio); the title keeps every other trackfix menu as it
    // was.
    ...(titleOf(rom) === "TRAKFIXL"
      ? [
          cycler("trackfix-set-layout", "Tap Layout", LAYOUT_LABELS, layoutIndex(sys), (i) => {
            host.systems.setRoleConfig(sys.id, "consolefix", { layout: LAYOUTS[i] });
          }),
        ]
      : []),
    separator("trackfix-settings-sep"),
  ];
}

export const TRACKFIX_TRACKER_UI: TrackerUi = {
  id: "trackfix",
  song: songSpec,
  asset: assetSpec,
  extras: { build: settingsBuild },
};

export default defineUi({ trackers: [TRACKFIX_TRACKER_UI], actions: [trackfixDebugOverlay] });
