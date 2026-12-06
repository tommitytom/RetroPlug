# Downloadable packs part 3b-4: the C++ tests that still load Mesen. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** RetroPlug's Catch2 binaries load no outside console pack: every C++ case whose subject is Mesen runs in the
Mesen repo's `retroplug-mesen-test`, every case whose subject is RetroPlug's code runs here on a Game Boy (mGB) or on
RetroPlug's own fixture console `consolefix`, and the one binary that still registers Mesen does so only for the part 6
rows of `BuildGraphGoldens`.

**Architecture:**
- **Three milestones, three push gates, as 3b's were.** 3b-4a is RetroPlug alone: `consolefix` grows what the C++
  cases need (a channel tap, one ingress queue with counters, an audible button, the applied gain read back, a state
  ceiling, a debug target, a heap-test twin), the shell's cases move onto it or onto mGB in place, and the SDK's testing
  package gains a slim node rig. 3b-4b moves the Mesen cases to the Mesen repo, pinned to 3b-4a's SDK. 3b-4c deletes
  them here, takes Mesen out of three binaries and parks the fourth's Mesen rows in a binary of their own.
- **A rewritten case keeps its claim.** A case that rode a NES to prove RetroPlug's code (the engine's tap trailer, the
  node template's staging, the pack loader's heap boundary) proves the same thing on `consolefix` or mGB: the vehicle
  changes, the assertion's meaning does not, and where a count or a lane number was the NES's (three pins, five
  channels) the fixture's matching mode gives the same shape. A case that cannot keep its claim stops the task.
- **A moved case is a translation, never a relaxation.** It keeps every assertion, constant and golden (the frame
  hashes move as they are, checked on every platform, as they are today); only includes, ROM paths and the rig change.
- **The pin rule from 3a holds**: the Mesen repo's `sdk.json` names a green RetroPlug commit, so 3b-4b pins Gate A.

