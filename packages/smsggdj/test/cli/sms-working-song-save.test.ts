// smsggdj's working song saved into its real battery and carried across a reboot, on the shipped v0.45 build.
//
// The working song is work RAM, in neither the `.sav` nor the project, so two paths used to lose it with no
// prompt: closing the window and a reset. Proven here: `writeSram` puts bytes in the LIVE battery and readSram sees
// them; "Save" lands the song in the battery, in the `.sav`, and SURVIVES the teardown flush that used to be the
// thing that would overwrite it; and a reset carries an unsaved song through the boot that would otherwise blank it,
// still marked unsaved.
//
// The store's own Save and carry are RetroPlug's, held on its fixture tracker cart; here the cart's halves run as
// the store runs them: its catalog's commit and saved writes, its integration's restore. The store's own assertions
// (the unsaved list naming the song, `hasUnsavedChanges` through the boot and after the teardown, `hasCarries`) are
// RetroPlug's test-native/trackfix-working-song-save.test.ts, on trackfix's real core.
// Moved from RetroPlug's test-native/sms-working-song-save.test.ts (part 6c-1); its mGB case is RetroPlug's.
import { test, expect, bootSession } from "retroplug-cli";
import { app, romBytes, stage } from "./rig.js";
import { buildMetronomeBlock } from "./smsSyncSong.js";

const s = bootSession();
const be = s.backend;
const audio = s.audio;
const systems = s.project.systems;
const {
  listSongs,
  readSongBlock,
  SMDJ4_BLOCK_LEN,
  resolveSmsggdjLayout,
  smsggdjSongCatalog,
  smsggdjIntegration,
} = await app();

const ROMS: { name: string; platform: string }[] = [
  { name: "smsggdj_v0_45.sms", platform: "sms" },
  { name: "smsggdj_v0_45.gg", platform: "gg" },
];
const layout = resolveSmsggdjLayout("0.45")!;
const TICK_MS = 50;
const BOOT_LIMIT_MS = 8000;
const NAME = "MYSONG  ";

/** A cart of `rom` with NO battery file beside it - a new user's cart, whose battery has no directory. */
function freshCart(rom: { name: string; platform: string }, stem: string) {
  const romCopy = stage(s, `${stem}.${rom.platform}`, romBytes(s, rom.name));
  const savPath = `${be.configDir()}/${stem}.sav`;
  if (be.fileExists(savPath)) be.deleteFile(savPath);
  const first = systems.adopt({
    romPath: romCopy,
    roles: [{ kind: "mesen", config: { enableFm: false } }, { kind: "sms-sync", config: { machine: rom.platform } }],
  });
  expect(first != null, "the cart was not adopted").toBeTruthy();
  let current = first!;
  const id = () => current;
  const ready = () => smsggdjSongCatalog.workingSongReady!(be.readRam(id()) ?? undefined);
  const bootUp = (): void => {
    for (let t = 0; t < BOOT_LIMIT_MS && !ready(); t += TICK_MS) audio.renderAudio(TICK_MS);
    expect(ready(), "the cart never finished booting").toBeTruthy();
  };
  /** Compose a song the way the user would end up with one: the block, a name, and the cart's own flag. */
  const compose = (block: Uint8Array): void => {
    expect(systems.writeRam(id(), layout.song, block)).toBeTruthy();
    expect(systems.writeRam(id(), layout.name, Uint8Array.from(NAME, (c) => c.charCodeAt(0)))).toBeTruthy();
    expect(systems.writeRam(id(), layout.edited, Uint8Array.of(1))).toBeTruthy();
    audio.renderAudio(TICK_MS);
  };
  const working = () => be.readRam(id())!.subarray(layout.song, layout.song + SMDJ4_BLOCK_LEN);
  const follow = (to: number): void => {
    current = to;
  };
  return { id, bootUp, compose, working, follow, savPath, romCopy };
}

test("writeSram lands in the live battery, and readSram sees it the block it lands", () => {
  const { id, bootUp } = freshCart(ROMS[0], "sms-writesram");
  try {
    bootUp();
    const size = be.readSram(id())!.length;
    expect(size).toBe(32 * 1024);
    const payload = Uint8Array.from([0x53, 0x4d, 0x44, 0x4a, 0x34, 0x99]);
    expect(be.writeSram(id(), 0x100, payload)).toBeTruthy();
    audio.renderAudio(TICK_MS);
    // The SRAM snapshot is otherwise republished every 0.5 s; a stale one here is the auto-save mirror
    // flushing the PRE-write battery straight back over the file the write was made for.
    expect(be.readSram(id())!.subarray(0x100, 0x106)).toEqual(payload);
    expect(be.writeSram(id(), size - 2, Uint8Array.of(1, 2, 3))).toBeFalsy(); // overruns by one: refused whole
    expect(be.writeSram(id(), 0, new Uint8Array(0))).toBeFalsy();
    expect(be.writeSram(9999, 0, Uint8Array.of(1))).toBeFalsy(); // no such system

    // Conditional: applied only while the battery still holds `expect`. A stale `expect` - the cart wrote
    // the battery after the caller's snapshot - leaves it untouched, and readSram shows what it holds now.
    const fresh = Uint8Array.of(7, 7, 7, 7, 7, 7);
    const stale = Uint8Array.of(0, 0, 0, 0, 0, 0);
    expect(be.writeSram(id(), 0x100, fresh, stale)).toBeTruthy(); // accepted, judged at apply
    audio.renderAudio(TICK_MS);
    expect(be.readSram(id())!.subarray(0x100, 0x106)).toEqual(payload); // refused: the battery held `payload`
    expect(be.writeSram(id(), 0x100, fresh, payload)).toBeTruthy();
    audio.renderAudio(TICK_MS);
    expect(be.readSram(id())!.subarray(0x100, 0x106)).toEqual(fresh); // matched: applied
    expect(be.writeSram(id(), 0x100, fresh, Uint8Array.of(1))).toBeFalsy(); // `expect` of the wrong length
  } finally {
    systems.removeSystem(id()); // a live core here is emulated by every later test in the file
  }
});

