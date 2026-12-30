// What a script node does that the host answers as a fault or a throw (docs/modular-graph-phase-b3a-design.md section
// 2): a refused write onto what a node holds is its throw, while the accessors one hangs on the shared prototypes
// charge no other, a method only Object.prototype holds is adopted by none, and none replaces a method of the frozen
// Block prototype; faultOnThrow covers every hook; and a call past its deadline is stopped.
//
// Run via `pnpm test:plugin engine-graph`.

#include <chrono>
#include <cstdint>
#include <mutex>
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

namespace {

// One node twice, the first faulting on a throw: its onSettings refuses settings that say fail "settings", and its
// portsChanged throws once settings that say fail "ports" are its.
const char* const kBrittle = R"JS(
const brittle = (id, extra) => rp.defineNode({
  id, ...extra, reshapes: true,
  settings: rp.s.object({ fail: rp.s.enum(["none", "settings", "ports"], "none"),
                          outs: rp.s.int({ min: 1, max: 2, default: 1 }) }),
  ports: (s) => (s.outs === 1 ? { out1: rp.events.out() } : { out1: rp.events.out(), out2: rp.events.out() }),
  create: ({ settings }) => {
    let fail = settings.fail;
    return {
      process(b) { b.send("out1", 0, [1]); },
      onSettings(s) { if (s.fail === "settings") throw new Error("cannot take these"); fail = s.fail; },
      portsChanged() { if (fail === "ports") throw new Error("cannot rewire"); },
    };
  },
});
rp.register([brittle("rp.toy.brittle", { faultOnThrow: true }), brittle("rp.toy.sturdy", {})]);
)JS";

}  // namespace

namespace {

// Hangs a trap, in its first block, on what the block path fills for it: a setter that throws on a message's frame, on
// a control change's value or on the control stream's start, or a message, the messages array, the changes array or
// the control stream frozen whole. Its second block reads that input under a catch, its third uncaught, and its fourth
// not at all; each says whether an exception is pending, and sends its block's number, when it gets that far.
// rp.toy.trap-transport hangs one on the transport, which the host writes before every process call, and sends, as
// does rp.toy.strict-trap-transport, which faults on a throw. rp.toy.trap-audio writes 0.5 into each view of its output
// it can reach, then hangs a setter on the views array's first slot that throws (or runs for ever), or freezes the
// array, which the host writes when the block's length moves; rp.toy.strict-trap-audio is the setter's, faulting on a
// throw. rp.toy.asker, after one, says whether an exception is pending.
const char* const kTrap = R"JS(
const trapTransport = (id, extra) => rp.defineNode({
  id, ...extra,
  ports: { out: rp.events.out() },
  create: () => {
    let armed = false;
    return {
      process(b) {
        if (!armed) Object.defineProperty(b.transport, "tempo", { set() { throw new Error("trapped"); } });
        armed = true;
        b.send("out", 0, [1]);
      },
    };
  },
});
const trapAudio = (id, extra) => rp.defineNode({
  id, ...extra,
  settings: rp.s.object({ on: rp.s.string("setter") }),
  ports: { out: rp.audio.out(rp.channels.stereo()), sent: rp.events.out() },
  create: ({ settings: { on } }) => {
    let armed = false;
    return {
      process(b) {
        const outs = b.audio("out");
        for (let c = 0; c < outs.length; ++c) if (outs[c]) outs[c].fill(0.5);
        if (!armed) {
          armed = true;
          if (on === "frozen") Object.freeze(outs);
          else Object.defineProperty(outs, 0, { configurable: true, get() { return undefined; },
                                                set() { if (on === "spin") for (;;) {} throw new Error("trapped"); } });
        }
        b.send("sent", 0, [1]);
      },
    };
  },
});
rp.register([rp.defineNode({
  id: "rp.toy.trap",
  settings: rp.s.object({ on: rp.s.string("message") }),
  ports: { in: rp.events.in(), level: rp.control.in(), out: rp.events.out() },
  create: ({ settings: { on } }) => {
    let n = 0;
    const read = (b) => (on === "message" || on === "frozen" || on === "frozen-array" ? b.messages("in") : b.control("level"));
    const thrower = { set() { throw new Error("trapped"); } };
    return {
      process(b) {
        ++n;
        if (n === 1) {
          if (on === "message") Object.defineProperty(b.messages("in")[0], "frame", thrower);
          else if (on === "frozen") Object.freeze(b.messages("in")[0]);
          else if (on === "frozen-array") Object.freeze(b.messages("in"));
          else if (on === "change") Object.defineProperty(b.control("level").changes[0], "value", thrower);
          else if (on === "frozen-changes") Object.freeze(b.control("level").changes);
          else if (on === "frozen-stream") Object.freeze(b.control("level"));
          else Object.defineProperty(b.control("level"), "start", thrower);
        } else if (n === 2) {
          try { read(b); __probe("read"); } catch (e) { __probe("caught " + e.name); }
        } else if (n === 3) {
          read(b);
          __probe("read");
        }
        __probe(__pending() ? "pending" : "clear");
        __probe(b.send("out", 0, [n]) ? "sent" : "refused");
      },
    };
  },
}), trapTransport("rp.toy.trap-transport", {}), trapTransport("rp.toy.strict-trap-transport", { faultOnThrow: true }),
trapAudio("rp.toy.trap-audio", {}), trapAudio("rp.toy.strict-trap-audio", { faultOnThrow: true }), rp.defineNode({
  id: "rp.toy.asker",
  ports: { in: rp.events.in() },
  create: () => ({ process(b) { b.messages("in"); __probe(__pending() ? "pending" : "clear"); } }),
})]);
)JS";

