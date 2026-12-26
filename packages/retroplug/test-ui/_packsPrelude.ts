// The first module of every bundle the UI runner builds, in both modes (scripts/run-ui-tests.mjs,
// docs/downloadable-packs-part2-design.md): the launch packs' app and consoles halves commit into this bundle's
// registries before any of the test's own modules evaluate (a top-level await: the modules imported after this one
// wait for it), and a run whose mode's packs did not load fails here, naming why, rather than in whichever case first
// needs a console.
// The UI tier needs it too: a UI test's bundle runs in the UI's own context, and a file that imports the shell's stores
// (working-song-trackfix, recent-trackfix, kit-compile, scriptedRenders.ts's users) carries its own copy of the
// registries, apart from the UI bundle's, which loadUiPacks() fills.
import { loadAppPacks, packStatus } from "../src/packs/loadPacks";

// The packs this run's mode must have loaded (the runner's MODE.packs: the fixture console in the pack mode, none in
// the default), and a fixture file's fixture packs.
declare const __MODE_PACKS__: string[];

await loadAppPacks();
const status = packStatus();
for (const id of __MODE_PACKS__) {
  if (!status.loaded[id]) throw new Error(`the ${id} pack did not load: ${JSON.stringify(status)}`);
}
