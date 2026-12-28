// Guards the note-offs a leaving cart node's held notes get from the serial thread (N8Link, over FakeN8), behind what
// the node pushed; a handover releases only the notes the leaving node left, not a key the new one struck; a menu
// episode leaves no release waiting behind the chunks it dropped; and a clock between a message's halves is not a
// message boundary.
//
// The jobs and the pause they run in are N8CartJobs.test.cpp's; the rig is CartRig.hpp's.
#include <catch2/catch_test_macros.hpp>

#include <chrono>
#include <cstdint>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "CartRig.hpp"
#include "FakeJobs.hpp"
#include "N8TestUtil.hpp"
#include "n8/CartLink.hpp"

using rp::n8::test::Job;
using Bytes = std::vector<std::uint8_t>;
using rp::n8::test::Rig;
using rp::n8::test::kGameBattery;
using rp::n8::test::saveOf;
using rp::n8::test::battery;
using rp::n8::test::waitUntil;
using rp::n8::test::logIndex;
using rp::n8::test::lastLogIndex;

namespace {

// The notes a cart node hands its link when it leaves the plan: 60 on channel 1 and 67 on channel 2.
rp::n8::CartNotes heldNotes() {
    rp::n8::CartNotes notes;
    notes.set(60);
    notes.set(128 + 67);
    return notes;
}

}  // namespace

