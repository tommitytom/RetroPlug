# DISTRHO Plugin Framework (DPF)
# Copyright (C) 2021-2024 Filipe Coelho <falktx@falktx.com>
# SPDX-License-Identifier: ISC

cmake_minimum_required(VERSION 3.27...3.31)  # 3.27: deps/efsw's own minimum (the packages need 3.19)

# Windows/MSVC: pin the static CRT (/MT) across the whole tree. The framework
# (txiki, mbedtls, libwebsockets) forces MultiThreaded for its own targets, so
# everything that links into the plugin must agree or the final link fails with
# LNK4098 (mismatched CRT). CMP0091 NEW makes CMAKE_MSVC_RUNTIME_LIBRARY the
# mechanism; CMAKE_POLICY_DEFAULT_CMP0091 forces it into add_subdirectory'd deps
# regardless of their own cmake_minimum_required. Requires vcpkg's
# x64-windows-static triplet for SDL2/libffi. (Matches lvgl-template-plugin.)
cmake_policy(SET CMP0091 NEW)
set(CMAKE_POLICY_DEFAULT_CMP0091 NEW)

# Default to Release when the user hasn't asked for a specific build type.
# Without this the project compiles at -O0 (no opt flags), which makes the
# DSP path 3-4x slower than necessary and the standalone visibly chug. Set
# before project() so the cache value is in scope by the time subprojects
# pick up CMAKE_BUILD_TYPE.
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING
        "Build type (Release, Debug, RelWithDebInfo, MinSizeRel)" FORCE)
endif()

# setup project
set(CMAKE_CXX_STANDARD 20)
set(NAME retroplug)
project(${NAME})

# Force the static MSVC runtime AFTER project() so it wins over anything the
# vcpkg toolchain set during project init. All static deps must agree on /MT.
if(MSVC)
    set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>"
        CACHE STRING "MSVC runtime library" FORCE)
endif()

# Force a non-executable stack on Linux ELF outputs. Without this, one
# unmarked assembly object in WAMR (txiki's wasm runtime —
# invokeNative_em64_simd.s) leaks the "needs executable stack" attribute
# into every plugin .so we link. Renoise refuses to dlopen such modules
# with "cannot enable executable stack as shared object requires". The
# linker warning we've been seeing on every build is the same root cause.
if(CMAKE_SYSTEM_NAME STREQUAL "Linux")
    add_link_options(-Wl,-z,noexecstack)
endif()

# Optional sanitizer instrumentation for the test binaries. Always use a
# SEPARATE build dir (build-tsan/, build-asan/) — never the load-bearing
# build/. e.g. cmake -B build-tsan -DRETROPLUG_SANITIZE=thread. Set here,
# before the dep subdirectories, so deps + src + test all get instrumented.
set(RETROPLUG_SANITIZE "" CACHE STRING "Sanitizer for test builds: thread | address | <empty>")
if(RETROPLUG_SANITIZE)
    add_compile_options(-fsanitize=${RETROPLUG_SANITIZE} -fno-omit-frame-pointer -g)
    add_link_options(-fsanitize=${RETROPLUG_SANITIZE})
endif()

# Optional DSP-thread profiling instrumentation (spec/08-profiling.md). Like RETROPLUG_SANITIZE, use a
# SEPARATE build dir (build-prof/, via tools/run-profile.sh) — never the load-bearing build/.
# Activates the script host's audio-runtime profiling + the dsp* profiling RPCs (ScriptHost.cpp guards on the
# RETROPLUG_PROFILE macro), and adds -g globally so valgrind (DHAT/Callgrind) attributes into quickjs.c.
# Set here, before the dep subdirectories, so deps + src all get -g. The default build/ and the shipped
# plugin never define this, so they carry zero profiling overhead.
option(RETROPLUG_PROFILE "Build the DSP-thread profiling instrumentation + -g (use build-prof/)" OFF)
if(RETROPLUG_PROFILE)
    add_compile_definitions(RETROPLUG_PROFILE)
    add_compile_options(-g -fno-omit-frame-pointer)
endif()

