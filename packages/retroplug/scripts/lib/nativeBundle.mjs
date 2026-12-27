// The native runner's bundle step, shared: one esbuild call that turns a TypeScript entry into the bundle the native
// host (retroplug-host, retroplug-host-packs) evaluates. The native runner (scripts/run-native-tests.mjs) builds
// through it.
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

const { productGenerated } = createRequire(import.meta.url)("../../../../tools/product-generated.js");

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const REPO = resolve(PKG, "../..");
const TEST_DIR = join(PKG, "test-native");

/** The prelude every bundle starts with. */
export const PRELUDE = join(TEST_DIR, "_packsPrelude.ts");

/** The host's shared contract modules, which a bundle leaves external. */
export const EXTERNALS = setContracts("render");

/** esbuild leaves every subpath of an external package external, so `@retroplug/testing/audio` would stay one beside
 *  the contract `@retroplug/testing`; this resolves a helper subpath that is no contract (the host registers only
 *  the names in EXTERNALS) to its file, so the bundle holds it. */
const bundleTestingHelpers = {
  name: "bundle-testing-helpers",
  setup(b) {
    b.onResolve({ filter: /^@retroplug\/testing\/./ }, (args) => {
      if (EXTERNALS.includes(args.path)) return undefined;
      return { path: createRequire(args.importer || import.meta.url).resolve(args.path) };
    });
  },
};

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
    plugins: [bundleTestingHelpers, productGenerated({ dir: productTree(product) })].filter(Boolean),
    bundle: true,
    format: "esm",
    platform: "neutral",
    mainFields: ["module", "main"],
    // The prelude awaits at top level, which es2020 cannot express.
    target: "es2022",
    outfile: outFile,
    define: {
      "process.env.NODE_ENV": '"production"',
      __MODE_PACKS__: JSON.stringify(modePacks),
      ...defines,
    },
  });
}
