#pragma once

#include <cstdint>
#include <optional>
#include <string>
#include <vector>
#include <span>
#include <string_view>
#include <rfl/Bytestring.hpp>

#include "system/Sink.hpp"

namespace rp {

// One function's profiler sample. Cycles are emulated master-clock cycles.
// `address` is the absolute ROM offset the profiler keys on; `label` is the
// resolved symbol name (empty until symbols are loaded). Sorted by the harness
// on `exclusiveCycles` (the time spent in this function itself = the bottleneck
// signal).
struct ProfiledFunction {
    std::int32_t  address         = 0;
    std::string   label;
    std::uint64_t exclusiveCycles = 0;
    std::uint64_t inclusiveCycles = 0;
    std::uint64_t callCount        = 0;
    std::uint64_t minCycles        = 0;
    std::uint64_t maxCycles        = 0;
};

// One disassembled instruction. `address` is the CPU address; `text` is the
// mnemonic + operands (symbol-resolved when labels are loaded); `bytes` is the
// instruction's machine bytes as hex.
struct DisasmLine {
    std::int32_t address = 0;
    std::string  text;
    std::string  bytes;
};

// One row of the execution trace (most-recent first). `text` is the formatted
// disassembly + register state the core logged for that instruction.
struct TraceLine {
    std::uint32_t pc = 0;
    std::string   text;
};

// One call-stack frame: the entered function's address + resolved label
// (innermost frame last).
struct CallFrame {
    std::int32_t address = 0;
    std::string  label;
};

// A breakpoint to install. `type`: "execute" (break when PC enters [start,end])
// | "read" | "write" (break on a CPU access to [start,end]). `end` 0 means a
// single address (== start). `condition` is an optional condition expression
// (e.g. "A == 0x90").
struct BreakpointSpec {
    std::string   type;
    std::uint32_t start     = 0;
    std::uint32_t end       = 0;
    std::string   condition;
};

// Result of runUntilBreak / step. `broke` is false when the cycle cap was hit
// instead. `pc` is the triggering address (runUntilBreak) or the new PC (step).
// Note: execution stops just AFTER the triggering instruction — registers
// reflect its effect. `breakpointId` is -1 for a step or the cap.
struct BreakInfo {
    bool          broke        = false;
    std::uint32_t pc           = 0;
    std::int32_t  breakpointId = -1;
};

// One breakpoint firing recorded PASSIVELY, during an ordinary render rather than under
// runUntilBreak. A NES pack's headless driver does not block on a break - it records it and returns - so
// the render loop can note the hit, resume, and carry on. That turns a conditional watchpoint into a
// continuous INVARIANT check: `value > 15` on a variable is asserted on every write the ROM makes,
// not only at the moments a test happens to sample.
//
// `cpuCycle` is what makes a duration measurable (two hits subtract), and `scanline`/`cycle` say
// where in the frame it fired - which is how "did this ROM write the PPU outside vblank" is asked.
// Both are sampled just AFTER the triggering instruction, so they are its end, not its start.
struct BreakHit {
    std::int32_t  breakpointId = -1;
    std::uint32_t pc           = 0;  // the instruction that triggered it
    std::uint32_t address      = 0;  // the address accessed (0 for an execute breakpoint)
    std::int32_t  value        = -1; // the byte written/read, -1 when the operation carried none
    std::int32_t  scanline     = -1;
    std::int32_t  cycle        = -1;
    std::uint64_t cpuCycle     = 0;
    bool          isWrite      = false;
};

// What one drainBreakHits call returns: the firings plus how many were seen beyond the capture cap.
// A struct rather than a bare list because a truncated batch still has to be distinguishable from a
// complete one - "the invariant held" and "it was violated more times than we could record" must not
// look alike.
struct BreakHitBatch {
    std::vector<BreakHit> hits;
    std::uint32_t         overflow = 0;
};

// -- NES APU per-channel state ----------------------------------------------
//
// A snapshot of the five NES APU channels' DECODED musical state — period,
// duty, volume, length, enable, live output — mirroring a curated subset of
// the ApuState a NES pack's core keeps. The raw $4000-$4013 APU
// registers are WRITE-ONLY on the NES (they read back as open bus), so a
// MIDI-driven ROM's effect on the sound chip can't be seen via readMemory; this
// exposes what the emulator decodes internally instead. `frequency` is the
// derived pitch in Hz. `outputVolume` is the instantaneous mixer output — for
// square/triangle it is gated by the duty/sequence position, so it oscillates.
// A *sounding note* shows as `period` > 0 and (square/noise) `envelopeOutput`
// > 0; `enabled` is only the channel's $4015 on/off switch, which a ROM often
// sets once at init, so it is NOT "a note is sounding". (`period` == 0 makes
// `frequency` meaninglessly high, not 0 — gate on `period`/`outputVolume`.)
//
// The envelope, three ways (square + noise). `envelopeVolume` is the $4000/$400C
// low nibble as written: the level in constant-volume mode, but the DECAY PERIOD
// in hardware-envelope mode (bit 4 clear) - where a ROM that wants the fastest
// decay writes 0, and the field reads 0 while a note is plainly audible.
// `envelopeLevel` is the envelope unit's live decay counter (15 at (re)trigger,
// counting down; wrapping back to 15 when `envelopeLoop` is set), and
// `envelopeOutput` is what the mixer actually multiplies by: `envelopeVolume`
// in constant mode, `envelopeLevel` in envelope mode, 0 once the length counter
// has run out. "The note kept its level" reads from `envelopeOutput`.

struct ApuSquareState {
    bool          enabled        = false;  // $4015 channel switch (not "sounding")
    std::uint16_t period         = 0;      // raw 11-bit timer reload
    std::uint16_t timer          = 0;      // live countdown
    std::uint8_t  duty           = 0;      // 0-3
    std::uint8_t  outputVolume   = 0;      // live mixer output 0-15 (duty-gated)
    double        frequency      = 0.0;    // Hz
    std::uint8_t  lengthCounter  = 0;
    bool          constantVolume = false;  // fixed volume vs envelope decay
    std::uint8_t  envelopeVolume = 0;      // the $4000 low nibble: level (constant) or decay period (envelope)
    std::uint8_t  envelopeLevel  = 0;      // live decay counter 0-15 (meaningful in envelope mode)
    std::uint8_t  envelopeOutput = 0;      // effective level the mixer uses 0-15 (0 once the length counter is out)
    bool          envelopeLoop   = false;  // length-counter halt / envelope loop flag (bit 5)
    bool          sweepEnabled   = false;
    bool          sweepNegate    = false;
    std::uint8_t  sweepPeriod    = 0;
    std::uint8_t  sweepShift     = 0;
};

struct ApuTriangleState {
    bool          enabled       = false;
    std::uint16_t period        = 0;
    std::uint16_t timer         = 0;
    std::uint8_t  outputVolume  = 0;       // triangle step 0-15 (no volume ctrl)
    double        frequency     = 0.0;     // Hz
    std::uint8_t  lengthCounter = 0;
    std::uint8_t  linearCounter = 0;
};

struct ApuNoiseState {
    bool          enabled        = false;
    std::uint16_t period         = 0;      // period index -> pitch
    std::uint16_t timer          = 0;
    std::uint8_t  outputVolume   = 0;
    double        frequency      = 0.0;    // Hz
    std::uint8_t  lengthCounter  = 0;
    bool          modeFlag       = false;  // metallic/periodic vs normal noise
    bool          constantVolume = false;
    std::uint8_t  envelopeVolume = 0;      // the $400C low nibble: level (constant) or decay period (envelope)
    std::uint8_t  envelopeLevel  = 0;      // live decay counter 0-15 (see ApuSquareState)
    std::uint8_t  envelopeOutput = 0;      // effective level the mixer uses 0-15
    bool          envelopeLoop   = false;  // length-counter halt / envelope loop flag
};

struct ApuDmcState {
    bool          enabled        = false;  // bytes remaining > 0 (sample playing)
    std::uint16_t sampleAddr     = 0;      // $C000-$FFFF start
    std::uint16_t sampleLength   = 0;      // bytes
    std::uint16_t bytesRemaining = 0;
    std::uint16_t period         = 0;      // rate-index timer
    std::uint8_t  outputVolume   = 0;      // 7-bit DAC level 0-127
    bool          loop           = false;
    bool          irqEnabled     = false;
    double        sampleRate     = 0.0;    // Hz
};

// The five NES APU channels' decoded state. Channel names follow NES/bliptoaster
// convention (pulse1/pulse2), not the core's Square1/Square2.
struct ApuState {
    ApuSquareState   pulse1;
    ApuSquareState   pulse2;
    ApuTriangleState triangle;
    ApuNoiseState    noise;
    ApuDmcState      dmc;
};

// -- NES expansion audio state ----------------------------------------------
//
// Decoded state of the cart's expansion audio chip (VRC6/VRC7/Sunsoft-5B/
// Namco-163/MMC5) — the analogue of ApuState for the mapper sound hardware,
// whose registers are also write-only. `chip` names the active chip ("none"
// when the cart has no expansion audio); `channels` holds its voices in chip
// order. The pitch/volume fields are the PROGRAMMED registers (read straight
// from the chip's register file, so two reads of one held note agree); only
// `outputLevel` is live.
//
// The per-channel struct is a superset — a field is populated when meaningful
// for the chip and left 0/false otherwise. `volume` is NORMALIZED to 0 (silent)
// .. 15 (loudest) across all chips so "silent means low volume" reads the same
// everywhere; `period` stays the chip-native pitch register. `frequency` is the
// DECODED output pitch in Hz, derived from each chip's clocking model - the
// expansion-audio analogue of `ApuSquareState.frequency`. Like that field it is
// computed from the pitch register regardless of audibility (gate "sounding" on
// `enabled`/`volume`, read `frequency` for "what pitch"); it is 0 only when the
// pitch is undefined (a zero timer/fnum). `waveLength`/`activeChannels` are N163-
// only cross-check terms (0 for the other chips). See the three diagnostic fields:
// `constantOutput` (VRC6 "ignore duty" mode → DC/no tone), `instrument` (VRC7
// patch), and the normalized `volume`.
struct ExpansionAudioChannel {
    bool          enabled        = false;  // channel enabled / keyed on
    std::uint8_t  volume         = 0;      // normalized 0=silent .. 15=loudest
    std::uint32_t outputLevel    = 0;      // live decoded output magnitude (0 = silent right now)
    std::uint32_t period         = 0;      // chip-native pitch reg (VRC6/5B timer, N163 18-bit, VRC7 fnum)
    double        frequency      = 0.0;    // decoded output pitch in Hz (0 when undefined)
    std::uint8_t  block          = 0;      // VRC7 octave 0-7 (0 for other chips)
    std::uint8_t  duty           = 0;      // VRC6 pulse duty 0-7 (0 for other chips)
    bool          constantOutput = false;  // VRC6 pulse "ignore duty" mode bit → DC, no tone
    std::uint8_t  instrument     = 0;      // VRC7 patch 0=custom,1-15 ROM (0 for other chips)
    std::uint16_t waveLength     = 0;      // N163: active wave length in samples (0 for other chips)
    std::uint8_t  activeChannels = 0;      // N163: enabled channel count 1-8 (0 for other chips)
    std::uint8_t  waveAddress    = 0;      // N163: wave RAM start sample 0-255 (0 for other chips)
};

// `chip`: "none" | "vrc6" | "vrc7" | "s5b" | "n163" | "mmc5". MMC5 reports [pulse1, pulse2, pcm]: the
// pulses like the 2A03's (period/frequency/duty, `volume` = the envelope's effective output 0-15),
// and the PCM channel's 8-bit DAC level in `outputLevel` (`volume` = that level scaled to 0-15).
struct ExpansionAudioState {
    std::string chip;
    std::vector<ExpansionAudioChannel> channels;        // in the chip's channel order
};

// -- NES PPU state ----------------------------------------------------------
//
// A snapshot of the NES PPU's live timing + register state, mirroring a curated
// subset of a NES pack core's NesPpuState. `scanline`
// (-1..260, -1 = pre-render) and `cycle` (0..340) are the current dot position;
// `frameCount` increments once per rendered frame (so > 0 once the emulator has
// advanced). `control`/`mask`/`status` are the $2000/$2001/$2002 register bytes
// reconstructed from the decoded flag structs (the nametable-base bits of
// $2000 come from the internal temp VRAM address). `scrollX` is the fine-X
// scroll; `videoRamAddr`/`tmpVideoRamAddr` are the current/temp VRAM addresses
// (v/t); `writeToggle` is the $2005/$2006 first/second-write latch (w);
// `spriteRamAddr` is the OAM address ($2003). This is the flat state only — the
// tilemap / sprite VIEWERS (caller-allocated buffers) are not exposed. `paletteRam` is
// the 32-byte palette RAM ($3F00-$3F1F): [0] = universal background color, then the bg /
// sprite palettes (each a 6-bit NES index) — enough to read a ROM's applied bg/text colors.
struct PpuState {
    std::int32_t  scanline        = 0;
    std::uint32_t cycle           = 0;
    std::uint32_t frameCount      = 0;
    std::uint8_t  control         = 0;      // $2000 PPUCTRL
    std::uint8_t  mask            = 0;      // $2001 PPUMASK
    std::uint8_t  status          = 0;      // $2002 PPUSTATUS
    std::uint8_t  scrollX         = 0;      // fine-X scroll
    std::uint16_t videoRamAddr    = 0;      // current VRAM address (v)
    std::uint16_t tmpVideoRamAddr = 0;      // temp VRAM address (t)
    bool          writeToggle     = false;  // $2005/$2006 write latch (w)
    std::uint8_t  spriteRamAddr   = 0;      // $2003 OAM address
    rfl::Bytestring paletteRam;             // 32-byte palette RAM ($3F00-$3F1F)

