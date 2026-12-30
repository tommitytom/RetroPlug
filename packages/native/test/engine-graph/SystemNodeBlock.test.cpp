// What a system node's core does with a block (docs/modular-graph-phase-c4-design.md section 4): it is told how many
// lanes the block drains; a warmed core's block allocates and frees nothing for a whole block with emulation in it
// (SameBoy's per-frame work and the fixture's), and arming the tap allocates nothing on the thread that arms it; the
// ingress queues are bounded; and each console renders the frames it always has.
//
// Run via `pnpm test:plugin`.

#include <algorithm>
#include <array>
#include <cctype>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>

#include <catch2/catch_test_macros.hpp>

#include "ConsoleFixture.hpp"
#include "graph/CountingAllocator.hpp"
#include "graph/Packages.hpp"
#include "GraphDocs.hpp"
#include "NodeRig.hpp"
#include "testing/SettingsOracle.hpp"
#include "testing/SystemTwin.hpp"
#include "host/engine/EngineInvoker.hpp"
#include "host/graph/HostIoNodes.hpp"
#include "system/SystemBuild.hpp"
#include "system/InputCapacity.hpp"
#include "system/sameboy/InputTypes.hpp"  // GameboyButton
#include "system/sameboy/SameBoyBackend.hpp"
#include "system/sameboy/SameBoyConfig.hpp"
#include "system/sameboy/SameBoySystem.hpp"
#include "transport/MidiTypes.hpp"
#include "SystemNodeRig.hpp"

using rp::host::test::NodeRig;
using rp::host::test::readFile;

using namespace system_node_rig;

namespace {

using rp::testing::info;

}  // namespace

namespace {

// Host block sizes this file's other cases never run a core at, as parity/blocks-tiny.ts records the FL shapes: 1-frame
// blocks between odd sizes, a small block, and the plan's maximum, the widest swing a block's buffers have to survive.
constexpr std::array<std::uint32_t, 8> kRaggedBlocks = {33, 1, 222, 1, 7, 4096, 2, 8192};

// The samples the step phase captured for the block in progress, before finishBlock drains them. Every backend stops
// stepping at the block's frame count, so "at least `frames`" is what proves the block was filled by emulation: a core
// whose step loop stopped, or a plan that refused the block, leaves the ring short, finishBlock blanks what is missing,
// and the window would have been vacuously free.
std::uint32_t capturedFrames(SystemBase& core) {
    if (auto* gb = dynamic_cast<SameBoySystem*>(&core)) return gb->audioFrameCount_;
    return 0;
}

// Host input a counted block carries: the calls a system node's applyInputs makes at the top of its prepare, before
// the core's prepareForBlock, at the frames the node's input queues tag each message with. A core's ingress queues are
// sized at activation from what a block's input can deliver, so staging a block's input grows nothing.
struct NoInput {
    void operator()(SystemBase&, std::uint32_t) const {}
};

// A Game Boy's block of host input: the MIDI mGB hears, on its serial port, a message's bytes at its message's frame,
// and a burst of presses.
struct GameBoyInput {
    void operator()(SystemBase& core, std::uint32_t frames) const {
        // A run of notes and clocks, each message's bytes at its own frame: a library deque allocates its first node
        // on the first push, so a queue that grew on the block thread would show even though it need not grow every
        // block. The 64 presses a block outrun what their 10 ms spacing consumes, so the press queue stays deep
        // (the stems half takes a fresh core rather than filling it).
        for (int m = 0; m < 24; ++m) {
            const std::uint8_t status = (m % 4 == 3) ? 0xF8 : (m % 2 == 0 ? 0x90 : 0x80);
            const std::uint8_t bytes[] = {status, static_cast<std::uint8_t>(48 + m), 100};
            for (const std::uint8_t byte : bytes) core.pushSerialIn(frames * std::uint32_t(m + 1) / 32, byte);
        }
        for (int k = 0; k < 64; ++k)
            core.pressButton(static_cast<std::uint8_t>(k % 8), (k % 2) == 0);
    }
};

// One whole block as the node runs it, with the step phase inside the counted window: the block's host input, prepare,
// step until the core has filled the block, finish. This is the promise's real shape - a block with emulated frames,
// video frames, controller polls, host input and notifications in it - so it counts everything the block does, not just
// the drain, and the block it counts is proven filled above.
template <class Stage>
rp::test::AllocationCount wholeBlock(SystemBase& core, std::uint32_t frames, const std::vector<float*>& lanes,
                                     bool count, Stage stage) {
    for (float* const lane : lanes) std::fill_n(lane, frames, 0.0f);
    if (count) rp::test::beginCountingAllocations(true);
    stage(core, frames);
    core.setBlockLanes(lanes.size());  // what a node's prepare tells a core: which ring this block drains
    core.prepareForBlock(info(frames));
    while (core.stepIfBelowTarget(frames)) {
    }
    const std::uint32_t captured = count ? capturedFrames(core) : 0;  // read, not asserted, inside the window
    core.finishBlock(info(frames), lanes.data(), lanes.size());
    const auto counted = count ? rp::test::endCountingAllocations() : rp::test::AllocationCount{};
    // After the window: under -s or a reporter that records every assertion, a REQUIRE builds assertion stats, which
    // allocate, and every counted window would fail spuriously.
    if (count) REQUIRE(captured >= frames);
    return counted;
}

// Warm `core` through real blocks, then run every ragged size as a counted WHOLE block, the first block at each size
// being the counted one. The warm run is deliberately below the ragged set's maximum, so the 8192-frame window is still
// the first block at that size: a buffer that grew lazily at a new high-water mark would allocate there. ~4 k frames of
// warm-up is several emulated frames' worth of SameBoy's own per-frame work, so what remains is steady state. A
// device's state capacity is its constructor's (`ClearState` keeps it), so no poll can be what sizes it.
template <class Stage>
void checkWholeBlocksAreFree(SystemBase& core, const std::vector<float*>& lanes, Stage stage) {
    core.pressButton(0, true);
    wholeBlock(core, 1024, lanes, false, stage);
    core.pressButton(0, false);
    for (int b = 0; b < 3; ++b) wholeBlock(core, 1024, lanes, false, stage);
    for (const std::uint32_t frames : kRaggedBlocks) {
        // A window holds what it staged landed, not only that it was free: nothing it delivered was refused. A
        // queue that grew instead of dropping would show in the allocation count above, and one sized 0 or an arena
        // bound off by one would show here.
        const std::uint64_t droppedBefore = core.inputDropped();
        const auto counted = wholeBlock(core, frames, lanes, true, stage);
        INFO(frames << " frames: " << counted.allocations << " allocations, " << counted.frees << " frees, "
                    << (core.inputDropped() - droppedBefore) << " dropped");
        REQUIRE(counted.allocations == 0);
        REQUIRE(counted.frees == 0);
        REQUIRE(core.inputDropped() == droppedBefore);
    }
}

}  // namespace

