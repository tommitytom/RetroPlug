// The engine's side of graphs TS builds (docs/modular-graph-phase-b2-design.md section 2.5): a document's system nodes
// and its slots must name the same systems, the tap re-arm rides the swap, a refused document leaves the running plan
// as it was, a sample-rate change re-rates the plan's cores, and the RPC places and drives what a document names; and
// the engine's registration of both DSP packages is planned rather than assumed, by one document naming every `rp.dsp`
// type (a refused package only prints a line). The settings, params and resources are EngineSettings.test.cpp's, and
// the cores a system node builds SystemCores.test.cpp's. Driven on a quiescent Engine, so every plan applies as it is
// published, except where a test owns the drain itself.
//
// Run via `pnpm test:plugin engine-graph`.

#include <algorithm>
#include <optional>
#include <string>
#include <thread>
#include <vector>

#include <catch2/catch_test_macros.hpp>

#include "ConsoleFixture.hpp"
#include "GraphDocs.hpp"
#include "NodeRig.hpp"
#include "TestDevices.hpp"
#include "graph/Packages.hpp"
#include "transport/FrameBufferTriple.hpp"
#include "transport/MidiTypes.hpp"
#include "host/HostServices.hpp"
#include "host/IdleReclaimProbe.hpp"
#include "host/engine/DspCommand.hpp"
#include "host/engine/Engine.hpp"
#include "host/engine/EngineInvoker.hpp"
#include "host/rpc/EngineRpcService.hpp"
#include "launchpad/harness/HarnessSurfaceLink.hpp"
#include "system/SystemBuild.hpp"
#include "system/SystemNode.hpp"
#include "system/sameboy/SameBoySystem.hpp"
#include "EngineGraphRig.hpp"

using rp::host::test::readFile;

using namespace engine_graph_rig;

namespace {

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
    // The RPC takes a uint32 and a press queue's button is a byte, so narrowing 260 would make it 4: a value the wire
    // cannot hold would drive A. A value the byte cannot hold becomes 0xFF, which no console's table names (SameBoy bounds a byte at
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
