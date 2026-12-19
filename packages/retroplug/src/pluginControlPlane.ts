// The plugin's control-plane bundle: the Phase-0 composition root (the stores), packaged for
// a host to eval once at construct. It runs in the plugin's txiki QuickJS context (the same
// __rpcSend-bound namespace the test host uses), composing ProjectStore/SystemsStore over the real
// Backend (the script nodes are in the bundle every Engine embeds, placed by the graph the project
// publishes), then exposing a tiny C++→JS surface for project I/O:
//
//   __rp_loadProjectPath(path)  — autoload a `.rplg` from disk (reaper -renderproject seeds this)
//   __rp_loadProjectB64(b64)    — DPF setState: load an in-memory chunk (base64 of the .rplg zip)
//   __rp_saveProjectB64()       — DPF getState: export the project as a base64 .rplg chunk
//   __rp_newProject()           — DPF setState(""): reset to an empty project
//   __rp_setHostOutputs(n)      - the host's output channel count: the graph's multi(n) shape
//   __rp_setPerfDefaults(on)    - the host's performance defaults: auto speed knobs run their fast value
//   __rp_packStatus()           - what the packs' halves loaded and refused
//   __rp_loadPackNow(dir)       - load a development pack folder now (a test's hook)
//   __rp_packCatchUp(scope)     - catch up with a live load another instance made (M5d); fire and forget. scope
//                                 "editor" (this instance's own editor is open and drives the pass) also loads the UI
//                                 halves; anything else skips them
//   __rp_packCatchUpSettled()   - "true" once the last catch-up and the re-resolve it scheduled have run
//   __rp_packReport()           - the Reaper leg's probe: loaded packs and the placeholder count, as JSON
//   __rp_ready                  - set true once composition succeeded and the packs' app halves were loaded or refused
//
// The C++ boundary stays string-only: base64 is done HERE (DPF state is NUL-terminated UTF-8; the
// .rplg is binary PKZIP). Every op is synchronous over the synchronous Backend RPC — the host pumps
// once after eval to run this top-level, then calls the globals directly with no further pumping.
import { composeAppStores, type StoreChannel, type AppStores } from "./appStores";
import { FileWatcher } from "./fileWatcher";
import { projectParameterMap } from "./parameterMap";
import { syncLatencyMs } from "./syncLatency";
import { b64encode, b64decode } from "./base64";
import { APP_BUILDERS, loadAppPacks, loadedBuilders, packStatus } from "./packs/loadPacks";
import { catchUpPacks, loadPackNow, withoutUiHalves } from "./packs/loadPackNow";

// --- compose the app layer over the real backend ---
// One store graph, composed here at construct. The editor, when it attaches (same runtime, separate
// bundle), REUSES this graph rather than composing a second one — so the systems the UI loads are the
// same ones the DSP plays and getState serializes, and they survive a window close/reopen. The editor
// registers its React re-render fan-out through `uiNotify`; it's a mutable slot because the control
// plane composes long before any editor exists (and the editor comes and goes).
const uiNotify: { fn: (channel: StoreChannel) => void } = { fn: () => {} };
const stores: AppStores = composeAppStores({ notify: (channel) => uiNotify.fn(channel), live: true });
const project = stores.project;

// The file watcher's TS policy half: drains native's changed paths and reacts (reload config, refresh
// bindings, cold-boot a ROM-changed system with reloadOnRomChange on). A bindings change re-renders the
// editor via the "bindings" notify. Driven from the UI idle loop through __rp_pumpWatcher below.
const fileWatcher = new FileWatcher(stores.backend, stores.userConfig, project.systems, () => uiNotify.fn("bindings"));

// Register the set of ROM files native should watch. Recomputed on every structural systems edit (the
// list, and thus which ROMs exist, only changes there). Native always watches config.json + bindings/.
const refreshWatchedRoms = (): void => {
  const roms = project.systems.view().map((s) => s.romPath).filter((p): p is string => !!p);
  stores.backend.setWatchedRoms(roms);
};

// composeAppStores already routed the same signal to the editor's notify and the render list's prune; this
// observer is added beside those, not in place of them.
project.addOnSystemsChange(refreshWatchedRoms);

// Publish the graph + the editor's notify hook on the shared plugin namespace (globalThis[Symbol.for(
// "plugin")], where __rpcSend already lives) for the UI bundle to reuse.
const pluginNs = (globalThis as Record<symbol, unknown>)[Symbol.for("plugin")] as Record<string, unknown> | undefined;
if (pluginNs) {
  pluginNs.stores = stores;
  pluginNs.loadPackNow = loadPackNow;
  pluginNs.setUiNotify = (fn: ((channel: StoreChannel) => void) | null | undefined): void => {
    uiNotify.fn = typeof fn === "function" ? fn : () => {};
  };
}

// --- the C++→JS surface ---
const g = globalThis as Record<string, unknown>;

// Autoload a project FILE from disk (reaper -renderproject seeds RETROPLUG_AUTOLOAD_PROJECT). Routes
// through load(), which dispatches by extension — a thin `.rplg` (JSON) or an export `.rplg.zip` (PKZIP).
g.__rp_loadProjectPath = (path: string): boolean => project.load(path).kind === "loaded";

g.__rp_loadProjectB64 = (b64: string): boolean => {
  // Empty chunk = no-op (matches the legacy plugin): a host that saved an empty project, or the
  // autoload path having already seeded one, must not be wiped. Explicit reset goes via __rp_newProject.
  if (!b64) return true;
  return project.loadBytes(b64decode(b64), "").kind === "loaded";
};

