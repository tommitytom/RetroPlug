// The esbuild plugin the test runners (run-ui-tests.mjs, lib/nativeBundle.mjs) bundle with.
//
// A runner's bundles leave the host's contract modules external, and esbuild keeps every subpath of an external
// package external, so `@retroplug/testing/tjs` would stay external beside the contract `@retroplug/testing`. The host
// serves only the contract modules, so the helper subpaths below are resolved to their files and bundled: they are
// stateless, so a copy per bundle is harmless. Any other `@retroplug/testing/<x>` is left to esbuild's default
// (external), so a subpath that is not listed here fails loudly at load.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TESTING_TS = fileURLToPath(new URL("../../../testing/ts/", import.meta.url));

/** The stateless helper subpaths of `@retroplug/testing` a bundle holds, each mapped to its file. */
const HELPERS = new Map(
  ["audio", "tjs"].map((name) => [`@retroplug/testing/${name}`, `${TESTING_TS}${name}.ts`]),
);

for (const file of HELPERS.values()) {
  if (!existsSync(file)) throw new Error(`testBundle: helper ${file} does not exist`);
}

export const bundleTestingHelpers = () => ({
  name: "bundle-testing-helpers",
  setup(b) {
    b.onResolve({ filter: /^@retroplug\/testing\/./ }, (args) => {
      const path = HELPERS.get(args.path);
      return path === undefined ? undefined : { path };
    });
  },
});
