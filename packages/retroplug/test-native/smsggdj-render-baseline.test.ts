// smsggdj's rows of the render baseline (render-baseline.test.ts holds the rest): every case of smsggdj-render-cases.ts
// rendered as an engine job and held to test-native/golden/smsggdj-render-baseline.json, under the same rules as the
// baseline's (its header): the length and the sizes on every host, the hashes only on `linux-x64-gnu13`, a case that
// sounds, and two renders that agree where the hashes are not compared. It also holds render-chunks' two smsggdj cases
// (a host-synced render and a fixed-length one write the same file at every pull). A cart file: it leaves with smsggdj.
//
// The records are the ones render-baseline.json held for these cases before they moved here (58ca24aa7^), byte for
// byte. The cases need only the repo's own ROMs, so they run on CI. RP_RENDER_GOLDEN_UPDATE=1 re-records the golden,
// refused anywhere but the target.
import { test, expect, skip } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { createAudioDriver } from "../src/audioDriver";
import { renderCase, type Rendered, type RenderSpec } from "./render-cases";
import { SMSGGDJ_CASES, missingSmsggdjRoms, smsggdjCaseNamed, writeSmsggdjScratch } from "./smsggdj-render-cases";

declare const __SMSGGDJ_RENDER_GOLDEN__: string;
declare const tjs: { env: Record<string, string> };

const be = createRealBackend();
const audio = createAudioDriver(); // the offline poll's wait: this host has no UI tick

const BASELINE_TARGET = "linux-x64-gnu13";
const UPDATE = tjs.env.RP_RENDER_GOLDEN_UPDATE === "1";
const REQUIRE_TARGET = tjs.env.RP_RENDER_GOLDEN_REQUIRE_TARGET === "1";

const SCRATCH = `${be.configDir()}/smsggdj-render-baseline`;
writeSmsggdjScratch(be, SCRATCH);

interface CaseGolden {
  ms: number;
  files: { file: string; hash: string; size: number }[];
}
interface Golden {
  target: string;
  cases: Record<string, CaseGolden>;
}

function readGolden(): Golden {
  const bytes = be.readFile(__SMSGGDJ_RENDER_GOLDEN__);
  if (!bytes)
    throw new Error(
      `cannot read ${__SMSGGDJ_RENDER_GOLDEN__}; record it with RP_RENDER_GOLDEN_UPDATE=1 on ${BASELINE_TARGET}`,
    );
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

const record = (r: Rendered): CaseGolden => ({
  ms: r.result.renderedMs,
  files: r.files.map((f) => ({ file: f.suffix, hash: f.hash, size: f.size })),
});

function checkRendered(c: RenderSpec, r: Rendered): void {
  expect(r.result.status, `${c.name}: ${r.result.message}`).toBe("done");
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
  expect(new Set(SMSGGDJ_CASES.map((c) => c.name)).size).toBe(SMSGGDJ_CASES.length);
  if (UPDATE) return;
  const golden = readGolden();
  expect(golden.target).toBe(BASELINE_TARGET);
  expect(SMSGGDJ_CASES.map((c) => c.name).sort()).toEqual(Object.keys(golden.cases).sort());
});

test("smsggdj renders to the files the golden records", async () => {
  const missing = missingSmsggdjRoms(be);
  if (missing) skip(`smsggdj-render-baseline: ${missing}`);
  const host = audio.buildTarget();
  const onTarget = host === BASELINE_TARGET;
  if (UPDATE && !onTarget)
    throw new Error(
      `a recording only happens on ${BASELINE_TARGET}, and this host is ${host}; ` +
        "a digest recorded here would be a fallback, not the baseline",
    );
  if (!UPDATE && REQUIRE_TARGET && !onTarget)
    throw new Error(
      `this host is ${host} but the baseline was recorded on ${BASELINE_TARGET}, so exact bytes would not be compared`,
    );
  const first = await Promise.all(SMSGGDJ_CASES.map((c) => renderCase(be, c, SCRATCH, "a")));
  const second =
    UPDATE || !onTarget ? await Promise.all(SMSGGDJ_CASES.map((c) => renderCase(be, c, SCRATCH, "b"))) : null;
  const golden = UPDATE ? null : readGolden();
  const recorded: Record<string, CaseGolden> = {};
  SMSGGDJ_CASES.forEach((c, k) => {
    const r = first[k];
    checkRendered(c, r);
    if (second) expect(record(second[k]), `${c.name} renders twice to the same files`).toEqual(record(r));
    if (UPDATE) {
      recorded[c.name] = record(r);
      return;
    }
    const expected = golden!.cases[c.name];
    expect(expected !== undefined, `${c.name} is in the golden`).toBe(true);
    expect(r.result.renderedMs, `${c.name}'s length`).toBe(expected.ms);
    expect(
      r.files.map((f) => f.size),
      `${c.name}'s sizes`,
    ).toEqual(expected.files.map((f) => f.size));
    if (onTarget)
      expect(
        r.files.map((f) => f.hash),
        `${c.name}'s hashes`,
      ).toEqual(expected.files.map((f) => f.hash));
  });
  if (UPDATE) {
    const text = new TextEncoder().encode(goldenText({ target: BASELINE_TARGET, cases: recorded }));
    expect(be.writeFileAtomic(__SMSGGDJ_RENDER_GOLDEN__, text), `write ${__SMSGGDJ_RENDER_GOLDEN__}`).toBe(true);
    console.log(`# recorded ${SMSGGDJ_CASES.length} smsggdj renders to ${__SMSGGDJ_RENDER_GOLDEN__}`);
  }
  console.log(
    `# ${SMSGGDJ_CASES.length} smsggdj renders ` +
      (UPDATE ? "recorded" : onTarget ? "match the golden's hashes" : `agree with themselves on ${host}`),
  );
});

// A render's bytes do not depend on how much audio each pull asks for (render-chunks.test.ts holds why). The
// host-synced render is the one whose samples would follow the pull with exact blocks: its sync node turns the running
// transport into the cart's clock block by block.
const PULLS = [100, 37, 250]; // ms: the default, one no block length divides, and one longer than the hold gestures

const atPulls = (name: string, pulls: number[]): Promise<Rendered[]> =>
  Promise.all(pulls.map((pullMs) => renderCase(be, smsggdjCaseNamed(name), SCRATCH, `pull${pullMs}`, { pullMs })));

function sameFiles(name: string, rendered: Rendered[]): void {
  for (const r of rendered) expect(r.result.status, `${name}: ${r.result.message}`).toBe("done");
  expect(rendered[0].files.some((f) => f.sounds), `${name} sounds`).toBe(true);
  const files = (r: Rendered) => r.files.map((f) => `${f.suffix} ${f.hash} ${f.size}`);
  for (let k = 1; k < rendered.length; k++)
    expect(files(rendered[k]), `${name} pulled at ${PULLS[k]} ms`).toEqual(files(rendered[0]));
}

test("a host-synced smsggdj render writes the same file at every pull", async () => {
  const missing = missingSmsggdjRoms(be);
  if (missing) skip(`smsggdj-render-baseline: ${missing}`);
  const name = "smsggdj/sms/sync-in24/transport-120bpm";
  sameFiles(name, await atPulls(name, PULLS));
});

test("a fixed-length smsggdj render (its song loaded and played) writes the same file at every pull", async () => {
  const missing = missingSmsggdjRoms(be);
  if (missing) skip(`smsggdj-render-baseline: ${missing}`);
  const name = "smsggdj/sms/index-0/mix";
  sameFiles(name, await atPulls(name, PULLS));
});
