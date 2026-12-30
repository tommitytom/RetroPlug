// A carry holds the ROM of the cart it was parked for, which is what decides where the song goes: settling reads no
// file, so what happens to the file between a reset and the cart coming up does not reach the song.
import "../_trackfix";
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { SystemsStore } from "../../src/systemsStore";
import { buildAppRegistry } from "../../src/appHost";
import { trackfixIntegration, trackfixRam, trackfixRom } from "../_trackfix";
import { warned } from "../_warnings";

const NOTE = 15; // the fixture's RAM: the working song's note
const ROM = "/roms/trackfix.rpfix";
const OTHER = "/roms/other.rpfix";

/** A store running a trackfix cart with a song (note 71) in work RAM. */
function cart() {
  const be = new MockBackend("/cfg");
  const systems = new SystemsStore(be, () => {}, buildAppRegistry());
  be.seed(ROM, trackfixRom("TRAKFIX1"));
  be.seed(OTHER, trackfixRom("TRAKFIX2"));
  const id = systems.addSystem(ROM)!;
  be.setRam(id, trackfixRam({ booted: true, edited: true, name: "CARR", note: 71 }));
  return { be, systems, id };
}

/** Bring the cart `id` up blank and run one frame: what the tracker was handed as the ROM to restore by. */
function firstFrame({ be, systems }: ReturnType<typeof cart>, id: number): Uint8Array[] {
  const restore = trackfixIntegration.restoreWorkingSong!;
  const roms: Uint8Array[] = [];
  trackfixIntegration.restoreWorkingSong = (rom, song, ram) => (roms.push(rom), restore(rom, song, ram));
  try {
    be.setRam(id, trackfixRam({ booted: true }));
    systems.settleCarries();
  } finally {
    trackfixIntegration.restoreWorkingSong = restore;
  }
  expect(systems.hasCarries()).toBe(false);
  expect(be.readRam(id)![NOTE]).toBe(71);
  return roms;
}

test("a ROM deleted between a reset and the cart coming up does not reach the carried song", () => {
  const c = cart();
  const next = c.systems.reset(c.id)!;
  c.be.unseed(ROM);
  expect(firstFrame(c, next)).toEqual([trackfixRom("TRAKFIX1")]);
});

test("the carried song is restored by the ROM the cart booted, not by what its file has become", () => {
  const c = cart();
  const next = c.systems.reset(c.id)!;
  c.be.seed(ROM, new Uint8Array(64));
  expect(firstFrame(c, next)).toEqual([trackfixRom("TRAKFIX1")]);
});

test("after a ROM swap the carried song is restored by the new ROM", () => {
  const c = cart();
  const next = c.systems.swapRom(c.id, OTHER)!;
  c.be.unseed(OTHER);
  expect(firstFrame(c, next)).toEqual([trackfixRom("TRAKFIX2")]);
});

test("what is composed in the cart after the carry has landed is not written over", () => {
  const c = cart();
  const next = c.systems.reset(c.id)!;
  firstFrame(c, next);
  c.be.setRam(next, trackfixRam({ booted: true, edited: true, name: "MINE", note: 72 }));
  c.systems.settleCarries();
  expect(c.be.readRam(next)![NOTE]).toBe(72);
});

test("a ROM that cannot be read as the song is parked drops it there, saying so, with nothing left waiting", () => {
  const c = cart();
  const readFile = c.be.readFile.bind(c.be);
  const putResource = c.be.putResource.bind(c.be);
  let booting = false;
  c.be.putResource = (spec) => {
    booting = true;
    try {
      return putResource(spec);
    } finally {
      booting = false;
    }
  };
  c.be.readFile = (path) => (path === ROM && !booting ? null : readFile(path));
  const { result: next, warnings } = warned(() => c.systems.reset(c.id)!);
  expect(warnings).toEqual([`[systems] working song for system ${next} dropped: its ROM cannot be read`]);
  expect(c.systems.hasCarries()).toBe(false);
});
