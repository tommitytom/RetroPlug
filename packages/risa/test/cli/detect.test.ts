// risa ROM detection (M2 UI plumbing): the iNES-header fingerprint + the provider that attaches the
// `risa` marker role. Pure-TS (no core) for the detector and the provider itself; the roles the rest of the app adds
// (the N8 MIDI role beside them) and the roles a booted system holds are read off a real session.
// Moved from packages/retroplug/test/risa/detect.test.ts (part 6d-1).
import { test, expect, bootSession } from "retroplug-cli";
import { app, stage } from "./rig.js";
import { plainNes, risaRomBoot } from "./fixtures.js";

const s = bootSession();
const { isRisaRomHeader, isRisaSyncRom, risaMarkerVersion, RISA_ROM_PROVIDER } = await app();

/** The kinds of the roles the provider attaches for a header (the provider alone: no core's own role, no other
 *  provider's). */
const kinds = (platform: string, header: Uint8Array): string[] =>
  RISA_ROM_PROVIDER({ platform, core: "mesen", header, embeddedRom: "" }).map((r: { kind: string }) => r.kind);

/** The kinds of the roles of a system booted from `bytes`, in the order `view()` lists them, the system removed. */
function bootedKinds(name: string, bytes: Uint8Array): string[] {
  const systems = s.project.systems;
  const id = systems.addSystem(stage(s, name, bytes));
  if (id === null || id === undefined) throw new Error(`${name} did not boot`);
  try {
    return systems.view().find((v) => v.id === id)!.roles.map((r) => r.kind);
  } finally {
    systems.removeSystem(id);
  }
}

// The real risa 2.2.1 iNES 2.0 header (bytes 0..15): NES2.0, mapper 5, battery, 512KB PRG, 32KB CHR,
// 64KB PRG-NVRAM. (Matches the released ROMs' headers.)
const RISA_HEADER = new Uint8Array([
  0x4e, 0x45, 0x53, 0x1a, 0x20, 0x04, 0x53, 0x08, 0x00, 0x00, 0xa0, 0x00, 0x01, 0x00, 0x00, 0x00,
]);
// NROM game (mapper 0, iNES 1.0, no battery).
const NROM_HEADER = new Uint8Array([
  0x4e, 0x45, 0x53, 0x1a, 0x02, 0x01, 0x00, 0x00, 0, 0, 0, 0, 0, 0, 0, 0,
]);
// An MMC5 (mapper 5) NES 2.0 cart WITH battery but only 8KB PRG-RAM, NOT risa (no 64KB NVRAM).
const MMC5_8K_HEADER = new Uint8Array([
  0x4e, 0x45, 0x53, 0x1a, 0x10, 0x08, 0x52, 0x08, 0x00, 0x00, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00,
]);

test("isRisaRomHeader accepts the risa fingerprint and rejects other NES ROMs", () => {
  expect(isRisaRomHeader(RISA_HEADER)).toBeTruthy();
  expect(isRisaRomHeader(NROM_HEADER)).toBeFalsy(); // mapper 0, not NES2.0, no battery
  expect(isRisaRomHeader(MMC5_8K_HEADER)).toBeFalsy(); // MMC5 + battery but 8KB PRG-RAM, not 64KB NVRAM
  expect(isRisaRomHeader(new Uint8Array(4))).toBeFalsy(); // too short
});

test("the risa ROM provider attaches the `risa` marker role to a risa ROM only", () => {
  const risaRoles = kinds("nes", RISA_HEADER);
  expect(risaRoles.includes("risa")).toBeTruthy();
  // The always-on NES MIDI role is another provider's: read off a booted system, which holds every provider's.
  expect(bootedKinds("risa.nes", risaRomBoot()).includes("nes-n8-midi")).toBeTruthy(); // still gets the NES MIDI role

  const nromRoles = kinds("nes", NROM_HEADER);
  expect(nromRoles.includes("risa")).toBeFalsy(); // a plain NES ROM is not risa
  const plainRoles = bootedKinds("plain.nes", plainNes());
  expect(plainRoles.includes("risa")).toBeFalsy();
  expect(plainRoles.includes("nes-n8-midi")).toBeTruthy();
});

// --- host-sync capability marker ("RISAxyz" in the header prefix) -------------------------------------

