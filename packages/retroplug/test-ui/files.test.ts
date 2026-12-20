// Files end to end on the headless display (docs/n8-sd-card-dma-design.md section 4.4): the fixture console
// (consolefix, tone.rpfix) whose card is picked through System > SD Card (the file dialog answered by a stub), its
// card listed in the Files cell beside the tile, and every action run against the card, checked on disk. The cell has
// the keyboard while it is focused, and the pick's rebuild keeps it beside the same system.
import { test, expect, ui, navTo, Key } from "ui-harness";
import { createRealBackend } from "../src/realBackend";

test("Files lists the fixture console's card beside it, adds, copies out, makes a folder and deletes", () => {
  const be = createRealBackend();
  const card = be.configDir() + "/files-ui-card";
  const src = be.configDir() + "/files-ui-src.bin";
  const out = be.configDir() + "/files-ui-out.bin";
  for (const p of [card + "/cardfiles/a.raw", src, out]) be.deleteFile(p);
  expect(be.writeFile(card + "/cardfiles/a.raw", new Uint8Array([1, 2, 3]))).toBeTruthy();
  expect(be.writeFile(src, new Uint8Array([9, 8, 7, 6]))).toBeTruthy();

  const g = globalThis as {
    __rp_openFileBrowser?: (t: string, p: string, s: boolean, d: string, sd: string, dir: boolean) => void;
    __rp_onFileBrowserResult?: (path: string | null) => void;
  };
  let answer = card;
  g.__rp_openFileBrowser = () => g.__rp_onFileBrowserResult?.(answer);

  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  ui.fileDrop(ui.romDir() + "/tone.rpfix", 0, 0);
  ui.pump(60);
  expect(ui.findByTestId("tile-0") != null).toBeTruthy();
  // Esc opens the instance menu unless it is already up (a pick leaves it open, at its root); then System opens its
  // submenu, whose onOpen asks the system's storages, so the Files row shows a few frames later.
  const openSystem = (): void => {
    if (ui.findByTextContaining("RetroPlug") == null) {
      ui.tapKey(Key.Esc);
      ui.pump(10);
    }
    expect(navTo("System")).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(60);
  };

  // Pick the card: the system rebuilds under a new id. Until then the fixture has no card, so no Files row.
  openSystem();
  expect(ui.findByTextContaining("Files...") == null).toBeTruthy();
  expect(navTo("SD Card: None", 40)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(60);

  // Files opens beside the tile and takes the keyboard.
  openSystem();
  expect(navTo("Files...", 40)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(60);
  const tile = ui.findByTestId("tile-0")!;
  const side = ui.findByTestId("side-files-0")!;
  expect(side != null).toBeTruthy();
  expect(side.x).toBe(tile.x + tile.width);
  expect(ui.findByTextContaining("Files: Fixture Card: /") != null).toBeTruthy();

  // Into cardfiles/, then Add File: the stub answers the source file, which lands beside a.raw.
  expect(navTo("cardfiles/", 40)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(30);
  expect(ui.findByTextContaining("a.raw") != null).toBeTruthy();
  answer = src;
  expect(navTo("Add File...", 40)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(60);
  expect(Array.from(be.readFile(card + "/cardfiles/files-ui-src.bin") ?? [])).toEqual([9, 8, 7, 6]);

  // Copy a.raw out: the stub answers the destination.
  answer = out;
  expect(navTo("a.raw", 40)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(10);
  expect(navTo("Copy to Computer...", 40)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(60);
  expect(Array.from(be.readFile(out) ?? [])).toEqual([1, 2, 3]);

  // Delete a.raw, confirmed ("Delete File" is in the file's submenu, which the copy leaves open).
  expect(navTo("Delete File", 40)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(5);
  ui.tapKey(Key.Enter);
  ui.pump(60);
  expect(be.fileExists(card + "/cardfiles/a.raw")).toBe(false);
  expect(be.fileExists(card + "/cardfiles/files-ui-src.bin")).toBe(true);

  // New Folder, typed through its prompt, then deleted from inside it.
  expect(navTo("New Folder...", 40)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(5);
  for (const ch of "made") ui.tapKey(ch.charCodeAt(0));
  ui.tapKey(Key.Enter);
  ui.pump(60);
  expect(be.listDir(card + "/cardfiles").includes("made/")).toBe(true);
  expect(navTo("made/", 40)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(30);
  expect(navTo("Delete This Folder", 40)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(5);
  ui.tapKey(Key.Enter);
  ui.pump(60);
  expect(be.listDir(card + "/cardfiles").includes("made/")).toBe(false);
  expect(ui.findByText("Files: Fixture Card: /cardfiles") != null).toBeTruthy(); // back in its parent

  // A file a host tool writes appears on its own (the emulated card is re-listed while shown).
  expect(be.writeFile(card + "/cardfiles/dropped.raw", new Uint8Array([5]))).toBeTruthy();
  ui.pump(90);
  expect(ui.findByTextContaining("dropped.raw") != null).toBeTruthy();

  // Esc closes the cell and hands the keyboard back to play: a keyboard or a pad has no way back into an open cell.
  ui.tapKey(Key.Esc);
  ui.pump(10);
  expect(ui.findByTestId("side-files-0") == null).toBeTruthy();
  expect(ui.findByTextContaining("RetroPlug") == null).toBeTruthy(); // the Esc reached no menu

  // Another card: the pick rebuilds the system, and a cell open beside it stays there, listing the new card. The
  // menu is opened over the open cell by a right-click, which takes the keyboard from the cell and leaves it open.
  const card2 = be.configDir() + "/files-ui-card2";
  be.deleteFile(card2 + "/other.raw");
  expect(be.writeFile(card2 + "/other.raw", new Uint8Array([4]))).toBeTruthy();
  answer = card2;
  openSystem();
  expect(navTo("Files...", 40)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(60);
  expect(ui.findByTestId("side-files-0") != null).toBeTruthy();
  const tile0 = ui.findByTestId("tile-0")!;
  ui.rightClick(tile0.x + 4, tile0.y + 4);
  ui.pump(10);
  openSystem();
  expect(navTo("SD Card: ", 40)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(60);
  ui.tapKey(Key.Esc);
  ui.pump(30);
  const side2 = ui.findByTestId("side-files-0")!;
  expect(side2 != null).toBeTruthy();
  expect(side2.x).toBe(ui.findByTestId("tile-0")!.x + ui.findByTestId("tile-0")!.width);
  expect(ui.findByTextContaining("other.raw") != null).toBeTruthy();

  for (const p of [card + "/cardfiles/files-ui-src.bin", card + "/cardfiles/dropped.raw", card2 + "/other.raw", src, out]) {
    be.deleteFile(p);
  }
});
