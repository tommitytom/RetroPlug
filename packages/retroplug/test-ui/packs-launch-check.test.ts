// The opt-in launch check (Settings > Packs, "Check for Updates at Launch"): the runner writes the setting on in
// config.json before the host starts (run-ui-tests.mjs, PACK_FILES) and points the index at a missing file, so the
// check at the first mount fails at once with no network, and Available shows that failure rather than the "not
// checked yet" a run with the setting off shows (packs-available). The fetch is async, so the row is waited for.
import { test, expect, ui, navTo, Key } from "ui-harness";
import { pumpUntil } from "./_packIndexFixture";

test("the launch check runs at the first mount when the setting is on", async () => {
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
  await pumpUntil(() => ui.findByTextContaining("Index: the index could not be fetched (") != null, "the failed check");
  expect(ui.findByText("Index: not checked yet") == null).toBeTruthy();
});
