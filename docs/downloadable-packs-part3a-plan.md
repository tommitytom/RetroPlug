# Downloadable packs part 3a: the SDK, and Mesen building on its own. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** RetroPlug's CI makes a pack SDK per platform, the Mesen repo (`tommitytom/RetroPlug-mesen`, mounted here at
`packages/mesen`) builds its pack and runs its tests against that SDK with no RetroPlug checkout, its own CI does so on
all four pack platforms, and RetroPlug's CI builds and tests Mesen against each of its own changes' SDK.

**Architecture:**
- **The SDK is a slice of this repo, in this repo's layout.** `retroplug-sdk-<platform>/` holds `cmake/` (the very
  `packages.cmake`, `packs.cmake` and `test-binary.cmake` the root configure includes, plus a config file),
  `packages/<name>/` for the packages a pack compiles against (`node-sdk`, `system`, `n8-wire`, `testing`) and the one
  it may bundle from (`tracker`'s TS), `tools/` (the halves build), `deps/` (reflect-cpp as patched, Catch2) and
  `bin/retroplug-cli`. Because the relative paths are the repo's, the shared CMake and the halves tool run unchanged
  from either; a file is not copied and edited, so the two cannot drift.
- **One target makes it.** `retroplug-sdk` (in no default target) stages `build/sdk/retroplug-sdk-<platform>/` with a
  CMake script and writes `build/sdk/retroplug-sdk-<platform>.tar.gz`. A tarball, so the CLI keeps its mode through a
  workflow artifact.
- **Mesen gains a second entry point.** A root `CMakeLists.txt` calls `find_package(RetroPlugSDK)` and
  `retroplug_package(mesen DIR ...)`, which adds the same `native/CMakeLists.txt` RetroPlug's configure adds. Two
  scripts drive it: `tools/fetch-sdk.sh` (the pinned SDK, or a local archive) and `tools/ci.sh` (configure, build, run
  the Catch2 binary and the CLI tests). RetroPlug's downstream job runs the same two scripts against the SDK its own run
  just made.
- **The proof is byte equality.** The pack built out of tree has the same `pack.json` and JS halves as the in-tree
  build, and renders an SMS song to the same WAV bytes.

**Tech Stack:** CMake (config package, `-P` scripts), Bash, Node (the halves tool, esbuild from npm), GitHub Actions,
`gh`.

---

## Where this sits

[The part 3 design](downloadable-packs-part3-design.md) sections 1 to 3 are this milestone. Part 2b made Mesen a
submodule (`e0032feae`, CI run 47417014370; the Mesen repo's `main` is `1c8bd73`).

**The user's decisions (2026-12-05), from the design:**
- The SDK is an archive per platform made by RetroPlug's CI, not a submodule of RetroPlug and not a RetroPlug build in a
  pack's CI.
- While RetroPlug is unreleased, a pack repo pins a RetroPlug commit in `sdk.json` and takes that run's workflow
  artifacts. Nothing is published as a release or prerelease.
- Everything that boots a NES, SMS or GBA leaves RetroPlug's suite, onto `retroplug-cli`'s SDK (3b). The template is
  in this repo, scaffolded by `retroplug-cli pack new` (3c).

**What exists (read before starting):**
- `cmake/packages.cmake` (2634 lines): `retroplug_package(<name>)` reads `packages/<name>/package.json` (its
  `retroplug.native` member) into global properties and adds `packages/<name>/native/` (binary dir
  `build/packages/<name>`). `RP_PACKAGES_DIR` is `${CMAKE_CURRENT_LIST_DIR}/../packages`. `retroplug_package_library`
  is at line 1334. Line 153-154 runs `${CMAKE_SOURCE_DIR}/cmake/bin2c.cmake` for embeds.
- `cmake/packs.cmake`: `RP_API_LEVEL` from `../packages/node-sdk/native/src/graph/rp_pack.h` (line 25),
  `RP_PACK_PLATFORM` (`linux-x64`, `linux-arm64`, `macos-universal`, `windows-x64`), `retroplug_pack_module` (the
  halves build at lines 202-215 runs `${CMAKE_SOURCE_DIR}/tools/build-pack-halves.mjs` and depends on
  `${CMAKE_SOURCE_DIR}/packages/retroplug/scripts/lib/contracts.mjs` and `.../host-modules.json`), and
  `retroplug_pack(<package>)` (line 360), which reads `${RP_PACKAGES_DIR}/${package}/pack.json`, `/LICENSE` and the
  package folder for `TS_HALVES`.
- `cmake/test-binary.cmake`: `retroplug_add_test_binary`, output `${CMAKE_BINARY_DIR}/bin`, links
  `Catch2::Catch2WithMain`.
- The root `CMakeLists.txt`: `CMAKE_CXX_STANDARD 20` (line 28), the static MSVC runtime (33-36), `-z noexecstack` on
  Linux (44-46), `NOMINMAX` on Windows (81-83), `/Zc:__cplusplus` on MSVC (92-94); Catch2 added at 297-301 with
  `CATCH_INSTALL_DOCS`/`EXTRAS` off; reflect-cpp comes from rpcpp's CPM (`deps/dpf.js/deps/rpcpp/CMakeLists.txt`,
  0.26.2, `REFLECTCPP_MSGPACK` off) and `cmake/reflectcpp-patch.cmake` patches it in `reflectcpp_SOURCE_DIR`
  (`build/_deps/reflectcpp-src`); the packages are added at 427-430; `packages/native` (which defines
  `retroplug-cli`) at 469.
- `tools/build-pack-halves.mjs`: `REPO` is the folder above `tools/`; it reads
  `packages/node-sdk/native/src/graph/rp_pack.h`, `packages/retroplug/host-modules.json`,
  `packages/retroplug/scripts/lib/contracts.mjs` (no imports of its own), every `packages/*/package.json` (to find
  `PACK_BUNDLED`'s files, all in `packages/tracker/ts`), `tools/ts-options.js` and `tools/esbuild-shared.js`;
  it requires `esbuild` from its own folder upward. The app, consoles and ui halves leave every contract module and
  `zod` external.
- The Mesen package's native half links `retroplug-system`, `retroplug-node-sdk`, `retroplug-n8-wire` and its core
  (`../deps/mesen`, which needs nothing from the system); `retroplug-mesen-test` adds `retroplug-testing-allocator` and
  three ROM paths under `${CMAKE_SOURCE_DIR}/resources/roms/` (`packages/mesen/native/CMakeLists.txt:81-83`). Every
  header it includes resolves under those four packages, `deps/mesen` and reflect-cpp.
- The Mesen TS halves import `@retroplug/core/configFields`, `/consoles`, `/definePackage`,
  `@retroplug/ui/contribution` and `zod`, all external.
- `retroplug-cli` is one binary (on Linux it needs `libffi.so.8` and `libasound.so.2`). A CLI test (`retroplug-cli
  [--pack <dir>] test <dir> [--out <dir>]`) imports `retroplug-cli`, and can `await import("pack:<id>/<half>")` a
  loaded pack's half: a probe on 2026-12-05 loaded `pack:mesen/app` and `pack:mesen/consoles`, and `pack:mesen/ui`
  was refused (`imports '@retroplug/ui/contribution', which is not a RetroPlug contract module`: the CLI serves no UI
  contract). `RETROPLUG_NO_BUNDLED_PACKS`, `RETROPLUG_PACKS_DIR`, `RETROPLUG_PACKS_CACHE_DIR` and
  `RETROPLUG_USER_CONFIG_DIR` keep a run off the user's packs and settings (`tools/run-cli-ts-tests.sh` sets them).
- `build.yml`: jobs `linux` (32 min on run 47417014370), `linux-arm64` (23), `windows` (41), `macos` (45, universal,
  `-DCMAKE_OSX_ARCHITECTURES="arm64;x86_64"`); each ends with `actions/upload-artifact@v7`. Windows builds with
  `build.bat`, which enters the MSVC environment through `vswhere` and `vcvars64.bat` (as `test.bat` does).

## Decisions this plan makes

- **The SDK mirrors the repo's layout** instead of a `cmake/sdk/` folder of moved functions (the design's wording):
  the shared files ship as they are, so "the same functions" holds by construction. `cmake/sdk/` holds only what is the
  SDK's own (its config file and its staging script).
- **Two small generalisations make the shared CMake work outside the repo.** `retroplug_package(<name> [DIR <dir>])`
  takes a package folder outside `packages/` and records every package's folder (`RP_PACKAGE_<name>_DIR`), which
  `retroplug_pack` reads instead of `${RP_PACKAGES_DIR}/<name>`; and the files the shared CMake runs are found from
  `CMAKE_CURRENT_FUNCTION_LIST_DIR`, not `CMAKE_SOURCE_DIR`. In RetroPlug both resolve to what they did.
- **The settings a pack must share with its host move to `cmake/toolchain-settings.cmake`** (C++20, the static MSVC
  runtime, `NOMINMAX`, `/Zc:__cplusplus`, `-z noexecstack`), included by the root after `project()` and by the SDK's
  config file.
- **The strict MSVC warning level is shared too**: `cmake/warning-flags.cmake` defines `retroplug_strict_warnings`
  (`/W4`, `/WX` unless `RETROPLUG_WERROR` is off, its `/wd` list, `_CRT_SECURE_NO_WARNINGS`), which `warnings.cmake`
  applies to RetroPlug's target list and the SDK's config applies at the end of a pack repo's configure to its package,
  pack module and test binary targets, so a pack that builds clean on its own builds clean in RetroPlug.
- **esbuild comes from npm at the version RetroPlug builds with**: the SDK carries a `package.json` naming it exactly,
  and `fetch-sdk.sh` runs `npm install` in the SDK folder. A pack repo needs Node, and no package manager of its own.
- **Deferred to 3c, where the template's out-of-tree typecheck needs them:** the contract `.d.ts` declarations and
  moving a pack's contract dependencies from `workspace:*` to `retroplug.requires` (design sections 1 and 2). 3a's
  out-of-tree build runs no package manager over Mesen's `package.json` and no `tsc`, so neither is on its path; the
  design is updated to say so.
- **Mesen's UI test (`ts/test/ui.test.ts`) stays in RetroPlug's pure tier until 3b**: its rows are the `ui` half,
  which the CLI cannot load. Its app-and-consoles half is restated as a CLI test.
- **The test ROMs Mesen uses are copied into the Mesen repo** (`test/roms/`: `bliptoaster.nes`, `smsggdj_v0_45.sms`,
  `.gg`, `.sav`), byte-identical to `resources/roms/`, and `retroplug-mesen-test` reads them there in both builds.
- **The downstream job is Linux x64 only**, after the `linux` job; the other platforms are the Mesen repo's matrix.
- **`sdk.json` cannot name the RetroPlug commit that carries the Mesen commit adding it** (the two would hash each
  other), so the pin lands one round later: Gate A pushes the SDK and the out-of-tree build, Gate B the Mesen repo's CI
  pinned to Gate A's RetroPlug commit.

## File structure

**RetroPlug:**
- Create `cmake/toolchain-settings.cmake`, `cmake/sdk.cmake` (the `retroplug-sdk` target),
  `cmake/sdk/RetroPlugSDKConfig.cmake`, `cmake/sdk/stage-sdk.cmake`.
- Modify `CMakeLists.txt` (include the two files; drop the moved settings), `cmake/packages.cmake`
  (`retroplug_package`'s `DIR`, `RP_PACKAGE_<name>_DIR`, `bin2c`'s path), `cmake/packs.cmake` (the package folder from
  the property, the tool paths from the function's file), `.github/workflows/build.yml` (the SDK artifacts and the
  `mesen-downstream` job).
- Docs: `spec/06-build-test.md`, `spec/07-remaining-work.md`, `docs/downloadable-packs-part3-design.md`,
  `docs/downloadable-packs-loading-design.md`.

**The Mesen repo (`packages/mesen`):**
- Create `CMakeLists.txt`, `tools/fetch-sdk.sh`, `tools/ci.sh`, `test/cli/pack.test.ts`, `test/roms/*`,
  `.github/workflows/ci.yml` and `sdk.json` (both at Gate B's round).
- Modify `native/CMakeLists.txt` (the ROM paths), `.gitignore`, `README.md`, `AGENTS.md`.

---

### Task 1: The shared CMake runs outside the repo (RetroPlug)

**Files:**
- Create: `cmake/toolchain-settings.cmake`
- Modify: `CMakeLists.txt:28,33-36,44-46,81-83,92-94`, `cmake/packages.cmake:68-90,153-154`,
  `cmake/packs.cmake:200-215,360-399`

- [ ] **Step 1: Record the packs' bytes before the change**

```bash
cmake --build build -j$(nproc)
node scripts/cmake-build.js retroplug-mesen-pack retroplug-bliptoaster-pack
mkdir -p .superpowers/part3a
(cd build/packs && find mesen bliptoaster -type f \( -name '*.js' -o -name pack.json \) | sort | xargs sha256sum) \
  > .superpowers/part3a/packs-before.txt
wc -l .superpowers/part3a/packs-before.txt
```
Expected: a line per `pack.json` and JS half of both packs (at least 7).

- [ ] **Step 2: Write `cmake/toolchain-settings.cmake`**

```cmake
# The compile settings a pack's module must share with the host that loads it (docs/downloadable-packs-loading-design.md
# section 2: the SDK fixes the toolchain per platform), and the root's other tree-wide settings that every target of
# ours compiles with. Included by the root CMakeLists.txt right after project(), and by the pack SDK's config file
# (cmake/sdk/RetroPlugSDKConfig.cmake), so a pack built against the SDK compiles as the in-tree pack does.

set(CMAKE_CXX_STANDARD 20)

# Windows/MSVC: the static CRT (/MT) across the whole tree, so each module has a heap of its own and everything linked
# into one agrees (LNK4098 otherwise). After project() so it wins over anything the vcpkg toolchain set during project
# init. CMP0091 NEW, which makes this the mechanism, is the including project's to set before project().
if(MSVC)
    set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>"
        CACHE STRING "MSVC runtime library" FORCE)
endif()

# A non-executable stack on Linux ELF outputs. Without it, one unmarked assembly object in WAMR (txiki's wasm runtime,
# invokeNative_em64_simd.s) leaks the "needs executable stack" attribute into every plugin .so we link, and Renoise
# refuses to dlopen such a module ("cannot enable executable stack as shared object requires").
if(CMAKE_SYSTEM_NAME STREQUAL "Linux")
    add_link_options(-Wl,-z,noexecstack)
endif()

# <windows.h> defines min()/max() macros that break std::numeric_limits<T>::max() and std::min/max. NOMINMAX suppresses
# them; unlike WIN32_LEAN_AND_MEAN it removes no headers, so it is global.
if(WIN32)
    add_compile_definitions(NOMINMAX)
endif()

# MSVC reports __cplusplus as 199711L regardless of /std:c++NN unless told otherwise; dpf-widgets' LVGL.hpp #errors when
# it sees < 201103L.
if(MSVC AND CMAKE_CXX_COMPILER_ID STREQUAL "MSVC")
    add_compile_options($<$<COMPILE_LANGUAGE:CXX>:/Zc:__cplusplus>)
endif()
```

- [ ] **Step 3: The root includes it**

In `CMakeLists.txt`, delete `set(CMAKE_CXX_STANDARD 20)` (line 28), the `if(MSVC) set(CMAKE_MSVC_RUNTIME_LIBRARY ...)`
block with its comment (30-36), the noexecstack block with its comment (38-46), the `NOMINMAX` block with its comment
(75-83; keep the separate `NOGDI` NOTE comment that follows it), and the `/Zc:__cplusplus` block with its comment
(90-94). Immediately after `project(${NAME})` add:

```cmake
# The tree-wide compile settings, shared with the pack SDK so a pack compiles as the host does
# (cmake/toolchain-settings.cmake).
include("${CMAKE_SOURCE_DIR}/cmake/toolchain-settings.cmake")
```
The `cmake_policy(SET CMP0091 NEW)` and `CMAKE_POLICY_DEFAULT_CMP0091` lines (14-15) and the build-type default stay
where they are: both must precede `project()`.

- [ ] **Step 4: `retroplug_package` takes `DIR` and records every package's folder**

In `cmake/packages.cmake`, change the header comment of `retroplug_package` (lines 61-67) to name the new form, and the
start of the function:

```cmake
# retroplug_package(<name> [DIR <folder>]): reads <folder>/package.json's manifest (packages/<name> by default) and,
# when the package has a native/CMakeLists.txt, adds it (its binary dir build/packages/<name>). Call it once per
# package, before any product that lists the package. DIR is for a package outside this repo's packages/: a pack repo
# building against the pack SDK (cmake/sdk/RetroPlugSDKConfig.cmake) adds its own package with it. Every package's
# folder is recorded as RP_PACKAGE_<name>_DIR, which retroplug_pack reads. A package whose targets are defined elsewhere
# (packages/native, the engine's own tree, whose CMakeLists the root adds) has no native/CMakeLists.txt, and this only
# reads its manifest.
```
(keep the existing paragraph about the variable scope after it), and:

```cmake
function(retroplug_package name)
    cmake_parse_arguments(P "" "DIR" "" ${ARGN})
    if(P_UNPARSED_ARGUMENTS)
        message(FATAL_ERROR "retroplug_package(${name}): unrecognised argument(s): ${P_UNPARSED_ARGUMENTS}")
    endif()
    # build/packages/<name> is the package's binary dir and build/packages/products holds the generated sources.
    if(name STREQUAL "products")
        ...unchanged...
    endif()
    if(P_DIR)
        get_filename_component(_dir "${P_DIR}" ABSOLUTE)
    else()
        set(_dir "${RP_PACKAGES_DIR}/${name}")
    endif()
    set(_manifest "${_dir}/package.json")
    ...unchanged existence check and twice-added check...
    set_property(GLOBAL PROPERTY RP_PACKAGE_${name}_DIR "${_dir}")
```
The rest of the function already uses `_dir` and `_manifest`. In the embeds block, replace both
`${CMAKE_SOURCE_DIR}/cmake/bin2c.cmake` with `${CMAKE_CURRENT_FUNCTION_LIST_DIR}/bin2c.cmake`.

- [ ] **Step 5: `packs.cmake` finds the package and its tools without `CMAKE_SOURCE_DIR`**

In `retroplug_pack_module`'s halves command (lines 202-215), replace each `${CMAKE_SOURCE_DIR}` with
`${CMAKE_CURRENT_FUNCTION_LIST_DIR}/..` (three paths: `tools/build-pack-halves.mjs` twice, `contracts.mjs`,
`host-modules.json`), and add above the `add_custom_command` a comment line:

```cmake
        # The tool and the contract lists are found from this file, not the source dir: the pack SDK ships this file in
        # the repo's layout (cmake/sdk/stage-sdk.cmake), so the same paths reach its copies.
```
Leave `cmake_language(DEFER DIRECTORY [[${CMAKE_SOURCE_DIR}]] ...)` as it is (the top-level directory is right in
both). In `retroplug_pack`, read the folder from the property:

```cmake
    get_property(_pkgdir GLOBAL PROPERTY RP_PACKAGE_${package}_DIR)
    if(NOT _pkgdir)
        message(FATAL_ERROR "retroplug_pack(${package}): retroplug_package(${package}) must come first")
    endif()
    if(NOT P_MANIFEST)
        set(P_MANIFEST "${_pkgdir}/pack.json")
    endif()
```
and use `${_pkgdir}` for the `LICENSE` check and copy and for `TS_HALVES` (the three `${RP_PACKAGES_DIR}/${package}`
spellings in the function). Update the function's header comment: "its pack.json template MANIFEST (`pack.json` in the
package's folder by default)".

- [ ] **Step 6: Reconfigure, build, and compare the packs' bytes**

```bash
cmake -S . -B build
cmake --build build -j$(nproc)
node scripts/cmake-build.js retroplug-mesen-pack retroplug-bliptoaster-pack
(cd build/packs && find mesen bliptoaster -type f \( -name '*.js' -o -name pack.json \) | sort | xargs sha256sum) \
  > .superpowers/part3a/packs-after.txt
diff .superpowers/part3a/packs-before.txt .superpowers/part3a/packs-after.txt && echo SAME
```
Expected: the configure succeeds (its configure-time checks included), and `SAME`.

- [ ] **Step 7: Run the tier that loads the packs**

```bash
node scripts/cmake-build.js retroplug-packs-test && build/bin/retroplug-packs-test
pnpm check:boundaries
```
Expected: `All tests passed`, and the boundary check exits 0.

- [ ] **Step 8: Commit**

```bash
git add cmake/toolchain-settings.cmake CMakeLists.txt cmake/packages.cmake cmake/packs.cmake
git commit -m "cmake: the settings a pack shares with its host, and the pack functions, run outside the repo"
```

### Task 2: The SDK target (RetroPlug)

**Files:**
- Create: `cmake/sdk/RetroPlugSDKConfig.cmake`, `cmake/sdk/stage-sdk.cmake`, `cmake/sdk.cmake`
- Modify: `CMakeLists.txt` (its last line)

- [ ] **Step 1: Write `cmake/sdk/RetroPlugSDKConfig.cmake`** (it runs from the SDK folder, never from the repo)

```cmake
# The pack SDK's CMake package (docs/downloadable-packs-part3-design.md section 1): what a pack repo's root
# CMakeLists.txt finds with find_package(RetroPlugSDK) (RetroPlugSDK_DIR = <sdk>/cmake). It runs from an SDK folder that
# cmake/sdk/stage-sdk.cmake made, which holds this repo's files in this repo's layout, so the functions it includes are
# RetroPlug's own: retroplug_package (a pack repo adds its package with DIR), retroplug_package_library, retroplug_pack
# and retroplug_add_test_binary. It defines the targets a pack compiles against, each built from source in the pack's
# own build (a pack links its own static copies): retroplug-node-sdk, retroplug-system, retroplug-n8-wire, the test
# helpers (retroplug-testing, retroplug-testing-allocator), reflect-cpp as RetroPlug patches it, and Catch2.
#
# The including project sets CMP0091 NEW before project() (cmake_minimum_required 3.15 or later does), and its build
# type; this file brings the rest of the settings a pack shares with its host (toolchain-settings.cmake).
get_filename_component(RP_SDK_ROOT "${CMAKE_CURRENT_LIST_DIR}/.." ABSOLUTE)
file(READ "${RP_SDK_ROOT}/retroplug-sdk.json" _rp_sdk_json)
string(JSON RP_SDK_PLATFORM GET "${_rp_sdk_json}" platform)
string(JSON RP_SDK_COMMIT GET "${_rp_sdk_json}" commit)
message(STATUS "RetroPlug SDK ${RP_SDK_PLATFORM} at RetroPlug ${RP_SDK_COMMIT} (${RP_SDK_ROOT})")

# The vendored projects below may declare an older minimum; the static runtime must still reach them.
set(CMAKE_POLICY_DEFAULT_CMP0091 NEW)
include("${RP_SDK_ROOT}/cmake/toolchain-settings.cmake")

# The halves build (tools/build-pack-halves.mjs) runs on Node with the esbuild the SDK names (its package.json), which
# tools/fetch-sdk.sh in a pack repo installs with npm. Checked here, or Node would find whichever esbuild sits above.
find_program(NODE_EXECUTABLE node REQUIRED)
if(NOT EXISTS "${RP_SDK_ROOT}/node_modules/esbuild/package.json")
    message(FATAL_ERROR "RetroPlugSDK: ${RP_SDK_ROOT} has no esbuild installed; run "
                        "`npm install --prefix ${RP_SDK_ROOT}` (a pack repo's tools/fetch-sdk.sh does)")
endif()

# reflect-cpp, configured as rpcpp configures it (JSON only, its bundled yyjson), position-independent as RetroPlug's
# root makes it, since it is linked into the pack's module.
set(REFLECTCPP_MSGPACK OFF CACHE BOOL "" FORCE)
add_subdirectory("${RP_SDK_ROOT}/deps/reflectcpp" "${CMAKE_BINARY_DIR}/retroplug-sdk/reflectcpp" EXCLUDE_FROM_ALL)
set_target_properties(reflectcpp PROPERTIES POSITION_INDEPENDENT_CODE ON)

set(CATCH_INSTALL_DOCS   OFF CACHE BOOL "" FORCE)
set(CATCH_INSTALL_EXTRAS OFF CACHE BOOL "" FORCE)
add_subdirectory("${RP_SDK_ROOT}/deps/catch2" "${CMAKE_BINARY_DIR}/retroplug-sdk/catch2" EXCLUDE_FROM_ALL)

include("${RP_SDK_ROOT}/cmake/packages.cmake")
include("${RP_SDK_ROOT}/cmake/packs.cmake")
include("${RP_SDK_ROOT}/cmake/test-binary.cmake")
if(NOT RP_PACK_PLATFORM STREQUAL RP_SDK_PLATFORM)
    message(FATAL_ERROR "RetroPlugSDK: this SDK is for ${RP_SDK_PLATFORM}, and this build makes ${RP_PACK_PLATFORM} "
                        "packs (fetch the SDK for this platform)")
endif()

# In the root configure's order: the node SDK first, every other library being built on it.
foreach(_rp_sdk_package node-sdk testing system n8-wire)
    retroplug_package(${_rp_sdk_package})
endforeach()

set(RetroPlugSDK_FOUND TRUE)
```

- [ ] **Step 2: Write `cmake/sdk/stage-sdk.cmake`**

```cmake
# Stages the pack SDK (docs/downloadable-packs-part3-design.md section 1) and writes its archive. Run by the
# retroplug-sdk target (cmake/sdk.cmake) as a script:
#
#   cmake -DREPO=<repo> -DOUT_DIR=<build/sdk/retroplug-sdk-<platform>> -DARCHIVE=<...tar.gz> -DPLATFORM=<platform>
#         -DCLI=<retroplug-cli> -DREFLECTCPP_SOURCE_DIR=<dir> -DESBUILD_VERSION=<x.y.z> -DAPI_LEVEL=<n>
#         -DCOMPILER=<id version> -P cmake/sdk/stage-sdk.cmake
#
# The folder keeps this repo's layout, so cmake/packages.cmake, cmake/packs.cmake and tools/build-pack-halves.mjs find
# their neighbours from an SDK exactly as from the repo. What it holds is what a pack compiles against and nothing more;
# a file a pack's build needs and this list lacks fails the out-of-tree build (RetroPlug CI's mesen-downstream job).
foreach(_v REPO OUT_DIR ARCHIVE PLATFORM CLI REFLECTCPP_SOURCE_DIR ESBUILD_VERSION API_LEVEL COMPILER)
    if(NOT DEFINED ${_v} OR "${${_v}}" STREQUAL "")
        message(FATAL_ERROR "stage-sdk.cmake: -D${_v}=... is required")
    endif()
endforeach()
file(REMOVE_RECURSE "${OUT_DIR}")
file(MAKE_DIRECTORY "${OUT_DIR}")

# The CMake package and the functions RetroPlug's configure uses.
file(COPY "${REPO}/cmake/sdk/RetroPlugSDKConfig.cmake" "${REPO}/cmake/toolchain-settings.cmake"
          "${REPO}/cmake/packages.cmake" "${REPO}/cmake/packs.cmake" "${REPO}/cmake/test-binary.cmake"
          "${REPO}/cmake/pack-archive.cmake" "${REPO}/cmake/bin2c.cmake"
     DESTINATION "${OUT_DIR}/cmake")

# The packages a pack's native half compiles against, and the test helpers its test binary may link.
foreach(_p node-sdk system n8-wire testing)
    file(COPY "${REPO}/packages/${_p}/package.json" "${REPO}/packages/${_p}/native"
         DESTINATION "${OUT_DIR}/packages/${_p}")
endforeach()
# The package PACK_BUNDLED's modules live in (a pack may bundle its own copy of them), without its tests.
file(COPY "${REPO}/packages/tracker/package.json" "${REPO}/packages/tracker/ts"
     DESTINATION "${OUT_DIR}/packages/tracker" PATTERN "test" EXCLUDE)

# The halves build and what it reads.
file(COPY "${REPO}/tools/build-pack-halves.mjs" "${REPO}/tools/ts-options.js" "${REPO}/tools/esbuild-shared.js"
     DESTINATION "${OUT_DIR}/tools")
file(COPY "${REPO}/packages/retroplug/host-modules.json" DESTINATION "${OUT_DIR}/packages/retroplug")
file(COPY "${REPO}/packages/retroplug/scripts/lib/contracts.mjs"
     DESTINATION "${OUT_DIR}/packages/retroplug/scripts/lib")

# reflect-cpp as the configure patched it (cmake/reflectcpp-patch.cmake), and Catch2: their sources and build, not
# their tests, docs or history.
file(COPY "${REFLECTCPP_SOURCE_DIR}/CMakeLists.txt" "${REFLECTCPP_SOURCE_DIR}/LICENSE"
          "${REFLECTCPP_SOURCE_DIR}/reflectcpp-config.cmake.in" "${REFLECTCPP_SOURCE_DIR}/vcpkg.json"
          "${REFLECTCPP_SOURCE_DIR}/include" "${REFLECTCPP_SOURCE_DIR}/src"
     DESTINATION "${OUT_DIR}/deps/reflectcpp")
file(COPY "${REPO}/deps/catch2/CMakeLists.txt" "${REPO}/deps/catch2/LICENSE.txt" "${REPO}/deps/catch2/CMake"
          "${REPO}/deps/catch2/src" "${REPO}/deps/catch2/extras"
     DESTINATION "${OUT_DIR}/deps/catch2")

# The CLI a pack's tests run on (file(COPY) keeps its permissions), and RetroPlug's licence.
file(COPY "${CLI}" DESTINATION "${OUT_DIR}/bin")
file(COPY "${REPO}/LICENSE" DESTINATION "${OUT_DIR}")

# esbuild, at the version this build bundles with, for npm to install beside the tool.
file(WRITE "${OUT_DIR}/package.json" "{
  \"private\": true,
  \"description\": \"The RetroPlug pack SDK's Node dependencies: the esbuild its halves build runs on\",
  \"dependencies\": { \"esbuild\": \"${ESBUILD_VERSION}\" }
}
")

# What the SDK is: the commit (and whether its tree was dirty, deps/sameboy's configure patches aside), the API level,
# the platform and the compiler its CLI was built with.
execute_process(COMMAND git -C "${REPO}" rev-parse HEAD OUTPUT_VARIABLE _commit OUTPUT_STRIP_TRAILING_WHITESPACE
                RESULT_VARIABLE _rc)
if(NOT _rc EQUAL 0)
    message(FATAL_ERROR "stage-sdk.cmake: git rev-parse HEAD failed in ${REPO}")
endif()
execute_process(COMMAND git -C "${REPO}" status --porcelain --ignore-submodules=dirty
                OUTPUT_VARIABLE _status OUTPUT_STRIP_TRAILING_WHITESPACE)
if(_status STREQUAL "")
    set(_dirty false)
else()
    set(_dirty true)
endif()
file(WRITE "${OUT_DIR}/retroplug-sdk.json" "{
  \"commit\": \"${_commit}\",
  \"dirty\": ${_dirty},
  \"apiLevel\": ${API_LEVEL},
  \"platform\": \"${PLATFORM}\",
  \"compiler\": \"${COMPILER}\",
  \"esbuild\": \"${ESBUILD_VERSION}\"
}
")

# The archive: one top folder, as tools/fetch-sdk.sh in a pack repo extracts it (--strip-components=1).
get_filename_component(_parent "${OUT_DIR}" DIRECTORY)
get_filename_component(_name "${OUT_DIR}" NAME)
file(REMOVE "${ARCHIVE}.tmp")
execute_process(COMMAND "${CMAKE_COMMAND}" -E tar czf "${ARCHIVE}.tmp" "${_name}" WORKING_DIRECTORY "${_parent}"
                RESULT_VARIABLE _rc)
if(NOT _rc EQUAL 0)
    message(FATAL_ERROR "stage-sdk.cmake: could not write ${ARCHIVE}")
endif()
file(RENAME "${ARCHIVE}.tmp" "${ARCHIVE}")
message(STATUS "stage-sdk.cmake: wrote ${ARCHIVE}")
```

- [ ] **Step 3: Write `cmake/sdk.cmake`, and include it last in the root**

```cmake
# retroplug-sdk: the pack SDK for this build's platform (docs/downloadable-packs-part3-design.md section 1), staged at
# build/sdk/retroplug-sdk-<platform>/ and archived beside it (cmake/sdk/stage-sdk.cmake). In no default target: CI
# builds it by name after the build (build.yml uploads the archive), as can a developer who builds a pack against it.
# A platform with no pack folder has no SDK. Included last by the root, after packages/native defines retroplug-cli.
if(NOT RP_PACK_PLATFORM)
    return()
endif()
file(READ "${CMAKE_SOURCE_DIR}/node_modules/esbuild/package.json" _rp_esbuild_json)
string(JSON _rp_esbuild_version GET "${_rp_esbuild_json}" version)
set(_rp_sdk_dir "${CMAKE_BINARY_DIR}/sdk/retroplug-sdk-${RP_PACK_PLATFORM}")
add_custom_target(retroplug-sdk
    COMMAND "${CMAKE_COMMAND}" "-DREPO=${CMAKE_SOURCE_DIR}" "-DOUT_DIR=${_rp_sdk_dir}" "-DARCHIVE=${_rp_sdk_dir}.tar.gz"
            "-DPLATFORM=${RP_PACK_PLATFORM}" "-DCLI=$<TARGET_FILE:retroplug-cli>"
            "-DREFLECTCPP_SOURCE_DIR=${reflectcpp_SOURCE_DIR}" "-DESBUILD_VERSION=${_rp_esbuild_version}"
            "-DAPI_LEVEL=${RP_API_LEVEL}" "-DCOMPILER=${CMAKE_CXX_COMPILER_ID} ${CMAKE_CXX_COMPILER_VERSION}"
            -P "${CMAKE_SOURCE_DIR}/cmake/sdk/stage-sdk.cmake"
    COMMENT "Staging the pack SDK (retroplug-sdk-${RP_PACK_PLATFORM})"
    VERBATIM)
add_dependencies(retroplug-sdk retroplug-cli)
```
At the end of the root `CMakeLists.txt`:

```cmake
# The pack SDK a pack repo builds against (cmake/sdk.cmake), built by name.
include(cmake/sdk.cmake)
```

- [ ] **Step 4: Build it and look inside**

```bash
cmake -S . -B build && cmake --build build --target retroplug-sdk -j$(nproc)
ls build/sdk/
cat build/sdk/retroplug-sdk-linux-x64/retroplug-sdk.json
tar -tzf build/sdk/retroplug-sdk-linux-x64.tar.gz | sed 's|/.*||' | sort -u
du -sh build/sdk/retroplug-sdk-linux-x64.tar.gz
```
Expected: the folder and `retroplug-sdk-linux-x64.tar.gz`; the JSON names `HEAD`, `apiLevel` 3, `linux-x64`, a GNU
compiler and esbuild `0.28.1`; one top folder, `retroplug-sdk-linux-x64`; an archive of roughly 10 to 20 MB.

- [ ] **Step 5: Commit**

```bash
git add cmake/sdk.cmake cmake/sdk/RetroPlugSDKConfig.cmake cmake/sdk/stage-sdk.cmake CMakeLists.txt
git commit -m "cmake: retroplug-sdk stages the pack SDK and its archive"
```

### Task 3: Mesen builds and tests against the SDK (the Mesen repo, then RetroPlug's pointer)

Work inside `packages/mesen` (its own repo, on `main`), committing there; RetroPlug's pointer is bumped at the end.
Check `git -C packages/mesen status` is clean and on `main` at `1c8bd73` before starting.

**Files (all in `packages/mesen`):**
- Create: `CMakeLists.txt`, `tools/fetch-sdk.sh`, `tools/ci.sh`, `test/cli/pack.test.ts`, `test/roms/` (four files)
- Modify: `native/CMakeLists.txt:79-83`, `.gitignore`, `README.md`, `AGENTS.md`

- [ ] **Step 1: Copy the test ROMs**

```bash
mkdir -p packages/mesen/test/roms
cp resources/roms/bliptoaster.nes resources/roms/smsggdj_v0_45.sms resources/roms/smsggdj_v0_45.gg \
   resources/roms/smsggdj_v0_45.sav packages/mesen/test/roms/
chmod 644 packages/mesen/test/roms/*
roms="bliptoaster.nes smsggdj_v0_45.sms smsggdj_v0_45.gg smsggdj_v0_45.sav"
diff <(cd resources/roms && sha256sum $roms) <(cd packages/mesen/test/roms && sha256sum $roms) && echo SAME
```
Expected: `SAME`. Append to `packages/mesen/.gitattributes`:

```
# The test ROMs are binary; never diffed or converted.
*.nes   binary
*.sms   binary
*.gg    binary
*.sav   binary
# The scripts run in Git Bash on Windows runners, whose checkout converts line endings (core.autocrlf).
*.sh    text eol=lf
```

- [ ] **Step 2: `retroplug-mesen-test` reads them there**

In `packages/mesen/native/CMakeLists.txt`, the test binary's `DEFS`:

```cmake
    DEFS     RP_BLIPTOASTER_ROM_PATH="${CMAKE_CURRENT_SOURCE_DIR}/../test/roms/bliptoaster.nes"
             RP_SMS_ROM_PATH="${CMAKE_CURRENT_SOURCE_DIR}/../test/roms/smsggdj_v0_45.sms"
             RP_GG_ROM_PATH="${CMAKE_CURRENT_SOURCE_DIR}/../test/roms/smsggdj_v0_45.gg")
```
and above `retroplug_add_test_binary(`, after the existing comment paragraph, the line:

```cmake
# Its ROMs are this repo's own copies (test/roms/), so it builds the same in RetroPlug's checkout and on its own.
```
Also replace the file's first-paragraph phrase "Added by retroplug_package(mesen) (cmake/packages.cmake)." with
"Added by retroplug_package(mesen): RetroPlug's configure in its checkout, or this repo's root CMakeLists.txt against
the pack SDK."

- [ ] **Step 3: Write the root `CMakeLists.txt`**

```cmake
# The Mesen pack built on its own, against RetroPlug's pack SDK (RetroPlug's docs/downloadable-packs-part3-design.md):
# tools/fetch-sdk.sh fetches the SDK sdk.json pins, and tools/ci.sh configures this file with RetroPlugSDK_DIR set to
# its cmake/ folder. In a RetroPlug checkout, which mounts this repo at packages/mesen, RetroPlug's own configure adds
# native/ directly and never reads this file.
cmake_minimum_required(VERSION 3.27...3.31)  # 3.27: what RetroPlug's root requires; it also sets CMP0091 NEW

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type (Release, Debug, RelWithDebInfo, MinSizeRel)" FORCE)
endif()

project(retroplug-mesen LANGUAGES C CXX)

find_package(RetroPlugSDK REQUIRED CONFIG)
# native/CMakeLists.txt: the core, the retroplug-mesen library, retroplug-mesen-test and retroplug-mesen-pack (with
# its -archive), staged at build/packs/mesen/<version>/ as RetroPlug's build stages it.
retroplug_package(mesen DIR "${CMAKE_CURRENT_SOURCE_DIR}")
```

- [ ] **Step 4: Write `tools/fetch-sdk.sh`** (mode 755)

```bash
#!/usr/bin/env bash
# Fetches the RetroPlug pack SDK this repo builds against into a folder, for tools/ci.sh (RetroPlug's
# docs/downloadable-packs-part3-design.md section 1). The SDK is the retroplug-sdk-<platform> artifact of RetroPlug's
# build.yml run for the commit sdk.json pins: one retroplug-sdk-<platform>.tar.gz. With RETROPLUG_SDK_ARCHIVE set, that
# local archive is used instead (RetroPlug's own CI passes the one its run just made; a RetroPlug build's is
# build/sdk/retroplug-sdk-<platform>.tar.gz, from its retroplug-sdk target). Then npm installs the esbuild the SDK
# names.
#
#   tools/fetch-sdk.sh <out dir> [<platform>]
#
# <platform> defaults to this machine's: linux-x64, linux-arm64, macos-universal or windows-x64. The download needs gh,
# signed in (GH_TOKEN in CI).
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out="${1:?usage: tools/fetch-sdk.sh <out dir> [<platform>]}"
platform="${2:-}"
if [ -z "$platform" ]; then
	case "$(uname -s)-$(uname -m)" in
		Linux-x86_64) platform=linux-x64 ;;
		Linux-aarch64 | Linux-arm64) platform=linux-arm64 ;;
		Darwin-*) platform=macos-universal ;;
		MINGW*-x86_64 | MSYS*-x86_64 | CYGWIN*-x86_64) platform=windows-x64 ;;
		*) echo "fetch-sdk: no pack platform for $(uname -s) $(uname -m)" >&2; exit 2 ;;
	esac
fi
name="retroplug-sdk-$platform"
# json <file> <member>: one member of a JSON file.
json() {
	node -e 'console.log(require(require("path").resolve(process.argv[1]))[process.argv[2]])' "$1" "$2"
}

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
if [ -n "${RETROPLUG_SDK_ARCHIVE:-}" ]; then
	archive="$RETROPLUG_SDK_ARCHIVE"
else
	repo="$(json "$here/sdk.json" repo)"
	commit="$(json "$here/sdk.json" commit)"
	run="$(gh run list -R "$repo" --workflow build.yml --commit "$commit" --status success --limit 1 \
		--json databaseId --jq '.[0].databaseId // empty')"
	if [ -z "$run" ]; then
		echo "fetch-sdk: $repo has no green build.yml run for $commit (re-run it, or bump sdk.json)" >&2
		exit 1
	fi
	gh run download "$run" -R "$repo" -n "$name" -D "$work/download"
	archive="$work/download/$name.tar.gz"
fi
[ -f "$archive" ] || { echo "fetch-sdk: no archive at $archive" >&2; exit 1; }

rm -rf "$out"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
# Extracted from its own folder by a relative name: GNU tar reads a Windows drive letter (C:...) as a remote host.
(cd "$(dirname "$archive")" && tar -xzf "$(basename "$archive")" -C "$out" --strip-components=1)
got="$(json "$out/retroplug-sdk.json" platform)"
if [ "$got" != "$platform" ]; then
	echo "fetch-sdk: the archive is for $got, not $platform" >&2
	exit 1
fi
npm install --prefix "$out" --no-audit --no-fund --loglevel=error
echo "fetch-sdk: $name at RetroPlug $(json "$out/retroplug-sdk.json" commit), in $out"
```

- [ ] **Step 5: Write `tools/ci.sh`** (mode 755)

```bash
#!/usr/bin/env bash
# Builds and tests this pack on its own against a RetroPlug pack SDK (tools/fetch-sdk.sh): the pack and its .rppack,
# retroplug-mesen-test, and the CLI tests (test/cli) on the SDK's retroplug-cli with the built pack on its pack path.
# The repo's CI runs it on every pack platform against the SDK sdk.json pins, and RetroPlug's CI runs it against
# the SDK each of its own runs makes (its mesen-downstream job).
#
#   tools/ci.sh <sdk dir> <build dir>
#
# Needs CMake 3.27+, Ninja, a C++20 compiler (in the MSVC environment on Windows) and Node.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
sdk="$(cd "${1:?usage: tools/ci.sh <sdk dir> <build dir>}" && pwd)"
mkdir -p "${2:?usage: tools/ci.sh <sdk dir> <build dir>}"
build="$(cd "$2" && pwd)"
# json <file> <member>: one member of a JSON file.
json() {
	node -e 'console.log(require(require("path").resolve(process.argv[1]))[process.argv[2]])' "$1" "$2"
}

[ -f "$sdk/retroplug-sdk.json" ] || { echo "ci: $sdk is not a RetroPlug SDK (no retroplug-sdk.json)" >&2; exit 2; }
platform="$(json "$sdk/retroplug-sdk.json" platform)"
echo "ci: RetroPlug SDK $platform at $(json "$sdk/retroplug-sdk.json" commit)"

args=(-S "$here" -B "$build" -G Ninja -DCMAKE_BUILD_TYPE=Release "-DRetroPlugSDK_DIR=$sdk/cmake")
if [ "$platform" = macos-universal ]; then args+=("-DCMAKE_OSX_ARCHITECTURES=arm64;x86_64"); fi
cmake "${args[@]}"
jobs="${NUMBER_OF_PROCESSORS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu)}"
cmake --build "$build" --target retroplug-mesen-pack-archive retroplug-mesen-test -j "$jobs"

exe=""
if [ "$platform" = windows-x64 ]; then exe=".exe"; fi
"$build/bin/retroplug-mesen-test$exe"

# The CLI tests run from the repo's root (their ROM paths are relative to it), with the built version folder as their
# one pack and nothing of the user's: no packs beside the CLI, an empty installed-packs root, no settings.
pack="$build/packs/mesen/$(json "$here/pack.json" version)"
home="$build/cli-home"
rm -rf "$home"
mkdir -p "$home"
cd "$here"
RETROPLUG_NO_BUNDLED_PACKS=1 RETROPLUG_PACKS_DIR="$home/packs" RETROPLUG_PACKS_CACHE_DIR="$home/packs-cache" \
	RETROPLUG_USER_CONFIG_DIR="$home/config" \
	"$sdk/bin/retroplug-cli$exe" --pack "$pack" test test/cli --out "$build/cli-test"
echo "ci: passed ($platform)"
```

- [ ] **Step 6: Write `test/cli/pack.test.ts`**

```ts
// The pack built on its own and loaded by the SDK's retroplug-cli (tools/ci.sh puts its version folder on the pack
// path): its consoles boot and play through the CLI's public SDK, and its app and consoles halves load as a pack's
// halves do. The SDK's CLI is built without Mesen, so a NES or SMS system that boots at all is the pack's. Run from the
// repo's root, which the ROM paths are relative to.
import { test, expect, bootSession, Timeline, renderTimeline } from "retroplug-cli";
import type { ApuState } from "retroplug-cli";

const NES = "test/roms/bliptoaster.nes";

test("the NES boots BlipToaster from the pack, and a channel 1 note drives pulse 1", () => {
  const s = bootSession();
  const id = s.project.systems.addSystem(NES);
  expect(id != null).toBe(true);
  let apu: ApuState | null = null;
  const tl = new Timeline().midi(200, [0x90, 64, 0x7f]).at(600, (sess) => (apu = sess.backend.getApuState(id!)));
  renderTimeline(s, tl, { durationMs: 700, warmupMs: 1000 });
  s.project.systems.removeSystem(id!);
  expect(apu!.pulse1.period).toBeGreaterThan(0);
  expect(apu!.pulse1.envelopeVolume).toBeGreaterThan(0);
});

const SMS_GG = [["Master System", "test/roms/smsggdj_v0_45.sms"], ["Game Gear", "test/roms/smsggdj_v0_45.gg"]];
for (const [name, rom] of SMS_GG) {
  test(`the ${name} boots smsggdj from the pack and renders a second of audio`, () => {
    const s = bootSession();
    const id = s.project.systems.addSystem(rom);
    expect(id != null).toBe(true);
    const pcm = s.audio.renderAudio(1000);
    s.project.systems.removeSystem(id!);
    expect(pcm.length).toBe(2 * 44100);
    expect(pcm.every((v) => Number.isFinite(v))).toBe(true);
  });
}

test("the app and consoles halves load: the NES's real-cart opt-out is a mesen role field, on by default", async () => {
  // RetroPlug's ui.test.ts holds the Drive Real Cart row to the same field; the ui half needs the UI's contract
  // modules, which the CLI does not serve, so that half stays there until the tests move (part 3b).
  const { MESEN_ROLE } = await import("pack:mesen/app");
  const consoles = (await import("pack:mesen/consoles")).default;
  const nes = consoles.consoles.find((d) => d.platforms.some((p) => p.id === "nes"));
  expect(nes !== undefined).toBe(true);
  const optOut = nes.platforms.find((p) => p.id === "nes").realCartOptOut;
  expect(typeof optOut).toBe("string");
  expect(MESEN_ROLE.schema.parse({})[optOut]).toBe(true);
});
```

- [ ] **Step 7: Ignore what the scripts write**

Append to `packages/mesen/.gitignore`:

```
# tools/fetch-sdk.sh's default folder and a local build, when this repo is checked out on its own
.retroplug-sdk/
build/
# what retroplug-cli writes beside the parent of a test folder that imports its SDK (the declarations, for an editor)
test/sdk/
```

- [ ] **Step 8: Run it from a folder outside RetroPlug, against the SDK from Task 2**

The proof must not see RetroPlug's tree (Node would otherwise find RetroPlug's `node_modules` above the SDK), so both
the SDK and a copy of the working tree go under `/tmp`:

```bash
rm -rf /tmp/rp3a && mkdir -p /tmp/rp3a
cp -r packages/mesen /tmp/rp3a/mesen && rm -rf /tmp/rp3a/mesen/node_modules /tmp/rp3a/mesen/.git
RETROPLUG_SDK_ARCHIVE="$PWD/build/sdk/retroplug-sdk-linux-x64.tar.gz" /tmp/rp3a/mesen/tools/fetch-sdk.sh /tmp/rp3a/sdk
/tmp/rp3a/mesen/tools/ci.sh /tmp/rp3a/sdk /tmp/rp3a/build 2>&1 | tee .superpowers/part3a/oot-ci.txt | tail -30
```
Expected: `fetch-sdk: retroplug-sdk-linux-x64 at RetroPlug <HEAD>`, then the configure, the build, `All tests passed`
from `retroplug-mesen-test`, `PASS: 1/1 test file(s) ok` (4 cases), and `ci: passed (linux-x64)`. A configure error
naming a missing file means `stage-sdk.cmake`'s list lacks it: add it there (Task 2's file), rebuild `retroplug-sdk`,
and run this step again. A CLI case that fails is a real failure: run the same case against the in-tree pack
(`build/bin/retroplug-cli --pack build/packs/mesen/0.1.0 test packages/mesen/test/cli --out /tmp/rp3a/intree` from
`packages/mesen`) to tell a test mistake from an SDK difference, and fix the test only if it fails there too.

