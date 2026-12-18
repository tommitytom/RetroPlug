# Handheld performance, part 1: the API 7 contract, the app fixes and the speed knobs. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land sections 2 (P), 3 (K, the generic mechanism) and 4 (A) of `docs/handheld-perf-design.md` on
`feature/handheld-perf-port`: the pack contract at `RP_API_LEVEL` 7, the handheld app fixes (frame-version tile pull,
muOS launcher, cross-build) and the speed knobs (`auto` resolved per host, `--perf-defaults`), proved on RetroPlug's own
console fixture.

**Architecture:** Three contract changes ride one level bump (`FrameBufferTriple::version()`, `PpuState`'s fast-video
counts, `ConsoleDescriptor.speedKnobs`). The snapshot registry copies a core frame only when its version moved, and the
UI tile asks `getFrameIfChanged` with the version it shows. Speed knobs are resolved in TS while the graph document is
built (`graph/speedKnobs.ts`, `buildGraph`, `EngineGraph`): native only ever sees a concrete value. The console fixture
(`packages/native/test/packs/console-fixture`) gains a speed knob, `pace`, whose fast value changes nothing it renders,
so every path is proved without any outside pack.

**Tech Stack:** C++20 (Catch2, reflect-cpp), TypeScript on txiki (`@retroplug/testing`), React on LVGL (UI harness),
CMake/Ninja, POSIX sh (the muOS launcher), bash test scripts.

---

## Read this before any task

- Work in `/workspaces/handheld-port` (branch `feature/handheld-perf-port`). Read
  `/workspaces/handheld-port/.superpowers/handheld-port/constraints.md` first; it binds every step. In short: edit
  tracked files with the Edit/Write tools only (never sed -i, awk, perl -pi, tee or a heredoc into a tracked file); no
  python; no em dash character anywhere; comments never say "step N", "Task N" or name this plan; wrap at 120 columns;
  commits carry no `Co-Authored-By` and no attribution, and stage files by name (never `git add -A` or `git add .`);
  never touch `deps/sameboy`'s dirt; never `rm -rf build`.
- RetroPlug names no pack (AGENTS.md): no code, test, comment or doc you write names an outside console pack or a cart
  that rides one. A doc that needs a NES says "a NES pack". `test/source-literals` and `pnpm check:boundaries` enforce
  part of this; Task 15 greps the diff for the rest.
- Some current lines you will replace contain an em dash. Never type one: where a step says "replace lines N to M",
  read the file, take the exact old text from it for the Edit tool's `old_string`, and write the new text given here.
- The first build may still be running from the worktree's setup. Before the first build or test of a session, check
  `ls build/CMakeCache.txt` and `pgrep -fa 'build.sh|cmake --build'` (read only; never kill a process you did not
  start); wait for a running build to finish.
- Test runners on this tree (from the root `package.json` and `spec/06-build-test.md`, "The headless verification
  loop"):
  - pure TS tier: `pnpm test <slug>` (slug = path under `packages/retroplug/test/` without `.test.ts`, e.g.
    `pnpm test graph/speed-knobs`);
  - real-host TS tier: `pnpm test:native <slug>` (files in `packages/retroplug/test-native/`, e.g.
    `pnpm test:native app-frame`);
  - UI harness: `pnpm test:ui <slug>` (files in `packages/retroplug/test-ui/`);
  - Catch2 binaries: `pnpm test:plugin <name-fragment>` builds every plugin test binary and runs the ones whose name
    holds the fragment; for one case, `cmake --build build --target <binary> -j$(nproc)` then
    `build/bin/<binary> "<exact case name>"`;
  - `pnpm typecheck` (the whole TS program, the products, and the contract declarations' proof);
  - `pnpm check:boundaries`; `node tools/check-doc-links.mjs` after any doc edit.
- Long runs (`pnpm test:native`, `pnpm test:plugin`, `pnpm test:ui` whole) go in the background with a notification
  (`run_in_background`), never a bare `nohup ... &`. Scratch files go under `.superpowers/` (gitignored).
- A "passes" claim needs an exit-zero you saw. A step that says "Expected: FAIL" must be seen failing before the
  implementation step.

## Task list

1. FrameBufferTriple publishes its sequence; `RP_API_LEVEL` 7 (P)
2. `PpuState` carries a fast video mode's frame counts (P)
3. `ConsoleDescriptor.speedKnobs` in the console contract (P)
4. The snapshot registry copies a core frame only when it changed (A)
5. `getFrameIfChanged` through the Engine, the RPC and the TS backends (A)
6. The emulator tile redraws only a new frame (A)
7. The muOS launcher renders ahead and holds muOS out of idle (A)
8. The cross-build: gcc-13, and qemu-user for the target-built MicroQuickJS tools (A)
9. The console fixture's node takes a speed knob, `pace` (K)
10. Speed knobs resolve `auto` per host as the document is built (K)
11. An offline render resolves `auto` exact (K)
12. `--perf-defaults`: the control plane's global, the `retroplug-sdl` flag, the smoke, the launcher (K)
13. The fixture's knob through the real engine and through the SDK's CLI (K)
14. Docs: speed knobs, `auto` and `--perf-defaults` (K)
15. Full verification

---

### Task 1: FrameBufferTriple publishes its sequence; `RP_API_LEVEL` 7

The first contract change, so the level bump rides this commit. `FrameBufferTriple` is reached by every pack's core
through `SystemBase::framebuffer()`; it gains `version()` and a first sequence a replacement triple starts from (a new
member, so its layout moves).

**Files:**
- Modify: `packages/system/native/src/transport/FrameBufferTriple.hpp`
- Modify: `packages/node-sdk/native/src/graph/rp_pack.h`
- Modify: `packages/native/test/engine-graph/EngineGraph.test.cpp`
- Modify: `spec/02-native-host.md`

Nothing else spells the level: `cmake/packs.cmake`, `cmake/sdk.cmake`, `tools/build-pack-halves.mjs`,
`packages/retroplug/scripts/lib/packages.mjs` (the generated `src/generated/apiLevel.ts`, gitignored) and every test
(`PackLoader.test.cpp`, `PackManifest.test.cpp`, `PackArchive.test.cpp`, `PackRoots.test.cpp`, the
`api-older`/`newer` fixture variants in `packages/native/test/packs/fixture/CMakeLists.txt`, `run-generator.mjs`) read
it from `rp_pack.h` or use `RP_API_LEVEL +/- 1`. Do not add a literal 7 anywhere else.

- [ ] **Step 1: Write the failing test.** In `packages/native/test/engine-graph/EngineGraph.test.cpp`, add
  `#include "transport/FrameBufferTriple.hpp"` after the `#include "graph/Packages.hpp"` line, then insert this case
  immediately before `TEST_CASE("a full snapshot pool refuses the build, and the core it built is dropped"`:

```cpp
TEST_CASE("a frame triple's version moves by two on each publish, and a seeded one starts past its seed",
          "[engine-graph][systems]") {
    std::vector<std::uint32_t> px(8);
    FrameBufferTriple fresh(4, 2);
    CHECK(fresh.version() == 0);
    CHECK_FALSE(fresh.readInto(px.data(), 8));  // never published
    fresh.publish();
    CHECK(fresh.version() == 2);
    CHECK(fresh.readInto(px.data(), 8));
    fresh.publish();
    CHECK(fresh.version() == 4);

    // A replacement triple for the same system continues past the old one's versions; an odd seed rounds up.
    FrameBufferTriple seeded(4, 2, 7);
    CHECK(seeded.version() == 8);
    CHECK_FALSE(seeded.readInto(px.data(), 8));  // still never published, whatever its seed
    seeded.publish();
    CHECK(seeded.version() == 10);
    CHECK(seeded.readInto(px.data(), 8));
}
```

- [ ] **Step 2: Run it and see it fail.**
  Run: `cmake --build build --target retroplug-engine-graph-test -j$(nproc)`
  Expected: FAIL to compile (`FrameBufferTriple` has no `version()` and no three-argument constructor).

- [ ] **Step 3: Implement the sequence.** In `FrameBufferTriple.hpp`:
  1. In the class comment, change the words `Even (and nonzero) means` to `Even (and past the first sequence) means`.
  2. Replace the constructor's first two lines
     (`FrameBufferTriple(std::uint32_t width, std::uint32_t height)` and `: w(width), h(height) {`) with:

```cpp
    // `firstSeq` is where the publish sequence starts (rounded up to even): a triple that replaces another for the same
    // system continues past the old one's versions, so a reader holding an old version never matches a new frame.
    FrameBufferTriple(std::uint32_t width, std::uint32_t height, std::uint64_t firstSeq = 0)
        : w(width), h(height), seq(firstSeq + (firstSeq & 1)), firstSeq_(firstSeq + (firstSeq & 1)) {
```

  3. In `readInto`, replace `if (before == 0) return false;          // never published` with
     `if (before == firstSeq_) return false;  // never published`.
  4. Insert, between the end of `readInto` and `static constexpr std::uint32_t kNone = UINT32_MAX;`:

```cpp
    // The publish sequence: it moves by two on every publish() and stays at the triple's first sequence (0 unless the
    // constructor was given one) until the first. A reader that keeps it can tell "nothing new since I last looked"
    // without copying a frame, which is most frames for a tracker's mostly still screen. Odd while a publish is in
    // progress on the writer's thread.
    std::uint64_t version() const { return seq.load(std::memory_order_acquire); }

```

  5. In the private members, replace
     `std::atomic<std::uint64_t> seq{0};            // 0 = never published; even/odd = stable/in-progress` with
     `std::atomic<std::uint64_t> seq;               // firstSeq_ until the first publish; even/odd = stable/in-progress`
     and add, after the `readingHint` line:
     `std::uint64_t firstSeq_ = 0;                  // the sequence of a triple that has not published`

- [ ] **Step 4: Bump the level.** In `packages/node-sdk/native/src/graph/rp_pack.h`, the history comment's last line
  is ` * shell now also composes the system.settings placement. */`. Replace that line with:

```c
 * shell now also composes the system.settings placement. 7: FrameBufferTriple gained its publish sequence
 * (version()) and the first sequence a replacement triple starts from, a member, so its layout moved under every
 * pack's core. */
```

  and replace `#define RP_API_LEVEL 6u` with `#define RP_API_LEVEL 7u`.

- [ ] **Step 5: Say so in spec/02.** In `spec/02-native-host.md` ("Packs: a package's native half loaded at run time"),
  the level list ends with the line `pack is refused, a cart pack with no core included).` Replace that line with:

```markdown
pack is refused, a cart pack with no core included; level 7 adds `FrameBufferTriple`'s publish sequence, which moves
its layout, so every level-6 pack is refused).
```

- [ ] **Step 6: Run the test and the packs' suites.**
  Run: `cmake --build build --target retroplug-engine-graph-test -j$(nproc) && build/bin/retroplug-engine-graph-test "a frame triple's version moves by two on each publish, and a seeded one starts past its seed"`
  Expected: PASS (1 test case).
  Run: `pnpm test:plugin packs` (runs `retroplug-packs-test` and `retroplug-packs-heap-test`).
  Expected: PASS. The `[packs-loader]` cases "a pack built for another API level is refused, saying which side is out of
  date" and "the API-level refusal names both levels and which side to update" hold the refusal at 7, and "the fixture
  pack loads from its staged folder, once" proves the rebuilt test packs load at 7.
  Run: `grep -h '"apiLevel"' build/packs/consolefix/1.0.0/pack.json` Expected: `"apiLevel" : 7` (or `"apiLevel": 7`).
  Run: `pnpm test packages/packages-generator` Expected: PASS (the generated `apiLevel.ts` follows the header).

- [ ] **Step 7: Commit.**

```bash
git add packages/system/native/src/transport/FrameBufferTriple.hpp packages/node-sdk/native/src/graph/rp_pack.h \
  packages/native/test/engine-graph/EngineGraph.test.cpp spec/02-native-host.md
git commit -m "feat(system): FrameBufferTriple publishes its sequence as version(), and RP_API_LEVEL goes to 7"
```

---

### Task 2: `PpuState` carries a fast video mode's frame counts

A core fills `PpuState` through `IDebugTarget::ppuStateInto`. Four counts are added; a core without a fast video mode
(the fixture, SameBoy, any pack that does not fill them) leaves them zero.

**Files:**
- Modify: `packages/system/native/src/system/DebugTarget.hpp`
- Modify: `packages/retroplug/src/backend.ts`
- Modify: `packages/retroplug/cli/sdk-types.d.ts`
- Modify: `packages/retroplug/testing/mockBackend.ts`
- Modify: `packages/native/test/packs/console-fixture/test/ConsoleFixture.test.cpp`
- Modify: `packages/node-sdk/native/src/graph/rp_pack.h`
- Modify: `spec/02-native-host.md`, `spec/09-cli-debugging.md`

- [ ] **Step 1: Write the failing test.** In `ConsoleFixture.test.cpp`, in the case "the debug target answers every
  service", after `CHECK(ppus[0].paletteRam.size() == 32);` add:

```cpp
    // The fixture has no fast video mode, so the fast-video frame counts stay zero.
    CHECK(ppus[0].fastLite == 0);
    CHECK(ppus[0].fastFull == 0);
    CHECK(ppus[0].fastPartial == 0);
    CHECK(ppus[0].fastConverted == 0);
```

- [ ] **Step 2: Run it and see it fail.**
  Run: `cmake --build build --target retroplug-consolefix-test -j$(nproc)`
  Expected: FAIL to compile (`PpuState` has no member `fastLite`).

- [ ] **Step 3: Add the fields.** In `DebugTarget.hpp`, after `rfl::Bytestring paletteRam;             // 32-byte palette RAM ($3F00-$3F1F)`
  inside `struct PpuState`, add:

```cpp

    // A fast video mode's frames since power-on: lite (nothing redrawn), full, partial, and lite frames a mid-frame
    // change turned partial. A core without a fast video mode leaves them zero; while one runs exact, every frame
    // counts as full.
    std::uint32_t fastLite      = 0;
    std::uint32_t fastFull      = 0;
    std::uint32_t fastPartial   = 0;
    std::uint32_t fastConverted = 0;
```

  In `packages/retroplug/src/backend.ts`, `interface PpuState`, and in `packages/retroplug/cli/sdk-types.d.ts`,
  `interface PpuState`, after the `paletteRam: Uint8Array;` line add:

```ts
  /** A fast video mode's frames since power-on: lite (nothing redrawn), full, partial, and lite frames a mid-frame
   *  change turned partial. Zero on a core without one; while it runs exact, every frame is full. */
  fastLite: number;
  fastFull: number;
  fastPartial: number;
  fastConverted: number;
```

  In `packages/retroplug/testing/mockBackend.ts`, in `getPpuState`'s returned object, after
  `paletteRam: new Uint8Array(32),` add `fastLite: 0, fastFull: 0, fastPartial: 0, fastConverted: 0,`.

- [ ] **Step 4: Record it in the level's history.** In `rp_pack.h`, replace the line ` * pack's core. */` (the last
  line Task 1 wrote) with:

```c
 * pack's core; and PpuState (DebugTarget.hpp) gained a fast video mode's four frame counts. */
```

  In `spec/02-native-host.md`, the two lines Task 1 wrote (from `pack is refused, a cart pack with no core included;
  level 7 adds` to `so every level-6 pack is refused).`) become:

```markdown
pack is refused, a cart pack with no core included; level 7 adds `FrameBufferTriple`'s publish sequence, which moves
its layout, and `PpuState`'s four fast-video frame counts, so every level-6 pack is refused).
```

  In `spec/09-cli-debugging.md`, in the row that starts `| **Built** | PPU state (scanline/cycle/scroll) |`, replace
  `` `getPpuState(id)`. Marginal `` with
  `` `getPpuState(id)`, with a fast video mode's frame counts (`fastLite`, `fastFull`, `fastPartial`, `fastConverted`; zero on a core without one). Marginal ``.

- [ ] **Step 5: Run it and see it pass.**
  Run: `cmake --build build --target retroplug-consolefix-test -j$(nproc) && build/bin/retroplug-consolefix-test "the debug target answers every service"`
  Expected: PASS.
  Run: `pnpm typecheck` Expected: exit 0 (`cli/sdkSurfaceCheck.ts` holds the SDK's `PpuState` to the source's).
  Run: `pnpm test:plugin packs` Expected: PASS (the heap test reads `getPpuState` across the pack boundary).
  Run: `node tools/check-doc-links.mjs` Expected: exit 0.

- [ ] **Step 6: Commit.**

```bash
git add packages/system/native/src/system/DebugTarget.hpp packages/retroplug/src/backend.ts \
  packages/retroplug/cli/sdk-types.d.ts packages/retroplug/testing/mockBackend.ts \
  packages/native/test/packs/console-fixture/test/ConsoleFixture.test.cpp packages/node-sdk/native/src/graph/rp_pack.h \
  spec/02-native-host.md spec/09-cli-debugging.md
git commit -m "feat(system): PpuState carries a fast video mode's frame counts"
```

---

### Task 3: `ConsoleDescriptor.speedKnobs` in the console contract

`@retroplug/core/consoles` is a contract module a pack's consoles half compiles against, so the new optional member
rides the API 7 bump.

**Files:**
- Modify: `packages/core/ts/consoles.ts`
- Create: `packages/retroplug/test/graph/speed-knobs.test.ts`
- Modify: `packages/node-sdk/native/src/graph/rp_pack.h`, `spec/02-native-host.md`

- [ ] **Step 1: Write the failing test.** Create `packages/retroplug/test/graph/speed-knobs.test.ts`:

```ts
// The speed knobs (docs/handheld-perf-design.md section 3): a console names which of its setting fields are speed knobs
// and what their `auto` resolves to on each side, and the graph build resolves it per host.
import { test, expect } from "@retroplug/testing";
import type { ConsoleDescriptor, SpeedKnob } from "@retroplug/core/consoles";

test("a console descriptor may name speed knobs, each with its exact and its perf value", () => {
  const knob: SpeedKnob = { exact: "exact", perf: "fast", exactWhenLinked: true };
  const declared: Pick<ConsoleDescriptor, "speedKnobs"> = { speedKnobs: { pace: knob } };
  expect(declared.speedKnobs?.pace).toEqual({ exact: "exact", perf: "fast", exactWhenLinked: true });
});
```

- [ ] **Step 2: Run the type check and see it fail.**
  Run: `pnpm typecheck`
  Expected: FAIL (`Module "@retroplug/core/consoles" has no exported member 'SpeedKnob'`, and `speedKnobs` does not
  exist on `ConsoleDescriptor`).

- [ ] **Step 3: Add the contract type.** In `packages/core/ts/consoles.ts`, insert before
  `/** A console's contribution: one per graph node type, listing the platforms that node serves. */`:

```ts
/** A speed knob (docs/handheld-perf-design.md section 3): a setting field whose stored value may be `auto`, which the
 *  graph build resolves per host before the node sees it: `perf` under the host's performance defaults
 *  (`retroplug-sdl --perf-defaults`), `exact` everywhere else and in an offline render. The node's own enum has no
 *  `auto`. The field must also be one of the descriptor's settingFields, taking `auto`, `exact` and `perf`. */
export interface SpeedKnob {
  readonly exact: string;
  readonly perf: string;
  /** Resolve to `exact`, whatever the stored value, for a system in a link-cable group. */
  readonly exactWhenLinked?: true;
}

```

  and in `interface ConsoleDescriptor`, after the `readonly configParams?: readonly string[];` line, add:

```ts
  /** The setting fields that are speed knobs, and what their `auto` resolves to (SpeedKnob). */
  readonly speedKnobs?: Readonly<Record<string, SpeedKnob>>;
```

- [ ] **Step 4: Record it in the level's history.** In `rp_pack.h`, replace the line
  ` * pack's core; and PpuState (DebugTarget.hpp) gained a fast video mode's four frame counts. */` (Task 2's) with:

```c
 * pack's core; PpuState (DebugTarget.hpp) gained a fast video mode's four frame counts; and @retroplug/core/consoles'
 * ConsoleDescriptor gained the optional speedKnobs (SpeedKnob). */
```

  In `spec/02-native-host.md`, the two lines Tasks 1 and 2 wrote become:

```markdown
pack is refused, a cart pack with no core included; level 7 adds `FrameBufferTriple`'s publish sequence, which moves
its layout, `PpuState`'s four fast-video frame counts and `ConsoleDescriptor.speedKnobs`, so every level-6 pack is
refused).
```

- [ ] **Step 5: Run it and see it pass.**
  Run: `pnpm typecheck` Expected: exit 0 (this includes `tools/check-contract-types.mjs`, which emits the contract
  declarations the packs compile against).
  Run: `pnpm test graph/speed-knobs` Expected: PASS (1 test).
  Run: `node tools/check-doc-links.mjs` Expected: exit 0.

- [ ] **Step 6: Commit.**

```bash
git add packages/core/ts/consoles.ts packages/retroplug/test/graph/speed-knobs.test.ts \
  packages/node-sdk/native/src/graph/rp_pack.h spec/02-native-host.md
