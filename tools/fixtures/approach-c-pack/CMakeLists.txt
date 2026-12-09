# approach-c, a TS-only RetroPlug pack built on its own against the pack SDK: tools/ci.sh configures this file with
# RetroPlugSDK_DIR set to the SDK's cmake/ folder. No native half: the pack is its TS halves alone.
cmake_minimum_required(VERSION 3.27...3.31)  # 3.27: what RetroPlug's root requires; it also sets CMP0091 NEW

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type (Release, Debug, RelWithDebInfo, MinSizeRel)" FORCE)
endif()

project(retroplug-approach-c LANGUAGES C CXX)

find_package(RetroPlugSDK REQUIRED CONFIG)
retroplug_package(approach-c DIR "${CMAKE_CURRENT_SOURCE_DIR}")
# A ROM the pack carries (docs/downloadable-packs-part6-design.md section 3), generated here as a cart repo's CI builds
# its own, so the SDK's ROMS staging is proven out of the tree.
set(_rom "${CMAKE_CURRENT_BINARY_DIR}/rom/approach-c.bin")
add_custom_command(OUTPUT "${_rom}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${CMAKE_CURRENT_BINARY_DIR}/rom"
    COMMAND ${NODE_EXECUTABLE} -e "require('fs').writeFileSync(process.argv[1], 'approach-c ROM\\n')" "${_rom}"
    VERBATIM)
add_custom_target(approach-c-rom DEPENDS "${_rom}")

retroplug_pack(approach-c TS_HALVES ROMS "${_rom}")
# Absent where RP_PACK_PLATFORM is unset (a platform with no pack folder), as the console fixture's is.
if(TARGET retroplug-approach-c-pack-roms)
    add_dependencies(retroplug-approach-c-pack-roms approach-c-rom)
endif()
