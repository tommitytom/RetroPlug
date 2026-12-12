// risa's shipped kit compiler held to the bytes the kit goldens record. risa's registered format is tracker's
// nes/dmcKitFormat under risa's id, and this file holds that registration to golden/kit-edges.json's two DMC rows,
// recorded from the compiler (RetroPlug's kit-edges.json, which holds the rest, carries the same rows). It compiles two
// of RetroPlug's kit-compile kits through the format the driver dispatches (`compileKitFormat("risa", spec)`) and
// through the app half's shared module (`compileNesDmcKit` on the session backend's offline runner, the same queue),
// holds the two banks equal on every host, then holds the bank to its record (its size everywhere, its hash on
// `linux-x64-gnu13`). RP_KIT_GOLDEN_REQUIRE_TARGET=1 refuses a host that is not the target. The sources are
// synthesised, as RetroPlug's kit-compile's are, so it needs no resources tree.
// Moved from RetroPlug's test-native/risa-kit-parity.test.ts (part 6d-1), the golden's two rows unchanged.
import { test, expect, bootSession, keepAlive } from "retroplug-cli";
import { fnv1a64Hex, floatWav, signalSamples } from "./sources.js";
import { envVar } from "./run.js";

keepAlive(); // the compile's offline jobs settle outside the harness's own pumps
const s = bootSession();
const A = await (import("pack:risa/app") as Promise<any>);

const GOLDEN = "test/parity/golden/kit-edges.json";
const BASELINE_TARGET = "linux-x64-gnu13";
const REQUIRE_TARGET = envVar("RP_KIT_GOLDEN_REQUIRE_TARGET") === "1";
const HOST = s.audio.buildTarget();
const ON_TARGET = HOST === BASELINE_TARGET;

const goldenBytes = s.backend.readFile(GOLDEN);
if (!goldenBytes) throw new Error(`cannot read ${GOLDEN}`);
const golden = JSON.parse(new TextDecoder().decode(goldenBytes)) as {
  target: string;
  cases: Record<string, { hash: string; size: number }>;
};

type KitEffect =
  | { type: "gain"; normalize: boolean; gain: number }
  | { type: "filter"; filterType: string; frequency: number; q: number; gain: number }
  | { type: "dither"; ditherType: string };
interface DmcSampleSpec {
  path: string;
  name: string;
  effects: KitEffect[];
  rate?: number;
  offset?: number;
  length?: number;
  loop?: boolean;
  normalize?: boolean;
}

// kit-compile.test.ts's sources and effects, written the same way.
function write(name: string, samples: Float32Array, rate: number): string {
  const path = `${s.backend.configDir()}/${name}.wav`;
  if (!s.backend.writeFile(path, floatWav(samples, rate))) throw new Error(`cannot write ${path}`);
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

const gain = (g: number, normalize = true): KitEffect => ({ type: "gain", normalize, gain: g });
const filter = (filterType: string, frequency: number, q: number, gainDb = 0): KitEffect => ({
  type: "filter",
  filterType,
  frequency,
  q,
  gain: gainDb,
});
const dither = (ditherType: string): KitEffect => ({ type: "dither", ditherType });

/** Compile `spec` through both compilers and hold risa's bank to `record` and to the module's own bank. */
async function heldToRecord(record: string, spec: { name: string; samples: DmcSampleSpec[] }): Promise<void> {
  if (REQUIRE_TARGET && !ON_TARGET)
    throw new Error(`this host is ${HOST} but kit-edges.json was recorded on ${BASELINE_TARGET}`);
  const shipped = await s.audio.compileKitFormat("risa", spec);
  const shared = await A.compileNesDmcKit(s.backend, spec);
  expect([...shipped.bytes], `${record}: risa's bank is the module's`).toEqual([...shared.bytes]);
  const expected = golden.cases[record];
  expect(expected !== undefined, `${record} is in kit-edges.json`).toBe(true);
  expect(shipped.bytes.length, `${record}'s size`).toBe(expected.size);
  if (ON_TARGET) expect(fnv1a64Hex(shipped.bytes), `${record}'s bank hash`).toBe(expected.hash);
}

test("risa's compiler writes kit-edges.json's full DMC kit of every slot edge", async () => {
  const samples: DmcSampleSpec[] = [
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
  const seventeen: DmcSampleSpec[] = Array.from({ length: 17 }, (_, i) => ({
    path: i % 2 ? SINE : SHORT,
    name: `S${i}`,
    effects: [],
    rate: i % 16,
  }));
  await heldToRecord("nes-dmc/seventeen", { name: "SEVENTEEN", samples: seventeen });
  const dmc = await s.audio.compileKitFormat("risa", { name: "SEVENTEEN", samples: seventeen });
  expect(dmc.errors[16]).toBe("the risa kit bank holds 16 samples, so this one is dropped");
});
