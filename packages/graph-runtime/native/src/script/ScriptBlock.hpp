#pragma once

// What both script hosts, the desktop's QuickJS one (packages/native/src/host/script/ScriptHost.cpp) and the
// MicroQuickJS one (script/MqjsHost.cpp), do with a node's block that touches no JS engine. A device build compiles it:
// no heap, no exceptions, nothing of the desktop's.

#include <cstddef>
#include <cstdint>
#include <cstring>
#include <span>

#include "graph/Queue.hpp"
#include "graph/rp_node.h"

namespace rp::script {

// Message `index` taken back out of a queue with its payload, as if it had never been pushed: the messages after it,
// and their payloads, move down. A queue's payloads lie in push order, so theirs follow its.
inline void eraseMessage(rp_queue& q, std::uint32_t index) {
    const rp_message gone = q.items[index];
    const std::uint32_t after = gone.offset + gone.size;
    std::memmove(q.bytes + gone.offset, q.bytes + after, q.bytes_used - after);
    for (std::uint32_t k = index + 1; k < q.count; ++k) {
        q.items[k - 1] = q.items[k];
        q.items[k - 1].offset -= gone.size;
    }
    --q.count;
    q.bytes_used -= gone.size;
}

// Whether two starts are the same value, bit for bit (a NaN the same NaN), with no floating-point compare.
inline bool sameStart(double a, double b) {
    std::uint64_t x = 0, y = 0;
    std::memcpy(&x, &a, sizeof x);
    std::memcpy(&y, &b, sizeof y);
    return x == y;
}

// Whether a block brings a node nothing it has not read (defineNode.ts's host contract for idle: "skip"): no message on
// an events or bytes input, no change on a control input or a param, and every such stream starting where the node's
// last call left it, which `ends` holds (keepEnds). A stream past what `ends` has room for counts as moved. It says
// nothing of the outputs: the executor empties a skipped node's queues and streams, but never writes an audio output,
// so a host whose nodes may have one does not skip those.
inline bool idleBlock(const rp_process& b, std::span<const double> ends) {
    std::size_t k = 0;
    for (std::uint32_t i = 0; i < b.input_count; ++i) {
        const rp_port_view& v = b.inputs[i];
        if ((v.kind == RP_PORT_EVENTS || v.kind == RP_PORT_BYTES) && v.u.queue->count) return false;
        if (v.kind != RP_PORT_CONTROL) continue;
        if (v.u.control->count || k == ends.size() || !sameStart(v.u.control->start, ends[k])) return false;
        ++k;
    }
    for (std::uint32_t i = 0; i < b.param_count; ++i) {
        if (b.params[i]->count || k == ends.size() || !sameStart(b.params[i]->start, ends[k])) return false;
        ++k;
    }
    return true;
}

// Where each control input, in order, then each param stands at the end of the block a node's process is called on,
// into `ends` as far as it has room (idleBlock).
inline void keepEnds(const rp_process& b, std::span<double> ends) {
    std::size_t k = 0;
    for (std::uint32_t i = 0; i < b.input_count && k < ends.size(); ++i)
        if (b.inputs[i].kind == RP_PORT_CONTROL) ends[k++] = graph::controlEnd(*b.inputs[i].u.control);
    for (std::uint32_t i = 0; i < b.param_count && k < ends.size(); ++i) ends[k++] = graph::controlEnd(*b.params[i]);
}

}  // namespace rp::script
