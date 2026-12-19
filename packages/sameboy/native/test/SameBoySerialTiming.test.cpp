// Guards the intra-block timing of SameBoy serial input (SameBoySystem::pushSerialIn +
// nextSerialInBit + the finishBlock offset rebase). Host MIDI reaches mGB/LSDj over the GB
// serial port; DPF delivers each MidiEvent with an intra-block sample offset, and that offset
// must survive to delivery so a burst of fast MIDI keeps its timing instead of collapsing to the
// block start. A byte scheduled at offset N must NOT begin shifting before audioFrameCount_
// reaches N, and a byte scheduled past the block end must be rebased (offset -= frames), mirroring
// the pending-button queue this path is modelled on.
//
// The gate lives on `audioFrameCount_` (public), so these checks drive it directly rather than
// booting a ROM into serial-ready state. Run via `pnpm test:plugin`.

#include <cstdint>
#include <cstdio>
#include <memory>
#include <vector>

#include <catch2/catch_test_macros.hpp>

#include "system/SystemTypes.hpp"
#include "system/sameboy/SameBoyConfig.hpp"
#include "system/sameboy/SameBoySystem.hpp"

#ifndef RP_MGB_ROM_PATH
#error "RP_MGB_ROM_PATH must be defined (path to packages/mgb/rom/mGB.gb)"
#endif

namespace {

std::vector<std::uint8_t> readRom() {
    std::FILE* f = std::fopen(RP_MGB_ROM_PATH, "rb");
    REQUIRE(f != nullptr);
    std::fseek(f, 0, SEEK_END);
    const long n = std::ftell(f);
    std::fseek(f, 0, SEEK_SET);
    REQUIRE(n > 0);
    std::vector<std::uint8_t> bytes(static_cast<std::size_t>(n));
    REQUIRE(std::fread(bytes.data(), 1, bytes.size(), f) == bytes.size());
    std::fclose(f);
    return bytes;
}

std::unique_ptr<SameBoySystem> buildMgb() {
    SameBoyConfig cfg;
    cfg.model = SameBoyModel::DmgB;
    auto sys = std::make_unique<SameBoySystem>(1, cfg, readRom());
    sys->onActivate(48000.0);
    return sys;
}

#ifdef RP_IDLE_ROM_PATH
// The idle-skip test ROM with $014F set to `testCase` (the same built image the [idle] cases drive), for the cases
// that need a wait loop the skip can engage in. `runSerialByte` boots such a case to its wait with no input queued.
std::vector<std::uint8_t> readIdleRom(std::uint8_t testCase) {
    std::FILE* f = std::fopen(RP_IDLE_ROM_PATH, "rb");
    REQUIRE(f != nullptr);
    std::fseek(f, 0, SEEK_END);
    const long n = std::ftell(f);
    std::fseek(f, 0, SEEK_SET);
    REQUIRE(n > 0x150);
    std::vector<std::uint8_t> bytes(static_cast<std::size_t>(n));
    REQUIRE(std::fread(bytes.data(), 1, bytes.size(), f) == bytes.size());
    std::fclose(f);
    bytes[0x14F] = testCase;
    return bytes;
}
#endif

// Shift a full byte out MSB-first through nextSerialInBit(), reassembling it.
std::uint8_t drainByte(SameBoySystem& sys) {
    std::uint8_t out = 0;
    for (int i = 0; i < 8; ++i) {
        out = static_cast<std::uint8_t>((out << 1) | (sys.nextSerialInBit() ? 1u : 0u));
    }
    return out;
}

} // namespace

TEST_CASE("SameBoy serial byte does not shift before its scheduled offset", "[audio][sameboy][serial]") {
    auto sys = buildMgb();
    sys->pushSerialIn(/*frame=*/500, /*byte=*/0xAB);

    // Before the offset is reached, nextSerialInBit() is idle-high and consumes nothing — the byte
    // stays queued and no bit of it has started shifting.
    sys->audioFrameCount_ = 0;
    for (int i = 0; i < 16; ++i) {
        CHECK(sys->nextSerialInBit() == true); // idle high
    }
    REQUIRE(sys->serialIn_.size() == 1);
    CHECK(sys->serialBitsRemaining_ == 0); // never started the byte

    // Just short of the offset: still gated.
    sys->audioFrameCount_ = 499;
    CHECK(sys->nextSerialInBit() == true);
    REQUIRE(sys->serialIn_.size() == 1);

    // At the offset the byte shifts out MSB-first and the queue drains.
    sys->audioFrameCount_ = 500;
    CHECK(drainByte(*sys) == 0xAB);
    CHECK(sys->serialIn_.empty());
}

TEST_CASE("SameBoy serial byte at offset 0 delivers immediately", "[audio][sameboy][serial]") {
    // The default (frame-0) path — every existing MIDI-in test relies on it — must be unaffected:
    // a byte scheduled at the block start shifts on the very first bit request.
    auto sys = buildMgb();
    sys->pushSerialIn(/*frame=*/0, /*byte=*/0xCD);
    sys->audioFrameCount_ = 0;
    CHECK(drainByte(*sys) == 0xCD);
    CHECK(sys->serialIn_.empty());
}

