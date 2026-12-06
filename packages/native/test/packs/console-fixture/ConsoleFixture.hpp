#pragma once

// RetroPlug's fixture console (docs/downloadable-packs-part3b-plan.md): a two-voice square-wave "console" with a ROM
// format of its own, small enough to read whole and deterministic to the bit, so a test that needs SOME console pack
// has one in this tree. ConsoleFixture.cpp is the node type and the pack's entry; this header is the core and its
// build function, which the node's package carries and which the console's own test binary
// (test/ConsoleFixture.test.cpp) drives directly, as Mesen's tests drive its build functions.

#include <array>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <vector>

#include "graph/rp_node.h"
#include "system/ChannelTap.hpp"
#include "system/InputCapacity.hpp"
#include "system/SystemBase.hpp"
#include "system/SystemBuild.hpp"
#include "system/SystemCapabilities.hpp"
#include "transport/FrameBufferTriple.hpp"
#include "transport/MidiTypes.hpp"
#include "util/FixedQueue.hpp"

namespace rp::consolefix {

inline constexpr std::size_t kRomSize = 16;
inline constexpr std::size_t kSramSize = 32;
inline constexpr std::size_t kRamSize = 16;
inline constexpr std::size_t kStateSize = 64;
inline constexpr std::uint32_t kScreenWidth = 160;
inline constexpr std::uint32_t kScreenHeight = 144;

// The work RAM's bytes, as getMemory(Ram) lays them out.
enum RamByte : std::size_t {
    kRamNote = 0,       // the sounding note
    kRamGate = 1,       // 1 while a note sounds
    kRamLayout = 2,     // the live tap mode: 0 mix, 1 split, 2 splitRef, 3 voices
    kRamTranspose = 3,  // int8
    kRamLevel = 4,      // percent
    kRamLastSize = 5,   // the byte length of the last run received, capped at 255
    kRamMessages = 6,   // the count of runs received, mod 256
    kRamButtons = 7,    // the held-button mask: bit n for button n < 8
    kRamGainDb = 8,     // the applied gain in dB, rounded and clamped to int8
};

// The tap modes, numbered as the NES's export modes are.
enum class Layout : std::uint32_t { Mix = 0, Split = 1, SplitRef = 2, Voices = 3 };

// What the build function reads from the request's config: the construct-time layout, and the transpose the settings
// carry, so a core is built at the value the document names.
struct ToneConfig {
    std::uint32_t layout = 0;
    std::int32_t transpose = 0;
};

class ToneSystem final : public SystemBase {
public:
    // `rom` is a 16-byte image the build function has already checked.
    ToneSystem(SystemId id, ToneConfig config, std::vector<std::uint8_t> rom);

    void onActivate(double sampleRate) override;
    void onSampleRateChanged(double sampleRate) override;

    void finishBlock(const AudioBlockInfo& info, float* const* outs, std::size_t laneCount) override;
    void channelLayoutInto(rp::Sink<ChannelStream> out) const override;
    void setBlockLanes(std::size_t laneCount) override { blockLanes_ = laneCount; }
    ChannelTap* channelTap() override { return &tap_; }

    void onMidi(const ::MidiEvent* events, std::uint32_t count) override;
    void pushCoreBytes(std::uint32_t frame, const std::uint8_t* data, std::size_t size, bool flush) override;
    bool hasCoreBytesIn() const override { return true; }

    FrameBufferTriple* framebuffer() override { return &frames_; }
    void setGainDb(float dB, bool) override;
    // The dB setGainDb last applied.
    float gainDb() const { return gainDb_; }
    void pressButton(std::uint8_t button, bool down) override;
    std::uint64_t inputAccepted() const override { return accepted_; }
    std::uint64_t inputDropped() const override { return dropped_; }

    void saveSramInto(rp::ByteSink out) const override;
    void saveStateInto(rp::ByteSink out) const override;
    rp::MemoryAccessor getMemory(rp::MemoryType type, rp::AccessType access) override;
    rp::MemoryCapability* memory() override { return &memoryCap_; }
    rp::SramCapability* sram() override { return battery_ ? &sramCap_ : nullptr; }
    rp::RomCapability* rom() override { return &romCap_; }

    // The live knobs.
    void setTranspose(int semitones);
    void setLevel(int percent);

