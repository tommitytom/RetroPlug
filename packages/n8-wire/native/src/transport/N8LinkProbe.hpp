#pragma once

#include <cstddef>
#include <cstdint>

#include "transport/N8MenuGuard.hpp"
#include "transport/N8ReliableLink.hpp"

// How a host finds out whether the ROM a cart runs speaks BlipToaster's reliable link (N8ReliableLink.hpp), before it
// frames anything: it writes the link's sync, kSync, and listens for kWindowNs. A BlipToaster with the link answers
// with an ack (F5 <next> <last>) the moment its FIFO runs empty; any other ROM ignores an undefined System Common
// status, and silence leaves the link raw.
//
// The sync, the window and the ack recogniser alone: no I/O, no clock of its own and no allocation, so the desktop's
// N8Link (packages/n8, which waits the window out in one call) and the Pico box's cart link (pico/n8-host's
// BoxCartLink, which listens across its main loop's passes) run the one probe over their own transports. A driver drops
// what its input already holds (bytes that spell an ack would frame the stream of a ROM that reads no frames), starts
// the menu guard's scan afresh with it, writes kSync, calls begin(), and hands hear() what it reads while listening()
// says so. When hear() answers true it makes its own sender with senderTiming().
// Not thread-safe: one thread drives it.

namespace rp {

class N8LinkProbe {
public:
    // F4 <seq 0>: the sync a fresh sender's first frame follows on from.
    static constexpr std::uint8_t kSync[2] = {N8ReliableSender::SYNC, 0};
    // Covers a busy ROM and the USB round trip with room to spare.
    static constexpr std::int64_t kWindowNs = 100'000'000;

    // The timing of a sender over a real cart: no modelled re-send delay, the real round trip already applies.
    static N8ReliableSender::Timing senderTiming() {
        N8ReliableSender::Timing t;
        t.resendDelayNs = 0;
        return t;
    }

    // The window opens at `now` (int64 nanoseconds of any monotonic clock).
    void begin(std::int64_t now) {
        untilNs_  = now + kWindowNs;
        sawFrame_ = false;
    }
    bool listening(std::int64_t now) const { return now < untilNs_; }

    // One read of the back-channel, which may split the ack anywhere: true once it holds the ack's F5 <next>, and the
    // link is framed from there. The rest of the read goes with the ack. The ack's <last> was in it, or is still to
    // come, and then `scan`, the menu guard's, is left to read it as the ack's: a 0x6B there is not the menu's answer.
    bool hear(const std::uint8_t* data, std::size_t n, N8MenuGuard::Scan& scan) {
        for (std::size_t i = 0; i < n; ++i) {
            if (sawFrame_ && data[i] < 0x80) {
                sawFrame_  = false;
                scan.state = i + 1 < n ? 0 : 2;
                return true;
            }
            sawFrame_ = data[i] == N8ReliableSender::FRAME;
        }
        return false;
    }

private:
    std::int64_t untilNs_  = 0;
    bool         sawFrame_ = false;  // the last byte heard was an ack's F5
};

}  // namespace rp
