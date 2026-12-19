// The PGO training workload (docs/handheld-perf-design.md section 6): one CLI session runs every scenario on the
// SameBoy core, each with the wait-loop skip on and off, so a profile built from it carries the code a handheld runs
// while the exact path stays warm enough to be optimised too. It loads no pack: mGB is the embedded synth
// (packages/mgb/rom/mGB.gb, baked into the binary), and the LSDj scenarios run from the local fixture tree when it is
// there. Each scenario is one system, added, driven, timed and removed, so the next add pairs the same sibling .sav.
//
// Run it as a bundle, by path, never through `retroplug-cli run`: that spawns a second copy of the binary
// (cli/childSession.ts), which an aarch64 build trained under qemu-user cannot do without a binfmt handler.
//   node tools/build-session.js tools/pgo/train.ts build-pgo/pgo-train.js
//   build-pgo/bin/retroplug-cli build-pgo/pgo-train.js
//
// Env:
//   RP_PGO_MEASURE=0  run each scenario's training passes and print a PGO-TRAINED line instead of a timed one (an
//                     instrumented build's speed says nothing)
//   RP_PGO_MS=<n>     the measured window per pass, 1500 by default
//   RP_PGO_ONLY=<sub> only scenarios whose name contains <sub> (iteration)
//   RP_PGO_REPO=<dir> the repository root, "." by default
//   RETROPLUG_RESOURCES_DIR=<dir>  the sibling fixture tree, <repo>/../resources by default (the test runners'
//                     default); without its LSDj carts those scenarios print a skip

import { Button, runSession } from "retroplug-cli";
import type { Session } from "retroplug-cli";

declare const tjs: { env?: Record<string, string> };

const env = (name: string): string | undefined => {
  try {
    return tjs.env?.[name];
  } catch {
    return undefined;
  }
};
const envInt = (name: string, def: number): number => {
  const raw = env(name);
  const n = raw === undefined ? NaN : Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : def;
};

const REPO = env("RP_PGO_REPO") ?? ".";
const RES = env("RETROPLUG_RESOURCES_DIR") ?? `${REPO}/../resources`;
const MEASURE_MS = Math.max(200, envInt("RP_PGO_MS", 1500));
const MEASURING = env("RP_PGO_MEASURE") !== "0";
const ONLY = env("RP_PGO_ONLY") ?? "";

// A chunk is the input granularity (one MIDI stage) and the render unit.
const CHUNK_MS = 100;
const CHUNKS = Math.max(2, Math.round(MEASURE_MS / CHUNK_MS));
const BOOT_MS = 2000; // past mGB's splash, to the screen where it answers MIDI
// test-native/parity/lsdj.ts's LSDJ_BOOT_MS: a valid battery skips LSDj's self-test, and START plays only from the song
// screen, which the cart reaches seconds after power-on.
const LSDJ_BOOT_MS = 6000;
const SETTLE_MS = 400; // after the play press, before the measured window
const MEASURE_REPEATS = 3; // every measured scenario is timed best of three
const HANDHELD_WEIGHT = 2; // the handheld knob gets twice the exact one's training passes
const EXACT_WEIGHT = 1;
const AUDIO_FLOOR = 1e-4; // a scenario that should play below this peak never started

const SCALE = [60, 62, 64, 65, 67, 69, 71, 72];

/** A note on every channel in `channels` every `everyChunks` measured chunks, each held one chunk, the released one
 *  being the scale's previous step. Stateless on purpose: the measured passes compare their PCM byte for byte (each
 *  one re-enters the window from the same savestate), so every pass must stage the same notes. */
function midiPattern(channels: number[], everyChunks: number): (chunk: number) => number[][] {
  return (chunk) => {
    if (chunk % everyChunks !== 0) return [];
    const step = (chunk / everyChunks) % SCALE.length;
    const note = SCALE[step];
    const released = SCALE[(step + SCALE.length - 1) % SCALE.length];
    const out: number[][] = [];
    for (const ch of channels) {
      out.push([0x80 | ch, released, 0]);
      out.push([0x90 | ch, note, 100]);
    }
    return out;
  };
}

