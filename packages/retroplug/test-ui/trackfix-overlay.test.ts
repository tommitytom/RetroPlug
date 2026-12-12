// A pack's views half on trackfix alone, fixture-free: its overlay is hidden by default, one backtick shows it, a
// second hides it. overlay-actions toggles the same overlay only after LSDj's ROM loads (it skips without one), so
// this is the toggle that runs wherever the fixture packs do. The runner puts consolefix and trackfix on
// RETROPLUG_PACK_PATH for this file (run-ui-tests.mjs).
import { test, expect, ui, navTo, Key } from "ui-harness";
import { createRealBackend } from "../src/realBackend";
import { trackfixRom } from "../../native/test/packs/console-fixture/tracker/ts/format";

const g = globalThis as Record<string, unknown>;
const BACKTICK = 0x60;

test("one backtick shows trackfix's overlay and a second hides it", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const be = createRealBackend();
  const rom = ui.romDir() + "/trackfix-overlay.rpfix";
  expect(be.writeFile(rom, trackfixRom("TRAKFIX1"))).toBeTruthy();
  g.__rp_openFileBrowser = () => (g.__rp_onFileBrowserResult as (p: string) => void)(rom);
  expect(navTo("Load...")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  ui.pump(30);
  expect(ui.findByTestId("tile-0") != null).toBeTruthy();

  expect(ui.findByTestId("trackfix-overlay")).toBe(null);
  ui.tapKey(BACKTICK);
  ui.advance(300);
  ui.pump(10);
  expect(ui.findByTestId("trackfix-overlay") != null).toBeTruthy();
  ui.tapKey(BACKTICK);
  ui.pump(10);
  expect(ui.findByTestId("trackfix-overlay")).toBe(null);
});
