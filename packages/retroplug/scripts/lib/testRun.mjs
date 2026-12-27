// What the TypeScript test runners share outside the pool. run-tests, run-native-tests and run-ui-tests take the test
// discovery, the slug filter, one child's output as a verdict, the ending (the failure list, the passed and SKIPPED
// lines, the skip ratchet), the run's mode and host binary, and the pack environment scrub; run-plugin-tests takes only
// the scrub. A runner keeps what is its own: its bundle, the rest of its environment and what it runs.
import { readdirSync, existsSync } from "node:fs";
import { join, relative, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { flush, parseTap } from "./testPool.mjs";
import { checkSkipBaseline } from "./skipBaseline.mjs";

/** Every `*.test.ts` under `root` (none when `root` does not exist) as `{ file, slug }`: the slug is the path under
 *  `root` without the suffix, in slash form, after `prefix`. */
export function discover(root, prefix = "") {
  const out = [];
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.name.endsWith(".test.ts")) out.push(p);
    }
  };
  walk(root);
  return out.map((file) => ({
    file,
    slug: prefix + relative(root, file).replace(/\.test\.ts$/, "").split(/[\\/]/).join("/"),
  }));
}

/** Exits 1 naming a slug of `table` (a tree's _files.mjs `FILES`) that has no test file in `all`, the tree's files
 *  from `discover`: a record for a renamed or deleted file would otherwise never apply. `tree` names the directory. */
export function checkFileTable(table, all, tree) {
  const known = new Set(all.map((t) => t.slug));
  for (const slug of Object.keys(table)) {
    if (known.has(slug)) continue;
    console.error(`${tree}/_files.mjs names "${slug}", which has no test file under ${tree}`);
    process.exit(1);
  }
}

/** The slug predicate for a runner's filter: a slug in slash ("recent/store") or dash ("recent-store") form, or a
 *  directory prefix of either; no filter matches everything. */
