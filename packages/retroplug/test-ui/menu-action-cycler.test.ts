// The inline action-cycler row ("actionCycler"), end to end on the headless display - the flat form the
// tracker asset lists took so that patching an asset costs no extra level of menu.
//
// test/menu/*.test.ts already proves the MODEL side (that an asset row carries its verbs rather than children).
// What only this can prove is the renderer's half (ui/screens/menu's useMenuInput.ts and MenuRow.tsx; the wrap
// arithmetic alone is test/menu/menu-nav.test.ts's): that a focused row lays out as `[0] <name>  <  verb  >` and an
// unfocused one is just its name, that Left/Right re-render it onto the next verb without moving focus, that the pick
// wraps, that the two arrows hold the SAME pixels whatever verb sits between them, and that Enter runs the verb the
// row is showing at that moment - the renderer owns which verb that is, so nothing downstream can be asked.
//
// Driven on trackfix (the fixture tracker cart; the runner puts it and the fixture console on the pack path), whose
// Patches list is addable, so each row carries all three of Export / Replace / Delete. Delete is the one verb that
// neither opens a file dialog nor needs an existing override, which is what makes the Enter leg runnable headlessly.
//
// The second case holds "ragged when two asset lists are expanded": trackfix's Patches and Waves lists open at once,
// the Waves list a picker (a live `*` row, two verbs, the wrap), with the arrows in the same columns across both. The
// verb lists of BlipToaster's Kits and Fonts are its pack's (BlipToaster's repo: retroplug/test/cli/menu.test.ts), and
// the builder's rules for a live slot with no cart are test/menu/asset-live-slot.test.ts's.
import { test, expect, ui, navTo, Key } from "ui-harness";

const TRACKFIX = () => ui.romDir() + "/trackfix.rpfix";

/** Open the instance menu and expand Trackfix > Patches. The menu closes on every Enter that runs a verb, so
 *  the whole descent is repeated rather than kept. */
