// @rp-test-product desktop
// buildGraph with roles: golden/build-graph-roles.json is the document buildGraph builds for each model of a matrix of
// systems with protocol nodes, controllers and MIDI routings (docs/modular-graph-phase-b3b-design.md section 4), and
// this file holds the two to each other, case for case: document, slots and tap.
//
// A sibling of golden/build-graph.json rather than more cases in it, because the two record different things.
// build-graph.json is the B1 native translator's matrix of system sets, routings and host shapes, whose audio is the
// translator's still: build-graph-goldens.test.ts holds buildGraph to it, no model in it has a role, and it has no
// recorder (an intentional change rewrites it by hand and says why). Here buildGraph is the record: the file is written
// from the cases below, so their protocol nodes, wires and the host I/O around them are re-recorded when the wiring
// changes on purpose, and the commit's diff of this file is the record of what moved. To re-record, from the
// repository root:
//
//   RP_GOLDEN_UPDATE=1 pnpm test graph/build-graph-role-goldens
//
// which writes the file from the cases below instead of comparing them (GOLDEN_PATH is relative to the package, the
// runner's working directory). So a case is added or changed here and then recorded; a case in the file that is not
// here fails.
//
// packages/native/test/engine-graph/BuildGraphGoldens.test.cpp plans every document of this file on the engine with
// real cores, beside build-graph.json's, and runs it twenty blocks with the transport playing, host MIDI and a control
// surface's press staged, so CI plans buildGraph's per-role wiring on the real engine: each protocol node type against
// the system node it feeds, the routing in each mode, a controller each way, LSDj's decoder after its Game Boy and the
// fixture cart's node (the N8's rows, on test/_stubNes.ts's console, are this file's record alone: no binary plans
// them). Every document must plan, and its blocks fault no node, throw in no script node and drop no message.
import "../_trackfix";
import { test, expect } from "@retroplug/testing";
import { canonicalJson } from "@retroplug/core/canonicalJson";
import {
  buildGraph,
  type GraphInsert,
  type GraphModel,
  type GraphSystem,
  type HostShape,
  type TapArm,
} from "../../src/graph/buildGraph";
import type { SystemNodeType } from "../../src/platform";
import { outNodeOf, protocolPipeline } from "../../src/graph/protocolNodes";
import type { GraphController } from "@retroplug/launchpad/placer";
import type { RoleInstance } from "@retroplug/core/systemRoles";
import { STUB_NES_NODE_TYPE, STUB_NES_ROLE } from "../_stubNes";
import { TONE } from "../../../native/test/packs/console-fixture/ts/consoles";
import { MIDI_ROUTING_VALUES } from "@retroplug/core/midiRouting";
import { type ControllerTarget } from "@retroplug/launchpad/enums";
import { RoleRegistry } from "@retroplug/core/systemRoles";
import { registerCoreRoles } from "../_coreRoles";
import { commitContributions } from "../../src/contributions/registry";
import { realCartsRegistry } from "../../src/contributions/consoleRegistries";
import { CONSOLEFIX_ROLE } from "../../../native/test/packs/console-fixture/ts/app";
import golden from "./golden/build-graph-roles.json";

declare const tjs: { env: Record<string, string | undefined>; writeFile(path: string, data: string): Promise<void> };

const GOLDEN_PATH = "test/graph/golden/build-graph-roles.json";

// ---- the models ----------------------------------------------------------------------------------------------------

// A system's roles as a store holds them, parsed by each role's schema; its pipeline is what protocolPipeline places.
const PLATFORM: Record<SystemNodeType, GraphSystem["platform"]> = {
  "rp.sameboy.gb": "gb",
  [STUB_NES_NODE_TYPE]: "nes",
  "rp.consolefix.tone": "fixture",
};
// The id doubles as the system's ROM resource id, so a document names `res:<id>`. A fixture console's layout (its
// export mode) is one of its node's construct-time settings, so the model names it the way a store's core config
// does.
const system = (id: number, type: SystemNodeType, roles: RoleInstance[], linkGroup = 0, exportMode = 0): GraphSystem => ({
  id,
  platform: PLATFORM[type],
  type,
  linkGroup,
  exportMode,
  resources: { rom: id },
  romName: `rom${id}`,
  pipeline: protocolPipeline(roles),
  ...(type === "rp.consolefix.tone" ? { coreConfig: { layout: TONE.exportModes!.values[exportMode] } } : {}),
});
const gb = (id: number, roles: RoleInstance[], linkGroup = 0) => system(id, "rp.sameboy.gb", roles, linkGroup);
const nes = (id: number, roles: RoleInstance[]) => system(id, STUB_NES_NODE_TYPE, roles);
const tone = (id: number, roles: RoleInstance[], exportMode = 0) =>
  system(id, "rp.consolefix.tone", roles, 0, exportMode);

