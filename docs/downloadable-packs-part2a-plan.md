# Downloadable packs part 2a: shipped binaries without Mesen. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No binary RetroPlug ships links Mesen. The standalone, the plugin formats, the CLI and `retroplug-sdl` get
the NES, GBA, SMS and GG from the Mesen pack, which the dev build stages beside every binary it makes. Every test tier
passes on those binaries with its parity, kit and render goldens unchanged byte for byte. Mesen's code stays in this
tree; part 2b moves it to its own repo.

**Architecture:**
- **Native.**
  - `PackDirs` answers the folder of the binary its code is linked into (`moduleDir`), and the version folders under
    `<that folder>/packs/<id>/<version>/` (`bundledPackDirs`). `RETROPLUG_NO_BUNDLED_PACKS=1` answers none.
  - A launch's discovery offers those folders after the explicit development folders, as development packs. A bundled
    folder gives way, with no refusal, to an id an explicit folder gave.
  - `RETROPLUG_PACKS_VERBOSE=1` prints each pack a launch loaded.
- **Products.**
  - A new `dev` list is today's `desktop` list. It is the reference the other lists are subsequences of, and the list
    the shell's own generated tree is made from, so the typecheck and the pure tier still see every package.
  - `desktop` and `plugin` drop `mesen`. A configure check refuses a shipped product that carries a package only `dev`
    lists.
  - `dev` products: the Node addon, the two Catch2 binaries that link Mesen through their product
    (`retroplug-audio-test`, `retroplug-engine-graph-test`), and `retroplug-render-host-test`.
- **The build.**
  - `retroplug-dev-packs` (in `all` unless `RETROPLUG_DEV_PACKS=OFF`) copies the Mesen pack into `build/bin/packs/`
    and into each of the main plugin's format folders.
  - Every desktop host and plugin format depends on it.
  - The release configures it off.
- **Tests.**
  - The native and UI runners' default mode becomes the pack mode's shape on the `desktop` product: Mesen is loaded
    from beside the host, and BlipToaster is linked.
  - The `--packs` mode keeps both on `RETROPLUG_PACK_PATH`, with the bundled lookup off.
  - `retroplug-host` loads the launch packs in both modes.
- **Licences.** `packaging/licenses/LICENSE-GPLv3.txt` moves into `packages/mesen/LICENSE`, which the pack's folder and
  archive carry. The release's notices drop Mesen.

**Tech Stack:**
- C++20: `host/packs/PackDirs`, `PackDiscovery`, `ProcessPacks`, `src/main.cpp`.
- CMake: `CMakeLists.txt`, `cmake/packages.cmake`, `cmake/packs.cmake`, `packages/native/CMakeLists.txt`,
  `packages/native/cmake/*.cmake`.
- Node: the TS generator `packages/retroplug/scripts/lib/packages.mjs`, the test runners.
- Bash: `tools/run-cli-ts-tests.sh`, `tools/sync-cli-to-bliptoaster.sh`, `tools/run-sdl-smoke.sh`,
  `tools/build-mesen-all-consoles.sh`, `tools/run-sanitizer.sh`.
- GitHub Actions: `release.yml`.

---

## Where this sits

Part 2 of [the loading design](downloadable-packs-loading-design.md)'s road is designed in
[docs/downloadable-packs-part2-design.md](downloadable-packs-part2-design.md). Its sections 1 to 3 and 6 are milestone
2a, which this plan builds; section 4 (the repo) is 2b, a plan of its own.

**Done:** part 1 (M1 to M5d), pushed and CI green as run 47001152620 at `bbe22615a`.

**The user's decisions (2026-12-03), from the design:**
1. Mesen becomes a submodule built only as a pack (2b).
2. No test is rehomed: every NES and SMS test stays here and runs against the pack, its goldens unchanged.
3. The repo keeps today's layout, history carried over, public (2b).
4. A consumer's CLI gets Mesen from a `packs/` folder beside the binary, which every host reads.

