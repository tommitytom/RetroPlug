// The emulator tile's version gate, held by the backend calls it makes: a tile whose core published nothing new asks
// getFrameIfChanged from the version it shows and is answered with no pixels, never falls back to getFrame, and a
// remounted tile (a blank canvas) asks from version 0 and is handed the frame whatever the core did.

import { test, expect, ui, navTo, Key } from "ui-harness";
import { installScriptedStores } from "./scriptedRenders";

interface Call {
  id: number;
  since: number;
  pixels: number;
  version: number | undefined;
  unchanged: boolean | undefined;
}

test("the tile asks from the version it shows, and a remount asks from 0", () => {
  const calls: Call[] = [];
  let getFrameCalls = 0;
  const scripted = installScriptedStores(true, (real) => ({
    ...real,
    getFrameIfChanged: (id: number, since: number) => {
      const f = real.getFrameIfChanged(id, since);
      calls.push({ id, since, pixels: f?.pixels.length ?? 0, version: f?.version, unchanged: f?.unchanged });
      return f;
    },
    getFrame: (id: number) => {
      getFrameCalls++;
      return real.getFrame(id);
    },
  }));
  try {
    ui.pump(30);
    expect(navTo("Load mGB")).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(20);
    expect(ui.findByTestId("tile-0") != null).toBeTruthy();

    // a. the core ran: the tile is handed a frame with a version.
    ui.advance(500);
    ui.pump(10);
    const drawn = calls.find((c) => c.pixels > 0);
    expect(drawn != null).toBeTruthy();
    const id = drawn!.id;
    const v = drawn!.version ?? 0;
    expect(v > 0).toBeTruthy();

    // b. the core still: every poll carries the shown version and is answered with no pixels.
    calls.length = 0;
    getFrameCalls = 0;
    ui.pump(10);
    const still = calls.filter((c) => c.id === id);
    expect(still.length > 0).toBeTruthy();
    expect(still.every((c) => c.since === v && c.unchanged === true && c.pixels === 0)).toBeTruthy();
    expect(getFrameCalls).toBe(0);

    // c. the core ran again: a newer frame arrives with pixels.
    ui.advance(100);
    ui.pump(2);
    expect(calls.some((c) => c.id === id && (c.version ?? 0) > v && c.pixels > 0)).toBeTruthy();

    // d. a remount (the menu swaps the tile out and back) starts a blank canvas, so the first ask is from 0 and gets
    // the frame though the core has not run since.
    ui.tapKey(Key.Esc);
    ui.pump(10);
    expect(navTo("Duplicate Instance")).toBeTruthy();
    calls.length = 0;
    ui.tapKey(Key.Enter);
    ui.pump(20);
    const first = calls.find((c) => c.id === id);
    expect(first != null).toBeTruthy();
    expect(first!.since).toBe(0);
    expect(first!.pixels > 0).toBeTruthy();
  } finally {
    // e. put the plugin namespace and the UI back as they were.
    scripted.restore();
  }
});
