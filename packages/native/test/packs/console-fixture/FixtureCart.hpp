#pragma once

// The fixture console's real cart (FixtureCart.cpp): the stand-in for rp.n8.nes on the "fixture" platform, so the
// shell's half of a real cart's path (buildGraph's fan-out to cart-<id>, the planner, the engine's delivery) is held
// byte for byte with no NES pack and no N8. This header holds the cart's node type, the log it appends to, and the
// bounded byte log both the cart and the fixture system (ToneSystem::acceptedMidi / acceptedBytes) keep.

#include <cstddef>
#include <cstdint>
#include <limits>
#include <mutex>
#include <vector>

#include "graph/rp_node.h"

namespace rp::consolefix {

// The most bytes either log keeps; bytes past it are counted, never stored, so a long run stays bounded.
inline constexpr std::size_t kLogCap = 65536;

// A byte log reserved to its cap at construction, so an append on the audio thread never allocates.
class ByteLog {
public:
    ByteLog() { bytes_.reserve(kLogCap); }

    void append(const std::uint8_t* data, std::size_t size) {
        if (data == nullptr || size == 0) return;
        const std::size_t room = kLogCap - bytes_.size();
        const std::size_t take = size < room ? size : room;
        bytes_.insert(bytes_.end(), data, data + take);
        over_ += size - take;
    }
    void clear() {
        bytes_.clear();
        over_ = 0;
    }
    const std::vector<std::uint8_t>& bytes() const { return bytes_; }
    // The bytes the cap refused.
    std::uint64_t over() const { return over_; }

private:
    std::vector<std::uint8_t> bytes_;
    std::uint64_t over_ = 0;
};

// What the cart node received, as the fixture system files the same input: a `midi` message of up to
// MidiEvent::kDataSize bytes under `midi`, a longer one and every `bytes` message under `bytes`; and the latest
// `expansionVolume` its param carried, as rp.n8.nes sends its latest to the link (NaN while none has reached it).
struct FixtureCartLog {
    std::vector<std::uint8_t> midi;
    std::vector<std::uint8_t> bytes;
    std::uint64_t midiOver = 0;   // the bytes past the cap
    std::uint64_t bytesOver = 0;
    double expansionVolume = std::numeric_limits<double>::quiet_NaN();
};

// A copy of the process-wide log, taken under its mutex. One log per process: a document places one cart at most
// (drivenCartSystem). Read it after the engine that fed it has stopped.
FixtureCartLog fixtureCartLog();
void clearFixtureCartLog();

}  // namespace rp::consolefix

namespace rp::host {

// rp.consolefix.cart, for the package entry in ConsoleFixture.cpp.
const rp_node_type* fixtureCartNodeType();

}  // namespace rp::host
