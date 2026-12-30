#!/usr/bin/env bash
#
# A pack loaded live in one plugin instance reaches the other (docs/downloadable-packs-m5d-design.md section 4).
#
# Two retroplug-plugin-packs instances (a VST3 with no console pack) in one Reaper, each autoloading a project of
# RetroPlug's own fixture console (consolefix, packages/native/test/packs/console-fixture) with the tsfix-render role
# stored on it: a placeholder in this plugin until the packs load. The project is a plain .rplg the runner writes (the
# plugin's autoload takes one). Only instance 1's editor is open. The plugin's probe (RETROPLUG_LIVE_LOAD_TEST) loads
# the fixture console then tsfix-render live from instance 1's editor idle; the track 2 instance, whose editor is
# closed, must catch up (no placeholder left) and, with a MIDI note on its track, sound the fixture. The probe prints a
# line per instance to Reaper's log; the verdict reads them.
#
#   PASS (exit 0): every instance without an editor showed a placeholder (one at least) before the load, both packs
#   loaded and none after, and track 2 sounded.
#   FAIL (exit 1): an instance without an editor never caught up, or all stayed silent.
#   SKIP (exit 2): the probe never finished (a scan or autoload failure).
#
# NOT part of CI - needs a full DAW + X stack, by hand under the device guard reaper-env.sh brings up. Run via
# `pnpm reaper:two-instances-pack` (builds the plugin and both packs first) or directly.
#
# Env:
#   RP_TWO_TIMEOUT   seconds to wait for the run to play (default: 120)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

TIMEOUT="${RP_TWO_TIMEOUT:-120}"
W=1280; H=720

# Both plugins share one VST3 class id, so Reaper must see only the packs bundle (reaper-env.sh links it alone).
export RETROPLUG_VST3_NAME=retroplug-plugin-packs
FX_TOKEN="VST3i"
RP_TWO_FX="VST3i: RetroPlug"
: "${RP_JOB_TAG:=two-instances-pack}"
RP_SCAN_FRESH=1 RP_SCREEN_W=$W RP_SCREEN_H=$H
export RP_SCAN_FRESH RP_SCREEN_W RP_SCREEN_H
source "$SCRIPT_DIR/reaper-env.sh"
reaper_env_up

packfolder() { # packfolder <pack id> <version>: by version, as another test build of a pack may stage beside it
    local d="$REPO_DIR/build/packs/$1/$2"
    [ -f "$d/pack.json" ] || { echo "run-reaper-two-instances-pack: no build/packs/$1/$2 (build the pack)" >&2; exit 2; }
    echo "$d"
}

SIGDIR="$RP_LOG_DIR"
LOG="$RP_LOG_DIR/reaper-two-pack.log"
SIGNAL="$RP_LOG_DIR/live-load-signal"
rm -f "$LOG" "$SIGNAL" "$SIGDIR"/e-shown "$SIGDIR"/played "$SIGDIR"/giveup "$SIGDIR"/hb "$SIGDIR"/two-pack-lua.log

CF_DIR="$(packfolder consolefix 1.0.0)"; RENDER_DIR="$(packfolder tsfix-render 1.0.0)"
# The project: the fixture system, stored with its two roles and the render role, its ROM by absolute path. A pack not
# yet loaded makes it a placeholder; the provenance names the packs it waits for, as a saved project's would.
PROJECT="$RP_LOG_DIR/consolefix.rplg"
CF_ROM="$REPO_DIR/packages/native/test/packs/console-fixture/roms/tone.rpfix"
node -e '
const cf = { id: "consolefix", name: "Console fixture", version: "1.0.0" };
const render = { id: "tsfix-render", name: "TS fixture pack (render)", version: "1.0.0" };
const system = {
  platform: "fixture", core: "consolefix", romPath: process.argv[2],
  roles: [
    { kind: "consolefix", config: {} },
    { kind: "consolefix-midi", config: {} },
    { kind: "tsfix-render", config: {} },
  ],
  provenance: { platform: cf, roles: { consolefix: cf, "consolefix-midi": cf, "tsfix-render": render } },
};
require("fs").writeFileSync(process.argv[1], JSON.stringify({ schemaVersion: "4", settings: {}, systems: [system] }));
' "$PROJECT" "$CF_ROM"
export RETROPLUG_AUTOLOAD_PROJECT="$PROJECT"
export RETROPLUG_LIVE_LOAD_TEST="$CF_DIR:$RENDER_DIR"
export RETROPLUG_LIVE_LOAD_SIGNAL="$SIGNAL"
export RP_TWO_SIGDIR="$SIGDIR" RP_TWO_FX

