# Stages the pack SDK (docs/downloadable-packs-part3-design.md section 1) and writes its archive. Run by the
# retroplug-sdk target (cmake/sdk.cmake) as a script:
#
#   cmake -DREPO=<repo> -DOUT_DIR=<build/sdk/retroplug-sdk-<platform>> -DARCHIVE=<...tar.gz> -DPLATFORM=<platform>
#         -DCLI=<retroplug-cli> -DREFLECTCPP_SOURCE_DIR=<dir> -DAPI_LEVEL=<n> -DNODE=<node>
#         -DCOMPILER=<id version> -P cmake/sdk/stage-sdk.cmake
#
# The folder keeps this repo's layout, so cmake/packages.cmake, cmake/packs.cmake and tools/build-pack-halves.mjs find
# their neighbours from an SDK exactly as from the repo. What it holds is what a pack compiles against and nothing more;
# a file a pack's build needs and this list lacks fails the out-of-tree build (RetroPlug CI's mesen-downstream job).
foreach(_v REPO OUT_DIR ARCHIVE PLATFORM CLI REFLECTCPP_SOURCE_DIR API_LEVEL COMPILER NODE)
    if(NOT DEFINED ${_v} OR "${${_v}}" STREQUAL "")
        message(FATAL_ERROR "stage-sdk.cmake: -D${_v}=... is required")
    endif()
endforeach()
# The esbuild this build bundles with, which npm installs beside the tool in the SDK.
file(READ "${REPO}/node_modules/esbuild/package.json" _esbuild_json)
string(JSON ESBUILD_VERSION GET "${_esbuild_json}" version)
# The TypeScript the contract declarations were generated and are checked with (the root's typescript-5), and the
# versions of the two libraries whose types the declarations mention: zod (SHARED_LIBRARIES') and @types/react (the UI
# runtime's, which lv_binding_js installs).
file(READ "${REPO}/node_modules/typescript-5/package.json" _typescript_json)
string(JSON TYPESCRIPT_VERSION GET "${_typescript_json}" version)
file(READ "${REPO}/packages/core/node_modules/zod/package.json" _zod_json)
string(JSON ZOD_VERSION GET "${_zod_json}" version)
file(READ "${REPO}/deps/dpf.js/deps/lv_binding_js/node_modules/@types/react/package.json" _types_react_json)
string(JSON TYPES_REACT_VERSION GET "${_types_react_json}" version)

file(REMOVE_RECURSE "${OUT_DIR}")
file(MAKE_DIRECTORY "${OUT_DIR}")

# The CMake package and the functions RetroPlug's configure uses.
file(COPY "${REPO}/cmake/sdk/RetroPlugSDKConfig.cmake" "${REPO}/cmake/toolchain-settings.cmake"
          "${REPO}/cmake/warning-flags.cmake"
          "${REPO}/cmake/packages.cmake" "${REPO}/cmake/packs.cmake" "${REPO}/cmake/test-binary.cmake"
          "${REPO}/cmake/pack-archive.cmake" "${REPO}/cmake/bin2c.cmake"
     DESTINATION "${OUT_DIR}/cmake")

# The packages a pack's native half compiles against, and the test helpers its test binary may link.
foreach(_p node-sdk system n8-wire testing)
    file(COPY "${REPO}/packages/${_p}/package.json" "${REPO}/packages/${_p}/native"
         DESTINATION "${OUT_DIR}/packages/${_p}")
endforeach()
# The graph runtime for the testing package's node rig (GraphHost): its sources, not the MicroQuickJS script host, which
# its CMakeLists skips in an SDK build (nothing else in the package includes src/script).
file(COPY "${REPO}/packages/graph-runtime/package.json" "${REPO}/packages/graph-runtime/native"
     DESTINATION "${OUT_DIR}/packages/graph-runtime" PATTERN "script" EXCLUDE)
# The package PACK_BUNDLED's modules live in (a pack may bundle its own copy of them), without its tests.
file(COPY "${REPO}/packages/tracker/package.json" "${REPO}/packages/tracker/ts"
     DESTINATION "${OUT_DIR}/packages/tracker" PATTERN "test" EXCLUDE)
# The node API a protocol or script half bundles (contracts.mjs' NODE_API) and dsp's PACK_BUNDLED module, as source:
# core's and dsp's TypeScript, without their tests, as tracker's above.
foreach(_p core dsp)
    file(COPY "${REPO}/packages/${_p}/package.json" "${REPO}/packages/${_p}/ts"
         DESTINATION "${OUT_DIR}/packages/${_p}" PATTERN "test" EXCLUDE)
endforeach()

# The halves build and what it reads.
file(COPY "${REPO}/tools/build-pack-halves.mjs" "${REPO}/tools/stage-pack-roms.mjs" "${REPO}/tools/ts-options.js"
     "${REPO}/tools/depfile.js" DESTINATION "${OUT_DIR}/tools")
