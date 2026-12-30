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
set(NAME retroplug)
project(${NAME})

# The tree-wide compile settings, shared with the pack SDK so a pack compiles as the host does
# (cmake/toolchain-settings.cmake).
include("${CMAKE_SOURCE_DIR}/cmake/toolchain-settings.cmake")
include("${CMAKE_SOURCE_DIR}/cmake/warning-flags.cmake")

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

# tell LVGL where to find its config file. Set before add_subdirectory(dpf.js)
# so RetroPlug's lv_conf.h wins over the framework's default (CACHE no-FORCE).
set(LV_BUILD_CONF_PATH "${PROJECT_SOURCE_DIR}/packages/native/src/lv_conf.h" CACHE PATH "")

# NOTE: the NOGDI / WIN32_LEAN_AND_MEAN fix for the GDI `Arc` name collision is
# applied PER-TARGET on lvgl-js-native (in dpf.js's CMakeLists), not globally —
# WIN32_LEAN_AND_MEAN drops winioctl.h which wamr's win_file.c needs, so it must
# not leak into the framework's C deps. Matches the lvgl-template-plugin build.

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

# arm64 binaries target ARMv8.0-A, the ISA of the Cortex-A53 handhelds and the Raspberry Pi 3/4. txiki's mimalloc turns
# its MI_OPT_ARCH on for every arm64 target, which compiles it with -march=armv8.1-a: inline LSE atomics (casal at its
# startup ctor) that an ARMv8.0 core traps on, so the binary dies with SIGILL before main. MI_NO_OPT_ARCH keeps it at
# the compiler's baseline, whose atomics go through libgcc's outline helpers (LSE only when the core has it). A cache
# default set before dpf.js is added, so no fresh arm64 configure can forget it; -DMI_NO_OPT_ARCH=OFF still wins, and a
# tree configured earlier has OFF cached and needs -DMI_NO_OPT_ARCH=ON once. Apple is
# left alone: every Apple arm64 core is ARMv8.4 or later. tools/check-arm64-baseline.sh holds the shipped binaries to
# ARMv8.0 (build.yml's linux-arm64 job runs it).
if(NOT APPLE AND (CMAKE_SYSTEM_PROCESSOR MATCHES "^(aarch64|arm64|ARM64|armv[89].?)$"
                  OR CMAKE_GENERATOR_PLATFORM STREQUAL "ARM64"))
    set(MI_NO_OPT_ARCH ON CACHE BOOL "mimalloc: no -march=armv8.1-a (RetroPlug's arm64 targets are ARMv8.0-A)")
endif()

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
# quieted here instead - see retroplug_silence_dep_warnings below, plus the vendored
# core that needs more than a flag (SameBoy: cmake/sameboy.cmake).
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

# Cross-compile knob for retroplug-modc, the module compiler the shared module sets are built with:
# a host build of it, as TJSC_EXECUTABLE is a host build of tjsc.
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
# (built + run by `pnpm test:plugin`; packages/retroplug/scripts/run-plugin-tests.mjs lists them).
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
# A package's native part built as a pack too (retroplug_pack), staged under build/packs/.
include(cmake/packs.cmake)
# The shape every native test binary shares (see the file for why), for packages/native's and the packs' alike.
include(cmake/test-binary.cmake)

