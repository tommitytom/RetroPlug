#!/usr/bin/env node
// Native-backend test runner. For each test-native/**/*.test.ts: bundle it with esbuild
// (same config as run-tests.mjs), then run the bundle on the retroplug-host binary
// — which exposes a REAL Backend (fs/config/codec) over globalThis[Symbol.for("plugin")].
// Each file gets a fresh temp dir as RETROPLUG_USER_CONFIG_DIR (isolated real disk), also
// injected into the bundle as __CONFIG_DIR__ so tests can assert against it. Pass/fail from
// exit code; one host process per file, run in a bounded parallel pool (default half the
// logical threads; override with --jobs N / -j N / TEST_JOBS, =1 for serial).
//
//   node scripts/run-native-tests.mjs [slugFilter] [--jobs N]
//
// Two modes, the default (no launch pack: a file in CONSOLE_FIXTURE_FILES gets its fixture packs on
// RETROPLUG_PACK_PATH) and --packs (RetroPlug's fixture console on RETROPLUG_PACK_PATH for every file, on
// retroplug-host-packs), described over MODE below.
// A file under test-native/packless/ runs in the --packs mode only, with no prelude and no RETROPLUG_PACK_PATH: it
// loads what it needs itself (loadPackNow), from the folders the runner defines as __CONSOLEFIX_PACK__, its
// siblings, and __PACKS_BUILD_DIR__.

import { readdirSync, mkdirSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve, relative } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { runPool, spawnBuffered, resolveJobs, stripRunnerFlags, flush, parseTap } from "./lib/testPool.mjs";
import { checkSkipBaseline } from "./lib/skipBaseline.mjs";
import { generate } from "./lib/packages.mjs";
import { bundleNative } from "./lib/nativeBundle.mjs";

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = resolve(PKG, "../..");
const TEST_DIR = join(PKG, "test-native");

// The two modes (docs/downloadable-packs-part2a-plan.md), each on a host that loads packs. A bundle reads its mode's
// product's generated registries, leaves the host's shared contract modules (the render set's names, zod among them)
// external so the test and a pack's halves share one instance of each, and starts with a prelude that loads the launch
// packs' halves and fails, naming why, when one of the mode's packs did not load.
//   default  retroplug-host, built from the desktop list: no launch pack; a file in CONSOLE_FIXTURE_FILES gets its
//            fixture packs on RETROPLUG_PACK_PATH.
//   --packs  retroplug-host-packs, built from the desktop list again: RetroPlug's own fixture console (consolefix)
//            on RETROPLUG_PACK_PATH for every file, so every case runs with a console that came as a pack; a packless
//            file meets a host with none.
// In both, the bundled lookup is off (RETROPLUG_NO_BUNDLED_PACKS=1): a file never meets a pack a build left beside
// the host.
const PACKS = process.argv.slice(2).includes("--packs");
const MODE = PACKS
  ? { product: "desktop", target: "retroplug-host-packs", hostEnv: "RETROPLUG_HOST_PACKS", packs: ["consolefix"] }
  : { product: "desktop", target: "retroplug-host", hostEnv: "RETROPLUG_HOST", packs: [] };
// RETROPLUG_PACKS_BUILD points the pack mode at another build's packs (tools/run-sanitizer.sh's instrumented ones), so
// an instrumented host never loads an uninstrumented pack.
const PACKS_BUILD_ROOT = process.env.RETROPLUG_PACKS_BUILD || join(REPO, "build/packs");
// RetroPlug's own fixture console (packages/native/test/packs/console-fixture), which the files that need SOME console
// pack, or a console with construct-time fields, run on in place of an outside one, and its TS-only cart pack.
const CONSOLEFIX_PACK = join(PACKS_BUILD_ROOT, "consolefix", "1.0.0");
const CONSOLEFIX_CART_PACK = join(PACKS_BUILD_ROOT, "consolefix-cart", "1.0.0");
const CONSOLEFIX_ROMS = join(REPO, "packages/native/test/packs/console-fixture/roms");
// trackfix, the fixture tracker cart on that console (console-fixture/tracker): a TS-only pack the files that ride a
// tracker load beside consolefix.
const TRACKFIX_PACK = join(PACKS_BUILD_ROOT, "trackfix", "1.0.0");
// The files that run with the fixture console on the pack path (and in the bundle's __MODE_PACKS__). The packless files
// load it themselves and take only the defines.
// Each slug maps to the packs it loads, in id names (consolefix first, though the table orders by requires.platforms).
const CONSOLE_FIXTURE_FILES = new Map([
  ["param-republish", ["consolefix"]],
  ["app-construct-edit", ["consolefix"]],
  ["stage-node-midi", ["consolefix"]],
  ["app-empty-sav", ["consolefix"]],
  ["core-counters", ["consolefix"]],
  ["insert-ring", ["consolefix"]],
  ["trackfix-boot", ["consolefix", "trackfix"]],
  ["trackfix-kit", ["consolefix", "trackfix"]],
  ["app-song-recents-trackfix", ["consolefix", "trackfix"]],
  ["trackfix-construct-carry", ["consolefix", "trackfix"]],
  ["trackfix-working-song-save", ["consolefix", "trackfix"]],
  ["project-role-union", ["consolefix", "trackfix"]],
  ["render-baseline", ["consolefix", "trackfix"]],
  ["render-chunks", ["consolefix", "trackfix"]],
  ["render-cli", ["consolefix", "trackfix"]],
]);
const FIXTURE_PACK_DIRS = { consolefix: CONSOLEFIX_PACK, trackfix: TRACKFIX_PACK };
const fixtureDirs = (slug) => (CONSOLE_FIXTURE_FILES.get(slug) ?? []).map((id) => FIXTURE_PACK_DIRS[id]);
const SEP = process.platform === "win32" ? ";" : ":";
// A file under packless/ runs in the pack mode only, with no pack on the path and no prelude: the host links no
// console beyond the Game Boy and loads nothing until the file does (docs/downloadable-packs-m3-plan.md).
const PACKLESS = "packless/";
const PACKS_BUILD_DIR = PACKS_BUILD_ROOT;
const OUT_DIR = join(PKG, PACKS ? ".native-build-packs" : ".native-build");

