// A working song that lives OUTSIDE the battery (a work-RAM song, as trackfix's, the fixture tracker cart's, does) is
// in neither the project file nor the `.sav`, so three things could throw it away without a word: closing the window,
// a reset, and the rows that replace what the cart holds. This is the host side of all three over the mock backend, on
// trackfix: the catalog's commit, saving the song INTO the battery, the unsaved-changes list, a reset carrying the song
// across the reboot, the tracked slot, and the project archive's working-song image. It is the shell's half of what
// smsggdj's working-song tests held (their catalog answers are that cart's own tests, in its pack); the
// playback-drift hold, the busy wait and an explicit Load onto a twin are held here on trackfix's groove bit and busy
// byte. The real-core proofs are test-native/trackfix-boot and trackfix-working-song-save.
import "../_trackfix";
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { RecentStore } from "../../src/recentStore";
import { ProjectStore } from "../../src/projectStore";
import { SystemsStore } from "../../src/systemsStore";
import { buildAppRegistry } from "../../src/appHost";
import { hasUnsavedChanges, unsavedChanges } from "../../src/unsavedChanges";
import { unsavedLabel } from "../../ui/app/unsavedRows";
import { saveWorkingSong, loadSongLive, songLoadByNameWouldDiscard } from "../../src/tracker/liveSav";
import type { WorkingSongImage } from "@retroplug/tracker/songCatalog";
import { encodeWorkingSong, decodeWorkingSong } from "@retroplug/tracker/workingSongBlob";
import { composeAppStores } from "../../src/appStores";
import { buildInstanceMenu, type MenuContext } from "../../ui/screens/menu/menuDefs";
import type { MenuItem } from "@retroplug/ui/menu";
import {
  blankSav,
  commitTrackfixUi,
  decodeSlots,
  imageOf,
  isBusy,
  packSongs,
  trackfixRam,
  trackfixRom,
  trackfixSongCatalog as tf,
  withBusy,
  type TfSlot,
} from "../_trackfix";

commitTrackfixUi();

const NOTE = 15; // the fixture's RAM: the working song's note
const EDITED = 10;
const NAME_AT = 11;

const ALFA: TfSlot = { name: "ALFA", note: 60 };
const BETA: TfSlot = { name: "BETA", note: 62 };

/** A working song: the name, the note and the cart's own edited flag. */
interface Song {
  name: string;
  note: number;
  edited?: boolean;
  groove?: boolean;
  playing?: boolean;
}
const image = (name: string, note: number, edited = true): WorkingSongImage => imageOf(name, note, edited);

/** Work RAM holding `song` the way the cart holds it, booted unless `booted` says otherwise. */
const ramWith = (song: Song, booted = true): Uint8Array =>
  trackfixRam({
    booted,
    edited: song.edited ?? true,
    name: song.name,
    note: song.note,
    groove: song.groove,
    playing: song.playing,
  });

const names = (sav: Uint8Array): string[] => decodeSlots(sav).flatMap((s) => (s ? [s.name] : []));
const notes = (sav: Uint8Array): number[] => decodeSlots(sav).flatMap((s) => (s ? [s.note] : []));

// --- the catalog --------------------------------------------------------------------------------------

test("an edited song on a cart that has never saved is UNSAVED, not clean", () => {
  // No directory to hold it, and no slot it could match: the cart says it was edited, so the answer is yes. Without
  // the flag the very same bytes are nothing to keep (a cart that booted into them).
  expect(tf.workingSongImageDirty!(blankSav(), image("MINE", 70))).toBe(true);
  expect(tf.workingSongImageDirty!(blankSav(), image("MINE", 70, false))).toBe(false);
  expect(tf.workingSongDirty!(blankSav(), ramWith({ name: "MINE", note: 70 }))).toBe(true);
});

test("readWorkingSong lifts the name, note and flag - and nothing from a cart still booting", () => {
  const live = tf.readWorkingSong!(ramWith({ name: "MINE", note: 70 }))!;
  expect(live.block).toEqual(Uint8Array.of(70));
  expect(live.name.subarray(0, 4)).toEqual(Uint8Array.from([..."MINE"].map((c) => c.charCodeAt(0))));
  expect(live.edited).toBe(true);
  // The boot sequence's bytes are not the cart's song yet.
  expect(tf.readWorkingSong!(ramWith({ name: "MINE", note: 70 }, false))).toBe(null);
  expect(tf.readWorkingSong!(new Uint8Array(4))).toBe(null);
});

test("commitWorkingSong appends to a fresh cart, and marks the song as the loaded one", () => {
  const r = tf.commitWorkingSong!(blankSav(), image("MINE", 70));
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  expect(r.index).toBe(0);
  expect(r.replaced).toBe(false);
  expect(names(r.sav)).toEqual(["MINE"]);
  expect(r.sav[25]).toBe(0); // the tracked slot: the one it landed in
});

test("commitWorkingSong writes back over the slot the song came from - never over a mere namesake", () => {
  const sav = packSongs([ALFA, BETA]);
  const tracked = tf.trackSlot!(sav, 1)!;
  // Tracked: BETA's edit goes back over BETA.
  const back = tf.commitWorkingSong!(sav, { ...image("BETA", 70), slot: tracked });
  if (!back.ok) throw new Error(`refused: ${back.reason}`);
  expect([back.index, back.replaced]).toEqual([1, true]);
  expect(notes(back.sav)).toEqual([60, 70]);

  // Untracked: the same name is only a name, and the save appends beside it.
  const namesake = tf.commitWorkingSong!(sav, image("BETA", 70));
  if (!namesake.ok) throw new Error(`refused: ${namesake.reason}`);
  expect([namesake.index, namesake.replaced]).toEqual([2, false]);
  expect(notes(namesake.sav)).toEqual([60, 62, 70]);

  // Tracked, but the slot has since been replaced by another song (the cart's own FILES screen): the fingerprint no
  // longer matches, so the save appends rather than overwrite what moved in.
  const swapped = packSongs([ALFA, { name: "ZZZZ", note: 50 }]);
  const moved = tf.commitWorkingSong!(swapped, { ...image("BETA", 70), slot: tracked });
  if (!moved.ok) throw new Error(`refused: ${moved.reason}`);
  expect([moved.index, moved.replaced]).toEqual([2, false]);
  expect(names(moved.sav)).toEqual(["ALFA", "ZZZZ", "BETA"]);
});

