// A menu that loses the keyboard while a direction is held (the Files cell, when the instance menu opens over it): it
// does not move, the release is not lost, and coming back starts no repeat. The pad's d-pad, the stick and the keys.
import { test, expect, ui, navTo, Key } from "ui-harness";
import { createRealBackend } from "../src/realBackend";

const focusedText = (): string => ui.focused()?.text ?? "";
const HOLD = 60; // frames, far past the repeat delay

// The instance menu takes the keyboard from the cell; Esc closes it and a click on the cell's title takes it back.
function loseFocus(): void {
  const tile = ui.findByTestId("tile-0")!;
  ui.rightClick(tile.x + 4, tile.y + 4);
  ui.pump(10);
  expect(ui.findByTextContaining("RetroPlug") != null, "the instance menu is up").toBeTruthy();
}

function regainFocus(): void {
  ui.tapKey(Key.Esc);
  ui.pump(10);
  const title = ui.findByTextContaining("Files: ")!;
  ui.clickAt(title.x + 4, title.y + 4);
  ui.pump(10);
}

/** Let go of everything, then put the cell's cursor back on its second row, so one case's failure stays its own. */
function toSecondRow(): void {
  ui.gamepadButton("dpdown", false);
  ui.gamepadAxis("lefty", 0);
  ui.holdKey(Key.Up, false);
  for (let i = 0; i < 12 && !focusedText().includes("New Folder"); i++) {
    ui.tapKey(Key.Up);
    ui.pump(2);
  }
  expect(focusedText()).toBe("New Folder...");
}

test("the Files cell is open and has the keyboard", () => {
  const be = createRealBackend();
  const card = be.configDir() + "/menu-hold-card";
  for (const name of ["a.raw", "b.raw"]) expect(be.writeFile(`${card}/${name}`, new Uint8Array([1]))).toBeTruthy();
  const g = globalThis as {
    __rp_openFileBrowser?: () => void;
    __rp_onFileBrowserResult?: (path: string | null) => void;
  };
  g.__rp_openFileBrowser = () => g.__rp_onFileBrowserResult?.(card);

  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  ui.fileDrop(ui.romDir() + "/tone.rpfix", 0, 0);
  ui.pump(60);
  for (const row of ["SD Card: None", "Files..."]) {
    if (ui.findByTextContaining("RetroPlug") == null) {
      ui.tapKey(Key.Esc);
      ui.pump(10);
    }
    expect(navTo("System")).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(60);
    expect(navTo(row, 40), row).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(60);
  }
  expect(ui.findByTextContaining("b.raw") != null).toBeTruthy();
  loseFocus();
  regainFocus();
  toSecondRow();
});

test("a d-pad button released while the menu is inactive does not repeat", () => {
  toSecondRow();
  ui.gamepadButton("dpdown", true);
  ui.pump(2);
  const row = focusedText();
  loseFocus();
  ui.gamepadButton("dpdown", false);
  ui.pump(HOLD);
  regainFocus();
  expect(focusedText()).toBe(row);
});

test("a d-pad button still held when the menu comes back starts no repeat", () => {
  toSecondRow();
  ui.gamepadButton("dpdown", true);
  ui.pump(2);
  const row = focusedText();
  loseFocus();
  ui.pump(HOLD);
  regainFocus();
  ui.pump(HOLD);
  expect(focusedText()).toBe(row);
  ui.gamepadButton("dpdown", false);
});

test("a stick centred while the menu is inactive does not repeat, and the next push moves", () => {
  toSecondRow();
  ui.gamepadAxis("lefty", 0.8);
  ui.pump(2);
  const row = focusedText();
  loseFocus();
  ui.gamepadAxis("lefty", 0);
  ui.pump(HOLD);
  regainFocus();
  expect(focusedText()).toBe(row);
  ui.gamepadAxis("lefty", 0.8);
  ui.pump(2);
  expect(focusedText() === row, `the push moved off ${row}`).toBeFalsy();
  ui.gamepadAxis("lefty", 0);
});

test("a stick still held when the menu comes back neither moves nor repeats", () => {
  toSecondRow();
  ui.gamepadAxis("lefty", 0.8);
  ui.pump(2);
  const row = focusedText();
  loseFocus();
  ui.pump(HOLD);
  regainFocus();
  ui.gamepadAxis("lefty", 0.9);
  ui.pump(HOLD);
  expect(focusedText()).toBe(row);
  ui.gamepadAxis("lefty", 0);
});

test("an arrow released while the menu is inactive wraps on its next press", () => {
  toSecondRow();
  ui.holdKey(Key.Up, true);
  expect(focusedText()).toBe("Add File...");
  loseFocus();
  ui.holdKey(Key.Up, false);
  regainFocus();
  expect(focusedText()).toBe("Add File...");
  ui.tapKey(Key.Up);
  ui.pump(2);
  expect(focusedText().includes("b.raw"), focusedText()).toBeTruthy();
});

test("an arrow pressed while the menu is inactive and still held does not wrap", () => {
  toSecondRow();
  ui.tapKey(Key.Up);
  ui.pump(2);
  expect(focusedText()).toBe("Add File...");
  loseFocus();
  ui.holdKey(Key.Up, true);
  regainFocus();
  ui.holdKey(Key.Up, true); // the OS's repeat
  expect(focusedText()).toBe("Add File...");
  ui.holdKey(Key.Up, false);
});