    // The build function's seeding: the battery, then a savestate over it (SystemBase::seedSramAndState).
    void seed(const std::vector<std::uint8_t>& sram, const std::vector<std::uint8_t>& state) {
        seedSramAndState(sram, state);
    }

    Layout layout() const { return static_cast<Layout>(exportMode_); }
    std::uint32_t exportMode() const { return exportMode_; }
    std::size_t blockLanes() const { return blockLanes_; }
    bool hasBattery() const { return battery_; }

private:
    // The snapshot hooks and the build seed's restore, private as SystemBase keeps them.
    std::size_t stateSnapshotSize() const override { return kStateSize; }
    bool captureStateSnapshot(std::vector<std::uint8_t>& dst) override;
    bool loadStateBytes(const std::vector<std::uint8_t>& bytes) override;
    void encodeState(std::uint8_t* out) const;

    // One input run, queued whole for the block; a run that does not fit is dropped whole and counted.
    void queueRun(std::uint32_t frame, const std::uint8_t* data, std::size_t size);
    // A run as the block consumes it: its length and the run count reach the RAM, then each message in it is parsed.
    void handleRun(const std::uint8_t* data, std::size_t size);
    void handleMessage(const std::uint8_t* data, std::size_t size);
    void applyPresses();
    void consumeInput();
    void noteOn(std::uint8_t note);
    void noteOff(std::uint8_t note);
    void retune();
    void setExportMode(std::uint32_t mode);
    void mirror();
    void writeFrame();

    // The core's state, in plain members: the RAM mirror is derived from them.
    std::uint32_t exportMode_;
    std::size_t blockLanes_ = 2;
    bool battery_ = false;
    std::uint32_t phase_ = 0;
    std::uint32_t increment_ = 0;
    std::uint8_t note_ = 0;
    bool gate_ = false;
    bool played_ = false;  // a note has sounded, so button 0 has a last note to retrigger
    std::int8_t transpose_ = 0;
    std::uint8_t level_ = 100;
    float gain_ = 1.0f;
    float gainDb_ = 0.0f;
    std::uint8_t buttons_ = 0;
    double sampleRate_ = 48000.0;

    std::vector<std::uint8_t> rom_;
    std::array<std::uint8_t, kSramSize> sram_{};
    std::array<std::uint8_t, kRamSize> ram_{};

    // The input in flight, not state: runs of MIDI and raw bytes over one arena, and the button transitions. All are
    // sized in the constructor, so a block's staging allocates nothing.
    struct Run {
        std::uint32_t frame;
        std::uint32_t start;
        std::uint32_t count;
    };
    static constexpr std::size_t kRunCapacity = std::size_t(rp::kMidiInput.messages) + rp::kBytesInput.messages;
    static constexpr std::size_t kArenaCapacity = std::size_t(rp::kMidiInput.bytes) + rp::kBytesInput.bytes;
    rp::FixedQueue<Run> runs_{kRunCapacity};
    rp::SortScratch<Run> runSort_{kRunCapacity};
    std::vector<std::uint8_t> arena_;
    struct Press {
        std::uint8_t button;
        bool down;
    };
    rp::FixedQueue<Press> presses_{rp::kPressInput};
    std::uint64_t accepted_ = 0;
    std::uint64_t dropped_ = 0;

    // The channel tap: the live mode is the core's own, so an arm is a store and a mirror.
    class Tap final : public ChannelTap {
    public:
        explicit Tap(ToneSystem& owner) : owner_(owner) {}
        std::uint32_t exportMode() const override { return owner_.exportMode_; }
        void setExportMode(std::uint32_t mode) override { owner_.setExportMode(mode); }

    private:
        ToneSystem& owner_;
    };

    rp::CoreMemory memoryCap_{*this};
    rp::CoreSram sramCap_{*this};
    rp::CoreRom romCap_{rom_, 8, 8};
    FrameBufferTriple frames_{kScreenWidth, kScreenHeight};
    Tap tap_{*this};
};

// The package's build function (SystemBuildFn): refuses a ROM that is not a version-1 .rpfix, copies what the request
// lends, seeds the battery and then the savestate, and prints its boot line to stderr.
std::unique_ptr<SystemBase> buildToneCore(SystemId id, const SystemBuildRequest& request, double sampleRate,
                                          rp_error* why);

}  // namespace rp::consolefix
