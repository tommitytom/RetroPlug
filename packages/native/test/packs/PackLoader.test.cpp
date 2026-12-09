// The native loader (docs/downloadable-packs-loading-design.md section 2): the fixture pack loads from its staged
// folder, packs load in dependency order, and each broken variant (test/packs/fixture/CMakeLists.txt) is refused with
// its own reason and registers nothing. Each case loads into a PackTable of its own, seeded as the process's is with
// this binary's built-in packages, so no load outlives its case.
//
// Run via `pnpm test:plugin packs-test` or `build/bin/retroplug-packs-test "[packs-loader]"`.

#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_string.hpp>

#include <filesystem>
#include <fstream>
#include <string>
#include <vector>

#if defined(__linux__)
#include <dlfcn.h>
#endif

#include "ElfSymbols.hpp"
#include "PackTestSupport.hpp"
#include "graph/Packages.hpp"
#include "graph/rp_pack.h"
#include "host/packs/FileLock.hpp"
#include "host/packs/NativeLibrary.hpp"
#include "host/packs/PackManifest.hpp"
#include "host/packs/PackTable.hpp"

// The fixture's types as this binary links them (retroplug-packfixture-nodes), beside the module's own copy.
extern "C" const rp_package* rp_packfixture_package(void);

using Catch::Matchers::ContainsSubstring;
using namespace rp::host::packs;
using rp::host::packs::test::fixture;
using rp::host::packs::test::TempDir;

namespace {

std::vector<std::string> typesOf(const LoadedPack& pack) {
    std::vector<std::string> ids;
    for (const rp_package* p : pack.packages)
        for (std::uint32_t k = 0; k < p->node_type_count; ++k) ids.emplace_back(p->node_types[k]->id);
    return ids;
}

// `id` refused with a reason holding `reason`, recorded, and nothing added to the table.
void checkRefused(PackTable& table, const std::string& id, const std::string& reason) {
    INFO("pack " << id);
    const std::size_t before = table.size();
    const PackLoad load = table.load(fixture(id));
    INFO(load.error);
    CHECK_FALSE(load);
    CHECK_THAT(load.error, ContainsSubstring(reason));
    CHECK(table.size() == before);
    CHECK(table.find(id) == nullptr);
    REQUIRE_FALSE(table.refusals().empty());
    CHECK(table.refusals().back().id == id);
    CHECK(table.refusals().back().reason == load.error);
}

// A pack folder holding nothing but a pack.json, for the cases that never reach a library.
std::filesystem::path writePack(const TempDir& tmp, const std::string& id, const std::string& body) {
    const auto dir = tmp.path() / id;
    std::filesystem::create_directories(dir);
    std::ofstream(dir / "pack.json") << body;
    return dir;
}

std::string manifestJson(const std::string& id, std::uint32_t level, const std::string& needs,
                         const std::string& halves) {
    return "{\"id\": \"" + id + "\", \"name\": \"n\", \"version\": \"1.0.0\", \"apiLevel\": " +
           std::to_string(level) + ", \"license\": \"MIT\", \"source\": \"s\", \"requires\": {\"packs\": " +
           needs + "}, \"provides\": {\"nodeTypes\": [\"rp." + id + ".t\"]}, \"halves\": {" + halves + "}}";
}

// A pack folder with an app half alone (a file the native table only finds; the TS loader reads it), requiring and
// providing the platforms given.
std::filesystem::path platformPack(const TempDir& tmp, const std::string& id, const std::string& needsPlatforms,
                                   const std::string& givesPlatforms) {
    const auto dir = writePack(
        tmp, id,
        "{\"id\": \"" + id + "\", \"name\": \"n\", \"version\": \"1.0.0\", \"apiLevel\": " +
            std::to_string(RP_API_LEVEL) + ", \"license\": \"MIT\", \"source\": \"s\", \"requires\": {\"packs\": [], "
            "\"platforms\": " + needsPlatforms + "}, \"provides\": {\"platforms\": " + givesPlatforms +
            ", \"nodeTypes\": [], \"roles\": []}, \"halves\": {\"app\": \"js/app.js\"}}");
    std::filesystem::create_directories(dir / "js");
    std::ofstream(dir / "js" / "app.js") << "export default {};\n";
    return dir;
}

#if defined(__linux__)
// Whether `file` is mapped in this process: RTLD_NOLOAD answers a handle only for a library already open.
bool libraryIsOpen(const std::filesystem::path& file) {
    void* handle = dlopen(file.c_str(), RTLD_NOW | RTLD_NOLOAD);
    if (handle != nullptr) dlclose(handle);
    return handle != nullptr;
}
#endif

}  // namespace

