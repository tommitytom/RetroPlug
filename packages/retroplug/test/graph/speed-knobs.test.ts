// The speed knobs' `auto` (docs/handheld-perf-design.md section 3), on the fixture console's `pace`: a console declares
// which setting fields are speed knobs, a project stores `auto`, and the graph build resolves it per host: the knob's
// fast value under the host's performance defaults (retroplug-sdl --perf-defaults, EngineGraph.setPerfDefaults), exact
// everywhere else. A stored concrete value wins on every host. An absent field is `auto`, written as nothing where it
// resolves exact until the defaults have once been on, so a document built before the knob existed is unchanged.
import { test, expect } from "@retroplug/testing";
import "../_trackfix";
import type { ConsoleDescriptor, SpeedKnob } from "@retroplug/core/consoles";
import { buildGraph, type GraphSystem } from "../../src/graph/buildGraph";
import { resolveSpeedKnob } from "../../src/graph/speedKnobs";
import { EngineGraph } from "../../src/engineGraph";
import { consoleDescriptors, consoleFor } from "../../src/consoles";
import type { SetGraphRequest, SetGraphResult } from "../../src/backend";
import { ProjectStore } from "../../src/projectStore";
import { RecentStore } from "../../src/recentStore";
import { buildAppRegistry } from "../../src/appHost";
import { MockBackend } from "../../testing/mockBackend";
import { toneRom } from "../systems/fixtures";

const tone = (id: number, coreConfig?: Record<string, unknown>): GraphSystem => ({
  id, platform: "fixture", type: "rp.consolefix.tone", linkGroup: 0, exportMode: 0, resources: { rom: id },
  romName: `rom${id}`, pipeline: [], ...(coreConfig ? { coreConfig } : {}),
});

/** The settings `buildGraph` gives system `id`'s node, on a host with or without the performance defaults. */
function settingsOf(
  systems: GraphSystem[],
  perfDefaults?: boolean,
  perfDefaultsEverOn?: boolean,
): Record<string, unknown> {
  const { document } = buildGraph({
    systems,
    routing: "stereo",
    shape: { kind: "multi", channels: 2 },
    ...(perfDefaults === undefined ? {} : { perfDefaults }),
    ...(perfDefaultsEverOn === undefined ? {} : { perfDefaultsEverOn }),
  });
  return (document.nodes.find((n) => n.id === "sys-1")?.settings ?? {}) as Record<string, unknown>;
}

/** An EngineGraph over a backend that records what it was sent and plans everything. */
function recordingGraph(): { g: EngineGraph; sent: SetGraphRequest[] } {
  const sent: SetGraphRequest[] = [];
  const g = new EngineGraph({
    setGraph: (r: SetGraphRequest): SetGraphResult => {
      sent.push(r);
      return { ok: true, errors: [] };
    },
  });
  return { g, sent };
}

const nodeSettings = (r: SetGraphRequest): Record<string, unknown> =>
  (JSON.parse(r.document) as { nodes: { id: string; settings?: Record<string, unknown> }[] }).nodes.find(
    (n) => n.id === "sys-1",
  )?.settings ?? {};

test("a console descriptor may name speed knobs, each with its exact and its perf value", () => {
  const knob: SpeedKnob = { exact: "exact", perf: "fast", exactWhenLinked: true };
  const declared: Pick<ConsoleDescriptor, "speedKnobs"> = { speedKnobs: { pace: knob } };
  expect(declared.speedKnobs?.pace).toEqual({ exact: "exact", perf: "fast", exactWhenLinked: true });
});

test("every speed knob a console declares is a setting field that takes auto, its exact and its perf value", () => {
  expect(consoleFor("rp.consolefix.tone")?.speedKnobs).toEqual({ pace: { exact: "exact", perf: "fast" } });
  for (const d of consoleDescriptors()) {
    for (const [field, knob] of Object.entries(d.speedKnobs ?? {})) {
      const takes = d.settingFields?.[field];
      expect(takes !== undefined, `${d.id} ${field}`).toBe(true);
      for (const v of ["auto", knob.exact, knob.perf]) expect(takes!(v), `${d.id} ${field} ${v}`).toBe(true);
    }
  }
});

