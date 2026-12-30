// The stick while a prompt is open, with the repeat it armed before: centred or turned under the prompt, that push is
// over, and closing the prompt leaves the menu still.
import { test, expect, ui, navTo, Key } from "ui-harness";

const focusedText = (): string => ui.focused()?.text ?? "";
const HOLD = 60; // frames, far past the repeat delay

/** Push the stick down onto New Profile, open its prompt with the button, move the stick to `under`, cancel. */
function underPrompt(under: number): void {
  ui.gamepadAxis("lefty", 0);
  expect(navTo("New Profile", 60)).toBeTruthy();
  ui.tapKey(Key.Up);
  ui.pump(8);
  ui.gamepadAxis("lefty", 0.8);
  ui.pump(2);
  expect(focusedText()).toBe("New Profile...");
  ui.gamepadTap("a");
  ui.pump(8);
  expect(ui.findByTextContaining("New profile name:") != null).toBeTruthy();
  ui.gamepadAxis("lefty", under);
  ui.pump(8);
  expect(focusedText()).toBe("New Profile...");
  ui.tapKey(Key.Esc);
  ui.pump(HOLD);
  expect(ui.findByTextContaining("New profile name:") == null).toBeTruthy();
}

test("a stick centred under a prompt does not repeat once it closes, and the next push moves", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  for (const row of ["Settings", "Gamepad Bindings"]) {
    expect(navTo(row, 60), row).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(8);
  }
  underPrompt(0);
  expect(focusedText()).toBe("New Profile...");
  ui.gamepadAxis("lefty", 0.8);
  ui.pump(2);
  expect(focusedText() === "New Profile...", "the push moved").toBeFalsy();
});

test("a stick turned under a prompt does not repeat once it closes", () => {
  underPrompt(-0.8);
  expect(focusedText()).toBe("New Profile...");
  ui.gamepadAxis("lefty", -0.9); // still that push
  ui.pump(HOLD);
  expect(focusedText()).toBe("New Profile...");
  ui.gamepadAxis("lefty", 0);
});
