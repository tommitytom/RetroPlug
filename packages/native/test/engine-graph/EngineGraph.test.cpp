// The engine's side of graphs TS builds (docs/modular-graph-phase-b2-design.md section 2.5, and c3-design.md sections 3
// and 5 for what a node builds from): a document's system nodes and its slots must name the same systems, the tap
// re-arm rides the swap, a refused document leaves the running plan as it was, and a system node builds its core from
// the ROM resource its settings name and gives it back at reclaim; a system node's settings carry its core's knobs
// beside the system it names (docs/modular-graph-phase-c2-design.md section 4); and Engine::setParam reaches a param of
// the running plan at the next block, a system node's gain and a console's level among them, over the RPC as TS
// calls it; and the engine's registration of both DSP packages is planned rather than assumed, by one document naming
// every `rp.dsp` type (a refused package only prints a line). Driven on a quiescent Engine, so every plan applies as it
// is published, except where a test owns the drain itself.
//
// Run via `pnpm test:plugin engine-graph`.

#include <algorithm>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <limits>
#include <memory>
#include <optional>
#include <random>
#include <string>
#include <thread>
#include <utility>
#include <vector>

#include <catch2/catch_test_macros.hpp>
#include <quickjs.h>

#include "ConsoleFixture.hpp"
#include "GraphDocs.hpp"
#include "NodeRig.hpp"
#include "TestDevices.hpp"
#include "TypedRpcServer.h"
#include "codecs/QuickJSCodec.h"
#include "graph/Packages.hpp"
#include "transport/FrameBufferTriple.hpp"
#include "transport/MidiTypes.hpp"
#include "host/HostServices.hpp"
#include "host/IdleReclaimProbe.hpp"
#include "host/engine/DspCommand.hpp"
#include "host/engine/Engine.hpp"
#include "host/engine/EngineInvoker.hpp"
#include "host/rpc/BackendRpcRegistration.hpp"
#include "host/rpc/EngineRpcService.hpp"
#include "launchpad/harness/HarnessSurfaceLink.hpp"
#include "system/SystemBuild.hpp"
#include "system/SystemNode.hpp"
#include "system/sameboy/SameBoyBackend.hpp"
#include "system/sameboy/SameBoyConfig.hpp"
#include "system/sameboy/SameBoySystem.hpp"
#include "transports/QuickJSTransport.h"

using rp::host::test::readFile;

namespace {

constexpr double kRate = 48000.0;

using rp::host::test::DocSystem;

// `systems` as a stereo document at `channels` host channels, each system's ROM put in `e` first: a node builds its
// core from the resources its settings name.
Engine::GraphRequest request(Engine& e, rp::host::test::Roms& roms, std::vector<DocSystem> systems,
                             std::uint32_t channels = 2) {
    std::vector<SystemId> slots;
    for (const DocSystem& s : systems) slots.push_back(s.id);
    rp::host::test::withRoms(e, systems, roms);
    return rp::host::test::graphRequest(rp::host::test::stereoDocument(systems, channels), slots);
}

// The same, over the perSystem shape: slot i's mix on host channels 2i and 2i + 1, so a case reads EACH system's own
// output rather than the sum of them.
Engine::GraphRequest perSystemRequest(Engine& e, rp::host::test::Roms& roms, std::vector<DocSystem> systems) {
    std::vector<SystemId> slots;
    for (const DocSystem& s : systems) slots.push_back(s.id);
    rp::host::test::withRoms(e, systems, roms);
    return rp::host::test::graphRequest(rp::host::test::perSystemDocument(systems), slots);
}

// `r`, re-arming the tap to `mode` on `id`.
Engine::GraphRequest arming(Engine::GraphRequest r, SystemId id, std::uint32_t mode) {
    r.rearmTap = true;
    r.arm = true;
    r.armId = id;
    r.armMode = mode;
    return r;
}

const char* const kGb = rp::host::test::kGbType;
const char* const kFixture = rp::host::test::kFixtureType;

}  // namespace

TEST_CASE("a document places its system nodes' cores", "[engine-graph][b2]") {
    Engine e(kRate);
    rp::host::test::Roms roms;
    // Four host channels, so the width read back is this document's, not the stereo pair of the first plan.
    const auto r = request(e, roms, {{2, kGb}, {1, kGb}}, 4);
    const auto result = e.setGraph(r);
    REQUIRE(result.ok);
    CHECK(e.systemCount() == 2);
    CHECK(e.findSystem(1) != nullptr);
    CHECK(e.findSystem(2) != nullptr);
    CHECK(e.coreLive(1));
    CHECK(e.hostWidth() == 4);
    // Rendering runs the plan: the table the tail walks is the slots'.
    std::vector<float> lanes(4 * 256);
    float* outs[4] = {&lanes[0], &lanes[256], &lanes[512], &lanes[768]};
    e.processBlock(256, outs, 4);
}

TEST_CASE("the slots and the system nodes must name the same systems", "[engine-graph][b2]") {
    Engine e(kRate);
    rp::host::test::Roms roms;
    auto systems = std::vector<DocSystem>{{1, kGb}, {2, kGb}};
    withRoms(e, systems, roms);

    auto missing = rp::host::test::graphRequest(rp::host::test::stereoDocument(systems), {1});
    auto result = e.setGraph(missing);
    CHECK_FALSE(result.ok);
    REQUIRE(result.errors.size() == 1);
    CHECK(result.errors[0].code == "slots");

    auto twice = rp::host::test::graphRequest(rp::host::test::stereoDocument({{1, kGb, systems[0].rom}}), {1, 1});
    CHECK(e.setGraph(twice).errors.at(0).code == "slots");

    auto renamed = rp::host::test::graphRequest(rp::host::test::stereoDocument({{1, kGb, systems[0].rom}}), {1});
    const auto at = renamed.document.find(R"("sys-1","type")");
    REQUIRE(at != std::string::npos);
    renamed.document.replace(at, 7, R"("gb-1")");
    CHECK(e.setGraph(renamed).errors.at(0).code == "slots");

    // A system node whose ROM resource the engine does not hold is refused on that node.
    result = e.setGraph(request(e, roms, {{9, kGb, 7}}));
    CHECK(result.errors.at(0).code == "create-failed");
    CHECK(result.errors.at(0).nodeId == "sys-9");
    CHECK(result.errors.at(0).message.find("is not a live resource") != std::string::npos);

    // Nothing was published, so nothing runs and no core was built.
    CHECK(e.systemCount() == 0);
    CHECK_FALSE(e.coreLive(1));
    CHECK(e.liveSystemCount() == 0);
}

TEST_CASE("a refused document leaves the running plan and its cores alone", "[engine-graph][b2]") {
    Engine e(kRate);
    rp::host::test::Roms roms;
    REQUIRE(e.setGraph(request(e, roms, {{1, kGb}})).ok);
    SystemBase* const running = e.findSystem(1);
    REQUIRE(running != nullptr);
    // The refused document reuses sys-1 (same ROM resource) and places two more: sys-2 builds, and sys-3 is handed a
    // file that is no Game Boy ROM (the fixture console's) under a Game Boy node, so its activation refuses the plan
    // after sys-2's core exists. The refusal's unwind is what has to leave the running plan alone.
    const std::uint32_t foreignRom = e.putResource("rom", readFile(RP_CONSOLEFIX_ROM_PATH));
    const auto refused = e.setGraph(request(e, roms, {{1, kGb}, {2, kGb}, {3, kGb, foreignRom}}));
    CHECK_FALSE(refused.ok);
    REQUIRE(refused.errors.size() == 1);
    CHECK(refused.errors[0].nodeId == "sys-3");
    CHECK(refused.errors[0].code == "activate-failed");
    CHECK(refused.errors[0].message == "the ROM is not a Game Boy ROM");
    CHECK(e.systemCount() == 1);
    CHECK(e.findSystem(1) == running);  // the plan still published is the one that was running
    CHECK(e.coreLive(1));
    CHECK_FALSE(e.coreLive(2));  // built, and destroyed as the refused plan unwound
    CHECK_FALSE(e.coreLive(3));
    CHECK(e.resourcePinCount(foreignRom) == 0);
}

TEST_CASE("the tap re-arm rides the swap: restore, then arm", "[engine-graph][b2]") {
    Engine e(kRate);
    rp::host::test::addFixture(e);
    rp::host::test::Roms roms;
    auto systems = std::vector<DocSystem>{{1, kFixture}};
    withRoms(e, systems, roms);
    auto fixtureRequest = [&](std::uint32_t channels = 2) {
        return rp::host::test::graphRequest(rp::host::test::stereoDocument(systems, channels), {1});
    };
    CHECK(e.findSystem(1) == nullptr);  // not built until a document places it
    // Read through the capability the engine itself uses, so this case's mode reads are the ones a console cannot
    // change behind the engine's back.
    const auto mode = [&e] {
        SystemBase* core = e.findSystem(1);
        REQUIRE(core != nullptr);
        ChannelTap* tap = core->channelTap();
        REQUIRE(tap != nullptr);
        return tap->exportMode();
    };

    REQUIRE(e.setGraph(arming(fixtureRequest(), 1, 1)).ok);
    CHECK(mode() == 1);

    // No re-arm: the tap is left as it is.
    REQUIRE(e.setGraph(fixtureRequest()).ok);
    CHECK(mode() == 1);

    // A re-arm with nothing to arm restores the mode the core had.
    auto restore = fixtureRequest();
    restore.rearmTap = true;
    REQUIRE(e.setGraph(restore).ok);
    CHECK(mode() == 0);

    // Channels, then a re-arm to the same mode, which restores and arms again.
    const auto armChannels = arming(fixtureRequest(), 1, 3);
    REQUIRE(e.setGraph(armChannels).ok);
    CHECK(mode() == 3);
    REQUIRE(e.setGraph(armChannels).ok);
    CHECK(mode() == 3);
    REQUIRE(e.setGraph(restore).ok);
    CHECK(mode() == 0);
}

TEST_CASE("a re-arm at a system with no tap arms nothing and the block still runs", "[engine-graph][b2]") {
    // The tap is a capability: a document can name a mode for any slot, and only a core that offers one has anything
    // to arm. A Game Boy passes the engine's validation, so this is the null check on the arm path held at the
    // Engine seam, where a missing check would reach the block thread.
    Engine e(kRate);
    rp::host::test::Roms roms;
    auto systems = std::vector<DocSystem>{{1, kGb}};
    withRoms(e, systems, roms);
    const auto document = [&] { return rp::host::test::graphRequest(rp::host::test::stereoDocument(systems), {1}); };
    REQUIRE(e.setGraph(arming(document(), 1, 1)).ok);
    SystemBase* const gb = e.findSystem(1);
    REQUIRE(gb != nullptr);
    CHECK(gb->channelTap() == nullptr);
    std::vector<float> lanes(2 * 256);
    float* outs[2] = {&lanes[0], &lanes[256]};
    e.processBlock(256, outs, 2);
    CHECK(e.faultCount() == 0);
}

TEST_CASE("a sample-rate change re-rates the running plan's cores", "[engine-graph][b2]") {
    Engine e(kRate);
    rp::host::test::Roms roms;
    REQUIRE(e.setGraph(request(e, roms, {{1, kGb}})).ok);
    const auto* raw = dynamic_cast<const SameBoySystem*>(e.findSystem(1));
    REQUIRE(raw != nullptr);
    REQUIRE(raw->sampleRate_ == kRate);
    e.setSampleRate(44100.0);
    CHECK(raw->sampleRate_ == 44100.0);
}

