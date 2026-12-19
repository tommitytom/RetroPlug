#pragma once

#include <array>
#include <cstdint>
#include <memory>
#include <vector>

#include "system/InputCapacity.hpp"
#include "system/sameboy/InputTypes.hpp"
#include "system/SystemBase.hpp"
#include "system/SystemCapabilities.hpp"
#include "system/sameboy/SameBoyConfig.hpp"
#include "system/sameboy/SameBoyConstants.hpp"
#include "transport/FrameBufferTriple.hpp"
#include "util/ExpSmoother.hpp"
#include "util/FixedQueue.hpp"

// Forward declare the C type so this header doesn't drag <gb.h> into the
// rest of the codebase.
struct GB_gameboy_s;
using GB_gameboy_t_fwd = GB_gameboy_s;

// What serial-out capture does (setSerialOutCapture). Listen: capture the bits the Game Boy clocks out itself, an
// internal-clock transfer (SC=0x81), which is how LSDj as master sync's master sends its clock. Drive: that, and
// clock a transfer waiting on an external clock (SC=0x80) one bit an audio frame, capturing its bits too: the
// Arduinoboy's part in MI.OUT, where LSDj is the serial slave. Drive clocks whatever waits, so it is for MI.OUT only:
// a stopped LSDj in SYNC=LSDj waits on an external clock for another master, and clocked, it takes the idle bytes
// for that master's clock and stops answering START (docs/lsdj-master-sync-fix-design.md).
enum class SerialOutCapture : std::uint8_t { Off = 0, Listen = 1, Drive = 2 };

class SameBoySystem final : public SystemBase {
public:
    // Construct from a config + ROM bytes. The ROM data is moved in (the
    // emulator copies into its own buffer at activation time but we keep the
    // bytes around for resets).
    SameBoySystem(SystemId id,
                  SameBoyConfig config,
                  std::vector<std::uint8_t> romBytes);
    ~SameBoySystem() override;

    void onActivate(double sampleRate) override;
    void onDeactivate() override;
    void onSampleRateChanged(double sampleRate) override;

    // Pop the next bit (MSB-first) from `serialIn_` and return it. Returns
    // `true` (idle high) when the queue is empty. Called from the SameBoy
    // serial-end callback in standalone mode.
    bool nextSerialInBit();

    // Queue a button transition. Called from DSP-thread command-drain at the
    // top of each block. The byte is reinterpreted as GameboyButton; pending
    // transitions are spread across the block in applyPending() (port of old
    // SameBoyUtil.cpp:149-163).
    void pressButton(std::uint8_t button, bool down) override;

    // The transition the queue will leave on button `button` when it applies, false when it leaves none (a queue with
    // no entry naming it, or a byte outside the console's table, which takes no slot). The queue is applied in order,
    // so the entry that stands for a button is the last one naming it. A test seam of the shape a NES pack's has:
    // a block applies what is due and carries the rest, so a false after the queue drained is the read that it was
    // taken.
    bool peekPendingPress(std::uint8_t button, bool& down) const;
    // How many transitions are queued and not yet applied: the queue's own size, so a test can hold that an edge the
    // console has no button for took no slot and one it has did. A read-only seam beside peekPendingPress.
    std::size_t pendingPresses() const { return pendingButtons_.size(); }
    // Arm a rewind buffer of `seconds`, the only refusal a pure loop's test can toggle (docs/handheld-perf-design.md
    // section 5.1: a replayed instruction executes nothing, so a vblank inside one loses the GB_rewind_push a GB_run
    // would make). A
    // test seam of its own because the call needs <gb.h>, which the test binaries do not compile under MSVC: like
    // every other reach into the core, it lives in this .cpp, which is clang-cl's there.
    void armRewindForTest(double seconds);

