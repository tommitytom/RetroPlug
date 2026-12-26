// RetroPlug's fixture console (docs/downloadable-packs-part3-design.md): the core, its build function and its node
// type, rp.consolefix.tone, on the generic SystemNode template as a console's package writes its own (a console
// package's node source is the model). The ROM, the sound and the memory are described in ConsoleFixture.hpp and
// README.md.

#include "ConsoleFixture.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <iterator>
#include <optional>
#include <string>
#include <utility>

#include "FixtureCart.hpp"
#include "FixtureRing.hpp"
#include "graph/node.hpp"
#include "system/SystemNode.hpp"

namespace rp::consolefix {

namespace {

constexpr std::array<std::uint8_t, 5> kMagic = {'R', 'P', 'F', 'X', 0x1a};
constexpr std::array<std::uint8_t, 8> kStateMagic = {'R', 'P', 'F', 'X', 'S', 'T', '0', '1'};
// A tracker ROM writes this one: the same 64 bytes, then the frame count.
constexpr std::array<std::uint8_t, 8> kTrackerStateMagic = {'R', 'P', 'F', 'X', 'S', 'T', '0', '2'};
constexpr std::uint32_t kHalfCycle = 0x80000000u;

std::uint8_t clampedLevel(int percent) { return static_cast<std::uint8_t>(std::clamp(percent, 0, 200)); }

}  // namespace

ToneSystem::ToneSystem(SystemId id, ToneConfig config, std::vector<std::uint8_t> rom, std::string romName)
    : SystemBase(id),
      exportMode_(config.layout <= static_cast<std::uint32_t>(Layout::Voices) ? config.layout : 0),
      sdRoot_(std::move(config.sdRoot)),
      battery_(rom.size() > 6 && (rom[6] & 1) != 0),
      tracker_(rom.size() > 6 && (rom[6] & 2) != 0),
      transpose_(static_cast<std::int8_t>(std::clamp(config.transpose, -24, 24))),
      romName_(std::move(romName)),
      rom_(std::move(rom)) {
    arena_.reserve(kArenaCapacity);
    echo_.reserve(kArenaCapacity);
    pace_.store(config.pace <= static_cast<std::uint32_t>(Pace::Fast) ? config.pace : 0, std::memory_order_relaxed);
    mirror();
}

void ToneSystem::cpuRegistersInto(rp::Sink<rp::CpuRegister> out) const {
    out(rp::CpuRegister{"pc", pc_, 8});
    out(rp::CpuRegister{"note", note_, 8});
    out(rp::CpuRegister{"gate", gate_ ? 1u : 0u, 1});
    out(rp::CpuRegister{"accumulator of the fixture console", phase_ >> 24, 8});
}

std::optional<std::uint8_t> ToneSystem::readCpuByte(std::uint32_t addr) const { return rom_[addr % kRomSize]; }

std::uint64_t ToneSystem::stepInstruction() {
    pc_ = (pc_ + 1) % kRomSize;
    return 1;
}

void ToneSystem::drainCoreBytesInto(rp::ByteSink out) {
    std::lock_guard<std::mutex> lock(echoMutex_);
    out(echo_.data(), echo_.size());
    echo_.clear();
    echoFull_ = false;
}

void ToneSystem::onActivate(double sampleRate) {
    sampleRate_ = sampleRate;
    retune();
    writeFrame();
}

void ToneSystem::onSampleRateChanged(double sampleRate) {
    sampleRate_ = sampleRate;
    retune();
}

void ToneSystem::channelLayoutInto(rp::Sink<ChannelStream> out) const {
    switch (exportMode_) {
        case 1:
        case 2:
            out(ChannelStream{"Voice A", false});
            out(ChannelStream{"Voice B", false});
            if (exportMode_ == 2) out(ChannelStream{"Mix ref", false});
            return;
        case 3:
            for (const char* name : {"Voice A", "Voice B", "Voice C", "Voice D", "Voice E"})
                out(ChannelStream{name, false});
            return;
        default: out(ChannelStream{"Mix", true}); return;
    }
}

// A switch between blocks: the phase, the gate and the note carry on, and nothing is allocated.
void ToneSystem::setExportMode(std::uint32_t mode) {
    if (mode > 3) return;
    exportMode_ = mode;
    mirror();
}

void ToneSystem::finishBlock(const AudioBlockInfo& info, float* const* outs, std::size_t laneCount) {
    consumeInput();
    blocks_.fetch_add(1, std::memory_order_relaxed);
    // The live mode's streams, when the host has the lanes for them; otherwise the mix, as the NES falls back.
    const std::size_t streams = exportMode_ == 1 ? 2 : exportMode_ == 2 ? 3 : exportMode_ == 3 ? 5 : 0;
    const bool tapped = streams != 0 && laneCount >= 2 * streams;
    if (gate_) {
        const float amp = 0.25f * (static_cast<float>(level_) / 100.0f) * gain_;
        for (std::uint32_t i = 0; i < info.frames; ++i) {
            // Voice k is a square at 2^k times the phase's rate: a shift of the 32-bit phase.
            float v[5];
            for (std::uint32_t k = 0; k < 5; ++k) v[k] = (phase_ << k) < kHalfCycle ? 1.0f : -1.0f;
            const float mix = (v[0] + v[1]) * 0.5f * amp;
            if (tapped) {
                // Each mono stream is written to its lane 2k only: both lanes of a mono stream point at one buffer.
                const std::size_t voices = exportMode_ == 2 ? 2 : streams;
                for (std::size_t k = 0; k < voices; ++k) outs[2 * k][i] += v[k] * amp;
                if (exportMode_ == 2) {
                    outs[4][i] += mix;
                }
            } else {
                if (laneCount >= 1) outs[0][i] += mix;
                if (laneCount >= 2) outs[1][i] += mix;
            }
            phase_ += increment_;
        }
    }
    if (tracker_) {
        // The boot latch is a block-end check: the frame count has to reach the constant, and the engine runs whole
        // blocks, so a render sees the same flip at every pull size. The cart's boot erases the working song.
        framesRun_ += info.frames;
        if (!booted_ && framesRun_ >= kTrackerBootFrames) {
            std::fill(ram_.begin() + kRamEdited, ram_.end(), std::uint8_t{0});
            ram_[kRamBooted] = 1;
            booted_ = true;
        }
    }
    writeFrame();
    frames_.publish();
    publishStateSnapshot(info.frames, sampleRate_);
    debug_.onBlock();
    pc_ = (pc_ + 1) % kRomSize;
}

void ToneSystem::onMidi(const ::MidiEvent* events, std::uint32_t count) {
    if (events == nullptr) return;
    for (std::uint32_t i = 0; i < count; ++i) {
        const ::MidiEvent& ev = events[i];
        const std::uint8_t* data = ev.size > ::MidiEvent::kDataSize ? ev.dataExt : ev.data;
        acceptedMidi_.append(data, ev.size);
        queueRun(ev.frame, data, ev.size);
    }
}

void ToneSystem::pushCoreBytes(std::uint32_t frame, const std::uint8_t* data, std::size_t size, bool flush) {
    acceptedBytes_.append(data, size);
    // A barrier discards what is still queued, MIDI included: the two feeds share one queue.
    if (flush) {
        runs_.clear();
        arena_.clear();
    }
    queueRun(frame, data, size);
}

void ToneSystem::queueRun(std::uint32_t frame, const std::uint8_t* data, std::size_t size) {
    if (data == nullptr || size == 0) return;
    // The arena is reserved to its bound, so the insert below never reallocates.
    if (arena_.size() + size > kArenaCapacity ||
        !runs_.push({frame, static_cast<std::uint32_t>(arena_.size()), static_cast<std::uint32_t>(size)})) {
        dropped_ += size;
        return;
    }
    arena_.insert(arena_.end(), data, data + size);
    accepted_ += size;
}

void ToneSystem::pressButton(std::uint8_t button, bool down) {
    if (presses_.push({button, down})) ++accepted_;
    else ++dropped_;
}

// Button 0 is the audible one: down re-opens the gate on the last note from phase 0 (once a note has sounded), up
// closes it. The others are counted and sound nothing. The mask in RAM byte 7 holds every button below 8. On a tracker
// ROM button 0 is a play toggle instead, as a tracker's Start is: a press with the gate open closes it, a press with
// it closed starts the working song's note (RAM byte 15) when there is one, and a release does nothing.
void ToneSystem::applyPresses() {
    for (const Press& press : presses_) {
        if (press.button < 8) {
            const auto bit = static_cast<std::uint8_t>(1u << press.button);
            buttons_ = static_cast<std::uint8_t>(press.down ? (buttons_ | bit) : (buttons_ & ~bit));
        }
        if (press.button != 0) continue;
        if (tracker_) {
            if (!press.down) continue;
            if (toggled_) {
                toggled_ = false;
                gate_ = false;
            } else if ((ram_[kRamSongNote] & 0x7f) != 0) {
                note_ = ram_[kRamSongNote] & 0x7f;
                played_ = true;
                toggled_ = true;
                gate_ = true;
                phase_ = 0;
                retune();
                mirror();
            }
            continue;
        }
        if (!press.down) {
            gate_ = false;
        } else if (played_) {
            gate_ = true;
            phase_ = 0;
        }
    }
    presses_.clear();
    mirror();
}

// The runs, in frame order and stably (a tie keeps its queue order), then cleared.
void ToneSystem::consumeInput() {
    applyPresses();
    runSort_.sort(runs_.begin(), runs_.end(), [](const Run& a, const Run& b) { return a.frame < b.frame; });
    {
        // Each consumed run is echoed whole, up to the arena's bound (reserved, so the insert never reallocates). The
        // first run that does not fit ends the echo until the next drain, across blocks too, so a drain is always a
        // whole prefix of what was consumed.
        std::lock_guard<std::mutex> lock(echoMutex_);
        for (const Run& run : runs_) {
            if (echoFull_) break;
            if (echo_.size() + run.count > kArenaCapacity) {
                echoFull_ = true;
                break;
            }
            echo_.insert(echo_.end(), arena_.data() + run.start, arena_.data() + run.start + run.count);
        }
    }
    for (const Run& run : runs_) handleRun(arena_.data() + run.start, run.count);
    runs_.clear();
    arena_.clear();
}

void ToneSystem::handleRun(const std::uint8_t* data, std::size_t size) {
    ram_[kRamLastSize] = static_cast<std::uint8_t>(std::min<std::size_t>(size, 255));
    ram_[kRamMessages] = static_cast<std::uint8_t>(ram_[kRamMessages] + 1);
    // A run holds whole messages back to back: a status byte, its data bytes (2 for 8n 9n An Bn En, 1 for Cn Dn), or a
    // SysEx to its F7. A stray data byte is skipped, and a message cut short by the next status byte or the run's end
    // is dropped.
    std::size_t pos = 0;
    while (pos < size) {
        const std::uint8_t status = data[pos];
        std::size_t length = 1;
        bool cut = false;
        if (status >= 0x80 && status < 0xf0) {
            const std::uint8_t kind = status & 0xf0;
            const std::size_t want = (kind == 0xc0 || kind == 0xd0) ? 2 : 3;
            // The data bytes stop at the next status byte: a message cut there is dropped, and parsing resumes at it.
            while (length < want && pos + length < size && data[pos + length] < 0x80) ++length;
            cut = length < want;
        } else if (status == 0xf0) {
            while (pos + length < size && data[pos + length - 1] != 0xf7) ++length;
        }
        if (pos + length > size) return;
        if (status >= 0x80 && !cut) handleMessage(data + pos, length);
        pos += length;
    }
}

void ToneSystem::handleMessage(const std::uint8_t* data, std::size_t size) {
    if (size < 3) return;
    const std::uint8_t status = data[0] & 0xf0;
    const std::uint8_t note = data[1] & 0x7f;
    if (status == 0x90 && data[2] != 0) noteOn(note);
    else if (status == 0x90 || status == 0x80) noteOff(note);
}

void ToneSystem::noteOn(std::uint8_t note) {
    // A tracker ROM's song owns the voice while it plays: a beat's note-on neither retunes nor closes it.
    if (toggled_) return;
    note_ = note;
    played_ = true;
    gate_ = true;
    // A tracker ROM's battery is the cart's alone, as a real tracker's Play writes no save.
    if (battery_ && !tracker_) {
        const std::uint32_t count = static_cast<std::uint32_t>(sram_[0]) | (static_cast<std::uint32_t>(sram_[1]) << 8);
        const std::uint32_t next = (count + 1) & 0xffffu;
        sram_[0] = static_cast<std::uint8_t>(next & 0xffu);
        sram_[1] = static_cast<std::uint8_t>(next >> 8);
        sram_[2] = note;
    }
    retune();
    mirror();
}

void ToneSystem::noteOff(std::uint8_t note) {
    if (toggled_) return;  // the song's gate is the toggle's alone
    if (gate_ && note == note_) gate_ = false;
    mirror();
}

void ToneSystem::setTranspose(int semitones) {
    transpose_ = static_cast<std::int8_t>(std::clamp(semitones, -24, 24));
    retune();
    mirror();
}

void ToneSystem::setLevel(int percent) {
    level_ = clampedLevel(percent);
    mirror();
}

void ToneSystem::setGainDb(float dB, bool) {
    gain_ = std::pow(10.0f, dB / 20.0f);
    gainDb_ = dB;
    mirror();
}

double ToneSystem::noteHz() const {
    return 440.0 * std::exp2((static_cast<double>(note_) + transpose_ - 69.0) / 12.0);
}

// The note's pitch as a phase step, held under Nyquist.
void ToneSystem::retune() {
    const double hz = noteHz();
    const double step = std::min(hz / sampleRate_ * 4294967296.0, 2147483647.0);
    increment_ = static_cast<std::uint32_t>(step);
}

// The RAM bytes that mirror the members; the message bytes (5 and 6) are the RAM's own.
void ToneSystem::mirror() {
    ram_[kRamNote] = note_;
    // A tracker ROM's byte 1 is the song's play state, which a MIDI note does not move; any other ROM's is the gate.
    ram_[kRamGate] = (tracker_ ? toggled_ : gate_) ? 1 : 0;
    ram_[kRamLayout] = static_cast<std::uint8_t>(exportMode_);
    ram_[kRamTranspose] = static_cast<std::uint8_t>(transpose_);
    ram_[kRamLevel] = level_;
    ram_[kRamButtons] = buttons_;
    const long rounded = std::clamp(std::lround(gainDb_), -128L, 127L);
    ram_[kRamGainDb] = static_cast<std::uint8_t>(static_cast<std::int8_t>(rounded));
}

// A checkerboard of 8-pixel tiles whose two colours follow the note and the gate.
void ToneSystem::writeFrame() {
    const std::uint32_t one = gate_ ? (0xff000000u | (static_cast<std::uint32_t>(note_) << 17) | 0x00ffu) : 0xff202020u;
    const std::uint32_t two = gate_ ? (0xff00ff00u | note_) : 0xff404040u;
    std::uint32_t* px = frames_.writeSlot();
    for (std::uint32_t y = 0; y < kScreenHeight; ++y)
        for (std::uint32_t x = 0; x < kScreenWidth; ++x)
            px[y * kScreenWidth + x] = (((x / 8) + (y / 8)) & 1u) ? two : one;
}

void ToneSystem::saveSramInto(rp::ByteSink out) const {
    if (battery_) out(sram_.data(), sram_.size());
}

rp::MemoryAccessor ToneSystem::getMemory(rp::MemoryType type, rp::AccessType access) {
    switch (type) {
        case rp::MemoryType::Ram: return rp::MemoryAccessor(type, access, ram_.data(), ram_.size());
        case rp::MemoryType::Rom: return rp::MemoryAccessor(type, access, rom_.data(), rom_.size());
        case rp::MemoryType::Sram:
            if (battery_) return rp::MemoryAccessor(type, access, sram_.data(), sram_.size());
            return rp::MemoryAccessor{};
        default: return rp::MemoryAccessor{};
    }
}

// The savestate: the magic, the phase (little endian), the note, the gate, the transpose and the level, then the
// battery and the work RAM, in a fixed size.
void ToneSystem::encodeState(std::uint8_t* state) const {
    const auto& magic = tracker_ ? kTrackerStateMagic : kStateMagic;
    std::copy(magic.begin(), magic.end(), state);
    for (std::size_t i = 0; i < 4; ++i) state[8 + i] = static_cast<std::uint8_t>((phase_ >> (8 * i)) & 0xffu);
    state[12] = note_;
    // A tracker ROM's bit 1 is the song's play state (a plain record has the gate alone).
    state[13] = static_cast<std::uint8_t>((gate_ ? 1 : 0) | (tracker_ && toggled_ ? 2 : 0));
    state[14] = static_cast<std::uint8_t>(transpose_);
    state[15] = level_;
    std::copy(sram_.begin(), sram_.end(), state + 16);
    std::copy(ram_.begin(), ram_.end(), state + 16 + kSramSize);
    if (tracker_) {
        // The frame count, saturating at 32 bits.
        const auto count = static_cast<std::uint32_t>(std::min<std::uint64_t>(framesRun_, 0xffffffffu));
        for (std::size_t i = 0; i < 4; ++i) {
            state[kStateSize + i] = static_cast<std::uint8_t>((count >> (8 * i)) & 0xffu);
        }
    }
}

void ToneSystem::saveStateInto(rp::ByteSink out) const {
    std::array<std::uint8_t, kTrackerStateSize> state{};
    encodeState(state.data());
    out(state.data(), stateSize());
}

// Called on the audio thread: the scratch is resized to a fixed size, so it allocates once and never again.
bool ToneSystem::captureStateSnapshot(std::vector<std::uint8_t>& dst) {
    dst.resize(stateSize());
    encodeState(dst.data());
    return true;
}

bool ToneSystem::loadStateBytes(const std::vector<std::uint8_t>& bytes) {
    // A tracker ROM reads its own record (68 bytes, the count at 64) or a plain one (64 bytes, whose count is the
    // boot window's end when its RAM says the latch had risen); any other ROM reads the plain record alone.
    const bool plain = bytes.size() == kStateSize && std::equal(kStateMagic.begin(), kStateMagic.end(), bytes.begin());
    const bool counted = tracker_ && bytes.size() == kTrackerStateSize &&
                         std::equal(kTrackerStateMagic.begin(), kTrackerStateMagic.end(), bytes.begin());
    if (!plain && !counted) return false;
    phase_ = 0;
    for (std::size_t i = 0; i < 4; ++i) phase_ |= static_cast<std::uint32_t>(bytes[8 + i]) << (8 * i);
    note_ = bytes[12] & 0x7f;
    gate_ = (bytes[13] & 1) != 0;
    // A plain record's gate is the song's, when a tracker ROM reads one.
    toggled_ = tracker_ && (counted ? (bytes[13] & 2) != 0 : gate_);
    played_ = gate_ || note_ != 0;
    transpose_ = static_cast<std::int8_t>(std::clamp(static_cast<int>(static_cast<std::int8_t>(bytes[14])), -24, 24));
    level_ = clampedLevel(bytes[15]);
    if (battery_) std::copy_n(bytes.begin() + 16, kSramSize, sram_.begin());
    std::copy_n(bytes.begin() + 16 + static_cast<std::ptrdiff_t>(kSramSize), kRamSize, ram_.begin());
    buttons_ = ram_[kRamButtons];
    if (tracker_) {
        booted_ = ram_[kRamBooted] != 0;
        if (counted) {
            framesRun_ = 0;
            for (std::size_t i = 0; i < 4; ++i) {
                framesRun_ |= static_cast<std::uint64_t>(bytes[kStateSize + i]) << (8 * i);
            }
        } else {
            framesRun_ = booted_ ? kTrackerBootFrames : 0;
        }
    }
    retune();
    mirror();
    return true;
}

std::unique_ptr<SystemBase> buildToneCore(SystemId id, const SystemBuildRequest& request, double sampleRate,
                                          rp_error* why) {
    const auto* config = static_cast<const ToneConfig*>(request.config);
    if (config == nullptr) {
        refuseBuild(why, "the fixture console was given no config");
        return nullptr;
    }
    if (request.rom.size() != kRomSize || !std::equal(kMagic.begin(), kMagic.end(), request.rom.begin())) {
        refuseBuild(why, "the ROM is not a fixture console ROM");
        return nullptr;
    }
    if (request.rom[5] != 1) {
        refuseBuild(why, "the fixture console reads version 1 ROMs only");
        return nullptr;
    }
    // The request's views are the node's: everything the core keeps is copied.
    std::vector<std::uint8_t> rom(request.rom.begin(), request.rom.end());
    auto core = std::make_unique<ToneSystem>(id, *config, std::move(rom), std::string(request.romName));
    if (request.maxBlockFrames != 0) core->reserveAudio(request.maxBlockFrames);
    core->onActivate(sampleRate);
    core->seed(std::vector<std::uint8_t>(request.sram.begin(), request.sram.end()),
               std::vector<std::uint8_t>(request.savestate.begin(), request.savestate.end()));
    core->enableStateSnapshot();
    std::fprintf(stderr, "[consolefix] built system %u\n", static_cast<unsigned>(id));
    // The speed knob the build took from its config: a harness that must see the knob reach the core reads this.
    std::fprintf(stderr, "[consolefix] pace %u\n", static_cast<unsigned>(core->pace()));
    return core;
}

}  // namespace rp::consolefix

