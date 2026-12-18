#include "host/engine/SnapshotRegistry.hpp"

#include <algorithm>
#include <cstdio>
#include <cstdint>
#include <cstring>

#include "system/SystemBase.hpp"
#include "system/MemoryType.hpp"   // rp::MemoryType::Sram

// Write [len:4 LE][payload] into a triple's next slot and publish it. `payload`/`len` must fit the
// triple (prefix + len <= triple size) — checked by the callers. Matches SystemBase's own layout.
void SnapshotRegistry::writeSized(MemorySnapshotTriple& triple, const std::uint8_t* payload, std::size_t len) {
    std::uint8_t* slot = triple.writeSlot();
    const std::uint32_t len32 = static_cast<std::uint32_t>(len);
    std::memcpy(slot, &len32, sizeof(len32));
    std::memcpy(slot + kStateLenPrefix, payload, len);
    triple.publish();
}

SnapshotRegistry::Slot* SnapshotRegistry::find(SystemId id) {
    for (auto& s : slots_)
        if (s.id.load(std::memory_order_acquire) == id) return &s;
    return nullptr;
}

SnapshotRegistry::Slot* SnapshotRegistry::findFree() {
    for (auto& s : slots_)
        if (s.id.load(std::memory_order_acquire) == 0) return &s;
    return nullptr;
}

// Drop a slot's owned frame triple, first moving nextFrameSeq_ past every version it handed out (the next even value
// above its current one), so the triple that replaces it for the same id continues the sequence.
void SnapshotRegistry::retireFrame(Slot& s) {
    if (s.frame) nextFrameSeq_ = std::max(nextFrameSeq_, (s.frame->version() | 1) + 1);
    s.frame.reset();
}

bool SnapshotRegistry::claim(SystemId id, SystemBase& sys) {
    Slot* s = findFree();
    if (!s) {
        std::fprintf(stderr, "[retroplug] snapshot registry full (%zu slots); construct dropped\n", kMaxSlots);
        return false;
    }

    // Reset the slot; it may be a reused free one.
    s->width = s->height = 0;
    retireFrame(*s);
    s->state.reset();
    s->sram.reset();
    s->sramFromCore = false;
    s->sampleAccum = 0;
    s->coreFrameVersion = 0;   // a reused slot: the new core's first published frame must be copied

    // Frame: sized from the core's framebuffer (absent → non-video system). Left UNpublished — the
    // core hasn't rendered yet, so getFrame reports published:false until publishSystem copies frame 1.
    if (FrameBufferTriple* fb = sys.framebuffer()) {
        s->width = fb->width();
        s->height = fb->height();
        s->frame = std::make_unique<FrameBufferTriple>(s->width, s->height, nextFrameSeq_);
    }

    // State + SRAM: seed from the live savestate so a read right after construct (no block yet)
    // returns real bytes. The slot is sized to the live snapshot triple's PAYLOAD CAPACITY (which
    // carries per-core headroom: a pack core's savestates can grow within a session, and a SameBoy model switch
    // resizes the core's state outright) plus the length prefix, so it is exactly the core's triple in
    // size and layout, [len:4 LE][savestate][tail], and the block thread's publish reads the core's
    // triple straight into it. `sys` must already have enableStateSnapshot()'d.
    const std::vector<std::uint8_t> savestate = sys.saveStateBytes();
    const std::size_t bootLen = savestate.size();
    const std::size_t cap     = sys.stateSnapshotCapacity();
    if (bootLen > 0 && cap >= bootLen && cap <= kMaxStateBytes) {
        s->state = std::make_unique<MemorySnapshotTriple>(kStateLenPrefix + cap);
        writeSized(*s->state, savestate.data(), bootLen);
    }

    // SRAM has two sources. SameBoy exposes its cart RAM as a region WITHIN the savestate, so slice it
    // out — cheap, no extra core read. Its OFFSET is model-dependent and is therefore not cached here;
    // only the SIZE is, because that comes from the cart header and no model changes it. A core whose savestate exposes no
    // SRAM region (a pack core's streamed format can leave stateRegions() empty) publishes its battery straight
    // from the live core via saveSramBytes() - sourced HERE on the control thread, then republished off the
    // live accessor every block (publishAll). A no-battery cart reports empty → no slot → readSram stays null.
    const auto& reg = sys.stateRegions()[static_cast<std::size_t>(rp::MemoryType::Sram)];
    if (reg.size > 0 && static_cast<std::size_t>(reg.offset) + reg.size <= bootLen) {
        s->sram = std::make_unique<MemorySnapshotTriple>(reg.size);
        std::memcpy(s->sram->writeSlot(), savestate.data() + reg.offset, reg.size);
        s->sram->publish();
    } else if (reg.size == 0) {
        const std::vector<std::uint8_t> sram = sys.saveSramBytes();
        if (!sram.empty() && sram.size() <= kMaxSramBytes) {
            s->sramFromCore = true;
            s->sram = std::make_unique<MemorySnapshotTriple>(sram.size());
            std::memcpy(s->sram->writeSlot(), sram.data(), sram.size());
            s->sram->publish();
        }
    }

    // WRAM (work RAM): seed from the live core's region so a read right after construct works. Published
    // EVERY block by publishSystem (unlike the coarse savestate/SRAM) so a runtime overlay sees per-frame
    // playback state. getMemory here is on the control thread before the handoff — safe, like
    // saveStateBytes above. The slot carries a length prefix + max-WRAM capacity (NOT sized to the live
    // region) so a live model switch that RESIZES the region — SameBoy DMG 8 KB ↔ CGB 32 KB — republishes
    // into the SAME slot every block instead of freezing it: buffers are only (re)allocated here on the
    // control thread, never on the block thread. A core without a Ram region / one over the cap → no
    // triple → readRam stays null.
    rp::MemoryAccessor ram = sys.getMemory(rp::MemoryType::Ram, rp::AccessType::Read);
    if (ram.valid() && ram.size() <= kMaxRamBytes) {
        s->ram = std::make_unique<MemorySnapshotTriple>(kRamLenPrefix + kMaxRamBytes);
        writeSized(*s->ram, ram.data(), ram.size());   // [len:4 LE][wram]
    }

    s->id.store(id, std::memory_order_release);   // publish the slot LAST — the block thread may now match it
    return true;
}

