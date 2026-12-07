// The fixture console pack's second node type: a ring modulator, the input times a sine of the `frequency` param. A
// non-system node on the node SDK, so the pack carries an audio node beside its console: the one a pack's audio insert
// names (rp.consolefix.ring).

#include "FixtureRing.hpp"

#include <cmath>
#include <cstdint>
#include <numbers>

#include "graph/node.hpp"

namespace rp::host {

namespace {

struct RingNode {
    static constexpr const char* id = "rp.consolefix.ring";
    static constexpr const char* name = "Fixture ring modulator";
    static constexpr const char* category = "fixture";
    struct { rp::audio_in<rp::stereo> in; } inputs;
    struct { rp::audio_out<rp::stereo> out; } outputs;
    struct { rp::float_param<"Frequency", rp::range{1, 2000, 30}, "Hz"> frequency; } params;

    double phase = 0.0;  // cycles, in [0, 1): both channels share the one oscillator

    void process(const rp::Block& b) noexcept {
        const double rate = b.transport().sample_rate;
        const double step = params.frequency.latest() / rate;
        double p = phase;
        for (std::uint32_t i = 0; i < b.frames(); ++i) {
            const float gain = static_cast<float>(std::sin(2.0 * std::numbers::pi * p));
            for (std::uint32_t c = 0; c < outputs.out.channel_count; ++c) outputs.out[c][i] = inputs.in[c][i] * gain;
            p += step;
            p -= std::floor(p);
        }
        phase = p;
    }
};

}  // namespace

const rp_node_type* ringNodeType() { return rp::node_type<RingNode>(); }

}  // namespace rp::host
