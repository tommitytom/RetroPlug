// The plugin's control-plane bundle, exercised the way the DPF plugin will: import it (composing the
// stores + defining the __rp_* globals; the script nodes are in the bundle the engine embeds), then drive
// project I/O through those globals. Proves the bundle boots, autoloads a real .rplg (reaper's seed path), plays through
// the script nodes, and round-trips a base64 state chunk (DPF getState/setState).
import { test, expect } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { RecentStore } from "../src/recentStore";
import { ProjectStore } from "../src/projectStore";
import { buildAppRegistry } from "../src/appHost";
import { createAudioDriver } from "../src/audioDriver";
import "../src/pluginControlPlane"; // side-effect: compose the control plane + define the __rp_* globals
import { b64encode, b64decode } from "../src/base64";
import { lsdjRom } from "../test/systems/fixtures";
import type { AppStores } from "../src/appStores";

declare const __CONFIG_DIR__: string;

const g = globalThis as Record<string, unknown>;

const CHORD: number[][] = [
  [0x90, 60, 100],
  [0x91, 64, 100],
  [0x92, 67, 100],
];

const rms = (a: Float32Array): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * a[i];
  return a.length ? Math.sqrt(s / a.length) : 0;
};

test("the control-plane bundle composes and exposes the __rp_* globals", () => {
  expect(g.__rp_ready).toBeTruthy(); // composed
  expect(typeof g.__rp_loadProjectPath).toBe("function");
  expect(typeof g.__rp_loadProjectB64).toBe("function");
  expect(typeof g.__rp_saveProjectB64).toBe("function");
  expect(typeof g.__rp_loadPackNow).toBe("function"); // the live load's bridge
});

test("autoload an mGB .rplg.zip → the kernel plays it; base64 getState/setState round-trips", () => {
  // Author an mGB `.rplg.zip` (export = PKZIP) to disk with a throwaway store, then clear it from the
  // shared native engine so the control plane loads into an empty backend (like a fresh plugin instance).
  // __rp_loadProjectPath routes through load(), which picks the zip path by the `.rplg.zip` extension.
  const author = new ProjectStore(createRealBackend(), new RecentStore(createRealBackend()), buildAppRegistry());
  const rplg = __CONFIG_DIR__ + "/cp_mgb.rplg.zip";
  author.systems.loadEmbedded("mgb");
  expect(author.export(rplg)).toBeTruthy();
  author.newProject(); // remove the author's system from the shared native engine

  // Autoload through the control-plane global (reaper's RETROPLUG_AUTOLOAD_PROJECT path).
  const loadPath = g.__rp_loadProjectPath as (p: string) => boolean;
  expect(loadPath(rplg)).toBeTruthy();

  // The load published the graph, its protocol nodes in it; drive audio.
  const audio = createAudioDriver();
  audio.renderAudio(1500); // warm up: GB boot + mGB firmware init
  const idle = rms(audio.renderAudio(500));
  CHORD.forEach((m) => audio.stageMidiIn(m));
  const playing = rms(audio.renderAudio(1500));
  console.log(`[plugin-controlplane] idle=${idle.toFixed(5)} playing=${playing.toFixed(5)}`);
  expect(idle < 0.01).toBeTruthy();
  expect(playing > 0.001).toBeTruthy();
  expect(playing > idle).toBeTruthy(); // the autoloaded project plays through the control-plane path

  // DPF getState → setState("") → setState(chunk) round-trip.
  const saveB64 = g.__rp_saveProjectB64 as () => string;
  const loadB64 = g.__rp_loadProjectB64 as (b: string) => boolean;
  const chunk = saveB64();
  expect(chunk.length > 0).toBeTruthy();
  expect(loadB64("")).toBeTruthy(); // reset to empty
  expect(loadB64(chunk)).toBeTruthy(); // restore from the chunk
});

test("the latency the plugin reports follows the lsdj-sync its pipeline places: one left out adds none", () => {
  // LSDj in a host-clocked sync mode reports a fixed latency for the host's PDC. On an mGB cart whose project stored
  // lsdj-sync, the store places mgb (the role the ROM calls for) and leaves lsdj-sync out: it runs nothing, so it
  // shifts nothing, and a reported latency would only move the cart off the grid.
  const be = createRealBackend();
  const lsdj = __CONFIG_DIR__ + "/cp_latency_lsdj.gb";
  expect(be.writeFile(lsdj, lsdjRom())).toBeTruthy();
  const project = (name: string, system: Record<string, unknown>): string => {
    const path = __CONFIG_DIR__ + "/" + name;
    const roles = [{ kind: "sameboy", config: {} }, { kind: "lsdj-sync", config: { mode: "midiSync" } }];
    const doc = { schemaVersion: "4", settings: {}, systems: [{ platform: "gb", core: "sameboy", ...system, roles }] };
    expect(be.writeFile(path, new TextEncoder().encode(JSON.stringify(doc)))).toBeTruthy();
    return path;
  };
  const loadPath = g.__rp_loadProjectPath as (p: string) => boolean;
  const latency = g.__rp_syncLatencyMs as () => string;
  expect(loadPath(project("cp_latency_placed.rplg", { romPath: lsdj }))).toBeTruthy();
  expect(latency()).toBe("33"); // an LSDj cart in MIDI sync: its lsdj-sync is placed
  expect(loadPath(project("cp_latency_left_out.rplg", { embeddedRom: "mgb" }))).toBeTruthy();
  expect(latency()).toBe("0");
  (g.__rp_newProject as () => void)(); // the cores go, so nothing later in this host emulates them
});

