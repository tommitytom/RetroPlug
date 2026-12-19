// trackfix song-length auto-detect: `runRenderJob` must render to the song's stop, not a fixed window - the parity of
// LSDj's NR52 detection and risa's sequencer flag, on the fixture tracker cart. trackfix signals the stop through its
// play gate (RAM byte 1, the one the cart's play toggle sets and the song's end clears), which its render hooks' probe
// reads per chunk through the readRam snapshot seam.
//
// We prove it deterministically with a mock backend + audio that model the timeline: silent until the play toggle
// (button 0), then a tone for SONG_MS, then the gate clears (RAM 1 -> 0). The render must trim at the stop - a length
// well under the cap, hff true, and a WAV exactly as long as the reported frame count. A real-core version of the
// toggle is test-native/trackfix-boot.test.ts. risa's own (the sequencer flag, its SELECT+START gesture) is
// held in risa's pack (test/cli/render-hooks.test.ts). Mirrors start-truncation.test.ts.
// It runs the library in-process, on an exact-blocks engine; the bytes users get are the render baseline's.
import "../_trackfix";
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { buildAppRegistry } from "../../src/appHost";
import {
  runRenderJob,
  decodeWav,
  type RenderAudioDriver,
  type RenderContext,
  type RenderOpts,
} from "../../src/render";
import { PLAY_HOLD_MS } from "@retroplug/tracker/trackerRender";
import { packSongs, trackfixRom } from "../_trackfix";

const SR = 44100;
const PLAY_BUTTON = 0; // the fixture console's play toggle: a press starts the working song's note
const SONG_MS = 1800; // the "song" plays this long, then the cart clears its play gate
const SONG_FRAMES = Math.round((SONG_MS * SR) / 1000);
const CAP_MS = 5000; // maxDurationMs - the no-HFF fallback; a working detect must land well under it
const TONE = 0.2; // constant level while playing (RMS == TONE), silence otherwise

const ROM = "/roms/song.rpfix";
const OUT = "/out/song.wav";

// The shared playback clock both the mock audio (tone/silence) and the mock RAM (the gate) read, so the
// audio the render captures and the "still playing" flag it polls move together - as they do on a real core.
const sim = { playing: false, playFrames: 0 };

/** A mock AudioDriver: silence until the play toggle, then a tone until the song reaches
 *  SONG_FRAMES, after which the gate clears and it falls silent. `playFrames` counts tone frames from
 *  the toggle, so the render's captured audio and reported length align with SONG_FRAMES. Typed as a render's own
 *  driver, so a call this stub lacks fails here at compile time; a mix render makes none of the four below. */
class SpyAudio implements RenderAudioDriver {
  renderAudio(ms: number): Float32Array {
    const frames = Math.round((ms * SR) / 1000);
    const out = new Float32Array(frames * 2); // interleaved stereo
    for (let f = 0; f < frames; f++) {
      if (sim.playing && sim.playFrames >= SONG_FRAMES) sim.playing = false; // the song ended: the gate clears
      const v = sim.playing ? TONE : 0;
      if (sim.playing) sim.playFrames++;
      out[f * 2] = v;
      out[f * 2 + 1] = v;
    }
    return out;
  }

  pressButton(_id: number, button: number, down: boolean): boolean {
    if (button === PLAY_BUTTON && down && !sim.playing) sim.playing = true; // the toggle starts the song
    return true;
  }

  sampleRate(): number {
    return SR;
  }

  renderAudioPerChannel(_id: number, _ms: number): Float32Array[] {
    return []; // never asked: the render splits nothing
  }

  setSampleRate(_sampleRate: number): boolean {
    return true;
  }

  setBpm(_bpm: number): boolean {
    return true;
  }

  setTransport(_running: boolean): boolean {
    return true;
  }
}

/** MockBackend + a live play gate: readRam returns the fixture's 16 bytes with RAM 1 tracking `sim.playing`,
 *  exactly the byte the cart's probe reads. */
class MockCart extends MockBackend {
  override readRam(_id: number): Uint8Array {
    const ram = new Uint8Array(16);
    ram[1] = sim.playing ? 1 : 0;
    return ram;
  }
}

/** The mock backend + the typed driver. buildSystem only needs `addSystem`, `adopt`, `view` and `loadState` from the
 *  project store, so only that part is cast. */