const MGB: RoleInstance = { kind: "mgb", config: {} };
const N8: RoleInstance = { kind: "nes-n8-midi", config: {} };
const CONSOLEFIX_MIDI: RoleInstance = { kind: "consolefix-midi", config: {} };
const lsdj = (mode: string, tempoDivisor = 1, autoStart = false): RoleInstance => ({
  kind: "lsdj-sync",
  config: { mode, tempoDivisor, autoStart },
});

/** A song of sixteen one-phrase rows on every channel, as the control plane derives the table from a battery. */
const ROW_TICKS = [0, 1, 2, 3].map(() => Array.from({ length: 16 }, () => 96));

/** The lsdj-midimap app for `systemId` (0 for the first system), quantised to `quantise`, its config as the app's
 *  schema parses it. */
const launchpad = (
  target: ControllerTarget,
  systemId: number,
  quantise = "bar",
  over: Partial<GraphController> = {},
): GraphController => ({
  app: "lsdj-midimap",
  target,
  systemId,
  appConfig: { quantise, follow: true, page: 0 },
  songRowTicks: ROW_TICKS,
  anchor: null,
  cartSync: null,
  ...over,
});

const STEREO: HostShape = { kind: "multi", channels: 2 };

/** A case's model as the GOLDEN records it: the pre-split vocabulary, where a controller is the model's `controller`
 *  member rather than one of the graph's `models`. The files stay byte-identical; only what buildGraph is handed is
 *  translated (docs/modular-graph-phase-f5a-design.md section 6.3, decision 15). */
type CaseModel = GraphModel & { controller?: GraphController | null };

/** The model buildGraph is handed for a recorded case: its controller under the key its placer names. */
const translate = ({ controller, ...rest }: CaseModel): GraphModel => ({
  ...rest,
  models: controller ? { controller } : {},
});

interface Case {
  name: string;
  model: CaseModel;
}

const model = (systems: GraphSystem[], over: Partial<CaseModel> = {}): CaseModel => ({
  systems,
  routing: "stereo",
  shape: STEREO,
  midiRouting: "sendToAll",
  controller: null,
  ...over,
});

// A core-config role's config as a store holds it, its role's schema parsed (@retroplug/sameboy, the fixture console's,
// the stub NES's), and a gain: what the store's projection hands buildGraph beside the pipeline
// (SystemsStore.graphSystems), which the system node carries as its settings and params
// (docs/modular-graph-phase-c2-design.md section 3).
const CORE_ROLES = new RoleRegistry();
registerCoreRoles(CORE_ROLES);
CORE_ROLES.registerRole(STUB_NES_ROLE);
const knobbed = (
  s: GraphSystem,
  kind: "sameboy" | "consolefix" | "stubnes",
  gainDb: number,
  over: Record<string, unknown> = {},
): GraphSystem => ({
  ...s,
  coreConfig: CORE_ROLES.roleType(kind)!.schema.parse(over) as Record<string, unknown>,
  gainDb,
});

// Every protocol node type on the system type it is placed for: mGB and an LSDj decoding MI.OUT on Game Boys (the
// LSDj's serial out read by its decoder after the systems, whose host MIDI out is an input of rp.host.midi-out, and
// captured as its node's settings say), the N8 on the stub NES (whose cart is driven too, its expansion volume the
// cart's param), and two fixture consoles, one on its MIDI passthrough with every knob away from its default, one with
// its gain alone.
const everyNode = (): GraphSystem[] => [
  knobbed(gb(1, [MGB]), "sameboy", -6, {
    model: "dmgB", fastBoot: false, highpass: "removeDcOffset", colorCorrection: "modernBalanced", dmgPalette: "mgb", lightTemperature: 0.5,
  }),
  knobbed(gb(2, [lsdj("midiOut")]), "sameboy", 0),
  knobbed(nes(3, [N8]), "stubnes", -3, { expansionVolume: 40 }),
  knobbed(tone(4, [CONSOLEFIX_MIDI], 1), "consolefix", 1.5, { transpose: 5, layout: "split", level: 80 }),
  knobbed(tone(5, []), "consolefix", 2.5),
];

