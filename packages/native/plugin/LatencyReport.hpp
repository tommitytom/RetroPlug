#pragma once

#include <cstdint>
#include <cstdlib>
#include <optional>
#include <string>

// The latency the plugin reports to its host (PDC): the control plane's __rp_syncLatencyMs as frames, reported to DPF
// only when they moved. A load, an activation and the editor's idle poll (which re-reads it after a live load from the
// editor, docs/downloadable-packs-m4a-design.md section 5) all go through it.
namespace rp::plugin {

// `ms` (the control plane's answer: "" for none, or a decimal) as frames at `sampleRate`; 0 for a negative, an
// unreadable or an empty answer, or a rate that is not positive.
inline std::uint32_t latencyFrames(const std::string& ms, double sampleRate) {
    const double latMs = ms.empty() ? 0.0 : std::atof(ms.c_str());
    if (!(latMs > 0.0) || !(sampleRate > 0.0)) return 0;
    return static_cast<std::uint32_t>(latMs * sampleRate / 1000.0 + 0.5);
}

// The frames last reported: next() answers the frames to report, or nothing when they are the ones reported last (the
// first call always reports).
class LatencyReport {
public:
    std::optional<std::uint32_t> next(std::uint32_t frames) {
        if (reported_ && *reported_ == frames) return std::nullopt;
        reported_ = frames;
        return frames;
    }

private:
    std::optional<std::uint32_t> reported_;
};

}  // namespace rp::plugin
