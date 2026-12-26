// The fixture console's own cases (docs/downloadable-packs-part3-design.md): the core built through the package's build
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
#include <fstream>
#include <iterator>
#include <memory>
#include <numbers>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "ConsoleFixture.hpp"
#include "graph/CountingAllocator.hpp"
#include "testing/NodeRig.hpp"
#include "testing/TestNodes.hpp"

namespace {

using namespace rp::consolefix;

constexpr double kRate = 48000.0;
constexpr std::uint32_t kBlock = 48000;  // one second: a whole number of cycles at every pitch these cases use

// A committed ROM (roms/), the bytes the live-load cases name too.
std::vector<std::uint8_t> romFile(const char* name) {
    std::ifstream in(std::string(RP_CONSOLEFIX_ROMS_DIR) + "/" + name, std::ios::binary);
    return std::vector<std::uint8_t>(std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>());
}

struct Built {
    std::unique_ptr<SystemBase> core;
    ToneSystem* tone = nullptr;
    rp_error why{};
};

Built build(const std::vector<std::uint8_t>& rom, Layout layout = Layout::Mix, int transpose = 0,
            const std::vector<std::uint8_t>& sram = {}, const std::vector<std::uint8_t>& state = {},
            double rate = kRate, std::string_view romName = {}) {
    ToneConfig config;
    config.layout = static_cast<std::uint32_t>(layout);
    config.transpose = transpose;
    SystemBuildRequest request;
    request.rom = rom;
    request.romName = romName;
    request.sram = sram;
    request.savestate = state;
    request.maxBlockFrames = kBlock;
    request.build = buildToneCore;
    request.config = &config;
    Built b;
    b.core = request.build(1, request, rate, &b.why);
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
    auto good = build(romFile("tone.rpfix"));
    REQUIRE(good.core != nullptr);

    auto refused = build(romFile("refused.rpfix"));
    REQUIRE(refused.core == nullptr);
    CHECK(refused.why.message[0] != '\0');

    // A ROM that is not 16 bytes, or does not carry the magic, is refused too.
    CHECK(build(std::vector<std::uint8_t>(8, 0)).core == nullptr);
    auto bad = romFile("tone.rpfix");
    bad[0] = 'X';
    CHECK(build(bad).core == nullptr);
}

TEST_CASE("the console is silent until a note-on, and its mix is pitch-independent", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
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
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    noteOn(*b.core, 69);
    const double full = rms(render(*b.core, 2)[0]);
    b.tone->setLevel(50);
    const double half = rms(render(*b.core, 2)[0]);
    CHECK(20.0 * std::log10(half / full) == Catch::Approx(-6.02).margin(0.05));
}

TEST_CASE("the split layout puts voice A on lane 0 and voice B on lane 2", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"), Layout::Split);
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
    auto mix = build(romFile("tone.rpfix"));
    REQUIRE(mix.core);
    const auto one = mix.core->channelLayout();
    REQUIRE(one.size() == 1);
    CHECK(one[0].name == "Mix");
    CHECK(one[0].stereo);
}

TEST_CASE("the battery counts note-ons and keeps the last note, when the ROM has one", "[consolefix]") {
    auto b = build(romFile("tone-battery.rpfix"));
    REQUIRE(b.core);
    REQUIRE(b.core->sram() != nullptr);
    noteOn(*b.core, 60);
    noteOn(*b.core, 64);
    noteOn(*b.core, 67);
    render(*b.core, 2, 128);
    const auto battery = bytesOf(*b.core, rp::MemoryType::Sram);
    REQUIRE(battery.size() == kSramSize);
    CHECK(battery[0] == 3);
    CHECK(battery[1] == 0);
    CHECK(battery[2] == 67);
    CHECK(b.core->saveSramBytes() == battery);

    // A battery seeds a rebuilt core.
    auto again = build(romFile("tone-battery.rpfix"), Layout::Mix, 0, battery);
    REQUIRE(again.core);
    CHECK(bytesOf(*again.core, rp::MemoryType::Sram) == battery);

    auto none = build(romFile("tone.rpfix"));
    REQUIRE(none.core);
    CHECK(none.core->sram() == nullptr);
    CHECK_FALSE(none.core->getMemory(rp::MemoryType::Sram, rp::AccessType::Read).valid());
}

TEST_CASE("the work RAM mirrors the core's state", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    b.tone->setTranspose(2);
    b.tone->setLevel(40);
    noteOn(*b.core, 61);
    render(*b.core, 2, 128);
    const auto ram = bytesOf(*b.core, rp::MemoryType::Ram);
    REQUIRE(ram.size() == kRamSize);
    CHECK(ram[kRamNote] == 61);
    CHECK(ram[kRamGate] == 1);
    CHECK(ram[kRamLayout] == 0);
    CHECK(ram[kRamTranspose] == 2);
    CHECK(ram[kRamLevel] == 40);

    auto split = build(romFile("tone.rpfix"), Layout::Split, -3);
    REQUIRE(split.core);
    const auto splitRam = bytesOf(*split.core, rp::MemoryType::Ram);
    CHECK(splitRam[kRamLayout] == 1);
    CHECK(splitRam[kRamTranspose] == 0xfd);  // -3 as an int8
}

TEST_CASE("a message's length and count reach the RAM, whole or as raw bytes", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    noteOn(*b.core, 60);
    render(*b.core, 2, 128);
    auto ram = bytesOf(*b.core, rp::MemoryType::Ram);
    CHECK(ram[kRamLastSize] == 3);
    CHECK(ram[kRamMessages] == 1);

    const std::array<std::uint8_t, 10> sysex = {0xf0, 0x7d, 0x50, 1, 2, 3, 4, 5, 6, 0xf7};
    REQUIRE(b.core->hasCoreBytesIn());
    b.core->pushCoreBytes(0, sysex.data(), sysex.size(), false);
    render(*b.core, 2, 128);
    ram = bytesOf(*b.core, rp::MemoryType::Ram);
    CHECK(ram[kRamLastSize] == 10);
    CHECK(ram[kRamMessages] == 2);
    CHECK(ram[kRamNote] == 60);  // a SysEx plays nothing

    // A 3-byte note-on through the raw door plays, as a staged one does.
    const std::array<std::uint8_t, 3> on = {0x90, 72, 100};
    b.core->pushCoreBytes(0, on.data(), on.size(), false);
    render(*b.core, 2, 128);
    ram = bytesOf(*b.core, rp::MemoryType::Ram);
    CHECK(ram[kRamNote] == 72);
    CHECK(ram[kRamMessages] == 3);
}

TEST_CASE("a savestate taken mid-note renders the next block bit for bit in a fresh core", "[consolefix]") {
    auto a = build(romFile("tone-battery.rpfix"));
    REQUIRE(a.core);
    a.tone->setTranspose(5);
    noteOn(*a.core, 64);
    render(*a.core, 2, 1234);  // a phase that is not zero

    const auto state = a.core->saveStateBytes();
    REQUIRE(state.size() == kStateSize);
    CHECK(std::memcmp(state.data(), "RPFXST01", 8) == 0);

    auto fresh = build(romFile("tone-battery.rpfix"), Layout::Mix, 0, {}, state);
    REQUIRE(fresh.core);
    CHECK(bytesOf(*fresh.core, rp::MemoryType::Ram) == bytesOf(*a.core, rp::MemoryType::Ram));
    CHECK(bytesOf(*fresh.core, rp::MemoryType::Sram) == bytesOf(*a.core, rp::MemoryType::Sram));
    const auto expected = render(*a.core, 2, 2000);
    const auto got = render(*fresh.core, 2, 2000);
    CHECK(got == expected);
    CHECK(rms(got[0]) > 0.1);
}

TEST_CASE("the published snapshot follows the core, without allocating per block", "[consolefix]") {
    auto b = build(romFile("tone-battery.rpfix"));
    REQUIRE(b.core);
    render(*b.core, 2, 256);  // the first block publishes the build-time state
    noteOn(*b.core, 69);
    b.core->rearmStateSnapshot();  // the next block republishes, rather than after the half-second interval
    render(*b.core, 2, 256);

    std::vector<std::uint8_t> slot(b.core->stateSnapshotCapacity() + 4);
    const std::size_t length = b.core->readStateSnapshot(slot.data(), slot.size());
    const auto state = b.core->saveStateBytes();
    REQUIRE(length == state.size());
    CHECK(std::vector<std::uint8_t>(slot.begin() + 4, slot.begin() + 4 + static_cast<std::ptrdiff_t>(length)) == state);
    CHECK(state[12] == 69);  // the note, which the build-time copy does not hold
    CHECK(state[13] == 1);

    // Steady state: blocks and the snapshot republish allocate nothing.
    std::vector<std::vector<float>> bufs(2, std::vector<float>(256, 0.0f));
    float* lanes[2] = {bufs[0].data(), bufs[1].data()};
    AudioBlockInfo info{};
    info.frames = 256;
    info.sampleRate = kRate;
    rp::test::beginCountingAllocations();
    for (int i = 0; i < 400; ++i) {  // 2 seconds of audio: several republishes
        b.core->setBlockLanes(2);
        b.core->prepareForBlock(info);
        b.core->finishBlock(info, lanes, 2);
    }
    const auto counted = rp::test::endCountingAllocations();
    INFO("blocks: " << counted.allocations << " allocations");
    CHECK(counted.allocations == 0);
}

TEST_CASE("the framebuffer is 160 by 144 and changes when the gate opens", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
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
    const auto rom = romFile("tone-battery.rpfix");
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

TEST_CASE("the tap starts at the construct-time mode and switches live, keeping the note", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"), Layout::Split);
    auto twin = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    REQUIRE(twin.core);
    ChannelTap* tap = b.core->channelTap();
    REQUIRE(tap != nullptr);
    CHECK(tap->exportMode() == 1);

    constexpr std::uint32_t kFrames = 1000;
    noteOn(*b.core, 69);
    noteOn(*twin.core, 69);
    render(*b.core, 4, kFrames);
    render(*twin.core, 2, kFrames);

    // A live arm neither allocates nor restarts the core.
    rp::test::beginCountingAllocations();
    tap->setExportMode(3);
    const auto counted = rp::test::endCountingAllocations();
    INFO("setExportMode: " << counted.allocations << " allocations");
    CHECK(counted.allocations == 0);
    CHECK(tap->exportMode() == 3);
    CHECK(b.core->channelLayout().size() == 5);
    CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[kRamLayout] == 3);

    auto wide = render(*b.core, 10, kFrames);
    render(*twin.core, 2, kFrames);
    for (std::size_t lane = 0; lane < wide.size(); ++lane) {
        if (lane % 2 == 0) CHECK_FALSE(silent(wide[lane]));
        else CHECK(silent(wide[lane]));
    }

    // Back to the mix: the phase carried on, so the block equals the twin's, which never switched.
    tap->setExportMode(0);
    CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[kRamLayout] == 0);
    auto back = render(*b.core, 2, kFrames);
    auto same = render(*twin.core, 2, kFrames);
    CHECK(back[0] == same[0]);
    CHECK(back[1] == same[1]);
    CHECK_FALSE(silent(back[0]));