TEST_CASE("a core re-rated to 44.1 kHz renders what one built at 44.1 kHz renders, beside the fixture console",
          "[engine-graph][c4]") {
    // The startup order the audio design keeps (docs/modular-graph-phase-f5b-design.md section 6.6, row 28): the
    // engine is constructed and its cores are built at the DEFAULT rate, and AudioHost's prepare re-rates them once the
    // device has opened at whatever rate it obtained. That is only sound if a re-rated core is the core it would have
    // been built as, so this holds a Game Boy and the fixture console to it: one run built at 44.1 kHz and one built at
    // 48 kHz and re-rated before its first block, the same document and note, and the two streams identical sample for
    // sample. The fixture sounds from the note it is sent, so each system's own lanes carry sound and a console that
    // went silent after a re-rate cannot pass as equal to itself. A NES pack holds the same in its own repo.
    constexpr std::size_t kLane = 1024;  // one system's samples per block
    constexpr int         kOut = 4;      // the perSystem shape: slot 0 (the GB) on 0/1, slot 1 (the fixture) on 2/3
    constexpr int         kSend = 100;
    constexpr int         kBlocks = 200;
    auto renderAt = [](bool fromDefault) {
        Engine e(fromDefault ? kRate : 44100.0);
        rp::host::test::addFixture(e);
        rp::host::test::Roms roms;
        REQUIRE(e.setGraph(perSystemRequest(e, roms, {{1, kGb}, {2, kFixture}})).ok);
        if (fromDefault) e.setSampleRate(44100.0);  // AudioHost's prepare, after the device obtained 44100
        SystemBase* const fixture = e.findSystem(2);
        REQUIRE(fixture != nullptr);
        MidiEvent note;
        note.frame = 0;
        note.size = 3;
        note.data[0] = 0x90;
        note.data[1] = 60;
        note.data[2] = 100;
        std::vector<float> lanes(kOut * kLane);
        float*             outs[kOut] = {&lanes[0], &lanes[kLane], &lanes[2 * kLane], &lanes[3 * kLane]};
        std::vector<float> stream;
        for (int block = 0; block < kBlocks; ++block) {
            if (block == kSend) fixture->onMidi(&note, 1);
            std::fill(lanes.begin(), lanes.end(), 0.0f);
            e.processBlock(static_cast<std::uint32_t>(kLane), outs, kOut);
            REQUIRE(e.faultCount() == 0);
            stream.insert(stream.end(), lanes.begin(), lanes.end());
        }
        return stream;
    };
    const std::vector<float> fresh = renderAt(false);
    const std::vector<float> rerated = renderAt(true);
    REQUIRE(fresh.size() == rerated.size());
    CHECK(fresh == rerated);
    // Each system's own lanes are not silence: the mix's non-silence would let a silent fixture pass.
    const auto sounds = [](const float* from, const float* to) {
        return std::any_of(from, to, [](float v) { return v != 0.0f; });
    };
    bool gbLane = false, fixtureLane = false;
    for (std::size_t at = 0; at + kOut * kLane <= fresh.size(); at += kOut * kLane) {
        gbLane = gbLane || sounds(fresh.data() + at, fresh.data() + at + 2 * kLane);
        fixtureLane = fixtureLane || sounds(fresh.data() + at + 2 * kLane, fresh.data() + at + kOut * kLane);
    }
    CHECK(gbLane);
    CHECK(fixtureLane);
}

TEST_CASE("bad tap requests are refused", "[engine-graph][b2]") {
    Engine e(kRate);
    rp::host::test::Roms roms;
    auto systems = std::vector<DocSystem>{{1, kGb}};
    withRoms(e, systems, roms);
    const auto gbRequest = [&] { return rp::host::test::graphRequest(rp::host::test::stereoDocument(systems), {1}); };
    // 257 is mode 1 once narrowed to the command's byte.
    for (const std::uint32_t mode : {0u, 4u, 7u, 257u}) {
        const auto result = e.setGraph(arming(gbRequest(), 1, mode));
        CHECK_FALSE(result.ok);
        REQUIRE(result.errors.size() == 1);
        CHECK(result.errors[0].code == "tap");
    }
    CHECK(e.setGraph(arming(gbRequest(), 2, 1)).errors.at(0).code == "tap");  // not in the slots
    CHECK(e.systemCount() == 0);
    CHECK_FALSE(e.coreLive(1));
}

TEST_CASE("an id above INT32_MAX is read whole, one above UINT32_MAX is refused", "[engine-graph][b2]") {
    Engine e(kRate);
    rp::host::test::Roms roms;
    constexpr SystemId kHigh = 3000000000u;
    REQUIRE(e.setGraph(request(e, roms, {{kHigh, kGb}})).ok);
    CHECK(e.findSystem(kHigh) != nullptr);

    auto over = request(e, roms, {});
    over.document = R"({"nodes":[{"id":"sys-4294967296","type":"rp.sameboy.gb","settings":{"system":4294967296}}],"wires":[]})";
    CHECK(e.setGraph(over).errors.at(0).code == "slots");
}

TEST_CASE("an audio-out with no buses of its own is its default eight channels wide", "[engine-graph][b2]") {
    Engine e(kRate);
    rp::host::test::Roms roms;
    auto systems = std::vector<DocSystem>{{1, kGb}};
    withRoms(e, systems, roms);
    Engine::GraphRequest r;
    r.document = R"({"nodes":[)" + rp::host::test::docs_detail::sys(systems[0]) +
                 R"(,{"id":"out","type":"rp.host.audio-out"}],"wires":[{"from":"sys-1.mix","to":"out.out.1-2"}]})";
    r.slots = {1};
    REQUIRE(e.setGraph(r).ok);
    CHECK(e.hostWidth() == 8);
}

TEST_CASE("setGraph over the RPC layer places a system a document's node builds", "[engine-graph][b2]") {
    Engine           e(kRate);
    rp::host::test::Roms roms;
    QueuedInvoker    invoker(e);
    EngineRpcService rpc(e, invoker);
    auto systems = std::vector<DocSystem>{{5, kGb}};
    withRoms(e, systems, roms);
    RpcSetGraphRequest graph{rp::host::test::stereoDocument(systems), {5}, std::nullopt};
    const auto placed = rpc.setGraph(graph);
    CHECK(placed.ok);
    CHECK(placed.errors.empty());
    CHECK(e.findSystem(5) != nullptr);
    CHECK(e.coreLive(5));
    CHECK(e.ramSize(5) > 0);
}

TEST_CASE("an RPC button above 255 drives no button", "[engine-graph][b2]") {
    // The RPC takes a uint32 and a press queue's button is a byte, so narrowing 260 made it 4: a value the wire cannot
    // hold drove A. A value the byte cannot hold is now 0xFF, which no console's table names (SameBoy bounds a byte at
    // its button count, and a console pack's remap answers -1 for one past its own), so a malformed press drives
    // nothing on any of them. 255 is a byte the pad does not have, and drives nothing either.
    Engine           e(kRate);
    rp::host::test::Roms roms;
    QueuedInvoker    inv(e);
    EngineRpcService rpc(e, inv);
    auto systems = std::vector<DocSystem>{{5, kGb}};
    withRoms(e, systems, roms);
    RpcSetGraphRequest graph{rp::host::test::stereoDocument(systems), {5}, std::nullopt};
    REQUIRE(rpc.setGraph(graph).ok);
    auto* gb = dynamic_cast<SameBoySystem*>(e.findSystem(5));
    REQUIRE(gb != nullptr);
    CHECK(rpc.pressButton(5, 4, true));     // A, the button a narrowed 260 would have named
    CHECK(gb->pendingPresses() == 1);
    CHECK(rpc.pressButton(5, 260, false));  // not A's release: 260 is not a byte at all
    CHECK(rpc.pressButton(5, 255, false));  // nor is 255 one of the pad's
    CHECK(gb->pendingPresses() == 1);       // neither took a slot
    bool down = false;
    REQUIRE(gb->peekPendingPress(4, down));
    CHECK(down);  // A is still held
}

TEST_CASE("a render into buffers the planned graph does not write is refused", "[engine-graph][b2]") {
    // TS sets the shape a render call needs before it makes the call; the render calls only check it.
    Engine           e(kRate);
    rp::host::test::Roms roms;
    QueuedInvoker    inv(e);
    EngineRpcService svc(e, inv);
    auto systems = std::vector<DocSystem>{{1, kGb}, {2, kGb}};
    withRoms(e, systems, roms);
    REQUIRE(e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument(systems), {1, 2})).ok);
    CHECK(e.hostWidth() == 2);
    CHECK_FALSE(svc.renderAudio(10.0).empty());
    CHECK(svc.renderAudioPerSystem(10.0).empty());  // 4 lanes wanted, 2 planned
    RpcRenderBlocksRequest blocks{4, {RpcRenderBlock{256, {}, {}, std::nullopt, std::nullopt, std::nullopt}}};
    CHECK_FALSE(svc.renderBlocks(blocks).error.empty());

    REQUIRE(e.setGraph(rp::host::test::graphRequest(rp::host::test::perSystemDocument(systems), {1, 2})).ok);
    CHECK(e.hostWidth() == 4);
    CHECK(svc.renderAudioPerSystem(10.0).size() == 2);
    CHECK(svc.renderAudio(10.0).empty());
    CHECK(svc.renderBlocks(blocks).error.empty());
}

TEST_CASE("a press the harness link held before a surface node bound it is never replayed, and one staged after it is",
          "[engine-graph][launchpad]") {
    Engine                      e(kRate);
    QueuedInvoker               invoker(e);
    EngineRpcService            rpc(e, invoker);
    rp::launchpad::HarnessSurfaceLink surface;
    rp::host::test::installSurface(e, surface);  // as the test host installs it: the node binds it by name
    rpc.setControllerStaging(
        [&surface](std::span<const std::uint8_t> bytes) { return surface.queueInput(bytes); });

    // A plan with no surface node reads nothing from the harness's link, so a controller message waits there.
    Engine::GraphRequest noSurface;
    noSurface.document = R"({"nodes":[{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],"wires":[]})";
    REQUIRE(e.setGraph(noSurface).ok);
    const std::vector<std::uint8_t> press{0x90, 0x33, 100};
    const auto                      first = rpc.renderBlocks(
        RpcRenderBlocksRequest{2, {RpcRenderBlock{64, {}, {press}, std::nullopt, std::nullopt, std::nullopt}}});
    REQUIRE(first.error.empty());
    CHECK(first.midiOut.empty());

    // A plan that places the surface, its `in` going out as host MIDI where a case can read it. The stale press must
    // not appear: the node's first block after it binds the link drains what the link holds and forwards none of it.
    Engine::GraphRequest withSurface;
    withSurface.document = R"({"nodes":[{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}},
                                         {"id":"surface-in","type":"rp.launchpad.surface-in"},
                                         {"id":"midi-out","type":"rp.host.midi-out","settings":{"systems":[0]}}],
                               "wires":[{"from":"surface-in.in","to":"midi-out.in1"}]})";
    REQUIRE(e.setGraph(withSurface).ok);
    const auto stale = rpc.renderBlocks(
        RpcRenderBlocksRequest{2, {RpcRenderBlock{64, {}, {}, std::nullopt, std::nullopt, std::nullopt}}});
    REQUIRE(stale.error.empty());
    CHECK(stale.midiOut.empty());

    // The same seam the other way: a press staged by hand while the surface is bound (the node past its first block) is
    // delivered at the next block a run renders, as stageControllerIn promises. A run that started from an empty link
    // would drop it, and that is the difference from a press staged before the node bound it.
    CHECK(rpc.stageControllerIn(std::vector<std::uint8_t>{0x90, 0x36, 100}));
    const auto staged = rpc.renderBlocks(
        RpcRenderBlocksRequest{2, {RpcRenderBlock{64, {}, {}, std::nullopt, std::nullopt, std::nullopt}}});
    REQUIRE(staged.error.empty());
    REQUIRE(staged.midiOut.size() == 1);
    CHECK(staged.midiOut[0].system == 0);
    CHECK(staged.midiOut[0].frame == 0);

    // A press the run stages itself is delivered: it waits in the ring until the surface-in node drains its block.
    const std::vector<std::uint8_t> live{0x90, 0x34, 100};
    const auto                      delivered = rpc.renderBlocks(
        RpcRenderBlocksRequest{2, {RpcRenderBlock{64, {}, {live}, std::nullopt, std::nullopt, std::nullopt}}});
    REQUIRE(delivered.error.empty());
    REQUIRE(delivered.midiOut.size() == 1);
    CHECK(delivered.midiOut[0].system == 0);
    CHECK(delivered.midiOut[0].frame == 0);
    REQUIRE(delivered.midiOut[0].data.size() == live.size());
    for (std::size_t i = 0; i < live.size(); ++i)
        CHECK(std::to_integer<std::uint8_t>(delivered.midiOut[0].data[i]) == live[i]);
}

TEST_CASE("a host with no control-surface staging hook refuses controller traffic, and renders without it",
          "[engine-graph]") {
    // The staging hook is the seam the pack's harness hangs on: a host that mounts none (the plugin) has no surface to
    // press into, and both of the service's controller doors say so rather than dropping a message.
    Engine           e(kRate);
    QueuedInvoker    invoker(e);
    EngineRpcService rpc(e, invoker);
    Engine::GraphRequest req;
    req.document = R"({"nodes":[{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],"wires":[]})";
    REQUIRE(e.setGraph(req).ok);

    CHECK_FALSE(rpc.stageControllerIn(std::vector<std::uint8_t>{0x90, 0x33, 100}));
    const auto refused = rpc.renderBlocks(
        RpcRenderBlocksRequest{2, {RpcRenderBlock{64, {}, {{0x90, 0x33, 100}}, std::nullopt, std::nullopt,
                                                   std::nullopt}}});
    CHECK(refused.error.find("this host has no control surface to stage a controller message into") !=
          std::string::npos);
    CHECK(refused.lanes.empty());

    // The same run without one renders: the refusal is the controller stream's, not the host's.
    const auto rendered = rpc.renderBlocks(
        RpcRenderBlocksRequest{2, {RpcRenderBlock{64, {}, {}, std::nullopt, std::nullopt, std::nullopt}}});
    CHECK(rendered.error.empty());
    REQUIRE(rendered.lanes.size() == 2);
}

