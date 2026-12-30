# Dynamic parameters

**Status: built.** Per-ROM DAW parameters: when mGB or BlipToaster is loaded, the host shows named
automation lanes ("PU1 Pulse Width", "Noise Volume") mapped to that ROM's MIDI CCs, instead of one
generic list. It spans two repos: the DPF fork (`deps/dpf.js/deps/dpf`,
`https://github.com/tommitytom/DPF.git`) and RetroPlug's plugin + TS layer.

Scope is **CLAP and VST3**. LV2, VST2, AU, JACK and the standalone keep today's behaviour unchanged:
they pass no callback, `Plugin::canUpdateParameterInfo()` is false there, and the pool keeps the names
it was declared with.

Verified against real Reaper in both formats (`pnpm reaper:params` / `reaper:params-clap`), and by autoloading a ROM
file (`reaper:params-autoload`, and `reaper:win-params` on Windows; section 6). Section 1 describes DPF as it stood
before the fork and section 2 what the formats allow; sections 3-5 describe the design as built, and section 9
records where the build diverged from the original plan and why.

## 1. Why upstream DPF could not do it

Four facts, all in DPF as it stood before the fork's changes (section 4); each link shows where that code
stands in the fork now:

1. **Count is frozen at construction.** [DistrhoPlugin.cpp:43-59](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPlugin.cpp#L43-L59)
   does `new Parameter[parameterCount]` once. RetroPlug passed `1` (its constructor,
   [PluginDSP.cpp:135](../packages/native/plugin/PluginDSP.cpp#L135), now declares the fixed pool,
   `kParameterCount`).
2. **`initParameter` is called exactly once per index**, in the `PluginExporter` constructor
   ([DistrhoPluginInternal.hpp:406](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginInternal.hpp#L406)).
   There was no re-init path (the fork adds `reinitParameters`).
3. **Nothing can mutate a `Parameter` afterwards.** `pData` is private with only `PluginExporter` as
   friend ([DistrhoPlugin.hpp:457-458](../deps/dpf.js/deps/dpf/distrho/DistrhoPlugin.hpp#L457-L458)),
   and the `PluginExporter::getParameter*` accessors are not virtual.
4. **No backend ever signals a parameter-list change.** VST3 calls `restart_component` with only
   `V3_RESTART_PARAM_VALUES_CHANGED` / `V3_RESTART_LATENCY_CHANGED`
   ([DistrhoPluginVST3.cpp:1172](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginVST3.cpp#L1172),
   [:2163](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginVST3.cpp#L2163)), never
   `V3_RESTART_PARAM_TITLES_CHANGED`. CLAP sends only
   `CLAP_PARAM_RESCAN_VALUES|CLAP_PARAM_RESCAN_TEXT`
   ([DistrhoPluginCLAP.cpp:1804](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginCLAP.cpp#L1804)).
   The fork adds both signals.

The good news, and what makes this a small feature: **both backends already read the descriptor live
on every host query.** CLAP `getParameterInfo`
([DistrhoPluginCLAP.cpp:1158](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginCLAP.cpp#L1158)) and
VST3 `getParameterInfo`
([DistrhoPluginVST3.cpp:1733](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginVST3.cpp#L1733)) both
call `fPlugin.getParameterName(index)` at query time. Only the mutation path and the invalidation
signal were missing.

## 2. What the formats actually allow

This constrains the design more than anything else.

| Change | CLAP | VST3 |
|---|---|---|
| name / short name / unit | `CLAP_PARAM_RESCAN_INFO`, live, plugin stays active | `V3_RESTART_PARAM_TITLES_CHANGED`, live |
| hidden flag | `CLAP_PARAM_IS_HIDDEN` + `RESCAN_INFO`, live | `V3_PARAM_IS_HIDDEN` + titles-changed, live |
| value display text | `CLAP_PARAM_RESCAN_TEXT`, live | re-read via `getParameterStringForValue`, live |
| min / max / stepped | `CLAP_PARAM_RESCAN_ALL`, **requires deactivation** | invisible: VST3 is normalised 0..1, DPF converts |
| add / remove a parameter | `CLAP_PARAM_RESCAN_ALL`, **requires deactivation** | needs `kReloadComponent`; hosts handle it badly, orphans automation |

Sources: [clap/ext/params.h:253-289](../deps/dpf.js/deps/dpf/distrho/src/clap/ext/params.h#L253-L289)
(`RESCAN_INFO` explicitly covers name / module / is_hidden and "takes effect immediately";
`RESCAN_ALL` "can only be used while the plugin is deactivated") and
[travesty/edit_controller.h:73-79](../deps/dpf.js/deps/dpf/distrho/src/travesty/edit_controller.h#L73-L79).

Note also that DPF's VST3 backend **already** exposes `130 * 16` hidden MIDI CC parameters via
`IMidiMapping` ([DistrhoPluginVST.hpp:72-73](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginVST.hpp#L72-L73)),
so raw CC automation already works in VST3 hosts. This feature is about **naming and curation**, not
about enabling CC control.

## 3. Design

### 3.1 The contract: fixed pool, mutable descriptors

The plugin declares a **fixed maximum pool** of parameters at construction and never changes the
count, the order, the symbols, the ranges or the hints. What changes per ROM is the **descriptor**:
`name`, `shortName`, `unit`, `description`, and a hidden flag.

Reasons, in order of weight:

- Both formats can do descriptor changes **live**; neither can change the count without deactivating
  (CLAP) or reloading the component (VST3).
- **DPF's state save/restore is keyed by parameter symbol** in both backends
  ([CLAP:1770](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginCLAP.cpp#L1770),
  [VST3:1126](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginVST3.cpp#L1126)). Stable symbols are
  what make a saved DAW project round-trip. CLAP additionally puts the symbol in `info->module`, and
  `clap_id` is the parameter index, so both must stay put.
- Unused slots being *hidden* rather than *absent* is the behaviour the feature actually wants.

So: a slot that is unused for the current ROM is hidden and named generically; a slot in use gets the
ROM's name for that CC.

### 3.2 Re-declare and diff

Rather than adding a pile of per-field setters, `initParameter` stays the single source of truth. The
plugin calls one method; DPF re-runs `initParameter` and works out what changed.

```
Plugin::requestParameterInfoUpdate()      // plugin -> DPF, any thread
  -> backend defers to its main thread
  -> PluginExporter::reinitParameters()   // re-runs initParameter into a scratch Parameter,
                                          // diffs against live, applies the safe fields,
                                          // returns a change mask
  -> backend maps the mask to the format's notification
```

`reinitParameters()` classifies each index:

- **Descriptor change** (`name` / `shortName` / `unit` / `description` / the `kParameterIsHidden`
  bit): applied immediately, contributes `kParameterInfoChanged`.
- **Structural change** (`symbol`, `designation`, `groupId`, `ranges`, `enumValues`, or any hint other
  than `kParameterIsHidden`): **not applied**, and refused for the whole index so a mixed edit cannot
  half-apply. Logged via `d_stderr2`, contributes `kParameterInfoRefused`. Structural changes are a
  contract violation for this feature, and silently applying them would desync the audio thread (see
  3.3) and reinterpret recorded automation.

Rejecting rather than supporting structural changes is deliberate: supporting them means a
deactivate/reactivate cycle on CLAP and a component reload on VST3, which is a much larger feature
with a much worse user experience. If it is ever needed, it is a follow-up, not part of this.

### 3.3 Threading and RT safety

The audio thread reads `hints` and `ranges` during parameter-change handling
([DistrhoPluginVST3.cpp:729-760](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginVST3.cpp#L729-L760)).
It never reads the name strings. That split drives two rules:

1. **`hints` and `ranges` are immutable for the life of the instance.** This is what makes the
   structural-change rejection in 3.2 load-bearing rather than pedantic.
2. **The hidden flag does not live in `hints`.** `kParameterIsHidden` inside `hints` stays the
   static, init-time declaration. The dynamic hidden state goes in a separate
   `std::atomic<bool>` side array in `PrivateData`, read only by the two backends' `getParameterInfo`.
   Toggling a bit inside `hints` would be a data race on a word the audio thread reads, and this repo
   gates on ThreadSanitizer ([tools/run-sanitizer.sh](../tools/run-sanitizer.sh)) - a "benign" race
   is still a failed run.

String mutation happens on the main thread only, and both formats specify their `get_info` query as
main-thread, so there is no reader to race with.

CLAP already has the deferral machinery: `fHostExtensions.threadCheck->is_main_thread()`,
`fHost->request_callback()` and `clap_plugin_on_main_thread` -> `PluginCLAP::onMainThread()`. The
latency path at [DistrhoPluginCLAP.cpp:1424-1466](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginCLAP.cpp#L1424-L1466)
is the exact pattern to copy: do it now if already on the main thread, otherwise set a flag and
request a callback.

VST3 has no equivalent hop. `restart_component` is called from the host's own main-thread calls
today. The request will be latched into an atomic flag and flushed from the next main-thread entry
point (`setState`, `getState`, `set_component_handler`, or the edit controller's parameter queries),
which is sufficient for RetroPlug because the trigger is always a `setState` or a UI-thread project
change.

### 3.4 Separate-controller mode

`DPF_VST3_USES_SEPARATE_CONTROLLER` is 1 only when `DISTRHO_PLUGIN_HAS_UI == 1 &&
DISTRHO_PLUGIN_WANT_DIRECT_ACCESS == 0`
([DistrhoPluginVST.hpp:30-34](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginVST.hpp#L30-L34)).
RetroPlug sets `DISTRHO_PLUGIN_WANT_DIRECT_ACCESS 1`
([DistrhoPluginInfo.h:56](../packages/native/plugin/DistrhoPluginInfo.h#L56)), so it is 0 and there
is a single `PluginExporter` answering both the component and the controller.

In separate-controller mode the controller is a **different plugin instance** that never sees the ROM
change, so its names would not update. That mode is **out of scope**: guard the feature with
`#if DPF_VST3_USES_SEPARATE_CONTROLLER` + `#error`, so anyone enabling both gets a compile failure
instead of a silent half-feature.

## 4. DPF fork changes

The fork already carries feature commits (`feat(dnd)`, `feat(filebrowser)`), so this is the
established place for it. Everything is gated behind a new opt-in macro defaulting to 0, so every
other DPF plugin is bit-identical.

| File | Change |
|---|---|
| [DistrhoPluginChecks.h](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginChecks.h) | `#define DISTRHO_PLUGIN_WANT_DYNAMIC_PARAMETERS 0` default, next to the existing `DISTRHO_PLUGIN_WANT_PARAMETER_VALUE_CHANGE_REQUEST` at [:80-82](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginChecks.h#L80-L82). |
| [DistrhoPlugin.hpp](../deps/dpf.js/deps/dpf/distrho/DistrhoPlugin.hpp) | `bool canUpdateParameterInfo() const noexcept;` + `bool requestParameterInfoUpdate() noexcept;`, modelled on `canRequestParameterValueChanges` / `requestParameterValueChange` at [:187](../deps/dpf.js/deps/dpf/distrho/DistrhoPlugin.hpp#L187) and [:196](../deps/dpf.js/deps/dpf/distrho/DistrhoPlugin.hpp#L196). Doc comment states the fixed-pool contract. |
| [DistrhoPlugin.cpp](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPlugin.cpp) | Two-line forwarders into `pData`. |
| [DistrhoPluginInternal.hpp](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginInternal.hpp) | `typedef bool (*parameterInfoChangedFunc)(void* ptr);` alongside [:52-54](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginInternal.hpp#L52-L54); the callback field + `std::atomic<bool>` hidden side array in `PrivateData`; a **defaulted trailing** 5th `PluginExporter` ctor param at [:368-372](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginInternal.hpp#L368-L372); and `reinitParameters()` returning the change mask. |
| [DistrhoPluginCLAP.cpp](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginCLAP.cpp) | Thunk + main-thread deferral copying the latency pattern; `onMainThread()` flush; `rescan(CLAP_PARAM_RESCAN_INFO\|CLAP_PARAM_RESCAN_TEXT)`; map the hidden state to `CLAP_PARAM_IS_HIDDEN` in `getParameterInfo`. |
| [DistrhoPluginVST3.cpp](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginVST3.cpp) | Thunk + latched flag flushed on the next main-thread entry; `restart_component(V3_RESTART_PARAM_TITLES_CHANGED)`; map the hidden state to `V3_PARAM_IS_HIDDEN` in `get_parameter_info`; the separate-controller `#error` guard. |
| Other backends | **No edit.** The defaulted ctor param means LV2 / VST2 / AU / JACK / Carla / the two static exporters compile untouched, which keeps upstream merges clean. |

`kParameterIsHidden` was honoured **only** by the LV2 ttl exporter
([DistrhoPluginLV2export.cpp:964](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginLV2export.cpp#L964)).
Mapping it in CLAP and VST3 ([DistrhoPluginCLAP.cpp:1187](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginCLAP.cpp#L1187),
[DistrhoPluginVST3.cpp:1823](../deps/dpf.js/deps/dpf/distrho/src/DistrhoPluginVST3.cpp#L1823)) is a small standalone improvement,
so it landed as its own commit before the dynamic part, since it is useful with or without this feature.

LV2 is not fixable and should be documented as such: its control ports are baked into the static
`.ttl` at build time. LV2 builds get the generic pool names.

## 5. RetroPlug changes

Per the spec thesis, native owns bytes and TypeScript owns meaning: the CC map is meaning.

**The pool.** `PluginDSP` declares `1 + kMaxSystems * kCcSlotsPerSystem` = `1 + 4 * 160` = **641**
parameters. Symbols are `gain`, then `sys1_cc1` .. `sys4_cc160`. Every slot is `0..127`,
`kParameterIsInteger | kParameterIsAutomatable`. Default names are `"1: CC 1"` etc, hidden until
claimed.

160 is sized from the real CC tables, not guessed: the largest ROM in the set is BlipToaster's VRC7
build at **137** lanes (12 channels), then MMC5 106, VRC6 103, N163 101, S5B 95, the 2A03 core 65, and
mGB 24. `pnpm test midi/parameterMap` fails the build if any table outgrows the budget, since the
projection would otherwise truncate silently. **Changing `CC_SLOTS_PER_SYSTEM` shifts host
automation** on systems 2-4, whose pool indices are `system * CC_SLOTS_PER_SYSTEM` (symbols are
derived from `(system, n)` so DPF's own state restore survives, but CLAP's `clap_id` and VST3's
`param_id` are the flat index), so it is deliberately generous rather than tight.

**A placeholder keeps its range.** The control plane projects the map over every slot (`systems.slotView()`), so a
placeholder, a system whose pack is missing, reserves its pool range and claims no lane (it has no roles), and a later
system's lanes, and its pre-routing channel, stay where they are while the pack is missing: a DAW's automation stays on
its system, and the pack's arrival fills the range in place. A swap that adds lanes is not re-declared to the DAW until
something re-reads `__rp_parameterMapJson`
([07](07-remaining-work.md#downloadable-packs)).

**The map.** [parameterMap.ts](../packages/retroplug/src/parameterMap.ts) holds one `RomSpec` per ROM
build: its voice names per 0-based MIDI channel, and every CC it responds to with the channels that
accept it. `expandRomSpec` turns that into one lane per (CC, channel), named `"<Voice> <Control>"`.
The tables are transcribed from each ROM's own documentation - mGB's from the MIDI implementation map
in trash80/mGB's README, BlipToaster's from the per-chip tables in its `docs/chips/*.md`, each of
which lists every CC that build responds to and on which channels.

Two things are deliberately excluded from every table: the RPN bend-range handshake (CC101/100/6/38
is a three-message sequence, not a value) and the channel-mode messages (CC120 All Sound Off, CC121
Reset All Controllers, CC123 All Notes Off) - automating a panic message is actively harmful.

**Chip-global controls get one lane, not one per voice.** VRC7's custom patch is a single shared user
instrument (OPLL has only one), and the S5B envelope and noise generator are chip-wide. A `shared`
flag on the CC spec emits one un-prefixed lane addressed on the first channel that owns it.

**There is no LFO lane.** BlipToaster dropped its software vibrato/tremolo LFO (2026-10-22): CC76-79
do nothing, and CC1, an alias of its vibrato depth, is unassigned on the VRC7 FM and S5B voices.
Vibrato and tremolo are the DAW's to play, as pitch bend and CC7, so no table carries those CCs.

**Which BlipToaster build.** Only one expansion chip can be active at a time, so each is a separate
`.nes` with its own CC set. The ROM provider records it as `chip` on the system's `bliptoaster` role,
which is where the projection reads it.

**The iNES header cannot answer this.** The base 2A03 build takes FME-7 (69) for kit banking alone,
which is also the Sunsoft 5B mapper, and the two ROMs are byte-identical across all 16 header bytes,
the same size, and not iNES 2.0 (so there is no submapper to split them); their bodies differ in
~16.7 KB. Nor is there anywhere safe to add one: bytes 12-15 trip the "DiskDude!" heuristic in
loaders that implement it (byte 7's high nibble is discarded, so mapper 69 reads as 5), and adopting
iNES 2.0 for its submapper field re-reads bytes 9 and 10 with different meanings. So the identifier
lives in the ROM's own SIG block instead, and
`retroplug/ts/romDetect.ts` in BlipToaster's repo reads three sources in order:

1. **The SIG chip tag.** 4 bytes of NUL-padded ASCII at `+14` from the `bliptoaster` marker, at a
   fixed offset inside the `0x150` prefix everything already reads. `sig.s` bakes it from the same
   `USE_*` switches that select the audio driver (`ca65` receives them too), so it cannot drift from
   the chip actually compiled in. `$FF` means a ROM built before the field existed.
2. **The on-screen chip label**, for those older ROMs. `blit_str(0, 1, AUDIO_CHIP_NAME)` in the ROM
   repo's `src/ui/ui.c` prints it in the monitor header, and it is a plain NUL-terminated ASCII
   literal in RODATA, so an untagged ROM still states which chip it drives. Two details make it exact
   rather than a substring guess: the **scan bound is enforced by the ROM's build** (its linker config
   gives PRG a hard `start = $8000, size = $4000`, with the DMC kit banks from file offset `$4010`, so
   every string literal in the main window is inside `$10..$4010` or the link fails - that is
   `BLIPTOASTER_CHIP_SCAN_LEN`), and the **NUL terminator is required**, which picks the chip label
   over the `"VRC7 PATCH"` heading that shares the VRC7 tag and makes a chance hit in 6502 code
   vanishingly unlikely. A ROM naming two different chips reports no match rather than picking one.
3. **The iNES mapper**, when the caller holds only a prefix: 5 MMC5, 19 N163, 24 VRC6, 85 VRC7, and
   69 to `2a03` - the subset that can never be wrong, since the 2A03 CC set is a strict subset of
   S5B's.

Only source 2 costs a deeper read, so `readRoleHeader`
([systemsStore.ts](../packages/retroplug/src/systemsStore.ts)) reads in **tiers**, the same shape
`classifyRom` uses: the short prefix first, and the `0x4010` read only when `needsChipLabelScan` says
this is a BlipToaster ROM with no tag. Sega still always takes its deep read (smsggdj's marker is at
`$3640`); no other NES cart pays one. One read at construct, not on the classify path.

**The seam.** `PluginDSP` polls a new `__rp_parameterMapJson` global in `updateParameterMap()`
([PluginDSP.cpp:593-622](../packages/native/plugin/PluginDSP.cpp#L593-L622)), called right after
`updateLatency()` polls `__rp_syncLatencyMs`
([PluginDSP.cpp:581-585](../packages/native/plugin/PluginDSP.cpp#L581-L585)) - that is, after
`setState` and on `activate` - and from the editor's idle (section 9), where the latency is re-read beside the map
(a live pack load from the editor reaches neither of the first two) and reported to the host only when the frames moved
([LatencyReport.hpp](../packages/native/plugin/LatencyReport.hpp): the first call always reports, an equal one is
skipped, and DPF's `setLatency` only stores the value, so skipping an equal store changes nothing a host reads). If the
map's JSON differs from the cached copy it stores the new descriptors and calls `requestParameterInfoUpdate()`.
`initParameter` then reads from that cached copy, which is what makes the DPF re-declare/diff loop work. The latency
report asks the STORED `lsdj-sync` mode, not one a controller app forces: no plugin binary's product list (the DPF JACK
standalone's included) carries `launchpad` or
`lsdj-launchpad`, so nothing can force one there; a control surface joining the plugin's list must make the report ask
the mode the controller placer forces.

**Writing values.** A DAW parameter write in `setParameterValue` is stored, and `run()` turns each
claimed slot whose value moved into a synthesised CC at frame 0, staged into the engine after the
real MIDI ([PluginDSP.cpp:336-356](../packages/native/plugin/PluginDSP.cpp#L336-L356)). Values
arrive on the audio thread already, so this is the existing path with a different source.

**Persistence.** Parameter *values* are host-owned and symbol-keyed, so they need nothing from us.
The map is derived from the project (role + ROM), so it also needs nothing. A **user-editable**
override would live in the project JSON, and per the config-migration rule that means bumping
`K_PROJECT` and adding one raw `(obj) => obj` step to `PROJECT_MIGRATIONS` in
[projectConfig.ts](../packages/retroplug/src/projectConfig.ts). Treat the override as a follow-up.

## 6. Verification

- **`pnpm test midi`** covers the TS projection
  ([test/midi/parameterMap.test.ts](../packages/retroplug/test/midi/parameterMap.test.ts)): slot
  arithmetic, the per-system cap, and the routing-reachability rule.
- **`pnpm test:plugin`** runs `retroplug-dynparams-test`
  ([test/plugin/DynamicParameters.test.cpp](../packages/native/test/plugin/DynamicParameters.test.cpp)),
  which drives `reinitParameters()` directly over a toy plugin with no plugin format built at all.
  It pins the classifier and, critically, that toggling hidden never writes `Parameter::hints`.
- **Real hosts, autoloaded.** `pnpm reaper:params-autoload` (and `pnpm reaper:win-params`, its Windows twin through
  [tools/run-reaper-params.ps1](../tools/run-reaper-params.ps1)) autoloads mGB's own ROM file
  (`packages/mgb/rom/mGB.gb`) through a hand-written thin `.rplg` (no `roles` key, so loading it re-runs the ROM
  providers - the detection chain under test) and asserts the host reports mGB's lanes: one of each voice, and the
  WAV voice's own names for CC 1 and CC 2. Deterministic, no mouse, and the one params path Windows runs. Point
  `RP_PARAMS_ROM` at another ROM, with `RP_PARAMS_EXPECT_LANES`, to check its table. Until the Mesen pack left this
  tree, the leg autoloaded BlipToaster's VRC7 build on it; no real-host check reaches a NES cart's per-chip tables
  now.
- **Real hosts, re-labelling.** `pnpm reaper:params` (VST3) and `pnpm reaper:params-clap` (CLAP), both
  [tools/run-reaper-params.sh](../tools/run-reaper-params.sh) (the CLAP leg sets `RP_PARAMS_FORMAT=clap`), insert
  RetroPlug with no project, read every parameter name through ReaScript, click-load mGB **through the UI**,
  and re-read: the names must become mGB's map, `"1: CC 1"` must be gone, and the count must not have
  moved. This is the only check that proves a host acts on the flag the plugin raises, and loading
  through the UI also covers the editor idle poll. All three are in
  [run-reaper-suite.sh](../tools/run-reaper-suite.sh) as `params-vst3` / `params-clap` / `params-autoload`;
  none is in CI (they need a full DAW + X stack).
- Run the re-labelling check per format (VST3 and CLAP): the two take different paths in DPF. The format is requested by
  its **prefixed** name (`"CLAPi: RetroPlug"`) and then re-checked against what Reaper actually loaded. A bare
  `"RetroPlug"` let Reaper pick VST3 for both legs, so the CLAP run was silently a second VST3 run that still reported
  PASS.
- **`tools/run-sanitizer.sh thread`** passes, but note what it does *not* cover: it builds and runs
  `retroplug-host`, which does not link DPF, so it never exercises this code. The guard for the
  `hints` invariant in 3.3 is the Catch2 case above, not TSAN.

## 7. Risks and open questions

- **Host compliance varies.** `kParamTitlesChanged` is advisory. Reaper and Bitwig honour it; some
  hosts cache parameter names until the plugin is reinserted. The Reaper check in section 6 proves
  one host, not all. Worst case is stale names, never a crash, and the values keep working.
- **Automation follows the slot, not the name.** If a user automates `sys1_cc4` under mGB and then
  loads BlipToaster, the lane keeps controlling slot 4, which is now a different CC. That is inherent
  to a fixed pool and should be called out in the UI, not engineered around.
- **The pool is large, and hidden is only a hint.** 641 parameters, of which a typical single-system
  2A03 project claims 65. Hosts that honour `CLAP_PARAM_IS_HIDDEN` / `V3_PARAM_IS_HIDDEN` show only
  the claimed ones; hosts that ignore it list all 641. pluginval passes both formats at this size and
  Reaper is unbothered (its VST3 view is 2725, since DPF already prepends 2081 internal MIDI CC
  parameters), but a host with a tighter parameter budget is untested.
- **Upstream divergence.** This is the fork's third feature commit. Keeping the ctor parameter
  defaulted and every edit behind `DISTRHO_PLUGIN_WANT_DYNAMIC_PARAMETERS` keeps the merge surface at
  two backend files. Worth offering upstream.

## 8. Sequencing

Landed in this order, each a commit that builds and passes on its own. The first four are in the DPF
fork, the rest here.

1. DPF: map `kParameterIsHidden` to `CLAP_PARAM_IS_HIDDEN` and `V3_PARAM_IS_HIDDEN`.
2. DPF: the macro, the `Plugin` API, the `PrivateData` fields, `reinitParameters()` and its diff
   classifier.
3. DPF: CLAP wiring (deferral + rescan).
4. DPF: VST3 wiring (latched flag + titles-changed) and the separate-controller guard.
5. RetroPlug: the mGB and BlipToaster CC tables plus the TS projection.
6. RetroPlug: the pool, the `__rp_parameterMapJson` seam, the editor idle poll, and
   `setParameterValue` to synthesised CC.
7. `retroplug-dynparams-test`, then `run-reaper-params.sh` for both formats and the suite entry.

## 9. Where the build diverged from the plan

- **Enum values are structural, not a descriptor.** The plan applied them under a
  `kParameterTextChanged` flag. They cannot be: VST3 derives `step_count` from `enumValues.count`, and
  CLAP's `IS_STEPPED` is on its critical list needing `RESCAN_ALL`. Applying them live would leave a
  host with a stale step count. The separate text flag went with them; a change now notifies with
  `RESCAN_INFO|RESCAN_TEXT` unconditionally, which is what DPF already does elsewhere and is cheap.
- **A refusal is whole-index.** The plan did not say what happens to the descriptor fields of an index
  whose ranges also moved. They are dropped, so a mixed edit cannot half-apply.
- **The pool went to 160 slots per system, and the tables are complete rather than curated.** The
  first cut shipped 16 slots and a hand-picked ~16-entry table per ROM, which dropped most of what
  BlipToaster exposes (the Pulse MOD hack, fine bend, the Wave Traveler, the envelope/length block,
  the DMC address override) and could not represent VRC7 at all. Re-done from each ROM's own
  per-chip CC tables: every CC a build responds to, on every channel that accepts it, minus the RPN
  handshake and the channel-mode messages. See section 5 for the sizing and the index-shift hazard.
- **Slots are only claimed when the routing can reach them.** Not in the plan at all, and it turned out
  to matter: a parameter write becomes an ordinary staged CC, so `FourChannelsPerInstance` cannot
  address a ROM's fifth voice and the one-channel modes reach only its first. Those slots stay
  unclaimed rather than pretending to work.
- **The editor idle poll.** The plan polled only from `setState` and `activate`, which misses the main
  case: a ROM loaded through the UI never passes through `setState`. `SharedDSP` gained a
  `pollParameterMap` hook the editor drives from `uiIdle`.
- **The build is declared by the ROM, not inferred from its mapper.** The first cut used the iNES
  mapper and shipped mapper 69 as a documented ambiguity, since the base 2A03 and S5B builds are
  header-identical. That closed in two steps. First without touching the ROM: each build prints its
  chip in its own monitor header, and that label is plain NUL-terminated ASCII the linker pins inside
  the PRG region, so a deeper prefix was enough. Then properly, by adding a 4-byte chip tag to the SIG
  block (`SIG_SIZE` 16 -> 20), which puts the answer at a fixed offset inside the short prefix and
  stops the primary path depending on a UI string. Both earlier sources remain, in order: the label
  serves ROMs built before the tag, the mapper serves a short read. See section 5.
- **TSAN does not cover this.** See section 6.
