// The fixture console's UI half: the System submenu's card rows, so the shell's Files view (ui/views/files) and the
// menu's card rows have a vehicle with no outside pack. The core reports the folder its `sdRoot` names as its storage
// (ConsoleFixture.hpp storageRootInto, labelled "Fixture Card"); `sdRoot` is construct-time, so a pick rebuilds the
// system (setRoleConfig does), carrying the battery. A builder rather than a row, since a row cycles fixed values and
// this one is a folder picked through the host's dialog.
import type { SystemInfo } from "@retroplug/core/host";
import { shortenMiddle } from "@retroplug/core/path";
import { findRole } from "@retroplug/core/systemRoles";
import { defineUi, type MenuBuilder, type UiHost } from "@retroplug/ui/contribution";
import { action, browseThen, type MenuItem } from "@retroplug/ui/menu";

/** The longest row label before the folder's middle is elided. */
const SD_LABEL_MAX = 38;

/** The folder the core's card maps to, as the consolefix role holds it ("" or absent: no card). */
export function sdRootOf(sys: SystemInfo): string {
  const root = findRole(sys.roles, "consolefix")?.config.sdRoot;
  return typeof root === "string" ? root : "";
}

/** The card rows: the folder, picked with the host's folder dialog, and while one is set, a row that takes it away. */
export function sdCardRows(host: UiHost, sys: SystemInfo): MenuItem[] {
  const root = sdRootOf(sys);
  const prefix = "SD Card: ";
  const shown = root ? shortenMiddle(root, SD_LABEL_MAX - prefix.length) : "None";
  const pick: MenuItem = {
    ...action("sys-consolefix-sdroot", `${prefix}${shown}`, () =>
      browseThen(host, { title: "SD Card Folder", patterns: [], directory: true, startDir: root }, (path) =>
        host.systems.setRoleConfig(sys.id, "consolefix", { sdRoot: path }),
      ),
    ),
    keepOpen: true,
  };
  if (!root) return [pick];
  const clear = action("sys-consolefix-sdroot-clear", "No SD Card", () =>
    host.systems.setRoleConfig(sys.id, "consolefix", { sdRoot: "" }),
  );
  return [pick, { ...clear, keepOpen: true }];
}

export const SD_CARD_MENU: MenuBuilder = {
  placement: "system.settings",
  build: (host, sys) =>
    sys !== null && sys.platform === "fixture" && findRole(sys.roles, "consolefix") ? sdCardRows(host, sys) : [],
};

export default defineUi({ menus: [SD_CARD_MENU] });
