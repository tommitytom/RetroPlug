// SystemsStore.addSystem — the "add instance" path: classify the ROM (TS-side),
// disambiguate a sav suffix against the LIVE list, append, auto-focus an empty
// project, and hand native a concrete resolved savPath. An unknown/absent ROM is
// rejected before any native construct.
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { SystemsStore } from "../../src/systemsStore";
import { gbRom, garbage } from "./fixtures";
import { resolveSavPath } from "../../src/savPaths";

function newStore() {
  const be = new MockBackend("/cfg");
  let changes = 0;
  const store = new SystemsStore(be, () => changes++);
  return { be, store, changes: () => changes };
}

test("add: classifies, appends, and auto-focuses the first system", () => {
  const { be, store, changes } = newStore();
  be.seed("/roms/a.gb", gbRom());
  const id = store.addSystem("/roms/a.gb");
  expect(id).toBeTruthy();
  const v = store.view();
  expect(v.length).toBe(1);
  expect(v[0].platform).toBe("gb");
  expect(v[0].romPath).toBe("/roms/a.gb");
  expect(v[0].focused).toBeTruthy(); // first system into an empty project
  expect(v[0].missing).toBeFalsy(); // the ROM is on the fake disk
  expect(store.focused()).toBe(id);
  expect(store.isDirty()).toBeTruthy();
  expect(changes()).toBe(1);
});

test("add: targets the suffix-0 sibling and seeds nothing from a .sav that is not there", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  store.addSystem("/roms/a.gb");
  const spec = be.lastBoot()!;
  expect(spec.romPath).toBe("/roms/a.gb");
  expect(spec.embeddedRom).toBe("");
  const e = store.view()[0];
  expect(resolveSavPath(e.romPath, e.savSuffix, e.savPath)).toBe("/roms/a.sav"); // /roms/a.sav
  expect(spec.sram).toBe(undefined); // nothing on disk: a fresh cartridge, not a failed boot
  expect(spec.statePath).toBe(null);
});

test("add: disambiguates the sav suffix against the live list (0, then 2, then 3)", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  store.addSystem("/roms/a.gb"); // suffix 0
  store.addSystem("/roms/a.gb"); // 0 owned -> 2
  store.addSystem("/roms/a.gb"); // 0,2 owned -> 3
  expect(store.view().map((v) => v.savSuffix)).toEqual([0, 2, 3]);
  // The concrete savPath each system resolves to, which is what its battery writes to
  expect(store.view().map((v) => resolveSavPath(v.romPath, v.savSuffix, v.savPath))).toEqual([
    "/roms/a.sav",
    "/roms/a-2.sav",
    "/roms/a-3.sav",
  ]);
});

test("add: grows past a suffix whose <rom>-N.sav already exists on disk", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  be.seed("/roms/a-2.sav", "orphan battery"); // a since-removed instance's file
  store.addSystem("/roms/a.gb"); // suffix 0
  store.addSystem("/roms/a.gb"); // 0 owned, 2 on disk -> 3
  expect(store.view().map((v) => v.savSuffix)).toEqual([0, 3]);
});

test("add: an unknown or absent ROM is a no-op (rejected before construct)", () => {
  const { be, store, changes } = newStore();
  be.seed("/roms/notarom.gb", garbage()); // present but classifies unknown
  expect(store.addSystem("/roms/notarom.gb")).toBe(null);
  expect(store.addSystem("/roms/missing.gb")).toBe(null); // not on disk at all
  expect(store.view().length).toBe(0);
  expect(changes()).toBe(0);
  expect(be.putResourceCalls.length).toBe(0); // never reached native: no byte crossed
  expect(be.graphRequests.length).toBe(0);
});

test("focusNext: cycles focus forward/back through the instances in grid order, wrapping", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  const a = store.addSystem("/roms/a.gb") as number; // focused (first)
  const b = store.addSystem("/roms/a.gb") as number;
  const c = store.addSystem("/roms/a.gb") as number; // order: [a, b, c], focus still a

  expect(store.focused()).toBe(a);
  expect(store.focusNext(1)).toBeTruthy(); // a → b
  expect(store.focused()).toBe(b);
  expect(store.focusNext(1)).toBeTruthy(); // b → c
  expect(store.focusNext(1)).toBeTruthy(); // c → a (wrap)
  expect(store.focused()).toBe(a);
  expect(store.focusNext(-1)).toBeTruthy(); // a → c (wrap back)
  expect(store.focused()).toBe(c);
});

test("focusNext: a no-op with fewer than two instances", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  expect(store.focusNext(1)).toBeFalsy(); // empty
  store.addSystem("/roms/a.gb");
  expect(store.focusNext(1)).toBeFalsy(); // single instance — nowhere to go
});

test("unopenedRom: a file with bytes no detector reads is remembered until a build succeeds", () => {
  const { be, store } = newStore();
  be.seed("/roms/x.zzz", new Uint8Array(16));
  expect(store.addSystem("/roms/x.zzz")).toBe(null);
  expect(store.unopenedRom()).toBe("/roms/x.zzz");
  be.seed("/roms/a.gb", gbRom());
  expect(store.addSystem("/roms/a.gb")).toBeTruthy();
  expect(store.unopenedRom()).toBe(undefined);
});

test("unopenedRom: a missing file clears what an unknown one set", () => {
  const { be, store } = newStore();
  be.seed("/roms/x.zzz", new Uint8Array(16));
  store.addSystem("/roms/x.zzz");
  expect(store.unopenedRom()).toBe("/roms/x.zzz");
  expect(store.addSystem("/roms/none.zzz")).toBe(null);
  expect(store.unopenedRom()).toBe(undefined);
});

test("unopenedRom: a successful embedded build clears it", () => {
  const { be, store } = newStore();
  be.seed("/roms/x.zzz", new Uint8Array(16));
  store.addSystem("/roms/x.zzz");
  expect(store.unopenedRom()).toBe("/roms/x.zzz");
  store.loadEmbedded("mgb");
  expect(store.unopenedRom()).toBe(undefined);
});
