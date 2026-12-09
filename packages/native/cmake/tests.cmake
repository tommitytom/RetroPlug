# Included by packages/native/CMakeLists.txt, which is the only caller. `include()` keeps the
# CURRENT directory scope, so ${CMAKE_CURRENT_SOURCE_DIR} still means packages/native/ here and every
# relative source path below resolves exactly as it did inline. (add_subdirectory would NOT: it opens
# a child scope and re-roots that variable, which is the trap this split is avoiding.)
#
# --- native test binaries ---------------------------------------------------------------------------
# Eighteen Catch2 binaries, all EXCLUDE_FROM_ALL and built BY NAME (nothing reads BUILD_TESTING), which
# `pnpm test:plugin` builds and runs: eleven here and the seven the packages declare (retroplug-sameboy-test and
# retroplug-mesen-test in the console packages, retroplug-midi-test, retroplug-audio-host-test and
# retroplug-launchpad-test in theirs, and the N8 pack's retroplug-n8-test and retroplug-serial-test, which
# `pnpm test:n8` runs alone). The N8 pack's third, a harness that needs a real console on a USB port, is in no suite.
# The shared shape lives in retroplug_add_test_binary(): see cmake/test-binary.cmake at the root; what is written out
# here is only what differs per test.


# Pure-C++ Catch2 checks for plugin/ mechanisms that need real JSContexts but no LVGL/txiki host —
# currently the per-context window-hook routing (ContextTargets.hpp), the last-good project-state
# cache (LastGoodState.hpp) and the lifecycle handoff policy (LifecycleHandoff.hpp). Links bare
# quickjs (qjs) + Catch2; the handoff's own case drives it from a std::thread, as JACK's callback does.
find_package(Threads REQUIRED)
retroplug_add_test_binary(
    NAME     retroplug-plugin-test
    SOURCES  test/plugin/ContextTargets.test.cpp
             test/plugin/LastGoodState.test.cpp
             test/plugin/LatencyReport.test.cpp
             test/plugin/LifecycleHandoff.test.cpp
             test/plugin/ModulePath.test.cpp
    LIBS     qjs                                        # bare quickjs: JS_* + ArrayBuffer / CFunctionData
             Threads::Threads                           # LifecycleHandoff.test.cpp's std::thread
    INCLUDES ${CMAKE_CURRENT_SOURCE_DIR}/src            # host/js/ModulePath.hpp
             ${CMAKE_CURRENT_SOURCE_DIR}/plugin         # ContextTargets.hpp, LatencyReport.hpp, LifecycleHandoff.hpp
             ${RP_QUICKJS_INCLUDE})                     # quickjs.h

# Guards the dynamic-parameter diff classifier in the DPF fork (PluginExporter::reinitParameters —
# spec/12-dynamic-parameters.md): which parameter fields a LIVE plugin may re-declare, and that
# `hints`/`ranges` are never written behind the audio thread's back. It builds NO plugin format — just
# DPF's format-neutral core (DistrhoPlugin.cpp; the rest of what it needs is header-only) plus a toy
# plugin in the test — so its own test/plugin/dynparams/DistrhoPluginInfo.h is ordered first on the
# include path to shadow the shipped one.
retroplug_add_test_binary(
    NAME     retroplug-dynparams-test
    SOURCES  test/plugin/DynamicParameters.test.cpp
             ${DPFJS_PATH}/deps/dpf/distrho/src/DistrhoPlugin.cpp
    INCLUDES ${CMAKE_CURRENT_SOURCE_DIR}/test/plugin/dynparams   # the test's DistrhoPluginInfo.h — must come first
             ${DPFJS_PATH}/deps/dpf/distrho)                     # DistrhoPlugin.hpp + src/DistrhoPluginInternal.hpp

# The shared module loader's fixture (test/plugin/shared-modules-fixture): two tables and two host entries, compiled by
# retroplug-modc as the real sets are.
set(_fx_dir "${CMAKE_CURRENT_SOURCE_DIR}/test/plugin/shared-modules-fixture")
set(_fx_out "${CMAKE_BINARY_DIR}/test/shared-modules-fixture")
set(_fx_c "${_fx_out}/fx-table_data.c" "${_fx_out}/fx-misordered_data.c"
          "${_fx_out}/fx-host-a_data.c" "${_fx_out}/fx-host-b_data.c")
add_custom_command(
    OUTPUT ${_fx_c}
    COMMAND ${CMAKE_COMMAND} -E make_directory ${_fx_out}
    COMMAND ${_MODC_COMMAND} table -s rp_fx_modules table.tsv ${_fx_out}/fx-table_data.c
    COMMAND ${_MODC_COMMAND} table -s rp_fx_misordered misordered.tsv ${_fx_out}/fx-misordered_data.c
    COMMAND ${_MODC_COMMAND} array -s rp:fx-a rp_fx_host_a host-a.js ${_fx_out}/fx-host-a_data.c
    COMMAND ${_MODC_COMMAND} array -s rp:fx-b rp_fx_host_b host-b.js ${_fx_out}/fx-host-b_data.c
    WORKING_DIRECTORY ${_fx_dir}
    DEPENDS ${_MODC_DEP} ${_fx_dir}/state.js ${_fx_dir}/dep.js ${_fx_dir}/host-a.js ${_fx_dir}/host-b.js
            ${_fx_dir}/table.tsv ${_fx_dir}/misordered.tsv
    COMMENT "Compiling the shared module loader's fixture"
    VERBATIM)

# The pack loader's fixture (test/plugin/pack-modules-fixture): seven development packs with JS halves alone, staged
# with this build's API level so a level bump needs no edit there.
set(_pm_src "${CMAKE_CURRENT_SOURCE_DIR}/test/plugin/pack-modules-fixture")
set(_pm_out "${CMAKE_BINARY_DIR}/test/pack-modules-fixture")
foreach(_pm pmgood pmforeign pminternal pmrelative pmthrows pmpending pmdependent)
    configure_file("${_pm_src}/${_pm}/pack.json.in" "${_pm_out}/${_pm}/1.0.0/pack.json" @ONLY)
    file(GLOB _pm_js RELATIVE "${_pm_src}/${_pm}" CONFIGURE_DEPENDS "${_pm_src}/${_pm}/js/*.js")
    foreach(_js IN LISTS _pm_js)
        configure_file("${_pm_src}/${_pm}/${_js}" "${_pm_out}/${_pm}/1.0.0/${_js}" COPYONLY)
    endforeach()
endforeach()

# Guards the host runtime: TjsHostRuntime::init's class-id counter sync (the plugin-editor blank-UI fix) and the shared
# module sets' loader (host/js/SharedModules); it needs the real txiki host, which is the shell's own library, not the
# backend: the binary links no engine at all, so it is an ordinary binary (a test of the host runtime, not of the
# engine).
retroplug_add_test_binary(
    NAME     retroplug-classid-test
    SOURCES  test/plugin/ClassIdReserve.test.cpp
             test/plugin/SharedModules.test.cpp
             test/plugin/PackModules.test.cpp
             test/plugin/RuntimeTeardown.test.cpp
             src/host/js/SharedModules.cpp     # registerSharedModules: QuickJS alone, in the backend library the test does not link
             ${_fx_c}
    LIBS     retroplug-tjs-runtime retroplug-packs)     # TjsHostRuntime + ClassIdSpace.hpp (+ txiki, quickjs); PackTable for the pack loader's test
target_compile_definitions(retroplug-classid-test PRIVATE RP_PACK_MODULES_FIXTURE="${_pm_out}")

# Guards the engine's audio paths across systems: the split routings through a real Engine over consolefix, a host
# sample-rate change re-rating live cores, the offline teardown a staged-message payload rides, and the kit dithers.
# Links retroplug-backend and the product's packages, which bring the Engine and the consoles. The console packages'
# own audio cases are theirs (retroplug-sameboy-test, retroplug-mesen-test): a case that builds its core directly needs
# no Engine and lives with the console.
#
# The ROM defines: the sample-rate case boots mGB from the file (the engine-graph tests take the same ROM's bytes from
# the product's table), and the split routing cases boot the fixture console's ROM. The BlipToaster and Sega ones are
# read by engine-graph/GraphDocs.hpp's romFor only under RP_TEST_MESEN_ROWS, which this binary does not define.
# resources/ never ships (release.yml packages build/bin plus the license bundle), so these are test-only.
retroplug_add_test_binary(
    NAME     retroplug-audio-test
    SOURCES  test/audio/EngineSampleRate.test.cpp      # host sample-rate change re-rates live cores
             test/audio/FixtureSplitRouting.test.cpp   # the split routings arm the tap live + mono-pack (consolefix)
             test/audio/EngineInvoker.test.cpp         # the teardown discards a staged-message payload
             test/host/HostRpcWatching.test.cpp        # the service's watcher gate, over a fake watcher (why here: its header)
             test/audio/Dither.test.cpp                # the kit TPDF dithers are seeded from their input
             # The kit path's effect wrappers, so the dither cases are held to what rp::lsdj::processEffect does to a
             # buffer, not only to the kernels underneath it (retroplug-graph-test compiles it too, for the two
             # buffer-reading nodes). It needs the kernels, named in LIBS below.
             ${CMAKE_CURRENT_SOURCE_DIR}/src/lsdj/Effects.cpp
    LIBS     retroplug-backend                         # Engine, the graph and the script host
             retroplug-consolefix-nodes                # the fixture console, statically (GraphDocs.hpp addFixture)
             retroplug-dsp-kernels                     # Effects.cpp's wrappers call these
    PACKAGES ${RP_PRODUCT_PACKAGES_desktop}            # the dev list without mesen: it loads no Mesen core
    DEFS     RP_MGB_ROM_PATH="${CMAKE_SOURCE_DIR}/packages/mgb/rom/mGB.gb"
             RP_CONSOLEFIX_ROM_PATH="${CMAKE_SOURCE_DIR}/packages/native/test/packs/console-fixture/roms/tone.rpfix"
             RP_CONSOLEFIX_ROMS_DIR="${CMAKE_SOURCE_DIR}/packages/native/test/packs/console-fixture/roms")

# The TS sources the [settings] oracle reads (test/engine-graph/SystemNode.test.cpp's tsValues, tsRange, tsConstant),
# gathered rather than spelled out: every package's own TS - its enums, and its role schema's clamped fields - plus the
# three files of the app's that still hold knobs of their own. A package that takes an enum or a range from the shell
# therefore needs no change here; the oracle reads whichever source declares the name, and fails the case when two do.
# A package's test files stay out: an enum declared in one is a fixture, not the label list a knob takes. Globbed with
# CONFIGURE_DEPENDS so the build re-reads it when a package's TS tree grows, and written to a file the oracle reads at
# run time rather than compiled in: adding a package's TS file rewrites the list (only when its content changed) and
# recompiles nothing, where a definition would rebuild every translation unit of the binary that carries it.
file(GLOB_RECURSE _rp_settings_ts CONFIGURE_DEPENDS "${CMAKE_SOURCE_DIR}/packages/*/ts/*.ts")
set(_rp_settings_ts_sources "")
foreach(_rp_settings_ts_file IN LISTS _rp_settings_ts)
    if(_rp_settings_ts_file MATCHES "/ts/test/" OR _rp_settings_ts_file MATCHES "\\.test\\.ts$")
        continue()
    endif()
    list(APPEND _rp_settings_ts_sources "${_rp_settings_ts_file}")
