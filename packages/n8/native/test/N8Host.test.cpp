// Guards the shared N8Host helper (config + persistence over an N8Link) without hardware: FakeN8's port
// answers the Edio handshake so connect() succeeds, and an injected port lister feeds the enumeration. Covers
// auto-pick, live port-switch, lookahead clamp, the expansion-audio master volume the host writes when the
// link comes up, and the n8.cfg round-trip that both the SDL standalone and the DAW plugin rely on.
#include <catch2/catch_test_macros.hpp>

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <filesystem>
#include <string>
#include <vector>

#include "N8TestUtil.hpp"
#include "n8/desktop/N8Host.hpp"

using retroplug::N8Host;
using retroplug::N8Link;
using retroplug::N8PortDto;
using retroplug::test::factoryFor;
using rp::n8::test::configReads;
using rp::n8::test::expVolWrites;
using rp::n8::test::FakeN8;
using rp::n8::test::runGame;
using rp::n8::test::waitForExpVolWrites;

namespace {

N8Link::PortFactory okFactory() {
    static FakeN8 unused;  // the tests that don't care about the wire share one cart
    runGame(unused);
    return factoryFor(unused);
}

N8Host::PortLister listerWith(std::vector<N8PortDto> ports) {
    return [ports]() { return ports; };
}
std::string tempCfgDir() {
    const auto dir = std::filesystem::temp_directory_path() / "rp-n8host-test";
    std::filesystem::create_directories(dir);
    std::filesystem::remove(dir / "n8.cfg");  // start clean
    return dir.string();
}

}  // namespace

TEST_CASE("N8Host.connect auto-picks the attached N8 and streams", "[n8host]") {
    N8Host host(okFactory(), listerWith({{"/dev/ttyS0", false}, {"/dev/ttyACM0", true}}), tempCfgDir());
    host.connect(true);
    const auto c = host.getConfig();
    REQUIRE(c.enabled);
    REQUIRE(c.connected);
    REQUIRE(c.selectedPort == "/dev/ttyACM0");  // the isN8 port, auto-picked
    REQUIRE(c.ports.size() == 2);
    host.connect(false);
    REQUIRE_FALSE(host.getConfig().connected);
    REQUIRE_FALSE(host.getConfig().enabled);
}

TEST_CASE("N8Host.setPort live-switches while streaming", "[n8host]") {
    N8Host host(okFactory(), listerWith({{"/dev/ttyACM0", true}}), tempCfgDir());
    host.connect(true);
    REQUIRE(host.getConfig().connected);
    host.setPort("/dev/ttyUSB9");
    const auto c = host.getConfig();
    REQUIRE(c.selectedPort == "/dev/ttyUSB9");
    REQUIRE(c.connected);  // still streaming, now on the new port (fake handshake OK)
}

TEST_CASE("N8Host.setLookahead is reflected and clamped", "[n8host]") {
    N8Host host(okFactory(), listerWith({}), tempCfgDir());
    host.setLookahead(25);
    REQUIRE(host.getConfig().lookaheadMs == 25);
    host.setLookahead(-5);
    REQUIRE(host.getConfig().lookaheadMs == 0);  // clamped
}

TEST_CASE("N8Host.connect sets the expansion volume to unity on an expansion-audio cart", "[n8host]") {
    // The standing behaviour when nothing has pushed a level (no NES system in the project, or the link came
    // up before one loaded): master_vol is 0 after a power-cycle, so a VRC6 cart streamed from the menu would
    // come up with its extra voices silent. Auto recognises the running cart from the FPGA config block.
    FakeN8 dev;
    runGame(dev, 24);  // VRC6
    N8Host host(factoryFor(dev), listerWith({{"/dev/ttyACM0", true}}), tempCfgDir());
    host.connect(true);
    REQUIRE(host.getConfig().connected);
    REQUIRE(expVolWrites(dev.wire()) == std::vector<int>{N8Host::EXP_VOL_UNITY});
    // One read of the config block a connect, which answers both what runs and what Auto writes.
    CHECK(configReads(dev.wire()) == 1);
    host.connect(false);
    host.connect(true);
    CHECK(configReads(dev.wire()) == 2);
}

