#!/usr/bin/env bash
#
# Run the whole headless-Reaper leg CONCURRENTLY: build + author once, then fan out all fifteen
# checks (9 audio renders + 6 editor/host checks) in parallel and print a PASS/FAIL summary.
#
# Each check runs through the isolated harness (tools/reaper-env.sh) with a distinct RP_JOB_TAG,
# so they don't share a JACK server, a Reaper config dir, an Xvfb display, or log files — which is
# what makes them safe to run at the same time (the old per-scenario `pnpm reaper:*` commands all
# grabbed the same defaults and could only run one at a time). Offline render is sample-accurate
# and wall-clock-independent, so parallel scheduling can't change the audio.
#
# Usage:
#   tools/run-reaper-suite.sh                 # build + author + run all 15
#   RP_SUITE_JOBS=4 tools/run-reaper-suite.sh # force concurrency 4 (default: what /dev/shm fits, max 8)
#   RP_SUITE_NO_BUILD=1 tools/run-reaper-suite.sh   # skip the plugin build + fixture regen (params-vrc7, sms-sync and
#                                                   # gg-sync then FAIL: they need the BlipToaster and smsggdj
#                                                   # packs the build block makes)
#   BLIPTOASTER_REPO=<checkout> tools/run-reaper-suite.sh   # the BlipToaster repo params-vrc7's pack is built from
#                                                   # (default ../bliptoaster)
#
# Wired as `pnpm reaper:all`.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_DIR"

# ---- concurrency cap ------------------------------------------------------------------------
# Every scenario stands up its own JACK server, and each jackd mmaps a ~107 MB segment in
# /dev/shm. Start more at once than /dev/shm can back and the mapping fails: jackd dies with
# `Bus error (core dumped)`, and the Reaper it was for then waits forever on a server that is
# gone: parked at 0% CPU, writing no .rc file and never timing out. Dev containers commonly
# ship a 512 MB /dev/shm, which fits 4, so a fixed default of 8 hangs the whole leg there.
# Derive it instead, and only ever cap DOWNWARD from the historical 8.
JACK_SHM_MB=128     # ~107 MB per server, plus slack for reaper's own client segments
SHM_AVAIL_MB="$(df -Pm /dev/shm 2>/dev/null | awk 'NR==2 {print $4}')"
if [ -n "$SHM_AVAIL_MB" ] && [ "$SHM_AVAIL_MB" -gt 0 ] 2>/dev/null; then
    SHM_CAP=$(( SHM_AVAIL_MB / JACK_SHM_MB ))
    [ "$SHM_CAP" -lt 1 ] && SHM_CAP=1
else
    SHM_CAP=8       # unreadable /dev/shm: assume the historical default rather than throttling
fi

if [ -n "${RP_SUITE_JOBS:-}" ]; then
    MAXJOBS="$RP_SUITE_JOBS"
    if [ "$MAXJOBS" -gt "$SHM_CAP" ] 2>/dev/null; then
        echo "[suite] WARNING: RP_SUITE_JOBS=$MAXJOBS is above what /dev/shm can back" >&2
        echo "[suite]          (${SHM_AVAIL_MB:-?} MB free / ${JACK_SHM_MB} MB per jackd = $SHM_CAP)." >&2
        echo "[suite]          Expect jackd 'Bus error' and renders hung at 0% CPU." >&2
    fi
else
    MAXJOBS=$(( SHM_CAP < 8 ? SHM_CAP : 8 ))
fi

# A crashed run leaves its 107 MB segments behind and starves the next one, which shows up here
# as a surprisingly low cap. Point at the fix rather than deleting them: a jackd we don't own
# may legitimately be using them.
if [ "$SHM_CAP" -lt 4 ] && ls /dev/shm/jack-* >/dev/null 2>&1 && ! pgrep -x jackd >/dev/null 2>&1; then
    echo "[suite] note: /dev/shm holds jack segments but no jackd is running, so a previous run leaked them." >&2
    echo "[suite]       rm -f /dev/shm/jack-* /dev/shm/jack_sem.* /dev/shm/jack-shm-registry" >&2
