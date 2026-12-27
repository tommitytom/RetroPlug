#!/usr/bin/env node
// Native-backend test runner. For each test-native/**/*.test.ts: bundle it with esbuild
// (same config as run-tests.mjs), then run the bundle on the retroplug-host binary
// — which exposes a REAL Backend (fs/config/codec) over globalThis[Symbol.for("plugin")].
// Each file gets a fresh temp dir as RETROPLUG_USER_CONFIG_DIR (isolated real disk), also
// injected into the bundle as CONFIG_DIR (test-native/_defines.ts) so tests can assert against it. Pass/fail
// from exit code; one host process per file, run in a bounded parallel pool (default half the
// logical threads; override with --jobs N / -j N / TEST_JOBS, =1 for serial).
//
//   node scripts/run-native-tests.mjs [slugFilter] [--jobs N]
//
// Two modes, the default (no launch pack: a file with `packs` in _files.mjs gets its fixture packs on
// RETROPLUG_PACK_PATH) and --packs (RetroPlug's fixture console on RETROPLUG_PACK_PATH for every file, on
// retroplug-host-packs), described over MODE below.
// A file under test-native/packless/ runs in the --packs mode only, with no prelude and no RETROPLUG_PACK_PATH: it
// loads what it needs itself (loadPackNow), from the folders the runner defines as CONSOLEFIX_PACK, its
// siblings, and PACKS_BUILD_DIR (test-native/_defines.ts).

import { mkdirSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve, relative } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { runPool, spawnBuffered, resolveJobs, stripRunnerFlags, flush } from "./lib/testPool.mjs";
import {
  discover, selectTests, checkFileTable, verdict, finish, packMode, resolveHost, scrubPackEnv,
} from "./lib/testRun.mjs";
import { FILES } from "../test-native/_files.mjs";
import { generate } from "./lib/packages.mjs";
import { bundleNative, fixturePackDirs, nativeDefines } from "./lib/nativeBundle.mjs";

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = resolve(PKG, "../..");
const TEST_DIR = join(PKG, "test-native");

// The two modes (docs/downloadable-packs-part2-design.md), each on a host that loads packs. A bundle reads its mode's
// product's generated registries, leaves the host's shared contract modules (the render set's names, zod among them)
// external so the test and a pack's parts share one instance of each, and starts with a prelude that loads the launch
// packs' parts and fails, naming why, when one of the mode's packs did not load.
//   default  retroplug-host, built from the desktop list: no launch pack; a file with `packs` in _files.mjs gets its
//            fixture packs on RETROPLUG_PACK_PATH.
//   --packs  retroplug-host-packs, built from the desktop list again: RetroPlug's own fixture console (consolefix)
//            on RETROPLUG_PACK_PATH for every file, so every case runs with a console that came as a pack; a packless
//            file meets a host with none.
// In both, the bundled lookup is off (RETROPLUG_NO_BUNDLED_PACKS=1): a file never meets a pack a build left beside
// the host.
const { isPacks: PACKS, mode: MODE } = packMode(process.argv.slice(2), {
  packs: { product: "desktop", target: "retroplug-host-packs", hostEnv: "RETROPLUG_HOST_PACKS", packs: ["consolefix"] },
  default: { product: "desktop", target: "retroplug-host", hostEnv: "RETROPLUG_HOST", packs: [] },
});
// RETROPLUG_PACKS_BUILD points the pack mode at another build's packs (tools/run-sanitizer.sh's instrumented ones), so
// an instrumented host never loads an uninstrumented pack.
const PACKS_BUILD_ROOT = process.env.RETROPLUG_PACKS_BUILD || join(REPO, "build/packs");
// RetroPlug's own fixture console, which the files that need SOME console pack, or a console with construct-time
// fields, run on in place of an outside one, and trackfix, the tracker cart on it: a TS-only pack the files that ride
// a tracker load beside consolefix.
const { consolefix: CONSOLEFIX_PACK, consolefixCart: CONSOLEFIX_CART_PACK, trackfix: TRACKFIX_PACK } =
  fixturePackDirs(PACKS_BUILD_ROOT);
// The files that run with the fixture console on the pack path (and in the bundle's __MODE_PACKS__), and the ones whose
// cores power on in a fixed state, are the records of test-native/_files.mjs. The packless files load the console
// themselves and take only the defines.
const FIXTURE_PACK_DIRS = { consolefix: CONSOLEFIX_PACK, trackfix: TRACKFIX_PACK };
const fixtureDirs = (slug) => (FILES[slug]?.packs ?? []).map((id) => FIXTURE_PACK_DIRS[id]);
const SEP = process.platform === "win32" ? ";" : ":";
// A file under packless/ runs in the pack mode only, with no pack on the path and no prelude: the host links no
// console beyond the Game Boy and loads nothing until the file does (docs/downloadable-packs-m3-design.md).
const PACKLESS = "packless/";
const OUT_DIR = join(PKG, PACKS ? ".native-build-packs" : ".native-build");

