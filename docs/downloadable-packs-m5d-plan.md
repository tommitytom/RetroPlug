# Downloadable packs M5d: the plugin's instances, concurrent installs and the sanitizer legs. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A pack loaded live in one plugin instance reaches every instance in the process, its TS halves loaded and its
placeholders brought up, even in an instance whose editor is closed. Two processes installing into one `packs/`
folder at once leave a valid `state.json`. A live load while the audio thread runs is clean under TSAN and ASAN. This
finishes part 1 of the loading design, the Node addon leaving it.

**Architecture:**
- **Native.**
  - `PackTable` keeps a revision that moves on every load and every refusal it records; `__rp_packTableRevision()`
    answers it on every txiki context.
  - `PackFollowers` (new, `host/packs/PackFollowers`, no JS, no DPF) is a process registry of contexts that follow the
    table: one pass (`drive`) starts a catch-up in each follower behind the table, pumps each one in flight and
    finishes each that settled; `catchUp` does one follower synchronously.
  - The installer stages under `<root>/.install/` and makes `<root>/<id>/` only inside the `state.lock` hold; the
    abandoned-staging sweep moves to `PackState` and a settle runs it too.
- **TS.** `catchUpPacks()` (`src/packs/loadPackNow.ts`) runs this module set's loader again with no native load. The
  plugin's control plane binds `__rp_packCatchUp` and `__rp_packCatchUpSettled`, and `__rp_packReport` for the Reaper
  probe.
- **The plugin.** Each `PluginDSP` joins `processFollowers()` once its control plane is ready and leaves it first thing
  in its destructor; `setState` catches its instance up before the project loads; every editor's `uiIdle` drives the
  registry through `SharedDSP::followLiveLoads`.
- **Tests and harnesses.** Catch2 cases for the revision, the registry (fake followers, and two real txiki contexts),
  the installer's staging and a forked concurrent-install case; a pure-tier case for `catchUpPacks`; a native-tier
  file (`packless/live-load-audio`) that loads Mesen and BlipToaster while the audio thread runs, which
  `run-sanitizer.sh` runs in both modes; `retroplug-plugin-packs` (a VST3 on a new `packs-plugin` product) and the
  by-hand `reaper:two-instances-pack` leg with its `RETROPLUG_LIVE_LOAD_TEST` probe.

**Tech Stack:**
- C++20 (`host/packs/`, `host/js/PackLoaderCore.cpp`, `plugin/`), CMake (`cmake/plugin.cmake`, `cmake/tests.cmake`).
- TypeScript (`src/packs/loadPackNow.ts`, `src/pluginControlPlane.ts`, a native-tier test).
- Bash and Lua (`tools/run-sanitizer.sh`, the Reaper harness).
- The test tiers: Catch2 (`retroplug-packs-test`, `retroplug-classid-test`), the pure tier, the native tier's pack
  mode (`run-native-tests.mjs --packs`).

---

## Where this sits

Part 1 of [the loading design](downloadable-packs-loading-design.md) is built in milestones. M5d's design is
[docs/downloadable-packs-m5d-design.md](downloadable-packs-m5d-design.md), and this plan builds it.

**Done:** M1; M2a to M2f; M3; M4a; M4b ([its plan](downloadable-packs-m4b-plan.md), pushed and CI green as run
46681070752); M5a, M5b, M5c; the CLI on a pack.

**Left after this plan:** nothing of part 1. The Node addon loading packs becomes a spec/07 entry.

**The user's decisions (2026-12-02), from the design:**
1. The Node addon leaves part 1.
2. A live load reaches the other instances from any open editor's idle tick, and each instance also catches itself up
   at its own entries.
3. The proof is a Catch2 case over two real contexts in CI, plus a by-hand Reaper leg on a `packs-desktop`-style plugin.

**What exists (read before starting).** Paths are relative to `packages/native/` for C++ and `packages/retroplug/`
for TS unless they start with `tools/`, `cmake/`, `spec/`, `docs/` or `package.json` (the repo root's).

*Native:*
- `src/host/packs/PackTable.hpp`/`.cpp`: the table, one `std::mutex mutex_`. A load is recorded at
  `packs_.push_back(std::move(loaded))` (PackTable.cpp line 525, in `loadLocked`); a refusal at
  `refusals_.push_back(...)` in `refuse` (line 263) and in `recordRefusal` (line 164). A folder already loaded answers
  its load and records nothing.
- `src/host/packs/ProcessPacks.hpp`/`.cpp`: `processPacks()`, the process's table; `ensureAppLaunchPacks()`.
- `src/host/js/PackLoaderCore.cpp`: the globals. `installGlobals` (line 360) defines `__rp_packList` always and the
  refusal hooks (`__rp_packRefused` ... `__rp_packState`) when `refusals` is true (txiki hosts). `g_table` is the
  process's table pointer every context shares.
- `src/host/packs/PackInstall.cpp`: `installPack` (line 66). `kStagingPrefix = ".install-"`; the staging folder is
  `<root>/<id>/.install-<pid>-<n>` beside its `.lock` file; `create_directories(packDir)` runs before any hold;
  `sweepAbandonedStaging(packDir)` runs inside the hold; `cleanUp` removes the staging folder, its lock file and an
  empty `packDir`, outside any hold.
- `src/host/packs/PackState.cpp`: `settlePackState(dataRoot, held, why)` (line 289) returns early when `state.json`
  does not exist, and removes an empty `<id>/` folder (line 351). `startsWith` and `displayPath` are in scope there.
- `src/host/packs/FileLock.hpp`: `FileLock::acquire(path, Mode, bool wait, std::string* why)`; it is `flock`-based on
  POSIX, so two acquires in one process block each other.
- `src/host/js/PackModules.hpp`: `kHostReadyDeadline` (10 s); `PackHostRuntime` (a `TjsHostRuntime` with `pump()`).
- `plugin/PluginDSP.cpp`: the constructor (line 155) calls `bootControlPlane()` (line 462), which sets `jsReady_` and
  then fills `shared_` (line 522); `~PluginDSP` (line 173); `setState` (line 296); `run()` (line 327), its master gain
  last (line 412); `callGlobal(name, arg)` (line 568) answers "" for a missing global or a non-string.
- `plugin/PluginShared.hpp`: `SharedDSP` with `host`, `pollParameterMap`, `pollLatency`, `reclaimReleased`.
- `plugin/PluginUI.cpp`: `uiIdle()` (line 398) ends with `reclaimReleased`, `jsEngine.tick()` and the screenshot.
- `cmake/plugin.cmake`: one `dpf_add_plugin(retroplug ...)` and the product checks after it, which name
  `retroplug-dsp` and `retroplug-ui`.
- `cmake/tests.cmake`: `retroplug-classid-test` (line 79, holds `test/plugin/PackModules.test.cpp`) and
  `retroplug-packs-test` (line 239). `CMakeLists.txt` line 95: `retroplug-packs`' sources.

*TS:*
- `src/packs/loadPackNow.ts`: `loadPackNow`, `finishLiveLoad`. `src/packs/loadPacks.ts`: `loadPacks` (one at a time,
  skips what this module set loaded or refused), `loadedBuilders()`, `APP_BUILDERS`, `packStatus()`.
  `src/packs/refusals.ts`: `packStatusChanged()`, `forgetNativeRefusals()`, `subscribePackStatus`.
- `src/pluginControlPlane.ts`: the plugin's globals, `__rp_loadPackNow` (line 123) among them; `project`, `stores`.
- `test/packs/load-pack-now.test.ts`: `dataPack(id)` and `hostOf(...)` helpers, the `g.__rp_packList` stub pattern.

*Tests and harnesses:*
- `test/packs/PackTestSupport.hpp`: `TempDir` (`roots()`, `path()`), `fixture(id)`, `ScopedEnv`.
  `test/packs/PackArchives.hpp`: `packEntries`, `zipOf`, `writeArchive`. `PackInstall.test.cpp` has `snapshot`,
  `archiveOf(tmp, id, version)`, `entryOf`; three cases name `<id>/.install-*` (lines 195, 313, 331).
  `PackState.test.cpp` line 296 is the forked-writers case this plan's fork case copies.
- `test/plugin/PackModules.test.cpp`: `Runtime`, `readString`, `evalModule`, `pumpUntil`, `quoted`, `fixture` (the
  pack-modules fixture: `pmgood` has an `app` half).
- `test-native/packless/missing-packs.test.ts`: the NES BlipToaster system document and the Mesen then BlipToaster live
  loads; `test-native/dsp-threaded.test.ts`: `startAudio`, `audioCaptured`, `sleepMs`, `stopAudio`.
- `scripts/run-native-tests.mjs`: the `--packs` mode, `MESEN_PACK` (line 41), `BLIPTOASTER_PACK` (line 43),
  `PACKS_BUILD_DIR` (line 50), `RETROPLUG_HOST_PACKS`.
- `tools/run-sanitizer.sh`: the packs leg (line 106). `tools/run-reaper-two-instances.sh` and
  `tools/reaper-two-instances-load.lua`: the multi-instance harness shape (stage logs, signal files, `reaper-env.sh`,
  `RETROPLUG_VST3_NAME`). `tools/author-nes-rplg.js` writes `build/nes.rplg.zip`, a BlipToaster NES project.

## Decisions this plan makes

**What changes from the design:**
- **The registry is in `host/packs/`, not `plugin/`.** `PackFollowers` needs no DPF, so it lives in `retroplug-packs`
  and `retroplug-packs-test` covers it (and so does the sanitizer script, which already runs that binary).
- **Its lock is a recursive mutex, and a remove inside a pass is deferred.** A follower's `finished` runs the DAW's
  parameter re-read, and DPF notifies the host inline: a host could call another instance's `setState` (which calls
  `catchUp`) or construct or destroy an instance from there, on the same thread. So the registry holds a
  `std::recursive_mutex`, keeps its entries in a `std::list` (an add during a pass does not move the others), and a
  remove during a pass marks the entry dead, to be erased when the outermost pass ends. A remove from another thread
  still waits for the pass.
- **"Settled" is a second global.** The C++ boundary is synchronous, so `__rp_packCatchUp()` starts the catch-up and
  `__rp_packCatchUpSettled()` answers `"true"` once it and the re-resolve it scheduled have run.
- **A pass steps another instance only while that instance's editor is closed.** An open editor runs React on its
  context and owns an LVGL instance (thread-local, the two-instance hazard the plugin already guards with
  `lvglMakeCurrent`), so pumping its context from another editor's idle would run its jobs against the wrong LVGL
  instance. Each follower says whether its own editor is open (`PackFollower::editorOpen`, from
  `SharedDSP::editorOpen`), and a pass steps such a follower only when its own editor runs the pass
  (`drive(revision, self)`). For the same reason `setState` catches up only while its editor is closed.
- **An instance's own entry is `setState` alone.** An editor opening needs nothing of its own: its first `uiIdle`
  drives the registry, its instance included.