# The packages the desktop list carries (retroplug_product); a product that differs from it lists its own.
# The LIST is the root package.json's retroplug.products.desktop, the one both languages hold every other list to (each
# is its subsequence), so it is the union. CMake and the TS generator (packages/retroplug/scripts/lib/packages.mjs) read
# the same lists, so the two languages cannot register different products, and a package follows the ones it depends
# on (the generator refuses a list that does not).
# The ORDER is load-bearing in both languages that read it. In CMake it is the order a product's node types register,
# which the registration golden holds (packages/native/test/engine-graph/golden/product-registrations.json): the carved
# packages come first, in the order they were carved - rp.core, rp.dsp, rp.dsp.resample, rp.host (graph-runtime, after
# dsp for that reason alone), then rp.n8 (the n8 pack's rp.n8.nes, after rp.host.audio-out and before rp.sameboy.gb) -
# then the types still in packages/native, then the device script packs. A package's script pack
# registers with its native entries, in the list's order (rp.n8.midi-policy after rp.n8.nes), and only the
# registration golden reads the order. In the generator it is the order that product's TS contributions concatenate
# in. There it is behaviour for the ROM providers alone (the first to match a ROM fixes a system's role-list order);
# roles, kit formats and tracker integrations are looked up by kind, id or an exclusive marker role, so a duplicate of
# one of those is what the generated module refuses, not a reordering.
set(_rp_root_manifest "${CMAKE_SOURCE_DIR}/package.json")
# A configure input, so editing a list re-runs the configure retroplug_product() needs before it reads it. The whole
# file is the input (CMake cannot depend on one JSON member), so an edit to its scripts reconfigures too; that is the
# price of the list living where both languages read it, and a reconfigure of this tree is cheap.
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${_rp_root_manifest}")
# Every member of retroplug.products, read into RP_PRODUCT_PACKAGES_<name>. Only a list's presence and type are held
# here; the generator reads the same lists, and validates each one's shape (names, no duplicate, no shell).
file(READ "${_rp_root_manifest}" _rp_manifest_json)
string(JSON _rp_product_count ERROR_VARIABLE _rp_products_error LENGTH "${_rp_manifest_json}" retroplug products)
if(_rp_products_error OR _rp_product_count EQUAL 0)
    message(FATAL_ERROR "${_rp_root_manifest} has no retroplug.products lists")
endif()
set(_rp_product_names "")
math(EXPR _rp_product_last "${_rp_product_count} - 1")
foreach(_rp_product_at RANGE ${_rp_product_last})
    string(JSON _rp_name MEMBER "${_rp_manifest_json}" retroplug products ${_rp_product_at})
    string(JSON _rp_type TYPE "${_rp_manifest_json}" retroplug products "${_rp_name}")
    if(NOT _rp_type STREQUAL "ARRAY")
        message(FATAL_ERROR "${_rp_root_manifest}: retroplug.products.${_rp_name} is not a list of package names")
    endif()
    string(JSON _rp_package_count LENGTH "${_rp_manifest_json}" retroplug products "${_rp_name}")
    if(_rp_package_count EQUAL 0)
        message(FATAL_ERROR "${_rp_root_manifest} lists no package in retroplug.products.${_rp_name}")
    endif()
    set(_rp_packages "")
    math(EXPR _rp_package_last "${_rp_package_count} - 1")
    foreach(_rp_package_at RANGE ${_rp_package_last})
        string(JSON _rp_type TYPE "${_rp_manifest_json}" retroplug products "${_rp_name}" ${_rp_package_at})
        if(NOT _rp_type STREQUAL "STRING")
            message(FATAL_ERROR "${_rp_root_manifest}: retroplug.products.${_rp_name} is not a list of package names")
        endif()
        string(JSON _rp_package GET "${_rp_manifest_json}" retroplug products "${_rp_name}" ${_rp_package_at})
        list(APPEND _rp_packages "${_rp_package}")
    endforeach()
    set(RP_PRODUCT_PACKAGES_${_rp_name} "${_rp_packages}")
    list(APPEND _rp_product_names "${_rp_name}")
endforeach()
if(NOT DEFINED RP_PRODUCT_PACKAGES_desktop)
    message(FATAL_ERROR "${_rp_root_manifest} has no retroplug.products.desktop list")
endif()
# The shipped desktop product's list (the standalone's hosts, the CLI, retroplug-sdl), and the union every other list is
# held to.
set(RP_DESKTOP_PACKAGES "${RP_PRODUCT_PACKAGES_desktop}")
# Every list's name, in name order (the order CMake's JSON reader gives an object's members), for
# retroplug_product()'s content match: a product that names no list shares the set of the list its packages equal.
set(RP_PRODUCT_LIST_NAMES "${_rp_product_names}")
# A list that is not the desktop list is its subsequence, which packages.cmake's rule refuses otherwise (and the TS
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

# Every package the desktop list names is registered by iterating that list, so a new package's registration is its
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
foreach(_rp_package IN LISTS _rp_first_packages _rp_test_packages RP_DESKTOP_PACKAGES _rp_last_packages)
    retroplug_package(${_rp_package})
endforeach()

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
# are packages (packages/sameboy, packages/host-io, packages/system) added above.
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

# The pack SDK a pack repo builds against (cmake/sdk.cmake), built by name.
include(cmake/sdk.cmake)
