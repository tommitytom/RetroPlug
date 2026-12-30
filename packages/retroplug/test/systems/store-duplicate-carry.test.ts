// A duplicate boots from its source's published savestate, which is republished far less often than work RAM, and
// while a work-RAM song is still being put back into the source does not hold it at all. So the duplicate is handed a
// copy of the source's working song of its own.
import "../_trackfix";
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { SystemsStore } from "../../src/systemsStore";
import { buildAppRegistry } from "../../src/appHost";
import { saveWorkingSong } from "../../src/tracker/liveSav";
import { packSongs, trackfixIntegration, trackfixRam, trackfixRom } from "../_trackfix";

const NOTE = 15; // the fixture's RAM: the working song's note
const SAV = packSongs([{ name: "CARR", note: 71 }]);
const blank = (): Uint8Array => trackfixRam({ booted: true });

/** A trackfix cart inside a reset's boot window, its song (note 71, tracked to the first slot) parked. */
function carrying() {
  const be = new MockBackend("/cfg");
  const systems = new SystemsStore(be, () => {}, buildAppRegistry());
  be.seed("/roms/trackfix.rpfix", trackfixRom("TRAKFIX1"));
  const first = systems.addSystem("/roms/trackfix.rpfix")!;
  be.setSram(first, SAV);
  be.setRam(first, trackfixRam({ booted: true, edited: true, name: "CARR", note: 71 }));
  systems.noteSongSlot(first, 0);
  const source = systems.reset(first)!;
  be.setSram(source, SAV);
  be.setRam(source, trackfixRam({ booted: false }));
  expect(systems.pendingCarry(source)?.slot?.index).toBe(0);
  return { be, systems, source };
}

/** Both carts up and blank, the carries settled: what each cart's work RAM holds, and the duplicate's tracked slot. */
function bothLand({ be, systems, source }: ReturnType<typeof carrying>, clone: number): void {
  be.setSram(clone, SAV);
  be.setRam(clone, blank());
  systems.settleCarries();
  expect(systems.hasCarries()).toBe(false);
  expect([be.readRam(source)![NOTE], be.readRam(clone)![NOTE]]).toEqual([71, 71]);
  expect(systems.systems().find((e) => e.id === clone)!.workingSlot).toBe(undefined);
}

test("a duplicate of a cart whose song is still parked gets the song too", () => {
  const c = carrying();
  const clone = c.systems.duplicateSystem(c.source)!;
  c.be.setRam(c.source, blank());
  expect(c.systems.pendingCarry(clone)?.block).toEqual(Uint8Array.of(71));
  bothLand(c, clone);
});

test("a duplicate of a cart whose song is written and not yet showing gets the song too", () => {
  const c = carrying();
  c.be.setRam(c.source, blank());
  c.systems.settleCarries();
  c.be.setRam(c.source, blank()); // the queued writes have not reached the cart
  expect(c.systems.isRestoringSong(c.source)).toBe(true);
  const clone = c.systems.duplicateSystem(c.source)!;
  expect(c.systems.pendingCarry(clone)?.block).toEqual(Uint8Array.of(71));
  c.be.setRam(c.source, trackfixRam({ booted: true, edited: true, name: "CARR", note: 71 }));
  bothLand(c, clone);
});

test("a duplicate's song is restored by the ROM the duplicate booted, its source's by the source's", () => {
  const c = carrying();
  c.be.seed("/roms/trackfix.rpfix", trackfixRom("TRAKFIX2")); // rewritten since the source booted it
  const clone = c.systems.duplicateSystem(c.source)!;
  c.be.seed("/roms/trackfix.rpfix", new Uint8Array(64));
  const restore = trackfixIntegration.restoreWorkingSong!;
  const roms: Uint8Array[] = [];
  trackfixIntegration.restoreWorkingSong = (rom, song, ram) => (roms.push(rom), restore(rom, song, ram));
  try {
    c.be.setRam(c.source, blank());
    bothLand(c, clone);
  } finally {
    trackfixIntegration.restoreWorkingSong = restore;
  }
  expect(roms).toEqual([trackfixRom("TRAKFIX1"), trackfixRom("TRAKFIX2")]);
});

/** A trackfix cart that is up, its song (note 71) composed since the savestate was last published: the duplicate's
 *  state holds the blank it booted into. The song was loaded from the first slot and edited. */
function composing() {
  const be = new MockBackend("/cfg");
  const systems = new SystemsStore(be, () => {}, buildAppRegistry());
  be.seed("/roms/trackfix.rpfix", trackfixRom("TRAKFIX1"));
  const source = systems.addSystem("/roms/trackfix.rpfix")!;
  be.setSram(source, SAV);
  be.setRam(source, trackfixRam({ booted: true, edited: true, name: "CARR", note: 72 }));
  systems.noteSongSlot(source, 0);
  systems.observeWorkingSongs();
  return { be, systems, source };
}

const entry = (systems: SystemsStore, id: number) => systems.systems().find((e) => e.id === id)!;

test("a duplicate gets a song composed since the savestate it boots from was published", () => {
  const c = composing();
  const clone = c.systems.duplicateSystem(c.source)!;
  c.be.setSram(clone, SAV);
  c.be.setRam(clone, blank());
  c.systems.settleCarries();
  expect(c.be.readRam(clone)![NOTE]).toBe(72);
});

test("a Save on a duplicate appends to the duplicate's own battery, never over the original's song", async () => {
  const c = composing();
  const clone = c.systems.duplicateSystem(c.source)!;
  c.be.setSram(clone, SAV);
  c.be.setRam(clone, blank());
  c.systems.settleCarries();
  c.systems.observeWorkingSongs();
  expect(entry(c.systems, c.source).workingSlot?.index).toBe(0);
  expect(entry(c.systems, clone).workingSlot).toBe(undefined);
  expect(entry(c.systems, clone).savSuffix === entry(c.systems, c.source).savSuffix).toBe(false);
  expect(await saveWorkingSong(c.be, c.systems, entry(c.systems, clone))).toEqual({
    kind: "saved",
    index: 1,
    replaced: false,
  });
  expect(c.be.readSram(c.source)).toEqual(SAV);
});

/** A trackfix cart whose song (note 72) was composed and saved since the savestate was last published: its work RAM
 *  reads clean and its battery holds the song, neither of which the state does. */
function justSaved() {
  const c = composing();
  c.be.setSram(c.source, packSongs([{ name: "CARR", note: 71 }, { name: "CARR", note: 72 }]));
  c.be.setRam(c.source, trackfixRam({ booted: true, name: "CARR", note: 72 }));
  return c;
}

/** The duplicate comes up with `sav` for a battery: its working song. */
function cloneUp(c: ReturnType<typeof composing>, sav: (source: Uint8Array) => Uint8Array) {
  const clone = c.systems.duplicateSystem(c.source)!;
  c.be.setSram(clone, sav(c.be.readSram(c.source)!));
  c.be.setRam(clone, blank());
  c.systems.settleCarries();
  return c.systems.workingSongImage(clone)!;
}

test("a song saved just before a duplicate is unsaved in the duplicate whose battery lacks it", () => {
  expect(cloneUp(justSaved(), () => SAV).edited).toBe(true);
});

test("a song the duplicate's battery holds too comes up saved", () => {
  expect(cloneUp(justSaved(), (source) => source).edited).toBe(false);
});
