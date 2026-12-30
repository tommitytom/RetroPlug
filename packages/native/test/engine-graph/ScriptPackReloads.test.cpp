// Reloading a script node pack (docs/modular-graph-phase-c1-design.md sections 4 to 7): loaded again, its placed nodes
// rebuild on the new code while every other node keeps its instance and its state (the running plan's tap included), a
// reload whose replan is refused leaves the types a document can name and the running plan as they were, the generation
// it built discarded: freed within the call, or, when under an audio thread the refused plan made a fresh instance of
// it, held until that instance's record comes back; and the generation a reload replaced is freed on the control thread
// once its records are back: within the call when no audio thread runs, else at the first reclaim after, every load
// reclaiming first.
//
// Run via `pnpm test:plugin engine-graph`, or `build/bin/retroplug-engine-graph-test "[reload]"`.

#include <atomic>
#include <chrono>
#include <compare>
#include <cstdint>
#include <cstdlib>
#include <string>
#include <thread>
#include <utility>
#include <vector>

#include <catch2/catch_test_macros.hpp>

#include "FakeSurfaceLink.hpp"
#include "GraphDocs.hpp"
#include "NodeRig.hpp"
#include "ScriptRig.hpp"
#include "TestDevices.hpp"
#include "graph/Descriptor.hpp"
#include "host/engine/DspCommand.hpp"
#include "host/engine/Engine.hpp"
#include "host/script/ScriptHost.hpp"
#include "system/SystemBase.hpp"
#include "ScriptPacksRig.hpp"

using rp::host::ScriptHost;
using rp::host::test::DocExtras;
using rp::host::test::docNode;
using rp::host::test::docWire;
using rp::host::test::graphRequest;
using rp::host::test::stereoDocument;

using namespace script_packs_rig;

namespace {

// A node, `id`, that sends [tag, n] every block, n its block count: which code runs, and whether its instance, and so
// its count, carried on.
std::string tally(const std::string& id, int tag) {
    return "toy.define('" + id + "', [toy.output('out')], function () {\n"
           "  var n = 0;\n"
           "  return { process: function (b) { b.send('out', 0, [" + std::to_string(tag) + ", ++n & 0x7f]); } };\n"
           "});\n";
}

// The pack `id` at `generation` among `packs`, or null.
const ScriptHost::PackInfo* findPack(const std::vector<ScriptHost::PackInfo>& packs, const std::string& id,
                                     std::uint32_t generation) {
    for (const auto& p : packs)
        if (p.id == id && p.generation == generation) return &p;
    return nullptr;
}

// Until `done()`, for at most ten seconds (the block thread is someone else); whether it came.
template <class Done>
bool waitUntil(Done&& done) {
    const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(10);
    while (!done() && std::chrono::steady_clock::now() < deadline)
        std::this_thread::sleep_for(std::chrono::milliseconds(1));
    return done();
}

}  // namespace

