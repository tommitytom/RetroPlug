// The pinned C++ boundary, tried on a real console pack (docs/downloadable-packs-loading-design.md section 2):
// the fixture console's native target built as a pack (retroplug_pack_module in console-fixture/CMakeLists.txt),
// carrying its own static copies of retroplug-system and the fixture's core, loaded into an Engine whose product
// (packs-host) lists no consolefix, beside an Engine given this binary's static build of the same package.
//
// What it proves, and no more: the module exports its entry alone and imports nothing of RetroPlug's; its node types
// describe themselves as the static build's do; and a fixture console built through the pack's build function, driven
// by host MIDI through rp.host.midi-in, renders the static build's PCM byte for byte, block for block, the two run
// interleaved, silent until the first note and sounding after it, and publishes the same work RAM through SystemBase's
// snapshot virtuals. That exercises the engine calling a pack's SystemBase through its vtable (the block, the snapshot
// publish, the deleting destructor in Engine::destroySystem) and a build request's views read by the pack's build
// function. The pack carries its licence beside its manifest.
//
// What it does not: no heap ownership crosses the boundary (docs/downloadable-packs-m5a-plan.md), so the static CRT's
// heap per module is sound on Windows too, which retroplug-packs-heap-test proves. Nor does it cover retroplug-sdl,
// which links -static-libstdc++, so a pack there carries a second C++ runtime: with no ownership crossing that is sound
// by the heap test's argument, provided the two libstdc++ layouts match (docs/downloadable-packs-m5a-plan.md, design
// question 4).
//
// Run via `pnpm test:plugin packs-test` or `build/bin/retroplug-packs-test "[packs-consolefix]"`.

#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_string.hpp>

#if defined(_WIN32)
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#else
#include <dlfcn.h>
#endif

#include <algorithm>
#include <cstring>
#include <fstream>
#include <sstream>
#include <filesystem>
#include <string>
#include <vector>

#include "ElfSymbols.hpp"
#include "GraphDocs.hpp"
#include "graph/Descriptor.hpp"
#include "graph/Packages.hpp"
#include "host/engine/Engine.hpp"
#include "host/packs/NativeLibrary.hpp"
#include "host/packs/PackDirs.hpp"
#include "host/packs/PackTable.hpp"
#include "host/packs/ProtocolTrial.hpp"

using rp::host::packs::PackTable;
using rp::host::test::DocExtras;
using rp::host::test::DocSystem;
using rp::host::test::docNode;
using rp::host::test::docWire;

namespace {

constexpr double        kRate = 48000.0;
constexpr std::uint32_t kFrames = 1024;

// The pack has a protocol half, which a table loads only once it has the trial that checks one (as the host's own
// launch gives it).
void withTrial(PackTable& table) { table.setProtocolTrial(rp::host::packs::protocolTrial()); }

std::filesystem::path consolefixPack() { return std::filesystem::path(RP_PACKS_BUILD_DIR) / "consolefix" / "1.0.0"; }

// A lone fixture console through rp.host.midi-in, on the host's stereo pair, its ROM put in `e`.
Engine::GraphRequest fixtureDocument(Engine& e) {
    rp::host::test::Roms   roms;
    std::vector<DocSystem> systems{{1, rp::host::test::kFixtureType}};
    rp::host::test::withRoms(e, systems, roms);
    const DocExtras extras{{docNode("midi-in", "rp.host.midi-in")}, {docWire("midi-in.midi", "sys-1.midi")}};
    return rp::host::test::graphRequest(rp::host::test::stereoDocument(systems, extras), {1});
}

// One block, interleaved, with the notes due in it staged first: a note at 0.1 s, a change at 0.2 s and its release at
// 0.3 s. The fixture sounds any note-on at once, so unlike a real console it needs no boot time.
std::vector<float> block(Engine& e, std::uint64_t at) {
    const auto due = [at](double seconds) {
        const auto from = static_cast<std::uint64_t>(seconds * kRate);
        return at <= from && from < at + kFrames ? static_cast<std::uint32_t>(from - at) : UINT32_MAX;
    };
    if (const auto f = due(0.1); f != UINT32_MAX) e.stageMidi(f, std::vector<std::uint8_t>{0x90, 60, 100});
    if (const auto f = due(0.2); f != UINT32_MAX) e.stageMidi(f, std::vector<std::uint8_t>{0x90, 67, 100});
    if (const auto f = due(0.3); f != UINT32_MAX) e.stageMidi(f, std::vector<std::uint8_t>{0x80, 67, 0});
    std::vector<float> l(kFrames), r(kFrames), out;
    float*             outs[2] = {l.data(), r.data()};
    e.processBlock(kFrames, outs, 2);
    for (std::uint32_t i = 0; i < kFrames; ++i) {
        out.push_back(l[i]);
        out.push_back(r[i]);
    }
    return out;
}

// The file the code behind a system's vtable was loaded from: a core built by the pack's own copy of the package has
// its vtable in the module, one built by the static build has it in this binary.
std::string vtableFile(SystemBase* core) {
    if (!core) return {};
    const void* vtable = *reinterpret_cast<void* const*>(core);
#if defined(_WIN32)
    HMODULE module = nullptr;
    if (!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                            static_cast<LPCWSTR>(vtable), &module))
        return {};
    wchar_t     path[MAX_PATH];
    const DWORD n = GetModuleFileNameW(module, path, MAX_PATH);
    return n == 0 ? std::string() : std::filesystem::path(std::wstring(path, n)).string();
#else
    Dl_info info{};
    if (dladdr(vtable, &info) == 0 || !info.dli_fname) return {};
    return info.dli_fname;
#endif
}

}  // namespace