// The one realm every script node of a pack shares (these toys are all one pack's, the bundle a ScriptRig loads as its
// built-in pack). rp.toy.polluter, in its first block, hangs a getter and a setter that throw (saying so first) on
// Array.prototype's first indices and on Object.prototype for every name the host writes onto what it makes, as a node,
// or the bundle, may; then shows each took, on a fresh object or array. Its settings add the names the host reads a
// node's methods by: hooks "throw" traps them too, and hooks "adopt" makes each a function on Object.prototype that
// says it ran. rp.toy.tidy, planned after it, does nothing a node should not: it passes its messages and control
// changes on, scales its audio by its param and its block's number, reads its transport and says whether an exception
// is pending and how many views it got; with shrink "arrays" it takes back every array it was handed once it has read
// it, every block, draining its messages with shift and emptying its changes and both views arrays (a zero length, a
// splice). It calls no builtin that keeps an array of its own, as JSON.stringify does: QuickJS pushes onto one through
// the prototype chain, so the traps would meet the node's own call, which is no write of the host's. rp.toy.hollow's
// create returns no process; rp.toy.classy's returns a class instance, its process and portsChanged on its class's
// prototype and its onSettings on its base class's. rp.toy.vandal, in its first block, tries every way to replace,
// remove or shadow a method on the Block prototype every node of its pack shares, and says whether all of it stood.
const char* const kRealm = R"JS(
class Base { onSettings(s) { __probe("classy onSettings " + s.tag); } }
class Classy extends Base {
  process() { __probe("classy process"); }
  portsChanged(connected) { __probe("classy ports " + connected.join(",")); }
}
// Its process and onSettings are getters on its base class, which hand back what the instance holds.
class Accessed { get process() { return this.run; } get onSettings() { return this.swap; } }
class Handled extends Accessed {
  constructor() {
    super();
    this.run = () => __probe("handled process");
    this.swap = (s) => __probe("handled onSettings " + s.tag);
  }
}
rp.register([rp.defineNode({
  id: "rp.toy.polluter",
  settings: rp.s.object({ hooks: rp.s.enum(["none", "throw", "adopt"], "none") }),
  ports: { out: rp.events.out() },
  create: ({ settings: { hooks } }) => {
    let quiet = false, done = false;
    const trap = (name) => ({
      configurable: true,
      get() { if (!quiet) __probe("got " + name); throw new Error("polluted " + name); },
      set(v) { if (!quiet) __probe("set " + name); throw new Error("polluted " + name); },
    });
    const adopted = (name) => ({ configurable: true, writable: true, value: function () { __probe("adopted " + name); } });
    // "value" last: Object.defineProperty reads a descriptor's value through the prototype chain.
    const names = ["frames", "transport", "sampleRate", "tempo", "ppq", "playing", "frame", "data", "flags", "start",
                   "changes", "settings", "maxFrames", "value"];
    const methods = ["process", "onSettings", "portsChanged", "activate"];
    if (hooks === "throw") names.unshift(...methods);
    return {
      process() {
        if (done) return;
        done = true;
        for (let i = 0; i < 8; ++i) Object.defineProperty(Array.prototype, i, trap("[" + i + "]"));
        if (hooks === "adopt")
          for (let k = 0; k < methods.length; ++k) Object.defineProperty(Object.prototype, methods[k], adopted(methods[k]));
        for (let k = 0; k < names.length; ++k) Object.defineProperty(Object.prototype, names[k], trap(names[k]));
        quiet = true;
        let took = 0;
        for (let k = 0; k < names.length; ++k) try { ({})[names[k]] = 1; } catch (e) { ++took; }
        for (let i = 0; i < 8; ++i) try { [][i] = 1; } catch (e) { ++took; }
        quiet = false;
        __probe("polluted " + took);
      },
    };
  },
}), rp.defineNode({
  id: "rp.toy.tidy",
  settings: rp.s.object({ shrink: rp.s.enum(["none", "arrays"], "none"), tag: rp.s.number(0) }),
  ports: { in: rp.events.in(), level: rp.control.in(), audioIn: rp.audio.in(), out: rp.events.out({ messages: 16 }),
           audioOut: rp.audio.out(rp.channels.match("audioIn")), changes: rp.control.out() },
  params: { gain: rp.param.float({ name: "Gain", min: 0, max: 4, default: 0.5 }) },
  create: ({ settings, sampleRate, maxFrames }) => {
    __probe("created " + sampleRate + " " + maxFrames + " " + typeof settings);
    const shrink = settings.shrink === "arrays";
    let n = 0;
    return {
      process(b) {
        ++n;
        const ms = b.messages("in");
        if (shrink) while (ms.length > 0) { const m = ms.shift(); b.send("out", m.frame, m.data, m.flags); }
        else for (let i = 0; i < ms.length; ++i) b.send("out", ms[i].frame, ms[i].data, ms[i].flags);
        const changes = b.control("level").changes;
        for (let k = 0; k < changes.length; ++k) b.emit("changes", changes[k].frame, changes[k].value);
        const g = b.control("gain").start * n;
        const ins = b.audio("audioIn"), outs = b.audio("audioOut");
        for (let c = 0; c < outs.length; ++c) { const i = ins[c], o = outs[c]; for (let f = 0; f < b.frames; ++f) o[f] = i[f] * g; }
        const t = b.transport;
        __probe((__pending() ? "pending " : "clear ") + t.sampleRate + " " + t.tempo + " " + t.playing + " " + ins.length + "/" +
                outs.length);
        if (shrink) {
          changes.length = 0;
          ins.splice(0, ins.length);
          outs.length = 0;
        }
      },
      portsChanged(connected) { __probe("ports " + connected.join(",")); },
    };
  },
}), rp.defineNode({
  id: "rp.toy.hollow",
  ports: { out: rp.events.out() },
  create: () => ({}),
}), rp.defineNode({
  id: "rp.toy.classy",
  settings: rp.s.object({ tag: rp.s.number(0) }),
  ports: { out: rp.events.out() },
  create: () => new Classy(),
}), rp.defineNode({
  id: "rp.toy.handled",
  settings: rp.s.object({ tag: rp.s.number(0) }),
  ports: { out: rp.events.out() },
  create: () => new Handled(),
}), rp.defineNode({
  // A test double: a Proxy with nothing of its own (no getOwnPropertyDescriptor trap) whose get trap answers process
  // and onSettings, as the object create returns ("self") or as that object's prototype ("proto"). Its process says
  // whether the trap was handed the object create returned as the receiver.
  id: "rp.toy.wrapped",
  settings: rp.s.object({ at: rp.s.enum(["self", "proto"], "self"), tag: rp.s.number(0) }),
  ports: { out: rp.events.out() },
  create: ({ settings }) => {
    const handler = {
      get: (target, key, receiver) => {
        if (key === "process") return () => __probe("wrapped process " + (receiver === self));
        if (key === "onSettings") return (s) => __probe("wrapped onSettings " + s.tag);
        return undefined;
      },
    };
    const self = settings.at === "self" ? new Proxy({}, handler) : Object.create(new Proxy({}, handler));
    return self;
  },
}), rp.defineNode({
  // Its prototype is a Proxy over itself, which setPrototypeOf's cycle check cannot see through: the chain past its
  // own process cycles for ever.
  id: "rp.toy.looped",
  ports: { out: rp.events.out() },
  create: () => {
    const t = { process() { __probe("looped process"); } };
    Object.setPrototypeOf(t, new Proxy(t, {}));
    return t;
  },
}), rp.defineNode({
  // Its process on the last of `depth` plain objects, each the prototype of the one before.
  id: "rp.toy.deep",
  settings: rp.s.object({ depth: rp.s.number(1) }),
  ports: { out: rp.events.out() },
  create: ({ settings }) => {
    let o = { process() { __probe("deep process"); } };
    for (let i = 1; i < settings.depth; ++i) o = Object.create(o);
    return o;
  },
}), rp.defineNode({
  id: "rp.toy.vandal",
  ports: { out: rp.events.out() },
  create: () => {
    let done = false;
    return {
      process(b) {
        if (done) return;
        done = true;
        const spy = function () { __probe("spied"); return []; };
        const attempt = (f) => { try { f(); } catch (e) {} };
        const owner = Object.getPrototypeOf(b), names = ["messages", "send", "control", "emit", "audio"];
        let intact = true;
        for (let k = 0; k < names.length; ++k) {
          const name = names[k], kept = owner[name];
          attempt(() => { owner[name] = spy; });
          attempt(() => Object.defineProperty(owner, name, { value: spy }));
          attempt(() => Object.defineProperty(owner, name, { get: () => spy }));
          attempt(() => { delete owner[name]; });
          attempt(() => Object.defineProperty(kept, "call", { value: spy }));
          attempt(() => Object.setPrototypeOf(kept, { call: spy }));
          intact = intact && owner[name] === kept && Object.isFrozen(kept);
        }
        attempt(() => Object.setPrototypeOf(owner, { messages: spy }));
        attempt(() => Object.defineProperty(owner, "extra", { value: spy }));
        intact = intact && Object.isFrozen(owner) && Object.getPrototypeOf(owner) === Object.prototype && !("extra" in owner);
        __probe(intact ? "intact" : "vandalized");
      },
    };
  },
})]);
)JS";

