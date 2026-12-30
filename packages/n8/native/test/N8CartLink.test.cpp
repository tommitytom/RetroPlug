// Guards the cart device link rp.host.devices/2 hands rp.n8.nes (n8/desktop/N8CartLink.hpp), over a real N8Host and its
// N8Link: a push reaches the cart as the FIFO bytes the timed scheduler writes, timed at the block's rate; a push
// with no cart loses its bytes and is counted; the expansion volume a node's param drives goes out through the link's
// control path and again on every connect; and the connected state is the link's own.
//
// FakeN8's port answers the Edio commands the link writes and the cart records every byte: no `serial` lib, no
// hardware. The link's reliable-link probe is off (setLinkAllowed), so the wire holds only what a push
// and a control write put there.
#include <catch2/catch_test_macros.hpp>

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <filesystem>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

#include "FakeJobs.hpp"
#include "N8TestUtil.hpp"
#include "n8/Edio.hpp"
#include "n8/desktop/N8CartLink.hpp"
#include "n8/desktop/N8Host.hpp"
#include "n8/CartLink.hpp"

using rp::n8::Edio;
using retroplug::N8CartLink;
using retroplug::N8Host;
using retroplug::N8Link;
using retroplug::N8PortDto;
using retroplug::test::factoryFor;
using rp::n8::test::expVolWrites;
using rp::n8::test::FakeN8;
using rp::n8::test::memWrFrame;
using rp::n8::test::runGame;
using rp::n8::test::waitForExpVolWrites;

namespace {

N8Host::PortLister noPorts() {
    return [] { return std::vector<N8PortDto>{}; };
}

std::string tempCfgDir() {
    const auto dir = std::filesystem::temp_directory_path() / "rp-n8-cart-link-test";
    std::filesystem::create_directories(dir);
    std::filesystem::remove(dir / "n8.cfg");  // start clean
    return dir.string();
}

// Wait for the wire to hold `n` bytes: the serial thread writes each chunk at its scheduled moment, so a test reads
// after the block it pushed in rather than during it.
bool waitForBytes(FakeN8& dev, std::size_t n) {
    for (int i = 0; i < 2000; ++i) {
        if (dev.wire().size() >= n) return true;
        std::this_thread::sleep_for(std::chrono::milliseconds(1));
    }
    return false;
}

bool waitForExpVolValue(FakeN8& dev, int value) {
    for (int i = 0; i < 2000; ++i) {
        const auto values = expVolWrites(dev.wire());
        if (!values.empty() && values.back() == value) return true;
        std::this_thread::sleep_for(std::chrono::milliseconds(1));
    }
    return false;
}

}  // namespace

TEST_CASE("N8CartLink: a push reaches the cart as FIFO writes, timed at the block's rate", "[n8]") {
    FakeN8 dev;
    runGame(dev);
    N8Host     host(factoryFor(dev), noPorts(), tempCfgDir());
    host.link().setLinkAllowed(false);  // no probe: the wire below is the pushes alone
    host.link().setMenuCheck({});       // nor a menu guard: its own probes would be among the wire this counts
    REQUIRE(host.link().connect("fake"));
    N8CartLink link(host);
    REQUIRE(link.connected());
    const std::size_t base = dev.wire().size();  // what connect put there: the pushes are the tail

    // Two one-byte pushes, the second 1 ms into the block at 48 kHz: the link's scheduler releases each at its offset,
    // so both are on the wire once the later one is due.
    const std::uint8_t first[1]  = {0x90};
    const std::uint8_t second[1] = {0x80};
    link.push(0, first, 1, false, 48000.0);
    link.push(48, second, 1, true, 48000.0);

    const auto firstFrame  = memWrFrame(Edio::ADDR_FIFO, 0x90);
    const auto secondFrame = memWrFrame(Edio::ADDR_FIFO, 0x80);
    REQUIRE(waitForBytes(dev, base + firstFrame.size() + secondFrame.size()));
    // The frames the pushes must put on the wire, after everything connect wrote (the status handshake, and the config
    // block the expansion volume's Auto reads off the running cart).
    const auto wire = dev.wire();
    REQUIRE(wire.size() == base + firstFrame.size() + secondFrame.size());
    CHECK(std::equal(firstFrame.begin(), firstFrame.end(), wire.begin() + static_cast<std::ptrdiff_t>(base)));
    CHECK(std::equal(secondFrame.begin(), secondFrame.end(),
                     wire.begin() + static_cast<std::ptrdiff_t>(base + firstFrame.size())));
    // `flush` is not a byte on the wire: on the physical side the arm byte is the barrier the emulated flag stands for.
    CHECK(link.dropped() == 0);
}

