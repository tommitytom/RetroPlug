// An installed pack's update from the signed index (Settings > Packs): with tsfix 1.0.0 installed from a file and an
// index offering 1.0.1, Check Now makes the Packs row read "(Updates)" and the pack's submenu offer "Update to 1.0.1";
// the update installs but takes effect at the next launch, and the row says so. The runner stages the archives under
// ui.romDir() (run-ui-tests.mjs, PACK_FILES).
import { test, expect, ui, navTo, Key, settle } from "ui-harness";
import { serveTsfixIndex, pumpUntil } from "./_packIndexFixture";

const g = globalThis as Record<string, unknown>;
type Status = { loaded: Record<string, string[]> };
const status = (): Status => (g.__rp_packStatus as () => Status)();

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

function open(row: string): void {
  expect(navTo(row)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

test("an index's newer version is offered as an update and waits for the next launch", async () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);

  g.__rp_openFileBrowser = () =>
    (g.__rp_onFileBrowserResult as (p: string) => void)(ui.romDir() + "/tsfix-1.0.0.rppack");
  showPacks();
  open("Install from File...");
  ui.pump(40);
  expect(ui.findByTextContaining("tsfix 1.0.0 is installed and loaded.") != null).toBeTruthy();
  expect(navTo("OK")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(20);

  const served = await serveTsfixIndex(["1.0.0", "1.0.1"]);
  try {
    showPacks();
    expect(ui.findByTextContaining("Packs (Updates)") == null).toBeTruthy();
    open("Available");
    expect(navTo("Check Now")).toBeTruthy();
    ui.tapKey(Key.Enter);
    await pumpUntil(() => ui.findByText("Index: checked less than a minute ago") != null, "the index check");

    // The Settings tree stays on screen while Packs is open: its row announces the update.
    expect(ui.findByTextContaining("Packs (Updates)") != null).toBeTruthy();

    showPacks();
    open("TS fixture pack 1.0.0 - loaded");
    expect(navTo("Update to 1.0.1")).toBeTruthy();
    ui.tapKey(Key.Enter);
    await pumpUntil(
      () => ui.findByTextContaining("tsfix 1.0.1 takes effect at the next launch (1.0.0 is loaded).") != null,
      "the update",
    );
    expect(navTo("OK")).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(20);

    expect(status().loaded.tsfix).toEqual(["app", "ui"]);
    showPacks();
    expect(ui.findByTextContaining("TS fixture pack 1.0.0 - update at next launch") != null).toBeTruthy();
  } finally {
    await settle(served.close());
  }
});