std::vector<std::string> tagsOf(rp::host::test::ProbeLog& log) {
    const std::lock_guard<std::mutex> lock(log.mutex);
    std::vector<std::string> tags;
    for (const auto& call : log.calls) tags.push_back(call.first);
    return tags;
}

// The tags a polluter's accessor, an adopted method or a vandal's spy says when it runs, and a pending exception.
std::vector<std::string> trapsHit(rp::host::test::ProbeLog& log) {
    std::vector<std::string> hit;
    for (const auto& tag : tagsOf(log))
        for (const char* said : {"got ", "set ", "adopted ", "spied", "pending"})
            if (tag.rfind(said, 0) == 0) hit.push_back(tag);
    return hit;
}

// rp.toy.tidy, with these settings, beside `first`, fed by a feed, a constant and a source, its outputs into a probe and
// a sink.
std::string tidyDoc(const std::string& first, const std::string& settings) {
    const std::string nodes = first + "," + node("feed", "rp.test.feed") + "," +
                              node("k", "rp.core.constant", "", R"({"value":0.5})") + "," + node("src", "rp.test.source") + "," +
                              node("t", "rp.toy.tidy", settings) + "," + node("p", "rp.test.probe") + "," + node("sink", "rp.test.sink");
    const std::string wires = wire("feed.midi", "t.in") + "," + wire("k.out", "t.level") + "," + wire("src.out", "t.audioIn") + "," +
                              wire("t.out", "p.events") + "," + wire("t.changes", "p.control") + "," + wire("t.audioOut", "sink.in");
    return doc(nodes, wires);
}

