// The fixture console's debug target (ConsoleFixture.hpp's ToneDebug): a pretend CPU whose every payload is
// heap-sized, so a test that counts what crosses a pack's boundary has blocks to count. The registers, the program
// counter, the ROM reads, the single step and the core-bytes echo are the system's own (ConsoleFixture.cpp); this
// file is IDebugTarget's half.

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <string>

#include "ConsoleFixture.hpp"

namespace rp::consolefix {

namespace {

std::string hexAddress(std::uint32_t addr) {
    char text[16];
    std::snprintf(text, sizeof(text), "0x%x", static_cast<unsigned>(addr));
    return text;
}

}  // namespace

ToneDebug::ToneDebug(ToneSystem& owner) : owner_(owner) { hits_.reserve(kHitCapacity); }

std::optional<std::uint32_t> ToneDebug::labelStart(std::uint32_t addr) const {
    std::optional<std::uint32_t> start;
    for (const auto& label : labels_)
        if (label.first <= addr && (!start || label.first > *start)) start = label.first;
    return start;
}

std::string ToneDebug::nameAt(std::uint32_t addr) const {
    if (const auto start = labelStart(addr))
        for (const auto& label : labels_)
            if (label.first == *start) return label.second;
    return "fixture address " + hexAddress(addr);
}

// The block thread: a counter bump, a ring slot and an event slot, none of which allocates.
void ToneDebug::onBlock() {
    const std::uint32_t pc = owner_.pc_;
    ++blocks_;
    if (profiling_) ++counts_[pc % kRomSize];
    if (traceOn_) {
        trace_[traceHead_] = pc;
        traceHead_ = (traceHead_ + 1) % kTraceLines;
        traceSize_ = std::min(traceSize_ + 1, kTraceLines);
    }
    DebugEvent event;
    event.programCounter = pc;
    event.frame = blocks_;
    if (eventSize_ == kEventCapacity) {
        eventStart_ = (eventStart_ + 1) % kEventCapacity;
        --eventSize_;
    }
    events_[(eventStart_ + eventSize_) % kEventCapacity] = event;
    ++eventSize_;
}

void ToneDebug::beginProfile() {
    counts_.fill(0);
    profiling_ = true;
}

void ToneDebug::readProfileInto(Sink<ProfiledFunction> out) {
    // One row per label: the blocks counted at every address the label covers (an address no label precedes is its
    // own row).
    std::vector<ProfiledFunction> rows;
    for (std::uint32_t addr = 0; addr < kRomSize; ++addr) {
        if (counts_[addr] == 0) continue;
        const std::uint32_t start = labelStart(addr).value_or(addr);
        auto row = std::find_if(rows.begin(), rows.end(), [&](const ProfiledFunction& r) {
            return r.address == static_cast<std::int32_t>(start);
        });
        if (row == rows.end()) {
            ProfiledFunction fresh;
            fresh.address = static_cast<std::int32_t>(start);
            fresh.label = nameAt(start);
            fresh.minCycles = fresh.maxCycles = 1;
            row = rows.insert(rows.end(), std::move(fresh));
        }
        row->exclusiveCycles += counts_[addr];
        row->inclusiveCycles += counts_[addr];
        row->callCount += counts_[addr];
    }
    std::stable_sort(rows.begin(), rows.end(),
                     [](const ProfiledFunction& a, const ProfiledFunction& b) {
                         return a.exclusiveCycles > b.exclusiveCycles;
                     });
    for (const ProfiledFunction& row : rows) out(row);
}

// Lines of `<hex address> <name>`; a file that cannot be read fails, and a line that does not parse is skipped.
bool ToneDebug::loadLabels(std::string_view path) {
    std::ifstream in{std::string(path)};
    if (!in) return false;
    std::vector<std::pair<std::uint32_t, std::string>> loaded;
    std::string line;
    while (std::getline(in, line)) {
        const std::size_t space = line.find(' ');
        if (space == std::string::npos || space == 0 || space + 1 >= line.size()) continue;
        char* end = nullptr;
        const unsigned long addr = std::strtoul(line.c_str(), &end, 16);
        if (end != line.c_str() + space) continue;
        std::string name = line.substr(space + 1);
        while (!name.empty() && (name.back() == '\r' || name.back() == ' ')) name.pop_back();
        loaded.emplace_back(static_cast<std::uint32_t>(addr), std::move(name));
    }
    labels_ = std::move(loaded);
    return true;
}

std::optional<std::uint32_t> ToneDebug::symbolAddress(std::string_view name) {
    for (const auto& label : labels_)
        if (label.second == name) return label.first;
    return std::nullopt;
}

void ToneDebug::disassembleInto(std::uint32_t addr, std::uint32_t count, Sink<DisasmLine> out) {
    static constexpr char kDigits[] = "0123456789abcdef";
    for (std::uint32_t i = 0; i < count; ++i) {
        const std::uint32_t at = addr + i;
        const std::uint8_t byte = owner_.rom_[at % kRomSize];
        DisasmLine line;
        line.address = static_cast<std::int32_t>(at);
        line.text = "fixture op " + hexAddress(byte) + " at " + nameAt(at);
        line.bytes = std::string{kDigits[byte >> 4], kDigits[byte & 15]} + std::string(18, ' ');
        out(line);
    }
}

// Newest first.
void ToneDebug::readTraceInto(std::uint32_t count, Sink<TraceLine> out) {
    const std::size_t take = std::min<std::size_t>(count, traceSize_);
    for (std::size_t i = 0; i < take; ++i) {
        const std::uint32_t pc = trace_[(traceHead_ + kTraceLines - 1 - i) % kTraceLines];
        out(TraceLine{pc, "fixture trace line at " + nameAt(pc)});
    }
}

void ToneDebug::callStackInto(Sink<CallFrame> out) {
    out(CallFrame{static_cast<std::int32_t>(owner_.pc_), nameAt(owner_.pc_)});
}

void ToneDebug::expansionAudioStateInto(Sink<ExpansionAudioState> out) {
    // Voice A sounds the note and voice B an octave above it.
    ExpansionAudioChannel a;
    a.enabled = owner_.gate_;
    a.frequency = owner_.noteHz();
    ExpansionAudioChannel b = a;
    b.frequency = 2.0 * a.frequency;
    ExpansionAudioState state;
    state.chip = "consolefix two-voice tone generator";
    state.channels = {a, b};
    out(state);
}

void ToneDebug::ppuStateInto(Sink<PpuState> out) {
    PpuState ppu;
    ppu.frameCount = blocks_;
    ppu.paletteRam = rfl::Bytestring(std::vector<std::byte>(32, std::byte{0}));
    out(ppu);
}

void ToneDebug::setBreakpoints(std::span<const BreakpointSpec> bps) { breakpoints_.assign(bps.begin(), bps.end()); }

BreakInfo ToneDebug::stepOnce() {
    owner_.stepInstruction();
    return BreakInfo{false, owner_.pc_, -1};
}

BreakInfo ToneDebug::runUntilBreak(std::uint64_t maxCycles) {
    for (std::uint64_t cycle = 0; cycle < maxCycles; ++cycle) {
        const std::uint32_t pc = stepOnce().pc;
        for (std::size_t i = 0; i < breakpoints_.size(); ++i) {
            const BreakpointSpec& spec = breakpoints_[i];
            if (spec.type != "execute") continue;
            const std::uint32_t end = std::max(spec.start, spec.end);
            if (pc < spec.start || pc > end) continue;
            BreakHit hit;
            hit.breakpointId = static_cast<std::int32_t>(i);
            hit.pc = pc;
            hit.cpuCycle = cycle + 1;
            if (hits_.size() < kHitCapacity) hits_.push_back(hit);
            else ++hitOverflow_;
            return BreakInfo{true, pc, hit.breakpointId};
        }
    }
    return BreakInfo{false, owner_.pc_, -1};
}

std::uint32_t ToneDebug::drainBreakHitsInto(Sink<BreakHit> out) {
    for (const BreakHit& hit : hits_) out(hit);
    hits_.clear();
    return std::exchange(hitOverflow_, 0);
}

BreakInfo ToneDebug::step() {
    BreakInfo info = stepOnce();
    info.broke = true;
    return info;
}

void ToneDebug::drainEventsInto(Sink<DebugEvent> out) {
    for (std::size_t i = 0; i < eventSize_; ++i) out(events_[(eventStart_ + i) % kEventCapacity]);
    eventStart_ = 0;
    eventSize_ = 0;
}

}  // namespace rp::consolefix
