// What faults a device script node or silences its pack (docs/modular-graph-phase-e4-design.md sections 4, 5 and 7),
// on both builds of the MicroQuickJS host: a throw (one the engine or a getter the host reads would drop among them), a
// deadline overrun (a loop over each long builtin among them, held to a small multiple of its deadline at n8's policy
// heap and devtest's), a promise, "fault", no process, a create that throws; and a heap that runs out silencing every
// node of its pack and no other pack's.

#include <catch2/catch_test_macros.hpp>

#include <chrono>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <deque>
#include <string>
#include <string_view>
#include <vector>

#include "DeviceModeEntries.hpp"
#include "DeviceTestSupport.hpp"
#include "graph/GraphHost.hpp"
#include "graph/NodeRegistry.hpp"
#include "graph/PackageMemory.hpp"
#include "graph/PlanExport.hpp"
#include "graph/PlanLoader.hpp"
#include "graph/ThreadClock.hpp"
#include "graph/Queue.hpp"
#include "graph/ResourceTable.hpp"
#include "graph/WholeUtf8.hpp"
#include "graph/node_desc.hpp"
#include "graph/rp_device.h"
#include "script/MqjsHost.hpp"
#include "script/rp_mqjs.h"
#include "ScriptPackRig.hpp"

using namespace script_pack_rig;

namespace {

// A GraphHost node's script fault, or null.
const char* faultOf(GraphHost& host, std::string_view id) {
    rp_node* n = host.node(id);
    if (!n) return nullptr;
    const auto* f = static_cast<const rp_script_fault*>(n->vt->get_interface(n, RP_SCRIPT_FAULT_INTERFACE));
    return f ? f->reason(n) : nullptr;
}

}  // namespace

// ---- faults ---------------------------------------------------------------------------------------------------------