// The generated package registries first (src/generated, docs/modular-graph-phase-f1-design.md section 3): a test
// bundles src, which imports them, so they must exist before the first esbuild run. A fresh checkout has none.
generate({ product: MODE.product });

// The sibling resources dir (ROMs/manuals/…), overridable — mirrors the repo-wide convention.
const RESOURCES_DIR = process.env.RETROPLUG_RESOURCES_DIR || resolve(REPO, "../resources");
// The battery tools/make-sav.mjs writes for the CLI's render leg (PING:69 PONG:76, the render baseline's trackfix
// songs), written once here for render-cli to hold to the baseline's own (TRACKFIX_RENDER_SAV). It is scratch, gone
// at exit.
const RENDER_SAV_DIR = mkdtempSync(join(tmpdir(), "rp-render-sav-"));
process.on("exit", () => rmSync(RENDER_SAV_DIR, { recursive: true, force: true }));
const TRACKFIX_RENDER_SAV = join(RENDER_SAV_DIR, "metro.sav");
const MAKE_SAV = join(REPO, "packages/native/test/packs/console-fixture/tracker/tools/make-sav.mjs");
execFileSync(process.execPath, [MAKE_SAV, TRACKFIX_RENDER_SAV, "PING:69", "PONG:76"], { stdio: "inherit" });

const HOST = resolveHost(MODE, { what: "host binary" });
// The build folder the pack root is in, for the hint below (build, or an instrumented tree).
const buildName = relative(REPO, dirname(PACKS_BUILD_ROOT)) || "build";

const jobs = resolveJobs();
const filter = stripRunnerFlags()[0];

const allFiles = discover(TEST_DIR);
checkFileTable(FILES, allFiles, "test-native");
for (const slug of Object.keys(FILES)) {
  if (!slug.startsWith(PACKLESS)) continue;
  console.error(`test-native/_files.mjs has a record for "${slug}": a file under ${PACKLESS} takes none`);
  process.exit(1);
}
const tests = selectTests(
  allFiles.filter((t) => PACKS || !t.slug.startsWith(PACKLESS)),
  filter,
  "no native tests found",
);

// The fixture console's packs are needed by the pack mode (every file loads the console) and by the files that load
// them in the default mode; a default-mode run of other files (tools/run-profile.sh) needs none built.
if (PACKS || tests.some((t) => FILES[t.slug]?.packs)) {
  const needsTrackfix = tests.some((t) => FILES[t.slug]?.packs?.includes("trackfix"));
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
  // Forward slashes so the injected CONFIG_DIR matches the native backend's
  // path convention (it canonicalizes stored paths to '/'). On Windows mkdtempSync
  // yields backslashes; both node fs and the native host accept '/' there. No-op
  // elsewhere. Without this, path round-trip assertions mismatch on Windows.
  const cfgDir = mkdtempSync(join(tmpdir(), "rp-")).replaceAll("\\", "/");
  const packless = PACKS && slug.startsWith(PACKLESS);
  const fixtureIds = FILES[slug]?.packs ?? [];

  try {
    await bundleNative({
      file,
      outFile,
      product: MODE.product,
      modePacks: [...new Set([...MODE.packs, ...fixtureIds])],
      prelude: !packless,
      sourcefile: `${slug}.packs-entry.js`,
      defines: nativeDefines({
        cfgDir,
        outFile,
        resourcesDir: RESOURCES_DIR,
        packsBuildRoot: PACKS_BUILD_ROOT,
        trackfixRenderSav: TRACKFIX_RENDER_SAV,
      }),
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
    ...scrubPackEnv(process.env, cfgDir, (...parts) => parts.join("/")),
    RETROPLUG_USER_CONFIG_DIR: cfgDir,
    RETROPLUG_LAUNCHPAD_CLAIM_DIR: `${cfgDir}/launchpad-claim`,
  };
  if (slug.startsWith("parity/") || FILES[slug]?.deterministic) env.RETROPLUG_DETERMINISTIC = "1";
  else delete env.RETROPLUG_DETERMINISTIC;
  // The bundled lookup is off in both modes: a file meets only the packs its mode and its own entry put on the path.
  env.RETROPLUG_NO_BUNDLED_PACKS = "1";
  const packPath = packless ? [] : [...new Set([...(PACKS ? [CONSOLEFIX_PACK] : []), ...fixtureDirs(slug)])];
  if (packPath.length) env.RETROPLUG_PACK_PATH = packPath.join(SEP);
  else delete env.RETROPLUG_PACK_PATH;
  const run = await spawnBuffered(HOST, [outFile], { cwd: PKG, env });
  const result = verdict(slug, run);
  rmSync(cfgDir, { recursive: true, force: true });
  return result;
}

const results = await runPool(tests, runOne, {
  jobs,
  timings: { file: join(PKG, `.test-timings/${PACKS ? "native-packs" : "native"}.json`), key: (t) => t.slug },
});
finish({
  label: PACKS ? "native (packs)" : "native",
  baselineKey: PACKS ? "native-packs" : "native",
  tests,
  results,
  jobs,
  filter,
});