endforeach()
list(APPEND _rp_settings_ts_sources
     "${CMAKE_SOURCE_DIR}/packages/retroplug/src/settingsEnums.ts"     # the app's own enums: layout, routing
     "${CMAKE_SOURCE_DIR}/packages/retroplug/src/systemSettings.ts"    # and the gain range every system's mix reads
     "${CMAKE_SOURCE_DIR}/packages/retroplug/src/graph/buildGraph.ts")  # the document's own knob and field tables
list(SORT _rp_settings_ts_sources)
list(JOIN _rp_settings_ts_sources "\n" _rp_settings_ts_text)
set(_rp_settings_ts_list "${CMAKE_CURRENT_BINARY_DIR}/settings-ts.txt")
file(CONFIGURE OUTPUT "${_rp_settings_ts_list}" CONTENT "${_rp_settings_ts_text}\n")

# The carts' role goldens (build-graph-roles-carts.json, recorded by build-graph-role-goldens-carts.test.ts): while the
# file exists, ProtocolNodes.test.cpp reads its cases beside the shell's and builds its carts' case. It leaves with risa
# and smsggdj, so the define (and the case) go with it; a configure re-runs when the file goes.
set(_rp_cart_role_goldens "${CMAKE_SOURCE_DIR}/packages/retroplug/test/graph/golden/build-graph-roles-carts.json")
set(_rp_cart_role_goldens_def)
if(EXISTS "${_rp_cart_role_goldens}")
    set(_rp_cart_role_goldens_def RP_BUILD_GRAPH_CART_ROLE_GOLDENS_PATH="${_rp_cart_role_goldens}")
    set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${_rp_cart_role_goldens}")
endif()

# Guards the engine's graph (docs/modular-graph-phase-b1-design.md, -b2-design.md, -b3a-design.md, -b3b-design.md,
# -c2-design.md): each system node renders exactly what its core renders driven directly, its inputs and its settings'
# knobs included, the engine places, re-arms and frees what the documents TS builds say, the host MIDI I/O nodes move
# what the hosts stage and drain and the hardware nodes drive their fake device links (and the cart's node its real
# adapters, down to packages/n8/native/test/FakeN8.hpp's serial port), TS nodes run behind the C ABI in the script
# host, a script node pack loads beside the built-in one into runtimes of its own and reloads, the generation it
# replaced freed off the audio thread, the protocol script nodes send what the DSP kernel they replaced was recorded
# sending, every document in buildGraph's goldens, its role goldens among them, plans on it, and an
# offline job (docs/modular-graph-phase-d2-design.md section 3) runs a document to completion on a worker host of its
# own, apart from the live plan, as an engine job (docs/modular-graph-phase-d3-design.md section 3) runs a render with a
# runtime and an Engine of its own. A hidden bench times a script node per block, another an offline job.
# Every core in it powers on in a fixed state (packages/testing's Deterministic.cpp), so two identical cores agree.
# The no-allocation checks count through @retroplug/testing's CountingAllocator. The script tests' bundle
# (the authoring layer for their toy nodes) is embedded here alone: cmake/bundles.cmake, retroplug-script-test-bundle.

retroplug_add_test_binary(
    NAME     retroplug-engine-graph-test
    SOURCES  test/engine-graph/SystemNode.test.cpp
             test/engine-graph/EngineGraph.test.cpp
             test/engine-graph/SlurpFile.test.cpp     # the file reader putResource reads a `path` resource with
             test/engine-graph/HostIo.test.cpp
             test/engine-graph/Devices.test.cpp        # rp.host.devices/2: the links a hardware node binds by name
             test/engine-graph/DeviceAbi.test.cpp      # graph/rp_device.h, rp_jobs.h and rp_stage.h, as C++ and C:
             test/engine-graph/DeviceAbi.c             # the same three headers compiled as C, a C node's use of them
             test/engine-graph/Capabilities.test.cpp   # rp.system.memory/1, sram/1, rom/1 as asynchronous jobs
             test/engine-graph/OfflineJobs.test.cpp    # a document run to completion on a worker host of its own
             test/engine-graph/EngineJobs.test.cpp     # a render run on the same pool by a RenderHost of its own
             test/engine-graph/N8Node.test.cpp         # rp.n8.nes: the real cart as a node, its jobs on the link
             test/engine-graph/N8Adapters.test.cpp     # rp.n8.nes through N8CartLink / N8Host to a fake serial port
             test/engine-graph/Surface.test.cpp        # rp.launchpad.surface-in / -out: the control surface as nodes
             test/engine-graph/StageNode.test.cpp      # staging a message at one node by id, through rp.stage/1
             test/engine-graph/ScriptNodes.test.cpp
             test/engine-graph/ScriptPacks.test.cpp
             test/engine-graph/ProtocolNodes.test.cpp
             test/engine-graph/ScriptBench.test.cpp    # hidden: run with "[bench]"
             test/engine-graph/BuildGraphGoldens.test.cpp  # the rows on mGB and the fixture console (the part 6 rows: below)
             test/engine-graph/Providers.test.cpp      # the providers a product starts, and its generated ones
             ${SCRIPT_TEST_BUNDLE_C}                    # rp_script_test_bundle
    LIBS     retroplug-backend                         # Engine, the graph and the script host
             retroplug-consolefix-nodes                # the fixture console, statically (GraphDocs.hpp addFixture)
             retroplug-dsp-kernels                     # OfflineJobs.test.cpp holds a job's buffers to the kernels
             retroplug-dsp-resample                    # and to resampledLength, which the resample's node wraps
             retroplug-testing-allocator               # the no-allocation checks' CountingAllocator
             retroplug-testing-node-rig                # the SDK's node rig, which engine-graph/NodeRig.hpp composes
             retroplug-testing-deterministic           # every core powers on in a fixed state (two identical agree)
             rpcpp                                     # the server Providers.test.cpp mounts the facets on (QjsRpc.hpp)
             retroplug-launchpad-desktop                # the generated header naming the launchpad provider (below)
             retroplug-launchpad-harness                # HarnessSurfaceLink, which the RPC engine stages into
    PACKAGES ${RP_PRODUCT_PACKAGES_desktop}        # the dev list without mesen: it loads no Mesen core
    PROVIDERS n8                                   # and the launchpad pack carried for its nodes alone (below)
    INCLUDES ${RP_QUICKJS_INCLUDE}
             ${CMAKE_SOURCE_DIR}/packages/n8/native/test   # FakeN8.hpp (N8Adapters.test.cpp), QjsRpc.hpp
             ${CMAKE_BINARY_DIR}/packages/test             # named/ and without/, rp_product_providers.hpp (below)
    DEFS     RP_TEST_MESEN_ROWS=0                       # BuildGraphGoldens' part 6 rows run in retroplug-part6-goldens-test
             RP_MGB_ROM_PATH="${CMAKE_SOURCE_DIR}/packages/mgb/rom/mGB.gb"
             RP_CONSOLEFIX_ROM_PATH="${CMAKE_SOURCE_DIR}/packages/native/test/packs/console-fixture/roms/tone.rpfix"
             RP_CONSOLEFIX_ROMS_DIR="${CMAKE_SOURCE_DIR}/packages/native/test/packs/console-fixture/roms"
             RP_BUILD_GRAPH_GOLDENS_PATH="${CMAKE_SOURCE_DIR}/packages/retroplug/test/graph/golden/build-graph.json"
             RP_BUILD_GRAPH_ROLE_GOLDENS_PATH="${CMAKE_SOURCE_DIR}/packages/retroplug/test/graph/golden/build-graph-roles.json"
             ${_rp_cart_role_goldens_def}                   # the carts' role goldens, while they exist (above)
             RP_SETTINGS_TS_LIST="${_rp_settings_ts_list}"  # the TS the [settings] oracle reads, written above
             RP_SETTINGS_TS_ROOT="${CMAKE_SOURCE_DIR}"      # and the root its repo-relative names resolve against
             RP_PORTS_TS_PATH="${CMAKE_SOURCE_DIR}/packages/core/ts/ports.ts"  # the queue capacities
             RP_BUILD_TYPE="$<CONFIG>")                 # the bench prints the configuration it was built in


add_dependencies(retroplug-engine-graph-test retroplug-script-test-bundle)  # the embedded bytecode first

# The product table and its golden (test/engine-graph/Packages.test.cpp): a binary of its own, since the table must link
# every package any product names (cmake/packages.cmake, retroplug_product_table), Mesen's statically among them to
# call rp_mesen_package for a registration row. It runs no core: it reads each product's registration and constructs
# an Engine that holds one product's packages. It outlives part 6.
retroplug_add_test_binary(
    NAME     retroplug-products-test
    SOURCES  test/engine-graph/Packages.test.cpp       # each product registers the node types its golden row holds
    LIBS     retroplug-backend                         # Engine, the graph and the script host
    PACKAGES ${RP_DEV_PACKAGES}
    DEFS     RP_PRODUCT_REGISTRATIONS_PATH="${CMAKE_CURRENT_SOURCE_DIR}/test/engine-graph/golden/product-registrations.json")

# BuildGraphGoldens' part 6 rows: the 14 role rows and the cart rows, whose documents name Mesen's consoles or the N8
# cart node, planned and run on real Mesen cores. The one Catch2 binary in this tree that registers Mesen's package
# (NodeRig under RP_TEST_MESEN_ROWS). Deleted in part 6 with the rows: they move with the N8 cart code when Mesen's
# consoles leave this tree.
retroplug_add_test_binary(
    NAME     retroplug-part6-goldens-test
    SOURCES  test/engine-graph/BuildGraphGoldens.test.cpp
    LIBS     retroplug-backend                         # Engine, the graph and the script host
             retroplug-consolefix-nodes                # the fixture console, statically (GraphDocs.hpp addFixture)
             retroplug-testing-node-rig                # the SDK's node rig, which engine-graph/NodeRig.hpp composes
             retroplug-testing-deterministic           # every core powers on in a fixed state (two identical agree)
             retroplug-launchpad-harness               # HarnessSurfaceLink, which the RPC engine stages into
    PACKAGES ${RP_DEV_PACKAGES}
    PROVIDERS n8
    INCLUDES ${RP_QUICKJS_INCLUDE}
             ${CMAKE_SOURCE_DIR}/packages/n8/native/test   # FakeN8.hpp, which TestDevices.hpp includes
    DEFS     RP_TEST_MESEN_ROWS=1                       # the part 6 rows, on Mesen
             RP_MGB_ROM_PATH="${CMAKE_SOURCE_DIR}/packages/mgb/rom/mGB.gb"
             RP_BLIPTOASTER_ROM_PATH="${CMAKE_SOURCE_DIR}/resources/roms/bliptoaster.nes"
             RP_CONSOLEFIX_ROM_PATH="${CMAKE_SOURCE_DIR}/packages/native/test/packs/console-fixture/roms/tone.rpfix"
             RP_CONSOLEFIX_ROMS_DIR="${CMAKE_SOURCE_DIR}/packages/native/test/packs/console-fixture/roms"
             RP_SMS_ROM_PATH="${CMAKE_SOURCE_DIR}/resources/roms/smsggdj_v0_45.sms"
             RP_BUILD_GRAPH_GOLDENS_PATH="${CMAKE_SOURCE_DIR}/packages/retroplug/test/graph/golden/build-graph.json"
             RP_BUILD_GRAPH_ROLE_GOLDENS_PATH="${CMAKE_SOURCE_DIR}/packages/retroplug/test/graph/golden/build-graph-roles.json")