function openPatches(): void {
  ui.tapKey(Key.Esc);
  ui.pump(10);
  expect(navTo("Trackfix")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(10);
  expect(navTo("Patches")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(10);
}

/** Step the focused row's verb and hand back its new label. */
function step(key: number): string {
  ui.tapKey(key);
  ui.pump(6);
  return ui.focused()?.text ?? "(unfocused)";
}

test("a patch row carries its verbs inline: Left/Right pick one, Enter runs the picked one", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  ui.fileDrop(TRACKFIX(), 0, 0);
  ui.pump(30);
  expect(ui.findByTestId("tile-0") != null).toBeTruthy();

  openPatches();

  // The patch rows are rows, not submenus: no "v"/">" expander, the verb rides on the line between the arrows.
  // Landing on one shows the FIRST verb, which is deliberately the read-only one - an unaimed Enter can't
  // destroy a patch. (The row is several labels laid out as columns, so focused().text is the harness composing
  // them in tree order - see RenderCore::widgetInfo.)
  expect(navTo("[0] ")).toBeTruthy();
  const row = () => ui.focused()?.text ?? "(unfocused)";
  const name = "[0] SQR";
  expect(row()).toBe(`${name} < Export... >`);

  // The arrows are geometry, not text: they must land on the same pixels whatever the verb between them is,
  // which is why the row is laid out rather than space-padded. The UI face is monospaced, so padding would
  // happen to line up today - this check is what stops that coincidence from being what the row relies on.
  const arrowBox = () => {
    const lhs = ui.findByText("<")!;
    const rhs = ui.findByText(">")!;
    return `${lhs.x}..${rhs.x + rhs.width}`;
  };
  const fixed = arrowBox();

  // Right walks the list; the name half never changes, focus stays put (a step is not a move), and the
  // arrows do not budge under the widest verb in the list.
  expect(step(Key.Right)).toBe(`${name} < Replace... >`);
  expect(arrowBox()).toBe(fixed);
  expect(step(Key.Right)).toBe(`${name} < Delete >`);
  expect(arrowBox()).toBe(fixed);
  // ...and wraps, like every other cycler in this menu.
  expect(step(Key.Right)).toBe(`${name} < Export... >`);
  // Left walks it back the other way, so it is a live two-way pick and not a one-shot advance.
  expect(step(Key.Left)).toBe(`${name} < Delete >`);

  // The element belongs to the cursor: step off the row and it is just its name again, so a list of patches
  // reads as a column of names. Stepping back on restores the verb the row was left on, not the first one.
  ui.tapKey(Key.Up);
  ui.pump(6);
  expect(ui.findByTextContaining("[0] ")?.text).toBe(name);
  expect(ui.findByText("<")).toBe(null); // no arrows anywhere once no action-cycler row is focused
  ui.tapKey(Key.Down);
  ui.pump(6);
  expect(row()).toBe(`${name} < Delete >`);
  expect(arrowBox()).toBe(fixed);

  // Enter runs the verb the row is SHOWING (Delete), not the one it opened on: the slot is erased through the
  // assets role and the menu closes, exactly as the equivalent submenu leaf did.
  ui.tapKey(Key.Enter);
  ui.pump(30);
  expect(ui.findByTestId("tile-0") != null).toBeTruthy();

  openPatches();
  expect(ui.findByTextContaining("[0] ")).toBe(null); // slot 0 is gone from the effective patch list

  // Every row of a list takes this element, and its width is fixed by the zoom alone, so the arrows of the row below
  // land in the same columns the first row's did whatever its verb or name. That is what keeps the menu from looking
  // ragged. (A baked patch is addable, so it carries all three verbs, and the pick wraps after the last.)
  expect(navTo("[1] ")).toBeTruthy();
  ui.pump(6);
  const second = "[1] PLS";
  expect(row()).toBe(`${second} < Export... >`);
  expect(arrowBox()).toBe(fixed);
  expect(step(Key.Right)).toBe(`${second} < Replace... >`);
  expect(step(Key.Right)).toBe(`${second} < Delete >`);
  expect(arrowBox()).toBe(fixed);
  expect(step(Key.Right)).toBe(`${second} < Export... >`);

  ui.snapshotPng("/tmp/ui-menu-action-cycler.png");
});

// The shell holds the arrows across TWO lists of different shapes here (a patch list that is addable and has no live
// row, a wave list that is a picker), so a cart can leave the product without the claim leaving the suite.
test("two lists open at once keep the action cycler's arrows in the same columns, and a wave list is a picker", () => {
  // The project the first case loaded is still up, its menu open (Esc closes it) and its first patch deleted, so the
  // Patches reference row is the one left, [1] PLS.
  ui.tapKey(Key.Esc);
  ui.pump(10);
  expect(ui.findByTestId("tile-0") != null).toBeTruthy();

  openPatches();
  const arrowBox = () => {
    const lhs = ui.findByText("<")!;
    const rhs = ui.findByText(">")!;
    return `${lhs.x}..${rhs.x + rhs.width}`;
  };

  // The Patches row's box is the reference; the Waves rows must land in it.
  expect(navTo("[1] PLS")).toBeTruthy();
  ui.pump(6);
  expect(ui.focused()?.text).toBe("[1] PLS < Export... >");
  const fixed = arrowBox();
  expect(navTo("Waves")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(10);

  // The live wave wears `*` and, being live, offers no Select; a base wave with no override has no Delete (the list is
  // not addable) and no Remove Override, so Export and Replace are the whole list and it wraps there.
  expect(navTo("[0] SINE")).toBeTruthy();
  ui.pump(6);
  const live = ui.focused()?.text ?? "";
  expect(live).toBe("[0] SINE * < Export... >");
  expect(arrowBox()).toBe(fixed);
  expect(step(Key.Right)).toBe("[0] SINE * < Replace... >");
  expect(arrowBox()).toBe(fixed);
  expect(step(Key.Right)).toBe("[0] SINE * < Export... >");

  // The other wave is not live, so Select leads its verbs; Enter makes it the live one (the menu stays open).
  ui.tapKey(Key.Down);
  ui.pump(6);
  expect(ui.focused()?.text).toBe("[1] SAW < Select >");
  expect(arrowBox()).toBe(fixed);
  ui.tapKey(Key.Enter);
  ui.pump(30);

  // Select keeps the menu open: the `*` has moved to SAW, which now offers no Select, and SINE offers it.
  expect(ui.focused()?.text).toBe("[1] SAW * < Export... >");
  expect(arrowBox()).toBe(fixed);
  ui.tapKey(Key.Up);
  ui.pump(6);
  expect(ui.focused()?.text).toBe("[0] SINE < Select >");
  expect(arrowBox()).toBe(fixed);

  // Close and re-open from scratch: the live wave is the project's, so the `*` is still on SAW.
  ui.tapKey(Key.Esc);
  ui.pump(10);
  openPatches();
  expect(navTo("Waves")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(10);
  expect(ui.findByTextContaining("[1] SAW *")).toBeTruthy();
  expect(ui.findByTextContaining("SINE *")).toBe(null);
});