TEST_CASE("the table's revision moves on every load and every refusal, and not on a folder loaded already",
          "[packs-loader]") {
    PackTable table(rp::graph::productPackages());
    CHECK(table.revision() == 0);
    REQUIRE(table.load(fixture("packfixture")));
    CHECK(table.revision() == 1);
    REQUIRE(table.load(fixture("packfixture")));  // the same folder answers the same load and records nothing
    CHECK(table.revision() == 1);
    CHECK_FALSE(table.load(std::filesystem::path("/no/such/pack/1.0.0")));
    CHECK(table.revision() == 2);
    table.recordRefusal({"revfix", {}, "pack revfix is refused: a test"});
    CHECK(table.revision() == 3);
}

TEST_CASE("the fixture pack loads from its staged folder, once", "[packs-loader]") {
    PackTable table(rp::graph::productPackages());
    const PackLoad load = table.load(fixture("packfixture"));
    INFO(load.error);
    REQUIRE(load);
    CHECK(load.pack->manifest.id == "packfixture");
    CHECK(load.pack->origin == PackOrigin::Development);
    CHECK(load.pack->library != nullptr);
    CHECK(typesOf(*load.pack) == std::vector<std::string>{"rp.packfixture.tone", "rp.packfixture.gain"});
    CHECK(load.pack->packageIds == std::vector<std::string>{"rp.packfixture"});
    CHECK(table.size() == 1);
    CHECK(table.find("packfixture") == load.pack);

    // The same folder again is the same load; the library is opened once.
    const PackLoad again = table.load(fixture("packfixture"));
    CHECK(again.pack == load.pack);
    CHECK(table.size() == 1);

    // Its library exports the entry and nothing else: the package entry it links is its own, and hidden.
    CHECK(librarySymbol(load.pack->library, RP_PACK_ENTRY_SYMBOL) != nullptr);
    CHECK(librarySymbol(load.pack->library, "rp_packfixture_package") == nullptr);
    // And so its package is not this binary's static copy of the same source.
    CHECK(load.pack->packages[0] != rp_packfixture_package());
}

#if defined(__linux__)
TEST_CASE("a pack module exports its entry alone and imports nothing of RetroPlug's", "[packs-loader]") {
    // What the version script and --no-undefined promise (cmake/packs.cmake), read from the files themselves.
    const std::string so = "native/" + std::string(currentPlatform()) + "/";
    const auto good =
        rp::host::packs::test::readDynamicSymbols((fixture("packfixture") / so / "rp-packfixture.so").string());
    REQUIRE(good);
    CHECK(good->exported == std::vector<std::string>{"rp_pack_entry"});
    for (const auto& name : good->imported) {
        INFO(name);
        CHECK_FALSE(rp::host::packs::test::isRetroPlugSymbol(name));
    }
    const auto withheld = rp::host::packs::test::readDynamicSymbols(
        (fixture("packfixture-noentry") / so / "rp-packfixture-noentry.so").string());
    REQUIRE(withheld);
    CHECK(withheld->exported == std::vector<std::string>{"rp_pack_entry_withheld"});
}
#endif

TEST_CASE("packs load in dependency order, whatever order they are given in", "[packs-loader]") {
    PackTable table(rp::graph::productPackages());
    const auto loads = table.loadAll({{fixture("packfixture-dependent")}, {fixture("packfixture")}});
    REQUIRE(loads.loaded.size() == 2);
    CHECK(loads.refused.empty());
    CHECK(loads.loaded[0]->manifest.id == "packfixture");
    CHECK(loads.loaded[1]->manifest.id == "packfixture-dependent");
    const auto order = table.loadedFrom(0);
    REQUIRE(order.size() == 2);
    CHECK(order[0]->manifest.id == "packfixture");
    CHECK(table.loadedFrom(1).size() == 1);
}