    // A fast video mode's frames since power-on: lite (nothing redrawn), full, partial, and lite frames a mid-frame
    // change turned partial. A core without a fast video mode leaves them zero; while one runs exact, every frame
    // counts as full.
    std::uint32_t fastLite      = 0;
    std::uint32_t fastFull      = 0;
    std::uint32_t fastPartial   = 0;
    std::uint32_t fastConverted = 0;
};

// One NES event-viewer event (a register read/write, NMI, IRQ, DMA read,
// etc.). The core's event manager logs these per PPU frame and retains only the
// frame in progress plus the previous one; drainEvents() returns each event
// ONCE (only what is new since the last call), so a caller that polls at least
// once per frame sees every event exactly once. `frame` is the event manager's
// own frame counter (incremented where the log rotates, the pre-render line -
// NOT PpuState.frameCount, which increments 21 scanlines earlier); with it,
// `frame:scanline:cycle` is a stable identity across polls. `type` is the
// DebugEventType ordinal (0=Register, 1=Nmi, 2=Irq, 3=Breakpoint,
// 4=BgColorChange, 5=SpriteZeroHit, 6=DmcDmaRead, 7=DmaRead); `operationType`
// is the MemoryOperationType ordinal (0=Read, 1=Write, ...). `address`/`value`
// are the register access (value is -1 for a read with no captured value).
// `scanline`/`cycle` are the PPU position the event fired at.
struct DebugEvent {
    std::uint8_t  type           = 0;
    std::uint8_t  operationType  = 0;
    std::uint32_t address        = 0;
    std::int32_t  value          = 0;
    std::uint32_t programCounter = 0;
    std::int32_t  scanline       = 0;
    std::uint16_t cycle          = 0;
    std::uint32_t frame          = 0;
};

// Optional per-system debugger / profiler, returned by
// SystemBase::debugTarget() (nullptr when the backend has no debugger).
// Implemented by a NES pack's backend on top of its core's debugger; SameBoy has
// none. Kept off SystemBase as a single capability object so the (large) debug
// surface doesn't bloat the base class and callers branch on nullptr rather
// than dynamic_cast.
//
// No result is returned in a container: each is handed to a sink of the caller's (system/Sink.hpp), and each input is a
// view, since the session may be a pack's, with a heap of its own (docs/downloadable-packs-m5a-plan.md).
//
// Threading: all calls must come from the emulator's emulation thread (the
// harness's single thread). A NES pack's break helper no-ops there, so there is
// no cross-thread break/deadlock.
class IDebugTarget {
public:
    virtual ~IDebugTarget() = default;

