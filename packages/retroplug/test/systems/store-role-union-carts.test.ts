// The carts' half of a project that gains a role on load (systems/store-role-union.test.ts holds the shell's, on LSDj
// and trackfix): smsggdj's sync role gained by a project saved before it existed, and a stored sms-sync config its
// schema refuses outright falling back to what this ROM's provider suggests (the wire format of each machine); and
// BlipToaster's chip, a fact about the ROM that a stored config must not outlive. Their subjects are the carts' own
// roles, so they stay with the carts.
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
import { buildAppRegistry } from "../../src/appHost";
import { warned } from "../_warnings";
import { blipToasterRom, smsggdjRom } from "./cartFixtures";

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


// --- derived facts vs stored configuration -------------------------------------------------------
//
// The union rule above ("a stored role is never touched") protects CONFIGURATION. It must not protect
// a field that is a fact about the ROM file, because then a project can outlive the truth. That is the
// case for `bliptoaster.chip`, which says which expansion build the ROM is and decides the entire DAW
// parameter map (src/parameterMap.ts): a project written before the field existed stores no chip, and
// reading it as the 2A03 default silently hides every VRC7 / VRC6 / N163 / MMC5 lane.

/** A BlipToaster ROM fixture with its iNES mapper rewritten (85 = VRC7, 24 = VRC6, 0 = base). */
function blipToasterWithMapper(mapper: number): Uint8Array {
  const rom = blipToasterRom();
  rom[6] = (rom[6] & 0x0f) | ((mapper & 0x0f) << 4);
  rom[7] = (rom[7] & 0x0f) | (mapper & 0xf0);
  return rom;
}

function newAppStore() {
  const be = new MockBackend("/cfg");
  return { be, store: new SystemsStore(be, undefined, buildAppRegistry()) };
}

const chipOf = (store: SystemsStore, id: number): string | undefined =>
  (store.view().find((v) => v.id === id)?.roles.find((r) => r.kind === "bliptoaster")?.config as
    | { chip?: string }
    | undefined)?.chip;

test("a project saved before `chip` existed re-derives it from the ROM", () => {
  const { be, store } = newAppStore();
  be.seed("/roms/bt.nes", blipToasterWithMapper(85));
  // Exactly what a pre-field project holds: the role, with an empty config.
  const id = store.adopt({ romPath: "/roms/bt.nes", core: "mesen", roles: [
    { kind: "mesen", config: {} },
    { kind: "bliptoaster", config: {} },
  ] });
  expect(id != null).toBeTruthy();
  expect(chipOf(store, id!)).toBe("vrc7");
});

test("a stale `chip` is corrected when the ROM at that path is a different build", () => {
  const { be, store } = newAppStore();
  be.seed("/roms/bt.nes", blipToasterWithMapper(24));
  const id = store.adopt({ romPath: "/roms/bt.nes", core: "mesen", roles: [
    { kind: "mesen", config: {} },
    { kind: "bliptoaster", config: { chip: "vrc7" } }, // the ROM was swapped since this was written
  ] });
  expect(chipOf(store, id!)).toBe("vrc6");
});

// The two mapper-69 builds are the case the mapper alone cannot serve. Both routes to the answer have
// to survive the store's tiered read: a current ROM declares its build in the SIG block (inside the
// short prefix), an older one only in the on-screen label (which costs the deep read).
test("both mapper-69 builds resolve through the store, tagged or not", () => {
  const withSigChip = (mapper: number, tag: string): Uint8Array => {
    const rom = blipToasterWithMapper(mapper);
    for (let i = 0; i < 4; i++) rom[0x10 + 14 + i] = i < tag.length ? tag.charCodeAt(i) : 0;
    return rom;
  };
  const withLabel = (mapper: number, label: string): Uint8Array => {
    const rom = blipToasterWithMapper(mapper);
    for (let i = 0; i < label.length; i++) rom[0x2f00 + i] = label.charCodeAt(i);
    rom[0x2f00 + label.length] = 0;
    return rom;
  };
  const adopt = (rom: Uint8Array): string | undefined => {
    const { be, store } = newAppStore();
    be.seed("/roms/bt.nes", rom);
    const id = store.adopt({ romPath: "/roms/bt.nes", core: "mesen", roles: [
      { kind: "mesen", config: {} },
      { kind: "bliptoaster", config: {} },
    ] });
    return chipOf(store, id!);
  };

  expect(adopt(withSigChip(69, "S5B"))).toBe("s5b");
  expect(adopt(withSigChip(69, "2A03"))).toBe("2a03");
  expect(adopt(withLabel(69, "S5B"))).toBe("s5b"); // pre-tag ROM, found by the deep read
  expect(adopt(withLabel(69, "2A03"))).toBe("2a03");
  expect(adopt(blipToasterWithMapper(69))).toBe("2a03"); // neither: the subset that can't be wrong
});

test("re-deriving the chip leaves the rest of that role's config alone", () => {
  const { be, store } = newAppStore();
  be.seed("/roms/bt.nes", blipToasterWithMapper(85));
  const id = store.adopt({ romPath: "/roms/bt.nes", core: "mesen", roles: [
    { kind: "mesen", config: {} },
    { kind: "bliptoaster", config: { chip: "2a03", keepMe: 7 } },
    { kind: "bliptoaster-assets", config: { overrides: [{ type: "kit", slot: 3 }] } },
  ] });
  const roles = store.view().find((v) => v.id === id)!.roles;
  expect((roles.find((r) => r.kind === "bliptoaster")!.config as { keepMe?: number }).keepMe).toBe(7);
  // ...and a sibling role's stored config is untouched: this is not a general re-derive
  const assets = roles.find((r) => r.kind === "bliptoaster-assets")!.config as { overrides: unknown[] };
  expect(assets.overrides.length).toBe(1);
});
