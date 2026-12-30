// What a test-ui file needs from the runner (scripts/run-ui-tests.mjs), one record per slug (its path under test-ui,
// without `.test.ts`). A slug with no record runs with the mode's own packs and stages nothing. The fixture packs are
// staged under build/packs (retroplug-ts-fixture-packs, retroplug-consolefix-pack, retroplug-consolefix-cart-pack,
// retroplug-trackfix-pack).
//   packs                 The development packs on RETROPLUG_PACK_PATH, in id names. A pack refused by design
//                         (tsfix-throws) is on the path but not in mustLoad.
//   mustLoad              The packs the host must have loaded, which the bundle's __MODE_PACKS__ gets on top of the
//                         mode's own; defaults to `packs`.
//   stagesConsole         The file installs or stages the fixture console itself: its cases start with no console
//                         loaded, so the --packs mode puts none on the path. The runner stages the consolefix and
//                         consolefix-cart archives under ui.romDir() and writes the fixture ROMs a case drops.
//   archives              [id, version] pairs staged as `<id>-<version>.rppack` under ui.romDir(), made from the
//                         fixture's staged folder with its manifest at that version.
//   folders               Fixture ids copied as development folders under ui.romDir().
//   saved                 The folders are in config.json's Development packs before the host starts.
//   checkUpdatesAtLaunch  config.json has the launch update check on before the host starts (the index is a missing
//                         file, so the check fails at once and never reaches the network).
export const FILES = {
  "packs-ts-fixture": { packs: ["tsfix", "tsfix-throws", "tsfix-guard", "tsfix-kind"], mustLoad: [] },
  "audio-routing-pins": { packs: ["consolefix"] },
  files: { packs: ["consolefix"] },
  "menu-inactive-hold": { packs: ["consolefix"] },
  "packs-settings": { packs: ["consolefix"], archives: [["tsfix", "1.0.0"], ["tsfix", "1.0.1"]] },
  // The cart's ROMs are its build's (retroplug-consolefix-cart-pack stages them), so the test reads them from the
  // pack's own folder; the cart loads at launch behind consolefix (a pack whose platform another pending pack provides
  // is held back).
  "packs-rom-pick": { packs: ["consolefix", "consolefix-cart"] },
  "packs-cart-hint": { packs: ["consolefix"], stagesConsole: true },
  // trackfix, the fixture tracker cart (console-fixture/tracker), a TS-only pack on the fixture console.
  "trackfix-menu": { packs: ["consolefix", "trackfix"] },
  "trackfix-settings": { packs: ["consolefix", "trackfix"] },
  "trackfix-construct-row": { packs: ["consolefix", "trackfix"] },
  "menu-action-cycler": { packs: ["consolefix", "trackfix"] },
  "menu-action-cycler-mouse": { packs: ["consolefix", "trackfix"] },
  "overlay-actions": { packs: ["consolefix", "trackfix"] },
  "trackfix-overlay": { packs: ["consolefix", "trackfix"] },
  "recent-trackfix": { packs: ["consolefix", "trackfix"] },
  "working-song-trackfix": { packs: ["consolefix", "trackfix"] },
  "packs-missing-install": { archives: [["tsfix", "1.0.0"]] },
  "packs-development": { folders: ["tsfix"] },
  "packs-development-launch": { folders: ["tsfix"], saved: true },
  "packs-available": { archives: [["tsfix", "1.0.0"], ["tsfix", "1.0.1"]] },
  "packs-update": { archives: [["tsfix", "1.0.0"], ["tsfix", "1.0.1"]] },
  "packs-launch-check": { checkUpdatesAtLaunch: true },
  // One slug per state (a pack installed live stays installed for the rest of its file).
  "packs-native-install": { stagesConsole: true },
  "packs-rom-offer": { stagesConsole: true },
  "packs-rom-offer-cart": { stagesConsole: true },
  "packs-rom-lookup": { stagesConsole: true },
  "packs-missing-offer": { stagesConsole: true },
  "packs-set-confirm": { stagesConsole: true },
};