// The generated package registries first (src/generated, docs/modular-graph-phase-f1-design.md section 3): a test
// bundles src, which imports them, so they must exist before the first esbuild run. A fresh checkout has none.
generate({ product: MODE.product });

// The sibling resources dir (ROMs/manuals/…), overridable — mirrors the repo-wide convention.
// Injected into the bundle so a test can locate real ROMs by absolute path (native slurps them).
const RESOURCES_DIR = process.env.RETROPLUG_RESOURCES_DIR || resolve(REPO, "../resources");
// The in-repo resources dir — a few small ROMs are committed here (e.g. resources/roms/bliptoaster.nes)
// rather than in the sibling tree, so a test can reach them without the sibling being populated.
const REPO_RESOURCES_DIR = join(REPO, "resources");
// The embedded mGB synth's ROM, which the mgb package owns (its manifest's `retroplug.embed`): a case that needs the
// file reads it from the package, and a case that wants the bytes the build bakes in asks the backend for the marker.
const MGB_ROM = join(REPO, "packages/mgb/rom/mGB.gb");
// Files outside parity/ whose cores power on in a fixed state (below): the render baseline, its chunk test and the
// CLI check.
const DETERMINISTIC_FILES = new Set([
  "render-baseline",
  "render-chunks",
  "render-cli",
  "insert-ring",
]);

// The battery tools/make-sav.mjs writes for the CLI's render leg (PING:69 PONG:76, the render baseline's trackfix
// songs), written once here for render-cli to hold to the baseline's own (__TRACKFIX_RENDER_SAV__). It is scratch, gone
// at exit.
const RENDER_SAV_DIR = mkdtempSync(join(tmpdir(), "rp-render-sav-"));
process.on("exit", () => rmSync(RENDER_SAV_DIR, { recursive: true, force: true }));
const TRACKFIX_RENDER_SAV = join(RENDER_SAV_DIR, "metro.sav");
const MAKE_SAV = join(REPO, "packages/native/test/packs/console-fixture/tracker/tools/make-sav.mjs");
execFileSync(process.execPath, [MAKE_SAV, TRACKFIX_RENDER_SAV, "PING:69", "PONG:76"], { stdio: "inherit" });

const HOST =
  process.env[MODE.hostEnv] || join(REPO, "build/bin", MODE.target + (process.platform === "win32" ? ".exe" : ""));

if (!existsSync(HOST)) {
  console.error(
    `${MODE.target} not found: ${HOST}\n` +
      `build it once:  cmake --build build --target ${MODE.target} -j$(nproc)\n` +
      `or set ${MODE.hostEnv} to a host binary.`,
  );
  process.exit(1);
}
// The build folder the pack root is in, for the hint below (build, or an instrumented tree).
const buildName = relative(REPO, dirname(PACKS_BUILD_ROOT)) || "build";

const jobs = resolveJobs();
const filter = stripRunnerFlags()[0];

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (ent.name.endsWith(".test.ts")) out.push(p);
  }
  return out;
}

