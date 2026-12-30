#pragma once

// The rig the cart-link cases run on, in rp::n8::test: a connected N8Host over FakeN8 (Rig) with the job request, the
// ports that answer late or a byte at a time, the battery and ROM fixtures a job moves. Used by retroplug-n8-test's
// N8CartJobs, N8CartStorage, N8CartMenuGuard and N8CartRelease cases; a file takes the names it uses with a
// using-declaration.

#include <algorithm>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <initializer_list>
#include <mutex>
#include <string>
#include <vector>

#include <catch2/catch_test_macros.hpp>

#include "FakeJobs.hpp"
#include "FakeN8.hpp"
#include "N8TestUtil.hpp"
#include "n8/Edio.hpp"
#include "n8/desktop/N8CartLink.hpp"
#include "n8/desktop/N8Host.hpp"

namespace rp::n8::test {

using retroplug::N8CartLink;
using retroplug::N8Host;
using retroplug::N8PortDto;
using retroplug::test::factoryFor;
using Bytes = std::vector<std::uint8_t>;

// A port whose cart answers a memory read late: the read that follows the config block's command times out with the
// reply already in the input, as a seed menu read that ran out its short timeout does - the block is then still there
// for whatever reads the port next, which at connect is the link's own probe. One shot: the guard's later reads, which
// flush first, answer normally.
class LateCfgPort : public retroplug::test::FakeN8Port {
public:
    LateCfgPort(FakeN8& dev, std::atomic<int>& stalled) : FakeN8Port(dev), stalled_(stalled) {}
    std::size_t write(const std::uint8_t* data, std::size_t n) override {
        const std::size_t took = FakeN8Port::write(data, n);
        // A 13-byte CMD_MEM_RD of the FPGA config block: the menu check's own read.
        if (!armed_ && n == 13 && data[2] == Edio::CMD_MEM_RD) {
            const std::uint32_t addr = static_cast<std::uint32_t>(data[4]) |
                                       (static_cast<std::uint32_t>(data[5]) << 8) |
                                       (static_cast<std::uint32_t>(data[6]) << 16) |
                                       (static_cast<std::uint32_t>(data[7]) << 24);
            armed_ = addr == static_cast<std::uint32_t>(Edio::ADDR_CFG);
        }
        return took;
    }
    std::size_t read(std::uint8_t* b, std::size_t n, std::uint32_t timeoutMs) override {
        if (armed_) {
            armed_ = false;
            ++stalled_;
            return 0;  // the reply has not arrived yet: the read gives up on it
        }
        return FakeN8Port::read(b, n, timeoutMs);
    }

private:
    std::atomic<int>& stalled_;
    bool              armed_ = false;
};

// A port that hands back one byte a read, as USB may split what the cart wrote: an ack then arrives a byte at a time.
class ByteAtATimePort : public retroplug::test::FakeN8Port {
public:
    using FakeN8Port::FakeN8Port;
    std::size_t read(std::uint8_t* b, std::size_t n, std::uint32_t timeoutMs) override {
        return FakeN8Port::read(b, std::min<std::size_t>(n, 1), timeoutMs);
    }
};

// Bytes the cart says when a case tells it to, whole or in part: they are in the port's input from then on, for
// whichever read comes first.
struct Said {
    std::mutex mu;
    Bytes      bytes;
    void say(Bytes more) {
        std::lock_guard<std::mutex> l(mu);
        bytes = std::move(more);
    }
    bool heard() {
        std::lock_guard<std::mutex> l(mu);
        return bytes.empty();
    }
};

class SayingPort : public retroplug::test::FakeN8Port {
public:
    SayingPort(FakeN8& dev, Said& said) : FakeN8Port(dev), said_(said) {}
    std::size_t read(std::uint8_t* b, std::size_t n, std::uint32_t timeoutMs) override {
        {
            std::lock_guard<std::mutex> l(said_.mu);
            const std::size_t take = std::min(n, said_.bytes.size());
            if (take) {
                std::copy_n(said_.bytes.begin(), take, b);
                said_.bytes.erase(said_.bytes.begin(), said_.bytes.begin() + static_cast<std::ptrdiff_t>(take));
                return take;
            }
        }
        return FakeN8Port::read(b, n, timeoutMs);
    }

private:
    Said& said_;
};

inline std::string tempDir() {
    const auto dir = std::filesystem::temp_directory_path() / "rp-n8-cartjobs-test";
    std::filesystem::create_directories(dir);
    std::filesystem::remove(dir / "n8.cfg");
    return dir.string();
}

inline JobRequest request(const char* capability, const char* op) {
    JobRequest r;
    r.nodeId     = "cart";
    r.capability = capability;
    r.op         = op;
    return r;
}

// A connected host on the fake cart, streaming with no lookahead.
struct Rig {
    FakeN8     dev;
    N8Host     host{factoryFor(dev), [] { return std::vector<N8PortDto>{{"/dev/fake", true}}; }, tempDir()};
    N8CartLink cart{host};
    int        owner = 0;  // the address that stands for the node submitting
    // Every case ends with no file left open on the card, whatever its jobs did.
    ~Rig() {
        std::lock_guard<std::mutex> l(dev.mu);
        CHECK(dev.filesOpen == 0);
    }

