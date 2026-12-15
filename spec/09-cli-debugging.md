# 09 — CLI debugging & ROM testing

**Status: built.** The **CLI session runner** (a standalone txiki binary that runs a JavaScript
session), **event scripting** (the `Timeline`), **WAV/screenshot** output, the compiled-in `render`
subcommand, AND the **full stimulus → observe → assert → report** loop are all shipped. Mesen's
debugger is surfaced through a dedicated **`debug` RPC facet**
([DebugRpcService](../packages/native/src/host/rpc/DebugRpcService.cpp)) — decoded APU/PPU state,
CPU-bus peek + poke (`readCpu`/`writeCpu`), region reads, CPU registers + step + PC-run, breakpoints
(`setBreakpoints`/`runUntilBreak`, with a real `$40F1` FIFO read-watchpoint that fires), execution
trace + step-into/over/out, a draining, frame-stamped register-event log (`drainEvents`), the
core→host raw byte stream (`drainCoreBytes` — the NES cartridge's `CMD_USB_WR` back-channel; see
below), profiler +
disassembler + call stack, and cc65 `.dbg` labels with a name lookup (`loadLabels` + `symbolAddress`,
C names and statics included) — resolving the live system via `Engine::findSystem` (the
control-thread / direct-render regime). `Timeline.at(ms, fn)` is the observe/assert hook, and a
TAP-emitting `cli/sessions/rom-test.ts` is the agent-facing example. Proven on a real n8-midi core: a
ch1 note drives pulse1 at ~261 Hz (C4) with pulse2 silent.

