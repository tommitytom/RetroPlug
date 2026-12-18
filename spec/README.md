# RetroPlug — architecture spec

This directory is the single source of truth for the RetroPlug architecture - the implementation in
[`packages/native/`](../packages/native) (C++ shell), the graph libraries in the workspace packages
[`node-sdk`](../packages/node-sdk), [`graph-runtime`](../packages/graph-runtime), [`core`](../packages/core),
[`dsp`](../packages/dsp), the consoles' contract in [`system`](../packages/system) and the Game Boy in
[`sameboy`](../packages/sameboy) (every other console is a pack in its own repo, as the Mesen pack is) with the host
MIDI nodes in [`host-io`](../packages/host-io), the box's device nodes [`device-io`](../packages/device-io), the test
nodes [`devtest`](../packages/devtest) and the Everdrive N8 pack [`n8`](../packages/n8) (BlipToaster's pack is a
separate private dev pack in its own ROM repo, not in this tree), and [`packages/retroplug/`](../packages/retroplug) (TypeScript
+ React/LVGL UI).

The guiding principle is one sentence:

> **Native owns bytes and cores; TypeScript owns meaning.**

Native (C++) owns the emulator cores, their raw bytes, and the real-time audio thread; it makes no
policy decisions. TypeScript owns everything with meaning — system identity, ROM classification,
paths, the project model and its serialization, config, roles/DSP behaviour, routing, and the UI —
and drives native through one narrow `Backend` RPC surface.

## Status

The port is complete. RetroPlug is a single build: the older **legacy** build (the twin
`Plugin*.cpp` DSP/UI, its own `packages/ui/` and `packages/cli/` trees, and the old generated RPC client) has been
deleted, the transitional target suffix dropped, and the plugin identity reverted to the canonical
`RetroPlug` strings. These docs describe that build in the present tense. What remains is
**feature work, not migration** — a handful of gaps (the raw LSDj Keyboard mode, NES per-mapper
expansion sub-channels, the 4-byte MIDI-out cap) tracked, with the rest of the open work, in
[07-remaining-work.md](07-remaining-work.md).

## The documents