# --- LTO on the Mesen NES core: ~10% faster on the Cortex-A53 handheld, but it costs the dev loop
# dearly, so it's opt-in and the release workflow turns it on (see deps/mesen/CMakeLists.txt).
#
# Mesen's objects (288 with the consoles RetroPlug does not run compiled out, 426 with MESEN_ENABLE_SNES /
# -PCE / -WS all on) become LTO bitcode, and EVERY binary that links the static lib (fourteen on Linux: the clap,
# vst3 and vst2 plugins, the JACK standalone, retroplug-host, -cli, -sdl, the Node addon, rp-golden-dump and five test
# binaries; the AU a fifteenth on macOS) re-runs codegen over all of them. Changing
# a single .cpp measured 1m05s wall / 26m51s CPU with it on, and 2s wall / ~9s CPU with it off (32
# threads), before the compile-out, at nine links over 426 objects: the compile is one file either way,
# the rest is full LTO links. Off by default so `./build.sh` stays quick; release.yml passes
# -DRETROPLUG_MESEN_LTO=ON so shipped binaries keep the speedup.
option(RETROPLUG_MESEN_LTO "LTO the Mesen NES core (~10% faster, much slower links; on for releases)" OFF)

# tell LVGL where to find its config file. Set before add_subdirectory(dpf.js)
# so RetroPlug's lv_conf.h wins over the framework's default (CACHE no-FORCE).
set(LV_BUILD_CONF_PATH "${PROJECT_SOURCE_DIR}/packages/native/src/lv_conf.h" CACHE PATH "")

# <windows.h> defines min()/max() macros that break std::numeric_limits<T>::max()
# and std::min/max. NOMINMAX suppresses them - safe and standard; unlike
# WIN32_LEAN_AND_MEAN it removes no headers, so it's global.
# (The earlier /FI cpp_stdlib_preinclude.h workaround for the extern "C" / STL
# C2894 issue is gone — tommitytom/txiki.js's self-guarding headers + dropping
# lv_binding_js's external extern "C" wraps fix it at the root.)
if(WIN32)
    add_compile_definitions(NOMINMAX)
endif()

# NOTE: the NOGDI / WIN32_LEAN_AND_MEAN fix for the GDI `Arc` name collision is
# applied PER-TARGET on lvgl-js-native (in dpf.js's CMakeLists), not globally —
# WIN32_LEAN_AND_MEAN drops winioctl.h which wamr's win_file.c needs, so it must
# not leak into the framework's C deps. Matches the lvgl-template-plugin build.

# MSVC reports __cplusplus as 199711L regardless of /std:c++NN unless told
# otherwise; dpf-widgets' LVGL.hpp #errors when it sees < 201103L.
if(MSVC AND CMAKE_CXX_COMPILER_ID STREQUAL "MSVC")
    add_compile_options($<$<COMPILE_LANGUAGE:CXX>:/Zc:__cplusplus>)
endif()

# --- dpf.js: the generic DPF + LVGL + txiki/QuickJS + rpcpp framework, consumed
# as an npm source package. require.resolve gives its on-disk path; the
# add_subdirectory pulls in DPF (which defines dpf_add_plugin globally), LVGL,
# txiki, msgpack-c, rpcpp, efsw, plus the lvgl-js-native + dpfjs::core targets.
# Requires `pnpm install` before the first configure (node + the dpf.js link).
# WebAssembly (txiki's WAMR runtime) is unused by RetroPlug and blocks universal
# macOS builds: WAMR selects its SIMD target from a single configure-time arch,
# so it can't emit both arm64 (NEON) and x86_64 slices from one tree. Disable it
# for every build so dev / CI / release stay consistent. Set (non-FORCE) before
# dpf.js is added so txiki's option() adopts it; -DBUILD_WITH_WASM=ON still wins.
set(BUILD_WITH_WASM OFF CACHE BOOL "txiki WebAssembly/WAMR support")

find_program(NODE_EXECUTABLE node REQUIRED)
execute_process(
    COMMAND ${NODE_EXECUTABLE} -e "console.log(require.resolve('dpf.js/package.json'))"
    WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}
    OUTPUT_VARIABLE DPFJS_PACKAGE_JSON
    OUTPUT_STRIP_TRAILING_WHITESPACE
    RESULT_VARIABLE _DPFJS_RESOLVE_RC)
if(NOT _DPFJS_RESOLVE_RC EQUAL 0)
    message(FATAL_ERROR "Could not resolve the dpf.js package — run `pnpm install` first.")
