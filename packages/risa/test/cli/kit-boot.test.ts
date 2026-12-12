// The risa NES-DPCM (DMC) kit compile on a REAL risa ROM: a compiled kit bank is spliced into the released 2.2.1 PAL
// image via setKit (bank + mirror) and the patched ROM boots; and the risa-assets kit override links a pre-built .rkit
// at construct and boots. The compile and its round trip on synthetic images are kit-format.test.ts's and
// assets-role.test.ts's. Skips, counted, when the resources tree (`-- --resources <dir>`) holds no released ROM.
// Moved from packages/retroplug/test-native/risa-kit.test.ts (part 6d-1), where the ROM was the snapshot's local build.
import { test, expect, bootSession, DirectGraph, encodeWav, keepAlive } from "retroplug-cli";
import { app, releasedRom, stage } from "./rig.js";

keepAlive(); // the compile's offline jobs settle outside the harness's own pumps
const s = bootSession();
const { RisaRom, applyOverridesToRom } = await app();

// Structure for this file's directly built systems.
const graph = new DirectGraph(s.backend, s.project.graph);

type KitSpec = { name: string; samples: { path: string; name: string; rate: number; effects: unknown[] }[] };

/** A decaying 220 Hz sine as a 16-bit mono WAV, staged as `name` in this file's config folder; its path. */
function writeTestWav(name: string, frames = 8000): string {
  const pcm = new Float32Array(frames);
  for (let i = 0; i < frames; i++) pcm[i] = Math.sin((i / 44100) * 2 * Math.PI * 220) * Math.exp(-i / 3000);
  return stage(s, name, encodeWav(pcm, 44100, 1));
}

/** The kit bank `spec` compiles to, through the driver's registered format. */
async function compile(spec: KitSpec): Promise<Uint8Array> {
  return (await (s.audio as any).compileKitFormat("risa", spec)).bytes;
}

test("a compiled DMC kit splices into a real risa ROM (bank + mirror) and the ROM boots", async () => {
  const base = releasedRom(s, "2.2.1");
  const romPath = stage(s, "kit-boot.nes", base);
  const wav = writeTestWav("kit-boot.wav");

  const spec = { name: "DRUMS", samples: [{ path: wav, name: "KIK", rate: 12, effects: [] }] };
  const bank = await compile(spec);
  const rom = RisaRom.fromBytes(base);
  expect(rom.isRisa).toBe(true);
  expect(rom.hasKitMeta).toBe(true); // the mirror is located (needed for the dual-write)

  rom.setKit(0, bank);
  expect(rom.isKitPopulated(0)).toBe(true);
  expect([...rom.getKitBank(0)!]).toEqual([...bank]);
  expect(rom.kits().some((k: { slot: number; name: string }) => k.slot === 0 && k.name === "DRUMS")).toBe(true);

  // The patched image boots (also exercises the Mesen romBytes path), on-disk ROM untouched.
  expect(graph.add({
    romPath, platform: "nes", core: "mesen", embeddedRom: "",
    savPath: null, statePath: null, romBytes: rom.bytes(),
  }, 21)).toBeTruthy();
  s.audio.renderAudio(600);
  expect(s.backend.getFrame(21) != null).toBe(true);
  expect([...s.backend.readFile(romPath)!]).toEqual([...base]);
  console.log(`[risa-kit] compiled kit spliced into risa ROM; patched image boots; on-disk .nes unchanged`);
  graph.remove(21);
});

test("the risa-assets kit override links a pre-built .rkit at construct (offline compile) and boots", async () => {
  const base = releasedRom(s, "2.2.1");
  const romPath = stage(s, "kit-link.nes", base);
  const wav = writeTestWav("kit-link.wav");

  // Compile a bank and persist it as a .rkit - exactly what the Kits menu's "Export..." writes and "Replace..."
  // later links.
  const spec = { name: "DRUMS", samples: [{ path: wav, name: "KIK", rate: 12, effects: [] }] };
  const bank = await compile(spec);
  const kit = stage(s, "kit-link.rkit", bank);

  // The risa-assets role folds the LINKED bank into the base ROM in memory (the onConstruct path: read the
  // .rkit by path through the files host, setKit, romBytes), leaving the base .nes on disk untouched.
  const host = { files: { readFile: (path: string) => s.backend.readFile(path) }, png: {} };
  const overrides = [{ type: "kit", slot: 0, name: "DRUMS", path: kit }];
  const patched = applyOverridesToRom(base, overrides, host);
  expect(patched !== base).toBe(true);
  const rom = RisaRom.fromBytes(patched);
  expect([...rom.getKitBank(0)!]).toEqual([...bank]); // bank linked from disk, byte-for-byte
  expect(rom.kits().some((k: { slot: number; name: string }) => k.slot === 0 && k.name === "DRUMS")).toBe(true);

  // Mesen boots from the patched bytes (the romBytes channel); on-disk .nes + .rkit unchanged.
  expect(graph.add({
    romPath, platform: "nes", core: "mesen", embeddedRom: "",
    savPath: null, statePath: null, romBytes: patched,
  }, 22)).toBeTruthy();
  s.audio.renderAudio(600);
  expect(s.backend.getFrame(22) != null).toBe(true);
  expect([...s.backend.readFile(romPath)!]).toEqual([...base]);
  expect([...s.backend.readFile(kit)!]).toEqual([...bank]);
  console.log(`[risa-kit] .rkit linked by path at construct; patched image boots; on-disk .nes + .rkit unchanged`);
  graph.remove(22);
});