test("an untitled song saved over and over stays ONE slot", () => {
  // An empty name is nothing to key a slot on, so only the tracking can make the second save find the first.
  let sav = blankSav();
  let song: WorkingSongImage = image("", 70);
  for (let round = 0; round < 3; round++) {
    const r = tf.commitWorkingSong!(sav, song);
    if (!r.ok) throw new Error(`refused: ${r.reason}`);
    expect(r.index).toBe(0);
    expect(r.replaced).toBe(round > 0);
    sav = r.sav;
    song = { ...image("", 71 + round), slot: tf.trackSlot!(sav, 0)! };
  }
  expect(decodeSlots(sav).filter((s) => s !== null).length).toBe(1);
});

test("commitWorkingSong says WHY it cannot: an unreadable battery, a blank song, a full cart", () => {
  const noMagic = blankSav();
  noMagic[10] = 0x55; // not blank, no magic: no cart's save
  expect(tf.commitWorkingSong!(noMagic, image("X", 70))).toEqual({ ok: false, reason: "format" });
  expect(tf.commitWorkingSong!(blankSav(), image("X", 0))).toEqual({ ok: false, reason: "format" });
  const full = packSongs([ALFA, BETA, { name: "CCCC", note: 64 }, { name: "DDDD", note: 65 }]);
  expect(tf.commitWorkingSong!(full, image("NEWS", 70))).toEqual({ ok: false, reason: "full" });
});

// --- saving it into the LIVE battery ---------------------------------------------------------------------

function tfProject() {
  const be = new MockBackend("/cfg");
  const project = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  be.seed("/roms/trackfix.rpfix", trackfixRom("TRAKFIX1"));
  const id = project.systems.addSystem("/roms/trackfix.rpfix")!;
  be.setSram(id, blankSav());
  be.seed("/roms/trackfix.sav", blankSav()); // battery mirrored: only the working song is unsaved
  project.save("/proj/p.rplg");
  return { be, project, systems: project.systems, id };
}

test("saveWorkingSong writes the song into the LIVE battery and tells the cart it is saved", async () => {
  // Into the live battery, not just the file: the teardown flush writes readSram to disk, so a file-only
  // save would be overwritten by the stale battery on the very close it was made for.
  const { be, systems, id } = tfProject();
  be.setRam(id, ramWith({ name: "LIVE", note: 70 }));
  const sys = systems.systems()[0];

  const r = await saveWorkingSong(be, systems, sys);
  expect(r).toEqual({ kind: "saved", index: 0, replaced: false });
  expect(names(be.readSram(id)!)).toEqual(["LIVE"]);
  expect(notes(be.readSram(id)!)).toEqual([70]);
  expect(be.readRam(id)![EDITED]).toBe(0); // the cart's own flag, cleared as its save clears it
  expect(be.readFile("/roms/trackfix.sav.bak")).toEqual(blankSav()); // the pre-save battery, backed up

  expect(await saveWorkingSong(be, systems, sys)).toEqual({ kind: "clean" }); // nothing left to save
});

test("saveWorkingSong refuses, and changes nothing, when the cart cannot take the song", async () => {
  const { be, systems, id } = tfProject();
  const garbage = blankSav();
  garbage[10] = 0x55;
  be.setSram(id, garbage);
  be.setRam(id, ramWith({ name: "LIVE", note: 70 }));
  expect(await saveWorkingSong(be, systems, systems.systems()[0])).toEqual({ kind: "refused", reason: "format" });
  expect(be.readSram(id)).toEqual(garbage);
  expect(be.readRam(id)![EDITED]).toBe(1);
});

// --- the unsaved-changes prompt ---------------------------------------------------------------------------

test("an unsaved working song is an unsaved change, named, with where Save will put it", () => {
  const { be, project, id } = tfProject();
  expect(hasUnsavedChanges(be, project)).toBe(false);

  be.setRam(id, ramWith({ name: "MINE", note: 70 }));
  expect(hasUnsavedChanges(be, project)).toBe(true); // the close guard's gate
  const items = unsavedChanges(be, project);
  expect(items).toEqual([{ kind: "song", id, name: "MINE", savPath: "/roms/trackfix.sav", newSlot: true }]);
  expect(unsavedLabel(items[0])).toBe("Song: MINE -> trackfix.sav (new slot)");
});

test("the prompt says up front when Save cannot store the song, and why", () => {
  const { be, project, id } = tfProject();
  const garbage = blankSav();
  garbage[10] = 0x55;
  be.setSram(id, garbage);
  be.seed("/roms/trackfix.sav", garbage);
  be.setRam(id, ramWith({ name: "", note: 70 }));
  const items = unsavedChanges(be, project);
  expect(items).toEqual([
    { kind: "song", id, name: "", savPath: "/roms/trackfix.sav", newSlot: true, blocked: "format" },
  ]);
  expect(unsavedLabel(items[0])).toBe("Song: (untitled) (old save format, can't save)");
});

test("a full battery is blocked up front too, so the prompt does not offer a save that cannot happen", () => {
  const { be, project, id } = tfProject();
  const full = packSongs([ALFA, BETA, { name: "CCCC", note: 64 }, { name: "DDDD", note: 65 }]);
  be.setSram(id, full);
  be.seed("/roms/trackfix.sav", full);
  be.setRam(id, ramWith({ name: "MINE", note: 70 }));
  const items = unsavedChanges(be, project);
  expect(items.length).toBe(1);
  expect(items[0]).toEqual({
    kind: "song",
    id,
    name: "MINE",
    savPath: "/roms/trackfix.sav",
    newSlot: true,
    blocked: "full",
  });
});

// --- a reset carries the song across the reboot -----------------------------------------------------------

test("a reset carries an unsaved working song across the reboot and puts it back once the cart is up", () => {
  const be = new MockBackend("/cfg");
  const systems = new SystemsStore(be, () => {}, buildAppRegistry());
  be.seed("/roms/trackfix.rpfix", trackfixRom("TRAKFIX1"));
  const oldId = systems.addSystem("/roms/trackfix.rpfix")!;
  be.setRam(oldId, ramWith({ name: "CARR", note: 71 }));

  const newId = systems.reset(oldId)!;
  expect(newId === oldId).toBe(false);
  expect(systems.hasCarries()).toBe(true);
  // While the new cart boots it holds nothing yet, but the song is not lost: the image answers for it, so
  // a close in this window still sees an unsaved song.
  be.setRam(newId, trackfixRam({ booted: false }));
  expect(systems.workingSongImage(newId)!.block).toEqual(Uint8Array.of(71));
  systems.settleCarries();
  expect(systems.hasCarries()).toBe(true); // not booted: still waiting, nothing written into the boot

  be.setRam(newId, trackfixRam({ booted: true })); // the cart is up, blank, as its boot leaves it
  systems.settleCarries();
  expect(systems.hasCarries()).toBe(false);
  const ram = be.readRam(newId)!;
  expect(ram[NOTE]).toBe(71);
  expect(ram.subarray(NAME_AT, NAME_AT + 4)).toEqual(Uint8Array.from([..."CARR"].map((c) => c.charCodeAt(0))));
  expect(ram[EDITED]).toBe(1); // still unsaved after the reset - a reset is not a save
  systems.removeSystem(newId);
});