endif()
get_filename_component(DPFJS_PATH "${DPFJS_PACKAGE_JSON}" DIRECTORY)
message(STATUS "dpf.js framework: ${DPFJS_PATH}")

# Third-party dep warnings are silenced inside dpf.js's own CMake (it owns the
# lvgl / txiki / quickjs / libuv / mbedtls subtrees), and the genuine warnings in
# the framework forks are fixed at source. The deps RetroPlug pulls in ITSELF are
# quieted here instead - see retroplug_silence_dep_warnings below, plus the two
# vendored cores that need more than a flag (SameBoy: cmake/sameboy.cmake;
# Mesen: deps/mesen/CMakeLists.txt).
add_subdirectory("${DPFJS_PATH}" dpfjs)

# reflect-cpp (from rpcpp) carries a tracked patch for MSVC 14.52; needs the source dir CPM just set.
include("${CMAKE_SOURCE_DIR}/cmake/reflectcpp-patch.cmake")

# --- The UI's monospaced faces. lv_conf.h sets every LV_FONT_MONTSERRAT_* to 0, so LVGL
# compiled none of its own font objects; these supply those same seven symbol names built
# from DejaVu Sans Mono (tools/gen-mono-fonts.sh regenerates them).
#
# They go on the `lvgl` target rather than one of ours because that is where the objects
# they replace used to live. Both lvgl itself (LV_FONT_DEFAULT) and the binding's
# builtin_font_list reference these symbols, and a definition sitting in some other static
# library would leave the link order-dependent - fine here, a missing symbol on another
# platform's linker. Same archive, no ordering question.
file(GLOB RETROPLUG_MONO_FONTS "${PROJECT_SOURCE_DIR}/packages/native/src/fonts/lv_font_montserrat_*.c")
if(NOT RETROPLUG_MONO_FONTS)
    message(FATAL_ERROR "No fonts in packages/native/src/fonts/ — run tools/gen-mono-fonts.sh.")
endif()
target_sources(lvgl PRIVATE ${RETROPLUG_MONO_FONTS})

# --- SDL2: used for gamepad/game-controller input across every plugin
# variant (and the standalone). DPF's own SDL2 detection is gated to the
# JACK target only (audio backend fallback), so we find SDL2 ourselves at
# the parent scope and link it into every variant after dpf_add_plugin.
# Only SDL_INIT_GAMECONTROLLER is initialised — see packages/native/src/input/GamepadManager.cpp.
if(WIN32)
    # Windows has no pkg-config; SDL2 comes from vcpkg's CONFIG package, which
    # exposes the SDL2::SDL2 imported target. Wrap it in a PkgConfig::SDL2
    # INTERFACE target so the rest of the file links the same name on every
    # platform. Requires configuring with the vcpkg toolchain file (or a
    # CMAKE_PREFIX_PATH pointing at the vcpkg-installed tree).
    find_package(SDL2 CONFIG REQUIRED)
    add_library(PkgConfig::SDL2 INTERFACE IMPORTED)
    target_link_libraries(PkgConfig::SDL2 INTERFACE SDL2::SDL2)
elseif(APPLE)
    # Two ways to get SDL2 on macOS:
    #  - Default: Homebrew (`brew install sdl2`, which today installs the
    #    sdl2-compat shim over SDL3) ships an sdl2.pc, so pkg-config resolves
    #    it exactly like the Linux path. This is the dev default.
    #  - Distribution: drop the official universal SDL2.framework into
    #    ~/Library/Frameworks (or /Library/Frameworks) and configure with
    #    -DRETROPLUG_SDL2_FRAMEWORK=ON. find_library then picks the right arch
    #    slice for each CMAKE_OSX_ARCHITECTURES value automatically, so one fat
    #    framework satisfies single-arch and universal builds without per-arch wiring.
    if(RETROPLUG_SDL2_FRAMEWORK)
        find_library(SDL2_FRAMEWORK SDL2 REQUIRED)
        add_library(PkgConfig::SDL2 INTERFACE IMPORTED)
        target_link_libraries(PkgConfig::SDL2 INTERFACE ${SDL2_FRAMEWORK})
        target_include_directories(PkgConfig::SDL2 INTERFACE
            ${SDL2_FRAMEWORK}/Headers)
    else()
        find_package(PkgConfig REQUIRED)
        pkg_check_modules(SDL2 REQUIRED IMPORTED_TARGET sdl2)
    endif()
