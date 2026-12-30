#pragma once

// What the Pico box's host and cart-link cases share: the box's figures and plan, and the box assembled from them as its
// firmware assembles it. Each file says `using namespace box_rig`.

#include <catch2/catch_test_macros.hpp>

#include <cstddef>
#include <cstdint>
#include <cstring>
#include <memory>
#include <sstream>
#include <string>
#include <utility>
#include <vector>

#include "BlockDriver.hpp"
#include "BoxCartLink.hpp"
#include "FakeN8.hpp"
#include "LinkRomModel.hpp"
#include "BoxStats.hpp"
#include "BuiltInPlan.hpp"
#include "CartVolume.hpp"
#include "DeviceHost.hpp"
#include "DeviceModeEntries.hpp"
#include "DeviceTestSupport.hpp"
#include "MidiStaging.hpp"
#include "PlanNodes.hpp"
#include "graph/NodeRegistry.hpp"
#include "graph/PlanExport.hpp"
#include "graph/PlanLoader.hpp"
#include "graph/nodes/CoreNodes.hpp"
#include "n8/CartLink.hpp"
#include "n8/Edio.hpp"
#include "n8/N8Node.hpp"
#include "script/MqjsHost.hpp"
#include "transport/N8MenuGuard.hpp"
#include "transport/N8ReliableLink.hpp"

// The n8 script pack's registration, the desktop's and the device's (retroplug_device_mode_objects), and its
// source (its heap).
extern "C" const rp_package* rp_n8_script_package(void);
extern "C" const rp_package* rp_n8_script_package_device_mode(void);
extern "C" const rp_mqjs_pack_source rp_script_n8;
// The scripttest fixture pack's (packages/native/test/device-mode/script-packs/scripttest), for a script node's fault.
extern "C" const rp_package* rp_scripttest_script_package(void);
extern "C" const rp_package* rp_scripttest_script_package_device_mode(void);

namespace box_rig {

using namespace rp::graph;
using rp::graph::test::Arena;
using rp::graph::test::readFile;
using Bytes = std::vector<std::uint8_t>;

constexpr std::uint32_t kRate = RP_BOX_SAMPLE_RATE;
constexpr std::uint32_t kMaxFrames = RP_BOX_MAX_FRAMES;
constexpr std::size_t   kArenaBytes = RP_BOX_ARENA_BYTES;

// The box's arena as this host's builds need it for the box's plan: the box's figure, grown by what the n8 script
// pack's memory takes here over what it takes on the box (a 64-bit device build gives its context 3/2 of the heap,
// script/MqjsHost.hpp's kDeviceHalves, and its copy of the runtime's bytecode is the 64-bit one). Every other part of
// the plan is no smaller here than on the box, so a plan the export holds to the box's arena loads in this.
const std::size_t kHostArenaBytes =
    kArenaBytes + rp::mqjs::packageBytes(rp_script_n8) - rp::mqjs::boxPackageBytes(rp_script_n8);

struct FakeClock {
    std::uint64_t us = 0;
    static std::uint64_t read(void* ctx) { return static_cast<FakeClock*>(ctx)->us; }
};

// What the box registers (its product: core, device-io, n8 and its script pack), as the device builds them.
inline const std::vector<const rp_package*>& boxTypes() {
    static const std::vector<const rp_package*> types{rp_core_package_device_mode(), rp_device_io_package_device_mode(),
                                                      rp_n8_package_device_mode(),
                                                      rp_n8_script_package_device_mode()};
    return types;
}

// plan.json exported as the firmware's build exports it (pico/n8-host/plan.cmake's rate, block and arena).
inline ExportResult boxExport() {
    NodeRegistry registry;
    for (const rp_package* p :
         {rp_core_package(), rp_device_io_package(), rp_n8_package(), rp_n8_script_package()}) {
        std::string why;
        REQUIRE(registry.addPackage(p, &why));
    }
    ExportOptions o;
    o.sampleRate = kRate;
    o.maxFrames = kMaxFrames;
    o.arenaBytes = kArenaBytes;
    return exportPlan(readFile(RP_BOX_PLAN), registry, boxTypes(), o);
}

inline const Bytes& boxBlob() {
    static const Bytes blob = [] {
        const ExportResult r = boxExport();
        std::string        errors;
        for (const auto& e : r.errors) errors += e.code + " " + e.nodeId + ": " + e.message + "\n";
        INFO(errors);
        REQUIRE(r.ok());
        return r.blob;
    }();
    return blob;
}

inline std::vector<std::string> gLines;
inline void collect(const char* line) { gLines.emplace_back(line); }
inline void ignoreLog(int, const char*) {}

// Bytes fed in order, each arriving 320 us after the last (one byte on the 31250 baud wire); false when one is refused.
inline bool feed(rp::box::MidiStaging& s, const Bytes& bytes, std::uint32_t& at) {
    for (std::uint8_t b : bytes) {
        if (!s.feed(b, at)) return false;
        at += 320;
    }
    return true;
}

// The box's hook: its F0 7D 50 commands taken, the last kept (in place, so a pass allocates nothing).
struct SysexTaken {
    std::uint32_t count = 0;
    std::uint8_t  last[16] = {};
    std::uint32_t lastSize = 0;
    static bool   hook(void* ctx, const std::uint8_t* d, std::uint32_t n) {
        if (n < 4 || d[1] != 0x7D || d[2] != 0x50) return false;
        auto& self = *static_cast<SysexTaken*>(ctx);
        ++self.count;
        self.lastSize = n < sizeof self.last ? n : static_cast<std::uint32_t>(sizeof self.last);
        for (std::uint32_t i = 0; i < self.lastSize; ++i) self.last[i] = d[i];
        return true;
    }
    Bytes lastTaken() const { return Bytes(last, last + lastSize); }
};

// The box as main.cpp builds it, over a fake clock: the staging, the driver and the host, the built-in plan loaded in
// an arena of the box's size, and a cart link (the device's build of the box's link, or the device's fake one).
struct Box {
    FakeClock                       clock{1'000'000};
    rp::box::ElapsedDriver          driver;
    std::unique_ptr<rp::box::MidiStaging> staging = std::make_unique<rp::box::MidiStaging>();
    rp::box::DeviceHost             host;
    rp::box::BuiltInPlan            plan;
    rp::box::DeviceLink             links[1]{};
    rp_host_clock                   scriptClock{&clock, &FakeClock::read, 0};  // main.cpp's, on the fake clock
    Arena                           arena{kHostArenaBytes};
    SysexTaken                      sysex;
    // The UART's ring: each byte and its arrival, read from `ringAt` (a vector, so a pass frees nothing).
    std::vector<std::pair<std::uint8_t, std::uint32_t>> ring;
    std::size_t                     ringAt = 0;
    std::size_t                     ringEnd = SIZE_MAX;  // what a pass may read up to: a byte past it has not come

