// The latency the plugin reports to its host (plugin/LatencyReport.hpp, docs/downloadable-packs-m4a-design.md section
// 5): the control plane's milliseconds as frames, and a report only when the frames moved, so the editor's idle poll can
// re-read it after a live load without telling the host of nothing.
#include <catch2/catch_test_macros.hpp>

#include "LatencyReport.hpp"

using rp::plugin::LatencyReport;
using rp::plugin::latencyFrames;

TEST_CASE("the control plane's milliseconds as frames at the sample rate", "[latency]") {
    CHECK(latencyFrames("", 48000.0) == 0);
    CHECK(latencyFrames("0", 48000.0) == 0);
    CHECK(latencyFrames("10", 48000.0) == 480);
    CHECK(latencyFrames("10.01", 44100.0) == 441);
    CHECK(latencyFrames("-5", 48000.0) == 0);
    CHECK(latencyFrames("nonsense", 48000.0) == 0);
    CHECK(latencyFrames("10", 0.0) == 0);
}

TEST_CASE("a report is made the first time and then only for a change", "[latency]") {
    LatencyReport report;
    CHECK(report.next(0) == std::optional<std::uint32_t>(0));
    CHECK_FALSE(report.next(0));
    CHECK(report.next(480) == std::optional<std::uint32_t>(480));
    CHECK_FALSE(report.next(480));
    CHECK(report.next(0) == std::optional<std::uint32_t>(0));
}
