# Downloadable packs M4a: archives, the installer and the CLI's pack commands. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A pack ships as one `.rppack` file. `retroplug-cli pack install <file>` checks it whole, unpacks it into the
user's packs folder and loads it now, or says it takes effect at the next launch when this process already has the pack.
`pack list` shows every pack with its origin and status, `pack remove` removes one at the next launch, and `--pack <dir>`
loads a development folder for one run and its session children. The plugin re-reads its latency after a live load.

**Architecture:**
- **The archive is checked before anything is written.** `PackArchive::open` (new, `host/packs/PackArchive.{hpp,cpp}`)
  reads the file whole and holds every entry to the rules, in this order:
  - the name, the entry type and the case-folded duplicates;
  - the sizes against `InstallLimits`;
  - every entry inflated once, to its stated size and its CRC;
  - `pack.json` at the root, which the manifest parser accepts at this build's API level;
  - every half's file present, the native library for this platform included.
  Only then does `installPack` (new, `host/packs/PackInstall.{hpp,cpp}`) touch the data root.
- **The install contract `PackState.hpp` already writes:**
  1. Unpack into a `.install-<pid>-<n>` folder beside the versions, held by a lock file beside it.
  2. Then, in one exclusive `state.lock` hold:
     - re-check the version is not installed;
     - clear an unnamed folder at the target through the settle's own deletion (refused if a process holds it);
     - rename into place;
     - record through the `held` overload.

  A failure removes what the install made.
- **Now or at the next launch.** If this process's table has the id (loaded, or a library of it was opened and refused),
  the version is recorded `pending` and the answer is `Restart`. Otherwise it is recorded `active` and the answer is
  `Now`, and the native hook loads the folder as an installed pack (`PackOrigin::Installed`, `loadInstalledNow`).
- **The JS surface.**
  - Three hooks join the M3 ones in `PackLoaderCore`: `__rp_packInstall`, `__rp_packRemove` and `__rp_packState`.
  - `loadPackNow` is split, so its TS half, `finishLiveLoad`, runs after either native answer.
  - `src/packs/installPack.ts` holds the install and the remove, and `src/packs/packListing.ts` builds the rows that
    `pack list` prints and M4b's Settings > Packs will draw.
- **The CLI.**
  - `pack` is a sixth shell tool.
  - `cli/main.cpp` strips the leading `--pack <dir>` pairs. It hands them to `ensureLaunchPacks(devDirs)`, and puts them
    at the front of `RETROPLUG_PACK_PATH` before the runtime starts, so session children load the same packs.
- **The build.** `retroplug_pack()` defines `retroplug-<package>-pack-archive`, which zips the version folder into
  `build/packs/<id>-<version>.rppack` with `cmake -P cmake/pack-archive.cmake`. The CLI harness's pack mode installs the
  Mesen and BlipToaster archives instead of putting their folders on the pack path, and its smsggdj golden holds.
- **The plugin.** The editor's idle poll re-reads `__rp_syncLatencyMs` beside the parameter map. `LatencyReport` calls
  `setLatency` only when the frames moved.

**Tech Stack:**
- C++20 (`host/packs/`, `host/js/PackLoaderCore.cpp`, `cli/main.cpp`, `plugin/`), miniz (txiki's, through
  `util/MinizZip.hpp`), CMake script mode.
- TypeScript (`src/packs/`, `cli/sessions/`).
- The test tiers: Catch2, the pure tier, `tools/run-cli-ts-tests.sh`.

---

## Where this sits

Part 1 of [the loading design](downloadable-packs-loading-design.md) is built in milestones. M4a's design is
[docs/downloadable-packs-m4a-design.md](downloadable-packs-m4a-design.md), and this plan builds it.

**Done:**
- M1;
- M2a to M2f;
- M3 ([its plan](downloadable-packs-m3-plan.md));
- M5a, M5b, M5c;
- the CLI on a pack.

**Left after this plan:**
- M4b: Settings > Packs, drawing `packListing()` and calling `installPack` and `removePack`, and the saved Development
  packs list read by the launch (`ensureLaunchPacks`'s `devDirs`).
- M5d: the plugin's two instances, Node, concurrency, the sanitizer legs.

**The user's decisions (2026-11-28), from the design:**
1. Two milestones: M4a is this plan, and M4b is Settings > Packs.
2. An install over a pack this process has loaded is recorded as pending, and the answer names the loaded version.
3. The same version installed again is refused, because a running process may hold its folder.
4. A pack that installs and is then refused at its load stays installed, with no rollback.

**What exists (read before starting).** Paths are relative to `packages/native/` for C++ and `packages/retroplug/` for TS
unless they start with `tools/`, `cmake/`, `spec/` or `docs/`.

*The folder model, `src/host/packs/`:*
- `PackDirs.hpp`:
  - `PackRoots{data, cache}`. `defaultPackRoots()` reads `RETROPLUG_PACKS_DIR` and `RETROPLUG_PACKS_CACHE_DIR` on every
    call.
  - `currentPlatform()` (empty on a platform with no pack folder), `libraryFileName(stem)` and `splitPackPath`.
  - `displayPath(p)`, which never throws, and `normalisedDir`.
- `PackState.hpp`:
  - `InstalledPack{id, active, pending, remove}` and `PackState{packs; find(id)}`.
  - `lockPackState(dataRoot, mode, why)` and `readPackState` (plain and `held`); `writePackState`.
  - `updatePackState` (plain and `held`; `change` returns false to write nothing) and `settlePackState` (plain and
    `held`).
  - Never call a self-locking overload while holding `state.lock`: flock conflicts within one process.
- `PackState.cpp`:
  - `deleteUnheld(dir)` (line 180, anonymous namespace) deletes a version folder under its `pack.lock` held
    exclusively, or leaves it when a process holds it.
  - `RP_GETPID` (lines 24 and 27) is the per-platform getpid.
- `FileLock.hpp`:
  - `FileLock::acquire(file, mode, wait, why, failure)` creates the file; `kVersionLockFile` is `"pack.lock"`.
  - `holdVersion(dir)` takes the shared hold a loaded pack keeps.
- `PackManifest.hpp`:
  - `parsePackManifest(json, why, hostLevel)`: at another level it answers with only `id` and `apiLevel` filled.
  - `readPackManifest(dir, ...)`, `PackManifest::nativeHalf()`, `halves` (kind to file), `script->runtime`,
    `isPackId` and `isPackVersion`.
- `PackTable.hpp`/`.cpp`:
  - `load(PackCandidate)`: `PackCandidate{dir, origin, overridesInstalled, lock, id}`.
  - `find(id)`, `loadedFrom(0)`, `refusals()` and `recordRefusal`.
  - `openedFrom_` (line 343 and 374) is the folder each id's library was first opened from, loaded or refused.
  - The API-level refusal at line 302: `pack <id> is built for API level N, and this RetroPlug is level M: update
    RetroPlug` (or `update the pack`, `levelAdvice`). The library refusal at line 366: `pack <id> has no library for
    <platform> (native/...)`.
- `ProcessPacks.hpp`/`.cpp`: `processPacks()` is seeded with `defaultPackRoots().data`. `ensureLaunchPacks()` calls
  `loadLaunchPacks(processPacks(), defaultPackRoots(), {})` once.
- `PackDiscovery.hpp`: `loadLaunchPacks(table, roots, extraDevDirs)`.
  - Its development folders are `extraDevDirs` followed by `RETROPLUG_PACK_PATH`'s.
  - The same folder given twice is one candidate and no refusal.
  - A development pack overrides an installed one with the same id.

*The JS hooks, `src/host/js/PackLoaderCore.cpp`:*
- `g_table` is the table the hooks read: the process's in a host, a test's own in a test.
- `jsString` and `jsonList` are the JSON builders.
- `packList` (line 126) leaves out a pack with no non-native half, so a native-only pack is not in `__rp_packList`.
- `packLoadNow` (line 202) shows how a hook catches C++ exceptions and answers JSON.
- `installGlobals(ctx, contracts, count, refusals)` (line 246) installs `__rp_packRefused`, `__rp_packRefusals` and
  `__rp_packLoadNow` when `refusals` is set (txiki hosts); `installPackGlobals` (public, `PackLoaderCore.hpp`) calls it.

*Zip, `src/util/MinizZip.hpp`:*
- `MinizWriter` (in memory, `add(name, text)` and `finish()`); it refuses a name starting with `/`, with a drive letter
  or with a backslash.
- `MinizReader(span)`, `has`, `read` (empty for a missing entry and a zero-byte one alike) and `names`.
- `retroplug-backend` adds txiki's miniz include directory and links `miniz` (`CMakeLists.txt` lines 145 and 169).
  `retroplug-packs` (line 91) does neither.

*The CLI:*
- `cli/main.cpp`:
  - Line 183: `runFile = argc >= 2 && endsWithJs(argv[1])`, and `argStart`.
  - Line 186: `PackHostRuntime host; host.init()`.
  - Line 198: `ensureLaunchPacks()`.
  - Lines 261-262: `ns.args` from `argv[argStart..]`.
- `cli/cli.ts`: the dispatcher routes a tool through `runSession` (a thrown error prints `ERROR: <message>` and exits 1).
- `cli/tools.ts`: `SHELL_TOOLS` (five) and `composeTools`.
- `cli/contributions/toolRegistries.ts`: `SHELL_TOOL_NAMES`; the registry refuses a pack tool with a shell tool's name.
- `test/cli/cli.test.ts` holds every tool to `test/cli/recorded-help.json` and the index to
  `test/cli/recorded-index.json`.
- `test/contributions/cli-live.test.ts` holds `SHELL_TOOL_NAMES` to `SHELL_TOOLS`.
- `cli/childSession.ts`: a child is spawned with `tjs.env`, so it inherits the environment.

*The live load, `src/packs/`:*
- `loadPackNow.ts`: `loadPackNow(dir, builders?)` calls `__rp_packLoadNow`, then on `{loaded}` forgets the refusal,
  runs `loadPacks` with `builders ?? loadedBuilders() ?? APP_BUILDERS`, and answers.
- `refusals.ts`: `NativeRefusal`, `nativeRefusals()` and `packStatusChanged()`.
- `loadPacks.ts`: `packStatus()` answers `{loaded, refused, native, engine}`.

*The plugin:*
- `plugin/PluginDSP.cpp`:
  - `updateLatency()` (line 577) always calls `setLatency`.
  - `shared_.pollParameterMap = [this] { updateParameterMap(); }` (line 521).
- `plugin/PluginShared.hpp`: `std::function<void()> pollParameterMap;` (line 28).
- `plugin/PluginUI.cpp` line 432: every 15th idle, `sharedDsp_->pollParameterMap()`.
- `cmake/tests.cmake` line 21 is `retroplug-plugin-test` (pure C++, `INCLUDES plugin`).

*The build:*
- `cmake/packs.cmake`:
  - `retroplug_pack(package [MANIFEST] [TS_HALVES])` at line 330, which calls `retroplug_pack_module`.
  - Its no-library branch defines `retroplug-${package}-pack` and returns.
  - `RP_PACKS_DIR` is `build/packs`.
- `test/packs/ts-fixture/CMakeLists.txt` stages `build/packs/tsfix/1.0.0` and the others; no archive.
- `package.json`: `test:cli-ts:packs` builds `retroplug-cli-packs retroplug-mesen-pack retroplug-bliptoaster-pack
  retroplug-ts-fixture-packs`.

*The tests:*
- `test/packs/PackTestSupport.hpp`: `TempDir` (`roots()` is `{path/data, path/cache}`), `fixture(id)` (the staged
  `build/packs/<id>/1.0.0`), `install(root, id, version)` and `ScopedEnv`.
- `test/packs/BareRuntime.hpp`: a bare QuickJS runtime with `eval(code, flags)`, which reads `globalThis.__pt`.
- `retroplug-packs-test` (`cmake/tests.cmake` line 236) links `retroplug-backend` and defines `RP_PACKS_BUILD_DIR`.
  Run it with `build/bin/retroplug-packs-test "[tag]"`.
- `tools/run-cli-ts-tests.sh`:
  - Line 110 exports a scratch `RETROPLUG_PACKS_DIR`.
  - `--packs` mode puts the Mesen and BlipToaster build folders on every command's pack path (`BASE_PACKS`,
    `packpath`).
  - Section 8 tests packs, and section 9 the consoles.
  - The helpers are `check`, `contains`, `contains_line` and `absent`.

## Decisions this plan makes

**The archive's rules (`PackArchive::open`):**
- **Every check runs before the data root is touched, including the inflation.** Each file entry is inflated once to
  verify its size and CRC (miniz fails an entry whose stream yields more or fewer bytes than the directory states, or a
  wrong CRC), then dropped. The unpack inflates it again. A pack is a few tens of MB, so a second inflate is cheap, and
  a hostile archive never leaves a byte behind.
- **The names.** A name must not be empty and must not hold:
  - a NUL (the central directory's length against the name's own);
  - a control character;
  - `\`;
  - `:`, which covers a drive letter and an NTFS stream;
  - a leading `/`;
  - an empty, `.` or `..` component;
  - a component Windows reads as another name: a device name (`con`, `prn`, `aux`, `nul`, `com1`-`com9`, `lpt1`-`lpt9`,
    whatever its extension), or one ending in `.` or a space.

  A directory entry ends in `/`, and miniz's directory flag must agree with that.
- **Duplicates.** Two entries whose ASCII-lowercased paths match are refused, and so is a path that is a file in one
  entry and a folder in another. ASCII folding only: a non-ASCII name folded by another rule is not caught (a design
  question).
- **Entry types.** An entry whose Unix mode (the high 16 bits of its external attributes) is a symlink is refused as a
  symlink; any other type that is neither a regular file nor a folder is refused too. Encrypted entries, and methods
  miniz cannot read, are refused.
- **`InstallLimits`.** By default: an archive of at most 256 MiB, unpacking to at most 1 GiB, and at most 20000 entries.
  A test passes smaller limits.
- **File modes are not restored.** Files are written with the process's default mode: `dlopen` needs a readable file,
  not an executable one.
- **The halves.** Every half `pack.json` names must be a file in the archive, and so must a script half's runtime. The
  native library must be there for this platform, with the table's own wording. So an archive the table would refuse
  for a missing file is refused before it is installed.
- **The API-level text is shared.** `apiLevelRefusal(id, packLevel, hostLevel)` moves into `PackManifest`. The table's
  manifest check and the archive check both call it, so the two refusals read the same.

**The install (`installPack`):**
- **Restart when a library was opened.** `PackTable::libraryOpened(id)` answers from `openedFrom_`. A pack refused after
  its library opened cannot open a second library of its id in this process, so an install over it is `Restart`, with no
  `loadedVersion`.
- **The staging folder.** It is `<data>/<id>/.install-<pid>-<n>/`, held by `<data>/<id>/.install-<pid>-<n>.lock`. That
  is a file, which the settle's version walk skips (it reads folders only). Every install, inside its `state.lock` hold,
  sweeps the staging folders of that id whose lock it can take, which are a crashed installer's.
- **The obstacle at the target.** `deleteUnheldVersion(dir, held)` is the settle's `deleteUnheld`, exposed for a caller
  holding `state.lock` exclusively; it answers whether the folder is gone. The installer calls it for a target that
  `state.json` does not name. It does not run a whole settle, which would also promote pending versions and drop
  removals in the middle of a run.
- **`Now` replaces `active` and clears `pending`.** The user chose this version, and this process never loaded the id.
  `Restart` sets `pending` and clears `remove`.

**The JS surface:**
- **The native hook loads natively.** `__rp_packInstall` answers `takesEffect: "now"` with the native load's answer
  (`load: {loaded} | {refused}`) beside it, so the folder loads as an installed pack, not as a development one.
  `__rp_packLoadNow` would load it as a development pack. The TS half is `finishLiveLoad(answer)`, split out of
  `loadPackNow`.
- **`__rp_packState()` answers `{installed, loaded, refused?}`.** `installed` is `state.json`'s entries, `loaded` is
  every pack the table holds (id, name, version, dir, origin, overridesInstalled), and `refused` is a state that will
  not read. This differs from the design, which read the loaded packs from `__rp_packList`. That list leaves out a pack
  with no TS half and carries no origin, and its consumers (the loader) must not change.
- **`packListing()` lives in its own file** (`src/packs/packListing.ts`), with the rows built by a pure `listingOf`, so
  that M4b's Settings page and its tests read one function.

**The CLI:**
- **A load refusal after an install exits 1.** It prints `<id> <version> installed`, then fails with
  `<id> <version> is installed, and did not load: <reason>`. A script learns the pack does not work now, and the pack
  stays installed (the user's decision 4).
- **`pack` is a shell tool.** It runs inside `runSession`, so it boots a session like every tool. The live load then
  reaches that session's store (`followPacks`), which costs nothing extra.
- **`--pack` is taken only before the command.** Leading pairs only, so a tool's own `--pack` flag (none today) is never
  eaten. Each folder is made absolute, so a child running elsewhere names the same folder. `RETROPLUG_PACK_PATH` is
  rewritten before `host.init()`, so the runtime's `tjs.env`, and every child spawned from it, see it. A bare `--pack`
  exits 2.

**The build:**
- **The archive targets.** Only `retroplug_pack()` gets one: `retroplug-<package>-pack-archive`, depending on the pack
  target and never in `all`.
  - The TS fixture's archives are made by the CLI harness with the same script (`cmake -P cmake/pack-archive.cmake`),
    at the versions it needs (1.0.0, and 1.0.1 by retagging a copy). No fixture target grows one.
  - `pack-archive.cmake` zips the folder's top-level entries except `pack.lock`, into a temporary file renamed over the
    archive.
- **The pack mode installs.** `run-cli-ts-tests.sh --packs` installs `mesen-<v>.rppack`, then `bliptoaster-<v>.rppack`,
  into its scratch `RETROPLUG_PACKS_DIR` with `pack install`, and `BASE_PACKS` becomes empty. Mesen goes first, because
  BlipToaster's TS half requires the `nes` platform and a live load in one process sees only what is loaded. The
  smsggdj golden check then runs on installed packs. The "no pack" check points `RETROPLUG_PACKS_DIR` at an empty folder.

**The plugin:**
- **No plugin-tier PluginDSP case.** No test harness drives `PluginDSP` or `uiIdle` (the plugin tests are pure C++ over
  bare QuickJS and DPF's format-neutral core). So the decision is a header, `plugin/LatencyReport.hpp`
  (`latencyFrames`, `LatencyReport::next`), unit-tested in `retroplug-plugin-test`. The wiring is two lines, and the
  review checks it.
- **`updateLatency` compares everywhere.** The first call always reports. A later one reports only a change, for a load,
  an activation and the poll alike. DPF keeps the last value, so skipping an equal one changes nothing a host reads.

**What does not change:**
- **No API level bump.** Nothing a pack links or imports changes: the hooks, the installer and the CLI are the host's.
- **`kPackStateVersion` stays 1.** `state.json`'s shape is unchanged.

## File structure

| File | Change |
|---|---|
| `packages/native/src/util/MinizZip.hpp` | `MinizReader::count`, `stat`, `name`, `extract` |
| `packages/native/src/host/packs/PackArchive.hpp`, `.cpp` (new) | `InstallLimits`, `PackArchiveEntry`, `PackArchive::open`, `unpackTo` |
| `packages/native/src/host/packs/PackInstall.hpp`, `.cpp` (new) | `InstallResult`, `installPack`, `removePack`, `loadInstalledNow` |
| `packages/native/src/host/packs/PackState.hpp`, `.cpp` | `deleteUnheldVersion` |
| `packages/native/src/host/packs/PackManifest.hpp`, `.cpp` | `apiLevelRefusal` |
| `packages/native/src/host/packs/PackTable.hpp`, `.cpp` | `libraryOpened`; the manifest check calls `apiLevelRefusal` |
| `packages/native/src/host/packs/ProcessPacks.hpp`, `.cpp` | `ensureLaunchPacks(devDirs)` |
| `packages/native/src/host/js/PackLoaderCore.cpp`, `.hpp` | `__rp_packInstall`, `__rp_packRemove`, `__rp_packState` |
| `packages/native/CMakeLists.txt` | the two new sources; miniz on `retroplug-packs` |
| `packages/native/cli/main.cpp` | `--pack` |
| `packages/native/plugin/LatencyReport.hpp` (new), `PluginDSP.cpp`, `PluginShared.hpp`, `PluginUI.cpp` | the latency re-read |
| `cmake/pack-archive.cmake` (new), `cmake/packs.cmake` | the `.rppack` step |
| `packages/native/cmake/tests.cmake` | the new test files, the archive dependencies |
| `packages/native/test/packs/PackArchives.hpp` (new) | archives a test builds |
| `packages/native/test/packs/PackArchive.test.cpp`, `PackInstall.test.cpp` (new) | `[packs-install]` |
| `packages/native/test/packs/PackState.test.cpp`, `PackLoader.test.cpp` | `deleteUnheldVersion`, `libraryOpened` |
| `packages/native/test/plugin/LatencyReport.test.cpp` (new) | `[latency]` |
| `packages/retroplug/src/packs/loadPackNow.ts` | `finishLiveLoad` split out |
| `packages/retroplug/src/packs/installPack.ts`, `packListing.ts` (new) | install, remove, the rows |
| `packages/retroplug/cli/sessions/pack.ts` (new), `cli/tools.ts`, `cli/contributions/toolRegistries.ts` | the `pack` tool |
| `packages/retroplug/test/packs/install-pack.test.ts`, `pack-listing.test.ts`, `test/cli/pack-tool.test.ts` (new) | pure cases |
| `packages/retroplug/test/cli/recorded-help.json`, `recorded-index.json` | the `pack` entry and row |
| `tools/run-cli-ts-tests.sh`, `package.json` | section 10, the pack mode's installs |
| `spec/02`, `spec/06`, `spec/07`, `spec/09`, `spec/12`, the loading design, this plan | docs |

---

### Task 1: The native seams: a zip entry's record, the settle's deletion, the API-level text, an opened library

**Files:**
- Modify: `packages/native/src/util/MinizZip.hpp` (`MinizReader`)
- Modify: `packages/native/src/host/packs/PackState.hpp`, `PackState.cpp`
- Modify: `packages/native/src/host/packs/PackManifest.hpp`, `PackManifest.cpp`
- Modify: `packages/native/src/host/packs/PackTable.hpp`, `PackTable.cpp`
- Modify: `packages/native/CMakeLists.txt` (`retroplug-packs`)
- Test: `packages/native/test/packs/PackState.test.cpp`, `packages/native/test/packs/PackLoader.test.cpp`

- [ ] **Step 1: Write the failing tests.**

  Append to `test/packs/PackState.test.cpp`:

```cpp
TEST_CASE("an unnamed version folder is deleted for an installer unless a process holds it", "[packs-folders]") {
    TempDir tmp;
    const fs::path root = tmp.roots().data;
    std::string why;
    auto held = lockPackState(root, FileLock::Mode::Exclusive, &why);
    INFO(why);
    REQUIRE(held);

    // An emptied folder holding only its lock file, as a settle cut short by a racing hold leaves one.
    const fs::path emptied = root / "instfix" / "1.0.0";
    fs::create_directories(emptied);
    writeText(emptied / "pack.lock", "");
    CHECK(deleteUnheldVersion(emptied, *held));
    CHECK_FALSE(fs::exists(emptied));

    // A folder a process holds stays.
    const fs::path busy = root / "instfix" / "1.0.1";
    writeText(busy / "pack.json", "{}");
    auto hold = holdVersion(busy, &why);
    REQUIRE(hold);
    CHECK_FALSE(deleteUnheldVersion(busy, *held));
    CHECK(fs::exists(busy / "pack.json"));
    hold.reset();
    CHECK(deleteUnheldVersion(busy, *held));
    CHECK_FALSE(fs::exists(busy));

    // A shared hold of state.lock is not the installer's: nothing is deleted.
    held.reset();
    writeText(emptied / "pack.lock", "");
    auto shared = lockPackState(root, FileLock::Mode::Shared, &why);
    REQUIRE(shared);
    CHECK_FALSE(deleteUnheldVersion(emptied, *shared));
    CHECK(fs::exists(emptied));
}
```

  Append to `test/packs/PackLoader.test.cpp`:

```cpp
TEST_CASE("the table answers whether a library of an id was opened, loaded or refused", "[packs-loader]") {
    PackTable table(rp::graph::productPackages());
    CHECK_FALSE(table.libraryOpened("packfixture-undeclared"));
    // Refused after its library opened: a second library of the id cannot open in this process.
    CHECK_FALSE(table.load(fixture("packfixture-undeclared")));
    CHECK(table.libraryOpened("packfixture-undeclared"));
    CHECK(table.find("packfixture-undeclared") == nullptr);
    REQUIRE(table.load(fixture("packfixture")));
    CHECK(table.libraryOpened("packfixture"));
    // Refused before any library opened (the manifest's level): nothing was opened.
    CHECK_FALSE(table.load(fixture("packfixture-api-newer")));
    CHECK_FALSE(table.libraryOpened("packfixture-api-newer"));
}

