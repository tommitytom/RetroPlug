// The opt-in launch check (Settings > Packs, "Check for Updates at Launch"): the runner writes the setting on in
// config.json before the host starts (run-ui-tests.mjs, PACK_FILES), and no index key is in the environment, so the
// check at the first mount refuses at once, with no network, and Available shows that refusal rather than the
// "not checked yet" a run with the setting off shows (packs-available). Once a build trusts an index key, the check
// instead fails to reach the runner's unreachable index URL and the row reads "the index could not be fetched".
import { test, expect, ui, navTo, Key } from "ui-harness";

test("the launch check runs at the first mount when the setting is on", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(60);
  expect(navTo("Settings")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(navTo("Packs")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(navTo("Available")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(ui.findByText("Index: not checked yet") == null).toBeTruthy();
  expect(ui.findByTextContaining("Index: this RetroPlug trusts no index key yet") != null).toBeTruthy();
});