    // Profiling. `beginProfile` ensures the debugger is initialised and clears
    // the profiler; drive execution via the normal run path (the harness's
    // runMs) between begin and read. `readProfileInto` hands `out` the accumulated
    // per-function stats sorted by exclusive cycles (descending).
    virtual void beginProfile() = 0;
    virtual void readProfileInto(Sink<ProfiledFunction> out) = 0;

    // Load a cc65 `.dbg` symbol file so profiler/disassembly/call-stack output
    // shows function names. Returns false on read/parse failure or if
    // unsupported. Safe to call before or after beginProfile.
    virtual bool loadLabels(std::string_view path) = 0;

    // The CPU address of a symbol from the loaded `.dbg`, by name: a C name
    // (`g_frame`, and a file-scope `static` such as `s_mode1` - the `.dbg`
    // records those under their assembler label, which this resolves through
    // the C-symbol table) or the assembler label itself (`_g_frame`,
    // `midiIdleLoop`). nullopt when no labels are loaded or the name is unknown.
    virtual std::optional<std::uint32_t> symbolAddress(std::string_view /*name*/) { return std::nullopt; }

    // Disassemble `count` instructions starting at CPU address `addr`, handing each to `out`.
    virtual void disassembleInto(std::uint32_t addr, std::uint32_t count, Sink<DisasmLine> out) = 0;