const CASES: Case[] = [
  // The routing in each mode, and none (a DirectGraph, or a store on its own, before a mode is set: no node's MIDI
  // input is wired).
  ...MIDI_ROUTING_VALUES.map((mode) => ({ name: `every-node/${mode}`, model: model(everyNode(), { midiRouting: mode }) })),
  { name: "every-node/no-routing", model: model(everyNode(), { midiRouting: null }) },
  // A controller driving the first system's cart (its lsdj-sync forced to MI.MAP, its launches wired in), beside an
  // LSDj in master sync, whose clocks go out of the host after the controller's input.
  {
    name: "controller/system/first",
    model: model([gb(1, [lsdj("midiSync")]), gb(2, [lsdj("masterSync")]), nes(3, [N8])], { controller: launchpad("system", 0) }),
  },
  // A chosen cart whose own SYNC is not MI.MAP: its lsdj-sync is forced off.
  {
    name: "controller/system/chosen-cart-off",
    model: model([gb(1, [lsdj("midiSync")]), gb(2, [lsdj("midiMap")])], { controller: launchpad("system", 2, "bar", { cartSync: "Lsdj" }) }),
  },
  // Launches out of the host to a real Game Boy: rp.host.midi-out takes the controller's input first, under system 2,
  // then each LSDj's in slot order.
  {
    name: "controller/midiOut",
    model: model([gb(1, [lsdj("midiOut")]), gb(2, [lsdj("masterSync")])], { controller: launchpad("midiOut", 2) }),
  },
  // No system to resolve "the first" to: the controller's host MIDI is tagged 4294967295, the node's system 0.
  { name: "controller/no-systems", model: model([], { controller: launchpad("system", 0) }) },
  // The protocol nodes stay in slot order while a link group moves the systems' own order, before the systems and
  // after them: the linked LSDj in MI.OUT has its decoder after every system.
  {
    name: "audio/linked-lsdj/twoPerInstance/multi4",
    model: model([gb(1, [lsdj("midiSync")], 1), gb(2, [MGB]), gb(3, [lsdj("midiOut")], 1)], {
      routing: "twoPerInstance",
      shape: { kind: "multi", channels: 4 },
    }),
  },
  // Each system on its own pair: two NES on the N8 and a fixture console.
  {
    name: "audio/two-nes-and-fixture/perSystem",
    model: model([nes(1, [N8]), nes(2, [N8]), tone(3, [])], { shape: { kind: "perSystem" } }),
  },
];

// ---- the protocol rig's structures ---------------------------------------------------------------------------------
//
// packages/native/test/engine-graph/ProtocolNodes.test.cpp, the equivalence rig, plans each case named "rig/<name>" by
// its name, as buildGraph built it but for its systems, which probes and feeds stand in for, and its audio and N8 cart
// mirror, which it leaves out. So the per-role graph the rig holds to the DSP kernel's recorded digests is the one
// buildGraph builds, in buildGraph's plan order, and a change to buildGraph's wiring for these structures fails this
// file until re-recorded, then the rig if it moves what reaches a system or the host. Each structure is the one the
// rig's cases describe, which say where each is used.

const RIG_CASES: Case[] = [];
const rig = (name: string, systems: GraphSystem[], midiRouting: GraphModel["midiRouting"], controller: GraphController | null = null) =>
  RIG_CASES.push({ name: `rig/${name}`, model: model(systems, { midiRouting, controller }) });

// mGB and the N8, under each routing.
for (const mode of ["sendToAll", "oneChannelPerInstance", "midiChannelToInstance", "fourChannelsPerInstance"] as const)
  rig(`mgb-and-n8/${mode}`, [gb(1, [MGB]), nes(2, [N8])], mode);
// An LSDj in each sync mode.
rig(
  "lsdj-modes",
  [
    gb(1, [lsdj("midiSync", 1, true)]),
    gb(2, [lsdj("midiSync", 2)]),
    gb(3, [lsdj("midiSyncArduinoboy", 1, true)]),
    gb(4, [lsdj("midiMap")]),
    gb(5, [lsdj("keyboardMidi")]),
    gb(6, [lsdj("midiPassthrough")]),
    gb(7, [lsdj("midiOut")]),
    gb(8, [lsdj("masterSync")]),
    gb(9, [lsdj("off")]),
  ],
  "sendToAll",
);
// A controller on Game Boy 7, quantised to the bar, driving its cart's MI.MAP or a real Game Boy, beside one decoding
// MI.OUT.
for (const target of ["system", "midiOut"] as const)
  rig(`controller/${target}`, [gb(7, [lsdj("midiMap")]), gb(8, [lsdj("midiOut")])], "sendToAll", launchpad(target, 7));
