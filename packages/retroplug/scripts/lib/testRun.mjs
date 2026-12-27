// What the three TypeScript test runners (run-tests, run-native-tests, run-ui-tests) share outside the pool: finding
// the test files, narrowing them by the slug filter, turning one child's output into a verdict, and the ending (the
// failure list, the passed and SKIPPED lines, the skip ratchet). A runner keeps what is its own: its bundle, its
// environment and the host it runs on.
import { readdirSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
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

/** The slug predicate for a runner's filter: a slug in slash ("recent/store") or dash ("recent-store") form, or a
 *  directory prefix of either; no filter matches everything. */
export function makeFilter(filter) {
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
