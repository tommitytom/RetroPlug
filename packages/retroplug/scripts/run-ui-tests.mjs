#!/usr/bin/env node
// UI test runner. For each test-ui/**/*.test.ts: bundle it with esbuild (aliasing
// "ui-harness" → the root test/harness/ui.ts, the same front door the legacy UI tests use), then run
// the bundle on the retroplug-ui-test binary — which boots the React UI on a
// headless software LVGL display (RenderCore) driven by the BackendFacade RPC (UiHarness).
// The runner installs the `retroplug` (TAP) + `retroplug-ui` (ui.*) globals and reports the exit code.
// One binary process per file, run in a bounded parallel pool (each process has its own in-process
// software LVGL display, so no display contention; default half the logical threads, --jobs/TEST_JOBS, =1 serial).
//
//   node scripts/run-ui-tests.mjs [slugFilter]

import {
  readdirSync, mkdirSync, existsSync, mkdtempSync, rmSync, copyFileSync, readFileSync, cpSync, writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { basename, dirname, join, resolve, relative, sep } from "node:path";
import { tmpdir } from "node:os";
import { build } from "esbuild";
import { runPool, spawnBuffered, resolveJobs, stripRunnerFlags, flush, parseTap } from "./lib/testPool.mjs";
import { checkSkipBaseline } from "./lib/skipBaseline.mjs";
import { generate } from "./lib/packages.mjs";
import { cartPacksFor, cartPackDir, productList } from "./lib/cartTests.mjs";
import { setContracts } from "../../../tools/build-shared-modules.mjs";

const { productGenerated } = createRequire(import.meta.url)("../../../tools/product-generated.js");

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = resolve(PKG, "../..");
const TEST_DIR = join(PKG, "test-ui");

// The two modes (docs/downloadable-packs-part2a-plan.md), each on a harness that loads packs. A bundle reads its mode's
// product's generated registries, leaves the harness's shared contract modules (the app set's names, zod among them)
// external, and starts with a prelude that loads the launch packs' halves and fails when one of the mode's packs did
// not load.
//   default  retroplug-ui-test, built from the shipped desktop list: Mesen from the pack staged beside the binary
//            (build/bin/packs/, read as a development pack); no cart is linked, so a cart test
//            gets its cart's in-tree pack (scripts/lib/cartTests.mjs).
//   --packs  retroplug-ui-test-packs, built from the desktop list again (no cart linked): Mesen and
//            BlipToaster on RETROPLUG_PACK_PATH, the bundled lookup off (RETROPLUG_NO_BUNDLED_PACKS=1).
const PACKS = process.argv.slice(2).includes("--packs");
const MODE = PACKS
  ? { product: "desktop", target: "retroplug-ui-test-packs", hostEnv: "RETROPLUG_UI_TEST_PACKS",
      packs: ["mesen", "bliptoaster"] }
  : { product: "desktop", target: "retroplug-ui-test", hostEnv: "RETROPLUG_UI_TEST", packs: ["mesen"] };
// RP_TEST_WITHOUT_PACK=<id>, a proof-only switch for the default mode (never CI's): the run leaves that pack out, so
// the files that fail are the ones that still need it (docs/downloadable-packs-part3b-plan.md, which proves nothing
// else boots Mesen). The id leaves MODE.packs (the prelude's must-load list), its staged check is skipped, and the bundled
// lookup is turned off, since the default mode's one pack is Mesen's staged copy beside the harness.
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
const MESEN_VERSION = JSON.parse(readFileSync(join(REPO, "packages/mesen/pack.json"), "utf8")).version;
const MESEN_PACK = join(REPO, "build/packs/mesen", MESEN_VERSION);
const BLIPTOASTER_VERSION = JSON.parse(readFileSync(join(REPO, "packages/bliptoaster/pack.json"), "utf8")).version;
const BLIPTOASTER_PACK = join(REPO, "build/packs/bliptoaster", BLIPTOASTER_VERSION);
const PRODUCT_TREE = join(REPO, "build/products", MODE.product, "packages/retroplug");
const PRELUDE = join(TEST_DIR, "_packsPrelude.ts");
const OUT_DIR = join(PKG, PACKS ? ".ui-build-packs" : ".ui-build");

// The generated package registries first (src/generated, docs/modular-graph-phase-f1-design.md section 3): a test
// bundles src, which imports them, so they must exist before the first esbuild run. A fresh checkout has none.
generate({ product: MODE.product });

const HOST =
  process.env[MODE.hostEnv] || join(REPO, "build/bin", MODE.target + (process.platform === "win32" ? ".exe" : ""));

if (!existsSync(HOST)) {
  console.error(
    `UI test binary not found: ${HOST}\n` +
      `build it once:  cmake --build build --target ${MODE.target} -j$(nproc)\n` +
      `or set ${MODE.hostEnv} to a binary.`,
  );
  process.exit(1);
}
for (const [name, dir, target] of [
  ["Mesen", MESEN_PACK, "retroplug-mesen-pack"],
  ["BlipToaster", BLIPTOASTER_PACK, "retroplug-bliptoaster-pack"],
]) {
  if (PACKS && !existsSync(join(dir, "pack.json"))) {
    console.error(
      `the ${name} pack is not built: ${dir}\n` + `build it:  cmake --build build --target ${target} -j$(nproc)`,
    );
    process.exit(1);
  }
}
// The default mode's Mesen is the one staged beside the harness: an instrumented build stages its own.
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

// The UI front door (test/expect over the harness + the `ui` facade over
// Symbol.for("retroplug-ui")). Self-contained — no legacy emu-harness graph. Aliased so a test can
// `import ... from "ui-harness"`.
const UI_HARNESS = join(PKG, "test-ui/uiHarness.ts");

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
  .filter((t) => matches(t.slug))
  .sort((a, b) => a.slug.localeCompare(b.slug));

if (!tests.length) {
  console.error(filter ? `no tests match "${filter}"` : "no UI tests found");
  process.exit(1);
}

// A test of pack loading names the development packs it loads (docs/downloadable-packs-m2c-plan.md); every other test
// loads none. The fixture packs are staged under build/packs by retroplug-ts-fixture-packs, and RetroPlug's own fixture
// console (consolefix, packages/native/test/packs/console-fixture) by retroplug-consolefix-pack. The bundle's
// __MODE_PACKS__ is the mode's packs plus the slug's MUST_LOAD, which is what the host must have loaded: PACK_TESTS is
// what is on the path, and a pack refused by design (tsfix-throws) is on the path but never in MUST_LOAD.
const PACK_TESTS = {
  "packs-ts-fixture": ["tsfix", "tsfix-throws", "tsfix-guard", "tsfix-kind"],
  "audio-routing-pins": ["consolefix"],
  "packs-settings": ["consolefix"],
  "packs-cart-hint": ["consolefix"],
  // The cart's ROMs are its build's (retroplug-consolefix-cart-pack stages them), so the test reads them from the
  // pack's own folder; the cart loads at launch behind consolefix (a pack whose platform another pending pack provides
  // is held back).
  "packs-rom-pick": ["consolefix", "consolefix-cart"],
  // trackfix, the fixture tracker cart (console-fixture/tracker), a TS-only pack on the fixture console.
  "trackfix-menu": ["consolefix", "trackfix"],
  "menu-action-cycler": ["consolefix", "trackfix"],
  "menu-action-cycler-mouse": ["consolefix", "trackfix"],
  "overlay-actions": ["consolefix", "trackfix"],
  "recent-trackfix": ["consolefix", "trackfix"],
  "working-song-trackfix": ["consolefix", "trackfix"],
};
const MUST_LOAD = {
  "audio-routing-pins": ["consolefix"],
  "packs-settings": ["consolefix"],
  "packs-cart-hint": ["consolefix"],
  "packs-rom-pick": ["consolefix", "consolefix-cart"],
  "trackfix-menu": ["consolefix", "trackfix"],
  "menu-action-cycler": ["consolefix", "trackfix"],
  "menu-action-cycler-mouse": ["consolefix", "trackfix"],
  "overlay-actions": ["consolefix", "trackfix"],
  "recent-trackfix": ["consolefix", "trackfix"],
  "working-song-trackfix": ["consolefix", "trackfix"],
};
// The archives and development folders a Settings > Packs test reaches under ui.romDir() (docs/downloadable-packs-
// m4b-plan.md), made from the TS fixture's staged folder: an archive with retroplug_pack()'s own script at each
// version a case needs, and a development folder as a copy. A case marked `saved` finds its folders in config.json's
// Development packs before the host starts, so the launch loads them.
const CONSOLEFIX_SLUGS = ["packs-native-install", "packs-rom-offer", "packs-rom-offer-cart", "packs-rom-lookup",
  "packs-missing-offer", "packs-cart-hint", "packs-set-confirm"];
// cart.rpfix and cart2.rpfix: 16-byte carts of the fixture format whose TS-only cart pack opens them.
const CONSOLEFIX_ROMS = { "cart.rpfix": "RPFX\x1a\x01\x00\x00CARTFIX ", "cart2.rpfix": "RPFX\x1a\x01\x00\x00CARTFIX2" };
const PACK_FILES = {
  "packs-settings": { archives: [["tsfix", "1.0.0"], ["tsfix", "1.0.1"]] },
  "packs-missing-install": { archives: [["tsfix", "1.0.0"]] },
  "packs-development": { folders: ["tsfix"] },
  "packs-development-launch": { folders: ["tsfix"], saved: true },
  "packs-available": { archives: [["tsfix", "1.0.0"], ["tsfix", "1.0.1"]] },
  "packs-update": { archives: [["tsfix", "1.0.0"], ["tsfix", "1.0.1"]] },
  // checkUpdatesAtLaunch: config.json has the launch check on before the host starts. The index is the runner's
  // default, a missing file, so the check fails at once and never reaches the network.
  "packs-launch-check": { checkUpdatesAtLaunch: true },
  // One slug per state (a pack installed live stays installed for the rest of its file): each stages the console
  // fixture and its cart's archives, and the runner writes the fixture ROMs a case drops (CONSOLEFIX_ROMS).
  ...Object.fromEntries(CONSOLEFIX_SLUGS.map((slug) => [slug, {
    archives: [["consolefix", "1.0.0"], ["consolefix-cart", "1.0.0"]],
    roms: CONSOLEFIX_ROMS,
  }])),
};

/** `id`'s staged fixture folder copied to `to`, its pack.json at `version`. */
function stageFixture(id, version, to) {
  if (!existsSync(join(fixtureFolder(id), "pack.json")))
    throw new Error(
      `the ${id} fixture pack is not built: ${fixtureFolder(id)}\n` +
      "build it:  cmake --build build --target retroplug-ts-fixture-packs -j$(nproc)",
    );
  cpSync(fixtureFolder(id), to, { recursive: true });
  const manifest = join(to, "pack.json");
  writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, "utf8")), version }, null, 2) + "\n");
}