fi
RESULTS_DIR="$REPO_DIR/build/reaper-suite"
rm -rf "$RESULTS_DIR"
mkdir -p "$RESULTS_DIR"

# ---- scenario table -------------------------------------------------------------------------
# Render scenarios: name -> author-lua, autoload fixture, .rpp, output .wav, jack period, an
# optional scenario env (the lsdj author lua keys off RP_SCENARIO), and the analyzer command.
declare -A AUTHOR_LUA FIXTURE RPP WAV JACKP SCEN_ENV ANALYZE
# Scenarios whose fixture the author could not make because its ROM is not in the resources tree: a resource-less
# checkout SKIPS them rather than failing, since nothing about the code is under test when the fixture is absent.
declare -A FIXTURE_SKIPPED
# Scenarios whose prerequisite the build block could not make (a cart pack): they FAIL with the reason, not skip.
declare -A LEG_BROKEN
# The cart pack folder an editor scenario loads (RP_CART_PACKS), kept apart from EDITOR_ENV so a path may hold a space.
declare -A EDITOR_PACKS

# The cart pack each cart scenario's fixture rides (no product links a cart): the staged folder, exported to Reaper as
# RETROPLUG_PACK_PATH by the author and render wrappers. It leaves with the cart.
declare -A CART_PACKS
CART_PACKS[risa-sync]="$PWD/build/packs/risa/0.1.0"

RENDER_SCENARIOS=(mgb-smoke mgb-midi-timing n8-midi-timing lsdj-midi-metro lsdj-arduinoboy-metro lsdj-midi-drift risa-sync sms-sync gg-sync)

AUTHOR_LUA[mgb-smoke]="tools/reaper-mgb-author.lua"
FIXTURE[mgb-smoke]="build/mgb.rplg.zip"
RPP[mgb-smoke]="examples/reaper/mgb_smoke.rpp"
WAV[mgb-smoke]="build/reaper-mgb-smoke.wav"
JACKP[mgb-smoke]="1024"
ANALYZE[mgb-smoke]='_assert_nonsilent build/reaper-mgb-smoke.wav'

AUTHOR_LUA[mgb-midi-timing]="tools/reaper-mgb-timing-author.lua"
FIXTURE[mgb-midi-timing]="build/mgb.rplg.zip"
RPP[mgb-midi-timing]="examples/reaper/mgb_midi_timing.rpp"
WAV[mgb-midi-timing]="build/reaper-mgb-midi-timing.wav"
JACKP[mgb-midi-timing]="8192"
ANALYZE[mgb-midi-timing]='tools/reaper-timing-analyze.py --midi-timing --from-ms 2000 --gap-ms 136.05 --tol-ms 25 build/reaper-mgb-midi-timing.wav'

AUTHOR_LUA[n8-midi-timing]="tools/reaper-nes-timing-author.lua"
FIXTURE[n8-midi-timing]="build/nes.rplg.zip"
RPP[n8-midi-timing]="examples/reaper/nes_midi_timing.rpp"
WAV[n8-midi-timing]="build/reaper-nes-midi-timing.wav"
JACKP[n8-midi-timing]="8192"
ANALYZE[n8-midi-timing]='tools/reaper-timing-analyze.py --midi-timing --from-ms 2000 --gap-ms 136.05 --tol-ms 30 build/reaper-nes-midi-timing.wav'

AUTHOR_LUA[lsdj-midi-metro]="tools/reaper-lsdj-author.lua"
FIXTURE[lsdj-midi-metro]="build/lsdj_midi-metro.rplg.zip"
RPP[lsdj-midi-metro]="examples/reaper/lsdj_midi_metro.rpp"
WAV[lsdj-midi-metro]="build/reaper-lsdj-midi-metro.wav"
JACKP[lsdj-midi-metro]="1024"
SCEN_ENV[lsdj-midi-metro]="RP_SCENARIO=midi-metro"
ANALYZE[lsdj-midi-metro]='tools/reaper-timing-analyze.py build/reaper-lsdj-midi-metro.wav'