# The providers headers retroplug_product() would generate for two products over this binary's own package list, which
# Providers.test.cpp holds beside this binary's own: one naming no package's provider (nothing starts, nothing is
# mounted), and one naming a package this binary leaves out (the pack's provider starts when it is named, and only then).
retroplug_providers_header("${CMAKE_BINARY_DIR}/packages/test/without/rp_product_providers.hpp"
                           "packages/native/cmake/tests.cmake (a product naming no provider)"
                           core dsp graph-runtime native)
# The desktop half is linked for this one header only (LIBS above), never by the product: this binary lists the pack
# and starts the N8's provider.
retroplug_providers_header("${CMAKE_BINARY_DIR}/packages/test/named/rp_product_providers.hpp"
                           "packages/native/cmake/tests.cmake (a header naming the launchpad provider)"
                           launchpad)

# The fixture pack and its broken variants (test/packs/fixture): modules nothing links, staged under build/packs/.
add_subdirectory(${CMAKE_CURRENT_SOURCE_DIR}/test/packs/fixture ${CMAKE_BINARY_DIR}/packs-fixture EXCLUDE_FROM_ALL)
add_subdirectory(${CMAKE_CURRENT_SOURCE_DIR}/test/packs/ts-fixture ${CMAKE_BINARY_DIR}/packs-ts-fixture EXCLUDE_FROM_ALL)
add_subdirectory(${CMAKE_CURRENT_SOURCE_DIR}/test/packs/script-fixture ${CMAKE_BINARY_DIR}/packs-script-fixture
                 EXCLUDE_FROM_ALL)
add_subdirectory(${CMAKE_CURRENT_SOURCE_DIR}/test/packs/protocol-fixture ${CMAKE_BINARY_DIR}/packs-protocol-fixture
                 EXCLUDE_FROM_ALL)
add_subdirectory(${CMAKE_CURRENT_SOURCE_DIR}/test/packs/kinds-fixture ${CMAKE_BINARY_DIR}/packs-kinds-fixture
                 EXCLUDE_FROM_ALL)
# RetroPlug's own fixture console (consolefix), its cart and the core's test binary: in no product and never staged
# beside a binary, so a test loads it from build/packs/consolefix/1.0.0 (docs/downloadable-packs-part3b-plan.md).
add_subdirectory(${CMAKE_CURRENT_SOURCE_DIR}/test/packs/console-fixture ${CMAKE_BINARY_DIR}/packs-console-fixture
                 EXCLUDE_FROM_ALL)

# tplcheck: the pack template's native half (templates/pack/native) with its placeholders filled in, built and tested on
# every leg, so /W4 /WX and Apple clang meet the template here before any pack developer does. Each file is written
# into the build tree only when its content changed, and is configure input, so an edit to the template re-runs the
# configure and the rebuild follows. The template's pack.json, root CMakeLists.txt and TS halves are not built here
# (the downstream job scaffolds and builds the whole repo from the SDK).
set(_rp_tplcheck_id tplcheck)
set(_rp_tplcheck_native "${CMAKE_SOURCE_DIR}/templates/pack/native")
set(_rp_tplcheck_out "${CMAKE_BINARY_DIR}/tplcheck/native")
foreach(_rp_tplcheck_file CMakeLists.txt src/Ring.cpp test/Ring.test.cpp)
    set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${_rp_tplcheck_native}/${_rp_tplcheck_file}")
    file(READ "${_rp_tplcheck_native}/${_rp_tplcheck_file}" _rp_tplcheck_text)
    string(REPLACE "__ID_C__" "${_rp_tplcheck_id}" _rp_tplcheck_text "${_rp_tplcheck_text}")
    string(REPLACE "__ID__" "${_rp_tplcheck_id}" _rp_tplcheck_text "${_rp_tplcheck_text}")
    file(CONFIGURE OUTPUT "${_rp_tplcheck_out}/${_rp_tplcheck_file}" CONTENT "${_rp_tplcheck_text}" @ONLY)
endforeach()
add_subdirectory("${_rp_tplcheck_out}" ${CMAKE_BINARY_DIR}/packages/tplcheck EXCLUDE_FROM_ALL)

# The packs (docs/downloadable-packs-loading-design.md sections 1 and 2, docs/downloadable-packs-m1-plan.md): the folder
# model on a temporary root, the loader's every refusal against the fixture pack's variants (test/packs/fixture), a pack
# reaching a running Engine, two Engines sharing one load, a live load while an audio thread renders (its
# ThreadSanitizer run is tools/run-sanitizer.sh thread's), and the fixture console built as a pack and booted beside
# its static build. Its product is the packs-host list, the plugin's list without bliptoaster, plus the controller
# packages; it links the static retroplug-consolefix-nodes too, which no engine of its registers until a case hands it
# over (Engine::addNodePackage), so the two builds render side by side in one process.
retroplug_add_test_binary(
    NAME     retroplug-packs-test
    SOURCES  test/packs/PackRoots.test.cpp        # the data and cache roots, the platform folder, the pack path
             test/packs/PackManifest.test.cpp      # pack.json, and each malformed member's refusal
             test/packs/PackState.test.cpp         # state.json, its writers, the version locks, a launch's settle
             test/packs/PackArchive.test.cpp       # a .rppack's every refusal, before anything is written
             test/packs/PackInstall.test.cpp       # the installer: now or at the next launch, a refusal, a remove
             test/packs/DevelopmentPacks.test.cpp  # Settings > Packs' saved Development packs, read from config.json
             test/packs/PackLoader.test.cpp        # the table: loads, dependency order, every refusal
             test/packs/PackDiscovery.test.cpp     # which folders a launch loads, and the launch itself
             test/packs/PackEngines.test.cpp       # a pack in a running Engine, two Engines, a live load under audio
             test/packs/ConsoleFixturePack.test.cpp  # the fixture console as a pack, its PCM held to the static build's
             test/packs/BoundaryRules.test.cpp     # the host's code casts nothing by RTTI
             test/packs/PackScript.test.cpp        # the script half: compiled at load, in the table and in Engines
             test/packs/PackProtocol.test.cpp      # the protocol half: the table's trial, the pack list, every Engine
             test/packs/PackKinds.test.cpp         # the kinds half: the table's trial, the pack list, Engines
             test/packs/PackFollowers.test.cpp     # the contexts that follow the table's live loads (m5d design 1)
             ${SCRIPT_TEST_BUNDLE_C}               # rp_script_test_bundle: the other script bundle PackKinds.test.cpp builds an Engine on
    LIBS     retroplug-backend                     # Engine, the process's pack table, the folder model
             retroplug-testing-deterministic       # every core powers on in a fixed state, the pack's copies too
             retroplug-consolefix-nodes               # the fixture console, statically (GraphDocs.hpp addFixture)
             retroplug-packfixture-nodes           # the fixture's types, statically: a second copy beside the pack's
             retroplug-packfixture-second-nodes    # the pair's second package, statically, for the same reason
             retroplug-mqjs-host                   # the script compiler, compileScript
    PACKAGES ${RP_PRODUCT_PACKAGES_packs-host}
    INCLUDES ${CMAKE_CURRENT_SOURCE_DIR}/test/engine-graph  # GraphDocs.hpp
    DEFS     RP_PACKS_BUILD_DIR="${RP_PACKS_DIR}"
             RP_REPO_ROOT="${CMAKE_SOURCE_DIR}"     # the trees BoundaryRules.test.cpp scans
             RP_SCRIPT_PACKS_BUILD_DIR="${CMAKE_BINARY_DIR}/packages"
             RP_PACK_PLATFORM_CMAKE="${RP_PACK_PLATFORM}"
             RP_API_LEVEL_CMAKE=${RP_API_LEVEL}u
             RP_MGB_ROM_PATH="${CMAKE_SOURCE_DIR}/packages/mgb/rom/mGB.gb"
             RP_CONSOLEFIX_ROM_PATH="${CMAKE_SOURCE_DIR}/packages/native/test/packs/console-fixture/roms/tone.rpfix"
             RP_CONSOLEFIX_ROMS_DIR="${CMAKE_SOURCE_DIR}/packages/native/test/packs/console-fixture/roms")
# The packs it loads are modules nothing links, built before it.
get_property(_rp_packfixture_targets GLOBAL PROPERTY RP_PACKFIXTURE_TARGETS)
add_dependencies(retroplug-packs-test ${_rp_packfixture_targets})
# The device-pack toolchain's own outputs, whose ES5 bundles PackScript.test.cpp compiles.
add_dependencies(retroplug-packs-test retroplug-devtest-script-pack retroplug-n8-script-pack)
add_dependencies(retroplug-packs-test retroplug-script-fixture-packs)
if(TARGET retroplug-trackfix-pack)  # absent on a platform with no pack folder (cmake/packs.cmake)
    add_dependencies(retroplug-packs-test retroplug-trackfix-pack retroplug-trackfix-pack-archive)
endif()
# tsfix-proto and tsfix-kind, built from their packages by tools/build-pack-halves.mjs
add_dependencies(retroplug-packs-test retroplug-ts-fixture-packs)
if(TARGET retroplug-consolefix-pack)  # absent on a platform with no pack folder (cmake/packs.cmake)
    add_dependencies(retroplug-packs-test retroplug-consolefix-pack retroplug-consolefix-pack-archive)
endif()

# The heap test (docs/downloadable-packs-m5a-plan.md): no heap block crosses the pack boundary. consolefix-heap, the
# fixture console built as a pack again with a heap of its own (its C++ runtime linked statically on Linux with gcc,
# Windows' static CRT) and a tagging allocator (test/packs/heap/PackHeap.cpp); the test binary tags its own blocks the
# same way (HostHeap.cpp), so a block either side frees that the other allocated is counted. A binary of its own: it
# replaces the global operator new, which retroplug-packs-test must not. macOS builds no module (libc++ is a system
# library whose out-of-line members allocate through the process's operator new, so the pack would not have a heap of
# its own) and the cases skip there.
set(_rp_heap_own_runtime 0)
if(RP_PACK_PLATFORM AND NOT APPLE)
    if(WIN32)
        set(_rp_heap_own_runtime 1)
    elseif(CMAKE_SYSTEM_NAME STREQUAL "Linux" AND CMAKE_CXX_COMPILER_ID STREQUAL "GNU")
        set(_rp_heap_own_runtime 1)
    endif()
    retroplug_pack_module(retroplug-consolefix-heap-pack
        MANIFEST "${CMAKE_CURRENT_SOURCE_DIR}/test/packs/console-fixture/heap/consolefix-heap.pack.json"
        LIBS     retroplug-consolefix-nodes
        SOURCES  "${CMAKE_CURRENT_SOURCE_DIR}/test/packs/heap/PackHeap.cpp"
        EXPORTS  rp_heap_violations rp_heap_blocks rp_heap_allocate rp_heap_free
        ENTRIES  rp_consolefix_package)
    if(CMAKE_SYSTEM_NAME STREQUAL "Linux" AND CMAKE_CXX_COMPILER_ID STREQUAL "GNU")
        target_link_options(retroplug-consolefix-heap-pack PRIVATE -static-libstdc++ -static-libgcc)
    endif()