/** The slug's archives and folders (PACK_FILES), staged under its scratch folders. Throws on a failed archive. */
function stagePackFiles(slug, cfgDir, romsDir) {
  const spec = PACK_FILES[slug];
  if (!spec) return;
  for (const [id, version] of spec.archives ?? []) {
    const folder = join(cfgDir, "stage", id, version);
    stageFixture(id, version, folder);
    const out = join(romsDir, `${id}-${version}.rppack`);
    const run = spawnSync("cmake", [`-DDIR=${folder}`, `-DOUT=${out}`, "-P", join(REPO, "cmake/pack-archive.cmake")],
      { encoding: "utf8" });
    if (run.status !== 0) throw new Error(`could not make ${out}: ${run.stderr || run.error}`);
  }
  for (const [name, text] of Object.entries(spec.roms ?? {})) writeFileSync(join(romsDir, name), text, "latin1");
  const folders = (spec.folders ?? []).map((id) => {
    const to = join(romsDir, "dev", id, "1.0.0");
    stageFixture(id, "1.0.0", to);
    return to;
  });
  // schemaVersion 3 is USER_CONFIG_SCHEMA (src/userConfigSerialization.ts); an older stamp would migrate.
  const packs = {
    ...(spec.saved ? { development: folders } : {}),
    ...(spec.checkUpdatesAtLaunch ? { checkUpdatesAtLaunch: true } : {}),
  };
  if (Object.keys(packs).length) writeFileSync(join(cfgDir, "config.json"),
    JSON.stringify({ schemaVersion: 3, packs }, null, 2) + "\n");
}

