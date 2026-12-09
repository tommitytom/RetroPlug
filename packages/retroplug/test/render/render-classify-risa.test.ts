// A song the cart cannot promote refuses the render before the boot, in the cart's words. This was a case of
// render-classify.test.ts, which now rides LSDj and trackfix; the refusal is risa's own seedSong (it cannot promote a
// legacy-layout catalog), so it stays here with the cart.
import "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { buildAppRegistry } from "../../src/appHost";
import { runRenderJob, type RenderAudioDriver, type RenderContext, type RenderOpts } from "../../src/render";
import { risaRom } from "../systems/cartFixtures";
import { savBytes as risaSav } from "@retroplug/risa/testFixtures";

const SR = 44100;

/** Silence in every shape a render asks for. `streams` is the split's stream count, as the descriptor names it. */
function silentAudio(streams = 1): RenderAudioDriver {
  const frames = (ms: number): Float32Array => new Float32Array(Math.round((ms * SR) / 1000) * 2);
  return {
    renderAudio: (ms) => frames(ms),
    renderAudioPerChannel: (_id, ms) => Array.from({ length: streams }, () => frames(ms)),
    sampleRate: () => SR,
    setSampleRate: () => true,
    setBpm: () => true,
    setTransport: () => true,
    pressButton: () => true,
  };
}

/** A context over `backend` with the mock's project store, which needs only the four calls buildSystem makes. */
function ctxOf(backend: MockBackend, audio: RenderAudioDriver): RenderContext {
  return {
    backend,
    audio,
    registry: buildAppRegistry(),
    project: {
      systems: { addSystem: () => 1, view: () => [{ id: 1 }], adopt: () => {}, loadState: () => 1 },
    } as unknown as RenderContext["project"],
  };
}

const opts = (over: Partial<RenderOpts> & { rom: string }): RenderOpts => ({
  out: "/out/song.wav",
  maxDurationMs: 5000,
  split: "mix",
  transport: false,
  start: true,
  listSongs: false,
  ...over,
});

test("a song the cart cannot promote refuses the render before the boot, in the cart's words", () => {
  // risa's listSongs reads a LEGACY-layout catalog too, and its seedSong cannot promote one: dropping the null would
  // boot the battery's own working song and name the file after another (the silent-wrong-song bug this guards).
  const backend = new MockBackend("/config");
  backend.seed("/roms/cart.nes", risaRom());
  backend.seed("/roms/cart.sav", risaSav("multi_legacy")); // the demo batteries' v1 catalog at 0x6000
  let boots = 0;
  const ctx = ctxOf(backend, silentAudio());
  ctx.project.systems.adopt = () => { boots++; return 1; };
  ctx.project.systems.addSystem = () => { boots++; return 1; };
  expect(() =>
    runRenderJob(ctx, opts({ rom: "/roms/cart.nes", songIndex: 0, durationMs: 50 }), { log: () => {}, warn: () => {} }),
  ).toThrow("render: could not load risa song 0 (needs a current-layout catalog)");
  expect(boots).toBe(0); // refused before anything booted
});