test("a song saved while it is being carried lands clean", () => {
  const be = new MockBackend("/cfg");
  const systems = new SystemsStore(be, () => {}, buildAppRegistry());
  be.seed("/roms/trackfix.rpfix", trackfixRom("TRAKFIX1"));
  const oldId = systems.addSystem("/roms/trackfix.rpfix")!;
  be.setRam(oldId, ramWith({ name: "CARR", note: 71 }));
  const newId = systems.reset(oldId)!;
  expect(systems.workingSongImage(newId)!.edited).toBe(true);
  systems.markCarriedSongSaved(newId);
  be.setRam(newId, trackfixRam({ booted: true, edited: true })); // a flag the restore must actively clear
  systems.settleCarries();
  expect(be.readRam(newId)![NOTE]).toBe(71); // it DID land
  expect(be.readRam(newId)![EDITED]).toBe(0);
  systems.removeSystem(newId);
});

test("a second reset inside the boot window carries the ORIGINAL song, not the blank one booting", () => {
  const be = new MockBackend("/cfg");
  const systems = new SystemsStore(be, () => {}, buildAppRegistry());
  be.seed("/roms/trackfix.rpfix", trackfixRom("TRAKFIX1"));
  const a = systems.addSystem("/roms/trackfix.rpfix")!;
  be.setRam(a, ramWith({ name: "CARR", note: 71 }));
  const b = systems.reset(a)!;
  be.setRam(b, trackfixRam({ booted: false }));
  const c = systems.reset(b)!;
  be.setRam(c, trackfixRam({ booted: true }));
  systems.settleCarries();
  expect(be.readRam(c)![NOTE]).toBe(71);
  systems.removeSystem(c);
});

test("two carts carrying at once: the one that is up gets its song, the other waits for its own boot", () => {
  const be = new MockBackend("/cfg");
  const systems = new SystemsStore(be, () => {}, buildAppRegistry());
  be.seed("/roms/trackfix.rpfix", trackfixRom("TRAKFIX1"));
  const a = systems.addSystem("/roms/trackfix.rpfix")!;
  const b = systems.addSystem("/roms/trackfix.rpfix")!;
  be.setRam(a, ramWith({ name: "AAAA", note: 71 }));
  be.setRam(b, ramWith({ name: "BBBB", note: 72 }));
  const newA = systems.reset(a)!;
  const newB = systems.reset(b)!;
  be.setRam(newA, trackfixRam({ booted: false }));
  be.setRam(newB, trackfixRam({ booted: true }));
  // The later-parked one is up first: it lands, past the earlier one that is still booting.
  systems.settleCarries();
  expect(be.readRam(newB)![NOTE]).toBe(72);
  expect(systems.pendingCarry(newB)).toBe(null);
  expect(be.readRam(newA)![NOTE] === 71).toBe(false);
  expect(systems.pendingCarry(newA)!.block).toEqual(Uint8Array.of(71));
  expect(systems.hasCarries()).toBe(true);

  be.setRam(newA, trackfixRam({ booted: true }));
  systems.settleCarries();
  expect(be.readRam(newA)![NOTE]).toBe(71);
  expect(be.readRam(newB)![NOTE]).toBe(72);
  expect(systems.hasCarries()).toBe(false);
  systems.removeSystem(newA);
  systems.removeSystem(newB);
});

test("a carried song's own slot wins over the slot its system was adopted with", () => {
  const be = new MockBackend("/cfg");
  const systems = new SystemsStore(be, () => {}, buildAppRegistry());
  be.seed("/roms/trackfix.rpfix", trackfixRom("TRAKFIX1"));
  const sav = packSongs([ALFA, BETA]);
  const id = systems.adopt(
    { romPath: "/roms/trackfix.rpfix", core: "consolefix", workingSlot: tf.trackSlot!(sav, 0)! },
    { song: { ...image("BETA", 70), slot: tf.trackSlot!(sav, 1)! } },
  )!;
  be.setSram(id, sav);
  be.setRam(id, trackfixRam({ booted: true }));
  const flush = deferRamWrites(be);
  systems.settleCarries();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1); // while the writes are still queued
  flush();
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1); // and once they have landed
  expect(systems.systems()[0].workingSlot!.index).toBe(1);
  systems.removeSystem(id);
});

// --- the rows that REPLACE what the cart holds confirm first ----------------------------------------------

function menuCtx(stores: ReturnType<typeof composeAppStores>): MenuContext {
  return {
    stores,
    settings: stores.project.settings(),
    userConfig: stores.userConfig.config(),
    bindings: stores.bindings.resolvedBindings(),
    systems: stores.project.systems.view(),
    recent: stores.recent.view(),
    version: "",
    newProject: () => {},
    loadProject: () => {},
    loadRomAsProject: () => {},
    requestExit: () => {},
    beginSongImport: () => {},
  };
}

/** Find a menu row by id anywhere under `items`. */
function findRow(items: MenuItem[], id: string): MenuItem | undefined {
  for (const i of items) {
    if (i.id === id) return i;
    const hit = i.children ? findRow(i.children, id) : undefined;
    if (hit) return hit;
  }
  return undefined;
}

function tfMenu() {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/trackfix.rpfix", trackfixRom("TRAKFIX1"));
  stores.project.systems.loadRom("/roms/trackfix.rpfix");
  const id = stores.project.systems.view()[0].id;
  be.setSram(id, blankSav());
  const rows = (): MenuItem[] => {
    const sys = stores.project.systems.view().find((x) => x.id === id)!;
    const inst = buildInstanceMenu({ ...menuCtx(stores), system: sys }).items;
    return inst.find((i) => i.id === "inst-system")!.children!;
  };
  const items = (): MenuItem[] => {
    const sys = stores.project.systems.view().find((x) => x.id === id)!;
    return buildInstanceMenu({ ...menuCtx(stores), system: sys }).items;
  };
  return { be, stores, id, rows, items };
}