// ---- knobs (docs/modular-graph-phase-c2-design.md section 4) -----------------------------------------------------

namespace {

// A pack of one node, knobs.level, whose param `level` (-1 to 1, 0 by default) it writes to every frame of its mono
// output from the frame each change lands at.
const char* const kLevelPack = R"JS(
(function () {
  var nodes = globalThis.__rp_scriptNodes = globalThis.__rp_scriptNodes || [];
  var ports = [{ id: "out", dir: "out", kind: "audio", channels: { count: 1, layout: "mono" } }];
  var params = [{ id: "level", name: "Level", type: "float", min: -1, max: 1, default: 0 }];
  nodes[nodes.length] = {
    id: "knobs.level",
    descriptor: function () { return { id: "knobs.level", ports: ports, params: params, settings: { type: "object" } }; },
    parseSettings: function (raw) { return raw === undefined ? {} : raw; },
    layout: function () { return { ports: ports, params: params }; },
    create: function () {
      return { process: function (b) {
        var level = b.control("level"), out = b.audio("out")[0], changes = level.changes, v = level.start, k = 0;
        for (var f = 0; f < b.frames; f++) {
          while (k < changes.length && changes[k].frame <= f) v = changes[k++].value;
          out[f] = v;
        }
      } };
    },
    reshapes: false,
    faultOnThrow: false,
  };
})();
)JS";

}  // namespace

TEST_CASE("a system node's settings carry its knobs beside its system, and the engine places it",
          "[engine-graph][settings]") {
    Engine e(kRate);
    rp::host::test::addFixture(e);
    rp::host::test::Roms roms;
    auto r = request(e, roms, {{1, kGb, 0, R"("highpass":"off","serialOutCapture":"listen")"},
                         {2, kFixture, 0, R"("transpose":3)"}});
    REQUIRE(e.setGraph(r).ok);
    // Given as the nodes took their cores, before a block.
    const auto* gb = dynamic_cast<const SameBoySystem*>(e.findSystem(1));
    SystemBase* const fixture = e.findSystem(2);
    REQUIRE(gb);
    REQUIRE(fixture);
    // The fixture's work RAM holds the transpose its core applied, as byte 3.
    const auto transpose = [&] {
        const auto ram = fixture->getMemory(rp::MemoryType::Ram, rp::AccessType::ReadWrite);
        REQUIRE(ram.valid());
        return static_cast<int>(static_cast<std::int8_t>(ram.data()[3]));
    };
    CHECK(gb->config_.highpass == SameBoyHighpass::Off);
    CHECK(gb->serialOutCapture() == SerialOutCapture::Listen);
    CHECK(transpose() == 3);

    // Settings a node refuses refuse the document: the running plan keeps its knobs, and the core a new node would have
    // built is never built. The refused document names the two placed systems again (their ROM resources are unchanged,
    // so their nodes are reused) and moves a knob of sys-1's, which must not land.
    const auto refused = e.setGraph(request(e, roms, {{1, kGb, 0, R"("highpass":"removeDcOffset")"},
                                               {2, kFixture, 0, R"("transpose":3)"},
                                               {3, kGb, 0, R"("model":"cgb-c")"}}));
    CHECK_FALSE(refused.ok);
    REQUIRE(refused.errors.size() == 1);
    CHECK(refused.errors[0].code == "settings-invalid");
    CHECK(refused.errors[0].nodeId == "sys-3");
    CHECK_FALSE(e.coreLive(3));
    CHECK(e.systemCount() == 2);
    CHECK(e.findSystem(1) == static_cast<const SystemBase*>(gb));   // reused, and the same core
    CHECK(e.findSystem(2) == fixture);
    // A block runs the plan still published, whose knobs are untouched: the refused change is not among them.
    std::vector<float> left(256), right(256);
    float* outs[2] = {left.data(), right.data()};
    e.processBlock(256, outs, 2);
    CHECK(gb->config_.highpass == SameBoyHighpass::Off);
    CHECK(gb->serialOutCapture() == SerialOutCapture::Listen);
    CHECK(transpose() == 3);
}

TEST_CASE("a setting lands at the node's next prepare, after a host command sent behind its plan",
          "[engine-graph][settings]") {
    // A caller that must act on the restarted core renders a block first: a model change is only pending when a
    // quiescent writeRam follows it, so the write lands on the core the next block's prepare restarts, and the
    // restarted core never sees it. A knob applied in place leaves the write alone.
    Engine e(kRate);
    rp::host::test::Roms roms;
    auto systems = std::vector<DocSystem>{{1, kGb, 0, R"("model":"dmgB","highpass":"accurate")"}};
    withRoms(e, systems, roms);
    const auto plan = [&](const std::string& knobs) {
        systems[0].extra = knobs;
        return e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument(systems), {1}));
    };
    REQUIRE(plan(R"("model":"dmgB","highpass":"accurate")").ok);
    std::vector<float> l(256), r(256);
    float* outs[2] = {l.data(), r.data()};
    e.processBlock(256, outs, 2);
    const std::vector<std::uint8_t> written = {0xde, 0xad, 0xbe, 0xef, 0x01, 0x23, 0x45, 0x67};
    const auto ram = [&] {
        auto access = e.findSystem(1)->getMemory(rp::MemoryType::Ram, rp::AccessType::ReadWrite);
        REQUIRE(access.valid());
        return std::vector<std::uint8_t>(access.data(), access.data() + written.size());
    };
    QueuedInvoker invoker(e);
    // A highpass change is an in-place knob that restarts nothing: the write is on the core when the block starts,
    // and stays there.
    REQUIRE(plan(R"("model":"dmgB","highpass":"off")").ok);
    invoker.writeRam(1, 0, written);
    REQUIRE(ram() == written);
    e.processBlock(256, outs, 2);
    CHECK(ram() == written);
    const auto* gb = dynamic_cast<const SameBoySystem*>(e.findSystem(1));
    REQUIRE(gb);
    CHECK(gb->config_.highpass == SameBoyHighpass::Off);
    // A model change first, then the write: the write lands on the core the block's prepare replaces.
    REQUIRE(plan(R"("model":"mgb")").ok);
    invoker.writeRam(1, 0, written);
    REQUIRE(ram() == written);
    e.processBlock(256, outs, 2);
    // The restart keeps the instance (its key is the core id); the pointer is re-fetched defensively.
    const auto* restarted = dynamic_cast<const SameBoySystem*>(e.findSystem(1));
    REQUIRE(restarted);
    CHECK(restarted->config_.model == SameBoyModel::Mgb);
    CHECK(ram() != written);
}

TEST_CASE("Engine::setParam reaches a param of the running plan at the next block, clamped", "[engine-graph][settings]") {
    Engine e(kRate);
    rp::host::test::Roms roms;
    REQUIRE(e.loadScriptPack("knobs", kLevelPack).ok);
    auto systems = std::vector<DocSystem>{{1, kGb}};
    rp::host::test::withRoms(e, systems, roms);
    const rp::host::test::DocExtras extras{{rp::host::test::docNode("level", "knobs.level")},
                                           {rp::host::test::docWire("level.out", "out.out.2")}};
    // The Game Boy alone on channel 1, so channel 2 is the toy's.
    auto r = rp::host::test::graphRequest(rp::host::test::stereoDocument(systems, extras), {1});
    const auto split = r.document.find(R"({"from":"split-1.out2","to":"out.out.2"})");
    REQUIRE(split != std::string::npos);
    r.document.erase(split, std::string(R"({"from":"split-1.out2","to":"out.out.2"},)").size());
    REQUIRE(e.setGraph(r).ok);
    std::vector<float> l(256), right(256);
    const auto block = [&] {
        float* outs[2] = {l.data(), right.data()};
        e.processBlock(256, outs, 2);
        return std::pair{right.front(), right.back()};
    };
    CHECK(block() == std::pair{0.0f, 0.0f});

    // Refused: a node or a param the plan does not have, and a NaN.
    CHECK_FALSE(e.setParam("nope", "level", 0.5));
    CHECK_FALSE(e.setParam("level", "nope", 0.5));
    CHECK_FALSE(e.setParam("level", "level", std::numeric_limits<double>::quiet_NaN()));
    CHECK_FALSE(e.setParam("sys-1", "volume", 0.0));
    CHECK(block() == std::pair{0.0f, 0.0f});

    CHECK(e.setParam("level", "level", 0.5));
    CHECK(block() == std::pair{0.5f, 0.5f});  // from the first frame of the next block
    CHECK(e.setParam("level", "level", 5.0));  // clamped to the param's range
    CHECK(block() == std::pair{1.0f, 1.0f});
    CHECK(e.setParam("level", "level", -3.0));
    CHECK(block() == std::pair{-1.0f, -1.0f});
    CHECK(block() == std::pair{-1.0f, -1.0f});  // and held

    // A published document carrying the node again keeps the value it holds.
    REQUIRE(e.setGraph(r).ok);
    CHECK(block() == std::pair{-1.0f, -1.0f});
}

TEST_CASE("Engine::setParam sets a system node's gain and a console's level at the next block, clamped",
          "[engine-graph][settings][params]") {
    Engine e(kRate);
    rp::host::test::addFixture(e);
    rp::host::test::Roms roms;
    auto systems = std::vector<DocSystem>{{1, kGb}, {2, kFixture}};
    withRoms(e, systems, roms);
    REQUIRE(e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument(systems), {1, 2})).ok);
    const auto* gb = dynamic_cast<const SameBoySystem*>(e.findSystem(1));
    auto* const fixture = dynamic_cast<rp::consolefix::ToneSystem*>(e.findSystem(2));
    REQUIRE(gb);
    REQUIRE(fixture);
    // The level the fixture's core applied is its work RAM's byte 4.
    const auto level = [&] {
        const auto ram = fixture->getMemory(rp::MemoryType::Ram, rp::AccessType::ReadWrite);
        REQUIRE(ram.valid());
        return static_cast<int>(ram.data()[4]);
    };
    std::vector<float> l(256), r(256);
    const auto block = [&] {
        float* outs[2] = {l.data(), r.data()};
        e.processBlock(256, outs, 2);
    };
    block();
    CHECK(gb->config_.gainDb == 0.0f);
    CHECK(level() == 100);
    CHECK(e.setParam("sys-1", "gain", -6.0));
    CHECK(e.setParam("sys-2", "level", 40.0));
    CHECK(e.setParam("sys-2", "gain", 30.0));  // clamped to +12
    CHECK(gb->config_.gainDb == 0.0f);         // at the next block, not before
    block();
    CHECK(gb->config_.gainDb == -6.0f);
    CHECK(level() == 40);
    CHECK(fixture->gainDb() == 12.0f);
    CHECK_FALSE(e.setParam("sys-1", "level", 40.0));  // a console's alone: a Game Boy has none
    // A document carrying a value moves it; one dropping the param keeps the live value.
    systems[0].params = R"("gain":-20)";
    REQUIRE(e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument(systems), {1, 2})).ok);
    block();
    CHECK(gb->config_.gainDb == -20.0f);
    systems[0].params.clear();
    REQUIRE(e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument(systems), {1, 2})).ok);
    block();
    CHECK(gb->config_.gainDb == -20.0f);
    CHECK(level() == 40);
}