| Doc | What it covers |
|---|---|
| [00-overview.md](00-overview.md) | The front door: what RetroPlug is, the thesis, the artifact set (clap/vst3/vst2/au/jack + standalone + test hosts), the package layout, a one-screen component map. |
| [01-architecture.md](01-architecture.md) | **The canonical runtime model.** The three hosts over one Backend RPC surface (the capability facets); control plane vs audio thread; the command ring, the graph the engine runs on, the `SnapshotRegistry` read door, the release ring; the QuickJS runtimes (the control plane's, and each Engine's script host); the threading/ownership invariants. Other docs reference this one. |
| [02-native-host.md](02-native-host.md) | The C++ host (`packages/native`): the full RPC surface + its facets, `Engine` + `EngineInvoker` + the graph requests (each block's plan, the documents TS builds: routing as wiring, host shapes), `SnapshotRegistry` internals, the build seam a console's node carries to its own package, the script host the TS nodes run in (the MIDI routing, the controller session and the protocol nodes), the host I/O nodes, and the console packages the products list. |
| [03-ts-layer.md](03-ts-layer.md) | The TypeScript layer (`packages/retroplug`): the `Backend` interface, the stores + the reconstruct-in-place idiom, the control-plane composition, the `__rp_*` hooks, and the React/LVGL UI. |
| [04-roles-protocol-nodes.md](04-roles-protocol-nodes.md) | The role model (system-role vs feature-role) and the protocol nodes: a script node per role, the MIDI routing and the controller session, their ports and settings, the drift-exact PPQ clock in JS, the zod-free settings schema, and how `buildGraph` places them. |
| [05-data-persistence.md](05-data-persistence.md) | The project model and `.rplg` (thin vs export), DPF get/setState, the config schemas, the forward-tolerant-read + version-stamp policy, the LSDj sav codec, and SRAM auto-save. |
| [06-build-test.md](06-build-test.md) | How the build works, the pnpm scripts, and the headless verification loop — which command proves which kind of change. The practical "how do I verify a change" doc. |
| [07-remaining-work.md](07-remaining-work.md) | Open work only: a checklist (before merge, the package split, the engine, renders and kits, the Pico, feature gaps and the SDL standalone) whose lines link each item's detail, then what is deliberately deferred. The commit that finishes an item deletes it. |
| [08-profiling.md](08-profiling.md) | **Built** (behind `RETROPLUG_PROFILE`, `pnpm profile`). A benchmark harness that profiles the DSP-thread JS runtime — allocations/GC — under an mGB + heavy-MIDI workload: the refcount-churn reframe, the off-RT `renderAudio` harness, in-process QuickJS allocator instrumentation, the agent-friendly tool tier, and CI gates. |
| [09-cli-debugging.md](09-cli-debugging.md) | **Built** (the plumbing tier). The CLI as a scriptable ROM-test harness: the session runner + `Timeline` + WAV/screenshot output, the compiled-in `render` subcommand, and the debug RPC facet a console pack's debugger is surfaced through (the Mesen pack's NES: decoded APU/PPU state, CPU/memory peeks + poke, breakpoints, trace, profiler, cc65 labels), so an agent can drive a NES and assert on its state. |
| [10-multichannel-audio-out.md](10-multichannel-audio-out.md) | **Built.** Outputting the individual console sound channels of one instance: Game Boy → 8 outputs (a stereo pair per channel, via a tracked SameBoy tap), and a console pack's own tap (the Mesen pack's NES: 5 mono stems or the hardware "stereo-mod" pins). One mode-driven host seam (`channelLayout()` + a lane-counted `finishBlock`, with the graph TS builds wiring each stream to its lanes), the `channelSplit` / `pinSplit` / `stereoPinSplit` plugin options (menu rows `Channels` / `Pins` / `Stereo Pins`; a stereo stream takes a lane pair, a mono one a single lane, so the NES fits 8 outputs - except `Stereo Pins`, which spends a pair per pin so each is its own DAW track), and a `renderAudioPerChannel` CLI RPC feeding multichannel / per-stereo / per-mono WAV export. |
| [11-ui-rendering.md](11-ui-rendering.md) | **Built.** Rendering a system to WAV from the `System > Render` menu or `retroplug-cli render` as an engine job on the offline pool - a fresh instance built from a *copy* of the live SRAM/savestate (never the running core). A shared `src/render/` library run by a bare-QuickJS `RenderHost` (own `Engine`, no txiki, continuous blocks) on a pool worker; one `engineRun` promise, cancellable, surviving editor close; the `RenderJobs` list behind the tile elapsed-duration/cancel badge; and the render baseline that holds the bytes. |
| [12-dynamic-parameters.md](12-dynamic-parameters.md) | **Built** (CLAP + VST3; other formats keep their construct-time names). Per-ROM named DAW automation lanes mapped to mGB / BlipToaster MIDI CCs: the fixed-pool / mutable-descriptor contract the two formats actually permit, the DPF fork's `requestParameterInfoUpdate()` + re-declare-and-diff behind an opt-in macro, the plugin's CC slot pool and its `__rp_parameterMapJson` seam, and the real-Reaper check that proves a host acts on the flag. |
| [13-subsystems.md](13-subsystems.md) | **The index of everything else.** One short entry each for the subsystems the docs above do not cover: the common tracker interface (`packages/tracker/ts/`), risa, smsggdj, the LSDj HD player, the Everdrive N8 hardware bridge, Launchpad, the controller role, the pico firmware, `retroplug-sdl`, the Node addon, and the node graph the engine runs on. What each is, where it lives, and which command proves a change to it. |
| [14-hosts-harnesses.md](14-hosts-harnesses.md) | **The hosts and harnesses.** The checks that run RetroPlug inside something else, and the guard they run under: the Reaper leg's editor and multi-instance checks and its Windows twins, Renoise, the three SDL harnesses and the device guard that proves no real card, capture card or serial device was opened, and `retroplug-cli` as a consumer repo's whole test runner. |

## Reading order

- **New to the codebase?** [00](00-overview.md) → [01](01-architecture.md), then dip into
  [02](02-native-host.md) / [03](03-ts-layer.md) for the side you're working on.
- **Changing code and want to verify it?** Go straight to [06-build-test.md](06-build-test.md).
- **Working on the port itself?** [07-remaining-work.md](07-remaining-work.md) is the map of what's left.
- **Looking for a subsystem you can't find above?** [13-subsystems.md](13-subsystems.md) - trackers,
  hardware bridges, and the non-plugin hosts.
- **Running a DAW, the SDL standalone or a consumer's tests outside the headless tiers?**
  [14-hosts-harnesses.md](14-hosts-harnesses.md).

## Provenance

`spec/` replaces three older planning directories (`porting/`, `architecture/`, and
`packages/retroplug/plans/`) whose content had drifted out of sync with the code and with
each other. This set describes the architecture **as it is today**; forward-looking work lives under
a clearly-labelled "Not yet built / deferred" heading in each doc, and is inventoried in
[07-remaining-work.md](07-remaining-work.md), whose Deferred section records what is intentionally not planned.
