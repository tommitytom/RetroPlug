// The trace window over script nodes, in a RETROPLUG_PROFILE build (build-prof/, which tools/run-profile.sh
// configures): a script node's process span labelled by its type and closed every way a call ends, a label per type in
// load order, the profile calls refused while an audio thread owns the runtime, the types past the label table's bound,
// the embedded bundle's types labelled in the order the docs quote, and an Engine's apu-render spanning its plan's
// whole run, its script nodes' process spans inside it.
//
// Run via `build-prof/bin/retroplug-engine-graph-test "[profile]"`.

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <string>
#include <vector>

#include <catch2/catch_test_macros.hpp>

#include "GraphDocs.hpp"
#include "NodeRig.hpp"
#include "ScriptRig.hpp"
#include "host/engine/Engine.hpp"
#include "ScriptNodesRig.hpp"

using rp::host::ScriptHost;
using rp::host::test::Feed;
using rp::host::test::Probe;
using rp::host::test::ScriptRig;
namespace gt = rp::graph::test;

using namespace script_nodes_rig;

#ifdef RETROPLUG_PROFILE
namespace {

// Script nodes whose process calls end each way one can: a pass-through that reads its input (a marshal span inside its
// js-call), one that does nothing, a throw, a hang the deadline stops, and one that freezes its Block in its first
// block, so every later block's marshalling is refused before its JS runs.
const char* const kSpanned = R"JS(
rp.register([
  rp.defineNode({ id: "rp.toy.span-pass", ports: { in: rp.events.in(), out: rp.events.out() },
                  create: () => ({
                    process(b) {
                      const ms = b.messages("in");
                      for (let i = 0; i < ms.length; ++i) b.send("out", ms[i].frame, ms[i].data);
                    },
                  }) }),
  rp.defineNode({ id: "rp.toy.span-idle", ports: { out: rp.events.out() }, create: () => ({ process() {} }) }),
  rp.defineNode({ id: "rp.toy.span-throw", ports: { out: rp.events.out() },
                  create: () => ({ process() { throw new Error("mid-call"); } }) }),
  rp.defineNode({ id: "rp.toy.span-hang", ports: { out: rp.events.out() }, create: () => ({ process() { for (;;) {} } }) }),
  rp.defineNode({ id: "rp.toy.span-frozen", ports: { out: rp.events.out() },
                  create: () => ({ process(b) { Object.freeze(b); } }) }),
]);
)JS";

// More types than the trace's name table has labels for: with the test bundle's own, the first 1007 of these get one.
const char* const kMany = R"JS(
rp.register(Array.from({ length: 1100 }, (_, i) =>
  rp.defineNode({ id: "rp.toy.many-" + i, ports: { out: rp.events.out() }, create: () => ({ process() {} }) })));
)JS";

// A trace's spans of `label`, in the order they were recorded (a span is recorded as it closes).
std::vector<rp::host::DspTraceSpan> spansOf(const std::vector<rp::host::DspTraceSpan>& spans, std::uint32_t label) {
    std::vector<rp::host::DspTraceSpan> out;
    for (const auto& s : spans)
        if (s.label == label) out.push_back(s);
    return out;
}

std::vector<rp::host::DspTraceSpan> spansOf(const ScriptHost& h, std::uint32_t label) {
    return spansOf(h.traceSpans(), label);
}

// The label a trace's names (`names`) give `type`'s process spans, or kDspSpanLabels when they name none.
std::uint32_t labelOf(const std::vector<std::string>& names, const std::string& type) {
    const auto at = std::find(names.begin(), names.end(), type);
    return at == names.end() ? rp::host::kDspSpanLabels : static_cast<std::uint32_t>(at - names.begin());
}

std::uint32_t labelOf(const ScriptHost& h, const std::string& type) { return labelOf(h.traceNames(), type); }

// Each of `inner` inside one of `outer`.
bool nested(const std::vector<rp::host::DspTraceSpan>& inner, const std::vector<rp::host::DspTraceSpan>& outer) {
    return std::all_of(inner.begin(), inner.end(), [&](const auto& i) {
        return std::any_of(outer.begin(), outer.end(), [&](const auto& o) { return o.t0 <= i.t0 && i.t1 <= o.t1; });
    });
}