TEST_CASE("a pack reloads while its nodes run: they rebuild on its new code, fresh, while another pack's node and a "
          "built-in one keep their instances and their state, and the old generation is freed within the call",
          "[script][packs][reload]") {
    // The control surface the built-in session paints: attached throughout, its LED stream read back off the link.
    // Declared before the Engine so it outlives the plan it is installed into (DeviceRegistry.hpp's rule): the plan's
    // teardown destroys its nodes, and each one hands the link back on the way.
    rp::host::test::FakeSurfaceLink surface;
    Engine e(kRate);
    rp::host::test::installSurface(e, surface);
    load(e, "test.keep", toys(tally("test.keep.count", 1)));
    load(e, "test.code", toys(transposer("test.code.shift", 12) + tally("test.code.count", 2)));
    // Beside them the built-in controller session, which takes the control surface (Programmer mode, a full paint) on
    // the block it first sees one attached, and only then: a session made again takes it again.
    const auto request = [](const std::string& session) {
        return document({docNode("midi-in", "rp.host.midi-in"), docNode("shift", "test.code.shift"),
                         docNode("keep", "test.keep.count"), docNode("count", "test.code.count"), midiOut("1,2,3"),
                         docNode("surface-in", "rp.launchpad.surface-in"),
                         // The app the document runs, named: the node itself names none (the products' app modules
                         // contribute them, and the script bundle registers what the manifests declare).
                         docNode(session, "rp.launchpad.session", R"({"app":"lsdj-midimap"})"),
                         docNode("surface-out", "rp.launchpad.surface-out")},
                        {docWire("midi-in.midi", "shift.in"), docWire("shift.out", "midi-out.in1"),
                         docWire("keep.out", "midi-out.in2"), docWire("count.out", "midi-out.in3"),
                         docWire("surface-in.in", session + ".controllerIn"),
                         docWire("surface-in.connected", session + ".controllerConnected"),
                         docWire(session + ".controllerOut", "surface-out.out")});
    };
    // A block, with the LED stream the session wrote cleared first, and how many messages it wrote.
    const auto ledBlock = [&](bool note) {
        surface.outputs.clear();
        const auto out = note ? block(e, {{3, kNote}}) : block(e);
        return std::make_pair(out, surface.outputs.size());
    };
    place(e, request("session"));
    {
        const auto [out, leds] = ledBlock(true);
        CHECK(out == sorted({{1, 3, {0x90, 72, 100}}, {2, 0, {1, 1}}, {3, 0, {2, 1}}}));
        CHECK(leds > 0);
    }
    for (std::uint8_t n = 2; n <= 3; ++n) {
        INFO("block " << int{n});
        const auto [out, leds] = ledBlock(false);
        CHECK(out == sorted({{2, 0, {1, n}}, {3, 0, {2, n}}}));
        CHECK(leds == 0);
    }
    const std::uint32_t instances = e.scriptInstances();
    const std::size_t types = e.nodeTypeCount();

    const auto reloaded = load(e, "test.code", toys(transposer("test.code.shift", -12) + tally("test.code.count", 3)));
    CHECK(reloaded.error.empty());
    CHECK(reloaded.errors.empty());
    REQUIRE(reloaded.types.size() == 2);
    CHECK(reloaded.types[0].id == "test.code.shift");
    CHECK(reloaded.types[1].id == "test.code.count");
    // No audio thread runs, so the replan released the old generation's nodes there and then, and the generation went
    // within the call: its runtimes, and its entries in the registry.
    CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.keep#1", "test.code#2"});
    CHECK(e.retiredNodeTypeCount() == 0);
    CHECK(e.nodeTypeCount() == types);
    CHECK(e.scriptInstances() == instances);
    const auto packs = e.scriptPacks();
    REQUIRE(packs.size() == 3);
    CHECK(packs[2].standing == ScriptHost::PackStanding::Current);
    CHECK(packs[2].records == 2);
    CHECK(packs[1].records == 1);
    CHECK(packs[0].records == 1);  // the session

    // The pack's nodes on the new code, counting from 1 again; the other pack's count carrying on, unbroken; the
    // session not taking the surface again.
    {
        const auto [out, leds] = ledBlock(true);
        CHECK(out == sorted({{1, 3, {0x90, 48, 100}}, {2, 0, {1, 4}}, {3, 0, {3, 1}}}));
        CHECK(leds == 0);
    }
    {
        const auto [out, leds] = ledBlock(false);
        CHECK(out == sorted({{2, 0, {1, 5}}, {3, 0, {3, 2}}}));
        CHECK(leds == 0);
    }
    // Where a session made again does take it: the same document with the session under another id.
    place(e, request("session2"));
    {
        const auto [out, leds] = ledBlock(false);
        CHECK(out == sorted({{2, 0, {1, 6}}, {3, 0, {3, 3}}}));
        CHECK(leds > 0);
    }
    CHECK(e.scriptThrows() == 0);
    CHECK(e.faultCount() == 0);
}

namespace {

// A reload of `id` from `source` refused, changing nothing: `why` in its error and the planner's first error `code` at
// `node` (no planner error when `code` is empty: refused before any replan), no types listed, and the packs, the
// registry and the script instances as they were.
void refusedReload(Engine& e, const std::string& id, const std::string& source, const std::string& why,
                   const std::string& code = "", const std::string& node = "") {
    const auto packsBefore = packIds(e);
    const std::size_t typesBefore = e.nodeTypeCount();
    const std::uint32_t instances = e.scriptInstances();
    const auto r = e.loadScriptPack(id, source);
    INFO(id << ": " << r.error);
    CHECK_FALSE(r.ok);
    CHECK(r.error.find(why) != std::string::npos);
    CHECK(r.types.empty());
    if (code.empty()) {
        CHECK(r.errors.empty());
    } else {
        REQUIRE_FALSE(r.errors.empty());
        CHECK(r.errors[0].code == code);
        CHECK(r.errors[0].nodeId == node);
        CHECK(r.error.find(r.errors[0].message) != std::string::npos);
    }
    CHECK(packIds(e) == packsBefore);
    CHECK(e.nodeTypeCount() == typesBefore);
    CHECK(e.retiredNodeTypeCount() == 0);
    CHECK(e.scriptInstances() == instances);
}

}  // namespace