// A fixture's staged folder is build/packs/<id>/<version>, the one version folder there.
const fixtureFolder = (id) => {
  const dir = join(REPO, "build/packs", id);
  const versions = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()) : [];
  return join(dir, versions.length === 1 ? versions[0].name : "1.0.0");
};
const SEP = process.platform === "win32" ? ";" : ":";
// The carts a file rides whose package its mode's product does not link (scripts/cart-tests.json, the routing
// scripts/lib/cartTests.mjs defines): each loads as its in-tree pack, and the host must have loaded it. Empty while a
// product links them.
const cartIds = (slug) =>
  cartPacksFor(relative(REPO, join(TEST_DIR, `${slug}.test.ts`)), productList(MODE.product));
const packDir = (id, carts) => (carts.includes(id) ? cartPackDir(id, join(REPO, "build/packs")) : fixtureFolder(id));
const packPath = (slug) => {
  const carts = cartIds(slug);
  const ids = [...(PACK_TESTS[slug] ?? []), ...carts];
  return [...new Set([...(PACKS ? [BLIPTOASTER_PACK, MESEN_PACK] : []), ...ids.map((id) => packDir(id, carts))])]
    .join(SEP);
};

const SHELL_SRC = join(PKG, "src");

/** Whether `file`'s bundle carries any module of the shell's own src/: a metafile-only build (nothing
 *  written) with the mode's externals and product tree, and no prelude. */
