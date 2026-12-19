# Handheld performance, part 2: the Game Boy wait-loop skip and PGO. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port the old `feature/handheld-perf-modular` branch's Game Boy wait-loop skip (design section 5, topic D: the
SameBoy core seam, the exact instruction-by-instruction replay, the `idleSkip` knob on the node, the role field and its
speed-knob declaration, a plain `Idle Skip` menu row, re-recorded goldens and menus, the docs) and its SameBoy PGO
(design section 6, topic E: `RETROPLUG_PGO`, `tools/pgo-build.sh`, a pack-free training workload, the spec/07 entry)
onto today's tree.

**Architecture:** D is a third tracked SameBoy patch (`GB_idle_advance`, `GB_idle_can_skip`), a detector/verifier/replay
inside `SameBoySystem` that never names a ROM address, a concrete `off`/`on` knob on the `rp.sameboy.gb` node, and a TS
role field stored as `auto` that part 1's graph build (`graph/speedKnobs.ts`, `ConsoleDescriptor.speedKnobs`) resolves
per host. E is a root-CMake option applied to the `sameboy` core and the `retroplug-sameboy` wrapper only, driven by one
shell script that configures, trains (a `retroplug-cli` session that loads no pack), reconfigures and proves the phase
switch.

**Tech Stack:** C++20 (SameBoy C core, reflect-cpp node settings, Catch2), RGBDS (the test ROM), CMake + Ninja, GCC
profile flags, TypeScript on txiki (zod roles, the menu, the CLI SDK), bash.

---

## Ground rules for every task (read before any task)

- Work in `/workspaces/handheld-port` on branch `feature/handheld-perf-port`. Read
  `/workspaces/handheld-port/.superpowers/handheld-port/constraints.md` first: its rules bind every step below. In short:
  every edit to a tracked file is the Edit or Write tool (never sed/awk/perl/tee/heredoc into a tracked file), no
  python at all, no em dash character anywhere, comments never say "step N", "Task N" or name a plan, wrap at 120
  columns, commits carry no `Co-Authored-By` or any attribution, stage files by name, never `git stash`, never
  `git reset --hard`, never touch `deps/sameboy` with git (it is dirty after a configure: expected), never
  `rm -rf build`, always build with `-j$(nproc)`.
- The old branch lives in the same object store: `git -C /workspaces/handheld-port show 041a9b072:<path>` and
  `git -C /workspaces/handheld-port diff aba3622b0 041a9b072 -- <path>` both work from this worktree. "Copy verbatim
  from X" means: Read X's output (save it under `.superpowers/handheld-port/scratch/` with a shell redirect if that
  helps, the scratch dir is gitignored), then create or edit the tracked file with Write/Edit, applying only the
  adaptations the step lists.
