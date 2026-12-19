#!/bin/sh
# HELP: RetroPlug: Game Boy / chiptune multi-system emulator (LSDj, mGB, NES)
# ICON: retroplug
# GRID: RetroPlug
#
# muOS Application launcher for the SDL2 standalone (retroplug-sdl). Mirrors the
# stock muOS app launchers (e.g. Triangle / PPSSPP): muOS has already stopped its
# frontend and owns the framebuffer by the time this runs. SETUP_APP exports a
# writable HOME + XDG_CONFIG_HOME (so RetroPlug's config / SRAM persist) and runs
# SETUP_SDL_ENVIRONMENT to configure the patched SDL2 (rotation / scaler / game
# controller mapping). SDL's only video driver here is `mali` (fbdev EGL), picked
# by default; audio goes through ALSA (PipeWire's ALSA compat).

. /opt/muos/script/var/func.sh

APP_DIR="$(dirname "$0")"

# arg1 = foreground process name (muOS monitors/kills it); arg2 = "" default controller style.
SETUP_APP "retroplug-sdl" ""
SETUP_STAGE_OVERLAY

# RetroPlug is a real-time emulator. muOS Applications default to the `powersave` governor, which pins the
# Cortex-A53 at its minimum clock (~480 MHz), too slow to sustain emulation + resampling + LVGL, so the
# SDL audio callback misses its deadline and ALSA underruns (choppy / no sound). Force `performance`
# (max clock) like the emulator launchers do; muOS restores the default governor when the app exits.
for _g in /sys/devices/system/cpu/cpufreq/policy*/scaling_governor; do
	[ -w "$_g" ] && echo performance >"$_g" 2>/dev/null
done

cd "$APP_DIR" || exit 1

# Audio is PortAudio now (native PipeWire host API, ALSA fallback), not SDL. PortAudio reaches the muOS
# PipeWire daemon via its socket at $XDG_RUNTIME_DIR/pipewire-0 (the device runs pipewire at /run/pipewire-0),
# so point XDG_RUNTIME_DIR there when the session hasn't already set it. Without it PortAudio falls back to a
# raw ALSA device (hw:...) instead of PipeWire. (Verified on-device: audio: PortAudio [PipeWire] 'Built-in
# Audio Stereo' with this set.)
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run}"

# The handheld is a fixed framebuffer panel with no window manager, so run FULLSCREEN. Without this the
# resizable window (added for desktop tiling WMs) treats itself as a floating window and shrinks its SDL
# surface to the grid size (e.g. 480x432 for one Game Boy), leaving the rest of the 640x480 screen
# uncovered. Fullscreen makes __rp_isWindowSizeControlled report true, so the UI fits the grid via zoom
# into the full panel instead of driving SDL_SetWindowSize. (Verified on-device: onResize stays 640x480,
# wmC=1, vs 480x432 without it.)
export RETROPLUG_SDL_FULLSCREEN=1

# Render ahead of the device instead of inside its callback. muOS's PipeWire runs a fixed 256-frame quantum
# (default.clock.lock-quantum), and an emulator block rendered inside that callback overruns its 5.8 ms deadline: a
# 4096-frame block overran ~14 cycles at a time and the stream fell to ~30k frames/s with no underflow ever reported.
# With --render-ahead a render thread keeps a RING_FRAMES ring topped up in BLOCK_SIZE blocks and the callback only
# copies out of it, so a slow block is absorbed by what is queued (~64-85 ms of audio). --block-size WINS over the
# `audio` section's block for this run (a Settings > Audio block pick is saved but not used while the launcher passes
# it); render-ahead has no saved counterpart.
BLOCK_SIZE=1024
RING_FRAMES=4096

# Log to the app folder (writable, on the SD card) so a launch can be diagnosed over SSH. The app runs in the
# background so this shell can hold muOS out of idle for as long as it lives (below).
# --perf-defaults: every speed knob a project leaves at `auto` runs its fast value here (docs/sdl-standalone.md). A
# project that sets a knob explicitly keeps it, and the choice is never saved into the project.
# A signal to this shell alone (not the app's process group) stops the app too, so it is never orphaned; the loop below
# then sees it gone and cleans up. The trap is installed before the launch so no signal lands in the gap.
RP_PID=
trap '[ -n "$RP_PID" ] && kill "$RP_PID" 2>/dev/null' TERM HUP INT
./retroplug-sdl --width 640 --height 480 --block-size "$BLOCK_SIZE" --render-ahead "$RING_FRAMES" --perf-defaults \
	>"$APP_DIR/retroplug.log" 2>&1 &
RP_PID=$!

# Keep muOS from treating hands-free playback as an idle device. muhotkey keeps running under apps, and after
# settings/power/idle_display seconds (120 by default) without a button press it marks the device IDLE: it switches to
# the gov_idle governor (powersave by default, ~480 MHz, where the emulators do not keep up), and hotkey.sh's
# DISPLAY_IDLE mutes Master when idle_mute is on (the default). Idle sleep, when configured, suspends outright. Music
# made without touching the pad is the normal case here, so inhibit idle for the life of the process.
#   - system/idle_inhibit = 1 (display + sleep) is what muhotkey honours on this muOS. idle.sh rewrites it from its own
#     process watch list every 5 s, so re-assert it every second: muhotkey only needs to see the 1 on some of its polls,
#     since each one restarts the idle countdown.
#   - /run/muos/idle_game_inhibit + idle_sleep_inhibit hold a pid on newer muOS builds, which check that the pid is
#     alive. Harmless on builds that don't read them.
# The loop ends with retroplug-sdl, so an app killed by muOS can't leave the device permanently awake.
{ echo "$RP_PID" >/run/muos/idle_game_inhibit; } 2>/dev/null
{ echo "$RP_PID" >/run/muos/idle_sleep_inhibit; } 2>/dev/null
while kill -0 "$RP_PID" 2>/dev/null; do
	SET_VAR "system" "idle_inhibit" 1
	sleep 1
done
wait "$RP_PID"
RP_RC=$?
rm -f /run/muos/idle_game_inhibit /run/muos/idle_sleep_inhibit
SET_VAR "system" "idle_inhibit" 0
exit "$RP_RC"
