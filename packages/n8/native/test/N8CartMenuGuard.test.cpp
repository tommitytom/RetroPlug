// Guards the menu guard as N8Link drives it over FakeN8 (the guard's own decisions are N8MenuGuard.test.cpp's): a cart
// at its menu is not streamed to, since its FIFO is a command parser there; a job submitted under a stream into the
// menu is accepted and the stream dropped there; a framed or a raw stream to a menu the console's reset reached trips
// the guard, and nothing is written after; a menu is read by its answer and left only on a change in the config block;
// a framed game that is slow or damaged resumes on its ack; a probe on a submission's deadline is waited for; and
// half an ack holds a read back only for the ack bound.
//
// The jobs and the pause they run in are N8CartJobs.test.cpp's; the rig is CartRig.hpp's.
#include <catch2/catch_test_macros.hpp>
#include <catch2/generators/catch_generators.hpp>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "CartRig.hpp"
#include "FakeJobs.hpp"
#include "FakeN8.hpp"
#include "N8TestUtil.hpp"
#include "n8/Edio.hpp"
#include "n8/desktop/N8Host.hpp"
#include "n8/desktop/PortTransport.hpp"

using rp::n8::Edio;
using retroplug::PortTransport;
using retroplug::N8Host;
using retroplug::N8Link;
using retroplug::N8PortDto;
using rp::n8::test::Job;
using rp::n8::test::JobRequest;
using Bytes = std::vector<std::uint8_t>;
using retroplug::test::FakeN8;
using rp::n8::test::Rig;
using rp::n8::test::LateCfgPort;
using rp::n8::test::ByteAtATimePort;
using rp::n8::test::tempDir;
using rp::n8::test::kGameBattery;
using rp::n8::test::saveOf;
using rp::n8::test::battery;
using rp::n8::test::inesImage;
using rp::n8::test::uploadOf;
using rp::n8::test::waitUntil;
using rp::n8::test::lastLogIndex;

TEST_CASE("a seed menu read that timed out leaves nothing for the connect-time probe to read as the link's ack",
          "[n8][link]") {
    // Connect reads where the cart runs before the serial thread starts, with a short timeout: a read that times out
    // leaves the rest of its reply - here the whole block - in the input, and the probe would take a config block's
    // F5 <next> for the ack that says the ROM speaks the framed link. The stream would then be framed for a game that
    // reads no frames, and nothing sent to it would be played. The probe flushes what the port already holds first.
    FakeN8 dev;
    dev.menu    = false;  // a game, whose block a menu read reads
    dev.cfg[13] = 0xF5;   // and a block a probe can misread: F5 and a 7-bit byte, as an ack is
    dev.cfg[14] = 0x7F;
    std::atomic<int> stalled{0};
    N8Link           link([&dev, &stalled](const std::string&) -> std::unique_ptr<PortTransport> {
        return std::make_unique<LateCfgPort>(dev, stalled);
    });
    link.setMenuCheck([](Edio& edio) {
        std::uint8_t cfg[Edio::SIZE_CFG] = {0};
        if (!edio.memRD(Edio::ADDR_CFG, cfg, sizeof cfg).ok()) return -1;
        const int mapper = ((cfg[2] >> 4) << 8) | cfg[0];
        return mapper == 255 ? 1 : 0;  // the N8 OS's own mapper while its menu shows
    });
    REQUIRE(link.connect("/dev/fake"));
    CHECK(stalled.load() == 1);  // the seed read ran out its timeout with the block still unread
    std::this_thread::sleep_for(std::chrono::milliseconds(200));  // past the probe's own listen
    CHECK_FALSE(link.reliable());
    // And the stream is raw, which is what a game without the link reads: its note goes to the FIFO as it was pushed.
    const Bytes on{0x90, 0x3C, 0x7F};
    CHECK(link.push(0, on.data(), on.size(), 48000.0));
    REQUIRE(waitUntil([&] { return dev.count("fifo:90 3C 7F") == 1; }));
    CHECK(dev.frameSeqs.empty());  // no frame was ever delivered, which is what being framed would have made of it
}

TEST_CASE("a cart at its menu is not streamed to: its FIFO is a command parser there", "[n8][menu-guard]") {
    // The N8 menu reads the same FIFO a game reads MIDI from, so a data pair inside a message - 0x2A 0x73, say - is its
    // '*s': start an app. At the menu the guard writes nothing, not even a probe, and drops rather than streams; it
    // leaves on the config block alone, and enters it again when a probe on a stream says menu.
    Rig rig;
    rig.connect();  // at its menu: the fake's default
    // The connect-time link probe holds the serial thread for up to 100 ms, and a push waits in the ring behind it:
    // wait it out, so a failing run shows the cart reading the bytes rather than the test outrunning the link.
    std::this_thread::sleep_for(std::chrono::milliseconds(300));
    const Bytes on{0x90, 0x2A, 0x73};
    CHECK_FALSE(rig.cart.push(0, on.data(), on.size(), false, 48000.0));
    std::this_thread::sleep_for(std::chrono::milliseconds(50));
    CHECK(rig.dev.menu);  // nothing booted it
    CHECK(rig.dev.booted.empty());
    CHECK(rig.dev.countContaining("90 2A 73") == 0);
    CHECK_FALSE(rig.cart.connected());  // attached, streaming nothing: what a cart node reads

    // A game booted by hand is streamed to, and reads connected again.
    // The guard writes nothing at the menu and leaves on the config block only: the fake clears it while the OS loads,
    // so the start is seen whether the guard's reference read lands before or during it.
    rig.dev.startFromBrowser(69, 300);
    REQUIRE(waitUntil([&] { return rig.cart.connected(); }, 5000));
    rig.push({0x90, 0x2A, 0x73});
    REQUIRE(waitUntil([&] { return rig.dev.countContaining("90 2A 73") == 1; }));
    // And once the guard has read the menu during a stream, what is pushed goes nowhere and is counted: the cart reads
    // disconnected the moment the read lands, which is how this waits for it.
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        rig.dev.menu = true;
    }
    REQUIRE(waitUntil([&] { return !rig.cart.connected(); }));
    const std::uint64_t dropped = rig.cart.dropped();
    rig.push({0x90, 0x2A, 0x73});
    CHECK(rig.cart.dropped() == dropped + 1);
    std::this_thread::sleep_for(std::chrono::milliseconds(30));
    CHECK(rig.dev.countContaining("90 2A 73") == 1);
}