    // Queue a raw byte for the GB serial port, scheduled at sample offset
    // `frame` within the block. Drained MSB-first by nextSerialInBit() / the
    // slave-mode pump in stepIfBelowTarget(), neither before `frame` is reached.
    // A message's bytes share its frame, so they extend one run; a byte with no room left in the run queue or the
    // byte ring is refused and counted, as a graph queue's overflow is.
    void pushSerialIn(std::uint32_t frame, std::uint8_t byte) override {
        if (!serialIn_.empty() && serialIn_.back().offset == frame && serialBytes_.size() < serialBytes_.capacity()) {
            serialBytes_.push(byte);
            ++serialIn_.back().count;
            ++serialInAccepted_;
            return;
        }
        if (serialIn_.size() < serialIn_.capacity() && serialBytes_.size() < serialBytes_.capacity() &&
            serialIn_.push({frame, 1})) {
            serialBytes_.push(byte);
            ++serialInAccepted_;
            return;
        }
        ++serialInDropped_;
    }
    // What this core's ingress queues have taken and dropped since it was built (SystemBase::inputAccepted /
    // inputDropped): serial-in bytes and button presses. A plan's block fits the queues, so a drop is a push outside
    // one: a core fed by a test or tool, or a press burst scheduled past the queue's carry.
    std::uint64_t inputAccepted() const override { return serialInAccepted_ + pressesAccepted_; }
    std::uint64_t inputDropped() const override {
        return serialInDropped_ + pendingButtons_.dropped() + pressesRefused_;
    }
    // The serial-in bytes the queues have taken since the core was built: the non-press half of inputAccepted(), for a
    // test that holds a staged serial run reached the core rather than only a press.
    std::uint64_t serialInAccepted() const { return serialInAccepted_; }
    // The byte the serial queue would deliver next. False, touching nothing, when it holds none: the queued runs only
    // name their bytes' offsets, so this is the test seam that holds a serial input reached the core.
    bool peekSerialByte(std::uint8_t& byte) const {
        if (serialBytes_.empty()) return false;
        byte = serialBytes_.front();
        return true;
    }

    FrameBufferTriple* framebuffer() override { return &frames_; }

    // MemoryType → GB_DIRECT_ACCESS_* mapping. Returns invalid for
    // NametableRam / ExtWorkRam (NES / GBA only). For ROM/SRAM the returned
    // accessor spans the full backing buffer; the current banking window
    // is not reflected.
    rp::MemoryAccessor getMemory(rp::MemoryType type, rp::AccessType access) override;
    // The control plane's capabilities (SystemCapabilities.hpp): the work RAM, a battery dumped from the registry, and
    // the ROM this core keeps.
    rp::MemoryCapability* memory() override { return &memoryCap_; }
    rp::SramCapability*   sram() override { return &sramCap_; }
    rp::RomCapability*    rom() override { return &romCap_; }

    // -- CPU state (SystemBase virtuals; see base for contracts) -------------
    //
    // Live SM83 state, valid only while activated (gb_ != nullptr). SameBoy
    // supports the full set; runUntilPc is provided by the base class.
    void cpuRegistersInto(rp::Sink<rp::CpuRegister> out) const override;
    bool setCpuRegister(std::string_view name, std::uint32_t value) override;
    std::optional<std::uint32_t> getProgramCounter() const override;
    std::optional<std::uint8_t>  readCpuByte(std::uint32_t addr) const override;
    std::uint64_t                stepInstruction() override;

    // Wait-loop skip (docs/handheld-perf-design.md section 5). Live and value-guarded; the node carries a concrete
    // Off or On, because the graph build resolved the role's auto in TS.
    void setIdleSkip(SameBoyIdleSkip mode);
    SameBoyIdleSkip idleSkip() const { return config_.idleSkip; }

    // The SystemBase per-block triad (see base for the contract). A coupled link
    // group's members step round-robin (the executor's coupled group) so GB_run()
    // interleaves and serial bits ferry mid-block; an unlinked system is the
    // 1-member case of the same triad, driven by its own node.
    ExpSmoother& gainSmoother() noexcept { return gainSmoother_; }
    // Sizes the per-block accumulators for the largest block a node reserved for, so a block only ever zeroes them;
    // a block that had to grow one would allocate on the block thread (docs/modular-graph-phase-c4-design.md
    // section 4). Called at activation and when a host grows its block, never inside a block.
    void reserveAudio(std::uint32_t maxBlockFrames) override;
    void prepareForBlock(const AudioBlockInfo& info) override;
    bool stepIfBelowTarget(std::uint32_t framesNeeded) override;
    void finishBlock(const AudioBlockInfo& info, float* const* outs, std::size_t laneCount) override;

    // The Game Boy's four sound channels as separate stereo streams (Pulse 1,
    // Pulse 2, Wave, Noise, in GB_channel_t order). Inert until the plan wires the
    // node's ch1..ch4 ports: with only mix wired, finishBlock keeps receiving the
    // 2-lane mix. See the per-channel tap below.
    void channelLayoutInto(rp::Sink<ChannelStream> out) const override;

    // Set the per-system gain target (dB). Smoothed at audio rate inside finishBlock so live edits don't click.
    // The block thread calls it, as a system node applies its params there, and it allocates nothing (a test
    // holds that); it is not callable from another thread.
    void setGainDb(float dB, bool immediate = false) override;