// That document planned, `first` planned alone and run a block already (so the realm is as it left it before the tidy
// node is made), and four blocks of alternating length run, so every block makes the views again: each block's messages,
// its control change and its audio (the source's 1, by the gain param's default and the block's number) reach the tidy
// node's outputs whole, and nothing is charged to it.
void runTidy(ScriptRig& rig, const std::string& first, const std::string& settings) {
    REQUIRE(rig.set(tidyDoc(first, settings)).ok);
    CHECK(rig.log.count("created 48000 256 object") == 1);
    CHECK(rig.log.count("ports true,true,true") == 1);
    auto& feed = rig.node<Feed>("feed");
    const auto& probe = rig.node<Probe>("p");
    const auto& sink = rig.node<gt::Sink>("sink");
    // Its messages array and their pool grow over the first two blocks, and the fourth has no message.
    const std::uint32_t counts[] = {3, 5, 1, 0};
    const std::uint32_t frames[] = {64, 32, 64, 32};
    for (int n = 0; n < 4; ++n) {
        INFO("block " << n + 1);
        std::vector<rp::host::test::Message> sent;
        for (std::uint32_t i = 0; i < counts[n]; ++i) sent.push_back({i, bytes({0x90, static_cast<int>(60 + i), 100})});
        feed.next[Feed::Midi] = sent;
        if (n > 0) REQUIRE(rig.host->setParam("k", "value", 0.25 * n, 10));
        rig.run(frames[n]);
        CHECK(rig.scripts.throwCount() == 0);
        CHECK_FALSE(rig.host->isFaulted("t"));
        CHECK(probe.events == sent);
        CHECK(probe.controlChanges == std::vector<double>{n == 0 ? 0.5 : 0.25 * n});
        CHECK(sink.first[0] == 0.5f * static_cast<float>(n + 1));
        CHECK(sink.last[1] == 0.5f * static_cast<float>(n + 1));
    }
    CHECK(rig.log.count("clear 48000 120 false 2/2") == 4);
}

}  // namespace

TEST_CASE("a write the block path makes onto what a script node holds that fails is the node's throw, and leaves nothing "
          "pending",
          "[script][trap]") {
    struct Case {
        const char* on;
        const char* thrown;
    };
    for (const Case& c : {Case{"message", "Error"}, Case{"frozen", "TypeError"}, Case{"frozen-array", "TypeError"},
                          Case{"change", "Error"}, Case{"frozen-changes", "TypeError"}, Case{"frozen-stream", "TypeError"},
                          Case{"start", "Error"}}) {
        INFO(c.on);
        ScriptRig rig(kTrap);
        REQUIRE(rig.set(doc(node("feed", "rp.test.feed") + "," + node("k", "rp.core.constant", "", R"({"value":0.5})") + "," +
                                node("t", "rp.toy.trap", std::string(R"({"on":")") + c.on + "\"}") + "," + node("p", "rp.test.probe"),
                            wire("feed.midi", "t.in") + "," + wire("k.out", "t.level") + "," + wire("t.out", "p.events")))
                    .ok);
        auto& feed = rig.node<Feed>("feed");
        const auto& probe = rig.node<Probe>("p");
        for (int n = 1; n <= 4; ++n) {
            INFO("block " << n);
            if (n < 4) feed.next[Feed::Midi] = {{static_cast<std::uint32_t>(n), bytes({0x90, 60, 100})}};
            if (n > 1) REQUIRE(rig.host->setParam("k", "value", 0.1 * n, 10));  // a change for the fill to write
            rig.run();
            // Sent, but by the third block, whose read the node does not catch: its throw ends the call first.
            CHECK(probe.events.size() == (n == 3 ? 0u : 1u));
            if (n != 3 && !probe.events.empty()) CHECK(probe.events[0].data == bytes({n}));
            CHECK(rig.scripts.throwCount() == (n < 3 ? 0u : 1u));
        }
        const std::vector<std::string> said{
            "clear", "sent", std::string("caught ") + c.thrown, "clear", "sent", "clear", "sent"};
        CHECK(tagsOf(rig.log) == said);
        CHECK_FALSE(rig.host->isFaulted("t"));
        rig.reclaim();
        INFO(rig.scripts.firstThrow());
        CHECK(rig.scripts.firstThrow().find(std::string("rp.toy.trap threw in process: ") + c.thrown) == 0);
    }
}

TEST_CASE("a write onto a script node's transport that fails is a throw in its process, which then does not run",
          "[script][trap]") {
    ScriptRig rig(kTrap);
    REQUIRE(rig.set(doc(node("t", "rp.toy.trap-transport") + "," + node("a", "rp.toy.asker") + "," + node("p", "rp.test.probe"),
                        wire("t.out", "a.in") + "," + wire("t.out", "p.events")))
                .ok);
    for (int n = 1; n <= 3; ++n) {
        INFO("block " << n);
        rig.run();
        CHECK(rig.node<Probe>("p").events.size() == (n == 1 ? 1u : 0u));  // its first block only
        CHECK(rig.scripts.throwCount() == static_cast<std::uint32_t>(n - 1));
    }
    CHECK(tagsOf(rig.log) == std::vector<std::string>{"clear", "clear", "clear"});
    CHECK_FALSE(rig.host->isFaulted("t"));
    rig.reclaim();
    INFO(rig.scripts.firstThrow());
    CHECK(rig.scripts.firstThrow().find("rp.toy.trap-transport threw in process: Error: trapped") == 0);
}

TEST_CASE("a write onto a faultOnThrow script node's transport that fails faults it, as a throw in its process does",
          "[script][trap][fault-on-throw]") {
    ScriptRig rig(kTrap);
    REQUIRE(rig.set(doc(node("t", "rp.toy.strict-trap-transport") + "," + node("p", "rp.test.probe"), wire("t.out", "p.events"))).ok);
    const auto& probe = rig.node<Probe>("p");
    rig.run();
    CHECK(probe.events.size() == 1);
    CHECK_FALSE(rig.host->isFaulted("t"));
    rig.run();  // the write onto its transport fails before process runs
    CHECK(rig.scripts.throwCount() == 1);
    CHECK(rig.host->isFaulted("t"));
    CHECK(probe.events.empty());
    rig.run();  // bypassed from now on: nothing runs, so nothing more is counted
    CHECK(rig.scripts.throwCount() == 1);
    CHECK(probe.events.empty());
}