else()
    find_package(PkgConfig REQUIRED)
    pkg_check_modules(SDL2 REQUIRED IMPORTED_TARGET sdl2)
endif()

# LVGL, txiki.js, msgpack-c, and rpcpp now come from dpf.js (above).

# --- Third-party warning suppression -----------------------------------------
# The deps RetroPlug adds itself (as opposed to the ones dpf.js owns and already quiets) are upstream
# code we don't author, so a warning in one tells us nothing we can act on and hides the ones in code we
# DO own. `-w` PRIVATE on the dep's own target: our sources are untouched and keep every warning.
#
# Call it AFTER the add_subdirectory that defines the target - the flag appends to whatever the dep set
# for itself, so it wins over a -Wall the dep raises. Targets are optional: several deps are
# EXCLUDE_FROM_ALL and only exist in some configurations, hence the per-target TARGET guard.
#
# GNU/Clang only, mirroring cmake/sameboy.cmake. On MSVC a second /W-family flag trips command-line
# warning D9025 on any dep that sets its own /W3 or /W4 - which is itself a warning, and not
# /wd-suppressible. dpf.js's CMakeLists has the escape hatch if Windows noise ever needs addressing: an
# explicit /wd#### list per observed code. Nothing here has been measured on MSVC, so nothing is guessed.
function(retroplug_silence_dep_warnings)
    if(NOT CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
        return()
    endif()
    foreach(_tgt IN LISTS ARGN)
        if(TARGET ${_tgt})
            target_compile_options(${_tgt} PRIVATE -w)
        endif()
    endforeach()
endfunction()

# --- SameBoy: Game Boy emulator core (submodule at deps/sameboy) ---
include(cmake/sameboy.cmake)

# --- wjwwood/serial: USB-serial for the Everdrive N8 Pro bridge (submodule at deps/serial) ---
include(cmake/serial.cmake)

# --- RtMidi: live MIDI in/out for the hosts and for a pack that owns a MIDI port (submodule at deps/rtmidi) ---
include(cmake/rtmidi.cmake)

# --- PortAudio: the audio package's PortAudio backend (submodule at deps/portaudio) ---
# Root scope beside RtMidi, and before cmake/packages.cmake: the backend's target (packages/audio-portaudio) links this
# one, and a package is added while the packages are configured.
include(cmake/portaudio.cmake)

# --- Mesen: NES emulator core (multi-system upstream; we use the NES path) ---
# The consoles RetroPlug never runs are compiled out (deps/mesen/CMakeLists.txt): the Super Nintendo with the Game Boy
# (Super Game Boy couples them), the PC Engine and the WonderSwan. These are cache defaults, so a -D overrides any of
# them: a release build uses these OFF defaults, and only a configure that passes -D...=ON builds the rest
# (tools/build-mesen-all-consoles.sh, which proves that side). NES, GBA and SMS are always built.
set(MESEN_ENABLE_SNES OFF CACHE BOOL "Build Mesen's Super Nintendo and Game Boy cores")
set(MESEN_ENABLE_PCE OFF CACHE BOOL "Build Mesen's PC Engine core")
set(MESEN_ENABLE_WS OFF CACHE BOOL "Build Mesen's WonderSwan core")
add_subdirectory(deps/mesen)

# --- r8brain-free: high-quality SRC for LSDJ kit compilation.
# Also used for non-44.1 kHz host-rate sync accuracy.
# Headers only: packages/dsp/native/src/dsp/R8bBase.cpp compiles its one source (r8bbase.cpp) on the throwing
# allocator, so the tree declares no target for the vendored library and there is none to link.

# --- enkiTS: a task scheduler, vendored under deps/enkiTS but not built. No RetroPlug code uses it, so the tree adds
# no target for it and links none; the directory stays for a later cleanup to judge.

# --- MicroQuickJS: the JavaScript engine a device script pack runs on (docs/modular-graph-phase-e4-design.md), vendored
# under deps/mquickjs. Its host tools, mqjs_stdlib and mqjs (which the device-pack toolchain compiles a pack with), are
# EXCLUDE_FROM_ALL; cmake/mquickjs.cmake says how they are built.
include(cmake/mquickjs.cmake)

# --- miniaudio: single-header audio file decoder (WAV / MP3 / FLAC).
# Used by SampleCache, the decode an offline job's file input takes.
# Header-only — no library, just an include path.
add_library(miniaudio INTERFACE)
target_include_directories(miniaudio INTERFACE ${CMAKE_CURRENT_SOURCE_DIR}/deps/miniaudio)

# --- efsw: cross-platform filesystem watcher backing the native file watcher
# (NativeFileWatcher → HostRpcService::drainChangedPaths, spec/02). EXCLUDE_FROM_ALL so only the
# static lib the plugin links (efsw-static) compiles — a build that never links it pays nothing.
# efsw's own CMake links Threads::Threads to the shared lib only, so the one consumer of efsw-static adds it
# itself (retroplug-file-watcher, which links both). BUILD_TEST_APP / EFSW_INSTALL default OFF as a subproject.
#
# efsw only defines the efsw-static target we link when BUILD_STATIC_LIBS is ON. Its option() defaults
# ON, but respects any pre-existing cache value — and this build dir persists across branch switches, so
# a stale/global BUILD_STATIC_LIBS=OFF can linger and silently drop the target. Linking a non-existent
# `efsw-static` then degrades to a bogus `-lefsw-static` link flag with NO include dir, so efsw/efsw.hpp
# isn't found. Force it ON here so efsw-static always exists (BUILD_SHARED_LIBS stays OFF — static build).
set(BUILD_STATIC_LIBS ON CACHE BOOL "Build efsw as a static library" FORCE)
add_subdirectory(deps/efsw "${CMAKE_BINARY_DIR}/deps/efsw" EXCLUDE_FROM_ALL)
retroplug_silence_dep_warnings(efsw-static efsw)

# lvgl-js-native + the framework PIC settings now come from dpf.js (above).

# Cross-compile knob for tjsc (bytecode compiler). Consumed by the ts-stripper, sdk-assets and script-bundle
# targets (packages/native) via _TJSC_COMMAND / _TJSC_DEP; the shared module sets (app, cli, render) are
# compiled by retroplug-modc instead (RP_MODC_EXECUTABLE).
set(TJSC_EXECUTABLE "" CACHE FILEPATH
    "Path to a host-built tjsc/qjsc for bytecode compilation. \
Leave empty to use the in-tree tjsc target.")
if(CMAKE_CROSSCOMPILING AND NOT TJSC_EXECUTABLE)
    message(FATAL_ERROR "Cross-compiling: set -DTJSC_EXECUTABLE=/path/to/host-tjsc")
endif()
if(TJSC_EXECUTABLE)
    set(_TJSC_COMMAND "${TJSC_EXECUTABLE}")
    set(_TJSC_DEP "${TJSC_EXECUTABLE}")
else()
    set(_TJSC_COMMAND "$<TARGET_FILE:tjsc>")
    set(_TJSC_DEP tjsc)
endif()

# Cross-compile knob for retroplug-modc, the module compiler the shared module sets are built with
# (docs/downloadable-packs-m2b-plan.md): a host build of it, as TJSC_EXECUTABLE is a host build of tjsc.
set(RP_MODC_EXECUTABLE "" CACHE FILEPATH
    "Path to a host-built retroplug-modc. Leave empty to use the in-tree target.")
if(CMAKE_CROSSCOMPILING AND NOT RP_MODC_EXECUTABLE)
    message(FATAL_ERROR "Cross-compiling: set -DRP_MODC_EXECUTABLE=/path/to/host-retroplug-modc")
endif()
if(RP_MODC_EXECUTABLE)
    set(_MODC_COMMAND "${RP_MODC_EXECUTABLE}")
    set(_MODC_DEP "${RP_MODC_EXECUTABLE}")
else()
    set(_MODC_COMMAND "$<TARGET_FILE:retroplug-modc>")
    set(_MODC_DEP retroplug-modc)
endif()

# --- Catch2: the C++ unit-test framework for the on-demand plugin test binaries
# (retroplug-plugin-test / retroplug-classid-test, built + run by `pnpm test:plugin`).
# From the deps/catch2 submodule; EXCLUDE_FROM_ALL so the library only compiles when a
# test target links it — a normal / plugin build never pays for it. dpf.js keeps its own
# host tests behind DPFJS_BUILD_TESTS (default OFF), so there's no duplicate Catch2 target.
set(CATCH_INSTALL_DOCS   OFF CACHE BOOL "" FORCE)
set(CATCH_INSTALL_EXTRAS OFF CACHE BOOL "" FORCE)
add_subdirectory(deps/catch2 "${CMAKE_BINARY_DIR}/deps/catch2" EXCLUDE_FROM_ALL)
retroplug_silence_dep_warnings(Catch2 Catch2WithMain)

# --- the workspace packages (cmake/packages.cmake, docs/modular-graph-phase-e1-design.md section 4): each reads its
# manifest from its package.json and adds its native/ tree.
include(cmake/packages.cmake)
# A package's native half built as a pack too (retroplug_pack), staged under build/packs/.
include(cmake/packs.cmake)
# The shape every native test binary shares (see the file for why), for packages/native's and the packs' alike.
include(cmake/test-binary.cmake)

# The packages the dev list carries (retroplug_product); a product that differs from it lists its own.
# The LIST is the root package.json's retroplug.products.dev, the one both languages hold every other list to (each is
# its subsequence), so it is the union. CMake and the TS generator (packages/retroplug/scripts/lib/packages.mjs) read
# the same lists, so the two languages cannot register different products, and a package follows the ones it depends
# on (the generator refuses a list that does not).
# The ORDER is load-bearing in both languages that read it. In CMake it is the order a product's node types register,
# which the registration golden holds (packages/native/test/engine-graph/golden/product-registrations.json): the carved
# packages come first, in the order they were carved - rp.core, rp.dsp, rp.dsp.resample, rp.host (graph-runtime, after
# dsp for that reason alone), then rp.n8 (the n8 pack's rp.n8.nes, after rp.host.audio-out and before rp.sameboy.gb) -
# then the types still in packages/native, then the device script packs, rp.bliptoaster last, so a pack's types move
# none of the others. In the generator it is the order that product's TS contributions concatenate in. There it is
# behaviour for the ROM providers alone (the first to match a ROM fixes a system's role-list order); roles, kit formats
# and tracker integrations are looked up by kind, id or an exclusive marker role, so a duplicate of one of those is
# what the generated module refuses, not a reordering.
set(_rp_root_manifest "${CMAKE_SOURCE_DIR}/package.json")
# A configure input, so editing a list re-runs the configure retroplug_product() needs before it reads it. The whole
# file is the input (CMake cannot depend on one JSON member), so an edit to its scripts reconfigures too; that is the
# price of the list living where both languages read it, and a reconfigure of this tree is cheap.
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${_rp_root_manifest}")
# Every member of retroplug.products, read into RP_PRODUCT_PACKAGES_<name>: CMake's JSON reader takes a member by
# name and cannot enumerate an object's keys, so the enumeration is a small Node script beside the generator (which
# reads the same lists, and validates each one's shape: names, no duplicate, no shell).
execute_process(
    COMMAND ${NODE_EXECUTABLE} "${CMAKE_SOURCE_DIR}/packages/retroplug/scripts/lib/product-lists.mjs"
            "${_rp_root_manifest}"
    RESULT_VARIABLE _rp_products_result OUTPUT_VARIABLE _rp_products_output ERROR_VARIABLE _rp_products_error)
if(NOT _rp_products_result EQUAL 0)
    message(FATAL_ERROR "${_rp_root_manifest}: the product lists could not be read: ${_rp_products_error}")
endif()
string(REPLACE "\r" "" _rp_products_output "${_rp_products_output}")
string(REPLACE "\n" ";" _rp_product_lines "${_rp_products_output}")
set(_rp_product_names "")
foreach(_rp_line IN LISTS _rp_product_lines)
    if(_rp_line STREQUAL "")
        continue()
    endif()
    string(FIND "${_rp_line}" "=" _rp_at)
    if(_rp_at EQUAL -1)
        message(FATAL_ERROR "${_rp_root_manifest}: a product list arrived as ${_rp_line}, not name=packages")
    endif()
    string(SUBSTRING "${_rp_line}" 0 ${_rp_at} _rp_name)
    math(EXPR _rp_at "${_rp_at} + 1")
    string(SUBSTRING "${_rp_line}" ${_rp_at} -1 _rp_packages)
    if(_rp_packages STREQUAL "")
        message(FATAL_ERROR "${_rp_root_manifest} lists no package in retroplug.products.${_rp_name}")
    endif()
    string(REPLACE "," ";" _rp_packages "${_rp_packages}")
    set(RP_PRODUCT_PACKAGES_${_rp_name} "${_rp_packages}")
    list(APPEND _rp_product_names "${_rp_name}")
endforeach()
if(NOT DEFINED RP_PRODUCT_PACKAGES_dev)
    message(FATAL_ERROR "${_rp_root_manifest} has no retroplug.products.dev list")
endif()
if(NOT DEFINED RP_PRODUCT_PACKAGES_desktop)
    message(FATAL_ERROR "${_rp_root_manifest} has no retroplug.products.desktop list")
endif()
set(RP_DEV_PACKAGES "${RP_PRODUCT_PACKAGES_dev}")
# The shipped desktop product's list (the standalone's hosts, the CLI, retroplug-sdl).
set(RP_DESKTOP_PACKAGES "${RP_PRODUCT_PACKAGES_desktop}")
# Every list's name, in the order the manifest declares them, for retroplug_product()'s content match: a product that
# names no list shares the set of the list its packages equal.
set(RP_PRODUCT_LIST_NAMES "${_rp_product_names}")
# A list that is not the dev list is its subsequence, which packages.cmake's rule refuses otherwise (and the TS
# generator does, with its own words, writing the product's tree from the list).
retroplug_check_product_lists()

# The shell imports every workspace package it declares BY PACKAGE NAME (its sources, and the modules the generator
# writes into packages/retroplug/src/generated), and pnpm links a workspace package into the shell's node_modules only
# when the shell declares it. A missing link is esbuild's bare "Could not resolve" with no hint of the cause, so
# configure says what to do: the declaration and the link must both be there, for every @retroplug/* the shell names -
# including a package that contributes no registration and so never appears in a product list, which the generator's
# own refusal only covers for packages that contribute.
file(READ "${CMAKE_SOURCE_DIR}/packages/retroplug/package.json" _rp_shell_manifest_json)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
             "${CMAKE_SOURCE_DIR}/packages/retroplug/package.json")