TEST_CASE("a system node tells its core how many lanes the block drains before the core steps",
          "[engine-graph][system-node][tap]") {
    // SystemNode::prepare calls setBlockLanes with the lane count the plan wires (the mix's two, or two per tap
    // stream), so a core whose step gates on a ring of its own gates on the one the block drains. The core is left at a count
    // the plan never gives (7) before the first block, so a node that told it nothing would leave 7.
    using rp::host::test::DocSystem;
    const auto lanesAfterABlock = [](NodeRig& rig, const std::string& document) {
        REQUIRE(rig.set(document).ok);
        SystemBase* const core = rig.builtCore(1);
        REQUIRE(core != nullptr);
        core->setBlockLanes(7);
        Lanes out(8);
        const rp_transport t{kRate, 120.0, 0.0, 0};
        rig.host->processBlock(256, t, out.ptrs.data(), 8);
        return std::pair{dynamic_cast<rp::consolefix::ToneSystem*>(core)->blockLanes(),
                         dynamic_cast<rp::consolefix::ToneSystem*>(core)->exportMode()};
    };
    SECTION("a tapped console with only its mix wired drains the mix's two lanes") {
        NodeRig rig(kRate);
        const auto [lanes, mode] =
            lanesAfterABlock(rig, knobbed("rp.consolefix.tone", rig.boot("rp.consolefix.tone", 1, toneLayout(1))));
        CHECK(mode == 1);  // still armed: the narrow host's path, not an untapped console
        CHECK(lanes == 2);
    }
    SECTION("two voices wired drain four lanes") {
        NodeRig rig(kRate);
        const DocSystem fixture{1, rp::host::test::kFixtureType, rig.put("rom", rp::host::test::romFor(rp::host::test::kFixtureType)),
                                toneLayout(1)};
        const auto [lanes, mode] = lanesAfterABlock(rig, rp::host::test::fixtureSplitDocument(fixture, "split"));
        CHECK(mode == 1);
        CHECK(lanes == 4);
    }
    SECTION("five voices wired drain ten lanes") {
        NodeRig rig(kRate);
        const DocSystem fixture{1, rp::host::test::kFixtureType, rig.put("rom", rp::host::test::romFor(rp::host::test::kFixtureType)),
                                toneLayout(3)};
        const auto [lanes, mode] = lanesAfterABlock(rig, rp::host::test::fixtureSplitDocument(fixture, "voices"));
        CHECK(mode == 3);
        CHECK(lanes == 10);
    }
}