test("Load SRAM / Load State / New SRAM confirm only when an unsaved working song would be lost", () => {
  const { be, id, rows } = tfMenu();
  const kinds = () => ["sys-loadsram", "sys-loadstate", "sys-newsram"].map((r) => rows().find((i) => i.id === r)?.kind);

  be.setRam(id, ramWith({ name: "MINE", note: 70, edited: false })); // a song, but nothing unsaved in it
  expect(kinds()).toEqual(["action", "action", "action"]);

  be.setRam(id, ramWith({ name: "MINE", note: 70 })); // edited, and in no slot
  expect(kinds()).toEqual(["prompt", "prompt", "prompt"]);
  const load = rows().find((i) => i.id === "sys-loadsram")!;
  expect(load.prompt!.confirm).toBe(true);
  expect(load.prompt!.title).toBe("Load SRAM? The working song has unsaved changes - they will be lost.");
});

test("an in-place rebuild keeps the system findable: currentId follows reset, and is null once removed", () => {
  // What keeps the instance menu on its cart when a keep-open row (FM Audio) resets it under a new id.
  const be = new MockBackend("/cfg");
  const systems = new SystemsStore(be, () => {}, buildAppRegistry());
  be.seed("/roms/trackfix.rpfix", trackfixRom("TRAKFIX1"));
  const a = systems.addSystem("/roms/trackfix.rpfix")!;
  const b = systems.reset(a)!;
  const c = systems.reset(b)!;
  expect(systems.currentId(a)).toBe(c);
  expect(systems.currentId(c)).toBe(c);
  systems.removeSystem(c);
  expect(systems.currentId(a)).toBe(null);
  expect(systems.currentId(12345)).toBe(null);
});

// --- tracking which slot the working song is ---------------------------------------------------------------

test("Save tracks its slot, a menu Load tracks its slot, and an in-cart load re-syncs it", async () => {
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([ALFA, BETA]));
  const sys = () => systems.systems()[0];

  // The cart loaded BETA on its own: unedited, identical to slot 1. The watcher sees it.
  be.setRam(id, ramWith({ name: "BETA", note: 62, edited: false }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1);

  // Edited: Save writes back over slot 1 instead of appending a second BETA.
  be.setRam(id, ramWith({ name: "BETA", note: 70 }));
  expect(await saveWorkingSong(be, systems, sys())).toEqual({ kind: "saved", index: 1, replaced: true });
  expect(names(be.readSram(id)!).length).toBe(2);
  expect(notes(be.readSram(id)!)).toEqual([60, 70]);

  // A host-side Load of ALFA retargets it to slot 0 - on the watcher's first look once it has landed (not
  // before: a reset or export ahead of the queued writes would carry the old song tracked to the new slot).
  expect(loadSongLive(be, systems, sys(), 0)).toBe(true);
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(0);
});

test("a save made against a battery the cart wrote meanwhile is rebuilt, not written blind over it", async () => {
  // The image is built from a snapshot up to ~0.5 s old and replaces the whole battery. A cart that saves
  // a song itself in that window must not have it reverted.
  const { be, systems, id } = tfProject();
  be.setRam(id, ramWith({ name: "LIVE", note: 70 }));
  const real = be.writeSram.bind(be);
  let raced = false;
  be.writeSram = (i, off, bytes, expect) => {
    if (!raced) {
      raced = true; // the cart saves its own song an instant before ours lands
      be.setSram(id, packSongs([{ name: "CART", note: 80 }]));
    }
    return real(i, off, bytes, expect);
  };
  const saved = await saveWorkingSong(be, systems, systems.systems()[0]);
  expect(saved).toEqual({ kind: "saved", index: 1, replaced: false });
  expect(names(be.readSram(id)!)).toEqual(["CART", "LIVE"]);
});

