// The store's Save and carry of a work-RAM song on a REAL core: trackfix's, the fixture tracker cart, whose working
// song lives in work RAM, in neither the `.sav` nor the project. Two paths used to lose such a song with no prompt,
// closing the window and a reset. Proven here, on the real core and the real store (the mock-backed twin is
// test/tracker/working-song-save-trackfix): "Save" lands the song in the battery and in the `.sav`, and SURVIVES the
// teardown flush that used to be the thing that would overwrite it; and a reset carries an unsaved song through the
// boot that would otherwise blank it, still marked unsaved. It is the shell's half of what a cart's own real-core file
// holds (the cart's catalog answers, its name and its commit are that pack's tests).
//
// The runner loads consolefix and trackfix for this file (CONSOLE_FIXTURE_FILES). Run with:
// `pnpm test:native trackfix-working-song-save`.
import { test, expect } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { createAudioDriver } from "../src/audioDriver";
import { buildAppRegistry } from "../src/appHost";
import { RecentStore } from "../src/recentStore";
import { ProjectStore } from "../src/projectStore";
import { saveWorkingSong } from "../src/tracker/liveSav";
import { flushDirtySram } from "../src/sramAutoSave";
import { hasUnsavedChanges, unsavedChanges } from "../src/unsavedChanges";
import { TF_RAM, decodeSlots, nameBytes } from "../../native/test/packs/console-fixture/tracker/ts/format";

declare const __TRACKFIX_PACK__: string;
declare const __CONFIG_DIR__: string;

// This host never fires a timer while a test awaits, so saveWorkingSong must not wait on one: here every
// battery write applies inline (no audio thread), and its outcome is decided by the first synchronous look.
(globalThis as { __rp_timersPumped?: boolean }).__rp_timersPumped = false;

const ROM_SRC = __TRACKFIX_PACK__ + "/roms/trackfix.rpfix";
const TICK_MS = 50;
const BOOT_LIMIT_MS = 8000;
const NOTE = 67;
const NAME = "MYSG";

/** A cart with NO battery file beside it: a new user's cart, whose battery has no directory. */
function freshCart(stem: string) {
  const be = createRealBackend();
  const romCopy = `${__CONFIG_DIR__}/${stem}.rpfix`;
  const savPath = `${__CONFIG_DIR__}/${stem}.sav`;
  expect(be.writeFile(romCopy, be.readFile(ROM_SRC)!)).toBeTruthy();
  if (be.fileExists(savPath)) be.deleteFile(savPath);
  const audio = createAudioDriver();
  const project = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  // adopt is quiet (no dirty flag), as a loaded project's systems are: only the working song is unsaved.
  expect(project.systems.adopt({ romPath: romCopy })).toBeTruthy();
  const id = () => project.systems.primary()!.id;
  const ready = () => be.readRam(id())?.[TF_RAM.BOOTED] === 1;
  const bootUp = (): void => {
    for (let t = 0; t < BOOT_LIMIT_MS && !ready(); t += TICK_MS) audio.renderAudio(TICK_MS);
    expect(ready(), "the cart never finished booting").toBeTruthy();
  };
  /** Compose a song the way the user would end up with one: a name, a note, and the cart's own flag. */
  const compose = (): void => {
    expect(be.writeRam(id(), TF_RAM.NAME, nameBytes(NAME))).toBeTruthy();
    expect(be.writeRam(id(), TF_RAM.NOTE, Uint8Array.of(NOTE))).toBeTruthy();
    expect(be.writeRam(id(), TF_RAM.EDITED, Uint8Array.of(1))).toBeTruthy();
    audio.renderAudio(TICK_MS);
  };
  return { be, audio, project, id, bootUp, compose, savPath };
}

test("Save puts the working song in the battery and the .sav, and the teardown keeps it there", async () => {
  const { be, audio, project, id, bootUp, compose, savPath } = freshCart("tf-save");
  try {
    bootUp();
    compose();

    // The unsaved-changes prompt sees it, on a battery with no directory yet, which it used to call clean. The first
    // line is true from placement (no .sav exists yet); the song item is what names the song.
    expect(hasUnsavedChanges(be, project)).toBeTruthy();
    expect(unsavedChanges(be, project).some((i) => i.kind === "song" && i.name === NAME)).toBeTruthy();

    const sys = project.systems.systems()[0];
    const pending = saveWorkingSong(be, project.systems, sys);
    audio.renderAudio(TICK_MS); // the battery write is queued: it lands on the next block
    expect(await pending).toEqual({ kind: "saved", index: 0, replaced: false });

    const sram = be.readSram(id())!;
    expect(decodeSlots(sram)).toEqual([{ name: NAME, note: NOTE }, null, null, null]);
    audio.renderAudio(TICK_MS);
    expect(be.readRam(id())![TF_RAM.EDITED]).toBe(0); // the cart's own UNSAVED flag, cleared

    flushDirtySram(be, project.systems.systems()); // what Save does next: battery -> .sav
    expect(decodeSlots(be.readFile(savPath)!)).toEqual([{ name: NAME, note: NOTE }, null, null, null]);

    // The close itself. Its teardown flush writes readSram to disk: a save made only to the FILE would be
    // overwritten here by the stale live battery. It must still hold the song afterwards.
    project.systems.clear();
    expect(decodeSlots(be.readFile(savPath)!)).toEqual([{ name: NAME, note: NOTE }, null, null, null]);
    expect(hasUnsavedChanges(be, project)).toBeFalsy();
  } finally {
    project.systems.clear();
  }
});

test("a reset carries an unsaved song through the boot that would blank it, still unsaved", () => {
  const { be, audio, project, id, bootUp, compose } = freshCart("tf-carry");
  try {
    bootUp();
    compose();
    const before = id();

    project.systems.reset(before);
    expect(id() === before).toBe(false);
    expect(project.systems.hasCarries()).toBeTruthy();
    // Mid-boot the cart holds nothing of it, but the close guard must still see an unsaved song. The reset marks the
    // project dirty, so the first line is true regardless: the song item is what holds the carried song.
    expect(hasUnsavedChanges(be, project)).toBeTruthy();
    expect(unsavedChanges(be, project).some((i) => i.kind === "song" && i.name === NAME)).toBeTruthy();

    for (let t = 0; t < BOOT_LIMIT_MS && project.systems.hasCarries(); t += TICK_MS) {
      project.systems.settleCarries();
      audio.renderAudio(TICK_MS);
    }
    expect(project.systems.hasCarries(), "the carry never landed").toBeFalsy();
    audio.renderAudio(1000); // and it HOLDS: nothing later in the boot erases it
    const ram = be.readRam(id())!;
    expect(ram[TF_RAM.NOTE]).toBe(NOTE);
    expect([...ram.subarray(TF_RAM.NAME, TF_RAM.NAME + TF_RAM.NAME_LEN)]).toEqual([...nameBytes(NAME)]);
    expect(ram[TF_RAM.EDITED]).toBe(1); // a reset is not a save
    expect(hasUnsavedChanges(be, project)).toBeTruthy();
    expect(unsavedChanges(be, project).some((i) => i.kind === "song" && i.name === NAME)).toBeTruthy();
  } finally {
    project.systems.clear();
  }
});
