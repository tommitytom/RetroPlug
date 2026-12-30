// SystemNode<T> (docs/modular-graph-phase-b1-design.md section 3.1): a core run through its graph node must
// render exactly what an identical core renders driven directly through prepareForBlock /
// stepIfBelowTarget / finishBlock into zeroed lanes, bit for bit, for a lone system and a linked pair,
// across block sizes. Both cores power on in the same state (Deterministic.cpp) and hear the same input.
// The node's inputs (docs/modular-graph-phase-b3a-design.md section 3.1) are held the same way: what reaches a
// node's input must render what the core call it maps to renders, made directly; and the Game Boy's serialOut
// must carry what its core captured. Its settings and params are SystemNodeSettings.test.cpp's, a node building its
// own core SystemNodeResources.test.cpp's, and what a block costs and drains SystemNodeBlock.test.cpp's.
//
// The LSDj case leaves early on a run without the resources tree (as CI's) rather than failing.
//
// The consoles are mGB and the fixture console `consolefix`: the cases whose subject is a console pack's cores and
// nodes run in that pack's own test binary, on the SDK's node rig.
//
// Run via `pnpm test:plugin`.

#include <algorithm>
#include <cctype>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>

#include <catch2/catch_test_macros.hpp>

#include "ConsoleFixture.hpp"
#include "graph/Packages.hpp"
#include "GraphDocs.hpp"
#include "NodeRig.hpp"
#include "testing/SettingsOracle.hpp"
#include "testing/SystemTwin.hpp"
#include "host/engine/EngineInvoker.hpp"
#include "system/SystemBuild.hpp"
#include "system/InputCapacity.hpp"
#include "system/sameboy/InputTypes.hpp"  // GameboyButton
#include "system/sameboy/SameBoySystem.hpp"
#include "transport/MidiTypes.hpp"
#include "SystemNodeRig.hpp"

using rp::host::test::NodeRig;
using rp::host::test::readFile;

using namespace system_node_rig;

namespace {

using rp::testing::kBlocks;

}  // namespace

TEST_CASE("a lone Game Boy node renders its core's mix and stems bit for bit", "[engine-graph][system-node]") {
    SECTION("mix") {
        NodeRig rig(kRate);
        auto direct = mgb(1);
        REQUIRE(rig.set(R"({"nodes":[{"id":"gb","type":"rp.sameboy.gb","settings":{)" + rig.boot("rp.sameboy.gb", 1, kGbDmg) +
                        R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
                            "wires":[{"from":"gb.mix","to":"out.out.1-2"}]})").ok);
        Direct d({direct.get()}, 2, {{0, 1}});
        CHECK(compare(rig, d, 3.0) == "");
        CHECK(sounds(d));
    }
    SECTION("stems") {
        NodeRig rig(kRate);
        auto direct = mgb(1);
        std::string wires;
        for (int k = 1; k <= 4; ++k)
            wires += std::string(k > 1 ? "," : "") + R"({"from":"gb.ch)" + std::to_string(k) + R"(","to":"out.out.)" +
                     std::to_string(2 * k - 1) + "-" + std::to_string(2 * k) + R"("})";
        REQUIRE(rig.set(R"({"nodes":[{"id":"gb","type":"rp.sameboy.gb","settings":{)" + rig.boot("rp.sameboy.gb", 1, kGbDmg) +
                        R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2,2,2,2]}}],"wires":[)" + wires + "]}")
                    .ok);
        Direct d({direct.get()}, 8, {{0, 1, 2, 3, 4, 5, 6, 7}});
        CHECK(compare(rig, d, 3.0) == "");
        CHECK(sounds(d));
    }
}