g.__rp_saveProjectB64 = (): string => {
  const bytes = project.exportBytes();
  return bytes ? b64encode(bytes) : "";
};

g.__rp_newProject = (): void => project.newProject();

// The host's output channels (the plugin's fixed 8, the standalone's device width), which the graph's output
// wiring is built for: the host calls it once the control plane is up and again whenever the count changes.
// "true" when the shape planned.
g.__rp_setHostOutputs = (n: string | number): string => String(project.graph.setShape({ kind: "multi", channels: Number(n) }));

// The host's performance defaults (graph/speedKnobs.ts). retroplug-sdl --perf-defaults calls this with "1" once the
// control plane is up and before anything loads, so every speed knob a project leaves at `auto` runs its fast value in
// this process. No other host calls it, so they stay exact. "true" when the republished document planned.
g.__rp_setPerfDefaults = (on: string | number | boolean): string =>
  String(project.graph.setPerfDefaults(on === true || on === 1 || on === "1" || on === "true"));

// Drive the file watcher from the UI idle loop (PluginUI::uiIdle, throttled). Drains native's changed
// paths and reacts; a no-op when nothing changed. Returns void — the host ignores the result.
g.__rp_pumpWatcher = (): void => {
  fileWatcher.pump();
};

// A cart in a host-clocked sync mode (LSDj's MidiSync / MidiSyncArduinoboy) locks its playback a fixed distance
// behind the DAW clock - an emulator clock->sound latency, not a drift. Reporting it as plugin latency lets the
// host apply PDC so the cart lands on the grid, for the DAW-timing renders and real users alike. HOW MUCH is each
// role's own knowledge (`RoleType.hostLatencyMs`), so this takes the maximum over the systems' PLACED roles and no cart
// is named here: a role a system's pipeline leaves out (on an mGB cart whose project stored an lsdj-sync, mgb is placed)
// runs nothing and adds nothing. The plugin queries this (as ms) after each load and converts to frames at the live
// sample rate.
g.__rp_syncLatencyMs = (): string => String(syncLatencyMs(project.systems.view(), stores.registry));

// Per-ROM DAW automation parameters. The plugin owns a fixed pool of MIDI-CC slots and re-labels them
// from this map whenever it changes (spec/12-dynamic-parameters.md), so a DAW shows "PU1 Pulse Width"
// instead of "CC 1". Polled by the plugin after each load, on activate, and from the editor's idle loop
// (a ROM loaded through the UI never passes through setState); it re-declares only when the JSON moves.
// Projected over every slot: a placeholder has no roles, so it claims no lane, and a system after it keeps the lanes
// (and the pre-routing channel) it has where the pack is loaded, so a DAW's automation stays on its system.
g.__rp_parameterMapJson = (): string =>
  JSON.stringify(projectParameterMap(project.systems.slotView(), project.settings().midiRouting, stores.registry));

// What the packs' halves loaded and refused, for a test and Settings > Packs (M4b).
g.__rp_packStatus = packStatus;

// The live load (docs/downloadable-packs-m3-design.md section 7): a development pack folder loaded now, its result in
// the pack status and the project re-resolved. Fire and forget: the C++ boundary is synchronous. The re-resolve runs in
// a microtask after this returns, so a caller that wants the DAW to hear a swap pumps the context and then re-reads
// __rp_parameterMapJson and __rp_syncLatencyMs, as PluginDSP does after a project load (updateParameterMap and
// updateLatency). The editor's idle poll re-reads both (PluginUI::uiIdle, through pollParameterMap and pollLatency), so
// a live load from the editor reaches the DAW; with the editor closed nothing re-reads them.
g.__rp_loadPackNow = (dir: string): void => {
  void loadPackNow(dir);
};

// The catch-up (docs/downloadable-packs-m5d-design.md section 1): every plugin instance has its own context, and a
// pack another instance loaded live reaches this one's loader only through here. The editor idle that drives the
// process's followers starts it and pumps this context until it says it settled, then re-reads the parameter map and
// the latency, as after a project load. One more turn of the job queue after the load, so the re-resolve its commit
// scheduled has run first.
let catchUp: Promise<void> | null = null;
g.__rp_packCatchUp = (scope?: string): void => {
  const builders = loadedBuilders() ?? APP_BUILDERS;
  const run = catchUpPacks(scope === "editor" ? builders : withoutUiHalves(builders)).then(() => Promise.resolve());
  catchUp = run;
  void run.catch(() => {}).finally(() => {
    if (catchUp === run) catchUp = null;
  });
};
g.__rp_packCatchUpSettled = (): string => String(catchUp === null);

// The Reaper leg's report (tools/run-reaper-two-instances-pack.sh): the packs this module set loaded and how many of
// the project's systems are placeholders, as JSON.
g.__rp_packReport = (): string =>
  JSON.stringify({
    loaded: Object.keys(packStatus().loaded).sort(),
    placeholders: project.systems.slotView().filter((v) => v.placeholder !== undefined).length,
  });

// The packs' app, consoles, protocol and placer halves commit before the host is told the control plane is ready, so the
// first project load (an autoload, the DAW's setState) finds their roles, consoles, protocol nodes and placers; the
// stores were composed first and adopt the commit (docs/downloadable-packs-m2a-plan.md). loadAppPacks never rejects: a
// pack that fails is refused and reported.
void loadAppPacks().then(() => {
  g.__rp_ready = true;
});
