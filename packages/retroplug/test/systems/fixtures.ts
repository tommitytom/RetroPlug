// Minimal valid ROM byte buffers for systems-store tests. The mock classifies via
// detectPlatform, so a fixture only needs the right magic at the right offset.
// (Not a *.test.ts, so the runner ignores it; imported by the store tests.)

const GB_LOGO = [
  0xce, 0xed, 0x66, 0x66, 0xcc, 0x0d, 0x00, 0x0b, 0x03, 0x73, 0x00, 0x83, 0x00, 0x0c, 0x00, 0x0d,
  0x00, 0x08, 0x11, 0x1f, 0x88, 0x89, 0x00, 0x0e, 0xdc, 0xcc, 0x6e, 0xe6, 0xdd, 0xdd, 0xd9, 0x99,
  0xbb, 0xbb, 0x67, 0x63, 0x6e, 0x0e, 0xec, 0xcc, 0xdd, 0xdc, 0x99, 0x9f, 0xbb, 0xb9, 0x33, 0x3e,
];

/** A buffer that classifies as a Game Boy ROM (Nintendo logo at 0x104). */
export function gbRom(): Uint8Array {
  const b = new Uint8Array(0x8000);
  b.set(GB_LOGO, 0x104);
  return b;
}

/** A GB ROM whose header declares MBC1+RAM+BATTERY (0x147) + 8KB SRAM (0x149), so a REAL
 *  SameBoy core allocates battery RAM and saveSramBytes() is non-empty. (The mock ignores
 *  the cartridge header, so this only matters for the native-host integration tests.) */
export function gbRomBattery(): Uint8Array {
  const b = gbRom();
  b[0x147] = 0x03; // MBC1 + RAM + BATTERY
  b[0x149] = 0x02; // 8 KB SRAM
  return b;
}

/** A GB battery ROM whose cartridge title (0x134) reads "LSDJ", so the ROM providers attach the
 *  lsdj-sync role — and thus its load-time sav-seed hook. The mock ignores the cartridge header, so
 *  the title at 0x134 is what the provider keys on. */
export function lsdjRom(title = "LSDJ"): Uint8Array {
  const b = gbRomBattery();
  for (let i = 0; i < title.length && i < 0x10; i++) b[0x134 + i] = title.charCodeAt(i);
  return b;
}

/** A present-but-not-a-ROM buffer (classifies "unknown"). */
export function garbage(): Uint8Array {
  return new Uint8Array(0x8000); // all zero
}

/** A fixture-console ROM (packages/native/test/packs/console-fixture, README "The ROM"): "RPFX" 0x1A, version 1, the
 *  flags byte (bit 0 battery), 0, and an 8-byte ASCII title padded with spaces. Classifies as `fixture` once the
 *  fixture console is committed (test/_trackfix.ts). */
function fixtureRom(title: string, flags: number): Uint8Array {
  const b = new Uint8Array(16);
  b.set([0x52, 0x50, 0x46, 0x58, 0x1a, 0x01, flags, 0x00], 0);
  for (let i = 0; i < 8; i++) b[8 + i] = i < title.length ? title.charCodeAt(i) : 0x20;
  return b;
}

/** A plain fixture-console ROM: no battery, no tracker flag. */
export function toneRom(title = "TONE"): Uint8Array {
  return fixtureRom(title, 0x00);
}

/** A fixture-console ROM with the battery flag. */
export function toneRomBattery(): Uint8Array {
  return fixtureRom("TONEBATT", 0x01);
}

/** The "sameboy" system role's config as the schema fills it, with `overrides` applied on top.
 *
 *  Tests that assert a whole role config go through here rather than spelling the object out, so an
 *  ADDITIVE schema change (a new knob with a default) doesn't have to be pasted into every assertion.
 *  A non-additive change should still break them — that's the point of pinning the shape at all. */
export function sameboyRoleConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    model: "cgbC",
    highpass: "accurate",
    linkGroupId: 0,
    fastBoot: true,
    idleSkip: "auto",
    colorCorrection: "disabled",
    dmgPalette: "grey",
    lightTemperature: 0,
    ...overrides,
  };
}