    // A mode past 3 is ignored.
    tap->setExportMode(9);
    CHECK(tap->exportMode() == 0);
}

TEST_CASE("a mode wider than the host's lanes falls back to the mix", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"), Layout::SplitRef);
    REQUIRE(b.core);
    noteOn(*b.core, 69);
    auto lanes = render(*b.core, 4);
    CHECK_FALSE(silent(lanes[0]));
    CHECK(lanes[0] == lanes[1]);
    CHECK(silent(lanes[2]));
    CHECK(silent(lanes[3]));
}

TEST_CASE("mode 2 carries the two voices and their mix", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"), Layout::SplitRef);
    REQUIRE(b.core);
    const auto streams = b.core->channelLayout();
    REQUIRE(streams.size() == 3);
    CHECK(streams[2].name == "Mix ref");
    CHECK_FALSE(streams[2].stereo);

    noteOn(*b.core, 69);
    auto lanes = render(*b.core, 6, 4800);
    CHECK_FALSE(silent(lanes[4]));
    for (std::size_t i = 0; i < lanes[4].size(); ++i) CHECK(lanes[4][i] == (lanes[0][i] + lanes[2][i]) / 2.0f);
}

TEST_CASE("the voices mode puts five octave-spaced squares on lanes 0, 2, 4, 6 and 8", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"), Layout::Voices);
    REQUIRE(b.core);
    const auto streams = b.core->channelLayout();
    REQUIRE(streams.size() == 5);
    CHECK(streams[0].name == "Voice A");
    CHECK(streams[4].name == "Voice E");

    noteOn(*b.core, 45);
    auto lanes = render(*b.core, 10);
    // Each voice is an octave above the last: its sign changes are about twice the previous lane's, within two
    // crossings (the block ends mid-cycle).
    auto crossings = [](const std::vector<float>& v) {
        std::size_t n = 0;
        for (std::size_t i = 1; i < v.size(); ++i) n += (v[i] > 0.0f) != (v[i - 1] > 0.0f) ? 1 : 0;
        return static_cast<long>(n);
    };
    for (std::size_t k = 0; k < 5; ++k) {
        CHECK(rms(lanes[2 * k]) == Catch::Approx(0.25).margin(1e-3));
        CHECK(silent(lanes[2 * k + 1]));
        if (k > 0) {
            CHECK(lanes[2 * k] != lanes[2 * (k - 1)]);
            const long expected = 2 * crossings(lanes[2 * (k - 1)]);
            CHECK(std::labs(crossings(lanes[2 * k]) - expected) <= 2);
        }
    }
}

TEST_CASE("a construct-time layout above 3 builds in mix", "[consolefix]") {
    ToneConfig config;
    config.layout = 7;
    SystemBuildRequest request;
    const auto rom = romFile("tone.rpfix");
    request.rom = rom;
    request.maxBlockFrames = kBlock;
    request.build = buildToneCore;
    request.config = &config;
    rp_error why{};
    auto core = request.build(1, request, kRate, &why);
    REQUIRE(core);
    CHECK(static_cast<ToneSystem*>(core.get())->exportMode() == 0);
    CHECK(core->channelTap()->exportMode() == 0);
    noteOn(*core, 69);
    auto lanes = render(*core, 4);
    CHECK_FALSE(silent(lanes[0]));
    CHECK(lanes[0] == lanes[1]);
    CHECK(silent(lanes[2]));
}

TEST_CASE("a re-rate renders what a build at that rate renders", "[consolefix]") {
    auto rerated = build(romFile("tone.rpfix"));
    auto direct = build(romFile("tone.rpfix"), Layout::Mix, 0, {}, {}, 44100.0);
    REQUIRE(rerated.core);
    REQUIRE(direct.core);
    noteOn(*rerated.core, 60);
    noteOn(*direct.core, 60);
    rerated.core->onSampleRateChanged(44100.0);
    for (int i = 0; i < 4; ++i) {
        const auto a = render(*rerated.core, 2, 1000);
        const auto d = render(*direct.core, 2, 1000);
        CHECK(a[0] == d[0]);
        CHECK(a[1] == d[1]);
    }
}

TEST_CASE("the core records the lanes the node gives it", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    b.core->setBlockLanes(6);
    CHECK(b.tone->blockLanes() == 6);
}

TEST_CASE("MIDI and raw bytes share one queue, applied in frame order at the block", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    const std::array<std::uint8_t, 3> late = {0x90, 60, 100};
    b.core->pushCoreBytes(64, late.data(), late.size(), false);
    ::MidiEvent ev{};
    ev.size = 3;
    ev.frame = 10;
    ev.data[0] = 0x90;
    ev.data[1] = 72;
    ev.data[2] = 100;
    b.core->onMidi(&ev, 1);
    // Nothing is applied until the block runs.
    CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[kRamMessages] == 0);
    render(*b.core, 2, 128);
    const auto ram = bytesOf(*b.core, rp::MemoryType::Ram);
    CHECK(ram[kRamNote] == 60);  // frame 64 is later than frame 10, so it wins
    CHECK(ram[kRamMessages] == 2);
}

