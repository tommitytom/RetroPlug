// The per-ROM DAW parameter projection (spec/12-dynamic-parameters.md). Locks the slot arithmetic, the
// routing-mode reachability rule (a lane that cannot reach the ROM must not be claimed), the per-system
// budget, and the invariants the native side depends on, over mGB's table and a test-local role's. BlipToaster's
// per-chip sets and their reachability are BlipToaster's repo's (retroplug/test/cli/parameters.test.ts).
import { test, expect } from "@retroplug/testing";
import { MidiRouting } from "@retroplug/core/midiRouting";

import { MGB_PARAMETERS } from "@retroplug/mgb/parameters";
import { expandRomSpec, type RomParameter, type RomSpec } from "@retroplug/core/romParameters";
import type { RoleType } from "@retroplug/core/systemRoles";
import { buildAppRegistry } from "../../src/appHost";
import {
  CC_SLOTS_PER_SYSTEM,
  MAX_PARAMETER_SYSTEMS,
  preRoutingChannel,
  projectParameterMap,
  type ParameterSystem,
} from "../../src/parameterMap";

// A test-local ROM with twelve voices, as an expansion-chip cart has: four on the first channels a routing mode can
// reach (a duty and a volume each), and eight beyond the fourth, which only SendToAll carries. A `build` in its config
// picks the set, as a cart's chip does, and an unknown or absent one falls back to the base set.
const VOICES: RomSpec["voices"] = [
  ["Pulse 1", "P1"], ["Pulse 2", "P2"], ["Wave", "WV"], ["Noise", "NZ"],
  ["Late A", "LA"], ["Late B", "LB"], ["Late C", "LC"], ["Late D", "LD"],
  ["Late E", "LE"], ["Late F", "LF"], ["Late G", "LG"], ["Late H", "LH"],
];
const SPECS: Record<string, RomSpec> = {
  base: { voices: VOICES.slice(0, 4), ccs: [{ cc: 1, name: "Duty", short: "Duty", channels: [0, 1, 2, 3] }] },
  wide: {
    voices: VOICES,
    ccs: [
      { cc: 1, name: "Duty", short: "Duty", channels: [0, 1, 2, 3] },
      { cc: 7, name: "Volume", short: "Vol", channels: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
    ],
  },
};
// A build whose table is exactly the per-system budget: thirteen CCs over all twelve voices (156 lanes) and a
// fourteenth over the first four (4 more).
const ALL_TWELVE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
SPECS.full = {
  voices: VOICES,
  ccs: [
    ...Array.from({ length: 13 }, (_, i) => ({ cc: 20 + i, name: `Ctl ${i}`, short: `C${i}`, channels: ALL_TWELVE })),
    { cc: 40, name: "Ctl 13", short: "C13", channels: [0, 1, 2, 3] },
  ],
};
const PARAMFIX_ROLE: RoleType = {
  kind: "paramfix",
  category: "feature",
  schema: { parse: (raw: unknown): Record<string, unknown> => (raw as Record<string, unknown> | null) ?? {} },
  parameters: (config) => expandRomSpec(SPECS[String((config as { build?: unknown }).build)] ?? SPECS.base),
};

// The product's registry, which is what answers a role's `parameters`: the table a ROM exposes is its cart's, and the
// shell asks the role type rather than holding a copy. The test-local role is registered beside the product's.
const registry = buildAppRegistry();
registry.registerRole(PARAMFIX_ROLE);
/** The lanes a role kind contributes for `config`, as the projection and this file read them. */
const parametersOf = (kind: string, config: Record<string, unknown> = {}): readonly RomParameter[] | undefined =>
  registry.roleType(kind)?.parameters?.(config);

const mgb: ParameterSystem = { roles: [{ kind: "mgb" }] };
const pf = (build: string): ParameterSystem => ({ roles: [{ kind: "paramfix", config: { build } }] });
const plain: ParameterSystem = { roles: [{ kind: "lsdj" }] };

test("a single mGB system claims slots from 0, in table order", () => {
  const map = projectParameterMap([mgb], MidiRouting.SendToAll, registry);
  expect(map.length).toEqual(MGB_PARAMETERS.length);
  expect(map[0].slot).toEqual(0);
  expect(map[0].name).toEqual("PU1 Pulse Width");
  expect(map[0].cc).toEqual(1);
  expect(map[0].channel).toEqual(0);
  // CC1/CC2 mean different things on WAV than on the pulses, per mGB's implementation map
  const shape = map.find((s) => s.name === "WAV Shape");
  expect(shape?.cc).toEqual(1);
  expect(shape?.channel).toEqual(2);
  expect(map.find((s) => s.name === "WAV Shape Offset")?.cc).toEqual(2);
});

test("mGB exposes the controls it previously dropped", () => {
  const names = MGB_PARAMETERS.map((p) => p.name);
  for (const n of ["PU1 Bend Range", "PU1 Load Preset", "PU1 Sustain", "Noise Pan", "PU1 Pitch Sweep"])
    expect(names.includes(n)).toEqual(true);
  // CC3 pitch sweep is PU1-only on the pulses (mGB's README), so PU2 must not have it
  expect(names.includes("PU2 Pitch Sweep")).toEqual(false);
});

test("no ROM table overflows its system's slot budget", () => {
  // The projection truncates, so an over-long table silently loses entries instead of failing.
  const sizes: Record<string, number> = { mgb: MGB_PARAMETERS.length };
  for (const build of Object.keys(SPECS)) sizes[build] = expandRomSpec(SPECS[build]).length;
  for (const [name, n] of Object.entries(sizes)) {
    if (n > CC_SLOTS_PER_SYSTEM) throw new Error(`${name} needs ${n} lanes, budget is ${CC_SLOTS_PER_SYSTEM}`);
    expect(n > 0).toEqual(true);
  }
});

test("the lane budget is 160 per system, and a table at exactly the budget keeps every lane", () => {
  // A pack sizes its lane table against this (BlipToaster's VRC7 build is about 130); a change is a decision its packs
  // hear about.
  expect(CC_SLOTS_PER_SYSTEM).toBe(160);
  expect(expandRomSpec(SPECS.full).length).toBe(CC_SLOTS_PER_SYSTEM);
  const map = projectParameterMap([pf("full")], MidiRouting.SendToAll, registry);
  expect(map.length).toBe(160);
  expect(map.map((m) => m.slot)).toEqual(Array.from({ length: 160 }, (_, i) => i));
});

test("a role's config picks its set, and an unknown or absent one falls back to the base set", () => {
  const base = expandRomSpec(SPECS.base).length;
  expect(parametersOf("paramfix", { build: "wide" })?.length).toEqual(expandRomSpec(SPECS.wide).length);
  expect(parametersOf("paramfix", { build: "fictional" })?.length).toEqual(base);
  expect(parametersOf("paramfix", {})?.length).toEqual(base);
  expect(parametersOf("paramfix")?.length).toEqual(base);
});

test("a system with no parameter-bearing role claims nothing", () => {
  expect(projectParameterMap([plain], MidiRouting.SendToAll, registry)).toEqual([]);
  expect(projectParameterMap([], MidiRouting.SendToAll, registry)).toEqual([]);
  expect(parametersOf("lsdj")).toEqual(undefined);
});

test("system N's slots start at N * CC_SLOTS_PER_SYSTEM", () => {
  const map = projectParameterMap([plain, pf("base")], MidiRouting.SendToAll, registry);
  const core = expandRomSpec(SPECS.base).length;
  expect(map.length).toEqual(core);
  expect(map[0].slot).toEqual(CC_SLOTS_PER_SYSTEM);
  expect(map[map.length - 1].slot).toEqual(CC_SLOTS_PER_SYSTEM + core - 1);
});

test("every claimed slot stays inside the pool and is claimed once", () => {
  const map = projectParameterMap([pf("wide"), pf("base"), mgb, pf("wide")], MidiRouting.SendToAll, registry);
  for (const s of map) {
    expect(s.slot >= 0 && s.slot < MAX_PARAMETER_SYSTEMS * CC_SLOTS_PER_SYSTEM).toEqual(true);
    expect(s.cc >= 0 && s.cc <= 127).toEqual(true);
    expect(s.channel >= 0 && s.channel <= 15).toEqual(true);
  }
  expect(new Set(map.map((s) => s.slot)).size).toEqual(map.length);
});

test("systems past the pool's reach claim nothing", () => {
  const map = projectParameterMap([mgb, mgb, mgb, mgb, mgb], MidiRouting.SendToAll, registry);
  const systems = new Set(map.map((s) => Math.floor(s.slot / CC_SLOTS_PER_SYSTEM)));
  expect([...systems].sort()).toEqual([0, 1, 2, 3]);
});

test("an unreachable voice leaves its slot unclaimed rather than mis-routing", () => {
  // FourChannelsPerInstance cannot address a ROM's fifth voice onward, so every lane past the fourth goes.
  const four = projectParameterMap([pf("wide"), pf("wide")], MidiRouting.FourChannelsPerInstance, registry);
  expect(four.some((s) => s.name.startsWith("Late "))).toEqual(false);
  expect(four.some((s) => s.name === "Pulse 1 Duty")).toEqual(true);
  // OneChannelPerInstance reaches only voice 1, so nothing but Pulse 1 survives.
  const one = projectParameterMap([pf("wide"), pf("wide")], MidiRouting.OneChannelPerInstance, registry);
  expect(one.every((s) => s.name.startsWith("Pulse 1 "))).toEqual(true);
  expect(one.length > 0).toEqual(true);
});

test("claimed slots pack from 0 with no gaps, so dropping one does not shift the rest apart", () => {
  const map = projectParameterMap([pf("wide")], MidiRouting.FourChannelsPerInstance, registry);
  expect(map.map((s) => s.slot)).toEqual(map.map((_, i) => i));
});

test("preRoutingChannel: SendToAll passes the ROM channel through", () => {
  expect(preRoutingChannel(MidiRouting.SendToAll, 0, 1, 0)).toEqual(0);
  expect(preRoutingChannel(MidiRouting.SendToAll, 0, 1, 10)).toEqual(10);
  expect(preRoutingChannel(MidiRouting.SendToAll, 1, 2, 3)).toEqual(3);
});

test("preRoutingChannel: FourChannelsPerInstance offsets by 4 and drops voices past the fourth", () => {
  expect(preRoutingChannel(MidiRouting.FourChannelsPerInstance, 0, 2, 0)).toEqual(0);
  expect(preRoutingChannel(MidiRouting.FourChannelsPerInstance, 0, 2, 3)).toEqual(3);
  expect(preRoutingChannel(MidiRouting.FourChannelsPerInstance, 1, 2, 0)).toEqual(4);
  expect(preRoutingChannel(MidiRouting.FourChannelsPerInstance, 1, 2, 2)).toEqual(6);
  expect(preRoutingChannel(MidiRouting.FourChannelsPerInstance, 0, 2, 4)).toEqual(null);
});

test("preRoutingChannel: the one-channel modes reach only the ROM's first voice", () => {
  for (const mode of [MidiRouting.OneChannelPerInstance, MidiRouting.MidiChannelToInstance]) {
    expect(preRoutingChannel(mode, 0, 2, 0)).toEqual(0);
    expect(preRoutingChannel(mode, 1, 2, 0)).toEqual(1);
    expect(preRoutingChannel(mode, 1, 2, 1)).toEqual(null);
  }
});
