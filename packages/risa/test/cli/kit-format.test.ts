// risa's kit bank format: tracker's NES DMC bank under risa's id, as its tool and the driver compile it. The pack
// registers the format (its app half's `kitFormats`), the driver dispatches `compileKitFormat("risa", spec)` to it, and
// the pack's compiler is the shared DMC composition the kit goldens hold (test/parity/kit-parity.test.ts holds the
// registration to the kit-edges bytes on the real engine).
// Moved from packages/retroplug/test/kit/kit-formats-risa.test.ts and test-native/risa-kit.test.ts (part 6d-1).
import { test, expect, bootSession, keepAlive, type OfflineRunRequest, type OfflineRunResult } from "retroplug-cli";
import { app } from "./rig.js";

keepAlive(); // the compile's offline jobs settle outside the harness's own pumps
const s = bootSession();
const A = await app();
const { RISA_KIT_FORMAT, compileRisaKit, compileNesDmcKit, OfflineRunError } = A;
const { bankToModel, isBankPopulated, dpcmDecode, assembleKitBank } = A;

type KitCompileSpec = { name: string; samples: { path: string; name: string; rate: number; effects: unknown[] }[] };

/** The 16-bit mono PCM WAV of a decaying sine, `frames` long at 44.1 kHz, written as `name` in this file's config
 *  folder; its path. */
function writeSine(name: string, freq: number, frames: number): string {
  const path = `${s.backend.configDir()}/${name}`;
  const out = new Uint8Array(44 + frames * 2);
  const v = new DataView(out.buffer);
  const tag = (at: number, t: string) => {
    for (let i = 0; i < 4; i++) out[at + i] = t.charCodeAt(i);
  };
  tag(0, "RIFF");
  v.setUint32(4, 36 + frames * 2, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 44100, true);
  v.setUint32(28, 88200, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, "data");
  v.setUint32(40, frames * 2, true);
  for (let i = 0; i < frames; i++) {
    const x = Math.sin((i / 44100) * 2 * Math.PI * freq) * Math.exp(-i / 3000);
    v.setInt16(44 + i * 2, (x * 32767) | 0, true);
  }
  if (!s.backend.writeFile(path, out)) throw new Error(`write failed: ${path}`);
  return path;
}

function peakOf(a: Float32Array): number {
  let p = 0;
  for (const v of a) p = Math.max(p, Math.abs(v));
  return p;
}

test("the pack registers tracker's DMC format under risa, and the driver dispatches it", async () => {
  // The registration: the pack's app half contributes exactly its format, under the id the driver dispatches by.
  const formats = A.default.kitFormats;
  expect(formats.length).toBe(1);
  expect(formats[0]).toBe(RISA_KIT_FORMAT);
  expect(RISA_KIT_FORMAT.id).toBe("risa");

  // The dispatch, on the real driver: "risa" resolves to that format and compiles an 8 KB populated bank.
  const path = writeSine("rp-risa-kit-dispatch.wav", 220, 8000);
  const spec = { name: "TEST", samples: [{ path, name: "KIK", rate: 12, effects: [] }] };
  const { bytes } = await s.audio.compileKitFormat("risa", spec);
  expect(bytes.length).toBe(0x2000);
  expect(isBankPopulated(bytes)).toBe(true);
});

// The kit goldens (the kit baselines, the kit compile) compile the DMC bank through the shipped tracker module
// (nes/dmcKitFormat), which risa and BlipToaster register. risa's registered format is held to that module here: over
// a scripted runner, it submits the same jobs and writes the same bank and the same reasons, the dropped slot's label
// alone being its own (risa's id words it). test/parity/kit-parity.test.ts holds the registration to the kit-edges.json
// bytes on the real engine.

// A runner that records each request and answers it: a load with the scripted file, a pass by echoing its input
// resized to the output's frames.
function scriptedRunner(files: Record<string, { samples: Float32Array; rate: number } | string>): {
  requests: OfflineRunRequest[];
  offlineRun(request: OfflineRunRequest): Promise<OfflineRunResult>;
} {
  const requests: OfflineRunRequest[] = [];
  return {
    requests,
    async offlineRun(request: OfflineRunRequest): Promise<OfflineRunResult> {
      requests.push(request);
      const input: any = request.inputs![0];
      if ("path" in input) {
        const file = files[input.path];
        if (typeof file === "string") throw new OfflineRunError(file, []);
        const frames = file.samples.length;
        return {
          buffers: [{ handle: 1, channels: 1, frames, rate: file.rate, samples: file.samples, nonFinite: false }],
          inputs: [{ handle: 1, decodedRate: file.rate, decodedFrames: frames, frames, nonFinite: false }],
          guardsFired: 0,
          guardReason: "",
        } as any;
      }
      const out = request.outputs![0];
      const samples = new Float32Array(out.frames);
      samples.set(input.samples.subarray(0, out.frames));
      const nonFinite = samples.some((v) => !Number.isFinite(v));
      const buffer = { handle: 2, channels: 1, frames: out.frames, rate: out.rate, samples, nonFinite };
      return { buffers: [buffer], inputs: [], guardsFired: 0, guardReason: "" } as any;
    },
  };
}

