#pragma once

#include <cstdint>
#include <vector>

#include "rfl/Literal.hpp"

// Plain-data, reflectcpp-friendly config for a SameBoy system slot. Built by the
// SameBoy backend and held as the running system's config_; the TS layer owns
// project persistence and mirrors this to the UI cache.

enum class SameBoyModel : std::uint32_t {
    Auto = 0,
    DmgB,    // Game Boy             (GB_MODEL_DMG_B)
    Mgb,     // Game Boy Pocket      (GB_MODEL_MGB)
    // The HLE (Super Famicom emulated) models, NOT the *_NO_SFC variants - see the
    // mapping in SameBoySystem.cpp for why: only the HLE models run SameBoy's own SGB
    // command handling and render into gb->screen.
    Sgb,     // Super Game Boy NTSC  (GB_MODEL_SGB_NTSC)
    SgbPal,  // Super Game Boy PAL   (GB_MODEL_SGB_PAL)
    Sgb2,    // Super Game Boy 2     (GB_MODEL_SGB2)
    Cgb0,    // Game Boy Color CPU-0 (GB_MODEL_CGB_0)
    CgbA,    // Game Boy Color CPU-A (GB_MODEL_CGB_A)
    CgbB,    // Game Boy Color CPU-B (GB_MODEL_CGB_B)
    CgbC,    // Game Boy Color CPU-C (GB_MODEL_CGB_C)
    CgbD,    // Game Boy Color CPU-D (GB_MODEL_CGB_D)
    CgbE,    // Game Boy Color CPU-E (GB_MODEL_CGB_E)
    Agb,     // Game Boy Advance     (GB_MODEL_AGB)
    Gbp,     // Game Boy Player      (GB_MODEL_GBP)
};

// Audio highpass filter mode. Mirrors SameBoy's GB_highpass_mode_t.
// `Accurate` models the real GB's analog HPF (~120 Hz); `RemoveDcOffset` is
// a stronger HPF that softens release transients at the cost of authenticity.
enum class SameBoyHighpass : std::uint32_t {
    Off            = 0,
    Accurate       = 1,
    RemoveDcOffset = 2,
};

// Wait-loop skip (docs/handheld-perf-design.md section 5). The TS role's `auto` is resolved before the node sees it,
// so this enum has no Auto and the TS tuple's position is not its ordinal: "off" is enumerator 0, "on" is 1.
enum class SameBoyIdleSkip : std::uint32_t {
    Off = 0,
    On  = 1,
};

// CGB colour correction. Mirrors SameBoy's GB_color_correction_mode_t ordinal-for-ordinal, so the
// cast in applyDisplayConfig is direct. Only affects a CGB-family core (it acts on the 15-bit ->
// RGB conversion); a DMG/MGB core ignores it. `Disabled` is the historical RetroPlug setting.
enum class SameBoyColorCorrection : std::uint32_t {
    Disabled            = 0,
    CorrectCurves       = 1,
    ModernBalanced      = 2,  // SameBoy's own default (was EMULATE_HARDWARE)
    ModernBoostContrast = 3,  // (was PRESERVE_BRIGHTNESS)
    ReduceContrast      = 4,
    LowContrast         = 5,
    ModernAccurate      = 6,
};

// DMG palette. NOT a SameBoy enum — the core takes a GB_palette_t pointer, so this indexes the four
// built-ins it exports (GB_PALETTE_GREY / _DMG / _MGB / _GBL). Only affects DMG rendering. `Grey` is
// what the core falls back to when no palette is set, i.e. RetroPlug's historical appearance.
enum class SameBoyDmgPalette : std::uint32_t {
    Grey = 0,
    Dmg  = 1,
    Mgb  = 2,
    Gbl  = 3,
};

struct SameBoyConfig {
    // On-disk variant discriminator (`"kind":"sameboy"`).
    using Tag = rfl::Literal<"sameboy">;

    SameBoyModel              model    = SameBoyModel::CgbC;
    SameBoyHighpass           highpass = SameBoyHighpass::Accurate;
    bool                      fastBoot = true;
    // Wait-loop skip: Off executes every instruction; On replays a verified wait loop's recorded instructions instead
    // of executing them. Live; a change needs no restart.
    SameBoyIdleSkip           idleSkip = SameBoyIdleSkip::Off;
    // --- display knobs (the TS "sameboy" role; packages/sameboy/ts/app.ts) --
    // Every default below reproduces what SameBoySystem hardcoded before these were configurable, so
    // an old project renders identically. All are live — none needs a core restart.
    SameBoyColorCorrection    colorCorrection = SameBoyColorCorrection::Disabled;
    SameBoyDmgPalette         dmgPalette      = SameBoyDmgPalette::Grey;
    double                    lightTemperature = 0.0;  // -1 cool .. +1 warm, CGB only
    // Per-system trim, dB. Smoothed at audio rate inside SameBoySystem::mixInto.
    float                     gainDb   = 0.0f;
    // Cartridge battery RAM (.sav contents), a build seed now: a node and a direct construction both hand the core
    // bytes, and the emulator owns the battery once it is booted. Loaded into the emulator BEFORE `savestate`, so a
    // savestate's embedded SRAM still wins when both are set.
    std::vector<std::uint8_t> sram;
    std::vector<std::uint8_t> savestate;  // a state seed, likewise
};
