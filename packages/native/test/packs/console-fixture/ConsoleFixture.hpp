#pragma once

// RetroPlug's fixture console (docs/downloadable-packs-part3-design.md): a two-voice square-wave "console" with a ROM
// format of its own, small enough to read whole and deterministic to the bit, so a test that needs SOME console pack
// has one in this tree. ConsoleFixture.cpp is the node type and the pack's entry; this header is the core and its
// build function, which the node's package carries and which the console's own test binary
// (test/ConsoleFixture.test.cpp) drives directly, as a console pack's tests drive its build functions.

#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <mutex>
#include <optional>
#include <span>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "FixtureCart.hpp"
#include "graph/rp_node.h"
#include "system/ChannelTap.hpp"
#include "system/CpuState.hpp"
#include "system/DebugTarget.hpp"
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
// A tracker ROM's state (flags bit 1) is the 64 bytes and the frame count, little endian, so the boot latch survives a
// savestate; every other ROM keeps the 64-byte record.
inline constexpr std::size_t kTrackerStateSize = 68;
// The frame count at whose block's end a tracker ROM's boot latch (RAM byte 9) rises.
inline constexpr std::uint64_t kTrackerBootFrames = 9600;
// The snapshot ceiling stateSnapshotSize() answers: above a Game Boy's state, over the 64-byte live record.
inline constexpr std::size_t kStateCeiling = 512 * 1024;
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
    kRamBooted = 9,     // a tracker ROM's boot latch: 0, then 1 once the frame count reaches kTrackerBootFrames
    kRamEdited = 10,    // a tracker ROM's working song starts here: bytes 10 to 15 are the cart's alone
    kRamSongNote = 15,  // a tracker ROM's working song's note: 0 is no song, else button 0 plays it
};

// The tap modes, numbered as the NES's export modes are.
enum class Layout : std::uint32_t { Mix = 0, Split = 1, SplitRef = 2, Voices = 3 };

// The speed knob (`pace`, the console's ConsoleDescriptor.speedKnobs entry), as the node takes it: the role's `auto`
// is resolved by the graph build. The core records it and reports it as the counter consolefix.pace; neither value
// changes anything it renders, so a test holds the whole `auto` path to a knob with no audible effect.
enum class Pace : std::uint32_t { Exact = 0, Fast = 1 };

// What the build function reads from the request's config: the construct-time layout, and the transpose the settings
// carry, so a core is built at the value the document names.
struct ToneConfig {
    std::uint32_t layout = 0;
    std::int32_t transpose = 0;
    std::uint32_t pace = 0;  // the speed knob (Pace) the settings carry
    std::string sdRoot;  // the host folder the core reports as its emulated storage; empty presents none
};

class ToneSystem;

// The fixture's debugger over a pretend CPU (ConsoleFixtureDebug.cpp): the program is the ROM's 16 bytes and the
// program counter steps once per rendered block. What a block touches (the profile counters, the trace ring, the
// events) is fixed-size and written without allocating; the rest runs on the control thread while the engine is
// quiescent.
class ToneDebug final : public IDebugTarget {
public:
    explicit ToneDebug(ToneSystem& owner);

    // The block thread's half, called once per block before the program counter steps.
    void onBlock();

    void beginProfile() override;
    void readProfileInto(Sink<ProfiledFunction> out) override;
    bool loadLabels(std::string_view path) override;
    std::optional<std::uint32_t> symbolAddress(std::string_view name) override;
    void disassembleInto(std::uint32_t addr, std::uint32_t count, Sink<DisasmLine> out) override;
    void setTraceEnabled(bool on) override { traceOn_ = on; }
    void readTraceInto(std::uint32_t count, Sink<TraceLine> out) override;
    void callStackInto(Sink<CallFrame> out) override;
    ApuState getApuState() override { return {}; }
    void expansionAudioStateInto(Sink<ExpansionAudioState> out) override;
    void ppuStateInto(Sink<PpuState> out) override;
    void setBreakpoints(std::span<const BreakpointSpec> bps) override;
    BreakInfo runUntilBreak(std::uint64_t maxCycles) override;
    std::uint32_t drainBreakHitsInto(Sink<BreakHit> out) override;
    BreakInfo step() override;
    BreakInfo stepOver() override { return step(); }
    BreakInfo stepOut() override { return step(); }
    void drainEventsInto(Sink<DebugEvent> out) override;

private:
    static constexpr std::size_t kTraceLines = 64;
    static constexpr std::size_t kEventCapacity = 16;
    static constexpr std::size_t kHitCapacity = 64;