TEST_CASE("a script node faults on a throw (one the engine would drop among them), a deadline, a promise, \"fault\" "
          "and no process, and stays faulted",
          "[device-mode][script-pack]") {
    struct Case {
        const char*   id;
        std::uint32_t kind;
        const char*   words;
        const char*   settings = "{}";
    };
    const std::vector<Case> cases = {
        {"rp.scripttest.throws", RP_SCRIPT_FAULT_THREW, "process threw: RangeError: the throws node threw"},
        {"rp.scripttest.spins", RP_SCRIPT_FAULT_DEADLINE, "process ran past its deadline of 50000 us"},
        {"rp.scripttest.thenable", RP_SCRIPT_FAULT_REFUSED,
         "process returned a promise or a thenable: a device pack's node runs synchronously"},
        {"rp.scripttest.fault", RP_SCRIPT_FAULT_REFUSED, "process returned \"fault\""},
        {"rp.scripttest.no-process", RP_SCRIPT_FAULT_REFUSED, "create returned no object with a process function"},
        {"rp.scripttest.create-throws", RP_SCRIPT_FAULT_THREW, "create threw: TypeError: create would not"},
        // Throws the engine itself would drop (rp_mqjs_engine.c's wrappers): a String.replace function's, a
        // hasOwnProperty key's toString's, a sort comparator's and a String.repeat count's valueOf's.
        {"rp.scripttest.replace-throws", RP_SCRIPT_FAULT_THREW,
         "process threw: RangeError: the replace function threw"},
        {"rp.scripttest.has-own-throws", RP_SCRIPT_FAULT_THREW, "process threw: RangeError: the key's toString threw"},
        {"rp.scripttest.sort-throws", RP_SCRIPT_FAULT_THREW, "process threw: RangeError: the sort comparator threw"},
        {"rp.scripttest.repeat-throws", RP_SCRIPT_FAULT_THREW,
         "process threw: RangeError: the repeat count's valueOf threw"},
        // The deadline's interrupt where the engine would drop it, as any throw there: in a sort comparator.
        {"rp.scripttest.sort-spins", RP_SCRIPT_FAULT_DEADLINE, "process ran past its deadline of 50000 us",
         R"({"on":true})"},
        // What the host reads of a result to refuse a thenable, and of an instance to find its process: a getter's
        // throw is the node's, and an overrun there is the deadline's, never an answer.
        {"rp.scripttest.then-throws", RP_SCRIPT_FAULT_THREW, "process threw: RangeError: the then getter threw"},
        {"rp.scripttest.then-spins", RP_SCRIPT_FAULT_DEADLINE, "process ran past its deadline of 50000 us",
         R"({"on":true})"},
        {"rp.scripttest.process-spins", RP_SCRIPT_FAULT_DEADLINE, "create ran past its deadline of 50000 us",
         R"({"on":true})"},
        // An overrun whose interrupt a builtin dropped (split's search) and the call then returned from as if nothing
        // happened is the deadline's, in the words of the call that ran past it, before anything it returned is read.
        {"rp.scripttest.create-overruns", RP_SCRIPT_FAULT_DEADLINE, "create ran past its deadline of 50000 us",
         R"({"on":true})"},
        {"rp.scripttest.layout-overruns", RP_SCRIPT_FAULT_DEADLINE, "layout ran past its deadline of 50000 us",
         R"({"on":true,"size":12000})"},
        {"rp.scripttest.ports-overruns", RP_SCRIPT_FAULT_DEADLINE, "portsChanged ran past its deadline of 50000 us",
         R"({"on":true})"},
        // And wherever else the interrupt is dropped (here, by the host's own read of what send is handed), the entry
        // faults as it ends.
        {"rp.scripttest.send-spins", RP_SCRIPT_FAULT_DEADLINE, "process ran past its deadline of 50000 us",
         R"({"on":true})"},
        // What reads like the heap running out but is none (null, which the engine throws for one only when it cannot
        // make its error, and an error saying it): the node's own throw, its pack's heap untouched, so the probe after
        // it runs on.
        {"rp.scripttest.throws-as", RP_SCRIPT_FAULT_THREW, "process threw: null", R"({"what":"null"})"},
        {"rp.scripttest.throws-as", RP_SCRIPT_FAULT_THREW, "process threw: Error: out of memory",
         R"({"what":"words"})"},
        // And the engine's own out-of-memory error for a typed array past its size limit, thrown with room left.
        {"rp.scripttest.throws-as", RP_SCRIPT_FAULT_THREW, "process threw: InternalError: out of memory",
         R"({"what":"limit"})"},
        // A throw whose words run past the deadline as the host makes them (its toString spins): the deadline's.
        {"rp.scripttest.throws-as", RP_SCRIPT_FAULT_DEADLINE, "process ran past its deadline of 50000 us",
         R"({"what":"spins"})"},
        // A getter the host reads of what forward or send is handed: its throw is the node's, never a 0 sent on.
        {"rp.scripttest.forward-throws", RP_SCRIPT_FAULT_THREW, "process threw: RangeError: the frame getter threw",
         R"({"field":"frame"})"},
        {"rp.scripttest.forward-throws", RP_SCRIPT_FAULT_THREW, "process threw: RangeError: the flags getter threw",
         R"({"field":"flags"})"},
        {"rp.scripttest.forward-throws", RP_SCRIPT_FAULT_THREW, "process threw: RangeError: the length getter threw",
         R"({"field":"length"})"},
    };
    for (const Build& b : builds()) {
        Host host(50000);  // 50 ms of the thread's CPU time: what a preempted thread does not use up
        Made probe(typeOf(b.scripttest, "rp.scripttest.probe"), host, {},
                   {{RP_PORT_CONTROL, false}, {RP_PORT_EVENTS, false}, {RP_PORT_BYTES, false},
                    {RP_PORT_EVENTS, true}, {RP_PORT_BYTES, true}, {RP_PORT_CONTROL, true}},
                   {0.5});
        REQUIRE(probe.node);
        for (const Case& c : cases) {
            INFO(b.name << ": " << c.id);
            Made n(typeOf(b.scripttest, c.id), host, msgpackOf(c.settings), {{RP_PORT_EVENTS, true}});
            REQUIRE(n.node);
            const auto start = std::chrono::steady_clock::now();
            CHECK(n.run() == RP_FAULT);
            CHECK(std::chrono::steady_clock::now() - start < std::chrono::seconds(2));
            CHECK(n.faultKind() == c.kind);
            CHECK(n.fault().find(c.words) == 0);
            // Faulted, it runs nothing more: the next block answers the same at once.
            CHECK(n.run() == RP_FAULT);
            CHECK(n.fault().find(c.words) == 0);
            // A fault is the node's own: another node of the pack runs on.
            CHECK(probe.run() == RP_OK);
        }
        CHECK(probe.fault().empty());
    }
}

TEST_CASE("a script node's long non-ASCII words are cut at a character, never inside one", "[device-mode][script-pack]") {
    // After 0, 1 or 2 ASCII letters, one cut by bytes would land inside a character whatever a buffer holds.
    for (int pad = 0; pad <= 2; ++pad) {
        INFO("pad " << pad);
        const std::string at = std::to_string(pad);
        for (const Build& b : builds()) {
            INFO(b.name);
            Host host;
            Made n(typeOf(b.scripttest, "rp.scripttest.wordy"), host, msgpackOf((R"({"pad":)" + at + "}").c_str()),
                   {{RP_PORT_EVENTS, true}});
            REQUIRE(n.node);
            CHECK(n.run() == RP_FAULT);
            CHECK(n.fault().size() > 150);
            CHECK(rp::test::wholeUtf8(n.fault()));
        }
        // A settings check's refusal, which the planner puts in its answer.
        const rp_node_type* t = typeOf(rp_scripttest_script_package(), "rp.scripttest.wordy");
        const std::string   text = R"({"refuse":true,"pad":)" + at + "}";
        const rp_settings   refused{text.data(), text.size(), RP_SETTINGS_JSON};
        rp_memory_req       req{};
        rp_error            err{};
        CHECK_FALSE(t->query_memory(t, &refused, &req, &err));
        CHECK(std::strlen(err.message) > 190);
        CHECK(rp::test::wholeUtf8(err.message));
    }
}

