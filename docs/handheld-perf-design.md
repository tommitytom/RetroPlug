# Handheld performance: design

Branch `feature/handheld-perf-port`, cut from `feature/modularize` (29c892f97). It re-lands RetroPlug's half of
`feature/handheld-perf-modular` (041a9b072, never pushed) on today's tree, so LSDj (SameBoy) and the NES and Master
System carts run with headroom on the Anbernic RG35XX+ (Cortex-A53, muOS). That branch cannot be merged: since it was
cut, Mesen left this repo, and 909 commits of `feature/modularize` conflict with it. Its commits and per-topic plans
stay as the record of how the work was built; this port applies its combined change per topic to the current files.

The NES half of that branch (exact Mesen speed-ups, the fast NES PPU, triangle hold, Mesen's PGO) belongs to the NES
pack and is designed and built in that pack's own repo; RetroPlug's tree, build, tests and CI name no pack (AGENTS.md).
This doc covers what RetroPlug changes and the order the packs follow, which is the only place the two halves meet.

Device results of the old branch, the bar the whole port is held to (A53, real app, screen on, PGO + LTO,
`--perf-defaults` launcher): risa fast 71-76% load and realtime (exact 138%, not realtime), LSDj with idleSkip 51%
(exact 70%), smsggdj SMS 71% / GG 69%.

| | Topic | Changes output? | Gate |
|---|---|---|---|
| P | Pack contract changes, `RP_API_LEVEL` 7 | no | none |
| A | Handheld app fixes: launcher, frame-version tile pull, cross-build | no | none |
| K | Speed knobs: `auto` resolved per host, `--perf-defaults` | no | none |
| D | Game Boy wait-loop skip | timing only | `idleSkip` |
| E | PGO for SameBoy, local builds only | no | build option |

## 1. Order

1. **P, A, K, D and E here**, in that order. P lands first so every later commit builds against API 7. The branch is
   then pushed and its `build.yml` run must be green; call its commit X. X is what every pack pins, so the branch
   later merges into `feature/modularize` with a merge commit, never a squash.
2. **The NES pack** builds its half against X's SDK, moves its `sdk.json` to X and releases at API 7 (its own design).
3. **The carts and dev packs** that ride it repin to X (and the carts to the new NES pack release), release at API 7
   and are indexed. A cart's full run by hand, the one that needs its own resources, passes before the NES pack's
   release ships, since that release changes NES audio paths.
4. **`packs-ci`** in retroplug-packs is dispatched with `retroplug_commit` = X, and every entry must pass, the
   live-index legs included. Those legs install the newest version at RetroPlug's API level and refuse an entry with
   none, so they can only pass once the packs above are indexed at 7. Until RetroPlug merges, a client at level 6
   still picks the level-6 versions, and no RetroPlug release carries packs yet, so the window breaks nothing.
5. **The device run** (section 7) gates the merge.

Every push, pull request, release and index merge in this chain waits for the user's go-ahead at the time.

## 2. P: the pack contract, API level 7

Three changes reach what a pack compiles against or declares, so they land together and `RP_API_LEVEL`
(`packages/node-sdk/native/src/graph/rp_pack.h`) goes from 6 to 7 once, in the commit that makes the first of them:

- **`FrameBufferTriple`** (`packages/system/native/src/transport/FrameBufferTriple.hpp`, reached by a pack through
  `SystemBase::framebuffer()`): gains the publish sequence `version()` (section 4.2). A pack that publishes frames
  through it gets the version without a change of its own.
- **`PpuState`** (`packages/system/native/src/system/DebugTarget.hpp`, filled by a pack through `ppuStateInto`):
  gains a fast video mode's frame counts since power-on, `fastLite` (nothing redrawn), `fastFull`, `fastPartial` and
  `fastConverted` (lite frames a mid-frame change turned partial). A core without a fast video mode leaves them zero;
  while one runs exact, every frame counts as full.
- **`ConsoleDescriptor.speedKnobs`** (`packages/core/ts/consoles.ts`): the optional `SpeedKnob` map of section 3. A
  pack built at 6 would not break on it alone, but it rides the same bump.

The test packs under `packages/native/test/packs` are rebuilt at 7, and the loader's refusal of a pack built at
another level keeps its test. The console fixture (`console-fixture`) declares one speed knob of its own, a role field
whose non-exact value changes nothing audible, so RetroPlug proves the whole `auto` path on a pack with its own fixture,
and `build.yml`'s `sdk-fixture` job proves it on a pack built from the SDK alone.

## 3. K: speed knobs, `auto` resolved by the host

A console marks some of its role's setting fields as speed knobs: an enum whose values are `auto`, an exact value and
one or more cheaper ones. SameBoy's is new here (D), additive (zod `.default()` fills it, no version bump, no
migration step):

