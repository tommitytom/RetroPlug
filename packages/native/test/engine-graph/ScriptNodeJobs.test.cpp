// A script node's promise jobs and its pack's memory (docs/modular-graph-phase-b3a-design.md section 2): jobs run and
// are charged to the node that queued them at the checkpoint after its call (a pack-mate never charged for them, nor
// for what runs between two calls), and its pack's memory limit faults it.
//
// Run via `pnpm test:plugin engine-graph`.

#include <chrono>
#include <cstdint>
#include <string>
#include <vector>

#include <catch2/catch_test_macros.hpp>

#include "graph/CountingAllocator.hpp"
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

TEST_CASE("a promise reaction a script node queues runs right after its own process, before the next node's, and its "
          "memory is given back",
          "[script][jobs]") {
    ScriptRig rig(R"JS(
rp.register([rp.defineNode({
  id: "rp.toy.async",
  ports: { reactions: rp.control.out(), out: rp.events.out() },
  create: () => {
    let ran = 0;
    return {
      process(b) {
        b.emit("reactions", 0, ran);
        if (ran < 2) __probe("process async");
        Promise.resolve(1).then(() => { if (ran < 2) __probe("reaction async"); ++ran; });
      },
    };
  },
}), rp.defineNode({
  id: "rp.toy.after",  // fed by the async node, so it runs after it
  ports: { in: rp.events.in() },
  create: () => {
    let n = 0;
    return { process() { if (++n <= 2) __probe("process after"); } };
  },
})]);
)JS");
    REQUIRE(rig.set(doc(node("a", "rp.toy.async") + "," + node("z", "rp.toy.after") + "," + node("p", "rp.test.probe"),
                        wire("a.reactions", "p.control") + "," + wire("a.out", "z.in")))
                .ok);
    rig.run(64, 2);
    std::vector<std::string> order;
    for (const auto& [tag, thread] : rig.log.calls)
        if (tag.find("async") != std::string::npos || tag.find("after") != std::string::npos) order.push_back(tag);
    // Each block: the node's process, its reaction at the checkpoint after it, then the next node's process.
    CHECK(order == std::vector<std::string>{"process async", "reaction async", "process after", "process async",
                                            "reaction async", "process after"});
    rig.run(64, 2);
    CHECK(rig.node<Probe>("p").controlAtZero == 3.0);  // each block sees every reaction the blocks before it queued
    const auto before = rig.scripts.audioAllocations();
    rig.run(64, 1000);
    const auto after = rig.scripts.audioAllocations();
    CHECK(rig.node<Probe>("p").controlAtZero == 1003.0);
    const auto held = static_cast<std::int64_t>(after.allocs - before.allocs) - static_cast<std::int64_t>(after.frees - before.frees);
    INFO("1000 blocks: " << after.allocs - before.allocs << " allocations, " << after.frees - before.frees << " frees");
    CHECK(held <= 16);  // what a reaction allocates is freed once it has run: nothing grows with the blocks
    CHECK(rig.scripts.throwCount() == 0);
    CHECK(rig.scripts.jobsCutShort() == 0);
}

// A promise chain that queues another link every time, started in its first block, and a reaction that throws, which
// rejects its promise rather than failing its job, the strict chain under faultOnThrow, each keeping its count of links
// in a global too; and, in the same pack, a node that does nothing, under faultOnThrow, so it faults on any throw
// charged to it (a cut short among them), but send its block count and emit the chain's links as it sees them, fed by
// the chain's node so it runs after it.
const char* const kChain = R"JS(
const chain = (id, extra) => rp.defineNode({
  id, ...extra,
  ports: { in: rp.events.in(), links: rp.control.out(), out: rp.events.out() },
  create: () => {
    let links = 0, started = false;
    const link = () => { globalThis.chainLinks = ++links; Promise.resolve().then(link); };
    return {
      process(b) {
        b.emit("links", 0, links);
        if (!started) { started = true; link(); Promise.resolve().then(() => { throw new Error("a rejection, not a throw"); }); }
      },
    };
  },
});
rp.register([chain("rp.toy.chain", {}), chain("rp.toy.strict-chain", { faultOnThrow: true }), rp.defineNode({
  id: "rp.toy.strict-mate",
  faultOnThrow: true,
  ports: { in: rp.events.in(), out: rp.events.out(), seen: rp.control.out() },
  create: () => {
    let n = 0;
    return { process(b) { b.send("out", 0, [++n & 0x7f]); b.emit("seen", 0, globalThis.chainLinks || 0); } };
  },
})]);
)JS";