TEST_CASE("a hook, a settings check or a pack's load that ran past its deadline faults in the deadline's words, "
          "whatever it then returned",
          "[device-mode][script-pack]") {
    // Each overruns in a search split drops the interrupt in, and returns as if nothing happened: only the host's check
    // as the call returns, or as its entry ends, faults it.
    for (const Build& b : builds()) {
        INFO(b.name);
        {
            // activate, which waits for the node's next call after a re-activation.
            Host host(50000);
            Made n(typeOf(b.scripttest, "rp.scripttest.activate-overruns"), host, msgpackOf(R"({"on":true})"),
                   {{RP_PORT_EVENTS, true}});
            REQUIRE(n.node);
            REQUIRE(n.run() == RP_OK);
            rp_error err{};
            REQUIRE(n.node->vt->activate(n.node, 48000.0, 256, &err));
            CHECK(n.run() == RP_FAULT);
            CHECK(n.faultKind() == RP_SCRIPT_FAULT_DEADLINE);
            CHECK(n.fault() == "activate ran past its deadline of 50000 us");
        }
    }
    {
        // onSettings (the desktop's build alone swaps settings), which waits for the node's next call after a swap.
        Host host(50000);
        Made n(typeOf(rp_scripttest_script_package(), "rp.scripttest.settings-overruns"), host, msgpackOf("{}"),
               {{RP_PORT_EVENTS, true}});
        REQUIRE(n.node);
        REQUIRE(n.run() == RP_OK);
        const std::string next = R"({"on":true,"n":1})";
        const rp_settings s{next.data(), next.size(), RP_SETTINGS_JSON};
        void*             prepared = nullptr;
        rp_error          err{};
        REQUIRE(n.node->vt->prepare_settings(n.node, &s, &prepared, &err) == RP_PREPARE_SWAP);
        void* old = nullptr;
        n.node->vt->commit_settings(n.node, prepared, &old);
        n.node->vt->release_settings(n.node, old);
        CHECK(n.run() == RP_FAULT);
        CHECK(n.faultKind() == RP_SCRIPT_FAULT_DEADLINE);
        CHECK(n.fault() == "onSettings ran past its deadline of 50000 us");
    }
    // The desktop's control context: a settings check whose layout overruns, and a pack whose load does, each in a
    // registration of its own made while the control contexts are held to a short deadline (setControlClock), then put
    // back as they were.
    struct Restore {
        explicit Restore(std::uint64_t deadline) { rp::mqjs::setControlClock(&cpuMicros, deadline); }
        ~Restore() { rp::mqjs::setControlClock(&rp::graph::threadCpuMicros, rp::mqjs::kControlDeadlineMicros); }
    };
    static std::deque<rp_mqjs_pack_source> copies;  // a registration keys its pack on the source's address
    {
        const Restore           restore(200000);
        copies.push_back(rp_script_scripttest);
        const rp_package* pack = rp::mqjs::exactPackage(copies.back());
        INFO(rp::mqjs::packageRefusal());
        REQUIRE(pack);
        const rp_node_type* type = typeOf(pack, "rp.scripttest.layout-overruns");
        REQUIRE(type);
        const std::string settings = R"({"on":true,"size":40000})";
        const rp_settings s{settings.data(), settings.size(), RP_SETTINGS_JSON};
        char     layout[256];
        rp_error err{};
        CHECK(type->layout_for(type, &s, layout, sizeof layout, &err) == 0);
        CHECK(std::string(err.message) == "the settings check ran past its deadline of 200000 us");
    }
    {
        const Restore restore(10000);
        copies.push_back(rp_script_slowload);
        CHECK(rp::mqjs::exactPackage(copies.back()) == nullptr);
        CHECK(std::string(rp::mqjs::packageRefusal()).find("running its bytecode ran past its deadline of 10000 us") !=
              std::string::npos);
    }
}