    // Tear down `gb_` and rebuild it with the current `config_`. Snapshots
    // SRAM through `config_.sram` so it survives the cycle; clears
    // `config_.savestate` (model-specific). Called by setModel, on the
    // block thread, when the user changes Model from the menu: the allocations
    // inside `GB_init` are the same ones a fresh Load Project does, so
    // accepting them on the audio thread for an explicit user action is
    // consistent with that precedent.
    void restartEmulator();

    // Push `config_.highpass` into the SameBoy core. Safe to call at runtime
    // (the filter samples its mode every audio frame). Called from
    // `onActivate` and from setHighpass.
    void applyHighpassMode();

    // Push the whole `config_` display group (colour correction, DMG palette, light temperature,
    // background/object rendering) into the core. Safe to call at runtime — every one lands on the
    // next rendered frame, so no restart. Called from `onActivate` and from the display setters below.
    void applyDisplayConfig();

    // The live "sameboy" role knobs, as the Game Boy's system node applies its settings. Each is value-guarded, a
    // same-value call doing nothing, since the node applies every knob its settings carry when it takes the core: a
    // model change restarts the core (restartEmulator), highpass re-applies the filter mode, and the three display
    // knobs re-apply the display group, none of those restarting anything. setFastBoot and setSerialOutCapture are
    // the other two.
    void setModel(SameBoyModel model);
    void setHighpass(SameBoyHighpass highpass);
    void setColorCorrection(SameBoyColorCorrection mode);
    void setDmgPalette(SameBoyDmgPalette palette);
    void setLightTemperature(double temperature);

    // SystemBase virtuals — see base class for contracts.
    void                      setFastBoot(bool on) override     { config_.fastBoot = on; }
    void saveSramInto(rp::ByteSink out) const override;
    void saveStateInto(rp::ByteSink out) const override;
    std::size_t               stateSnapshotSize() const override;
    bool                      captureStateSnapshot(std::vector<std::uint8_t>& dst) override;
    StateRegionTable          stateSnapshotRegions() const override;

    // Internal hooks invoked from the C callbacks (made public so the
    // free-function trampolines can reach them; not part of the public API).
    void writeAudioSample(int16_t left, int16_t right);
    // Per-channel tap: `samples` is 8 interleaved int16 (l0,r0,l1,r1,l2,r2,l3,r3),
    // one stereo pair per GB channel, captured in the same render() tick as the
    // mixed sample. The GB_sample_t unpack lives in the .cpp trampoline so this
    // header stays free of <apu.h>.
    void writeChannelSamples(const int16_t* samples);
    void onVblank();
    void serialBitReceived(bool bit);
    bool serialBitFromPeer() const;
    void serialBroadcastBit() const;

    // One APU register write the test seam saw: the address ($FF10-$FF3F), the value, and the output sample it landed
    // at (the block's frame counter plus every finished block). A test-only observer; no production path reads it.
    struct ApuWrite {
        std::uint16_t addr;
        std::uint8_t  value;
        std::uint64_t sample;
    };
    // Install SameBoy's write callback, record every APU write, and stop with endApuWriteLog. Reserve before a block:
    // the callback never grows the vector past its capacity on the block thread.
    void beginApuWriteLog(std::size_t reserve = 1u << 16);
    void endApuWriteLog();
    const std::vector<ApuWrite>& apuWriteLog() const { return apuWriteLog_; }

    // The one write callback the wrapper installs, for the APU log and verification. SameBoy calls it before
    // a write; returning false cancels. Public because the C trampoline reaches it.
    bool onMemoryWrite(std::uint16_t addr, std::uint8_t value);

    // The read callback: verification records every read, opcode fetches included, with its value. Public because the
    // C trampoline reaches it.
    void onMemoryRead(std::uint16_t addr, std::uint8_t value);

