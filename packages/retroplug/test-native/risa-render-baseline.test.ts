// risa's rows of the render baseline (render-baseline.test.ts holds the rest): every case of risa-render-cases.ts
// rendered as an engine job and held to test-native/golden/risa-render-baseline.json, under the same rules as the
// baseline's (its header): the length and the sizes on every host, the hashes only on `linux-x64-gnu13`, a case that
// sounds, and two renders that agree where the hashes are not compared. It also holds render-chunks' risa case (a
// fixed-length split render writes the same pins at every pull). A cart file: it leaves with risa.
//
// The cases need risa's ROM and its battery from the fixture tree (RETROPLUG_RESOURCES_DIR) and SKIP without them, so
// this baseline is held only on a run with the fixtures and RP_FAIL_ON_SKIP=1. RP_RENDER_GOLDEN_UPDATE=1 re-records
// the golden, refused anywhere but the target.
import { test, expect, skip } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { createAudioDriver } from "../src/audioDriver";
import { renderCase, type Rendered, type RenderSpec } from "./render-cases";
import { RISA_CASES, missingRisaFixture, risaCaseNamed, writeRisaScratch } from "./risa-render-cases";

declare const __RISA_RENDER_GOLDEN__: string;
declare const tjs: { env: Record<string, string> };

const be = createRealBackend();
const audio = createAudioDriver(); // the offline poll's wait: this host has no UI tick

const BASELINE_TARGET = "linux-x64-gnu13";
const UPDATE = tjs.env.RP_RENDER_GOLDEN_UPDATE === "1";
const REQUIRE_TARGET = tjs.env.RP_RENDER_GOLDEN_REQUIRE_TARGET === "1";

const SCRATCH = `${be.configDir()}/risa-render-baseline`;
writeRisaScratch(be, SCRATCH);

interface CaseGolden {
  ms: number;
  files: { file: string; hash: string; size: number }[];
}
interface Golden {
  target: string;
  cases: Record<string, CaseGolden>;
}

function readGolden(): Golden {
  const bytes = be.readFile(__RISA_RENDER_GOLDEN__);
  if (!bytes)
    throw new Error(
      `cannot read ${__RISA_RENDER_GOLDEN__}; record it with RP_RENDER_GOLDEN_UPDATE=1 on ${BASELINE_TARGET}`,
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
  expect(new Set(RISA_CASES.map((c) => c.name)).size).toBe(RISA_CASES.length);
  if (UPDATE) return;
  const golden = readGolden();
  expect(golden.target).toBe(BASELINE_TARGET);
  expect(RISA_CASES.map((c) => c.name).sort()).toEqual(Object.keys(golden.cases).sort());
});

test("risa renders to the files the golden records", async () => {
  const missing = missingRisaFixture(be);
  if (missing) skip(`risa-render-baseline: ${missing}`);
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
  const first = await Promise.all(RISA_CASES.map((c) => renderCase(be, c, SCRATCH, "a")));
  const second =
    UPDATE || !onTarget ? await Promise.all(RISA_CASES.map((c) => renderCase(be, c, SCRATCH, "b"))) : null;
  const golden = UPDATE ? null : readGolden();
  const recorded: Record<string, CaseGolden> = {};
  RISA_CASES.forEach((c, k) => {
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
    expect(be.writeFileAtomic(__RISA_RENDER_GOLDEN__, text), `write ${__RISA_RENDER_GOLDEN__}`).toBe(true);
    console.log(`# recorded ${RISA_CASES.length} risa renders to ${__RISA_RENDER_GOLDEN__}`);
  }
  console.log(
    `# ${RISA_CASES.length} risa renders ` +
      (UPDATE ? "recorded" : onTarget ? "match the golden's hashes" : `agree with themselves on ${host}`),
  );
});

// A render's bytes do not depend on how much audio each pull asks for (render-chunks.test.ts holds why): risa's split
// render, its three gestures pressed, writes the same pins at every pull.
test("a fixed-length risa split render (its three gestures pressed) writes the same pins at every pull", async () => {
  const missing = missingRisaFixture(be);
  if (missing) skip(`risa-render-baseline: ${missing}`);
  const name = "risa/blumarbl/fixed-3s/pins";
  const pulls = [100, 37, 250]; // ms: the default, one no block length divides, and one longer than the hold gestures
  const rendered = await Promise.all(
    pulls.map((pullMs) => renderCase(be, risaCaseNamed(name), SCRATCH, `pull${pullMs}`, { pullMs })),
  );
  for (const r of rendered) expect(r.result.status, `${name}: ${r.result.message}`).toBe("done");
  expect(rendered[0].files.some((f) => f.sounds), `${name} sounds`).toBe(true);
  const files = (r: Rendered) => r.files.map((f) => `${f.suffix} ${f.hash} ${f.size}`);
  for (let k = 1; k < rendered.length; k++)
    expect(files(rendered[k]), `${name} pulled at ${pulls[k]} ms`).toEqual(files(rendered[0]));
});
