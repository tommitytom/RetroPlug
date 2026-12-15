// No heap block crosses the pack boundary (docs/downloadable-packs-m5a-plan.md, the user's decision of 2026-11-25:
// Windows keeps its static CRT, so a pack's library has a heap of its own there, and nothing either side allocates may be
// freed by the other). The consolefix-heap pack is the fixture console built as a pack with a heap of its own, and both
// it and this binary tag every block they allocate (HeapTag.hpp): a delete of the other side's block is counted. The
// cases drive every path a core crosses the boundary on, through the host's own callers - a build with seeds and a
// long ROM name, the build's refusals on both sides, the snapshot registry's reads, the stream layout, the ROM title
// job, every debug service, a seeded rebuild, and the destruction - and hold both counts at zero. Two negative controls
// prove the counting is live in this binary and in the module.
//
// Linux (gcc) and Windows; macOS builds no module (packages/native/cmake/tests.cmake says why) and skips the two pack
// cases, running only the tagging header's own.
//
// Run via `pnpm test:plugin heap` or `build/bin/retroplug-packs-heap-test`.

#include <catch2/catch_test_macros.hpp>

#include <cstdint>
#include <iterator>
#include <filesystem>
#include <string>
#include <vector>

#include "GraphDocs.hpp"
#include "HeapTag.hpp"
#include "graph/Packages.hpp"
#include "graph/rp_jobs.h"
#include "host/engine/Engine.hpp"
#include "host/packs/NativeLibrary.hpp"
#include "host/packs/PackTable.hpp"
#include "host/rpc/DebugRpcService.hpp"
#include "system/SystemBase.hpp"

using rp::host::packs::PackTable;
using rp::host::test::DocSystem;

#if RP_HEAP_OWN_RUNTIME
namespace {

constexpr double        kRate = 48000.0;
constexpr std::uint32_t kFrames = 1024;

std::filesystem::path heapPack() { return std::filesystem::path(RP_PACKS_BUILD_DIR) / "consolefix" / "0.1.0"; }

// The pack's counts and its two negative-control hooks (PackHeap.cpp), found in its loaded library.
struct PackHooks {
    std::uint32_t (*violations)() = nullptr;
    std::uint64_t (*blocks)() = nullptr;
    void* (*allocate)(std::size_t) = nullptr;
    void (*release)(void*) = nullptr;
};

template <class Fn>
Fn hook(void* library, const char* name) {
    return reinterpret_cast<Fn>(rp::host::packs::librarySymbol(library, name));
}

PackHooks hooksOf(void* library) {
    PackHooks h;
    h.violations = hook<std::uint32_t (*)()>(library, "rp_heap_violations");
    h.blocks = hook<std::uint64_t (*)()>(library, "rp_heap_blocks");
    h.allocate = hook<void* (*)(std::size_t)>(library, "rp_heap_allocate");
    h.release = hook<void (*)(void*)>(library, "rp_heap_free");
    return h;
}

void render(Engine& e, int blocks) {
    std::vector<float> l(kFrames), r(kFrames);
    float*             outs[2] = {l.data(), r.data()};
    for (int i = 0; i < blocks; ++i) e.processBlock(kFrames, outs, 2);
}

// A settings member naming resource `id` (DocSystem::extra's form).
std::string res(const char* member, std::uint32_t id) {
    return std::string("\"") + member + "\":\"res:" + std::to_string(id) + "\"";
}

// A fixture ROM by name.
std::vector<std::uint8_t> romFile(const std::string& dir, const char* name) {
    return rp::host::test::readFile((dir + "/" + name).c_str());
}

// Past any short-string buffer, so a ROM name the wrong side frees is a heap block.
const char* const kLongRomName = R"("romName":"a ROM name longer than any short-string buffer holds")";

}  // namespace
#endif

// Runs on every platform, so a platform with no heap pack (macOS) still runs a case rather than skipping them all,
// which Catch2 reports as a failure.
TEST_CASE("the heap test's tagged blocks are aligned and carry their side's tag", "[packs-heap]") {
    for (const std::size_t align : {std::size_t{1}, std::size_t{16}, std::size_t{64}, std::size_t{4096}}) {
        for (const std::size_t size : {std::size_t{0}, std::size_t{1}, std::size_t{100}, std::size_t{1} << 20}) {
            INFO("align " << align << ", size " << size);
            void* block = rp::test::heap::allocateTagged(size, align, rp::test::heap::kPackTag);
            REQUIRE(block != nullptr);
            const auto at = reinterpret_cast<std::uintptr_t>(block);
            CHECK(at % (align < 16 ? 16 : align) == 0);
            CHECK(rp::test::heap::tagOf(block) == rp::test::heap::kPackTag);
            if (size != 0) static_cast<unsigned char*>(block)[size - 1] = 0x5a;  // the block's last byte is writable
            rp::test::heap::freeTagged(block);
        }
    }
    // A size no allocator can serve is refused rather than wrapped into a small block.
    CHECK(rp::test::heap::allocateTagged(SIZE_MAX - 8, 16, rp::test::heap::kHostTag) == nullptr);
}

