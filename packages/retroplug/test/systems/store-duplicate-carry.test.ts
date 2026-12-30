// A duplicate boots from its source's published savestate. While the source's work-RAM song is still being put back
// into it (parked, or written and not yet showing), that state does not hold the song, so the duplicate is handed a
// copy of its own.
import "../_trackfix";
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { SystemsStore } from "../../src/systemsStore";
import { buildAppRegistry } from "../../src/appHost";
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

test("a duplicate's parked song holds the same ROM as its source's, whatever has become of the file", () => {
  const c = carrying();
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
  expect(roms.length).toBe(2);
  expect(roms[0] === roms[1]).toBe(true);
  expect(roms[0]).toEqual(trackfixRom("TRAKFIX1"));
});