    static std::uint32_t frameOf(void* ctx, std::uint32_t us) { return static_cast<Box*>(ctx)->driver.frameOf(us); }

    // `link` is installed as the cart ("n8", rp.n8.cart-link/1), with `acquired` and `released` as its hooks.
    void load(void* link, void (*acquired)(void*) = nullptr, void (*released)(void*) = nullptr) {
        loadBlob(boxBlob(), link, acquired, released);
    }
    // Another blob (`blob` empty: no plan at all, as a refused one leaves the box).
    void loadBlob(const Bytes& blob, void* link, void (*acquired)(void*) = nullptr, void (*released)(void*) = nullptr) {
        staging->init(&SysexTaken::hook, &sysex, &frameOf, this);
        links[0] =
            rp::box::DeviceLink{rp::n8::kDeviceName, rp::n8::kCartLinkInterface, link, nullptr, acquired, released};
        host.init(links, 1, staging->interface(), &ignoreLog, &scriptClock);
        gLines.clear();
        if (!blob.empty()) REQUIRE(plan.load(blob, arena.span(kHostArenaBytes), boxTypes(), host.host(), &collect));
        driver.start(&FakeClock::read, &clock, kRate, kMaxFrames);
    }
    // Bytes onto the UART's ring, each 320 us after the one before, the clock moving with them.
    void arrive(const Bytes& bytes) {
        for (std::uint8_t b : bytes) {
            clock.us += 320;
            ring.emplace_back(b, static_cast<std::uint32_t>(clock.us));
        }
    }
    // One pass's parse and block, `us` after the last moment, as main.cpp runs it: the ring into the staging until it
    // refuses, then the block the time makes, which the host ends; with no plan, what is staged is dropped. True when
    // a block ran.
    bool pass(std::uint64_t us = 0) {
        clock.us += us;
        const std::size_t end = ring.size() < ringEnd ? ring.size() : ringEnd;
        while (ringAt < end && staging->feed(ring[ringAt].first, ring[ringAt].second)) ++ringAt;
        if (!plan.plan()) {
            staging->clearStaged();
            return false;
        }
        if (!plan.run(driver)) return false;
        staging->endBlock();
        return true;
    }
};

// The box's link as the device builds it, its clock the box's: the staging's arrivals, the fake clock's now.
inline std::uint32_t boxNow(void* ctx) { return static_cast<std::uint32_t>(static_cast<Box*>(ctx)->clock.us); }

inline bool boxArrival(void* ctx, std::uint32_t frame, const std::uint8_t* data, std::size_t size, std::uint32_t* us) {
    return static_cast<Box*>(ctx)->staging->arrival(frame, data, size, us);
}

inline BoxCounts boxCounts() {
    BoxCounts c{};
    rp_devtest_box_counts_device_mode(&c);
    return c;
}

inline std::string writeLines(const BoxRecord& r) {
    std::ostringstream o;
    for (std::uint32_t i = 0; i < r.writeCount && i < BoxRecord::kWrites; ++i) {
        o << r.writes[i].messages << ":";
        for (std::uint32_t k = 0; k < r.writes[i].size; ++k)
            o << " " << std::hex << int(r.writes[i].bytes[k]) << std::dec;
        o << "\n";
    }
    return o.str();
}

using rp::n8::test::frame;

}  // namespace box_rig