async function reachesShellSrc(file) {
  const result = await build({
    entryPoints: [file],
    bundle: true,
    write: false,
    metafile: true,
    format: "esm",
    platform: "neutral",
    mainFields: ["module", "main"],
    target: "es2022",
    outfile: join(OUT_DIR, "metafile-probe.js"),
    alias: { "ui-harness": UI_HARNESS },
    define: { "process.env.NODE_ENV": '"production"' },
    external: setContracts("app"),
    plugins: [productGenerated({ dir: PRODUCT_TREE })],
    logLevel: "silent",
  });
  return Object.keys(result.metafile.inputs).some((input) => {
    const abs = resolve(process.cwd(), input);  // a metafile key is relative to the working dir (esbuild's default)
    return abs === SHELL_SRC || abs.startsWith(SHELL_SRC + sep);
  });
}

// A cart a run's files ride is built as its pack (retroplug-<id>-pack); a missing one fails here, naming the target.
for (const id of new Set(tests.flatMap((t) => cartIds(t.slug)))) {
  const dir = cartPackDir(id, join(REPO, "build/packs"));
  if (!existsSync(join(dir, "pack.json"))) {
    console.error(
      `the ${id} pack is not built: ${dir}\n` +
        `build it:  cmake --build build --target retroplug-${id}-pack -j$(nproc)`,
    );
    process.exit(1);
  }
}

