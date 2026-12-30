// Guards N8Link's one fresh link probe for a ROM that answered the connect's sync late (BlipToaster read it after the
// probe's 100 ms window, and its link mode drops unframed messages): an ack heard on a raw link has the link probed
// again, once a connect, between two messages of the raw stream and with none of the guard's own probes awaiting its
// answer; what the ring holds meanwhile, a running status and a leaving node's release are framed behind it, in order;
// and the menu's 'k' is told from the ack's bytes and never lost to the probe. The box's twin cases are the device-mode
// binary's [box-link].
//
// Driven over FakeN8 (its lateSyncs) and CartRig.hpp's rig and SayingPort. Run via `pnpm test:n8` (retroplug-n8-test).
#include <catch2/catch_test_macros.hpp>

#include <atomic>
#include <chrono>
#include <cstdint>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "CartRig.hpp"
#include "FakeN8.hpp"
#include "N8TestUtil.hpp"
#include "n8/Edio.hpp"
#include "n8/desktop/N8Link.hpp"
#include "n8/desktop/PortTransport.hpp"

using rp::n8::Edio;
using retroplug::N8Link;
using retroplug::PortTransport;
using retroplug::test::FakeN8;
using rp::n8::test::lastLogIndex;
using rp::n8::test::Rig;
using rp::n8::test::Said;
using rp::n8::test::SayingPort;
using rp::n8::test::waitUntil;
using Bytes = std::vector<std::uint8_t>;

namespace {

const std::string kSyncEntry  = "fifo:F4 00";       // the probe's sync, a write of its own
const std::string kGuardEntry = "fifo:F0 2A 74 F7";  // the guard's probe

void sleepMs(int ms) { std::this_thread::sleep_for(std::chrono::milliseconds(ms)); }

std::vector<Bytes> applied(FakeN8& dev) {
    std::lock_guard<std::mutex> l(dev.mu);
    return dev.applied;
}

// A link of its own on a cart that says what the case tells it to (SayingPort), its guard on and a game found at the
// connect.
struct SayingRig {
    FakeN8           dev;
    Said             said;
    std::atomic<int> quietWhileBooked{0};
    N8Link           link{[this](const std::string&) -> std::unique_ptr<PortTransport> {
        return std::make_unique<SayingPort>(dev, said);
    }};
    SayingRig() {
        dev.menu   = false;
        dev.cfg[0] = 69;
        link.setMenuCheck([](Edio&) { return 0; });
        link.setLookaheadMs(0);
    }
    ~SayingRig() { link.disconnect(); }
    // Connected, raw, and one of the guard's probes just written, so its answer is awaited for the next 100 ms.
    void connectAwaiting() {
        REQUIRE(link.connect("/dev/fake"));
        REQUIRE(waitUntil([&] { return dev.countExact(kGuardEntry) == 1; }));
        awaitProbe();
        REQUIRE_FALSE(link.reliable());
        REQUIRE(dev.countExact(kSyncEntry) == 1);
    }
    void awaitProbe() {
        const std::size_t probes = dev.countExact(kGuardEntry);
        REQUIRE(waitUntil([&] { return dev.countExact(kGuardEntry) > probes; }));
    }
    void push(Bytes b) { CHECK(link.push(0, b.data(), b.size(), 48000.0)); }
};

}  // namespace

TEST_CASE("a cart that answers the connect's sync after the probe's window is probed again and streamed framed",
          "[n8][late-sync]") {
    Rig rig;
    rig.dev.linkRom    = true;
    rig.dev.lateSyncs  = 1;
    rig.dev.lateSyncMs = 400;
    rig.connectGame();
    rig.push({0x90, 0x3C, 0x7F});  // out raw when the window closes, to a game that has not read the sync yet
    REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 3C 7F") == 1; }));
    REQUIRE_FALSE(rig.host.link().reliable());
    // Queued while the link is raw and due once it is framed: two notes on the running status the raw stream set, then
    // a message with its own.
    rig.host.link().setLookaheadMs(900);
    rig.push({0x3E, 0x7F});
    rig.push({0x40, 0x7F});
    rig.push({0xB0, 0x07, 0x64});
    REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }));
    CHECK(rig.dev.countExact(kSyncEntry) == 2);
    REQUIRE(waitUntil([&] { return applied(rig.dev).size() == 3; }));
    CHECK(applied(rig.dev) == std::vector<Bytes>{{0x90, 0x3E, 0x7F}, {0x90, 0x40, 0x7F}, {0xB0, 0x07, 0x64}});
    CHECK_FALSE(rig.host.link().atMenu());
    CHECK(rig.host.link().pushesDropped() == 0);
}

TEST_CASE("a second late ack in the same connect does not probe a third time", "[n8][late-sync]") {
    Rig rig;
    rig.dev.linkRom    = true;
    rig.dev.lateSyncs  = 2;
    rig.dev.lateSyncMs = 200;
    rig.connectGame();
    REQUIRE(waitUntil([&] { return rig.dev.countExact(kSyncEntry) == 2; }));
    sleepMs(700);  // the second sync's late ack, and an ack for each of the guard's probes after it
    CHECK(rig.dev.countExact(kSyncEntry) == 2);
    CHECK_FALSE(rig.host.link().reliable());
    // A fresh connect has its own.
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        rig.dev.lateSyncs = 1;
    }
    rig.host.connect(true);
    REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }));
    CHECK(rig.dev.countExact(kSyncEntry) == 4);
}

