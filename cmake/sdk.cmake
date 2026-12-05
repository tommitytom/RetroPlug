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
