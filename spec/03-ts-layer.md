# 03 - The TypeScript layer

`packages/retroplug/` is the TypeScript part of the build - the embodiment of the thesis **"native owns bytes and cores;
TypeScript owns meaning."** Everything a user *decides* lives here: system identity and order, ROM classification,
path/sibling/ suffix resolution, the project model and its serialization, the config schemas, routing and role
behaviour, and the whole UI. TS drives native through one narrow **`Backend`** interface over resolved paths, opaque
byte buffers, and the graph documents it builds; it never asks native to make a policy choice.

The layer is organised as three concentric rings, each depending only on the one inside it:

- **Pure kernels** - no `Backend`, no IO, unit-testable in isolation: `platform.ts`, `systemsList.ts`, `savPaths.ts`,
  `projectConfig.ts`, `projectPaths.ts`, `pathUtil.ts`, `projectBinaries.ts`, `projectMissing.ts`, `recentList.ts`,
  core's [`midiRouting.ts`](../packages/core/ts/midiRouting.ts), the `*Serialization.ts` codecs, the zod models, plus
  `graph/buildGraph.ts` / `graph/protocolNodes.ts` / `graph/serialCapture.ts`. The controller's placement is a package's
  now (the launchpad pack's `ts/control/placer.ts`, the F5a design's section 6.3): the shell builds the slots and each
  package fills its own.
- **Stores** - a kernel wired to the `Backend`, owning live state: `systemsStore.ts`, `projectStore.ts`,
  `recentStore.ts`, `userConfigStore.ts`, `bindingsStore.ts`, plus the store-adjacent services `fileSelection.ts`,
  `fileWatcher.ts`, `sramAutoSave.ts`.
- **Runtime / host seams** - `backend.ts` / `realBackend.ts` (control-plane RPC), `audioDriver.ts` (the harness's render
  and profiling client, and the kit compiler's caller), `capability.ts` / `offline.ts` (the two promise-based job seams:
  a node's capability job, and the engine-owned offline pool's graph documents and render jobs), `renderJobs.ts` (the
  renders the UI started, kept in the store graph for the tile badge), the composition roots `pluginControlPlane.ts` /
  `appStores.ts` / `appHost.ts`, and the React/LVGL `ui/` tree.

Roles and the protocol nodes that run them are their own subject: **doc 04** covers them end to end; this doc summarises
them and links across. For the threading model (the command ring, the `SnapshotRegistry` read door, the release ring,
the QuickJS runtimes), see **doc 01**; the seams below reference those concepts, they don't re-explain them.

---

## The `Backend` interface

[`src/backend.ts`](../packages/retroplug/src/backend.ts) is the **single** native contract the application calls. It is
deliberately narrow and deliberately grown: *if a thing can be done in pure TS, it belongs in the application layer, not
here.* It is **synchronous** on purpose - in the real plugin these are in-process calls over the txiki↔C++ bridge -
which keeps application logic straight-line and trivially testable against an in-memory mock. The exceptions are
`openFileBrowser` (it waits on human input) and the job seams' promises (`capability`, `offlineRun`, `engineRun`), which
settle from a pump or a native wait rather than a timer.

The methods, grouped by concern:

