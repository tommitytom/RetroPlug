# The pack's native half: the retroplug-__ID__ library over src/Ring.cpp, its Catch2 binary, and the pack built from
# them. Added by retroplug_package(__ID__): RetroPlug's configure in its checkout, or this repo's root CMakeLists.txt
# against the pack SDK.

# --- retroplug-__ID__: the rp___ID_C___package entry and rp.__ID__.ring
retroplug_package_library(retroplug-__ID__ ${CMAKE_CURRENT_SOURCE_DIR}/src/Ring.cpp)
target_link_libraries(retroplug-__ID__
    PUBLIC retroplug-system      # the contract headers a pack builds on
           retroplug-node-sdk)   # graph/node.hpp, the authoring layer RingNode is written in

# --- the pack's test binary (cmake/test-binary.cmake), built by name; sources resolve against this directory.
retroplug_add_test_binary(
    NAME     retroplug-__ID__-test
    SOURCES  test/Ring.test.cpp                  # the ring's sine, sample for sample, on the SDK's node rig
    LIBS     retroplug-__ID__
             retroplug-testing-node-rig)         # the SDK's node rig

# --- retroplug-__ID__-pack: the same entry built as a pack, staged at build/packs/__ID__/<version>/ from ../pack.json.
# It builds the TS halves too, which need ../package.json: RetroPlug's own check of this template (tplcheck) has no TS
# halves to build and declares no package, so it skips the pack.
get_property(_rp_declared GLOBAL PROPERTY RP_PACKAGE___ID___DIR)
if(_rp_declared)
    retroplug_pack(__ID__ TS_HALVES)
endif()
