#include "system/sameboy/SameBoySystem.hpp"

#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string_view>

extern "C" {
#define GB_INTERNAL
#include <gb.h>
}

#include "system/sameboy/bootroms/agb_boot.h"
#include "system/sameboy/bootroms/cgb_boot.h"
#include "system/sameboy/bootroms/cgb0_boot.h"
#include "system/sameboy/bootroms/dmg_boot.h"
#include "system/sameboy/bootroms/mgb_boot.h"
#include "system/sameboy/bootroms/sgb_boot.h"
#include "system/sameboy/bootroms/sgb2_boot.h"
// RetroPlug's silent + flashless fast boot ROMs (cmake/bootroms/), one per model
// family. Selected by findBootRom when the system's fastBoot flag is set.
#include "system/sameboy/bootroms/agb_boot_fast.h"
#include "system/sameboy/bootroms/cgb_boot_fast.h"
#include "system/sameboy/bootroms/cgb0_boot_fast.h"
#include "system/sameboy/bootroms/dmg_boot_fast.h"
#include "system/sameboy/bootroms/mgb_boot_fast.h"
#include "system/sameboy/bootroms/sgb_boot_fast.h"
#include "system/sameboy/bootroms/sgb2_boot_fast.h"
#include "util/Determinism.hpp"
#include "util/Gain.hpp"

namespace {

GB_model_t toSameBoyModel(SameBoyModel model) {
    switch (model) {
        case SameBoyModel::DmgB:   return GB_MODEL_DMG_B;
        case SameBoyModel::Mgb:    return GB_MODEL_MGB;
        // Use the HLE (Super Famicom emulated) SGB models, NOT the *_NO_SFC
        // variants. The NO_SFC models assume an external SNES emulator reads the
        // GB screen buffer directly, so SameBoy never composites a frame into
        // gb->screen (our pixel output) — the screen stays blank. The HLE models
        // run SameBoy's own SGB command handling and render into gb->screen. We
        // force GB_BORDER_NEVER in onActivate so the output stays 160x144.
        case SameBoyModel::Sgb:    return GB_MODEL_SGB_NTSC;
        case SameBoyModel::SgbPal: return GB_MODEL_SGB_PAL;
        case SameBoyModel::Sgb2:   return GB_MODEL_SGB2;
        case SameBoyModel::Cgb0:   return GB_MODEL_CGB_0;
        case SameBoyModel::CgbA:   return GB_MODEL_CGB_A;
        case SameBoyModel::CgbB:   return GB_MODEL_CGB_B;
        case SameBoyModel::CgbC:   return GB_MODEL_CGB_C;
        case SameBoyModel::CgbD:   return GB_MODEL_CGB_D;
        case SameBoyModel::CgbE:   return GB_MODEL_CGB_E;
        case SameBoyModel::Agb:    return GB_MODEL_AGB;
        case SameBoyModel::Gbp:    return GB_MODEL_GBP;
        case SameBoyModel::Auto: // fallthrough
        default:                   return GB_MODEL_CGB_C;
    }
}

std::string_view findBootRom(GB_model_t model, bool fastBoot) {
    // `fastBoot` selects RetroPlug's silent + flashless fast boot ROM for every
    // model (no chime, no white flash, LCD left off until the game turns it on);
    // otherwise the stock SameBoy boot ROM runs.
    auto sv = [](const unsigned char* p, std::size_t n) {
        return std::string_view((const char*)p, n);
    };
    switch (model) {
        case GB_MODEL_DMG_B:   return fastBoot ? sv(dmg_boot_fast,  dmg_boot_fast_len)  : sv(dmg_boot,  dmg_boot_len);
        case GB_MODEL_MGB:     return fastBoot ? sv(mgb_boot_fast,  mgb_boot_fast_len)  : sv(mgb_boot,  mgb_boot_len);
        case GB_MODEL_SGB_NTSC:
        case GB_MODEL_SGB_PAL: return fastBoot ? sv(sgb_boot_fast,  sgb_boot_fast_len)  : sv(sgb_boot,  sgb_boot_len);
        case GB_MODEL_SGB2:    return fastBoot ? sv(sgb2_boot_fast, sgb2_boot_fast_len) : sv(sgb2_boot, sgb2_boot_len);
        case GB_MODEL_CGB_0:   return fastBoot ? sv(cgb0_boot_fast, cgb0_boot_fast_len) : sv(cgb0_boot, cgb0_boot_len);
        case GB_MODEL_AGB:
        case GB_MODEL_GBP:     return fastBoot ? sv(agb_boot_fast,  agb_boot_fast_len)  : sv(agb_boot,  agb_boot_len);
        default:
            // CGB-A/B/C/D/E share the stock CGB boot ROM.
            return fastBoot ? sv(cgb_boot_fast, cgb_boot_fast_len) : sv(cgb_boot, cgb_boot_len);
    }
}

inline SameBoySystem& self(GB_gameboy_t* gb) {
    return *static_cast<SameBoySystem*>(GB_get_user_data(gb));
}

// Pack RGB into LVGL-native XRGB8888 (memory order B,G,R,X with LV_COLOR_DEPTH=32).
// Old codebase produced RGBA; LVGL wants BGRA in memory.
uint32_t rgbEncode(GB_gameboy_t*, uint8_t r, uint8_t g, uint8_t b) {
    return (uint32_t(0xFFu) << 24)
         | (uint32_t(r)     << 16)
         | (uint32_t(g)     << 8)
         |  uint32_t(b);
}

void vblankHandler(GB_gameboy_t* gb, GB_vblank_type_t type) {
    if (type != GB_VBLANK_TYPE_NORMAL_FRAME) return;
    self(gb).onVblank();
}

void audioHandler(GB_gameboy_t* gb, GB_sample_t* sample) {
    self(gb).writeAudioSample(sample->left, sample->right);
}

// Per-channel tap. Fires immediately before audioHandler in the same render()
// tick (see the patch in deps/sameboy/Core/apu.c), so both capture at the same
// frame index. Unpacks the four GB_sample_t pairs into 8 interleaved int16 so
// the header need not see <apu.h>.
void channelAudioHandler(GB_gameboy_t* gb, const GB_sample_t* channels) {
    int16_t interleaved[8];
    for (int k = 0; k < 4; ++k) {
        interleaved[2 * k + 0] = channels[k].left;
        interleaved[2 * k + 1] = channels[k].right;
    }
    self(gb).writeChannelSamples(interleaved);
}

void loadBootRomHandler(GB_gameboy_t* gb, GB_boot_rom_t /*type*/) {
    auto& s = self(gb);
    GB_model_t model = toSameBoyModel(s.config_.model);
    std::string_view boot = findBootRom(model, s.config_.fastBoot);
    GB_load_boot_rom_from_buffer(gb, (const unsigned char*)boot.data(), boot.size());
}

// Serial-link bit ferrying. When this system has no peers the callbacks are
// effectively no-ops (return true => idle high). With peers, every received
// bit is broadcast to all peers and the next-bit-to-read comes from the first
// peer. The graph steps a linked group in lockstep (the executor's coupled
// group over rp.step/1), which is what pairs with these callbacks.
void serialStart(GB_gameboy_t* gb, bool bit_received) {
    SameBoySystem& s = self(gb);
    s.serialBitReceived(bit_received);
    // The SameBoy `bit_received` parameter is the bit this GB is SENDING
    // (the peer receives it). For standalone master-mode capture — where
    // no link peer exists to consume the bit — this is the outgoing bit
    // LSDJ is putting on the wire. Reading it in `serialEnd` instead would
    // be one-bit-off because by then SB has already shifted, so MSB(SB)
    // is the NEXT bit to send.
    if (s.linkPeers_.empty() && s.serialOutCaptureEnabled()) {
        s.captureSerialOutBit(bit_received);
    }
}
bool serialEnd(GB_gameboy_t* gb) {
    SameBoySystem& s = self(gb);
    if (s.linkPeers_.empty()) return s.nextSerialInBit();
    const bool ret = s.serialBitFromPeer();
    s.serialBroadcastBit();
    return ret;
}

bool writeMemoryHandler(GB_gameboy_t* gb, uint16_t addr, uint8_t data) {
    return self(gb).onMemoryWrite(addr, data);
}

uint8_t readMemoryHandler(GB_gameboy_t* gb, uint16_t addr, uint8_t data) {
    self(gb).onMemoryRead(addr, data);
    return data;
}

constexpr float s16ToF32(int16_t v) {
    return v < 0 ? float(v) / 32768.0f : float(v) / 32767.0f;
}

// RETROPLUG_IDLE_STATS=1 makes the block loop print the skip's counters every 500 blocks, so a device run (which is
// killed, so no destructor log would print) carries its own evidence. Read once.
bool idleStatsEnabled() {
    static const bool on = std::getenv("RETROPLUG_IDLE_STATS") != nullptr;
    return on;
}

} // namespace

