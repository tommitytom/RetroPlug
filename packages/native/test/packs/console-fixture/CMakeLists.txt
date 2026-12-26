# RetroPlug's fixture console (docs/downloadable-packs-part3-design.md): the console pack RetroPlug's own tests load
# when they need one, so none of them depends on an outside pack. EXCLUDE_FROM_ALL (cmake/tests.cmake), in no product,
# and never staged beside a binary: a test puts build/packs/consolefix/1.0.0 on its pack path.
#
#   consolefix       the console pack: rp.consolefix.tone over a static library as a package's is, with an app, a
#                    consoles and a protocol half (ts/)
#   consolefix-cart  a TS-only pack that requires the "fixture" platform, which loads live after consolefix (cart/);
#                    it carries two generated ROMs (cart/tools/make-rom.mjs), staged into its roms/
retroplug_package_library(retroplug-consolefix-nodes ${CMAKE_CURRENT_SOURCE_DIR}/ConsoleFixture.cpp
                          ${CMAKE_CURRENT_SOURCE_DIR}/ConsoleFixtureDebug.cpp
                          ${CMAKE_CURRENT_SOURCE_DIR}/FixtureRing.cpp
                          ${CMAKE_CURRENT_SOURCE_DIR}/FixtureCart.cpp)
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

# The cart's ROMs, generated (no ROM is committed): two carts of the fixture format the cart's own rule matches
# (CARTFIX within bytes 8..16), the second with the battery flag, as a cart repo's CI builds its ROMs before the pack.
set(_cart_roms "${CMAKE_CURRENT_BINARY_DIR}/cart-roms")
set(_make_rom "${CMAKE_CURRENT_SOURCE_DIR}/cart/tools/make-rom.mjs")
add_custom_command(
    OUTPUT "${_cart_roms}/cartfix.rpfix" "${_cart_roms}/cartfix-battery.rpfix"
    COMMAND ${NODE_EXECUTABLE} "${_make_rom}" "${_cart_roms}/cartfix.rpfix" "CARTFIX "
    COMMAND ${NODE_EXECUTABLE} "${_make_rom}" "${_cart_roms}/cartfix-battery.rpfix" "CARTFIXB" --battery
    DEPENDS "${_make_rom}"
    COMMENT "Writing the console fixture cart's ROMs"
    VERBATIM)
add_custom_target(retroplug-consolefix-cart-rom-files
    DEPENDS "${_cart_roms}/cartfix.rpfix" "${_cart_roms}/cartfix-battery.rpfix")

# The cart: no native half and no library, its halves built alone (retroplug_pack_module NO_LIBRARY with TS_HALVES), the
# way retroplug_pack builds a package whose manifest names no native entry. A platform with no pack folder has no
# halves target, and so no pack target.
retroplug_pack_module(retroplug-consolefix-cart-pack
    MANIFEST  ${CMAKE_CURRENT_SOURCE_DIR}/cart/pack.json
    NO_LIBRARY
    TS_HALVES ${CMAKE_CURRENT_SOURCE_DIR}/cart
    ROMS      "${_cart_roms}/cartfix.rpfix" "${_cart_roms}/cartfix-battery.rpfix"
              "${CMAKE_CURRENT_SOURCE_DIR}/LICENSE")
if(TARGET retroplug-consolefix-cart-pack-roms)
    add_dependencies(retroplug-consolefix-cart-pack-roms retroplug-consolefix-cart-rom-files)
endif()
if(TARGET retroplug-consolefix-cart-pack-halves)
    add_custom_target(retroplug-consolefix-cart-pack)
    add_dependencies(retroplug-consolefix-cart-pack retroplug-consolefix-cart-pack-halves)
endif()

# trackfix, the fixture tracker cart (tracker/): a TS-only pack on the fixture console like the cart above, with two
# generated tracker ROMs (flags battery and tracker) and, unlike the cart, an archive built unconditionally: the CLI
# pack mode and PackInstall install build/packs/trackfix-1.0.0.rppack.
set(_tracker_roms "${CMAKE_CURRENT_BINARY_DIR}/tracker-roms")
add_custom_command(
    OUTPUT "${_tracker_roms}/trackfix.rpfix" "${_tracker_roms}/trackfix-2.rpfix"
    COMMAND ${NODE_EXECUTABLE} "${_make_rom}" "${_tracker_roms}/trackfix.rpfix" "TRAKFIX1" --battery --tracker
    COMMAND ${NODE_EXECUTABLE} "${_make_rom}" "${_tracker_roms}/trackfix-2.rpfix" "TRAKFIX2" --battery --tracker
    DEPENDS "${_make_rom}"
    COMMENT "Writing the fixture tracker cart's ROMs"
    VERBATIM)
add_custom_target(retroplug-trackfix-rom-files
    DEPENDS "${_tracker_roms}/trackfix.rpfix" "${_tracker_roms}/trackfix-2.rpfix")
retroplug_pack_module(retroplug-trackfix-pack
    MANIFEST  ${CMAKE_CURRENT_SOURCE_DIR}/tracker/pack.json
    NO_LIBRARY
    TS_HALVES ${CMAKE_CURRENT_SOURCE_DIR}/tracker
    ROMS      "${_tracker_roms}/trackfix.rpfix" "${_tracker_roms}/trackfix-2.rpfix"
              "${CMAKE_CURRENT_SOURCE_DIR}/LICENSE")
if(TARGET retroplug-trackfix-pack-roms)
    add_dependencies(retroplug-trackfix-pack-roms retroplug-trackfix-rom-files)
endif()
if(TARGET retroplug-trackfix-pack-halves)
    add_custom_target(retroplug-trackfix-pack)
    add_dependencies(retroplug-trackfix-pack retroplug-trackfix-pack-halves)
endif()
_retroplug_pack_archive(retroplug-trackfix-pack ${CMAKE_CURRENT_SOURCE_DIR}/tracker/pack.json)

# The core's own cases, built against the static twin.
retroplug_add_test_binary(
    NAME    retroplug-consolefix-test
    SOURCES test/ConsoleFixture.test.cpp
    LIBS    retroplug-consolefix-nodes
            retroplug-testing-allocator
            retroplug-testing-node-rig
    DEFS    RP_CONSOLEFIX_ROMS_DIR="${CMAKE_CURRENT_SOURCE_DIR}/roms")
