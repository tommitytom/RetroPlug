// risa's rows of the render baseline: the four renders below, each the CLI's render tool spawned as a child on the
// released 2.2.1 PAL ROM, held to test/parity/golden/render-baseline.json under the same rules as RetroPlug's render
// baseline: the length and the sizes on every host, the hashes only on `linux-x64-gnu13`, a case that sounds, and two
// renders that agree where the hashes are not compared. It also holds that a fixed-length split render writes the same
// pins at every pull size (`--pull-ms`).
//
// Moved from RetroPlug's test-native/risa-render-baseline.test.ts and risa-render-cases.ts (part 6d-1), the golden
// unchanged: the ROM and the batteries come from the resources tree (`-- --resources <dir>`), so the two cases that
// render skip without it, and the baseline is held only on a run with the tree and no skip allowed. The first case, the
// matrix, runs everywhere. RP_RENDER_GOLDEN_UPDATE=1 re-records the golden, refused anywhere but the target;
// RP_RENDER_GOLDEN_REQUIRE_TARGET=1 refuses a host that is not the target. Every render child gets
// RETROPLUG_DETERMINISTIC=1, so the file holds whatever folder runs it.
import { test, expect, skip, bootSession } from "retroplug-cli";
import { cli, envVar, envWith } from "./run.js";
import { fnv1a64Hex } from "./sources.js";
import { resourcesDir } from "./resources.js";

const s = bootSession();

const GOLDEN = "test/parity/golden/render-baseline.json";
const BASELINE_TARGET = "linux-x64-gnu13";
const UPDATE = envVar("RP_RENDER_GOLDEN_UPDATE") === "1";
const REQUIRE_TARGET = envVar("RP_RENDER_GOLDEN_REQUIRE_TARGET") === "1";
const WAV_HEADER = 44;

const SCRATCH = `${s.backend.configDir()}/risa-render-baseline`;

const NES_CHANNELS = ["_square1", "_square2", "_triangle", "_noise", "_dmc"];
const NES_PINS = ["_pulse", "_tnd", "_expansion"];

interface CaseSpec {
  name: string;
  /** The battery: a file of the resources tree. */
  sav: string;
  /** The render tool's flags after the ROM and the battery. */
  flags: string[];
  /** The fixed length in ms, or null when the song's own HFF stop decides (the `length:` line). */
  fixedMs: number | null;
  /** The file suffixes the render writes: [""] for a mix. */
  outputs: string[];
  /** The outputs that stay silent over the case's stretch. */
  silent?: string[];
}

// The resources tree's file names are its own; the case names stay neutral (no song's name is tracked here).
const HFF_SONG = "roms/risa/ecoli_soul.srm"; // a song whose last track HFFs (59 s at PAL)
const SPLIT_SONG = "roms/risa/fixtures/v2_blumarbl.bin"; // the split renders' battery

const CASES: CaseSpec[] = [
  {
    name: "risa/hff-song/hff/mix",
    sav: HFF_SONG,
    flags: [],
    fixedMs: null,
    outputs: [""],
  },
  {
    name: "risa/hff-song/hff/region-ntsc/mix",
    sav: HFF_SONG,
    flags: ["--role", "mesen.region=ntsc"],
    fixedMs: null,
    outputs: [""],
  },
  {
    name: "risa/split-song/fixed-3s/channels",
    sav: SPLIT_SONG,
    flags: ["--song-index", "0", "--duration", "3000ms", "--split", "channels"],
    fixedMs: 3000,
    outputs: NES_CHANNELS,
    silent: ["_square1", "_triangle", "_dmc"], // its first three seconds play on the other two
  },
  {
    name: "risa/split-song/fixed-3s/pins",
    sav: SPLIT_SONG,
    flags: ["--song-index", "0", "--duration", "3000ms", "--split", "pins"],
    fixedMs: 3000,
    outputs: NES_PINS,
  },
];

const caseNamed = (name: string): CaseSpec => {
  const c = CASES.find((x) => x.name === name);
  if (!c) throw new Error(`no case ${name}`);
  return c;
};

/** A file of the resources tree, or a counted skip when the run names no tree or the tree lacks it. */
function resource(rel: string): Uint8Array {
  const dir = resourcesDir();
  if (dir == null) skip(`${rel}: the resources tree holds it, and no --resources names one`);
  const bytes = s.backend.readFile(`${dir}/${rel}`);
  if (!bytes) skip(`${rel}: not in ${dir}`);
  return bytes;
}

/** The released ROM and each case's battery, staged in this file's config folder (a battery by the tree's name, so a
 *  case that names it twice shares it); skips when the tree lacks one. */
function stageFixtures(): { rom: string; sav: (c: CaseSpec) => string } {
  const rom = `${SCRATCH}-risa.nes`;
  if (!s.backend.writeFile(rom, resource("roms/risa/risa-v2.2.1/risa-2.2.1-pal.nes")))
    throw new Error(`cannot write ${rom}`);
  const sav = (c: CaseSpec): string => `${SCRATCH}-${c.sav.split("/").join("_")}.srm`;
  for (const c of CASES) if (!s.backend.writeFile(sav(c), resource(c.sav))) throw new Error(`cannot write ${sav(c)}`);
  return { rom, sav };
}