async function runOne({ file, slug }) {
  const outFile = join(OUT_DIR, `${slug}.js`);
  mkdirSync(dirname(outFile), { recursive: true });
  const cfgDir = mkdtempSync(join(tmpdir(), "rp-ui-"));
  // Stage a real ROM in a WRITABLE temp dir so a file-drop test can load it by path and any sibling
  // <rom>.rplg / .sav the load writes lands here (cleaned up with cfgDir), never polluting resources/.
  const romsDir = join(cfgDir, "roms");
  mkdirSync(romsDir, { recursive: true });
  copyFileSync(join(REPO, "packages/mgb/rom/mGB.gb"), join(romsDir, "mGB.gb"));
  // A NES cart too, for the tests that need a non-GB console (console-dependent menu rows). Committed
  // like mGB, so unconditional — unlike the two best-effort stages below.
  copyFileSync(join(REPO, "resources/roms/bliptoaster.nes"), join(romsDir, "bliptoaster.nes"));
  // The fixture console's ROM, for the tests that need SOME console (consolefix, loaded for the slugs in PACK_TESTS).
  copyFileSync(join(REPO, "packages/native/test/packs/console-fixture/roms/tone.rpfix"), join(romsDir, "tone.rpfix"));
  // trackfix's ROMs, generated by its pack build (retroplug-trackfix-pack stages them); a run that never built the pack
  // leaves them out, and the files that load trackfix check the pack itself.
  for (const rom of ["trackfix.rpfix", "trackfix-2.rpfix"]) {
    const src = join(REPO, "build/packs/trackfix/1.0.0/roms", rom);
    if (existsSync(src)) copyFileSync(src, join(romsDir, rom));
  }
  // The smsggdj tracker (committed), for the Recent-list test that needs a cart whose working song lives
  // in work RAM and takes seconds to boot. The test writes the `.sav` beside it itself (the SMDJ4 codec is
  // TS, and the test runs in the app's own context), so only the ROM is staged.
  copyFileSync(join(REPO, "resources/roms/smsggdj_v0_45.sms"), join(romsDir, "smsggdj_v0_45.sms"));
  // Stage an LSDj ROM too when one is present (local or the sibling resources tree) — the LSDj-overlay
  // test drops it; absent, that test SKIPs. It's a large external asset, so this is best-effort.
  // The sibling resources tree, via the same override the native runner uses — so a fixture-less run
  // (which is how the skip baseline is generated) can actually be simulated here too.
  const resourcesDir = process.env.RETROPLUG_RESOURCES_DIR || join(REPO, "../resources");
  for (const src of [join(REPO, "resources/roms/lsdj/lsdj9_4_2.gb"), join(resourcesDir, "roms/lsdj/lsdj9_4_2.gb")]) {
    if (existsSync(src)) { copyFileSync(src, join(romsDir, "lsdj9_4_2.gb")); break; }
  }
  // Stage a built risa ROM too when present (RISA_ROM env, resources, or the sibling risa source tree) —
  // the risa-overlay test drops it; absent, that test SKIPs.
  // RISA_SRC matches the native runner's override and scripts/gen-risa-symbols.mjs, so the sibling
  // checkout is named in one place per runner rather than baked into a path literal here.
  const risaSrc = process.env.RISA_SRC || "/workspaces/risa-v2.2.1-source";
  for (const src of [process.env.RISA_ROM, join(REPO, "resources/roms/risa/risa.nes"), join(risaSrc, "build/risa-pal.nes")]) {
    if (src && existsSync(src)) { copyFileSync(src, join(romsDir, "risa.nes")); break; }
  }

  try {
    stagePackFiles(slug, cfgDir, romsDir);
  } catch (e) {
    flush(`SETUP FAILED: ${slug}`, `${e?.message ?? e}`);
    rmSync(cfgDir, { recursive: true, force: true });
    return false;
  }

  try {
    // Only a file whose bundle reaches the shell's own src/ (its stores, and so a copy of the registries of its own)
    // needs the prelude: the UI bundle loads the packs into the UI's registries itself (ui/main.tsx's loadUiPacks). For
    // any other file the prelude would bring a second copy of the shell and its packages' modules into the UI's context,
    // whose global hooks then stand in for the fakes a device test installs (audio-driver, midi-settings and game-input
    // failed so). A metafile pass without it says which.
    const needsPrelude = await reachesShellSrc(file);
    // esbuild refuses entryPoints beside stdin, so every bundle goes through the stdin form.
    const entry = {
      stdin: {
        contents: `${needsPrelude ? `import ${JSON.stringify(PRELUDE.replaceAll("\\", "/"))};\n` : ""}import ${JSON.stringify(file.replaceAll("\\", "/"))};\n`,
        resolveDir: dirname(file),
        sourcefile: `${slug}.packs-entry.js`,
        loader: "js",
      },
      external: setContracts("app"),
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
      alias: { "ui-harness": UI_HARNESS },
      define: {
        "process.env.NODE_ENV": '"production"',
        __MODE_PACKS__: JSON.stringify([...new Set([...MODE.packs, ...(MUST_LOAD[slug] ?? []), ...cartIds(slug)])]),
      },
    });
  } catch (e) {
    flush(`BUILD FAILED: ${slug}`, `${e?.message ?? e}`);
    rmSync(cfgDir, { recursive: true, force: true });
    return false;
  }

  // The host reads the launch packs: an empty folder it owns, and no development path, so no test meets the user's.
  const {
    RETROPLUG_PACK_PATH: _path,
    RETROPLUG_NO_BUNDLED_PACKS: _bundled,
    RETROPLUG_PACK_INDEX: _index,
    RETROPLUG_PACK_INDEX_KEY: _indexKey,
    ...inherited
  } = process.env;
  const run = await spawnBuffered(HOST, ["--test", outFile], {
    cwd: PKG,
    env: {
      ...inherited,
      RETROPLUG_USER_CONFIG_DIR: cfgDir,
      RETROPLUG_UI_TEST_ROMS: romsDir,
      RETROPLUG_PACKS_DIR: join(cfgDir, "packs"),
      RETROPLUG_PACKS_CACHE_DIR: join(cfgDir, "packs-cache"),
      // A missing file, not the published index; a slug with its own index URL overrides it.
      RETROPLUG_PACK_INDEX: join(cfgDir, "no-index", "index.json"),
      ...(PACK_FILES[slug]?.indexUrl ? { RETROPLUG_PACK_INDEX: PACK_FILES[slug].indexUrl } : {}),
      ...(PACKS || PACK_TESTS[slug] || cartIds(slug).length ? { RETROPLUG_PACK_PATH: packPath(slug) } : {}),
      ...(PACKS || WITHOUT_PACK ? { RETROPLUG_NO_BUNDLED_PACKS: "1" } : {}),
    },
  });
  flush(slug, run.output);
  rmSync(cfgDir, { recursive: true, force: true });
  const tap = parseTap(run.output);
  if (run.status === 0 && !tap.ok) console.error(`# ${slug}: ${tap.problem}`);
  return { ok: run.status === 0 && tap.ok, tap };
}

