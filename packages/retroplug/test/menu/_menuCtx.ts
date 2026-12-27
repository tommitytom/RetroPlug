// The MenuContext the menu tests build their trees against: the stores' current views, and host actions that do
// nothing unless a test overrides one.
import type { AppStores } from "../../src/appStores";
import type { MenuContext } from "../../ui/screens/menu/menuDefs";

export function menuCtx(stores: AppStores, overrides: Partial<MenuContext> = {}): MenuContext {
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
    ...overrides,
  };
}