TEST_CASE("the API-level refusal names both levels and which side to update", "[packs-loader]") {
    CHECK(apiLevelRefusal("x", 9, 3) == "pack x is built for API level 9, and this RetroPlug is level 3: update RetroPlug");
    CHECK(apiLevelRefusal("x", 2, 3) == "pack x is built for API level 2, and this RetroPlug is level 3: update the pack");
}
```

- [ ] **Step 2: Run them to see them fail.**
  Run: `cmake --build build --target retroplug-packs-test -j$(nproc)`.
  Expected: a compile error, because `deleteUnheldVersion`, `libraryOpened` and `apiLevelRefusal` are not declared.

- [ ] **Step 3: `deleteUnheldVersion`.**
  1. In `PackState.hpp`, after `settlePackState`'s `held` overload, add:

```cpp
// A version folder state.json no longer names, deleted as a settle deletes one (emptied under its pack.lock, held
// exclusively for the deletion, then removed), unless a process holds it. For the installer (host/packs/PackInstall),
// which clears such a folder out of a new version's way within its exclusive hold of state.lock (`held`), rather than
// running a whole settle in the middle of a run. True when the folder is gone afterwards; false, deleting nothing, when
// `held` is not exclusive.
bool deleteUnheldVersion(const std::filesystem::path& versionDir, const FileLock& held);
```

  2. In `PackState.cpp`, after `settlePackState(..., held, ...)`, inside the namespace, add:

```cpp
bool deleteUnheldVersion(const fs::path& versionDir, const FileLock& held) {
    if (held.mode() != FileLock::Mode::Exclusive) return false;
    deleteUnheld(versionDir);
    std::error_code ec;
    return !fs::exists(versionDir, ec) && !ec;
}
```

- [ ] **Step 4: `apiLevelRefusal`.**
  1. In `PackManifest.hpp`, after `readPackManifest`, add:

```cpp
// Why a pack built for `packLevel` is refused by a host at `hostLevel`, saying which side is out of date: the one text
// the table's manifest check and the installer's archive check both answer.
std::string apiLevelRefusal(std::string_view id, std::uint32_t packLevel, std::uint32_t hostLevel);
```

  2. In `PackManifest.cpp`:

```cpp
std::string apiLevelRefusal(std::string_view id, std::uint32_t packLevel, std::uint32_t hostLevel) {
    return "pack " + std::string(id) + " is built for API level " + std::to_string(packLevel) +
           ", and this RetroPlug is level " + std::to_string(hostLevel) + ": " +
           (packLevel > hostLevel ? "update RetroPlug" : "update the pack");
}
```

  3. In `PackTable.cpp`, replace the manifest check at line 302 with:

```cpp
    if (manifest->apiLevel != RP_API_LEVEL)
        return refuseHere(id, apiLevelRefusal(id, manifest->apiLevel, RP_API_LEVEL), true);
```

  `levelAdvice` stays for the library's reported level (line 382). Its text is unchanged, so every existing refusal
  assertion holds.

- [ ] **Step 5: `libraryOpened`.**
  1. In `PackTable.hpp`, after `refusals()`, add:

```cpp
    // Whether a library of `id` was opened in this table, loaded or refused after it opened: such an id cannot open a
    // second library in this process (openedFrom_), so a new version of it waits for the next launch.
    bool                           libraryOpened(std::string_view id) const;
```

  2. In `PackTable.cpp`, after `refusals()`, add:

```cpp
bool PackTable::libraryOpened(std::string_view id) const {
    std::lock_guard<std::mutex> hold(mutex_);
    return openedFrom_.count(std::string(id)) > 0;
}
```

- [ ] **Step 6: Extend `MinizReader` for the archive check.**
  1. Add `#include <optional>` to `util/MinizZip.hpp`.
  2. Add these members to `MinizReader` after `names()`:

```cpp
    // The entries in the central directory.
    std::size_t count() const {
        return valid_ ? mz_zip_reader_get_num_files(const_cast<mz_zip_archive*>(&zip_)) : 0;
    }

    // Entry `index`'s central-directory record, or false. Its name is read with name(): the record's m_filename is a
    // fixed buffer that truncates a long one.
    bool stat(std::size_t index, mz_zip_archive_file_stat& out) const {
        if (index >= count()) return false;
        return mz_zip_reader_file_stat(const_cast<mz_zip_archive*>(&zip_), static_cast<mz_uint>(index), &out) != 0;
    }

    // Entry `index`'s name, as long as the central directory says it is: a NUL inside it is kept, for a caller that
    // refuses one.
    std::optional<std::string> name(std::size_t index) const {
        if (index >= count()) return std::nullopt;
        auto* z = const_cast<mz_zip_archive*>(&zip_);
        const mz_uint sz = mz_zip_reader_get_filename(z, static_cast<mz_uint>(index), nullptr, 0);  // incl. the NUL
        if (sz == 0) return std::nullopt;
        std::string out(sz, '\0');
        mz_zip_reader_get_filename(z, static_cast<mz_uint>(index), out.data(), sz);
        out.resize(sz - 1);
        return out;
    }

    // Entry `index` inflated into `out`, sized first to the size the central directory states: miniz fails a stream that
    // yields more or fewer bytes than that, or whose CRC-32 differs, so an entry is held to its stated size. A zero-byte
    // entry succeeds with `out` empty.
    bool extract(std::size_t index, std::vector<std::uint8_t>& out) const {
        mz_zip_archive_file_stat st{};
        if (!stat(index, st)) return false;
        out.assign(static_cast<std::size_t>(st.m_uncomp_size), 0);
        if (out.empty()) return true;
        return mz_zip_reader_extract_to_mem(const_cast<mz_zip_archive*>(&zip_), static_cast<mz_uint>(index),
                                            out.data(), out.size(), 0) != 0;
    }
```

- [ ] **Step 7: miniz on `retroplug-packs`.** In `packages/native/CMakeLists.txt`, the installer's files (Tasks 2 and 3)
  include `util/MinizZip.hpp`, and the tests build archives with `MinizWriter`, so `retroplug-packs` carries miniz
  publicly:

```cmake
target_include_directories(retroplug-packs PUBLIC ${CMAKE_CURRENT_SOURCE_DIR}/src
    # util/MinizZip.hpp -> miniz.h (txiki's, the linked `miniz`): the installer reads .rppack archives
    ${DPFJS_PATH}/deps/lv_binding_js/deps/txiki/deps/miniz)
target_link_libraries(retroplug-packs PUBLIC retroplug-graph retroplug-mqjs-host qjs miniz PRIVATE ${CMAKE_DL_LIBS})
```

  If `DPFJS_PATH` is defined only after line 91, move the two `retroplug-packs` lines below the line that sets it, or
  use the variable `retroplug-backend` uses at line 146; read the file to see which.

- [ ] **Step 8: Run the tests and see them pass.**
  Run: `cmake --build build --target retroplug-packs-test -j$(nproc) && build/bin/retroplug-packs-test
  "[packs-folders],[packs-loader]"`.
  Expected: PASS, every existing case included.

- [ ] **Step 9: Commit.**

```bash
git add packages/native/src/util/MinizZip.hpp packages/native/src/host/packs/PackState.hpp packages/native/src/host/packs/PackState.cpp packages/native/src/host/packs/PackManifest.hpp packages/native/src/host/packs/PackManifest.cpp packages/native/src/host/packs/PackTable.hpp packages/native/src/host/packs/PackTable.cpp packages/native/CMakeLists.txt packages/native/test/packs/PackState.test.cpp packages/native/test/packs/PackLoader.test.cpp
git commit -m "packs: a zip entry's record, the settle's deletion for an installer, one API-level text, an opened library"
```

---

### Task 2: `PackArchive`: a `.rppack` read whole and held to every rule before anything is written

**Files:**
- Create: `packages/native/src/host/packs/PackArchive.hpp`, `packages/native/src/host/packs/PackArchive.cpp`
- Create: `packages/native/test/packs/PackArchives.hpp`, `packages/native/test/packs/PackArchive.test.cpp`
- Modify: `packages/native/CMakeLists.txt` (the source), `packages/native/cmake/tests.cmake` (the test file)

- [ ] **Step 1: The test helpers.** Create `test/packs/PackArchives.hpp`:

```cpp
#pragma once

// The archives retroplug-packs-test builds (docs/downloadable-packs-m4a-design.md section 6): a .rppack's entries zipped
// in memory, a manifest for a pack with one TS half, and the central-directory edits a hostile archive needs (a name
// MinizWriter refuses to write, an entry's external attributes, its stated size), which no writer makes on purpose.

#include <catch2/catch_test_macros.hpp>

#include <cstdint>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <string>
#include <vector>

#include "graph/rp_pack.h"
#include "util/MinizZip.hpp"

namespace rp::host::packs::test {

struct ArchiveEntry {
    std::string name;
    std::string data;
};

// pack.json for `id` at `version`: one app half, js/app.js, unless `halves` says otherwise.
inline std::string manifestJson(const std::string& id, const std::string& version,
                                std::uint32_t apiLevel = RP_API_LEVEL,
                                const std::string& halves = R"({"app":"js/app.js"})") {
    return R"({"id":")" + id + R"(","name":")" + id + R"(","version":")" + version + R"(","apiLevel":)" +
           std::to_string(apiLevel) +
           R"(,"license":"MIT","source":"packages/native/test/packs","requires":{"packs":[],"platforms":[]},)"
           R"("provides":{"platforms":[],"nodeTypes":[],"roles":[]},"halves":)" + halves + "}";
}

// A good pack's entries: pack.json, js/ and its app half.
inline std::vector<ArchiveEntry> packEntries(const std::string& id, const std::string& version) {
    return {{"pack.json", manifestJson(id, version)}, {"js/", ""}, {"js/app.js", "export default {};\n"}};
}

inline std::vector<std::uint8_t> zipOf(const std::vector<ArchiveEntry>& entries) {
    MinizWriter w;
    for (const auto& e : entries) REQUIRE(w.add(e.name, std::string_view(e.data)));
    std::vector<std::uint8_t> bytes = w.finish();
    REQUIRE_FALSE(bytes.empty());
    return bytes;
}

// The offset of `name`'s central-directory record in `zip`.
inline std::size_t centralRecord(const std::vector<std::uint8_t>& zip, const std::string& name) {
    for (std::size_t i = 0; i + 46 <= zip.size(); ++i) {
        if (zip[i] != 0x50 || zip[i + 1] != 0x4b || zip[i + 2] != 0x01 || zip[i + 3] != 0x02) continue;
        const std::size_t len = static_cast<std::size_t>(zip[i + 28] | (zip[i + 29] << 8));
        if (len == name.size() && i + 46 + len <= zip.size() && std::memcmp(&zip[i + 46], name.data(), len) == 0)
            return i;
    }
    FAIL("no central-directory record for " << name);
    return 0;
}

inline void put32(std::vector<std::uint8_t>& zip, std::size_t at, std::uint32_t v) {
    for (int k = 0; k < 4; ++k) zip[at + static_cast<std::size_t>(k)] = static_cast<std::uint8_t>((v >> (8 * k)) & 0xff);
}

// `from` renamed `to` in the central directory, which the reader reads names from: the same length, so nothing moves.
inline void renameEntry(std::vector<std::uint8_t>& zip, const std::string& from, const std::string& to) {
    REQUIRE(from.size() == to.size());
    const std::size_t at = centralRecord(zip, from);
    std::memcpy(&zip[at + 46], to.data(), to.size());
}

// `name` made a symlink: made by a Unix host, its mode S_IFLNK.
inline void markSymlink(std::vector<std::uint8_t>& zip, const std::string& name) {
    const std::size_t at = centralRecord(zip, name);
    zip[at + 5] = 3;  // version made by, high byte: the host, 3 for Unix
    put32(zip, at + 38, 0120777u << 16);
}

// `name`'s uncompressed size as the central directory states it.
inline void stateSize(std::vector<std::uint8_t>& zip, const std::string& name, std::uint32_t size) {
    put32(zip, centralRecord(zip, name) + 24, size);
}

inline std::filesystem::path writeArchive(const std::filesystem::path& file, const std::vector<std::uint8_t>& bytes) {
    std::filesystem::create_directories(file.parent_path());
    std::ofstream(file, std::ios::binary).write(reinterpret_cast<const char*>(bytes.data()),
                                                static_cast<std::streamsize>(bytes.size()));
    return file;
}

}  // namespace rp::host::packs::test
```

- [ ] **Step 2: Write the failing tests.** Create `test/packs/PackArchive.test.cpp`:

```cpp
// A .rppack read whole and held to every rule before anything is written (docs/downloadable-packs-m4a-design.md section
// 2): a good archive opens with its manifest and entries, and each hostile or broken one is refused with its reason.
//
// Run via `build/bin/retroplug-packs-test "[packs-install]"`.

#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_string.hpp>

#include <filesystem>
#include <fstream>
#include <iterator>
#include <string>
#include <vector>

#include "PackArchives.hpp"
#include "PackTestSupport.hpp"
#include "graph/rp_pack.h"
#include "host/packs/PackArchive.hpp"
#include "host/packs/PackDirs.hpp"

namespace fs = std::filesystem;
using Catch::Matchers::ContainsSubstring;
using namespace rp::host::packs;
using namespace rp::host::packs::test;

namespace {

// Why `bytes` is refused, or "<opened>".
std::string refusalOf(const std::vector<std::uint8_t>& bytes, const InstallLimits& limits = {}) {
    TempDir tmp;
    std::string why;
    const auto pack = PackArchive::open(writeArchive(tmp.path() / "x.rppack", bytes), limits, &why);
    return pack ? std::string("<opened>") : why;
}

}  // namespace

TEST_CASE("a well-formed archive opens with its manifest and its entries", "[packs-install]") {
    TempDir tmp;
    std::string why;
    const auto pack =
        PackArchive::open(writeArchive(tmp.path() / "a.rppack", zipOf(packEntries("instfix", "1.0.0"))), {}, &why);
    INFO(why);
    REQUIRE(pack);
    CHECK(pack->manifest().id == "instfix");
    CHECK(pack->manifest().version == "1.0.0");
    REQUIRE(pack->entries().size() == 3);
    CHECK(pack->entries()[1].path == "js");
    CHECK(pack->entries()[1].directory);
    CHECK(pack->entries()[2].path == "js/app.js");

    // Unpacked, its files are the archive's bytes.
    const fs::path to = tmp.path() / "out";
    REQUIRE(pack->unpackTo(to, &why));
    CHECK(fs::is_directory(to / "js"));
    std::ifstream app(to / "js" / "app.js", std::ios::binary);
    CHECK(std::string(std::istreambuf_iterator<char>(app), {}) == "export default {};\n");
}

TEST_CASE("an archive with a name that leaves its folder or aliases another is refused", "[packs-install]") {
    // Written under a name MinizWriter accepts, then renamed in the central directory to the hostile one.
    struct Case {
        std::string written;
        std::string hostile;
        const char* reason;
    };
    const std::vector<Case> cases = {
        {"Xabs.txt", "/abs.txt", "is an absolute path"},
        {"js/aa/x.js", "js/../x.js", "climbs out of its folder"},
        {"Q/x.txt", "./x.txt", "has a '.' component"},
        {"C_x.txt", "C:x.txt", "names a drive or a stream"},
        {"js_x.js", "js\\x.js", "uses a backslash"},
        {"jsXa.js", std::string("js\0a.js", 7), "holds a NUL"},
        {"js//a.js", "js//a.js", "has an empty component"},
        {"nul.txt", "nul.txt", "is a name Windows reserves"},
        {"js/a.js.", "js/a.js.", "is a name Windows reserves"},
    };
    for (const Case& c : cases) {
        INFO(c.hostile.c_str());
        auto entries = packEntries("instfix", "1.0.0");
        entries.push_back({c.written, "x"});
        auto zip = zipOf(entries);
        if (c.hostile != c.written) renameEntry(zip, c.written, c.hostile);
        CHECK_THAT(refusalOf(zip), ContainsSubstring(c.reason));
    }
}

TEST_CASE("two entries a case-blind disk would merge, or a file and a folder of one path, are refused",
          "[packs-install]") {
    auto upper = packEntries("instfix", "1.0.0");
    upper.push_back({"JS/app.js", "y"});
    CHECK_THAT(refusalOf(zipOf(upper)), ContainsSubstring("are one path on a disk that ignores case"));

    auto clash = packEntries("instfix", "1.0.0");
    clash.push_back({"js/app.js/inner.js", "z"});
    CHECK_THAT(refusalOf(zipOf(clash)), ContainsSubstring("is a file and a folder"));
}

TEST_CASE("a symlink entry is refused", "[packs-install]") {
    auto entries = packEntries("instfix", "1.0.0");
    entries.push_back({"js/link.js", "/etc/passwd"});
    auto zip = zipOf(entries);
    markSymlink(zip, "js/link.js");
    CHECK_THAT(refusalOf(zip), ContainsSubstring("js/link.js is a symlink"));
}

TEST_CASE("a zip bomb is refused by its directory, and an entry that inflates past its stated size by its inflate",
          "[packs-install]") {
    auto entries = packEntries("instfix", "1.0.0");
    entries.push_back({"big.bin", std::string(4096, '\0')});

    auto stated = zipOf(entries);
    stateSize(stated, "big.bin", 0xFFFFFFF0u);
    CHECK_THAT(refusalOf(stated), ContainsSubstring("over the limit of"));

    auto lying = zipOf(entries);
    stateSize(lying, "big.bin", 16);
    CHECK_THAT(refusalOf(lying), ContainsSubstring("big.bin does not inflate to the size its directory states"));
}

TEST_CASE("the limits: the archive's size, its entries' count and their total", "[packs-install]") {
    const auto zip = zipOf(packEntries("instfix", "1.0.0"));
    InstallLimits small;
    small.archiveBytes = 64;
    CHECK_THAT(refusalOf(zip, small), ContainsSubstring("bytes, over the limit of 64"));
    InstallLimits few;
    few.entries = 2;
    CHECK_THAT(refusalOf(zip, few), ContainsSubstring("holds 3 entries, over the limit of 2"));
    InstallLimits tight;
    tight.unpackedBytes = 10;
    CHECK_THAT(refusalOf(zip, tight), ContainsSubstring("unpacks to"));
}

TEST_CASE("an archive whose pack.json is missing, nested, malformed or of another API level is refused",
          "[packs-install]") {
    CHECK_THAT(refusalOf(zipOf({{"js/app.js", "x"}})), ContainsSubstring("has no pack.json at its root"));
    CHECK_THAT(refusalOf(zipOf({{"instfix/pack.json", manifestJson("instfix", "1.0.0")}})),
               ContainsSubstring("pack.json is not at its root (instfix/pack.json)"));
    CHECK_THAT(refusalOf(zipOf({{"pack.json", "{"}})), ContainsSubstring("pack.json: "));
    auto newer = packEntries("instfix", "1.0.0");
    newer[0].data = manifestJson("instfix", "1.0.0", RP_API_LEVEL + 1);
    CHECK_THAT(refusalOf(zipOf(newer)), ContainsSubstring("update RetroPlug"));
    auto older = packEntries("instfix", "1.0.0");
    older[0].data = manifestJson("instfix", "1.0.0", RP_API_LEVEL - 1);
    CHECK_THAT(refusalOf(zipOf(older)), ContainsSubstring("update the pack"));
}

TEST_CASE("an archive missing a half's file or its platform's library is refused", "[packs-install]") {
    CHECK_THAT(refusalOf(zipOf({{"pack.json", manifestJson("instfix", "1.0.0")}})),
               ContainsSubstring("names js/app.js for its app half, which the archive does not hold"));
    auto native = packEntries("instfix", "1.0.0");
    native[0].data = manifestJson("instfix", "1.0.0", RP_API_LEVEL, R"({"app":"js/app.js","native":"rp-instfix"})");
    const char* want = currentPlatform().empty() ? "this platform has none" : "has no library for";
    CHECK_THAT(refusalOf(zipOf(native)), ContainsSubstring(want));
}

TEST_CASE("a file that is not a zip, or is not there, is refused", "[packs-install]") {
    const std::string text = "not a zip";
    CHECK_THAT(refusalOf(std::vector<std::uint8_t>(text.begin(), text.end())), ContainsSubstring("is not a zip archive"));
    std::string why;
    CHECK_FALSE(PackArchive::open("/no/such/file.rppack", {}, &why));
    CHECK_THAT(why, ContainsSubstring("cannot read"));
}
```

  Each hostile name is written under a same-length name MinizWriter accepts and renamed in the central directory, which
  the reader reads names from. The NUL case's `std::string("js\0a.js", 7)` keeps its NUL because it is built with its
  length. If a case is awkward to write, the implementer may restate it, as long as each hostile name stays covered.