test("auto resolves exact on a host without the performance defaults, and fast on one with them", () => {
  const auto = [tone(1, { pace: "auto" })];
  expect(settingsOf(auto).pace).toBe("exact");
  expect(settingsOf(auto, false).pace).toBe("exact");
  expect(settingsOf(auto, true).pace).toBe("fast");
});

test("an explicit value wins on every host", () => {
  expect(settingsOf([tone(1, { pace: "exact" })], true).pace).toBe("exact");
  expect(settingsOf([tone(1, { pace: "fast" })], false).pace).toBe("fast");
  expect(settingsOf([tone(1, { pace: "fast" })], true).pace).toBe("fast");
});

test("a config naming no speed knob is auto: nothing written on an exact host, the fast value on a perf host", () => {
  const old = [tone(1, { transpose: 3 })];
  expect("pace" in settingsOf(old)).toBe(false);
  expect(settingsOf(old, true).pace).toBe("fast");
  // Once the defaults have been on, an absent field resolving exact is written, so a core that went fast goes back.
  expect(settingsOf(old, false, true).pace).toBe("exact");
  // A value the node would refuse is left out by systemKnobs, so it reads as absent too.
  expect(settingsOf([tone(1, { pace: "FAST" })], true).pace).toBe("fast");
  // A system with no core config carries no live field at all, on either host.
  expect("pace" in settingsOf([tone(1)], true)).toBe(false);
});

test("a knob declaring exactWhenLinked is exact for a linked system whatever the host or the stored value", () => {
  const knob = { exact: "off", perf: "on", exactWhenLinked: true } as const;
  expect(resolveSpeedKnob(knob, "on", { perfDefaults: true, linked: true })).toBe("off");
  expect(resolveSpeedKnob(knob, "auto", { perfDefaults: true, linked: true })).toBe("off");
  expect(resolveSpeedKnob(knob, undefined, { perfDefaults: true, linked: true })).toBe("off");
  expect(resolveSpeedKnob(knob, undefined, { perfDefaults: false, linked: true })).toBe(undefined);
  expect(resolveSpeedKnob(knob, "auto", { perfDefaults: true, linked: false })).toBe("on");
  expect(resolveSpeedKnob(knob, "on", { perfDefaults: false, linked: false })).toBe("on");
  // Without exactWhenLinked a link changes nothing.
  expect(resolveSpeedKnob({ exact: "exact", perf: "fast" }, "auto", { perfDefaults: true, linked: true })).toBe("fast");
});

test("EngineGraph.setPerfDefaults republishes the model it holds, and only when the bit moves", () => {
  const { g, sent } = recordingGraph();
  const model = { systems: [tone(1, { pace: "auto" })], routing: "stereo" as const };
  expect(g.perfDefaults).toBe(false);
  expect(g.publish(model)).toBe(true);
  expect(nodeSettings(sent[0]).pace).toBe("exact");
  expect(g.setPerfDefaults(true)).toBe(true);
  expect(g.perfDefaults).toBe(true);
  expect(sent.length).toBe(2);
  expect(nodeSettings(sent[1]).pace).toBe("fast");
  expect(g.setPerfDefaults(true)).toBe(true);
  expect(sent.length).toBe(2);
  expect(g.publish(model)).toBe(true); // the same model at the same bit: nothing new to send
  expect(sent.length).toBe(2);
  expect(g.setPerfDefaults(false)).toBe(true);
  expect(nodeSettings(sent[2]).pace).toBe("exact");
});

test("an absent knob field is written as exact, not omitted, once the bit has been on", () => {
  const { g, sent } = recordingGraph();
  const model = { systems: [tone(1, { transpose: 3 })], routing: "stereo" as const };
  expect(g.publish(model)).toBe(true);
  expect("pace" in nodeSettings(sent[0])).toBe(false); // never on: nothing written, every old document unchanged
  expect(g.setPerfDefaults(true)).toBe(true);
  expect(nodeSettings(sent[1]).pace).toBe("fast");
  expect(g.setPerfDefaults(false)).toBe(true);
  expect(nodeSettings(sent[2]).pace).toBe("exact"); // explicit, so the node switches the core back
});