namespace {

// Extra savestate capacity so a LIVE model switch never outgrows the snapshot slot.
//
// A model change rebuilds gb_ in place (setModel → restartEmulator) while the system
// keeps its id, so the slot allocated at construct has to serve every model the user can cycle to. It
// cannot be resized on the fly: the publish can run on the audio thread, and SnapshotRegistry sized its
// shadow slot from our capacity at claim.
//
// For a fixed cart, GB_get_save_state_size varies in exactly two terms (deps/sameboy/Core/save_state.c):
//   ram_size + vram_size  — 0x2000+0x2000 on DMG, 0x8000+0x4000 on CGB/AGB/GBP  (gb.c, GB_init)
//   the HLE-SGB section   — sizeof(GB_sgb_t) + a length word, on SGB models only
// Adding BOTH (rather than their max) is deliberate: it stays sufficient from ANY model to ANY other,
// and survives SameBoy ever shipping an SGB model with CGB-sized RAM. The 1 KB covers BESS's 'SGB '
// block, whose type is file-static in save_state.c and so cannot be sizeof'd from here.
//
// Cost: ~108 KB, carried by this triple and the registry's shadow (3 buffers each) — about 635 KB per
// SameBoy system. Paid to keep a model switch allocation-free on the audio thread.
constexpr std::size_t kModelSwitchHeadroom =
    (0x8000u + 0x4000u) - (0x2000u + 0x2000u)  // widest ram+vram delta (CGB over DMG)
    + sizeof(GB_sgb_t) + sizeof(std::uint32_t) // the HLE-SGB section + its length word
    + 1024u;                                   // BESS 'SGB ' block + slop
} // namespace

SameBoySystem::SameBoySystem(SystemId id,
                             SameBoyConfig config,
                             std::vector<std::uint8_t> romBytes)
    : SystemBase(id),
      config_(std::move(config)),
      rom_(std::move(romBytes)) {
    linkPeers_.reserve(8);
    gainSmoother_.setTimeConstant(0.020f); // 20 ms — matches master gain
    gainSmoother_.setTargetValue(dbToLin(config_.gainDb));
}

SameBoySystem::~SameBoySystem() {
    onDeactivate();
}

void SameBoySystem::onActivate(double sampleRate) {
    if (activated_) return;
    if (rom_.empty()) {
        std::fprintf(stderr, "[SameBoySystem] no ROM bytes; not activating\n");
        return;
    }

    sampleRate_ = sampleRate;
    // TODO: Investigate button spacing. Is it adding lag to keypresses? Is it needed?
    buttonSpacingSamples_ = static_cast<std::uint32_t>(sampleRate * 0.010); // 10 ms spacing
    audioFrameCount_ = 0;

    gainSmoother_.setSampleRate(static_cast<float>(sampleRate));
    gainSmoother_.setTargetValue(dbToLin(config_.gainDb));
    gainSmoother_.clearToTargetValue();

    // Allocate via the lib's GB_alloc, NOT `new GB_gameboy_t()`. The SameBoy
    // Core compiles gb.h as C (/std:c11) while this TU compiles it as C++
    // (/std:c++20); under the MSVC ABI (clang-cl) the GB_gameboy_t layout — and
    // therefore its sizeof — diverges between the two (measured 54216 C++ vs
    // 54208 C; same GB_SECTION padding noted in stateSnapshotRegions). `new`
    // sizes the struct to the C++ layout, but GB_init's `memset(gb, 0,
    // sizeof_C(*gb))` and every later lib write use the C sizeof. It is safe
    // today only because the C++ size is the LARGER of the two; if a future
    // GB_DISABLE_* flag or struct change flips that, `new` becomes an instant
    // heap overflow on Windows. GB_alloc sizes it with the lib's C sizeof
    // unconditionally — SameBoy's documented "provided allocators" contract
    // (gb.h). No-op on Linux, where the C and C++ layouts are identical.
    gb_ = GB_alloc();
    // Before GB_init, whose reset is what fills RAM from the generator. Process-global, like the switch, so it
    // is applied once: seeding 0 as well, because GB_random32() returns the seed itself (the SGB intro reads
    // it) even with the generator off.
    if (rp::deterministic()) {
        static const bool applied = (GB_random_seed(0), GB_random_set_enabled(false), true);
        (void)applied;
    }
    GB_init(gb_, toSameBoyModel(config_.model));
    GB_set_user_data(gb_, this);

    // The SGB models render through SameBoy's SGB compositor, which by default
    // draws the 256x224 Super Game Boy border. Force GB_BORDER_NEVER so the
    // output is the plain 160x144 GB screen — matching frames_ (a wider buffer
    // would overflow it). Scoped to the SGB models: only they composite a border,
    // and touching border_mode on the others is needless (their default already
    // yields 160x144) and perturbs the core's frame bookkeeping.
    if (GB_is_sgb(gb_)) {
        GB_set_border_mode(gb_, GB_BORDER_NEVER);
    }

    GB_set_sample_rate(gb_, static_cast<unsigned>(sampleRate));
    GB_set_pixels_output(gb_, frames_.writeSlot());

    GB_set_boot_rom_load_callback(gb_, loadBootRomHandler);
    GB_set_rgb_encode_callback(gb_, rgbEncode);
    GB_set_vblank_callback(gb_, vblankHandler);
    GB_apu_set_sample_callback(gb_, audioHandler);
    GB_apu_set_channel_sample_callback(gb_, channelAudioHandler);
    GB_set_serial_transfer_bit_start_callback(gb_, serialStart);
    GB_set_serial_transfer_bit_end_callback(gb_, serialEnd);

    applyDisplayConfig();  // colour correction / palette / light temperature / layer toggles
    applyHighpassMode();

    GB_load_rom_from_buffer(gb_, rom_.data(), rom_.size());

    // Cartridge battery RAM. Apply BEFORE savestate so that, when both are
    // present, the savestate's embedded SRAM wins (same convention the
    // legacy build's SameBoyHooks used).
    if (!config_.sram.empty()) {
        const int expected = GB_save_battery_size(gb_);
        if (expected > 0) {
            // SameBoy's load doesn't bounds-check the buffer it reads from.
            // Pad the slurped data to the expected size so a short .sav
            // can't make it read past the end. Truncate too-large.
            std::vector<std::uint8_t> sram = config_.sram;
            sram.resize(static_cast<std::size_t>(expected), 0);
            GB_load_battery_from_buffer(gb_, sram.data(), sram.size());
        }
    }

    if (!config_.savestate.empty()) {
        const auto& save = config_.savestate;
        if (GB_load_state_from_buffer(gb_, save.data(), save.size()) != 0) {
            std::fprintf(stderr, "[SameBoySystem] failed to load savestate\n");
        }
    }

    // Reset the serial shift-register state so a re-activation (e.g. a
    // model-change restart, which routes through onDeactivate→onActivate)
    // doesn't carry over half-shifted bytes. Serial-out capture's mode is set
    // separately, by the system node, via setSerialOutCapture.
    serialIn_.clear();
    serialBytes_.clear();
    serialBitsRemaining_ = 0;
    serialOutByte_ = 0;
    serialOutBits_ = 0;

    samplesElapsed_ = 0;
    apuLogging_ = false;
    apuWriteLog_.clear();
    idleReplayed_ = 0;
    idleLoopsAccepted_ = 0;
    idleLoopsRejected_ = 0;
    idleHeads_ = 0;
    idleSteps_ = 0;
    idleEntryMismatches_ = 0;
    idleReplacements_ = 0;
    idleBackOffs_ = 0;
    idleBackOffSkips_ = 0;
    idleHistoryClear();
    idleVerdictCount_ = 0;
    idleBackOffCount_ = 0;
    verifying_ = false;
    verifyWrote_ = false;
    verifyBadRead_ = false;
    verifyReadCount_ = 0;
    refreshMemoryCallbacks();

    // The per-block scratches exist before the first block, sized to the largest block this core will run: a block's
    // audio path may not allocate. A build for a plan is handed that plan's maximum in its request, which reserved it
    // before this ran; a build outside a plan keeps the default, and a host that grows its block later grows them
    // through reserveAudio before that block runs.
    sizePerBlockBuffers(blockFrames(kDefaultBlockFrames));

    activated_ = true;
}

void SameBoySystem::onDeactivate() {
    if (!activated_) return;
    if (gb_) {
        // Snapshot live state so the next onActivate (e.g. on Reaper's
        // transport-play or output-channel change) resumes from where
        // we left off instead of cold-rebooting from the original
        // .rplg savestate. Without this, hosts that toggle
        // deactivate/activate around transport edges (Reaper does)
        // visibly reset the GB on every play.
        const std::size_t saveSize = GB_get_save_state_size(gb_);
        if (saveSize > 0) {
            std::vector<std::uint8_t> save(saveSize);
            GB_save_state_to_buffer(gb_, save.data());
            config_.savestate = std::move(save);
        }
        const int sramSize = GB_save_battery_size(gb_);
        if (sramSize > 0) {
            std::vector<std::uint8_t> sram(static_cast<std::size_t>(sramSize));
            if (GB_save_battery_to_buffer(gb_, sram.data(), sram.size()) == 0) {
                config_.sram = std::move(sram);
            }
        }
        GB_free(gb_);       // tear down the lib's internal allocations
        GB_dealloc(gb_);    // free the struct itself (counterpart to GB_alloc)
        gb_ = nullptr;
    }
    activated_ = false;
}

void SameBoySystem::refreshMemoryCallbacks() {
    if (!gb_) return;
    GB_set_read_memory_callback(gb_, verifying_ ? readMemoryHandler : nullptr);
    GB_set_write_memory_callback(gb_, (apuLogging_ || verifying_) ? writeMemoryHandler : nullptr);
}