TEST_CASE("a reload refused changes nothing, the old code running on with its state: the new settings check refusing "
          "the document's settings, a type the document places gone, a type another pack holds, a source that does not "
          "load; and a type a reload adds places",
          "[script][packs][reload]") {
    Engine e(kRate);
    load(e, "test.code", toys(transposer("test.code.shift", 12) + tally("test.code.count", 2)));
    load(e, "test.code.sub", toys(tally("test.code.sub.x", 5)));
    place(e, document({docNode("midi-in", "rp.host.midi-in"), docNode("shift", "test.code.shift"),
                       docNode("count", "test.code.count"), midiOut("1,2")},
                      {docWire("midi-in.midi", "shift.in"), docWire("shift.out", "midi-out.in1"),
                       docWire("count.out", "midi-out.in2")}));
    // The old code, its instances kept: up an octave, and [2, n] with n carrying on.
    std::uint8_t n = 0;
    const auto oldCodeRuns = [&] {
        ++n;
        CHECK(block(e, {{3, kNote}}) == sorted({{1, 3, {0x90, 72, 100}}, {2, 0, {2, n}}}));
    };
    oldCodeRuns();

    // Every type kept, but test.code.shift's settings check wants a gain, which the document's settings do not give.
    refusedReload(e, "test.code", toys(transposer("test.code.shift", 7) + tally("test.code.count", 3) + R"JS(
globalThis.__rp_scriptNodes[0].parseSettings = function (raw) {
  if (!raw || typeof raw.gain !== "number") throw new Error("test.code.shift takes a gain");
  return raw;
};
)JS"),
                  "test.code.shift takes a gain", "settings-invalid", "shift");
    oldCodeRuns();
    // test.code.count gone.
    refusedReload(e, "test.code", toys(transposer("test.code.shift", 7)),
                  "no node type \"test.code.count\" is registered", "unknown-type", "count");
    oldCodeRuns();
    // A type in its namespace that the pack whose id runs on into it holds (test.code.sub's).
    refusedReload(e, "test.code",
                  toys(transposer("test.code.shift", 7) + tally("test.code.count", 3) + tally("test.code.sub.x", 6)),
                  "the registry refused the pack's types: node type \"test.code.sub.x\" is already registered");
    oldCodeRuns();
    // Refused before it is a generation: a compile error, a top level that throws, a type outside its namespace.
    refusedReload(e, "test.code", "var x = ;", "the source does not compile: line 1: SyntaxError");
    refusedReload(e, "test.code", toys(transposer("test.code.shift", 7) + "throw new Error('not this one');"),
                  "chunk 0: Error: not this one");
    refusedReload(e, "test.code", toys(transposer("test.other.shift", 7)), "is outside pack \"test.code\"");
    oldCodeRuns();
    CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.code#1", "test.code.sub#1"});

    // One that adds a type: the placed nodes rebuild on it (the count from 1 again), and the new type places.
    const auto added = load(e, "test.code", toys(transposer("test.code.shift", 12) + tally("test.code.count", 2) +
                                                tally("test.code.extra", 9)));
    REQUIRE(added.types.size() == 3);
    CHECK(added.types[2].id == "test.code.extra");
    // Numbered past the five refused above that were built: the generations the id's loads gave never come again.
    CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.code.sub#1", "test.code#7"});
    CHECK(block(e, {{3, kNote}}) == sorted({{1, 3, {0x90, 72, 100}}, {2, 0, {2, 1}}}));
    place(e, document({docNode("count", "test.code.count"), docNode("extra", "test.code.extra"), midiOut("2,3")},
                      {docWire("count.out", "midi-out.in1"), docWire("extra.out", "midi-out.in2")}));
    CHECK(block(e) == sorted({{2, 0, {2, 2}}, {3, 0, {9, 1}}}));
    CHECK(e.scriptThrows() == 0);
    CHECK(e.faultCount() == 0);
}