- [ ] **Step 9: The out-of-tree pack is the in-tree pack**

```bash
for f in pack.json js/app.js js/consoles.js js/ui.js; do
  cmp "build/packs/mesen/0.1.0/$f" "/tmp/rp3a/build/packs/mesen/0.1.0/$f" && echo "same $f"
done
render() {  # <pack dir> <out wav>
  mkdir -p /tmp/rp3a/render-home && RETROPLUG_DETERMINISTIC=1 RETROPLUG_NO_BUNDLED_PACKS=1 \
    RETROPLUG_PACKS_DIR=/tmp/rp3a/render-home/packs RETROPLUG_PACKS_CACHE_DIR=/tmp/rp3a/render-home/cache \
    RETROPLUG_USER_CONFIG_DIR=/tmp/rp3a/render-home/config build/bin/retroplug-cli --pack "$1" render \
    resources/roms/smsggdj_v0_45.sms --sav tools/fixtures/render-smsggdj.sav --song-index 0 --duration 3s --out "$2"
}
render build/packs/mesen/0.1.0 /tmp/rp3a/intree.wav && render /tmp/rp3a/build/packs/mesen/0.1.0 /tmp/rp3a/oot.wav
sha256sum /tmp/rp3a/intree.wav /tmp/rp3a/oot.wav | tee -a .superpowers/part3a/oot-ci.txt
```
`RETROPLUG_DETERMINISTIC=1` is needed because the cores power on with random RAM (without it a pack differs from
itself run to run), and `--sav` because the shipped `.sav` holds no songs (the render is silence, `slot 0 is empty`);
the fixture's slot 0 is the song the render baseline uses.
Expected: `same` for all four files, and two equal hashes of a WAV that is not silence (the smsggdj render golden's
song). Unequal halves mean the SDK's tool or contract lists differ from the repo's; unequal WAVs mean the out-of-tree
module compiles differently (a flag `toolchain-settings.cmake` lacks): find the difference, never accept it.