bool SameBoySystem::onMemoryWrite(std::uint16_t addr, std::uint8_t value) {
    if (apuLogging_ && addr >= 0xFF10 && addr <= 0xFF3F && apuWriteLog_.size() < apuWriteLog_.capacity())
        apuWriteLog_.push_back({addr, value, samplesElapsed_ + audioFrameCount_});
    if (verifying_) verifyWrote_ = true;
    return true;
}

void SameBoySystem::onMemoryRead(std::uint16_t addr, std::uint8_t value) {
    if (!verifying_) return;
    if (!idleReadAllowed(addr) || verifyReadCount_ >= kIdleMaxReads) {
        verifyBadRead_ = true;
        return;
    }
    verifyReads_[verifyReadCount_++] = {addr, value};
}

void SameBoySystem::beginApuWriteLog(std::size_t reserve) {
    apuWriteLog_.clear();
    apuWriteLog_.reserve(reserve);
    apuLogging_ = true;
    refreshMemoryCallbacks();
}

void SameBoySystem::endApuWriteLog() {
    apuLogging_ = false;
    refreshMemoryCallbacks();
}

void SameBoySystem::setIdleSkip(SameBoyIdleSkip mode) {
    if (config_.idleSkip == mode) return;
    config_.idleSkip = mode;
    idleHistoryClear();
    idleHeads_ = 0;
    idleEntryMismatches_ = 0;
    idleBackOffCount_ = 0;
}

SameBoySystem::IdleState SameBoySystem::idleState() const {
    const GB_registers_t* r = GB_get_registers(gb_);
    return {r->pc, r->af, r->bc, r->de, r->hl, r->sp, static_cast<std::uint16_t>(gb_->mbc_rom_bank)};
}

bool SameBoySystem::idleSame(const IdleState& a, const IdleState& b) {
    return a.pc == b.pc && a.af == b.af && a.bc == b.bc && a.de == b.de && a.hl == b.hl && a.sp == b.sp &&
           a.bank == b.bank;
}

void SameBoySystem::idleHistoryClear() {
    idleHistoryCount_ = 0;
    idleHistoryNext_ = 0;
    idleStateCount_.fill(0);
    idleQuietSteps_ = 0;
    idleStrideCount_ = 0;
}

std::uint16_t SameBoySystem::idleBucket(const IdleState& state) {
    const std::uint64_t a = std::uint64_t(state.pc) | std::uint64_t(state.af) << 16 | std::uint64_t(state.bc) << 32 |
                            std::uint64_t(state.de) << 48;
    const std::uint64_t b = std::uint64_t(state.hl) | std::uint64_t(state.sp) << 16 | std::uint64_t(state.bank) << 32;
    const std::uint64_t mixed = (a ^ (b * 0x9E3779B97F4A7C15ull)) * 0xC2B2AE3D27D4EB4Full;
    return static_cast<std::uint16_t>(mixed >> (64 - kIdleBucketBits));
}

bool SameBoySystem::idleSeen(const IdleState& state) const {
    if (idleStateCount_[idleBucket(state)] == 0) return false;
    for (std::size_t n = 0; n < idleHistoryCount_; ++n) {
        const std::size_t i = (idleHistoryNext_ + kIdleHistory - 1 - n) % kIdleHistory;
        const IdleState& seen = idleHistory_[i];
        if (seen.pc != state.pc) continue;
        if (idleSame(seen, state)) return true;
    }
    return false;
}

void SameBoySystem::idleRemember(const IdleState& state) {
    if (idleHistoryCount_ == kIdleHistory) --idleStateCount_[idleHistoryBucket_[idleHistoryNext_]];
    const std::uint16_t bucket = idleBucket(state);
    ++idleStateCount_[bucket];
    idleHistoryBucket_[idleHistoryNext_] = bucket;
    idleHistory_[idleHistoryNext_] = state;
    idleHistoryNext_ = (idleHistoryNext_ + 1) % kIdleHistory;
    if (idleHistoryCount_ < kIdleHistory) ++idleHistoryCount_;
}

bool SameBoySystem::idleReadAllowed(std::uint16_t addr) const {
    // ROM, WRAM (the echo at $E000-$FDFF included) and HRAM ($FF80-$FFFE). IO, VRAM, OAM, SRAM, the boot ROM and IE
    // are not safe: an IO read can latch or acknowledge a device, and a loop that reads one is not a wait loop.
    return addr < 0x8000 || (addr >= 0xC000 && addr <= 0xFDFF) || (addr >= 0xFF80 && addr <= 0xFFFE);
}

const SameBoySystem::IdleVerdict* SameBoySystem::idleVariantFor(const IdleState& state) {
    for (std::size_t i = 0; i < idleVerdictCount_; ++i) {
        IdleVerdict& verdict = idleVerdicts_[i];
        if (!idleSame(verdict.state, state)) continue;
        // A verdict's step cycles are in the units of the speed it was recorded at, and the skip refuses it at the
        // other: matching it here would stand in for a verification at the new speed and leave the head unskipped.
        if (verdict.doubleSpeed != (gb_->cgb_double_speed != 0)) continue;
        bool sameReads = true;
        for (std::uint8_t k = 0; k < verdict.readCount; ++k) {
            if (GB_safe_read_memory(gb_, verdict.reads[k].addr) != verdict.reads[k].value) {
                sameReads = false;
                break;
            }
        }
        if (sameReads) {
            // The recency stamp is what replacement reads: a matched variant is one the current context is still
            // using, an unmatched accepted one is a state the loop has moved past.
            verdict.stamp = idleSteps_;
            return &verdict;
        }
    }
    return nullptr;
}

std::size_t SameBoySystem::idleVariantsFor(std::uint16_t pc, std::uint16_t bank) const {
    std::size_t count = 0;
    for (std::size_t i = 0; i < idleVerdictCount_; ++i)
        if (idleVerdicts_[i].state.pc == pc && idleVerdicts_[i].state.bank == bank) ++count;
    return count;
}

bool SameBoySystem::idleBackingOff(std::uint16_t pc, std::uint16_t bank) {
    for (std::size_t i = 0; i < idleBackOffCount_; ++i) {
        IdleBackOff& entry = idleBackOffTable_[i];
        if (entry.pc != pc || entry.bank != bank) continue;
        entry.stamp = idleSteps_;
        if (entry.wait == 0) return false;
        --entry.wait;
        ++idleBackOffSkips_;
        return true;
    }
    return false;
}

void SameBoySystem::idleBackOff(std::uint16_t pc, std::uint16_t bank) {
    std::size_t slot = kIdleBackOffPcs;
    for (std::size_t i = 0; i < idleBackOffCount_; ++i) {
        if (idleBackOffTable_[i].pc == pc && idleBackOffTable_[i].bank == bank) {
            slot = i;
            break;
        }
    }
    if (slot == kIdleBackOffPcs) {
        if (idleBackOffCount_ < kIdleBackOffPcs) {
            slot = idleBackOffCount_++;
        } else {
            // The stalest entry makes way: a pc that has not produced a verdict or a visit in this long has stopped
            // being the one worth remembering, and the table is small enough that this scan is rare.
            slot = 0;
            for (std::size_t i = 1; i < kIdleBackOffPcs; ++i)
                if (idleBackOffTable_[i].stamp < idleBackOffTable_[slot].stamp) slot = i;
        }
        idleBackOffTable_[slot] = {};
    }
    IdleBackOff& entry = idleBackOffTable_[slot];
    entry.pc = pc;
    entry.bank = bank;
    entry.stamp = idleSteps_;
    entry.wait = 1u << entry.level;
    if (entry.level < kIdleBackOffMaxShift) ++entry.level;
    ++idleBackOffs_;
}

void SameBoySystem::idleBackOffEnd(std::uint16_t pc, std::uint16_t bank) {
    for (std::size_t i = 0; i < idleBackOffCount_; ++i) {
        if (idleBackOffTable_[i].pc != pc || idleBackOffTable_[i].bank != bank) continue;
        idleBackOffTable_[i] = idleBackOffTable_[--idleBackOffCount_];
        return;
    }
}

std::size_t SameBoySystem::idleVerdictSlot(std::uint16_t pc, std::uint16_t bank) {
    // Replacement, never permanent exhaustion: a pc at its per-pc cap gives up one of its own variants (a rejected one
    // first, else the least recently matched accepted one), and a full table makes room the same way across pcs. The
    // rule is one preference: a rejected verdict is worth less than any accepted one, and between two of a kind the
    // older stamp loses. A pc whose head keeps taking new states (LSDj's row counter in DE, or an LY value in A on the
    // exit path) therefore keeps re-verifying and keeping its skip, however long the song runs.
    std::size_t pcCount = 0, pcVictim = kIdleVerdicts;
    bool pcVictimAccepted = false;
    std::uint64_t pcVictimStamp = 0;
    std::size_t tableVictim = kIdleVerdicts;
    bool tableVictimAccepted = false;
    std::uint64_t tableVictimStamp = 0;
    for (std::size_t i = 0; i < idleVerdictCount_; ++i) {
        const IdleVerdict& verdict = idleVerdicts_[i];
        const bool mine = verdict.state.pc == pc && verdict.state.bank == bank;
        if (mine) ++pcCount;
        if (mine && (pcVictim == kIdleVerdicts || (pcVictimAccepted && !verdict.accepted) ||
                     (pcVictimAccepted == verdict.accepted && verdict.stamp < pcVictimStamp))) {
            pcVictim = i;
            pcVictimAccepted = verdict.accepted;
            pcVictimStamp = verdict.stamp;
        }
        if (tableVictim == kIdleVerdicts || (tableVictimAccepted && !verdict.accepted) ||
            (tableVictimAccepted == verdict.accepted && verdict.stamp < tableVictimStamp)) {
            tableVictim = i;
            tableVictimAccepted = verdict.accepted;
            tableVictimStamp = verdict.stamp;
        }
    }
    if (pcCount >= kIdleVariantsPerPc) return pcVictim;
    if (idleVerdictCount_ < kIdleVerdicts) return idleVerdictCount_;
    return tableVictim; // the table is full and this pc has no variant yet: a full table always has a victim
}

