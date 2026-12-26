// A pack's audio inserts (docs/downloadable-packs-part3-design.md): committed to the live registry beside the protocol
// tables, each held to the native descriptor the host's trial load read.
import { test, expect } from "@retroplug/testing";
import { loadPacks, packStatus, APP_BUILDERS } from "../../src/packs/loadPacks";
import type { PackHost, PackInfo, PackInserts } from "../../src/packs/packHost";
import { insertOf } from "../../src/contributions/insertRegistries";
import { protocolPackInfo } from "./insertFixtures";

const STEREO = { count: 2, layout: "stereo" };

/** The descriptor shape the host hands over: a stereo in and out and one float param, as consolefix's ring has. */
function ringDescriptor(over: { ports?: unknown[]; params?: unknown[] } = {}) {
  return {
    id: "rp.fx.ring", version: "1.0.0", name: "Ring", category: "script", requires: { heap: false, threads: false },
    ports: over.ports ?? [
      { id: "in", dir: "in", kind: "audio", channels: STEREO },
      { id: "out", dir: "out", kind: "audio", channels: STEREO },
    ],
    params: over.params ?? [{ id: "frequency", name: "Frequency", type: "float", min: 0, max: 1000, default: 30 }],
    settings: { type: "object" },
  };
}

function insertPack(id: string, kind: string, over: Record<string, unknown> = {},
                    descriptor: unknown = ringDescriptor(), extra: Partial<PackInfo> = {}): PackInfo {
  const inserts = { [kind]: { node: "rp.fx.ring", input: "in", output: "out", params: ["frequency"],
    descriptor, ...over } } as unknown as PackInserts;
  return { id, version: "1.0.0", halves: ["app"], provides: { platforms: [], nodeTypes: ["rp.fx.ring"], roles: [kind] },
    requires: { packs: [], platforms: [] }, inserts, ...extra };
}

/** Load `packs` through a host serving each pack's halves from `modules[id][half]`; a pack with none gets an app half
 *  exporting the roles its manifest provides. Returns the refusals by pack id. */
async function load(packs: PackInfo[], modules: Record<string, Record<string, unknown>> = {}) {
  const refused: Record<string, string> = {};
  const host: PackHost = {
    list: () => packs,
    importHalf: async (id, half) => {
      const given = modules[id]?.[half];
      if (given !== undefined) return { default: given };
      const roles = packs.find((p) => p.id === id)?.provides.roles ?? [];
      return { default: half === "app"
        ? { roles: roles.map((kind) => ({ kind, category: "feature", schema: { parse: () => ({}) } })) } : {} };
    },
    refuse: (id, reason) => { refused[id] = reason; } };
  await loadPacks(host, APP_BUILDERS);
  return refused;
}

test("a valid insert commits and is readable by kind", async () => {
  const refused = await load([insertPack("ins-ok", "ins-ok-kind", { enable: "enabled" })]);
  expect(refused).toEqual({});
  expect(insertOf("ins-ok-kind")).toEqual({ kind: "ins-ok-kind", node: "rp.fx.ring", input: "in", output: "out",
    enable: "enabled", params: ["frequency"] });
  expect(insertOf("ins-nothing")).toBe(undefined);
  expect(packStatus().refused["ins-ok"]).toBe(undefined);
});

const cases: [string, string, Record<string, unknown>, unknown, string][] = [
  ["a mono port","ins-mono", {}, ringDescriptor({ ports: [
    { id: "in", dir: "in", kind: "audio", channels: { count: 1, layout: "mono" } },
    { id: "out", dir: "out", kind: "audio", channels: STEREO }] }),
   "its insert ins-mono-kind's input in is not a stereo port"],
  ["a wrong direction","ins-dir", { input: "out" }, ringDescriptor(),
   "its insert ins-dir-kind's input out is not an input port"],
  ["a wrong port kind","ins-ev", {}, ringDescriptor({ ports: [
    { id: "in", dir: "in", kind: "events" }, { id: "out", dir: "out", kind: "audio", channels: STEREO }] }),
   "its insert ins-ev-kind's input in is not an audio port"],
  ["a missing port","ins-miss", { output: "nope" }, ringDescriptor(),
   "its insert ins-miss-kind's output nope is not a port of its node"],
  ["a param its node lacks","ins-param", { params: ["frequency", "depth"] }, ringDescriptor(),
   "its insert ins-param-kind's param depth is not a param of its node rp.fx.ring"],
  ["an empty enable", "ins-en", { enable: "" }, ringDescriptor(),
   "its insert ins-en-kind's enable is not a non-empty string"],
  ["no descriptor","ins-nod", {}, null,
   "its insert ins-nod-kind's node rp.fx.ring has no descriptor with a ports list (the host did not load it)"],
];