TEST_CASE("a pack requiring a platform loads after the pack that provides it, whatever order they are given in",
          "[packs-loader]") {
    TempDir tmp;
    const auto user = platformPack(tmp, "plat-user", "[\"plat\"]", "[]");
    const auto other = platformPack(tmp, "plat-other", "[]", "[]");
    const auto provider = platformPack(tmp, "plat-provider", "[]", "[\"plat\"]");
    PackTable table(rp::graph::productPackages());
    const auto loads = table.loadAll({{user}, {other}, {provider}});
    std::string refusals;
    for (const auto& r : loads.refused) refusals += r.id + ": " + r.reason + "\n";
    INFO(refusals);
    REQUIRE(loads.loaded.size() == 3);
    CHECK(loads.loaded[0]->manifest.id == "plat-other");
    CHECK(loads.loaded[1]->manifest.id == "plat-provider");
    CHECK(loads.loaded[2]->manifest.id == "plat-user");

    // A platform no other pack given provides (the product's, or nobody's) holds nothing back: the TS loader judges it.
    TempDir alone;
    PackTable second(rp::graph::productPackages());
    const auto one = second.loadAll({{platformPack(alone, "plat-user", "[\"plat\"]", "[]")}});
    CHECK(one.loaded.size() == 1);
    CHECK(one.refused.empty());
}

TEST_CASE("a pack whose requirement is not loaded is refused, naming it", "[packs-loader]") {
    PackTable table(rp::graph::productPackages());
    checkRefused(table, "packfixture-dependent", "requires pack packfixture, which is not loaded");
    CHECK_FALSE(table.refusals().back().needsUpdate);
    // Through loadAll too: it waits for a pack that never comes, then is refused.
    const auto loads = table.loadAll({{fixture("packfixture-dependent")}});
    CHECK(loads.loaded.empty());
    REQUIRE(loads.refused.size() == 1);
    CHECK(loads.refused[0].id == "packfixture-dependent");
    CHECK(table.size() == 0);
}

TEST_CASE("a pack built for another API level is refused, saying which side is out of date", "[packs-loader]") {
    PackTable table(rp::graph::productPackages());
    checkRefused(table, "packfixture-api-newer",
                 "is built for API level " + std::to_string(RP_API_LEVEL + 1) + ", and this RetroPlug is level " +
                     std::to_string(RP_API_LEVEL) + ": update RetroPlug");
    CHECK(table.refusals().back().needsUpdate);
    checkRefused(table, "packfixture-api-older",
                 "is built for API level " + std::to_string(RP_API_LEVEL - 1) + ", and this RetroPlug is level " +
                     std::to_string(RP_API_LEVEL) + ": update the pack");
    CHECK(table.refusals().back().needsUpdate);
    // A manifest of another level is judged on its level alone: whatever else it changed (a half this host has no word
    // for, a member of another shape) must not hide the advice.
    {
        TempDir tmp;
        const auto dir = writePack(tmp, "levelpack",
                                   manifestJson("levelpack", RP_API_LEVEL + 1, "{}",
                                                "\"native\": \"rp-levelpack\", \"web\": \"js/w.js\""));
        const PackLoad load = table.load(dir);
        CHECK_FALSE(load);
        CHECK_THAT(load.error, ContainsSubstring("is built for API level " + std::to_string(RP_API_LEVEL + 1) +
                                                 ", and this RetroPlug is level " + std::to_string(RP_API_LEVEL) +
                                                 ": update RetroPlug"));
        // At this level the same manifest is refused for what it is.
        const auto same = writePack(tmp, "levelpack2",
                                    manifestJson("levelpack2", RP_API_LEVEL, "[]",
                                                 "\"native\": \"rp-levelpack2\", \"web\": \"js/w.js\""));
        CHECK_THAT(table.load(same).error, ContainsSubstring("halves.web is no half this RetroPlug loads"));
    }
    // A manifest that says this level over a library that reports another: the entry's answer is read first.
    checkRefused(table, "packfixture-api-mismatch",
                 "'s library reports API level " + std::to_string(RP_API_LEVEL + 1) + ", and this RetroPlug is level " +
                     std::to_string(RP_API_LEVEL) + ": update RetroPlug");
    CHECK(table.refusals().back().needsUpdate);
}