TEST_CASE("a job submitted while the ring holds a push, right after the console resets to its menu, writes nothing "
          "into the menu",
          "[n8][menu-guard]") {
    // The job's own menu probe hears the menu's answer, and that is a chance for the guard to see the reset: it must
    // trip before the pause delivers what the ring still holds, or the menu reads a note-on as its own commands.
    Rig rig;
    rig.connectGame();
    rig.push({0x90, 0x3C, 0x7F});
    REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 3C 7F") == 1; }));
    rig.dev.resetToMenu();  // the console's reset button, a moment before the submission
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        rig.dev.files[kGameBattery] = saveOf(1024, 13);
    }
    // Still in the ring when the job is taken: a lookahead this long is what the pause's drain would deliver first.
    rig.host.link().setLookaheadMs(200);
    rig.push({0x91, 0x41, 0x7F});
    Job job;
    REQUIRE(rig.submit(battery("dump"), job));
    REQUIRE(waitUntil([&] { return job.finished(); }));
    CHECK(job.state.load() == Job::Done);
    CHECK(job.result == saveOf(1024, 13));
    std::this_thread::sleep_for(std::chrono::milliseconds(30));
    CHECK(rig.dev.count("fifo:91 41 7F") == 0);  // the ring it held went nowhere
}

TEST_CASE("the host writing the cart's expansion volume at the menu does not read as a game start",
          "[n8][menu-guard]") {
    // Byte 3 of the config block is that volume, which the host writes live, at the menu too: the guard must not take
    // the changed byte for a game, or its link probe writes into the menu.
    Rig rig;
    rig.dev.menu    = false;
    rig.dev.linkRom = true;
    rig.dev.cfg[0]  = 69;
    rig.dev.cfg[2]  = 0;
    rig.connect();
    REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }));
    rig.push({0x90, 0x3C, 0x7F});
    REQUIRE(waitUntil([&] {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        return rig.dev.applied.size() == 1;
    }));
    rig.dev.resetToMenu();
    rig.push({0x90, 0x3E, 0x7F});
    REQUIRE(waitUntil([&] { return rig.host.link().atMenu(); }, 3000));
    std::this_thread::sleep_for(std::chrono::milliseconds(300));
    int attempts;
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        attempts = rig.dev.expVolAttempts;
    }
    const std::size_t fifoBefore = rig.dev.count("fifo:");
    rig.host.setExpVol(100);
    REQUIRE(waitUntil([&] {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        return rig.dev.expVolAttempts > attempts;
    }));
    std::this_thread::sleep_for(std::chrono::milliseconds(1500));
    CHECK(rig.host.link().atMenu());
    CHECK(rig.dev.count("fifo:") == fifoBefore);
}

TEST_CASE("leaving the menu re-probes the link, so a game the user starts by hand streams framed", "[n8][menu-guard]") {
    Rig rig;
    rig.dev.linkRom = true;  // BlipToaster, which answers the probe
    rig.connect();           // at its menu: the probe finds nothing, and the link stays raw
    REQUIRE(waitUntil([&] { return !rig.cart.connected(); }));
    rig.dev.startFromBrowser(69, 300);  // the user starts a game from the cart's own browser
    // The guard sees the config block cleared, then settle on the game's, and leaving the menu runs the link probe
    // again: the frames start.
    REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }, 5000));
    rig.push({0x90, 0x3C, 0x7F});
    REQUIRE(waitUntil([&] {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        return rig.dev.applied.size() == 1;
    }));
}

TEST_CASE("a game started from the cart's browser while the link waits at the menu starts clean, and is streamed",
          "[n8][menu-guard]") {
    // The N8 OS takes a host byte that arrives while it starts a game for its MCU's status and stops at ERROR:40 (2 of
    // 2 on the lab's cart with the guard probing the menu). At the menu the link writes nothing and leaves on the
    // config block: the same game started again ends on the very same bytes, so it is the clear the start makes that
    // the link sees, then the game's block.
    Rig rig;
    const bool withLink = GENERATE(true, false);
    rig.dev.linkRom = withLink;  // BlipToaster, or a game without the link
    rig.dev.cfg[0]  = 69;        // the reference is this game's non-zero block; the start restarts the same game
    rig.connectGame();
    rig.dev.resetToMenu();
    rig.push({0x90, 0x3C, 0x7F});  // a stream for the reset to meet
    REQUIRE(waitUntil([&] { return rig.host.link().atMenu(); }));
    std::this_thread::sleep_for(std::chrono::milliseconds(300));  // the menu idles under the guard
    const std::size_t writes = rig.dev.count("fifo:");
    rig.dev.startFromBrowser(69, 400);
    // Until the start has ended, one way or the other. The fake ends it at the first port call past its 400 ms, which
    // is the serial thread's next turn, so a fixed 450 ms sleep could look before that turn came (a stalled serial
    // thread) or long after it (an overshooting sleep, by which time the link had left the menu and written the game
    // its link probe, which is right). The config watch leaves no sooner than 500 ms after this, so the count below
    // is read before the link has anything of its own to write.
    REQUIRE(waitUntil([&] {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        return !rig.dev.menu || rig.dev.error40;
    }));
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        CHECK_FALSE(rig.dev.error40);
        CHECK_FALSE(rig.dev.menu);
    }
    CHECK(rig.dev.count("fifo:") == writes);  // nothing at all reached the FIFO while it started
    // The settle is 500 ms of the same block, plus the read cadence.
    REQUIRE(waitUntil([&] { return !rig.host.link().atMenu(); }, 5000));
    if (withLink) {
        REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }));  // the link probe that leaving set off
    } else {
        std::this_thread::sleep_for(std::chrono::milliseconds(150));  // the link probe's 100 ms, unanswered
        REQUIRE_FALSE(rig.host.link().reliable());
    }
    std::size_t applied = 0;
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        applied = rig.dev.applied.size();
    }
    rig.push({0x90, 0x3E, 0x7F});
    if (withLink) {
        REQUIRE(waitUntil([&] {
            std::lock_guard<std::mutex> l(rig.dev.mu);
            return rig.dev.applied.size() == applied + 1;
        }));
    } else {
        REQUIRE(waitUntil([&] { return rig.dev.countContaining("90 3E 7F") >= 1; }));  // raw, its status written
    }
}

