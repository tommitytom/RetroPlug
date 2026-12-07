// The ring modulator on the SDK's node rig: a constant in gives that constant times a sine of the frequency, sample for
// sample, the phase carried from one block to the next.
//
// Run via build/bin/retroplug-__ID__-test.

#include <catch2/catch_approx.hpp>
#include <catch2/catch_test_macros.hpp>

#include <array>
#include <cmath>
#include <cstdint>
#include <iterator>
#include <numbers>
#include <string>
#include <vector>

#include "graph/node.hpp"
#include "testing/NodeRig.hpp"

extern "C" const rp_package* rp___ID_C___package(void);

namespace {

constexpr double kRate = 48000.0;

// A constant on both channels, standing in for whatever feeds the ring.
struct ConstSettings {
    float level = 0.5f;
};

struct ConstSource {
    static constexpr const char* id = "rp.__ID__-test.const";
    using Settings = ConstSettings;
    struct { rp::audio_out<rp::stereo> out; } outputs;

    float level = 0.5f;
    void on_settings(const Settings& s) noexcept { level = s.level; }
    void process(const rp::Block& b) noexcept {
        for (std::uint32_t c = 0; c < outputs.out.channel_count; ++c)
            for (std::uint32_t i = 0; i < b.frames(); ++i) outputs.out[c][i] = level;
    }
};

const rp_package* sourcePackage() {
    static const rp_node_type* const kTypes[] = {rp::node_type<ConstSource>()};
    static const rp_package kPackage{RP_ABI_VERSION, R"({"id":"rp.__ID__-test"})",
                                     static_cast<std::uint32_t>(std::size(kTypes)), kTypes};
    return &kPackage;
}

}  // namespace

TEST_CASE("the ring outputs a constant input times a sine of its frequency, sample for sample", "[ring]") {
    constexpr float kLevel = 0.5f;
    rp::testing::NodeRig rig{kRate, 512, {rp___ID_C___package(), sourcePackage()}};
    const auto result =
        rig.set(R"({"nodes":[{"id":"src","type":"rp.__ID__-test.const","settings":{"level":0.5}},)"
                R"({"id":"ring","type":"rp.__ID__.ring"},)"
                R"({"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],"wires":[)"
                R"({"from":"src.out","to":"ring.in"},{"from":"ring.out","to":"out.out.1-2"}]})");
    REQUIRE(result.ok);

    std::array<std::vector<float>, 2> lanes{std::vector<float>(512), std::vector<float>(512)};
    std::array<float*, 2> ptrs{lanes[0].data(), lanes[1].data()};
    rp_transport transport{kRate, 120.0, 0.0, 0};
    const double f = 30.0;  // the param's default
    std::uint64_t n = 0;
    for (const std::uint32_t frames : {64u, 100u, 512u}) {
        rig.host->processBlock(frames, transport, ptrs.data(), 2);
        for (std::uint32_t i = 0; i < frames; ++i, ++n) {
            const double want = kLevel * std::sin(2.0 * std::numbers::pi * f * static_cast<double>(n) / kRate);
            for (int c = 0; c < 2; ++c) REQUIRE(static_cast<double>(lanes[c][i]) == Catch::Approx(want).margin(1e-6));
        }
    }
}
