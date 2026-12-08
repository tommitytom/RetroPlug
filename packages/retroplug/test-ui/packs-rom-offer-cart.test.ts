// Load... on a cart ROM nothing opens offers the cart pack first and the console it needs under it, installs both, and
// opens the ROM (docs/downloadable-packs-part5b-plan.md, Task 5).
import { test, expect, ui, navTo, Key, settle } from "ui-harness";
import { serveIndex, pumpUntil, checkIndexInApp } from "./_packIndexFixture";

const g = globalThis as Record<string, unknown>;

function press(row: string): void {
  expect(navTo(row)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

test("Load... on a cart ROM lists the cart pack, installs its set, and opens the ROM", async () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const served = await serveIndex([
    { id: "consolefix", version: "1.0.0" },
    { id: "consolefix-cart", version: "1.0.0" },
  ]);
  try {
    await checkIndexInApp();
    const rom = ui.romDir() + "/cart.rpfix";
    g.__rp_openFileBrowser = () => (g.__rp_onFileBrowserResult as (p: string) => void)(rom);
    press("Load...");
    await pumpUntil(() => ui.findByText("No installed pack opens cart.rpfix.") != null, "the offer");
    expect(ui.findByTextContaining("Console fixture cart 1.0.0 (adds to this ROM)") != null).toBeTruthy();
    expect(ui.findByTextContaining("Console fixture 1.0.0") != null).toBeTruthy();
    press("Console fixture cart 1.0.0 (adds to this ROM)");
    expect(ui.findByText("License: MIT") != null).toBeTruthy();
    expect(ui.findByTextContaining("Console fixture 1.0.0") != null).toBeTruthy();
    expect(ui.findByTextContaining("Console fixture cart 1.0.0") != null).toBeTruthy();
    press("Install 2 Packs");
    await pumpUntil(() => ui.findByText("Packs Installed") != null, "the installs");
    expect(ui.findByTestId("tile-0") == null).toBeTruthy(); // the ROM waits for the result notice
    press("OK");
    ui.pump(30);
    expect(ui.findByTestId("tile-0") != null).toBeTruthy();
  } finally {
    delete g.__rp_openFileBrowser;
    await settle(served.close());
  }
});