namespace rp::host {

namespace {

namespace cf = rp::consolefix;

using namespace rp::host::knobs;  // Within, Label, valueOf and moved

struct TransposeRange {
    static constexpr int min = -24, max = 24;
};
using Transpose = rfl::Validator<int, Within<TransposeRange>>;

// The settings: the system and its resources, the live knobs (transpose, and the speed knob pace) and the
// construct-time field (layout), which rebuilds the node under a new id.
struct ToneSettings {
    std::uint64_t              system = 0;
    rp::resource_ref<"rom">    rom;
    rp::resource_ref<"sram">   sram;
    rp::resource_ref<"state">  state;
    std::optional<std::string> romName;
    std::optional<Transpose>   transpose;
    std::optional<knobs::Label<cf::Pace>> pace;  // the speed knob, live
    std::optional<knobs::Label<cf::Layout>> layout;
    std::optional<std::string> sdRoot;  // the folder the core reports as its emulated storage (construct-time)

    struct Key {
        std::uint64_t              system = 0;
        std::optional<std::string> romName;
        std::optional<int>         layout;  // a label compared by its ordinal
        std::optional<std::string> sdRoot;
        bool operator==(const Key&) const = default;
    };
    Key key() const {
        return {system, romName, layout ? std::optional<int>(static_cast<int>(layout->value())) : std::nullopt, sdRoot};
    }