void SnapshotRegistry::publishSystem(SystemBase& system, std::uint32_t frames, double sampleRate) {
    const std::uint64_t interval = sampleRate > 0.0
        ? static_cast<std::uint64_t>(kStateIntervalSec * sampleRate)
        : 0;
    Slot* s = find(system.id());
    if (!s) return;   // e.g. a system built before this registry existed / pool was full

    // Frame: copy the core's latest published frame into the owned triple, only when the core has published a new
    // one since the last copy. The core's triple is written on this same thread, so its version is stable here; a
    // still screen (most blocks, for a tracker) costs no copy and leaves the owned version alone, which is what lets
    // the UI skip its own copy and redraw.
    if (s->frame) {
        if (FrameBufferTriple* fb = system.framebuffer()) {
            const std::uint64_t v = fb->version();
            if (v != 0 && v != s->coreFrameVersion) {
                const std::uint32_t px = s->width * s->height;
                if (fb->readInto(s->frame->writeSlot(), px)) {
                    s->frame->publish();
                    s->coreFrameVersion = v;
                }
            }
        }
    }

    // WRAM every block (cheap, ~KB): copy the live core's work RAM into the owned triple. The read
    // is safe here: publishSystem is the tail of processBlock on the block thread, which owns the core.
    // This is what makes a per-frame runtime overlay (e.g. LSDj playback position) possible, vs the
    // coarse savestate below. The slot carries a length prefix + headroom, so a live model switch that
    // RESIZES the region (SameBoy DMG 8 KB ↔ CGB 32 KB) republishes at its NEW size instead of freezing;
    // only a region that would overflow the capacity is skipped.
    publishRamFor(*s, system);

    // Core-sourced SRAM EVERY block, like WRAM, straight off the live accessor: a memcpy, no allocation. It
    // used to ride the coarse interval below, which left the battery up to 0.5 s behind work RAM: a cart that saved a
    // song cleared its unsaved flag (visible next block) while the battery still showed the old directory, so the host
    // read "an unsaved song in no slot" and lost track of it; a reset in that window carried the stale battery and
    // dropped the song outright. The two now publish together at the end of the same block, so they always describe
    // one moment. Safe here: the block thread owns the core, and SRAM size is fixed for a cart, so a mismatch skips.
    if (s->sram && s->sramFromCore) {
        rp::MemoryAccessor live = system.getMemory(rp::MemoryType::Sram, rp::AccessType::Read);
        if (live.valid() && live.size() == s->sram->size()) {
            std::memcpy(s->sram->writeSlot(), live.data(), live.size());
            s->sram->publish();
        }
    }

    // State (+ savestate-sliced SRAM) on the coarse interval: the core only republishes its savestate every ~0.5s,
    // so per-block copies would be redundant. Matches publishStateSnapshot's cadence.
    s->sampleAccum += frames;
    if (interval == 0 || s->sampleAccum < interval) return;
    s->sampleAccum = 0;

    // The core's latest published snapshot, read straight into this slot's next write slot: the two triples are the
    // same size and layout (claim), so the read is the one copy and the slot needs no scratch. Only this slot's own
    // memory is written, which a claim of another slot never touches. A read that fails (nothing published yet) leaves
    // the write slot unpublished, so readers keep the last blob.
    if (s->state) {
        std::uint8_t* blob = s->state->writeSlot();
        const std::size_t len = system.readStateSnapshot(blob, s->state->size());
        if (len > 0) {
            // SameBoy SRAM slice. The offset comes from the region table the core refreshed alongside
            // THIS blob, never from a claim-time cache: a model switch rebuilds the core, and an HLE-SGB
            // state carries a ~74 KB section ahead of the cart RAM, so a cached offset would slice the
            // wrong bytes and hand them to the TS auto-save mirror as the user's battery. The size is
            // compared for EQUALITY, not fit: this triple has no length prefix, so a changed size cannot
            // be represented and a partial write would publish half a battery. (It cannot change, as the
            // cart header fixes it, but the guard says so rather than relying on it silently.)
            const std::uint8_t* payload = blob + kStateLenPrefix;
            const auto& reg = system.stateRegions()[static_cast<std::size_t>(rp::MemoryType::Sram)];
            if (s->sram && !s->sramFromCore && reg.size == s->sram->size() &&
                static_cast<std::size_t>(reg.offset) + reg.size <= len) {
                std::memcpy(s->sram->writeSlot(), payload + reg.offset, reg.size);
                s->sram->publish();
            }
            s->state->publish();
        }
    }
}

