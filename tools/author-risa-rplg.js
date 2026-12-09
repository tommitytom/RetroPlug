// Author a risa `.rplg.zip` fixture (ROM embedded + the authored .srm battery) for the reaper risa
// host-sync render: esbuild author-risa-rplg.ts (injecting the ROM + output path) and run it on
// retroplug-host, which EXPORTS a PKZIP `.rplg.zip`. Counterpart of tools/author-nes-rplg.js (n8-midi)
// and tools/author-lsdj-rplg.js.
//
//   node tools/author-risa-rplg.js [ROM] [OUT.rplg.zip]
//     ROM   default under $RETROPLUG_RESOURCES_DIR/roms/risa/ when that is set,
//           <repo>/../resources/roms/risa/ otherwise
//     OUT   default build/risa.rplg.zip
//
// The ROM lives in the sibling resources tree (like the LSDj ones), so this exits 0 with a notice when
// it isn't present - the render script skips rather than failing a resource-less checkout.
//
// risa is a pack no product links: the bundle is built through the native runner's shared step with the cart in its
// must-load list, and the host runs with RETROPLUG_PACK_PATH at the cart's staged folder (build it first:
// `cmake --build build --target retroplug-risa-pack retroplug-dev-packs -j$(nproc)`; Mesen is staged beside the host).
const { execFileSync } = require("child_process");
const { resolve, dirname } = require("path");
const { mkdirSync, existsSync } = require("fs");
const { pathToFileURL } = require("url");

const REPO = resolve(__dirname, "..");
const PKG = resolve(REPO, "packages/retroplug");
const HOST = process.env.RETROPLUG_HOST || resolve(REPO, "build/bin/retroplug-host");
const PACKS_BUILD = process.env.RETROPLUG_PACKS_BUILD || resolve(REPO, "build/packs");

// The sibling resources tree, or the one RETROPLUG_RESOURCES_DIR names (as the native test runner reads it); an
// explicit ROM argument is still resolved against the repo.
const RESOURCES = process.env.RETROPLUG_RESOURCES_DIR
  ? resolve(process.env.RETROPLUG_RESOURCES_DIR)
  : resolve(REPO, "..", "resources");
const ROM = process.argv[2]
  ? resolve(REPO, process.argv[2])
  : resolve(RESOURCES, "roms/risa/risa-v2.3.0/risa-2.3.0-pal.nes");
const OUT = resolve(process.argv[3] || resolve(REPO, "build/risa.rplg.zip"));

if (!existsSync(ROM)) {
  console.log(`[author-risa-rplg] SKIP: risa ROM not found at ${ROM}`);
  process.exit(0);
}

mkdirSync(dirname(OUT), { recursive: true });
const bundle = resolve(REPO, "build/native/author-risa-rplg.js");
mkdirSync(dirname(bundle), { recursive: true });

(async () => {
  const lib = (name) => import(pathToFileURL(resolve(PKG, "scripts/lib", name)).href);
  const { bundleNative } = await lib("nativeBundle.mjs");
  const { cartPackDir } = await lib("cartTests.mjs");
  const { generate } = await lib("packages.mjs");
  const pack = cartPackDir("risa", PACKS_BUILD);
  if (!existsSync(resolve(pack, "pack.json"))) {
    console.error(
      `the risa pack is not built: ${pack}\n` +
        "build it:  cmake --build build --target retroplug-risa-pack -j$(nproc)",
    );
    process.exit(1);
  }
  // The generated package registries first (docs/modular-graph-phase-f1-design.md section 3): the bundle reads the
  // desktop product's, so a standalone run in a tree nothing has built yet has none to bundle.
  generate({ product: "desktop" });
  await bundleNative({
    file: resolve(PKG, "test-native/author-risa-rplg.ts"),
    outFile: bundle,
    product: "desktop",
    modePacks: ["mesen", "risa"],
    sourcefile: "author-risa-rplg.packs-entry.js",
    defines: {
      __RISA_ROM__: JSON.stringify(ROM),
      __RPLG_OUT__: JSON.stringify(OUT),
    },
  });

  execFileSync(HOST, [bundle], { stdio: "inherit", env: { ...process.env, RETROPLUG_PACK_PATH: pack } });
  console.log(`authored ${OUT}`);
})().catch((e) => {
  console.error(`author-risa-rplg: ${e?.message ?? e}`);
  process.exit(1);
});
