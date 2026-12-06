// Guards split routing end to end through the Engine: the documents TS builds for a split, a split with the mix
// reference on a pair each, and five mono voices, over a REAL core (consolefix, RetroPlug's own fixture console),
// mono-packed one stream per output lane.
//
// The load-bearing thing here is the LIVE ARM. A core only reports per-channel streams once its tap is armed, and that
// used to happen at construct only (from a construct-time field), so selecting a split mode in the plugin would have
// silently rendered a plain stereo mix. The engine's SyncTap, riding the plan's swap, arms the tap for the mode being
// entered without rebuilding the core (a routing flip must not reset a playing game), and restores what it found on
// the way out so the CLI / render path (which DOES set the construct-time field and never selects a split routing) is
// left alone. Every assertion below is really about that: a non-silent lane 2 or lane 4 can only exist if the tap armed
// after construct.
//
// Which routing wants which arm and which wiring is TS's (packages/retroplug/test/graph/build-graph.test.ts); the
// documents here are spelled the way it writes them (test/engine-graph/GraphDocs.hpp). That a console's own streams
// re-sum to its mix is the console's to prove, not re-litigated here.
//
// Drives the fixture with a note-on, which it sounds on every channel, and is silent without.
//
// Run via `pnpm test:plugin`.

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <memory>
#include <vector>

#include <catch2/catch_test_macros.hpp>

#include "../engine-graph/GraphDocs.hpp"
#include "host/engine/DspCommand.hpp"
#include "host/engine/Engine.hpp"
#include "system/SystemBase.hpp"
#include "transport/MidiTypes.hpp"

#ifndef RP_CONSOLEFIX_ROM_PATH
#error "RP_CONSOLEFIX_ROM_PATH must be defined (path to the fixture's tone.rpfix)"
#endif

namespace {

constexpr double        kSampleRate = 48000.0;
constexpr std::uint32_t kFrames     = 512;
constexpr int           kBootBlocks = 4;    // the arm has landed and the core has run before the note takes
constexpr int           kPlayBlocks = 60;   // ~0.6 s of held note to measure

::MidiEvent noteOn() {
    ::MidiEvent e{};
    e.frame   = 0;
    e.size    = 3;
    e.data[0] = 0x90;  // NoteOn, channel 1
    e.data[1] = 69;    // A4
    e.data[2] = 100;   // velocity
    return e;
}

// Eight output lanes plus the readouts the checks are phrased in: each lane's peak magnitude, and the
// biggest sample-level divergence within each stereo PAIR (0 => the pair's two lanes are identical,
// which is what "the mono stem was mirrored across the pair" means).
struct Lanes {
    std::array<std::vector<float>, 8> buf;
    std::array<float*, 8>             ptr{};
    std::array<float, 8>              peak{};
    std::array<float, 4>              pairDiff{};

    Lanes() {
        for (std::size_t i = 0; i < buf.size(); ++i) {
            buf[i].assign(kFrames, 0.0f);
            ptr[i] = buf[i].data();
        }
    }
    void resetPeaks() { peak.fill(0.0f); pairDiff.fill(0.0f); }
    void accumulatePeaks() {
        for (std::size_t L = 0; L < buf.size(); ++L)
            for (float x : buf[L]) peak[L] = std::max(peak[L], std::abs(x));
        for (std::size_t p = 0; p < pairDiff.size(); ++p)
            for (std::uint32_t i = 0; i < kFrames; ++i)
                pairDiff[p] = std::max(pairDiff[p], std::abs(buf[2 * p][i] - buf[2 * p + 1][i]));
    }
};

// Run the core, then hold a note for kPlayBlocks, tracking each lane's peak over the held section only. The note is
// re-sent periodically so the measurement doesn't hinge on the core sustaining it.
void driveAndMeasure(Engine& eng, SystemId id, Lanes& lanes, std::size_t numOutputs) {
    SystemBase* sys = eng.findSystem(id);
    REQUIRE(sys != nullptr);
    ::MidiEvent note = noteOn();

    for (int b = 0; b < kBootBlocks; ++b) eng.processBlock(kFrames, lanes.ptr.data(), numOutputs);
    lanes.resetPeaks();
    for (int b = 0; b < kPlayBlocks; ++b) {
        if (b % 20 == 0) sys->onMidi(&note, 1);
        eng.processBlock(kFrames, lanes.ptr.data(), numOutputs);  // processBlock zeroes the lanes itself
        lanes.accumulatePeaks();
    }
}

constexpr float kSignal = 1.0e-4f;  // "this lane carried audio"; a routed fixture stream is orders above it

// An engine placing the documents TS would send: each system node builds its core from the rig's fixture ROM resource.
struct FixtureRig {
    Engine        eng{kSampleRate};
    std::uint32_t rom;  // the one ROM every system's node builds from
    FixtureRig() {
        rp::host::test::addFixture(eng);
        rom = rp::host::test::putRom(eng, rp::host::test::kFixtureType);
    }
    void place(Engine::GraphRequest r) { REQUIRE(eng.setGraph(r).ok); }
};

using namespace rp::host::test;

// The system a plan placed and the tap it offers: a split-routing case reads the mode through the capability
// (SystemBase::channelTap), never a concrete core, so what is asserted is what the engine armed.
struct Placed {
    SystemBase* core = nullptr;
    ChannelTap* tap  = nullptr;
};
Placed placed(Engine& eng, SystemId id) {
    SystemBase* core = eng.findSystem(id);
    REQUIRE(core != nullptr);
    return {core, core->channelTap()};
}

}  // namespace

