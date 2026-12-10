// The carts' half of a project that gains a role on load (systems/store-role-union.test.ts holds the shell's, on LSDj
// and trackfix): smsggdj's sync role gained by a project saved before it existed, and a stored sms-sync config its
// schema refuses outright falling back to what this ROM's provider suggests (the wire format of each machine). Their
// subjects are the cart's own roles, so they stay with it. BlipToaster's chip cases are its pack's
// (BlipToaster's repo: retroplug/test/cli/roles.test.ts).
import "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { SystemsStore } from "../../src/systemsStore";
import { RoleRegistry } from "@retroplug/core/systemRoles";
import { SMS_SYNC_ROLE } from "@retroplug/smsggdj/app";
import { registerCoreRoles } from "../_coreRoles";
import { registerFeatureRoles } from "../_featureRoles";
import { registerLsdjAssetsRole } from "@retroplug/lsdj/lsdjAssetsRole";
import { registerRomProviders } from "../../src/romProviders";
import { warned } from "../_warnings";
import { smsggdjRom } from "./cartFixtures";

function newStore() {
  const be = new MockBackend("/cfg");
  const reg = new RoleRegistry();
  registerCoreRoles(reg);
  registerFeatureRoles(reg);
  reg.registerRole(SMS_SYNC_ROLE);
  registerLsdjAssetsRole(reg); // as buildAppRegistry does - lsdj-assets lives in its own module
  registerRomProviders(reg);
  return { be, store: new SystemsStore(be, undefined, reg) };
}

test("the smsggdj case that prompted this: a mesen-only project gains sms-sync", () => {
  const { be, store } = newStore();
  // A .sms carrying the SMSGGDJ build marker at $3640, as classifyRom + the provider see it.
  const rom = new Uint8Array(0x8200);
  rom.set([0x54, 0x4d, 0x52, 0x20, 0x53, 0x45, 0x47, 0x41], 0x7ff0); // "TMR SEGA"
  rom[0x7ff0 + 0xf] = 0x40; // region nibble 4 -> SMS
  for (let i = 0; i < "SMSGGDJ".length; i++) rom[0x3640 + i] = "SMSGGDJ".charCodeAt(i);
  be.seed("/roms/smsggdj.sms", rom);

  const id = store.adopt({ romPath: "/roms/smsggdj.sms", core: "mesen", roles: [
    { kind: "mesen", config: { enableFm: true } },
  ] });
  expect(id != null).toBeTruthy();
  const roles = store.view().find((v) => v.id === id)!.roles;
  const sync = roles.find((r) => r.kind === "sms-sync");
  expect(sync != null).toBeTruthy();
  expect(sync!.config.machine).toBe("sms"); // tagged with the wire format, as a fresh add would be
});

test("a stored config its schema refuses outright falls back to the role's defaults, logged once", () => {
  // sms-sync's machine has no per-field fallback, so a value it does not know refuses the whole config. Without the
  // SMSGGDJ marker no provider suggests sms-sync for this cart, so the fallback is the schema's defaults.
  const { be, store } = newStore();
  const plain = smsggdjRom();
  plain.fill(0, 0x3640, 0x3640 + "SMSGGDJ".length);
  be.seed("/roms/plain.sms", plain);
  const { result: id, warnings } = warned(() => store.adopt({ romPath: "/roms/plain.sms", core: "mesen", roles: [
    { kind: "mesen", config: {} },
    { kind: "sms-sync", config: { machine: "md" } },
  ] }));
  const sync = store.view().find((v) => v.id === id)!.roles.find((r) => r.kind === "sms-sync")!;
  expect(sync.config).toEqual({ machine: "sms" });
  expect(warnings.length).toBe(1);
});

test("a refused config falls back to what this ROM's provider suggests, before the schema's defaults", () => {
  // A Game Gear smsggdj cart's provider tags its sms-sync "gg" (it reads the EXT port, not Player 2's lines), where the
  // schema's own default is "sms": falling back to that would clock the wrong pins.
  const { be, store } = newStore();
  const gg = smsggdjRom();
  gg[0x7ff0 + 0xf] = 0x60; // region nibble 6 -> Game Gear
  be.seed("/roms/smsggdj.gg", gg);
  const { result: id, warnings } = warned(() => store.adopt({ romPath: "/roms/smsggdj.gg", core: "mesen", roles: [
    { kind: "mesen", config: {} },
    { kind: "sms-sync", config: { machine: "md" } },
  ] }));
  const sync = store.view().find((v) => v.id === id)!.roles.find((r) => r.kind === "sms-sync")!;
  expect(sync.config).toEqual({ machine: "gg" });
  expect(warnings.length).toBe(1);
});