TEST_CASE("a linked pair of Game Boys steps in lockstep, member by member", "[engine-graph][system-node]") {
    // Lockstep itself (members stepping round-robin so a cable byte crosses at its true instant) is only
    // observable with LSDj, which drives the cable: that is the fixture-only lsdj-link parity group. mGB is
    // an external-clock slave and never does, so what is pinned here is the wiring and its one audible
    // effect: a linked mGB's serial port belongs to the cable, so it hears no MIDI note.
    const auto doc = [](const std::string& a, const std::string& b, bool linked) {
        return R"({"nodes":[{"id":"a","type":"rp.sameboy.gb","settings":{)" + a +
               R"(}},{"id":"b","type":"rp.sameboy.gb","settings":{)" + b +
               R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2,2]}}],"wires":[)" +
               (linked ? R"({"from":"a.link","to":"b.link"},)" : "") +
               R"({"from":"a.mix","to":"out.out.1-2"},{"from":"b.mix","to":"out.out.3-4"}]})";
    };
    NodeRig rig(kRate);
    auto d1 = mgb(1), d2 = mgb(2);
    d1->linkPeers_ = {d2.get()};
    d2->linkPeers_ = {d1.get()};
    const std::string a = rig.boot("rp.sameboy.gb", 1, kGbDmg), b = rig.boot("rp.sameboy.gb", 2, kGbDmg);
    REQUIRE(rig.set(doc(a, b, true)).ok);
    auto* const graph1 = dynamic_cast<SameBoySystem*>(rig.builtCore(1));
    auto* const graph2 = dynamic_cast<SameBoySystem*>(rig.builtCore(2));
    REQUIRE(graph1 != nullptr);
    REQUIRE(graph2 != nullptr);
    // The document's link wire filled each graph core's peer list with the other.
    CHECK(graph1->linkPeers_ == std::vector<SameBoySystem*>{graph2});
    CHECK(graph2->linkPeers_ == std::vector<SameBoySystem*>{graph1});
    Direct d({d1.get(), d2.get()}, 4, {{0, 1}, {2, 3}});
    CHECK(compare(rig, d, 4.0, sendAt({d1.get(), d2.get(), graph1, graph2}, 2.0)) == "");
    CHECK(sounds(d));

    // A document without the wire unlinks them again.
    REQUIRE(rig.set(doc(a, b, false)).ok);
    CHECK(graph1->linkPeers_.empty());
    CHECK(graph2->linkPeers_.empty());

    // The note is the observable difference: a linked pair ignores it, an unlinked core plays it.
    auto x1 = mgb(1), x2 = mgb(2), lone = mgb(3);
    x1->linkPeers_ = {x2.get()};
    x2->linkPeers_ = {x1.get()};
    Direct linkedRun({x1.get(), x2.get()}, 4, {{0, 1}, {2, 3}});
    Direct loneRun({lone.get()}, 2, {{0, 1}});
    const auto send = sendAt({x1.get(), lone.get()}, 2.0);
    bool differed = false;
    for (std::uint64_t at = 0; at < static_cast<std::uint64_t>(4.0 * kRate); at += 512) {
        send(at);
        linkedRun.block(512);
        loneRun.block(512);
        differed = differed || std::memcmp(linkedRun.out.data[0].data(), loneRun.out.data[0].data(), 512 * sizeof(float)) != 0;
    }
    CHECK(differed);
}

TEST_CASE("a system node builds its core once, and destroys it when the plan that ran it goes",
          "[engine-graph][system-node]") {
    NodeRig rig(kRate);
    const std::string doc = R"({"nodes":[{"id":"gb","type":"rp.sameboy.gb","settings":{)" +
                            rig.boot("rp.sameboy.gb", 7, kGbDmg) + R"(}}],"wires":[]})";
    REQUIRE(rig.set(doc).ok);
    REQUIRE(rig.builtCore(7) != nullptr);
    CHECK(rig.built.size() == 1);
    REQUIRE(rig.set(doc).ok);  // the same document reuses the instance and its core
    CHECK(rig.released.empty());
    CHECK(rig.built.size() == 1);
    REQUIRE(rig.set(R"({"nodes":[],"wires":[]})").ok);
    rig.host->reclaim();
    CHECK(rig.released == std::vector<SystemId>{7});
    CHECK(rig.built.empty());
}