TEST_CASE("a pack whose library is missing or exports no entry is refused", "[packs-loader]") {
    PackTable table(rp::graph::productPackages());
    checkRefused(table, "packfixture-noplatform",
                 std::string("has no library for ") + std::string(currentPlatform()) + " (native/" +
                     std::string(currentPlatform()) + "/rp-packfixture-noplatform.");
    checkRefused(table, "packfixture-noentry", "'s library exports no rp_pack_entry");
    // An entry that throws is refused, the exception caught on this side of the C entry.
    checkRefused(table, "packfixture-throws", "'s rp_pack_entry threw");
    // A TS half loads now (docs/downloadable-packs-m2c-plan.md), but every file the manifest names must be there: the
    // variant names js/app.js and ships none.
    checkRefused(table, "packfixture-tshalf", "halves.app names js/app.js, which the pack does not have");
    // A protocol half needs its member (docs/downloadable-packs-m2e-plan.md), as a script half needs its own
    // (docs/downloadable-packs-m2d-plan.md).
    checkRefused(table, "packfixture-protocol", "halves.protocol needs the protocol member (its nodes and roles)");
    checkRefused(table, "packfixture-script", "halves.script needs the script member");
}

TEST_CASE("a pack that registers what it does not declare, or what is registered already, is refused",
          "[packs-loader]") {
    PackTable table(rp::graph::productPackages());
    checkRefused(table, "packfixture-undeclared",
                 "registers node type rp.packfixture-undeclared.extra, which its pack.json's provides.nodeTypes does "
                 "not declare");
    checkRefused(table, "packfixture-duplicate",
                 "registers node type rp.core.add, which package rp.core has registered already");
    // provides stays truthful the other way too: a declared type the library never registers.
    checkRefused(table, "packfixture-overdeclared",
                 "'s pack.json declares node type rp.packfixture-overdeclared.missing, which its library does not "
                 "register");
}

TEST_CASE("a pack whose type a built-in package holds is refused", "[packs-loader]") {
    // Two packs cannot clash (a pack's types carry its id), so the clash is staged against a built-in: this binary
    // links the good pack's source statically, and a table given that copy as a built-in package holds its types.
    std::vector<const rp_package*> builtIns(rp::graph::productPackages().begin(), rp::graph::productPackages().end());
    builtIns.push_back(rp_packfixture_package());
    PackTable table(builtIns);
    checkRefused(table, "packfixture",
                 "registers node type rp.packfixture.tone, which package rp.packfixture has registered already");
    CHECK(table.size() == 0);
}

TEST_CASE("an installed pack holds its version folder while it is loaded", "[packs-loader]") {
    TempDir tmp;
    const auto dir = rp::host::packs::test::install(tmp.roots().data, "packfixture");
    {
        PackTable table(rp::graph::productPackages());
        const PackLoad load = table.load(PackCandidate{dir, PackOrigin::Installed, false, nullptr});
        INFO(load.error);
        REQUIRE(load);
        CHECK(load.pack->lock != nullptr);
        CHECK(versionInUse(dir));
    }
    CHECK_FALSE(versionInUse(dir));

    // A refused installed pack holds its folder too: its library may be open, and a pack's library is never closed.
    const auto refusedDir = rp::host::packs::test::install(tmp.roots().data, "packfixture-noentry");
    {
        PackTable table(rp::graph::productPackages());
        CHECK_FALSE(table.load(PackCandidate{refusedDir, PackOrigin::Installed, false, nullptr}));
        CHECK(versionInUse(refusedDir));
        // Retried, it is refused again and its folder still held (one hold per folder, kept by the table).
        CHECK_FALSE(table.load(PackCandidate{refusedDir, PackOrigin::Installed, false, nullptr}));
        CHECK(versionInUse(refusedDir));
    }
    CHECK_FALSE(versionInUse(refusedDir));
    // One refused before its library opens keeps no hold: nothing of its folder is mapped.
    const auto levelDir = rp::host::packs::test::install(tmp.roots().data, "packfixture-api-newer");
    {
        PackTable table(rp::graph::productPackages());
        CHECK_FALSE(table.load(PackCandidate{levelDir, PackOrigin::Installed, false, nullptr}));
        CHECK_FALSE(versionInUse(levelDir));
#if defined(__linux__)
        CHECK_FALSE(libraryIsOpen(levelDir / "native" / std::string(currentPlatform()) /
                                  "rp-packfixture-api-newer.so"));
#endif
    }

    // An installed pack must sit in packs/<id>/<version>/: anywhere else, state.json does not describe it.
    const auto stray = rp::host::packs::test::install(tmp.roots().data, "packfixture", "9.9.9");
    PackTable table(rp::graph::productPackages());
    const PackLoad load = table.load(PackCandidate{stray, PackOrigin::Installed, false, nullptr});
    CHECK_FALSE(load);
    CHECK_THAT(load.error, ContainsSubstring("which is not packs/packfixture/1.0.0"));
}