- [ ] **Step 10: README and AGENTS.md say how it builds**

In `packages/mesen/README.md`, replace the "How it builds" section with:

```markdown
## How it builds

- **On its own**, against RetroPlug's pack SDK: `tools/fetch-sdk.sh .retroplug-sdk` fetches the SDK `sdk.json` pins
  (a RetroPlug CI run's artifact; needs `gh`, signed in, and Node), then `tools/ci.sh .retroplug-sdk build` builds the
  pack at `build/packs/mesen/<version>/` with its `.rppack`, and runs `retroplug-mesen-test` and the CLI tests in
  `test/cli` on the SDK's `retroplug-cli`. It needs CMake 3.27+, Ninja and a C++20 compiler (on Windows, in the MSVC
  environment, with Git Bash). `RETROPLUG_SDK_ARCHIVE=<file>` uses a local SDK archive instead, such as a RetroPlug
  build's `build/sdk/retroplug-sdk-<platform>.tar.gz` (its `retroplug-sdk` target).
- **Inside a RetroPlug checkout**, which mounts this repo at `packages/mesen`: RetroPlug's own build makes the pack at
  `build/packs/mesen/<version>/` and stages it beside the dev binaries; follow the
  [Building section of RetroPlug's README](https://github.com/tommitytom/RetroPlug#building). This repo's `workspace:*`
  dependencies resolve only there; the build on its own runs no package manager over them.
```
In `packages/mesen/AGENTS.md`, change the intro's "and builds only in that checkout" to "and builds there or on its own
against RetroPlug's pack SDK (README, How it builds)", and add to its Workflow list:

```markdown
- **`sdk.json` pins the RetroPlug commit whose CI built the SDK this repo builds against**: bump it deliberately, as a
  submodule pointer is, and only to a commit with a green `build.yml` run (its artifacts last 90 days; an expired pin is
  re-run there or bumped). `tools/ci.sh` is what CI runs; run it before pushing.
```

- [ ] **Step 11: Commit in the Mesen repo, then bump RetroPlug's pointer**

```bash
git -C packages/mesen add CMakeLists.txt tools/fetch-sdk.sh tools/ci.sh test/cli/pack.test.ts test/roms \
  native/CMakeLists.txt .gitignore .gitattributes README.md AGENTS.md
git -C packages/mesen commit -m "Builds and tests on its own against RetroPlug's pack SDK"
git -C packages/mesen log --oneline -1
```
Then in RetroPlug, prove the in-tree build still reads the moved ROM paths and commit the pointer:

```bash
cmake -S . -B build && node scripts/cmake-build.js retroplug-mesen-test && build/bin/retroplug-mesen-test
pnpm check:boundaries
git add packages/mesen
git commit -m "packages/mesen: the Mesen repo builds and tests on its own against the pack SDK"
```
Expected: `All tests passed`; the boundary check exits 0.

### Task 4: CI makes the SDKs and builds Mesen downstream (RetroPlug)

