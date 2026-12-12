// Certifies the risa 2.3.0 internal-RAM layout against the SHIPPED 2.3.0 ROM. The symbol snapshot in
// runtime/symbols.generated.ts comes from a LOCAL `make all` of the risa source, and that build is not
// byte-identical to the developer's released binary (a different cc65 build reshuffles codegen), so the
// label file alone does not prove the addresses fit the ROM users actually run. This does: it boots the
// released ROM and asserts the decode is coherent across the stopped -> playing transition, with
// positions advancing. Wrong addresses decode as garbage and fail here.
//
// 2.3.0 shares nothing with 2.2.1 - cc65 moved every variable the reader tracks - so it needs its own
// snapshot rather than a VERSION_ALIASES entry (contrast layout-220, which proves an alias).
// Skips, counted, when the resources tree (`-- --resources <dir>`) holds no 2.3.0 ROM or demo battery.
// Moved from packages/retroplug/test-native/risa-230-layout.test.ts (part 6d-1).
import { test, expect, bootSession } from "retroplug-cli";
import { app, releasedRom, resource, stage } from "./rig.js";

const s = bootSession();
const { resolveRisaLayout, decodeRisaState, identifyRisaVersion } = await app();

const BTN_SELECT = 6;
const BTN_START = 7;

test("risa 2.3.0 has its own layout - the released ROM decodes coherently", () => {
  const rom = releasedRom(s, "2.3.0");
  const SYNC_BATTERY = resource(s, "roms/risa/let_go.srm");

  // The ROM self-identifies as 2.3.0 and resolves its own snapshot (not an alias to an older one).
  const version = identifyRisaVersion(rom);
  expect(version).toBe("2.3.0");
  const layout = resolveRisaLayout(version);
  expect(layout != null).toBe(true);
  expect(layout!.version).toBe("2.3.0");
  expect(layout!.seqMode !== resolveRisaLayout("2.2.1")!.seqMode).toBe(true);

  const audio = s.audio;
  const loaded = s.project.systems.loadRom(stage(s, "l230.nes", rom), {
    explicitSav: stage(s, "l230.srm", SYNC_BATTERY),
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
  console.log(`[risa-230-layout] play: playing=${play.playing} mode=${play.mode} bpm=${play.bpm} ` +
    `screen=${play.screen} active=[${play.tracks.map((t: any) => (t.active ? 1 : 0))}]`);

  // A coherent decode (not garbage) is what proves the generated addresses fit the released build.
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
