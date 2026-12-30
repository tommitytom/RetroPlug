// A load-time role that seeds a fresh LSDj cart's SRAM. When the store builds an LSDj system with no
// save to load, the lsdj-sync role's onConstruct hands the core a valid empty sav, so LSDj skips its
// 12–15 s cartridge self-test and boots straight to the song screen. The DECISION is proven here
// (the mock records the seeded sramBytes the boot was handed); byte-level codec correctness is proven
// against the native backend (test-native/app-lsdj-seed).
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { SystemsStore } from "../../src/systemsStore";
import { RoleRegistry } from "@retroplug/core/systemRoles";
import { registerCoreRoles } from "../_coreRoles";
import { registerFeatureRoles } from "../_featureRoles";
import { registerLsdjAssetsRole } from "@retroplug/lsdj/lsdjAssetsRole";
import { registerRomProviders } from "../../src/romProviders";
import { gbRom, lsdjRom } from "./fixtures";

function newStore() {
  const be = new MockBackend("/cfg");
  const reg = new RoleRegistry();
  registerCoreRoles(reg); // sameboy system role
  registerFeatureRoles(reg); // lsdj-sync (with the seed hook) + mgb
  registerLsdjAssetsRole(reg);
  registerRomProviders(reg); // LSDj/mGB identity → feature roles
  return { be, store: new SystemsStore(be, () => {}, reg) };
}

test("a fresh LSDj cart with no sav is seeded an empty sav at construct", () => {
  const { be, store } = newStore();
  be.seed("/roms/song.gb", lsdjRom());
  const id = store.addSystem("/roms/song.gb");
  expect(id).toBeTruthy();
  // The lsdj-sync role attached (LSDj identity), and its hook seeded sramBytes before the build.
  expect(store.view()[0].roles.map((r) => r.kind).includes("lsdj-sync")).toBeTruthy();
  const spec = be.lastBoot()!;
  // The boot was handed an empty battery, not left to cold-boot one: a 128 KiB image stamped with LSDj's 'jk' magic.
  expect(spec.sramBytes != null && spec.sramBytes.byteLength === 0x20000).toBeTruthy();
  expect(spec.sramBytes![0x813e] === 0x6a && spec.sramBytes![0x813f] === 0x6b).toBeTruthy();
});

test("an LSDj cart with an existing .sav on disk is NOT re-seeded (never clobber a save)", () => {
  const { be, store } = newStore();
  be.seed("/roms/song.gb", lsdjRom());
  be.seed("/roms/song.sav", "real battery"); // native will load this, so the hook must stand down
  const id = store.addSystem("/roms/song.gb");
  expect(id).toBeTruthy();
  const spec = be.lastBoot()!;
  // Nothing was seeded over the battery on disk: the hook stood down, so the boot has no sram blob of its own.
  expect(spec.sramBytes).toBe(undefined);
});

test("a non-LSDj GB cart is never seeded (no lsdj-sync role → no hook)", () => {
  const { be, store } = newStore();
  be.seed("/roms/zelda.gb", gbRom()); // valid GB, no LSDJ title
  const id = store.addSystem("/roms/zelda.gb");
  expect(id).toBeTruthy();
  expect(store.view()[0].roles.map((r) => r.kind).includes("lsdj-sync")).toBeFalsy();
  const spec = be.lastBoot()!;
  expect(spec.sramBytes).toBe(undefined);
});

test("embedded mGB is never seeded (its role has no load-time hook)", () => {
  const { be, store } = newStore();
  const id = store.loadEmbedded("mgb");
  expect(id).toBeTruthy();
  const spec = be.lastBoot()!;
  expect(spec.sramBytes).toBe(undefined);
});

test("duplicating an LSDj system seeds the clone from the savestate only (no battery re-seed)", () => {
  const { be, store } = newStore();
  be.seed("/roms/song.gb", lsdjRom());
  const id = store.addSystem("/roms/song.gb")!;
  const dup = store.duplicateSystem(id);
  expect(dup).toBeTruthy();
  const spec = be.lastBoot()!;
  // A seeded battery would cold-reseed the clone and drop the restored state.
  expect(spec.state != null).toBeTruthy();
  expect(spec.sramBytes).toBe(undefined);
});