const SameBoySystem::IdleVerdict* SameBoySystem::verifyIdleLoop(const IdleState& start,
                                                                std::uint32_t framesNeeded) {
    if (!gb_) return nullptr;
    // Verification stops where the skip does. A queued serial byte the pump would deliver at its own offset must not
    // be applied up to 64 instructions late (LSDj's MIDI sync times on those bytes), so a verification that reaches
    // the target aborts with no verdict and the next visit tries again. A due button or serial byte makes the target
    // the current frame, so nothing is verified at all on that step.
    const std::uint32_t target = idleTarget(framesNeeded);
    verifying_ = true;
    verifyWrote_ = false;
    verifyBadRead_ = false;
    verifyReadCount_ = 0;
    refreshMemoryCallbacks();

    bool returned = false;
    bool interrupted = false;
    // The iteration's instruction boundaries, recorded as they are run so that an accepted verdict can replay them
    // exactly instead of advancing the clock in fixed chunks. `unrecordable` covers a loop that does not come back to
    // its head within kIdleMaxSteps instructions, a step whose cycle count cannot be replayed (see the units note
    // below), and a boundary the replay cannot be left standing on (see the interrupt note below); any of them means no
    // verdict is accepted for this visit.
    std::array<IdleStep, kIdleMaxSteps> steps{};
    std::uint8_t stepCount = 0;
    bool unrecordable = false;
    for (int i = 0; i < kIdleVerifyInstructions; ++i) {
        // Never run verification past the target: writeAudioSample would drop the extra samples, a click and a
        // permanent timing shift. Stopping here leaves no verdict, and the next visit tries again.
        if (audioFrameCount_ >= target) break;
        // A replayed step executes nothing, so `ime` would stay wherever the loop's own last `ei` or `di` left it and
        // an `ei`'s one-instruction delay would never run. That is exactly where GB_run's entry sample (sm83_cpu.c's
        // GB_cpu_run reads `ime` once, applying a pending `ime_toggle`, then dispatches) disagrees with hardware: `di`
        // takes effect at once, so a boundary after it must be taken with interrupts off, and an interrupt raised
        // there would otherwise be dispatched two instructions early. A halted CPU reads nothing and writes nothing, so
        // its boundary is refused too. This checks each boundary as the next instruction begins: the head's own one on
        // the first pass, and every recorded step's on the pass after it (a step that returns to the head lands on the
        // head, which the first pass checked).
        if (!gb_->ime || gb_->ime_toggle || gb_->halted) {
            unrecordable = true;
            break;
        }
        // A write made by an instruction the CPU entered with an interrupt already pending is the handler's, not the
        // loop's. That says nothing about the loop, so it caches no verdict.
        const bool pending = gb_->ime &&
            (gb_->interrupt_enable & gb_->io_registers[GB_IO_IF] & 0x1F) != 0;
        // GB_run returns the cycles it advanced in 8MHz ticks (Core/gb.c: cycles_since_run, which GB_advance_cycles
        // doubles in single speed and adds as-is in double speed). GB_idle_advance's argument is one CPU clock, which
        // is half of that in single speed and the same in double speed, so this conversion is what makes a replayed
        // step advance the hardware by exactly the cycles the instruction did. An SM83 instruction is at most six
        // M-cycles (a CALL), which is 48 ticks and therefore 24 units in single speed, and 24 ticks in double speed:
        // units is 1..24 in both, so the doubled bound below only refuses a step that is not one instruction. Single
        // speed only ever adds even numbers of ticks, so an odd count refuses the verdict too.
        const unsigned ticks = GB_run(gb_);
        const IdleState after = idleState();
        if (verifyWrote_ || verifyBadRead_) {
            interrupted = verifyWrote_ && pending;
            break;
        }
        returned = idleSame(after, start);
        const unsigned units = gb_->cgb_double_speed ? ticks : ticks / 2;
        if (stepCount >= kIdleMaxSteps || units == 0 || units > static_cast<unsigned>(2 * kIdleAdvanceCycles) ||
            (!gb_->cgb_double_speed && (ticks & 1) != 0)) {
            unrecordable = true;
            break;
        }
        steps[stepCount].state = after;
        steps[stepCount].cycles = static_cast<std::uint8_t>(units);
        ++stepCount;
        if (returned) break;
    }
    const bool outOfTarget = audioFrameCount_ >= target && !returned && !verifyWrote_ && !verifyBadRead_;
    verifying_ = false;
    refreshMemoryCallbacks();
    if (interrupted || outOfTarget) return nullptr;

    // A fresh verdict always lands: a pc at its per-pc cap replaces one of its own variants, and a full table evicts by
    // the same rule (rejected first, then the least recently matched accepted one). Replacement is what makes the cache
    // keep working over a long run instead of freezing once every pc has spent a fixed budget.
    const std::size_t slot = idleVerdictSlot(start.pc, start.bank);
    if (slot < idleVerdictCount_) ++idleReplacements_;

    IdleVerdict& verdict = idleVerdicts_[slot];
    if (slot == idleVerdictCount_) ++idleVerdictCount_;
    verdict = {};
    verdict.state = start;
    // Stamped with the step counter it lands at, so it is not every eviction's first victim until its first match
    // (a rejection is never matched, so its stamp never moves again and it ages out on its own).
    verdict.stamp = idleSteps_;
    // An accepted verdict must have read something. Every instruction fetches its opcode, so a completed iteration
    // with no read at all ran no instruction, which is what a halted CPU's GB_run is: accepting it would let the skip
    // swallow the instruction that resumes execution (the detector's own halted guard is the first line of defence).
    verdict.accepted = returned && !verifyWrote_ && !verifyBadRead_ && !unrecordable && verifyReadCount_ > 0;
    verdict.readCount = verifyReadCount_;
    verdict.doubleSpeed = gb_->cgb_double_speed != 0;
    verdict.stepCount = stepCount;
    std::copy(verifyReads_.begin(), verifyReads_.begin() + verifyReadCount_, verdict.reads.begin());
    std::copy(steps.begin(), steps.begin() + stepCount, verdict.steps.begin());
    if (verdict.accepted) {
        ++idleLoopsAccepted_;
        idleBackOffEnd(start.pc, start.bank);
    } else {
        ++idleLoopsRejected_;
        // A rejected verdict is cheap to lose (the eviction rule already prefers it) but it must not cost a
        // verification on every visit: the pc's next fresh attempts wait for 1, 2, 4 ... of its head visits, capped.
        idleBackOff(start.pc, start.bank);
    }
    return &verdict;
}

std::uint64_t SameBoySystem::idleOldestVerdictStamp() const {
    std::uint64_t oldest = 0;
    for (std::size_t i = 0; i < idleVerdictCount_; ++i)
        if (i == 0 || idleVerdicts_[i].stamp < oldest) oldest = idleVerdicts_[i].stamp;
    return oldest;
}

bool SameBoySystem::idleButtonDue() const {
    return !pendingButtons_.empty() && pendingButtons_.front().offset <= audioFrameCount_;
}

void SameBoySystem::idleAdvance(std::uint8_t cycles) {
    // A step is one instruction's cycles, which the core's assert allows in one call (it is at most 24); the split is
    // only here so no future caller can hand it more than it accepts.
    while (cycles > kIdleAdvanceCycles) {
        GB_idle_advance(gb_, kIdleAdvanceCycles);
        cycles = static_cast<std::uint8_t>(cycles - kIdleAdvanceCycles);
    }
    GB_idle_advance(gb_, cycles);
}

void SameBoySystem::idleRestore(const IdleState& state) {
    GB_registers_t* registers = GB_get_registers(gb_);
    registers->pc = state.pc;
    registers->af = state.af;
    registers->bc = state.bc;
    registers->de = state.de;
    registers->hl = state.hl;
    registers->sp = state.sp;
}

std::uint32_t SameBoySystem::idleTarget(std::uint32_t framesNeeded) const {
    std::uint32_t target = framesNeeded;
    // A queued button transition lands at its own sample, not at the block end. One the frame count has already
    // reached makes the target the current frame, so a skip skips nothing and a verification reaches no boundary it
    // may replay from: the caller falls through to the drains and the GB_run, which is what applies it. Stopping at the
    // block's end instead would leave that entry's offset behind the frame count with a skip that returned before the
    // drains ran, so a press queued at offset 0 would stay at 0 for every later block and never be applied at all.
    if (!pendingButtons_.empty()) {
        const std::uint32_t offset = pendingButtons_.front().offset;
        target = offset <= audioFrameCount_ ? audioFrameCount_ : std::min(target, offset);
    }
    // A serial byte the GB is ready to clock in is delivered by the pump at its offset. If one is already due, do not
    // skip at all: return the current frame so the caller falls through to the pump; otherwise stop at its offset.
    if (linkPeers_.empty() && !serialIn_.empty()) {
        const std::uint8_t sc = GB_safe_read_memory(gb_, 0xFF02);
        if ((sc & 0x80) && !(sc & 0x01)) {
            const std::uint32_t offset = serialIn_.front().offset;
            target = offset <= audioFrameCount_ ? audioFrameCount_ : std::min(target, offset);
        }
    }
    return target;
}