TEST_CASE("N8CartLink: a push with no cart loses its bytes and says so", "[n8]") {
    FakeN8 dev;
    runGame(dev);
    N8Host     host(factoryFor(dev), noPorts(), tempCfgDir());
    N8CartLink link(host);
    REQUIRE_FALSE(link.connected());

    const std::uint8_t bytes[3] = {0x90, 0x40, 0x7F};
    link.push(0, bytes, sizeof bytes, false, 48000.0);
    link.push(0, bytes, sizeof bytes, false, 48000.0);
    CHECK(link.dropped() == 2);
    CHECK(dev.wire().empty());
}

TEST_CASE("N8CartLink: the expansion volume goes out on a live link and again on every connect", "[n8]") {
    FakeN8 dev;
    runGame(dev);
    N8Host     host(factoryFor(dev), noPorts(), tempCfgDir());
    host.link().setLinkAllowed(false);

    // Set before the link comes up: the connect path applies it, the way the project's knob reaches a cart plugged in
    // afterwards.
    N8CartLink link(host);
    link.setExpansionVolume(200);
    REQUIRE(host.link().connect("fake"));
    REQUIRE(waitForExpVolWrites(dev, 1));
    CHECK(expVolWrites(dev.wire()) == std::vector<int>{200});

    // Moved on a live link: posted through the serial thread, without tearing the stream down.
    link.setExpansionVolume(64);
    REQUIRE(waitForExpVolWrites(dev, 2));
    CHECK(expVolWrites(dev.wire()) == std::vector<int>{200, 64});

    // And a reconnect re-applies the standing value.
    host.link().disconnect();
    REQUIRE(host.link().connect("fake"));
    REQUIRE(waitForExpVolWrites(dev, 3));
    CHECK(expVolWrites(dev.wire()) == std::vector<int>{200, 64, 64});
}

TEST_CASE("N8CartLink: the expansion volume may be set from another thread while the link streams", "[n8]") {
    FakeN8 dev;
    runGame(dev);
    N8Host     host(factoryFor(dev), noPorts(), tempCfgDir());
    host.link().setLinkAllowed(false);
    N8CartLink link(host);
    link.setExpansionVolume(64);  // an explicit standing value: this fake cart reports no expansion-audio mapper, so
                                  // Auto would write nothing and there would be no connect-time baseline below
    REQUIRE(host.link().connect("fake"));
    REQUIRE(waitForExpVolWrites(dev, 1));

    // The value is an atomic and a generation the serial thread consumes, so a knob on any thread (a cart node's param
    // runs on the block thread) neither locks nor allocates here. Many changes from another thread, then a final one:
    // the serial thread must end on the final value, whatever it wrote on the way.
    std::thread writer([&link] {
        for (int v = 0; v < 64; ++v) link.setExpansionVolume(v);
        link.setExpansionVolume(200);
    });
    writer.join();
    REQUIRE(waitForExpVolValue(dev, 200));
    const auto values = expVolWrites(dev.wire());
    CHECK(values.back() == 200);
}

TEST_CASE("N8CartLink: a control write the port refuses is retried, and never takes the link down", "[n8]") {
    FakeN8 dev;
    runGame(dev);
    dev.refuseExpVolWrites = 1;  // the standing value's connect-time write dies on the wire
    N8Host host(factoryFor(dev), noPorts(), tempCfgDir());
    host.link().setLinkAllowed(false);
    N8CartLink link(host);
    link.setExpansionVolume(200);
    REQUIRE(host.link().connect("fake"));  // a config write that fails must not fail the MIDI link
    // The generation is marked applied only after a write succeeds, so the serial thread's next control turn writes the
    // standing value again.
    REQUIRE(waitForExpVolWrites(dev, 1));
    CHECK(expVolWrites(dev.wire()) == std::vector<int>{200});
    CHECK(link.connected());
    {
        std::lock_guard<std::mutex> l(dev.mu);
        CHECK(dev.expVolAttempts == 2);
    }
}

TEST_CASE("N8CartLink: a control write that keeps failing is retried about once a second, not every turn", "[n8]") {
    FakeN8 dev;
    runGame(dev);
    dev.refuseExpVolWrites = 1'000'000;  // a port that is open but refuses every config write
    N8Host host(factoryFor(dev), noPorts(), tempCfgDir());
    host.link().setLinkAllowed(false);
    N8CartLink link(host);
    link.setExpansionVolume(64);
    const auto connectedAt = std::chrono::steady_clock::now();
    REQUIRE(host.link().connect("fake"));
    std::this_thread::sleep_for(std::chrono::milliseconds(400));
    int attempts;
    {
        std::lock_guard<std::mutex> l(dev.mu);
        attempts = dev.expVolAttempts;
    }
    const auto waited =
        std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - connectedAt).count();
    // Two in 400 ms: the connect-time one, then the serial thread's first turn. The rest of the second waits, so a
    // wedged-but-open port cannot take the link's turns (and its config reads) from the MIDI stream. The bound counts
    // the time actually waited: a sleep that ran past a second (a loaded runner's can) has seen a retry a second.
    CHECK(attempts >= 1);
    CHECK(attempts <= 2 + waited / 1000);
    CHECK(link.connected());
    // And it is a pause, not a stop: the next attempt comes about a second after the failure it followed.
    std::this_thread::sleep_for(std::chrono::milliseconds(1200));
    {
        std::lock_guard<std::mutex> l(dev.mu);
        CHECK(dev.expVolAttempts >= 3);
    }
}