TEST_CASE("a warmed core's whole block allocates and frees nothing, emulation included",
          "[engine-graph][system-node][alloc]") {
    // The promise's other half: a REAL block, with the step phase in the counted window, so the video frames,
    // controller polls and notifications a block carries are counted too, and with the block's host input staged
    // inside the window (the calls a node's applyInputs makes before the core's prepareForBlock), so what a MIDI run,
    // a byte run and a press burst do to a core's ingress queues is counted rather than assumed. Each core is built
    // directly (as the cases above build theirs), warmed by 4 x 1024 frames and then run at every ragged size, and
    // every core is expected to be free at every size.
    SECTION("Game Boy") {
        // Both shapes, on a core each: the mixed stream, and the four stem pairs a plan that wires ch1..ch4 hands it.
        // A fresh core for the second because a Game Boy schedules each press 10 ms after the previous one and carries
        // the queue across blocks, so two long runs on one core would fill it and every later window would measure
        // refusals rather than a free block. 72 serial bytes land a block (24 messages of three), on the queue a press
        // burst does not reach.
        {
            auto core = mgb(1);
            core->reserveAudio(8192);
            Lanes mix(2);
            const auto bytesBefore = core->serialInAccepted();
            const auto droppedBefore = core->inputDropped();
            checkWholeBlocksAreFree(*core, {mix.ptrs[0], mix.ptrs[1]}, GameBoyInput{});
            CHECK(core->serialInAccepted() - bytesBefore == 12 * 24 * 3);
            CHECK(core->inputDropped() == droppedBefore);
        }
        {
            auto core = mgb(1);
            core->reserveAudio(8192);
            Lanes stems(8);
            const auto bytesBefore = core->serialInAccepted();
            const auto droppedBefore = core->inputDropped();
            checkWholeBlocksAreFree(*core, stems.ptrs, GameBoyInput{});
            CHECK(core->serialInAccepted() - bytesBefore == 12 * 24 * 3);
            CHECK(core->inputDropped() == droppedBefore);
        }
    }
    SECTION("Game Boy, through the engine, across its state publishes") {
        // The publish path's own promise, which every section above stays under: the registry republishes a core's
        // savestate every 0.5 s, reading the core's snapshot slot straight into its own, and that read is what a block
        // of a warmed core must not grow either. The window starts at the first block after warm-up and runs two
        // intervals, so the FIRST periodic publish and a later one both land inside it. (A core's first block publishes
        // its boot capture, which is discounted there; the registry's own accumulator starts at claim, so its publishes
        // here are counted indices 15 and 39.) Each publish is proved by the blob the control plane reads changing; the
        // read itself is between blocks, outside every window.
        //
        // A Game Boy holds the core's periodic capture too: it writes into the scratch the core sized at its first
        // block, and at 1024 frames the core's captures land at counted indices 16 and 40, inside the window. Host
        // input is the sections above's subject, so this one stages none.
        Engine e(kRate);
        rp::host::test::Roms roms;
        auto systems = std::vector<rp::host::test::DocSystem>{{1, rp::host::test::kGbType}};
        rp::host::test::withRoms(e, systems, roms);
        REQUIRE(e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument(systems), {1})).ok);
        Lanes lanes(2);
        constexpr std::uint32_t kFrames = 1024;
        for (int b = 0; b < 8; ++b) e.processBlock(kFrames, lanes.ptrs.data(), 2);  // warm
        // The claim's boot seed is already published, so a change below is a publish rather than the first read.
        auto published = e.registry().readState(1);
        REQUIRE(published.has_value());
        int publishes = 0;
        for (int b = 0; b < 48; ++b) {
            std::fill_n(lanes.ptrs[0], kFrames, 0.0f);
            std::fill_n(lanes.ptrs[1], kFrames, 0.0f);
            rp::test::beginCountingAllocations(true);
            e.processBlock(kFrames, lanes.ptrs.data(), 2);
            const auto counted = rp::test::endCountingAllocations();
            auto now = e.registry().readState(1);
            if (now && *now != *published) ++publishes;
            published = std::move(now);
            INFO(b << ": " << counted.allocations << " allocations, " << counted.frees << " frees");
            REQUIRE(counted.allocations == 0);
            REQUIRE(counted.frees == 0);
        }
        CHECK(publishes == 2);
    }
    SECTION("fixture console, through the engine") {
        // The whole graph block at the level the host sees it, over a console with nothing to hide: the system node's
        // own per-block work (params, settings, the tap's sync) and the core-side release of what the host staged are
        // in the window. The staging goes through the invoker's stageNodeMidi, which Engine::applyCommand hands to the
        // system node's rp.stage/1, its core's raw byte door (the invoker applies every push inline while the audio
        // thread owns nothing, so the window holds the release, not the staging); the acceptance below is what holds
        // the staging reached the core, and the run count is what holds each staged run was consumed by a block.
        Engine e(kRate);
        rp::host::test::addFixture(e);
        rp::host::test::Roms roms;
        auto systems = std::vector<rp::host::test::DocSystem>{{1, rp::host::test::kFixtureType}};
        rp::host::test::withRoms(e, systems, roms);
        REQUIRE(e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument(systems), {1})).ok);
        QueuedInvoker invoker(e);
        auto* const core = dynamic_cast<rp::consolefix::ToneSystem*>(e.findSystem(1));
        REQUIRE(core != nullptr);
        Lanes lanes(2);
        for (int b = 0; b < 8; ++b) e.processBlock(1024, lanes.ptrs.data(), 2);  // warm
        const std::uint64_t bytesBefore = core->inputAccepted();
        const std::uint64_t droppedBefore = core->inputDropped();
        std::size_t stagedBytes = 0;
        for (const std::uint32_t frames : kRaggedBlocks) {
            std::fill_n(lanes.ptrs[0], frames, 0.0f);
            std::fill_n(lanes.ptrs[1], frames, 0.0f);
            const std::uint8_t note[] = {0x90, 64, 100, 0xF8, 0x80, 64, 0x00};
            invoker.stageNodeMidi("sys-1", std::vector<std::uint8_t>(note, note + sizeof note));
            stagedBytes += sizeof note;
            std::array<std::uint8_t, 192> sysex{};
            sysex.front() = 0xF0;
            sysex.back()  = 0xF7;
            invoker.stageNodeMidi("sys-1", std::vector<std::uint8_t>(sysex.begin(), sysex.end()));
            stagedBytes += sysex.size();
            const std::uint8_t runsBefore = ramByte(*core, rp::consolefix::kRamMessages);
            rp::test::beginCountingAllocations(true);
            e.processBlock(frames, lanes.ptrs.data(), 2);
            const auto counted = rp::test::endCountingAllocations();
            INFO(frames << " frames: " << counted.allocations << " allocations, " << counted.frees << " frees");
            REQUIRE(counted.allocations == 0);
            REQUIRE(counted.frees == 0);
            // The block consumed both staged runs, the SysEx last.
            REQUIRE(static_cast<std::uint8_t>(ramByte(*core, rp::consolefix::kRamMessages) - runsBefore) == 2);
            REQUIRE(ramByte(*core, rp::consolefix::kRamLastSize) == sysex.size());
        }
        CHECK(core->inputAccepted() - bytesBefore == stagedBytes);  // the staged bytes reached the core's queue
        CHECK(core->inputDropped() == droppedBefore);
    }
    SECTION("fixture console, through the engine, its state publish") {
        // The registry's publish of a core whose snapshot slot is sized to a ceiling (512 KiB) far over its live state
        // (64 bytes): a ceiling-sized slot, read straight into the registry's own, must cost a block nothing. The
        // publish is proved by the blob the control plane reads changing, at the one block the interval puts it.
        Engine e(kRate);
        rp::host::test::addFixture(e);
        rp::host::test::Roms roms;
        auto systems = std::vector<rp::host::test::DocSystem>{{1, rp::host::test::kFixtureType}};
        rp::host::test::withRoms(e, systems, roms);
        REQUIRE(e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument(systems), {1})).ok);
        auto* const core = dynamic_cast<rp::consolefix::ToneSystem*>(e.findSystem(1));
        REQUIRE(core != nullptr);
        REQUIRE(core->stateSnapshotCapacity() == rp::consolefix::kStateCeiling);
        noteOn(*core, 0, 60);  // a sounding note moves the oscillator's phase, which the published state carries
        Lanes lanes(2);
        constexpr std::uint32_t kFrames = 1024;
        for (int b = 0; b < 8; ++b) e.processBlock(kFrames, lanes.ptrs.data(), 2);  // warm
        auto published = e.registry().readState(1);
        REQUIRE(published.has_value());
        std::vector<int> publishedAt;
        for (int b = 0; b < 16; ++b) {
            std::fill_n(lanes.ptrs[0], kFrames, 0.0f);
            std::fill_n(lanes.ptrs[1], kFrames, 0.0f);
            rp::test::beginCountingAllocations(true);
            e.processBlock(kFrames, lanes.ptrs.data(), 2);
            const auto counted = rp::test::endCountingAllocations();
            auto now = e.registry().readState(1);
            if (now && *now != *published) publishedAt.push_back(b);
            published = std::move(now);
            INFO(b << ": " << counted.allocations << " allocations, " << counted.frees << " frees");
            REQUIRE(counted.allocations == 0);
            REQUIRE(counted.frees == 0);
        }
        CHECK(publishedAt == std::vector<int>{15});
    }
}