- [ ] **Step 3: Add the source and the test file to the build.**
  1. In `packages/native/CMakeLists.txt`, add `src/host/packs/PackArchive.cpp` to `retroplug-packs` after `PackState.cpp`,
     with the comment `# a .rppack read and held to the archive rules (docs/downloadable-packs-m4a-plan.md)`.
  2. In `cmake/tests.cmake`, add `test/packs/PackArchive.test.cpp` to `retroplug-packs-test`'s SOURCES after
     `PackState.test.cpp`, with the comment `# a .rppack's every refusal, before anything is written`.

- [ ] **Step 4: Run them to see them fail.**
  Run: `cmake --build build --target retroplug-packs-test -j$(nproc)`.
  Expected: a compile error, because `host/packs/PackArchive.hpp` does not exist.

- [ ] **Step 5: The header.** Create `src/host/packs/PackArchive.hpp`:

```cpp
#pragma once

#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <optional>
#include <string>
#include <vector>

#include "host/packs/PackManifest.hpp"

// A .rppack (docs/downloadable-packs-m4a-design.md section 1): a zip of one version folder, pack.json at its root. open
// reads the file whole and holds it to every rule before the installer writes anything, so a hostile or broken archive
// leaves no byte behind:
//   - each name is a relative path in '/' with no empty, '.' or '..' component, no ':' (a drive letter, an NTFS stream),
//     no backslash, no NUL or control character, and no component Windows reads as another name (a device name such
//     as nul or com1, or one ending in '.' or a space); a folder's name ends in '/';
//   - no two names are one path once ASCII case is folded, and no path is a file in one entry and a folder in another;
//   - every entry is a file or a folder (a symlink, a device, a FIFO are refused), not encrypted, in a method miniz reads;
//   - the archive, its entries' count and their total uncompressed size are within InstallLimits, and every file entry
//     inflates to exactly the size the central directory states with its CRC (inflated once here, and dropped);
//   - pack.json is at the root and is a manifest at this build's API level;
//   - each half's file and a script half's runtime are in the archive, and a native half has its library for this
//     platform (native/<currentPlatform()>/<libraryFileName(stem)>).
namespace rp::host::packs {

struct InstallLimits {
    std::uint64_t archiveBytes = 256ull << 20;   // the .rppack file itself
    std::uint64_t unpackedBytes = 1ull << 30;    // every entry's uncompressed size, summed
    std::size_t   entries = 20000;
};

struct PackArchiveEntry {
    std::string   path;               // relative, in '/', with no trailing '/'
    bool          directory = false;
    std::uint32_t index = 0;          // its place in the zip's central directory
};

class PackArchive {
public:
    // The archive at `file`, checked; nothing, with the reason in *why, for a refusal.
    static std::optional<PackArchive> open(const std::filesystem::path& file, const InstallLimits& limits,
                                           std::string* why);

    const PackManifest&                  manifest() const { return manifest_; }
    const std::vector<PackArchiveEntry>& entries() const { return entries_; }

    // Every entry written under `dir` (made if missing), each file flushed to the disk; false, with the reason, on a
    // write that fails (the caller removes `dir`).
    bool unpackTo(const std::filesystem::path& dir, std::string* why) const;

private:
    std::vector<std::uint8_t>     bytes_;
    PackManifest                  manifest_;
    std::vector<PackArchiveEntry> entries_;
};

}  // namespace rp::host::packs
```

- [ ] **Step 6: The checks.** Create `src/host/packs/PackArchive.cpp`:

```cpp
#include "host/packs/PackArchive.hpp"

#include <algorithm>
#include <cctype>
#include <fstream>
#include <iterator>
#include <map>
#include <set>
#include <string_view>

#include "graph/rp_pack.h"
#include "host/packs/PackDirs.hpp"
#include "util/FileSync.hpp"
#include "util/MinizZip.hpp"

namespace fs = std::filesystem;

namespace rp::host::packs {

namespace {

bool refuse(std::string* why, std::string reason) {
    if (why) *why = std::move(reason);
    return false;
}

std::string lowered(std::string_view s) {
    std::string out(s);
    for (char& c : out) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    return out;
}

// A component Windows reads as another name: a device whatever its extension, or a name it strips a '.' or ' ' from.
bool windowsAlias(std::string_view c) {
    if (c.back() == '.' || c.back() == ' ') return true;
    const std::string stem = lowered(c.substr(0, c.find('.')));
    static const std::set<std::string> devices = {"con",  "prn",  "aux",  "nul",  "com1", "com2", "com3", "com4",
                                                  "com5", "com6", "com7", "com8", "com9", "lpt1", "lpt2", "lpt3",
                                                  "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9"};
    return devices.count(stem) > 0;
}

// Why `name` cannot be a path inside a version folder, or empty when it can.
std::string badName(const std::string& name) {
    if (name.empty()) return "an entry has no name";
    const std::string shown = name.c_str();  // up to a NUL, for the message
    if (name.find('\0') != std::string::npos) return "the entry " + shown + "... holds a NUL in its name";
    for (const char ch : name)
        if (static_cast<unsigned char>(ch) < 0x20 || ch == 0x7f)
            return "the entry " + shown + " has a control character in its name";
    if (name.find('\\') != std::string::npos) return "the entry " + name + " uses a backslash";
    if (name.find(':') != std::string::npos) return "the entry " + name + " names a drive or a stream (':')";
    if (name.front() == '/') return "the entry " + name + " is an absolute path";
    std::string_view rest(name);
    if (rest.back() == '/') rest.remove_suffix(1);
    for (std::size_t start = 0; start <= rest.size();) {
        const std::size_t end = std::min(rest.find('/', start), rest.size());
        const std::string_view c = rest.substr(start, end - start);
        if (c.empty()) return "the entry " + name + " has an empty component";
        if (c == "..") return "the entry " + name + " climbs out of its folder ('..')";
        if (c == ".") return "the entry " + name + " has a '.' component";
        if (windowsAlias(c)) return "the entry " + name + " is a name Windows reserves";
        start = end + 1;
    }
    return {};
}

constexpr std::uint32_t kTypeMask = 0170000, kRegular = 0100000, kFolder = 0040000, kSymlink = 0120000;

}  // namespace

std::optional<PackArchive> PackArchive::open(const fs::path& file, const InstallLimits& limits, std::string* why) {
    const std::string shown = displayPath(file);
    std::error_code ec;
    const std::uintmax_t size = fs::file_size(file, ec);
    if (ec) return refuse(why, "cannot read " + shown + ": " + ec.message()), std::nullopt;
    if (size > limits.archiveBytes)
        return refuse(why, shown + " is " + std::to_string(size) + " bytes, over the limit of " +
                               std::to_string(limits.archiveBytes)),
               std::nullopt;
    PackArchive pack;
    {
        std::ifstream in(file, std::ios::binary);
        if (!in) return refuse(why, "cannot read " + shown), std::nullopt;
        pack.bytes_.assign(std::istreambuf_iterator<char>(in), {});
        if (pack.bytes_.size() != size) return refuse(why, "cannot read " + shown + " whole"), std::nullopt;
    }
    const MinizReader zip(pack.bytes_);
    if (!zip.valid()) return refuse(why, shown + " is not a zip archive"), std::nullopt;
    const std::size_t count = zip.count();
    if (count > limits.entries)
        return refuse(why, shown + " holds " + std::to_string(count) + " entries, over the limit of " +
                               std::to_string(limits.entries)),
               std::nullopt;

    // The names, the types and the sizes, from the central directory alone.
    std::map<std::string, std::string> folded;  // lowercased path -> the entry's own
    std::set<std::string>              files;   // lowercased paths of the file entries
    std::uint64_t                      total = 0;
    std::string                        manifestJson;
    bool                               hasManifest = false;
    std::string                        nested;  // a pack.json not at the root, for the message
    for (std::size_t i = 0; i < count; ++i) {
        mz_zip_archive_file_stat st{};
        const auto name = zip.name(i);
        if (!name || !zip.stat(i, st)) return refuse(why, shown + ": entry " + std::to_string(i) + " does not read"),
                                              std::nullopt;
        if (const std::string bad = badName(*name); !bad.empty()) return refuse(why, bad), std::nullopt;
        const bool directory = name->back() == '/';
        const std::string path = directory ? name->substr(0, name->size() - 1) : *name;
        const std::uint32_t mode = (st.m_external_attr >> 16) & kTypeMask;
        if (mode == kSymlink) return refuse(why, "the entry " + path + " is a symlink"), std::nullopt;
        if (mode != 0 && mode != kRegular && mode != kFolder)
            return refuse(why, "the entry " + path + " is not a file or a folder"), std::nullopt;
        if ((st.m_is_directory != 0) != directory || (directory && st.m_uncomp_size != 0))
            return refuse(why, "the entry " + path + " is a folder and a file at once"), std::nullopt;
        if (st.m_is_encrypted) return refuse(why, "the entry " + path + " is encrypted"), std::nullopt;
        if (!st.m_is_supported)
            return refuse(why, "the entry " + path + " uses a method this RetroPlug cannot read"), std::nullopt;
        const std::string key = lowered(path);
        if (const auto [it, fresh] = folded.emplace(key, path); !fresh)
            return refuse(why, "the entries " + it->second + " and " + path +
                                   " are one path on a disk that ignores case"),
                   std::nullopt;
        if (!directory) files.insert(key);
        total += st.m_uncomp_size;
        if (total > limits.unpackedBytes)
            return refuse(why, shown + " unpacks to " + std::to_string(total) + " bytes or more, over the limit of " +
                                   std::to_string(limits.unpackedBytes)),
                   std::nullopt;
        if (path == "pack.json" && !directory) hasManifest = true;
        else if (!directory && path.size() > 10 && path.compare(path.size() - 10, 10, "/pack.json") == 0)
            nested = path;
        pack.entries_.push_back({path, directory, static_cast<std::uint32_t>(i)});
    }
    // A path that is a file and also holds another entry.
    for (const auto& [key, path] : folded)
        for (std::size_t slash = key.find('/'); slash != std::string::npos; slash = key.find('/', slash + 1))
            if (files.count(key.substr(0, slash)))
                return refuse(why, "the entry " + folded[key.substr(0, slash)] + " is a file and a folder"),
                       std::nullopt;

    // Every file inflated once, to the size its directory states.
    std::vector<std::uint8_t> out;
    for (const PackArchiveEntry& e : pack.entries_) {
        if (e.directory) continue;
        if (!zip.extract(e.index, out))
            return refuse(why, "the entry " + e.path + " does not inflate to the size its directory states"),
                   std::nullopt;
        if (e.path == "pack.json") manifestJson.assign(out.begin(), out.end());
    }

    if (!hasManifest) {
        if (!nested.empty())
            return refuse(why, shown + ": pack.json is not at its root (" + nested +
                                   "): a .rppack zips a version folder's contents, not the folder"),
                   std::nullopt;
        return refuse(why, shown + " has no pack.json at its root"), std::nullopt;
    }
    std::string manifestWhy;
    auto manifest = parsePackManifest(manifestJson, &manifestWhy, RP_API_LEVEL);
    if (!manifest) return refuse(why, manifestWhy), std::nullopt;
    if (manifest->apiLevel != RP_API_LEVEL)
        return refuse(why, apiLevelRefusal(manifest->id, manifest->apiLevel, RP_API_LEVEL)), std::nullopt;
    const std::string label = "pack " + manifest->id;
    for (const auto& [kind, rel] : manifest->halves) {
        if (kind == "native") continue;
        if (!files.count(lowered(rel)))
            return refuse(why, label + "'s pack.json names " + rel + " for its " + kind +
                                   " half, which the archive does not hold"),
                   std::nullopt;
    }
    if (manifest->script && !files.count(lowered(manifest->script->runtime)))
        return refuse(why, label + "'s pack.json names " + manifest->script->runtime +
                               " for its script runtime, which the archive does not hold"),
               std::nullopt;
    if (const std::string stem = manifest->nativeHalf(); !stem.empty()) {
        const std::string_view platform = currentPlatform();
        if (platform.empty()) return refuse(why, label + " has a native half, and this platform has none"), std::nullopt;
        const std::string rel = "native/" + std::string(platform) + "/" + libraryFileName(stem);
        if (!files.count(lowered(rel)))
            return refuse(why, label + " has no library for " + std::string(platform) + " (" + rel + ")"),
                   std::nullopt;
    }
    pack.manifest_ = std::move(*manifest);
    return pack;
}

bool PackArchive::unpackTo(const fs::path& dir, std::string* why) const {
    const MinizReader zip(bytes_);
    std::error_code ec;
    fs::create_directories(dir, ec);
    if (ec) return refuse(why, "cannot make " + displayPath(dir) + ": " + ec.message());
    std::vector<std::uint8_t> out;
    for (const PackArchiveEntry& e : entries_) {
        const fs::path to = dir / fs::path(std::u8string(reinterpret_cast<const char8_t*>(e.path.data()), e.path.size()));
        fs::create_directories(e.directory ? to : to.parent_path(), ec);
        if (ec) return refuse(why, "cannot make " + displayPath(to) + ": " + ec.message());
        if (e.directory) continue;
        if (!zip.extract(e.index, out)) return refuse(why, "the entry " + e.path + " did not inflate");
        {
            std::ofstream file(to, std::ios::binary | std::ios::trunc);
            file.write(reinterpret_cast<const char*>(out.data()), static_cast<std::streamsize>(out.size()));
            if (!file) return refuse(why, "cannot write " + displayPath(to));
        }
        if (!rp::fsyncPath(to)) return refuse(why, "cannot flush " + displayPath(to));
    }
    return true;
}

}  // namespace rp::host::packs
```

  The `return refuse(...), std::nullopt;` comma form keeps each refusal on one statement. If the reviewer finds it hard
  to read, a local `const auto no = [&](std::string r) { refuse(why, std::move(r)); return std::optional<PackArchive>{}; };`
  is the alternative. Pick one and use it throughout the file.

- [ ] **Step 7: Run the tests and see them pass.**
  Run: `cmake --build build --target retroplug-packs-test -j$(nproc) && build/bin/retroplug-packs-test
  "[packs-install]"`.
  Expected: PASS. If miniz's `m_is_supported` or `m_is_encrypted` members are named otherwise in txiki's miniz v3.1.0,
  read `miniz.h` (`mz_zip_archive_file_stat`) and use its names.

- [ ] **Step 8: Commit.**

```bash
git add packages/native/src/host/packs/PackArchive.hpp packages/native/src/host/packs/PackArchive.cpp packages/native/test/packs/PackArchives.hpp packages/native/test/packs/PackArchive.test.cpp packages/native/CMakeLists.txt packages/native/cmake/tests.cmake
git commit -m "packs: a .rppack read whole and held to every rule before anything is written"
```

---

### Task 3: `installPack`, `removePack` and `loadInstalledNow`

**Files:**
- Create: `packages/native/src/host/packs/PackInstall.hpp`, `packages/native/src/host/packs/PackInstall.cpp`
- Create: `packages/native/test/packs/PackInstall.test.cpp`
- Modify: `packages/native/CMakeLists.txt`, `packages/native/cmake/tests.cmake`

- [ ] **Step 1: Write the failing tests.** Create `test/packs/PackInstall.test.cpp`:

```cpp
// The installer (docs/downloadable-packs-m4a-design.md section 2): an archive unpacked beside the versions, moved into
// place and recorded in one exclusive hold of state.lock; active when this process has not loaded the pack, pending when
// it has; a refusal leaves the data root as it was; a remove waits for the next launch.
//
// Run via `build/bin/retroplug-packs-test "[packs-install]"`.

#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_string.hpp>

#include <filesystem>
#include <fstream>
#include <iterator>
#include <map>
#include <string>

#include "PackArchives.hpp"
#include "PackTestSupport.hpp"
#include "graph/Packages.hpp"
#include "host/packs/FileLock.hpp"
#include "host/packs/PackInstall.hpp"
#include "host/packs/PackState.hpp"
#include "host/packs/PackTable.hpp"

namespace fs = std::filesystem;
using Catch::Matchers::ContainsSubstring;
using namespace rp::host::packs;
using namespace rp::host::packs::test;

namespace {

std::string readText(const fs::path& file) {
    std::ifstream in(file, std::ios::binary);
    return std::string(std::istreambuf_iterator<char>(in), {});
}

// Every path under `root` with its bytes ("<dir>" for a folder): the data root byte for byte.
std::map<std::string, std::string> snapshot(const fs::path& root) {
    std::map<std::string, std::string> out;
    std::error_code ec;
    if (!fs::exists(root, ec)) return out;
    for (auto it = fs::recursive_directory_iterator(root, ec); !ec && it != fs::recursive_directory_iterator();
         it.increment(ec))
        out[fs::relative(it->path(), root).generic_string()] = it->is_directory() ? "<dir>" : readText(it->path());
    return out;
}

fs::path archiveOf(const TempDir& tmp, const std::string& id, const std::string& version) {
    return writeArchive(tmp.path() / "in" / (id + "-" + version + ".rppack"), zipOf(packEntries(id, version)));
}

std::optional<InstalledPack> entryOf(const fs::path& root, const std::string& id) {
    std::string why;
    const auto state = readPackState(root, &why);
    REQUIRE(state);
    const InstalledPack* e = state->find(id);
    return e ? std::optional<InstalledPack>(*e) : std::nullopt;
}

}  // namespace

TEST_CASE("a fresh install is active, takes effect now, and its folder is the archive's", "[packs-install]") {
    TempDir tmp;
    PackTable table({}, tmp.roots().data);
    std::string why;
    const auto r = installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why);
    INFO(why);
    REQUIRE(r);
    CHECK(r->id == "instfix");
    CHECK(r->version == "1.0.0");
    CHECK(r->effect == InstallResult::Effect::Now);
    CHECK(r->dir == tmp.roots().data / "instfix" / "1.0.0");
    CHECK(readText(r->dir / "js" / "app.js") == "export default {};\n");
    const auto e = entryOf(tmp.roots().data, "instfix");
    REQUIRE(e);
    CHECK(e->active == "1.0.0");
    CHECK(e->pending.empty());
    // Nothing of the staging is left: no .install- folder or lock file.
    for (const auto& [path, bytes] : snapshot(tmp.roots().data)) CHECK(path.find(".install-") == std::string::npos);

    // Loaded now, as an installed pack.
    const PackLoad load = loadInstalledNow(table, *r);
    INFO(load.error);
    REQUIRE(load);
    CHECK(load.pack->origin == PackOrigin::Installed);
}

TEST_CASE("a refused archive, or a version installed already, leaves the data root byte for byte", "[packs-install]") {
    TempDir tmp;
    PackTable table({}, tmp.roots().data);
    std::string why;
    REQUIRE(installPack(tmp.roots(), archiveOf(tmp, "keep", "1.0.0"), table, &why));
    const auto before = snapshot(tmp.roots().data);

    auto symlinked = packEntries("instfix", "1.0.0");
    symlinked.push_back({"js/link.js", "/etc/passwd"});
    auto link = zipOf(symlinked);
    markSymlink(link, "js/link.js");
    auto bomb = zipOf(packEntries("instfix", "1.0.0"));
    stateSize(bomb, "js/app.js", 4);
    const std::vector<std::vector<std::uint8_t>> refused = {link, bomb, zipOf({{"js/app.js", "x"}})};
    for (std::size_t i = 0; i < refused.size(); ++i) {
        INFO("archive " << i);
        CHECK_FALSE(installPack(tmp.roots(), writeArchive(tmp.path() / "bad.rppack", refused[i]), table, &why));
        CHECK(snapshot(tmp.roots().data) == before);
    }
    CHECK_FALSE(installPack(tmp.roots(), archiveOf(tmp, "keep", "1.0.0"), table, &why));
    CHECK_THAT(why, ContainsSubstring("pack keep 1.0.0 is installed already: a fix ships as a new version"));
    CHECK(snapshot(tmp.roots().data) == before);
}

TEST_CASE("an install over a loaded pack is pending until the next launch, and a later one replaces it",
          "[packs-install]") {
    TempDir tmp;
    PackTable table({}, tmp.roots().data);
    std::string why;
    const auto first = installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why);
    REQUIRE(first);
    REQUIRE(loadInstalledNow(table, *first));

    const auto second = installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.1"), table, &why);
    INFO(why);
    REQUIRE(second);
    CHECK(second->effect == InstallResult::Effect::Restart);
    CHECK(second->loadedVersion == "1.0.0");
    CHECK(entryOf(tmp.roots().data, "instfix")->pending == "1.0.1");

    const auto third = installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.2"), table, &why);
    REQUIRE(third);
    CHECK(third->effect == InstallResult::Effect::Restart);
    const auto e = entryOf(tmp.roots().data, "instfix");
    CHECK(e->active == "1.0.0");
    CHECK(e->pending == "1.0.2");

    // The next launch's settle switches to it and deletes 1.0.1, which no entry names and nobody holds.
    REQUIRE(settlePackState(tmp.roots().data, &why));
    CHECK(entryOf(tmp.roots().data, "instfix")->active == "1.0.2");
    CHECK_FALSE(fs::exists(tmp.roots().data / "instfix" / "1.0.1"));
}

TEST_CASE("an install over a pack this process never loaded is active now, replacing it", "[packs-install]") {
    TempDir tmp;
    std::string why;
    {
        PackTable other({}, tmp.roots().data);  // another process's install
        REQUIRE(installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), other, &why));
    }
    PackTable table({}, tmp.roots().data);
    const auto r = installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.1"), table, &why);
    REQUIRE(r);
    CHECK(r->effect == InstallResult::Effect::Now);
    const auto e = entryOf(tmp.roots().data, "instfix");
    CHECK(e->active == "1.0.1");
    CHECK(e->pending.empty());
}

TEST_CASE("an install over a pack whose library opened and was refused waits for the next launch", "[packs-install]") {
    TempDir tmp;
    PackTable table(rp::graph::productPackages(), tmp.roots().data);
    REQUIRE_FALSE(table.load(fixture("packfixture-undeclared")));
    std::string why;
    const auto r = installPack(tmp.roots(), archiveOf(tmp, "packfixture-undeclared", "2.0.0"), table, &why);
    INFO(why);
    REQUIRE(r);
    CHECK(r->effect == InstallResult::Effect::Restart);
    CHECK(r->loadedVersion.empty());
}

TEST_CASE("an emptied version folder in the way is cleared, and one a process holds refuses the install",
          "[packs-install]") {
    TempDir tmp;
    PackTable table({}, tmp.roots().data);
    std::string why;
    const fs::path emptied = tmp.roots().data / "instfix" / "1.0.0";
    fs::create_directories(emptied);
    std::ofstream(emptied / "pack.lock").close();
    REQUIRE(installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why));
    CHECK(fs::exists(emptied / "pack.json"));

    const fs::path held = tmp.roots().data / "instfix" / "1.0.1";
    fs::create_directories(held);
    std::ofstream(held / "pack.json").close();
    auto hold = holdVersion(held, &why);
    REQUIRE(hold);
    CHECK_FALSE(installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.1"), table, &why));
    CHECK_THAT(why, ContainsSubstring("is in use by a running RetroPlug"));
    CHECK(entryOf(tmp.roots().data, "instfix")->pending.empty());
}

TEST_CASE("a staging folder a crashed install left is swept by the next install", "[packs-install]") {
    TempDir tmp;
    PackTable table({}, tmp.roots().data);
    const fs::path stale = tmp.roots().data / "instfix" / ".install-999999-0";
    fs::create_directories(stale / "js");
    std::ofstream(tmp.roots().data / "instfix" / ".install-999999-0.lock").close();
    std::string why;
    REQUIRE(installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why));
    CHECK_FALSE(fs::exists(stale));
    CHECK_FALSE(fs::exists(tmp.roots().data / "instfix" / ".install-999999-0.lock"));
}

TEST_CASE("a remove waits for the next launch, and an id that is not installed is refused", "[packs-install]") {
    TempDir tmp;
    PackTable table(rp::graph::productPackages(), tmp.roots().data);
    std::string why;
    const auto first = installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why);
    REQUIRE(first);
    REQUIRE(loadInstalledNow(table, *first));
    REQUIRE(installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.1"), table, &why));

    REQUIRE(removePack(tmp.roots(), "instfix", table, &why));
    const auto e = entryOf(tmp.roots().data, "instfix");
    CHECK(e->remove);
    CHECK(e->pending.empty());

    CHECK_FALSE(removePack(tmp.roots(), "nothere", table, &why));
    CHECK(why == "pack nothere is not installed");
    REQUIRE(table.load(fixture("packfixture")));
    CHECK_FALSE(removePack(tmp.roots(), "packfixture", table, &why));
    CHECK_THAT(why, ContainsSubstring("is a development pack"));
    CHECK_THAT(why, ContainsSubstring("--pack or RETROPLUG_PACK_PATH"));
}

TEST_CASE("a removed pack's folder goes at the next launch once nobody holds it", "[packs-install]") {
    TempDir tmp;
    std::string why;
    {
        PackTable table({}, tmp.roots().data);
        REQUIRE(installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why));
        REQUIRE(removePack(tmp.roots(), "instfix", table, &why));
    }
    REQUIRE(settlePackState(tmp.roots().data, &why));
    CHECK_FALSE(entryOf(tmp.roots().data, "instfix"));
    CHECK_FALSE(fs::exists(tmp.roots().data / "instfix"));
}

TEST_CASE("a root with no data folder refuses an install", "[packs-install]") {
    TempDir tmp;
    PackTable table;
    std::string why;
    CHECK_FALSE(installPack(PackRoots{}, archiveOf(tmp, "instfix", "1.0.0"), table, &why));
    CHECK_THAT(why, ContainsSubstring("there is no packs folder to install into"));
}
```

  The removal case loads 1.0.0 and records a pending 1.0.1 before the remove, so the remove clearing it is visible.

- [ ] **Step 2: Add the files to the build.**
  1. `src/host/packs/PackInstall.cpp` goes in `retroplug-packs` after `PackArchive.cpp`, with the comment
     `# installing and removing a pack: the move and the record in one state.lock hold`.
  2. `test/packs/PackInstall.test.cpp` goes in `retroplug-packs-test` after `PackArchive.test.cpp`, with the comment
     `# the installer: now or at the next launch, a refusal changes nothing, a remove`.

- [ ] **Step 3: Run them to see them fail.**
  Run: `cmake --build build --target retroplug-packs-test -j$(nproc)`.
  Expected: a compile error, because `host/packs/PackInstall.hpp` does not exist.

- [ ] **Step 4: The header.** Create `src/host/packs/PackInstall.hpp`:

```cpp
#pragma once

#include <filesystem>
#include <optional>
#include <string>

#include "host/packs/PackArchive.hpp"
#include "host/packs/PackDirs.hpp"
#include "host/packs/PackTable.hpp"

// Installing and removing packs (docs/downloadable-packs-m4a-design.md section 2), on PackState.hpp's install contract.
// The archive is checked whole first (PackArchive::open), then unpacked into packs/<id>/.install-<pid>-<n>/ (held by
// the lock file beside it, so a later install can tell a crashed one's leftovers from one at work), then, within one
// exclusive hold of state.lock: the version is checked again, an unnamed folder in the way is deleted unless a process
// holds it, the staging folder is renamed to packs/<id>/<version>/ and state.json records it. A failure removes what
// the install made and leaves state.json as it was. Two processes installing at once are M5d's.
namespace rp::host::packs {

struct InstallResult {
    std::string           id, version;
    std::filesystem::path dir;  // packs/<id>/<version>/
    // Now: recorded active, since this process never loaded the id; the caller loads it (loadInstalledNow). Restart:
    // recorded pending, since this process loaded the id or opened a library of it (native code is never unloaded, and
    // a JS context caches a pack's halves by name), so the next launch switches to it.
    enum class Effect { Now, Restart } effect = Effect::Now;
    std::string           loadedVersion;  // for Restart, the version this process loaded (empty when it loaded none)
};

// The archive installed under roots.data; nothing, with the reason in *why, for a refusal (PackState.hpp's convention).
// `table` is this process's (what it has loaded decides Now or Restart). The same version, active or pending, is
// refused: a running process may hold its folder, so a fix ships as a new version.
std::optional<InstallResult> installPack(const PackRoots& roots, const std::filesystem::path& archive,
                                         const PackTable& table, std::string* why, const InstallLimits& limits = {});

// `id` marked to be removed at the next launch, its pending version cleared. An id state.json does not name is refused;
// for a development pack `table` loaded, the refusal says where it came from.
bool removePack(const PackRoots& roots, const std::string& id, const PackTable& table, std::string* why);

// A Now install loaded into `table` as an installed pack (its folder held as an installed one is).
PackLoad loadInstalledNow(PackTable& table, const InstallResult& installed);

}  // namespace rp::host::packs
```

- [ ] **Step 5: The installer.** Create `src/host/packs/PackInstall.cpp`:

```cpp
#include "host/packs/PackInstall.hpp"

#include <atomic>
#include <vector>

#include "host/packs/FileLock.hpp"
#include "host/packs/PackState.hpp"

#if defined(_WIN32)
#include <process.h>
#define RP_GETPID _getpid
#else
#include <unistd.h>
#define RP_GETPID getpid
#endif

namespace fs = std::filesystem;

namespace rp::host::packs {

namespace {

// A '.'-prefixed name, so a settle leaves the folder alone (PackState.hpp).
constexpr const char* kStagingPrefix = ".install-";

bool refuse(std::string* why, std::string reason) {
    if (why) *why = std::move(reason);
    return false;
}

fs::path lockFileOf(const fs::path& staging) {
    fs::path lock = staging;
    lock += ".lock";
    return lock;
}

// Every staging folder under `packDir` whose installer is gone (its lock file can be taken: a crashed install's), removed
// with its lock file. Called within the exclusive state.lock hold; an install at work holds its own lock file.
void sweepAbandonedStaging(const fs::path& packDir) {
    std::error_code ec;
    std::vector<fs::path> staged;
    for (fs::directory_iterator it(packDir, ec); !ec && it != fs::directory_iterator(); it.increment(ec)) {
        std::error_code typeEc;
        if (displayPath(it->path().filename()).rfind(kStagingPrefix, 0) == 0 && it->is_directory(typeEc))
            staged.push_back(it->path());
    }
    for (const fs::path& dir : staged) {
        const fs::path lockFile = lockFileOf(dir);
        auto lock = FileLock::acquire(lockFile, FileLock::Mode::Exclusive, false, nullptr);
        if (!lock) continue;  // its installer is at work
        std::error_code removeEc;
        fs::remove_all(dir, removeEc);
        lock.reset();
        fs::remove(lockFile, removeEc);
    }
}

bool installedAlready(const PackState& state, const PackManifest& m) {
    const InstalledPack* e = state.find(m.id);
    return e && (e->active == m.version || e->pending == m.version);
}

}  // namespace

std::optional<InstallResult> installPack(const PackRoots& roots, const fs::path& archive, const PackTable& table,
                                         std::string* why, const InstallLimits& limits) {
    if (roots.data.empty()) {
        refuse(why, "there is no packs folder to install into (set RETROPLUG_PACKS_DIR, or HOME / LOCALAPPDATA)");
        return std::nullopt;
    }
    auto pack = PackArchive::open(archive, limits, why);
    if (!pack) return std::nullopt;
    const PackManifest& m = pack->manifest();
    const std::string again = "pack " + m.id + " " + m.version + " is installed already: a fix ships as a new version";
    {
        const auto state = readPackState(roots.data, why);
        if (!state) return std::nullopt;
        if (installedAlready(*state, m)) return refuse(why, again), std::nullopt;
    }

    const fs::path packDir = roots.data / m.id;
    static std::atomic<unsigned> serial{0};
    const fs::path staging = packDir / (std::string(kStagingPrefix) + std::to_string(RP_GETPID()) + "-" +
                                        std::to_string(serial.fetch_add(1)));
    std::error_code ec;
    fs::create_directories(packDir, ec);
    if (ec) return refuse(why, "cannot make " + displayPath(packDir) + ": " + ec.message()), std::nullopt;
    auto installing = FileLock::acquire(lockFileOf(staging), FileLock::Mode::Exclusive, false, why);
    if (!installing) return std::nullopt;
    // What every exit after this point undoes: the staging folder (gone already once it was moved) and its lock file.
    const auto cleanUp = [&] {
        std::error_code removeEc;
        fs::remove_all(staging, removeEc);
        installing.reset();
        fs::remove(lockFileOf(staging), removeEc);
        fs::remove(packDir, removeEc);  // only when empty: a folder this install made for nothing
    };
    if (!pack->unpackTo(staging, why)) return cleanUp(), std::nullopt;

    auto hold = lockPackState(roots.data, FileLock::Mode::Exclusive, why);
    if (!hold) return cleanUp(), std::nullopt;
    sweepAbandonedStaging(packDir);
    const auto state = readPackState(roots.data, *hold, why);
    if (!state) return cleanUp(), std::nullopt;
    if (installedAlready(*state, m)) return refuse(why, again), cleanUp(), std::nullopt;
    const fs::path target = packDir / m.version;
    if (fs::exists(target, ec) && !deleteUnheldVersion(target, *hold)) {
        refuse(why, displayPath(target) + " is in use by a running RetroPlug, which loaded it before it was removed: "
                                          "quit it, then install again");
        return cleanUp(), std::nullopt;
    }
    fs::rename(staging, target, ec);
    if (ec) {
        refuse(why, "cannot move the unpacked pack to " + displayPath(target) + ": " + ec.message());
        return cleanUp(), std::nullopt;
    }

    InstallResult result{m.id, m.version, target, InstallResult::Effect::Now, {}};
    if (const LoadedPack* loaded = table.find(m.id)) {
        result.effect = InstallResult::Effect::Restart;
        result.loadedVersion = loaded->manifest.version;
    } else if (table.libraryOpened(m.id)) {
        result.effect = InstallResult::Effect::Restart;
    }
    const bool recorded = updatePackState(
        roots.data, *hold,
        [&](PackState& s) {
            InstalledPack* e = s.find(m.id);
            if (!e) {
                s.packs.push_back({m.id, m.version, "", false});
                return true;
            }
            e->remove = false;
            if (result.effect == InstallResult::Effect::Now) {
                e->active = m.version;
                e->pending.clear();
            } else {
                e->pending = m.version;
            }
            return true;
        },
        why);
    if (!recorded) {
        std::error_code removeEc;
        fs::remove_all(target, removeEc);
        return cleanUp(), std::nullopt;
    }
    cleanUp();  // the lock file; the staging folder is the version folder now
    return result;
}

bool removePack(const PackRoots& roots, const std::string& id, const PackTable& table, std::string* why) {
    if (roots.data.empty()) return refuse(why, "pack " + id + " is not installed");
    bool known = false;
    const bool ok = updatePackState(
        roots.data,
        [&](PackState& s) {
            InstalledPack* e = s.find(id);
            if (!e) return false;
            known = true;
            if (e->remove && e->pending.empty()) return false;
            e->remove = true;
            e->pending.clear();
            return true;
        },
        why);
    if (!ok) return false;
    if (known) return true;
    if (const LoadedPack* loaded = table.find(id); loaded && loaded->origin == PackOrigin::Development)
        return refuse(why, "pack " + id + " is a development pack (" + displayPath(loaded->dir) +
                               ", from --pack or RETROPLUG_PACK_PATH), not an installed one: take it off the pack path");
    return refuse(why, "pack " + id + " is not installed");
}

PackLoad loadInstalledNow(PackTable& table, const InstallResult& installed) {
    return table.load(PackCandidate{installed.dir, PackOrigin::Installed, false, nullptr, installed.id});
}

}  // namespace rp::host::packs
```

  Check `updatePackState`'s plain overload: when `change` returns false it must not fail. If it reports false for "no
  change", restructure `removePack` to read the state first (`readPackState`) and update only when the entry exists.
  `fs::remove(packDir)` removes the folder only when it is empty, which is what an install that made it for nothing
  needs. A folder with versions in it stays (the error is ignored).

- [ ] **Step 6: Run the tests and see them pass.**
  Run: `cmake --build build --target retroplug-packs-test -j$(nproc) && build/bin/retroplug-packs-test
  "[packs-install]"`.
  Expected: PASS.

- [ ] **Step 7: Run the whole packs binary.**
  Run: `build/bin/retroplug-packs-test`.
  Expected: PASS, as before.

- [ ] **Step 8: Commit.**

```bash
git add packages/native/src/host/packs/PackInstall.hpp packages/native/src/host/packs/PackInstall.cpp packages/native/test/packs/PackInstall.test.cpp packages/native/CMakeLists.txt packages/native/cmake/tests.cmake
git commit -m "packs: the installer, now or at the next launch, and a remove at the next launch"
```

---

### Task 4: The `.rppack` build step, and the archives it writes install

**Files:**
- Create: `cmake/pack-archive.cmake`
- Modify: `cmake/packs.cmake` (`retroplug_pack`)
- Modify: `packages/native/cmake/tests.cmake` (the archive dependencies)
- Modify: `package.json` (`test:cli-ts:packs`)
- Test: `packages/native/test/packs/PackInstall.test.cpp`

- [ ] **Step 1: Write the failing test.** Append to `test/packs/PackInstall.test.cpp`:

```cpp
namespace {

// The one <id>-<version>.rppack retroplug_pack() wrote under build/packs/.
fs::path builtArchive(const std::string& id) {
    fs::path found;
    for (const auto& entry : fs::directory_iterator(RP_PACKS_BUILD_DIR)) {
        const std::string name = entry.path().filename().string();
        if (name.rfind(id + "-", 0) == 0 && entry.path().extension() == ".rppack") {
            REQUIRE(found.empty());
            found = entry.path();
        }
    }
    REQUIRE_FALSE(found.empty());
    return found;
}

// Whether `a` and `b` hold the same files with the same bytes (a process's pack.lock aside).
bool sameTree(const fs::path& a, const fs::path& b) {
    auto files = [](const fs::path& root) {
        auto all = snapshot(root);
        all.erase("pack.lock");
        return all;
    };
    return files(a) == files(b);
}

}  // namespace

TEST_CASE("the .rppack retroplug_pack() writes installs as its folder, and the Mesen one loads", "[packs-install]") {
    if (currentPlatform().empty()) SKIP("this platform builds no pack folder, so no archive");
    TempDir tmp;
    PackTable table(rp::graph::productPackages(), tmp.roots().data);
    std::string why;
    for (const std::string id : {"bliptoaster", "mesen"}) {
        INFO(id);
        const auto r = installPack(tmp.roots(), builtArchive(id), table, &why);
        INFO(why);
        REQUIRE(r);
        CHECK(r->effect == InstallResult::Effect::Now);
        CHECK(sameTree(r->dir, fs::path(RP_PACKS_BUILD_DIR) / id / r->version));
    }
    const auto mesen = entryOf(tmp.roots().data, "mesen");
    REQUIRE(mesen);
    InstallResult installed{"mesen", mesen->active, tmp.roots().data / "mesen" / mesen->active,
                            InstallResult::Effect::Now, {}};
    const PackLoad load = loadInstalledNow(table, installed);
    INFO(load.error);
    REQUIRE(load);
    CHECK(load.pack->origin == PackOrigin::Installed);
    CHECK(std::find(load.pack->manifest.providesPlatforms.begin(), load.pack->manifest.providesPlatforms.end(), "nes") !=
          load.pack->manifest.providesPlatforms.end());
}
```

  Add `#include <algorithm>` and `#include "host/packs/PackDirs.hpp"` to the file.

- [ ] **Step 2: The script.** Create `cmake/pack-archive.cmake`:

```cmake
# cmake -DDIR=<version folder> -DOUT=<file.rppack> -P cmake/pack-archive.cmake
#
# A pack's version folder as a .rppack (docs/downloadable-packs-m4a-design.md section 1): a zip of the folder's contents,
# pack.json at its root beside native/, js/, assets/ and LICENSE as the folder has them. A process's hold, pack.lock, is
# never a pack's and is left out. Written to a temporary file beside OUT and renamed over it, so a reader never sees half
# an archive. retroplug_pack()'s archive target runs it (cmake/packs.cmake), and so does the CLI harness for the TS
# fixture packs (tools/run-cli-ts-tests.sh).
if(NOT DIR OR NOT OUT)
    message(FATAL_ERROR "pack-archive.cmake: -DDIR=<version folder> and -DOUT=<file> are required")
endif()
if(NOT EXISTS "${DIR}/pack.json")
    message(FATAL_ERROR "pack-archive.cmake: ${DIR} has no pack.json")
endif()
file(GLOB _entries RELATIVE "${DIR}" "${DIR}/*")
list(REMOVE_ITEM _entries pack.lock)
list(SORT _entries)
get_filename_component(_outdir "${OUT}" DIRECTORY)
file(MAKE_DIRECTORY "${_outdir}")
set(_tmp "${OUT}.tmp")
file(REMOVE "${_tmp}")
execute_process(COMMAND "${CMAKE_COMMAND}" -E tar cf "${_tmp}" --format=zip ${_entries}
                WORKING_DIRECTORY "${DIR}" RESULT_VARIABLE _rc)
if(NOT _rc EQUAL 0)
    file(REMOVE "${_tmp}")
    message(FATAL_ERROR "pack-archive.cmake: cmake -E tar could not zip ${DIR} (${_rc})")
endif()
file(RENAME "${_tmp}" "${OUT}")
```

- [ ] **Step 3: The archive target.** In `cmake/packs.cmake`:
  1. Add this before `retroplug_pack`:

```cmake
# _retroplug_pack_archive(<pack target> <pack.json template>): <pack target>-archive, which zips the pack's version folder
# into build/packs/<id>-<version>.rppack once the pack is built (cmake/pack-archive.cmake). Never in `all`: the tests and
# pnpm test:cli-ts:packs build it by name. A platform with no pack folder has no pack target, and so no archive.
function(_retroplug_pack_archive pack_target manifest)
    if(NOT TARGET ${pack_target})
        return()
    endif()
    file(READ "${manifest}" _json)
    string(JSON _id GET "${_json}" id)
    string(JSON _version GET "${_json}" version)
    set(_file "${RP_PACKS_DIR}/${_id}-${_version}.rppack")
    add_custom_target(${pack_target}-archive
        COMMAND ${CMAKE_COMMAND} "-DDIR=${RP_PACKS_DIR}/${_id}/${_version}" "-DOUT=${_file}"
                -P "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/pack-archive.cmake"
        BYPRODUCTS "${_file}"
        COMMENT "Writing ${_id}-${_version}.rppack"
        VERBATIM)
    add_dependencies(${pack_target}-archive ${pack_target})
endfunction()
```

  2. `CMAKE_CURRENT_FUNCTION_LIST_DIR` names the directory of the file the function is defined in. It needs CMake 3.17;
     check `cmake_minimum_required` at the root, and if it is older, set `set(_rp_packs_cmake_dir
     "${CMAKE_CURRENT_LIST_DIR}")` at the top of `packs.cmake` and use that.
  3. In `retroplug_pack`, the no-library branch: after `add_dependencies(retroplug-${package}-pack
     retroplug-${package}-pack-halves)`, and inside its `if(TARGET ...)`, add:

```cmake
            _retroplug_pack_archive(retroplug-${package}-pack "${P_MANIFEST}")
```

  4. The last line of `retroplug_pack` becomes:

```cmake
    retroplug_pack_module(retroplug-${package}-pack MANIFEST "${P_MANIFEST}" LIBS ${_targets} ENTRIES ${_entries}
                          ${_halves})
    _retroplug_pack_archive(retroplug-${package}-pack "${P_MANIFEST}")
```

- [ ] **Step 4: The tests build the archives.** In `packages/native/cmake/tests.cmake`, after
  `add_dependencies(retroplug-packs-test retroplug-bliptoaster-pack)` (inside its `if(TARGET ...)`), add:

```cmake
    add_dependencies(retroplug-packs-test retroplug-bliptoaster-pack-archive)
```

  Do the same for Mesen beside wherever `retroplug-mesen-pack` is added as a dependency: read the block after line 275.
  If it is not a dependency yet, add both under `if(TARGET retroplug-mesen-pack-archive)`.

- [ ] **Step 5: The CLI harness's pack mode builds them.** In the root `package.json`, `test:cli-ts:packs` becomes:

```json
    "test:cli-ts:packs": "node scripts/cmake-build.js retroplug-cli-packs retroplug-mesen-pack retroplug-bliptoaster-pack retroplug-mesen-pack-archive retroplug-bliptoaster-pack-archive retroplug-ts-fixture-packs && tools/run-cli-ts-tests.sh --packs",
```

- [ ] **Step 6: Configure, build and run.**
  Run: `cmake --build build --target retroplug-packs-test -j$(nproc) && ls build/packs/*.rppack &&
  build/bin/retroplug-packs-test "[packs-install]"`.
  Expected:
  - `build/packs/bliptoaster-0.1.0.rppack` and `build/packs/mesen-0.1.0.rppack` exist.
  - PASS.
  - If the Mesen archive is refused for a name (the folder holds something the rules refuse), that is a real finding:
    stop and report it rather than loosening a rule.

- [ ] **Step 7: Commit.**

```bash
git add cmake/pack-archive.cmake cmake/packs.cmake packages/native/cmake/tests.cmake package.json packages/native/test/packs/PackInstall.test.cpp
git commit -m "packs: retroplug_pack() writes the pack's .rppack, and the Mesen and BlipToaster ones install"
```

---

### Task 5: The JS hooks: `__rp_packInstall`, `__rp_packRemove`, `__rp_packState`

**Files:**
- Modify: `packages/native/src/host/js/PackLoaderCore.cpp`, `packages/native/src/host/js/PackLoaderCore.hpp` (the comments)
- Test: `packages/native/test/packs/PackInstall.test.cpp`

- [ ] **Step 1: Write the failing test.** Append to `test/packs/PackInstall.test.cpp`:

  Add `#include "BareRuntime.hpp"` and `#include "host/js/PackLoaderCore.hpp"` to the includes at the top of the file.

```cpp
TEST_CASE("the install, remove and state hooks answer JSON over this process's table", "[packs-install]") {
    TempDir tmp;
    ScopedEnv data("RETROPLUG_PACKS_DIR", tmp.roots().data.string());
    ScopedEnv cache("RETROPLUG_PACKS_CACHE_DIR", tmp.roots().cache.string());
    PackTable table({}, tmp.roots().data);
    BareRuntime rt;
    rp::host::installPackGlobals(rt.ctx, table, nullptr, 0, true);
    const auto call = [&](const std::string& expr) {
        return rt.eval("globalThis.__pt = " + expr + ";", JS_EVAL_TYPE_GLOBAL);
    };
    const std::string first = archiveOf(tmp, "instfix", "1.0.0").generic_string();
    const std::string dir = (tmp.roots().data / "instfix" / "1.0.0").generic_string();

    CHECK(call("__rp_packInstall('" + first + "')") ==
          R"({"id":"instfix","version":"1.0.0","dir":")" + dir + R"(","takesEffect":"now","load":{"loaded":"instfix"}})");
    CHECK(table.find("instfix") != nullptr);
    const std::string second = archiveOf(tmp, "instfix", "1.0.1").generic_string();
    CHECK_THAT(call("__rp_packInstall('" + second + "')"),
               ContainsSubstring(R"("takesEffect":"restart","loadedVersion":"1.0.0"})"));
    CHECK_THAT(call("__rp_packInstall('" + second + "')"), ContainsSubstring(R"({"refused":"pack instfix 1.0.1 is)"));

    const std::string state = call("__rp_packState()");
    CHECK_THAT(state, ContainsSubstring(R"("installed":[{"id":"instfix","active":"1.0.0","pending":"1.0.1"}])"));
    CHECK_THAT(state, ContainsSubstring(R"("loaded":[{"id":"instfix","name":"instfix","version":"1.0.0","dir":")"));
    CHECK_THAT(state, ContainsSubstring(R"("origin":"installed","overridesInstalled":false})"));

    CHECK(call("__rp_packRemove('instfix')") == R"({"removed":"instfix"})");
    CHECK(call("__rp_packRemove('nothere')") == R"({"refused":"pack nothere is not installed"})");
    CHECK_THAT(call("__rp_packState()"), ContainsSubstring(R"({"id":"instfix","active":"1.0.0","remove":true})"));
}
```

  `dir`'s spelling in the answer is `displayPath(result.dir)`, which is the native form. On Linux that is the generic
  one the test builds; on Windows the test compares with `displayPath`, or uses `ContainsSubstring` on the parts around
  `dir`. Write it so it holds on both.

- [ ] **Step 2: Run it to see it fail.**
  Run: `cmake --build build --target retroplug-packs-test -j$(nproc) && build/bin/retroplug-packs-test
  "the install, remove and state hooks*"`.
  Expected: FAIL. `__rp_packInstall` is not defined, so the eval throws and `BareRuntime::eval`'s `REQUIRE_FALSE` fails.

- [ ] **Step 3: The hooks.** In `PackLoaderCore.cpp`:
  1. Include `"host/packs/PackInstall.hpp"`, `"host/packs/PackState.hpp"` and `"host/packs/PackDirs.hpp"`.
  2. After `packLoadNow`, add the three hooks:

```cpp
// The C string `arg` as a path, which every hook takes as UTF-8.
std::filesystem::path utf8Path(const char* arg) {
    return std::filesystem::path(std::u8string(reinterpret_cast<const char8_t*>(arg)));
}

// A hook's body run with every C++ exception answered as a refusal: none may unwind through QuickJS's C frames.
template <class Body>
JSValue answer(JSContext* ctx, const char* arg, const char* what, Body&& body) {
    std::string out;
    try {
        out = body();
    } catch (const std::exception& e) {
        out = "{\"refused\":" + jsonString(std::string(what) + " failed: " + e.what()) + "}";
    } catch (...) {
        out = "{\"refused\":" + jsonString(std::string(what) + " failed") + "}";
    }
    if (arg) JS_FreeCString(ctx, arg);
    return JS_NewStringLen(ctx, out.data(), out.size());
}

// docs/downloadable-packs-m4a-design.md section 3: the archive `file` installed into this process's data root
// (host/packs/PackInstall), and on a Now install loaded into the table as an installed pack; answered as JSON,
// {"id","version","dir","takesEffect":"now","load":{"loaded":id}|{"refused":reason}},
// {"id","version","dir","takesEffect":"restart","loadedVersion"?} or {"refused": reason}.
JSValue packInstall(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    packs::PackTable* table = g_table.load();
    if (!table || argc < 1) return JS_ThrowTypeError(ctx, "__rp_packInstall(file) takes a .rppack file");
    const char* file = JS_ToCString(ctx, argv[0]);
    if (!file) return JS_EXCEPTION;
    return answer(ctx, file, "the install", [&] {
        std::string why;
        const auto result = packs::installPack(packs::defaultPackRoots(), utf8Path(file), *table, &why);
        if (!result) return "{\"refused\":" + jsonString(why) + "}";
        std::string out = "{\"id\":" + jsonString(result->id) + ",\"version\":" + jsonString(result->version) +
                          ",\"dir\":" + jsonString(packs::displayPath(result->dir));
        if (result->effect == packs::InstallResult::Effect::Now) {
            const packs::PackLoad load = packs::loadInstalledNow(*table, *result);
            if (!load) std::fprintf(stderr, "[packs] %s\n", load.error.c_str());
            out += ",\"takesEffect\":\"now\",\"load\":" +
                   (load ? "{\"loaded\":" + jsonString(result->id) + "}" : "{\"refused\":" + jsonString(load.error) + "}");
        } else {
            out += ",\"takesEffect\":\"restart\"";
            if (!result->loadedVersion.empty()) out += ",\"loadedVersion\":" + jsonString(result->loadedVersion);
        }
        return out + "}";
    });
}

// `id` removed at the next launch: {"removed": id} or {"refused": reason}.
JSValue packRemove(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    packs::PackTable* table = g_table.load();
    if (!table || argc < 1) return JS_ThrowTypeError(ctx, "__rp_packRemove(id) takes a pack id");
    const char* id = JS_ToCString(ctx, argv[0]);
    if (!id) return JS_EXCEPTION;
    return answer(ctx, id, "the remove", [&] {
        std::string why;
        if (!packs::removePack(packs::defaultPackRoots(), id, *table, &why))
            return "{\"refused\":" + jsonString(why) + "}";
        return "{\"removed\":" + jsonString(id) + "}";
    });
}

// What Settings > Packs and `pack list` read: state.json's entries ("installed"), every pack the table loaded
// ("loaded", native-only ones included, which __rp_packList leaves out), and a state.json that does not read
// ("refused").
JSValue packState(JSContext* ctx, JSValueConst, int, JSValueConst*) {
    packs::PackTable* table = g_table.load();
    return answer(ctx, nullptr, "reading the pack state", [&] {
        std::string installed, loaded, refused;
        std::string why;
        if (const auto state = packs::readPackState(packs::defaultPackRoots().data, &why)) {
            for (const packs::InstalledPack& p : state->packs)
                installed += std::string(installed.empty() ? "" : ",") + "{\"id\":" + jsonString(p.id) +
                             ",\"active\":" + jsonString(p.active) +
                             (p.pending.empty() ? "" : ",\"pending\":" + jsonString(p.pending)) +
                             (p.remove ? ",\"remove\":true" : "") + "}";
        } else {
            refused = ",\"refused\":" + jsonString(why);
        }
        if (table)
            for (const packs::LoadedPack* p : table->loadedFrom(0))
                loaded += std::string(loaded.empty() ? "" : ",") + "{\"id\":" + jsonString(p->manifest.id) +
                          ",\"name\":" + jsonString(p->manifest.name) + ",\"version\":" +
                          jsonString(p->manifest.version) + ",\"dir\":" + jsonString(packs::displayPath(p->dir)) +
                          ",\"origin\":\"" +
                          (p->origin == packs::PackOrigin::Installed ? "installed" : "development") +
                          "\",\"overridesInstalled\":" + (p->overridesInstalled ? "true" : "false") + "}";
        return "{\"installed\":[" + installed + "],\"loaded\":[" + loaded + "]" + refused + "}";
    });
}
```

  3. In `installGlobals`, inside `if (refusals)`, add:

```cpp
            JS_DefinePropertyValueStr(ctx, global, "__rp_packInstall",
                                      JS_NewCFunction(ctx, packInstall, "__rp_packInstall", 1), 0);
            JS_DefinePropertyValueStr(ctx, global, "__rp_packRemove",
                                      JS_NewCFunction(ctx, packRemove, "__rp_packRemove", 1), 0);
            JS_DefinePropertyValueStr(ctx, global, "__rp_packState",
                                      JS_NewCFunction(ctx, packState, "__rp_packState", 0), 0);
```

  4. Update the two comments that list the `refusals` globals (`installGlobals`, and `installPackGlobals` /
     `installBarePackLoader` in `PackLoaderCore.hpp`) to name the three new hooks. A render's bare runtime still has
     none of them.

  `packLoadNow` may switch to `answer` and `utf8Path` too. Keep that change, or leave it, as the reviewer prefers; its
  answers must stay byte for byte.

- [ ] **Step 4: Run it and see it pass.**
  Run: `cmake --build build --target retroplug-packs-test retroplug-classid-test -j$(nproc) &&
  build/bin/retroplug-packs-test "[packs-install]" && build/bin/retroplug-classid-test "[pack-modules]"`.
  Expected: PASS. The `[pack-modules]` cases hold the existing hooks' answers.

- [ ] **Step 5: Commit.**

```bash
git add packages/native/src/host/js/PackLoaderCore.cpp packages/native/src/host/js/PackLoaderCore.hpp packages/native/test/packs/PackInstall.test.cpp
git commit -m "packs: the install, remove and state hooks on every txiki host"
```

---

### Task 6: The TS surface: `installPack`, `removePack`, `packListing`, and `finishLiveLoad`

**Files:**
- Modify: `packages/retroplug/src/packs/loadPackNow.ts`
- Create: `packages/retroplug/src/packs/installPack.ts`, `packages/retroplug/src/packs/packListing.ts`
- Create: `packages/retroplug/test/packs/install-pack.test.ts`, `packages/retroplug/test/packs/pack-listing.test.ts`

- [ ] **Step 1: Write the failing tests.**
  1. Create `test/packs/install-pack.test.ts`:

```ts
// Installing and removing a pack from TS (docs/downloadable-packs-m4a-design.md section 3): the native hook installs and,
// for a pack taking effect now, loads natively; this module set's loader then loads its halves, as a live load does.
import { test, expect } from "@retroplug/testing";
import { installPack, removePack } from "../../src/packs/installPack";
import { packStatus } from "../../src/packs/loadPacks";
import { subscribePackStatus } from "../../src/packs/refusals";
import type { PackInfo } from "../../src/packs/packHost";

const g = globalThis as Record<string, unknown>;

const dataPack = (id: string): PackInfo => ({
  id,
  version: "1.0.0",
  halves: ["protocol"],
  provides: { platforms: [], nodeTypes: [], roles: [] },
  requires: { packs: [], platforms: [] },
  protocol: { nodes: [], roles: {}, descriptors: {} },
});

test("a host with no installer answers so", async () => {
  expect(await installPack("/tmp/x.rppack")).toEqual({ refused: "this host installs no pack" });
  expect(removePack("x")).toEqual({ refused: "this host removes no pack" });
});

test("a refused archive answers the refusal", async () => {
  g.__rp_packInstall = () => JSON.stringify({ refused: "x.rppack has no pack.json at its root" });
  expect(await installPack("/tmp/x.rppack")).toEqual({ refused: "x.rppack has no pack.json at its root" });
  delete g.__rp_packInstall;
});

test("an install over a loaded pack waits for the next launch, and the status listeners hear of it", async () => {
  const native = { id: "ip-a", version: "1.0.1", dir: "/p/ip-a/1.0.1", takesEffect: "restart", loadedVersion: "1.0.0" };
  g.__rp_packInstall = () => JSON.stringify(native);
  let told = 0;
  const off = subscribePackStatus(() => told++);
  expect(await installPack("/tmp/ip-a.rppack")).toEqual(native);
  expect(told).toBe(1);
  off();
  delete g.__rp_packInstall;
});

test("an install taking effect now loads the pack's halves in this module set", async () => {
  g.__rp_packInstall = () =>
    JSON.stringify({ id: "ip-b", version: "1.0.0", dir: "/p/ip-b/1.0.0", takesEffect: "now", load: { loaded: "ip-b" } });
  g.__rp_packList = () => JSON.stringify([dataPack("ip-b")]);
  const answer = await installPack("/tmp/ip-b.rppack", { protocol: () => [] });
  expect(answer).toEqual({ id: "ip-b", version: "1.0.0", dir: "/p/ip-b/1.0.0", takesEffect: "now", load: { loaded: "ip-b" } });
  expect(packStatus().loaded["ip-b"]).toEqual(["protocol"]);
  delete g.__rp_packInstall;
  delete g.__rp_packList;
});

test("an install whose native load is refused stays installed and answers the load's refusal", async () => {
  g.__rp_packInstall = () =>
    JSON.stringify({ id: "ip-c", version: "1.0.0", dir: "/p/ip-c/1.0.0", takesEffect: "now",
      load: { refused: "pack ip-c has no library for linux-x64" } });
  let told = 0;
  const off = subscribePackStatus(() => told++);
  const answer = await installPack("/tmp/ip-c.rppack");
  expect(answer).toEqual({ id: "ip-c", version: "1.0.0", dir: "/p/ip-c/1.0.0", takesEffect: "now",
    load: { refused: "pack ip-c has no library for linux-x64" } });
  expect(told).toBe(1);
  off();
  delete g.__rp_packInstall;
});

test("a remove answers the hook's answer and tells the status listeners", () => {
  g.__rp_packRemove = (id: string) => JSON.stringify({ removed: id });
  let told = 0;
  const off = subscribePackStatus(() => told++);
  expect(removePack("ip-a")).toEqual({ removed: "ip-a" });
  expect(told).toBe(1);
  g.__rp_packRemove = () => JSON.stringify({ refused: "pack zz is not installed" });
  expect(removePack("zz")).toEqual({ refused: "pack zz is not installed" });
  expect(told).toBe(1);
  off();
  delete g.__rp_packRemove;
});
```

  2. Create `test/packs/pack-listing.test.ts`:

```ts
// The rows `pack list` prints and Settings > Packs draws (docs/downloadable-packs-m4a-design.md section 3): one per pack
// id, loaded ones first in load order, then installed ones this process did not load, then refused development folders.
import { test, expect } from "@retroplug/testing";
import { listingOf, packListing } from "../../src/packs/packListing";

const loaded = (id: string, origin: "installed" | "development", extra: Record<string, unknown> = {}) => ({
  id, name: id.toUpperCase(), version: "1.0.0", dir: `/p/${id}/1.0.0`, origin, overridesInstalled: false, ...extra,
});

test("a loaded pack is loaded, with its pending version or its removal", () => {
  const rows = listingOf(
    { installed: [{ id: "a", active: "1.0.0", pending: "1.1.0" }, { id: "b", active: "1.0.0", remove: true }],
      loaded: [loaded("a", "installed"), loaded("b", "installed")] },
    new Map(), {}, {},
  );
  expect(rows).toEqual([
    { id: "a", name: "A", version: "1.0.0", origin: "installed", status: "loaded", pending: "1.1.0" },
    { id: "b", name: "B", version: "1.0.0", origin: "installed", status: "loaded", remove: true },
  ]);
});

test("a pack TS or an Engine refused is refused with that reason; a development override says so", () => {
  const rows = listingOf(
    { installed: [{ id: "a", active: "1.0.0" }],
      loaded: [loaded("a", "development", { overridesInstalled: true }), loaded("c", "development")] },
    new Map(), { a: "its app half threw" }, { c: "its kinds half did not run" },
  );
  expect(rows).toEqual([
    { id: "a", name: "A", version: "1.0.0", origin: "development", status: "refused", reason: "its app half threw",
      overridesInstalled: true },
    { id: "c", name: "C", version: "1.0.0", origin: "development", status: "refused",
      reason: "its kinds half did not run" },
  ]);
});

test("an installed pack this process did not load is refused natively or not loaded", () => {
  const rows = listingOf(
    { installed: [{ id: "old", active: "0.9.0" }, { id: "later", active: "2.0.0" }], loaded: [] },
    new Map([["old", { id: "old", reason: "pack old is built for API level 2", version: "0.9.0", needsUpdate: true }]]),
    {}, {},
  );
  expect(rows).toEqual([
    { id: "old", version: "0.9.0", origin: "installed", status: "refused", reason: "pack old is built for API level 2",
      needsUpdate: true },
    { id: "later", version: "2.0.0", origin: "installed", status: "not loaded" },
  ]);
});

test("a refused development folder is a row; a refusal that names no pack, or a loaded id's, is not", () => {
  const rows = listingOf(
    { installed: [], loaded: [loaded("a", "development")] },
    new Map([
      ["dev", { id: "dev", reason: "pack dev has no library", version: "1.0.0" }],
      ["state.json", { id: "state.json", reason: "state.json: newer" }],
      ["a", { id: "a", reason: "a second folder of a is refused" }],
    ]),
    {}, {},
  );
  expect(rows.map((r) => [r.id, r.status])).toEqual([["a", "loaded"], ["dev", "refused"]]);
  expect(rows[1]).toEqual({ id: "dev", version: "1.0.0", origin: "development", status: "refused",
    reason: "pack dev has no library" });
});

test("a host with no state hook lists nothing; an unreadable state.json is reported beside the rows", () => {
  expect(packListing()).toEqual({ rows: [] });
  const g = globalThis as Record<string, unknown>;
  g.__rp_packState = () => JSON.stringify({ installed: [], loaded: [], refused: "state.json: version 9 is newer" });
  expect(packListing()).toEqual({ rows: [], state: "state.json: version 9 is newer" });
  delete g.__rp_packState;
});
```

- [ ] **Step 2: Run them to see them fail.**
  Run: `cd packages/retroplug && node scripts/run-tests.mjs packs/install-pack && node scripts/run-tests.mjs
  packs/pack-listing`.
  Expected: FAIL (the modules do not exist).

- [ ] **Step 3: Split `loadPackNow`.** In `src/packs/loadPackNow.ts`:
  1. Keep the header comment, and add one sentence: the install's hook loads natively itself, as an installed pack, and
     hands its answer to `finishLiveLoad`.
  2. Replace the function body with:

```ts
export async function loadPackNow(
  dir: string,
  builders?: Partial<Record<HalfKind, HalfBuilder>>,
): Promise<LoadPackNowResult> {
  const hook = (globalThis as LiveLoadHook).__rp_packLoadNow;
  if (!hook) return { refused: "this host loads no pack live" };
  let answer: LoadPackNowResult;
  try {
    answer = JSON.parse(hook(dir)) as LoadPackNowResult;
  } catch (e) {
    return { refused: `the host's live load failed: ${e instanceof Error ? e.message : String(e)}` };
  }
  return finishLiveLoad(answer, builders);
}

/** What a live load does once native answered (loadPackNow's hook, or an install's, which loads the folder natively as
 *  an installed pack): a refusal moves the status; a load runs this module set's loader with the builders it has
 *  loaded with, and answers loaded only once TS took the pack too. Never rejects. */
export async function finishLiveLoad(
  answer: LoadPackNowResult,
  builders?: Partial<Record<HalfKind, HalfBuilder>>,
): Promise<LoadPackNowResult> {
  if ("refused" in answer) {
    packStatusChanged();
    return answer;
  }
  const halvesBefore = packStatus().loaded[answer.loaded]?.length ?? 0;
  forgetRefused(answer.loaded);
  await loadPacks(nativePackHost(), builders ?? loadedBuilders() ?? APP_BUILDERS);
  // A load that committed a half has scheduled the re-resolve through the registry's commit; one that committed
  // nothing (the folder was already loaded, or TS refused the pack again) moves only the status.
  const status = packStatus();
  // Forgotten just above, so a refusal now is this attempt's.
  const refusedNow = status.refused[answer.loaded];
  if (refusedNow !== undefined || (status.loaded[answer.loaded]?.length ?? 0) === halvesBefore) packStatusChanged();
  return refusedNow !== undefined ? { refused: refusedNow } : answer;
}
```

- [ ] **Step 4: Create `src/packs/installPack.ts`.**

```ts
// Installing and removing packs (docs/downloadable-packs-m4a-design.md sections 2 and 3): `pack install` and
// `pack remove`, and Settings > Packs (M4b). Native checks and unpacks the archive and records it in state.json
// (__rp_packInstall, host/packs/PackInstall); a pack this process has not loaded takes effect now, native loading the
// folder as an installed pack and this module set's loader then loading its halves (finishLiveLoad). One this process
// has loaded takes effect at the next launch: native code is never unloaded, and a context caches a pack's halves by
// name. A pack that installs and is then refused at its load stays installed, and the answer carries the load's refusal.
import { finishLiveLoad, type LoadPackNowResult } from "./loadPackNow";
import type { HalfBuilder } from "./loadPacks";
import type { HalfKind } from "./packHost";
import { packStatusChanged } from "./refusals";

interface Installed {
  readonly id: string;
  readonly version: string;
  /** The version folder it was unpacked into. */
  readonly dir: string;
}

export type InstallPackResult =
  | { readonly refused: string }
  | (Installed & { readonly takesEffect: "now"; readonly load: LoadPackNowResult })
  | (Installed & { readonly takesEffect: "restart"; readonly loadedVersion?: string });

export type RemovePackResult = { readonly removed: string } | { readonly refused: string };

interface InstallHooks {
  __rp_packInstall?: (file: string) => string;
  __rp_packRemove?: (id: string) => string;
}

const hooks = (): InstallHooks => globalThis as InstallHooks;
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Install the `.rppack` at `file`. Never rejects: a refusal is the answer. `builders` as loadPackNow's. */
export async function installPack(
  file: string,
  builders?: Partial<Record<HalfKind, HalfBuilder>>,
): Promise<InstallPackResult> {
  const hook = hooks().__rp_packInstall;
  if (!hook) return { refused: "this host installs no pack" };
  let answer: InstallPackResult;
  try {
    answer = JSON.parse(hook(file)) as InstallPackResult;
  } catch (e) {
    return { refused: `the host's install failed: ${message(e)}` };
  }
  if ("refused" in answer) return answer;
  if (answer.takesEffect === "restart") {
    packStatusChanged();
    return answer;
  }
  return { ...answer, load: await finishLiveLoad(answer.load, builders) };
}

/** Remove `id` at the next launch. */
export function removePack(id: string): RemovePackResult {
  const hook = hooks().__rp_packRemove;
  if (!hook) return { refused: "this host removes no pack" };
  let answer: RemovePackResult;
  try {
    answer = JSON.parse(hook(id)) as RemovePackResult;
  } catch (e) {
    return { refused: `the host's remove failed: ${message(e)}` };
  }
  if ("removed" in answer) packStatusChanged();
  return answer;
}
```

- [ ] **Step 5: Create `src/packs/packListing.ts`.**

```ts
// The pack listing (docs/downloadable-packs-m4a-design.md section 3): one row per pack id, which `pack list` prints and
// Settings > Packs (M4b) draws. Read from the host's pack state (__rp_packState: state.json's entries and every pack the
// process's table loaded), the native table's refusals and this module set's TS and Engine refusals (packStatus). A pack
// refused once per context collapses to one row, since rows are keyed by id.
import { packStatus } from "./loadPacks";
import type { NativeRefusal } from "./refusals";

export interface InstalledEntry {
  readonly id: string;
  readonly active: string;
  readonly pending?: string;
  readonly remove?: boolean;
}

export interface LoadedEntry {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly dir: string;
  readonly origin: "installed" | "development";
  readonly overridesInstalled: boolean;
}

/** __rp_packState's answer. */
export interface NativePackState {
  readonly installed: readonly InstalledEntry[];
  readonly loaded: readonly LoadedEntry[];
  /** state.json did not read (corrupt, or a newer RetroPlug's). */
  readonly refused?: string;
}

export interface PackRow {
  readonly id: string;
  /** pack.json's name, for a pack this process loaded. */
  readonly name?: string;
  /** The version loaded; else the installed one; else the refused folder's. */
  readonly version?: string;
  readonly origin: "installed" | "development";
  readonly status: "loaded" | "refused" | "not loaded";
  readonly reason?: string;
  /** Refused for its API level. */
  readonly needsUpdate?: boolean;
  /** A development pack standing in for an installed one. */
  readonly overridesInstalled?: boolean;
  /** The version the next launch switches to. */
  readonly pending?: string;
  /** Removed at the next launch. */
  readonly remove?: boolean;
}

export interface PackListing {
  readonly rows: readonly PackRow[];
  /** Why state.json did not read, when it did not. */
  readonly state?: string;
}

const PACK_ID = /^[a-z][a-z0-9-]*$/;

/** The rows, pure. Loaded packs in load order, then installed packs this process did not load, then refused folders
 *  of no other row's id. `ts` and `engine` are this module set's refusals by id. */
export function listingOf(
  state: NativePackState,
  native: ReadonlyMap<string, NativeRefusal>,
  ts: Readonly<Record<string, string>>,
  engine: Readonly<Record<string, string>>,
): PackRow[] {
  const installed = new Map(state.installed.map((e) => [e.id, e]));
  const waiting = (id: string): Partial<PackRow> => {
    const e = installed.get(id);
    return { ...(e?.pending ? { pending: e.pending } : {}), ...(e?.remove ? { remove: true } : {}) };
  };
  const refusal = (r: NativeRefusal): Partial<PackRow> => ({
    status: "refused",
    reason: r.reason,
    ...(r.needsUpdate ? { needsUpdate: true } : {}),
  });
  const rows: PackRow[] = [];
  const seen = new Set<string>();
  for (const p of state.loaded) {
    const reason = ts[p.id] ?? engine[p.id];
    rows.push({
      id: p.id,
      name: p.name,
      version: p.version,
      origin: p.origin,
      status: reason === undefined ? "loaded" : "refused",
      ...(reason !== undefined ? { reason } : {}),
      ...(p.overridesInstalled ? { overridesInstalled: true } : {}),
      ...waiting(p.id),
    });
    seen.add(p.id);
  }
  for (const e of state.installed) {
    if (seen.has(e.id)) continue;
    const r = native.get(e.id);
    rows.push({ id: e.id, version: e.active, origin: "installed", status: "not loaded", ...(r ? refusal(r) : {}),
      ...waiting(e.id) } as PackRow);
    seen.add(e.id);
  }
  for (const [id, r] of native) {
    if (seen.has(id) || !PACK_ID.test(id)) continue;
    rows.push({ id, ...(r.version ? { version: r.version } : {}), origin: "development", ...refusal(r) } as PackRow);
    seen.add(id);
  }
  return rows;
}

interface StateHook {
  __rp_packState?: () => string;
}

/** This process's listing: the host's state and the refusals this module set has heard of. */
export function packListing(): PackListing {
  const hook = (globalThis as StateHook).__rp_packState;
  if (!hook) return { rows: [] };
  let state: NativePackState;
  try {
    state = JSON.parse(hook()) as NativePackState;
  } catch (e) {
    return { rows: [], state: `the host's pack state did not read: ${e instanceof Error ? e.message : String(e)}` };
  }
  const status = packStatus();
  const rows = listingOf(state, new Map(Object.entries(status.native)), status.refused, status.engine);
  return state.refused !== undefined ? { rows, state: state.refused } : { rows };
}
```

  The key order in each row object must match the tests' `toEqual`: check what `@retroplug/testing`'s `toEqual` does
  with key order (it may compare structurally). If it does not, keep the order the tests write: id, name, version,
  origin, status, reason, needsUpdate, overridesInstalled, pending, remove. The installed row's spread puts `status`
  before `reason`, as the test expects; restate the objects explicitly if a cast is needed.

- [ ] **Step 6: Run the tests and see them pass, with the M3 live-load cases.**
  Run: `cd packages/retroplug && node scripts/run-tests.mjs packs && pnpm typecheck`.
  Expected: PASS. `load-pack-now` passes unchanged.

- [ ] **Step 7: Commit.**

```bash
git add packages/retroplug/src/packs/loadPackNow.ts packages/retroplug/src/packs/installPack.ts packages/retroplug/src/packs/packListing.ts packages/retroplug/test/packs/install-pack.test.ts packages/retroplug/test/packs/pack-listing.test.ts
git commit -m "packs: installPack, removePack and the pack listing in TS, on the live load's TS half"
```

---

### Task 7: The `pack` CLI tool

**Files:**
- Create: `packages/retroplug/cli/sessions/pack.ts`, `packages/retroplug/test/cli/pack-tool.test.ts`
- Modify: `packages/retroplug/cli/tools.ts`, `packages/retroplug/cli/contributions/toolRegistries.ts`
- Modify: `packages/retroplug/test/cli/recorded-help.json`, `packages/retroplug/test/cli/recorded-index.json`

- [ ] **Step 1: Write the failing tests.** Create `test/cli/pack-tool.test.ts`:

```ts
// `retroplug-cli pack` (docs/downloadable-packs-m4a-design.md section 4): its arguments, its install lines and its
// listing table. The commands' runs against a real data root are tools/run-cli-ts-tests.sh's section 10.
import { test, expect } from "@retroplug/testing";
import { formatListing, installLines, parsePackArgs } from "../../cli/sessions/pack";

test("the verbs and their arguments", () => {
  expect(parsePackArgs(["install", "a.rppack"])).toEqual({ verb: "install", file: "a.rppack" });
  expect(parsePackArgs(["list"])).toEqual({ verb: "list", json: false });
  expect(parsePackArgs(["list", "--json"])).toEqual({ verb: "list", json: true });
  expect(parsePackArgs(["remove", "mesen"])).toEqual({ verb: "remove", id: "mesen" });
  expect(() => parsePackArgs([])).toThrow("pack: expected install <file.rppack>, list [--json] or remove <id>");
  expect(() => parsePackArgs(["install"])).toThrow("pack install: expected one .rppack file");
  expect(() => parsePackArgs(["remove"])).toThrow("pack remove: expected one pack id");
  expect(() => parsePackArgs(["list", "--yaml"])).toThrow("pack list: unknown option --yaml");
  expect(() => parsePackArgs(["frob"])).toThrow("pack: unknown verb frob");
});

test("an install's lines: loaded now, or waiting for the next launch", () => {
  expect(installLines({ id: "a", version: "1.0.0", dir: "/p", takesEffect: "now", load: { loaded: "a" } }))
    .toEqual(["a 1.0.0 installed", "loaded"]);
  expect(installLines({ id: "a", version: "1.0.1", dir: "/p", takesEffect: "restart", loadedVersion: "1.0.0" }))
    .toEqual(["a 1.0.1 installed", "takes effect at the next launch (1.0.0 is loaded)"]);
  expect(installLines({ id: "a", version: "1.0.1", dir: "/p", takesEffect: "restart" }))
    .toEqual(["a 1.0.1 installed", "takes effect at the next launch"]);
});

test("the listing table", () => {
  expect(formatListing({ rows: [] })).toBe("no packs");
  expect(formatListing({
    rows: [
      { id: "mesen", name: "Mesen", version: "0.1.0", origin: "installed", status: "loaded", pending: "0.2.0" },
      { id: "dev", version: "1.0.0", origin: "development", status: "refused", reason: "pack dev has no library" },
      { id: "gone", version: "2.0.0", origin: "installed", status: "loaded", remove: true },
    ],
    state: "state.json: newer",
  })).toBe([
    "id     version  origin       status",
    "mesen  0.1.0    installed    loaded   0.2.0 at the next launch",
    "dev    1.0.0    development  refused  pack dev has no library",
    "gone   2.0.0    installed    loaded   removed at the next launch",
    "warning: state.json: newer",
  ].join("\n"));
});
```

  The rule the table follows:
  - every column is padded to its widest cell, header included, and columns are joined by two spaces;
  - the note follows the status column after two more spaces;
  - trailing spaces are trimmed from every line.

- [ ] **Step 2: Run them to see them fail.**
  Run: `cd packages/retroplug && node scripts/run-tests.mjs cli/pack-tool`.
  Expected: FAIL (no module).

- [ ] **Step 3: Create `cli/sessions/pack.ts`.**

```ts
// `retroplug-cli pack` (docs/downloadable-packs-m4a-design.md section 4): install a .rppack, list the packs, remove one at
// the next launch. A shell tool: it runs in the dispatcher's own process, whose launch packs loaded first, so a pack this
// process has loaded (installed before, or on --pack) takes a new version at the next launch, which the output says.
import type { CliTool } from "../tools";
import { installPack, removePack, type InstallPackResult } from "../../src/packs/installPack";
import { packListing, type PackListing, type PackRow } from "../../src/packs/packListing";

export type PackArgs =
  | { readonly verb: "install"; readonly file: string }
  | { readonly verb: "list"; readonly json: boolean }
  | { readonly verb: "remove"; readonly id: string };

const USAGE = "pack: expected install <file.rppack>, list [--json] or remove <id>";

/** Parse `pack`'s arguments. Pure; a usage error throws. */
export function parsePackArgs(args: readonly string[]): PackArgs {
  const [verb, ...rest] = args;
  if (verb === undefined) throw new Error(USAGE);
  if (verb === "install") {
    if (rest.length !== 1) throw new Error("pack install: expected one .rppack file");
    return { verb, file: rest[0] };
  }
  if (verb === "remove") {
    if (rest.length !== 1) throw new Error("pack remove: expected one pack id");
    return { verb, id: rest[0] };
  }
  if (verb === "list") {
    for (const a of rest) if (a !== "--json") throw new Error(`pack list: unknown option ${a}`);
    return { verb, json: rest.includes("--json") };
  }
  throw new Error(`pack: unknown verb ${verb}`);
}