TEST_CASE("the notes a leaving cart node held get their note-offs from the serial thread, behind what it pushed",
          "[n8][cart-release]") {
    SECTION("raw: after a note-on still waiting for its release time") {
        Rig rig;
        rig.connectGame();
        // The note-on is due 200 ms out (a lookahead and a late frame), so it is still in the ring when the node's
        // destroy hands over its books: its note-off must not overtake it.
        const Bytes on{0x90, 0x3C, 0x7F};
        rig.cart.push(9600, on.data(), on.size(), false, 48000.0);
        rig.cart.releaseNotes(heldNotes());
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:81 43 00") == 1; }));
        CHECK(rig.dev.count("fifo:80 3C 00") == 1);
        CHECK(logIndex(rig.dev, "fifo:90 3C 7F") < logIndex(rig.dev, "fifo:80 3C 00"));
        CHECK(rig.cart.connected());
        std::this_thread::sleep_for(std::chrono::milliseconds(30));
        CHECK(rig.dev.count("fifo:80 3C 00") == 1);  // once
    }
    SECTION("framed: the reliable link delivers them in order, as any message") {
        Rig rig;
        rig.dev.menu    = false;
        rig.dev.linkRom = true;  // BlipToaster, which answers the probe
        rig.connect();
        REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }));
        rig.push({0x90, 0x3C, 0x7F});
        rig.cart.releaseNotes(heldNotes());
        REQUIRE(waitUntil([&] {
            std::lock_guard<std::mutex> l(rig.dev.mu);
            return rig.dev.applied.size() == 3;
        }));
        std::lock_guard<std::mutex> l(rig.dev.mu);
        CHECK(rig.dev.applied[0] == Bytes{0x90, 0x3C, 0x7F});
        CHECK(rig.dev.applied[1] == Bytes{0x80, 0x3C, 0x00});
        CHECK(rig.dev.applied[2] == Bytes{0x81, 0x43, 0x00});
    }
    SECTION("a job's pause: nothing is written while the cart is at its menu") {
        Rig rig;
        rig.dev.files[kGameBattery] = saveOf(3000, 7);
        rig.dev.fileReadDelayMs     = 20;
        rig.connect();  // the menu, where a battery job runs
        Job job;
        REQUIRE(rig.submit(battery("dump"), job));
        REQUIRE(waitUntil([&] { return rig.dev.count("file-rd") > 0; }));
        rig.cart.releaseNotes(heldNotes());
        std::this_thread::sleep_for(std::chrono::milliseconds(30));
        CHECK(rig.dev.count("fifo:8") == 0);
        REQUIRE(waitUntil([&] { return job.finished(); }));
        CHECK(job.state.load() == Job::Done);
        CHECK(rig.dev.count("file-rd") == 6);
        // The release was refused: the guard has the menu, and releaseNotes stops at its first line there (a menu
        // holds no notes of ours, and its FIFO is a command parser). Nothing of it reached the cart, before or after
        // the job.
        CHECK(rig.dev.count("fifo:8") == 0);
    }
    SECTION("a job's pause with the guard off: nothing while it holds the port, all on the first turn after it") {
        // The same episode with no menu guard (a fake device's, or a case that turned it off): the cart reads connected
        // at its menu, so the release queues, and the job's pause is the only thing that may use the port until it is
        // done. This is the coverage the guard took away, since with it on every job runs at the menu.
        Rig rig;
        rig.dev.files[kGameBattery] = saveOf(3000, 7);
        rig.dev.fileReadDelayMs     = 20;
        rig.host.link().setMenuCheck({});
        rig.connect();
        Job job;
        REQUIRE(rig.submit(battery("dump"), job));
        REQUIRE(waitUntil([&] { return rig.dev.count("file-rd") > 0; }));
        rig.cart.releaseNotes(heldNotes());
        std::this_thread::sleep_for(std::chrono::milliseconds(30));
        CHECK(rig.dev.count("fifo:8") == 0);  // nothing inside the pause: only the job's own traffic uses the port
        REQUIRE(waitUntil([&] { return job.finished(); }));
        CHECK(job.state.load() == Job::Done);
        CHECK(rig.dev.count("file-rd") == 6);
        // Both note-offs go in the first streaming turn but are written one after the other, so the wait holds both:
        // checking the second the moment the first appears raced it on a slow runner (macOS CI, run 48162351366).
        REQUIRE(waitUntil([&] {
            return rig.dev.count("fifo:80 3C 00") == 1 && rig.dev.count("fifo:81 43 00") == 1;
        }));
    }
    SECTION("a disconnect writes a release still waiting before the port closes; a link that is down drops one") {
        Rig rig;
        rig.connectGame();
        // A note-on due a second out never goes (the disconnect throws the ring away), and the release does not wait
        // for it: a note-off for a note that never sounded is harmless, a held one left behind is not.
        const Bytes on{0x90, 0x3C, 0x7F};
        rig.cart.push(48000, on.data(), on.size(), false, 48000.0);
        rig.cart.releaseNotes(heldNotes());
        rig.host.connect(false);
        CHECK(rig.dev.count("fifo:80 3C 00") == 1);
        CHECK(rig.dev.count("fifo:81 43 00") == 1);
        CHECK(rig.dev.count("fifo:90") == 0);

        // Down: nothing runs to write it, and the next connect does not either (the console it reaches may have been
        // power-cycled since, and a cart node that still drives it keeps its own books).
        rig.cart.releaseNotes(heldNotes());
        rig.connectGame();
        std::this_thread::sleep_for(std::chrono::milliseconds(30));
        CHECK(rig.dev.count("fifo:80 3C 00") == 1);
    }
}

