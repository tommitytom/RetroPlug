// The Missing Packs notice offers the pack the index has (docs/downloadable-packs-part5b-plan.md, Task 4): a project
// whose placeholder names the fixture console, dropped with that pack not loaded and a signed index serving it. The
// index is neither held nor cached when the notice opens, so it offers Look Up Online...; that fetches the index and
// the notice offers Install Console fixture..., whose offer installs the pack, and the placeholder comes alive with
// the notice not coming back. The runner stages the archive and the fixture ROMs (run-ui-tests.mjs).
import { test, expect, ui, navTo, Key } from "ui-harness";
import { createRealBackend } from "../src/realBackend";
import { serveIndex, pumpUntil } from "./_packIndexFixture";

const g = globalThis as Record<string, unknown>;
const packStatus = (): { loaded: Record<string, string[]> } =>
  (g.__rp_packStatus as () => { loaded: Record<string, string[]> })();

test("the notice looks the index up, installs the pack it names, and the placeholder comes alive", async () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const served = await serveIndex([{ id: "consolefix", version: "1.0.0" }]);
  try {
    expect(packStatus().loaded.consolefix == null).toBeTruthy();
    const be = createRealBackend();
    const project = ui.romDir() + "/rp-missing-offer.rplg";
    const doc = {
      schemaVersion: "4",
      settings: {},
      systems: [
        { platform: "fixture", core: "consolefix", romPath: ui.romDir() + "/tone.rpfix",
          provenance: { platform: { id: "consolefix", name: "Console fixture", version: "1.0.0" } } },
      ],
    };
    expect(be.writeFile(project, new TextEncoder().encode(JSON.stringify(doc)))).toBeTruthy();
    ui.fileDrop(project, 0, 0);
    ui.pump(40);
    expect(ui.findByText("Missing Packs") != null).toBeTruthy();
    expect(ui.findByTextContaining("Console fixture: 1 system") != null).toBeTruthy();

    // Nothing is held or cached: the notice can only offer to look.
    await pumpUntil(() => ui.findByText("Look Up Online...") != null, "the cache read");
    expect(ui.findByText("Install Console fixture...") == null).toBeTruthy();
    expect(navTo("Look Up Online...")).toBeTruthy();
    ui.tapKey(Key.Enter);
    await pumpUntil(() => ui.findByText("Install Console fixture...") != null, "the index check");
    expect(ui.findByText("Look Up Online...") == null).toBeTruthy();

    expect(navTo("Install Console fixture...")).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(10);
    expect(ui.findByText("Missing Packs") == null).toBeTruthy();
    expect(ui.findByTextContaining("Console fixture 1.0.0") != null).toBeTruthy();
    expect(navTo("Console fixture 1.0.0")).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(8);
    expect(navTo("Install")).toBeTruthy();
    ui.tapKey(Key.Enter);
    await pumpUntil(() => ui.findByTextContaining("consolefix 1.0.0 is installed and loaded.") != null, "the install");
    expect(navTo("OK")).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(30);

    expect(packStatus().loaded.consolefix).toBeTruthy();
    expect(ui.findByText("Missing Packs") == null).toBeTruthy();
    expect(ui.findByTestId("placeholder-0") == null).toBeTruthy();
    expect(ui.findByTestId("tile-0") != null).toBeTruthy();
  } finally {
    await served.close();
  }
});