test("an in-cart FILES CLEAR that renumbers slots cannot make Save overwrite the song that moved in", () => {
  // [untitled A, untitled B], A tracked at slot 0, A edited, the user CLEARs slot 0 in the cart so B moves to 0 - a
  // save by index and name alone would write the edited A over B.
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([{ name: "", note: 60 }, { name: "", note: 62 }]));
  be.setRam(id, ramWith({ name: "", note: 60, edited: false }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(0);

  be.setRam(id, ramWith({ name: "", note: 70 })); // edited
  be.setSram(id, packSongs([{ name: "", note: 62 }])); // the cart's own CLEAR of slot 0
  const r = tf.commitWorkingSong!(be.readSram(id)!, systems.workingSongImage(id)!);
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  expect(r.replaced).toBe(false); // appended
  expect(notes(r.sav)).toEqual([62, 70]); // B survives
});

test("an in-cart NEW drops the tracked slot, so saving the new song cannot overwrite the loaded one", () => {
  // Load untitled A, NEW in the cart, compose, Save - A would be overwritten if the tracked slot only ever moved on a
  // MATCH, since a fresh song matches nothing.
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([{ name: "", note: 60 }]));
  be.setRam(id, ramWith({ name: "", note: 60, edited: false }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(0);

  be.setRam(id, ramWith({ name: "", note: 77, edited: false }));
  systems.observeWorkingSongs(); // the next frame: a clean song in no slot
  expect(systems.workingSongImage(id)!.slot).toBe(undefined);
});

test("a write that lands, then a cart write before the poll looks, still finishes the save", async () => {
  // Read as a conflict, the retry would find the song already saved and return "clean", leaving the
  // cart's UNSAVED flag set forever and the slot untracked, so the next save would append a duplicate.
  const { be, systems, id } = tfProject();
  be.setRam(id, ramWith({ name: "LIVE", note: 70 }));
  const real = be.writeSram.bind(be);
  let once = false;
  be.writeSram = (i, off, bytes, expect) => {
    const ok = real(i, off, bytes, expect);
    if (!once) {
      once = true;
      const after = be.readSram(id)!.slice();
      after[30] ^= 0x5a; // the cart touches its battery (outside the slots) right after ours lands
      be.setSram(id, after);
    }
    return ok;
  };
  const r = await saveWorkingSong(be, systems, systems.systems()[0]);
  expect(r).toEqual({ kind: "saved", index: 0, replaced: false });
  expect(be.readRam(id)![EDITED]).toBe(0);
  expect(systems.workingSongImage(id)!.slot!.index).toBe(0);
});

test("the tracked slot is persisted with the project, so a reopened session saves back over it", () => {
  // A DAW session reopens from a savestate with the song already edited, so nothing re-derives the slot;
  // in memory only, every reopen-edit-save cycle would append another copy.
  const { be, project, systems, id } = tfProject();
  const sav = packSongs([ALFA]);
  be.setSram(id, sav);
  be.setRam(id, ramWith({ name: "ALFA", note: 60, edited: false }));
  systems.observeWorkingSongs();
  const zip = project.exportBytes()!;
  expect(project.loadBytes(zip).kind).toBe("loaded");
  const reopened = systems.systems()[0];
  expect(reopened.workingSlot!.index).toBe(0);
  expect(reopened.workingSlot!.fingerprint).toBe(tf.trackSlot!(sav, 0)!.fingerprint);
});

test("a working song still being carried when the project is exported lands after the export is loaded", () => {
  // The savestate of a cart inside a reset's boot window holds the BLANK song; a DAW saving its session then
  // (or with the editor closed, so nothing settles it) must not lose the song on reopen.
  const { be, project, systems, id } = tfProject();
  be.setRam(id, ramWith({ name: "CARR", note: 71 }));
  const newId = systems.reset(id)!;
  expect(systems.pendingCarry(newId) != null).toBe(true);
  const zip = project.exportBytes()!;

  expect(project.loadBytes(zip).kind).toBe("loaded");
  const reopened = systems.systems()[0].id;
  expect(systems.pendingCarry(reopened)!.block).toEqual(Uint8Array.of(71));
  be.setRam(reopened, trackfixRam({ booted: true }));
  systems.settleCarries();
  expect(be.readRam(reopened)![NOTE]).toBe(71);
  expect(be.readRam(reopened)![EDITED]).toBe(1);
});

test("the archived working song round-trips byte for byte, and anything else decodes to nothing", () => {
  const song: WorkingSongImage = { ...image("RT", 73), slot: { index: 2, fingerprint: 0xdeadbeef } };
  const bytes = encodeWorkingSong(song);
  const back = decodeWorkingSong(bytes)!;
  expect(back.block).toEqual(song.block);
  expect(back.name).toEqual(song.name);
  expect(back.echo).toEqual(song.echo);
  expect(back.slot).toEqual(song.slot);
  expect(back.edited).toBe(true);
  expect(encodeWorkingSong(back)).toEqual(bytes); // byte for byte, through the archive's own codec
  const bad = encodeWorkingSong(song);
  bad[4] = 4; // a newer version
  expect(decodeWorkingSong(bad)).toBe(null);
  expect(decodeWorkingSong(encodeWorkingSong(song).subarray(0, 10))).toBe(null);
});

// --- the tracked slot through a rebuild -------------------------------------------------------------------

/** The audio thread, for a test: writeRam queued and applied only when the "block" runs. */
function deferRamWrites(be: MockBackend): () => void {
  const queue: [number, number, Uint8Array][] = [];
  const real = be.writeRam.bind(be);
  be.writeRam = (id, off, bytes) => {
    queue.push([id, off, bytes.slice()]);
    return true;
  };
  return () => {
    for (const [id, off, bytes] of queue.splice(0)) real(id, off, bytes);
  };
}

test("Load State drops the tracked slot, so Save cannot overwrite the song it used to name", () => {
  // [untitled A, KEEP], A loaded and tracked at 0, Load State of an edited untitled B: were the slot to survive the
  // rebuild, both checks would pass and Save would write B over A.
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([{ name: "", note: 60 }, { name: "KEEP", note: 62 }]));
  be.setRam(id, ramWith({ name: "", note: 60, edited: false }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(0);
  be.seed("/states/b.ss0", new Uint8Array(16));
  const newId = systems.loadState(id, "/states/b.ss0")!;
  be.setRam(newId, ramWith({ name: "", note: 77 })); // the restored, edited B
  be.setSram(newId, be.readSram(id) ?? packSongs([{ name: "", note: 60 }, { name: "KEEP", note: 62 }]));
  const r = tf.commitWorkingSong!(be.readSram(newId)!, systems.workingSongImage(newId)!);
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  expect(r.replaced).toBe(false);
  expect(notes(r.sav)).toEqual([60, 62, 77]); // A survives
});

test("a reset keeps the tracked slot through the frame its carry is still landing", () => {
  // settleCarries queues the restore and the watcher runs the same frame, sees the blank booted song (clean, in no
  // slot), and must not clear the slot just restored, or the next Save appends.
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([ALFA, BETA]));
  be.setRam(id, ramWith({ name: "BETA", note: 62, edited: false }));
  systems.observeWorkingSongs();
  be.setRam(id, ramWith({ name: "BETA", note: 70 })); // edited
  const newId = systems.reset(id)!;
  be.setSram(newId, be.readSram(id) ?? packSongs([ALFA, BETA]));
  const land = deferRamWrites(be);
  be.setRam(newId, trackfixRam({ booted: true })); // booted blank
  systems.settleCarries();
  systems.observeWorkingSongs(); // same frame: the writes have not landed
  land(); // the audio block
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(newId)!.slot!.index).toBe(1);
  const r = tf.commitWorkingSong!(be.readSram(newId)!, systems.workingSongImage(newId)!);
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  expect(r.replaced).toBe(true);
  expect(names(r.sav).length).toBe(2);
});

test("the Songs menu still guards its rows while a reset is carrying the song back", () => {
  // Inside the boot window the cart holds nothing, so a RAM-only check would make Move Up a plain action: it
  // would cold-boot the cart, the carry's id would die with the old core, and the song would be gone.
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/trackfix.rpfix", trackfixRom("TRAKFIX1"));
  stores.project.systems.loadRom("/roms/trackfix.rpfix");
  const id = stores.project.systems.view()[0].id;
  const two = packSongs([ALFA, BETA]);
  be.setSram(id, two);
  be.setRam(id, ramWith({ name: "MINE", note: 70 }));
  const newId = stores.project.systems.reset(id)!;
  be.setSram(newId, two);
  be.setRam(newId, trackfixRam({ booted: false }));
  const sys = stores.project.systems.view().find((x) => x.id === newId)!;
  const up = findRow(buildInstanceMenu({ ...menuCtx(stores), system: sys }).items, "trackfix-song-1-up");
  expect(up?.kind).toBe("prompt");
});

test("a Recent request for the last SAVED song still asks before replacing an unrelated unsaved one", () => {
  // The tracked slot names the last song saved or loaded, and a no-op check that read it instead of the cart would
  // take a request for that song as "already loaded" and replace the unsaved working song with no prompt.
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([ALFA], 0));
  be.setRam(id, ramWith({ name: "MINE", note: 70 }));
  expect(songLoadByNameWouldDiscard(systems, systems.systems()[0], "ALFA")).toBe(true);
});