| Role | Field | Values | Meaning of the non-exact value |
|---|---|---|---|
| `sameboy` | `idleSkip` | `auto` / `off` / `on` | wait-loop skip (D) |

- The default is `auto`, and `auto` is what a project SAVES. A default that flipped to the fast value on the handheld
  would be written into the `.rplg` and travel to the desktop; `auto` keeps the choice with the host, as the existing
  `region: "auto"` and `n8Link: "auto"` fields do.
- `ConsoleDescriptor.speedKnobs` names, per field, the value `auto` resolves to on each side (`exact`, `perf`) and
  `exactWhenLinked` for a field a link-cable group forces exact. The node's own enum has no `auto`.
- Resolution happens in TS, in the graph build (`packages/retroplug/src/graph/buildGraph.ts`, a new
  `graph/speedKnobs.ts`); native receives concrete values only and never knows about hosts:
  - `retroplug-sdl --perf-defaults` makes `auto` mean `perf` for that process. The muOS launcher passes it.
  - Every other host (desktop SDL without the flag, the plugin, the CLI, the Node host) resolves `auto` to `exact`.
  - Offline renders (`retroplug-cli render`, System > Render jobs) always resolve `auto` to `exact`, on the handheld
    too: they are not deadline-bound, so they produce the reference output.
  - An explicit value in a project wins on every host.
  - A node never applies a field missing from its document, so once the host bit has been on in a process, a knob that
    resolves exact is written as an explicit exact value (`EngineGraph` tracks `perfDefaultsEverOn`); before that an
    absent knob field is written as nothing, which keeps every existing golden unchanged.
- `idleSkip` is forced off for a system in a link-cable group (`linkGroupId != 0`), whatever the knob says.
- **The menu shows a knob as a plain row** (`Idle Skip`, `Auto` first), with no description under it: the old
  branch's `RoleRow.help` and the greyed `infoRow` it drew are not ported. What `idleSkip: on` trades is documented in
  `docs/sdl-standalone.md`'s settings section instead: it replays a verified wait loop instead of emulating it, is
  exact in output, and is off in a link group. The same section documents `--perf-defaults` and `auto`.

## 4. A: handheld app fixes

### 4.1 muOS launcher (`packaging/muos/RetroPlug/mux_launch.sh`)
- Launch with `--block-size 1024 --render-ahead 4096` (plus `--perf-defaults`, which K adds). Render-ahead is
  `AudioHost`'s; only the flags were missing. `--block-size 4096` without render-ahead is the configuration that
  streamed at ~30k frames/s against muOS PipeWire's locked 256-frame quantum.
- The idle inhibit: run `retroplug-sdl` in the background, re-assert `SET_VAR system idle_inhibit 1` every second
  while it lives (muOS `idle.sh` rewrites it every 5 s), write its pid to `/run/muos/idle_game_inhibit` and
  `/run/muos/idle_sleep_inhibit`, `wait` on it, then remove both files and reset the variable. The launcher exits
  with the app's status and never orphans it. Without the inhibit muOS drops to the powersave governor (480 MHz) and
  mutes Master after 120 s without input.

### 4.2 Redraw a tile only for a new frame
- `FrameBufferTriple::version()` returns the publish sequence (section 2).
- `SnapshotRegistry` (`packages/native/src/host/engine/SnapshotRegistry.hpp`) keeps the core frame version per slot
  and copies a frame only when it moved; a system rebuilt under the same id continues its versions past the old
  core's, so a tile never mistakes a new core's first frame for one it has shown. `Frame` gains `version` and
  `unchanged`; `readFrameIfChanged(id, sinceVersion)`.
- `Engine::getFrameIfChanged`, `RpcFrame.version` / `unchanged`, the RPC in `EngineRpcService` and
  `BackendRpcRegistration.hpp`; TS `Backend.getFrameIfChanged`, `FrameData.version` / `unchanged`.
- `EmulatorTile.tsx` keeps the shown version and canvas, and asks from version 0 again when its canvas is recreated
  (only a remount gives the tile a blank canvas).
- `spec/02-native-host.md` and `spec/03-ts-layer.md` document the call beside `getFrame`.

### 4.3 The cross-build
- `cmake/toolchains/aarch64-cortex-a53.cmake` moves to gcc-13, as CI's arm64 jobs build with. gcc-12's aarch64
  optimiser miscompiles reflect-cpp's settings parse once a node's settings struct reaches 18 fields: at -O2/-O3 it
  segfaults at the first `setGraph`.