TEST_CASE("an endless promise chain is cut short after a checkpoint's bound, charged to its node as a throw, and faults it "
          "on the second cut short in a row",
          "[script][jobs]") {
    ScriptRig rig(kChain);
    REQUIRE(rig.set(doc(node("c", "rp.toy.chain") + "," + node("p", "rp.test.probe"), wire("c.links", "p.control"))).ok);
    rig.run();
    CHECK(rig.node<Probe>("p").controlAtZero == 0.0);
    // Its first checkpoint ran the first link's 256 jobs: 255 more links and the reaction that threw, which rejects its
    // promise rather than failing the job. The rest are cut short: its throw, but the first in a row faults nothing.
    CHECK(rig.scripts.jobsCutShort() == 1);
    CHECK(rig.scripts.throwCount() == 1);
    CHECK_FALSE(rig.host->isFaulted("c"));
    rig.run();
    CHECK(rig.scripts.jobsCutShort() == 2);
    CHECK(rig.scripts.throwCount() == 2);
    CHECK(rig.host->isFaulted("c"));  // cut short again, at its next checkpoint: faulted there, so this block is silent
    CHECK(rig.node<Probe>("p").controlAtZero == 0.0);
    rig.run(64, 3);  // bypassed: no call, so no checkpoint, and the chain waits in its pack
    CHECK(rig.scripts.jobsCutShort() == 2);
    CHECK(rig.scripts.throwCount() == 2);
    rig.reclaim();  // says so, once
    INFO(rig.scripts.firstThrow());
    CHECK(rig.scripts.firstThrow().find("rp.toy.chain's promise jobs did not settle in the " +
                                        std::to_string(ScriptHost::kJobsPerCheckpoint) + " a checkpoint runs") == 0);
}

TEST_CASE("a faultOnThrow node whose promise chain is cut short faults at once, as on every other throw of its",
          "[script][jobs][strict]") {
    ScriptRig rig(kChain);
    REQUIRE(rig.set(doc(node("c", "rp.toy.strict-chain") + "," + node("p", "rp.test.probe"), wire("c.links", "p.control"))).ok);
    rig.run();
    CHECK(rig.scripts.jobsCutShort() == 1);
    CHECK(rig.scripts.throwCount() == 1);
    CHECK(rig.host->isFaulted("c"));  // at its first cut short, in the block whose checkpoint cut it
    rig.run(64, 2);                   // bypassed: no call, so no checkpoint, and the chain waits in its pack
    CHECK(rig.scripts.jobsCutShort() == 1);
    CHECK(rig.scripts.throwCount() == 1);
}