/** An install's lines, for an install that was not refused. A refused load is the caller's error. */
export function installLines(r: Exclude<InstallPackResult, { refused: string }>): string[] {
  const head = `${r.id} ${r.version} installed`;
  if (r.takesEffect === "now") return [head, "loaded"];
  return [head, `takes effect at the next launch${r.loadedVersion ? ` (${r.loadedVersion} is loaded)` : ""}`];
}

const noteOf = (row: PackRow): string => {
  const notes: string[] = [];
  if (row.status === "refused" && row.reason) notes.push(row.reason);
  if (row.overridesInstalled) notes.push("overrides the installed one");
  if (row.pending) notes.push(`${row.pending} at the next launch`);
  if (row.remove) notes.push("removed at the next launch");
  return notes.join("; ");
};

/** The listing as a table: id, version, origin, status, then a note. */
export function formatListing(listing: PackListing): string {
  const lines: string[] = [];
  if (listing.rows.length === 0) {
    lines.push("no packs");
  } else {
    const cells = [["id", "version", "origin", "status"],
      ...listing.rows.map((r) => [r.id, r.version ?? "-", r.origin, r.status])];
    const widths = cells[0].map((_, c) => Math.max(...cells.map((row) => row[c].length)));
    cells.forEach((row, i) => {
      const note = i === 0 ? "" : noteOf(listing.rows[i - 1]);
      lines.push(`${row.map((cell, c) => cell.padEnd(widths[c])).join("  ")}${note ? `  ${note}` : ""}`.trimEnd());
    });
  }
  if (listing.state !== undefined) lines.push(`warning: ${listing.state}`);
  return lines.join("\n");
}

const HELP = [
  "usage: retroplug-cli pack install <file.rppack>",
  "       retroplug-cli pack list [--json]",
  "       retroplug-cli pack remove <id>",
  "",
  "  install  check a .rppack whole, unpack it into the packs folder and load it now; a pack this process",
  "           has loaded already takes the new version at the next launch. The same version again is",
  "           refused: a fix ships as a new version.",
  "  list     every pack: its version, where it came from (installed, or a development folder from",
  "           --pack or RETROPLUG_PACK_PATH), whether it loaded or why not, and what the next launch changes",
  "  remove   remove an installed pack at the next launch",
  "",
  "  The packs folder is RETROPLUG_PACKS_DIR when set. --pack <dir> before the command loads a development",
  "  pack folder for this run.",
].join("\n");

export const packTool: CliTool = {
  name: "pack",
  summary: "install, list and remove packs (.rppack archives)",
  help: HELP,
  run: async (_session, args) => {
    const parsed = parsePackArgs(args);
    if (parsed.verb === "list") {
      const listing = packListing();
      console.log(parsed.json ? JSON.stringify(listing.rows, null, 2) : formatListing(listing));
      if (listing.state !== undefined && parsed.json) console.error(`warning: ${listing.state}`);
      return;
    }
    if (parsed.verb === "remove") {
      const r = removePack(parsed.id);
      if ("refused" in r) throw new Error(`pack remove: ${r.refused}`);
      console.log(`${r.removed} is removed at the next launch`);
      return;
    }
    const r = await installPack(parsed.file);
    if ("refused" in r) throw new Error(`pack install: ${r.refused}`);
    if (r.takesEffect === "now" && "refused" in r.load) {
      console.log(`${r.id} ${r.version} installed`);
      throw new Error(`pack install: ${r.id} ${r.version} is installed, and did not load: ${r.load.refused}`);
    }
    for (const line of installLines(r)) console.log(line);
  },
};
```

  `run`'s signature must match `CliTool<Session>`'s `run(session, args)`. Read `cli/sessions/grab-frame.ts`'s tool object
  and follow it. A run that returns a promise is awaited by `runSession`.

- [ ] **Step 4: Register it as a shell tool.**
  1. In `cli/tools.ts`:
     - import `packTool` from `./sessions/pack`;
     - add it to `SHELL_TOOLS` after `grabFrameTool`;
     - change "the shell's own five" to "the shell's own six" in the comments.
  2. In `cli/contributions/toolRegistries.ts`, `SHELL_TOOL_NAMES` becomes `["test", "run", "render",
     "analyze-capture", "grab-frame", "pack"]`, and its comment says "six".
  3. Add the `pack` entry to `test/cli/recorded-help.json` after `grab-frame`'s. Its `name`, `summary` and `help` are
     exactly the tool's (`help` is the `HELP` string with `\n` escapes).
  4. Add the row `  pack             install, list and remove packs (.rppack archives)` to `test/cli/recorded-index.json`,
     after the `grab-frame` row: two spaces, `pack` padded to 15, two spaces, the summary.

- [ ] **Step 5: Run the tests and see them pass.**
  Run: `cd packages/retroplug && node scripts/run-tests.mjs cli && node scripts/run-tests.mjs contributions/cli-live &&
  pnpm typecheck && pnpm check:boundaries`.
  Expected: PASS.

- [ ] **Step 6: Commit.**

```bash
git add packages/retroplug/cli/sessions/pack.ts packages/retroplug/cli/tools.ts packages/retroplug/cli/contributions/toolRegistries.ts packages/retroplug/test/cli/pack-tool.test.ts packages/retroplug/test/cli/recorded-help.json packages/retroplug/test/cli/recorded-index.json
git commit -m "cli: pack install, list and remove"
```

---

### Task 8: `--pack <dir>`, and the launch load's development folders

**Files:**
- Modify: `packages/native/src/host/packs/ProcessPacks.hpp`, `packages/native/src/host/packs/ProcessPacks.cpp`
- Modify: `packages/native/cli/main.cpp`

The tests for this task are Task 9's harness cases, which need the built binary. This task builds and runs a manual check.

- [ ] **Step 1: `ensureLaunchPacks(devDirs)`.**
  1. In `ProcessPacks.hpp`, include `<filesystem>` and `<vector>`, and change the declaration and its comment's last
     sentences:

```cpp
// The launch's load into processPacks(), once per process whoever asks first (every plugin instance's construction,
// the standalone's start, the CLI dispatcher's, the UI test harness's boot): the installed packs, `devDirs` (the CLI's
// --pack folders; Settings' Development packs are M4b's) and RETROPLUG_PACK_PATH's development folders
// (loadLaunchPacks), each refusal printed to stderr. Only the first call's `devDirs` are used. A test points
// RETROPLUG_PACKS_DIR at a scratch folder, so no test reads the user's packs.
void ensureLaunchPacks(const std::vector<std::filesystem::path>& devDirs = {});
```

  2. In `ProcessPacks.cpp`:

```cpp
void ensureLaunchPacks(const std::vector<std::filesystem::path>& devDirs) {
    static std::once_flag once;
    std::call_once(once, [&devDirs] {
        try {
            for (const PackRefusal& refusal : loadLaunchPacks(processPacks(), defaultPackRoots(), devDirs))
                std::fprintf(stderr, "[packs] %s\n", refusal.reason.c_str());
        } catch (const std::exception& e) {
            // Reported once and never thrown: this runs inside a plugin's constructor.
            std::fprintf(stderr, "[packs] the launch load failed: %s\n", e.what());
        }
    });
}
```

- [ ] **Step 2: `--pack` in the launcher.** In `cli/main.cpp`'s anonymous namespace, add:

```cpp
// The leading `--pack <dir>` pairs (docs/downloadable-packs-m4a-design.md section 4): development pack folders for this
// run, taken off the arguments before anything reads them. Only before the command or session file, so a tool's own
// arguments are never read as one. Each folder is made absolute, so a session child running elsewhere names the same one.
struct LaunchArgs {
    std::vector<char*>                 argv;      // argv[0] and everything after the pairs
    std::vector<std::filesystem::path> packDirs;
    std::string                        error;
};

LaunchArgs takePackArgs(int argc, char** argv) {
    LaunchArgs out;
    out.argv.push_back(argv[0]);
    int i = 1;
    while (i < argc && std::strcmp(argv[i], "--pack") == 0) {
        if (i + 1 >= argc) {
            out.error = "--pack needs a pack's version folder";
            return out;
        }
        std::error_code ec;
        const std::filesystem::path dir = std::filesystem::absolute(argv[i + 1], ec);
        out.packDirs.push_back(ec ? std::filesystem::path(argv[i + 1]) : dir);
        i += 2;
    }
    for (; i < argc; ++i) out.argv.push_back(argv[i]);
    return out;
}

// `dirs` put at the front of RETROPLUG_PACK_PATH, so the session children the dispatcher starts (they inherit the
// environment, cli/childSession.ts) load the same development packs. The launch load reads them twice, from devDirs and
// from the variable, and discovery counts the same folder once.
void prependPackPath(const std::vector<std::filesystem::path>& dirs) {
    if (dirs.empty()) return;
#if defined(_WIN32)
    const char separator = ';';
#else
    const char separator = ':';
#endif
    std::string value;
    for (const auto& dir : dirs) value += (value.empty() ? "" : std::string(1, separator)) + dir.string();
    if (const char* old = std::getenv("RETROPLUG_PACK_PATH"); old && *old) value += separator + std::string(old);
#if defined(_WIN32)
    _putenv_s("RETROPLUG_PACK_PATH", value.c_str());
#else
    setenv("RETROPLUG_PACK_PATH", value.c_str(), 1);
#endif
}
```

  Check the includes: `<cstring>`, `<cstdlib>`, `<filesystem>`, `<string>` and `<vector>`. `dir.string()` on Windows
  converts through the ANSI code page, as `argv` came in. Then at the top of `main`, before `runFile`:

```cpp
    const LaunchArgs launch = takePackArgs(argc, argv);
    if (!launch.error.empty()) {
        std::fprintf(stderr, "retroplug-cli: %s\n", launch.error.c_str());
        return 2;
    }
    prependPackPath(launch.packDirs);  // before the runtime starts, so its environment and its children's carry them
    argc = static_cast<int>(launch.argv.size());
    argv = const_cast<char**>(launch.argv.data());
```

  Then call `rp::host::packs::ensureLaunchPacks(launch.packDirs);` at line 198. `argv` is reassigned after the strip,
  so `runFile`, `argStart` and the `args` loop read the stripped vector. `launch.argv` must outlive every use of `argv`;
  it is a local of `main`, so it does. If reassigning `argv` reads badly, introduce `int ac` / `char** av` and use them
  below; either is fine.

- [ ] **Step 3: Build and check by hand.**
  Run: `cmake --build build --target retroplug-cli retroplug-ts-fixture-packs -j$(nproc) &&
  RETROPLUG_PACKS_DIR=$(mktemp -d) build/bin/retroplug-cli --pack build/packs/tsfix/1.0.0 --help | grep tsfix-hello;
  build/bin/retroplug-cli --pack; echo "exit $?"`.
  Expected: the index lists `tsfix-hello`; the bare `--pack` prints `retroplug-cli: --pack needs a pack's version folder`
  and `exit 2`.

- [ ] **Step 4: Commit.**

```bash
git add packages/native/src/host/packs/ProcessPacks.hpp packages/native/src/host/packs/ProcessPacks.cpp packages/native/cli/main.cpp
git commit -m "cli: --pack loads a development pack folder for a run and its session children"
```

---

### Task 9: The CLI harness: installing, listing, removing, `--pack`, and the pack mode on installed packs

**Files:**
- Modify: `tools/run-cli-ts-tests.sh`

- [ ] **Step 1: Section 10.** Before the final `echo` / `PASS` block, add:

```bash
# 10. Installing packs (docs/downloadable-packs-m4a-plan.md): the TS fixture pack's archive installed into a scratch data
#     root and loaded, a second version waiting for the next launch, a remove, a refused archive leaving nothing, and
#     --pack loading a development folder, standing in for an installed one and reaching a session child. The archives
#     are made here with retroplug_pack()'s own script, at the versions the cases need.
AR="$TMP/archives"
mkdir -p "$AR"
mkpack() { cmake -DDIR="$1" -DOUT="$2" -P "$REPO/cmake/pack-archive.cmake" >/dev/null; } # mkpack <folder> <file>
retag() { # retag <from folder> <to folder> <version>: a copy at another version
	rm -rf "$2"
	mkdir -p "$(dirname "$2")"
	cp -R "$1" "$2"
	sed -i.bak "s/\"version\": *\"1\.0\.0\"/\"version\": \"$3\"/" "$2/pack.json" && rm -f "$2/pack.json.bak"
}
mkpack "$PACKS/tsfix/1.0.0" "$AR/tsfix-1.0.0.rppack"
retag "$PACKS/tsfix/1.0.0" "$TMP/tsfix-next/1.0.1" 1.0.1
mkpack "$TMP/tsfix-next/1.0.1" "$AR/tsfix-1.0.1.rppack"
PK="$TMP/pk"
pk() { RETROPLUG_PACKS_DIR="$PK" RETROPLUG_PACK_PATH="" "$CLI" "$@"; } # a command on the scratch root, no dev packs

pk pack install "$AR/tsfix-1.0.0.rppack" >"$TMP/pk-1.out" 2>"$TMP/pk-1.err"
check "pack install: a fresh archive exits 0" 0 $?
contains_line "pack install: ...names the pack and its version" "$TMP/pk-1.out" "tsfix 1.0.0 installed"
contains_line "pack install: ...and loads it now" "$TMP/pk-1.out" "loaded"
[ -f "$PK/tsfix/1.0.0/pack.json" ] && echo "ok   - pack install: the version folder is in place" ||
	{ echo "FAIL - pack install: no $PK/tsfix/1.0.0/pack.json"; fails=$((fails + 1)); }
pk pack list --json >"$TMP/pk-list-1.json" 2>/dev/null
check "pack list --json exits 0" 0 $?
contains "pack list: ...the installed pack is loaded" "$TMP/pk-list-1.json" '"status": "loaded"'
contains "pack list: ...from the data root" "$TMP/pk-list-1.json" '"origin": "installed"'
pk tsfix-hello >"$TMP/pk-hello.out" 2>/dev/null
check "pack install: the installed pack's tool runs at the next launch" 0 $?
contains "pack install: ...the tool's output" "$TMP/pk-hello.out" "hello from the ts fixture pack"

# The install's own process loaded 1.0.0 at its launch, so 1.0.1 waits; the next command's launch settles, and loads it.
pk pack install "$AR/tsfix-1.0.1.rppack" >"$TMP/pk-2.out" 2>"$TMP/pk-2.err"
check "pack install: a second version exits 0" 0 $?
contains_line "pack install: ...it waits for the next launch, naming the loaded one" "$TMP/pk-2.out" \
	"takes effect at the next launch (1.0.0 is loaded)"
pk pack list --json >"$TMP/pk-list-2.json" 2>/dev/null
contains "pack list: the next launch loads 1.0.1" "$TMP/pk-list-2.json" '"version": "1.0.1"'
absent "pack list: ...with nothing pending" "$TMP/pk-list-2.json" '"pending"'
[ ! -e "$PK/tsfix/1.0.0" ] && echo "ok   - pack install: ...and its settle deleted 1.0.0" ||
	{ echo "FAIL - pack install: $PK/tsfix/1.0.0 is still there"; fails=$((fails + 1)); }
pk pack install "$AR/tsfix-1.0.1.rppack" >/dev/null 2>"$TMP/pk-again.err"
check "pack install: the same version again exits 1" 1 $?
contains "pack install: ...a fix ships as a new version" "$TMP/pk-again.err" "a fix ships as a new version"

pk pack remove tsfix >"$TMP/pk-rm.out" 2>&1
check "pack remove exits 0" 0 $?
contains_line "pack remove: ...at the next launch" "$TMP/pk-rm.out" "tsfix is removed at the next launch"
pk pack list --json >"$TMP/pk-list-3.json" 2>/dev/null
absent "pack list: the next launch has no tsfix" "$TMP/pk-list-3.json" '"tsfix"'
[ ! -e "$PK/tsfix" ] && echo "ok   - pack remove: the next launch deleted its folder" ||
	{ echo "FAIL - pack remove: $PK/tsfix is still there"; fails=$((fails + 1)); }
pk pack remove tsfix >/dev/null 2>"$TMP/pk-rm-again.err"
check "pack remove: an id that is not installed exits 1" 1 $?
contains "pack remove: ...saying so" "$TMP/pk-rm-again.err" "pack tsfix is not installed"

mkdir -p "$TMP/nopackjson"
cp -R "$PACKS/tsfix/1.0.0/js" "$TMP/nopackjson/"
(cd "$TMP/nopackjson" && cmake -E tar cf "$AR/bad.rppack" --format=zip js)
pk pack install "$AR/bad.rppack" >/dev/null 2>"$TMP/pk-bad.err"
check "pack install: an archive with no pack.json exits 1" 1 $?
contains "pack install: ...naming what is missing" "$TMP/pk-bad.err" "has no pack.json at its root"
if compgen -G "$PK/*/.install-*" >/dev/null; then
	echo "FAIL - pack install: a refused archive left a staging folder"
	fails=$((fails + 1))
else
	echo "ok   - pack install: a refused archive left nothing behind"
fi

PD="$TMP/pd"
RETROPLUG_PACKS_DIR="$PD" RETROPLUG_PACK_PATH="$(packpath "")" "$CLI" --pack "$PACKS/tsfix/1.0.0" --help \
	>"$TMP/pd-help.out" 2>&1
check "--pack: --help exits 0" 0 $?
contains "--pack: the development pack's tool is in the index" "$TMP/pd-help.out" "tsfix-hello"
RETROPLUG_PACKS_DIR="$PD" RETROPLUG_PACK_PATH="$(packpath "")" "$CLI" pack install "$AR/tsfix-1.0.0.rppack" >/dev/null 2>&1
RETROPLUG_PACKS_DIR="$PD" RETROPLUG_PACK_PATH="$(packpath "")" "$CLI" --pack "$TMP/tsfix-next/1.0.1" pack list --json \
	>"$TMP/pd-list.json" 2>/dev/null
contains "--pack: a development folder stands in for the installed pack" "$TMP/pd-list.json" '"version": "1.0.1"'
contains "--pack: ...as a development pack" "$TMP/pd-list.json" '"origin": "development"'
contains "--pack: ...that overrides the installed one" "$TMP/pd-list.json" '"overridesInstalled": true'
SPK="$TMP/session-pack"
mkdir -p "$SPK/tests"
cp "$FIX/ts-harness-packs/tests/pack-role.test.ts" "$SPK/tests/"
RETROPLUG_PACK_PATH="$(packpath "")" RP_GB_ROM="$REPO/packages/mgb/rom/mGB.gb" \
	"$CLI" --pack "$PACKS/tsfix-render/1.0.0" test "$SPK/tests" >"$TMP/session-pack.out" 2>&1
check "--pack: a session child sees the development pack's role" 0 $?
contains "--pack: ...its construct hook ran in the child" "$TMP/session-pack.out" "tsfix-render: constructed"
"$CLI" --pack >/dev/null 2>"$TMP/pd-bare.err"
check "--pack with no folder exits 2" 2 $?
contains "--pack: ...saying what it needs" "$TMP/pd-bare.err" "--pack needs a pack's version folder"
```

  Every launch settles `state.json` before it loads, so a listing never shows a pending version or a removal the
  previous command recorded: the command after an install or a remove sees its effect done. A pending version and a
  removal are visible only in the process that recorded them, which the TS cases (Task 6) and the hook case (Task 5)
  cover. `pk` reads `$PK`, which holds only tsfix, so neither mode's Mesen and BlipToaster appear in its listings, and
  the `"version": "1.0.1"` needle can only be tsfix's.

- [ ] **Step 2: The pack mode installs its packs.**
  1. Replace the `BASE_PACKS` block near the top with:

```bash
# The pack mode's packs, installed from the archives retroplug_pack() writes (docs/downloadable-packs-m4a-plan.md) into
# the scratch data root below, Mesen first: BlipToaster's TS half requires the nes platform, and a live load in one
# process sees only what it has loaded. A run without one built stops here, naming it.
BASE_PACKS=""
PACK_ARCHIVES=()
if [ "$PACKS_MODE" = 1 ]; then
	for id in mesen bliptoaster; do
		ver="$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$REPO/packages/$id/pack.json" | head -1)"
		archive="$REPO/build/packs/$id-$ver.rppack"
		if [ ! -f "$archive" ]; then
			echo "error: the $id pack's archive is not built at $archive (pnpm test:cli-ts:packs builds it)" >&2
			exit 2
		fi
		PACK_ARCHIVES+=("$archive")
	done
fi
```

  2. After the `export RETROPLUG_PACKS_DIR=...` line (line 110), add:

```bash
for archive in "${PACK_ARCHIVES[@]}"; do
	if ! "$CLI" pack install "$archive" >"$TMP/pack-mode-install.out" 2>&1; then
		echo "error: the pack mode could not install $archive:" >&2
		sed 's/^/       | /' "$TMP/pack-mode-install.out" >&2
		exit 2
	fi
done
```

  `"${PACK_ARCHIVES[@]}"` on an empty array is an unbound-variable error under `set -u` in bash before 4.4. macOS's
  `/bin/bash` is 3.2, so guard it: `[ ${#PACK_ARCHIVES[@]} -eq 0 ] || for ...`.

  3. Update the `--packs` header comment: the CLI is `retroplug-cli-packs`, and the two packs are installed from their
     archives into the scratch data root, which every command reads.
  4. In section 9's pack-mode block, the "no pack" run becomes
     `RETROPLUG_PACKS_DIR="$TMP/no-packs" RETROPLUG_PACK_PATH="" "$CLI" --help`.

- [ ] **Step 3: Run both modes.**
  Run: `pnpm test:cli-ts 2>&1 | tail -40 && pnpm test:cli-ts:packs 2>&1 | tail -40`.
  Expected:
  - `PASS: retroplug-cli TypeScript harness` in both.
  - In the pack mode, the smsggdj render's size check passes, and on this machine (the golden's target) so does its
    hash. That is the render running on the installed Mesen pack.
  - A hash miss is a real change: stop and report it.
  - Save both logs as `.superpowers/m4a/cli-ts.log` and `.superpowers/m4a/cli-ts-packs.log`.

- [ ] **Step 4: Commit.**

```bash
git add tools/run-cli-ts-tests.sh
git commit -m "test: pack install, list, remove and --pack through the binary, and the pack mode on installed packs"
```

---

### Task 10: The plugin re-reads its latency in the editor's poll

**Files:**
- Create: `packages/native/plugin/LatencyReport.hpp`, `packages/native/test/plugin/LatencyReport.test.cpp`
- Modify: `packages/native/plugin/PluginDSP.cpp`, `packages/native/plugin/PluginShared.hpp`,
  `packages/native/plugin/PluginUI.cpp`, `packages/native/cmake/tests.cmake`

- [ ] **Step 1: Write the failing test.** Create `test/plugin/LatencyReport.test.cpp`:

```cpp
// The latency the plugin reports to its host (plugin/LatencyReport.hpp, docs/downloadable-packs-m4a-design.md section
// 5): the control plane's milliseconds as frames, and a report only when the frames moved, so the editor's idle poll can
// re-read it after a live load without telling the host of nothing.
#include <catch2/catch_test_macros.hpp>

#include "LatencyReport.hpp"

using rp::plugin::LatencyReport;
using rp::plugin::latencyFrames;

TEST_CASE("the control plane's milliseconds as frames at the sample rate", "[latency]") {
    CHECK(latencyFrames("", 48000.0) == 0);
    CHECK(latencyFrames("0", 48000.0) == 0);
    CHECK(latencyFrames("10", 48000.0) == 480);
    CHECK(latencyFrames("10.01", 44100.0) == 441);
    CHECK(latencyFrames("-5", 48000.0) == 0);
    CHECK(latencyFrames("nonsense", 48000.0) == 0);
    CHECK(latencyFrames("10", 0.0) == 0);
}

TEST_CASE("a report is made the first time and then only for a change", "[latency]") {
    LatencyReport report;
    CHECK(report.next(0) == std::optional<std::uint32_t>(0));
    CHECK_FALSE(report.next(0));
    CHECK(report.next(480) == std::optional<std::uint32_t>(480));
    CHECK_FALSE(report.next(480));
    CHECK(report.next(0) == std::optional<std::uint32_t>(0));
}
```

  In `cmake/tests.cmake`, add `test/plugin/LatencyReport.test.cpp` to `retroplug-plugin-test`'s SOURCES and
  `LatencyReport.hpp` to its INCLUDES comment.

- [ ] **Step 2: Run it to see it fail.**
  Run: `cmake --build build --target retroplug-plugin-test -j$(nproc)`.
  Expected: a compile error, because `LatencyReport.hpp` does not exist.

- [ ] **Step 3: Create `plugin/LatencyReport.hpp`.**

```cpp
#pragma once

#include <cstdint>
#include <cstdlib>
#include <optional>
#include <string>

// The latency the plugin reports to its host (PDC): the control plane's __rp_syncLatencyMs as frames, reported to DPF
// only when they moved. A load, an activation and the editor's idle poll (which re-reads it after a live load from the
// editor, docs/downloadable-packs-m4a-design.md section 5) all go through it.
namespace rp::plugin {

// `ms` (the control plane's answer: "" for none, or a decimal) as frames at `sampleRate`; 0 for a negative, an unreadable
// or an empty answer, or a rate that is not positive.
inline std::uint32_t latencyFrames(const std::string& ms, double sampleRate) {
    const double latMs = ms.empty() ? 0.0 : std::atof(ms.c_str());
    if (!(latMs > 0.0) || !(sampleRate > 0.0)) return 0;
    return static_cast<std::uint32_t>(latMs * sampleRate / 1000.0 + 0.5);
}

// The frames last reported: next() answers the frames to report, or nothing when they are the ones reported last (the
// first call always reports).
class LatencyReport {
public:
    std::optional<std::uint32_t> next(std::uint32_t frames) {
        if (reported_ && *reported_ == frames) return std::nullopt;
        reported_ = frames;
        return frames;
    }

private:
    std::optional<std::uint32_t> reported_;
};

}  // namespace rp::plugin
```

- [ ] **Step 4: Wire it.**
  1. In `PluginDSP.cpp`, include `"LatencyReport.hpp"`, add a member `rp::plugin::LatencyReport latency_;` beside
     `ccMapJson_`, and make `updateLatency`:

```cpp
    // Report the loaded project's compensable latency to the host (PDC). LSDj in a host-clocked sync mode locks a fixed
    // distance behind the DAW clock; the control plane returns that latency in ms, converted to frames at the live
    // sample rate. Called after each load, on activate (hosts read latency around activation) and from the editor's
    // idle poll (a live load from the editor reaches neither); setLatency runs only when the frames moved
    // (LatencyReport), and DPF forwards a change to the host where supported.
    void updateLatency() {
        const std::uint32_t frames =
            rp::plugin::latencyFrames(callGlobal("__rp_syncLatencyMs", nullptr), getSampleRate());
        if (const auto change = latency_.next(frames)) setLatency(*change);
    }
```

  2. In `PluginShared.hpp`, after `pollParameterMap`, add:

```cpp
    // The editor's idle poll's latency re-read (updateLatency): a pack loaded live from the editor can change the sync
    // latency without a load or an activation, which are the other places it is read. Main thread only.
    std::function<void()> pollLatency;
```

  3. In `PluginDSP.cpp`, beside `shared_.pollParameterMap = ...` (line 521), add
     `shared_.pollLatency = [this] { updateLatency(); };`.
  4. In `PluginUI.cpp` line 432, the poll becomes:

```cpp
            // Per-ROM DAW parameter names, and the sync latency beside them: a ROM loaded through the UI, or a pack
            // loaded live from the editor, changes what the plugin's CC slots mean and the latency it compensates
            // without ever passing through DPF's setState, so the editor is the only place that notices. Same low
            // cadence as the watcher: both polls are a no-op unless what they read moved.
            if ((++paramMapTick_ % 15) == 0 && sharedDsp_ != nullptr) {
                if (sharedDsp_->pollParameterMap) sharedDsp_->pollParameterMap();
                if (sharedDsp_->pollLatency) sharedDsp_->pollLatency();
            }
```

  Keep the comment's existing wording where it still holds; the one above is the target.

- [ ] **Step 5: Build and run.**
  Run: `cmake --build build --target retroplug-plugin-test retroplug -j$(nproc) && build/bin/retroplug-plugin-test
  "[latency]" && node packages/retroplug/scripts/run-plugin-tests.mjs`.
  Expected:
  - The plugin builds.
  - `[latency]` passes.
  - The plugin tiers pass as before.
  - The DAW-timing goldens (Reaper's `reaper:lsdj`, run by hand per spec/14) are not part of this check. The latency
    reported for a loaded LSDj project is unchanged, because the first report always goes out.

- [ ] **Step 6: Commit.**

```bash
git add packages/native/plugin/LatencyReport.hpp packages/native/plugin/PluginDSP.cpp packages/native/plugin/PluginShared.hpp packages/native/plugin/PluginUI.cpp packages/native/test/plugin/LatencyReport.test.cpp packages/native/cmake/tests.cmake
git commit -m "plugin: the editor's idle poll re-reads the sync latency, reported only when it moved"
```

---

### Task 11: Docs and verification

**Files:**
- Modify: `spec/02-native-host.md` (the packs section)
- Modify: `spec/06-build-test.md` (the pack build)
- Modify: `spec/09-cli-debugging.md` (the commands)
- Modify: `spec/12-dynamic-parameters.md` (the latency)
- Modify: `spec/07-remaining-work.md` (Downloadable packs, line 159)
- Modify: `docs/downloadable-packs-loading-design.md` (sections 1 and 4)
- Modify: `docs/downloadable-packs-m4a-plan.md` (this plan's last two sections)

- [ ] **Step 1: spec/02.** In the packs section:
  - **The `.rppack`:** a zip of a version folder, and the archive rules (`PackArchive`, `InstallLimits`).
  - **The installer:** the staging folder and its lock file, the one `state.lock` hold, Now and Restart (the loaded id,
    or a library opened), and the remove.
  - **The hooks:** `__rp_packInstall`, `__rp_packRemove` and `__rp_packState` beside the M3 hooks, on txiki hosts only.
  - **The launch load:** `ensureLaunchPacks(devDirs)`.

- [ ] **Step 2: spec/09, spec/06, spec/12.**
  - spec/09: the `pack` verbs and their output, the exit codes (a refusal 1; an installed pack whose load was refused
    also 1), and `--pack` (leading pairs, absolute, children inherit). Where it lists the SDK's live load (`loadPackNow`),
    say an installed pack uses the same TS half.
  - spec/06: the `retroplug-<package>-pack-archive` targets and `cmake/pack-archive.cmake`; `test:cli-ts:packs` installs
    the two archives and runs on installed packs; the harness's section 10.
  - spec/12: the latency is re-read in the editor's idle poll beside the parameter map, and reported only when the
    frames move.

- [ ] **Step 3: spec/07.** Edit the Downloadable packs entry:
  1. **"What is left of it is M4 ..."** becomes "what is left of it is M4b (Settings > Packs and its Development packs,
     which feed `ensureLaunchPacks`'s `devDirs`)". Add M4a to the done list, with a link to this plan.
  2. **Delete:**
     - The "For M4: the C++ caller of a live load ... must say so" sentence (built: the editor's poll re-reads the
       latency, and an install over a loaded pack says it takes effect at the next launch).
     - The CLI milestone's clause "a consumer repo cannot pin its pack set except through `RETROPLUG_PACKS_DIR` and
       `RETROPLUG_PACK_PATH` until M4's `--pack`". Replace it, if a part stays open, with what is left: `--pack` pins a
       run, and a repo-level pack list is not built.
     - M2c's clause "a pack refused in TS adds one `PackTable` refusal per context, which Settings > Packs (M4) must
       collapse to one". `packListing` keys by id; say so in one clause if Settings still needs it.
  3. **Rewrite:** M2d's "Settings > Packs (M4) does not show a pack refused only there" becomes "(M4b)".
  4. **Add** "Open from M4a", one sentence per design question from Step 5.

- [ ] **Step 4: The loading design.** Mark section 1 (the archive, the installer, `state.json`'s writers) and section 4
  (the CLI's `pack` and `--pack`) "Built (M4a)", with a link to this plan. Settings > Packs stays M4b's.

- [ ] **Step 5: The plan's own sections.** Fill in "After the reviews" (what each task's review changed, and where the
  code differs from this text) and "Design questions this plan found". The expected questions, to confirm or drop:
  - **Case folding is ASCII.** Two names a disk folds by Unicode rules (macOS, NTFS) are not caught.
  - **Concurrent installs (M5d).** The unpack runs before the hold, so another process's settle could remove an empty
    `<id>` folder between this install's mkdir and its staging folder. That install then fails cleanly.
  - **File modes are not restored**, so a pack shipping a helper executable would need its mode back.
  - **A `Now` install in a process holding another version unloaded** (the CLI's own process can't, since it loaded
    every installed pack) replaces `active` under a running process that loaded the old one. That process keeps its
    hold, and its next launch loads the new version.
  - **The CLI's `pack` boots a session** for a list, which a lighter route could skip.
  - **A load refused after an install exits 1** while the pack stays installed. Should `pack install` offer
    `--no-load`?
  - **The pack mode's install order** follows the TS platform requirement. Should a live load wait for a platform's
    pack, as a launch's ordering does?

- [ ] **Step 6: The verification.**
  1. Run:
     - `pnpm test`, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm check:docs`;
     - `pnpm test:native`, `pnpm test:native:packs`;
     - `pnpm test:ui`, `pnpm test:ui:packs`;
     - `pnpm test:plugin`;
     - `pnpm test:cli-ts`, `pnpm test:cli-ts:packs`;
     - `build/bin/retroplug-packs-test`.

     Save each log under `.superpowers/m4a/`. Expected: every one passes, except the known machine-local `app-cores`
     GBA case in the native tiers, as in M3.
  2. The parity, kit and render goldens are among those tiers. A byte that moved is a real change (AGENTS.md): stop and
     report it with both hashes rather than re-record.
  3. Run the parallel tip-verify, `env -u RETROPLUG_RESOURCES_DIR TV_SKIP_SDLCTL=1 .superpowers/verify/tip-verify-par.sh`,
     with its run directory at `.superpowers/verify/runs/m4a`, and compare it against `runs/m3`. Expected: additions
     only.

- [ ] **Step 7: Commit.**

```bash
git add spec/02-native-host.md spec/06-build-test.md spec/09-cli-debugging.md spec/12-dynamic-parameters.md spec/07-remaining-work.md docs/downloadable-packs-loading-design.md docs/downloadable-packs-m4a-plan.md
git commit -m "docs: M4a, .rppack archives, the installer, pack install / list / remove and --pack"
```

---

### Task 12: The CI gate

This needs the user's approval to push. Once approved:
1. Push `feature/modularize`.
2. Run `gh workflow run build.yml --ref feature/modularize`.
3. Read every job.

What the jobs exercise:
- **Linux.** The job builds the archive targets through `test:cli-ts:packs`, and runs both CLI harness modes with
  `RP_RENDER_GOLDEN_REQUIRE_TARGET=1`. The pack mode's smsggdj hash is the installed Mesen pack's render.
- **Windows.**
  - `PackArchive.cpp`, `PackInstall.cpp`, the hooks, the `--pack` strip and `LatencyReport.hpp` build under `/W4 /WX`;
    a warning there is fixed, not suppressed. Watch for the `char8_t` path conversions, the `size_t` / `uint32_t`
    narrowing in the zip helpers, and `_putenv_s`.
  - `retroplug-packs-test` runs through `test.bat` if the Windows job runs it.
- **macOS and linux-arm64.** The native changes build and their tiers pass.

## After the reviews

What each task's review changed, and where the code differs from this text. The commits are in parentheses.

- Task 1 (cc3f195df, 5596000c8): MinizReader's four new members first landed in MinizWriter, which compiled against the
  writer's own fields; Task 2's build caught it and moved them. A comment over 120 columns.
- Task 2 (859e373e2, 28e14ce46, e0feabd9d): the plan's test of a native half without its library had no
  provides.nodeTypes, which the manifest refuses first; fixed in the test. Review found, reproduced with crafted
  archives: the running total could wrap through a zip64 size near 2^64 and crash in extract (now checked before the
  add); an entry stated as 0 bytes skipped the inflate and the CRC (extract now always inflates); a name that is not
  UTF-8 would throw in MSVC's path conversion (badName refuses it); the Windows device list lacked com0, lpt0, the
  superscript com/lpt forms, conin$ and conout$; the halves, runtime and library lookups folded case (now exact). New
  cases for encrypted, method, FIFO, DOS-bit, control-character and trailing-space entries and a native pack that opens.
  A folder entry that states a size with no compressed bytes is refused by miniz itself; one whose record holds bytes
  reaches our own refusal, which has its own case.
- Task 3 (93293e356, f3c638c83): the staging name's serial starts at 0 in every process, so a crashed install's folder
  with a reused pid was merged into a later install; the installer now clears the name once it holds its lock. A refused
  remove created the data root and state.lock; it now updates only when state.json exists. Tests: a refused in-hold
  install leaves the root byte for byte, and the sweep spares a staging folder whose lock is held.
- Task 4 (e128607b0, a5cccd128): the archive test named its file by scanning, which a version bump on a dev box (old
  archives are never deleted) would break; it names <id>-<version>.rppack. Comments reflowed.
- Task 5 (df43a984e, 9d1e9b9ec): explicit std::string returns in the hooks; the test's expected dir is displayPath,
  escaped, so it holds on Windows. Header comments reflowed.
- Task 6 (b828bf9d6, 41da5faef): the listing's pack-id filter hid a development folder refused under its folder name;
  only state.json's pseudo-refusal is skipped now. Lookups read own keys (a pack named constructor read as refused). The
  as-casts are gone. New cases: packListing with a native refusal, and a hook that throws or answers non-JSON.
- Task 7 (312376d89, 13cd897c8): the generator still wrote "the shell's own five" into cli/generated/tools.ts; the
  shell-count tests (cli.test.ts, cli-live.test.ts) needed the sixth name, which the plan did not list.
- Task 8 (185705a39, 2a66a837a): prependPackPath's comment now says a working directory outside the ANSI code page fails
  the run with an error (absolute() adds it).
- Task 9 (abc362773, 75fdab52c): the listing after a remove must exit 0 and print exactly []; a refused archive's check
  compares the data root's listing before and after (the plan's staging check could not fail for that archive); the pack
  mode's labels say installed. A review run deleted the tracked tools/fixtures/.rp-test-build files, which were
  restored; a harness run leaves that folder as tracked content.
- Task 10 (97a4c2dd5, 9440d6d13): comments wrapped. The latency matches the old code at every caller; DPF's setLatency
  only stores the value and each wrapper diffs it, so skipping an equal store changes nothing a host reads.
- The implementers of Tasks 2, 7 and 10 wrote the tests and the code in one step, so those red steps were not seen; the
  reviews judged each test by reading it, and Task 2's and Task 3's follow-up tests were run against the old code.

## Design questions this plan found

The plan's own questions, each confirmed against the code:

- **Case folding is ASCII.** Two names a disk folds by Unicode rules (macOS, NTFS) are not caught.
- **Concurrent installs (M5d).** The unpack runs before the `state.lock` hold, so another process's settle could remove
  an empty `<id>` folder between this install's mkdir and its staging folder. That install then fails cleanly.
- **File modes are not restored**, so a pack shipping a helper executable would need its mode back.
- **A `Now` install replaces `active` under another running process** that loaded the old version (this process loaded
  none of the id; the CLI's own process loads every installed pack, so only a second process can be that other). That
  process keeps its hold, and its next launch loads the new version.
- **The CLI's `pack` boots a session** for a list, which a lighter route could skip.
- **A load refused after an install exits 1** while the pack stays installed. Should `pack install` offer `--no-load`?
- **The pack mode's install order** follows the TS platform requirement (Mesen first). Should a live load wait for a
  platform's pack, as a launch's ordering does?

Found by the reviews, beyond the plan's list:

- A development folder whose pack.json does not read is refused under its folder's last segment (often a version,
  "1.0.0"), so its listing row is named that; PackTable::refuse names a version folder by its parent. M4b's Development
  packs list wants the pack's id.
- A development pack overriding an installed one and refused natively shows on the installed row with the development
  folder's reason (NativeRefusal carries no folder).
- On Windows the module's PDB (and in Debug .ilk, .exp, .lib) likely sit beside the DLL and so go into the .rppack.
- removePack on a root whose state.json cannot be looked for answers "not installed" rather than the read error.
- If loadInstalledNow threw after a successful install, the hook would answer refused for an installed pack.
- finishLiveLoad's status.loaded[id] lookup reads inherited keys (M3 code), as the listing's did.
- A latency answer of "inf" or one huge enough overflows the frames cast (the old code did too).
- After a remove, a crashed install's `.install-*` staging folder and its lock file stay until a later install of the
  same id sweeps them; the launch's settle never does.
- `listingOf` hides an installed version that a Restart install recorded `active` (no earlier entry) while a development
  pack of that id is loaded without `overridesInstalled`: invisible in the CLI, but M4b's in-process Settings page would
  show it.
- No test refuses an id before its library opens (an API-level refusal, say) and then installs over it; the Now path for
  a refused id is covered only by a never-loaded one.

The milestone's open items are in [spec/07](../spec/07-remaining-work.md#downloadable-packs) under "Open from M4a".