- MicroQuickJS's table generators, `mqjs` and the pack runner are built for the target and run at build time, so the
  toolchain sets `CMAKE_CROSSCOMPILING_EMULATOR` to qemu-aarch64-static. `docs/arm64-cross-build.md` says so.

## 5. D: Game Boy wait-loop skip

### 5.1 SameBoy patch
A third tracked patch, `cmake/patches/sameboy-idle-advance.patch`, applied by `cmake/sameboy.cmake` like the others.
It exposes:
- `GB_idle_advance(gb, cycles)`: wraps the internal `GB_advance_cycles`, asserting `cycles <= 32` (64 changes a value;
  128 or more breaks `display_run`).
- `GB_idle_can_skip(gb)`: the CPU is in ordinary run mode (not halted, no halt bug, not stopped), IME is set with no
  `ei`/`reti` delay pending, an interrupt is enabled with none pending, no OAM DMA bus conflict, no HDMA in flight, no
  speed switch in progress, and no rewind buffer armed.

### 5.2 Detection (`SameBoySystem`, no ROM-specific addresses)
1. Candidate: after a `GB_run` step, the pc equals one seen within the last few instructions with identical
   registers (A, F, BC, DE, HL, SP).
2. Verification, once per loop: run one iteration with SameBoy's read and write memory callbacks installed. Accept
   only if it writes nothing and reads only ROM, WRAM or HRAM, and only if interrupts are enabled and settled at every
   boundary it would be replayed from (`ime` set, no `ei` delay pending, not halted). Verification also stops where
   the skip does (the block's end, the front queued button, the serial byte the GB is ready to clock in), aborting
   with no verdict, so a host byte or a due button is never applied late.
3. Record the accepted iteration: per instruction, the cycles it advanced the core by and every register at the
   boundary after it. An iteration longer than 32 instructions is refused.
4. Cache the verdict by head state (pc, ROM bank, registers) and clock speed, accepted and rejected, with the reads
   the iteration made. The cache is bounded (64 verdicts, at most 4 per pc) and replaces instead of freezing: a pc at
   its cap gives up one of its own variants, a rejected one first and otherwise the least recently matched, and a
   full table evicts by the same rule, recency being a per-variant stamp of the block step counter. A pc whose
   verdicts keep being rejected is re-verified once per 1, 2, 4 ... of its head visits (capped at 64).
5. No detection or verification while a cable links the console.
6. The candidate check is cheap on a miss: a count per hash bucket of the ring's states says a state is not in the
   ring without scanning it. A core that has gone 32768 steps since the boot ROM finished, or since its last skip,
   without skipping is quiet: the detector looks at one step in 64 until the next skip, and the other steps run as
   with the knob off. A loop of P instructions still revisits a sampled state within P samples, so a quiet core finds
   a loop late by at most (P / gcd(P, K)) * K steps, K being the stride of 64: at most 960 steps, at P = 15 (one that
   an interrupt breaks more often than that is not found while quiet, and would skip little). A quiet detector also
   finds loops of 18 to 32 instructions whose P / gcd(P, 64) is at most 16 (P = 32, 24, 20, 18 among them), which the
   every-step ring does not, so the RULES for what is verified, accepted and replayed are unchanged, not the set of
   loops found. A cart whose only wait loop is 18 to 32 instructions therefore alternates between skipping while quiet
   and not skipping for 32768 steps; its output is unaffected. The quiet count includes halted and cable-linked steps
   after the boot ROM. The ring, the filter and the quiet state reset on activation (a savestate load or a model
   restart) and on a knob change, so which steps the detector looks at depends only on the core's steps since
   activation, and two runs from the same state with the same block sizes skip identically; output never depends on
   that schedule. Measured on mGB, an
   embedded synth with no loop the skip accepts: the knob on cost about 20% of its speed against off with the detector
   on every step, and under 2% with the filter and the quiet stride.

### 5.3 Skip (exact, one instruction at a time)
At an accepted head with matching registers and `GB_idle_can_skip`, replay the recorded steps in order, wrapping back
to the first at the end of each iteration: advance that instruction's cycles through `GB_idle_advance`, then test at
that boundary whether an enabled interrupt is pending, whether `GB_idle_can_skip` still holds, or whether the block's
target (the front queued button or serial byte included) is met. Any of them stops the replay and puts back the
registers recorded after that instruction, so the next `GB_run` resumes where real execution would be and takes the
interrupt itself. SameBoy samples `IE & IF` once per instruction, so a dispatch always begins on a boundary and the
replay is sample-exact.

`RETROPLUG_IDLE_STATS=1` prints the skip's counters every 500 blocks (`docs/sdl-standalone.md`); it is a diagnostic,
off by default.

## 6. E: PGO for SameBoy, local builds

- A CMake option `RETROPLUG_PGO=off|gen|use`, default `off`. `gen`: `-fprofile-generate -fprofile-update=single`.
  `use`: `-fprofile-use -fprofile-correction -fprofile-partial-training -Wno-missing-profile`. GCC only; configure
  fails with a clear message on any other compiler. It applies to the `sameboy` core and the `retroplug-sameboy`
  wrapper. A pack that wants PGO builds its own; the option name is not a contract.
- `tools/pgo-build.sh <build-dir> [cmake args...]`: configure `gen`, build, train, reconfigure `use`, rebuild, in the
  same build dir so the `.gcda` files sit beside the objects. For the ARM cross-build, training runs the ARM binaries
  under qemu-user on the dev machine; no device is needed.
- The phase switch is proved: every object's `__gcov` counters are zero after a `use` build, and a control object
  recompiled away from its `.gcda` must differ from the `use` build's.
- Training is a `retroplug-cli` session under `tools/pgo/` (`train.ts`, `report.ts`) that loads no pack:

  | ROM | Workload | Knob |
  |---|---|---|
  | mGB (`packages/mgb/rom/mGB.gb`) | MIDI | `idleSkip` off and on |
  | LSDj (local ROMs only, when present) | play, stopped | `idleSkip` off and on |

  A run without the LSDj fixtures now fails unless `PGO_ALLOW_SKIP=1`. `tools/pgo-build.sh` refuses `build/`, and it
  leaves its build dir at `RETROPLUG_PGO=use` (`tools/arm-build.sh` returns `build-arm` to off unless
  `RETROPLUG_PGO=use` is set).

  The script prints a before/after speed table per scenario and flags one that gets slower; a held-out LSDj song the
  profile never trained on must not be slower.
- No CI or release workflow builds RetroPlug with PGO; spec/07 carries that as a work entry.

## 7. Verification

Each topic is done when its gate exits zero.

| Topic | Gate |
|---|---|
| P | The native `[packs-boundary]` tests and `retroplug-packs-heap-test`; the test packs rebuilt at 7; the loader refuses a pack built at another level; `sdk-fixture` green. |
| A | The engine-graph tests for the frame version across a same-id rebuild; `test-native/app-frame.test.ts` (an unchanged frame comes back `unchanged` with no pixels, a new one with a higher version, version 0 always with pixels); the UI harness's tile-redraw check; `tools/arm-build.sh` completes; `sh -n` on the launcher. |
| K | `test/graph/speed-knobs.test.ts` on SameBoy and the console fixture (per host bit, explicit values win, offline render resolves exact, a link group forces `idleSkip` off, an absent knob is written exact once the bit has been on); the build-graph role golden; every render and parity golden byte-identical with no host flag; the recorded menu matrix gains only the `Idle Skip` row, with no help rows. |
| D | The idle tests on the RGBDS-assembled ROM (identical APU register stream at identical sample indices; the LY-poll, RAM-write, interrupts-off and `di ... ei` negatives never skip; the DE context-counter case keeps engaging; the serial case lands each byte on its exact-mode sample); the real-LSDj 60 s register-stream comparison where the ROMs exist; the LSDj goldens unmoved at the default. |
| E | `tools/pgo-build.sh` completes all four phases; the speed table shows no scenario slower and the held-out song not slower. |
| Packs | `packs-ci` with `retroplug_commit` = X green, build and live-index legs (section 1). |
| Device | On the Anbernic: this branch's PGO + LTO cross-build, with the NES pack's local PGO + LTO cross-build installed from file, launched through `mux_launch.sh` (so with `--perf-defaults`), `RETROPLUG_SDL_AUDIO_STATS=1`, PipeWire reset before each measurement (`/opt/muos/script/system/pipewire.sh stop`/`start`): risa playing, LSDj playing, smsggdj SMS and GG, each within a few points of the old branch's load, at ~48k frames/s with 0 underruns; a framebuffer grab checks the picture. The NES pack's indexed linux-arm64 release is measured the same way, as the build users get. A clear regression blocks the merge. |

Desktop suites run per topic as AGENTS.md's verification section names them (`pnpm test`, `pnpm test:native`,
`pnpm test:ui`, `pnpm test:plugin`).

## 8. Out of scope

- The old branch's help lines (`RoleRow.help`, `infoRow` under a row) and its per-topic plan docs.
- PGO in RetroPlug's CI or release workflows (a spec/07 entry).
- Skipping Game Boy rendering when its screen is hidden, arming the stem tap only when routed, compiling out SameBoy
  cheats and rewind; automatic render-ahead when the server quantum is smaller than the block; pre-scaled or GPU tile
  blits.