TEST_CASE("a node's leftover promise chain is charged to it at a pack-mate's checkpoint, never to the pack-mate, and to no "
          "node once it is removed",
          "[script][jobs][pack-mate]") {
    ScriptRig rig(kChain);
    const std::string mate = node("m", "rp.toy.strict-mate") + "," + node("pm", "rp.test.probe") + "," +
                             node("seen", "rp.test.probe");
    const std::string mateWires = wire("m.out", "pm.events") + "," + wire("m.seen", "seen.control");
    REQUIRE(rig.set(doc(node("c", "rp.toy.chain") + "," + mate, wire("c.out", "m.in") + "," + mateWires)).ok);
    rig.run();
    // The chain's own checkpoint cut it short once; the strict mate's, after it, ran 256 more charged to the chain, and
    // cut it short a second time in a row: the chain faults at its next block, and the mate, which would fault on any
    // throw charged to it, runs on, charged none.
    CHECK(rig.scripts.jobsCutShort() == 2);
    CHECK(rig.scripts.throwCount() == 2);
    CHECK_FALSE(rig.host->isFaulted("c"));
    CHECK_FALSE(rig.host->isFaulted("m"));
    // The bound: the mate saw the links the chain had after its first checkpoint, the one its process made and 255
    // more, which with the reaction that threw are that checkpoint's 256 jobs, exactly.
    CHECK(ScriptHost::kJobsPerCheckpoint == 256);
    CHECK(rig.node<Probe>("seen").controlAtZero == 256.0);
    for (int n = 2; n <= 5; ++n) {
        rig.run();
        INFO("block " << n);
        CHECK(rig.host->isFaulted("c"));
        CHECK_FALSE(rig.host->isFaulted("m"));
        REQUIRE(rig.node<Probe>("pm").events.size() == 1);
        CHECK(rig.node<Probe>("pm").events[0].data == bytes({n}));
        // The chain goes on at the mate's checkpoint, 256 jobs a block, each run cut short and charged to the chain.
        CHECK(rig.node<Probe>("seen").controlAtZero == 256.0 * n);
        CHECK(rig.scripts.jobsCutShort() == static_cast<std::uint32_t>(n + 1));
        CHECK(rig.scripts.throwCount() == static_cast<std::uint32_t>(n + 1));
    }
    // Removing the chain's node frees nothing in the runtime its closures live in, so the chain goes on, charged to no
    // node: cut short, counted, and no one's throw.
    REQUIRE(rig.set(doc(mate, mateWires)).ok);
    const std::uint32_t throws = rig.scripts.throwCount(), cut = rig.scripts.jobsCutShort();
    for (int n = 6; n <= 9; ++n) {
        rig.run();
        INFO("block " << n);
        CHECK_FALSE(rig.host->isFaulted("m"));
        REQUIRE(rig.node<Probe>("pm").events.size() == 1);
        CHECK(rig.node<Probe>("pm").events[0].data == bytes({n}));
    }
    CHECK(rig.scripts.throwCount() == throws);
    CHECK(rig.scripts.jobsCutShort() > cut);
    rig.reclaim();
    CHECK(rig.scripts.firstThrow().find("rp.toy.chain") == 0);
}

// Each sends its block count. The early node's create queues a queueMicrotask callback that throws, and the settler's
// onSettings one once its settings say fail, both under faultOnThrow, as is the mate, so a job charged to it in error
// would fault it. The hanger, without faultOnThrow, starts a chain of 300 links in its first block, whose last queues
// two promise reactions that never return.
const char* const kCheckpoints = R"JS(
const counting = (id, extra, hooks) => rp.defineNode({
  id, ...extra,
  settings: rp.s.object({ fail: rp.s.bool(false) }),
  ports: { in: rp.events.in(), out: rp.events.out() },
  create: () => {
    let n = 0;
    if (hooks.create) hooks.create();
    const made = { process: (b) => { b.send("out", 0, [++n & 0x7f]); if (n === 1 && hooks.first) hooks.first(); } };
    if (hooks.onSettings) made.onSettings = hooks.onSettings;
    return made;
  },
});
const boom = (where) => queueMicrotask(() => { throw new Error("from " + where); });
const hang = () => { for (;;) {} };
let links = 0;
const link = () => {
  if (++links < 300) return void Promise.resolve().then(link);
  Promise.resolve().then(hang);
  Promise.resolve().then(hang);
};
rp.register([
  counting("rp.toy.mate", { faultOnThrow: true }, {}),
  counting("rp.toy.early", { faultOnThrow: true }, { create: () => boom("create") }),
  counting("rp.toy.settler", { faultOnThrow: true }, { onSettings: (s) => { if (s.fail) boom("onSettings"); } }),
  counting("rp.toy.hanger", {}, { first: () => Promise.resolve().then(link) }),
]);
)JS";