TEST_CASE("a flushing push discards what was queued ahead of it, MIDI included", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    noteOn(*b.core, 60);
    const std::array<std::uint8_t, 3> on = {0x90, 72, 100};
    b.core->pushCoreBytes(0, on.data(), on.size(), true);
    render(*b.core, 2, 128);
    const auto ram = bytesOf(*b.core, rp::MemoryType::Ram);
    CHECK(ram[kRamMessages] == 1);
    CHECK(ram[kRamNote] == 72);
}

TEST_CASE("a run longer than a MidiEvent is parsed message by message", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    const std::array<std::uint8_t, 10> run = {0x90, 0x3c, 0x7f, 0x90, 0x48, 0x7f, 0xf0, 0x7d, 0x01, 0xf7};
    b.core->pushCoreBytes(0, run.data(), run.size(), false);
    render(*b.core, 2, 128);
    const auto ram = bytesOf(*b.core, rp::MemoryType::Ram);
    CHECK(ram[kRamNote] == 0x48);
    CHECK(ram[kRamGate] == 1);
    CHECK(ram[kRamLastSize] == 10);
    CHECK(ram[kRamMessages] == 1);
}

TEST_CASE("a block's staging allocates nothing and a push past the bound is dropped and counted", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    std::vector<std::vector<float>> bufs(2, std::vector<float>(128, 0.0f));
    std::array<float*, 2> ptrs = {bufs[0].data(), bufs[1].data()};
    AudioBlockInfo info{};
    info.frames = 128;
    info.sampleRate = kRate;
    b.core->setBlockLanes(2);
    b.core->prepareForBlock(info);
    b.core->finishBlock(info, ptrs.data(), 2);  // warm
    const std::size_t runs = static_cast<std::size_t>(rp::kBytesInput.messages) + rp::kMidiInput.messages + 1;
    const std::uint8_t one = 0xfe;
    rp::test::beginCountingAllocations();
    for (std::size_t i = 0; i < runs; ++i) b.core->pushCoreBytes(static_cast<std::uint32_t>(i % 100), &one, 1, false);
    b.core->prepareForBlock(info);
    while (b.core->stepIfBelowTarget(128)) {
    }
    b.core->finishBlock(info, ptrs.data(), 2);
    const auto counted = rp::test::endCountingAllocations();
    CHECK(counted.allocations == 0);
    CHECK(b.core->inputDropped() == 1);
    CHECK(b.core->inputAccepted() == runs - 1);
}

TEST_CASE("button 0 retriggers the gate and its release closes it", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    noteOn(*b.core, 69);
    send(*b.core, 0x80, 69, 0);
    CHECK(silent(render(*b.core, 2, 1000)[0]));
    b.core->pressButton(0, true);
    CHECK_FALSE(silent(render(*b.core, 2, 1000)[0]));
    auto ram = bytesOf(*b.core, rp::MemoryType::Ram);
    CHECK(ram[kRamButtons] == 1);
    CHECK(ram[kRamGate] == 1);
    b.core->pressButton(0, false);
    CHECK(silent(render(*b.core, 2, 1000)[0]));
    ram = bytesOf(*b.core, rp::MemoryType::Ram);
    CHECK(ram[kRamButtons] == 0);
    CHECK(ram[kRamGate] == 0);

    const std::uint64_t before = b.core->inputAccepted();
    b.core->pressButton(5, true);
    render(*b.core, 2, 1000);
    ram = bytesOf(*b.core, rp::MemoryType::Ram);
    CHECK(ram[kRamButtons] == 0x20);
    CHECK(ram[kRamGate] == 0);
    CHECK(b.core->inputAccepted() == before + 1);
}

TEST_CASE("the applied gain reads back", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    b.tone->setGainDb(-6.0f, false);
    CHECK(b.tone->gainDb() == -6.0f);
    CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[kRamGainDb] == static_cast<std::uint8_t>(static_cast<std::int8_t>(-6)));
}

TEST_CASE("a run that overflows the byte arena is dropped whole, counted by its bytes, with no allocation",
          "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    std::vector<std::vector<float>> bufs(2, std::vector<float>(128, 0.0f));
    std::array<float*, 2> ptrs = {bufs[0].data(), bufs[1].data()};
    AudioBlockInfo info{};
    info.frames = 128;
    info.sampleRate = kRate;
    b.core->setBlockLanes(2);
    b.core->prepareForBlock(info);
    b.core->finishBlock(info, ptrs.data(), 2);  // warm
    const std::size_t bound = static_cast<std::size_t>(rp::kMidiInput.bytes) + rp::kBytesInput.bytes;
    const std::size_t chunk = bound / 4;  // four fill the arena, far below the run bound; the fifth overflows it
    const std::vector<std::uint8_t> big(chunk, 0xfe);
    rp::test::beginCountingAllocations();
    for (int i = 0; i < 5; ++i) b.core->pushCoreBytes(0, big.data(), big.size(), false);
    b.core->prepareForBlock(info);
    while (b.core->stepIfBelowTarget(128)) {
    }
    b.core->finishBlock(info, ptrs.data(), 2);
    const auto counted = rp::test::endCountingAllocations();
    CHECK(counted.allocations == 0);
    CHECK(b.core->inputAccepted() == 4 * chunk);
    CHECK(b.core->inputDropped() == chunk);
    CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[kRamMessages] == 4);
}

TEST_CASE("two runs at one frame apply in the order they were staged", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    const std::array<std::uint8_t, 3> first = {0x90, 60, 100};
    const std::array<std::uint8_t, 3> second = {0x90, 72, 100};
    b.core->pushCoreBytes(5, first.data(), first.size(), false);
    b.core->pushCoreBytes(5, second.data(), second.size(), false);
    render(*b.core, 2, 128);
    CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[kRamNote] == 72);
}

TEST_CASE("a message cut by the next status byte is dropped and parsing resumes there", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    const std::array<std::uint8_t, 5> run = {0x90, 0x3c, 0x90, 0x48, 0x7f};
    b.core->pushCoreBytes(0, run.data(), run.size(), false);
    render(*b.core, 2, 128);
    const auto ram = bytesOf(*b.core, rp::MemoryType::Ram);
    CHECK(ram[kRamNote] == 0x48);
    CHECK(ram[kRamLastSize] == 5);
    CHECK(ram[kRamMessages] == 1);
}

TEST_CASE("button 0 does nothing before a note has sounded", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    b.core->pressButton(0, true);
    CHECK(silent(render(*b.core, 2, 1000)[0]));
    const auto ram = bytesOf(*b.core, rp::MemoryType::Ram);
    CHECK(ram[kRamGate] == 0);
    CHECK(ram[kRamButtons] == 1);
}

namespace {

// A tracker ROM: the battery ROM with flags bit 1 set too (0x03), as the fixture tracker cart's ROMs are written.
std::vector<std::uint8_t> trackerRom() {
    auto rom = romFile("tone-battery.rpfix");
    rom[6] |= 2;
    return rom;
}

void writeRam(SystemBase& core, std::size_t at, std::initializer_list<std::uint8_t> bytes) {
    auto ram = core.getMemory(rp::MemoryType::Ram, rp::AccessType::ReadWrite);
    std::size_t i = at;
    for (const std::uint8_t byte : bytes) ram.write(i++, byte);
}

// Renders blocks of `frames` until `total` frames have run.
void renderFrames(SystemBase& core, std::uint32_t total, std::uint32_t frames) {
    for (std::uint32_t done = 0; done < total; done += frames) render(core, 2, frames);
}

// A plain (64-byte, RPFXST01) state as a non-tracker ROM writes it, built by hand: the phase, note, gate, transpose
// and level at 8 to 15, the 32-byte battery, the 16-byte RAM.
std::vector<std::uint8_t> plainState(const std::array<std::uint8_t, kRamSize>& ram) {
    std::vector<std::uint8_t> state(kStateSize, 0);
    std::memcpy(state.data(), "RPFXST01", 8);
    state[15] = 100;
    std::copy(ram.begin(), ram.end(), state.begin() + 16 + static_cast<std::ptrdiff_t>(kSramSize));
    return state;
}

}  // namespace