// The capture a fresh core's first block makes: captureStateSnapshot into the empty scratch it reuses (protected, so
// named through a derived class).
struct CaptureProbe : SystemBase {
    using SystemBase::SystemBase;
    static bool capture(SystemBase& core, std::vector<std::uint8_t>& dst) {
        return (core.*&CaptureProbe::captureStateSnapshot)(dst);
    }
};

TEST_CASE("a freshly built core's first block costs the boot savestate and nothing else",
          "[engine-graph][system-node][alloc]") {
    // A system added while others play is built and activated on the control thread, and its FIRST block then runs on
    // the block thread. A core built directly (as the cases above build theirs) has a first block that allocates and
    // frees nothing, and a core the Engine builds pays exactly one more thing: the boot savestate capture that
    // enableStateSnapshot arms for the first block. A Game Boy's capture is one resize of the scratch it reuses, so its
    // first block pays that one allocation and every later capture is free. The capture is pinned rather than moved:
    // the first block's count is measured against one capture on a twin core, so a regression that puts any other
    // allocation back into that block fails here, on every platform, without pinning a platform's allocator.
    // The console packs' first blocks are held the same way in their own repos.
    const auto firstBlock = [](SystemBase& core, const std::vector<float*>& lanes) {
        return wholeBlock(core, 1024, lanes, true, NoInput{});
    };
    // What one boot capture costs, measured on a twin that has run the same first block: the capture's allocation
    // count follows its state's size, so a capture taken at boot (before the block) is not the same measurement.
    const auto captureAfterFirstBlock = [](SystemBase& twin, const std::vector<float*>& lanes) {
        wholeBlock(twin, 1024, lanes, false, NoInput{});
        std::vector<std::uint8_t> scratch;
        rp::test::beginCountingAllocations(true);
        const bool captured = CaptureProbe::capture(twin, scratch);
        const auto counted = rp::test::endCountingAllocations();
        REQUIRE(captured);
        REQUIRE(!scratch.empty());
        return counted;
    };
    std::string why;
    // The request's own build function, as the node that made it hands it over: what rp.host.systems/3 runs.
    const auto build = [&why](const SystemBuildRequest& request) {
        rp_error err{};
        auto core = request.build(1, request, kRate, &err);
        why = err.message;
        return core;
    };
    // The config the request points at, held here for its calls: a build reads the config's address and copies it.
    SameBoyConfig gbConfig;
    gbConfig.model = SameBoyModel::DmgB;  // the DMG boot ROM plays its chime: real signal on the first block
    gbConfig.fastBoot = false;
    const std::vector<std::uint8_t> gbRom = readFile(RP_MGB_ROM_PATH);
    const auto gbRequest = [&] {
        SystemBuildRequest request;
        request.rom = gbRom;
        request.maxBlockFrames = 8192;
        request.build = rp::sameboy::buildCore;
        request.config = &gbConfig;
        return request;
    };

    SECTION("Game Boy, built directly") {
        auto core = mgb(1);
        core->reserveAudio(8192);
        Lanes lanes(2);
        const auto counted = firstBlock(*core, {lanes.ptrs[0], lanes.ptrs[1]});
        INFO("first block: " << counted.allocations << " allocations, " << counted.frees << " frees");
        CHECK(counted.allocations == 0);
        CHECK(counted.frees == 0);
    }
    SECTION("Game Boy, built by the Engine") {
        auto twin = build(gbRequest());
        REQUIRE(twin != nullptr);
        Lanes twinLanes(2);
        const auto capture = captureAfterFirstBlock(*twin, {twinLanes.ptrs[0], twinLanes.ptrs[1]});
        auto core = build(gbRequest());
        REQUIRE(core != nullptr);
        Lanes lanes(2);
        const auto counted = firstBlock(*core, {lanes.ptrs[0], lanes.ptrs[1]});
        INFO("first block: " << counted.allocations << " allocations, " << counted.frees << " frees; one capture: "
                             << capture.allocations << " allocations, " << capture.frees << " frees");
        REQUIRE(capture.allocations > 0);
        CHECK(counted.allocations == capture.allocations);
        CHECK(counted.frees == capture.frees);
    }
}