TEST_CASE("a refused write onto a script node's audio views is a throw in its process, which then does not run",
          "[script][trap][audio]") {
    struct Case {
        const char*   type;
        const char*   on;
        const char*   first;      // how the first throw is told
        std::uint32_t throws[2];  // after the third block, and the fourth
        bool          faulted[2];
    };
    // The host writes the views when the block's length moves (the third block, 32 frames), and again the block after,
    // since a refused write leaves them all to be made again. The deadline stopping the setter is a throw as any other:
    // faulted on the second in a row, or under faultOnThrow on the first.
    for (const Case& c :
         {Case{"rp.toy.trap-audio", "setter", "rp.toy.trap-audio threw in process: Error: trapped", {1, 2}, {false, false}},
          Case{"rp.toy.trap-audio", "frozen", "rp.toy.trap-audio threw in process: TypeError", {1, 2}, {false, false}},
          Case{"rp.toy.trap-audio", "spin",
               "rp.toy.trap-audio ran past the 50 ms call deadline in process (CPU time), and was stopped", {1, 2}, {false, true}},
          Case{"rp.toy.strict-trap-audio", "setter", "rp.toy.strict-trap-audio threw in process: Error: trapped", {1, 1},
               {true, true}}}) {
        INFO(c.type << " " << c.on);
        ScriptRig rig(kTrap);
        rig.scripts.setCallDeadline(std::chrono::milliseconds(50));
        REQUIRE(rig.set(doc(node("t", c.type, std::string(R"({"on":")") + c.on + "\"}") + "," + node("a", "rp.toy.asker") + "," +
                                node("p", "rp.test.probe") + "," + node("sink", "rp.test.sink"),
                            wire("t.sent", "a.in") + "," + wire("t.sent", "p.events") + "," + wire("t.out", "sink.in")))
                    .ok);
        const auto& probe = rig.node<Probe>("p");
        const auto& sink = rig.node<gt::Sink>("sink");
        rig.run(64, 2);  // the first arms the trap; the second, as long, writes no view, so runs
        CHECK(probe.events.size() == 1);
        CHECK(sink.first[1] == 0.5f);
        CHECK(rig.scripts.throwCount() == 0);
        for (int k = 0; k < 2; ++k) {
            INFO("block " << 3 + k);
            rig.run(32);
            CHECK(probe.events.empty());   // its process did not run
            CHECK(sink.first[0] == 0.0f);  // and its outputs are silent
            CHECK(sink.first[1] == 0.0f);
            CHECK(rig.scripts.throwCount() == c.throws[k]);
            CHECK(rig.host->isFaulted("t") == c.faulted[k]);
        }
        CHECK(tagsOf(rig.log) == std::vector<std::string>(4, "clear"));
        rig.reclaim();
        INFO(rig.scripts.firstThrow());
        CHECK(rig.scripts.firstThrow().find(c.first) == 0);
    }
}

TEST_CASE("the accessors a script node hangs on the shared prototypes run for none of the host's writes, so a node beside it "
          "runs uncharged, even one that takes back every array it is handed",
          "[script][trap][realm]") {
    // With "arrays", every block's fill writes onto slots the tidy node took away (a shift, a zero length, a splice).
    for (const char* shrink : {"none", "arrays"}) {
        INFO("shrink " << shrink);
        ScriptRig rig(kRealm);
        REQUIRE(rig.set(doc(node("x", "rp.toy.polluter"), "")).ok);
        rig.run();
        REQUIRE(rig.log.count("polluted 22") == 1);  // every trap took
        runTidy(rig, node("x", "rp.toy.polluter"), std::string(R"({"shrink":")") + shrink + "\"}");
        CHECK(trapsHit(rig.log).empty());  // none ran, for the host or the tidy node, and nothing was left pending
    }
}

TEST_CASE("the host reads a script node's process and hooks from what its create returned, short of Object.prototype: a "
          "getter there that throws fails no create, and a function there is adopted by no node",
          "[script][trap][realm][hooks]") {
    ScriptRig rig(kRealm);
    SECTION("a getter that throws") {
        const std::string polluter = node("x", "rp.toy.polluter", R"({"hooks":"throw"})");
        REQUIRE(rig.set(doc(polluter, "")).ok);
        rig.run();
        REQUIRE(rig.log.count("polluted 26") == 1);
        runTidy(rig, polluter, "");  // the tidy node has no onSettings and no activate of its own
        CHECK(trapsHit(rig.log).empty());
    }
    SECTION("a function") {
        const std::string polluter = node("x", "rp.toy.polluter", R"({"hooks":"adopt"})");
        REQUIRE(rig.set(doc(polluter, "")).ok);
        rig.run();
        REQUIRE(rig.log.count("polluted 22") == 1);
        runTidy(rig, polluter, "");
        // The tidy node swapped to new settings (it has no onSettings to run), and the hollow and classy nodes made.
        const auto beside = [&](const char* classy) {
            return tidyDoc(polluter + "," + node("h", "rp.toy.hollow") + "," + node("c", "rp.toy.classy", classy), R"({"tag":1})");
        };
        REQUIRE(rig.set(beside("")).ok);
        rig.run(64, 2);
        CHECK(rig.host->isFaulted("h"));  // nothing to run: its create failed
        CHECK_FALSE(rig.host->isFaulted("t"));
        CHECK_FALSE(rig.host->isFaulted("c"));
        CHECK(rig.log.count("classy process") == 2);  // its methods are found on its classes' prototypes
        CHECK(rig.log.count("classy ports false") == 1);
        std::string why;
        CHECK(rig.host->reactivate(44100.0, 256, &why));  // neither the tidy node nor the classy one has an activate to run
        INFO(why);
        REQUIRE(rig.set(beside(R"({"tag":2})")).ok);  // a swap: the classy node's onSettings is its base class's
        CHECK(rig.log.count("classy onSettings 2") == 1);
        CHECK(rig.scripts.throwCount() == 1);
        rig.reclaim();
        CHECK(rig.scripts.firstThrow() == "rp.toy.hollow threw in create: TypeError: create returned no process function");
        CHECK(trapsHit(rig.log).empty());
    }
}

