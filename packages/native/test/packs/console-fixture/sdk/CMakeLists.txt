# The fixture console built OUT OF RetroPlug's tree, against a RetroPlug pack SDK alone: ../tools/ci.sh configures this
# folder with RetroPlugSDK_DIR set to the SDK's cmake/ folder. The fixture's own CMakeLists.txt, one folder up, is added
# as RetroPlug's configure adds it (packages/native/cmake/tests.cmake), so the packs and the test binary built here are
# the targets the test tiers build in the tree: retroplug-consolefix-pack (with its -archive), the cart's and
# trackfix's packs, and retroplug-consolefix-test.
cmake_minimum_required(VERSION 3.27...3.31)  # 3.27: what RetroPlug's root requires; it also sets CMP0091 NEW

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type (Release, Debug, RelWithDebInfo, MinSizeRel)" FORCE)
endif()

project(retroplug-consolefix LANGUAGES C CXX)

find_package(RetroPlugSDK REQUIRED CONFIG)
# A source folder outside this one takes an explicit binary folder.
add_subdirectory("${CMAKE_CURRENT_SOURCE_DIR}/.." console-fixture)
