// Settings > Packs' rows (docs/downloadable-packs-m4b-design.md section 3, and the part 4b plan): the page model
// (src/packs/packSettings.ts) as menu items. Each pack is a submenu of its details (read-only rows) and its actions
// (Update to <v> when the index has one); then Install from File..., the Available submenu (what the signed index
// offers), the Development Packs submenu and the launch-check cycler. An install or a folder load answers with a
// notice; Check Now keeps the menu open.
import { action, button, cycler, infoRow, separator, submenu, type MenuItem } from "@retroplug/ui/menu";
import type { FileBrowserOpts } from "@retroplug/core/host";
import {
  packSettingsPage,
  type Notice,
  type PackSettingsPage,
  type PackSettingsRow,
} from "../../../src/packs/packSettings";
import { progressText, type IndexPage } from "../../../src/packs/packIndexPage";
import type { UserConfigStore } from "../../../src/userConfigStore";
import { currentPackListing, forgetPackListing, packActions, type PackActions } from "../../app/packActions";
import type { PackOffer } from "../../app/offerState";
import { packIndexActions, type PackIndexActions } from "../../app/packIndexActions";
import { OFF_ON } from "./menuHelpers";

const warned = (item: MenuItem, warn: boolean): MenuItem => (warn ? { ...item, warn: true } : item);

/** An installed pack's Update button (only on an installed row the index has a newer version for) and, while its
 *  download runs, its progress. */
function updateRows(p: PackSettingsRow, index: IndexPage, act: PackIndexActions): MenuItem[] {
  // index.updates is built from the installed rows alone, so a development-only row never gets one.
  const to = index.updates.get(p.id);
  if (to === undefined) return [];
  return [
    button(`set-pack-${p.id}-update`, `Update to ${to}`, () => void act.update(p.id), index.busy),
    ...(index.download?.id === p.id
      ? [infoRow(`set-pack-${p.id}-progress`, progressText(index.download))]
      : []),
  ];
}

/** The Available submenu: the index's state, Check Now, and a submenu per pack the index offers. Its onOpen reads the
 *  cached index, never the network. */
function availableSubmenu(index: IndexPage, act: PackIndexActions): MenuItem {
  const rows = index.available.map((a) => {
    const prefix = `set-avail-${a.id}`;
    return submenu(prefix, a.label, [
      ...a.details.map((line, i) => infoRow(`${prefix}-d${i}`, line)),
      a.version !== undefined
        ? button(`${prefix}-install`, `Install ${a.version}`, () => void act.installAvailable(a.id), index.busy)
        : infoRow(`${prefix}-reason`, a.reason ?? "no version fits"),
      ...(a.percent !== undefined && index.download !== undefined
        ? [infoRow(`${prefix}-progress`, progressText(index.download))]
        : []),
    ]);
  });
  return submenu(
    "set-packs-available",
    "Available",
    [
      infoRow("set-avail-state", index.state),
      button("set-avail-refresh", "Check Now", () => void act.checkNow(), index.busy),
      ...(rows.length ? rows : [infoRow("set-avail-none", "(Nothing Available)")]),
    ],
    () => void act.loadCached(),
  );
}

/** The Packs submenu's children for `page`, each action reaching `act`; `index` is what the signed index offers and
 *  `checkAtLaunch` the launch setting. */
export function packsMenuItems(
  page: PackSettingsPage,
  index: IndexPage,
  act: PackActions & PackIndexActions,
  checkAtLaunch: boolean,
): MenuItem[] {
  const packs = page.packs.map((p) =>
    warned(
      submenu(`set-pack-${p.id}`, p.label, [
        ...p.details.map((line, i) => infoRow(`set-pack-${p.id}-d${i}`, line)),
        ...updateRows(p, index, act),
        ...(p.canRemove ? [action(`set-pack-${p.id}-remove`, "Remove at Next Launch", () => act.remove(p.id))] : []),
        ...(p.canKeep ? [action(`set-pack-${p.id}-keep`, "Keep", () => act.keep(p.id))] : []),
      ]),
      p.warn,
    ),
  );
  const development = page.development.map((d, i) =>
    warned(
      submenu(`set-packs-dev-${i}`, d.label, [
        ...d.details.map((line, j) => infoRow(`set-packs-dev-${i}-d${j}`, line)),
        action(`set-packs-dev-${i}-remove`, "Remove from List", () => act.removeFolder(d.folder)),
      ]),
      d.warn,
    ),
  );
  return [
    ...(packs.length ? packs : [infoRow("set-packs-none", "(No Packs)")]),
    ...(page.warning !== undefined ? [warned(infoRow("set-packs-warning", page.warning), true)] : []),
    separator("set-packs-sep"),
    action("set-packs-install", "Install from File...", () => void act.installFromFile()),
    availableSubmenu(index, act),
    submenu("set-packs-dev", "Development Packs", [
      ...development,
      action("set-packs-dev-add", "Add Folder...", () => void act.addFolder()),
    ]),
    cycler("set-packs-check", "Check for Updates at Launch", OFF_ON, checkAtLaunch ? 1 : 0, (n) =>
      act.setCheckAtLaunch(n === 1),
    ),
  ];
}

export interface PacksSubmenuDeps {
  /** The saved Development packs (config.json's packs.development). */
  readonly development: readonly string[];
  readonly browse: (opts: FileBrowserOpts) => Promise<string | null>;
  readonly notify: (notice: Notice) => void;
  /** Raises the offer modal (Available's Install of a pack that needs others). */
  readonly offerPacks?: (offer: PackOffer) => void;
  readonly userConfig: Pick<
    UserConfigStore,
    "addDevelopmentPack" | "removeDevelopmentPack" | "setCheckPackUpdatesAtLaunch"
  >;
  /** The launch check setting (config.json's packs.checkUpdatesAtLaunch). */
  readonly checkAtLaunch: boolean;
  /** What the signed index offers now (src/packs/packIndexPage.ts). */
  readonly index: IndexPage;
}

/** Settings' `Packs` row: opening it drops the cached listing and loads the cached index (so Update shows without
 *  opening Available), and re-renders App, which builds the page again from a fresh read (the rows shown at the open
 *  are the previous render's). */
export function packsSubmenu(deps: PacksSubmenuDeps): MenuItem {
  const page = packSettingsPage(currentPackListing(), deps.development);
  const act = {
    ...packActions({ browse: deps.browse, notify: deps.notify, userConfig: deps.userConfig }),
    ...packIndexActions({ notify: deps.notify, offerPacks: deps.offerPacks, userConfig: deps.userConfig }),
  };
  const label = deps.index.updates.size > 0 ? "Packs (Updates)" : "Packs";
  return submenu(
    "set-packs",
    label,
    packsMenuItems(page, deps.index, act, deps.checkAtLaunch),
    () => {
      forgetPackListing();
      void act.loadCached();
    },
  );
}