TEST_CASE("the heap test's counts are live: a block freed by the side that did not allocate it is counted",
          "[packs-heap]") {
#if !RP_HEAP_OWN_RUNTIME
    SKIP("no pack with a heap of its own on this platform (packages/native/cmake/tests.cmake)");
#else
    PackTable  table(rp::graph::productPackages());
    const auto load = table.load(heapPack());
    INFO(load.error);
    REQUIRE(load);
    const PackHooks pack = hooksOf(load.pack->library);
    REQUIRE(pack.violations != nullptr);
    REQUIRE(pack.blocks != nullptr);
    REQUIRE(pack.allocate != nullptr);
    REQUIRE(pack.release != nullptr);

    const auto hostBefore = rp::test::heap::hostViolations();
    const auto hostBlocksBefore = rp::test::heap::hostBlocks();
    void*      packBlock = pack.allocate(64);
    REQUIRE(packBlock != nullptr);
    ::operator delete(packBlock);  // the host deleting the pack's block
    CHECK(rp::test::heap::hostViolations() == hostBefore + 1);

    const auto packBefore = pack.violations();
    void* hostBlock = ::operator new(64);
    CHECK(rp::test::heap::hostBlocks() > hostBlocksBefore);  // the host's operator new is the tagged one
    pack.release(hostBlock);  // the pack deleting the host's block
    CHECK(pack.violations() == packBefore + 1);
#endif
}

