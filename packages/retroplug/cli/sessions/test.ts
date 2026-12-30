// `retroplug-cli test <dir>` - strip and run a directory of TypeScript test files.
//
// This is what lets a consumer repo (BlipToaster) use the CLI as its whole test harness with nothing
// installed: no Node, no npm, no esbuild, no node_modules. The kit is the binary and the tests. The SDK
// is no file: the binary registers it as the module `retroplug-cli`, which a test imports by that bare
// specifier, and only its `.d.ts` is written, into the `sdk/` directory beside the test directory and only
// when a test imports the SDK, for an editor and tsc (../sdkAssets).
//
// Two things make it work, both pre-existing:
//   * The CLI's txiki runtime resolves `import` off disk at runtime, so tests need no bundling; they
//     just have to be JavaScript.
//   * Consumer tests already use explicit `.js` specifiers ("./helper.js"),
//     so stripping `X.ts` -> `X.js` at the same directory DEPTH needs no specifier rewriting. See
//     buildDirFor in ../tsStrip.
//
// Each test file runs in its OWN PROCESS, which is required rather than tidy: the TAP harness calls
// tjs.exit when a file finishes, its module-level case list is shared once the SDK resolves to a single
// module, and the native Engine is per-process, so systems loaded by one file would leak into the next.
//
// That isolation is also what makes the suite embarrassingly parallel, so files run in a bounded pool
// (default half the logical cores; --jobs N / -j N, or RP_TEST_JOBS). A consumer's suite is emulator
// work - each file boots a core and renders seconds of audio - so this is the difference between a
// coffee break and a few seconds. Under concurrency each child's output is BUFFERED and flushed as one
// labelled block on completion; several children writing a terminal at once would shred the TAP. At
// --jobs 1 the children inherit stdio exactly as they always did, so a single file being debugged still
// streams live.
//
// A test file's session has no bound of its own (its harness holds it open until it reports), so the bound is here:
// a child still running after --timeout seconds is killed and its file fails.

import { keepAlive, exitProcess } from "../session";
import type { Session } from "../session";
import type { CliTool } from "../tools";
import { buildTsDir, resolveBuildDir } from "../tsStrip";
import { spawnSessionTimed, spawnSessionCaptured } from "../childSession";
import { ensureSdk, sdkDirFor } from "../sdkAssets";

declare const tjs: { tmpDir: string; env: Record<string, string>; system: { cpus: unknown[] } };

export interface TestArgs {
  dir: string;
  /** Substring match on the test file name; empty runs everything. */
  filter: string;
  /** Forwarded to every test file as its first session argument (BlipToaster tests read a ROM path). */
  rom: string | null;
  /** Override the stripped-output directory (default: the source dir's sibling .rp-test-build). */
  out: string | null;
  /** Extra session arguments, after `--`, appended to every test file's argv. */
  passthrough: string[];
  /** Files to run at once. Null = not given on the argv; resolveJobs then falls back to env/default. */
  jobs: number | null;
  /** Seconds one test file may run before it is killed and failed. */
  timeout: number;
  /** Fail the run when a file skips more cases than its allowance. */
  failOnSkip: boolean;
  /** Per-file skip allowance, keyed by the test file's name without `.test.ts`; an unlisted file is allowed none. */
  allowSkip: Record<string, number>;
}

const DEFAULT_TIMEOUT_S = 600;

/** Parse `test`'s arguments. Pure, so the unit tests can cover it without a binary. */
export function parseTestArgs(args: string[]): TestArgs {
  const out: TestArgs = {
    dir: "",
    filter: "",
    rom: null,
    out: null,
    passthrough: [],
    jobs: null,
    timeout: DEFAULT_TIMEOUT_S,
    failOnSkip: false,
    allowSkip: {},
  };
  const dashDash = args.indexOf("--");
  const head = dashDash < 0 ? args : args.slice(0, dashDash);
  out.passthrough = dashDash < 0 ? [] : args.slice(dashDash + 1);

  const positional: string[] = [];
  for (let i = 0; i < head.length; i++) {
    const a = head[i];
    if (a === "--rom") out.rom = head[++i] ?? null;
    else if (a === "--out") out.out = head[++i] ?? null;
    else if (a === "--fail-on-skip") out.failOnSkip = true;
    else if (a === "--timeout") out.timeout = parseTimeout(head[++i]);
    else if (a.startsWith("--timeout=")) out.timeout = parseTimeout(a.slice("--timeout=".length));
    else if (a === "--allow-skip") parseAllowance(out.allowSkip, head[++i]);
    else if (a.startsWith("--allow-skip=")) parseAllowance(out.allowSkip, a.slice("--allow-skip=".length));
    else if (a === "--jobs" || a === "-j") out.jobs = parseJobs(head[++i]);
    else if (a.startsWith("--jobs=")) out.jobs = parseJobs(a.slice("--jobs=".length));
    else if (a.startsWith("-j") && a.length > 2) out.jobs = parseJobs(a.slice(2));
    else positional.push(a);
  }
  out.dir = positional[0] ?? "";
  out.filter = positional[1] ?? "";
  return out;
}