TEST_CASE("setParam over the RPC layer takes the node, the param and the value as realBackend sends them", "[engine-graph][params]") {
    struct Js {
        JSRuntime* rt  = JS_NewRuntime();
        JSContext* ctx = JS_NewContext(rt);
        ~Js() {
            JS_FreeContext(ctx);
            JS_FreeRuntime(rt);
        }
    } js;  // first, so it outlives the server holding its context

    Engine           e(kRate);
    rp::host::test::addFixture(e);
    rp::host::test::Roms roms;
    QueuedInvoker    invoker(e);
    EngineRpcService rpc(e, invoker);
    rpcpp::QuickJSTransport                                   transport(js.ctx, [](JSContext*, JSValue) {});
    rpcpp::TypedRpcServer<rpcpp::Empty, rpcpp::QuickJSCodec> server(transport, rpcpp::QuickJSCodec{js.ctx});
    registerEmulatorRpc(server, rpc);
    REQUIRE(e.setGraph(request(e, roms, {{1, kGb}, {2, kFixture}})).ok);

    // The call createEmulatorClient makes: true when the engine took it.
    const auto setParam = [&](const std::string& params) {
        const std::string src = "({jsonrpc: '2.0', id: 1, method: 'setParam', params: [" + params + "]})";
        JSValue message = JS_Eval(js.ctx, src.c_str(), src.size(), "<setParam>", JS_EVAL_TYPE_GLOBAL);
        std::optional<rpcpp::QuickJSOut> reply;
        if (!JS_IsException(message)) reply = server.processMessage(message);
        JS_FreeValue(js.ctx, message);
        if (!reply) return false;
        JSValue answer = reply->materialize(js.ctx);
        JSValue result = JS_GetPropertyStr(js.ctx, answer, "result");
        const bool accepted = JS_IsBool(result) && JS_ToBool(js.ctx, result);
        JS_FreeValue(js.ctx, result);
        JS_FreeValue(js.ctx, answer);
        return accepted;
    };
    CHECK(setParam("'sys-1', 'gain', -6.5"));
    // An integer: a whole-percent param, decoded to the double the engine takes rather than refused.
    CHECK(setParam("'sys-2', 'level', 40"));
    CHECK_FALSE(setParam("'sys-1', 'nope', 0"));
    CHECK_FALSE(setParam("'sys-9', 'gain', 0"));
    std::vector<float> l(256), r(256);
    float* outs[2] = {l.data(), r.data()};
    e.processBlock(256, outs, 2);
    const auto* gb = dynamic_cast<const SameBoySystem*>(e.findSystem(1));
    SystemBase* const fixture = e.findSystem(2);
    REQUIRE(gb);
    REQUIRE(fixture);
    CHECK(gb->config_.gainDb == -6.5f);
    const auto ram = fixture->getMemory(rp::MemoryType::Ram, rp::AccessType::ReadWrite);
    REQUIRE(ram.valid());
    CHECK(ram.data()[4] == 40);  // the level, as the core applied it
}

TEST_CASE("putResource and releaseResource over the RPC layer", "[engine-graph][resource]") {
    // The two calls createEmulatorClient makes for a resource (docs/modular-graph-phase-c3-design.md section 4): the
    // answer realBackend turns into {id} or {error}, and the drop. Driven through the QuickJS codec, because the
    // optional fields are the wire shape: `id` a number when a resource was created, `error` a string when none was.
    struct Js {
        JSRuntime* rt  = JS_NewRuntime();
        JSContext* ctx = JS_NewContext(rt);
        ~Js() {
            JS_FreeContext(ctx);
            JS_FreeRuntime(rt);
        }
    } js;  // first, so it outlives the server holding its context

    Engine           e(kRate);
    QueuedInvoker    invoker(e);
    EngineRpcService rpc(e, invoker);
    rpcpp::QuickJSTransport                                   transport(js.ctx, [](JSContext*, JSValue) {});
    rpcpp::TypedRpcServer<rpcpp::Empty, rpcpp::QuickJSCodec> server(transport, rpcpp::QuickJSCodec{js.ctx});
    registerEmulatorRpc(server, rpc);

    // One call, answering its `result` (owned by the caller).
    const auto call = [&](const char* method, const std::string& params) -> JSValue {
        const std::string src =
            std::string("({jsonrpc: '2.0', id: 1, method: '") + method + "', params: [" + params + "]})";
        JSValue message = JS_Eval(js.ctx, src.c_str(), src.size(), "<rpc>", JS_EVAL_TYPE_GLOBAL);
        if (JS_IsException(message)) {
            JS_FreeValue(js.ctx, message);
            return JS_UNDEFINED;
        }
        std::optional<rpcpp::QuickJSOut> reply = server.processMessage(message);
        JS_FreeValue(js.ctx, message);
        if (!reply) return JS_UNDEFINED;
        JSValue answer = reply->materialize(js.ctx);
        JSValue result = JS_GetPropertyStr(js.ctx, answer, "result");
        JS_FreeValue(js.ctx, answer);
        return result;
    };
    struct Answer {
        std::uint32_t id = 0;  // 0: absent
        std::string   error;   // empty: absent
    };
    const auto put = [&](const std::string& params) {
        Answer a;
        JSValue result = call("putResource", params);
        JSValue id = JS_GetPropertyStr(js.ctx, result, "id");
        if (JS_IsNumber(id)) {
            double value = 0.0;
            JS_ToFloat64(js.ctx, &value, id);
            a.id = static_cast<std::uint32_t>(value);
        }
        JS_FreeValue(js.ctx, id);
        JSValue error = JS_GetPropertyStr(js.ctx, result, "error");
        if (JS_IsString(error)) {
            if (const char* text = JS_ToCString(js.ctx, error)) {
                a.error = text;
                JS_FreeCString(js.ctx, text);
            }
        }
        JS_FreeValue(js.ctx, error);
        JS_FreeValue(js.ctx, result);
        return a;
    };

    // The bytes themselves: an immutable resource of the type the spec gave, owned and pinned by nobody yet.
    const Answer byBytes = put("{type: 'rom', bytes: new Uint8Array([1, 2, 3, 4])}");
    REQUIRE(byBytes.error.empty());
    CHECK(byBytes.id != 0);
    const rp_resource* bytesRom = e.resource(byBytes.id);
    REQUIRE(bytesRom);
    CHECK(std::string(bytesRom->type) == "rom");
    const auto* payload = static_cast<const rp_bytes*>(bytesRom->payload);
    REQUIRE(payload);
    CHECK(payload->size == 4);
    CHECK(payload->data[2] == 3);
    CHECK(e.resourcePinCount(byBytes.id) == 0);

    // A path: native reads the file, so a battery or a 32 MB ROM never crosses the bridge. The file is opaque bytes to
    // the engine: the fixture console's battery ROM is one the tree already carries.
    const std::string batteryPath = std::string(RP_CONSOLEFIX_ROMS_DIR) + "/tone-battery.rpfix";
    const Answer byPath = put(std::string("{type: 'sram', path: '") + batteryPath + "'}");
    REQUIRE(byPath.error.empty());
    const rp_resource* sram = e.resource(byPath.id);
    REQUIRE(sram);
    CHECK(std::string(sram->type) == "sram");
    CHECK(static_cast<const rp_bytes*>(sram->payload)->size == std::filesystem::file_size(batteryPath));

    // An embedded ROM, by its marker: the product's table holds the bytes the mgb package's manifest embeds, so the
    // resource a document's `embedded: "mgb"` makes is the ROM's file, byte for byte.
    const Answer byMarker = put("{type: 'rom', embedded: 'mgb'}");
    REQUIRE(byMarker.error.empty());
    REQUIRE(e.resource(byMarker.id));
    const auto* markerPayload = static_cast<const rp_bytes*>(e.resource(byMarker.id)->payload);
    REQUIRE(markerPayload);
    const std::vector<std::uint8_t> mgbFile = readFile(RP_MGB_ROM_PATH);
    REQUIRE(markerPayload->size == mgbFile.size());
    CHECK(std::equal(mgbFile.begin(), mgbFile.end(), markerPayload->data));

    // Every refusal answers `error` and creates nothing: a type no node reads, a file that is not there, a marker the
    // binary does not carry, and a spec with no source or two.
    for (const auto& refused : {
             put("{type: 'kit', bytes: new Uint8Array([1])}"),
             put("{type: 'sram', path: '/nonexistent/rp-resource.sav'}"),
             put("{type: 'rom', embedded: 'nope'}"),
             put("{type: 'rom'}"),
             put("{type: 'rom', bytes: new Uint8Array([1]), embedded: 'mgb'}"),
             put("{type: 'rom', bytes: new Uint8Array(0)}"),
         }) {
        CHECK(refused.id == 0);
        CHECK_FALSE(refused.error.empty());
    }
    // An empty byte block is a resource for a seed (a blank battery), but never for a rom. Its payload carries a valid
    // data pointer at size 0: a node forms its vector from (data, data + size), which is undefined on a null pointer.
    const Answer blank = put("{type: 'sram', bytes: new Uint8Array(0)}");
    REQUIRE(blank.error.empty());
    const auto* blankPayload = static_cast<const rp_bytes*>(e.resource(blank.id)->payload);
    REQUIRE(blankPayload);
    CHECK(blankPayload->size == 0);
    CHECK(blankPayload->data != nullptr);
    // A file that opens and is empty is such a resource too: a zero-byte `.sav` beside a ROM is a fresh cartridge.
    // Only a file that cannot be opened is refused, and a zero-byte ROM with it.
    const std::string emptyPath =
        (std::filesystem::temp_directory_path() / "rp-empty-resource.sav").generic_string();
    std::ofstream(emptyPath, std::ios::binary).close();
    const Answer emptySeed = put(std::string("{type: 'sram', path: '") + emptyPath + "'}");
    REQUIRE(emptySeed.error.empty());
    const auto* emptySeedPayload = static_cast<const rp_bytes*>(e.resource(emptySeed.id)->payload);
    REQUIRE(emptySeedPayload);
    CHECK(emptySeedPayload->size == 0);
    CHECK(emptySeedPayload->data != nullptr);
    CHECK(put(std::string("{type: 'rom', path: '") + emptyPath + "'}").error ==
          "a rom resource cannot be empty: a zero-length ROM cannot boot");
    std::filesystem::remove(emptyPath);
    CHECK(put("{type: 'kit', bytes: new Uint8Array([1])}").error.find("\"rom\", \"sram\" or \"state\"") !=
          std::string::npos);
    // A caller-supplied path and marker are quoted the way the graph layer quotes a settings field, so a name carrying
    // a quote cannot forge or break the diagnostic a caller logs or parses.
    CHECK(put(R"({type: 'sram', path: '/nonexistent/a"b.sav'})").error ==
          R"(could not read "/nonexistent/a\"b.sav": the file is absent or unreadable)");
    CHECK(put("{type: 'rom', embedded: 'nope'}").error == R"("nope" is not an embedded ROM)");
    CHECK(put(R"({type: 'rom', embedded: 'mg"b'})").error == R"("mg\"b" is not an embedded ROM)");
    CHECK(e.resource(byBytes.id) != nullptr);  // the refusals left what was there alone

    // A directory opens and cannot be read: the read is what fails, which the RPC answers as an unreadable file
    // rather than throwing out of the call or answering an empty payload. The seed is the one that matters: a blank
    // battery read off a path that would not read is a save the core overwrites. Matched by its tail, as the path in
    // the head is quoted.
    const std::string tempDir = std::filesystem::temp_directory_path().generic_string();
    for (const char* type : {"rom", "sram"}) {
        const Answer aDirectory = put(std::string("{type: '") + type + "', path: '" + tempDir + "'}");
        CHECK(aDirectory.id == 0);
        CHECK(aDirectory.error.find("the file is absent or unreadable") != std::string::npos);
    }

    // The owner's drop: idempotent, answered as a boolean, and the id stays dead.
    const auto release = [&](std::uint32_t id) {
        JSValue result = call("releaseResource", std::to_string(id));
        const bool dropped = JS_IsBool(result) && JS_ToBool(js.ctx, result);
        JS_FreeValue(js.ctx, result);
        return dropped;
    };
    CHECK(release(byBytes.id));
    CHECK_FALSE(release(byBytes.id));
    CHECK(e.resource(byBytes.id) == nullptr);
    CHECK_FALSE(release(9999));
    // Something the running plan pins would stay alive here instead; nothing pins these, so a drop frees them.
    CHECK(release(byMarker.id));
    const Answer later = put("{type: 'rom', bytes: new Uint8Array([9])}");
    REQUIRE(later.error.empty());
    CHECK(later.id > byMarker.id);  // ids are never reused
}

// ---- a system node builds its core from its settings (docs/modular-graph-phase-c3-design.md sections 3 and 5) -------

namespace {

// A stereo document placing one system node that builds its own core: sys-<id> names `system` and its ROM resource,
// with whatever construct-time settings or params the case adds.
std::string builtDoc(SystemId id, const char* type, std::uint32_t rom, const std::string& extra = "",
                     const std::string& params = "") {
    const std::string node = "sys-" + std::to_string(id);
    const std::string settings = R"({"system":)" + std::to_string(id) + R"(,"rom":"res:)" + std::to_string(rom) + "\"" +
                                 (extra.empty() ? "" : "," + extra) + "}";
    return R"({"nodes":[{"id":")" + node + R"(","type":")" + type + R"(","settings":)" + settings +
           (params.empty() ? "" : R"(,"params":)" + params) +
           R"(},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
                "wires":[{"from":")" + node + R"(.mix","to":"out.out.1-2"}]})";
}

Engine::GraphRequest builtRequest(std::string document, std::vector<SystemId> slots) {
    return rp::host::test::graphRequest(std::move(document), std::move(slots));
}

// The one reason a refusal gives, as "node: code: message".
std::string refusal(const Engine::GraphResult& r) {
    if (r.ok || r.errors.size() != 1) return r.ok ? "ok" : std::to_string(r.errors.size()) + " errors";
    const auto& e = r.errors.front();
    return e.nodeId + ": " + e.code + ": " + e.message;
}

// A core that publishes nothing: claiming a snapshot slot for one costs no boot, so 64 of them can fill the pool.
class EmptyCore final : public SystemBase {
public:
    explicit EmptyCore(SystemId id) : SystemBase(id) {}
    void onActivate(double) override {}
    void onSampleRateChanged(double) override {}
};

// A console package the test owns (docs/modular-graph-phase-f2-design.md section 8): a type that declares category
// "system", on the system package's SystemNode template, over a stub core and a build function of its own. Nothing in
// the engine names it; what places it is the descriptor, and what builds its core is the function its own request
// carries.

// What that console's build function reads from the request: the node's `tag` knob, so a case can hold that the config
// its settings made reached its own build.
struct FixtureConfig {
    int tag = 0;
};

// The stub core: silence, and one stereo stream. The node zeroes the lanes before finishBlock, so this writes nothing,
// and counts what it was asked so a case can hold that its triad ran.
class StubCore final : public SystemBase {
public:
    StubCore(SystemId id, int tag) : SystemBase(id), tag_(tag) { ++live; }
    ~StubCore() override { --live; }

    void onActivate(double) override { activated_ = true; }
    void onSampleRateChanged(double) override {}
    void channelLayoutInto(rp::Sink<ChannelStream> out) const override { out(ChannelStream{"Mix", true}); }
    void finishBlock(const AudioBlockInfo&, float* const*, std::size_t) override { ++blocks_; }

    int  tag() const { return tag_; }
    bool activated() const { return activated_; }
    int  blocks() const { return blocks_; }

    // How many stub cores exist: a case holds that the host destroyed the one it built when its plan went.
    static inline int live = 0;

private:
    int  tag_;
    bool activated_ = false;
    int  blocks_ = 0;
};

// The console's build: what every console's does, in a few lines. It reads its config, builds the core from it and
// activates the core at the plan's rate, so the host gets the core exactly as an activated one is (SystemBuild.hpp).
std::unique_ptr<SystemBase> buildFixtureCore(SystemId id, const SystemBuildRequest& request, double sampleRate,
                                             rp_error*) {
    const auto* cfg = static_cast<const FixtureConfig*>(request.config);
    auto core = std::make_unique<StubCore>(id, cfg ? cfg->tag : -1);
    core->onActivate(sampleRate);
    return core;
}

// The fixture console's settings: the shared fields a system node has, and the console's one construct-time knob.
struct FixtureSettings {
    std::uint64_t              system = 0;
    rp::resource_ref<"rom">    rom;
    rp::resource_ref<"sram">   sram;
    rp::resource_ref<"state">  state;
    std::optional<std::string> romName;
    std::optional<int>         tag;

    struct Key {
        std::uint64_t              system = 0;
        std::optional<std::string> romName;
        std::optional<int>         tag;
        bool operator==(const Key&) const = default;
    };
    Key key() const { return {system, romName, tag}; }

    struct Applied {};
    Applied liveKnobs() const { return {}; }
};

struct FixturePorts {
    struct {
        rp::bytes_in  serialIn;
        rp::events_in midi;
        rp::bytes_in  bytes;
        rp::events_in buttons;
    } inputs;
    struct { rp::audio_out<rp::stereo> mix; } outputs;
    struct { rp::host::GainParam gain; } params;
};

// One node type per build function the package offers: the console's, and one that names none, which is the request the
// host refuses before a build.
template <SystemBuildFn Build>
struct FixtureConsole : rp::host::SystemNode<FixtureConsole<Build>, StubCore, FixtureSettings>, FixturePorts {
    static constexpr const char* id = Build ? "rp.test.fixture-console" : "rp.test.fixture-console-no-build";
    static constexpr const char* name = Build ? "Fixture console" : "Fixture console with no build";
    static constexpr const char* category = "system";
    static constexpr SystemBuildFn kBuild = Build;

    // The console has one stream: the mix, as lanes 0 and 1.
    std::size_t lanes(const rp::Block& b, std::array<float*, 2 * rp::host::kMaxOutputs>& out) const {
        out[0] = b.output(0).u.audio.channels[0];
        out[1] = b.output(0).u.audio.channels[1];
        return 2;
    }
    static FixtureConfig config(const FixtureSettings& s) { return FixtureConfig{s.tag.value_or(0)}; }
};

// A node type that declares category "system" and builds nothing. The category is the promise the engine trusts (it
// recognizes a system node by it and reads its core back from the plan's slot), so a type that never calls
// rp.host.systems/3 is the promise broken, and the engine refuses the document rather than publish a plan whose slot for
// it is null.
struct NoCorePorts {
    struct {} inputs;
    struct { rp::audio_out<rp::stereo> mix; } outputs;
    struct {} params;
};

struct FixtureConsoleWithoutCore : NoCorePorts {
    struct Settings { std::uint64_t system = 0; };

    static constexpr const char* id = "rp.test.fixture-console-no-core";
    static constexpr const char* name = "Fixture console that builds nothing";
    static constexpr const char* category = "system";
    static constexpr const char* version = "1.0.0";

    void process(const rp::Block&) noexcept {}
};

// A node type that builds a core but declares no category: a third party's own node, written without SystemNode<> (whose
// compile-time check refuses the omission). The engine recognizes a system node by the category its descriptor declares,
// so a core built by a type that omits it has no slot in the plan's table: the engine refuses such a document, naming
// the type, rather than publish a plan whose table cannot reach the core the node built.
struct FixtureConsoleWithoutCategory : NoCorePorts {
    struct Settings { std::uint64_t system = 0; };

    static constexpr const char* id = "rp.test.fixture-console-no-category";
    static constexpr const char* name = "Fixture console with no category";
    static constexpr const char* version = "1.0.0";
    static constexpr SystemBuildFn kBuild = buildFixtureCore;

    const rp::host::HostSystems* systems = nullptr;
    std::uint64_t                system = 0;

    void bind_host(const rp_host* h) noexcept {
        systems = static_cast<const rp::host::HostSystems*>(h->get_interface(h, RP_HOST_SYSTEMS_INTERFACE));
    }
    void on_settings(const Settings& s) noexcept { system = s.system; }
    void activate(double, std::uint32_t) {
        SystemBuildRequest request;
        request.build = kBuild;
        request.nodeType = id;
        rp_error err{};
        if (!systems->build(systems->ctx, system, &request, &err))
            throw std::runtime_error(err.message[0] ? std::string(err.message) : std::string("the core did not build"));
    }
    void process(const rp::Block&) noexcept {}
};

const rp_package* fixtureConsolePackage() {
    static const rp_node_type* const kTypes[] = {rp::node_type<FixtureConsole<buildFixtureCore>>(),
                                                 rp::node_type<FixtureConsole<nullptr>>(),
                                                 rp::node_type<FixtureConsoleWithoutCore>(),
                                                 rp::node_type<FixtureConsoleWithoutCategory>()};
    static const rp_package kPackage{RP_ABI_VERSION, R"({"id":"rp.test.fixture","version":"1.0.0"})",
                                     static_cast<std::uint32_t>(std::size(kTypes)), kTypes};
    return &kPackage;
}

// A core whose savestate is `size` bytes, changed at every capture: all a snapshot claim sizes from and a publish
// copies, with no emulation and nothing else in it, so two threads driving the registry meet only where it has them
// meet.
class StateCore final : public SystemBase {
public:
    StateCore(SystemId id, std::size_t size) : SystemBase(id), state_(size, 0) {}
    void onActivate(double) override {}
    void onSampleRateChanged(double) override {}
    void saveStateInto(rp::ByteSink out) const override { out(state_.data(), state_.size()); }

protected:
    std::size_t stateSnapshotSize() const override { return state_.size(); }
    bool captureStateSnapshot(std::vector<std::uint8_t>& dst) override {
        ++state_[0];
        dst.assign(state_.begin(), state_.end());
        return true;
    }

private:
    std::vector<std::uint8_t> state_;
};

}  // namespace