**Files:**
- Modify: `.github/workflows/build.yml`

- [ ] **Step 1: Each platform job uploads its SDK**

In the `linux` job, directly after the `Build` step:

```yaml
      # The pack SDK for this platform (docs/downloadable-packs-part3-design.md section 1): what a pack repo builds
      # against, kept as this run's artifact (a pack repo's sdk.json pins a commit, and its CI downloads that run's).
      - name: Stage the pack SDK
        run: cmake --build build --target retroplug-sdk

      - uses: actions/upload-artifact@v7
        with:
          name: retroplug-sdk-linux-x64
          path: build/sdk/retroplug-sdk-linux-x64.tar.gz
          if-no-files-found: error
          retention-days: 90
```
The same two steps after `Build` in `linux-arm64` (`linux-arm64`), and after `Configure + build (universal)` in `macos`
(`macos-universal`). In `windows`, after `Build`:

```yaml
      # In the MSVC environment build.bat set up, which a later step does not inherit (test.bat enters it the same way).
      - name: Stage the pack SDK
        shell: cmd
        run: |
          for /f "usebackq tokens=*" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -prerelease -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSINSTALL=%%i"
          call "%VSINSTALL%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
          set "PATH=%VSINSTALL%\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin;%VSINSTALL%\Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja;%PATH%"
          cmake --build build --target retroplug-sdk

      - uses: actions/upload-artifact@v7
        with:
          name: retroplug-sdk-windows-x64
          path: build/sdk/retroplug-sdk-windows-x64.tar.gz
          if-no-files-found: error
          retention-days: 90
```