echo "run-reaper-two-instances-pack: DISPLAY=$DISPLAY  packs=$RETROPLUG_LIVE_LOAD_TEST  log=$LOG"

reaper -cfgfile "$REAPER_CFG/reaper.ini" -nosplash "$SCRIPT_DIR/reaper-two-instances-pack.lua" \
  >"$LOG" 2>&1 & REAPER_PID=$!

DIED=0
for ((i = 0; i < TIMEOUT * 2; i++)); do
    [ -f "$SIGDIR/played" ] && break
    if ! kill -0 "$REAPER_PID" 2>/dev/null; then DIED=1; break; fi
    sleep 0.5
done
PLAYED=0; [ -f "$SIGDIR/played" ] && PLAYED=1
# Two more report rounds (one per second or so) after the playback, so a line follows it.
if [ "$PLAYED" -eq 1 ]; then sleep 4; fi

kill "$REAPER_PID" 2>/dev/null || true
for ((i = 0; i < 20; i++)); do kill -0 "$REAPER_PID" 2>/dev/null || break; sleep 0.3; done
kill -9 "$REAPER_PID" 2>/dev/null || true
reaper_env_down
trap - EXIT INT TERM

LINES="$(grep '^\[live-load-test\]' "$LOG" 2>/dev/null || true)"
echo "--- probe lines ---"
echo "$LINES"
echo "-------------------"
echo "log: $LOG"

if [ ! -f "$SIGNAL" ]; then
    echo "SKIP: the probe never finished (a scan or autoload failure, or the host died: died=$DIED)." >&2
    tail -15 "$LOG" >&2 || true
    exit 2
fi

# Judge every instance whose own editor never idled (editor=0): track 2's, and Reaper's scan instance, which autoloads
# the project too and must catch up as well. Track 1's editor instance loads the packs itself, so it proves nothing.
JUDGED="$(echo "$LINES" | grep ' editor=0$' || true)"
echo "--- judged (editor=0) ---"
echo "$JUDGED"
echo "--------------------------"
[ -n "$JUDGED" ] || { echo "FAIL: no instance without an editor reported." >&2; exit 1; }
BEFORE="$(echo "$JUDGED" | grep '"placeholders":1' | head -1 || true)"
if [ -z "$BEFORE" ]; then
    echo "FAIL: no editor=0 instance showed a placeholder before the load." >&2
    exit 1
fi
# Each editor=0 instance's last line must show both packs loaded and no placeholders.
for n in $(echo "$JUDGED" | sed -n 's/^\[live-load-test\] instance \([0-9][0-9]*\) .*/\1/p' | sort -un); do
    LAST="$(echo "$JUDGED" | grep " instance $n " | tail -1)"
    case "$LAST" in
      *'"consolefix"'*'"tsfix-render"'*'"placeholders":0'*) ;;
      *) echo "FAIL: instance $n (editor=0) did not catch up: $LAST" >&2; exit 1 ;;
    esac
done
if [ "$PLAYED" -ne 1 ]; then
    echo "FAIL: the playback never finished (host died: $DIED)." >&2
    exit 1
fi
# The loudest peak over the editor=0 instances' lines: only track 2 has MIDI, so any of them above the floor is it.
PEAK="$(echo "$JUDGED" | sed -n 's/.*peak=\([0-9.]*\) editor=0$/\1/p' | awk 'BEGIN{m=0} {if ($1>m) m=$1} END{print m}')"
if ! awk -v p="$PEAK" 'BEGIN{exit !(p > 0.001)}'; then
    echo "FAIL: the editor=0 instances stayed silent (max peak $PEAK)." >&2
    exit 1
fi
echo "editor=0 max peak: $PEAK"
echo "PASS: a pack loaded live from track 1's editor reached every instance without an editor, and track 2 sounded."
exit 0