TEST_CASE("a placed node whose settings check fails refuses a reload of another pack the running document places "
          "beside it, that pack's old code running on, until the failing node's own pack is reloaded",
          "[script][packs][reload][jobs]") {
    // test.stuck's node starts a chain of promise jobs that never ends, in its pack's control runtime, when its
    // settings ask for one, so it places while they do not.
    const std::string stuck =
        toys(transposer("test.stuck.shift", 12) +
             "(function () { var d = globalThis.__rp_scriptNodes, n = d[d.length - 1], plain = n.parseSettings;\n"
             "  n.parseSettings = function (raw) { if (raw && raw.endless) " +
             jobChain(0) + " return plain(raw); };\n})();\n");
    const auto request = [](const std::string& settings) {
        return document({docNode("midi-in", "rp.host.midi-in"), routing("sendToAll", "1,2"),
                         docNode("stuck", "test.stuck.shift", settings), docNode("other", "test.other.shift"),
                         midiOut("1,2")},
                        {docWire("midi-in.midi", "routing.midiIn"), docWire("routing.sys-1", "stuck.in"),
                         docWire("stuck.out", "midi-out.in1"), docWire("routing.sys-2", "other.in"),
                         docWire("other.out", "midi-out.in2")});
    };
    const std::string unsettled =
        "test.stuck.shift's settings check: its pack's promise jobs did not settle in the 256 a settings check runs";
    Engine e(kRate);
    load(e, "test.stuck", stuck);
    load(e, "test.other", toys(transposer("test.other.shift", 1)));
    place(e, request(""));
    // test.stuck's node up an octave, test.other's up `by`.
    const auto runs = [&](int by) {
        CHECK(block(e, {{2, kNote}}) ==
              sorted({{1, 2, {0x90, 72, 100}}, {2, 2, {0x90, static_cast<std::uint8_t>(60 + by), 100}}}));
    };
    runs(1);
    // Asked for the chain: refused, the running plan running on, and the chain left queued in test.stuck's control
    // runtime, which QuickJS cannot drop it from.
    const auto endless = e.setGraph(request(R"({"endless":true})"));
    CHECK_FALSE(endless.ok);
    REQUIRE_FALSE(endless.errors.empty());
    CHECK(endless.errors[0].code == "settings-invalid");
    CHECK(endless.errors[0].nodeId == "stuck");
    CHECK(endless.errors[0].message == unsettled);
    runs(1);
    // A reload of test.other plans the running document again, whose check of the placed test.stuck node, settings
    // that start nothing, finds that chain unsettled: refused with that node's error, test.other's old code running on.
    refusedReload(e, "test.other", toys(transposer("test.other.shift", 2)),
                  "the running document does not plan with the reloaded pack: settings-invalid at stuck: " + unsettled,
                  "settings-invalid", "stuck");
    runs(1);
    // test.stuck reloaded, its parseSettings starting no chain: its replan checks the node in the new generation's
    // control runtime, and the runtime the chain lived in goes with the old one. Then test.other reloads.
    load(e, "test.stuck", toys(transposer("test.stuck.shift", 12)));
    runs(1);
    load(e, "test.other", toys(transposer("test.other.shift", 2)));
    runs(2);
    CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.stuck#2", "test.other#3"});
    CHECK(e.scriptThrows() == 0);
    CHECK(e.faultCount() == 0);
}

TEST_CASE("fifty reloads of a placed pack, blocks run between them, leave one generation, the instance count steady "
          "and the registry as it was",
          "[script][packs][reload]") {
    Engine e(kRate);
    load(e, "test.loop", toys(tally("test.loop.count", 0)));
    place(e, document({docNode("count", "test.loop.count"), midiOut("1")}, {docWire("count.out", "midi-out.in1")}));
    CHECK(block(e) == std::vector<Out>{{1, 0, {0, 1}}});
    const std::uint32_t instances = e.scriptInstances();
    const std::size_t types = e.nodeTypeCount();
    for (int k = 1; k <= 50; ++k) {
        INFO("reload " << k);
        load(e, "test.loop", toys(tally("test.loop.count", k)));
        const auto tag = static_cast<std::uint8_t>(k);
        CHECK(block(e) == std::vector<Out>{{1, 0, {tag, 1}}});
        CHECK(block(e) == std::vector<Out>{{1, 0, {tag, 2}}});
        CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.loop#" + std::to_string(k + 1)});
        CHECK(e.scriptInstances() == instances);
        CHECK(e.nodeTypeCount() == types);
        CHECK(e.retiredNodeTypeCount() == 0);
    }
    CHECK(e.scriptThrows() == 0);
    CHECK(e.faultCount() == 0);
}