TEST_CASE("a handover releases only the notes the leaving node left, not a key the new one struck",
          "[n8][cart-release]") {
    // A cart node's destroy runs on the control thread after the plan swap, so the node taking over has already pushed.
    // Its release therefore waits behind the LEAVING node's own last push (CartLink::pushMark) instead of behind
    // everything pushed so far, and a key the new node struck since is skipped: a per-key holder count would be wrong
    // (a node forwards the DAW's duplicate note-ons, so a count would rise and never come down), which is why the link
    // keeps the index of the chunk whose note-on it last wrote for each key.
    SECTION("raw: the new node struck one of the keys the old one held") {
        Rig rig;
        rig.connectGame();
        rig.push({0x90, 0x3C, 0x7F});  // the leaving node, key 60
        rig.push({0x90, 0x43, 0x7F});  // ... and key 67
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 43 7F") == 1; }));
        const std::uint64_t mark = rig.cart.pushMark();
        rig.push({0x90, 0x3C, 0x7F});  // the node taking over, on a key the old one held
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 3C 7F") == 2; }));
        rig.cart.releaseNotes(heldNotes(), mark);
        // Key 67 is the leaving node's alone, so its note-off goes; key 60 is the new node's, so none is written.
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:81 43 00") == 1; }));
        std::this_thread::sleep_for(std::chrono::milliseconds(30));
        CHECK(rig.dev.count("fifo:80 3C 00") == 0);
        CHECK(rig.dev.count("fifo:81 43 00") == 1);
        CHECK(rig.cart.connected());
    }
    SECTION("raw: the new node's note-on is still waiting for its release time when the release runs") {
        Rig rig;
        rig.connectGame();
        rig.push({0x90, 0x3C, 0x7F});
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 3C 7F") == 1; }));
        const std::uint64_t mark = rig.cart.pushMark();
        // 200 ms out at 48 kHz: the node taking over's note-on is still in the ring, so the release goes out ahead of
        // it, and the wire reads on, off, on - the key sounds, as the new node meant it to.
        const Bytes on{0x90, 0x3C, 0x7F};
        rig.cart.push(9600, on.data(), on.size(), false, 48000.0);
        rig.cart.releaseNotes(heldNotes(), mark);
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 3C 7F") == 2; }));
        CHECK(rig.dev.count("fifo:80 3C 00") == 1);
        CHECK(lastLogIndex(rig.dev, "fifo:80 3C 00") < lastLogIndex(rig.dev, "fifo:90 3C 7F"));
        CHECK(rig.dev.count("fifo:81 43 00") == 1);
    }
    SECTION("raw: a release waits for a SysEx the bytes port split across chunks") {
        Rig rig;
        rig.connectGame();
        // A node's bytes port can hand over half a SysEx: the cart's parser is inside a message until the F7, so a
        // note-off written between the halves is payload, not a message, and the key it meant to release stays down.
        rig.push({0xF0, 0x7E, 0x7F});  // the first half: F0 and two of its data bytes
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:F0 7E 7F") == 1; }));
        rig.cart.releaseNotes(heldNotes());
        // The tail at once, so the two halves are well inside the link's mid-message bound whatever the runner: a sleep
        // here could outlast it on a stalled one, and the gate would let the release out first (that is what the bound
        // is for, so it is the case's own timing, not the link's, that this keeps out of the way).
        rig.push({0x09, 0x01, 0xF7});  // and its tail, which completes it
        // Both note-offs go in one turn, written one after the other: the wait holds both (macOS CI, run 48233215917).
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:80 3C 00") == 1 && rig.dev.count("fifo:81 43 00") == 1; }));
        CHECK(lastLogIndex(rig.dev, "fifo:09 01 F7") < lastLogIndex(rig.dev, "fifo:80 3C 00"));
    }
    SECTION("raw: a status byte ends a SysEx that never got its F7") {
        // A SysEx ends at any non-real-time status byte, as it does on the wire and in the framed sender's own feed.
        // Treated as still open, the tracker swallows every later byte for the rest of the connection, so every later
        // release waits out the mid-message bound instead of going at a boundary the cart is really at.
        Rig rig;
        rig.connectGame();
        rig.push({0xF0, 0x7E, 0x7F});  // a head whose tail is never coming
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:F0 7E 7F") == 1; }));
        rig.push({0x90, 0x3C, 0x7F});  // a new status: it cuts the SysEx short and is a message of its own
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 3C 7F") == 1; }));
        // A release now has nothing open to wait for, and goes at the next turn. Read as still inside a SysEx it goes
        // only when the bound runs out (a quarter of a second), which is what the short wait below tells apart.
        rig.cart.releaseNotes(heldNotes());
        // Both note-offs go in that turn, written one after the other, so the wait holds both inside the bound.
        CHECK(waitUntil([&] {
            return rig.dev.count("fifo:80 3C 00") == 1 && rig.dev.count("fifo:81 43 00") == 1;
        }, 150));
    }
    SECTION("raw: running status: a data byte continues the last channel message") {
        // A message's status need not be repeated when the one before it is a channel message, and a bytes port may
        // hand over part of one: a data byte where a status would stand continues the last channel status. Read as
        // "no status", the tracker reports a boundary in the middle of that message, and a release written there is
        // its data.
        Rig rig;
        rig.connectGame();
        rig.push({0x90, 0x3C, 0x7F, 0x3E});  // a note-on, then the note and velocity of a running-status one
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 3C 7F 3E") == 1; }));
        rig.cart.releaseNotes(heldNotes());
        std::this_thread::sleep_for(std::chrono::milliseconds(30));
        CHECK(rig.dev.count("fifo:80 3C 00") == 0);  // held: the second message is not finished
        rig.push({0x7F});                             // the velocity that completes it
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:80 3C 00") == 1; }));
        CHECK(lastLogIndex(rig.dev, "fifo:7F") < lastLogIndex(rig.dev, "fifo:80 3C 00"));
        CHECK(rig.dev.count("fifo:81 43 00") == 1);
    }
    SECTION("raw: running status a release interrupts: the stream's status goes out again before its next chunk") {
        // A release is the link's own message, so it leaves the cart's parser repeating the note-off's status (8n). The
        // bytes port may hand over a run of messages that repeat their status by running status, so the stream's next
        // chunk can be data bytes alone, and the cart (and the tracker, which follows the same rule) would read them
        // as note-offs of its own. The status the stream was running on is written again, alone, first: a status with
        // no data yet is no message, and both parsers read the chunk as the stream meant it.
        Rig rig;
        rig.connectGame();
        // Four programme changes, the last of them still running on C0 at the chunk's end (a message is a status and
        // its one data byte, so the eight bytes land on message boundaries and the ninth continues C0).
        rig.push({0xC0, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07});
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:C0 01 02 03 04 05 06 07") == 1; }));
        rig.cart.releaseNotes(heldNotes());
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:81 43 00") == 1; }));
        rig.push({0x08});  // the ninth message's own byte, under running status
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:08") == 1; }));
        CHECK(rig.dev.count("fifo:C0") == 2);  // the chunk's own run, and the one written back for it
        CHECK(lastLogIndex(rig.dev, "fifo:C0") > lastLogIndex(rig.dev, "fifo:80 3C 00"));  // after the releases
        CHECK(lastLogIndex(rig.dev, "fifo:C0") < lastLogIndex(rig.dev, "fifo:08"));
    }
    SECTION("raw: a SysEx cuts the message it interrupts, so a release need not wait out the bound") {
        // A status byte ends a message the parser was inside and starts its own, so an F0 behind half a note-on leaves
        // nothing open behind the SysEx: the note-on is gone from the wire. Counted as still owed once the F7 has
        // closed the SysEx, the tracker reports a message open for the rest of its bound and holds a release that the
        // cart would read as a message of its own at once.
        Rig rig;
        rig.connectGame();
        rig.push({0x90, 0x3C});  // half a note-on
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 3C") == 1; }));
        rig.push({0xF0, 0x7E, 0x7F, 0xF7});  // a SysEx, which cuts it short on the wire
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:F0 7E 7F F7") == 1; }));
        rig.cart.releaseNotes(heldNotes());
        // The SysEx is over and nothing is open behind it, so the note-offs go at the next turn rather than when the
        // mid-message bound (250 ms) runs out: the short wait below is what tells those apart.
        // Both note-offs go in that turn but are written one after the other, so the wait holds both: checking the second
        // the moment the first appears raced it on a slow runner (Windows CI, run 47557425919).
        CHECK(waitUntil([&] {
            return rig.dev.count("fifo:80 3C 00") == 1 && rig.dev.count("fifo:81 43 00") == 1;
        }, 150));
        CHECK(lastLogIndex(rig.dev, "fifo:F0 7E 7F F7") < lastLogIndex(rig.dev, "fifo:80 3C 00"));
    }
    SECTION("framed: a release between a split SysEx's halves still delivers the whole SysEx") {
        Rig rig;
        rig.dev.menu    = false;
        rig.dev.linkRom = true;  // BlipToaster, which answers the probe
        rig.connect();
        REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }));
        // The sender holds the first half until its F7 and has written nothing yet, which is exactly the window in
        // which the raw path's gate reads a boundary and a framed release used to be read INTO the held message: its
        // status cut the SysEx short, its bytes came out as spurious note-offs, and the tail was parsed as running
        // status. The release is framed whole instead, and the sender's own parser is left as it was.
        rig.push({0xF0, 0x7E, 0x7F});
        std::this_thread::sleep_for(std::chrono::milliseconds(30));  // the serial thread has fed the half to the sender
        rig.cart.releaseNotes(heldNotes());
        REQUIRE(waitUntil([&] {
            std::lock_guard<std::mutex> l(rig.dev.mu);
            return rig.dev.applied.size() == 2;  // the keys' note-offs, ahead of the SysEx they may not join
        }));
        rig.push({0x09, 0x01, 0xF7});  // its tail, which completes it
        REQUIRE(waitUntil([&] {
            std::lock_guard<std::mutex> l(rig.dev.mu);
            return rig.dev.applied.size() == 3;
        }));
        std::this_thread::sleep_for(std::chrono::milliseconds(30));
        std::lock_guard<std::mutex> l(rig.dev.mu);
        REQUIRE(rig.dev.applied.size() == 3);  // and nothing else was framed out of it
        CHECK(rig.dev.applied[0] == Bytes{0x80, 0x3C, 0x00});
        CHECK(rig.dev.applied[1] == Bytes{0x81, 0x43, 0x00});
        CHECK(rig.dev.applied[2] == Bytes{0xF0, 0x7E, 0x7F, 0x09, 0x01, 0xF7});
        CHECK_FALSE(rig.dev.applied[2] == Bytes{0x80, 0x09, 0x01});  // no note-off read out of the tail
    }
    SECTION("framed: the reliable link delivers the same order") {
        Rig rig;
        rig.dev.menu    = false;
        rig.dev.linkRom = true;  // BlipToaster, which answers the probe
        rig.connect();
        REQUIRE(waitUntil([&] { return rig.host.link().reliable(); }));
        rig.push({0x90, 0x3C, 0x7F});
        rig.push({0x90, 0x43, 0x7F});
        REQUIRE(waitUntil([&] {
            std::lock_guard<std::mutex> l(rig.dev.mu);
            return rig.dev.applied.size() == 2;
        }));
        const std::uint64_t mark = rig.cart.pushMark();
        rig.push({0x90, 0x3C, 0x7F});
        REQUIRE(waitUntil([&] {
            std::lock_guard<std::mutex> l(rig.dev.mu);
            return rig.dev.applied.size() == 3;
        }));
        rig.cart.releaseNotes(heldNotes(), mark);
        REQUIRE(waitUntil([&] {
            std::lock_guard<std::mutex> l(rig.dev.mu);
            return rig.dev.applied.size() == 4;
        }));
        std::this_thread::sleep_for(std::chrono::milliseconds(30));
        std::lock_guard<std::mutex> l(rig.dev.mu);
        REQUIRE(rig.dev.applied.size() == 4);  // and the second note for key 60 never comes
        CHECK(rig.dev.applied[3] == Bytes{0x81, 0x43, 0x00});
        for (const Bytes& m : rig.dev.applied) {
            const bool cutsKey60 = (m[0] & 0xF0) == 0x80 && m[1] == 0x3C;
            CHECK_FALSE(cutsKey60);
        }
    }
}

