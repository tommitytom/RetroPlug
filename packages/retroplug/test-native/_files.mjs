// What a test-native file needs from the runner (scripts/run-native-tests.mjs), one record per slug (its path under
// test-native, without `.test.ts`). A slug with no record runs with the mode's own packs and a random power-on.
//   packs          The fixture packs the file loads, in id names (consolefix first), put on RETROPLUG_PACK_PATH and in
//                  the bundle's __MODE_PACKS__ on top of the mode's own.
//   deterministic  The file's cores power on in a fixed state (RETROPLUG_DETERMINISTIC=1, util/Determinism.hpp), as
//                  every file under parity/ does without a record.
// A file under packless/ loads what it needs itself, and a record for one is an error (checked by the runner).
export const FILES = {
  "param-republish": { packs: ["consolefix"] },
  "app-construct-edit": { packs: ["consolefix"] },
  "stage-node-midi": { packs: ["consolefix"] },
  "app-empty-sav": { packs: ["consolefix"] },
  "core-counters": { packs: ["consolefix"] },
  "speed-knob-fixture": { packs: ["consolefix"] },
  "insert-ring": { packs: ["consolefix"], deterministic: true },
  "trackfix-boot": { packs: ["consolefix", "trackfix"] },
  "trackfix-kit": { packs: ["consolefix", "trackfix"] },
  "app-song-recents-trackfix": { packs: ["consolefix", "trackfix"] },
  "trackfix-construct-carry": { packs: ["consolefix", "trackfix"] },
  "trackfix-working-song-save": { packs: ["consolefix", "trackfix"] },
  "project-role-union": { packs: ["consolefix", "trackfix"] },
  "render-baseline": { packs: ["consolefix", "trackfix"], deterministic: true },
  "render-chunks": { packs: ["consolefix", "trackfix"], deterministic: true },
  "render-cli": { packs: ["consolefix", "trackfix"], deterministic: true },
};
