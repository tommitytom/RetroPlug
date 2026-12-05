// The fixture console's own cases (docs/downloadable-packs-part3b-plan.md): the core built through the package's build
// function from a request the test fills, as the node's request would fill it, and driven through SystemBase. The
// static twin is what this binary links; the pack module is the same source, which the live-load cases load.
//
// Run via `pnpm test:plugin consolefix` or `build/bin/retroplug-consolefix-test`.

#include <catch2/catch_approx.hpp>
#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_string.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <memory>
#include <string>
#include <vector>

#include "ConsoleFixture.hpp"

namespace {

using namespace rp::consolefix;

constexpr double kRate = 48000.0;
constexpr std::uint32_t kBlock = 48000;  // one second: a whole number of cycles at every pitch these cases use

std::vector<std::uint8_t> makeRom(std::uint8_t version, std::uint8_t flags, const char* title) {
    std::vector<std::uint8_t> rom = {'R', 'P', 'F', 'X', 0x1a, version, flags, 0};
    for (std::size_t i = 0; i < 8; ++i) rom.push_back(static_cast<std::uint8_t>(title[i]));
    return rom;
}

struct Built {
    std::unique_ptr<SystemBase> core;
    ToneSystem* tone = nullptr;
    rp_error why{};
};

Built build(const std::vector<std::uint8_t>& rom, Layout layout = Layout::Mix, int transpose = 0,
            const std::vector<std::uint8_t>& sram = {}, const std::vector<std::uint8_t>& state = {}) {
    ToneConfig config;
    config.layout = static_cast<std::uint32_t>(layout);
    config.transpose = transpose;
    SystemBuildRequest request;
    request.rom = rom;
    request.sram = sram;
    request.savestate = state;
    request.maxBlockFrames = kBlock;
    request.build = buildToneCore;
    request.config = &config;
    Built b;
    b.core = request.build(1, request, kRate, &b.why);
    b.tone = static_cast<ToneSystem*>(b.core.get());
    return b;
}

void send(SystemBase& core, std::uint8_t status, std::uint8_t a, std::uint8_t b) {
    ::MidiEvent ev{};
    ev.size = 3;
    ev.data[0] = status;
    ev.data[1] = a;
    ev.data[2] = b;
    core.onMidi(&ev, 1);
}

void noteOn(SystemBase& core, std::uint8_t note) { send(core, 0x90, note, 100); }

// One block through the triad, `lanes` lanes wide, each lane its own zeroed buffer.
std::vector<std::vector<float>> render(SystemBase& core, std::size_t lanes, std::uint32_t frames = kBlock) {
    std::vector<std::vector<float>> bufs(lanes, std::vector<float>(frames, 0.0f));
    std::vector<float*> ptrs;
    for (auto& buf : bufs) ptrs.push_back(buf.data());
    AudioBlockInfo info{};
    info.frames = frames;
    info.sampleRate = kRate;
    core.setBlockLanes(lanes);
    core.prepareForBlock(info);
    while (core.stepIfBelowTarget(frames)) {
    }
    core.finishBlock(info, ptrs.data(), lanes);
    return bufs;
}

double rms(const std::vector<float>& v) {
    double sum = 0;
    for (const float s : v) sum += static_cast<double>(s) * s;
    return std::sqrt(sum / static_cast<double>(v.size()));
}

bool silent(const std::vector<float>& v) {
    return std::all_of(v.begin(), v.end(), [](float s) { return s == 0.0f; });
}

std::vector<std::uint8_t> bytesOf(SystemBase& core, rp::MemoryType type) {
    auto acc = core.getMemory(type, rp::AccessType::Read);
    return std::vector<std::uint8_t>(acc.data(), acc.data() + acc.size());
}

const double kMixRms = 0.25 * std::sqrt(0.5);

}  // namespace

TEST_CASE("a version-1 ROM builds and a version-0 ROM is refused with a reason", "[consolefix]") {
    auto good = build(makeRom(1, 0, "TONE    "));
    REQUIRE(good.core != nullptr);

    auto refused = build(makeRom(0, 0, "REFUSED "));
    REQUIRE(refused.core == nullptr);
    CHECK(refused.why.message[0] != '\0');

    // A ROM that is not 16 bytes, or does not carry the magic, is refused too.
    CHECK(build(std::vector<std::uint8_t>(8, 0)).core == nullptr);
    auto bad = makeRom(1, 0, "TONE    ");
    bad[0] = 'X';
    CHECK(build(bad).core == nullptr);
}

