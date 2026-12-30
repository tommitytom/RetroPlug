// The instance rows that bring a ROM in (Add Instance, Replace Instance, Swap ROM) when nothing opens the pick: each
// offers the pack that would, and the retry it hands over repeats that row's own act on the system as it is by then.
import { test, expect } from "@retroplug/testing";
import { MockBackend, sramBytesFor } from "../../testing/mockBackend";
import { composeAppStores, type AppStores } from "../../src/appStores";
import { buildInstanceMenu, type MenuContext } from "../../ui/screens/menu/menuDefs";
import type { MenuItem } from "@retroplug/ui/menu";
import { garbage, gbRom, gbRomBattery } from "../systems/fixtures";
import { menuCtx } from "./_menuCtx";

const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

const findItem = (items: MenuItem[], id: string) => items.find((i) => i.id === id);
const submenuChildren = (items: MenuItem[], id: string): MenuItem[] => {
  const sm = items.find((i) => i.id === id);
  return sm && sm.kind === "submenu" ? sm.children ?? [] : [];
};

const PICK = "/roms/later.gb"; // a file nothing opens until a test makes it a ROM

// Two instances, so Replace Instance shows; the menu is anchored to the first.
function setup() {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/a.gb", gbRomBattery());
  const id = stores.project.systems.addSystem("/roms/a.gb")!;
  stores.project.systems.addSystem("/roms/a.gb");
  be.seed(PICK, garbage());
  const offers: { path: string; retry: () => void; from: string }[] = [];
  const menu = (overrides: Partial<MenuContext> = {}): MenuItem[] => {
    const system = stores.project.systems.view().find((s) => s.id === id)!;
    const offerRom: MenuContext["offerRom"] = (path, retry, from) => {
      offers.push({ path, retry, from });
      return Promise.resolve(true);
    };
    return buildInstanceMenu({ ...menuCtx(stores, { offerRom, ...overrides }), system }).items;
  };
  return { be, stores, id, offers, menu };
}

const paths = (stores: AppStores) => stores.project.systems.view().map((s) => s.romPath);
const swapRow = (items: MenuItem[]) => findItem(submenuChildren(items, "inst-system"), "sys-swaprom")!;

test("Add Instance offers the pick, and the retry adds it in the anchored instance's link group", async () => {
  const { be, stores, id, offers, menu } = setup();
  be.queueBrowse(PICK);
  findItem(menu(), "inst-add")!.onSelect!();
  await flush();
  expect(offers.map((o) => [o.path, o.from])).toEqual([[PICK, "pick"]]);
  expect(paths(stores)).toEqual(["/roms/a.gb", "/roms/a.gb"]);

  be.seed(PICK, gbRom());
  stores.project.systems.reset(id); // the anchored instance is rebuilt under a new id before the pack is loaded
  offers[0].retry();
  const view = stores.project.systems.view();
  expect(paths(stores)).toEqual(["/roms/a.gb", "/roms/a.gb", PICK]);
  const groupOf = (i: number) => (view[i].roles.find((r) => r.kind === "sameboy")!.config as { linkGroupId: number }).linkGroupId;
  expect([groupOf(0), groupOf(1), groupOf(2)]).toEqual([1, 0, 1]);
});

test("Add Instance's retry keeps the save the pick was paired with", async () => {
  const { be, stores, offers, menu } = setup();
  be.seed("/saves/mine.sav", "mine");
  be.queueBrowse("/saves/mine.sav", PICK);
  findItem(menu(), "inst-add")!.onSelect!();
  await flush();

  be.seed(PICK, gbRom());
  offers[0].retry();
  expect(stores.project.systems.view()[2].savPath).toBe("/saves/mine.sav");
});

test("Replace Instance offers the pick, and the retry replaces the instance as it is by then", async () => {
  const { be, stores, id, offers, menu } = setup();
  be.seed("/saves/mine.sav", "mine");
  be.queueBrowse("/saves/mine.sav", PICK);
  findItem(menu(), "inst-replace")!.onSelect!();
  await flush();
  expect(offers.map((o) => [o.path, o.from])).toEqual([[PICK, "pick"]]);
  expect(paths(stores)).toEqual(["/roms/a.gb", "/roms/a.gb"]);

  be.seed(PICK, gbRom());
  stores.project.systems.reset(id);
  offers[0].retry();
  expect(paths(stores)).toEqual([PICK, "/roms/a.gb"]);
  expect(stores.project.systems.view()[0].savPath).toBe("/saves/mine.sav");
});

test("Replace Instance's retry goes through the song guard, which may rebuild the system before it proceeds", async () => {
  const { be, stores, id, offers, menu } = setup();
  const guarded: { id: number; proceed: () => void }[] = [];
  be.queueBrowse(PICK);
  findItem(menu({ guardSongReplace: (sys, proceed) => void guarded.push({ id: sys, proceed }) }), "inst-replace")!
    .onSelect!();
  await flush();

  be.seed(PICK, gbRom());
  offers[0].retry();
  expect(guarded.map((g) => g.id)).toEqual([id]);
  expect(paths(stores)).toEqual(["/roms/a.gb", "/roms/a.gb"]);

  stores.project.systems.reset(id);
  guarded[0].proceed();
  expect(paths(stores)).toEqual([PICK, "/roms/a.gb"]);
});

test("Swap ROM offers the pick, and the retry swaps it in keeping the live SRAM", async () => {
  const { be, stores, id, offers, menu } = setup();
  be.queueBrowse(PICK);
  swapRow(menu()).onSelect!();
  await flush();
  expect(offers.map((o) => [o.path, o.from])).toEqual([[PICK, "pick"]]);

  be.seed(PICK, gbRomBattery());
  stores.project.systems.reset(id);
  const current = stores.project.systems.currentId(id)!;
  offers[0].retry();
  expect(paths(stores)).toEqual([PICK, "/roms/a.gb"]);
  expect(new Uint8Array(be.lastBoot()!.sram!.bytes)).toEqual(sramBytesFor(current));
});

test("a retry whose instance is gone does nothing", async () => {
  const { be, stores, id, offers, menu } = setup();
  const items = menu();
  be.queueBrowse(PICK, PICK);
  findItem(items, "inst-replace")!.onSelect!();
  await flush();
  swapRow(items).onSelect!();
  await flush();
  expect(offers.length).toBe(2);

  be.seed(PICK, gbRom());
  stores.project.systems.removeSystem(id);
  offers[0].retry();
  offers[1].retry();
  expect(paths(stores)).toEqual(["/roms/a.gb"]);
});
