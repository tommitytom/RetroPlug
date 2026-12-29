// A ROM a cart pack matches gets a Suggested Pack row in its system's menu (docs/downloadable-packs-part5-design.md).
// The runner puts consolefix on RETROPLUG_PACK_PATH and stages cart.rpfix and cart2.rpfix (test-ui/_files.mjs);
// the app holds the index only once Settings > Packs > Available > Check Now ran in it (the app and the
// test bundle keep separate pack indexes).
import { test, expect, ui, navTo, Key, settle } from "ui-harness";
import { createRealBackend } from "../src/realBackend";
import { serveIndex, pumpUntil, checkIndexInApp } from "./_packIndexFixture";

const g = globalThis as Record<string, unknown>;
const ROW = "Suggested Pack: Console fixture cart";
const hex = (b: ArrayBuffer): string => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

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

function openMenu(): void {
  ui.tapKey(Key.Esc);
  ui.pump(8);
}

function dismissedOnDisk(): string[] {
  const bytes = createRealBackend().readFile(createRealBackend().configDir() + "/config.json");
  const doc = JSON.parse(new TextDecoder().decode(bytes!)) as { packs?: { dismissedHints?: string[] } };
  return doc.packs?.dismissedHints ?? [];
}

test("the row shows for a cart ROM, Don't Suggest hides and keeps it, and Install... installs the pack", async () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const served = await serveIndex([
    { id: "consolefix", version: "1.0.0" },
    { id: "consolefix-cart", version: "1.0.0" },
  ]);
  try {
    await checkIndexInApp();
    const be = createRealBackend();
    const rom2 = ui.romDir() + "/cart2.rpfix";
    const sha2 = hex(await settle(crypto.subtle.digest("SHA-256", be.readFile(rom2)!)));

    load(rom2);
    expect(ui.findByTestId("tile-0") != null).toBeTruthy();
    openMenu();
    await pumpUntil(() => ui.findByTextContaining(ROW) != null, "the suggested pack row");
    press(ROW);
    expect(ui.findByText("License: MIT") != null).toBeTruthy();
    expect(ui.findByText("Install...") != null).toBeTruthy();
    press("Don't Suggest for This ROM");
    expect(dismissedOnDisk()).toEqual([sha2]);
    openMenu();
    for (let i = 0; i < 3 && ui.findByText("Load...") == null; i++) openMenu();
    expect(ui.findByText("Load...") != null).toBeTruthy();
    expect(ui.findByTextContaining(ROW) == null).toBeTruthy();

    // Another ROM the same pack matches is not dismissed with it.
    load(ui.romDir() + "/cart.rpfix");
    openMenu();
    await pumpUntil(() => ui.findByTextContaining(ROW) != null, "the suggested pack row of the other ROM");
    press(ROW);
    press("Install...");
    expect(ui.findByText("Suggested Pack") != null).toBeTruthy();
    press("Console fixture cart 1.0.0");
    press("Install");
    await pumpUntil(() => ui.findByText("Pack Installed") != null, "the install");
    press("OK");
    ui.pump(30);
    openMenu();
    await pumpUntil(() => ui.findByText("Load...") != null, "the menu");
    // The app recomputes the hint after an install from reads of the ROM file, which no pump count bounds.
    await pumpUntil(() => ui.findByTextContaining(ROW) == null, "the installed pack's row to go");
    expect(ui.findByTextContaining(ROW) == null).toBeTruthy(); // installed: the cart matches nothing to add
  } finally {
    delete g.__rp_openFileBrowser;
    await settle(served.close());
  }
});
