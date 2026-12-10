// smsggdj's rows of the render baseline: the four renders below, each the CLI's render tool spawned as a child, held to
// test/parity/golden/render-baseline.json under the same rules as RetroPlug's render baseline: the length and the sizes
// on every host, the hashes only on `linux-x64-gnu13`, a case that sounds, and two renders that agree where the hashes
// are not compared. RetroPlug's pull cases (a host-synced and a fixed-length render written the same at every pull)
// stay RetroPlug's (render-chunks, on trackfix): the CLI takes no pull size.
//
// Moved from RetroPlug's test-native/smsggdj-render-baseline.test.ts and smsggdj-render-cases.ts (part 6c-1), the
// golden unchanged. smsggdj boots to a blank song, so these cases play songs this file authors into a battery
// (smsSyncSong's metronome, an octave up, and a three-channel chord) and loads by index or by name, one of them clocked
// by the host's running transport. The ROMs are the run's (--roms). RP_RENDER_GOLDEN_UPDATE=1 re-records the golden,
// refused anywhere but the target; RP_RENDER_GOLDEN_REQUIRE_TARGET=1 refuses a host that is not the target. Every
// render child gets RETROPLUG_DETERMINISTIC=1, so the file holds whatever folder runs it.
import { test, expect, bootSession } from "retroplug-cli";
import { cli, envVar, envWith, fnv1a64Hex } from "./run.js";
import { romDir } from "./roms.js";
import {
  buildConfigBlock,
  buildMetronomeBlock,
  CHAIN_ENTRIES,
  HIT_NOTE,
  P_CHAINS,
  P_PHRASES,
  P_SONG,
  SMS_SYNC_IN24,
  SMS_SYNC_OFF,
  STEPS_PER_PHRASE,
} from "./smsSyncSong.js";

const s = bootSession();
const { buildSav } = await (import("pack:smsggdj/app") as Promise<any>);

const GOLDEN = "test/parity/golden/render-baseline.json";
const BASELINE_TARGET = "linux-x64-gnu13";
const UPDATE = envVar("RP_RENDER_GOLDEN_UPDATE") === "1";
const REQUIRE_TARGET = envVar("RP_RENDER_GOLDEN_REQUIRE_TARGET") === "1";
const WAV_HEADER = 44;

const SMS = `${romDir()}/smsggdj_v0_45.sms`;
const GG = `${romDir()}/smsggdj_v0_45.gg`;
const SCRATCH = `${s.backend.configDir()}/smsggdj-render-baseline`;
const SAV = `${SCRATCH}-smsggdj.sav`;
const SYNC_SAV = `${SCRATCH}-smsggdj-sync.sav`;

interface CaseSpec {
  name: string;
  rom: string;
  sav: string;
  /** The render tool's flags after the ROM and the battery. */
  flags: string[];
  sampleRate: number;
}

const CASES: CaseSpec[] = [
  {
    name: "smsggdj/sms/index-0/mix",
    rom: SMS,
    sav: SAV,
    flags: ["--song-index", "0", "--duration", "4000ms"],
    sampleRate: 44100,
  },
  {
    name: "smsggdj/sms/name-chord/mix-48000",
    rom: SMS,
    sav: SAV,
    flags: ["--song", "chord", "--duration", "3000ms", "--sample-rate", "48000"],
    sampleRate: 48000,
  },
  {
    name: "smsggdj/gg/index-1/mix",
    rom: GG,
    sav: SAV,
    flags: ["--song-index", "1", "--duration", "3000ms"],
    sampleRate: 44100,
  },
  {
    // The cart clocked by the host: its sync node turns the running transport into the cart's clock, block by block.
    // The pack's provider attaches the same sms-sync { machine: "sms" } the old case named.
    name: "smsggdj/sms/sync-in24/transport-120bpm",
    rom: SMS,
    sav: SYNC_SAV,
    flags: ["--song-index", "0", "--duration", "4000ms", "--transport", "--bpm", "120"],
    sampleRate: 44100,
  },
];

// smsggdj's battery: three songs. METRO is smsSyncSong's metronome (a note a beat on the first tone channel), HIGH
// the same an octave up, CHORD a major triad on the three tone channels (the metronome's phrase through chains 1 and
// 2, transposed 4 and 7 semitones).
function smsggdjSav(): Uint8Array {
  const metro = buildMetronomeBlock();
  const high = buildMetronomeBlock();
  for (let i = P_PHRASES; i < P_PHRASES + STEPS_PER_PHRASE * 4; i += 4) if (high[i] === HIT_NOTE) high[i] += 12;
  const chord = buildMetronomeBlock();
  for (const [chain, transpose] of [[1, 4], [2, 7]])
    for (let i = 0; i < CHAIN_ENTRIES; i++) chord.set([0x00, transpose], P_CHAINS + chain * 32 + i * 2);
  for (let row = 0; row < 8; row++) chord.set([0x00, 0x01, 0x02, 0xff], P_SONG + row * 4);
  const songs = [
    { block: metro, name: "METRO" },
    { block: high, name: "HIGH" },
    { block: chord, name: "CHORD" },
  ];
  return buildSav(songs, 32 * 1024, buildConfigBlock(SMS_SYNC_OFF))!;
}

/** The metronome alone, its OPTIONS block set to IN24: the cart waits for the host's clock, 24 a quarter note. */
function smsggdjSyncSav(): Uint8Array {
  return buildSav([{ block: buildMetronomeBlock(), name: "METRO" }], 32 * 1024, buildConfigBlock(SMS_SYNC_IN24))!;
}

