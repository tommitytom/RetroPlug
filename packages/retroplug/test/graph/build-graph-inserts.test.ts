// A system's audio inserts (GraphSystem.inserts): placed after the system nodes, between its mix and wherever the mix
// went, and only where buildGraph reads that mix. A system without inserts builds what it always did (the goldens).
import { test, expect } from "@retroplug/testing";
import { buildGraph, type GraphInsert, type GraphSystem, type HostShape } from "../../src/graph/buildGraph";
import type { AudioRouting } from "../../src/settingsEnums";
import "../_trackfix";

const ring = (kind = "ring", over: Partial<GraphInsert> = {}): GraphInsert => ({
  kind,
  node: "rp.consolefix.ring",
  input: "in",
  output: "out",
  settings: {},
  params: { frequency: 440 },
  ...over,
});
const gb = (id: number, inserts?: GraphInsert[], linkGroup = 0): GraphSystem => ({
  id,
  platform: "gb",
  type: "rp.sameboy.gb",
  linkGroup,
  exportMode: 0,
  resources: { rom: id },
  romName: `rom${id}`,
  pipeline: [],
  ...(inserts ? { inserts } : {}),
});
const tone = (id: number, inserts?: GraphInsert[]): GraphSystem => ({
  id,
  platform: "fixture",
  type: "rp.consolefix.tone",
  linkGroup: 0,
  exportMode: 0,
  resources: { rom: id },
  romName: `rom${id}`,
  pipeline: [],
  ...(inserts ? { inserts } : {}),
});
const multi = (channels: number): HostShape => ({ kind: "multi", channels });
const build = (systems: GraphSystem[], routing: AudioRouting, shape: HostShape) =>
  buildGraph({ systems, routing, shape, midiRouting: null }).document;
const wired = (d: ReturnType<typeof build>, from: string, to: string) =>
  d.wires.some((w) => w.from === from && w.to === to);
const ids = (d: ReturnType<typeof build>) => d.nodes.map((n) => n.id);

test("an insert under stereo sits between the mix and the split, settings and params as given", () => {
  const d = build([gb(1, [ring("ring", { settings: { mode: "x" } })])], "stereo", multi(2));
  expect(d.nodes.find((n) => n.id === "sys-1/ring")).toEqual({
    id: "sys-1/ring",
    type: "rp.consolefix.ring",
    settings: { mode: "x" },
    params: { frequency: 440 },
  });
  expect(wired(d, "sys-1.mix", "sys-1/ring.in")).toBe(true);
  expect(wired(d, "sys-1/ring.out", "split-1.in")).toBe(true);
  expect(wired(d, "sys-1.mix", "split-1.in")).toBe(false);
  // After the system node, before the split that reads it.
  expect(ids(d).indexOf("sys-1/ring")).toBeGreaterThan(ids(d).indexOf("sys-1"));
  expect(ids(d).indexOf("sys-1/ring")).toBeLessThan(ids(d).indexOf("split-1"));
});

test("an insert under onePerInstance and twoPerInstance feeds the split", () => {
  for (const routing of ["onePerInstance", "twoPerInstance"] as const) {
    const d = build([gb(1, [ring()]), gb(2)], routing, multi(4));
    expect(wired(d, "sys-1.mix", "sys-1/ring.in")).toBe(true);
    expect(wired(d, "sys-1/ring.out", "split-1.in")).toBe(true);
    expect(wired(d, "sys-2.mix", "split-2.in")).toBe(true);
    expect(ids(d).includes("sys-2/ring")).toBe(false);
  }
});

test("an insert under perSystem feeds the system's bus", () => {
  const d = build([gb(1, [ring()]), gb(2)], "stereo", { kind: "perSystem" });
  expect(wired(d, "sys-1.mix", "sys-1/ring.in")).toBe(true);
  expect(wired(d, "sys-1/ring.out", "out.out.1-2")).toBe(true);
  expect(wired(d, "sys-2.mix", "out.out.3-4")).toBe(true);
});

test("two inserts chain in role order", () => {
  const d = build([gb(1, [ring("a"), ring("b", { input: "in2", output: "out2" })])], "stereo", multi(2));
  expect(wired(d, "sys-1.mix", "sys-1/a.in")).toBe(true);
  expect(wired(d, "sys-1/a.out", "sys-1/b.in2")).toBe(true);
  expect(wired(d, "sys-1/b.out2", "split-1.in")).toBe(true);
  expect(ids(d).indexOf("sys-1/a")).toBeLessThan(ids(d).indexOf("sys-1/b"));
});

test("a split that fell back places the insert; a valid split and perChannel do not", () => {
  // Two systems: a split needs one, so the routing falls back to the stereo sum.
  const fell = build([tone(1, [ring()]), tone(2)], "channelSplit", multi(16));
  expect(ids(fell).includes("sys-1/ring")).toBe(true);
  expect(wired(fell, "sys-1/ring.out", "split-1.in")).toBe(true);
  // One system with room: the split reads the streams.
  const valid = build([tone(1, [ring()])], "channelSplit", multi(16));
  expect(valid.wires.some((w) => w.from.startsWith("sys-1.") && w.from !== "sys-1.mix" && /^(out|lane-)/.test(w.to))).toBe(
    true,
  );
  expect(ids(valid).includes("split-1")).toBe(false);
  expect(valid.wires.some((w) => w.from === "sys-1.mix")).toBe(false);
  expect(ids(valid).includes("sys-1/ring")).toBe(false);
  expect(valid.wires.some((w) => w.to.startsWith("sys-1/ring"))).toBe(false);
  const perChannel = build([tone(1, [ring()])], "stereo", { kind: "perChannel" });
  expect(ids(perChannel).includes("sys-1/ring")).toBe(false);
  expect(perChannel.wires.some((w) => w.to.startsWith("sys-1/ring"))).toBe(false);
});

test("a split with no room, or a pin split on a console without pins, falls back and places the insert", () => {
  const noRoom = build([tone(1, [ring()])], "channelSplit", multi(2));
  expect(wired(noRoom, "sys-1.mix", "sys-1/ring.in")).toBe(true);
  expect(wired(noRoom, "sys-1/ring.out", "split-1.in")).toBe(true);
  const noPins = build([gb(1, [ring()])], "pinSplit", multi(2));
  expect(wired(noPins, "sys-1.mix", "sys-1/ring.in")).toBe(true);
  expect(wired(noPins, "sys-1/ring.out", "split-1.in")).toBe(true);
});

test("a linked pair each gets its own insert, wired in sum order", () => {
  const d = build([gb(1, [ring()], 1), gb(2, [ring()], 1)], "stereo", multi(2));
  expect(wired(d, "sys-1.mix", "sys-1/ring.in")).toBe(true);
  expect(wired(d, "sys-2.mix", "sys-2/ring.in")).toBe(true);
  expect(wired(d, "sys-1/ring.out", "split-1.in")).toBe(true);
  expect(wired(d, "sys-2/ring.out", "split-2.in")).toBe(true);
  expect(wired(d, "sys-1.link", "sys-2.link")).toBe(true);
  // Sum order: the first system's half is the first input of the lane's adder.
  expect(wired(d, "split-1.out1", "lane-0.in1")).toBe(true);
  expect(wired(d, "split-2.out1", "lane-0.in2")).toBe(true);
});

test("a system without inserts builds the same document as one with an empty list", () => {
  const plain = build([gb(1), gb(2)], "stereo", multi(2));
  const empty = build([gb(1, []), gb(2, [])], "stereo", multi(2));
  expect(empty).toEqual(plain);
});
