// getCoreCounters: the numbers a core keeps of itself under its own dotted names (SystemBase::coreCountersInto),
// which a pack's core reports without a contract change per number. The fixture console counts the blocks it renders;
// a core that counts nothing (mGB) answers an empty record, and a dead id the same, so a polling caller never guards.
// Mesen's NES counters (n8.dmcFetchesDuringDma, n8.cartReadsDuringDma) are held in the Mesen repo
// (test/cli/nes-core-bytes).
import { test, expect } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { createAudioDriver } from "../src/audioDriver";
import { RecentStore } from "../src/recentStore";
import { ProjectStore } from "../src/projectStore";
import { buildAppRegistry } from "../src/appHost";

declare const __CONSOLEFIX_ROMS__: string;

function session() {
  const be = createRealBackend();
  const project = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  project.systems.setBatteryFlush(false);
  return { be, audio: createAudioDriver(project.graph), project };
}

test("a core's counters come back by name, and grow as it runs", () => {
  const s = session();
  const id = s.project.systems.addSystem(__CONSOLEFIX_ROMS__ + "/tone.rpfix");
  if (id == null) throw new Error("the fixture console did not boot");
  s.audio.renderAudio(20);
  const first = s.be.getCoreCounters(id)["consolefix.blocks"];
  expect(first > 0).toBeTruthy();
  s.audio.renderAudio(20);
  expect(s.be.getCoreCounters(id)["consolefix.blocks"] > first).toBeTruthy();
  s.project.systems.removeSystem(id);
});

test("a core that counts nothing, and a dead id, answer an empty record", () => {
  const s = session();
  const id = s.project.systems.loadEmbedded("mgb");
  if (id == null) throw new Error("loadEmbedded failed");
  s.audio.renderAudio(20);
  expect(s.be.getCoreCounters(id)).toEqual({});
  expect(s.be.getCoreCounters(9999)).toEqual({});
  s.project.systems.removeSystem(id);
});
