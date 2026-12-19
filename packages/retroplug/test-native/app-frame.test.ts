// The video-frame path, end to end through the native backend: construct a real system via the STORES
// (loadEmbedded → putResource + setGraph), advance the core with renderAudio, then read its framebuffer back over
// the new getFrame RPC. Proves the per-system FrameBufferTriple escapes to TS as raw XRGB8888 pixels —
// the data an EmulatorTile blits into an LVGL Canvas. (Frames are produced by the core rendering vblanks
// during processBlock, independent of the script nodes, so no protocol node is placed here.)
import { test, expect } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { createAudioDriver } from "../src/audioDriver";
import { RecentStore } from "../src/recentStore";
import { ProjectStore } from "../src/projectStore";
import { buildAppRegistry } from "../src/appHost";

test("getFrame returns a live per-system framebuffer once the core has rendered", () => {
  const be = createRealBackend();
  const registry = buildAppRegistry();
  const recent = new RecentStore(be);
  const project = new ProjectStore(be, recent, registry);
  const audio = createAudioDriver();

  const id = project.systems.loadEmbedded("mgb")!;
  expect(typeof id).toBe("number");

  // Before the core is advanced the triple buffer has published nothing: dimensions are known, but the
  // frame is not published (and carries no pixels).
  const cold = be.getFrame(id);
  expect(cold != null).toBeTruthy();
  expect(cold!.width).toBe(160);
  expect(cold!.height).toBe(144);
  expect(cold!.published).toBeFalsy();
  expect(cold!.pixels.length).toBe(0);

  // Advance the emulator (GB boot → mGB screen renders vblanks → the triple buffer publishes).
  audio.renderAudio(500);

  const frame = be.getFrame(id);
  expect(frame != null).toBeTruthy();
  expect(frame!.width).toBe(160);
  expect(frame!.height).toBe(144);
  expect(frame!.published).toBeTruthy();
  expect(frame!.pixels.length).toBe(160 * 144 * 4); // XRGB8888, 4 bytes/pixel

  // A real rendered screen isn't a single flat colour (boot logo / mGB UI has variation).
  const px = frame!.pixels;
  let varied = false;
  for (let i = 4; i < px.length; i += 4) {
    if (px[i] !== px[0] || px[i + 1] !== px[1] || px[i + 2] !== px[2]) {
      varied = true;
      break;
    }
  }
  expect(varied).toBeTruthy();

  // An unknown id is null (no such system).
  expect(be.getFrame(999999)).toBe(null);
});

// The display poll's change token. A tile asks every UI tick; when the core has published nothing since the version
// it holds, the answer carries no pixels (no frame copy, and the tile skips its redraw). The moment the core publishes
// again the version moves and the pixels come back.
test("getFrameIfChanged sends pixels only when the core has published a new frame", () => {
  const be = createRealBackend();
  const project = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  const audio = createAudioDriver();
  const id = project.systems.loadEmbedded("mgb")!;

  audio.renderAudio(500);
  const first = be.getFrameIfChanged(id, 0);
  expect(first!.published).toBeTruthy();
  expect(first!.unchanged).toBeFalsy();
  expect(first!.pixels.length).toBe(160 * 144 * 4);
  const v = first!.version!;
  expect(v > 0).toBeTruthy();

  // Nothing ran since: unchanged, no pixels, however often it is asked.
  for (let i = 0; i < 3; i++) {
    const again = be.getFrameIfChanged(id, v);
    expect(again!.published).toBeTruthy();
    expect(again!.unchanged).toBeTruthy();
    expect(again!.pixels.length).toBe(0);
    expect(again!.version).toBe(v);
  }

  // The core renders more vblanks: a new version, with pixels.
  audio.renderAudio(100);
  const next = be.getFrameIfChanged(id, v);
  expect(next!.unchanged).toBeFalsy();
  expect(next!.version! > v).toBeTruthy();
  expect(next!.pixels.length).toBe(160 * 144 * 4);

  // Asking with 0 always copies (what getFrame does), and getFrame carries the version too.
  expect(be.getFrameIfChanged(id, 0)!.pixels.length).toBe(160 * 144 * 4);
  expect(be.getFrame(id)!.version).toBe(next!.version);
  expect(be.getFrameIfChanged(999999, 0)).toBe(null);
  project.systems.removeSystem(id);
});
