// A .rppack read whole and held to every rule before anything is written (docs/downloadable-packs-m4a-design.md section
// 2): a good archive opens with its manifest and entries, and each hostile or broken one is refused with its reason.
//
// Run via `build/bin/retroplug-packs-test "[packs-install]"`.

#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_string.hpp>

#include <filesystem>
#include <fstream>
#include <iterator>
#include <string>
#include <vector>

#include "PackArchives.hpp"
#include "PackTestSupport.hpp"
#include "graph/rp_pack.h"
#include "host/packs/PackArchive.hpp"
#include "host/packs/PackDirs.hpp"

namespace fs = std::filesystem;
using Catch::Matchers::ContainsSubstring;
using namespace rp::host::packs;
using namespace rp::host::packs::test;

namespace {

// Why `bytes` is refused, or "<opened>".
std::string refusalOf(const std::vector<std::uint8_t>& bytes, const InstallLimits& limits = {}) {
    TempDir tmp;
    std::string why;
    const auto pack = PackArchive::open(writeArchive(tmp.path() / "x.rppack", bytes), limits, &why);
    return pack ? std::string("<opened>") : why;
}

}  // namespace

TEST_CASE("a well-formed archive opens with its manifest and its entries", "[packs-install]") {
    TempDir tmp;
    std::string why;
    const auto pack =
        PackArchive::open(writeArchive(tmp.path() / "a.rppack", zipOf(packEntries("instfix", "1.0.0"))), {}, &why);
    INFO(why);
    REQUIRE(pack);
    CHECK(pack->manifest().id == "instfix");
    CHECK(pack->manifest().version == "1.0.0");
    REQUIRE(pack->entries().size() == 3);
    CHECK(pack->entries()[1].path == "js");
    CHECK(pack->entries()[1].directory);
    CHECK(pack->entries()[2].path == "js/app.js");

    // Unpacked, its files are the archive's bytes.
    const fs::path to = tmp.path() / "out";
    REQUIRE(pack->unpackTo(to, &why));
    CHECK(fs::is_directory(to / "js"));
    std::ifstream app(to / "js" / "app.js", std::ios::binary);
    CHECK(std::string(std::istreambuf_iterator<char>(app), {}) == "export default {};\n");
}

TEST_CASE("an archive with a name that leaves its folder or aliases another is refused", "[packs-install]") {
    // Written under a name MinizWriter accepts, then renamed in the central directory to the hostile one.
    struct Case {
        std::string written;
        std::string hostile;
        const char* reason;
    };
    const std::vector<Case> cases = {
        {"Xabs.txt", "/abs.txt", "is an absolute path"},
        {"js/aa/x.js", "js/../x.js", "climbs out of its folder"},
        {"Q/x.txt", "./x.txt", "has a '.' component"},
        {"C_x.txt", "C:x.txt", "names a drive or a stream"},
        {"js_x.js", "js\\x.js", "uses a backslash"},
        {"jsXa.js", std::string("js\0a.js", 7), "holds a NUL"},
        {"js//a.js", "js//a.js", "has an empty component"},
        {"nul.txt", "nul.txt", "is a name Windows reserves"},
        {"js/a.js.", "js/a.js.", "is a name Windows reserves"},
    };
    for (const Case& c : cases) {
        INFO(c.hostile.c_str());
        auto entries = packEntries("instfix", "1.0.0");
        entries.push_back({c.written, "x"});
        auto zip = zipOf(entries);
        if (c.hostile != c.written) renameEntry(zip, c.written, c.hostile);
        CHECK_THAT(refusalOf(zip), ContainsSubstring(c.reason));
    }
}

TEST_CASE("two entries a case-blind disk would merge, or a file and a folder of one path, are refused",
          "[packs-install]") {
    auto upper = packEntries("instfix", "1.0.0");
    upper.push_back({"JS/app.js", "y"});
    CHECK_THAT(refusalOf(zipOf(upper)), ContainsSubstring("are one path on a disk that ignores case"));

    auto clash = packEntries("instfix", "1.0.0");
    clash.push_back({"js/app.js/inner.js", "z"});
    CHECK_THAT(refusalOf(zipOf(clash)), ContainsSubstring("is a file and a folder"));
}