test("a song request waits for a reset's carry to land instead of being overwritten by it", () => {
  const { be, project, systems, id } = tfProject();
  be.setSram(id, packSongs([ALFA]));
  be.setRam(id, ramWith({ name: "MINE", note: 70 }));
  const newId = systems.reset(id)!;
  be.setSram(newId, packSongs([ALFA]));
  be.setRam(newId, trackfixRam({ booted: true }));
  project.requestSong({ name: "ALFA", confirmed: false });
  expect(project.settleSong()).toBe("waiting"); // the carry has not landed
  systems.settleCarries();
  systems.observeWorkingSongs();
  // Landed: the carried MINE is the working song, unsaved - so the request now asks first.
  const r = project.settleSong();
  expect(typeof r === "object" && r.kind === "discard").toBe(true);
});

test("an export just after a carry lands still ships the song, since the savestate lags behind", () => {
  const { be, systems, id } = tfProject();
  be.setRam(id, ramWith({ name: "CARR", note: 71 }));
  const newId = systems.reset(id)!;
  be.setRam(newId, trackfixRam({ booted: true }));
  systems.settleCarries();
  expect(systems.pendingCarry(newId)).toBe(null);
  expect(systems.exportableWorkingSong(newId)!.block).toEqual(Uint8Array.of(71)); // read live: the restore landed
});

test("while a carry is landing, Save, the prompt and an export all see the carried song, not the blank", async () => {
  // Were settleCarries to drop the carry before its queued writes apply, everything but settleSong would read
  // live RAM: an export would ship the blank as the song, the prompt would list nothing, Save would do nothing.
  const { be, project, systems, id } = tfProject();
  be.setRam(id, ramWith({ name: "CARR", note: 71 }));
  const newId = systems.reset(id)!;
  be.setSram(newId, blankSav());
  be.seed("/roms/trackfix.sav", blankSav());
  be.setRam(newId, trackfixRam({ booted: true })); // booted blank
  const flush = deferRamWrites(be);
  systems.settleCarries();
  expect(systems.exportableWorkingSong(newId)!.block).toEqual(Uint8Array.of(71));
  expect(unsavedChanges(be, project).some((i) => i.kind === "song" && i.name === "CARR")).toBe(true);
  expect((await saveWorkingSong(be, systems, systems.systems()[0])).kind).toBe("saved");
  flush();
  expect(names(be.readSram(newId)!)).toEqual(["CARR"]);
});

test("a just-saved song read against a battery a block behind is re-checked, not given up on", () => {
  // The cart clears its unsaved flag in the routine that writes its battery; read a block apart, the
  // song matches no slot, and a cached verdict would mean it is never looked at again.
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([ALFA])); // the OLD battery
  be.setRam(id, ramWith({ name: "MINE", note: 70, edited: false })); // just saved by the cart
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot).toBe(undefined);
  be.setSram(id, packSongs([ALFA, { name: "MINE", note: 70 }]));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot?.index).toBe(1);
});

test("an edit made the moment a carry lands is what Save stores - not the carried song", async () => {
  // Were the window to stay open until RAM matches the CARRIED song, an edit that lands with the restore would keep
  // it open, and Save would store the pre-edit song and mark the edit saved.
  const { be, systems, id } = tfProject();
  be.setRam(id, ramWith({ name: "CARR", note: 71 }));
  const newId = systems.reset(id)!;
  be.setSram(newId, blankSav());
  be.setRam(newId, trackfixRam({ booted: true })); // booted blank
  const flush = deferRamWrites(be);
  systems.settleCarries();
  flush(); // the restore lands...
  be.setRam(newId, ramWith({ name: "CARR", note: 72 })); // ...and the user's first edit with it, before any frame
  expect(systems.workingSongImage(newId)!.block).toEqual(Uint8Array.of(72));
  expect((await saveWorkingSong(be, systems, systems.systems()[0])).kind).toBe("saved");
  expect(notes(be.readSram(newId)!)).toEqual([72]);
});

test("a reset in the blocks between the cart writing a loaded song and clearing its flag carries it clean", () => {
  // The cart writes the song it LOADS, then clears its edited flag a few blocks later. A reset in between would
  // carry it as edited, with the stale slot, and the new cart never clears that flag: it would read
  // UNSAVED forever and the next Save would append a duplicate.
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([{ name: "LOW", note: 60 }, { name: "HIGH", note: 62 }]));
  be.setRam(id, ramWith({ name: "HIGH", note: 62, edited: false }));
  systems.observeWorkingSongs(); // tracks HIGH at 1
  be.setRam(id, ramWith({ name: "LOW", note: 60, edited: true })); // the cart's load of LOW, flag not cleared yet
  const newId = systems.reset(id)!;
  const carried = systems.pendingCarry(newId)!;
  expect(carried.edited).toBe(false); // carried clean...
  // ...and once it lands, the watcher's first clean look retargets it to the slot it came from.
  be.setSram(newId, packSongs([{ name: "LOW", note: 60 }, { name: "HIGH", note: 62 }]));
  be.setRam(newId, trackfixRam({ booted: true }));
  systems.settleCarries();
  systems.observeWorkingSongs();
  expect(be.readRam(newId)![EDITED]).toBe(0);
  expect(systems.workingSongImage(newId)!.slot!.index).toBe(0);
});

test("the Songs menu offers Save Working Song & Load for a work-RAM song, and does it live", async () => {
  // The menu's save row writes into the live battery and then loads, with no [working] row for a song that is RAM.
  const { be, id, items } = tfMenu();
  be.setSram(id, packSongs([{ name: "LOW", note: 60 }, { name: "HIGH", note: 62 }], 0));
  be.setRam(id, ramWith({ name: "HIGH", note: 71 }));
  const songs = findRow(items(), "trackfix-songs")!.children!;
  expect(songs.some((r) => r.label.includes("[working]"))).toBe(false);
  const save = findRow(items(), "trackfix-song-0-load-save")!;
  expect(save.disabled ?? false).toBe(false);
  save.onSelect!();
  // The save waits for the working song to hold still (a few blocks), then writes and lands.
  const timers = globalThis as unknown as { setTimeout: (f: () => void, ms: number) => void };
  await new Promise<void>((r) => timers.setTimeout(r, 300));
  expect(names(be.readSram(id)!)).toEqual(["LOW", "HIGH", "HIGH"]); // saved (untracked: appended)
  expect(be.readRam(id)![NOTE]).toBe(60); // and LOW loaded, live
});

