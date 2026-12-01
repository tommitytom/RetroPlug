// A launch loads the Development packs config.json saves (docs/downloadable-packs-m4b-design.md section 1): the runner
// writes the TS fixture pack's folder into config.json before the host starts (run-ui-tests.mjs, PACK_FILES `saved`),
// the UI harness's launch (ensureAppLaunchPacks) loads it, and Settings > Packs > Development Packs shows it loaded.
import { test, expect, ui, navTo, Key } from "ui-harness";

const g = globalThis as Record<string, unknown>;
type Status = { loaded: Record<string, string[]> };
const status = (): Status => (g.__rp_packStatus as () => Status)();

test("the saved development folder loads at launch and its row says so", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  expect(status().loaded.tsfix).toEqual(["app", "ui"]);
  expect(ui.findByText("TS Fixture Row") != null).toBeTruthy();
  expect(navTo("Settings")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(navTo("Packs")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(ui.findByTextContaining("TS fixture pack 1.0.0 - loaded") != null).toBeTruthy();
  expect(navTo("Development Packs")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(navTo(" - loaded")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(ui.findByText("Pack: tsfix") != null).toBeTruthy();
});
