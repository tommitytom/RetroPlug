// The Missing Packs notice offers the packs the index has (docs/downloadable-packs-part5b-plan.md, Task 4). One host
// serves both cases, so they run in this order: the first has no index held or cached and a pack the index does not
// have, and the second reads the index the first fetched. The runner stages the archives and the fixture ROMs.
import { test, expect, ui, navTo, Key } from "ui-harness";
import { createRealBackend } from "../src/realBackend";
import { serveIndex, pumpUntil } from "./_packIndexFixture";

const g = globalThis as Record<string, unknown>;
const packStatus = (): { loaded: Record<string, string[]> } =>
  (g.__rp_packStatus as () => { loaded: Record<string, string[]> })();

function drop(name: string, systems: unknown[]): void {
  const be = createRealBackend();
  const project = `${ui.romDir()}/${name}.rplg`;
  const doc = { schemaVersion: "4", settings: {}, systems };
  expect(be.writeFile(project, new TextEncoder().encode(JSON.stringify(doc)))).toBeTruthy();
  ui.fileDrop(project, 0, 0);
  ui.pump(40);
}

function press(row: string): void {
  expect(navTo(row)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

test("the notice looks the index up, installs the pack it names, and lists only what is still missing", async () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const served = await serveIndex([
    { id: "consolefix", version: "1.0.0" },
    { id: "consolefix-cart", version: "1.0.0" },
  ]);
  try {
    expect(packStatus().loaded.consolefix == null).toBeTruthy();
    drop("rp-missing-offer", [
      { platform: "fixture", core: "consolefix", romPath: ui.romDir() + "/tone.rpfix",
        provenance: { platform: { id: "consolefix", name: "Console fixture", version: "1.0.0" } } },
      { platform: "zed-platform", core: "zed-core", romPath: ui.romDir() + "/tone.rpfix",
        provenance: { platform: { id: "zed", name: "Zed", version: "1.0.0" } } },
    ]);
    expect(ui.findByText("Missing Packs") != null).toBeTruthy();
    expect(ui.findByTextContaining("Console fixture: 1 system") != null).toBeTruthy();
    expect(ui.findByTextContaining("Zed: 1 system") != null).toBeTruthy();

    // Nothing is held or cached: the notice can only offer to look.
    await pumpUntil(() => ui.findByText("Look Up Online...") != null, "the cache read");
    expect(ui.findByText("Install Console fixture...") == null).toBeTruthy();
    press("Look Up Online...");
    await pumpUntil(() => ui.findByText("Install Console fixture...") != null, "the index check");
    expect(ui.findByText("Look Up Online...") == null).toBeTruthy();
    expect(ui.findByText("Install Zed...") == null).toBeTruthy(); // the index has no Zed

    // Cancel returns to the notice, which still lists both.
    press("Install Console fixture...");
    expect(ui.findByText("Missing Packs") == null).toBeTruthy();
    expect(ui.findByTextContaining("Console fixture 1.0.0") != null).toBeTruthy();
    press("Cancel");
    expect(ui.findByText("Missing Packs") != null).toBeTruthy();
    expect(ui.findByTextContaining("Zed: 1 system") != null).toBeTruthy();
    await pumpUntil(() => ui.findByText("Install Console fixture...") != null, "the offers");

    press("Install Console fixture...");
    press("Console fixture 1.0.0");
    press("Install");
    await pumpUntil(() => ui.findByTextContaining("consolefix 1.0.0 is installed and loaded.") != null, "the install");
    press("OK");
    ui.pump(30);

    expect(packStatus().loaded.consolefix).toBeTruthy();
    // The notice comes back for what is still missing, and only that.
    expect(ui.findByText("Missing Packs") != null).toBeTruthy();
    expect(ui.findByTextContaining("Zed: 1 system") != null).toBeTruthy();
    expect(ui.findByTextContaining("Console fixture: 1 system") == null).toBeTruthy();
    press("OK");
    ui.pump(20);
    expect(ui.findByText("Missing Packs") == null).toBeTruthy();
  } finally {
    await served.close();
  }
});

test("a held index offers a pack at once, with no Look Up Online...", async () => {
  drop("rp-missing-offer-held", [
    { platform: "gb", core: "sameboy", embeddedRom: "mgb",
      roles: [{ kind: "sameboy", config: {} }, { kind: "mgb", config: {} }, { kind: "consolefix-cart", config: {} }],
      provenance: { roles: { "consolefix-cart": { id: "consolefix-cart", name: "Console fixture cart" } } } },
  ]);
  expect(ui.findByText("Missing Packs") != null).toBeTruthy();
  await pumpUntil(() => ui.findByText("Install Console fixture cart...") != null, "the held index's offer");
  expect(ui.findByText("Look Up Online...") == null).toBeTruthy();
  press("Install Console fixture cart...");
  expect(ui.findByTextContaining("Console fixture cart 1.0.0") != null).toBeTruthy();
  press("Cancel");
  expect(ui.findByText("Missing Packs") != null).toBeTruthy();
  press("OK");
  ui.pump(20);
  expect(ui.findByText("Missing Packs") == null).toBeTruthy();
});