- [ ] **Step 2: The downstream job**

At the end of `jobs:`:

```yaml
  # The first-party Mesen pack (the packages/mesen submodule, tommitytom/RetroPlug-mesen) built and tested out of tree
  # against the SDK this run's linux job made, with the scripts its own CI runs (tools/fetch-sdk.sh, tools/ci.sh), so
  # a change here that breaks Mesen fails here, and the SDK is proved self-contained on every run
  # (docs/downloadable-packs-part3-design.md section 3). Linux x64 only: the Mesen repo's CI covers the other platforms.
  mesen-downstream:
    needs: linux
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v7
        with:
          submodules: false

      - name: Init the Mesen submodule
        run: git submodule update --init packages/mesen

      - name: Install build tools (and the CLI's libasound, libffi)
        run: |
          sudo apt-get update -qq
          sudo apt-get install -yqq --no-install-recommends cmake ninja-build libasound2t64 libffi8

      - uses: actions/setup-node@v6
        with:
          node-version: 22

      - uses: actions/download-artifact@v6
        with:
          name: retroplug-sdk-linux-x64
          path: ${{ runner.temp }}/sdk-archive

      - name: Mesen, out of tree, against this run's SDK
        env:
          RETROPLUG_SDK_ARCHIVE: ${{ runner.temp }}/sdk-archive/retroplug-sdk-linux-x64.tar.gz
        run: |
          packages/mesen/tools/fetch-sdk.sh "$RUNNER_TEMP/retroplug-sdk" linux-x64
          packages/mesen/tools/ci.sh "$RUNNER_TEMP/retroplug-sdk" "$RUNNER_TEMP/mesen-build"
```