TEST_CASE("what a fresh instance's create queues runs at a checkpoint of its own, charged to it: a faultOnThrow node whose "
          "create queues a throwing callback faults at its first block, a pack-mate planned before it uncharged",
          "[script][jobs][create]") {
    ScriptRig rig(kCheckpoints);
    REQUIRE(rig.set(doc(node("m", "rp.toy.mate") + "," + node("e", "rp.toy.early") + "," + node("pm", "rp.test.probe") +
                            "," + node("pe", "rp.test.probe"),
                        wire("m.out", "e.in") + "," + wire("m.out", "pm.events") + "," + wire("e.out", "pe.events")))
                .ok);
    for (int n = 1; n <= 3; ++n) {
        rig.run();
        INFO("block " << n);
        CHECK(rig.host->isFaulted("e"));  // from its first block, which its create's checkpoint faulted: silent
        CHECK(rig.node<Probe>("pe").events.empty());
        CHECK_FALSE(rig.host->isFaulted("m"));
        REQUIRE(rig.node<Probe>("pm").events.size() == 1);
        CHECK(rig.node<Probe>("pm").events[0].data == bytes({n}));
        CHECK(rig.scripts.throwCount() == 1);
    }
    rig.reclaim();
    CHECK(rig.scripts.firstThrow() == "rp.toy.early threw in a promise job: Error: from create");
}

TEST_CASE("what a script node's onSettings queues runs at the checkpoint after it, charged to it: under faultOnThrow, a "
          "throwing callback faults it at its next block",
          "[script][jobs][hook]") {
    ScriptRig rig(kCheckpoints);
    const auto graph = [](bool fail) {
        return doc(node("m", "rp.toy.mate") + "," + node("s", "rp.toy.settler", fail ? R"({"fail":true})" : "") + "," +
                       node("pm", "rp.test.probe") + "," + node("ps", "rp.test.probe"),
                   wire("m.out", "s.in") + "," + wire("m.out", "pm.events") + "," + wire("s.out", "ps.events"));
    };
    REQUIRE(rig.set(graph(false)).ok);
    rig.run();
    REQUIRE(rig.node<Probe>("ps").events.size() == 1);
    rp_node* const kept = rig.host->node("s");
    REQUIRE(rig.set(graph(true)).ok);  // a swap, adopted there and then (quiescent): onSettings at its commit
    REQUIRE(rig.host->node("s") == kept);
    CHECK(rig.scripts.throwCount() == 1);  // its callback, at the checkpoint after it
    CHECK_FALSE(rig.host->isFaulted("s"));
    rig.run();
    CHECK(rig.scripts.throwCount() == 1);
    CHECK(rig.host->isFaulted("s"));  // at its next block, which is silent
    CHECK(rig.node<Probe>("ps").events.empty());
    CHECK_FALSE(rig.host->isFaulted("m"));
    CHECK(rig.node<Probe>("pm").events.size() == 1);
    rig.reclaim();
    CHECK(rig.scripts.firstThrow() == "rp.toy.settler threw in a promise job: Error: from onSettings");
}

TEST_CASE("a node's leftover reaction the deadline stops at a pack-mate's checkpoint counts as its own call stopped: two "
          "in a row fault it at its next block, the pack-mates charged nothing",
          "[script][jobs][deadline]") {
    ScriptRig rig(kCheckpoints);
    rig.scripts.setCallDeadline(std::chrono::milliseconds(50));
    REQUIRE(rig.set(doc(node("h", "rp.toy.hanger") + "," + node("m1", "rp.toy.mate") + "," + node("m2", "rp.toy.mate") +
                            "," + node("ph", "rp.test.probe") + "," + node("p1", "rp.test.probe") + "," +
                            node("p2", "rp.test.probe"),
                        wire("h.out", "m1.in") + "," + wire("m1.out", "m2.in") + "," + wire("h.out", "ph.events") + "," +
                            wire("m1.out", "p1.events") + "," + wire("m2.out", "p2.events")))
                .ok);
    rig.run();
    // The hanger's checkpoint cut its chain short, its throw; the first mate's ran the 44 links left, then the first
    // reaction that never returns, which the deadline stopped: the hanger's first expiry. The second mate's ran the
    // other, its second in a row, so it faults at its next block. The mates, which fault on any throw charged to them,
    // run on.
    CHECK(rig.scripts.jobsCutShort() == 1);
    CHECK(rig.scripts.throwCount() == 3);
    CHECK_FALSE(rig.host->isFaulted("h"));
    REQUIRE(rig.node<Probe>("ph").events.size() == 1);
    for (int n = 2; n <= 3; ++n) {
        rig.run();
        INFO("block " << n);
        CHECK(rig.host->isFaulted("h"));
        CHECK(rig.node<Probe>("ph").events.empty());
        for (const char* mate : {"m1", "m2"}) CHECK_FALSE(rig.host->isFaulted(mate));
        REQUIRE(rig.node<Probe>("p2").events.size() == 1);
        CHECK(rig.node<Probe>("p2").events[0].data == bytes({n}));
        CHECK(rig.scripts.throwCount() == 3);
    }
}