endif()
retroplug_add_test_binary(
    NAME     retroplug-packs-heap-test
    SOURCES  test/packs/heap/HostHeap.cpp       # the host's tagging operator new and delete
             test/packs/heap/PackHeap.test.cpp  # the cases
    LIBS     retroplug-backend                  # Engine, the pack table, the debug service
    PACKAGES ${RP_PRODUCT_PACKAGES_packs-host}
    INCLUDES ${CMAKE_CURRENT_SOURCE_DIR}/test/engine-graph  # GraphDocs.hpp
    DEFS     RP_PACKS_BUILD_DIR="${RP_PACKS_DIR}"
             RP_HEAP_OWN_RUNTIME=${_rp_heap_own_runtime}
             RP_MGB_ROM_PATH="${CMAKE_SOURCE_DIR}/packages/mgb/rom/mGB.gb"
             RP_CONSOLEFIX_ROM_PATH="${CMAKE_SOURCE_DIR}/packages/native/test/packs/console-fixture/roms/tone.rpfix"
             RP_CONSOLEFIX_ROMS_DIR="${CMAKE_SOURCE_DIR}/packages/native/test/packs/console-fixture/roms")
if(TARGET retroplug-consolefix-heap-pack)
    add_dependencies(retroplug-packs-heap-test retroplug-consolefix-heap-pack)
endif()

# What a manifest may not say, held at every configure: each scratch manifest under test/packages/refused must be
# refused by the reader retroplug_package() runs (cmake/packages.cmake's _retroplug_read_manifest, run here in script
# mode by cmake/check-manifest.cmake) with its own reason, so a rule that stopped firing fails the configure rather than
# going unnoticed; and the manifests that must read do: the N8 pack's, whose desktop entry names a provider and its
# facet, devtest's, with a native entry and a script pack, a scratch package that is a script pack alone, and one
# whose contributions are its app and protocol members, the TS half with no native part.
set(_rp_refused_manifests
    "ProviderOnDevice|entry rp_scratch_package is `device` and names a provider or an rpc"
    "RpcOnDevice|entry scratch-desktop is `device` and names a provider or an rpc"
    "RpcWithoutProvider|entry scratch-desktop names an rpc and no provider"
    "ProviderWithoutDevice|entry scratch-desktop needs \"device\": true or false"
    "EntryWithProvider|would drop the node type with the service"
    "NoContributionMember|has none of a retroplug.native, retroplug.script, retroplug.app, retroplug.protocol or retroplug.embed field"
    "ScriptNotObject|retroplug.script is a STRING, not an object"
    "ScriptWithoutEntry|retroplug.script needs an \"entry\""
    "ScriptEntryMissing|retroplug.script's entry nope.ts does not exist"
    "ScriptWithoutDevice|retroplug.script needs \"device\": true or false"
    "ScriptOnDesktop|retroplug.script is \"device\": false, a desktop script pack, which is reserved"
    "ScriptDeviceWithoutHeap|retroplug.script is a device pack, and needs \"heapBytes\""
    "ScriptHeapTooSmall|\"heapBytes\": a whole number of bytes from 4096 to 524288"
    "ScriptHeapTooBig|\"heapBytes\": a whole number of bytes from 4096 to 524288"
    "ScriptHeapFraction|\"heapBytes\": a whole number of bytes from 4096 to 524288"
    "ScriptHeapString|\"heapBytes\": a whole number of bytes from 4096 to 524288"
    "ProviderTargetWithEntry|keep the entry and drop the target"
    # An audio backend (AUDIO_BACKENDS): a library a product names by id, with an id of its own, on the desktop only.
    "AudioBackendWithEntry|is an audioBackend and an entry or a provider"
    "AudioBackendWithProvider|is an audioBackend and an entry or a provider"
    "AudioBackendOnDevice|and a device image links no audio backend"
    "AudioBackendWithoutId|needs an \"id\": the name a product's AUDIO_BACKENDS and --audio-backend use"
    "AudioBackendWithoutDevice|needs \"device\": true or false"
    "AudioBackendDuplicateId|the audio backend id \"scratch\" is taken"
    # A package's embedded resources (its manifest's `embed`): the id names the generated array, and the file is the
    # package's own.
    "EmbedIdNotIdentifier|retroplug.embed[0] id m-gb is not a C identifier"
    "EmbedFileOutside|which resolves outside the package"
    "EmbedFileMissing|which does not exist"
    "EmbedFileAbsolute|an absolute path"
    "EmbedNotList|retroplug.embed is a STRING, not a list"
    "EmbedEmptyList|retroplug.embed is an empty list"
    "EmbedNoId|retroplug.embed[0] names no id"
    "EmbedDuplicateId|retroplug.embed names mgb twice"
    "EmbedNoFile|embedded mgb names no file"
    "EmbedEmptyFile|which is empty")
foreach(_rp_refused IN LISTS _rp_refused_manifests)
    string(REPLACE "|" ";" _rp_refused "${_rp_refused}")
    list(GET _rp_refused 0 _rp_manifest)
    list(GET _rp_refused 1 _rp_reason)
    execute_process(
        COMMAND ${CMAKE_COMMAND} -DRP_MANIFEST=${CMAKE_CURRENT_SOURCE_DIR}/test/packages/refused/${_rp_manifest}.json
                -P ${CMAKE_SOURCE_DIR}/cmake/check-manifest.cmake
        RESULT_VARIABLE _rp_result OUTPUT_VARIABLE _rp_output ERROR_VARIABLE _rp_output)
    if(_rp_result EQUAL 0)
        message(FATAL_ERROR "test/packages/refused/${_rp_manifest}.json was read; the configure must refuse it")
    endif()
    # CMake wraps a message's lines, so the reason is looked for with the output's whitespace folded.
    string(REGEX REPLACE "[ \t\r\n]+" " " _rp_folded "${_rp_output}")
    string(FIND "${_rp_folded}" "${_rp_reason}" _rp_at)
    if(_rp_at EQUAL -1)
        message(FATAL_ERROR "test/packages/refused/${_rp_manifest}.json was refused, but not with \"${_rp_reason}\":\n"
                            "${_rp_output}")
    endif()
endforeach()
foreach(_rp_read IN ITEMS "${CMAKE_SOURCE_DIR}/packages/n8/package.json"
                          "${CMAKE_SOURCE_DIR}/packages/devtest/package.json"
                          "${CMAKE_CURRENT_SOURCE_DIR}/test/packages/read/ScriptOnly.json"
                          "${CMAKE_CURRENT_SOURCE_DIR}/test/packages/read/AppAndProtocolOnly.json"
                          # An `embed` alone is a package: mgb's ROM needs nothing else of it.
                          "${CMAKE_CURRENT_SOURCE_DIR}/test/packages/read/EmbedOnly.json")
    execute_process(
        COMMAND ${CMAKE_COMMAND} -DRP_MANIFEST=${_rp_read} -P ${CMAKE_SOURCE_DIR}/cmake/check-manifest.cmake
        RESULT_VARIABLE _rp_result OUTPUT_VARIABLE _rp_output ERROR_VARIABLE _rp_output)
    if(NOT _rp_result EQUAL 0)
        message(FATAL_ERROR "${_rp_read} did not read in script mode:\n${_rp_output}")
    endif()
endforeach()

# What a product may not carry twice: two of its packages embedding one resource id, or two entries whose generated
# symbols run together (cmake/packages.cmake's _retroplug_embed_entries and _retroplug_embed_symbol). Both are held by a
# script-mode fixture, the way the manifest rules above are, since a product's table would need targets to reach. The
# third pair's ids differ and are different packages' whole names run together to one symbol - the tree's own pair of
# names, `lsdj` + `launchpad_kit` and `lsdj-launchpad` + `kit` - and the pair with distinct symbols must hold, so a rule
# that started refusing everything fails here too.
set(_rp_embed_fixtures
    "duplicate|alpha|beta|package beta embeds mgb, which package alpha already embeds"
    "symbol|lsdj|lsdj-launchpad|package lsdj embeds one whose id runs together with lsdj-launchpad's to the symbol"
    # An entry defines two C names (bin2c's array and its length), so a run-together into the length object is refused
    # too: `alpha` + `rom` makes rp_embed_alpha_rom_len, which `alpha_rom` + `len` also makes as its array.
    "len|alpha|alpha_rom|bin2c defines an array and its length, so the build would define rp_embed_alpha_rom_len twice")
foreach(_rp_embed IN LISTS _rp_embed_fixtures)
    string(REPLACE "|" ";" _rp_embed "${_rp_embed}")
    list(GET _rp_embed 0 _rp_case)
    list(GET _rp_embed 1 _rp_alpha)
    list(GET _rp_embed 2 _rp_beta)
    list(GET _rp_embed 3 _rp_reason)
    execute_process(
        COMMAND ${CMAKE_COMMAND}
                -DRP_EMBED_ALPHA=${CMAKE_CURRENT_SOURCE_DIR}/test/packages/embeds/${_rp_case}/${_rp_alpha}/package.json
                -DRP_EMBED_BETA=${CMAKE_CURRENT_SOURCE_DIR}/test/packages/embeds/${_rp_case}/${_rp_beta}/package.json
                -DRP_EMBED_ALPHA_NAME=${_rp_alpha} -DRP_EMBED_BETA_NAME=${_rp_beta}
                -P ${CMAKE_SOURCE_DIR}/cmake/check-embeds.cmake
        RESULT_VARIABLE _rp_result OUTPUT_VARIABLE _rp_output ERROR_VARIABLE _rp_output)
    if(_rp_result EQUAL 0)
        message(FATAL_ERROR "test/packages/embeds/${_rp_case} was read; the configure must refuse it")
    endif()
    string(REGEX REPLACE "[ \t\r\n]+" " " _rp_folded "${_rp_output}")
    string(FIND "${_rp_folded}" "${_rp_reason}" _rp_at)
    if(_rp_at EQUAL -1)
        message(FATAL_ERROR "test/packages/embeds/${_rp_case} was refused, but not with its reason:\n${_rp_output}")
    endif()
endforeach()
execute_process(
    COMMAND ${CMAKE_COMMAND}
            -DRP_EMBED_ALPHA=${CMAKE_CURRENT_SOURCE_DIR}/test/packages/embeds/distinct/alpha/package.json
            -DRP_EMBED_BETA=${CMAKE_CURRENT_SOURCE_DIR}/test/packages/embeds/distinct/beta/package.json
            -P ${CMAKE_SOURCE_DIR}/cmake/check-embeds.cmake
    RESULT_VARIABLE _rp_result OUTPUT_VARIABLE _rp_output ERROR_VARIABLE _rp_output)
if(NOT _rp_result EQUAL 0)
    message(FATAL_ERROR "test/packages/embeds/distinct did not hold:\n${_rp_output}")
endif()

# The product table's branch for a product whose packages embed nothing (cmake/packages.cmake): the generated source
# answers a count of 0 and a null table. No product in the tree has that shape (every desktop product lists mgb), so it is
# held by a project of its own, configured, built and run here. Generation alone would not hold that the branch compiles;
# running the check holds what it answers, and that the registration beside it is still the packages' entries.
set(_rp_product_fixture "${CMAKE_BINARY_DIR}/packages/product-no-embeds")
execute_process(
    COMMAND ${CMAKE_COMMAND} -S ${CMAKE_CURRENT_SOURCE_DIR}/test/packages/product -B "${_rp_product_fixture}"
            -DRP_ROOT=${CMAKE_SOURCE_DIR}
    RESULT_VARIABLE _rp_result OUTPUT_VARIABLE _rp_output ERROR_VARIABLE _rp_output)
