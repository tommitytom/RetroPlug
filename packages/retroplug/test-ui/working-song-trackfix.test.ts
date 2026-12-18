// An unsaved trackfix working song, end to end in the real app on the headless display: it survives a construct-time
// rebuild (System > Reset), the close prompt names it, and Save & Quit puts it in the `.sav`. The twin of
// smsggdj's working-song case, which held the same flow on the shipped smsggdj v0.45 (the cart's real work RAM and
// FILES SAVE; now its repo's working-song save test, `test/cli/<file>`). trackfix is the fixture tracker
// cart the runner puts on the pack path.
//
// The working song is the cart's work RAM - in neither the battery nor the project - so a construct-time edit (a reset
// that has to take effect) and the close both lost it without a word. The song is composed by poking the cart's RAM
// through the real backend, which shares the app's native engine; the id is found the same way, since the headless
// harness exposes no stores. The smsggdj twin's FM toggle was a construct-time field of its pack's core-config role;
// the fixture console's twin (its `layout`) is not reachable from the menu, so a plain System > Reset is the rebuild
// here.
import { test, expect, ui, navTo, Key } from "ui-harness";
import { createRealBackend } from "../src/realBackend";
import { nameBytes, songsOf, TF_RAM } from "../../native/test/packs/console-fixture/tracker/ts/format";

const SRC = () => ui.romDir() + "/trackfix.rpfix";
const ROM = () => ui.romDir() + "/tf-song.rpfix";
const SAV = () => ui.romDir() + "/tf-song.sav";
const BOOT_MS = 600; // the boot window is 9600 core frames, about 0.2 s; well clear of it
const NOTE = 64;

const onCloseRequested = (): boolean =>
  (globalThis as unknown as { __rp_onCloseRequested?: () => boolean }).__rp_onCloseRequested?.() ?? false;

/** Whether the instance menu is showing ("Add Instance" is on no other menu). */
const instanceMenuOpen = (): boolean => ui.findByTextContaining("Add Instance") != null;

/** Open the instance menu with focus at its top, closing it first if it is already open. */
function openInstanceMenuFresh(): void {
  if (instanceMenuOpen()) {
    ui.tapKey(Key.Esc);
    ui.pump(6);
  }
  ui.tapKey(Key.Esc);
  ui.pump(10);
  expect(instanceMenuOpen()).toBeTruthy();
}

test("an unsaved trackfix song survives a rebuild, is named on close, and Save & Quit writes it to the .sav", () => {
  let quitCalls = 0;
  (globalThis as unknown as { __rp_quitWindow?: () => void }).__rp_quitWindow = () => {
    quitCalls++;
  };
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const be = createRealBackend();
  expect(be.writeFile(ROM(), be.readFile(SRC())!)).toBeTruthy();
  if (be.fileExists(SAV())) be.deleteFile(SAV()); // a new user's cart: no battery file, no directory

  ui.fileDrop(ROM(), 0, 0);
  ui.pump(30);
  expect(ui.findByTestId("tile-0") != null).toBeTruthy();
  ui.advance(BOOT_MS);
  ui.pump(10);

  /** The live cart's system id: the one whose work RAM carries a raised boot latch. */
  const liveId = (): number => {
    for (let id = 1; id < 64; id++) {
      const ram = be.readRam(id);
      if (ram && ram.length === TF_RAM.LEN && ram[TF_RAM.BOOTED] === 1) return id;
    }
    return 0;
  };
  const before = liveId();
  expect(before > 0, "no booted trackfix cart found").toBeTruthy();

  // Compose: a note, a name and the cart's own UNSAVED flag, as an hour of editing would leave them.
  expect(be.writeRam(before, TF_RAM.NAME, nameBytes("MINE"))).toBeTruthy();
  expect(be.writeRam(before, TF_RAM.NOTE, Uint8Array.of(NOTE))).toBeTruthy();
  expect(be.writeRam(before, TF_RAM.EDITED, Uint8Array.of(1))).toBeTruthy();
  ui.advance(300);

  // System > Reset rebuilds the cart, and the reset carries the song across. A construct-time field of the console's
  // carries it through setRoleConfig's own rebuild, a separate entry to the carry; none is reachable from the menu, so
  // the reset is the vehicle here and test-native/trackfix-construct-carry.test.ts drives the layout edit's.
  openInstanceMenuFresh();
  expect(navTo("System")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(6);
  expect(navTo("Reset")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(10);
  if (instanceMenuOpen()) {
    ui.tapKey(Key.Esc);
    ui.pump(6);
  }
  expect(instanceMenuOpen()).toBe(false);

  ui.advance(BOOT_MS); // the new cart boots...
  ui.pump(10); // ...the carry settles on a frame tick once its latch is up...
  ui.advance(300); // ...and the writes land on the next blocks
  const after = liveId();
  expect(after > 0 && after !== before, "the reset did not rebuild the cart").toBeTruthy();
  const ram = be.readRam(after)!;
  expect(ram[TF_RAM.NOTE]).toBe(NOTE);
  expect(ram.subarray(TF_RAM.NAME, TF_RAM.NAME + TF_RAM.NAME_LEN)).toEqual(nameBytes("MINE"));
  expect(ram[TF_RAM.EDITED]).toBe(1); // still unsaved: a reset is not a save

  // Close: vetoed, and the prompt names the song and where Save will put it.
  expect(onCloseRequested()).toBe(true);
  ui.pump(10);
  expect(ui.findByText("Song: MINE -> tf-song.sav (new slot)") != null).toBeTruthy();
  expect(ui.focused()!.text).toBe("Save & Quit");

  // Save & Quit: the battery write lands on the next audio block (advance), the save polls on the UI runtime's timer
  // (pump), so each round runs both.
  ui.tapKey(Key.Enter);
  for (let i = 0; i < 400 && quitCalls === 0; i++) {
    ui.advance(50);
    ui.pump(10);
  }
  expect(quitCalls).toBe(1);
  const slots = songsOf(be.readFile(SAV())!);
  expect(slots).toEqual([{ name: "MINE", note: NOTE }]);
});
