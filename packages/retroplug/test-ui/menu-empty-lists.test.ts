// A submenu whose only row is an inert placeholder (Recent with nothing recent, Delete Profile with no other profile):
// it opens, the cursor steps over the placeholder, and Esc or the pad's Back still leaves the menu.
import { test, expect, ui, navTo, Key } from "ui-harness";

const focusedText = (): string => ui.focused()?.text ?? "";

test("an empty submenu opens, its placeholder takes no focus, and Esc and Back leave the menu", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  expect(navTo("Load mGB")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(20);

  // Recent, left by Esc.
  ui.tapKey(Key.Esc);
  ui.pump(10);
  expect(navTo("Recent")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(6);
  expect(ui.findByTextContaining("No Recent Files") != null).toBeTruthy();
  ui.tapKey(Key.Down);
  ui.pump(6);
  expect(focusedText().includes("No Recent Files")).toBeFalsy();
  ui.tapKey(Key.Esc);
  ui.pump(10);
  expect(ui.findByTextContaining("No Recent Files")).toBe(null);

  // Delete Profile, left by the pad's Back.
  ui.tapKey(Key.Esc);
  ui.pump(10);
  for (const row of ["Settings", "Keyboard Bindings", "Delete Profile"]) {
    expect(navTo(row, 60)).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(6);
  }
  expect(ui.findByTextContaining("no other profiles") != null).toBeTruthy();
  ui.tapKey(Key.Down);
  ui.pump(6);
  expect(focusedText().includes("no other profiles")).toBeFalsy();
  ui.gamepadTap("b");
  ui.pump(10);
  expect(ui.findByTextContaining("no other profiles")).toBe(null);
});
