// A session builds a system on the fixture console, RetroPlug's own test console (packages/native/test/packs/
// console-fixture): a CLI that links no console boots it from the pack. Run by tools/run-cli-ts-tests.sh section 9b
// against the default CLI (the pack on the pack path) and, in its pack mode, against one that installed the pack from
// its archive, so a session child that loaded no pack fails here. RP_FIX_ROM names the ROM (tone.rpfix).
import { test, expect, bootSession, Timeline, renderTimeline } from "retroplug-cli";

declare const tjs: { env: Record<string, string | undefined> };

const s = bootSession();

const peak = (pcm: Float32Array): number => {
  let m = 0;
  for (let i = 0; i < pcm.length; i++) m = Math.max(m, Math.abs(pcm[i]));
  return m;
};

test("the fixture console boots from its pack with its roles, and a note sounds above silence", () => {
  const rom = tjs.env.RP_FIX_ROM ?? "";
  const loaded = s.project.systems.loadRom(rom);
  if (loaded === null || !("system" in loaded)) throw new Error(`${rom} did not load: ${JSON.stringify(loaded)}`);
  try {
    const view = s.project.systems.view().find((v) => v.id === loaded.system);
    if (!view) throw new Error(`${rom}: no system ${loaded.system} in the view`);
    expect(view.platform).toBe("fixture");
    expect(view.core).toBe("consolefix");
    expect(view.roles.map((r) => r.kind).includes("consolefix-midi")).toBe(true);

    const silence = peak(s.audio.renderAudio(200));
    const played = peak(renderTimeline(s, new Timeline().note(0, 69, { durationMs: 300 }), { durationMs: 300 }));
    expect(silence).toBeLessThan(0.001);
    expect(played).toBeGreaterThan(0.01);
  } finally {
    s.project.systems.removeSystem(loaded.system);
  }
});