std::uint32_t SameBoySystem::idleSkipToTarget(const IdleVerdict& verdict, std::uint32_t framesNeeded) {
    const std::uint32_t target = idleTarget(framesNeeded);
    std::uint32_t ran = 0;
    // A verdict only replays at the clock rate its steps were measured in: the unit halves in single speed.
    if (verdict.stepCount == 0 || verdict.doubleSpeed != (gb_->cgb_double_speed != 0)) return 0;

    // The replay, one recorded instruction at a time, wrapping at the end of each iteration, so the CPU is never more
    // than one instruction away from where real execution would be. Where to stop is the whole of the exactness
    // question, and SameBoy's answer is at the instruction boundary this loop already stands on:
    //
    // Core/sm83_cpu.c's GB_cpu_run samples `interrupt_enable & io_registers[GB_IO_IF] & 0x1F` exactly once, at its
    // entry, along with `ime` (and it applies a pending `ime_toggle`, the EI delay, to that sample), and then runs one
    // whole instruction, whose final M-cycle is flushed by flush_pending_cycles at the end of the same call. A dispatch
    // therefore starts on the first cycle of a GB_cpu_run, which is a boundary after the previous instruction's last
    // cycle: it is never seen mid-instruction, and never one cycle early, because nothing re-reads IE/IF inside an
    // instruction. An IF bit raised anywhere within an instruction's cycles (the APU, the timer, the display, all
    // inside GB_advance_cycles) is consequently taken at the boundary after that instruction and not before. Advancing
    // a step's exact cycles and then testing IE/IF lands on exactly that boundary, so the restored state is where the
    // next GB_run dispatches from. The halted and stopped paths are the ones that dispatch off this scheme (they
    // sample again after their own partial advance), and GB_idle_can_skip excludes both, as it does `ime_toggle`.
    //
    // The remaining stops are the ones that are not about the CPU: the block's target, the front queued button or
    // serial byte (both folded into `target`), and any guard GB_idle_can_skip has started refusing (a DMA or a rewind
    // buffer appearing mid-loop, say). Each of them leaves the registers at the recorded boundary too, so an ordinary
    // GB_run continues from there.
    std::uint8_t step = 0;
    while (audioFrameCount_ < target && GB_idle_can_skip(gb_)) {
        const IdleStep& instruction = verdict.steps[step];
        idleAdvance(instruction.cycles);
        ++idleReplayed_;
        ++ran;
        if (audioFrameCount_ >= target || !GB_idle_can_skip(gb_)) {
            idleRestore(instruction.state);
            break;
        }
        if (++step == verdict.stepCount) step = 0;
    }
    return ran;
}

void SameBoySystem::onSampleRateChanged(double sampleRate) {
    sampleRate_ = sampleRate;
    buttonSpacingSamples_ = static_cast<std::uint32_t>(sampleRate * 0.010); // 10 ms
    gainSmoother_.setSampleRate(static_cast<float>(sampleRate));
    if (gb_) {
        GB_set_sample_rate(gb_, static_cast<unsigned>(sampleRate));
    }
}

void SameBoySystem::setGainDb(float dB, bool immediate) {
    config_.gainDb = dB;
    gainSmoother_.setTargetValue(dbToLin(dB));
    if (immediate) gainSmoother_.clearToTargetValue();
}

void SameBoySystem::serialBitReceived(bool bit) {
    bitToSend_ = bit;
}

bool SameBoySystem::serialBitFromPeer() const {
    if (linkPeers_.empty() || !linkPeers_.front()->gb_) return true;
    return GB_serial_get_data_bit(linkPeers_.front()->gb_);
}

void SameBoySystem::serialBroadcastBit() const {
    for (auto* peer : linkPeers_) {
        if (peer && peer->gb_) {
            GB_serial_set_data_bit(peer->gb_, bitToSend_);
        }
    }
}


void SameBoySystem::restartEmulator() {
    if (!gb_) return;
    const int sramSize = GB_save_battery_size(gb_);
    if (sramSize > 0) {
        std::vector<std::uint8_t> sram(static_cast<std::size_t>(sramSize));
        if (GB_save_battery_to_buffer(gb_, sram.data(), sram.size()) == 0) {
            config_.sram = std::move(sram);
        }
    }
    const double sr = sampleRate_;
    onDeactivate();
    // Discard the savestate onDeactivate just captured — a new GB
    // model can't restore a savestate from the old one.
    config_.savestate.clear();
    onActivate(sr);
    // The published blob + region table still describe the core we just destroyed, and the new model
    // resizes both. Re-arm so the next block republishes them together rather than leaving readState /
    // readSram (and the .sav mirror downstream) on the old core for up to half a second.
    rearmStateSnapshot();
}

std::vector<std::uint8_t> SameBoySystem::sramBytes() const {
    if (!gb_) return {};
    const int sramSize = GB_save_battery_size(const_cast<GB_gameboy_t*>(gb_));
    if (sramSize <= 0) return {};
    std::vector<std::uint8_t> out(static_cast<std::size_t>(sramSize));
    if (GB_save_battery_to_buffer(const_cast<GB_gameboy_t*>(gb_),
                                  out.data(), out.size()) != 0) {
        return {};
    }
    return out;
}


std::vector<std::uint8_t> SameBoySystem::stateBytes() const {
    if (!gb_) return {};
    const std::size_t size = GB_get_save_state_size(const_cast<GB_gameboy_t*>(gb_));
    if (size == 0) return {};
    std::vector<std::uint8_t> out(size);
    GB_save_state_to_buffer(const_cast<GB_gameboy_t*>(gb_), out.data());
    return out;
}

void SameBoySystem::saveSramInto(rp::ByteSink out) const {
    const std::vector<std::uint8_t> bytes = sramBytes();
    out(bytes.data(), bytes.size());
}

void SameBoySystem::saveStateInto(rp::ByteSink out) const {
    const std::vector<std::uint8_t> bytes = stateBytes();
    out(bytes.data(), bytes.size());
}

// -- Whole-savestate snapshot ------------------------------------------------

std::size_t SameBoySystem::stateSnapshotSize() const {
    // A CEILING, not the live size — see kModelSwitchHeadroom. The triple is allocated once from this
    // and never resized, so it must cover every model this system can be switched to at runtime.
    return gb_ ? GB_get_save_state_size(const_cast<GB_gameboy_t*>(gb_)) + kModelSwitchHeadroom : 0;
}

bool SameBoySystem::captureStateSnapshot(std::vector<std::uint8_t>& dst) {
    if (!gb_) return false;
    const std::size_t size = GB_get_save_state_size(gb_);
    if (size == 0) return false;
    dst.resize(size);                            // reused scratch — no alloc once warm
    GB_save_state_to_buffer(gb_, dst.data());
    return true;
}

// MBC-RAM (=SRAM), WRAM and VRAM sit as raw blobs at the tail of the no-BESS
// region of the savestate, in that order. Their offsets are therefore valid
// against a full (BESS) savestate too, since BESS data is appended after them.
//
// MODEL-DEPENDENT, and re-read on every publish rather than cached: WRAM/VRAM sizes differ between DMG
// and CGB, and an HLE-SGB state inserts a ~74 KB section ahead of all three. Note the SRAM offset alone
// survives a DMG<->CGB switch unchanged — it is computed by subtracting vram+ram+mbc from a total that
// contains them, so those terms cancel — but it does move across an SGB boundary. Must stay cheap and
// allocation-free; it runs at the publish cadence on the block thread.
// Ported from the legacy build's SectionOffsetCollector.
SystemBase::StateRegionTable SameBoySystem::stateSnapshotRegions() const {
    StateRegionTable t{};
    if (!gb_) return t;
    auto* gb = const_cast<GB_gameboy_t*>(gb_);
    // Region sizes come from the public GB_get_direct_access, NOT raw gb->*_size
    // fields. SameBoySystem.cpp compiles gb.h as C++ while the SameBoy Core lib
    // compiles it as C; under the MSVC ABI (clang-cl) the GB_gameboy_t layout
    // diverges past the timing/APU sections, so gb->vram_size read garbage here
    // (it tested as 0, shifting the SRAM offset by a VRAM bank). The accessor is
    // computed inside the lib against the correct C layout, so it's robust.
    // (gb->io_registers lives before the divergence, so the synthetic-clock path
    // that reads it directly is unaffected.)
    auto regionSize = [&](GB_direct_access_t a) -> std::size_t {
        size_t sz = 0; uint16_t bank = 0;
        GB_get_direct_access(gb, a, &sz, &bank);
        return sz;
    };
    const std::size_t vramSize = regionSize(GB_DIRECT_ACCESS_VRAM);
    const std::size_t ramSize  = regionSize(GB_DIRECT_ACCESS_RAM);
    const std::size_t mbcSize  = regionSize(GB_DIRECT_ACCESS_CART_RAM);

    std::size_t off = GB_get_save_state_size_no_bess(gb);
    off -= vramSize;
    t[static_cast<std::size_t>(rp::MemoryType::Vram)] =
        { static_cast<std::uint32_t>(off), static_cast<std::uint32_t>(vramSize) };
    off -= ramSize;
    t[static_cast<std::size_t>(rp::MemoryType::Ram)] =
        { static_cast<std::uint32_t>(off), static_cast<std::uint32_t>(ramSize) };
    off -= mbcSize;
    t[static_cast<std::size_t>(rp::MemoryType::Sram)] =
        { static_cast<std::uint32_t>(off), static_cast<std::uint32_t>(mbcSize) };
    return t;
}