// A full 0x150 RomContext header prefix: the 16-byte iNES header + the ASCII "RISAxyz" version tag at `at`
// (16 in the real ROMs, right after the header).
function withSyncMarker(base: Uint8Array, version = "2.3.0", at = 16): Uint8Array {
  const marker = "RISA" + version.split(".").join("");
  const h = new Uint8Array(0x150);
  h.set(base.subarray(0, Math.min(base.length, 0x150)), 0);
  for (let i = 0; i < marker.length; i++) h[at + i] = marker.charCodeAt(i);
  return h;
}

test("risaMarkerVersion reads the RISAxyz version; null / false when absent", () => {
  expect(risaMarkerVersion(withSyncMarker(RISA_HEADER, "2.3.0"))).toBe("2.3.0");
  expect(risaMarkerVersion(withSyncMarker(RISA_HEADER, "2.4.1"))).toBe("2.4.1");
  expect(risaMarkerVersion(withSyncMarker(RISA_HEADER, "2.3.0", 100))).toBe("2.3.0"); // found anywhere in the prefix
  expect(risaMarkerVersion(RISA_HEADER)).toBe(null); // a bare 16-byte header carries no marker
  expect(isRisaSyncRom(withSyncMarker(RISA_HEADER))).toBeTruthy();
  expect(isRisaSyncRom(RISA_HEADER)).toBeFalsy();
});

test("risaMarkerVersion needs three digits, so a bare 'RISA' string is not a marker", () => {
  // The literal "RISA V2.2.1" a pre-2.3.0 PRG carries would otherwise read as a marker.
  const noDigits = new Uint8Array(0x150);
  noDigits.set(RISA_HEADER, 0);
  for (let i = 0; i < 6; i++) noDigits[16 + i] = "RISA V".charCodeAt(i);
  expect(risaMarkerVersion(noDigits)).toBe(null);

  // Two digits then a non-digit is likewise rejected (a truncated / unrelated hit).
  const twoDigits = new Uint8Array(0x150);
  twoDigits.set(RISA_HEADER, 0);
  for (let i = 0; i < 7; i++) twoDigits[16 + i] = "RISA23-".charCodeAt(i);
  expect(risaMarkerVersion(twoDigits)).toBe(null);
});

/** `risaRomBoot()` with the 2.3.0 host-sync marker in its header prefix, where the released ROMs carry it. */
function syncRomBoot(): Uint8Array {
  const rom = risaRomBoot();
  for (let i = 0; i < 7; i++) rom[16 + i] = "RISA230".charCodeAt(i);
  return rom;
}

test("the provider attaches risa-sync only to a marker-bearing risa ROM", () => {
  const syncRoles = kinds("nes", withSyncMarker(RISA_HEADER));
  expect(syncRoles.includes("risa")).toBeTruthy();
  expect(syncRoles.includes("risa-sync")).toBeTruthy();
  // Sync + host-note passthrough coexist on the FIFO: the N8 MIDI role is still on a booted sync system.
  expect(bootedKinds("sync.nes", syncRomBoot()).includes("nes-n8-midi")).toBeTruthy();

  const plainRoles = kinds("nes", RISA_HEADER);
  expect(plainRoles.includes("risa")).toBeTruthy(); // still a risa ROM
  expect(plainRoles.includes("risa-sync")).toBeFalsy(); // but not sync-capable → no risa-sync

  // The marker on a NON-risa (NROM) header must NOT attach risa-sync: the provider gates on the risa
  // fingerprint first.
  const nromSync = kinds("nes", withSyncMarker(NROM_HEADER));
  expect(nromSync.includes("risa-sync")).toBeFalsy();
});

test("the provider's roles reach a booted system", () => {
  const plain = bootedKinds("r.nes", risaRomBoot());
  expect(plain.includes("risa")).toBe(true);
  expect(plain.includes("risa-assets")).toBe(true);
  expect(plain.includes("risa-sync")).toBe(false);

  const sync = bootedKinds("s.nes", syncRomBoot());
  expect(sync.includes("risa")).toBe(true);
  expect(sync.includes("risa-assets")).toBe(true);
  expect(sync.includes("risa-sync")).toBe(true);
});
