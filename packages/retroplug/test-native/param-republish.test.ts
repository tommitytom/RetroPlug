// C2's params in the document: a document carries a param's value only when it differs from the one the node was last
// given (docs/modular-graph-phase-c2-design.md section 5), and a live setParam is one of the ways a node is given one.
// So a document repeating the value it carried before still lands when a live edit moved the core away from it. Both
// routes TS has are here: the store's mixed edit (a setting field and the level in one setRoleConfig, so it publishes
// rather than setting the param live) and a DirectGraph's setCoreConfig repeating its value.
//
// The console is the fixture console (consolefix, packages/native/test/packs/console-fixture): its `level` is a param
// (0 to 200 percent, a publishing one the role config carries) and its `transpose` a live setting. The value is
// watched where only the core can show it: the level scales the tone's amplitude, so 50% against 100% reads 6.02 dB
// down in the RMS of the audio, and 200% against a live 100% reads 6.02 dB up.
import { test, expect } from "@retroplug/testing";
import { bootSession } from "../src/bootSession";
import { createAudioDriver } from "../src/audioDriver";
import { DirectGraph } from "../src/graph/directGraph";

declare const __CONSOLEFIX_ROMS__: string;
const TONE = __CONSOLEFIX_ROMS__ + "/tone.rpfix";

const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-12));

function rms(a: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * a[i];
  return Math.sqrt(s / a.length);
}

test("the store's mixed edit lands the document's level, though a live edit moved the core away", () => {
  const s = bootSession();
  const id = s.project.systems.addSystem(TONE);
  if (id == null) throw new Error("the fixture console did not build");
  s.audio.renderAudio(100); // the first blocks
  // A fresh note, its sustain's level.
  const level = () => {
    s.audio.stageMidiIn([0x90, 69, 100]);
    return db(rms(s.audio.renderAudio(600)));
  };

  const full = level(); // the role's default level, 100
  // Only a param moves, so the store sets it live (setParam) with no publish.
  expect(s.project.systems.setRoleConfig(id, "consolefix", { level: 50 })).toBeTruthy();
  s.audio.renderAudio(150);
  const half = level();
  // A setting moves too, so this edit publishes, and the document carries the level it now holds, the value the last
  // document carried (the transpose moves the pitch, not the amplitude the RMS reads).
  expect(s.project.systems.setRoleConfig(id, "consolefix", { transpose: 12, level: 100 })).toBeTruthy();
  s.audio.renderAudio(150);
  const back = level();
  console.log(
    `[param-republish] store: 100% ${full.toFixed(2)} dBFS, live 50% ${half.toFixed(2)}, document 100% ${back.toFixed(2)}`,
  );

  expect(full, "the tone sounds at unity").toBeGreaterThan(-60);
  expect(half, "the live 50% is ~6 dB down").toBeCloseTo(full - 6, 0.5);
  expect(back - half, "the document's 100% landed over the live 50%").toBeGreaterThan(3);
  expect(Math.abs(back - full), "and it is the default 100% again").toBeLessThan(1.5);
  s.project.systems.removeSystem(id);
});

test("DirectGraph's setCoreConfig lands a param a live edit moved the core away from", () => {
  const s = bootSession();
  // Structure for this file's directly built system, its graph rendering through its own audio driver.
  const graph = new DirectGraph(s.backend);
  const audio = createAudioDriver(graph.graph);
  const spec = {
    romPath: TONE,
    platform: "fixture" as const,
    core: "consolefix" as const,
    embeddedRom: "",
    savPath: null,
    statePath: null,
  };
  expect(graph.add(spec, 77)).toBeTruthy();
  // A DirectGraph places no roles of its own: the fixture needs its MIDI passthrough role to hear host MIDI at all.
  expect(graph.setPipeline(77, [{ kind: "consolefix-midi", config: {} }])).toBeTruthy();
  expect(graph.setMidiRouting("sendToAll")).toBeTruthy(); // and it routes no MIDI until told to
  audio.renderAudio(100); // the node's first block giving the param its default 100
  const level = () => {
    audio.stageMidiIn([0x90, 69, 100]);
    return db(rms(audio.renderAudio(600)));
  };

  expect(graph.setCoreConfig(77, { level: 200 })).toBeTruthy();
  audio.renderAudio(150);
  const full = level();
  // A live edit moves the core away, keeping the value in DirectGraph's model.
  expect(graph.setParam(77, "level", 100)).toBeTruthy();
  audio.renderAudio(150);
  const low = level();
  // The same value the last document carried, published again: the node no longer has it, so it is sent.
  expect(graph.setCoreConfig(77, { level: 200 })).toBeTruthy();
  audio.renderAudio(150);
  const back = level();
  console.log(
    `[param-republish] DirectGraph: 200% ${full.toFixed(2)} dBFS, live 100% ${low.toFixed(2)}, document 200% ${back.toFixed(2)}`,
  );

  expect(full, "the tone sounds").toBeGreaterThan(-60);
  expect(full - low, "the live 100% is ~6 dB down").toBeGreaterThan(3);
  expect(back - low, "the document's 200% landed over the live 100%").toBeGreaterThan(3);
  expect(Math.abs(back - full), "and it is 200% again").toBeLessThan(1.5);
  graph.remove(77);
});
