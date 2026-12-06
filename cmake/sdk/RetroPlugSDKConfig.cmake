# The pack SDK's CMake package (docs/downloadable-packs-part3-design.md section 1): what a pack repo's root
# CMakeLists.txt finds with find_package(RetroPlugSDK) (RetroPlugSDK_DIR = <sdk>/cmake). It runs from an SDK folder that
# cmake/sdk/stage-sdk.cmake made, which holds this repo's files in this repo's layout, so the functions it includes are
# RetroPlug's own: retroplug_package (a pack repo adds its package with DIR), retroplug_package_library, retroplug_pack
# and retroplug_add_test_binary. It defines the targets a pack compiles against, each built from source in the pack's
# own build (a pack links its own static copies): retroplug-node-sdk, retroplug-graph (the graph runtime, GraphHost: no
# MicroQuickJS), retroplug-system, retroplug-n8-wire, the test helpers (retroplug-testing, retroplug-testing-allocator,
# the node rig retroplug-testing-node-rig and the determinism object retroplug-testing-deterministic), reflect-cpp as
# RetroPlug patches it, and Catch2.
#
# The including project sets CMP0091 NEW before project() (cmake_minimum_required 3.15 or later does), and its build
# type; this file brings the rest of the settings a pack shares with its host (toolchain-settings.cmake).
include_guard(GLOBAL)  # a second find_package(RetroPlugSDK) would add the vendored subdirectories again

get_filename_component(RP_SDK_ROOT "${CMAKE_CURRENT_LIST_DIR}/.." ABSOLUTE)
file(READ "${RP_SDK_ROOT}/retroplug-sdk.json" _rp_sdk_json)
string(JSON RP_SDK_PLATFORM GET "${_rp_sdk_json}" platform)
string(JSON RP_SDK_COMMIT GET "${_rp_sdk_json}" commit)
message(STATUS "RetroPlug SDK ${RP_SDK_PLATFORM} at RetroPlug ${RP_SDK_COMMIT} (${RP_SDK_ROOT})")

# The vendored projects below may declare an older minimum; the static runtime must still reach them.
set(CMAKE_POLICY_DEFAULT_CMP0091 NEW)
include("${RP_SDK_ROOT}/cmake/toolchain-settings.cmake")
include("${RP_SDK_ROOT}/cmake/warning-flags.cmake")

# The halves build (tools/build-pack-halves.mjs) runs on Node with the esbuild the SDK names (its package.json), which
# tools/fetch-sdk.sh in a pack repo installs with npm. Checked here, or Node would find whichever esbuild sits above.
find_program(NODE_EXECUTABLE node REQUIRED)
if(NOT EXISTS "${RP_SDK_ROOT}/node_modules/esbuild/package.json")
    message(FATAL_ERROR "RetroPlugSDK: ${RP_SDK_ROOT} has no esbuild installed; run "
                        "`npm install --prefix ${RP_SDK_ROOT}` (a pack repo's tools/fetch-sdk.sh does)")
endif()

# reflect-cpp, configured as rpcpp configures it (JSON only, its bundled yyjson, static, strict -std=c++20),
# position-independent as dpf.js makes it (deps/dpf.js/CMakeLists.txt), since it is linked into the pack's module.
set(REFLECTCPP_MSGPACK      OFF CACHE BOOL "" FORCE)
set(REFLECTCPP_BUILD_SHARED OFF CACHE BOOL "" FORCE)
add_subdirectory("${RP_SDK_ROOT}/deps/reflectcpp" "${CMAKE_BINARY_DIR}/retroplug-sdk/reflectcpp" EXCLUDE_FROM_ALL)
set_target_properties(reflectcpp PROPERTIES POSITION_INDEPENDENT_CODE ON CXX_EXTENSIONS OFF)

set(CATCH_INSTALL_DOCS   OFF CACHE BOOL "" FORCE)
set(CATCH_INSTALL_EXTRAS OFF CACHE BOOL "" FORCE)
add_subdirectory("${RP_SDK_ROOT}/deps/catch2" "${CMAKE_BINARY_DIR}/retroplug-sdk/catch2" EXCLUDE_FROM_ALL)

# As RetroPlug's own configure does (packages/native/cmake/warnings.cmake): reflect-cpp is header-heavy and its
# templates instantiate inside our translation units, so MSVC's /W4 would judge its code; SYSTEM makes it external.
if(MSVC)
    set_target_properties(reflectcpp PROPERTIES SYSTEM ON)
endif()

# The vendored projects are not ours to fix: quiet them as the root's retroplug_silence_dep_warnings does (GNU and Clang
# only; nothing is guessed for MSVC).
if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
    foreach(_rp_sdk_dep reflectcpp Catch2 Catch2WithMain)
        if(TARGET ${_rp_sdk_dep})
            target_compile_options(${_rp_sdk_dep} PRIVATE -w)
        endif()
    endforeach()
endif()

include("${RP_SDK_ROOT}/cmake/packages.cmake")
include("${RP_SDK_ROOT}/cmake/packs.cmake")
include("${RP_SDK_ROOT}/cmake/test-binary.cmake")
if(NOT RP_PACK_PLATFORM STREQUAL RP_SDK_PLATFORM)
    message(FATAL_ERROR "RetroPlugSDK: this SDK is for ${RP_SDK_PLATFORM}, and this build makes ${RP_PACK_PLATFORM} "
                        "packs (fetch the SDK for this platform)")
endif()

# In the root configure's order: the node SDK first, every other library being built on it.
foreach(_rp_sdk_package node-sdk graph-runtime testing system n8-wire)
    retroplug_package(${_rp_sdk_package})
endforeach()

# The pack repo's targets are added after this file returns, so the warning level (cmake/warning-flags.cmake) is
# applied when its configure ends, to what RetroPlug's own would hold to it: every package's targets (the SDK's and
# the pack's), every pack module and every test binary.
function(_rp_sdk_apply_warnings)
    set(_targets)
    get_property(_packages GLOBAL PROPERTY RP_PACKAGES)
    foreach(_p IN LISTS _packages)
        get_property(_t GLOBAL PROPERTY RP_PACKAGE_${_p}_TARGETS)
        list(APPEND _targets ${_t})
    endforeach()
    get_property(_t GLOBAL PROPERTY RP_PACK_TARGETS)
    list(APPEND _targets ${_t})
    get_property(_t GLOBAL PROPERTY RP_TEST_BINARY_TARGETS)
    list(APPEND _targets ${_t})
    list(REMOVE_DUPLICATES _targets)
    retroplug_strict_warnings(${_targets})
endfunction()
cmake_language(DEFER DIRECTORY "${CMAKE_SOURCE_DIR}" CALL _rp_sdk_apply_warnings)

set(RetroPlugSDK_FOUND TRUE)