TEST_CASE("a lone fixture console renders its mix, and its voices when tapped, as its core does",
          "[engine-graph][system-node]") {
    // The template's lane packing through a node of a console with a tap: the mix as lanes 0 and 1, and a tapped
    // console's mono streams one host channel each, a stream's two lanes pointing at its one buffer. The fixture sounds
    // from the first note it is sent, so a node that wrote a lane wrong, or none, differs from its core at once.
    SECTION("mix") {
        NodeRig rig(kRate);
        auto direct = tone(1, 0);
        REQUIRE(rig.set(R"({"nodes":[{"id":"fix","type":"rp.consolefix.tone","settings":{)" +
                        rig.boot("rp.consolefix.tone", 1) +
                        R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
                            "wires":[{"from":"fix.mix","to":"out.out.1-2"}]})").ok);
        SystemBase* const graphCore = rig.builtCore(1);
        REQUIRE(graphCore != nullptr);
        Direct d({direct.get()}, 2, {{0, 1}});
        CHECK(compare(rig, d, 1.0, afterBoot(*direct, *graphCore, 0.2)) == "");
        CHECK(sounds(d));
    }
    SECTION("split: two voices, one host channel each") {
        NodeRig rig(kRate);
        auto direct = tone(1, 1);
        REQUIRE(rig.set(R"({"nodes":[{"id":"fix","type":"rp.consolefix.tone","settings":{)" +
                        rig.boot("rp.consolefix.tone", 1, toneLayout(1)) +
                        R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[1,1]}}],
                            "wires":[{"from":"fix.voice.a","to":"out.out.1"},{"from":"fix.voice.b","to":"out.out.2"}]})").ok);
        SystemBase* const graphCore = rig.builtCore(1);
        REQUIRE(graphCore != nullptr);
        Direct d({direct.get()}, 2, {{0, 0, 1, 1}});  // a mono stream's two lanes are one buffer
        CHECK(compare(rig, d, 1.0, afterBoot(*direct, *graphCore, 0.2)) == "");
        CHECK(sounds(d));
        // Voice B is an octave above voice A: the two channels are two streams, not one written twice.
        CHECK(d.out.data[0] != d.out.data[1]);
    }
}

// ---- inputs ----------------------------------------------------------------------------------------------------
// Each is the core call it maps to, made before the core runs, as the kernel stage made it before. The graph core
// hears its input through the node (a feed node's output wired to the input of the same name), the direct core
// through the call itself.

namespace {

using rp::host::test::Feed;

// A system node "sys" of `type`, its `settings` members (what rig.boot answers), its mix on a stereo host pair, and the
// feed's outputs wired to the system inputs of the same names.
std::string fedDocument(const char* type, const std::string& settings, const std::vector<std::string>& inputs) {
    std::string wires = R"({"from":"sys.mix","to":"out.out.1-2"})";
    for (const auto& in : inputs) wires += R"(,{"from":"feed.)" + in + R"(","to":"sys.)" + in + R"("})";
    return R"({"nodes":[{"id":"feed","type":"rp.test.feed"},{"id":"sys","type":")" + std::string(type) +
           R"(","settings":{)" + settings +
           R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],"wires":[)" + wires + "]}";
}

::MidiEvent midiEvent(std::uint32_t frame, const std::vector<std::uint8_t>& bytes) {
    ::MidiEvent ev{};
    ev.frame = frame;
    ev.size = static_cast<std::uint32_t>(bytes.size());
    for (std::size_t j = 0; j < bytes.size() && j < ::MidiEvent::kDataSize; ++j) ev.data[j] = bytes[j];
    return ev;
}

const std::vector<std::uint8_t> kNoteOn60{0x90, 60, 100};

const std::vector<std::uint8_t> kNoteOn64{0x90, 64, 100};

const std::vector<std::uint8_t> kNoteOff72{0x80, 72, 0};  // a note nothing plays, so nothing of its own to hear

}  // namespace