file(COPY "${REPO}/packages/retroplug/host-modules.json" DESTINATION "${OUT_DIR}/packages/retroplug")
file(COPY "${REPO}/packages/retroplug/scripts/lib/contracts.mjs"
     DESTINATION "${OUT_DIR}/packages/retroplug/scripts/lib")
# The ROM rule grammar the tool checks a pack's romRules with.
file(COPY "${REPO}/packages/retroplug/src/packs/resolve/romRules.ts"
     DESTINATION "${OUT_DIR}/packages/retroplug/src/packs/resolve")
# The roms grammar the staging tool checks a pack's roms with.
file(COPY "${REPO}/packages/retroplug/src/packs/packRoms.ts" DESTINATION "${OUT_DIR}/packages/retroplug/src/packs")

# reflect-cpp as the configure patched it (cmake/reflectcpp-patch.cmake), and Catch2: their sources and build, not
# their tests, docs or history.
file(COPY "${REFLECTCPP_SOURCE_DIR}/CMakeLists.txt" "${REFLECTCPP_SOURCE_DIR}/LICENSE"
          "${REFLECTCPP_SOURCE_DIR}/README.md" "${REFLECTCPP_SOURCE_DIR}/reflectcpp-config.cmake.in"
          "${REFLECTCPP_SOURCE_DIR}/vcpkg.json"
          "${REFLECTCPP_SOURCE_DIR}/include" "${REFLECTCPP_SOURCE_DIR}/src"
     DESTINATION "${OUT_DIR}/deps/reflectcpp")
file(COPY "${REPO}/deps/catch2/CMakeLists.txt" "${REPO}/deps/catch2/LICENSE.txt" "${REPO}/deps/catch2/CMake"
          "${REPO}/deps/catch2/src" "${REPO}/deps/catch2/extras"
     DESTINATION "${OUT_DIR}/deps/catch2")

# The CLI a pack's tests run on (file(COPY) keeps its permissions), and the licences a release ships beside it.
file(COPY "${CLI}" DESTINATION "${OUT_DIR}/bin")
file(COPY "${REPO}/LICENSE" DESTINATION "${OUT_DIR}")
file(COPY "${REPO}/packaging/licenses" DESTINATION "${OUT_DIR}")
# The pack template retroplug-cli's `pack new` scaffolds from, found beside the CLI at ../templates/pack.
file(COPY "${REPO}/templates/pack" DESTINATION "${OUT_DIR}/templates")

# esbuild, at the version this build bundles with, for npm to install beside the tool, and the TypeScript and the
# types a pack typechecks its halves against (types/tsconfig.json maps react and zod into this node_modules).
file(WRITE "${OUT_DIR}/package.json" "{
  \"private\": true,
  \"description\": \"The RetroPlug pack SDK's Node dependencies: the esbuild its halves build runs on, and the TypeScript and types its halves are checked with\",
  \"dependencies\": {
    \"esbuild\": \"${ESBUILD_VERSION}\",
    \"typescript\": \"${TYPESCRIPT_VERSION}\",
    \"@types/react\": \"${TYPES_REACT_VERSION}\",
    \"zod\": \"${ZOD_VERSION}\"
  }
}
")

# The contract modules as declarations, with the tsconfig a pack extends (tools/build-contract-types.mjs). The tsconfig
# maps react and zod into the SDK's node_modules, which npm fills later, so the emit reads this repo's copies.
execute_process(COMMAND "${NODE}" "${REPO}/tools/build-contract-types.mjs" "${OUT_DIR}/types"
                        --emit-react "${REPO}/deps/dpf.js/deps/lv_binding_js/node_modules/@types/react"
                        --emit-zod "${REPO}/packages/core/node_modules/zod"
                RESULT_VARIABLE _rc)
if(NOT _rc EQUAL 0)
    message(FATAL_ERROR "stage-sdk.cmake: build-contract-types.mjs failed")
endif()

# What the SDK is: the commit (and whether its tree was dirty, deps/sameboy's configure patches aside), the API level,
# the platform and the compiler its CLI was built with.
execute_process(COMMAND git -C "${REPO}" rev-parse HEAD OUTPUT_VARIABLE _commit OUTPUT_STRIP_TRAILING_WHITESPACE
                RESULT_VARIABLE _rc)
if(NOT _rc EQUAL 0)
    message(FATAL_ERROR "stage-sdk.cmake: git rev-parse HEAD failed in ${REPO}")
endif()
execute_process(COMMAND git -C "${REPO}" status --porcelain --ignore-submodules=dirty
                OUTPUT_VARIABLE _status OUTPUT_STRIP_TRAILING_WHITESPACE RESULT_VARIABLE _rc)
if(NOT _rc EQUAL 0)
    message(FATAL_ERROR "stage-sdk.cmake: git status failed in ${REPO}")
endif()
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
  \"esbuild\": \"${ESBUILD_VERSION}\",
  \"typescript\": \"${TYPESCRIPT_VERSION}\",
  \"typesReact\": \"${TYPES_REACT_VERSION}\",
  \"zod\": \"${ZOD_VERSION}\"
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
