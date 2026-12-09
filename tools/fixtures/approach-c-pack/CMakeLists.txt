# approach-c, a TS-only RetroPlug pack built on its own against the pack SDK: tools/ci.sh configures this file with
# RetroPlugSDK_DIR set to the SDK's cmake/ folder. No native half: the pack is its TS halves alone.
cmake_minimum_required(VERSION 3.27...3.31)  # 3.27: what RetroPlug's root requires; it also sets CMP0091 NEW

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type (Release, Debug, RelWithDebInfo, MinSizeRel)" FORCE)
endif()

project(retroplug-approach-c LANGUAGES C CXX)

find_package(RetroPlugSDK REQUIRED CONFIG)
retroplug_package(approach-c DIR "${CMAKE_CURRENT_SOURCE_DIR}")
retroplug_pack(approach-c TS_HALVES)