TEST_CASE("SameBoy rebases serial offsets past the block end", "[audio][sameboy][serial]") {
    // A byte scheduled beyond this block carries into the next one with its offset shifted back by
    // `frames`, so a MIDI event landing late in a small block keeps its relative timing.
    auto sys = buildMgb();
    constexpr std::uint32_t kFrames = 400;
    sys->pushSerialIn(/*frame=*/kFrames + 100, /*byte=*/0x42);

    std::vector<float> l(kFrames, 0.0f), r(kFrames, 0.0f);
    float* outs[2] = {l.data(), r.data()};
    AudioBlockInfo info{};
    info.frames     = kFrames;
    info.sampleRate = 48000.0;
    sys->onProcess(info, outs);

    // Untouched this block (offset was past the end), rebased to 100 for the next.
    REQUIRE(sys->serialIn_.size() == 1);
    CHECK(sys->serialIn_.front().offset == 100);
    std::uint8_t front = 0;
    REQUIRE(sys->peekSerialByte(front));
    CHECK(front == 0x42);
}

#ifdef RP_IDLE_ROM_PATH
// Boot the ROM's case 5 (its two-flag wait with the port armed as a slave) to that wait, queue `byte` at frame 200 of
// the next block, and run it. The serial ISR writes NR23 as its marker, so its sample is when the delivered byte
// reached the port: the observable for "the skip kept the byte's intra-block offset".
struct SerialRun {
    std::uint64_t replayed = 0;       // idle-replayed instructions the byte's block added
    bool          delivered = false;  // the byte queue drained in that block
    bool          marker = false;     // the serial ISR's write was logged
    std::uint64_t sample = 0;         // and its sample
};

SerialRun runSerialByte(SameBoyIdleSkip mode) {
    SameBoyConfig cfg;
    cfg.model    = SameBoyModel::CgbC;
    cfg.fastBoot = true;
    cfg.idleSkip = mode;
    auto sys = std::make_unique<SameBoySystem>(1, cfg, readIdleRom(5));
    sys->onActivate(48000.0);

    constexpr std::uint32_t kFrames = 512;
    std::vector<float> l(kFrames, 0.0f), r(kFrames, 0.0f);
    float* outs[2] = {l.data(), r.data()};
    AudioBlockInfo info{};
    info.frames     = kFrames;
    info.sampleRate = 48000.0;
    auto block = [&] {
        sys->prepareForBlock(info);
        while (sys->stepIfBelowTarget(kFrames)) {
        }
        sys->finishBlock(info, outs, 2);
    };

    // Boot far enough that the ROM is in its serial-armed wait with SC armed.
    for (int i = 0; i < 50; ++i) block();
    const std::uint64_t replayedBefore = sys->idleReplayed();
    sys->beginApuWriteLog(1u << 16);
    sys->pushSerialIn(/*frame=*/200, /*byte=*/0x5A);
    block();
    sys->endApuWriteLog();

    SerialRun run;
    run.replayed  = sys->idleReplayed() - replayedBefore;
    run.delivered = sys->serialIn_.empty();
    for (const SameBoySystem::ApuWrite& write : sys->apuWriteLog()) {
        if (write.addr != 0xFF18) continue; // NR23
        run.marker = true;
        run.sample = write.sample;
        break;
    }
    return run;
}
#endif

TEST_CASE("idleSkip keeps a host serial byte at its intra-block offset", "[audio][sameboy][serial][idle]") {
#ifndef RP_IDLE_ROM_PATH
    SKIP("the idle-wait test ROM is not built: rgbfix was not found at configure time");
#else
    // The skip must stop at a queued serial byte's offset and return, so the pump in stepIfBelowTarget delivers it
    // there instead of at the block end (up to 21 ms late at 1024 frames). Case 5's port is armed as a slave and its
    // flag is the serial ISR's, so the byte ends the wait; mGB's own serial wait is a delay loop whose counter register
    // changes every iteration, so it never becomes a verified head and the skip cannot engage in it (measured: 0
    // replayed instructions, 24 rejected variants).
    const SerialRun exact = runSerialByte(SameBoyIdleSkip::Off);
    REQUIRE(exact.delivered);
    REQUIRE(exact.marker);
    CHECK(exact.replayed == 0); // nothing skips with the knob Off

    const SerialRun skip = runSerialByte(SameBoyIdleSkip::On);
    REQUIRE(skip.marker);
    CHECK(skip.delivered);   // the byte arrived in the block, not at its end
    CHECK(skip.replayed > 0); // and the skip really engaged in that block
    // The serial ISR's write lands where the byte reached the port, and the skip stops at an exact instruction
    // boundary there, well inside the design's 0.25 ms bound.
    const std::uint64_t delta = skip.sample > exact.sample ? skip.sample - exact.sample : exact.sample - skip.sample;
    CHECK(delta <= 12); // 0.25 ms at 48 kHz
#endif
}
