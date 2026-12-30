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

/** Select `row` on the menu or modal that is up, then pump until `shows` holds, which must not hold before. */
async function press(row: string, shows: () => boolean): Promise<void> {
  expect(navTo(row)).toBeTruthy();
  ui.tapKey(Key.Enter);
  await pumpUntil(shows, `what ${row} leads to`);
}

/** Load... on the open menu with the file browser answering `path`. */
async function load(path: string, shows: () => boolean): Promise<void> {
  g.__rp_openFileBrowser = () => (g.__rp_onFileBrowserResult as (p: string) => void)(path);
  await press("Load...", shows);
}

async function openMenu(): Promise<void> {
  ui.tapKey(Key.Esc);
  await pumpUntil(() => ui.findByText("Load...") != null, "the menu");
}

const has = (text: string) => (): boolean => ui.findByText(text) != null;
const lacks = (text: string) => (): boolean => ui.findByText(text) == null;

function dismissedOnDisk(): string[] {
  const bytes = createRealBackend().readFile(createRealBackend().configDir() + "/config.json");
  const doc = JSON.parse(new TextDecoder().decode(bytes!)) as { packs?: { dismissedHints?: string[] } };
  return doc.packs?.dismissedHints ?? [];
}

test("the row shows for a cart ROM, Don't Suggest hides and keeps it, and Install... installs the pack", async () => {
  expect(ui.boot()).toBeTruthy();
  await pumpUntil(has("Load..."), "the start menu");
  const served = await serveIndex([
    { id: "consolefix", version: "1.0.0" },
    { id: "consolefix-cart", version: "1.0.0" },
  ]);
  try {
    await checkIndexInApp();
    const be = createRealBackend();
    const rom2 = ui.romDir() + "/cart2.rpfix";
    const sha2 = hex(await settle(crypto.subtle.digest("SHA-256", be.readFile(rom2)!)));

    await load(rom2, () => ui.findByTestId("tile-0") != null);
    await openMenu();
    await pumpUntil(() => ui.findByTextContaining(ROW) != null, "the suggested pack row");
    await press(ROW, has("License: MIT"));
    expect(ui.findByText("Install...") != null).toBeTruthy();
    const dismiss = "Don't Suggest for This ROM";
    await press(dismiss, () => ui.findByText(dismiss) == null && dismissedOnDisk().length > 0);
    expect(dismissedOnDisk()).toEqual([sha2]);
    await openMenu();
    expect(ui.findByTextContaining(ROW) == null).toBeTruthy();

    // Another ROM the same pack matches is not dismissed with it.
    await load(ui.romDir() + "/cart.rpfix", lacks("Load..."));
    await openMenu();
    await pumpUntil(() => ui.findByTextContaining(ROW) != null, "the suggested pack row of the other ROM");
    await press(ROW, has("Install..."));
    await press("Install...", has("Suggested Pack"));
    await press("Console fixture cart 1.0.0", has("Install"));
    await press("Install", has("Pack Installed"));
    await press("OK", lacks("Pack Installed"));
    await openMenu();
    // The app recomputes the hint after an install from reads of the ROM file, which no pump count bounds.
    await pumpUntil(() => ui.findByTextContaining(ROW) == null, "the installed pack's row to go");
    expect(ui.findByTextContaining(ROW) == null).toBeTruthy(); // installed: the cart matches nothing to add
  } finally {
    delete g.__rp_openFileBrowser;
    await settle(served.close());
  }
});