void SameBoySystem::captureSerialOutBit(bool bit) {
    // MSB-first to match nextSerialInBit / standard GB serial shift order.
    serialOutByte_ = static_cast<std::uint8_t>(
        (serialOutByte_ << 1) | (bit ? 1u : 0u));
    if (++serialOutBits_ < 8) return;

    const std::uint8_t completed = serialOutByte_;
    serialOutByte_ = 0;
    serialOutBits_ = 0;
    serialOutLog_.emplace_back(audioFrameCount_, completed);
}

bool SameBoySystem::nextSerialInBit() {
    if (serialBitsRemaining_ == 0) {
        // At a byte boundary: only begin shifting the front byte once its
        // scheduled offset is reached. Idle-high until then (and when empty).
        // Once a byte has started, finish it — never abandon mid-shift.
        if (serialIn_.empty() || serialIn_.front().offset > audioFrameCount_) {
            return true; // idle high
        }
        serialBitsRemaining_ = 8;
    }

    const std::uint8_t byte = serialBytes_.front();
    const int bitIndex = serialBitsRemaining_ - 1; // MSB-first: 7..0
    const bool bit = ((byte >> bitIndex) & 1u) != 0;

    --serialBitsRemaining_;
    if (serialBitsRemaining_ == 0) {
        popSerialByte();
    }
    return bit;
}

// Take the front byte of the serial queue: its run loses one, and the run goes when its last byte has gone. The ring's
// head is always the front run's first byte, since both are consumed front-first only.
void SameBoySystem::popSerialByte() {
    serialBytes_.pop();
    if (--serialIn_.front().count == 0) serialIn_.pop();
}

void SameBoySystem::setModel(SameBoyModel model) {
    if (config_.model == model) return;
    config_.model = model;
    // Rebuilds gb_, clearing the savestate (a new model cannot restore an old one) and re-arming the state snapshot
    // onto the new model. linkPeers_ hold the systems, which survive the restart, so the cable needs no rewiring.
    restartEmulator();
}

void SameBoySystem::setHighpass(SameBoyHighpass highpass) {
    if (config_.highpass == highpass) return;
    config_.highpass = highpass;
    applyHighpassMode();  // live: the filter samples its mode every audio frame
}

void SameBoySystem::setColorCorrection(SameBoyColorCorrection mode) {
    if (config_.colorCorrection == mode) return;
    config_.colorCorrection = mode;
    applyDisplayConfig();
}

void SameBoySystem::setDmgPalette(SameBoyDmgPalette palette) {
    if (config_.dmgPalette == palette) return;
    config_.dmgPalette = palette;
    applyDisplayConfig();
}

void SameBoySystem::setLightTemperature(double temperature) {
    if (config_.lightTemperature == temperature) return;
    config_.lightTemperature = temperature;
    applyDisplayConfig();
}

// TODO: Remove references to old code in comments

void SameBoySystem::applyHighpassMode() {
    if (!gb_) return;
    GB_highpass_mode_t mode = GB_HIGHPASS_ACCURATE;
    switch (config_.highpass) {
        case SameBoyHighpass::Off:            mode = GB_HIGHPASS_OFF;             break;
        case SameBoyHighpass::Accurate:       mode = GB_HIGHPASS_ACCURATE;        break;
        case SameBoyHighpass::RemoveDcOffset: mode = GB_HIGHPASS_REMOVE_DC_OFFSET; break;
    }
    GB_set_highpass_filter_mode(gb_, mode);
}

// The whole display group in one pass. Called at boot (onActivate, after GB_init) and again whenever
// any one of the knobs moves — they're cheap setters, and re-applying an unchanged one is a no-op in
// the core, so there's no value in a per-field entry point. All take effect on the NEXT rendered
// frame; none needs a restart.
//
// Correction and palette are mutually exclusive: the core gates both on GB_is_cgb (model >=
// GB_MODEL_CGB_0), correction one way and the DMG palette the other, so whichever doesn't match the
// running model sits unused. We push both regardless and let the core decide.
void SameBoySystem::applyDisplayConfig() {
    if (!gb_) return;

    // The enum is ordinal-identical to GB_color_correction_mode_t, so this is a straight cast. Clamped
    // rather than trusted: the value crosses from TS, and an out-of-range mode would index the core's
    // internal tables. ModernAccurate is the highest defined mode.
    auto cc = static_cast<std::uint32_t>(config_.colorCorrection);
    if (cc > static_cast<std::uint32_t>(SameBoyColorCorrection::ModernAccurate))
        cc = static_cast<std::uint32_t>(SameBoyColorCorrection::Disabled);
    GB_set_color_correction_mode(gb_, static_cast<GB_color_correction_mode_t>(cc));

    // The core keeps the POINTER, not a copy (display.c: gb->dmg_palette = palette), so these must be
    // the core's own statics — never a local or a member that could outlive/move.
    const GB_palette_t* palette = &GB_PALETTE_GREY;
    switch (config_.dmgPalette) {
        case SameBoyDmgPalette::Grey: palette = &GB_PALETTE_GREY; break;
        case SameBoyDmgPalette::Dmg:  palette = &GB_PALETTE_DMG;  break;
        case SameBoyDmgPalette::Mgb:  palette = &GB_PALETTE_MGB;  break;
        case SameBoyDmgPalette::Gbl:  palette = &GB_PALETTE_GBL;  break;
    }
    GB_set_palette(gb_, palette);

    // SameBoy's own frontends bound this to [-1, 1] (SDL/main.c maps a 0..20 slider through
    // (v - 10) / 10). Outside that, temperature_tint's sqrt(0.75 - t) goes imaginary.
    double temp = config_.lightTemperature;
    if (!(temp >= -1.0)) temp = -1.0;  // NaN-safe: an unordered compare falls to the clamp
    if (temp > 1.0) temp = 1.0;
    GB_set_light_temperature(gb_, temp);

    // Both layers always render. These are SameBoy debug hooks with no UI behind them; setting them
    // explicitly (rather than trusting GB_init's zeroing) is the behaviour this code has always had.
    GB_set_background_rendering_disabled(gb_, false);
    GB_set_object_rendering_disabled(gb_, false);
}

void SameBoySystem::pressButton(std::uint8_t button, bool down) {
    // A byte the console has no button for drives nothing: SameBoy checks a key's index with an assert alone
    // (Core/joypad.c), so one of 8 or more would write past the pad's own arrays in a release build. It is still a
    // press this core took, as a console pack's core answers for a byte outside its table, so it takes no slot, adds no
    // spacing and drives no bit.
    if (button >= static_cast<std::uint8_t>(GameboyButton::Count)) {
        ++pressesAccepted_;
        return;
    }
    // Append to the back of the queue, advancing the offset by buttonSpacing
    // from the previous entry. This stops a press+release pair sent in the
    // same UI tick from collapsing onto a single sample (which the joypad
    // debouncer would simply miss). Mirrors the old SameBoyUtil::processButtons
    // logic in the legacy build's SameBoyUtil.
    //
    // An edge is either the release of a button still held, which needs one free slot so a held button always comes
    // back up, or anything else (a press, or a release of one already up), which needs more than the console's eight:
    // the reserve above them stays for releases (queuedDown_'s comment in the header). An edge the reserve refuses is
    // counted, so inputDropped() still says how many this core did not take.
    const std::uint8_t bit = static_cast<std::uint8_t>(1u << button);
    const bool heldRelease = !down && (queuedDown_ & bit) != 0;
    const std::size_t need = heldRelease ? 1 : static_cast<std::size_t>(GameboyButton::Count) + 1;
    if (pendingButtons_.capacity() - pendingButtons_.size() < need) {
        ++pressesRefused_;
        return;
    }
    std::uint32_t offset = 0;
    if (!pendingButtons_.empty())
        offset = pendingButtons_.back().offset + buttonSpacingSamples_;
    // The room above is the push's (it compacts a consumed prefix rather than refusing), so this cannot be what
    // refuses an edge; a queue that did refuse one would still be counted, by the queue's own dropped().
    if (!pendingButtons_.push(PendingButton{offset, static_cast<GameboyButton>(button), down})) return;
    if (down) queuedDown_ |= bit;
    else queuedDown_ = static_cast<std::uint8_t>(queuedDown_ & ~bit);
    ++pressesAccepted_;
}

bool SameBoySystem::peekPendingPress(std::uint8_t button, bool& down) const {
    // The queue is applied in order, so the entry that stands for `button` is the last one naming it: a pass over the
    // live entries, oldest first, leaves that one's value behind.
    bool held = false;
    for (const PendingButton& pending : pendingButtons_) {
        if (static_cast<std::uint8_t>(pending.button) != button) continue;
        down = pending.down;
        held = true;
    }
    return held;
}