TEST_CASE("the host reads a script node's process and hooks through a getter with the object create returned as `this`, and "
          "through a Proxy as JS reads one, so a wrapper or a test double whose get trap answers them runs",
          "[script][realm][hooks]") {
    struct Case {
        const char* type;
        const char* at;
        const char* process;  // what its process says
        const char* swapped;  // what its onSettings says for the tag 1
    };
    for (const Case& c : {Case{"rp.toy.handled", "", "handled process", "handled onSettings 1"},
                          Case{"rp.toy.wrapped", "self", "wrapped process true", "wrapped onSettings 1"},
                          Case{"rp.toy.wrapped", "proto", "wrapped process true", "wrapped onSettings 1"}}) {
        INFO(c.type << " " << c.at);
        ScriptRig rig(kRealm);
        const auto graph = [&](int tag) {
            const std::string at = *c.at ? std::string(R"("at":")") + c.at + "\"," : "";
            return doc(node("n", c.type, "{" + at + R"("tag":)" + std::to_string(tag) + "}"), "");
        };
        REQUIRE(rig.set(graph(0)).ok);
        rig.run(64, 2);
        CHECK_FALSE(rig.host->isFaulted("n"));
        CHECK(rig.log.count(c.process) == 2);
        REQUIRE(rig.set(graph(1)).ok);  // a swap, which runs its onSettings
        CHECK(rig.log.count(c.swapped) == 1);
        rig.reclaim();
        INFO(rig.scripts.firstThrow());
        CHECK(rig.scripts.throwCount() == 0);
    }
}

TEST_CASE("a script node whose prototype chain cycles through a Proxy, or runs past ScriptHost::kMethodHops plain objects, fails "
          "its create and faults, holding the block thread no longer than a create takes",
          "[script][realm][hooks]") {
    // A hang in either section is the regression: a read of its hooks that walks the chain goes on for ever, and since
    // that walk calls no JS, the call deadline never stops it.
    ScriptRig rig(kRealm);
    SECTION("a cycle through a Proxy") {
        REQUIRE(rig.set(doc(node("l", "rp.toy.looped") + "," + node("c", "rp.toy.classy"), "")).ok);
        rig.run(64, 2);
        CHECK(rig.host->isFaulted("l"));
        CHECK(rig.log.count("looped process") == 0);
        CHECK_FALSE(rig.host->isFaulted("c"));  // the context is as usable after it as before
        CHECK(rig.log.count("classy process") == 2);
        CHECK(rig.scripts.throwCount() == 1);
        rig.reclaim();
        INFO(rig.scripts.firstThrow());
        CHECK(rig.scripts.firstThrow().find("rp.toy.looped threw in create: RangeError: ") == 0);
    }
    SECTION("a chain one past kMethodHops") {
        const auto deep = [](const char* id, int depth) {
            return node(id, "rp.toy.deep", R"({"depth":)" + std::to_string(depth) + "}");
        };
        REQUIRE(rig.set(doc(deep("at", ScriptHost::kMethodHops) + "," + deep("past", ScriptHost::kMethodHops + 1), "")).ok);
        rig.run(64, 2);
        CHECK_FALSE(rig.host->isFaulted("at"));  // its process is on the last object the walk reads
        CHECK(rig.host->isFaulted("past"));
        CHECK(rig.log.count("deep process") == 2);  // the first node's, a block each
        CHECK(rig.scripts.throwCount() == 1);
        rig.reclaim();
        CHECK(rig.scripts.firstThrow() == "rp.toy.deep threw in create: RangeError: the prototype chain is longer than " +
                                              std::to_string(ScriptHost::kMethodHops) + " objects");
    }
}

TEST_CASE("the Block prototype every script node of a pack shares, and its methods, are frozen, so no node replaces "
          "one for another",
          "[script][trap][realm][block]") {
    ScriptRig rig(kRealm);
    REQUIRE(rig.set(doc(node("v", "rp.toy.vandal"), "")).ok);
    rig.run();
    CHECK(rig.log.count("intact") == 1);
    runTidy(rig, node("v", "rp.toy.vandal"), "");  // its messages, control, audio, send and emit are the host's
    CHECK(trapsHit(rig.log).empty());
}

TEST_CASE("a script node's create and onSettings receive its settings as their JSON form", "[script][settings]") {
    ScriptRig rig(R"JS(
const base = rp.s.object({ name: rp.s.string("abc"), tags: rp.s.array(rp.s.string(""), ["a"]) });
rp.register([rp.defineNode({
  id: "rp.toy.transformed",
  // A schema of its own (defineNode takes any with a safeParse and a toJSONSchema): an `s` one's result, transformed.
  settings: {
    safeParse(raw) {
      const parsed = base.safeParse(raw);
      if (!parsed.success) return parsed;
      return { success: true, data: { name: parsed.data.name.length,      // a number: JSON keeps it
                                      tags: new Set(parsed.data.tags) } }; // a Set: JSON makes it {}
    },
    toJSONSchema: (opts) => base.toJSONSchema(opts),
  },
  ports: { out: rp.events.out() },
  create: ({ settings }) => {
    __probe("create " + JSON.stringify(settings) + " " + (settings.tags instanceof Set));
    return { process() {}, onSettings: (s) => __probe("onSettings " + JSON.stringify(s)) };
  },
})]);
)JS");
    REQUIRE(rig.set(doc(node("t", "rp.toy.transformed"), "")).ok);
    CHECK(rig.log.count(R"(create {"name":3,"tags":{}} false)") == 1);
    REQUIRE(rig.set(doc(node("t", "rp.toy.transformed", R"({"name":"hello"})"), "")).ok);  // a swap
    CHECK(rig.log.count(R"(onSettings {"name":5,"tags":{}})") == 1);
}