// How many of `inner` stand inside one of `outer`.
std::size_t countInside(const std::vector<rp::host::DspTraceSpan>& inner, const std::vector<rp::host::DspTraceSpan>& outer) {
    std::size_t n = 0;
    for (const auto& i : inner) n += nested({i}, outer) ? 1 : 0;
    return n;
}

}  // namespace

TEST_CASE("a script node's process span is labelled by its type, holds marshal and then js-call, and closes every way out",
          "[script][profile][trace]") {
    struct Case {
        const char*   type;
        bool          fed;  // a message into its input every block
        std::size_t   calls, jsCalls, marshals;  // over 3 blocks
    };
    // The hang is stopped twice and faulted by the second (no faultOnThrow), so its third block makes no call. The frozen
    // node's second and third blocks are refused at the Block's frames, before their JS runs: a marshal span and no
    // js-call. The pass-through's marshals are the transport's, before its call, and its message's, inside it.
    for (const Case& c : {Case{"rp.toy.span-pass", true, 3, 3, 6}, Case{"rp.toy.span-throw", false, 3, 3, 3},
                          Case{"rp.toy.span-hang", false, 2, 2, 2}, Case{"rp.toy.span-frozen", false, 3, 1, 3}}) {
        INFO(c.type);
        ScriptRig rig(kSpanned);
        rig.scripts.setCallDeadline(std::chrono::milliseconds(50));
        REQUIRE(rig.set(c.fed ? doc(node("feed", "rp.test.feed") + "," + node("s", c.type), wire("feed.midi", "s.in"))
                              : doc(node("s", c.type), ""))
                    .ok);
        rig.scripts.traceReset(true);
        for (int i = 0; i < 3; ++i) {
            if (c.fed) rig.node<Feed>("feed").next[Feed::Midi] = {{0, bytes({0x90, 60, 100})}};
            rig.run(64, 1);
        }
        const std::uint32_t label = labelOf(rig.scripts, c.type);
        REQUIRE(label >= rp::host::DSP_SPAN_TYPE_BASE);
        REQUIRE(label < rp::host::kDspSpanLabels);
        const auto process = spansOf(rig.scripts, label);
        const auto call = spansOf(rig.scripts, rp::host::DSP_SPAN_JSCALL);
        const auto marshal = spansOf(rig.scripts, rp::host::DSP_SPAN_MARSHAL);
        CHECK(process.size() == c.calls);
        CHECK(call.size() == c.jsCalls);
        CHECK(marshal.size() == c.marshals);
        CHECK(rig.scripts.traceSpans().size() == process.size() + call.size() + marshal.size());  // the host's alone
        CHECK(nested(call, process));
        CHECK(nested(marshal, process));
        CHECK(countInside(marshal, call) == (c.fed ? 3u : 0u));
        // "Then": the transport's marshal (one outside every js-call) ends before the js-call of its own process span
        // starts. A process span that made no call (the frozen node's refused blocks) has no call to precede.
        for (const auto& p : process) {
            for (const auto& callSpan : call) {
                if (!(p.t0 <= callSpan.t0 && callSpan.t1 <= p.t1)) continue;
                for (const auto& m : marshal)
                    if (p.t0 <= m.t0 && m.t1 <= p.t1 && !nested({m}, {callSpan})) CHECK(m.t1 <= callSpan.t0);
            }
        }
        rig.scripts.traceReset(false);
    }
}