TEST_CASE("a job submitted under a stream into the menu is accepted, and the stream is dropped there",
          "[n8][menu-guard]") {
    // The design's starvation case: a framed link whose game reset to its menu keeps a stale window that is re-sent and
    // re-stamped on every turn, so at about 200 messages a second no turn was quiet for the probe. Once the guard has
    // the menu, nothing is framed, the window is reset and every turn is quiet.
    Rig rig;
    rig.dev.menu    = false;
    rig.dev.linkRom = true;
    rig.dev.cfg[0]  = 69;
    rig.dev.cfg[2]  = 0;
    rig.dev.files[kGameBattery] = saveOf(1024, 9);
    rig.connect();
    REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }));
    rig.push({0x90, 0x3C, 0x7F});
    REQUIRE(waitUntil([&] {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        return rig.dev.applied.size() == 1;
    }));
    rig.dev.resetToMenu();  // the console's reset button: the game is gone, and the link is still framed
    std::atomic<bool> streaming{true};
    std::thread feeder([&] {
        while (streaming.load(std::memory_order_relaxed)) {
            rig.push({0x90, 0x3C, 0x7F});
            std::this_thread::sleep_for(std::chrono::milliseconds(5));  // about 200 messages a second
        }
    });
    Job job;
    const auto t0       = std::chrono::steady_clock::now();
    const bool accepted = rig.submit(battery("dump"), job);
    const auto waited =
        std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - t0).count();
    streaming.store(false, std::memory_order_relaxed);
    feeder.join();
    CHECK(accepted);
    CHECK(waited < 900);  // a turn was quiet for the read, rather than the probe waiting out its deadline
    REQUIRE(waitUntil([&] { return job.finished(); }));
    CHECK(job.state.load() == Job::Done);
    CHECK(job.result == saveOf(1024, 9));
    CHECK_FALSE(rig.cart.connected());  // the menu: attached, streaming nothing
}

TEST_CASE("a menu that never goes quiet is caught by its answer, and nothing is re-sent into it", "[n8][menu-guard]") {
    using Clock = std::chrono::steady_clock;
    Rig rig;
    rig.dev.menu    = false;
    rig.dev.linkRom = true;
    rig.dev.cfg[0]  = 69;
    rig.dev.cfg[2]  = 0;
    rig.connect();
    REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }));
    rig.push({0x90, 0x3C, 0x7F});
    REQUIRE(waitUntil([&] {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        return rig.dev.applied.size() == 1;
    }));
    // The console resets to its menu, and the menu chatters on the back-channel: the quiet rule stamps the last heard
    // on ANY byte, so no turn is ever quiet. The guard's probe needs none, and a chattered byte is no answer and no
    // ack.
    rig.dev.resetToMenu();
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        rig.dev.chatterMs = 40;
    }
    rig.push({0x90, 0x3E, 0x7F});  // an unacknowledged frame: this is what a re-send would take into the menu
    // A second message pushed while the hold waits for the menu's answer, a lookahead out so it is still in the ring
    // (or in hand) at the trip: the trip drops it, and nothing may write it afterwards. It is what the FIFO count below
    // is for - a frame the fake's menu branch never reads cannot show it.
    rig.host.link().setLookaheadMs(1100);
    rig.push({0x90, 0x41, 0x7F});
    rig.host.link().setLookaheadMs(0);
    const auto t0 = Clock::now();
    REQUIRE(waitUntil([&] { return !rig.cart.connected(); }, 4000));  // the trip, which is the menu's 'k' heard
    const auto waited = std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - t0).count();
    CHECK(waited < 900);  // as soon as the window stopped (the link's 100 ms timeout), not after a quiet turn
    // The frame was held, not re-sent, while the probe waited: the menu would have read a re-send as a command.
    CHECK(rig.host.link().linkResends() == 0);
    // And nothing of the stream goes to the cart's FIFO after the trip. The fake's frameSeqs cannot say this (its menu
    // branch returns before it reads a frame), so this counts what the host WROTE, which a re-send would add to; the
    // guard's own probes go on at the menu, and are not the stream's.
    const auto streamed = [&] { return rig.dev.count("fifo:") - rig.dev.countExact("fifo:F0 2A 74 F7"); };
    const std::size_t writes = streamed();
    std::this_thread::sleep_for(std::chrono::milliseconds(300));
    CHECK(streamed() == writes);  // nothing more was written after the trip
    CHECK(rig.dev.menu);
    CHECK(rig.dev.booted.empty());
}

TEST_CASE("a menu whose chatter lands ahead of its answers is read as a menu, not as a game", "[n8][menu-guard]") {
    // A cart that talks while the host is not reading leaves bytes in the input, ahead of the menu's 'k'. Taken for the
    // answer, a status byte there would read as a game and leave the guard streaming into the menu: the answer is a
    // 'k' wherever it lands among them.
    Rig rig;
    rig.dev.chatterMs      = 40;  // one byte whenever the cart owes the host no reply
    rig.dev.chatterGarbles = true;  // ... left in the input for the next read, as one said between reads is
    rig.connect();                  // at its menu: the fake's default, so the connect-time read seeds "menu"
    REQUIRE(rig.host.link().atMenu());
    rig.push({0x90, 0x2A, 0x73});  // '*s' if the menu ever read it
    std::this_thread::sleep_for(std::chrono::milliseconds(600));  // several read cadences
    CHECK(rig.host.link().atMenu());
    CHECK_FALSE(rig.cart.connected());
    CHECK(rig.dev.menu);
    CHECK(rig.dev.booted.empty());
    CHECK(rig.dev.countContaining("90 2A 73") == 0);
}