TEST_CASE("N8CartLink: a submission's menu probe takes a turn of its own, not the failed write's wait", "[n8]") {
    FakeN8 dev;
    runGame(dev);
    dev.refuseExpVolWrites = 1'000'000;  // a port that is open but refuses every config write
    N8Host host(factoryFor(dev), noPorts(), tempCfgDir());
    host.link().setLinkAllowed(false);
    N8CartLink link(host);
    link.setExpansionVolume(64);
    REQUIRE(host.link().connect("fake"));
    // The connect-time write dies and the retry interval is a second. A probe that waited behind it would be refused
    // "the cart's port failed the menu's probe" after its own 1 s deadline, on a cart whose port answers.
    std::this_thread::sleep_for(std::chrono::milliseconds(50));
    rp::n8::test::JobRequest r;
    r.nodeId     = "cart";
    r.capability = RP_SYSTEM_SRAM_INTERFACE;
    r.op         = "dump";
    r.name       = "game.nes";
    rp::n8::test::Job job;
    char              why[256] = {};
    const auto        t0 = std::chrono::steady_clock::now();
    CHECK_FALSE(link.submitJob(rp::n8::test::requestView(r), rp::n8::test::handle(&job), rp::n8::test::jobReports(),
                               &link, why, sizeof why));
    CHECK(std::string(why) ==
          "the battery file can only be reached at the N8 menu: reset or power-cycle the console to it first");
    const auto took =
        std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - t0).count();
    CHECK(took < 500);
}

TEST_CASE("N8CartLink: the last node to release the link puts the expansion volume back to the cart's own", "[n8]") {
    FakeN8 dev;
    runGame(dev, 69);  // Sunsoft 5B: a cart with its own sound chip, so Auto writes unity
    N8Host host(factoryFor(dev), noPorts(), tempCfgDir());
    host.link().setLinkAllowed(false);
    N8CartLink link(host);
    link.acquire();
    link.setExpansionVolume(64);
    REQUIRE(host.link().connect("fake"));
    REQUIRE(waitForExpVolWrites(dev, 1));
    CHECK(expVolWrites(dev.wire()) == std::vector<int>{64});

    // One node still drives the cart while the other releases: the register keeps the level it was given, and the
    // release writes nothing - a reset here would be a write of its own, which the wire below would hold.
    link.acquire();
    link.release();
    std::this_thread::sleep_for(std::chrono::milliseconds(50));  // several serial turns: a reset would have gone out
    CHECK(expVolWrites(dev.wire()) == std::vector<int>{64});
    link.setExpansionVolume(96);
    REQUIRE(waitForExpVolValue(dev, 96));
    CHECK(expVolWrites(dev.wire()) == std::vector<int>{64, 96});

    // The last release: nothing in any plan drives the cart, so the register goes back to the cart's own setting
    // (unity for this mapper's Auto).
    link.release();
    REQUIRE(waitForExpVolValue(dev, N8Host::EXP_VOL_UNITY));
    CHECK(expVolWrites(dev.wire()).back() == N8Host::EXP_VOL_UNITY);
    CHECK(link.connected());
}

TEST_CASE("N8CartLink: a full ring loses and counts only the pushes it could not take", "[n8]") {
    FakeN8 dev;
    runGame(dev);
    N8Host     host(factoryFor(dev), noPorts(), tempCfgDir());
    host.link().setLinkAllowed(false);
    REQUIRE(host.link().connect("fake"));
    N8CartLink link(host);

    // Every push is scheduled a second out, so the serial thread holds the first chunk and the ring fills behind it.
    // Each push the link refuses is counted by the adapter: a node reads the drops of ITS pushes, not every caller's
    // that shares the link.
    const std::uint8_t bytes[1] = {0x90};
    const auto         before   = link.dropped();
    for (int i = 0; i < 2000; ++i) link.push(48000, bytes, sizeof bytes, false, 48000.0);
    const auto after = link.dropped();
    REQUIRE(after > before);
    // The adapter counted exactly what the link would not take, and the link's own count is the same because nothing
    // else pushes at it here: a node keeps its own books on the push's answer, never on either count.
    CHECK(after == host.link().pushesDropped());
}
