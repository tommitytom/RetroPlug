// Settings > Packs in the real app on the headless display (docs/downloadable-packs-m4b-design.md section 3): the page
// lists the packs, Install from File... installs the TS fixture pack's archive and loads it now, a second version waits
// for the next launch, Remove then Keep round-trip, and the same version again is refused. The runner stages the
// archives under ui.romDir() (run-ui-tests.mjs, PACK_FILES). The test holds the page to the mode's packs plus the
// fixture console this file runs with (the runner composes __MODE_PACKS__ from MODE.packs and PACK_TESTS): the fixture
// console is listed by its name, BlipToaster only in the pack mode (the default mode links it).
import { test, expect, ui, navTo, Key } from "ui-harness";

declare const __MODE_PACKS__: string[]; // the runner's MODE.packs plus PACK_TESTS: what must have loaded

const g = globalThis as Record<string, unknown>;
type Status = { loaded: Record<string, string[]> };
const status = (): Status => (g.__rp_packStatus as () => Status)();

/** The next file dialog answers `path`. */
function pickNext(path: string): void {
  g.__rp_openFileBrowser = () => (g.__rp_onFileBrowserResult as (p: string) => void)(path);
}

/** Settings > Packs open on the start menu (an empty project). */
function showPacks(): void {
  if (ui.findByText("Install from File...") != null) return;
  if (ui.findByTextContaining("Packs") == null) {
    expect(navTo("Settings")).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(8);
  }
  expect(navTo("Packs")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

/** Run the focused row, then dismiss the notice it raises after checking its body. */
function runAndConfirm(row: string, body: string): void {
  expect(navTo(row)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(40);
  expect(ui.findByTextContaining(body) != null).toBeTruthy();
  expect(navTo("OK")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(20);
}

test("Settings > Packs installs now, waits for the next launch, removes and keeps, and refuses a reinstall", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  expect(Object.keys(status().loaded).sort()).toEqual([...__MODE_PACKS__].sort());
  showPacks();
  expect(ui.findByTextContaining("Console fixture 1.0.0") != null).toBeTruthy();
  expect(ui.findByTextContaining("BlipToaster 0.") != null).toBe(__MODE_PACKS__.includes("bliptoaster"));
  expect(ui.findByText("(No Packs)") == null).toBeTruthy();
  expect(ui.findByText("TS Fixture Row") == null).toBeTruthy();

  pickNext(ui.romDir() + "/tsfix-1.0.0.rppack");
  runAndConfirm("Install from File...", "tsfix 1.0.0 is installed and loaded.");
  expect(status().loaded.tsfix).toEqual(["app", "ui"]);
  expect(ui.findByText("TS Fixture Row") != null).toBeTruthy();
  showPacks();
  expect(ui.findByTextContaining("TS fixture pack 1.0.0 - loaded") != null).toBeTruthy();

  pickNext(ui.romDir() + "/tsfix-1.0.1.rppack");
  runAndConfirm("Install from File...", "tsfix 1.0.1 takes effect at the next launch (1.0.0 is loaded).");
  showPacks();
  expect(navTo("TS fixture pack 1.0.0 - update at next launch")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(ui.findByText("Licence: MIT") != null).toBeTruthy();
  expect(ui.findByText("Next launch: 1.0.1") != null).toBeTruthy();
  expect(navTo("Remove at Next Launch")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(20);

  showPacks();
  expect(navTo("TS fixture pack 1.0.0 - removed at next launch")).toBeTruthy();
  // The pack's submenu may still be open from the Remove (the page keeps its expansion), and Enter would close it.
  if (ui.findByText("Next launch: removed") == null) {
    ui.tapKey(Key.Enter);
    ui.pump(8);
  }
  expect(navTo("Keep")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(20);
  showPacks();
  expect(ui.findByTextContaining("TS fixture pack 1.0.0 - loaded") != null).toBeTruthy();

  pickNext(ui.romDir() + "/tsfix-1.0.0.rppack");
  runAndConfirm("Install from File...", "a fix ships as a new version");
});
