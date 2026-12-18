# RetroPlug SDL standalone — status, gaps, and future work

`retroplug-sdl` ([packages/native/sdl/main.cpp](../packages/native/sdl/main.cpp)) is a DPF-free SDL2 host for
the RetroPlug standalone. It reuses the whole core (backend + txiki runtime + LVGL UI bundle) and replaces
only the DPF/pugl window+audio+input shell with SDL2. It exists because DPF's standalone (`retroplug-jack`)
needs X11/pugl, which rules out framebuffer-only targets (e.g. muOS handhelds — fbdev + Mali EGL, no X11);
SDL2 drives those via its own video backend. **Goal: make `retroplug-sdl` the primary standalone; keep
`retroplug-jack` around for debugging DPF/plugin behaviour.**

> **Release readiness:** the open bugs and gaps that block swapping this in for the DPF standalone are
> tracked as a checklist in [sdl-release-readiness.md](sdl-release-readiness.md). Tick items there as they land.

## What the SDL host already does

- Full control-plane + React/LVGL UI on one shared `TjsHostRuntime` (same graph as the plugin), embedded
  CP/UI bytecode bundles, the `__rp_mountUI` / `__rp_ready` boot.
- SDL2 window; software blit of the LVGL buffer with dirty-region present; SDL drives GLES2 internally.
- SDL audio callback → the multi-out `engine.processBlock` (2/4/6/8 device channels per the Out Channels
  knob); MIDI-clock-derived transport; live sample-rate/block-size/channels reconfigure (Settings → Audio,
  saved in `config.json`'s `audio` section).
- Input: keyboard + mouse (incl. wheel → scroll the hit-tested container) → LVGL indevs + the `key` bus;
  gamepad (`GamepadManager`) → menu nav + game input.
- On-screen LVGL **file browser** (no dependence on OS dialogs), **Exit** menu row, `openPath`, window title.
- Optional Linux RT audio thread (SCHED_FIFO + core affinity), for headroom on constrained devices.

It is **not** strictly a subset of the DPF standalone — it *adds* the on-screen file browser, the RT audio
thread, live audio reconfigure, and dirty-region present.

## Gaps vs the DPF/JACK standalone (to reach parity)

### P1 — MIDI input — ✅ DONE
Implemented via RtMidi ([MidiStream](../packages/midi/native/src/midi/MidiStream.hpp)) - virtual `RetroPlug In`
port + selected hardware input(s) → a ring (producers serialized; the audio-thread drain stays lock-free) → `engine.stageMidi`.
Hardware-verified (virtual ports open on ALSA, keyboard input fixed). Follow-ups: hotplug (ports scanned once
at startup, and re-scanned on a device pick) and a real sub-block frame offset (staged at frame 0 today).

Original design notes below (kept for reference):

No MIDI source at all (SDL2 has no MIDI). Blocks **mGB** (the GB MIDI synth is unplayable without it), NES
MIDI-driven ROMs, and every LSDj MIDI-sync/map/passthrough mode. Plugin reference: `PluginDSP::run` stages
host MIDI via `engine_.stageMidi(frame, bytes)` ([PluginDSP.cpp:163](../packages/native/plugin/PluginDSP.cpp#L163)).

**Decision: RtMidi** (vendored), behind `packages/midi`'s `MidiBackend`/`MidiStream` seam (formerly the shell's
`MidiIo`): cross-platform (ALSA seq / JACK on Linux, CoreMIDI on mac, WinMM/WinRT on Windows), small, permissively
licensed, still maintained, and it supports **virtual ports** on ALSA/CoreMIDI. (PortMidi is older/C/polling and less maintained; a DIY per-OS
implementation isn't worth it when RtMidi is exactly that abstraction.)

Design:
- **Input**: `RtMidiIn` callback (its own thread) pushes `{arrival, bytes}` into a ring (one callback thread per open port, so
  producers serialize on a mutex; the drain stays lock-free); the
  audio callback drains it at block start and stages via the existing control→audio MIDI ring (`stageMidiIn`,
  NOT `stageMidi` directly — RtMidi is cross-thread). Frame offset can be approximate (live hardware MIDI
  jitters anyway; block-quantized is fine).
- **Ports** — create a virtual `RetroPlug` in+out port on Linux/mac (DAWs/controllers connect like the plugin
  does in a host) and auto-connect hardware inputs (USB-MIDI on handhelds). Windows has no virtual ports → open
  a hardware port (or defer).
- Where there's genuinely no MIDI source, an on-screen keyboard is a later nicety.

### P2 — MIDI output — ✅ DONE
The audio callback (`ProductAudioClient::render`, which `AudioHost`'s pull calls) drains `engine.midiOut()` to the
shared MIDI stream each block (as the plugin's `run` drains it to the DAW after `processBlock`, [PluginDSP.cpp](../packages/native/plugin/PluginDSP.cpp)) and mirrors it
to the selected hardware output port, if any. It sends each message at once, its frame in the block dropped
(RtMidi's out takes no timestamp), where the plugin hands the DAW each at its frame; scheduling it is the
standalone's own work ([07-remaining-work.md](../spec/07-remaining-work.md)). Hardware-verified: LSDj
Master-Sync clock (`0xF8`) reaches `aseqdump`.
`RETROPLUG_MIDI_LOG` dumps in + out bytes. Its out line is written where the write happens: inline on
the caller's thread for a facet whose caller is the JS thread, and by each hardware output's writer in the
standalone's `Threaded` stream, whose line names the port (two ports sending the same bytes are two lines). The
virtual output has no writer there (its send stays on the audio callback, where building the line would allocate), so
its bytes are not dumped: select a hardware port to see what the standalone sends.

### MIDI device selection: ✅ DONE (per project, since F5b)
`Settings > MIDI` edits a PROJECT's `midi` section, not a machine-wide setting: an inputs checklist plus "All
devices", an outputs checklist, and the entries that are no longer here as `"<name> (missing)"`. The stream
(`MidiStream`, [packages/midi](../packages/midi)) merges every selected input into the one host MIDI in and
mirrors to every selected output, on top of the always-present virtual `RetroPlug In`/`Out`; a change applies at
once (a section write marks the project dirty) and never stops audio - the outputs are an immutable set swapped
through an epoch handshake, and an input's port cancels its own callback as it closes. Port names are matched
across machines by [portMatch.ts](../packages/midi/ts/portMatch.ts) (exact first, then ALSA's `client:port`
numbers, RtMidi's WinMM trailing index, CoreMIDI's repeated name, spacing - and only on a UNIQUE match), so a
project saved on one rig finds its ports on another; a name that resolves to nothing stays saved, opens nothing
and shows `(missing)`. The control surface's claimed pair shows as `(control surface)` and is never opened by the
stream. The three hooks are `__rp_midiDescribe` / `__rp_midiState` / `__rp_midiApply` (bound only in the SDL host,
so the plugin - which gets MIDI from the DAW - hides the submenu), the state hook answering what the stream holds
right now (what is open and the control surface's pair) as member reads alone, so the rows follow a claim with no
listing of the machine; Rescan re-resolves against a fresh listing, and opening the submenu does the same, as does
a project load. `RETROPLUG_SDL_MIDI_LIST` dumps the enumerated device names, and `RETROPLUG_MIDI_LOG` the bytes.

### P3 — File drag-and-drop — ✅ DONE
`handleEvents` translates SDL's drag-and-drop onto the App's `file-drop` channel (load / cold-boot-replace a
tile / pair a `.sav`), mirroring [PluginUI.cpp:392-400](../packages/native/plugin/PluginUI.cpp#L392). SDL2's
`SDL_DropEvent` carries no coordinates (`x`/`y` are SDL3-only) and one path per event, so the host batches
`SDL_DROPFILE`s across `SDL_DROPBEGIN`→`SDL_DROPCOMPLETE` into one newline-joined string (so a ROM+`.sav` pair
arrives together) and reads the cursor via `SDL_GetMouseState` for the tile hit-test (best-effort — the WM may
not feed SDL a `MOUSEMOTION` during an external drag; a stale/missed coord just falls back to the focused tile).
Desktop-only — the muOS handheld has no file manager. The JS routing (`resolveDropAction` + `hitTestTile`) is
unchanged and already covered by `test-ui/file-drop.test.ts`.

### P4 — Host transport / tempo — ✅ DONE
The audio callback derives the host transport from incoming MIDI real-time bytes; before this it was the hardcoded
`setBpm(120)`/`setTransport(true)`. A small audio-thread-only estimator (`MidiClockSync`) reads the drained
MIDI: `0xF8` clock pulses feed a windowed 24-PPQN tempo estimate (BPM = 60·sr·pulses / (frames·24), measured
in audio frames since RtMidi timestamps are discarded), and `0xFA`/`0xFB`/`0xFC` (start/continue/stop) plus a
~0.5 s clock-presence timeout drive the playing flag — so a bare-clock master with no start/stop still plays.
With **no** external clock it falls back to the prior free-running 120/playing, so non-sync use (mGB, un-synced
LSDj) is unchanged. The real-time bytes are consumed for transport and not staged into the emulator; channel
messages (notes/CC) still stage as before.

This is all that's needed for **LSDj sync-to-external to lock**: the `rp.lsdj.sync` node regenerates its `0xF8`
serial clock from the Engine's tempo/transport with its `TickClock` / `walkTicks`
([lsdjSync.ts](../packages/lsdj/ts/lsdjSyncNode.ts), [PpqUtil.hpp](../packages/native/src/util/PpqUtil.hpp))
— it never read the raw wire clock — so feeding `setBpm`/`setTransport` (exactly as
[PluginDSP::run](../packages/native/plugin/PluginDSP.cpp#L152) does from the DAW's `TimePosition`) is the whole
job. Verified headlessly via `RETROPLUG_SDL_TEST_CLOCK=<bpm>` (synthetic clock → derived BPM within ~0.2, plus
stop + timeout-revert). Follow-up: MIDI clock has no sub-block frame offset (block-quantized, like MIDI-in).

### P5 — Multi-output audio routing — ✅ DONE
The audio callback renders through the multi-out `Engine::processBlock(frames, float* const* outputs, N)` (the same
overload + planar convention the plugin uses with its 8 outputs) into `N` planar buffers, then interleaves
frame-major (`stream[i·N + c]`) into the SDL stream. `N` is the device's output-channel count, a new **Out
Channels** knob in `Settings > Audio` (2 = stereo mix / 4 / 6 / 8 pairs), saved in the `audio` config section and
re-opened live through `AudioHost` (the audio package's `__rp_audioApply` hook - see the Driver picker below).
Default **2** is
byte-identical to the old 2-arg stereo path (zero regression); 4/6/8 opens that many device channels so the
project's **Audio Routing** modes (`2-Ch/Inst`, `1-Ch/Inst`, `Channels`, and NES-only `Pins` / `Stereo Pins`) fan real stems
to a multichannel interface. No routing plumbing was needed: `audioRouting` is wiring in the graph the
control plane publishes, and the SDL host reports the device's channel count through
`__rp_setHostOutputs(N)` (at startup, and in `reconfigureAudio` once the device reopens), so `buildGraph`
wires each mode across those N channels
(with only 2, every mode collapses to pair 0, which is why it was inert before). The lane budget is
checked against the device's ACTUAL channel count, so a 4-channel pick still carries a NES's 3 mono `Pins`
lanes and falls back to stereo for its 5 `Channels` ones (and for `Stereo Pins`, which wants 6). Low priority — matters only on
desktop with a multichannel interface (a stereo device just has SDL fold the extra channels back down).
Verified headlessly with `RETROPLUG_SDL_TEST_MULTIOUT=<N>` (opens N channels, N planar buffers, runs the
interleave) + the section round-trip.

### P6 — Window resize / zoom-to-grid + close guard — ✅ DONE
**Resize:** `__rp_setWindowSize` resizes the window to the grid (multi-instance growth / zoom / layout
changes), mirroring the DPF standalone. Since SDL gives no platform resize callback, this splits into the DPF
`requestWindowSize` / `onResize` pair: `requestWindowSize` (the seam) records the request + `SDL_SetWindowSize`s
the window; `SDL_WINDOWEVENT_SIZE_CHANGED` → `onWindowSizeChanged` reallocs (`lv_display_set_resolution` +
realloc the DIRECT draw buffer + recreate the STREAMING texture) + emits the `"resize"` JS event so the UI
re-lays-out.

**Tiling-WM parity (Wayland/Hyprland):** the window is created **`SDL_WINDOW_RESIZABLE`** with a
`SDL_SetWindowMinimumSize(480,432)` floor (mirroring the plugin's `setGeometryConstraints`), so a tiling
compositor **tiles it like any other window instead of auto-floating a fixed-size toplevel** — a floating one
can still be drag-resized, and Hyprland's `togglefloating` flips between the two. `__rp_isWindowSizeControlled`
returns a dynamic `wmControlled` (was just `fullscreen`): it's `true` for a fullscreen handheld, and it
**latches `true`** when the compositor hands us a size we never requested before any request was honored (a
tile) — exactly `PluginUI::onResize`'s clamp detection, guarded by a `sizeHonored` latch so a floating window
that *did* honor our sizes isn't mistaken for a tiled one. When `wmControlled`, the UI fits its grid via zoom
and we stop driving `SDL_SetWindowSize` (don't fight the compositor). A stable `SDL_HINT_APP_NAME` ("RetroPlug")
sets the Wayland app_id / X11 WM_CLASS so window rules can target it. `RETROPLUG_DEBUG_RESIZE` logs every
request / WM resize.

**Fit-to-grid only runs where the request is verifiable - i.e. not on Wayland.** `wmControlled` also starts
`true` on the **Wayland** video backend. On X11, `SDL_SetWindowSize` round-trips the request and reports back
the geometry the WM actually granted (`X11_SetWindowSize` waits on the server, then sends `RESIZED` with the
real size), so a refusal is detected and adopted. Wayland has no equivalent - xdg-shell has no client resize
request at all: we commit the size we want and the compositor either follows (mutter/kwin) or keeps its own box
and **scales our now-mismatched surface into it**, sending nothing either way. Under a compositor that owns
geometry (Hyprland, sway, any tiling one) that scaling is what stretched a freshly loaded tile across the whole
window until the next real configure (a user resize) put surface and window back in step. "Honored" and
"ignored" are indistinguishable from here, so we don't guess: the compositor owns the window and the UI fits its
grid via zoom. `RETROPLUG_SDL_FIT_WINDOW=1` opts back into driving the window size on a compositor known to honor
it. Relatedly, `requestWindowSize` **clamps to the 480x432 floor before applying and recording** the request, the
way `SDL_SetWindowSize` does: a 1x/2x grid is below the floor, so applying it raw sized the LVGL surface to
something the window can never take (again: a mismatch for the compositor to scale), and the clamped size coming
back read as "a size we never asked for" - a phantom tiling takeover that killed fit-to-grid for the session.

**Close guard:** `SDL_QUIT` (window button / WM / Ctrl-C) now routes through the unsaved-changes guard
(`__rp_onCloseRequested`), a line-for-line mirror of [PluginUI::onClose](../packages/native/plugin/PluginUI.cpp#L352):
a `true` (veto) return raises the save prompt and leaves the window open (the JS overlay calls `__rp_quitWindow`
itself once the user confirms Save/Discard); a clean project quits immediately. Previously `SDL_QUIT` set
`running = false` directly and lost unsaved work (only the Exit *menu* row guarded).

Verified headlessly via the `RETROPLUG_SDL_TEST_RESIZE=WxH` and `RETROPLUG_SDL_TEST_QUIT` self-test hooks
(resize reallocs + renders a full frame at the new size; a clean-project QUIT exits without veto) plus the
existing `test-ui/resize.test.ts` + `test-ui/close-guard.test.ts` for the JS contract.

### P7 — Mouse wheel — ✅ DONE
`handleEvents` never handled `SDL_MOUSEWHEEL`, so the wheel was dead in the standalone: LVGL has no wheel
concept of its own (dpf-widgets feeds it to an ENCODER indev, which shuffles keypad-group *focus* rather than
scrolling what's under the pointer), and the DPF editor only scrolled because `PluginUI::onScroll` implements
the hit-test itself. That implementation now lives in
[LvglWheelScroll.hpp](../packages/native/src/host/ui/LvglWheelScroll.hpp) — walk the hit-tested parent chain,
scroll the first ancestor that actually overflows, 24 px per notch, `lv_obj_scroll_by_bounded` so it stops at
both ends — and all three UI hosts call it: the plugin from `onScroll`, the SDL host from `SDL_MOUSEWHEEL`,
the UI-test harness from `RenderCore::scrollAt`. Programmatic scrolling ignores `scroll-dir`, which is why
this works on the menu's inner container (it sets `"scroll-dir": "none"` to suppress desktop drag-scroll).

SDL2's wheel event carries no position (`mouseX/mouseY` are SDL3-only), so the host scrolls at the
motion-tracked cursor — the same point the pointer indev hovers with. `preciseX/Y` (SDL ≥ 2.0.18) covers
trackpads/high-resolution wheels; `SDL_MOUSEWHEEL_FLIPPED` is un-flipped.

Verified by `test-ui/wheel-scroll.test.ts` (rows move one 24 px step per notch, bounded at both ends, inert
where nothing overflows) for the shared scroll, plus the `RETROPLUG_SDL_TEST_WHEEL=<notches>` self-test hook
in `pnpm sdl:smoke` for the SDL half (a pushed motion+wheel pair reaches the handler at the tracked cursor
with its sign intact).

### N/A — DAW-only (listed for completeness)
Parameters/automation, DPF state-chunk get/setState, latency reporting, per-output labels — plugin-in-DAW
concerns the standalone doesn't need.

## Planned architecture decisions

### Audio backends: PortAudio, SDL2 audio and null: ✅ DONE (three backends, one host, since F5b)
The device is opened by `AudioHost` ([packages/audio](../packages/audio)), never by `main.cpp`, and a product's
backends are the ones its `AUDIO_BACKENDS` names (`retroplug-sdl` names `portaudio sdl`; the CLI, the headless
host and the Node addon name none and link neither). The saved choice is config.json's `audio` ROOT section -
`{ backend, driver, device, sampleRate, blockSize, outChannels }`, the backend and driver by id ("portaudio" /
"pipewire", "sdl" / "pipewire") and the device by name - and `--audio-backend` / `--block-size` /
`--render-ahead` override it for one run (a backend pin keeps a same-backend driver and device). A failed or lost
device falls to the `null` backend with a status the Settings row shows as "Muted: why"; render-ahead is
`AudioHost`'s (a render thread fills a ring in blocks, the stream opens with block 0, the pull only copies). The
PortAudio half below is unchanged in substance; the SDL2 backend is SDL's own audio (one driver at a time; its
device list is real only for the driver in force, and a stale pick warns and uses the driver's default).

Audio is driven by a **PortAudio fork with a native PipeWire host API**
(<https://github.com/tommitytom/portaudio/tree/pipewire>, vendored as the `deps/portaudio` submodule on the
`pipewire` branch) — better latency + device handling than SDL's ALSA-compat path, especially on the handheld.
PortAudio is `add_subdirectory`'d at root scope by [cmake/portaudio.cmake](../cmake/portaudio.cmake) (static) and
linked only by `retroplug-audio-portaudio`, which `retroplug-sdl` names; its CMake compiles the **ALSA**, **PipeWire**, and **JACK** host
APIs (wherever each one's dev headers are found — PipeWire from `libpipewire-0.3`, added to the host + the arm64
sysroot via [tools/arm-sysroot.sh](../tools/arm-sysroot.sh)). SDL still owns the window/video/gamepad; only
`SDL_INIT_AUDIO` + the SDL device/callback are gone.

**Backends are dlopen'd, not hard-linked.** The three Linux backends are compiled with `PA_ALSA_DYNAMIC` /
`PA_PIPEWIRE_DYNAMIC` / `PA_JACK_DYNAMIC`, so `libasound` / `libpipewire-0.3` / `libjack` are **loaded at runtime
with `dlopen`** rather than being `DT_NEEDED` entries — `readelf -d build/bin/retroplug-sdl` shows no audio lib
(only `libSDL2`; `libasound` remains only via rtmidi, which is universal). Each backend's `*_Initialize`
soft-fails (`*hostApi = NULL` + `paNoError`, which `Pa_Initialize` skips — an *error* return would abort all
audio) when its lib or daemon is absent, so **the binary launches anywhere** and simply omits the missing
backend from the Driver menu. This restores the launch-anywhere behaviour of the old SDL-audio path (SDL dlopens
its backends too), which the hard-linked PortAudio build had regressed — a PipeWire-less desktop no longer fails
to start. The dynamic loading lives in the fork (`src/hostapi/{alsa,jack,pipewire}/…`, mirroring PortAudio's own
`PA_ALSA_DYNAMIC` pattern); `PA_*_SONAME` env vars override the soname (used to test absence). `libSDL2` stays
hard-linked — it's the window/input shell.

**Driver picker (`Settings > Audio > Driver`).** The Audio submenu's first row is a driver cycler naming the
BACKEND and its driver: **Auto (PortAudio: PipeWire)**, "PortAudio: ALSA", "SDL: pipewire", ... Auto takes the
first backend the product names whose auto driver opens. Only the backend IN FORCE carries its drivers in the
host's description; a sibling's list is its library's first use, so it is fetched only by the explicit "More
drivers..." step (a builder never enumerates one: that would initialise every backend a product names, on the render
that draws the row), and a run that pins a backend offers no such step. A pick stages into the Audio draft and commits
with the same **Apply** as rate/block/channels (one stream reopen), saved in the `audio` section's
`backend`/`driver` ids. An explicit backend or driver that will not open falls back to the NULL device with a status
row ("Muted: <why>") - the Apply row stays live while muted, and that is the retry. Auto tries the product's backends
in order, which is what makes a failed open fall to the next BACKEND. **JACK is on by default** now that it's dlopen'd (no
launch penalty); **Pulse/sndio/OSS stay force-off** (`libsdl2-dev` drags in their dev libs and they'd bloat the driver
list).

**Output Device picker (`Settings > Audio > Output Device`).** Below Driver, a second cycler picks a specific
output within the selected driver - **Default** (the host API's default output, = the prior behaviour) plus each
output-capable device of that host API (a PipeWire sink, an HDMI out, a USB DAC, ...). The list comes from the host's
own description (`__rp_audioDescribe`, the backend in force's devices per driver), so it tracks the *draft* Driver,
and changing the Driver resets the device to Default (a device isn't valid across host APIs). Selected/persisted
**by name** (the `audio` section's `device`; a driver's indices aren't stable across runs) and resolved within the
chosen driver at open time by the backend itself: a name that is gone warns ("not found in the chosen driver, using
its default") and opens the default, in both backends. `RETROPLUG_DEBUG_AUDIO` lists every output device.

The render body is `ProductAudioClient::render` ([audioLoop.cpp](../packages/native/sdl/audioLoop.cpp)) - drain
the command ring, MIDI in + `MidiClockSync`, `engine.processBlock` into the planar buffers, MIDI out, then
interleave into the pull's buffer. `AudioHost` calls it from the backend's callback, or from the `null` backend's
pump thread at the block cadence when no device opens (so the emulator still advances headlessly and
`pnpm sdl:smoke`'s transport/multi-out checks pass). A reconfigure is `AudioHost`'s one sequence - stop, release,
open, prepare with what the device OBTAINED, start - keeping the `invoker.setAudioThreadOwns` handoff; a MIDI
change stops no audio. The muOS launcher passes `--block-size 1024 --render-ahead 4096` (muOS's PipeWire locks a
256-frame quantum, so blocks are rendered ahead into a ring and the callback only copies) and `--perf-defaults`
(a speed knob a project leaves at `auto` runs its fast value), and the block WINS over the saved `audio` block for that
run (E12): a Settings > Audio block pick on the handheld is saved but not used while the launcher passes the flag, and
the Settings row says so ("This run: block 1024"). The launcher also holds muOS out of idle for the life of the process
(idle would drop the CPU to 480 MHz and mute Master after 120 s without input) and exits with the app's status; a TERM,
HUP or INT to the launcher stops the app too. Verified: the smoke and the controller harness are green under the
device guard (which refuses every card node but the sequencer and the timer, and every video, serial, HID and raw-USB
node, and proves after preloading that it is live), and `pnpm sdl:pipewire` drives both real backends (an Auto leg
included) on a private PipeWire server whose wireplumber has its ALSA, v4l2 and libcamera device monitors disabled.

### File browser: the OS dialog is the default; the in-app browser is a toggle — ✅ DONE
An **in-app React/LVGL file browser** ([fileBrowserMenu.ts](../packages/retroplug/ui/screens/menu/fileBrowserMenu.ts),
rendered by the Menu component so it inherits all the keyboard/gamepad nav) is available on **every host** —
SDL *and* the DPF plugin — for both open and save (save adds a filename prompt), and is what a host with no
OS dialog helper falls back to. Backed by the cross-host
`backend.listDir(dir)` RPC ([backend.ts:53](../packages/retroplug/src/backend.ts#L53)), which now marks
directories with a trailing `/`.

- **Routing** ([useFileBrowser.ts](../packages/retroplug/ui/app/useFileBrowser.ts)): the UI installs a JS
  `__rp_openFileBrowser` that opens the overlay, overriding any native host browser. `realBackend` still calls
  that global hook + awaits `__rp_onFileBrowserResult`, so the browse crosses the control-plane↔UI **bundle
  boundary via globalThis** (module singletons don't — that's the key subtlety).
- **Toggle**: `Settings > File Dialogs` (In-App / OS Native) sets `userConfig.useNativeFileDialogs`, which
  **defaults to OS Native**; when on *and* the host provides an OS dialog, the bridge delegates to it. On a
  host with no OS dialog it stays in-app, so the default is safe everywhere.
  The OS dialog is **portable-file-dialogs** (`deps/portable-file-dialogs`, header-only) behind a shared helper,
  [`NativeFileDialog`](../packages/native/src/host/ui/NativeFileDialog.hpp) — used by **both** the SDL host and
  the DPF plugin/standalone, so they behave identically. Each host binds `__rp_openFileBrowser` to an async
  zenity/kdialog (Linux) / IFileDialog (Windows) / Cocoa (macOS) picker, polls it from its UI loop (the SDL
  frame loop / the plugin's `uiIdle`), and delivers the pick through `__rp_onFileBrowserResult`. The bind is
  gated per host on `NativeFileDialog::available()`:
  - **SDL** has no other OS dialog, so a helper-less host (the muOS handheld, a bare container) leaves the
    hook unbound and the toggle transparently stays in-app.
  - The **DPF plugin/standalone** always binds the hook and chooses at call time: pfd when a helper exists
    (it surfaces reliably even in a DAW-hosted editor, where DPF's own browser could bind the hook yet never
    show a dialog — the reported bug), else **DPF's own `openFileBrowser`**, which needs no helper
    (xdg-desktop-portal / libsofd X11) and works in the standalone. So a helper-less desktop keeps a working
    OS dialog instead of silently dropping to in-app. `USE_FILE_BROWSER` stays enabled for this fallback
    *and* because it auto-enables `DGL_USE_FILE_DROP` (drag-and-drop). Only a DAW-hosted editor on a
    helper-less host has no OS dialog (in-app) - no worse than before.
  - Headless proof of the full pfd round-trip (request→helper→parse→deliver):
    `RETROPLUG_SDL_DIALOG_SELFTEST=1` with a helper in `PATH` (a stub `zenity`/`kdialog` that prints a path
    works) → the log shows `helper available` then `picked '<path>'`.
- The old **SDL C++ browser** (`fbOpen`/`fbPopulate` + its input gating in main.cpp) has been **removed** — one
  browser implementation, and SDL keeps only `listDir`. Verified by `fileBrowser.test.ts` + the full UI suite.

Self-contained; independent of the MIDI/audio work.

## Performance notes (future work)

Profiled with the in-tree harness (`dsp-bench` under a `RETROPLUG_PROFILE` host; the `DSP_SPAN_*` trace spans, which
since B3b name each script node's span by its type). Audio-thread JS was ~0.5% of a block when this was measured,
under the DSP kernel, and B3b's protocol nodes took it under 0.2% with no allocation a block
([spec/08](../spec/08-profiling.md)): the emulator core dominates. One item stands out, most relevant on constrained
(low-power) devices:

- **Savestate-serialize spike.** `SnapshotRegistry::publishSystem`, which `Engine::processBlock` calls for each system
  of the running plan, pumps core state to the control plane on the audio thread every block (a framebuffer copy, made
  only when the core published a new frame) plus a **full savestate serialize every 0.5 s**
  (`SystemBase::publishStateSnapshot` → `captureStateSnapshot`, which runs *inside* the core
  block). For a heavy core (a NES pack's, for one) that serialize is a large periodic audio-thread spike, while it's
  consumed only **on demand** (save-state / save-project / render; nothing polls it, and a battery auto-save uses the savestate-independent `readSram`). → **On-demand / request-gated capture** (the
  control thread flags "capture now", the audio thread serializes on the next block, the caller waits ~1 block)
  removes the spike during play. Instrumented via `DSP_SPAN_PUBLISH`.

A core's own cost per block is its package's or its pack's to tune: LTO *regresses* SameBoy (a tight computed-goto
core), so it stays `-O3` no-LTO.

## Speed knobs, `auto` and `--perf-defaults`

A console can mark some of its system role's settings as speed knobs: an enum whose values are `Auto`, an exact value
and one or more cheaper ones, listed in its descriptor (`ConsoleDescriptor.speedKnobs`). The default is `auto`, and
`auto` is what a project saves, so a project made on the handheld opens exact on a desktop: the choice stays with the
host. `auto` is resolved as the graph document is built
([speedKnobs.ts](../packages/retroplug/src/graph/speedKnobs.ts)); a node only ever sees a concrete value.

- `retroplug-sdl --perf-defaults` makes `auto` mean the cheaper value for that process. The muOS launcher passes it.
- Every other host (the standalone without the flag, the plugin, the CLI, the Node host) resolves `auto` to exact.
- An offline render (`retroplug-cli render`, System > Render) always resolves `auto` to exact, on the handheld too: it
  is not deadline-bound, so it renders the reference.
- A value a project sets explicitly wins on every host.
- A knob its console marks exact-when-linked is exact for a system in a link-cable group, whatever it is set to.

The menu shows a speed knob as a plain row, `Auto` first, with no description line under it; what a console's knob
trades is described here, beside its console.

**Idle Skip (Game Boy).** On replays a verified wait loop instead of emulating it. When the CPU circles a loop that
reads only ROM, WRAM or HRAM and writes nothing, with interrupts enabled and none pending, SameBoy records one
iteration's instructions and from then on advances the clock by each recorded instruction's cycles instead of
executing it, stopping on the instruction boundary where an interrupt, a queued button or a host serial byte is due.
The replay never runs past the end of the block being rendered, and a verdict is cached by the loop's head state and
the clock speed, so a switch between normal and double speed re-verifies. It is exact in output: the same audio
register writes land at the same samples as with Off. A Game Boy on a link cable always runs Off, whatever the row
says. ([handheld-perf-design.md](handheld-perf-design.md) section 5.)

## Diagnostics

Two environment variables make a run print its own numbers. Both are off by default and both are diagnostics: neither
changes what plays, and both print to stderr, so a device run (which is killed at the end, so no destructor log would
print) carries its own evidence.

- `RETROPLUG_SDL_AUDIO_STATS=1`: `AudioHost` prints one line every few seconds with the audio thread's load, its worst
  block, the real frames/s the backend pulled and the underrun count. This is the line a device run is judged on
  ("~48k frames/s and 0 underruns").
- `RETROPLUG_IDLE_STATS=1`: `SameBoySystem` prints `[SameBoySystem] idle skip: N instructions replayed, N loops
  accepted, N rejected` every 500 blocks (about 5 s at 48 kHz and 512-frame blocks, about 10.7 s at the muOS launcher's 1024-frame blocks), per Game Boy: the Idle Skip's
  evidence on a device.

## Build / run

```bash
cmake --build build --target retroplug-sdl -j$(nproc)
# headless smoke: RETROPLUG_SDL_EXIT_AFTER_FRAMES=120 RETROPLUG_SDL_SCREENSHOT=/tmp/f.bmp ./build/bin/retroplug-sdl
```