TEST_CASE("a release runs its pack's leftovers charged to the live node that left them, whose cut short it is",
          "[script][jobs][release]") {
    ScriptRig rig(kChain);
    // The mate first (the planner orders nodes no wire orders as the document lists them), so no checkpoint follows the
    // chain's in the block: its leftovers wait.
    REQUIRE(rig.set(doc(node("m", "rp.toy.strict-mate") + "," + node("c", "rp.toy.chain"), "")).ok);
    rig.run();
    CHECK(rig.scripts.jobsCutShort() == 1);
    CHECK(rig.scripts.throwCount() == 1);
    REQUIRE(rig.set(doc(node("c", "rp.toy.chain"), "")).ok);  // the mate released: its release runs the chain on
    CHECK(rig.scripts.jobsCutShort() == 2);
    CHECK(rig.scripts.throwCount() == 2);  // the chain's second cut short in a row: it faults at its next block
    rig.run();
    CHECK(rig.host->isFaulted("c"));
    rig.reclaim();
    CHECK(rig.scripts.firstThrow().find("rp.toy.chain's promise jobs did not settle") == 0);
}

TEST_CASE("a queueMicrotask callback that throws is its node's throw, named by its type, and faults a faultOnThrow node; a "
          "promise reaction's throw only rejects its promise",
          "[script][jobs]") {
    ScriptRig rig(R"JS(
const microtask = (id, extra) => rp.defineNode({
  id, ...extra,
  ports: { out: rp.events.out() },
  create: () => {
    let n = 0;
    return {
      process(b) {
        ++n;
        if (n === 1) queueMicrotask(() => { throw new Error("from a microtask"); });
        if (n === 2) Promise.resolve().then(() => { throw new Error("a rejection, not a throw"); });
        b.send("out", 0, [n]);
      },
    };
  },
});
rp.register([microtask("rp.toy.microtask", {}), microtask("rp.toy.strict-microtask", { faultOnThrow: true })]);
)JS");
    REQUIRE(rig.set(doc(node("m", "rp.toy.microtask") + "," + node("p", "rp.test.probe"), wire("m.out", "p.events"))).ok);
    rig.run();
    CHECK(rig.scripts.throwCount() == 1);  // its own, at the checkpoint after its process
    CHECK_FALSE(rig.host->isFaulted("m"));
    rig.run();
    CHECK(rig.scripts.throwCount() == 1);
    REQUIRE(rig.node<Probe>("p").events.size() == 1);
    CHECK(rig.node<Probe>("p").events[0].data == bytes({2}));
    rig.reclaim();
    INFO(rig.scripts.firstThrow());
    CHECK(rig.scripts.firstThrow().find("rp.toy.microtask threw in a promise job: Error: from a microtask") == 0);
    REQUIRE(rig.set(doc(node("s", "rp.toy.strict-microtask") + "," + node("q", "rp.test.probe"), wire("s.out", "q.events"))).ok);
    rig.run();
    CHECK(rig.scripts.throwCount() == 2);
    CHECK(rig.host->isFaulted("s"));  // at once: the block whose job failed is silent
    CHECK(rig.node<Probe>("q").events.empty());
}