| Group | Methods | What native does |
|---|---|---|
| **Filesystem** | `readFile` · `writeFile` · `writeFileAtomic` · `appendFile` · `writeFileAt` · `fileExists` · `rename` · `syncFile` · `listDir` · `deleteFile` · `fileAgeMs` · `drainChangedPaths` · `setWatchedRoms` | `std::filesystem` bytes; atomic temp+rename; an append and a write at an offset for a render's streamed WAV; an fsync for a streamed file before it is renamed into place; a generic non-recursive readdir; a file's age on the file clock itself (the startup sweep's, with nothing for a file that is missing); the pull-drain of the native efsw file watcher + the ROM-set registration that feeds it |
| **Paths** | `canonicalize` · `readFilePrefix` · `configDir` | `weakly_canonical` (the dedupe key); a header-only prefix read (ROM sniff without marshalling MBs); the per-OS config dir |
| **Emulator lifecycle** | `putResource(spec)` · `releaseResource(id)` · `setGraph(request)` · `loadScriptPack(request)` | Put an immutable byte block in the engine's `ResourceTable` (a ROM, a battery, a savestate) or drop the owner's hold on one; plan a graph document TS built (which systems run, in what order and wired how, each system node naming the resources its core boots from). No `remove`/`duplicate`/`reload` primitive: those are TS orchestration over these and the snapshot reads. Load a pack of script node types beside the built-in ones, or reload one, while audio runs ([modular-graph-phase-c1-design.md](../docs/modular-graph-phase-c1-design.md)): `{ ok, error, errors, types }`, the pack's types with their descriptors, or why not (the planner's `errors` when a reload's replan refused). Nothing in the app calls it yet, and the mock refuses it |
| **Job seams** | `capability(nodeId,op,args)` · `pumpJobs()` · `rejectPendingJobs(reason)` · `offlineRun(request)` · `engineRun(kind,spec,{onProgress,onLog})` | Promise-based jobs over the RPC's capability and offline job calls: a node's capability (C5) and a graph document run to completion on an engine-owned pool (D2), both settled by the one `pumpJobs` the UI's frame tick calls. `offlineRun`'s document may name only the built-in C++ packages (no script, system or host I/O node), and its promise settles from the tick or, in a host with none (the CLI, the Node addon, the test host), the native wait `createAudioDriver` turns on ([modular-graph-phase-d2-design.md](../docs/modular-graph-phase-d2-design.md) sections 3 and 11). `engineRun` runs a render (D3, kind `"render"`): a promise of `{status, message, outputs, renderedMs}` that resolves for `done`, `cancelled` and `error` alike and rejects only on a refusal or a port that throws, with `onProgress` (a running maximum) and `onLog` (a job's console lines); both runs return a handle with `cancel()`, and the mock backend rejects `engineRun` (it has no engine to run one on). `setOfflineYield` makes the poll resume through a macrotask after a native wait (the CLI's render sets it, and `createAudioDriver` on Node, whose timers fire for any caller, so an awaited job there leaves Node's timers and I/O running) |
| **File dialog** | `openFileBrowser(opts)` → `Promise` | Open the OS browser, resolve the picked path |
| **Live params** | `setParam(nodeId,paramId,value)` | Set a param of a node the last published plan places, at the start of the next block, clamped to its range: the store's live gain and a NES's expansion volume, on the system's node `sys-<id>`. A system's other knobs are its node's settings in the document `setGraph` plans, and the audio routing is the graph's wiring, so neither is a call ([modular-graph-phase-c2-design.md](../docs/modular-graph-phase-c2-design.md)) |
| **Live input** | `pressButton(id,button,down)` · `stageNodeMidi(nodeId,bytes)` | Queue a joypad edge to the core's audio-thread button sink; stage a message for one node's MIDI input |
| **Live reads** | `readState(id)` · `readSram(id)` · `readRam(id)` · `getFrame(id)` · `getFrameIfChanged(id, sinceVersion)` | Pull the latest tear-free snapshot from the `SnapshotRegistry` (see doc 01) - never touches a live core |
| **Live writes** | `writeSram(id,offset,bytes,expect?)` · `writeRam(id,offset,bytes)` | A write into the running core's battery (only where it still holds `expect`, when given) or work RAM, applied on the audio thread |
| **Byte codecs** | `zip(entries)` · `unzip(bytes)` · `pngEncode` · `pngDecode` | miniz deflate/inflate - the only native part of `.rplg` framing (TS assembles every entry) - and PNG |
| **Introspection** | `readCpu` · `drainEvents` · `getApuState` · `setBreakpoints` · `disassemble` · ... | The debugger's reads and controls of a live core, for the CLI's `emu`, the tests and a render's end-of-song probe |

The real adapter [`src/realBackend.ts`](../packages/retroplug/src/realBackend.ts)'s `createRealBackend()` resolves
`globalThis[Symbol.for("plugin")].__rpcSend` and wraps it in a self-contained synchronous JSON-RPC `call()`
([rpcClient.ts](../packages/retroplug/src/rpcClient.ts)). Binary rides as `Uint8Array` in both directions (the
QuickJS codec decodes a typed byte param straight into `rfl::Bytestring`), so nothing is base64'd or number-array'd on
this path. `putResource`'s adapter ([realBackend.ts](../packages/retroplug/src/realBackend.ts)) sends exactly one of
`bytes`, `path` or `embedded` (so native sees no null source it has to interpret) and narrows the answer to `{ id }` or
`{ error }`. This same adapter serves every host - the difference is only which set of RPC facets is bound behind
`__rpcSend` (see doc 01/02).

### `ConstructSpec`: TS's description of a boot

A boot takes a `ConstructSpec` ([backend.ts](../packages/retroplug/src/backend.ts)) in which **TS has already resolved
every path, suffix, sibling, and classification**: *native never sees a suffix, never looks for a sibling, never
classifies.* It is no longer a wire type: one helper
([graph/systemResources.ts](../packages/retroplug/src/graph/systemResources.ts)) turns it into the resources a system
node names, with the node type and ROM name the documents write, for the store, `DirectGraph` and the render path alike.

| Field | Meaning |
|---|---|
| `romPath` / `embeddedRom` | The ROM file the engine reads, or a binary-baked marker (e.g. `"mgb"`) with `romPath = ""` |
| `platform` / `core` | What the ROM targets, which picks the node type (and with it the console its core is built as) via [`platform.ts`](../packages/retroplug/src/platform.ts), and the kind of core whose role config `coreConfig` is (it selects no core) |
| `savPath` / `statePath` | The exact battery file (loaded as the seed when it is there, and the auto-save target) and savestate to boot from, or `null` |
| `romBytes?` / `sramBytes?` / `stateBytes?` | Bytes TS holds (an asset role's patched image, a zip-import blob, a carried battery, a savestate read back from a live core); they win over the files at the paths. A `romBytes` image becomes the `rom` resource's bytes |
| `coreConfig?` | The system's core-config role config in the labels its node reads: its live knobs, and its construct-time fields, which become the node's settings (a value the node would refuse is left out) |

`openFileBrowser` is the odd one out and does **not** ride the RPC bridge: it uses the UI-direct hooks
`__rp_openFileBrowser` / `__rp_onFileBrowserResult` on the shared context
([realBackend.ts](../packages/retroplug/src/realBackend.ts)), with a single module-level `pendingBrowse` slot
(one dialog at a time). Where the hook is absent (the headless UI harness), a browse resolves `null` - inert, like the
other `__rp_*` seams.

---

## The stores

Every store is a plain, framework-agnostic class with a uniform shape: a constructor `(backend, onChange?, …)`, getters
that return a **fresh** array/object each call (`view()` even does per-entry `fileExists` RPCs), mutators, and a
**no-op-guarded** `onChange` signal - a mutation that doesn't change serialized state neither writes nor notifies. The
persistent config models and on-disk shapes are the subject of **doc 05**; here we cover responsibilities and the
TS-owns-everything invariants.

The load-bearing point: **TypeScript is the source of truth for system identity, order, focus, and dirty.** Native holds
cores keyed by an id, but it never mints an id, never tracks order, never knows which system is focused, and never
decides the project is dirty.

### SystemsStore - [`src/systemsStore.ts`](../packages/retroplug/src/systemsStore.ts)

The live systems list. `SystemEntry[]` ([systemsList.ts](../packages/retroplug/src/systemsList.ts)) is the
persistent model (`{ id, platform, core, romPath, savPath override, savSuffix, embeddedRom, settings, roles }`, plus the
derived `battery`, `romName` and `resources` facts, never serialized); the private state is `entries`, `focusedId`,
`dirty` and the `ResourcePool` that counts its handles ([systemsStore.ts](../packages/retroplug/src/systemsStore.ts)).
`view()` projects a `SystemView[]` for the UI,
computing the live `focused` and `missing` flags each call, and `systems()` gives the entries, which is how a caller
reads the new id a rebuild allocated.

- **TS owns the system-id counter.** `allocSystemId()` increments a module-scoped `nextSystemId`: *"native never
  allocates."* Ids are opaque handles, one id space per control-plane JS context (1:1 with the native `Engine`), and
  start at **1** because the snapshot registry uses 0 as its free-slot sentinel.
- **`classifyRom`** ([consoles.ts](../packages/retroplug/src/consoles.ts)) is the one place ROM bytes enter TS, and only
  a header prefix: each length a registered console's detector reads is read once, shortest first, so the deep read a
  Sega header needs happens only for a file the short ones declined.
- **Mutators through `Backend`:** `addSystem` (append), `loadRom` (replace focused, or defer to a sibling `<rom>.rplg`),
  `loadEmbedded(id)` (a ROM a package bakes in, e.g. mGB's synth), `replaceSystem`, `swapRom`, `removeSystem`, plus the
  per-system `setGain`, `setReloadOnRomChange` and `setRoleConfig`
  ([systemsStore.ts](../packages/retroplug/src/systemsStore.ts)). A gain edit updates the store and sets the system
  node's `gain` param live (`backend.setParam("sys-<id>", "gain", dB)`) with no publish; the next document, whatever
  publishes it, carries the same value. `reloadOnRomChange` is TS's alone (the file watcher reads it), so it reaches no
  backend. Every boot puts its ROM and seeds as resources through
  [systemResources.ts](../packages/retroplug/src/graph/systemResources.ts) and records the handles on the entry; every
  boot puts its own ROM (a rebuild reads the file again), and a resource is released when the system that holds it goes.
  An edit of the core-config role (the `"system"`-category role whose kind is the core) is diffed through `systemKnobs`
  ([graph/buildGraph.ts](../packages/retroplug/src/graph/buildGraph.ts), the one table of which field is a setting,
  which a param and which construct-time): a moved setting field publishes, the node's settings carrying it; a moved
  param alone (a NES's `expansionVolume`) is set live with `setParam`; and a construct-time field (on the Mesen pack's
  consoles: the FIFO and its overrides, `sdRoot`, the N8 link, `channelExportMode`, SMS `enableFm`) rebuilds the
  system at once through the reset
  path (a new id, the ROM read again, the live battery carried), so the new value is in the document that replaces the
  old one, and the store remembers the id it replaced so a `reset` of that id resets the replacement (below). The
  comparison is `systemKnobs` over the stored config as written against the schema's parse of the edit, and every field
  the core-config role carries is written in full (the stored value, else the node's default), so a sparse stored config
  adds no move while a stored value the schema repairs takes the rebuild it needs. `gameGear` is the platform's, written
  `true` for a Game Gear and left out otherwise, and a platform never changes under a live id. A feature-role's config
  reaches only its protocol node's settings, and for `lsdj-sync` also its Game Boy node's `serialOutCapture` (`"drive"`
  for MI.OUT, `"listen"` for master sync, `"off"` otherwise), both in the document its edit publishes.
- **The working song** of a console that keeps it outside the battery is
  [`WorkingSongs`](../packages/retroplug/src/workingSongs.ts)'s: the image lifted before a rebuild and written back once
  the new cart is up, and the watch that keeps each entry's `workingSlot` on the saved slot it came from. The store
  owns it, gives it the entries and `workingSlot` through `WorkingSongHost`, and answers its public verbs by it.
- **Which roles a system gets** is [`RoleRepair`](../packages/retroplug/src/roleRepair.ts)'s: the defaults for its ROM,
  what a load places for its stored ones (parsed, completed and ordered, with the lines to log) and what a running one
  gains from a pack that arrived. It holds no state and edits nothing.
- **`duplicateSystem`** is TS orchestration with **no native duplicate method**: it pulls `readState(id)` (state
  includes SRAM), then boots a `ConstructSpec` seeded with those `stateBytes` under a fresh `allocSystemId()` from the
  ROM put again from its source, and appends.
- **`commitEdit`** is the one publish path: it installs the new entries, publishes once, and only then releases the
  resources the edit replaced (a dropped resource cannot be bound by a new instance). A refused document puts the
  entries and the focus back, gives back what the edit put, republishes the restored model (warning if that is refused
  too) and returns false. A publish that throws is the engine's or the transport's failure rather than a refusal the
  engine answered, and [`engineGraph.ts`](../packages/retroplug/src/engineGraph.ts) counts it as refused (the engine
  keeps the plan it ran), so it takes the same rollback before the error reaches the caller. `clear()` publishes the
  empty document and releases every system's resources anyway; `discard(id)` drops one system and its resources at once
  for a load's refused system, whose document never planned. Each of those loops guards its own releases the way
  `commitEdit` does, warning and continuing: both run after the entries have moved on, so a throw that escaped one would
  strand the handles behind it, and `discard` runs inside the load's retry, where it would fail a load whose list is
  already shortened.
- **The graph.** Every edit that changes what runs, what a system's protocol nodes are told, or a setting of a system's
  node, ends by publishing the engine's graph once (`setOnGraphChange` → `ProjectStore.publishGraph` →
  `EngineGraph.publish`, [engineGraph.ts](../packages/retroplug/src/engineGraph.ts)): the whole document, built by
  [`buildGraph`](../packages/retroplug/src/graph/buildGraph.ts) from the entries in list order, each entry's platform,
  resources and `romName` (which its system node names), its pipeline (`graphSystems`: its roles that have a protocol
  node, each with the node type it is placed as and its parsed config, by
  [`graph/protocolNodes.ts`](../packages/retroplug/src/graph/protocolNodes.ts)'s table, with or without a registry), its
  core-config role's config, its construct-time fields and its gain (its system node's settings and params), the
  project's audio and MIDI routing and its controller, with a NES tap re-arm when the edit built or dropped a core. So a
  `setRoleConfig` on a role with a protocol node publishes, one on the core-config role publishes when it moves a
  setting field (a model, a palette) or a Game Boy's link group, and one on a role with neither (an asset override)
  changes no document. A `SystemsStore` used without a `ProjectStore` publishes its systems itself, at the default
  stereo routing and with no MIDI routing or controller (so no MIDI is routed). An unchanged document is not sent unless
  it re-arms or the last one did not plan; a refused one leaves the store's model as it was, and is logged
  ([modular-graph-phase-b2-design.md](../docs/modular-graph-phase-b2-design.md) section 2.2).

### The reconstruct-in-place idiom

The control plane **reconstructs** a core rather than live-injecting into it (no `GB_reset`, no in-place SRAM clear).
The private `rebuildInPlace(id, seed)` ([systemsStore.ts](../packages/retroplug/src/systemsStore.ts)) is the shared
body: it captures the source spec (through the load-time role hooks, so an asset override is re-folded), boots it under
a **new id** that takes the old one's slot, and preserves identity + focus
(`replaceById(entries, id, {...src, id: newId})`; `if (focusedId === id) focusedId = newId`). The `seed` overrides what
the boot reads: `sramBytes` = cold-boot battery, `stateBytes` = boot-from-savestate, while `savPath` stays the auto-save
target. Every boot reads its ROM again from its source, so a file a user rebuilt on disk is what any of these boots, as
before C3. Six public operations are wrappers over it (only `newSramAs` adds anything of its own: it flushes the old
save target, then materialises the new one), and a construct-time `setRoleConfig` is a seventh:

| Op | Seed |
|---|---|
| `reloadSystem` | live SRAM carried forward, cold boot |
| `reset` | live SRAM carried forward (hardware-style reset); an id a rebuild replaced resets its replacement |
| `loadState(path)` | `stateBytes` from the file |
| `loadSram(path)` | `sramBytes` from the file |
| `newSram` | a blank `new Uint8Array(0x20000)` battery |
| `newSramAs(savPath)` ("New SRAM...") | the same blank battery, the auto-save target repointed to the picked file |
| a construct-time `setRoleConfig` | live SRAM carried forward (the battery), the new field in the new document |

Every in-place rebuild that keeps the system's identity (`reset`, `reloadSystem`, `loadState`, `loadSram`, `newSram`,
`newSramAs`, a construct-time `setRoleConfig`) records `old -> new` in the store's `replacedBy` map
([systemsStore.ts](../packages/retroplug/src/systemsStore.ts)), and `reset` is the one verb that reads it: a
`reset(oldId)` follows a chain of rebuilds to the live system, resets that system and answers its id. That keeps the
pre-C3 contract working, where a construct-time `setRoleConfig` was followed by `reset(id)` to learn the id that carried
the new settings. A user's ROM replacement (`replaceSystem`, `swapRom`, `loadRom` / `loadEmbedded`) is not a rebuild of
that system but a different one in its slot, so it records nothing and `reset` of the id it replaced answers null, as it
did before C3. Every other verb treats a replaced id as absent, so a stale handle cannot remove or edit a system it
never named. An entry goes when the live system its chain ends in does (`removeSystem`, `discard`, `clear`), and the map
is capped at 128 entries, since a long session of resets would otherwise keep every id it ever used.

A separate **project-load rebuild seam** is deliberately quiet (no dirty/onChange, since a load isn't a user edit):
`clear()` tears every system down and, when it had any, publishes the empty graph; `adopt(config, blobs?)` (which
publishes the graph that places it, except inside a project load, which publishes once its systems are all built)
([systemsStore.ts](../packages/retroplug/src/systemsStore.ts)) reconstructs one system preserving its **exact**
`savSuffix`/`savPath`, with `blobs` seeding SRAM/state on a zip import. The publish retries without the system a refusal
names, its own node `sys-<id>` or a protocol node `sys-<id>/<kind>` (`ProjectStore.placeLoadedSystems`), so one
unreadable ROM costs only its own system; a refusal that names no node (an unparsable document, a tap arm outside the
slots, two system nodes naming one system, planning out of memory) cannot be charged to one, so nothing is dropped and
the load warns that the listed systems do not run. Default roles are derived before the boot from a `ROLE_HEADER_LEN`
(0x150) header prefix by `RoleRepair` ([roleRepair.ts](../packages/retroplug/src/roleRepair.ts)), which also repairs
and completes the roles a project stored, and each role's `onConstruct` hook folds over the spec
(`applyConstructHooks`), e.g. the LSDj empty-sav seed, before its resources are put.

### ProjectStore - [`src/projectStore.ts`](../packages/retroplug/src/projectStore.ts)

The top-level source of truth. It **owns** the `SystemsStore` (wiring its `onChange` → dirty + the structure's
observers, and its graph hook to `publishGraph`), the project settings (`ProjectSettings` = `{ layout, midiRouting,
audioRouting, zoom, sections }`, [projectConfig.ts](../packages/retroplug/src/projectConfig.ts); `sections` holds each
package's block, the Launchpad's `controller` and the `midi` ports among them), the `currentPath`, `dirty`, and a
`pendingLoad` latch. It exposes **three** change signals: `addOnSystemsChange` (structural, or a setting the graph's
script nodes read: an observer list, kept in order and isolated from each other's throws; composeAppStores' observer
prunes the render list and notifies the editor, and the plugin's control plane adds the watched-ROM refresh),
`setOnChange` (any state: settings, dirty), and the transient focus signal via `systems.setOnFocusChange` (re-renders
tiles without dirtying or publishing the graph).

Project I/O is doc 05's territory, but the store surface is: `newProject`, `save(path)` (a thin `.rplg` - raw JSON,
paths only), `export(path)` (an export `.rplg.zip` - PKZIP of `project.json` + per-system SRAM/savestate blobs gathered
from the read door), `exportBytes()` (the in-memory chunk for DPF `getState`), `loadBytes(bytes, baseDir)` (the DPF
`setState` zip chunk), and `load(path)` (routes by **extension**: a `.rplg` is always thin JSON, a `.rplg.zip` is PKZIP;
a `.rplg` that isn't pure JSON errors - never loaded as a zip). The load lifecycle refuses a **newer** schema stamp
(`{kind:"incompatible"}`), absolutizes paths, scans for missing files, and holds `pendingLoad` for `relink` or `commit`
(`beginLoad`). The project's core settings and its packages' models reach the engine through the graph the project
publishes (`publishGraph`): `setAudioRouting` as its wiring (`publishRouting()`, which re-arms the NES tap), and
`setMidiRouting` as the script nodes ahead of the systems, with each package's `models` beside them. `publishGraph`
publishes `{ systems, routing, midiRouting, models }`: each system with its roles that have a protocol node
([`graph/protocolNodes.ts`](../packages/retroplug/src/graph/protocolNodes.ts)), the MIDI routing, and what each
package's project service published as its model (the controller's, with its app config parsed by the app's schema and
the song-timing table it read from the cart's battery here, on the control plane).
[`buildGraph`](../packages/retroplug/src/graph/buildGraph.ts) reads the generated placer table in product order, places
the routing node, each placer's nodes and a node per role from them, and the launchpad pack's placer forces the MI.MAP
controller's cart into the sync mode it needs
([`launchpad/ts/control/placer.ts`](../packages/launchpad/ts/control/placer.ts)). `ProjectStore.pollServices()`
publishes too, when a service's poll finds what it watches moved (the controller cart's song, or a new start anchor). A
load holds the publishes back while it adopts and publishes once; a load that throws partway places what it adopted
through the same drop-and-retry before rethrowing (a system the placement refuses does not stay listed), and every exit
of a load tells the structure's observers once.

The project **name** is two-tier. `name()` is the project's own name - blank unless the user typed one under `Project` >
`Name` (`setName`, which marks the project dirty), and the ONLY one persisted (`buildConfig` omits a blank `name`, so a
nameless `.rplg` carries no field). `displayName()` is what the window / menu titles SHOW - that name when set, else
`deriveName()`: the primary system's `savPath` stem, else its `romPath` stem (primary = focused, else first). The
recents entry gets a fuller derivation, `recentName()`: the project's own name when set, else the primary cart's
identity `"<sav.ext> [<rom>]"` - the loaded sav's FILENAME, extension and all (an explicit override, or a battery cart's
suffix-derived sibling), then the ROM's stem in brackets. The sav is named in full even when its stem is just the ROM's
(the usual `<rom>.sav` case), so every cart reads the same way; a cart with no battery and no override has no sav to
name and is the bare ROM stem, and an embedded cart is empty. Every recents record (`save` / `export` /
`adoptRomProject` / load `commit`) passes it alongside `currentSong()`, so the menu composes
`"SONG - mysongs.sav [LSDj-v5.3.0]"` (or `"SONG - project name"`) - and none of it reaches disk.

**Song rows.** Recents holds one row per SONG a project has had loaded, so a song change records a row rather than
rewriting one: `recordSong(name)` adds it (a known song - the Songs menu's Load names what it just loaded, no need to
wait on a battery snapshot), and `syncRecent()` records `currentSong()` - the signal for a load RetroPlug didn't make,
i.e. the user picking a song on the tracker's own file screen - and pays the row a load still owes when its cart could
not be read yet. Nothing else can see such a change, so the UI polls it:
[`useSongWatch`](../packages/retroplug/ui/app/useSongWatch.ts) calls `syncRecent()` every ~30 render frames. No memo is
needed - `RecentStore.add` no-ops (no write, no notify) while the answer is unchanged. Editor-driven like the file
watcher: a DAW instance with its editor closed records nothing until it's opened.

### The engine's graph: `buildGraph`, `EngineGraph`, `DirectGraph`

[`buildGraph`](../packages/retroplug/src/graph/buildGraph.ts) is a pure function from the model
(`{ systems, routing, shape, midiRouting?, models?, slots? }`; `models` is each package's, by its placer's key, the
controller's under `"controller"`; `slots` is every slot's system id in slot order, a
placeholder's included, so the MIDI routing's positions, the per-system buses and the multi-out lanes keep a later
system's numbers while an earlier slot is empty, and an empty slot places nothing) to the document `setGraph` plans
([modular-graph-phase-b2-design.md](../docs/modular-graph-phase-b2-design.md) section 2.1; the node order, the routing
as wiring and the host shapes are in [02-native-host.md](02-native-host.md)). Besides the system nodes, each with its
core's knobs as its settings and params (`systemKnobs`, and a Game Boy's serial-out capture for the mode its LSDj's
nodes run, the controller's forced one included:
[modular-graph-phase-c2-design.md](../docs/modular-graph-phase-c2-design.md) section 5), and their mixing, it places the
script nodes: those that feed a system between the host's inputs and the systems, and those that read one after the
systems, before the host's outputs ([modular-graph-phase-b3b-design.md](../docs/modular-graph-phase-b3b-design.md)
section 4, [lsdj-serial-out-design.md](../docs/lsdj-serial-out-design.md) section 3,
[04-roles-protocol-nodes.md](04-roles-protocol-nodes.md)):

- `midi-in` (`rp.host.midi-in`) and, when a controller is enabled, `surface-in` (`rp.launchpad.surface-in`);
- `routing` (`rp.midi.route`, settings the routing mode and the system ids in slot order) when the model has a MIDI
  routing, fed from `midi-in`, an output per system;
- `controller` (`rp.launchpad.session`) when a controller is enabled, its target resolved and its app config already
  parsed by the publisher, fed from `surface-in`'s `in` and `connected`, its control-surface output to `surface-out`;
- each system's protocol nodes (`sys-<id>/<role-kind>`, settings the role's parsed config), fed its routed MIDI, each
  output wired to that system node's input of the same name; the MI.MAP controller's cart has its `lsdj-sync` nodes
  forced to the mode the app needs;
- after the systems, each LSDj's serial-out decoder (`sys-<id>/lsdj-sync/out`, `rp.lsdj.serial-out`, on a Game Boy, with
  its `rp.lsdj.sync`'s settings), fed that Game Boy's `serialOut` over a forward wire, so MI.OUT and master sync reach
  it in the block the core captured them;
- `cart-<id>` (`rp.n8.nes`) for the first NES in slot order whose "drive the real cart" setting is on (default on), fed
  by fan-out what that system's protocol nodes send its `midi` and `bytes`;
- `midi-out` (`rp.host.midi-out`, settings `{ systems }`), its inputs the controller's `midiOut` and then each
  `rp.lsdj.serial-out`'s in slot order, and `surface-out` (`rp.launchpad.surface-out`), fed from the controller's
  `controllerOut`.

The surface is two nodes because one that both feeds a session and follows it is a node-level cycle, and the only wire a
cycle breaks on delivers the previous block; the two keep the session's recorded digests, and its per-block LED stream,
unchanged.

[`EngineGraph`](../packages/retroplug/src/engineGraph.ts) is one control-plane context's publisher: `publish({ systems,
routing, midiRouting, models, slots }, { rearmTap })` makes that its model, builds the document at its host shape and
sends it, skipping the send when the document's canonical text and slots match the last one that planned, so an edit
that changes nothing sends nothing (a re-arm is sent all the same; after a refusal the next document is sent even if
unchanged; and so is one after a live `setParam`, `systemsMovedLive`, which the store calls whether or not the backend
took it, so the next document lands the store's value).

The publisher also carries the host's **performance defaults** (`setPerfDefaults(on)`, a republish like a shape
change). `buildGraph`'s `perfDefaults` resolves a speed knob (a setting field a console lists in its descriptor's
`speedKnobs`, such as the Game Boy's `idleSkip`) that a core config leaves at `auto`, or names not at all, to the
knob's fast value ([speedKnobs.ts](../packages/retroplug/src/graph/speedKnobs.ts)); off, `auto` is the exact value and
an absent field is written as nothing until the defaults have once been on, after which it is written exact so a core
that went fast goes back. A stored concrete value wins on every host, and a knob marked `exactWhenLinked` is exact for
a system in a link-cable group. Only `retroplug-sdl --perf-defaults` turns the defaults on, through the control
plane's `__rp_setPerfDefaults`; `runRenderJob` turns them off for its own graph, so an offline render is the
reference. Native never sees `auto`. The System menu shows what a speed knob's `auto` runs as on this host beside its
Auto choice, by that value's own choice label (`Idle Skip: Auto (Off)`, `Video: Auto (Fast)` under the defaults):
`speedAutoValues` in `buildGraph.ts`, read by `roleRowItems` (`withAutoShown`, `ui/screens/menu/configRows.ts`).

[`DirectGraph`](../packages/retroplug/src/graph/directGraph.ts) is the publisher for callers with no stores (the native
tests, the CLI's `analyze-lsdj-sync` session and the `lsdj-detect-offsets` tool; one per process, `directGraph()`). Its
`add(spec, id)` / `replace(oldId, spec, id)` / `remove(id)` keep its systems list in slot order (add appends, replace
keeps the slot, remove shifts later slots down); each boot puts the spec's ROM and seeds through the shared helper, and
a resource is given back once the document that stopped naming it has planned, a refused change giving back what it put
and restoring the document before it. A publish that throws (an engine or transport fault, which the graph counts as
refused) rolls back the same way before the error reaches the caller, as the store's `commitEdit` does. A system it adds
or replaces has no roles, and what the script nodes are told is three calls of its own, each a publish:
`setPipeline(id, roles)` (each role with a protocol node placed as one, its config as given), `setMidiRouting(mode)` and
`setModel("controller", controller)` (its app config parsed by the placer's `normalize`, as the project's is). Until
`setMidiRouting` names a mode, no host MIDI is routed to any system. A system it adds has no core config either, so its
node carries no live setting field (a console pack's construct-time fields, the Mesen pack's NES or SMS ones for
example, are written at their node's defaults) and its
core keeps the settings it was built with, while its params still reach it at their defaults (its gain at 0 dB; a NES's
expansion volume at 100%), until `setCoreConfig(id, partial)`, a publish, merges fields over what it gave before, in the
labels the store's role spells them (a Game Boy's `linkGroupId` its link cable), and refuses, changing nothing, any
field its node does not take (an ordinal, a construct-time field, another core's); `setParam(id, param, value)` sets a
`gain` or an `expansionVolume` live, as the store does, and keeps it for the next document.

### RecentStore - [`src/recentStore.ts`](../packages/retroplug/src/recentStore.ts)

A `RecentEntry[]` (`{ path, name, song? }`) most-recent-first, capped at `MAX_ENTRIES = 10`
([recentList.ts](../packages/retroplug/src/recentList.ts)). The dedupe key is `entryKey` = canonical path + song, so ONE
project holds a row per song it has had loaded (a non-tracker project keeps its single songless row);
`remove(path, song)` drops one row and `relink` repoints every row of the moved file. Incoming paths are canonicalized
via `backend.canonicalize`; `view()` computes live `missing` + `label` (the recorded `name`, else the basename minus the
project extension). `name` is whatever `ProjectStore.recentName()` resolved when the entry was recorded - there is no
per-entry rename; the UI's only naming verb is `Project` > `Name`. `commit(next)`
serializes and skips both write and notify when
identical. Persists atomically to `<configDir>/recent.json`.

### UserConfigStore - [`src/userConfigStore.ts`](../packages/retroplug/src/userConfigStore.ts)

`UserConfig` = `{ activeKeyboardBindings, activeGamepadBindings, defaultZoom 1-6, sramAutoSave:
"OnProjectSave"|"Continuous", render, useNativeFileDialogs, packs }`
([userConfig.ts](../packages/retroplug/src/userConfig.ts)), persisted to `config.json`. `load()` writes defaults on
first run; `reload()` ([userConfigStore.ts](../packages/retroplug/src/userConfigStore.ts)) is the file-watch reaction
and keeps the current value on a missing / malformed / newer-stamped file. Setters validate and reject bad input.

The store ALSO carries every non-core ROOT key of the file as a package's section
([configSections.ts](../packages/retroplug/src/configSections.ts), `definePackage({ configSections })`, the same
`ProjectSection` shape a project's `settings` blocks use): the `audio` device choice and the Launchpad pack's
`controlSurface` today. A package reads and writes its block through the `config` host group (`section` /
`setSection`); a key no package of the product contributes is kept verbatim, a block this session did not set is
written back as the file carried it, and a section write is computed over the file ON DISK (the store re-reads
first), so two processes sharing `config.json` cannot revert each other. The UI's device groups (`audioDevice`,
`midiDevice`, both optional - the plugin and the DPF standalone bind neither hook, so their rows are not drawn) are
what the audio and midi packages' Settings rows read; [spec/05](05-data-persistence.md) has the on-disk rules.

### BindingsStore - [`src/bindingsStore.ts`](../packages/retroplug/src/bindingsStore.ts)

Per-profile `bindings/<name>.json` maps (`{ name, keyboard, gamepad, keyboardActions, gamepadActions }` - the `*Actions`
sections bind the app actions Open Menu / Cycle Instances, resolved by `buildKeyToAction` / `buildGamepadToAction`),
reading the active-profile names through `UserConfigStore`. CRUD: `ensureDefaults` (seeds `bindings/default.json`),
`availableProfiles`, `loadProfile` / `saveProfile`, `renameProfile` (no-clobber, repoints active refs), `deleteProfile`
(refuses the active one), and `resolvedBindings()`, which merges the active keyboard + gamepad
profiles, each falling back to a default. Names are validated by `isValidProfileName`.

### Store-adjacent services

- **FileSelection** - [`src/fileSelection.ts`](../packages/retroplug/src/fileSelection.ts): turns a file pick into a
  systems op. `browse(mode)` opens the ROM-or-sav dialog, classifies (ROM by content / `.sav` by extension / other), and
  routes. A picked `.sav` finds its sibling ROM, or opens a second ROM-only browser - *"just another `await` inside the
  same Promise"*, no pending-mode latch. `SelectionOutcome` = `loaded | added | deferred | error | cancelled`.
- **FileWatcher** - [`src/fileWatcher.ts`](../packages/retroplug/src/fileWatcher.ts): the TS reaction to native's
  watcher. **"Watcher = C++, policy = TS."** `pump()` drains `backend.drainChangedPaths()` at idle and routes each:
  `config.json` → `userConfig.reload()`, `bindings/*.json` → a refresh signal, a system's ROM → `reloadSystem(id)`
  **when `reloadOnRomChange` is on**. Native (`NativeFileWatcher`, efsw) owns the watching - the config dir +
  `bindings/` recursively, plus each ROM's parent dir (registered via `setWatchedRoms`, recomputed on every systems
  change); TS owns what a change *means*. The plugin composes it in
  [`pluginControlPlane.ts`](../packages/retroplug/src/pluginControlPlane.ts) and drives `pump()` from the UI idle loop
  (`__rp_pumpWatcher`).
- **SramAutoSaver** - [`src/sramAutoSave.ts`](../packages/retroplug/src/sramAutoSave.ts): the loose-`.sav` mirror policy
  over `backend.readSram(id)` + `resolveSavPath`. `flushDirtySram` writes at a project save and
  `flushBatteryForTeardown` when a cart's core is destroyed - neither consults the preference, because both are the user
  acting; `pump()` is the Continuous idle-tick and is the only thing the preference gates. An FNV-1a change hash dedups
  writes and distinguishes seed-vs-write against the on-disk file. Pure decision logic - native only reads SRAM and
  writes bytes.

---

## The control-plane composition

Three small modules compose the store graph and wire it to the host. They exist so every host builds the *same* graph
the *same* way.

### `pluginControlPlane.ts` - the plugin composition root

[`src/pluginControlPlane.ts`](../packages/retroplug/src/pluginControlPlane.ts) is evaluated once by the plugin host in
its txiki context. It composes the whole store graph through `composeAppStores()` (backend + registry + recent +
userConfig + bindings + project + fileSelection). It loads nothing for the audio thread: the script nodes are types
every Engine has, and the graph the project publishes carries them and their settings. Its structure observer
(`addOnSystemsChange`) refreshes the watched ROMs; the editor's re-render and the render list's prune are
composeAppStores' own observer on the same signal.

It then exposes the **string-only C++→JS surface** for project I/O - the plugin drives these directly with no further
RPC:

| Global | Purpose |
|---|---|
| `__rp_loadProjectPath(path)` | Autoload a `.rplg` from disk |
| `__rp_loadProjectB64(b64)` | DPF `setState`: load an in-memory chunk (empty chunk = no-op) |
| `__rp_saveProjectB64()` | DPF `getState`: export the project as a base64 `.rplg` chunk |
| `__rp_newProject()` | Reset to an empty project. No host calls it (`setState("")` reaches `__rp_loadProjectB64`, a no-op); the control plane's test does |
| `__rp_setHostOutputs(n)` | The host's output channel count: the graph's `multi(n)` shape |
| `__rp_setPerfDefaults(on)` | The host's performance defaults ([above](#the-engines-graph-buildgraph-enginegraph-directgraph)) |
| `__rp_pumpWatcher()` | Drain and react to the file watcher, from the editor's idle loop |
| `__rp_syncLatencyMs()` / `__rp_parameterMapJson()` | The latency to report to the DAW and its parameter slots' names ([12](12-dynamic-parameters.md)), read after each load |
| `__rp_ready` | Set true once composition has run and the packs' app and consoles parts have committed or been refused |
| `__rp_packStatus()` | What this module set's pack loader did: `{ loaded: { <packId>: [<part kinds>] }, refused: { <packId>: <reason> }, native: { <packId>: { id, reason, version?, needsUpdate? } }, engine: { <packId>: <reason> } }` - `refused` is this loader's, `native` the process table's, `engine` this context's Engine's |
| `__rp_loadPackNow(dir)` | The plugin's bridge to the live load ([02](02-native-host.md#packs-a-packages-native-part-loaded-at-run-time)): fire and forget; the re-resolve runs in a microtask after it |
| `__rp_packCatchUp(scope)` / `__rp_packCatchUpSettled()` | The catch-up the process's follower registry drives ([02](02-native-host.md#packs-a-packages-native-part-loaded-at-run-time)): `catchUpPacks` starts, the second answers `"true"` once it settled. Any scope but `"editor"` skips the `ui` and `views` parts |
| `__rp_packReport()` | `{ loaded: [packId...], placeholders: n }` for `reaper:two-instances-pack` ([14](14-hosts-harnesses.md)) |

Base64 is done **here** in runtime-independent code, not native, because DPF state is NUL-terminated UTF-8 while a
`.rplg` is binary PKZIP - the C++ boundary stays string-only.

### `appStores.ts` - the shared store graph

[`src/appStores.ts`](../packages/retroplug/src/appStores.ts)'s `composeAppStores({ backend?, notify? })` builds the full
graph - `registry, recent, userConfig, bindings, project, fileSelection, renders` - so every host constructs it
identically. Change notification is injected as one `notify(channel)` where `StoreChannel = "project" | "systems" |
"recent" | "userConfig" | "bindings"`. It wires the project's two signals plus focus; the script nodes need no wiring,
since the project publishes them with the graph.

**Every host composes through here, and the plugin runs exactly ONE graph.** `pluginControlPlane.ts` calls
`composeAppStores` at construct and publishes the result on the plugin namespace; the editor's
[`StoreProvider`](../packages/retroplug/ui/stores/StoreProvider.tsx) reuses that published graph when it is present, and
composes its own only when there is none (the ui-test harness). This is load-bearing rather than tidy: when the editor
composed a second graph, the systems the UI showed were not the ones the DSP played or `getState` serialized, and
closing and reopening the editor in a DAW showed the start menu instead of the loaded project.

### `appHost.ts` - host glue

[`src/appHost.ts`](../packages/retroplug/src/appHost.ts) holds the wiring every host reuses: `buildAppRegistry()`
answers the control-plane role registry: every role and ROM provider the product's packages contribute through
`definePackage`, in product order, and those a downloadable pack commits later (see doc 04). The desktop's own are the
Game Boy's core-config role `sameboy` and the feature roles `lsdj-sync`, `lsdj-assets`, `mgb` and `nes-n8-midi`.

### The `__rp_*` UI↔native direct-hook pattern

Window-owning and async seams bypass the RPC surface and hang functions on the shared context (one UI thread), because
they touch native window state that the fire-and-forget RPC model can't. All of them optional-chain the globals, so they
are **inert in the headless harness**:

| Hook | Owner | Purpose |
|---|---|---|
| `__rp_openFileBrowser` / `__rp_onFileBrowserResult` | [realBackend.ts](../packages/retroplug/src/realBackend.ts) | The async file dialog |
| `__rp_setWindowSize` / `__rp_isWindowSizeControlled` | [useWindowSize.ts](../packages/retroplug/ui/lvgl/useWindowSize.ts) | Fit-to-grid resize / tiling-WM detection |
| `__rp_mountUI` / `__rp_unmountUI` / `__rp_initialWindowSize` | [main.tsx](../packages/retroplug/ui/main.tsx) | Render/teardown across window close/reopen, and the size a loaded project's window opens at |
| `__rp_onCloseRequested` | [useCloseGuard.ts](../packages/retroplug/ui/app/useCloseGuard.ts) | Asked on a window close; true vetoes it (the unsaved-changes prompt is up) |
| `__rp_tagTestId` | [tagTestId.ts](../packages/ui-react/ts/ui/tagTestId.ts) | Test-only widget tagging (inert in production) |

[`nativeHooks.ts`](../packages/retroplug/ui/host/nativeHooks.ts) types them all, the standalone's audio, MIDI and
transport hooks included.

---

## The React / LVGL UI - [`ui/`](../packages/retroplug/ui)

The UI renders React (via `react-reconciler`) to **LVGL** widgets through `lvgljs-ui` / `lvgljs`. It reads the stores
reactively and mutates them imperatively.

### Entry + provider chain

[`main.tsx`](../packages/retroplug/ui/main.tsx) defines
`<StoreProvider><FocusProvider><App/></FocusProvider></StoreProvider>` and installs `__rp_mountUI` / `__rp_unmountUI` so
the host renders after a display attaches and keeps QuickJS alive across a window close/reopen.

- [`StoreProvider.tsx`](../packages/retroplug/ui/stores/StoreProvider.tsx) builds the graph lazily via `useRef` (so
  `createRealBackend()` resolves after the host binds `__rpcSend`) and passes `composeAppStores` a `notify(channel)`
  that fans out to per-channel listener `Set`s; it exposes `subscribe`.
- [`useStores.ts`](../packages/retroplug/ui/stores/useStores.ts) exposes `useStores()` (imperative mutators) and
  `useStoreSnapshot(channel, read)` (same file), which caches
  `read()` and recomputes **only after a notify** (via `useSyncExternalStore` + an invalidate-on-notify ref) - necessary
  because store getters return a fresh reference every call. Public hooks: `useSystems`, `useProjectSettings`,
  `useRecent`, `useUserConfig`, `useBindings`.

### App controller - [`App.tsx`](../packages/retroplug/ui/App.tsx)

Owns menu open/close and swaps between the start menu (empty project) and the system grid. **Esc is owned here, in one
place**: it cancels an overlay, else closes a window view, else a Files cell that holds the keyboard; otherwise it is
a bound key like any other, `OpenMenu`'s by default (closed + a focused system → open the instance menu anchored to it;
open → close). The start menu is always open when empty. When the grid shows idle (no menu), the keypad
is pointed at the sink group so arrow keys don't leak into the clickable tiles. The window is fit to the grid on
instance/zoom change unless a tiling WM owns geometry (`isWindowSizeControlled()`). It drives
`useGameInput({ active: !empty && !menuOpen, focusedId })` and renders `<Menu>` (empty) or `<SystemGrid>`.

**The unsaved-changes prompts.** Two of them - the standalone's close guard
([`useCloseGuard`](../packages/retroplug/ui/app/useCloseGuard.ts), rendered by App) and the New / Load discard confirm
([`useProjectModals`](../packages/retroplug/ui/app/useProjectModals.ts))
- both lead with WHAT is unsaved before their buttons: [`unsavedRows`](../packages/retroplug/ui/app/unsavedRows.ts) maps
  `unsavedChanges(backend, project)` ([src/unsavedChanges.ts](../packages/retroplug/src/unsavedChanges.ts)) to one
  `disabled` row per item - `"Project: song.rplg"` / `"Project: (not saved yet)"`, `"Battery: lsdj.sav"` (+
  `" (new file)"` when the target doesn't exist yet) - closed by a separator. Menu greys disabled rows and skips them in
  nav, so Enter still lands on the first button. The rows are built at tree-build time (not latched when the prompt
  opened), so a battery the cart writes while the prompt is up shows on the next render; that costs the same battery
  scan the menu's Save-Project label already pays. The yes/no gate stays `hasUnsavedChanges`, which short-circuits on
  the project flag precisely because it runs on every menu rebuild.

### The grid - [`screens/grid/`](../packages/retroplug/ui/screens/grid)

- [`SystemGrid.tsx`](../packages/retroplug/ui/screens/grid/SystemGrid.tsx) renders one tile per SLOT from
  `useSystems()`, which reads `systems.slotView()` (every slot in save order, a placeholder's view carrying
  `placeholder: { needs }`); a placeholder's slot renders a `PlaceholderTile`
  ([PlaceholderTile.tsx](../packages/retroplug/ui/screens/grid/PlaceholderTile.tsx)).
  `fitZoom` ([layout.ts](../packages/retroplug/ui/screens/grid/layout.ts)) caps zoom to keep the whole
  grid visible. The grid renders one absolutely placed `StableSlot` per cell, keyed by what it shows (`tile-${sys.id}`,
  `side-${view}-${sys.id}`), so a panel opening or closing remounts no tile; the slot matching `menuSystemId` swaps its
  single child EmulatorTile↔`<Menu>` so sibling tiles keep rendering.
- [`EmulatorTile.tsx`](../packages/retroplug/ui/screens/grid/EmulatorTile.tsx) asks
  `backend.getFrameIfChanged(systemId, shownVersion)` on each native `"frame"` event and blits only a new frame into an
  LVGL `Canvas` via `setBuffer`; a canvas it has not drawn into (a remount) asks from version 0.
  Click → `setFocus`; an
  unfocused tile gets a translucent dim overlay, a focused one an accent border (both suppressed when it is the only
  tile). Between the dim and the border, `TileViews`
  ([TileViews.tsx](../packages/retroplug/ui/views/TileViews.tsx)) mounts one `StableSlot` per REGISTERED tile view,
  always: its `when` and its `visible` flag are checked inside the slot, so a view that starts drawing late swaps the
  slot's single child rather than appending a widget. A tracker's debug overlay is its own package's or
  pack's (`lsdj-overlay`), and the slot's fixed place is what keeps a strip that appears late from landing over
  the border and the render badge.
- [`layout.ts`](../packages/retroplug/ui/screens/grid/layout.ts) is pure grid math (`GB_NATIVE_W/H`, `shapeFor`,
  `gridContentSize`, and `gridCells`, which places each open side view's cell right after its
  system's tile, so the cell count is the tiles plus the open side views).
- **Side views** (`placement: "side"`, a third kind beside `window` and `tile` in `@retroplug/ui`'s contract): a panel
  in a grid cell of its own, beside the tile of each system its `openFor` (a `Readable` of system ids) names, so one
  system's panel opens without the others'. A view with no `openFor` is refused by the views registry
  ([`uiRegistries.ts`](../packages/retroplug/ui/contributions/uiRegistries.ts)).
  [`SideViews.tsx`](../packages/retroplug/ui/views/SideViews.tsx) builds the cell list (`useGridCells`, which follows
  each `openFor` id through `systems.currentId`, so a rebuilt system, an SD card pick for one, keeps its panel beside
  it) and draws a cell's panel on black; a click on it focuses its system. The grid, the window fit and the hit tests
  all read that one list, and the cell's `StableSlot` is keyed by the view and the system.
  [`viewContributions.ts`](../packages/retroplug/ui/host/viewContributions.ts) lists the side views.
- **Files** ([`ui/views/files/`](../packages/retroplug/ui/views/files): `filesState.ts`, `filesTree.ts`,
  `FilesView.tsx`, `filesViewDef.ts`) is the shell's own side view over a system's storages
  ([02](02-native-host.md#device-nodes-their-links-and-capability-jobs)). Its row is a shell action, `Files...`, in the
  System submenu, shown for a system whose storages are known non-empty: the submenu's `onOpen` asks
  `systems.storages(id)` (every storage answers `info`, so the shell names no platform, core or cart), and the menu
  rebuilds when the answer lands. It opens beside the system and takes the keyboard. **Focus**: `filesFocus` names the
  system whose cell has it; `App` counts it as held only while it names a live system whose cell is open, and an
  effect clears a stale one. While held, game input and the app's key actions are off and the instance menu closes, so
  no press reaches both, and the cell's `Menu` takes input (`inputActive`, its focus group claimed when it gains it).
  The claim waits a frame, because LVGL is still handling the Enter that opened the cell, and is given up at once; Esc
  (App's key handler, unless a prompt in the cell's Menu takes it) or the pad's Back (the cell Menu's `onClose`) closes
  the cell and hands focus back to play, since a keyboard or a pad has no way back into an open cell (a click does);
  opening the menu over the cell (its key, a right-click) takes focus and leaves the cell open. A system with two
  storages (an NES driving a connected cart) starts at a row per storage and has `Other Storage...`; every screen has
  `Close Files`; the free-space row shows only where `free` is known, so never on the real card. Each system's place
  (storage, folder, status,
  busy) survives a remount and the menu's toggles. The tree is `buildBrowseTree`
  ([`browseTree.ts`](../packages/retroplug/ui/screens/menu/browseTree.ts)): a folder opens on its row, a file's row is
  a submenu (`Copy to Computer...`, `Delete File`), and each folder has `Add File...`, `New Folder...`, `Refresh`,
  `Open in File Manager` (a storage with a `hostPath`), the free space, and below the root `Delete This Folder`. A job
  in flight shows as a progress row and blocks a second action on its storage. **Polling**: a host-folder storage
  re-lists every 60 frames while shown, so a clip a host tool writes appears on its own; a device's card is never
  polled, to keep its USB link quiet.

**Why `StableSlot`.** lv_binding_js always appends ([Framework gotchas](#framework-gotchas)), and
[`StableSlot.tsx`](../packages/retroplug/ui/lvgl/StableSlot.tsx) is the workaround: a fixed-position wrapper whose
single child swaps. The kit's `tagTestId` ([tagTestId.ts](../packages/ui-react/ts/ui/tagTestId.ts)), which it applies,
tags a widget's native uid for the test harness and is inert in production.

### Placeholders and the live load

A system a missing pack provides is a placeholder in the systems store
([05](05-data-persistence.md#persistence-policy-the-precise-statement)). The store keeps two lists: `view()` is the live
systems, what runs and what drives a system (the game input, the focused tile's frame, a peer-only menu row such as a
Link Group), and `slotView()` is every slot in save order, which the grid, `useSystems()` and the menus' slot counts
read (a single-system audio split is offered only when the project has one slot, a placeholder counted). `focus` can
land on a placeholder. A ROM load with a placeholder focused appends a new system and leaves the placeholder alone:
replacing it would drop the data it keeps, and falling back to the first live system would replace one the user did not
focus.

- **The tile and its menu.** A placeholder's tile has the live tile's frame, dim overlay and focus border, and text in
  place of the screen: the platform's label, the ROM's file name and each need as a line ("Needs the Mesen pack", "Mesen
  1.2 needs updating for this RetroPlug"; [needs.ts](../packages/retroplug/src/packs/needs.ts) builds every string, so
  the shell names no pack). Its menu lists the needs in the warning style, then Remove Instance, its only edit. The
  warning colour takes precedence over `disabled`.
- **A missing role** on a live system is a `[!]` row at the top of its menu ("BlipToaster pack missing"), read-only; the
  cursor opens on the first real row.
- **The notice.** A load whose outcome lists `missingPacks` raises one overlay (the `noticeTree` the incompatible and
  error outcomes use): each pack, what it covers, and "Kept and saved unchanged". It waits behind a song-discard prompt
  and returns to the queue when a prompt is raised over it (`NoticeQueue`,
  [projectModals.ts](../packages/retroplug/ui/app/projectModals.ts)). It shows once per project revision, tracked per
  store, spent only when it displays. A project the control plane loaded before the editor mounted (a DAW session's
  state chunk) raises it when the editor opens. A control-plane load while the editor is already open (a DAW `setState`,
  `__rp_loadProjectPath`) raises none until the next editor open.
- **Settings > Packs.** Settings' `Packs` row ([`packsMenu.ts`](../packages/retroplug/ui/screens/menu/packsMenu.ts)): a
  submenu per pack (read-only detail rows, then Remove at Next Launch or Keep), Install from File..., and a Development
  Packs submenu of the saved folders (each with Remove from List) and Add Folder.... Three files:
  - [`packSettings.ts`](../packages/retroplug/src/packs/packSettings.ts) is the page model, pure: `packSettingsPage`
    turns `packListing()` and `packs.development` into rows, and `installNotice` / `developmentNotice` spell every
    answer. A development folder is matched to what the table loaded by `folderKey` (lexical: no case folding, no
    symlinks), and a development row keeps its own status; its installed copy's next launch is on its "Installed:" line.
  - [`packActions.ts`](../packages/retroplug/ui/app/packActions.ts) runs `installPack`, `loadPackNow`, `removePack` and
    `keepPack` and answers each through a notice. It caches the listing keyed on `packStatusRevision` and
    `contributionsVersion` (a live load in this module set that commits without a status change, the bridge's
    `__rp_loadPackNow` or the CLI SDK's `loadPackNow`, invalidates it); opening the row calls `forgetPackListing`,
    which bumps a listing epoch and tells listeners, and `App` re-renders on that and on the status revision
    ([`usePackStatus.ts`](../packages/retroplug/ui/app/usePackStatus.ts)), so the page reads state.json when it opens.
  - `packsMenu.ts` builds the items from the page and the actions. The folder list is
    `UserConfigStore.addDevelopmentPack` / `removeDevelopmentPack` (config.json's `packs.development`, which native
    reads at an app host's launch), and a refused write is a "Not Saved" notice.
  - **The notices.** A notice raised while a prompt (relink, song, confirm) is up waits in a queue and shows one per
    close (`offerNotice`, [projectModals.ts](../packages/retroplug/ui/app/projectModals.ts)); the Missing Packs notice
    offers an install from a file, with the same picker (File Dialogs honoured) as Settings'.
- **Settings > Packs, the index half (part 4b).** Under the pack rows and Install from File..., an **Available**
  submenu shows what the signed index offers, a `Check for Updates at Launch` cycler follows the Development Packs
  submenu, and the `Packs` row reads `Packs (Updates)` while an installed pack has a newer fitting version in the index.
  - **Available.** Its first row is the state (`Index: checked 5 minutes ago`, `not checked yet`, `checking...`, or the
    refusal's reason; ` (offline: <reason>)` is appended when the answer came from the cache after a failed fetch, so
    the failure's reason stays readable). Opening the submenu (and the `Packs` submenu) reads the cached index,
    never the network; **Check Now** fetches and is a quiet action (a fetch's refusal shows on the state row, with no
    notice). Then one submenu per index pack not installed (name and version, or the name alone when no version fits):
    its description, licence and source rows, then **Install x.y.z** or the reason none fits, and a `Downloading 42%`
    row (`Installing...` at 100%) while its download runs. `(Nothing Available)` stands in for an empty index.
  - **Update to x.y.z** sits inside an installed pack's submenu, before Remove at Next Launch, with the same progress
    row; a development-only row never offers one. An install's or update's answer goes through the same notice Install
    from File... raises, so a refusal reads the same. One download runs at a time (the state module refuses a second),
    and every Install, Update and Check Now is disabled while one runs.
  - **Check for Updates at Launch** is `packs.checkUpdatesAtLaunch` in config.json: off by default, and the one setting
    a user turns on to have the index fetched in the background. The check runs once per JS context, at the first
    `StoreProvider` mount ([`StoreProvider.tsx`](../packages/retroplug/ui/stores/StoreProvider.tsx)): the launch in the
    standalones, the first editor open in a plugin (nothing pumps an editor-less plugin's control plane). Turning it
    on takes effect at the next launch, and it never installs anything: an update it finds marks `Packs (Updates)`.
  - **Files.** [`packIndexPage.ts`](../packages/retroplug/src/packs/packIndexPage.ts) is the pure model (the state
    text, the age text, the rows, the progress percent); [`packIndex.ts`](../packages/retroplug/ui/app/packIndex.ts)
    is the state module (check, cached load, install, update, the launch check; it imports no React);
    [`packIndexActions.ts`](../packages/retroplug/ui/app/packIndexActions.ts) turns its answers into notices; and
    `packsMenu.ts` draws it.
- **The offers (part 5b).** The UI offers the packs a file needs, installed in order on one confirm that shows every
  licence ([the design](../docs/downloadable-packs-part5-design.md) section 3).
  An offer reads the cached index (`loadCached`, never the network); only **Look Up Online...**, Check Now, an Install
  or the opt-in launch check fetch.
  - **The store installs a set.** `packIndex.ts`'s `installMembers(members)` runs `downloadSet` over the held index,
    providers first, so a set's progress, the one-download rule and the busy flag stay in one place (the single-pack
    `download()` is a set of one). `IndexState.download` carries every member's id (`ids`), the one downloading and its
    place (`member` of `of`), and `progressText` reads `Downloading <name> (1 of 2) 42%`, so the asked pack's Available
    row shows its provider's progress. `checkNow()` returns the in-flight check's promise, and `heldOrCached()` answers
    the held index, else waits for a check in flight (one that starts during its cache read too), else reads the cache.
  - **The result notice** is `setInstallNotice(result, installedAsked?)`
    ([`offerText.ts`](../packages/retroplug/src/packs/resolve/offerText.ts), pure, with `memberRows`, `choiceLead` and
    `romOfferLead`): `Pack Installed` or `Packs Installed`, `Install Incomplete` when a refusal stopped the set after a
    member installed, `Install Failed` when nothing did.
  - **One offer modal.** `PendingModal`'s `packOffer` kind is built by `buildProjectModal`: Cancel first, then a submenu
    per choice (each member's name and version, licence and source, and an Install button; a provider choice is one
    button per provider, which `pickProvider` in [`offerState.ts`](../packages/retroplug/ui/app/offerState.ts)
    re-resolves), Look Up Online... when the cached index has no answer, and a progress row. `offerPacks` raises it only
    over nothing, a notice or Missing Packs (the `offerNotice` rule); over a relink, confirm or song prompt it is
    dropped with a console line. The offer's `then` (the retry of the action it was for) rides on the result notice and
    runs from its OK, and only when every member loaded now, the asked pack was not already installed (`installedAsked`)
    and the offer was still on screen when the result arrived; so the result is read before the ROM opens. Cancel while
    a download runs closes the modal, the download goes on (its notice still shows), and its `then` is dropped.
  - **The Missing Packs notice** gains `Install <name>...` for each missing pack the held or cached index offers
    (Look Up Online... when none), opening the offer with `covered()` so Cancel returns to the notice. The notice
    stays true to what is still missing: it is re-read from the project after an install (`staleNotice`), not from the
    offer's `then`.
  - **A ROM nothing opens.** `offerRom(path, retry, from)` in `useProjectModals`: a pick (Load..., Add Instance,
    Replace Instance, Swap ROM) always offers when the file has bytes and `classifyRom` says `"unknown"`, and says so
    when no index is cached; a drop offers only on a match (the first matching path of a multi-file drop), so a
    `.txt` dropped by mistake stays ignored. After the install the retry runs: Load repeats the sibling-`.rplg`
    decision and carries the paired save (`explicitSav`), and every system id is mapped through `systems.currentId`.
  - **The open dialogs' filter.** `openRomPatterns()` ([`fileSelection.ts`](../packages/retroplug/src/fileSelection.ts))
    adds the cached index's console-rule extensions (`setOfferExtensions`, published from the held index) to `pickRom`,
    `browseSwap`, `pairSav` and `pairDroppedSav`; `romPatterns` is unchanged for Export, relink Locate and the cards.
  - **The Suggested Pack row.** [`packHints.ts`](../packages/retroplug/ui/app/packHints.ts) keeps, per live system with
    a ROM file, the cart packs the held index matches (keyed on the whole suggestion) and hashes the ROM (SHA-256, once
    per path and size) only on a match. The system's menu shows `Suggested Pack: <name>` above Exit (`inst-sep-suggest`,
    `inst-suggest-<id>`): the set's rows, `Install...` (the offer) and `Don't Suggest for This ROM`, which writes the
    hash to `packs.dismissedHints` ([spec/05](05-data-persistence.md)). It is a row by the user's choice, never a notice
    or a modal, so it is easy to miss by design.
  - **Available** runs `decideAvailable` ([`availableInstall.ts`](../packages/retroplug/ui/app/availableInstall.ts)):
    the asked pack alone installs as before; a longer set, an already-installed ask, a provider choice or a refusal
    opens the offer with that one choice.
- **The re-resolve.** `ProjectStore.followPacks()` makes a store the module set's live project (the plugin's control
  plane, the UI's own stores where none shares its, a CLI session via `bootSession`); a later call by another store
  takes over. A registry commit, or a move in the packs' status (a live load answered: `subscribePackStatus`), schedules
  one `reresolve()` in a microtask, after the code that committed has finished (a promise job, not a timer: the native
  test host never fires one). It tries each placeholder again through `adoptInto` (never `adoptOrHold`, which would
  append a new placeholder): a success takes the placeholder's id and slot with its ROM, SRAM, state and roles; one
  still missing a pack keeps it with its needs read again; a build the engine refuses goes back to a placeholder
  (`discardToPlaceholder`). It then places the roles that arrived (`retryMissingRoles`), and rebuilds, after the
  document is out and through the ordinary edit (so a refusal rolls back), a system whose late role has a construct hook
  (`rebuildLateRoles`). A late kind's node stays out of the graph (`builtWithout`) until a re-resolve notes it (a kind
  with no construct hook) or rebuilds its system (one with a hook), and until then a reset or a duplicate of the system
  runs no hook of it, since its config is still as stored: a store nobody registered with `followPacks` never places it.
  A ROM provider that arrived (a cart's pack installed while its ROM runs) reaches the running systems the same way:
  each gains the registered feature roles today's providers suggest for its ROM that it lacks, composed as a load
  composes them ([`RoleRepair`](../packages/retroplug/src/roleRepair.ts)'s `withMissingFeatureRoles`, `suggestedFirst`),
  kept running when none of them has a construct hook (`attachArrivedRoles`) and rebuilt in place, battery and working
  song carried, when one does (`rebuildForArrivedRoles`), so a cart installed live needs no restart. Refused role nodes
  on an already-live system are left out (`leaveOutRefusedRole`); a refusal of the system's own node keeps it with a
  warning. One notify goes out per re-resolve, and the project is as clean or dirty as it was.
- **Refusals.** `src/packs/refusals.ts` holds where a pack was refused as this module set hears of it: the native
  table's (`__rp_packRefusals`), this loader's, and this context's Engine's (each `setGraph` answer's `refusedPacks`).
  `statusOf` reads them for a need; once a pack has loaded here (`noteLoadedPack`), the table's and the loader's
  earlier refusals under its id are no longer read. An Engine's refusals only grow, so a pack refused by one plugin
  instance's Engine reads refused in that instance only. `loadPackNow` clears the id's stale refusals (`forgetRefused`)
  before it loads.
- **The catch-up.** `catchUpPacks(builders?)` (`src/packs/loadPackNow.ts`) is `loadPackNow` without the native load:
  this module set's loader again over the packs the process table holds, which loads the parts of the ones this module
  set has not loaded or refused (the plugin's instances each have a module set of their own, and a live load in one
  reaches the others through the follower registry,
  [02](02-native-host.md#packs-a-packages-native-part-loaded-at-run-time)). A commit schedules the re-resolve as always;
  a catch-up that committed nothing, or refused a pack beside one that committed, calls `packStatusChanged()`. It never
  rejects. The control plane binds it as `__rp_packCatchUp(scope)`, and a scope other than `"editor"` runs it with
  `withoutUiParts`: another editor's pass runs while that editor's LVGL instance is current, so this instance's `ui` and
  `views` parts are imported only by its own editor, whose `mountUI` runs `loadUiPacks()` each time and loads the ones
  its module set lacks.

**Known limits** (accepted; the open work is in [07](07-remaining-work.md#downloadable-packs)):

- A placeholder holds its MIDI channel and its buses, which carry nothing while its pack is missing, and a
  `renderAudioPerSystem` returns its slot silent; its card does not say which channel it holds.
- A v1 file's system on a platform that neither the v1 writer's frozen core table nor a registered console knows is
  dropped, not held as a placeholder (no core is backfilled for it).
- One project store per module set follows the packs (`followPacks`); a host holding two live projects in one module
  set would need a list.
- While an Engine refuses a pack, each re-resolve costs one refused `setGraph` (the leave-out), and a rebuild refused
  for a late role's construct hook is retried, at a boot's cost, on every later re-resolve.
- A per-system render cannot catch a plan wider than the slots, since the pull is sized by the plan.
- Settings > Packs reads `state.json` when it opens or the status moves, never when another process installs or removes.
- Development folders compare lexically and dedupe by exact string, so another spelling of one (case, a symlink, a
  trailing `/`, a leading `//` on POSIX) reads "not loaded" or saves twice.
- Remove from List leaves the pack loaded until the next launch; adding the folder back in that run answers the earlier
  load. A Windows folder picker opens a file dialog, so Add Folder... takes the picked `pack.json`'s folder.
- `packs` is the one shell field config.json carries only while it lists a folder, and an older build rewriting
  config.json drops `packs.checkUpdatesAtLaunch`, which then reads off.
- The launch check runs once per JS context, so each plugin instance fetches at its first editor open; the state row's
  age text is read when the menu renders and does not tick while it stays open.
- The offers appear only in an open editor, so an editor-less plugin instance shows none. With no index cached, a ROM
  no installed pack registers is not in the open dialogs' filter and its drop raises nothing (All Files reaches it).
- A ROM is hashed once per path and size, so one rewritten in place at the same size keeps its old hash until a
  relaunch.

### The menu - [`screens/menu/`](../packages/retroplug/ui/screens/menu)

- [`menuTree.ts`](../packages/ui/ts/menu/menuTree.ts) is the pure data model: `MenuItem { id, label, kind:
  "action"|"submenu"|"separator"|"cycler"|"actionCycler", … }` where each leaf carries its own effect callback (no
  dispatch). An **`actionCycler`** is the flat alternative to a one-row submenu: the row carries an `actions` list and,
  **while focused**, renders as `[0] TR-606   <  Export...  >` (unfocused it is just its label - the element belongs to
  the cursor), Left/Right picking which verb shows and Enter **running** it (where a `cycler`'s Enter *steps*). Which
  verb a row is showing is transient state in `useMenuInput.ts` - the tree is rebuilt from scratch every render and
  holds no selection. A verb may carry its own `keepOpen`, overriding the row's (a `Select` you run repeatedly, beside
  an `Export...` that opens a dialog). Every tracker **asset** list uses it (`assetRow` in `assetMenu.ts` - kits,
  themes/palettes, fonts alike), so a slot's verbs cost no extra level of menu. The element's width is fixed by the zoom
  alone, so the arrows land in the same columns on every such row regardless of which list it belongs to. Asset rows
  carry two markers, meaning different things: **`*` is the LIVE slot** (what the cart is set to) and **`~` an
  overridden one** (contents replaced from disk); a slot can be both (`[0] NEON *~`). A console with a live slot
  implements `selectedSlot`/`selectSlot` on its `AssetMenuSpec`, which is what puts a leading `Select` verb on every row
  but the live one - BlipToaster's theme + font do, so their lists ARE the picker rather than a cycler elsewhere naming
  a slot by number. Unlike every other row, an `actionCycler` is a **`Box` of labels, not a single `Text`** - the arrows
  hold fixed positions as real widgets rather than by space-padding, so the row's alignment is geometry and does not
  depend on the face being monospaced (which it currently is): name at the row's left (`justify-content:
  space-between`), then a fixed-width element at the right made of three explicit columns, `arrow | verb | arrow`. Two
  consequences. The Box must be told its **height** (LVGL gives a plain object a default size and lv_binding_js exposes
  no `LV_SIZE_CONTENT`), so `Menu.tsx` measures a real `Text` row and sizes Box rows to match - don't derive it from
  `itemFont`, which is snapped to the nearest size the font table carries. And `flex-grow` is unusable on the children:
  lv_binding_js's flex pipe drops it unless the child's own style also says `display: "flex"`. The UI harness composes a
  non-label widget's text from its descendant labels (`RenderCore::widgetInfo`), so `navTo` / `focused().text` still see
  these rows. The **mouse aims at the cells**: clicking the verb runs it, clicking an arrow steps the pick, and clicking
  the row body only moves the cursor - so a click can't run a verb the pointer was never over, which matters because the
  element is invisible until the row is focused. Each cell hover-highlights and stops the click bubbling (Texts are
  created `LV_OBJ_FLAG_EVENT_BUBBLE`). That splits the two paths that used to share the row's `onClick`, so **keypad
  Enter is handled on the key bus instead** - LVGL routes it through the same `CLICKED` event the mouse uses, and only
  the row body should answer that one.
- [`menuDefs.ts`](../packages/retroplug/ui/screens/menu/menuDefs.ts) builds the start and instance menus over a
  `MenuContext` (stores + current values, rebuilt each render). Leaves call store methods directly, current values are
  baked into labels, and `browseThen` opens the OS dialog before applying. The instance menu runs project ops (Load /
  Save / New / Recent) and any tracker submenu first, then the three settings submenus - a System submenu (SameBoy
  model/highpass/fastBoot cyclers, Save/Load State + SRAM, New SRAM, Reset) / Project / Settings - and closes with the
  per-instance group (Add / Duplicate / Replace / Remove / Link Group), which is therefore the bottom of the menu.
  Settings holds a `Packs` row ([above](#placeholders-and-the-live-load)).
  **From Installed Packs**: a submenu row follows each of Load..., Add Instance and Replace Instance (`Load From
  Installed Packs` in the start menu and the instance menu, `Add From Installed Packs`, `Replace From Installed Packs`
  where Replace Instance shows), beside the verb rather than inside it, so each stays a one-press action. A row shows
  only when a loaded pack (installed or development) carries a ROM, and inside it a read-only `<pack name> <version>`
  header per pack, then a `<name> - <license>` row per ROM, packs fenced by separators. A pick copies the ROM into the
  user's roms folder ([spec/05](05-data-persistence.md#the-users-roms-folder)) and hands the copy to the same path a
  browse takes (`FileSelection`'s `resolvePath`, `addPath`, `replacePath`, the halves of `resolveLoad`, `browseAdd` and
  `browseReplace` after the dialog); a refused copy raises a `ROM Not Copied` notice, and a Replace pick sits behind the
  song guard. `MenuContext.packRoms` (optional; a context without it shows no row) returns the `PackRomsView` that
  [`ui/app/packRoms.ts`](../packages/retroplug/ui/app/packRoms.ts) builds from the pack listing and caches on its
  identity.
- [`Menu.tsx`](../packages/retroplug/ui/screens/menu/Menu.tsx) is the keyboard-driven tree renderer. The focus highlight
  is React state driven **only** by explicit nav / click / rebuild - never by LVGL `onFocus` events - so there's nothing
  for stray focus events to corrupt. It lays out the rows of the open submenus, scrolls to follow the cursor and
  **re-keys the inner scrollable View on `visibleKey`** - the same append workaround, forcing a full remount so every
  row mounts in JSX order. [`useMenuInput.ts`](../packages/retroplug/ui/screens/menu/useMenuInput.ts) holds the cursor,
  the open submenus and the capture and prompt state, and handles the keys and the pad: `useFocusGroup` claims the
  keypad; Enter → activate, Up/Down move the cursor, Left/Right → `onCycle(±1)`. `inputActive` (default true) holds the
  keys and the focus claim off for a `Menu` that is not the one with the keyboard (the Files cell). A row is drawn by
  [`MenuRow.tsx`](../packages/retroplug/ui/screens/menu/MenuRow.tsx) and a prompt by
  [`PromptOverlay.tsx`](../packages/retroplug/ui/screens/menu/PromptOverlay.tsx), neither with hooks; the sizes and
  colours are [`menuMetrics.ts`](../packages/retroplug/ui/screens/menu/menuMetrics.ts), and the flatten, cursor,
  scroll-follow and hold-repeat rules are pure functions in
  [`menuNav.ts`](../packages/retroplug/ui/screens/menu/menuNav.ts).
- The in-app file picker ([`fileBrowserMenu.ts`](../packages/retroplug/ui/screens/menu/fileBrowserMenu.ts)) builds its
  listing with `buildBrowseTree` (`browseTree.ts`), the builder Files shares: folders first, then files, each by name
  ignoring case, `..` up from below the root, and the picker's own header and `[Choose this folder]` row on top.

### The LVGL kit - [`@retroplug/ui-react`](../packages/ui-react)

- [`Box.tsx`](../packages/ui-react/ts/ui/Box.tsx) - a `<View>` with the LVGL default-theme chrome zeroed, caller style
  merged on top.
- [`useNativeEvent.ts`](../packages/ui-react/ts/ui/useNativeEvent.ts) - subscribes to the `lvgljs` `on`/`off` bus
  (`frame` / `key` / `resize` / …) with a stable listener + handler ref (no re-subscribe on inline closures).
- [`lv.ts`](../packages/ui-react/ts/ui/lv.ts) - typed `ViewEx` / `TextEx` / `CanvasEx`: the one place the lvgljs-ui
  components are cast, behind prop types for what native accepts. Plus
  [`PixelCanvas.tsx`](../packages/ui-react/ts/ui/PixelCanvas.tsx) (a crisp, aspect-kept frame canvas).
- [`useFramePoll.ts`](../packages/ui-react/ts/ui/useFramePoll.ts) - the frame-clocked polls: every-N-frames, and
  per-frame sampling deduped on a display signature.

### The shell's LVGL primitives - [`ui/lvgl/`](../packages/retroplug/ui/lvgl)

These touch the app's own window and focus model, so they stay in the shell rather than the kit.

- [`FocusProvider.tsx`](../packages/retroplug/ui/lvgl/FocusProvider.tsx) - owns the app-wide empty **"sink"** keyboard
  group's lifecycle so LVGL doesn't route arrows/Enter into clickable tiles. It deliberately does *not* claim the keypad
  itself (parent effects run after children's, so it would clobber a just-mounted menu).
- [`useFocusGroup.ts`](../packages/retroplug/ui/lvgl/useFocusGroup.ts) - the reusable claim-the-keypad dance: a
  `useLayoutEffect` builds a fresh group from ordered refs, focuses a target, `setKeyboardGroup(group)`, and on cleanup
  restores the sink (**never null**) and destroys the group.
- [`useWindowSize.ts`](../packages/retroplug/ui/lvgl/useWindowSize.ts) - the live window size reactive to `"resize"`;
  `requestWindowSize` / `isWindowSizeControlled` are the TS side of the `__rp_*` native window seam.
- [`StableSlot.tsx`](../packages/retroplug/ui/lvgl/StableSlot.tsx) - a fixed-position wrapper for one item of a
  reordering or type-swapping list, because lv_binding_js's `insertChildBefore` always appends: only the wrapper's
  single child ever changes.

The rest of `ui/` outside `screens/` is split by what it depends on: [`ui/hooks/`](../packages/retroplug/ui/hooks) holds
the one plain React helper left in the shell (`useStateRef`; the frame and re-render hooks are the React kit's);
[`ui/views/`](../packages/retroplug/ui/views) is the shell's side of a package's views - `viewSession.ts` (the pure
session controller), `useViewSession.ts` (the one effect the three renderers share), the pixels, readout and component
renderers, the window and tile slots - and `ui/input/appActions.ts` dispatches the contributed actions beside the
shell's own three; [`ui/host/`](../packages/retroplug/ui/host) is the native editor seam - `nativeHooks.ts` types every
`__rp_*` hook once, beside the render-job and open-path seams; and [`ui/app/`](../packages/retroplug/ui/app) holds the
app's own flows - the full-window overlays (`overlay.ts` + the close guard, project modals, file browser and song import
hooks), the unsaved-changes rows, the interactive save, and the background watchers (song, SRAM auto-save, N8 SD job,
Launchpad scan).

### Framework gotchas

Two behaviours of lv_binding_js (in the `deps/dpf.js` submodule) shape the UI code, and neither is visible from React.

**`insertChildBefore` always appends.** React reorders children through `insertChildBefore`, and the binding's
[comp.cpp](../deps/dpf.js/deps/lv_binding_js/src/render/native/core/basic/comp.cpp) ignores `beforeChild`, so a child
swapped at a stable React position (a tile becoming a menu, a type swap) or a mid-list insert lands at the END of the
LVGL child list, not at its source position. An insert lands where React meant it only when the parent has ≤1
child, so the two workarounds avoid an insert altogether: a stable per-id wrapper whose position never changes, with a
single swappable child (`StableSlot`, used by the grid and the tile views, [above](#the-grid---screensgrid)), or
re-keying the parent on the visible set, so every child mounts fresh and is appended in JSX order ([the
menu](#the-menu---screensmenu)). A tile, row or menu that renders in a confusingly wrong slot is almost certainly this.

**There is no font-family: the UI face is monospaced by SYMBOL SUBSTITUTION.** A component picks a font by pixel size
and nothing else: the TS style pipe turns `font-size` into an index
([text.ts](../deps/dpf.js/deps/lv_binding_js/src/render/react/core/style/pipe/text.ts)), and native maps that index onto
an `lv_font_montserrat_*` pointer
([font.hpp](../deps/dpf.js/deps/lv_binding_js/src/render/native/core/style/font/font.hpp)). That table is in a submodule
and names the symbols literally, so the face is changed by changing what the names POINT AT, not by asking for another
one. Every `LV_FONT_MONTSERRAT_*` in [lv_conf.h](../packages/native/src/lv_conf.h) is therefore 0, so LVGL compiles none
of its own; `LV_FONT_CUSTOM_DECLARE` declares the seven sizes the table uses; and
[`packages/native/src/fonts/lv_font_montserrat_{12,14,16,18,22,24,32}.c`](../packages/native/src/fonts) supply those
symbols, built from DejaVu Sans Mono. Regenerate them with [tools/gen-mono-fonts.sh](../tools/gen-mono-fonts.sh), which
also renames each file's uppercase include guard: lv_font_conv derives it from the filename, so it would otherwise be
the very `LV_FONT_MONTSERRAT_*` macro now set to 0, and the file would preprocess away to a missing symbol. So:

- Turning an `LV_FONT_MONTSERRAT_*` back to 1 is a duplicate-symbol link error, not a font change. Switch faces by
  regenerating, never in `lv_conf.h`.
- The generation keeps its FontAwesome pass: the `LV_SYMBOL_*` glyphs live in these same font files (the binding's
  [dropdownlist.cpp](../deps/dpf.js/deps/lv_binding_js/src/render/native/components/dropdownlist/dropdownlist.cpp) draws
  them), and without that `--font` they become placeholder boxes.
- The `.c` files are committed, as LVGL's own are, so a build needs no npm/network. They are added to the `lvgl`
  target in the root [CMakeLists.txt](../CMakeLists.txt), the archive the objects they replace came from, so nothing
  depends on static-link order.

The face is monospaced, but layout must not depend on that: the action-cycler row aligns its arrows with real widget
geometry rather than space-padding ([the menu](#the-menu---screensmenu)), and
[menu-action-cycler.test.ts](../packages/retroplug/test-ui/menu-action-cycler.test.ts) pins it.

### Game input - [`ui/input/useGameInput.ts`](../packages/retroplug/ui/input/useGameInput.ts)

Resolves each `"key"` bus code to a Game Boy button via `buildKeyToButton(bindings.keyboard)`
([keyCodes.ts](../packages/retroplug/src/keyCodes.ts)) and fires `backend.pressButton(focusedId, button, down)`. The
gamepad twin is `useGamepadInput`. Both route through `useHeldRouting`
([useHeldInput.ts](../packages/retroplug/ui/input/useHeldInput.ts)): a slot → routed-system map that drops OS
auto-repeat and sends each release to the system its press went to, so a held button never sticks on the wrong (or a
removed) instance. Releases are always processed, so opening a menu mid-hold can't strand a key down. Pinned by
[game-input.test.ts](../packages/retroplug/test-ui/game-input.test.ts).

---

## Roles and the protocol nodes (summary: see doc 04)

Two concepts touched throughout this doc belong fully to **doc 04**:

- **Roles.** A `RoleInstance = { kind, config }` is what serializes on a `SystemEntry`. A **system-role** (e.g.
  `"sameboy"`: model/highpass/linkGroup/fastBoot) is the *only* role config that reaches the live core: its live fields
  as its system node's settings and params in the published document, its construct-time ones in the build spec.
  **Feature-roles** (LSDj-sync, mGB, the asset overrides) are pure TS whose config **never** gets a C++ struct (an
  `lsdj-sync`'s mode decides its Game Boy node's capture, which does). The control-plane `RoleRegistry` (built by
  `buildAppRegistry`) attaches feature roles to a system by ROM identity
  ([`romProviders.ts`](../packages/retroplug/src/romProviders.ts)).
- **The protocol nodes.** A role whose work is the audio thread's runs as a script node of its own (its package's
  `ts/protocol.ts`; the controller session is the launchpad pack's,
  [`packages/launchpad/ts/nodes.ts`](../packages/launchpad/ts/nodes.ts)), which `buildGraph` places for each system that
  has the role ([`graph/protocolNodes.ts`](../packages/retroplug/src/graph/protocolNodes.ts)), beside the MIDI routing
  and the controller session it places from the project's settings. They are in the bundle every Engine embeds, inside
  the script host's **bare QuickJS audio context**: the distinct runtime, never shared with the control-plane runtime.
  Their settings are zod-free ([`settingsSchema.ts`](../packages/core/ts/settingsSchema.ts)), so the bundle holds
  no zod.

Doc 04 covers the nodes' ports and settings, what each does per block, the drift-exact PPQ clock in JS, and how
`buildGraph` places and wires them.

---

## Not yet built / deferred

- The `ui?` field on a `RoleType` (a role's own settings render descriptor) is present in the model but not yet
  consumed: it is the seam a role-owned settings UI will use (kit patching does not need it; `lsdj-assets` splices at
  construct).

The store graph is now **unified**: the plugin's control-plane bundle composes the one `composeAppStores` graph and
publishes it on `globalThis[Symbol.for("plugin")]`, and the editor's `StoreProvider` reuses it - so the editor and the
DAW get/setState path observe one model. The broader remaining feature gaps live in **doc 07**; this list is only the
TS-layer-local deferrals.

---

## Key files

| Concern | File |
|---|---|
| Native contract | [`src/backend.ts`](../packages/retroplug/src/backend.ts) · [`src/realBackend.ts`](../packages/retroplug/src/realBackend.ts) |
| Systems | [`src/systemsStore.ts`](../packages/retroplug/src/systemsStore.ts) · [`src/systemsList.ts`](../packages/retroplug/src/systemsList.ts) |
| Project | [`src/projectStore.ts`](../packages/retroplug/src/projectStore.ts) · [`src/projectConfig.ts`](../packages/retroplug/src/projectConfig.ts) |
| Config stores | [`src/recentStore.ts`](../packages/retroplug/src/recentStore.ts) · [`src/userConfigStore.ts`](../packages/retroplug/src/userConfigStore.ts) · [`src/bindingsStore.ts`](../packages/retroplug/src/bindingsStore.ts) |
| Services | [`src/fileSelection.ts`](../packages/retroplug/src/fileSelection.ts) · [`src/fileWatcher.ts`](../packages/retroplug/src/fileWatcher.ts) · [`src/sramAutoSave.ts`](../packages/retroplug/src/sramAutoSave.ts) |
| Composition | [`src/pluginControlPlane.ts`](../packages/retroplug/src/pluginControlPlane.ts) · [`src/appStores.ts`](../packages/retroplug/src/appStores.ts) · [`src/appHost.ts`](../packages/retroplug/src/appHost.ts) |
| UI | [`ui/main.tsx`](../packages/retroplug/ui/main.tsx) · [`ui/App.tsx`](../packages/retroplug/ui/App.tsx) · [`ui/screens/grid/`](../packages/retroplug/ui/screens/grid) · [`ui/screens/menu/`](../packages/retroplug/ui/screens/menu) · [`ui/lvgl/`](../packages/retroplug/ui/lvgl) · [`ui/app/`](../packages/retroplug/ui/app) · [`ui/host/`](../packages/retroplug/ui/host) · [`ui/hooks/`](../packages/retroplug/ui/hooks) |
| Protocol nodes (doc 04) | [`packages/*/ts/protocol.ts`](../packages/core/ts/protocol.ts) · [`packages/launchpad/ts/nodes.ts`](../packages/launchpad/ts/nodes.ts) · [`src/graph/protocolNodes.ts`](../packages/retroplug/src/graph/protocolNodes.ts) · [`launchpad/ts/control/placer.ts`](../packages/launchpad/ts/control/placer.ts) |
