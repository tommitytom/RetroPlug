# 10 — Multi-channel audio output (per-console channel stems)

**Status: built (§10 steps 1–7) — the host seam, the SameBoy GB tap, the CLI GB export, the plugin GB
option, the NES stereo-mod pins, the NES 5-individual-mono core stems, and NES-in-plugin (mono-lane
packing) are all in. The one open piece is the per-mapper expansion sub-channels (§3b /
[07-remaining-work.md](07-remaining-work.md#nes-per-mapper-expansion-sub-channels)).**
This doc describes outputting the *individual console sound channels* of a single emulator instance
instead of its mixed stereo — 8 outputs for a Game Boy (a stereo pair per channel), and 5 mono
channels / the hardware "stereo-mod" pins for an NES. It builds on
[02-native-host.md](02-native-host.md) (the `Engine`, the system nodes, the graph documents
[`buildGraph.ts`](../packages/retroplug/src/graph/buildGraph.ts) builds to wire each system's streams to
the host's lanes, and the Backend RPC surface it extends), [05-data-persistence.md](05-data-persistence.md) (the project-level
`audioRouting` setting it adds a value to), and [09-cli-debugging.md](09-cli-debugging.md) (the CLI
render + WAV path it extends).

The guiding constraint from the request: **make the single Game Boy → 8 outputs case excellent; do
not generalize** the per-channel path to many instances (the existing per-instance routing modes
already cover that). NES per-channel was a secondary, CLI-first target, and has since reached the
plugin too (§4) — still single-instance, which is the constraint that actually mattered.

## 0. Thesis and feasibility

Multi-channel output is achievable, and the codebase is partly pre-scaffolded for it:

- The plugin already declares **8 outputs as four stereo pairs** (`Out 1..4 L/R`,
  [PluginDSP.cpp](../packages/native/plugin/PluginDSP.cpp) `initAudioPort` / `DISTRHO_PLUGIN_NUM_OUTPUTS = 8`).
- Each system node exposes its streams as output ports beside its `mix`: a Game Boy's `ch1`-`ch4`
  (stereo), a NES's `pins.*` and `channels.*` taps (mono)
  ([MesenNode.cpp](../packages/mesen/native/src/system/mesen/MesenNode.cpp)).
- Sample rates: **SameBoy renders at the host rate** (`GB_set_sample_rate`), so its per-channel streams
  need no resampling. **The NES (Mesen) does NOT** — `NesSoundMixer` renders at a fixed **96 kHz** and the
  *shared* `SoundMixer` resamples 96 kHz → host (a `HermiteResampler`; `audioCfg.SampleRate` is the
  resampler *target*, not the render rate). So NES per-channel streams **must resample too**: each pin blip
  runs at 96 kHz and takes its own `HermiteResampler` (96 kHz → host), mirroring the mix's path so the pins
  stay sample-aligned with each other and re-sum. (r8brain is LSDj-kit-only, a separate path.)

Per-console feasibility (both facts verified against the vendored source):

| Console | What's possible | Emulator edit |
|---|---|---|
| **Game Boy** (SameBoy) | 8 out = a faithful **stereo pair per channel** (Pulse1/Pulse2/Wave/Noise), matching the user's highpass mode | **Small tap recommended** (1× CPU). A mod-free fallback exists (4 muted lockstep instances, 4× CPU) but cannot honour the *Remove DC Offset* highpass mode — see §3. |
| **NES** (Mesen) | 5+ mono stems, **or** the hardware stereo-mod pins (pulse \| TND) + expansion | **Small `NesSoundMixer` edit required** — no public per-channel audio getter exists. |

The verified crux facts:

- **SameBoy `render()`** ([apu.c:316-350](../deps/sameboy/Core/apu.c)) computes, per channel, a fully
  band-limited, NR51-panned + NR50-scaled `GB_sample_t channel_output` (via `band_limited_read`) and
  then does `output.left/right += channel_output.left/right`. The four discarded `channel_output`
  summands **are** the eight requested outputs, and they provably re-sum to `output`.
- **Mesen `NesSoundMixer::GetOutputVolume`** ([NesSoundMixer.cpp:179-191](../packages/mesen/deps/mesen/Core/NES/NesSoundMixer.cpp))
  computes `squareVolume = f(Square1 + Square2)` and `tndVolume = g(DMC + 2.75·Triangle + 1.85·Noise)`
  as two **non-linear-DAC** terms, then adds the six expansion terms linearly and casts to `int16`.
  Those two terms are exactly the two 2A03 output pins the hardware "stereo mod" taps; the non-linear
  DACs over *group* sums are why the five individual channels **cannot** be linearly summed back.

## 1. The one host seam (shared by plugin and CLI)

A render unit may emit **N > 1 output streams**, described by a new backend query
`SystemBase::channelLayout()` → an ordered list of `{ name, width ∈ {mono, stereo} }`. The **default
is one stereo `"Mix"` stream** = today's behaviour, so every existing backend is unchanged and the
default path stays byte-identical.

- **Game Boy**: 4 × stereo streams (Pulse1, Pulse2, Wave, Noise, in `GB_channel_t` order) = 8 lanes.
- **NES**: mono streams; a sub-mode selects *5 individual channels (+ expansion, see §4)* or *the 2–3
  stereo-mod pins*.

`finishBlock` gains a **lane count**: `finishBlock(info, float* const* outs, size_t laneCount)`
([the console packages](../packages/)). The system node works the lane count out from
which of its outputs are connected (`ports_changed`): a Game Boy hands `finishBlock` 8 lanes once
any of `ch1`-`ch4` is wired, otherwise 2; a NES 2 while `mix` is wired (or no tap port is),
otherwise twice the armed mode's stream count (6 for pins, 8 for pins plus the mix reference, 10
for channels), each mono stream's two lanes one buffer; GBA and SMS always 2. Nothing wires a
stream port on the default path, so a wide `outs` is **structurally impossible** there.

### The load-bearing correctness rule (do not skip)

**The split must be mode-driven, never an intrinsic always-on system trait.** `channelLayout()` is
*inert* unless the graph wires a system's stream ports, which it does only for a valid split
mode or the per-channel render shape. If a system handed its stems to lanes meant for the mix,
`finishBlock` would sum four *pre-highpass* stems into pair 0 and silently replace the shipped
highpassed, gain-smoothed mix. So the authority is the wiring: the node sets the lane count from
what is connected, and the backend branches on `laneCount` (`≤2` → today's mixed path, above that →
per-channel, at the layout's own threshold: 6 lanes for a NES pins block, 8 for its pins plus the mix
reference, 8 for a Game Boy's four stereo streams, 10 for a NES's channels).

Two placement layers, mutually exclusive in the 8-lane budget:

1. **Per-system** (`stereo` / `twoPerInstance` / `onePerInstance`, the TS `AudioRouting` in
   [settingsEnums.ts](../packages/retroplug/src/settingsEnums.ts)): fans *many* systems across
   the 8 fixed lanes, each system's `mix` only.
2. **Per-channel** (`ChannelSplit` / `PinSplit` / `StereoPinSplit`): fans *one* system's streams
   across lanes. Two realizations:
   - **Plugin**: the split modes' wiring, whose lane stride follows the layout: stream *k* → stereo
     pair *k* for stereo streams (GB, 8 lanes), or → lane *k* for mono ones (NES: 5 channels or 3
     pins). Wired only for a single system.
   - **CLI**: the `PerChannel` host shape, which wires each stream to its own pair (the system
     decides count/width); it serves GB 4-stereo *and* NES 5-mono / pins.

`channelSplit` / `pinSplit` / `stereoPinSplit` are the 4th, 5th and 6th `AudioRouting` values, all gated
to a single system, **not** a combination with the per-instance modes. Do not generalize the
per-channel wiring to many systems.

## 2. Game Boy design (the primary case: 1 GB → 8 outputs)

8 outputs = a faithful **stereo pair per channel**.

**Panning is faithful, not mono-duplicated.** Each pair is `{ L = the channel's sample if
NR51-panned-left else 0, R = if panned-right else 0 } × NR50 side volume` — exactly what
`band_limited[i]` already holds (`update_sample`, [apu.c](../deps/sameboy/Core/apu.c) DMG/CGB path).
This preserves LSDj's hard per-channel L/R/center panning, which is musically load-bearing.
**Consequence:** an 8-mono export of a hard-panned channel yields one silent file — faithful, not a
bug (documented in §5, decision-locked).

**Highpass reflects the user's system-menu option (decision).** RetroPlug already exposes the SameBoy
highpass / DC mode in the system menu (Off / Accurate / *Remove DC Offset*,
[SameBoySystem.cpp](../packages/sameboy/native/src/system/sameboy/SameBoySystem.cpp)). The per-channel stems
are highpassed **per-stem using the same mode the user selected**, so each channel output is filtered
the way the main output is. The recommended implementation applies the active mode per-stem inside the
SameBoy tap (4 extra `highpass_diff` states; for *Remove DC Offset*, a per-stem DC target computed
over that one channel), exposing *post-highpass* per-channel samples. Because the accurate highpass is
a linear leaky integrator, per-stem filtering still sums to the highpassed mix; *Remove DC Offset*
applied per-stem is the correct per-channel behaviour (each stem removes its own DC) but will not
bit-exact-sum to the mix's *Remove DC Offset* output — acceptable and expected for isolated stems.

### Extraction — is the SameBoy patch necessary?

No, not strictly — but it is **recommended**, and decision (1) makes it the clear choice.

- **Recommended — a small tracked SameBoy edit (1× CPU, bit-aligned).** `render()` already computes
  the four `channel_output` pairs ([apu.c:346-349](../deps/sameboy/Core/apu.c)). The edit stashes them
  (and applies the active highpass mode per-stem, per the decision above) and adds a public accessor
  (`GB_get_channel_sample`, or a parallel per-channel sample callback alongside
  `GB_apu_set_sample_callback`). Cost: a few extra `GB_sample_t` + highpass states, effectively-free
  CPU. `SameBoySystem::writeAudioSample` reads all four stems in the *same* `render()` tick
  (time-aligned) into four per-channel accum buffers, **alongside** the existing mixed sample (neither
  reconstructs the other: stems are per-stem-filtered, the mix is the summed-then-filtered output).
- **Mod-free fallback — 4 muted lockstep instances (4× CPU).** Run four SameBoy instances fed
  byte-identical input, each muting three of four channels via the public `GB_set_channel_muted`
  ([apu.h:220](../deps/sameboy/Core/apu.h)); muting zeroes a channel's band-limited output without
  perturbing envelopes/timers, so the cores stay in lockstep and each emits one channel's stereo pair.
  **Limitation that makes it lose to the patch under decision (1):** the *Remove DC Offset* highpass
  mode computes its DC target across **all DAC-enabled channels ignoring mute**
  ([apu.c:376-394](../deps/sameboy/Core/apu.c)), so a muted instance removes the wrong DC from an
  isolated channel — that specific user-selectable mode cannot be honoured mod-free. Plus 4× CPU/memory
  and a lockstep input fan-out.
- **Rejected — `GB_get_channel_amplitude`** ([apu.h:231](../deps/sameboy/Core/apu.h)): a raw
  instantaneous 0–15 DAC index, pre-band-limit / pre-pan / pre-highpass. It aliases and will not
  reconstruct the mix — fine for meters/scopes, unusable as an audio stem source.

SameBoy is a **pinned vendored submodule**, so the tap ships as a tracked patch
(`cmake/patches/sameboy-per-channel-audio.patch`) applied idempotently at configure by
`cmake/sameboy.cmake` — no submodule-pointer bump, durable on a fresh clone, and a future bump that
invalidates the patch fails loudly at configure rather than silently dropping per-channel output
(resolved, §8/§9). A second tracked patch, `cmake/patches/sameboy-process-statics.patch`, is applied after it and for a
different reason: it makes SameBoy's process-wide statics (the power-on random seed, the camera's noise seed, the SGB's
`fm_sin` table) safe for parallel cores ([02-native-host.md](02-native-host.md)).