TEST_CASE("a system node's inputs reach its core as the calls they map to, bit for bit", "[engine-graph][system-node][inputs]") {
    // `heard`: where the direct core first differed from an identical one that heard nothing, so the input was
    // audible, and the graph core matching the direct one means the node delivered it.
    std::uint64_t heard = kNever;

    SECTION("serialIn: one pushSerialIn per byte, at the message's frame") {
        NodeRig rig(kRate);
        auto direct = mgb(1), control = mgb(1);
        REQUIRE(rig.set(fedDocument("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, kGbDmg), {"serialIn"})).ok);
        Feed& feed = rig.node<Feed>("feed");
        Direct d({direct.get()}, 2, {{0, 1}}), c({control.get()}, 2, {{0, 1}});
        CHECK(compare(rig, d, 4.0, once(2.0, [&] {
                  feed.next[Feed::SerialIn].push_back({10, kNoteOn60});
                  for (std::uint8_t b : kNoteOn60) direct->pushSerialIn(10, b);
              }), &c, &heard) == "");
        CHECK(heard != kNever);
    }
    // The fixture console takes MIDI, raw bytes and presses in one counted queue it consumes as the block runs, and
    // sounds from any note-on, so each input here is audible the block it lands in.
    SECTION("midi: a channel message through onMidi") {
        NodeRig rig(kRate);
        auto direct = tone(1), control = tone(1);
        REQUIRE(rig.set(fedDocument("rp.consolefix.tone", rig.boot("rp.consolefix.tone", 1), {"midi"})).ok);
        Feed& feed = rig.node<Feed>("feed");
        Direct d({direct.get()}, 2, {{0, 1}}), c({control.get()}, 2, {{0, 1}});
        CHECK(compare(rig, d, 1.0, once(0.3, [&] {
                  feed.next[Feed::Midi].push_back({20, kNoteOn60});
                  const ::MidiEvent ev = midiEvent(20, kNoteOn60);
                  direct->onMidi(&ev, 1);
              }), &c, &heard) == "");
        CHECK(heard != kNever);
    }
    SECTION("midi: a message longer than a MidiEvent holds goes down the core's byte path, unframed") {
        NodeRig rig(kRate);
        auto direct = tone(1), control = tone(1);
        REQUIRE(rig.set(fedDocument("rp.consolefix.tone", rig.boot("rp.consolefix.tone", 1), {"midi"})).ok);
        SystemBase* const graphCore = rig.builtCore(1);
        REQUIRE(graphCore != nullptr);
        Feed& feed = rig.node<Feed>("feed");
        Direct d({direct.get()}, 2, {{0, 1}}), c({control.get()}, 2, {{0, 1}});
        const std::vector<std::uint8_t> run{0x90, 60, 100, 0x90, 64, 100};  // two notes as one run
        CHECK(compare(rig, d, 1.0, once(0.3, [&] {
                  feed.next[Feed::Midi].push_back({0, run});
                  direct->pushCoreBytes(0, run.data(), run.size(), false);
              }), &c, &heard) == "");
        CHECK(heard != kNever);
        // The run reached the core whole, as one run of six bytes, and both its notes were parsed (the last sounds).
        CHECK(ramByte(*graphCore, rp::consolefix::kRamLastSize) == run.size());
        CHECK(ramByte(*graphCore, rp::consolefix::kRamMessages) == 1);
        CHECK(ramByte(*graphCore, rp::consolefix::kRamNote) == 64);
    }
    SECTION("bytes: pushCoreBytes, the flush flag riding RP_MESSAGE_FLUSH") {
        NodeRig rig(kRate);
        auto direct = tone(1), control = tone(1);
        REQUIRE(rig.set(fedDocument("rp.consolefix.tone", rig.boot("rp.consolefix.tone", 1), {"bytes"})).ok);
        Feed& feed = rig.node<Feed>("feed");
        Direct d({direct.get()}, 2, {{0, 1}}), c({control.get()}, 2, {{0, 1}});
        // A note, then a flushed message that drops it before it plays; a second, unflushed note plays.
        auto first = once(0.3, [&] {
            feed.next[Feed::Bytes].push_back({0, kNoteOn60});
            feed.next[Feed::Bytes].push_back({10, kNoteOff72, RP_MESSAGE_FLUSH});
            direct->pushCoreBytes(0, kNoteOn60.data(), kNoteOn60.size(), false);
            direct->pushCoreBytes(10, kNoteOff72.data(), kNoteOff72.size(), true);
        });
        auto second = once(0.7, [&] {
            feed.next[Feed::Bytes].push_back({0, kNoteOn64});
            direct->pushCoreBytes(0, kNoteOn64.data(), kNoteOn64.size(), false);
        });
        CHECK(compare(rig, d, 1.2, [&](std::uint64_t at) { first(at); second(at); }, &c, &heard) == "");
        CHECK(heard >= static_cast<std::uint64_t>(0.7 * kRate));
        CHECK(heard != kNever);
    }
    SECTION("buttons: [button, down] through pressButton") {
        NodeRig rig(kRate);
        auto direct = tone(1), control = tone(1);
        REQUIRE(rig.set(fedDocument("rp.consolefix.tone", rig.boot("rp.consolefix.tone", 1), {"buttons"})).ok);
        SystemBase* const graphCore = rig.builtCore(1);
        REQUIRE(graphCore != nullptr);
        Feed& feed = rig.node<Feed>("feed");
        Direct d({direct.get()}, 2, {{0, 1}}), c({control.get()}, 2, {{0, 1}});
        // Button 0 retriggers the last note once one has sounded: every core is played a note and released it in
        // one block (so the gate is shut and nothing was heard), and the button is held (through the input, for the
        // graph core) only where it plays.
        const std::uint8_t button = 0;
        auto prime = once(0.1, [&] {
            for (SystemBase* s : {static_cast<SystemBase*>(direct.get()), graphCore, static_cast<SystemBase*>(control.get())}) {
                noteOn(*s, 0, 60);
                const ::MidiEvent off = midiEvent(0, {0x80, 60, 0});
                s->onMidi(&off, 1);
            }
        });
        auto start = once(0.3, [&] {
            feed.next[Feed::Buttons].push_back({0, {button, 1}});
            direct->pressButton(button, true);
        });
        auto release = once(0.7, [&] {
            feed.next[Feed::Buttons].push_back({0, {button, 0}});
            direct->pressButton(button, false);
        });
        CHECK(compare(rig, d, 1.0, [&](std::uint64_t at) { prime(at); start(at); release(at); }, &c, &heard) == "");
        CHECK(heard != kNever);
        CHECK(ramByte(*graphCore, rp::consolefix::kRamButtons) == 0);  // released again
    }
    SECTION("in fan-out order: midi before bytes, so a flushed message drops the MIDI queued ahead of it") {
        // The one order a core can show: on the fixture both land in one queue. serialIn goes first and buttons last,
        // as the kernel stage fanned them out, but no core takes two of those in one queue.
        NodeRig rig(kRate);
        auto direct = tone(1), control = tone(1);
        REQUIRE(rig.set(fedDocument("rp.consolefix.tone", rig.boot("rp.consolefix.tone", 1), {"midi", "bytes"})).ok);
        Feed& feed = rig.node<Feed>("feed");
        Direct d({direct.get()}, 2, {{0, 1}}), c({control.get()}, 2, {{0, 1}});
        auto first = once(0.3, [&] {
            feed.next[Feed::Midi].push_back({0, kNoteOn60});
            feed.next[Feed::Bytes].push_back({0, kNoteOff72, RP_MESSAGE_FLUSH});
            const ::MidiEvent ev = midiEvent(0, kNoteOn60);
            direct->onMidi(&ev, 1);
            direct->pushCoreBytes(0, kNoteOff72.data(), kNoteOff72.size(), true);
        });
        auto second = once(0.7, [&] {
            feed.next[Feed::Midi].push_back({0, kNoteOn64});
            const ::MidiEvent ev = midiEvent(0, kNoteOn64);
            direct->onMidi(&ev, 1);
        });
        CHECK(compare(rig, d, 1.2, [&](std::uint64_t at) { first(at); second(at); }, &c, &heard) == "");
        CHECK(heard >= static_cast<std::uint64_t>(0.7 * kRate));
        CHECK(heard != kNever);
    }
}

TEST_CASE("a system node skips an empty midi or bytes message and a short buttons payload, and takes what follows",
          "[engine-graph][system-node][inputs]") {
    // As the kernel stage skipped them: nothing reaches the core for the message skipped, and the input's later
    // messages still do. `heard` as above.
    std::uint64_t heard = kNever;

    SECTION("midi: an empty message, then a note") {
        NodeRig rig(kRate);
        auto direct = tone(1), control = tone(1);
        REQUIRE(rig.set(fedDocument("rp.consolefix.tone", rig.boot("rp.consolefix.tone", 1), {"midi"})).ok);
        SystemBase* const graphCore = rig.builtCore(1);
        REQUIRE(graphCore != nullptr);
        Feed& feed = rig.node<Feed>("feed");
        Direct d({direct.get()}, 2, {{0, 1}}), c({control.get()}, 2, {{0, 1}});
        CHECK(compare(rig, d, 1.0, once(0.3, [&] {
                  feed.next[Feed::Midi] = {{0, {}}, {20, kNoteOn60}};
                  const ::MidiEvent ev = midiEvent(20, kNoteOn60);
                  direct->onMidi(&ev, 1);
              }), &c, &heard) == "");
        CHECK(heard != kNever);
        // The note's run is the only one the core consumed (the fixture drops an empty run itself, so this holds the
        // delivery of the note, not the node's skip).
        CHECK(ramByte(*graphCore, rp::consolefix::kRamMessages) == 1);
    }
    SECTION("bytes: a note, then an empty flushed message") {
        NodeRig rig(kRate);
        auto direct = tone(1), control = tone(1);
        REQUIRE(rig.set(fedDocument("rp.consolefix.tone", rig.boot("rp.consolefix.tone", 1), {"bytes"})).ok);
        SystemBase* const graphCore = rig.builtCore(1);
        REQUIRE(graphCore != nullptr);
        Feed& feed = rig.node<Feed>("feed");
        Direct d({direct.get()}, 2, {{0, 1}}), c({control.get()}, 2, {{0, 1}});
        CHECK(compare(rig, d, 1.0, once(0.3, [&] {
                  // The flush comes last: delivered, it would drop the note queued ahead of it and nothing would sound.
                  feed.next[Feed::Bytes] = {{0, kNoteOn60}, {0, {}, RP_MESSAGE_FLUSH}};
                  direct->pushCoreBytes(0, kNoteOn60.data(), kNoteOn60.size(), false);
              }), &c, &heard) == "");
        CHECK(heard != kNever);
        CHECK(rig.traced.size() == 1);  // the note's bytes, and nothing for the empty message
        CHECK(ramByte(*graphCore, rp::consolefix::kRamMessages) == 1);
    }
    SECTION("buttons: a payload shorter than [button, down] presses nothing") {
        // Two one-byte payloads, button 0's code then a 1: read past its end, the first would be [0, 1], a press that
        // retriggers the last note. Every core is played a note and released it (the gate shut, nothing heard), and
        // none a press, so all three render alike.
        NodeRig rig(kRate);
        auto direct = tone(1), control = tone(1);
        REQUIRE(rig.set(fedDocument("rp.consolefix.tone", rig.boot("rp.consolefix.tone", 1), {"buttons"})).ok);
        SystemBase* const graphCore = rig.builtCore(1);
        REQUIRE(graphCore != nullptr);
        Feed& feed = rig.node<Feed>("feed");
        Direct d({direct.get()}, 2, {{0, 1}}), c({control.get()}, 2, {{0, 1}});
        auto prime = once(0.1, [&] {
            for (SystemBase* s : {static_cast<SystemBase*>(direct.get()), graphCore, static_cast<SystemBase*>(control.get())}) {
                noteOn(*s, 0, 60);
                const ::MidiEvent off = midiEvent(0, {0x80, 60, 0});
                s->onMidi(&off, 1);
            }
        });
        auto shorts = once(0.3, [&] { feed.next[Feed::Buttons] = {{0, {0}}, {0, {1}}}; });
        CHECK(compare(rig, d, 1.0, [&](std::uint64_t at) { prime(at); shorts(at); }, &c, &heard) == "");
        CHECK(heard == kNever);
        CHECK(ramByte(*graphCore, rp::consolefix::kRamButtons) == 0);
        CHECK(graphCore->inputAccepted() == 6);  // the primed note's two messages and nothing from the presses
    }
}

TEST_CASE("a linked Game Boy takes its inputs in prepare, before its group steps", "[engine-graph][system-node][inputs]") {
    // A coupled member is never processed, only prepared, stepped and finished, so its inputs are applied at the top
    // of prepare. Seen in the core's queues right after the block: a linked core's serial port belongs to the cable,
    // so the byte is still queued; the press was taken while the group stepped, so it was queued before the first step.
    NodeRig rig(kRate);
    auto d1 = mgb(1), d2 = mgb(2);
    d1->linkPeers_ = {d2.get()};
    d2->linkPeers_ = {d1.get()};
    REQUIRE(rig.set(std::string(R"({"nodes":[{"id":"feed","type":"rp.test.feed"},{"id":"a","type":"rp.sameboy.gb","settings":{)") +
                    rig.boot("rp.sameboy.gb", 1, kGbDmg) + R"(}},{"id":"b","type":"rp.sameboy.gb","settings":{)" +
                    rig.boot("rp.sameboy.gb", 2, kGbDmg) +
                    R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2,2]}}],"wires":[
                        {"from":"a.link","to":"b.link"},{"from":"a.mix","to":"out.out.1-2"},{"from":"b.mix","to":"out.out.3-4"},
                        {"from":"feed.serialIn","to":"a.serialIn"},{"from":"feed.buttons","to":"a.buttons"}]})")
                .ok);
    auto* const graph1 = dynamic_cast<SameBoySystem*>(rig.builtCore(1));
    REQUIRE(graph1 != nullptr);
    Feed& feed = rig.node<Feed>("feed");
    Direct d({d1.get(), d2.get()}, 4, {{0, 1}, {2, 3}});
    Lanes graph(4);
    const rp_transport t{kRate, 120.0, 0.0, 0};
    const auto start = static_cast<std::uint8_t>(GameboyButton::Start);
    for (int b = 0; b < 48; ++b) {
        const bool send = b == 40;
        if (send) {
            feed.next[Feed::SerialIn].push_back({0, {0x90}});
            feed.next[Feed::Buttons].push_back({0, {start, 1}});
            d1->pushSerialIn(0, 0x90);
            d1->pressButton(start, true);
        }
        rig.host->processBlock(1024, t, graph.ptrs.data(), 4);
        d.block(1024);
        for (std::size_t c = 0; c < 4; ++c) REQUIRE(std::memcmp(graph.data[c].data(), d.out.data[c].data(), 1024 * sizeof(float)) == 0);
        if (!send) continue;
        REQUIRE(graph1->serialIn_.size() == 1);
        REQUIRE(d1->serialIn_.size() == 1);
        std::uint8_t front = 0;
        REQUIRE(graph1->peekSerialByte(front));
        CHECK(front == 0x90);
        CHECK(graph1->serialIn_.front().offset == d1->serialIn_.front().offset);
        CHECK(graph1->pendingButtons_.empty());
        CHECK(d1->pendingButtons_.empty());
    }
}