    // The wait-loop counters since the core was built. A test holds that the skip engaged (idleReplayed, the
    // instructions it replayed for the CPU instead of executing them), that the detector saw a loop head (idleHeads),
    // how many block steps ran (idleSteps), and which variants the verifier accepted or rejected; a run with the knob
    // Off leaves every one unchanged.
    std::uint64_t idleReplayed() const { return idleReplayed_; }
    std::uint64_t idleLoopsAccepted() const { return idleLoopsAccepted_; }
    std::uint64_t idleLoopsRejected() const { return idleLoopsRejected_; }
    std::uint64_t idleHeads() const { return idleHeads_; }
    std::uint64_t idleSteps() const { return idleSteps_; }
    // Entries refused because a cached variant for the pc exists but no longer matches: a register or a recorded read
    // byte changed, so the loop took a different path and must be verified again rather than skipped.
    std::uint64_t idleEntryMismatches() const { return idleEntryMismatches_; }
    // Fresh verdicts that reused a slot already in the table: a pc at its per-pc cap replacing the least recently
    // matched of its own variants (a rejected one first), or a full table making room by the same rule. Replacement is
    // what keeps the cache from freezing: a head that keeps taking new states keeps skipping after every replacement.
    std::uint64_t idleReplacements() const { return idleReplacements_; }
    // Rejections that armed (or extended) a back-off, and the head visits it then refused a fresh verification. A pc
    // that keeps producing rejected verdicts is verified once per exponentially growing count of its visits instead of
    // on every visit, so poll-heavy code stays cheap; it is never banned for good.
    std::uint64_t idleBackOffs() const { return idleBackOffs_; }
    std::uint64_t idleBackOffSkips() const { return idleBackOffSkips_; }
    // The oldest recency stamp in the verdict cache, 0 when it holds none. Every verdict is stamped with the step
    // counter it was inserted at (and again at each match), so this is the entry the eviction rule would spend first: a
    // test reads it to hold that a fresh verdict starts its own clock instead of tying with the rejections at 0.
    std::uint64_t idleOldestVerdictStamp() const;
    // Whether the detector has gone quiet: no skip for kIdleQuietSteps steps, so it looks at one step in
    // kIdleQuietStride until the next skip. A test holds that a quiet core still finds its loop and leaves the state.
    bool idleQuiet() const { return idleQuietSteps_ >= kIdleQuietSteps; }

    // True when serial-out capture is armed, in either mode. The per-bit serial
    // callback reads this to decide whether to accumulate LSDJ's outgoing bytes.
    bool serialOutCaptureEnabled() const { return serialOutCapture_ != SerialOutCapture::Off; }
    SerialOutCapture serialOutCapture() const { return serialOutCapture_; }
    // Set serial-out capture's mode. The Game Boy's system node drives it
    // through this, from its serialOutCapture setting (TS picks it from the mode
    // the system's lsdj-sync node runs: Drive for MI.OUT, Listen for master
    // sync). Stays set across a model-change restart (onActivate leaves it). A
    // switch drops the half-assembled byte: Drive clocks continuously, so a
    // switch lands mid-byte 7 times in 8, and the old mode's bits would leave
    // every later byte straddling two transfers. A same-mode call keeps them:
    // MI.OUT's partial byte must survive a call that changes nothing.
    void setSerialOutCapture(SerialOutCapture mode) {
        if (mode != serialOutCapture_) {
            serialOutByte_ = 0;
            serialOutBits_ = 0;
        }
        serialOutCapture_ = mode;
    }
    void captureSerialOutBit(bool bit);

    // TODO: Not a fan of the public vars

    // Fields accessed by the C callbacks. Public for callback access only.
    SameBoyConfig             config_;
    std::vector<std::uint8_t> rom_;
    // rom_ is never changed after construction, which is what lets romCap_ hand its bytes to any thread. Its title:
    // the cartridge title, $0134-$0143.
    rp::CoreMemory memoryCap_{*this};
    rp::CoreSram   sramCap_{*this};
    rp::CoreRom    romCap_{rom_, 0x134, 16};
    GB_gameboy_t_fwd*         gb_ = nullptr;
    FrameBufferTriple         frames_{sameboy::kPixelWidth, sameboy::kPixelHeight};

    // Stereo accumulator, sized to 2 * the plan's block at activation (or the default outside a plan) and on a larger
    // reserve (sizePerBlockBuffers); prepareForBlock still grows it for a block bigger than any reserve asked for.
    std::vector<float>        stereoAccum_;
    std::uint32_t             audioFrameCount_ = 0;

    // Per-channel audio tap: one interleaved-stereo accumulator per GB channel
    // (Pulse 1, Pulse 2, Wave, Noise), filled every block from the SameBoy
    // per-channel callback alongside stereoAccum_ and sized/zeroed with it in
    // prepareForBlock. Consumed by finishBlock only when the node hands us 8 lanes
    // (its stem ports are wired); otherwise carried along at negligible cost.
    static constexpr std::size_t kAudioChannelCount = 4;
    std::array<std::vector<float>, kAudioChannelCount> chanAccum_;

    bool                      activated_  = false;
    double                    sampleRate_ = 44100.0;

