// The From Installed Packs rows (docs/downloadable-packs-part6a2-plan.md Task 5): one submenu beside Load..., Add
// Instance and Replace Instance when a loaded pack carries a ROM; picking a ROM copies it and opens the copy.
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { composeAppStores } from "../../src/appStores";
import { buildInstanceMenu, buildStartMenu, type MenuContext } from "../../ui/screens/menu/menuDefs";
import { assertUniqueMenuIds } from "../../ui/host/menuContributions";
import type { PackRomsView } from "../../ui/app/packRoms";
import type { Notice } from "../../src/packs/packSettings";
import type { MenuItem } from "@retroplug/ui/menu";
import { gbRom } from "../systems/fixtures";
import { smsggdjRom, smsggdjRam } from "../systems/cartFixtures";
import { buildSav, SMDJ4_BLOCK_LEN } from "@retroplug/smsggdj/codec/sav";

const PACK_ROM = "/packs/cart/1.0.0/roms/cart.gb";
const view = (): PackRomsView => ({
  root: "/data/roms",
  groups: [
    {
      id: "cart",
      name: "Cart Pack",
      version: "1.0.0",
      dir: "/packs/cart/1.0.0",
      roms: [{ file: "roms/cart.gb", name: "Cart", license: "MIT", licenseFile: "roms/LICENSE", path: PACK_ROM }],
    },
    {
      id: "other",
      name: "Other",
      version: "2.0.0",
      dir: "/packs/other/2.0.0",
      roms: [
        { file: "roms/o.gb", name: "O", license: "GPL", licenseFile: "LICENSE", path: "/packs/other/2.0.0/roms/o.gb" },
      ],
    },
  ],
});

function setup(withRoms: boolean, systems = 1, roms: PackRomsView = view()) {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed(PACK_ROM, gbRom());
  be.seed("/packs/other/2.0.0/roms/o.gb", gbRom());
  be.seed("/roms/a.gb", gbRom());
  be.seed("/roms/b.gb", gbRom());
  for (let i = 0; i < systems; i++) stores.project.systems.addSystem(i === 0 ? "/roms/a.gb" : "/roms/b.gb");
  const loaded: string[] = [];
  const projects: string[] = [];
  const notices: Notice[] = [];
  const songAsked: number[] = [];
  const ctx = (): MenuContext => ({
    stores,
    settings: stores.project.settings(),
    userConfig: stores.userConfig.config(),
    bindings: stores.bindings.resolvedBindings(),
    systems: stores.project.systems.view(),
    recent: stores.recent.view(),
    version: "",
    newProject: () => {},
    loadProject: (p) => void projects.push(p),
    loadRomAsProject: (p) => void loaded.push(p),
    requestExit: () => {},
    beginSongImport: () => {},
    notify: (n) => void notices.push(n),
    guardSongReplace: (id, proceed) => {
      songAsked.push(id);
      proceed();
    },
    ...(withRoms ? { packRoms: () => roms } : {}),
  });
  const instance = (): MenuItem[] => {
    const c = ctx();
    return buildInstanceMenu({ ...c, system: c.systems[0] }).items;
  };
  const start = (): MenuItem[] => buildStartMenu(ctx()).items;
  return { ctx, be, stores, loaded, projects, notices, songAsked, instance, start };
}

const ids = (items: MenuItem[]): string[] => items.map((i) => i.id);
const rowAfter = (items: MenuItem[], id: string, next: string): void => {
  const at = ids(items).indexOf(id);
  expect(at).toBeGreaterThanOrEqual(0);
  expect(items[at + 1].id).toBe(next);
};

test("no rows without packRoms or with no groups, in the start and instance menus", () => {
  const s = setup(false);
  for (const items of [s.start(), s.instance()]) expect(ids(items).filter((i) => i.includes("-packs"))).toEqual([]);
  const none = setup(true, 1, { root: "/data/roms", groups: [] });
  for (const items of [none.start(), none.instance()]) {
    expect(ids(items).filter((i) => i.includes("-packs"))).toEqual([]);
  }
});

test("the rows sit right after their verb's row, with a header per pack and <name> - <license> rows", () => {
  const s = setup(true, 2);
  const inst = s.instance();
  rowAfter(inst, "inst-load", "inst-load-packs");
  rowAfter(inst, "inst-add", "inst-add-packs");
  rowAfter(inst, "inst-replace", "inst-replace-packs");
  rowAfter(s.start(), "start-load", "start-load-packs");
  const row = inst.find((i) => i.id === "inst-load-packs")!;
  expect(row.label).toBe("Load From Installed Packs");
  expect(row.children!.map((k) => k.label)).toEqual([
    "Cart Pack 1.0.0", "Cart - MIT", "", "Other 2.0.0", "O - GPL",
  ]);
  expect(row.children!.map((k) => k.id).includes("inst-load-packs:other:sep")).toBe(true);
  assertUniqueMenuIds(inst, "the instance menu");
  assertUniqueMenuIds(s.start(), "the start menu");
});