    struct Applied {
        std::optional<Transpose>              transpose;
        std::optional<knobs::Label<cf::Pace>> pace;
    };
    Applied liveKnobs() const { return {transpose, pace}; }
};

using LevelParam = rp::int_param<"Level", rp::range{0, 200, 100}, "%">;
// The expansion volume a driven cart takes from its system (buildGraph gives the cart node the system's own knob), in
// n8wire/ExpansionVolume.hpp's range, restated since the fixture links no n8 package. The fixture has no expansion
// chip, so the core never reads it: the node declares it so a document carrying the knob plans, and the cart's twin
// (FixtureCart.cpp) is what a test reads.
using ExpansionVolumeParam = rp::int_param<"Expansion volume", rp::range{0, 200, 100}, "%">;

struct ToneNode : SystemNode<ToneNode, cf::ToneSystem, ToneSettings> {
    static constexpr const char* id = "rp.consolefix.tone";
    static constexpr const char* name = "Fixture console";
    static constexpr const char* category = "system";
    static constexpr SystemBuildFn kBuild = cf::buildToneCore;
    struct {
        rp::bytes_in  serialIn;
        rp::events_in midi;
        rp::bytes_in  bytes;
        rp::events_in buttons;
    } inputs;
    struct { rp::audio_out<rp::stereo> mix; } outputs;
    struct {
        GainParam            gain;
        LevelParam           level;
        ExpansionVolumeParam expansionVolume;
    } params;
    double levelApplied = kUnapplied;  // the level param's value the core has