TEST_CASE("no heap block crosses the boundary: a fixture pack with a heap of its own is built, run, read, debugged "
          "and destroyed",
          "[packs-heap]") {
#if !RP_HEAP_OWN_RUNTIME
    SKIP("no pack with a heap of its own on this platform (packages/native/cmake/tests.cmake)");
#else
    PackTable  table(rp::graph::productPackages());
    const auto load = table.load(heapPack());
    INFO(load.error);
    REQUIRE(load);
    const PackHooks pack = hooksOf(load.pack->library);
    REQUIRE(pack.violations != nullptr);
    REQUIRE(pack.blocks != nullptr);
    const auto hostBefore = rp::test::heap::hostViolations();
    const auto packBefore = pack.violations();
    const auto packBlocksBefore = pack.blocks();
    {
        Engine e(kRate, table);
        REQUIRE(e.packsRegistered() == 1);

        // Three systems: a console with a battery seed, its own ROM and a long ROM name; one with a long ROM name; and
        // one built in the voices layout, whose channelLayout() hands five named streams across the sink.
        const std::string romsDir = RP_CONSOLEFIX_ROMS_DIR;
        const std::uint32_t batterySeed = e.putResource("sram", std::vector<std::uint8_t>(32, 0x5a));
        const std::uint32_t batteryRom = e.putResource("rom", romFile(romsDir, "tone-battery.rpfix"));
        REQUIRE(batterySeed != 0);
        REQUIRE(batteryRom != 0);
        rp::host::test::Roms   roms;
        // System 2 reports a storage folder, a name past any short-string buffer, so the string the core writes into
        // the host's sink is a heap block of the pack's side that the host reads and frees on its own.
        const std::string sdRoot = "/rp-heap-test/a-storage-folder-whose-name-is-well-past-any-short-string-buffer";
        std::vector<DocSystem> systems{
            {1, rp::host::test::kFixtureType, batteryRom, res("sram", batterySeed) + "," + kLongRomName, ""},
            {2, rp::host::test::kFixtureType, 0, std::string(kLongRomName) + R"(,"sdRoot":")" + sdRoot + "\"", ""},
            {3, rp::host::test::kFixtureType, 0, R"("layout":"voices")", ""}};
        rp::host::test::withRoms(e, systems, roms);
        const rp::host::test::DocExtras midiIn{{rp::host::test::docNode("midi-in", "rp.host.midi-in")},
                                               {rp::host::test::docWire("midi-in.midi", "sys-1.midi")}};
        const auto placed =
            e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument(systems, midiIn), {1, 2, 3}));
        REQUIRE(placed.ok);
        CHECK(pack.blocks() > packBlocksBefore);  // the pack's cores allocate through the pack's own operator new
        // A run through host MIDI, wired to system 1 and consumed by the first block, so the core echoes it to
        // drainCoreBytes.
        const std::uint8_t note[] = {0x90, 60, 100};
        e.stageMidi(0, std::vector<std::uint8_t>(std::begin(note), std::end(note)));
        render(e, 40);

        // The snapshot registry's reads (its claim already took each core's savestate and battery), each core's stream
        // layout, and the ROM capability's title job.
        CHECK(e.readState(1));
        CHECK(e.readSram(1));  // system 1's ROM carries a battery
        CHECK(e.readRam(1));
        for (const SystemId id : {SystemId{1}, SystemId{2}, SystemId{3}}) {
            REQUIRE(e.findSystem(id) != nullptr);
            CHECK_FALSE(e.findSystem(id)->channelLayout().empty());
        }
        CHECK(e.findSystem(3)->channelLayout().size() == 5);
        CHECK(e.findSystem(2)->storageRoot() == sdRoot);
        CHECK(e.findSystem(1)->storageRoot().empty());
        rp::host::JobRequest title;
        title.nodeId = "sys-3";
        title.capability = RP_SYSTEM_ROM_INTERFACE;
        // A title fits any short-string buffer, so this count cannot see it; the contract scan holds it.
        title.op = "title";
        CHECK(e.submitJob(title).id != 0);
        (void)e.drainJobs();

        // Every debug service the console presents, through the service the RPC calls.
        DebugRpcService debug(e);
        CHECK(debug.loadLabels(1, RP_CONSOLEFIX_ROMS_DIR "/tone.labels"));
        CHECK(debug.symbolAddress(1, "fixture_console_reset_vector") == 0);
        CHECK_FALSE(debug.getCpuRegisters(1).empty());
        const auto counters = debug.getCoreCounters(1);
        REQUIRE_FALSE(counters.empty());
        CHECK(counters[0].name == "consolefix.blocks");
        CHECK_FALSE(debug.drainCoreBytes(1).empty());
        (void)debug.getApuState(1);
        CHECK_FALSE(debug.getExpansionAudioState(1).channels.empty());
        (void)debug.getPpuState(1);
        CHECK(debug.beginProfile(1));
        render(e, 4);
        CHECK_FALSE(debug.readProfile(1).empty());
        CHECK(debug.setTrace(1, true));
        render(e, 2);
        CHECK_FALSE(debug.readTrace(1, 32).empty());
        CHECK(debug.setTrace(1, false));
        const auto registers = debug.getCpuRegisters(1);
        std::uint32_t pc = 0;
        for (const auto& reg : registers)
            if (reg.name == "pc") pc = reg.value;
        CHECK_FALSE(debug.disassemble(1, pc, 16).empty());
        CHECK_FALSE(debug.getCallStack(1).empty());
        CHECK_FALSE(debug.drainEvents(1).empty());
        CHECK(debug.setBreakpoints(1, {rp::BreakpointSpec{"execute", pc, 0, ""}}));
        (void)debug.runUntilBreak(1, 100000);
        (void)debug.stepInto(1);
        (void)debug.stepOver(1);
        render(e, 2);
        CHECK_FALSE(debug.drainBreakHits(1).hits.empty());
        CHECK(debug.setBreakpoints(1, {}));

        // A seeded rebuild: system 4 boots from system 1's savestate.
        const auto state = e.readState(1);
        REQUIRE(state);
        const std::uint32_t stateRes = e.putResource("state", *state);
        REQUIRE(stateRes != 0);
        systems.push_back({4, rp::host::test::kFixtureType, 0, res("state", stateRes), ""});
        rp::host::test::withRoms(e, systems, roms);
        REQUIRE(e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument(systems), {1, 2, 3, 4})).ok);
        render(e, 4);

        // The pack's build refusing: a fixture node handed a ROM of a version the fixture does not build.
        const std::uint32_t refusedRom = e.putResource("rom", romFile(romsDir, "refused.rpfix"));
        REQUIRE(refusedRom != 0);
        auto refusing = systems;
        refusing.push_back({5, rp::host::test::kFixtureType, refusedRom, kLongRomName, ""});
        CHECK_FALSE(e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument(refusing),
                                                            {1, 2, 3, 4, 5}))
                        .ok);
        // The host refusing before the build: system 1 rebuilt (a fresh put moves its ROM ref) while its core is live.
        const std::uint32_t freshRom = e.putResource("rom", romFile(romsDir, "tone-battery.rpfix"));
        REQUIRE(freshRom != 0);
        auto liveId = systems;
        liveId[0].rom = freshRom;
        CHECK_FALSE(e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument(liveId), {1, 2, 3, 4})).ok);

        // Every core destroyed: an empty document, and the reclaim that frees the plans that held them.
        REQUIRE(e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument({}), {})).ok);
        e.reclaim();
        CHECK(e.liveSystemCount() == 0);
        CHECK(e.faultCount() == 0);
    }
    const auto hostCrossed = rp::test::heap::hostViolations() - hostBefore;
    const auto packCrossed = pack.violations() - packBefore;
    INFO("the host freed " << hostCrossed << " of the pack's blocks; the pack freed " << packCrossed
                           << " of the host's (break on crossed() in HostHeap.cpp / PackHeap.cpp to see where)");
    CHECK(hostCrossed == 0);
    CHECK(packCrossed == 0);
#endif
}