TEST_CASE("the console is silent until a note-on, and its mix is pitch-independent", "[consolefix]") {
    auto b = build(makeRom(1, 0, "TONE    "));
    REQUIRE(b.core);
    auto idle = render(*b.core, 2, 4800);
    CHECK(silent(idle[0]));
    CHECK(silent(idle[1]));

    noteOn(*b.core, 69);
    auto lanes = render(*b.core, 2);
    CHECK(rms(lanes[0]) == Catch::Approx(kMixRms).margin(1e-3));
    CHECK(lanes[0] == lanes[1]);

    b.tone->setTranspose(12);
    auto up = render(*b.core, 2);
    CHECK(rms(up[0]) == Catch::Approx(kMixRms).margin(1e-3));

    send(*b.core, 0x80, 70, 0);  // a note-off for a note that is not the sounding one leaves it playing
    CHECK(rms(render(*b.core, 2)[0]) > 0.1);
    send(*b.core, 0x80, 69, 0);
    CHECK(silent(render(*b.core, 2, 4800)[0]));

    noteOn(*b.core, 60);
    send(*b.core, 0x90, 60, 0);  // velocity 0 is a note-off
    CHECK(silent(render(*b.core, 2, 4800)[0]));
}

TEST_CASE("level scales the amplitude", "[consolefix]") {
    auto b = build(makeRom(1, 0, "TONE    "));
    REQUIRE(b.core);
    noteOn(*b.core, 69);
    const double full = rms(render(*b.core, 2)[0]);
    b.tone->setLevel(50);
    const double half = rms(render(*b.core, 2)[0]);
    CHECK(20.0 * std::log10(half / full) == Catch::Approx(-6.02).margin(0.05));
}

TEST_CASE("the split layout puts voice A on lane 0 and voice B on lane 2", "[consolefix]") {
    auto b = build(makeRom(1, 0, "TONE    "), Layout::Split);
    REQUIRE(b.core);
    const auto streams = b.core->channelLayout();
    REQUIRE(streams.size() == 2);
    CHECK(streams[0].name == "Voice A");
    CHECK_FALSE(streams[0].stereo);
    CHECK(streams[1].name == "Voice B");
    CHECK_FALSE(streams[1].stereo);

    noteOn(*b.core, 69);
    auto lanes = render(*b.core, 4);
    CHECK(rms(lanes[0]) == Catch::Approx(0.25).margin(1e-3));  // a square wave at full amplitude
    CHECK(rms(lanes[2]) == Catch::Approx(0.25).margin(1e-3));
    CHECK(lanes[0] != lanes[2]);  // an octave apart
    CHECK(silent(lanes[1]));
    CHECK(silent(lanes[3]));

    // Built in mix, the layout reports one stereo stream.
    auto mix = build(makeRom(1, 0, "TONE    "));
    REQUIRE(mix.core);
    const auto one = mix.core->channelLayout();
    REQUIRE(one.size() == 1);
    CHECK(one[0].name == "Mix");
    CHECK(one[0].stereo);
}

TEST_CASE("the battery counts note-ons and keeps the last note, when the ROM has one", "[consolefix]") {
    auto b = build(makeRom(1, 1, "TONEBATT"));
    REQUIRE(b.core);
    REQUIRE(b.core->sram() != nullptr);
    noteOn(*b.core, 60);
    noteOn(*b.core, 64);
    noteOn(*b.core, 67);
    const auto battery = bytesOf(*b.core, rp::MemoryType::Sram);
    REQUIRE(battery.size() == kSramSize);
    CHECK(battery[0] == 3);
    CHECK(battery[1] == 0);
    CHECK(battery[2] == 67);
    CHECK(b.core->saveSramBytes() == battery);

    // A battery seeds a rebuilt core.
    auto again = build(makeRom(1, 1, "TONEBATT"), Layout::Mix, 0, battery);
    REQUIRE(again.core);
    CHECK(bytesOf(*again.core, rp::MemoryType::Sram) == battery);

    auto none = build(makeRom(1, 0, "TONE    "));
    REQUIRE(none.core);
    CHECK(none.core->sram() == nullptr);
    CHECK_FALSE(none.core->getMemory(rp::MemoryType::Sram, rp::AccessType::Read).valid());
}

TEST_CASE("the work RAM mirrors the core's state", "[consolefix]") {
    auto b = build(makeRom(1, 0, "TONE    "));
    REQUIRE(b.core);
    b.tone->setTranspose(2);
    b.tone->setLevel(40);
    noteOn(*b.core, 61);
    const auto ram = bytesOf(*b.core, rp::MemoryType::Ram);
    REQUIRE(ram.size() == kRamSize);
    CHECK(ram[kRamNote] == 61);
    CHECK(ram[kRamGate] == 1);
    CHECK(ram[kRamLayout] == 0);
    CHECK(ram[kRamTranspose] == 2);
    CHECK(ram[kRamLevel] == 40);

    auto split = build(makeRom(1, 0, "TONE    "), Layout::Split, -3);
    REQUIRE(split.core);
    const auto splitRam = bytesOf(*split.core, rp::MemoryType::Ram);
    CHECK(splitRam[kRamLayout] == 1);
    CHECK(splitRam[kRamTranspose] == 0xfd);  // -3 as an int8
}