TEST_CASE("by a host's clock, a block's deadline grows by kHostClockMessageMicros for each message it hands the node",
          "[device-mode][script-pack]") {
    // The host's clock, once the node is made, a millisecond on at each reading: the entry's start and its restart once
    // the ports are ready are its first two, so a node held to L microseconds faults at the reading past L + 2 ms, the
    // (L / 1000 + 3)th. Before, the thread's CPU time, as the cases' hosts give it.
    struct Ticks {
        bool          live = false;
        std::uint32_t calls = 0;
        static std::uint64_t read(void* c) {
            auto& t = *static_cast<Ticks*>(c);
            if (!t.live) return cpuMicros(nullptr);
            return std::uint64_t{++t.calls} * 1000;
        }
    };
    for (const Build& b : builds()) {
        // None, then 40 on the events input and one on the bytes input: each counts.
        for (const std::uint32_t events : {0u, 40u}) {
            const std::uint32_t messages = events ? events + 1 : 0;
            INFO(b.name << ", " << messages << " messages");
            Ticks clock;
            Host  host(20000);
            host.clock.ctx = &clock;
            host.clock.micros = &Ticks::read;
            Made n(typeOf(b.scripttest, "rp.scripttest.spins-in"), host, {},
                   {{RP_PORT_EVENTS, false}, {RP_PORT_BYTES, false}, {RP_PORT_EVENTS, true}});
            REQUIRE(n.node);
            for (std::uint32_t k = 0; k < events; ++k) {
                const std::uint8_t note[3] = {0x90, static_cast<std::uint8_t>(k), 100};
                REQUIRE(pushMessage(n.in(0), k, note));
            }
            if (events) {
                const std::uint8_t raw[2] = {0xF8, 0xFA};
                REQUIRE(pushMessage(n.in(1), 0, raw));
            }
            const std::uint32_t limit = 20000 + messages * rp::mqjs::kHostClockMessageMicros;
            clock.live = true;
            CHECK(n.run() == RP_FAULT);
            CHECK(n.faultKind() == RP_SCRIPT_FAULT_DEADLINE);
            CHECK(n.fault() == "process ran past its deadline of " + std::to_string(limit) + " us");
            // The interrupt held the node to the lengthened deadline, not the fixed one: it read the clock until then.
            CHECK(clock.calls == limit / 1000 + 3);
        }
    }
}

TEST_CASE("a loop over a builtin faults within a small multiple of its deadline, in n8's policy heap and devtest's",
          "[device-mode][script-pack]") {
    // A builtin's one call is work the engine's polls never see into, so at the engine's own interval (a poll every
    // 10000 calls and branches) a loop over one ran 10000 of its calls between polls: the review's `for (;;) a.sort()`
    // over 300 numbers in n8's policy heap went 0.7 s past a deadline of 10 ms on this host, seconds on the box. And
    // a node that runs plain code first lets the polls grow apart, after which each poll was thousands of the builtin's
    // calls away (a forEach or a JSON.stringify is one call and branch for the whole array). Each loop here is
    // rp.devtest.script-loop in devtest's pack registered again at a pack's declared heap (both builds, at this width:
    // 3/2 of it), over data of about what that heap holds (made by its first blocks), some after `warm` turns of plain
    // code, and its block that loops must fault with the deadline's words having spent under a quarter more than its
    // deadline of the thread's CPU time, by which the deadline is read (a generous bound: each overruns by about one of
    // its builtin's calls, well under a millisecond here, where plain code first let a forEach run 35 ms over). The
    // last two loops are a call of Function.prototype.apply that hands on the same call for ever, as a tail call the
    // interpreter runs with no poll of its own: before apply polled, it never faulted at all.
    struct Loop {
        const char*   loop;
        std::uint32_t count;
        std::uint32_t warm = 0;
        std::uint32_t length = 4096;  // indexOf's and callback's strings
    };
    struct Heap {
        const char*       pack;
        std::uint32_t     heapBytes;
        std::vector<Loop> loops;
    };
    const std::vector<Heap> heaps = {
        {"n8",
         24576,
         {{"sort", 300},
          {"search", 4000},
          {"join", 1000000000},
          {"forEach", 1500},
          {"stringify", 400},
          {"forEach", 1500, 100000},
          {"stringify", 400, 100000},
          {"indexOf", 1000, 100000},
          {"indexOf", 1000, 3000000},
          {"callback", 1200, 100000, 1024},
          {"apply", 1},
          {"apply", 1, 100000}}},
        {"devtest",
         57344,
         {{"sort", 2000},
          {"search", 12000},
          {"join", 1000000000},
          {"forEach", 6000},
          {"stringify", 1500},
          {"forEach", 6000, 100000},
          {"stringify", 1500, 100000},
          {"indexOf", 3500, 100000, 10240},
          {"indexOf", 3500, 3000000, 10240},
          {"callback", 6000, 100000, 2048},
          {"apply", 1},
          {"apply", 1, 100000}}},
    };
    constexpr std::uint32_t kDeadline = 50000;
    // The thread's CPU time moves in steps of the platform's clock: a microsecond on Linux and macOS, a scheduler tick
    // of about 15.6 ms on Windows (GetThreadTimes), where the first reading at or past 50 ms is already 62.5 ms. There
    // the bound allows two ticks more, the host's reading of its deadline and the case's own of what it spent.
#if defined(_WIN32)
    constexpr std::uint64_t kClockTicks = 2 * 15625;
#else
    constexpr std::uint64_t kClockTicks = 0;
#endif
    static std::deque<rp_mqjs_pack_source> copies;  // a registration keys its pack on the source's address
    for (const Heap& heap : heaps) {
        copies.push_back(rp_script_devtest);
        copies.back().heap_bytes = heap.heapBytes;
        const rp_package* desktop = rp::mqjs::exactPackage(copies.back());
        const rp_package* device = rp_devmode::mqjs::package(copies.back());
        INFO(rp::mqjs::packageRefusal() << rp_devmode::mqjs::packageRefusal());
        REQUIRE(desktop);
        REQUIRE(device);
        for (const auto& [build, pack] : {std::pair{"desktop", desktop}, std::pair{"device", device}}) {
            for (const Loop& l : heap.loops) {
                INFO(build << ", " << heap.pack << "'s heap: " << l.loop << " of " << l.count << " after " << l.warm << " ("
                           << l.length << ")");
                Host host(kDeadline);
                char settings[128];
                std::snprintf(settings, sizeof settings,
                              R"({"loop":"%s","count":%u,"warm":%u,"length":%u,"rounds":0})", l.loop, l.count, l.warm,
                              l.length);
                Made n(typeOf(pack, "rp.devtest.script-loop"), host, msgpackOf(settings), {{RP_PORT_EVENTS, true}});
                INFO(n.error);
                REQUIRE(n.node);
                REQUIRE(n.fault().empty());
                rp_status           status = RP_OK;
                std::uint64_t       spent = 0;
                auto                wall = std::chrono::steady_clock::now();
                for (int block = 0; block < 64 && status == RP_OK; ++block) {
                    const std::uint64_t cpu = cpuMicros(nullptr);
                    wall = std::chrono::steady_clock::now();
                    status = n.run();
                    spent = cpuMicros(nullptr) - cpu;
                }
                INFO(spent << " us of CPU time");
                CHECK(status == RP_FAULT);
                CHECK(n.fault() == "process ran past its deadline of " + std::to_string(kDeadline) + " us");
                CHECK(spent >= kDeadline);
                CHECK(spent < kDeadline + kDeadline / 4 + kClockTicks);
                CHECK(std::chrono::steady_clock::now() - wall < std::chrono::seconds(5));
            }
        }
    }
}

