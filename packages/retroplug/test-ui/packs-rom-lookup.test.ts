// With no index held or cached, the offer for a picked ROM says so and Look Up Online... fetches the index and lists
// the pack (docs/downloadable-packs-part5b-plan.md, Task 5).
import { test, expect, ui, navTo, Key, settle } from "ui-harness";
import { serveIndex, pumpUntil } from "./_packIndexFixture";

const g = globalThis as Record<string, unknown>;

function press(row: string): void {
  expect(navTo(row)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

test("Load... with no cached index offers Look Up Online..., which lists the pack", async () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const served = await serveIndex([{ id: "consolefix", version: "1.0.0" }]);
  try {
    const rom = ui.romDir() + "/tone.rpfix";
    g.__rp_openFileBrowser = () => (g.__rp_onFileBrowserResult as (p: string) => void)(rom);
    press("Load...");
    await pumpUntil(() => ui.findByText("No installed pack opens tone.rpfix.") != null, "the offer");
    expect(ui.findByText("No pack index is cached yet.") != null).toBeTruthy();
    expect(ui.findByTextContaining("Console fixture 1.0.0") == null).toBeTruthy();
    press("Look Up Online...");
    await pumpUntil(() => ui.findByTextContaining("Console fixture 1.0.0") != null, "the index check");
    expect(ui.findByText("No pack index is cached yet.") == null).toBeTruthy();
    expect(ui.findByText("Look Up Online...") == null).toBeTruthy(); // an answer with packs ends the looking
  } finally {
    delete g.__rp_openFileBrowser;
    await settle(served.close());
  }
});