if(NOT _rp_result EQUAL 0)
    message(FATAL_ERROR "test/packages/product did not configure:\n${_rp_output}")
endif()
execute_process(
    COMMAND ${CMAKE_COMMAND} --build "${_rp_product_fixture}"
    RESULT_VARIABLE _rp_result OUTPUT_VARIABLE _rp_output ERROR_VARIABLE _rp_output)
if(NOT _rp_result EQUAL 0)
    message(FATAL_ERROR "test/packages/product did not build:\n${_rp_output}")
endif()
execute_process(
    COMMAND "${_rp_product_fixture}/bin/rp_fixture_product_check${CMAKE_EXECUTABLE_SUFFIX}"
    RESULT_VARIABLE _rp_result OUTPUT_VARIABLE _rp_output ERROR_VARIABLE _rp_output)
if(NOT _rp_result EQUAL 0)
    message(FATAL_ERROR "test/packages/product's check answered ${_rp_result}: a product with no embed must answer a "
                        "count of 0 and a null table, and its registration must list the package's entry\n${_rp_output}")
endif()

# What a package's native targets may not reach (docs/modular-graph-phase-f1-design.md section 4,
# cmake/packages.cmake's _retroplug_check_native_boundaries): a target of a package its manifest does not declare, and an
# include directory in such a package's tree, are each refused with the package, the target and the dependency named.
# Held the way the manifest rules above are: cmake/check-native-boundaries.cmake runs one fixture package in script mode
# (a real target's properties need a target, which script mode has none of), each must be refused with its own reason,
# and one that declares what it reaches must hold, so a rule that started refusing everything fails the configure too.
set(_rp_refused_native
    "UndeclaredLink|links retroplug-graph, a target of the graph-runtime package, which scratch does not declare"
    "UndeclaredInclude|which is in the graph-runtime package's tree, which scratch does not declare"
    # The same refusals when the manifest declares through retroplug.requires / retroplug.devRequires: a name there
    # grants what a dependency does and no more, and a malformed member is refused naming the package.
    "RequiresUndeclared|links retroplug-graph, a target of the graph-runtime package, which scratch does not declare"
    "DevRequiresLink|links retroplug-testing, a target of the testing package, which scratch does not declare"
    "RequiresMalformedName|scratch: retroplug.requires[1] must be a"
    "RequiresNotArray|scratch: retroplug.devRequires must be an array"
    "DevDependencyLink|links retroplug-testing, a target of the testing package, which scratch does not declare"
    "ShellLink|links retroplug-backend, a target of the shell (packages/native): no package may use the shell"
    "ShellInclude|which is in the shell (packages/native): no package may use the shell"
    "UndeclaredSource|compiles ${CMAKE_SOURCE_DIR}/packages/graph-runtime/native/src/foo.cpp, which is in the graph-runtime package's tree"
    "ShellSource|compiles ${CMAKE_SOURCE_DIR}/packages/native/src/foo.cpp, which is in the shell (packages/native)"
    "Unjudged|which the boundary check cannot evaluate"
    # A Mesen-shaped package reaching the N8 pack must declare it.
    "MesenN8Undeclared|links retroplug-n8, a target of the n8 package, which mesen does not declare"
    # And declaring the N8 pack grants nothing of n8-wire, which the N8 pack links: a declaration is not transitive, so
    # linking the wire is refused the same way.
    "N8WireUndeclared|links retroplug-n8-wire, a target of the n8-wire package, which mesen does not declare"
    # A test target that opens a package's file by the path its manifest gives: a compile definition is a link by another
    # name, so it is judged like one (the same test, declared as a devDependency, holds below).
    "TestDefinesUndeclared|defines RP_ROM_PATH as ${CMAKE_SOURCE_DIR}/packages/mgb/rom/mGB.gb, which is in the mgb package's tree, which scratch does not declare"
    # The same definition in the quoted form every DEFS in the tree writes (NAME="${...}"): the property keeps the
    # quotes, so the path is judged after they come off, and the declared twin below holds.
    "TestDefinesUndeclaredQuoted|defines RP_ROM_PATH as ${CMAKE_SOURCE_DIR}/packages/mgb/rom/mGB.gb, which is in the mgb package's tree, which scratch does not declare")
foreach(_rp_refused IN LISTS _rp_refused_native)
    string(REPLACE "|" ";" _rp_refused "${_rp_refused}")
    list(GET _rp_refused 0 _rp_fixture)
    list(GET _rp_refused 1 _rp_reason)
    execute_process(
        COMMAND ${CMAKE_COMMAND} -DRP_BOUNDARY_FIXTURE=${CMAKE_CURRENT_SOURCE_DIR}/test/packages/refused-native/${_rp_fixture}.json
                -P ${CMAKE_SOURCE_DIR}/cmake/check-native-boundaries.cmake
        RESULT_VARIABLE _rp_result OUTPUT_VARIABLE _rp_output ERROR_VARIABLE _rp_output)
    if(_rp_result EQUAL 0)
        message(FATAL_ERROR "test/packages/refused-native/${_rp_fixture}.json was accepted; the configure must refuse it")
    endif()
    string(REGEX REPLACE "[ \t\r\n]+" " " _rp_folded "${_rp_output}")
    string(FIND "${_rp_folded}" "${_rp_reason}" _rp_at)
    if(_rp_at EQUAL -1)
        message(FATAL_ERROR "test/packages/refused-native/${_rp_fixture}.json was refused, but not with \"${_rp_reason}\":\n"
                            "${_rp_output}")
    endif()
endforeach()
foreach(_rp_read IN ITEMS DeclaredBoundaries RequiresDeclared DevRequiresTest TestDevDependency
                        TestDefinesDevDeclared TestDefinesDevDeclaredQuoted MesenN8Declared MesenN8WireDeclared)
    execute_process(
        COMMAND ${CMAKE_COMMAND} -DRP_BOUNDARY_FIXTURE=${CMAKE_CURRENT_SOURCE_DIR}/test/packages/read/${_rp_read}.json
                -P ${CMAKE_SOURCE_DIR}/cmake/check-native-boundaries.cmake
        RESULT_VARIABLE _rp_result OUTPUT_VARIABLE _rp_output ERROR_VARIABLE _rp_output)
    if(NOT _rp_result EQUAL 0)
        message(FATAL_ERROR "test/packages/read/${_rp_read}.json did not hold:\n${_rp_output}")
    endif()
endforeach()

# The gatherer itself (cmake/packages.cmake's retroplug_check_package_boundaries), which the rule fixtures above cannot
# reach: it reads targets and their SOURCE_DIR. A project of its own under test/packages/gather, configured here, defines
# alpha before beta, so a link from alpha to beta's helper is to a target defined later, and attributes a helper its
# manifest never names to beta. Each case is one shape; a refusal case must fail with its reason, a read case must hold.
set(_rp_gather_cases
    "later|refused|links retroplug-beta-helper, a target of the beta package"
    "shell|refused|a target of the shell (packages/native)"
    "dev-library|refused|links retroplug-testing, a target of the testing package"
    "declared|holds|"
    "test-dev|holds|"
    "genex|refused|links retroplug-beta-helper, a target of the beta package"
    "genex-declared|holds|"
    "interface-include|refused|which is in the beta package's tree, which alpha does not declare"
    "source-outside|refused|compiles ${CMAKE_CURRENT_SOURCE_DIR}/test/packages/gather/packages/beta/native/src/x.cpp, which is in the beta"
    "alias|refused|links retroplug-beta, a target of the beta package, which alpha does not declare"
    "alias-declared|holds|"
    "defs|refused|defines RP_ROM_PATH as ${CMAKE_CURRENT_SOURCE_DIR}/test/packages/gather/packages/beta/native/src/rom.gb, which is in the beta"
    "defs-dev|holds|"
    "defs-quoted|refused|defines RP_ROM_PATH as ${CMAKE_CURRENT_SOURCE_DIR}/test/packages/gather/packages/beta/native/src/rom.gb, which is in the beta"
    "defs-dev-quoted|holds|"
    "comment-only|holds|"
    "testing-dependency|refused|reach the native test helpers (packages/testing/native), and are no test binary: retroplug-alpha (retroplug-testing)"
    "testing-allocator|refused|reach the native test helpers (packages/testing/native), and are no test binary: retroplug-alpha (retroplug-testing-allocator)"
    "test-dev-allocator|holds|"
    "runtime-library|refused|retroplug-audio-test -> tjs"
    "runtime-bare|holds|"
    "runtime-chain|refused|retroplug-audio-test -> scratch-backend -> tjs"
    "runtime-missing|refused|`retroplug-no-such-binary` is one of the targets this rule guards"
    "runtime-addon-off|holds|"
    "copt|refused|adds the include directory ${CMAKE_CURRENT_SOURCE_DIR}/test/packages/gather/packages/beta/native/src, which is in the beta"
    "copt-genex|refused|adds the include directory ${CMAKE_CURRENT_SOURCE_DIR}/test/packages/gather/packages/beta/native/src, which is in the beta"
    "copt-relative|refused|names -I../beta/native/src, which the boundary check cannot evaluate"
    "copt-iquote|refused|adds the include directory ${CMAKE_CURRENT_SOURCE_DIR}/test/packages/gather/packages/beta/native/src, which is in the beta"
    "copt-idirafter|refused|adds the include directory ${CMAKE_CURRENT_SOURCE_DIR}/test/packages/gather/packages/beta/native/src, which is in the beta"
    "copt-isystem|refused|adds the include directory ${CMAKE_CURRENT_SOURCE_DIR}/test/packages/gather/packages/beta/native/src, which is in the beta"
    "copt-shell|refused|adds the include directory ${CMAKE_CURRENT_SOURCE_DIR}/test/packages/gather/packages/beta/native/src, which is in the beta"
    "copt-external|refused|adds the include directory ${CMAKE_CURRENT_SOURCE_DIR}/test/packages/gather/packages/beta/native/src, which is in the beta"
    "link-path|refused|which is in the beta package's tree, which alpha does not declare"
    "link-path-shell|refused|which is in the shell (packages/native)"
    "link-options-dir|refused|adds the link directory ${CMAKE_CURRENT_SOURCE_DIR}/test/packages/gather/packages/beta/lib, which is in the beta"
    "link-options-name|refused|links -lretroplug-beta, a library of the beta package, which alpha does not declare"
    "link-options-name-shell|refused|links -lretroplug-backend, a library of the shell (packages/native)"
    "includes-target-property|refused|takes the include directories of retroplug-beta, a target of the beta package"
    "objects|refused|compiles the objects of retroplug-beta-objects, a target of the beta package"
    "objects-declared|holds|"
    "unjudged|refused|which the boundary check cannot evaluate")
foreach(_rp_case IN LISTS _rp_gather_cases)
    string(REPLACE "|" ";" _rp_case "${_rp_case}")
    list(GET _rp_case 0 _rp_name)
    list(GET _rp_case 1 _rp_expect)
    list(GET _rp_case 2 _rp_reason)
    execute_process(
        COMMAND ${CMAKE_COMMAND} -S ${CMAKE_CURRENT_SOURCE_DIR}/test/packages/gather
                -B ${CMAKE_BINARY_DIR}/packages/gather-${_rp_name}
                -DRP_GATHER_CASE=${_rp_name} -DRP_ROOT=${CMAKE_SOURCE_DIR}
        RESULT_VARIABLE _rp_result OUTPUT_VARIABLE _rp_output ERROR_VARIABLE _rp_output)
    if(_rp_expect STREQUAL "refused")
        if(_rp_result EQUAL 0)
            message(FATAL_ERROR "test/packages/gather (${_rp_name}) held; the configure must refuse it:\n${_rp_output}")
        endif()
        string(REGEX REPLACE "[ \t\r\n]+" " " _rp_folded "${_rp_output}")
        string(FIND "${_rp_folded}" "${_rp_reason}" _rp_at)
        if(_rp_at EQUAL -1)
            message(FATAL_ERROR "test/packages/gather (${_rp_name}) was refused, but not with \"${_rp_reason}\":\n"
                                "${_rp_output}")
        endif()
    elseif(NOT _rp_result EQUAL 0)
        message(FATAL_ERROR "test/packages/gather (${_rp_name}) did not hold:\n${_rp_output}")
    endif()