TEST_CASE("a framed stream to a menu the console's reset reached trips the guard, and nothing is written after",
          "[n8][menu-guard]") {
    // What the real cart did (docs/n8-menu-guard-reset-design.md section 1): RESET drops BlipToaster to the menu with
    // USB and the framed link still up, and the config block keeps the game's mapper. The acks stop at once, and only
    // the menu's own answer tells it from a game that has merely gone quiet.
    Rig rig;
    rig.dev.menu    = false;
    rig.dev.linkRom = true;
    rig.dev.cfg[0]  = 69;  // BlipToaster's mapper, which the reset leaves in the block
    rig.dev.cfg[2]  = 0;
    rig.connect();
    REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }));
    rig.push({0x90, 0x3C, 0x7F});
    REQUIRE(waitUntil([&] {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        return rig.dev.applied.size() == 1;
    }));
    rig.dev.resetToMenu();
    rig.push({0x90, 0x3E, 0x7F});  // a frame the menu never acknowledges: the window stops moving
    REQUIRE(waitUntil([&] { return !rig.cart.connected(); }, 2000));
    CHECK(rig.host.link().atMenu());
    // The stale window goes with the trip. The guard's turn publishes the menu first, so the audio thread stops pushing
    // before the ring is dropped, and resets the window a moment later on the link's own thread: wait for that turn to
    // finish rather than read it mid-turn.
    CHECK(waitUntil([&] { return rig.host.link().linkOutstanding() == 0; }, 500));
    // Nothing of the stream goes to the cart's FIFO after the trip; the guard's own probe still does, which is how it
    // sees a game the user starts from the menu.
    const auto streamed = [&] { return rig.dev.count("fifo:") - rig.dev.countExact("fifo:F0 2A 74 F7"); };
    const std::size_t before = streamed();
    rig.push({0x90, 0x41, 0x7F});
    std::this_thread::sleep_for(std::chrono::milliseconds(300));
    CHECK(streamed() == before);
    std::lock_guard<std::mutex> l(rig.dev.mu);
    CHECK(rig.dev.menu);
    CHECK_FALSE(rig.dev.error40);
}

TEST_CASE("a raw stream to a menu the console's reset reached trips the guard within a probe's cadence",
          "[n8][menu-guard]") {
    // Raw MIDI has no acks to stop, so nothing the cart says on its own marks the reset: the guard has to ask.
    using Clock = std::chrono::steady_clock;
    Rig rig;
    rig.connectGame();  // a game whose block names mapper 0, which the reset leaves there
    rig.push({0x90, 0x3C, 0x7F});
    REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 3C 7F") == 1; }));
    rig.dev.resetToMenu();
    const auto t0 = Clock::now();
    REQUIRE(waitUntil([&] { return !rig.cart.connected(); }, 2000));
    // One cadence is 250 ms; the rest is room for a loaded runner.
    CHECK(std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - t0).count() < 600);
    CHECK(rig.host.link().atMenu());
    rig.push({0x90, 0x2A, 0x73});  // '*s' if the menu ever read it
    std::this_thread::sleep_for(std::chrono::milliseconds(50));
    CHECK(rig.dev.countContaining("90 2A 73") == 0);
    std::lock_guard<std::mutex> l(rig.dev.mu);
    CHECK(rig.dev.menu);
    CHECK(rig.dev.booted.empty());
    CHECK_FALSE(rig.dev.error40);
}

TEST_CASE("a raw stream across the OS's boot window ends at ERROR:40 while the guard still trips and goes quiet",
          "[n8][menu-guard]") {
    // The real cart (spec/13, the N8 bridge): a note byte about a third of a second into the booting OS's life sends it
    // to ERROR:40, and a raw link cannot see the reset before the menu answers. The window is set early here so the
    // stream is certain to be inside it before the guard's first probe; MIDI clock alone is safe.
    const auto run = [](bool clock, bool& tripped, bool& error40, std::size_t& after) {
        Rig rig;
        rig.connectGame();
        rig.dev.bootWindowModel  = true;
        rig.dev.bootWindowFromMs = 20;
        rig.dev.bootWindowToMs   = 150;
        rig.push({0x90, 0x3C, 0x7F});
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 3C 7F") == 1; }));
        rig.dev.resetToMenu();
        // A second of stream, a note every 30 ms or a tick every 20, handed to the link's ring at once and released at
        // its own times, so what lands in the window is the serial thread's doing and not this thread's wake. A loop
        // that pushed and then slept wrote its first note before the window opened, and when one 30 ms sleep ran past
        // the window's end (a macOS runner's ran several times long) no note fell inside it and the OS booted clean.
        for (int ms = 0; ms < 1000; ms += clock ? 20 : 30) {
            if (clock) rig.pushIn(ms, {0xF8});
            else rig.pushIn(ms, {0x90, 0x45, 0x64});
        }
        std::this_thread::sleep_for(std::chrono::milliseconds(1000));
        tripped = !rig.cart.connected();
        const auto streamed = [&] { return rig.dev.count("fifo:") - rig.dev.countExact("fifo:F0 2A 74 F7"); };
        const std::size_t before = streamed();
        rig.push({0x90, 0x41, 0x7F});
        rig.push({0xF8});
        std::this_thread::sleep_for(std::chrono::milliseconds(300));
        after = streamed() - before;
        std::lock_guard<std::mutex> l(rig.dev.mu);
        error40 = rig.dev.error40;
    };
    bool tripped = false, error40 = false;
    std::size_t after = 99;
    SECTION("notes: the OS stops, the guard still sees the menu's 'k', and nothing is written after the trip") {
        run(false, tripped, error40, after);
        CHECK(error40);
        CHECK(tripped);
        CHECK(after == 0);
    }
    SECTION("MIDI clock through the same window leaves the OS alone") {
        run(true, tripped, error40, after);
        CHECK_FALSE(error40);
        CHECK(tripped);
        CHECK(after == 0);
    }
}