TEST_CASE("under an audio thread, a reload's old generation is retired until its records come back, then freed by a "
          "reclaim on the control thread, and reloads in a row free every generation they replace",
          "[script][packs][reload][threads]") {
    Engine e(kRate);
    load(e, "test.live", toys(tally("test.live.count", 0)));
    place(e, document({docNode("count", "test.live.count"), midiOut("1")}, {docWire("count.out", "midi-out.in1")}));
    e.setAudioThreadOwns(true);
    // The audio thread: blocks, each noting the tag of the code its node ran.
    std::atomic<bool> running{true};
    std::atomic<int>  lastTag{-1};
    std::thread       audio([&] {
        std::vector<float> l(kFrames), r(kFrames);
        while (running.load()) {
            e.drainCommands();
            e.processBlock(kFrames, l.data(), r.data());
            for (const auto& m : e.midiOut())
                if (m.system == 1 && !m.data.empty()) lastTag.store(m.data[0]);
            std::this_thread::sleep_for(std::chrono::microseconds(50));
        }
    });
    const bool started = waitUntil([&] { return lastTag.load() == 0; });
    // A reload, tried again while its replan finds the ring busy (which the audio thread drains).
    const auto reload = [&](int tag) {
        Engine::ScriptPackResult r;
        const auto patience = std::chrono::steady_clock::now() + std::chrono::seconds(10);  // as waitUntil's
        while (std::chrono::steady_clock::now() < patience) {
            r = e.loadScriptPack("test.live", toys(tally("test.live.count", tag)));
            if (r.ok || r.errors.empty() || r.errors[0].code != "busy") break;
            std::this_thread::sleep_for(std::chrono::milliseconds(1));
            e.reclaim();
        }
        return r;
    };
    const auto first = reload(1);
    // The plan holding the old generation's node is the audio thread's until it adopts the replan and hands the old
    // one back, so the generation is retired, its record still out, and its entries still in the registry.
    const auto held = e.scriptPacks();
    const ScriptHost::PackInfo* old = findPack(held, "test.live", 1);
    const std::size_t retiredTypes = e.retiredNodeTypeCount();
    // A reclaim frees the plan handed back, which queues its node's release; a later block releases it; and the reclaim
    // after that deletes the record, and frees the generation with it.
    const auto onlyCurrent = [&] {
        e.reclaim();
        const auto packs = e.scriptPacks();
        return packs.size() == 2 && packs[1].standing == ScriptHost::PackStanding::Current && packs[1].records == 1 &&
               e.retiredNodeTypeCount() == 0;
    };
    const bool freedFirst = waitUntil(onlyCurrent);
    const bool ranFirst = waitUntil([&] { return lastTag.load() == 1; });
    // Twenty in a row, a reclaim between each, so each frees what it can while the next is loaded and planned.
    bool reloaded = true;
    for (int k = 2; k <= 21; ++k) {
        reloaded = reload(k).ok && reloaded;
        e.reclaim();
        std::this_thread::sleep_for(std::chrono::milliseconds(1));
    }
    const bool freedAll = waitUntil(onlyCurrent);
    const bool ranLast = waitUntil([&] { return lastTag.load() == 21; });
    running = false;
    audio.join();
    e.setAudioThreadOwns(false);
    e.reclaim();
    CHECK(started);
    INFO(first.error);
    REQUIRE(first.ok);
    REQUIRE(old != nullptr);
    CHECK(old->standing == ScriptHost::PackStanding::Retired);
    CHECK(old->records == 1);
    CHECK(retiredTypes == 1);
    CHECK(freedFirst);
    CHECK(ranFirst);
    CHECK(reloaded);
    CHECK(freedAll);
    CHECK(ranLast);
    CHECK(packIds(e).size() == 2);
    CHECK(e.scriptInstances() == 1);
    CHECK(e.scriptThrows() == 0);
    CHECK(e.faultCount() == 0);
}