AUTHOR_LUA[lsdj-arduinoboy-metro]="tools/reaper-lsdj-author.lua"
FIXTURE[lsdj-arduinoboy-metro]="build/lsdj_arduinoboy-metro.rplg.zip"
RPP[lsdj-arduinoboy-metro]="examples/reaper/lsdj_arduinoboy_metro.rpp"
WAV[lsdj-arduinoboy-metro]="build/reaper-lsdj-arduinoboy-metro.wav"
JACKP[lsdj-arduinoboy-metro]="1024"
SCEN_ENV[lsdj-arduinoboy-metro]="RP_SCENARIO=arduinoboy-metro"
ANALYZE[lsdj-arduinoboy-metro]='tools/reaper-timing-analyze.py build/reaper-lsdj-arduinoboy-metro.wav'

AUTHOR_LUA[lsdj-midi-drift]="tools/reaper-lsdj-author.lua"
FIXTURE[lsdj-midi-drift]="build/lsdj_midi-drift.rplg.zip"
RPP[lsdj-midi-drift]="examples/reaper/lsdj_midi_drift.rpp"
WAV[lsdj-midi-drift]="build/reaper-lsdj-midi-drift.wav"
JACKP[lsdj-midi-drift]="1024"
SCEN_ENV[lsdj-midi-drift]="RP_SCENARIO=midi-drift"
ANALYZE[lsdj-midi-drift]='tools/reaper-timing-analyze.py build/reaper-lsdj-midi-drift.wav --drift'

# risa host sync: no MIDI item at all - the DAW TRANSPORT is the whole input, turned into risa's
# arm / start / 24-PPQN clock / stop byte stream by the risa-sync role. One noise hit per beat, so
# --drift pairs every beat to its click.
AUTHOR_LUA[risa-sync]="tools/reaper-risa-author.lua"
FIXTURE[risa-sync]="build/risa.rplg.zip"
RPP[risa-sync]="examples/reaper/risa_sync.rpp"
WAV[risa-sync]="build/reaper-risa-sync.wav"
JACKP[risa-sync]="1024"
ANALYZE[risa-sync]='tools/reaper-timing-analyze.py build/reaper-risa-sync.wav --drift'

# smsggdj host sync: like risa-sync, no MIDI item - the DAW TRANSPORT is the whole input, turned into a
# 2-bit counter on controller port 2 by the sms-sync role. The headless twin of this render is
# test-native/dsp-sms-sync-drift, which measures the ROM's row counter directly; this one is the only
# check that a real DAW drives it.
AUTHOR_LUA[sms-sync]="tools/reaper-sms-author.lua"
FIXTURE[sms-sync]="build/sms.rplg.zip"
RPP[sms-sync]="examples/reaper/sms_sync.rpp"
WAV[sms-sync]="build/reaper-sms-sync.wav"
JACKP[sms-sync]="1024"
ANALYZE[sms-sync]='tools/reaper-timing-analyze.py build/reaper-sms-sync.wav --drift'

# The Game Gear twin. Same project shape and the same author lua (REAPER_AUTHOR_STEM picks the stem);
# what differs is entirely below the DAW - the GG build reads its EXT parallel port ($01/PC4-PC6)
# rather than controller port 2, through the vendored SmsMemoryManager direction mask.
AUTHOR_LUA[gg-sync]="tools/reaper-sms-author.lua"
FIXTURE[gg-sync]="build/gg.rplg.zip"
RPP[gg-sync]="examples/reaper/gg_sync.rpp"
WAV[gg-sync]="build/reaper-gg-sync.wav"
JACKP[gg-sync]="1024"
SCEN_ENV[gg-sync]="REAPER_AUTHOR_STEM=reaper-gg-sync"
ANALYZE[gg-sync]='tools/reaper-timing-analyze.py build/reaper-gg-sync.wav --drift'