    // Pending button transitions, ordered by sample offset. Spread across each block so a press+release pair doesn't
    // collapse to zero duration (which the SameBoy joypad debouncer would miss): each press is scheduled 10 ms after
    // the one before it, so what a block adds can still be queued several blocks later. The bound is a block's buttons
    // input sixteen times over (about ten seconds of scheduled presses at 48 kHz), and a press beyond it is refused
    // and counted rather than growing the queue on the block thread. Its last GameboyButton::Count slots belong to the
    // releases of what it holds (queuedDown_ below): a press is taken only with more free than that, so a button it
    // has pressed always comes back up.
    struct PendingButton {
        std::uint32_t offset;   // samples from block start
        GameboyButton button;   // reinterpreted from the uint8_t opcode
        bool          down;
    };
    rp::FixedQueue<PendingButton> pendingButtons_{rp::kButtonsInput * 16};
    // Both doors' bound has to fit ABOVE the reserve, or a burst that fills what the doors may hand over would reach the
    // slots the releases keep.
    static_assert(rp::kButtonsInput * 16 - static_cast<std::uint32_t>(GameboyButton::Count) >= rp::kPressInput,
                  "a Game Boy's press queue must hold both doors above its reserve for releases");
    // The state each button's last queued edge leaves it in, one bit a button, all up when the core is built (a
    // rebuilt core is a new object). pressButton reads it to tell a release that has a press behind it, which needs one
    // free slot, from every other edge, which needs more than GameboyButton::Count of them. The queue never holds
    // fewer free slots than the buttons it leaves held: a press is taken only with more than 8 free, so at least 8 are
    // left and at most 8 buttons can be held, and a held release frees a button for each slot it takes. A reactivation
    // keeps the queue and the bits while gb_ starts with every key up, and a stale down bit is harmless: it only ever
    // favours a release, which takes one free slot and drives no key it did not already have up. That is why nothing
    // clears it here.
    std::uint8_t                  queuedDown_      = 0;
    std::uint64_t                 pressesAccepted_ = 0;
    // The edges refused for want of that reserve, counted beside the queue's own drops in inputDropped().
    std::uint64_t                 pressesRefused_  = 0;

    // Default per-press duration (samples) used to space queued transitions.
    // Mirrors the old code's "10 ms at sampleRate" default.
    std::uint32_t buttonSpacingSamples_ = 0;

    // Serial-link state. Empty => standalone (no linking). The plan's `link` wires name the peers, and the system
    // node's set_peers (system/sameboy/SameBoyNode.cpp) fills this from them at adoption: the other members of its coupled
    // group, which the graph steps in lockstep. Each peer's core is owned by its own node, which outlives the plan
    // that pairs them.
    std::vector<SameBoySystem*> linkPeers_;
    bool                        bitToSend_ = false;

    // Bytes queued by roles / host MIDI-in for the GB serial port, each run of them (a message's bytes share its
    // frame) tagged with the sample offset it should not be delivered before. Drained one bit at a time (MSB first) by
    // `nextSerialInBit()` from the SameBoy serial-end callback, or whole-byte by the slave-mode pump in
    // stepIfBelowTarget(), both gated on `offset <= audioFrameCount_` so a burst of host MIDI keeps its
    // intra-block timing instead of collapsing to the block start. `serialBitsRemaining_` counts how many bits are left
    // in the current front byte (8 → fresh byte, 0 → next call pops & reloads).
    //
    // The bytes are held in a fixed ring and the runs in a fixed queue, each sized below to two blocks of a script
    // serialIn input or one of a Game Boy serialOut (the larger single block), so a block's MIDI never grows one: a run
    // is a message's bytes at one frame (a slot per distinct frame), and the ring holds their bytes
    // (docs/modular-graph-phase-c4-design.md section 11).
    struct PendingSerial {
        std::uint32_t offset;   // samples from block start
        std::uint32_t count;    // bytes at this offset, front-first in serialBytes_
    };
    // Two blocks of a script serialIn stream, or one of a Game Boy serialOut (8256, the larger single block), in
    // runs; the same two blocks' bytes in the ring, or a serialOut block's. See InputCapacity.hpp.
    static constexpr std::size_t kSerialRuns =
        rp::kSerialOutInput.messages > 2 * rp::kSerialInInput.messages
            ? rp::kSerialOutInput.messages
            : 2 * rp::kSerialInInput.messages;
    static constexpr std::size_t kSerialBytes =
        rp::kSerialOutInput.bytes > 2 * rp::kSerialInInput.bytes
            ? rp::kSerialOutInput.bytes
            : 2 * rp::kSerialInInput.bytes;
    rp::FixedQueue<PendingSerial> serialIn_{kSerialRuns};
    rp::FixedByteRing             serialBytes_{kSerialBytes};
    std::uint64_t                 serialInAccepted_   = 0;
    std::uint64_t                 serialInDropped_    = 0;
    int                           serialBitsRemaining_ = 0;