**The one remaining item** is Mesen native `.mlb` label files (need a new parser — Mesen's C# one
isn't vendored; cc65 `.dbg` labels ship). See
[07-remaining-work.md](07-remaining-work.md#mesen-mlb-labels-in-the-cli-debugger).

This doc builds on [02-native-host.md](02-native-host.md) (the Backend RPC surface, of which `debug`
is one facet) and [06-build-test.md](06-build-test.md) (how the CLI builds and is verified). The
stimulus path it drives is the protocol script nodes of [04-roles-protocol-nodes.md](04-roles-protocol-nodes.md).

## 1. The goal — agent-driven ROM development against a real core

The CLI's most valuable role is as a **scriptable test harness for developing a ROM against a real
emulator core**. The motivating case is a hand-written NES ROM (e.g. `bliptoaster.nes`, an Everdrive-style
MIDI→APU synth) developed **outside this repo**: an agent authors a TypeScript session that boots the
ROM on a real Mesen NES core, drives it (MIDI notes, button presses, transport), **observes** the
resulting machine state, **asserts** expectations, and gets a machine-readable **pass/fail** — then
iterates on the ROM and re-runs.

The full loop is **stimulus → observe → assert → report**. Today the CLI does the first and last steps
only (stimulus in, artifacts out). This doc is about closing the middle two.

## 2. What the CLI is today

A single standalone executable, `retroplug-cli`, that evals one pre-bundled session `.js` on
txiki/QuickJS against the real `Backend` — **no Node at runtime** (esbuild bundles the
TS session at build time; the binary runs the JS). See the CLI scaffold in
[packages/native/cli/main.cpp](../packages/native/cli/main.cpp) and
[packages/retroplug/cli/](../packages/retroplug/cli).

- **Session runtime** - [cli/session.ts](../packages/retroplug/cli/session.ts): `bootSession()` wires the store graph
  over `createRealBackend()` (the script nodes need no boot step: every Engine has their types, and the project's graph
  carries them and their settings), and `runSession(main)` runs the body and reports the exit code. `hostArgs()` reads
  the session's argv (hung off the `Symbol.for("plugin")` namespace - `tjs.args` is a read-only txiki accessor).
  `keepAlive()` keeps the loop running until `tjs.exit`, a Ctrl-C or an uncaught error, for a session that awaits a
  timer or a child process, and an error nothing catches ends any session with exit 1 and its text, unless the session exits in the same loop turn
  ([spec/14](14-hosts-harnesses.md#retroplug-cli-as-a-test-harness)).
- **A live pack load**: `loadPackNow(dir)` (the SDK's export,
  [src/packs/loadPackNow.ts](../packages/retroplug/src/packs/loadPackNow.ts)) loads one development pack folder
  into the session now, and answers `{ loaded: id }` once the host and the session's loader both took it, or
  `{ refused: why }`; it never rejects. The next system the session boots sees what the pack provides, and an open
  project's placeholders it provides come alive. An installed pack loads the same TS half
  ([`installPack`](../packages/retroplug/src/packs/installPack.ts), [below](#the-pack-command-and---pack)). The Node
  addon's SDK loads no pack and answers a refusal
  ([02](02-native-host.md#packs-a-packages-native-half-loaded-at-run-time)). `renderAudioPerSystem` returns one buffer
  per project slot, an empty slot's silent.
- **The menu model**: `menuModel(session)` composes each system's instance menu as the UI does (every loaded pack's ui
  half included), as data, and runs its rows: `instance`, `select`, `cycle`, `confirm`, with file dialogs answered
  from `browse` and the dialogs and staged MIDI each run caused returned; `projectSettings()` is a read-only JSON copy
  of the project's own settings, so a test can hold that a row wrote none. A host with no devices; it writes the user
  config when absent; the Node SDK rejects. The start menu, capture rows and Delete on a row are not modelled.
- **A pack's node tests**: `NodeRig` drives a script node as the script host does (settings parsed and crossed as
  JSON, a block held to the layout, every send recorded), over the definitions a test imports from its pack's protocol
  half (`(await import("pack:<id>/protocol")).default`, in the manifest's order); the SDK declares the node types it
  drives (`DefinedNode`, `NodeBlock`, ...) and defines no node. `DirectGraph.setPipeline(id, roles)` places a directly
  built system's protocol roles (`[]` removes them).
- **Mock projects**: `mockProjects(session)` hands a test fresh projects over an in-memory backend that runs no core
  (`create()`), with the tracker host's verbs bound to each (`saveWorkingSong`, `mutateLiveSav`, `savEditWouldDiscard`,
  `songLoadWouldDiscard`, `unsavedChanges`, `hasUnsavedChanges`): a test that models a tracker cart writes its work RAM
  and battery itself (`backend.setRam`, `setSram`) and drives the stores; smsggdj's randomized working-song fuzz is
  its first user. The Node SDK rejects.
- **The kit compile**: `audio.compileKitFormat(id, spec)` compiles a kit bank through the format registered under
  `id`, as a pack's own CLI tool does, and rejects an id nothing registers. Under `retroplug-cli` that is a built-in
  package's or a loaded pack's format (a NES cart's DMC bank under the cart's id); a Node SDK session loads no packs,
  so it reaches only the built-in ones. `backend.offlineRun(request)` runs an offline graph job on the same queue: the
  runner a pack's DMC compiler takes. It runs on both hosts (the Node host runs offline jobs too,
  `packages/native/node/test/offline-yield.test.mjs`).
- **A pack's ROM rules**: `parseRomRules` and `romRulesProblems` (the `pack.json` `romRules` grammar, each taking the
  pack's platforms) and `matchRules` and `memoryReader` (the matcher the offers run), with the `RomRule`, `BytesTest`,
  `FindTest` and `RomReader` types, so a pack's own test holds its rules to its detectors
  ([src/packs/resolve/](../packages/retroplug/src/packs/resolve/romRules.ts)).
- **The real N8**: `connectN8()` opens an Everdrive N8 Pro for a session script: its card's files, a ROM booted at the
  menu, the live sniffer region and raw FIFO bytes, synchronous calls over the n8 pack's facet
  ([spec/14](14-hosts-harnesses.md#retroplug-cli-as-a-test-harness)).
- **Event scripting** — [cli/timeline.ts](../packages/retroplug/cli/timeline.ts): a fluent,
  typed `Timeline` (`midi`/`sysex`/`note`/`press`/`tap`/`bpm`/`transport`/`screenshot` at absolute ms)
  whose `build()` is pure (stable ms-sort), and `renderTimeline(session, timeline, { durationMs, warmupMs })`
  advances the render chunk-by-chunk, firing each event at its time, returning the concatenated PCM.
  `midi()` takes bytes of ANY length (a SysEx, or several messages as one run - the command ring carries
  a long run as an owning payload and the Engine hands it to the core's raw byte path, the N8 FIFO),
  validates them at authoring time, and a host refusal is an error, never a silent drop.
- **Artifacts** — [cli/wav.ts](../packages/retroplug/cli/wav.ts) encodes interleaved-stereo
  Float32 PCM (from `audio.renderAudio(ms)`) to a 16-bit WAV; `audio.screenshot(id, path)` writes a PNG.

The current session verb vocabulary (all on the booted `Session`):

| Area | Verbs |
|---|---|
| Load | `project.systems.addSystem(romPath)` / `loadEmbedded("mgb")` |
| Drive | `audio.stageMidiIn(bytes)`, `audio.pressButton(id, button, down)`, `audio.setBpm(v)`, `audio.setTransport(running)` |
| Render | `audio.renderAudio(ms): Float32Array` |
| Observe — media/state | `audio.screenshot(id, path)`, `backend.readState/readSram(id)`, `backend.getFrame(id)` |
| Observe — debug (NES) | `backend.getApuState(id)`, `getExpansionAudioState(id)`, `getPpuState(id)`, `drainEvents(id)`, `drainCoreBytes(id)`, `getCoreCounters(id)`, `readCpu(id, addr)`, `readMemory(id, region)`, `getCpuRegisters(id)`, `setCpuRegister`, `stepInstruction`/`runUntilPc`, `setBreakpoints`/`runUntilBreak`, `setTrace`/`readTrace`, `stepInto`/`stepOver`/`stepOut`, `loadLabels`/`symbolAddress`, `beginProfile`/`readProfile`, `disassemble`, `getCallStack` |
| Menu | `menuModel(session)`, then `instance` / `select` / `cycle` / `confirm` |
| Node tests | `new NodeRig(def, settings)`, then `run` / `set` / `ports` |
| Kit compile | `audio.compileKitFormat(id, spec)`, `backend.offlineRun(request)` |
| Schedule / assert | `Timeline` (+ `.at(ms, fn)` — the observe/assert hook) + `renderTimeline` |

Example sessions are their cart's: `mgb-smoke.ts`, `analyze-mgb.ts` and `export-mgb-channels.ts` in
[mgb/examples](../packages/mgb/examples), `export-nes-channels.ts` and `export-nes-mono.ts` in
[mesen/examples](../packages/mesen/examples), `analyze-lsdj-sync.ts` in [lsdj/examples](../packages/lsdj/examples),
and the cart-free `render-rom.ts`, `render-song.ts` and `rom-test.ts` (the TAP-emitting debug/observe example) in
[cli/sessions](../packages/retroplug/cli/sessions). Each package lists them in its manifest's `retroplug.examples`,
and the `retroplug-example-session` CMake target bundles every one through
[tools/build-session.js](../tools/build-session.js) to `build/cli/<name>.js`, with the `retroplug-cli` SDK left
external (the binary serves it from its loaded-module table). They are **loose `.js`** run by path
(`retroplug-cli build/cli/<name>.js …`) — a dev convenience that needs the build tree.

### The `render` subcommand (compiled-in)

For end users, `retroplug-cli` also carries **named subcommands whose session is compiled into the
binary** (retroplug-modc bytecode of the CLI's shared module set, built the way the plugin's control-plane/UI set is)
— no loose `.js`, no Node, just the executable. The first is `render`, which takes a ROM + its battery `.sav` (or a savestate)
straight to WAV. It runs as an engine job on the CLI's own engine ([11-ui-rendering.md](11-ui-rendering.md)); the
first Ctrl-C cancels it (`ERROR: render: cancelled`, exit 1, no WAV from a cancel that lands mid-render, and an
export already at the path left as it was) and a second kills the process:

```
retroplug-cli render <rom> [--sav f] [--state f] [--out f] [--duration t] [--max-duration t]
                          [--sample-rate hz] [--split mix|channels|pins] [--bpm n] [--transport]
                          [--no-start] [--role kind.field=value ...] [--pull-ms n]
                          [--song name | --song-index n] [--list-songs]
```

`--role <kind>.<field>=<value>` (repeatable) sets one field of a role's config on the system the render builds, as a
project's instance carries it (a console's region, say); the fields of one kind merge into one role, and the value is
a number, `true`, `false`, `null` or a quoted string when it parses as one, else the text as given. `--pull-ms <ms>`
is a test knob (how much audio each pull asks for, default 100): no byte moves with a fixed `--duration`, and an
auto-length render's detected end can move by a pull.

A missing `--sav` auto-pairs the sibling `<rom>.sav` (TS `siblingSavPath`); by default it presses
Start on boot so a saved song (LSDj) actually plays (`--no-start` for raw boot audio). `--duration`
accepts a time value (`3s`, `500ms`, `2m`; a bare number is ms). `--split` writes per-stream WAVs (no
combined file): `mix` = one WAV (GB stereo, NES mono — the NES mix's lanes are identical); `channels` =
GB 4 stereo stems or NES 5 mono core channels (square1/2, triangle, noise, dmc); `pins` = NES 3 mono
analog pins (pulse, tnd, expansion). **LSDj song selection** (GB only): a `.sav` holds up to 32 named
projects but LSDj only plays its *working song* on boot, so `--song NAME` / `--song-index N` decode the
sav, promote the chosen project to the working song (pure-TS `decodeSav`/`encodeSav` →
`adopt({ sramBytes })`), and boot that; `--list-songs` prints the sav's song names. **LSDj length
auto-detect**: when a valid LSDj sav is loaded (identified by the `'jk'` magic) and no `--duration` is
pinned, `render` renders to the song's **HFF stop** — the APU master-enable `$FF26` (NR52) going
high→low, polled each ~100 ms chunk via `backend.readCpu` (lsdpack's technique) — reports the length
(`length: <ms> ms … hff:true`) and trims the WAV to it; `--max-duration` caps the no-HFF fallback.
`--duration` forces a fixed length. Rendered audio is streamed straight to the WAV files as it renders
(bounded memory), via `createWavWriter` over the backend's `appendFile`/`writeFileAt`. The tool is
[cli/sessions/render.ts](../packages/retroplug/cli/sessions/render.ts) (`renderTool`, a `CliTool`; parser
split into the pure, unit-tested [cli/renderArgs.ts](../packages/retroplug/cli/renderArgs.ts)). Commands are
owned by the TS root dispatcher [cli/cli.ts](../packages/retroplug/cli/cli.ts) — registered in
[cli/tools.ts](../packages/retroplug/cli/tools.ts), bundled by the `retroplug-cli-bundle` CMake target and
linked into `retroplug-cli` (`rp_cli_bundle`, over the CLI set's module table `rp_cli_modules`, which the dispatcher
branch and a session file both register, a session then registering the SDK, the set's `rp:sdk` host, which loads the
launch packs' TS halves with a top-level `loadAppPacks()`); [cli/main.cpp](../packages/native/cli/main.cpp) evals that
dispatcher for a command (it prints the top-level help + routes `<cmd> --help`), or a `<session.js>` file by
path as the dev fallback. Smoke: `pnpm cli:render-smoke`.

### The `pack` command and `--pack`

`retroplug-cli pack` ([cli/sessions/pack.ts](../packages/retroplug/cli/sessions/pack.ts), a shell `CliTool`: the
shell's sixth) installs, lists and removes packs
([02](02-native-host.md#packs-a-packages-native-half-loaded-at-run-time)):

```
retroplug-cli pack install <file.rppack|id[@version]> [--yes]
retroplug-cli pack for-rom <file>
retroplug-cli pack list [--json]
retroplug-cli pack roms [<id>]
retroplug-cli pack remove <id>
retroplug-cli pack new <id> [dir]
```

- **`install`** checks the archive whole, unpacks it into the packs folder (`RETROPLUG_PACKS_DIR` when set) and records
  it. It prints `<id> <version> installed`, then `loaded` when it loaded the pack now (the same TS half a `loadPackNow`
  loads, so an installed pack and a development one reach a session alike), or `takes effect at the next launch`, adding
  `(<version> is loaded)` when the process holds another version of the id. The same version again is refused: a fix
  ships as a new version.
- **`install <id>`** installs from the signed index ([06](06-build-test.md#the-index-client)) and resolves the pack's
  whole set first ([the design](../docs/downloadable-packs-part5-design.md)): a cart pack needing a console's platform
  no pack provides brings that pack, providers first. A set of one installs as above. A cart pack already installed but
  refused at launch (its console's pack was missing) is left out of its set: the providers install, then `<id> <version>
  is installed already; it loads at the next launch` is printed. A longer set prints `installing <id> needs:` and one
  row per pack (id and version, licence, source), then asks `Install these N packs? [y/N] ` (`Install this pack? [y/N] `
  for one) on a terminal (anything but `y` or `yes` is `pack install: cancelled`, exit 1) or, off a terminal, refuses
  with `needs more packs; run again with --yes to install them all` and installs nothing. `--yes` (or `-y`) skips the
  question and is refused for a file (`--yes applies to a pack id, not a file`). Each member prints its install lines as
  it lands; a member refused stops the rest, and the error names those that stayed installed. A set with a choice (two
  packs provide a needed platform) or a refusal (a cycle, a pack the index lacks, a stale installed provider: `update
  <provider> first`, an unfit version) prints why and installs nothing.
- **`for-rom <file>`** says what the index offers for a ROM: `<id> matches <file> as its cart` (a cart pack, whose set
  carries its console's) and `<id> opens <file> as <platform>` (a console pack for a platform not yet provided), each
  with its set's rows and an `install: retroplug-cli pack install <id>` line, cart matches first; or `no pack in the
  index opens <file>` (`adds to` when it already opens). It says first when the file already opens now. It fetches like
  `search`, falling back to the cached index; an unreadable file is `pack for-rom: could not read <file>: ...`.
- **`list`** is one row per pack id: id, version, origin (`installed`, or `development` for a `--pack` or
  `RETROPLUG_PACK_PATH` folder), status (`loaded`, `refused` or `not loaded`) and a note (the refusal's reason,
  `overrides the installed one`, `<version> at the next launch`, `removed at the next launch`). `--json` prints the rows
  as JSON (`[]` for none), and a `state.json` that does not read is a `warning:` line (on stderr beside `--json`).
- **`roms [<id>]`** lists the ROMs the loaded packs carry (the ones From Installed Packs offers): per pack
  `<id> <version> (<name>)`, then a row per ROM, `  <name>  <license>  <path>`, the path being the file in the pack's
  folder. With an id, a pack this process did not load is `pack roms: <id> is not loaded` (exit 1) and a loaded one with
  none prints `<id> carries no ROM`; with none at all, `no loaded pack carries a ROM`. There is no `--json`.
- **`remove`** prints `<id> is removed at the next launch`; the next launch's settle deletes the folder. An id that is
  not installed, or is a development pack, is refused.
- **`new`** scaffolds a pack repo from the SDK's [template](06-build-test.md#the-pack-sdk) into `dir` (default: inside a
  git work tree, `<its root>/retroplug`, with the template's top-level `.github/` left out and a note to add a CI job
  with `working-directory: retroplug`; elsewhere `./<id>`; the folder must be absent or empty), filling the `__ID__`
  placeholders in every text file and its names and copying any other file as bytes; the tool scripts come out
  executable. `<id>` is 2 to 31 characters of `a-z`, `0-9` and `-`, starting with a letter. The template is
  `RP_TEMPLATE_DIR` when set, else `templates/pack` beside the CLI's `bin/` (the SDK's layout; the build tree mirrors
  it). It writes `sdk.json` pinning the SDK's commit, read from `retroplug-sdk.json`, with a `warning:` line when that
  SDK was built from a dirty tree; a CLI that is not from an SDK writes none and says so. A scaffold that fails removes
  the folder it created. It boots no session.

Exit codes: a usage error or a refusal is 1 (`pack install: ...` on stderr); an archive that installed and whose load
was then refused is also 1, with the pack left installed and the line `<id> <version> installed` printed first. `pack
list` exits 0 beside a refused pack. The tool runs in the dispatcher's own process after its launch load, and boots a
session to do so, which a list alone does not need. It has no `keep`: every launch settles, so a removal is applied
before a later process could cancel it (Settings > Packs' Keep reaches one only in a process that has not launched
since), and it does not load Settings' Development packs (config.json's `packs.development`): only an app host's
launch does.

**The could-not-load hint.** A session (`runSession`, `runLongSession`) that fails when its store read a ROM no detector
classified (`SystemsStore.unopenedRom()`, set only for a file that exists with bytes) prints, after `ERROR: ...`, one
more line from the cached index, never fetching: `<Pack name> can open it: retroplug-cli pack install <id>` (the first
cart match whose set has members, else the first console match), `no installed pack opens <file>, and the cached pack
index has none that does`, or, with no cached index, `...; retroplug-cli pack for-rom <file> looks it up in the pack
index`. Its limits: it waits at most 2 s, and that wait counts against the bounded pump's 10 s backstop
(`cli/main.cpp`), so a session failing near the deadline may also print `session did not complete`; it names one pack
where several match; and `retroplug-cli render` gets none, since it loads its ROM in an engine job's own store.

`--pack <dir>` is a leading pair: any number of them, before the command or session file and nowhere else, so a tool's
own `--pack` is never read as one. Each folder is made absolute, put at the front of `RETROPLUG_PACK_PATH` before the
runtime starts (so the children a session starts inherit it) and passed to `ensureLaunchPacks` as a development folder,
which overrides an installed pack of its id. `--pack` with no folder exits 2.

## 3. The gap: the observe/assert half

This *was* the gap; §5–6 close it (the observe/assert half is now built). A test needs to see *what the
ROM did* and assert on it, in a form an agent can parse. NES APU registers (`$4000-$4013`) are
write-only / open-bus on real hardware, so you **cannot** observe MIDI→sound by reading registers — you
need the emulator's **decoded internal state**. That, plus memory/CPU introspection and structured
pass/fail, is what turns the CLI from an artifact producer into a ROM-test harness — and is exactly what
the shipped debug RPCs (§5) + `Timeline.at` + the TAP harness now provide.

## 4. Mesen's debugger is compiled in

The whole thing rides Mesen's own debugger, which is compiled into the Mesen pack's module, so a host has it when the
pack is loaded (the CLI loads it from beside its binary, [14](14-hosts-harnesses.md#hosts-and-harnesses)):

- **The whole debugger is compiled in.**
  [packages/mesen/deps/mesen/CMakeLists.txt](../packages/mesen/deps/mesen/CMakeLists.txt) builds the `mesen` static lib
  by a recursive glob of `Core/*.cpp` (+ `Utilities/`) with **no debugger exclusions**. That pulls in the entire
  `Core/Debugger/` subtree - `Debugger`, `Breakpoint` / `BreakpointManager`, `ExpressionEvaluator`, `MemoryDumper`,
  `TraceLogger`, `CallstackManager`, `Profiler`, `LabelManager`, `EventManager` - whose cases for a console the build
  compiles out (`MESEN_ENABLE_SNES` / `-PCE` / `-WS`) are guarded with the rest of that console.
- **It is linked into the Mesen pack.** The `mesen` package
  ([packages/mesen/native/CMakeLists.txt](../packages/mesen/native/CMakeLists.txt)) compiles
  [MesenNesSystem.cpp](../packages/mesen/native/src/system/mesen/MesenNesSystem.cpp) +
  [MesenNesDebugSession.cpp](../packages/mesen/native/src/system/mesen/MesenNesDebugSession.cpp) and links
  `libmesen`, and the pack's module (`rp-mesen`) carries it, as the `dev` list's static library does for the tests
  that include it. The shipped CLI links no Mesen, so the capability is present in `retroplug-cli` when the pack is
  beside it (the dev build stages it; a consumer's synced kit carries it).
- **A complete debug target already exists.** `MesenNesSystem` runs headless and single-threaded — it
  never calls `Emulator::Run()/RunFrame`, driving `NesCpu::Exec()` directly and claiming the emulation
  thread id — and lazily owns a `MesenNesDebugSession` (a full `rp::IDebugTarget`,
  [DebugTarget.hpp](../packages/system/native/src/system/DebugTarget.hpp)) reachable via
  `SystemBase::debugTarget()`. `getApuState()` reads `NesApu::GetState()` off the console (**no debugger
  init needed**); breakpoints/step/trace/profiler lazily call `InitDebugger()`.
- **The surfacing is done as the `debug` facet.** The C++ was compiled, linked, and reachable via
  `Engine → Project → SystemBase::debugTarget()`; it is now exposed through
  [DebugRpcService](../packages/native/src/host/rpc/DebugRpcService.cpp), which resolves the live system
  via `Engine::findSystem(id)` and forwards to `SystemBase::…` / `debugTarget()->…`. The facet was
  ported from the earlier (now-removed) harness surface rather than hand-rolled, so it is a strict
  wrapper over a proven `IDebugTarget`, verified by `test-native/cli-*.test.ts` against a real
  `bliptoaster.nes` — including a **read-watchpoint on the MIDI FIFO at `$40F1`** that fires.

## 5. Capability inventory (prioritized for a MIDI→APU ROM)

The whole inventory is **built** — each is a method on the `debug` facet (`DebugRpcService`),
resolving the live system via `Engine::findSystem` and forwarding to `SystemBase::…` / `debugTarget()->…`,
proven on a real `bliptoaster.nes` in `test-native/cli-*.test.ts`. Only Mesen native `.mlb` labels remain.

| Status | Capability | Mesen provides | RPC(s) + session use |
|---|---|---|---|
| **Built** | **Decoded per-channel APU state** — pulse1/2, triangle, noise, dmc: period, frequency Hz, duty, length, and the envelope three ways (`envelopeVolume` = the register nibble, `envelopeLevel` = the live decay counter, `envelopeOutput` = what the mixer uses) | `NesApu::GetState()` → `rp::ApuState` (no `InitDebugger`) | `getApuState(id): ApuState` → `.at(t, s => expect(s.backend.getApuState(id).pulse1.envelopeOutput).toBeGreaterThan(0))`. **The centerpiece** — the only way to observe MIDI→sound. The expansion twin `getExpansionAudioState` covers VRC6/VRC7/S5B/N163/MMC5 from the PROGRAMMED registers. |
| **Built** | **CPU-bus peek + region reads** (incl. the `$40F1` Everdrive MIDI FIFO) | `NesMemoryManager::DebugRead` (`PeekRam`); `GetMemory(MemoryType)` | `readCpu(id, addr): number\|null` (mapped I/O / FIFO); `readMemory(id, region): Uint8Array` (`MemoryRegion.Ram/OAM/…`). |
| **Built** | CPU registers + step + PC-run + register-write | `NesCpu::GetState/SetState`, `Debugger::Step` | `getCpuRegisters(id): CpuRegister[]`, `stepInstruction(id)`, `setCpuRegister(id, name, value)`, `runUntilPc(id, target, maxCycles)`. |
| **Built** | **Breakpoints + `runUntilBreak`** — exec/read/write watchpoints with expression conditions (`[$40F0]!=0`, `Y==0`, scanline/cycle gates) | `Breakpoint::Create` → `Debugger::SetBreakpoints`; `ExpressionEvaluator` | `setBreakpoints(id, Breakpoint[]): bool` + `runUntilBreak(id, maxCycles): BreakInfo`. The `$40F1` read-watch fires. Lazily inits the heavy debugger. The NES expression tokens are `value` / `address` / `iswrite` / `oppc` plus `frame` / `cycle` / `scanline` / `sprite0hit` / `spriteoverflow` (`ExpressionEvaluator.Nes.cpp`): the last group is what makes a PPU-timing condition expressible. Prefer `drainBreakHits` (below) unless you actually want to stop. |
| **Built** | Execution trace + step trio | `Debugger::GetExecutionTrace`, `TraceLogger` | `setTrace(id, on)`, `readTrace(id, count): TraceLine[]` (`{pc, text}`), `stepInto/stepOver/stepOut(id): BreakInfo`. |
| **Built** | **cc65 symbol labels + name lookup** | `LabelManager` ← cc65 `.dbg` (`rp::parseCc65Dbg`, which also resolves the `csym` C-name records - statics included - through their `sym`/`exp` chain) | `loadLabels(id, path): bool` (name-resolves disasm/profile/callstack) + `symbolAddress(id, name): number\|null` (`g_frame`, a static `s_mode1`, or an assembler label; pair with `readCpu` to read a ROM variable by name). **`.mlb` still needs a new parser** — Mesen's C# one isn't vendored. |
| **Built** | Profiler + disassembler + call stack | `Profiler`, `Disassembler`, `CallstackManager` | `beginProfile/readProfile(id)`, `disassemble(id, addr, count)`, `getCallStack(id)`. |
| **Built** | **EventManager** — every `$2000-$401F` + mapper register access, NMI/IRQ, DMA read, with PC/scanline/cycle and a `frame` stamp | `BaseEventManager::GetRawFrameEvents` + `GetFrameId` (a RetroPlug addition: the manager's own frame counter, incremented where the log rotates - the pre-render line, 21 scanlines away from `_frameCount++` - so the stamp never flips mid-vblank) | `drainEvents(id)` returns only what is NEW since the last call, oldest first, so a dense poll's concatenation is the distinct set (no dedupe key needed; `frame:scanline:cycle` is a stable identity). Mesen retains the frame in progress + the previous one, so poll at least once per ~16 ms; a slower poll loses frames, never repeats. |
| **Built** | PPU state (scanline/cycle/scroll) | `NesDebugger::GetPpuState` | `getPpuState(id)`. Marginal for an audio ROM (the framebuffer is already published for screenshots); the tilemap/sprite/palette **viewers** are not wrapped. |
| **Built** | Memory **write**/poke (arrange state before assertions) | `MemoryDumper::SetMemoryValue` / `NesMemoryManager::DebugWrite` | `writeCpu(id, addr, val)`. Note the poke has side effects **disabled**, so it reaches PRG/CHR RAM but not mapped I/O - a `writeCpu` to `$40F0` does NOT enter the Everdrive FIFO. |
| **Built** | **Core→host raw bytes**: the direction `stageMidiIn` doesn't cover. On the NES the ROM frames a `CMD_USB_WR` to `$40F0` and the cartridge hands the payload to the host (on hardware the N8's MCU forwards it out of the USB port; `retroplug-n8-hwtest fiford` reads the same stream). Lets a ROM being streamed to acknowledge what it consumed, so the host paces to it instead of guessing. | Nothing - RetroPlug's own [NesEverdriveFifo](../packages/mesen/native/src/system/mesen/NesEverdriveFifo.hpp), which parses `$40F0` writes as Edio commands exactly as the device's MCU does | `drainCoreBytes(id): Uint8Array`, a `SystemBase` virtual (`drainCoreBytes`, the inverse of a system node's `bytes` input), so no debug target is created. Take-not-peek; empty for a core with no such transport. The same FIFO serves the emulated **SD card**, whose root is the `mesen` role's `sdRoot` (spec/04), and the `CMD_F_FRD_MEM` **DMA** that reads a file off it straight into CHR-RAM or PRG (observable with `readMemory(id, MemoryRegion.Vram)` or `MemoryRegion.Rom`; the `$40FF` wait it makes the ROM do is modelled from the hardware transfer rate). |
| **Built** | **Transport depth + loss**: what that FIFO is holding and what it has DROPPED. The emulated queue is unbounded and instant by default, so a ROM can never be starved and never loses a byte; `setRoleConfig(id, "mesen", { fifo: "hardware" })` rebuilds the system under a new id with the cartridge's 2048-byte depth and ~150 KB/s wire (spec/04). Both absences hide a bug class: a ROM that cannot lose a byte never has its recovery path exercised, and one handed a chunk atomically is never starved mid-structure. | `NesEverdriveFifo`'s two stages (the wire, then fifo_a) | `getCoreTransportStats(id): { rxDepth, rxCapacity, droppedBytes, wirePending, txDepth }`. `droppedBytes` is cumulative (a read does not clear it), so sample and subtract; plotting `rxDepth` over a run is how a starvation bug shows itself. The bus a DMA holds is counted in `getCoreCounters(id)` (`n8.dmcFetchesDuringDma`, `n8.cartReadsDuringDma`), not here. |
| **Built** | **A core's own counters by name**: a number only one core has (the NES's reads of cartridge space while a DMA holds the bus) with no new RPC and no new `CoreTransportStats` field. A core reports `{ name, value }` pairs, dotted names, static strings. | `SystemBase::coreCountersInto(Sink<CoreCounter>)`, which Mesen's NES overrides | `getCoreCounters(id): Record<string, number>` (the RPC answers `{ name, value }[]` and `realBackend` folds it), empty for a core that counts nothing. Mesen's NES: `n8.dmcFetchesDuringDma` (a DMC sample fetch from cartridge space inside a transfer's window, answered `$00`) and `n8.cartReadsDuringDma` (an ordinary CPU read there); both cumulative for the run (spec/04). |
| **Built** | **Passive breakpoint capture**: the firings recorded during an ORDINARY render, not under `runUntilBreak`. Mesen's headless `SleepUntilResume` records a break and returns rather than blocking, and `MesenNesSystem::runUnit` already steps one instruction at a time, so the render loop notes the hit and resumes. That is what makes a Mesen condition a **continuous invariant** instead of something only a single-stepping run can see. | `Debugger::IsExecutionStopped` + `GetLastBreakEvent` polled in the render loop (armed only while a breakpoint set is installed) | `drainBreakHits(id): { hits, overflow }`, each hit carries `pc`, `address`, `value`, `scanline`, `cycle`, `cpuCycle`. Wrapped by `renderTimeline(s, tl, { invariants: [{ system, symbol, max }] })`, which resolves the symbol, installs the watchpoint, and throws with the frame position of the first violation. |

## 6. Integration — built + remaining

The plumbing tier is integrated end to end; only the new-wrapper tier + external-authoring packaging remain.

**Built.** Every capability is the same seam:
- **Native** — a decl in [DebugRpcService.hpp](../packages/native/src/host/rpc/DebugRpcService.hpp), an
  impl in [DebugRpcService.cpp](../packages/native/src/host/rpc/DebugRpcService.cpp) (`SystemBase* sys =
  engine_.findSystem(id)`, guard null, then `sys->…` or `sys->debugTarget()->…`), and an `addMethod` line
  in the `debug` facet of
  [BackendRpcRegistration.hpp](../packages/native/src/host/rpc/BackendRpcRegistration.hpp).
- **TS** — the method on the `Backend` interface + a verbatim-field mirror in
  [backend.ts](../packages/retroplug/src/backend.ts) (`ApuState`, `CpuRegister`, `TraceLine`,
  `BreakInfo`, `ProfiledFunction`, `DisasmLine`, `CallFrame`, `Breakpoint`, + the `MemoryRegion` const), a
  `realBackend.ts` impl (a bare cast / `bytesOrNull`), and a deterministic `MockBackend` stub.
- **Ergonomics** — `Timeline.at(ms, fn)` runs `fn(session)` after the render advances to `ms`, so a session
  reads state + asserts at a scheduled time; a ROM test reuses
  [testing/harness.ts](../packages/testing/ts/harness.ts) `test()`/`expect()` to **emit TAP**.
- **Proof** — one `test-native/cli-*.test.ts` per capability (breakpoint PCs, the `$40F1` watch), plus the
  agent-facing `cli/sessions/rom-test.ts`.

**Remaining.**
1. **Mesen native `.mlb` labels** need a new parser (cc65 `.dbg` ships); the tilemap/sprite/palette PPU
   viewers are also unwrapped. Both are CLI-only niceties.
2. **External authoring.** The ROM (and its tests) live outside this repo, so the
   `session`/`timeline`/`observe`/`expect` API should become an **importable, stable entry** the bundler
   resolves, so out-of-repo scripts can `import { Timeline, expect } from "…"`. Today a test lives in-repo
   (a shell session, a package's `examples/`, or `test-native/*.test.ts`), and the CLI's SDK serves the same
   surface to a consumer's own tests.
3. **Audio-active debug reads.** The shipped reads use `Engine::findSystem` — valid on the control thread
   while the audio thread isn't started (the CLI's direct render). Reading a live core *while the plugin
   plays* would need an invoker read-path; not needed for the CLI harness.

Authoring shape (from `cli/sessions/rom-test.ts`) — import `test`/`expect` from the harness (NOT
`runSession`; the harness owns TAP + `tjs.exit`), and read state through `s.backend`:

```ts
test("n8-midi: ch1 note → pulse1 at pitch; pulse2 silent", () => {
  const s = bootSession();
  const id = s.project.systems.addSystem(rom)!;
  let apu: ApuState | null = null;
  const tl = new Timeline()
    .note(200, 60, { channel: 1, durationMs: 400 })
    .at(400, (sess) => (apu = sess.backend.getApuState(id)));
  renderTimeline(s, tl, { durationMs: 800, warmupMs: 1000 });
  expect(apu!.pulse1.period > 0 && apu!.pulse1.envelopeVolume > 0).toBeTruthy();
  expect(apu!.pulse1.frequency > 250 && apu!.pulse1.frequency < 275).toBeTruthy(); // ~C4
  expect(apu!.pulse2.envelopeVolume === 0).toBeTruthy(); // ch1 only → pulse2 silent
});
```

(Breakpoints work the same way: `s.backend.setBreakpoints(id, [{ …read-watch on $40F1… }])` then
`runUntilBreak(id, max)` → assert the returned `BreakInfo` stopped there.)

## 7. Caveats & gotchas

- **Patched core, in the Mesen submodule.** `packages/mesen/deps/mesen` (the RetroPlug-mesen repo) is **not**
  pristine upstream - the single-threaded break model (`Debugger` `_lastBreak`/`GetLastBreakEvent`/`ResumeFromBreak`;
  `SleepUntilResume` *returns* instead of blocking) and the `Breakpoint::Create` factory were added for this headless
  harness. A Mesen bump **must re-apply** them or breakpoints/stepping break.
- **Single-threaded / emulation-thread-only.** Every debug op claims the emulation thread via
  `Emulator::SetEmulationThreadId(this_thread)` so Mesen's `IsEmulationThread`/`DebugBreakHelper` no-op.
  This fits the CLI's single-threaded direct-render model but is **unsafe from the audio thread**.
- **`audioRunning_` live-read bug class.** This repo has a known pattern where ops that read a live core were
  `audioRunning_`-guarded and went silently dead in the running plugin. Any debug RPC that reads
  live state must route to the correct single-threaded path (not be gated behind `audioRunning_`) — **verify
  with an actual exit-zero run, not by inspection.** (See [01-architecture.md](01-architecture.md) on the
  read door and threading invariants.)
- **NES-only.** Only `MesenNesSystem` has a `debugTarget()`; `MesenGbaSystem` has none and SameBoy returns
  nullptr — so on GB/GBA the reads degrade gracefully (`getApuState` → an empty `ApuState`, the
  CPU/breakpoint reads → empty/false), never throwing. The harness is inherently NES-scoped today.
- **Teardown ordering is delicate.** The debugger must be stopped while the `Emulator`/`DebugHud` is still
  alive, or `ScriptManager`'s destructor → `DebugHud::ClearScreen` segfaults. Preserve the
  `MesenNesDebugSession` / `MesenNesSystem` teardown order when porting.
- **`InitDebugger` is heavyweight** (builds the full per-CPU debugger graph). It is lazy-on-first-
  breakpoint/step/trace/profile, so `getApuState` + `readCpu` + `readMemory` (which don't need it) stay cheap
  and non-debug renders aren't slowed — keep that laziness.
- **APU `enabled` semantics.** `enabled` is only the `$4015` switch (often set once at init), **not** "a
  note is sounding." Gate APU assertions on `period > 0 && envelopeOutput > 0` (square/noise) or
  `period/outputVolume`, else false positives. And **`envelopeVolume` is the register nibble**: in
  hardware-envelope mode (`constantVolume` false) it is the decay PERIOD, which reads 0 for the fastest
  decay while the note is audible - `envelopeOutput` (constant ? nibble : live decay counter, 0 once the
  length counter is out) is the level the mixer uses.
- **Still unwrapped.** The PPU tilemap/sprite/palette **viewers** are compiled+linked but not wrapped
  (`getPpuState` scalar state is). cc65 `.dbg` labels are shipped; Mesen native `.mlb` label files still
  need a **new parser** (Mesen's C# one isn't vendored). A standalone `EvaluateExpression` is compiled
  but not surfaced (breakpoint expression conditions do go through the evaluator).
- **Known ROM bug, not a harness bug.** The committed `resources/roms/bliptoaster.nes` drives MIDI ch2 to
  Square1 (Square2 silent) — a stale cc65 binary already *caught* by `getApuState`. Rebuild the ROM; don't
  chase it as an integration defect.