test("risa's shipped DMC compiler is the shared composition the kit goldens hold", async () => {
  const wave = (n: number, k: number) => Float32Array.from({ length: n }, (_, i) => Math.sin((i * k) / 50) * 0.8);
  const files = {
    "/a.wav": { samples: wave(4000, 3), rate: 44100 },
    "/b.wav": { samples: wave(2500, 7), rate: 22050 },
    "/tiny.wav": { samples: new Float32Array(3), rate: 48000 },
    "/bad.wav": "cannot decode /bad.wav",
  };
  const filler = (i: number): any => ({ path: "/a.wav", name: `S${i}`, effects: [], rate: i });
  const samples: any[] = [
    { path: "/a.wav", name: "A", effects: [], rate: 12 },
    { path: "/b.wav", name: "B", effects: [{ type: "dither" }], rate: 15, normalize: false, loop: true },
    { path: "/tiny.wav", name: "T", effects: [], rate: 0 },
    { path: "/bad.wav", name: "X", effects: [] },
    ...Array.from({ length: 14 }, (_, i) => filler(i)),
  ];
  const spec = { name: "PARITY", samples };
  const shippedRunner = scriptedRunner(files);
  const sharedRunner = scriptedRunner(files);
  const shipped = await compileRisaKit(shippedRunner, spec);
  const shared = await compileNesDmcKit(sharedRunner, spec);
  expect(JSON.stringify(shippedRunner.requests)).toBe(JSON.stringify(sharedRunner.requests));
  expect([...shipped.bytes]).toEqual([...shared.bytes]);
  // The 17th and 18th samples are dropped, each in its compiler's own words; every other reason is the same.
  const label = (errors: (string | null)[], from: string) => errors.map((e) => e?.replace(from, "<kit>") ?? null);
  expect(label(shipped.errors, "the risa kit bank")).toEqual(label(shared.errors, "the NES DMC kit bank"));
  expect(shipped.errors[16]).toBe("the risa kit bank holds 16 samples, so this one is dropped");
});

test("the risa kit compiler renders a WAV into an 8 KB DMC kit bank that decodes back to audio", async () => {
  const wav = writeSine("rp-risa-kit-src.wav", 220, 8000);

  const spec: KitCompileSpec = { name: "TEST", samples: [{ path: wav, name: "KIK", rate: 12, effects: [] }] };
  const { bytes: bank, errors } = await s.audio.compileKitFormat("risa", spec);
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

  // The decaying sine survives the ±2 delta encode → the decode has real energy (r8brain, not byte-parity).
  const peak = peakOf(dpcmDecode(slot.dpcm));
  console.log(`[risa-kit] TEST/KIK → ${bank.length}B bank, ${slot.dpcm.length}B DPCM, decoded peak ${peak.toFixed(2)}`);
  expect(peak > 0.1).toBe(true);
});

test("assembleKitBank re-packs separately-compiled DPCM byte-identically to a whole-kit compile", async () => {
  const WAV_A = writeSine("rp-risa-parity-a.wav", 220, 6000);
  const WAV_B = writeSine("rp-risa-parity-b.wav", 440, 4000);

  // A whole-kit compile of both samples together.
  const both = (await s.audio.compileKitFormat("risa", {
    name: "DRUMS",
    samples: [
      { path: WAV_A, name: "AAA", rate: 12, effects: [] },
      { path: WAV_B, name: "BBB", rate: 8, loop: true, effects: [] },
    ],
  })).bytes;
  expect(both.length).toBe(0x2000);

  // Compile each sample ALONE, pull its DPCM, and re-pack with the assembler. The DMC encode keeps no cross-sample
  // state, so re-assembling the two alone-compiled slots must give the whole-kit bank byte for byte. That is the
  // slots' chains being independent of each other; what the bytes are held to is kit-baseline's and kit-edges'
  // record.
  const aSpec = { name: "", samples: [{ path: WAV_A, name: "AAA", rate: 12, effects: [] }] };
  const bSpec = { name: "", samples: [{ path: WAV_B, name: "BBB", rate: 8, loop: true, effects: [] }] };
  const a = bankToModel((await s.audio.compileKitFormat("risa", aSpec)).bytes).slots[0]!;
  const b = bankToModel((await s.audio.compileKitFormat("risa", bSpec)).bytes).slots[0]!;
  const reassembled = assembleKitBank("DRUMS", [
    { dpcm: a.dpcm, rate: a.rate, loop: a.loop, name: "AAA" },
    { dpcm: b.dpcm, rate: b.rate, loop: b.loop, name: "BBB" },
  ]);

  expect([...reassembled]).toEqual([...both]); // the slots' chains carry no cross-slot state
  console.log(`[risa-kit] assembleKitBank == the whole-kit compile (${both.length}B, 2 samples) - byte-identical`);
});
