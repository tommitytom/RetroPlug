// stageMidiIn's contract on the shell side: it refuses an empty message or a frame outside the block, and
// Timeline turns a refusal into an error. A MIDI run longer than 4 bytes reaching a REAL NES core intact (the
// two cases that needed a Mesen core) runs in the Mesen repo (packages/mesen/test/cli/cli-midi-length).
import { test, expect } from "@retroplug/testing";
import { bootSession } from "../cli/session";
import { Timeline } from "../cli/timeline";

test("stageMidiIn refuses an empty message or a frame outside the block, and Timeline turns a refusal into an error", () => {
  const s = bootSession();
  expect(s.audio.stageMidiIn([])).toBe(false);
  expect(s.audio.stageMidiIn([0xf0, 0x7d, 0x42, 0x01, 0x00, 1, 2, 3, 4, 5, 6, 7, 8, 0xf7])).toBe(true);
  // Any length, at any frame of the render's first 1024; nothing else, whatever the RPC would truncate it to.
  expect(s.audio.stageMidiIn([0xf8], 1023)).toBe(true);
  for (const frame of [1024, -1, 1.5, NaN, -Infinity, 2 ** 32 + 5])
    expect(s.audio.stageMidiIn([0xf8], frame), `frame ${frame}`).toBe(false);
  expect(() => new Timeline().midi(0, [])).toThrow("non-empty");
});