TEST_CASE("a system node builds its core from its system and ROM resource, and gives it all back at reclaim",
          "[engine-graph][b2][systems]") {
    Engine e(kRate);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    CHECK(e.setGraph(builtRequest(builtDoc(1, rp::host::test::kGbType, rom), {1})).ok);
    CHECK(e.findSystem(1) != nullptr);
    CHECK(dynamic_cast<SameBoySystem*>(e.findSystem(1)) != nullptr);
    CHECK(e.coreLive(1));
    CHECK(e.liveSystemCount() == 1);
    CHECK(e.registry().liveCount() == 1);
    CHECK(e.resourcePinCount(rom) == 1);  // the node's instance
    CHECK(e.ramSize(1) > 0);              // its snapshot slot is claimed and seeded by the build

    std::vector<float> lanes(2 * 256, 0.0f);
    float* outs[2] = {&lanes[0], &lanes[256]};
    e.processBlock(256, outs, 2);

    // The empty document takes it out: the plan it ran in is reclaimed, and with it the core, its slot and its pins.
    REQUIRE(e.setGraph(builtRequest(rp::host::test::stereoDocument({}), {})).ok);
    e.reclaim();
    CHECK_FALSE(e.coreLive(1));
    CHECK(e.liveSystemCount() == 0);
    CHECK(e.registry().liveCount() == 0);
    CHECK(e.resourcePinCount(rom) == 0);
}

TEST_CASE("a request that names no build function is refused with its own reason, claiming nothing",
          "[engine-graph][b2][systems]") {
    // The host builds what the request names, and a request that names no build function names no console: refused
    // before the build, so the refusal costs no snapshot slot, no live id and no core
    // (docs/modular-graph-phase-f2-design.md section 3). The fixture package's second type carries no build function,
    // which is the one way a request reaches the host without one: only a node's activation calls buildSystem.
    Engine e(kRate);
    REQUIRE(e.addNodePackage(fixtureConsolePackage()));
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, rp::host::test::kGbType, rom), {1})).ok);
    SystemBase* running = e.findSystem(1);
    REQUIRE(running != nullptr);
    const std::size_t cores = e.liveSystemCount(), slots = e.registry().liveCount();

    const auto r = e.setGraph(builtRequest(builtDoc(2, "rp.test.fixture-console-no-build", rom), {2}));
    CHECK(refusal(r) == "sys-2: activate-failed: the request names no build function (rp.host.systems/3)");
    CHECK_FALSE(e.coreLive(2));
    CHECK(e.findSystem(1) == running);
    CHECK(e.liveSystemCount() == cores);
    CHECK(e.registry().liveCount() == slots);
    CHECK(e.resourcePinCount(rom) == 1);  // the running plan's own node still holds it
}

TEST_CASE("a console package the engine has never heard of plans, builds, runs and frees its core",
          "[engine-graph][b2][systems]") {
    // The category is the whole of what the engine knows about a system node (docs/modular-graph-phase-f2-design.md
    // section 3): the fixture package is placed through the harness seam, its document names sys-<id> like any other
    // system node, and the engine builds, slots, runs and frees the core with no engine edit naming the console.
    Engine e(kRate);
    REQUIRE(e.addNodePackage(fixtureConsolePackage()));
    REQUIRE(StubCore::live == 0);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, "rp.test.fixture-console", rom, R"("tag":7)"), {1})).ok);

    auto* core = dynamic_cast<StubCore*>(e.findSystem(1));
    REQUIRE(core != nullptr);
    CHECK(core->tag() == 7);     // the config its settings made reached its own build function
    CHECK(core->activated());    // and the build activated it, as the contract says
    CHECK(StubCore::live == 1);
    CHECK(e.coreLive(1));
    CHECK(e.registry().liveCount() == 1);

    // A block runs it: the node's triad and finish reach the stub, and the lanes come back zeroed.
    std::vector<float> lanes(2 * 256, 1.0f);
    float* outs[2] = {&lanes[0], &lanes[256]};
    e.processBlock(256, outs, 2);
    CHECK(core->blocks() == 1);
    CHECK(std::all_of(lanes.begin(), lanes.end(), [](float f) { return f == 0.0f; }));

    // The reclaim frees it through the contract: the plan it ran in went with the empty document.
    REQUIRE(e.setGraph(builtRequest(rp::host::test::stereoDocument({}), {})).ok);
    e.reclaim();
    CHECK_FALSE(e.coreLive(1));
    CHECK(e.liveSystemCount() == 0);
    CHECK(e.registry().liveCount() == 0);
    CHECK(StubCore::live == 0);
    CHECK(e.resourcePinCount(rom) == 0);
}