TEST_CASE("the ingress capacities match the queue capacities ports.ts declares",
          "[engine-graph][system-node][inputs]") {
    // specs/02's "queue capacities" are TS's, and a core sizes its queues from InputCapacity.hpp: read the four
    // declarations here so a change on either side is visible, rather than a silently mismatched bound.
    const auto capacity = [](const std::string& name) {
        const auto bytes = readFile(RP_PORTS_TS_PATH);
        const std::string ts(bytes.begin(), bytes.end());
        const std::string head = "export const " + name + ": QueueCapacity = {";
        const auto at = ts.find(head);
        REQUIRE(at != std::string::npos);
        const auto open = ts.find('{', at);
        const auto close = ts.find('}', open);
        REQUIRE(open != std::string::npos);
        REQUIRE(close != std::string::npos);
        const std::string body = ts.substr(open + 1, close - open - 1);
        const auto field = [&](const char* key) {
            const auto p = body.find(std::string(key) + ":");
            REQUIRE(p != std::string::npos);
            return static_cast<std::uint32_t>(std::strtoul(body.c_str() + p + std::strlen(key) + 1, nullptr, 10));
        };
        return std::pair{field("messages"), field("bytes")};
    };

    const auto midi = capacity("CORE_MIDI");
    CHECK(midi.first == rp::kMidiInput.messages);
    CHECK(midi.second == rp::kMidiInput.bytes);
    const auto serialIn = capacity("SERIAL_IN");
    CHECK(serialIn.first == rp::kSerialInInput.messages);
    CHECK(serialIn.second == rp::kSerialInInput.bytes);
    const auto bytes = capacity("CORE_BYTES");
    CHECK(bytes.first == rp::kBytesInput.messages);
    CHECK(bytes.second == rp::kBytesInput.bytes);
    const auto buttons = capacity("BUTTONS");
    CHECK(buttons.first == rp::kButtonsInput);
    // A routed MIDI stream and the host's own MIDI-in output reach a system's midi input too, so both hold no more
    // than the core's queue (InputCapacity.hpp's contract: the bound is what the feeding outputs declare).
    const auto routed = capacity("ROUTED_MIDI");
    CHECK(routed.first == rp::host::kHostMidiInMessages);
    CHECK(routed.second == rp::host::kHostMidiInBytes);
    CHECK(routed.first <= rp::kMidiInput.messages);
    CHECK(routed.second <= rp::kMidiInput.bytes);
}

