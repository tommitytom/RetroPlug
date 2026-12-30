#pragma once

// Helpers the pack's tests share, in rp::n8::test: the polling wait, the cart's log searches, Status's text, and the
// Edio frame builders and the wire readers. A file takes the ones it uses with a using-declaration.
// Used by the retroplug-n8-test sources that have one of them and by retroplug-engine-graph-test's N8Adapters.test.cpp.

#include <algorithm>
#include <chrono>
#include <cstddef>
#include <cstdint>
#include <iterator>
#include <mutex>
#include <string>
#include <string_view>
#include <thread>
#include <vector>

#include "FakeN8.hpp"
#include "n8/Edio.hpp"
#include "n8/Ops.hpp"

namespace rp::n8::test {

using retroplug::test::FakeN8;

template <class Pred>
bool waitUntil(Pred pred, int ms = 3000) {
    for (int i = 0; i < ms && !pred(); ++i) std::this_thread::sleep_for(std::chrono::milliseconds(1));
    return pred();
}

// The cart running a game on `mapper`, as the FPGA config block's map_idx says it (0: no expansion audio).
inline void runGame(FakeN8& dev, int mapper = 0) {
    std::lock_guard<std::mutex> l(dev.mu);
    dev.menu   = false;
    dev.cfg[0] = static_cast<std::uint8_t>(mapper & 0xFF);                // map_idx low 8
    dev.cfg[2] = static_cast<std::uint8_t>(((mapper >> 8) & 0x0F) << 4);  // map_idx high nibble
}

// Where `entry` first appears in the cart's log, or the log's length when it never does.
inline std::ptrdiff_t logIndex(FakeN8& dev, const std::string& entry) {
    std::lock_guard<std::mutex> l(dev.mu);
    return std::find(dev.log.begin(), dev.log.end(), entry) - dev.log.begin();
}

// Where `entry` last appears in the cart's log, or -1 when it never does.
inline std::ptrdiff_t lastLogIndex(FakeN8& dev, const std::string& entry) {
    std::lock_guard<std::mutex> l(dev.mu);
    const auto it = std::find(dev.log.rbegin(), dev.log.rend(), entry);
    return it == dev.log.rend() ? -1 : static_cast<std::ptrdiff_t>(dev.log.rend() - it - 1);
}

inline std::string text(const Status& s, std::string_view path = {}) {
    char buf[512];
    rp::n8::describe(s, buf, sizeof buf, path);
    return buf;
}

// The 14 bytes an Edio one-byte memWR to `addr` puts on the wire: the 4-byte command frame, LE32 address,
// LE32 size, the exec flag, then the value. Rebuilt from the protocol rather than hardcoded so a framing
// change shows up here as a failure, not a false pass.
inline std::vector<std::uint8_t> memWrFrame(std::int32_t addr, std::uint8_t value) {
    const auto le32 = [](std::uint32_t v, std::vector<std::uint8_t>& out) {
        for (int i = 0; i < 4; i++) out.push_back(static_cast<std::uint8_t>(v >> (8 * i)));
    };
    std::vector<std::uint8_t> f{'+', static_cast<std::uint8_t>('+' ^ 0xFF), Edio::CMD_MEM_WR,
                               static_cast<std::uint8_t>(Edio::CMD_MEM_WR ^ 0xFF)};
    le32(static_cast<std::uint32_t>(addr), f);
    le32(1, f);
    f.push_back(0);  // exec flag
    f.push_back(value);
    return f;
}

// How many times `wire` holds an Edio read of the whole FPGA config block: the memRD command frame, the address, the
// block's size and the exec flag.
inline std::size_t configReads(const std::vector<std::uint8_t>& wire) {
    std::vector<std::uint8_t> frame{'+', static_cast<std::uint8_t>('+' ^ 0xFF), Edio::CMD_MEM_RD,
                                    static_cast<std::uint8_t>(Edio::CMD_MEM_RD ^ 0xFF)};
    for (const std::uint32_t v : {static_cast<std::uint32_t>(Edio::ADDR_CFG), static_cast<std::uint32_t>(Edio::SIZE_CFG)})
        for (int i = 0; i < 4; i++) frame.push_back(static_cast<std::uint8_t>(v >> (8 * i)));
    frame.push_back(0);
    std::size_t n = 0;
    for (auto it = wire.begin(); (it = std::search(it, wire.end(), frame.begin(), frame.end())) != wire.end(); ++it) ++n;
    return n;
}

// Every value written to the expansion-volume register in `wire`, in wire order (empty = the host left the
// register alone). Matches on the frame up to the value, so it finds a write of any value.
inline std::vector<int> expVolWrites(const std::vector<std::uint8_t>& wire) {
    const auto  full   = memWrFrame(Edio::ADDR_EXP_VOL, 0);
    const auto  prefix = std::vector<std::uint8_t>(full.begin(), full.end() - 1);  // all but the value byte
    std::vector<int> values;
    for (std::size_t i = 0; i + full.size() <= wire.size(); i++)
        if (std::equal(prefix.begin(), prefix.end(), wire.begin() + static_cast<std::ptrdiff_t>(i)))
            values.push_back(wire[i + prefix.size()]);
    return values;
}

// Wait for `n` expansion-volume writes to reach the device (anything with a wire() that returns the bytes written). A
// write posted to a LIVE link is made by the serial thread at its next turn, so the test can't read the wire straight
// after the call.
template <class Device>
bool waitForExpVolWrites(Device& dev, std::size_t n) {
    for (int i = 0; i < 2000; i++) {
        if (expVolWrites(dev.wire()).size() >= n) return true;
        std::this_thread::sleep_for(std::chrono::milliseconds(1));
    }
    return false;
}

}  // namespace rp::n8::test
