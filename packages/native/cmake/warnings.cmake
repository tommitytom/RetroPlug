# Included by packages/native/CMakeLists.txt, which is the only caller. `include()` keeps the
# CURRENT directory scope, so ${CMAKE_CURRENT_SOURCE_DIR} still means packages/native/ here and every
# relative source path below resolves exactly as it did inline. (add_subdirectory would NOT: it opens
# a child scope and re-roots that variable, which is the trap this split is avoiding.)
#
# --- warning level + warnings-as-errors (MSVC) ------------------------------------------------------
# Windows is the one platform whose compiler ever sees the `#if defined(_WIN32)` half of a platform
# guard, so a warning there is often the only signal that that half has rotted while linux/macos
# stayed green. /W4 + /WX makes the windows job say so. (It already earned its keep: it caught a
# std::string passed to a printf-style variadic in PluginDSP.cpp.)
#
# Scoped to RETROPLUG'S OWN targets -- never global: the vendored subtrees (mesen, sameboy,
# txiki/lvgl/libuv, portaudio, rtmidi, wjwwood/serial) warn freely and are silenced with per-number
# /wd#### rather than fixed, so a global /W4 /WX would fail on code we do not own.
#
# Note on /wd: MSVC rejects a SECOND /W-family flag with command-line warning D9025, which is not
# itself /wd-able -- so an unwanted warning must be disabled by NUMBER, never by lowering the level.
# The flags and their /wd list are retroplug_strict_warnings (cmake/warning-flags.cmake, which the pack SDK ships
# too), and RETROPLUG_WERROR is its option.
if(MSVC)
    set(_rp_werror_targets
        retroplug-backend retroplug-host retroplug-cli retroplug-cli-packs retroplug-sdl
        # The two host runtime libraries (cmake/packages.cmake's shell): a vendored txiki host file's compile is judged
        # at the level the backend's was, and the watcher's own code is ours.
        retroplug-tjs-runtime retroplug-file-watcher
        retroplug retroplug-dsp retroplug-ui retroplug-plugin-packs retroplug-plugin-packs-dsp retroplug-plugin-packs-ui
        # The workspace packages' targets (cmake/packages.cmake), defined in their own directories: a target's options
        # can be set from any directory, so the list stays here, where every one of our targets is named.
        retroplug-node-sdk retroplug-graph-exec retroplug-graph retroplug-core-nodes retroplug-system
        # The testing package's node rig and determinism object, which the SDK ships to the pack repos' tests.
        retroplug-testing-node-rig retroplug-testing-deterministic
        retroplug-dsp-kernels retroplug-dsp-resample retroplug-dsp-nodes retroplug-dsp-resample-nodes
        retroplug-n8 retroplug-n8-desktop retroplug-device-io-nodes retroplug-devtest-nodes
        # The console packages and the host I/O one: each core's own code, the build function, the node type.
        retroplug-sameboy retroplug-mesen retroplug-host-io
        # The console packages' test binaries, whose cases build their cores directly and link no shell target.
        retroplug-sameboy-test retroplug-mesen-test
        # The Launchpad pack: its transport and its facet (PortClaim.cpp is the one file whose Windows half only this
        # compiler ever sees), and its own test binary.
        retroplug-launchpad retroplug-launchpad-desktop retroplug-launchpad-test
        # The midi package: the stream's epoch handshake, the RtMidi backend (supportsVirtual's and the virtual port's
        # Windows halves) and the facet, with the test binary, whose cases carry the _putenv_s half.
        retroplug-midi retroplug-midi-facet retroplug-midi-test
        # The audio package, its two backends and the AudioHost test: AudioHost's render-ahead ring, the PortAudio
        # backend (whose quietening is Linux code and whose Windows half is the PaUtil declaration) and the SDL one,
        # whose callback is SDLCALL and whose SDL_GetDefaultAudioInfo call is 2.24's.
        retroplug-audio retroplug-audio-portaudio retroplug-audio-sdl retroplug-audio-host-test
        # The device build of the node SDK, tested on the desktop (cmake/tests.cmake).
        retroplug-device-mode-objects retroplug-device-mode-test retroplug-box-usb-cdc
        # The device check's case generator (packages/graph-runtime/device-check/cases).
        rp-device-check-cases
        # The executor and the plan loader built as a device builds them, and the plan exporter's tool with its device
        # builds of the packages it lists (packages/graph-runtime).
        retroplug-graph-exec-device retroplug-export-plan retroplug-export-plan-device
        # The MicroQuickJS script host, its device-mode build and its runner (packages/graph-runtime).
        retroplug-mqjs-host retroplug-mqjs-host-device retroplug-mqjs-run
        # The pack folder model and loader (src/host/packs), its test and the fixture pack's static library; the pack
        # modules themselves are added below, as cmake/packs.cmake records them.
        retroplug-packs retroplug-packs-test retroplug-packs-heap-test retroplug-packfixture-nodes
        retroplug-packfixture-second-nodes
        # The fixture console (test/packs/console-fixture): its core and node type, and its test binary.
        retroplug-consolefix-nodes retroplug-consolefix-test
        # The pack template's native half, instantiated as tplcheck (cmake/tests.cmake).
        retroplug-tplcheck retroplug-tplcheck-test
        # The module compiler, a build tool: its Windows half (fopen_s) is only ever seen by that compiler.
        retroplug-modc)
    # And every pack module (cmake/packs.cmake's retroplug_pack_module): the fixture's variants and a package's pack.
    get_property(_rp_pack_modules GLOBAL PROPERTY RP_PACK_TARGETS)
    list(APPEND _rp_werror_targets ${_rp_pack_modules})
    # And each device entry's device-mode compile (cmake/packages.cmake's _retroplug_device_check).
    get_property(_rp_device_checks GLOBAL PROPERTY RP_DEVICE_CHECK_TARGETS)
    list(APPEND _rp_werror_targets ${_rp_device_checks})
    # And a product's embedded bundle arrays (packages/native/cmake/product-bundles.cmake names them by the set, which
    # is a list's name, so the list stays wherever they are made).
    get_property(_rp_bundle_objects GLOBAL PROPERTY RP_BUNDLE_OBJECTS_TARGETS)
    list(APPEND _rp_werror_targets ${_rp_bundle_objects})
    retroplug_strict_warnings(${_rp_werror_targets})

    # retroplug-r8brain-base is deliberately NOT on that list: its one source is vendored r8brain code (R8bBase.cpp
    # includes r8bbase.cpp), so it is built at the compiler's default level, the treatment the deps themselves get.

    # Two VENDORED SOURCES are compiled straight into our targets (rather than linked from a dep
    # library), so the target's /W4 lands on them. They are not ours to fix, but list the numbers
    # rather than blanket-disabling: a NEW warning class in either still fails the build loudly.
    # (Per-source options are appended after the target's, so these win over the /W4 above.)
    set_source_files_properties(
        ${DPFJS_PATH}/deps/lv_binding_js/src/render/native/core/img/png/lodepng.cpp
        PROPERTIES COMPILE_OPTIONS "/wd4267;/wd4334;/wd4505")
    set_source_files_properties(
        ${DPFJS_PATH}/deps/dpf-widgets/generic/LVGL.cpp
        PROPERTIES COMPILE_OPTIONS "/wd4100")

    # reflect-cpp is header-heavy and its templates instantiate inside OUR TUs, so /W4 judges its
    # code wherever we include it (0.26 trips C4244 in rfl/Literal.hpp). Mark it SYSTEM: consumers
    # then see its include dirs as -external:I, which the -external:W0 already on the command line
    # silences -- the same treatment sameboy/mesen/vcpkg get -- without a /wd4244 that would also
    # hide narrowing in our own code.
    if(TARGET reflectcpp)
        set_target_properties(reflectcpp PROPERTIES SYSTEM ON)
    endif()
endif()