TEST_CASE("a core's ingress queues drop what is past their bound, count it, and keep running",
          "[engine-graph][system-node][input-drops]") {
    // Each queue is sized from what a block's doors can deliver (InputCapacity.hpp). A push past that bound is dropped
    // and counted rather than growing the queue on the block thread, and the core still runs the next block. The count
    // is the core's inputDropped(); inputAccepted() is the other half, holding that the pushes before the bound landed.
    const auto ran = [](SystemBase& core, const std::vector<float*>& lanes) {
        wholeBlock(core, 1024, lanes, true, NoInput{});  // the REQUIRE inside holds the block was really filled
    };

    SECTION("Game Boy presses") {
        // A Game Boy's queue cannot coalesce, since every edge is meant to be seen in turn, so it keeps the last slots
        // for the releases of what it holds: a press, and a release of a button already up, is taken only with more
        // than the console's 8 buttons free, i.e. while fewer than 1024 - 8 = 1016 entries are queued. Every edge of
        // this loop is one of those (the even ones press buttons 0, 2, 4 and 6, the odd ones release 1, 3, 5 and 7,
        // which nothing pressed), so the 1028 edges fill 1016 entries and the last 12 are refused.
        auto core = mgb(1);
        core->reserveAudio(8192);
        Lanes lanes(2);
        constexpr std::uint32_t kCapacity = rp::kButtonsInput * 16;
        for (std::uint32_t i = 0; i < kCapacity + 4; ++i)
            core->pressButton(static_cast<std::uint8_t>(i % 8), (i % 2) == 0);
        CHECK(core->inputAccepted() == kCapacity - 8);
        CHECK(core->inputDropped() == 12);
        ran(*core, {lanes.ptrs[0], lanes.ptrs[1]});
    }
    SECTION("Game Boy serial bytes") {
        // The ring holds two blocks' bytes; one past it is refused, whatever its run's frame.
        auto core = mgb(1);
        core->reserveAudio(8192);
        Lanes lanes(2);
        constexpr std::uint32_t kCapacity = 2 * rp::kSerialInInput.bytes;
        for (std::uint32_t i = 0; i < kCapacity + 1; ++i) core->pushSerialIn(0, static_cast<std::uint8_t>(i));
        CHECK(core->inputAccepted() == kCapacity);
        CHECK(core->inputDropped() == 1);
        ran(*core, {lanes.ptrs[0], lanes.ptrs[1]});
    }
    SECTION("Game Boy serial runs") {
        // Each byte at its own frame is a run; the run queue holds two blocks' messages (or one serialOut block), and
        // the ring has room for all of them, so the 8257th is the queue's refusal.
        auto core = mgb(1);
        core->reserveAudio(8192);
        Lanes lanes(2);
        for (std::uint32_t i = 0; i < 8257; ++i) core->pushSerialIn(i, 0x90);
        CHECK(core->inputAccepted() == 8256);
        CHECK(core->inputDropped() == 1);
        ran(*core, {lanes.ptrs[0], lanes.ptrs[1]});
    }
}

TEST_CASE("a Game Boy's press queue keeps room for the releases of what it holds",
          "[engine-graph][system-node][input-drops]") {
    // The queue holds 1024 entries and a press is taken only with more than the console's 8 buttons free, so a flood
    // of presses stops at 1016 and leaves exactly the 8 slots a release may need. At most 8 buttons are held then, and
    // each release frees the button it lets go, so the flood can never push out the edge that lets a button go: a
    // button held after the flood comes back up. A press past that point is refused, since nothing is free any more.
    auto core = mgb(1);
    constexpr std::uint32_t kCapacity = rp::kButtonsInput * 16;
    constexpr std::uint32_t kReserve = static_cast<std::uint32_t>(GameboyButton::Count);
    for (std::uint32_t i = 0; i < kCapacity + 16; ++i) core->pressButton(static_cast<std::uint8_t>(i % 8), true);
    CHECK(core->inputAccepted() == kCapacity - kReserve);
    CHECK(core->inputDropped() == 16 + kReserve);
    for (std::uint32_t button = 0; button < kReserve; ++button)
        core->pressButton(static_cast<std::uint8_t>(button), false);
    CHECK(core->inputAccepted() == kCapacity);
    CHECK(core->inputDropped() == 16 + kReserve);
    for (std::uint32_t button = 0; button < kReserve; ++button) {
        bool down = true;
        REQUIRE(core->peekPendingPress(static_cast<std::uint8_t>(button), down));
        CHECK_FALSE(down);   // the flood's press, and behind it the release that stands
    }
    core->pressButton(0, true);   // the queue's bound reached exactly: the reserve is empty and this needs it
    CHECK(core->inputAccepted() == kCapacity);
    CHECK(core->inputDropped() == 17 + kReserve);
}

TEST_CASE("a press of a byte the console has no button for drives no button",
          "[engine-graph][system-node][input-drops]") {
    // A byte outside a console's button range has to drive no bit rather than fall through onto one: a press of it
    // queued behind a release would else re-press the button that release released, a stuck button. The console
    // packs' queues, which coalesce by the wire byte, hold the same claim in their own repos.
    SECTION("Game Boy") {
        // A Game Boy cannot coalesce, so a byte past its table also has to leave the queue alone: it is taken (a press
        // the console has no bit for), it drives no key past the pad's arrays, and the two entries that stand are A's
        // press and its release.
        auto core = mgb(1);
        core->pressButton(4, true);      // A
        core->pressButton(200, true);    // past GameboyButton::Count
        core->pressButton(4, false);
        CHECK(core->inputAccepted() == 3);
        CHECK(core->inputDropped() == 0);
        CHECK(core->pendingPresses() == 2);
        bool down = true;
        REQUIRE(core->peekPendingPress(4, down));
        CHECK_FALSE(down);
    }
}

