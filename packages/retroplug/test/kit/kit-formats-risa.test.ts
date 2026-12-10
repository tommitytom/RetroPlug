// risa's half of the kit bank formats a product registers (kit/kit-formats.test.ts holds the shell's, over LSDj's
// format and a test-local one): the id the driver dispatches risa's DMC kits with resolves to risa's format, and an id
// risa's format and another name together is refused. Their subject is the cart's registration, so they stay with the
// cart.
import "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import { kitFormats, kitFormat, resolveKitFormat } from "../../src/kitFormats";
import type { KitFormat } from "@retroplug/dsp/kitContract";
import { LSDJ_KIT_FORMAT } from "@retroplug/lsdj/kitFormat";
import { RISA_KIT_FORMAT, compileRisaKit } from "@retroplug/risa/kitFormat";
import type { KitJobRunner } from "@retroplug/dsp/kitContract";
import type { NesDmcSampleSpec } from "@retroplug/tracker/nes/kitSpec";
import { OfflineRunError, type OfflineRunRequest, type OfflineRunResult } from "../../src/offline";
import { compileNesDmcKit } from "@retroplug/tracker/nes/dmcKitFormat";

test("the driver's two ids resolve to the shell's kit formats", () => {
  // LSDj's, risa's and the third cart's, which `_cartPacks` commits beside it until its tests move into its pack.
  expect(kitFormats().length).toBe(3);
  expect(kitFormat("lsdj") === LSDJ_KIT_FORMAT).toBe(true);
  expect(kitFormat("risa") === RISA_KIT_FORMAT).toBe(true);
  expect(kitFormat("bliptoaster")?.id).toBe("bliptoaster");
});

test("an id two formats name is refused, naming it", () => {
  const format: KitFormat<unknown> = {
    id: "risa",
    compile: async () => ({ bytes: new Uint8Array(), errors: [] }),
  };
  expect(() => resolveKitFormat("risa", [RISA_KIT_FORMAT, format])).toThrow(
    'two packages register the kit format "risa"',
  );
});

// The kit goldens (test-native's kit-baseline and kit-compile, test/kit/kit.test.ts) compile the DMC bank through the
// shipped tracker module (nes/dmcKitFormat), which risa and BlipToaster register. risa's registered format is held
// to that module here: over a scripted runner (kit.test.ts's), it submits the same jobs and writes the same bank and
// the same reasons, the dropped slot's label alone being its own (risa's id words it). test-native/risa-kit-parity
// holds the registration to the kit-edges.json bytes on the real engine.

// A runner that records each request and answers it: a load with the scripted file, a pass by echoing its input
// resized to the output's frames.
function scriptedRunner(files: Record<string, { samples: Float32Array; rate: number } | string>): KitJobRunner & {
  requests: OfflineRunRequest[];
} {
  const requests: OfflineRunRequest[] = [];
  return {
    requests,
    async offlineRun(request: OfflineRunRequest): Promise<OfflineRunResult> {
      requests.push(request);
      const input = request.inputs![0];
      if ("path" in input) {
        const file = files[input.path];
        if (typeof file === "string") throw new OfflineRunError(file, []);
        const frames = file.samples.length;
        return {
          buffers: [{ handle: 1, channels: 1, frames, rate: file.rate, samples: file.samples, nonFinite: false }],
          inputs: [{ handle: 1, decodedRate: file.rate, decodedFrames: frames, frames, nonFinite: false }],
          guardsFired: 0,
          guardReason: "",
        };
      }
      const out = request.outputs![0];
      const samples = new Float32Array(out.frames);
      samples.set(input.samples.subarray(0, out.frames));
      const nonFinite = samples.some((v) => !Number.isFinite(v));
      const buffer = { handle: 2, channels: 1, frames: out.frames, rate: out.rate, samples, nonFinite };
      return { buffers: [buffer], inputs: [], guardsFired: 0, guardReason: "" };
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
  const filler = (i: number): NesDmcSampleSpec => ({ path: "/a.wav", name: `S${i}`, effects: [], rate: i });
  const samples: NesDmcSampleSpec[] = [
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
