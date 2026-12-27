// What the native runner's bundles are made of. `bundleNative` is one esbuild call that turns a TypeScript entry into
// the bundle the native host (retroplug-host, retroplug-host-packs) evaluates; the native runner
// (scripts/run-native-tests.mjs) builds through it. `fixturePackDirs` names the fixture pack folders under a pack
// build root, and `nativeDefines` is the defines every native test bundle carries (the runner and
// tools/bundle-native-test.mjs both use it).
//
// The bundle reads its product's generated registries (the shell's own src/generated for the desktop list, the union;
// build/products/<product>/packages/retroplug for any other), leaves the host's shared contract modules (the render
// set's names, zod among them) external so the entry and a pack's parts share one instance of each, and starts with a
// prelude (test-native/_packsPrelude.ts) that loads the launch packs' parts and fails, naming why, when one of the
// `modePacks` did not load. `modePacks` is what differs between the modes (the fixture console in the pack mode, none
// in the default) and a file's own fixture packs; the host finds each pack on RETROPLUG_PACK_PATH.
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { setContracts } from "../../../../tools/build-shared-modules.mjs";
import { UNION } from "./packages.mjs";
import { baseBuildOptions, bundleTestingHelpers } from "./testBundle.mjs";

const { productGenerated } = createRequire(import.meta.url)("../../../../tools/product-generated.js");

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const REPO = resolve(PKG, "../..");
const TEST_DIR = join(PKG, "test-native");

/** The prelude every bundle starts with. */
export const PRELUDE = join(TEST_DIR, "_packsPrelude.ts");

/** The host's shared contract modules, which a bundle leaves external. */
export const EXTERNALS = setContracts("render");

/** The generated registries of `product`, which a bundle reads in place of src/generated; none for the union list,
 *  whose registries are the shell's own src/generated. */
export const productTree = (product) =>
  product === UNION ? undefined : join(REPO, "build/products", product, "packages/retroplug");

/**
 * Bundle `file` (an absolute path) into `outFile`.
 *   product    the product whose generated registries the bundle reads ("desktop")
 *   modePacks  the pack ids the prelude requires loaded (the __MODE_PACKS__ define)
 *   defines    every further define, values already JSON-encoded
 *   prelude    false for a file that loads what it needs itself (a packless test)
 *   sourcefile the name esbuild reports the stdin entry under
 */
export async function bundleNative({ file, outFile, product, modePacks, defines = {}, prelude = true, sourcefile }) {
  const path = file.replaceAll("\\", "/");
  // esbuild refuses entryPoints beside stdin, so every bundle goes through the stdin form.
  await build({
    stdin: {
      contents: (prelude ? `import ${JSON.stringify(PRELUDE.replaceAll("\\", "/"))};\n` : "") +
        `import ${JSON.stringify(path)};\n`,
      resolveDir: dirname(file),
      sourcefile: sourcefile ?? `${path.split("/").pop()}.packs-entry.js`,
      loader: "js",
    },
    external: EXTERNALS,
    plugins: [bundleTestingHelpers(), productGenerated({ dir: productTree(product) })].filter(Boolean),
    // The prelude awaits at top level, which es2020 cannot express.
    ...baseBuildOptions({ target: "es2022", define: { __MODE_PACKS__: JSON.stringify(modePacks), ...defines } }),
    outfile: outFile,
  });
}

/** The fixture pack folders under a pack build root: RetroPlug's own fixture console (packages/native/test/packs/
 *  console-fixture), its TS-only cart pack, and trackfix, the fixture tracker cart on that console
 *  (console-fixture/tracker). */
export const fixturePackDirs = (packsBuildRoot) => ({
  consolefix: join(packsBuildRoot, "consolefix", "1.0.0"),
  consolefixCart: join(packsBuildRoot, "consolefix-cart", "1.0.0"),
  trackfix: join(packsBuildRoot, "trackfix", "1.0.0"),
});

const fwd = (p) => p.replaceAll("\\", "/");

/**
 * The defines every native test bundle carries (test-native/_defines.ts is where a test reads them), values already
 * JSON-encoded, for `bundleNative`'s `defines`.
 *   cfgDir             the scratch RETROPLUG_USER_CONFIG_DIR, in forward slashes
 *   outFile            the bundle's own path (__SELF_BUNDLE__)
 *   resourcesDir       the sibling resources dir (ROMs, manuals, ...)
 *   packsBuildRoot     the build's pack root, where the fixture packs are
 *   trackfixRenderSav  the battery the runner writes once for the CLI's render leg
 */
export function nativeDefines({ cfgDir, outFile, resourcesDir, packsBuildRoot, trackfixRenderSav }) {
  const packs = fixturePackDirs(packsBuildRoot);
  return {
    __CONFIG_DIR__: JSON.stringify(cfgDir),
    // Injected into the bundle so a test can locate real ROMs by absolute path (native slurps them).
    __RESOURCES_DIR__: JSON.stringify(resourcesDir),
    // The embedded mGB synth's ROM, which the mgb package owns (its manifest's `retroplug.embed`): a case that needs
    // the file reads it from the package, and a case that wants the bytes the build bakes in asks the backend for the
    // marker.
    __MGB_ROM__: JSON.stringify(join(REPO, "packages/mgb/rom/mGB.gb")),
    // The pack folders a packless file loads from (test-native/packless).
    __CONSOLEFIX_PACK__: JSON.stringify(fwd(packs.consolefix)),
    __TRACKFIX_PACK__: JSON.stringify(fwd(packs.trackfix)),
    __CONSOLEFIX_CART_PACK__: JSON.stringify(fwd(packs.consolefixCart)),
    __CONSOLEFIX_ROMS__: JSON.stringify(fwd(join(REPO, "packages/native/test/packs/console-fixture/roms"))),
    __PACKS_BUILD_DIR__: JSON.stringify(fwd(packsBuildRoot)),
    // The parity suite's baselines live beside its cases; a recording re-runs its own bundle per case.
    __PARITY_DIR__: JSON.stringify(fwd(join(TEST_DIR, "parity"))),
    __SELF_BUNDLE__: JSON.stringify(fwd(outFile)),
    // The kit compiler's byte baseline, the one record it is held to: kit-baseline.test.ts reads it and, under
    // RP_KIT_GOLDEN_UPDATE=1, records it.
    __KIT_GOLDEN__: JSON.stringify(fwd(join(REPO, "packages/native/test/audio/golden/kit-baseline.json"))),
    // The edge banks kit-compile.test.ts holds the compiler to, recorded beside the baseline under its rules.
    __KIT_EDGES_GOLDEN__: JSON.stringify(fwd(join(REPO, "packages/native/test/audio/golden/kit-edges.json"))),
    // The render baseline, the WAVs engine jobs write (render-baseline.test.ts reads it and, under
    // RP_RENDER_GOLDEN_UPDATE=1, records it).
    __RENDER_GOLDEN__: JSON.stringify(fwd(join(TEST_DIR, "golden/render-baseline.json"))),
    // The battery tools/make-sav.mjs writes for the CLI's render leg, which render-cli holds to the baseline's
    // trackfix battery.
    __TRACKFIX_RENDER_SAV__: JSON.stringify(fwd(trackfixRenderSav)),
  };
}