for (const [name, id, over, descriptor, reason] of cases) {
  test(`an insert with ${name} is refused with the pack and kind named`, async () => {
    const refused = await load([insertPack(id, `${id}-kind`, over, descriptor)]);
    expect(refused[id]).toBe(reason);
    expect(insertOf(`${id}-kind`)).toBe(undefined);
  });
}

test("an insert whose kind is a protocol role is refused", async () => {
  const proto = protocolPackInfo("ins-both");
  const info: PackInfo = { ...proto.info, inserts: insertPack("x", "ins-both").inserts };
  const refused = await load([info], { "ins-both": proto.modules });
  expect(refused["ins-both"]).toBe("the pack ins-both's insert ins-both is also a protocol role of ins-both: " +
    "a role kind is placed as one node");
  expect(insertOf("ins-both")).toBe(undefined);
});

// An honest pack provides its insert kind as an app role, so the app roles table refuses a second owner of the kind
// before the insert table's rule is reached (the honest pair below). To hold the insert table's own rule across packs
// these cases use a pack that declares the insert without providing the role, which native's manifest rules refuse
// anyway: the table does not lean on that.
const bare = (id: string, kind: string): PackInfo =>
  insertPack(id, kind, {}, ringDescriptor(), { halves: [], provides: { platforms: [], nodeTypes: [], roles: [] } });

test("a protocol role of a later pack clashing with an earlier pack's insert kind is refused", async () => {
  expect(await load([bare("ins-first", "ins-clash-a")])).toEqual({});
  const proto = protocolPackInfo("ins-clash-a");
  const refused = await load([{ ...proto.info, id: "ins-proto-a" }], { "ins-proto-a": proto.modules });
  expect(refused["ins-proto-a"]).toBe("the pack ins-first's insert ins-clash-a is also a protocol role of " +
    "ins-proto-a: a role kind is placed as one node");
  expect(insertOf("ins-clash-a")?.node).toBe("rp.fx.ring");
});

test("an insert kind clashing with an earlier pack's protocol role is refused", async () => {
  const proto = protocolPackInfo("ins-clash-b");
  expect(await load([{ ...proto.info, id: "ins-proto-b" }], { "ins-proto-b": proto.modules })).toEqual({});
  const refused = await load([bare("ins-second", "ins-clash-b")]);
  expect(refused["ins-second"]).toBe("the pack ins-second's insert ins-clash-b is also a protocol role of " +
    "ins-proto-b: a role kind is placed as one node");
  expect(insertOf("ins-clash-b")).toBe(undefined);
});

test("an honest insert pack clashing with another pack's role is refused by the app roles table first", async () => {
  const proto = protocolPackInfo("ins-clash-c");
  expect(await load([{ ...proto.info, id: "ins-proto-c" }], { "ins-proto-c": proto.modules })).toEqual({});
  const refused = await load([insertPack("ins-third", "ins-clash-c")]);
  expect(refused["ins-third"]).toBe("the app's roles declare the role kind ins-clash-c twice");
});

test("two packs declaring one insert kind: the second is refused", async () => {
  const refused = await load([bare("ins-a", "ins-shared"), bare("ins-b", "ins-shared")]);
  expect(refused["ins-a"]).toBe(undefined);
  expect(refused["ins-b"]).toBe("two packs declare the insert ins-shared: ins-a and ins-b");
  expect(insertOf("ins-shared")?.node).toBe("rp.fx.ring");
});
