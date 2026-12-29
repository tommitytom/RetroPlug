// One tracker's instance submenu, composed from what its package contributes.

import type { SystemView } from "../../../src/systemsStore";
import { roleRowItems } from "./configRows";
import { contributedTrackerUi } from "../../host/menuContributions";
import type { TrackerIntegration } from "@retroplug/tracker/trackerIntegration";
import type { MenuItem } from "@retroplug/ui/menu";
import { assetMenu, romPatchRows } from "./assetMenu";
import { buildContext } from "./assetRom";
import { hostOf, type MenuContext } from "./menuContext";
import { songMenu } from "./songsMenu";

// --- one tracker's instance submenu --------------------------------------------------------------------

/** One tracker's instance-submenu children, composed from what its package contributes: the rows its `extras` declare
 *  (its sync knobs), the fragment its `extras.build` returns (the HD Player, BlipToaster's settings), the shared Songs
 *  menu over its `song` spec, its asset menus and then the whole-ROM bake rows. A cart contributes the specs it has, so
 *  an asset-only console (BlipToaster) builds no Songs menu and an asset-less one builds no asset rows. */
export function trackerChildren(t: TrackerIntegration, ctx: MenuContext, sys: SystemView): MenuItem[] {
  const ui = contributedTrackerUi(t.id);
  if (!ui) return [];
  const host = hostOf(ctx);
  const systems = ctx.stores.project.systems;
  return [
    ...roleRowItems(
      ui.extras?.rows ?? [],
      sys,
      (kind) => ctx.stores.registry.roleType(kind),
      (role, key, val) => systems.setRoleConfig(sys.id, role, { [key]: val }),
    ),
    ...(ui.extras?.build ? ui.extras.build(host, sys, buildContext(ctx)) : []),
    ...(ui.song ? [songMenu(ui.song, ctx, sys)] : []),
    ...(ui.asset ? [...assetMenu(ui.asset, ctx, sys), ...romPatchRows(ui.asset, ctx, sys)] : []),
  ];
}