TEST_CASE("Split arms a fixture tap live and fans 2 mono voices across outs 0..1",
          "[audio][channelsplit][fixture]") {
    FixtureRig rig;
    Engine& eng = rig.eng;
    rig.place(rearming(graphRequest(fixtureSplitDocument({1, kFixtureType, rig.rom}, "split"), {1}), 1, 1));

    // The arm rode the plan's swap, against an already-built core - no rebuild, no reset.
    const auto fix = placed(eng, 1);
    REQUIRE(fix.tap != nullptr);
    CHECK(fix.tap->exportMode() == 1);              // split
    CHECK(fix.core->channelLayout().size() == 2);   // Voice A | Voice B

    Lanes lanes;
    driveAndMeasure(eng, 1, lanes, 8);

    // Voice A carries the note. The real claim is the negative one below, that nothing spilled past the two voices.
    CHECK(lanes.peak[0] > kSignal);
    for (int L = 2; L < 8; ++L)
        CHECK(lanes.peak[L] == 0.0f);
    // Voice B sits on the RIGHT of the same pair, so out 0/1 is one DAW track carrying two different voices (B sounds
    // an octave above A). That is exactly what a pair per stream exists to avoid, and the contrast the next case
    // asserts.
    CHECK(lanes.pairDiff[0] > kSignal);
}

TEST_CASE("A pair per stream gives each stream its own PAIR, mirrored L=R",
          "[audio][channelsplit][fixture]") {
    FixtureRig rig;
    Engine& eng = rig.eng;
    rig.place(rearming(graphRequest(fixtureSplitDocument({1, kFixtureType, rig.rom}, "splitRefPairs"), {1}), 1, 2));

    // The mode with the mix reference: three streams, spread over six lanes.
    const auto fix = placed(eng, 1);
    REQUIRE(fix.tap != nullptr);
    CHECK(fix.tap->exportMode() == 2);
    CHECK(fix.core->channelLayout().size() == 3);

    Lanes lanes;
    driveAndMeasure(eng, 1, lanes, 8);

    // Voice A now fills BOTH lanes of pair 0 - a centred stereo track, not a hard-left one. The R lane carrying signal
    // at all is the whole feature: with a stream per lane it would be voice B.
    CHECK(lanes.peak[0] > kSignal);
    CHECK(lanes.peak[1] > kSignal);
    // Bit-identical across each pair (a copy of the L lane, never a second summed write - a doubled stem would show
    // as peak[1] == 2*peak[0] with pairDiff == peak[0]).
    CHECK(lanes.peak[1] == lanes.peak[0]);
    // Pairs 1 and 2 carry voice B and the reference, so their mirroring is not just silence agreeing with itself.
    CHECK(lanes.peak[2] > kSignal);
    CHECK(lanes.peak[4] > kSignal);
    for (int p = 0; p < 3; ++p)
        CHECK(lanes.pairDiff[p] == 0.0f);
    // 3 streams x 2 lanes = 6, so the 4th pair is past the layout and untouched.
    CHECK(lanes.peak[6] == 0.0f);
    CHECK(lanes.peak[7] == 0.0f);
}

