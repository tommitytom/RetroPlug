// A live load while the audio thread runs (docs/downloadable-packs-m5d-design.md section 3), on retroplug-host-packs
// with no pack on the path: a Game Boy plays on the driver's thread while the fixture console (consolefix, RetroPlug's
// own test console) and a TS-only role pack (tsfix-render) load live and the re-resolve publishes the fixture system in
// its placeholder's slot. tools/run-sanitizer.sh runs it under TSAN and ASAN, with instrumented packs
// (RETROPLUG_PACKS_BUILD), where it is the whole host's proof that a pack's native and TS halves arriving mid-play race
// nothing. The audio is checked after the driver stops, on the pull path: a note reaches the fixture system that was a
// placeholder when the audio started.
import { test, expect } from "@retroplug/testing";
import { bootSession } from "../../src/bootSession";
import { loadPackNow } from "../../src/packs/loadPackNow";

declare const __CONFIG_DIR__: string;
declare const __CONSOLEFIX_PACK__: string;
declare const __CONSOLEFIX_ROMS__: string;
declare const __PACKS_BUILD_DIR__: string;

const versionOf = (dir: string): string => dir.slice(dir.lastIndexOf("/") + 1);
const rms = (a: Float32Array): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * a[i];
  return a.length ? Math.sqrt(s / a.length) : 0;
};

test("the fixture console and a role pack load live during playback, and its placeholder comes up", async () => {
  const s = bootSession();
  const be = s.backend;
  const CF = { id: "consolefix", name: "Console fixture", version: "1.0.0" };
  const RENDER = { id: "tsfix-render", name: "TS fixture pack (render)", version: "1.0.0" };
  const fixture = {
    platform: "fixture",
    core: "consolefix",
    romPath: `${__CONSOLEFIX_ROMS__}/tone.rpfix`,
    roles: [
      { kind: "consolefix", config: {} },
      { kind: "consolefix-midi", config: {} },
      { kind: "tsfix-render", config: {} },
    ],
    provenance: { platform: CF, roles: { consolefix: CF, "consolefix-midi": CF, "tsfix-render": RENDER } },
  };
  const gb = { platform: "gb", core: "sameboy", embeddedRom: "mgb", roles: [{ kind: "sameboy", config: {} }] };
  const path = `${__CONFIG_DIR__}/live-load-audio.rplg`;
  const doc = { schemaVersion: "4", settings: {}, systems: [gb, fixture] };
  expect(be.writeFile(path, new TextEncoder().encode(JSON.stringify(doc)))).toBe(true);
  expect(s.project.load(path).kind).toBe("loaded");
  expect(s.project.systems.slotView().map((v) => v.placeholder !== undefined)).toEqual([false, true]);
  s.audio.renderAudio(300);

  // The driver plays on its own thread from here; the loads, the TS halves and the re-resolve's publish cross into it.
  expect(s.audio.startAudio()).toBe(true);
  const before = s.audio.audioCaptured().frames;
  expect(await loadPackNow(__CONSOLEFIX_PACK__)).toEqual({ loaded: "consolefix" });
  expect(await loadPackNow(`${__PACKS_BUILD_DIR__}/tsfix-render/1.0.0`)).toEqual({ loaded: "tsfix-render" });
  const mid = s.audio.audioCaptured().frames;
  expect(mid > before).toBe(true); // the thread played through both loads
  s.audio.sleepMs(300);
  const after = s.audio.audioCaptured().frames;
  expect(after > mid).toBe(true); // and kept playing once they landed
  expect(s.audio.systemCount()).toBe(2); // the fixture system is shown on the driver thread mid-play
  expect(s.audio.stopAudio()).toBe(true);

  const now = s.project.systems.slotView();
  expect(now[1].placeholder).toBe(undefined);
  expect(now[1].missingRoles).toBe(undefined);
  s.audio.renderAudio(100);
  s.audio.stageMidiIn([0x90, 60, 100]); // NoteOn: sendToAll reaches the fixture system through its MIDI role
  const [, fixtureOut] = s.audio.renderAudioPerSystem(500);
  console.log(`[live-load-audio] fixture rms=${rms(fixtureOut).toFixed(5)}`);
  expect(rms(fixtureOut) > 0.001).toBe(true);
  s.project.newProject();
});