TEST_CASE("script nodes of one type share its span label, each type has its own, and the types are labelled in load order",
          "[script][profile][trace]") {
    ScriptRig rig(kSpanned);
    REQUIRE(rig.set(doc(node("feed", "rp.test.feed") + "," + node("a", "rp.toy.span-pass") + "," + node("b", "rp.toy.span-pass") +
                            "," + node("idle", "rp.toy.span-idle"),
                        wire("feed.midi", "a.in") + "," + wire("a.out", "b.in")))
                .ok);
    rig.scripts.traceReset(true);
    for (int i = 0; i < 3; ++i) {
        rig.node<Feed>("feed").next[Feed::Midi] = {{0, bytes({0x90, 60, 100})}};
        rig.run(64, 1);
    }
    // The test bundle's own type first, then this bundle's, in the order it registered them.
    CHECK(labelOf(rig.scripts, "rp.test.script-echo") == rp::host::DSP_SPAN_TYPE_BASE);
    const std::uint32_t pass = labelOf(rig.scripts, "rp.toy.span-pass"), idle = labelOf(rig.scripts, "rp.toy.span-idle");
    CHECK(pass == rp::host::DSP_SPAN_TYPE_BASE + 1);
    CHECK(idle == pass + 1);
    CHECK(labelOf(rig.scripts, "rp.toy.span-frozen") == idle + 3);
    CHECK(spansOf(rig.scripts, pass).size() == 6);  // a and b, each block
    CHECK(spansOf(rig.scripts, idle).size() == 3);
    CHECK(spansOf(rig.scripts, rp::host::DSP_SPAN_SCRIPT_NODE).empty());
    // One node's process after another's, never inside it.
    auto process = spansOf(rig.scripts, pass);
    for (const auto& s : spansOf(rig.scripts, idle)) process.push_back(s);
    std::sort(process.begin(), process.end(), [](const auto& x, const auto& y) { return x.t0 < y.t0; });
    for (std::size_t i = 1; i < process.size(); ++i) CHECK(process[i - 1].t1 <= process[i].t0);
    CHECK(rig.scripts.throwCount() == 0);
    rig.scripts.traceReset(false);
}

TEST_CASE("the profile calls refuse while an audio thread owns the runtime, and the trace reads read nothing",
          "[script][profile][trace]") {
    ScriptRig rig(kSpanned);
    REQUIRE(rig.set(doc(node("s", "rp.toy.span-idle"), "")).ok);
    REQUIRE(rig.scripts.traceReset(true));
    rig.run();
    const auto spans = rig.scripts.traceSpans();
    const auto names = rig.scripts.traceNames();
    REQUIRE_FALSE(spans.empty());
    REQUIRE_FALSE(names.empty());  // the fixed labels, named as the host is made, and the types', as it loads
    rig.scripts.setAudioThreadOwns(true);
    CHECK_FALSE(rig.scripts.resetAllocStats(true));
    CHECK_FALSE(rig.scripts.runGc().enabled);
    CHECK_FALSE(rig.scripts.traceReset(false));
    CHECK(rig.scripts.traceArmed());  // the refused reset left the window as it was
    CHECK(rig.scripts.traceSpans().empty());
    CHECK(rig.scripts.traceNames().empty());
    CHECK(rig.scripts.allocStats().enabled);  // which never refuses: a benchmark reads enabled to know a profile host
    rig.scripts.setAudioThreadOwns(false);
    CHECK(rig.scripts.traceSpans().size() == spans.size());  // there all along
    CHECK(rig.scripts.traceNames() == names);
    CHECK(rig.scripts.resetAllocStats(false));
    CHECK(rig.scripts.runGc().enabled);
    CHECK(rig.scripts.traceReset(false));
}

TEST_CASE("a type past the trace's name table is traced under the shared script-node label, and the table stays bounded",
          "[script][profile][trace]") {
    ScriptRig rig(kMany);
    REQUIRE(rig.scripts.package()->node_type_count == 1101);  // the test bundle's echo, and these
    REQUIRE(rig.set(doc(node("first", "rp.toy.many-0") + "," + node("last", "rp.toy.many-1006") + "," +
                            node("past", "rp.toy.many-1007") + "," + node("far", "rp.toy.many-1099"),
                        ""))
                .ok);
    rig.scripts.traceReset(true);
    rig.run(64, 2);
    const auto names = rig.scripts.traceNames();
    REQUIRE(names.size() == rp::host::kDspSpanLabels);
    CHECK(names[rp::host::DSP_SPAN_SCRIPT_NODE] == "script-node");
    CHECK(names[rp::host::DSP_SPAN_APU] == "apu-render");
    CHECK(labelOf(rig.scripts, "rp.toy.many-0") == rp::host::DSP_SPAN_TYPE_BASE + 1);
    CHECK(labelOf(rig.scripts, "rp.toy.many-1006") == rp::host::kDspSpanLabels - 1);
    CHECK(labelOf(rig.scripts, "rp.toy.many-1007") == rp::host::kDspSpanLabels);  // named by no label
    CHECK(spansOf(rig.scripts, rp::host::DSP_SPAN_TYPE_BASE + 1).size() == 2);
    CHECK(spansOf(rig.scripts, rp::host::kDspSpanLabels - 1).size() == 2);
    CHECK(spansOf(rig.scripts, rp::host::DSP_SPAN_SCRIPT_NODE).size() == 4);  // past's and far's, each block
    rig.scripts.traceReset(false);
}