test("a Songs-menu load settles into the instance whose menu it was, not whichever is focused by then", () => {
  // A request parked while instance 2 reboots, focus moving to instance 1, must not land the confirmed load THERE,
  // replacing instance 1's unsaved song unprompted.
  const be = new MockBackend("/cfg");
  const project = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  be.seed("/roms/trackfix.rpfix", trackfixRom("TRAKFIX1"));
  const one = project.systems.addSystem("/roms/trackfix.rpfix")!;
  const two = project.systems.addSystem("/roms/trackfix.rpfix")!;
  const sav = packSongs([ALFA, BETA]);
  be.setSram(one, sav);
  be.setSram(two, sav);
  be.setRam(one, ramWith({ name: "ONE", note: 71 }));
  be.setRam(two, ramWith({ name: "TWO", note: 72, edited: false }));
  project.systems.setFocus(two);
  project.requestSong({ index: 1, confirmed: true, systemId: two });
  project.systems.setFocus(one); // focus moves before it settles
  expect(project.settleSong()).toBe("loaded");
  expect(be.readRam(two)![NOTE]).toBe(62); // BETA, into instance 2
  expect(be.readRam(one)![NOTE]).toBe(71); // ONE untouched
});

test("an edit passing through an older copy's bytes for one frame does not move the tracked slot", async () => {
  // [SONG v1, SONG v2], v2 loaded (tracked 1); one observed frame of the edit equal to v1 must not count as "identical,
  // so clean" and retarget to 0, or Save would overwrite v1 with v3.
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([{ name: "SONG", note: 60 }, { name: "SONG", note: 62 }]));
  be.setRam(id, ramWith({ name: "SONG", note: 62, edited: false }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1);
  be.setRam(id, ramWith({ name: "SONG", note: 60, edited: true })); // the edit passes through v1's value
  systems.observeWorkingSongs();
  be.setRam(id, ramWith({ name: "SONG", note: 63, edited: true })); // and goes on to v3
  systems.observeWorkingSongs();
  const saved = await saveWorkingSong(be, systems, systems.systems()[0]);
  expect(saved).toEqual({ kind: "saved", index: 1, replaced: true });
  expect(notes(be.readSram(id)!)).toEqual([60, 63]); // v1 survives
});

test("a song the cart saves to a new row moves the tracking there, by the battery's change alone", async () => {
  // A watcher keyed only on the WORKING song, which a save of an otherwise unchanged song does not change, would
  // leave tracking on the old row, and the next host Save would write there.
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([{ name: "", note: 60 }]));
  be.setRam(id, ramWith({ name: "", note: 60, edited: false }));
  systems.observeWorkingSongs(); // tracked at 0
  be.setRam(id, ramWith({ name: "", note: 70, edited: true }));
  systems.observeWorkingSongs();
  // The cart's own SAVE to a new row: the battery grows and the flag clears; the working song's bytes do not change.
  be.setSram(id, packSongs([{ name: "", note: 60 }, { name: "", note: 70 }]));
  be.setRam(id, ramWith({ name: "", note: 70, edited: false }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1);
  be.setRam(id, ramWith({ name: "", note: 71, edited: true }));
  expect((await saveWorkingSong(be, systems, systems.systems()[0])).kind).toBe("saved");
  expect(notes(be.readSram(id)!)).toEqual([60, 71]); // the original, untouched
});

test("a re-carried song the cart already holds opens no landing window", () => {
  // Exported within 2 s of a carry landing, the project re-carries a song its savestate already holds; a window
  // keyed on the song's own signal would swallow the cart's next same-content LOAD for up to 120 frames.
  const { be, systems, id } = tfProject();
  be.setRam(id, ramWith({ name: "SAME", note: 71 }));
  const newId = systems.reset(id)!;
  be.setRam(newId, ramWith({ name: "SAME", note: 71 })); // already there when it settles
  systems.settleCarries();
  expect(systems.isRestoringSong(newId)).toBe(false);
});

test("a re-asked menu load still asks when the working song merely shares the target's name", () => {
  // A parked Songs-menu load must keep its confirmation when its cart is rebuilt (a Load State restoring unsaved
  // work): re-checked with the by-NAME test, the working song "A" and the target "A" would be taken for "already
  // loaded, nothing to lose" though they are different songs.
  const { be, project, id } = tfProject();
  be.setSram(id, packSongs([{ name: "A", note: 60 }]));
  be.setRam(id, ramWith({ name: "A", note: 75 })); // unsaved, and named like slot 0
  project.requestSong({ index: 0, confirmed: false, systemId: id });
  const r = project.settleSong();
  expect(typeof r === "object" && r.kind === "discard").toBe(true);
});

// --- playback drift (WorkingSongs.observe, slotStillFits) ------------------------------------------

test("playback rewriting the groove keeps the tracked slot, and the same change on a stopped cart drops it", () => {
  // The cart's playback rewrites the song's groove without setting its unsaved flag; read as a new song, the tracking
  // would be dropped and the next Save would append a copy. Only while the cart plays, though: a stopped cart's groove
  // change looks exactly like an in-cart NEW over a groove template.
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([ALFA]));
  be.setRam(id, ramWith({ name: "ALFA", note: 60, edited: false }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot?.index).toBe(0);
  be.setRam(id, ramWith({ name: "ALFA", note: 60, edited: false, groove: true })); // stopped
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot).toBe(undefined);
  be.setRam(id, ramWith({ name: "ALFA", note: 60, edited: false })); // back to the saved song: tracked again
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot?.index).toBe(0);
  be.setRam(id, ramWith({ name: "ALFA", note: 60, edited: false, groove: true, playing: true }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot?.index).toBe(0);
  // ...whereas an in-cart NEW (a different song, still clean, still playing) drops it.
  be.setRam(id, ramWith({ name: "", note: 77, edited: false, playing: true }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot).toBe(undefined);
});