TEST_CASE("the Game Boy's serialOut carries what its core captured this block, each byte at the frame its core "
          "completed it, and leaves the log",
          "[engine-graph][system-node][inputs]") {
    // mGB holds its serial port in external-clock receive, so once MI.OUT capture is armed the engine clocks a byte
    // out of it every eight frames. Each byte goes out a byte a message at the frame the core completed it, a byte
    // stamped at or past the block's end (completed in its last sample, or past it) at the block's last frame. The
    // node copies the core's log rather than draining it: the core clears it at its next prepareForBlock.
    NodeRig rig(kRate);
    REQUIRE(rig.set(R"({"nodes":[{"id":"gb","type":"rp.sameboy.gb","settings":{)" +
                    rig.boot("rp.sameboy.gb", 1, R"("model":"dmgB","fastBoot":false,"serialOutCapture":"drive")") +
                    R"(}},{"id":"probe","type":"rp.test.probe"},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
                        "wires":[{"from":"gb.mix","to":"out.out.1-2"},{"from":"gb.serialOut","to":"probe.bytes"}]})")
                .ok);
    auto* const gb = dynamic_cast<SameBoySystem*>(rig.builtCore(1));
    REQUIRE(gb != nullptr);
    Probe& probe = rig.node<Probe>("probe");
    Lanes graph(2);
    const rp_transport t{kRate, 120.0, 0.0, 0};
    std::size_t captured = 0, atOrPastEnd = 0;
    for (std::size_t b = 0; b < 160; ++b) {
        const std::uint32_t frames = kBlocks[b % kBlocks.size()];
        rig.host->processBlock(frames, t, graph.ptrs.data(), 2);
        std::vector<std::pair<std::uint32_t, std::uint8_t>> log, carried;
        for (const auto& [frame, byte] : gb->serialOutLog_) {
            log.emplace_back(std::min(frame, frames - 1), byte);
            atOrPastEnd += frame >= frames;
        }
        bool eachAlone = true, inside = true;
        for (const auto& m : probe.bytes) {
            eachAlone = eachAlone && m.data.size() == 1;
            inside = inside && m.frame < frames;
            if (!m.data.empty()) carried.emplace_back(m.frame, m.data[0]);
        }
        INFO("block " << b);
        CHECK(eachAlone);
        CHECK(inside);  // every message lies inside the block that carries it
        CHECK(carried == log);
        captured += log.size();
    }
    CHECK(captured > 0);
    CHECK(atOrPastEnd > 0);  // the core stamped a byte at or past a block's end, so the clamp ran
}