TEST_CASE("a tracker ROM's boot latch rises at the end of the block that reaches frame 9600", "[consolefix][tracker]") {
    struct Plan {
        std::uint32_t block;
        std::uint32_t lastZero;  // the count of blocks after which RAM 9 still reads 0
    };
    for (const Plan plan : {Plan{64, 149}, Plan{1000, 9}, Plan{12000, 0}}) {
        auto b = build(trackerRom());
        REQUIRE(b.core);
        CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[9] == 0);
        for (std::uint32_t i = 0; i < plan.lastZero; ++i) render(*b.core, 2, plan.block);
        CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[9] == 0);
        render(*b.core, 2, plan.block);
        CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[9] == 1);
    }
}

TEST_CASE("a tracker ROM's boot erases the working song, even one written inside the window", "[consolefix][tracker]") {
    auto b = build(trackerRom());
    REQUIRE(b.core);
    writeRam(*b.core, 10, {1, 'A', 'B', 'C', 'D', 64});
    renderFrames(*b.core, 4000, 1000);
    CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[15] == 64);  // untouched until the latch
    renderFrames(*b.core, 6000, 1000);
    const auto ram = bytesOf(*b.core, rp::MemoryType::Ram);
    CHECK(ram[9] == 1);
    for (std::size_t i = 10; i < 16; ++i) CHECK(ram[i] == 0);
}

TEST_CASE("a tracker ROM's button 0 toggles its working song's note", "[consolefix][tracker]") {
    auto b = build(trackerRom());
    REQUIRE(b.core);
    renderFrames(*b.core, 10000, 1000);
    writeRam(*b.core, 15, {64});

    b.core->pressButton(0, true);
    const auto first = render(*b.core, 2, 1000);
    auto ram = bytesOf(*b.core, rp::MemoryType::Ram);
    CHECK(ram[kRamNote] == 64);
    CHECK(ram[kRamGate] == 1);
    CHECK_FALSE(silent(first[0]));

    b.core->pressButton(0, false);  // a release does nothing
    CHECK_FALSE(silent(render(*b.core, 2, 1000)[0]));
    CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[kRamGate] == 1);

    b.core->pressButton(0, true);  // the second press stops it
    CHECK(silent(render(*b.core, 2, 1000)[0]));
    CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[kRamGate] == 0);
    b.core->pressButton(0, false);
    CHECK(silent(render(*b.core, 2, 1000)[0]));
}

TEST_CASE("a playing song survives a beat's note-on and note-off, and the toggle still stops it",
          "[consolefix][tracker]") {
    auto b = build(trackerRom());
    REQUIRE(b.core);
    renderFrames(*b.core, 10000, 1000);
    writeRam(*b.core, 15, {64});
    b.core->pressButton(0, true);
    b.core->pressButton(0, false);
    CHECK_FALSE(silent(render(*b.core, 2, 1000)[0]));

    noteOn(*b.core, 60);  // the metronome's beat: neither retunes the song nor closes it
    auto ram = bytesOf(*b.core, rp::MemoryType::Ram);
    CHECK(ram[kRamNote] == 64);
    CHECK(ram[kRamGate] == 1);
    send(*b.core, 0x80, 60, 0);
    send(*b.core, 0x80, 64, 0);  // not even the song's own note number
    CHECK_FALSE(silent(render(*b.core, 2, 1000)[0]));
    CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[kRamGate] == 1);

    b.core->pressButton(0, true);  // the toggle stops it
    CHECK(silent(render(*b.core, 2, 1000)[0]));
    CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[kRamGate] == 0);
    noteOn(*b.core, 60);  // with the song stopped a MIDI note sounds as it does for any ROM, and is no play state
    CHECK_FALSE(silent(render(*b.core, 2, 1000)[0]));
    CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[kRamGate] == 0);
    b.core->pressButton(0, true);  // and a press starts the song
    CHECK_FALSE(silent(render(*b.core, 2, 1000)[0]));
    CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[kRamGate] == 1);
    CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[kRamNote] == 64);
}

TEST_CASE("a tracker ROM with no song sounds nothing on button 0", "[consolefix][tracker]") {
    auto b = build(trackerRom());
    REQUIRE(b.core);
    renderFrames(*b.core, 10000, 1000);
    b.core->pressButton(0, true);
    CHECK(silent(render(*b.core, 2, 1000)[0]));
    CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[kRamGate] == 0);
}

TEST_CASE("a tracker ROM's battery is never written by the core", "[consolefix][tracker]") {
    std::vector<std::uint8_t> seeded(kSramSize);
    for (std::size_t i = 0; i < seeded.size(); ++i) seeded[i] = static_cast<std::uint8_t>(0xa0 + i);
    auto b = build(trackerRom(), Layout::Mix, 0, seeded);
    REQUIRE(b.core);
    REQUIRE(b.core->sram() != nullptr);
    renderFrames(*b.core, 10000, 1000);
    writeRam(*b.core, 15, {64});
    b.core->pressButton(0, true);
    render(*b.core, 2, 1000);
    b.core->pressButton(0, false);
    noteOn(*b.core, 67);
    send(*b.core, 0x80, 67, 0);
    noteOn(*b.core, 70);
    render(*b.core, 2, 1000);
    CHECK(bytesOf(*b.core, rp::MemoryType::Sram) == seeded);
    CHECK(b.core->saveSramBytes() == seeded);
}

TEST_CASE("a tracker ROM's savestate is RPFXST02 with the frame count, and a plain one loads booted",
          "[consolefix][tracker]") {
    auto a = build(trackerRom());
    REQUIRE(a.core);
    renderFrames(*a.core, 10000, 1000);
    writeRam(*a.core, 10, {1, 'S', 'O', 'N', 'G', 64});
    const auto state = a.core->saveStateBytes();
    REQUIRE(state.size() == kTrackerStateSize);
    CHECK(std::memcmp(state.data(), "RPFXST02", 8) == 0);
    CHECK(state[kStateSize] == (10000 & 0xff));  // 10000 = 0x2710, little endian
    CHECK(state[kStateSize + 1] == 0x27);

    auto fresh = build(trackerRom(), Layout::Mix, 0, {}, state);
    REQUIRE(fresh.core);
    const auto ram = bytesOf(*fresh.core, rp::MemoryType::Ram);
    CHECK(ram == bytesOf(*a.core, rp::MemoryType::Ram));
    CHECK(ram[9] == 1);
    render(*fresh.core, 2, 1000);
    CHECK(bytesOf(*fresh.core, rp::MemoryType::Ram)[15] == 64);  // no second flip

    // A plain record from a booted ROM: booted, and no flip either.
    std::array<std::uint8_t, kRamSize> ramImage{};
    ramImage[9] = 1;
    ramImage[15] = 60;
    auto plain = build(trackerRom(), Layout::Mix, 0, {}, plainState(ramImage));
    REQUIRE(plain.core);
    render(*plain.core, 2, 1000);
    CHECK(bytesOf(*plain.core, rp::MemoryType::Ram)[9] == 1);
    CHECK(bytesOf(*plain.core, rp::MemoryType::Ram)[15] == 60);

    // A plain record from before the latch: not booted, and the latch rises on its own.
    ramImage[9] = 0;
    auto early = build(trackerRom(), Layout::Mix, 0, {}, plainState(ramImage));
    REQUIRE(early.core);
    CHECK(bytesOf(*early.core, rp::MemoryType::Ram)[9] == 0);
    renderFrames(*early.core, 10000, 1000);
    CHECK(bytesOf(*early.core, rp::MemoryType::Ram)[9] == 1);
    CHECK(bytesOf(*early.core, rp::MemoryType::Ram)[15] == 0);

    // A tracker record on a plain ROM is refused: the plain ROM reads RPFXST01 and 64 bytes alone.
    auto refused = build(romFile("tone-battery.rpfix"), Layout::Mix, 0, {}, state);
    REQUIRE(refused.core);
    CHECK(bytesOf(*refused.core, rp::MemoryType::Ram)[15] == 0);
}

