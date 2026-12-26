// A console pack installed live from the signed index in the UI harness: the runner stages consolefix's archive under
// ui.romDir() (run-ui-tests.mjs, PACK_FILES), the index serves it on loopback, downloadPack installs it, and the
// console it provides opens its own ROM. This is the spike the offers of docs/downloadable-packs-part5-design.md stand
// on: it must hold on every platform the UI tier runs.
import { test, expect, ui, settle } from "ui-harness";
import { downloadPack } from "../src/packs/index/downloadPack";
import { packStatus } from "../src/packs/loadPacks";
import { installScriptedStores } from "./scriptedRenders";
import { serveIndex } from "./_packIndexFixture";

test("a console pack installs live from the index, loads, and its console opens its ROM", async () => {
  const scripted = installScriptedStores(true);
  const { stores } = scripted;
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const served = await serveIndex([{ id: "consolefix", version: "1.0.0" }]);
  try {
    expect(packStatus().loaded.consolefix == null).toBeTruthy();
    const answer = await settle(downloadPack("consolefix"));
    expect("refused" in answer ? answer.refused : "").toBe("");
    expect("takesEffect" in answer ? answer.takesEffect : "").toBe("now");
    expect(packStatus().loaded.consolefix).toBeTruthy();
    const id = stores.project.systems.addSystem(ui.romDir() + "/tone.rpfix");
    expect(id).toBeTruthy();
  } finally {
    await settle(served.close());
    scripted.restore();
  }
});
