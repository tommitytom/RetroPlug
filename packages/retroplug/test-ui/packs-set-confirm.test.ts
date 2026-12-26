// Settings > Packs > Available > Install of a pack that needs another confirms the whole set in the offer modal
// (docs/downloadable-packs-part5-design.md). The runner stages the consolefix and consolefix-cart archives and
// puts neither on the pack path (run-ui-tests.mjs, PACK_FILES); the app holds the index once Check Now ran in it.
import { test, expect, ui, navTo, Key, settle } from "ui-harness";
import { serveIndex, pumpUntil } from "./_packIndexFixture";

function open(row: string): void {
  expect(navTo(row)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

test("Install of the cart pack offers it with the console it needs, installs both, and both load", async () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const served = await serveIndex([
    { id: "consolefix", version: "1.0.0" },
    { id: "consolefix-cart", version: "1.0.0" },
  ]);
  try {
    open("Settings");
    open("Packs");
    open("Available");
    open("Check Now");
    await pumpUntil(() => ui.findByText("Index: checked less than a minute ago") != null, "the index check");

    open("Console fixture cart 1.0.0");
    open("Install 1.0.0");
    await pumpUntil(() => ui.findByTextContaining("Console fixture cart 1.0.0") != null, "the offer");
    expect(ui.findByText("Cancel") != null).toBeTruthy();
    open("Console fixture cart 1.0.0");
    expect(ui.findByTextContaining("Console fixture 1.0.0") != null).toBeTruthy();
    expect(ui.findByTextContaining("License: MIT") != null).toBeTruthy();
    expect(ui.findByTextContaining("ROM: Cart fixture (MIT)") != null).toBeTruthy();
    expect(ui.findByTextContaining("ROM: Cart fixture (battery) (MIT)") != null).toBeTruthy();
    open("Install 2 Packs");
    await pumpUntil(() => ui.findByText("Packs Installed") != null, "the install");
    expect(ui.findByTextContaining("consolefix 1.0.0 is installed and loaded.") != null).toBeTruthy();
    expect(ui.findByTextContaining("consolefix-cart 1.0.0 is installed and loaded.") != null).toBeTruthy();
    open("OK");
    ui.pump(20);

    for (let i = 0; i < 4 && ui.findByText("Install from File...") == null; i++) {
      ui.tapKey(Key.Esc);
      ui.pump(8);
    }
    if (ui.findByText("Install from File...") == null) {
      open("Settings");
      open("Packs");
    }
    expect(ui.findByTextContaining("Console fixture 1.0.0 - loaded") != null).toBeTruthy();
    expect(ui.findByTextContaining("Console fixture cart 1.0.0 - loaded") != null).toBeTruthy();
  } finally {
    await settle(served.close());
  }
});