TEST_CASE("a type that declares category \"system\" and builds no core refuses the document, publishing nothing",
          "[engine-graph][b2][systems]") {
    // The promise the category signs (docs/modular-graph-phase-f2-design.md section 3): a system node builds its core
    // through rp.host.systems/3 in its first activation, and the plan's slot for it is what the audio thread reads. A
    // document that places a type which builds nothing is refused before the plan is published, unwinding what its
    // nodes' activations built, and the plan already running is untouched. The document places a fixture console beside
    // the broken type, so the sibling's core, slot and pin are what the refusal has to give back: a single no-core node
    // would prove only that nothing was built.
    Engine e(kRate);
    REQUIRE(e.addNodePackage(fixtureConsolePackage()));
    REQUIRE(StubCore::live == 0);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, rp::host::test::kGbType, rom), {1})).ok);
    SystemBase* running = e.findSystem(1);
    REQUIRE(running != nullptr);
    const std::size_t cores = e.liveSystemCount(), slots = e.registry().liveCount();

    const std::string res = "res:" + std::to_string(rom);
    const std::string document =
        R"({"nodes":[{"id":"sys-2","type":"rp.test.fixture-console","settings":{"system":2,"rom":")" + res +
        R"("}},{"id":"sys-3","type":"rp.test.fixture-console-no-core","settings":{"system":3,"rom":")" + res +
        R"("}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
           "wires":[{"from":"sys-2.mix","to":"out.out.1-2"}]})";
    const auto r = e.setGraph(builtRequest(document, {2, 3}));
    CHECK(refusal(r) == "sys-3: no-core: declares category \"system\" and built no core: a system node builds its "
                        "core through rp.host.systems/3 in its first activation");
    // The sibling built, and the refusal unwound it: no core, no slot, no pin of its own.
    CHECK_FALSE(e.coreLive(2));
    CHECK(StubCore::live == 0);
    CHECK_FALSE(e.coreLive(3));
    CHECK(e.findSystem(1) == running);       // nothing of the refused plan was published
    CHECK(e.liveSystemCount() == cores);
    CHECK(e.registry().liveCount() == slots);  // nor did either node keep a snapshot slot
    CHECK(e.resourcePinCount(rom) == 1);       // the running plan's node still holds its ROM

    // The running plan runs a block, as it did.
    std::vector<float> lanes(2 * 256, 0.0f);
    float* outs[2] = {&lanes[0], &lanes[256]};
    e.processBlock(256, outs, 2);
}

TEST_CASE("a type that builds a core but declares no category is refused, naming the type",
          "[engine-graph][b2][systems]") {
    // The category is the promise the engine reads a system node by (docs/modular-graph-phase-f2-design.md section 3):
    // a type that builds through rp.host.systems/3 without declaring it builds a core that no slot of the plan's table
    // names. The SystemNode template refuses the omission at compile time; a third party's own node can still make it,
    // which is what this case drives. Refused at the activation that built the core, naming the type, with what the
    // build claimed given back: the plan already running is untouched.
    Engine e(kRate);
    REQUIRE(e.addNodePackage(fixtureConsolePackage()));
    REQUIRE(StubCore::live == 0);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, rp::host::test::kGbType, rom), {1})).ok);
    SystemBase* running = e.findSystem(1);
    REQUIRE(running != nullptr);
    const std::size_t cores = e.liveSystemCount(), slots = e.registry().liveCount();

    const std::string document =
        R"({"nodes":[{"id":"console","type":"rp.test.fixture-console-no-category",)"
        R"("settings":{"system":2}}],"wires":[]})";
    const auto r = e.setGraph(builtRequest(document, {}));
    CHECK(refusal(r) == "console: activate-failed: node type \"rp.test.fixture-console-no-category\" builds a core "
                        "but its descriptor does not declare category \"system\"");
    // The core the build made, the slot it claimed and the live id it took are given back.
    CHECK_FALSE(e.coreLive(2));
    CHECK(StubCore::live == 0);
    CHECK(e.findSystem(1) == running);
    CHECK(e.liveSystemCount() == cores);
    CHECK(e.registry().liveCount() == slots);
    CHECK(e.resourcePinCount(rom) == 1);  // the running plan's own node still holds it

    std::vector<float> lanes(2 * 256, 0.0f);
    float* outs[2] = {&lanes[0], &lanes[256]};
    e.processBlock(256, outs, 2);
}

TEST_CASE("a build that fails refuses the document and leaves the running plan, the pins and the slots as they were",
          "[engine-graph][b2][systems]") {
    Engine e(kRate);
    rp::host::test::addFixture(e);
    const std::uint32_t mgbRom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    const std::uint32_t foreignRom = e.putResource("rom", readFile(RP_CONSOLEFIX_ROM_PATH));
    REQUIRE(mgbRom != 0);
    REQUIRE(foreignRom != 0);
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, rp::host::test::kGbType, mgbRom), {1})).ok);
    const std::size_t cores = e.liveSystemCount(), slots = e.registry().liveCount();

    SECTION("a ROM the console's gate refuses") {
        const auto r = e.setGraph(builtRequest(builtDoc(2, rp::host::test::kGbType, foreignRom), {2}));
        CHECK_FALSE(r.ok);
        CHECK(refusal(r) == "sys-2: activate-failed: the ROM is not a Game Boy ROM");
        CHECK_FALSE(e.coreLive(2));
        CHECK(e.resourcePinCount(foreignRom) == 0);  // pinned at create, dropped as the refused plan unwinds
    }
    SECTION("an id a live core still holds") {
        // The fixture console under the Game Boy's id is a different node, so it is a fresh instance that builds: the
        // id the older instance still holds refuses the build rather than sharing the core. The refused core is the
        // fixture's, whose 16-byte work RAM is far below the Game Boy's, so a slot answered by the wrong core changes
        // the size the registry publishes.
        const std::uint32_t otherRom = e.putResource("rom", readFile(RP_CONSOLEFIX_ROM_PATH));
        const std::uint32_t ram = e.ramSize(1);
        REQUIRE(ram > 0);
        const auto r = e.setGraph(builtRequest(builtDoc(1, rp::host::test::kFixtureType, otherRom), {1}));
        CHECK_FALSE(r.ok);
        CHECK(refusal(r) == "sys-1: activate-failed: system 1 is live");
        CHECK(e.ramSize(1) == ram);  // the live core's slot, not one a released second claim freed for the fixture
        CHECK(e.resourcePinCount(otherRom) == 0);
    }
    SECTION("two nodes naming one system") {
        // Both would have to be sys-2, so the node ids repeat; naming one system twice is what the document is refused
        // for, before the planner reaches the repeated id.
        const std::string settings = R"({"system":2,"rom":"res:)" + std::to_string(mgbRom) + R"("})";
        const std::string document =
            R"({"nodes":[{"id":"sys-2","type":"rp.sameboy.gb","settings":)" + settings + "}," +
            R"({"id":"sys-2","type":"rp.sameboy.gb","settings":)" + settings + R"(}],"wires":[]})";
        const auto r = e.setGraph(builtRequest(document, {2}));
        CHECK_FALSE(r.ok);
        CHECK(refusal(r) == ": slots: two system nodes name system 2");
    }
    SECTION("a node naming no system, and a system that is not an id") {
        const auto neither = e.setGraph(builtRequest(
            R"({"nodes":[{"id":"sys-2","type":"rp.sameboy.gb","settings":{}}],"wires":[]})", {2}));
        CHECK(refusal(neither) ==
              "sys-2: settings-invalid: a system node names the system it builds ({\"system\": <id>, \"rom\": \"res:N\"})");
        // A `system` field that is not a system id is the document's mistake, said by the slots check.
        const auto outOfRange = e.setGraph(builtRequest(
            R"({"nodes":[{"id":"sys-2","type":"rp.sameboy.gb","settings":{"system":99999999999,"rom":"res:)" +
                std::to_string(mgbRom) + R"("}}],"wires":[]})", {2}));
        CHECK(refusal(outOfRange) == "sys-2: slots: a system node's system is a system id, 1 to 4294967295");
    }

    // Every section: the running plan, its core, its slot and the pins are exactly what they were.
    CHECK(e.coreLive(1));
    CHECK(e.findSystem(1) != nullptr);
    CHECK(e.liveSystemCount() == cores);
    CHECK(e.registry().liveCount() == slots);
    CHECK(e.resourcePinCount(mgbRom) == 1);
}

TEST_CASE("a frame triple's version moves by two on each publish, and a seeded one starts past its seed",
          "[engine-graph][systems]") {
    std::vector<std::uint32_t> px(8);
    FrameBufferTriple fresh(4, 2);
    CHECK(fresh.version() == 0);
    CHECK_FALSE(fresh.readInto(px.data(), 8));  // never published
    fresh.publish();
    CHECK(fresh.version() == 2);
    CHECK(fresh.readInto(px.data(), 8));
    fresh.publish();
    CHECK(fresh.version() == 4);

    // A replacement triple for the same system continues past the old one's versions; an odd seed rounds up.
    FrameBufferTriple seeded(4, 2, 7);
    CHECK(seeded.version() == 8);
    CHECK_FALSE(seeded.readInto(px.data(), 8));  // still never published, whatever its seed
    seeded.publish();
    CHECK(seeded.version() == 10);
    CHECK(seeded.readInto(px.data(), 8));
}

// A core with a framebuffer and nothing else: a case publishes its frames by hand.
class FrameCore final : public SystemBase {
public:
    explicit FrameCore(SystemId id) : SystemBase(id), frames_(4, 2) {}
    void onActivate(double) override {}
    void onSampleRateChanged(double) override {}
    FrameBufferTriple* framebuffer() override { return &frames_; }
    void publishFrame() { frames_.publish(); }

private:
    FrameBufferTriple frames_;
};

TEST_CASE("the registry copies a core frame only when the core published a new one", "[engine-graph][systems]") {
    SnapshotRegistry registry;
    FrameCore core(7);
    REQUIRE(registry.claim(7, core));
    registry.publishSystem(core, 64, kRate);
    CHECK_FALSE(registry.readFrame(7).published);  // the core has drawn nothing, so nothing was copied
    core.publishFrame();
    registry.publishSystem(core, 64, kRate);
    const SnapshotRegistry::Frame first = registry.readFrame(7);
    REQUIRE(first.published);
    CHECK(first.version != 0);
    CHECK(first.data.size() == 4u * 2u * 4u);

    // Blocks with no new core frame leave the owned copy, and its version, where they were.
    for (int i = 0; i < 3; ++i) registry.publishSystem(core, 64, kRate);
    const SnapshotRegistry::Frame still = registry.readFrameIfChanged(7, first.version);
    CHECK(still.published);
    CHECK(still.unchanged);
    CHECK(still.data.empty());
    CHECK(still.version == first.version);

    // A new core frame moves it, and version 0 always copies.
    core.publishFrame();
    registry.publishSystem(core, 64, kRate);
    const SnapshotRegistry::Frame next = registry.readFrameIfChanged(7, first.version);
    CHECK_FALSE(next.unchanged);
    CHECK(next.version > first.version);
    CHECK(next.data.size() == 4u * 2u * 4u);
    CHECK(registry.readFrameIfChanged(7, 0).data.size() == 4u * 2u * 4u);
    registry.release(7);
}

TEST_CASE("a system rebuilt under the same id continues its frame versions past the old core's",
          "[engine-graph][systems]") {
    // A rebuild releases the slot and claims a new one for the same id, and a new owned triple counting from 0 again
    // would let a reader holding the old core's version be told "unchanged" about the new core's picture.
    SnapshotRegistry registry;
    auto old = std::make_unique<FrameCore>(7);
    REQUIRE(registry.claim(7, *old));
    for (int i = 0; i < 20; ++i) {
        old->publishFrame();
        registry.publishSystem(*old, 64, kRate);
    }
    const SnapshotRegistry::Frame before = registry.readFrame(7);
    REQUIRE(before.published);
    registry.release(7);
    old.reset();

    FrameCore rebuilt(7);
    REQUIRE(registry.claim(7, rebuilt));
    // Claimed but not yet rendered: no pixels, so no version a caller could hold.
    const SnapshotRegistry::Frame cold = registry.readFrame(7);
    CHECK_FALSE(cold.published);
    CHECK(cold.version == 0);
    rebuilt.publishFrame();
    registry.publishSystem(rebuilt, 64, kRate);
    const SnapshotRegistry::Frame after = registry.readFrameIfChanged(7, before.version);
    CHECK(after.published);
    CHECK_FALSE(after.unchanged);
    CHECK(after.data.size() == 4u * 2u * 4u);
    CHECK(after.version > before.version);
    registry.release(7);
}