TEST_CASE("a library of two packages loads both", "[packs-loader]") {
    PackTable table(rp::graph::productPackages());
    const PackLoad pair = table.load(fixture("packfixture-pair"));
    INFO(pair.error);
    REQUIRE(pair);
    CHECK(pair.pack->packageIds == std::vector<std::string>{"rp.packfixture-pair", "rp.packfixture-pair-second"});
    CHECK(typesOf(*pair.pack) ==
          std::vector<std::string>{"rp.packfixture-pair.tone", "rp.packfixture-pair.gain",
                                   "rp.packfixture-pair.second.tone", "rp.packfixture-pair.second.gain"});
}

TEST_CASE("a second folder of a loaded pack's id is refused until the next launch", "[packs-loader]") {
    TempDir tmp;
    const auto copy = rp::host::packs::test::install(tmp.path(), "packfixture");
    PackTable table(rp::graph::productPackages());
    REQUIRE(table.load(fixture("packfixture")));
    const PackLoad second = table.load(copy);
    CHECK_FALSE(second);
    CHECK_THAT(second.error, ContainsSubstring("is loaded already from"));
    CHECK(table.size() == 1);
}

TEST_CASE("an installed folder named with a trailing separator or a dot loads as the folder it is", "[packs-loader]") {
    TempDir tmp;
    const auto dir = rp::host::packs::test::install(tmp.roots().data, "packfixture");
    PackTable table(rp::graph::productPackages());
    const PackLoad load = table.load(PackCandidate{std::filesystem::path(dir.string() + "/"), PackOrigin::Installed,
                                                   false, nullptr});
    INFO(load.error);
    REQUIRE(load);
    CHECK(load.pack->dir == dir);
    // The same folder spelled another way is the same load.
    CHECK(table.load(PackCandidate{dir / ".", PackOrigin::Installed, false, nullptr}).pack == load.pack);
    CHECK(table.size() == 1);
}

TEST_CASE("an installed folder first loaded as a development one is still held", "[packs-loader]") {
    TempDir tmp;
    const auto dir = rp::host::packs::test::install(tmp.roots().data, "packfixture");
    {
        PackTable table(rp::graph::productPackages());
        const PackLoad dev = table.load(PackCandidate{dir, PackOrigin::Development, false, nullptr});
        REQUIRE(dev);
        CHECK_FALSE(versionInUse(dir));
        // Its installed load answers the same pack, and the hold it took stays with the table.
        const PackLoad installed = table.load(PackCandidate{dir, PackOrigin::Installed, false, nullptr});
        CHECK(installed.pack == dev.pack);
        CHECK(versionInUse(dir));
    }
    CHECK_FALSE(versionInUse(dir));
}

TEST_CASE("a pack refused after its library opened keeps its id: no second library of it opens", "[packs-loader]") {
    TempDir tmp;
    const auto first = rp::host::packs::test::install(tmp.roots().data, "packfixture-noentry");
    PackTable table(rp::graph::productPackages());
    CHECK_FALSE(table.load(PackCandidate{first, PackOrigin::Installed, false, nullptr}));
    const PackLoad second = table.load(fixture("packfixture-noentry"));
    CHECK_FALSE(second);
    CHECK_THAT(second.error, ContainsSubstring("'s library was opened already from"));
#if defined(__linux__)
    // The refused copy's library is open, and the refusal says so (the staged copy is opened by other cases of this
    // binary, so its not being open is not something a case here can show).
    CHECK(libraryIsOpen(first / "native" / std::string(currentPlatform()) / "rp-packfixture-noentry.so"));
#endif
}