## 3. NES design (Mesen) — secondary, CLI-first

There is no public per-channel audio getter (the per-channel arrays, `GetChannelOutput`, and
`EndFrame` are private, and the audio device only receives the post-mix stereo). A **small
`NesSoundMixer` edit** is required for any faithful single-pass tap. The data is already separable:
every channel funnels signed deltas keyed by `AudioChannel` ([NesTypes.h:449](../packages/mesen/deps/mesen/Core/NES/NesTypes.h))
into `AddDelta`; the edit emits extra per-**stream** blip buffers alongside the existing mix. Each
exposed stream needs its **own** `{ blip buffer, previous-output accumulator, blip_end_frame }`
(`EndFrame` tracks a single one today), reset each frame, all band-limiting at the same fixed rate so
they stay phase/rate-aligned with the mix. It stays behind a flag; the default mixed output is
untouched. Mod-free fallback = N-pass solo via the public `NesConfig.ChannelVolumes[]` (Nx cost, still
non-summing, offline-only) — recommend the edit instead.

NES was **CLI-only in v1** — five mono streams cannot map onto four *stereo* pairs without more than 8
compile-time ports. **Now shipped in the plugin too** via the mono-lane packing that was the deferred
follow-on: a mono stream takes ONE lane rather than a pair, so the 5 core channels fit lanes 0..4 and
the 3 pins fit lanes 0..2, with no change to `DISTRHO_PLUGIN_NUM_OUTPUTS`. See §4.

