#!/bin/sh
# Starts `orca serve` in this container, so the desktop app (or a browser) on
# another machine can drive its worktrees with no SSH. postStartCommand runs it
# as the vscode user, so it needs no sudo, and runs it again on every container
# start -- so every step here must be safe to run more than once.
set -eu

if [ ! -x /opt/orca/squashfs-root/AppRun ]; then
    echo "orca-serve: this image has no Orca. Rebuild the container." >&2
    exit 0
fi

PORT="${ORCA_SERVE_PORT:-6771}"
STATE=/workspaces/.orca-state
LOG="$STATE/serve.log"
PAIR_URL="$STATE/pairing-url"
mkdir -p "$STATE"

# A second serve cannot open the locked profile, and --supervise would retry for
# ever. AppRun execs orca-ide, so neither "AppRun" nor "serve" appears in the
# live process command line: check the port, not pgrep.
if ss -ltn 2>/dev/null | grep -q ":$PORT "; then
    echo "orca-serve: already serving on port $PORT"
    exit 0
fi

set -- --supervise --port "$PORT"
if [ -n "${ORCA_SERVE_ADDRESS:-}" ]; then
    set -- "$@" --pairing-address "$ORCA_SERVE_ADDRESS"
else
    echo "orca-serve: ORCA_SERVE_ADDRESS unset; the advertised endpoint may not be reachable" >&2
fi

# Marks the attempt before the server can write anything, so a log with this
# line and nothing after it means the server died before its first output --
# distinct from a log that is empty because this script never got here.
echo "--- orca-serve: starting $(date -Is), port $PORT, user $(id -un) ---" >> "$LOG"
# Everything this run prints starts here, so the pairing URL read below cannot
# come from a previous run's readiness block.
offset=$(($(wc -c < "$LOG") + 1))

unset DISPLAY

# script(1) gives serve a pty. Without one, `--supervise` redacts its own
# pairing URL to "hidden because ... not writing to a terminal", leaving no way
# to pair a client. The URL is a bearer token, but it lands beside the profile's
# orca-devices.json, which already holds every paired device's token in
# plaintext, so nothing can read one without the other.
ELECTRON_DISABLE_SANDBOX=1 setsid nohup \
    script -q -a -e -f -c "/opt/orca/squashfs-root/AppRun serve $*" "$LOG" \
    >/dev/null 2>&1 &

i=0
while [ "$i" -lt 30 ]; do
    ss -ltn 2>/dev/null | grep -q ":$PORT " && break
    i=$((i + 1))
    sleep 1
done
if ! ss -ltn 2>/dev/null | grep -q ":$PORT "; then
    echo "orca-serve: did not reach port $PORT within 30s -- see $LOG" >&2
    exit 0
fi

# Readiness prints a moment after the port opens. Keep the URL in its own file:
# the log is a pty transcript, so every line carries a trailing CR that makes
# the URL unusable pasted straight out of it.
i=0
while [ "$i" -lt 20 ]; do
    if url="$(tail -c "+$offset" "$LOG" | tr -d '\r' |
        grep -o 'orca://pair?code=[A-Za-z0-9_-]*' | tail -1)" && [ -n "$url" ]; then
        printf '%s\n' "$url" > "$PAIR_URL"
        break
    fi
    i=$((i + 1))
    sleep 1
done

echo "orca-serve: listening on port $PORT (log: $LOG)"
if [ -s "$PAIR_URL" ]; then
    echo "orca-serve: pairing URL in $PAIR_URL"
else
    echo "orca-serve: started, but printed no pairing URL -- see $LOG" >&2
fi