TEST_CASE("a reused slot copies the new core's first frame even when its version equals the old core's last",
          "[engine-graph][systems]") {
    SnapshotRegistry registry;
    auto old = std::make_unique<FrameCore>(7);
    REQUIRE(registry.claim(7, *old));
    for (int i = 0; i < 5; ++i) old->publishFrame();
    registry.publishSystem(*old, 64, kRate);
    REQUIRE(registry.readFrame(7).published);
    const std::uint64_t oldVersion = old->framebuffer()->version();
    registry.release(7);
    old.reset();

    // The new core reaches the very version the old one stopped at before its first block publishes.
    FrameCore rebuilt(7);
    REQUIRE(registry.claim(7, rebuilt));
    for (int i = 0; i < 5; ++i) rebuilt.publishFrame();
    REQUIRE(rebuilt.framebuffer()->version() == oldVersion);
    registry.publishSystem(rebuilt, 64, kRate);
    CHECK(registry.readFrame(7).published);
    registry.release(7);
}

TEST_CASE("a full snapshot pool refuses the build, and the core it built is dropped", "[engine-graph][b2][systems]") {
    Engine e(kRate);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    std::vector<std::unique_ptr<EmptyCore>> stubs;
    for (std::uint32_t i = 0; i < SnapshotRegistry::kSlotCount; ++i) {
        stubs.push_back(std::make_unique<EmptyCore>(1000 + i));
        REQUIRE(e.registry().claim(1000 + i, *stubs.back()));
    }
    const auto r = e.setGraph(builtRequest(builtDoc(3, rp::host::test::kGbType, rom), {3}));
    CHECK(refusal(r) == "sys-3: activate-failed: the snapshot pool is full");
    CHECK_FALSE(e.coreLive(3));
    CHECK(e.liveSystemCount() == 0);
    CHECK(e.registry().liveCount() == SnapshotRegistry::kSlotCount);
    CHECK(e.resourcePinCount(rom) == 0);
    for (std::uint32_t i = 0; i < SnapshotRegistry::kSlotCount; ++i) e.registry().release(1000 + i);
    stubs.clear();
    CHECK(e.registry().liveCount() == 0);
    // The pool has room again: the same document builds.
    CHECK(e.setGraph(builtRequest(builtDoc(3, rp::host::test::kGbType, rom), {3})).ok);
    CHECK(e.coreLive(3));
}

TEST_CASE("a construct-time field is applied by building a new core, which an id an older one holds refuses",
          "[engine-graph][b2][systems]") {
    Engine e(kRate);
    rp::host::test::addFixture(e);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_CONSOLEFIX_ROM_PATH));
    const char* const fixture = rp::host::test::kFixtureType;
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, fixture, rom, R"("layout":"mix")"), {1})).ok);
    auto* first = dynamic_cast<rp::consolefix::ToneSystem*>(e.findSystem(1));
    REQUIRE(first != nullptr);
    CHECK(first->exportMode() == 0);
    const std::size_t cores = e.liveSystemCount(), slots = e.registry().liveCount();

    // The same id: the older instance still holds it, so the build refuses rather than sharing the core.
    const auto sameId = e.setGraph(builtRequest(builtDoc(1, fixture, rom, R"("layout":"voices")"), {1}));
    CHECK(refusal(sameId) == "sys-1: activate-failed: system 1 is live");
    CHECK(e.findSystem(1) == first);  // the running plan still runs the same core
    CHECK(first->exportMode() == 0);

    // A new id, as TS rebuilds: the new core is built with the new field.
    REQUIRE(e.setGraph(builtRequest(builtDoc(2, fixture, rom, R"("layout":"voices")"), {2})).ok);
    auto* second = dynamic_cast<rp::consolefix::ToneSystem*>(e.findSystem(2));
    REQUIRE(second != nullptr);
    CHECK(second->exportMode() == 3);
    // Quiescent, so publishing the new plan freed the old one with it: one core and one slot, as before the rebuild,
    // and the ROM pinned once (the new plan's node, and only it).
    CHECK(e.liveSystemCount() == cores);
    CHECK(e.registry().liveCount() == slots);
    CHECK(e.resourcePinCount(rom) == 1);
    CHECK_FALSE(e.coreLive(1));
}

TEST_CASE("a refused plan destroys the core its earlier node built, down to the last slot and pin",
          "[engine-graph][b2][systems]") {
    Engine e(kRate);
    const std::uint32_t mgbRom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    const std::uint32_t foreignRom = e.putResource("rom", readFile(RP_CONSOLEFIX_ROM_PATH));
    REQUIRE(mgbRom != 0);
    REQUIRE(foreignRom != 0);
    const std::size_t cores = e.liveSystemCount(), slots = e.registry().liveCount();

    // sys-1 builds a real core first, claimed and in the plan's table; sys-2 then finds bytes that are no Game Boy ROM
    // under a Game Boy node, so the plan is refused while sys-1's core is built. The unwind destroys it (the design's
    // section 5 cleanup), which is the only place destroySystem runs before a published plan owns the core.
    const std::string document =
        R"({"nodes":[{"id":"sys-1","type":"rp.sameboy.gb","settings":{"system":1,"rom":"res:)" +
        std::to_string(mgbRom) + R"("}},{"id":"sys-2","type":"rp.sameboy.gb","settings":{"system":2,"rom":"res:)" +
        std::to_string(foreignRom) + R"("}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
            "wires":[{"from":"sys-1.mix","to":"out.out.1-2"}]})";
    const auto refused = e.setGraph(builtRequest(document, {1, 2}));
    CHECK(refusal(refused) == "sys-2: activate-failed: the ROM is not a Game Boy ROM");
    CHECK_FALSE(e.coreLive(1));
    CHECK(e.findSystem(1) == nullptr);
    CHECK(e.liveSystemCount() == cores);
    CHECK(e.registry().liveCount() == slots);
    CHECK(e.resourcePinCount(mgbRom) == 0);
    CHECK(e.resourcePinCount(foreignRom) == 0);

    // The id and its slot went back: the same document without its bad node builds system 1 again. A slot left claimed
    // by the unwound core would refuse this with "the snapshot pool is full", and a live-core map entry it left would
    // refuse every later document naming system 1.
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, rp::host::test::kGbType, mgbRom), {1})).ok);
    CHECK(e.coreLive(1));
}

TEST_CASE("a plan refused for a busy ring destroys the core its node built", "[engine-graph][b2][systems]") {
    Engine e(kRate);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    const std::size_t cores = e.liveSystemCount(), slots = e.registry().liveCount();
    // The test thread is the audio thread from here: a push only queues, so the ring fills and the plan's swap finds
    // no room after its node built and claimed its core.
    e.setAudioThreadOwns(true);
    DspCommand bpm;
    bpm.kind = DspCommand::Kind::SetBpm;
    bpm.setBpm = {120.0};
    while (e.pushCommand(bpm)) {
    }
    const auto refused = e.setGraph(builtRequest(builtDoc(1, rp::host::test::kGbType, rom), {1}));
    CHECK_FALSE(refused.ok);
    REQUIRE(refused.errors.size() == 1);
    CHECK(refused.errors[0].code == "busy");
    CHECK_FALSE(e.coreLive(1));
    CHECK(e.liveSystemCount() == cores);
    CHECK(e.registry().liveCount() == slots);
    CHECK(e.resourcePinCount(rom) == 0);

    // With the ring drained, the same document builds and keeps its core.
    e.drainCommands();
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, rp::host::test::kGbType, rom), {1})).ok);
    e.drainCommands();
    CHECK(e.coreLive(1));
    e.setAudioThreadOwns(false);
}

TEST_CASE("a document changing only a param or a live knob keeps a system node's core",
          "[engine-graph][b2][systems]") {
    Engine e(kRate);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    const char* gb = rp::host::test::kGbType;
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, gb, rom), {1})).ok);
    auto* core = e.findSystem(1);
    REQUIRE(core != nullptr);
    CHECK(e.liveSystemCount() == 1);

    // Only the params: the store republishes the document for every edit, and the node's rebuild_key is unchanged, so the
    // instance is reused and its core never rebuilds (a rebuild under the same id would refuse "system 1 is live").
    CHECK(e.setGraph(builtRequest(builtDoc(1, gb, rom, "", R"({"gain":-6})"), {1})).ok);
    CHECK(e.findSystem(1) == core);
    CHECK(e.liveSystemCount() == 1);

    // Only a live knob: applied to the same core at its next block.
    CHECK(e.setGraph(builtRequest(builtDoc(1, gb, rom, R"("highpass":"off")"), {1})).ok);
    CHECK(e.findSystem(1) == core);
    CHECK(e.liveSystemCount() == 1);

    // The identical document again: nothing changed, nothing built.
    CHECK(e.setGraph(builtRequest(builtDoc(1, gb, rom, R"("highpass":"off")"), {1})).ok);
    CHECK(e.findSystem(1) == core);
    CHECK(e.liveSystemCount() == 1);
    CHECK(e.resourcePinCount(rom) == 1);

    // A second system building from the same ROM resource: its own node, its own core, the ROM pinned by both.
    const std::string two =
        R"({"nodes":[{"id":"sys-1","type":"rp.sameboy.gb","settings":{"system":1,"rom":"res:)" +
        std::to_string(rom) + R"("}},{"id":"sys-2","type":"rp.sameboy.gb","settings":{"system":2,"rom":"res:)" +
        std::to_string(rom) + R"("}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2,2]}}],
            "wires":[{"from":"sys-1.mix","to":"out.out.1-2"},{"from":"sys-2.mix","to":"out.out.3-4"}]})";
    const auto twoSystems = e.setGraph(builtRequest(two, {1, 2}));
    CHECK(twoSystems.ok);
    CHECK(e.findSystem(1) == core);
    CHECK(e.findSystem(2) != nullptr);
    CHECK(e.liveSystemCount() == 2);
    CHECK(e.registry().liveCount() == 2);
    CHECK(e.resourcePinCount(rom) == 2);
}

TEST_CASE("a reused system node's core is in the new plan's table without its node building again",
          "[engine-graph][b2][systems]") {
    // A node whose rebuild_key is unchanged is reused across a republish: it returns from activate without calling
    // buildSystem, so its core reaches the new plan's table only from the engine's live cores (the pre-fill
    // publishGraph makes from them). The slot is read straight off the table, and a block run: a null entry would be
    // dereferenced by that block.
    Engine e(kRate);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    const char* gb = rp::host::test::kGbType;
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, gb, rom), {1})).ok);
    SystemBase* core = e.findSystem(1);
    REQUIRE(core != nullptr);
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, gb, rom), {1})).ok);
    CHECK(e.findSystem(1) == core);  // before a block, the reused node has built nothing, so this is the pre-fill
    std::vector<float> left(512), right(512);
    float* outs[2] = {left.data(), right.data()};
    e.processBlock(512, outs, 2);
    CHECK(e.findSystem(1) == core);
    CHECK(e.coreLive(1));
}

TEST_CASE("a build outside the setGraph that activates it is refused rather than joining the live cores",
          "[engine-graph][b2][systems]") {
    Engine e(kRate);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    SameBoyConfig config;
    const std::vector<std::uint8_t> romBytes = readFile(RP_MGB_ROM_PATH);
    SystemBuildRequest request;
    request.rom = romBytes;
    request.build = rp::sameboy::buildCore;
    request.config = &config;
    std::string why;
    CHECK(e.buildSystem(1, request, &why) == nullptr);
    CHECK(why.find("setGraph") != std::string::npos);
    CHECK_FALSE(e.coreLive(1));
    CHECK(e.liveSystemCount() == 0);
    CHECK(e.registry().liveCount() == 0);
    CHECK(e.resourcePinCount(rom) == 0);
}