TEST_CASE("a ROM that never answers the sync stays raw, probed once", "[n8][late-sync]") {
    Rig rig;
    rig.connectGame();
    rig.push({0x90, 0x3C, 0x7F});
    REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 3C 7F") == 1; }));
    sleepMs(400);
    rig.push({0x80, 0x3C, 0x00});
    REQUIRE(waitUntil([&] { return rig.dev.count("fifo:80 3C 00") == 1; }));
    CHECK(rig.dev.countExact(kSyncEntry) == 1);
    CHECK_FALSE(rig.host.link().reliable());
}

TEST_CASE("a late ack during a SysEx waits for its end: the probe never goes inside a raw message",
          "[n8][late-sync]") {
    Rig rig;
    rig.dev.linkRom    = true;
    rig.dev.lateSyncs  = 1;
    rig.dev.lateSyncMs = 300;
    rig.connectGame();
    rig.push({0xF0, 0x7E, 0x7F});  // a head whose tail comes late
    REQUIRE(waitUntil([&] { return rig.dev.count("fifo:F0 7E 7F") == 1; }));
    REQUIRE(rig.dev.countExact(kSyncEntry) == 1);
    sleepMs(500);  // the ack has come
    CHECK(rig.dev.countExact(kSyncEntry) == 1);
    rig.push({0x09});  // more of it still goes out as it comes
    REQUIRE(waitUntil([&] { return rig.dev.countExact("fifo:09") == 1; }));
    CHECK(rig.dev.countExact(kSyncEntry) == 1);
    rig.push({0x01, 0xF7});
    rig.push({0x90, 0x41, 0x7F});  // right behind it, while the probe is due
    REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }));
    REQUIRE(waitUntil([&] { return applied(rig.dev).size() == 1; }));
    CHECK(applied(rig.dev) == std::vector<Bytes>{{0x90, 0x41, 0x7F}});
    CHECK(rig.dev.countExact(kSyncEntry) == 2);
    CHECK(lastLogIndex(rig.dev, "fifo:01 F7") < lastLogIndex(rig.dev, kSyncEntry));
    CHECK(rig.dev.count("fifo:90") == 0);  // never raw
}

TEST_CASE("a menu's 'k' and an ack in one read: the menu wins, and no sync is written into it", "[n8][late-sync]") {
    SayingRig rig;
    rig.connectAwaiting();
    rig.said.say({0xF5, 0x00, 0x7F, 0x6B});
    REQUIRE(waitUntil([&] { return rig.link.atMenu(); }));
    sleepMs(200);
    CHECK(rig.dev.countExact(kSyncEntry) == 1);
    CHECK(rig.link.atMenu());
}

TEST_CASE("a late ack whose <last> is 0x6B is not the menu's answer: the link is probed again", "[n8][late-sync]") {
    SayingRig rig;
    rig.connectAwaiting();
    rig.said.say({0xF5, 0x00, 0x6B});
    REQUIRE(waitUntil([&] { return rig.dev.countExact(kSyncEntry) == 2; }));
    CHECK_FALSE(rig.link.atMenu());
    sleepMs(150);  // a ROM that then answers nothing: raw, and still streaming
    CHECK_FALSE(rig.link.reliable());
    rig.push({0x90, 0x3C, 0x7F});
    REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 3C 7F") == 1; }));
}

TEST_CASE("a menu that answers just after an ack is heard is not lost to the second probe", "[n8][late-sync]") {
    // A RESET right behind the game's late ack: the guard's probe reached the menu, whose 'k' is still coming. The
    // second probe flushes the input and reads it for 100 ms, so it waits for that answer.
    SayingRig rig;
    REQUIRE(rig.link.connect("/dev/fake"));
    REQUIRE(waitUntil([&] { return rig.dev.countExact(kGuardEntry) == 1; }));
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        rig.dev.menuAnswerDelayMs = 50;
    }
    sleepMs(120);  // past the first probe's window
    rig.dev.resetToMenu();
    rig.awaitProbe();
    const std::size_t asked = rig.dev.countExact(kGuardEntry);  // a slow host may have asked the game twice before
    rig.said.say({0xF5, 0x00, 0x7F});
    REQUIRE(waitUntil([&] { return rig.link.atMenu(); }));
    CHECK(rig.dev.countExact(kSyncEntry) == 1);
    CHECK(rig.dev.countExact(kGuardEntry) == asked);  // this probe's answer, not a later one's
}

TEST_CASE("while the second probe is due nothing goes out raw and no read is quiet: a push and a release are framed",
          "[n8][late-sync]") {
    SayingRig rig;
    rig.dev.linkRom  = true;
    rig.dev.linkDeaf = true;  // it reads no sync until the case says
    rig.link.setOnControl([&](Edio&, bool quiet) {
        if (quiet && rig.said.heard() && !rig.link.reliable() && rig.dev.count("booked") == 1) ++rig.quietWhileBooked;
    });
    rig.connectAwaiting();
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        rig.dev.linkDeaf = false;
    }
    rig.said.say({0xF5, 0x00, 0x7F});
    REQUIRE(waitUntil([&] { return rig.said.heard(); }));
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        rig.dev.log.push_back("booked");
    }
    N8Link::NoteSet left;
    left.set(0x3E);
    rig.link.releaseNotes(left);  // ahead of the push, so it waits behind nothing but the probe
    rig.push({0x90, 0x3C, 0x7F});
    REQUIRE(waitUntil([&] { return rig.link.reliable(); }));
    REQUIRE(waitUntil([&] { return applied(rig.dev).size() == 2; }));
    CHECK(applied(rig.dev) == std::vector<Bytes>{{0x80, 0x3E, 0x00}, {0x90, 0x3C, 0x7F}});
    CHECK(rig.dev.count("fifo:90") == 0);
    CHECK(rig.dev.count("fifo:80") == 0);
    CHECK(rig.quietWhileBooked == 0);
}
