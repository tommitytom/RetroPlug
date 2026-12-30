// Author an mGB `.rplg.zip` fixture: esbuild author-mgb-rplg.ts (injecting the output path) and
// run it on retroplug-host, which composes a store + exports the project (PKZIP → `.rplg.zip`; a plain
// `.rplg` is thin JSON only and is never loaded as a zip).
//
//   node tools/author-rplg.js [OUT.rplg.zip]   (default build/mgb.rplg.zip)
const { buildSync } = require("esbuild");
const { execFileSync } = require("child_process");
const { resolve, dirname } = require("path");
const { pathToFileURL } = require("url");
const { mkdirSync } = require("fs");

const REPO = resolve(__dirname, "..");
const PKG = resolve(REPO, "packages/retroplug");
const OUT = resolve(process.argv[2] || resolve(REPO, "build/mgb.rplg.zip"));
const HOST = process.env.RETROPLUG_HOST || resolve(REPO, "build/bin/retroplug-host");

mkdirSync(dirname(OUT), { recursive: true });
const bundle = resolve(REPO, "build/native/author-mgb-rplg.js");
mkdirSync(dirname(bundle), { recursive: true });

// The generated package registries first (docs/modular-graph-phase-f1-design.md section 3): the author script
// reaches them through src/appHost, so a standalone run in a tree nothing has built yet has none to bundle.
execFileSync(process.execPath, [resolve(PKG, "scripts/lib/packages.mjs")], { stdio: "inherit" });
// The options every test bundle is built with; the script adds what it injects.
(async () => {
  const { baseBuildOptions } = await import(pathToFileURL(resolve(PKG, "scripts/lib/testBundle.mjs")).href);
  buildSync({
    ...baseBuildOptions({
      target: "es2020",
      define: {
        __RPLG_OUT__: JSON.stringify(OUT),
      },
    }),
    entryPoints: [resolve(PKG, "test-native/author-mgb-rplg.ts")],
    outfile: bundle,
  });

  execFileSync(HOST, [bundle], { stdio: "inherit" });
  console.log(`authored ${OUT}`);
})();
