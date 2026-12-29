// What every menu builder is handed, and the UI host a contributed builder reaches the shell through. It stands apart
// from menuDefs so the topic modules menuDefs imports can read both without importing it back.

import type { SystemInfo } from "@retroplug/core/host";
import type { AppStores } from "../../../src/appStores";
import type { SystemView } from "../../../src/systemsStore";
import type { ProjectSettings } from "../../../src/projectConfig";
import type { UserConfig } from "../../../src/userConfig";
import type { Notice } from "../../../src/packs/packSettings";
import type { PackHint } from "../../app/packHints";
import type { PackOffer } from "../../app/offerState";
import type { PackRomsView } from "../../app/packRoms";
import type { BindingMap } from "../../../src/bindingMap";
import type { RecentView } from "../../../src/recentStore";
import { createUiHost, type UiHost } from "../../host/uiHost";
import type { ContributedAction } from "@retroplug/ui/contribution";

/** Everything a builder reads (current values) + mutates through (the stores). Rebuilt each render. */
export interface MenuContext {
  stores: AppStores;
  system?: SystemView; // the anchored system (instance menu)
  settings: ProjectSettings;
  userConfig: UserConfig;
  bindings: BindingMap; // resolved active bindings — the keyboard editor reads/displays this
  systems: SystemView[];
  recent: RecentView[];
  version: string;
  // Destructive project ops, guarded (unsaved-changes prompt) + outcome-aware (incompatible / relink /
  // error) by useProjectModals — the menu drives these instead of project.newProject / project.load.
  newProject: () => void;
  /** `song` (a recent row's) is loaded into the cart once the project lands - reopening that song, not just
   *  the project. Omitted (Load Project… / a file drop) leaves whatever song the project's sav carries. */
  loadProject: (path: string, song?: string) => void;
  loadRomAsProject: (romPath: string, explicitSav?: string) => void;
  /** Offer the pack that would open `path`, a ROM no installed pack opens, and run `retry` once it is installed and
   *  loaded (useProjectModals). A menu test's context leaves it out, and a failed pick is then silent, as it was. */
  offerRom?: (path: string, retry: () => void, from: "pick" | "drop") => Promise<boolean>;
  /** Raise the pack offer modal (useProjectModals): Suggested Pack's Install... opens it with that pack's set. */
  offerPacks?: (offer: PackOffer) => void;
  /** The Suggested Pack hint held for a ROM path (ui/app/packHints.ts); a menu test's context leaves it out and no
   *  row shows. */
  packHints?: (romPath: string) => PackHint | undefined;
  /** The ROMs the loaded packs carry, for From Installed Packs; a menu test's context leaves it out and no row
   *  shows. */
  packRoms?: () => PackRomsView;
  /** Run `proceed` after offering to save system `id`'s working song, when that is unsaved. */
  guardSongReplace?: (id: number, proceed: () => void) => void;
  /** Quit the standalone (unsaved-changes guarded). No-op in a DAW (the host owns the window). */
  requestExit: () => void;
  /** Show a notice (Settings > Packs' answers). App raises it as a project modal; a menu test's context leaves it out,
   *  and the answer goes to the console. */
  notify?: (notice: Notice) => void;
  // The one input the FALLBACK host (below) needs: a composer that has no `host` of its own is a menu test's context,
  // built over the stores alone, and `hostOf` builds a host over this picker. App passes a host, so its own host is
  // what a contribution uses there.
  //
  // Open the Songs "import from a .sav" picker (validate the source against the cart's console, then show a
  // checkbox list) - owned by useSongImport, wired from App like the project modals.
  beginSongImport: (sys: SystemInfo, source: Uint8Array) => void;
  /** The UI host a contributed builder or cart callback reaches the shell through. App passes the one it built over
   *  the stores; a composer that has only the stores (a menu test) leaves it out and `hostOf` builds one over this
   *  context's `beginSongImport` and the generated view registry, so a contribution always has a host, though only
   *  App's has a window for a window view to open in. */
  host?: UiHost;
  /** The contributed app actions the bindings editor lists after the shell's three. App leaves it out and the
   *  generated registry answers; a test passes its own action, which is the only way a row for an action no product
   *  ships can be built. */
  actions?: readonly ContributedAction[];
}

/** The UI host for a context: the one App built when it passed one, else one built over the stores and this
 *  context's `beginSongImport`, cached for the context's life so a callback sees a stable host. */
const hosts = new WeakMap<MenuContext, UiHost>();
export function hostOf(ctx: MenuContext): UiHost {
  const given = ctx.host;
  if (given) return given;
  let built = hosts.get(ctx);
  if (!built) {
    // A context built over the stores alone (the menu tests) has no window to open a view in, and no view registry
    // either: App's `views.open` is the one place an id is looked up and its refusals worded. This host imports no view
    // function on purpose, because importing viewContributions would pull the generated views module, and with it a
    // component view's React, into every pure-tier test that reaches this file.
    const views = {
      open: (id: string) => console.warn(`[views] the menu's host has no window to open ${id} in`),
    };
    built = createUiHost(ctx.stores, { views, beginImport: ctx.beginSongImport });
    hosts.set(ctx, built);
  }
  return built;
}