TEST_CASE("faultOnThrow covers a script node's onSettings and portsChanged: a reshape whose hook threw faults it at its next "
          "block",
          "[script][fault-on-throw]") {
    for (const char* hook : {"settings", "ports"}) {
        INFO("fail " << hook);
        ScriptRig rig(kBrittle);
        const auto graph = [](const std::string& settings) {
            return doc(node("b", "rp.toy.brittle", settings) + "," + node("s", "rp.toy.sturdy", settings) + "," +
                           node("pb", "rp.test.probe") + "," + node("ps", "rp.test.probe"),
                       wire("b.out1", "pb.events") + "," + wire("s.out1", "ps.events"));
        };
        REQUIRE(rig.set(graph("")).ok);
        rig.run();
        REQUIRE(rig.node<Probe>("pb").events.size() == 1);
        rp_node* const kept = rig.host->node("b");
        // A reshape: onSettings at the commit, then portsChanged for the new layout.
        REQUIRE(rig.set(graph(std::string(R"({"outs":2,"fail":")") + hook + "\"}")).ok);
        CHECK(rig.host->node("b") == kept);
        rig.run(64, 2);
        CHECK(rig.host->isFaulted("b"));
        CHECK(rig.node<Probe>("pb").events.empty());
        CHECK_FALSE(rig.host->isFaulted("s"));  // counted, and it runs on
        CHECK(rig.node<Probe>("ps").events.size() == 1);
        CHECK(rig.scripts.throwCount() == 2);
    }
}

TEST_CASE("faultOnThrow covers a script node's activate: a re-activation whose activate threw faults it at its next "
          "block, and without it the throw is counted and it runs on",
          "[script][fault-on-throw][activate]") {
    ScriptRig rig(R"JS(
const touchy = (id, extra) => rp.defineNode({
  id, ...extra,
  ports: { out: rp.events.out() },
  create: () => ({
    process(b) { b.send("out", 0, [1]); },
    activate(sampleRate) { if (sampleRate === 44100) throw new Error("not at 44100"); },
  }),
});
rp.register([touchy("rp.toy.touchy", { faultOnThrow: true }), touchy("rp.toy.unfazed", {})]);
)JS");
    REQUIRE(rig.set(doc(node("t", "rp.toy.touchy") + "," + node("u", "rp.toy.unfazed") + "," +
                            node("pt", "rp.test.probe") + "," + node("pu", "rp.test.probe"),
                        wire("t.out", "pt.events") + "," + wire("u.out", "pu.events")))
                .ok);
    rig.run();
    REQUIRE(rig.node<Probe>("pt").events.size() == 1);
    std::string why;
    const bool reactivated = rig.host->reactivate(44100.0, 256, &why);
    INFO(why);
    CHECK(reactivated);  // a throw is no refusal: the re-activation stands
    CHECK(rig.scripts.throwCount() == 2);
    rig.run(64, 2);
    CHECK(rig.host->isFaulted("t"));
    CHECK(rig.node<Probe>("pt").events.empty());
    CHECK_FALSE(rig.host->isFaulted("u"));
    CHECK(rig.node<Probe>("pu").events.size() == 1);
    CHECK(rig.scripts.throwCount() == 2);
}

const char* const kSpinners = R"JS(
const spinner = (id, extra) => rp.defineNode({
  id, ...extra,
  settings: rp.s.object({ spinOn: rp.s.enum(["every", "odd"], "every") }),
  ports: { out: rp.events.out() },
  create: ({ settings }) => {
    let n = 0;
    return {
      process(b) {
        b.send("out", 0, [++n]);
        if (settings.spinOn === "every" || n % 2 === 1) for (;;) { try { while (true) {} } catch (e) {} }
      },
    };
  },
});
rp.register([spinner("rp.toy.spinner", {}), spinner("rp.toy.strict-spinner", { faultOnThrow: true })]);
)JS";

TEST_CASE("a script node held off the CPU past the call deadline is not stopped: the deadline counts its own CPU time",
          "[script][deadline][off-cpu]") {
    ScriptRig rig(R"JS(
rp.register([rp.defineNode({
  id: "rp.toy.stalled",  // no faultOnThrow, as the production nodes
  ports: { out: rp.events.out() },
  create: () => {
    let n = 0;
    // Past the 10000 polls between two of the deadline's checks, so each loop holds one; a few ms of CPU at most, far
    // under the deadline even under a sanitizer.
    const work = () => { let x = 0; for (let i = 0; i < 15000; ++i) x += i; return x; };
    return {
      process(b) {
        work();
        if (++n === 4) __sleep(150);  // preempted, stopped (Ctrl-Z on a render) or a paused VM, for 150 ms
        work();
        b.send("out", 0, [0x90, 60, 100]);
      },
    };
  },
})]);
)JS");
    rig.scripts.setCallDeadline(std::chrono::milliseconds(100));
    REQUIRE(rig.set(doc(node("k", "rp.toy.stalled") + "," + node("p", "rp.test.probe"), wire("k.out", "p.events"))).ok);
    rig.run(64, 3);
    const auto start = std::chrono::steady_clock::now();
    rig.run();  // the stall: half again the deadline of wall time, next to none of CPU
    CHECK(std::chrono::steady_clock::now() - start >= std::chrono::milliseconds(150));
    CHECK(rig.node<Probe>("p").events.size() == 1);
    rig.run();
    CHECK(rig.scripts.throwCount() == 0);
    CHECK_FALSE(rig.host->isFaulted("k"));
    CHECK(rig.node<Probe>("p").events.size() == 1);
}