TEST_CASE("a framed stream of '*'-bearing messages after a reset never drives the menu to ERROR:40",
          "[n8][menu-guard]") {
    // ERROR:40 is a '*' followed by a byte that is not one of the menu's commands, which a framed stream carries sooner
    // or later (0x2A 0x40, '*@', in every message here); on the real cart the reset stream reached it within 21 s, and
    // the OS stopped there. Once the guard has tripped no byte of the stream reaches the menu, so it never sees one.
    Rig rig;
    rig.dev.menu    = false;
    rig.dev.linkRom = true;
    rig.dev.cfg[0]  = 69;
    rig.dev.cfg[2]  = 0;
    rig.connect();
    REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }));
    rig.push({0x90, 0x3C, 0x7F});
    REQUIRE(waitUntil([&] {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        return rig.dev.applied.size() == 1;
    }));
    rig.dev.resetToMenu();
    // The frame that stops the window carries no '*': what is written before the guard can know is the exposure the
    // design leaves (section 4), and this case is about what comes after.
    rig.push({0x90, 0x3E, 0x7F});
    // Time for the guard to see the window stop and ask; the checks below say whether it did.
    (void)waitUntil([&] { return rig.host.link().atMenu(); }, 1000);
    for (int i = 0; i < 100; ++i) {
        rig.push({0x90, 0x2A, 0x40});
        std::this_thread::sleep_for(std::chrono::milliseconds(5));
    }
    std::this_thread::sleep_for(std::chrono::milliseconds(200));
    CHECK(rig.host.link().atMenu());
    std::lock_guard<std::mutex> l(rig.dev.mu);
    CHECK_FALSE(rig.dev.error40);
    CHECK(rig.dev.menu);
}

TEST_CASE("a job submitted at a menu the console's reset reached is taken", "[n8][menu-guard]") {
    // The block keeps the game's mapper after a reset, so a check that reads it refuses the job as "a game runs" at the
    // one place a battery file can be reached.
    Rig rig;
    rig.dev.menu   = false;
    rig.dev.cfg[0] = 69;
    rig.dev.cfg[2] = 0;
    rig.dev.files[kGameBattery] = saveOf(1024, 21);
    rig.connect();
    rig.dev.resetToMenu();
    Job job;
    std::string why;
    const bool taken = rig.submit(battery("dump"), job, &why);
    CHECK(why == "");
    REQUIRE(taken);
    REQUIRE(waitUntil([&] { return job.finished(); }));
    CHECK(job.state.load() == Job::Done);
    CHECK(job.result == saveOf(1024, 21));
}

TEST_CASE("a 'k' inside the reliable link's acks is not the menu's answer", "[n8][menu-guard]") {
    // The menu answers the guard's probe with a 'k' (0x6B), and an ack is F5 <next> <last> with both 7-bit, so a 'k'
    // can stand inside one. Only a 'k' outside an ack is the menu's, and a game whose acks carry one keeps its stream.
    SECTION("as <next> and <last> of a stream's acks") {
        Rig rig;
        rig.dev.menu    = false;
        rig.dev.linkRom = true;
        rig.dev.cfg[0]  = 69;
        rig.dev.cfg[2]  = 0;
        rig.connect();
        REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }));
        // Frames 0 to 109: the acks of frames 0x6A and 0x6B name 0x6B as <next> and as <last>.
        for (int i = 0; i < 110; ++i) rig.push({0x90, static_cast<std::uint8_t>(i & 0x7F), 0x40});
        REQUIRE(waitUntil([&] {
            std::lock_guard<std::mutex> l(rig.dev.mu);
            return rig.dev.applied.size() == 110;
        }));
        std::this_thread::sleep_for(std::chrono::milliseconds(50));
        CHECK_FALSE(rig.host.link().atMenu());
        CHECK(rig.cart.connected());
    }
    SECTION("as <last> of the sync's ack, which the link probe leaves for the stream's first read") {
        // The probe goes on as soon as it has read F5 <next>: a port that hands the ack over a byte at a time leaves
        // its <last> in the input.
        FakeN8 dev;
        dev.menu        = false;
        dev.linkRom     = true;
        dev.syncAckLast = 0x6B;
        N8Link link([&dev](const std::string&) -> std::unique_ptr<PortTransport> {
            return std::make_unique<ByteAtATimePort>(dev);
        });
        link.setMenuCheck([](Edio&) { return 0; });  // the guard on, and a game at connect
        REQUIRE(link.connect("/dev/fake"));
        REQUIRE(waitUntil([&] { return link.reliable(); }));
        std::this_thread::sleep_for(std::chrono::milliseconds(50));
        CHECK_FALSE(link.atMenu());
        const Bytes on{0x90, 0x3C, 0x7F};
        CHECK(link.push(0, on.data(), on.size(), 48000.0));
        REQUIRE(waitUntil([&] {
            std::lock_guard<std::mutex> l(dev.mu);
            return dev.applied.size() == 1;
        }));
    }
}