function writeBatteries(): void {
  if (!s.backend.writeFile(SAV, smsggdjSav())) throw new Error(`cannot write ${SAV}`);
  if (!s.backend.writeFile(SYNC_SAV, smsggdjSyncSav())) throw new Error(`cannot write ${SYNC_SAV}`);
}

interface CaseGolden {
  ms: number;
  files: { file: string; hash: string; size: number }[];
}
interface Golden {
  target: string;
  cases: Record<string, CaseGolden>;
}

function readGolden(): Golden {
  const bytes = s.backend.readFile(GOLDEN);
  if (!bytes) {
    throw new Error(`cannot read ${GOLDEN}; record it with RP_RENDER_GOLDEN_UPDATE=1 on ${BASELINE_TARGET}`);
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as Golden;
}

// The golden's format, render-baseline's: cases in byte order, one line per file.
function goldenText(golden: Golden): string {
  const names = Object.keys(golden.cases).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const rows = names.map((n) => {
    const c = golden.cases[n];
    const files = c.files.map((f) => `      { "file": "${f.file}", "hash": "${f.hash}", "size": ${f.size} }`);
    return `    "${n}": {\n      "ms": ${c.ms},\n      "files": [\n  ${files.join(",\n  ")}\n      ]\n    }`;
  });
  return `{\n  "target": "${golden.target}",\n  "cases": {\n${rows.join(",\n")}\n  }\n}\n`;
}

interface Rendered {
  /** The length the WAV holds, in ms: its data bytes over the 16-bit stereo frame rate. */
  ms: number;
  hash: string;
  size: number;
  sounds: boolean;
}

/** One case through `retroplug-cli render`, its WAV read back and removed. */
async function renderCase(c: CaseSpec, tag: string): Promise<Rendered> {
  const out = `${SCRATCH}-${c.name.split("/").join("_")}-${tag}.wav`;
  const env = envWith({ RETROPLUG_DETERMINISTIC: "1" });
  const r = await cli(["render", c.rom, "--sav", c.sav, ...c.flags, "--out", out], env);
  expect(r.status, `${c.name}: ${r.out}\n${r.err}`).toBe(0);
  const bytes = s.backend.readFile(out);
  expect(bytes !== null, `${c.name} writes ${out}`).toBe(true);
  const wav = bytes!;
  let sounds = false;
  for (let i = WAV_HEADER; i < wav.length && !sounds; i++) sounds = wav[i] !== 0;
  s.backend.deleteFile(out);
  return {
    ms: Math.round(((wav.length - WAV_HEADER) * 1000) / (c.sampleRate * 4)),
    hash: fnv1a64Hex(wav),
    size: wav.length,
    sounds,
  };
}

const record = (r: Rendered): CaseGolden => ({ ms: r.ms, files: [{ file: "", hash: r.hash, size: r.size }] });

test("the matrix is the golden's: its names are the golden's keys", () => {
  expect(new Set(CASES.map((c) => c.name)).size).toBe(CASES.length);
  if (UPDATE) return;
  const golden = readGolden();
  expect(golden.target).toBe(BASELINE_TARGET);
  expect(CASES.map((c) => c.name).sort()).toEqual(Object.keys(golden.cases).sort());
});

test("smsggdj renders to the files the golden records", async () => {
  writeBatteries();
  const host = s.audio.buildTarget();
  const onTarget = host === BASELINE_TARGET;
  if (UPDATE && !onTarget) {
    throw new Error(
      `a recording only happens on ${BASELINE_TARGET}, and this host is ${host}; ` +
        "a digest recorded here would be a fallback, not the baseline",
    );
  }
  if (!UPDATE && REQUIRE_TARGET && !onTarget) {
    throw new Error(
      `this host is ${host} but the baseline was recorded on ${BASELINE_TARGET}, so exact bytes would not be compared`,
    );
  }
  const first: Rendered[] = [];
  for (const c of CASES) first.push(await renderCase(c, "a"));
  const second: Rendered[] | null = UPDATE || !onTarget ? [] : null;
  if (second) for (const c of CASES) second.push(await renderCase(c, "b"));
  const golden = UPDATE ? null : readGolden();
  const recorded: Record<string, CaseGolden> = {};
  CASES.forEach((c, k) => {
    const r = first[k];
    expect(r.sounds, `${c.name} sounds`).toBe(true);
    if (second) expect(record(second[k]), `${c.name} renders twice to the same files`).toEqual(record(r));
    if (UPDATE) {
      recorded[c.name] = record(r);
      return;
    }
    const expected = golden!.cases[c.name];
    expect(expected !== undefined, `${c.name} is in the golden`).toBe(true);
    expect(r.ms, `${c.name}'s length`).toBe(expected.ms);
    expect([r.size], `${c.name}'s sizes`).toEqual(expected.files.map((f) => f.size));
    if (onTarget) expect([r.hash], `${c.name}'s hashes`).toEqual(expected.files.map((f) => f.hash));
  });
  if (UPDATE) {
    const bytes = new TextEncoder().encode(goldenText({ target: BASELINE_TARGET, cases: recorded }));
    expect(s.backend.writeFileAtomic(GOLDEN, bytes), `write ${GOLDEN}`).toBe(true);
    console.log(`# recorded ${CASES.length} smsggdj renders to ${GOLDEN}`);
  }
  console.log(
    `# ${CASES.length} smsggdj renders ` +
      (UPDATE ? "recorded" : onTarget ? "match the golden's hashes" : `agree with themselves on ${host}`),
  );
});