# Editor / host scenarios: name -> the standalone script (each already self-judges), plus any env
# it needs. params-* is the per-ROM parameter-name check, run once per plugin format because CLAP and
# VST3 take entirely different notification paths in DPF.
declare -A EDITOR_SCRIPT EDITOR_ENV
EDITOR_SCENARIOS=(editor editor-reopen editor-autoload params-vst3 params-clap params-vrc7)
EDITOR_SCRIPT[editor]="tools/run-reaper-editor.sh"
EDITOR_SCRIPT[editor-reopen]="tools/run-reaper-editor-reopen.sh"
EDITOR_SCRIPT[editor-autoload]="tools/run-reaper-editor-autoload.sh"
EDITOR_SCRIPT[params-vst3]="tools/run-reaper-params.sh"
EDITOR_SCRIPT[params-clap]="tools/run-reaper-params.sh"
EDITOR_SCRIPT[params-vrc7]="tools/run-reaper-params.sh"
EDITOR_ENV[params-vst3]="RP_PARAMS_FORMAT=vst3"
EDITOR_ENV[params-clap]="RP_PARAMS_FORMAT=clap"
EDITOR_ENV[params-vrc7]="RP_PARAMS_ROM=resources/roms/bliptoaster-vrc7.nes"

ALL_SCENARIOS=("${RENDER_SCENARIOS[@]}" "${EDITOR_SCENARIOS[@]}")

# ---- helpers --------------------------------------------------------------------------------
# mgb-smoke has no timing analyzer; assert its WAV carries real signal instead of silence. Lives in
# tools/assert-nonsilent.py rather than here so `pnpm reaper:mgb-smoke` can make the same assertion -
# run on its own, that leg used to judge purely by reaper's exit code.
_assert_nonsilent() {
    "$SCRIPT_DIR/assert-nonsilent.py" "$1"
}

# One render pipeline: author the .rpp, render it, analyze — sequential WITHIN the job (author
# writes the .rpp the render reads), but the whole pipeline runs concurrently with the others.
# Always re-authors: a stale embedded plugin identity renders silence (the .rpp is gitignored).
run_render() {
    local n="$1"
    # A fixture no author made (a no-build run, or one whose ROM the regen found absent) is skipped, not failed: the
    # checks all read it, so a failure would be the absence rather than the code. 2 is the suite's SKIP contract.
    if [ -n "${FIXTURE[$n]:-}" ] && [ ! -f "${FIXTURE[$n]}" ]; then
        echo "SKIP: fixture ${FIXTURE[$n]} is absent (its ROM is not in the resources tree)"
        return 2
    fi
    echo "=== [$n] author ==="
    # shellcheck disable=SC2086
    env RP_JOB_TAG="suite-$n-author" REAPER_JACK_PERIOD="${JACKP[$n]}" ${SCEN_ENV[$n]:-} \
        RP_CART_PACKS="${CART_PACKS[$n]:-}" tools/run-reaper-author.sh "${RPP[$n]}" build "${AUTHOR_LUA[$n]}" "${FIXTURE[$n]}" || return 1
    echo "=== [$n] render ==="
    env RP_JOB_TAG="suite-$n" REAPER_JACK_PERIOD="${JACKP[$n]}" RP_CART_PACKS="${CART_PACKS[$n]:-}" \
        tools/run-reaper-render.sh "${RPP[$n]}" "${FIXTURE[$n]}" || return 1
    echo "=== [$n] analyze ==="
    eval "${ANALYZE[$n]}"
}

run_editor() {
    local n="$1"
    # shellcheck disable=SC2086
    env RP_JOB_TAG="suite-$n" ${EDITOR_ENV[$n]:-} RP_CART_PACKS="${EDITOR_PACKS[$n]:-}" "${EDITOR_SCRIPT[$n]}"
}