TEST_CASE("a ROM without the tracker flag keeps its state, battery count and retrigger as they were",
          "[consolefix][tracker]") {
    auto b = build(romFile("tone-battery.rpfix"));
    REQUIRE(b.core);
    renderFrames(*b.core, 12000, 1000);
    CHECK(bytesOf(*b.core, rp::MemoryType::Ram)[9] == 0);  // no latch, ever
    const auto state = b.core->saveStateBytes();
    CHECK(state.size() == kStateSize);
    CHECK(std::memcmp(state.data(), "RPFXST01", 8) == 0);

    writeRam(*b.core, 15, {60});
    b.core->pressButton(0, true);
    CHECK(silent(render(*b.core, 2, 1000)[0]));  // no note has sounded: nothing to retrigger
    b.core->pressButton(0, false);
    render(*b.core, 2, 1000);

    noteOn(*b.core, 69);
    CHECK(bytesOf(*b.core, rp::MemoryType::Sram)[0] == 0);  // the count lands when the block consumes the note
    render(*b.core, 2, 1000);
    CHECK(bytesOf(*b.core, rp::MemoryType::Sram)[0] == 1);
    send(*b.core, 0x80, 69, 0);
    CHECK(silent(render(*b.core, 2, 1000)[0]));
    b.core->pressButton(0, true);
    CHECK_FALSE(silent(render(*b.core, 2, 1000)[0]));  // retriggers while held
    b.core->pressButton(0, false);
    CHECK(silent(render(*b.core, 2, 1000)[0]));  // the release closes it
    CHECK(bytesOf(*b.core, rp::MemoryType::Sram)[0] == 1);  // the retrigger is no note-on
}

TEST_CASE("the state ceiling is 512 KiB over a 64-byte live state, and publishing it allocates nothing",
          "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    CHECK(b.core->stateSnapshotCapacity() == kStateCeiling);
    render(*b.core, 2, 256);
    std::vector<std::uint8_t> slot(b.core->stateSnapshotCapacity() + 4);
    CHECK(b.core->readStateSnapshot(slot.data(), slot.size()) == kStateSize);
    CHECK(b.core->saveStateBytes().size() == kStateSize);

    std::vector<std::vector<float>> bufs(2, std::vector<float>(256, 0.0f));
    float* lanes[2] = {bufs[0].data(), bufs[1].data()};
    AudioBlockInfo info{};
    info.frames = 256;
    info.sampleRate = kRate;
    rp::test::beginCountingAllocations();
    for (int i = 0; i < 400; ++i) {
        b.core->setBlockLanes(2);
        b.core->prepareForBlock(info);
        b.core->finishBlock(info, lanes, 2);
    }
    CHECK(rp::test::endCountingAllocations().allocations == 0);
}

TEST_CASE("a long ROM name is kept by the core", "[consolefix]") {
    const std::string name(64, 'n');
    auto b = build(romFile("tone.rpfix"), Layout::Mix, 0, {}, {}, kRate, name);
    REQUIRE(b.core);
    CHECK(b.tone->romName() == name);
    CHECK(build(romFile("tone.rpfix")).tone->romName().empty());
}

TEST_CASE("the debug target answers every service", "[consolefix]") {
    const auto rom = romFile("tone.rpfix");
    auto b = build(rom);
    REQUIRE(b.core);
    rp::IDebugTarget* dbg = b.core->debugTarget();
    REQUIRE(dbg != nullptr);

    CHECK_FALSE(dbg->loadLabels(std::string(RP_CONSOLEFIX_ROMS_DIR) + "/missing.labels"));
    REQUIRE(dbg->loadLabels(std::string(RP_CONSOLEFIX_ROMS_DIR) + "/tone.labels"));
    REQUIRE(dbg->symbolAddress("fixture_console_reset_vector").has_value());
    CHECK(*dbg->symbolAddress("fixture_console_reset_vector") == 0);
    CHECK_FALSE(dbg->symbolAddress("no_such_label").has_value());

    // The CPU is the system's: the registers, the program counter and the ROM bytes.
    const auto registers = b.core->getCpuRegisters();
    REQUIRE_FALSE(registers.empty());
    CHECK(std::any_of(registers.begin(), registers.end(), [](const rp::CpuRegister& r) { return r.name == "pc"; }));
    CHECK(b.core->getProgramCounter() == std::optional<std::uint32_t>(0));
    CHECK(b.core->readCpuByte(5) == std::optional<std::uint8_t>(rom[5]));
    CHECK(b.core->readCpuByte(16 + 5) == std::optional<std::uint8_t>(rom[5]));

    std::vector<rp::DisasmLine> lines;
    dbg->disassembleInto(0, 4, rp::appendTo(lines));
    REQUIRE(lines.size() == 4);
    CHECK(lines[0].text.find("fixture_console_reset_vector") != std::string::npos);
    CHECK(lines[1].address == 1);
    CHECK(lines[1].bytes.size() > 15);

    dbg->beginProfile();
    for (int i = 0; i < 4; ++i) render(*b.core, 2, 64);
    std::vector<rp::ProfiledFunction> profile;
    dbg->readProfileInto(rp::appendTo(profile));
    REQUIRE_FALSE(profile.empty());
    CHECK(std::any_of(profile.begin(), profile.end(),
                      [](const rp::ProfiledFunction& f) { return f.label == "fixture_console_reset_vector"; }));

    dbg->setTraceEnabled(true);
    for (int i = 0; i < 2; ++i) render(*b.core, 2, 64);
    std::vector<rp::TraceLine> trace;
    dbg->readTraceInto(10, rp::appendTo(trace));
    CHECK(trace.size() == 2);
    CHECK(trace[0].pc == 5);  // the newest first
    dbg->setTraceEnabled(false);

    std::vector<rp::CallFrame> stack;
    dbg->callStackInto(rp::appendTo(stack));
    CHECK(stack.size() == 1);

    CHECK(dbg->getApuState().pulse1.period == 0);

    std::vector<rp::ExpansionAudioState> chips;
    dbg->expansionAudioStateInto(rp::appendTo(chips));
    REQUIRE(chips.size() == 1);
    CHECK(chips[0].chip == "consolefix two-voice tone generator");
    CHECK(chips[0].channels.size() == 2);

    std::vector<rp::PpuState> ppus;
    dbg->ppuStateInto(rp::appendTo(ppus));
    REQUIRE(ppus.size() == 1);
    CHECK(ppus[0].paletteRam.size() == 32);
    // The fixture has no fast video mode, so the fast-video frame counts stay zero.
    CHECK(ppus[0].fastLite == 0);
    CHECK(ppus[0].fastFull == 0);
    CHECK(ppus[0].fastPartial == 0);
    CHECK(ppus[0].fastConverted == 0);

    // The bytes the core consumed, in the order it consumed them, once.
    noteOn(*b.core, 60);
    const std::array<std::uint8_t, 3> raw = {0x80, 60, 0};
    b.core->pushCoreBytes(0, raw.data(), raw.size(), false);
    render(*b.core, 2, 64);
    CHECK(b.core->drainCoreBytes() == std::vector<std::uint8_t>{0x90, 60, 100, 0x80, 60, 0});
    CHECK(b.core->drainCoreBytes().empty());
}