// Each allocates 1 MiB at a time on its second block, up to 64 MiB, and sends its block count every block: `hog`
// catches the error a refused allocation throws, `glutton` lets it go, and `job-hog` and `job-glutton` do the same in a
// promise job their process queues. The idler only sends its block count, which allocates a little every block and
// keeps none of it: running on in a pack the hogs took to its limit, it shows their frees were counted.
const char* const kHogs = R"JS(
const grab = (id, catches) => {
  const kept = [];
  if (!catches) { for (let k = 0; k < 64; ++k) kept.push(new Float64Array(1 << 17)); return; }
  try { for (let k = 0; k < 64; ++k) kept.push(new Float64Array(1 << 17)); } catch (e) { __probe("caught " + id); }
};
const hog = (id, catches, inJob) => rp.defineNode({
  id,
  ports: { out: rp.events.out() },
  create: () => {
    let n = 0;
    return {
      process(b) {
        b.send("out", 0, [++n]);
        if (n !== 2) return;
        if (inJob) Promise.resolve().then(() => grab(id, catches));
        else grab(id, catches);
      },
    };
  },
});
rp.register([hog("rp.toy.hog", true), hog("rp.toy.glutton", false), hog("rp.toy.job-hog", true, true),
             hog("rp.toy.job-glutton", false, true), rp.defineNode({
  id: "rp.toy.idler",
  ports: { out: rp.events.out() },
  create: () => { let n = 0; return { process(b) { b.send("out", 0, [++n]); } }; },
})]);
)JS";

TEST_CASE("a script node that allocates past its pack's memory limit faults at once, whether or not it catches the error, "
          "and a node of the same pack that keeps nothing runs on",
          "[script][memory]") {
    constexpr std::size_t kLimit = std::size_t{16} << 20;
    ScriptRig rig(kHogs, 256, 48000.0, kLimit);
    REQUIRE(rig.set(doc(node("h", "rp.toy.hog") + "," + node("g", "rp.toy.glutton") + "," + node("i", "rp.toy.idler") + "," +
                            node("ph", "rp.test.probe") + "," + node("pg", "rp.test.probe") + "," + node("pi", "rp.test.probe"),
                        wire("h.out", "ph.events") + "," + wire("g.out", "pg.events") + "," + wire("i.out", "pi.events")))
                .ok);
    rig.run();
    CHECK(rig.node<Probe>("ph").events.size() == 1);
    CHECK(rig.node<Probe>("pg").events.size() == 1);
    rig.run();  // both hogs run out
    CHECK(rig.log.count("caught rp.toy.hog") == 1);
    CHECK(rig.host->isFaulted("h"));  // at once, though it caught the error: the block is silent
    CHECK(rig.host->isFaulted("g"));
    CHECK(rig.node<Probe>("ph").events.empty());
    CHECK(rig.node<Probe>("pg").events.empty());
    CHECK(rig.scripts.throwCount() == 2);  // each hog's: the refusal the one caught, the throw the other let go
    for (int n = 2; n <= 4; ++n) {
        if (n > 2) rig.run();
        INFO("block " << n);
        CHECK_FALSE(rig.host->isFaulted("i"));
        REQUIRE(rig.node<Probe>("pi").events.size() == 1);
        CHECK(rig.node<Probe>("pi").events[0].data == bytes({n}));
    }
    CHECK(rig.scripts.throwCount() == 2);
    rig.reclaim();
    INFO(rig.scripts.firstThrow());
    // The hog's refusal, not the glutton's throw: the hog runs first, the planner ordering nodes no wire orders as the
    // document lists them.
    CHECK(rig.scripts.firstThrow().find("rp.toy.hog reached its pack's 16 MiB memory limit in process") == 0);
}