TEST_CASE("a menu is never left without a change in the config block, however late its answers",
          "[n8][menu-guard]") {
    // At the menu the guard writes nothing: a byte arriving while the OS works is taken for its MCU status (ERROR:40).
    // However late or absent its answers, the menu is left only on the config block.
    Rig rig;
    rig.dev.cfg[0] = 69;  // an unchanged NON-ZERO block is what must never be left
    rig.connectGame();
    rig.dev.resetToMenu();
    REQUIRE(waitUntil([&] { return rig.host.link().atMenu(); }));
    const std::size_t probesAtEntry = rig.dev.countExact("fifo:F0 2A 74 F7");
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        rig.dev.menuAnswerDelayMs = 150;  // every answer from here on comes after the probe's window
    }
    const auto streamed = [&] { return rig.dev.count("fifo:") - rig.dev.countExact("fifo:F0 2A 74 F7"); };
    const std::size_t before = streamed();
    bool left = false;
    for (int i = 0; i < 300 && !left; ++i) {  // 1.5 s at the menu
        left = !rig.host.link().atMenu();
        rig.push({0x90, 0x3C, 0x7F});
        std::this_thread::sleep_for(std::chrono::milliseconds(5));
    }
    CHECK_FALSE(left);
    CHECK(streamed() == before);  // no link probe (F4 00) and no note went to the menu
    CHECK(rig.dev.countExact("fifo:F0 2A 74 F7") == probesAtEntry);
}

TEST_CASE("a framed link whose cart answers neither the menu's probe nor the link is streamed raw again, not held",
          "[n8][menu-guard]") {
    // A framed link asks only in a stall, so a RESET between songs and a game without the link started from the cart's
    // own browser go unseen: the next frame stalls, and neither a 'k' nor an ack ever comes. Two stall probes that hear
    // nothing (two seconds) give the window up and probe the link again, which that game does not answer.
    Rig rig;
    rig.dev.menu    = false;
    rig.dev.linkRom = true;
    rig.dev.cfg[0]  = 69;
    rig.dev.cfg[2]  = 0;
    rig.connect();
    REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }));
    rig.push({0x90, 0x3C, 0x7F});
    REQUIRE(waitUntil([&] {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        return rig.dev.applied.size() == 1;
    }));
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        rig.dev.linkRom = false;  // the game running now reads plain MIDI and acknowledges nothing
    }
    rig.push({0x90, 0x3E, 0x7F});  // the frame that stalls
    REQUIRE(waitUntil([&] { return !rig.host.link().reliable(); }, 4000));
    CHECK(rig.cart.connected());
    CHECK_FALSE(rig.host.link().atMenu());
    rig.push({0x90, 0x41, 0x7F});
    REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 41 7F") == 1; }));  // raw, as that game reads it
}

TEST_CASE("the raw probe waits for a message to end, however long it stays open", "[n8][menu-guard]") {
    // The probe is a SysEx of its own, so inside another message it would cut that one short. A node's bytes port can
    // leave a SysEx open for a while; a release goes anyway after 250 ms (a held note is the worse harm), but a probe
    // that waits costs nothing.
    Rig rig;
    rig.connectGame();
    rig.push({0xF0, 0x7E, 0x7F});  // a SysEx head whose tail comes late
    REQUIRE(waitUntil([&] { return rig.dev.count("fifo:F0 7E 7F") == 1; }));
    const std::size_t probes = rig.dev.countExact("fifo:F0 2A 74 F7");
    std::this_thread::sleep_for(std::chrono::milliseconds(700));  // past the release's bound, and two cadences
    CHECK(rig.dev.countExact("fifo:F0 2A 74 F7") == probes);
    rig.push({0x09, 0x01, 0xF7});  // the tail
    REQUIRE(waitUntil([&] { return rig.dev.countExact("fifo:F0 2A 74 F7") > probes; }, 1000));
    CHECK(lastLogIndex(rig.dev, "fifo:09 01 F7") < lastLogIndex(rig.dev, "fifo:F0 2A 74 F7"));
}

TEST_CASE("a framed game that is slow or damaged resumes on its ack, and is asked at most once a second",
          "[n8][menu-guard]") {
    // In a stall the guard holds every re-send, so the probe's own bytes are all a live BlipToaster reads: it drops
    // them as unframed and acknowledges F5 <next> <next> (bliptoaster src/midi/parse_asm.s), and that ack is what
    // resumes the stream. Neither game may trip the guard.
    SECTION("acks that take longer than the link's timeout") {
        Rig rig;
        rig.dev.menu    = false;
        rig.dev.linkRom = true;
        rig.dev.cfg[0]  = 69;
        rig.dev.cfg[2]  = 0;
        rig.connect();
        REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }));
        {
            std::lock_guard<std::mutex> l(rig.dev.mu);
            rig.dev.linkAckDelayMs = 150;  // from here on: the link probe's own ack must come inside its 100 ms
        }
        bool tripped = false;
        for (int i = 0; i < 20; ++i) {
            rig.push({0x90, static_cast<std::uint8_t>(0x30 + i), 0x7F});
            std::this_thread::sleep_for(std::chrono::milliseconds(20));
            tripped = tripped || rig.host.link().atMenu();
        }
        REQUIRE(waitUntil([&] {
            std::lock_guard<std::mutex> l(rig.dev.mu);
            return rig.dev.applied.size() == 20;
        }));
        CHECK_FALSE(tripped);
        CHECK_FALSE(rig.host.link().atMenu());
        CHECK(rig.dev.countExact("fifo:F0 2A 74 F7") >= 1);  // the last frame's ack came after the window had stopped
    }
    SECTION("every frame reported damaged") {
        Rig rig;
        rig.dev.menu    = false;
        rig.dev.linkRom = true;
        rig.dev.cfg[0]  = 69;
        rig.dev.cfg[2]  = 0;
        rig.connect();
        REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }));
        rig.push({0x90, 0x3C, 0x7F});
        REQUIRE(waitUntil([&] {
            std::lock_guard<std::mutex> l(rig.dev.mu);
            return rig.dev.applied.size() == 1;
        }));
        {
            std::lock_guard<std::mutex> l(rig.dev.mu);
            rig.dev.linkDamaged = true;
        }
        rig.push({0x90, 0x3E, 0x7F});
        const auto damagedAt = std::chrono::steady_clock::now();
        std::this_thread::sleep_for(std::chrono::milliseconds(1000));
        const std::uint64_t resends = rig.host.link().linkResends();
        std::this_thread::sleep_for(std::chrono::milliseconds(500));
        CHECK(rig.host.link().linkResends() > resends);  // the re-sends go on: the stall resumed on the probe's ack
        CHECK_FALSE(rig.host.link().atMenu());
        CHECK(rig.cart.connected());
        // A probe a second, not one a re-send: three in the 1.5 s the case means to wait, and one more for each second
        // a sleep that ran long added.
        const std::size_t probes = rig.dev.countExact("fifo:F0 2A 74 F7");
        const auto        waited = std::chrono::duration_cast<std::chrono::milliseconds>(
                                std::chrono::steady_clock::now() - damagedAt).count();
        CHECK(probes <= static_cast<std::size_t>(2 + waited / 1000));
    }
}

