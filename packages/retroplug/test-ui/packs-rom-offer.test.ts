// A dropped ROM no installed pack opens offers the pack the index has for it, then opens (docs/downloadable-packs-
// part5b-plan.md, Task 5). The runner stages the consolefix archive and the fixture ROMs (run-ui-tests.mjs,
// PACK_FILES).
import { test, expect, ui, navTo, Key, settle } from "ui-harness";
import { createRealBackend } from "../src/realBackend";
import { serveIndex, pumpUntil, checkIndexInApp } from "./_packIndexFixture";

/** Let the app's async work (a cache read, a ROM read) finish: nothing is expected to appear. */
async function idle(): Promise<void> {
  for (let i = 0; i < 300; i++) {
    ui.pump(1);
    await Promise.resolve();
  }
}

function press(row: string): void {
  expect(navTo(row)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

test("a dropped ROM nothing opens offers the console pack, installs it, and opens", async () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const served = await serveIndex([{ id: "consolefix", version: "1.0.0" }]);
  try {
    const rom = ui.romDir() + "/tone.rpfix";
    // No index held or cached: a drop stays ignored, as it was.
    ui.fileDrop(rom, 0, 0);
    ui.pump(40);
    await idle();
    expect(ui.findByText("No Pack Opens This ROM") == null).toBeTruthy();

    await checkIndexInApp();
    const be = createRealBackend();
    const note = ui.romDir() + "/notes.txt";
    expect(be.writeFile(note, new TextEncoder().encode("not a rom"))).toBeTruthy();
    ui.fileDrop(note, 0, 0);
    ui.pump(40);
    await idle();
    expect(ui.findByText("No Pack Opens This ROM") == null).toBeTruthy();

    // A readme dropped with the ROM is passed over: the offer is for the file the index matches.
    ui.fileDrop(note + "\n" + rom, 0, 0);
    await pumpUntil(() => ui.findByText("No installed pack opens tone.rpfix.") != null, "the offer");
    expect(ui.findByText("Look Up Online...") == null).toBeTruthy();
    press("Console fixture 1.0.0");
    press("Install");
    await pumpUntil(() => ui.findByTextContaining("consolefix 1.0.0 is installed and loaded.") != null, "the install");
    expect(ui.findByTestId("tile-0") == null).toBeTruthy(); // the ROM waits for the result notice
    press("OK");
    ui.pump(30);
    expect(ui.findByTestId("tile-0") != null).toBeTruthy();
  } finally {
    await settle(served.close());
  }
});