# Dispatch one scenario by name, recording rc + a one-line verdict for the summary.
run_one() {
    local n="$1" rc
    if [ -n "${FIXTURE_SKIPPED[$n]:-}" ]; then
        echo "SKIP: ${FIXTURE[$n]} was not authored (its ROM is not in the resources tree)" >"$RESULTS_DIR/$n.log"
        echo 2 >"$RESULTS_DIR/$n.rc"
        echo "  - $n (skipped: no fixture)"
        return
    fi
    if [ -n "${LEG_BROKEN[$n]:-}" ]; then
        echo "FAIL: ${LEG_BROKEN[$n]}" >"$RESULTS_DIR/$n.log"
        echo 1 >"$RESULTS_DIR/$n.rc"
        echo "  ✗ $n (rc=1)"
        return
    fi
    if [ -n "${EDITOR_SCRIPT[$n]:-}" ]; then
        run_editor "$n" >"$RESULTS_DIR/$n.log" 2>&1; rc=$?
    else
        run_render "$n" >"$RESULTS_DIR/$n.log" 2>&1; rc=$?
    fi
    echo "$rc" >"$RESULTS_DIR/$n.rc"
    if [ "$rc" -eq 0 ]; then echo "  ✓ $n"; else echo "  ✗ $n (rc=$rc)"; fi
}

# ---- build + author once --------------------------------------------------------------------
LEG_BROKEN[params-vrc7]="the BlipToaster pack was not built (RP_SUITE_NO_BUILD=1)"
LEG_BROKEN[sms-sync]="the smsggdj pack was not built (RP_SUITE_NO_BUILD=1)"
LEG_BROKEN[gg-sync]="${LEG_BROKEN[sms-sync]}"
if [ "${RP_SUITE_NO_BUILD:-0}" != "1" ]; then
    echo "[suite] building retroplug-vst3 + retroplug-clap …"
    node scripts/cmake-build.js retroplug-vst3 retroplug-clap retroplug-risa-pack \
        retroplug-dev-packs || { echo "[suite] build failed" >&2; exit 1; }
    # BlipToaster's pack, from its repo's checkout, for params-vrc7 alone: without it that leg fails, not the suite.
    if BT_PACK="$(tools/bliptoaster-pack.sh "${BLIPTOASTER_REPO:-../bliptoaster}" resources/roms \
        2>"$RESULTS_DIR/bt-pack.log" | tail -n 1)" && [ -f "$BT_PACK/pack.json" ]; then
        EDITOR_PACKS[params-vrc7]="$BT_PACK"
        unset 'LEG_BROKEN[params-vrc7]'
    else
        LEG_BROKEN[params-vrc7]="the BlipToaster pack did not build (BLIPTOASTER_REPO; $RESULTS_DIR/bt-pack.log)"
    fi
    # smsggdj's pack, from its repo (RetroPlug's pin, or SMSGGDJ_REPO), for sms-sync and gg-sync alone: without it those
    # two legs fail, not the suite.
    if SMS_PACK="$(tools/smsggdj-pack.sh 2>"$RESULTS_DIR/smsggdj-pack.log" | tail -n 1)" &&
        [ -f "$SMS_PACK/pack.json" ]; then
        CART_PACKS[sms-sync]="$SMS_PACK"
        CART_PACKS[gg-sync]="$SMS_PACK"
        unset 'LEG_BROKEN[sms-sync]' 'LEG_BROKEN[gg-sync]'
    else
        LEG_BROKEN[sms-sync]="the smsggdj pack did not build ($RESULTS_DIR/smsggdj-pack.log)"
        LEG_BROKEN[gg-sync]="${LEG_BROKEN[sms-sync]}"
    fi
    echo "[suite] regenerating autoload fixtures …"
    node tools/author-rplg.js            >"$RESULTS_DIR/fixture-mgb.log" 2>&1 || { echo "[suite] mgb fixture failed" >&2; exit 1; }
    node tools/author-nes-rplg.js        >"$RESULTS_DIR/fixture-nes.log" 2>&1 || { echo "[suite] nes fixture failed" >&2; exit 1; }
    node tools/author-risa-rplg.js       >"$RESULTS_DIR/fixture-risa.log" 2>&1 || { echo "[suite] risa fixture failed" >&2; exit 1; }
    grep -q "SKIP: risa ROM not found" "$RESULTS_DIR/fixture-risa.log" && FIXTURE_SKIPPED[risa-sync]=1
    # smsggdj's two authors need its pack; a failure breaks only that leg, with the author's log named.
    if [ -z "${LEG_BROKEN[sms-sync]:-}" ]; then
        RP_CART_PACKS="${CART_PACKS[sms-sync]:-}" node tools/author-sms-rplg.js \
            >"$RESULTS_DIR/fixture-sms.log" 2>&1 ||
            LEG_BROKEN[sms-sync]="the sms fixture failed to author ($RESULTS_DIR/fixture-sms.log)"
        RP_CART_PACKS="${CART_PACKS[gg-sync]:-}" node tools/author-sms-rplg.js resources/roms/smsggdj_v0_45.gg \
            >"$RESULTS_DIR/fixture-gg.log" 2>&1 ||
            LEG_BROKEN[gg-sync]="the gg fixture failed to author ($RESULTS_DIR/fixture-gg.log)"
    fi
    for s in midi-metro arduinoboy-metro midi-drift; do
        node tools/author-lsdj-rplg.js "$s" >"$RESULTS_DIR/fixture-lsdj-$s.log" 2>&1 || { echo "[suite] lsdj $s fixture failed" >&2; exit 1; }
        grep -q "SKIP: lsdj ROM not found" "$RESULTS_DIR/fixture-lsdj-$s.log" && FIXTURE_SKIPPED[lsdj-$s]=1
    done