void SameBoySystem::armRewindForTest(double seconds) {
    // Nothing to arm before activation: the core is built in onActivate, and a test arms the buffer after it.
    if (gb_ == nullptr) return;
    GB_set_rewind_length(gb_, seconds);
}

void SameBoySystem::channelLayoutInto(rp::Sink<ChannelStream> out) const {
    // GB_channel_t order: GB_SQUARE_1, GB_SQUARE_2, GB_WAVE, GB_NOISE.
    for (const ChannelStream& s : {ChannelStream{"Pulse 1", true}, ChannelStream{"Pulse 2", true},
                                   ChannelStream{"Wave", true}, ChannelStream{"Noise", true}})
        out(s);
}

void SameBoySystem::writeChannelSamples(const int16_t* samples) {
    // Same frame index as the mixed sample (this fires just before audioHandler,
    // which owns the audioFrameCount_ increment). Bounds mirror writeAudioSample.
    const std::size_t writeIdx = static_cast<std::size_t>(audioFrameCount_) * 2;
    for (std::size_t k = 0; k < kAudioChannelCount; ++k) {
        std::vector<float>& acc = chanAccum_[k];
        if (writeIdx + 1 < acc.size()) {
            acc[writeIdx + 0] = s16ToF32(samples[2 * k + 0]);
            acc[writeIdx + 1] = s16ToF32(samples[2 * k + 1]);
        }
    }
}

void SameBoySystem::writeAudioSample(int16_t left, int16_t right) {
    const std::size_t writeIdx = static_cast<std::size_t>(audioFrameCount_) * 2;
    if (writeIdx + 1 < stereoAccum_.size()) {
        stereoAccum_[writeIdx + 0] = s16ToF32(left);
        stereoAccum_[writeIdx + 1] = s16ToF32(right);
    }
    // Overproduction beyond the block size is silently discarded (matches the
    // behaviour in the legacy build's SameBoyUtil; ≤1 sample/block click).
    ++audioFrameCount_;

    // MI.OUT serial-OUT capture - and yes, this belongs in the per-sample APU callback. LSDJ in
    // MI.OUT (Arduinoboy master-out) mode sets SC=0x80 (transfer enable + EXTERNAL clock) and shifts a byte
    // OUT one bit at a time, waiting for a master to clock it. We play that master here: read the
    // outgoing bit from SB.bit7 BEFORE the shift, then clock it via GB_serial_set_data_bit (feeding
    // back the 0 the master drives on SIN). It can't move to SameBoy's serial bit callbacks - those fire only as
    // internal-clock master (SC=0x81) and are dormant in external-clock mode - and it can't be batched:
    // the OUT bit must be sampled full-duplex as the GB shifts it during GB_run, which only the
    // per-sample hook sees. Serial IN (mGB / LSDJ KEYBD scancodes) is delivered separately, per byte,
    // by the slave pump in stepIfBelowTarget. Bypassed when a link peer exists (the cable owns that).
    // Drive only: master sync listens, since clocking a stopped LSDj master's wait for another master
    // makes it a slave that ignores START (SerialOutCapture).
    if (linkPeers_.empty() && serialOutCapture_ == SerialOutCapture::Drive && gb_) {
        const auto sc = gb_->io_registers[GB_IO_SC];
        if ((sc & 0x81) == 0x80) {
            const bool outBit = (gb_->io_registers[GB_IO_SB] & 0x80) != 0;
            captureSerialOutBit(outBit);
            // The Arduinoboy drives SIN low throughout (Mode_LSDJ_Midiout.ino's getIncommingSlaveByte clocks with
            // GB_SET(clock, 0, 0)), so every bit the Game Boy shifts in is 0 and SB reads $00 once a byte is out.
            // LSDj's serial interrupt re-arms the port (SC = $80, $363C) after every transfer, whether or not it has
            // a byte to send, so this clocks bits the CPU never wrote: they are what it shifted in, 0s, which the
            // decoder's start-bit framing reads as idle. Fed 1s, each of them would read as a start bit and take the
            // next 7 real bits as its payload, re-framing the stream across wire bytes (by an amount that depends on
            // the host rate): a NoteOn's value lost or turned into another note.
            GB_serial_set_data_bit(gb_, false);
        }
    }
}

void SameBoySystem::onVblank() {
    // SameBoy just finished writing the current write slot; rotate to the next
    // and re-point its pixel output target.
    frames_.publish();
    if (gb_) {
        GB_set_pixels_output(gb_, frames_.writeSlot());
    }
}

void SameBoySystem::prepareForBlock(const AudioBlockInfo& info) {
    if (!activated_ || !gb_) return;

    const std::uint32_t frames = info.frames;
    if (stereoAccum_.size() < std::size_t(frames) * 2 + 2) {
        // Pre-size with a little headroom for the ≤1-sample overproduction.
        stereoAccum_.assign(std::size_t(frames) * 2 + 16, 0.0f);
    } else {
        std::fill_n(stereoAccum_.data(), std::size_t(frames) * 2, 0.0f);
    }

    // Same sizing/zeroing for the per-channel accumulators (the tap fills them
    // every block regardless of routing; finishBlock decides whether to emit them).
    for (std::vector<float>& acc : chanAccum_) {
        if (acc.size() < std::size_t(frames) * 2 + 2) {
            acc.assign(std::size_t(frames) * 2 + 16, 0.0f);
        } else {
            std::fill_n(acc.data(), std::size_t(frames) * 2, 0.0f);
        }
    }

    audioFrameCount_ = 0;
    serialOutLog_.clear();
}

void SameBoySystem::reserveAudio(std::uint32_t maxBlockFrames) {
    // Size from the larger of this request and what the core already has, and record the request only once the size
    // has landed: a sizing that throws leaves the recorded maximum as it was, so a re-activation's rollback at the
    // old size does not retry it.
    sizePerBlockBuffers(std::max(maxBlockFrames, blockFrames(0)));
    SystemBase::reserveAudio(maxBlockFrames);
}

// The two scratch sets prepareForBlock zeroes, each one block of the largest block this core will run, plus the
// headroom writeAudioSample leaves for the at most one sample a block can overproduce. Sized at activation and on a
// larger reserve, never in a block. Growth only, so a later smaller reserve keeps the memory (as prepareForBlock's
// own lazily-grown sizing did).
void SameBoySystem::sizePerBlockBuffers(std::uint32_t frames) {
    const std::size_t want = std::size_t(frames) * 2 + 16;
    if (stereoAccum_.size() < want) stereoAccum_.assign(want, 0.0f);
    for (std::vector<float>& acc : chanAccum_)
        if (acc.size() < want) acc.assign(want, 0.0f);
}

