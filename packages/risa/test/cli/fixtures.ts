// The synthetic risa images RetroPlug's tests built, RetroPlug's own bytes, moved with the cart's tests: a header and a
// marker, a full-size image with a theme table, a kit and a CHR region, and the idle loop a booted image runs.

/** A minimal ROM carrying the real risa 2.2.1 iNES 2.0 header fingerprint (NES 2.0, mapper 5 / MMC5,
 *  battery, 512 KB PRG, 32 KB CHR, 64 KB PRG-NVRAM) so the risa ROM provider attaches the `risa` role.
 *  Detection reads only the header; the body is padding (the mock ignores it). */
export function risaRom(): Uint8Array {
  const b = new Uint8Array(0x200); // >= ROLE_HEADER_LEN so the provider sees a full header prefix
  b.set([0x4e, 0x45, 0x53, 0x1a, 0x20, 0x04, 0x53, 0x08, 0x00, 0x00, 0xa0], 0);
  setRisaVersionMarker(b, "2.2.1"); // a supported version, so the tracker submenu is live (not greyed out)
  return b;
}

/** Write the ASCII "RISA V<version>" marker identifyRisaVersion() scans for, at a fixed PRG offset (0x20,
 *  clear of the iNES header). Lets a synthetic fixture pose as a specific risa app version. */
export function setRisaVersionMarker(rom: Uint8Array, version: string): void {
  const s = `RISA V${version}`;
  for (let i = 0; i < s.length; i++) rom[0x20 + i] = s.charCodeAt(i);
}

/** A full-size synthetic risa ROM (16 + 512 KB PRG + 32 KB CHR = 0x88010) carrying a THEME_META_MAGIC
 *  theme table (16 distinct themes) in the fixed bank + a distinct CHR region per font slot. Enough for
 *  RisaRom.isRisa + theme/font read/patch (the on-ROM asset layer); the PRG body is otherwise zeros. */
export function risaRomFull(): Uint8Array {
  const PRG = 0x80000; // 32 × 16 KB
  const CHR = 0x8000; // 4 × 8 KB
  const rom = new Uint8Array(0x10 + PRG + CHR);
  rom.set([0x4e, 0x45, 0x53, 0x1a, 0x20, 0x04, 0x53, 0x08, 0x00, 0x00, 0xa0], 0);
  setRisaVersionMarker(rom, "2.2.1"); // a supported version → the tracker submenu is live

  // Theme table at the fixed bank (lastPrgBank 63): magic + 16×7 records + 16×4 names.
  const fixedOffset = 0x10 + 63 * 0x2000;
  rom.set([0xa5, 0x5a, 0x54, 0x48, 0x4d, 0x45], fixedOffset);
  const recordBase = fixedOffset + 6;
  const namesOff = recordBase + 16 * 7;
  for (let i = 0; i < 16; i++) {
    for (let r = 0; r < 7; r++) rom[recordBase + i * 7 + r] = (i * 7 + r) & 0x3f; // distinct role indices
    const nm = `TH${i.toString(16).toUpperCase()}`.slice(0, 4);
    for (let c = 0; c < 4; c++) rom[namesOff + i * 4 + c] = c < nm.length ? nm.charCodeAt(c) : 0x20; // space-padded
  }

  // CHR: 4 × 8 KB slots, each filled with a slot-distinct pattern.
  const chrOffset = 0x10 + PRG;
  for (let s = 0; s < 4; s++)
    for (let b = 0; b < 0x2000; b++) rom[chrOffset + s * 0x2000 + b] = (s * 13 + b) & 0xff;

  // Kit region: banks 31..62 (kitOffset 0x3E010). One populated kit in slot 0 ("TEST" with a "KIK" sample),
  // the other 15 index entries marked empty (0xFF). All 32 banks are otherwise zero (unpopulated).
  const kitOffset = 0x10 + 31 * 0x2000;
  rom[kitOffset + 0] = 0xff; // slot-0 DPCM data (1 byte)
  rom.fill(0x20, kitOffset + 0x1ed0, kitOffset + 0x1ed0 + 16 * 3); // sample-names region = spaces
  for (const [i, c] of Array.from("TEST").entries()) rom[kitOffset + 0x1ec0 + i] = c.charCodeAt(0); // kit name
  for (const [i, c] of Array.from("KIK").entries()) rom[kitOffset + 0x1ed0 + i] = c.charCodeAt(0); // sample 0 name
  rom.set([0, 0, 12, 0], kitOffset + 0x1f00); // index[0] = [addr 0, lenReg 0, rate 12, flags 0]
  for (let slot = 1; slot < 16; slot++) rom[kitOffset + 0x1f00 + slot * 4] = 0xff; // empty index entries
  rom[kitOffset + 0x1f40] = 0xa5; // populated magic

  // Kit-metadata mirror, placed at 0x30000, PAST both hint offsets (0x20010, 0x10010) so the locator's
  // bounded scan is exercised (as in real risa 2.2.1). Magic + kit_names[32][16] + kit_sample_names[32][48]
  // + kit_slot_present[32][16]; slot 0 mirrors the populated kit, the present sub-table is all 0/1.
  const metaBase = 0x30000;
  rom.set([0xa5, 0x5a, 0x4b, 0x54, 0x4d, 0x45], metaBase);
  const base = metaBase + 6;
  for (const [i, c] of Array.from("TEST").entries()) rom[base + i] = c.charCodeAt(0); // kit_names[0]
  rom.fill(0x20, base + 512, base + 512 + 48); // kit_sample_names[0] = spaces
  for (const [i, c] of Array.from("KIK").entries()) rom[base + 512 + i] = c.charCodeAt(0);
  rom[base + 512 + 1536] = 1; // kit_slot_present[0][0] = 1 (the rest stay 0)
  return rom;
}