/** The Game Boy's speed knob as one scenario runs it, and its training weight. */
interface KnobSet {
  name: string;
  weight: number;
  fields: Record<string, string>;
}

const GB_HANDHELD: KnobSet = { name: "on", weight: HANDHELD_WEIGHT, fields: { idleSkip: "on" } };
const GB_EXACT: KnobSet = { name: "off", weight: EXACT_WEIGHT, fields: { idleSkip: "off" } };

interface Scenario {
  name: string;
  weight: number;
  knobs: KnobSet;
  /** A stopped cart may be legitimately silent; a playing or MIDI-driven one that is silent is a failed scenario. */
  expectAudio: boolean;
  /** Measured in the table but never trained on: the profile's generalisation check. */
  heldOut?: boolean;
  /** Add the system and apply its knob; null (the skip is already printed) when its ROM is not in this tree. */
  open: (s: Session) => number | null;
  /** Boot it, reach the screen, start playing: outside the measured window. */
  prepare: (s: Session, id: number) => void;
  /** One measured chunk: stage whatever input it carries. */
  advance: (s: Session, id: number, chunk: number) => void;
}

/** The store calls this workload makes beyond the SDK's typed surface. The session's store is systemsStore.ts's
 *  SystemsStore, which has them; the render worker uses setBatteryFlush the same way. */
interface TrainingStore {
  setBatteryFlush(on: boolean): void;
  saveState(id: number, path: string): boolean;
  loadState(id: number, path: string): number | null;
  systems(): { id: number; roles: { kind: string; config: Record<string, unknown> }[] }[];
}
const store = (s: Session): TrainingStore => s.project.systems as unknown as TrainingStore;

function tap(s: Session, id: number, buttons: number[], holdMs = 120): void {
  for (const b of buttons) s.audio.pressButton(id, b, true);
  s.audio.renderAudio(holdMs);
  for (const b of buttons) s.audio.pressButton(id, b, false);
  s.audio.renderAudio(60);
}

function applyKnobs(s: Session, id: number, k: KnobSet, what: string): void {
  if (!s.project.systems.setRoleConfig(id, "sameboy", k.fields))
    throw new Error(`setRoleConfig(sameboy, ${JSON.stringify(k.fields)}) was refused for ${what}`);
  // The zod parse silently drops a field the role type no longer knows; reading the stored role back is what says the
  // knob reached the document rather than disappearing here. (The skip's own engagement is the native [idle] cases'.)
  const role = store(s).systems().find((e) => e.id === id)?.roles.find((r) => r.kind === "sameboy");
  const stored = role?.config ?? {};
  for (const [field, value] of Object.entries(k.fields))
    if (stored[field] !== value)
      throw new Error(
        `setRoleConfig(sameboy) dropped ${field}: wanted ${value}, stored ${JSON.stringify(stored[field])}`,
      );
}

function openSystem(s: Session, rom: string, k: KnobSet, sav?: string): number | null {
  // A cart whose paired battery is missing is a fixture that is not here, not a silent scenario.
  for (const p of sav === undefined ? [rom] : [rom, sav]) {
    if (!s.backend.fileExists(p)) {
      console.log(`SKIP ${p} (not in this tree)`);
      return null;
    }
  }
  const id = s.project.systems.addSystem(rom, sav === undefined ? undefined : { explicitSav: sav });
  if (id == null) throw new Error(`addSystem(${rom}) failed`);
  applyKnobs(s, id, k, rom);
  return id;
}

function peakOf(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] < 0 ? -samples[i] : samples[i];
    if (v > peak) peak = v;
  }
  return peak;
}

/** Little-endian float bytes, the shape rp::hash::fnv1a64 and the kit baseline hash. */
function floatBytes(samples: Float32Array): Uint8Array {
  const out = new Uint8Array(samples.length * 4);
  const v = new DataView(out.buffer);
  samples.forEach((s, i) => v.setFloat32(i * 4, s, true));
  return out;
}

