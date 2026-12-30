// The N8 box's cart link (pico/n8-host/BoxCartLink.cpp and CartVolume.cpp, docs/modular-graph-phase-e3-design.md
// sections 5 and 8, and docs/pico-box-framed-link-design.md section 5):
//
// - The cart link: its ring, its refusals (no game running, full), its batching into writes of up to 192 bytes, the
//   note-offs it is handed, the expansion volume at every connect and on a change, and the books that tell the
//   node's own note-offs from what the plan was handed.
// - The framed link and the menu guard, against FakeN8 and the ROM's link rules: probed at a connect, framed for a ROM
//   that answers and raw for one that does not, through losses, resets and failed writes, allocating nothing.

#include <catch2/catch_test_macros.hpp>

#include <array>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <iterator>
#include <memory>
#include <optional>
#include <string>
#include <vector>

#include "BlockDriver.hpp"
#include "BoxCartLink.hpp"
#include "FakeN8.hpp"
#include "LinkRomModel.hpp"
#include "BoxStats.hpp"
#include "BuiltInPlan.hpp"
#include "CartVolume.hpp"
#include "DeviceHost.hpp"
#include "DeviceModeEntries.hpp"
#include "DeviceTestSupport.hpp"
#include "MidiStaging.hpp"
#include "PlanNodes.hpp"
#include "graph/CountingAllocator.hpp"
#include "graph/NodeRegistry.hpp"
#include "graph/PlanExport.hpp"
#include "graph/PlanLoader.hpp"
#include "n8/CartLink.hpp"
#include "n8/Edio.hpp"
#include "script/MqjsHost.hpp"
#include "transport/N8MenuGuard.hpp"
#include "transport/N8ReliableLink.hpp"
#include "BoxRig.hpp"

using namespace box_rig;

namespace {

// What the box's cart link wrote, as a Writer's fake FIFO and register take it.
struct FifoLog {
    std::vector<Bytes>         writes;
    std::vector<std::uint32_t> messages, firstUs;
    std::vector<int>           volumes;
    bool                       fifoFails = false, volumeFails = false;

    static bool fifo(void* ctx, const std::uint8_t* d, std::size_t n, std::uint32_t m, std::uint32_t first) {
        auto& self = *static_cast<FifoLog*>(ctx);
        self.writes.emplace_back(d, d + n);
        self.messages.push_back(m);
        self.firstUs.push_back(first);
        return !self.fifoFails;
    }
    std::vector<bool>          again;  // each volume write's retry flag
    static bool volume(void* ctx, int value, bool retry) {
        auto& self = *static_cast<FifoLog*>(ctx);
        self.volumes.push_back(value);
        self.again.push_back(retry);
        return !self.volumeFails;
    }
    rp::box::BoxCartLink::Writer writer() { return {this, &fifo, &volume}; }
    Bytes stream() const {
        Bytes all;
        for (const Bytes& w : writes) all.insert(all.end(), w.begin(), w.end());
        return all;
    }
};

// When each message arrived: frame f arrived at 1000 + f us, and the plan's own at `now`.
struct LinkClock {
    std::uint32_t        now = 777;
    static std::uint32_t nowFn(void* ctx) { return static_cast<LinkClock*>(ctx)->now; }
    static bool          arrival(void*, std::uint32_t frame, const std::uint8_t*, std::size_t, std::uint32_t* us) {
        if (frame == 0xFFFF) return false;
        *us = 1000 + frame;
        return true;
    }
    rp::box::BoxCartLink::Clock clock() { return {this, &nowFn, &arrival}; }
};

struct Link {
    std::unique_ptr<rp::box::BoxCartLink::Storage> ring = std::make_unique<rp::box::BoxCartLink::Storage>();
    rp::box::BoxCartLink                           link{*ring};
    LinkClock                                      clock;
    FifoLog                                        log;
    Link() { link.setClock(clock.clock()); }
    bool push(std::uint32_t frame, const Bytes& b) { return link.push(frame, b.data(), b.size(), false, 48000.0); }
};

Bytes note(std::uint8_t status, std::uint8_t key, std::uint8_t velocity) { return {status, key, velocity}; }

}  // namespace

TEST_CASE("the box's cart link refuses while no game runs, batches up to 192 bytes, and splits only a long message",
          "[device-mode][box]") {
    Link l;
    SECTION("no game running") {
        CHECK_FALSE(l.push(0, note(0x90, 60, 100)));
        CHECK(l.link.counts().notReady == 1);
        CHECK(l.link.counts().received == 1);
        CHECK(l.link.dropped() == 1);
        l.link.drain(l.log.writer(), 0);
        CHECK(l.log.writes.empty());
    }
    SECTION("whole messages back to back, 192 bytes a write") {
        l.link.setConnected(true);
        Bytes in;
        for (std::uint32_t i = 0; i < 100; ++i) {
            const Bytes m = note(0x90, static_cast<std::uint8_t>(i), 64);
            REQUIRE(l.push(i, m));
            in.insert(in.end(), m.begin(), m.end());
        }
        l.link.drain(l.log.writer(), 0);
        REQUIRE(l.log.writes.size() == 2);
        CHECK(l.log.writes[0].size() == 192);
        CHECK(l.log.messages == std::vector<std::uint32_t>{64, 36});
        CHECK(l.log.firstUs == std::vector<std::uint32_t>{1000, 1064});  // each write's first message's arrival
        CHECK(l.log.stream() == in);
        CHECK(l.link.counts().forwarded == 100);
        CHECK(l.link.counts().writes == 2);
        CHECK(l.link.counts().maxBatch == 64);
        CHECK(l.link.queued() == 0);
    }
    SECTION("a message that does not fit waits for the next write, whole") {
        l.link.setConnected(true);
        REQUIRE(l.push(0, {0xC0, 0x05}));
        for (std::uint32_t i = 1; i <= 64; ++i) REQUIRE(l.push(i, note(0x90, 60, 64)));
        l.link.drain(l.log.writer(), 0);
        REQUIRE(l.log.writes.size() == 2);
        CHECK(l.log.writes[0].size() == 2 + 63 * 3);
        CHECK(l.log.writes[1].size() == 3);
    }
    SECTION("a SysEx longer than a write is split, and counted in the write that carries its end") {
        l.link.setConnected(true);
        Bytes sysex(300, 0x21);
        sysex.front() = 0xF0;
        sysex.back() = 0xF7;
        Bytes in = note(0x90, 60, 64);
        in.insert(in.end(), sysex.begin(), sysex.end());
        const Bytes after = note(0x80, 60, 0);
        in.insert(in.end(), after.begin(), after.end());
        REQUIRE(l.push(1, note(0x90, 60, 64)));
        REQUIRE(l.push(2, sysex));
        REQUIRE(l.push(3, after));
        l.link.drain(l.log.writer(), 0);
        REQUIRE(l.log.writes.size() == 2);
        CHECK(l.log.writes[0].size() == 192);
        CHECK(l.log.writes[1].size() == 300 - 189 + 3);
        CHECK(l.log.messages == std::vector<std::uint32_t>{1, 2});
        CHECK(l.log.firstUs == std::vector<std::uint32_t>{1001, 1002});  // the second starts inside the SysEx
        CHECK(l.log.stream() == in);
        CHECK(l.link.counts().sysex == 1);
        CHECK(l.link.counts().forwarded == 3);
    }
    SECTION("a failed write counts what it carried as failed") {
        l.link.setConnected(true);
        REQUIRE(l.push(0, note(0x90, 60, 64)));
        REQUIRE(l.push(1, note(0x80, 60, 0)));
        l.log.fifoFails = true;
        l.link.drain(l.log.writer(), 0);
        CHECK(l.link.counts().failed == 2);
        CHECK(l.link.counts().forwarded == 0);
        CHECK(l.link.queued() == 0);
    }
    SECTION("a full ring refuses, counted, and a disconnect drops what is queued") {
        l.link.setConnected(true);
        for (std::uint32_t i = 0; i < rp::box::BoxCartLink::kMessages; ++i) REQUIRE(l.push(i, {0xF8}));
        CHECK_FALSE(l.push(0, {0xF8}));
        CHECK(l.link.counts().full == 1);
        l.link.setConnected(false);
        CHECK(l.link.queued() == 0);
        CHECK(l.link.counts().notReady == rp::box::BoxCartLink::kMessages);
        l.link.setConnected(true);
        Bytes big(rp::box::BoxCartLink::kBytes / 2, 0x10);
        big.front() = 0xF0;
        big.back() = 0xF7;
        CHECK(l.push(0, big));
        CHECK(l.push(0, big));
        CHECK_FALSE(l.push(0, {0xF8}));  // the bytes are full
        CHECK(l.link.counts().full == 2);
    }
}