TEST_CASE("the debug target's breakpoints, steps and events run on the pretend CPU", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    rp::IDebugTarget* dbg = b.core->debugTarget();
    REQUIRE(dbg != nullptr);

    const std::vector<rp::BreakpointSpec> specs = {rp::BreakpointSpec{"execute", 3, 0, ""}};
    dbg->setBreakpoints(specs);
    const rp::BreakInfo hit = dbg->runUntilBreak(100);
    CHECK(hit.broke);
    CHECK(hit.pc == 3);
    CHECK(b.core->getProgramCounter() == std::optional<std::uint32_t>(3));
    std::vector<rp::BreakHit> hits;
    CHECK(dbg->drainBreakHitsInto(rp::appendTo(hits)) == 0);
    REQUIRE(hits.size() == 1);
    CHECK(hits[0].pc == 3);
    hits.clear();
    dbg->drainBreakHitsInto(rp::appendTo(hits));
    CHECK(hits.empty());

    CHECK(dbg->step().pc == 4);
    CHECK(dbg->stepOver().pc == 5);
    CHECK(dbg->stepOut().pc == 6);
    CHECK(b.core->stepInstruction() == 1);
    CHECK(b.core->getProgramCounter() == std::optional<std::uint32_t>(7));

    dbg->setBreakpoints({});
    CHECK_FALSE(dbg->runUntilBreak(5).broke);

    // The program counter wraps over the 16 ROM bytes, one step per rendered block.
    auto c = build(romFile("tone.rpfix"));
    REQUIRE(c.core);
    for (int i = 0; i < 18; ++i) render(*c.core, 2, 64);
    CHECK(c.core->getProgramCounter() == std::optional<std::uint32_t>(2));

    // One event per block since the last drain, the oldest dropped past 16.
    std::vector<rp::DebugEvent> events;
    c.core->debugTarget()->drainEventsInto(rp::appendTo(events));
    CHECK(events.size() == 16);
    events.clear();
    c.core->debugTarget()->drainEventsInto(rp::appendTo(events));
    CHECK(events.empty());
    for (int i = 0; i < 3; ++i) render(*c.core, 2, 64);
    c.core->debugTarget()->drainEventsInto(rp::appendTo(events));
    CHECK(events.size() == 3);
}

TEST_CASE("the debug target's trace ring and echo hold their bounds and allocate nothing per block", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    rp::IDebugTarget* dbg = b.core->debugTarget();
    dbg->beginProfile();
    dbg->setTraceEnabled(true);
    std::vector<std::vector<float>> bufs(2, std::vector<float>(64, 0.0f));
    float* lanes[2] = {bufs[0].data(), bufs[1].data()};
    AudioBlockInfo info{};
    info.frames = 64;
    info.sampleRate = kRate;
    const std::array<std::uint8_t, 3> run = {0x90, 60, 100};
    render(*b.core, 2, 64);  // the first block publishes the build-time state
    (void)b.core->drainCoreBytes();
    rp::test::beginCountingAllocations();
    for (int i = 0; i < 200; ++i) {
        b.core->pushCoreBytes(0, run.data(), run.size(), false);
        b.core->setBlockLanes(2);
        b.core->prepareForBlock(info);
        b.core->finishBlock(info, lanes, 2);
    }
    CHECK(rp::test::endCountingAllocations().allocations == 0);
    std::vector<rp::TraceLine> trace;
    dbg->readTraceInto(1000, rp::appendTo(trace));
    CHECK(trace.size() == 64);
    CHECK(b.core->drainCoreBytes().size() == 600);
}

TEST_CASE("every string the debug target hands over is past the short-string buffer, labelled or not",
          "[consolefix]") {
    constexpr std::size_t kLong = 15;  // libstdc++ and MSVC both keep up to 15 characters inline
    for (const bool labelled : {false, true}) {
        INFO("labels loaded: " << labelled);
        auto b = build(romFile("tone.rpfix"));
        REQUIRE(b.core);
        rp::IDebugTarget* dbg = b.core->debugTarget();
        if (labelled) REQUIRE(dbg->loadLabels(std::string(RP_CONSOLEFIX_ROMS_DIR) + "/tone.labels"));
        dbg->beginProfile();
        dbg->setTraceEnabled(true);
        for (int i = 0; i < 7; ++i) render(*b.core, 2, 64);  // the pc is 7, past every label's own address but one
        for (const auto& r : b.core->getCpuRegisters()) {
            if (r.name == "accumulator of the fixture console") CHECK(r.name.size() > kLong);
        }

        std::vector<rp::CallFrame> stack;
        dbg->callStackInto(rp::appendTo(stack));
        REQUIRE(stack.size() == 1);
        CHECK(stack[0].label.size() > kLong);

        std::vector<rp::ProfiledFunction> profile;
        dbg->readProfileInto(rp::appendTo(profile));
        REQUIRE_FALSE(profile.empty());
        if (labelled) CHECK(profile.size() <= 2);  // the blocks at 0 to 3 and at 4 to 6
        std::uint64_t counted = 0;
        for (const auto& f : profile) {
            CHECK(f.label.size() > kLong);
            CHECK(f.callCount == f.exclusiveCycles);
            counted += f.exclusiveCycles;
        }
        CHECK(counted == 7);

        std::vector<rp::TraceLine> trace;
        dbg->readTraceInto(10, rp::appendTo(trace));
        REQUIRE(trace.size() == 7);
        for (const auto& t : trace) CHECK(t.text.size() > kLong);

        std::vector<rp::DisasmLine> lines;
        dbg->disassembleInto(6, 4, rp::appendTo(lines));
        REQUIRE(lines.size() == 4);
        for (const auto& l : lines) {
            CHECK(l.text.size() > kLong);
            CHECK(l.bytes.size() > kLong);
        }
    }
}

TEST_CASE("the expansion chip's voice B sounds an octave above voice A", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    noteOn(*b.core, 69);
    render(*b.core, 2, 64);
    std::vector<rp::ExpansionAudioState> chips;
    b.core->debugTarget()->expansionAudioStateInto(rp::appendTo(chips));
    REQUIRE(chips.size() == 1);
    REQUIRE(chips[0].channels.size() == 2);
    CHECK(chips[0].channels[0].enabled);
    CHECK(chips[0].channels[0].frequency == Catch::Approx(440.0));
    CHECK(chips[0].channels[1].frequency == Catch::Approx(880.0));
}

TEST_CASE("the echo past its bound keeps a whole prefix of what was consumed", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    // Runs of 1000 bytes, each tagged by its first byte, until the arena holds more than the echo's bound.
    constexpr std::size_t kRun = 1000;
    std::vector<std::uint8_t> run(kRun, 0x01);
    std::size_t pushed = 0;
    std::vector<std::uint8_t> expected;
    while (expected.size() < 2 * (std::size_t(rp::kMidiInput.bytes) + rp::kBytesInput.bytes)) {
        run[0] = static_cast<std::uint8_t>(0x80 | (pushed & 0x7f));
        b.core->pushCoreBytes(0, run.data(), run.size(), true);  // flushing: the queue holds this run alone
        render(*b.core, 2, 64);
        expected.insert(expected.end(), run.begin(), run.end());
        ++pushed;
    }
    const auto echoed = b.core->drainCoreBytes();
    REQUIRE_FALSE(echoed.empty());
    CHECK(echoed.size() < expected.size());
    CHECK(echoed.size() % kRun == 0);
    CHECK(std::equal(echoed.begin(), echoed.end(), expected.begin()));
}

TEST_CASE("a full echo stays closed to a small run in a later block until it is drained", "[consolefix]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    constexpr std::size_t kBound = std::size_t(rp::kMidiInput.bytes) + rp::kBytesInput.bytes;
    // Fill the echo to within 1000 bytes of its bound, 1000 bytes a block (flushing, so each block holds one run).
    std::vector<std::uint8_t> big(1000, 0x01);
    std::vector<std::uint8_t> expected;
    while (expected.size() + 2 * big.size() <= kBound) {
        b.core->pushCoreBytes(0, big.data(), big.size(), true);
        render(*b.core, 2, 64);
        expected.insert(expected.end(), big.begin(), big.end());
    }
    // A run that does not fit, then a small one in the next block that would.
    std::vector<std::uint8_t> large(kBound - expected.size() + 1, 0x02);
    large.resize(std::min<std::size_t>(large.size(), 20000), 0x02);
    REQUIRE(expected.size() + large.size() > kBound);
    b.core->pushCoreBytes(0, large.data(), large.size(), true);
    render(*b.core, 2, 64);
    const std::array<std::uint8_t, 3> small = {0x90, 60, 100};
    b.core->pushCoreBytes(0, small.data(), small.size(), true);
    render(*b.core, 2, 64);
    CHECK(b.core->drainCoreBytes() == expected);

    // After the drain the echo resumes.
    b.core->pushCoreBytes(0, small.data(), small.size(), true);
    render(*b.core, 2, 64);
    CHECK(b.core->drainCoreBytes() == std::vector<std::uint8_t>(small.begin(), small.end()));
}

