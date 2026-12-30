// The live battery write (ControlPlaneBackend.writeSram, EngineRpcService::writeSram) on a REAL core: what
// saveWorkingSong rests on. Bytes written into the battery are what readSram reads the block they land; a write past
// the battery, of nothing, or to no system is refused whole; and a write made conditional on what the battery held
// (`expect`, a compare-and-set) is judged when it is applied. The cart's half (a working song saved into smsggdj's
// battery) is that pack's own test. Both cases run on mGB (SameBoy, MBC1 with 32 KB of cart RAM, shipped in the repo),
// at the far end of its battery, which mGB never touches, so anything that moves those bytes is the publish path and
// not the cart.
import { test, expect } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { createAudioDriver } from "../src/audioDriver";
import { directGraph } from "../src/graph/directGraph";
import { MGB_ROM } from "./_defines";

const TICK_MS = 50;
// Placed directly (docs/modular-graph-phase-b2-design.md section 2.4): no store, no battery file.
const graph = directGraph();
const be = createRealBackend();
const audio = createAudioDriver();

/** mGB placed as system `id`, past its own boot (which initialises its settings at the start of cart RAM). */
function mgb(id: number): void {
  const spec = {
    romPath: MGB_ROM, platform: "gb", core: "sameboy", embeddedRom: "", savPath: null, statePath: null,
  };
  expect(graph.add(spec, id)).toBeTruthy();
  audio.renderAudio(1500);
}

test("writeSram lands in the live battery, readSram sees it that block, a conditional write is judged at apply", () => {
  const id = 9002;
  mgb(id);
  const size = be.readSram(id)!.length;
  expect(size).toBe(32 * 1024);
  const at = 0x7f00;
  const payload = Uint8Array.from([0x53, 0x4d, 0x44, 0x4a, 0x34, 0x99]);
  expect(be.writeSram(id, at, payload)).toBeTruthy();
  audio.renderAudio(TICK_MS);
  // A stale snapshot here is the auto-save mirror flushing the PRE-write battery straight back over the file the write
  // was made for.
  expect(be.readSram(id)!.subarray(at, at + 6)).toEqual(payload);
  expect(be.writeSram(id, size - 2, Uint8Array.of(1, 2, 3))).toBeFalsy(); // overruns by one: refused whole
  expect(be.writeSram(id, 0, new Uint8Array(0))).toBeFalsy();
  expect(be.writeSram(9999, 0, Uint8Array.of(1))).toBeFalsy(); // no such system

  // Conditional: applied only while the battery still holds `expect`. A stale `expect` (the cart wrote the battery
  // after the caller's snapshot) leaves it untouched, and readSram shows what it holds now.
  const fresh = Uint8Array.of(7, 7, 7, 7, 7, 7);
  expect(be.writeSram(id, at, fresh, Uint8Array.of(0, 0, 0, 0, 0, 0))).toBeTruthy(); // accepted, judged at apply
  audio.renderAudio(TICK_MS);
  expect(be.readSram(id)!.subarray(at, at + 6)).toEqual(payload); // refused: the battery held `payload`
  expect(be.writeSram(id, at, fresh, payload)).toBeTruthy();
  audio.renderAudio(TICK_MS);
  expect(be.readSram(id)!.subarray(at, at + 6)).toEqual(fresh); // matched: applied
  expect(be.writeSram(id, at, fresh, Uint8Array.of(1))).toBeFalsy(); // `expect` of the wrong length
  expect(graph.remove(id)).toBeTruthy();
});

test("writeSram on a Game Boy (SameBoy) battery is readable at once, not half a second later", () => {
  // SameBoy publishes its battery sliced out of a savestate the core refreshes every ~0.5 s, so a write must be
  // published on its own: otherwise it stays invisible to readSram that long (forever, with no block running) and
  // the teardown flush can write the pre-write battery back to disk. Nothing writes a GB battery this way yet; this
  // keeps it honest for whoever does.
  const id = 9001;
  mgb(id);
  const at = 0x7ff0;
  const payload = Uint8Array.of(0xc0, 0xff, 0xee);
  expect(be.readSram(id)!.subarray(at, at + 3)).toEqual(Uint8Array.of(0xff, 0xff, 0xff));
  expect(be.writeSram(id, at, payload)).toBeTruthy();
  expect(be.readSram(id)!.subarray(at, at + 3)).toEqual(payload); // inline: no block has run
  audio.renderAudio(TICK_MS);
  expect(be.readSram(id)!.subarray(at, at + 3)).toEqual(payload); // the next coarse publish keeps it
  audio.renderAudio(1000);
  expect(be.readSram(id)!.subarray(at, at + 3)).toEqual(payload);
  expect(graph.remove(id)).toBeTruthy();
});
