// Guards FakeN8.hpp's own model of the cart, which the other N8 suites drive: the boot model is off by default and a
// boot time keeps the menu from answering; a console reset drops what the game owed and a menu in ERROR:40 answers
// only its probe; and a game started from the browser clears the config block, and a FIFO byte during it is ERROR:40.
//
// The jobs and the pause they run in are N8CartJobs.test.cpp's. The cases drive the model directly, through its port.
#include <catch2/catch_test_macros.hpp>

#include <chrono>
#include <cstdint>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "FakeN8.hpp"
#include "n8/Edio.hpp"

using rp::n8::Edio;
using retroplug::test::FakeN8;

TEST_CASE("FakeN8: the boot model is off by default, and a boot time keeps the menu from answering", "[n8][fake]") {
    using retroplug::test::FakeN8Port;
    FakeN8 dev;
    dev.menu = false;
    FakeN8Port port(dev);
    Edio       edio(port);
    const std::uint8_t note[3] = {0x90, 0x45, 0x64}, probe[2] = {0x2A, 0x74};
    std::uint8_t       b[4];
    SECTION("off: a note a third of a second after the reset does nothing") {
        dev.resetToMenu();
        std::this_thread::sleep_for(std::chrono::milliseconds(350));
        REQUIRE(edio.fifoWR(note, sizeof note).ok());
        CHECK_FALSE(dev.error40);
    }
    SECTION("on: a note in the window stops the OS, a note before it does not") {
        dev.bootWindowModel = true;
        dev.resetToMenu();
        REQUIRE(edio.fifoWR(note, sizeof note).ok());
        CHECK_FALSE(dev.error40);
        // 365 ms into the boot, the middle of its 330 to 400 ms window: the reset moved back rather than a sleep, which
        // a machine whose sleeps overshoot by 50 ms carries past the window's end.
        dev.resetAt -= std::chrono::milliseconds(365);
        REQUIRE(edio.fifoWR(note, sizeof note).ok());
        CHECK(dev.error40);
    }
    SECTION("a boot time: no probe is answered until it has passed") {
        dev.bootMs = 150;
        dev.resetToMenu();
        REQUIRE(edio.fifoWR(probe, sizeof probe).ok());
        CHECK(port.read(b, 1, 30) == 0);
        std::this_thread::sleep_for(std::chrono::milliseconds(150));
        REQUIRE(edio.fifoWR(probe, sizeof probe).ok());
        REQUIRE(port.read(b, 1, 200) == 1);
        CHECK(b[0] == 'k');
    }
}

TEST_CASE("FakeN8: a console reset drops what the game owed, and a menu in ERROR:40 answers only its probe",
          "[n8][fake]") {
    using retroplug::test::FakeN8Port;
    SECTION("an ack the game had not written yet is not written after the reset") {
        FakeN8 dev;
        dev.menu           = false;
        dev.linkRom        = true;
        dev.linkAckDelayMs = 60;  // the game takes its time to write the sync's ack
        FakeN8Port port(dev);
        Edio       edio(port);
        const std::uint8_t sync[2] = {0xF4, 0x00};
        REQUIRE(edio.fifoWR(sync, sizeof sync).ok());
        dev.resetToMenu();  // the game is gone before it writes it
        std::this_thread::sleep_for(std::chrono::milliseconds(120));
        std::uint8_t b[4];
        CHECK(port.read(b, sizeof b, 0) == 0);
    }
    SECTION("a menu stopped on ERROR:40 serves no file command, and a reset brings it back") {
        FakeN8 dev;
        dev.menu    = true;
        dev.error40 = true;
        FakeN8Port port(dev);
        Edio       edio(port);
        edio.timeouts().readMs = 20;
        std::uint64_t free = 0;
        CHECK(edio.freeSpace(free).code == rp::n8::Code::Timeout);
        dev.resetToMenu();
        CHECK(edio.freeSpace(free).ok());
    }
    SECTION("a menu stopped on ERROR:40 still answers '*t' with its 'k', and nothing else") {
        FakeN8 dev;
        dev.menu    = true;
        dev.error40 = true;
        FakeN8Port port(dev);
        Edio       edio(port);
        const std::uint8_t probe[2] = {0x2A, 0x74};
        REQUIRE(edio.fifoWR(probe, sizeof probe).ok());
        std::uint8_t b[4];
        REQUIRE(port.read(b, 1, 200) == 1);
        CHECK(b[0] == 'k');
        const std::uint8_t other[3] = {0x2A, 0x76, 0x90};  // '*v' gets no screen from a stopped OS
        REQUIRE(edio.fifoWR(other, sizeof other).ok());
        CHECK(port.read(b, sizeof b, 0) == 0);
    }
}

TEST_CASE("FakeN8: a game started from the browser clears the config block, and a FIFO byte during it is ERROR:40",
          "[n8][fake]") {
    using retroplug::test::FakeN8Port;
    FakeN8       dev;
    FakeN8Port   port(dev);
    Edio         edio(port);
    std::uint8_t cfg[16] = {};
    SECTION("a clean start") {
        dev.startFromBrowser(24, 400);
        REQUIRE(edio.memRD(Edio::ADDR_CFG, cfg, sizeof cfg).ok());
        CHECK(cfg[0] == 0);  // cleared while the OS loads the game
        std::this_thread::sleep_for(std::chrono::milliseconds(450));
        REQUIRE(edio.memRD(Edio::ADDR_CFG, cfg, sizeof cfg).ok());
        CHECK(cfg[0] == 24);
        std::lock_guard<std::mutex> l(dev.mu);
        CHECK_FALSE(dev.menu);
        CHECK_FALSE(dev.error40);
    }
    SECTION("a byte written during the start") {
        dev.startFromBrowser(24, 400);
        const std::uint8_t probe[4] = {0xF0, 0x2A, 0x74, 0xF7};
        REQUIRE(edio.fifoWR(probe, sizeof probe).ok());
        std::this_thread::sleep_for(std::chrono::milliseconds(450));
        REQUIRE(edio.memRD(Edio::ADDR_CFG, cfg, sizeof cfg).ok());
        std::lock_guard<std::mutex> l(dev.mu);
        CHECK(dev.error40);
        CHECK(dev.menu);  // the game never started
    }
}