TEST_CASE("a reload refused under an audio thread after its replan made a fresh instance leaves its generation listed, "
          "discarded, until that instance's record comes back, and the block thread's release of it, then the reclaim "
          "that finds it back, frees the generation while the old code runs on",
          "[script][packs][reload]") {
    Engine e(kRate);
    load(e, "test.held", toys(tally("test.held.count", 1)));
    place(e, document({docNode("count", "test.held.count"), midiOut("1")}, {docWire("count.out", "midi-out.in1")}));
    CHECK(block(e) == std::vector<Out>{{1, 0, {1, 1}}});
    const std::uint32_t instances = e.scriptInstances();
    const std::size_t types = e.nodeTypeCount();
    // The test thread is the block thread from here: a push only queues, so the ring fills, and the replan, planned
    // with a fresh instance of the new generation's node, finds no room for its swap.
    e.setAudioThreadOwns(true);
    DspCommand bpm;
    bpm.kind = DspCommand::Kind::SetBpm;
    bpm.setBpm = {120.0};
    while (e.pushCommand(bpm)) {
    }
    const auto refused = e.loadScriptPack("test.held", toys(tally("test.held.count", 2)));
    INFO(refused.error);
    CHECK_FALSE(refused.ok);
    REQUIRE(refused.errors.size() == 1);
    CHECK(refused.errors[0].code == "busy");
    // A planner error with no node says so with none named.
    CHECK(refused.error == "the running document does not plan with the reloaded pack: busy: the command ring is full");
    CHECK(refused.types.empty());
    // That instance went with the refused plan, its release queued to the block thread, so its record is out: the new
    // generation is held, discarded, while the registry has the old one's entries back, none of them retired.
    const auto held = e.scriptPacks();
    REQUIRE(held.size() == 3);
    CHECK(held[1].id == "test.held");
    CHECK(held[1].generation == 1);
    CHECK(held[1].standing == ScriptHost::PackStanding::Current);
    CHECK(held[1].records == 1);
    CHECK(held[2].id == "test.held");
    CHECK(held[2].generation == 2);
    CHECK(held[2].standing == ScriptHost::PackStanding::Discarded);
    CHECK(held[2].records == 1);
    CHECK(e.retiredNodeTypeCount() == 0);
    CHECK(e.nodeTypeCount() == types);

    // The ring drained, then a block, whose top releases that instance in the discarded generation's runtime (which
    // must still be there), and the reclaim that deletes its record frees the generation with it.
    e.drainCommands();
    CHECK(block(e) == std::vector<Out>{{1, 0, {1, 2}}});
    CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.held#1", "test.held#2"});
    e.reclaim();
    CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.held#1"});
    CHECK(e.retiredNodeTypeCount() == 0);
    CHECK(e.nodeTypeCount() == types);
    CHECK(e.scriptInstances() == instances);
    // The type found is the old generation's again: a second node of it, placed now, runs the old code beside the
    // first, which keeps its instance.
    place(e, document({docNode("count", "test.held.count"), docNode("count2", "test.held.count"), midiOut("1,2")},
                      {docWire("count.out", "midi-out.in1"), docWire("count2.out", "midi-out.in2")}));
    e.drainCommands();
    CHECK(block(e) == sorted({{1, 0, {1, 3}}, {2, 0, {1, 1}}}));
    e.setAudioThreadOwns(false);
    CHECK(e.scriptThrows() == 0);
    CHECK(e.faultCount() == 0);
}

TEST_CASE("under an audio thread, a load reclaims first: the generation a reload replaced is freed by the first load "
          "after a block has released its node, a load its compile refuses and one of another id among them",
          "[script][packs][reload]") {
    Engine e(kRate);
    load(e, "test.back", toys(tally("test.back.count", 1)));
    place(e, document({docNode("count", "test.back.count"), midiOut("1")}, {docWire("count.out", "midi-out.in1")}));
    CHECK(block(e) == std::vector<Out>{{1, 0, {1, 1}}});
    // The test thread is the block thread from here, and nothing reclaims but the loads, as in a host with no idle
    // tick (a plugin with its editor closed; the plugin with one open and the SDL loop also reclaim at their idle
    // tick).
    e.setAudioThreadOwns(true);
    const auto drained = [&] {
        e.drainCommands();
        return block(e);
    };
    const auto held = [&](std::uint32_t generation) {
        const auto packs = e.scriptPacks();
        const ScriptHost::PackInfo* p = findPack(packs, "test.back", generation);
        return p && p->standing == ScriptHost::PackStanding::Retired && p->records == 1;
    };
    // The first reload's replan is queued, so the generation it replaced is retired with its node's record out; the
    // block adopts the replan and hands the plan that held that node back.
    load(e, "test.back", toys(tally("test.back.count", 2)));
    CHECK(held(1));
    CHECK(drained() == std::vector<Out>{{1, 0, {2, 1}}});
    // The second reload's reclaim frees that plan, which queues the node's release to the block thread: its record is
    // not back, so the first generation is still held, and the second is retired beside it.
    load(e, "test.back", toys(tally("test.back.count", 3)));
    CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.back#1", "test.back#2", "test.back#3"});
    CHECK(held(1));
    CHECK(held(2));
    CHECK(e.retiredNodeTypeCount() == 2);
    // A block releases that node at its top and hands its record back, which no reclaim has found yet.
    CHECK(drained() == std::vector<Out>{{1, 0, {3, 1}}});
    CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.back#1", "test.back#2", "test.back#3"});
    // A load its compile refuses still reclaims first: the record found back frees the first generation, its retired
    // entries with it, and the plan holding the second's node, handed back at that block, is freed, queuing its node's
    // release to the block thread.
    const auto typo = e.loadScriptPack("test.back", "var x = ;");
    CHECK_FALSE(typo.ok);
    CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.back#2", "test.back#3"});
    CHECK(held(2));
    CHECK(e.retiredNodeTypeCount() == 1);
    CHECK(drained() == std::vector<Out>{{1, 0, {3, 2}}});
    // And a load of another id, which replans nothing, frees the second.
    load(e, "test.beside", toys(tally("test.beside.count", 9)));
    CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.back#3", "test.beside#1"});
    CHECK(e.retiredNodeTypeCount() == 0);
    CHECK(drained() == std::vector<Out>{{1, 0, {3, 3}}});
    e.setAudioThreadOwns(false);
    CHECK(e.scriptThrows() == 0);
    CHECK(e.faultCount() == 0);
}