/** One `--allow-skip <file>=<n>`: a usage error (a throw) for anything but a name and a count of 0 or more. */
function parseAllowance(into: Record<string, number>, raw: string | undefined): void {
  const m = raw === undefined ? null : /^(.+)=(\d+)$/.exec(raw);
  if (!m) {
    const got = raw === undefined ? "nothing" : raw;
    throw new Error(`--allow-skip expects <file>=<count> with a count of 0 or more, got ${got}`);
  }
  into[m[1]] = Number.parseInt(m[2], 10);
}

/** `--timeout <seconds>`: a usage error (a throw) for anything but a positive number. */
function parseTimeout(raw: string | undefined): number {
  const n = raw !== undefined && /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : 0;
  if (!(n > 0)) throw new Error(`--timeout expects a positive number of seconds, got ${raw ?? "nothing"}`);
  return n;
}

/** A positive integer, or null for anything else - a bad value falls back rather than running 0 files
 *  (`--jobs 0` would otherwise be a suite that silently passes by doing nothing). */
function parseJobs(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Concurrency for this run: --jobs/-j > RP_TEST_JOBS > half the logical cores (min 1). Half rather
 *  than all, to match RetroPlug's own runners and because each child is a whole emulator, not a
 *  thread. Never more than the number of files. */
export function resolveJobs(fromArgs: number | null, env: Record<string, string>, cpus: number, fileCount: number): number {
  const jobs = fromArgs ?? parseJobs(env.RP_TEST_JOBS) ?? Math.max(1, Math.floor((cpus || 1) / 2));
  return Math.max(1, Math.min(jobs, fileCount || 1));
}

/** The emitted files that are test files, in the order they should run. */
export function selectTests(emitted: string[], filter: string): string[] {
  return emitted
    .filter((f) => f.endsWith(".test.js"))
    .filter((f) => !filter || f.includes(filter))
    .sort();
}

/** Dispatch order: slowest first, from the durations the previous run recorded.
 *
 *  Alphabetical order is uncorrelated with cost, so the pool can pick up the longest file last and then
 *  run it alone while every other worker idles - the wall clock ends up bounded by WHEN the big file was
 *  reached rather than by the file itself. Slowest-first makes the floor the slowest file, which is as
 *  good as a pool of independent processes gets.
 *
 *  A file with no recorded time sorts FIRST: it is new, renamed, or this is a first run, and an
 *  unmeasured file may well be the expensive one. Ties keep alphabetical order so a run stays
 *  reproducible. Pure, so the unit tests cover it without a binary. */
export function orderLongestFirst(tests: string[], timings: Record<string, number>): string[] {
  const cost = (f: string): number => {
    const v = timings[f];
    return typeof v === "number" && Number.isFinite(v) ? v : Infinity;
  };
  return [...tests].sort((a, b) => cost(b) - cost(a) || (a < b ? -1 : a > b ? 1 : 0));
}

const help = `usage: retroplug-cli test <dir> [name-filter] [options] [-- session-args...]

Strip and run every *.test.ts in <dir>. Each file runs in its own process (a fresh Engine and a fresh
config dir), and the exit code is nonzero if any file fails, so this is a real pass/fail gate.

  <dir>             directory of *.test.ts / *.test.js files
  [name-filter]     only run files whose name contains this substring

options:
  --rom <path>      passed to every test file as its first argument
  --out <dir>       where to write stripped output (default: <dir>'s sibling .rp-test-build, or a
                    directory under the temp dir when that sibling is not writable)
  --fail-on-skip    fail the run when a file skipped more cases than it is allowed (none, unless --allow-skip)
  --allow-skip <file>=<n>
                    let <file> (its name without .test.ts) skip up to n cases under --fail-on-skip; repeatable. For
                    a case whose fixture no public repo may carry, so it skips there by design.
  --timeout <seconds>
                    kill and fail a file still running after this long (default: 600)
                    Applies to \`test\` only: a test file run directly runs until it finishes or Ctrl-C.
  --jobs N, -j N    run N files at once (default: half the logical cores; also RP_TEST_JOBS).
                    -j1 runs them one at a time and streams each child's output live.
  -- <args...>      extra arguments appended to every test file's argv

TypeScript is stripped, not compiled: only erasable syntax is supported. enum, namespace and
constructor parameter properties emit runtime code and are rejected with a file:line:col error.

example:
  retroplug-cli test tests --rom rom/build/bliptoaster.nes
  retroplug-cli test tests pulse --rom rom/build/bliptoaster.nes`;

export const testTool: CliTool = {
  name: "test",
  summary: "Strip and run a directory of TypeScript test files",
  help,
  // Spawning children and awaiting them is async, so the dispatcher must not auto-exit us; we report
  // the exit code ourselves once every file has been waited on.
  longRunning: true,
  run(s: Session, args: string[]): void {
    let opts: TestArgs;
    try {
      opts = parseTestArgs(args);
    } catch (e) {
      console.error(`retroplug-cli test: ${e instanceof Error ? e.message : String(e)}\n\n` + help);
      exitProcess(2);
      return;
    }
    if (!opts.dir) {
      console.error("retroplug-cli test: missing <dir>\n\n" + help);
      exitProcess(2);
      return;
    }

    const { outDir, fellBack } = resolveBuildDir(s.backend, opts.dir, opts.out, tjs.tmpDir);
    if (fellBack) console.error(`note: the sibling build dir is not writable; stripping into ${outDir} (override with --out)`);
    const { emitted, needsSdk } = buildTsDir(s.backend, opts.dir, outDir);

    // The binary owns the SDK: refresh it next to the tests if it is missing or stale, so the copy a
    // test imports can never lag the binary running it. Only when something actually imports it.
    if (needsSdk) ensureSdk(s.backend, sdkDirFor(opts.dir));

    const tests = selectTests(emitted, opts.filter);

    if (tests.length === 0) {
      console.error(`no tests matched in ${opts.dir}${opts.filter ? ` (filter: ${opts.filter})` : ""}`);
      exitProcess(2);
      return;
    }

    // A typo in a consumer's allowance list would otherwise just hold that file to none, or nothing at all.
    const names = new Set(selectTests(emitted, "").map((f) => f.replace(/\.test\.js$/, "")));
    const unknown = Object.keys(opts.allowSkip).filter((n) => !names.has(n));
    if (unknown.length) console.error(`note: --allow-skip names no test file in ${opts.dir}: ${unknown.join(", ")}`);
    if (!opts.failOnSkip && Object.keys(opts.allowSkip).length) {
      console.error("note: --allow-skip has no effect without --fail-on-skip");
    }

    const sessionArgs = [...(opts.rom ? [opts.rom] : []), ...opts.passthrough];

    const jobs = resolveJobs(opts.jobs, tjs.env, tjs.system.cpus.length, tests.length);

    keepAlive(); // opt into the run-until-exit pump while the children run
    void runAll(s, tests, outDir, sessionArgs, jobs, opts);
  },
};

// Per-file durations from the last run, kept inside the stripped-output dir - a derived directory this
// tool already owns and creates, so a consumer gains no tracked file. Losing it costs one unordered run.
const timingsPathFor = (outDir: string): string => `${outDir}/.timings.json`;

function loadTimings(backend: Session["backend"], outDir: string): Record<string, number> {
  const path = timingsPathFor(outDir);
  if (!backend.fileExists(path)) return {};
  try {
    const raw = backend.readFile(path);
    if (!raw) return {};
    const data: unknown = JSON.parse(new TextDecoder().decode(raw));
    return data && typeof data === "object" ? (data as Record<string, number>) : {};
  } catch {
    return {}; // a truncated or hand-edited file is a scheduling hint, not a reason to fail a suite
  }
}

/** Merge rather than replace: a filtered run measures a handful of files, and overwriting would discard
 *  every other file's time and blind the next full run's ordering. Best-effort - a read-only tree must
 *  not fail a suite that otherwise passed. */
function saveTimings(backend: Session["backend"], outDir: string, merged: Record<string, number>): void {
  try {
    backend.writeFile(timingsPathFor(outDir), new TextEncoder().encode(JSON.stringify(merged) + "\n"));
  } catch {
    /* ignore */
  }
}

/** Run one file. A fresh config dir per file so runs never cross-contaminate (mirrors what the Node
 *  runner did with mkdtemp). The child creates it on first write - writeFile makes parent dirs on
 *  demand. Serial runs inherit stdio so output streams live; parallel runs buffer and flush as a block. */
async function runOne(
  s: Session,
  file: string,
  outDir: string,
  sessionArgs: string[],
  live: boolean,
  timeout: number,
): Promise<{ code: number; skipped: number; staleResult: boolean }> {
  const name = file.replace(/\.test\.js$/, "");
  const resultFile = `${outDir}/.cfg/${name}/.rp-test-result.json`;
  const env = { RETROPLUG_USER_CONFIG_DIR: `${outDir}/.cfg/${name}`, RP_TEST_RESULT_FILE: resultFile };
  // Emptied before the spawn: a stale count from an earlier run must not be read as this one's, and the directory must
  // exist, since the child's own write (tjs.writeFile) does not make it. An empty file reads as no count.
  const cleared = s.backend.writeFile(resultFile, new Uint8Array(0));
  if (!cleared) console.error(`warning: could not clear the result file ${resultFile}; its skip count is not trusted`);

  // A timer's delay is a 32-bit count of milliseconds.
  const timeoutMs = Math.min(timeout * 1000, 0x7fffffff);
  let run: { code: number; timedOut: boolean };
  if (live) {
    console.log(`\n# ${file}`);
    run = await spawnSessionTimed(`${outDir}/${file}`, sessionArgs, env, timeoutMs);
  } else {
    const r = await spawnSessionCaptured(`${outDir}/${file}`, sessionArgs, env, timeoutMs);
    // Header and body printed together, so a block cannot be attributed to the wrong file.
    console.log(`\n# ${file}\n${r.output.endsWith("\n") ? r.output.slice(0, -1) : r.output}`);
    run = r;
  }
  if (run.timedOut) console.log(`# FAIL: ${file} timed out after ${timeout} seconds`);
  // A file that timed out fails whatever its child's exit code says.
  const code = run.timedOut ? 1 : run.code;
  // Read whatever the exit code: the file was emptied before the run, so a count in it is this run's.
  return { code, skipped: cleared ? readSkipped(s, resultFile) : 0, staleResult: !cleared };
}

/** The skip count the child's harness wrote. An empty or missing file (the file ran no harness) counts nothing. */
function readSkipped(s: Session, resultFile: string): number {
  if (!s.backend.fileExists(resultFile)) return 0;
  try {
    const raw = s.backend.readFile(resultFile);
    const n = raw ? (JSON.parse(new TextDecoder().decode(raw)) as { skipped?: unknown }).skipped : 0;
    return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

async function runAll(
  s: Session,
  tests: string[],
  outDir: string,
  sessionArgs: string[],
  jobs: number,
  opts: TestArgs,
): Promise<void> {
  const live = jobs === 1;
  const failures: string[] = [];
  const skips: Record<string, number> = {};
  const measured: Record<string, number> = {};
  const past = loadTimings(s.backend, outDir);
  // Serial runs keep the listed order: there is nothing to pack, and a predictable order is easier to
  // follow when you are watching one file at a time.
  const queue = live ? tests : orderLongestFirst(tests, past);
  let next = 0;

  // Bounded pool: `jobs` workers each pulling the next file until the list is exhausted. Files are
  // reported as they FINISH, not in list order, so a long file does not hold up everything behind it.
  async function worker(): Promise<void> {
    for (;;) {
      const i = next++;
      if (i >= queue.length) return;
      const file = queue[i];
      const started = Date.now();
      const { code, skipped, staleResult } = await runOne(s, file, outDir, sessionArgs, live, opts.timeout);
      measured[file] = Date.now() - started;
      if (code !== 0 || (staleResult && opts.failOnSkip)) failures.push(file);
      if (skipped > 0) skips[file] = skipped;
    }
  }
  await Promise.all(Array.from({ length: jobs }, () => worker()));
  saveTimings(s.backend, outDir, { ...past, ...measured });

  // Over its allowance (none when unlisted): only under --fail-on-skip does that fail the run.
  const overSkipped = opts.failOnSkip
    ? Object.keys(skips)
        .filter((f) => skips[f] > (opts.allowSkip[f.replace(/\.test\.js$/, "")] ?? 0))
        .sort()
    : [];
  const skippedTotal = Object.keys(skips).reduce((n, f) => n + skips[f], 0);

  const total = tests.length;
  const bad = failures.length > 0 || overSkipped.length > 0;
  console.log(
    `\n${bad ? "FAIL" : "PASS"}: ${total - failures.length}/${total} test file(s) ok` +
      (skippedTotal > 0 ? `, ${skippedTotal} case(s) skipped` : ""),
  );
  // Name them: with files reported in completion order, a failure is easy to scroll past.
  if (failures.length) console.log(`failed: ${failures.sort().join(", ")}`);
  if (overSkipped.length) console.log(`skipped: ${overSkipped.map((f) => `${f} (${skips[f]})`).join(", ")}`);
  exitProcess(bad ? 1 : 0);
}
