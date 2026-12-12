// risa's roles: the cart's half of what RetroPlug's role-registry, store-graph, sync-latency and planned-document tests
// hold on its own fixtures. A session boots a synthetic risa image and gets Mesen's role, the N8's, then risa's (and
// its sync role only when the ROM carries the host-sync marker), the pack's role set is the one its manifest names, its
// sync node is placed as that role's node, and a stored risa-sync config the store keeps reaches the node as settings
// it accepts. Moved from packages/retroplug/test/system-settings/registry-carts.test.ts, controller/
// sync-latency-carts.test.ts, graph/build-graph-role-goldens-carts.test.ts and systems/store-graph-carts.test.ts
// (part 6d-1). The images are the synthetic ones of ./fixtures.js (an idle loop, so Mesen boots them).
import { test, expect, bootSession, DirectGraph } from "retroplug-cli";
import { app, protocolNodes, stage } from "./rig.js";
import { risaRomBoot } from "./fixtures.js";

const s = bootSession();
const systems = s.project.systems;
const { RISA_SYNC_ROLE } = await app();
const [risaSyncNode] = await protocolNodes();

/** `risaRomBoot()` with the 2.3.0 host-sync marker in its header prefix, where the released ROMs carry it. */
function syncRomBoot(): Uint8Array {
  const rom = risaRomBoot();
  for (let i = 0; i < 7; i++) rom[16 + i] = "RISA230".charCodeAt(i);
  return rom;
}

/** Run `fn`, capturing every console.warn it makes instead of printing it: its result and the warnings, one line each.
 *  The console is put back however `fn` ends. */
function warned<T>(fn: () => T): { result: T; warnings: string[] } {
  const warnings: string[] = [];
  const warn = console.warn;
  console.warn = (...args: unknown[]) => warnings.push(args.map(String).join(" "));
  try {
    return { result: fn(), warnings };
  } finally {
    console.warn = warn;
  }
}

/** The kinds of the roles of system `id`, in the order `view()` lists them. */
function kindsOf(id: number): string[] {
  return systems.view().find((v) => v.id === id)!.roles.map((r) => r.kind);
}

test("the pack's roles are risa, risa-assets, risa-sync", async () => {
  const roles = (await app()).default.roles as { kind: string }[];
  expect(roles.map((r) => r.kind)).toEqual(["risa", "risa-assets", "risa-sync"]);
});

test("each of risa's roles registers with category feature", async () => {
  // The category is what the graph and the settings read to tell a core's config role from a cart's feature role.
  const roles = (await app()).default.roles as { kind: string; category: string }[];
  expect(roles.map((r) => [r.kind, r.category])).toEqual([
    ["risa", "feature"],
    ["risa-assets", "feature"],
    ["risa-sync", "feature"],
  ]);
});

test("a risa image's roles are Mesen's, the N8's, then risa's, and risa-sync only with the marker", () => {
  const plain = systems.addSystem(stage(s, "roles.nes", risaRomBoot()));
  expect(plain != null).toBe(true);
  expect(kindsOf(plain!)).toEqual(["mesen", "nes-n8-midi", "risa", "risa-assets"]);
  systems.removeSystem(plain!);

  const marked = systems.addSystem(stage(s, "roles-sync.nes", syncRomBoot()));
  expect(marked != null).toBe(true);
  expect(kindsOf(marked!)).toEqual(["mesen", "nes-n8-midi", "risa", "risa-assets", "risa-sync"]);
  systems.removeSystem(marked!);
});

test("risa-sync declares no host-latency hook", () => {
  // risa's sync role: no host-locked playback, so nothing to compensate.
  expect(RISA_SYNC_ROLE.kind).toBe("risa-sync");
  expect(RISA_SYNC_ROLE.hostLatencyMs).toBe(undefined);
});

test("setPipeline places risa-sync as its node, leaving nothing out", () => {
  const graph = new DirectGraph(s.backend, s.project.graph);
  const id = 41;
  const spec = {
    romPath: stage(s, "pipeline.nes", syncRomBoot()),
    platform: "nes",
    core: "mesen",
    embeddedRom: "",
    savPath: null,
    statePath: null,
  };
  expect(graph.add(spec, id)).toBeTruthy();
  try {
    const left: unknown[] = [];
    expect(graph.setPipeline(id, [{ kind: "risa-sync", config: {} }], (r) => left.push(r))).toBe(true);
    expect(left).toEqual([]);
    expect(graph.setPipeline(id, [])).toBe(true);
  } finally {
    expect(graph.remove(id)).toBeTruthy();
  }
});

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

test("whatever a loaded project stores for risa-sync, its node is handed settings it accepts", () => {
  // What a load's repair rests on: the role's schema, and the fallback when it refuses, yield settings the node's
  // strict schema takes. A refused document makes `adopt` answer null, which is the first check. `systemCount()` is a
  // second witness, independent of the store: the engine plans the document the system's graph yields, and a refused
  // one leaves it on the last one it planned (after the previous removal, none). The role's node placed by type is the
  // shell's, held by store-graph.test.ts.
  const path = stage(s, "adversarial.nes", risaRomBoot());
  for (const config of ADVERSARIAL) {
    const what = `risa-sync ${JSON.stringify(config)}`;
    const roles = [{ kind: "risa-sync", config: config as Record<string, unknown> }];
    const id = warned(() => systems.adopt({ romPath: path, roles })).result;
    expect(id !== null, what).toBe(true);
    s.audio.renderAudio(20);
    const role = systems.view().find((v) => v.id === id)?.roles.find((r) => r.kind === "risa-sync");
    expect(role !== undefined, what).toBe(true);
    expect(risaSyncNode.parseSettings(role!.config), what).toEqual(role!.config);
    expect(s.audio.systemCount(), what).toBe(1);
    systems.removeSystem(id!);
    s.audio.renderAudio(20);
    expect(s.audio.systemCount(), what).toBe(0);
  }
});
