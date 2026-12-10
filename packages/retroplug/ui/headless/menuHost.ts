// The CLI's menu host (rp:menu): a host of the cli shared module set, registered in the set's table, which the SDK's
// menuModel imports by name (docs/downloadable-packs-part6b1-plan.md). It seeds the product's ui contributions (the
// generated menus, through ../contributions/menus), loads every pack's ui half into this context, and builds the store
// graph the menu reads from the session's own stores: never composeAppStores, whose second ProjectStore would publish a
// graph without the session's systems (src/bootSession.ts).
import "../contributions/menus";
import { loadPacks, packStatus } from "../../src/packs/loadPacks";
import { nativePackHost } from "../../src/packs/packHost";
import { UserConfigStore } from "../../src/userConfigStore";
import { BindingsStore } from "../../src/bindingsStore";
import { FileSelection } from "../../src/fileSelection";
import { RenderJobs } from "../../src/renderJobs";
import type { AppStores } from "../../src/appStores";
import type { Session } from "../../src/bootSession";
import type { MenuModel } from "../../src/menuModelTypes";
import { UI_HALF } from "../packs/uiHalf";
import { headlessMenu } from "./menuModel";

/** The session's menu model. Rejects naming each pack whose ui half did not load, since its rows would be missing. The
 *  user config is loaded (and written when absent, as a first launch writes it); the bindings resolve to the defaults
 *  without a profile file. */
export async function openMenuModel(session: Session): Promise<MenuModel> {
  const host = nativePackHost();
  await loadPacks(host, { ui: UI_HALF });
  const status = packStatus();
  const missing = host
    .list()
    .filter((p) => p.halves.includes("ui") && !(status.loaded[p.id] ?? []).includes("ui"))
    .map((p) => `${p.id} (${status.refused[p.id] ?? "its ui half did not load"})`);
  if (missing.length > 0) throw new Error(`menuModel: these packs' menu rows are missing: ${missing.join("; ")}`);
  const { backend, project, recent, registry } = session;
  recent.load();
  const userConfig = new UserConfigStore(backend);
  userConfig.load();
  const stores: AppStores = {
    backend,
    registry,
    recent,
    userConfig,
    bindings: new BindingsStore(backend, userConfig),
    project,
    fileSelection: new FileSelection(backend, project.systems),
    renders: new RenderJobs(backend, () => project.systems.view().map((s) => s.id)),
  };
  return headlessMenu(stores);
}
