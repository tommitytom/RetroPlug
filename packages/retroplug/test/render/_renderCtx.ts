// The RenderContext the render tests run against: a mock backend, the app's registry and a project stub, with audio
// that is silence unless a test supplies its own.
import type { MockBackend } from "../../testing/mockBackend";
import { buildAppRegistry } from "../../src/appHost";
import type { RenderContext } from "../../src/render";

const SR = 44100;

/** The driver calls a fixed render makes, answering silence. Typed to the context's own driver type, so a render that
 *  starts calling another method fails to compile here rather than at runtime. */
export function silentAudio(): RenderContext["audio"] {
  const frames = (ms: number): Float32Array => new Float32Array(Math.round((ms * SR) / 1000) * 2);
  return {
    renderAudio: frames,
    renderAudioPerChannel: (_id: number, ms: number) => [frames(ms)],
    sampleRate: () => SR,
    setSampleRate: () => true,
    setBpm: () => true,
    setTransport: () => true,
    pressButton: () => true,
  };
}

/** A RenderContext over `backend`: the app's registry, and a project stub that accepts every edit. */
export function renderCtx(backend: MockBackend, audio: RenderContext["audio"] = silentAudio()): RenderContext {
  return {
    backend,
    audio,
    registry: buildAppRegistry(),
    project: {
      graph: { setPerfDefaults: () => true },
      systems: { addSystem: () => 1, view: () => [{ id: 1 }], adopt: () => {}, loadState: () => 1 },
    } as unknown as RenderContext["project"],
  };
}