TEST_CASE("the bytes a comparison reads count toward the next poll, and a callback builtin polls between callbacks",
          "[device-mode][script-pack]") {
    // By a clock a millisecond on at each reading once the node's data is made (the entry's start and its restart are
    // its first two), a node held to 30 ms faults at the 33rd. Each case runs a fixed number of calls that would take
    // the box past its watchdog from a phase change, and must read the clock at least once a call: indexOf over 3500
    // references to a 10240-character string, for a needle that differs at its end (about 35 MB compared a call, one
    // call and branch of the interpreter's), whose comparisons count a unit a 64 bytes; and forEach over 6000 numbers
    // with a straight-line callback that makes strings, whose callbacks the engine's polls never see between, polled
    // when a callback returns with the count run out. Without either, a call is a few units and the polls come after
    // hundreds of them: the node runs its calls to the end.
    struct Ticks {
        bool          live = false;
        std::uint32_t calls = 0;
        static std::uint64_t read(void* c) {
            auto& t = *static_cast<Ticks*>(c);
            if (!t.live) return cpuMicros(nullptr);
            return std::uint64_t{++t.calls} * 1000;
        }
    };
    struct Case {
        const char*   settings;
        std::uint32_t dataBlocks;  // the blocks that make its strings and fill its array
    };
    static constexpr Case kCases[] = {
        {R"({"loop":"indexOf","count":3500,"warm":0,"length":10240,"rounds":200})", 1 + (3500 + 255) / 256},
        {R"({"loop":"callback","count":6000,"warm":0,"length":64,"rounds":3})", 1 + (6000 + 255) / 256},
    };
    static std::deque<rp_mqjs_pack_source> copies;  // a registration keys its pack on the source's address
    copies.push_back(rp_script_devtest);
    copies.back().heap_bytes = 57344;
    const rp_package* desktop = rp::mqjs::exactPackage(copies.back());
    const rp_package* device = rp_devmode::mqjs::package(copies.back());
    REQUIRE(desktop);
    REQUIRE(device);
    for (const auto& [build, pack] : {std::pair{"desktop", desktop}, std::pair{"device", device}}) {
        for (const Case& c : kCases) {
            INFO(build << ": " << c.settings);
            Ticks clock;
            Host  host(30000);
            host.clock.ctx = &clock;
            host.clock.micros = &Ticks::read;
            Made n(typeOf(pack, "rp.devtest.script-loop"), host, msgpackOf(c.settings), {{RP_PORT_EVENTS, true}});
            REQUIRE(n.node);
            for (std::uint32_t block = 0; block < c.dataBlocks; ++block) REQUIRE(n.run() == RP_OK);
            clock.live = true;
            CHECK(n.run() == RP_FAULT);
            CHECK(n.fault() == "process ran past its deadline of 30000 us");
            CHECK(clock.calls == 33);
        }
    }
}

