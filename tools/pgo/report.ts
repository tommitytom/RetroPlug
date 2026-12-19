// The PGO speed table (docs/handheld-perf-design.md section 6): the training workload's own scenarios, run on the
// plain build and on the profile build, side by side. A scenario that got slower is flagged, because a profile that
// saw only part of the core's paths can cost another path time; the held-out LSDj song (`/held-out`), which the
// profile never trained on, is the row that shows it.
//
//   node tools/build-session.js tools/pgo/report.ts <build-dir>/pgo-report.js
//   <build-dir>/bin/retroplug-cli <build-dir>/pgo-report.js <off.log> <use.log>
//
// It exits 1 if the two builds rendered different PCM for any scenario (PGO must change speed only, never output), or
// if a scenario is in one log and not the other. A slower scenario is printed and flagged but does not fail the run
// (that is a corpus question a human reads).

import { hostArgs, runSession } from "retroplug-cli";
import type { Session } from "retroplug-cli";

/** Below this a difference is this box's scheduler noise (measured on a repeated off-against-off run), not a slower
 *  core. Above it, it is worth a line in the record. */
const REGRESSION = 0.03;

interface Row {
  scenario: string;
  weight: number;
  audioMs: number;
  xrt: number;
  hash: string;
}

function utf8(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

function read(s: Session, path: string): Map<string, Row> {
  const bytes = s.backend.readFile(path);
  if (bytes == null) throw new Error(`cannot read ${path}`);
  const rows = new Map<string, Row>();
  for (const line of utf8(bytes).split("\n")) {
    if (!line.startsWith("PGO {")) continue;
    const r = JSON.parse(line.slice(4)) as Row;
    rows.set(r.scenario, r);
  }
  if (rows.size === 0) throw new Error(`${path} holds no 'PGO {' line: was the workload run with RP_PGO_MEASURE=1?`);
  return rows;
}

/** The audio-weighted xRT over a set of rows: the configuration's own total, not the mean of its scenarios' means.
 *  `weight` is the corpus weight (2 handheld, 1 exact), never the measurement repeat count. */
function weighted(rows: Row[]): number {
  let audio = 0;
  let wall = 0;
  for (const r of rows) {
    const weight = Math.max(1, r.weight);
    audio += r.audioMs * weight;
    wall += (r.audioMs / r.xrt) * weight;
  }
  return wall > 0 ? audio / wall : 0;
}

runSession((s) => {
  const [before, after] = hostArgs();
  if (!before || !after) {
    throw new Error("usage: <build-dir>/bin/retroplug-cli <build-dir>/pgo-report.js <off.log> <use.log>");
  }
  const off = read(s, before);
  const use = read(s, after);

  const names = [...new Set([...off.keys(), ...use.keys()])].sort();
  const width = names.reduce((w, n) => Math.max(w, n.length), "scenario".length);
  const num = (x: number | undefined): string => (x === undefined ? "    n/a" : x.toFixed(2).padStart(7));
  const pct = (delta: number): string => `${delta >= 0 ? "+" : ""}${(delta * 100).toFixed(1)}%`.padStart(8);

  console.log(`${"scenario".padEnd(width)}     off     use   change`);
  console.log(`${"-".repeat(width)}  ------  ------  -------`);
  const slowed: string[] = [];
  const faster: string[] = [];
  const changed: string[] = [];
  const missing: string[] = [];
  const rowsOff: Row[] = [];
  const rowsUse: Row[] = [];
  for (const name of names) {
    const a = off.get(name);
    const b = use.get(name);
    if (a) rowsOff.push(a);
    if (b) rowsUse.push(b);
    if (!a || !b) {
      // A scenario one build ran and the other did not (a skip, a crash mid-run, a filter) has no comparison, so it
      // fails like a moved hash: a missing row must not read as a pass.
      console.log(`${name.padEnd(width)}  ${num(a?.xrt)}  ${num(b?.xrt)}        -`);
      missing.push(`${name}: only in ${a ? "off" : "use"}`);
      continue;
    }
    const delta = b.xrt / a.xrt - 1;
    console.log(`${name.padEnd(width)}  ${num(a.xrt)}  ${num(b.xrt)}  ${pct(delta)}`);
    if (delta < -REGRESSION) slowed.push(`${name} (${pct(delta)})`);
    if (delta > REGRESSION) faster.push(name);
    if (a.hash !== b.hash) changed.push(`${name}: ${a.hash} != ${b.hash}`);
  }
  console.log(`${"-".repeat(width)}  ------  ------  -------`);
  const a = weighted(rowsOff);
  const b = weighted(rowsUse);
  console.log(`${"weighted total".padEnd(width)}  ${num(a)}  ${num(b)}  ${a > 0 ? pct(b / a - 1) : "       -"}`);
  console.log(`${faster.length} scenarios faster, ${slowed.length} slower (beyond ${(REGRESSION * 100).toFixed(0)}%)`);
  for (const line of slowed) console.log(`SLOWER ${line}`);
  if (slowed.length > 0) {
    console.log("A slower scenario is a profile that does not cover its code: widen the corpus there.");
  }
  for (const line of missing) console.log(`MISSING ${line}`);
  for (const line of changed) console.log(`CHANGED ${line}`);
  if (changed.length > 0) {
    throw new Error(`PGO changed the audio in ${changed.length} scenario(s); it must change speed only`);
  }
  if (missing.length > 0) {
    throw new Error(`${missing.length} scenario(s) ran in only one build; the two logs must cover the same scenarios`);
  }
});
