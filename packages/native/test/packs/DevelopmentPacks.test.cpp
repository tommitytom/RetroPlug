// Settings > Packs' saved Development packs (docs/downloadable-packs-m4b-design.md section 1): config.json's
// packs.development, read by an app host's launch. Native reads that one field, whatever the file's schemaVersion, and
// anything it cannot use reads as no folders or is skipped with a reason.
//
// Run via `build/bin/retroplug-packs-test "[packs-devlist]"`.

#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_string.hpp>

#include <filesystem>
#include <fstream>
#include <string>
#include <vector>

#include "PackTestSupport.hpp"
#include "host/packs/DevelopmentPacks.hpp"
#include "host/packs/ProcessPacks.hpp"

namespace fs = std::filesystem;
using Catch::Matchers::ContainsSubstring;
using namespace rp::host::packs;
using namespace rp::host::packs::test;

namespace {

// An absolute folder spelled with '/', so the JSON needs no escaping on Windows either.
std::string folder(const TempDir& tmp, const std::string& name) { return (tmp.path() / name).generic_string(); }

std::string config(const std::string& development) {
    return R"({"schemaVersion":3,"defaultZoom":3,"packs":{"development":)" + development + "}}";
}

}  // namespace

TEST_CASE("config.json's development folders are read in order", "[packs-devlist]") {
    TempDir tmp;
    const std::string a = folder(tmp, "a"), b = folder(tmp, "b");
    std::vector<std::string> skipped;
    const auto dirs = developmentPacksFrom(config("[\"" + a + "\",\"" + b + "\"]"), &skipped);
    REQUIRE(dirs.size() == 2);
    CHECK(dirs[0].generic_string() == a);
    CHECK(dirs[1].generic_string() == b);
    CHECK(skipped.empty());
}

TEST_CASE("a config.json with no usable list reads as no folders", "[packs-devlist]") {
    std::vector<std::string> skipped;
    CHECK(developmentPacksFrom("", &skipped).empty());
    CHECK(developmentPacksFrom("not json", &skipped).empty());
    CHECK(developmentPacksFrom("[1,2]", &skipped).empty());
    CHECK(developmentPacksFrom(R"({"schemaVersion":3})", &skipped).empty());
    CHECK(developmentPacksFrom(R"({"packs":[]})", &skipped).empty());
    CHECK(developmentPacksFrom(R"({"packs":{"development":"/one/folder"}})", &skipped).empty());
    CHECK(skipped.empty());
}

TEST_CASE("an entry that is not a string or not absolute is skipped with its reason", "[packs-devlist]") {
    TempDir tmp;
    const std::string a = folder(tmp, "a"), b = folder(tmp, "b");
    std::vector<std::string> skipped;
    const auto dirs = developmentPacksFrom(config("[\"" + a + "\",3,\"relative/dir\",\"" + b + "\"]"), &skipped);
    REQUIRE(dirs.size() == 2);
    CHECK(dirs[1].generic_string() == b);
    REQUIRE(skipped.size() == 2);
    CHECK(skipped[0] == "packs.development[1] is not a string");
    CHECK(skipped[1] == "packs.development[2] (relative/dir) is not an absolute folder");
}

TEST_CASE("a newer RetroPlug's config.json is read for the field all the same", "[packs-devlist]") {
    TempDir tmp;
    const std::string a = folder(tmp, "a");
    const auto dirs = developmentPacksFrom(R"({"schemaVersion":99,"packs":{"development":[")" + a + R"("]}})",
                                           nullptr);
    REQUIRE(dirs.size() == 1);
    CHECK(dirs[0].generic_string() == a);
}

TEST_CASE("the saved list is read from the user's config folder", "[packs-devlist]") {
    TempDir tmp;
    ScopedEnv cfg("RETROPLUG_USER_CONFIG_DIR", tmp.path().string());
    CHECK(settingsDevelopmentPacks().empty());  // no config.json
    const std::string a = folder(tmp, "a");
    std::ofstream(tmp.path() / "config.json", std::ios::binary) << config("[\"" + a + "\"]");
    const auto dirs = settingsDevelopmentPacks();
    REQUIRE(dirs.size() == 1);
    CHECK(dirs[0].generic_string() == a);
}