// ---- the accepted logs and rp.consolefix.cart ----------------------------------------------------------------------

extern "C" const rp_package* rp_consolefix_package(void);

TEST_CASE("the accepted logs hold what onMidi and pushCoreBytes took, in order, before any parsing",
          "[consolefix][cart]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    CHECK(b.tone->acceptedMidi().empty());
    CHECK(b.tone->acceptedBytes().empty());
    send(*b.core, 0x90, 60, 100);
    // A stray data byte the core skips still counts as accepted, and a flushing push is logged as any other.
    const std::array<std::uint8_t, 4> stray = {0x10, 0x20, 0x30, 0x40};
    b.core->pushCoreBytes(0, stray.data(), stray.size(), false);
    send(*b.core, 0x80, 60, 0);
    const std::array<std::uint8_t, 3> flushed = {0x90, 72, 100};
    b.core->pushCoreBytes(0, flushed.data(), flushed.size(), true);
    CHECK(b.tone->acceptedMidi() == std::vector<std::uint8_t>{0x90, 60, 100, 0x80, 60, 0});
    CHECK(b.tone->acceptedBytes() == std::vector<std::uint8_t>{0x10, 0x20, 0x30, 0x40, 0x90, 72, 100});
    // The block consumes the queue, the logs keep what was taken.
    render(*b.core, 2, 128);
    CHECK(b.tone->acceptedMidi().size() == 6);
    CHECK(b.tone->acceptedBytes().size() == 7);
    CHECK(b.tone->acceptedMidiOver() == 0);
    CHECK(b.tone->acceptedBytesOver() == 0);
}

TEST_CASE("an accepted log keeps kLogCap bytes and counts the rest", "[consolefix][cart]") {
    auto b = build(romFile("tone.rpfix"));
    REQUIRE(b.core);
    const std::vector<std::uint8_t> chunk(1024, 0x55);
    for (std::size_t sent = 0; sent < kLogCap; sent += chunk.size())
        b.core->pushCoreBytes(0, chunk.data(), chunk.size(), true);
    CHECK(b.tone->acceptedBytes().size() == kLogCap);
    CHECK(b.tone->acceptedBytesOver() == 0);
    const std::array<std::uint8_t, 5> more = {1, 2, 3, 4, 5};
    b.core->pushCoreBytes(0, more.data(), more.size(), true);
    CHECK(b.tone->acceptedBytes().size() == kLogCap);
    CHECK(b.tone->acceptedBytesOver() == 5);
    // The midi log is its own count.
    CHECK(b.tone->acceptedMidi().empty());
    CHECK(b.tone->acceptedMidiOver() == 0);
}

namespace {

std::vector<std::uint8_t> toneRom(const std::string&) { return romFile("tone.rpfix"); }

}  // namespace

TEST_CASE("rp.consolefix.cart takes the expansion volume a driven cart is given, and logs its latest value",
          "[consolefix][cart]") {
    rp::testing::NodeRig rig{kRate, 512, {rp_consolefix_package()}, toneRom};
    clearFixtureCartLog();
    CHECK(std::isnan(fixtureCartLog().expansionVolume));
    // The cart beside a tone system and a feed, as the case below places it, with the param buildGraph gives a driven
    // cart from its system's knob.
    const auto result = rig.set(
        R"({"nodes":[{"id":"feed","type":"rp.test.feed"},{"id":"sys","type":"rp.consolefix.tone","settings":{)" +
        rig.boot("rp.consolefix.tone", 1) +
        R"(}},{"id":"cart","type":"rp.consolefix.cart","params":{"expansionVolume":40}},)"
        R"({"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],"wires":[)"
        R"({"from":"sys.mix","to":"out.out.1-2"},)"
        R"({"from":"feed.midi","to":"sys.midi"},{"from":"feed.midi","to":"cart.midi"}]})");
    std::string why;
    for (const auto& e : result.errors) why += e.nodeId + "." + e.port + " " + e.code + ": " + e.message + "; ";
    INFO(why);
    REQUIRE(result.ok);
    std::array<std::vector<float>, 2> lanes{std::vector<float>(512), std::vector<float>(512)};
    std::array<float*, 2>             ptrs{lanes[0].data(), lanes[1].data()};
    rp_transport                      transport{kRate, 120.0, 0.0, 0};
    rig.host->processBlock(512, transport, ptrs.data(), 2);
    CHECK(fixtureCartLog().expansionVolume == 40.0);
    REQUIRE(rig.host->setParam("cart", "expansionVolume", 75.0));
    rig.host->processBlock(512, transport, ptrs.data(), 2);
    CHECK(fixtureCartLog().expansionVolume == 75.0);
    clearFixtureCartLog();
    CHECK(std::isnan(fixtureCartLog().expansionVolume));
}

TEST_CASE("rp.consolefix.cart logs exactly what the system beside it accepted, long MIDI under bytes",
          "[consolefix][cart]") {
    rp::testing::NodeRig rig{kRate, 512, {rp_consolefix_package()}, toneRom};
    clearFixtureCartLog();
    // A feed's midi and bytes wired to a tone system and to the cart, as buildGraph fans a protocol node's out.
    const auto result = rig.set(
        R"({"nodes":[{"id":"feed","type":"rp.test.feed"},{"id":"sys","type":"rp.consolefix.tone","settings":{)" +
        rig.boot("rp.consolefix.tone", 1) +
        R"(}},{"id":"cart","type":"rp.consolefix.cart"},)"
        R"({"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],"wires":[)"
        R"({"from":"sys.mix","to":"out.out.1-2"},)"
        R"({"from":"feed.midi","to":"sys.midi"},{"from":"feed.bytes","to":"sys.bytes"},)"
        R"({"from":"feed.midi","to":"cart.midi"},{"from":"feed.bytes","to":"cart.bytes"}]})");
    std::string why;
    for (const auto& e : result.errors) why += e.nodeId + "." + e.port + " " + e.code + ": " + e.message + "; ";
    INFO(why);
    REQUIRE(result.ok);
    auto* tone = static_cast<ToneSystem*>(rig.builtCore(1));
    REQUIRE(tone != nullptr);
    auto& feed = rig.node<rp::testing::Feed>("feed");

    std::array<std::vector<float>, 2> lanes{std::vector<float>(512), std::vector<float>(512)};
    std::array<float*, 2> ptrs{lanes[0].data(), lanes[1].data()};
    rp_transport transport{kRate, 120.0, 0.0, 0};
    // Block one: a short MIDI message, a run longer than a MidiEvent holds (which goes down the byte path), a bytes
    // message. Block two: a flushing bytes message and another short MIDI message.
    feed.next[rp::testing::Feed::Midi].push_back({4, {0x90, 60, 100}, 0});
    feed.next[rp::testing::Feed::Midi].push_back({8, {0x90, 62, 100, 0x80, 62, 0}, 0});
    feed.next[rp::testing::Feed::Bytes].push_back({12, {0xf0, 0x7d, 0x01, 0xf7}, 0});
    rig.host->processBlock(512, transport, ptrs.data(), 2);
    feed.next[rp::testing::Feed::Bytes].push_back({0, {0x90, 72, 100}, RP_MESSAGE_FLUSH});
    feed.next[rp::testing::Feed::Midi].push_back({16, {0x80, 60, 0}, 0});
    rig.host->processBlock(512, transport, ptrs.data(), 2);

    const FixtureCartLog cart = fixtureCartLog();
    CHECK(cart.midi == std::vector<std::uint8_t>{0x90, 60, 100, 0x80, 60, 0});
    CHECK(cart.bytes == std::vector<std::uint8_t>{0x90, 62, 100, 0x80, 62, 0, 0xf0, 0x7d, 0x01, 0xf7, 0x90, 72, 100});
    CHECK(cart.midi == tone->acceptedMidi());
    CHECK(cart.bytes == tone->acceptedBytes());
    CHECK(cart.midiOver == 0);
    CHECK(cart.bytesOver == 0);

    clearFixtureCartLog();
    CHECK(fixtureCartLog().midi.empty());
    CHECK(fixtureCartLog().bytes.empty());
}