**Tech Stack:** C++20 (the fixture console, the node rig, Catch2 cases), TypeScript (the fixture's descriptor,
`buildGraph`'s golden generator), CMake, Bash, Node (runners; never Python), GitHub Actions.

---

## Where this sits

[spec/07's "Part 3b-4"](../spec/07-remaining-work.md#part-3b-4-the-c-tests-that-still-load-mesen) is this milestone,
and `.superpowers/part3b/inventory-cpp.md` is its case-by-case survey (2026-12-05; every case below is sorted there,
with the F-numbers this plan uses for the fixture's features). 3b-1 to 3b-3 are built and pushed (RetroPlug
`e51b6a122`, Mesen `168bff2`, `sdk.json` pinning `86456af4e`). Today four binaries reach Mesen:

| Binary | How | After 3b-4 |
|---|---|---|
| `retroplug-audio-test` | `PACKAGES ${RP_DEV_PACKAGES}` | no Mesen: `NesSplitRouting` becomes `FixtureSplitRouting` on `consolefix` |
| `retroplug-engine-graph-test` | dev list; `NodeRig` registers `rp_mesen_package()`; it holds the generated product table | no Mesen; `BuildGraphGoldens`' part 6 and cart rows move to `retroplug-part6-goldens-test`, the product table and `Packages.test.cpp` to `retroplug-products-test` |
| `retroplug-packs-test` | `LIBS retroplug-mesen`, the Mesen pack built before it | no Mesen: `MesenPack` becomes `ConsoleFixturePack`; `PackInstall` installs `consolefix` |
| `retroplug-packs-heap-test` | loads `mesen-heap` | loads `consolefix-heap` |

**The user's decisions (2026-12-06), on top of 3b's** (no RetroPlug test depends on an outside console pack):
- **The node-level Mesen cases move whole onto a slim node rig the SDK ships** in its testing package (about 25
  `SystemNode` cases that compare a Mesen node's render with a directly built core, bit for bit). The rig is also what
  3c's pack template will test a pack's native node with.
- **`consolefix` grows a channel tap** (not a C++-only test console inside a binary), so the engine's tap code, its
  validation and its re-arm through a script-pack reload are held on a console pack RetroPlug owns.
- **`BuildGraphGoldens`' ordinary rows re-record on Game Boy and `consolefix` documents; its 14 part 6 role rows and
  its cart rows stay on Mesen until part 6** (the N8 cart code leaves in part 6 too).
- **`EngineJobs`' NES and SMS rows become direct-core renders on a reused thread and on parallel threads** in
  `retroplug-mesen-test`: no SDK growth.
- **The heap test keeps its debug coverage**: `consolefix` grows a whole `IDebugTarget`.
- **The frame-hash goldens move unchanged** and stay checked on every platform.

## Decisions this plan makes

- **Mesen's rows of `BuildGraphGoldens` get a binary of their own, `retroplug-part6-goldens-test`**, the only Catch2
  binary in RetroPlug that runs a Mesen core after 3b-4 (beside the Node addon and `retroplug-render-host-test`, which
  take the dev list for the part 6 TS cases, and Mesen's own `retroplug-mesen-test`). It is deleted in part 6 with the
  rows.
- **The generated product table and `Packages.test.cpp` move to a binary of their own, `retroplug-products-test`.**
  Today the table is added to `retroplug-engine-graph-test` (`packages/native/CMakeLists.txt:489`), and it must link
  every package any product names (`cmake/packages.cmake:2573-2576`), Mesen included (the dev-list products). So the
  table's binary takes the dev list and links Mesen statically to call `rp_mesen_package` for a registration row, and
  runs no core; it outlives part 6. With it gone, `retroplug-engine-graph-test` takes the desktop list (the dev list
  without `mesen`), and a stray `rp.mesen.*` there fails to plan instead of quietly passing.
- **The fixture's tap modes mirror the NES's numbering**, so each split case keeps its shape: mode 1 `split` (two mono
  voices, as today's construct-time split), mode 2 `splitRef` (three mono: the two voices and the mix reference, so a
  pair per stream needs six lanes and a 4-lane host falls back, as `StereoPinSplit`'s does), mode 3 `voices` (five mono
  voices, so packing runs past four streams, as `ChannelSplit`'s does). The TS descriptor declares the tap
  (`capabilities.channelTap`, each split's `tapMode`) exactly as Mesen's NES descriptor does.
- **The fixture's MIDI still applies at the block's start**, now through one queue sorted by frame (stable, so ties keep
  staging order): the last note wins, which makes frame order audible enough for `HostIo`'s ordering case without
  changing any sound a 3b case recorded. Frame-accurate application (inventory F6) is not built.
- **The node rig ships as source in the SDK's testing package** (`retroplug-testing-node-rig`: the rig over
  `GraphHost`, three test nodes, the twin helpers, the settings oracle and a determinism object), with `graph-runtime`
  joining the SDK's staged packages and nothing else (`core` is not needed). RetroPlug's own `NodeRig` builds on it,
  so one copy exists and RetroPlug's suite exercises it. A rig on the C ABI alone was weighed and refused: it would test
  a second executor instead of GraphHost, and lose the cases that hold wire-to-param routing, the planner's refusal
  codes and the adopt timing (`.superpowers/part3b4/survey-node-rig.md`, restated in Task 9).
- **`retroplug-mesen-test` grows by files, not by binaries**: the moved cases land in `packages/mesen/native/test/` as
  new files beside the 11 it has, built by the same target in RetroPlug's tree (where `mesen-downstream` runs it) and in
  the Mesen repo's standalone build.

## Rules for a rewritten case (RetroPlug, 3b-4a)

| On a NES | On `consolefix` |
|---|---|
| `kNesType` (`rp.mesen.nes`), `RP_BLIPTOASTER_ROM_PATH` | `kFixtureType` (`rp.consolefix.tone`), `RP_CONSOLEFIX_ROM_PATH` (`tone.rpfix`) |
| a note on the pulse channel (`0x90 0x45 0x7f` and the like) | the same bytes: the fixture sounds any note-on |
| `channelExportMode` 1 (`stereoModPins`), 3 pins | `layout` mode 1 (`split`), 2 voices |
| mode 2 (`pinsPlusRef`), 4 pins | mode 2 (`splitRef`), 3 streams |
| mode 3 (`individualMono`), 5 channels | mode 3 (`voices`), 5 voices |
| `pins.pulse`, `pins.tnd`, `pins.expansion`, `pins.mixref` | `voice.a`, `voice.b`, `voice.ref` |
| `channels.sq1` .. `channels.dmc` | `channels.a` .. `channels.e` |
| `expansionVolume` (the NES's extra param) | `level` (0..200, whole percent) |
| `static_cast<MesenNesSystem*>(...)->acceptedBytes()` | `core->inputAccepted()` (a virtual on `SystemBase`) |
| reading the APU | `getMemory(Ram)` bytes (`ConsoleFixture.hpp`'s `RamByte`) or a `ToneSystem` accessor |
| `rp_mesen_package()` | `rp_consolefix_package()` |

And:
- **Every Engine-based case registers the fixture itself** (`e.addNodePackage(rp_consolefix_package())`, or the rig's
  helper): `consolefix` is in no product list.
- Where the NES gave a count the fixture's mode gives another (three pins, two voices), the case's arithmetic follows
  the mode, and its comment says which claim the number carries. Silence checks (`lanes past the layout are 0`) keep
  their form at the fixture's lane count.
- A case on mGB where the system was only a bystander (a cart's neighbour, the far end of a serial wire) keeps every
  assertion about the code under test; nothing reads the bystander's audio unless the case did before.
- Each rewritten case's comment says what it proves, never "step N" or "Task N", wraps at 120 columns, and never uses
  the em dash character. Its name loses "NES" where the NES is gone.

## Rules for a moved case (Mesen repo, 3b-4b)

| RetroPlug | Mesen repo |
|---|---|
| `packages/native/test/engine-graph/SystemNode.test.cpp` and siblings | `packages/mesen/native/test/<Name>.test.cpp`, one file per subject (Task 11 names them) |
| `RP_BLIPTOASTER_ROM_PATH`, `RP_SMS_ROM_PATH`, `RP_GG_ROM_PATH`, `RP_SMS_SAV_PATH` | the Mesen test binary's ROM defines over `test/roms/` (add any it lacks in `native/CMakeLists.txt`) |
| `GraphDocs::romFor("rp.mesen.gba")`'s synthetic GBA ROM | a copy of its generator in `native/test/MesenTestRoms.hpp`, its header naming RetroPlug's original |
| `NodeRig` (RetroPlug's) | `testing/NodeRig.hpp` (the SDK's, Task 9) |
| `Engine::kDefaultMaxBlockFrames` | `SystemBase::kDefaultBlockFrames` |
| an `Engine` + SyncTap arm, where only the core's half is Mesen's | the core's tap armed directly: `channelTap()->setExportMode(m)` and `setBlockLanes(2 * streams)`, as the node does |

And:
- Every assertion, constant, frame count and golden stays as it is. If a case needs something neither the SDK nor
  the Mesen tree offers, stop and report rather than weaken it.
- A battery cart is built from bytes the case reads (`readFile`), never from a path a rebuild could write back to.
- The file's header says what it proves and one line: `Moved from RetroPlug's <file> (part 3b-4).`

## File structure

**RetroPlug:**
- `packages/native/test/packs/console-fixture/`: `ConsoleFixture.hpp`, `ConsoleFixture.cpp`, `ts/consoles.ts`,
  `ts/app.ts` (Tasks 1-3); create `ConsoleFixtureDebug.cpp` (the debug target, Task 3), `roms/tone.labels` (Task 3),
  `heap/consolefix-heap.pack.json` (Task 7), `LICENSE` (Task 7); `CMakeLists.txt`; `test/ConsoleFixture.test.cpp`.
- `packages/native/test/engine-graph/{GraphDocs,NodeRig}.hpp` (Task 4); the rewritten cases in
  `test/audio/` (Task 5), `test/engine-graph/` (Task 6), `test/packs/` (Task 7), `BuildGraphGoldens.test.cpp` and the
  goldens' generator (Task 8).
- `packages/testing/native/` and `cmake/sdk/` (Task 9).
- `packages/native/cmake/tests.cmake` (Tasks 4, 5, 7, 8, 14); runners and docs (Tasks 10, 14, 15).

**The Mesen repo** (`packages/mesen`): `sdk.json`, `native/CMakeLists.txt`, `native/test/*.test.cpp` (Tasks 11-13).

---

# Milestone 3b-4a: RetroPlug's own (RetroPlug only)

Tasks 1 to 3 grow `consolefix`; each adds its cases to `test/ConsoleFixture.test.cpp` first, watches them fail, then
builds. Verify each with:

```bash
cmake --build build --target retroplug-consolefix-test retroplug-consolefix-pack retroplug-consolefix-pack-archive -j$(nproc)
build/bin/retroplug-consolefix-test
# the 3b cases that ride it: the runner takes ONE filter, so one call per slug
for t in app-construct-edit stage-node-midi param-republish app-empty-sav; do pnpm test:native $t || exit 1; done
pnpm test:native:packs packless      # missing-packs and live-load-audio run only in pack mode
pnpm test:ui audio-routing-pins && pnpm test:ui:packs
pnpm test:cli-ts && pnpm test:cli-ts:packs   # leg 9b and section 10's pack mode install the consolefix archive
```

Any value a 3b TS, UI or CLI case asserts that moves stops the task: none should, and a change is never re-recorded as
noise. The fixture's own Catch2 cases may change shape only where a task says so.

### Task 1: `consolefix` grows a channel tap

**Files:**
- Modify: `packages/native/test/packs/console-fixture/ConsoleFixture.hpp`, `ConsoleFixture.cpp`, `ts/consoles.ts`,
  `ts/app.ts`, `README.md`, `test/ConsoleFixture.test.cpp`

Read first: `packages/system/native/src/system/ChannelTap.hpp` (the contract: `exportMode()` is the mode last given,
the construct-time one before any arm; `setExportMode` runs between blocks on the block thread and may neither allocate
nor restart the core); the NES's implementation of the same (`MesenNesSystem::channelTap`, `channelExportMode`,
`setBlockLanes`) and node (`packages/mesen/native/src/system/mesen/MesenNode.cpp:202-245`: the tap ports, the exclusive
port groups and `lanes()`); `packages/native/src/host/engine/Engine.cpp:520-535` (the engine arms modes 1 to 3 only)
and `:948-970` (restore, then arm); `packages/mesen/ts/consoles.ts:105-135` (the descriptor shape to copy).

**The tap, exactly:**

| Mode | `layout` label | Streams (`channelLayoutInto`) | Lanes written | Ports |
|---|---|---|---|---|
| 0 | `mix` | `{"Mix", true}` | `(A + B) / 2` on lanes 0 and 1 (unchanged) | `mix` |
| 1 | `split` | `{"Voice A", false}`, `{"Voice B", false}` | A on 0, B on 2 (unchanged) | `voice.a`, `voice.b` |
| 2 | `splitRef` | Voice A, Voice B, `{"Mix ref", false}` | A on 0, B on 2, `(A + B) / 2` on 4 | `voice.a`, `voice.b`, `voice.ref` |
| 3 | `voices` | Voice A to Voice E | A, B, C, D, E on 0, 2, 4, 6, 8 | `channels.a` .. `channels.e` |

- The voices: A = square(phase), B = square(2 x phase), C = square(4 x phase), D = square(8 x phase), E =
  square(16 x phase), all at `0.25 * level / 100 * gain` (a shift of the 32-bit phase, as B is today). The mix stays
  `(A + B) / 2`: C, D and E exist only as tap streams, so no sound a 3b case recorded moves. README says so.
- `ToneSystem` holds `std::uint32_t exportMode_` (the `Layout` enum gains `SplitRef = 2` and `Voices = 3`); the
  constructor sets it from `ToneConfig::layout` (any value above 3 is mix). `layout()` becomes `exportMode()`'s typed
  view; the RAM byte `kRamLayout` mirrors the live mode.
- `ChannelTap* channelTap() override { return &tap_; }`, where `tap_` is a nested `final : ChannelTap` whose
  `setExportMode(m)` stores `m` when it is 0 to 3 (anything else is ignored) and calls `mirror()`. No allocation, no
  reset: the phase, the gate and the note carry on.
- `finishBlock` writes the live mode's lanes when `laneCount >= 2 * streams` (mode 0 needs 2), else the mix on lanes 0
  and 1, as the NES falls back.
- `setBlockLanes(std::size_t n) override` stores `n` in `blockLanes_`, read by `std::size_t blockLanes() const` (F16:
  the case that the node tells the core which lanes it drains).
- `onSampleRateChanged(rate)` and a build at `rate` give the same phase increment (F15): both go through `retune()`,
  which reads only `sampleRate_`, `note_` and `transpose_`. Add the case that holds it.

**The node:** `adjust_layout` adds `voice.a`, `voice.b`, `voice.ref`, `channels.a` .. `channels.e` (mono, in that
order: output indices 1 to 8) and `l.exclusive.push_back({"voice.*", "channels.*"})`. `lanes()` follows the NES's:
the mix when `mix` is connected, when no tap port is, or when the live mode is 0; otherwise the live mode's ports, each
mono stream's two lanes pointed at its one port buffer (`voice.*` for modes 1 and 2, `channels.*` for mode 3).

**The TS halves:**

```ts
// ts/consoles.ts, the members that change
const LAYOUT_VALUES = ["mix", "split", "splitRef", "voices"] as const;
const VOICES = ["voice.a", "voice.b"];
const CHANNELS = ["channels.a", "channels.b", "channels.c", "channels.d", "channels.e"];
const mono = (ports: readonly string[]) => ports.map((port) => ({ port, stereo: false }));

  streams: (mode) =>
    mode === 1 ? mono(VOICES)
    : mode === 2 ? mono([...VOICES, "voice.ref"])
    : mode === 3 ? mono(CHANNELS)
    : [{ port: "mix", stereo: true }],
  exportModes: { field: "layout", values: LAYOUT_VALUES },
  capabilities: { channelTap: true },
  // Each split's tapMode is the mode its configPatch names, as the NES's are: the mode a node is built in, and the
  // mode the engine arms for a lone system under that split.
  splits: {
    pins: { names: ["a", "b"], configPatch: { layout: "split" }, tapMode: 1 },
    channels: { names: ["a", "b", "c", "d", "e"], configPatch: { layout: "voices" }, tapMode: 3 },
  },
```

`ts/app.ts`' role schema takes the four labels with a string guard (`typeof o.layout === "string" &&
(LAYOUT_VALUES as readonly string[]).includes(o.layout) ? o.layout : "mix"`: `includes` on an `unknown` does not
type-check). Delete the comment that says the fixture has no tap. The Render submenu now also offers "Channels" for the
fixture; no test reads it.

- [ ] **Step 1: Write the failing cases** in `test/ConsoleFixture.test.cpp`:
  - "the tap starts at the construct-time mode and switches live, keeping the note": build in `split`, hold a note,
    render; `channelTap()->exportMode() == 1`; `setExportMode(3)` under an `AllocationCounter` (the file's 3b case
    "the published snapshot follows the core, without allocating per block" shows the pattern) counts no allocation;
    `channelLayout().size() == 5`; the next block (10 lanes) has signal on lanes 0, 2, 4, 6, 8 and none on the odd
    lanes; RAM byte 2 reads 3; `setExportMode(0)` gives the mix on lanes 0 and 1 again, and the phase carried on (the
    block after the switch back equals the same block of a twin built in `mix` that never switched and was driven the
    same, compared bit for bit on lanes 0 and 1).
  - "a mode wider than the host's lanes falls back to the mix": mode 2 at 4 lanes writes lanes 0 and 1 equal and
    lanes 2 and 3 silent.
  - "mode 2 carries the two voices and their mix": lane 4 equals `(lane 0 + lane 2) / 2` sample for sample.
  - "a re-rate renders what a build at that rate renders": build at 48000 then `onSampleRateChanged(44100)`, and build
    at 44100; one note, 4 blocks each, bit for bit.
  - "the core records the lanes the node gives it": `setBlockLanes(6)`, `blockLanes() == 6`.
- [ ] **Step 2: Run** `build/bin/retroplug-consolefix-test "[consolefix]"`: the new cases fail (no tap).
- [ ] **Step 3: Implement** the core, the node and the TS halves above.
- [ ] **Step 4: Run** the fixture binary (all pass) and the 3b cases that ride it (the commands at the head of this
  milestone). Today Pins on a mix-built fixture wires the mix (`buildGraph.ts:603-612`: no tap, the streams of mode 0);
  now a lone fixture under Pins is armed to mode 1. `audio-routing-pins` asserts menu labels only, so it holds
  unchanged; if any case's assertion moves, stop and report which.
- [ ] **Step 5: `pnpm typecheck`** (the fixture's TS halves are on `ts-fixture/tsconfig.json`'s list).
- [ ] **Step 6: Commit**, staging by name:
  `git commit -m "test: consolefix grows a channel tap, three armable modes like the NES's"`.

### Task 2: `consolefix`'s ingress: one queue, counters, an audible button, the applied gain

**Files:**
- Modify: `ConsoleFixture.hpp`, `ConsoleFixture.cpp`, `README.md`, `test/ConsoleFixture.test.cpp`

Read first: `SystemBase.hpp:130-185` (the ingress contract), `packages/system/native/src/system/InputCapacity.hpp`,
`packages/mesen/native/src/system/mesen/roles/NesN8FifoRole.{hpp,cpp}` (`queue`, `pushBytes`, `onMidi`: the model for
one queue of runs over a byte arena, a flushing push, and dropped-and-counted overflow),
`packages/node-sdk/native/src/util/FixedQueue.hpp` (`rp::FixedQueue`, and `rp::SortScratch` at `:201`: a stable sort
that allocates nothing), and `MesenNesSystem::pressButton` (`:414`). The order this relies on: `SystemNode::prepare`
runs `applyInputs` (which calls `onMidi`, `pushCoreBytes`, `pressButton`) before `prepareForBlock`, and `finish` runs
`finishBlock` later in the same block (`SystemNode.hpp:343-362, 386-403`); the engine drains `stageNodeMidi` before the
block (`Engine.cpp:920-926`); a press from `Engine::applyCommand` lands between blocks and the next block consumes it.

**Exactly:**
- **One queue for `onMidi` and `pushCoreBytes`** (F2, F3): runs `{frame, start, count}` in a `rp::FixedQueue` of
  `kMidiInput.messages + kBytesInput.messages` and their bytes in an arena reserved to `kMidiInput.bytes +
  kBytesInput.bytes`, both sized in the constructor (F4: a block's staging allocates nothing). `onMidi` queues each
  event whole (its `dataExt` when it is longer than `kDataSize`); `pushCoreBytes(frame, data, size, flush)` empties the
  queue first when `flush` is set, then queues the run. A run that does not fit is dropped whole and counted.
- **Consumed when the block runs**: `finishBlock` sorts the runs by frame, stably (`rp::SortScratch`, sized with the
  queue), hands each to `handleMessage` in that order, clears the queue, then renders. A run of several messages is
  parsed message by message now (status byte, then 2 data bytes for `0x8n`/`0x9n`/`0xAn`/`0xBn`/`0xEn`, 1 for
  `0xCn`/`0xDn`, a SysEx to its `0xF7`), so two note-ons in one run sound the second (today only the first is parsed).
  RAM byte 5 keeps the run's whole length and byte 6 counts runs, as today.
- **Counters**: `inputAccepted()` is the bytes the queue took plus the presses it took; `inputDropped()` the bytes and
  presses it refused.
- **An audible button** (F5): `pressButton(button, down)` queues `{button, down}` in a `rp::FixedQueue` of
  `rp::kPressInput`; at the block, before the MIDI runs, button 0 down re-opens the gate on the last note (a retrigger:
  phase 0) and button 0 up closes it; any other button is counted and does nothing. RAM byte 7 (`kRamButtons`) is the
  held-button mask (bit n for button n < 8).
- **The applied gain read back** (F7): `float gainDb() const` returns the dB `setGainDb` last applied; RAM byte 8
  (`kRamGainDb`) is it rounded and clamped to int8.
- The savestate is unchanged (the queues are input in flight, not state, as the NES's are).

- [ ] **Step 1: Write the failing cases**:
  - "MIDI and raw bytes share one queue, applied in frame order at the block": `pushCoreBytes(64, noteOn(60))` then
    `onMidi` of a note-on 72 at frame 10: after the block RAM byte 0 is 60 (frame 64 is later, so it wins).
  - "a flushing push discards what was queued ahead of it, MIDI included": `onMidi(noteOn 60)`, then
    `pushCoreBytes(0, noteOn 72, flush)`: RAM byte 6 counts one run and byte 0 is 72.
  - "a run longer than a MidiEvent is parsed message by message": the 10-byte run `90 3C 7F 90 48 7F F0 7D 01 F7`
    (two note-ons and a SysEx) through `pushCoreBytes` leaves note 0x48 sounding, RAM byte 5 at 10 and byte 6 counting
    one run.
  - "a block's staging allocates nothing and a push past the bound is dropped and counted": warm one block, then under
    an `AllocationCounter` push `kBytesInput.messages + kMidiInput.messages + 1` one-byte runs and render: zero
    allocations, `inputDropped() == 1`, `inputAccepted()` the rest.
  - "button 0 retriggers the gate and its release closes it": note-on, note-off (silent block), press 0 (sounding
    block), release 0 (silent block); RAM byte 7 follows; button 5 changes nothing but `inputAccepted()`.
  - "the applied gain reads back": `setGainDb(-6.0f)`: `gainDb() == -6.0f`, RAM byte 8 reads `static_cast<std::uint8_t>(
    static_cast<std::int8_t>(-6))`.
- [ ] **Step 2: Run**: the new cases fail.
- [ ] **Step 3: Implement.** Add `kRamButtons = 7` and `kRamGainDb = 8` to `RamByte`, and the README's RAM table.
  Input now lands when the block runs, so three of the file's 3b cases that read RAM or the battery straight after
  `onMidi`/`pushCoreBytes` gain one rendered block between each input and its read, their claims and values unchanged:
  "the battery counts note-ons and keeps the last note" (`:186`), "the work RAM mirrors the core's state" (`:211`) and
  "a message's length and count reach the RAM" (`:232`). No other case of the file changes. The TS and CLI cases that
  ride the fixture already render between input and read (`stage-node-midi.test.ts:49-60`).
- [ ] **Step 4: Run** the fixture binary and the 3b cases that ride it (`stage-node-midi` reads bytes 5 and 6: its
  values must not move).
- [ ] **Step 5: Commit**:
  `git commit -m "test: consolefix takes MIDI and raw bytes through one counted queue, and its button sounds"`.

### Task 3: `consolefix`'s state ceiling, its debug target and its kept ROM name

**Files:**
- Modify: `ConsoleFixture.hpp`, `ConsoleFixture.cpp`, `CMakeLists.txt`, `README.md`, `test/ConsoleFixture.test.cpp`
- Create: `ConsoleFixtureDebug.cpp` (the debug target), `roms/tone.labels`

Read first: `SystemBase.hpp:330-430` (the snapshot ceiling: `stateSnapshotSize()` is a CEILING, captured into a buffer
sized to it), `SystemBase.cpp:68-93` (`captureStateSnapshot(dst)` fills SystemBase's own scratch and the live length
is `dst.size()`), `packages/system/native/src/system/DebugTarget.hpp` (every `IDebugTarget` member and the
payload structs), `CpuState.hpp`, `packages/native/src/host/rpc/DebugRpcService.cpp` (how each service reaches the
target, and which thread), and `packages/native/test/packs/heap/PackHeap.test.cpp` (what the heap case will call).

**The state ceiling (F10):** `stateSnapshotSize()` returns `kStateCeiling = 512 * 1024` bytes, above a Game Boy's and
above the live state, which stays the 64-byte `RPFXST01` record (so no 3b reader of the state moves).
`captureStateSnapshot` is unchanged: its `dst.resize(kStateSize)` already allocates once only. The premise "above a Game
Boy's" is held where it matters, by EngineGraph 1602's opening `REQUIRE` (Task 6), not in the fixture's own binary.

**The kept ROM name:** the build copies `request.romName` into `std::string romName_` (the pack's own heap block when
the name is past the short-string buffer), readable as `const std::string& romName() const`. It feeds nothing else.

**The debug target (F11):** `rp::IDebugTarget* debugTarget() override { return &debug_; }`, where `debug_` is a
`ToneDebug` (declared in the header, defined in `ConsoleFixtureDebug.cpp`) over the core. A pretend CPU, small and
deterministic, whose every payload is heap-sized so the heap test's crossing has blocks to count:
- **The CPU state is `ToneSystem`'s**, not the debug target's: `cpuRegistersInto`, `getProgramCounter`, `readCpuByte`,
  `stepInstruction` and `drainCoreBytesInto` are `SystemBase` virtuals (`SystemBase.hpp:155, 247-281`); the rest below
  are `IDebugTarget`'s (`DebugTarget.hpp:308-392`).
- **The program** is the 16 ROM bytes; the program counter `pc_` steps by one each rendered block, modulo 16, and by
  one per `stepInstruction()`. `getProgramCounter()` answers it; `cpuRegistersInto` gives `{"pc", pc_, 8}`, `{"note",
  note_, 8}`, `{"gate", gate_, 1}`, `{"accumulator of the fixture console", phase_ >> 24, 8}` (a name past the
  short-string buffer); `readCpuByte(addr)` reads the ROM byte at `addr % 16`.
- **`loadLabels(path)`** reads `roms/tone.labels` (lines `<hex address> <name>`; commit four labels with names longer
  than 15 characters, e.g. `0 fixture_console_reset_vector`), returns false for a file it cannot read;
  `symbolAddress(name)` looks one up.
- **`disassembleInto(addr, count, out)`**: one line per address, `text` = `"fixture op 0x<byte> at <label or address>"`,
  `bytes` = the byte as two hex digits plus padding past 15 characters.
- **Profiling**: `beginProfile()` zeroes a per-label counter; each rendered block adds to the label at `pc_`;
  `readProfileInto` gives one `ProfiledFunction` a label.
- **Tracing**: while on, each block appends a `TraceLine{pc_, "fixture trace line at <label>"}` to a ring of 64 lines
  (reserved at construction: the block thread allocates nothing); `readTraceInto(count, out)` gives the newest `count`.
- **Breakpoints**: `setBreakpoints` copies the specs (control thread); `runUntilBreak(maxCycles)` steps `pc_` until an
  `execute` spec's range holds it (one cycle a step), recording a `BreakHit`; `step`, `stepOver`, `stepOut` step once;
  each returns `BreakInfo{broke, pc_, id}`; `drainBreakHitsInto` hands the hits over.
- **The rest**: `callStackInto` gives one `CallFrame` (the label at `pc_`); `getApuState()` returns a default
  `ApuState`; `expansionAudioStateInto` gives one `{"consolefix two-voice tone generator", channels}` with two channels
  (A and B: enabled = gate, frequency = the note's); `ppuStateInto` one `PpuState` whose `paletteRam` holds 32 bytes;
  `drainEventsInto` one `DebugEvent` per block since the last drain (a fixed array of 16, the oldest dropped);
  `drainCoreBytesInto` echoes every message run the core consumed since the last drain: the block thread appends to an
  arena reserved at construction, up to its bound, and the control-thread drain takes it under a mutex (the NES's is
  mutex-guarded, `SystemBase.hpp:150-155`), so a drain while audio runs is clean under TSan.

Every member is reached from the control thread while the engine is quiescent, as the NES's are (DebugRpcService says
which); the block-thread halves (the trace ring, the events, the echo) are fixed-size, so a block allocates nothing.

- [ ] **Step 1: Write the failing cases**:
  - "the state ceiling is 512 KiB over a 64-byte live state, and publishing it allocates nothing": `stateSnapshotCapacity()
    == kStateCeiling`, the published state reads 64 bytes; the 3b snapshot case's allocation check still holds.
  - "the debug target answers every service": labels load from `RP_CONSOLEFIX_ROMS_DIR "/tone.labels"`,
    `symbolAddress("fixture_console_reset_vector") == 0`; registers name `pc`; disassembly of 4 lines; a profile after
    4 blocks names a label; a trace after 2 blocks has 2 lines; an execute breakpoint at 3 stops `runUntilBreak` with
    `pc == 3` and one hit drained; `step` moves the pc by one; one expansion chip with two channels; one PPU state with
    32 palette bytes; the core bytes drained equal the runs consumed; a second drain is empty; one `DebugEvent` per block.
  - "a long ROM name is kept by the core": a build with a 64-character `romName` keeps it.
- [ ] **Step 2: Run**: the new cases fail.
- [ ] **Step 3: Implement**, `ConsoleFixtureDebug.cpp` added to `retroplug_package_library`'s sources in
  `CMakeLists.txt` (and to the warnings list if the library's sources are listed there).
- [ ] **Step 4: Run** the fixture binary, the 3b cases that ride it, and `pnpm test:plugin packs` (the static
  `[packs-boundary]` scan reads every header a pack implements against; `ConsoleFixture.hpp` must pass it if it is on
  its list).
- [ ] **Step 5: Commit**:
  `git commit -m "test: consolefix gets a state ceiling above a Game Boy's, a whole debug target, and keeps its ROM name"`.

### Task 4: The test plumbing reaches `consolefix`

**Files:**
- Modify: `packages/native/test/engine-graph/GraphDocs.hpp`, `NodeRig.hpp`, `packages/native/cmake/tests.cmake`

**Exactly:**
- `GraphDocs.hpp`: `inline const char* const kFixtureType = "rp.consolefix.tone";`; `romFor(kFixtureType)` reads
  `RP_CONSOLEFIX_ROM_PATH`; `fixtureSplitDocument(const DocSystem&, const std::string& split)` beside
  `nesSplitDocument`, with `split` one of `"split"` (`voice.a`, `voice.b` on outs 0 and 1), `"splitRefPairs"` (`voice.a`,
  `voice.b`, `voice.ref`, each on a pair of an 8-channel host: outs 0-1, 2-3, 4-5) and `"voices"` (`channels.a` ..
  `channels.e` on outs 0 to 4); and `addFixture(Engine&)`, one line calling `e.addNodePackage(rp_consolefix_package())`
  (declare `extern "C" const rp_package* rp_consolefix_package(void);` there, as `PackEngines.test.cpp:111` declares
  `rp_packfixture_package`; an inline function no case calls emits nothing, so a binary that never calls it need not
  link the fixture).
- `NodeRig.hpp` registers `rp_consolefix_package()` beside the packages it registers today (Mesen stays until Task 14).
- `tests.cmake`: `retroplug-audio-test`, `retroplug-engine-graph-test` and `retroplug-packs-test` link
  `retroplug-consolefix-nodes` (`retroplug-packs-heap-test` does not: it reaches the console only through its pack),
  and all four define
  `RP_CONSOLEFIX_ROM_PATH="${CMAKE_SOURCE_DIR}/packages/native/test/packs/console-fixture/roms/tone.rpfix"` and
  `RP_CONSOLEFIX_ROMS_DIR=".../roms"` (every branch of `romFor` compiles in every translation unit that includes
  `GraphDocs.hpp`, so each binary that includes it needs the define). Linking by target name resolves whatever the
  order of the fixture's `add_subdirectory` (`tests.cmake:234`) and these binaries' definitions.

- [ ] **Step 1:** Add the pieces; build the four binaries (`cmake --build build --target retroplug-audio-test
  retroplug-engine-graph-test retroplug-packs-test retroplug-packs-heap-test -j$(nproc)`).
- [ ] **Step 2:** `pnpm test:plugin`: everything passes as before (nothing uses the fixture yet; the rig registering one
  more package must change no case). If `Packages.test.cpp`'s golden (`golden/product-registrations.json`) records the
  rig's registrations, it does not: the rig is not a product.
- [ ] **Step 3: Commit**: `git commit -m "test: the engine binaries can build consolefix"`.

### Task 5: The split routing cases ride `consolefix`, and `retroplug-audio-test` stops loading Mesen

**Files:**
- Delete: `packages/native/test/audio/NesSplitRouting.test.cpp`
- Create: `packages/native/test/audio/FixtureSplitRouting.test.cpp`
- Modify: `packages/native/cmake/tests.cmake` (the source list; `PACKAGES ${RP_PRODUCT_PACKAGES_desktop}`, the dev list
  without `mesen`, which shares the desktop product's bundle; keep the Mesen ROM defines: `GraphDocs::romFor` compiles
  every branch until Task 14 guards them), `golden/product-registrations.json` (the binary has a row: re-record it by
  `Packages.test.cpp`'s own procedure; the diff is `retroplug-audio-test`'s row losing `rp.mesen.*` and nothing else)

The subject is the engine's (`Engine::syncTap`: the trailer riding the plan's swap, restore then arm without a rebuild)
and the split documents' mono packing. Mesen's half (its pins re-sum to the mix) is already `NesStems.test.cpp` in the
Mesen repo. Translate each case by the rules table; the mapping:

| NES case | Fixture case | What changes |
|---|---|---|
| PinSplit arms a real NES tap live, 3 mono pins on outs 0..2 | "Split arms a fixture tap live and fans 2 mono voices across outs 0..1" | `exportMode() == 1`, `channelLayout().size() == 2`, lanes 2..7 silent, pair 0 carries two different voices (`pairDiff[0] > kSignal`: A and B differ) |
| StereoPinSplit, each pin its own pair | "a pair per stream, mirrored L=R" | arm mode 2 with `"splitRefPairs"`: 3 streams on pairs 0..2, `pairDiff == 0` on each, lanes 6 and 7 silent |
| StereoPinSplit needs 6 lanes; a 4-lane host falls back | same claim | mode 2 at 4 lanes: the mix on pair 0, pair 1 silent |
| ChannelSplit, 5 mono channels on outs 0..4 | "Voices fans 5 mono voices across outs 0..4" | mode 3, `"voices"`, signal on 0..4 (all five voices sound), 5..7 silent |
| Leaving a split restores the tap and the mix | same | 1 -> 3 -> 0, `channelLayout().size()` back to 1 |
| A second system disarms the tap | same | the second system is a second fixture |
| A re-arm restores and arms again, unchanged document | same | `setExportMode(2)` behind the engine, the re-arm puts 1 back |
| A replacing NES is armed afresh | "a replacing fixture is armed afresh" | the replaced core built in `splitRef` (mode 2, its construct-time `layout`); the new one is not restored to 2 |
| A routing edit's plan and its arm take one ring slot | same | |

The helpers (`NesRig`, `driveAndMeasure`, `Lanes`) become fixture ones; the note driven is any note-on (the fixture
sounds every one).

- [ ] **Step 1:** Write `FixtureSplitRouting.test.cpp` (the nine cases); delete `NesSplitRouting.test.cpp`; swap the
  binary's package list.
- [ ] **Step 2:** `cmake --build build --target retroplug-audio-test -j$(nproc) && build/bin/retroplug-audio-test`:
  all pass. Then break the engine on purpose (comment out the restore in `Engine.cpp`'s tap trailer, `:955-956`), and
  confirm "Leaving a split restores" and "A re-arm restores" fail; restore the line.
- [ ] **Step 3:** `nm -C build/bin/retroplug-audio-test | grep -c MesenNesSystem` prints 0.
- [ ] **Step 4: Commit**: `git commit -m "test: the engine's tap cases ride consolefix, and audio-test loads no Mesen"`.

### Task 6: The engine-graph shell cases ride `consolefix` or mGB

**Files:** in `packages/native/test/engine-graph/`: `EngineGraph.test.cpp`, `HostIo.test.cpp`, `StageNode.test.cpp`,
`ScriptPacks.test.cpp`, `N8Node.test.cpp`, `N8Adapters.test.cpp`, `Capabilities.test.cpp`, `SystemNode.test.cpp`.

Each case below is rewritten in place (inventory-cpp.md section 3 has the claim of each); the Mesen-subject cases
beside them are left alone until Task 14. Three commits, one per group, each after `pnpm test:plugin` passes.

**A mixed case keeps its Mesen half, unchanged, until Task 14.** Where a case holds both RetroPlug's code and Mesen's
(EngineGraph 242, Capabilities 175, N8Node 331, SystemNode 1109, 2957, 3985, 4020, 4090 and the others the tables mark
"moves"), the rewrite adds the RetroPlug half as its own section or case and leaves the Mesen half where it is, as a
section named "..., the NES half" (or SMS, GBA) if the split needs a name. Nothing Mesen-subject is deleted before Gate
B: the Mesen repo must have it first (Task 14 deletes, after Tasks 11 to 13).

**Group A: the engine** (`EngineGraph`, `HostIo`, `StageNode`, `ScriptPacks`):

| Case (line today) | Vehicle | Notes |
|---|---|---|
| EngineGraph 146 a refused document leaves the running plan | the fixture ROM file as the opaque bytes | today a NES file under a GB node: any non-GB file does |
| EngineGraph 170 the tap re-arm rides the swap | fixture, modes 1 and 3, restore to the built mode | |
| EngineGraph 242 a core re-rated to 44.1 kHz renders what one built there renders | a new case on GB + fixture, per-system lanes, a note on the fixture | the GB + NES case stays until Task 14; its NES half moves (Task 11) |
| EngineGraph 301 bad tap requests are refused | GB | `setGraph` refuses mode and slot before any build |
| EngineGraph 523 settings carry knobs; a refused document keeps them | fixture `transpose`, read back from RAM byte 3 | |
| EngineGraph 650 `setParam` gain and the extra param, clamped | fixture `gain` (read back with `gainDb()`) and `level` (RAM byte 4), refused on a GB | |
| EngineGraph 690 `setParam` over the RPC, integer for a whole-percent param | fixture `level` | |
| EngineGraph 740 putResource over the RPC | `tone-battery.rpfix`'s bytes as the opaque file | today `RP_SMS_SAV_PATH` |
| EngineGraph 1293's section "an id a live core still holds" | fixture under the GB's id | the fixture's 16-byte RAM differs from a GB's, as the NES's did |
| EngineGraph 1376 a construct-time field builds a new core; a live id refuses it | fixture `layout` | |
| EngineGraph 1408 a refused plan destroys its earlier core | the fixture ROM file as opaque bytes | |
| EngineGraph 1602 a larger core joins beside a publishing GB | fixture (its 512 KiB ceiling, Task 3) | the case's opening `REQUIRE` (the joiner's capacity above the GB's) holds the premise |
| HostIo 269 midi-in hands a system its staged MIDI in frame order, ties in staging order | fixture: the last note applied wins (Task 2's sorted queue), read from RAM byte 0 per block | keep every assertion; where one read the NES's APU, read the fixture's RAM |
| HostIo 789, 826, 1077 | mGB as the bystander | |
| StageNode "a staged message reaches the node the plan places under its id" | fixture | the 10-byte SysEx reaches the core through `pushCoreBytes`; `inputAccepted()` replaces `acceptedBytes()` |
| StageNode cases 2 and 3 | mGB | |
| ScriptPacks 1551 a reload's replan carries the running plan's tap | fixture | mode 2 behind the engine, a re-arm restores 0 |

**Group B: the cart's neighbours and the capabilities** (`N8Node`, `N8Adapters`, `Capabilities`):
- N8Node 225, 267, 304, 350, 382, 445, 537, 561, 590, 625, 668, 739, 826 and N8Adapters 149: the system beside the cart
  is `rp.sameboy.gb` (a GB node has `midi` and `bytes` inputs). The first case reads `rig.traced`, which
  `SystemNode::applyInputs` writes before the core, so it holds on mGB unchanged.
- N8Node 331 splits: RetroPlug keeps "the cart's expansion-volume range is n8-wire's" (`rp.n8.nes`'s own descriptor
  against `n8-wire`'s constants); the half that reads `rp.mesen.nes`'s descriptor moves (Task 11).
- Capabilities 175: its shell half (the engine's `readSram` against the core's battery through the RPC) runs on
  `tone-battery.rpfix`; its NES and SMS sections move (Task 11). Capabilities 302 runs on mGB (offset 0x300 is inside
  mGB's work RAM).

**Group C: `SystemNode`'s shell halves**:

| Case (line today) | Vehicle | Notes |
|---|---|---|
| 385's shell half | new case "a lone fixture console renders its mix, and its voices when tapped, as its core does": the node vs a `Direct` fixture core, bit for bit, in mode 0 and mode 1 | the NES case moves (Task 13) |
| 534's midi, midi longer than a MidiEvent, bytes + flush, fan-out order (NES) and buttons (SMS) | fixture | Task 2's queue, flush and button |
| 647 skips empty midi and bytes and a short buttons payload | fixture | keeps `rig.traced.size() == 1` |
| 841 bytes input recorded in the sync trace | mGB | |
| 1109 every system node prepares statelessly | add `rp.consolefix.tone` to the loop | the `rp.mesen.*` flag check moves (Task 11) |
| 1916's int-param rounding | fixture `level`: `setParam(150.4)` gives RAM byte 4 = 150 | |
| 2063 a wire's value reaches params clamped | fixture `gain` (`gainDb()`) and `level`, each driven by an `rp.test.level` wire | `expansionVolume`'s half moves (Task 13) |
| 2089 param edits under an audio thread (TSan) | fixture, two params | |
| 2957 the node tells the core which lanes it drains | fixture: `blockLanes()` after `prepare` equals the plan's lanes (F16) | the NES's ring sections move (Task 11) |
| 3175's "through the engine" and "its state publish" sections | fixture: an engine block with a `stageNodeMidi` into the byte door allocates nothing; a ceiling-sized state publish allocates nothing | |
| 4020 a tap armed live through the engine sizes nothing | fixture | the Mesen half moves (Task 11) |
| 4090 node re-activation grows the core's ring | mGB (`reactivate(16384)`, `stereoAccum_`) | the Mesen ring growth moves (Task 11) |
| 3985 "the tap is a capability only a NES offers" | renamed "the tap is a capability a console declares": the GB section (none) stays, a fixture section (one, modes 0 to 3) is added | its NES, SMS and GBA sections stay until Task 14; they move (Task 11) |

- [ ] **Step 1:** Group A: rewrite, build `retroplug-engine-graph-test`, run it (`build/bin/retroplug-engine-graph-test
  "[engine-graph]"`), then `pnpm test:plugin`. Commit:
  `git commit -m "test: the engine's cases that rode a NES ride consolefix or mGB"`.
- [ ] **Step 2:** Group B, the same; commit:
  `git commit -m "test: the cart's neighbour and the capability shell cases ride mGB and consolefix"`.
- [ ] **Step 3:** Group C, the same; and the sanitizer runs of the engine-graph binary's threaded cases. `tools/run-
  sanitizer.sh` configures `build-tsan` and `build-asan` but never runs this binary (`:52-140`), so after
  `tools/run-sanitizer.sh thread` (and `address`) has configured them:
  `cmake --build build-tsan --target retroplug-engine-graph-test -j$(nproc) && TSAN_OPTIONS="suppressions=$PWD/tools/tsan.supp"
  build-tsan/bin/retroplug-engine-graph-test "[sanitizer]"` (check the suppressions path the script itself uses), and
  the same under `build-asan`. Both exit 0. Commit:
  `git commit -m "test: SystemNode's template cases ride consolefix or mGB"`.
- [ ] **Step 4:** For each group, a negative check on one case, breaking the RetroPlug code it holds (never the
  fixture): for HostIo 269, reverse `rp.host.midi-in`'s frame sort; for 534's flush, drop the `RP_MESSAGE_FLUSH` flag
  where `SystemNode::applyInputs` passes it to `pushCoreBytes`; for Capabilities 175's shell half, have the engine's
  `readSram` return an empty battery. Each fails; restore. Record the three in
  `.superpowers/part3b4/task6-negatives.txt`.

### Task 7: The pack loader's cases and the heap test ride `consolefix`

**Files:**
- Create: `packages/native/test/packs/ConsoleFixturePack.test.cpp`,
  `packages/native/test/packs/console-fixture/heap/consolefix-heap.pack.json`,
  `packages/native/test/packs/console-fixture/LICENSE` (MIT, as `pack.json` says)
- Modify: `packages/native/test/packs/MesenPack.test.cpp` (keeps only its licence case until Task 14),
  `PackInstall.test.cpp` (the case at :536), `heap/PackHeap.test.cpp`, `console-fixture/CMakeLists.txt`,
  `packages/native/cmake/tests.cmake`

**Exactly:**
- `ConsoleFixturePack.test.cpp`, three cases translated from `MesenPack.test.cpp`:
  - "the pack's folder names its native and TS halves, each present, and loads": consolefix's halves are native, app,
    consoles and protocol (no ui); `js/protocol.js` is among the module's outputs.
  - "the package loads as a pack, described as its static build describes it; one export, no RetroPlug import": the
    static twin `retroplug-consolefix-nodes` against the pack, each type's descriptor compared,
    `librarySymbol(..., "rp_consolefix_package") == nullptr` in the test binary, `readDynamicSymbols` on the module
    (Linux) exporting one symbol.
  - "a console booted through the pack renders the static build's PCM and work RAM bit for bit": two Engines,
    `addNodePackage(rp_consolefix_package())` against `PackTable::load(build/packs/consolefix/1.0.0)`; notes through
    `rp.host.midi-in` to `sys-1.midi`; `readRam` equal; the vtable's file via `dladdr` is the module's.
  - and "the pack carries its licence": `consolefix`'s `LICENSE` passed to `retroplug_pack_module` (F13; add the
    argument in `console-fixture/CMakeLists.txt`) and found staged beside the manifest.
- `PackInstall.test.cpp:536`: the `.rppack` that installs and loads is `consolefix-1.0.0.rppack`
  (`builtArchive("consolefix", "1.0.0")`), and `providesPlatforms` holds `"fixture"`; the BlipToaster archive half stays.
- **`consolefix-heap`** (F12), defined in `tests.cmake` beside today's `mesen-heap` block (`:296-335`), not in the
  fixture's subdirectory: `_rp_heap_own_runtime`, which feeds the heap binary's `RP_HEAP_OWN_RUNTIME`, is computed in
  that scope. Guarded as the Mesen one is (`RP_PACK_PLATFORM` and not Apple):
  `retroplug_pack_module(retroplug-consolefix-heap-pack MANIFEST heap/consolefix-heap.pack.json LIBS
  retroplug-consolefix-nodes SOURCES ${CMAKE_SOURCE_DIR}/packages/native/test/packs/heap/PackHeap.cpp EXPORTS
  rp_heap_violations rp_heap_blocks rp_heap_allocate rp_heap_free ENTRIES rp_consolefix_package)`, the same gcc
  `-static-libstdc++ -static-libgcc`, no module on macOS, `RP_HEAP_OWN_RUNTIME` as today. Manifest: id
  `consolefix-heap`, version `0.1.0`, license MIT, provides the fixture's platform, node types and roles, native half
  `rp-consolefix-heap`; `provides.nodeTypes` is `rp.consolefix.tone` alone (the heap twin carries no protocol half).
  Any `RP_BOUNDARY_DECLARED` the Mesen one needed has its fixture equivalent only if the configure asks for it.
- **The packs the binaries load are built before them**, under `if(TARGET ...)` as the Mesen ones are:
  `add_dependencies(retroplug-packs-test retroplug-consolefix-pack retroplug-consolefix-pack-archive)` and
  `add_dependencies(retroplug-packs-heap-test retroplug-consolefix-heap-pack)` (`test:plugin` builds by binary name, so
  a clean CI build would otherwise miss them).
- `PackHeap.test.cpp`'s third case becomes "no heap block crosses the boundary: a fixture pack with a heap of its own is
  built, run, read, debugged and destroyed", over `consolefix-heap`:
  - three systems: `tone-battery.rpfix` with a 32-byte `sram` seed and the long ROM name, `tone.rpfix` with the long
    ROM name, and one built in `voices` (so `channelLayout()` hands five named streams across the sink);
  - 40 blocks; `readState`, `readSram` (system 1 has a battery: `CHECK`), `readRam`; each core's `channelLayout()`; the
    ROM title job on system 3;
  - every debug service through `DebugRpcService` on system 1, in the order the Mesen case calls them, with
    `loadLabels(1, RP_CONSOLEFIX_ROMS_DIR "/tone.labels")` and `symbolAddress(1, "fixture_console_reset_vector")`;
  - a seeded rebuild from system 1's state; the pack refusing (`refused.rpfix` under the fixture node); the host
    refusing a live id; every core destroyed; both counts zero. The second case ("the counts are live") loads
    `consolefix-heap` too.
  - `mesen-heap` stays built until Task 14 deletes it; nothing loads it after this task.

- [ ] **Step 1:** Write the cases and the module; build `retroplug-packs-test retroplug-packs-heap-test` alone (their
  dependencies must bring the packs), and add the new targets to `packages/native/cmake/warnings.cmake`'s
  `_rp_werror_targets` as the Mesen heap module is listed.
- [ ] **Step 2:** `build/bin/retroplug-packs-test` and `build/bin/retroplug-packs-heap-test`: all pass, and the heap
  case's `pack.blocks()` moved (the fixture really allocates through the pack's own operator new: the debug payloads,
  the ROM name, the queues). The second case, now over `consolefix-heap`, is the negative control: it must still count
  one crossing each way.
- [ ] **Step 3: Commit**:
  `git commit -m "test: the pack loader's and the heap test's cases ride consolefix, consolefix-heap its heap twin"`.

### Task 8: `BuildGraphGoldens`' ordinary rows ride `consolefix`, and its Mesen rows are marked

Read first: `.superpowers/part3b4/survey-buildgraph-goldens.md` (the row counts and every line cited here).

**What moves.** `build-graph.json` has no recorder: it is maintained by hand, each change made by mapping the cases'
models through `buildGraph` (`packages/retroplug/test/graph/build-graph-goldens.test.ts:5-19` says how and that the
commit says why). Its 84 rows of the `gba` and `sms` sets (one system each, 7 shapes x 6 routings) are the only Mesen
rows with neither a cart nor a part 6 role: they become two `consolefix` sets, `fixture` (built in `mix`) and
`fixture-built-split` (built in `split`), so that the fixture's split routings give the file tap-arm rows that carry no
cart (none exist today: every tap row is a cart row). The 420 NES rows (each has a cart) and every Mesen row of
`build-graph-roles.json` (20, all with a cart, 14 with a part 6 role) stay on Mesen until part 6. The case count stays
840.

**Files:**
- Modify: `packages/retroplug/test/graph/golden/build-graph.json`, `packages/retroplug/test/graph/build-graph-goldens.test.ts`
  (it registers the fixture's descriptor: import `TONE` from `packages/native/test/packs/console-fixture/ts/consoles.ts`
  by relative path and commit it with `commitContributions`, as `test/contributions/consoles-live.test.ts:46-50` commits
  its fixture; if the plain tier's build (`scripts/run-tests.mjs`) cannot reach that file, stop and report rather than
  copy the descriptor), `packages/native/test/engine-graph/BuildGraphGoldens.test.cpp`
- The rewrite is a throwaway plain-tier test, `packages/retroplug/test/graph/rewrite-fixture-rows.test.ts`, gated on an
  env var so it only writes when asked, run once and deleted before the commit (keep a copy in
  `.superpowers/part3b4/`): a Node `.mjs` cannot import `buildGraph.ts` (extensionless imports, generated registries),
  and the stale `.test-build/graph/rewrite-*.js` scripts were built this way. For each `gba` and `sms` case it:
  - replaces the model's system by the fixture's (`type: "rp.consolefix.tone"`, `platform: "fixture"`, `romName:
    "tone"`, resources as the case's), with `coreConfig: { layout: "mix" }` and `exportMode: 0` for the `gba` set, and
    `coreConfig: { layout: "split" }` and `exportMode: 1` for the `sms` set (a model carries `exportMode` beside
    `coreConfig`; `buildGraph` reads it, `buildGraph.ts:408-410`, and so does the C++ tap check, `:312`);
  - renames the cases `fixture/...` and `fixture-built-split/...`;
  - re-maps the model through `buildGraph` and stores the document, then drops every document no case references and
    renumbers the cases' document indices (the C++ case checks `documents.size() == goldens.documents.size()`, `:440`).

**The C++ case:**
- `systemSettingsFields` reads `rp_consolefix_package()` beside SameBoy's (and Mesen's under `RP_TEST_MESEN_ROWS`); a
  system node (an id `sys-*`) whose type none of them declares fails the case instead of being skipped silently (today
  `:191` skips it; restrict the new check to `sys-*` nodes, or every core and host node would fail it).
- The Mesen includes (`:55`, `:58`) and every use of `rp_mesen_package` and `MesenNesSystem` sit under
  `#if RP_TEST_MESEN_ROWS`.
- The tap check (`:304-317`) asks any armed system for `channelTap()` and names it by type, not "NES".
- The cases split by row: a row is a **part 6 row** when its document names an `rp.mesen.*` or `rp.n8.nes` node. Two
  `TEST_CASE`s per golden file, "...: the rows on RetroPlug's consoles" (registering mGB's package and the fixture) and
  "...: the part 6 rows, on Mesen" (the cart checks, `carts > 0`, `cartBytes > 0`, `MesenNesSystem::acceptedBytes`),
  the second compiled only when `RP_TEST_MESEN_ROWS=1`. Until Task 14 the engine-graph binary defines it as 1, so both
  run here; Task 14 moves the second to a binary of its own.
- [ ] **Step 1:** Rewrite the 84 rows with the script; run `pnpm test graph/build-graph-goldens` (the TS side maps every
  model to its recorded document) and read the diff: only the 84 rows and the documents they reference change, the
  file still holds 840 cases, and the lone fixture's `pinSplit` and `stereoPinSplit` rows carry a mode-1 arm and its
  `channelSplit` rows a mode-3 arm (`isPins` covers both pin routings, `buildGraph.ts:372,402`).
- [ ] **Step 2:** Split the C++ case; build and run `build/bin/retroplug-engine-graph-test "[goldens]"` (the cases are
  tagged `[engine-graph][goldens]`); both halves pass, and the "RetroPlug's consoles" half registers no Mesen (add a `REQUIRE` that no row it plans
  names `rp.mesen.`).
- [ ] **Step 3:** `pnpm test` (the plain tier), `pnpm test:plugin`.
- [ ] **Step 4: Commit**: `git commit -m "test: the build-graph goldens' GBA and SMS rows ride consolefix, and the
  part 6 rows are their own cases"` with the script's command and the row counts in the body.

### Task 9: The SDK's testing package ships a node rig

Read first: `.superpowers/part3b4/survey-node-rig.md` (the closure, every line cited here), `cmake/sdk/stage-sdk.cmake`,
`cmake/sdk/RetroPlugSDKConfig.cmake`, `packages/testing/` (its `package.json` and `native/`),
`packages/graph-runtime/native/CMakeLists.txt`, `packages/native/test/engine-graph/{NodeRig,TestNodes,GraphDocs}.hpp`,
`Deterministic.cpp`, and `SystemNode.test.cpp:71-301` and `:891-1100` (the twin helpers and the settings oracle).

**What the SDK gains:**
- **`graph-runtime`** joins the staged packages (both loops, after `node-sdk`). Its MicroQuickJS host block
  (`graph-runtime/native/CMakeLists.txt:98-150`, which needs `cmake/mquickjs.cmake` and `deps/mquickjs`) is skipped in
  an SDK build (`if(DEFINED RP_SDK_ROOT) return()` after `:97`, with a comment), and `src/script` is left out of the
  copy if nothing else in the package includes it. `core` is not needed.
- **`retroplug-testing-node-rig`**, a target of the testing package (`packages/testing/native/`), on the helpers list
  `retroplug_check_test_helpers` keeps (`cmake/packages.cmake:2486-2488`, with the determinism object beside it) and on
  `packages/native/cmake/warnings.cmake`'s `_rp_werror_targets` (AGENTS.md: `/W4 /WX` on our own targets; the SDK's
  config already holds it to strict warnings in a pack's build, so without this a warning would first fail the Mesen
  repo's Windows leg, after Gate A is pinned), linking `retroplug-graph` and `retroplug-system`; `packages/testing/package.json`
  declares `@retroplug/graph-runtime` and `@retroplug/system`. Its headers, under `include/testing/` (match the
  package's existing include layout):
  - `NodeRig.hpp`: `rp::testing::NodeRig`, the GraphHost rig with the engine's stand-ins a system node binds to
    (`rp.host.systems/3` building through the node's own build function and the rig's resource table, an optional
    `rp.engine.sync-trace/1` recorder `traced`), constructed with the sample rate, the maximum block, the packages to
    register (a list of `const rp_package*`; the rig adds `rp.host.audio-out` and the test nodes) and a ROM table
    (`std::function<std::vector<std::uint8_t>(const std::string& nodeType)>`), and an extra-interfaces hook
    (`std::function<const void*(const char* name)>`, consulted lazily from GraphHost's `interfaces` callback for any
    name the rig does not answer itself), so a host with more services (RetroPlug's devices, host I/O, jobs) plugs them
    in without subclassing. Members, under the names RetroPlug's cases use today: `registry`, `resources`, `rate`,
    `built`, `released`, `traced`, `roms`, `host`, `put`, `boot`, `set`, `builtCore` and the template `node<T>()`.
    `host` is declared last, so GraphHost and its nodes die before anything they use.
  - `TestNodes.hpp`: `rp.test.feed`, `rp.test.probe`, `rp.test.level` and `testPackage()`, moved from RetroPlug's
    `TestNodes.hpp` (header-only on `graph/node.hpp` and `graph/Queue.hpp`); RetroPlug's file becomes a forwarding
    header (using-declarations into its namespace), since those are all it holds.
  - `SystemTwin.hpp`: `Lanes`, `Direct`, `compare`, `once`, `kNever`, `info`, generic over `SystemBase`, moved from
    `SystemNode.test.cpp:224-301`.
  - `SettingsOracle.hpp`: the TS settings oracle (`SystemNode.test.cpp:891-1100`: `tsValues`, `tsRange`, `tsConstant`,
    `tsConstructFields`, `settingsSchema`, `knobSchema`, `labelsOf` and their readers), taking the TS file list and
    the root its repo-relative names resolve against (`"packages/mesen/ts/app.ts"`, `"src/systemSettings.ts"`) as
    parameters instead of `RP_SETTINGS_TS_LIST`.
  - `Deterministic.cpp`, an object the binary links whole (an `OBJECT` library or `INTERFACE` sources: a static
    library's unreferenced static initialiser is dropped), setting `RETROPLUG_DETERMINISTIC=1` before the first core is
    built, as `packages/native/test/engine-graph/Deterministic.cpp` does.
- **RetroPlug's own rig builds on it by composition, never by deriving**: a derived class's members (the device
  registry, the host I/O) would be destroyed before the base's GraphHost, whose nodes still unbind from them
  (`NodeRig.hpp:66-67` keeps `host` last for exactly this). `packages/native/test/engine-graph/NodeRig.hpp` declares
  `devices`, `hostIo`, `midiOut`, `offerJobReports` first and the SDK rig member last, answers its services through
  the extra-interfaces hook, takes `GraphDocs::romFor` as the ROM table and its own package list, and keeps every name
  the cases use today (`registry`, `resources`, `built`, `released`, `traced`, `roms`, `midiOut`,
  `offerJobReports`, `host`, `node<T>()`, `installCart`, `installSurface`) as forwarding members or references, so
  about 60 cases compile unchanged. `SystemNode.test.cpp` uses the SDK's twin helpers and oracle. One copy of each, so
  RetroPlug's own suite exercises what the SDK ships.

- [ ] **Step 1:** Move the pieces and make RetroPlug's rig build on them; `pnpm test:plugin`: every case passes
  unchanged.
- [ ] **Step 2:** Stage the SDK (`cmake --build build --target retroplug-sdk -j$(nproc)`), then build a scratch consumer
  against the staged tree in `.superpowers/part3b4/sdk-rig-smoke/` (never committed): a `CMakeLists.txt` over
  `find_package(RetroPlugSDK)` and one Catch2 case linking `retroplug-testing-node-rig` that boots an empty document
  (`rp.host.audio-out` only) and runs a block, plus `rp.test.level` wired to nothing. It builds and passes.
- [ ] **Step 3:** The Mesen repo against this SDK, as `mesen-downstream` runs it: `packages/mesen/tools/fetch-sdk.sh`
  with the local archive, then `packages/mesen/tools/ci.sh`; green. Record both runs in
  `.superpowers/part3b4/task9-sdk.txt`.
- [ ] **Step 4: Commit**: `git commit -m "sdk: the testing package ships a node rig over GraphHost, its twin helpers
  and the settings oracle"`.

### Task 10: Docs, and Gate A (needs the user)

- [ ] **Step 1: Docs.** spec/06: the SDK's packages (`graph-runtime`, the testing package's node rig) where the SDK is
  described; `consolefix`'s new features where 3b described it (its tap, queue, debug target, `consolefix-heap`).
  spec/07's 3b-4 item: say 3b-4a is built (its fixture list shrinks to what remains, which is nothing) and leave the
  moves. The part 3 design's Status line. Comments and docs never say "step N" or "Task N", wrap at 120 columns, never
  use the em dash character.
- [ ] **Step 2: Verify**, the local set (record every exit code in `.superpowers/part3b4/gate-a-local.txt`):
  `./build.sh`, `cmake --build build -j$(nproc)`, `pnpm test:plugin`, `pnpm test`, `pnpm test:native`, `pnpm test:ui`,
  `pnpm test:cli-ts`, `pnpm test:native:packs`, `pnpm test:ui:packs`, `pnpm test:cli-ts:packs` (CI runs all three and
  each loads consolefix), `pnpm sdl:smoke`, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm check:docs`,
  `tools/run-sanitizer.sh` (TSan and ASan) and Task 6's engine-graph sanitizer runs, and `git status` showing only `m deps/sameboy` beside the commits.
- [ ] **Step 3: Commit** the docs.
- [ ] **Step 4: Ask the user** to push `feature/modularize` (Gate A) and dispatch `build.yml`
  (`gh workflow run build.yml --ref feature/modularize`; a push alone does not trigger it on this branch). Watch it to
  green; record it in `.superpowers/part3b4/`. The Mesen milestone pins this commit.

---

# Milestone 3b-4b: the Mesen cases move (Mesen repo)

Work in `packages/mesen` on a branch, `part3b-4`, cut from its `main` (check `git -C packages/mesen status` first),
committing there with pathspecs: its AGENTS.md has a change land on a branch, pushed, before RetroPlug points at it.
Its rules are its AGENTS.md. Build and run its binary both ways: in RetroPlug's tree
(`cmake --build build --target retroplug-mesen-test -j$(nproc) && build/bin/retroplug-mesen-test`) and standalone
(`tools/ci.sh`, against Gate A's SDK).

### Task 11: The direct-core cases

- [ ] **Step 1: Pin the SDK.** `sdk.json` to Gate A's commit (a green `build.yml` run, checked); `tools/fetch-sdk.sh`.
  `native/CMakeLists.txt`: `retroplug-mesen-test` links `retroplug-testing-node-rig` and its determinism object, and
  defines any ROM path the moved cases read that it lacks (`RP_SMS_SAV_PATH` over `test/roms/smsggdj_v0_45.sav`, the
  ROM-table entries) and the TS list for the oracle (a `CONFIGURE_DEPENDS` glob of `ts/*.ts`, test files out). If a
  moved file includes a `graph/*` header directly, `packages/mesen/package.json` declares `@retroplug/graph-runtime` as
  a devDependency (the boundary rule reads a package's declared dependencies). Linking the determinism object turns
  `RETROPLUG_DETERMINISTIC` on for the binary's 11 existing files too: run them first, alone, and see them pass.
- [ ] **Step 2: Move the direct-core cases**, one new file per subject, each translated by the rules table:

| New file | Cases (RetroPlug line today) |
|---|---|
| `MesenTestRoms.hpp` | the synthetic GBA ROM generator from `GraphDocs::romFor`, and `readFile` |
| `MesenAudioRing.test.cpp` | SystemNode 2809 (`MesenAudioDevice`, `kDefaultBlockFrames` for the engine's constant), 3120, 3175's NES (mixed, link, tap pins, tap mix), SMS and GBA sections, 3433's Mesen sections, 4090's ring growth (`reserveAudio`), 4112's NES section (`maxBlockFrames = 64`) and its "outside a plan" NES section; and 2499's Mesen rows as a hidden `[.][bench]` case of the same name (the boot cost per console: not a check, but the numbers stay measurable where Mesen lives) |
| `NesTap.test.cpp` | SystemNode 2957 (sections 2 and 3 as they are; 1 and 4 armed directly), 3985 (NES, SMS, GBA sections), 4020's Mesen half |
| `MesenIngress.test.cpp` | SystemNode 3718's NES, SMS and GBA sections, 3838, 3936 |
| `MesenFrames.test.cpp` | SystemNode 4182's NES, SMS and GBA rows: the FNV-1a constants unchanged, checked on every platform |
| `MesenDescriptors.test.cpp` | SystemNode 1109's `rp.mesen.*` flags, 1134's schema parts (the oracle over Mesen's TS), 1907's gain range against `kGainMinDb`/`kGainMaxDb` and the NES's `expansionVolume`; SystemNode 1805, 2473; N8Node 331's Mesen half (Mesen's descriptor through node-sdk's `parseDescriptor` against `n8-wire`'s constants) |
| `MesenCapabilities.test.cpp` | Capabilities 175's NES and SMS sections (`memory()`, `saveSramInto`, the ROM file), 199 (GBA, skipping without its fixture as today) |
| `NesRerate.test.cpp` | EngineGraph 242's NES half: built at 48 kHz and re-rated to 44.1 kHz renders what a build at 44.1 kHz renders |
| `MesenPackLicence.test.cpp` | `MesenPack.test.cpp:243-249` "the pack carries its licence": the staged pack's `LICENSE` (a define naming the staged pack folder, `retroplug-mesen-test` depending on `retroplug-mesen-pack` in both builds) holds the GPL text, as RetroPlug's case reads it |

  `linkedNes` (which patches BlipToaster's SIG byte for `NesN8FifoRole`) moves with 3175.
- [ ] **Step 3:** Both builds, both runs pass. The GBA cases need `RETROPLUG_RESOURCES_DIR` (nanoloop is a commercial ROM
  no public repo carries), so they `SKIP` in the Mesen repo's CI, as they skipped in RetroPlug's without the fixture;
  they are the first Catch2 skips in this binary, so README's test section says so. No other case may skip; run once with
  `RETROPLUG_RESOURCES_DIR` set to `/workspaces/resources` and see the GBA cases pass.
- [ ] **Step 4: Commit** (Mesen repo):
  `git commit -m "test: the direct-core cases from RetroPlug's engine binaries (part 3b-4)"`.

### Task 12: `EngineJobs`' NES and SMS rows

`EngineJobs.test.cpp:563`'s NES (`bliptoaster.nes`) and SMS (smsggdj) rows exist for "each core's process-wide and
thread-local state met by the renders after it" (Mesen's global init, its scratch paths), compared with a direct run's
bytes. Translate them without `OfflineJobs`, in `MesenRenderThreads.test.cpp`:
- a `render(rom, kind)` that builds the core through its build function, drives the same notes or presses the row did,
  and returns the PCM bytes of the same length;
- the reference: each render on the test's own thread;
- "back to back on one reused worker": one `std::thread` running a queue of renders, NES, SMS, NES, SMS, each equal to
  its reference;
- "in parallel on several": four threads at once, two of each, each equal to its reference.

- [ ] **Step 1:** Write it; run both builds. Negative check: make the worker reuse one core across two renders without
  rebuilding and see the comparison fail; restore.
- [ ] **Step 2: Commit**: `git commit -m "test: renders on a reused thread and in parallel equal a direct run (part 3b-4)"`.

### Task 13: The node-level cases, on the SDK's rig

`MesenNodes.test.cpp`, every case on `rp::testing::NodeRig` with `rp_mesen_package()` and Mesen's ROM table: SystemNode
385, 413, 468, 472, 477, 1134's NES refusals (`"settings-invalid"`, a rig of their own), 1246, 1301, 1446, 1482, 1534,
1616 (the oracle over Mesen's TS), 1663, 1761, 1916's NES and SMS sections, 2027, 2063's `expansionVolume` half
(`rp.test.level` wires), 2329, 2372, 2399, 2422 (GBA, skipping without its fixture). Their in-file helpers (`nes()`,
`sms()`, `smsBattery`, `nesMode`, `smsNode`, `noteOn`, `afterBoot`, `pokeMetronome`, `smsStart`, `nesTapCase`, `knobbed`,
`codes`, `run`, `resource`, `resourceFixture`) move with them into the file.

- [ ] **Step 1:** Write it; run both builds; every case passes bit for bit (the determinism object is linked: without
  it the twins differ, which is the check that it is).
- [ ] **Step 2: Verify** the Mesen repo whole: `tools/ci.sh` with `RP_PARITY_REQUIRE_TARGET=1` on this machine (the
  linux-x64-gnu13 target), exit 0; record in `.superpowers/part3b4/gate-b-local.txt`.
- [ ] **Step 3: Commit**: `git commit -m "test: the Mesen node cases, on the SDK's node rig (part 3b-4)"`.
- [ ] **Step 4: Ask the user** to push the Mesen branch `part3b-4` (Gate B); watch its CI (four platforms) to green,
  then, with the user's go-ahead, fast-forward the Mesen `main` to it and push `main`. Record both.

---

# Milestone 3b-4c: RetroPlug lets them go

### Task 14: RetroPlug deletes what moved, and only the part 6 rows load Mesen

- [ ] **Step 1: Delete the moved cases** from `SystemNode.test.cpp` (the Mesen cases, the Mesen sections Task 6 left
  in its mixed cases, and 2499's bench rows), `Capabilities.test.cpp`, `N8Node.test.cpp` (331's Mesen half),
  `EngineGraph.test.cpp` (the GB + NES 242 case), `EngineJobs.test.cpp` (the `nes` and `sms` rows), `MesenPack.test.cpp`
  (whole: its last case is `MesenPackLicence.test.cpp` in the Mesen repo, Task 11), and the `mesen-heap` module,
  manifest and CMake. Each deletion names its new home in the commit body.
- [ ] **Step 2: The product table gets a binary of its own.** `retroplug-products-test` (in `tests.cmake`, `PACKAGES
  ${RP_DEV_PACKAGES}`, sources `Packages.test.cpp` and whatever else reads `rp_product_registrations()`;
  `packages/native/CMakeLists.txt:489`'s `retroplug_product_table(...)` names it instead of the engine-graph binary).
  It links every package any product names (`cmake/packages.cmake:2573-2576`), so it links Mesen statically to call
  `rp_mesen_package` for a registration row, and runs no core. Check `Providers.test.cpp:5` ("This binary is a product
  listing every package"): if it reads the table, it moves with it; if it holds the engine-graph binary's own list, its
  text follows the desktop list. spec/06's `[packages]` text names the new binary.
- [ ] **Step 3: The part 6 rows get their binary.** `retroplug-part6-goldens-test` (in `tests.cmake`): sources
  `BuildGraphGoldens.test.cpp` and `Deterministic.cpp`; `PACKAGES ${RP_DEV_PACKAGES}`; `LIBS retroplug-backend
  retroplug-launchpad-harness retroplug-consolefix-nodes` and whatever else the engine-graph binary's `LIBS`,
  `PROVIDERS` and `INCLUDES` (the n8 test include dir) give `BuildGraphGoldens.test.cpp` and `NodeRig.hpp` (take the
  engine-graph definition, `tests.cmake:165-209`, as the model, and drop what neither file uses); `DEFS
  RP_TEST_MESEN_ROWS=1`, the goldens' paths, `RP_MGB_ROM_PATH`, `RP_CONSOLEFIX_*` and the Mesen ROM defines.
  `retroplug-engine-graph-test` compiles the same file with `RP_TEST_MESEN_ROWS=0`, takes `PACKAGES
  ${RP_PRODUCT_PACKAGES_desktop}` and drops the Mesen ROM defines. `GraphDocs::romFor`'s NES, SMS and GBA branches
  compile only under `RP_TEST_MESEN_ROWS`; `NodeRig.hpp` registers `rp_mesen_package()` only under it. `test:plugin`
  runs both new binaries (`scripts/run-plugin-tests.mjs`' `BINARIES` and the build list). The part 6 binary's header
  comment says it is deleted in part 6 with the rows.
- [ ] **Step 4: `retroplug-packs-test`** drops `LIBS retroplug-mesen` and its dependencies on the Mesen pack and
  archive.
- [ ] **Step 5: Prove it.** `nm -C` on `retroplug-audio-test`, `retroplug-engine-graph-test`, `retroplug-packs-test`
  and `retroplug-packs-heap-test` finds no `MesenNesSystem` (the products and part 6 binaries are the two that may);
  and `grep -rn "rp\.mesen\|kNesType\|MesenNesSystem\|RP_BLIPTOASTER_\|RP_SMS_\|RP_GG_" packages/native/test
  packages/native/cmake/tests.cmake` lists only: the part 6 binary's definition and `BuildGraphGoldens.test.cpp`'s
  `RP_TEST_MESEN_ROWS` sections, `GraphDocs.hpp`'s and `NodeRig.hpp`'s guarded branches,
  `golden/product-registrations.json` (the dev-list rows), `BoundaryRules.test.cpp`'s scan exclusion,
  `ProtocolNodes.test.cpp`'s stand-in type names, and the configure fixtures `test/packages/{read,refused-native}/
  MesenN8*.json` and `N8WireUndeclared.json` (each a string, not a load). Record both in
  `.superpowers/part3b4/task14-proof.txt`.
- [ ] **Step 6: `golden/product-registrations.json`**, re-recorded by `Packages.test.cpp`'s own procedure (now in the
  products binary): the diff is the engine-graph row losing `rp.mesen.*` and rows for the two new binaries.
- [ ] **Step 7: Bump `packages/mesen`** to the Mesen `main` commit Gate B fast-forwarded to, checked: `git diff
  --submodule=log packages/mesen` lists exactly Tasks 11 to 13's commits.
- [ ] **Step 8: Verify**, Task 10 Step 2's set, plus the downstream run by hand (`packages/mesen/tools/fetch-sdk.sh`
  against this tree's `retroplug-sdk` archive and `tools/ci.sh`). Record in `.superpowers/part3b4/gate-c-local.txt`.
- [ ] **Step 9: Commit**, staging by name: `git commit -m "test: the Mesen cases run in the Mesen repo, and only the
  part 6 goldens load Mesen here"`.

### Task 15: Docs, and Gate C (needs the user)

- [ ] **Step 1: Docs.** spec/07: delete the "Part 3b-4" item and its checklist line (AGENTS.md: a commit that finishes
  work listed there deletes it); the part 3 summary says 3b is built, names `retroplug-part6-goldens-test` as the one
  Catch2 binary here that loads Mesen until part 6, and part 6's list gains "delete `retroplug-part6-goldens-test` with
  the rows". spec/06: `test:plugin`'s binaries (`retroplug-products-test` holding the product table), the SDK's node
  rig. The part 3 design's and the 3b plan's Status lines.
  AGENTS.md only if a rule moves.
- [ ] **Step 2:** `pnpm check:docs`; commit:
  `git commit -m "docs: part 3b-4 is built; RetroPlug's C++ tests load no outside console pack"`.
- [ ] **Step 3: Ask the user** to push `feature/modularize` (Gate C) and dispatch `build.yml`; watch all five jobs
  (`mesen-downstream` included) to green, and record the run in `.superpowers/part3b4/`.

---

## What stays in RetroPlug after 3b-4, and why

- **`retroplug-products-test`**: the generated product table links every product's packages, Mesen among the dev-list
  products', so the binary that holds it links Mesen statically and runs no core. It stays after part 6.
- **`retroplug-part6-goldens-test`**: `BuildGraphGoldens`' 420 NES rows and 20 role-file rows, every one with an N8
  cart beside a NES (14 also with a risa or smsggdj role). The cart and the roles leave in part 6, and the binary with
  them.
- **The dev list's other users**: the Node addon and `retroplug-render-host-test` (the part 6 TS cases and a manual
  render tool), as 3b left them.
- **Mesen-named strings that load nothing**: `ProtocolNodes.test.cpp`'s stand-in types, `BoundaryRules.test.cpp`'s
  exclusion of the submodule, the configure-time package fixtures.