test("the performance defaults reach a store-built system's node while its stored role config stays auto", () => {
  const be = new MockBackend("/config");
  be.seed("/roms/tone.rpfix", toneRom());
  const project = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  const id = project.systems.addSystem("/roms/tone.rpfix")!;
  expect(project.systems.setRoleConfig(id, "consolefix", { pace: "auto" })).toBe(true);
  const paceOf = (): unknown => {
    const [entry] = project.systems.systems().filter((e) => e.id === id);
    return be.graphNode(`sys-${entry.id}`)?.settings?.pace;
  };
  const storedPace = (): unknown =>
    project.systems.view().find((v) => v.id === id)?.roles.find((r) => r.kind === "consolefix")?.config.pace;
  expect(paceOf()).toBe("exact");
  expect(project.graph.setPerfDefaults(true)).toBe(true);
  expect(paceOf()).toBe("fast"); // what the node was handed
  expect(storedPace()).toBe("auto"); // what the project keeps: the choice is never saved into it
  project.systems.removeSystem(id);
});

// The Game Boy's speed knob (docs/handheld-perf-design.md sections 3 and 5): what its descriptor declares, and what the
// graph build writes for each stored value, host bit and link group.
const gameBoy = (coreConfig?: Record<string, unknown>, linkGroup = 0): GraphSystem => ({
  id: 1, platform: "gb", type: "rp.sameboy.gb", linkGroup, exportMode: 0, resources: { rom: 1 }, romName: "rom1",
  pipeline: [], ...(coreConfig ? { coreConfig } : {}),
});

/** The settings `buildGraph` gives the lone Game Boy's node, on a host with or without the performance defaults. */
function gameBoySettings(system: GraphSystem, perfDefaults?: boolean): Record<string, unknown> {
  const { document } = buildGraph({
    systems: [system],
    routing: "stereo",
    shape: { kind: "multi", channels: 2 },
    ...(perfDefaults === undefined ? {} : { perfDefaults }),
  });
  return (document.nodes.find((n) => n.id === "sys-1")?.settings ?? {}) as Record<string, unknown>;
}

test("the Game Boy's idleSkip is a speed knob: off by default, on under the perf defaults, off on a cable", () => {
  expect(consoleFor("rp.sameboy.gb")?.speedKnobs?.idleSkip)
    .toEqual({ exact: "off", perf: "on", exactWhenLinked: true });
  const idle = (s: Record<string, unknown>) => s.idleSkip;
  expect(idle(gameBoySettings(gameBoy({ idleSkip: "auto" })))).toBe("off");
  expect(idle(gameBoySettings(gameBoy({ idleSkip: "auto" }), true))).toBe("on");
  // An explicit value wins on every host.
  expect(idle(gameBoySettings(gameBoy({ idleSkip: "on" }), false))).toBe("on");
  expect(idle(gameBoySettings(gameBoy({ idleSkip: "off" }), true))).toBe("off");
  // A link-cable member runs exact, whatever it stores.
  expect(idle(gameBoySettings(gameBoy({ idleSkip: "on" }, 1), true))).toBe("off");
  expect(idle(gameBoySettings(gameBoy({ idleSkip: "auto" }, 1), true))).toBe("off");
  // A config saved before the knob existed names none: written as nothing on an exact host, the fast value on a perf
  // host.
  expect("idleSkip" in gameBoySettings(gameBoy({ model: "dmgB" }))).toBe(false);
  expect(idle(gameBoySettings(gameBoy({ model: "dmgB" }), true))).toBe("on");
});

test("a linked Game Boy resolves idleSkip exact through the graph build", () => {
  // Two Game Boys in one link-cable group beside a lone one, every one storing `auto`, on a host with the defaults.
  const at = (system: GraphSystem, id: number, linkGroup: number): GraphSystem => ({
    ...system, id, linkGroup, resources: { rom: id }, romName: `rom${id}`,
  });
  const { document } = buildGraph({
    systems: [
      at(gameBoy({ idleSkip: "auto" }), 1, 1),
      at(gameBoy({ idleSkip: "auto" }), 2, 1),
      at(gameBoy({ idleSkip: "auto" }), 3, 0),
    ],
    routing: "stereo",
    shape: { kind: "multi", channels: 2 },
    perfDefaults: true,
  });
  const idle = (id: string) => (document.nodes.find((n) => n.id === id)?.settings as Record<string, unknown>).idleSkip;
  expect(idle("sys-1")).toBe("off");
  expect(idle("sys-2")).toBe("off");
  expect(idle("sys-3")).toBe("on");
});