    void connect() {
        host.setPort("/dev/fake");
        host.connect(true);
        REQUIRE(host.link().isConnected());
        host.link().setLookaheadMs(0);
    }
    // Connect on a cart running a game (the fake's config block then names mapper 0): the menu reads the FIFO as its
    // own commands, so a streamed message goes nowhere there and a case that pushes MIDI while it streams starts here.
    void connectGame() {
        {
            std::lock_guard<std::mutex> l(dev.mu);
            dev.menu = false;
        }
        connect();
    }
    bool submit(const JobRequest& r, Job& job, std::string* error = nullptr) {
        // As Engine::submitDeviceJob hands it over: the request as C, the record as its rp_job handle, and the report
        // interface over that record (FakeJobs.hpp's, a host's own, as the engine's is its own).
        const rp_job_request request = rp::n8::test::requestView(r);
        char                 why[256] = {};  // as Engine::kDeviceJobErrorBytes
        const bool ok =
            cart.submitJob(request, rp::n8::test::handle(&job), rp::n8::test::jobReports(), &owner, why, sizeof why);
        if (error) *error = why;
        return ok;
    }
    void push(std::initializer_list<std::uint8_t> bytes) { pushIn(0, bytes); }
    // A push the link releases `ms` from now, as a block's later sample offset is: the serial thread writes it on time
    // itself, which a case's own thread sleeping until then would not be, on a machine whose sleeps overshoot.
    void pushIn(int ms, std::initializer_list<std::uint8_t> bytes) {
        const Bytes b(bytes);
        cart.push(static_cast<std::uint32_t>(ms) * 48, b.data(), b.size(), false, 48000.0);
    }
};

// The battery file the N8 OS keeps for game.nes, and a save to put there.
inline const char* const kGameBattery = "EDN8/gamedata/game.nes/bram.srm";
inline Bytes saveOf(std::size_t n, unsigned seed) {
    Bytes b(n);
    for (std::size_t i = 0; i < n; ++i) b[i] = static_cast<std::uint8_t>(i * seed + 1);
    return b;
}
inline JobRequest battery(const char* op, const char* rom = "game.nes") {
    auto r = request(RP_SYSTEM_SRAM_INTERFACE, op);
    r.name = rom;
    return r;
}

// An iNES image of mapper 69 (Sunsoft 5B, a cart with its own sound chip), `kb` KB of PRG behind its header.
inline Bytes inesImage(std::size_t kb) {
    Bytes rom = {'N', 'E', 'S', 0x1A, 16, 4, 0x50, 0x40};
    rom.resize(16 + kb * 1024, 0xEA);
    return rom;
}

inline JobRequest uploadOf(const Bytes& rom) {
    auto r = request(RP_SYSTEM_ROM_INTERFACE, "upload");
    r.bytes = rom;
    r.name = "game.nes";
    return r;
}

}  // namespace rp::n8::test
