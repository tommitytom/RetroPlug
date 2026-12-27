#!/usr/bin/env node
// Bundle a test-native/*.test.ts into a SELF-CONTAINED .js that retroplug-host can eval directly on ANY machine (e.g.
// the arm64 handheld) with no Node at runtime. It builds with the shared base options (testBundle.mjs's
// baseBuildOptions, target es2020) and the runner's defines (nativeDefines), and nothing else of the runner's: no
// prelude, no external contract modules, no helper plugin. It bakes in a caller-chosen CONFIG_DIR (a writable path ON
// THE TARGET) instead of a runner-made scratch directory, so the same bundle runs off-box. Used for on-device
// profiling (dsp-bench). The other defines are the build tree's own pack root and a render-battery path nothing writes
// (CONFIG_DIR/metro.sav): a test that reads those needs the runner.
//
//   node tools/bundle-native-test.mjs <slug> <out.js> [configDir=/tmp/rp-cfg]
import { build } from "esbuild";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { generate } from "../packages/retroplug/scripts/lib/packages.mjs";
import { nativeDefines } from "../packages/retroplug/scripts/lib/nativeBundle.mjs";
import { baseBuildOptions } from "../packages/retroplug/scripts/lib/testBundle.mjs";
import { tsOptions } from "./ts-options.js";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PKG = join(REPO, "packages/retroplug");
const [slug, out, cfgDir = "/tmp/rp-cfg"] = process.argv.slice(2);
if (!slug || !out) {
  console.error("usage: node tools/bundle-native-test.mjs <slug> <out.js> [configDir]");
  process.exit(1);
}
const RES = join(REPO, "resources"); // dsp-bench uses the EMBEDDED mGB, so this is only a placeholder

// The generated package registries first (docs/modular-graph-phase-f1-design.md section 3): a test-native file reaches
// them through src, so a run in a fresh checkout has none to bundle.
generate();

await build({
  entryPoints: [join(PKG, "test-native", slug + ".test.ts")],
  ...baseBuildOptions({
    target: "es2020",
    define: nativeDefines({
      cfgDir,
      outFile: resolve(out),
      resourcesDir: RES,
      packsBuildRoot: join(REPO, "build/packs"),
      trackfixRenderSav: join(cfgDir, "metro.sav"),
    }),
  }),
  outfile: out,
  // Pinned rather than discovered (tools/ts-options.js): the entry is the shell's, whose tsconfig implies alwaysStrict.
  tsconfigRaw: tsOptions({ alwaysStrict: true }),
});
console.log(`bundled ${slug} -> ${out} (configDir=${cfgDir})`);