    // Enable/disable the execution trace logger. Enable before the run window;
    // read the captured rows afterwards with readTraceInto().
    virtual void setTraceEnabled(bool on) = 0;
    // Most recent `count` executed instructions to `out` (first = most recent).
    virtual void readTraceInto(std::uint32_t count, Sink<TraceLine> out) = 0;

    // Current call stack to `out` (outermost first), each frame's entered function +
    // resolved label.
    virtual void callStackInto(Sink<CallFrame> out) = 0;

    // Snapshot the NES APU's five channels' decoded state (period/duty/volume/
    // length/enable/output). The raw APU registers are write-only on the NES,
    // so this is the way to observe what a MIDI-driven ROM did to the sound
    // chip. Call after advancing the emulator.
    virtual ApuState getApuState() = 0;

    // Snapshot the cart's expansion audio chip (VRC6/VRC7/Sunsoft-5B/Namco-163)
    // decoded per-channel state. Like getApuState, the registers are write-only,
    // so this is how a test observes what a MIDI-driven ROM programmed into the
    // expansion sound chip. A cart with no expansion audio reports chip "none"; a
    // backend with no expansion audio hands `out` nothing, leaving the caller's default state (chip ""). Call after
    // advancing the emulator.
    virtual void expansionAudioStateInto(Sink<ExpansionAudioState> /*out*/) {}

