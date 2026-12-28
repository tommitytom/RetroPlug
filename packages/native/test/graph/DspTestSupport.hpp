#pragma once

// The comparison and block-walking helpers the DSP node tests share: the first differing sample of two float streams,
// and a stream walked in a cycle of block sizes. Used by retroplug-graph-test's Dsp, DspNodes, DspBufferNodes and
// DspResample tests.

#include <algorithm>
#include <cstddef>
#include <cstring>
#include <limits>
#include <vector>

namespace rp::graph::test {

/** The first index two streams differ at, bit for bit, or -1. One number keeps a failing CHECK readable; a length
 *  mismatch is a value no index can be, so it cannot be mistaken for a wrong first sample. */
inline std::ptrdiff_t firstDifference(const std::vector<float>& a, const std::vector<float>& b) {
    if (a.size() != b.size()) return std::numeric_limits<std::ptrdiff_t>::max();
    for (std::size_t i = 0; i < a.size(); ++i)
        if (std::memcmp(&a[i], &b[i], sizeof(float)) != 0) return static_cast<std::ptrdiff_t>(i);
    return -1;
}

/** Calls `run(offset, n)` over [0, frames) in the block sizes `split` cycles through. */
template <class Run>
void inBlocks(std::size_t frames, const std::vector<std::size_t>& split, Run run) {
    std::size_t at = 0, k = 0;
    while (at < frames) {
        const std::size_t n = std::min(split[k++ % split.size()], frames - at);
        run(at, n);
        at += n;
    }
}

}  // namespace rp::graph::test