TEST_CASE("a recovered stall's trusted second ends when the window drains: a RESET after it trips in the timeout",
          "[n8][menu-guard]") {
    // A game with damaged acks earns the trusted second (its ack answered the stall's probe), and then its window
    // drains. On a lossy link that is most of the time, and a RESET in it must not stream into the menu for the second:
    // the next frame stalls at the link's 100 ms timeout and the guard's probe finds the menu.
    using Clock = std::chrono::steady_clock;
    Rig rig;
    rig.dev.menu    = false;
    rig.dev.linkRom = true;
    rig.dev.cfg[0]  = 69;
    rig.dev.cfg[2]  = 0;
    rig.connect();
    REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }));
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        rig.dev.linkDamaged = true;
    }
    const std::size_t probes = rig.dev.countExact("fifo:F0 2A 74 F7");
    rig.push({0x90, 0x3E, 0x7F});
    REQUIRE(waitUntil([&] { return rig.dev.countExact("fifo:F0 2A 74 F7") > probes; }, 2000));  // the stall's probe
    std::this_thread::sleep_for(std::chrono::milliseconds(50));  // its ack is heard: the second is earned
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        rig.dev.linkDamaged = false;  // the next re-send is acknowledged
    }
    REQUIRE(waitUntil([&] { return rig.host.link().linkOutstanding() == 0; }, 2000));
    CHECK_FALSE(rig.host.link().atMenu());
    rig.dev.resetToMenu();
    const auto t0 = Clock::now();
    rig.push({0x90, 0x41, 0x7F});
    REQUIRE(waitUntil([&] { return rig.host.link().atMenu(); }, 3000));
    CHECK(std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - t0).count() < 500);
}

TEST_CASE("a submission's menu probe on a raw stream has the game's running status written back after it",
          "[n8][menu-guard]") {
    // The probe is a SysEx, and a game's MIDI parser loses running status at its F0. The stream's tracker writes the
    // status back before a chunk that runs on it, but only for bytes it knows went out: a submission's probe is
    // N8Host's, written on the serial thread outside the stream's own turns, and is booked all the same.
    Rig rig;
    rig.host.link().setMenuCheck({});  // no guard: its own probes would have the status written back anyway
    rig.connectGame();
    rig.push({0x90, 0x3C, 0x7F});
    REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 3C 7F") == 1; }));
    Job job;
    std::string why;
    CHECK_FALSE(rig.submit(battery("dump"), job, &why));  // a game: refused, once the probe has gone unanswered
    CHECK(why == "the battery file can only be reached at the N8 menu: reset or power-cycle the console to it first");
    REQUIRE(rig.dev.countExact("fifo:F0 2A 74 F7") == 1);
    rig.push({0x3E, 0x00});  // a note-off by running status, as a bytes port may hand it over
    REQUIRE(waitUntil([&] { return rig.dev.count("fifo:3E 00") == 1; }));
    CHECK(rig.dev.count("fifo:90") == 2);  // the note-on, and its status written back alone
    CHECK(lastLogIndex(rig.dev, "fifo:F0 2A 74 F7") < lastLogIndex(rig.dev, "fifo:90"));
    CHECK(lastLogIndex(rig.dev, "fifo:90") < lastLogIndex(rig.dev, "fifo:3E 00"));
}

TEST_CASE("a menu busy past the probe's window answers its probes together: the job reads past the extra 'k' before "
          "its first command", "[n8][menu-guard]") {
    // The guard writes nothing at the menu, so the stretch begins with a submission's own probe: the menu is busy for
    // 150 ms from it, so that submission misses its 100 ms window and is refused as a game, and the menu then answers
    // every probe that came meanwhile, a few milliseconds apart. The 'k' the refused probe is owed comes in the retry's
    // window and the retry's own in the job's, so the job's own 'k' is still to come when its first command reads its
    // reply. The job reads past both answers before it sends a command.
    Rig rig;
    rig.connectGame();
    rig.dev.resetToMenu();
    REQUIRE(waitUntil([&] { return rig.host.link().atMenu(); }));
    int  busyStarts = 0;
    const auto submitTaken = [&](const JobRequest& r, Job& job) {
        {
            std::lock_guard<std::mutex> l(rig.dev.mu);
            busyStarts             = rig.dev.menuBusyStarts;
            rig.dev.menuBusyNextMs = 150;  // armed once: the first submission's own probe begins the stretch
        }
        for (int i = 0; i < 10; ++i) {
            if (rig.submit(r, job)) {
                std::lock_guard<std::mutex> l(rig.dev.mu);
                CHECK(rig.dev.menuBusyStarts == busyStarts + 1);  // the stretch began, once
                CHECK(i >= 1);                                     // and the first submission missed its window
                return true;
            }
            // The fake's read answers short at once for an answer that is not due in its window, where a port's waits
            // the window out: the retry waits it here, so that it comes inside the stretch, as it would on a port.
            std::this_thread::sleep_for(std::chrono::milliseconds(100));
        }
        return false;
    };
    SECTION("a dump reads its listing") {
        rig.dev.fileReadDelayMs = 30;  // the job is still reading when the late answer comes
        rig.dev.files[kGameBattery] = saveOf(1024, 21);
        for (int round = 0; round < 3; ++round) {
            Job job;
            REQUIRE(submitTaken(battery("dump"), job));
            REQUIRE(waitUntil([&] { return job.finished(); }, 8000));
            INFO("round " << round << ": " << job.error);
            CHECK(job.state.load() == Job::Done);
            CHECK(job.result == saveOf(1024, 21));
        }
    }
    SECTION("an upload leaves no empty file behind, and boots") {
        rig.dev.fileDelayMs = 30;
        Job job;
        REQUIRE(submitTaken(uploadOf(inesImage(1)), job));
        REQUIRE(waitUntil([&] { return job.finished(); }, 8000));
        INFO(job.error);
        CHECK(job.state.load() == Job::Done);
        std::lock_guard<std::mutex> l(rig.dev.mu);
        CHECK(rig.dev.booted == "usb-games/game.nes");
    }
}