TEST_CASE("the pack's folder names its native and TS halves, each present, and loads", "[packs-consolefix]") {
    std::ifstream in(consolefixPack() / "pack.json");
    REQUIRE(in);
    std::ostringstream text;
    text << in.rdbuf();
    const std::string json = text.str();
    const auto        halves = json.find("\"halves\"");
    REQUIRE(halves != std::string::npos);
    const auto end = json.find('}', halves);
    REQUIRE(end != std::string::npos);
    // The halves member is a flat object, so its text is exactly the five members the pack carries (its ui half the
    // System submenu's SD Card rows).
    const std::string member = json.substr(halves, end - halves);
    for (const char* entry : {"\"native\": \"rp-consolefix\"", "\"app\": \"js/app.js\"",
                              "\"consoles\": \"js/consoles.js\"", "\"protocol\": \"js/protocol.js\"",
                              "\"ui\": \"js/ui.js\""}) {
        INFO(entry);
        CHECK(member.find(entry) != std::string::npos);
    }
    CHECK(std::count(member.begin(), member.end(), ':') == 6);  // "halves": and the five members
    for (const char* js : {"js/app.js", "js/consoles.js", "js/protocol.js", "js/ui.js"}) {
        INFO(js);
        CHECK(std::filesystem::exists(consolefixPack() / js));
    }
    PackTable  table(rp::graph::productPackages());
    withTrial(table);
    const auto load = table.load(consolefixPack());
    INFO(load.error);
    CHECK(load);
}

TEST_CASE("the package loads as a pack, described as its static build describes it; one export, no RetroPlug import",
          "[packs-consolefix]") {
    PackTable  table(rp::graph::productPackages());
    withTrial(table);
    const auto load = table.load(consolefixPack());
    INFO(load.error);
    REQUIRE(load);
    REQUIRE(load.pack->packages.size() == 1);
    const rp_package* pack = load.pack->packages[0];
    const rp_package* builtIn = rp::host::test::rp_consolefix_package();
    CHECK(pack != builtIn);  // the module's own copy, not this binary's
    REQUIRE(pack->node_type_count == builtIn->node_type_count);
    CHECK(pack->node_type_count > 0);
    for (std::uint32_t k = 0; k < pack->node_type_count; ++k) {
        INFO(builtIn->node_types[k]->id);
        CHECK(std::string(pack->node_types[k]->id) == builtIn->node_types[k]->id);
        CHECK(std::string(pack->node_types[k]->descriptor(pack->node_types[k])) ==
              builtIn->node_types[k]->descriptor(builtIn->node_types[k]));
    }
    // Everything the module links stays its own: the static build's entry is not among its exports.
    CHECK(rp::host::packs::librarySymbol(load.pack->library, "rp_consolefix_package") == nullptr);
#if defined(__linux__)
    // And the file says so: one export, and no import of RetroPlug's (cmake/packs.cmake's --no-undefined made every
    // import one of the system libraries').
    const auto symbols = rp::host::packs::test::readDynamicSymbols(
        (consolefixPack() / "native" / std::string(rp::host::packs::currentPlatform()) / "rp-consolefix.so").string());
    REQUIRE(symbols);
    CHECK(symbols->exported == std::vector<std::string>{"rp_pack_entry"});
    for (const auto& name : symbols->imported) {
        INFO(name);
        CHECK_FALSE(rp::host::packs::test::isRetroPlugSymbol(name));
    }
#endif
}