    // The tap ports: the two voices, the mix reference and the five channels, mono, after the mix (outputs 1 to 8).
    static constexpr std::uint32_t kVoiceA = 1;
    static constexpr std::uint32_t kChannelA = 4;
    static constexpr std::uint32_t kPortCount = 8;

    static void adjust_layout(rp::graph::Layout& l, const Settings&) {
        using namespace rp::graph;
        for (const char* port : {"voice.a", "voice.b", "voice.ref", "channels.a", "channels.b", "channels.c",
                                 "channels.d", "channels.e"})
            l.ports.push_back({port, PortDir::Out, PortKind::Audio, ChannelSpec::fixed(1, "mono"), {}, false});
        l.exclusive.push_back({"voice.*", "channels.*"});
    }

    // The mix when it is wired, when no tap port is, or when the live mode is 0; otherwise the live mode's ports, each
    // mono stream's two lanes pointed at its one port buffer (the core writes only lane 2k).
    std::size_t lanes(const rp::Block& b, std::array<float*, 2 * kMaxOutputs>& out) const {
        bool tap = false;
        for (std::uint32_t o = kVoiceA; o <= kPortCount; ++o) tap = tap || connected[o];
        const std::uint32_t mode = core->exportMode();
        const std::uint32_t streams = mode == 1 ? 2 : mode == 2 ? 3 : mode == 3 ? 5 : 0;
        if (connected[0] || !tap || streams == 0) return mixLanes(b, out);
        const std::uint32_t first = mode == 3 ? kChannelA : kVoiceA;
        for (std::uint32_t k = 0; k < streams; ++k)
            out[2 * k] = out[2 * k + 1] = b.output(first + k).u.audio.channels[0];
        return 2 * streams;
    }

