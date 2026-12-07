#pragma once

// A system node held against its own core: render a core through its graph node and an identical core driven
// directly (prepareForBlock, stepIfBelowTarget, finishBlock into zeroed lanes, as the engine drove one unit before the
// graph), and compare the two bit for bit across block sizes. Generic over SystemBase: a console's package builds the
// twin from its own core class. Both cores must power on in the same state, which is Deterministic.cpp's, linked into the binary.

#include <algorithm>
#include <array>
#include <cstdint>
#include <cstring>
#include <functional>
#include <string>
#include <utility>
#include <vector>

#include "graph/rp_node.h"  // rp_transport, which compare() hands the rig
#include "system/SystemBase.hpp"
#include "system/SystemTypes.hpp"

namespace rp::testing {

// The B0 partitions: every size, one after another, and the cycle repeats.
inline constexpr std::array<std::uint32_t, 5> kBlocks = {64, 199, 512, 1024, 8192};

inline constexpr double kTwinRate = 48000.0;

inline AudioBlockInfo info(std::uint32_t frames, double rate = kTwinRate) {
    return AudioBlockInfo{frames, rate, 120.0, 0.0, false};
}

// `lanes` host channels, each as long as the largest block (`frames`, the default being the engine's 8192).
struct Lanes {
    std::vector<std::vector<float>> data;
    std::vector<float*>             ptrs;
    explicit Lanes(std::size_t n, std::size_t frames = 8192) : data(n, std::vector<float>(frames, 0.0f)) {
        for (auto& d : data) ptrs.push_back(d.data());
    }
};

// Drive `direct` the way the engine before B1 drove one unit (prepare every member, step them round-robin
// until none is below, finish each), into `laneMap` (host channel per lane; a mono stream's
// two lanes share one), and compare with what the graph wrote to the host's channels.
struct Direct {
    std::vector<SystemBase*> members;  // in member order
    Lanes                    out;
    bool                     sounded = false;  // any block, any channel
    double                   rate = kTwinRate;  // compare() sets the rig's
    std::vector<std::vector<int>> laneMaps;  // per member: host channel of each finishBlock lane
    Direct(std::vector<SystemBase*> m, std::size_t channels, std::vector<std::vector<int>> maps)
        : members(std::move(m)), out(channels), laneMaps(std::move(maps)) {}

    void block(std::uint32_t frames) {
        for (auto& d : out.data) std::fill_n(d.begin(), frames, 0.0f);
        for (std::size_t m = 0; m < members.size(); ++m) {
            members[m]->setBlockLanes(laneMaps[m].size());  // as the node's prepare says: which ring this block drains
            members[m]->prepareForBlock(info(frames, rate));
        }
        for (bool below = true; below;) {
            below = false;
            for (SystemBase* s : members)
                if (s->stepIfBelowTarget(frames)) below = true;
        }
        for (std::size_t m = 0; m < members.size(); ++m) {
            std::vector<float*> lanes;
            for (int ch : laneMaps[m]) lanes.push_back(out.ptrs[static_cast<std::size_t>(ch)]);
            members[m]->finishBlock(info(frames, rate), lanes.data(), lanes.size());
        }
        for (const auto& ch : out.data)
            for (std::uint32_t i = 0; i < frames; ++i) sounded = sounded || ch[i] != 0.0f;
    }
};

inline constexpr std::uint64_t kNever = UINT64_MAX;

// `send` once, ahead of the first block at or past `seconds` (a `before` for compare).
inline std::function<void(std::uint64_t)> once(double seconds, std::function<void()> send, double rate = kTwinRate) {
    return [seconds, rate, send = std::move(send), sent = false](std::uint64_t at) mutable {
        if (sent || at < static_cast<std::uint64_t>(seconds * rate)) return;
        send();
        sent = true;
    };
}

// Renders `seconds` through both, block by block, and returns the first mismatch ("" when none). `before`
// runs ahead of each block with its first frame, to give both cores the same input. With a `control`, an
// identical core that hears none of that input, `firstDifference` is the first frame `direct` differs from it
// (kNever if it never does): where the input is audible, so that matching `direct` means the node delivered it.
// `Rig` is a NodeRig, or a rig that holds one's `host` and `rate`.
template <class Rig>
std::string compare(Rig& rig, Direct& direct, double seconds, const std::function<void(std::uint64_t)>& before = {},
                    Direct* control = nullptr, std::uint64_t* firstDifference = nullptr) {
    Lanes graph(direct.out.data.size());
    direct.rate = rig.rate;
    if (control) control->rate = rig.rate;
    const rp_transport t{rig.rate, 120.0, 0.0, 0};
    const auto total = static_cast<std::uint64_t>(seconds * rig.rate);
    if (firstDifference) *firstDifference = kNever;
    std::uint64_t at = 0;
    for (std::size_t b = 0; at < total; ++b) {
        const std::uint32_t frames = kBlocks[b % kBlocks.size()];
        if (before) before(at);
        rig.host->processBlock(frames, t, graph.ptrs.data(), static_cast<std::uint32_t>(graph.ptrs.size()));
        direct.block(frames);
        if (control) control->block(frames);
        for (std::size_t c = 0; c < graph.data.size(); ++c)
            if (std::memcmp(graph.data[c].data(), direct.out.data[c].data(), frames * sizeof(float)) != 0) {
                std::uint32_t at0 = 0;
                while (at0 < frames && graph.data[c][at0] == direct.out.data[c][at0]) ++at0;
                return "block " + std::to_string(b) + " (" + std::to_string(frames) + " frames), channel " +
                       std::to_string(c) + " from frame " + std::to_string(at0) + ": " +
                       std::to_string(graph.data[c][at0]) + " vs " + std::to_string(direct.out.data[c][at0]);
            }
        if (control && firstDifference && *firstDifference == kNever)
            for (std::size_t c = 0; c < graph.data.size(); ++c)
                for (std::uint32_t i = 0; i < frames; ++i)
                    if (direct.out.data[c][i] != control->out.data[c][i] && at + i < *firstDifference)
                        *firstDifference = at + i;
        at += frames;
    }
    return "";
}

}  // namespace rp::testing