TEST_CASE("a console booted through the pack renders the static build's PCM and work RAM bit for bit",
          "[packs-consolefix]") {
    PackTable none(rp::graph::productPackages());
    Engine    builtIn(kRate, none);
    REQUIRE(builtIn.addNodePackage(rp::host::test::rp_consolefix_package()));
    PackTable table(rp::graph::productPackages());
    withTrial(table);
    REQUIRE(table.load(consolefixPack()));
    Engine fromPack(kRate, table);
    REQUIRE(fromPack.packsRegistered() == 1);

    const auto placedBuiltIn = builtIn.setGraph(fixtureDocument(builtIn));
    const auto placedPack = fromPack.setGraph(fixtureDocument(fromPack));
    REQUIRE(placedBuiltIn.ok);
    REQUIRE(placedPack.ok);
    REQUIRE(fromPack.findSystem(1) != nullptr);
    REQUIRE(builtIn.findSystem(1) != nullptr);
    // The pack engine's core really comes from the module, and the static build's from this binary: without this a
    // pack that registered nothing and fell back on the static types could still agree with itself.
    CHECK(vtableFile(fromPack.findSystem(1)).find("rp-consolefix") != std::string::npos);
    CHECK(vtableFile(builtIn.findSystem(1)).find("rp-consolefix") == std::string::npos);

    // Interleaved, block by block: each block of the pack's core against the same block of the static build's. The
    // console is exactly silent until the first note (at 0.1 s) and sounds in every block from the one that carries
    // it up to the one that carries the release, so what agrees is the notes the MIDI drove, not two idle cores.
    const auto firstNote = static_cast<std::uint64_t>(0.1 * kRate);
    const auto release = static_cast<std::uint64_t>(0.3 * kRate);
    std::size_t firstDiff = SIZE_MAX, loudBeforeNote = 0, quietWhileSounding = 0, blocksSounding = 0;
    for (std::uint64_t at = 0; at < static_cast<std::uint64_t>(0.6 * kRate); at += kFrames) {
        const auto a = block(builtIn, at);
        const auto b = block(fromPack, at);
        REQUIRE(a.size() == b.size());
        if (firstDiff == SIZE_MAX && std::memcmp(a.data(), b.data(), a.size() * sizeof(float)) != 0)
            firstDiff = at;
        double energy = 0;
        for (const float s : a) energy += static_cast<double>(s) * s;
        if (at + kFrames <= firstNote && energy != 0.0) ++loudBeforeNote;
        if (at + kFrames > firstNote && at + kFrames <= release) {
            ++blocksSounding;
            if (energy == 0.0) ++quietWhileSounding;
        }
    }
    INFO("first differing block at frame " << firstDiff);
    CHECK(firstDiff == SIZE_MAX);
    CHECK(loudBeforeNote == 0);
    CHECK(blocksSounding > 0);
    CHECK(quietWhileSounding == 0);
    // The same work RAM, read through the snapshot each core publishes (SystemBase's virtuals, called by the engine).
    const auto ramBuiltIn = builtIn.readRam(1);
    const auto ramPack = fromPack.readRam(1);
    REQUIRE(ramBuiltIn);
    REQUIRE(ramPack);
    CHECK_FALSE(ramBuiltIn->empty());
    CHECK(*ramBuiltIn == *ramPack);
    CHECK(builtIn.faultCount() == 0);
    CHECK(fromPack.faultCount() == 0);
}

TEST_CASE("the pack carries its licence", "[packs-consolefix]") {
    std::ifstream in(consolefixPack() / "LICENSE");
    REQUIRE(in.good());
    std::string first;
    std::getline(in, first);
    CHECK_THAT(first, Catch::Matchers::ContainsSubstring("MIT License"));
}