- `build/` is configured (the worktree's setup ran `./build.sh`). The SameBoy pin (`deps/sameboy` 208ba4afa) is the
  same commit the old branch patched, and its two existing patches are byte-identical to the old branch's, so the old
  idle patch applies unchanged (checked: `git -C deps/sameboy apply --check` passes on today's tree).
- The fixture tree is `/workspaces/resources` (the sibling `../resources` every runner defaults to). Native Catch2
  cases read it through the `RETROPLUG_RESOURCES_DIR` environment variable (the convention of
  `packages/native/test/engine-graph/EngineJobs.test.cpp`); TS tests use the `__RESOURCES_DIR__` define, CLI sessions
  the environment variable.
- Part 1 (API level 7, `SpeedKnob` / `ConsoleDescriptor.speedKnobs` in `packages/core/ts/consoles.ts`,
  `packages/retroplug/src/graph/speedKnobs.ts`, `GraphModel.perfDefaults` / `perfDefaultsEverOn` in
  `packages/retroplug/src/graph/buildGraph.ts`, `EngineGraph.setPerfDefaults`, `retroplug-sdl --perf-defaults`, the
  console fixture's knob, `packages/retroplug/test/graph/speed-knobs.test.ts`) must already be committed on this branch
  before Task 5 and Task 6. Tasks 1 to 4 and 7 to 9 do not depend on it.

---

## Task 1: The SameBoy core seam as a third tracked patch

**Files:**
- Create: `cmake/patches/sameboy-idle-advance.patch`
- Modify: `cmake/sameboy.cmake` (the patch comment block and the `foreach` list, lines 12 to 30)
- Modify: `spec/06-build-test.md` (the "`deps/sameboy` is patched at configure, twice." bullet, about line 1934)

- [ ] **Step 1: Show the seam is absent.**
  Run: `grep -c 'GB_idle_advance' /workspaces/handheld-port/deps/sameboy/Core/gb.h`
  Expected: `0`.

- [ ] **Step 2: Create the patch.** Copy verbatim from
  `git -C /workspaces/handheld-port show 041a9b072:cmake/patches/sameboy-idle-advance.patch` into
  `cmake/patches/sameboy-idle-advance.patch` with the Write tool. One adaptation, inside the same line (the hunk's line
  counts must not change): the comment line

  ```
  +   an APU register value on the old branch, and 128 broke display_run.
  ```

  becomes

  ```
  +   an APU register value in RetroPlug's tests, and 128 broke display_run.
  ```

  The file must end with a newline, and every context line must keep its leading space.

- [ ] **Step 3: Check it applies to the pinned core.**
  Run: `git -C /workspaces/handheld-port/deps/sameboy apply --check /workspaces/handheld-port/cmake/patches/sameboy-idle-advance.patch && echo OK`
  Expected: `OK`. (If instead `git -C deps/sameboy apply --reverse --check` succeeds, the patch is already applied from
  an earlier attempt; that is fine too.) If neither succeeds, stop: do not edit `deps/sameboy`; report the error.

- [ ] **Step 4: Apply it at configure.** In `cmake/sameboy.cmake`, with Edit:
  - In the comment block, after the `sameboy-process-statics.patch` bullet (which ends `on first use.`), add:

    ```
    #   - sameboy-idle-advance.patch: GB_idle_advance / GB_idle_can_skip in Core/gb.{c,h}, the wait-loop skip's core seam.
    ```
  - Replace `foreach(_SAMEBOY_PATCH_NAME sameboy-per-channel-audio sameboy-process-statics)` with
    `foreach(_SAMEBOY_PATCH_NAME sameboy-per-channel-audio sameboy-process-statics sameboy-idle-advance)`.

- [ ] **Step 5: Reconfigure and build the core.**
  Run: `cd /workspaces/handheld-port && cmake --build build --target sameboy -j$(nproc) 2>&1 | grep -E 'SameBoy: |error' ; grep -c 'GB_idle_advance\|GB_idle_can_skip' deps/sameboy/Core/gb.h`
  Expected: a line `SameBoy: applied sameboy-idle-advance patch` (the configure reruns because `sameboy.cmake`
  changed), no `error`, and `2` from the grep. `git -C deps/sameboy status --short` now lists seven modified files
  (`Core/apu.c apu.h camera.c random.c sgb.c gb.c gb.h`): expected, never reset them.

- [ ] **Step 6: Document the third patch.** In `spec/06-build-test.md`, replace the bullet that starts
  `- **\`deps/sameboy\` is patched at configure, twice.**` (through `configure. The fix is to regenerate the patch.`)
  with:

  ```
  - **`deps/sameboy` is patched at configure, three times.** `cmake/sameboy.cmake` applies three tracked patches
    idempotently (`git apply --reverse --check` no-ops one already present):
    `cmake/patches/sameboy-per-channel-audio.patch` (the per-channel audio tap, `Core/apu.{c,h}`), then
    `cmake/patches/sameboy-process-statics.patch` (the power-on
    random seed and its enable flag as relaxed atomics in `Core/random.c`, the camera's noise seed in `Core/camera.c`, and
    the SGB's `fm_sin` table built by a load-time constructor in `Core/sgb.c`, so that parallel Game Boy cores in engine
    jobs do not race; it uses GNU `__atomic` builtins, which every compiler of the core has: GCC, Clang, and clang-cl on
    Windows, where `cl` never builds it), and then `cmake/patches/sameboy-idle-advance.patch` (the wait-loop seam,
    `Core/gb.{c,h}`: `GB_idle_advance` asserts and clamps a chunk to 32 cycles and `GB_idle_can_skip` reports IME set
    with no `ei` delay, an enabled interrupt with none pending, ordinary run mode, no DMA, no speed switch and no rewind
    buffer; the wrapper replays a verified wait loop one recorded instruction at a time through it, so 32 is only the
    split size of a step). After any configure `git status` shows seven modified files in `deps/sameboy`: expected. The
    parent repo tracks only the pinned submodule pointer, so the patched files are committed nowhere: never reset, stash
    or commit them, or bump the pointer to absorb them. A bump that invalidates any patch fails loudly at configure. The
    fix is to regenerate the patch.
  ```

  Run: `cd /workspaces/handheld-port && node tools/check-doc-links.mjs`
  Expected: exit 0.

- [ ] **Step 7: Commit.**

  ```
  git add cmake/patches/sameboy-idle-advance.patch cmake/sameboy.cmake spec/06-build-test.md
  git commit -m "build(sameboy): expose GB_idle_advance and GB_idle_can_skip as a tracked patch"
  ```

---

## Task 2: The wait-loop test ROM, assembled at build time

**Files:**
- Create: `packages/sameboy/native/test/roms/idle-wait.asm`
- Modify: `packages/sameboy/native/CMakeLists.txt` (append after the `retroplug_add_test_binary(...)` call, the end of
  the file)

- [ ] **Step 1: Show the target does not exist.**
  Run: `cd /workspaces/handheld-port && cmake --build build --target sameboy-idle-test-rom -j$(nproc) 2>&1 | tail -1`
  Expected: an error naming an unknown target (`build/` is a Makefiles tree: `No rule to make target
  'sameboy-idle-test-rom'`).

- [ ] **Step 2: Create the ROM source.** Copy verbatim from
  `git -C /workspaces/handheld-port show 041a9b072:packages/sameboy/native/test/roms/idle-wait.asm`. One adaptation, in
  line 1: `(docs/handheld-perf-design.md section 5.4)` becomes `(docs/handheld-perf-design.md section 5)`. Nothing else
  changes (it includes `hardware.inc` from `deps/sameboy/BootROMs`, which this pin has; the file assembles with
  today's RGBDS v1.0.1, checked).

- [ ] **Step 3: Add the build rule.** Append to `packages/sameboy/native/CMakeLists.txt` with Edit (after the closing
  `DEFS     RP_MGB_ROM_PATH=...)` line of `retroplug_add_test_binary`):

  ```cmake

  # The wait-loop ROM the [idle] cases drive: assembled from its source on every build. The .gb is never committed;
  # every test uses this copy. rgbfix owns $014F (the global checksum's low byte), and the test patches it per case.
  # rgbfix is found, not required: the ROM is test-only, so a box with rgbasm and rgblink but no rgbfix still configures,
  # and the ROM target is not created there. The test binary then carries no RP_IDLE_ROM_PATH, and the cases that drive
  # the ROM skip with the reason (CI's runners install all of RGBDS, rgbfix included).
  find_program(SAMEBOY_RGBFIX rgbfix)
  set(_idle_rom "${CMAKE_BINARY_DIR}/sameboy-test-roms/idle-wait.gb")
  if(SAMEBOY_RGBFIX)
      add_custom_command(
          OUTPUT "${_idle_rom}"
          COMMAND "${CMAKE_COMMAND}" -E make_directory "${CMAKE_BINARY_DIR}/sameboy-test-roms"
          COMMAND "${RGBASM}" --include "${CMAKE_SOURCE_DIR}/deps/sameboy/BootROMs" -o "${_idle_rom}.o"
              "${CMAKE_CURRENT_SOURCE_DIR}/test/roms/idle-wait.asm"
          COMMAND "${RGBLINK}" -o "${_idle_rom}" "${_idle_rom}.o"
          COMMAND "${SAMEBOY_RGBFIX}" -v -p 0xFF -m 0x00 "${_idle_rom}"
          DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/test/roms/idle-wait.asm"
          COMMENT "rgbasm idle-wait.gb"
          VERBATIM)
      add_custom_target(sameboy-idle-test-rom DEPENDS "${_idle_rom}")
      add_dependencies(retroplug-sameboy-test sameboy-idle-test-rom)
      target_compile_definitions(retroplug-sameboy-test PRIVATE
          RP_IDLE_ROM_PATH="${_idle_rom}")
  endif()
  ```

  (`RGBASM` and `RGBLINK` are the cache variables `cmake/sameboy_bootroms.cmake` finds; it is included before the
  packages.)

- [ ] **Step 4: Build the ROM and check it.**
  Run: `cd /workspaces/handheld-port && cmake --build build --target sameboy-idle-test-rom -j$(nproc) 2>&1 | tail -2 && stat -c %s build/sameboy-test-roms/idle-wait.gb`
  Expected: the build ends without error and prints `32768`.

- [ ] **Step 5: The existing binary still builds and passes.**
  Run: `cd /workspaces/handheld-port && cmake --build build --target retroplug-sameboy-test -j$(nproc) && build/bin/retroplug-sameboy-test`
  Expected: `All tests passed`.

- [ ] **Step 6: Commit.**

  ```
  git add packages/sameboy/native/test/roms/idle-wait.asm packages/sameboy/native/CMakeLists.txt
  git commit -m "test(sameboy): a wait-loop test ROM assembled with RGBDS at build time"
  ```

---

## Task 3: The wait-loop skip in SameBoySystem, with its tests

**Files:**
- Create: `packages/sameboy/native/test/SameBoyIdleSkip.test.cpp`
- Modify: `packages/sameboy/native/test/SameBoySerialTiming.test.cpp`
- Modify: `packages/sameboy/native/CMakeLists.txt` (the test binary's `SOURCES` and its comment)
- Modify: `packages/sameboy/native/src/system/sameboy/SameBoyConfig.hpp`
- Modify: `packages/sameboy/native/src/system/sameboy/SameBoySystem.hpp`
- Modify: `packages/sameboy/native/src/system/sameboy/SameBoySystem.cpp`

Context: the old branch's final state of these files is at 041a9b072. Today's `SameBoySystem.{hpp,cpp}` differ from the
old base (aba3622b0) only by the sink refactor (`sramBytes`/`stateBytes`, `saveSramInto`, `channelLayoutInto`,
`cpuRegistersInto`), so every old hunk lands at the anchor named below; two old hunks touch lines the refactor moved, and
the anchors below already account for that.

- [ ] **Step 1: Write the idle test file.** Copy verbatim from
  `git -C /workspaces/handheld-port show 041a9b072:packages/sameboy/native/test/SameBoyIdleSkip.test.cpp` (738 lines)
  into `packages/sameboy/native/test/SameBoyIdleSkip.test.cpp` with Write. No adaptation: its header already cites
  `docs/handheld-perf-design.md section 5`, it reaches the core only through `SameBoySystem`'s public seams, and its
  real-LSDj case reads `RETROPLUG_RESOURCES_DIR` and SKIPs without it.

- [ ] **Step 2: Add the serial-timing case.** In `packages/sameboy/native/test/SameBoySerialTiming.test.cpp`, with Edit:
  - Inside the anonymous namespace, after the closing `}` of `buildMgb()` and before the comment
    `// Shift a full byte out MSB-first`, insert:

    ```cpp
    #ifdef RP_IDLE_ROM_PATH
    // The idle-skip test ROM with $014F set to `testCase` (the same built image the [idle] cases drive), for the cases
    // that need a wait loop the skip can engage in. `runSerialByte` boots such a case to its wait with no input queued.
    std::vector<std::uint8_t> readIdleRom(std::uint8_t testCase) {
        std::FILE* f = std::fopen(RP_IDLE_ROM_PATH, "rb");
        REQUIRE(f != nullptr);
        std::fseek(f, 0, SEEK_END);
        const long n = std::ftell(f);
        std::fseek(f, 0, SEEK_SET);
        REQUIRE(n > 0x150);
        std::vector<std::uint8_t> bytes(static_cast<std::size_t>(n));
        REQUIRE(std::fread(bytes.data(), 1, bytes.size(), f) == bytes.size());
        std::fclose(f);
        bytes[0x14F] = testCase;
        return bytes;
    }
    #endif

    ```
  - At the end of the file, append the old branch's `SerialRun` struct, `runSerialByte` and the
    `TEST_CASE("idleSkip keeps a host serial byte at its intra-block offset", "[audio][sameboy][serial][idle]")`, copied
    verbatim from the `+` lines of
    `git -C /workspaces/handheld-port diff aba3622b0 041a9b072 -- packages/sameboy/native/test/SameBoySerialTiming.test.cpp`
    (the last hunk), with two adaptations so the binary still builds and the case is a counted skip where rgbfix was
    not found (the old file's `#error` defeated that):
    - Wrap the `SerialRun` struct and `runSerialByte` in `#ifdef RP_IDLE_ROM_PATH` ... `#endif`.
    - Make the test case's body:

      ```cpp
      TEST_CASE("idleSkip keeps a host serial byte at its intra-block offset", "[audio][sameboy][serial][idle]") {
      #ifndef RP_IDLE_ROM_PATH
          SKIP("the idle-wait test ROM is not built: rgbfix was not found at configure time");
      #else
          // (the old case's body, verbatim, from its first comment line to its last CHECK)
      #endif
      }
      ```
  - Do NOT add the old file's `#ifndef RP_IDLE_ROM_PATH` / `#error` block.

- [ ] **Step 3: List the test source.** In `packages/sameboy/native/CMakeLists.txt`, with Edit, in
  `retroplug_add_test_binary(NAME retroplug-sameboy-test ...)` add a line after
  `             test/SameBoyModels.test.cpp         # every SameBoyModel boots + renders`:

  ```
               test/SameBoyIdleSkip.test.cpp       # the wait-loop ROM, detection, the skip and real LSDj
  ```

  and in the comment above that call change `Guards the Game Boy's audio path: the four per-channel taps and the mix
  they re-sum to,` to `Guards the Game Boy's audio path: the four per-channel taps and the mix they re-sum to, the
  wait-loop skip (its exactness, its refusals, real LSDj),` re-wrapping that comment at 120 columns.

- [ ] **Step 4: Build and watch it fail.**
  Run: `cd /workspaces/handheld-port && cmake --build build --target retroplug-sameboy-test -j$(nproc) 2>&1 | grep -m5 error`
  Expected: compile errors such as `'SameBoyIdleSkip' has not been declared`, `no member named 'beginApuWriteLog'`,
  `'idleReplayed'`: the seams do not exist yet.

- [ ] **Step 5: The config knob.** In `SameBoyConfig.hpp`, with Edit:
  - After the `SameBoyHighpass` enum's closing `};`, insert:

    ```cpp

    // Wait-loop skip (docs/handheld-perf-design.md section 5). The TS role's `auto` is resolved before the node sees it,
    // so this enum has no Auto and the TS tuple's position is not its ordinal: "off" is enumerator 0, "on" is 1.
    enum class SameBoyIdleSkip : std::uint32_t {
        Off = 0,
        On  = 1,
    };
    ```
  - In `struct SameBoyConfig`, after `bool                      fastBoot = true;`, insert:

    ```cpp
        // Wait-loop skip: Off executes every instruction; On replays a verified wait loop's recorded instructions instead
        // of executing them. Live; a change needs no restart.
        SameBoyIdleSkip           idleSkip = SameBoyIdleSkip::Off;
    ```

- [ ] **Step 6: The header.** Apply the five hunks of
  `git -C /workspaces/handheld-port diff aba3622b0 041a9b072 -- packages/sameboy/native/src/system/sameboy/SameBoySystem.hpp`
  to today's `SameBoySystem.hpp` with Edit, copying each hunk's `+` lines verbatim:
  1. After the line `std::size_t pendingPresses() const { return pendingButtons_.size(); }`: the
     `armRewindForTest(double seconds)` declaration and its comment.
  2. After `std::uint64_t                stepInstruction() override;` and its blank line: `setIdleSkip` and `idleSkip()`
     with their comment.
  3. After `void serialBroadcastBit() const;` and its blank line: `struct ApuWrite` through `idleOldestVerdictStamp()`.
     Adaptation: the comment `// The one write callback the wrapper installs, for the APU log and (later)
     verification.` loses `(later) `.
  4. In the `private:` section: the old hunk inserted right after `private:`, but today `private:` is followed by the
     `sramBytes()` / `stateBytes()` declarations and a blank line. Insert the old block (from its comment
     `// A loop head is a pc revisited within the last instructions` through
     `std::array<IdleRead, kIdleMaxReads>   verifyReads_{};` and the blank line after it) AFTER
     `std::vector<std::uint8_t> stateBytes() const;` and its blank line, BEFORE the comment
     `// Size stereoAccum_ and chanAccum_ for ...`. Adaptation in that block's `kIdleAdvanceCycles` comment:
     `cycles already changed an APU register value on the old branch where 128 broke display_run.` becomes
     `cycles already changed an APU register value in RetroPlug's tests, where 128 broke display_run.` (re-wrap that
     comment paragraph at 120 columns if the line grows past it).
  5. After `void sizePerBlockBuffers(std::uint32_t frames);`: the blank line and `bool apuLogging_ = false;` through
     `bool idleButtonDue() const;`, before `// Take the front byte of the serial queue`.

- [ ] **Step 7: The implementation.** Apply the seven hunks of
  `git -C /workspaces/handheld-port diff aba3622b0 041a9b072 -- packages/sameboy/native/src/system/sameboy/SameBoySystem.cpp`
  to today's `SameBoySystem.cpp` with Edit, copying each hunk's `+` lines verbatim:
  1. `#include <cstdlib>` after `#include <cstdio>`.
  2. In the first anonymous namespace: `writeMemoryHandler` and `readMemoryHandler` between the closing `}` of
     `serialEnd` and `constexpr float s16ToF32`; and the `idleStatsEnabled()` comment and function after the closing
     `}` of `s16ToF32`, followed by ONE blank line before `} // namespace` (the old hunk left two; keep one).
  3. In `onActivate`, after the `serialOutBits_ = 0;` that is followed by a blank line and
     `// The per-block scratches exist before the first block` (the first of the file's two `serialOutBits_ = 0;`
     lines): the blank line and `samplesElapsed_ = 0;` through `refreshMemoryCallbacks();`.
  4. After the closing `}` of `SameBoySystem::onDeactivate()` and before `void SameBoySystem::onSampleRateChanged`: the
     large block from `void SameBoySystem::refreshMemoryCallbacks()` through the closing `}` of
     `SameBoySystem::idleSkipToTarget`, with one blank line on each side.
  5. Immediately before `void SameBoySystem::channelLayoutInto(rp::Sink<ChannelStream> out) const {` (the old hunk's
     anchor was the old `channelLayout()` signature): `void SameBoySystem::armRewindForTest(double seconds) { ... }` and
     a blank line.
  6. In `SameBoySystem::stepIfBelowTarget`, after `if (audioFrameCount_ >= framesNeeded) return false;`: `++idleSteps_;`
     and the whole detection block (the comment beginning `// Inactive until the boot ROM has finished` through the
     closing `}` of `if (config_.idleSkip == SameBoyIdleSkip::On && ...)`), before the blank line and
     `// Drain queued button transitions`.
  7. In `SameBoySystem::finishBlock`, immediately before the `audioFrameCount_ = 0;` that is followed by
     `// Publish the whole-savestate snapshot the registry reads`: `samplesElapsed_ += frames;` and the
     `if (idleStatsEnabled() && ++idleStatBlocks_ >= 500) { ... }` block (it prints
     `[SameBoySystem] idle skip: N instructions replayed, N loops accepted, N rejected` to stderr).

- [ ] **Step 8: Cross-check the port against a three-way merge.** The result must equal git's own merge of the old
  change onto today's file, apart from the hunks whose anchors moved and the comment adaptations:

  ```
  cd /workspaces/handheld-port && S=.superpowers/handheld-port/scratch/d-merge && mkdir -p $S
  for f in SameBoySystem.cpp SameBoySystem.hpp; do p=packages/sameboy/native/src/system/sameboy/$f
    git show aba3622b0:$p > $S/base-$f; git show 041a9b072:$p > $S/old-$f; git show HEAD:$p > $S/cur-$f
    git merge-file -p $S/cur-$f $S/base-$f $S/old-$f > $S/merged-$f; diff $S/merged-$f $p; done
  ```

  Expected: each `diff` shows only (a) the conflict markers of the merge (`<<<<<<<` / `=======` / `>>>>>>>`) around the
  `private:` block (hpp) and around `armRewindForTest` / `channelLayoutInto` (cpp), where your file has both sides in
  the order step 6.4 and 7.5 give, (b) the adapted comment lines, (c) the single blank line before `} // namespace`.
  Any other difference is a copy mistake: fix it.

- [ ] **Step 9: Build and run the idle cases.**
  Run: `cd /workspaces/handheld-port && cmake --build build --target retroplug-sameboy-test -j$(nproc) && build/bin/retroplug-sameboy-test "[idle]"`
  Expected: exit 0, Catch2's summary showing every case passed but one skipped (`a real LSDj song keeps its APU register stream under idleSkip`,
  `RETROPLUG_RESOURCES_DIR is not set`). Every other `[idle]` case passes: the APU stream identical at identical sample
  indices, the LY-poll / RAM-write / interrupts-off / `di ... ei` loops never skipping, the context-counter (DE) case
  still skipping after replacement, the halt loop, the due button and serial byte landing at their offsets, the linked
  pair never detected, the armed rewind buffer refusing the skip, and the serial-timing case (`delta <= 12`).

- [ ] **Step 10: The real-LSDj comparison.**
  Run: `cd /workspaces/handheld-port && RETROPLUG_RESOURCES_DIR=/workspaces/resources build/bin/retroplug-sameboy-test "a real LSDj song keeps its APU register stream under idleSkip"`
  Expected: passes (not skipped), printing six `[idle-skip] bitbrigade window N (10 s)` lines and a summary line with
  non-zero `replacements`. It takes about a minute.

- [ ] **Step 11: The whole binary.**
  Run: `cd /workspaces/handheld-port && build/bin/retroplug-sameboy-test`
  Expected: exit 0, only the real-LSDj case skipped (the stems, serial and model cases unmoved: with the knob Off the only new work per step
  is one counter increment and one compare).

- [ ] **Step 12: Commit.**

  ```
  git add packages/sameboy/native/test/SameBoyIdleSkip.test.cpp packages/sameboy/native/test/SameBoySerialTiming.test.cpp \
    packages/sameboy/native/CMakeLists.txt packages/sameboy/native/src/system/sameboy/SameBoyConfig.hpp \
    packages/sameboy/native/src/system/sameboy/SameBoySystem.hpp packages/sameboy/native/src/system/sameboy/SameBoySystem.cpp
  git commit -m "perf(sameboy): skip a verified Game Boy wait loop one recorded instruction at a time"
  ```

---

## Task 4: The idleSkip knob on the Game Boy node

**Files:**
- Modify: `packages/sameboy/native/src/system/sameboy/SameBoyNode.cpp` (`struct GameBoySettings`, `config()`, `apply()`)
- Modify: `packages/native/test/engine-graph/SystemNode.test.cpp` (four test cases named below)
- Modify: `packages/sameboy/ts/enums.ts` (the `IDLE_SKIP_VALUES` tuple the settings oracle checks the node against)

- [ ] **Step 1: The tests.** In `packages/native/test/engine-graph/SystemNode.test.cpp`, with Edit (each old snippet
  below occurs once when its context lines are included):
  - In `TEST_CASE("a system node's enum knobs take the labels the role configs spell, and its numbers their ranges", ...)`,
    after `CHECK(*knobSchema(gb, "fastBoot").get("type")->to_string() == "boolean");` insert:

    ```cpp
        // The speed knob's node enum is the TS tuple without "auto", which the graph build resolves before a document
        // reaches the node.
        std::vector<std::string> idleSkipLabels = tsValues("IDLE_SKIP_VALUES");
        REQUIRE(!idleSkipLabels.empty());
        CHECK(idleSkipLabels.front() == "auto");
        idleSkipLabels.erase(idleSkipLabels.begin());
        CHECK(labelsOf(knobSchema(gb, "idleSkip")) == idleSkipLabels);
    ```
  - In `TEST_CASE("a system node gives its core every knob its settings carry as it builds it, before the core first runs", ...)`:
    replace

    ```cpp
                                             R"("model":"mgb","fastBoot":false,"highpass":"off","serialOutCapture":"drive")")))
    ```

    with

    ```cpp
                                             R"("model":"mgb","fastBoot":false,"idleSkip":"on","highpass":"off",)"
                                             R"("serialOutCapture":"drive")")))
    ```

    and replace

    ```cpp
            CHECK(gb->config_.highpass == SameBoyHighpass::Off);
            CHECK(gb->serialOutCapture() == SerialOutCapture::Drive);
            direct->setModel(SameBoyModel::Mgb);
    ```

    with

    ```cpp
            CHECK(gb->config_.highpass == SameBoyHighpass::Off);
            CHECK(gb->idleSkip() == SameBoyIdleSkip::On);
            direct->setIdleSkip(SameBoyIdleSkip::On);
            CHECK(gb->serialOutCapture() == SerialOutCapture::Drive);
            direct->setModel(SameBoyModel::Mgb);
    ```
  - In `TEST_CASE("a node's build carries every knob of its type, checked field by field on the core it built", ...)`:
    after its `cfg.lightTemperature = 0.75;` add `            cfg.idleSkip = SameBoyIdleSkip::On;`; replace its
    `R"("model":"dmgB","fastBoot":false,"highpass":"removeDcOffset",)"` with the two lines
    `R"("model":"dmgB","fastBoot":false,"idleSkip":"on",)"` and `R"("highpass":"removeDcOffset",)"` (same
    indentation); after its `CHECK(gb->config_.lightTemperature == 0.75);` add
    `        CHECK(gb->config_.idleSkip == SameBoyIdleSkip::On);`.
  - In `TEST_CASE("a knob absent from a system node's settings leaves its core as it was built, or as the last document left it", ...)`:
    after its `cfg.lightTemperature = 0.75;` add `            cfg.idleSkip = SameBoyIdleSkip::On;`; replace its
    `R"("model":"mgb","fastBoot":false,"highpass":"removeDcOffset",)"` with `R"("model":"mgb","fastBoot":false,"idleSkip":"on",)"`
    and `R"("highpass":"removeDcOffset",)"`; after its `CHECK(gb->config_.lightTemperature == 0.75);` add
    `        CHECK(gb->config_.idleSkip == SameBoyIdleSkip::On);`; and after the LAST
    `CHECK(gb->config_.highpass == SameBoyHighpass::Off);` of that case (the one after `run(rig, 512, 4);`) add
    `        CHECK(gb->config_.idleSkip == SameBoyIdleSkip::On);  // dropped by the last document: as the first one left it`.

- [ ] **Step 2: Run them and watch them fail.**
  Run: `cd /workspaces/handheld-port && cmake --build build --target retroplug-engine-graph-test -j$(nproc) && build/bin/retroplug-engine-graph-test "[system-node]"`
  Expected: failures: the knob schema has no `idleSkip`, and the built cores report `SameBoyIdleSkip::Off` (the node
  ignores a field it does not declare).

- [ ] **Step 3: The node.** In `SameBoyNode.cpp`, with Edit:
  - In `struct GameBoySettings`, after `std::optional<bool>                                 fastBoot;` (the first one,
    in the settings proper) add
    `    std::optional<knobs::Label<SameBoyIdleSkip>>        idleSkip;  // concrete values only, auto resolved in TS`.
  - In `struct Applied`, after its `std::optional<bool>                                 fastBoot;` add
    `        std::optional<knobs::Label<SameBoyIdleSkip>>        idleSkip;`.
  - Replace `return {model, fastBoot, highpass, colorCorrection, dmgPalette, lightTemperature, serialOutCapture};` with
    `return {model, fastBoot, idleSkip, highpass, colorCorrection, dmgPalette, lightTemperature, serialOutCapture};`.
  - In `config()`, after `if (s.fastBoot) c.fastBoot = *s.fastBoot;` add
    `        if (s.idleSkip) c.idleSkip = knobs::valueOf<SameBoyIdleSkip>(*s.idleSkip);`.
  - In `apply()`, after `if (knobs::moved(to.fastBoot, from.fastBoot)) core->setFastBoot(*to.fastBoot);` add:

    ```cpp
            if (knobs::moved(to.idleSkip, from.idleSkip))
                core->setIdleSkip(knobs::valueOf<SameBoyIdleSkip>(*to.idleSkip));
    ```

- [ ] **Step 4: The TS tuple the oracle reads.** The settings oracle reads the node's labels' source of truth from the
  TS sources, so the tuple lands here (nothing uses it until Task 5). In `packages/sameboy/ts/enums.ts`, with Edit,
  after the line `export type SameBoyHighpass = (typeof HIGHPASS_VALUES)[number];` insert:

  ```ts

  // Wait-loop skip, a speed knob (docs/handheld-perf-design.md sections 3 and 5). Unlike the tuples above, position here
  // is NOT the native ordinal: the native enum (SameBoyConfig.hpp SameBoyIdleSkip) is this tuple without "auto", in
  // order, so "off" is 0 and "on" is 1. "auto" never reaches the node: the graph build resolves it per host.
  export const IDLE_SKIP_VALUES = ["auto", "off", "on"] as const;
  export type SameBoyIdleSkip = (typeof IDLE_SKIP_VALUES)[number];
  ```

- [ ] **Step 5: Run them and watch them pass.**
  Run: `cd /workspaces/handheld-port && cmake --build build --target retroplug-engine-graph-test -j$(nproc) && build/bin/retroplug-engine-graph-test "[system-node]"`
  Expected: `All tests passed`.
  Then the whole binary: `build/bin/retroplug-engine-graph-test`. Expected: `All tests passed` (no document carries
  `idleSkip` yet, so the build-graph goldens are unmoved).

- [ ] **Step 6: Commit.**

  ```
  git add packages/sameboy/native/src/system/sameboy/SameBoyNode.cpp packages/native/test/engine-graph/SystemNode.test.cpp \
    packages/sameboy/ts/enums.ts
  git commit -m "feat(sameboy): the idleSkip knob on the Game Boy node"
  ```

---

## Task 5: idleSkip as a Game Boy speed knob, its menu row and its goldens

Precondition: part 1 is committed. Check: `grep -n 'speedKnobs' /workspaces/handheld-port/packages/core/ts/consoles.ts`
prints the `speedKnobs?:` member of `ConsoleDescriptor`, and `/workspaces/handheld-port/packages/retroplug/src/graph/speedKnobs.ts`
exists. If not, stop and report.

**Files:**
- Modify: `packages/sameboy/ts/app.ts`, `packages/sameboy/ts/consoles.ts`, `packages/sameboy/ts/ui/index.ts`
- Modify: `packages/retroplug/test/graph/speed-knobs.test.ts` (part 1's file)
- Modify: `packages/retroplug/test/menu/leaves.test.ts` (`test("the System submenu shows the SameBoy knobs for GB only", ...)`)
- Modify: `packages/retroplug/test/consoles/cases.ts` (`OWN_FIELDS`), `packages/retroplug/test/consoles/recorded.ts`
  (`RECORDED_KNOBS`)
- Modify (expectations): `packages/retroplug/test/graph/build-graph.test.ts`,
  `packages/retroplug/test/system-settings/store.test.ts`, `packages/retroplug/test/systems/fixtures.ts`,
  `packages/retroplug/test/systems/store-graph.test.ts`, `packages/retroplug/test/systems/store-resources.test.ts`
- Re-record: `packages/retroplug/test/graph/golden/build-graph-roles.json`,
  `packages/retroplug/test/menu/recorded-matrix.json`

- [ ] **Step 1: The speed-knob test.** Append to `packages/retroplug/test/graph/speed-knobs.test.ts` (add
  `import { consoleFor } from "../../src/consoles";` and `import { buildGraph, type GraphSystem } from "../../src/graph/buildGraph";`
  at the top only if the file does not already import those names):

  ```ts
  // The Game Boy's speed knob (docs/handheld-perf-design.md sections 3 and 5): what its descriptor declares, and what the
  // graph build writes for each stored value, host bit and link group.
  const gameBoy = (coreConfig?: Record<string, unknown>, linkGroup = 0): GraphSystem => ({
    id: 1, platform: "gb", type: "rp.sameboy.gb", linkGroup, exportMode: 0, resources: { rom: 1 }, romName: "rom1",
    pipeline: [], ...(coreConfig ? { coreConfig } : {}),
  });

  /** The settings `buildGraph` gives the lone Game Boy's node, on a host with or without the performance defaults. */
  function gameBoySettings(system: GraphSystem, perfDefaults?: boolean): Record<string, unknown> {
    const { document } = buildGraph({
      systems: [system],
      routing: "stereo",
      shape: { kind: "multi", channels: 2 },
      ...(perfDefaults === undefined ? {} : { perfDefaults }),
    });
    return (document.nodes.find((n) => n.id === "sys-1")?.settings ?? {}) as Record<string, unknown>;
  }

  test("the Game Boy's idleSkip is a speed knob: off by default, on under the perf defaults, off on a cable", () => {
    expect(consoleFor("rp.sameboy.gb")?.speedKnobs?.idleSkip)
      .toEqual({ exact: "off", perf: "on", exactWhenLinked: true });
    const idle = (s: Record<string, unknown>) => s.idleSkip;
    expect(idle(gameBoySettings(gameBoy({ idleSkip: "auto" })))).toBe("off");
    expect(idle(gameBoySettings(gameBoy({ idleSkip: "auto" }), true))).toBe("on");
    // An explicit value wins on every host.
    expect(idle(gameBoySettings(gameBoy({ idleSkip: "on" }), false))).toBe("on");
    expect(idle(gameBoySettings(gameBoy({ idleSkip: "off" }), true))).toBe("off");
    // A link-cable member runs exact, whatever it stores.
    expect(idle(gameBoySettings(gameBoy({ idleSkip: "on" }, 1), true))).toBe("off");
    expect(idle(gameBoySettings(gameBoy({ idleSkip: "auto" }, 1), true))).toBe("off");
    // A config saved before the knob existed names none: written as nothing on an exact host, the fast value on a perf
    // host.
    expect("idleSkip" in gameBoySettings(gameBoy({ model: "dmgB" }))).toBe(false);
    expect(idle(gameBoySettings(gameBoy({ model: "dmgB" }), true))).toBe("on");
  });
  ```

  (`perfDefaults` is part 1's `GraphModel` field. If part 1 named it differently, use part 1's name and say so in your
  report.)

- [ ] **Step 2: The menu test.** In `packages/retroplug/test/menu/leaves.test.ts`, in
  `test("the System submenu shows the SameBoy knobs for GB only", ...)`, after
  `expect(findItem(gbMenu, "sys-model")).toBeTruthy();` insert:

  ```ts
    // The speed knob is a plain row, Auto first, with no description row under it.
    expect(findItem(gbMenu, "sys-idle-skip")?.label).toBe("Idle Skip: Auto");
    expect(gbMenu.map((i) => i.id).filter((id) => id.startsWith("sys-idle-skip"))).toEqual(["sys-idle-skip"]);
  ```

  and after `expect(findItem(fixMenu, "sys-model")).toBe(undefined);` insert
  `  expect(findItem(fixMenu, "sys-idle-skip")).toBe(undefined);`.

- [ ] **Step 3: Run them and watch them fail.**
  Run: `cd /workspaces/handheld-port && pnpm test graph/speed-knobs menu/leaves 2>&1 | grep -E '^(not ok|# )' | head`
  Expected: `not ok` for the two new cases (no `idleSkip` speed knob, no `sys-idle-skip` row).

- [ ] **Step 4: The role, the descriptor and the row.** (`IDLE_SKIP_VALUES` is already in
  `packages/sameboy/ts/enums.ts`, from Task 4.) With Edit:
  - `packages/sameboy/ts/app.ts`: the enums import becomes
    `import { MODEL_VALUES, HIGHPASS_VALUES, IDLE_SKIP_VALUES, COLOR_CORRECTION_VALUES, DMG_PALETTE_VALUES } from "./enums";`
    (split over lines if past 120 columns), and after `fastBoot: boolField(true),` add:

    ```ts
        // The wait-loop skip, a speed knob (docs/handheld-perf-design.md sections 3 and 5). "auto" is what a project
        // saves, so the choice stays with the host: the graph build resolves it to "on" under `retroplug-sdl
        // --perf-defaults` and to "off" on every other host and in an offline render, and an explicit value wins on every
        // host. A system in a link-cable group always runs "off" (the descriptor's exactWhenLinked). Live, and additive: a
        // project saved before it has no field, which reads as "auto".
        idleSkip: enumField(IDLE_SKIP_VALUES, "auto"),
    ```
  - `packages/sameboy/ts/consoles.ts`: add `IDLE_SKIP_VALUES,` to the enums import (after `HIGHPASS_VALUES,`); in
    `settingFields` after `fastBoot: flag,` add `    idleSkip: label(IDLE_SKIP_VALUES),`; after `configParams: [],` add:

    ```ts
      // The wait loop's `auto`: off everywhere but a `--perf-defaults` host, and always off for a link-cable member.
      speedKnobs: { idleSkip: { exact: "off", perf: "on", exactWhenLinked: true } },
    ```
  - `packages/sameboy/ts/ui/index.ts`: add `IDLE_SKIP_VALUES,` to the enums import (after `HIGHPASS_VALUES,`); after
    `const DMG_PALETTE_NAMES = ["Grey", "DMG", "MGB", "GBL"];` add
    `/** The wait-loop skip's choices in IDLE_SKIP_VALUES' order: Auto is the host's pick, and what a project saves. */`
    and `const IDLE_SKIP_NAMES = ["Auto", "Off", "On"];`; in `SAMEBOY_ROWS` after the `sys-fastboot` row add:

    ```ts
      {
        id: "sys-idle-skip",
        label: "Idle Skip",
        role: "sameboy",
        key: "idleSkip",
        choices: choices(IDLE_SKIP_VALUES, IDLE_SKIP_NAMES),
      },
    ```

    No `help` field and no description row: the trade is documented in `docs/sdl-standalone.md` (Task 6).

- [ ] **Step 5: The new cases pass.**
  Run: `cd /workspaces/handheld-port && pnpm test graph/speed-knobs menu/leaves`
  Expected: exit 0.

- [ ] **Step 6: The knob table.** In `packages/retroplug/test/consoles/cases.ts`, `OWN_FIELDS["rp.sameboy.gb"]` gains
  `"idleSkip"` after `"fastBoot"` (keep it under 120 columns; one field a line is fine). In
  `packages/retroplug/test/consoles/recorded.ts`, before the `];` that closes `RECORDED_KNOBS` (right after the row
  `["rp.sameboy.gb", "nope", "\"/sd\"", "-", "-", "-", false],`), add the 26 `idleSkip` rows copied verbatim from the
  `+` lines of `git -C /workspaces/handheld-port show 701433385 -- packages/retroplug/test/consoles/recorded.ts`
  (from `["rp.sameboy.gb", "idleSkip", "undefined", ...]` to `["rp.sameboy.gb", "idleSkip", "\"/sd\"", ...]`; every
  row is dropped `true` with `-` answers except `"\"auto\""`, which answers `"\"auto\""` and dropped `false`), with the
  comment above them replaced by
  `  // idleSkip, the Game Boy's speed knob, postdates the pre-descriptor record: these rows are systemKnobs' answers.`

- [ ] **Step 7: The expectations a parsed role config moves.** A role config parsed by the `sameboy` schema now carries
  `idleSkip: "auto"`, and a document built on a host without the performance defaults gives its node `idleSkip: "off"`.
  With Edit, add exactly these fields after `fastBoot` in each object:
  - `packages/retroplug/test/systems/fixtures.ts`, `sameboyRoleConfig`: `idleSkip: "auto",`.
  - `packages/retroplug/test/system-settings/store.test.ts`, the `canon({...})` after `romName: "a", model: "sgb",`:
    `idleSkip: "off",`.
  - `packages/retroplug/test/systems/store-resources.test.ts`, the `canon({...})` with `sram: "res:2"`: `idleSkip: "off",`.
  - `packages/retroplug/test/systems/store-graph.test.ts`, the
    `canon({ model: "dmgB", fastBoot: true, highpass: "removeDcOffset", ... })` (about line 283): `idleSkip: "off",`
    (break the object over lines if it passes 120 columns).
  - `packages/retroplug/test/graph/build-graph.test.ts`, the `sys-1` expectation in
    `test("each system node's settings carry its core config's setting fields, ...")` (about line 705):
    `idleSkip: "off",` (break that `settings` object over lines, one field a line, as it passes 120 columns).

- [ ] **Step 8: Re-record the role goldens.**
  Run: `cd /workspaces/handheld-port && RP_GOLDEN_UPDATE=1 pnpm test graph/build-graph-role-goldens; pnpm test graph/build-graph-role-goldens && git diff -U0 packages/retroplug/test/graph/golden/build-graph-roles.json | grep '^[-+] ' | grep -v idleSkip`
  Expected: the second run exits 0, and the last grep prints nothing: the golden gains only `"idleSkip": "off"` on the
  Game Boy nodes that carry a role config. Anything else moved: stop and report.

- [ ] **Step 9: Re-record the menu matrix, one named case at a time.**
  Run: `cd /workspaces/handheld-port && pnpm test menu/recorded-trees 2>&1 | grep '^not ok' | sed 's/^not ok [0-9]* - //; s/:.*//' | sort -u`
  Expected: the names of the cases whose tree has a Game Boy System submenu. Then run, with those names comma-joined:
  `RP_MENU_MATRIX_UPDATE=<name1>,<name2>,... pnpm test menu/recorded-trees` (this run fails the cases it rewrites, by
  design), then `pnpm test menu/recorded-trees`. Expected: exit 0. Then inspect
  `git diff packages/retroplug/test/menu/recorded-matrix.json`: every added line belongs to a `sys-idle-skip` cycler
  (its tree item `Idle Skip: Auto` and its `rows` entry, whose steps write the `sameboy` role's `idleSkip` to `off`,
  `on`, `auto`), and no removed line carries content (at most a `}` that gained a comma). No help or description row is
  added anywhere. If any other row moved, stop and report.

- [ ] **Step 10: The whole pure tier, and the native goldens' schema check.**
  Run: `cd /workspaces/handheld-port && pnpm test`
  Expected: exit 0. If a case fails only because a `sameboy` role config now carries `idleSkip: "auto"` or a Game Boy
  node's settings carry `idleSkip: "off"`, add the field there the way Step 7 did and list the file in your report;
  any other failure: stop and report.
  Then run: `cd /workspaces/handheld-port && cmake --build build --target retroplug-engine-graph-test -j$(nproc) && build/bin/retroplug-engine-graph-test`
  Expected: `All tests passed` (BuildGraphGoldens holds the re-recorded documents to the node's schema, which has
  `idleSkip` since Task 4, and Task 4's oracle check now finds `IDLE_SKIP_VALUES`).

- [ ] **Step 11: Commit.**

  ```
  git add packages/sameboy/ts/app.ts packages/sameboy/ts/consoles.ts \
    packages/sameboy/ts/ui/index.ts packages/retroplug/test/graph/speed-knobs.test.ts \
    packages/retroplug/test/menu/leaves.test.ts packages/retroplug/test/consoles/cases.ts \
    packages/retroplug/test/consoles/recorded.ts packages/retroplug/test/graph/build-graph.test.ts \
    packages/retroplug/test/system-settings/store.test.ts packages/retroplug/test/systems/fixtures.ts \
    packages/retroplug/test/systems/store-graph.test.ts packages/retroplug/test/systems/store-resources.test.ts \
    packages/retroplug/test/graph/golden/build-graph-roles.json packages/retroplug/test/menu/recorded-matrix.json
  git commit -m "feat(sameboy): idleSkip is a Game Boy speed knob with a plain System menu row"
  ```

  (Add any file Step 10 had to touch.)

---

## Task 6: The idle skip in the docs and specs

**Files:**
- Modify: `docs/sdl-standalone.md` (the Idle Skip paragraph at the end of part 1's speed-knob section, and a
  diagnostics section before `## Build / run`)
- Modify: `spec/02-native-host.md` (the `rp.sameboy.gb` row about line 538, and the knob paragraph about line 563)
- Modify: `spec/04-roles-protocol-nodes.md` (the `sameboy` role row, line 159)
- Modify: `spec/03-ts-layer.md` (part 1's speed-knob paragraph names the Game Boy's knob)

- [ ] **Step 1: Show the docs lack it.**
  Run: `cd /workspaces/handheld-port && grep -c 'idleSkip\|Idle Skip\|RETROPLUG_IDLE_STATS' docs/sdl-standalone.md spec/02-native-host.md spec/04-roles-protocol-nodes.md`
  Expected: `0` for each file.

- [ ] **Step 2: `docs/sdl-standalone.md`, the speed settings.** Part 1 adds the section
  `## Speed knobs, \`auto\` and \`--perf-defaults\`` (before `## Build / run`), which already explains `auto`, the
  host bit, offline renders, explicit values and exact-when-linked, and ends "what a console's knob trades is described
  here, beside its console." Append to the END of that section only the `**Idle Skip (Game Boy).**` paragraph from the
  block below (with a blank line before it). If that section is absent (part 1 not merged), stop and report: this task
  depends on it. The block, for reference, is the whole section this doc would carry on its own:

  ```md
  ## Speed settings

  Some settings trade emulation work for speed on a slow host. Each is a role field whose stored value may be `auto`, and
  a project saves `auto`, so the choice stays with the host the project is opened on:

  - `retroplug-sdl --perf-defaults` makes `auto` mean the fast value for that process. The muOS launcher passes it.
  - Every other host (the desktop standalone without the flag, the plugin, the CLI, the Node host) resolves `auto` to
    the exact value, and so does every offline render (`retroplug-cli render`, System > Render), on the handheld too.
  - A value set explicitly in a project wins on every host.

  | Setting | Menu row | Values | The fast value |
  |---|---|---|---|
  | Game Boy `idleSkip` | System > Idle Skip | Auto, Off, On | On |

  **Idle Skip (Game Boy).** On replays a verified wait loop instead of emulating it. When the CPU circles a loop that
  reads only ROM, WRAM or HRAM and writes nothing, with interrupts enabled and none pending, SameBoy records one
  iteration's instructions and from then on advances the clock by each recorded instruction's cycles instead of
  executing it, stopping on the instruction boundary where an interrupt, a queued button or a host serial byte is due.
  It is exact in output: the same audio register writes land at the same samples as with Off. A Game Boy on a link
  cable always runs Off, whatever the row says. ([handheld-perf-design.md](handheld-perf-design.md) section 5.)
  ```

- [ ] **Step 3: `docs/sdl-standalone.md`, the diagnostics.** Insert immediately before `## Build / run`:

  ```md
  ## Diagnostics

  Two environment variables make a run print its own numbers. Both are off by default and both are diagnostics: neither
  changes what plays, and both print to stderr, so a device run (which is killed at the end, so no destructor log would
  print) carries its own evidence.

  - `RETROPLUG_SDL_AUDIO_STATS=1`: `AudioHost` prints one line every few seconds with the audio thread's load, its worst
    block, the real frames/s the backend pulled and the underrun count. This is the line a device run is judged on
    ("~48k frames/s and 0 underruns").
  - `RETROPLUG_IDLE_STATS=1`: `SameBoySystem` prints `[SameBoySystem] idle skip: N instructions replayed, N loops
    accepted, N rejected` every 500 blocks (about 5 s at 48 kHz and 512-frame blocks), per Game Boy: the Idle Skip's
    evidence on a device.
  ```

- [ ] **Step 4: spec/02.** In `spec/02-native-host.md`, the node table row for `rp.sameboy.gb` (about line 538):
  replace

  ```
  `romName`, `model`, `fastBoot`, `highpass`,
  ```

  with

  ```
  `romName`, `model`, `fastBoot`, `idleSkip`, `highpass`,
  ```

  Then in the knob paragraph below the table (about line 563), replace the line

  ```
    list. `serialOutCapture` is `off`, `listen` (master sync) or `drive` (MI.OUT). `gain` is dB from -90 to 12, default 0;
  ```

  with

  ```
    list. `serialOutCapture` is `off`, `listen` (master sync) or `drive` (MI.OUT); `idleSkip` is `off` or `on` (the Game
    Boy's wait-loop skip, [handheld-perf-design.md](../docs/handheld-perf-design.md) section 5: the role's `auto` never
    reaches the node, the graph build resolves it), and it is live: a change reaches the core at its next block without
    a restart, as the display knobs do. `gain` is dB from -90 to 12, default 0;
  ```

  (Two leading spaces: the paragraph is a list item's continuation.)

- [ ] **Step 5: spec/04.** In `spec/04-roles-protocol-nodes.md`, the `sameboy` role row (line 159; table rows are one
  line, so the 120-column wrap does not apply inside it): replace

  ```
  plus the display group (`colorCorrection`, `dmgPalette`, `lightTemperature`) |
  ```

  with

  ```
  plus the display group (`colorCorrection`, `dmgPalette`, `lightTemperature`), and `idleSkip` (`"auto"`; `auto` / `off` / `on`, a speed knob the graph build resolves per host: `on` under `retroplug-sdl --perf-defaults`, `off` everywhere else and in an offline render, and always `off` in a link-cable group) |
  ```

- [ ] **Step 6: spec/03.** Part 1's paragraph in "The engine's graph" says
  ``resolves a speed knob (a setting field a console lists in its descriptor's`` / `` `speedKnobs`) that a core config
  leaves at `auto` ``. With Edit, make that parenthesis
  ``(a setting field a console lists in its descriptor's `speedKnobs`, such as the Game Boy's `idleSkip`)`` and
  re-wrap the paragraph's lines at 120 columns. (Run `grep -n 'speedKnobs' spec/03-ts-layer.md` to find it.)

- [ ] **Step 7: Check the links.**
  Run: `cd /workspaces/handheld-port && node tools/check-doc-links.mjs`
  Expected: exit 0.

- [ ] **Step 8: Commit.**

  ```
  git add docs/sdl-standalone.md spec/02-native-host.md spec/03-ts-layer.md spec/04-roles-protocol-nodes.md
  git commit -m "docs: the Game Boy idle skip, its speed setting and the stats variables"
  ```


---

## Task 7: RETROPLUG_PGO on the SameBoy core and its wrapper

**Files:**
- Modify: `CMakeLists.txt` (root; a new block after the `RETROPLUG_PROFILE` block, before `# tell LVGL where to find
  its config file.`)
- Modify: `cmake/sameboy.cmake` (append at the end)
- Modify: `packages/sameboy/native/CMakeLists.txt` (append at the end)
- Modify: `.gitignore` (after `/build-prof/`)

- [ ] **Step 1: Show the option is absent.**
  Run: `cd /workspaces/handheld-port && grep -c 'RETROPLUG_PGO\|retroplug_pgo' CMakeLists.txt cmake/sameboy.cmake packages/sameboy/native/CMakeLists.txt`
  Expected: `0` for each.

- [ ] **Step 2: The option.** In the root `CMakeLists.txt`, insert after the `if(RETROPLUG_PROFILE) ... endif()` block
  (and its blank line):

  ```cmake
  # --- PGO for the SameBoy core and its wrapper (docs/handheld-perf-design.md section 6). One build directory, two
  # phases (tools/pgo-build.sh drives them):
  #   gen: compile `sameboy` and `retroplug-sameboy` with profile counters; a training workload runs the real core, and
  #        each object's .gcda is written beside it.
  #   use: recompile them with the profile.
  # The flags also go on every consumer's LINK line: in gen the link is what pulls libgcov in, and under link-time
  # optimisation the codegen and the profile read happen at link time. GCC only: this is GCC's profile format, which
  # neither MSVC nor clang reads. Off by default, so ./build.sh, the dev loop, CI and release.yml are unchanged. The
  # option and retroplug_pgo() live here, not in cmake/packages.cmake (which the pack SDK ships), so no pack is built
  # with them: a pack that wants PGO builds its own, and this option's name is not a contract.
  set(RETROPLUG_PGO "off" CACHE STRING "PGO for the sameboy core and retroplug-sameboy: off | gen | use (GCC only)")
  set_property(CACHE RETROPLUG_PGO PROPERTY STRINGS off gen use)
  # A cache entry keeps the spelling it was given: accept OFF/GEN/USE from the command line as the same values.
  string(TOLOWER "${RETROPLUG_PGO}" RETROPLUG_PGO_LOWER)
  set(RETROPLUG_PGO_FLAGS "")
  if(NOT RETROPLUG_PGO_LOWER STREQUAL "off")
      if(NOT CMAKE_C_COMPILER_ID STREQUAL "GNU" OR NOT CMAKE_CXX_COMPILER_ID STREQUAL "GNU")
          message(FATAL_ERROR
              "RETROPLUG_PGO=${RETROPLUG_PGO} needs GCC, but this configure uses C='${CMAKE_C_COMPILER_ID}' "
              "CXX='${CMAKE_CXX_COMPILER_ID}'. Pass -DRETROPLUG_PGO=off (the default), or configure with GCC.")
      endif()
      if(RETROPLUG_PGO_LOWER STREQUAL "gen")
          # single: plain, non-atomic counters. The training session steps a core on one thread, so nothing is lost,
          # and the counters themselves are cheaper than the atomic ones.
          set(RETROPLUG_PGO_FLAGS -fprofile-generate -fprofile-update=single)
      elseif(RETROPLUG_PGO_LOWER STREQUAL "use")
          # correction: tolerate the counters' lossy sums. missing-profile: the flags ride every consumer's link line,
          # so every other object on that line has no profile, which is expected rather than a warning worth reading.
          # partial-training (GCC 10+): code the corpus never ran (another model, a link cable, CGB double speed)
          # keeps its normal optimisation instead of being optimised for size on a zero count; the speed table's
          # held-out song is the check on it.
          set(RETROPLUG_PGO_FLAGS -fprofile-use -fprofile-correction -fprofile-partial-training -Wno-missing-profile)
      else()
          message(FATAL_ERROR "RETROPLUG_PGO must be off, gen or use (got '${RETROPLUG_PGO}')")
      endif()
      message(STATUS "PGO (sameboy + retroplug-sameboy): ${RETROPLUG_PGO_LOWER} -> ${RETROPLUG_PGO_FLAGS}")
  endif()

  # Apply the phase to one target. PRIVATE compile options carry the counters (gen) or the profile read (use);
  # INTERFACE link options put the matching flag on every binary that links the archive, which is where libgcov comes
  # from in gen.
  function(retroplug_pgo target)
      if(NOT RETROPLUG_PGO_FLAGS)
          return()
      endif()
      target_compile_options(${target} PRIVATE ${RETROPLUG_PGO_FLAGS})
      target_link_options(${target} INTERFACE ${RETROPLUG_PGO_FLAGS})
  endfunction()

  ```

- [ ] **Step 3: The two targets.** Append to `cmake/sameboy.cmake`:

  ```cmake

  # PGO (RETROPLUG_PGO in the root CMakeLists): the phase's flags on this core only, its compile line and its consumers'
  # link lines. The root refuses the option on any compiler that is not GCC, so the Windows clang-cl branch above never
  # sees it on.
  retroplug_pgo(sameboy)
  ```

  Append to `packages/sameboy/native/CMakeLists.txt`:

  ```cmake

  # PGO for the wrapper as well as the core: its wait-loop skip is the code the idleSkip knob exists for, and it sits
  # outside deps/sameboy.
  retroplug_pgo(retroplug-sameboy)
  ```

  In `.gitignore`, after `/build-prof/` add:

  ```
  # the PGO build dir (tools/pgo-build.sh)
  /build-pgo/
  ```

- [ ] **Step 4: A bad value and a non-GCC compiler are refused.**
  Run: `cd /workspaces/handheld-port && cmake -S . -B build-pgo -G Ninja -DCMAKE_BUILD_TYPE=Release -DRETROPLUG_PGO=bogus 2>&1 | grep -m1 'RETROPLUG_PGO must be'`
  Expected: `RETROPLUG_PGO must be off, gen or use (got 'bogus')`.
  Run: `cd /workspaces/handheld-port && CC=clang CXX=clang++ cmake -S . -B build-pgo-clangcheck -G Ninja -DRETROPLUG_PGO=gen 2>&1 | grep -m1 'needs GCC'; rm -rf /workspaces/handheld-port/build-pgo-clangcheck`
  Expected: a line containing `RETROPLUG_PGO=gen needs GCC`. (That scratch dir is yours; remove it by that exact path
  only.)

- [ ] **Step 5: gen and use reach the two targets and nothing else.**
  Run: `cd /workspaces/handheld-port && cmake -S . -B build-pgo -G Ninja -DCMAKE_BUILD_TYPE=Release -DRETROPLUG_PGO=gen -DCMAKE_EXPORT_COMPILE_COMMANDS=ON 2>&1 | grep 'PGO (sameboy'`
  Expected: `-- PGO (sameboy + retroplug-sameboy): gen -> -fprofile-generate;-fprofile-update=single`.
  Then check the compile database (node, no python):

  ```
  node -e '
    const db = require("/workspaces/handheld-port/build-pgo/compile_commands.json");
    const flag = process.argv[1];
    const has = (re) => db.filter((c) => re.test(c.file)).map((c) => c.command.includes(flag));
    const core = has(/deps\/sameboy\/Core\/gb\.c$/), wrap = has(/sameboy\/SameBoySystem\.cpp$/);
    const other = has(/packages\/native\/src\/host\/engine\/Engine\.cpp$/);
    console.log(JSON.stringify({ core, wrap, other }));
    process.exit(core.some(Boolean) && wrap.some(Boolean) && !other.some(Boolean) ? 0 : 1);
  ' -- -fprofile-generate
  ```

  Expected: `{"core":[true],"wrap":[true],"other":[false]}` and exit 0. (If a file compiles into several targets its
  array has several entries; the `sameboy` and `retroplug-sameboy` ones must be `true`, and if any `false` appears in
  `core` or `wrap`, find which target that command belongs to (its `-o` path) and say so in your report: only those
  two targets are profiled, by design.) Reconfigure with `-DRETROPLUG_PGO=use`, rerun the node check with `-- -fprofile-use`:
  same shape, exit 0. Reconfigure with `-DRETROPLUG_PGO=off`: the same check with `-- -fprofile` exits 1 with every
  entry `false`. Leave `build-pgo` configured (Task 9 reuses it). Do not build it here.

- [ ] **Step 6: The normal build is untouched.**
  Run: `cd /workspaces/handheld-port && cmake --build build --target retroplug-sameboy-test -j$(nproc) && grep -rl -e '-fprofile' build --include=flags.make --include=link.txt | head -3`
  Expected: the build succeeds and the grep prints nothing (`build/` stays at the default `off`).

- [ ] **Step 7: Commit.**

  ```
  git add CMakeLists.txt cmake/sameboy.cmake packages/sameboy/native/CMakeLists.txt .gitignore
  git commit -m "build(pgo): RETROPLUG_PGO gen and use on the SameBoy core and its wrapper"
  ```

---

## Task 8: The training workload and the speed table

**Files:**
- Create: `tools/pgo/train.ts`
- Create: `tools/pgo/report.ts`

- [ ] **Step 1: Show neither exists.**
  Run: `cd /workspaces/handheld-port && node tools/build-session.js tools/pgo/train.ts .superpowers/handheld-port/scratch/pgo-train.js 2>&1 | tail -1`
  Expected: an esbuild error that the entry point `tools/pgo/train.ts` cannot be found.

- [ ] **Step 2: Write `tools/pgo/train.ts`.** It is the old branch's
  (`git -C /workspaces/handheld-port show 041a9b072:tools/pgo/train.ts`) reduced to SameBoy: no pack, no NES, no
  Master System, no risa. Create it with exactly this content:

  ```ts
  // The PGO training workload (docs/handheld-perf-design.md section 6): one CLI session runs every scenario on the
  // SameBoy core, each with the wait-loop skip on and off, so a profile built from it carries the code a handheld runs
  // while the exact path stays warm enough to be optimised too. It loads no pack: mGB is the embedded synth
  // (packages/mgb/rom/mGB.gb, baked into the binary), and the LSDj scenarios run from the local fixture tree when it is
  // there. Each scenario is one system, added, driven, timed and removed, so the next add pairs the same sibling .sav.
  //
  // Run it as a bundle, by path, never through `retroplug-cli run`: that spawns a second copy of the binary
  // (cli/childSession.ts), which an aarch64 build trained under qemu-user cannot do without a binfmt handler.
  //   node tools/build-session.js tools/pgo/train.ts build-pgo/pgo-train.js
  //   build-pgo/bin/retroplug-cli build-pgo/pgo-train.js
  //
  // Env:
  //   RP_PGO_MEASURE=0  run each scenario's training passes and print a PGO-TRAINED line instead of a timed one (an
  //                     instrumented build's speed says nothing)
  //   RP_PGO_MS=<n>     the measured window per pass, 1500 by default
  //   RP_PGO_ONLY=<sub> only scenarios whose name contains <sub> (iteration)
  //   RP_PGO_REPO=<dir> the repository root, "." by default
  //   RETROPLUG_RESOURCES_DIR=<dir>  the sibling fixture tree, <repo>/../resources by default (the test runners'
  //                     default); without its LSDj carts those scenarios print a skip

  import { Button, runSession } from "retroplug-cli";
  import type { Session } from "retroplug-cli";

  declare const tjs: { env?: Record<string, string> };

  const env = (name: string): string | undefined => {
    try {
      return tjs.env?.[name];
    } catch {
      return undefined;
    }
  };
  const envInt = (name: string, def: number): number => {
    const raw = env(name);
    const n = raw === undefined ? NaN : Number.parseInt(raw, 10);
    return Number.isFinite(n) ? n : def;
  };

  const REPO = env("RP_PGO_REPO") ?? ".";
  const RES = env("RETROPLUG_RESOURCES_DIR") ?? `${REPO}/../resources`;
  const MEASURE_MS = Math.max(200, envInt("RP_PGO_MS", 1500));
  const MEASURING = env("RP_PGO_MEASURE") !== "0";
  const ONLY = env("RP_PGO_ONLY") ?? "";

  // A chunk is the input granularity (one MIDI stage) and the render unit.
  const CHUNK_MS = 100;
  const CHUNKS = Math.max(2, Math.round(MEASURE_MS / CHUNK_MS));
  const BOOT_MS = 1200; // past mGB's splash and the boot savestate's capture
  // test-native/parity/lsdj.ts's LSDJ_BOOT_MS: a valid battery skips LSDj's self-test, and START plays only from the song
  // screen, which the cart reaches seconds after power-on.
  const LSDJ_BOOT_MS = 6000;
  const SETTLE_MS = 400; // after the play press, before the measured window
  const MEASURE_REPEATS = 3; // every measured scenario is timed best of three
  const HANDHELD_WEIGHT = 2; // the handheld knob gets twice the exact one's training passes
  const EXACT_WEIGHT = 1;
  const AUDIO_FLOOR = 1e-4; // a scenario that should play below this peak never started

  const SCALE = [60, 62, 64, 65, 67, 69, 71, 72];

  /** A note on every channel in `channels` every `everyChunks` measured chunks, each held one chunk, the released one
   *  being the scale's previous step. Stateless on purpose: the measured passes compare their PCM byte for byte (each
   *  one re-enters the window from the same savestate), so every pass must stage the same notes. */
  function midiPattern(channels: number[], everyChunks: number): (chunk: number) => number[][] {
    return (chunk) => {
      if (chunk % everyChunks !== 0) return [];
      const step = (chunk / everyChunks) % SCALE.length;
      const note = SCALE[step];
      const released = SCALE[(step + SCALE.length - 1) % SCALE.length];
      const out: number[][] = [];
      for (const ch of channels) {
        out.push([0x80 | ch, released, 0]);
        out.push([0x90 | ch, note, 100]);
      }
      return out;
    };
  }

  /** The Game Boy's speed knob as one scenario runs it, and its training weight. */
  interface KnobSet {
    name: string;
    weight: number;
    fields: Record<string, string>;
  }

  const GB_HANDHELD: KnobSet = { name: "on", weight: HANDHELD_WEIGHT, fields: { idleSkip: "on" } };
  const GB_EXACT: KnobSet = { name: "off", weight: EXACT_WEIGHT, fields: { idleSkip: "off" } };

  interface Scenario {
    name: string;
    weight: number;
    knobs: KnobSet;
    /** A stopped cart may be legitimately silent; a playing or MIDI-driven one that is silent is a failed scenario. */
    expectAudio: boolean;
    /** Measured in the table but never trained on: the profile's generalisation check. */
    heldOut?: boolean;
    /** Add the system and apply its knob; null (the skip is already printed) when its ROM is not in this tree. */
    open: (s: Session) => number | null;
    /** Boot it, reach the screen, start playing: outside the measured window. */
    prepare: (s: Session, id: number) => void;
    /** One measured chunk: stage whatever input it carries. */
    advance: (s: Session, id: number, chunk: number) => void;
  }

  /** The store calls this workload makes beyond the SDK's typed surface. The session's store is systemsStore.ts's
   *  SystemsStore, which has them; the render worker uses setBatteryFlush the same way. */
  interface TrainingStore {
    setBatteryFlush(on: boolean): void;
    saveState(id: number, path: string): boolean;
    loadState(id: number, path: string): number | null;
    systems(): { id: number; roles: { kind: string; config: Record<string, unknown> }[] }[];
  }
  const store = (s: Session): TrainingStore => s.project.systems as unknown as TrainingStore;

  function tap(s: Session, id: number, buttons: number[], holdMs = 120): void {
    for (const b of buttons) s.audio.pressButton(id, b, true);
    s.audio.renderAudio(holdMs);
    for (const b of buttons) s.audio.pressButton(id, b, false);
    s.audio.renderAudio(60);
  }

  function applyKnobs(s: Session, id: number, k: KnobSet, what: string): void {
    if (!s.project.systems.setRoleConfig(id, "sameboy", k.fields))
      throw new Error(`setRoleConfig(sameboy, ${JSON.stringify(k.fields)}) was refused for ${what}`);
    // The zod parse silently drops a field the role type no longer knows; reading the stored role back is what says the
    // knob reached the document rather than disappearing here. (The skip's own engagement is the native [idle] cases'.)
    const role = store(s).systems().find((e) => e.id === id)?.roles.find((r) => r.kind === "sameboy");
    const stored = role?.config ?? {};
    for (const [field, value] of Object.entries(k.fields))
      if (stored[field] !== value)
        throw new Error(
          `setRoleConfig(sameboy) dropped ${field}: wanted ${value}, stored ${JSON.stringify(stored[field])}`,
        );
  }

  function openSystem(s: Session, rom: string, k: KnobSet, sav?: string): number | null {
    // A cart whose paired battery is missing is a fixture that is not here, not a silent scenario.
    for (const p of sav === undefined ? [rom] : [rom, sav]) {
      if (!s.backend.fileExists(p)) {
        console.log(`SKIP ${p} (not in this tree)`);
        return null;
      }
    }
    const id = s.project.systems.addSystem(rom, sav === undefined ? undefined : { explicitSav: sav });
    if (id == null) throw new Error(`addSystem(${rom}) failed`);
    applyKnobs(s, id, k, rom);
    return id;
  }

  function peakOf(samples: Float32Array): number {
    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
      const v = samples[i] < 0 ? -samples[i] : samples[i];
      if (v > peak) peak = v;
    }
    return peak;
  }

  /** Little-endian float bytes, the shape rp::hash::fnv1a64 and the kit baseline hash. */
  function floatBytes(samples: Float32Array): Uint8Array {
    const out = new Uint8Array(samples.length * 4);
    const v = new DataView(out.buffer);
    samples.forEach((s, i) => v.setFloat32(i * 4, s, true));
    return out;
  }

  /** FNV-1a-64 of every chunk's float bytes, as 16 lowercase hex digits. */
  function pcmHash(chunks: Float32Array[]): string {
    let hi = 0xcbf29ce4;
    let lo = 0x84222325;
    for (const chunk of chunks) {
      const bytes = floatBytes(chunk);
      for (let i = 0; i < bytes.length; i++) {
        lo = (lo ^ bytes[i]) >>> 0;
        const product = lo * 0x1b3;
        const carry = Math.floor(product / 0x100000000);
        const nextHi = (Math.imul(hi, 0x1b3) >>> 0) + carry + (((lo & 0xffffff) << 8) >>> 0);
        lo = product >>> 0;
        hi = nextHi >>> 0;
      }
    }
    return hi.toString(16).padStart(8, "0") + lo.toString(16).padStart(8, "0");
  }

  /** The embedded mGB synth, driven on its three per-voice MIDI inputs: SameBoy's CPU, APU and serial port, with the
   *  skip on and off. */
  function mgbScenarios(): Scenario[] {
    const out: Scenario[] = [];
    for (const k of [GB_HANDHELD, GB_EXACT]) {
      const midi = midiPattern([0, 1, 2], 2);
      out.push({
        name: `mgb/${k.name}`,
        weight: k.weight,
        knobs: k,
        expectAudio: true,
        open: (s) => {
          const id = s.project.systems.loadEmbedded("mgb");
          if (id == null) throw new Error("loadEmbedded('mgb') failed");
          applyKnobs(s, id, k, "mgb");
          return id;
        },
        prepare: (s) => {
          s.audio.renderAudio(BOOT_MS);
        },
        advance: (s, _id, chunk) => {
          for (const m of midi(chunk)) s.audio.stageMidiIn(m);
        },
      });
    }
    return out;
  }

  /** LSDj's wait loop, which is what the skip exists for: the fixture tree's carts and their sibling .sav, played and
   *  stopped, with the skip on and off. On a stock cart START alone plays the song, so "play" is one START tap and
   *  "stopped" presses nothing. */
  function lsdjScenarios(): Scenario[] {
    // The trained cart is tripledipper942 (its working song, the render baseline's too). The telemelt cart, a battery the
    // profile never sees, is MEASURED and never trained on: the held-out song.
    const carts: { song: string; rom: string; sav?: string; heldOut?: boolean }[] = [
      { song: "tripledipper", rom: `${RES}/roms/tripledipper942.gbc` },
      {
        song: "telemelt",
        rom: `${RES}/roms/lsdj942telemelt_5songs.gbc`,
        sav: `${RES}/roms/lsdj942telemelt_5songs.sav`,
        heldOut: true,
      },
    ];
    const out: Scenario[] = [];
    for (const cart of carts) {
      // A held-out cart plays only: the check is what the profile does to a song it never heard.
      const kinds = cart.heldOut ? ["play"] : ["play", "stopped"];
      for (const kind of kinds) {
        for (const k of [GB_HANDHELD, GB_EXACT]) {
          out.push({
            name: `lsdj/${cart.song}/${kind}/${k.name}${cart.heldOut ? "/held-out" : ""}`,
            weight: k.weight,
            knobs: k,
            expectAudio: kind === "play",
            heldOut: cart.heldOut,
            open: (s) => openSystem(s, cart.rom, k, cart.sav),
            prepare: (s, id) => {
              // Booted in CHUNK_MS steps, never one LSDJ_BOOT_MS call: after one long render the savestate saved below
              // is the registry's last coarse snapshot, some 500 ms behind the press, so every pass would re-enter a
              // cart that has not started and the scenario would render silence.
              for (let t = 0; t < LSDJ_BOOT_MS; t += CHUNK_MS) s.audio.renderAudio(CHUNK_MS);
              if (kind === "play") tap(s, id, [Button.Start]);
              s.audio.renderAudio(SETTLE_MS);
            },
            advance: () => {},
          });
        }
      }
    }
    return out;
  }

  function scenarios(): Scenario[] {
    return [...mgbScenarios(), ...lsdjScenarios()];
  }

  runSession((s) => {
    // The device's rate: a profile trained at 44.1k would carry a resampler path the handheld never runs.
    if (!s.audio.setSampleRate(48000)) throw new Error("setSampleRate(48000) was refused");
    // The corpus is read, never written back: the fixture batteries stay as they are.
    store(s).setBatteryFlush(false);
    const list = scenarios().filter((sc) => ONLY === "" || sc.name.includes(ONLY));
    if (list.length === 0) throw new Error(`no scenario name contains '${ONLY}' (RP_PGO_ONLY)`);
    // Every scenario's passes re-enter their window from one savestate written here (the run points
    // RETROPLUG_USER_CONFIG_DIR at the build dir, so this is scratch), and it is deleted with the scenario.
    const statePath = `${s.backend.configDir()}/pgo-train.state`;

    let ran = 0;
    for (const sc of list) {
      if (!MEASURING && sc.heldOut) {
        console.log(`PGO-HELD-OUT ${sc.name}`);
        continue;
      }
      const id = sc.open(s);
      if (id == null) continue;
      sc.prepare(s, id);
      // A cart's audio stream is continuous, so the prepared system is snapshotted and EVERY pass rebuilds from that one
      // state: that is what makes the passes byte-comparable, and one scenario's hash comparable with the same run in
      // another build. A rebuild takes a new id: that is the live system from here.
      if (!store(s).saveState(id, statePath)) throw new Error(`${sc.name}: saveState(${statePath}) failed`);
      let live = id;
      const passes = MEASURING ? MEASURE_REPEATS : sc.weight;
      let best = Infinity;
      let peak = 0;
      let stableHash: string | undefined;
      for (let pass = 0; pass < passes; pass++) {
        const restored = store(s).loadState(live, statePath);
        if (restored == null) throw new Error(`${sc.name}: loadState(${statePath}) was refused for pass ${pass}`);
        live = restored;
        const t0 = Date.now();
        const chunks: Float32Array[] = [];
        for (let chunk = 0; chunk < CHUNKS; chunk++) {
          sc.advance(s, live, chunk);
          const audio = s.audio.renderAudio(CHUNK_MS);
          chunks.push(audio);
          const p = peakOf(audio);
          if (p > peak) peak = p;
        }
        const wall = Date.now() - t0;
        if (wall < best) best = wall;
        // Passes entered from one state must render the same bytes: a profile or a knob that moved the audio is a
        // failure, not noise.
        const hash = pcmHash(chunks);
        if (stableHash === undefined) stableHash = hash;
        else if (hash !== stableHash)
          throw new Error(`${sc.name}: pass ${pass} rendered different PCM (${hash} vs ${stableHash})`);
      }
      if (sc.expectAudio && peak < AUDIO_FLOOR)
        throw new Error(
          `${sc.name}: stayed silent (peak ${peak}); a play or MIDI scenario that renders silence proves nothing`,
        );
      s.project.systems.removeSystem(live);
      s.backend.deleteFile(statePath);
      ran++;
      if (MEASURING) {
        // The report reads this line. xRT = emulated ms per wall ms. `weight` is the corpus weight, NOT the number of
        // measurement repeats (always MEASURE_REPEATS, best of three).
        const xrt = (CHUNKS * CHUNK_MS) / Math.max(best, 1);
        const audioMs = CHUNKS * CHUNK_MS;
        const row = { scenario: sc.name, weight: sc.weight, audioMs, wallMs: best, xrt, hash: stableHash };
        console.log(`PGO ${JSON.stringify(row)}`);
      } else {
        console.log(`PGO-TRAINED ${sc.name}`);
      }
      console.log(`PGO-HASH ${JSON.stringify({ scenario: sc.name, hash: stableHash })}`);
    }
    console.log(`PGO-DONE ${ran} scenarios`);
  });
  ```

  Every line of it fits in 120 columns as given; keep it that way.

- [ ] **Step 3: Write `tools/pgo/report.ts`.** Copy verbatim from
  `git -C /workspaces/handheld-port show 041a9b072:tools/pgo/report.ts` with two adaptations:
  - The header's first paragraph becomes:

    ```ts
    // The PGO speed table (docs/handheld-perf-design.md section 6): the training workload's own scenarios, run on the
    // plain build and on the profile build, side by side. A scenario that got slower is flagged, because a profile that
    // saw only part of the core's paths can cost another path time; the held-out LSDj song (`/held-out`), which the
    // profile never trained on, is the row that shows it.
    ```
  - The `REGRESSION` comment stays; nothing else changes (the script exits 1 only when a scenario's PCM hash moved).

- [ ] **Step 4: Bundle both.**
  Run: `cd /workspaces/handheld-port && S=.superpowers/handheld-port/scratch && node tools/build-session.js tools/pgo/train.ts $S/pgo-train.js && node tools/build-session.js tools/pgo/report.ts $S/pgo-report.js && echo BUNDLED`
  Expected: `BUNDLED`.

- [ ] **Step 5: Run the workload twice on the normal build, with no pack in reach.**

  ```
  cd /workspaces/handheld-port && cmake --build build --target retroplug-cli -j$(nproc)
  S=$PWD/.superpowers/handheld-port/scratch; mkdir -p $S/pgo-config
  # The CLI with no pack in reach: its config, packs, cache and index all in the scratch tree, no development pack path.
  cli() { env -u RETROPLUG_PACK_PATH RETROPLUG_USER_CONFIG_DIR=$S/pgo-config RETROPLUG_PACKS_DIR=$S/pgo-config/packs \
    RETROPLUG_PACKS_CACHE_DIR=$S/pgo-config/packs-cache RETROPLUG_PACK_INDEX=$S/pgo-config/no-index/index.json \
    RETROPLUG_DETERMINISTIC=1 RP_PGO_REPO=$PWD RP_PGO_MS=300 build/bin/retroplug-cli "$@"; }
  RP_PGO_MEASURE=1 cli $S/pgo-train.js | tee $S/pgo-a.log && RP_PGO_MEASURE=1 cli $S/pgo-train.js | tee $S/pgo-b.log
  ```

  Expected: each run prints eight `PGO {` lines (`mgb/on`, `mgb/off`, `lsdj/tripledipper/play/on`, `.../play/off`,
  `.../stopped/on`, `.../stopped/off`, `lsdj/telemelt/play/on/held-out`, `.../play/off/held-out`) and
  `PGO-DONE 8 scenarios`, exit 0. (Without the fixture tree: six `SKIP` lines and `PGO-DONE 2 scenarios`.)

- [ ] **Step 6: The report over the two runs.** Each Bash call is a fresh shell: repeat Step 5's `cd`, `S=` and
  `cli()` lines first (in Step 7 too).
  Run: `cli $S/pgo-report.js $S/pgo-a.log $S/pgo-b.log; echo "exit $?"`
  Expected: the table (one row per scenario, a weighted total), no `CHANGED` line, `exit 0`: the same build renders
  the same PCM run to run.

- [ ] **Step 7: A training-only run.**
  Run: `RP_PGO_MEASURE=0 cli $S/pgo-train.js | tee $S/pgo-train.log`
  Expected: six `PGO-TRAINED` lines, two `PGO-HELD-OUT` lines (the telemelt pair), `PGO-DONE 6 scenarios`.

- [ ] **Step 8: Commit.**

  ```
  git add tools/pgo/train.ts tools/pgo/report.ts
  git commit -m "test(pgo): the SameBoy training workload and the off-against-use speed table"
  ```

---

## Task 9: tools/pgo-build.sh, four phases in one build directory

**Files:**
- Create: `tools/pgo-build.sh` (mode 755)

- [ ] **Step 1: Write it.** Copy verbatim from `git -C /workspaces/handheld-port show 041a9b072:tools/pgo-build.sh` with
  these adaptations (each an exact replacement):
  - Line 2: `# PGO for the mesen + sameboy cores (docs/handheld-perf-design.md section 6): every phase in ONE build
    directory, so` becomes `# PGO for the SameBoy core and its wrapper (docs/handheld-perf-design.md section 6): every
    phase in ONE build directory, so` (re-wrap that comment at 120 columns).
  - The `Env:` comment line `RETROPLUG_RESOURCES_DIR (the sibling fixtures: without them risa and LSDj skip),` becomes
    `RETROPLUG_RESOURCES_DIR (the sibling fixtures: without them the LSDj scenarios skip),`.
  - The cross-dir error's second line `echo "   -DTJSC_EXECUTABLE and -DSAMEBOY_PB12_EXECUTABLE), then this script
    reuses that cache." >&2` becomes `echo "   -DTJSC_EXECUTABLE, -DSAMEBOY_PB12_EXECUTABLE and -DRP_MODC_EXECUTABLE),
    then this script reuses that cache." >&2`.
  - The four comment lines above `cold_symbols()` (from `# Hot/cold splitting is what a READ profile` to
    `# count rule back here.`) become:

    ```bash
    # Hot/cold splitting is what a READ profile actually does to the codegen, but the .cold COUNT is only a proxy: it can
    # net DOWN while the hottest TUs split clearly more, because PGO's inlining and profile-guided cloning can remove more
    # symbols than the partitions add. So the count is printed for the record and the proof is the control object below:
    # do not put a count rule back here.
    ```
  - The `workload()` function becomes (the training loads no pack: its config, packs, cache and index all point into
    the build dir, and no development pack path is inherited):

    ```bash
    workload() { # workload <0|1: measure> <log>
        # The guarded expansion keeps the empty (host) array out of the command under `set -u`, and it has to close with
        # `"}`: bash ends the alternate word at the first `}` outside the quotes, so a `]` there would be glued onto the
        # last element and qemu would then seek its loader under "<root>]".
        env -u RETROPLUG_PACK_PATH \
            RETROPLUG_USER_CONFIG_DIR="$dir/pgo-config" \
            RETROPLUG_PACKS_DIR="$dir/pgo-config/packs" \
            RETROPLUG_PACKS_CACHE_DIR="$dir/pgo-config/packs-cache" \
            RETROPLUG_PACK_INDEX="$dir/pgo-config/no-index/index.json" \
            RETROPLUG_DETERMINISTIC=1 RP_PGO_REPO="$repo" RP_PGO_MEASURE="$1" \
            ${runner[@]+"${runner[@]}"} "$bin" "$dir/pgo-train.js" | tee "$2"
    }
    ```
  - The phase-switch proof becomes a gate, not a print. In phase 2 replace
    `echo "    __gcov symbols in the CLI: $(gcov_symbols) (want more than 0)"` with:

    ```bash
    gen_gcov="$(gcov_symbols)"
    echo "    __gcov symbols in the CLI: $gen_gcov (want more than 0)"
    [[ "$gen_gcov" -gt 0 ]] || { echo "!! the gen build carries no profile counters" >&2; exit 1; }
    ```

    and in phase 3 replace `echo "    __gcov symbols in the CLI: $(gcov_symbols) (want 0)"` with:

    ```bash
    use_gcov="$(gcov_symbols)"
    echo "    __gcov symbols in the CLI: $use_gcov (want 0)"
    [[ "$use_gcov" -eq 0 ]] || { echo "!! the use build still carries profile counters" >&2; exit 1; }
    ```
  - The report invocation in phase 4 gains the same pack isolation:
    `env -u RETROPLUG_PACK_PATH RETROPLUG_USER_CONFIG_DIR="$dir/pgo-config" RETROPLUG_PACKS_DIR="$dir/pgo-config/packs" \`
    `RETROPLUG_PACKS_CACHE_DIR="$dir/pgo-config/packs-cache" RETROPLUG_PACK_INDEX="$dir/pgo-config/no-index/index.json" \`
    followed by the existing `"$bin" "$dir/pgo-report.js" "$dir/pgo-off.log" "$dir/pgo-use.log"`.
  Everything else (the cross detection, `configure`, `build`, `control_object`, `profile_read`, `qemu_root`, the
  four phases) stays as it is.
  Then: `chmod 755 /workspaces/handheld-port/tools/pgo-build.sh` and check `grep -n -i 'mesen\|risa\|smsggdj\|bliptoaster\|\bnes\b' tools/pgo-build.sh`
  prints nothing.

- [ ] **Step 2: Syntax.**
  Run: `cd /workspaces/handheld-port && bash -n tools/pgo-build.sh && echo SYNTAX-OK`
  Expected: `SYNTAX-OK`.

- [ ] **Step 3: Run all four phases on the host.** It configures `build-pgo` (left at `off` by Task 7, or fresh),
  builds `retroplug-cli` and `retroplug-sdl` three times and trains twice, so it takes a while: run it in the
  background with a notification (Bash `run_in_background`), never a bare `&`:
  `cd /workspaces/handheld-port && RETROPLUG_RESOURCES_DIR=/workspaces/resources tools/pgo-build.sh build-pgo > .superpowers/handheld-port/scratch/pgo-build.log 2>&1; echo "exit $?" >> .superpowers/handheld-port/scratch/pgo-build.log`
  Expected, in the log: `==> 1/4 off`, eight `PGO {` lines in `build-pgo/pgo-off.log`; `==> 2/4 gen` with
  `__gcov symbols in the CLI: N (want more than 0)` for some N > 0 and `M .gcda files` with M > 0; `==> 3/4 use` with
  `__gcov symbols in the CLI: 0 (want 0)` and a line `...: the use object differs from the same compile with its
  profile out of reach`; `==> 4/4 use: measure and compare` with the table and no `CHANGED` line; last line `exit 0`.

- [ ] **Step 4: Read the speed table.** In the log's table, note every `SLOWER` line. The design's bar: no scenario
  slower beyond the 3% noise band, and the `/held-out` rows not slower. A `SLOWER` row is not a script failure; report
  the table verbatim in your task report either way (a slower held-out row is a corpus question for the user).

- [ ] **Step 5: The cross leg, only if qemu is installed.** Run `command -v qemu-aarch64-static`. If it prints a path
  and `build-arm/CMakeCache.txt` exists (from `tools/arm-build.sh`), run `tools/pgo-build.sh build-arm` the same way in
  the background and expect `==> 4/4 use: compare PCM under qemu (no timing)` then exit 0. If qemu is absent, say so in
  the report and skip this step: the cross leg is verified by hand where qemu-user exists.

- [ ] **Step 6: Leave the normal build alone.** `build/` was never touched by this task: confirm
  `grep '^RETROPLUG_PGO' build/CMakeCache.txt` prints `RETROPLUG_PGO:STRING=off`.

- [ ] **Step 7: Commit.**

  ```
  git add tools/pgo-build.sh
  git commit -m "tools(pgo): tools/pgo-build.sh, four phases in one build dir"
  ```

---

## Task 10: PGO in the spec, and release.yml's missing PGO as open work

**Files:**
- Modify: `spec/06-build-test.md` (the build-dirs list in "One configure", about line 33; a new bullet in "Build
  gotchas" after the `deps/sameboy` patch bullet)
- Modify: `spec/07-remaining-work.md` (a checklist line under **Feature gaps and SDL** and a detail entry under
  `## Feature gaps and SDL`)

- [ ] **Step 1: Show they lack it.**
  Run: `cd /workspaces/handheld-port && grep -c 'RETROPLUG_PGO\|pgo-build' spec/06-build-test.md spec/07-remaining-work.md`
  Expected: `0` for each.

- [ ] **Step 2: spec/06, the build dirs.** In "One configure" (lines 35 to 38), replace

  ```
    ([run-profile.sh](../tools/run-profile.sh)), `build-arm/` + `build-arm-prof/`
  ```

  with

  ```
    ([run-profile.sh](../tools/run-profile.sh)), `build-pgo/` ([pgo-build.sh](../tools/pgo-build.sh)), `build-arm/` +
    `build-arm-prof/`
  ```

  and `All seven are gitignored.` with `All eight are gitignored.` (re-wrap the paragraph's following lines at 120
  columns if they now read short).

- [ ] **Step 3: spec/06, the PGO bullet.** Insert after the `deps/sameboy` patch bullet (the one ending
  `The fix is to regenerate the patch.`):

  ```md
  - **PGO for SameBoy is opt-in, GCC only, and lives in one build directory (`-DRETROPLUG_PGO=off|gen|use`).**
    [tools/pgo-build.sh](../tools/pgo-build.sh) `<dir>` drives it: `off` configures, builds and times the CLI workload
    ([tools/pgo/train.ts](../tools/pgo/train.ts)), `gen` compiles the `sameboy` core and its `retroplug-sameboy` wrapper
    with `-fprofile-generate -fprofile-update=single` and runs the same workload for the profile only, and `use`
    recompiles them with `-fprofile-use -fprofile-correction -fprofile-partial-training -Wno-missing-profile`. Nothing
    else is profiled: the option and `retroplug_pgo()` live in the root `CMakeLists.txt`, which the pack SDK does not
    ship, so no pack is built with them. Every phase reuses the directory because each object's `.gcda` is written beside
    it; the flags also ride the consumers' link line, which is what pulls `libgcov` in. The phase switch is proved, and
    the script fails without it: `__gcov` symbols in the CLI are non-zero after `gen` and zero after `use`, and the
    hottest profiled TU recompiled by its own `compile_commands.json` command with `-o` moved (where GCC finds no
    `.gcda`) must differ from the `use` object. The `.cold` counts are printed and gate nothing. The workload loads no
    pack (its config, packs, cache and index point into the build dir): mGB on its three voices, and the fixture tree's
    LSDj carts (`RETROPLUG_RESOURCES_DIR`) when they are there, each with `idleSkip` on and off. One LSDj song is
    measured and never trained on (`/held-out`). [tools/pgo/report.ts](../tools/pgo/report.ts) prints off against use per
    scenario, flags a slower one, and fails if any scenario's PCM hash moved: PGO may change speed, never output. The
    workload runs as a bundle by path, never through `retroplug-cli run`, whose child spawn has no aarch64 binfmt handler
    under qemu-user. A cross build dir configured by `tools/arm-build.sh` trains under `qemu-aarch64-static` through
    `<dir>/pgo-qemu-root`, a merged loader tree of the sysroot and the cross toolchain's target root, skips the timing
    (the device is the measurement) and still compares the gen and use hashes. No CI or release workflow passes the
    option ([spec/07](07-remaining-work.md#releaseyml-has-no-pgo)); a non-GCC configure refuses it.
  ```

- [ ] **Step 4: spec/07, the checklist.** Under **Feature gaps and SDL**, after
  `- [ ] [The handheld-perf rebase and the muOS run](#the-handheld-perf-rebase-and-the-muos-run)`, add
  `- [ ] [release.yml has no PGO](#releaseyml-has-no-pgo)`.

- [ ] **Step 5: spec/07, the entry.** After the `### The handheld-perf rebase and the muOS run` entry (before
  `### The n8-bridge sessions on a real N8`), add:

  ```md
  ### release.yml has no PGO

  `RETROPLUG_PGO` ([tools/pgo-build.sh](../tools/pgo-build.sh)) is a local build's: no CI or release workflow builds
  RetroPlug with it, so a released `retroplug-sdl` carries none of the SameBoy profile's gain. Building it in
  `release.yml` needs the training run there (the x64 runners on the host, the linux-arm64 job natively or under
  qemu-user), a corpus CI can hold (mGB alone: no runner has the LSDj fixtures), and a decision on whether an mGB-only
  profile is worth shipping. ([handheld-perf design](../docs/handheld-perf-design.md) section 6.)
  ```

- [ ] **Step 6: Check the links.**
  Run: `cd /workspaces/handheld-port && node tools/check-doc-links.mjs`
  Expected: exit 0 (the new anchor `#releaseyml-has-no-pgo` resolves).

- [ ] **Step 7: Commit.**

  ```
  git add spec/06-build-test.md spec/07-remaining-work.md
  git commit -m "docs(spec): RETROPLUG_PGO, and release.yml's missing PGO as open work"
  ```

---

## Task 11: Full verification

Run every suite AGENTS.md names, plus the goldens with the fixtures and the checks CI runs. Each must exit 0; a "pass"
claim needs the exit code you saw. Run the long ones in the background with a notification.

- [ ] **Step 1: The whole build, UI included.**
  Run: `cd /workspaces/handheld-port && cmake --build build -j$(nproc)`
  Expected: exit 0 (the bare build, which a UI change to the standalone needs).

- [ ] **Step 2: Static checks.**
  Run: `cd /workspaces/handheld-port && pnpm typecheck && pnpm check:boundaries && node tools/check-doc-links.mjs`
  Expected: exit 0. `check:boundaries` and `test/source-literals` prove the shell still names no pack, platform or
  core.

- [ ] **Step 3: The four tiers.**
  Run, one at a time: `pnpm test`, `pnpm test:native`, `pnpm test:ui`, `pnpm test:plugin` (from
  `/workspaces/handheld-port`).
  Expected: each exits 0. If a native or UI case fails only because a Game Boy node's settings now carry
  `idleSkip: "off"` or a `sameboy` role config `idleSkip: "auto"`, or a recorded System submenu lacks the `Idle Skip`
  row, fix that expectation as Task 5 did, commit it as
  `test(sameboy): <file>'s expectation carries idleSkip`, and rerun the tier. Any other failure: stop and report.

- [ ] **Step 4: The packs tiers and the CLI tier.**
  Run: `pnpm test:native:packs && pnpm test:ui:packs && pnpm test:cli-ts`
  Expected: exit 0.

- [ ] **Step 5: The goldens unmoved at the default, with the fixtures.**
  Run: `cd /workspaces/handheld-port && RP_FAIL_ON_SKIP=1 RETROPLUG_RESOURCES_DIR=/workspaces/resources pnpm test:native parity`,
  then the same with `render` and with `kit` in place of `parity`.
  Expected: each exits 0 on this box (`linux-x64-gnu13`): no parity, render or kit byte moved, because every host here
  resolves `idleSkip` to `off`.

- [ ] **Step 6: The idle cases with the real song.**
  Run: `cd /workspaces/handheld-port && RETROPLUG_RESOURCES_DIR=/workspaces/resources build/bin/retroplug-sameboy-test "[idle]"`
  Expected: `All tests passed`, the LSDj case run (not skipped).

- [ ] **Step 7: The SDL smoke.**
  Run: `cd /workspaces/handheld-port && pnpm sdl:smoke`
  Expected: exit 0 (it runs under the self-tested device guard on its own).

- [ ] **Step 8: The PGO gate.** Task 9's `build-pgo` run ended `exit 0` with no `CHANGED` line; if the tree changed
  since, rerun `tools/pgo-build.sh build-pgo` in the background and check the same.

- [ ] **Step 9: Clean tree.**
  Run: `cd /workspaces/handheld-port && git status --short`
  Expected: only the submodule lines (` m deps/...`, `deps/sameboy` among them: expected after a configure); no
  untracked or modified file outside them. Report the list of commits this plan made (`git log --oneline 56536a26e..HEAD`).