TEST_CASE("a Game Boy whose capture listens is never clocked: mGB, waiting on an external clock, sends nothing",
          "[engine-graph][system-node][inputs]") {
    // Listen captures only the bytes a Game Boy clocks out itself (master sync's LSDj). mGB holds its port in
    // external-clock receive, which Drive clocks a bit an audio frame (the case above); listening, nothing clocks it.
    NodeRig rig(kRate);
    REQUIRE(rig.set(R"({"nodes":[{"id":"gb","type":"rp.sameboy.gb","settings":{)" +
                    rig.boot("rp.sameboy.gb", 1, R"("model":"dmgB","fastBoot":false,"serialOutCapture":"listen")") +
                    R"(}},{"id":"probe","type":"rp.test.probe"},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
                        "wires":[{"from":"gb.mix","to":"out.out.1-2"},{"from":"gb.serialOut","to":"probe.bytes"}]})")
                .ok);
    auto* const gb = dynamic_cast<SameBoySystem*>(rig.builtCore(1));
    REQUIRE(gb != nullptr);
    Probe& probe = rig.node<Probe>("probe");
    Lanes graph(2);
    const rp_transport t{kRate, 120.0, 0.0, 0};
    for (std::size_t b = 0; b < 160; ++b) {
        rig.host->processBlock(kBlocks[b % kBlocks.size()], t, graph.ptrs.data(), 2);
        INFO("block " << b);
        CHECK(gb->serialOutLog_.empty());
        CHECK(probe.bytes.empty());
    }
}