TEST_CASE("Function.prototype.apply and call, and a bound function, poll each call they hand on",
          "[device-mode][script-pack]") {
    // Each hands the call it makes back to the interpreter as a tail call, which the interpreter runs with no call
    // opcode, so with no poll of its own: a chain of them is one call of the interpreter's, however long, and a ring of
    // applies (`var ap = Function.prototype.apply; var x = [ap, null]; x[1] = x; ap.apply(ap, x);`) would never poll at
    // all and would run for ever past its deadline (the loop case before this one runs that ring). By a clock a
    // millisecond on at each reading once the node's data is made (the entry's start and its restart are its first
    // two), a node held to 4 ms faults at the 7th, which a chain of 1000 hops reaches only if its hops poll: one call
    // of each kind, which without the hops' polls would run to its end, read the clock once more and return. call's
    // chain moves its arguments left at each hop, so it costs the square of its length in what would otherwise be one
    // unit; the same poll ends it. Before the clock goes live it stands still: the warming blocks run the same chains,
    // and a busy runner's thread CPU time could pass 4 ms in one of them, which is the runner's speed, not what this
    // case holds.
    struct Ticks {
        bool          live = false;
        std::uint32_t calls = 0;
        static std::uint64_t read(void* c) {
            auto& t = *static_cast<Ticks*>(c);
            if (!t.live) return 0;
            return std::uint64_t{++t.calls} * 1000;
        }
    };
    static std::deque<rp_mqjs_pack_source> copies;  // a registration keys its pack on the source's address
    copies.push_back(rp_script_devtest);
    copies.back().heap_bytes = 131072;
    const rp_package* desktop = rp::mqjs::exactPackage(copies.back());
    const rp_package* device = rp_devmode::mqjs::package(copies.back());
    REQUIRE(desktop);
    REQUIRE(device);
    for (const auto& [build, pack] : {std::pair{"desktop", desktop}, std::pair{"device", device}}) {
        for (const char* loop : {"apply", "call", "bound"}) {
            INFO(build << ": " << loop);
            char settings[128];
            std::snprintf(settings, sizeof settings, R"({"loop":"%s","count":1000,"warm":0,"rounds":1})", loop);
            Ticks clock;
            Host  host(4000);
            host.clock.ctx = &clock;
            host.clock.micros = &Ticks::read;
            Made n(typeOf(pack, "rp.devtest.script-loop"), host, msgpackOf(settings), {{RP_PORT_EVENTS, true}});
            REQUIRE(n.node);
            for (std::uint32_t block = 0; block < 1 + (1000 + 255) / 256; ++block) REQUIRE(n.run() == RP_OK);
            clock.live = true;
            CHECK(n.run() == RP_FAULT);
            CHECK(n.fault() == "process ran past its deadline of 4000 us");
            CHECK(clock.calls == 7);
        }
    }
}

TEST_CASE("a node reads and forwards its messages, SysEx among them, from the deepest call into JavaScript a context "
          "allows on the C stack",
          "[device-mode][script-pack]") {
    for (const Build& b : builds()) {
        INFO(b.name);
        Host host;
        Made n(typeOf(b.scripttest, "rp.scripttest.deep"), host, {},
               {{RP_PORT_EVENTS, false}, {RP_PORT_EVENTS, true}, {RP_PORT_EVENTS, true}});
        REQUIRE(n.node);
        std::vector<Sent> sent;
        for (std::uint32_t k = 0; k < 6; ++k) {
            std::vector<std::uint8_t> bytes = {0x90, static_cast<std::uint8_t>(60 + k), 100};
            if (k % 2) {  // a SysEx past the three bytes a place keeps a view of: its array is made in the refill
                bytes.assign(64, static_cast<std::uint8_t>(k));
                bytes.front() = 0xF0;
                bytes.back() = 0xF7;
            }
            REQUIRE(pushMessage(n.in(0), k * 10, bytes, k % 3 == 0 ? 1u : 0u));
            sent.push_back({k * 10, k % 3 == 0 ? 1u : 0u, bytes});
        }
        for (int block = 0; block < 2; ++block) {
            REQUIRE(n.run() == RP_OK);
            INFO(n.fault());
            CHECK(n.sent(0) == sent);
            REQUIRE(n.sent(1).size() == 1);
            // The host's own call into process is the first of the calls on the C stack, each forEach one more.
            CHECK(n.sent(1)[0].bytes == std::vector<std::uint8_t>{static_cast<std::uint8_t>(rp::mqjs::kMaxReentries)});
        }
        CHECK(n.fault().empty());
    }
}