void SnapshotRegistry::publishRamFor(Slot& s, SystemBase& system) {
    if (!s.ram) return;
    rp::MemoryAccessor ram = system.getMemory(rp::MemoryType::Ram, rp::AccessType::Read);
    if (ram.valid() && ram.size() + kRamLenPrefix <= s.ram->size())
        writeSized(*s.ram, ram.data(), ram.size());
}

void SnapshotRegistry::publishRam(SystemBase& system) {
    if (Slot* s = find(system.id())) publishRamFor(*s, system);
}

SnapshotRegistry::Frame SnapshotRegistry::readFrame(SystemId id) {
    return readFrameIfChanged(id, 0);
}

SnapshotRegistry::Frame SnapshotRegistry::readFrameIfChanged(SystemId id, std::uint64_t sinceVersion) {
    Frame out;
    Slot* s = find(id);
    if (!s || !s->frame) return out;   // unknown, or no framebuffer: width 0
    out.width = s->width;
    out.height = s->height;
    // The version is read BEFORE the copy: if a publish lands mid-copy the caller holds the older version and copies
    // again next time, never a stale frame reported as current.
    out.version = s->frame->version();
    if (sinceVersion != 0 && out.version == sinceVersion) {
        out.published = true;
        out.unchanged = true;
        return out;
    }
    const std::size_t px = static_cast<std::size_t>(s->width) * s->height;
    std::vector<std::uint32_t> tmp(px);
    out.published = s->frame->readInto(tmp.data(), static_cast<std::uint32_t>(px));
    if (!out.published) out.version = 0;   // no pixels, so no version a caller could store
    if (out.published) {
        const auto* p = reinterpret_cast<const std::uint8_t*>(tmp.data());
        out.data.assign(p, p + px * 4);
    }
    return out;
}

std::optional<std::vector<std::uint8_t>> SnapshotRegistry::readState(SystemId id) {
    Slot* s = find(id);
    if (!s || !s->state) return std::nullopt;
    const std::size_t slotSize = s->state->size();
    if (stateReadScratch_.size() < slotSize) stateReadScratch_.resize(slotSize);
    if (!s->state->readInto(stateReadScratch_.data(), slotSize)) return std::nullopt;
    std::uint32_t len = 0;
    std::memcpy(&len, stateReadScratch_.data(), sizeof(len));
    if (len == 0 || static_cast<std::size_t>(len) + kStateLenPrefix > slotSize) return std::nullopt;
    return std::vector<std::uint8_t>(stateReadScratch_.begin() + kStateLenPrefix,
                                     stateReadScratch_.begin() + kStateLenPrefix + len);
}

