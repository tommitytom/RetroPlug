// The Mesen pack's licence: the pack built from the Mesen package (retroplug_pack(mesen)) stages its LICENSE beside
// its manifest. The pack loader's own cases (the halves, the descriptors, the PCM held to the static build's) run on
// the fixture console in ConsoleFixturePack.test.cpp.
//
// Run via `pnpm test:plugin packs-test` or `build/bin/retroplug-packs-test "[packs-mesen]"`.

#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_string.hpp>

#include <filesystem>
#include <fstream>
#include <string>

TEST_CASE("the Mesen pack carries its licence", "[packs-mesen]") {
    std::ifstream in(std::filesystem::path(RP_PACKS_BUILD_DIR) / "mesen" / "0.1.0" / "LICENSE");
    REQUIRE(in.good());
    std::string first;
    std::getline(in, first);
    CHECK_THAT(first, Catch::Matchers::ContainsSubstring("GNU GENERAL PUBLIC LICENSE"));
}
