// drainCoreBytes on a core with no host back-channel (mGB) is empty, not an error, and a dead handle answers
// the same way. The cases that need a NES core (a ROM's $40F0 writes coming out of drainCoreBytes, the emulated
// SD card, CMD_F_FRD_MEM, the FIFO profiles and the whole-SysEx path) run in the Mesen repo
// (packages/mesen/test/cli/nes-core-bytes).
import { test, expect } from "@retroplug/testing";
import { bootSession } from "../cli/session";

test("drainCoreBytes is empty, not an error, on a core with no back-channel", () => {
  const s = bootSession();
  const id = s.project.systems.loadEmbedded("mgb");
  if (id == null) throw new Error("loadEmbedded failed");
  s.audio.renderAudio(50);
  expect(Array.from(s.backend.drainCoreBytes(id))).toEqual([]);
  // A dead handle answers the same way, so a polling caller never has to guard.
  expect(Array.from(s.backend.drainCoreBytes(9999))).toEqual([]);
  s.project.systems.removeSystem(id);
});