TEST_CASE("a capture-mode switch drops the Game Boy's half-assembled serial-out byte, and a same-mode call keeps it",
          "[engine-graph][system-node][inputs]") {
    // Drive clocks mGB's port a bit an audio frame, so a block whose length is not a multiple of eight ends with a
    // byte part-assembled. Kept across a switch, those bits would make every later byte straddle two transfers; the
    // store re-sends the mode on every lsdj-sync config edit, which must leave MI.OUT's partial byte alone.
    NodeRig rig(kRate);
    REQUIRE(rig.set(R"({"nodes":[{"id":"gb","type":"rp.sameboy.gb","settings":{)" +
                    rig.boot("rp.sameboy.gb", 1, R"("model":"dmgB","fastBoot":false,"serialOutCapture":"drive")") +
                    R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
                        "wires":[{"from":"gb.mix","to":"out.out.1-2"}]})")
                .ok);
    auto* const gb = dynamic_cast<SameBoySystem*>(rig.builtCore(1));
    REQUIRE(gb != nullptr);
    Lanes graph(2);
    const rp_transport t{kRate, 120.0, 0.0, 0};
    bool partial = false;
    for (std::size_t b = 0; b < 160 && !partial; ++b) {
        rig.host->processBlock(kBlocks[b % kBlocks.size()], t, graph.ptrs.data(), 2);
        partial = gb->serialOutBits_ != 0;
    }
    REQUIRE(partial);
    const std::uint8_t byte = gb->serialOutByte_;
    const int bits = gb->serialOutBits_;
    gb->setSerialOutCapture(SerialOutCapture::Drive);
    CHECK(gb->serialOutByte_ == byte);
    CHECK(gb->serialOutBits_ == bits);
    gb->setSerialOutCapture(SerialOutCapture::Listen);
    CHECK(gb->serialOutByte_ == 0);
    CHECK(gb->serialOutBits_ == 0);
}

TEST_CASE("a system node records what its bytes input feeds the core in the engine's sync trace", "[engine-graph][system-node][inputs]") {
    // As the kernel stage recorded its core-bytes sink: the bytes input only, an empty message skipped, and a long
    // MIDI message (which also goes down the core's byte path) not at all.
    NodeRig rig(kRate);
    REQUIRE(rig.set(fedDocument("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, kGbDmg), {"midi", "bytes"})).ok);
    Feed& feed = rig.node<Feed>("feed");
    feed.next[Feed::Bytes] = {{5, {1, 2, 3}}, {7, {}}};
    feed.next[Feed::Midi] = {{0, {0x90, 60, 100, 0x90, 64, 100}}};
    Lanes graph(2);
    const rp_transport t{kRate, 120.0, 0.0, 0};
    rig.host->processBlock(64, t, graph.ptrs.data(), 2);
    REQUIRE(rig.traced.size() == 1);
    CHECK(rig.traced[0].frame == 5);
    CHECK(rig.traced[0].data == std::vector<std::uint8_t>{1, 2, 3});
}
