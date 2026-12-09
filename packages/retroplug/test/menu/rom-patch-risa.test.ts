// risa's half of the ROM bake (menu/rom-patch.test.ts holds the shell's, built once off the AssetMenuSpec): risa gets
// the same two whole-ROM rows, and patching bakes an inline theme override into the .nes, read back off the new bytes.
// The case as rom-patch.test.ts held it before 6ce5ff231, verbatim. A cart file: it leaves with risa.
import { commitCartUi } from "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { composeAppStores, type AppStores } from "../../src/appStores";
import { buildInstanceMenu, type MenuContext } from "../../ui/screens/menu/menuDefs";
import type { MenuItem } from "@retroplug/ui/menu";
import { risaRomFull } from "../systems/cartFixtures";

commitCartUi();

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
  return sm && sm.kind === "submenu" ? sm.children ?? [] : [];
}

test("risa gets the same two rows, and patching bakes a theme into the .nes", () => {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/bake.nes", risaRomFull());
  const id = stores.project.systems.addSystem("/roms/bake.nes")!;
  const kids = () =>
    submenuChildren(
      buildInstanceMenu({ ...ctxOf(stores), system: stores.project.systems.view()[0] }).items,
      "inst-risa",
    );
  expect(findItem(kids(), "risa-patch-rom")?.disabled).toBe(true); // the shared builder, not an LSDj-only row

  stores.project.systems.setRoleConfig(id, "risa-assets", {
    overrides: [
      {
        type: "theme",
        slot: 1,
        name: "NEON",
        theme: {
          name: "NEON",
          bg: "0x0D",
          normal: "0x30",
          shaded: "0x10",
          alternate: "0x20",
          status: "0x05",
          cursor: "0x15",
          selection: "0x25",
        },
      },
    ],
  });
  expect(findItem(submenuChildren(kids(), "risa-themes"), "risa-theme-1")?.label).toBe("[1] NEON ~"); // override

  expect(findItem(kids(), "risa-patch-rom")!.prompt!.onConfirm("")).toBe(null);

  // Baked into the .nes: the theme survives with no override behind it (no *), read back off the new bytes.
  expect(findItem(submenuChildren(kids(), "risa-themes"), "risa-theme-1")?.label).toBe("[1] NEON");
  const role = stores.project.systems.view()[0].roles.find((r) => r.kind === "risa-assets");
  expect((role?.config.overrides as unknown[]).length).toBe(0);
});
