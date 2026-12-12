// risa 2.2.0 shares 2.2.1's internal-RAM layout (VERSION_ALIASES in runtime/layout.ts): cc65 didn't move
// the BSS/ZP variables the reader tracks between those builds. This proves the alias against a REAL 2.2.0
// core: resolveRisaLayout("2.2.0") yields the 2.2.1 addresses, and decoding a live 2.2.0 core with them is
// coherent across the stopped->playing transition - seq_mode, tempo, screen, and per-track positions all
// decode and advance. If a future risa build DID move these, this fails and the alias must be revisited.
// (This is what makes song-length auto-detect work for 2.2.0 carts - see render.ts buildPlayingProbe.)
// Skips, counted, when the resources tree (`-- --resources <dir>`) holds no 2.2.0 ROM or demo battery.
// Moved from packages/retroplug/test-native/risa-220-layout.test.ts (part 6d-1).
import { test, expect, bootSession } from "retroplug-cli";
import { app, releasedRom, resource, stage } from "./rig.js";

const s = bootSession();
const { resolveRisaLayout, decodeRisaState } = await app();

const BTN_SELECT = 6;
const BTN_START = 7;

test("risa 2.2.0 aliases the 2.2.1 layout - a live 2.2.0 core decodes coherently", () => {
  const rom = releasedRom(s, "2.2.0");
  const SYNC_BATTERY = resource(s, "roms/risa/let_go.srm");

  // The alias resolves, keeps the ROM's real version label, and borrows 2.2.1's addresses.
  const layout = resolveRisaLayout("2.2.0");
  expect(layout != null).toBe(true);
  expect(layout!.version).toBe("2.2.0");
  expect(layout!.seqMode).toBe(resolveRisaLayout("2.2.1")!.seqMode);

  const audio = s.audio;
  const loaded = s.project.systems.loadRom(stage(s, "l220.nes", rom), {
    explicitSav: stage(s, "l220.srm", SYNC_BATTERY),
  }) as { system: number };
  const id = loaded.system;
  audio.renderAudio(1500);

  // Idle: the reader resolves + reports a stopped sequencer (seq_mode byte reads 0).
  const idle = decodeRisaState(s.backend.readRam(id)!, layout!);
  expect(idle.supported && !idle.playing && idle.mode === "stopped").toBe(true);

  // Play the song (a plain START nudges off the empty phrase context, then SELECT+START starts the song).
  audio.pressButton(id, BTN_START, true); audio.renderAudio(50); audio.pressButton(id, BTN_START, false);
  audio.renderAudio(1000);
  audio.pressButton(id, BTN_SELECT, true); audio.pressButton(id, BTN_START, true); audio.renderAudio(50);
  audio.pressButton(id, BTN_START, false); audio.pressButton(id, BTN_SELECT, false);

  let play = idle;
  for (let i = 0; i < 40 && !play.playing; i++) {
    audio.renderAudio(50);
    play = decodeRisaState(s.backend.readRam(id)!, layout!);
  }
  console.log(`[risa-220-layout] play: playing=${play.playing} mode=${play.mode} bpm=${play.bpm} ` +
    `screen=${play.screen} active=[${play.tracks.map((t: any) => (t.active ? 1 : 0))}]`);

  // A coherent decode (not garbage) is what proves the borrowed addresses fit the 2.2.0 build.
  expect(play.playing && play.mode === "song").toBe(true);
  expect(play.bpm !== null && play.screen !== "unknown").toBe(true);
  expect(play.tracks.some((t: any) => t.active)).toBe(true);

  // Positions advance while it plays -> the position symbols align too, not just seq_mode.
  const startRows = play.tracks.map((t: any) => t.phraseRow);
  let moved = false;
  for (let i = 0; i < 30 && !moved; i++) {
    audio.renderAudio(40);
    const now = decodeRisaState(s.backend.readRam(id)!, layout!);
    if (!now.playing) break;
    moved = now.tracks.some((t: any, k: number) => t.phraseRow !== startRows[k]);
  }
  expect(moved).toBe(true);
  s.project.systems.removeSystem(id);
});