test("a render listed for a system leaves the list when the plugin's own wiring removes that system", () => {
  // composeAppStores prunes the render list and notifies the editor on a systems change, and the control plane adds its
  // own observer (the watched ROMs) to the same signal: it must replace neither, and the editor hears it once.
  const ns = (globalThis as Record<symbol, unknown>)[Symbol.for("plugin")] as {
    stores: AppStores;
    setUiNotify: (fn: ((channel: string) => void) | null) => void;
  };
  const stores = ns.stores;
  const heard: string[] = [];
  ns.setUiNotify((channel) => void heard.push(channel));
  const backend = stores.backend as { engineRun: unknown };
  const real = backend.engineRun;
  backend.engineRun = () => {
    throw new Error("no engine in this test"); // a submission that cannot be made is listed as an error, at once
  };
  try {
    stores.project.systems.loadEmbedded("mgb");
    const systemId = stores.project.systems.view()[0].id;
    stores.renders.start(systemId, {});
    expect(stores.renders.list().map((r) => r.systemId)).toEqual([systemId]); // its system has a tile: kept
    heard.length = 0;
    stores.project.newProject(); // the system goes, through the signal the control plane observes
    expect(stores.renders.list().length).toBe(0);
    expect(heard.filter((c) => c === "systems").length).toBe(1);
  } finally {
    ns.setUiNotify(null);
    backend.engineRun = real;
  }
});

test("getState after opening a project with a placeholder writes it back, and its slot keeps the DAW's lanes", () => {
  // docs/downloadable-packs-m3-design.md sections 1 and 3: the DPF state chunk goes through the same save path, so a
  // DAW save keeps a system whose pack is missing (no package provides the platform below); and the placeholder holds
  // slot 0, so the mGB after it keeps slot 1's automation lanes, as it has where the pack is loaded.
  const be = createRealBackend();
  const held = {
    platform: "m3-plugin-missing",
    core: "m3-plugin-core",
    romPath: "/nowhere/song.m3p",
    futureField: [1, 2],
  };
  const doc = {
    schemaVersion: "4",
    settings: { midiRouting: "midiChannelToInstance" },
    systems: [held, { platform: "gb", core: "sameboy", embeddedRom: "mgb" }],
  };
  const chunk = be.zip([
    { name: "project.json", bytes: new TextEncoder().encode(JSON.stringify(doc)) },
    { name: "systems/0/sram", bytes: new Uint8Array([5, 4, 3, 2, 1]) },
  ])!;
  const loadB64 = g.__rp_loadProjectB64 as (b: string) => boolean;
  const saveB64 = g.__rp_saveProjectB64 as () => string;
  expect(loadB64(b64encode(chunk))).toBeTruthy();
  const lanes = JSON.parse((g.__rp_parameterMapJson as () => string)()) as { slot: number; channel: number }[];
  expect(lanes.length > 0).toBe(true);
  expect(lanes.every((l) => l.slot >= 160 && l.slot < 320 && l.channel === 1)).toBe(true); // CC_SLOTS_PER_SYSTEM
  const entries = be.unzip(b64decode(saveB64()))!;
  const project = JSON.parse(new TextDecoder().decode(entries.find((e) => e.name === "project.json")!.bytes)) as {
    systems: unknown[];
  };
  expect(project.systems[0]).toEqual(held);
  expect(entries.find((e) => e.name === "systems/0/sram")?.bytes).toEqual(new Uint8Array([5, 4, 3, 2, 1]));
  (g.__rp_newProject as () => void)();
});

// retroplug-sdl --perf-defaults: the host calls this global once the control plane is up. It reaches the one graph the
// stores (and the editor, on the same context) publish through. This case stays LAST in the file: turning the defaults
// on latches the graph's `everOn` flag for the rest of the context, so a case after it would run on a latched graph.
test("__rp_setPerfDefaults turns the control plane's graph to the host's performance defaults and back", () => {
  const ns = (globalThis as Record<symbol, unknown>)[Symbol.for("plugin")] as { stores: AppStores };
  const set = g.__rp_setPerfDefaults as (on: string) => string;
  expect(typeof set).toBe("function");
  expect(set("1")).toBe("true");
  expect(ns.stores.project.graph.perfDefaults).toBe(true);
  expect(set("0")).toBe("true");
  expect(ns.stores.project.graph.perfDefaults).toBe(false);
});