TEST_CASE("N8Host.connect leaves the expansion volume alone on a cart without expansion audio", "[n8host]") {
    // Auto rescues only the case it can recognise: an NROM cart has nothing for master_vol to scale, so the
    // register stays wherever the N8's own menu left it.
    FakeN8 dev;
    runGame(dev);
    N8Host host(factoryFor(dev), listerWith({{"/dev/ttyACM0", true}}), tempCfgDir());
    host.connect(true);
    REQUIRE(host.getConfig().connected);
    REQUIRE(expVolWrites(dev.wire()).empty());
}

TEST_CASE("N8Host.setExpVol writes the pushed level whatever is running, on the next connect", "[n8host]") {
    // The UI pushes the NES system's own Expansion Volume here (rescaled), so an explicit value is written
    // regardless of the cart - this device reports mapper 0, where Auto writes nothing at all.
    FakeN8 dev;
    runGame(dev);
    N8Host host(factoryFor(dev), listerWith({{"/dev/ttyACM0", true}}), tempCfgDir());
    host.setExpVol(64);
    host.connect(true);
    REQUIRE(expVolWrites(dev.wire()) == std::vector<int>{64});
}

TEST_CASE("N8Host.setExpVol reaches a live link without tearing it down", "[n8host]") {
    // Turning the knob mid-session must be audible on the console at once AND must not interrupt the MIDI
    // stream - a dropped note-off is a stuck note. The value is an atomic the serial thread applies at its next
    // control turn (N8Link::setOnControl), so the link stays up and connected throughout.
    FakeN8 dev;
    runGame(dev);
    N8Host host(factoryFor(dev), listerWith({{"/dev/ttyACM0", true}}), tempCfgDir());
    host.connect(true);
    REQUIRE(expVolWrites(dev.wire()).empty());

    host.setExpVol(64);
    REQUIRE(waitForExpVolWrites(dev, 1));
    REQUIRE(host.getConfig().connected);  // never bounced

    host.setExpVol(9999);  // clamped to the register's range
    REQUIRE(waitForExpVolWrites(dev, 2));
    REQUIRE(expVolWrites(dev.wire()) == std::vector<int>{64, 255});
    REQUIRE(host.getConfig().connected);
}

TEST_CASE("N8Host does not persist the expansion volume - it belongs to the project", "[n8host]") {
    // n8.cfg stays the three-line port / lookahead / enabled file. A level pushed by one project must not
    // come back to haunt the next one: a fresh host restores on Auto and waits to be told.
    const std::string dir = tempCfgDir();
    {
        N8Host host(okFactory(), listerWith({{"/dev/ttyACM0", true}}), dir);
        host.setExpVol(192);
        host.setLookahead(15);
        host.connect(true);
    }
    FakeN8 dev;
    runGame(dev);  // Auto writes nothing here, so a leaked 192 would show up as a write
    N8Host restored(factoryFor(dev), listerWith({{"/dev/ttyACM0", true}}), dir);
    restored.restore();
    REQUIRE(restored.getConfig().lookaheadMs == 15);  // the link's own settings still persist
    REQUIRE(restored.getConfig().connected);
    REQUIRE(expVolWrites(dev.wire()).empty());
}

TEST_CASE("N8Host persists to n8.cfg and restore() reconnects", "[n8host]") {
    const std::string dir = tempCfgDir();
    {
        N8Host host(okFactory(), listerWith({{"/dev/ttyACM0", true}}), dir);
        host.setLookahead(15);
        host.connect(true);  // writes n8.cfg: port / lookahead / enabled=1
        REQUIRE(host.getConfig().connected);
    }
    // A fresh host over the same configDir restores the saved port/lookahead/enabled and reconnects.
    N8Host restored(okFactory(), listerWith({{"/dev/ttyACM0", true}}), dir);
    restored.restore();
    const auto c = restored.getConfig();
    REQUIRE(c.enabled);
    REQUIRE(c.connected);
    REQUIRE(c.selectedPort == "/dev/ttyACM0");
    REQUIRE(c.lookaheadMs == 15);
}