test("playback drift onto an older version's exact groove keeps tracking the version being played", () => {
  // v1 (slot 0) and v2 (slot 1) differ only in their groove. Playing v2, playback sets v1's groove: the song is now
  // identical to v1, which a plain match would take for an in-cart LOAD of v1, so the next edit and Save would
  // overwrite v1. The directory did not move, so it was playback.
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([{ name: "SONG", note: 60 }, { name: "SONG", note: 60, groove: true }]));
  be.setRam(id, ramWith({ name: "SONG", note: 60, edited: false, groove: true }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1);
  be.setRam(id, ramWith({ name: "SONG", note: 60, edited: false, playing: true }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1);
});

test("a drifted song the cart saves to a new row moves the tracking there", async () => {
  // With playback drift first, the cart's own save of the drifted song to a new row changes the battery and not the
  // working song: the directory moved, so it is a save and not drift, and the exact match is where it went. Tracking
  // left on the old row would have Save overwrite the original with its groove changed.
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([ALFA]));
  be.setRam(id, ramWith({ name: "ALFA", note: 60, edited: false }));
  systems.observeWorkingSongs(); // tracked at 0
  be.setRam(id, ramWith({ name: "ALFA", note: 60, edited: false, groove: true, playing: true }));
  systems.observeWorkingSongs(); // drift: tracking held at 0
  expect(systems.workingSongImage(id)!.slot!.index).toBe(0);
  be.setSram(id, packSongs([ALFA, { name: "ALFA", note: 60, groove: true }])); // the cart's own SAVE to a new row
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1);
  be.setRam(id, ramWith({ name: "ALFA", note: 70, groove: true, playing: true })); // edited
  expect((await saveWorkingSong(be, systems, systems.systems()[0])).kind).toBe("saved");
  expect(decodeSlots(be.readSram(id)!)[0]).toEqual(ALFA); // the original, groove and all
});

test("a song restored without its transport keeps the slot its groove drifted from", () => {
  // slotStillFits' second half: a carried or loaded song that work RAM already holds keeps the slot it belongs to when
  // it differs from that slot only by its groove, though a restore does not carry the transport (the drift happened
  // before the reboot). Here RAM holds v1's content, which a plain match tracks to row 0, and the song the host expects
  // is v2's.
  const { be, systems, id } = tfProject();
  const sav = packSongs([{ name: "SONG", note: 60 }, { name: "SONG", note: 60, groove: true }]);
  be.setSram(id, sav);
  be.setRam(id, ramWith({ name: "SONG", note: 60, edited: false }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(0);
  systems.expectSong(id, { ...image("SONG", 60, false), slot: tf.trackSlot!(sav, 1)! }, be.readRam(id)!);
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1);
});

test("an explicit Load of a row the cart already matches tracks that row, not a twin elsewhere", () => {
  // Playing v2 (tracked 1), drift made the song identical to row 0, and the user then Loaded row 0 from the Songs menu:
  // once the load landed nothing told the tracking, which drift kept on row 1. The cart already holds the row's
  // content, so there are no writes to wait for: the Load's own target becomes the tracking at once (expectSong's
  // already-holds branch).
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([{ name: "SONG", note: 60 }, { name: "SONG", note: 60, groove: true }]));
  be.setRam(id, ramWith({ name: "SONG", note: 60, edited: false, groove: true }));
  systems.observeWorkingSongs();
  be.setRam(id, ramWith({ name: "SONG", note: 60, edited: false, playing: true }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1); // drift: still v2
  expect(loadSongLive(be, systems, systems.systems()[0], 0)).toBe(true);
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(0); // the user asked for row 0
});

test("an explicit Load of a row whose twin is tracked tracks the row asked for", () => {
  // Two byte-identical rows: the watcher's match takes the first. A Load of the second, onto a cart already holding
  // its content, tracks the second (there is nothing to wait for, so the target is tracked at once).
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([ALFA, ALFA]));
  be.setRam(id, ramWith({ name: "ALFA", note: 60, edited: false }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(0);
  expect(loadSongLive(be, systems, systems.systems()[0], 1)).toBe(true);
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1);
});

test("an explicit Load whose writes are seen to land beats playback drift that would keep the old row", () => {
  // Playing v2 (tracked 1), the user Loads row 0 while RAM still holds v2: a landing window opens. When the cart's
  // load lands, RAM is v1's content while playing, which drift alone would read as v2 drifting: the Load's target
  // wins, as the writes were seen to land.
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([{ name: "SONG", note: 60 }, { name: "SONG", note: 60, groove: true }]));
  be.setRam(id, ramWith({ name: "SONG", note: 60, edited: false, groove: true, playing: true }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1);
  expect(loadSongLive(be, systems, systems.systems()[0], 0)).toBe(true);
  be.setRam(id, ramWith({ name: "SONG", note: 60, edited: false, playing: true })); // the load lands
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(0);
});

test("expectSong does not track a slot that no longer holds the song the cart already has", () => {
  // The slotStillFits guard of the already-holds branch: a clean song handed over with a slot whose content differs
  // (and is no playback drift of it) leaves the tracking where the watcher put it.
  const { be, systems, id } = tfProject();
  const sav = packSongs([ALFA, BETA]);
  be.setSram(id, sav);
  be.setRam(id, ramWith({ name: "ALFA", note: 60, edited: false }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(0);
  systems.expectSong(id, { ...image("ALFA", 60, false), slot: tf.trackSlot!(sav, 1)! }, be.readRam(id)!);
  expect(systems.workingSongImage(id)!.slot!.index).toBe(0);
});

// --- the cart's own battery routine (SongCatalog.isBatteryBusy) ----------------------------------------------------

test("a host Save waits out the cart's own battery routine, then saves", async () => {
  // A cart part-way through a battery routine of its own (smsggdj's FILES SAVE frees the old copy before writing the
  // new one) must not have the battery rebuilt under it: Save waits until the routine is done. trackfix's busy byte
  // stands for the routine, and the cart clears it 100 ms on.
  const { be, systems, id } = tfProject();
  be.setSram(id, withBusy(packSongs([ALFA]), true));
  be.setRam(id, ramWith({ name: "LIVE", note: 70 }));
  const busyAtWrite: boolean[] = [];
  const real = be.writeSram.bind(be);
  be.writeSram = (i, off, bytes, expect) => {
    busyAtWrite.push(isBusy(be.readSram(i)!));
    return real(i, off, bytes, expect);
  };
  const timers = globalThis as unknown as { setTimeout: (f: () => void, ms: number) => void };
  timers.setTimeout(() => be.setSram(id, withBusy(be.readSram(id)!, false)), 100);
  const saved = await saveWorkingSong(be, systems, systems.systems()[0]);
  expect(saved).toEqual({ kind: "saved", index: 1, replaced: false });
  expect(busyAtWrite.length > 0).toBe(true);
  expect(busyAtWrite.every((busy) => !busy)).toBe(true); // nothing was written while the cart was busy
  expect(names(be.readSram(id)!)).toEqual(["ALFA", "LIVE"]);
});