/** `rom` (a full-size image: 16 + 512 KB PRG + 32 KB CHR) with an idle loop its CPU runs from power-on: `JMP $FF00` at
 *  $FF00 and the NMI, reset and IRQ vectors pointing there. MMC5 maps the PRG's last 8 KB bank at $E000 at power-on;
 *  the loop sits at that bank's end, clear of the theme table at its start. Without it the CPU runs from $0000, the
 *  power-on RAM (random unless RETROPLUG_DETERMINISTIC), which could write the battery a case compares. */
export function withBootLoop(rom: Uint8Array): Uint8Array {
  const prg = 0x10; // the PRG's first byte in the file
  const bank = prg + 0x80000 - 0x2000; // the last 8 KB bank: CPU $E000
  rom.set([0x4c, 0x00, 0xff], bank + 0x1f00); // $FF00: JMP $FF00
  rom.set([0x00, 0xff, 0x00, 0xff, 0x00, 0xff], bank + 0x1ffa); // NMI, reset, IRQ -> $FF00
  return rom;
}

/** `risaRom()`'s header and marker in a full-size image, zero but for them and the idle loop, which Mesen boots. */
export function risaRomBoot(version = "2.2.1"): Uint8Array {
  const rom = new Uint8Array(0x88010);
  rom.set(risaRom().subarray(0, 0x20), 0);
  setRisaVersionMarker(rom, version);
  return withBootLoop(rom);
}

/** A plain NROM image Mesen boots (a JMP to itself): no risa header, so the provider attaches nothing of risa's. */
export function plainNes(): Uint8Array {
  const rom = new Uint8Array(0x10 + 0x4000);
  rom.set([0x4e, 0x45, 0x53, 0x1a, 0x01, 0x00, 0x12, 0x00], 0);
  rom.set([0x4c, 0x00, 0xc0], 0x10);
  rom.set([0x00, 0xc0], 0x10 + 0x3ffc);
  return rom;
}