    // Outgoing-serial byte accumulator. Bits arrive MSB-first from the GB;
    // on every 8th bit the assembled byte is appended to serialOutLog_ for the
    // host to drain (LSDJ MI.OUT → host MIDI).
    std::uint8_t serialOutByte_ = 0;
    int          serialOutBits_ = 0;
    SerialOutCapture serialOutCapture_ = SerialOutCapture::Off; // set via setSerialOutCapture()

    // Every serial-out byte completed while capture is armed, keyed by the
    // in-block sample offset at byte-completion time (audioFrameCount_, which
    // can run past the block by the core's overshoot). The Game Boy node's
    // serialOut port carries it each block (system/sameboy/SameBoyNode.cpp).
    // Cleared at block boundaries inside prepareForBlock.
    std::vector<std::pair<std::uint32_t, std::uint8_t>> serialOutLog_;

private:
    // The battery and the savestate as this core reads them; saveSramInto / saveStateInto hand them over.
    std::vector<std::uint8_t> sramBytes() const;
    std::vector<std::uint8_t> stateBytes() const;

    // A loop head is a pc revisited within the last instructions with these registers unchanged. The ring is 16
    // entries because the 8-instruction LSDj 9.x loop would exactly fill a smaller one. Newest is at
    // idleHistoryNext_ - 1. The lookup runs on every detecting step, so it must cost next to nothing when it misses:
    // idleStateCount_ counts the ring's entries per hash bucket of the whole state, and a state whose bucket is empty
    // is not in the ring, so only a bucket hit scans it. A pc filter is not enough: code that runs tight loops over
    // changing registers (mGB) revisits its pcs within the ring on most instructions, with no state ever repeating.
    struct IdleState {
        std::uint16_t pc = 0;
        std::uint16_t af = 0;
        std::uint16_t bc = 0;
        std::uint16_t de = 0;
        std::uint16_t hl = 0;
        std::uint16_t sp = 0;
        std::uint16_t bank = 0;
    };
    static constexpr std::size_t kIdleHistory = 16;
    // The largest advance that stays indistinguishable from GB_run: the core asserts it (GB_idle_advance), and 64
    // cycles already changed an APU register value in RetroPlug's tests, where 128 broke display_run. An advance
    // executes no instruction, so GB_run's per-instruction extras (a vblank's rewind push and faux analog update,
    // joyp_accessed, cycles_since_run, the debugger hooks) are skipped: cmake/patches/sameboy-idle-advance.patch's
    // GB_idle_advance comment has the reasoning, and GB_idle_can_skip refuses to skip with a rewind buffer armed. The
    // skip advances one recorded instruction at a time, so this is only the split point of a step longer than the
    // core's assert allows.
    static constexpr std::uint8_t kIdleAdvanceCycles = 32;

    IdleState idleState() const;
    bool idleSeen(const IdleState& state) const;
    void idleRemember(const IdleState& state);
    static bool idleSame(const IdleState& a, const IdleState& b);

    std::array<IdleState, kIdleHistory> idleHistory_{};
    std::size_t                         idleHistoryCount_ = 0;  // valid entries, saturating at kIdleHistory
    std::size_t                         idleHistoryNext_ = 0;   // where the next entry goes
    // 16 entries over 1024 buckets leave a state outside the ring a ~1.5% chance of a scan it did not need. The
    // filter only decides whether to scan: a bucket hit still compares every register, so it never changes a verdict.
    static constexpr unsigned    kIdleBucketBits = 10;
    static constexpr std::size_t kIdleBuckets = std::size_t(1) << kIdleBucketBits;
    std::array<std::uint8_t, kIdleBuckets>   idleStateCount_{};
    std::array<std::uint16_t, kIdleHistory>  idleHistoryBucket_{};  // each ring entry's bucket, for its eviction
    static std::uint16_t idleBucket(const IdleState& state);
    // Empty the ring, its bucket counts and the sampling rhythm together: the counts are only right while they count
    // exactly the ring's entries.
    void idleHistoryClear();

