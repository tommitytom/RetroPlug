// The controller against the menu's two modal states, a capture row and a prompt: a pad row binds a button or a
// deliberate stick flick, a keyboard row is cancelled by Back, a prompt takes A and B, and a held direction's repeat
// waits while either is up.
import { test, expect, ui, navTo, Key } from "ui-harness";

const focusedText = (): string => ui.focused()?.text ?? "";
const has = (substr: string): boolean => ui.findByTextContaining(substr) != null;

function toggle(row: string): void {
  expect(navTo(row, 60), `no row ${row}`).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

function pad(name: string): void {
  ui.gamepadTap(name);
  ui.pump(8);
}

test("a gamepad row binds a button or a flick and ignores keys, a keyboard row is cancelled by Back", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  toggle("Settings");
  toggle("Gamepad Bindings");

  expect(navTo("A: ", 60)).toBeTruthy();
  pad("a");
  expect(focusedText().includes("Press a button"), focusedText()).toBeTruthy();
  ui.tapKey("q".charCodeAt(0));
  ui.pump(8);
  expect(focusedText().includes("Press a button"), focusedText()).toBeTruthy();
  pad("x");
  expect(focusedText()).toBe("A: x");

  pad("a");
  ui.gamepadAxis("lefty", 0.4); // under the capture threshold
  ui.pump(8);
  expect(focusedText().includes("Press a button"), focusedText()).toBeTruthy();
  ui.gamepadAxis("rightx", -0.9);
  ui.pump(8);
  expect(has("A: rightx-")).toBeTruthy();
  expect(has("Press a button")).toBeFalsy();
  ui.gamepadAxis("rightx", 0);
  ui.pump(8);

  toggle("Gamepad Bindings");
  toggle("Keyboard Bindings");
  expect(navTo("A: ", 60)).toBeTruthy();
  const bound = focusedText();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  pad("y"); // a keyboard row takes no pad button
  expect(focusedText().includes("Press a key"), focusedText()).toBeTruthy();
  pad("b");
  expect(focusedText()).toBe(bound);
  toggle("Keyboard Bindings");
});

test("a prompt takes the pad: A confirms, B cancels, and nothing else moves the menu", () => {
  toggle("Keyboard Bindings");
  expect(navTo("New Profile", 60)).toBeTruthy();
  pad("a");
  expect(has("New profile name:")).toBeTruthy();
  pad("dpdown");
  expect(focusedText()).toBe("New Profile...");
  pad("a"); // an empty name is refused
  expect(has("Invalid name")).toBeTruthy();
  pad("b");
  expect(has("New profile name:")).toBeFalsy();
  expect(focusedText()).toBe("New Profile...");

  pad("a");
  for (const c of "wasd") ui.tapKey(c.charCodeAt(0));
  ui.pump(8);
  pad("a");
  expect(has("New profile name:")).toBeFalsy();
  expect(has("Profile: wasd")).toBeTruthy();
  toggle("Keyboard Bindings");
});

test("a held direction waits while a capture or a prompt is up, and a release in that time ends it", () => {
  toggle("Gamepad Bindings");
  for (const [label, armed] of [["Select: ", "Press a button"], ["New Profile", "New profile name:"]]) {
    // Land on the row by holding Down from the row above it, then open its modal with the button still held.
    expect(navTo(label, 60)).toBeTruthy();
    ui.tapKey(Key.Up);
    ui.pump(8);
    ui.gamepadButton("dpdown", true);
    ui.pump(2);
    const row = focusedText();
    expect(row.includes(label), row).toBeTruthy();
    pad("a");
    expect(has(armed), armed).toBeTruthy();
    ui.pump(60); // far past the repeat delay
    ui.gamepadButton("dpdown", false);
    ui.tapKey(Key.Esc);
    ui.pump(60);
    expect(has(armed), armed).toBeFalsy();
    expect(focusedText()).toBe(row);
  }
});
