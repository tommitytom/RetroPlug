# RetroPlug's fixture console (docs/downloadable-packs-part3b-plan.md): the console pack RetroPlug's own tests load when
# they need one, so none of them depends on an outside pack. EXCLUDE_FROM_ALL (cmake/tests.cmake), in no product, and
# never staged beside a binary: a test puts build/packs/consolefix/1.0.0 on its pack path.
#
#   consolefix       the console pack: rp.consolefix.tone over a static library as a package's is, with an app, a
#                    consoles and a protocol half (ts/)
#   consolefix-cart  a TS-only pack that requires the "fixture" platform, which loads live after consolefix (cart/)
retroplug_package_library(retroplug-consolefix-nodes ${CMAKE_CURRENT_SOURCE_DIR}/ConsoleFixture.cpp
                          ${CMAKE_CURRENT_SOURCE_DIR}/ConsoleFixtureDebug.cpp
                          ${CMAKE_CURRENT_SOURCE_DIR}/FixtureRing.cpp)
target_link_libraries(retroplug-consolefix-nodes PUBLIC retroplug-system)
target_include_directories(retroplug-consolefix-nodes PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})
retroplug_pack_module(retroplug-consolefix-pack
    MANIFEST  ${CMAKE_CURRENT_SOURCE_DIR}/pack.json
    LIBS      retroplug-consolefix-nodes
    ENTRIES   rp_consolefix_package
    TS_HALVES ${CMAKE_CURRENT_SOURCE_DIR}
    LICENSE   ${CMAKE_CURRENT_SOURCE_DIR}/LICENSE)
# The archive's public route is retroplug_pack(), which builds a package's pack; a fixture is no package, so it calls
# the private helper retroplug_pack_module's own file defines, as the fixture's one use of it.
_retroplug_pack_archive(retroplug-consolefix-pack ${CMAKE_CURRENT_SOURCE_DIR}/pack.json)

# The cart: no native half and no library, its halves built alone (retroplug_pack_module NO_LIBRARY with TS_HALVES), the
# way retroplug_pack builds a package whose manifest names no native entry. A platform with no pack folder has no
# halves target, and so no pack target.
retroplug_pack_module(retroplug-consolefix-cart-pack
    MANIFEST  ${CMAKE_CURRENT_SOURCE_DIR}/cart/pack.json
    NO_LIBRARY
    TS_HALVES ${CMAKE_CURRENT_SOURCE_DIR}/cart)
if(TARGET retroplug-consolefix-cart-pack-halves)
    add_custom_target(retroplug-consolefix-cart-pack)
    add_dependencies(retroplug-consolefix-cart-pack retroplug-consolefix-cart-pack-halves)
endif()

# The core's own cases, built against the static twin.
retroplug_add_test_binary(
    NAME    retroplug-consolefix-test
    SOURCES test/ConsoleFixture.test.cpp
    LIBS    retroplug-consolefix-nodes
            retroplug-testing-allocator
            retroplug-testing-node-rig
    DEFS    RP_CONSOLEFIX_ROMS_DIR="${CMAKE_CURRENT_SOURCE_DIR}/roms")