/** FNV-1a-64 of every chunk's float bytes, as 16 lowercase hex digits. */
function pcmHash(chunks: Float32Array[]): string {
  let hi = 0xcbf29ce4;
  let lo = 0x84222325;
  for (const chunk of chunks) {
    const bytes = floatBytes(chunk);
    for (let i = 0; i < bytes.length; i++) {
      lo = (lo ^ bytes[i]) >>> 0;
      const product = lo * 0x1b3;
      const carry = Math.floor(product / 0x100000000);
      const nextHi = (Math.imul(hi, 0x1b3) >>> 0) + carry + (((lo & 0xffffff) << 8) >>> 0);
      lo = product >>> 0;
      hi = nextHi >>> 0;
    }
  }
  return hi.toString(16).padStart(8, "0") + lo.toString(16).padStart(8, "0");
}

/** The embedded mGB synth, driven on its three per-voice MIDI inputs: SameBoy's CPU, APU and serial port, with the
 *  skip on and off. */
function mgbScenarios(): Scenario[] {
  const out: Scenario[] = [];
  for (const k of [GB_HANDHELD, GB_EXACT]) {
    const midi = midiPattern([0, 1, 2], 2);
    out.push({
      name: `mgb/${k.name}`,
      weight: k.weight,
      knobs: k,
      expectAudio: true,
      open: (s) => {
        const id = s.project.systems.loadEmbedded("mgb");
        if (id == null) throw new Error("loadEmbedded('mgb') failed");
        applyKnobs(s, id, k, "mgb");
        return id;
      },
      prepare: (s) => {
        // Booted in CHUNK_MS steps, never one BOOT_MS call: after one long render the savestate saved below is the
        // registry's last coarse snapshot, some 500 ms behind, so every pass would re-enter mGB before it answers MIDI
        // and a short window would time its startup instead of its voices.
        for (let t = 0; t < BOOT_MS; t += CHUNK_MS) s.audio.renderAudio(CHUNK_MS);
      },
      advance: (s, _id, chunk) => {
        for (const m of midi(chunk)) s.audio.stageMidiIn(m);
      },
    });
  }
  return out;
}

/** LSDj's wait loop, which is what the skip exists for: the fixture tree's carts and their sibling .sav, played and
 *  stopped, with the skip on and off. On a stock cart START alone plays the song, so "play" is one START tap and
 *  "stopped" presses nothing. */
function lsdjScenarios(): Scenario[] {
  // The trained cart is tripledipper942 (its working song, the render baseline's too). The telemelt cart, a battery the
  // profile never sees, is MEASURED and never trained on: the held-out song.
  const carts: { song: string; rom: string; sav?: string; heldOut?: boolean }[] = [
    { song: "tripledipper", rom: `${RES}/roms/tripledipper942.gbc` },
    {
      song: "telemelt",
      rom: `${RES}/roms/lsdj942telemelt_5songs.gbc`,
      sav: `${RES}/roms/lsdj942telemelt_5songs.sav`,
      heldOut: true,
    },
  ];
  const out: Scenario[] = [];
  for (const cart of carts) {
    // A held-out cart plays only: the check is what the profile does to a song it never heard.
    const kinds = cart.heldOut ? ["play"] : ["play", "stopped"];
    for (const kind of kinds) {
      for (const k of [GB_HANDHELD, GB_EXACT]) {
        out.push({
          name: `lsdj/${cart.song}/${kind}/${k.name}${cart.heldOut ? "/held-out" : ""}`,
          weight: k.weight,
          knobs: k,
          expectAudio: kind === "play",
          heldOut: cart.heldOut,
          open: (s) => openSystem(s, cart.rom, k, cart.sav),
          prepare: (s, id) => {
            // Booted in CHUNK_MS steps, never one LSDJ_BOOT_MS call: after one long render the savestate saved below
            // is the registry's last coarse snapshot, some 500 ms behind the press, so every pass would re-enter a
            // cart that has not started and the scenario would render silence.
            for (let t = 0; t < LSDJ_BOOT_MS; t += CHUNK_MS) s.audio.renderAudio(CHUNK_MS);
            if (kind === "play") tap(s, id, [Button.Start]);
            s.audio.renderAudio(SETTLE_MS);
          },
          advance: () => {},
        });
      }
    }
  }
  return out;
}

