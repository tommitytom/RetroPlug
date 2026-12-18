// The fixture console's real cart, rp.consolefix.cart: a node with the inputs rp.n8.nes has (`midi` and `bytes`, shaped
// as the system node's, so a source wired to one wires to the other) and its `expansionVolume` param, which renders
// nothing, appends what each input carries to a process-wide log and keeps the param's latest value there. It files a `midi` message as the system node does (SystemNode.hpp applyInputs): one
// longer than MidiEvent::kDataSize goes under `bytes`, so the cart's two logs line up with ToneSystem's by
// construction.

#include "FixtureCart.hpp"

#include <limits>
#include <mutex>

#include "graph/node.hpp"
#include "transport/MidiTypes.hpp"

namespace rp::consolefix {

namespace {

struct SharedLog {
    std::mutex mutex;
    ByteLog midi;
    ByteLog bytes;
    double expansionVolume = std::numeric_limits<double>::quiet_NaN();
};

SharedLog& shared() {
    static SharedLog log;
    return log;
}

}  // namespace

FixtureCartLog fixtureCartLog() {
    SharedLog& log = shared();
    std::lock_guard<std::mutex> lock(log.mutex);
    return {log.midi.bytes(), log.bytes.bytes(), log.midi.over(), log.bytes.over(), log.expansionVolume};
}

void clearFixtureCartLog() {
    SharedLog& log = shared();
    std::lock_guard<std::mutex> lock(log.mutex);
    log.midi.clear();
    log.bytes.clear();
    log.expansionVolume = std::numeric_limits<double>::quiet_NaN();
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
    // The expansion volume a driven cart takes from its system, in rp.n8.nes's range (n8wire/ExpansionVolume.hpp's).
    struct {
        rp::int_param<"Expansion volume", rp::range{0, 200, 100}, "%"> expansionVolume;
    } params;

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
        // The param's latest value, as rp.n8.nes takes it for the link: NaN reaches a param only over a wire, and
        // moves nothing.
        const double volume = params.expansionVolume.latest();
        if (volume == volume) log.expansionVolume = volume;
    }
};

}  // namespace

const rp_node_type* fixtureCartNodeType() { return rp::node_type<FixtureCart>(); }

}  // namespace rp::host
