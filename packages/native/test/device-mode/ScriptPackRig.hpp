#pragma once

// What the device script pack cases share: the packs' registrations on both builds, and the host and node of a case's
// own that run them through the C ABI. Each file says `using namespace script_pack_rig`.

#include <catch2/catch_test_macros.hpp>

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <memory>
#include <string>
#include <vector>

#include "DeviceModeEntries.hpp"
#include "DeviceTestSupport.hpp"
#include "graph/GraphHost.hpp"
#include "graph/JsonToMsgpack.hpp"
#include "graph/NodeRegistry.hpp"
#include "graph/PackageMemory.hpp"
#include "graph/PlanExport.hpp"
#include "graph/PlanLoader.hpp"
#include "graph/ThreadClock.hpp"
#include "graph/Queue.hpp"
#include "graph/ResourceTable.hpp"
#include "graph/node_desc.hpp"
#include "graph/rp_device.h"
#include "script/MqjsHost.hpp"
#include "script/rp_mqjs.h"

extern "C" {
// The packs' registrations: the desktop's build, and the device's (the device-mode objects, renamed).
const rp_package* rp_devtest_script_package(void);
const rp_package* rp_devtest_script_package_device_mode(void);
const rp_package* rp_scripttest_script_package(void);
const rp_package* rp_scripttest_script_package_device_mode(void);
const rp_package* rp_hog_script_package(void);
const rp_package* rp_hog_script_package_device_mode(void);
const rp_package* rp_devtest_plan_package(void);
const rp_package* rp_core_package(void);
const rp_package* rp_dsp_package(void);
const rp_package* rp_n8_package(void);
// The bytecode the toolchain compiled for devtest and hog (their pack64.c).
extern const rp_mqjs_pack_source rp_script_devtest;
extern const rp_mqjs_pack_source rp_script_hog;
extern const rp_mqjs_pack_source rp_script_n8;
extern const rp_mqjs_pack_source rp_script_scripttest;
extern const rp_mqjs_pack_source rp_script_slowload;
// Two of the standard library's functions, called directly (mquickjs_priv.h declares them; rp_mqjs_names.h gives them
// RetroPlug's names).
JSValue js_regexp_exec(JSContext* ctx, JSValue* this_val, int argc, JSValue* argv, int magic);
JSValue js_string_search(JSContext* ctx, JSValue* this_val, int argc, JSValue* argv);
}

// Every device entry with both its builds (the generated device-entries.cpp).
std::vector<DeviceEntry> deviceEntries();

namespace script_pack_rig {

using namespace rp::graph;
using rp::graph::test::ignoreLog;
using rp::graph::test::typeOf;

// The calling thread's CPU time in microseconds, as the desktop's own deadline clock reads it: what the cases' hosts
// offer as their clock, so a preempted thread on a loaded machine (a parallel or sanitizer run) costs a node nothing.
inline std::uint64_t cpuMicros(void* ctx) { return threadCpuMicros(ctx); }

// A host for script nodes made by hand: package memory of its own (rp.host.packages/1, set up at a node's first ask
// and torn down with the host, after its nodes), a CPU-time clock whose deadline the case may set (rp.host.clock/1;
// the desktop's own figure unless it does), and console.log collected (rp.host.script-log/1). Declare it before the
// nodes made under it.
struct Host {
    PackageMemory      packages;
    std::string        log;
    rp_host_clock      clock{this, &cpuMicros, rp::mqjs::kDesktopDeadlineMicros};
    rp_host_script_log sink{this, &Host::write};
    rp_host            host{RP_ABI_VERSION, this, nullptr, nullptr, &ignoreLog, &Host::interfaceOf};