string(JSON _rp_shell_deps_kind ERROR_VARIABLE _rp_shell_error TYPE "${_rp_shell_manifest_json}" dependencies)
if(_rp_shell_error)
    message(FATAL_ERROR "packages/retroplug/package.json has no dependencies object (${_rp_shell_error}): every "
                        "@retroplug/* it imports must be declared, or this configure cannot check the links")
endif()
# Read from the packages' side, because CMake's JSON reader enumerates an array's members and not an object's keys:
# every workspace package, kept when the shell declares it. A declaration of a name that is no package here is the
# boundary check's to refuse.
file(GLOB _rp_workspace_dirs LIST_DIRECTORIES TRUE "${CMAKE_SOURCE_DIR}/packages/*")
foreach(_rp_dir IN LISTS _rp_workspace_dirs)
    if(NOT EXISTS "${_rp_dir}/package.json")
        continue()
    endif()
    get_filename_component(_rp_declared "${_rp_dir}" NAME)
    string(JSON _rp_dep_kind ERROR_VARIABLE _rp_dep_error TYPE "${_rp_shell_manifest_json}"
           dependencies "@retroplug/${_rp_declared}")
    if(_rp_dep_error)
        continue()
    endif()
    if(NOT EXISTS "${CMAKE_SOURCE_DIR}/packages/retroplug/node_modules/@retroplug/${_rp_declared}")
        message(FATAL_ERROR "packages/retroplug/node_modules/@retroplug/${_rp_declared} is missing: the shell "
                            "declares and imports @retroplug/${_rp_declared} by name, so run `pnpm install`")
    endif()