TEST_CASE("an allocation refused in a script node's promise job faults it at once, whether or not the job catches the "
          "error, and a node of the same pack that keeps nothing runs on",
          "[script][memory][jobs]") {
    constexpr std::size_t kLimit = std::size_t{16} << 20;
    ScriptRig rig(kHogs, 256, 48000.0, kLimit);
    REQUIRE(rig.set(doc(node("h", "rp.toy.job-hog") + "," + node("g", "rp.toy.job-glutton") + "," + node("i", "rp.toy.idler") +
                            "," + node("ph", "rp.test.probe") + "," + node("pg", "rp.test.probe") + "," +
                            node("pi", "rp.test.probe"),
                        wire("h.out", "ph.events") + "," + wire("g.out", "pg.events") + "," + wire("i.out", "pi.events")))
                .ok);
    rig.run(64, 2);  // each hog's job, queued by its second process, runs out at the checkpoint after it
    CHECK(rig.log.count("caught rp.toy.job-hog") == 1);
    CHECK(rig.host->isFaulted("h"));  // at once, in the block whose checkpoint ran the job: silent
    CHECK(rig.host->isFaulted("g"));
    CHECK(rig.node<Probe>("ph").events.empty());
    CHECK(rig.node<Probe>("pg").events.empty());
    CHECK(rig.scripts.throwCount() == 2);  // the refusal the one job caught, the throw the other let go
    rig.run(64, 2);
    CHECK_FALSE(rig.host->isFaulted("i"));
    REQUIRE(rig.node<Probe>("pi").events.size() == 1);
    CHECK(rig.node<Probe>("pi").events[0].data == bytes({4}));
    CHECK(rig.scripts.throwCount() == 2);
    rig.reclaim();
    INFO(rig.scripts.firstThrow());
    // Both hogs fail in the same block, and the first throw kept is the job-hog's, not the job-glutton's: the plan runs
    // it first because nothing orders the two but the document, whose order breaks the tie.
    CHECK(rig.scripts.firstThrow().find("rp.toy.job-hog ") == 0);
    CHECK(rig.scripts.firstThrow().find("16 MiB memory limit in a promise job (an allocation was refused), and was "
                                        "faulted") != std::string::npos);
}

// What runs between two calls into a pack's nodes. Each node sends its block count, and holds what `make` makes: the
// holder a __greedy() object, whose finalizer is refused an allocation (ScriptRig.hpp), the cycler one inside a cycle
// only a collection frees, and the registrant a cycle registered with a FinalizationRegistry whose callback throws.
// The reshaper registers its input's message array, which a reshape frees, and has no onSettings. The lingerer starts
// a chain of 300 jobs in its first block, which leaves 44 after its own checkpoint.
const char* const kBetweenCalls = R"JS(
globalThis.finalized = new FinalizationRegistry((tag) => { throw new Error("finalized " + tag); });
const counting = (id, extra, make) => rp.defineNode({
  id, ...extra,
  ports: { in: rp.events.in(), out: rp.events.out() },
  create: () => {
    const held = make ? make() : null;
    let n = 0;
    return { process: (b) => { b.send("out", 0, [++n & 0x7f]); void held; } };
  },
});
const cycle = () => { const self = {}; self.self = self; return self; };
rp.register([
  counting("rp.toy.holder", {}, () => __greedy()),
  counting("rp.toy.cycler", {}, () => { const c = cycle(); c.greedy = __greedy(); return c; }),
  counting("rp.toy.registrant", {}, () => {
    const c = cycle();
    globalThis.finalized.register(c, "registrant");
    return c;
  }),
  counting("rp.toy.calm", {}),
  counting("rp.toy.strict-calm", { faultOnThrow: true }),
  rp.defineNode({
    id: "rp.toy.reshaper", reshapes: true,
    settings: rp.s.object({ outs: rp.s.int({ min: 1, max: 2, default: 1 }) }),
    ports: (s) => (s.outs === 1 ? { in: rp.events.in(), out1: rp.events.out() }
                                : { in: rp.events.in(), out1: rp.events.out(), out2: rp.events.out() }),
    create: () => {
      let n = 0;
      return { process: (b) => { if (++n === 1) globalThis.finalized.register(b.messages("in"), "reshaper"); } };
    },
  }),
  rp.defineNode({
    id: "rp.toy.lingerer",
    ports: { in: rp.events.in(), out: rp.events.out() },
    create: () => {
      let n = 0, links = 0;
      const link = () => { if (++links < 300) Promise.resolve().then(link); };
      return { process: (b) => { b.send("out", 0, [++n & 0x7f]); if (n === 1) Promise.resolve().then(link); } };
    },
  }),
]);
)JS";