const results = await runPool(tests, runOne, {
  jobs,
  timings: { file: join(PKG, `.test-timings/${PACKS ? "ui-packs" : "ui"}.json`), key: (t) => t.slug },
});
const failures = tests.filter((_, i) => results[i]?.ok !== true).map((t) => t.slug);

if (failures.length) {
  console.error(`\n# ${failures.length}/${tests.length} UI${PACKS ? " (packs)" : ""} test file(s) FAILED: ${failures.join(", ")}`);
  process.exit(1);
}
const skipped = tests
  .map((t, i) => ({ slug: t.slug, n: results[i]?.tap.skip ?? 0 }))
  .filter((x) => x.n > 0);
const skipTotal = skipped.reduce((a, x) => a + x.n, 0);
console.error(`\n# ${tests.length} UI${PACKS ? " (packs)" : ""} test file(s) passed (jobs=${jobs})`);
if (skipped.length)
  console.error(
    `#   ${skipTotal} case(s) SKIPPED in ${skipped.length} file(s): ` +
      skipped.map((x) => `${x.slug}(${x.n})`).join(", "),
  );

// The ratchet. A filtered run has no reading for the files it did not execute, so it cannot judge the
// baseline and does not try.
const baseline = checkSkipBaseline(
  PACKS ? "ui-packs" : "ui",
  tests.map((t, i) => ({ slug: t.slug, skip: results[i]?.tap.skip ?? 0, total: results[i]?.tap.plan ?? 0 })),
  {
    filtered: filter !== undefined,
    update: process.argv.slice(2).includes("--update-skip-baseline"),
    strict: process.env.RP_FAIL_ON_SKIP === "1",
  },
);
for (const line of baseline.lines) console.error(line);
if (!baseline.ok) process.exit(1);
