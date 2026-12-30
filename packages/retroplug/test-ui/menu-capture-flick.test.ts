// The stick while a pad capture row is armed: the flick that binds the control is that push's whole effect, and a stick
// centred under the capture ends the repeat it had armed.
import { test, expect, ui, navTo, Key } from "ui-harness";

const focusedText = (): string => ui.focused()?.text ?? "";
const HOLD = 60; // frames, far past the repeat delay

function axis(value: number): void {
  ui.gamepadAxis("lefty", value);
  ui.pump(8);
}

test("the rest of the flick that binds a control does not move the menu", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  for (const row of ["Settings", "Gamepad Bindings"]) {
    expect(navTo(row, 60), row).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(8);
  }
  expect(navTo("A: ", 60)).toBeTruthy();
  ui.gamepadTap("a");
  ui.pump(8);
  expect(focusedText().includes("Press a button"), focusedText()).toBeTruthy();
  axis(0.7);
  axis(0.9);
  expect(focusedText()).toBe("A: lefty+");

  // Centred, then a new flick: one ordinary move.
  axis(0);
  ui.gamepadAxis("lefty", 0.8);
  ui.pump(2);
  expect(focusedText().startsWith("B: "), focusedText()).toBeTruthy();
  ui.gamepadAxis("lefty", 0);
  ui.pump(8);
});

test("a stick centred while a capture is armed does not repeat once it is cancelled", () => {
  ui.gamepadAxis("lefty", 0.8);
  ui.pump(2);
  const row = focusedText();
  ui.gamepadTap("a");
  ui.pump(8);
  expect(ui.findByTextContaining("Press a button") != null).toBeTruthy();
  axis(0);
  ui.tapKey(Key.Esc);
  ui.pump(HOLD);
  expect(focusedText()).toBe(row);
});