TEST_CASE("a menu episode does not leave a release waiting behind the chunks it dropped", "[n8][cart-release]") {
    // The guard drops the ring at the menu, and a release waits until the serial thread has taken that many chunks off
    // it (chunksWritten_ reaching the push count it was asked at). A chunk the guard drops is a chunk gone, so the
    // count has to include it: otherwise every later release on this connection waits for chunks nobody will push - the
    // console holding a tone until the link ends - and every later handover reads the new node's note-on as older than
    // the mark it waits behind, which is the key-cutting bug this release exists to stop.
    SECTION("raw: the leaving node's last push never went, so its release waits for a count that includes it") {
        Rig rig;
        rig.connectGame();
        // Still in the ring when the console goes to its menu: the lookahead keeps it there, and the trip drops it.
        rig.host.link().setLookaheadMs(1000);
        rig.push({0x90, 0x3C, 0x7F});
        {
            std::lock_guard<std::mutex> l(rig.dev.mu);
            rig.dev.menu = true;  // the menu, and the chunk in flight is dropped with the ring
        }
        REQUIRE(waitUntil([&] { return rig.host.link().atMenu(); }));
        REQUIRE(waitUntil([&] { return !rig.cart.connected(); }));
        // A game booted from the cart's own browser, which is the state read back a game again. The fake clears the
        // block while the OS loads, so the guard leaves whether its reference read lands before or during the start.
        rig.dev.startFromBrowser(69, 300);
        // The guard leaves the menu on the config block alone: the new block, settled for half a second.
        REQUIRE(waitUntil([&] { return rig.cart.connected(); }, 5000));
        rig.host.link().setLookaheadMs(0);
        rig.push({0x90, 0x3E, 0x7F});  // one chunk written after the trip, so the ring is empty again
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 3E 7F") == 1; }));
        // The node that pushed it leaves with no successor (the setting off, the system removed): its release waits for
        // every push, and every push has gone, dropped or written, so the note-offs go.
        rig.cart.releaseNotes(heldNotes());
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:80 3C 00") == 1 && rig.dev.count("fifo:81 43 00") == 1; }));
    }
    SECTION("raw: a handover after the trip still keeps the new node's key") {
        Rig rig;
        rig.connectGame();
        rig.host.link().setLookaheadMs(1000);
        rig.push({0x90, 0x3C, 0x7F});  // the leaving node, key 60, still in the ring at the trip
        const std::uint64_t mark = rig.cart.pushMark();
        {
            std::lock_guard<std::mutex> l(rig.dev.mu);
            rig.dev.menu = true;
        }
        REQUIRE(waitUntil([&] { return rig.host.link().atMenu(); }));
        // The block is cleared while the game loads: seen however the guard's reference read lands.
        rig.dev.startFromBrowser(69, 300);
        // The guard leaves the menu on the config block alone: the new block, settled for half a second.
        REQUIRE(waitUntil([&] { return rig.cart.connected(); }, 5000));
        rig.host.link().setLookaheadMs(0);
        rig.push({0x90, 0x3C, 0x7F});  // the node taking over, on the key the old one held
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 3C 7F") == 1; }));
        rig.cart.releaseNotes(heldNotes(), mark);
        REQUIRE(waitUntil([&] { return rig.dev.count("fifo:81 43 00") == 1; }));  // the old node's other key went
        std::this_thread::sleep_for(std::chrono::milliseconds(30));
        CHECK(rig.dev.count("fifo:80 3C 00") == 0);  // and the new node's is still down
        CHECK(rig.cart.connected());
    }
}