TEST_CASE("A pair per stream needs 6 lanes, so a narrow host falls back rather than truncating",
          "[audio][channelsplit][fixture]") {
    // The SDL 4-channel case: mono voices fit, the pair-per-stream layout does not, so TS wires it as Stereo and
    // arms the tap all the same: the tap's capture is wasted, and the block hears the mix (the narrow host's path;
    // docs/modular-graph-phase-b0-design.md 2.5 and modular-graph-phase-c4-design.md section 10).
    FixtureRig rig;
    Engine& eng = rig.eng;
    rig.place(rearming(graphRequest(stereoDocument({{1, kFixtureType, rig.rom}}, 4), {1}), 1, 2));

    Lanes lanes;
    driveAndMeasure(eng, 1, lanes, 4);  // only 4 lanes offered - 6 needed
    CHECK(placed(eng, 1).tap->exportMode() == 2);  // armed all the same

    // Stereo wiring: the plain mixed stereo into pair 0, and pair 1 silent.
    CHECK(lanes.peak[0] > kSignal);
    CHECK(lanes.peak[2] == 0.0f);
    CHECK(lanes.peak[3] == 0.0f);
}

TEST_CASE("Voices fans 5 mono voices across outs 0..4",
          "[audio][channelsplit][fixture]") {
    FixtureRig rig;
    Engine& eng = rig.eng;
    rig.place(rearming(graphRequest(fixtureSplitDocument({1, kFixtureType, rig.rom}, "voices"), {1}), 1, 3));

    const auto fix = placed(eng, 1);
    REQUIRE(fix.tap != nullptr);
    CHECK(fix.tap->exportMode() == 3);              // voices
    CHECK(fix.core->channelLayout().size() == 5);   // Voice A to Voice E

    Lanes lanes;
    driveAndMeasure(eng, 1, lanes, 8);

    // All five voices sound under the note. Lanes 5..7 are past the layout and must stay untouched - as stereo pairs
    // these 5 streams would have wanted 10 lanes, so this is the packing working.
    for (int L = 0; L < 5; ++L)
        CHECK(lanes.peak[L] > kSignal);
    for (int L = 5; L < 8; ++L)
        CHECK(lanes.peak[L] == 0.0f);
}

TEST_CASE("Leaving a split routing restores the fixture tap and the plain stereo mix",
          "[audio][channelsplit][fixture]") {
    FixtureRig rig;
    Engine& eng = rig.eng;
    rig.place(rearming(graphRequest(stereoDocument({{1, kFixtureType, rig.rom}}, 8), {1})));
    const auto fix = placed(eng, 1);
    REQUIRE(fix.tap != nullptr);

    // Round-trip every split mode. Each leaves the core exactly as it was found, so a user flipping
    // through the Audio Routing cycler can't strand the tap armed (which would leave the mix path
    // draining capture streams forever).
    rig.place(rearming(graphRequest(fixtureSplitDocument({1, kFixtureType, rig.rom}, "split"), {1}), 1, 1));
    CHECK(fix.tap->exportMode() == 1);
    rig.place(rearming(graphRequest(fixtureSplitDocument({1, kFixtureType, rig.rom}, "voices"), {1}), 1, 3));
    CHECK(fix.tap->exportMode() == 3);
    rig.place(rearming(graphRequest(stereoDocument({{1, kFixtureType, rig.rom}}, 8), {1})));
    CHECK(fix.tap->exportMode() == 0);
    CHECK(fix.core->channelLayout().size() == 1);  // back to the single stereo "Mix" stream

    // And the mix still renders: pair 0 carries the note, the other pairs stay silent.
    Lanes lanes;
    driveAndMeasure(eng, 1, lanes, 8);
    CHECK(lanes.peak[0] > kSignal);
    for (int L = 2; L < 8; ++L)
        CHECK(lanes.peak[L] == 0.0f);
}

TEST_CASE("A second system disarms the fixture tap and falls back to Stereo",
          "[audio][channelsplit][fixture]") {
    FixtureRig rig;
    Engine& eng = rig.eng;
    rig.place(rearming(graphRequest(fixtureSplitDocument({1, kFixtureType, rig.rom}, "split"), {1}), 1, 1));

    const auto fix = placed(eng, 1);
    REQUIRE(fix.tap != nullptr);
    REQUIRE(fix.tap->exportMode() == 1);

    // The splits are single-system-only, so adding a peer must retire the wiring AND the tap it needed:
    // otherwise the mix path would keep draining capture streams nothing reads. TS sends a restore only.
    rig.place(rearming(
        graphRequest(stereoDocument({{1, kFixtureType, rig.rom}, {2, kFixtureType, rig.rom}}, 8), {1, 2})));
    CHECK(fix.tap->exportMode() == 0);
    CHECK(fix.core->channelLayout().size() == 1);

    // Removing the peer re-enters the split, re-arming from scratch.
    rig.place(rearming(graphRequest(fixtureSplitDocument({1, kFixtureType, rig.rom}, "split"), {1}), 1, 1));
    CHECK(fix.tap->exportMode() == 1);
    CHECK(fix.core->channelLayout().size() == 2);
}