    // The detector's own cost, paid on code that never skips. A step that detects costs the state read, the filter and
    // the ring write, which is a measurable share of a GB_run on code with no wait loop (an embedded synth's MIDI loop,
    // a game's busy main loop). Once kIdleQuietSteps steps have gone by with no skip, the detector looks at one step in
    // kIdleQuietStride and the others run as with the knob Off; the next skip puts it back on every step. A sampled
    // detector still finds every loop the ring can: a loop of P <= 16 instructions sampled every K steps revisits a
    // sampled state after P / gcd(P, K) samples, which the 16-entry ring holds, so it costs (P / gcd(P, K)) * K steps
    // of latency (at most 960 at P = 15, against a frame's several thousand instructions; a loop an interrupt breaks
    // more often than that is not found while quiet, and would skip little). It also finds loops of 18 to 32
    // instructions whose P / gcd(P, 64) is at most 16, which the every-step ring does not, so a cart whose only loop
    // is that long alternates between skipping and not (design section 5.2 item 6). It changes nothing about
    // what is verified, what is accepted or how a skip runs, so the output is the knob Off's either way. A core that is
    // skipping (LSDj waits once per frame) never leaves the every-step rhythm. Measured on mGB, which never skips: a
    // detector on every step cost 20% of its speed against the knob Off; with the filter, a stride of 16 cost about 4%
    // and one of 64 under 2% (a sampled step costs far more wall time than its instruction count says).
    static constexpr std::uint32_t kIdleQuietSteps = 1u << 15;
    static constexpr std::uint32_t kIdleQuietStride = 64;
    // Steps since the last skip, activation or knob change, counted only after the boot ROM, halted and linked steps
    // included (design section 5.2 item 6); saturating at kIdleQuietSteps.
    std::uint32_t idleQuietSteps_ = 0;
    std::uint32_t idleStrideCount_ = 0;  // steps since the last sampled one, while quiet
    // Whether this step runs the detector: always while the core has skipped recently, one in kIdleQuietStride after.
    // Inline: it is the one thing every skip-on step pays.
    bool idleSampleStep() {
        if (idleQuietSteps_ < kIdleQuietSteps) {
            ++idleQuietSteps_;
            return true;
        }
        if (++idleStrideCount_ < kIdleQuietStride) return false;
        idleStrideCount_ = 0;
        return true;
    }

    // A recorded read, and one verified variant of a loop head: the registers it started from, whether the iteration
    // was pure, and every read (address and value) it made. Reusing the verdict for a later visit is safe only when
    // the registers and every read are identical, which forces the identical pure iteration; a changed flag byte
    // therefore re-verifies as another variant instead of skipping the writes on the new path.
    static constexpr std::size_t kIdleVerdicts = 64;
    static constexpr std::size_t kIdleVariantsPerPc = 4;
    static constexpr std::size_t kIdleMaxReads = 32;
    static constexpr int kIdleVerifyInstructions = 64;
    // One instruction of a verified iteration: the cycles it advanced the core by, and every register at the
    // instruction boundary after it. Replaying these in order is what makes the skip exact: the CPU is put back at a
    // real instruction boundary, so the next GB_run takes a pending interrupt where hardware would have.
    static constexpr std::size_t kIdleMaxSteps = 32;

    struct IdleRead {
        std::uint16_t addr = 0;
        std::uint8_t  value = 0;
    };
    struct IdleStep {
        IdleState    state;       // the registers at the boundary after this step
        std::uint8_t cycles = 0;  // GB_advance_cycles units: GB_run's 8MHz ticks, halved in single speed
    };
    struct IdleVerdict {
        IdleState    state;
        bool         accepted = false;
        // The speed the iteration was recorded at: the cycle unit of IdleStep::cycles halves in single speed, so a
        // verdict only replays at the speed it was measured at. GB_idle_can_skip already refuses a speed switch in
        // flight; this covers a game that settles into the other speed between two visits to the same head.
        bool         doubleSpeed = false;
        std::uint8_t readCount = 0;
        std::uint8_t stepCount = 0;
        // The step counter at this variant's insert or its last successful match: the eviction rule's recency stamp.
        // A rejected variant keeps its insert stamp, which for a rejection never moves again, so it ages out before
        // any accepted variant that is still being matched. Stamping an insert (rather than leaving it at 0) is what
        // keeps a just-inserted verdict from being every eviction's first victim until its first match.
        std::uint64_t stamp = 0;
        std::array<IdleRead, kIdleMaxReads> reads{};
        std::array<IdleStep, kIdleMaxSteps> steps{};
    };

    const IdleVerdict* idleVariantFor(const IdleState& state);
    std::size_t idleVariantsFor(std::uint16_t pc, std::uint16_t bank) const;
    const IdleVerdict* verifyIdleLoop(const IdleState& start, std::uint32_t framesNeeded);
    bool idleReadAllowed(std::uint16_t addr) const;