endforeach()

# Whether the dev build stages the packs it makes beside its binaries (packages/native/CMakeLists.txt's
# retroplug-dev-packs). A release configures it OFF (release.yml) and ships no pack.
option(RETROPLUG_DEV_PACKS "Stage the packs this build makes beside its binaries (build/bin/packs/, the plugin bundles)"
       ON)

# Every package the dev list names is registered by iterating that list, so a new package's registration is its
# manifest plus the list entry and no CMake edit a third-party pack can forget. The lists around it are the packages no
# product lists and a device build needs, placed where the loop's own ordering requires them: the node SDK first,
# because every other package's library is built on it; the native test helpers next, which no product lists (a test
# binary links them through its package's devDependency); a device host's own I/O (rp.device.midi-in, the plan
# exporter's and the devices') and the device check's test types (rp.devtest.plan) last, because registering a script
# pack needs the MicroQuickJS host the graph-runtime package adds. packages/native is in the product list as the
# shell: the engine, the graph and script hosts, the RPC services, the job pools and the devices' I/O, whose targets
# are defined below, where the root adds the engine's own tree. It registers no node type of its own (each console's,
# the host I/O's and the system contract's are their packages'). @retroplug/tracker is in neither list: it contributes
# no registration of any kind, only modules the shell and the cart packages import, so CMake is never told about it.
set(_rp_first_packages node-sdk)          # first: every other package's library is built on it
set(_rp_test_packages testing)            # no product lists it: the test binaries' shared helpers
set(_rp_last_packages device-io devtest)  # after the list: a script pack needs graph-runtime's host
foreach(_rp_package IN LISTS _rp_first_packages _rp_test_packages RP_DEV_PACKAGES _rp_last_packages)
    retroplug_package(${_rp_package})
