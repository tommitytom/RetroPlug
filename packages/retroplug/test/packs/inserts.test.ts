// A pack's audio inserts (docs/downloadable-packs-part3c-plan.md): committed to the live registry beside the protocol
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

function insertPack(id: string, kind: string, over: Record<string, unknown> = {}, descriptor: unknown = ringDescriptor(),
                    extra: Partial<PackInfo> = {}): PackInfo {
  const inserts = { [kind]: { node: "rp.fx.ring", input: "in", output: "out", params: ["frequency"],
    descriptor, ...over } } as unknown as PackInserts;
  return { id, version: "1.0.0", halves: [], provides: { platforms: [], nodeTypes: [], roles: [] },
    requires: { packs: [], platforms: [] }, inserts, ...extra };
}

async function load(packs: PackInfo[], modules: Record<string, unknown> = {}) {
  const refused: Record<string, string> = {};
  const host: PackHost = { list: () => packs, importHalf: async (_id, half) => ({ default: modules[half] ?? {} }),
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
  ["mono port", "ins-mono", {}, ringDescriptor({ ports: [
    { id: "in", dir: "in", kind: "audio", channels: { count: 1, layout: "mono" } },
    { id: "out", dir: "out", kind: "audio", channels: STEREO }] }),
   "its insert ins-mono-kind's input in is not a stereo port"],
  ["wrong direction", "ins-dir", { input: "out" }, ringDescriptor(),
   "its insert ins-dir-kind's input out is not an input port"],
  ["wrong kind", "ins-ev", {}, ringDescriptor({ ports: [
    { id: "in", dir: "in", kind: "events" }, { id: "out", dir: "out", kind: "audio", channels: STEREO }] }),
   "its insert ins-ev-kind's input in is not an audio port"],
  ["missing port", "ins-miss", { output: "nope" }, ringDescriptor(),
   "its insert ins-miss-kind's output nope is not a port of its node"],
  ["lacking param", "ins-param", { params: ["frequency", "depth"] }, ringDescriptor(),
   "its insert ins-param-kind's param depth is not a param of its node rp.fx.ring"],
  ["empty enable", "ins-en", { enable: "" }, ringDescriptor(), "its insert ins-en-kind's enable is not a non-empty string"],
  ["no descriptor", "ins-nod", {}, null,
   "its insert ins-nod-kind's node rp.fx.ring has no descriptor with a ports list (the host did not load it)"],
];

for (const [name, id, over, descriptor, reason] of cases) {
  test(`an insert with a ${name} is refused with the pack and kind named`, async () => {
    const refused = await load([insertPack(id, `${id}-kind`, over, descriptor)]);
    expect(refused[id]).toBe(reason);
    expect(insertOf(`${id}-kind`)).toBe(undefined);
  });
}

test("an insert whose kind is a protocol role is refused", async () => {
  const proto = protocolPackInfo("ins-both");
  const info: PackInfo = { ...proto.info, inserts: insertPack("x", "ins-both").inserts };
  const refused = await load([info], proto.modules);
  expect(refused["ins-both"]).toBe("the pack ins-both's insert ins-both is also a protocol role of ins-both: " +
    "a role kind is placed as one node");
  expect(insertOf("ins-both")).toBe(undefined);
});

test("two packs declaring one insert kind: the second is refused", async () => {
  const refused = await load([insertPack("ins-a", "ins-shared"), insertPack("ins-b", "ins-shared")]);
  expect(refused["ins-a"]).toBe(undefined);
  expect(refused["ins-b"]).toBe("two packs declare the insert ins-shared: ins-a and ins-b");
  expect(insertOf("ins-shared")?.node).toBe("rp.fx.ring");
});
