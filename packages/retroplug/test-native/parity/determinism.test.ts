// RETROPLUG_DETERMINISTIC=1 (set by the test runner for every parity file) powers each core on in a fixed state:
// SameBoy's GB_random() returns 0. Without it two boots of the same ROM in one process disagree about work RAM,
// because SameBoy's generator advances between them. The Mesen cores' cases (NES RAM, the SMS VDP's start) are the
// Mesen repo's test/parity/determinism.test.ts.
import { test, expect } from "@retroplug/testing";
import { bootSession } from "../../src/bootSession";

const session = bootSession();

// ms is how long the core runs before RAM is read.
function bootAndReadRam(load: () => number | null, ms = 100): Uint8Array {
  const id = load();
  expect(typeof id, "the system builds").toBe("number");
  session.audio.renderAudio(ms);
  const ram = session.project.systems.readRam(id as number);
  expect(ram != null, "work RAM is published").toBeTruthy();
  session.project.systems.removeSystem(id as number);
  return ram as Uint8Array;
}

// Counted rather than compared whole, so a failure says how far apart the boots are instead of printing
// both RAM images.
function bytesDiffering(a: Uint8Array, b: Uint8Array): number {
  let n = Math.abs(a.length - b.length);
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) n++;
  return n;
}

test("two SameBoy boots power on with identical work RAM", () => {
  const a = bootAndReadRam(() => session.project.systems.loadEmbedded("mgb"));
  const b = bootAndReadRam(() => session.project.systems.loadEmbedded("mgb"));
  expect(a.length).toBeGreaterThan(0);
  expect(bytesDiffering(a, b), "needs RETROPLUG_DETERMINISTIC=1 (the runner sets it for parity/ files)").toBe(0);
});
