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
// Two modes, the default (Mesen from the pack staged beside retroplug-host) and --packs (Mesen and BlipToaster from
// RETROPLUG_PACK_PATH on retroplug-host-packs), described over MODE below.
// A file under test-native/packless/ runs in the --packs mode only, with no prelude and no RETROPLUG_PACK_PATH: it
// loads what it needs itself (loadPackNow), from the folders the runner defines as __MESEN_PACK__,
// __BLIPTOASTER_PACK__ and __PACKS_BUILD_DIR__.

import { readdirSync, mkdirSync, existsSync, mkdtempSync, rmSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { basename, dirname, join, resolve, relative } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { build } from "esbuild";
import { runPool, spawnBuffered, resolveJobs, stripRunnerFlags, flush, parseTap } from "./lib/testPool.mjs";
import { checkSkipBaseline } from "./lib/skipBaseline.mjs";
import { generate } from "./lib/packages.mjs";
import { cartPacksFor, cartPackDir, productList } from "./lib/cartTests.mjs";
import { setContracts } from "../../../tools/build-shared-modules.mjs";

const { productGenerated } = createRequire(import.meta.url)("../../../tools/product-generated.js");

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = resolve(PKG, "../..");
const TEST_DIR = join(PKG, "test-native");

// The two modes (docs/downloadable-packs-part2a-plan.md), each on a host that loads packs. A bundle reads its mode's
// product's generated registries, leaves the host's shared contract modules (the render set's names, zod among them)
// external so the test and a pack's halves share one instance of each, and starts with a prelude that loads the launch
// packs' halves and fails, naming why, when one of the mode's packs did not load.
//   default  retroplug-host, built from the shipped desktop list: Mesen from the pack staged beside the binary
//            (build/bin/packs/, which the host reads as a development pack); no cart is linked, so a cart test
//            gets its cart's in-tree pack (scripts/lib/cartTests.mjs).
//   --packs  retroplug-host-packs, built from the desktop list again (no cart linked): Mesen and
//            BlipToaster on RETROPLUG_PACK_PATH, the bundled lookup off (RETROPLUG_NO_BUNDLED_PACKS=1), so a
//            packless file meets a host with neither.
const PACKS = process.argv.slice(2).includes("--packs");
const MODE = PACKS
  ? { product: "desktop", target: "retroplug-host-packs", hostEnv: "RETROPLUG_HOST_PACKS",
      packs: ["mesen", "bliptoaster"] }
  : { product: "desktop", target: "retroplug-host", hostEnv: "RETROPLUG_HOST", packs: ["mesen"] };
// RP_TEST_WITHOUT_PACK=<id>, a proof-only switch for the default mode (never CI's): the run leaves that pack out, so
// the files that fail are the ones that still need it (docs/downloadable-packs-part3b-plan.md, which proves nothing
// else boots Mesen). The id leaves MODE.packs (the prelude's must-load list), its staged check is skipped, and the bundled
// lookup is turned off, since the default mode's one pack is Mesen's staged copy beside the host.
const WITHOUT_PACK = process.env.RP_TEST_WITHOUT_PACK || "";
if (WITHOUT_PACK) {
  // The pack mode puts BlipToaster on the path, which requires Mesen's NES, so leaving Mesen out there fails every
  // file.
  if (PACKS) {
    console.error("RP_TEST_WITHOUT_PACK is for the default mode: under --packs a pack it leaves out fails every file");
    process.exit(1);
  }
  if (!MODE.packs.includes(WITHOUT_PACK)) {
    console.error(`RP_TEST_WITHOUT_PACK=${WITHOUT_PACK} is not one of this mode's packs (${MODE.packs.join(", ")})`);
    process.exit(1);
  }
  MODE.packs = MODE.packs.filter((id) => id !== WITHOUT_PACK);
  console.error(
    `# RP_TEST_WITHOUT_PACK=${WITHOUT_PACK}: a proof run without the ${WITHOUT_PACK} pack; a file that fails needs it`,
  );
}
// RETROPLUG_PACKS_BUILD points the pack mode at another build's packs (tools/run-sanitizer.sh's instrumented ones), so
// an instrumented host never loads an uninstrumented pack.
const PACKS_BUILD_ROOT = process.env.RETROPLUG_PACKS_BUILD || join(REPO, "build/packs");
const MESEN_VERSION = JSON.parse(readFileSync(join(REPO, "packages/mesen/pack.json"), "utf8")).version;
const MESEN_PACK = join(PACKS_BUILD_ROOT, "mesen", MESEN_VERSION);
const BLIPTOASTER_VERSION = JSON.parse(readFileSync(join(REPO, "packages/bliptoaster/pack.json"), "utf8")).version;
const BLIPTOASTER_PACK = join(PACKS_BUILD_ROOT, "bliptoaster", BLIPTOASTER_VERSION);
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
  ["insert-ring", ["consolefix"]],
  ["trackfix-boot", ["consolefix", "trackfix"]],
  ["app-song-recents-trackfix", ["consolefix", "trackfix"]],
  ["trackfix-construct-carry", ["consolefix", "trackfix"]],
  ["project-role-union", ["consolefix", "trackfix"]],
  ["render-baseline", ["consolefix", "trackfix"]],
  ["render-chunks", ["consolefix", "trackfix"]],
  ["render-cli", ["consolefix", "trackfix"]],
]);
const FIXTURE_PACK_DIRS = { consolefix: CONSOLEFIX_PACK, trackfix: TRACKFIX_PACK };
const fixtureDirs = (slug) => (CONSOLE_FIXTURE_FILES.get(slug) ?? []).map((id) => FIXTURE_PACK_DIRS[id]);
// The carts a file rides whose package its mode's product does not link (scripts/cart-tests.json, the routing
// scripts/lib/cartTests.mjs defines): each loads as its in-tree pack from the path. Empty while a product links them.
const cartIds = (slug) =>
  cartPacksFor(relative(REPO, join(TEST_DIR, `${slug}.test.ts`)), productList(MODE.product));