TEST_CASE("packs that require each other are refused as a cycle, one waiting on them as waiting",
          "[packs-loader]") {
    TempDir tmp;
    const auto a = writePack(tmp, "cyc-a",
                              manifestJson("cyc-a", RP_API_LEVEL, "[\"cyc-b\"]", "\"native\": \"rp-cyc-a\""));
    const auto b = writePack(tmp, "cyc-b",
                              manifestJson("cyc-b", RP_API_LEVEL, "[\"cyc-a\"]", "\"native\": \"rp-cyc-b\""));
    const auto c = writePack(tmp, "cyc-c",
                              manifestJson("cyc-c", RP_API_LEVEL, "[\"cyc-a\"]", "\"native\": \"rp-cyc-c\""));
    PackTable table(rp::graph::productPackages());
    const auto loads = table.loadAll({{a}, {b}, {c}});
    REQUIRE(loads.refused.size() == 3);
    CHECK_THAT(loads.refused[0].reason, ContainsSubstring("requires cycle"));
    CHECK_THAT(loads.refused[1].reason, ContainsSubstring("requires cycle"));
    CHECK_THAT(loads.refused[2].reason, ContainsSubstring("requires pack cyc-a, which is not loaded"));
    CHECK(table.size() == 0);
}

TEST_CASE("the table answers whether a library of an id was opened, loaded or refused", "[packs-loader]") {
    PackTable table(rp::graph::productPackages());
    CHECK_FALSE(table.libraryOpened("packfixture-undeclared"));
    // Refused after its library opened: a second library of the id cannot open in this process.
    CHECK_FALSE(table.load(fixture("packfixture-undeclared")));
    CHECK(table.libraryOpened("packfixture-undeclared"));
    CHECK(table.find("packfixture-undeclared") == nullptr);
    REQUIRE(table.load(fixture("packfixture")));
    CHECK(table.libraryOpened("packfixture"));
    // Refused before any library opened (the manifest's level): nothing was opened.
    CHECK_FALSE(table.load(fixture("packfixture-api-newer")));
    CHECK_FALSE(table.libraryOpened("packfixture-api-newer"));
}

TEST_CASE("the API-level refusal names both levels and which side to update", "[packs-loader]") {
    CHECK(apiLevelRefusal("x", 9, 3) ==
          "pack x is built for API level 9, and this RetroPlug is level 3: update RetroPlug");
    CHECK(apiLevelRefusal("x", 2, 3) ==
          "pack x is built for API level 2, and this RetroPlug is level 3: update the pack");
}

TEST_CASE("a pack's insert names a node its native half registers, and its descriptor is kept", "[packs-loader]") {
    // The fixture's folder copied and its manifest rewritten with the roles and inserts given.
    const auto load = [](PackTable& table, const TempDir& tmp, const std::string& types, const std::string& inserts) {
        const auto dir = rp::host::packs::test::install(tmp.path(), "packfixture");
        std::ofstream(dir / "pack.json")
            << "{\"id\": \"packfixture\", \"name\": \"n\", \"version\": \"1.0.0\", \"apiLevel\": " +
                   std::to_string(RP_API_LEVEL) + ", \"license\": \"MIT\", \"source\": \"s\", \"requires\": "
                   "{\"packs\": [], \"platforms\": []}, \"provides\": {\"platforms\": [], \"nodeTypes\": [" + types +
                   "], \"roles\": [\"fx\"]}, \"halves\": {\"native\": \"rp-packfixture\"}, \"inserts\": " + inserts + "}";
        return table.load(dir);
    };
    const std::string types = "\"rp.packfixture.tone\", \"rp.packfixture.gain\"";
    {
        PackTable table(rp::graph::productPackages());
        TempDir   tmp;
        const PackLoad ok = load(table, tmp, types,
                                 R"({"fx": {"node": "rp.packfixture.gain", "input": "in", "output": "out"}})");
        INFO(ok.error);
        REQUIRE(ok);
        CHECK(ok.pack->manifest.inserts.at("fx").node == "rp.packfixture.gain");
        REQUIRE(ok.pack->insertDescriptors.count("fx") == 1);
        CHECK_THAT(ok.pack->insertDescriptors.at("fx"), ContainsSubstring("rp.packfixture.gain"));
    }
    {
        // Declared in provides.nodeTypes, so the manifest holds, but the library never registers it.
        PackTable table(rp::graph::productPackages());
        TempDir   tmp;
        const PackLoad bad = load(table, tmp, types + ", \"rp.packfixture.ghost\"",
                                  R"({"fx": {"node": "rp.packfixture.ghost", "input": "in", "output": "out"}})");
        CHECK_FALSE(bad);
        CHECK_THAT(bad.error, ContainsSubstring("inserts.fx names node rp.packfixture.ghost, which its native half "
                                                "does not register"));
        CHECK(table.size() == 0);
    }
}
