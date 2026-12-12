// M3 native proofs for the risa ROM-asset override path.
//
// The NES core loading TS-supplied effective ROM bytes (spec.romBytes) over a nonexistent romPath runs in the Mesen
// repo (packages/mesen/test/cli/rom-bytes).
// End-to-end: patch a theme + a font into the released 2.2.1 PAL ROM in memory via RisaRom, construct from those
// bytes, and confirm the patched image boots (and the on-disk .nes is never touched). Skips, counted, when the
// resources tree (`-- --resources <dir>`) holds no released ROM.
// Moved from packages/retroplug/test-native/risa-rom.test.ts (part 6d-1).
import { test, expect, bootSession, DirectGraph } from "retroplug-cli";
import { app, releasedRom, stage } from "./rig.js";

const s = bootSession();
const { RisaRom } = await app();

// Structure for this file's directly built systems.
const graph = new DirectGraph(s.backend, s.project.graph);

test("a theme + font patched into the ROM in memory boots (the on-disk .nes is untouched)", () => {
  const base = releasedRom(s, "2.2.1");
  const romPath = stage(s, "rom-boot.nes", base);

  const rom = RisaRom.fromBytes(base);
  expect(rom.isRisa).toBeTruthy();
  expect(rom.hasThemes).toBeTruthy();

  // Override theme 0's palette + replace font slot 0 with a distinctive CHR bank, in memory.
  const theme = rom.getTheme(0)!;
  const rec = theme.recordBytes.slice();
  rec[0] = (rec[0] + 1) & 0x3f; // nudge the bg role
  rom.setTheme(0, rec, theme.nameBytes);
  const font = rom.getChrFontSlot(0)!.slice();
  font[0] ^= 0xff; // flip a tile byte
  rom.setChrFontSlot(0, font);
  const effective = rom.bytes();

  expect(graph.add({
    romPath, platform: "nes", core: "mesen", embeddedRom: "",
    savPath: null, statePath: null, romBytes: effective,
  }, 12)).toBeTruthy();
  s.audio.renderAudio(600);
  expect(s.backend.getFrame(12) != null).toBeTruthy(); // patched image boots

  // The patch is really in the effective ROM, and the stock ROM on disk is byte-identical.
  expect(RisaRom.fromBytes(effective).getTheme(0)!.recordBytes[0]).toBe(rec[0]);
  expect([...s.backend.readFile(romPath)!]).toEqual([...base]);
  console.log(`[risa-rom] patched-in-memory theme+font ROM boots; on-disk .nes unchanged`);
  graph.remove(12);
});