for (const rom of ROMS) {
  const tag = rom.platform;

  test(`[${tag}] Save puts the working song in the battery and the .sav, and the teardown keeps it there`, () => {
    const { id, bootUp, compose, savPath } = freshCart(rom, `sms-save-${tag}`);
    let removed = false;
    try {
      bootUp();
      const song = buildMetronomeBlock();
      compose(song);

      // The cart's half of the unsaved-changes prompt: on a battery with no directory yet the song is unsaved, and
      // the name the list shows is the cart's own.
      expect(smsggdjSongCatalog.workingSongDirty!(be.readSram(id())!, be.readRam(id())!)).toBeTruthy();
      expect(smsggdjSongCatalog.workingName!(be.readSram(id())!, be.readRam(id())!)).toBe("MYSONG");

      // What Save does: the catalog's commit, written into the LIVE battery against what it was read from.
      const sram = be.readSram(id())!;
      const image = smsggdjSongCatalog.readWorkingSong!(be.readRam(id())!)!;
      const r = smsggdjSongCatalog.commitWorkingSong!(sram, image);
      if (!r.ok) throw new Error(`refused: ${r.reason}`);
      expect(r.index).toBe(0);
      expect(r.replaced).toBe(false);
      expect(be.writeSram(id(), 0, r.sav, sram)).toBeTruthy();
      audio.renderAudio(TICK_MS); // the battery write is queued: it lands on the next block

      const live = be.readSram(id())!;
      expect(listSongs(live)).toEqual([{ index: 0, name: "MYSONG" }]);
      expect(readSongBlock(live, 0)).toEqual(song);

      // The cart's own UNSAVED flag, cleared by the writes the catalog names, as the store applies them.
      for (const w of smsggdjSongCatalog.workingSongSavedWrites!()) {
        expect(systems.writeRam(id(), w.offset, w.bytes)).toBeTruthy();
      }
      audio.renderAudio(TICK_MS);
      expect(be.readRam(id())![layout.edited]).toBe(0);
      expect(smsggdjSongCatalog.workingSongDirty!(be.readSram(id())!, be.readRam(id())!)).toBe(false);

      // The close itself. Its teardown flush writes the live battery to disk - a save made only to the FILE would
      // be overwritten here by the stale live battery. It must still hold the song afterwards.
      expect(systems.removeSystem(id())).toBeTruthy();
      removed = true;
      expect(readSongBlock(be.readFile(savPath)!, 0)).toEqual(song);
    } finally {
      if (!removed) systems.removeSystem(id());
    }
  });

  test(`[${tag}] a reset carries an unsaved song through the boot that would blank it, still unsaved`, () => {
    const { id, bootUp, compose, working, follow, romCopy } = freshCart(rom, `sms-carry-${tag}`);
    try {
      bootUp();
      const song = buildMetronomeBlock();
      compose(song);
      const before = id();
      const song0 = smsggdjSongCatalog.readWorkingSong!(be.readRam(before)!)!;

      const now = systems.reset(before)!;
      expect(now != null).toBeTruthy();
      expect(now === before).toBe(false);
      follow(now);

      // The cart's boot, in the store's ticks, until the song can be written without being erased.
      const up = (): boolean => smsggdjSongCatalog.workingSongReady!(be.readRam(now) ?? undefined);
      for (let t = 0; t < BOOT_LIMIT_MS && !up(); t += TICK_MS) audio.renderAudio(TICK_MS);
      expect(up(), "the boot never finished").toBeTruthy();
      // The carry, as settleCarries writes it: the integration's restore of the song read before the reset.
      const writes = smsggdjIntegration.restoreWorkingSong!(be.readFile(romCopy)!, song0, be.readRam(now)!)!;
      expect(writes != null, "the integration offered no restore").toBeTruthy();
      for (const w of writes) expect(systems.writeRam(now, w.offset, w.bytes)).toBeTruthy();

      audio.renderAudio(1000); // and it HOLDS: nothing later in the boot erases it
      expect(working()).toEqual(song);
      const ram = be.readRam(now)!;
      expect(String.fromCharCode(...ram.subarray(layout.name, layout.name + 8))).toBe(NAME);
      expect(ram[layout.edited]).toBe(1); // a reset is not a save
      expect(smsggdjSongCatalog.workingSongDirty!(be.readSram(now)!, ram)).toBeTruthy();
    } finally {
      systems.removeSystem(id());
    }
  });
}