TEST_CASE("a pack's generation numbers only increase: every load of its id takes the next, refused or not, and however "
          "soon a refused one was freed, so no number names two sources",
          "[script][packs][reload]") {
    Engine e(kRate);
    load(e, "test.gen", toys(tally("test.gen.count", 1)));
    place(e, document({docNode("count", "test.gen.count"), midiOut("1")}, {docWire("count.out", "midi-out.in1")}));
    CHECK(block(e) == std::vector<Out>{{1, 0, {1, 1}}});
    // Generation 2, its replan refused (the type the document places gone), freed within the call; generation 3, its
    // load refused (its top level throws).
    CHECK_FALSE(e.loadScriptPack("test.gen", toys(tally("test.gen.other", 2))).ok);
    CHECK_FALSE(e.loadScriptPack("test.gen", toys(tally("test.gen.count", 3) + "throw new Error('not this one');")).ok);
    CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.gen#1"});
    load(e, "test.gen", toys(tally("test.gen.count", 4)));
    CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.gen#4"});
    CHECK(block(e) == std::vector<Out>{{1, 0, {4, 1}}});

    // Generation 5, refused busy under an audio thread and so held, discarded, until a block releases its fresh
    // instance and a reclaim finds the record back. Its number is spent as it is made, freed or not; the next load,
    // checked here once it is freed, is 6.
    e.setAudioThreadOwns(true);
    DspCommand bpm;
    bpm.kind = DspCommand::Kind::SetBpm;
    bpm.setBpm = {120.0};
    while (e.pushCommand(bpm)) {
    }
    CHECK_FALSE(e.loadScriptPack("test.gen", toys(tally("test.gen.count", 5))).ok);
    CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.gen#4", "test.gen#5"});
    e.drainCommands();
    block(e);
    e.reclaim();
    CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.gen#4"});
    e.setAudioThreadOwns(false);
    load(e, "test.gen", toys(tally("test.gen.count", 6)));
    CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.gen#6"});
    CHECK(block(e) == std::vector<Out>{{1, 0, {6, 1}}});
    // Each id counts its own loads.
    load(e, "test.gen.b", toys(tally("test.gen.b.count", 1)));
    CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.gen#6", "test.gen.b#1"});
    CHECK(e.scriptThrows() == 0);
    CHECK(e.faultCount() == 0);
}

TEST_CASE("a reload's replan carries the running plan's tap as it is: neither restored nor armed again",
          "[script][packs][reload]") {
    using rp::host::test::DocSystem;
    using rp::host::test::kFixtureType;
    using rp::host::test::rearming;
    using rp::host::test::withRoms;
    Engine e(kRate);
    rp::host::test::addFixture(e);
    rp::host::test::Roms roms;
    std::vector<DocSystem> systems{{1, kFixtureType}};
    withRoms(e, systems, roms);
    load(e, "test.tap", toys(tally("test.tap.count", 1)));
    const auto request = graphRequest(stereoDocument(systems,
                                                     DocExtras{{docNode("count", "test.tap.count"), midiOut("1")},
                                                               {docWire("count.out", "midi-out.in1")}}),
                                      {1});
    place(e, rearming(request, 1, 1));  // the tap armed to mode 1 from the core's built mode 0
    SystemBase* core = e.findSystem(1);
    ChannelTap* tap = core ? core->channelTap() : nullptr;
    REQUIRE(tap != nullptr);
    CHECK(tap->exportMode() == 1);
    CHECK(block(e) == std::vector<Out>{{1, 0, {1, 1}}});
    // Moved behind the engine's back, so a replan that restored the tap (to 0) or armed it again (to 1) would show.
    tap->setExportMode(2);
    load(e, "test.tap", toys(tally("test.tap.count", 2)));
    CHECK(block(e) == std::vector<Out>{{1, 0, {2, 1}}});  // the pack's node rebuilt on the new code
    CHECK(tap->exportMode() == 2);
    // And the engine still holds what it armed: a re-arm with nothing to arm restores the mode the core had before.
    place(e, rearming(request));
    CHECK(tap->exportMode() == 0);
    CHECK(e.scriptThrows() == 0);
    CHECK(e.faultCount() == 0);
}