test("two packs whose ids run into each other (foo, foo-0) keep every row id unique", () => {
  const one = (id: string): PackRomsView["groups"][number] => ({
    id,
    name: id,
    version: "1.0.0",
    dir: "/packs/" + id,
    roms: [{ file: "roms/r.gb", name: "R", license: "MIT", licenseFile: "LICENSE", path: PACK_ROM }],
  });
  const s = setup(true, 1, { root: "/data/roms", groups: [one("foo"), one("foo-0"), one("foo-sep")] });
  const row = s.instance().find((i) => i.id === "inst-load-packs")!;
  assertUniqueMenuIds(row.children!, "the Load From Installed Packs rows");
  expect(row.children!.length).toBe(3 + 3 + 2);
});

test("Replace From Installed Packs shows only with two systems", () => {
  expect(ids(setup(true, 1).instance()).includes("inst-replace-packs")).toBe(false);
  expect(ids(setup(true, 2).instance()).includes("inst-replace-packs")).toBe(true);
});

test("Load copies the ROM into <root>/<id>/ and loads the copy as a project", () => {
  const s = setup(true);
  s.start().find((i) => i.id === "start-load-packs")!.children!.find((k) => k.label === "Cart - MIT")!.onSelect!();
  expect(s.be.readFile("/data/roms/cart/cart.gb")).toEqual(gbRom());
  expect(s.loaded).toEqual(["/data/roms/cart/cart.gb"]);
  expect(s.projects).toEqual([]);
});

test("a <copy>.rplg beside the copy loads that project instead", () => {
  const s = setup(true);
  s.be.seed("/data/roms/cart/cart.rplg", "project");
  s.instance().find((i) => i.id === "inst-load-packs")!.children![1].onSelect!();
  expect(s.projects).toEqual(["/data/roms/cart/cart.rplg"]);
  expect(s.loaded).toEqual([]);
});

test("Add adds a system whose ROM is the copy", () => {
  const s = setup(true);
  s.instance().find((i) => i.id === "inst-add-packs")!.children![1].onSelect!();
  const roms = s.stores.project.systems.view().map((v) => v.romPath);
  expect(roms).toEqual(["/roms/a.gb", "/data/roms/cart/cart.gb"]);
});

test("Replace replaces with the copy and asks no second song question", () => {
  const s = setup(true, 2);
  const row = s.instance().find((i) => i.id === "inst-replace-packs")!.children![1];
  row.onSelect!();
  const roms = s.stores.project.systems.view().map((v) => v.romPath);
  expect(roms.includes("/data/roms/cart/cart.gb")).toBe(true);
  expect(roms.length).toBe(2);
  expect(s.songAsked).toEqual([]);
});

test("Replace over an unsaved song: the ROM row is the song prompt, and confirming replaces", () => {
  const s = setup(true, 2);
  s.be.seed("/roms/g.sms", smsggdjRom("0.45"));
  const id = s.stores.project.systems.addSystem("/roms/g.sms")!;
  const block = new Uint8Array(SMDJ4_BLOCK_LEN);
  s.be.setSram(id, buildSav([{ block, name: "ALPHA" }], 32 * 1024)!);
  const typed = new Uint8Array(SMDJ4_BLOCK_LEN);
  typed[9] = 0x42; // typed into the cart and saved in no slot
  s.be.setRam(id, smsggdjRam({ block: typed, edited: true }));
  const c = s.ctx();
  const sys = c.systems.find((v) => v.id === id)!;
  const row = buildInstanceMenu({ ...c, system: sys }).items.find((i) => i.id === "inst-replace-packs")!.children![1];
  expect(row.kind).toBe("prompt");
  expect(s.songAsked).toEqual([]);
  row.prompt!.onConfirm!("");
  expect(s.stores.project.systems.view().some((v) => v.romPath === "/data/roms/cart/cart.gb")).toBe(true);
});

test("a refused copy notifies ROM Not Copied", () => {
  const s = setup(true);
  s.be.seed(PACK_ROM, new Uint8Array(0));
  s.instance().find((i) => i.id === "inst-load-packs")!.children![1].onSelect!();
  expect(s.notices.map((n) => n.title)).toEqual(["ROM Not Copied"]);
  expect(s.loaded).toEqual([]);
});