endforeach()

# The audio backends' positive control: the generator itself, run by the product-lists fixture (so the header is
# written by a configure that completes - a file(GENERATE) output is not readable in the configure that makes it), with
# two ids and with none.
foreach(_rp_audio_case "audio-header-named;rp_alpha_audio_backend;rp_gamma_audio_backend"
                       "audio-header-none;none;none")
    list(GET _rp_audio_case 0 _rp_name)
    list(GET _rp_audio_case 1 _rp_first)
    list(GET _rp_audio_case 2 _rp_second)
    execute_process(
        COMMAND ${CMAKE_COMMAND} -S ${CMAKE_CURRENT_SOURCE_DIR}/test/packages/product-lists
                -B ${CMAKE_BINARY_DIR}/packages/product-lists-${_rp_name}
                -DPRODUCT_LIST_CASE=${_rp_name} -DRP_ROOT=${CMAKE_SOURCE_DIR}
        RESULT_VARIABLE _rp_result OUTPUT_VARIABLE _rp_output ERROR_VARIABLE _rp_output)
    if(NOT _rp_result EQUAL 0)
        message(FATAL_ERROR "product-lists/${_rp_name} did not configure:\n${_rp_output}")
    endif()
    set(_rp_header "${CMAKE_BINARY_DIR}/packages/product-lists-${_rp_name}/audio-header/rp_product_audio_backends.hpp")
    if(NOT EXISTS "${_rp_header}")
        message(FATAL_ERROR "product-lists/${_rp_name} wrote no ${_rp_header}")
    endif()
    file(READ "${_rp_header}" _rp_text)
    if(_rp_first STREQUAL "none")
        string(FIND "${_rp_text}" "this product names no audio backend" _rp_at)
        if(_rp_at EQUAL -1)
            message(FATAL_ERROR "product-lists/${_rp_name}: an empty list must say so, and does not")
        endif()
        string(FIND "${_rp_text}" "out.push_back(rp::audio::" _rp_at)
        if(NOT _rp_at EQUAL -1)
            message(FATAL_ERROR "product-lists/${_rp_name}: a product naming no backend has a list that is not empty")
        endif()
    else()
        string(FIND "${_rp_text}" "rp::audio::${_rp_first}()" _rp_firstAt)
        string(FIND "${_rp_text}" "rp::audio::${_rp_second}()" _rp_secondAt)
        if(_rp_firstAt EQUAL -1 OR _rp_secondAt EQUAL -1)
            message(FATAL_ERROR "product-lists/${_rp_name}: the header does not declare ${_rp_first} and ${_rp_second}")
        endif()
        if(NOT _rp_firstAt LESS _rp_secondAt)
            message(FATAL_ERROR "product-lists/${_rp_name}: the factories are not in the order they were named")
        endif()
    endif()
endforeach()

# retroplug_product()'s list rules and the subsequence rule the root configure applies, which are refusals of the
# DECLARATION rather than of a target's properties: test/packages/product-lists is a project of its own, and a case
# must fail with its reason. `packages-no-list` holds the list rule (a product whose packages are no list's would
# otherwise build a set of bundles its generator cannot write), and `subsequence-twice` the duplicate rule (a
# duplicate sits at the same index, which is not less than itself).
set(_rp_list_cases
    "list-both|refused|LIST and PACKAGES are one choice"
    "list-unknown|refused|LIST names the product nowhere, which the root package.json's retroplug.products does not declare"
    "packages-no-list|refused|PACKAGES names no retroplug.products list, and this build makes bundles"
    "subsequence-out-of-order|refused|retroplug.products.out-of-order lists alpha out of the order"
    "subsequence-twice|refused|retroplug.products.twice lists alpha twice"
    # The audio backends a product names (AUDIO_BACKENDS): the ids its manifests declare, each once, each of a package it
    # lists, and never on a device product. The positive controls are the fixture's own audio-header-named /
    # audio-header-none below (the header a product's order generates, and the empty list), and the real products'
    # headers, read by the configure's own checks.
    "backend-unknown|refused|AUDIO_BACKENDS names `nowhere`, which no manifest declares"
    "backend-twice|refused|AUDIO_BACKENDS names `alpha-audio` twice"
    "backend-not-listed|refused|names `gamma-audio`, whose package `gamma` this product does not list"
    "device-with-backends|refused|a device product links no audio backend, so AUDIO_BACKENDS names nothing it could"
    "shipped-dev-only|refused|carries beta, which only retroplug.products.dev lists")
foreach(_rp_case IN LISTS _rp_list_cases)
    string(REPLACE "|" ";" _rp_case "${_rp_case}")
    list(GET _rp_case 0 _rp_name)
    list(GET _rp_case 1 _rp_expect)
    list(GET _rp_case 2 _rp_reason)
    execute_process(
        COMMAND ${CMAKE_COMMAND} -S ${CMAKE_CURRENT_SOURCE_DIR}/test/packages/product-lists
                -B ${CMAKE_BINARY_DIR}/packages/product-lists-${_rp_name}
                -DPRODUCT_LIST_CASE=${_rp_name} -DRP_ROOT=${CMAKE_SOURCE_DIR}
        RESULT_VARIABLE _rp_result OUTPUT_VARIABLE _rp_output ERROR_VARIABLE _rp_output)
    if(NOT _rp_expect STREQUAL "refused")
        message(FATAL_ERROR "test/packages/product-lists (${_rp_name}) is listed as ${_rp_expect}, and a fixture case is "
                            "a refusal")
    endif()
    if(_rp_result EQUAL 0)
        message(FATAL_ERROR "test/packages/product-lists (${_rp_name}) held; the configure must refuse it:\n${_rp_output}")
    endif()
    string(REGEX REPLACE "[ \t\r\n]+" " " _rp_folded "${_rp_output}")
    string(FIND "${_rp_folded}" "${_rp_reason}" _rp_at)
    if(_rp_at EQUAL -1)
        message(FATAL_ERROR "test/packages/product-lists (${_rp_name}) was refused, but not with \"${_rp_reason}\":\n"
                            "${_rp_output}")
    endif()
endforeach()

# Guards the native file watcher (NativeFileWatcher over efsw): config.json + bindings/ recursive detection,
# registered-ROM parent-dir watches, and the unregistered-file filter. It links the watcher library alone (the host
# runtime library takes its own threads), so it is no engine carrier and needs no exemption from the product check;
# the service it is handed to is HostRpcWatching.test.cpp's, which links no watcher.
retroplug_add_test_binary(
    NAME     retroplug-watcher-test
    SOURCES  test/watcher/NativeFileWatcher.test.cpp
    LIBS     retroplug-file-watcher)                    # NativeFileWatcher + efsw-static + Threads::Threads

# Proves the ThorVG-backed <Lottie> capability: that lv_lottie rasterizes animated vector frames on a
# headless software display (LV_USE_LOTTIE -> ThorVG). Links bare lvgl (which PRIVATE-brings
# lvgl_thorvg) + Catch2: no JS engine needed.
retroplug_add_test_binary(
    NAME     retroplug-lottie-test
    SOURCES  test/ui/LottieRender.test.cpp
    LIBS     lvgl                                      # lv_lottie + lvgl_thorvg (LV_USE_LOTTIE in the active lv_conf.h)
    # The Lottie animation the test rasterizes (a real ~5 KB LVGL example asset).
    DEFS     RP_LOTTIE_JSON_PATH="${DPFJS_PATH}/deps/lv_binding_js/deps/lvgl/examples/widgets/lottie/lv_example_lottie_approve.json")

# Guards the node-graph engine (docs/modular-graph-design.md, Phase A): the executor over raw C-ABI
# nodes, the canonical JSON C++ and TS share, descriptors, the C++ authoring layer, the planner's
# validation codes, plan swaps that keep node state, a node reshaped across a layout change, queues sized
# by their ports and the drops they report, the rp.core nodes, a no-heap check of the block path, and the rp::dsp
# kernels. Self-contained: no core, no txiki, no backend.
retroplug_add_test_binary(
    NAME     retroplug-graph-test
    SOURCES  test/graph/Executor.test.cpp
             test/graph/CanonicalJson.test.cpp
             test/graph/Descriptor.test.cpp
             test/graph/NodeLayer.test.cpp
             test/graph/FixedQueue.test.cpp              # the fixed ingress storage: refusal, compaction and wrap
             test/graph/Registry.test.cpp
             test/graph/Planner.test.cpp
             test/graph/Execution.test.cpp
             test/graph/CoreNodes.test.cpp
             test/graph/NoAlloc.test.cpp
             test/graph/SwapStress.test.cpp
             test/graph/HostCommands.test.cpp
             test/graph/Reshape.test.cpp
             test/graph/Resources.test.cpp            # a node that reads a resource its settings name
             test/graph/SettingsTypes.test.cpp         # rp::text, rp::list and the numeric resource_ref
             test/graph/Fields.test.cpp                # the field walk's names held to reflect-cpp's own
             test/graph/QueueCapacity.test.cpp
             test/graph/MidiFilter.test.cpp           # rp.core.midi-filter through real plans, and its golden
             test/graph/PlannerBench.test.cpp         # hidden: run with "[bench]"
             test/graph/Dsp.test.cpp                  # the rp::dsp kernels: streaming, no allocation, the kit's math
             test/graph/DspNodes.test.cpp             # the rp.dsp nodes, through real plans, against those kernels
             test/graph/DspBufferNodes.test.cpp       # the rp.dsp buffer-reading nodes: normalize, DPCM, seedFrom
             test/graph/DspResample.test.cpp          # rp.dsp.resample, through real plans, against its kernel
             # The kit path's effect wrappers, so the two buffer-reading nodes are held to what
             # rp::lsdj::processEffect does to a buffer, not only to the kernels underneath it. They need the kernels,
             # named in LIBS below, and nothing of the core.
             ${CMAKE_CURRENT_SOURCE_DIR}/src/lsdj/Effects.cpp
    LIBS     retroplug-graph
             retroplug-system                         # system/InputCapacity.hpp, the ingress capacities
             retroplug-core-nodes                     # the rp.core package under test
             retroplug-dsp-nodes                      # the rp.dsp package under test
             retroplug-dsp-resample-nodes             # and the rp.dsp.resample package
             retroplug-dsp-kernels                    # core-free: the standard library
             retroplug-dsp-resample                   # Dsp.test.cpp's resampler
             retroplug-testing-allocator              # the no-allocation checks' CountingAllocator
             Threads::Threads                          # SwapStress runs a real audio thread
    DEFS     RP_GRAPH_GOLDEN_DIR="${CMAKE_CURRENT_SOURCE_DIR}/test/graph/golden"
    # Dsp.test.cpp includes dsp/R8bAllocator.hpp first, and that header includes r8brain's CDSPResampler.h. The dep's
    # include directory is private to the resampler target, so the one test that reads it asks for it here.
    INCLUDES ${CMAKE_SOURCE_DIR}/deps/r8brain
             # The engine tree's header it reads beside the packages: lsdj/Effects.hpp. (system/InputCapacity.hpp is
             # the system package's, whose target LIBS links in.)
             ${CMAKE_CURRENT_SOURCE_DIR}/src)

