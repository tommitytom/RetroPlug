// A pack-registered kit format through the driver's compileKitFormat, on the real engine: trackfix, the fixture tracker
// cart, registers tracker's NES DMC bank under its own id (its app part's kitFormats), as a NES cart does. The shell
// names no cart; the runner puts consolefix and trackfix on the path for this file (test-native/_files.mjs). Held here:
// a WAV compiles to an 8 KB bank that decodes back to audio, the slot re-assembly is byte-identical to a whole-kit
// compile, and an id no pack registers is refused. Run with: `pnpm test:native trackfix-kit`.
import { test, expect } from "@retroplug/testing";
import { createRealBackend, offlineRunner } from "../src/realBackend";
import { createAudioDriver } from "../src/audioDriver";
import { encodeWav } from "../cli/wav";
import { bankToModel, isBankPopulated, dpcmDecode, assembleKitBank } from "@retroplug/tracker/nes/kitBank";
import type { NesDmcKitSpec } from "@retroplug/tracker/nes/kitSpec";
import { compileNesDmcKit } from "@retroplug/tracker/nes/dmcKitFormat";

function writeSine(be: ReturnType<typeof createRealBackend>, path: string, freq: number, frames: number): void {
  const pcm = new Float32Array(frames);
  for (let i = 0; i < frames; i++) pcm[i] = Math.sin((i / 44100) * 2 * Math.PI * freq) * Math.exp(-i / 3000);
  if (!be.writeFile(path, encodeWav(pcm, 44100, 1))) throw new Error(`write failed: ${path}`);
}

function peakOf(a: Float32Array): number {
  let p = 0;
  for (const v of a) p = Math.max(p, Math.abs(v));
  return p;
}

test("a pack's registered DMC format compiles a WAV through the driver into an 8 KB bank that decodes back to audio",
  async () => {
    const be = createRealBackend();
    const audio = createAudioDriver();
    const wav = `${be.configDir()}/trackfix-kit-src.wav`;
    writeSine(be, wav, 220, 8000);

    const spec: NesDmcKitSpec = { name: "TEST", samples: [{ path: wav, name: "KIK", rate: 12, effects: [] }] };
    const { bytes: bank, errors } = await audio.compileKitFormat<NesDmcKitSpec>("trackfix", spec);
    expect(bank.length).toBe(0x2000);
    expect(errors[0]).toBe(null); // the bank holds the whole sample
    expect(isBankPopulated(bank)).toBe(true); // 0xA5 magic

    const model = bankToModel(bank);
    expect(model.name).toBe("TEST");
    const slot = model.slots[0]!;
    expect(slot).toBeTruthy();
    expect(slot.name).toBe("KIK");
    expect(slot.rate).toBe(12);
    expect(slot.addr).toBe(0); // first sample packs at offset 0
    // Legal DMC length: 16k+1, capped at 4081.
    expect((slot.dpcm.length - 1) % 16).toBe(0);
    expect(slot.dpcm.length <= 4081).toBe(true);
    expect(slot.dpcm.length > 1).toBe(true);

    // The decaying sine survives the +-2 delta encode, so the decode has real energy (r8brain, not byte-parity).
    expect(peakOf(dpcmDecode(slot.dpcm)) > 0.1).toBe(true);

    // The dispatch reaches the shared module and nothing else.
    const direct = (await compileNesDmcKit(offlineRunner(), spec)).bytes;
    expect([...bank]).toEqual([...direct]);
  });

test("assembleKitBank re-packs separately-compiled DPCM byte-identically to a whole-kit compile", async () => {
  const be = createRealBackend();
  const audio = createAudioDriver();
  const wavA = `${be.configDir()}/trackfix-kit-a.wav`;
  const wavB = `${be.configDir()}/trackfix-kit-b.wav`;
  writeSine(be, wavA, 220, 6000);
  writeSine(be, wavB, 440, 4000);

  // A whole-kit compile of both samples together.
  const both = (await audio.compileKitFormat<NesDmcKitSpec>("trackfix", {
    name: "DRUMS",
    samples: [
      { path: wavA, name: "AAA", rate: 12, effects: [] },
      { path: wavB, name: "BBB", rate: 8, loop: true, effects: [] },
    ],
  })).bytes;
  expect(both.length).toBe(0x2000);

  // Compile each sample ALONE, pull its DPCM, and re-pack with the assembler. The DMC encode keeps no cross-sample
  // state, so re-assembling the two alone-compiled slots must give the whole-kit bank byte for byte. That is the
  // slots' chains being independent of each other; what the bytes are held to is kit-baseline's and kit-edges'
  // record.
  const aSpec = { name: "", samples: [{ path: wavA, name: "AAA", rate: 12, effects: [] }] };
  const bSpec = { name: "", samples: [{ path: wavB, name: "BBB", rate: 8, loop: true, effects: [] }] };
  const a = bankToModel((await audio.compileKitFormat<NesDmcKitSpec>("trackfix", aSpec)).bytes).slots[0]!;
  const b = bankToModel((await audio.compileKitFormat<NesDmcKitSpec>("trackfix", bSpec)).bytes).slots[0]!;
  const reassembled = assembleKitBank("DRUMS", [
    { dpcm: a.dpcm, rate: a.rate, loop: a.loop, name: "AAA" },
    { dpcm: b.dpcm, rate: b.rate, loop: b.loop, name: "BBB" },
  ]);

  expect([...reassembled]).toEqual([...both]); // the slots' chains carry no cross-slot state
});

test("an id no loaded pack registers is refused, naming it", async () => {
  const audio = createAudioDriver();
  let message = "";
  try {
    await audio.compileKitFormat<NesDmcKitSpec>("nope", { name: "X", samples: [] });
  } catch (e) {
    message = e instanceof Error ? e.message : String(e);
  }
  expect(message.includes('no package registers the kit format "nope"')).toBe(true);
});