bool SameBoySystem::stepIfBelowTarget(std::uint32_t framesNeeded) {
    if (!activated_ || !gb_) return false;
    if (audioFrameCount_ >= framesNeeded) return false;
    ++idleSteps_;

    // Inactive until the boot ROM has finished: its own wait loops are not the ROM's, skipping through them gains
    // nothing, and they read IO anyway. Keeping the detector off until the flag is set also means a test's verdict
    // counts come only from the ROM's own loops. A halted or stopped CPU is out too: GB_run on one reads nothing,
    // writes nothing and changes no register (Core/sm83_cpu.c's GB_cpu_run returns after advancing cycles), so the
    // ring would fill with that one state and a verification from it would complete with no read at all. Such a
    // verdict matches every later visit for free, and the skip would then run from the resume pc to the next
    // interrupt forever: a `halt` loop that waits on a flag would never read the flag again. The halt bug is out for
    // the same reason, the pc no longer saying where execution resumes.
    // A button transition the frame count has already reached is not detected or verified through either: the drains
    // below apply it and this step runs an ordinary GB_run, so it lands at its own offset. A verification can spend up
    // to 64 instructions ahead of it otherwise. A linked Game Boy is out as well: its coupled group steps its members
    // round-robin, one GB_run each, so a verification's up-to-64 GB_run calls in a single step would break that
    // interleave and the serial bits ferried between the members mid-block. The knob is first in this chain, so a step
    // with it Off costs the one compare and nothing else; a quiet core's unsampled step costs a counter beside it. The
    // quiet count starts once the boot ROM has finished, so a cart's first loops are looked for on every step.
    if (config_.idleSkip == SameBoyIdleSkip::On && gb_->boot_rom_finished && idleSampleStep() && !gb_->halted &&
        !gb_->stopped && !gb_->halt_bug && linkPeers_.empty() && !idleButtonDue()) {
        IdleState state = idleState();
        if (idleSeen(state)) {
            ++idleHeads_;
            // A cached variant is looked up first: an accepted one among them still matches its registers and every
            // recorded read, so it still decides the visit and still skips. A loop that mixes one pure variant with
            // rejected ones (an LY-polling exit path re-entering the same head) keeps the pure one, because a match is
            // what refreshes a variant's recency stamp and the rejected ones are never matched: replacement spends
            // them first.
            const IdleVerdict* verdict = idleVariantFor(state);
            // A pc that has a cached variant but matches none took a different path: a register or a recorded read byte
            // changed (an interrupt toggled a flag, say, or a row counter advanced), so the loop must be verified
            // again, not skipped. A pc in a back-off pays only these compares instead: poll-heavy code that keeps
            // producing rejected verdicts would otherwise verify on every visit.
            if (verdict == nullptr && !idleBackingOff(state.pc, state.bank)) {
                if (idleVariantsFor(state.pc, state.bank) > 0) ++idleEntryMismatches_;
                verdict = verifyIdleLoop(state, framesNeeded);
            }
            if (verdict != nullptr && verdict->accepted && GB_idle_can_skip(gb_)) {
                // A due serial byte makes the target the current frame and the replay advances nothing; return only
                // when it really ran, so the pump below still delivers that byte.
                if (idleSkipToTarget(*verdict, framesNeeded) > 0) {
                    idleQuietSteps_ = 0;
                    return audioFrameCount_ < framesNeeded;
                }
            }
            // Verification or the skip may have serviced an interrupt or run the exit path; run on from wherever it
            // left the core.
            state = idleState();
        }
        idleRemember(state);
        // A verification whose last GB_run reached the block's frame count leaves the CPU on the block's last
        // boundary, which is where an ordinary step's own GB_run stops too. Going on to the drains and a GB_run here
        // would run one instruction past the block's end, so a button or serial byte queued at offset 0 of the next
        // block would reach the CPU an instruction late.
        if (audioFrameCount_ >= framesNeeded) return false;
    }

    // Drain queued button transitions whose offset has been reached. Inside
    // the inner loop so a press+release pair sent in the same UI tick lands
    // at distinct sample offsets (joypad debouncer would miss zero-duration).
    while (!pendingButtons_.empty() &&
           pendingButtons_.front().offset <= audioFrameCount_) {
        const auto& pb = pendingButtons_.front();
        GB_set_key_state(gb_, static_cast<GB_key_t>(pb.button), pb.down);
        pendingButtons_.pop();
    }

    // Slave-mode serial pump. mGB and other "MIDI-listener" ROMs hold SC at
    // 0x80 (transfer enabled, external clock) waiting for a master to clock
    // bytes in. SameBoy's GB_serial_set_data_bit shifts one bit into SB and,
    // after the 8th call, clears SC bit 7 + raises the serial interrupt — so
    // 8 calls = one delivered byte. Only push when SC bit 7 is set (the GB is
    // ready) AND bit 0 is clear (external clock = slave). Linked GBs route
    // bits via serialBitFromPeer/Broadcast instead, so skip when peers exist.
    // Gate on the front byte's offset so host MIDI keeps its intra-block timing;
    // the inner loop lets a run of due bytes drain across successive GB_run steps.
    if (linkPeers_.empty() && !serialIn_.empty() &&
        serialIn_.front().offset <= audioFrameCount_) {
        const std::uint8_t sc = GB_safe_read_memory(gb_, 0xFF02);
        if ((sc & 0x80) && !(sc & 0x01)) {
            const std::uint8_t byte = serialBytes_.front();
            popSerialByte();
            for (int b = 7; b >= 0; --b) {
                GB_serial_set_data_bit(gb_, ((byte >> b) & 1u) != 0);
            }
        }
    }

    GB_run(gb_);
    return audioFrameCount_ < framesNeeded;
}

void SameBoySystem::finishBlock(const AudioBlockInfo& info, float* const* outs, std::size_t laneCount) {
    if (!activated_ || !gb_) return;

    // The mixed stereo stream (laneCount == 2) is the default path. With its stem
    // ports wired, the node instead hands us 8 lanes to fan the four GB channels
    // into their own stereo pairs (stream k -> outs[2k]/outs[2k+1]), in
    // channelLayout() order.
    assert(laneCount == 2 || laneCount == 2 * kAudioChannelCount);

    const std::uint32_t frames = info.frames;

    // Any button transitions that didn't land in this block stay queued; shift
    // their offsets back so the relative ordering (and timing) is preserved.
    for (auto& pb : pendingButtons_) {
        pb.offset = (pb.offset > frames) ? pb.offset - frames : 0;
    }

    // Same rebase for serial bytes scheduled past this block's end (a byte whose
    // offset is beyond `frames`, or one the GB wasn't ready to clock in yet).
    for (auto& sv : serialIn_) {
        sv.offset = (sv.offset > frames) ? sv.offset - frames : 0;
    }

    // Sum into the planar outputs with ONE smoothed gain per frame — the same g
    // across every lane, so the per-channel stems remain a faithful decomposition
    // of the mix (a per-lane next() would advance the ramp N times too fast).
    if (laneCount >= 2 * kAudioChannelCount) {
        for (std::uint32_t i = 0; i < frames; ++i) {
            const float g = gainSmoother_.next();
            for (std::size_t k = 0; k < kAudioChannelCount; ++k) {
                outs[2 * k + 0][i] += chanAccum_[k][std::size_t(i) * 2 + 0] * g;
                outs[2 * k + 1][i] += chanAccum_[k][std::size_t(i) * 2 + 1] * g;
            }
        }
    } else {
        float* outL = outs[0];
        float* outR = outs[1];
        for (std::uint32_t i = 0; i < frames; ++i) {
            const float g = gainSmoother_.next();
            outL[i] += stereoAccum_[std::size_t(i) * 2 + 0] * g;
            outR[i] += stereoAccum_[std::size_t(i) * 2 + 1] * g;
        }
    }

    samplesElapsed_ += frames;
    if (idleStatsEnabled() && ++idleStatBlocks_ >= 500) {
        idleStatBlocks_ = 0;
        std::fprintf(stderr,
                     "[SameBoySystem] idle skip: %llu instructions replayed, %llu loops accepted, %llu rejected\n",
                     static_cast<unsigned long long>(idleReplayed_),
                     static_cast<unsigned long long>(idleLoopsAccepted_),
                     static_cast<unsigned long long>(idleLoopsRejected_));
    }
    audioFrameCount_ = 0;

    // Publish the whole-savestate snapshot the registry reads, on its coarse interval (the very next
    // block after enableStateSnapshot or rearmStateSnapshot, which push the accumulator past the
    // threshold). Done AFTER role processing so a kit patch applied this block is in the blob.
    publishStateSnapshot(frames, sampleRate_);
}

// onProcess is not overridden here: the engine's system node drives the triad
// directly, and a linked Game Boy is stepped by its coupled group, so no
// self-bail lives here. The base SystemBase::onProcess remains as a fused
// convenience entry for direct callers.

rp::MemoryAccessor SameBoySystem::getMemory(rp::MemoryType type, rp::AccessType access) {
    if (!gb_) return rp::MemoryAccessor{};

    GB_direct_access_t native;
    switch (type) {
        case rp::MemoryType::Ram:         native = GB_DIRECT_ACCESS_RAM;       break;
        case rp::MemoryType::Rom:         native = GB_DIRECT_ACCESS_ROM;       break;
        case rp::MemoryType::Sram:        native = GB_DIRECT_ACCESS_CART_RAM;  break;
        case rp::MemoryType::Vram:        native = GB_DIRECT_ACCESS_VRAM;      break;
        case rp::MemoryType::IORegisters: native = GB_DIRECT_ACCESS_IO;        break;
        case rp::MemoryType::HRam:        native = GB_DIRECT_ACCESS_HRAM;      break;
        case rp::MemoryType::OAM:         native = GB_DIRECT_ACCESS_OAM;       break;
        case rp::MemoryType::NametableRam:
        case rp::MemoryType::ExtWorkRam:
        default:                          return rp::MemoryAccessor{};
    }

    std::size_t   size = 0;
    std::uint16_t bank = 0; // unused; full buffer is returned linearly
    void* data = GB_get_direct_access(gb_, native, &size, &bank);
    if (!data || size == 0) return rp::MemoryAccessor{};
    return rp::MemoryAccessor{type, access, static_cast<std::uint8_t*>(data), size};
}

// -- CPU state ---------------------------------------------------------------

void SameBoySystem::cpuRegistersInto(rp::Sink<rp::CpuRegister> out) const {
    if (!gb_) return;
    const GB_registers_t* r = GB_get_registers(gb_);
    for (const rp::CpuRegister& reg : {rp::CpuRegister{"af", r->af, 16}, rp::CpuRegister{"bc", r->bc, 16},
                                       rp::CpuRegister{"de", r->de, 16}, rp::CpuRegister{"hl", r->hl, 16},
                                       rp::CpuRegister{"sp", r->sp, 16}, rp::CpuRegister{"pc", r->pc, 16}})
        out(reg);
}

bool SameBoySystem::setCpuRegister(std::string_view name, std::uint32_t value) {
    if (!gb_) return false;
    GB_registers_t* r = GB_get_registers(gb_);
    const std::uint16_t v = static_cast<std::uint16_t>(value);
    if      (name == "af") r->af = v;
    else if (name == "bc") r->bc = v;
    else if (name == "de") r->de = v;
    else if (name == "hl") r->hl = v;
    else if (name == "sp") r->sp = v;
    else if (name == "pc") r->pc = v;
    else return false;
    return true;
}

std::optional<std::uint32_t> SameBoySystem::getProgramCounter() const {
    if (!gb_) return std::nullopt;
    return GB_get_registers(gb_)->pc;
}

std::optional<std::uint8_t> SameBoySystem::readCpuByte(std::uint32_t addr) const {
    if (!gb_) return std::nullopt;
    return GB_safe_read_memory(gb_, static_cast<std::uint16_t>(addr));
}

std::uint64_t SameBoySystem::stepInstruction() {
    if (!gb_) return 0;
    return static_cast<std::uint64_t>(GB_run(gb_));
}

