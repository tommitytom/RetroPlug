// An audio insert role in the store (docs/downloadable-packs-part3-design.md): enabling it publishes a document that
// carries `sys-<id>/<kind>`, a move of a param field while it is placed is one setParam on that node and no document,
// and the same edit while it is not placed sets and publishes nothing.
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { SystemsStore } from "../../src/systemsStore";
import { RoleRegistry } from "@retroplug/core/systemRoles";
import { ProjectStore } from "../../src/projectStore";
import { RecentStore } from "../../src/recentStore";
import type { GraphDocument } from "@retroplug/core/graphDocument";
import { commitContributions } from "../../src/contributions/registry";
import { audioInsertsRegistry } from "../../src/contributions/insertRegistries";
import { registerCoreRoles } from "../_coreRoles";
import { gbRom } from "./fixtures";

const KIND = "store-ring";

commitContributions([
  {
    registry: audioInsertsRegistry,
    pkg: "store-ring-pack",
    items: [{ kind: KIND, node: "rp.fx.ring", input: "in", output: "out", enable: "enabled", params: ["frequency"] }],
  },
]);

function newStore() {
  const be = new MockBackend("/cfg");
  const reg = new RoleRegistry();
  registerCoreRoles(reg);
  reg.registerRole({
    kind: KIND,
    category: "feature",
    schema: {
      parse: (raw: unknown) => {
        const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
        return {
          enabled: o.enabled === true,
          frequency: typeof o.frequency === "number" ? o.frequency : 30,
          label: typeof o.label === "string" ? o.label : "",
        };
      },
    },
  });
  be.seed("/roms/g.gb", gbRom());
  const store = new SystemsStore(be, undefined, reg);
  const id = store.adopt({
    romPath: "/roms/g.gb",
    core: "sameboy",
    roles: [
      { kind: "sameboy", config: {} },
      { kind: KIND, config: { enabled: false, frequency: 30, label: "" } },
    ],
  });
  if (id == null) throw new Error("the system did not build");
  return { be, store, id };
}

test("a disabled insert places no node, and a param edit then sets and publishes nothing", () => {
  const { be, store, id } = newStore();
  const docs = be.graphRequests.length;
  expect(be.graphNode(`sys-${id}/${KIND}`)).toBe(undefined);
  expect(store.setRoleConfig(id, KIND, { frequency: 400 })).toBeTruthy();
  expect(be.paramCalls.filter((c) => c.nodeId.endsWith(`/${KIND}`))).toEqual([]);
  expect(be.graphRequests.length).toBe(docs);
});

test("enabling publishes the node with its params; a param edit while enabled is one setParam and no document", () => {
  const { be, store, id } = newStore();
  expect(store.setRoleConfig(id, KIND, { enabled: true, frequency: 200 })).toBeTruthy();
  const node = be.graphNode(`sys-${id}/${KIND}`);
  expect(node?.type).toBe("rp.fx.ring");
  expect(node?.params).toEqual({ frequency: 200 });
  expect(node?.settings).toEqual({ enabled: true, label: "" });

  const docs = be.graphRequests.length;
  expect(store.setRoleConfig(id, KIND, { frequency: 500 })).toBeTruthy();
  expect(be.graphRequests.length).toBe(docs);
  expect(be.paramCalls.filter((c) => c.nodeId === `sys-${id}/${KIND}`)).toEqual([
    { nodeId: `sys-${id}/${KIND}`, paramId: "frequency", value: 500 },
  ]);

  // The next document, whatever publishes it, carries the live value.
  expect(store.setRoleConfig(id, KIND, { label: "x" })).toBeTruthy();
  expect(be.graphRequests.length).toBe(docs + 1);
  expect(be.graphNode(`sys-${id}/${KIND}`)?.params).toEqual({ frequency: 500 });
});

test("disabling takes the node out of the document", () => {
  const { be, store, id } = newStore();
  store.setRoleConfig(id, KIND, { enabled: true });
  expect(be.graphNode(`sys-${id}/${KIND}`)).toBeTruthy();
  store.setRoleConfig(id, KIND, { enabled: false });
  expect(be.graphNode(`sys-${id}/${KIND}`)).toBe(undefined);
});

test("an insert whose node type the engine lacks is left out, the system stays and the document is sent again", () => {
  const be = new MockBackend("/cfg");
  be.seed("/roms/g.gb", gbRom());
  const reg = new RoleRegistry();
  registerCoreRoles(reg);
  reg.registerRole({ kind: KIND, category: "feature", schema: { parse: (raw: unknown) => ({ ...(raw as object) }) } });
  const project = new ProjectStore(be, new RecentStore(be), reg);
  const setGraph = be.setGraph.bind(be);
  be.setGraph = (request) => {
    const node = (JSON.parse(request.document) as GraphDocument).nodes.find((n) => n.id.endsWith(`/${KIND}`));
    if (!node) return setGraph(request);
    be.graphRequests.push(request);
    return { ok: false, errors: [{ nodeId: node.id, port: "", code: "unknown-type", message: "no such node" }] };
  };
  const id = project.systems.adopt({
    romPath: "/roms/g.gb",
    core: "sameboy",
    roles: [
      { kind: "sameboy", config: {} },
      { kind: KIND, config: { enabled: true, frequency: 30 } },
    ],
  });
  if (id == null) throw new Error("the system did not build");
  expect(be.graphRequests.some((r) => r.document.includes(`/${KIND}`)), "the insert was tried").toBe(true);
  expect(be.graphNode(`sys-${id}`) !== undefined, "the system stays").toBe(true);
  expect(be.graphNode(`sys-${id}/${KIND}`)).toBe(undefined);
  expect(project.systems.view().find((v) => v.id === id)!.placed.includes(KIND)).toBe(false);
});
