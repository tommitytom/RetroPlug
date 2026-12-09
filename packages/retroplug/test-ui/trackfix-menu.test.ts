// trackfix's ui half loads: a trackfix ROM opened in the app gets the pack's Trackfix menu with its Patches asset list,
// whose rows are action-cyclers (`[0] SQR < Export... >`). The runner puts consolefix and trackfix on
// RETROPLUG_PACK_PATH for this file (run-ui-tests.mjs, PACK_TESTS) and stages the pack's ROMs.
import { test, expect, ui, navTo, Key } from "ui-harness";

const g = globalThis as Record<string, unknown>;

function press(row: string): void {
  expect(navTo(row)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

/** Load... on the open menu with the file browser answering `path`. */
function load(path: string): void {
  g.__rp_openFileBrowser = () => (g.__rp_onFileBrowserResult as (p: string) => void)(path);
  press("Load...");
  ui.pump(30);
}

test("a trackfix ROM's menu offers Trackfix > Patches with its action-cycler rows", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  load(ui.romDir() + "/trackfix.rpfix");
  expect(ui.findByTestId("tile-0") != null).toBeTruthy();
  ui.tapKey(Key.Esc);
  ui.pump(8);
  expect(navTo("Trackfix")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(navTo("Patches")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(navTo("[0] ")).toBeTruthy();
  // The row is several labels laid out as columns; focused().text composes them in tree order.
  expect(ui.focused()?.text).toBe("[0] SQR < Export... >");
});