    explicit Host(std::uint32_t deadlineMicros = rp::mqjs::kDesktopDeadlineMicros) {
        clock.deadline_micros = deadlineMicros;
    }
    static void write(void* ctx, const char* text, std::size_t size) {
        static_cast<Host*>(ctx)->log.append(text, size);
    }
    static const void* interfaceOf(const rp_host* h, const char* id) {
        auto* self = static_cast<Host*>(h->ctx);
        if (std::strcmp(id, RP_HOST_PACKAGES_INTERFACE) == 0) return self->packages.service();
        if (std::strcmp(id, RP_HOST_CLOCK_INTERFACE) == 0) return &self->clock;
        if (std::strcmp(id, RP_HOST_SCRIPT_LOG_INTERFACE) == 0) return &self->sink;
        return nullptr;
    }
};

inline std::vector<std::uint8_t> msgpackOf(const char* json) {
    auto bytes = settingsToMsgpack(json);
    REQUIRE(bytes);
    return *bytes;
}

// A message as a queue held it.
struct Sent {
    std::uint32_t             frame = 0;
    std::uint32_t             flags = 0;
    std::vector<std::uint8_t> bytes;
    bool operator==(const Sent&) const = default;
};

// What a port of a node made by hand is: its kind and whether it is an output.
struct PortSpec {
    rp_port_kind kind;
    bool         out;
};

// One node made by hand, as a host makes it: its memory, its create from `settings` (msgpack), activate, then the
// connected outputs (all of them unless `connected` says otherwise), and a block at a time over queues and streams of
// its own, in the order `ports` lists them (the layout's: inputs, then outputs), with `params` streams at the defaults
// `starts` gives.
struct Made {
    struct Queue {
        std::vector<rp_message>   items;
        std::vector<std::uint8_t> bytes;
        rp_queue                  q;
        explicit Queue(std::uint32_t capacity)
            : items(capacity), bytes(4096), q{items.data(), 0, capacity, bytes.data(), 0, 4096, 0} {}
    };
    struct Stream {
        std::vector<rp_control_change> changes = std::vector<rp_control_change>(64);
        rp_control_queue               q{0.0, changes.data(), 0, 64, 0};
    };

    const rp_node_type*                  type = nullptr;
    std::vector<std::max_align_t>        memory;
    rp_node*                             node = nullptr;
    std::string                          error;
    std::vector<std::unique_ptr<Queue>>  queues;
    std::vector<std::unique_ptr<Stream>> streams;
    std::vector<rp_port_view>            inputs, outputs;
    std::vector<rp_control_queue*>       params;
    rp_transport                         transport{48000.0, 120.0, 0.0, 0};

    Made(const rp_node_type* t, Host& host, const std::vector<std::uint8_t>& settings, std::vector<PortSpec> ports,
         std::vector<double> starts = {}, std::vector<std::uint8_t> connected = {},
         std::uint32_t encoding = RP_SETTINGS_MSGPACK, std::uint32_t capacity = 256)
        : type(t) {
        REQUIRE(type);
        const rp_settings s{reinterpret_cast<const char*>(settings.data()), settings.size(), encoding};
        rp_memory_req req{};
        rp_error err{};
        REQUIRE(type->query_memory(type, &s, &req, &err));
        memory.resize(req.size / sizeof(std::max_align_t) + 1);
        node = type->create(type, &host.host, memory.data(), &s, &err);
        error = err.message;
        if (!node) return;
        REQUIRE(node->vt->activate(node, 48000.0, 256, &err));
        for (const PortSpec& p : ports) {
            rp_port_view v{};
            v.kind = static_cast<std::uint32_t>(p.kind);
            if (p.kind == RP_PORT_CONTROL) {
                streams.push_back(std::make_unique<Stream>());
                v.u.control = &streams.back()->q;
            } else {
                queues.push_back(std::make_unique<Queue>(capacity));
                v.u.queue = &queues.back()->q;
            }
            (p.out ? outputs : inputs).push_back(v);
        }
        for (double start : starts) {
            streams.push_back(std::make_unique<Stream>());
            streams.back()->q.start = start;
            params.push_back(&streams.back()->q);
        }
        if (connected.empty()) connected.assign(outputs.size(), 1);
        node->vt->ports_changed(node, connected.data(), static_cast<std::uint32_t>(connected.size()));
    }
    ~Made() {
        if (node) type->destroy(node);
    }
    Made(const Made&) = delete;
    Made& operator=(const Made&) = delete;