**What exists (read before starting).** Paths are relative to `packages/native/` for C++ and `packages/retroplug/`
for TS unless they start with `tools/`, `cmake/`, `spec/`, `docs/`, `packaging/`, `.github/` or `package.json` (the
repo root's).

*Native:*
- `src/host/packs/PackDirs.hpp`/`.cpp`: `PackRoots`, `defaultPackRoots`, `packPathFromEnv`, `normalisedDir`,
  `canonicalOr`, `displayPath`, `packFolderId`, and the file-local `envPath(name)` (reads the wide form on Windows).
- `src/host/packs/PackDiscovery.hpp`/`.cpp`:
  - `discoverFrom` (file-local): installed candidates from `state.json`, then each development folder. A later folder of
    an id already given is refused: "development pack <id> is given twice: <a> loads, <b> does not". A development
    folder replaces an installed candidate of its id (`overridesInstalled`).
  - `discoverPacks(roots, devDirs)`.
  - `loadLaunchPacks(table, roots, extraDevDirs)`: the development folders are `extraDevDirs`, then
    `RETROPLUG_PACK_PATH`'s.
- `src/host/packs/ProcessPacks.hpp`/`.cpp`:
  - `ensureLaunchPacks(devDirs)` (once a process; prints each refusal as `[packs] <reason>`).
  - `ensureAppLaunchPacks()` (Settings' saved list, then `ensureLaunchPacks`).
  - The plugin, the standalone, `retroplug-sdl`, the UI harness and the CLI call one of them.
  - `PackTable::loadedFrom(0)` lists what loaded.
- `src/main.cpp`: `retroplug-host`'s main. Everything under `#if RP_HOST_LOADS_PACKS` (the launch load,
  `PackHostRuntime`, `registerSharedModules`, `installPackLoader`) is compiled only into `retroplug-host-packs`.
- `test/packs/PackTestSupport.hpp`: `TempDir` (`path()`, `roots()`), `fixture(id)` (`build/packs/<id>/1.0.0`),
  `install(root, id)`, `ScopedEnv`.
  - `test/packs/PackDiscovery.test.cpp` (`[packs-discovery]`) has the case "a folder a host passes beats the same id
    from RETROPLUG_PACK_PATH", whose shape the new cases copy.
  - `test/packs/PackRoots.test.cpp` (`[packs-folders]`).

*Products and the build:*
- `package.json`'s `retroplug.products`:
  - `desktop` and `plugin` both list `mesen`.
  - `packs-host`, `packs-desktop` and `packs-plugin` leave out `mesen` and `bliptoaster`.
- `CMakeLists.txt` (the root):
  - It reads every list into `RP_PRODUCT_PACKAGES_<name>` and sets `RP_DESKTOP_PACKAGES` (around line 384).
  - It calls `retroplug_check_product_lists()` (every list a subsequence of the desktop's).
  - It adds every package in `RP_DESKTOP_PACKAGES` (around line 443).
- `cmake/packages.cmake`:
  - `retroplug_check_product_lists` (around line 1569).
  - `retroplug_product` (around line 1634); it records `RP_PRODUCT_<product>_ENTRIES` around line 1931.
  - `retroplug_product_table`.
  - `retroplug_examples` (reads `RP_DESKTOP_PACKAGES`, around line 2584).
- `packages/native/cmake/product-bundles.cmake`:
  - `retroplug_bundles(<name>)`, where the key `"desktop"` is the shell's own tree (`build/native`, no suffix).
  - The bottom of the file makes the desktop's set and `CP_BUNDLE_C` / `UI_BUNDLE_C` / `APP_MODULES_C`.
- `packages/native/cmake/cli.cmake`: `retroplug_cli(<target> <product>)`. The product `"desktop"` is special-cased as
  the shell's tree.
- `packages/native/CMakeLists.txt` declares these products:
  - `retroplug-host`, `retroplug-host-packs`, `retroplug-render-host-test` (all three around lines 205 to 242).
  - `retroplug-cli`, `retroplug-cli-packs` (around line 272).
  - `retroplug-sdl` (around line 359).
  - `retroplug-ui-test` and `retroplug-ui-test-packs` (around lines 400 to 440).
  - The example sessions' generator dependency (around line 322).
  - `retroplug_product_table(retroplug-engine-graph-test)`.
- `packages/native/cmake/plugin.cmake`:
  - `_rp_dpf_plugin(retroplug LIST plugin TARGETS clap vst3 vst2 au jack)` and `retroplug-plugin-packs`.
  - DPF names the formats `retroplug-<format>`.
- `packages/native/cmake/tests.cmake`:
  - `retroplug-audio-test` (line 113) and `retroplug-engine-graph-test` (line 190) take `PACKAGES ${RP_DESKTOP_PACKAGES}`.
  - The product-lists fixture cases (around line 650).
- `packages/native/cmake/node-addon.cmake`: `retroplug-node PACKAGES ${RP_DESKTOP_PACKAGES}`.
- `packages/native/test/packages/product-lists/CMakeLists.txt`: the fixture project those cases configure.
- `cmake/packs.cmake`:
  - `retroplug_pack_module` stages `build/packs/<id>/<version>/` (`_dir`).
  - `retroplug_pack(<package>)`.
  - `_retroplug_pack_archive` zips the folder whole (`cmake/pack-archive.cmake`).
- `packages/native/test/engine-graph/golden/product-registrations.json`: one row per product (target), re-recorded with
  `RP_PRODUCT_REGISTRATIONS_UPDATE=1 build/bin/retroplug-engine-graph-test "[packages-dump]"`.

*TS and the runners:*
- `scripts/lib/packages.mjs`:
  - `const DESKTOP = "desktop"`: the reference list and the shell-tree product; `generatedFrom`, `order`, `nodeTable`,
    `generate` and the CLI entry read it.
  - `scripts/lib/product-lists.mjs` prints the lists for CMake.
- The generator's tests:
  - `test/packages/fixtures/tree/package.json` (a `desktop` list).
  - `test/packages/run-generator.mjs` (line 90 writes `products.desktop`).
  - `test/packages/packages-generator.test.ts` (two messages name `retroplug.products.desktop`).
  - `test/packages/fixtures/expected/*.ts` (headers name the list).
- Other readers of `desktop` as the union:
  - `scripts/typecheck-products.mjs` (skips `"desktop"`).
  - `test/script/bundleInputs.mjs` (reads `products.desktop`).
  - `test/script/bundle-protocol.test.ts` (`nodeModules(product = "desktop")`).
  - Comments in `tools/build-session.js`, `tools/product-generated.js`, `tools/build-ui.js`, `test/cli/cli.test.ts`.
- `scripts/run-native-tests.mjs` and `scripts/run-ui-tests.mjs`:
  - `PACKS`, `PACK_PRODUCT`, `PRODUCT_TREE` and `EXTERNALS` / `setContracts`.
  - The stdin entry with the prelude and `productGenerated`.
  - The env block.
  - `test-native/_packsPrelude.ts` and `test-ui/_packsPrelude.ts` require `mesen` and `bliptoaster` loaded.
- `tools/run-cli-ts-tests.sh`:
  - `PACKS_MODE`.
  - `pk()` (around line 950), "a command on the scratch root, no dev packs", whose `pack list` must read `[]` after a
    remove.
- `tools/run-sanitizer.sh`: builds `retroplug-host` and runs `dsp-threaded` / `dsp-lifecycle` in the default mode with
  `RETROPLUG_HOST` set.
- `tools/sync-cli-to-bliptoaster.sh`: copies `retroplug-cli` and `retroplug-n8-hwtest` into
  `<dest>/retroplug-cli/bin/`.
- `tools/run-sdl-smoke.sh`: `run <name> <frames> <env>...`, `want <log> <regex> <message>`.
  - `retroplug-sdl` reads `RETROPLUG_AUTOLOAD_PROJECT` and logs `[retroplug-sdl] autoload <path> -> <answer>`.
- `tools/build-mesen-all-consoles.sh`: its `on` mode counts the four consoles' symbols in `retroplug-cli`.
- `.github/workflows/release.yml`:
  - Four jobs build with `-DRETROPLUG_MESEN_LTO=ON`: `build.sh` (linux, arm64), `build.bat` (windows) and a direct
    `cmake -S . -B build` (macos).
  - Each copies `build/bin/<artifact>` and `packaging/licenses/*.txt` into `dist/`.

## Decisions this plan makes

**What changes from the design:**
- **The reference list is `dev`, and `dev` is today's `desktop` list.**
  - The design calls `dev` "the desktop list plus mesen", which is exactly today's `desktop`.
  - The generator writes the shell's own tree (`src/generated`, `ui/generated`, `cli/generated`) from it.
  - `retroplug_check_product_lists` and the generator hold every other list to being its subsequence. A `dev` that
    was not the union could not be both.
  - So the pure tier, the typecheck and `pnpm test` read every package's registries as today. `desktop` gets a
    product tree of its own under `build/products/desktop/`, as `plugin` has.
- **The golden rows that move are the shipped products'.**
  - `product-registrations.json` is keyed by product (target), not by list.
  - The rows of `retroplug`, `retroplug-cli`, `retroplug-host`, `retroplug-sdl` and `retroplug-ui-test` lose
    `rp.mesen.nes`, `rp.mesen.gba` and `rp.mesen.sms`.
  - No row is added, and every other row is unchanged.
- **A bundled folder is a development pack.**
  - It stands in for an installed one of its id, as any development folder does. So the dev loop runs the build's
    Mesen, not an older installed one.
  - A shipped binary has no `packs/` folder, so a user's installs are unaffected.
  - It gives way silently to an id that a host's folders or `RETROPLUG_PACK_PATH` gave. Two bundled folders of one id
    are refused as given twice (a stale copy).
- **`retroplug-host` always loads the launch packs.**
  - The `RP_HOST_LOADS_PACKS` macro goes: both test hosts compile the loading path.
  - Both runner modes bundle a test the pack way (the mode's product tree, the contracts external, the prelude), with
    the default mode on `desktop` expecting `mesen` loaded.
- **The staging is one target, `retroplug-dev-packs`.**
  - Its destination folders are written at generate time (`file(GENERATE)` with `$<TARGET_FILE_DIR:...>`), so it
    depends on no binary and every binary can depend on it.
  - The binaries are the hosts in `build/bin` and each format of the main plugin.
  - `retroplug-plugin-packs` gets no copy: its Reaper leg needs Mesen absent at launch.
- **`RETROPLUG_DEV_PACKS` (default ON) turns the staging on.**
  - `release.yml` configures it OFF and checks no `packs` folder reached `dist/`.
  - With it OFF nothing in `all` links Mesen, so a release builds none (its `RETROPLUG_MESEN_LTO` is moot until a
    release ships the pack).
- **`RETROPLUG_PACKS_VERBOSE=1`** prints `[packs] loaded <id> <version> from <folder>` for each pack a launch loaded.
  It is how the SDL smoke and the consumer sync prove the pack was found beside the binary.
- **The licence is `GPL-3.0-only`.**
  - The upstream tree's `LICENSE` is the GPLv3 text, and none of Mesen's own sources grants "any later version" (only
    vendored third-party utility files do).
  - So `pack.json` keeps `GPL-3.0-only`, and the loading design's sample and the notices' `-or-later` are corrected.

**What does not change:**
- `RP_API_LEVEL`: nothing a pack builds against moves.
- `deps/mesen` and the root's `add_subdirectory(deps/mesen)`: 2b.
- The `packs-*` lists' contents. They now read as `desktop` (or `plugin`) without `bliptoaster`, and the comments say
  so.
- `retroplug-plugin-packs` and the M5d Reaper leg.
- The Node addon, which loads no pack (spec/07).
- `RETROPLUG_MESEN_LTO`'s wiring.

## File structure

| File | Change | Responsibility |
|---|---|---|
| `packages/native/src/host/packs/PackDirs.hpp`/`.cpp` | modify | `moduleDir`, `packsBeside`, `bundledPackDirs` |
| `packages/native/src/host/packs/PackDiscovery.hpp`/`.cpp` | modify | the bundled folders, after the explicit ones |
| `packages/native/src/host/packs/ProcessPacks.hpp`/`.cpp` | modify | the launch passes them; `RETROPLUG_PACKS_VERBOSE` |
| `packages/native/test/packs/PackRoots.test.cpp`, `PackDiscovery.test.cpp` | modify | their cases |
| `package.json` | modify | `dev`; `desktop` and `plugin` without `mesen` |
| `CMakeLists.txt`, `cmake/packages.cmake` | modify | `RP_DEV_PACKAGES`, the reference rule, `retroplug_check_shipped` |
| `packages/native/cmake/product-bundles.cmake`, `cli.cmake`, `tests.cmake`, `node-addon.cmake` | modify | `dev` as the shell's tree and the dev products |
| `packages/native/CMakeLists.txt` | modify | the hosts' lists, `retroplug-dev-packs`, the shipped check |
| `cmake/packs.cmake` | modify | `RP_PACK_DIR`; a pack's `LICENSE` |
| `cmake/stage-dev-packs.cmake` | create | the copy beside each binary folder |
| `packages/native/src/main.cpp` | modify | the launch load, unconditional |
| `packages/native/test/packages/product-lists/CMakeLists.txt` | modify | `dev`; the `shipped-dev-only` case |
| `packages/native/test/engine-graph/golden/product-registrations.json` | re-record | 15 lines out |
| `packages/retroplug/scripts/lib/packages.mjs`, `typecheck-products.mjs` | modify | `dev` |
| `packages/retroplug/test/packages/**`, `test/script/bundleInputs.mjs`, `bundle-protocol.test.ts` | modify | `dev` |
| `packages/retroplug/scripts/run-native-tests.mjs`, `run-ui-tests.mjs` | modify | the two modes |
| `packages/retroplug/test-native/_packsPrelude.ts`, `test-ui/_packsPrelude.ts` | modify | the mode's packs |
| `tools/run-cli-ts-tests.sh`, `tools/run-sanitizer.sh` | modify | the bundled lookup in each mode |
| `tools/sync-cli-to-bliptoaster.sh`, `tools/run-sdl-smoke.sh`, `tools/build-mesen-all-consoles.sh` | modify | the pack beside the CLI; the SDL NES case; the pack's symbols |
| `.github/workflows/release.yml` | modify | `RETROPLUG_DEV_PACKS=OFF`, the `packs` guard |
| `packaging/licenses/*`, `packages/mesen/LICENSE`, `packages/native/test/packs/MesenPack.test.cpp` | move / modify | the licences |
| `spec/00`, `01`, `02`, `06`, `07`, `09`, `14`, `README.md`, `AGENTS.md`, the loading and part 2 designs | modify | Task 6 |

---

### Task 1: Native: the packs beside the binary

**Files:**
- Modify: `packages/native/src/host/packs/PackDirs.hpp`, `PackDirs.cpp`
- Modify: `packages/native/src/host/packs/PackDiscovery.hpp`, `PackDiscovery.cpp`
- Modify: `packages/native/src/host/packs/ProcessPacks.hpp`, `ProcessPacks.cpp`
- Test: `packages/native/test/packs/PackRoots.test.cpp`, `packages/native/test/packs/PackDiscovery.test.cpp`

- [ ] **Step 1: The failing folder cases.** Append to `test/packs/PackRoots.test.cpp` (add `#include <fstream>` and
  `#include <vector>`):

```cpp
TEST_CASE("the packs beside a folder are its packs/<id>/<version>/ folders, in order", "[packs-folders]") {
    rp::host::packs::test::TempDir tmp;
    CHECK(packsBeside({}).empty());
    CHECK(packsBeside(tmp.path()).empty());  // no packs/ folder
    const fs::path packs = tmp.path() / "packs";
    fs::create_directories(packs / "zeta" / "1.0.0");
    fs::create_directories(packs / "alpha" / "2.0.0");
    fs::create_directories(packs / "alpha" / "1.0.0");
    fs::create_directories(packs / ".install" / "x");  // a dot folder is no pack
    std::ofstream(packs / "README.txt") << "not a pack";
    std::ofstream(packs / "zeta" / "notes.txt") << "not a version";
    const std::vector<fs::path> want{packs / "alpha" / "1.0.0", packs / "alpha" / "2.0.0", packs / "zeta" / "1.0.0"};
    CHECK(packsBeside(tmp.path()) == want);
}

TEST_CASE("the bundled packs are the ones beside this binary, and RETROPLUG_NO_BUNDLED_PACKS=1 turns them off",
          "[packs-folders]") {
    const fs::path here = moduleDir();
    REQUIRE_FALSE(here.empty());
#if defined(_WIN32)
    CHECK(fs::exists(here / "retroplug-packs-test.exe"));
#else
    CHECK(fs::exists(here / "retroplug-packs-test"));
#endif
    {
        const ScopedEnv off("RETROPLUG_NO_BUNDLED_PACKS", "1");
        CHECK(bundledPackDirs().empty());
    }
    const ScopedEnv on("RETROPLUG_NO_BUNDLED_PACKS", std::nullopt);
    CHECK(bundledPackDirs() == packsBeside(here));
}
```

- [ ] **Step 2: The failing discovery cases.** Append to `test/packs/PackDiscovery.test.cpp`:

```cpp
// A copy of a staged fixture at <tmp>/bin/packs/<id>/1.0.0, as the build stages a pack beside a binary.
static fs::path bundle(const TempDir& tmp, const std::string& id) {
    const fs::path dir = tmp.path() / "bin" / "packs" / id / "1.0.0";
    fs::create_directories(dir.parent_path());
    fs::copy(fixture(id), dir, fs::copy_options::recursive);
    return dir;
}

TEST_CASE("a bundled pack loads when nothing else names its id, and stands in for an installed one",
          "[packs-discovery]") {
    TempDir tmp;
    const fs::path root = tmp.roots().data;
    rp::host::packs::test::install(root, "packfixture");
    std::string why;
    PackState state;
    state.packs.push_back({"packfixture", "1.0.0", "", false});
    REQUIRE(writePackState(root, state, &why));
    const fs::path over = bundle(tmp, "packfixture");
    const fs::path alone = bundle(tmp, "packfixture-dependent");

    const auto found = discoverPacks(tmp.roots(), {}, {over, alone});
    REQUIRE(found.candidates.size() == 2);
    CHECK(found.candidates[0].dir == over);
    CHECK(found.candidates[0].origin == PackOrigin::Development);
    CHECK(found.candidates[0].overridesInstalled);
    CHECK(found.candidates[1].dir == alone);
    CHECK(found.candidates[1].origin == PackOrigin::Development);
    CHECK(found.refused.empty());
}

TEST_CASE("a folder a host passes, or RETROPLUG_PACK_PATH names, beats a bundled one of its id with no refusal",
          "[packs-discovery]") {
    TempDir tmp;
    const fs::path bundled = bundle(tmp, "packfixture");
    const fs::path explicitDir = tmp.path() / "explicit";
    const fs::path fromEnv = tmp.path() / "from-env";
    fs::copy(fixture("packfixture"), explicitDir, fs::copy_options::recursive);
    fs::copy(fixture("packfixture"), fromEnv, fs::copy_options::recursive);
    {
        const rp::host::packs::test::ScopedEnv path("RETROPLUG_PACK_PATH", std::nullopt);
        PackTable table(rp::graph::productPackages());
        const auto refused = loadLaunchPacks(table, tmp.roots(), {explicitDir}, {bundled});
        REQUIRE(table.find("packfixture") != nullptr);
        CHECK(table.find("packfixture")->dir == explicitDir);
        CHECK(refused.empty());
    }
    // RETROPLUG_PACK_PATH's folders reach discovery as development folders after a host's (loadLaunchPacks).
    const auto found = discoverPacks(tmp.roots(), {fromEnv}, {bundled});
    REQUIRE(found.candidates.size() == 1);
    CHECK(found.candidates[0].dir == fromEnv);
    CHECK(found.refused.empty());
}

TEST_CASE("two bundled folders of one id: the first is the candidate and the second is refused as given twice",
          "[packs-discovery]") {
    TempDir tmp;
    const fs::path first = bundle(tmp, "packfixture");
    const fs::path second = tmp.path() / "bin2" / "packs" / "packfixture" / "1.0.0";  // a stale copy elsewhere
    fs::create_directories(second.parent_path());
    fs::copy(fixture("packfixture"), second, fs::copy_options::recursive);
    const auto found = discoverPacks(tmp.roots(), {}, {first, second});
    REQUIRE(found.candidates.size() == 1);
    CHECK(found.candidates[0].dir == first);
    REQUIRE(found.refused.size() == 1);
    CHECK(found.refused[0].dir == second);
    CHECK_THAT(found.refused[0].reason, ContainsSubstring("is given twice"));
}
```

- [ ] **Step 3: Run them red.** `cmake --build build --target retroplug-packs-test -j$(nproc)`. Expected: the build
  fails, because `packsBeside`, `moduleDir`, `bundledPackDirs`, and the three-argument `discoverPacks` and
  four-argument `loadLaunchPacks` are not declared.

- [ ] **Step 4: `PackDirs`.** In `PackDirs.hpp`, after `packPathFromEnv`:

```cpp
// The folder of the binary this code is linked into: the executable for a standalone, the CLI or a test host, and the
// plugin's own module (the one inside its bundle) for a plugin. Empty when the platform cannot say.
std::filesystem::path moduleDir();

// The version folders under `dir`/packs/<id>/<version>/, sorted by id and then by version: the layout build/packs/ and
// an installed root share. A missing folder, a file, and a name starting with '.' are skipped.
std::vector<std::filesystem::path> packsBeside(const std::filesystem::path& dir);

// packsBeside(moduleDir()): the development packs a build stages beside its binaries (build/bin/packs/, and a copy in
// each dev plugin bundle) and a consumer's CLI kit carries beside its binary (docs/downloadable-packs-part2-design.md
// section 2). RETROPLUG_NO_BUNDLED_PACKS=1 answers none, for a host that must start without them (the pack modes'
// hosts, which stage their own pack set, and a test of a missing pack).
std::vector<std::filesystem::path> bundledPackDirs();
```

  In `PackDirs.cpp`:
  - Add the includes:
    - `<algorithm>`.
    - On Windows, `<windows.h>` under `WIN32_LEAN_AND_MEAN` and `NOMINMAX` (the same guard `FileLock.cpp` uses).
    - Elsewhere, `<dlfcn.h>`.
    - On Linux, `<link.h>` as well.
  - Inside the anonymous namespace, add an anchor and a sorted listing:

```cpp
// An address inside this binary, for the loader to name the file it was mapped from (data, not a function: a cast from
// a function pointer to an object pointer is only conditionally supported).
const char kModuleAnchor = 0;

// The folders directly under `dir` whose names do not start with '.', sorted. None when `dir` is not a folder.
std::vector<fs::path> subfolders(const fs::path& dir) {
    std::vector<fs::path> out;
    std::error_code ec;
    if (!fs::is_directory(dir, ec)) return out;
    for (fs::directory_iterator it(dir, ec), end; !ec && it != end; it.increment(ec)) {
        const fs::path name = it->path().filename();
        std::error_code kind;
        if (name.empty() || name.native()[0] == '.' || !it->is_directory(kind)) continue;
        out.push_back(it->path());
    }
    std::sort(out.begin(), out.end());
    return out;
}
```

  and after `packPathFromEnv`:

```cpp
fs::path moduleDir() {
#if defined(_WIN32)
    HMODULE module = nullptr;
    if (!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                            reinterpret_cast<LPCWSTR>(&kModuleAnchor), &module))
        return {};
    std::wstring name(MAX_PATH, L'\0');
    for (;;) {
        const DWORD n = GetModuleFileNameW(module, name.data(), static_cast<DWORD>(name.size()));
        if (n == 0) return {};
        if (n < name.size()) {
            name.resize(n);
            break;
        }
        name.resize(name.size() * 2);  // truncated: a longer path than the buffer
    }
    return fs::path(name).parent_path();
#elif defined(__linux__)
    Dl_info info{};
    link_map* map = nullptr;
    if (dladdr1(&kModuleAnchor, &info, reinterpret_cast<void**>(&map), RTLD_DL_LINKMAP) == 0) return {};
    // The main program's link map has an empty name, and dladdr names it by argv[0], which may be relative or a bare
    // name found on PATH: the kernel's link names the file itself.
    if (map == nullptr || map->l_name == nullptr || map->l_name[0] == '\0') {
        std::error_code ec;
        const fs::path exe = fs::read_symlink("/proc/self/exe", ec);
        return ec ? fs::path{} : exe.parent_path();
    }
    std::error_code ec;
    const fs::path file = fs::absolute(fs::path(map->l_name), ec);
    return ec ? fs::path{} : file.parent_path();
#else
    Dl_info info{};
    if (dladdr(&kModuleAnchor, &info) == 0 || info.dli_fname == nullptr) return {};
    return fs::path(info.dli_fname).parent_path();
#endif
}

std::vector<fs::path> packsBeside(const fs::path& dir) {
    std::vector<fs::path> out;
    if (dir.empty()) return out;
    for (const fs::path& id : subfolders(dir / "packs"))
        for (const fs::path& version : subfolders(id)) out.push_back(version);
    return out;
}

std::vector<fs::path> bundledPackDirs() {
    if (envPath("RETROPLUG_NO_BUNDLED_PACKS") == fs::path("1")) return {};
    return packsBeside(moduleDir());
}
```

  If MSVC under `/W4 /WX` objects to a cast or a narrowing here, fix the code; never suppress (AGENTS.md).

- [ ] **Step 5: The discovery.** In `PackDiscovery.hpp`:
  - `discoverPacks` gains a third parameter, `const std::vector<std::filesystem::path>& bundledDirs = {}`.
  - `loadLaunchPacks` gains a fourth, of the same name and default.
  - Each comment gains a sentence: "`bundledDirs` (bundledPackDirs) come after every development folder. Each is a
    development pack that gives way, with no refusal, to an id a folder before it gave; two of one id are refused as
    given twice."
  - The file's header comment names the bundled folders after `RETROPLUG_PACK_PATH`'s.

  In `PackDiscovery.cpp`, replace the development loop of `discoverFrom` (it gains the `bundledDirs` parameter) with:

```cpp
    std::vector<fs::path> given;          // each development folder's canonical path, to drop the same one given twice
    std::vector<std::string> bundledIds;  // the ids a bundled folder gave
    // One development folder. A bundled one (beside the binary, bundledPackDirs) gives way, with no refusal, to an id a
    // host's folder or RETROPLUG_PACK_PATH gave: the build's copy is the default an explicit choice replaces.
    const auto offer = [&](const fs::path& offered, bool bundled) {
        const fs::path dir = normalisedDir(offered);
        const fs::path real = canonicalOr(dir);
        if (std::find(given.begin(), given.end(), real) != given.end()) return;
        given.push_back(real);
        std::string manifestWhy;
        const auto manifest = readPackManifest(dir, &manifestWhy, RP_API_LEVEL);  // a level mismatch still names its id
        if (!manifest) {
            out.refused.push_back({packFolderId(dir, false), dir, manifestWhy});
            return;
        }
        const auto at = std::find_if(out.candidates.begin(), out.candidates.end(),
                                     [&](const PackCandidate& c) { return c.id == manifest->id; });
        if (at == out.candidates.end()) {
            out.candidates.push_back({dir, PackOrigin::Development, false, nullptr, manifest->id});
        } else if (at->origin == PackOrigin::Installed) {
            *at = {dir, PackOrigin::Development, true, nullptr, manifest->id};
        } else if (bundled && std::find(bundledIds.begin(), bundledIds.end(), manifest->id) == bundledIds.end()) {
            return;  // an explicit development folder gave this id
        } else {
            out.refused.push_back({manifest->id, dir,
                                   "development pack " + manifest->id + " is given twice: " + displayPath(at->dir) +
                                       " loads, " + displayPath(dir) + " does not"});
            return;
        }
        if (bundled) bundledIds.push_back(manifest->id);
    };
    for (const auto& offered : devDirs) offer(offered, false);
    for (const auto& offered : bundledDirs) offer(offered, true);
    return out;
```

  Then:
  - `discoverPacks` passes `bundledDirs` through.
  - `loadLaunchPacks` passes `bundledDirs` to its `discoverFrom` call, unchanged otherwise.
  - The hold loop already decides by path, so a bundled folder (never inside the data root) loads unheld, as any
    development folder outside it does.

- [ ] **Step 6: The launch.** In `ProcessPacks.hpp`:
  - `ensureLaunchPacks`'s comment lists "the packs beside this binary (bundledPackDirs, after the rest)".
  - Add one sentence: "RETROPLUG_PACKS_VERBOSE=1 prints each pack the launch loaded, as `[packs] loaded <id> <version>
    from <folder>`."

  In `ProcessPacks.cpp`, `ensureLaunchPacks`'s body becomes:

```cpp
        try {
            for (const PackRefusal& refusal :
                 loadLaunchPacks(processPacks(), defaultPackRoots(), devDirs, bundledPackDirs()))
                std::fprintf(stderr, "[packs] %s\n", refusal.reason.c_str());
            // Which folder each pack came from, for a run that must show a pack beside the binary was found (the SDL
            // smoke, a consumer's synced CLI).
            if (const char* verbose = std::getenv("RETROPLUG_PACKS_VERBOSE"); verbose && std::string(verbose) == "1")
                for (const LoadedPack* pack : processPacks().loadedFrom(0))
                    std::fprintf(stderr, "[packs] loaded %s %s from %s\n", pack->manifest.id.c_str(),
                                 pack->manifest.version.c_str(), displayPath(pack->dir).c_str());
        } catch (const std::exception& e) {
```

  - Add `#include <cstdlib>`.
  - If MSVC flags `std::getenv` (C4996), read it through a small wide-or-narrow helper the way `PackDirs.cpp`'s
    `envPath` does, rather than suppressing.
  - Confirm the field names against `PackManifest.hpp` (`id`, `version`).

- [ ] **Step 7: Run them green.**
  - `cmake --build build --target retroplug-packs-test -j$(nproc) && build/bin/retroplug-packs-test
    "[packs-folders],[packs-discovery]"`. Expected: every case passes, the five new ones included.
  - Then the whole binary: `build/bin/retroplug-packs-test`. Expected: all pass, one skip as before.
  - Then `pnpm test:plugin`. Expected: pass. Nothing stages a `packs/` folder yet, so no host behaves differently.

- [ ] **Step 8: Commit.**

```bash
git add packages/native/src/host/packs/PackDirs.hpp packages/native/src/host/packs/PackDirs.cpp packages/native/src/host/packs/PackDiscovery.hpp packages/native/src/host/packs/PackDiscovery.cpp packages/native/src/host/packs/ProcessPacks.hpp packages/native/src/host/packs/ProcessPacks.cpp packages/native/test/packs/PackRoots.test.cpp packages/native/test/packs/PackDiscovery.test.cpp
git commit -m "packs: every host loads the version folders under packs/ beside its binary as development packs"
```

---

### Task 2: The `dev` list, the reference every other list is held to

No product's packages change here. `dev` is added with today's `desktop` contents, and everything that means "the
union" or "the shell's own tree" moves to it. `desktop` keeps the same contents, so it shares `dev`'s bundle set, and
every golden stays byte for byte.

**Files:**
- Modify: `package.json`, `CMakeLists.txt`, `cmake/packages.cmake`
- Modify: `packages/native/cmake/product-bundles.cmake`, `cli.cmake`, `tests.cmake`, `node-addon.cmake`
- Modify: `packages/native/CMakeLists.txt`
- Modify: `packages/native/test/packages/product-lists/CMakeLists.txt`
- Modify: `packages/retroplug/scripts/lib/packages.mjs`, `packages/retroplug/scripts/typecheck-products.mjs`
- Modify: `packages/retroplug/test/packages/fixtures/tree/package.json`, `test/packages/run-generator.mjs`,
  `test/packages/packages-generator.test.ts`, `test/packages/fixtures/expected/*.ts` (header lines only)
- Modify: `packages/retroplug/test/script/bundleInputs.mjs`, `test/script/bundle-protocol.test.ts`,
  `test/cli/cli.test.ts` (comment)
- Modify: `tools/build-session.js`, `tools/product-generated.js`, `tools/build-ui.js` (comments)

- [ ] **Step 1: The list.** In `package.json`'s `retroplug.products`, add `dev` FIRST: a copy of the `desktop` array,
  same order, same line wrapping. Leave `desktop` and every other list as they are.

- [ ] **Step 2: The generator.**
  - In `scripts/lib/packages.mjs`, rename `DESKTOP` to `DEV` with the value `"dev"`. Its comment: "The list the shell's
    own tree is generated from (src/generated, ui/generated, cli/generated), and the reference every other list is a
    subsequence of: the union, so the typecheck and the pure tier see every package. A shipped product (`desktop`,
    `plugin`) has a tree of its own under the build directory."
  - Update every use: `generatedFrom`, `order`, `nodeTable`, `generate`, and the CLI entry's default.
  - In `generatedFrom`, the dev sentence reads "...from the dev product's package list".
  - Reword every comment that says "the desktop" meaning the union or the shell's tree to say the dev list. Leave
    comments that mean a desktop host (as against a device or a plugin) alone.

- [ ] **Step 3: The generator's tests.**
  - `test/packages/fixtures/tree/package.json`: rename its `"desktop"` key to `"dev"`.
  - `test/packages/run-generator.mjs` line 90: write `json.retroplug.products.dev`.
  - The line 1080 comment says dev.
  - `test/packages/packages-generator.test.ts`: both messages say `retroplug.products.dev`.
  - Run `pnpm test packages`. It prints the header diffs of `fixtures/expected/*.ts`. Update ONLY those header lines
    (the list's name and the "dev product's" sentence). Any other line that differs is a real change: stop and
    report it.

- [ ] **Step 4: The other TS readers.**
  - `scripts/typecheck-products.mjs` skips `"dev"`; its header says every product but the dev list's.
  - `test/script/bundleInputs.mjs` reads `products.dev`, with its message and comment to match.
  - `test/script/bundle-protocol.test.ts`: `nodeModules(product = "dev")`.
  - `test/cli/cli.test.ts`'s comment says `retroplug.products.dev`.
  - In `tools/build-session.js`, `tools/product-generated.js` and `tools/build-ui.js`, "No flag is the desktop" (and the
    like) becomes "No flag is the dev list's, the shell's own tree".

- [ ] **Step 5: CMake reads `dev`.** In the root `CMakeLists.txt`:
  - After the list loop, refuse a manifest with no `dev` list (as for `desktop`), and set
    `RP_DEV_PACKAGES "${RP_PRODUCT_PACKAGES_dev}"`.
  - Keep `RP_DESKTOP_PACKAGES`, commented "the shipped desktop product's list (the standalone's hosts, the CLI,
    retroplug-sdl)".
  - The package loop (around line 443) iterates `RP_DEV_PACKAGES`.
  - The comment block above "The LIST is the root package.json's..." says the dev list is the one both languages hold
    the others to, and is the union.

- [ ] **Step 6: `cmake/packages.cmake`.**
  - `retroplug_check_product_lists` skips `dev` and judges against `RP_DEV_PACKAGES`. Its three messages name
    `retroplug.products.dev` ("a product list is a subsequence of the dev list's").
  - `retroplug_examples` iterates `RP_DEV_PACKAGES`: an example session is bundled against the shell's tree.
  - The comment near line 1934 says `RP_DEV_PACKAGES` and dev's set.

- [ ] **Step 7: The bundle sets.** In `product-bundles.cmake`:
  - The shell-tree branch is `if(_key STREQUAL "dev")`.
  - The header comments say the dev list's four bundles are the shell's own tree's (`build/native`), and every other
    list (`desktop` among them) has its own under `build/products/<name>/`.
  - The bottom of the file:

```cmake
# The dev list's set, the shell's own tree (build/native), made first so a product whose packages equal it shares
# it; then the desktop's, which the standalone's hosts, the CLI and retroplug-sdl embed (CP_BUNDLE_C, UI_BUNDLE_C,
# APP_MODULES_C).
# A product declared with LIST <name> gets its own set through retroplug_product().
set_property(GLOBAL PROPERTY RP_BUNDLE_PACKAGES_dev "${RP_PRODUCT_PACKAGES_dev}")
retroplug_bundles(dev)
set_property(GLOBAL PROPERTY RP_BUNDLE_PACKAGES_desktop "${RP_PRODUCT_PACKAGES_desktop}")
retroplug_bundles(desktop)
set(CP_BUNDLE_C "${RP_BUNDLE_desktop_CP_C}")
set(UI_BUNDLE_C "${RP_BUNDLE_desktop_UI_C}")
set(APP_MODULES_C "${RP_BUNDLE_desktop_MODULES_C}")
```

- [ ] **Step 8: `cli.cmake`.** The special case is "the set is the shell's tree", not the name `desktop`.
  - Replace both `product STREQUAL "desktop"` tests with `NOT RP_BUNDLE_${product}_TREE` (the tree is empty for the
    shell's own).
  - Take `_packages` from `RP_PRODUCT_PACKAGES_${product}` in both branches.
  - The header comment says a product whose set is the shell's tree keeps the unsuffixed names, and another product's
    names carry `-<product>`.

- [ ] **Step 9: The products that stay on `dev`.**
  - `tests.cmake` lines 113 and 190 (`retroplug-audio-test`, `retroplug-engine-graph-test`) take
    `PACKAGES ${RP_DEV_PACKAGES}`; their comment says the dev list (they include `system/mesen/*` and are never
    shipped).
  - `node-addon.cmake`: `retroplug-node PACKAGES ${RP_DEV_PACKAGES}` (never released; it loads no pack, spec/07).
  - `packages/native/CMakeLists.txt`:
    - `retroplug-render-host-test PACKAGES ${RP_DEV_PACKAGES}` (a by-hand smoke whose job specs may name a NES).
    - The example sessions depend on `${RP_BUNDLE_dev_GENERATOR}`.
    - `add_dependencies(retroplug-sdl retroplug-app-modules)` becomes `${RP_BUNDLE_desktop_CP_TARGET}`, and
      `add_dependencies(retroplug-ui-test retroplug-app-modules)` becomes `${RP_BUNDLE_desktop_UI_TARGET}`.
    - `retroplug-host`, `retroplug-cli`, `retroplug-sdl` and `retroplug-ui-test` keep `RP_DESKTOP_PACKAGES` /
      `desktop`.

- [ ] **Step 10: The fixture.** In `test/packages/product-lists/CMakeLists.txt`:
  - Set `RP_DEV_PACKAGES` and `RP_PRODUCT_PACKAGES_dev` to `"alpha;beta"` in place of the desktop pair.
  - Set the names `"dev;twice"` / `"dev;out-of-order"`.
  - `list-both` names `LIST dev`.
  - The header comment says "the dev list's order".
  - The two subsequence reasons in `tests.cmake`'s case list already match ("lists alpha out of the order", "lists
    alpha twice"). Run the configure to confirm.

- [ ] **Step 11: Verify nothing moved.**
  1. `cmake -S . -B build` (the configure runs the fixture cases). Expected: no error.
  2. `./build.sh`. Expected: success.
  3. `pnpm typecheck && pnpm test`. Expected: pass.
  4. `pnpm test:plugin`. Expected: pass, the registration golden unchanged.
  5. `pnpm test:native` and `pnpm test:ui`. Expected: pass.
  6. `git status --short packages/native/test/engine-graph/golden packages/retroplug/test-native/golden`. Expected:
     nothing.

- [ ] **Step 12: Commit.**

```bash
git add package.json CMakeLists.txt cmake/packages.cmake packages/native/cmake/product-bundles.cmake packages/native/cmake/cli.cmake packages/native/cmake/tests.cmake packages/native/cmake/node-addon.cmake packages/native/CMakeLists.txt packages/native/test/packages/product-lists/CMakeLists.txt packages/retroplug/scripts/lib/packages.mjs packages/retroplug/scripts/typecheck-products.mjs packages/retroplug/test/packages packages/retroplug/test/script/bundleInputs.mjs packages/retroplug/test/script/bundle-protocol.test.ts packages/retroplug/test/cli/cli.test.ts tools/build-session.js tools/product-generated.js tools/build-ui.js
git commit -m "products: the dev list, the union the shell's own tree is generated from and every list is held to"
```

---

### Task 3: Mesen leaves the shipped lists

One commit, because each half breaks without the other:
- A binary that links Mesen refuses a staged Mesen pack (its node types are built in).
- A binary that does not link it finds no NES until the pack is staged and its tier bundles the pack way.

**Files:**
- Modify: `package.json`
- Modify: `cmake/packages.cmake` (`retroplug_check_shipped`, `RP_PRODUCT_<product>_PACKAGES`)
- Modify: `cmake/packs.cmake` (`RP_PACK_DIR`)
- Create: `cmake/stage-dev-packs.cmake`
- Modify: `packages/native/CMakeLists.txt`, `packages/native/src/main.cpp`, `packages/native/cmake/tests.cmake`
- Modify: `packages/native/test/packages/product-lists/CMakeLists.txt`
- Re-record: `packages/native/test/engine-graph/golden/product-registrations.json`
- Modify: `packages/retroplug/scripts/run-native-tests.mjs`, `packages/retroplug/scripts/run-ui-tests.mjs`
- Modify: `packages/retroplug/test-native/_packsPrelude.ts`, `packages/retroplug/test-ui/_packsPrelude.ts`
- Modify: `tools/run-cli-ts-tests.sh`, `tools/run-sanitizer.sh`, `.github/workflows/release.yml`

- [ ] **Step 1: The lists.** In `package.json`, remove `"mesen"` from `desktop` and from `plugin`, keeping the rest of
  each list's order. The `packs-*` lists are untouched.

- [ ] **Step 2: The shipped check, red first.** In `test/packages/product-lists/CMakeLists.txt`, add before the final
  `else()`:

```cmake
elseif(PRODUCT_LIST_CASE STREQUAL "shipped-dev-only")
    # A product a release packages that carries a package only the dev list has.
    set(RP_PRODUCT_PACKAGES_desktop "alpha")
    set(RP_PRODUCT_PACKAGES_plugin "alpha")
    set_property(GLOBAL APPEND PROPERTY RP_PRODUCTS rp_fixture_shipped)
    set_property(GLOBAL PROPERTY RP_PRODUCT_rp_fixture_shipped_PACKAGES "alpha;beta")
    retroplug_check_shipped(rp_fixture_shipped)
```

  Then:
  - Add the case to the header comment's list.
  - Add `"shipped-dev-only|refused|carries beta, which only retroplug.products.dev lists"` to `_rp_list_cases` in
    `tests.cmake`.
  - `cmake -S . -B build`. Expected: FAIL, the fixture refusing for the wrong reason (`retroplug_check_shipped` is an
    unknown command).

- [ ] **Step 3: `retroplug_check_shipped`.** In `cmake/packages.cmake`:
  - In `retroplug_product`, beside `set_property(GLOBAL PROPERTY RP_PRODUCT_${product}_ENTRIES ${_entries})`, record
    `set_property(GLOBAL PROPERTY RP_PRODUCT_${product}_PACKAGES "${P_PACKAGES}")`.
  - After `retroplug_check_product_lists`, add:

```cmake
# retroplug_check_shipped(<product>...): a product a release packages (.github/workflows/release.yml) carries no package
# that only retroplug.products.dev lists, the one the desktop's and the plugin's lists both leave out
# (docs/downloadable-packs-part2-design.md section 1): Mesen, GPL, reaches a shipped binary as a pack and is never
# linked into one. Reads the root configure's list globals and each product's packages, which retroplug_product records.
function(retroplug_check_shipped)
    set(_devOnly "")
    foreach(_p IN LISTS RP_PRODUCT_PACKAGES_dev)
        if(NOT _p IN_LIST RP_PRODUCT_PACKAGES_desktop AND NOT _p IN_LIST RP_PRODUCT_PACKAGES_plugin)
            list(APPEND _devOnly ${_p})
        endif()
    endforeach()
    get_property(_known GLOBAL PROPERTY RP_PRODUCTS)
    foreach(_product IN LISTS ARGN)
        if(NOT _product IN_LIST _known)
            message(FATAL_ERROR "retroplug_check_shipped(${_product}): no such product (retroplug_product() "
                                "declares one)")
        endif()
        get_property(_packages GLOBAL PROPERTY RP_PRODUCT_${_product}_PACKAGES)
        foreach(_p IN LISTS _packages)
            if(_p IN_LIST _devOnly)
                message(FATAL_ERROR "retroplug_check_shipped(${_product}): the product carries ${_p}, which only "
                                    "retroplug.products.dev lists: a shipped binary gets it as a pack, never linked")
            endif()
        endforeach()
    endforeach()
endfunction()
```

  - In `packages/native/CMakeLists.txt`, after `retroplug_product_table(retroplug-engine-graph-test)`, call it:

```cmake
# The products a release packages link no package only the dev list carries (Mesen): retroplug-sdl too, which is built
# by `all` and ships once the standalone is release-ready.
retroplug_check_shipped(retroplug retroplug-cli retroplug-sdl)
```

- [ ] **Step 4: Each test host loads the launch packs.** In `src/main.cpp`:
  - Remove the three `#if RP_HOST_LOADS_PACKS` guards and their `#else` branch, keeping the pack-loading code:
    `ensureLaunchPacks()`, `PackHostRuntime host;`, the shared modules and the pack loader.
  - The comment over the launch load reads: "Both test hosts load the launch packs before anything else
    (retroplug-host from the packs beside it, retroplug-host-packs from RETROPLUG_PACK_PATH)...".

  In `packages/native/CMakeLists.txt`:
  - Remove `target_compile_definitions(retroplug-host-packs PRIVATE RP_HOST_LOADS_PACKS=1)`.
  - Update `retroplug-host`'s comment: the native tier's default mode, on the desktop list, gets Mesen from the pack
    staged beside it.
  - Update `retroplug-host-packs`'s comment: "packs-desktop (the desktop's list without bliptoaster)".
  - Do the same in the `retroplug-cli-packs` and `retroplug-ui-test-packs` comments.
  - Update the `packs-host` comment in `tests.cmake`: the plugin's list without bliptoaster, plus the controller
    packages.

- [ ] **Step 5: The pack's folder as a property.** In `cmake/packs.cmake`'s `retroplug_pack_module`, after the
  `set_target_properties(${target} PROPERTIES ... VISIBILITY_INLINES_HIDDEN ON)` call, add:

```cmake
    # The version folder the module is staged in, for a target that copies the pack elsewhere (retroplug-dev-packs).
    set_target_properties(${target} PROPERTIES RP_PACK_DIR "${_dir}")
```

- [ ] **Step 6: The staging script.** Create `cmake/stage-dev-packs.cmake`:

```cmake
# cmake -DSRC=<a pack's version folder> -DDESTS=<a file of binary folders, one per line> -P cmake/stage-dev-packs.cmake
#
# The pack at SRC (build/packs/<id>/<version>/) copied to <folder>/packs/<id>/<version>/ for each folder DESTS lists:
# where a host looks for the development packs beside its binary (host/packs/PackDirs.hpp's bundledPackDirs,
# docs/downloadable-packs-part2-design.md section 2). Another version of the id is removed there first, since the
# loader would offer both and refuse the second. file(COPY) keeps timestamps and skips a file whose copy already has
# them, so a build that changed nothing copies nothing.
if(NOT SRC OR NOT DESTS)
    message(FATAL_ERROR "stage-dev-packs.cmake: -DSRC=<version folder> and -DDESTS=<file of folders> are required")
endif()
if(NOT EXISTS "${SRC}/pack.json")
    message(FATAL_ERROR "stage-dev-packs.cmake: ${SRC} has no pack.json: build the pack first")
endif()
get_filename_component(_version "${SRC}" NAME)
get_filename_component(_idDir "${SRC}" DIRECTORY)
get_filename_component(_id "${_idDir}" NAME)
file(STRINGS "${DESTS}" _folders)
list(REMOVE_DUPLICATES _folders)
foreach(_folder IN LISTS _folders)
    if(_folder STREQUAL "")
        continue()
    endif()
    set(_to "${_folder}/packs/${_id}")
    file(GLOB _staged LIST_DIRECTORIES true "${_to}/*")
    foreach(_old IN LISTS _staged)
        get_filename_component(_name "${_old}" NAME)
        if(NOT _name STREQUAL _version)
            file(REMOVE_RECURSE "${_old}")
        endif()
    endforeach()
    file(COPY "${SRC}/" DESTINATION "${_to}/${_version}" PATTERN "pack.lock" EXCLUDE)
endforeach()
```

- [ ] **Step 7: `retroplug-dev-packs`.** In `packages/native/CMakeLists.txt`, after the `retroplug-ui-test-packs`
  block and before `include(.../tests.cmake)`:

```cmake
# --- The development packs beside the dev build's binaries (docs/downloadable-packs-part2-design.md section 2). Every
# host loads the version folders under <its binary's folder>/packs/ as development packs (bundledPackDirs), and no
# shipped list links Mesen, so the dev build stages the Mesen pack in build/bin/packs/ and in the binary folder of each
# format of the main plugin: every binary of the dev loop, every test host and every Reaper leg has the NES and the SMS
# with no environment and no by-hand step. retroplug-plugin-packs gets none (its Reaper leg loads Mesen live). The
# folders are written at generate time, so this target depends on no binary and each binary depends on it. A release
# configures RETROPLUG_DEV_PACKS=OFF (release.yml) and ships no pack.
option(RETROPLUG_DEV_PACKS "Stage the packs this build makes beside its binaries (build/bin/packs/, the plugin bundles)"
       ON)
if(RETROPLUG_DEV_PACKS AND TARGET retroplug-mesen-pack)
    get_target_property(_rp_mesen_pack_dir retroplug-mesen-pack RP_PACK_DIR)
    set(_rp_dev_pack_binaries retroplug-host retroplug-cli retroplug-sdl retroplug-ui-test)
    foreach(_rp_format clap vst3 vst2 au jack)
        if(TARGET retroplug-${_rp_format})
            list(APPEND _rp_dev_pack_binaries retroplug-${_rp_format})
        endif()
    endforeach()
    set(_rp_dev_pack_folders "")
    foreach(_rp_binary IN LISTS _rp_dev_pack_binaries)
        string(APPEND _rp_dev_pack_folders "$<TARGET_FILE_DIR:${_rp_binary}>\n")
    endforeach()
    file(GENERATE OUTPUT "${CMAKE_BINARY_DIR}/dev-pack-folders-$<CONFIG>.txt" CONTENT "${_rp_dev_pack_folders}")
    add_custom_target(retroplug-dev-packs ALL
        COMMAND ${CMAKE_COMMAND} "-DSRC=${_rp_mesen_pack_dir}"
                "-DDESTS=${CMAKE_BINARY_DIR}/dev-pack-folders-$<CONFIG>.txt"
                -P "${CMAKE_SOURCE_DIR}/cmake/stage-dev-packs.cmake"
        COMMENT "Staging the Mesen pack beside the dev build's binaries"
        VERBATIM)
    add_dependencies(retroplug-dev-packs retroplug-mesen-pack)
    foreach(_rp_binary IN LISTS _rp_dev_pack_binaries)
        add_dependencies(${_rp_binary} retroplug-dev-packs)
    endforeach()
endif()
```

  If CMake reports a dependency cycle, the genex in `file(GENERATE)` is not the cause (it implies no dependency). Look
  for a binary that `retroplug-mesen-pack` reaches.

- [ ] **Step 8: The runners' two modes, native.** In `scripts/run-native-tests.mjs`, replace the pack-mode block
  (from the `// The pack mode` comment through `const OUT_DIR`) with:

```js
// The two modes (docs/downloadable-packs-part2a-plan.md), each on a host that loads packs. A bundle reads its mode's
// product's generated registries, leaves the host's shared contract modules (the render set's names, zod among them)
// external so the test and a pack's halves share one instance of each, and starts with a prelude that loads the launch
// packs' halves and fails, naming why, when one of the mode's packs did not load.
//   default  retroplug-host, built from the shipped desktop list: Mesen from the pack staged beside the binary
//            (build/bin/packs/, which the host reads as a development pack), BlipToaster linked.
//   --packs  retroplug-host-packs, built from packs-desktop (the desktop's list without bliptoaster): Mesen and
//            BlipToaster on RETROPLUG_PACK_PATH, the bundled lookup off (RETROPLUG_NO_BUNDLED_PACKS=1), so a
//            packless file meets a host with neither.
const PACKS = process.argv.slice(2).includes("--packs");
const MODE = PACKS
  ? { product: "packs-desktop", target: "retroplug-host-packs", hostEnv: "RETROPLUG_HOST_PACKS",
      packs: ["mesen", "bliptoaster"] }
  : { product: "desktop", target: "retroplug-host", hostEnv: "RETROPLUG_HOST", packs: ["mesen"] };
// RETROPLUG_PACKS_BUILD points the pack mode at another build's packs (tools/run-sanitizer.sh's instrumented ones), so
// an instrumented host never loads an uninstrumented pack.
const PACKS_BUILD_ROOT = process.env.RETROPLUG_PACKS_BUILD || join(REPO, "build/packs");
const MESEN_VERSION = JSON.parse(readFileSync(join(REPO, "packages/mesen/pack.json"), "utf8")).version;
const MESEN_PACK = join(PACKS_BUILD_ROOT, "mesen", MESEN_VERSION);
const BLIPTOASTER_VERSION = JSON.parse(readFileSync(join(REPO, "packages/bliptoaster/pack.json"), "utf8")).version;
const BLIPTOASTER_PACK = join(PACKS_BUILD_ROOT, "bliptoaster", BLIPTOASTER_VERSION);
const SEP = process.platform === "win32" ? ";" : ":";
const PRODUCT_TREE = join(REPO, "build/products", MODE.product, "packages/retroplug");
const PRELUDE = join(TEST_DIR, "_packsPrelude.ts");
// A file under packless/ runs in the pack mode only, with no pack on the path and no prelude: the host links neither
// Mesen nor BlipToaster and loads nothing until the file does (docs/downloadable-packs-m3-plan.md).
const PACKLESS = "packless/";
const PACKS_BUILD_DIR = PACKS_BUILD_ROOT;
const EXTERNALS = setContracts("render");
const OUT_DIR = join(PKG, PACKS ? ".native-build-packs" : ".native-build");
```

  Then:
  - `generate(...)` becomes `generate({ product: MODE.product })`.
  - The host lookup uses `MODE.target` and `process.env[MODE.hostEnv]`.
  - The not-found message names `MODE.target` and `MODE.hostEnv`.
  - The pack check stays as it is for the pack mode (`if (PACKS && ...)`). Add the default mode's check after it:

```js
// The default mode's Mesen is the one staged beside the host: an instrumented host's own build stages its own.
const BESIDE = join(dirname(HOST), "packs", "mesen", MESEN_VERSION);
if (!PACKS && !existsSync(join(BESIDE, "pack.json"))) {
  console.error(
    `the Mesen pack is not staged beside ${HOST}: ${BESIDE}\n` +
      `build it:  cmake --build ${relative(REPO, dirname(dirname(HOST))) || "build"} ` +
      "--target retroplug-dev-packs -j$(nproc)",
  );
  process.exit(1);
}
```

  In `runOne`:
  - The entry is always the stdin form: `const entry = { stdin: {...}, external: EXTERNALS, plugins: [...] }`, with the
    prelude imported unless `packless`.
  - `target: "es2022"` always.
  - Add `__MODE_PACKS__: JSON.stringify(MODE.packs)` to `define`.
  - The env block becomes:

```js
  env.RETROPLUG_PACKS_DIR = `${cfgDir}/packs`;
  env.RETROPLUG_PACKS_CACHE_DIR = `${cfgDir}/packs-cache`;
  if (PACKS) {
    // BlipToaster first, as a packs folder lists them (by id): the table loads it after Mesen, whose consoles bring the
    // NES it requires (requires.platforms), so every pack-mode run holds that order.
    env.RETROPLUG_PACK_PATH = [BLIPTOASTER_PACK, MESEN_PACK].join(SEP);
    if (packless) delete env.RETROPLUG_PACK_PATH;
    env.RETROPLUG_NO_BUNDLED_PACKS = "1";
  } else {
    delete env.RETROPLUG_PACK_PATH;
    delete env.RETROPLUG_NO_BUNDLED_PACKS;
  }
```

  - The header comment names both modes.

- [ ] **Step 9: The runners' two modes, UI.** In `scripts/run-ui-tests.mjs`, the same shape:

```js
const PACKS = process.argv.slice(2).includes("--packs");
const MODE = PACKS
  ? { product: "packs-desktop", target: "retroplug-ui-test-packs", hostEnv: "RETROPLUG_UI_TEST_PACKS",
      packs: ["mesen", "bliptoaster"] }
  : { product: "desktop", target: "retroplug-ui-test", hostEnv: "RETROPLUG_UI_TEST", packs: ["mesen"] };
```

  Then:
  - `PRODUCT_TREE` uses `MODE.product`, and so does `generate(...)`.
  - The host lookup uses `MODE`.
  - The default mode checks `join(dirname(HOST), "packs/mesen", MESEN_VERSION)` as the native runner does.
  - `packPath(slug)` is `[...(PACKS ? [BLIPTOASTER_PACK, MESEN_PACK] : []), ...fixtures]` as before.
  - `needsPrelude = await reachesShellSrc(file)` (both modes).
  - The entry is always the stdin form, with `external: setContracts("app")` and the product plugin.
  - `target: "es2022"`, and `define` gains `__MODE_PACKS__`.
  - The spawn env strips both inherited variables:
    `const { RETROPLUG_PACK_PATH: _path, RETROPLUG_NO_BUNDLED_PACKS: _bundled, ...inherited } = process.env;`.
  - It adds `...(PACKS ? { RETROPLUG_NO_BUNDLED_PACKS: "1" } : {})`.

- [ ] **Step 10: The preludes.** Both `_packsPrelude.ts` files end with:

```ts
// The packs this run's mode must have loaded (the runner's MODE.packs): Mesen alone where BlipToaster is linked.
declare const __MODE_PACKS__: string[];

await loadAppPacks();
const status = packStatus();
for (const id of __MODE_PACKS__) {
  if (!status.loaded[id]) throw new Error(`the ${id} pack did not load: ${JSON.stringify(status)}`);
}
```

  - Their header comments say they are the first module of every bundle in both modes.

- [ ] **Step 11: The CLI suite and the sanitizer script.** In `tools/run-cli-ts-tests.sh`:
  - After `PACKS_MODE` is read, add:

```bash
# The pack mode installs its own pack set, so the packs staged beside the CLI are off; the default mode's CLI gets
# Mesen from them (build/bin/packs/, docs/downloadable-packs-part2-design.md section 2).
if [ "$PACKS_MODE" = 1 ]; then export RETROPLUG_NO_BUNDLED_PACKS=1; else unset RETROPLUG_NO_BUNDLED_PACKS; fi
```

  - `pk()` becomes `pk() { RETROPLUG_PACKS_DIR="$PK" RETROPLUG_PACK_PATH="" RETROPLUG_NO_BUNDLED_PACKS=1 "$CLI" "$@"; }`,
    with its comment "a command on the scratch root, no development packs (none from the path, none beside the
    binary)".
  - The `--packs` header comment says "packs-desktop (the desktop's list without bliptoaster)".
  - When Step 13 runs the suite: a case whose listing or stderr now shows the bundled Mesen and that pins its own pack
    set gets `RETROPLUG_NO_BUNDLED_PACKS=1` on that command, as `pk` does. Never loosen its assertion.

  In `tools/run-sanitizer.sh`:
  - The first build line builds `retroplug-host retroplug-dev-packs`, so the instrumented host has an instrumented
    Mesen beside it.
  - The live-load leg's comment is unchanged (the pack mode).

- [ ] **Step 12: Re-record the registration golden.**
  1. `cmake -S . -B build && ./build.sh`.
  2. `cmake --build build --target retroplug-engine-graph-test -j$(nproc)`.
  3. `RP_PRODUCT_REGISTRATIONS_UPDATE=1 build/bin/retroplug-engine-graph-test "[packages-dump]"`.
  4. `git diff --stat packages/native/test/engine-graph/golden/product-registrations.json`. Expected: `15 deletions`
     and no insertion. That is the three `rp.mesen.*` lines out of each of the rows `retroplug`, `retroplug-cli`,
     `retroplug-host`, `retroplug-sdl` and `retroplug-ui-test`.
  5. Read the diff and confirm exactly that. Anything else is a real change: stop and report it.

- [ ] **Step 13: Verify the tiers.** Save each log under `.superpowers/part2a/`.
  1. Confirm the staging: `ls build/bin/packs/mesen/*/pack.json build/bin/retroplug.vst3/Contents/*/packs/mesen/*/pack.json`
     lists both files.
  2. Confirm the check: `nm -C build/bin/retroplug-cli | grep -c 'MesenNesSystem'` prints `0`.
  3. Run the suites:
     - `pnpm typecheck && pnpm test`
     - `pnpm test:plugin`
     - `pnpm test:native` and `pnpm test:native:packs`
     - `pnpm test:ui` and `pnpm test:ui:packs`
     - `pnpm test:cli-ts` and `pnpm test:cli-ts:packs`
     - `pnpm sdl:smoke`

     Expected: every one passes, except the known machine-local `app-cores` GBA case in the native tiers.
  4. Run `git status --short packages/native/test packages/retroplug/test-native packages/retroplug/test-ui`. Expected:
     only the registration golden. A parity, kit or render golden that moved is a real change to the audio: stop and
     report it with both hashes.
  5. The skip report of each tier names the same files as `skip-baseline.json`.

- [ ] **Step 14: The release.** In `.github/workflows/release.yml`:
  - Add `-DRETROPLUG_DEV_PACKS=OFF` beside every `-DRETROPLUG_MESEN_LTO=ON`: the two `./build.sh`, the `build.bat`, and
    the macOS `cmake -S . -B build`.
  - Update the LTO comment above the first: nothing a release builds links Mesen now; the flag is for the pack's own
    build once a release ships it.
  - In each package step, after the loop, add a guard. bash:

```bash
          # No pack ships in a release yet (docs/downloadable-packs-part2-design.md): a staged packs/ folder would put
          # Mesen in the zip.
          if find dist -type d -name packs | grep -q .; then echo "a packs folder reached dist/" >&2; exit 1; fi
```

  and pwsh:

```powershell
          if (Get-ChildItem dist -Recurse -Directory -Filter packs) { throw "a packs folder reached dist\" }
```

- [ ] **Step 15: Check the guard.** Run each bash guard's `find` line on the dev build's own layout to see it would
  fire: `mkdir -p /tmp/rp-guard/dist/x && cp -a build/bin/retroplug.vst3 /tmp/rp-guard/dist/x/ && (cd /tmp/rp-guard &&
  find dist -type d -name packs | grep -q . && echo fires)`. Expected: `fires`. Then `rm -rf /tmp/rp-guard`.

- [ ] **Step 16: Commit.**

```bash
git add package.json cmake/packages.cmake cmake/packs.cmake cmake/stage-dev-packs.cmake packages/native/CMakeLists.txt packages/native/src/main.cpp packages/native/cmake/tests.cmake packages/native/test/packages/product-lists/CMakeLists.txt packages/native/test/engine-graph/golden/product-registrations.json packages/retroplug/scripts/run-native-tests.mjs packages/retroplug/scripts/run-ui-tests.mjs packages/retroplug/test-native/_packsPrelude.ts packages/retroplug/test-ui/_packsPrelude.ts tools/run-cli-ts-tests.sh tools/run-sanitizer.sh .github/workflows/release.yml
git commit -m "products: Mesen leaves the desktop and plugin lists; the dev build stages its pack beside every binary"
```

---

### Task 4: The pack beside the CLI elsewhere: the consumer sync, the SDL smoke, the all-consoles proof

**Files:**
- Modify: `tools/sync-cli-to-bliptoaster.sh`, `tools/run-sdl-smoke.sh`, `tools/build-mesen-all-consoles.sh`

- [ ] **Step 1: The SDL NES case, red against a host without the pack.** In `tools/run-sdl-smoke.sh`, after the boot
  case:

```bash
# The NES from the Mesen pack beside the binary (docs/downloadable-packs-part2-design.md section 2): retroplug-sdl
# links no Mesen and links libstdc++ statically, so this is the leg that proves it opens the pack's module and runs its
# system.
NES_PROJECT="$TMP/nes.rplg"
printf '{"schemaVersion":"4","settings":{},"systems":[{"platform":"nes","core":"mesen","romPath":"%s"}]}\n' \
    "$REPO_DIR/resources/roms/bliptoaster.nes" >"$NES_PROJECT"
run nes 120 RETROPLUG_PACKS_VERBOSE=1 RETROPLUG_AUTOLOAD_PROJECT="$NES_PROJECT" RETROPLUG_SDL_REQUIRE_NONBLANK=1
want "$LOG" '\[packs\] loaded mesen ' "nes: the Mesen pack beside the binary did not load"
want "$LOG" '\[retroplug-sdl\] autoload .* -> ' "nes: the NES project was not offered"
echo "  ok: the NES from the Mesen pack beside the binary"
```

  - The project shape is `tools/run-reaper-params.sh`'s.
  - Run it once with the lookup off: `RETROPLUG_NO_BUNDLED_PACKS=1 tools/run-sdl-smoke.sh` (the script passes its
    environment through to the binary). Expected: the boot case passes and the NES case FAILS at "nes: the Mesen pack
    beside the binary did not load".
  - Then read the green run's autoload line. Tighten the second `want` to the answer a successful load prints, which
    is not `false/void`.

- [ ] **Step 2: The consumer sync.** In `tools/sync-cli-to-bliptoaster.sh`:
  - The build line is `node "$REPO/scripts/cmake-build.js" "${BINS[@]}" retroplug-dev-packs`.
  - After the binaries' loop, add:

```bash
# The packs the dev build stages beside its binaries (build/bin/packs/: Mesen, which the CLI no longer links), copied
# beside the synced CLI, which loads them from there as development packs (docs/downloadable-packs-part2-design.md
# section 2). The folder is this script's, replaced whole, so a pack the build no longer stages does not linger.
if [ ! -d "$REPO/build/bin/packs" ]; then
	echo "error: $REPO/build/bin/packs is missing after the build (retroplug-dev-packs stages it)" >&2
	exit 1
fi
rm -rf "$DEST_KIT/bin/packs"
cp -R "$REPO/build/bin/packs" "$DEST_KIT/bin/packs"
echo "==> copied the packs beside the CLI: $(ls "$DEST_KIT/bin/packs" | tr '\n' ' ')"
```

  - The header comment's "Two binaries go over" paragraph adds the packs folder.
  - The `synced:` listing prints `$DEST_KIT/bin/packs/`.

- [ ] **Step 3: Prove the sync on a scratch consumer**, never the real BlipToaster checkout:
  1. `mkdir -p .superpowers/part2a/consumer && tools/sync-cli-to-bliptoaster.sh .superpowers/part2a/consumer`.
  2. `RETROPLUG_PACKS_DIR=$(mktemp -d) RETROPLUG_PACKS_VERBOSE=1
     .superpowers/part2a/consumer/retroplug-cli/bin/retroplug-cli --help 2>&1 >/dev/null | grep 'loaded mesen'`.
     Expected: one line naming `.superpowers/part2a/consumer/retroplug-cli/bin/packs/mesen/<version>`.
  3. Remove `.superpowers/part2a/consumer` afterwards (it is untracked scratch).

- [ ] **Step 4: The all-consoles proof's `on` mode.** In `tools/build-mesen-all-consoles.sh`, the `on` branch counts
  the consoles in the Mesen pack's module, since the CLI no longer links Mesen:

```bash
    cmake --build "$dir" --target mesen -j"$jobs"
    cmake --build "$dir" --target retroplug-mesen-pack -j"$jobs"
    module="$(ls "$dir"/packs/mesen/*/native/*/rp-mesen.* 2>/dev/null | head -1)"
    [[ -n "$module" ]] || fail "the Mesen pack's module was not built under $dir/packs/mesen"
    check_console_symbols "$module" on
    echo "tools/build-mesen-all-consoles.sh: $dir built Mesen and its pack with every console ON"
```

  - Update the header comment's description of the `on` mode to match.
  - Run `tools/build-mesen-all-consoles.sh` with no flag (its own build directory, Release; slow) and
    `tools/build-mesen-all-consoles.sh --off`. Expected: both pass.

- [ ] **Step 5: Commit.**

```bash
git add tools/sync-cli-to-bliptoaster.sh tools/run-sdl-smoke.sh tools/build-mesen-all-consoles.sh
git commit -m "tools: the consumer sync copies the packs beside the CLI; the SDL smoke plays a NES from the pack"
```

---

### Task 5: The licences

**Files:**
- Move: `packaging/licenses/LICENSE-GPLv3.txt` to `packages/mesen/LICENSE`
- Modify: `cmake/packs.cmake`
- Modify: `packaging/licenses/README.txt`, `packaging/licenses/THIRD-PARTY-NOTICES.txt`
- Modify: `docs/downloadable-packs-loading-design.md` (the `pack.json` sample)
- Test: `packages/native/test/packs/MesenPack.test.cpp`

- [ ] **Step 1: The failing case.** Append to `test/packs/MesenPack.test.cpp`, which reaches the staged folder through its
  `mesenPack()` helper (`build/packs/mesen/0.1.0`):

```cpp
TEST_CASE("the Mesen pack carries its licence", "[packs-mesen]") {
    std::ifstream in(mesenPack() / "LICENSE");
    REQUIRE(in.good());
    std::string first;
    std::getline(in, first);
    CHECK_THAT(first, Catch::Matchers::ContainsSubstring("GNU GENERAL PUBLIC LICENSE"));
}
```

  - `cmake --build build --target retroplug-packs-test -j$(nproc) && build/bin/retroplug-packs-test "the Mesen pack
    carries its licence"`. Expected: FAIL (no `LICENSE`).

- [ ] **Step 2: Move the text and stage it.**
  1. Run `git mv packaging/licenses/LICENSE-GPLv3.txt packages/mesen/LICENSE`. It is byte-identical to
     `deps/mesen/LICENSE`, which `cmp` confirms.
  2. In `cmake/packs.cmake`, `retroplug_pack_module` takes a one-value `LICENSE` argument (add it to
     `cmake_parse_arguments`' one-value list and to the usage comment: "LICENSE names the file staged as the folder's
     LICENSE, which its archive then carries").
  3. After the `file(MAKE_DIRECTORY ...)` and the manifest's write, add:

```cmake
    # The pack's licence, beside its manifest: an archive is the folder whole (cmake/pack-archive.cmake), so it travels
    # with every copy of the pack (docs/downloadable-packs-part2-design.md section 1).
    if(M_LICENSE)
        set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${M_LICENSE}")
        file(COPY_FILE "${M_LICENSE}" "${_dir}/LICENSE" ONLY_IF_DIFFERENT)
    endif()
```

  4. In `retroplug_pack`, pass `LICENSE "${RP_PACKAGES_DIR}/${package}/LICENSE"` to both `retroplug_pack_module` calls
     when that file exists.
  5. `cmake -S . -B build && cmake --build build --target retroplug-packs-test retroplug-mesen-pack-archive
     -j$(nproc)`.
  6. Run the case. Expected: PASS.
  7. `unzip -l build/packs/mesen-*.rppack | grep LICENSE`. Expected: one line.

- [ ] **Step 3: The bundle's text.** In `packaging/licenses/README.txt`, the LICENSING section becomes:

```text
RetroPlug's own source code is licensed under the MIT License
(see LICENSE-RetroPlug-MIT.txt).

The RetroPlug binaries in this download contain no GPL-3.0 code. The NES,
Game Boy Advance and Master System emulation (Mesen, GPL-3.0) is not part
of them: it is a separate pack, which carries its own licence.

The binaries bundle third-party components under their own licenses, all
documented in THIRD-PARTY-NOTICES.txt, among them the mGB Game Boy ROM
(GPL-2.0), included by its author's grant. The complete corresponding
source for this build is available at the URL above.
```

  Its opening line says "A Game Boy (LSDj / mGB) chiptune instrument, with the NES and more through packs".

  In `THIRD-PARTY-NOTICES.txt`:
  - The opening paragraphs say the binaries include the components below, each under its own license, and no GPL-3.0
    code: Mesen is a separate pack carrying its own licence.
  - Remove the `Mesen 2` inventory row.
  - Remove the "The GNU GPL v3 (the license of the RetroPlug binaries, and of Mesen 2) is in the accompanying file
    LICENSE-GPLv3.txt." paragraph and its rule line.
  - The mGB note keeps only "mGB is bundled with the express permission of its author (trash80)." The GPL-3.0
    incompatibility clause no longer applies.
  - Keep every other row and every license text.

- [ ] **Step 4: The licence agrees.** In `docs/downloadable-packs-loading-design.md`'s `pack.json` sample,
  `"license": "GPL-3.0-or-later"` becomes `"GPL-3.0-only"`. `packages/mesen/pack.json` already says so. The reason
  (upstream's `LICENSE` is the GPLv3 text and none of Mesen's own sources grants a later version) goes in the docs
  task.

- [ ] **Step 5: Commit.**

```bash
git add packages/mesen/LICENSE packaging/licenses/README.txt packaging/licenses/THIRD-PARTY-NOTICES.txt cmake/packs.cmake packages/native/test/packs/MesenPack.test.cpp docs/downloadable-packs-loading-design.md
git commit -m "licences: the Mesen pack carries its GPLv3 text; the release's bundle has no GPL-3.0 code"
```

  The `git mv` is already staged; `git status` must show `renamed: packaging/licenses/LICENSE-GPLv3.txt ->
  packages/mesen/LICENSE`.

---

### Task 6: Docs and verification

**Files:**
- Modify: `spec/00-overview.md`, `spec/01-architecture.md`, `spec/02-native-host.md`,
  `spec/06-build-test.md`, `spec/07-remaining-work.md`, `spec/09-cli-debugging.md`, `spec/14-hosts-harnesses.md`
- Modify: `README.md`, `AGENTS.md`
- Modify: `docs/downloadable-packs-loading-design.md`, `docs/downloadable-packs-part2-design.md`
- Modify: `docs/downloadable-packs-part2a-plan.md` (this plan's last two sections)

- [ ] **Step 1: spec/00 and spec/01.** Mesen is a pack, not a built-in. The shipped products link SameBoy's Game Boy,
  and the NES, GBA, SMS and GG come from the Mesen pack. Where the package layout lists `mesen`, say it is built only
  as a pack (and as the `dev` list's static library for the tests that include it).

- [ ] **Step 2: spec/02.** In the packs section:
  - **Discovery.** The `packs/` folder beside the binary (`moduleDir`, `bundledPackDirs`): version folders, offered
    after `RETROPLUG_PACK_PATH`'s. A bundled folder stands in for an installed pack and gives way silently to an
    explicit folder. `RETROPLUG_NO_BUNDLED_PACKS=1`. A plugin's folder is the one inside its bundle.
  - **The launch.** `RETROPLUG_PACKS_VERBOSE=1`.

- [ ] **Step 3: spec/06.**
  - **The packages / products.** The `dev` list: the union and the reference, what it is for, and that the shell's
    own tree is generated from it. `desktop` and `plugin` without `mesen`; the `packs-*` lists as those without
    `bliptoaster`. `retroplug_check_shipped`.
  - **Build.** `retroplug-dev-packs` and `RETROPLUG_DEV_PACKS`, with the release turning it off; a pack's `LICENSE`.
  - **Hosts and test tiers.**
    - Both runner modes now bundle the pack way.
    - The default runs on the desktop product with Mesen from beside the host.
    - `--packs` runs with both packs on the path and `RETROPLUG_NO_BUNDLED_PACKS=1`.
    - `retroplug-host` loads the launch packs.
  - **The Mesen consoles' build section.** The `on` mode counts the pack's module.
  - Keep `deps/mesen` and the vendored cores list as they are (2b moves them).

- [ ] **Step 4: spec/09 and spec/14.**
  - spec/09 section 4: Mesen's debugger is compiled into the Mesen pack's module, and a host has it when the pack is
    loaded (the CLI loads it from beside its binary).
  - spec/14: one paragraph in the hosts section. Every by-hand leg gets Mesen from beside its binary, with the same
    commands: the Reaper NES and SMS legs and `reaper:params-vrc7` from the VST3's bundle, the SDL legs and the
    hardware lab's CLI from `build/bin/packs/`, and a consumer's CLI from its synced `bin/packs/`.

- [ ] **Step 5: README and AGENTS.md.**
  - README: what ships (the binaries carry the Game Boy, and the NES and the rest come as the Mesen pack), the
    Building section's note that `build.sh` stages the Mesen pack in `build/bin/packs/`, and the License section's
    wording to match `packaging/licenses/README.txt`.
  - AGENTS.md:
    - The LTO line reads "**Mesen LTO (`RETROPLUG_MESEN_LTO`) stays off in the dev loop and on in a release's pack
      build**".
    - Add one rule under Workflow rules: "**No shipped product links a package only the `dev` list carries**: Mesen
      reaches a shipped binary as a pack (`retroplug_check_shipped`; [spec/06](../spec/06-build-test.md#the-packages))."
    - Keep the file under 200 lines.

- [ ] **Step 6: The designs.**
  - The loading design's road: part 2 "Built (2a): the shipped binaries carry no Mesen, and every host reads
    `packs/` beside its binary; 2b moves the repo", with a link to this plan.
  - The part 2 design:
    - Section 1's golden sentence becomes the products' rows. The rows of the shipped products' targets lose
      `rp.mesen.*`, and no row is added.
    - Section 2 gains the precedence sentence: a bundled folder is a development pack, so it stands in for an
      installed one, and it gives way silently to an explicit folder.
    - The `GPL-3.0-only` reason goes in section 1.

- [ ] **Step 7: spec/07.** In the Downloadable packs entry:
  - Part 2a is built, linking this plan; part 2b (the repo) is next.
  - Add "Open from part 2a", one sentence per design question confirmed in the next step.
  - Leave the Node entry and the `feature/web` note where they are.

- [ ] **Step 8: The plan's own sections.** Fill in "After the reviews". Confirm or drop each expected design question
  against the code.

- [ ] **Step 9: The verification.**
  1. Run, saving each log under `.superpowers/part2a/`:
     - `pnpm test`, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm check:docs`;
     - `pnpm test:native`, `pnpm test:native:packs`;
     - `pnpm test:ui`, `pnpm test:ui:packs`;
     - `pnpm test:plugin`;
     - `pnpm test:cli-ts`, `pnpm test:cli-ts:packs`;
     - `pnpm sdl:smoke`;
     - `tools/run-sanitizer.sh thread` and `tools/run-sanitizer.sh address`.

     Expected: every one passes, except the known machine-local `app-cores` GBA case in the native tiers.
  2. A parity, kit or render golden that moved is a real change: stop and report it with both hashes.
  3. The parallel tip-verify: `env -u RETROPLUG_RESOURCES_DIR TV_SKIP_SDLCTL=1 .superpowers/verify/tip-verify-par.sh`,
     run directory `.superpowers/verify/runs/part2a`, compared against `runs/m5d`. Expected: no failure the m5d run did
     not have, and the same skips.
  4. By hand, under the device guard, if Reaper is installed:
     - `pnpm reaper:n8-midi-timing` (a NES from the VST3 bundle's pack) and `pnpm reaper:sms-sync`. Expected: both
       pass as before.
     - `pnpm validate` if the validators are installed, the VST3 bundle now holding a `packs/` folder.
  5. `git status --short` shows nothing unexpected. Restore any of `tools/fixtures/.rp-test-build/{fail.test.js,
     helper.js,pass.test.js}` a run deleted, with `git restore`.

- [ ] **Step 10: Commit.**

```bash
git add spec/00-overview.md spec/01-architecture.md spec/02-native-host.md spec/06-build-test.md spec/07-remaining-work.md spec/09-cli-debugging.md spec/14-hosts-harnesses.md README.md AGENTS.md docs/downloadable-packs-loading-design.md docs/downloadable-packs-part2-design.md docs/downloadable-packs-part2a-plan.md
git commit -m "docs: part 2a, the shipped binaries carry no Mesen and every host reads the packs beside its binary"
```

---

### Task 7: The CI gate

This needs the user's approval to push. Once approved:
1. Push `feature/modularize`.
2. Run `gh workflow run build.yml --ref feature/modularize`.
3. Read every job.

What the jobs exercise:
- **Windows (`/W4 /WX`).**
  - `moduleDir`'s `GetModuleHandleExW` / `GetModuleFileNameW` and the `LPCWSTR` cast, and the verbose print's env
    read.
  - `test.bat`'s native and UI tiers now load the Mesen pack's DLL and TS halves. It is the first time a pack-loading
    tier runs on Windows CI (the pack modes were Linux-only).
  - The staging copies into `RetroPlug.vst3/Contents/x86_64-win/`.
- **macOS.**
  - `dladdr` on the executable and on the plugin modules.
  - The native and UI tiers with the pack loaded, which is also a first.
  - The bundle copies under `Contents/MacOS/`.
- **Linux and linux-arm64.**
  - Every tier.
  - `pnpm validate` with `packs/` inside the VST3 bundle.
  - `sdl:smoke`'s NES case (static libstdc++ beside the pack's dynamic one).
  - The configure's `shipped-dev-only` fixture.
- **The release workflow** is not run by this gate. Its edits are checked by reading, by the guard check run on the
  dev build's layout in Task 3, and by the next release run.

---

## After the reviews

What each task's review changed (the code as committed is the record; where it differs from the tasks above, it wins):
- **Task 1** (the lookup): `moduleDir` resolves symlinks on a Linux `.so` and on macOS too (`fs::canonical`), so a
  plugin reached through a symlink (the CLAP leg's `~/.clap` link) finds the packs beside its real file;
  `bundledPackDirs(binaryDir)` was factored out of the no-argument form and tested on a `TempDir`; the `RETROPLUG_PACK_PATH`-precedence
  case runs through the real environment; and a two-spellings case holds that one bundled folder given twice is one
  candidate.
- **Task 2** (the `dev` list): as planned. The follow-up reworded every comment and test title that meant the dev list
  but said desktop, and `generatedFrom` lost its identical-branch ternary. The shell-tree set (the `dev` list's
  `retroplug-app-modules`) stays in `all`, though after Task 3 no shipped binary embeds it.
- **Task 3** (the products and the staging): the `packs-settings` UI test was holding the page to the host's own report;
  it is now held to the mode's packs through the runners' define, renamed `__MODE_PACKS__` (it was `__PRELUDE_PACKS__`
  in the tasks above). `RETROPLUG_DEV_PACKS` moved to the root CMakeLists, and with it OFF `mesen` and
  `retroplug-mesen` are `EXCLUDE_FROM_ALL`, so a release compiles no Mesen (the Node addon pulls it back only when
  `RETROPLUG_NODE_ADDON=ON`). The stage script removes files gone from the source folder. The runners' "not staged" hint
  names a build dir only for `<build>/bin/<host>` inside the repo. A STATUS message says so when no Mesen pack exists
  on a platform.
- **Task 4** (the harnesses): the SDL smoke's NES case also requires `[NesN8FifoRole] FIFO attached`, which is the
  pack's NES system having loaded the ROM (with the pack off the screen is the non-blank Missing Packs dialog and the
  autoload still answers true). The sync lists the pack modules' runtime dependencies. `build-mesen-all-consoles.sh`
  has no `--on` flag (ON is the default, and any other `--` flag is refused), and its default build dir
  `build-mesen-all` can hold a stale cache from another checkout path: pass a fresh dir.
- **Task 5** (the licences): as planned.

## Design questions this plan found

Confirmed against the code (each is in spec/07's "Open from part 2a"):
- The authoring tools (`tools/author-*-rplg.js`) and the example sessions bundle against the shell's tree (the `dev`
  list), so their Mesen TS halves are their own copies while the native half comes from the pack the host loads. They
  run `retroplug-host`, which loads the launch packs and sets no `RETROPLUG_PACKS_DIR`, so they also read the user's
  installed packs. That works, and no tier exercises it.
- A bundled folder stands in for an installed pack of its id, so a developer's installed Mesen is shadowed by the
  build's in the dev loop; a shipped binary has no `packs/` folder.
- `retroplug-sdl` links libstdc++ statically and loads the Mesen pack, which links its own (M5a's open question). The
  smoke's NES case proves the pack loaded and its NES system loaded the ROM, not that audio played. The handheld's
  Mesen speed (LTO, PGO) is now the pack build's.
- Windows cannot replace a pack DLL a running DAW or test holds, so a rebuild's staging fails while one is open
  (reasoned, not yet seen: the Windows CI run is Task 7's).
- A release builds no Mesen at all, so `RETROPLUG_MESEN_LTO` is moot there until a release ships the pack (part 4).
- A release cut from this branch before part 4 has no NES, GBA, SMS or GG: there is no way yet to get the pack.
- The licence wording (`packaging/licenses`) no longer calls the binaries GPLv3 as a whole; whether mGB's GPL-2.0 ROM,
  embedded by its author's grant, needs other wording is the user's call before a release.
- The native and UI tiers' default mode now bundles the pack way, so no tier runs Mesen statically linked any more
  except the `dev` Catch2 binaries and the Node addon.

Found by the reviews:
- The `dev` list's shell-tree bundle set is built by `all`, though no shipped binary embeds it.
- A CLAP or VST3 reached through a symlink resolves to its real file, so the packs are looked for beside that file, not
  beside the link (which is what a user's `~/.clap` link wants, and a link to a plugin whose packs sit beside the link
  would not find them).

Dropped: none.