    // The slot a fresh verdict for this head goes in: past the end of the table while it has room, otherwise one of
    // this pc's own variants (a rejected one first, else the least recently matched accepted one) when the pc is at
    // its per-pc cap, and otherwise a full table's least recently matched rejected variant, else its least recently
    // matched accepted one. A slot is always found: the cache is a budget, never a permanent ban.
    std::size_t idleVerdictSlot(std::uint16_t pc, std::uint16_t bank);

    // A pc+bank whose verification keeps being rejected is not verified on every visit: at the cap, replacement keeps
    // the pc's variants turning over but a poll loop that can never be accepted would still cost a verification per
    // new state. `wait` counts the head visits still refused a fresh verification, doubling per consecutive rejection
    // and capped, so the cost falls away without the pc ever being banned for good. An accepted verdict ends it.
    static constexpr std::size_t kIdleBackOffPcs = 32;
    static constexpr std::uint32_t kIdleBackOffMaxShift = 6;  // at most 1 << 6 = 64 head visits between verifications
    struct IdleBackOff {
        std::uint16_t pc = 0;
        std::uint16_t bank = 0;
        std::uint32_t wait = 0;   // head visits still refused a fresh verification
        std::uint8_t  level = 0;  // consecutive rejections, the exponent of the next `wait`
        std::uint64_t stamp = 0;  // the step counter at the last touch, to retire the stalest entry
    };
    bool idleBackingOff(std::uint16_t pc, std::uint16_t bank);
    void idleBackOff(std::uint16_t pc, std::uint16_t bank);
    void idleBackOffEnd(std::uint16_t pc, std::uint16_t bank);

    std::array<IdleVerdict, kIdleVerdicts> idleVerdicts_{};
    std::size_t                           idleVerdictCount_ = 0;
    std::array<IdleBackOff, kIdleBackOffPcs> idleBackOffTable_{};
    std::size_t                              idleBackOffCount_ = 0;
    bool                                  verifying_ = false;
    bool                                  verifyWrote_ = false;
    bool                                  verifyBadRead_ = false;
    std::uint8_t                          verifyReadCount_ = 0;
    std::array<IdleRead, kIdleMaxReads>   verifyReads_{};

    // Size stereoAccum_ and chanAccum_ for `frames`, growth only: a smaller block keeps the memory the larger one took.
    void sizePerBlockBuffers(std::uint32_t frames);

    bool apuLogging_ = false;
    std::vector<ApuWrite> apuWriteLog_;
    std::uint64_t         samplesElapsed_ = 0;  // output samples before this block, for ApuWrite::sample
    std::uint64_t         idleStatBlocks_ = 0;
    std::uint64_t         idleReplayed_ = 0;
    std::uint64_t         idleLoopsAccepted_ = 0;
    std::uint64_t         idleLoopsRejected_ = 0;
    std::uint64_t         idleHeads_ = 0;
    std::uint64_t         idleSteps_ = 0;
    std::uint64_t         idleEntryMismatches_ = 0;
    std::uint64_t         idleReplacements_ = 0;
    std::uint64_t         idleBackOffs_ = 0;
    std::uint64_t         idleBackOffSkips_ = 0;
    void refreshMemoryCallbacks();
    // Advance one recorded step through GB_idle_advance, split only where a step is longer than the core allows.
    void idleAdvance(std::uint8_t cycles);
    // Put the registers back to a recorded instruction boundary, so the next GB_run resumes exactly where real
    // execution would be. The hardware counters (timers, APU, display, IF) are already at that cycle: only the CPU
    // state was left standing at the loop head.
    void idleRestore(const IdleState& state);
    // Replay a verified loop's recorded steps from its head, wrapping at the end of each iteration, until a step's
    // boundary is the last one real execution would have reached: an enabled interrupt is pending, the skip's own
    // guards no longer hold, or the block's target (including the front pending-button or serial offset) is met. Each
    // stop restores that step's recorded registers. Returns how many instructions it replayed, so a call that advanced
    // nothing (a button or serial byte already due) is distinguishable from one that did the work.
    std::uint32_t idleSkipToTarget(const IdleVerdict& verdict, std::uint32_t framesNeeded);
    // Where a skip or a verification must stop: the block's end, the front pending button's offset, or the serial-in
    // byte the GB is ready to clock in, whichever comes first (a due one clamps to the current frame).
    std::uint32_t idleTarget(std::uint32_t framesNeeded) const;
    // A queued button transition whose offset the frame count has already reached: the next drains apply it, so the
    // detector stays off this step and it lands at that offset rather than after a verification.
    bool idleButtonDue() const;
    // Take the front byte of the serial queue (its run loses one, and the run goes when its last byte has).
    void popSerialByte();

    ExpSmoother gainSmoother_;
};