### 3a. Stereo-mod mode (the flagship faithful NES output)

Model the real hardware mod: the 2A03 emits on two pins with separate non-linear DACs — pin1 = the two
pulse channels jointly, pin2 = TND (Triangle+Noise+DMC) jointly. Mesen already computes these as
`squareVolume` and `tndVolume` ([NesSoundMixer.cpp:182-183](../packages/mesen/deps/mesen/Core/NES/NesSoundMixer.cpp)).
Emit them as two mono streams; because they are the exact terms summed for the mono mix, `pulse + TND`
reproduces the mix. Emit at the same scale/rounding as the mix path (mind the `*4` headroom and the
`int16` clamp) and avoid the cosmetic stereo/panning post-effects. An optional 0..1 "separation" blend
param mirrors the mod's stereo pot (open decision, §8).

- **Bit-exactness:** exact for a plain (non-expansion) ROM (`squareVolume` + `tndVolume` are `uint16`);
  with expansion present, an independently-truncated expansion stream re-sums within ~1 LSB (the six
  expansion terms are doubles truncated once in the combined `int16` cast).
- **Expansion in stereo-mod mode = a single lumped channel (decision).** When an expansion mapper is
  active, sum the six per-chip expansion terms (Mesen's coefficients: FDS×20, MMC5×43, N163×20, S5B×15,
  VRC6×5, VRC7×1) into **one** additional mono stream. Expansion mixes linearly on the cartridge side,
  so summing is correct here. Gate on a mapper with expansion audio; silent (absent) for a plain ROM.
  So stereo-mod mode = **2 outs** (pulse | TND), or **3** (+ lumped expansion).

### 3b. Multiple-mono mode (each channel individually)

Output every channel on its own mono stream:

- The **5 core channels** (Pulse1, Pulse2, Triangle, Noise, DMC) — from the mixer's per-channel deltas.
  These are honest **pre-DAC linear levels** and are labelled **"does not sum"** (the non-linear DACs
  over group sums mean channels sharing a pin cross-compress — a loud DMC ducks triangle/noise; SMB
  exploits this). Good for isolation/analysis, not a bit-exact decomposition.