TEST_CASE("A re-arm restores and arms again, even with an unchanged document",
          "[audio][channelsplit][fixture]") {
    FixtureRig rig;
    Engine& eng = rig.eng;
    const Engine::GraphRequest split =
        rearming(graphRequest(fixtureSplitDocument({1, kFixtureType, rig.rom}, "split"), {1}), 1, 1);
    rig.place(split);
    const auto fix = placed(eng, 1);
    REQUIRE(fix.tap != nullptr);
    REQUIRE(fix.tap->exportMode() == 1);

    // Knock the tap off the mode the routing wants, behind the engine's back: only a re-arm (restore, then
    // arm again, resetting the capture streams) puts it back. Every edit that builds or drops a core, and
    // every routing change, re-arms, even one that leaves the document as it was.
    fix.tap->setExportMode(2);
    rig.place(split);
    CHECK(fix.tap->exportMode() == 1);
    CHECK(eng.systemCount() == 1);

    // The re-arm restored first, so it remembers the construct-time 0, never the 2 set behind the engine.
    rig.place(rearming(graphRequest(stereoDocument({{1, kFixtureType, rig.rom}}, 8), {1})));
    CHECK(fix.tap->exportMode() == 0);
}

TEST_CASE("A replacing fixture is armed afresh, never restored to the replaced core's mode",
          "[audio][channelsplit][fixture]") {
    FixtureRig rig;
    Engine& eng = rig.eng;
    const auto voices = graphRequest(
        fixtureSplitDocument({1, kFixtureType, rig.rom, R"("layout":"splitRef")"}, "voices"), {1});
    rig.place(rearming(voices, 1, 3));  // armed to 3, remembering 2 (its construct-time layout)
    const auto replaced = placed(eng, 1);
    REQUIRE(replaced.tap != nullptr);
    REQUIRE(replaced.tap->exportMode() == 3);

    rig.place(rearming(graphRequest(fixtureSplitDocument({2, kFixtureType, rig.rom}, "voices"), {2}), 2, 3));
    const auto fresh = placed(eng, 2);
    REQUIRE(fresh.tap != nullptr);
    CHECK(fresh.tap->exportMode() == 3);
    // Leaving the split puts back what THIS core was built with: the old core's 2 left with it.
    rig.place(rearming(graphRequest(stereoDocument({{2, kFixtureType, rig.rom}}, 8), {2})));
    CHECK(fresh.tap->exportMode() == 0);
}

TEST_CASE("A routing edit's plan and its tap arming take one ring slot, so they land together",
          "[audio][channelsplit][fixture]") {
    FixtureRig rig;
    Engine& eng = rig.eng;
    rig.place(rearming(graphRequest(stereoDocument({{1, kFixtureType, rig.rom}}, 8), {1})));
    const auto fix = placed(eng, 1);
    REQUIRE(fix.tap != nullptr);

    // The test thread is the audio thread from here: pushes only queue, and drainCommands applies them.
    eng.setAudioThreadOwns(true);
    DspCommand bpm;
    bpm.kind = DspCommand::Kind::SetBpm;
    bpm.setBpm = { 120.0 };
    std::size_t depth = 0;
    while (eng.pushCommand(bpm)) ++depth;
    eng.drainCommands();
    for (std::size_t i = 0; i + 1 < depth; ++i) REQUIRE(eng.pushCommand(bpm));

    // One slot left. Were the arming a command of its own it would be dropped here, and the wiring would run against
    // an unarmed tap.
    REQUIRE(eng.setGraph(
        rearming(graphRequest(fixtureSplitDocument({1, kFixtureType, rig.rom}, "split"), {1}), 1, 1)).ok);
    CHECK_FALSE(eng.pushCommand(bpm));
    eng.drainCommands();
    CHECK(fix.tap->exportMode() == 1);
    CHECK(fix.core->channelLayout().size() == 2);
    eng.setAudioThreadOwns(false);
}