// A controller on the first system, launching at once, beside an LSDj decoding MI.OUT and a master.
for (const target of ["system", "midiOut"] as const)
  rig(
    `controller-orders/${target}`,
    [gb(1, [lsdj("midiMap")]), gb(2, [lsdj("midiOut")]), gb(3, [lsdj("masterSync")])],
    "sendToAll",
    launchpad(target, 0, "immediate"),
  );
// Structure changes: two LSDj clocks and mGB, a NES added, the Arduinoboy removed and added again at the end, the first
// LSDj's clock divided with the order changed under positional routing, everything removed, and mGB back alone.
const STATE_LSDJ = gb(1, [lsdj("midiSync")]);
const STATE_MGB = gb(2, [MGB]);
const STATE_ARDUINOBOY = gb(3, [lsdj("midiSyncArduinoboy")]);
const STATE_NES = nes(4, [N8]);
rig("state/first", [STATE_LSDJ, STATE_MGB, STATE_ARDUINOBOY], "sendToAll");
rig("state/nes-added", [STATE_LSDJ, STATE_MGB, STATE_ARDUINOBOY, STATE_NES], "sendToAll");
rig("state/arduinoboy-removed", [STATE_LSDJ, STATE_MGB, STATE_NES], "sendToAll");
rig("state/arduinoboy-again", [STATE_LSDJ, STATE_MGB, STATE_NES, STATE_ARDUINOBOY], "sendToAll");
rig("state/divided-and-reordered", [gb(1, [lsdj("midiSync", 4)]), STATE_ARDUINOBOY, STATE_NES, STATE_MGB], "oneChannelPerInstance");
rig("state/mgb-alone", [STATE_MGB], "sendToAll");
// No system at all.
rig("empty", [], "sendToAll");
// mGB on either side of an LSDj, whose node the throw case makes throw.
rig("throw", [gb(1, [MGB]), gb(2, [lsdj("midiSync")]), gb(3, [MGB])], "sendToAll");
// What the restructuring stress case cycles through, with "empty".
rig("stress/lsdj-and-nes", [gb(1, [lsdj("midiSync")]), nes(2, [N8])], "sendToAll");
rig("stress/controller", [gb(1, [lsdj("midiMap")]), nes(2, [N8]), gb(3, [MGB])], "sendToAll", launchpad("system", 1));
rig("stress/mgb-by-channel", [gb(3, [MGB])], "oneChannelPerInstance");
rig("stress/controller-no-systems", [], "sendToAll", launchpad("system", 0));
// A controller on the first system, quantised to the bar, before and after a system is added behind it.
rig("controller-survives/one-cart", [gb(1, [lsdj("midiMap")])], "sendToAll", launchpad("system", 0));
rig("controller-survives/system-added", [gb(1, [lsdj("midiMap")]), gb(2, [MGB])], "sendToAll", launchpad("system", 0));

CASES.push(...RIG_CASES);

// A pack's audio inserts (GraphSystem.inserts), a ring modulator the consolefix pack's native half provides, as the
// store resolves them: the frequency a param, the rest the node's settings. Last in the list, so the cases above keep
// their places in the file.
const ringInsert = (kind: string, frequency: number): GraphInsert => ({
  kind,
  node: "rp.consolefix.ring",
  input: "in",
  output: "out",
  settings: {},
  params: { frequency },
});
const withInserts = (s: GraphSystem, ...inserts: GraphInsert[]): GraphSystem => ({ ...s, inserts });
CASES.push(
  { name: "insert/stereo", model: model([withInserts(gb(1, [MGB]), ringInsert("ring", 440))]) },
  {
    name: "insert/onePerInstance/multi4",
    model: model([withInserts(gb(1, []), ringInsert("ring", 440)), gb(2, [])], {
      routing: "onePerInstance",
      shape: { kind: "multi", channels: 4 },
    }),
  },
  {
    name: "insert/chained/stereo",
    model: model([withInserts(gb(1, []), ringInsert("ring-a", 440), ringInsert("ring-b", 30))]),
  },
);