TEST_CASE("the embedded bundle's types are labelled 16 to 21 in the order spec/08 quotes",
          "[script][profile][trace]") {
    // The shell's own (LSDj's serial-out decoder registered after the B3b design's); the carts' sync nodes are
    // their packs', which take their labels as they load.
    ScriptHost host;
    const ScriptHost::Chunk bundle = ScriptHost::embeddedBundle();
    REQUIRE(host.load({&bundle, 1}));
    const auto names = host.traceNames();
    const std::vector<std::string> ids{"rp.midi.route", "rp.mgb.midi", "rp.n8.midi-to-fifo", "rp.lsdj.sync",
                                       "rp.launchpad.session", "rp.lsdj.serial-out"};
    REQUIRE(names.size() >= rp::host::DSP_SPAN_TYPE_BASE + ids.size());
    for (std::size_t i = 0; i < ids.size(); ++i) CHECK(names[rp::host::DSP_SPAN_TYPE_BASE + i] == ids[i]);
    CHECK(names[21] == "rp.lsdj.serial-out");
}

TEST_CASE("an Engine's apu-render spans its plan's whole run, each script node's process span inside it wherever it runs",
          "[script][profile][trace]") {
    // The embedded bundle's rp.mgb.midi runs before its Game Boy, and its rp.lsdj.serial-out after it, over a forward
    // wire from the Game Boy's serialOut, as buildGraph places each: each block's apu-render holds both nodes' process
    // spans (Chrome trace events nest), and no script node's span starts it.
    using rp::host::test::DocExtras;
    using rp::host::test::docNode;
    using rp::host::test::docWire;
    constexpr double kRate = 48000.0;
    constexpr std::size_t kBlocks = 4;
    Engine e(kRate);
    rp::host::test::Roms roms;
    // A DMG core, whose boot ROM supplies the signal the spans are measured over.
    std::vector<rp::host::test::DocSystem> systems{{1, rp::host::test::kGbType, 0, R"("model":"dmgB")"}};
    rp::host::test::withRoms(e, systems, roms);
    const DocExtras extras{{docNode("midi-in", "rp.host.midi-in"), docNode("mgb", "rp.mgb.midi"),
                            docNode("late", "rp.lsdj.serial-out")},
                           {docWire("midi-in.midi", "mgb.midi"), docWire("mgb.serialIn", "sys-1.serialIn"),
                            docWire("sys-1.serialOut", "late.serialOut")}};
    const auto planned =
        e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument(systems, extras), {1}));
    INFO((planned.errors.empty() ? std::string() : planned.errors[0].code + ": " + planned.errors[0].message));
    REQUIRE(planned.ok);
    REQUIRE(e.dspTraceReset(true));
    std::vector<float> l(256), r(256);
    for (std::size_t i = 0; i < kBlocks; ++i) {
        e.stageMidi(0, std::vector<std::uint8_t>{0x90, 60, 100});
        e.processBlock(256, l.data(), r.data());
    }
    const auto spans = e.dspTrace();
    const auto names = e.dspTraceNames();
    REQUIRE(e.dspTraceReset(false));
    CHECK(e.scriptThrows() == 0);

    // Each label's spans, one a block, in block order: no two spans of one label overlap, so they are recorded in the
    // order they started.
    const auto apu = spansOf(spans, rp::host::DSP_SPAN_APU);
    const auto mgb = spansOf(spans, labelOf(names, "rp.mgb.midi"));
    const auto late = spansOf(spans, labelOf(names, "rp.lsdj.serial-out"));
    REQUIRE(apu.size() == kBlocks);
    REQUIRE(mgb.size() == kBlocks);
    REQUIRE(late.size() == kBlocks);
    for (std::size_t k = 0; k < kBlocks; ++k) {
        INFO("block " << k);
        for (const auto* process : {&mgb, &late}) {
            CHECK(apu[k].t0 <= (*process)[k].t0);
            CHECK((*process)[k].t1 <= apu[k].t1);
        }
        // In the plan's order, the one the wires allow: rp.mgb.midi before the Game Boy it feeds, rp.lsdj.serial-out
        // after the Game Boy it reads. So the second span is a node's that runs after a system.
        CHECK(mgb[k].t1 <= late[k].t0);
    }
}
#endif