- **Each individual expansion sub-channel (decision — "a lot for VRC7 but that's ok").** Mesen's
  `AudioChannel` enum is **per-chip** (`VRC6`, `VRC7`, … are single entries), so the individual
  expansion voices (VRC6 = 2 pulse + 1 saw; VRC7 = 6 FM; N163 = up to 8; MMC5 = 2 square + PCM; FDS = 1;
  S5B = 3) live *inside* the mapper audio classes ([Vrc6Pulse.h](../packages/mesen/deps/mesen/Core/NES/Mappers/Audio/Vrc6Pulse.h) /
  [Vrc6Saw.h](../packages/mesen/deps/mesen/Core/NES/Mappers/Audio/Vrc6Saw.h) / [Vrc7Audio.h](../packages/mesen/deps/mesen/Core/NES/Mappers/Audio/Vrc7Audio.h) /
  …), before they sum into the chip's `AudioChannel` delta. Multiple-mono mode therefore requires a
  **per-mapper audio tap** (deeper than the mixer edit) to surface each sub-channel. This is the
  higher-effort part of the NES work; because it is CLI-only, an arbitrary channel count (e.g. 5 + 6 =
  11 for a VRC7 ROM) is fine — the exact tap point per expansion chip is worked out at implementation
  time. EPSM is a separate `NesConfig.EpsmVolume` path outside the `AudioChannel` enum (open decision).

## 4. Plugin output option

Three project-level `AudioRouting` values, all **single-system**. Menu rows: `Channels`, and (NES only)
`Pins` + `Stereo Pins`. The first two match the `System > Render` submenu's `Mix / Channels / Pins`
vocabulary — same concept, same words. The old `Channels (1 GB)` label meant "one Game Boy" and read as
a gigabyte.

- **The values:** `channelSplit`, `pinSplit` and `stereoPinSplit`, the 4th to 6th `AudioRouting` values
  ([settingsEnums.ts](../packages/retroplug/src/settingsEnums.ts)). They never cross to native as values,
  only as the wiring of the graph TS builds (additive to the persisted enum → no `K_PROJECT` bump, no
  migration step).
- **Why two pin modes.** They tap the *same* three streams and differ only in lanes spent. `Pins` packs
  them 3-across (Pulse on out 1, TND on out 2, Expansion on out 3), which is tightest and works on a
  4-channel interface — but the plugin's outputs are four stereo PAIRS, so out 1 and out 2 arrive as the
  L and R of one DAW track. Hosts that can only bus or insert FX on a whole stereo pair cannot then treat
  Pulse and TND separately. `Stereo Pins` spends a pair on each pin (out 1/2, 3/4, 5/6) with the mono
  stem mirrored L=R, so every pin is an ordinary centred stereo track. Six lanes instead of three, bought
  deliberately for DAW ergonomics.