// The fixture console's real cart (rp.consolefix.cart), which no shipped half registers (a registered cart would make
// every fixture system in the pure and native tiers drive one): this file commits it, so buildGraph's fan-out of a
// protocol node's `midi` and `bytes` to `cart-<id>` has a vehicle with no Mesen and no N8. The engine-graph binary
// plans the row and holds what the cart received to what the fixture system accepted, byte for byte
// (packages/native/test/engine-graph/BuildGraphGoldens.test.cpp).
const FIXTURE_CART_NODE = "rp.consolefix.cart";
commitContributions([
  { registry: realCartsRegistry, pkg: "consolefix", items: [{ platform: "fixture", cartNode: FIXTURE_CART_NODE }] },
] as never);
// Two trackfix ROMs' roles as the ROM provider attaches them (consolefix-midi, trackfix, trackfix-assets,
// trackfix-sync), the system role's config carrying the opt-out the platform names.
const fixtureSystem = (id: number, driveRealCart: boolean): GraphSystem => {
  const roles: RoleInstance[] = [
    { kind: "consolefix-midi", config: {} },
    { kind: "trackfix", config: {} },
    { kind: "trackfix-assets", config: {} },
    { kind: "trackfix-sync", config: {} },
  ];
  return {
    id,
    platform: "fixture",
    type: "rp.consolefix.tone",
    linkGroup: 0,
    exportMode: 0,
    resources: { rom: id },
    romName: `trackfix${id}.rpfix`,
    pipeline: protocolPipeline(roles),
    coreConfig: CONSOLEFIX_ROLE.schema.parse({ driveRealCart }) as Record<string, unknown>,
  };
};
// Slot 1 opts out and slot 2 does not, so the first-in-slot rule places cart-2. The driven run routes MIDI to both
// systems and plays the transport, so slot 2's consolefix-midi sends `midi` and its trackfix-sync sends `bytes`.
CASES.push({
  name: "fixture/real-cart",
  model: model([fixtureSystem(1, false), fixtureSystem(2, true)]),
});
// A lone fixture console split into its channels (the tap armed), and its pins on pairs, its protocol nodes feeding the
// fixture cart's node too: the split and the fan-out planned and run together on the real engine.
CASES.push(
  {
    name: "audio/lone-fixture/channelSplit/multi8",
    model: model([fixtureSystem(1, true)], { routing: "channelSplit", shape: { kind: "multi", channels: 8 } }),
  },
  {
    name: "audio/lone-fixture/pinSplit/perChannel",
    model: model([fixtureSystem(1, true)], { routing: "pinSplit", shape: { kind: "perChannel" } }),
  },
);

// ---- the file ------------------------------------------------------------------------------------------------------

interface GoldenCase {
  name: string;
  model: CaseModel;
  document: number;
  slots: number[];
  tapArm: TapArm | null;
}

/** What the recorder writes for CASES, laid out as build-graph.json is: each distinct document once, in the order the
 *  cases first build it, one to a line, then the cases, one to a line, each naming its document by index. */
function record(): string {
  const documents: string[] = [];
  const cases: GoldenCase[] = CASES.map(({ name, model }) => {
    const built = buildGraph(translate(model));
    const doc = canonicalJson(built.document);
    let index = documents.indexOf(doc);
    if (index < 0) index = documents.push(doc) - 1;
    return { name, model, document: index, slots: built.slots, tapArm: built.tapArm };
  });
  return `{"documents":[\n${documents.join(",\n")}\n],"cases":[\n${cases.map((c) => canonicalJson(c)).join(",\n")}\n]}\n`;
}

const goldens = golden as unknown as { documents: unknown[]; cases: GoldenCase[] };

test("the cases are named once each", () => {
  const names = CASES.map((c) => c.name);
  expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
});

test("the goldens are what buildGraph builds for every case, and nothing else", async () => {
  const recorded = record();
  if (tjs.env.RP_GOLDEN_UPDATE === "1") {
    await tjs.writeFile(GOLDEN_PATH, recorded);
    console.log(`# recorded ${CASES.length} cases into ${GOLDEN_PATH}`);
    return;
  }
  const want = JSON.parse(recorded) as typeof goldens;
  const at = (g: typeof goldens, name: string): string => {
    const c = g.cases.find((x) => x.name === name);
    return c ? canonicalJson([c, g.documents[c.document]]) : "";
  };
  // Each case by name, so a failure says which moved; then the whole, so a stray document fails too.
  const names = [...new Set([...want.cases.map((c) => c.name), ...goldens.cases.map((c) => c.name)])];
  expect(names.filter((n) => at(want, n) !== at(goldens, n))).toEqual([]);
  expect(canonicalJson(goldens)).toBe(canonicalJson(want));
});