const cartDirs = (slug) => cartIds(slug).map((id) => cartPackDir(id, PACKS_BUILD_ROOT));
const SEP = process.platform === "win32" ? ";" : ":";
const PRODUCT_TREE = join(REPO, "build/products", MODE.product, "packages/retroplug");
const PRELUDE = join(TEST_DIR, "_packsPrelude.ts");
// A file under packless/ runs in the pack mode only, with no pack on the path and no prelude: the host links neither
// Mesen nor BlipToaster and loads nothing until the file does (docs/downloadable-packs-m3-plan.md).
const PACKLESS = "packless/";
const PACKS_BUILD_DIR = PACKS_BUILD_ROOT;
const EXTERNALS = setContracts("render");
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
// The risa tracker's source checkout. Nothing here vendors a built risa ROM, so tests reaching for one
// SKIP without it — but the path was hard-coded in ten places, which is how the bliptoaster paths rotted
// unnoticed. Same env override scripts/gen-risa-symbols.mjs already uses.
const RISA_SRC = process.env.RISA_SRC || "/workspaces/risa-v2.2.1-source";

// Files outside parity/ whose cores power on in a fixed state (below): the render baseline, its chunk test and the
// CLI check.
const DETERMINISTIC_FILES = new Set([
  "render-baseline",
  "render-chunks",
  "render-cli",
  "risa-render-baseline",
  "smsggdj-render-baseline",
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
for (const [name, dir, target] of [
  ["Mesen", MESEN_PACK, "retroplug-mesen-pack"],
  ["BlipToaster", BLIPTOASTER_PACK, "retroplug-bliptoaster-pack"],
]) {
  if (PACKS && !existsSync(join(dir, "pack.json"))) {
    console.error(
      `the ${name} pack is not built: ${dir}\n` +
        `build it:  cmake --build ${buildName} --target ${target} -j$(nproc)`,
    );
    process.exit(1);
  }
}
// The default mode's Mesen is the one staged beside the host: an instrumented host's own build stages its own.
const BESIDE = join(dirname(HOST), "packs", "mesen", MESEN_VERSION);
if (!PACKS && !WITHOUT_PACK && !existsSync(join(BESIDE, "pack.json"))) {
  // A build dir is named only when the host is <build>/bin/<host> inside this repo; any other host is staged by hand.
  const buildDir = dirname(dirname(HOST));
  const inBuild = basename(dirname(HOST)) === "bin" && !relative(REPO, buildDir).startsWith("..");
  console.error(
    `the Mesen pack is not staged beside ${HOST}: ${BESIDE}\n` +
      (inBuild
        ? `build it:  cmake --build ${relative(REPO, buildDir) || "."} --target retroplug-dev-packs -j$(nproc)`
        : `stage the Mesen pack in ${BESIDE}`),
  );
  process.exit(1);
}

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

// The fixture console's packs are needed by the files that load them, and by a packless file; a run of other files
// (tools/run-sanitizer.sh, tools/run-profile.sh) needs neither built.
if (tests.some((t) => CONSOLE_FIXTURE_FILES.has(t.slug) || (PACKS && t.slug.startsWith(PACKLESS)))) {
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

// A cart a run's files ride is built as its pack (retroplug-<id>-pack); a missing one fails here, naming the target.
for (const id of new Set(tests.flatMap((t) => cartIds(t.slug)))) {
  const dir = cartPackDir(id, PACKS_BUILD_ROOT);
  if (!existsSync(join(dir, "pack.json"))) {
    console.error(
      `the ${id} pack is not built: ${dir}\n` +
        `build it:  cmake --build ${buildName} --target retroplug-${id}-pack -j$(nproc)`,
    );
    process.exit(1);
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
  const fixture = CONSOLE_FIXTURE_FILES.has(slug);
  const fixtureIds = CONSOLE_FIXTURE_FILES.get(slug) ?? [];

  try {
    // esbuild refuses entryPoints beside stdin, so every bundle goes through the stdin form.
    const entry = {
      stdin: {
        contents:
          (packless ? "" : `import ${JSON.stringify(PRELUDE.replaceAll("\\", "/"))};\n`) +
          `import ${JSON.stringify(file.replaceAll("\\", "/"))};\n`,
        resolveDir: dirname(file),
        sourcefile: `${slug}.packs-entry.js`,
        loader: "js",
      },
      external: EXTERNALS,
      plugins: [productGenerated({ dir: PRODUCT_TREE })],
    };
    await build({
      ...entry,
      bundle: true,
      format: "esm",
      platform: "neutral",
      mainFields: ["module", "main"],
      // The prelude awaits at top level, which es2020 cannot express.
      target: "es2022",
      outfile: outFile,
      define: {
        "process.env.NODE_ENV": '"production"',
        __MODE_PACKS__: JSON.stringify([...new Set([...MODE.packs, ...fixtureIds, ...cartIds(slug)])]),
        __CONFIG_DIR__: JSON.stringify(cfgDir),
        __RESOURCES_DIR__: JSON.stringify(RESOURCES_DIR),
        __REPO_RESOURCES_DIR__: JSON.stringify(REPO_RESOURCES_DIR),
        __MGB_ROM__: JSON.stringify(MGB_ROM),
        __RISA_SRC__: JSON.stringify(RISA_SRC),
        // The pack folders a packless file loads from (test-native/packless).
        __MESEN_PACK__: JSON.stringify(MESEN_PACK.replaceAll("\\", "/")),
        __BLIPTOASTER_PACK__: JSON.stringify(BLIPTOASTER_PACK.replaceAll("\\", "/")),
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
        // risa's rows of it (risa-render-baseline.test.ts, a cart file), recorded beside it under the same variable.
        __RISA_RENDER_GOLDEN__: JSON.stringify(
          join(TEST_DIR, "golden/risa-render-baseline.json").replaceAll("\\", "/"),
        ),
        // ...and smsggdj's (smsggdj-render-baseline.test.ts, a cart file), the same.
        __SMSGGDJ_RENDER_GOLDEN__: JSON.stringify(
          join(TEST_DIR, "golden/smsggdj-render-baseline.json").replaceAll("\\", "/"),
        ),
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
  if (PACKS) {
    // BlipToaster first, as a packs folder lists them (by id): the table loads it after Mesen, whose consoles bring the
    // NES it requires (requires.platforms), so every pack-mode run holds that order.
    // A cart this mode does not link joins the path after the fixtures; the path holds each folder once.
    env.RETROPLUG_PACK_PATH = [
      ...new Set([BLIPTOASTER_PACK, MESEN_PACK, ...fixtureDirs(slug), ...cartDirs(slug)]),
    ].join(SEP);
    if (packless) delete env.RETROPLUG_PACK_PATH;
    env.RETROPLUG_NO_BUNDLED_PACKS = "1";
  } else {
    if (fixture || cartIds(slug).length) {
      env.RETROPLUG_PACK_PATH = [...fixtureDirs(slug), ...cartDirs(slug)].join(SEP);
    } else {
      delete env.RETROPLUG_PACK_PATH;
    }
    if (WITHOUT_PACK) env.RETROPLUG_NO_BUNDLED_PACKS = "1";
    else delete env.RETROPLUG_NO_BUNDLED_PACKS;
  }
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