TEST_CASE("a system built from resources joins and leaves while an audio thread runs its blocks",
          "[engine-graph][b2][systems][sanitizer]") {
    Engine e(kRate);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    e.setAudioThreadOwns(true);
    std::atomic<bool> running{true};
    std::atomic<int>  blocks{0};
    std::thread       audio([&] {
        std::vector<std::vector<float>> lanes(2, std::vector<float>(512, 0.0f));
        float* outs[2] = {lanes[0].data(), lanes[1].data()};
        while (running.load(std::memory_order_acquire)) {
            e.drainCommands();
            e.processBlock(512, outs, 2);
            blocks.fetch_add(1, std::memory_order_release);
        }
    });
    auto waitBlocks = [&](int n) {
        const int seen = blocks.load(std::memory_order_acquire);
        while (blocks.load(std::memory_order_acquire) < seen + n) std::this_thread::yield();
    };
    for (SystemId id = 1; id <= 3; ++id) {
        REQUIRE(e.setGraph(builtRequest(builtDoc(id, rp::host::test::kGbType, rom), {id})).ok);
        // The plan the audio thread adopts is the block thread's view, so the control thread watches the live cores
        // instead: the build put this one there before the plan was published.
        CHECK(e.coreLive(id));
        waitBlocks(2);
        REQUIRE(e.setGraph(builtRequest(rp::host::test::stereoDocument({}), {})).ok);
        // The audio thread hands the old plan back on its next block; the core leaves with it.
        const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(10);
        while (e.coreLive(id) && std::chrono::steady_clock::now() < deadline) {
            e.reclaim();
            std::this_thread::sleep_for(std::chrono::milliseconds(1));
        }
        CHECK_FALSE(e.coreLive(id));
        waitBlocks(2);
    }
    running.store(false, std::memory_order_release);
    audio.join();
    e.setAudioThreadOwns(false);
    e.reclaim();
    CHECK(e.liveSystemCount() == 0);
    CHECK(e.registry().liveCount() == 0);
    CHECK(e.resourcePinCount(rom) == 0);
}

TEST_CASE("a larger core joins and leaves beside a running Game Boy while the audio thread publishes its state",
          "[engine-graph][b2][systems][sanitizer]") {
    // The snapshot registry's claim runs on the control thread, inside the setGraph that builds a core, while the
    // audio thread runs the old plan and republishes each of its systems' state. A claim may touch nothing that
    // publish reads or writes. The fixture console's state ceiling (512 KiB) is larger than a Game Boy's, so its
    // claim is the largest a round's fresh registry has seen: the one that would grow a buffer the publishes shared.
    // Blocks of half a second make every block a state publish, so the block in flight while the fixture is claimed
    // publishes the Game Boy's state after the claim and before the new plan is adopted.
    //
    // This is the whole path, the join and the leave beside a publishing plan and the running core's state reading
    // whole after both: a smoke run of it, not the case that catches a claim touching the publish's memory. Against a
    // registry that shared one buffer across slots it reported nothing in three runs under the thread sanitizer and
    // three under the address sanitizer (why is open: spec/07's "Threaded engine cases are smoke runs"), while ad hoc
    // runs at 256-frame blocks did catch the block thread writing through a stale pointer. The next case drives the
    // registry alone and fails on it.
    {
        Engine quiet(kRate);
        rp::host::test::addFixture(quiet);
        rp::host::test::Roms roms;
        REQUIRE(quiet.setGraph(request(quiet, roms, {{1, kGb}, {2, kFixture}})).ok);
        REQUIRE(quiet.findSystem(2)->stateSnapshotCapacity() > quiet.findSystem(1)->stateSnapshotCapacity());
    }
    constexpr std::uint32_t kFrames = static_cast<std::uint32_t>(kRate / 2);  // the registry's publish interval
    for (int round = 0; round < 4; ++round) {
        Engine e(kRate);
        rp::host::test::addFixture(e);
        e.setMaxBlockFrames(kFrames);
        rp::host::test::Roms roms;
        REQUIRE(e.setGraph(request(e, roms, {{1, kGb}})).ok);
        e.setAudioThreadOwns(true);
        std::atomic<bool> running{true};
        std::atomic<int>  blocks{0};
        std::thread       audio([&] {
            std::vector<std::vector<float>> lanes(2, std::vector<float>(kFrames, 0.0f));
            float* outs[2] = {lanes[0].data(), lanes[1].data()};
            while (running.load(std::memory_order_acquire)) {
                e.drainCommands();
                e.processBlock(kFrames, outs, 2);
                blocks.fetch_add(1, std::memory_order_relaxed);
            }
        });
        // Followed through a relaxed counter only, so waiting on it orders nothing.
        auto waitBlocks = [&](int n) {
            const int seen = blocks.load(std::memory_order_relaxed);
            while (blocks.load(std::memory_order_relaxed) < seen + n) std::this_thread::yield();
        };
        waitBlocks(2);
        REQUIRE(e.setGraph(request(e, roms, {{1, kGb}, {2, kFixture}})).ok);
        CHECK(e.coreLive(2));
        waitBlocks(2);
        REQUIRE(e.setGraph(request(e, roms, {{1, kGb}})).ok);
        const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(10);
        while (e.coreLive(2) && std::chrono::steady_clock::now() < deadline) {
            e.reclaim();
            std::this_thread::sleep_for(std::chrono::milliseconds(1));
        }
        CHECK_FALSE(e.coreLive(2));
        running.store(false, std::memory_order_release);
        audio.join();
        e.setAudioThreadOwns(false);
        e.reclaim();
        CHECK(e.coreLive(1));
        CHECK(e.registry().liveCount() == 1);
        // The Game Boy's state still reads whole after the claim and the release beside it.
        const auto state = e.registry().readState(1);
        REQUIRE(state.has_value());
        CHECK(state->size() > 0);
    }
}

TEST_CASE("a snapshot claim touches nothing the block thread's state publish writes",
          "[engine-graph][systems][sanitizer]") {
    // The registry half of the case above, without an engine around it: a thread publishes a small core's state at
    // every call, as a block thread does every half second, while this thread claims a slot for a larger core beside
    // it, as a setGraph that builds one does. The two follow each other through a relaxed counter only, so nothing
    // orders a publish against the claim: a buffer both touch is a race the thread sanitizer reports, the slot bytes
    // the publish copies into included (the seqlock's copy records its destination write, transport/SeqlockCopy.hpp),
    // and one the claim frees under the publish is a use-after-free. A fresh registry per round, so each round's larger
    // claim is the largest that registry has seen.
    constexpr std::uint32_t kFrames = static_cast<std::uint32_t>(kRate / 2);  // the registry's publish interval
    constexpr std::size_t   kSmall = 32 * 1024, kLarge = 256 * 1024;
    for (int round = 0; round < 8; ++round) {
        auto registry = std::make_unique<SnapshotRegistry>();
        StateCore small(1, kSmall), large(2, kLarge);
        REQUIRE(small.enableStateSnapshot());
        REQUIRE(large.enableStateSnapshot());
        REQUIRE(registry->claim(1, small));
        std::atomic<bool> running{true};
        std::atomic<int>  publishes{0};
        std::thread       block([&] {
            while (running.load(std::memory_order_acquire)) {
                small.publishStateSnapshot(kFrames, kRate);
                registry->publishSystem(small, kFrames, kRate);
                publishes.fetch_add(1, std::memory_order_relaxed);
            }
        });
        auto waitPublishes = [&](int n) {
            const int seen = publishes.load(std::memory_order_relaxed);
            while (publishes.load(std::memory_order_relaxed) < seen + n) std::this_thread::yield();
        };
        waitPublishes(4);
        REQUIRE(registry->claim(2, large));
        waitPublishes(4);
        running.store(false, std::memory_order_release);
        block.join();
        const auto smallState = registry->readState(1), largeState = registry->readState(2);
        REQUIRE(smallState.has_value());
        REQUIRE(largeState.has_value());
        CHECK(smallState->size() == kSmall);
        CHECK(largeState->size() == kLarge);
        registry->release(2);
        registry->release(1);
        CHECK(registry->liveCount() == 0);
    }
}

TEST_CASE("the engine registers both DSP packages, so a document naming every type plans", "[engine-graph][dsp]") {
    // A package the engine refuses is a stderr line at construction and nothing else, and every `[dsp-nodes]` and
    // `[dsp-resample]` case runs on the graph rig, which registers its own copy: without this, a registration that
    // broke would leave the types unplannable on the one host that has them and fail no test. One document names all
    // four of the nodes that need no buffer, chained from a resampler with no buffer (silence) to the host output, so
    // planning it is the proof; the inputs are all silence, so the only thing to hold the block to is that it runs
    // with no fault.
    Engine e(kRate);
    const std::string document =
        R"({"nodes":[)"
        R"({"id":"resample","type":"rp.dsp.resample","settings":{"channels":2,"loop":false}},)"
        R"({"id":"gain","type":"rp.dsp.gain"},)"
        R"({"id":"biquad","type":"rp.dsp.biquad","settings":{"channels":2,"type":"low-pass"}},)"
        R"({"id":"dither","type":"rp.dsp.dither","settings":{"channels":2,"algorithm":"high-pass-tpdf","bits":4,"seed":7}},)"
        R"({"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}})"
        R"(],"wires":[)"
        R"({"from":"resample.out","to":"gain.in"},)"
        R"({"from":"gain.out","to":"biquad.in"},)"
        R"({"from":"biquad.out","to":"dither.in"},)"
        R"({"from":"dither.out","to":"out.out.1-2"}]})";
    const auto result = e.setGraph(rp::host::test::graphRequest(document, {}));
    REQUIRE(result.ok);
    CHECK(result.errors.empty());
    CHECK(e.hostWidth() == 2);

    std::vector<float> lanes(2 * 256);
    float*             outs[2] = {&lanes[0], &lanes[256]};
    e.processBlock(256, outs, 2);
    CHECK(e.faultCount() == 0);

    // The two types that read a whole buffer are in the same packages, but their nodes cannot plan here: an
    // "audio-buffer" resource is a resource table's createAudioBuffer, which only a job's table does, so these
    // documents name none. They are still the proof of registration: each is refused by its own settings check, where
    // a type the engine did not register is refused as unknown-type.
    for (const char* type : {"rp.dsp.normalize", "rp.dsp.dpcm"}) {
        INFO(type);
        const auto r = e.setGraph(rp::host::test::graphRequest(
            R"({"nodes":[{"id":"x","type":")" + std::string(type) + R"(","settings":{}}],"wires":[]})", {}));
        REQUIRE_FALSE(r.ok);
        REQUIRE_FALSE(r.errors.empty());
        CHECK(r.errors[0].code == "settings-invalid");
        CHECK(r.errors[0].message.find("names an audio buffer") != std::string::npos);
    }
}

TEST_CASE("the idle probe a host's smoke arms publishes a plan and the one that replaces it, and reports the idle tick "
          "that frees the first",
          "[engine-graph][b2]") {
    // What `tools/run-sdl-smoke.sh` and `tools/run-standalone.sh` set RETROPLUG_IDLE_RECLAIM_TEST for: the probe is the
    // half of that check a test can drive, and it passes only if the host's tick reaches the engine. Its own plans need
    // no resource and no core, so a case needs nothing but an engine with an audio thread on it.
    HostServices svc;
    Engine&      e = svc.engine;
    retroplug::IdleReclaimProbe probe;
    probe.arm(e, 2);
    REQUIRE(probe.active());

    e.setAudioThreadOwns(true);
    std::atomic<bool> running{true};
    std::thread       audio([&] {
        std::vector<float> l(256), r(256);
        while (running.load(std::memory_order_acquire)) {
            e.drainCommands();
            e.processBlock(256, l.data(), r.data());
            std::this_thread::sleep_for(std::chrono::microseconds(50));
        }
    });
    struct Join {
        Engine&            e;
        std::atomic<bool>& running;
        std::thread&       audio;
        ~Join() {
            running.store(false, std::memory_order_release);
            if (audio.joinable()) audio.join();
            e.setAudioThreadOwns(false);
        }
    } join{e, running, audio};

    // Two ticks publish (the plan, then its replacement); each later one is a frame of the host's loop. The tick the
    // probe is told about is the one the frame ran, which is how it reports the free.
    unsigned ticks = 0;
    for (; ticks < 400 && !probe.ok(); ++ticks) {
        probe.tick(svc.reclaimOnIdle());
        std::this_thread::sleep_for(std::chrono::milliseconds(2)); // the audio thread's blocks between frames
    }
    CHECK(probe.ok());
    CHECK_FALSE(probe.active());
    CHECK(ticks < 400);
    // The plan the probe last published is the running one, and the one it replaced is gone: nothing of the swap is
    // left for a later tick to free.
    CHECK(e.hostWidth() == 2);
    CHECK(svc.reclaimOnIdle() == 0);
}