- **Wiring:** `buildGraph` wires the one system's stream ports to the host's lanes by a **lane
  stride** taken from the layout:
  - **stride 2, stereo streams:** stream *k* → lanes 2k and 2k+1, through an `rp.core.split` of the
    stream's stereo port. GB channel *k* → plugin stereo pair *k* over the 8 DPF lanes.
  - **stride 1, mono streams:** stream *k* → lane *k*. NES `Channels` → 5 lanes, `Pins` → 3. The node
    hands `finishBlock` a mono stream's two lanes as one buffer, which is safe because a mono-layout
    backend writes only the L lane (`MesenNesSystem::finishBlock` fills `outs[2k]`).

  `StereoPinSplit` is the one mode that overrides the layout: a MONO layout on stride 2, so each pin
  gets a real pair, its mono port wired to both lanes of the pair (a fan-out, so nothing is copied).
  That mirror lives in the **wiring, not the backend**, and deliberately so: the CLI's
  `renderAudioPerChannel` wants R left *silent* (the per-channel WAV export documents mono pins as "a
  silent R"), so a backend-side "fill both lanes" would corrupt it.

  `GraphHost::run` silences every host output before the plan runs, so unused lanes are silent for
  free.
- **Lane plan (in the document, not per block).** `buildGraph` works the lane plan out when it
  builds the document, on the control thread, for every document the stores publish, so the audio
  thread never counts streams. A split is wired
  only when `stride × streams` fits the host's channels, so a narrow host (an SDL 4-channel pick)
  still carries `Pins` (3 lanes) and falls back to Stereo wiring for `Channels` (5) and `Stereo Pins`
  (6) on its own.
- **NES tap arming (the load-bearing part for NES).** `MesenNesSystem::channelLayout()` reports
  per-channel streams only once `NesSoundMixer::SetChannelCapture` has run, and that was
  **construct-only** (from the "mesen" role's `channelExportMode`), so a split mode would have silently
  rendered a plain stereo mix. The `SyncTap` command arms it live via
  `MesenNesSystem::setChannelExportMode` (either pin mode → 1, `ChannelSplit` → 3) **without rebuilding
  the core**: a routing flip must not reset a playing game the way `setRegion` does. TS sends a re-arm
  on every edit that builds or drops a core and on every routing change (`buildGraph`'s `tapArm` names
  the NES and the mode), and the plan's swap command carries it as a `SyncTap` trailer, dispatched in
  the same pop right after the plan is adopted, so the arming lands with the wiring, against the plan
  just adopted. It records `{ SystemId, core, prevMode }` (`Engine::armedTap_`) for what it armed and
  restores that first on every run (even when the wanted mode is unchanged; each run resets the
  capture streams). The core pointer is compared, never followed: a core that has gone counts as gone
  and its mode is never handed to another. The CLI / render path, which legitimately sets
  `channelExportMode` at construct and never selects a split routing, is never disturbed. `buildGraph`
  wires tap ports only when the mode it computes for the core (the routing's arm, else the export mode
  `exportModeOf` reads from its core config) is the one those ports need, so the wiring and the armed tap agree by
  the time the NES runs. It is a construct-time setting of the NES's node, not a live one (a change rebuilds the
  system), so routing is the single owner in a live host.
- **Gating (authority in `buildGraph`).** It wires a split **only** when the routing is a split
  mode and there is exactly one system; both pin modes additionally require it to be a NES, since
  nothing else has output pins. Otherwise it wires the per-system routing (as Stereo) and the layout
  is inert. A multi-instance project can never mis-route. (On a host too narrow for the split, the
  `SyncTap` still arms a lone NES's tap while the wiring falls back to its mix. The core steps on the ring the
  block drains, so the host hears that mix, bit-identical to Stereo, at one block's latency: the drift design
  section 2.5 of [modular-graph-phase-b0-design.md](../docs/modular-graph-phase-b0-design.md) recorded is fixed
  ([modular-graph-phase-c4-design.md](../docs/modular-graph-phase-c4-design.md) section 10).) The TS UI mirrors
  this gating purely for UX
  (`validAudioRoutings` in [menuDefs.ts](../packages/retroplug/ui/screens/menu/menuDefs.ts), whose
  predicate mirrors `validSplits`).
- **The edit:** `ProjectStore.setAudioRouting` refuses an unknown value, then publishes the graph with
  the new wiring and a re-arm, the `SyncTap` riding its plan.
- **Port labels: generic (decision).** Keep the static `Out 1..4 L/R` labels with a documented mapping
  (GB: Out1 = Pulse1, Out2 = Pulse2, Out3 = Wave, Out4 = Noise. NES `Channels`: lanes 1..5 =
  Square1/Square2/Triangle/Noise/DMC. NES `Pins`: lanes 1..3 = Pulse/TND/Expansion. NES `Stereo Pins`:
  Out1 = Pulse, Out2 = TND, Out3 = Expansion). Mode-aware relabeling is a deferred follow-on.
- **Still GB-only: stereo-per-stem for CHANNELS.** The 5 NES core channels as stereo pairs would need 10
  lanes, which is why `Channels` is mono-packed on the NES. (The 3 pins fit at 6, which is what makes
  `Stereo Pins` possible at all.) Widening `DISTRHO_PLUGIN_NUM_OUTPUTS` would shift the DAW-visible bus
  layout of every existing session, so it is not on the table for this.

## 5. CLI output option

One native pull-path RPC feeds all three export shapes; the WAV writer needs no structural change.

- **Shared prerequisite:** the CLI leg is *not* decoupled from the plugin: both ride the §1 seam
  (`channelLayout()`, the widened `finishBlock`, the system node's lane count) plus the SameBoy/Mesen
  taps. `renderAudioPerChannel` is a thin RPC over that seam.
- **RPC:** `EngineRpcService::renderAudioPerChannel(id, ms)`, modelled line-for-line on the existing
  `renderAudioPerSystem`: allocate per-**stream** block buffers, render through the `PerChannel` host
  shape that TS's audio wrapper sets around the call with `withShape` (each stream on its own pair, the
  sibling of `renderAudioPerSystem`'s `PerSystem`; the render guard refuses the call when the planned
  graph does not write two lanes per stream), drive the same
  `Engine::processBlock` loop, and return `std::vector<rfl::Bytestring>`; for GB, 4 stereo-interleaved
  buffers (the source of truth); for NES, 5+ mono
  (stems) or 2–3 mono (pins + lumped expansion). Use the **synchronous control-thread pull** path (like
  `renderAudio`), not the free-running audio thread, so it stays deterministic for tests. Wire it the
  standard way (EngineRpcService decl/impl → one `addMethod<…>()` in the harness facet
  ([BackendRpcRegistration.hpp](../packages/native/src/host/rpc/BackendRpcRegistration.hpp)) → an
  `audioDriver.ts` wrapper returning `Float32Array[]`, mirroring `renderAudioPerSystem`).
- **Three shapes — pure TS over the buffer set.** `encodeWav` ([wav.ts](../packages/retroplug/src))
  already derives `NumChannels`/`ByteRate`/`BlockAlign` from a `channels` arg, so N-channel output
  works with no writer change:
  - **(a) one multichannel WAV** — interleave the N streams → `encodeWav(pcm, sr, N)`. GB N=8; NES
    N=5+ (or 2–3 pins).
  - **(b) individual stereo WAVs (4 for GB)** — each GB stream is already stereo → `encodeWav(buf, sr,
    2)` → 4 files (Pulse1/Pulse2/Wave/Noise).
  - **(c) individual mono WAVs (8 for GB)** — deinterleave each GB stereo buffer into L,R →
    `encodeWav(mono, sr, 1)` → 8 files.

  GB-as-4-stereo-buffers is the source of truth; (a)/(c) derive by trivial TS interleave/deinterleave.
  NES stereo-mod pin grouping must come from native (the non-linear DAC cannot be recomposed in TS).
- **Format: 16-bit PCM, positional channels (decision).** No `WAVE_FORMAT_EXTENSIBLE` channel mask.
  Document the positional channel order and that hard-panned GB channels produce silent mono files.
- **Correctness threading:** pass the real engine `sampleRate()` into `encodeWav` (existing callers rely
  on the 44100 default and are latently mislabeled); add a round-trip test that writes + re-reads an
  8-channel file before relying on > 2-channel output (untested today); `renderTimeline`
  ([timeline.ts](../packages/retroplug/src)) needs a parallel per-stream concat for timed renders.

## 6. Data flow

`CORE TAP → BACKEND CAPTURE → SYSTEM NODE (lane count) → WIRING → SINK`, all at the host sample rate.

1. **Core tap** — GB: SameBoy `render()`'s four per-stem (post-per-stem-highpass) pairs, read in the
   same tick into four accum buffers alongside the mixed sample. NES: `NesSoundMixer::EndFrame`'s
   per-stream blip buffers.
2. **Backend `finishBlock(info, outs, laneCount)`** — sums into caller-zeroed buses; `laneCount ≤ 2` →
   today's mixed stereo (byte-identical), `> 2` → the per-channel stems. `gainSmoother_.next()` is
   called **once per frame** and the same gain applied across all lanes (a per-channel `next()` would
   advance the ramp 4× too fast).
3. **System node**: sets the lane count from its connected outputs (`ports_changed`), zeroes the
   buffers it hands `finishBlock` (its own output ports), and calls `finishBlock` with `laneCount`.
   With only `mix` wired → `outs[2]` → unchanged; only split wiring or the `PerChannel` shape connects
   a stream port, so nothing else can produce a wide `outs`.
4. **Wiring**: plugin: the split modes' lanes (wired only for a valid split of one system), through
   `rp.core.split` for a stereo stream, into `rp.host.audio-out`; CLI: the `PerChannel` shape, a pair
   per stream.
5. **Sink** — plugin: DPF's 8 output pointers (master gain looped across all 8); CLI:
   `renderAudioPerChannel` → `Float32Array[]` → `encodeWav` in the three shapes.

## 7. Persistence & config

TS-owned **project setting** (not per-system role-config), consistent with the existing `audioRouting`:

- `projectConfig.ts` — widen the `audioRouting` clamp `clampedInt(0, 2, 0)` → `clampedInt(0, 3, 0)`.
- `projectStore.ts`: `SETTING_MAX.audioRouting` `2` → `3` at the time (the routings are strings now,
  checked against `SETTING_VALUES`); the `setAudioRouting` flow was reused as-is, and is now
  `setAudioRouting → publishRouting → publishGraph`, publishing the graph
  (docs/modular-graph-phase-b2-design.md).
- `menuDefs.ts` — add an `AUDIO_ROUTING_NAMES` entry (e.g. `"Channels (1 GB)"`); the cycler is unchanged.
  The UI hides/disables the row when `> 1` system.
- Native: at the time, `AudioRouting::ChannelSplit = 3` + a widened RPC guard; since B2 nothing, the
  value being TS wiring.

**Migration:** additive (a new enum value + a widened clamp) — an older project simply never carried
value 3 and zod `.default()`/clamp fills it, so **no** raw `migrate.ts` step and **no** version bump
are needed (per the additive rule in [05-data-persistence.md](05-data-persistence.md) / CLAUDE.md). A
raw step would be required only if some serialized root shape became non-additive — not the case here.

Any **future** NES sub-mode (pins vs 5-mono vs +expansion) belongs in the per-system role-config (the
reflect-cpp `DefaultIfMissing`-tolerant config that crosses to native), **not** the project-level enum
— and only once NES-in-plugin actually ships. In v1 the project-level enum stays a single value.

## 8. Risks & open questions

- **Structural (resolved by design):** the split is wiring/mode-driven and `finishBlock` is
  lane-count-branched, so a wide `outs` cannot reach a backend on the default path; the fidelity
  invariant is `Sum(GB stems) == a same-mode reference` (per-stem-highpassed), never a naive equality
  against the mixed `renderAudio()`.
- **NES non-summing (labelled):** the 5 individual channels do not sum back (non-linear DACs); only the
  stereo-mod pins sum. (NES-in-plugin **shipped** — mono streams take one lane each rather than filling
  a stereo pair; §4.)
- **NES expansion sub-channels (higher effort):** multiple-mono mode's individual expansion voices need
  per-mapper audio taps beyond the mixer's per-chip `AudioChannel`; exact tap points per chip are an
  implementation-time task. EPSM lives outside the enum.
- **SameBoy pin (resolved):** the tap is a tracked patch reapplied at configure (§8/§9); a submodule
  bump that invalidates it fails loudly at configure instead of silently dropping per-channel output.
- **WAV:** > 2-channel `encodeWav` is real but untested — needs a round-trip test; thread the real
  sample rate; hard-panned GB channels yield silent mono files (faithful, documented).

**Open decisions still to make** (the rest were locked, §9):

- NES stereo-mod "separation" pot: expose an automatable 0..1 pulse/TND blend, or ship a fixed hard
  pin-split for v1.
- NES EPSM: fold into the lumped expansion out, or expose separately.

## 9. Locked decisions (from review)

1. **GB highpass:** apply the highpass **per-stem, reflecting the user's system-menu option** (Off /
   Accurate / Remove DC Offset) — §2.
