// What a render's graph document carries (docs/modular-graph-phase-c2-design.md section 5): runRenderJob builds its
// system through the stores, so the instance's own configuration rides the system node the store publishes, not just
// the store's state. This was the UI's System > Render path, which dropped the gain it was handed.
//
// A mock backend and a silent driver: the audio is nothing here, only the document the store published.
// It runs the library in-process, on an exact-blocks engine; the bytes users get are the render baseline's.
import { test, expect } from "@retroplug/testing";
import "../_trackfix";
import { MockBackend } from "../../testing/mockBackend";
import { ProjectStore } from "../../src/projectStore";
import { RecentStore } from "../../src/recentStore";
import { buildAppRegistry } from "../../src/appHost";
import { runRenderJob, type RenderContext, type RenderOpts } from "../../src/render";
import { gbRom, toneRom } from "../systems/fixtures";

/** The driver calls a fixed render makes, answering silence. Typed to the context's own driver type, so a render that
 *  starts calling another method fails to compile here rather than at runtime. */
const silence = (ms: number): Float32Array => new Float32Array(Math.round((ms * 44100) / 1000) * 2);
const silentAudio = (): RenderContext["audio"] => ({
  renderAudio: silence,
  renderAudioPerChannel: (_id: number, ms: number) => [silence(ms)],
  sampleRate: () => 44100,
  setSampleRate: () => true,
  setBpm: () => true,
  setTransport: () => true,
  pressButton: () => true,
});

const opts = (over: Partial<RenderOpts> = {}): RenderOpts => ({
  rom: "/roms/song.gb",
  out: "/out/song.wav",
  durationMs: 50,
  maxDurationMs: 5000,
  split: "mix",
  transport: false,
  start: true,
  listSongs: false,
  ...over,
});

test("a render's document carries the instance's gain as its system node's gain param", () => {
  const be = new MockBackend("/config");
  be.seed("/roms/song.gb", gbRom());
  const registry = buildAppRegistry();
  const project = new ProjectStore(be, new RecentStore(be), registry);
  runRenderJob({ backend: be, audio: silentAudio(), project, registry }, opts({ gainDb: -6 }), {
    log: () => {},
    warn: () => {},
  });
  const [id] = project.systems.systems().map((e) => e.id);
  expect(be.graphNode(`sys-${id}`)?.params).toEqual({ gain: -6 });
});

// An offline render is the reference whatever host runs it (docs/handheld-perf-design.md section 3): a speed knob the
// instance leaves at auto resolves exact even where the host's performance defaults are on, as retroplug-sdl
// --perf-defaults leaves the control plane's graph, and one it set explicitly is carried as set.
test("a render resolves an auto speed knob exact under the host's performance defaults, and keeps an explicit one", () => {
  for (const [stored, expected] of [
    ["auto", "exact"],
    ["fast", "fast"],
  ] as const) {
    const be = new MockBackend("/config");
    be.seed("/roms/tone.rpfix", toneRom());
    const registry = buildAppRegistry();
    const project = new ProjectStore(be, new RecentStore(be), registry);
    project.graph.setPerfDefaults(true);
    const roles = [{ kind: "consolefix", config: { pace: stored } }];
    runRenderJob(
      { backend: be, audio: silentAudio(), project, registry },
      opts({ rom: "/roms/tone.rpfix", out: "/out/tone.wav", roles }),
      { log: () => {}, warn: () => {} },
    );
    const [id] = project.systems.systems().map((e) => e.id);
    expect(be.graphNode(`sys-${id}`)?.settings?.pace, stored).toBe(expected);
    expect(project.graph.perfDefaults).toBe(false);
  }
});