# Guards the device build of the node SDK (docs/modular-graph-phase-e1-design.md sections 6 and 8): rp.core and rp.dsp
# compiled as a device compiles them (RP_DEVICE, no exceptions, no RTTI) render, through real plans and over ragged
# blocks, what the desktop's builds of the same sources render, bit for bit, created from msgpack where the desktop's
# are created from JSON; their create, activate, process and destroy allocate nothing; and the msgpack settings decode
# keeps JSON's leniency and refusals. The desktop's nodes read msgpack too. The device check runs its types and its
# plan as the image does (DeviceCheck.test.cpp). And a plan exported for the RP2350
# (docs/modular-graph-phase-e3-design.md section 4), loaded by the loader over the device-mode builds in an arena,
# renders what GraphHost renders from the same document, allocating nothing, and each of the loader's and the
# exporter's refusals says why (DevicePlan.test.cpp, which runs retroplug-export-plan too); rp.device.midi-in takes
# what a device host stages, each build alike (DeviceIo.test.cpp), and the box's bridge plan feeds a fake cart link what
# its filter keeps. The Pico box's portable pieces run here too, over its own plan.json (BoxHost.test.cpp: the block
# driver, the staging, the cart link and a whole pass, and plan.json's blob golden), and its Edio link over a fake
# TinyUSB host (UsbCdcTransport.test.cpp). Device script packs run on the MicroQuickJS host, both its builds
# (ScriptPack.test.cpp, docs/modular-graph-phase-e4-design.md section 7): the block API, settings and hooks, each fault
# and a heap that runs out silencing its own pack alone, a warmed block allocating nothing (native or JS), and a plan
# with a script node exported and loaded over the device-mode builds rendering what GraphHost renders, its pack's
# memory sized, placed and refused as the loader does.
#
# Both builds of one source sit in this one binary: the device-mode objects (retroplug_device_mode_objects,
# cmake/packages.cmake, which says how the rename lets them) are the device's build of every package with a `device`
# entry, beside the echo node's own (test/device-mode/DeviceModeNodes.cpp), and the binary links the desktop's build of
# the same entries. Which sources and entries are the device's is the manifests' word (cmake/packages.cmake): the
# objects compile the sources of every `device` entry's target (each one's <target>-device check holds the same list),
# and each device entry is renamed <entry>_device_mode. device-entries.cpp, generated below, lists every device entry
# with both its builds, which is what the test holds a device registration to.
get_property(_rp_packages GLOBAL PROPERTY RP_PACKAGES)
set(_rp_device_packages "")
foreach(_p IN LISTS _rp_packages)
    get_property(_entries GLOBAL PROPERTY RP_PACKAGE_${_p}_DEVICE_ENTRIES)
    get_property(_scriptFn GLOBAL PROPERTY RP_PACKAGE_${_p}_SCRIPT_FN)
    if(_entries OR _scriptFn)  # a device entry, or a script pack (every one a device's): n8's
        list(APPEND _rp_device_packages ${_p})
    endif()
endforeach()
# The Pico box's portable pieces (docs/modular-graph-phase-e3-design.md sections 5 and 8), built for the host: the
# generic box host's sources (pico/host/host.cmake) and the N8 box's cart link, desktop-built here, and the link again
# in the device-mode objects, where it derives the device-mode build's CartLink as the box's derives the device's; the
# box's plan.json and what it is exported for (pico/n8-host/plan.cmake), which BoxHost.test.cpp's golden pins.
include("${CMAKE_SOURCE_DIR}/pico/host/host.cmake")
include("${CMAKE_SOURCE_DIR}/pico/n8-host/plan.cmake")
set(_rp_box_dir "${CMAKE_SOURCE_DIR}/pico/n8-host")

# The test's own device script packs (test/device-mode/script-packs, docs/modular-graph-phase-e4-design.md section 7),
# compiled by the device-pack toolchain as a package's pack is: scripttest holds the MicroQuickJS host to its contract
# (the block API, settings, the hooks, a fault of each kind), hog runs its pack's heap out and slowload's load runs
# past a short deadline. Both builds of each registration are in the binary, as devtest's script pack's are
# (ScriptPack.test.cpp).
set(_rp_script_packs ${CMAKE_CURRENT_SOURCE_DIR}/test/device-mode/script-packs)
retroplug_device_script_pack(scripttest ENTRY ${_rp_script_packs}/scripttest/index.ts HEAP_BYTES 262144
                             PACK_DIR ${_rp_script_packs}/scripttest
                             OUT_DIR ${CMAKE_BINARY_DIR}/device-mode/script-packs/scripttest)
retroplug_device_script_pack(hog ENTRY ${_rp_script_packs}/hog/index.ts HEAP_BYTES 40960
                             PACK_DIR ${_rp_script_packs}/hog OUT_DIR ${CMAKE_BINARY_DIR}/device-mode/script-packs/hog)
retroplug_device_script_pack(slowload ENTRY ${_rp_script_packs}/slowload/index.ts HEAP_BYTES 65536
                             PACK_DIR ${_rp_script_packs}/slowload
                             OUT_DIR ${CMAKE_BINARY_DIR}/device-mode/script-packs/slowload)

# A pack the MicroQuickJS host refuses, held where the packs above are. A script type may not declare category "system"
# (it would promise a core it cannot build, docs/modular-graph-phase-f2-design.md section 3), which the host refuses where
# a pack's types are registered: the toolchain's run of every pack meets that, so it must refuse to compile this one, with
# the host's words. Held as a build step of the binary that would carry such a pack, since the toolchain needs the built
# compiler and runner; never a case, so no suite's counts move.
add_custom_target(retroplug-system-category-pack-refused
    COMMAND ${CMAKE_COMMAND}
            -DNODE=${NODE_EXECUTABLE}
            -DSCRIPT=${RP_PACKAGES_DIR}/retroplug/scripts/build-device-pack.mjs
            -DENTRY=${_rp_script_packs}/system-category/index.ts
            -DNAME=system-category -DHEAP_BYTES=65536
            -DOUT=${CMAKE_BINARY_DIR}/device-mode/script-packs/system-category
            -DPACK_DIR=${_rp_script_packs}/system-category
            -DMQJS=$<TARGET_FILE:mqjs> -DRUNNER=$<TARGET_FILE:retroplug-mqjs-run>
            -P ${CMAKE_SOURCE_DIR}/cmake/refused-script-pack.cmake
    DEPENDS mqjs retroplug-mqjs-run
    COMMENT "the MicroQuickJS host refuses a pack whose type declares category \"system\""
    VERBATIM)

retroplug_device_mode_objects(retroplug-device-mode-objects
    PACKAGES ${_rp_device_packages}
    SOURCES  ${CMAKE_CURRENT_SOURCE_DIR}/test/device-mode/DeviceModeNodes.cpp
             ${_rp_box_dir}/BoxCartLink.cpp
    INCLUDES ${CMAKE_CURRENT_SOURCE_DIR}/test/device-mode
             ${_rp_box_dir}
    SCRIPTS  retroplug-scripttest-script retroplug-hog-script retroplug-slowload-script
    OWNERS   _rp_device_owners)
# The device-mode host's fixed tables (script/MqjsHost.cpp) hold a box's few packs; this binary registers every
# package's and the tests' own (devtest, n8, scripttest, hog, slowload), and the device check's cases
# register the devtest pack again at each heap they run it at (DeviceCheck.test.cpp) and n8's at the box's heap.
target_compile_definitions(retroplug-device-mode-objects PRIVATE RP_MQJS_MAX_PACKS=20)

# The box's Edio link (pico/n8-host/UsbCdcTransport.cpp) over a fake TinyUSB host: its own objects, so the fake
# tusb.h and pico/time.h (test/device-mode/fake-tinyusb) are on no other source's include path.
add_library(retroplug-box-usb-cdc OBJECT EXCLUDE_FROM_ALL ${_rp_box_dir}/UsbCdcTransport.cpp)
set_target_properties(retroplug-box-usb-cdc PROPERTIES CXX_STANDARD 20 CXX_STANDARD_REQUIRED ON)
target_include_directories(retroplug-box-usb-cdc PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/test/device-mode/fake-tinyusb
                                                         ${_rp_box_dir})
target_link_libraries(retroplug-box-usb-cdc PRIVATE retroplug-n8)
# A test's own objects (the [usb-cdc] case's), compiled into retroplug-device-mode-test: judged against the one package
# it reaches (the box link's Edio is the N8 pack's) rather than vouched for whole, so a second package's target here
# fails the boundary check as it would anywhere else (cmake/packages.cmake).
set_target_properties(retroplug-box-usb-cdc PROPERTIES RP_BOUNDARY_DECLARED "n8")

# The test's own scripttest pack defines more node types than a box's few (script/MqjsHost.cpp's RP_MQJS_MAX_TYPES, 16
# on a device), which the device-mode host's fixed tables are sized for.
target_compile_definitions(retroplug-device-mode-objects PRIVATE RP_MQJS_MAX_TYPES=48)

set(_rp_device_rows "")
set(_rp_device_decls "")
foreach(_p IN LISTS _rp_packages)
    get_property(_entries GLOBAL PROPERTY RP_PACKAGE_${_p}_DEVICE_ENTRIES)
    foreach(_e IN LISTS _entries)
        string(APPEND _rp_device_decls
               "extern \"C\" const rp_package* ${_e}(void);\nextern \"C\" const rp_package* ${_e}_device_mode(void);\n")
        string(APPEND _rp_device_rows "        {\"${_p}\", \"${_e}\", &${_e}, &${_e}_device_mode},\n")
    endforeach()
endforeach()
# And every package's script pack: its registration with both builds, and its 64-bit source, which a test registers
# again with another heap (the device check's image figure).
set(_rp_script_rows "")
foreach(_p IN LISTS _rp_packages)
    get_property(_scriptFn GLOBAL PROPERTY RP_PACKAGE_${_p}_SCRIPT_FN)
    if(_scriptFn)
        string(MAKE_C_IDENTIFIER "${_p}" _id)
        string(APPEND _rp_device_decls
               "extern \"C\" const rp_package* ${_scriptFn}(void);\n"
               "extern \"C\" const rp_package* ${_scriptFn}_device_mode(void);\n"
               "extern \"C\" const rp_mqjs_pack_source rp_script_${_id};\n")
        string(APPEND _rp_script_rows
               "        {\"${_p}\", \"${_scriptFn}\", &${_scriptFn}, &${_scriptFn}_device_mode, &rp_script_${_id}},\n")
    endif()