TEST_CASE("a clock reading of 0 is no reading: the call runs on, and its deadline holds once the clock reads again",
          "[device-mode][script-pack]") {
    // The host's clock, scripted once the nodes are made, by the reading's number: `start` readings (the entry's start,
    // and its restart once the ports are ready), then `zeros` of 0 (a clock that answers nothing for a while), then
    // each `step` on from `from`. Before, the thread's CPU time, or 0 throughout (`timedBefore` false).
    struct Scripted {
        bool          live = false;
        bool          timedBefore = true;
        std::uint32_t calls = 0;
        std::uint64_t start = 1000, from = 1000, step = 10000;
        std::uint32_t zeros = 20;
        static std::uint64_t read(void* c) {
            auto& s = *static_cast<Scripted*>(c);
            if (!s.live) return s.timedBefore ? cpuMicros(nullptr) : 0;
            const std::uint32_t k = s.calls++;
            if (k < 2) return s.start;
            if (k < 2 + s.zeros) return 0;
            return s.from + std::uint64_t{k - 1 - s.zeros} * s.step;
        }
    };
    for (const Build& b : builds()) {
        INFO(b.name);
        {
            Scripted clock;
            Host host(50000);
            host.clock.ctx = &clock;
            host.clock.micros = &Scripted::read;
            Made spins(typeOf(b.scripttest, "rp.scripttest.spins"), host, {}, {{RP_PORT_EVENTS, true}});
            REQUIRE(spins.node);
            clock.live = true;
            CHECK(spins.run() == RP_FAULT);
            CHECK(spins.faultKind() == RP_SCRIPT_FAULT_DEADLINE);
            CHECK(spins.fault() == "process ran past its deadline of 50000 us");
            // The twenty readings of 0 timed nothing; the sixth poll after them, 60 ms from the start, faulted it.
            CHECK(clock.calls == 2 + 20 + 6);
        }
        {
            // An entry whose start reads 0 runs untimed: polls that read a time far past any deadline after it fault
            // nothing, where taking the 0 as a reading would fault the node at its first poll.
            Scripted clock;
            clock.start = 0;
            clock.zeros = 0;
            clock.from = std::uint64_t{1} << 40;
            clock.timedBefore = false;  // the node is made untimed too: a deadline of 1 us is the case's block's
            Host host(1);
            host.clock.ctx = &clock;
            host.clock.micros = &Scripted::read;
            Made busy(typeOf(b.scripttest, "rp.scripttest.busy"), host, {}, {{RP_PORT_EVENTS, true}});
            REQUIRE(busy.node);
            clock.live = true;
            REQUIRE(busy.run() == RP_OK);
            CHECK(clock.calls == 2);  // the start and the restart: an untimed entry's polls read no clock
            CHECK(busy.fault().empty());
        }
    }
}

TEST_CASE("a pack whose heap runs out silences every node of the pack, and no other pack's",
          "[device-mode][script-pack]") {
    for (const Build& b : builds()) {
        INFO(b.name);
        Host host;
        Made hog(typeOf(b.hog, "rp.hog.hog"), host, msgpackOf(R"({"grow":true})"), {{RP_PORT_EVENTS, true}});
        Made quiet(typeOf(b.hog, "rp.hog.quiet"), host, {}, {{RP_PORT_EVENTS, true}});
        Made other(typeOf(b.devtest, "rp.devtest.script-transpose"), host, msgpackOf(R"({"semitones":0})"),
                   kTransposePorts);
        REQUIRE(hog.node);
        REQUIRE(quiet.node);
        REQUIRE(other.node);
        // The quiet node's first block makes its pools, before the hog grows into the rest.
        REQUIRE(quiet.run() == RP_OK);
        // The heap runs out in whichever node's process allocates when it is full: the quiet node makes an array a
        // block too.
        int blocks = 0;
        while (blocks < 10000 && hog.run() == RP_OK && quiet.run() == RP_OK) ++blocks;
        CHECK(blocks > 0);
        CHECK(blocks < 10000);
        // Both nodes of the pack, at their next call, with the same words; the other pack's node runs on.
        CHECK(hog.run() == RP_FAULT);
        CHECK(quiet.run() == RP_FAULT);
        CHECK(hog.faultKind() == RP_SCRIPT_FAULT_HEAP);
        // The desktop's context is desktopContextBytes() (1 MiB here), a device build's kDeviceHalves halves of the
        // manifest's heapBytes.
        const std::size_t  deviceHeap = std::size_t{rp_script_hog.heap_bytes} * rp::mqjs::kDeviceHalves / 2;
        const std::string heap = std::to_string(b.name == std::string("desktop")
                                                    ? rp::mqjs::desktopContextBytes(rp_script_hog)
                                                    : deviceHeap);
        CHECK(hog.fault() == "the pack's heap of " + heap +
                                 " bytes ran out (in a node's process), so every node of the pack is silenced");
        CHECK(quiet.faultKind() == RP_SCRIPT_FAULT_HEAP);
        CHECK(quiet.fault() == hog.fault());
        push(other.in(0), 4, {0x90, 64, 1});
        CHECK(other.run() == RP_OK);
        INFO(describe(other.sent(0)) << other.fault());
        CHECK(other.sent(0) == std::vector<Sent>{{4, 0, {0x90, 64, 1}}});
        CHECK(other.fault().empty());
    }
}

