// The first module of every bundle the native runner builds, in both modes (scripts/run-native-tests.mjs,
// docs/downloadable-packs-part2a-plan.md): the launch packs' app and consoles halves commit into this bundle's
// registries before any of the test's own modules evaluate (a top-level await: the modules imported after this one
// wait for it), and a run whose mode's packs did not load fails here, naming why, rather than in whichever case first
// needs a NES.
import { loadAppPacks, packStatus } from "../src/packs/loadPacks";

// The packs this run's mode must have loaded (the runner's MODE.packs): Mesen alone; a cart test's cart joins it through
// the routing (scripts/lib/cartTests.mjs).
declare const __MODE_PACKS__: string[];

await loadAppPacks();
const status = packStatus();
for (const id of __MODE_PACKS__) {
  if (!status.loaded[id]) throw new Error(`the ${id} pack did not load: ${JSON.stringify(status)}`);
}
