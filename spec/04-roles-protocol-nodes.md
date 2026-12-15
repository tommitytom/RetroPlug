# 04 - Roles & the protocol nodes

Roles are how RetroPlug attaches *meaning* to a system without teaching the C++ cores anything.
A role is a `{ kind, config }` pair keyed by a string; the core treats `config` as an opaque
per-kind blob. Everything specific to a system (a backend's emulator knobs, or an optional
feature like LSDj sync or mGB passthrough) is a role, so the cores stay free of backend/LSDj/mGB
knowledge. Cores are built **bare** (the legacy build said so with a `setSniffDefaultRoles(false)` call; there is none now); every feature behaviour lives in
TypeScript, and a role whose work is the audio thread's runs as a **protocol node**: a TS script node
of its own in the engine's graph (two for `lsdj-sync`, one each way between the host and the cart),
which `buildGraph` places for each system that has the role.

This is the sharpest expression of the thesis (*"native owns bytes and cores; TypeScript owns
meaning"*): the same node code runs over a `Block` stand-in in the unit tests and on the audio thread
in the script host, and native carries the bundle and each node's settings without interpreting
either. Until B3b ([modular-graph-phase-b3b-design.md](../docs/modular-graph-phase-b3b-design.md)) one
TS DSP kernel ran every role inside one script node; each role is its own node now, and the kernel is
gone.

This doc covers the role model and the protocol nodes end to end. For the runtime plumbing the nodes
ride on (the command ring, the QuickJS runtimes, the audio-thread ownership model), see
[01-architecture.md](01-architecture.md); this doc references those concepts rather than
re-explaining them. For the C++ script host the nodes run in, see [02-native-host.md](02-native-host.md).

## The two role kinds

| | **system-role** | **feature-role** |
|---|---|---|
| Carries | a backend's live emulator knobs | a feature's settings (a sync mode, an asset override) |
| Attached by | backend/core kind | ROM identity (a `RomProvider`) |
| `category` | `"system"` | `"feature"` |
| Examples today | `sameboy`, `mesen` | `mgb`, `lsdj-sync`, `risa-sync`, `lsdj-assets` |
| Config reaches the live core? | **yes**: the only role config that does, its live fields as its system node's settings and params | **no**: its config never gets a C++ struct |
| Where behaviour lives | inside the core (its system node applies the fields) | its protocol node, when it has one; otherwise the control plane (an asset override is folded into the ROM there) |

The dividing line is load-bearing: **only a system-role's config reaches the live emulator**, as its
system node's knobs in the graph document the project publishes and, for the fields read at construct, the
build spec. A feature-role's config is pure TS: for a role with a protocol node it travels only as that
node's settings in the same document (below), and for `lsdj-sync` it also decides one knob of its Game Boy's
node, the serial-out capture its decoder needs.

## The role model

Five pieces make up the generic model, in [systemRoles.ts](../packages/core/ts/systemRoles.ts).
It is a runtime registry (the legacy build had a native `RoleConfig` tagged union and hardcoded if/else
chains in its place; neither exists now).

### `RoleInstance`: what serializes

```ts
interface RoleInstance { kind: string; config: Record<string, unknown>; }
```

A system carries an ordered `RoleInstance[]`. This is the persisted form (part of `SystemEntry`);
config is an opaque per-kind blob whose schema the role owns.

### `RoleType`: a registry entry

Contributed by the built-ins (or, eventually, an extension). Fields
([systemRoles.ts:52](../packages/core/ts/systemRoles.ts#L52)):

| Field | Meaning |
|---|---|
| `kind` | the string key (for a system-role, `kind` IS the core, e.g. `"sameboy"`) |
| `category` | `"system"` or `"feature"` |
| `schema` | a zod schema whose `.parse` fills defaults + clamps a partial/invalid config into a full one; `.parse({})` yields the default config |
| `onConstruct?` | a load-time hook that transforms the resolved `ConstructSpec` just before the boot puts its resources (ADDITIVE by contract: seed only what's otherwise absent) |
| `ui?` | **deferred**: a UI-thread behaviour + settings render descriptor (see [Not yet built](#not-yet-built--deferred)) |

A role type says nothing about the audio thread. Which role kinds have a protocol node, and which node
each is placed as, is one table beside `buildGraph` ([Store → graph](#store--graph)), not a field here:
the node types are code in the bundle every Engine embeds, so that is a fact of the bundle, and two of
the three publishers that need it hold no registry.

### `RoleRegistry`: the kind-keyed store

[`RoleRegistry`](../packages/core/ts/systemRoles.ts#L94) holds a `Map<kind, RoleType>`
plus a list of `RomProvider`s:

| Method | Behaviour |
|---|---|
| `registerRole(t)` / `registerRomProvider(fn)` | populate the registry |
| `roleType(kind)` | look up a `RoleType` |
| `systemRoleFor(core)` | the `"system"` role whose kind === the core, or none |
| `defaultRoles(core, platform, header, embeddedRom)` | the default `RoleInstance[]` for a fresh system: the core's config role (if any) followed by every provider's feature-role suggestions, each `schema.parse`d |

### `RomProvider` + `RomContext`: feature-role attachment

A `RomProvider` inspects a freshly-classified ROM and returns the feature roles to attach. It is the
TS replacement for the legacy build's C++ `RomSniffer` default-role step (gone):

```ts
type RomProvider = (rom: RomContext) => RoleInstance[];
// RomContext = { platform, core, header (cartridge title @ 0x134), embeddedRom }
```

The built-ins ([romProviders.ts](../packages/retroplug/src/romProviders.ts)) match on ROM
identity:

| Provider | Match | Attaches |
|---|---|---|
| mGB | embedded marker `"mgb"`, or cartridge title starting `MGB` | `mgb` |
| LSDj | cartridge title starting `LSDJ` (stock or arduinoboy build) | `lsdj-sync` (`midiSync`) and `lsdj-assets` |
| NES | every NES ROM | `nes-n8-midi` |
| smsggdj | the SMSGGDJ build marker, on a Master System or Game Gear | `sms-sync` (`machine` the platform) |
| risa | its iNES 2.0 header fingerprint (MMC5 + a 64 KB battery) | `risa` and `risa-assets`, and `risa-sync` for a build with the `RISA-SYNC` marker |
| BlipToaster | the `bliptoaster` marker in the ROM head | `bliptoaster` and `bliptoaster-assets` |

The embedded-ROM **marker** is the only signal for a baked-in synth, whose bytes never reach TS, so
its header is empty and the provider matches on the marker instead. ROM providers are registered into
the **control-plane** registry only; the script-node bundle never sees a role, a schema or a provider.

### `onConstruct` hooks

`onConstruct` runs at boot time for each role actually attached to a system (so it is inherently
ROM-gated), transforming the resolved `ConstructSpec` before its resources are put. What it may read comes
from the host contract ([host.ts](../packages/core/ts/host.ts)): `Host<"files" | "png">`, i.e. the `files` group
(`readFile`, `fileExists`, `writeFile`, `writeFileAtomic`) and the `png` group (`encode`, `decode`), which is
the surface's builder's to satisfy. It gets no store and no backend. What it writes into the spec is what the
system's node names: its `romBytes` become the `rom` resource's bytes, its `sramBytes` a battery seed's.

LSDj's empty-sav seed ([@retroplug/lsdj's app module](../packages/lsdj/ts/app.ts)) is the plainest: a
fresh LSDj cart with no save data runs a 12-15 s cartridge self-test on boot. When nothing else will seed
the battery (no savestate, no SRAM blob, no on-disk `.sav` for the boot to read) the hook hands it a valid
empty sav via `savFromJson("{}")`, which becomes an `sram` resource, so LSDj boots straight to the song screen. It
is additive: the spec is returned untouched when real save data is present. The asset roles' hooks fold their
overrides into the ROM bytes the same way, and the resource helper puts the folded image as the `rom` resource.

### Where derivation happens in the store

[SystemsStore](../packages/retroplug/src/systemsStore.ts) drives the registry:
`defaultRoles(...)` reads a `ROLE_HEADER_LEN = 0x150` header prefix and calls
`registry.defaultRoles(...)`
([systemsStore.ts](../packages/retroplug/src/systemsStore.ts)); `applyConstructHooks`
folds each attached role's `onConstruct` over the spec before the boot puts its resources
([systemsStore.ts](../packages/retroplug/src/systemsStore.ts)). See
[03-ts-layer.md](03-ts-layer.md) for the surrounding store idioms.

## The built-in roles

The control-plane registry ([appHost.ts](../packages/retroplug/src/appHost.ts) `buildAppRegistry`)
is an `AppRoleRegistry` over the live roles and ROM providers registries
(`src/contributions/appRegistries.ts`, seeded by `src/generated/packages.ts`), adopting what a later commit adds at its
next read. The list is every package's `app` module concatenated in the
product's order (docs/modular-graph-phase-f1-design.md section 3), so a role is an object its owning package
exports (a `RoleType`, not a `register*` call): the system roles, the sync roles, the asset and marker roles
(`lsdj-assets`, `risa`, `risa-assets`, `bliptoaster`, `bliptoaster-assets`) and their packages' providers all
arrive that way. The shell's own `app` module ([app.ts](../packages/retroplug/src/app.ts)) contributes nothing: every
console, cart and app that contributes a role has its own package, and the controller's app is
[@retroplug/lsdj-launchpad](../packages/lsdj-launchpad/ts/app.ts)'s, a bridge package that depends on the controller
and on LSDj and is depended on by neither.

**System roles** ([@retroplug/sameboy](../packages/sameboy/ts/app.ts),
[@retroplug/mesen](../packages/mesen/ts/app.ts)), each owned by the package whose core it configures, keyed by core
value, each enum a label mirroring a native enum (the label tuples in
[@retroplug/sameboy/ts/enums.ts](../packages/sameboy/ts/enums.ts) and
[@retroplug/mesen/ts/enums.ts](../packages/mesen/ts/enums.ts)), which is what a `.rplg` saves and what the system
node reads:

| Role | Config (zod, defaults) |
|---|---|
| `sameboy` | `model` (`"cgbC"`), `highpass` (`"accurate"`), `linkGroupId` 0-255, `fastBoot` bool (true), plus the display group (`colorCorrection`, `dmgPalette`, `lightTemperature`) |
| `mesen` | one role for every Mesen platform, so the knobs are per-platform and the menu gates each group. NES: `region`, `removeSpriteLimit`, `apuLatencyMs`, the cartridge-accuracy pair (`s5bNoise` / `mmc5PhaseReset`, both defaulting to `"n8"`), `expansionVolume` (the cartridge sound chip's level, percent of unity: the same value the cart node rescales into a connected N8's `master_vol`), `channelExportMode`, `sdRoot`. SMS/GG: `enableFm` |

Not every system-role field is live. The live ones are the system node's knobs (below);
`channelExportMode`, `sdRoot`, the FIFO profile and its two overrides, the N8 link and its round trip, and
SMS `enableFm` are read only when the core is **constructed**, so an edit is a rebuild the same call makes:
`setRoleConfig(id, …)` builds a new system under a new id with the battery carried, and no `reset(id)` follows
it: code written against the old contract may still issue one, and a reset of the old id resets its replacement
([03](03-ts-layer.md) has the construct-time paragraph and the forwarding). (`region` is read at construct too, and
is also a knob: a live edit resets the core, as switching a console's region would.) `sdRoot` is the host directory the
emulated EverDrive N8 SD card maps to (`"/"` on the card), for a NES ROM that pulls its data off the cartridge;
empty means the core's own scratch card: each build takes a fresh one, so a rebuild (a reset included) empties it, and
a card worth keeping is a picked folder. The scratch card is `retroplug-sd-<pid>-<random>` under the system temp
directory, made with the FIFO by exclusive creation (a name or symlink already there is refused and another suffix
tried; mode 0700) and removed when the FIFO is destroyed; each new FIFO also sweeps the scratch cards of pids that are
gone (a killed host never runs a destructor), as the Mesen scratch root is. With no temp directory the card is empty and
every path of it is refused, never the working directory. A running ROM is held to the card as the host's own route is:
`NesEverdriveFifo::toHostPath` refuses (open, info and delete answer `FAT_NO_FILE`, dir-load and mkdir `FAT_NO_PATH`) a
path with a `..` part, a second leading `/`, a `\`, `:` or control character, a segment ending in `.` or a space or a
Windows device name, one that resolves outside the card by `weakly_canonical` (a symlink out), or one that reaches a
dangling symlink (a write would create its target); and a delete of the card's root (an empty or `/` path) answers
`FAT_NO_FILE`. The System submenu's `SD Card: <folder>` row (`Scratch` when unset) opens the
host's folder dialog and sets `sdRoot`, and `Use Scratch SD Card`, shown only with a folder set, empties it; both are
Mesen's `system.settings` rows, shown for an NES system whose `mesen` role is attached. The NES's storage
(`rp.system.storage/1`, [02](02-native-host.md#device-nodes-their-links-and-capability-jobs)) is that card,
the N8 FIFO's folder, labelled "SD Card", and Files browses it. Reading back what such a ROM sends
is `drainCoreBytes` ([09](09-cli-debugging.md)). A ROM can also skip the CPU entirely: `CMD_F_FRD_MEM` has
the emulated MCU read the open file straight into cartridge memory over the PI bus, which `MesenNesSystem`
backs for two windows: the CHR-RAM window (PI `0xC00000`) and PRG, flat from the PRG chip's base whatever the mapper
banks (PI offset N is PRG offset N, so a 64 KB PRG's fixed bank 3 is at `+0xC000`). SRAM and CHR-ROM are refused.
A PRG write is a plain write into Mesen's PRG buffer, as the N8's core makes, never through the CPU bus; it bypasses
Mesen's debugger, so its disassembly cache and CDL go stale if DMA'd code is traced, and a savestate keeps DMA'd PRG
only on the mappers that flash themselves. That transfer's duration is modelled from the rate
measured on real hardware, so the ROM's wait loop spins about as long here as it does on a console. The whole
range the ROM asks for is validated before a byte moves, so a request that overruns the window answers an Edio
error (`0x13`) and leaves both the cartridge and the file pointer untouched, even when the file would have run out
first.

While that transfer is in flight the MCU holds the cartridge bus, as on a console (measured on PAL: a free-running DMC
tone is damaged in proportion to the DMA rate, a stopped DMC is clean). A DMC sample fetch from cartridge space inside
the modelled window is answered `$00` (an assumption: the real value is unmeasured) and counted in
`n8.dmcFetchesDuringDma`; an ordinary CPU read from cartridge space (`$4020`-`$FFFF`, not the FIFO registers) is only
counted, in `n8.cartReadsDuringDma`, never corrupted, so a ROM that waits on `$40FF` from a loop in PRG still works
while a test can assert the loop runs from RAM. Both are cumulative `getCoreCounters` entries
([09](09-cli-debugging.md)), fed by a read observer (`NesMemoryManager::SetCartReadHook`) the FIFO role installs. The
hook is installed only while a transfer's window is open (always on it cost the render about 4%, now 0.5%) and is
switched only on the core's thread, and a region reset closes an open window. A DMA with no clock source has no window,
so it counts nothing.

`fifo` (plus the `fifoDepth` / `fifoBytesPerSecond` overrides) says how faithfully that FIFO behaves
like the cartridge's. It defaults to `"instant"` (unbounded and delivered immediately, which is what
every existing test assumes), and `"hardware"` opts in to 2048 bytes deep, dropping when full, fed at
the wire's ~150 KB/s. Both of those absences hide a bug class rather than being bugs: a ROM that
cannot lose a byte never has its recovery path exercised, and one handed a whole chunk atomically is
never starved mid-structure. `getCoreTransportStats` reports both queue depths and the cumulative
drop count ([09](09-cli-debugging.md)).

**Roles with a protocol node**: each is its package's `app` module contribution
(`mgb` in [@retroplug/mgb](../packages/mgb/ts/app.ts), `nes-n8-midi` in [@retroplug/n8](../packages/n8/ts/app.ts),
`risa-sync` in risa's pack ([its repo](https://github.com/tommitytom/RetroPlug-risa/blob/main/ts/app.ts)), `sms-sync` in smsggdj's pack
([its repo](https://github.com/tommitytom/RetroPlug-smsggdj/blob/main/ts/app.ts)), `lsdj-sync` in [@retroplug/lsdj](../packages/lsdj/ts/app.ts)),
and each states its kind, its zod config schema (the shape the stores parse, persist and hand the node as its
settings) and, for LSDj, the seed hook. What each does on the audio thread is its node's
([The protocol nodes](#the-protocol-nodes)):

| Role | Node | Config |
|---|---|---|
| `mgb` | `rp.mgb.midi` | none |
| `nes-n8-midi` | `rp.n8.midi-to-fifo` | none |
| `risa-sync` | `rp.risa.sync` | none |
| `sms-sync` | `rp.smsggdj.sync` | `machine`: `"sms"` or `"gg"` |
| `lsdj-sync` | `rp.lsdj.sync`, and `rp.lsdj.serial-out` after its Game Boy | `mode` (an `LsdjSyncMode`, default `midiSync`), `tempoDivisor` 1-8, `autoStart` |

The MIDI routing and the control-surface controller are **project settings**, not roles
([05-data-persistence.md](05-data-persistence.md)): `buildGraph` places a node for each from the
project's settings, as it places a protocol node for a role.

## Which config reaches the live core

A running emulator hears a config edit one of two ways, both the graph's: its system node's settings, in the
next document the project publishes, or a param of that node, set live with `setParam`
([modular-graph-phase-c2-design.md](../docs/modular-graph-phase-c2-design.md); how the node gives them to its
core is [02-native-host.md](02-native-host.md)'s):

| Change | Path | Reaches |
|---|---|---|
| a system's gain (`setGain`) | `setParam("sys-<id>", "gain", dB)`, no publish | the node's `gain` param, at the start of the next block |
| a **system-role** edit moving a setting field (a model, a palette, a NES's region) | a publish | the node's settings, given to the core at the start of the first block of the plan that carries them |
| a **system-role** edit moving only a param (a NES's `expansionVolume`) | `setParam`, no publish | the node's param, at the start of the next block |
| a **system-role** edit moving a construct-time field (noted above) | a rebuild, in the same call | a new system node, built from the new value; a `reset` of the old id resets it |
| a **feature-role** config edit | a publish, for a role with a protocol node | its protocol node's settings; for `lsdj-sync`, its Game Boy node's capture too |
| `reloadOnRomChange` | *(none)* | TS's file watcher alone |

[`SystemsStore.setRoleConfig`](../packages/retroplug/src/systemsStore.ts#L568) merges the partial and
re-parses through the role schema. For the core-config role (its kind is the system's core) it compares the
system node's knobs before and after (`systemKnobs`,
[graph/buildGraph.ts](../packages/retroplug/src/graph/buildGraph.ts)): a setting field that moved publishes,
the document carrying any param that moved with it; a param that moved alone goes to `backend.setParam`; an
edit moving neither reaches nothing. The node value-guards each knob as it gives it to the core, so a document
that carries every knob again moves only what changed (moving `highpass` never restarts the model). A Game
Boy's link group publishes as wiring.

A **feature**-role config edit takes a different path: `setRoleConfig` updates TS state and, for a
role that has a protocol node, publishes the graph (`setOnGraphChange` → `ProjectStore.publishGraph`),
in which that node's settings are the role's parsed config; the planner hands the node its new settings
at the plan swap (`onSettings`), keeping the instance and its state, since every protocol node reshapes.
An edit to a role with no node (an asset override) changes no document. Then `markDirty` fires the
systems `onChange` → the project's `onSystemsChange`
([projectStore.ts:215](../packages/retroplug/src/projectStore.ts#L215)) for the structure's
observers. The core hears one thing of it: an `lsdj-sync`'s mode decides its Game Boy node's
`serialOutCapture`, which `rp.lsdj.serial-out` decodes in the two MIDI-out modes: `drive` for MI.OUT, where
the core plays the Arduinoboy that clocks LSDj, and `listen` for master sync, where LSDj clocks itself; `off`
in every other mode. It follows the mode the placed node actually runs, the MI.MAP controller's forced one
included (`serialOutCaptureFor`, [graph/serialCapture.ts](../packages/retroplug/src/graph/serialCapture.ts)), and
rides the document that hands the decoder its new mode, so the capture and the decoder change in the same
block and no byte captured in one mode is decoded in the other.

## The protocol nodes

Eight TS node types, each a `defineNode` the script-node bundle registers: the MIDI routing, a protocol
node for each role that has one, the control-surface session, and LSDj's serial-out decoder, the `lsdj-sync`
role's second node. Seven are their packages' protocol modules (`core`'s `rp.midi.route`, then `mgb`'s, `lsdj`'s
two, `n8`'s, `smsggdj`'s and `risa`'s), which the generated bundle entry
(`src/generated/scriptNodes.ts`) imports and sorts by span label;
the eighth, `rp.launchpad.session`, is the launchpad pack's
([packages/launchpad/ts/nodes.ts](../packages/launchpad/ts/nodes.ts), its node module
[ts/controllerSession.ts](../packages/launchpad/ts/controllerSession.ts)).
[script/bundle.ts](../packages/retroplug/src/script/bundle.ts) is the
entry point only: importing it registers. Each is its protocol's glue around pure functions that stay
where they were (the Arduinoboy and master-sync decoders in `lsdjArduinoboy.ts`, `routeTarget` in
`midiRouting.ts`, `risaLocate` / `risaArmPacket` in `risaSync.ts`, `syncLevelsFor` in `smsSync.ts`,
`walkTicks` in `ticks.ts`, the LSDj keyboard map and link bytes), and each is held to the kernel it
replaced by the recorded digests of
[ProtocolNodes.test.cpp](../packages/native/test/engine-graph/ProtocolNodes.test.cpp), but for the host
MIDI out of MI.OUT and master sync, which `rp.lsdj.serial-out` sends at each byte's frame in the block the
core captured it, where the kernel sent it at frame 0 of the block after: that differs by design
([lsdj-serial-out-design.md](../docs/lsdj-serial-out-design.md)), and the cases carrying it hold the
decoder's recorded digests.

| Type | Placed for | Inputs | Outputs | Settings |
|---|---|---|---|---|
| `rp.midi.route` | the project (`routing`) | `midiIn` | `sys-<id>` for each system, in slot order | `mode` (a `MidiRouting`, default `sendToAll`), `systems` (the ids in slot order) |
| `rp.mgb.midi` | `mgb` | `midi` | `serialIn` | none |
| `rp.n8.midi-to-fifo` | `nes-n8-midi` | `midiIn` | `midi` | none |
| `rp.risa.sync` | `risa-sync` | none (the transport) | `bytes` | none |
| `rp.smsggdj.sync` | `sms-sync` | none (the transport) | `bytes` | `machine` |
| `rp.lsdj.sync` | `lsdj-sync` | `midi`, `launches` | `serialIn`, `buttons` | `mode`, `tempoDivisor`, `autoStart` |
| `rp.lsdj.serial-out` | `lsdj-sync`, after its Game Boy | `serialOut` | `midiOut` | `rp.lsdj.sync`'s (it reads `mode`) |
| `rp.launchpad.session` | the project's controller (`controller`) | `controllerIn` (events), `controllerConnected` (control) | `controllerOut`, `launches`, `midiOut` | `app`, `target`, `systemId` (resolved: 0 is none), `appConfig` (parsed), `songRowTicks`, `anchorRows`, `anchorSeq` |

**How they are written.** Against the `Block` API, as the bench's pass-through is: indexed loops over the
input `Message` views, `send` on the node's own ports, state and the tick counter on the instance (made in
`create`), nothing allocated per block. Measured, the routing, mGB, N8 and LSDj MIDI-sync nodes, and
LSDj's serial-out decoder in master sync and MI.OUT, allocate nothing in a warm block, JS or native
([08-profiling.md](08-profiling.md)); what still allocates is work that makes something: risa's arm packet
on a start or a seek, and the controller session's surface diff and launches. Every type declares
`reshapes`, so a settings change keeps the instance and its state, even one that changes its ports (the
routing node's outputs follow the systems); a system removed and added again gets fresh nodes.

**What each does per block:**

- **`rp.midi.route`** fans the host's MIDI out to the systems: each message goes, at its own frame and
  in the order it came, to every system (`sendToAll`, and always for a SysEx or a system message), or to
  one by its channel's position among them (`fourChannelsPerInstance`: channel / 4, `oneChannelPerInstance`
  and `midiChannelToInstance`: the channel, each modulo the system count), by `routeTarget`'s arithmetic.
  `midiChannelToInstance` hands its target a copy with the channel rewritten to 0, from a buffer made once.
  System order is authoritative: the positional modes route by a system's index in `systems`. Its layout
  refuses two systems under one id. `routeBlock`, the pure twin in `midiRouting.ts`, is the reference the
  node's test holds every mode to ([midi-route.test.ts](../packages/core/ts/test/midi-route.test.ts)).
- **`rp.mgb.midi`** sends each routed message's bytes as one `serialIn` message at its frame, which is all
  mGB listens for (the system node applies a message's bytes in order at its frame).
- **`rp.n8.midi-to-fifo`** sends each routed message whole to the NES core's `midi` input, which feeds the
  always-attached N8 FIFO. Its input is `midiIn` because its output is named for the system input it
  feeds, as every protocol node's is.
- **`rp.risa.sync`** drives risa's N8-FIFO host-sync receive path from the transport alone: on a rise, or a
  ppq discontinuity while playing (a seek or a loop), a 5-byte arm+locate computed from the block-start
  ppq, flushing the FIFO (`RP_MESSAGE_FLUSH`), then START; on a fall, STOP; while playing, a 24-PPQN clock
  at each tick's frame.
- **`rp.smsggdj.sync`** clocks smsggdj: while playing, a 2-bit counter advanced each 24-PPQN tick, each step a
  level word at the tick's frame that the system holds on the sync lines (controller port 2's TR + TH on a
  Master System, the EXT port on a Game Gear, by `machine`).
- **`rp.lsdj.sync`**, the `lsdj-sync` role's host-to-cart direction, runs its `mode`, reading its routed
  MIDI and then the controller's launches as one inbox, in that order: MidiSync (a 24-PPQN `0xF8` clock at
  each tick's frame, `tempoDivisor`-subdivided, `autoStart` tapping START on the transport's rise),
  MidiSyncArduinoboy (notes 24/25 play and stop, 26-29 set the divisor, 30 and up a row byte, `0xFA`/`0xFC`
  on transport edges, its clocks at frame 0), MidiMap (a NoteOn a row byte, the matching NoteOff `0xFE`,
  `0xFF` clocks at frame 0), KeyboardMidi (PS/2 scancodes, sliding the octave cursor) and MidiPassthrough
  (every byte verbatim); Off, Keyboard, MidiOut and MasterSync send nothing here. Its serial-in bytes go as
  runs of same-frame bytes, a run a message; a button press as `[button, down]` on `buttons` at frame 0. Its
  scratch is one bag kept across mode changes.
- **`rp.lsdj.serial-out`**, the role's cart-to-host direction, placed after the systems, reads its Game
  Boy's `serialOut` over a forward wire, in the block the core captured it, each byte at the frame its core
  completed it, and decodes it in two modes: MidiOut (ArduinoboyMaster MI.OUT: the flag-gated bit framing,
  then the byte protocol, each message at the frame of the captured byte whose bits complete it, so a
  command straddling two blocks goes at its completing byte's frame in the later one) and MasterSync (LSDj
  clocks itself: a `0xF8` at each byte's frame, the first of a run after the song-row NoteOn and `0xFA` at
  the same frame, and one `0xFC` at the run's mark, the first frame its silence passes 200 ms at the block's
  rate, `floor(lastAt + stop) + 1`, sent before the byte at or past the mark or at the end of the block the mark
  falls in, a mark at or past the block's end carried to the next block; a run carried into a block at another
  host rate has its silence counted again in that rate's frames, kept fractional so that several changes in one
  silence do not compound, and a mark a rise leaves before the block's start goes at its first frame). In every
  other mode it sends nothing and reads nothing of its input, which is empty: the core captures for the two decoded
  modes alone, its node's capture following the mode this node runs, so a cart stored in MI.OUT or master sync that
  the MI.MAP controller forces (to MidiMap, or Off) captures nothing. Each message goes on `midiOut` at that frame,
  from one of three arrays made with the instance, one a message length. MI.OUT's bit accumulator and pending
  command are kept on the instance across mode changes; master sync's state is dropped outside that mode, so coming
  back opens a fresh run. Its settings are the role's config through the schema `rp.lsdj.sync` takes too
  ([nodes/lsdjSyncSettings.ts](../packages/lsdj/ts/lsdjSyncSettings.ts)); it reads only `mode`. A message's frame is
  the one SameBoy completes its byte at, and that serial byte timing moves with the block split (it predates the
  decoder): a SameBoy matter, its own change if wanted
  ([lsdj-serial-out-design.md](../docs/lsdj-serial-out-design.md) section 11).
- **`rp.launchpad.session`** runs a `ControllerSession` ([session.ts](../packages/launchpad/ts/session.ts))
  for the app its settings name, which the generated script bundle registers from the manifests'
  `protocol.kinds.controllerApps` entries ([apps/index.ts](../packages/launchpad/ts/apps/index.ts), the apps' runtime,
  zod-free: each app's factory and playback model, and its launch target; the contribution kind, section 6.5 of the
  F5a design, is what hands the declaring package its items and refuses a half): the surface's traffic and the block's clock in (its tick derived from ppq at
  24 PPQN), its LED bytes out on `controllerOut`, and its row launches at frame 0 on `launches` (into the target cart's
  `rp.lsdj.sync`) or `midiOut` (out of the host, to a real Game Boy's Arduinoboy). It takes a device on the block a
  link first reports a new generation. Its settings are what the control plane resolved: it parses nothing. A settings
  change that keeps the app, target, system and app config adopts a new timing table in place, so the playhead does not
  move; any other rebuilds the session around the same predictor, so the song does not restart; an anchor
  is applied once per `anchorSeq`.

**The drift-exact PPQ clock, in JS.** Native owns no `nextTick`/`eachTick` primitive.
[`walkTicks`](../packages/core/ts/ticks.ts#L23) is a faithful TS twin of native `PpqUtil::eachTick`:
it walks the ticks at `resolution` ticks a quarter that fall in this block, calling `cb(tick,
offsetSamples)` for each. A node that clocks keeps its `nextTick` on its instance
([nodes/clock.ts](../packages/core/ts/clock.ts) `TickClock`), and no system has two
clocking protocols, so it is the counter its system has; across blocks each tick fires exactly once, never
doubled or missed, and a jump of more than a tick (a seek, a loop, a start) resyncs. The transport it reads
is the block's, at the block-start ppq.

**Capacities.** Each output declares its queue
([nodes/ports.ts](../packages/core/ts/ports.ts)): `serialIn` and `midi` 4096 messages /
72 KiB: the bytes are what `rp.host.midi-in`'s output holds (64 KiB) with 8 KiB more for a role's own, the
message count twice its 2048, so a SysEx the host
stages whole reaches the system whole and host MIDI is dropped only at that edge; a routing output what
`rp.host.midi-in`'s holds (2048 / 64 KiB), since under send-to-all it carries everything; `bytes` 256 / 1
KiB, `buttons` 64 / 128 bytes, `midiOut` 1024 / 8 KiB, `controllerOut` 256 / 4 KiB, `launches` 64 / 256
bytes. A send past one is dropped and counted (`Engine::droppedMessages`).

**Frame order.** A queue is frame-ordered: a message pushed with an earlier frame than the one before it is
raised to that frame. `rp.lsdj.sync` sends out of order onto `serialIn` in two modes: Arduinoboy MIDI sync
writes a row byte at its note's frame, then START / STOP and its clocks at frame 0, and MI.MAP writes row
bytes at their note's frame, then its `0xFF` clocks at frame 0. Both drive only a Game Boy, whose serial
queue begins a byte only once every byte ahead of it has gone, so raising a byte's frame to the one before
it changes nothing the core sees.

**A throw** in a node's JS is caught by the script host and counted (`Engine::scriptThrows`; the first one
is logged): what the node sent before it stands, a held serial-in run included, and the next block runs
again; the other nodes run as usual. A call that runs past the script host's CPU-time deadline is stopped
the same way, except that it skips the `finally` that sends the run, so that is cleared at the next
`process` instead; a second expiry in a row faults the node, and a fault outlives reshapes (only a rebuild,
or the node removed and added again, clears it).

**Settings without zod.** A node's settings are a zod-free schema
([graph/settingsSchema.ts](../packages/core/ts/settingsSchema.ts): `s.object`, `s.enum`,
`s.int`, `s.bool`, `s.number`, `s.string`, `s.array`, `s.json`), each builder parsing and writing its JSON
Schema as its zod twin did, so the bundle every Engine loads as its built-in script pack, `rp.script`, into
both of that pack's runtimes, holds no zod (78 KB, where the kernel's was 660 KB, most of it zod). A pack
loaded beside it ([02-native-host.md](02-native-host.md), the script host) runs in runtimes of its own, so
nothing its nodes do to their realm, their promise jobs or their heap reaches the protocol nodes.
`defineNode` takes any schema with `safeParse` and `toJSONSchema`, so a zod schema still serves on the
control plane. The role's own zod schema stays on the
control plane: the store parses a role's config with it, and that parsed config is the node's settings.
[bundle-no-zod.test.ts](../packages/retroplug/test/script/bundle-no-zod.test.ts), a `pnpm test` case (not a
build gate), fails on a bundle that pulls a zod module, or a role or config module, back in, or that passes 200 KB.

## Store → graph

[`buildGraph`](../packages/retroplug/src/graph/buildGraph.ts) places, in document order and ahead of the
systems (the planner breaks ties by document order, so they run before them):

1. `routing`, the `rp.midi.route` node, when the model has a MIDI routing mode (a project always has one;
   a `DirectGraph`, or a `SystemsStore` used without a project, routes none until a mode is set), fed from
   `midi-in.midi`;
2. `controller`, the `rp.launchpad.session` node, when a controller is enabled, fed from
   `surface-in.in` and `.connected`, its `controllerOut` to `surface-out.out`;
3. each system's protocol nodes, in slot order and then the order of its roles, each `sys-<id>/<kind>`
   with the role's parsed config as its settings: what reads MIDI is fed from `routing.sys-<id>`, each
   output wired to the system node's input of the same name, and the controller's `launches` into the
   target system's `rp.lsdj.sync` when the target is `"system"`.

After the systems and their link wires, and before the cart's node and the host outputs, it places the
node a role's type names to run after its system (its `out`), in slot order: `rp.lsdj.serial-out` for an
`lsdj-sync` on a Game Boy, `sys-<id>/lsdj-sync/out`, with the settings its `rp.lsdj.sync` got (the MI.MAP
controller's forced mode included), fed `sys-<id>.serialOut` over a forward wire, so it reads what the core
captured in the same block; the Game Boy's node captures for that same mode (its `serialOutCapture` setting:
`drive` for MI.OUT, `listen` for master sync, `off` otherwise, and `off` on every Game Boy with no `lsdj-sync`
placed). It is placed whatever the mode, so a mode switch is a change of settings and never of the document's
structure, and only on a Game Boy, the one system with a serial out (a hand-edited `lsdj-sync` on another
system places its `rp.lsdj.sync` alone, and host MIDI out takes no input for it). The rule under
both: every node reads only nodes placed before it in the document, but over a feedback wire, which orders
nothing, so the plan runs the nodes, the script nodes among them, in document order. No document `buildGraph`
builds holds a feedback wire: `test/graph/build-graph-role-goldens.test.ts` holds every wire of its role
goldens to run forward and refuses a feedback wire among them, and `test/graph/build-graph.test.ts` checks an
LSDj's structure for one.

Which role kind is placed as which node, and how each type is wired, is a pure, zod-free pair of live registries, which the generated module seeds and a pack's protocol half adds to
([06](06-build-test.md#the-packages), its paragraph on the live protocol registries), read through
[graph/protocolNodes.ts](../packages/retroplug/src/graph/protocolNodes.ts) (`protocolNodeOf`,
`protocolPipeline`, and `outNodeOf` for a type's `out`): both stores and a `DirectGraph` read it, with or
without a role registry, and a role with no node is left out, so an edit to it (a model, a palette, an
asset override) leaves the document as it was. `test/system-settings/registry.test.ts` holds it to the roles the
roles registry carries, and `test/graph/protocol-nodes.test.ts` to the ports each node module
declares and to the bundle's node types; `golden/build-graph-roles.json` records the documents it makes
`buildGraph` build.

<a id="a-packs-items-for-a-contribution-kind"></a>**A pack's items for a contribution kind.** A pack contributes to a kind a
built-in package declares (a pack declaring a kind stays refused) with the three halves a built-in item has: the control half
in its app half under the kind's name (`controllerApps: [{ id, label, config, menu }]`), the data in pack.json's top-level
`kinds` member (`{ "<kind>": [{ id, ...data keys }] }`, the manifest's `protocol.kinds` less each entry's `module`; top level
because a pack may contribute items with no protocol nodes), and the runtime in the kinds half
([02](02-native-host.md#packs-a-packages-native-half-loaded-at-run-time)). The generated `scriptNodes.ts` defines
`globalThis.__rp_registerKindItems` after it registers the product's own items: for each kind the product declares it calls
the kind's runtime `register`, and it refuses an undeclared kind, ids that are not the `ids` given and an id the kind already
holds (`registerControllerApps` would replace one silently, so a pack could shadow a built-in app); a product with no kinds
refuses every call. The tables are live: `kindDataRegistry` (`{ kind, id, data }`, seeded by `protocol.ts`, so the planner's
bundle carries no app), `kindItemsRegistry` (the taken ids) and `contributionKindsRegistry` (`{ kind, contribution, data }`),
the last two seeded by `packages.ts`, all in
[contributions/kindRegistries.ts](../packages/retroplug/src/contributions/kindRegistries.ts), read through `kindData(kind)`
and `declaredKind(kind)` (rebuilt after a commit; `PlaceContext.kindData` is what the placers read). One generated seed commit
covers every kind, and a product with no kind seeds the empty tables. A kind takes a later commit's items through
`ContributionKind.add?(items, data)` ([core/ts/defineKind.ts](../packages/core/ts/defineKind.ts)): it is called after the
pack's commit with that pack's items and their data alone, and must not throw (its `check` runs first, at staging, where a
refusal belongs); a kind without `add` takes none, and the pack is refused. The loader
([packs/kindsHalf.ts](../packages/retroplug/src/packs/kindsHalf.ts)) holds a pack's items to the kind's rules: the kind is
declared and has `add`, the app half's ids and the `kinds` entries' ids pair in both directions, every data key is one the
kind declares, no id is another package's, and the kind's `check` runs over the pack's items with the live protocol tables
plus the pack's own staged nodes and roles (so an app whose `syncOverride` names the pack's own sync node is accepted). The
registrar's owners are a null-prototype table and it compares ids exactly.

**One writer per system input.** Two roles whose nodes write the same system input (a project stored with `mgb`
whose ROM path now holds LSDj gains `lsdj-sync`, both writing `serialIn`; or a hand-edited file naming a kind twice)
would make the planner refuse the whole document (`input-taken`). `protocolPipeline` places the first in role order
and leaves out a later one, and a kind already placed, whole: the role stays on the system, so a save keeps it. On a
load, `adopt` first moves each role the ROM's providers suggest ahead of the earliest role they do not suggest whose
node writes an input its own does, so the role today's ROM calls for is the one placed; the left-out one is logged
once, after the core has built. The serial-out capture and the reported sync latency follow the `lsdj-sync` the
pipeline places, so a left-out one arms nothing. `DirectGraph.setPipeline` sends the document without the later role
and can report it through a callback.

**Readers ask what is placed.** Whatever decides what a system is asks the same question: `placedKinds(roles)`, beside
`protocolPipeline`, is the kinds of `roles` the pipeline places, in role order, and a role whose kind has no node (a
core's config role, an asset override, a tracker's marker such as risa's `risa`) counts as placed when it is present,
since the pipeline never leaves one out. The tracker a system resolves (`resolveTracker`, behind every tracker menu,
song import, the render's tracker and the live SAV), the config rows its menu shows (`roleRowItems`) and the DAW lanes
it exposes (`projectParameterMap`, the first placed role with a parameter table) read it, so an mGB cart that still
stores `lsdj-sync` after a ROM swap is no LSDj cart, and an LSDj cart that stores `mgb` exposes no mGB lanes. The system
view says the same in `placed` (`SystemInfo.placed`, from `placedKinds`), which a package's cart view asks through
`isPlaced` (`@retroplug/core/systemRoles`). Reads of a role's own config, where presence is right (the asset overrides,
the core's config, the role editor, persistence), keep `hasRole` and `roleConfig`, and the left-out role stays stored,
so a ROM swapped back brings its settings back.

**Loaded role configs are parsed.** A loaded protocol role's config is parsed by its `RoleType` schema in `adopt`
(so the node's settings, the capture its Game Boy's node runs, the menus and a save all see the parsed one), and a
repair is logged once with the ROM and each repaired value. A config the schema refuses outright falls back to
what the ROM's providers suggest for the role, then to the schema's defaults. The parse drops a key the schema does
not read, as an edit already did, and names it in the log. A system's core config is the exception: it stays as
written, and a stored value its node would refuse reaches no document, even one the role schema would repair:
`systemKnobs` leaves it out (a construct-time field takes the node's default in its place), so the node's default
applies rather than the repaired value, and `adopt` names it in the log (`droppedKnobs`).

The rest of the document follows from those nodes:

- **Host MIDI out**: `rp.host.midi-out` in its systems form, the one a document holds (`Engine::setGraph`
  refuses a second), its inputs the controller's `midiOut` first (under its resolved target), so it wins a
  tie at a frame, then each `rp.lsdj.serial-out`'s in slot order, each under its system; with no producer, an
  empty list and no inputs. The node merges its inputs by frame, a tie to the lower input, so two LSDjs in
  master sync each keep their clocks' times, and sends each message at the later of its frame and the last
  it handed out in the block, and at the block's last frame at most, a guard that keeps the host's list
  frame-sorted and inside the block whatever an input holds, which `Engine::midiOut` promises and CLAP and
  LV2 require.
- **The cart** (`cart-<id>`, `rp.n8.nes`) for the first NES in slot order whose "drive the real cart" setting
  is on, fed by fan-out what that system's protocol nodes send its `midi` and `bytes` inputs; and the two
  control-surface nodes (`surface-in` before the systems, `surface-out` after them) when a controller is
  enabled, which is what the session reads and writes in place of the old host controller staging.
- **The controller** ([launchpad/ts/control/placer.ts](../packages/launchpad/ts/control/placer.ts)): its target
  "0 is the first system" is resolved here (`controllerTarget`), so it follows a change of first system;
  with no system its host MIDI is tagged `NO_SYSTEM` (4294967295) and the node takes 0, its none. The
  publisher hands it the app config already parsed by the app's own schema (`parseAppConfig`,
  [registry.ts](../packages/launchpad/ts/registry.ts)) and the timing table it read
  from the cart's battery, on the control plane. The `lsdj-sync` nodes of the cart the MI.MAP app drives
  are forced to `midiMap`, or to `off` when the cart's own SYNC setting is not MI.MAP
  (`controllerSyncOverride`, whose rule is the app's `protocol.kinds.controllerApps` entry `syncOverride` as DATA: the
  cart sync node type, the kind of the role it belongs to (required: the kind check refuses a missing one, and one
  whose protocol node is not that node type), the mode it forces, the polled SYNC value that counts as the
  cart listening, the mode not listening means and the name of that node's setting that divides its clock; the placer
  asks the pipeline for the node and the menu asks the system view's `placed` kinds for the role, so a cart that stores
  the role and does not place it is not driven and its menu row says nothing), its `rp.lsdj.serial-out` with its
  `rp.lsdj.sync`, so a forced cart sends no host MIDI, and its Game Boy's node captures nothing for them. The
  override is those nodes' settings and that capture alone, so nothing reaches the `.rplg`. The session is handed
  that cart's divisor as `tickDivisor` (the setting the rule's `divisor` names, read off the cart's node in the
  pipeline it is placed from, 1 when it cannot be read), and walks `24 / tickDivisor` ticks a quarter, the
  expression MI.MAP clocks the cart by, so its predicted playhead stays on the cart's; the session reads it every
  block, so a divisor changed while a song plays reaches it without a rebuild.

Where nothing produces for a system input, or no controller is enabled, the input or the host I/O node is
left unwired. The plugin loads nothing for any of this
([pluginControlPlane.ts](../packages/retroplug/src/pluginControlPlane.ts)): the graph the project
publishes carries every node and its settings.

## Audio inserts: a pack's effect on a system's mix

A pack puts a native audio node on a system's output through an **insert**: its package declares `retroplug.inserts`
(`{ "<kind>": { node, input, output, enable?, params? } }`, which the halves tool copies into the stamped `pack.json`:
[spec/02](02-native-host.md#packs-a-packages-native-half-loaded-at-run-time)), and `<kind>` is a role the pack provides
that has no protocol node. The role's config is the node's: the field `enable` names switches it on (absent, the node
runs whenever the role is present), the fields `params` names are its params, and every other field is its settings.

- **Placement.** `buildGraph` places each insert as `sys-<id>/<kind>` after the system nodes, wired from the system's
  mix to its `input` and from its `output` to wherever the mix went. A system with several inserts chains them in its
  role order. They are placed exactly where `buildGraph` reads the system's mix (stereo, the per-instance routings,
  per-system renders, and a split routing that fell back to the mix); under a `valid` split or `perChannel`, which read
  streams, the mix is not read and the insert is not placed: those stay dry. `DirectGraph`, the third publisher, places
  none.
- **Edits.** A role-config edit that moves a settings field publishes a new document. One that moves only a `params`
  field sends `backend.setParam("sys-<id>/<kind>", key, value)` and publishes nothing, when the insert is placed; the
  document carries the field as a param, so a reload or a render reproduces the live edit.
- **A missing pack.** A project naming an insert role whose pack is not loaded opens: the node type is unknown, and the
  project store's recovery drops the node as it drops any unknown one. A pack installed while the app runs reaches
  the systems already open at the next load, not at once: the role attaches when a project loads. A new system takes
  it straight away.

## Not yet built / deferred

Only the pieces below are open; the [07-remaining-work.md](07-remaining-work.md) doc is the authoritative
inventory of remaining work.

- **Raw Keyboard mode is the one unbuilt LSDj sync mode.** The `lsdj-sync` role runs every other mode, with
  a live-apply menu: `rp.lsdj.sync` MidiSync, MidiSyncArduinoboy, MidiMap, KeyboardMidi and MidiPassthrough,
  and `rp.lsdj.serial-out` the two host-out directions, **MidiOut** (ArduinoboyMaster MI.OUT, serial out
  decoded to host MIDI) and **MasterSync**. Raw **Keyboard** (mode 4) still sends nothing: it needs a
  per-block `keys` feed, an input on `rp.lsdj.sync` that nothing in the running host would feed yet, and
  per-block host `buttons` the same.
- **kit-patch UI-thread behaviour.** LSDj kit-patch is orchestrated on the UI / control thread: the `lsdj-assets` role
  splices a pre-built kit file into the ROM in memory (its construct hook), and it compiles nothing. It has **no
  protocol node** and never reaches the audio thread. A plugin kit row could compile through the cart's `kitFormat`
  (the shell's `kitFormat(id)` registry) with the stores' backend as its job runner (design section 9), but no row does
  it; a role-owned settings UI would need the deferred `ui?` render seam.
- **`ui?` render descriptor + extension model.** The `ui?` field on `RoleType` is a labelled-deferred
  seam (a role's own settings UI), and the third-party extension model (registering `RoleType`s, ROM
  providers, and node types from outside the built-ins) is future work.

## Key files

TypeScript ([packages/retroplug/src/](../packages/retroplug/src/)):

- [systemRoles.ts](../packages/core/ts/systemRoles.ts): `RoleInstance` / `RoleType` /
  `RoleRegistry` / `RomProvider` / `onConstruct`.
- [host.ts](../packages/core/ts/host.ts): the grouped `Host<G>` contract a hook asks a surface for, and the
  groups the three surfaces (UI, CLI, render) build.
- [packages/sameboy/ts/app.ts](../packages/sameboy/ts/app.ts) and [packages/mesen/ts/app.ts](../packages/mesen/ts/app.ts): the
  `sameboy` and `mesen` system-roles, each contributed by the package whose core it configures.
- the sync roles, each in its package's `app` module: [mgb](../packages/mgb/ts/app.ts),
  [n8](../packages/n8/ts/app.ts), [risa](https://github.com/tommitytom/RetroPlug-risa/blob/main/ts/app.ts), [smsggdj](https://github.com/tommitytom/RetroPlug-smsggdj/blob/main/ts/app.ts) and
  [lsdj](../packages/lsdj/ts/app.ts) (which also carries the `onConstruct` seed). Their nodes are the same packages'
  protocol modules ([mgb](../packages/mgb/ts/protocol.ts), [n8](../packages/n8/ts/protocol.ts),
  [risa](https://github.com/tommitytom/RetroPlug-risa/blob/main/ts/protocol.ts), [smsggdj](https://github.com/tommitytom/RetroPlug-smsggdj/blob/main/ts/protocol.ts),
  [lsdj](../packages/lsdj/ts/protocol.ts)), which the manifests' span labels order.
- [romProviders.ts](../packages/retroplug/src/romProviders.ts): feature-role attachment by ROM identity, over the
  live `romProviders` registry.
- [packages/launchpad/ts/nodes.ts](../packages/launchpad/ts/nodes.ts): the launchpad pack's one node type,
  `rp.launchpad.session` ([ts/controllerSession.ts](../packages/launchpad/ts/controllerSession.ts)).
  The MIDI routing node is [core](../packages/core/ts/protocol.ts); `lsdjSyncSettings.ts` (the `lsdj-sync` schema both
  its nodes take) is [lsdj](../packages/lsdj/ts/lsdjSyncSettings.ts)'s, and the tick counter `clock.ts` and the
  capacities `ports.ts` ([ticks.ts](../packages/core/ts/ticks.ts): `walkTicks`) are core's.
- [graph/protocolNodes.ts](../packages/retroplug/src/graph/protocolNodes.ts) /
  [launchpad/ts/control/placer.ts](../packages/launchpad/ts/control/placer.ts) /
  [graph/buildGraph.ts](../packages/retroplug/src/graph/buildGraph.ts): store → graph, the protocol node per
  role, the controller's target and its cart's sync override.
- [graph/settingsSchema.ts](../packages/core/ts/settingsSchema.ts) /
  [graph/defineNode.ts](../packages/core/ts/defineNode.ts): the zod-free settings schema and the
  node contract.
- [script/bundle.ts](../packages/retroplug/src/script/bundle.ts) /
  [script/register.ts](../packages/core/ts/register.ts): the bundle every Engine embeds, and how
  a bundle registers its node types.
- [launchpad/ts/apps/index.ts](../packages/launchpad/ts/apps/index.ts) /
  [lsdj-launchpad/ts/app.ts](../packages/lsdj-launchpad/ts/app.ts) /
  [registry.ts](../packages/launchpad/ts/registry.ts) /
  [control/kind.ts](../packages/launchpad/ts/control/kind.ts): the controller apps' runtime (the
  manifests' `protocol.kinds.controllerApps` entries), the MI.MAP app's control-plane half (its id, label, config schema
  and the cart sync mode its manifest entry names as data), the package's registry, which its contribution kind's
  `accept` fills from the product's app modules, beside `parseAppConfig`, which hands the publishers an app's config
  parsed by its own schema.
- [appHost.ts](../packages/retroplug/src/appHost.ts): `buildAppRegistry`.

Native ([packages/native/src/](../packages/native/src/)):

- [ScriptHost.hpp](../packages/native/src/host/script/ScriptHost.hpp) /
  [ScriptHost.cpp](../packages/native/src/host/script/ScriptHost.cpp): the script-node runtime the
  protocol nodes run in.
- [MesenNode.cpp](../packages/mesen/native/src/system/mesen/MesenNode.cpp): each system node's settings, params
  and inputs, applied before its core runs.
- [HostIoNodes.cpp](../packages/host-io/native/src/host/graph/HostIoNodes.cpp): the host MIDI I/O nodes the protocol
  nodes read from and send to; [N8Node.cpp](../packages/n8/native/src/n8/N8Node.cpp): the cart's node;
  [SurfaceNodes.cpp](../packages/launchpad/native/src/launchpad/SurfaceNodes.cpp): the control surface's two.