2. **SameBoy patch:** not strictly necessary (a mod-free 4-instance fallback exists), but **recommended**
   — it is 1× CPU and, unlike the fallback, can honour the Remove DC Offset mode from decision 1 — §2.
   **Tracking (resolved): a tracked patch (`cmake/patches/sameboy-per-channel-audio.patch`) applied
   idempotently at configure by `cmake/sameboy.cmake`** — no submodule-pointer bump, durable on fresh
   clone, loud configure-time failure if a bump invalidates it.
3. **NES in plugin:** ~~deferred — NES per-channel is CLI-only in v1~~ — **SHIPPED**, via mono-lane
   packing (the split wiring's lane stride) plus a live tap arm (the `SyncTap` command). Menu rows
   `Channels` (5 mono lanes), `Pins` (3) and `Stereo Pins` (3 pairs). Stereo-per-stem for the 5 CHANNELS
   stays GB-only (10 lanes needed) — §3/§4.
4. **NES 5-mono stems:** raw pre-DAC linear levels with an explicit **"does not sum"** label — §3b.
5. **Plugin port labels:** **generic** `Out 1..4 L/R` + a documented mapping — §4.
6. **WAV format:** **16-bit PCM**, positional channels — §5.
7. **NES expansion:** **stereo-mod mode → one lumped expansion channel; multiple-mono mode → each
   individual expansion sub-channel** (accepting the VRC7-scale channel count) — §3a/§3b.

## 10. Phased build order (steps 1–7 built)

1. **Host seam only - DONE.** `channelLayout()` (default 1 stereo stream), widened
   `finishBlock(…, laneCount)`, the lane count the system node hands it (§1), plus the CLI's
   `PerChannel` render shape. No emulator change, no behaviour change; the default path stays
   byte-identical (`retroplug-engine-graph-test` holds each system node's mix and stems to a direct
   prepare / step / finish run of its core, bit for bit). (The plugin-facing
   `channelSplit` routing and its wiring belong to the plugin GB option below, not here; an
   earlier draft of this list misattributed them.)
2. **SameBoy GB tap - DONE.** The tracked `apu.c`/`apu.h` patch adds a per-channel sample callback that
   emits the four `channel_output` stems, each highpassed per-stem in the active mode via its own
   `per_channel_highpass_diff[4]` (the mixed bus is untouched → byte-identical). `SameBoySystem`
   registers it, captures the four stems alongside the mix, reports a 4-stereo-stream `channelLayout()`,
   and `finishBlock` fans them into 8 lanes when `laneCount ≥ 8` (one gain per frame across all lanes).
   Guarded by `retroplug-audio-test` (`SameBoyStems.test.cpp`): `Sum(4 stems) == mix` per-sample on a
   real mGB boot render (Off + Accurate), plus the golden mGB mix render staying byte-identical.
3. **CLI GB export - DONE.** The `PerChannel` host shape (the sibling of `renderAudioPerSystem`'s
   `PerSystem`; single-system, keeping the script nodes / MIDI pipeline) + `EngineRpcService::
   renderAudioPerChannel(id, ms)` (gated `systemCount()==1`, sized from the target's `channelLayout()`,
   returns one interleaved-stereo `Bytestring` per stream) + a `sampleRate()` query, all wired through
   the harness facet (`BackendRpcRegistration`) and `audioDriver.ts`. `export-mgb-channels.ts` emits the 3
   shapes (`interleaveStereoStreams` → one 8-ch WAV; per-stream stereo → 4 WAVs; `deinterleaveStereo` →
   8 mono WAVs) at the real `sampleRate()`. Guards: `wav.test.ts` (8-channel encode/decode round-trip +
   the interleave/deinterleave helpers) and `app-play-mgb-channels.test.ts` (RPC shape + real channel
   separation — Noise stays silent while the pulse voices ring); the summed 8-ch export matches the
   mixed render within ~5 int16 LSB.
4. **Plugin GB option - DONE.** The `channelSplit` routing + its flat-lane wiring (stream *k* →
   outs 2k/2k+1, §4), which `buildGraph` wires **only** for a split of a single system (otherwise
   the per-instance routing, so the split stays inert and a multi-instance project can't mis-route),
   and the §7 TS changes (the menu row gated to a single system: UX only, `buildGraph` is the
   authority). It first shipped as a native enum value behind a widened RPC guard; both are gone. A
   routing is a string now, validated in TS against `AUDIO_ROUTING_VALUES`
   ([settingsEnums.ts](../packages/retroplug/src/settingsEnums.ts)), and native sees only the wiring
   `buildGraph` makes of it. Guards: `SameBoyStems.test.cpp` in `retroplug-audio-test` (the
   real 8-lane split on a real mGB; summed pairs == the mixed render), `buildGraph`'s ChannelSplit
   case in `pnpm test graph` (one Game Boy's stems on 8 lanes, a narrow host falling back),
   and the `routing-split` parity group (including a two-system project falling back);
   `app-audio-routing.test.ts` plans every routing and refuses an unknown one. Per-pair separation in a real DAW (an 8-channel bus via `RETROPLUG_AUTOLOAD_PROJECT`)
   is the manual confirmation — no headless harness captures the plugin's 8 audio outs yet.
5. **NES stereo-mod pins - DONE (the flagship faithful mode).** A direct (vendored, no patch harness)
   `NesSoundMixer` edit taps the two 2A03 output pins — **Pulse** (`squareVolume`) and **TND**
   (`tndVolume`) — plus a **lumped Expansion** term, into three mono stream blips (each at 96 kHz →
   its own `HermiteResampler` → host, mirroring the mix's path). Guarded behind a capture flag so the
   mixed path stays byte-identical when off; the tap only READS `_currentOutput`. `MesenNesSystem`
   reports a 3-mono `channelLayout()` (Pulse/TND/Expansion) under a new `MesenNesConfig.channelExportMode`
   (set at construct via the "mesen" role blob: [@retroplug/mesen's app module](../packages/mesen/ts/app.ts)
   `clampedInt(0,1,0)` → `MesenBackend` →
   config; additive, no migration), gates the block pull loop on the capture streams for a block that drains them
   (the lanes the node wires, `SystemBase::setBlockLanes`) and on the mix ring for one that does not, and fans them into
   the lanes in `finishBlock`. CLI-only — `renderAudioPerChannel` needs no change (it sizes N from
   `channelLayout()`; the mono pins ride the interleaved carrier with a silent R). `export-nes-channels.ts`
   writes 3 mono WAVs + one 3-channel WAV. Guards: `app-play-nes-channels.test.ts` (real separation — a ch1
   note lights the Pulse pin while TND + Expansion stay silent, R lanes silent) + `NesStems.test.cpp` (a
   native-only mode-2 adds a 4th mix-reference stream through the identical per-stream resampler, so
   Σ(pins) == the reference is exact by construction — the fidelity proof).
6. **NES 5-mono - DONE (the "does not sum" isolation mode).** `channelExportMode == 3` (IndividualMono)
   reports the 5 core channels (Square1/Square2/Triangle/Noise/DMC) as raw mono stems via a new
   `NesSoundMixer::GetCoreChannelLevels` (each channel's `GetChannelOutput` — the pre-DAC linear level —
   per-channel scaled ×1024 / ×128-for-DMC to ~½ int16, through the same 96k-blip→Hermite path). Reuses
   the step-5 capture machinery (`SetChannelCapture` is now mode-driven; `MaxCaptureStreams`/
   `kMaxChannelStreams` grew to 5); `finishBlock`/`renderAudioPerChannel`/`menuDefs` unchanged. TS clamp
   widened to `clampedInt(0,3,0)`. `export-nes-mono.ts` writes 5 mono + one 5-channel WAV. Guarded by
   `app-play-nes-mono.test.ts` (real isolation: ch1→Square1, ch3→Triangle, ch4→Noise each light only their
   own stream). **Remaining:** the per-mapper expansion sub-channel taps (VRC6 pulse/saw, VRC7 6×FM, N163,
   … inside each chip's `ClockAudio`) — deferred: no expansion-chip ROM is committed to test them, and
   VRC7's emu2413 core is the one large tap.
7. **NES in the plugin - DONE (mono-lane packing).** The split wiring takes a lane stride: 2 keeps
   the GB pair-per-stream layout byte-identical, 1 gives a mono stream one lane, so the NES's 5 core
   channels fit lanes 0..4 and its 3 pins lanes 0..2 without widening
   `DISTRHO_PLUGIN_NUM_OUTPUTS`. `pinSplit` and `stereoPinSplit` are the NES-only pin modes (`buildGraph`
   falls back to Stereo for both on any other console); `channelSplit` now means "this system's
   channels", GB or NES. Menu rows are `Channels`, `Pins` and `Stereo Pins` (`validAudioRoutings`),
   replacing the mis-read `Channels (1 GB)`. `Stereo Pins` spends a whole pair per pin (mirrored L=R, by
   the wiring so the CLI export keeps its silent R) because the plugin's outputs are stereo PAIRS: under
   the packed `Pins` layout, Pulse and TND share one DAW track and hosts that only bus whole pairs cannot
   separate them.
   The graph builder works the lane plan out when it builds the document, rather than the audio thread
   counting a `channelLayout()` vector every block, and the `SyncTap` command arms the NES tap
   **live**: `channelExportMode` was construct-only, so without it a split mode silently rendered the
   plain mix. It restores what it armed on the way out, leaving the CLI/render construct-time path
   untouched. Guards: `NesSplitRouting.test.cpp` (a real Mesen core through the Engine: the arm, the
   3- and 5-lane fan-outs, the round-trip restore, and the fall-back when a second system arrives;
   every case fails if the arming is removed), including the pair-per-pin layout, asserted as
   bit-identical lanes within each pair, which fails if the mirror is dropped; plus `buildGraph`'s
   NES split cases in `pnpm test graph` (channels and pins mono-packed, pins on pairs, and the
   fall-back on a narrow host or a second system).
8. **Follow-ons** (decisions permitting) — upstream-vs-diff for the SameBoy patch; the NES separation
   pot; EPSM; mode-aware plugin port relabeling; stereo-per-stem for the NES (needs > 8 ports).
