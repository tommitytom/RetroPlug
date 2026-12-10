// A construct-time row toggled in the open instance menu, on trackfix: the fixture console's `layout` is read only at
// construct, so the edit rebuilds the system under a new id, and the open menu follows it (still open, at its top
// level: the tile is keyed by id, so its menu mounts fresh), and the rebuilt system's row reads the new value; Esc then
// closes it. It used to strand on the dead id instead, open but invisible, eating the next Esc. The ROM is trackfix's
// own image titled TRAKFIXL, the one title its ui half builds this row for. The runner puts consolefix and trackfix on
// RETROPLUG_PACK_PATH for this file (run-ui-tests.mjs).
import { test, expect, ui, navTo, Key } from "ui-harness";
import { createRealBackend } from "../src/realBackend";
import { trackfixRom } from "../../native/test/packs/console-fixture/tracker/ts/format";

const g = globalThis as Record<string, unknown>;
const labelOf = (prefix: string) => ui.findByTextContaining(prefix)?.text ?? "(missing)";
/** Whether the instance menu is showing ("Add Instance" is on no other menu). */
const instanceMenuOpen = (): boolean => ui.findByTextContaining("Add Instance") != null;

function press(row: string): void {
  expect(navTo(row)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

test("a construct-time row rebuilds the system, and the open menu follows it to the new id with the new value", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const be = createRealBackend();
  const rom = ui.romDir() + "/trackfix-layout.rpfix";
  expect(be.writeFile(rom, trackfixRom("TRAKFIXL"))).toBeTruthy();
  g.__rp_openFileBrowser = () => (g.__rp_onFileBrowserResult as (p: string) => void)(rom);
  press("Load...");
  ui.pump(30);
  expect(ui.findByTestId("tile-0") != null).toBeTruthy();
  const idOf = (): number => {
    for (let id = 1; id < 64; id++) if (be.readRam(id)?.length === 16) return id;
    return 0;
  };
  const before = idOf();
  expect(before > 0).toBeTruthy();

  ui.tapKey(Key.Esc);
  ui.pump(8);
  press("Trackfix");
  expect(labelOf("Tap Layout")).toBe("Tap Layout: MIX");
  press("Tap Layout"); // Enter steps a cycler forward
  ui.pump(20);

  // The system was rebuilt under a new id, and the menu followed it: open, at its top level.
  const after = idOf();
  expect(after > 0 && after !== before).toBeTruthy();
  expect(instanceMenuOpen()).toBe(true);
  press("Trackfix");
  expect(labelOf("Tap Layout")).toBe("Tap Layout: SPLIT");

  // Esc toggles the whole menu from any depth (App.tsx's toggleMenuCore): close, reopen, close. Each press doing its
  // toggle proves nothing stranded on the dead id ate a key.
  ui.tapKey(Key.Esc);
  ui.pump(8);
  expect(instanceMenuOpen()).toBe(false);
  ui.tapKey(Key.Esc);
  ui.pump(8);
  expect(instanceMenuOpen()).toBe(true);
  ui.tapKey(Key.Esc);
  ui.pump(8);
  expect(instanceMenuOpen()).toBe(false);
});