endforeach()

# A release links no Mesen (it is a pack, and none ships yet), so with the dev packs off its code is not built by `all`.
# The dev-list binaries that do link it pull it back in: retroplug-audio-test, retroplug-engine-graph-test and
# retroplug-render-host-test when built by name, and the Node addon whenever RETROPLUG_NODE_ADDON=ON (opt-in).
if(NOT RETROPLUG_DEV_PACKS)
    foreach(_rp_mesen_target mesen retroplug-mesen)
        if(TARGET ${_rp_mesen_target})
            set_target_properties(${_rp_mesen_target} PROPERTIES EXCLUDE_FROM_ALL ON)
        endif()
    endforeach()
endif()

# The packages built as packs that have no native/CMakeLists.txt to call retroplug_pack() from: BlipToaster's app, ui,
# cli and script halves (docs/downloadable-packs-m5c-plan.md). After the list, whose retroplug_package(bliptoaster)
# defines the script pack its script half is copied from.
retroplug_pack(bliptoaster TS_HALVES)

# The device check's case generator, a desktop tool listing what the RP2350 check registers (a device product of the
# packages above); the check itself is packages/graph-runtime/device-check, a Pico SDK project of its own.
add_subdirectory(packages/graph-runtime/device-check/cases "${CMAKE_BINARY_DIR}/device-check/cases")
# The plan exporter, the desktop tool a device image's build runs to embed its built-in plan (a device product of the
# packages above, with their device builds beside it to size the plan as the device will).
add_subdirectory(packages/graph-runtime/export-plan "${CMAKE_BINARY_DIR}/export-plan")
# Every package's native targets, held to what its manifest declares, deferred to the end of this directory as the
# product check is: a check run while a package is configured sees only the targets defined before it, and links to a
# later package or to the shell below would pass unseen. Every target is attributed to the package whose directory holds
# its SOURCE_DIR, so a helper no manifest names is still that package's.
cmake_language(DEFER DIRECTORY "${CMAKE_SOURCE_DIR}" CALL retroplug_check_package_boundaries)
# And the native test helpers (packages/testing/native) out of everything but a test binary: a replaced operator new in
# a product would count allocations in production, and a library that linked it would hand it to its consumers.
cmake_language(DEFER DIRECTORY "${CMAKE_SOURCE_DIR}" CALL retroplug_check_test_helpers)

# --- the native package: the shell (the Backend lib: the Engine, the graph and script hosts, the RPC services, the
# txiki host) + the DPF plugin + the test host / cli / ui-test. The consoles, the host I/O nodes and the system contract
# are packages (packages/sameboy, packages/mesen, packages/host-io, packages/system) added above.
add_subdirectory(packages/native native)

# SDL2 gamepad input: link onto the UI aggregator so every UI-bearing variant
# (clap/vst3/jack) gets the GamepadManager poll compiled into FILES_UI. DSP-only outputs never see SDL.
# Every DPF plugin made by _rp_dpf_plugin has its own UI aggregator.
foreach(_rp_ui retroplug-ui retroplug-plugin-packs-ui)
    if(TARGET ${_rp_ui})
        target_link_libraries(${_rp_ui} PUBLIC PkgConfig::SDL2)
    endif()
endforeach()

# The dpf.js seam probe (examples/minimal) now lives in the dpf.js repo and is
# built there with -DDPFJS_BUILD_EXAMPLE=ON.

