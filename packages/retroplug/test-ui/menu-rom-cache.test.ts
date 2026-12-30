// The mounted App keeps the menu's ROM caches true: it subscribes them to the systems store, once however often it is
// remounted, so an asset list follows a ROM rewritten on disk. The test composes the stores itself and publishes them
// as a control plane does, which the remounted App then shows.
import { test, expect, ui, navTo, Key } from "ui-harness";
import { composeAppStores, type StoreChannel } from "../src/appStores";
import { createRealBackend } from "../src/realBackend";
import { ROM_SIZE, BANK_SIZE, PALETTE_SIZE, PALETTE_CHECK } from "@retroplug/lsdj/rom";
import { gbRomBattery } from "../test/systems/fixtures";

// A 1 MiB LSDj image whose palette names are four of `letter`.
function lsdjRom(letter: string): Uint8Array {
  const b = new Uint8Array(ROM_SIZE);
  b.set(gbRomBattery(), 0);
  const title = "LSDJ-V9.4.2";
  for (let i = 0; i < title.length; i++) b[0x134 + i] = title.charCodeAt(i);
  const count = 2;
  b.set(PALETTE_CHECK, 1 * BANK_SIZE + 0x100 + count * PALETTE_SIZE);
  const nb = 27 * BANK_SIZE + 0x200;
  for (let i = 0; i < 3 + 2 * count; i++) for (let j = 0; j < 4; j++) b[nb + i * 5 + j] = letter.charCodeAt(0);
  b[nb + 15 + 2 * count * 5 + 4] = 0x01;
  return b;
}

test("an open asset list follows a rewritten ROM, through one subscription that a remount replaces", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);

  let uiNotify: (channel: StoreChannel) => void = () => {};
  const stores = composeAppStores({ notify: (channel) => uiNotify(channel), live: true });
  const ns = (globalThis as Record<symbol, unknown>)[Symbol.for("plugin")] as Record<string, unknown>;
  ns.stores = stores;
  ns.setUiNotify = (fn: typeof uiNotify | null): void => {
    uiNotify = fn ?? (() => {});
  };
  const observers = (): number => (stores.project.systems as unknown as { romFileObservers: Set<unknown> }).romFileObservers.size;
  ui.reopen();
  ui.pump(30);
  expect(observers()).toBe(1);

  const be = createRealBackend();
  const rom = ui.romDir() + "/cache.gb";
  expect(be.writeFile(rom, lsdjRom("A"))).toBeTruthy();
  ui.fileDrop(rom, 0, 0);
  ui.pump(60);
  expect(ui.findByTestId("tile-0") != null).toBeTruthy();
  ui.tapKey(Key.Esc);
  ui.pump(8);
  for (const row of ["LSDj", "Palettes"]) {
    expect(navTo(row)).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(8);
  }
  expect(ui.findByTextContaining("AAAA") != null).toBeTruthy();

  expect(be.writeFile(rom, lsdjRom("B"))).toBeTruthy();
  stores.project.systems.romFilesChanged([stores.project.systems.view()[0].romPath]);
  stores.project.setName("renamed"); // any project change re-renders the App
  ui.pump(8);
  expect(ui.findByTextContaining("BBBB") != null).toBeTruthy();
  expect(ui.findByTextContaining("AAAA")).toBe(null);

  ui.reopen();
  ui.pump(30);
  expect(observers()).toBe(1);
});