TEST_CASE("a symlink entry is refused", "[packs-install]") {
    auto entries = packEntries("instfix", "1.0.0");
    entries.push_back({"js/link.js", "/etc/passwd"});
    auto zip = zipOf(entries);
    markSymlink(zip, "js/link.js");
    CHECK_THAT(refusalOf(zip), ContainsSubstring("js/link.js is a symlink"));
}

TEST_CASE("a zip bomb is refused by its directory, and an entry that inflates past its stated size by its inflate",
          "[packs-install]") {
    auto entries = packEntries("instfix", "1.0.0");
    entries.push_back({"big.bin", std::string(4096, '\0')});

    auto stated = zipOf(entries);
    stateSize(stated, "big.bin", 0xFFFFFFF0u);
    CHECK_THAT(refusalOf(stated), ContainsSubstring("over the limit of"));

    auto lying = zipOf(entries);
    stateSize(lying, "big.bin", 16);
    CHECK_THAT(refusalOf(lying), ContainsSubstring("big.bin does not inflate to the size its directory states"));
}

TEST_CASE("the limits: the archive's size, its entries' count and their total", "[packs-install]") {
    const auto zip = zipOf(packEntries("instfix", "1.0.0"));
    InstallLimits small;
    small.archiveBytes = 64;
    CHECK_THAT(refusalOf(zip, small), ContainsSubstring("bytes, over the limit of 64"));
    InstallLimits few;
    few.entries = 2;
    CHECK_THAT(refusalOf(zip, few), ContainsSubstring("holds 3 entries, over the limit of 2"));
    InstallLimits tight;
    tight.unpackedBytes = 10;
    CHECK_THAT(refusalOf(zip, tight), ContainsSubstring("unpacks to"));
}

TEST_CASE("an archive whose pack.json is missing, nested, malformed or of another API level is refused",
          "[packs-install]") {
    CHECK_THAT(refusalOf(zipOf({{"js/app.js", "x"}})), ContainsSubstring("has no pack.json at its root"));
    CHECK_THAT(refusalOf(zipOf({{"instfix/pack.json", manifestJson("instfix", "1.0.0")}})),
               ContainsSubstring("pack.json is not at its root (instfix/pack.json)"));
    CHECK_THAT(refusalOf(zipOf({{"pack.json", "{"}})), ContainsSubstring("pack.json: "));
    auto newer = packEntries("instfix", "1.0.0");
    newer[0].data = manifestJson("instfix", "1.0.0", RP_API_LEVEL + 1);
    CHECK_THAT(refusalOf(zipOf(newer)), ContainsSubstring("update RetroPlug"));
    auto older = packEntries("instfix", "1.0.0");
    older[0].data = manifestJson("instfix", "1.0.0", RP_API_LEVEL - 1);
    CHECK_THAT(refusalOf(zipOf(older)), ContainsSubstring("update the pack"));
}

TEST_CASE("an archive missing a half's file or its platform's library is refused", "[packs-install]") {
    CHECK_THAT(refusalOf(zipOf({{"pack.json", manifestJson("instfix", "1.0.0")}})),
               ContainsSubstring("names js/app.js for its app half, which the archive does not hold"));
    auto native = packEntries("instfix", "1.0.0");
    native[0].data = manifestJson("instfix", "1.0.0", RP_API_LEVEL, R"({"app":"js/app.js","native":"rp-instfix"})");
    // A native half registers node types, so the manifest provides one.
    const std::string none = R"("nodeTypes":[])";
    native[0].data.replace(native[0].data.find(none), none.size(), R"("nodeTypes":["rp.demo.tone"])");
    const char* want = currentPlatform().empty() ? "this platform has none" : "has no library for";
    CHECK_THAT(refusalOf(zipOf(native)), ContainsSubstring(want));
}

TEST_CASE("a file that is not a zip, or is not there, is refused", "[packs-install]") {
    const std::string text = "not a zip";
    CHECK_THAT(refusalOf(std::vector<std::uint8_t>(text.begin(), text.end())),
               ContainsSubstring("is not a zip archive"));
    std::string why;
    CHECK_FALSE(PackArchive::open("/no/such/file.rppack", {}, &why));
    CHECK_THAT(why, ContainsSubstring("cannot read"));
}