endforeach()
file(GENERATE OUTPUT "${CMAKE_BINARY_DIR}/device-mode/device-entries.cpp" CONTENT
"// Generated by packages/native/cmake/tests.cmake from the packages' manifests: every `device` entry, with the
// desktop's build of it and the device-mode build retroplug-device-mode-objects renames, and every script pack's
// registration likewise, with its 64-bit source. Do not edit.

#include <vector>

#include \"DeviceModeEntries.hpp\"

${_rp_device_decls}
std::vector<DeviceEntry> deviceEntries() {
    return {
${_rp_device_rows}    };
}

std::vector<ScriptEntry> scriptEntries() {
    return {
${_rp_script_rows}    };
}
")

# The device check (packages/graph-runtime/device-check) run on the desktop over the device-mode objects, against the
# header the case generator writes for the RP2350 image and the plans exported for it as the image's build exports them
# (its plan.cmake: plan.json and script-plan.json): the same cases, the same plans, the same code, the same arena size,
# and the image's script pack heap (its packages.cmake's RP_DEVICE_CHECK_SCRIPT_HEAP_BYTES).
set(_rp_device_check_dir ${CMAKE_SOURCE_DIR}/packages/graph-runtime/device-check)
include("${_rp_device_check_dir}/plan.cmake")
include("${_rp_device_check_dir}/packages.cmake")  # RP_DEVICE_CHECK_PACKAGES, which the export is held to
add_custom_command(
    OUTPUT  ${CMAKE_BINARY_DIR}/device-check/DeviceCheckCases.hpp
    COMMAND rp-device-check-cases ${CMAKE_BINARY_DIR}/device-check/DeviceCheckCases.hpp
    DEPENDS rp-device-check-cases
    COMMENT "rp-device-check-cases: the device check's cases"
    VERBATIM)
string(REPLACE ";" "," _rp_device_check_list "${RP_DEVICE_CHECK_PACKAGES}")
string(REPLACE ";" "," _rp_box_list "${N8_HOST_PACKAGES}")
add_custom_command(
    OUTPUT  ${CMAKE_BINARY_DIR}/device-check/DeviceCheckPlan.hpp
    COMMAND retroplug-export-plan "${RP_DEVICE_CHECK_PLAN}" ${CMAKE_BINARY_DIR}/device-check/DeviceCheckPlan.hpp
            --arena ${RP_DEVICE_CHECK_ARENA_BYTES} --sample-rate ${RP_DEVICE_CHECK_PLAN_SAMPLE_RATE}
            --max-frames ${RP_DEVICE_CHECK_PLAN_MAX_FRAMES} --packages ${_rp_device_check_list}
            --header kDeviceCheckPlan
    DEPENDS retroplug-export-plan "${RP_DEVICE_CHECK_PLAN}" "${_rp_device_check_dir}/plan.cmake"
            "${_rp_device_check_dir}/packages.cmake"
    COMMENT "retroplug-export-plan: the device check's plan (plan.json)"
    VERBATIM)
add_custom_command(
    OUTPUT  ${CMAKE_BINARY_DIR}/device-check/DeviceCheckScriptPlan.hpp
    COMMAND retroplug-export-plan "${RP_DEVICE_CHECK_SCRIPT_PLAN}"
            ${CMAKE_BINARY_DIR}/device-check/DeviceCheckScriptPlan.hpp
            --arena ${RP_DEVICE_CHECK_ARENA_BYTES} --sample-rate ${RP_DEVICE_CHECK_PLAN_SAMPLE_RATE}
            --max-frames ${RP_DEVICE_CHECK_PLAN_MAX_FRAMES} --packages ${_rp_device_check_list}
            --header kDeviceCheckScriptPlan
    DEPENDS retroplug-export-plan "${RP_DEVICE_CHECK_SCRIPT_PLAN}" "${_rp_device_check_dir}/plan.cmake"
            "${_rp_device_check_dir}/packages.cmake"
    COMMENT "retroplug-export-plan: the device check's script plan (script-plan.json)"
    VERBATIM)

# What a device-mode build refuses, held at every configure (GCC and Clang): each source under
# test/device-mode/refused must fail to compile as a device compiles it, and fail with its own reason on one of the
# compiler's error lines, so a check that stopped firing (a static_assert gone, the heap-header #error gone) fails the
# configure rather than going unnoticed. HeapHeader is checked only where the standard library is libstdc++: the
# heap-header #error in graph/node.hpp reads libstdc++'s include guards (the device toolchain's library), so under
# libc++ (macOS's AppleClang, a Linux Clang with -stdlib=libc++) that source compiles, the other two are still held,
# and the device check there is the link trap's and graph/node.hpp's static_asserts.
if(NOT MSVC)
    include(CheckCXXSourceCompiles)
    check_cxx_source_compiles("#include <cstddef>
#ifndef __GLIBCXX__
#error not libstdc++
#endif
int main() { return 0; }" RP_STDLIB_IS_LIBSTDCXX)
    set(_rp_refused_sources
        "HeapType|is never built for the device"
        "PointerSettings|a device node's Settings holds only"
        "UnguardedValidate|validate and adjust_layout are the desktop's"
        "UnguardedLayout|incomplete type")
    if(RP_STDLIB_IS_LIBSTDCXX)
        list(APPEND _rp_refused_sources "HeapHeader|a heap or exception header")
    endif()
    get_target_property(_rp_reflect_dir reflectcpp SOURCE_DIR)
    foreach(_rp_refused IN LISTS _rp_refused_sources)
        string(REPLACE "|" ";" _rp_refused "${_rp_refused}")
        list(GET _rp_refused 0 _rp_source)
        list(GET _rp_refused 1 _rp_reason)
        unset(RP_DEVICE_REFUSES_${_rp_source} CACHE)
        try_compile(RP_DEVICE_REFUSES_${_rp_source}
            "${CMAKE_BINARY_DIR}/device-mode-refused/${_rp_source}"
            "${CMAKE_CURRENT_SOURCE_DIR}/test/device-mode/refused/${_rp_source}.cpp"
            CMAKE_FLAGS
                "-DINCLUDE_DIRECTORIES=${CMAKE_SOURCE_DIR}/packages/node-sdk/native/src;${_rp_reflect_dir}/include"
            COMPILE_DEFINITIONS -DRP_DEVICE -fno-exceptions -fno-rtti
            CXX_STANDARD 20
            CXX_STANDARD_REQUIRED ON
            OUTPUT_VARIABLE _rp_output)
        if(RP_DEVICE_REFUSES_${_rp_source})
            message(FATAL_ERROR "test/device-mode/refused/${_rp_source}.cpp compiled in device mode; it must not")
        endif()
        # The reason on a diagnostic line ("error: static assertion failed: ...", "error: #error ..."), not anywhere in
        # the output, which also echoes the source lines a diagnostic quotes.
        string(REGEX MATCHALL "[^\n]*error:[^\n]*" _rp_errors "${_rp_output}")
        string(FIND "${_rp_errors}" "${_rp_reason}" _rp_at)
        if(_rp_at EQUAL -1)
            message(FATAL_ERROR "test/device-mode/refused/${_rp_source}.cpp failed in device mode, but not with "
                                "\"${_rp_reason}\":\n${_rp_output}")
        endif()
        unset(RP_DEVICE_REFUSES_${_rp_source} CACHE)
    endforeach()
endif()

retroplug_add_test_binary(
    NAME     retroplug-device-mode-test
    SOURCES  test/device-mode/DeviceMode.test.cpp
             test/device-mode/DeviceCheck.test.cpp
             test/device-mode/DevicePlan.test.cpp
             test/device-mode/DeviceIo.test.cpp
             test/device-mode/BoxHost.test.cpp
             test/device-mode/UsbCdcTransport.test.cpp
             test/device-mode/ScriptPack.test.cpp
             test/device-mode/N8MidiPolicy.test.cpp
             test/device-mode/FakeTinyUsb.cpp
             ${RP_BOX_HOST_PORTABLE_SOURCES}          # the box host, desktop-built
             ${_rp_box_dir}/BoxCartLink.cpp           # the N8 box's cart link, desktop-built
             ${_rp_box_dir}/CartVolume.cpp            # and its expansion-volume write
             $<TARGET_OBJECTS:retroplug-box-usb-cdc>
             ${_rp_device_check_dir}/DeviceCheck.cpp   # the device check, as a host: desktop-built, C ABI only
             ${_rp_device_check_dir}/N8Protocol.cpp    # its N8 protocol run, over the desktop's build of the pack
             ${CMAKE_BINARY_DIR}/device-check/DeviceCheckCases.hpp
             ${CMAKE_BINARY_DIR}/device-check/DeviceCheckPlan.hpp
             ${CMAKE_BINARY_DIR}/device-check/DeviceCheckScriptPlan.hpp
             ${CMAKE_BINARY_DIR}/device-mode/device-entries.cpp
             $<TARGET_OBJECTS:retroplug-device-mode-objects>
    LIBS     retroplug-graph
             ${_rp_device_owners}                      # the desktop's build of every device entry, the device's twin
             retroplug-dsp-kernels                     # the desktop rp.dsp's kernels (the objects build theirs)
             retroplug-testing-allocator               # the no-allocation checks' CountingAllocator
    INCLUDES ${CMAKE_CURRENT_SOURCE_DIR}/test
             ${CMAKE_CURRENT_SOURCE_DIR}/test/device-mode
             ${_rp_device_check_dir}                   # DeviceCheck.hpp
             ${CMAKE_BINARY_DIR}/device-check          # DeviceCheckCases.hpp, DeviceCheckPlan.hpp
             ${RP_BOX_HOST_INCLUDES}                   # the box host and midi.h
             ${_rp_box_dir}                            # BoxCartLink.hpp, UsbCdcTransport.hpp
             ${CMAKE_SOURCE_DIR}/packages/n8/native/test   # FakeN8.hpp: the cart the box's link is held against
             ${CMAKE_CURRENT_SOURCE_DIR}/src/util      # BuildTarget.hpp: the reference host, for float figures
    DEFS     RP_DEVICE_MODE_GOLDEN_DIR="${CMAKE_CURRENT_SOURCE_DIR}/test/device-mode/golden"
             RP_EXPORT_PLAN_TOOL="$<TARGET_FILE:retroplug-export-plan>"
             RP_BOX_PLAN="${N8_HOST_PLAN}"
             RP_BOX_SAMPLE_RATE=${N8_HOST_PLAN_SAMPLE_RATE}
             RP_BOX_MAX_FRAMES=${N8_HOST_PLAN_MAX_FRAMES}
             RP_BOX_ARENA_BYTES=${N8_HOST_ARENA_BYTES}
             RP_BOX_PACKAGES="${_rp_box_list}"
             RP_DEVICE_CHECK_PLAN="${RP_DEVICE_CHECK_PLAN}"
             RP_DEVICE_CHECK_SCRIPT_PLAN="${RP_DEVICE_CHECK_SCRIPT_PLAN}"
             RP_DEVICE_CHECK_ARENA_BYTES=${RP_DEVICE_CHECK_ARENA_BYTES}
             RP_DEVICE_CHECK_SCRIPT_HEAP_BYTES=${RP_DEVICE_CHECK_SCRIPT_HEAP_BYTES}
             RP_BUILD_DIR="${CMAKE_BINARY_DIR}"
             RP_MQJS_RUN="$<TARGET_FILE:retroplug-mqjs-run>"
             RP_MQJS_RUN_GC="$<TARGET_FILE:retroplug-mqjs-run-gc>")
# The plan cases run the exporter's tool in a process of its own (DevicePlan.test.cpp), and the [debug-gc] case the
# toolchain's runner and its DEBUG_GC build (ScriptPack.test.cpp).
add_dependencies(retroplug-device-mode-test retroplug-export-plan retroplug-mqjs-run retroplug-mqjs-run-gc
                 retroplug-system-category-pack-refused)