function makeFilter(filter) {
  return (slug) => {
    if (!filter) return true;
    const dash = slug.replace(/\//g, "-");
    return slug === filter || dash === filter || slug.startsWith(filter + "/") || dash.startsWith(filter + "-");
  };
}

/** The files of `all` the filter selects, in slug order. Exits 1 when none is: `noun` names what was looked for
 *  ("no tests found" when there is no filter). */
export function selectTests(all, filter, noun) {
  const matches = makeFilter(filter);
  const tests = all.filter((t) => matches(t.slug)).sort((a, b) => a.slug.localeCompare(b.slug));
  if (!tests.length) {
    console.error(filter ? `no tests match "${filter}"` : noun);
    process.exit(1);
  }
  return tests;
}

/** One finished child (`run`: `{ status, output }`) as its block and its verdict: prints the labelled block, reads the
 *  TAP, names a plan problem on an otherwise clean exit. Returns `{ ok, tap }`. */
export function verdict(slug, run) {
  flush(slug, run.output);
  const tap = parseTap(run.output);
  if (run.status === 0 && !tap.ok) console.error(`# ${slug}: ${tap.problem}`);
  return { ok: run.status === 0 && tap.ok, tap };
}

/** The run's ending, after the pool: a failure list (exit 1), the passed line, the SKIPPED line, then the skip ratchet
 *  under `baselineKey` (`--update-skip-baseline` and RP_FAIL_ON_SKIP=1 are read here). `label` goes between the count
 *  and "test file(s)" ("" for none); `results` pairs with `tests` by index. */
export function finish({ label, baselineKey, tests, results, jobs, filter }) {
  const named = label ? `${label} ` : "";
  const failures = tests.filter((_, i) => results[i]?.ok !== true).map((t) => t.slug);

  if (failures.length) {
    console.error(`\n# ${failures.length}/${tests.length} ${named}test file(s) FAILED: ${failures.join(", ")}`);
    process.exit(1);
  }
  const skipped = tests
    .map((t, i) => ({ slug: t.slug, n: results[i]?.tap.skip ?? 0 }))
    .filter((x) => x.n > 0);
  const skipTotal = skipped.reduce((a, x) => a + x.n, 0);
  console.error(`\n# ${tests.length} ${named}test file(s) passed (jobs=${jobs})`);
  if (skipped.length)
    console.error(
      `#   ${skipTotal} case(s) SKIPPED in ${skipped.length} file(s): ` +
        skipped.map((x) => `${x.slug}(${x.n})`).join(", "),
    );

  // The ratchet. A filtered run has no reading for the files it did not execute, so it cannot judge the
  // baseline and does not try.
  const baseline = checkSkipBaseline(
    baselineKey,
    tests.map((t, i) => ({ slug: t.slug, skip: results[i]?.tap.skip ?? 0, total: results[i]?.tap.plan ?? 0 })),
    {
      filtered: filter !== undefined,
      update: process.argv.slice(2).includes("--update-skip-baseline"),
      strict: process.env.RP_FAIL_ON_SKIP === "1",
    },
  );
  for (const line of baseline.lines) console.error(line);
  if (!baseline.ok) process.exit(1);
}

/** The run's mode: `modes.packs` when `argv` holds `--packs`, else `modes.default` (each a record with `target`,
 *  `hostEnv` and whatever else the runner keeps per mode). Returns `{ isPacks, mode }`. */
export function packMode(argv, modes) {
  const isPacks = argv.includes("--packs");
  return { isPacks, mode: isPacks ? modes.packs : modes.default };
}

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");

/** The mode's host binary: its `hostEnv` variable, else `build/bin/<target>`. Exits 1 naming the build command when it
 *  is missing; `label` (default the target) names it there and `what` is the noun in "set <hostEnv> to a <what>". */
export function resolveHost(mode, { what, label = mode.target }) {
  const host =
    process.env[mode.hostEnv] || join(REPO, "build/bin", mode.target + (process.platform === "win32" ? ".exe" : ""));
  if (!existsSync(host)) {
    console.error(
      `${label} not found: ${host}\n` +
        `build it once:  cmake --build build --target ${mode.target} -j$(nproc)\n` +
        `or set ${mode.hostEnv} to a ${what}.`,
    );
    process.exit(1);
  }
  return host;
}

/** The variables a run that meets no user's packs must not have. */
const PACK_ENV_REMOVED = ["RETROPLUG_PACK_PATH", "RETROPLUG_PACK_INDEX_KEY"];

/** The variables such a run sets: the pack folders and cache under `scratchDir`, and the pack index a missing file
 *  there (so a run never reaches the published one; a test that wants an index sets its own). `joinPath` builds those
 *  paths. */
const packEnvSet = (scratchDir, joinPath) => ({
  RETROPLUG_PACKS_DIR: joinPath(scratchDir, "packs"),
  RETROPLUG_PACKS_CACHE_DIR: joinPath(scratchDir, "packs-cache"),
  RETROPLUG_PACK_INDEX: joinPath(scratchDir, "no-index", "index.json"),
});

/** A copy of `env` that meets no user's packs: no development path and no index key, and the pack folders, cache and
 *  index under `scratchDir`. `joinPath` builds those paths (default `path.join`; a caller that keeps forward slashes
 *  passes its own). */
export function scrubPackEnv(env, scratchDir, joinPath = join) {
  const out = { ...env };
  for (const key of PACK_ENV_REMOVED) delete out[key];
  return Object.assign(out, packEnvSet(scratchDir, joinPath));
}

/** The same scrub applied to `process.env` itself, for a runner whose children inherit it. Each key is deleted from
 *  `process.env` directly, so a platform whose environment ignores case removes it whatever its spelling. */
export function scrubProcessPackEnv(scratchDir) {
  for (const key of PACK_ENV_REMOVED) delete process.env[key];
  Object.assign(process.env, packEnvSet(scratchDir, join));
}