    static cf::ToneConfig config(const Settings& s) {
        cf::ToneConfig c;
        if (s.layout) c.layout = static_cast<std::uint32_t>(knobs::valueOf<cf::Layout>(*s.layout));
        if (s.transpose) c.transpose = s.transpose->value();
        if (s.pace) c.pace = static_cast<std::uint32_t>(knobs::valueOf<cf::Pace>(*s.pace));
        if (s.sdRoot) c.sdRoot = *s.sdRoot;
        return c;
    }

    void apply(const Settings& to, const Applied& from) noexcept {
        if (knobs::moved(to.transpose, from.transpose)) core->setTranspose(to.transpose->value());
        if (knobs::moved(to.pace, from.pace)) core->setPace(knobs::valueOf<cf::Pace>(*to.pace));
    }

    // The gain, then the level, value-guarded: whole percent, as the core takes it.
    void applyParams() noexcept {
        applyGain();
        const double latest = params.level.latest();
        if (latest != latest) return;
        const double percent = std::lround(std::clamp(latest, 0.0, 200.0));
        if (percent == levelApplied) return;
        core->setLevel(static_cast<int>(percent));
        levelApplied = percent;
    }
};

// No declaration of this leaves the translation unit: the package's only public name is the `extern "C"` entry its
// manifest names.
const rp_package* consolefixPackage() {
    static const rp_node_type* const kTypes[] = {rp::node_type<ToneNode>(), ringNodeType(), fixtureCartNodeType()};
    static const rp_package kPackage{RP_ABI_VERSION, R"({"id":"rp.consolefix","version":"1.0.0"})",
                                     static_cast<std::uint32_t>(std::size(kTypes)), kTypes};
    return &kPackage;
}

}  // namespace

}  // namespace rp::host

extern "C" const rp_package* rp_consolefix_package(void) { return rp::host::consolefixPackage(); }