TEST_CASE("a message's length and count reach the RAM, whole or as raw bytes", "[consolefix]") {
    auto b = build(makeRom(1, 0, "TONE    "));
    REQUIRE(b.core);
    noteOn(*b.core, 60);
    auto ram = bytesOf(*b.core, rp::MemoryType::Ram);
    CHECK(ram[kRamLastSize] == 3);
    CHECK(ram[kRamMessages] == 1);

    const std::array<std::uint8_t, 10> sysex = {0xf0, 0x7d, 0x50, 1, 2, 3, 4, 5, 6, 0xf7};
    REQUIRE(b.core->hasCoreBytesIn());
    b.core->pushCoreBytes(0, sysex.data(), sysex.size(), false);
    ram = bytesOf(*b.core, rp::MemoryType::Ram);
    CHECK(ram[kRamLastSize] == 10);
    CHECK(ram[kRamMessages] == 2);
    CHECK(ram[kRamNote] == 60);  // a SysEx plays nothing

    // A 3-byte note-on through the raw door plays, as a staged one does.
    const std::array<std::uint8_t, 3> on = {0x90, 72, 100};
    b.core->pushCoreBytes(0, on.data(), on.size(), false);
    ram = bytesOf(*b.core, rp::MemoryType::Ram);
    CHECK(ram[kRamNote] == 72);
    CHECK(ram[kRamMessages] == 3);
}

TEST_CASE("a savestate taken mid-note renders the next block bit for bit in a fresh core", "[consolefix]") {
    auto a = build(makeRom(1, 1, "TONEBATT"));
    REQUIRE(a.core);
    a.tone->setTranspose(5);
    noteOn(*a.core, 64);
    render(*a.core, 2, 1234);  // a phase that is not zero

    const auto state = a.core->saveStateBytes();
    REQUIRE(state.size() == a.tone->stateSnapshotSize());
    CHECK(std::memcmp(state.data(), "RPFXST01", 8) == 0);
    std::vector<std::uint8_t> captured;
    REQUIRE(a.tone->captureStateSnapshot(captured));
    CHECK(captured == state);

    auto fresh = build(makeRom(1, 1, "TONEBATT"), Layout::Mix, 0, {}, state);
    REQUIRE(fresh.core);
    CHECK(bytesOf(*fresh.core, rp::MemoryType::Ram) == bytesOf(*a.core, rp::MemoryType::Ram));
    CHECK(bytesOf(*fresh.core, rp::MemoryType::Sram) == bytesOf(*a.core, rp::MemoryType::Sram));
    const auto expected = render(*a.core, 2, 2000);
    const auto got = render(*fresh.core, 2, 2000);
    CHECK(got == expected);
    CHECK(rms(got[0]) > 0.1);

    // The published snapshot carries it too, so readState is non-null.
    CHECK(a.tone->stateSnapshotCapacity() == kStateSize);
}

TEST_CASE("the framebuffer is 160 by 144 and changes when the gate opens", "[consolefix]") {
    auto b = build(makeRom(1, 0, "TONE    "));
    REQUIRE(b.core);
    FrameBufferTriple* fb = b.core->framebuffer();
    REQUIRE(fb != nullptr);
    CHECK(fb->width() == 160);
    CHECK(fb->height() == 144);

    std::vector<std::uint32_t> before(160 * 144), after(160 * 144);
    CHECK_FALSE(fb->readInto(before.data(), static_cast<std::uint32_t>(before.size())));  // nothing published yet
    render(*b.core, 2, 256);
    REQUIRE(fb->readInto(before.data(), static_cast<std::uint32_t>(before.size())));
    noteOn(*b.core, 69);
    render(*b.core, 2, 256);
    REQUIRE(fb->readInto(after.data(), static_cast<std::uint32_t>(after.size())));
    CHECK(before != after);
    // Two colours make a checkerboard: neighbouring tiles differ.
    CHECK(after[0] != after[8]);
}

TEST_CASE("the ROM and battery are the memory the capabilities answer", "[consolefix]") {
    const auto rom = makeRom(1, 1, "TONEBATT");
    auto b = build(rom);
    REQUIRE(b.core);
    CHECK(bytesOf(*b.core, rp::MemoryType::Rom) == rom);
    REQUIRE(b.core->rom() != nullptr);
    CHECK(b.core->rom()->image().size() == kRomSize);
    CHECK(b.core->rom()->title() == "TONEBATT");
    CHECK(bytesOf(*b.core, rp::MemoryType::Sram).size() == kSramSize);

    REQUIRE(b.core->memory() != nullptr);
    const std::uint8_t poke = 77;
    CHECK(b.core->memory()->write(0, kRamLevel, &poke, 1));
    CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[kRamLevel] == 77);
}