function mockCtx(): { ctx: RenderContext; backend: MockCart } {
  const backend = new MockCart("/config");
  backend.seed(ROM, trackfixRom("TRAKFIX1"));
  backend.seed("/roms/song.sav", packSongs([{ name: "PING", note: 69 }]));
  const project = {
    graph: { setPerfDefaults: () => true },
    systems: { addSystem: () => 1, view: () => [{ id: 1 }], adopt: () => {}, loadState: () => 1 },
  } as unknown as RenderContext["project"];
  const ctx: RenderContext = { backend, audio: new SpyAudio(), project, registry: buildAppRegistry() };
  return { ctx, backend };
}

const opts = (over: Partial<RenderOpts>): RenderOpts => ({
  rom: ROM,
  out: OUT,
  maxDurationMs: CAP_MS,
  split: "mix",
  transport: false,
  start: true, // auto-start - the play toggle; with no durationMs this arms auto-detect
  listSongs: false,
  ...over,
});

const rms = (a: Float32Array): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * a[i];
  return a.length ? Math.sqrt(s / a.length) : 0;
};

test("trackfix render auto-detects the stop (the play gate) and trims to the song length", () => {
  sim.playing = false;
  sim.playFrames = 0;
  const { ctx, backend } = mockCtx();

  const res = runRenderJob(ctx, opts({}), { log: () => {}, warn: () => {} });

  console.log(
    `[trackfix-autodetect] hff=${res.hff} lengthMs=${res.lengthMs} frames=${res.frames} ` +
      `(song ${SONG_MS}ms, cap ${CAP_MS}ms)`,
  );

  // The stop was detected (not the cap): the gate clearing ended the render at the song's end.
  expect(res.hff).toBe(true);
  expect(res.lengthMs !== undefined).toBe(true);
  expect(res.lengthMs! < CAP_MS - 500).toBe(true); // nowhere near the 5 s fallback
  expect(Math.abs(res.lengthMs! - SONG_MS) <= 150).toBe(true); // ≈ the true song length

  // The WAV is the mix's two channels, exactly the reported song length - the silent tail (held off-chunks) trimmed.
  const wav = decodeWav(backend.readFile(OUT)!);
  expect(wav.channels).toBe(2);
  expect(wav.pcm.length).toBe(res.frames! * wav.channels);
  expect(rms(wav.pcm) > 0.05).toBe(true); // the captured audio is the song, not silence
});

test("the render reports the audio duration rendered so far, not a fraction of the cap", () => {
  sim.playing = false;
  sim.playFrames = 0;
  const { ctx } = mockCtx();

  // What the tile badge counts. The cap is CAP_MS but the song stops at SONG_MS, so a fraction-of-cap
  // "progress" could only ever crawl to ~36% before the render finished - hence a duration instead.
  const reported: number[] = [];
  const res = runRenderJob(ctx, opts({}), { log: () => {}, warn: () => {}, onRendered: (ms) => reported.push(ms) });

  const stream = reported.slice(0, -1); // the per-chunk reports; the last one settles (below)
  expect(stream.length > 0).toBe(true);
  for (let i = 1; i < stream.length; i++) expect(stream[i] >= stream[i - 1]).toBe(true); // never goes backwards
  // Real audio time: the first report is the captured play gesture plus one 100 ms render chunk.
  expect(Math.round(stream[0])).toBe(PLAY_HOLD_MS + 100);
  // The stream runs a little past the song (the held off-chunks that prove the stop are rendered audio
  // too), then the final report settles on the length actually written to the WAV.
  expect(stream[stream.length - 1] >= res.lengthMs!).toBe(true);
  expect(stream[stream.length - 1] - res.lengthMs! <= 200).toBe(true);
  expect(reported[reported.length - 1]).toBe(res.lengthMs);
  expect(Math.abs(res.lengthMs! - SONG_MS) <= 150).toBe(true);
});

test("a trackfix song that never ends falls back to the maxDuration cap (hff false)", () => {
  sim.playing = false;
  sim.playFrames = 0;
  const { ctx, backend } = mockCtx();

  // A looping song: it never reaches SONG_FRAMES within the cap, so the gate never clears.
  const noStopOpts = opts({ maxDurationMs: 800 }); // cap well under SONG_MS(1800) → the stop can't fire
  const res = runRenderJob(ctx, noStopOpts, { log: () => {}, warn: () => {} });

  console.log(`[trackfix-autodetect] no-HFF: hff=${res.hff} lengthMs=${res.lengthMs} frames=${res.frames}`);
  expect(res.hff).toBe(false); // hit the cap, not a detected stop
  expect(res.lengthMs !== undefined).toBe(true); // still the auto-detect path (reports a length)
  const wav = decodeWav(backend.readFile(OUT)!);
  expect(rms(wav.pcm) > 0.05).toBe(true); // everything kept (no trim) → the tone fills the cap
});
