// The fixture console's real cart, rp.consolefix.cart: a node with the inputs rp.n8.nes has (`midi` and `bytes`, shaped
// as the system node's, so a source wired to one wires to the other), which renders nothing and appends what each input
// carries to a process-wide log. It files a `midi` message as the system node does (SystemNode.hpp applyInputs): one
// longer than MidiEvent::kDataSize goes under `bytes`, so the cart's two logs line up with ToneSystem's by
// construction.

#include "FixtureCart.hpp"

#include <mutex>

#include "graph/node.hpp"
#include "transport/MidiTypes.hpp"

namespace rp::consolefix {

namespace {

struct SharedLog {
    std::mutex mutex;
    ByteLog midi;
    ByteLog bytes;
};

SharedLog& shared() {
    static SharedLog log;
    return log;
}

}  // namespace

FixtureCartLog fixtureCartLog() {
    SharedLog& log = shared();
    std::lock_guard<std::mutex> lock(log.mutex);
    return {log.midi.bytes(), log.bytes.bytes(), log.midi.over(), log.bytes.over()};
}

void clearFixtureCartLog() {
    SharedLog& log = shared();
    std::lock_guard<std::mutex> lock(log.mutex);
    log.midi.clear();
    log.bytes.clear();
}

}  // namespace rp::consolefix

namespace rp::host {

namespace {

struct FixtureCart {
    static constexpr const char* id = "rp.consolefix.cart";
    static constexpr const char* name = "Fixture console cart";
    static constexpr const char* category = "device";
    // One cart per plan, as rp.n8.nes is: a document places one at most.
    static constexpr bool unique = true;
    struct {
        rp::events_in midi;
        rp::bytes_in  bytes;
    } inputs;

    void process(const rp::Block&) noexcept {
        auto& log = rp::consolefix::shared();
        std::lock_guard<std::mutex> lock(log.mutex);
        // The MIDI, then the bytes, each in queue order and an empty message skipped, as the system node feeds its
        // core.
        for (const rp_message& m : inputs.midi.messages()) {
            const auto data = inputs.midi.data(m);
            if (data.empty()) continue;
            if (data.size() > ::MidiEvent::kDataSize) log.bytes.append(data.data(), data.size());
            else log.midi.append(data.data(), data.size());
        }
        for (const rp_message& m : inputs.bytes.messages()) {
            const auto data = inputs.bytes.data(m);
            if (!data.empty()) log.bytes.append(data.data(), data.size());
        }
    }
};

}  // namespace

const rp_node_type* fixtureCartNodeType() { return rp::node_type<FixtureCart>(); }

}  // namespace rp::host