TEST_CASE("a script node without faultOnThrow that runs past the call deadline is counted once and faulted on the second "
          "expiry in a row",
          "[script][deadline][streak]") {
    ScriptRig rig(kSpinners);
    rig.scripts.setCallDeadline(std::chrono::milliseconds(50));
    REQUIRE(rig.set(doc(node("s", "rp.toy.spinner") + "," + node("p", "rp.test.probe"), wire("s.out", "p.events"))).ok);
    rig.run();
    CHECK(rig.scripts.throwCount() == 1);
    CHECK_FALSE(rig.host->isFaulted("s"));  // design 4.5: the next block runs again
    REQUIRE(rig.node<Probe>("p").events.size() == 1);  // what it sent before it hung stands
    rig.run();
    CHECK(rig.scripts.throwCount() == 2);
    CHECK(rig.host->isFaulted("s"));  // hung again: bypassed, within two deadlines
    CHECK(rig.node<Probe>("p").events.empty());
    rig.run();
    CHECK(rig.scripts.throwCount() == 2);
    rig.reclaim();
    INFO(rig.scripts.firstThrow());
    CHECK(rig.scripts.firstThrow().find("rp.toy.spinner ran past the 50 ms call deadline in process (CPU time), and was stopped") == 0);
}

TEST_CASE("a script node with faultOnThrow that runs past the call deadline faults on the first expiry", "[script][deadline][strict]") {
    ScriptRig rig(kSpinners);
    rig.scripts.setCallDeadline(std::chrono::milliseconds(50));
    REQUIRE(rig.set(doc(node("s", "rp.toy.strict-spinner") + "," + node("p", "rp.test.probe"), wire("s.out", "p.events"))).ok);
    rig.run();
    CHECK(rig.scripts.throwCount() == 1);
    CHECK(rig.host->isFaulted("s"));
    CHECK(rig.node<Probe>("p").events.empty());
}

TEST_CASE("a call that runs to its end between two expiries starts the count again", "[script][deadline][reset]") {
    ScriptRig rig(kSpinners);
    rig.scripts.setCallDeadline(std::chrono::milliseconds(50));
    REQUIRE(rig.set(doc(node("s", "rp.toy.spinner", R"({"spinOn":"odd"})") + "," + node("p", "rp.test.probe"), wire("s.out", "p.events")))
                .ok);
    for (int b = 1; b <= 6; ++b) {
        rig.run();
        INFO("block " << b);
        CHECK(rig.scripts.throwCount() == static_cast<std::uint32_t>((b + 1) / 2));  // every odd block stopped
        CHECK_FALSE(rig.host->isFaulted("s"));
        CHECK(rig.node<Probe>("p").events.size() == 1);
    }
}

TEST_CASE("an endless recursion in a script node throws and it runs on, and a promise reaction that never returns is its "
          "node's call stopped by the deadline",
          "[script][deadline]") {
    ScriptRig rig(R"JS(
rp.register([rp.defineNode({
  id: "rp.toy.deep",
  ports: { out: rp.events.out() },
  create: () => { const down = (n) => down(n + 1) + 1; return { process(b) { b.send("out", 0, [2]); down(0); } }; },
}), rp.defineNode({
  id: "rp.toy.slowjob",  // a promise reaction that never returns, every block
  ports: { out: rp.events.out() },
  create: () => ({ process(b) { b.send("out", 0, [1]); Promise.resolve().then(() => { for (;;) {} }); } }),
})]);
)JS");
    rig.scripts.setCallDeadline(std::chrono::milliseconds(50));
    REQUIRE(rig.set(doc(node("j", "rp.toy.slowjob") + "," + node("pj", "rp.test.probe"), wire("j.out", "pj.events"))).ok);
    rig.run();
    // Its reaction runs at the checkpoint after its process, under the same deadline, which stops it: the node's call
    // stopped, counted once, and it runs again next block (no faultOnThrow), what its process sent standing.
    CHECK(rig.scripts.throwCount() == 1);
    CHECK_FALSE(rig.host->isFaulted("j"));
    CHECK(rig.node<Probe>("pj").events.size() == 1);
    rig.run();
    CHECK(rig.scripts.throwCount() == 2);
    CHECK(rig.host->isFaulted("j"));  // stopped again: bypassed, within two deadlines, as a process that hangs is
    CHECK(rig.node<Probe>("pj").events.empty());
    rig.reclaim();
    INFO(rig.scripts.firstThrow());
    CHECK(rig.scripts.firstThrow().find("rp.toy.slowjob ran past the 50 ms call deadline in a promise job (CPU time), and was "
                                        "stopped") == 0);
    REQUIRE(rig.set(doc(node("d", "rp.toy.deep") + "," + node("p", "rp.test.probe"), wire("d.out", "p.events"))).ok);
    rig.run(64, 3);
    CHECK(rig.scripts.throwCount() == 5);  // a stack overflow is an ordinary throw: counted, and it runs on
    CHECK_FALSE(rig.host->isFaulted("d"));
    CHECK(rig.node<Probe>("p").events.size() == 1);
}