    // The address of the label an address falls under (the greatest label address at or below it), or nullopt when no
    // loaded label precedes it.
    std::optional<std::uint32_t> labelStart(std::uint32_t addr) const;
    // That label's name, or "fixture address 0x<hex>" when none precedes: always past the short-string buffer.
    std::string nameAt(std::uint32_t addr) const;
    BreakInfo stepOnce();

    ToneSystem& owner_;
    std::vector<std::pair<std::uint32_t, std::string>> labels_;
    std::vector<BreakpointSpec> breakpoints_;
    std::vector<BreakHit> hits_;
    std::uint32_t hitOverflow_ = 0;

    // The block thread's state: every array is sized here, so a block allocates nothing.
    bool profiling_ = false;
    std::array<std::uint64_t, kRomSize> counts_{};
    bool traceOn_ = false;
    std::array<std::uint32_t, kTraceLines> trace_{};
    std::size_t traceHead_ = 0;  // the next slot to write
    std::size_t traceSize_ = 0;
    std::array<DebugEvent, kEventCapacity> events_{};
    std::size_t eventStart_ = 0;
    std::size_t eventSize_ = 0;
    std::uint32_t blocks_ = 0;
};

class ToneSystem final : public SystemBase {
public:
    // `rom` is a 16-byte image the build function has already checked; `romName` is kept as the core's own copy.
    ToneSystem(SystemId id, ToneConfig config, std::vector<std::uint8_t> rom, std::string romName = {});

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

    // The emulated FIFO's log, which rp.consolefix.cart's is held to: the bytes the `midi` input (onMidi) and the
    // `bytes` input (pushCoreBytes) handed this core, each in arrival order, taken before any parsing, so a byte the
    // core ignores still counts, as the N8 FIFO counts its bytes. Each keeps kLogCap bytes; the overflow counters are
    // what the cap refused. Read them only after the engine has stopped: the audio thread appends.
    const std::vector<std::uint8_t>& acceptedMidi() const { return acceptedMidi_.bytes(); }
    const std::vector<std::uint8_t>& acceptedBytes() const { return acceptedBytes_.bytes(); }
    std::uint64_t acceptedMidiOver() const { return acceptedMidi_.over(); }
    std::uint64_t acceptedBytesOver() const { return acceptedBytes_.over(); }

    void saveSramInto(rp::ByteSink out) const override;
    void saveStateInto(rp::ByteSink out) const override;
    rp::MemoryAccessor getMemory(rp::MemoryType type, rp::AccessType access) override;
    rp::MemoryCapability* memory() override { return &memoryCap_; }
    rp::SramCapability* sram() override { return battery_ ? &sramCap_ : nullptr; }
    rp::RomCapability* rom() override { return &romCap_; }

    // The live knobs.
    void setTranspose(int semitones);
    void setLevel(int percent);
    // The speed knob: set on the block thread by the node, read by the counters on any thread.
    void setPace(Pace pace) { pace_.store(static_cast<std::uint32_t>(pace), std::memory_order_relaxed); }
    Pace pace() const { return static_cast<Pace>(pace_.load(std::memory_order_relaxed)); }

    // The build function's seeding: the battery, then a savestate over it (SystemBase::seedSramAndState).
    void seed(const std::vector<std::uint8_t>& sram, const std::vector<std::uint8_t>& state) {
        seedSramAndState(sram, state);
    }

    Layout layout() const { return static_cast<Layout>(exportMode_); }
    std::uint32_t exportMode() const { return exportMode_; }
    std::size_t blockLanes() const { return blockLanes_; }
    bool hasBattery() const { return battery_; }
    // True for a ROM with flags bit 1: a tracker, whose battery the core never writes.
    bool isTracker() const { return tracker_; }
    // The ROM's name as the build request gave it, kept in the core's own heap block when it is long.
    const std::string& romName() const { return romName_; }

