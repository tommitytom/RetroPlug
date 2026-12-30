// The menu's per-path ROM caches (ui/screens/menu/assetRom.ts) follow the file: a read that failed is asked again, and
// a ROM the file watcher reports as changed on disk is read again, with Reload on ROM Change on or off.
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { composeAppStores, type AppStores } from "../../src/appStores";
import { FileWatcher } from "../../src/fileWatcher";
import { buildInstanceMenu, trackerCartLabel } from "../../ui/screens/menu/menuDefs";
import type { MenuItem } from "@retroplug/ui/menu";
import { ROM_SIZE, BANK_SIZE, PALETTE_SIZE, PALETTE_CHECK } from "@retroplug/lsdj/rom";
import { gbRomBattery } from "../systems/fixtures";
import { watchRomFiles } from "../../ui/screens/menu/assetRom";
import { menuCtx } from "./_menuCtx";

// A 1 MiB LSDj image whose version title and palette names (four of one letter) are the caller's, so a rebuilt ROM
// reads differently in the title and in the asset lists.
function lsdjRom(version: string, letter: string): Uint8Array {
  const b = new Uint8Array(ROM_SIZE);
  b.set(gbRomBattery(), 0);
  const title = `LSDJ-V${version}`;
  for (let i = 0; i < title.length; i++) b[0x134 + i] = title.charCodeAt(i);
  const count = 2;
  b.set(PALETTE_CHECK, 1 * BANK_SIZE + 0x100 + count * PALETTE_SIZE);
  const nb = 27 * BANK_SIZE + 0x200;
  for (let i = 0; i < 3 + 2 * count; i++) for (let j = 0; j < 4; j++) b[nb + i * 5 + j] = letter.charCodeAt(0);
  b[nb + 15 + 2 * count * 5 + 4] = 0x01;
  return b;
}

const submenuChildren = (items: MenuItem[], id: string): MenuItem[] => {
  const sm = items.find((i) => i.id === id);
  return sm && sm.kind === "submenu" ? sm.children ?? [] : [];
};

// One LSDj system on its own ROM path (the caches are per path and outlive a test).
function setup(romPath: string) {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed(romPath, lsdjRom("9.4.2", "A"));
  stores.project.systems.addSystem(romPath);
  return { be, stores };
}

const sysOf = (stores: AppStores) => stores.project.systems.view()[0];
const palettes = (stores: AppStores): string[] =>
  submenuChildren(
    submenuChildren(buildInstanceMenu({ ...menuCtx(stores), system: sysOf(stores) }).items, "inst-lsdj"),
    "lsdj-palettes",
  ).map((row) => row.label ?? "");
const cartLabel = (be: MockBackend, stores: AppStores) => trackerCartLabel(be, sysOf(stores));

test("asset lists come back once a ROM whose read failed reappears", () => {
  const { be, stores } = setup("/roms/gone-assets.gb");
  be.unseed("/roms/gone-assets.gb");
  expect(palettes(stores)).toEqual([]);

  be.seed("/roms/gone-assets.gb", lsdjRom("9.4.2", "A"));
  expect(palettes(stores)).toEqual(["[0] AAAA", "[1] AAAA"]);
});

test("the cart's name comes back once a ROM whose read failed reappears", () => {
  const { be, stores } = setup("/roms/gone-title.gb");
  be.unseed("/roms/gone-title.gb");
  expect(cartLabel(be, stores)).toBe(null);

  be.seed("/roms/gone-title.gb", lsdjRom("9.4.2", "A"));
  expect(cartLabel(be, stores)).toBe("LSDj v9.4.2");
});

for (const reload of [false, true]) {
  test(`a ROM rebuilt on disk is read again when the watcher reports it (Reload on ROM Change ${reload ? "on" : "off"})`, () => {
    const romPath = `/roms/rebuilt-${reload ? "on" : "off"}.gb`;
    const { be, stores } = setup(romPath);
    watchRomFiles(stores.project.systems);
    const watcher = new FileWatcher(be, stores.userConfig, stores.project.systems);
    stores.project.systems.setReloadOnRomChange(sysOf(stores).id, reload);
    expect(palettes(stores)).toEqual(["[0] AAAA", "[1] AAAA"]);
    expect(cartLabel(be, stores)).toBe("LSDj v9.4.2");

    be.seed(romPath, lsdjRom("9.5.0", "B"));
    be.emitFileChange(romPath);
    expect(watcher.pump().romReloaded.length).toBe(reload ? 1 : 0);

    expect(palettes(stores)).toEqual(["[0] BBBB", "[1] BBBB"]);
    expect(cartLabel(be, stores)).toBe("LSDj v9.5.0");
  });
}

test("a ROM rebuilt while no system held it is read again when it is added back, with no watcher", () => {
  const romPath = "/roms/re-added.gb";
  const { be, stores } = setup(romPath);
  watchRomFiles(stores.project.systems);
  expect(palettes(stores)).toEqual(["[0] AAAA", "[1] AAAA"]);
  expect(cartLabel(be, stores)).toBe("LSDj v9.4.2");

  stores.project.systems.removeSystem(sysOf(stores).id);
  be.seed(romPath, lsdjRom("9.5.0", "B"));
  stores.project.systems.addSystem(romPath);

  expect(palettes(stores)).toEqual(["[0] BBBB", "[1] BBBB"]);
  expect(cartLabel(be, stores)).toBe("LSDj v9.5.0");
});

test("a reload's change is announced only once what was cached of the ROM is dropped", () => {
  const romPath = "/roms/reload-order.gb";
  const { be, stores } = setup(romPath);
  watchRomFiles(stores.project.systems);
  const watcher = new FileWatcher(be, stores.userConfig, stores.project.systems);
  stores.project.systems.setReloadOnRomChange(sysOf(stores).id, true);
  expect(cartLabel(be, stores)).toBe("LSDj v9.4.2");

  const announced: (string | null)[] = [];
  stores.project.addOnSystemsChange(() => announced.push(cartLabel(be, stores)));
  be.seed(romPath, lsdjRom("9.5.0", "B"));
  be.emitFileChange(romPath);
  watcher.pump();

  expect(announced).toEqual(["LSDj v9.5.0"]);
});

test("a watched ROM change re-renders with Reload on ROM Change off, and leaves the project clean", () => {
  const romPath = "/roms/redraw.gb";
  const be = new MockBackend("/cfg");
  const channels: string[] = [];
  const stores = composeAppStores({ backend: be, notify: (channel) => channels.push(channel) });
  be.seed(romPath, lsdjRom("9.4.2", "A"));
  stores.project.systems.addSystem(romPath);
  expect(stores.project.save("/proj/a.rplg")).toBeTruthy();
  const watcher = new FileWatcher(be, stores.userConfig, stores.project.systems);
  channels.length = 0;

  be.emitFileChange(romPath);
  watcher.pump();

  expect(channels).toEqual(["systems"]);
  expect(stores.project.isDirty()).toBe(false);
});