// ---- rp.consolefix.ring --------------------------------------------------------------------------------------------

namespace {

// A constant on both channels, standing in for whatever feeds the ring.
struct RingSourceSettings {
    float level = 0.5f;
};

struct RingSource {
    static constexpr const char* id = "rp.consolefix-test.const";
    using Settings = RingSourceSettings;
    struct { rp::audio_out<rp::stereo> out; } outputs;

    float level = 0.5f;
    void on_settings(const Settings& s) noexcept { level = s.level; }
    void process(const rp::Block& b) noexcept {
        for (std::uint32_t c = 0; c < outputs.out.channel_count; ++c)
            for (std::uint32_t i = 0; i < b.frames(); ++i) outputs.out[c][i] = level;
    }
};

const rp_package* ringTestPackage() {
    static const rp_node_type* const kTypes[] = {rp::node_type<RingSource>()};
    static const rp_package kPackage{RP_ABI_VERSION, R"({"id":"rp.consolefix-test"})",
                                     static_cast<std::uint32_t>(std::size(kTypes)), kTypes};
    return &kPackage;
}

// A rig placing source -> ring -> the host's stereo output, with the ring's frequency at its default.
struct RingRig {
    rp::testing::NodeRig rig{kRate, 512, {rp_consolefix_package(), ringTestPackage()}};
    std::array<std::vector<float>, 2> lanes{std::vector<float>(512), std::vector<float>(512)};
    std::array<float*, 2> ptrs{lanes[0].data(), lanes[1].data()};
    rp_transport transport{kRate, 120.0, 0.0, 0};

    explicit RingRig(float level) {
        const auto result =
            rig.set(R"({"nodes":[{"id":"src","type":"rp.consolefix-test.const","settings":{"level":)" +
                    std::to_string(level) +
                    R"(}},{"id":"ring","type":"rp.consolefix.ring"},)"
                    R"({"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],"wires":[)"
                    R"({"from":"src.out","to":"ring.in"},{"from":"ring.out","to":"out.out.1-2"}]})");
        std::string why;
        for (const auto& e : result.errors) why += e.nodeId + "." + e.port + " " + e.code + ": " + e.message + "; ";
        INFO(why);
        REQUIRE(result.ok);
    }

    // The next `frames` samples of both channels.
    std::array<std::vector<float>, 2> block(std::uint32_t frames) {
        rig.host->processBlock(frames, transport, ptrs.data(), 2);
        return {std::vector<float>(lanes[0].begin(), lanes[0].begin() + frames),
                std::vector<float>(lanes[1].begin(), lanes[1].begin() + frames)};
    }
};

}  // namespace

TEST_CASE("the ring node outputs a constant input times a sine of its frequency, sample for sample", "[ring]") {
    constexpr float kLevel = 0.5f;
    RingRig r(kLevel);
    const double f = 30.0;  // the param's default
    // Three blocks, so the phase carries over from one to the next.
    std::uint64_t n = 0;
    for (const std::uint32_t frames : {64u, 100u, 512u}) {
        const auto out = r.block(frames);
        for (std::uint32_t i = 0; i < frames; ++i, ++n)
            for (int c = 0; c < 2; ++c)
                REQUIRE(static_cast<double>(out[c][i]) ==
                        Catch::Approx(kLevel * std::sin(2.0 * std::numbers::pi * f * static_cast<double>(n) / kRate)).margin(1e-6));
    }
}

TEST_CASE("the ring node's frequency param moves the modulating sine", "[ring]") {
    constexpr float kLevel = 1.0f;
    RingRig r(kLevel);
    r.block(480);  // 10 ms at 30 Hz: the phase is not at zero when the frequency changes
    const double phase0 = 30.0 * 480.0 / kRate;
    REQUIRE(r.rig.host->setParam("ring", "frequency", 440.0));
    const auto out = r.block(256);
    // The new frequency runs on from the phase the old one reached.
    for (std::uint32_t i = 0; i < 256; ++i)
        REQUIRE(static_cast<double>(out[0][i]) ==
                Catch::Approx(std::sin(2.0 * std::numbers::pi * (phase0 + 440.0 * i / kRate))).margin(1e-5));
    CHECK(static_cast<double>(out[1][17]) == static_cast<double>(out[0][17]));
}

TEST_CASE("the pace knob changes nothing the core renders, and the core reports it as a counter", "[consolefix]") {
    auto exact = build(romFile("tone.rpfix"));
    auto fast = build(romFile("tone.rpfix"));
    REQUIRE(exact.core);
    REQUIRE(fast.core);
    fast.tone->setPace(Pace::Fast);
    CHECK(exact.tone->pace() == Pace::Exact);
    CHECK(fast.tone->pace() == Pace::Fast);
    noteOn(*exact.core, 69);
    noteOn(*fast.core, 69);
    CHECK(render(*exact.core, 2) == render(*fast.core, 2));

    std::vector<CoreCounter> counters;
    fast.core->coreCountersInto(rp::appendTo(counters));
    REQUIRE(counters.size() == 2);
    CHECK(std::string(counters[0].name) == "consolefix.blocks");
    CHECK(std::string(counters[1].name) == "consolefix.pace");
    CHECK(counters[1].value == 1);
}

TEST_CASE("rp.consolefix.tone takes pace exact or fast, live, and refuses the role's auto", "[consolefix]") {
    rp::testing::NodeRig rig{kRate, 512, {rp_consolefix_package()}, toneRom};
    const auto document = [&](const std::string& extra) {
        return R"({"nodes":[{"id":"sys","type":"rp.consolefix.tone","settings":{)" +
               rig.boot("rp.consolefix.tone", 1, extra) +
               R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],)"
               R"("wires":[{"from":"sys.mix","to":"out.out.1-2"}]})";
    };
    std::array<std::vector<float>, 2> lanes{std::vector<float>(512), std::vector<float>(512)};
    std::array<float*, 2>             ptrs{lanes[0].data(), lanes[1].data()};
    rp_transport                      transport{kRate, 120.0, 0.0, 0};

    REQUIRE(rig.set(document(R"("pace":"fast")")).ok);
    auto* const tone = static_cast<ToneSystem*>(rig.builtCore(1));
    REQUIRE(tone != nullptr);
    CHECK(tone->pace() == Pace::Fast);  // the build took it from the settings

    REQUIRE(rig.set(document(R"("pace":"exact")")).ok);
    rig.host->processBlock(512, transport, ptrs.data(), 2);
    CHECK(rig.builtCore(1) == tone);    // live: the same core
    CHECK(tone->pace() == Pace::Exact);

    // The role's `auto` is resolved by the graph build; a document carrying it is refused.
    const auto refused = rig.set(document(R"("pace":"auto")"));
    REQUIRE_FALSE(refused.ok);
    REQUIRE_FALSE(refused.errors.empty());
    CHECK(refused.errors.front().code == "settings-invalid");

    // A document that drops the field leaves the core as the last one carrying it left it: set to a value that is not
    // the default, so a drop that reset the knob would show.
    REQUIRE(rig.set(document(R"("pace":"fast")")).ok);
    rig.host->processBlock(512, transport, ptrs.data(), 2);
    REQUIRE(tone->pace() == Pace::Fast);
    REQUIRE(rig.set(document("")).ok);
    rig.host->processBlock(512, transport, ptrs.data(), 2);
    CHECK(rig.builtCore(1) == tone);
    CHECK(tone->pace() == Pace::Fast);
}
