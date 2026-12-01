// Settings > Packs' rows (docs/downloadable-packs-m4b-design.md section 3): the page model (src/packs/packSettings.ts)
// as menu items. Each pack is a submenu of its details (read-only rows) and its action; then Install from File... and
// the Development Packs submenu, its saved folders and Add Folder.... The rows' actions close the menu, the default for
// an action row; an install or a folder load answers with a notice.
import { action, infoRow, separator, submenu, type MenuItem } from "@retroplug/ui/menu";
import type { FileBrowserOpts } from "@retroplug/core/host";
import { packSettingsPage, type Notice, type PackSettingsPage } from "../../../src/packs/packSettings";
import type { UserConfigStore } from "../../../src/userConfigStore";
import { currentPackListing, forgetPackListing, packActions, type PackActions } from "../../app/packActions";

const warned = (item: MenuItem, warn: boolean): MenuItem => (warn ? { ...item, warn: true } : item);

/** The Packs submenu's children for `page`, each action reaching `act`. */
export function packsMenuItems(page: PackSettingsPage, act: PackActions): MenuItem[] {
  const packs = page.packs.map((p) =>
    warned(
      submenu(`set-pack-${p.id}`, p.label, [
        ...p.details.map((line, i) => infoRow(`set-pack-${p.id}-d${i}`, line)),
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
    submenu("set-packs-dev", "Development Packs", [
      ...development,
      action("set-packs-dev-add", "Add Folder...", () => void act.addFolder()),
    ]),
  ];
}

export interface PacksSubmenuDeps {
  /** The saved Development packs (config.json's packs.development). */
  readonly development: readonly string[];
  readonly browse: (opts: FileBrowserOpts) => Promise<string | null>;
  readonly notify: (notice: Notice) => void;
  readonly userConfig: Pick<UserConfigStore, "addDevelopmentPack" | "removeDevelopmentPack">;
}

/** Settings' `Packs` row: opening it drops the cached listing and re-renders App, which builds the page again from a
 *  fresh read (the rows shown at the open are the previous render's). */
export function packsSubmenu(deps: PacksSubmenuDeps): MenuItem {
  const page = packSettingsPage(currentPackListing(), deps.development);
  const act = packActions({ browse: deps.browse, notify: deps.notify, userConfig: deps.userConfig });
  return submenu("set-packs", "Packs", packsMenuItems(page, act), forgetPackListing);
}
