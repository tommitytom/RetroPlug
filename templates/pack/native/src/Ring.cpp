// The pack's native half: a ring modulator, the input times a sine of the `frequency` param, and the package entry the
// manifest names. A node on the node SDK (graph/node.hpp): stereo in, stereo out, one param.

#include <cmath>
#include <cstdint>
#include <iterator>
#include <numbers>

#include "graph/node.hpp"

namespace {

struct RingNode {
    static constexpr const char* id = "rp.__ID__.ring";
    static constexpr const char* name = "__ID__ ring modulator";
    static constexpr const char* category = "effect";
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

// No declaration of this leaves the translation unit: the package's only public name is the `extern "C"` entry the
// manifest (package.json's retroplug.native.entry) names.
const rp_package* thePackage() {
    static const rp_node_type* const kTypes[] = {rp::node_type<RingNode>()};
    static const rp_package kPackage{RP_ABI_VERSION, R"({"id":"rp.__ID__","version":"0.1.0"})",
                                     static_cast<std::uint32_t>(std::size(kTypes)), kTypes};
    return &kPackage;
}

}  // namespace

extern "C" const rp_package* rp___ID_C___package(void) { return thePackage(); }
