// A pack's settings row in the open instance menu, on trackfix: the `Live Wave` cycler writes the role config, and the
// `Reset Live Wave` row beside it is inserted into the menu while the saw is pinned and removed again when it is not.
// That is the area of AGENTS.md's `insertChildBefore` gotcha (lv_binding_js always appends), which Menu.tsx survives by
// re-keying its list on the visible set: so the case holds the row's PLACE, directly under the cycler, and not only
// that it exists. The runner puts consolefix and trackfix on RETROPLUG_PACK_PATH for this file (run-ui-tests.mjs).
import { test, expect, ui, navTo, Key } from "ui-harness";

const g = globalThis as Record<string, unknown>;
const labelOf = (prefix: string) => ui.findByTextContaining(prefix)?.text ?? "(missing)";

function press(row: string): void {
  expect(navTo(row)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

/** Reset sits directly under the cycler, not appended at the bottom of the submenu. Navigation follows the menu's data,
 *  so the widgets' own positions are compared too: they are what an appended (mis-placed) row would get wrong. */
function expectResetUnderCycler(): void {
  const cycler = ui.findByTextContaining("Live Wave");
  const reset = ui.findByTextContaining("Reset Live Wave");
  const songs = ui.findByTextContaining("Songs");
  expect(cycler != null && reset != null && songs != null).toBeTruthy();
  expect(cycler!.y < reset!.y).toBeTruthy();
  expect(reset!.y < songs!.y).toBeTruthy();
  expect(navTo("Live Wave")).toBeTruthy();
  ui.tapKey(Key.Down); // the separator between them is not focusable
  ui.pump(4);
  expect(ui.focused()?.text).toBe("Reset Live Wave");
  ui.tapKey(Key.Up); // back onto the cycler, which navTo (Down only) could not reach from here
  ui.pump(4);
  expect(ui.focused()?.text).toBe("Live Wave: SAW");
}

function openTrackfix(): void {
  ui.tapKey(Key.Esc);
  ui.pump(8);
  expect(navTo("Trackfix")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

test(
  "a pack's settings cycler writes its role and steps both ways, " +
    "and its Reset row appears and leaves in the open menu",
  () => {
    expect(ui.boot()).toBeTruthy();
    ui.pump(30);
    g.__rp_openFileBrowser = () =>
      (g.__rp_onFileBrowserResult as (p: string) => void)(ui.romDir() + "/trackfix.rpfix");
    press("Load...");
    ui.pump(30);
    expect(ui.findByTestId("tile-0") != null).toBeTruthy();
    openTrackfix();

    // The pack's rows lead its submenu: the cycler at the power-on wave, and no Reset while nothing is pinned.
    expect(labelOf("Live Wave")).toBe("Live Wave: SINE");
    expect(ui.findByTextContaining("Reset Live Wave")).toBe(null);

    // Right steps the value: the role config is written, the row re-renders off it, and the Reset row is inserted
    // into the menu that is already open, in its place.
    expect(navTo("Live Wave")).toBeTruthy();
    ui.tapKey(Key.Right);
    ui.pump(20);
    expect(labelOf("Live Wave")).toBe("Live Wave: SAW");
    expectResetUnderCycler();

    // Left steps back, so it is a live two-way row, and the Reset row is removed from the open menu again.
    ui.tapKey(Key.Left);
    ui.pump(20);
    expect(labelOf("Live Wave")).toBe("Live Wave: SINE");
    expect(ui.findByTextContaining("Reset Live Wave")).toBe(null);

    // Right again: Reset is back in its place, and the menu stayed open throughout (a cycler does not reload).
    ui.tapKey(Key.Right);
    ui.pump(20);
    expect(labelOf("Live Wave")).toBe("Live Wave: SAW");
    expectResetUnderCycler();
    ui.tapKey(Key.Down);
    ui.pump(4);

    // Reset is an action row without keepOpen, so the menu closes on it (the grid's tile also exists with the menu
    // open, so the closed menu is read off its rows being gone).
    ui.tapKey(Key.Enter);
    ui.pump(20);
    expect(ui.findByTestId("tile-0") != null).toBeTruthy();
    expect(ui.findByTextContaining("Live Wave")).toBe(null);

    // Reopen: the pin is gone, and so is the row.
    openTrackfix();
    expect(labelOf("Live Wave")).toBe("Live Wave: SINE");
    expect(ui.findByTextContaining("Reset Live Wave")).toBe(null);
  },
);