TEST_CASE("the tap is a capability a console declares", "[engine-graph][system-node][tap]") {
    // SystemBase::channelTap() is how the engine finds the tap a split routing arms
    // (docs/modular-graph-phase-c4-design.md section 5), so a core without one answers null and the engine arms
    // nothing. A console with a tap makes it the core itself, so the interface and the core's own mode accessors are
    // one mode; the Game Boy has none.
    SECTION("fixture console: one tap, modes 0 to 3") {
        auto core = tone(1);
        ChannelTap* const tap = core->channelTap();
        REQUIRE(tap != nullptr);
        CHECK(tap->exportMode() == 0);
        // An arm is a store and a mirror: nothing is sized or allocated, whichever mode it lands on, and the core's own
        // accessor and its work RAM read the one mode the interface set.
        const std::size_t streams[] = {1, 2, 3, 5};  // the layout's streams in modes 0 to 3
        for (std::uint32_t mode = 0; mode <= 3; ++mode) {
            INFO("mode " << mode);
            rp::test::beginCountingAllocations(true);
            tap->setExportMode(mode);
            const auto arm = rp::test::endCountingAllocations();
            CHECK(arm.allocations == 0);
            CHECK(arm.frees == 0);
            CHECK(tap->exportMode() == mode);
            CHECK(core->exportMode() == mode);
            CHECK(ramByte(*core, rp::consolefix::kRamLayout) == mode);
            CHECK(core->channelLayout().size() == streams[mode]);
        }
        tap->setExportMode(4);  // past the last mode: refused, the live mode stays
        CHECK(tap->exportMode() == 3);
    }
    SECTION("Game Boy") {
        auto core = mgb(1);
        CHECK(core->channelTap() == nullptr);
    }
}

TEST_CASE("a tap armed live through the engine sizes nothing on the block thread, on the fixture console",
          "[engine-graph][system-node][tap][alloc]") {
    // The engine's half of the arm: a routing change arms the tap through the plan's SyncTap trailer, which the block
    // thread runs as it adopts the new plan, between two blocks. That trailer (Engine::syncTap), the armed mode it
    // lands and the blocks after it must allocate nothing. The counted window is the queued commands the audio thread
    // drains, the arm included (C allocations too, where the build counts them); the blocks after it are counted whole.
    Engine e(kRate);
    rp::host::test::addFixture(e);
    rp::host::test::Roms roms;
    auto systems = std::vector<rp::host::test::DocSystem>{{1, rp::host::test::kFixtureType}};
    rp::host::test::withRoms(e, systems, roms);
    const auto document = [&] { return rp::host::test::graphRequest(rp::host::test::stereoDocument(systems), {1}); };
    REQUIRE(e.setGraph(document()).ok);
    auto* const core = dynamic_cast<rp::consolefix::ToneSystem*>(e.findSystem(1));
    REQUIRE(core != nullptr);
    REQUIRE(core->exportMode() == 0);
    noteOn(*core, 0, 60);  // a sounding core, so the armed blocks have streams to write
    Lanes lanes(2);
    for (int b = 0; b < 4; ++b) e.processBlock(4096, lanes.ptrs.data(), 2);

    for (const std::uint32_t mode : {1u, 3u}) {
        INFO("armed to mode " << mode);
        // The audio thread owns the next plan's adoption, so the arm is queued and the block thread runs it.
        e.setAudioThreadOwns(true);
        REQUIRE(e.setGraph(rp::host::test::rearming(document(), 1, mode)).ok);
        rp::test::beginCountingAllocations(true);
        e.drainCommands();
        const auto arm = rp::test::endCountingAllocations();
        e.setAudioThreadOwns(false);
        INFO("arm: " << arm.allocations << " allocations, " << arm.frees << " frees");
        CHECK(arm.allocations == 0);
        CHECK(arm.frees == 0);
        REQUIRE(core->exportMode() == mode);
        CHECK(core->channelLayout().size() == (mode == 1 ? 2u : 5u));
        for (const std::uint32_t frames : kRaggedBlocks) {
            std::fill_n(lanes.ptrs[0], frames, 0.0f);
            std::fill_n(lanes.ptrs[1], frames, 0.0f);
            rp::test::beginCountingAllocations(true);
            e.processBlock(frames, lanes.ptrs.data(), 2);
            const auto counted = rp::test::endCountingAllocations();
            INFO(frames << " frames: " << counted.allocations << " allocations, " << counted.frees << " frees");
            REQUIRE(counted.allocations == 0);
            REQUIRE(counted.frees == 0);
        }
        CHECK(core->exportMode() == mode);  // the blocks after the arm left it where it landed
    }
}

