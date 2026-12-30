#!/usr/bin/env bash
#
# Run one scenario of tools/reaper-scenarios.sh on its own: build the plugin it loads, make its fixture, then render
# and analyze (or run the editor check). A render scenario renders the .rpp its --author run wrote.
#
# Usage:
#   tools/run-reaper-scenario.sh NAME [--author] [ARGS...]
#
# --author   write the scenario's .rpp instead of rendering it (render scenarios only)
# ARGS       appended to the last command run
#
# `tools/run-reaper-suite.sh --list` names the scenarios.

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
source tools/reaper-scenarios.sh

n="${1:?usage: $0 NAME [--author] [ARGS...]}"
shift
author=0
if [ "${1:-}" = "--author" ]; then author=1; shift; fi

if [ -n "${EDITOR_SCRIPT[$n]:-}" ] && [ "$author" = 0 ]; then
    # shellcheck disable=SC2086
    node scripts/cmake-build.js ${EDITOR_TARGET[$n]:-retroplug-vst3}
    ${EDITOR_FIXTURE_CMD[$n]:-}
    # shellcheck disable=SC2086
    env ${EDITOR_ENV[$n]:-} "${EDITOR_SCRIPT[$n]}" "$@"
    exit
fi
if [ -z "${RPP[$n]:-}" ]; then
    echo "run-reaper-scenario: no scenario '$n' for this mode" >&2
    exit 2
fi

node scripts/cmake-build.js retroplug-vst3
${FIXTURE_CMD[$n]}
period=""
[ -n "${JACKP[$n]:-}" ] && period="REAPER_JACK_PERIOD=${JACKP[$n]}"
if [ "$author" = 1 ]; then
    # shellcheck disable=SC2086
    env $period ${SCEN_ENV[$n]:-} tools/run-reaper-author.sh "${RPP[$n]}" build "${AUTHOR_LUA[$n]}" "${FIXTURE[$n]}" "$@"
    exit
fi
[ -n "${REMOVE_WAV[$n]:-}" ] && rm -f "${WAV[$n]}"
# shellcheck disable=SC2086
env $period tools/run-reaper-render.sh "${RPP[$n]}" "${FIXTURE[$n]}"
eval "${ANALYZE[$n]}" '"$@"'
