// Settings > Packs in the real app on the headless display (docs/downloadable-packs-m4b-design.md section 3): the page
// lists the packs, Install from File... installs the TS fixture pack's archive and loads it now, a second version waits
// for the next launch, Remove then Keep round-trip, and the same version again is refused. The runner stages the
// archives under ui.romDir() (test-ui/_files.mjs). The test holds the page to every pack the mode loaded,
// each by its own name and version from the host's pack list (the runner composes the mode's packs, this file's
// fixture console and any cart it routes), and to the packages every desktop build links being no pack row.
import { test, expect, ui, navTo, Key } from "ui-harness";

declare const __MODE_PACKS__: string[]; // the runner's MODE.packs plus the record's mustLoad: what must have loaded

const g = globalThis as Record<string, unknown>;
type Status = { loaded: Record<string, string[]> };
const status = (): Status => (g.__rp_packStatus as () => Status)();
/** The packs the host loaded, as the page reads them (src/packs/packHost.ts's PackInfo, the fields this test needs). */
const packList = (): { id: string; name?: string; version: string }[] =>
  JSON.parse((g.__rp_packList as () => string)());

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
  // Every loaded pack is a row by its own name and version.
  const loaded = packList();
  expect(loaded.map((p) => p.id).sort()).toEqual([...__MODE_PACKS__].sort());
  for (const p of loaded) {
    expect(ui.findByTextContaining(`${p.name ?? p.id} ${p.version}`) != null, `${p.id} has no row`).toBeTruthy();
  }
  // A package every desktop build links is no pack row. The harness has no find-all, so two of them are named.
  for (const linked of ["LSDj", "Launchpad"]) {
    expect(ui.findByTextContaining(linked) == null, `${linked} is linked, so no pack row`).toBeTruthy();
  }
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
