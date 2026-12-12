// Backtick still flips BOTH debug overlays, and rebinding one leaves the other alone (docs/modular-graph-phase-f4c
// design section 8.7): the two tracker packages (LSDj, and trackfix, the fixture tracker cart the runner puts on the
// pack path) each own a flag and an action, and one press with the defaults carries both ids. SKIPs when the LSDj ROM
// was not staged; risa's overlay toggle is held on trackfix (trackfix-overlay.test.ts).
import { test, expect, skip, ui, navTo, Key } from "ui-harness";

const LSDJ = () => ui.romDir() + "/lsdj9_4_2.gb";
const TRACKFIX = () => ui.romDir() + "/trackfix.rpfix";
const BACKTICK = 0x60;
const KEY_Q = "Q".charCodeAt(0);

test("one backtick toggles both overlays, and rebinding one leaves the other", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  ui.fileDrop(LSDJ(), 0, 0);
  ui.pump(30);
  if (ui.findByTestId("tile-0") == null) skip("overlay-actions: no LSDj ROM staged in romDir");
  ui.advance(1500);
  ui.pump(10);

  // A second instance, then trackfix over it: two trackers with a readout each.
  ui.tapKey(Key.Esc);
  ui.pump(10);
  expect(navTo("Duplicate Instance")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(20);
  const t1 = ui.findByTestId("tile-1");
  expect(t1 != null).toBeTruthy();
  ui.fileDrop(TRACKFIX(), t1!.x + Math.floor(t1!.width / 2), t1!.y + Math.floor(t1!.height / 2));
  ui.pump(40);

  // The tile gate, decided BEFORE the press: tile 1 must be running trackfix, or a broken trackfix toggle would read as
  // a missing ROM (the case exists to prove one press reaches both packages). The instance menu names the tracker it
  // resolved: "Trackfix >" for a trackfix tile, "LSDj >" for the Game Boy a dropped file that did not load leaves.
  ui.clickAt(t1!.x + Math.floor(t1!.width / 2), t1!.y + Math.floor(t1!.height / 2));
  ui.pump(10);
  ui.tapKey(Key.Esc);
  ui.pump(10);
  const trackfixLoaded = navTo("Trackfix");
  ui.tapKey(Key.Esc); // close the menu again (Esc is the OpenMenu binding)
  ui.pump(10);
  expect(trackfixLoaded, "tile 1 runs trackfix").toBeTruthy();

  // Backtick on: one press carries both packages' action ids, so both strips appear.
  ui.tapKey(BACKTICK);
  ui.advance(300);
  ui.pump(10);
  expect(ui.findByTestId("lsdj-overlay") != null).toBeTruthy();
  expect(ui.findByTestId("trackfix-overlay") != null).toBeTruthy();
  ui.tapKey(BACKTICK);
  ui.pump(10);
  expect(ui.findByTestId("lsdj-overlay")).toBe(null);
  expect(ui.findByTestId("trackfix-overlay")).toBe(null);

  // Rebind only LSDj's action to Q: Settings -> Keyboard Bindings -> its row -> capture.
  ui.tapKey(Key.Esc);
  ui.pump(10);
  expect(navTo("Settings")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(navTo("Keyboard Bindings")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(navTo("LSDj Debug Overlay")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(6);
  expect(ui.focused()!.text.includes("Press a key")).toBeTruthy();
  ui.tapKey(KEY_Q);
  ui.pump(10);
  expect(ui.findByTextContaining("LSDj Debug Overlay: Q") != null).toBeTruthy();
  ui.tapKey(Key.Esc); // close the menu (Esc is the OpenMenu binding)
  ui.pump(10);

  // Backtick now reaches trackfix only; Q is LSDj's.
  ui.tapKey(BACKTICK);
  ui.advance(300);
  ui.pump(10);
  expect(ui.findByTestId("lsdj-overlay")).toBe(null);
  expect(ui.findByTestId("trackfix-overlay") != null).toBeTruthy();
  ui.tapKey(KEY_Q);
  ui.advance(300);
  ui.pump(10);
  expect(ui.findByTestId("lsdj-overlay") != null).toBeTruthy();
  ui.tapKey(KEY_Q);
  ui.pump(10);
  expect(ui.findByTestId("lsdj-overlay")).toBe(null);
  expect(ui.findByTestId("trackfix-overlay") != null).toBeTruthy(); // trackfix is untouched by LSDj's rebind
});