TEST_CASE("a config read that timed out on a raw link leaves a tail the guard does not read as the menu's answer",
          "[n8][menu-guard]") {
    // Auto's volume write reads the config block, and a read that gives up leaves its reply in the input. On a raw
    // link the guard's scan reads the input every turn, and a 'k' (0x6B) in that block is the byte the menu answers
    // its probe with: the cart is running a game, which is not at its menu for it.
    FakeN8 dev;
    dev.menu    = false;
    dev.cfg[5]  = 0x6B;
    std::atomic<int> stalled{0};
    N8Host           host([&dev, &stalled](const std::string&) -> std::unique_ptr<PortTransport> {
                    return std::make_unique<LateCfgPort>(dev, stalled);
                }, [] { return std::vector<N8PortDto>{{"/dev/fake", true}}; }, tempDir());
    host.setPort("/dev/fake");
    host.connect(true);
    REQUIRE(host.link().isConnected());
    REQUIRE_FALSE(host.link().reliable());
    host.link().setLookaheadMs(0);
    const int before = stalled.load();
    host.setExpVol(100);
    host.setExpVol(N8Host::EXP_VOL_AUTO);  // a new generation at Auto: one config read, which the port stalls
    REQUIRE(waitUntil([&] { return stalled.load() > before; }));
    std::this_thread::sleep_for(std::chrono::milliseconds(100));  // a few turns of the guard's scan
    CHECK_FALSE(host.link().atMenu());
}

namespace {

// Bytes the cart says when a case tells it to, whole or in part: they are in the port's input from then on, for
// whichever read comes first.
struct Said {
    std::mutex mu;
    Bytes      bytes;
    void say(Bytes more) {
        std::lock_guard<std::mutex> l(mu);
        bytes = std::move(more);
    }
    bool heard() {
        std::lock_guard<std::mutex> l(mu);
        return bytes.empty();
    }
};

class SayingPort : public retroplug::test::FakeN8Port {
public:
    SayingPort(FakeN8& dev, Said& said) : FakeN8Port(dev), said_(said) {}
    std::size_t read(std::uint8_t* b, std::size_t n, std::uint32_t timeoutMs) override {
        {
            std::lock_guard<std::mutex> l(said_.mu);
            const std::size_t take = std::min(n, said_.bytes.size());
            if (take) {
                std::copy_n(said_.bytes.begin(), take, b);
                said_.bytes.erase(said_.bytes.begin(), said_.bytes.begin() + static_cast<std::ptrdiff_t>(take));
                return take;
            }
        }
        return FakeN8Port::read(b, n, timeoutMs);
    }

private:
    Said& said_;
};

}  // namespace

TEST_CASE("a scan left inside an ack is quiet for a read once the cart has said nothing for 250 ms",
          "[n8][link]") {
    FakeN8 dev;
    dev.menu    = false;
    dev.linkRom = true;
    dev.cfg[0]  = 69;
    Said              said;
    std::atomic<bool> quiet{false}, wantRead{false}, readRight{false};
    std::atomic<int>  reads{0};
    int               turnsSinceWanted = 0;  // serial thread
    N8Link            link([&](const std::string&) -> std::unique_ptr<PortTransport> {
        return std::make_unique<SayingPort>(dev, said);
    });
    link.setMenuCheck([](Edio&) { return 0; });  // a game: the guard is on, and its scan is what follows the ack
    link.setOnControl([&](Edio& edio, bool backChannelQuiet) {
        quiet = backChannelQuiet;
        // The read waits for a second quiet turn, so that what the cart said before it was asked for has had the
        // turn's own look at the input ahead of it.
        if (!wantRead || !backChannelQuiet || ++turnsSinceWanted < 2) return;
        std::uint8_t cfg[Edio::SIZE_CFG] = {0};
        readRight = edio.memRD(Edio::ADDR_CFG, cfg, sizeof cfg).ok() &&
                    std::equal(cfg, cfg + sizeof cfg, dev.cfg.begin());
        wantRead = false;
        ++reads;
    });
    REQUIRE(link.connect("/dev/fake"));
    REQUIRE(waitUntil([&] { return link.reliable() && quiet.load(); }));

    const auto saidAt = std::chrono::steady_clock::now();
    said.say({0xF5});  // half an ack, and then nothing: a cart reset right after the header
    REQUIRE(waitUntil([&] { return !quiet.load(); }));
    REQUIRE(waitUntil([&] { return quiet.load(); }, 2000));
    CHECK(std::chrono::steady_clock::now() - saidAt >= std::chrono::milliseconds(250));

    // The rest comes after all, late: it is still the ack's, so the 'k' in it is not the menu's answer, and a read made
    // after it gets the block alone.
    said.say({0x6B, 0x00});
    wantRead = true;
    REQUIRE(waitUntil([&] { return reads.load() == 1; }));
    CHECK(said.heard());
    CHECK(readRight.load());
    std::this_thread::sleep_for(std::chrono::milliseconds(50));  // turns for a 'k' wrongly heard to act on
    CHECK_FALSE(link.atMenu());
    CHECK(quiet.load());
}
