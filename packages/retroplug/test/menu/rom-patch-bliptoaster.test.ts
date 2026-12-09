// BlipToaster's half of the ROM bake (menu/rom-patch.test.ts holds the shell's: the two whole-ROM rows, built once
// off the AssetMenuSpec): a SETTINGS pin is an edit worth baking on its own, and the bake carries it into the .nes. A
// pinned settings block is the cart's own knowledge, so this case stays with BlipToaster.
import { commitCartUi } from "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { composeAppStores, type AppStores } from "../../src/appStores";
import { buildInstanceMenu, type MenuContext } from "../../ui/screens/menu/menuDefs";
import type { MenuItem } from "@retroplug/ui/menu";
import { BlipToasterRom } from "@retroplug/bliptoaster/rom";
import { blipToasterRom } from "../systems/cartFixtures";

commitCartUi();

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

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

test("BlipToaster's bake carries the pinned SETTINGS too, and a settings pin alone un-greys the rows", () => {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/bake-bt.nes", blipToasterRom());
  const id = stores.project.systems.addSystem("/roms/bake-bt.nes")!;
  const kids = () =>
    submenuChildren(
      buildInstanceMenu({ ...ctxOf(stores), system: stores.project.systems.view()[0] }).items,
      "inst-bliptoaster",
    );
  expect(findItem(kids(), "bliptoaster-patch-rom")?.disabled).toBe(true);

  // A pinned setting is an edit worth baking even with an empty override list - the rows read that off the
  // catalog (hasEdits), not off the override list alone.
  stores.project.systems.setRoleConfig(id, "bliptoaster-assets", { settings: { theme: 11, ppu: false } });
  expect(findItem(kids(), "bliptoaster-patch-rom")?.disabled).toBeFalsy();

  // Bake must be the image construct hands the core - settings included, or the .nes on disk would boot
  // differently from the project that wrote it.
  stores.project.systems.reloadSystem(stores.project.systems.view()[0].id);
  const effective = new Uint8Array(be.lastBoot()!.rom!.bytes);
  expect(findItem(kids(), "bliptoaster-patch-rom")!.prompt!.onConfirm("")).toBe(null);
  expect(sameBytes(be.readFile("/roms/bake-bt.nes")!, effective)).toBe(true);

  const baked = BlipToasterRom.fromBytes(be.readFile("/roms/bake-bt.nes")!);
  expect(baked.settings()).toEqual({ baseChannel: 0, ppu: false, velCurve: false, theme: 11, font: 0 });
  // And the pin is gone: the bytes are in the file now, so the rows grey out again and a later hand-edit of the
  // .nes is not silently overridden by a stale project pin.
  const cfg = stores.project.systems.view()[0].roles.find((r) => r.kind === "bliptoaster-assets")!.config;
  expect(cfg.settings).toEqual({});
  expect(findItem(kids(), "bliptoaster-patch-rom")?.disabled).toBe(true);
});
