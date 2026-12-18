// The per-system `battery` flag: derived (not serialized) from the ROM header at construct, and surfaced
// on the SystemView so the UI can gate the "Save SRAM" affordances (a battery-less cart would only ever
// write a stray empty .sav). romHasBattery is the pure reader; the store wires it through detectBattery.
import { test, expect } from "@retroplug/testing";
import { romHasBattery } from "../../src/platform";
import { MockBackend } from "../../testing/mockBackend";
import { SystemsStore } from "../../src/systemsStore";
import { RoleRegistry } from "@retroplug/core/systemRoles";
import { registerCoreRoles } from "../_coreRoles";
import "../_trackfix";
import { gbRom, gbRomBattery, toneRom, toneRomBattery } from "./fixtures";

// A raw GB header prefix carrying a given cartridge-type byte at $147.
function gbHeader(cartType: number): Uint8Array {
  const b = new Uint8Array(0x150);
  b[0x147] = cartType;
  return b;
}
// A raw fixture header carrying a given flags byte (byte 6).
function toneHeader(flags: number): Uint8Array {
  const b = new Uint8Array(0x10);
  b[6] = flags;
  return b;
}

function reg(): RoleRegistry {
  const r = new RoleRegistry();
  registerCoreRoles(r);
  return r;
}

test("romHasBattery: the fixture console reads header byte 6 bit 0", () => {
  expect(romHasBattery(toneRom(), "fixture")).toBe(false); // flags = 0
  expect(romHasBattery(toneRomBattery(), "fixture")).toBe(true); // flags bit 0
  expect(romHasBattery(toneHeader(0x01), "fixture")).toBe(true); // just the battery bit
  expect(romHasBattery(toneHeader(0x02), "fixture")).toBe(false); // another bit, no battery
});

test("romHasBattery: GB reads the cartridge type at $147", () => {
  expect(romHasBattery(gbRom(), "gb")).toBe(false); // 0x00 ROM-only
  expect(romHasBattery(gbRomBattery(), "gb")).toBe(true); // 0x03 MBC1+RAM+BATTERY
  expect(romHasBattery(gbHeader(0x01), "gb")).toBe(false); // MBC1, no battery
  expect(romHasBattery(gbHeader(0x1b), "gb")).toBe(true); // MBC5+RAM+BATTERY (typical LSDj)
});

test(
  "romHasBattery: a platform with no battery rule defaults on, and a short header never wrongly greys a save",
  () => {
    // A platform no rule covers (a console that declares none, or one no console registers) cannot say a cart has no
    // save, so a battery cart's save rows are never greyed: default on, even with no header read at all.
    expect(romHasBattery(new Uint8Array(0x8000), "norule")).toBe(true);
    expect(romHasBattery(new Uint8Array(0), "norule")).toBe(true);
    expect(romHasBattery(new Uint8Array(4), "fixture")).toBe(false); // too short for byte 6
    expect(romHasBattery(new Uint8Array(4), "gb")).toBe(false); // too short for $147
  },
);

test("SystemView.battery is derived from the ROM header at construct", () => {
  const be = new MockBackend("/cfg");
  be.seed("/roms/plain.rpfix", toneRom());
  be.seed("/roms/batt.rpfix", toneRomBattery());
  be.seed("/roms/plain.gb", gbRom());
  be.seed("/roms/batt.gb", gbRomBattery());
  const s = new SystemsStore(be, () => {}, reg());
  const byId = (id: number) => s.view().find((v) => v.id === id)!;

  const plainTone = s.addSystem("/roms/plain.rpfix") as number;
  const battTone = s.addSystem("/roms/batt.rpfix") as number;
  const plainGb = s.addSystem("/roms/plain.gb") as number;
  const battGb = s.addSystem("/roms/batt.gb") as number;

  expect(byId(plainTone).battery).toBe(false);
  expect(byId(battTone).battery).toBe(true);
  expect(byId(plainGb).battery).toBe(false);
  expect(byId(battGb).battery).toBe(true);
});