function scenarios(): Scenario[] {
  return [...mgbScenarios(), ...lsdjScenarios()];
}

runSession((s) => {
  // The device's rate: a profile trained at 44.1k would carry a resampler path the handheld never runs.
  if (!s.audio.setSampleRate(48000)) throw new Error("setSampleRate(48000) was refused");
  // The corpus is read, never written back: the fixture batteries stay as they are.
  store(s).setBatteryFlush(false);
  const list = scenarios().filter((sc) => ONLY === "" || sc.name.includes(ONLY));
  if (list.length === 0) throw new Error(`no scenario name contains '${ONLY}' (RP_PGO_ONLY)`);
  // Every scenario's passes re-enter their window from one savestate written here (the run points
  // RETROPLUG_USER_CONFIG_DIR at the build dir, so this is scratch), and it is deleted with the scenario.
  const statePath = `${s.backend.configDir()}/pgo-train.state`;

  let ran = 0;
  for (const sc of list) {
    if (!MEASURING && sc.heldOut) {
      console.log(`PGO-HELD-OUT ${sc.name}`);
      continue;
    }
    const id = sc.open(s);
    if (id == null) continue;
    sc.prepare(s, id);
    // A cart's audio stream is continuous, so the prepared system is snapshotted and EVERY pass rebuilds from that one
    // state: that is what makes the passes byte-comparable, and one scenario's hash comparable with the same run in
    // another build. A rebuild takes a new id: that is the live system from here.
    if (!store(s).saveState(id, statePath)) throw new Error(`${sc.name}: saveState(${statePath}) failed`);
    let live = id;
    const passes = MEASURING ? MEASURE_REPEATS : sc.weight;
    let best = Infinity;
    let peak = 0;
    let stableHash: string | undefined;
    for (let pass = 0; pass < passes; pass++) {
      const restored = store(s).loadState(live, statePath);
      if (restored == null) throw new Error(`${sc.name}: loadState(${statePath}) was refused for pass ${pass}`);
      live = restored;
      const t0 = Date.now();
      const chunks: Float32Array[] = [];
      for (let chunk = 0; chunk < CHUNKS; chunk++) {
        sc.advance(s, live, chunk);
        const audio = s.audio.renderAudio(CHUNK_MS);
        chunks.push(audio);
        const p = peakOf(audio);
        if (p > peak) peak = p;
      }
      const wall = Date.now() - t0;
      if (wall < best) best = wall;
      // Passes entered from one state must render the same bytes: a profile or a knob that moved the audio is a
      // failure, not noise.
      const hash = pcmHash(chunks);
      if (stableHash === undefined) stableHash = hash;
      else if (hash !== stableHash)
        throw new Error(`${sc.name}: pass ${pass} rendered different PCM (${hash} vs ${stableHash})`);
    }
    if (sc.expectAudio && peak < AUDIO_FLOOR)
      throw new Error(
        `${sc.name}: stayed silent (peak ${peak}); a play or MIDI scenario that renders silence proves nothing`,
      );
    s.project.systems.removeSystem(live);
    s.backend.deleteFile(statePath);
    ran++;
    if (MEASURING) {
      // The report reads this line. xRT = emulated ms per wall ms. `weight` is the corpus weight, NOT the number of
      // measurement repeats (always MEASURE_REPEATS, best of three).
      const xrt = (CHUNKS * CHUNK_MS) / Math.max(best, 1);
      const audioMs = CHUNKS * CHUNK_MS;
      const row = { scenario: sc.name, weight: sc.weight, audioMs, wallMs: best, xrt, hash: stableHash };
      console.log(`PGO ${JSON.stringify(row)}`);
    } else {
      console.log(`PGO-TRAINED ${sc.name}`);
    }
    console.log(`PGO-HASH ${JSON.stringify({ scenario: sc.name, hash: stableHash })}`);
  }
  console.log(`PGO-DONE ${ran} scenarios`);
});