test("every protocol node type, both controller targets and every routing mode are planned", () => {
  // What makes the file the CI check of buildGraph's per-role wiring on the engine: each of these is in some case, the
  // node a role's type places after its system (outNodeOf) among them.
  const types = new Set<string>();
  const targets = new Set<string>();
  const modes = new Set<string>();
  for (const c of CASES) {
    for (const s of c.model.systems)
      for (const r of s.pipeline) {
        types.add(`${r.node} on ${s.type}`);
        const out = outNodeOf(r.node);
        if (out !== undefined) types.add(`${out} on ${s.type}`);
      }
    if (c.model.controller) targets.add(c.model.controller.target);
    if (c.model.midiRouting) modes.add(c.model.midiRouting);
  }
  for (const t of [
    "rp.mgb.midi on rp.sameboy.gb",
    "rp.lsdj.sync on rp.sameboy.gb",
    "rp.lsdj.serial-out on rp.sameboy.gb",
    `rp.n8.midi-to-fifo on ${STUB_NES_NODE_TYPE}`,
    "rp.consolefix.midi on rp.consolefix.tone",
  ])
    expect(types.has(t), t).toBe(true);
  expect([...targets].sort()).toEqual(["midiOut", "system"]);
  expect([...modes].sort()).toEqual([...MIDI_ROUTING_VALUES].sort());
});

test("every wire runs forward in its document's node order, and none is a feedback wire", () => {
  // The engine orders nodes topologically, breaking ties by document order, and a feedback wire orders nothing. The rig of
  // packages/native/test/engine-graph/ProtocolNodes.test.cpp leaves out the cart's node and the audio nodes and runs
  // the script nodes in that order, which holds only while no wire runs backward into one of them: a future wire from
  // the mirror or an audio node into a script node would reorder production silently while the rig stayed green. No
  // document buildGraph builds holds a feedback wire (LSDj's decoder reads its Game Boy's serial out over a forward
  // one, in the same block), so one is refused here as a backward wire is, rather than passed over: a feedback wire
  // into a script node would hand it the last block's values, which nothing here would show.
  const refused: string[] = [];
  for (let d = 0; d < goldens.documents.length; d++) {
    const doc = goldens.documents[d] as { nodes: { id: string }[]; wires: { from: string; to: string; feedback?: boolean }[] };
    const index = (endpoint: string): number => doc.nodes.findIndex((n) => n.id === endpoint.split(".")[0]);
    for (const w of doc.wires) {
      const from = index(w.from);
      const to = index(w.to);
      if (w.feedback === true) refused.push(`document ${d}: ${w.from} -> ${w.to} is a feedback wire`);
      else if (from < 0 || to < 0 || from >= to) refused.push(`document ${d}: ${w.from} -> ${w.to} (${from} -> ${to})`);
    }
  }
  expect(refused).toEqual([]);
});

test("the fixture real cart is placed for the first system that drives it, and fed what feeds its system", () => {
  // Held by name, so the golden cannot be re-recorded into a document without the fan-out the C++ binary compares
  // byte for byte: slot 2's consolefix-midi and trackfix-sync reach cart-2 as they reach sys-2, and slot 1 (which opted
  // out) has no cart.
  const row = CASES.find((c) => c.name === "fixture/real-cart")!;
  const { document } = buildGraph(translate(row.model));
  expect(document.nodes.filter((n) => n.type === FIXTURE_CART_NODE).map((n) => n.id)).toEqual(["cart-2"]);
  const wired = (from: string, to: string) => document.wires.some((w) => w.from === from && w.to === to);
  expect(wired("sys-2/consolefix-midi.midi", "sys-2.midi")).toBe(true);
  expect(wired("sys-2/consolefix-midi.midi", "cart-2.midi")).toBe(true);
  expect(wired("sys-2/trackfix-sync.bytes", "sys-2.bytes")).toBe(true);
  expect(wired("sys-2/trackfix-sync.bytes", "cart-2.bytes")).toBe(true);
  expect(document.wires.some((w) => w.to.startsWith("cart-1"))).toBe(false);
});