function matches(slug) {
  if (!filter) return true;
  const dash = slug.replace(/\//g, "-");
  return slug === filter || dash === filter || slug.startsWith(filter + "/") || dash.startsWith(filter + "-");
}

const tests = walk(TEST_DIR)
  .map((file) => ({ file, slug: relative(TEST_DIR, file).replace(/\.test\.ts$/, "").split(/[\\/]/).join("/") }))
  .filter((t) => PACKS || !t.slug.startsWith(PACKLESS))
  .filter((t) => matches(t.slug))
  .sort((a, b) => a.slug.localeCompare(b.slug));

if (!tests.length) {
  console.error(filter ? `no tests match "${filter}"` : "no native tests found");
  process.exit(1);
}

// The fixture console's packs are needed by the pack mode (every file loads the console) and by the files that load
// them in the default mode; a default-mode run of other files (tools/run-profile.sh) needs none built.
if (PACKS || tests.some((t) => CONSOLE_FIXTURE_FILES.has(t.slug))) {
  const needsTrackfix = tests.some((t) => CONSOLE_FIXTURE_FILES.get(t.slug)?.includes("trackfix"));
  for (const dir of [CONSOLEFIX_PACK, CONSOLEFIX_CART_PACK, ...(needsTrackfix ? [TRACKFIX_PACK] : [])]) {
    if (!existsSync(join(dir, "pack.json"))) {
      console.error(
        `the fixture console pack is not built: ${dir}\n` +
          `build it:  cmake --build ${buildName} --target retroplug-consolefix-pack ` +
          "retroplug-consolefix-cart-pack retroplug-trackfix-pack -j$(nproc)",
      );
      process.exit(1);
    }
  }
}

async function runOne({ file, slug }) {
  const outFile = join(OUT_DIR, `${slug}.js`);
  mkdirSync(dirname(outFile), { recursive: true });
  // Forward slashes so the injected __CONFIG_DIR__ matches the native backend's
  // path convention (it canonicalizes stored paths to '/'). On Windows mkdtempSync
  // yields backslashes; both node fs and the native host accept '/' there. No-op
  // elsewhere. Without this, path round-trip assertions mismatch on Windows.
  const cfgDir = mkdtempSync(join(tmpdir(), "rp-")).replaceAll("\\", "/");
  const packless = PACKS && slug.startsWith(PACKLESS);
  const fixtureIds = CONSOLE_FIXTURE_FILES.get(slug) ?? [];

  try {
    await bundleNative({
      file,
      outFile,
      product: MODE.product,
      modePacks: [...new Set([...MODE.packs, ...fixtureIds])],
      prelude: !packless,
      sourcefile: `${slug}.packs-entry.js`,
      defines: {
        __CONFIG_DIR__: JSON.stringify(cfgDir),
        __RESOURCES_DIR__: JSON.stringify(RESOURCES_DIR),
        __REPO_RESOURCES_DIR__: JSON.stringify(REPO_RESOURCES_DIR),
        __MGB_ROM__: JSON.stringify(MGB_ROM),
        // The pack folders a packless file loads from (test-native/packless).
        __CONSOLEFIX_PACK__: JSON.stringify(CONSOLEFIX_PACK.replaceAll("\\", "/")),
        __TRACKFIX_PACK__: JSON.stringify(TRACKFIX_PACK.replaceAll("\\", "/")),
        __CONSOLEFIX_CART_PACK__: JSON.stringify(CONSOLEFIX_CART_PACK.replaceAll("\\", "/")),
        __CONSOLEFIX_ROMS__: JSON.stringify(CONSOLEFIX_ROMS.replaceAll("\\", "/")),
        __PACKS_BUILD_DIR__: JSON.stringify(PACKS_BUILD_DIR.replaceAll("\\", "/")),
        // The parity suite's baselines live beside its cases; a recording re-runs its own bundle per case.
        __PARITY_DIR__: JSON.stringify(join(TEST_DIR, "parity").replaceAll("\\", "/")),
        __SELF_BUNDLE__: JSON.stringify(outFile.replaceAll("\\", "/")),
        // The kit compiler's byte baseline, the one record it is held to: kit-baseline.test.ts reads it and, under
        // RP_KIT_GOLDEN_UPDATE=1, records it.
        __KIT_GOLDEN__: JSON.stringify(
          join(REPO, "packages/native/test/audio/golden/kit-baseline.json").replaceAll("\\", "/"),
        ),
        // The edge banks kit-compile.test.ts holds the compiler to, recorded beside the baseline under its rules.
        __KIT_EDGES_GOLDEN__: JSON.stringify(
          join(REPO, "packages/native/test/audio/golden/kit-edges.json").replaceAll("\\", "/"),
        ),
        // The render baseline, the WAVs engine jobs write (render-baseline.test.ts reads it and, under
        // RP_RENDER_GOLDEN_UPDATE=1, records it).
        __RENDER_GOLDEN__: JSON.stringify(join(TEST_DIR, "golden/render-baseline.json").replaceAll("\\", "/")),
        // The battery tools/make-sav.mjs writes for the CLI's render leg (run once, above), which render-cli holds to
        // the baseline's trackfix battery.
        __TRACKFIX_RENDER_SAV__: JSON.stringify(TRACKFIX_RENDER_SAV.replaceAll("\\", "/")),
      },
    });
  } catch (e) {
    flush(`BUILD FAILED: ${slug}`, `${e?.message ?? e}`);
    rmSync(cfgDir, { recursive: true, force: true });
    return false;
  }

  // The parity suite and the render baseline hash exact output, so their cores power on in a fixed state
  // (util/Determinism.hpp): the process's, so an engine job's own Engine too. Every other file keeps the random
  // power-on the app has.
  // The Launchpad facet's cross-process claim goes here rather than to a scratch of the host's own pid, so a file can
  // start a SECOND host on the SAME directory and see the refusal (test-native/launchpad-devices.test.ts). One directory
  // per file, as the config dir is: files run in parallel.
  const env = {
    ...process.env,
    RETROPLUG_USER_CONFIG_DIR: cfgDir,
    RETROPLUG_LAUNCHPAD_CLAIM_DIR: `${cfgDir}/launchpad-claim`,
  };
  if (slug.startsWith("parity/") || DETERMINISTIC_FILES.has(slug)) env.RETROPLUG_DETERMINISTIC = "1";
  else delete env.RETROPLUG_DETERMINISTIC;
  env.RETROPLUG_PACKS_DIR = `${cfgDir}/packs`;
  env.RETROPLUG_PACKS_CACHE_DIR = `${cfgDir}/packs-cache`;
  delete env.RETROPLUG_PACK_INDEX;
  delete env.RETROPLUG_PACK_INDEX_KEY;
  // A missing file, not the published index: no test reaches the network. A test that wants an index sets its own.
  env.RETROPLUG_PACK_INDEX = `${cfgDir}/no-index/index.json`;
  // The bundled lookup is off in both modes: a file meets only the packs its mode and its own entry put on the path.
  env.RETROPLUG_NO_BUNDLED_PACKS = "1";
  const packPath = packless ? [] : [...new Set([...(PACKS ? [CONSOLEFIX_PACK] : []), ...fixtureDirs(slug)])];
  if (packPath.length) env.RETROPLUG_PACK_PATH = packPath.join(SEP);
  else delete env.RETROPLUG_PACK_PATH;
  const run = await spawnBuffered(HOST, [outFile], { cwd: PKG, env });
  flush(slug, run.output);
  rmSync(cfgDir, { recursive: true, force: true });
  const tap = parseTap(run.output);
  if (run.status === 0 && !tap.ok) console.error(`# ${slug}: ${tap.problem}`);
  return { ok: run.status === 0 && tap.ok, tap };
}

const results = await runPool(tests, runOne, {
  jobs,
  timings: { file: join(PKG, `.test-timings/${PACKS ? "native-packs" : "native"}.json`), key: (t) => t.slug },
});
const failures = tests.filter((_, i) => results[i]?.ok !== true).map((t) => t.slug);

if (failures.length) {
  console.error(`\n# ${failures.length}/${tests.length} native${PACKS ? " (packs)" : ""} test file(s) FAILED: ${failures.join(", ")}`);
  process.exit(1);
}
const skipped = tests
  .map((t, i) => ({ slug: t.slug, n: results[i]?.tap.skip ?? 0 }))
  .filter((x) => x.n > 0);
const skipTotal = skipped.reduce((a, x) => a + x.n, 0);
console.error(`\n# ${tests.length} native${PACKS ? " (packs)" : ""} test file(s) passed (jobs=${jobs})`);
if (skipped.length)
  console.error(
    `#   ${skipTotal} case(s) SKIPPED in ${skipped.length} file(s): ` +
      skipped.map((x) => `${x.slug}(${x.n})`).join(", "),
  );

// The ratchet. A filtered run has no reading for the files it did not execute, so it cannot judge the
// baseline and does not try.
const baseline = checkSkipBaseline(
  PACKS ? "native-packs" : "native",
  tests.map((t, i) => ({ slug: t.slug, skip: results[i]?.tap.skip ?? 0, total: results[i]?.tap.plan ?? 0 })),
  {
    filtered: filter !== undefined,
    update: process.argv.slice(2).includes("--update-skip-baseline"),
    strict: process.env.RP_FAIL_ON_SKIP === "1",
  },
);
for (const line of baseline.lines) console.error(line);
if (!baseline.ok) process.exit(1);