TEST_CASE("what is done between two calls into a pack's nodes is charged to neither: an allocation refused while JS is "
          "freed, and a FinalizationRegistry callback a quiescent collection or a reshape's freeing queues",
          "[script][jobs][between]") {
    {
        INFO("an allocation refused as a release frees a node's JS, with another node's leftovers pending");
        ScriptRig rig(kBetweenCalls);
        // The holder before the lingerer, so no checkpoint follows the lingerer's in the block: its leftovers wait.
        REQUIRE(rig.set(doc(node("h", "rp.toy.holder") + "," + node("l", "rp.toy.lingerer"), wire("h.out", "l.in")))
                    .ok);
        rig.run();
        CHECK(rig.scripts.jobsCutShort() == 1);
        CHECK(rig.scripts.throwCount() == 1);
        REQUIRE(rig.set(doc(node("l", "rp.toy.lingerer"), "")).ok);  // the holder released: its finalizer refused
        CHECK(rig.log.count("greedy finalized") == 1);
        rig.run(64, 2);
        // The release ran the lingerer's 44 leftovers, charged to it and settling: its one cut short is all it owes.
        CHECK_FALSE(rig.host->isFaulted("l"));
        CHECK(rig.scripts.throwCount() == 1);
        CHECK(rig.scripts.jobsCutShort() == 1);
    }
    {
        INFO("an allocation refused as a quiescent collection frees a released node's cycle");
        ScriptRig rig(kBetweenCalls);
        REQUIRE(rig.set(doc(node("c", "rp.toy.cycler") + "," + node("m", "rp.toy.calm"), "")).ok);
        rig.run();
        REQUIRE(rig.set(doc(node("m", "rp.toy.calm"), "")).ok);  // the cycler released, and its cycle collected
        CHECK(rig.log.count("greedy finalized") == 1);
        rig.run(64, 2);
        CHECK_FALSE(rig.host->isFaulted("m"));
        CHECK(rig.scripts.throwCount() == 0);
    }
    {
        INFO("a FinalizationRegistry callback a quiescent collection queues");
        ScriptRig rig(kBetweenCalls);
        REQUIRE(rig.set(doc(node("r", "rp.toy.registrant") + "," + node("m", "rp.toy.strict-calm"), "")).ok);
        rig.run();
        REQUIRE(rig.set(doc(node("m", "rp.toy.strict-calm"), "")).ok);  // the callback runs as the collection's
        CHECK(rig.scripts.throwCount() == 1);
        rig.run(64, 2);
        CHECK_FALSE(rig.host->isFaulted("m"));
        CHECK(rig.scripts.throwCount() == 1);
        rig.reclaim();
        CHECK(rig.scripts.firstThrow() == "a promise job threw: Error: finalized registrant");
    }
    {
        INFO("a FinalizationRegistry callback a reshape's freeing queues, its node having no onSettings");
        ScriptRig rig(kBetweenCalls);
        // The strict mate before the reshaper: it has the next call into the pack after the reshaper's commit.
        const auto graph = [](int outs) {
            return doc(node("m", "rp.toy.strict-calm") + "," +
                           node("s", "rp.toy.reshaper", R"({"outs":)" + std::to_string(outs) + "}"),
                       wire("m.out", "s.in"));
        };
        REQUIRE(rig.set(graph(1)).ok);
        rig.run();
        rp_node* const kept = rig.host->node("s");
        REQUIRE(rig.set(graph(2)).ok);
        REQUIRE(rig.host->node("s") == kept);
        rig.run(64, 2);
        // The callback ran at the reshaper's commit, charged to it, which runs on: no faultOnThrow.
        CHECK_FALSE(rig.host->isFaulted("m"));
        CHECK_FALSE(rig.host->isFaulted("s"));
        CHECK(rig.scripts.throwCount() == 1);
        rig.reclaim();
        CHECK(rig.scripts.firstThrow() == "rp.toy.reshaper threw in a promise job: Error: finalized reshaper");
    }
}
