// A live load while the audio thread runs (docs/downloadable-packs-m5d-design.md section 3), on retroplug-host-packs
// with no pack on the path: a Game Boy plays on the driver's thread while Mesen and BlipToaster load live and the
// re-resolve publishes the NES system in its placeholder's slot. tools/run-sanitizer.sh runs it under TSAN and ASAN,
// with instrumented packs (RETROPLUG_PACKS_BUILD), where it is the whole host's proof that a pack's native and TS
// halves arriving mid-play race nothing. The audio is checked after the driver stops, on the pull path: a ch1 note
// reaches the NES system that was a placeholder when the audio started.
import { test, expect } from "@retroplug/testing";
import { bootSession } from "../../src/bootSession";
import { loadPackNow } from "../../src/packs/loadPackNow";

declare const __CONFIG_DIR__: string;
declare const __REPO_RESOURCES_DIR__: string;
declare const __MESEN_PACK__: string;
declare const __BLIPTOASTER_PACK__: string;

const versionOf = (dir: string): string => dir.slice(dir.lastIndexOf("/") + 1);
const rms = (a: Float32Array): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * a[i];
  return a.length ? Math.sqrt(s / a.length) : 0;
};

test("Mesen and BlipToaster load live while the audio thread plays, and the NES placeholder comes up", async () => {
  const s = bootSession();
  const be = s.backend;
  const MESEN = { id: "mesen", name: "Mesen", version: versionOf(__MESEN_PACK__) };
  const BLIP = { id: "bliptoaster", name: "BlipToaster", version: versionOf(__BLIPTOASTER_PACK__) };
  const nes = {
    platform: "nes",
    core: "mesen",
    romPath: `${__REPO_RESOURCES_DIR__}/roms/bliptoaster.nes`,
    roles: [
      { kind: "mesen", config: {} },
      { kind: "nes-n8-midi", config: {} },
      { kind: "bliptoaster", config: {} },
      { kind: "bliptoaster-assets", config: { overrides: [] } },
    ],
    provenance: { platform: MESEN, roles: { mesen: MESEN, bliptoaster: BLIP, "bliptoaster-assets": BLIP } },
  };
  const gb = { platform: "gb", core: "sameboy", embeddedRom: "mgb", roles: [{ kind: "sameboy", config: {} }] };
  const path = `${__CONFIG_DIR__}/live-load-audio.rplg`;
  const doc = { schemaVersion: "4", settings: {}, systems: [gb, nes] };
  expect(be.writeFile(path, new TextEncoder().encode(JSON.stringify(doc)))).toBe(true);
  expect(s.project.load(path).kind).toBe("loaded");
  expect(s.project.systems.slotView().map((v) => v.placeholder !== undefined)).toEqual([false, true]);
  s.audio.renderAudio(300);

  // The driver plays on its own thread from here; the loads, the TS halves and the re-resolve's publish cross into it.
  expect(s.audio.startAudio()).toBe(true);
  const before = s.audio.audioCaptured().frames;
  expect(await loadPackNow(__MESEN_PACK__)).toEqual({ loaded: "mesen" });
  expect(await loadPackNow(__BLIPTOASTER_PACK__)).toEqual({ loaded: "bliptoaster" });
  const mid = s.audio.audioCaptured().frames;
  expect(mid > before).toBe(true); // the thread played through both loads
  s.audio.sleepMs(300);
  const after = s.audio.audioCaptured().frames;
  expect(after > mid).toBe(true); // and kept playing once they landed
  expect(s.audio.systemCount()).toBe(2); // the NES system is shown on the driver thread mid-play
  expect(s.audio.stopAudio()).toBe(true);

  const now = s.project.systems.slotView();
  expect(now[1].placeholder).toBe(undefined);
  expect(now[1].missingRoles).toBe(undefined);
  s.audio.renderAudio(1000); // the ROM's init settles
  s.audio.stageMidiIn([0x90, 60, 100]); // ch1 NoteOn: sendToAll reaches the NES system's Pulse1
  const [, nesOut] = s.audio.renderAudioPerSystem(1500);
  console.log(`[live-load-audio] nes rms=${rms(nesOut).toFixed(5)}`);
  expect(rms(nesOut) > 0.001).toBe(true);
  s.project.newProject();
});