TEST_CASE("a node re-activation grows a Game Boy core's block buffers to the new block",
          "[engine-graph][system-node][alloc]") {
    // The template's half of the same promise: the node's activate returns early for a core it holds and reserves for
    // the plan's new maximum (Engine::setMaxBlockFrames), so the core's per-block accumulator is sized for the larger
    // block before one runs, and the block that size allows renders without growing anything on the block thread.
    NodeRig rig(kRate);
    REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, kGbDmg))).ok);
    const auto* const core = dynamic_cast<const SameBoySystem*>(rig.builtCore(1));
    REQUIRE(core != nullptr);
    CHECK(core->stereoAccum_.size() == 8192 * 2 + 16);
    Lanes small(2);
    const rp_transport t{kRate, 120.0, 0.0, 0};
    rig.host->processBlock(512, t, small.ptrs.data(), 2);
    std::string why;
    REQUIRE(rig.host->reactivate(kRate, 16384, &why));
    CHECK(core->stereoAccum_.size() == 16384 * 2 + 16);
    Lanes big(2, 16384);
    rp::test::beginCountingAllocations(true);
    rig.host->processBlock(16384, t, big.ptrs.data(), 2);
    const auto counted = rp::test::endCountingAllocations();
    INFO(counted.allocations << " allocations, " << counted.frees << " frees");
    CHECK(counted.allocations == 0);
    CHECK(counted.frees == 0);
    CHECK(core->stereoAccum_.size() == 16384 * 2 + 16);  // the big block grew nothing
}

TEST_CASE("a node sizes its core's block buffers to the plan it was built by, not the engine's default",
          "[engine-graph][system-node][alloc]") {
    // The plan's maximum reaches the core in its build request, so activation sizes the ring and the per-block
    // scratches to it: a DAW that runs 64-frame blocks does not keep the memory an 8192-frame plan would need until a
    // host grows its block. A core built outside a plan (the direct twins the rest of this file builds) keeps the
    // console's default, which is the engine's own default plan: a core and a host that both fall back agree.
    STATIC_REQUIRE(SystemBase::kDefaultBlockFrames == Engine::kDefaultMaxBlockFrames);
    SECTION("Game Boy, at a 64-frame plan") {
        NodeRig rig(kRate, 64);
        REQUIRE(rig.set(R"({"nodes":[{"id":"gb","type":"rp.sameboy.gb","settings":{)" +
                        rig.boot("rp.sameboy.gb", 1, kGbDmg) +
                        R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
                            "wires":[{"from":"gb.mix","to":"out.out.1-2"}]})").ok);
        auto* const core = dynamic_cast<SameBoySystem*>(rig.builtCore(1));
        REQUIRE(core != nullptr);
        CHECK(core->stereoAccum_.size() == std::size_t(2 * 64 + 16));
        for (const auto& channel : core->chanAccum_) CHECK(channel.size() == std::size_t(2 * 64 + 16));
    }
    SECTION("a core built outside a plan keeps the default") {
        auto gameboy = mgb(1);
        CHECK(gameboy->stereoAccum_.size() == std::size_t(2 * SameBoySystem::kDefaultBlockFrames + 16));
    }
}

namespace {

// A hash of a frame's bytes, dimensions included, as FNV-1a. The frame the core last published is what a host reads.
std::uint64_t frameHash(SystemBase& core) {
    FrameBufferTriple* fb = core.framebuffer();
    REQUIRE(fb != nullptr);
    std::vector<std::uint32_t> pixels(static_cast<std::size_t>(fb->width()) * fb->height());
    REQUIRE(fb->readInto(pixels.data(), static_cast<std::uint32_t>(pixels.size())));
    std::uint64_t hash = 1469598103934665603ull;
    const auto mix = [&hash](const void* bytes, std::size_t size) {
        const auto* p = static_cast<const std::uint8_t*>(bytes);
        for (std::size_t i = 0; i < size; ++i) {
            hash ^= p[i];
            hash *= 1099511628211ull;
        }
    };
    const std::uint32_t dims[2] = {fb->width(), fb->height()};
    mix(dims, sizeof dims);
    mix(pixels.data(), pixels.size() * sizeof(std::uint32_t));
    return hash;
}

// `blocks` real blocks on `core`, the hash of the frame the core published in each.
std::vector<std::uint64_t> frameHashes(SystemBase& core, int blocks, std::uint32_t frames = 4096) {
    std::vector<std::uint64_t> hashes;
    Lanes lanes(2, frames);
    for (int b = 0; b < blocks; ++b) {
        wholeBlock(core, frames, {lanes.ptrs[0], lanes.ptrs[1]}, false, NoInput{});
        hashes.push_back(frameHash(core));
    }
    return hashes;
}

}  // namespace

TEST_CASE("each console renders the frames it always has, bit for bit",
          "[engine-graph][system-node][video]") {
    // The video path this stage made reuse its buffers is held to the bytes it produced before the change: these are
    // the frames the Game Boy publishes over its first blocks, recorded at 903f2371 (the parent of the commit that
    // made a frame's buffers reusable) and equal after it. Parity is audio plus integer state, so without this a
    // change to a frame's plumbing would be read, not checked. The console packs' frames are held in their own repos.
    SECTION("Game Boy") {
        auto core = mgb(1);
        const std::vector<std::uint64_t> got = frameHashes(*core, 3);
        INFO("GB: " << got[0] << ", " << got[1] << ", " << got[2]);
        CHECK(got == std::vector<std::uint64_t>{8259550387572866035ull, 10074299620259861403ull,
                                               13782190143996438851ull});
    }
}