std::optional<std::vector<std::uint8_t>> SnapshotRegistry::readSram(SystemId id) {
    Slot* s = find(id);
    if (!s || !s->sram) return std::nullopt;
    std::vector<std::uint8_t> out;
    if (!s->sram->readInto(out)) return std::nullopt;
    return out;
}

std::optional<std::vector<std::uint8_t>> SnapshotRegistry::readRam(SystemId id) {
    Slot* s = find(id);
    if (!s || !s->ram) return std::nullopt;
    const std::size_t slotSize = s->ram->size();
    if (ramReadScratch_.size() < slotSize) ramReadScratch_.resize(slotSize);
    if (!s->ram->readInto(ramReadScratch_.data(), slotSize)) return std::nullopt;
    std::uint32_t len = 0;
    std::memcpy(&len, ramReadScratch_.data(), sizeof(len));
    if (len == 0 || static_cast<std::size_t>(len) + kRamLenPrefix > slotSize) return std::nullopt;
    return std::vector<std::uint8_t>(ramReadScratch_.begin() + kRamLenPrefix,
                                     ramReadScratch_.begin() + kRamLenPrefix + len);
}

std::size_t SnapshotRegistry::sramSize(SystemId id) {
    // The SRAM triple has no length prefix - it is sized to the cart's battery at claim, and a cart
    // cannot change its battery size - so the slot size IS the length.
    Slot* s = find(id);
    return s && s->sram ? s->sram->size() : 0;
}

void SnapshotRegistry::republishSram(SystemBase& sys) {
    Slot* s = find(sys.id());
    if (!s || !s->sram) return;
    if (s->sramFromCore) {
        rp::MemoryAccessor live = sys.getMemory(rp::MemoryType::Sram, rp::AccessType::Read);
        if (live.valid() && live.size() == s->sram->size()) {
            std::memcpy(s->sram->writeSlot(), live.data(), live.size());
            s->sram->publish();
        }
        return;
    }
    // Sliced from the savestate. Publish the live cart RAM now, so a read sees the write even with no
    // block to run (the inline flush while the audio thread is stopped). Then make the core capture a
    // FRESH savestate on its next block and that block's publishSystem slice it: left alone, the core's own
    // triple refreshes on a ~0.5 s cadence, and the next coarse publish would slice the PRE-write battery
    // straight back over this one. Half the range, so `+= frames` cannot wrap it below the interval.
    rp::MemoryAccessor live = sys.getMemory(rp::MemoryType::Sram, rp::AccessType::Read);
    if (live.valid() && live.size() == s->sram->size()) {
        std::memcpy(s->sram->writeSlot(), live.data(), live.size());
        s->sram->publish();
    }
    sys.rearmStateSnapshot();
    s->sampleAccum = UINT64_MAX / 2;
}

std::size_t SnapshotRegistry::ramSize(SystemId id) {
    // Same read + prefix decode as readRam, minus the copy out. Reads the published triple-buffer, so
    // it is safe while the audio thread runs.
    Slot* s = find(id);
    if (!s || !s->ram) return 0;
    const std::size_t slotSize = s->ram->size();
    if (ramReadScratch_.size() < slotSize) ramReadScratch_.resize(slotSize);
    if (!s->ram->readInto(ramReadScratch_.data(), slotSize)) return 0;
    std::uint32_t len = 0;
    std::memcpy(&len, ramReadScratch_.data(), sizeof(len));
    return static_cast<std::size_t>(len) + kRamLenPrefix > slotSize ? 0 : len;
}

void SnapshotRegistry::release(SystemId id) {
    if (id == 0) return;
    Slot* s = find(id);
    if (!s) return;
    // Clear the id FIRST so a stray block-thread scan can't match this slot, then free the buffers.
    // release only runs once the system is out of the running plan (audio no longer publishes to
    // it), so this can't race an in-flight publishSystem.
    s->id.store(0, std::memory_order_release);
    retireFrame(*s);
    s->state.reset();
    s->sram.reset();
    s->ram.reset();
    s->width = s->height = 0;
    s->sramFromCore = false;
    s->sampleAccum = 0;
}

std::size_t SnapshotRegistry::liveCount() const {
    std::size_t n = 0;
    for (const Slot& s : slots_)
        if (s.id.load(std::memory_order_acquire) != 0) ++n;
    return n;
}
