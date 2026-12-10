// risa's shipped kit compiler (packages/risa/ts/kitFormat.ts, compileRisaKit) held to the bytes the kit goldens record.
// risa's registered format is tracker's nes/dmcKitFormat under risa's id, and this file holds that registration to the
// kit-edges.json bytes. The goldens' DMC cases (keyed "nes-dmc") compile through the module itself; their records were
// taken from compileRisaKit (kit-edges.json's "risa/edges" and "risa/seventeen" before 39f15fae9 carry the same
// hashes). This file compiles two of kit-compile's kits through compileRisaKit on this host's real engine and holds
// each bank to its kit-edges.json record (its size everywhere, its hash on `linux-x64-gnu13`), and to the module's own
// bank byte for byte. A cart file: it leaves with risa. The sources are synthesised, as kit-compile's are, so it needs
// no fixtures.
import { test, expect } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { createAudioDriver } from "../src/audioDriver";
import type { KitEffect } from "@retroplug/dsp/kitEffect";
import type { KitCompileResult } from "@retroplug/dsp/kitContract";
import type { NesDmcSampleSpec } from "@retroplug/tracker/nes/kitSpec";
import { compileRisaKit } from "@retroplug/risa/kitFormat";
import { compileNesDmcKit } from "@retroplug/tracker/nes/dmcKitFormat";
import { fnv1a64Hex, floatWav, signalSamples } from "./kit/sources";

declare const __KIT_EDGES_GOLDEN__: string;
declare const tjs: { env: Record<string, string> };

const be = createRealBackend();
const audio = createAudioDriver(); // the offline poll's wait: this host has no UI tick

const BASELINE_TARGET = "linux-x64-gnu13";
const REQUIRE_TARGET = tjs.env.RP_KIT_GOLDEN_REQUIRE_TARGET === "1";
const HOST = audio.buildTarget();
const ON_TARGET = HOST === BASELINE_TARGET;

const golden = JSON.parse(new TextDecoder().decode(be.readFile(__KIT_EDGES_GOLDEN__)!)) as {
  target: string;
  cases: Record<string, { hash: string; size: number }>;
};

// kit-compile.test.ts's sources and effects, written the same way.
function write(name: string, samples: Float32Array, rate: number): string {
  const path = `${be.configDir()}/${name}.wav`;
  if (!be.writeFile(path, floatWav(samples, rate))) throw new Error(`cannot write ${path}`);
  return path;
}
function sine(hz: number, rate: number, frames: number, level = 0.8): Float32Array {
  return Float32Array.from({ length: frames }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / rate));
}
const SINE = write("sine", signalSamples("sine440", 44100), 44100);
const CHIRP = write("chirp", signalSamples("chirp", 48000), 48000);
const NOISE = write("noise", signalSamples("noise", 22050), 22050);
const SILENCE = write("silence", new Float32Array(8192), 44100);
const SHORT = write("short", sine(440, 44100, 100), 44100);
const TINY = write("tiny", sine(440, 48000, 3), 48000);
const LONGER = write("longer", sine(220, 44100, 360000, 0.6), 44100);

type FilterType = NonNullable<Extract<KitEffect, { type: "filter" }>["filterType"]>;
type DitherType = NonNullable<Extract<KitEffect, { type: "dither" }>["ditherType"]>;
const gain = (g: number, normalize = true): KitEffect => ({ type: "gain", normalize, gain: g });
const filter = (filterType: FilterType, frequency: number, q: number, gainDb = 0): KitEffect => ({
  type: "filter",
  filterType,
  frequency,
  q,
  gain: gainDb,
});
const dither = (ditherType: DitherType): KitEffect => ({ type: "dither", ditherType });

/** Compile `spec` through both compilers and hold risa's bank to `record` and to the module's own bank. */
async function heldToRecord(record: string, spec: { name: string; samples: NesDmcSampleSpec[] }): Promise<void> {
  if (REQUIRE_TARGET && !ON_TARGET)
    throw new Error(`this host is ${HOST} but kit-edges.json was recorded on ${BASELINE_TARGET}`);
  const shipped: KitCompileResult = await compileRisaKit(be, spec);
  const shared: KitCompileResult = await compileNesDmcKit(be, spec);
  expect([...shipped.bytes], `${record}: risa's bank is the module's`).toEqual([...shared.bytes]);
  const expected = golden.cases[record];
  expect(expected !== undefined, `${record} is in kit-edges.json`).toBe(true);
  expect(shipped.bytes.length, `${record}'s size`).toBe(expected.size);
  if (ON_TARGET) expect(fnv1a64Hex(shipped.bytes), `${record}'s bank hash`).toBe(expected.hash);
}

test("risa's compiler writes kit-edges.json's full DMC kit of every slot edge", async () => {
  const samples: NesDmcSampleSpec[] = [
    { path: TINY, name: "TNY", effects: [], rate: 0 },
    { path: SINE, name: "EMP", effects: [], offset: 9000 },
    { path: LONGER, name: "L0", effects: [], rate: 0 },
    { path: LONGER, name: "L15", effects: [gain(0.5)], rate: 15 },
    { path: SILENCE, name: "SIL", effects: [], rate: 12 },
    { path: SILENCE, name: "SIN", effects: [], rate: 12, normalize: false },
    { path: NOISE, name: "N", effects: [dither("JJN")], rate: 3, normalize: false },
    { path: CHIRP, name: "C", effects: [filter("Peak", 1000, 1, 6)], rate: 7, loop: true },
    { path: SINE, name: "W", effects: [], rate: 9, offset: 500, length: 2000 },
    { path: SHORT, name: "S", effects: [], rate: 1 },
    { path: NOISE, name: "N2", effects: [gain(-0.7, false)], rate: 2 },
    { path: CHIRP, name: "C2", effects: [], rate: 21 },
    { path: SINE, name: "S2", effects: [gain(2)], rate: 5 },
    { path: NOISE, name: "N3", effects: [], rate: 6 },
    { path: CHIRP, name: "C3", effects: [], rate: 10 },
    { path: SINE, name: "S3", effects: [], rate: 11 },
  ];
  await heldToRecord("nes-dmc/edges", { name: "edges-kit", samples });
});

test("risa's compiler writes kit-edges.json's seventeen-sample kit, the last dropped in its own words", async () => {
  const seventeen: NesDmcSampleSpec[] = Array.from({ length: 17 }, (_, i) => ({
    path: i % 2 ? SINE : SHORT,
    name: `S${i}`,
    effects: [],
    rate: i % 16,
  }));
  await heldToRecord("nes-dmc/seventeen", { name: "SEVENTEEN", samples: seventeen });
  const dmc = await compileRisaKit(be, { name: "SEVENTEEN", samples: seventeen });
  expect(dmc.errors[16]).toBe("the risa kit bank holds 16 samples, so this one is dropped");
});
