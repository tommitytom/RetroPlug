// The SDK's NodeRig drives a pack's protocol node, imported from the pack's own protocol half (pack:<id>/protocol,
// docs/downloadable-packs-part6c1-plan.md): trackfix's sync node, RetroPlug's own fixture, so the shell holds the
// mechanism whatever cart uses it. Run by tools/run-cli-ts-tests.sh section 9e with trackfix on the pack path (the
// default mode) or installed (the pack mode).
import { test, expect, NodeRig } from "retroplug-cli";

const nodes = (await import("pack:trackfix/protocol")).default as readonly unknown[];

test("the protocol half is its definitions, in the manifest's order, and registers none in this context", () => {
  expect(nodes.map((n) => (n as { id: string }).id)).toEqual(["rp.trackfix.sync"]);
  expect((globalThis as Record<string, unknown>).__rp_scriptNodes).toBe(undefined);
});

test("the sync node sends nothing while stopped and a note-on and note-off pair per beat at 120 bpm", () => {
  const rig = new NodeRig(nodes[0] as never, {});
  expect(rig.ports()).toEqual(["out bytes bytes"]);
  expect(rig.run({ frames: 22050, playing: false, ppq: 0, tempo: 120 })).toEqual([]);
  const sent = rig.run({ frames: 22050, playing: true, ppq: 0, tempo: 120 });
  expect(sent.map((m) => ({ port: m.port, frame: m.frame, data: m.data }))).toEqual([
    { port: "bytes", frame: 0, data: [0x90, 60, 0x7f] },
    { port: "bytes", frame: 11025, data: [0x80, 60, 0] },
  ]);
  expect(rig.set({ note: 72 })).toBe(true);
  expect(rig.run({ frames: 22050, playing: true, ppq: 1, tempo: 120 })[0].data).toEqual([0x90, 72, 0x7f]);
  expect(rig.creates).toBe(1);
  expect(() => rig.set({ note: 500 })).toThrow();
});
