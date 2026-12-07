# __ID__, a RetroPlug pack built on its own against the pack SDK: tools/fetch-sdk.sh fetches the SDK sdk.json pins, and
# tools/ci.sh configures this file with RetroPlugSDK_DIR set to its cmake/ folder.
cmake_minimum_required(VERSION 3.27...3.31)  # 3.27: what RetroPlug's root requires; it also sets CMP0091 NEW

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type (Release, Debug, RelWithDebInfo, MinSizeRel)" FORCE)
endif()

project(retroplug-__ID__ LANGUAGES C CXX)

# The compiler this build uses, for tools/ci.sh's check against the SDK's.
file(WRITE "${CMAKE_BINARY_DIR}/compiler.txt" "${CMAKE_CXX_COMPILER_ID} ${CMAKE_CXX_COMPILER_VERSION}")

find_package(RetroPlugSDK REQUIRED CONFIG)
# native/CMakeLists.txt: the retroplug-__ID__ library, retroplug-__ID__-test and retroplug-__ID__-pack (with its
# -archive), staged at build/packs/__ID__/<version>/.
retroplug_package(__ID__ DIR "${CMAKE_CURRENT_SOURCE_DIR}")