git commit -m "feat(core): a console descriptor may name speed knobs (SpeedKnob)"
```

---

### Task 4: The snapshot registry copies a core frame only when it changed

`SnapshotRegistry::publishSystem` runs on the block thread every block and today copies the core's frame into the owned
triple every block. It now copies only when the core's `version()` moved. A system rebuilt under the same id (its slot
released and claimed again) must continue the owned versions past the old core's, so a reader holding an old version
is never told "unchanged" about the new core's picture.

**Files:**
- Modify: `packages/native/src/host/engine/SnapshotRegistry.hpp`
- Modify: `packages/native/src/host/engine/SnapshotRegistry.cpp`
- Modify: `packages/native/test/engine-graph/EngineGraph.test.cpp`

- [ ] **Step 1: Write the failing tests.** In `EngineGraph.test.cpp`, insert immediately before
  `TEST_CASE("a full snapshot pool refuses the build, and the core it built is dropped"`:

```cpp
// A core with a framebuffer and nothing else: a case publishes its frames by hand.
class FrameCore final : public SystemBase {
public:
    explicit FrameCore(SystemId id) : SystemBase(id), frames_(4, 2) {}
    void onActivate(double) override {}
    void onSampleRateChanged(double) override {}
    FrameBufferTriple* framebuffer() override { return &frames_; }
    void publishFrame() { frames_.publish(); }

private:
    FrameBufferTriple frames_;
};

TEST_CASE("the registry copies a core frame only when the core published a new one", "[engine-graph][systems]") {
    SnapshotRegistry registry;
    FrameCore core(7);
    REQUIRE(registry.claim(7, core));
    registry.publishSystem(core, 64, kRate);
    CHECK_FALSE(registry.readFrame(7).published);  // the core has drawn nothing, so nothing was copied
    core.publishFrame();
    registry.publishSystem(core, 64, kRate);
    const SnapshotRegistry::Frame first = registry.readFrame(7);
    REQUIRE(first.published);
    CHECK(first.version != 0);
    CHECK(first.data.size() == 4u * 2u * 4u);

    // Blocks with no new core frame leave the owned copy, and its version, where they were.
    for (int i = 0; i < 3; ++i) registry.publishSystem(core, 64, kRate);
    const SnapshotRegistry::Frame still = registry.readFrameIfChanged(7, first.version);
    CHECK(still.published);
    CHECK(still.unchanged);
    CHECK(still.data.empty());
    CHECK(still.version == first.version);

    // A new core frame moves it, and version 0 always copies.
    core.publishFrame();
    registry.publishSystem(core, 64, kRate);
    const SnapshotRegistry::Frame next = registry.readFrameIfChanged(7, first.version);
    CHECK_FALSE(next.unchanged);
    CHECK(next.version > first.version);
    CHECK(next.data.size() == 4u * 2u * 4u);
    CHECK(registry.readFrameIfChanged(7, 0).data.size() == 4u * 2u * 4u);
    registry.release(7);
}

TEST_CASE("a system rebuilt under the same id continues its frame versions past the old core's",
          "[engine-graph][systems]") {
    // A rebuild releases the slot and claims a new one for the same id, and a new owned triple counting from 0 again
    // would let a reader holding the old core's version be told "unchanged" about the new core's picture.
    SnapshotRegistry registry;
    auto old = std::make_unique<FrameCore>(7);
    REQUIRE(registry.claim(7, *old));
    for (int i = 0; i < 20; ++i) {
        old->publishFrame();
        registry.publishSystem(*old, 64, kRate);
    }
    const SnapshotRegistry::Frame before = registry.readFrame(7);
    REQUIRE(before.published);
    registry.release(7);
    old.reset();

    FrameCore rebuilt(7);
    REQUIRE(registry.claim(7, rebuilt));
    // Claimed but not yet rendered: no pixels, so no version a caller could hold.
    const SnapshotRegistry::Frame cold = registry.readFrame(7);
    CHECK_FALSE(cold.published);
    CHECK(cold.version == 0);
    rebuilt.publishFrame();
    registry.publishSystem(rebuilt, 64, kRate);
    const SnapshotRegistry::Frame after = registry.readFrameIfChanged(7, before.version);
    CHECK(after.published);
    CHECK_FALSE(after.unchanged);
    CHECK(after.data.size() == 4u * 2u * 4u);
    CHECK(after.version > before.version);
    registry.release(7);
}
```

- [ ] **Step 2: Run them and see them fail.**
  Run: `cmake --build build --target retroplug-engine-graph-test -j$(nproc)`
  Expected: FAIL to compile (`SnapshotRegistry::Frame` has no `version`/`unchanged`, no `readFrameIfChanged`).

- [ ] **Step 3: Implement it in the header.** In `SnapshotRegistry.hpp`:
  1. In `struct Frame`, after `bool                      published = false;` add:

```cpp
        std::uint64_t             version = 0;        // the owned frame's publish sequence; 0 with no pixels
        bool                      unchanged = false;  // readFrameIfChanged: still the version asked about, no data
```

  2. After `Frame readFrame(SystemId id);` add:

```cpp
    // readFrame, minus the copy when the frame is still the one at `sinceVersion` (unchanged = true). 0 always copies.
    Frame readFrameIfChanged(SystemId id, std::uint64_t sinceVersion);
```

  3. In `struct Slot`, after `std::unique_ptr<FrameBufferTriple>    frame;` add:
     `        std::uint64_t                         coreFrameVersion = 0; // the core frame last copied into frame`
  4. After the closing `};` of `struct Slot`, add:
     `    void retireFrame(Slot& s);   // drop the slot's owned frame, retiring its versions (nextFrameSeq_)`
  5. After `std::array<Slot, kMaxSlots> slots_;` add:

```cpp
    // Where the next owned frame triple's versions start: above every version a dropped one handed out. A rebuilt
    // system keeps its id, so a reader holding an old version must never see it again from the new core.
    std::uint64_t               nextFrameSeq_ = 0;  // control thread
```

- [ ] **Step 4: Implement it in the source.** In `SnapshotRegistry.cpp`:
  1. Add `#include <algorithm>` before `#include <cstdio>`.
  2. After the `findFree()` function, add:

```cpp
// Drop a slot's owned frame triple, first moving nextFrameSeq_ past every version it handed out (the next even value
// above its current one), so the triple that replaces it for the same id continues the sequence.
void SnapshotRegistry::retireFrame(Slot& s) {
    if (s.frame) nextFrameSeq_ = std::max(nextFrameSeq_, (s.frame->version() | 1) + 1);
    s.frame.reset();
}
```

  3. In `claim`, replace `    s->frame.reset();` (the one in the "Reset the slot" block) with `    retireFrame(*s);`,
     add `    s->coreFrameVersion = 0;   // a reused slot: the new core's first published frame must be copied` after
     `    s->sampleAccum = 0;` in that block, and replace
     `s->frame = std::make_unique<FrameBufferTriple>(s->width, s->height);` with
     `s->frame = std::make_unique<FrameBufferTriple>(s->width, s->height, nextFrameSeq_);`.
  4. In `publishSystem`, replace the comment line `// Frame every block (cheap): copy the core's latest published frame into the owned triple.`
     and the `if (s->frame) { ... }` block under it with:

```cpp
    // Frame: copy the core's latest published frame into the owned triple, only when the core has published a new
    // one since the last copy. The core's triple is written on this same thread, so its version is stable here; a
    // still screen (most blocks, for a tracker) costs no copy and leaves the owned version alone, which is what lets
    // the UI skip its own copy and redraw.
    if (s->frame) {
        if (FrameBufferTriple* fb = system.framebuffer()) {
            const std::uint64_t v = fb->version();
            if (v != 0 && v != s->coreFrameVersion) {
                const std::uint32_t px = s->width * s->height;
                if (fb->readInto(s->frame->writeSlot(), px)) {
                    s->frame->publish();
                    s->coreFrameVersion = v;
                }
            }
        }
    }
```

  5. Replace the whole `SnapshotRegistry::Frame SnapshotRegistry::readFrame(SystemId id) { ... }` function with:

```cpp
SnapshotRegistry::Frame SnapshotRegistry::readFrame(SystemId id) {
    return readFrameIfChanged(id, 0);
}

SnapshotRegistry::Frame SnapshotRegistry::readFrameIfChanged(SystemId id, std::uint64_t sinceVersion) {
    Frame out;
    Slot* s = find(id);
    if (!s || !s->frame) return out;   // unknown, or no framebuffer: width 0
    out.width = s->width;
    out.height = s->height;
    // The version is read BEFORE the copy: if a publish lands mid-copy the caller holds the older version and copies
    // again next time, never a stale frame reported as current.
    out.version = s->frame->version();
    if (sinceVersion != 0 && out.version == sinceVersion) {
        out.published = true;
        out.unchanged = true;
        return out;
    }
    const std::size_t px = static_cast<std::size_t>(s->width) * s->height;
    std::vector<std::uint32_t> tmp(px);
    out.published = s->frame->readInto(tmp.data(), static_cast<std::uint32_t>(px));
    if (!out.published) out.version = 0;   // no pixels, so no version a caller could store
    if (out.published) {
        const auto* p = reinterpret_cast<const std::uint8_t*>(tmp.data());
        out.data.assign(p, p + px * 4);
    }
    return out;
}
```

  6. In `release`, replace `    s->frame.reset();` with `    retireFrame(*s);`.

- [ ] **Step 5: Run them and see them pass.**
  Run: `cmake --build build --target retroplug-engine-graph-test -j$(nproc) && build/bin/retroplug-engine-graph-test "[systems]"`
  Expected: PASS, the two new cases among them.
  Run: `pnpm test:native app-frame` Expected: PASS (the existing `getFrame` case: the first frame is still copied).

- [ ] **Step 6: Commit.**

```bash
git add packages/native/src/host/engine/SnapshotRegistry.hpp packages/native/src/host/engine/SnapshotRegistry.cpp \
  packages/native/test/engine-graph/EngineGraph.test.cpp
git commit -m "perf(engine): the snapshot registry copies a core frame only when it changed" \
  -m "A system rebuilt under the same id continues the owned frame versions past the old core's."
```

---

### Task 5: `getFrameIfChanged` through the Engine, the RPC and the TS backends

**Files:**
- Modify: `packages/native/src/host/engine/Engine.hpp`, `packages/native/src/host/engine/Engine.cpp`
- Modify: `packages/native/src/host/rpc/BackendTypes.hpp`
- Modify: `packages/native/src/host/rpc/EngineRpcService.hpp`, `packages/native/src/host/rpc/EngineRpcService.cpp`
- Modify: `packages/native/src/host/rpc/BackendRpcRegistration.hpp`
- Modify: `packages/retroplug/src/backend.ts`, `packages/retroplug/src/realBackend.ts`
- Modify: `packages/retroplug/testing/mockBackend.ts`, `packages/retroplug/cli/sdk-types.d.ts`
- Modify: `packages/retroplug/test-native/app-frame.test.ts`

- [ ] **Step 1: Write the failing test.** Append to `packages/retroplug/test-native/app-frame.test.ts`:

```ts
// The display poll's change token. A tile asks every UI tick; when the core has published nothing since the version
// it holds, the answer carries no pixels (no frame copy, and the tile skips its redraw). The moment the core publishes
// again the version moves and the pixels come back.
test("getFrameIfChanged sends pixels only when the core has published a new frame", () => {
  const be = createRealBackend();
  const project = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  const audio = createAudioDriver();
  const id = project.systems.loadEmbedded("mgb")!;

  audio.renderAudio(500);
  const first = be.getFrameIfChanged(id, 0);
  expect(first!.published).toBeTruthy();
  expect(first!.unchanged).toBeFalsy();
  expect(first!.pixels.length).toBe(160 * 144 * 4);
  const v = first!.version!;
  expect(v > 0).toBeTruthy();

  // Nothing ran since: unchanged, no pixels, however often it is asked.
  for (let i = 0; i < 3; i++) {
    const again = be.getFrameIfChanged(id, v);
    expect(again!.published).toBeTruthy();
    expect(again!.unchanged).toBeTruthy();
    expect(again!.pixels.length).toBe(0);
    expect(again!.version).toBe(v);
  }

  // The core renders more vblanks: a new version, with pixels.
  audio.renderAudio(100);
  const next = be.getFrameIfChanged(id, v);
  expect(next!.unchanged).toBeFalsy();
  expect(next!.version! > v).toBeTruthy();
  expect(next!.pixels.length).toBe(160 * 144 * 4);

  // Asking with 0 always copies (what getFrame does), and getFrame carries the version too.
  expect(be.getFrameIfChanged(id, 0)!.pixels.length).toBe(160 * 144 * 4);
  expect(be.getFrame(id)!.version).toBe(next!.version);
  expect(be.getFrameIfChanged(999999, 0)).toBe(null);
  project.systems.removeSystem(id);
});
```

- [ ] **Step 2: Run it and see it fail.**
  Run: `pnpm test:native app-frame`
  Expected: FAIL (the bundle does not build: `getFrameIfChanged` does not exist on the backend).

- [ ] **Step 3: The Engine.** In `Engine.hpp`, in `struct EngineFrame`, after `bool                      published = false;` add:

```cpp
    std::uint64_t             version = 0;        // the registry frame's publish sequence (SnapshotRegistry::Frame)
    bool                      unchanged = false;  // getFrameIfChanged: still the version asked about, no data
```

  and after `EngineFrame getFrame(SystemId id);` add:

```cpp
    // getFrame without the copy when the frame is still the one at `sinceVersion` (unchanged = true); 0 always copies.
    EngineFrame getFrameIfChanged(SystemId id, std::uint64_t sinceVersion);
```

  In `Engine.cpp`, replace the whole `EngineFrame Engine::getFrame(SystemId id) { ... }` function (take its exact text
  from the file; its comment has an em dash you must not retype) with:

```cpp
EngineFrame Engine::getFrame(SystemId id) {
    return getFrameIfChanged(id, 0);
}

EngineFrame Engine::getFrameIfChanged(SystemId id, std::uint64_t sinceVersion) {
    // The owned frame copy, by id: no findSystem, no live-core deref. width/height are 0 (published false) for an
    // unknown system; set with published false for a claimed core that has not rendered.
    SnapshotRegistry::Frame f = registry_.readFrameIfChanged(id, sinceVersion);
    EngineFrame out;
    out.width = f.width;
    out.height = f.height;
    out.published = f.published;
    out.version = f.version;
    out.unchanged = f.unchanged;
    out.data = std::move(f.data);   // raw XRGB8888, the Canvas's native format
    return out;
}
```

- [ ] **Step 4: The RPC.** In `BackendTypes.hpp`, replace
  `struct RpcFrame { std::uint32_t width; std::uint32_t height; bool published; rfl::Bytestring data; };` with:

```cpp
// `version` changes whenever a new frame is published (a JS-safe double: it counts up by 2 per frame, so 2^53 is never
// reached). getFrameIfChanged sets `unchanged` and sends no `data` while it still matches the version asked about.
struct RpcFrame {
    std::uint32_t   width;
    std::uint32_t   height;
    bool            published;
    double          version;
    bool            unchanged;
    rfl::Bytestring data;
};
```

  In `EngineRpcService.hpp`, after `RpcFrame getFrame(std::uint32_t id);` add
  `    RpcFrame getFrameIfChanged(std::uint32_t id, double sinceVersion);`.
  In `EngineRpcService.cpp`, replace the whole `RpcFrame EngineRpcService::getFrame(std::uint32_t id) { ... }` function
  (leave the comment above it as it is) with:

```cpp
RpcFrame EngineRpcService::getFrame(std::uint32_t id) {
    return getFrameIfChanged(id, 0);
}

// The display poll: a tile asks every UI frame, but a tracker's screen is mostly still, so the common answer is
// "unchanged": no frame copy, no wire bytes and no canvas redraw on the TS side. A `sinceVersion` that is not a version
// in [1, 2^53) asks for the pixels.
RpcFrame EngineRpcService::getFrameIfChanged(std::uint32_t id, double sinceVersion) {
    const std::uint64_t since = sinceVersion >= 1.0 && sinceVersion < 9007199254740992.0
                                    ? static_cast<std::uint64_t>(sinceVersion)
                                    : 0;
    const EngineFrame f = engine_.getFrameIfChanged(id, since);
    RpcFrame out;
    out.width = f.width;
    out.height = f.height;
    out.published = f.published;
    out.version = static_cast<double>(f.version);
    out.unchanged = f.unchanged;
    if (f.published) {
        const auto* p = reinterpret_cast<const std::byte*>(f.data.data());
        out.data.assign(p, p + f.data.size());
    }
    return out;
}
```

  In `BackendRpcRegistration.hpp`, after `    s.template addMethod<&EngineRpcService::getFrame>(e);` add
  `    s.template addMethod<&EngineRpcService::getFrameIfChanged>(e);` and change the emulator group's count in its
  comment from `input (20) ---` to `input (21) ---`.

- [ ] **Step 5: The TS backends.** In `packages/retroplug/src/backend.ts`:
  1. After `getFrame(id: number): FrameData | null;` in `interface Backend` add:

```ts
  /** `getFrame` for a display poll: while the frame is still the one at `sinceVersion` (a previous result's
   *  `version`) it answers `unchanged: true` and no pixels instead of copying the same frame again. 0 always copies. */
  getFrameIfChanged(id: number, sinceVersion: number): FrameData | null;
```

  2. In `type EmulatorBackend`, replace `| "writeSram" | "getFrame"` with `| "writeSram" | "getFrame" | "getFrameIfChanged"`.
  3. In `interface FrameData`, after `pixels: Uint8Array;` add:

```ts
  /** Changes whenever a new frame is published; pass it back to getFrameIfChanged. */
  version?: number;
  /** getFrameIfChanged only: the frame is still the one at the version asked about (`pixels` empty). */
  unchanged?: boolean;
```

  In `packages/retroplug/cli/sdk-types.d.ts`, `interface FrameData`, add after `pixels: Uint8Array;`:

```ts
  /** Changes whenever a new frame is published. */
  version?: number;
  /** The frame is still the one at the version a display poll asked about (`pixels` empty). */
  unchanged?: boolean;
```

  (`cli/sdkSurfaceCheck.ts`'s `_FrameData` holds the two declarations exactly equal. The SDK's `Backend` does not gain
  `getFrameIfChanged`: the display poll is the UI's.)
  In `packages/retroplug/src/realBackend.ts`, insert before the doc comment
  `/** The emulator lifecycle / live params / input / snapshot-reads facet. Throws if no RPC surface is bound. */`:

```ts
/** RpcFrame as it crosses the wire (BackendTypes.hpp). */
type RpcFrameWire = {
  width: number;
  height: number;
  published: boolean;
  version?: number;
  unchanged?: boolean;
  data?: Uint8Array;
};

function toFrame(r: RpcFrameWire | null): FrameData | null {
  if (r == null || r.width === 0) return null; // no such system, or no framebuffer
  return {
    width: r.width,
    height: r.height,
    published: r.published,
    pixels: r.data ?? new Uint8Array(0),
    version: r.version,
    unchanged: r.unchanged,
  };
}

```

  and replace the `getFrame: (id): FrameData | null => { ... },` member of `createEmulatorClient` with:

```ts
    getFrame: (id): FrameData | null => toFrame(call("getFrame", id) as RpcFrameWire | null),
    getFrameIfChanged: (id, sinceVersion): FrameData | null =>
      toFrame(call("getFrameIfChanged", id, sinceVersion) as RpcFrameWire | null),
```

  In `packages/retroplug/testing/mockBackend.ts`, after the `getFrame` method add:

```ts
  getFrameIfChanged(id: number, _sinceVersion: number): FrameData | null {
    this.log.push("getFrameIfChanged");
    if (!this.systems.has(id)) return null;
    return { width: 160, height: 144, published: false, pixels: new Uint8Array(0), version: 0 };
  }
```

- [ ] **Step 6: Run it and see it pass.**
  Run: `pnpm test:native app-frame` Expected: PASS (2 tests).
  Run: `pnpm typecheck` Expected: exit 0.
  Run: `cmake --build build --target retroplug-engine-graph-test -j$(nproc) && build/bin/retroplug-engine-graph-test "[engine-graph]"`
  Expected: PASS (the RPC registration compiles and the facet cases hold).

- [ ] **Step 7: Commit.**

```bash
git add packages/native/src/host/engine/Engine.hpp packages/native/src/host/engine/Engine.cpp \
  packages/native/src/host/rpc/BackendTypes.hpp packages/native/src/host/rpc/EngineRpcService.hpp \
  packages/native/src/host/rpc/EngineRpcService.cpp packages/native/src/host/rpc/BackendRpcRegistration.hpp \
  packages/retroplug/src/backend.ts packages/retroplug/src/realBackend.ts packages/retroplug/testing/mockBackend.ts \
  packages/retroplug/cli/sdk-types.d.ts packages/retroplug/test-native/app-frame.test.ts
git commit -m "feat(engine): getFrameIfChanged answers 'unchanged' with no pixels for a frame already shown"
```

---

### Task 6: The emulator tile redraws only a new frame

**Files:**
- Modify: `packages/retroplug/ui/screens/grid/EmulatorTile.tsx`
- Modify: `packages/retroplug/test-ui/grid.test.ts`
- Modify: `packages/native/plugin/PluginUI.cpp` (a comment)
- Modify: `spec/02-native-host.md`, `spec/03-ts-layer.md`, `docs/sdl-standalone.md`

- [ ] **Step 1: Add the guards to the UI test.** These pass before the change (every poll copies today); they hold
  that the version gate never leaves a tile blank. In `packages/retroplug/test-ui/grid.test.ts`:
  1. After `expect(regionVaried(ui.snapshot(), ui.findByTestId("tile-0")!)).toBeTruthy();` (the first one) add:

```ts
  // More UI ticks with the core still: each poll answers "unchanged" and the canvas keeps the frame it drew.
  ui.pump(10);
  expect(regionVaried(ui.snapshot(), ui.findByTestId("tile-0")!)).toBeTruthy();
```

  2. After `expect(ui.findByTestId("tile-1") != null).toBeTruthy();` add:

```ts
  // The menu swapped tile 0's EmulatorTile out and back, so its canvas is a new one, and the core has not run since (a
  // pump runs the UI, not the core): the tile asks from version 0 and shows the frame the registry already holds.
  expect(regionVaried(ui.snapshot(), ui.findByTestId("tile-0")!)).toBeTruthy();
```

  Run: `pnpm test:ui grid` Expected: PASS (before the change).

- [ ] **Step 2: Implement the gate.** In `EmulatorTile.tsx`:
  1. Replace the two header comment lines that start `// On every "frame" render tick it pulls the system's framebuffer`
     and `// so no async drop-frame guard) and pushes it into the Canvas` with:

```tsx
// On every "frame" render tick it asks for the system's framebuffer if it changed (backend.getFrameIfChanged:
// synchronous, so no async drop-frame guard) and pushes a new one into the Canvas via setBuffer. Clicking the
```

  2. Replace the whole `useNativeEvent("frame", () => { ... });` call with:

```tsx
  // The version of the frame the canvas holds. Most UI ticks the core has published nothing new (a tracker's screen
  // sits still between edits), and then getFrameIfChanged sends no pixels and the canvas is not touched: no copy, no
  // invalidate, no rescale of the whole tile. Only a remount gives the tile a blank canvas, and a canvas this tile has
  // not drawn into asks from version 0, so it gets the frame whatever the last canvas showed.
  const shownVersion = useRef(0);
  const shownCanvas = useRef<CanvasHandle | null>(null);
  useNativeEvent("frame", () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas !== shownCanvas.current) shownVersion.current = 0;
    const frame = backend.getFrameIfChanged(systemId, shownVersion.current);
    if (!frame || !frame.published || frame.unchanged) return;
    // .slice().buffer: the pixels may be a subarray view of the RPC wire buffer; copy to a fresh
    // ArrayBuffer of exactly the frame bytes (setBuffer wants a whole-buffer object).
    canvas.setBuffer(frame.pixels.slice().buffer, frame.width, frame.height);
    shownVersion.current = frame.version ?? 0;
    shownCanvas.current = canvas;
  });
```

  In `packages/native/plugin/PluginUI.cpp`, replace `// drives EmulatorTile's getFrame` with
  `// drives EmulatorTile's getFrameIfChanged`.

- [ ] **Step 3: Docs.** In `spec/02-native-host.md`, after the table row that starts `| `getFrame` | `(uint32 id) → RpcFrame` |` add:

```markdown
| `getFrameIfChanged` | `(uint32 id, double sinceVersion) → RpcFrame` | `getFrame` for a display poll: `unchanged` and no `data` while the registry frame is still at `sinceVersion` (0 = always copy). `version` moves on each new frame and never repeats for an id, a rebuild under the same id included, and the registry copies a core frame only when the core published one (`FrameBufferTriple::version()`) |
```

  In `spec/03-ts-layer.md`:
  1. In the `| **Live reads** |` row, replace `` `getFrame(id)` | Pull `` with
     `` `getFrame(id)` · `getFrameIfChanged(id, sinceVersion)` | Pull ``.
  2. Replace the three lines that start `- [`EmulatorTile.tsx`](../packages/retroplug/ui/screens/grid/EmulatorTile.tsx) pulls `backend.getFrame(systemId)` on`
     through `([EmulatorTile.tsx:50](../packages/retroplug/ui/screens/grid/EmulatorTile.tsx#L50)). Click → `setFocus`; an unfocused`
     with (check the `#L` number against the `useNativeEvent("frame"` line of the edited file and use that line):

```markdown
- [`EmulatorTile.tsx`](../packages/retroplug/ui/screens/grid/EmulatorTile.tsx) asks
  `backend.getFrameIfChanged(systemId, shownVersion)` on each native `"frame"` event and blits only a new frame into an
  LVGL `Canvas` via `setBuffer`; a canvas it has not drawn into (a remount) asks from version 0
  ([EmulatorTile.tsx:70](../packages/retroplug/ui/screens/grid/EmulatorTile.tsx#L70)). Click → `setFocus`; an
  unfocused
```

  (then rewrap the rest of that bullet's paragraph so no line passes 120 columns).

  In `docs/sdl-standalone.md`, "Performance notes", replace `every block (a framebuffer copy)` with
  `every block (a framebuffer copy, made only when the core published a new frame)`.

- [ ] **Step 4: Run it.**
  Run: `pnpm test:ui grid` Expected: PASS.
  Run: `pnpm typecheck` Expected: exit 0.
  Run: `node tools/check-doc-links.mjs` Expected: exit 0.
  Run (background, with a notification): `pnpm test:ui` Expected: exit 0 (every tile-drawing case on the new path).

- [ ] **Step 5: Commit.**

```bash
git add packages/retroplug/ui/screens/grid/EmulatorTile.tsx packages/retroplug/test-ui/grid.test.ts \
  packages/native/plugin/PluginUI.cpp spec/02-native-host.md spec/03-ts-layer.md docs/sdl-standalone.md
git commit -m "perf(ui): an emulator tile redraws only when its core published a new frame"
```

---

### Task 7: The muOS launcher renders ahead and holds muOS out of idle

`--render-ahead` is `AudioHost`'s already; only the launcher's flags were missing. `--perf-defaults` is added by
Task 12, not here.

**Files:**
- Modify: `packaging/muos/RetroPlug/mux_launch.sh`
- Modify: `packages/native/sdl/main.cpp`, `packages/native/sdl/app.hpp` (comments)
- Modify: `docs/sdl-standalone.md`
- Modify: `spec/07-remaining-work.md`

- [ ] **Step 1: The launcher.** In `mux_launch.sh`, replace everything from the line
  `# The compiled-in default audio block size is 512 frames (low latency, for desktops). The Cortex-A53 handheld` to the
  end of the file with:

```sh
# Render ahead of the device instead of inside its callback. muOS's PipeWire runs a fixed 256-frame quantum
# (default.clock.lock-quantum), and an emulator block rendered inside that callback overruns its 5.8 ms deadline: a
# 4096-frame block overran ~14 cycles at a time and the stream fell to ~30k frames/s with no underflow ever reported.
# With --render-ahead a render thread keeps a RING_FRAMES ring topped up in BLOCK_SIZE blocks and the callback only
# copies out of it, so a slow block is absorbed by what is queued (~64-85 ms of audio). --block-size WINS over the
# `audio` section's block for this run (a Settings > Audio block pick is saved but not used while the launcher passes
# it); render-ahead has no saved counterpart.
BLOCK_SIZE=1024
RING_FRAMES=4096

# Log to the app folder (writable, on the SD card) so a launch can be diagnosed over SSH. The app runs in the
# background so this shell can hold muOS out of idle for as long as it lives (below).
./retroplug-sdl --width 640 --height 480 --block-size "$BLOCK_SIZE" --render-ahead "$RING_FRAMES" \
	>"$APP_DIR/retroplug.log" 2>&1 &
RP_PID=$!
# A signal to this shell alone (not the app's process group) stops the app too, so it is never orphaned; the loop below
# then sees it gone and cleans up.
trap 'kill "$RP_PID" 2>/dev/null' TERM HUP INT

# Keep muOS from treating hands-free playback as an idle device. muhotkey keeps running under apps, and after
# settings/power/idle_display seconds (120 by default) without a button press it marks the device IDLE: it switches to
# the gov_idle governor (powersave by default, ~480 MHz, where the emulators do not keep up), and hotkey.sh's
# DISPLAY_IDLE mutes Master when idle_mute is on (the default). Idle sleep, when configured, suspends outright. Music
# made without touching the pad is the normal case here, so inhibit idle for the life of the process.
#   - system/idle_inhibit = 1 (display + sleep) is what muhotkey honours on this muOS. idle.sh rewrites it from its own
#     process watch list every 5 s, so re-assert it every second: muhotkey only needs to see the 1 on some of its polls,
#     since each one restarts the idle countdown.
#   - /run/muos/idle_game_inhibit + idle_sleep_inhibit hold a pid on newer muOS builds, which check that the pid is
#     alive. Harmless on builds that don't read them.
# The loop ends with retroplug-sdl, so an app killed by muOS can't leave the device permanently awake.
echo "$RP_PID" >/run/muos/idle_game_inhibit 2>/dev/null
echo "$RP_PID" >/run/muos/idle_sleep_inhibit 2>/dev/null
while kill -0 "$RP_PID" 2>/dev/null; do
	SET_VAR "system" "idle_inhibit" 1
	sleep 1
done
wait "$RP_PID"
RP_RC=$?
rm -f /run/muos/idle_game_inhibit /run/muos/idle_sleep_inhibit
SET_VAR "system" "idle_inhibit" 0
exit "$RP_RC"
```

- [ ] **Step 2: Check it parses.**
  Run: `sh -n packaging/muos/RetroPlug/mux_launch.sh && echo ok` Expected: `ok`.
  Run: `grep -n "render-ahead" packaging/muos/RetroPlug/mux_launch.sh` Expected: the launch line.

- [ ] **Step 3: The comments that named 4096.** In `packages/native/sdl/main.cpp`, replace
  `(the muOS launcher uses 4096)` with `(the muOS launcher uses 1024, with --render-ahead 4096)` and rewrap that comment
  block to 120 columns. In `packages/native/sdl/app.hpp`, replace the two lines
  `    int    reqBlockSize  = 512;    // low-latency default; a low-power device passes a bigger buffer, e.g. 4096, so the`
  and the continuation `                                   // audio callback keeps its deadline (`audio`'s block, or --block-size for one run)` with:

```cpp
    int    reqBlockSize  = 512;    // low-latency default; a low-power device passes a bigger buffer (the muOS launcher:
                                   // 1024, with a render-ahead ring) so the audio callback keeps its deadline
                                   // (`audio`'s block, or --block-size for one run)
```

- [ ] **Step 4: Docs.** In `docs/sdl-standalone.md`, replace the sentences from `The muOS launcher passes `--block-size 4096`, which WINS over the saved `audio` block for that`
  through `the Settings row says so ("This run: block 4096").` with:

```markdown
The muOS launcher passes `--block-size 1024 --render-ahead 4096` (muOS's PipeWire locks a 256-frame quantum, so blocks
are rendered ahead into a ring and the callback only copies), and the block WINS over the saved `audio` block for that
run (E12): a Settings > Audio block pick on the handheld is saved but not used while the launcher passes the flag, and
the Settings row says so ("This run: block 1024"). The launcher also holds muOS out of idle for the life of the process
(idle would drop the CPU to 480 MHz and mute Master after 120 s without input), exits with the app's status and never
leaves the app running behind it.
```

  (keep the sentence that follows, `Its `SDL_AUDIODRIVER=alsa` is moot for audio.`, and rewrap the paragraph to 120
  columns). In `spec/07-remaining-work.md`, the launcher half of "The handheld-perf rebase and the muOS run" is done
  and the device run remains: replace its checklist line
  `- [ ] [The handheld-perf rebase and the muOS run](#the-handheld-perf-rebase-and-the-muos-run)` with
  `- [ ] [The handheld device run](#the-handheld-device-run)`, and replace that entry (its heading and its paragraph,
  up to the next `###`) with:

```markdown
### The handheld device run

The muOS run that proves the launcher on the device: render-ahead (`--block-size 1024 --render-ahead 4096`) at the
quantum the server locks and the idle inhibit, judged on the load, ~48k frames/s and 0 underruns, with the PortAudio
[PipeWire] line confirmed. The bar is [handheld-perf-design.md](../docs/handheld-perf-design.md) section 7.
```

- [ ] **Step 5: Check and build.**
  Run: `node tools/check-doc-links.mjs` Expected: exit 0.
  Run: `cmake --build build --target retroplug-sdl -j$(nproc)` Expected: exit 0 (comments only).

- [ ] **Step 6: Commit.**

```bash
git add packaging/muos/RetroPlug/mux_launch.sh packages/native/sdl/main.cpp packages/native/sdl/app.hpp \
  docs/sdl-standalone.md spec/07-remaining-work.md
git commit -m "fix(muos): render ahead of PipeWire's locked quantum and keep the device out of idle"
```

---

### Task 8: The cross-build: gcc-13, and qemu-user for the target-built MicroQuickJS tools

gcc-12's aarch64 optimiser miscompiles reflect-cpp's settings parse once a node's settings struct reaches 18 fields
(a segfault at the first `setGraph` at -O2/-O3; -O1 and gcc-13 are fine), and MicroQuickJS's table generators, `mqjs`
and `retroplug-mqjs-run` are built for the target and run at build time, which a cross-build can only do under an
emulator. A native build passes no emulator and is unchanged.

**Files:**
- Modify (whole file): `cmake/toolchains/aarch64-cortex-a53.cmake`
- Modify: `cmake/mquickjs-table.cmake`, `cmake/mquickjs.cmake`, `cmake/packages.cmake`
- Modify: `packages/retroplug/scripts/build-device-pack.mjs`
- Modify: `docs/arm64-cross-build.md`

- [ ] **Step 1: See the cross build fail, if this container can cross-build.** Run:
  `command -v aarch64-linux-gnu-g++-13 aarch64-linux-gnu-g++-12 qemu-aarch64-static; ls .arm64/sysroot/usr/include/SDL2/SDL.h`
  If `.arm64` is missing, link the old worktree's sysroot (gitignored): `ln -s /workspaces/handheld-perf/.arm64 .arm64`.
  If gcc-12's cross compiler is present, run `tools/arm-build.sh retroplug-sdl` (background, with a notification).
  Expected: FAIL when a target-built MicroQuickJS tool is run (`Exec format error` from `mqjs_stdlib` or a table
  command). If no cross compiler is installed, note "cross toolchain absent" for the report and go on: Task 15 runs the
  cross build.

- [ ] **Step 2: The toolchain.** Replace the whole of `cmake/toolchains/aarch64-cortex-a53.cmake` with:

```cmake
# Cross-compile toolchain: x86_64 host -> aarch64 (Cortex-A53), matching the CI handheld-arm64 /
# profile-host-arm64 jobs (glibc 2.35 sysroot, gcc-13, -mcpu=cortex-a53, MI_NO_OPT_ARCH). Lets the
# dev container build device binaries at NATIVE x86 speed instead of round-tripping through CI. The
# glibc-2.35 sysroot (<= the device's 2.38 ceiling) is assembled by tools/arm-sysroot.sh into .arm64/sysroot.
#
# Build-time tools run on the HOST (x86): tjsc (pass -DTJSC_EXECUTABLE=<host tjsc>), rgbasm/rgblink, and
# node/esbuild for the UI/CP bundles. Only the emitted code is aarch64, with one exception: MicroQuickJS's table
# generators, mqjs and the pack runner are built for the target and run under qemu-user (CMAKE_CROSSCOMPILING_EMULATOR
# below), so qemu-aarch64-static is a build requirement. Configure with:
#   tools/arm-build.sh [target]         # wraps the cmake invocation below
# or directly:
#   cmake -S . -B build-arm -G Ninja -DCMAKE_TOOLCHAIN_FILE=cmake/toolchains/aarch64-cortex-a53.cmake \
#         -DMI_NO_OPT_ARCH=ON -DTJSC_EXECUTABLE=$PWD/build/dpfjs/deps/lv_binding_js/deps/txiki/tjsc
set(CMAKE_SYSTEM_NAME Linux)
set(CMAKE_SYSTEM_PROCESSOR aarch64)

# gcc-13, as the CI arm64 jobs (ubuntu-24.04) build with. Not gcc-12: its aarch64 optimiser miscompiles reflect-cpp's
# settings parse once a node's settings struct reaches 18 fields: at -O2/-O3 the parse stores through a garbage field
# pointer and segfaults at the first setGraph, while -O1 and gcc-13 are fine. GCC 11 can't compile txiki's `ada` at all
# (constexpr std::string needs GCC 12+).
set(_rp_gcc_major 13)
set(CMAKE_C_COMPILER   aarch64-linux-gnu-gcc-${_rp_gcc_major})
set(CMAKE_CXX_COMPILER aarch64-linux-gnu-g++-${_rp_gcc_major})

get_filename_component(_rp_sysroot "${CMAKE_CURRENT_LIST_DIR}/../../.arm64/sysroot" ABSOLUTE)
if(NOT EXISTS "${_rp_sysroot}/usr/include/SDL2/SDL.h")
    message(FATAL_ERROR "arm64 sysroot missing at ${_rp_sysroot}: run tools/arm-sysroot.sh first")
endif()
set(CMAKE_SYSROOT "${_rp_sysroot}")
set(CMAKE_FIND_ROOT_PATH "${_rp_sysroot}")
# Host-built tools (tjsc, rgbasm, pkg-config) come from the host; libs/headers/packages ONLY from the sysroot.
set(CMAKE_FIND_ROOT_PATH_MODE_PROGRAM NEVER)
set(CMAKE_FIND_ROOT_PATH_MODE_LIBRARY ONLY)
set(CMAKE_FIND_ROOT_PATH_MODE_INCLUDE ONLY)
set(CMAKE_FIND_ROOT_PATH_MODE_PACKAGE ONLY)

# Build tools compiled for the target and run during the build (MicroQuickJS's table generators, cmake/mquickjs.cmake,
# and mqjs and the pack runner, build-device-pack.mjs) run under qemu-user.
find_program(_rp_qemu NAMES qemu-aarch64-static qemu-aarch64 NO_CMAKE_FIND_ROOT_PATH)
if(NOT _rp_qemu)
    message(FATAL_ERROR "qemu-aarch64-static not found: the cross build runs its target-built MicroQuickJS tools under "
                        "it (apt-get install qemu-user-static)")
endif()
# They run against the cross toolchain's own target root (its loader, glibc and libstdc++), not the sysroot: they are
# linked against the cross compiler's libstdc++, which needs a newer glibc than the 2.35 sysroot carries. Only these
# build-time runs see it; what ships links against the sysroot.
set(CMAKE_CROSSCOMPILING_EMULATOR "${_rp_qemu};-L;/usr/aarch64-linux-gnu")

# Device tuning, identical to CI: the A53 in-order pipeline (esp. the emulator cores), and it fixes the
# ISA at ARMv8.0-A: no LSE atomics the Cortex-A53 lacks. Pair with -DMI_NO_OPT_ARCH=ON (mimalloc would
# otherwise emit LSE `casal` at its startup ctor -> SIGILL on the device).
string(APPEND CMAKE_C_FLAGS_INIT   " -mcpu=cortex-a53")
string(APPEND CMAKE_CXX_FLAGS_INIT " -mcpu=cortex-a53")

# Pin HEADER-driven glibc symbols to the sysroot's 2.35. Ubuntu's cross-gcc is `--with-sysroot=/`, so
# --sysroot does NOT relocate its built-in glibc header dir (/usr/aarch64-linux-gnu/include, the HOST
# distro's glibc 2.39). Left in the search path it leaks newer symbol versions (`__isoc23_*` etc.),
# directly AND through libstdc++'s #include_next chain (<cmath> -> <math.h>). A plain -isystem can't fix the
# include_next leak (the C++ dir must stay ahead of glibc). So drop ALL auto include dirs (-nostdinc
# -nostdinc++) and rebuild the search list explicitly, in order, WITHOUT the toolchain glibc dir: c++
# headers -> gcc builtins -> the sysroot glibc. include_next then falls through to the sysroot's 2.35.
#
# This does NOT reach a pure 2.35 floor: the toolchain's own static libstdc++ (built for this 24.04 host)
# needs arc4random@2.36, and fmod/fmodf get 2.38 version nodes at link, so the binary's floor is glibc 2.38.
# That's fine: the device IS glibc 2.38, and pinning the *headers* keeps the floor from drifting ABOVE 2.38
# if the host toolchain's glibc bumps. CI (native-arm gcc) stays the release path.
execute_process(COMMAND ${CMAKE_C_COMPILER} -print-file-name=include
    OUTPUT_VARIABLE _gcc_inc OUTPUT_STRIP_TRAILING_WHITESPACE)
set(_cxx "/usr/aarch64-linux-gnu/include/c++/${_rp_gcc_major}")   # the compiler's own C++ headers, not the first found
if(NOT IS_DIRECTORY "${_cxx}" OR NOT IS_DIRECTORY "${_gcc_inc}")
    message(FATAL_ERROR "cross toolchain include dirs not found (c++='${_cxx}', gcc='${_gcc_inc}'): is "
                        "g++-${_rp_gcc_major}-aarch64-linux-gnu installed?")
endif()
set(_rp_sys_inc "-isystem ${_rp_sysroot}/usr/include/aarch64-linux-gnu -isystem ${_rp_sysroot}/usr/include")
string(APPEND CMAKE_C_FLAGS_INIT   " -nostdinc -isystem ${_gcc_inc} ${_rp_sys_inc}")
string(APPEND CMAKE_CXX_FLAGS_INIT " -nostdinc -nostdinc++ -isystem ${_cxx} -isystem ${_cxx}/aarch64-linux-gnu -isystem ${_cxx}/backward -isystem ${_gcc_inc} ${_rp_sys_inc}")

# pkg-config resolves .pc files against the sysroot (SDL2/ALSA/dbus/curl/...) and prefixes -I/-L with it.
set(ENV{PKG_CONFIG_LIBDIR} "${_rp_sysroot}/usr/lib/aarch64-linux-gnu/pkgconfig:${_rp_sysroot}/usr/lib/pkgconfig:${_rp_sysroot}/usr/share/pkgconfig")
set(ENV{PKG_CONFIG_SYSROOT_DIR} "${_rp_sysroot}")
```

- [ ] **Step 3: The table script.** In `cmake/mquickjs-table.cmake`:
  1. Replace the file's first four comment lines (from `# cmake -DTOOL=<mqjs_stdlib> [-DARGS=<args>] -DOUTPUT=<file>`
     through `# half-written table behind.`) with:

```cmake
# cmake -DTOOL=<mqjs_stdlib> [-DARGS=<args>] [-DEMULATOR=<runner>] -DOUTPUT=<file> -P cmake/mquickjs-table.cmake: runs
# MicroQuickJS's stdlib build tool, which prints the table it builds on stdout, into OUTPUT (cmake/mquickjs.cmake's
# tables). A script rather than a shell redirect, so the command is the same on every generator and platform; a tool
# that fails leaves no half-written table behind. EMULATOR runs a cross-build's target-compiled tool.
```

  2. Replace the `execute_process(COMMAND "${CMAKE_COMMAND}" -E env "ASAN_OPTIONS=${_asan}" "${TOOL}" ${ARGS}` line with:

```cmake
# EMULATOR: a cross-build's runner for the target-compiled tool ("|"-joined, see cmake/mquickjs.cmake), else empty.
set(_emulator "")
if(EMULATOR)
    string(REPLACE "|" ";" _emulator "${EMULATOR}")
endif()
execute_process(COMMAND "${CMAKE_COMMAND}" -E env "ASAN_OPTIONS=${_asan}" ${_emulator} "${TOOL}" ${ARGS}
```

- [ ] **Step 4: The tables' commands.** In `cmake/mquickjs.cmake`:
  1. Before `# The host width's tables, which mqjs is compiled with.` add:

```cmake
# A cross-build runs these build tools, which are compiled for the target, through the toolchain's emulator (qemu-user
# for the aarch64 handheld, cmake/toolchains/aarch64-cortex-a53.cmake). Joined with "|": a list cannot cross a -D on a
# custom command's line. Empty on a native build.
string(REPLACE ";" "|" _mqjs_emulator "${CMAKE_CROSSCOMPILING_EMULATOR}")

```

  2. In the `add_custom_command(OUTPUT ${_mqjs_host_headers} ...)`, insert `"-DEMULATOR=${_mqjs_emulator}"` right after
     `COMMAND ${CMAKE_COMMAND}` in both COMMAND lines.
  3. In `function(retroplug_mquickjs_stdlib name)`, after `set(_tool ${name}-tool)` add
     `    string(REPLACE ";" "|" _emulator "${CMAKE_CROSSCOMPILING_EMULATOR}")  # as _mqjs_emulator above`, and in the
     per-width `add_custom_command(OUTPUT ${_headers} ...)`, insert `"-DEMULATOR=${_emulator}"` right after
     `COMMAND ${CMAKE_COMMAND}` in both COMMAND lines.

- [ ] **Step 5: The device script packs.** In `cmake/packages.cmake`, `function(retroplug_device_script_pack name)`,
  after `set(_pack retroplug-${name}-script-pack)` add:

```cmake
    # A cross-build runs the target-compiled mqjs and runner under the toolchain's emulator ("|"-joined, as
    # cmake/mquickjs.cmake passes it to its table script).
    set(_emulator_args "")
    if(CMAKE_CROSSCOMPILING_EMULATOR)
        string(REPLACE ";" "|" _emulator "${CMAKE_CROSSCOMPILING_EMULATOR}")
        set(_emulator_args --emulator "${_emulator}")
    endif()
```

  and replace `--runner "$<TARGET_FILE:retroplug-mqjs-run>" ${_types_under}` with
  `--runner "$<TARGET_FILE:retroplug-mqjs-run>" ${_types_under} ${_emulator_args}`.
  In `packages/retroplug/scripts/build-device-pack.mjs`:
  1. After the header line `//   --runner    the runner (default: RUNNER, else build/bin/retroplug-mqjs-run, the desktop build's target)` add
     `//   --emulator  a cross-build's runner for those two target-compiled tools, "|"-joined (qemu-aarch64-static|-L|<root>)`.
  2. In `parseArgs`, replace `"--types-under": "typesUnder" };` with `"--types-under": "typesUnder", "--emulator": "emulator" };`.
  3. In `usage`, append ` [--emulator <runner>]` inside both usage strings, after `[--types-under <prefix>]` in the
     first and after `[--runner <path>]` in the second (keep each source line within 120 columns).
  4. After the block that ends with
     ``fail(`no runner at ${RUNNER} (build the desktop build's \`retroplug-mqjs-run\` target, or pass --runner)`);`` and its `}` add:

```js
// A cross-build's mqjs and runner are compiled for the target, so they run under its emulator: the toolchain's
// CMAKE_CROSSCOMPILING_EMULATOR, "|"-joined (qemu-user and its arguments for the aarch64 handheld).
const EMULATOR = (args.emulator ?? "").split("|").filter((part) => part !== "");
const runTool = (tool, argv, opts) =>
  EMULATOR.length > 0
    ? spawnSync(EMULATOR[0], [...EMULATOR.slice(1), tool, ...argv], opts)
    : spawnSync(tool, argv, opts);
```

  5. Replace each of the five `spawnSync(RUNNER, ` and `spawnSync(MQJS, ` calls (the scenario run, `compile`, the
     transcript run, `layoutsOf`, `runPack`) with `runTool(RUNNER, ` / `runTool(MQJS, `; the arguments stay as they are.
     Check: `grep -n "spawnSync(RUNNER\|spawnSync(MQJS" packages/retroplug/scripts/build-device-pack.mjs` prints nothing.

- [ ] **Step 6: Docs.** In `docs/arm64-cross-build.md`:
  1. Replace `(gcc-12), same flags` with `(gcc-13, as the CI arm64 jobs; gcc-12 miscompiles reflect-cpp's settings parse
     on aarch64), same flags` (rewrap).
  2. Replace `sudo apt-get install -y g++-12-aarch64-linux-gnu   # the cross toolchain (native x86 binaries)` with
     `sudo apt-get install -y g++-13-aarch64-linux-gnu qemu-user-static   # the cross toolchain + the build-time tool runner`.
  3. After the "Host build-tools" bullet (it ends with `rgbds + node/esbuild also run on the host.`) add:

```markdown
- **Target build-tools under qemu**: MicroQuickJS's table generators (`mqjs_stdlib`, `<stdlib>-tool`), `mqjs` and
  `retroplug-mqjs-run` are built for the target and run during the build (the stdlib tables and the device script
  packs). The toolchain sets `CMAKE_CROSSCOMPILING_EMULATOR` to `qemu-aarch64-static -L /usr/aarch64-linux-gnu` (the
  cross toolchain's own target root: its libstdc++ needs a newer glibc than the sysroot's), which
  `cmake/mquickjs-table.cmake` and `build-device-pack.mjs --emulator` run them through, so qemu-user is a build
  requirement. What ships still links against the sysroot.
```

- [ ] **Step 7: A native build is unchanged.**
  Run: `cmake --build build --target mqjs retroplug-mqjs-run retroplug-devtest-script-pack -j$(nproc)` Expected: exit 0
  (the configure re-runs; no emulator on a native build).
  Run: `node --check packages/retroplug/scripts/build-device-pack.mjs` Expected: exit 0.
  Run: `pnpm test graph/device-pack` Expected: PASS.
  Run: `node tools/check-doc-links.mjs` Expected: exit 0.
  If Step 1 found a cross toolchain, run `tools/arm-build.sh retroplug-sdl` again (background) Expected: exit 0 and a
  `build-arm/bin/retroplug-sdl` whose `readelf -V` shows no GLIBC above 2.38. (gcc-13 may need installing; Task 15.)

- [ ] **Step 8: Commit.**

```bash
git add cmake/toolchains/aarch64-cortex-a53.cmake cmake/mquickjs-table.cmake cmake/mquickjs.cmake cmake/packages.cmake \
  packages/retroplug/scripts/build-device-pack.mjs docs/arm64-cross-build.md
git commit -m "fix(build): the aarch64 cross-build uses gcc-13 and runs target-built MicroQuickJS tools under qemu"
```

---

### Task 9: The console fixture's node takes a speed knob, `pace`

The fixture gets the knob the K tasks prove the mechanism on: `pace`, `exact` or `fast` on the node, live, recorded by
the core and reported as the counter `consolefix.pace`. Neither value changes anything the core renders. This task is
the native half; Task 10 adds the TS halves.

**Files:**
- Modify: `packages/native/test/packs/console-fixture/ConsoleFixture.hpp`
- Modify: `packages/native/test/packs/console-fixture/ConsoleFixture.cpp`
- Modify: `packages/native/test/packs/console-fixture/test/ConsoleFixture.test.cpp`

- [ ] **Step 1: Write the failing tests.** Append to `test/ConsoleFixture.test.cpp` (after the last case; the file
  already declares `rp_consolefix_package()` and `toneRom` above the cart cases):

```cpp
TEST_CASE("the pace knob changes nothing the core renders, and the core reports it as a counter", "[consolefix]") {
    auto exact = build(romFile("tone.rpfix"));
    auto fast = build(romFile("tone.rpfix"));
    REQUIRE(exact.core);
    REQUIRE(fast.core);
    fast.tone->setPace(Pace::Fast);
    CHECK(exact.tone->pace() == Pace::Exact);
    CHECK(fast.tone->pace() == Pace::Fast);
    noteOn(*exact.core, 69);
    noteOn(*fast.core, 69);
    CHECK(render(*exact.core, 2) == render(*fast.core, 2));

    std::vector<CoreCounter> counters;
    fast.core->coreCountersInto(rp::appendTo(counters));
    REQUIRE(counters.size() == 2);
    CHECK(std::string(counters[0].name) == "consolefix.blocks");
    CHECK(std::string(counters[1].name) == "consolefix.pace");
    CHECK(counters[1].value == 1);
}

TEST_CASE("rp.consolefix.tone takes pace exact or fast, live, and refuses the role's auto", "[consolefix]") {
    rp::testing::NodeRig rig{kRate, 512, {rp_consolefix_package()}, toneRom};
    const auto document = [&](const std::string& extra) {
        return R"({"nodes":[{"id":"sys","type":"rp.consolefix.tone","settings":{)" +
               rig.boot("rp.consolefix.tone", 1, extra) +
               R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],)"
               R"("wires":[{"from":"sys.mix","to":"out.out.1-2"}]})";
    };
    std::array<std::vector<float>, 2> lanes{std::vector<float>(512), std::vector<float>(512)};
    std::array<float*, 2>             ptrs{lanes[0].data(), lanes[1].data()};
    rp_transport                      transport{kRate, 120.0, 0.0, 0};

    REQUIRE(rig.set(document(R"("pace":"fast")")).ok);
    auto* const tone = static_cast<ToneSystem*>(rig.builtCore(1));
    REQUIRE(tone != nullptr);
    CHECK(tone->pace() == Pace::Fast);  // the build took it from the settings

    REQUIRE(rig.set(document(R"("pace":"exact")")).ok);
    rig.host->processBlock(512, transport, ptrs.data(), 2);
    CHECK(rig.builtCore(1) == tone);    // live: the same core
    CHECK(tone->pace() == Pace::Exact);

    // The role's `auto` is resolved by the graph build; a document carrying it is refused.
    const auto refused = rig.set(document(R"("pace":"auto")"));
    REQUIRE_FALSE(refused.ok);
    REQUIRE_FALSE(refused.errors.empty());
    CHECK(refused.errors.front().code == "settings-invalid");

    // A document that drops the field leaves the core as the last one carrying it left it.
    REQUIRE(rig.set(document("")).ok);
    rig.host->processBlock(512, transport, ptrs.data(), 2);
    CHECK(tone->pace() == Pace::Exact);
}
```

- [ ] **Step 2: Run them and see them fail.**
  Run: `cmake --build build --target retroplug-consolefix-test -j$(nproc)`
  Expected: FAIL to compile (`Pace`, `setPace`, `pace()` do not exist).

- [ ] **Step 3: The core.** In `ConsoleFixture.hpp`:
  1. After `enum class Layout : std::uint32_t { Mix = 0, Split = 1, SplitRef = 2, Voices = 3 };` add:

```cpp

// The speed knob (`pace`, the console's ConsoleDescriptor.speedKnobs entry), as the node takes it: the role's `auto`
// is resolved by the graph build. The core records it and reports it as the counter consolefix.pace; neither value
// changes anything it renders, so a test holds the whole `auto` path to a knob with no audible effect.
enum class Pace : std::uint32_t { Exact = 0, Fast = 1 };
```

  2. In `struct ToneConfig`, after `std::int32_t transpose = 0;` add
     `    std::uint32_t pace = 0;  // the speed knob (Pace) the settings carry`.
  3. After `void setLevel(int percent);` (under `// The live knobs.`) add:

```cpp
    // The speed knob: set on the block thread by the node, read by the counters on any thread.
    void setPace(Pace pace) { pace_.store(static_cast<std::uint32_t>(pace), std::memory_order_relaxed); }
    Pace pace() const { return static_cast<Pace>(pace_.load(std::memory_order_relaxed)); }
```

  4. Replace the `coreCountersInto` override and the comment line above it
     (`// One counter, consolefix.blocks: the blocks finishBlock has rendered since the core was built.`) with:

```cpp
    // Two counters: consolefix.blocks, the blocks finishBlock has rendered since the core was built, and
    // consolefix.pace, the speed knob the node last applied (0 exact, 1 fast).
    void coreCountersInto(rp::Sink<CoreCounter> out) const override {
        out(CoreCounter{"consolefix.blocks", blocks_.load(std::memory_order_relaxed)});
        out(CoreCounter{"consolefix.pace", pace_.load(std::memory_order_relaxed)});
    }
```

  5. After `std::atomic<std::uint64_t> blocks_{0};  // the blocks finishBlock has rendered` add
     `    std::atomic<std::uint32_t> pace_{0};    // Pace`.

  In `ConsoleFixture.cpp`:
  1. In the `ToneSystem` constructor body, after `echo_.reserve(kArenaCapacity);` add
     `    pace_.store(config.pace <= static_cast<std::uint32_t>(Pace::Fast) ? config.pace : 0, std::memory_order_relaxed);`.
  2. In `struct ToneSettings`, after `std::optional<Transpose>   transpose;` add
     `    std::optional<knobs::Label<cf::Pace>> pace;  // the speed knob, live`, replace its `Applied` struct and
     `liveKnobs` with:

```cpp
    struct Applied {
        std::optional<Transpose>              transpose;
        std::optional<knobs::Label<cf::Pace>> pace;
    };
    Applied liveKnobs() const { return {transpose, pace}; }
```

     and change its comment's `the live knob (transpose)` to `the live knobs (transpose, and the speed knob pace)`.
  3. In `ToneNode::config`, after `if (s.transpose) c.transpose = s.transpose->value();` add
     `        if (s.pace) c.pace = static_cast<std::uint32_t>(knobs::valueOf<cf::Pace>(*s.pace));`.
  4. In `ToneNode::apply`, after the transpose line add
     `        if (knobs::moved(to.pace, from.pace)) core->setPace(knobs::valueOf<cf::Pace>(*to.pace));`.

- [ ] **Step 4: Run them and see them pass.**
  Run: `cmake --build build --target retroplug-consolefix-test -j$(nproc) && build/bin/retroplug-consolefix-test "[consolefix]"`
  Expected: PASS, the two new cases among them.
  Run: `pnpm test:plugin packs` Expected: PASS (`retroplug-packs-heap-test` reads `counters[0]` as
  `consolefix.blocks`, which still holds).
  Run: `pnpm test:native core-counters` Expected: PASS.

- [ ] **Step 5: Commit.**

```bash
git add packages/native/test/packs/console-fixture/ConsoleFixture.hpp \
  packages/native/test/packs/console-fixture/ConsoleFixture.cpp \
  packages/native/test/packs/console-fixture/test/ConsoleFixture.test.cpp
git commit -m "test(consolefix): the fixture console's node takes a speed knob, pace, that changes nothing it renders"
```

---

### Task 10: Speed knobs resolve `auto` per host as the document is built

**Files:**
- Create: `packages/retroplug/src/graph/speedKnobs.ts`
- Modify: `packages/retroplug/src/graph/buildGraph.ts`
- Modify: `packages/retroplug/src/engineGraph.ts`
- Modify: `packages/native/test/packs/console-fixture/ts/consoles.ts`, `packages/native/test/packs/console-fixture/ts/app.ts`
- Modify: `packages/retroplug/test/graph/speed-knobs.test.ts`

The fixture's role keeps `pace` only when a config sets it (as it keeps `driveRealCart`, `sdRoot` and
`expansionVolume`), so no recorded fixture config, golden or menu moves; an absent field reads as `auto`.

- [ ] **Step 1: Write the failing tests.** Replace the whole of `packages/retroplug/test/graph/speed-knobs.test.ts`
  with:

```ts
// The speed knobs' `auto` (docs/handheld-perf-design.md section 3), on the fixture console's `pace`: a console declares
// which setting fields are speed knobs, a project stores `auto`, and the graph build resolves it per host: the knob's
// fast value under the host's performance defaults (retroplug-sdl --perf-defaults, EngineGraph.setPerfDefaults), exact
// everywhere else. A stored concrete value wins on every host. An absent field is `auto`, written as nothing where it
// resolves exact until the defaults have once been on, so a document built before the knob existed is unchanged.
import { test, expect } from "@retroplug/testing";
import "../_trackfix";
import type { ConsoleDescriptor, SpeedKnob } from "@retroplug/core/consoles";
import { buildGraph, type GraphSystem } from "../../src/graph/buildGraph";
import { resolveSpeedKnob } from "../../src/graph/speedKnobs";
import { EngineGraph } from "../../src/engineGraph";
import { consoleDescriptors, consoleFor } from "../../src/consoles";
import type { SetGraphRequest, SetGraphResult } from "../../src/backend";

const tone = (id: number, coreConfig?: Record<string, unknown>): GraphSystem => ({
  id, platform: "fixture", type: "rp.consolefix.tone", linkGroup: 0, exportMode: 0, resources: { rom: id },
  romName: `rom${id}`, pipeline: [], ...(coreConfig ? { coreConfig } : {}),
});

/** The settings `buildGraph` gives system `id`'s node, on a host with or without the performance defaults. */
function settingsOf(
  systems: GraphSystem[],
  perfDefaults?: boolean,
  perfDefaultsEverOn?: boolean,
): Record<string, unknown> {
  const { document } = buildGraph({
    systems,
    routing: "stereo",
    shape: { kind: "multi", channels: 2 },
    ...(perfDefaults === undefined ? {} : { perfDefaults }),
    ...(perfDefaultsEverOn === undefined ? {} : { perfDefaultsEverOn }),
  });
  return (document.nodes.find((n) => n.id === "sys-1")?.settings ?? {}) as Record<string, unknown>;
}

/** An EngineGraph over a backend that records what it was sent and plans everything. */
function recordingGraph(): { g: EngineGraph; sent: SetGraphRequest[] } {
  const sent: SetGraphRequest[] = [];
  const g = new EngineGraph({
    setGraph: (r: SetGraphRequest): SetGraphResult => {
      sent.push(r);
      return { ok: true, errors: [] };
    },
  });
  return { g, sent };
}

const nodeSettings = (r: SetGraphRequest): Record<string, unknown> =>
  (JSON.parse(r.document) as { nodes: { id: string; settings?: Record<string, unknown> }[] }).nodes.find(
    (n) => n.id === "sys-1",
  )?.settings ?? {};

test("a console descriptor may name speed knobs, each with its exact and its perf value", () => {
  const knob: SpeedKnob = { exact: "exact", perf: "fast", exactWhenLinked: true };
  const declared: Pick<ConsoleDescriptor, "speedKnobs"> = { speedKnobs: { pace: knob } };
  expect(declared.speedKnobs?.pace).toEqual({ exact: "exact", perf: "fast", exactWhenLinked: true });
});

test("every speed knob a console declares is a setting field that takes auto, its exact and its perf value", () => {
  expect(consoleFor("rp.consolefix.tone")?.speedKnobs).toEqual({ pace: { exact: "exact", perf: "fast" } });
  for (const d of consoleDescriptors()) {
    for (const [field, knob] of Object.entries(d.speedKnobs ?? {})) {
      const takes = d.settingFields?.[field];
      expect(takes !== undefined, `${d.id} ${field}`).toBe(true);
      for (const v of ["auto", knob.exact, knob.perf]) expect(takes!(v), `${d.id} ${field} ${v}`).toBe(true);
    }
  }
});

test("auto resolves exact on a host without the performance defaults, and fast on one with them", () => {
  const auto = [tone(1, { pace: "auto" })];
  expect(settingsOf(auto).pace).toBe("exact");
  expect(settingsOf(auto, false).pace).toBe("exact");
  expect(settingsOf(auto, true).pace).toBe("fast");
});

test("an explicit value wins on every host", () => {
  expect(settingsOf([tone(1, { pace: "exact" })], true).pace).toBe("exact");
  expect(settingsOf([tone(1, { pace: "fast" })], false).pace).toBe("fast");
  expect(settingsOf([tone(1, { pace: "fast" })], true).pace).toBe("fast");
});

test("a config naming no speed knob is auto: nothing written on an exact host, the fast value on a perf host", () => {
  const old = [tone(1, { transpose: 3 })];
  expect("pace" in settingsOf(old)).toBe(false);
  expect(settingsOf(old, true).pace).toBe("fast");
  // Once the defaults have been on, an absent field resolving exact is written, so a core that went fast goes back.
  expect(settingsOf(old, false, true).pace).toBe("exact");
  // A value the node would refuse is left out by systemKnobs, so it reads as absent too.
  expect(settingsOf([tone(1, { pace: "FAST" })], true).pace).toBe("fast");
  // A system with no core config carries no live field at all, on either host.
  expect("pace" in settingsOf([tone(1)], true)).toBe(false);
});

test("a knob declaring exactWhenLinked is exact for a linked system whatever the host or the stored value", () => {
  const knob = { exact: "off", perf: "on", exactWhenLinked: true } as const;
  expect(resolveSpeedKnob(knob, "on", { perfDefaults: true, linked: true })).toBe("off");
  expect(resolveSpeedKnob(knob, "auto", { perfDefaults: true, linked: true })).toBe("off");
  expect(resolveSpeedKnob(knob, undefined, { perfDefaults: true, linked: true })).toBe("off");
  expect(resolveSpeedKnob(knob, undefined, { perfDefaults: false, linked: true })).toBe(undefined);
  expect(resolveSpeedKnob(knob, "auto", { perfDefaults: true, linked: false })).toBe("on");
  expect(resolveSpeedKnob(knob, "on", { perfDefaults: false, linked: false })).toBe("on");
  // Without exactWhenLinked a link changes nothing.
  expect(resolveSpeedKnob({ exact: "exact", perf: "fast" }, "auto", { perfDefaults: true, linked: true })).toBe("fast");
});

test("EngineGraph.setPerfDefaults republishes the model it holds, and only when the bit moves", () => {
  const { g, sent } = recordingGraph();
  const model = { systems: [tone(1, { pace: "auto" })], routing: "stereo" as const };
  expect(g.perfDefaults).toBe(false);
  expect(g.publish(model)).toBe(true);
  expect(nodeSettings(sent[0]).pace).toBe("exact");
  expect(g.setPerfDefaults(true)).toBe(true);
  expect(g.perfDefaults).toBe(true);
  expect(sent.length).toBe(2);
  expect(nodeSettings(sent[1]).pace).toBe("fast");
  expect(g.setPerfDefaults(true)).toBe(true);
  expect(sent.length).toBe(2);
  expect(g.publish(model)).toBe(true); // the same model at the same bit: nothing new to send
  expect(sent.length).toBe(2);
  expect(g.setPerfDefaults(false)).toBe(true);
  expect(nodeSettings(sent[2]).pace).toBe("exact");
});

test("an absent knob field is written as exact, not omitted, once the bit has been on", () => {
  const { g, sent } = recordingGraph();
  const model = { systems: [tone(1, { transpose: 3 })], routing: "stereo" as const };
  expect(g.publish(model)).toBe(true);
  expect("pace" in nodeSettings(sent[0])).toBe(false); // never on: nothing written, every old document unchanged
  expect(g.setPerfDefaults(true)).toBe(true);
  expect(nodeSettings(sent[1]).pace).toBe("fast");
  expect(g.setPerfDefaults(false)).toBe(true);
  expect(nodeSettings(sent[2]).pace).toBe("exact"); // explicit, so the node switches the core back
});
```

- [ ] **Step 2: Run them and see them fail.**
  Run: `pnpm test graph/speed-knobs`
  Expected: FAIL (the bundle cannot resolve `../../src/graph/speedKnobs`).

- [ ] **Step 3: The resolver.** Create `packages/retroplug/src/graph/speedKnobs.ts`:

```ts
// The speed knobs' `auto` (docs/handheld-perf-design.md section 3). A console declares which of its setting fields are
// speed knobs (ConsoleDescriptor.speedKnobs); a project stores "auto" for one, and it is resolved HERE as a document is
// built, to a value the node takes: the knob's `perf` value on a host whose performance defaults are on (retroplug-sdl
// --perf-defaults, EngineGraph.setPerfDefaults), its `exact` value everywhere else. An offline render turns the
// defaults off for its own graph (render/render.ts), so it always renders the reference. A stored concrete value wins
// on every host. The node never sees "auto".
//
// An absent field (a project saved before the knob existed: a load keeps the stored core config as written) reads as
// "auto". Resolved exact it is written as nothing, since the core's own default is exact: a document built from a model
// that predates the knobs stays byte-identical. Once the defaults have ever been on (SpeedHost.everOn) it is written as
// the exact value instead: the node never applies a field missing from the document, so omitting it would leave a core
// that went fast running fast after the bit went off.
import type { SpeedKnob } from "@retroplug/core/consoles";

export const AUTO = "auto";

/** What a speed knob's resolution reads of the host and the system. */
export interface SpeedHost {
  /** The host's performance defaults: what `auto` means in this document. */
  readonly perfDefaults: boolean;
  /** The defaults have been on at some point in this graph: an absent field resolving exact is then written. */
  readonly everOn?: boolean;
  /** The system is in a link-cable group (a knob declaring exactWhenLinked runs exact there). */
  readonly linked: boolean;
}

/** The value a speed knob's node setting carries, given what systemKnobs took for the field (undefined when the core
 *  config holds no value the node takes). Undefined means: write nothing, the core keeps its exact default. */
export function resolveSpeedKnob(knob: SpeedKnob, taken: unknown, host: SpeedHost): string | undefined {
  if (taken === undefined && !host.perfDefaults && host.everOn !== true) return undefined;
  if (host.linked && knob.exactWhenLinked === true) return knob.exact;
  if (taken === undefined || taken === AUTO) return host.perfDefaults ? knob.perf : knob.exact;
  return taken as string;
}
```

- [ ] **Step 4: The graph build.** In `packages/retroplug/src/graph/buildGraph.ts`:
  1. After `import { serialOutCaptureFor, type SerialOutCaptureMode } from "./serialCapture";` add
     `import { resolveSpeedKnob } from "./speedKnobs";`.
  2. In `interface GraphModel`, after the `slots?: readonly number[];` member add:

```ts
  /** The host's performance defaults (graph/speedKnobs.ts): true resolves every speed knob a system's core config
   *  leaves at `auto`, or names not at all, to its fast value. Absent or false: exact. The publisher's, not the
   *  project's: EngineGraph carries it beside the host shape. */
  perfDefaults?: boolean;
  /** The performance defaults have been on at some point in this graph's life (EngineGraph): an absent knob field that
   *  resolves exact is then written as the exact value rather than as nothing, since the node never applies a field
   *  missing from the document and the core may be running fast. */
  perfDefaultsEverOn?: boolean;
```

  3. After `const configParamsOf = (type: SystemNodeType) => consoleFor(type)?.configParams ?? [];` add
     `const speedKnobsOf = (type: SystemNodeType) => consoleFor(type)?.speedKnobs ?? {};`.
  4. Replace the `systemNode` doc comment's last line `knobs and, on a Game Boy, `capture`. */` with
     `knobs and, on a Game Boy, `capture`; its speed knobs resolved for the host (graph/speedKnobs.ts). */`, replace
     `function systemNode(system: GraphSystem, capture: SerialOutCaptureMode | null): NodeDoc {` with
     `function systemNode(system: GraphSystem, capture: SerialOutCaptureMode | null, perfDefaults: boolean, everOn: boolean): NodeDoc {`
     (wrap the parameter list over lines if it passes 120 columns), and insert after the `settings` object literal's
     closing `};`:

```ts
  // The speed knobs' `auto`, resolved for this host. A system with no core config carries no live field, so it gets
  // none of these either.
  if (system.coreConfig !== undefined) {
    const linked = system.linkGroup !== 0 && capabilitiesOf(system.type).linkCable !== undefined;
    for (const [field, knob] of Object.entries(speedKnobsOf(system.type))) {
      const value = resolveSpeedKnob(knob, knobs.settings[field], { perfDefaults, everOn, linked });
      if (value === undefined) delete settings[field];
      else settings[field] = value;
    }
  }
```

  5. In `buildGraph`, after `const { systems, routing, shape } = model;` add:

```ts
  const perfDefaults = model.perfDefaults === true;
  const perfEverOn = perfDefaults || model.perfDefaultsEverOn === true;
```

     and replace `nodes.push(systemNode(s, captures));` with `nodes.push(systemNode(s, captures, perfDefaults, perfEverOn));`.

- [ ] **Step 5: The publisher.** In `packages/retroplug/src/engineGraph.ts`:
  1. Replace `export type PublishedModel = Omit<GraphModel, "shape">;` with
     `export type PublishedModel = Omit<GraphModel, "shape" | "perfDefaults" | "perfDefaultsEverOn">;`.
  2. After `private shape_: HostShape = { kind: "multi", channels: 2 };` add:

```ts
  /** The host's performance defaults (graph/speedKnobs.ts), off until the host says otherwise. */
  private perfDefaults_ = false;
  /** The bit has been on at some point: the node never applies a field missing from the document, so once a core may
   *  have gone fast, an absent knob resolving exact is written as its exact value. */
  private perfDefaultsEverOn_ = false;
```

  3. After the `get shape(): HostShape { ... }` getter add:

```ts
  get perfDefaults(): boolean {
    return this.perfDefaults_;
  }

  /** Set the host's performance defaults: whether a speed knob a system leaves at `auto` runs its fast value. Only
   *  retroplug-sdl --perf-defaults turns it on (pluginControlPlane.ts __rp_setPerfDefaults); an offline render turns it
   *  off for its own graph (render/render.ts). Rebuilds the model at the current shape and sends it, as setShape does;
   *  a no-op when the bit does not move, unless a document that did not plan left the engine's own unknown. False when
   *  the planner refused the rebuilt document (the bit is kept: the next document carries it). */
  setPerfDefaults(on: boolean): boolean {
    if (on === this.perfDefaults_ && !this.engineMayDiffer) return true;
    this.perfDefaults_ = on;
    if (on) this.perfDefaultsEverOn_ = true;
    return this.send(this.shape_, false);
  }
```

  4. In `send`, replace `const built = buildGraph({ ...this.model, shape });` with:

```ts
    const built = buildGraph({
      ...this.model,
      shape,
      perfDefaults: this.perfDefaults_,
      perfDefaultsEverOn: this.perfDefaultsEverOn_,
    });
```

- [ ] **Step 6: The fixture's TS halves.** In `packages/native/test/packs/console-fixture/ts/consoles.ts`:
  1. In the header comment, replace `a live one (transpose)` with
     `two live ones (transpose, and pace, a speed knob whose fast value changes nothing the core renders)` (rewrap).
  2. After `const LAYOUT_VALUES = ["mix", "split", "splitRef", "voices"] as const;` add
     `const PACE_VALUES = ["auto", "exact", "fast"] as const;`.
  3. Replace `settingFields: { transpose: intIn(-24, 24) },` with:

```ts
  settingFields: { transpose: intIn(-24, 24), pace: label(PACE_VALUES) },
  // The role stores `auto`, `exact` or `fast`; the graph build resolves `auto` per host, so the node takes the other
  // two.
  speedKnobs: { pace: { exact: "exact", perf: "fast" } },
```

  In `packages/native/test/packs/console-fixture/ts/app.ts`:
  1. In the header comment, replace the two lines
     ``//                    `sdRoot` (the folder the core reports as its card) and `expansionVolume` (the param a driven``
     and `//                    cart takes from its system)` with:

```ts
//                    `sdRoot` (the folder the core reports as its card), `expansionVolume` (the param a driven
//                    cart takes from its system) and `pace` (the speed knob: `auto`, `exact` or `fast`)
```

  2. After `const LAYOUT_VALUES = ["mix", "split", "splitRef", "voices"] as const;` add
     `const PACE_VALUES = ["auto", "exact", "fast"] as const;`.
  3. In `CONSOLEFIX_ROLE.schema.parse`, after the `...(typeof o.sdRoot === "string" ? { sdRoot: o.sdRoot } : {}),` line
     add:

```ts
        ...(typeof o.pace === "string" && (PACE_VALUES as readonly string[]).includes(o.pace) ? { pace: o.pace } : {}),
```

     and replace the two comment lines above the kept fields (`// The platform's realCartOptOut, the card's folder
     and the cart's expansion volume: each kept when a config` and `// sets it, and absent otherwise, so no existing
     config moves.`) with:

```ts
        // The platform's realCartOptOut, the card's folder, the cart's expansion volume and the speed knob: each kept
        // when a config sets it, and absent otherwise, so no existing config moves.
```


- [ ] **Step 7: Run them and see them pass.**
  Run: `pnpm test graph/speed-knobs` Expected: PASS (8 tests).
  Run: `pnpm test graph` Expected: PASS (`build-graph`, `build-graph-role-goldens` and the goldens unchanged: no
  fixture config sets `pace`).
  Run: `pnpm test system-settings` and `pnpm test systems` Expected: PASS.
  Run: `pnpm typecheck` Expected: exit 0 (`tools/check-contract-types.mjs` typechecks the fixture's consoles half
  against the emitted contract declarations).
  Run: `pnpm check:boundaries` Expected: exit 0.
  Run: `pnpm test source-literals` Expected: PASS.

- [ ] **Step 8: Commit.**

```bash
git add packages/retroplug/src/graph/speedKnobs.ts packages/retroplug/src/graph/buildGraph.ts \
  packages/retroplug/src/engineGraph.ts packages/native/test/packs/console-fixture/ts/consoles.ts \
  packages/native/test/packs/console-fixture/ts/app.ts packages/retroplug/test/graph/speed-knobs.test.ts
git commit -m "feat(graph): speed knobs resolve auto per host as the document is built"
```

---

### Task 11: An offline render resolves `auto` exact

`runRenderJob` is the render library behind `retroplug-cli render` and the System > Render worker (each in a session
of its own). It is not deadline-bound, so it renders the reference on every host.

**Files:**
- Modify: `packages/retroplug/src/render/render.ts`
- Modify: `packages/retroplug/test/render/render-document.test.ts`
- Modify (mock contexts): `packages/retroplug/test/render/autodetect.test.ts`, `start-truncation.test.ts`,
  `render-classify.test.ts`, `part-files.test.ts`, `rom-read.test.ts` (all in `packages/retroplug/test/render/`)

- [ ] **Step 1: Write the failing test.** In `render-document.test.ts`, add `import "../_trackfix";` as the first import
  after `@retroplug/testing`, change `import { gbRom } from "../systems/fixtures";` to
  `import { gbRom, toneRom } from "../systems/fixtures";`, and append:

```ts
// An offline render is the reference whatever host runs it (docs/handheld-perf-design.md section 3): a speed knob the
// instance leaves at auto resolves exact even where the host's performance defaults are on, as retroplug-sdl
// --perf-defaults leaves the control plane's graph, and one it set explicitly is carried as set.
test("a render resolves an auto speed knob exact under the host's performance defaults, and keeps an explicit one", () => {
  for (const [stored, expected] of [
    ["auto", "exact"],
    ["fast", "fast"],
  ] as const) {
    const be = new MockBackend("/config");
    be.seed("/roms/tone.rpfix", toneRom());
    const registry = buildAppRegistry();
    const project = new ProjectStore(be, new RecentStore(be), registry);
    project.graph.setPerfDefaults(true);
    const roles = [{ kind: "consolefix", config: { pace: stored } }];
    runRenderJob(
      { backend: be, audio: silentAudio(), project, registry },
      opts({ rom: "/roms/tone.rpfix", out: "/out/tone.wav", roles }),
      { log: () => {}, warn: () => {} },
    );
    const [id] = project.systems.systems().map((e) => e.id);
    expect(be.graphNode(`sys-${id}`)?.settings?.pace, stored).toBe(expected);
    expect(project.graph.perfDefaults).toBe(false);
  }
});
```

  (If the render refuses the fixture ROM for a reason that is not the knob, read `render-classify.test.ts`, which
  renders `.rpfix` ROMs, and match its options, for example `start: false`; do not weaken the two expectations.)

- [ ] **Step 2: Run it and see it fail.**
  Run: `pnpm test render/render-document`
  Expected: FAIL on the `auto` row: `pace` is `fast` (the graph still has the defaults on), and `perfDefaults` is true.

- [ ] **Step 3: Implement it.** In `render.ts`, `runRenderJob`, after `validateRenderOpts(o, platform, render, readable);`
  add:

```ts
  // An offline render is not deadline-bound, so it renders the reference: every speed knob the system leaves at `auto`
  // resolves exact in its graph, whatever host runs it (graph/speedKnobs.ts). A knob the instance set explicitly,
  // carried in its roles, still wins.
  ctx.project.graph.setPerfDefaults(false);
```

  In each mock `project` object the five render test files build (each is `{ systems: { addSystem: ..., ... } } as
  unknown as RenderContext["project"]`: `autodetect.test.ts` once, `start-truncation.test.ts` once,
  `render-classify.test.ts` twice, `part-files.test.ts` once, `rom-read.test.ts` once), add
  `graph: { setPerfDefaults: () => true },` as the first member, beside `systems`. Find them all with
  `grep -n 'as unknown as RenderContext\["project"\]' packages/retroplug/test/render/*.ts`.

- [ ] **Step 4: Run it and see it pass.**
  Run: `pnpm test render` Expected: PASS (every file under `test/render/`).
  Run: `pnpm typecheck` Expected: exit 0.

- [ ] **Step 5: Commit.**

```bash
git add packages/retroplug/src/render/render.ts packages/retroplug/test/render/render-document.test.ts \
  packages/retroplug/test/render/autodetect.test.ts packages/retroplug/test/render/start-truncation.test.ts \
  packages/retroplug/test/render/render-classify.test.ts packages/retroplug/test/render/part-files.test.ts \
  packages/retroplug/test/render/rom-read.test.ts
git commit -m "feat(render): an offline render resolves auto speed knobs exact"
```

---

### Task 12: `--perf-defaults`: the control plane's global, the `retroplug-sdl` flag, the smoke, the launcher

**Files:**
- Modify: `packages/retroplug/src/pluginControlPlane.ts`
- Modify: `packages/retroplug/test-native/plugin-controlplane.test.ts`
- Modify: `packages/native/sdl/app.hpp`, `packages/native/sdl/main.cpp`
- Modify: `tools/run-sdl-smoke.sh`
- Modify: `packaging/muos/RetroPlug/mux_launch.sh`
- Modify: `spec/06-build-test.md` (the `sdl:smoke` row)

- [ ] **Step 1: Write the failing test.** Append to `packages/retroplug/test-native/plugin-controlplane.test.ts`:

```ts
// retroplug-sdl --perf-defaults: the host calls this global once the control plane is up. It reaches the one graph the
// stores (and the editor, on the same context) publish through.
test("__rp_setPerfDefaults turns the control plane's graph to the host's performance defaults and back", () => {
  const ns = (globalThis as Record<symbol, unknown>)[Symbol.for("plugin")] as { stores: AppStores };
  const set = g.__rp_setPerfDefaults as (on: string) => string;
  expect(typeof set).toBe("function");
  expect(set("1")).toBe("true");
  expect(ns.stores.project.graph.perfDefaults).toBe(true);
  expect(set("0")).toBe("true");
  expect(ns.stores.project.graph.perfDefaults).toBe(false);
});
```

- [ ] **Step 2: Run it and see it fail.**
  Run: `pnpm test:native plugin-controlplane`
  Expected: FAIL (`typeof set` is `undefined`).

- [ ] **Step 3: The global.** In `pluginControlPlane.ts`, after the header line
  `//   __rp_setHostOutputs(n)      - the host's output channel count: the graph's multi(n) shape` add
  `//   __rp_setPerfDefaults(on)    - the host's performance defaults: auto speed knobs run their fast value`, and after
  the `g.__rp_setHostOutputs = ...` line add:

```ts

// The host's performance defaults (graph/speedKnobs.ts). retroplug-sdl --perf-defaults calls this with "1" once the
// control plane is up and before anything loads, so every speed knob a project leaves at `auto` runs its fast value in
// this process. No other host calls it, so they stay exact. "true" when the republished document planned.
g.__rp_setPerfDefaults = (on: string | number | boolean): string =>
  String(project.graph.setPerfDefaults(on === true || on === 1 || on === "1" || on === "true"));
```

  Run: `pnpm test:native plugin-controlplane` Expected: PASS.

- [ ] **Step 4: The flag.** In `packages/native/sdl/app.hpp`, after the
  `int    renderAhead = 0;        // frames the render thread keeps queued (--render-ahead / RETROPLUG_SDL_RENDER_AHEAD)`
  line add:

```cpp
    // --perf-defaults: the host's performance defaults (packages/retroplug/src/graph/speedKnobs.ts). Every speed knob a
    // project leaves at `auto` runs its fast value in this process. The muOS launcher passes it; a desktop run without
    // it stays exact, and an offline render is exact whatever the flag says.
    bool perfDefaults = false;
```

  In `packages/native/sdl/main.cpp`, in the argument loop, after the `--render-ahead` branch add
  `        else if (arg == "--perf-defaults") app.perfDefaults = true;`, and between
  `    if (!bootControlPlane(app)) return 1;` and the `// Autoload a .rplg project before the audio thread takes the Engine`
  comment add:

```cpp

    // --perf-defaults, before the autoload, so the project's first document already carries the fast values. The
    // control plane's graph is the one the UI publishes through too (it reuses the control plane's stores).
    if (app.perfDefaults) {
        const std::string ok = callGlobal(app.host, "__rp_setPerfDefaults", "1");
        std::fprintf(stderr, "[retroplug-sdl] perf defaults on -> %s\n", ok.empty() ? "false/void" : ok.c_str());
    }
```

- [ ] **Step 5: The smoke leg (fails before the build has the flag).** In `tools/run-sdl-smoke.sh`, between the
  `'"outChannels":2}}' >"$RETROPLUG_USER_CONFIG_DIR/config.json"` line that ends section 5c and the
  `# 6) Close guard (P6)` comment, add:

```bash

# 5d) --perf-defaults reaches the control plane's graph (what it resolves to is TS-tested:
#     test/graph/speed-knobs.test.ts).
LOG="$TMP/perf-defaults.log"
if ! env RETROPLUG_SDL_EXIT_AFTER_FRAMES=20 "$BIN" --perf-defaults >"$LOG" 2>&1; then
    cat "$LOG" >&2; fail "perf defaults: binary exited non-zero"
fi
want "$LOG" "perf defaults on -> true" "perf defaults: the control plane did not take --perf-defaults"
echo "  ok: --perf-defaults"
```

  Run: `pnpm sdl:smoke` (it builds `retroplug-sdl` and puts the device guard in front of itself) Expected: exit 0,
  with `ok: --perf-defaults` printed.

- [ ] **Step 6: The launcher passes it.** In `packaging/muos/RetroPlug/mux_launch.sh`, replace the two lines

```sh
./retroplug-sdl --width 640 --height 480 --block-size "$BLOCK_SIZE" --render-ahead "$RING_FRAMES" \
	>"$APP_DIR/retroplug.log" 2>&1 &
```

  with:

```sh
# --perf-defaults: every speed knob a project leaves at `auto` runs its fast value here (docs/sdl-standalone.md). A
# project that sets a knob explicitly keeps it, and the choice is never saved into the project.
./retroplug-sdl --width 640 --height 480 --block-size "$BLOCK_SIZE" --render-ahead "$RING_FRAMES" --perf-defaults \
	>"$APP_DIR/retroplug.log" 2>&1 &
```

  Run: `sh -n packaging/muos/RetroPlug/mux_launch.sh && echo ok` Expected: `ok`.
  In `spec/06-build-test.md`, in the `| `sdl:smoke` |` row, replace
  `the frame loop's idle reclaim among the checks (the same probe);` with
  `the frame loop's idle reclaim among the checks (the same probe) and `--perf-defaults` reaching the control plane's
  graph;` (one table row: no line break inside it).
  Run: `node tools/check-doc-links.mjs` Expected: exit 0.

- [ ] **Step 7: Commit.**

```bash
git add packages/retroplug/src/pluginControlPlane.ts packages/retroplug/test-native/plugin-controlplane.test.ts \
  packages/native/sdl/app.hpp packages/native/sdl/main.cpp tools/run-sdl-smoke.sh \
  packaging/muos/RetroPlug/mux_launch.sh spec/06-build-test.md
git commit -m "feat(sdl): --perf-defaults makes auto speed knobs fast; the muOS launcher passes it"
```

---

### Task 13: The fixture's knob through the real engine and through the SDK's CLI

The pure tier holds the documents; this holds what a core built from the `consolefix` pack receives, on the real
engine (`test-native`) and on a pack built from the SDK alone (`tools/ci.sh`, `build.yml`'s `sdk-fixture` job, which
copies `tools/fixtures/ts-harness-console/tests/fixture-console.test.ts`). The SDK declares `EngineGraph` opaque
(`cli/sdkSurfaceCheck.ts` holds it so), so the CLI case proves the exact host and explicit values; the performance
defaults are proved in the native tier.

**Files:**
- Create: `packages/retroplug/test-native/speed-knob-fixture.test.ts`
- Modify: `tools/fixtures/ts-harness-console/tests/fixture-console.test.ts`
- Modify: `tools/run-cli-ts-tests.sh` (section 9b's expected count)

- [ ] **Step 1: Write the native-tier test.** Create `packages/retroplug/test-native/speed-knob-fixture.test.ts`:

```ts
// A speed knob through the real engine (docs/handheld-perf-design.md section 3): the fixture console's `pace`, which
// its core reports as the counter consolefix.pace (0 exact, 1 fast). The graph build resolves the role's `auto` per
// host, so the node, built from the pack on this tier, only ever sees exact or fast.
import { test, expect } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { createAudioDriver } from "../src/audioDriver";
import { RecentStore } from "../src/recentStore";
import { ProjectStore } from "../src/projectStore";
import { buildAppRegistry } from "../src/appHost";

declare const __CONSOLEFIX_ROMS__: string;

function session() {
  const be = createRealBackend();
  const project = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  project.systems.setBatteryFlush(false);
  return { be, audio: createAudioDriver(project.graph), project };
}

test("auto runs exact, then fast under the host's performance defaults; an explicit value wins either way", () => {
  const s = session();
  const id = s.project.systems.addSystem(__CONSOLEFIX_ROMS__ + "/tone.rpfix");
  if (id == null) throw new Error("the fixture console did not boot");
  const pace = (): number => {
    s.audio.renderAudio(20);
    return s.be.getCoreCounters(id)["consolefix.pace"];
  };
  try {
    expect(s.project.systems.setRoleConfig(id, "consolefix", { pace: "auto" })).toBeTruthy();
    expect(pace()).toBe(0);
    expect(s.project.graph.setPerfDefaults(true)).toBe(true);
    expect(pace()).toBe(1);
    expect(s.project.systems.setRoleConfig(id, "consolefix", { pace: "exact" })).toBeTruthy();
    expect(pace()).toBe(0);
    expect(s.project.systems.setRoleConfig(id, "consolefix", { pace: "auto" })).toBeTruthy();
    expect(pace()).toBe(1);
    expect(s.project.graph.setPerfDefaults(false)).toBe(true);
    expect(pace()).toBe(0);
  } finally {
    s.project.graph.setPerfDefaults(false);
    s.project.systems.removeSystem(id);
  }
});

test("a config naming no pace goes fast with the defaults and back to exact once they are off", () => {
  const s = session();
  const id = s.project.systems.addSystem(__CONSOLEFIX_ROMS__ + "/tone.rpfix");
  if (id == null) throw new Error("the fixture console did not boot");
  const pace = (): number => {
    s.audio.renderAudio(20);
    return s.be.getCoreCounters(id)["consolefix.pace"];
  };
  try {
    expect(pace()).toBe(0);
    expect(s.project.graph.setPerfDefaults(true)).toBe(true);
    expect(pace()).toBe(1);
    expect(s.project.graph.setPerfDefaults(false)).toBe(true);
    expect(pace()).toBe(0); // written as exact, not omitted, so the node switches the core back
  } finally {
    s.project.graph.setPerfDefaults(false);
    s.project.systems.removeSystem(id);
  }
});
```

  Run: `pnpm test:native speed-knob-fixture` Expected: PASS (Tasks 9 and 10 are in; if it fails, the failure is a real
  defect in them, to debug with superpowers:systematic-debugging, not a test to loosen).

- [ ] **Step 2: Write the CLI case.** In `tools/fixtures/ts-harness-console/tests/fixture-console.test.ts`, extend the
  header comment's first sentence with `, and its speed knob resolves` (rewrap) and append:

```ts
test("the fixture console's speed knob: an explicit value reaches the core, and auto runs exact on this host", () => {
  const rom = tjs.env.RP_FIX_ROM ?? "";
  const loaded = s.project.systems.loadRom(rom);
  if (loaded === null || !("system" in loaded)) throw new Error(`${rom} did not load: ${JSON.stringify(loaded)}`);
  const id = loaded.system;
  const pace = (): number => {
    s.audio.renderAudio(20);
    return s.backend.getCoreCounters(id)["consolefix.pace"];
  };
  try {
    expect(s.project.systems.setRoleConfig(id, "consolefix", { pace: "fast" })).toBe(true);
    expect(pace()).toBe(1);
    // The role's auto never reaches the node: resolved exact here, or the document would be refused and the core stay
    // fast.
    expect(s.project.systems.setRoleConfig(id, "consolefix", { pace: "auto" })).toBe(true);
    expect(pace()).toBe(0);
  } finally {
    s.project.systems.removeSystem(id);
  }
});
```

  In `tools/run-cli-ts-tests.sh`, section 9b: replace
  `check "fixture console: a session boots it and a note sounds" 0 $?` with
  `check "fixture console: a session boots it, a note sounds and its speed knob resolves" 0 $?`, and
  `contains "fixture console: ...the case passed" "$TMP/fixture-console.out" "# 1 passed, 0 skipped, 0 failed"` with
  `contains "fixture console: ...both cases passed" "$TMP/fixture-console.out" "# 2 passed, 0 skipped, 0 failed"`.
  (`console-fixture/tools/ci.sh` checks the summary by pattern and needs no edit.)

- [ ] **Step 3: Run the CLI suite.**
  Run (background, with a notification): `pnpm test:cli-ts` Expected: exit 0, section 9b's two cases passing.
  Run: `pnpm typecheck` Expected: exit 0.

- [ ] **Step 4: Run the out-of-tree build against a fresh SDK** (what `sdk-fixture` runs in CI).
  Run: `cmake --build build --target retroplug-sdk -j$(nproc)` then
  `packages/native/test/packs/console-fixture/tools/ci.sh build/sdk/retroplug-sdk-linux-x64 .superpowers/handheld-port/consolefix-sdk-build`
  (background, with a notification). Expected: `ci: passed (linux-x64)`; the Catch2 binary's pace cases and the CLI's
  two fixture-console cases run against the SDK alone.

- [ ] **Step 5: Commit.**

```bash
git add packages/retroplug/test-native/speed-knob-fixture.test.ts \
  tools/fixtures/ts-harness-console/tests/fixture-console.test.ts tools/run-cli-ts-tests.sh
git commit -m "test(speed-knobs): the fixture console's knob through the real engine and the SDK's CLI"
```

---

### Task 14: Docs: speed knobs, `auto` and `--perf-defaults`

**Files:**
- Modify: `spec/03-ts-layer.md`, `spec/06-build-test.md`
- Modify: `packages/native/test/packs/console-fixture/README.md`
- Modify: `docs/sdl-standalone.md`

- [ ] **Step 1: spec/03.** In "The engine's graph: `buildGraph`, `EngineGraph`, `DirectGraph`", between the paragraph
  that ends `backend took it, so the next document lands the store's value).` and the line that starts
  `` [`DirectGraph`] ``, insert:

```markdown

The publisher also carries the host's **performance defaults** (`setPerfDefaults(on)`, a republish like a shape
change). `buildGraph`'s `perfDefaults` resolves a speed knob (a setting field a console lists in its descriptor's
`speedKnobs`) that a core config leaves at `auto`, or names not at all, to the knob's fast value
([speedKnobs.ts](../packages/retroplug/src/graph/speedKnobs.ts)); off, `auto` is the exact value and an absent field is
written as nothing until the defaults have once been on, after which it is written exact so a core that went fast goes
back. A stored concrete value wins on every host, and a knob marked `exactWhenLinked` is exact for a system in a
link-cable group. Only `retroplug-sdl --perf-defaults` turns the defaults on, through the control plane's
`__rp_setPerfDefaults`; `runRenderJob` turns them off for its own graph, so an offline render is the reference. Native
never sees `auto`.
```

- [ ] **Step 2: spec/06.** In "The fixture console (`consolefix`)", replace
  `half and one live, one construct-time and one publishing field.` with:

```markdown
half, one live, one construct-time and one publishing field, and a speed knob (`pace`: `exact` or `fast` on the node,
`auto` too in the role, listed in its descriptor's `speedKnobs`; the core reports it as the counter `consolefix.pace`
and neither value changes what it renders).
```

  (rewrap the paragraph to 120 columns).

- [ ] **Step 3: The fixture's README.** In `packages/native/test/packs/console-fixture/README.md`, before
  `## The real cart`, add:

```markdown
## The speed knob

`pace` is the console's speed knob (`ConsoleDescriptor.speedKnobs` in `ts/consoles.ts`), so the shell's whole `auto`
path has a vehicle with no outside pack. The `consolefix` role keeps it only when a config sets it (`auto`, `exact` or
`fast`), so no existing config moves; an absent field reads as `auto`. The graph build resolves `auto` per host
(`packages/retroplug/src/graph/speedKnobs.ts`): `fast` under `retroplug-sdl --perf-defaults`, `exact` everywhere else
and in every offline render. The node takes `exact` or `fast`, live, and refuses `auto`. The core records it
(`ToneSystem::pace()`) and reports it as the counter `consolefix.pace` (0 exact, 1 fast); neither value changes
anything it renders.
```

- [ ] **Step 4: The standalone's doc.** In `docs/sdl-standalone.md`, before `## Build / run`, add:

```markdown
## Speed knobs, `auto` and `--perf-defaults`

A console can mark some of its system role's settings as speed knobs: an enum whose values are `Auto`, an exact value
and one or more cheaper ones, listed in its descriptor (`ConsoleDescriptor.speedKnobs`). The default is `auto`, and
`auto` is what a project saves, so a project made on the handheld opens exact on a desktop: the choice stays with the
host. `auto` is resolved as the graph document is built
([speedKnobs.ts](../packages/retroplug/src/graph/speedKnobs.ts)); a node only ever sees a concrete value.

- `retroplug-sdl --perf-defaults` makes `auto` mean the cheaper value for that process. The muOS launcher passes it.
- Every other host (the standalone without the flag, the plugin, the CLI, the Node host) resolves `auto` to exact.
- An offline render (`retroplug-cli render`, System > Render) always resolves `auto` to exact, on the handheld too: it
  is not deadline-bound, so it renders the reference.
- A value a project sets explicitly wins on every host.
- A knob its console marks exact-when-linked is exact for a system in a link-cable group, whatever it is set to.

The menu shows a speed knob as a plain row, `Auto` first, with no description line under it; what a console's knob
trades is described here, beside its console.
```

- [ ] **Step 5: Check.**
  Run: `node tools/check-doc-links.mjs` Expected: exit 0.

- [ ] **Step 6: Commit.**

```bash
git add spec/03-ts-layer.md spec/06-build-test.md packages/native/test/packs/console-fixture/README.md \
  docs/sdl-standalone.md
git commit -m "docs: speed knobs, auto and --perf-defaults"
```

---

### Task 15: Full verification

Every command must exit 0, seen. A failure is debugged with superpowers:systematic-debugging and fixed in a commit of
its own (message saying what it fixes); nothing is skipped or loosened. Run the long suites in the background with a
notification, one at a time (they share `build/`).

**Files:** none, unless a fix is needed.

- [ ] **Step 1: Static checks.**
  `pnpm typecheck`, `pnpm check:boundaries`, `node tools/check-doc-links.mjs`, `sh -n packaging/muos/RetroPlug/mux_launch.sh`.

- [ ] **Step 2: No help lines, no named pack.** Each must print nothing:

```bash
git diff 29c892f97 -- packages | grep -nE '^\+.*(infoRow\(|readonly help\?|\.help\b|-help`)'
git diff 29c892f97 -- packages cmake tools spec docs/sdl-standalone.md docs/arm64-cross-build.md packaging \
  | grep -niE '^\+.*(mesen|smsggdj|risa)'
git grep -n "RP_API_LEVEL [0-9]" -- packages cmake tools | grep -v "rp_pack.h"
```

  The last one may print the regex lines in `cmake/packs.cmake` (`[0-9]+u$`), which spell no level; anything else is a
  literal level to remove.

- [ ] **Step 3: The suites AGENTS.md names, and the pack modes.**
  `pnpm test`; `pnpm test:native`; `pnpm test:native:packs`; `pnpm test:ui`; `pnpm test:ui:packs`; `pnpm test:plugin`;
  `pnpm test:cli-ts`; `pnpm test:node`; `pnpm sdl:smoke`. The render and parity goldens are part of `pnpm test:native`
  (exact bytes on `linux-x64-gnu13`); with no host flag none may move. If the environment provides
  `RETROPLUG_RESOURCES_DIR`, also run `RP_FAIL_ON_SKIP=1 pnpm test:native parity` and `RP_FAIL_ON_SKIP=1 pnpm test:native render`.

- [ ] **Step 4: The SDK fixture, as CI's `sdk-fixture` job runs it.**
  `cmake --build build --target retroplug-sdk -j$(nproc)` then
  `packages/native/test/packs/console-fixture/tools/ci.sh build/sdk/retroplug-sdk-linux-x64 .superpowers/handheld-port/consolefix-sdk-build`.
  Expected: `ci: passed (linux-x64)`.

- [ ] **Step 5: The cross-build.**
  1. Sysroot: `ls .arm64/sysroot/usr/include/SDL2/SDL.h || ln -s /workspaces/handheld-perf/.arm64 .arm64` (`.arm64` is
     gitignored; never commit it).
  2. Toolchain: `command -v aarch64-linux-gnu-g++-13 qemu-aarch64-static`. If either is missing and
     `sudo -n true` succeeds, install them: `sudo apt-get install -y g++-13-aarch64-linux-gnu qemu-user-static`. If they
     cannot be installed, do not fake the step: record "cross-build not run: <what is missing>" for the report.
  3. `tools/arm-build.sh retroplug-sdl` (background, with a notification; it builds the host's `retroplug-modc` first).
     Expected: exit 0, and the summary line's `max GLIBC_2.38` or lower.

- [ ] **Step 6: Report.** List each command with its exit status, the counts each suite printed, and anything not
  run with its reason. Do not push: the controller and the user decide that.