- **`setState`'s catch-up is bounded by `kHostReadyDeadline`**, as the boot's wait for the control plane is.
- **The packs plugin is `retroplug-plugin-packs`** (DPF names its targets after the plugin, and `retroplug-packs` is
  the folder model's library already), VST3 only and EXCLUDE_FROM_ALL, on a new `packs-plugin` product list: the
  plugin's list without `mesen` and `bliptoaster`. `packs-host` is not that list (it carries the Launchpad).
- **The Reaper probe** loads a list of folders (the platform's path-list separator), Mesen then BlipToaster, one after
  the other once the table moved and every follower caught up; and reports each instance's placeholders and output
  peak, numbered in construction order.
- **The sanitizer leg loads instrumented packs.** `run-native-tests.mjs` takes `RETROPLUG_PACKS_BUILD` for the packs'
  build folder, so a TSAN host does not load an uninstrumented Mesen.
- **A settle sweeps abandoned staging even with no `state.json`.** Staging is not an installed pack, so the rule that
  an absent file deletes nothing does not need to cover it. Old builds' `<id>/.install-*` folders are swept too.

**What does not change:** `RP_API_LEVEL` (nothing a pack builds against moves); the standalone and `retroplug-sdl` (one
context each; the standalone's single instance joins the registry harmlessly); the CLI; the render worker's bare
runtime (no revision hook, as it has no refusal hooks).

## File structure

| File | Change | Responsibility |
|---|---|---|
| `packages/native/src/host/packs/PackTable.hpp`/`.cpp` | modify | `revision()` |
| `packages/native/src/host/js/PackLoaderCore.cpp`/`.hpp` | modify | `__rp_packTableRevision` |
| `packages/native/src/host/packs/PackFollowers.hpp`/`.cpp` | create | the follower registry, `processFollowers()` |
| `packages/native/CMakeLists.txt` | modify | `PackFollowers.cpp` in `retroplug-packs` |
| `packages/native/src/host/packs/PackInstall.hpp`/`.cpp` | modify | staging under `.install/`, `<id>/` made under the hold, a test seam |
| `packages/native/src/host/packs/PackState.hpp`/`.cpp` | modify | `sweepAbandonedStaging`, run by a settle |
| `packages/native/plugin/PluginDSP.cpp`, `PluginShared.hpp`, `PluginUI.cpp` | modify | joining, `setState`, the drive, the probe |
| `packages/native/plugin/LiveLoadProbe.hpp` | create | `RETROPLUG_LIVE_LOAD_TEST` |
| `packages/native/cmake/plugin.cmake` | modify | `retroplug-plugin-packs` |
| `package.json` | modify | the `packs-plugin` product, `reaper:two-instances-pack` |
| `packages/retroplug/src/packs/loadPackNow.ts` | modify | `catchUpPacks` |
| `packages/retroplug/src/pluginControlPlane.ts` | modify | `__rp_packCatchUp`, `__rp_packCatchUpSettled`, `__rp_packReport` |
| `packages/retroplug/scripts/run-native-tests.mjs` | modify | `RETROPLUG_PACKS_BUILD` |
| `tools/run-sanitizer.sh` | modify | the live-load leg and the followers case, both modes |
| `tools/run-reaper-two-instances-pack.sh`, `tools/reaper-two-instances-pack.lua` | create | the Reaper leg |
| `packages/native/test/packs/PackLoader.test.cpp` | modify | the revision |
| `packages/native/test/packs/PackFollowers.test.cpp` | create | the registry with fake followers |
| `packages/native/test/packs/PackInstall.test.cpp` | modify | staging, the hold, the forked installs |
| `packages/native/test/packs/PackState.test.cpp` | modify | a settle's sweep |
| `packages/native/test/plugin/PackModules.test.cpp` | modify | the hook; two real contexts following one load |
| `packages/native/cmake/tests.cmake` | modify | `PackFollowers.test.cpp` |
| `packages/retroplug/test/packs/load-pack-now.test.ts` | modify | `catchUpPacks` |
| `packages/retroplug/test-native/packless/live-load-audio.test.ts` | create | a live load while the audio thread runs |
| `spec/02`, `spec/03`, `spec/06`, `spec/07`, `spec/14`, the loading design | modify | Task 10 |

---

### Task 1: Native: the table's revision and `__rp_packTableRevision`

**Files:**
- Modify: `packages/native/src/host/packs/PackTable.hpp`, `PackTable.cpp`
- Modify: `packages/native/src/host/js/PackLoaderCore.cpp`, `PackLoaderCore.hpp` (the comments listing the hooks)
- Test: `packages/native/test/packs/PackLoader.test.cpp`, `packages/native/test/plugin/PackModules.test.cpp`

- [ ] **Step 1: Write the failing tests.** In `PackLoader.test.cpp`, after "the fixture pack loads from its staged
  folder, once":

```cpp
TEST_CASE("the table's revision moves on every load and every refusal, and not on a folder loaded already",
          "[packs-loader]") {
    PackTable table(rp::graph::productPackages());
    CHECK(table.revision() == 0);
    REQUIRE(table.load(fixture("packfixture")));
    CHECK(table.revision() == 1);
    REQUIRE(table.load(fixture("packfixture")));  // the same folder answers the same load and records nothing
    CHECK(table.revision() == 1);
    CHECK_FALSE(table.load(std::filesystem::path("/no/such/pack/1.0.0")));
    CHECK(table.revision() == 2);
    table.recordRefusal({"revfix", {}, "pack revfix is refused: a test"});
    CHECK(table.revision() == 3);
}
```

  In `PackModules.test.cpp`, after "a live load answers the pack it loaded, or why it refused":

```cpp
TEST_CASE("every context answers the table's revision", "[pack-modules]") {
    PackTable table;
    Runtime rt;
    REQUIRE(rp::host::registerSharedModules(rt.ctx(), rp_fx_modules, rp_fx_modules_count).empty());
    rp::host::installPackLoader(rt.ctx(), table, rp_fx_modules, rp_fx_modules_count);
    CHECK(readString(rt, "globalThis.__rp_packTableRevision()") == "0");
    REQUIRE(table.load(fixture("pmgood")));
    CHECK(readString(rt, "globalThis.__rp_packTableRevision()") == "1");
}
```

- [ ] **Step 2: Run them red.**

```bash
cmake --build build --target retroplug-packs-test retroplug-classid-test -j$(nproc)
```

  Expected: a compile error, `'class rp::host::packs::PackTable' has no member named 'revision'`. Report that line as
  the red run.

- [ ] **Step 3: Implement.** In `PackTable.hpp`, include `<atomic>` and `<cstdint>`, and after `libraryOpened`:

```cpp
    // How many times the table has moved: every pack it loaded and every refusal it recorded (a launch's, a live
    // load's, an install's, a TS loader's report through recordRefusal). A plugin instance's control plane catches up
    // when the table is past what it last caught up to (PackFollowers, docs/downloadable-packs-m5d-design.md section
    // 1). A folder loaded already answers its load and does not move it. Any thread may read it.
    std::uint64_t revision() const { return revision_.load(std::memory_order_acquire); }
```

  and in the private members, after `refusals_`:

```cpp
    std::atomic<std::uint64_t>               revision_{0};  // moved under mutex_, read without it
```

  In `PackTable.cpp`, after each of the three `push_back`s (line 164 in `recordRefusal`, line 263 in `refuse`, line 525
  in `loadLocked`) add:

```cpp
    revision_.fetch_add(1, std::memory_order_acq_rel);
```

  In `PackLoaderCore.cpp`, beside `packList`:

```cpp
// The table's revision (PackTable::revision), as a number: a plugin instance compares it with what its control plane
// last caught up to (docs/downloadable-packs-m5d-design.md section 1).
JSValue packTableRevision(JSContext* ctx, JSValueConst, int, JSValueConst*) {
    packs::PackTable* table = g_table.load();
    return JS_NewInt64(ctx, table ? static_cast<std::int64_t>(table->revision()) : 0);
}
```

  and in `installGlobals`, inside `if (refusals)`, after `__rp_packState`:

```cpp
            JS_DefinePropertyValueStr(ctx, global, "__rp_packTableRevision",
                                      JS_NewCFunction(ctx, packTableRevision, "__rp_packTableRevision", 0), 0);
```

  Add `__rp_packTableRevision` to the three comments that list the refusal hooks (PackLoaderCore.hpp lines 23 and 44,
  PackLoaderCore.cpp line 357).

- [ ] **Step 4: Run them green.**

```bash
cmake --build build --target retroplug-packs-test retroplug-classid-test -j$(nproc)
build/bin/retroplug-packs-test "[packs-loader]"
build/bin/retroplug-classid-test "[pack-modules]"
```

  Expected: `All tests passed` from both.

- [ ] **Step 5: Commit.**

```bash
git add packages/native/src/host/packs/PackTable.hpp packages/native/src/host/packs/PackTable.cpp packages/native/src/host/js/PackLoaderCore.cpp packages/native/src/host/js/PackLoaderCore.hpp packages/native/test/packs/PackLoader.test.cpp packages/native/test/plugin/PackModules.test.cpp
git commit -m "packs: the table keeps a revision, and every context answers it"
```

---

### Task 2: Native: the follower registry

**Files:**
- Create: `packages/native/src/host/packs/PackFollowers.hpp`, `PackFollowers.cpp`
- Modify: `packages/native/CMakeLists.txt` (`retroplug-packs`' sources), `packages/native/cmake/tests.cmake`
- Test: `packages/native/test/packs/PackFollowers.test.cpp` (create)

- [ ] **Step 1: Write the failing test.** Create `test/packs/PackFollowers.test.cpp`:

```cpp
// The follower registry (docs/downloadable-packs-m5d-design.md section 1): the contexts that follow the process's live
// loads, driven one pass at a time from an editor's idle. Fake followers stand in for control planes here; the
// two-context case is test/plugin/PackModules.test.cpp's.
//
// Run via `build/bin/retroplug-packs-test "[pack-followers]"`.

#include <catch2/catch_test_macros.hpp>

#include <atomic>
#include <chrono>
#include <thread>

#include "host/packs/PackFollowers.hpp"

using namespace rp::host::packs;

namespace {

// A follower whose catch-up settles after `pumpsToSettle` pumps, counting every call.
struct Fake {
    int  pumpsToSettle = 2;
    int  starts = 0;
    int  pumps = 0;
    int  finishes = 0;
    int  left = 0;
    PackFollower follower() {
        return PackFollower{
            [this] { ++starts; left = pumpsToSettle; },
            [this] { return left == 0; },
            [this] { if (left > 0) --left; ++pumps; },
            [this] { ++finishes; }};
    }
};

// Passes until nothing is left to do, or 100. A pass that leaves a follower with an open editor behind counts it busy,
// so the cap is what ends a drive from another editor.
std::size_t driveUntilQuiet(PackFollowers& f, std::uint64_t revision, PackFollowers::Id self = 0) {
    std::size_t passes = 0;
    while (f.drive(revision, self) > 0 && passes < 100) ++passes;
    return passes;
}

}  // namespace

TEST_CASE("a follower behind the table starts one catch-up, is pumped until it settles, then is finished once",
          "[pack-followers]") {
    PackFollowers f;
    Fake a;
    f.add(a.follower(), 3);
    CHECK(f.drive(3) == 0);  // caught up: nothing starts
    CHECK(a.starts == 0);
    CHECK(f.drive(4) == 1);  // behind: it starts and is pumped once
    CHECK(a.starts == 1);
    CHECK(a.pumps == 1);
    CHECK(f.drive(4) == 0);  // the second pump settles it, and it is finished in the same pass
    CHECK(a.pumps == 2);
    CHECK(a.finishes == 1);
    CHECK(f.idle(4));
    CHECK(f.drive(4) == 0);
    CHECK(a.starts == 1);
    CHECK(a.finishes == 1);
}

TEST_CASE("the table moving while a catch-up is in flight starts another once it settles", "[pack-followers]") {
    PackFollowers f;
    Fake a;
    f.add(a.follower(), 0);
    CHECK(f.drive(1) == 1);
    CHECK(f.drive(2) == 1);  // settled at 1, which is behind 2: it starts again in the same pass
    CHECK(a.finishes == 1);
    CHECK(a.starts == 2);
    driveUntilQuiet(f, 2);
    CHECK(a.finishes == 2);
    CHECK(f.idle(2));
}

TEST_CASE("a follower removed between passes is never pumped or finished again", "[pack-followers]") {
    PackFollowers f;
    Fake a;
    Fake b;
    const auto idA = f.add(a.follower(), 0);
    f.add(b.follower(), 0);
    CHECK(f.drive(1) == 2);
    f.remove(idA);
    CHECK(f.size() == 1);
    driveUntilQuiet(f, 1);
    CHECK(a.pumps == 1);
    CHECK(a.finishes == 0);
    CHECK(b.finishes == 1);
}

TEST_CASE("a remove or an add inside a pass takes effect after it", "[pack-followers]") {
    PackFollowers f;
    Fake b;
    Fake c;
    PackFollowers::Id idB = 0;
    bool added = false;
    // a's finish removes b and adds c, as a host called back from a parameter re-read might.
    PackFollower a{[] {}, [] { return true; }, [] {},
                   [&] {
                       f.remove(idB);
                       if (!added) {
                           f.add(c.follower(), 0);
                           added = true;
                       }
                   }};
    f.add(std::move(a), 0);
    idB = f.add(b.follower(), 0);
    f.drive(1);
    CHECK(b.starts == 0);  // dead before its turn in the same pass
    CHECK(f.size() == 2);  // a and c
    driveUntilQuiet(f, 1);
    CHECK(c.finishes == 1);
}

TEST_CASE("catchUp pumps one follower until it settles, and gives up at the deadline", "[pack-followers]") {
    PackFollowers f;
    Fake quick;
    Fake never;
    never.pumpsToSettle = 1 << 30;
    const auto q = f.add(quick.follower(), 0);
    const auto n = f.add(never.follower(), 0);
    const auto soon = std::chrono::steady_clock::now() + std::chrono::milliseconds(50);
    CHECK(f.catchUp(q, 1, std::chrono::steady_clock::now() + std::chrono::seconds(5)));
    CHECK(quick.finishes == 1);
    CHECK_FALSE(f.catchUp(n, 1, soon));
    CHECK(never.finishes == 0);
    CHECK(f.catchUp(q, 1, soon));  // caught up already: nothing runs
    CHECK(quick.starts == 1);
}

TEST_CASE("a follower whose own editor is open is left to that editor's pass", "[pack-followers]") {
    PackFollowers f;
    Fake mine;
    Fake other;
    bool otherEditorOpen = true;
    PackFollower o = other.follower();
    o.editorOpen = [&] { return otherEditorOpen; };
    const auto me = f.add(mine.follower(), 0);
    const auto them = f.add(std::move(o), 0);
    // My editor's pass steps me and leaves the other alone: pumping its context here would run its React jobs against
    // my editor's LVGL instance.
    driveUntilQuiet(f, 1, me);
    CHECK(mine.finishes == 1);
    CHECK(other.starts == 0);
    CHECK_FALSE(f.idle(1));
    // Its own editor's pass steps it.
    driveUntilQuiet(f, 1, them);
    CHECK(other.finishes == 1);
    // Closed, any pass reaches it.
    otherEditorOpen = false;
    driveUntilQuiet(f, 2, me);
    CHECK(other.finishes == 2);
}

TEST_CASE("a remove from another thread waits for the pass", "[pack-followers]") {
    PackFollowers f;
    std::atomic<bool> stop{false};
    std::thread driver([&] {
        std::uint64_t r = 0;
        while (!stop.load()) f.drive(++r);
    });
    for (int i = 0; i < 2000; ++i) {
        Fake* fake = new Fake;
        const auto id = f.add(fake->follower(), 0);
        f.remove(id);
        delete fake;  // after remove returns, no pass may touch it (ASan and TSan check this one)
    }
    stop = true;
    driver.join();
    CHECK(f.size() == 0);
}
```

  Add it to `retroplug-packs-test`'s SOURCES in `cmake/tests.cmake`:

```cmake
             test/packs/PackFollowers.test.cpp     # the contexts that follow the table's live loads (m5d design 1)
```

- [ ] **Step 2: Run it red.** `cmake --build build --target retroplug-packs-test -j$(nproc)`. Expected:
  `fatal error: host/packs/PackFollowers.hpp: No such file or directory`.

- [ ] **Step 3: Implement.** Create `src/host/packs/PackFollowers.hpp`:

```cpp
// The contexts that follow the process's live loads (docs/downloadable-packs-m5d-design.md section 1). Each plugin
// instance's control plane is a context of its own with its own module set, while the pack table is the process's: a
// live load in one instance loads the native half for all, and its TS halves only where the loader runs again. Each
// instance joins this registry, and every open editor's idle drives it, so an instance whose editor is closed still
// loads the new pack's halves and brings its placeholders up within a few frames.
#pragma once

#include <chrono>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <list>
#include <mutex>

namespace rp::host::packs {

// One context. Every call is made on the thread driving the registry, which for the plugin is the main thread its
// control plane is confined to.
struct PackFollower {
    std::function<void()> start;     // start a catch-up (the control plane's __rp_packCatchUp)
    std::function<bool()> settled;   // whether the catch-up last started has settled (__rp_packCatchUpSettled)
    std::function<void()> pump;      // run the context's job loop once
    std::function<void()> finished;  // after a catch-up settled: the DAW's parameter map and latency read again
    // Whether the context's own editor is open (null: it has none). An open editor runs React on the context and owns
    // an LVGL instance, so only that editor's own pass steps it; another editor's pass would run its jobs against the
    // wrong LVGL instance (the two-instance LVGL hazard).
    std::function<bool()> editorOpen;
};

class PackFollowers {
public:
    using Id = std::uint64_t;

    // `caughtUp` is the table revision whose packs the context has loaded already (read before its launch load).
    Id add(PackFollower follower, std::uint64_t caughtUp);
    // Gone at once, or, from inside a pass on this thread, when the pass ends; a remove from another thread waits for
    // the pass. After it returns no pass calls the follower again.
    void remove(Id id);
    // One pass: each follower behind `revision` starts a catch-up, each one in flight is pumped once, and each that
    // settled is finished and marked caught up to the revision its catch-up started at (so one started before the
    // table moved again starts again). `self` is the follower whose editor runs the pass (0 for none): a follower with
    // its own editor open is stepped only by its own pass. Answers how many are behind or in flight afterwards, a
    // skipped one included.
    std::size_t drive(std::uint64_t revision, Id self = 0);
    // `id` caught up now, pumped until it settles or `deadline` passes: an instance's own entry (setState). True when
    // it is caught up to `revision` afterwards; an unknown id answers true (nothing to wait for).
    bool catchUp(Id id, std::uint64_t revision, std::chrono::steady_clock::time_point deadline);
    // Every follower caught up to `revision`, nothing in flight.
    bool idle(std::uint64_t revision) const;
    std::size_t size() const;

private:
    struct Entry {
        Id            id;
        PackFollower  follower;
        std::uint64_t caughtUp;
        std::uint64_t startedAt = 0;  // the revision the catch-up in flight started at
        bool          inFlight = false;
        bool          dead = false;  // removed during a pass; erased when the outermost one ends
    };
    // One follower's share of a pass; false when it is still behind or in flight afterwards.
    bool step(Entry& e, std::uint64_t revision);
    void eraseDead();

    // Recursive: a follower's `finished` reaches the DAW, which may call back into this thread's registry (another
    // instance's setState, an instance made or destroyed) in the middle of a pass.
    mutable std::recursive_mutex mutex_;
    std::list<Entry>             entries_;  // a list: an add during a pass moves no entry the pass is holding
    Id                           next_ = 1;
    int                          depth_ = 0;  // passes in progress on the thread holding mutex_
};

// The process's registry, which every plugin instance joins.
PackFollowers& processFollowers();

}  // namespace rp::host::packs
```

  Create `src/host/packs/PackFollowers.cpp`:

```cpp
#include "host/packs/PackFollowers.hpp"

#include <algorithm>

namespace rp::host::packs {

PackFollowers::Id PackFollowers::add(PackFollower follower, std::uint64_t caughtUp) {
    std::lock_guard<std::recursive_mutex> hold(mutex_);
    const Id id = next_++;
    entries_.push_back(Entry{id, std::move(follower), caughtUp});
    return id;
}

void PackFollowers::remove(Id id) {
    std::lock_guard<std::recursive_mutex> hold(mutex_);
    for (auto it = entries_.begin(); it != entries_.end(); ++it) {
        if (it->id != id) continue;
        if (depth_ > 0) it->dead = true;
        else entries_.erase(it);
        return;
    }
}

bool PackFollowers::step(Entry& e, std::uint64_t revision) {
    if (e.dead) return true;
    if (!e.inFlight) {
        if (e.caughtUp >= revision) return true;
        e.inFlight = true;
        e.startedAt = revision;
        e.follower.start();
        if (e.dead) return true;
    }
    e.follower.pump();
    if (e.dead || !e.follower.settled()) return e.dead;
    e.inFlight = false;
    e.caughtUp = e.startedAt;
    e.follower.finished();
    if (e.dead) return true;
    if (e.caughtUp < revision) return step(e, revision);  // the table moved during it: once more
    return true;
}

void PackFollowers::eraseDead() {
    entries_.remove_if([](const Entry& e) { return e.dead; });
}

std::size_t PackFollowers::drive(std::uint64_t revision, Id self) {
    std::lock_guard<std::recursive_mutex> hold(mutex_);
    ++depth_;
    std::size_t busy = 0;
    // Only the entries there when the pass began: one added during it is appended (a list moves no other entry) and
    // waits for the next pass.
    const std::size_t count = entries_.size();
    auto it = entries_.begin();
    for (std::size_t i = 0; i < count; ++i, ++it) {
        Entry& e = *it;
        if (e.dead) continue;
        const bool ownEditor = e.follower.editorOpen && e.follower.editorOpen();
        if (ownEditor && e.id != self) {
            if (e.inFlight || e.caughtUp < revision) ++busy;  // left for its own editor's pass
            continue;
        }
        if (!step(e, revision)) ++busy;
    }
    if (--depth_ == 0) eraseDead();
    return busy;
}

bool PackFollowers::catchUp(Id id, std::uint64_t revision, std::chrono::steady_clock::time_point deadline) {
    std::lock_guard<std::recursive_mutex> hold(mutex_);
    auto it = std::find_if(entries_.begin(), entries_.end(), [id](const Entry& e) { return e.id == id && !e.dead; });
    if (it == entries_.end()) return true;
    ++depth_;
    bool done = step(*it, revision);
    while (!done && std::chrono::steady_clock::now() < deadline) done = step(*it, revision);
    const bool caughtUp = !it->dead && !it->inFlight && it->caughtUp >= revision;
    if (--depth_ == 0) eraseDead();
    return caughtUp || done;
}

bool PackFollowers::idle(std::uint64_t revision) const {
    std::lock_guard<std::recursive_mutex> hold(mutex_);
    return std::all_of(entries_.begin(), entries_.end(),
                       [revision](const Entry& e) { return e.dead || (!e.inFlight && e.caughtUp >= revision); });
}

std::size_t PackFollowers::size() const {
    std::lock_guard<std::recursive_mutex> hold(mutex_);
    return static_cast<std::size_t>(
        std::count_if(entries_.begin(), entries_.end(), [](const Entry& e) { return !e.dead; }));
}

PackFollowers& processFollowers() {
    static PackFollowers followers;
    return followers;
}

}  // namespace rp::host::packs
```

  Note for the implementer: `drive` reads `entries_.size()` before the pass, so an entry added inside it waits for the
  next pass. If a test and this sketch disagree, keep the test's behaviour and say so in the report.

  Add `src/host/packs/PackFollowers.cpp` to `retroplug-packs` in `packages/native/CMakeLists.txt`, after
  `DevelopmentPacks.cpp`:

```cmake
    # the contexts that follow the table's live loads: every plugin instance (docs/downloadable-packs-m5d-plan.md)
    src/host/packs/PackFollowers.cpp
```

- [ ] **Step 4: Run it green.**

```bash
cmake --build build --target retroplug-packs-test -j$(nproc)
build/bin/retroplug-packs-test "[pack-followers]"
```

  Expected: `All tests passed (N assertions in 7 test cases)`.

- [ ] **Step 5: Commit.**

```bash
git add packages/native/src/host/packs/PackFollowers.hpp packages/native/src/host/packs/PackFollowers.cpp packages/native/CMakeLists.txt packages/native/cmake/tests.cmake packages/native/test/packs/PackFollowers.test.cpp
git commit -m "packs: the follower registry, the contexts a live load in another instance reaches"
```

---

### Task 3: Two real contexts follow one live load

**Files:**
- Test: `packages/native/test/plugin/PackModules.test.cpp`

This proves the registry against real txiki contexts sharing one table: what the plugin does, without DPF. The
contexts' catch-up is a few lines of JS standing in for the control plane's (Task 4 builds the real one).

- [ ] **Step 1: Write the test.** Add `#include "host/packs/PackFollowers.hpp"` and, at the end of the file:

```cpp
namespace {

// A control plane's catch-up in miniature: import every loaded pack's app half this context has not, then say so.
constexpr const char* kCatchUp = R"js(
globalThis.__caughtUp = true;
globalThis.__seen = "";
globalThis.__rp_packCatchUp = () => {
  globalThis.__caughtUp = false;
  const ids = JSON.parse(globalThis.__rp_packList()).filter((p) => p.halves.includes("app")).map((p) => p.id);
  Promise.all(ids.map((id) => import("pack:" + id + "/app"))).then(() => {
    globalThis.__seen = ids.join(",");
    globalThis.__caughtUp = true;
  });
};
)js";

rp::host::packs::PackFollower followerOf(Runtime& rt, int* finished) {
    return rp::host::packs::PackFollower{
        [&rt] { evalModule(rt, "globalThis.__rp_packCatchUp();"); },
        [&rt] { return readString(rt, "globalThis.__caughtUp") == "true"; },
        [&rt] { rt.host.pump(); },
        [finished] { ++*finished; }};
}

}  // namespace

TEST_CASE("a live load in one context reaches another through the followers, once", "[pack-modules][pack-followers]") {
    PackTable table;
    Runtime a;
    Runtime b;
    for (Runtime* rt : {&a, &b}) {
        REQUIRE(rp::host::registerSharedModules(rt->ctx(), rp_fx_modules, rp_fx_modules_count).empty());
        rp::host::installPackLoader(rt->ctx(), table, rp_fx_modules, rp_fx_modules_count);
        evalModule(*rt, kCatchUp);
    }
    rp::host::packs::PackFollowers followers;
    int finishedA = 0;
    int finishedB = 0;
    followers.add(followerOf(a, &finishedA), table.revision());
    const auto idB = followers.add(followerOf(b, &finishedB), table.revision());

    // A loads a pack live, as an editor's Settings would; B's context has not heard of it.
    const std::string good = fixture("pmgood").generic_string();
    CHECK(readString(a, "globalThis.__rp_packLoadNow(" + quoted(good) + ")") == R"({"loaded":"pmgood"})");
    CHECK(readString(b, "globalThis.__seen") == "");

    // The passes an editor's idle would run, until both are caught up.
    for (int i = 0; i < 1000 && followers.drive(table.revision()) > 0; ++i) {}
    CHECK(followers.idle(table.revision()));
    CHECK(readString(b, "globalThis.__seen") == "pmgood");
    CHECK(finishedA == 1);
    CHECK(finishedB == 1);

    // Caught up: another pass starts nothing.
    CHECK(followers.drive(table.revision()) == 0);
    CHECK(finishedB == 1);

    // A refusal moves the table too, so the followers hear of it.
    CHECK(readString(a, "globalThis.__rp_packLoadNow('/no/such/pack/1.0.0')").rfind(R"({"refused":")", 0) == 0);
    for (int i = 0; i < 1000 && followers.drive(table.revision()) > 0; ++i) {}
    CHECK(finishedB == 2);
    followers.remove(idB);
    CHECK(followers.size() == 1);
}
```

- [ ] **Step 2: Run it.** This case exercises Tasks 1 and 2 together; red is not expected (both are built). Run it and
  confirm it passes; then break it on purpose (comment out the `followers.drive` loop) to see
  `globalThis.__seen == "pmgood"` fail, and restore it. Report both lines.

```bash
cmake --build build --target retroplug-classid-test -j$(nproc)
build/bin/retroplug-classid-test "[pack-followers]"
```

  Expected: `All tests passed`.

- [ ] **Step 3: Commit.**

```bash
git add packages/native/test/plugin/PackModules.test.cpp
git commit -m "test: a live load in one context reaches another through the followers"
```

---

### Task 4: TS: `catchUpPacks` and the control plane's catch-up globals

**Files:**
- Modify: `packages/retroplug/src/packs/loadPackNow.ts`, `packages/retroplug/src/pluginControlPlane.ts`
- Test: `packages/retroplug/test/packs/load-pack-now.test.ts`

- [ ] **Step 1: Write the failing tests.** In `load-pack-now.test.ts`, import `catchUpPacks` beside `loadPackNow` and
  append:

```ts
test("a catch-up loads what this module set has not, and moves the status only when nothing committed", async () => {
  const pack = dataPack("cu-a");
  g.__rp_packList = () => JSON.stringify([pack]);
  let told = 0;
  const off = subscribePackStatus(() => told++);
  let built = 0;
  await catchUpPacks({ protocol: () => (built++, []) });
  expect(built).toBe(1);
  expect(packStatus().loaded["cu-a"]).toEqual(["protocol"]);
  expect(told).toBe(0); // the commit schedules the re-resolve itself
  // Nothing new: the table moved for another reason (a refusal), so the status listeners hear of it.
  await catchUpPacks({ protocol: () => (built++, []) });
  expect(built).toBe(1);
  expect(told).toBe(1);
  off();
  delete g.__rp_packList;
});

test("a catch-up leaves a pack this module set refused alone", async () => {
  const pack = dataPack("cu-b");
  g.__rp_packList = () => JSON.stringify([pack]);
  await catchUpPacks({
    protocol: () => {
      throw new Error("refused here");
    },
  });
  expect(packStatus().refused["cu-b"]).toBe("refused here");
  let built = 0;
  await catchUpPacks({ protocol: () => (built++, []) });
  expect(built).toBe(0);
  expect(packStatus().refused["cu-b"]).toBe("refused here");
  delete g.__rp_packList;
});
```

  Rewrap the first test's title line if it passes 120 columns.

- [ ] **Step 2: Run it red.** `pnpm test load-pack-now`. Expected: an import error naming `catchUpPacks`.

- [ ] **Step 3: Implement.** In `loadPackNow.ts`, import `forgetNativeRefusals` from `./refusals` beside
  `packStatusChanged`, and append:

```ts
const loadedHalves = (): number => Object.values(packStatus().loaded).reduce((n, halves) => n + halves.length, 0);

/** A plugin instance catching up with the process's table after a live load in another instance
 *  (docs/downloadable-packs-m5d-design.md section 1): this module set's loader again, with no native load, which loads
 *  only the halves of packs the table holds and this module set has not loaded or refused. A commit schedules the
 *  re-resolve; a catch-up that committed nothing moves the status, since the table moved for a refusal the
 *  placeholders and Settings > Packs should read. Never rejects. */
export async function catchUpPacks(builders?: Partial<Record<HalfKind, HalfBuilder>>): Promise<void> {
  forgetNativeRefusals();
  const before = loadedHalves();
  await loadPacks(nativePackHost(), builders ?? loadedBuilders() ?? APP_BUILDERS);
  if (loadedHalves() === before) packStatusChanged();
}
```

  In `pluginControlPlane.ts`, import `catchUpPacks` from `./packs/loadPackNow`, add the two lines to the header's
  globals list:

```ts
//   __rp_packCatchUp()          - catch up with a live load another instance made (M5d); fire and forget
//   __rp_packCatchUpSettled()   - "true" once the last catch-up and the re-resolve it scheduled have run
```

  and after `__rp_loadPackNow`:

```ts
// The catch-up (docs/downloadable-packs-m5d-design.md section 1): every plugin instance has its own context, and a
// pack another instance loaded live reaches this one's loader only through here. The editor idle that drives the
// process's followers starts it and pumps this context until it says it settled, then re-reads the parameter map and
// the latency, as after a project load. One more turn of the job queue after the load, so the re-resolve its commit
// scheduled has run first.
let catchUp: Promise<void> | null = null;
g.__rp_packCatchUp = (): void => {
  const run = catchUpPacks().then(() => Promise.resolve());
  catchUp = run;
  void run.finally(() => {
    if (catchUp === run) catchUp = null;
  });
};
g.__rp_packCatchUpSettled = (): string => String(catchUp === null);
```

- [ ] **Step 4: Run it green.** `pnpm test load-pack-now`, then `pnpm test packs` and `pnpm typecheck`. Expected: all
  pass.

- [ ] **Step 5: Commit.**

```bash
git add packages/retroplug/src/packs/loadPackNow.ts packages/retroplug/src/pluginControlPlane.ts packages/retroplug/test/packs/load-pack-now.test.ts
git commit -m "packs: catchUpPacks, and the plugin control plane's catch-up globals"
```

---

### Task 5: The plugin follows: joining, `setState` and the editor's drive

**Files:**
- Modify: `packages/native/plugin/PluginShared.hpp`, `PluginDSP.cpp`, `PluginUI.cpp`

No unit test reaches `PluginDSP` (no test builds one in-process); Task 3 proves the registry over real contexts and
Task 9's Reaper leg proves this glue in a DAW. Build and run the plugin tier here.

- [ ] **Step 1: `SharedDSP`.** In `PluginShared.hpp`, after `reclaimReleased`:

```cpp
    // One pass over the process's pack followers (host/packs/PackFollowers): every plugin instance whose control plane
    // has not caught up with a live load another instance made loads the new pack's halves, its context pumped here
    // until the catch-up settles, then re-reads its parameter map and latency. Every editor calls it every idle, the
    // one that loaded included, so an instance whose editor is closed follows within a few frames. Main thread only.
    std::function<void()> followLiveLoads;
    // Whether this instance's editor is open (PluginUI sets it while it lives): another editor's pass then leaves this
    // instance's context to this editor, which owns its LVGL instance and pumps it (PackFollower::editorOpen).
    bool editorOpen = false;
```

- [ ] **Step 2: `PluginDSP`.** Include `"host/packs/PackFollowers.hpp"`. Add a member after `jsReady_`:

```cpp
    // This instance's place among the process's pack followers (0 before the control plane is ready): a pack another
    // instance loads live reaches this context's loader through it (docs/downloadable-packs-m5d-design.md section 1).
    rp::host::packs::PackFollowers::Id follower_ = 0;
```

  In `bootControlPlane`, read the table's revision before the bundle evaluates (just before `installPackLoader`):

```cpp
        // What this context's launch load will have seen: a pack loaded after this point is caught up with later.
        const std::uint64_t launchRevision = rp::host::packs::processPacks().revision();
```

  and after the `shared_.reclaimReleased` assignment:

```cpp
        // Follow the process's live loads (docs/downloadable-packs-m5d-design.md section 1). Every callback runs on the
        // main thread, from an editor's idle or this instance's setState.
        follower_ = rp::host::packs::processFollowers().add(
            rp::host::packs::PackFollower{
                [this] { callGlobal("__rp_packCatchUp", nullptr); },
                [this] { return callGlobal("__rp_packCatchUpSettled", nullptr) == "true"; },
                [this] { host_.pump(); },
                [this] {
                    updateParameterMap();
                    updateLatency();
                },
                [this] { return shared_.editorOpen; }},
            launchRevision);
        shared_.followLiveLoads = [this] {
            rp::host::packs::processFollowers().drive(rp::host::packs::processPacks().revision(), follower_);
        };
```

  At the top of `~PluginDSP()`, before `clearGraph`:

```cpp
        // Out of the followers first: no editor's pass may call into this context once its members start to go.
        if (follower_ != 0) rp::host::packs::processFollowers().remove(follower_);
```

  In `setState`, after `handoff_.stateTick();` and before `__rp_loadProjectB64`:

```cpp
        // A pack another instance loaded live is this context's too before the project meets it, so a system on it
        // opens running rather than as a placeholder. Bounded as the boot's wait is. Not while this instance's editor
        // is open: pumping its context here would run its React jobs outside its LVGL instance, and its own idle
        // catches it up within a frame (the project re-resolves then).
        if (follower_ != 0 && !shared_.editorOpen)
            rp::host::packs::processFollowers().catchUp(
                follower_, rp::host::packs::processPacks().revision(),
                std::chrono::steady_clock::now() + rp::host::kHostReadyDeadline);
```

- [ ] **Step 3: `PluginUI`.** In the constructor, right after `sharedDsp_ = shared;` (line 245), mark the editor open
  (`if (sharedDsp_ != nullptr) sharedDsp_->editorOpen = true;`), and in `~PluginUI()`, after its last
  `reclaimReleased` tick, mark it closed (`if (sharedDsp_ != nullptr) sharedDsp_->editorOpen = false;`). In `uiIdle()`,
  before `jsEngine.tick()`:

```cpp
        // The process's pack followers, one pass: a pack this or another instance loaded live reaches every instance's
        // control plane, an editor-less one's too (PluginShared.hpp).
        if (sharedDsp_ != nullptr && sharedDsp_->followLiveLoads) sharedDsp_->followLiveLoads();
```

- [ ] **Step 4: Build and run.**

```bash
cmake --build build -j$(nproc)
pnpm test:plugin
```

  Expected: the build succeeds with no warning in the touched files, and `test:plugin` passes (18 binaries).

- [ ] **Step 5: Commit.**

```bash
git add packages/native/plugin/PluginShared.hpp packages/native/plugin/PluginDSP.cpp packages/native/plugin/PluginUI.cpp
git commit -m "plugin: every instance follows the process's live loads, from any editor's idle and at setState"
```

---

### Task 6: Concurrent installs: staging under `.install/`, the id's folder under the hold

**Files:**
- Modify: `packages/native/src/host/packs/PackInstall.hpp`, `PackInstall.cpp`, `PackState.hpp`, `PackState.cpp`
- Test: `packages/native/test/packs/PackInstall.test.cpp`, `packages/native/test/packs/PackState.test.cpp`

- [ ] **Step 1: Write the failing tests.** In `PackInstall.test.cpp`, include `<functional>` and, on
  POSIX, `<sys/wait.h>` and `<unistd.h>` (as `PackState.test.cpp` does). Rewrite the three staging cases' paths:
  `tmp.roots().data / "instfix" / ".install-999999-0"` becomes `tmp.roots().data / ".install" / "instfix-999999-0"`
  (and its `.lock`), likewise `999998`, and in "an install clears a staging folder a crashed install's name left
  behind" the name becomes `"instfix-" + std::to_string(rp::currentProcessId()) + "-" + std::to_string(k)` under
  `tmp.roots().data / ".install"`. In the first case's check (line 82), also check `.install/` holds nothing:

```cpp
    for (const auto& [path, bytes] : snapshot(tmp.roots().data))
        CHECK((path.find(".install-") == std::string::npos && path.rfind(".install/", 0) != 0));
```

  Add:

```cpp
TEST_CASE("a settle between an install's unpack and its hold cannot take the id's folder from under it",
          "[packs-install]") {
    TempDir tmp;
    PackTable table({}, tmp.roots().data);
    std::string why;
    REQUIRE(writePackState(tmp.roots().data, PackState{}, &why));
    bool paused = false;
    bool idFolderBeforeHold = true;
    bool stagedUnderInstall = false;
    struct Unhook {
        ~Unhook() { installPauseForTest() = nullptr; }
    } unhook;
    // Where another process's launch can settle: after the unpack, before the install's state.lock hold.
    installPauseForTest() = [&] {
        paused = true;
        idFolderBeforeHold = fs::exists(tmp.roots().data / "instfix");
        std::error_code ec;
        for (fs::directory_iterator it(tmp.roots().data / ".install", ec); !ec && it != fs::directory_iterator();
             it.increment(ec))
            if (it->is_directory() && fs::exists(it->path() / "pack.json")) stagedUnderInstall = true;
        std::string w;
        CHECK(settlePackState(tmp.roots().data, &w));
    };
    const auto r = installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why);
    INFO(why);
    CHECK(paused);
    CHECK_FALSE(idFolderBeforeHold);  // nothing of the id exists outside the hold, so a settle can remove nothing of it
    CHECK(stagedUnderInstall);
    REQUIRE(r);
    CHECK(fs::exists(tmp.roots().data / "instfix" / "1.0.0" / "pack.json"));
}

#if !defined(_WIN32)
TEST_CASE("processes installing into one packs folder at once while another settles leave a valid state.json",
          "[packs-install]") {
    TempDir tmp;
    const fs::path root = tmp.roots().data;
    std::string why;
    REQUIRE(writePackState(root, PackState{}, &why));
    // Archives first, in the parent: two versions of one id, and ten ids for each of two children.
    const fs::path one = archiveOf(tmp, "concfix", "1.0.0");
    const fs::path two = archiveOf(tmp, "concfix", "1.1.0");
    std::vector<fs::path> many[2];
    for (int c = 0; c < 2; ++c)
        for (int j = 0; j < 10; ++j)
            many[c].push_back(archiveOf(tmp, "conc" + std::to_string(c) + "x" + std::to_string(j), "1.0.0"));
    // fork carries PackState.test.cpp's single-threaded assumption: no other thread runs in this process here.
    std::vector<pid_t> children;
    const auto spawn = [&](auto&& body) {
        const pid_t pid = fork();
        REQUIRE(pid >= 0);
        if (pid == 0) _exit(body() ? 0 : 1);
        children.push_back(pid);
    };
    const auto installAll = [&](const std::vector<fs::path>& archives) {
        PackTable table({}, root);
        for (const fs::path& a : archives) {
            std::string w;
            if (!installPack(tmp.roots(), a, table, &w)) return false;
        }
        return true;
    };
    spawn([&] { return installAll({one}); });
    spawn([&] { return installAll({two}); });
    spawn([&] { return installAll(many[0]); });
    spawn([&] { return installAll(many[1]); });
    spawn([&] {
        for (int i = 0; i < 200; ++i) {
            std::string w;
            if (!settlePackState(root, &w)) return false;
        }
        return true;
    });
    for (const pid_t pid : children) {
        int status = 0;
        REQUIRE(waitpid(pid, &status, 0) == pid);
        CHECK((WIFEXITED(status) && WEXITSTATUS(status) == 0));
    }
    const auto state = readPackState(root, &why);
    INFO(why);
    REQUIRE(state);
    CHECK(state->packs.size() == 21);
    for (const InstalledPack& p : state->packs) {
        INFO(p.id);
        CHECK(fs::exists(root / p.id / p.active / "pack.json"));
        CHECK(fs::exists(root / p.id / p.active / "js" / "app.js"));
    }
    const InstalledPack* conc = state->find("concfix");
    REQUIRE(conc);
    CHECK((conc->active == "1.0.0" || conc->active == "1.1.0"));
    std::error_code ec;
    CHECK((!fs::exists(root / ".install", ec) || fs::is_empty(root / ".install", ec)));
}
#endif
```

  In `PackState.test.cpp`, add (with `FileLock.hpp` included as it already is):

```cpp
TEST_CASE("a settle sweeps the staging an install left behind, and spares one at work", "[packs-folders]") {
    TempDir tmp;
    const fs::path root = tmp.roots().data;
    const fs::path stale = root / ".install" / "instfix-999999-0";
    const fs::path live = root / ".install" / "instfix-999998-0";
    const fs::path legacy = root / "instfix" / ".install-999997-0";  // an older build's place for it
    for (const fs::path& d : {stale, live, legacy}) fs::create_directories(d / "js");
    std::ofstream(root / ".install" / "instfix-999999-0.lock").close();
    std::ofstream(root / "instfix" / ".install-999997-0.lock").close();
    std::string why;
    auto lock = FileLock::acquire(root / ".install" / "instfix-999998-0.lock", FileLock::Mode::Exclusive, false, &why);
    REQUIRE(lock);
    // No state.json: staging is swept all the same (it is no installed pack).
    REQUIRE(settlePackState(root, &why));
    CHECK_FALSE(fs::exists(stale));
    CHECK_FALSE(fs::exists(root / ".install" / "instfix-999999-0.lock"));
    CHECK_FALSE(fs::exists(legacy));
    CHECK(fs::exists(live));
}
```

- [ ] **Step 2: Run them red.**

```bash
cmake --build build --target retroplug-packs-test -j$(nproc)
build/bin/retroplug-packs-test "[packs-install]"
build/bin/retroplug-packs-test "[packs-folders]"
```

  First add the seam alone, in today's code: declare in `PackInstall.hpp`

```cpp
// A test's seam: when set, installPack calls it on its own thread after the unpack and before it takes the state.lock
// hold, which is where another process's settle can run. Unset in every host.
std::function<void()>& installPauseForTest();
```

  define it in `PackInstall.cpp` (`std::function<void()>& installPauseForTest() { static std::function<void()> f;
  return f; }`), and call it (`if (installPauseForTest()) installPauseForTest()();`) right after `unpackTo`. Then run
  the red. Expected: the seam case fails at `CHECK_FALSE(idFolderBeforeHold)` and `CHECK(stagedUnderInstall)` (today the
  id's folder is made first and staging is inside it); the renamed staging cases and the settle sweep fail. The forked
  case may pass or fail today (the race is narrow); report what it did.

- [ ] **Step 3: Implement.** In `PackState.hpp`, after `deleteUnheldVersion`'s declaration:

```cpp
// Where an install unpacks: <dataRoot>/.install/<id>-<pid>-<n>/, beside its lock file <name>.lock (a '.'-prefixed
// folder, which no pack id can name, so a settle's version walk never reaches it).
inline constexpr const char* kStagingDir = ".install";

// Every staging folder whose installer is gone (its lock file can be taken: a crashed install's) removed with its lock
// file, under <dataRoot>/.install/ and an older build's <dataRoot>/<id>/.install-* alike. Called within the exclusive
// state.lock hold, by an install and by a settle; an installer at work holds its own lock file, so its folder stays.
void sweepAbandonedStaging(const std::filesystem::path& dataRoot);
```

  Update the header's comment block (lines 20 to 23) so it says an install unpacks under `.install/` and makes the
  id's folder only within the hold.

  In `PackState.cpp`, include `"host/packs/FileLock.hpp"` if it is not already, and add (the body is the old
  `sweepAbandonedStaging`, walking two places):

```cpp
namespace {

// Every staging folder in `dir` whose name starts with `prefix` and whose installer is gone, removed with its lock.
void sweepStagingIn(const fs::path& dir, const std::string& prefix) {
    std::error_code ec;
    std::vector<fs::path> staged;
    for (fs::directory_iterator it(dir, ec); !ec && it != fs::directory_iterator(); it.increment(ec)) {
        std::error_code typeEc;
        if (startsWith(displayPath(it->path().filename()), prefix) && it->is_directory(typeEc))
            staged.push_back(it->path());
    }
    for (const fs::path& staging : staged) {
        fs::path lockFile = staging;
        lockFile += ".lock";
        auto lock = FileLock::acquire(lockFile, FileLock::Mode::Exclusive, false, nullptr);
        if (!lock) continue;  // its installer is at work
        std::error_code removeEc;
        fs::remove_all(staging, removeEc);
        lock.reset();
        fs::remove(lockFile, removeEc);
    }
}

}  // namespace

void sweepAbandonedStaging(const fs::path& dataRoot) {
    sweepStagingIn(dataRoot / kStagingDir, "");
    std::error_code ec;
    for (fs::directory_iterator ids(dataRoot, ec); !ec && ids != fs::directory_iterator(); ids.increment(ec)) {
        std::error_code typeEc;
        if (ids->is_directory(typeEc) && isPackId(displayPath(ids->path().filename())))
            sweepStagingIn(ids->path(), ".install-");
    }
}
```

  Keep the helper in this file's existing anonymous namespace if it has one. In `settlePackState(dataRoot, held,
  why)`, after the exclusive-mode check and before the `state.json` existence check:

```cpp
    // Staging is no installed pack, so it goes whether or not state.json exists.
    sweepAbandonedStaging(dataRoot);
```

  In `PackInstall.cpp` (the seam stays, called after the unpack):
  - delete `kStagingPrefix`, `lockFileOf` stays (it appends `.lock`), and delete the old `sweepAbandonedStaging`;
  - the staging path becomes

```cpp
    const fs::path stagingDir = roots.data / kStagingDir;
    const fs::path staging = stagingDir / (m.id + "-" + std::to_string(RP_GETPID()) + "-" +
                                           std::to_string(serial.fetch_add(1)));
    std::error_code ec;
    fs::create_directories(stagingDir, ec);
    if (ec) return refuse(why, "cannot make " + displayPath(stagingDir) + ": " + ec.message()), std::nullopt;
```

    replacing the `create_directories(packDir, ...)` lines;
  - `cleanUp` no longer removes `packDir` (a racer may have made it within its hold);
  - inside the hold, `sweepAbandonedStaging(packDir)` becomes `sweepAbandonedStaging(roots.data)`, and before
    `fs::rename(staging, target, ec)`:

```cpp
    // The id's folder is made here, within the hold, so no settle can remove it before the move lands in it.
    const bool madePackDir = !fs::exists(packDir, ec);
    fs::create_directories(packDir, ec);
    if (ec) {
        refuse(why, "cannot make " + displayPath(packDir) + ": " + ec.message());
        return cleanUp(), std::nullopt;
    }
    // A failure below leaves no empty id folder this install made, removed while the hold still covers it.
    const auto dropMadePackDir = [&] {
        std::error_code e;
        if (madePackDir && fs::is_empty(packDir, e) && !e) fs::remove(packDir, e);
    };
```

    and call `dropMadePackDir()` before `cleanUp()` in the rename-failure and record-failure paths (the record failure
    removes `target` first, as it does today).

  Every comment that says the staging folder is "beside the versions" or in `<id>/` is rewritten to `.install/`.

- [ ] **Step 4: Run them green.**

```bash
cmake --build build --target retroplug-packs-test -j$(nproc)
build/bin/retroplug-packs-test "[packs-install]"
build/bin/retroplug-packs-test "[packs-folders]"
build/bin/retroplug-packs-test
```

  Expected: all pass (the whole binary as before, with its one known skip). Run the forked case ten times
  (`for i in $(seq 10); do build/bin/retroplug-packs-test "processes installing*" || break; done`) and report it
  stayed green.

- [ ] **Step 5: Commit.**

```bash
git add packages/native/src/host/packs/PackInstall.hpp packages/native/src/host/packs/PackInstall.cpp packages/native/src/host/packs/PackState.hpp packages/native/src/host/packs/PackState.cpp packages/native/test/packs/PackInstall.test.cpp packages/native/test/packs/PackState.test.cpp
git commit -m "packs: an install stages under .install and makes its id's folder inside the state.lock hold"
```

---

### Task 7: The sanitizer legs: a live load while the audio thread runs

**Files:**
- Create: `packages/retroplug/test-native/packless/live-load-audio.test.ts`
- Modify: `packages/retroplug/scripts/run-native-tests.mjs`, `tools/run-sanitizer.sh`

- [ ] **Step 1: Write the test.** Create `test-native/packless/live-load-audio.test.ts`:

```ts
// A live load while the audio thread runs (docs/downloadable-packs-m5d-design.md section 3), on retroplug-host-packs
// with no pack on the path: a Game Boy plays on the driver's thread while Mesen and BlipToaster load live and the
// re-resolve publishes the NES system in its placeholder's slot. tools/run-sanitizer.sh runs it under TSAN and ASAN,
// with instrumented packs (RETROPLUG_PACKS_BUILD), where it is the whole host's proof that a pack's native and TS
// halves arriving mid-play race nothing. The audio is checked after the driver stops, on the pull path: a ch1 note
// reaches the NES system that was a placeholder when the audio started.
import { test, expect } from "@retroplug/testing";
import { bootSession } from "../../src/bootSession";
import { loadPackNow } from "../../src/packs/loadPackNow";

declare const __CONFIG_DIR__: string;
declare const __REPO_RESOURCES_DIR__: string;
declare const __MESEN_PACK__: string;
declare const __BLIPTOASTER_PACK__: string;

const versionOf = (dir: string): string => dir.slice(dir.lastIndexOf("/") + 1);
const rms = (a: Float32Array): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * a[i];
  return a.length ? Math.sqrt(s / a.length) : 0;
};

test("Mesen and BlipToaster load live while the audio thread plays, and the NES placeholder comes up", async () => {
  const s = bootSession();
  const be = s.backend;
  const MESEN = { id: "mesen", name: "Mesen", version: versionOf(__MESEN_PACK__) };
  const BLIP = { id: "bliptoaster", name: "BlipToaster", version: versionOf(__BLIPTOASTER_PACK__) };
  const nes = {
    platform: "nes",
    core: "mesen",
    romPath: `${__REPO_RESOURCES_DIR__}/roms/bliptoaster.nes`,
    roles: [
      { kind: "mesen", config: {} },
      { kind: "nes-n8-midi", config: {} },
      { kind: "bliptoaster", config: {} },
      { kind: "bliptoaster-assets", config: { overrides: [] } },
    ],
    provenance: { platform: MESEN, roles: { mesen: MESEN, bliptoaster: BLIP, "bliptoaster-assets": BLIP } },
  };
  const gb = { platform: "gb", core: "sameboy", embeddedRom: "mgb", roles: [{ kind: "sameboy", config: {} }] };
  const path = `${__CONFIG_DIR__}/live-load-audio.rplg`;
  const doc = { schemaVersion: "4", settings: {}, systems: [gb, nes] };
  expect(be.writeFile(path, new TextEncoder().encode(JSON.stringify(doc)))).toBe(true);
  expect(s.project.load(path).kind).toBe("loaded");
  expect(s.project.systems.slotView().map((v) => v.placeholder !== undefined)).toEqual([false, true]);
  s.audio.renderAudio(300);

  // The driver plays on its own thread from here; the loads, the TS halves and the re-resolve's publish cross into it.
  expect(s.audio.startAudio()).toBe(true);
  const before = s.audio.audioCaptured().frames;
  expect(await loadPackNow(__MESEN_PACK__)).toEqual({ loaded: "mesen" });
  expect(await loadPackNow(__BLIPTOASTER_PACK__)).toEqual({ loaded: "bliptoaster" });
  s.audio.sleepMs(300);
  const after = s.audio.audioCaptured().frames;
  expect(s.audio.stopAudio()).toBe(true);
  expect(after > before).toBe(true); // the thread kept playing through both loads

  const now = s.project.systems.slotView();
  expect(now[1].placeholder).toBe(undefined);
  expect(now[1].missingRoles).toBe(undefined);
  s.audio.renderAudio(1000); // the ROM's init settles
  s.audio.stageMidiIn([0x90, 60, 100]); // ch1 NoteOn: sendToAll reaches the NES system's Pulse1
  const [, nesOut] = s.audio.renderAudioPerSystem(1500);
  console.log(`[live-load-audio] nes rms=${rms(nesOut).toFixed(5)}`);
  expect(rms(nesOut) > 0.001).toBe(true);
  s.project.newProject();
});
```

- [ ] **Step 2: Run it.**

```bash
cmake --build build --target retroplug-host-packs retroplug-mesen-pack retroplug-bliptoaster-pack -j$(nproc)
node packages/retroplug/scripts/run-native-tests.mjs --packs packless/live-load-audio
```

  Expected: it passes on the plain build (the behaviour exists; this file is the sanitizer's vehicle). Make it red on
  purpose once by dropping the BlipToaster load (the NES keeps missing roles) to see the `missingRoles` check fail;
  restore it. Report both lines. If `renderAudioPerSystem`'s slot order or the routing does not deliver the note to
  the NES system, stop and report NEEDS_CONTEXT rather than loosening the RMS check.

- [ ] **Step 3: The runner's packs folder.** In `run-native-tests.mjs`, beside `PACKS_BUILD_DIR`:

```js
// RETROPLUG_PACKS_BUILD points the pack mode at another build's packs (tools/run-sanitizer.sh's instrumented ones), so
// an instrumented host never loads an uninstrumented pack.
const PACKS_BUILD_ROOT = process.env.RETROPLUG_PACKS_BUILD || join(REPO, "build/packs");
```

  and make `MESEN_PACK`, `BLIPTOASTER_PACK` and `PACKS_BUILD_DIR` start from `PACKS_BUILD_ROOT` instead of
  `join(REPO, "build/packs")`. Move the definitions so `PACKS_BUILD_ROOT` comes first.

- [ ] **Step 4: The sanitizer script.** In `tools/run-sanitizer.sh`, after the packs leg (before the final `[ "$rc"
  -eq 0 ]` line):

```bash
# A live load while the audio thread runs, through the whole host (docs/downloadable-packs-m5d-design.md section 3):
# Mesen and BlipToaster loaded into a playing project on retroplug-host-packs, the host and both packs instrumented.
echo "==> building retroplug-host-packs and the Mesen and BlipToaster packs (instrumented)"
cmake --build "$builddir" -j"$(nproc)" --target retroplug-host-packs retroplug-mesen-pack retroplug-bliptoaster-pack
echo "==> running the live load under audio under $san sanitizer"
if ! RETROPLUG_HOST_PACKS="$repo/$builddir/bin/retroplug-host-packs" RETROPLUG_PACKS_BUILD="$repo/$builddir/packs" \
        node packages/retroplug/scripts/run-native-tests.mjs --packs packless/live-load-audio; then
    echo "!! the live load under audio failed under $san sanitizer" >&2
    rc=1
fi

# The followers over two real contexts (the registry's own cases are in retroplug-packs-test above).
echo "==> building retroplug-classid-test (instrumented)"
cmake --build "$builddir" -j"$(nproc)" --target retroplug-classid-test
echo "==> running the pack followers under $san sanitizer"
if ! "$repo/$builddir/bin/retroplug-classid-test" "[pack-followers]"; then
    echo "!! the pack followers failed under $san sanitizer" >&2
    rc=1
fi
```

  Update the header comment's list of what the script runs. Confirm the build folder's packs land in
  `build-<san>/packs/` (`RP_PACKS_DIR`); if they land elsewhere, point `RETROPLUG_PACKS_BUILD` there.

- [ ] **Step 5: Run both modes.**

```bash
tools/run-sanitizer.sh thread 2>&1 | tee .superpowers/m5d/san-thread.log
tools/run-sanitizer.sh address 2>&1 | tee .superpowers/m5d/san-address.log
```

  These are long (each configures and builds its own tree); run them in the background with a notification. Expected:
  `==> host passed under thread sanitizer` and `... address sanitizer`, no finding. A finding is a real race or leak:
  stop and report it with the sanitizer's report.

- [ ] **Step 6: Commit.**

```bash
git add packages/retroplug/test-native/packless/live-load-audio.test.ts packages/retroplug/scripts/run-native-tests.mjs tools/run-sanitizer.sh
git commit -m "test: a live load while the audio thread runs, under TSAN and ASAN with instrumented packs"
```

---

### Task 8: `retroplug-plugin-packs`, the VST3 that loads Mesen and BlipToaster as packs

**Files:**
- Modify: `package.json` (`retroplug.products`), `packages/native/cmake/plugin.cmake`

- [ ] **Step 1: The product list.** In the root `package.json`'s products, after `packs-desktop`:

```json
      "packs-plugin": ["core", "system", "sameboy", "dsp", "mgb", "lsdj", "graph-runtime", "n8-wire", "n8",
                       "smsggdj", "risa", "host-io", "native"]
```

  (the `plugin` list without `mesen` and `bliptoaster`). Run `pnpm test packages` and `pnpm check:boundaries`; a test
  that enumerates the products may need the new one, which is an addition, not a loosening.

- [ ] **Step 2: The plugin.** In `cmake/plugin.cmake`, after the main plugin's block (after `add_dependencies(retroplug
  ...)`), add a second DPF plugin on the new list, VST3 only and EXCLUDE_FROM_ALL:

```cmake
# retroplug-plugin-packs: the VST3 on packs-plugin (the plugin's list without mesen and bliptoaster), which gets both
# as packs, the plugin's own proof that a pack loads in a DAW and reaches every instance
# (`pnpm reaper:two-instances-pack`, docs/downloadable-packs-m5d-plan.md). Built by name only.
set_property(GLOBAL PROPERTY RP_BUNDLE_PACKAGES_packs-plugin "${RP_PRODUCT_PACKAGES_packs-plugin}")
retroplug_bundles(packs-plugin)
dpf_add_plugin(retroplug-plugin-packs
    TARGETS vst3
    USE_FILE_BROWSER
    FILES_DSP
        plugin/PluginDSP.cpp
        ${RP_BUNDLE_packs-plugin_CP_C}
        ${RP_BUNDLE_packs-plugin_MODULES_C}
    FILES_UI
        plugin/PluginUI.cpp
        ${CMAKE_CURRENT_SOURCE_DIR}/src/host/input/GamepadManager.cpp
        ${RP_BUNDLE_packs-plugin_UI_C}
        ${DPFJS_PATH}/deps/dpf-widgets/generic/LVGL.cpp)
target_include_directories(retroplug-plugin-packs BEFORE PUBLIC ${CMAKE_CURRENT_SOURCE_DIR}/plugin)
target_include_directories(retroplug-plugin-packs PUBLIC ${DPFJS_PATH}/deps/dpf-widgets/generic
                                                         ${CMAKE_SOURCE_DIR}/deps/portable-file-dialogs
                                                         "${RP_PRODUCTS_DIR}/retroplug-plugin-packs")
set_target_properties(retroplug-plugin-packs PROPERTIES RP_BOUNDARY_PACKAGES packs-plugin)
target_link_libraries(retroplug-plugin-packs PUBLIC retroplug-backend retroplug-tjs-runtime retroplug-file-watcher
                                                    lvgl-js-native dpfjs::core retroplug-n8-desktop)
target_compile_definitions(retroplug-plugin-packs PUBLIC DPFJS_ENV_PREFIX="RETROPLUG_")
retroplug_product(retroplug-plugin-packs LIST packs-plugin PROVIDERS n8 TARGETS retroplug-plugin-packs-vst3)
add_dependencies(retroplug-plugin-packs ${RP_BUNDLE_packs-plugin_CP_TARGET} ${RP_BUNDLE_packs-plugin_UI_TARGET})
foreach(_t retroplug-plugin-packs retroplug-plugin-packs-dsp retroplug-plugin-packs-ui retroplug-plugin-packs-vst3)
    if(TARGET ${_t})
        set_target_properties(${_t} PROPERTIES EXCLUDE_FROM_ALL TRUE)
    endif()
endforeach()
```

  Then:
  - Read what `dpf_add_plugin` actually names its targets (DPF's `cmake/DPF-plugin.cmake`): the DSP and UI libraries
    and the vst3 module. Follow DPF's names; the sketch above assumes `<name>-dsp`, `<name>-ui`, `<name>-vst3`.
  - The main plugin's product checks (the `_rp_plugin_binaries` loop) match `retroplug-dsp` and `retroplug-ui` by
    name. Make sure they do not pick up the packs plugin's binaries (whose libraries are `retroplug-plugin-packs-dsp`
    and `-ui`), and give the packs plugin the same Launchpad link check, run on its own binaries.
  - If `retroplug_bundles(packs-plugin)` shares the `plugin` list's bundles by content, it must not: the lists differ
    by two packages, so it makes its own.
  - If the duplication with the main block is large, factor both into one function in this file
    (`_rp_dpf_plugin(name LIST list TARGETS ...)`) rather than copy; the Windows-only standalone block stays the main
    plugin's.

- [ ] **Step 3: Build and check.**

```bash
cmake --build build -j$(nproc)                                   # the default build is unchanged and does not build it
cmake --build build --target retroplug-plugin-packs-vst3 -j$(nproc)
ls build/bin/retroplug-plugin-packs.vst3
nm -C --defined-only $(find build/bin/retroplug-plugin-packs.vst3 -name '*.so') | grep -c 'Mesen::' || true
```

  Expected: the default build does not touch `retroplug-plugin-packs` (check its log), the target builds, and the
  `nm` count is 0 (Mesen is not linked in). Report the count and the default build's line count for the plugin.

- [ ] **Step 4: Run the plugin tier and the boundaries.** `pnpm test:plugin`, `pnpm check:boundaries`,
  `pnpm test packages`. Expected: all pass.

- [ ] **Step 5: Commit.**

```bash
git add package.json packages/native/cmake/plugin.cmake
git commit -m "plugin: retroplug-plugin-packs, a VST3 that gets Mesen and BlipToaster as packs"
```

---

### Task 9: The Reaper leg: a live load in one instance reaches the other

**Files:**
- Create: `packages/native/plugin/LiveLoadProbe.hpp`
- Modify: `packages/native/plugin/PluginDSP.cpp`, `packages/retroplug/src/pluginControlPlane.ts`
- Create: `tools/run-reaper-two-instances-pack.sh`, `tools/reaper-two-instances-pack.lua`
- Modify: `package.json` (scripts)

The leg runs by hand under the device guard (`reaper-env.sh` brings it up, as every Reaper leg). Read
`tools/run-reaper-two-instances.sh` and `tools/reaper-two-instances-load.lua` first: this leg is their shape.

**What it proves.** Two `retroplug-plugin-packs` instances in one Reaper, each autoloading `build/nes.rplg.zip` (a
BlipToaster NES system, a placeholder in this plugin until Mesen and BlipToaster load). Only instance 1's editor is
open. The probe loads Mesen then BlipToaster live from instance 1's editor idle; instance 2, whose editor is closed,
must catch up (its report shows the pack loaded and no placeholder) and, with a MIDI item playing on its track, sound.
Without Tasks 2 to 5, instance 2 stays a placeholder and silent.

- [ ] **Step 1: The report global.** In `pluginControlPlane.ts`, after `__rp_packCatchUpSettled`:

```ts
// The Reaper leg's report (tools/run-reaper-two-instances-pack.sh): the packs this module set loaded and how many of
// the project's systems are placeholders, as JSON.
g.__rp_packReport = (): string =>
  JSON.stringify({
    loaded: Object.keys(packStatus().loaded).sort(),
    placeholders: project.systems.slotView().filter((v) => v.placeholder !== undefined).length,
  });
```

- [ ] **Step 2: The probe.** Create `plugin/LiveLoadProbe.hpp`:

```cpp
// The harness hook behind RETROPLUG_LIVE_LOAD_TEST (tools/run-reaper-two-instances-pack.sh): a live load in one
// plugin instance reaching another in the same process (docs/downloadable-packs-m5d-design.md section 4). Inert, one
// branch per idle and per block, without the variable.
//
// RETROPLUG_LIVE_LOAD_TEST lists version folders (the platform's path-list separator). The first instance whose
// editor idles claims the probe for the process; after kArmAfter idles it loads the first folder live
// (__rp_loadPackNow) and each next one once the table moved and every follower caught up. Then it writes
// RETROPLUG_LIVE_LOAD_SIGNAL (a file the Lua side waits on) and, every kReportEvery idles, prints one line per
// instance:
//   [live-load-test] instance <n> <__rp_packReport JSON> peak=<max |sample| since the last line>
// numbered in construction order. The peak is the instance's output, kept by its run().
#pragma once

#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <functional>
#include <mutex>
#include <string>
#include <vector>

namespace retroplug {

class LiveLoadProbe {
public:
    // One per plugin instance. `report` answers the instance's __rp_packReport (main thread only).
    explicit LiveLoadProbe(std::function<std::string()> report);
    ~LiveLoadProbe();
    LiveLoadProbe(const LiveLoadProbe&) = delete;
    LiveLoadProbe& operator=(const LiveLoadProbe&) = delete;

    bool armed() const { return armed_; }
    // The audio thread, after the block is rendered: the block's peak, kept as a maximum.
    void block(float* const* outputs, unsigned channels, unsigned frames);
    // An editor's idle, after the followers' pass. `loadNow` calls __rp_loadPackNow(dir) on this instance's context;
    // `revision` and `idle` read the process's table and followers.
    void idle(const std::function<void(const std::string&)>& loadNow, const std::function<std::uint64_t()>& revision,
              const std::function<bool(std::uint64_t)>& followersIdle);

private:
    static constexpr unsigned kArmAfter = 60;     // idles before the first load: the editor and both projects are up
    static constexpr unsigned kReportEvery = 60;  // idles between report rounds once the loads are done
    static constexpr unsigned kGiveUpAfter = 600;  // idles to wait for the followers after a load before going on

    bool                         armed_ = false;
    unsigned                     number_ = 0;
    std::function<std::string()> report_;
    std::atomic<float>           peak_{0.0f};
};

}  // namespace retroplug
```

  and its definitions in the same header (`inline`) or a `plugin/LiveLoadProbe.cpp` added to `FILES_DSP` of both
  plugins. The behaviour, which the implementer writes out in full:
  - a process-wide registry (a function-static struct with a mutex): the instances (pointer, number), the claiming
    instance, the folder list (split from the variable on `:` on POSIX and `;` on Windows), the index of the next
    folder, the revision at the last load, the idle count, and whether the signal was written;
  - the constructor reads the variable once; empty or unset leaves the probe inert (`armed_` false) and registers
    nothing; armed, it takes the next number and joins the registry; the destructor leaves it;
  - `block` (audio thread) computes the block's max `|sample|` over every channel and stores the maximum with a
    compare-exchange loop (no lock, no allocation);
  - `idle`: the first armed instance to call it claims the probe; others return. The claimer counts idles; at
    `kArmAfter` it prints `[live-load-test] instance <n> <report> peak=<p>` for every instance (the before line), then
    loads folder 0 and records the revision; afterwards, once `revision() > recorded && followersIdle(revision())`, it
    loads the next folder (or, after kGiveUpAfter idles of waiting, prints
    `[live-load-test] the followers never caught up` and goes on, so a broken build fails the leg rather than hanging
    it); after the last one and the same condition, it prints the round of lines again and writes
    the signal file (its path from `RETROPLUG_LIVE_LOAD_SIGNAL`, default `/tmp/rp-live-load-signal`); from then on,
    every `kReportEvery` idles, it prints a round and resets each peak to 0 after reading it (`exchange(0)`).
  - every line ends with `\n` and is flushed (`std::fflush(stderr)`), since the harness greps Reaper's log.

- [ ] **Step 3: Wire it in `PluginDSP`.** A member after `idleProbe_`:

```cpp
    // RETROPLUG_LIVE_LOAD_TEST: inert unless `tools/run-reaper-two-instances-pack.sh` arms it (LiveLoadProbe.hpp).
    retroplug::LiveLoadProbe liveLoadProbe_{[this] { return callGlobal("__rp_packReport", nullptr); }};
```

  In `run()`, after the master gain:

```cpp
        if (liveLoadProbe_.armed()) liveLoadProbe_.block(outputs, DISTRHO_PLUGIN_NUM_OUTPUTS, frames);
```

  and extend `shared_.followLiveLoads` (Task 5) to drive the probe after the pass:

```cpp
        shared_.followLiveLoads = [this] {
            auto& followers = rp::host::packs::processFollowers();
            followers.drive(rp::host::packs::processPacks().revision(), follower_);
            if (liveLoadProbe_.armed())
                liveLoadProbe_.idle([this](const std::string& dir) { callGlobal("__rp_loadPackNow", dir.c_str()); },
                                    [] { return rp::host::packs::processPacks().revision(); },
                                    [&followers](std::uint64_t r) { return followers.idle(r); });
        };
```

- [ ] **Step 4: The harness.** Create `tools/reaper-two-instances-pack.lua`, modelled on
  `tools/reaper-two-instances-load.lua`:
  1. Insert track 1 with `RP_TWO_FX` (the packs plugin's VST3 name) and float its editor (`TrackFX_Show(..., 3)`).
  2. Insert track 2 with the same FX, editor NOT shown. On track 2 create a MIDI item
     (`reaper.CreateNewMIDIItemInProj(track, 0, 6)`) with a ch1 C4 note across seconds 0.5 to 5.5
     (`reaper.MIDI_InsertNote`, channel 0, pitch 60, velocity 100, then `MIDI_Sort`).
  3. Write `e-shown` to `RP_TWO_SIGDIR`, then wait for the probe's signal file (`RETROPLUG_LIVE_LOAD_SIGNAL`).
  4. Once it exists: set the edit cursor to 0 and start playback (`reaper.OnPlayButton()`), stop after 6 s
     (`reaper.OnStopButton()`), write `played`, and keep the heartbeat going.
  
  Create `tools/run-reaper-two-instances-pack.sh`, modelled on `tools/run-reaper-two-instances.sh`:
  - header comment: what it proves, PASS/FAIL/SKIP, "NOT part of CI", and its env;
  - `RETROPLUG_VST3_NAME=retroplug-plugin-packs`, `FX_TOKEN="VST3i"`, `RP_TWO_FX="VST3i: RetroPlug"`;
  - `source reaper-env.sh` and `reaper_env_up` (scratch packs and config roots, the device guard);
  - `RETROPLUG_AUTOLOAD_PROJECT="$REPO_DIR/build/nes.rplg.zip"`;
  - `RETROPLUG_LIVE_LOAD_TEST="$REPO_DIR/build/packs/mesen/<version>:$REPO_DIR/build/packs/bliptoaster/<version>"`, the
    versions read from each `build/packs/<id>/` (the one folder there);
  - `RETROPLUG_LIVE_LOAD_SIGNAL="$RP_LOG_DIR/live-load-signal"`;
  - wait for `played` (timeout `RP_TWO_TIMEOUT`, default 120 s) or Reaper's death; then wait two report rounds;
  - verdict from Reaper's log:
    - FAIL unless a before line shows instance 2 with `"placeholders":1`;
    - FAIL unless a later line shows instance 2 with `"loaded":[...]` naming `bliptoaster` and `mesen` and
      `"placeholders":0`;
    - FAIL unless a line after `played` shows instance 2 with `peak=` above 0.001 (instance 1 has no MIDI and is
      expected near 0; print it, do not judge it);
    - SKIP when the signal never appeared (a scan or autoload failure), naming the last log lines;
  - print the matched lines and the log path either way.

  Add to `package.json` scripts, after `reaper:two-instances-load`:

```json
    "reaper:two-instances-pack": "node scripts/cmake-build.js retroplug-plugin-packs-vst3 retroplug-mesen-pack retroplug-bliptoaster-pack retroplug-host && node tools/author-nes-rplg.js && tools/run-reaper-two-instances-pack.sh",
```

- [ ] **Step 5: Run it, red then green.** First red, without the followers: temporarily replace the
  `followers.drive(...)` line in `followLiveLoads` with a catch-up of this instance alone
  (`followers.catchUp(follower_, rp::host::packs::processPacks().revision(), std::chrono::steady_clock::now() +
  std::chrono::seconds(1));`), rebuild `retroplug-plugin-packs-vst3` and run the leg. Expected: the probe gives up
  waiting for the followers, instance 2 keeps `"placeholders":1` and the leg FAILs. Restore the line; then:

```bash
pnpm reaper:two-instances-pack 2>&1 | tee .superpowers/m5d/reaper-two-pack.log
```

  Expected: PASS, with instance 2's lines quoted in the report. The leg needs the device guard's checks to pass; if
  the guard refuses (a device it cannot pin), stop and report BLOCKED with its output rather than working around it.

- [ ] **Step 6: Commit.**

```bash
git add packages/native/plugin/LiveLoadProbe.hpp packages/native/plugin/PluginDSP.cpp packages/retroplug/src/pluginControlPlane.ts tools/run-reaper-two-instances-pack.sh tools/reaper-two-instances-pack.lua package.json
git commit -m "test: reaper:two-instances-pack, a live load in one plugin instance reaching another whose editor is closed"
```

  (Add `plugin/LiveLoadProbe.cpp` and `cmake/plugin.cmake` if the probe's definitions went into a `.cpp`.)

---

### Task 10: Docs and verification

**Files:**
- Modify: `spec/02-native-host.md`, `spec/03-ts-layer.md`, `spec/06-build-test.md`, `spec/14-hosts-harnesses.md`
- Modify: `spec/07-remaining-work.md` (Downloadable packs)
- Modify: `docs/downloadable-packs-loading-design.md` (sections 5 and "Where each proof stands")
- Modify: `docs/downloadable-packs-m5d-plan.md` (this plan's last two sections)

- [ ] **Step 1: spec/02.** In the packs section:
  - **The live load** ("The live load, and refusals in the pack status"): the table's revision and
    `__rp_packTableRevision`; `PackFollowers` and how the plugin uses it (every instance joins, any editor's idle
    drives, `setState` catches up); replace "A plugin's `__rp_loadPackNow` is fire and forget" with the same plus that
    every instance follows.
  - **The installer**: staging under `<root>/.install/`, the id's folder made inside the hold, the sweep in a settle.
- [ ] **Step 2: spec/03.** In "The re-resolve" or beside `loadPackNow`: `catchUpPacks`, and the control plane's
  `__rp_packCatchUp` / `__rp_packCatchUpSettled` / `__rp_packReport` (in the plugin globals list if spec/03 has one).
- [ ] **Step 3: spec/06 and spec/14.** spec/06: the sanitizer script's two new legs and `RETROPLUG_PACKS_BUILD`;
  `retroplug-plugin-packs` beside the other pack hosts. spec/14: `reaper:two-instances-pack` beside
  `reaper:two-instances` and `-load` ("More than one instance").
- [ ] **Step 4: spec/07.** Edit the Downloadable packs entry:
  1. "and what is left of it is M5d (...)" becomes "Part 1 ... is built", with M5d in the done list linking this plan.
  2. **Delete** M4a's "the unpack runs before the `state.lock` hold, so another process's settle could remove an empty
     `<id>` folder ... (M5d's concurrent installs)".
  3. **Delete** M4a's "After a remove, a crashed install's `.install-*` staging folder and its lock file stay until a
     later install of the same id sweeps them; the launch's settle never does."
  4. **Delete** "For M5d: `liveStore` is per module set, ... and a live load re-runs `loadPacks` only in the calling
     instance's module set, where the loading design's part 7 says each context."
  5. **Reword** M4b's "a Settings install or a folder's live load reaches only this module set (each plugin instance has
     its own; M5d)" to what stays: it reaches every instance in the process, not other processes.
  6. **Reword** the CLI milestone's "the Node SDK (`build/cli-sdk`) loads no pack, so the Node addon's sessions see none
     (M5d)" without "(M5d)", and **add** a Node entry (a short `### The Node addon loads no pack` section or an item in
     the packs entry, whichever spec/07's shape wants): its native launch load, a `module.register` hook resolving a
     pack's halves to the shell's shared modules, and the PCM parity case; and the note that `feature/web` calls
     `ensureAppLaunchPacks` at its merge stays where it is.
  7. **Add** "Open from M5d", one sentence per design question from Step 6.
- [ ] **Step 5: The loading design.** Section 5's "Each host" line: the plugin's two instances are built (M5d) and the
  Node addon is not in part 1. "Concurrency and sanitizers": built (M5d). "Where each proof stands": add M5d's proofs
  (`[pack-followers]`, the forked installs, `packless/live-load-audio` under both sanitizers, the Reaper leg).
- [ ] **Step 6: The plan's own sections.** Fill in "After the reviews"; confirm or drop each expected design question
  against the code.
- [ ] **Step 7: The verification.**
  1. Run, saving each log under `.superpowers/m5d/`:
     - `pnpm test`, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm check:docs`;
     - `pnpm test:native`, `pnpm test:native:packs`;
     - `pnpm test:ui`, `pnpm test:ui:packs`;
     - `pnpm test:plugin`;
     - `pnpm test:cli-ts`, `pnpm test:cli-ts:packs`;
     - `build/bin/retroplug-packs-test`;
     - `tools/run-sanitizer.sh thread` and `tools/run-sanitizer.sh address` (if Task 7's runs predate later commits).

     Expected: every one passes, except the known machine-local `app-cores` GBA case in the native tiers.
  2. A parity, kit or render golden that moved is a real change: stop and report it with both hashes.
  3. The parallel tip-verify, `env -u RETROPLUG_RESOURCES_DIR TV_SKIP_SDLCTL=1 .superpowers/verify/tip-verify-par.sh`,
     run directory `.superpowers/verify/runs/m5d`, compared against `runs/m4b2`. Expected: additions only.
- [ ] **Step 8: Commit.**

```bash
git add spec/02-native-host.md spec/03-ts-layer.md spec/06-build-test.md spec/14-hosts-harnesses.md spec/07-remaining-work.md docs/downloadable-packs-loading-design.md docs/downloadable-packs-m5d-plan.md
git commit -m "docs: M5d, every plugin instance follows a live load, concurrent installs and the sanitizer legs; part 1 built"
```

---

### Task 11: The CI gate

This needs the user's approval to push. Once approved:
1. Push `feature/modularize`.
2. Run `gh workflow run build.yml --ref feature/modularize`.
3. Read every job.

What the jobs exercise:
- **Windows (`/W4 /WX`).** `PackFollowers.cpp` (the `std::list`, the recursive mutex, `std::function`), the revision's
  `std::atomic<std::uint64_t>`, `JS_NewInt64`'s cast, `PluginDSP`'s new lambdas and the probe (its `std::atomic<float>`
  compare-exchange; a `float` to `double` promotion in a format string is a warning there). The forked case is
  `#if !defined(_WIN32)`; the deterministic hold case runs there, with `LockFileEx`.
- **macOS.** The flock-based hold case and the forked case run there.
- **Linux and linux-arm64.** Every tier as before; `retroplug-plugin-packs` is EXCLUDE_FROM_ALL and is not built by CI.

---

## After the reviews

What each task's review changed (the code as committed is the record; where it differs from the tasks above, it wins):
- **Task 1** (the table's revision): a missing `<cstdint>` include in `PackLoaderCore.cpp` for the revision hook's cast.
- **Task 2** (the follower registry): the cases could pass vacuously and were tightened; the busy count counts an entry
  appended during a pass; `catchUp` answers true for an entry removed during its own catch-up; the dead-entry erase
  moved into a `PassScope` RAII, so a throw still erases; a stepping guard stops a `finished` that calls back in from
  re-entering its own entry.
- **Task 3** (two real contexts): the case settles on a rejection, checks instance A's side, proves a removed follower
  stays quiet, and its declarations were reordered.
- **Task 4** (`catchUpPacks`): `__rp_packCatchUp(scope)` skips the `ui` and `views` halves unless the scope is
  `"editor"` (another editor's pass has the wrong LVGL instance current); a catch-up that refused a pack beside one that
  committed notifies the status; the run got a `.catch`; and the ui-halves case checks the pack was not refused, so it
  cannot pass vacuously.
- **Task 5** (the plugin follows): each editor mount runs `loadUiPacks()`, since a re-opened editor never loaded the
  halves a catch-up skipped (the review found them never loading); `editorOpen` is atomic; a pass steps another
  instance only while its editor is closed (`drive(revision, self)`, `PackFollower::editorOpen`), and `setState`
  catches up only then. `retroplug-launchpad-test` failed once in a 16-job parallel `test:plugin` run and passed 15 of
  15 alone; M5d touches no launchpad code.
- **Task 6** (concurrent installs): the staging lock is unlinked while held on POSIX, so a crash leaves no lock file;
  the forked case settles until the installers exit; the seam case is structural (the old window is unreachable from a
  post-unpack seam); header order fixed.
- **Task 7** (the sanitizer legs): the live-load audio test reads frames mid-play and checks the NES system on the
  driver, not after it stopped; the runner's build hint names its build folder. TSAN and ASAN were clean, new legs
  included. The file is `test-native/packless/live-load-audio.test.ts` (the design said `packs/`; fixed there).
- **Task 8** (`retroplug-plugin-packs`): built by `_rp_dpf_plugin` in plugin.cmake on the `packs-plugin` product, which
  kept the main plugin's targets; the product-registrations golden gained its row (additions only, re-indented to the
  dump's four spaces, hence the large diff); the old Launchpad check on the static library never ran (an undefined
  variable) and now does; the bundle targets are `EXCLUDE_FROM_ALL` (b2c6fd2f7), so the default build no longer touches
  it. Both plugins share `DistrhoPluginInfo.h`, so Reaper must see only the packs bundle.
- **Task 9** (the Reaper leg): numbering is monotonic and the probe reports `editor=`; the leg judges every instance
  whose editor never opened; a missing folder is a SKIP; `leave()` runs first; the assert is lock-free. Red: instances
  with `editor=0` stayed at `placeholders:1`; green: all caught up, peak 0.122. Reaper's cold scan leaves an instance
  alive that also autoloads and must catch up.

## Design questions this plan found

Confirmed against the code, with what the review found added (each is also in spec/07's "Open from M5d"):
- An instance with its editor open is stepped only by its own editor's idle (`PackFollower::editorOpen`), so with two
  editors open each follows on its own frame, not the loading editor's. Confirmed.
- A catch-up in flight when the last open editor closes waits for the next editor to open or for that instance's
  `setState`: nothing else pumps an editor-less context. Revised: an editor-less instance IS pumped by any other
  editor's pass (that is the point of `drive`), so this holds only when no editor is open anywhere.
- A `setState` that times out its catch-up (`kHostReadyDeadline`) loads the project anyway, so a system on a pack still
  loading opens as a placeholder and comes up at the next pass. Confirmed.
- Each instance loads a pack's TS halves into its own context, so N instances pay a pack's script memory N times (as M2e
  noted for protocol halves). Confirmed.
- `reaper:two-instances-pack` judges sound by its output peak during a realtime play, not a rendered file. Confirmed,
  and it judges the `editor=0` instances (Reaper's cold scan leaves an extra one alive that must catch up too).
- The forked concurrent-install case does not run on Windows; the hold case does. Confirmed.
- A TS loader's refusal recorded in the table (`__rp_packRefused`) moves the revision, so every other instance runs a
  catch-up that loads nothing and only moves its status. Confirmed.
- Found by the reviews: an `editor`-scope catch-up in flight when that editor closes is finished by another editor's
  pass, so a `ui` half that calls `lv_*` at module scope would hit the wrong LVGL instance (harmless unless a pack
  does).
- Found by the reviews: the seam case is structural, not a race (the old `mkdir`-to-lock window is unreachable from a
  post-unpack seam).
- Found by the reviews: `retroplug-launchpad-test` failed once in a 16-job parallel `test:plugin` run and passed 15 of
  15 alone; not diagnosed, no launchpad code changed.
- Found by the reviews: the Reaper cold scan's extra live instance, and the two plugins sharing one VST3 and CLAP id.