#ifdef RETROPLUG_PROFILE
namespace {

// A pack of one node, test.loop.count, a tally that on its first block keeps 32 KiB in its realm (a global), which
// outlives its instance and goes only with its pack's runtimes.
std::string keeper(int tag) {
    return toys("toy.define('test.loop.count', [toy.output('out')], function () {\n"
                "  var n = 0;\n"
                "  return { process: function (b) {\n"
                "    if (n === 0) globalThis.kept = new Float64Array(4096);\n"
                "    b.send('out', 0, [" + std::to_string(tag) + ", ++n & 0x7f]);\n"
                "  } };\n"
                "});\n");
}

}  // namespace

TEST_CASE("a type keeps its span label across its pack's reloads, the trace's name table does not grow, and what each "
          "freed generation's realm kept leaves the live heap with it",
          "[script][packs][reload][profile][trace]") {
    const auto source = keeper;
    Engine e(kRate);
    load(e, "test.loop", source(0));
    place(e, document({docNode("count", "test.loop.count"), midiOut("1")}, {docWire("count.out", "midi-out.in1")}));
    // The label of the node's process spans over one traced block, named by the trace's name table.
    const auto traced = [&] {
        REQUIRE(e.dspTraceReset(true));
        block(e);
        const auto names = e.dspTraceNames();
        std::vector<std::uint32_t> labels;
        for (const auto& span : e.dspTrace())
            if (span.label < names.size() && names[span.label] == "test.loop.count") labels.push_back(span.label);
        REQUIRE(e.dspTraceReset(false));
        REQUIRE(labels.size() == 1);
        return std::pair{labels[0], names.size()};
    };
    const auto [label, names] = traced();
    CHECK(label >= rp::host::DSP_SPAN_TYPE_BASE);
    REQUIRE(e.resetDspAllocStats(false));  // the allocation window, from one generation's realm holding its 32 KiB
    for (int k = 1; k <= 50; ++k) {
        INFO("reload " << k);
        load(e, "test.loop", source(k));
        CHECK(traced() == std::pair{label, names});
    }
    // Fifty generations each kept 32 KiB, and each took it with it: the live heap is where one generation's was.
    CHECK(std::abs(e.dspAllocStats().liveBytesDelta) < 16 * 1024);
}

TEST_CASE("a generation freed under an audio thread leaves what its realm kept in the live heap until the audio thread "
          "hands the runtimes back, which takes it off",
          "[script][packs][reload][profile]") {
    Engine e(kRate);
    load(e, "test.loop", keeper(1));
    place(e, document({docNode("count", "test.loop.count"), midiOut("1")}, {docWire("count.out", "midi-out.in1")}));
    CHECK(block(e) == std::vector<Out>{{1, 0, {1, 1}}});
    REQUIRE(e.resetDspAllocStats(false));  // the allocation window, from the first generation's realm holding its 32 KiB
    // The test thread is the block thread from here. The reload's replan is published, and the old generation retired
    // with its node's record out; the block that adopts the replan hands the old plan back, the reclaim after it frees
    // that plan, queuing the old node's release, the next block releases it, and the reclaim after that finds the
    // record back and frees the generation.
    e.setAudioThreadOwns(true);
    load(e, "test.loop", keeper(2));
    e.drainCommands();
    CHECK(block(e) == std::vector<Out>{{1, 0, {2, 1}}});
    e.reclaim();
    CHECK(block(e) == std::vector<Out>{{1, 0, {2, 2}}});
    e.reclaim();
    CHECK(packIds(e) == std::vector<std::string>{"rp.script#1", "test.loop#2"});
    // Its runtimes were freed on the control thread while the block thread may have been writing the live heap's count,
    // so what its realm kept is still in it, beside the new generation's 32 KiB, until no audio thread runs.
    CHECK(e.dspAllocStats().liveBytesDelta > 24 * 1024);
    e.setAudioThreadOwns(false);
    CHECK(std::abs(e.dspAllocStats().liveBytesDelta) < 16 * 1024);
    CHECK(e.scriptThrows() == 0);
    CHECK(e.faultCount() == 0);
}
#endif