TEST_CASE("a clock between a message's halves is not a message boundary", "[n8][cart-release]") {
    // A real-time byte (0xF8 and up) may stand between any two bytes of a message without ending it, so the tracker of
    // what the cart's parser is inside must step over one. Read as a status it would look like a boundary, and a
    // leaving node's note-off written there would land inside the message as its payload.
    using Clock = std::chrono::steady_clock;
    Rig rig;
    rig.connectGame();
    const auto opened = Clock::now();
    rig.push({0x90, 0x3C});  // half a note-on: the parser is inside a message
    REQUIRE(waitUntil([&] { return rig.dev.count("fifo:90 3C") == 1; }));
    rig.push({0xF8});  // a clock
    REQUIRE(waitUntil([&] { return rig.dev.count("fifo:F8") == 1; }));
    rig.cart.releaseNotes(heldNotes());
    std::this_thread::sleep_for(std::chrono::milliseconds(30));
    // Held: the message is not finished. Only for the 250 ms a message may stay open (kMidMessageNs), past which its
    // notes go anyway, for a node that died mid-message: a machine whose waits above took that long has seen that,
    // rightly, and asks nothing here.
    const std::size_t released = rig.dev.count("fifo:80 3C 00");
    if (std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - opened).count() < 240)
        CHECK(released == 0);
    rig.push({0x7F});                             // its tail, which completes it
    REQUIRE(waitUntil([&] { return rig.dev.count("fifo:80 3C 00") == 1 && rig.dev.count("fifo:81 43 00") == 1; }));
}