TEST_CASE("a heap that ran out in a call silences its pack whatever the call then did: threw its own error, or ran "
          "past its deadline",
          "[device-mode][script-pack]") {
    for (const Build& b : builds()) {
        for (const char* after : {"throw", "spin"}) {
            INFO(b.name << ", then " << after);
            // 200 ms of the thread's CPU time: the filling stays well inside it, the spin runs past it.
            Host host(200000);
            const std::string settings = std::string(R"({"after":")") + after + R"("})";
            Made filler(typeOf(b.hog, "rp.hog.filler"), host, msgpackOf(settings.c_str()), {{RP_PORT_EVENTS, true}});
            Made quiet(typeOf(b.hog, "rp.hog.quiet"), host, {}, {{RP_PORT_EVENTS, true}});
            REQUIRE(filler.node);
            REQUIRE(quiet.node);
            REQUIRE(quiet.run() == RP_OK);
            // The filler caught the engine's error and let go of what it filled, so the heap has room again; the
            // engine's report that it ran out decides, not what the call threw nor that it overran.
            CHECK(filler.run() == RP_FAULT);
            CHECK(filler.faultKind() == RP_SCRIPT_FAULT_HEAP);
            CHECK(filler.fault().find("ran out (in a node's process), so every node of the pack is silenced") !=
                  std::string::npos);
            CHECK(quiet.run() == RP_FAULT);
            CHECK(quiet.faultKind() == RP_SCRIPT_FAULT_HEAP);
            CHECK(quiet.fault() == filler.fault());
        }
    }
}

TEST_CASE("on the desktop, a pack whose heap ran out is set up again once its last node is gone",
          "[device-mode][script-pack]") {
    NodeRegistry registry;
    for (const rp_package* p : {rp_devtest_plan_package(), rp_hog_script_package()}) {
        std::string why;
        INFO(why);
        REQUIRE(registry.addPackage(p, &why));
    }
    ResourceTable resources;
    GraphHost     host(registry, resources, HostConfig{48000.0, kMaxFrames, Target::Desktop});
    REQUIRE(host.setGraph(R"({"nodes":[{"id":"hog","type":"rp.hog.hog","settings":{"grow":true}},
                                       {"id":"q","type":"rp.hog.quiet"}],"wires":[]})")
                .ok);
    int blocks = 0;
    while (blocks < 100000 && host.faultCount() < 2) {
        host.processBlock(64, kTransport);
        ++blocks;
    }
    REQUIRE(host.faultCount() == 2);
    const std::string dead = faultOf(host, "q") ? faultOf(host, "q") : "";
    CHECK(dead.find("the pack's heap of " + std::to_string(rp::mqjs::desktopContextBytes(rp_script_hog)) +
                    " bytes ran out") == 0);
    // While a node of the dead pack is planned, a new one is as dead.
    REQUIRE(host.setGraph(R"({"nodes":[{"id":"hog","type":"rp.hog.hog","settings":{"grow":true}},
                                       {"id":"q","type":"rp.hog.quiet"},{"id":"q2","type":"rp.hog.quiet"}],
                             "wires":[]})")
                .ok);
    host.processBlock(64, kTransport);
    CHECK(faultOf(host, "q2") != nullptr);
    // A plan without them: once the old plans are reclaimed and the last node is destroyed, the pack is set up afresh,
    // and the next plan's node of it runs.
    REQUIRE(host.setGraph(R"({"nodes":[],"wires":[]})").ok);
    host.processBlock(64, kTransport);
    host.reclaim();
    REQUIRE(host.setGraph(R"({"nodes":[{"id":"q3","type":"rp.hog.quiet"}],"wires":[]})").ok);
    for (int k = 0; k < 16; ++k) host.processBlock(64, kTransport);
    CHECK(host.node("q3"));
    CHECK(faultOf(host, "q3") == nullptr);
    CHECK_FALSE(host.isFaulted("q3"));
}

TEST_CASE("on the desktop, with no clock of its host's, a script node's deadline is its thread's CPU time at 500 ms",
          "[device-mode][script-pack]") {
    NodeRegistry registry;
    for (const rp_package* p : {rp_devtest_plan_package(), rp_scripttest_script_package()}) {
        std::string why;
        INFO(why);
        REQUIRE(registry.addPackage(p, &why));
    }
    ResourceTable resources;
    GraphHost     host(registry, resources, HostConfig{48000.0, kMaxFrames, Target::Desktop});
    REQUIRE(host.setGraph(R"({"nodes":[{"id":"sp","type":"rp.scripttest.spins"}],"wires":[]})").ok);
    const std::uint64_t start = cpuMicros(nullptr);
    host.processBlock(64, kTransport);
    const std::uint64_t spent = cpuMicros(nullptr) - start;
    CHECK(host.faultCount() == 1);
    const char* why = faultOf(host, "sp");
    REQUIRE(why);
    CHECK(std::string(why) == "process ran past its deadline of 500000 us");
    // The thread's CPU time, polled every 10000 instructions: at the deadline, and not much past it.
    CHECK(spent >= rp::mqjs::kDesktopDeadlineMicros);
    CHECK(spent < 4 * rp::mqjs::kDesktopDeadlineMicros);
}