fi

# ---- fan out --------------------------------------------------------------------------------
echo "[suite] running ${#ALL_SCENARIOS[@]} scenarios, up to $MAXJOBS at once …"
START=$SECONDS
running=0
for n in "${ALL_SCENARIOS[@]}"; do
    run_one "$n" &
    running=$((running + 1))
    if [ "$running" -ge "$MAXJOBS" ]; then wait -n; running=$((running - 1)); fi
done
wait
ELAPSED=$((SECONDS - START))

# ---- summary --------------------------------------------------------------------------------
echo
echo "================ reaper suite summary (${ELAPSED}s, jobs=$MAXJOBS) ================"
# Exit 2 is the SKIP contract the mouse-driven checks already define (run-reaper-editor-reopen.sh,
# run-reaper-params.sh): the synthesized click that loads a ROM through the UI did not register, so the
# check never got to assert anything. That is a harness miss, not a regression, and reporting it as FAIL
# makes the suite cry wolf. It is still surfaced loudly and never silently folded into "all passed". A
# check whose fixture author found no ROM in the resources tree is skipped the same way.
fail=0
skip=0
for n in "${ALL_SCENARIOS[@]}"; do
    rc=$(cat "$RESULTS_DIR/$n.rc" 2>/dev/null || echo "?")
    if [ "$rc" = "0" ]; then
        printf "  PASS  %s\n" "$n"
    elif [ "$rc" = "2" ]; then
        printf "  SKIP  %s (inconclusive, or its fixture's ROM is absent)\n" "$n"
        sed 's/^/          /' <(tail -n 3 "$RESULTS_DIR/$n.log" 2>/dev/null) || true
        skip=$((skip + 1))
    else
        printf "  FAIL  %s (rc=%s)\n" "$n" "$rc"
        # Surface the tail of the failing job so the cause is visible without hunting logs.
        sed 's/^/          /' <(tail -n 4 "$RESULTS_DIR/$n.log" 2>/dev/null) || true
        fail=$((fail + 1))
    fi
done
echo "  logs: $RESULTS_DIR/<scenario>.log"
echo "======================================================================"
if [ "$fail" -eq 0 ]; then
    if [ "$skip" -eq 0 ]; then
        echo "ALL ${#ALL_SCENARIOS[@]} REAPER CHECKS PASSED"
    else
        echo "$((${#ALL_SCENARIOS[@]} - skip)) REAPER CHECKS PASSED, $skip SKIPPED (inconclusive or no fixture, not a failure)"
    fi
    exit 0
fi
echo "$fail of ${#ALL_SCENARIOS[@]} REAPER CHECKS FAILED"
exit 1