    rp_queue&         in(std::size_t i) { return *inputs[i].u.queue; }
    rp_control_queue& control(std::size_t i) { return *inputs[i].u.control; }
    rp_queue&         out(std::size_t i) { return *outputs[i].u.queue; }

    // One block: every output emptied (and a control output rolled) first, as an executor does. Its rp_process is the
    // node's plan step, the same object every block as an executor's is; `plan` picks one of two, as if a re-plan had
    // made the node's step anew.
    rp_process steps[2]{};
    rp_status run(std::uint32_t frames = 256, int plan = 0) {
        for (rp_port_view& v : outputs) {
            if (v.kind == RP_PORT_CONTROL) {
                rollControl(*v.u.control);
            } else {
                clearQueue(*v.u.queue);
            }
        }
        steps[plan] = rp_process{frames,          &transport,
                                 inputs.data(),   static_cast<std::uint32_t>(inputs.size()),
                                 outputs.data(),  static_cast<std::uint32_t>(outputs.size()),
                                 params.data(),   static_cast<std::uint32_t>(params.size())};
        return node->vt->process(node, &steps[plan]);
    }

    std::vector<Sent> sent(std::size_t output) {
        std::vector<Sent> out;
        const rp_queue& q = *outputs[output].u.queue;
        for (std::uint32_t i = 0; i < q.count; ++i) {
            const auto data = messageData(q, q.items[i]);
            out.push_back({q.items[i].frame, q.items[i].flags, {data.begin(), data.end()}});
        }
        return out;
    }

    std::string fault() const {
        const auto* f = static_cast<const rp_script_fault*>(node->vt->get_interface(node, RP_SCRIPT_FAULT_INTERFACE));
        const char* why = f ? f->reason(node) : nullptr;
        return why ? why : "";
    }
    std::uint32_t faultKind() const {
        const auto* f = static_cast<const rp_script_fault*>(node->vt->get_interface(node, RP_SCRIPT_FAULT_INTERFACE));
        return f ? f->kind(node) : 0;
    }
    rp_script_heap_use heap(bool collect) const {
        const auto* h = static_cast<const rp_script_heap*>(node->vt->get_interface(node, RP_SCRIPT_HEAP_INTERFACE));
        rp_script_heap_use use{};
        if (h) h->use(node, collect, &use);
        return use;
    }
};

// The two builds of each pack.
struct Build {
    const char*       name;
    const rp_package* devtest;
    const rp_package* scripttest;
    const rp_package* hog;
};

inline std::vector<Build> builds() {
    std::vector<Build> out = {
        {"desktop", rp_devtest_script_package(), rp_scripttest_script_package(), rp_hog_script_package()},
        {"device", rp_devtest_script_package_device_mode(), rp_scripttest_script_package_device_mode(),
         rp_hog_script_package_device_mode()}};
    for (const Build& b : out) {
        INFO(b.name);
        REQUIRE(b.devtest);
        REQUIRE(b.scripttest);
        REQUIRE(b.hog);
    }
    return out;
}

inline void push(rp_queue& q, std::uint32_t frame, std::vector<std::uint8_t> bytes, std::uint32_t flags = 0) {
    REQUIRE(pushMessage(q, frame, bytes, flags));
}

const std::vector<PortSpec> kTransposePorts = {{RP_PORT_EVENTS, false}, {RP_PORT_EVENTS, true}};

inline std::string describe(const std::vector<Sent>& sent) {
    std::string out;
    char        buf[16];
    for (const Sent& s : sent) {
        std::snprintf(buf, sizeof buf, "%u/%u:", s.frame, s.flags);
        out += buf;
        for (std::uint8_t b : s.bytes) {
            std::snprintf(buf, sizeof buf, " %u", b);
            out += buf;
        }
        out += "\n";
    }
    return out;
}

constexpr std::uint32_t kMaxFrames = 256;
const rp_transport kTransport{48000.0, 120.0, 0.0, 0};

}  // namespace script_pack_rig