interface RenderedFile {
  suffix: string;
  hash: string;
  size: number;
  sounds: boolean;
}
interface Rendered {
  /** The length in ms: the `length:` line's for an HFF render, the fixed length otherwise. */
  ms: number;
  files: RenderedFile[];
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

/** One case through `retroplug-cli render` (a `--pull-ms` when `pullMs` is given), each file it wrote read back and
 *  removed. */
async function renderCase(
  fixtures: { rom: string; sav: (c: CaseSpec) => string },
  c: CaseSpec,
  tag: string,
  pullMs?: number,
): Promise<Rendered> {
  const base = `${SCRATCH}-${c.name.split("/").join("_")}-${tag}`;
  const split = c.outputs.length !== 1 || c.outputs[0] !== "";
  const out = `${base}.wav`;
  const args = ["render", fixtures.rom, "--sav", fixtures.sav(c), ...c.flags, "--out", out];
  if (pullMs !== undefined) args.push("--pull-ms", String(pullMs));
  const r = await cli(args, envWith({ RETROPLUG_DETERMINISTIC: "1" }));
  expect(r.status, `${c.name}: ${r.out}\n${r.err}`).toBe(0);
  let ms = c.fixedMs;
  if (ms === null) {
    const m = /length: (\d+) ms \(\d+ frames/.exec(r.out);
    if (!m) throw new Error(`${c.name}: no length line in: ${r.out}`);
    ms = Number(m[1]);
  }
  const files: RenderedFile[] = [];
  for (const suffix of c.outputs) {
    const path = split ? `${base}${suffix}.wav` : out;
    const bytes = s.backend.readFile(path);
    if (!bytes) continue;
    let sounds = false;
    for (let i = WAV_HEADER; i < bytes.length && !sounds; i++) sounds = bytes[i] !== 0;
    files.push({ suffix, hash: fnv1a64Hex(bytes), size: bytes.length, sounds });
    s.backend.deleteFile(path);
  }
  return { ms, files };
}

const record = (r: Rendered): CaseGolden => ({
  ms: r.ms,
  files: r.files.map((f) => ({ file: f.suffix, hash: f.hash, size: f.size })),
});

function checkRendered(c: CaseSpec, r: Rendered): void {
  expect(
    r.files.map((f) => f.suffix),
    `${c.name} writes its files`,
  ).toEqual(c.outputs);
  expect(
    r.files.some((f) => f.sounds),
    `${c.name} sounds`,
  ).toBe(true);
  for (const f of r.files)
    if (!(c.silent ?? []).includes(f.suffix)) expect(f.sounds, `${c.name}${f.suffix} sounds`).toBe(true);
}

test("the matrix is the golden's: its names are the golden's keys", () => {
  expect(new Set(CASES.map((c) => c.name)).size).toBe(CASES.length);
  if (UPDATE) return;
  const golden = readGolden();
  expect(golden.target).toBe(BASELINE_TARGET);
  expect(CASES.map((c) => c.name).sort()).toEqual(Object.keys(golden.cases).sort());
});

test("risa renders to the files the golden records", async () => {
  const fixtures = stageFixtures();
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
  const first = await Promise.all(CASES.map((c) => renderCase(fixtures, c, "a")));
  const second = UPDATE || !onTarget ? await Promise.all(CASES.map((c) => renderCase(fixtures, c, "b"))) : null;
  const golden = UPDATE ? null : readGolden();
  const recorded: Record<string, CaseGolden> = {};
  CASES.forEach((c, k) => {
    const r = first[k];
    checkRendered(c, r);
    if (second) expect(record(second[k]), `${c.name} renders twice to the same files`).toEqual(record(r));
    if (UPDATE) {
      recorded[c.name] = record(r);
      return;
    }
    const expected = golden!.cases[c.name];
    expect(expected !== undefined, `${c.name} is in the golden`).toBe(true);
    expect(r.ms, `${c.name}'s length`).toBe(expected.ms);
    expect(
      r.files.map((f) => f.size),
      `${c.name}'s sizes`,
    ).toEqual(expected.files.map((f) => f.size));
    if (onTarget) {
      expect(
        r.files.map((f) => f.hash),
        `${c.name}'s hashes`,
      ).toEqual(expected.files.map((f) => f.hash));
    }
  });
  if (UPDATE) {
    const bytes = new TextEncoder().encode(goldenText({ target: BASELINE_TARGET, cases: recorded }));
    expect(s.backend.writeFileAtomic(GOLDEN, bytes), `write ${GOLDEN}`).toBe(true);
    console.log(`# recorded ${CASES.length} risa renders to ${GOLDEN}`);
  }
  console.log(
    `# ${CASES.length} risa renders ` +
      (UPDATE ? "recorded" : onTarget ? "match the golden's hashes" : `agree with themselves on ${host}`),
  );
});

// A render's bytes do not depend on how much audio each pull asks for: risa's split render, its three gestures
// pressed, writes the same pins at every pull.
test("a fixed-length risa split render (its three gestures pressed) writes the same pins at every pull", async () => {
  const fixtures = stageFixtures();
  const name = "risa/split-song/fixed-3s/pins";
  const pulls = [100, 37, 250]; // ms: the default, one no block length divides, and one longer than the hold gestures
  const rendered: Rendered[] = [];
  for (const pullMs of pulls) rendered.push(await renderCase(fixtures, caseNamed(name), `pull${pullMs}`, pullMs));
  expect(rendered[0].files.some((f) => f.sounds), `${name} sounds`).toBe(true);
  const files = (r: Rendered) => r.files.map((f) => `${f.suffix} ${f.hash} ${f.size}`);
  for (let k = 1; k < rendered.length; k++)
    expect(files(rendered[k]), `${name} pulled at ${pulls[k]} ms`).toEqual(files(rendered[0]));
});