- [ ] **Step 3: Check every job is wired**

No YAML parser is installed here (and Python is never used), so GitHub's parse at Gate A is the parse; check the wiring
by reading:

```bash
grep -nE "^  [a-z0-9-]+:$|needs:|name: retroplug-sdk-|path: build/sdk/" .github/workflows/build.yml
git diff --stat .github/workflows/build.yml
```
Expected: the five jobs (`linux`, `linux-arm64`, `windows`, `macos`, `mesen-downstream`), `needs: linux` under the
last, and an upload `name:` and `path:` pair for each of the four platforms, each name matching its path's file. Indent
every added step as its neighbours are (six spaces before `- name:`); a tab is a YAML error.

- [ ] **Step 4: Commit**

```bash
git add .github/workflows/build.yml
git commit -m "ci: every platform job keeps its pack SDK, and mesen-downstream builds Mesen against Linux's"
```

### Task 5: Gate A, push and run CI (needs the user)

Ask the user before any step here; this pushes both repos. On approval:

- [ ] **Step 1: Push the Mesen repo's `main` first** (RetroPlug's CI inits the submodule at the new pointer)

```bash
git -C packages/mesen push origin main
```

- [ ] **Step 2: Push RetroPlug and run `build.yml`**

```bash
git push origin feature/modularize
gh workflow run build.yml --ref feature/modularize
```
Watch it with a background `gh run watch <id> --exit-status` (background runs must notify), and record each job's
result in `.superpowers/part3a/ci-<run id>.txt`. Expected: all five jobs green, and the run's artifacts include
`retroplug-sdk-linux-x64`, `-linux-arm64`, `-macos-universal` and `-windows-x64`
(`gh run view <id> --json artifacts` lists them, or `gh api repos/tommitytom/RetroPlug/actions/runs/<id>/artifacts`).
A red job is diagnosed from its log and fixed in a new commit, never by loosening a check; the commit this gate records
is the green one.

### Task 6: The Mesen repo's own CI, pinned to Gate A's commit (the Mesen repo, then RetroPlug's pointer)

**Files (in `packages/mesen`):**
- Create: `sdk.json`, `.github/workflows/ci.yml`

- [ ] **Step 1: Write `sdk.json`**, naming Gate A's green RetroPlug commit (the full SHA)

```json
{
  "repo": "tommitytom/RetroPlug",
  "commit": "<Gate A's green commit, 40 hex digits>"
}
```

- [ ] **Step 2: Fetch it as CI will, and run ci.sh against it**

```bash
rm -rf /tmp/rp3a-pin && cp -r packages/mesen /tmp/rp3a-pin && rm -rf /tmp/rp3a-pin/node_modules /tmp/rp3a-pin/.git
/tmp/rp3a-pin/tools/fetch-sdk.sh /tmp/rp3a-pin/.retroplug-sdk linux-x64
/tmp/rp3a-pin/tools/ci.sh /tmp/rp3a-pin/.retroplug-sdk /tmp/rp3a-pin/build 2>&1 | tail -5
```
Expected: the download from Gate A's run, then `ci: passed (linux-x64)`.

- [ ] **Step 3: Write `.github/workflows/ci.yml`**

```yaml
# The pack built and tested on every pack platform against the RetroPlug SDK sdk.json pins (tools/fetch-sdk.sh, then
# tools/ci.sh), keeping each platform's .rppack as an artifact. The SDK is an artifact of RetroPlug's build.yml run for
# that commit; reading another repo's artifacts takes a token, this run's own by default, or RETROPLUG_SDK_TOKEN (a
# read-only token for tommitytom/RetroPlug) if one is set.
name: ci

on:
  workflow_dispatch:
  pull_request:
  push:
    branches: [main]

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

jobs:
  pack:
    strategy:
      fail-fast: false
      matrix:
        include:
          # The runners RetroPlug's build.yml builds each platform's SDK (and its retroplug-cli) on.
          - { platform: linux-x64, runner: ubuntu-24.04 }
          - { platform: linux-arm64, runner: ubuntu-24.04-arm }
          - { platform: macos-universal, runner: macos-15 }
          - { platform: windows-x64, runner: windows-2025-vs2026 }
    runs-on: ${{ matrix.runner }}
    env:
      GH_TOKEN: ${{ secrets.RETROPLUG_SDK_TOKEN || github.token }}
    steps:
      - uses: actions/checkout@v7

      - uses: actions/setup-node@v6
        with:
          node-version: 22

      - name: Install build tools (Linux; libasound and libffi for the CLI)
        if: runner.os == 'Linux'
        run: |
          sudo apt-get update -qq
          sudo apt-get install -yqq --no-install-recommends cmake ninja-build libasound2t64 libffi8

      - name: Install build tools (macOS)
        if: runner.os == 'macOS'
        run: brew install ninja

      - name: Fetch the pinned SDK
        shell: bash
        run: tools/fetch-sdk.sh .retroplug-sdk ${{ matrix.platform }}

      - name: Build and test
        if: runner.os != 'Windows'
        run: tools/ci.sh .retroplug-sdk build-ci

      - name: Build and test (in the MSVC environment)
        if: runner.os == 'Windows'
        shell: cmd
        run: |
          for /f "usebackq tokens=*" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -prerelease -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSINSTALL=%%i"
          call "%VSINSTALL%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
          set "PATH=%VSINSTALL%\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin;%VSINSTALL%\Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja;%PATH%"
          "%ProgramFiles%\Git\bin\bash.exe" tools/ci.sh .retroplug-sdk build-ci

      - uses: actions/upload-artifact@v7
        with:
          name: mesen-pack-${{ matrix.platform }}
          path: build-ci/packs/*.rppack
          if-no-files-found: error
```
Add `build-ci/` to `.gitignore` beside `build/`.

- [ ] **Step 4: Commit in the Mesen repo, then bump RetroPlug's pointer**

```bash
git -C packages/mesen add sdk.json .github/workflows/ci.yml .gitignore
git -C packages/mesen commit -m "CI: the pack on every platform against the RetroPlug SDK sdk.json pins"
git add packages/mesen
git commit -m "packages/mesen: its own CI, pinned to the SDK of a green RetroPlug run"
```

### Task 7: Docs (RetroPlug)

**Files:**
- Modify: `spec/06-build-test.md` (a new section after "The pack archive", line 202), `spec/07-remaining-work.md`
  (the Downloadable packs entry), `docs/downloadable-packs-part3-design.md`, `docs/downloadable-packs-loading-design.md`
  (road item 3)

- [ ] **Step 1: spec/06's "The pack SDK" section**

Insert before `### Not yet built / deferred`:

```markdown
### The pack SDK

`retroplug-sdk` (in no default target; [cmake/sdk.cmake](../cmake/sdk.cmake)) stages what a pack repo builds against
at `build/sdk/retroplug-sdk-<platform>/` and archives it beside the folder
([its design](../docs/downloadable-packs-part3-design.md) section 1). The folder keeps this repo's layout, so the
shared CMake (`packages.cmake`, `packs.cmake`, `test-binary.cmake`) and `tools/build-pack-halves.mjs` run from it
unchanged: the packages a pack compiles against (`node-sdk`, `system`, `n8-wire`, the `testing` helpers) and
`tracker`'s TS (what `PACK_BUNDLED` reaches), reflect-cpp as patched, Catch2, `retroplug-cli`, a `package.json`
naming this build's esbuild, and `retroplug-sdk.json` (the commit, the API level, the platform, the compiler).
[cmake/sdk/stage-sdk.cmake](../cmake/sdk/stage-sdk.cmake) is the list. A pack repo's root CMakeLists.txt calls
`find_package(RetroPlugSDK)` ([its config](../cmake/sdk/RetroPlugSDKConfig.cmake)) and `retroplug_package(<name> DIR
<folder>)`, and [cmake/toolchain-settings.cmake](../cmake/toolchain-settings.cmake) holds the settings the root and a
pack share (C++20, the static MSVC runtime, `NOMINMAX`, `/Zc:__cplusplus`, `-z noexecstack`).

`build.yml` uploads each platform's archive as the run's `retroplug-sdk-<platform>` artifact (kept 90 days), and its
`mesen-downstream` job builds the `packages/mesen` submodule out of tree against the Linux one with the Mesen repo's
own `tools/fetch-sdk.sh` and `tools/ci.sh`: a change here that breaks Mesen, or an SDK missing a file a pack needs,
fails here. The Mesen repo's CI runs the same scripts on all four platforms against the SDK its `sdk.json` pins (a
RetroPlug commit with a green run).
```

- [ ] **Step 2: spec/07's entry**

In the Downloadable packs entry (around line 205, after the part 2a sentence that ends "...looked for beside that
file."), replace "After part 2 the road is the design's parts 3 to 6" with:

```markdown
Part 3 is [designed](../docs/downloadable-packs-part3-design.md), in three milestones: 3a (the SDK, and Mesen building
and testing on its own; [its plan](../docs/downloadable-packs-part3a-plan.md)) is built; 3b (the NES, SMS and GBA tests
move to the Mesen repo onto the CLI SDK, and the shell's NES-riding cases move to a Game Boy) and 3c (`templates/pack/`
and `retroplug-cli pack new`, the contract declarations and `retroplug.requires`, signing and notarizing packs, the
hosts' library-validation entitlement) are next. Open from 3a: a pack repo's SDK is a workflow artifact, so a pin older
than 90 days needs its run re-run; the SDK's packages.cmake cannot build a script half (`retroplug.script` runs
`packages/retroplug/scripts/build-device-pack.mjs`, which the SDK does not carry); Mesen's `ui.test.ts` still runs in
RetroPlug's pure tier, the CLI serving no UI contract module to a test; the downstream job is Linux x64 only; and the
test ROMs Mesen copies (`bliptoaster.nes`, smsggdj's `.sms`, `.gg` and `.sav`) now live in two public repos. After part
3 the road is the design's parts 4 to 6
```
and wrap the paragraph at 120 columns, keeping every other word as it was (check: the words outside this edit are
unchanged, `tr -s ' \n' '\n'` before and after, diffed).

- [ ] **Step 3: The design's status and its two deferrals**

In `docs/downloadable-packs-part3-design.md`: the status line becomes "Status: 3a is built
([its plan](downloadable-packs-part3a-plan.md)); 3b and 3c are not." In section 1, the bullet on the TS contract
modules gains "(3c: 3a's out-of-tree build typechecks nothing, so the declarations come with the template)"; in section
2, "The contract dependencies leave npm's graph" gains "(3c, with the declarations: 3a's build runs no package manager
over a pack's `package.json`)"; and section 1's "The functions move into `cmake/sdk/`" becomes "The SDK keeps this
repo's layout, so the shared files ship as they are". In the loading design's road item 3, "Designed" becomes
"Designed; 3a (the SDK, and Mesen building on its own) is built ([its plan](downloadable-packs-part3a-plan.md))",
wrapped at 120.

- [ ] **Step 4: Check and commit**

```bash
node tools/check-doc-links.mjs
awk 'length>120 && !/^\|/ && !/^```/ {print FILENAME":"NR}' spec/06-build-test.md \
  docs/downloadable-packs-part3-design.md docs/downloadable-packs-loading-design.md
grep -c $'\xe2\x80\x94' spec/06-build-test.md docs/downloadable-packs-part3-design.md \
  docs/downloadable-packs-part3a-plan.md   # the em dash, by its bytes
git add spec/06-build-test.md spec/07-remaining-work.md docs/downloadable-packs-part3-design.md \
  docs/downloadable-packs-loading-design.md
git commit -m "docs: the pack SDK, Mesen's own CI and the downstream job; 3a is built"
```
Expected: the link check exits 0; no new line over 120 in the lines this task wrote (spec/06 has older long lines; check
only the new section); no new em dash (counts unchanged from before the edits).

### Task 8: Gate B, the Mesen repo's CI goes live (needs the user)

Ask the user before any step here. On approval:

- [ ] **Step 1: Push the Mesen repo; its CI runs on the push**

```bash
git -C packages/mesen push origin main
gh run list -R tommitytom/RetroPlug-mesen --workflow ci.yml --limit 1
```
Watch it in the background (`gh run watch <id> -R tommitytom/RetroPlug-mesen --exit-status`). Expected: all four legs
green, each with a `mesen-pack-<platform>` artifact. If `fetch-sdk.sh`'s download is refused for want of permission
(the run's own token cannot read another repo's artifacts), stop and ask the user to add a `RETROPLUG_SDK_TOKEN` secret
(a fine-grained token with read access to `tommitytom/RetroPlug`'s actions), then re-run.

- [ ] **Step 2: Push RetroPlug and run `build.yml`**

```bash
git push origin feature/modularize
gh workflow run build.yml --ref feature/modularize
```
Expected: all five jobs green. Record both runs in `.superpowers/part3a/ci-<run id>.txt` and the outcome in the
`project_downloadable_packs_direction` memory.

## After the reviews

- **Task 1's review**: `retroplug_package` refuses a `DIR` with no value, and a comment in `retroplug_pack` wrapped
  at 120 (`738bfa68d`).
- **Task 2's review** (`8a9e4010e`): Critical, the halves tool required `esbuild-shared.js`, which resolves dpf.js
  when it loads, so an SDK with no dpf.js could not run it; depfile writing moved to `tools/depfile.js`, which the SDK
  ships. Also: reflect-cpp and Catch2 build in the SDK with the flags they have in tree; the esbuild version is read at
  stage time, not written by hand; `git status` is checked (a dirty tree is recorded, `deps/sameboy`'s configure
  patches aside); the licences ship (`LICENSE`, `licenses/`); the SDK config has an include guard.
- **Task 3's review** (`75e957e29` to `6385aed10`, and the Mesen repo's `44c6883`): the scripts had CRLF on Windows
  checkouts, so the Mesen repo's `.gitattributes` gained `*.sh text eol=lf`; the MSVC warning level was not the in-tree
  one, so it became `cmake/warning-flags.cmake`, applied to a pack repo's targets by the SDK config; `fetch-sdk.sh`
  guards its inputs; a vacuous SMS PCM check was retitled to what it proves (boot); and `test/roms/smsggdj_v0_45.sav` is
  load-bearing (`addSystem` adopts a sibling `.sav`), which 3b's cases must not rewrite.
- **Gate A**: RetroPlug `ab050ff73`, CI run 47467731765, all five jobs green, including `mesen-downstream` in about
  4 minutes; the SDK artifacts are 8 to 17 MB. The user approved the smsggdj ROM copies in the Mesen repo. The Mesen
  repo's `sdk.json` pins `ab050ff7342e4bb96fa62aa6cdb679eb812a56cf` and its `ci.yml` runs the four platforms; its
  first run is Gate B.
- **Gate B**: the Mesen repo's `main` at `ea6f021` (its CI run 47473622964: all four platforms green in 4 to 8
  minutes, each keeping its `.rppack`, the Windows leg at `/W4 /WX`, the run's own token reading RetroPlug's artifacts)
  and RetroPlug `37765dce6` (CI run 47473621330: all five jobs green, `mesen-downstream` in under 4 minutes).

## Design questions this plan found

- **The smsggdj ROM's licence is not recorded anywhere** (`resources/roms/` has no note), and 3a copies it into a
  second public repo. It is public in RetroPlug already, and the user approved the copies at Gate A.
- **A pack with a script half cannot build against the SDK yet**: `retroplug_package` runs the device-pack toolchain
  from `packages/retroplug/scripts`, which the SDK does not carry. No pack repo has one until part 6 moves BlipToaster;
  3c's template decides whether the SDK grows the toolchain.
- **The CLI serves a test no UI contract module**, so a pack's `ui` half is untestable through the CLI; 3b decides
  between serving the pure UI contracts (`@retroplug/ui/contribution`, `/menu`) to tests and a UI test host in the
  SDK.
- **Whether `fetch-sdk.sh` can read RetroPlug's artifacts with the Mesen repo's own token** was answered at Gate B: it
  can (the Mesen repo's run 47473622964 fetched the pin's SDK on all four platforms), so no secret is needed.