    // The pretend CPU, which the debug target steps (ConsoleFixtureDebug.cpp).
    rp::IDebugTarget* debugTarget() override { return &debug_; }
    void cpuRegistersInto(rp::Sink<rp::CpuRegister> out) const override;
    std::optional<std::uint32_t> getProgramCounter() const override { return pc_; }
    std::optional<std::uint8_t> readCpuByte(std::uint32_t addr) const override;
    std::uint64_t stepInstruction() override;
    // Every run the core consumed since the last drain, in the order it consumed them: the block thread appends under
    // the mutex, to an arena reserved at construction, and a run past its bound is not echoed.
    void drainCoreBytesInto(rp::ByteSink out) override;
    // Two counters: consolefix.blocks, the blocks finishBlock has rendered since the core was built, and
    // consolefix.pace, the speed knob the node last applied (0 exact, 1 fast).
    void coreCountersInto(rp::Sink<CoreCounter> out) const override {
        out(CoreCounter{"consolefix.blocks", blocks_.load(std::memory_order_relaxed)});
        out(CoreCounter{"consolefix.pace", pace_.load(std::memory_order_relaxed)});
    }
    // The emulated card's folder (empty: no storage), and its title.
    void storageRootInto(rp::ByteSink out) const override {
        out(reinterpret_cast<const std::uint8_t*>(sdRoot_.data()), sdRoot_.size());
    }
    const char* storageLabel() const override { return "Fixture Card"; }

private:
    friend class ToneDebug;

    std::atomic<std::uint64_t> blocks_{0};  // the blocks finishBlock has rendered
    std::atomic<std::uint32_t> pace_{0};    // Pace

    // The snapshot hooks and the build seed's restore, private as SystemBase keeps them. The live state is
    // kStateSize bytes; the ceiling is what the registry's slot is sized to.
    std::size_t stateSnapshotSize() const override { return kStateCeiling; }
    bool captureStateSnapshot(std::vector<std::uint8_t>& dst) override;
    bool loadStateBytes(const std::vector<std::uint8_t>& bytes) override;
    void encodeState(std::uint8_t* out) const;
    // The state's length for this ROM: kStateSize, or kTrackerStateSize for a tracker.
    std::size_t stateSize() const { return tracker_ ? kTrackerStateSize : kStateSize; }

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
    // 440 Hz * 2^((note + transpose - 69) / 12): voice A's pitch, which voice B sounds an octave above.
    double noteHz() const;
    void setExportMode(std::uint32_t mode);
    void mirror();
    void writeFrame();

    // The core's state, in plain members: the RAM mirror is derived from them.
    std::uint32_t exportMode_;
    std::string   sdRoot_;  // the folder storageRootInto reports
    std::size_t blockLanes_ = 2;
    bool battery_ = false;
    bool tracker_ = false;       // flags bit 1: the boot latch, the blank working song and button 0 as a play toggle
    bool booted_ = false;        // a tracker ROM's latch has risen (RAM byte 9 is 1)
    std::uint64_t framesRun_ = 0;  // the frames every block has advanced, which the latch counts against
    std::uint32_t phase_ = 0;
    std::uint32_t increment_ = 0;
    std::uint8_t note_ = 0;
    bool gate_ = false;
    bool toggled_ = false;  // a tracker ROM's song plays (button 0); MIDI notes leave it alone
    bool played_ = false;  // a note has sounded, so button 0 has a last note to retrigger
    std::int8_t transpose_ = 0;
    std::uint8_t level_ = 100;
    float gain_ = 1.0f;
    float gainDb_ = 0.0f;
    std::uint8_t buttons_ = 0;
    double sampleRate_ = 48000.0;

    std::uint32_t pc_ = 0;  // the pretend CPU's program counter, over the ROM's 16 bytes
    std::string romName_;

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
    ByteLog acceptedMidi_;
    ByteLog acceptedBytes_;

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

    // The consumed runs, for the core-bytes drain: control-thread reads against the block thread's appends.
    mutable std::mutex echoMutex_;
    std::vector<std::uint8_t> echo_;
    bool echoFull_ = false;  // a run did not fit: nothing more is echoed until a drain
    ToneDebug debug_{*this};
};

// The package's build function (SystemBuildFn): refuses a ROM that is not a version-1 .rpfix, copies what the request
// lends, seeds the battery and then the savestate, and prints its boot line to stderr.
std::unique_ptr<SystemBase> buildToneCore(SystemId id, const SystemBuildRequest& request, double sampleRate,
                                          rp_error* why);

}  // namespace rp::consolefix