    // Snapshot the NES PPU's live timing + register state (scanline/cycle/
    // frameCount + the $2000/$2001/$2002 register bytes + scroll). Call after
    // advancing the emulator. Hands `out` nothing for backends without a NES PPU.
    // The tilemap/sprite/palette viewers are deliberately not exposed here.
    virtual void ppuStateInto(Sink<PpuState> /*out*/) {}

    // -- Breakpoints / stepping ---------------------------------------------
    //
    // Install breakpoints (replacing any existing; empty clears). Don't drive
    // with runMs while breakpoints are active — use runUntilBreak, which steps
    // the CPU one instruction at a time and stops when a breakpoint fires.
    virtual void setBreakpoints(std::span<const BreakpointSpec> bps) = 0;
    virtual BreakInfo runUntilBreak(std::uint64_t maxCycles) = 0;

    // Hand `out` the breakpoint firings recorded during ORDINARY execution since the last call, oldest
    // first. The passive twin of runUntilBreak: install a conditional watchpoint, render the
    // timeline normally, then ask what tripped. Empty when nothing did.
    //
    // The buffer is capped (a badly-scoped watchpoint fires on every instruction, inside the audio
    // thread), so the return value reports how many were seen beyond what was handed over. A non-zero
    // overflow still means the invariant was violated - only the detail is lost.
    virtual std::uint32_t drainBreakHitsInto(Sink<BreakHit> /*out*/) { return 0; }

    // Single-step: into the next instruction, over a subroutine call, or out of
    // the current subroutine.
    virtual BreakInfo step() = 0;
    virtual BreakInfo stepOver() = 0;
    virtual BreakInfo stepOut() = 0;

    // Drain the events the core's event viewer logged (register reads/writes to
    // APU/PPU/mapper regs, NMI/IRQ, DMA reads) that are NEW since the last
    // call, oldest first, each stamped with its `frame`. The event manager
    // retains only the frame in progress plus the previous one, so a caller
    // must poll at least once per PPU frame (~16 ms) to see everything; a
    // slower poll loses whole frames, never repeats. The first call returns
    // both retained frames. Hands `out` nothing for backends without an event viewer.
    virtual void drainEventsInto(Sink<DebugEvent> /*out*/) {}
};

} // namespace rp
