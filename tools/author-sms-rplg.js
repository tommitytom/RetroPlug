// Author an smsggdj `.rplg.zip` fixture (ROM embedded + the authored battery + a savestate holding the
// loaded, ARMED song) for the reaper SMS host-sync render: esbuild author-sms-rplg.ts (injecting the
// ROM + output path) and run it on retroplug-host, which EXPORTS a PKZIP `.rplg.zip`. Counterpart of
// tools/author-risa-rplg.js (risa) and tools/author-nes-rplg.js (n8-midi).
//
// Authors either machine's fixture - smsggdj's Master System and Game Gear builds share the protocol
// and differ only in which pins carry it, so the machine is derived from the ROM's extension.
//
//   node tools/author-sms-rplg.js [ROM] [OUT.rplg.zip]
//     ROM   default resources/roms/smsggdj_v0_45.sms  (.gg authors the Game Gear fixture)
//     OUT   default build/sms.rplg.zip
//
// Unlike the risa/LSDj ROMs this one is committed in-repo, so the usual "skip when the sibling
// resources tree is absent" case does not arise - but the guard is kept so an explicit override to a
// missing path still exits 0 rather than failing a render script.
//
// smsggdj is a pack no product links: the bundle is built through the native runner's shared step with the cart in its
// must-load list, and the host runs with RETROPLUG_PACK_PATH at the cart's staged folder (build it first:
// `cmake --build build --target retroplug-smsggdj-pack retroplug-dev-packs -j$(nproc)`; Mesen is staged beside the
// host).
const { execFileSync } = require("child_process");
const { resolve, dirname } = require("path");
const { mkdirSync, existsSync } = require("fs");
const { pathToFileURL } = require("url");

const REPO = resolve(__dirname, "..");
const PKG = resolve(REPO, "packages/retroplug");
const HOST = process.env.RETROPLUG_HOST || resolve(REPO, "build/bin/retroplug-host");
const PACKS_BUILD = process.env.RETROPLUG_PACKS_BUILD || resolve(REPO, "build/packs");

const ROM = resolve(REPO, process.argv[2] || "resources/roms/smsggdj_v0_45.sms");
const MACHINE = ROM.toLowerCase().endsWith(".gg") ? "gg" : "sms";
const OUT = resolve(process.argv[3] || resolve(REPO, `build/${MACHINE}.rplg.zip`));

if (!existsSync(ROM)) {
  console.log(`[author-sms-rplg] SKIP: smsggdj ROM not found at ${ROM}`);
  process.exit(0);
}

mkdirSync(dirname(OUT), { recursive: true });
const bundle = resolve(REPO, `build/native/author-${MACHINE}-rplg.js`);
mkdirSync(dirname(bundle), { recursive: true });

(async () => {
  const lib = (name) => import(pathToFileURL(resolve(PKG, "scripts/lib", name)).href);
  const { bundleNative } = await lib("nativeBundle.mjs");
  const { cartPackDir } = await lib("cartTests.mjs");
  const { generate } = await lib("packages.mjs");
  const pack = cartPackDir("smsggdj", PACKS_BUILD);
  if (!existsSync(resolve(pack, "pack.json"))) {
    console.error(
      `the smsggdj pack is not built: ${pack}\n` +
        "build it:  cmake --build build --target retroplug-smsggdj-pack -j$(nproc)",
    );
    process.exit(1);
  }
  // The generated package registries first (docs/modular-graph-phase-f1-design.md section 3): the bundle reads the
  // desktop product's, so a standalone run in a tree nothing has built yet has none to bundle.
  generate({ product: "desktop" });
  await bundleNative({
    file: resolve(PKG, "test-native/author-sms-rplg.ts"),
    outFile: bundle,
    product: "desktop",
    modePacks: ["mesen", "smsggdj"],
    sourcefile: "author-sms-rplg.packs-entry.js",
    defines: {
      __SMS_ROM__: JSON.stringify(ROM),
      __SMS_MACHINE__: JSON.stringify(MACHINE),
      __RPLG_OUT__: JSON.stringify(OUT),
    },
  });

  execFileSync(HOST, [bundle], { stdio: "inherit", env: { ...process.env, RETROPLUG_PACK_PATH: pack } });
  console.log(`authored ${OUT}`);
})().catch((e) => {
  console.error(`author-sms-rplg: ${e?.message ?? e}`);
  process.exit(1);
});