TEST_CASE("the box's cart link writes the expansion volume at every connect and on a change, and queues released "
          "note-offs",
          "[device-mode][box]") {
    Link l;
    SECTION("the volume") {
        l.link.setConnected(true);
        l.link.drain(l.log.writer(), 0);
        CHECK(l.log.volumes.empty());  // -1: the register is the cart's
        l.link.setExpansionVolume(128);
        l.link.drain(l.log.writer(), 0);
        l.link.setExpansionVolume(128);
        l.link.drain(l.log.writer(), 0);
        CHECK(l.log.volumes == std::vector<int>{128});
        l.link.setExpansionVolume(300);
        l.link.drain(l.log.writer(), 0);
        CHECK(l.log.volumes == std::vector<int>{128, 255});
        l.link.setConnected(false);
        l.link.setExpansionVolume(64);
        l.link.drain(l.log.writer(), 0);
        CHECK(l.log.volumes.size() == 2);  // not while no game runs
        l.link.setConnected(true);
        l.link.drain(l.log.writer(), 0);
        CHECK(l.log.volumes == std::vector<int>{128, 255, 64});
        l.link.setConnected(false);
        l.link.setConnected(true);  // a fresh game: the N8 OS's register again, so the value again
        l.log.volumeFails = true;
        l.link.drain(l.log.writer(), 10'000);
        l.link.drain(l.log.writer(), 10'500);
        CHECK(l.log.volumes.size() == 4);  // a failed write waits a second
        l.log.volumeFails = false;
        l.link.drain(l.log.writer(), 11'000);
        l.link.drain(l.log.writer(), 11'001);
        CHECK(l.log.volumes == std::vector<int>{128, 255, 64, 64, 64});
        CHECK(l.log.again == std::vector<bool>{false, false, false, false, true});  // the last a retry
    }
    SECTION("the last holder's release leaves the register to the cart") {
        l.link.acquire();
        l.link.acquire();
        l.link.setExpansionVolume(140);
        l.link.release();
        CHECK(l.link.expansionVolume() == 140);
        l.link.release();
        CHECK(l.link.expansionVolume() == -1);
        CHECK(l.link.holders() == 0);
        l.link.setConnected(true);
        l.link.drain(l.log.writer(), 0);
        CHECK(l.log.volumes.empty());
    }
    SECTION("released notes are note-offs behind what was pushed") {
        rp::n8::CartNotes notes;
        notes.set(0 * 128 + 60);
        notes.set(3 * 128 + 64);
        l.link.releaseNotes(notes);
        CHECK(l.link.counts().notReady == 2);  // no game running: dropped
        l.link.setConnected(true);
        REQUIRE(l.push(0, note(0x91, 10, 20)));
        l.link.releaseNotes(notes);
        l.link.drain(l.log.writer(), 0);
        CHECK(l.log.stream() == Bytes{0x91, 10, 20, 0x80, 60, 0, 0x83, 64, 0});
        CHECK(l.log.firstUs == std::vector<std::uint32_t>{1000});
        CHECK(l.link.counts().released == 2);
        CHECK(l.link.counts().received == 1);  // a release is no push
    }
}

TEST_CASE("the box's cart link tells the node's own note-offs from what the plan was handed", "[device-mode][box]") {
    Link l;
    l.link.setConnected(true);
    REQUIRE(l.push(0, note(0x90, 60, 100)));
    REQUIRE(l.push(0, note(0x90, 62, 100)));
    REQUIRE(l.push(0, note(0x80, 62, 0)));
    l.link.drain(l.log.writer(), 0);
    l.link.setConnected(false);
    CHECK_FALSE(l.push(0, note(0x80, 60, 0)));  // refused while 60 sounds: rp.n8.nes now owes it
    CHECK_FALSE(l.push(0, note(0x90, 64, 0)));  // a note-off (velocity 0) for a note not sounding: owed nothing
    l.link.setConnected(true);
    REQUIRE(l.push(0, note(0x80, 60, 0)));  // the node's payment, at the next connected block
    CHECK(l.link.counts().made == 1);
    REQUIRE(l.push(5, note(0x80, 60, 0)));  // the player's own release, later: handed, not made
    CHECK(l.link.counts().made == 1);
    CHECK(l.link.counts().received == 7);
    CHECK(l.link.counts().notReady == 2);
}

namespace {

// A cart's USB end for the volume's write and read-back alone: memWR is fire-and-forget (the port taking its bytes is
// the write), and memRD's reply is `reads` bytes of `value`.
struct VolumePort final : rp::n8::Transport {
    bool               takes = true;    // false: the port takes nothing, the write fails at the transport
    bool               answers = true;  // false: the read-back never comes
    std::uint8_t       value = 128;
    std::vector<Bytes> written;
    std::size_t        write(const std::uint8_t* d, std::size_t n) override {
        if (!takes) return 0;
        written.emplace_back(d, d + n);
        return n;
    }
    std::size_t read(std::uint8_t* b, std::size_t n, std::uint32_t) override {
        if (!answers) return 0;
        for (std::size_t i = 0; i < n; ++i) b[i] = value;
        return n;
    }
    void flushInput() override {}
};

}  // namespace

TEST_CASE("the box's volume write: done whatever it reads back, tried again only when the transport failed, each "
          "outcome said once",
          "[device-mode][box]") {
    VolumePort    port;
    rp::n8::Edio  edio(port);
    gLines.clear();
    SECTION("written, and it reads back what was written") {
        CHECK(rp::box::writeExpansionVolume(edio, 128, false, &collect));
        CHECK_FALSE(port.written.empty());
        CHECK(gLines == std::vector<std::string>{"[n8-host] cart link: expansion volume 128 written (reads back 128)"});
    }
    SECTION("written, and it reads back another value: done, not retried") {
        port.value = 129;
        CHECK(rp::box::writeExpansionVolume(edio, 128, false, &collect));
        CHECK(gLines ==
              std::vector<std::string>{"[n8-host] cart link: expansion volume 128 written, but reads back 129"});
    }
    SECTION("written, and no read-back comes: done") {
        port.answers = false;
        CHECK(rp::box::writeExpansionVolume(edio, 128, false, &collect));
        CHECK(gLines == std::vector<std::string>{"[n8-host] cart link: expansion volume 128 written (no read-back)"});
    }
    SECTION("the transport failed the write: false, said on the first try and not on a retry") {
        port.takes = false;
        CHECK_FALSE(rp::box::writeExpansionVolume(edio, 128, false, &collect));
        CHECK_FALSE(rp::box::writeExpansionVolume(edio, 128, true, &collect));
        // No "FAILED": the gate's boot legs fail on that word (loop.sh --fail), and a transient write is retried.
        CHECK(gLines ==
              std::vector<std::string>{
                  "[n8-host] cart link: expansion volume 128: write did not go through, trying again each second"});
    }
}

TEST_CASE("the reliable link's sender allocates nothing, as the box runs it: made, a full window, its re-sends and a "
          "re-sync",
          "[device-mode][box][n8-wire]") {
    using rp::N8ReliableSender;
    // The box's transport keeps what goes out in storage of its own and marks each frame sent as it leaves: an emitter
    // of five references, past the two a libstdc++ std::function holds without allocating (other standard libraries
    // differ).
    std::optional<N8ReliableSender> s;
    std::array<std::uint8_t, 4096>  wire{};
    std::size_t                     wireLen = 0;
    int                             framesOut = 0;
    std::int64_t                    now = 1'000'000'000;
    const auto emit = [&](const std::uint8_t* d, std::size_t n, int seq) {
        for (std::size_t i = 0; i < n && wireLen < wire.size(); ++i) wire[wireLen++] = d[i];
        if (seq >= 0) {
            ++framesOut;
            s->onSent(seq, now);
        }
    };
    N8ReliableSender::Timing t;
    t.resendDelayNs = 0;

    rp::test::beginCountingAllocations();
    s.emplace(t);  // made where the box makes it: inside a pass
    for (int i = 0; i < 48; ++i) {
        const std::uint8_t on[3] = {0x90, static_cast<std::uint8_t>(36 + i), 100};
        s->send(on, 3, emit);
    }
    const std::size_t full = s->outstanding();
    now += 100'000'000;  // nothing heard for the timeout: the whole window again
    s->poll(now, emit);
    const std::uint8_t ack[3] = {0xF5, 10, 20};  // ten arrived, and the ROM read 20: from 10 again, at once
    s->onBackChannel(ack, 3, now);
    const std::size_t beforeResend = wireLen;
    s->poll(now, emit);
    const std::uint8_t sysex[5] = {0xF0, 0x7D, 0x42, 0x02, 0xF7};
    s->sendMessage(sysex, 5, emit);
    for (int i = 0; i < 10; ++i) {  // 39 out: the 49th outstanding frame gives the window up and re-syncs
        const std::uint8_t off[3] = {0x80, 60, 0};
        s->send(off, 3, emit);
    }
    const auto counted = rp::test::endCountingAllocations();

    CHECK(counted.allocations == 0);
    CHECK(counted.frees == 0);
    CHECK(full == 48);
    CHECK(s->resends() == 2);
    CHECK(s->framesResent() == 48 + 38);
    CHECK(s->framesSent() == 59);
    CHECK(framesOut == 59 + 48 + 38);
    CHECK(s->outstanding() == 1);
    // The re-sync, F4 <3A>, ahead of the last frame (six bytes: F5 3A 80 3C 00 <sum>).
    REQUIRE(wireLen >= 8);
    CHECK(wire[wireLen - 8] == N8ReliableSender::SYNC);
    CHECK(wire[wireLen - 7] == 0x3A);
    // The ring kept its frames where they were written: the ack of ten re-sent from the eleventh, whose frame leads
    // what the second poll wrote.
    REQUIRE(wireLen > beforeResend + 1);
    CHECK(wire[beforeResend] == 0xF5);
    CHECK(wire[beforeResend + 1] == 10);
    // and the eleventh note-on's own bytes, with the sum over the seq and the message.
    CHECK((wire[beforeResend + 2] == 0x90 && wire[beforeResend + 3] == 46 && wire[beforeResend + 4] == 100));
    CHECK(wire[beforeResend + 5] == ((10 + 0x90 + 46 + 100) & 0x7F));
}

namespace {

// ---- the cart link's framed link and menu guard (docs/pico-box-framed-link-design.md section 5, item 4) ------------

using rp::n8::test::cat;

const Bytes kProbeBytes(std::begin(rp::N8MenuGuard::kProbe), std::end(rp::N8MenuGuard::kProbe));

// A FIFO write as FakeN8's log records it, and its FIFO writes in order.
std::string fifoEntry(const Bytes& bytes) { return "fifo:" + retroplug::test::hex(bytes.data(), bytes.size()); }

std::vector<std::string> fifoWrites(retroplug::test::FakeN8& dev) {
    std::lock_guard<std::mutex> l(dev.mu);
    std::vector<std::string>    out;
    for (const std::string& e : dev.log)
        if (e.rfind("fifo:", 0) == 0) out.push_back(e);
    return out;
}

// The box's link over FakeN8 (packages/n8/native/test/FakeN8.hpp, the cart model the desktop's guard is tested on),
// through the Writer the box gives it: a FIFO write is Edio's fifoWR over a FakeN8Port, the back-channel is that
// port's input read without waiting, as the box's read(..., 0) is, and the link's clock is the case's own, so the
// guard's 100 ms, 250 ms and 1 s pass as a case moves it. FakeN8 answers at once (its delays stay 0: they would run on
// the wall clock), so no case sleeps. A game runs from the start (FakeN8 starts at its menu otherwise).
struct CartRig {
    retroplug::test::FakeN8                        dev;
    std::unique_ptr<retroplug::test::FakeN8Port>   port = std::make_unique<retroplug::test::FakeN8Port>(dev);
    rp::n8::Edio                                   edio{*port};
    std::unique_ptr<rp::box::BoxCartLink::Storage> ring = std::make_unique<rp::box::BoxCartLink::Storage>();
    rp::box::BoxCartLink                           link{*ring};
    std::uint64_t                                  us = 1'000'000;  // never 0, which the guard reads as "no probe"

    static std::uint32_t now(void* ctx) { return static_cast<std::uint32_t>(static_cast<CartRig*>(ctx)->us); }
    static std::uint64_t monotonic(void* ctx) { return static_cast<CartRig*>(ctx)->us; }
    static bool          fifo(void* ctx, const std::uint8_t* d, std::size_t n, std::uint32_t, std::uint32_t) {
        return static_cast<CartRig*>(ctx)->edio.fifoWR(d, n).ok();
    }
    static std::size_t read(void* ctx, std::uint8_t* d, std::size_t n) {
        return static_cast<CartRig*>(ctx)->port->read(d, n, 0);
    }

    CartRig() {
        dev.menu = false;
        link.setClock({this, &now, nullptr, &monotonic});
    }
    rp::box::BoxCartLink::Writer writer() { return {this, &fifo, nullptr, &read}; }
    bool push(const Bytes& m) { return link.push(0, m.data(), m.size(), false, 48000.0); }
    // One pass's drain, `ms` after the last.
    void drain(std::uint64_t ms = 1) {
        us += ms * 1000;
        link.drain(writer(), static_cast<std::uint32_t>(us / 1000));
    }
};

// A cart whose back-channel the case writes itself, for what FakeN8 never says on its own (an ack cut in two), and
// which takes every FIFO write.
struct ScriptedRig {
    std::vector<Bytes>                             writes;
    bool                                           failNext = false;  // the next FIFO write fails (and is logged)
    Bytes                                          back;  // what the cart has said and the link has not read
    std::unique_ptr<rp::box::BoxCartLink::Storage> ring = std::make_unique<rp::box::BoxCartLink::Storage>();
    rp::box::BoxCartLink                           link{*ring};
    std::uint64_t                                  us = 1'000'000;

    static std::uint32_t now(void* ctx) { return static_cast<std::uint32_t>(static_cast<ScriptedRig*>(ctx)->us); }
    static std::uint64_t monotonic(void* ctx) { return static_cast<ScriptedRig*>(ctx)->us; }
    static bool          fifo(void* ctx, const std::uint8_t* d, std::size_t n, std::uint32_t, std::uint32_t) {
        static_cast<ScriptedRig*>(ctx)->writes.emplace_back(d, d + n);
        auto& self = *static_cast<ScriptedRig*>(ctx);
        if (self.failNext) {
            self.failNext = false;
            return false;
        }
        return true;
    }
    static std::size_t read(void* ctx, std::uint8_t* d, std::size_t n) {
        auto&             self = *static_cast<ScriptedRig*>(ctx);
        const std::size_t k = n < self.back.size() ? n : self.back.size();
        for (std::size_t i = 0; i < k; ++i) d[i] = self.back[i];
        self.back.erase(self.back.begin(), self.back.begin() + static_cast<std::ptrdiff_t>(k));
        return k;
    }

    ScriptedRig() { link.setClock({this, &now, nullptr, &monotonic}); }
    rp::box::BoxCartLink::Writer writer() { return {this, &fifo, nullptr, &read}; }
    bool push(const Bytes& m) { return link.push(0, m.data(), m.size(), false, 48000.0); }
    void drain(std::uint64_t ms = 1) {
        us += ms * 1000;
        link.drain(writer(), static_cast<std::uint32_t>(us / 1000));
    }
    // Connected, and the probe's sync answered as BlipToaster answers it.
    void connectFramed() {
        link.setConnected(true);
        drain();
        back = {0xF5, 0x00, 0x7F};
        drain();
    }
};

// BlipToaster's end of the link as the link's ROM model plays it (LinkRomModel.hpp: the rules the sender's own soak is
// held to), behind a wire that loses bytes as an NTSC console's DMC fetch does, in bursts of 1 to 3, once `lossy`:
// FakeN8 models intact traffic only. Its FIFO runs empty after each write, so it acks then, when anything changed.
// The losses come from a fixed LCG (N8Link::setTestLossPermille's), not a <random> distribution, whose draws differ
// between standard libraries: the same bytes are lost on every platform, so a failure reproduces anywhere.
struct LossyRig {
    rp::n8::test::RomModel                         rom;
    std::uint32_t                                  rng = 0x2545F491u;
    bool                                           lossy = false;
    bool                                           failNext = false;  // the next FIFO write delivers nothing and fails
    int                                            lost = 0;
    Bytes                                          back;
    std::vector<Bytes>                             writes;  // every FIFO write the box made, failed or not
    std::unique_ptr<rp::box::BoxCartLink::Storage> ring = std::make_unique<rp::box::BoxCartLink::Storage>();
    rp::box::BoxCartLink                           link{*ring};
    std::uint64_t                                  us = 1'000'000;

    static std::uint32_t now(void* ctx) { return static_cast<std::uint32_t>(static_cast<LossyRig*>(ctx)->us); }
    static std::uint64_t monotonic(void* ctx) { return static_cast<LossyRig*>(ctx)->us; }
    std::uint32_t        draw() {
        rng = rng * 1664525u + 1013904223u;
        return rng >> 8;
    }
    static bool          fifo(void* ctx, const std::uint8_t* d, std::size_t n, std::uint32_t, std::uint32_t) {
        auto& self = *static_cast<LossyRig*>(ctx);
        self.writes.emplace_back(d, d + n);
        if (self.failNext) {
            self.failNext = false;
            return false;
        }
        for (std::size_t i = 0; i < n; ++i) {
            if (self.lossy && self.draw() % 1000 < 15) {
                const int k = 1 + static_cast<int>(self.draw() % 3);
                self.lost += k;
                i += static_cast<std::size_t>(k) - 1;
                continue;
            }
            self.rom.byte(d[i]);
        }
        Bytes ack;
        if (self.rom.ack(ack)) self.back.insert(self.back.end(), ack.begin(), ack.end());
        return true;
    }
    static std::size_t read(void* ctx, std::uint8_t* d, std::size_t n) {
        auto&             self = *static_cast<LossyRig*>(ctx);
        const std::size_t k = n < self.back.size() ? n : self.back.size();
        for (std::size_t i = 0; i < k; ++i) d[i] = self.back[i];
        self.back.erase(self.back.begin(), self.back.begin() + static_cast<std::ptrdiff_t>(k));
        return k;
    }

    LossyRig() { link.setClock({this, &now, nullptr, &monotonic}); }
    rp::box::BoxCartLink::Writer writer() { return {this, &fifo, nullptr, &read}; }
    bool push(const Bytes& m) { return link.push(0, m.data(), m.size(), false, 48000.0); }
    void drain(std::uint64_t ms = 1) {
        us += ms * 1000;
        link.drain(writer(), static_cast<std::uint32_t>(us / 1000));
    }
};

// The device-mode link's 64-bit clock: the box's fake clock, as main.cpp hands its link time_us_64.
std::uint64_t boxNow64(void* ctx) { return static_cast<Box*>(ctx)->clock.us; }

// What the cart says on the device-mode link's back-channel, for its next drain to read.
void say(BoxRecord& r, std::initializer_list<std::uint8_t> bytes) {
    for (const std::uint8_t b : bytes) r.back[r.backCount++] = b;
}

}  // namespace

TEST_CASE("the box's link probe at a connect: framed for BlipToaster, raw for a ROM without the link",
          "[device-mode][box][box-link]") {
    CartRig     r;
    const Bytes on = note(0x90, 60, 100);
    SECTION("BlipToaster acknowledges the sync: framed, and the message goes out as a frame") {
        r.dev.linkRom = true;
        r.link.setConnected(true);
        r.drain();
        CHECK(r.link.framed());
        REQUIRE(r.push(on));
        r.drain();
        CHECK(r.dev.applied == std::vector<Bytes>{on});
        CHECK(fifoWrites(r.dev) ==
              std::vector<std::string>{fifoEntry({0xF4, 0x00}), fifoEntry(cat({{0xF4, 0x00}, frame(0, on)}))});
        CHECK(r.link.counts().forwarded == 1);
    }
    SECTION("a ROM without the link says nothing: raw after 100 ms, the message waiting in the ring until then") {
        r.link.setConnected(true);
        r.drain();  // the sync
        REQUIRE(r.push(on));
        r.drain(98);
        CHECK(r.link.queued() == 1);
        CHECK_FALSE(r.link.framed());
        r.drain(1);  // 99 ms
        CHECK(r.link.queued() == 1);
        r.drain(1);  // 100 ms: raw, the guard's first probe ahead of the message
        CHECK(r.link.queued() == 0);
        CHECK_FALSE(r.link.framed());
        CHECK(fifoWrites(r.dev) ==
              std::vector<std::string>{fifoEntry({0xF4, 0x00}), fifoEntry(cat({kProbeBytes, on}))});
    }
    SECTION("a link the box may not probe (N8_BOX_LINK=0) streams raw at once, guarded") {
        r.dev.linkRom = true;
        r.link.setLinkAllowed(false);
        r.link.setConnected(true);
        REQUIRE(r.push(on));
        r.drain();
        CHECK_FALSE(r.link.framed());
        CHECK(fifoWrites(r.dev) == std::vector<std::string>{fifoEntry(cat({kProbeBytes, on}))});
        CHECK(r.dev.syncs == 0);
    }
}

TEST_CASE("the box's link adds no pass of delay: a message pushed in a pass goes out in that pass's drain",
          "[device-mode][box][box-link]") {
    CartRig r;
    SECTION("framed") {
        r.dev.linkRom = true;
        r.link.setConnected(true);
        r.drain();
        REQUIRE(r.link.framed());
        for (std::uint8_t i = 0; i < 10; ++i) {
            REQUIRE(r.push(note(0x90, static_cast<std::uint8_t>(60 + i), 100)));
            r.drain();
            CHECK(r.dev.applied.size() == i + 1u);
            CHECK(r.link.counts().forwarded == i + 1u);
        }
        CHECK(r.link.outstanding() <= 1);  // the last frame's ack is read at the next drain
    }
    SECTION("raw") {
        r.link.setConnected(true);
        r.drain();
        r.drain(100);  // raw, and the guard's first probe
        REQUIRE_FALSE(r.link.framed());
        for (std::uint8_t i = 0; i < 10; ++i) {
            const Bytes on = note(0x90, static_cast<std::uint8_t>(60 + i), 100);
            REQUIRE(r.push(on));
            r.drain();
            CHECK(fifoWrites(r.dev).back() == fifoEntry(on));
            CHECK(r.link.counts().forwarded == i + 1u);
        }
    }
}

TEST_CASE("the box's framed link frames no more than its window in one drain, and the rest goes out once acks come",
          "[device-mode][box][box-link]") {
    // A backlog in one pass (the ring after a guard hold, a block after the loop was held): framed to empty, its 49th
    // frame would make the sender give its window up and re-sync, and a frame lost before that would be gone for good.
    CartRig r;
    r.dev.linkRom = true;
    r.link.setConnected(true);
    r.drain();
    REQUIRE(r.link.framed());
    REQUIRE(r.dev.syncs == 1);  // the connect's probe
    std::vector<Bytes> sent;
    for (std::uint8_t i = 0; i < 100; ++i) {
        sent.push_back(note(0x90, i, 100));
        REQUIRE(r.push(sent.back()));
    }
    r.drain();
    CHECK(r.link.outstanding() == rp::N8ReliableSender::kWindow - 1);
    CHECK(r.link.queued() == 100 - (rp::N8ReliableSender::kWindow - 1));
    CHECK(r.dev.syncs == 2);  // and the sender's own, before its first frame: no give-up's re-sync
    for (int k = 0; k < 4 && r.link.queued() != 0; ++k) r.drain();  // each reads the acks, then frames more
    r.drain();                                                        // the last acks
    CHECK(r.link.queued() == 0);
    CHECK(r.link.outstanding() == 0);
    CHECK(r.dev.syncs == 2);
    CHECK(r.dev.applied == sent);
    CHECK(r.link.counts().forwarded == 100);
}

TEST_CASE("the box's framed link through a wire that loses bytes: every message arrives once, in order",
          "[device-mode][box][box-link]") {
    LossyRig r;
    r.link.setConnected(true);
    r.drain();
    REQUIRE(r.link.framed());
    r.lossy = true;
    // 2000 messages (notes, CCs, the odd SysEx), three a sequencer step, four 1 ms passes a step.
    std::vector<Bytes> sent;
    for (int i = 0; i < 2000; ++i) {
        Bytes m;
        switch (i % 7) {
            case 3: m = {0xB1, std::uint8_t(i & 0x7F), std::uint8_t((i * 3) & 0x7F)}; break;
            case 6: m = {0xF0, 0x7D, 0x42, 0x02, 0xF7}; break;
            default: m = note(std::uint8_t(0x90 | (i % 4)), std::uint8_t(36 + i % 40), 100); break;
        }
        sent.push_back(m);
        REQUIRE(r.push(m));
        if (i % 3 == 2)
            for (int k = 0; k < 4; ++k) r.drain();
    }
    for (int k = 0; k < 4000 && (r.link.queued() != 0 || r.link.outstanding() != 0); ++k) r.drain();
    CHECK(r.link.queued() == 0);
    CHECK(r.link.outstanding() == 0);
    CHECK(r.lost > 0);                         // the wire really did lose bytes
    CHECK(r.link.counts().resends > 0);        // and the link repaired them
    CHECK(r.link.counts().resent >= r.link.counts().resends);
    CHECK(r.link.framed());                    // without giving the link up
    REQUIRE(r.rom.applied.size() == sent.size());  // none lost, none applied twice
    CHECK(r.rom.applied == sent);                  // and in order
}

TEST_CASE("a console RESET on the box's framed link: nothing but the guard's probes after the stall, and the menu's "
          "answer drops the ring and the window",
          "[device-mode][box][box-link]") {
    CartRig r;
    r.dev.linkRom = true;
    r.link.setConnected(true);
    r.drain();
    REQUIRE(r.link.framed());
    const Bytes a = note(0x90, 60, 100), b = note(0x90, 62, 100), c = note(0x90, 64, 100);
    REQUIRE(r.push(a));
    r.drain();
    REQUIRE(r.dev.applied.size() == 1);
    // The RESET: the menu, which acknowledges nothing, and whose booting OS answers '*t' with nothing useful at first.
    r.dev.testReply = 0x00;
    r.dev.resetToMenu();
    REQUIRE(r.push(b));
    r.drain();  // b's frame, which the menu reads and skips (no 0x2A in it)
    const std::size_t atStall = fifoWrites(r.dev).size();
    r.drain(100);  // 100 ms: the window has stopped moving: held, and the menu asked
    CHECK(r.link.connected());
    REQUIRE(r.push(c));  // held in the ring, not written
    r.drain(500);
    r.dev.testReply = 'k';  // the OS is up
    r.drain(500);           // a second on: asked again
    r.drain();              // its 'k'
    CHECK(r.link.atMenu());
    CHECK_FALSE(r.link.connected());
    const std::vector<std::string> writes = fifoWrites(r.dev);
    CHECK(std::vector<std::string>(writes.begin() + static_cast<std::ptrdiff_t>(atStall), writes.end()) ==
          std::vector<std::string>{fifoEntry(kProbeBytes), fifoEntry(kProbeBytes)});
    CHECK(r.link.counts().notReady == 2);  // c from the ring, b from the window
    CHECK(r.link.queued() == 0);
    CHECK(r.link.outstanding() == 0);
    CHECK_FALSE(r.push(note(0x80, 60, 0)));  // at the menu: refused, counted
    CHECK(r.link.counts().notReady == 3);
    CHECK(r.dev.applied.size() == 1);
    CHECK_FALSE(r.dev.error40);
    CHECK(r.dev.menu);
}

TEST_CASE("a console RESET on the box's raw link is seen by the guard's probe, every 250 ms between writes",
          "[device-mode][box][box-link]") {
    CartRig r;
    r.link.setConnected(true);
    r.drain();
    r.drain(100);  // raw: the first probe, which the game ignores
    REQUIRE_FALSE(r.link.framed());
    std::uint64_t resetUs = 0;
    for (int i = 0; i < 20 && !r.link.atMenu(); ++i) {
        if (i == 2) {
            r.dev.resetToMenu();
            resetUs = r.us;
        }
        REQUIRE(r.push(note(0x90, static_cast<std::uint8_t>(60 + i), 100)));
        r.drain(50);
    }
    CHECK(r.link.atMenu());
    CHECK(r.us - resetUs <= static_cast<std::uint64_t>(rp::N8MenuGuard::kProbeNs / 1000) + 50'000);
    CHECK(r.dev.countExact(fifoEntry(kProbeBytes)) == 1);  // the first; the answered one rode with a message
    CHECK_FALSE(r.dev.error40);
    CHECK_FALSE(r.push(note(0x80, 60, 0)));
}

TEST_CASE("two stall probes the box's framed link hears nothing to are a game without the link: the link is probed "
          "again, and streams raw",
          "[device-mode][box][box-link]") {
    CartRig r;
    r.dev.linkRom = true;
    r.link.setConnected(true);
    r.drain();
    REQUIRE(r.link.framed());
    // The game stops answering, as one without the link does when a reset the guard never saw started it.
    r.dev.linkDeaf = true;
    REQUIRE(r.push(note(0x90, 60, 100)));
    r.drain();      // its frame, which nothing acknowledges
    r.drain(100);   // the stall: held, probed
    r.drain(1000);  // nothing heard: probed again
    REQUIRE(r.push(note(0x90, 62, 100)));  // held
    r.drain(1000);  // nothing again: the window and the ring go, and the link is probed again
    CHECK(r.link.counts().notReady == 2);
    r.drain();     // the sync, which nothing answers
    r.drain(100);  // raw, and the guard's first raw probe
    CHECK_FALSE(r.link.framed());
    const Bytes after = note(0x90, 64, 100);
    REQUIRE(r.push(after));
    r.drain();
    const std::vector<std::string> writes = fifoWrites(r.dev);
    REQUIRE(writes.size() >= 3);
    CHECK(std::vector<std::string>(writes.end() - 3, writes.end()) ==
          std::vector<std::string>{fifoEntry({0xF4, 0x00}), fifoEntry(kProbeBytes), fifoEntry(after)});
    CHECK(r.dev.countExact(fifoEntry({0xF4, 0x00})) == 2);  // the connect's probe and the second
    CHECK(r.dev.countExact(fifoEntry(kProbeBytes)) == 3);   // two stall probes and the raw link's first
    CHECK(r.link.counts().resends == 0);                    // a held stall re-sends nothing
    CHECK(r.link.counts().resent == 0);
}

TEST_CASE("the box's link is quiet for an Edio read only when nothing it is owed can land in the reply",
          "[device-mode][box][box-link]") {
    ScriptedRig r;
    SECTION("not while the connect's sync waits for its ack, nor while a guard probe awaits its answer") {
        r.link.setConnected(true);
        CHECK(r.link.quietForRead());  // nothing written yet
        r.drain();                     // the sync
        CHECK_FALSE(r.link.quietForRead());
        r.drain(100);                  // raw, and the guard's probe
        REQUIRE_FALSE(r.link.framed());
        REQUIRE(r.writes.back() == kProbeBytes);
        CHECK_FALSE(r.link.quietForRead());
        r.us += 99'000;
        CHECK_FALSE(r.link.quietForRead());
        r.us += 1'000;  // 100 ms: nothing answered, a game
        CHECK(r.link.quietForRead());
    }
    SECTION("not inside an ack") {
        r.connectFramed();
        REQUIRE(r.link.framed());
        CHECK(r.link.quietForRead());
        r.back = {0xF5, 0x00};
        r.drain();
        CHECK_FALSE(r.link.quietForRead());
        r.back = {0x7F};
        r.drain();
        CHECK(r.link.quietForRead());
    }
    SECTION("not with a fresh frame outstanding, until the cart has said nothing for 250 ms since it went") {
        r.connectFramed();
        REQUIRE(r.push(note(0x90, 60, 100)));
        r.drain();
        REQUIRE(r.link.outstanding() == 1);
        CHECK_FALSE(r.link.quietForRead());
        r.us += 249'000;
        CHECK_FALSE(r.link.quietForRead());
        r.us += 1'000;
        CHECK(r.link.quietForRead());
        r.back = {0xF5, 0x01, 0x00};
        r.drain();
        CHECK(r.link.outstanding() == 0);
        CHECK(r.link.quietForRead());
    }
}

TEST_CASE("a SysEx longer than a frame carries is dropped on the box's framed link, and counted",
          "[device-mode][box][box-link]") {
    CartRig r;
    r.dev.linkRom = true;
    r.link.setConnected(true);
    r.drain();
    REQUIRE(r.link.framed());
    Bytes big(45, 0x10);
    big.front() = 0xF0;
    big.back() = 0xF7;
    const Bytes on = note(0x90, 60, 100);
    REQUIRE(r.push(big));
    REQUIRE(r.push(on));
    r.drain();
    CHECK(r.link.counts().unframed == 1);
    CHECK(r.link.counts().forwarded == 1);
    CHECK(r.link.counts().sysex == 0);
    CHECK(r.dev.applied == std::vector<Bytes>{on});
}

TEST_CASE("the box's pass on the framed link: the connect's probe, a frame and its ack, allocating nothing",
          "[device-mode][box][box-link]") {
    auto box = std::make_unique<Box>();
    auto record = std::make_unique<BoxRecord>();
    record->clockCtx = box.get();
    record->now = &boxNow;
    record->arrival = &boxArrival;
    record->monotonicUs = &boxNow64;
    record->backChannel = true;
    void* link = rp_devtest_box_link_device_mode(record.get());
    box->load(link, &rp_devtest_box_acquired_device_mode, &rp_devtest_box_released_device_mode);
    auto drain = [&] { rp_devtest_box_drain_device_mode(static_cast<std::uint32_t>(box->clock.us / 1000)); };
    // A note for the game, on the UART's ring before the window (a ring that grows allocates), held back from the
    // passes until the link is framed.
    box->ringEnd = 0;
    box->arrive({0x90, 0x45, 0x7F});
    const std::uint32_t noteAt = static_cast<std::uint32_t>(box->clock.us);

    // The plan's first block prints its package listing (a string, once), so it runs before the count, with nothing
    // for the game yet (the note is held back and no game runs).
    REQUIRE(box->pass(1'000));
    rp::test::beginCountingAllocations();
    rp_devtest_box_connect_device_mode(true);
    const bool ranOne = box->pass(1'000);
    drain();                             // the connect's probe: F4 00
    say(*record, {0xF5, 0x00, 0x7F});    // BlipToaster's ack for it
    const bool ranTwo = box->pass(500);
    drain();                             // framed, and the volume at the connect
    box->ringEnd = SIZE_MAX;
    const bool ranThree = box->pass(500);
    drain();                             // the note, framed behind the sender's own sync
    say(*record, {0xF5, 0x01, 0x00});    // its ack
    const bool ranFour = box->pass(500);
    drain();
    const auto counted = rp::test::endCountingAllocations();

    CHECK(ranOne);
    CHECK(ranTwo);
    CHECK(ranThree);
    CHECK(ranFour);
    CHECK(counted.allocations == 0);
    CHECK(counted.frees == 0);
    const BoxCounts c = boxCounts();
    CHECK(c.framed);
    CHECK(writeLines(*record) == "0: f4 0\n1: f4 0 f5 0 90 45 7f 54\n");
    CHECK(record->writes[1].firstUs == noteAt);
    CHECK(record->volumeCount == 1);
    CHECK(record->volumes[0] == 128);
    CHECK(c.forwarded == 1);
    CHECK(c.resends == 0);
    CHECK(c.unframed == 0);
    CHECK(record->backCount == 0);
    unloadPlan(box->plan.plan());
}

TEST_CASE("a framed link the box disconnects and connects again is probed afresh, with a sender and a guard of its own",
          "[device-mode][box][box-link]") {
    CartRig r;
    r.dev.linkRom = true;
    r.link.setConnected(true);
    r.drain();
    REQUIRE(r.link.framed());
    REQUIRE(r.push(note(0x90, 60, 100)));
    r.drain();
    REQUIRE(r.link.outstanding() == 1);
    REQUIRE(r.dev.syncs == 2);  // the connect's probe and the sender's own
    r.link.setConnected(false);
    CHECK_FALSE(r.link.framed());
    CHECK(r.link.outstanding() == 0);
    CHECK(r.link.counts().notReady == 1);  // the window's unacknowledged frame
    CHECK_FALSE(r.link.atMenu());
    r.link.setConnected(true);
    r.drain();
    CHECK(r.link.framed());
    CHECK(r.dev.countExact(fifoEntry({0xF4, 0x00})) == 2);  // the connect's probe, again
    REQUIRE(r.push(note(0x90, 64, 100)));
    r.drain();
    CHECK(r.dev.applied.size() == 2);
    CHECK(r.link.counts().notReady == 1);
}

TEST_CASE("the box's raw link probes no sooner than 250 ms after its last probe", "[device-mode][box][box-link]") {
    ScriptedRig r;
    r.link.setConnected(true);
    r.drain();
    r.drain(100);  // raw, and the guard's first probe
    REQUIRE_FALSE(r.link.framed());
    std::vector<std::uint64_t> probeAt;
    std::size_t                seen = r.writes.size();
    probeAt.push_back(r.us);  // the first probe went out in the drain above
    for (int i = 0; i < 100; ++i) {
        r.drain(10);
        for (; seen < r.writes.size(); ++seen)
            if (r.writes[seen] == kProbeBytes) probeAt.push_back(r.us);
    }
    REQUIRE(probeAt.size() >= 3);
    for (std::size_t i = 1; i < probeAt.size(); ++i) CHECK(probeAt[i] - probeAt[i - 1] >= 250'000);
    // Every one of those probes went out alone, and the counters say so apart from the writes that carry MIDI, so an
    // idle raw link is not a change the stats line prints.
    CHECK(r.link.counts().probeOnly == probeAt.size());
    CHECK(r.link.counts().forwarded == 0);
}

TEST_CASE("a failed framed write on the box's link: its frame is marked sent, re-sent once the cart shows it lost, and "
          "every message arrives in order",
          "[device-mode][box][box-link]") {
    LossyRig r;
    r.link.setConnected(true);
    r.drain();
    REQUIRE(r.link.framed());
    const Bytes a = note(0x90, 60, 100), b = note(0x90, 62, 100), c = note(0x90, 64, 100);
    REQUIRE(r.push(a));
    r.failNext = true;
    r.drain();
    CHECK(r.link.counts().failed == 1);
    // Written as far as the link is concerned, whether or not the write went through: a frame left unmarked would
    // never be re-sent, and the oldest-sent time the quiet rule reads would never come, wedging the stream behind it.
    CHECK(r.link.outstanding() == 1);
    CHECK(r.rom.applied.empty());
    REQUIRE(r.push(b));
    r.drain();  // b's frame, which the cart reads past a gap and answers with the frame it still wants
    REQUIRE(r.push(c));
    for (int k = 0; k < 400 && (r.link.queued() != 0 || r.link.outstanding() != 0); ++k) r.drain();
    CHECK(r.link.outstanding() == 0);
    CHECK(r.link.counts().resends >= 1);
    CHECK(r.link.counts().resent >= 1);
    CHECK(r.rom.applied == std::vector<Bytes>{a, b, c});
    CHECK(r.link.quietForRead());
}

TEST_CASE("a lone framed message whose write fails: the stall, the guard's probe, the cart's ack to it, the re-send, "
          "the message applied",
          "[device-mode][box][box-link]") {
    LossyRig r;
    r.link.setConnected(true);
    r.drain();
    REQUIRE(r.link.framed());
    const Bytes a = note(0x90, 60, 100);
    REQUIRE(r.push(a));
    r.failNext = true;
    r.drain();
    REQUIRE(r.link.counts().failed == 1);
    REQUIRE(r.link.outstanding() == 1);
    // Nothing more is pushed: the window's one frame is lost and nothing behind it tells the cart so. The link's own
    // timeout makes the stall, the guard asks the cart with its probe (the ROM drops the probe's bytes as unframed and
    // acknowledges the frame it still wants), and the ack has the frame sent again.
    const auto probes = [&] {
        int n = 0;
        for (const Bytes& w : r.writes) n += w == kProbeBytes ? 1 : 0;
        return n;
    };
    r.drain(99);
    CHECK(probes() == 0);
    CHECK(r.rom.applied.empty());
    for (int k = 0; k < 400 && r.link.outstanding() != 0; ++k) r.drain();
    CHECK(probes() == 1);
    CHECK(r.link.counts().resends >= 1);
    CHECK(r.link.outstanding() == 0);
    CHECK(r.rom.applied == std::vector<Bytes>{a});
    CHECK(r.link.quietForRead());
}

TEST_CASE("a late ack does not re-probe a raw link inside a split SysEx: the ring's bytes stay as they were",
          "[device-mode][box][box-link]") {
    ScriptedRig r;
    r.link.setConnected(true);
    r.drain();
    r.drain(100);  // no answer in the window: raw
    REQUIRE_FALSE(r.link.framed());
    Bytes sysex(300, 0x55);  // longer than one 192-byte write: split across two
    sysex.front() = 0xF0;
    sysex.back() = 0xF7;
    REQUIRE(r.push(sysex));
    r.failNext = true;
    r.drain();  // the first 192 bytes fail: the message is half taken from the ring
    REQUIRE(r.link.queued() == 1);
    r.back = {0xF5, 0x00, 0x7F};  // a late ack, heard before the rest of the message has gone
    const std::size_t before = r.writes.size();
    r.drain();
    // The raw link finishes the message first: the re-probe waits for the message's next write.
    CHECK(r.link.queued() == 0);
    REQUIRE(r.writes.size() == before + 1);
    CHECK(r.writes.back().size() == 108);
    CHECK((r.writes.back().back() == 0xF7 && r.writes.back().front() == 0x55));
    const Bytes a = note(0x90, 60, 100), b = note(0x90, 62, 100);
    REQUIRE(r.push(a));
    REQUIRE(r.push(b));
    r.drain();
    CHECK(r.writes.back() == Bytes({0x90, 60, 100, 0x90, 62, 100}));  // intact, and unframed: the ring was not skewed
    CHECK(r.link.queued() == 0);
    // Once the SysEx is finished a later ack does re-probe: the deferred probe was only held back, not dropped.
    const auto syncs = [&] {
        int n = 0;
        for (const Bytes& w : r.writes) n += w == Bytes{0xF4, 0x00} ? 1 : 0;
        return n;
    };
    REQUIRE(syncs() == 1);
    r.back = {0xF5, 0x00, 0x7F};
    r.drain();
    r.drain(100);  // the guard's probe has had its window
    r.drain();
    CHECK(syncs() == 2);
}

TEST_CASE("a cart that answers the connect's sync after the probe window: the link goes raw, hears the late ack, "
          "probes again once, and is framed",
          "[device-mode][box][box-link]") {
    ScriptedRig r;
    r.link.setConnected(true);
    r.drain();  // the sync is written
    r.drain(100);  // nothing answered within the window: raw
    REQUIRE_FALSE(r.link.framed());
    const auto syncs = [&] {
        int n = 0;
        for (const Bytes& w : r.writes) n += w == Bytes{0xF4, 0x00} ? 1 : 0;
        return n;
    };
    REQUIRE(syncs() == 1);
    // Past the guard's own probe (whose answer a read would meet), the raw link between messages is quiet.
    for (int i = 0; i < 40 && !r.link.quietForRead(); ++i) r.drain(10);
    REQUIRE(r.link.quietForRead());
    REQUIRE(syncs() == 1);
    r.back = {0xF5, 0x00, 0x7F};  // the late answer: BlipToaster read the sync after the window
    r.drain();
    CHECK_FALSE(r.link.framed());
    CHECK_FALSE(r.link.quietForRead());  // the second probe is booked: a read now would take its ack for the reply
    r.drain();  // the probe runs again
    CHECK(syncs() == 2);
    CHECK_FALSE(r.link.quietForRead());  // and its sync is waiting for the ack
    r.back = {0xF5, 0x00, 0x7F};
    r.drain();
    CHECK(r.link.framed());
    CHECK(r.link.quietForRead());
    const Bytes a = note(0x90, 60, 100);
    REQUIRE(r.push(a));
    const std::size_t before = r.writes.size();
    r.drain();
    REQUIRE(r.writes.size() == before + 1);
    // The new sender's first frame: its sync, F4 00, then the message framed as F5 <seq> 90 3C 64 <sum>.
    const Bytes& w = r.writes.back();
    REQUIRE(w.size() == 8);
    CHECK((w[0] == 0xF4 && w[1] == 0x00));
    CHECK(w[2] == 0xF5);
    CHECK((w[4] == 0x90 && w[5] == 60 && w[6] == 100));
    CHECK(r.link.counts().failed == 0);
}

TEST_CASE("an ack heard again on a link still raw after the second probe does not probe a third time",
          "[device-mode][box][box-link]") {
    ScriptedRig r;
    r.link.setConnected(true);
    r.drain();
    r.drain(100);
    REQUIRE_FALSE(r.link.framed());
    r.back = {0xF5, 0x00, 0x7F};
    r.drain();
    r.drain(100);  // the guard's probe has had its window
    r.drain();     // the second probe's sync
    r.drain(100);  // unanswered again: raw
    REQUIRE_FALSE(r.link.framed());
    std::size_t syncs = 0;
    for (const Bytes& w : r.writes) syncs += w == Bytes{0xF4, 0x00} ? 1 : 0;
    REQUIRE(syncs == 2);
    r.back = {0xF5, 0x00, 0x7F};
    r.drain();
    r.drain(100);
    r.drain();
    CHECK_FALSE(r.link.framed());
    syncs = 0;
    for (const Bytes& w : r.writes) syncs += w == Bytes{0xF4, 0x00} ? 1 : 0;
    CHECK(syncs == 2);
}

TEST_CASE("a late ack and the menu's 'k' in one read: the menu wins, and no second sync is written into it",
          "[device-mode][box][box-link]") {
    ScriptedRig r;
    r.link.setConnected(true);
    r.drain();
    r.drain(100);  // no answer in the window: raw
    REQUIRE_FALSE(r.link.framed());
    for (int i = 0; i < 40 && !r.link.quietForRead(); ++i) r.drain(10);  // the guard's own probe is not in play
    REQUIRE(r.link.quietForRead());
    REQUIRE(r.push(note(0x90, 60, 100)));
    r.back = {0xF5, 0x00, 0x7F, 'k'};
    const std::size_t before = r.writes.size();
    r.drain();
    CHECK(r.link.atMenu());
    r.drain();
    r.drain();
    CHECK(r.writes.size() == before);  // neither a sync nor the ring's note
}

TEST_CASE("a late ack while the guard's probe awaits its answer: the second probe waits, so a menu's 'k' is heard",
          "[device-mode][box][box-link]") {
    ScriptedRig r;
    r.link.setConnected(true);
    r.drain();
    r.drain(100);  // raw, and the guard's first probe is written: its answer is awaited for 100 ms
    REQUIRE_FALSE(r.link.framed());
    REQUIRE(r.writes.back() == Bytes{0xF0, 0x2A, 0x74, 0xF7});
    const std::size_t before = r.writes.size();
    r.back = {0xF5, 0x00, 0x7F};
    r.drain();
    REQUIRE(r.push(note(0x90, 60, 100)));
    r.drain();
    CHECK_FALSE(r.link.quietForRead());
    SECTION("a RESET behind the ack: the menu answers the guard") {
        r.back = {'k'};
        r.drain(20);
        CHECK(r.link.atMenu());
        CHECK(r.writes.size() == before);
    }
    SECTION("a game: the probe goes once the guard's window has closed, and what waited is framed behind it") {
        r.drain(90);
        CHECK(r.writes.size() == before);  // the ROM would drop the note, unframed
        for (int i = 0; i < 5 && r.writes.size() == before; ++i) r.drain(5);
        REQUIRE(r.writes.size() == before + 1);
        CHECK(r.writes.back() == Bytes{0xF4, 0x00});
        r.back = {0xF5, 0x00, 0x7F};
        r.drain();
        CHECK(r.link.framed());
        REQUIRE(r.writes.size() == before + 2);
        const Bytes& w = r.writes.back();
        REQUIRE(w.size() == 8);  // the sender's sync, and the note in a frame
        CHECK((w[2] == 0xF5 && w[4] == 0x90 && w[5] == 60 && w[6] == 100));
    }
}

TEST_CASE("the box's link writes no probe in the drain that hears the menu answer", "[device-mode][box][box-link]") {
    ScriptedRig r;
    r.link.setConnected(true);
    r.drain();
    r.drain(100);  // raw, and the guard's first probe
    REQUIRE_FALSE(r.link.framed());
    REQUIRE(r.push(note(0x90, 60, 100)));
    r.drain(300);  // a probe is due again: the one the menu will answer
    r.back = {'k'};
    REQUIRE(r.push(note(0x90, 62, 100)));
    const std::size_t before = r.writes.size();
    r.drain(300);  // the answer is heard, and a probe would be due
    CHECK(r.link.atMenu());
    CHECK(r.writes.size() == before);  // the box is leaving the link: nothing more goes to the menu
}

TEST_CASE("a scan left inside an ack is quiet for a read once the cart has said nothing for 250 ms",
          "[device-mode][box][box-link]") {
    ScriptedRig r;
    r.connectFramed();
    REQUIRE(r.link.framed());
    r.back = {0xF5};
    r.drain();
    CHECK_FALSE(r.link.quietForRead());
    r.us += 249'000;
    CHECK_FALSE(r.link.quietForRead());
    r.us += 1'000;
    CHECK(r.link.quietForRead());
}

TEST_CASE("a failed raw write stops the drain: the rest stays queued and is not counted failed",
          "[device-mode][box][box-link]") {
    Link l;
    l.link.setConnected(true);
    for (std::uint32_t i = 0; i < 70; ++i) REQUIRE(l.push(i, note(0x90, static_cast<std::uint8_t>(i % 100), 100)));
    l.log.fifoFails = true;
    const auto w = l.log.writer();
    l.link.drain(w, 1);
    CHECK(l.log.writes.size() == 1);
    CHECK(l.link.counts().failed == 64);  // 192 bytes of 3-byte messages
    CHECK(l.link.queued() == 6);
    l.log.fifoFails = false;
    l.link.drain(w, 2);
    CHECK(l.link.queued() == 0);
    CHECK(l.link.counts().forwarded == 6);
    CHECK(l.link.counts().failed == 64);
}
