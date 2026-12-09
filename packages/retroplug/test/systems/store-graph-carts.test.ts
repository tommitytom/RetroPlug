// The carts' half of what a loaded project hands a protocol role's node (systems/store-graph.test.ts holds the shell's,
// over LSDj, mGB, NES and the fixtures): risa's and smsggdj's sync roles, whatever a stored config of theirs holds,
// reach their node as settings its strict schema takes, and the document the planner would see has no refusal. Their
// subjects are the carts' own roles, so they stay with the carts.
import { cartProtocolNodes } from "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { ProjectStore } from "../../src/projectStore";
import { RecentStore } from "../../src/recentStore";
import { buildAppRegistry } from "../../src/appHost";
import type { GraphDocument } from "@retroplug/core/graphDocument";
import { roleNodes as roleNodesTable } from "../../src/graph/protocolNodes";
import type { DefinedNode } from "@retroplug/core/defineNode";
import { SCRIPT_NODES_GLOBAL } from "@retroplug/core/register";
// The production bundle's entry point: importing it registers its node types on SCRIPT_NODES_GLOBAL, as it does in each
// of the script host's contexts.
import "../../src/script/bundle";
import { warned } from "../_warnings";
import { nesRom } from "./fixtures";
import { smsggdjRom } from "./cartFixtures";

function project() {
  const be = new MockBackend("/cfg");
  be.seed("/roms/c.nes", nesRom());
  const p = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  return { be, p, sys: p.systems };
}

// The production bundle's node types (the routing and N8 nodes a document carries beside the sync node), and the carts'
// protocol modules' nodes, which a script host registers for them as a pack's protocol half once no product's bundle
// carries them.
const SCRIPT_NODES = new Map(
  [...((globalThis as Record<string, unknown>)[SCRIPT_NODES_GLOBAL] as DefinedNode<any>[]), ...cartProtocolNodes].map(
    (d) => [d.id, d],
  ),
);
// The C++ node types buildGraph places. A type in neither this nor the bundle is one the engine registers nowhere.
const NATIVE_TYPES = new Set([
  "rp.host.midi-in", "rp.host.midi-out", "rp.host.audio-out", "rp.core.split", "rp.core.add",
  "rp.launchpad.surface-in", "rp.launchpad.surface-out", "rp.n8.nes",
  "rp.sameboy.gb", "rp.mesen.nes", "rp.mesen.gba", "rp.mesen.sms",
]);

// What the engine's planner would refuse `doc` for, of the refusals a document TS builds can earn it: a node id used
// twice (node-id), a type nothing registers (unknown-type), a script node's settings its type refuses
// (settings-invalid), and a second producer wired into one input (input-taken). Any of them refuses the whole
// document. Empty when none applies. It fails closed: a type it does not know is a refusal, not a pass.
function refusals(doc: GraphDocument): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const n of doc.nodes) {
    if (ids.has(n.id)) out.push(`node-id ${n.id}`);
    ids.add(n.id);
    const def = SCRIPT_NODES.get(n.type);
    if (!def) {
      if (!NATIVE_TYPES.has(n.type)) out.push(`unknown-type ${n.id}`);
      continue;
    }
    try {
      def.parseSettings(n.settings);
    } catch (e) {
      out.push(`settings-invalid ${n.id}: ${String(e)}`);
    }
  }
  const fed = new Set<string>();
  for (const w of doc.wires) {
    if (fed.has(w.to)) out.push(`input-taken ${w.to}`);
    fed.add(w.to);
  }
  return out;
}

// Stored configs a load can hand a protocol role: every field missing, unknown enum values, integers out of range or
// not whole, wrong types, nulls, nested values, a key no schema reads, and not an object at all.
const ADVERSARIAL: unknown[] = [
  {},
  { mode: "midiSyncTurbo", machine: "md" },
  { tempoDivisor: 99 },
  { tempoDivisor: -3 },
  { tempoDivisor: 2.5 },
  { tempoDivisor: Number.NaN },
  { mode: 7, tempoDivisor: "4", autoStart: "yes", machine: 1 },
  { mode: null, tempoDivisor: null, autoStart: null, machine: null },
  { mode: ["midiOut"], tempoDivisor: { n: 2 }, machine: { gg: true } },
  { mode: "midiOut", machine: "gg", futureKnob: 3 },
  [],
];

test("whatever a loaded project stores for a cart's sync role, its node is handed settings it accepts", () => {
  // What a load's repair rests on: each role's schema, and the fallback when it refuses, yield settings its node's
  // strict schema takes, for each of the carts' kinds with a protocol node.
  const { be, sys } = project();
  be.seed("/roms/smsggdj.sms", smsggdjRom());
  const carts: Record<string, { romPath?: string; embeddedRom?: string }> = {
    "risa-sync": { romPath: "/roms/c.nes" },
    "sms-sync": { romPath: "/roms/smsggdj.sms" },
  };
  for (const kind of Object.keys(carts)) expect(roleNodesTable()[kind] !== undefined, kind).toBe(true);
  for (const [kind, cart] of Object.entries(carts)) {
    for (const config of ADVERSARIAL) {
      const what = `${kind} ${JSON.stringify(config)}`;
      const roles = [{ kind, config: config as Record<string, unknown> }];
      const id = warned(() => sys.adopt({ ...cart, roles })).result;
      expect(id !== null, what).toBe(true);
      const node = be.graphNode(`sys-${id}/${kind}`);
      expect(node?.type, what).toBe(roleNodesTable()[kind]);
      expect(refusals(be.lastDocument()!), what).toEqual([]);
      sys.removeSystem(id!);
    }
  }
});
