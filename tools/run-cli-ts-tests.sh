#!/usr/bin/env bash
# End-to-end check of `retroplug-cli test` / `run` - the TypeScript harness that lets a consumer repo use
# the CLI with no Node, npm or bundler installed.
#
#   pnpm test:cli-ts        (or: tools/run-cli-ts-tests.sh)
#
# Covers what the unit tests (packages/retroplug/test/cli/tsTools.test.ts) cannot: the compiled-in
# stripper actually loading, a stripped sibling import resolving, per-file process isolation, exit-code
# aggregation, and - the one that matters most - that NON-ERASABLE syntax is REFUSED rather than emitted
# as invalid JavaScript. ts-blank-space passes an enum straight through when onError is not wired, which
# would produce a file that fails at parse time instead of a clear error.
set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FIX="$REPO/tools/fixtures"
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) PSEP=";" ;; *) PSEP=":" ;; esac

# --packs: the pack mode (docs/downloadable-packs-cli-plan.md). The CLI is retroplug-cli-packs, built for the desktop list
# (which links no cart, as the default CLI), and the packs are installed from their archives into the
# scratch data root, which every command reads; a case that sets a pack path of its own adds to the installed packs
# (packpath). RETROPLUG_CLI names another binary in either mode, which is how section
# 6h's exit cases are also run against an assertions build (build-dbg): a JS reference the exit paths leak aborts
# JS_FreeRuntime's gc_obj_list check there, at exit, where the release build cannot see it.
# A cart's own tests (packages/mesen/test/cli, packages/risa/test/cli) run from its folder, as its repo does;
# smsggdj's tests run in its own repo's CI and in build.yml's smsggdj-downstream.
# BlipToaster's own tests run in its repo's CI and its canary.
PACKS_MODE=0
if [ "${1:-}" = "--packs" ]; then
	PACKS_MODE=1
	shift
fi
CLI_TARGET=retroplug-cli
if [ "$PACKS_MODE" = 1 ]; then CLI_TARGET=retroplug-cli-packs; fi

# The pack mode installs its own pack set, so the packs staged beside the CLI are off; the default mode's CLI gets
# Mesen from them (build/bin/packs/, docs/downloadable-packs-part2-design.md section 2).
if [ "$PACKS_MODE" = 1 ]; then export RETROPLUG_NO_BUNDLED_PACKS=1; else unset RETROPLUG_NO_BUNDLED_PACKS; fi
CLI="${RETROPLUG_CLI:-$REPO/build/bin/$CLI_TARGET}"

# The pack mode's packs, installed from the archives retroplug_pack() writes (docs/downloadable-packs-m4a-plan.md) into
# the scratch data root below, Mesen first: a cart's TS half requires a platform Mesen brings, and a live load in one
# process sees only what it has loaded. The fixture console's pack (RetroPlug's own, packages/native/test/packs/
# console-fixture) and its tracker cart (trackfix) come last. A run without one built stops here, naming it.
BASE_PACKS=""
PACK_ARCHIVES=()
if [ "$PACKS_MODE" = 1 ]; then
	for id in mesen consolefix trackfix; do
		manifest="$REPO/packages/$id/pack.json"
		if [ "$id" = consolefix ]; then manifest="$REPO/packages/native/test/packs/console-fixture/pack.json"; fi
		if [ "$id" = trackfix ]; then manifest="$REPO/packages/native/test/packs/console-fixture/tracker/pack.json"; fi
		ver="$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$manifest" | head -1)"
		archive="$REPO/build/packs/$id-$ver.rppack"
		if [ ! -f "$archive" ]; then
			echo "error: the $id pack's archive is not built at $archive (pnpm test:cli-ts:packs builds it)" >&2
			exit 2
		fi
		PACK_ARCHIVES+=("$archive")
	done
fi
# packpath <path>: a case's own pack path (the pack mode's packs are installed, not on the path).
packpath() { printf '%s' "${BASE_PACKS:+$BASE_PACKS${1:+$PSEP}}$1"; }

if [ ! -x "$CLI" ]; then
	echo "error: $CLI not found (cmake --build build --target $CLI_TARGET)" >&2
	exit 2
fi
# Absolute, so a relative RETROPLUG_CLI still names the binary in the cases that change directory (6d's renders).
CLI="$(cd "$(dirname "$CLI")" && pwd)/$(basename "$CLI")"

fails=0
check() { # check <label> <expected-exit> <actual-exit>
	if [ "$2" = "$3" ]; then
		echo "ok   - $1"
	else
		echo "FAIL - $1 (expected exit $2, got $3)"
		fails=$((fails + 1))
	fi
}
mtime() { # mtime <file> - GNU coreutils and BSD/macOS spell this differently
	stat -c %Y "$1" 2>/dev/null || stat -f %m "$1"
}
contains() { # contains <label> <haystack-file> <needle>
	if grep -qF -- "$3" "$2"; then
		echo "ok   - $1"
	else
		echo "FAIL - $1 (output did not contain: $3)"
		sed 's/^/       | /' "$2" >&2
		fails=$((fails + 1))
	fi
}
sounds() { # sounds <label> <wav> - its 16-bit PCM after the render's 44-byte header holds a real signal
	# At least 441 samples (10 ms at 44.1 kHz) of magnitude 16 or more: one click or a dither floor never reaches it.
	local stat peak loud
	stat="$(node -e '
const d = require("fs").readFileSync(process.argv[1]);
let p = 0, n = 0;
for (let i = 44; i + 1 < d.length; i += 2) {
	const a = Math.abs(d.readInt16LE(i));
	if (a > p) p = a;
	if (a >= 16) n++;
}
console.log(p + " " + n);' "$2" 2>/dev/null)"
	peak="${stat% *}"
	loud="${stat#* }"
	if [ -n "$stat" ] && [ "$loud" -ge 441 ]; then
		echo "ok   - $1 (peak $peak, $loud loud samples)"
	else
		echo "FAIL - $1 (the WAV is silent or unreadable: peak '${peak}', loud samples '${loud}')"
		fails=$((fails + 1))
	fi
}

contains_line() { # contains_line <label> <haystack-file> <exact line> - a result line, so "ok 2" is not "not ok 2"
	if grep -qxF -- "$3" "$2"; then
		echo "ok   - $1"
	else
		echo "FAIL - $1 (no line equal to: $3)"
		sed 's/^/       | /' "$2" >&2
		fails=$((fails + 1))
	fi
}

quiet() { # quiet <label> <stderr-file> - nothing was written to it
	if [ ! -s "$2" ]; then
		echo "ok   - $1"
	else
		echo "FAIL - $1 (stderr was not empty)"
		sed 's/^/       | /' "$2" >&2
		fails=$((fails + 1))
	fi
}
absent() { # absent <label> <haystack-file> <needle> - and it is NOT in there
	if grep -qF -- "$3" "$2"; then
		echo "FAIL - $1 (output contained: $3)"
		sed 's/^/       | /' "$2" >&2
		fails=$((fails + 1))
	else
		echo "ok   - $1"
	fi
}

# Each case gets its own build dir so nothing is inherited between them.
TMP="$(mktemp -d)"
SRV=""
trap 'rm -rf "$TMP"; [ -z "${SRV:-}" ] || kill "$SRV" 2>/dev/null' EXIT
export RETROPLUG_PACKS_DIR="$TMP/packs" RETROPLUG_PACKS_CACHE_DIR="$TMP/packs-cache"
# No run reaches the published index: a missing file fails at once (a case that wants an index sets its own).
export RETROPLUG_PACK_INDEX="$TMP/no-index/index.json"
if [ -n "$BASE_PACKS" ]; then export RETROPLUG_PACK_PATH="$BASE_PACKS"; else unset RETROPLUG_PACK_PATH; fi
[ ${#PACK_ARCHIVES[@]} -eq 0 ] || for archive in "${PACK_ARCHIVES[@]}"; do
	if ! "$CLI" pack install "$archive" >"$TMP/pack-mode-install.out" 2>&1; then
		echo "error: the pack mode could not install $archive:" >&2
		sed 's/^/       | /' "$TMP/pack-mode-install.out" >&2
		exit 2
	fi
done

echo "# retroplug-cli test / run"

# 1. Filtered to the passing file: exit 0, and the stripped sibling helper must have resolved.
out="$TMP/pass.log"
"$CLI" test "$FIX/ts-harness" pass --out "$TMP/build-pass" >"$out" 2>&1
check "a passing test file exits 0" 0 $?
contains "the stripped sibling helper resolved" "$out" "a stripped sibling helper is importable"
contains "the summary counts files" "$out" "PASS: 1/1 test file(s) ok"

# 2. Whole directory: the failing file must make the run fail (the aggregate is a real gate).
out="$TMP/all.log"
"$CLI" test "$FIX/ts-harness" --out "$TMP/build-all" >"$out" 2>&1
check "a failing test file makes the run fail" 1 $?
contains "the summary reports 1 of 2" "$out" "FAIL: 1/2 test file(s) ok"

# 3. Per-file process isolation: two files, two separate TAP headers.
if [ "$(grep -c '^TAP version 13' "$out")" = "2" ]; then
	echo "ok   - each file ran in its own process (two TAP streams)"
else
	echo "FAIL - expected two TAP streams, got $(grep -c '^TAP version 13' "$out")"
	fails=$((fails + 1))
fi

# 4. Non-erasable syntax is refused, with a position - NOT emitted as invalid JavaScript.
out="$TMP/bad.log"
"$CLI" test "$FIX/ts-harness-bad" --out "$TMP/build-bad" >"$out" 2>&1
check "an enum is refused (nonzero exit)" 1 $?
contains "the refusal names the syntax" "$out" "unsupported non-erasable TypeScript syntax"
contains "the refusal carries file:line:col" "$out" "enum.test.ts:3:1"
if [ -f "$TMP/build-bad/enum.test.js" ]; then
	echo "FAIL - refused input still produced an output file"
	fails=$((fails + 1))
else
	echo "ok   - refused input produced no output file"
fi

# 5. The SDK resolves from the module REGISTRY (bare specifier, no file), and only its .d.ts is written
#    out - for editors and tsc, which read declarations off disk.
# This fixture IMPORTS the SDK, so materialization is demanded (a directory of self-contained files
# deliberately gets no SDK written next to it) and the checks below prove the written copy is usable.
SDKFIX="$TMP/sdkfix"
mkdir -p "$SDKFIX/tests"
cp "$FIX/ts-harness-sdk/tests/sdk.test.ts" "$SDKFIX/tests/"
out="$TMP/sdk1.log"
"$CLI" test "$SDKFIX/tests" >"$out" 2>&1
check "runs with no sdk/ present at all" 0 $?
contains "the materialized SDK is importable and working" "$out" "encodeWav works"
if [ -f "$SDKFIX/sdk/retroplug-cli.d.ts" ]; then
	echo "ok   - the SDK .d.ts is materialized from the binary"
else
	echo "FAIL - the .d.ts was not materialized"
	fails=$((fails + 1))
fi
if [ -e "$SDKFIX/sdk/retroplug-cli.js" ]; then
	echo "FAIL - a runtime SDK .js was written; it should resolve from the module registry"
	fails=$((fails + 1))
else
	echo "ok   - NO runtime SDK .js exists anywhere (registry-resolved)"
fi

# A stale copy (wrong content, wrong stamp) must be replaced, not trusted.
echo "corrupt" >"$SDKFIX/sdk/retroplug-cli.d.ts"
echo "deadbeefdeadbeef" >"$SDKFIX/sdk/.rp-sdk-stamp"
"$CLI" test "$SDKFIX/tests" >"$TMP/sdk2.log" 2>&1
check "a stale SDK is replaced" 0 $?
if [ "$(wc -c <"$SDKFIX/sdk/retroplug-cli.d.ts")" -gt 1000 ]; then
	echo "ok   - the stale .d.ts was rewritten from the binary"
else
	echo "FAIL - the stale SDK was left in place"
	fails=$((fails + 1))
fi

# A current copy must NOT be rewritten (no churn in the consumer's tree on every run).
before="$(mtime "$SDKFIX/sdk/retroplug-cli.d.ts")"
sleep 1
"$CLI" test "$SDKFIX/tests" >/dev/null 2>&1
if [ "$(mtime "$SDKFIX/sdk/retroplug-cli.d.ts")" = "$before" ]; then
	echo "ok   - a current .d.ts is left untouched"
else
	echo "FAIL - a current SDK was rewritten anyway"
	fails=$((fails + 1))
fi

if [ -d "$FIX/sdk" ]; then
	echo "FAIL - a self-contained fixture dir had an SDK written next to it"
	fails=$((fails + 1))
else
	echo "ok   - a directory that imports no SDK gets none written"
fi

# --out moves the stripped output, but NOT the .d.ts: nothing imports that at run time any more, and
# editors read it next to the source tests.
rm -rf "$SDKFIX/sdk"
"$CLI" test "$SDKFIX/tests" --out "$TMP/outdir/build" >"$TMP/sdk4.log" 2>&1
check "--out still runs" 0 $?
if [ -f "$SDKFIX/sdk/retroplug-cli.d.ts" ]; then
	echo "ok   - --out does not move the .d.ts (it belongs next to the SOURCE tests)"
else
	echo "FAIL - the .d.ts went missing under --out"
	fails=$((fails + 1))
fi

# 5b. A TEST file that calls runSession is refused: runSession boots the control plane and exits the process, so a test
#     file using it would end the run before the harness printed, which the runner would read as a pass (exit 0).
#     Copied to a temp project as step 5's fixture is, so the SDK's .d.ts the fixture demands is written beside its
#     tests there and not into the repository's fixtures tree.
RSFIX="$TMP/runsession"
mkdir -p "$RSFIX/tests"
cp "$FIX/ts-harness-run-session/run-session.test.ts" "$RSFIX/tests/"
out="$TMP/run-session.log"
"$CLI" test "$RSFIX/tests" >"$out" 2>&1
check "a test file calling runSession fails the run" 1 $?
contains "the refusal says what to use instead" "$out" "runSession is for a session file run by path"

# 5c. The calls the Mesen cases moved out of RetroPlug make, each called once on a live Game Boy: a declaration naming a
#     member the session lacks fails here. A leg of its own, because section 5 copies one file by name.
S3FIX="$TMP/surface3b"
mkdir -p "$S3FIX/tests"
cp "$FIX/ts-harness-sdk/tests/surface-3b.test.ts" "$S3FIX/tests/"
out="$TMP/surface3b.log"
"$CLI" test "$S3FIX/tests" >"$out" 2>&1
check "the declared SDK surface answers on a live system" 0 $?
contains "the surface case ran and passed" "$out" "# 1 passed, 0 skipped, 0 failed"

# 5c2. The ROM rule grammar and matcher the SDK exports, a leg of its own for the same reason as 5c.
RRFIX="$TMP/romrules"
mkdir -p "$RRFIX/tests"
cp "$FIX/ts-harness-sdk/tests/rom-rules.test.ts" "$RRFIX/tests/"
out="$TMP/romrules.log"
"$CLI" test "$RRFIX/tests" >"$out" 2>&1
check "the SDK's ROM rule grammar and matcher answer" 0 $?
contains "the rules case ran and passed" "$out" "# 1 passed, 0 skipped, 0 failed"

# 5d. Skipped cases are counted from the result file each child's harness writes, and held by --fail-on-skip and
#     --allow-skip. Two files, so --jobs 2 takes the parallel path (output captured, never parsed for the count); the
#     --jobs 1 run takes the serial path, whose stdio is inherited and so cannot be parsed either.
SKFIX="$TMP/skips"
mkdir -p "$SKFIX/tests"
cp "$FIX/ts-harness-skips/tests/skips.test.ts" "$FIX/ts-harness-skips/tests/passes.test.ts" "$SKFIX/tests/"
out="$TMP/skips-plain.log"
"$CLI" test "$SKFIX/tests" --jobs 2 >"$out" 2>&1
check "a run with skips and no flag exits 0" 0 $?
contains "the summary counts the skipped case" "$out" "PASS: 2/2 test file(s) ok, 1 case(s) skipped"
out="$TMP/skips-fail.log"
"$CLI" test "$SKFIX/tests" --jobs 2 --fail-on-skip >"$out" 2>&1
check "--fail-on-skip fails a run with a skip" 1 $?
contains "--fail-on-skip names the file and its count" "$out" "skipped: skips.test.js (1)"
absent "--fail-on-skip does not name the file that skipped nothing" "$out" "passes.test.js ("
"$CLI" test "$SKFIX/tests" --jobs 2 --fail-on-skip --allow-skip skips=1 >"$TMP/skips-allow1.log" 2>&1
check "--allow-skip skips=1 allows the one skip" 0 $?
"$CLI" test "$SKFIX/tests" --jobs 2 --fail-on-skip --allow-skip skips=0 >"$TMP/skips-allow0.log" 2>&1
check "--allow-skip skips=0 allows none" 1 $?
out="$TMP/skips-typo.log"
"$CLI" test "$SKFIX/tests" --jobs 2 --fail-on-skip --allow-skip skpis=1 >"$out" 2>&1
check "an allowance naming no file does not allow the skip" 1 $?
contains "...and the typo is noted" "$out" "note: --allow-skip names no test file"
out="$TMP/skips-noflag.log"
"$CLI" test "$SKFIX/tests" --jobs 2 --allow-skip skips=1 >"$out" 2>&1
check "an allowance without --fail-on-skip exits 0" 0 $?
contains "...and says it has no effect" "$out" "note: --allow-skip has no effect without --fail-on-skip"
out="$TMP/skips-live.log"
"$CLI" test "$SKFIX/tests" --jobs 1 >"$out" 2>&1
check "a --jobs 1 run with a skip exits 0" 0 $?
contains "the --jobs 1 summary counts the skip too" "$out" "PASS: 2/2 test file(s) ok, 1 case(s) skipped"

# 6. `run` executes a single session and honours its exit code.
out="$TMP/run.log"
"$CLI" run "$FIX/ts-harness/pass.test.ts" --out "$TMP/build-run" >"$out" 2>&1
check "run executes one session (exit 0)" 0 $?
out="$TMP/run-fail.log"
"$CLI" run "$FIX/ts-harness/fail.test.ts" --out "$TMP/build-runf" >"$out" 2>&1
check "run propagates a session's failure exit" 1 $?

# 6b. A session whose sibling build dir cannot be written (a file straight under /tmp has "/" for a
#     sibling) falls back to a temp dir instead of dying with "could not write", and says so.
RO="$TMP/ro"
mkdir -p "$RO/src"
cp "$FIX/ts-harness/pass.test.ts" "$FIX/ts-harness/helper.ts" "$RO/src/"
chmod 555 "$RO"
out="$TMP/run-ro.log"
"$CLI" run "$RO/src/pass.test.ts" >"$out" 2>&1
code=$?
chmod 755 "$RO"
check "run under an unwritable sibling still exits 0" 0 $code
contains "the fallback is announced" "$out" "sibling build dir is not writable"
contains "the session ran from the fallback" "$out" "a stripped sibling helper is importable"

# 6c. The kit sessions' async exit. A kit verb awaits its compile (offline graph jobs, settled by the launcher's
#     job loop), so the process must exit 0 only AFTER the bank is on disk, and a rejected compile must still exit 1
#     with the reason. Both go through the REAL binary and its runSession, which a direct tool call in test-native
#     does not: if runSession exited before the await settled, the exit-0 case would race the file and the rejected
#     case would exit 0 with nothing on stderr.
#
#     The source is a canonical 16-bit mono WAV written here rather than committed: a 4400-frame square wave at
#     44100 Hz, so 8800 data bytes after a fixed 44-byte header.
wav="$TMP/tone.wav"
{
	printf 'RIFF\x84\x22\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x44\xac\x00\x00\x88\x58\x01\x00\x02\x00\x10\x00data\x60\x22\x00\x00'
	for ((i = 0; i < 44; i++)); do
		printf '\x40\x1f%.0s' {1..50} # 50 frames at about +8000
		printf '\xc0\xe0%.0s' {1..50} # 50 frames at about -8000
	done
} >"$wav"
echo '{ "name": "TST", "build": [{ "file": "tone.wav", "name": "SQR" }] }' >"$TMP/kit.json"
out="$TMP/build-kit.log"
"$CLI" lsdj-rom build-kit "$TMP/kit.json" "$TMP/out.kit" >"$out" 2>&1
check "lsdj-rom build-kit exits 0 once its compile settled" 0 $?
if [ "$(wc -c <"$TMP/out.kit" 2>/dev/null)" = "16384" ]; then
	echo "ok   - the bank was on disk when the process exited (16384 B)"
else
	echo "FAIL - no 16384-byte bank after build-kit exited 0"
	fails=$((fails + 1))
fi
echo '{ "name": "TST", "build": [{ "file": "nope.wav", "name": "SQR" }] }' >"$TMP/kit-missing.json"
"$CLI" lsdj-rom build-kit "$TMP/kit-missing.json" "$TMP/out-missing.kit" >"$TMP/build-kit-missing.out" 2>"$TMP/build-kit-missing.err"
check "a rejected compile exits 1" 1 $?
contains "the refusal carries the slot's reason" "$TMP/build-kit-missing.err" "did not compile"

#     A sample the bank holds only in part keeps the bytes that fit, so the read-back check cannot see it; the CLI
#     renders the compiler's reason on stderr instead. Two copies of one 123000-frame silent source (about 32000
#     frames at the kit rate, 15984 of the sample space's 16288 bytes) leave a few hundred bytes for the second.
big="$TMP/big.wav"
{
	printf 'RIFF\x14\xc1\x03\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x44\xac\x00\x00\x88\x58\x01\x00\x02\x00\x10\x00data\xf0\xc0\x03\x00'
	head -c 246000 /dev/zero # 123000 mono 16-bit frames, all zero
} >"$big"
echo '{ "name": "CLIP", "build": [{ "file": "big.wav", "name": "A" }, { "file": "big.wav", "name": "B" }] }' >"$TMP/kit-clip.json"
"$CLI" lsdj-rom build-kit "$TMP/kit-clip.json" "$TMP/clip.kit" >"$TMP/build-kit-clip.out" 2>"$TMP/build-kit-clip.err"
check "a partly placed sample still builds the kit" 0 $?
contains "the clipped slot is warned about, with the compiler's reason" "$TMP/build-kit-clip.err" \
	"warning: sample 1 (big.wav): the kit's sample space ran out"

#     A filter flag with no --gain is the case the old RPC refused outright (`Field named 'gain' not found`), so it is
#     driven here through the real flags: the build exits 0, and the bank differs from the same spec's without the flag,
#     which is what proves the effect reached the chain rather than being dropped.
echo '{ "name": "TST", "build": [{ "file": "tone.wav", "name": "SQR" }] }' >"$TMP/kit-filter.json"
"$CLI" lsdj-rom build-kit "$TMP/kit-filter.json" "$TMP/flat.kit" >"$TMP/build-flat.log" 2>&1
check "the filter case's plain build exits 0" 0 $?
"$CLI" lsdj-rom build-kit "$TMP/kit-filter.json" "$TMP/filtered.kit" --filter LowPass --cutoff 2000 >"$TMP/build-filtered.log" 2>&1
check "lsdj-rom build-kit compiles a --filter with no --gain" 0 $?
if cmp -s "$TMP/flat.kit" "$TMP/filtered.kit"; then
	echo "FAIL - the filter flag changed no byte of the bank"
	fails=$((fails + 1))
else
	echo "ok   - the filter flag reached the chain (the bank moved)"
fi

#     --filter without --cutoff takes the compiler's 5734 Hz, the kit rate's own Nyquist, so a source at or below
#     11468 Hz is refused with a Nyquist reason: the CLI does not know the rate and the refusal is the user's call, so
#     it is documented on the --cutoff help line rather than papered over with a source-relative default. The same 8000
#     Hz source compiles once --cutoff names a frequency under its Nyquist.
low="$TMP/low.wav"
{
	printf 'RIFF\x84\x22\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x40\x1f\x00\x00\x80\x3e\x00\x00\x02\x00\x10\x00data\x60\x22\x00\x00'
	head -c 8800 /dev/zero
} >"$low"
echo '{ "name": "LOW", "build": [{ "file": "low.wav", "name": "LO" }] }' >"$TMP/kit-low.json"
"$CLI" lsdj-rom build-kit "$TMP/kit-low.json" "$TMP/low-nocut.kit" --filter LowPass >"$TMP/build-low.out" 2>"$TMP/build-low.err"
check "a --filter with no --cutoff on an 8000 Hz source is refused" 1 $?
contains "the refusal names the Nyquist frequency" "$TMP/build-low.err" "Nyquist frequency"
"$CLI" lsdj-rom build-kit "$TMP/kit-low.json" "$TMP/low-cut.kit" --filter LowPass --cutoff 2000 >"$TMP/build-lowcut.log" 2>&1
check "the same source compiles with a --cutoff under its Nyquist" 0 $?

# 6d. `render` through the REAL binary, which test-native's render-cli.test.ts (the tool inside the test host) cannot
#     reach: the launcher's unbounded pump, the exit codes, the output streams and Ctrl-C. A render is an engine job
#     (docs/modular-graph-phase-d3-design.md), so this is also the check that the binary's files are the render
#     baseline's: the fixture-free trackfix case (the fixture tracker cart on the fixture console, with its battery
#     written by tracker/tools/make-sav.mjs), run from a RELATIVE working directory with relative arguments, must write
#     the golden's bytes (the hash on the golden's build target, which the binary names; the size anywhere).
TF_PACKS="$REPO/build/packs"
TF_ROM="$TF_PACKS/trackfix/1.0.0/roms/trackfix.rpfix"
MAKE_SAV="$REPO/packages/native/test/packs/console-fixture/tracker/tools/make-sav.mjs"
GOLDEN="$REPO/packages/retroplug/test-native/golden/render-baseline.json"
# The pack mode installs the console's pack and trackfix, so its path adds neither; the default mode loads both from
# the build. Section 8 reads this path too.
TF_PATH=""
if [ "$PACKS_MODE" != 1 ]; then TF_PATH="$TF_PACKS/consolefix/1.0.0$PSEP$TF_PACKS/trackfix/1.0.0"; fi
if [ -f "$TF_ROM" ] && [ -f "$GOLDEN" ] && command -v node >/dev/null 2>&1; then
	RD="$TMP/render"
	mkdir -p "$RD"
	cp "$TF_ROM" "$RD/trackfix.rpfix"
	node "$MAKE_SAV" "$RD/metro.sav" PING:69 PONG:76
	check "make-sav writes the render leg's battery" 0 $?
	out="$TMP/render.out"
	err="$TMP/render.err"
	(cd "$RD" && RETROPLUG_PACK_PATH="$(packpath "$TF_PATH")" RETROPLUG_DETERMINISTIC=1 "$CLI" render trackfix.rpfix \
		--sav metro.sav --song-index 0 --duration 4s --out metro.wav >"$out" 2>"$err")
	check "render of a relative path exits 0" 0 $?
	contains "render prints the song it loaded" "$out" 'song "PING" (slot 0)'
	contains "render prints its announcement with the paths as typed" "$out" \
		"rendering trackfix.rpfix → metro.wav (4000ms)…"
	contains "render prints the file it wrote" "$out" "metro.wav"
	contains "render prints its summary" "$out" "rendered trackfix.rpfix → metro.wav (@44100Hz)"
	# The fixture console says each system it builds on stderr; nothing else may be there.
	grep -v '^\[consolefix\] built system ' "$err" >"$TMP/render.err.rest"
	if [ -s "$TMP/render.err.rest" ]; then
		echo "FAIL - a clean render wrote to stderr"
		sed 's/^/       | /' "$TMP/render.err.rest" >&2
		fails=$((fails + 1))
	else
		echo "ok   - a clean render writes nothing to stderr"
	fi
	want="$(node -e '
const c = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).cases["trackfix/index-0/mix"].files[0];
console.log(c.hash, c.size);' "$GOLDEN")"
	got="$(node -e '
const d = require("fs").readFileSync(process.argv[1]);
let h = 0xcbf29ce484222325n;
for (const b of d) h = ((h ^ BigInt(b)) * 0x100000001b3n) & 0xffffffffffffffffn;
console.log(h.toString(16).padStart(16, "0"), d.length);' "$RD/metro.wav")"
	if [ "${got#* }" = "${want#* }" ]; then
		echo "ok   - the CLI's WAV is the golden's size (${got#* } B)"
	else
		echo "FAIL - the CLI's WAV is ${got#* } B, the golden's is ${want#* } B"
		fails=$((fails + 1))
	fi
	# Exact bytes are compared only on the golden's own build target, which the binary names (the same string the
	# test-native suites key on); a Linux x86_64 build by another compiler agrees on the size and not on a hash.
	# RP_RENDER_GOLDEN_REQUIRE_TARGET=1 (CI's linux-x64 job) turns that skip into a failure.
	cat >"$TMP/build-target.ts" <<'TS'
import { bootSession } from "retroplug-cli";
console.log("build-target " + bootSession().audio.buildTarget());
(globalThis as unknown as { tjs: { exit(code: number): void } }).tjs.exit(0);
TS
	have_target="$("$CLI" run "$TMP/build-target.ts" --out "$TMP/build-target" 2>/dev/null | sed -n 's/^build-target //p')"
	want_target="$(node -e '
console.log(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).target)' "$GOLDEN")"
	if [ -z "$have_target" ]; then
		# The binary always names its target, so a probe that printed none is a broken probe, not a foreign build.
		echo "FAIL - the CLI's WAV hash: the binary did not name its build target"
		fails=$((fails + 1))
	elif [ "$have_target" = "$want_target" ]; then
		if [ "${got%% *}" = "${want%% *}" ]; then
			echo "ok   - the CLI's WAV hashes to the golden's (${got%% *})"
		else
			echo "FAIL - the CLI's WAV hashes to ${got%% *}, the golden's is ${want%% *}"
			fails=$((fails + 1))
		fi
	elif [ "${RP_RENDER_GOLDEN_REQUIRE_TARGET:-}" = "1" ]; then
		echo "FAIL - the CLI's WAV hash: this build is $have_target, the golden's target is $want_target"
		fails=$((fails + 1))
	else
		echo "skip - the CLI's WAV hash: this build is $have_target, the golden's target is $want_target"
	fi

	# --role and --pull-ms reach the render: a live field of the fixture console's role (its transpose) moves the audio,
	# the same role at its default value moves none (so the role merged with the provider's and the song still loaded),
	# and on a fixed --duration the pull size moves no byte (render-chunks' property, through the binary).
	(cd "$RD" && RETROPLUG_PACK_PATH="$(packpath "$TF_PATH")" RETROPLUG_DETERMINISTIC=1 "$CLI" render trackfix.rpfix \
		--sav metro.sav --song-index 0 --duration 4s --role consolefix.transpose=12 --out metro-up.wav \
		>"$TMP/render-role.out" 2>&1)
	check "render --role exits 0" 0 $?
	(cd "$RD" && RETROPLUG_PACK_PATH="$(packpath "$TF_PATH")" RETROPLUG_DETERMINISTIC=1 "$CLI" render trackfix.rpfix \
		--sav metro.sav --song-index 0 --duration 4s --role consolefix.transpose=0 --out metro-zero.wav \
		>"$TMP/render-role0.out" 2>&1)
	check "render --role at the field's default exits 0" 0 $?
	if cmp -s "$RD/metro.wav" "$RD/metro-zero.wav"; then
		echo "ok   - render --role consolefix.transpose=0 writes the no-role bytes (the role merged; the song loaded)"
	else
		echo "FAIL - render --role consolefix.transpose=0 differs from no role: the role replaced the provider's"
		fails=$((fails + 1))
	fi
	(cd "$RD" && RETROPLUG_PACK_PATH="$(packpath "$TF_PATH")" RETROPLUG_DETERMINISTIC=1 "$CLI" render trackfix.rpfix \
		--sav metro.sav --song-index 0 --duration 4s --pull-ms 37 --out metro-37.wav >"$TMP/render-pull.out" 2>&1)
	check "render --pull-ms exits 0" 0 $?
	if cmp -s "$RD/metro.wav" "$RD/metro-up.wav"; then
		echo "FAIL - render --role consolefix.transpose=12 wrote the same WAV as no role"
		fails=$((fails + 1))
	else
		echo "ok   - render --role reaches the system the render builds (the WAV moved)"
	fi
	if cmp -s "$RD/metro.wav" "$RD/metro-37.wav"; then
		echo "ok   - render --pull-ms 37 writes the same bytes as the default pull"
	else
		echo "FAIL - render --pull-ms 37 changed the WAV"
		fails=$((fails + 1))
	fi
	(cd "$RD" && "$CLI" render trackfix.rpfix --role nodot >"$TMP/render-badrole.out" 2>&1)
	check "render --role without <kind>.<field>=<value> is refused" 1 $?
	contains "...naming the form" "$TMP/render-badrole.out" "--role needs <kind>.<field>=<value>"

	# A failed render and a usage error exit 1 with their messages, naming the path as typed.
	(cd "$RD" && RETROPLUG_PACK_PATH="$(packpath "$TF_PATH")" "$CLI" render nope.rpfix --duration 1s \
		>"$TMP/render-bad.out" 2>"$TMP/render-bad.err")
	check "render of a missing ROM exits 1" 1 $?
	contains "the missing-ROM message names the path as typed" "$TMP/render-bad.err" \
		"ERROR: render: could not load ROM: nope.rpfix"
	(cd "$RD" && RETROPLUG_PACK_PATH="$(packpath "$TF_PATH")" "$CLI" render trackfix.rpfix --split sideways \
		>"$TMP/render-use.out" 2>"$TMP/render-use.err")
	check "render with a bad flag value exits 1" 1 $?
	contains "the usage message says what was wrong" "$TMP/render-use.err" \
		"ERROR: render: --split must be one of mix|channels|pins (got sideways)"

	# Ctrl-C mid-render cancels the job: prompt, exit 1 (not 130, a signal death, or 0), and no WAV left behind (the
	# library streams to a cut.wav.<token>.part of its own and removes it). mGB renders at SameBoy's speed, so a 600 s
	# cap is far longer than the signal's wait; the fixture console renders so fast that its render could finish first.
	# mGB has no song integration, so no song flag rides this render (it would refuse the render before any .part
	# exists).
	cp "$REPO/packages/mgb/rom/mGB.gb" "$RD/mgb.gb"
	(cd "$RD" && exec "$CLI" render mgb.gb --duration 600s --out cut.wav >"$TMP/render-int.out" 2>"$TMP/render-int.err") &
	pid=$!
	for _ in $(seq 1 100); do
		compgen -G "$RD/cut.wav.*.part" >/dev/null && break
		sleep 0.1
	done
	sleep 1
	started=$SECONDS
	kill -INT "$pid" 2>/dev/null
	wait "$pid"
	code=$?
	if [ "$code" = "1" ]; then
		echo "ok   - an interrupted render exits 1"
	else
		echo "FAIL - an interrupted render exited $code, not 1"
		fails=$((fails + 1))
	fi
	if [ $((SECONDS - started)) -le 10 ]; then
		echo "ok   - the interrupt stopped the render promptly"
	else
		echo "FAIL - the interrupted render took $((SECONDS - started)) s to stop"
		fails=$((fails + 1))
	fi
	contains "an interrupted render reports it was cancelled" "$TMP/render-int.err" "ERROR: render: cancelled"
	if [ -e "$RD/cut.wav" ] || compgen -G "$RD/cut.wav.*.part" >/dev/null; then
		echo "FAIL - an interrupted render left cut.wav or a cut.wav.*.part behind"
		fails=$((fails + 1))
	else
		echo "ok   - an interrupted render left no WAV whose header claims no audio"
	fi
else
	echo "skip - render leg: the trackfix ROM (pnpm test:cli-ts builds it), the render golden or node is absent"
fi

# 6e. The harness RECORDS a rejection nothing handled, rather than leaving it to the runtime: uncancelled, txiki makes
#     it fatal, and whether a given leak killed the file with no TAP at all (every other case lost) or passed unseen
#     depended on whether it was dispatched before the harness had exited. A rejection handled a loop turn late counts,
#     as in Node.
RJ="$TMP/rejections"
mkdir -p "$RJ/src"
cat >"$RJ/src/late.test.ts" <<'EOF'
import { test, keepAlive } from "retroplug-cli";
keepAlive();
test("handles its rejection a turn late", async () => {
  const p = Promise.reject(new Error("late-handled"));
  await new Promise((r) => setTimeout(r, 1));
  await p.catch(() => {});
});
test("a clean case after it", () => {});
EOF
cat >"$RJ/src/skips.test.ts" <<'EOF'
import { test, skip } from "retroplug-cli";
test("skips but leaves a rejection", () => {
  void Promise.reject(new Error("left by the skipper"));
  skip("no fixture");
});
test("innocent after the skipper", () => {});
EOF
cat >"$RJ/src/outside.test.ts" <<'EOF'
import { test } from "retroplug-cli";
test("registered first", () => {});
Promise.reject(new Error("stray rejection at top level"));
EOF
out="$TMP/test-rj.log"
timeout 30 "$CLI" test "$RJ/src" -j1 >"$out" 2>&1
check "files with stray rejections fail the run" 1 $?
contains_line "a late-handled rejection fails ITS case" "$out" "not ok 1 - handles its rejection a turn late"
contains_line "...and the file's other cases still report" "$out" "ok 2 - a clean case after it"
contains "a rejection outside every case fails the file, saying so" "$out" "outside any test"
contains "a file whose only error is outside every case fails on its own" "$out" \
	"failed: late.test.js, outside.test.js, skips.test.js"
#     A case that skips, or throws, still owns the rejection it left: the next case is innocent.
contains_line "a case that skips with a rejection pending is not reported as a skip" "$out" \
	"not ok 1 - skips but leaves a rejection"
contains_line "...and the case after it is not blamed" "$out" "ok 2 - innocent after the skipper"

# 6f. Recording an error is not waiting for it. A case awaiting work that died first (a background task that threw
#     before signalling) used to wait for ever, since the record was read only once the case returned, which under
#     keepAlive() hung the run; and a timer's throw was blamed on whichever case was running when it fired. `timeout`
#     turns a regression into a 124 rather than a hung suite.
RW="$TMP/recorded"
mkdir -p "$RW/src"
cat >"$RW/src/dies.test.ts" <<'EOF'
import { test, keepAlive } from "retroplug-cli";
keepAlive();
test("awaits a background task that dies before signalling", async () => {
  let done!: () => void;
  const finished = new Promise<void>((r) => (done = r));
  void (async () => {
    await Promise.resolve();
    throw new Error("background task died");
    done();
  })();
  await finished;
});
test("a clean case after it", () => {});
EOF
cat >"$RW/src/blame.test.ts" <<'EOF'
import { test, keepAlive } from "retroplug-cli";
keepAlive();
test("leaves a timer that throws later", () => {
  setTimeout(() => {
    throw new Error("from the first test");
  }, 20);
});
test("innocent, and busy when that timer fires", async () => {
  await new Promise((r) => setTimeout(r, 60));
});
EOF
out="$TMP/test-rw.log"
timeout 30 "$CLI" test "$RW/src" -j1 >"$out" 2>&1
check "a case awaiting a dead task fails the run instead of hanging it" 1 $?
contains_line "...and fails THAT case" "$out" "not ok 1 - awaits a background task that dies before signalling"
contains "...with the reason" "$out" "background task died"
contains_line "...and the file's other cases still report" "$out" "ok 2 - a clean case after it"
contains_line "a timer's throw does not fail the innocent case running when it fires" "$out" \
	"ok 2 - innocent, and busy when that timer fires"
contains "...it is blamed on the case that created it" "$out" "from test 1, after it had finished"
contains "a file whose only error is a finished case's timer fails on its own" "$out" "failed: blame.test.js, dies.test.js"
contains "...and its TAP block names the case the timer came from" "$out" \
	"#   uncaught error in a timer (from test 1, after it had finished): from the first test"

# 6g. An error nothing caught ends a session, kept alive or not, with exit 1 and its text. txiki turns one (a throw in
#     an async module body, a rejection nothing cancelled, a throw in a timer) into a pending exception and a request to
#     stop ITS loop, and the launcher drives the loop itself, so it looks after each pump: a plain session says what
#     threw rather than only that it did not complete, a kept-alive one stops rather than pumping for ever (under `test`
#     it would wedge the whole run), and a timer's throw is not lost with exit 0. Ctrl-C on a kept-alive session with no
#     interrupt hook is a clean exit 0, and a hook that throws ends the session.
UC="$TMP/uncaught"
mkdir -p "$UC/src"
printf 'import { keepAlive } from "retroplug-cli";\nkeepAlive();\nthrow new Error("setup bug after keepAlive");\n' \
	>"$UC/src/ka.test.ts"
out="$TMP/run-ka.log"
timeout 20 "$CLI" run "$UC/src/ka.test.ts" >"$out" 2>&1
check "an uncaught error after keepAlive() exits 1, not a hang" 1 $?
contains "...and prints the error" "$out" "setup bug after keepAlive"
out="$TMP/test-ka.log"
timeout 20 "$CLI" test "$UC/src" >"$out" 2>&1
check "a test file that throws after keepAlive() fails the run, not hangs it" 1 $?
printf 'throw new Error("plain setup bug");\n' >"$UC/plain.ts"
out="$TMP/run-plain.log"
timeout 20 "$CLI" run "$UC/plain.ts" >"$out" 2>&1
check "an uncaught error without keepAlive() exits 1" 1 $?
contains "...and prints the error, not only that the session did not complete" "$out" "plain setup bug"
printf '%s\n' 'declare const tjs: { exit(code: number): void };' 'import { keepAlive } from "retroplug-cli";' \
	'keepAlive();' 'setTimeout(() => {' '  throw new Error("thrown in a timer");' '}, 5);' \
	'setTimeout(() => tjs.exit(0), 200);' >"$UC/timer.ts"
out="$TMP/run-timer.log"
timeout 20 "$CLI" run "$UC/timer.ts" >"$out" 2>&1
check "a timer's throw ends the session with exit 1, not a lost error and exit 0" 1 $?
contains "...and prints the error" "$out" "thrown in a timer"
#     An error a sibling callback's try/catch cleared before it was reported: the session ran on and exited 0. txiki's
#     stop request survives where the exception does not.
printf '%s\n' 'declare const tjs: { exit(code: number): void };' 'import { keepAlive } from "retroplug-cli";' \
	'keepAlive();' 'setTimeout(() => {' '  throw new Error("lost");' '}, 5);' 'setTimeout(() => {' \
	'  try {' '    JSON.parse("{");' '  } catch {}' '}, 5);' 'setTimeout(() => tjs.exit(0), 200);' >"$UC/lost.ts"
out="$TMP/run-lost.log"
timeout 20 "$CLI" run "$UC/lost.ts" >"$out" 2>&1
check "an error cleared by a sibling callback still ends the session (exit 1)" 1 $?
contains "...and says why" "$out" "a callback threw, and its error was cleared before it could be reported"
#     The same without keepAlive(): the bounded loop's own cleared-error path.
printf '%s\n' 'setTimeout(() => {' '  throw new Error("lost");' '}, 5);' 'setTimeout(() => {' '  try {' \
	'    JSON.parse("{");' '  } catch {}' '}, 5);' >"$UC/lost-bounded.ts"
out="$TMP/run-lost-bounded.log"
timeout 20 "$CLI" run "$UC/lost-bounded.ts" >"$out" 2>&1
check "an error cleared by a sibling callback ends a bounded session too (exit 1)" 1 $?
contains "...and says why" "$out" "a callback threw, and its error was cleared before it could be reported"
wait_ready() {
	for _ in $(seq 1 100); do
		grep -q '^ready$' "$1" 2>/dev/null && return 0
		sleep 0.1
	done
}
#     Ctrl-C on a kept-alive session, as a `.js` file the launcher runs itself (`run` on a `.ts` runs it in a child,
#     which a signal to the parent never reaches): no hook is a clean exit 0; a hook that throws synchronously ends it
#     with exit 1.
# A 0 ms timer fires only once the loop is pumping, after the launcher has installed its SIGINT handler: the script
# prints a marker from one, and the signal waits for it.
printf '%s\n' 'globalThis.__rp_keepAlive();' 'setTimeout(() => console.log("ready"), 0);' >"$UC/ka-idle.js"
timeout 20 "$CLI" "$UC/ka-idle.js" >"$TMP/run-ka-idle.log" 2>&1 &
pid=$!
wait_ready "$TMP/run-ka-idle.log"
kill -INT "$pid" 2>/dev/null
wait "$pid"
check "Ctrl-C on a kept-alive session with no interrupt hook exits 0" 0 $?
printf '%s\n' 'globalThis.__rp_keepAlive();' \
	'globalThis.__rp_onInterrupt(() => {' '  throw new Error("hook threw");' '});' \
	'setTimeout(() => console.log("ready"), 0);' >"$UC/ka-hook.js"
out="$TMP/run-ka-hook.log"
timeout 20 "$CLI" "$UC/ka-hook.js" >"$out" 2>&1 &
pid=$!
wait_ready "$out"
kill -INT "$pid" 2>/dev/null
wait "$pid"
check "a throwing interrupt hook ends a kept-alive session with exit 1" 1 $?
contains "...and prints the error" "$out" "hook threw"
#     A hook that ENDS the session itself (release the devices, then exit with the code a wrapper expects): the session
#     ends with the hook's code, and the marker that carried the unwinding out of tjs.exit is not an error to report.
printf '%s\n' 'globalThis.__rp_keepAlive();' \
	'globalThis.__rp_onInterrupt(() => {' '  tjs.exit(5);' '});' \
	'setTimeout(() => console.log("ready"), 0);' >"$UC/ka-exit.js"
out="$TMP/run-ka-exit.log"
timeout 20 "$CLI" "$UC/ka-exit.js" >"$out" 2>&1 &
pid=$!
wait_ready "$out"
kill -INT "$pid" 2>/dev/null
wait "$pid"
check "an interrupt hook that calls tjs.exit ends the session with its code" 5 $?
absent "...and never shows the exit's marker" "$out" "taken by the embedder's exit hook"

# 6h. tjs.exit returns to the launcher. txiki's exit called C exit() from inside the JS call, so main's frame (the
#     Teardown, the providers, the runtime) never unwound on a NORMAL exit - the launchpad a session claimed never got
#     its close bytes - and an error thrown in the same turn as a tjs.exit(0) was lost with exit 0. With txiki's exit
#     hook the exit unwinds like a thrown session or a Ctrl-C, so the same teardown runs, and the hook records what was
#     pending when exit was called. RETROPLUG_TEARDOWN_TRACE=1 makes the teardown say it ran.
#     The reference counts on these paths are checked by building this script against an assertions build:
#     `RETROPLUG_CLI=build-dbg/bin/retroplug-cli tools/run-cli-ts-tests.sh`, where a rejection's reason an exit path
#     forgot to free aborts JS_FreeRuntime's gc_obj_list check at exit (rc 134) instead of exiting 2. The release binary
#     cannot see that (quickjs-ng asserts only off NDEBUG), so the listener case below is a guard only in that run.
EX="$TMP/exit"
mkdir -p "$EX"
printf '%s\n' 'tjs.exit(0);' >"$EX/normal.js"
out="$TMP/run-exit-normal.log"
RETROPLUG_TEARDOWN_TRACE=1 timeout 20 "$CLI" "$EX/normal.js" >"$out" 2>&1
check "a normal tjs.exit(0) still exits 0" 0 $?
contains "...and runs the launcher's teardown first" "$out" "teardown: graph cleared, providers stopped"
printf '%s\n' 'tjs.exit(3);' >"$EX/three.js"
out="$TMP/run-exit-three.log"
timeout 20 "$CLI" "$EX/three.js" >"$out" 2>&1
check "tjs.exit(3) still exits 3" 3 $?
#     Two 0 ms timers in one loop turn: the first throws, the second asks for a clean exit. The hook is told an exception
#     was already pending, so the session fails with that error's text instead of exiting 0 silently.
printf '%s\n' 'setTimeout(() => {' '  throw new Error("thrown before the exit");' '}, 0);' \
	'setTimeout(() => tjs.exit(0), 0);' >"$EX/same-turn.js"
out="$TMP/run-exit-same-turn.log"
timeout 20 "$CLI" "$EX/same-turn.js" >"$out" 2>&1
check "an error thrown in the same turn as tjs.exit(0) exits 1" 1 $?
contains "...and prints the error" "$out" "thrown before the exit"
#     An error a SIBLING callback cleared in the same turn: the exception is gone, so the exit is the one place that can
#     still know something threw. txiki exposes the stop request, and the hook asks it.
printf '%s\n' 'setTimeout(() => {' '  throw new Error("lost before the exit");' '}, 0);' \
	'setTimeout(() => {' '  try {' '    JSON.parse("{");' '  } catch {}' '}, 0);' \
	'setTimeout(() => tjs.exit(0), 0);' >"$EX/same-turn-cleared.js"
out="$TMP/run-exit-cleared.log"
timeout 20 "$CLI" "$EX/same-turn-cleared.js" >"$out" 2>&1
check "an error a sibling cleared in the same turn as tjs.exit(0) exits 1" 1 $?
contains "...and says why" "$out" "a callback threw, and its error was cleared before it could be reported"
absent "...and the exit's own marker never reaches the log" "$out" "taken by the embedder's exit hook"
#     The DISPATCHER's own synchronous exits. cli/cli.ts calls tjs.exit from the module body for --version, the bare
#     index, an unknown command and a tool's --help, and cli/session.ts's runSession calls it for a synchronous tool
#     (lsdj-rom info with no argument falls into tjs.exit(1)). With the hook each of those exits unwinds through the
#     module's promise, and none of them is a failed session: the marker IS the unwinding, not an error.
timeout 20 "$CLI" --version >"$EX/version.out" 2>"$EX/version.err"
check "--version exits 0" 0 $?
quiet "...and says nothing on stderr" "$EX/version.err"
timeout 20 "$CLI" --help >"$EX/help.out" 2>"$EX/help.err"
check "--help exits 0" 0 $?
quiet "...and says nothing on stderr" "$EX/help.err"
timeout 20 "$CLI" >"$EX/bare.out" 2>"$EX/bare.err"
check "a bare call exits 2" 2 $?
absent "...and does not report a failed session" "$EX/bare.err" "session eval failed"
timeout 20 "$CLI" no-such-command >"$EX/unknown.out" 2>"$EX/unknown.err"
check "an unknown command exits 2" 2 $?
absent "...and does not report a failed session" "$EX/unknown.err" "session eval failed"
timeout 20 "$CLI" lsdj-rom info >"$EX/tool.out" 2>"$EX/tool.err"
check "a synchronous tool's own exit code stands (lsdj-rom info with no argument: 1)" 1 $?
contains "...and prints its usage" "$EX/tool.err" "usage: lsdj-rom info"
absent "...and does not report a failed session" "$EX/tool.err" "session eval failed"
absent "...and never shows the exit's marker" "$EX/tool.err" "taken by the embedder's exit hook"
#     An exit with a microtask queued behind it: nothing may run JS once the exit has been taken, so the job never runs
#     (before the fork honoured that, it did, and its side effects were the session's last word).
printf '%s\n' 'setTimeout(() => {' '  Promise.resolve().then(() => console.log("ran after exit"));' \
	'  tjs.exit(0);' '}, 0);' >"$EX/after-exit.js"
out="$TMP/run-exit-after.log"
timeout 20 "$CLI" "$EX/after-exit.js" >"$out" 2>&1
check "a clean exit after a queued microtask still exits 0" 0 $?
absent "...and the job queued behind it never ran" "$out" "ran after exit"
#     An exit the ENGINE swallows: quickjs-ng takes a promise executor's exception with JS_GetException and without the
#     uncatchable check, so the job that called tjs.exit returns normally and JS_ExecutePendingJob reports it done. The
#     drain checks the exit on every pass, so the job queued behind that one still does not run.
printf '%s\n' 'Promise.resolve().then(() => { new Promise(() => tjs.exit(0)); });' \
	'Promise.resolve().then(() => console.log("ran after exit"));' >"$EX/swallowed.js"
out="$TMP/run-exit-swallowed.log"
timeout 20 "$CLI" "$EX/swallowed.js" >"$out" 2>&1
check "an exit the engine swallows still exits 0" 0 $?
absent "...and the job queued behind it never ran either" "$out" "ran after exit"
#     A listener that ends the session ITSELF: its exit's uncatchable marker is the unwinding, not an error, so the
#     listener's status stands and nothing prints the marker. Both listeners a session can install - a rejection's and
#     the module's load event - go through a path that used to dump it.
printf '%s\n' 'addEventListener("unhandledrejection", () => tjs.exit(2));' \
	'Promise.reject(new Error("nothing caught this"));' >"$EX/listener-exit.js"
out="$TMP/run-exit-listener.log"
timeout 20 "$CLI" "$EX/listener-exit.js" >"$out" 2>&1
check "an unhandledrejection listener that exits ends the session with its code" 2 $?
quiet "...and the exit's marker is not printed as an error" "$out"
#     A listener that HANDLES a rejection: e.promise.catch() (or a .catch on one still queued) makes quickjs-ng tell the
#     tracker the promise is handled, which removes and frees that promise's entry. The dispatch used to walk the list in
#     place, so it then read, unlinked and freed the entry it was dispatching again (a segfault here), or held a pointer
#     to the next one; the fork's dispatch now takes each entry off the list before its event goes out.
printf '%s\n' '__rp_keepAlive();' 'addEventListener("unhandledrejection", (e) => {' \
	'  e.preventDefault();' '  e.promise.catch(() => {});' \
	'  setTimeout(() => { console.log("handled in its own listener"); tjs.exit(0); }, 100);' '});' \
	'Promise.reject(new Error("caught by its listener"));' >"$EX/listener-catch.js"
out="$TMP/run-listener-catch.log"
timeout 20 "$CLI" "$EX/listener-catch.js" >"$out" 2>&1
check "a listener that catches its own event's promise and cancels it goes on" 0 $?
contains "...and the session ran to its own exit" "$out" "handled in its own listener"
printf '%s\n' 'addEventListener("unhandledrejection", (e) => { e.promise.catch(() => {}); });' \
	'Promise.reject(new Error("caught but not cancelled"));' >"$EX/listener-catch-uncancelled.js"
out="$TMP/run-listener-catch-uncancelled.log"
timeout 20 "$CLI" "$EX/listener-catch-uncancelled.js" >"$out" 2>&1
check "a listener that catches its event's promise but does not cancel it aborts on the reason" 1 $?
contains "...and prints the reason" "$out" "Error: caught but not cancelled"
printf '%s\n' '__rp_keepAlive();' 'const seen = [];' 'Promise.reject(new Error("first"));' \
	'const second = Promise.reject(new Error("second"));' 'addEventListener("unhandledrejection", (e) => {' \
	'  seen.push(e.reason.message);' '  e.preventDefault();' '  second.catch(() => {});' \
	'  setTimeout(() => { console.log("events: " + seen.join(" ")); tjs.exit(0); }, 100);' '});' \
	>"$EX/listener-catch-later.js"
out="$TMP/run-listener-catch-later.log"
timeout 20 "$CLI" "$EX/listener-catch-later.js" >"$out" 2>&1
check "a listener that catches a rejection still queued behind its own goes on" 0 $?
contains_line "...and the one it caught is never dispatched" "$out" "events: first"
printf '%s\n' 'addEventListener("unhandledrejection", (e) => { e.promise.catch(() => {}); tjs.exit(3); });' \
	'Promise.reject(new Error("caught, then exited"));' >"$EX/listener-catch-exit.js"
out="$TMP/run-listener-catch-exit.log"
timeout 20 "$CLI" "$EX/listener-catch-exit.js" >"$out" 2>&1
check "a listener that catches its event's promise and then exits ends with its code" 3 $?
quiet "...and prints nothing" "$out"
#     A rejection a listener queues waits for the NEXT pass (as one queued behind the last entry always did): a listener
#     that queues one on every event must not keep a single pass, and so the loop's timers, from ever ending. A timer
#     that fires once an event has been seen is the proof; how soon the first event comes is the loop's, so the timer
#     polls for it (a fixed 50 ms raced a loaded runner's first event) and gives up after five seconds.
printf '%s\n' '__rp_keepAlive();' 'let events = 0;' 'addEventListener("unhandledrejection", (e) => {' \
	'  events++;' '  e.preventDefault();' '  Promise.reject(new Error("again"));' '});' \
	'Promise.reject(new Error("first"));' 'const started = Date.now();' \
	'const poll = setInterval(() => {' \
	'  if (events > 0) { console.log("the loop still turns"); clearInterval(poll); tjs.exit(0); }' \
	'  else if (Date.now() - started > 5000) { console.log("no event"); clearInterval(poll); tjs.exit(0); }' \
	'}, 10);' \
	>"$EX/listener-requeue.js"
out="$TMP/run-listener-requeue.log"
timeout 20 "$CLI" "$EX/listener-requeue.js" >"$out" 2>&1
check "a listener that queues a rejection on every event does not hold the loop" 0 $?
contains "...and the loop's timer still fired after an event" "$out" "the loop still turns"
printf '%s\n' 'addEventListener("load", () => tjs.exit(4));' >"$EX/load-exit.js"
out="$TMP/run-exit-load.log"
timeout 20 "$CLI" "$EX/load-exit.js" >"$out" 2>&1
check "a load listener that exits ends the session with its code" 4 $?
quiet "...and the exit's marker is not printed as an error" "$out"
#     A status that is not a number (a Symbol throws the conversion): the TypeError is the conversion's, not a session
#     error the exit was asked for, so it is not reported as one. The stock exit(-1) status stands, 255 to a shell.
printf '%s\n' 'tjs.exit(Symbol());' >"$EX/symbol-exit.js"
out="$TMP/run-exit-symbol.log"
timeout 20 "$CLI" "$EX/symbol-exit.js" >"$out" 2>&1
check "an exit whose argument is not a number exits -1 (255)" 255 $?
quiet "...and the conversion's TypeError is not reported as a session error" "$out"

# 7. Stripping is position-preserving: output length must equal input length, so a stack trace from the
#    emitted .js points at the right line of the .ts.
for f in pass.test fail.test helper; do
	src="$FIX/ts-harness/$f.ts"
	dst="$TMP/build-all/$f.js"
	if [ "$(wc -c <"$src")" = "$(wc -c <"$dst")" ]; then
		echo "ok   - $f.ts stripped to the same byte length (positions preserved)"
	else
		echo "FAIL - $f.ts changed length: $(wc -c <"$src") -> $(wc -c <"$dst")"
		fails=$((fails + 1))
	fi
done

# 8. Packs (docs/downloadable-packs-m2c-plan.md): the TS fixture pack's tool is a command, and the broken packs beside
#    it are refused with their reasons while the CLI goes on. The fixture is built by retroplug-ts-fixture-packs.
PACKS="$REPO/build/packs"
PACKPATH="$PACKS/tsfix/1.0.0${PSEP}$PACKS/tsfix-cliclash/1.0.0${PSEP}$PACKS/tsfix-undeclared/1.0.0"
PACKPATH="$PACKPATH${PSEP}$PACKS/tsfix-dependent/1.0.0${PSEP}$PACKS/tsfix-throws/1.0.0${PSEP}$PACKS/tsfix-protocol/1.0.0"
PACKPATH="$PACKPATH${PSEP}$PACKS/tsfix-proto/1.0.0${PSEP}$PACKS/tsfix-proto-ports/1.0.0"
PACKPATH="$PACKPATH${PSEP}$PACKS/tsfix-kind/1.0.0${PSEP}$PACKS/kindfix-taken/1.0.0"
RETROPLUG_PACK_PATH="$(packpath "$PACKPATH")" "$CLI" --help >"$TMP/packs-help.out" 2>"$TMP/packs-help.err"
check "packs: --help with the fixture packs" 0 $?
contains "packs: a pack's tool is in the index" "$TMP/packs-help.out" "tsfix-hello"
# ...and it closes the index: the shell's six commands first, then the packages' tools, then the pack's (cli/tools.ts
# composes a pack's tools after everything the binary links).
order="$(awk '/^commands:/ { on = 1; next } on && NF == 0 { exit } on { print $1 }' "$TMP/packs-help.out" |
	tr '\n' ' ')"
case "$order" in
"test run render analyze-capture grab-frame pack "*"tsfix-hello ")
	echo "ok   - packs: the pack's tool closes the index, after the shell's and the packages'" ;;
*)
	echo "FAIL - packs: the index's order is: $order"
	fails=$((fails + 1)) ;;
esac
contains "packs: a tool named after a built-in is refused" "$TMP/packs-help.err" \
	"[packs] pack tsfix-cliclash is refused:"
contains "packs: a role its manifest does not declare is refused" "$TMP/packs-help.err" \
	"contributes the role kind tsfix-undeclared, which its pack.json's provides.roles does not declare"
contains "packs: a pack requiring a refused pack is refused" "$TMP/packs-help.err" \
	"it requires the pack tsfix-throws, which is refused"
contains "packs: a protocol half with no protocol member is refused" "$TMP/packs-help.err" \
	"halves.protocol needs the protocol member"
contains "packs: a protocol node whose ports are not its wiring is refused in TS" "$TMP/packs-help.err" \
	"[packs] pack tsfix-proto-ports is refused: its protocol node rp.tsfix-proto-ports.echo has the ports"
contains "packs: a kinds half claiming a built-in app is refused natively" "$TMP/packs-help.err" \
	"[packs] pack kindfix-taken: its kinds half did not run beside the built-in script nodes"
contains "packs: ...and the refusal names the built-in app and its holder" "$TMP/packs-help.err" \
	"the controllerApps item lsdj-midimap, which this product's lsdj-launchpad holds"
absent "packs: the kinds fixture pack is refused nowhere" "$TMP/packs-help.err" "pack tsfix-kind"
absent "packs: ...and its folder was found" "$TMP/packs-help.err" "tsfix-kind/1.0.0"
RETROPLUG_PACK_PATH="$(packpath "$PACKPATH")" "$CLI" tsfix-hello >"$TMP/packs-run.out" 2>/dev/null
check "packs: a pack's tool runs" 0 $?
# A pack's tool is the pack's: with no pack installed or on the path, --help lists none of it (the pack mode's binary
# links no cart (_rp_cart_packages in CMakeLists.txt), so its carts' tools are absent the same way).
RETROPLUG_PACKS_DIR="$TMP/no-packs-8" RETROPLUG_PACK_PATH="" "$CLI" --help >"$TMP/nopack-tsfix-help.out" 2>&1
check "packs: --help with no pack exits 0" 0 $?
absent "packs: ...and lists no pack's tool" "$TMP/nopack-tsfix-help.out" "tsfix-hello"
contains "packs: the tool's output" "$TMP/packs-run.out" "hello from the ts fixture pack"
RETROPLUG_PACK_PATH="$(packpath "$PACKPATH")" "$CLI" render --help >/dev/null 2>&1
check "packs: a built-in command still routes beside them" 0 $?

# A session file loads the launch packs as the dispatcher does (docs/downloadable-packs-cli-plan.md): the render
# fixture pack's role reaches a system a `test` file boots.
SP="$TMP/session-packs"
mkdir -p "$SP/tests"
cp "$FIX/ts-harness-packs/tests/pack-role.test.ts" "$SP/tests/"
RETROPLUG_PACK_PATH="$(packpath "$PACKS/tsfix-render/1.0.0")" RP_GB_ROM="$REPO/packages/mgb/rom/mGB.gb" \
	"$CLI" test "$SP/tests" >"$TMP/session-packs.out" 2>&1
check "packs: a session file sees a launch pack's role" 0 $?
contains "packs: ...the role's construct hook ran in the session" "$TMP/session-packs.out" "tsfix-render: constructed"

# A session loads a pack live (docs/downloadable-packs-m3-plan.md): the render fixture pack, not on the launch path,
# reaches the next system the session boots.
LL="$TMP/live-load"
mkdir -p "$LL/tests"
cp "$FIX/ts-harness-packs/tests/live-load.test.ts" "$LL/tests/"
RETROPLUG_PACK_PATH="$(packpath "")" RP_LIVE_PACK="$PACKS/tsfix-render/1.0.0" \
	RP_GB_ROM="$REPO/packages/mgb/rom/mGB.gb" \
	"$CLI" test "$LL/tests" >"$TMP/live-load.out" 2>&1
check "packs: a session loads a pack live, and its next system carries the pack's role" 0 $?

# A render job's worker loads the packs' app and consoles halves (docs/downloadable-packs-m2d-plan.md): the fixture's
# role reaches the system the job builds, and adds nothing to its bytes. The render is of trackfix's song (a blank
# trackfix renders silence, so a cmp of two of them would compare nothing): a battery make-sav.mjs writes beside a copy
# of the ROM, selected with --song-index 0. Every invocation carries the console and trackfix (TF_PATH) beside the
# fixture pack it tests; the "no pack" leg carries those two alone.
# tf_render_dir <dir>: the ROM and its battery in <dir> as rom.rpfix and rom.sav.
# tfpath <pack folder>: the pack path of a render that loads the console and trackfix beside that folder.
tfpath() { packpath "${TF_PATH:+$TF_PATH$PSEP}$1"; }
tf_render_dir() {
	mkdir -p "$1"
	cp "$TF_ROM" "$1/rom.rpfix"
	node "$MAKE_SAV" "$1/rom.sav" PING:69 PONG:76
}
if [ -f "$TF_ROM" ] && command -v node >/dev/null 2>&1; then
	RR="$TMP/pack-render"
	tf_render_dir "$RR"
	(cd "$RR" && RETROPLUG_PACK_PATH="$(packpath "$TF_PATH")" RETROPLUG_DETERMINISTIC=1 "$CLI" render rom.rpfix \
		--sav rom.sav --song-index 0 --duration 1s --out plain.wav >plain.out 2>plain.err)
	check "packs: a render with no fixture pack exits 0" 0 $?
	(cd "$RR" && RETROPLUG_PACK_PATH="$(tfpath "$PACKS/tsfix-render/1.0.0")" RETROPLUG_DETERMINISTIC=1 \
		"$CLI" render rom.rpfix --sav rom.sav --song-index 0 --duration 1s --out packed.wav >packed.out 2>packed.err)
	check "packs: a render with the render fixture pack exits 0" 0 $?
	cat "$RR/packed.out" "$RR/packed.err" >"$RR/packed.all"
	contains "packs: the render job's worker constructed the pack's role" "$RR/packed.all" "tsfix-render: constructed"
	# The comparison below is of sound: two silent WAVs would match whatever the pack did.
	sounds "packs: the render the pack's role rides sounds" "$RR/plain.wav"
	if cmp -s "$RR/plain.wav" "$RR/packed.wav"; then
		echo "ok   - packs: the pack's role leaves the render's bytes as they were"
	else
		echo "FAIL - packs: the pack's role changed the render's bytes"
		fails=$((fails + 1))
	fi
	(cd "$RR" && RETROPLUG_PACK_PATH="$(tfpath "$PACKS/tsfix-throws/1.0.0")" RETROPLUG_DETERMINISTIC=1 \
		"$CLI" render rom.rpfix --sav rom.sav --song-index 0 --duration 1s --out thrown.wav >thrown.out 2>thrown.err)
	check "packs: a render beside a pack whose half throws still exits 0" 0 $?
	cat "$RR/thrown.out" "$RR/thrown.err" >"$RR/thrown.all"
	contains "packs: the render job's console names the refused pack" "$RR/thrown.all" "pack tsfix-throws is refused"
else
	echo "skip - packs render leg: the trackfix ROM (pnpm test:cli-ts builds it) or node is absent"
fi

# A render job's worker commits a pack's protocol data and placer, and its Engine plans and runs the pack's node
# (docs/downloadable-packs-m2e-plan.md): the fixture's placer says where its role's node was placed, nothing is refused,
# faulted or thrown, and the node writes nothing a core hears. mGB makes no sound without MIDI, so its WAV comparison
# only shows the pack adds nothing to a silent render; the trackfix leg (in the ROM gate below) compares real audio.
# proto_render_leg <label> <dir> <rom file> <pack path> [render args]: renders with and without the pack, then checks
# both; the pack path is what both renders load beside the pack under test.
proto_render_leg() {
	local label="$1" RP="$2" rom="$3" base="$4"
	shift 4
	(cd "$RP" && RETROPLUG_PACK_PATH="$(packpath "$base")" RETROPLUG_DETERMINISTIC=1 "$CLI" render "$rom" "$@" \
		--duration 1s --out plain.wav >plain.out 2>plain.err)
	check "packs: a render of $label with no fixture pack exits 0" 0 $?
	(cd "$RP" && RETROPLUG_PACK_PATH="$(packpath "${base:+$base$PSEP}$PACKS/tsfix-proto/1.0.0")" \
		RETROPLUG_DETERMINISTIC=1 "$CLI" render "$rom" "$@" --duration 1s --out proto.wav >proto.out 2>proto.err)
	check "packs: a render of $label with the protocol fixture pack exits 0" 0 $?
	cat "$RP/proto.out" "$RP/proto.err" >"$RP/proto.all"
	contains "packs: the $label render's placer saw the pack's node placed" "$RP/proto.all" \
		"tsfix-proto: placed rp.tsfix-proto.echo on system"
	if cmp -s "$RP/plain.wav" "$RP/proto.wav"; then
		echo "ok   - packs: the protocol fixture leaves the $label render's bytes as they were"
	else
		echo "FAIL - packs: the protocol fixture changed the $label render's bytes"
		fails=$((fails + 1))
	fi
	# A node that throws as it is created still renders and exits 0; it only logs.
	if grep -qE "refused|faulted|\[script\]" "$RP/proto.all"; then
		echo "FAIL - packs: the $label protocol render logged a fault: $(grep -E "refused|faulted|\[script\]" "$RP/proto.all" | head -1)"
		fails=$((fails + 1))
	else
		echo "ok   - packs: nothing was refused, faulted or thrown in the $label protocol render"
	fi
}
RP="$TMP/proto-render"
mkdir -p "$RP"
cp "$REPO/packages/mgb/rom/mGB.gb" "$RP/rom.gb"
proto_render_leg mGB "$RP" rom.gb ""
if [ -f "$TF_ROM" ] && command -v node >/dev/null 2>&1; then
	RP="$TMP/proto-render-tf"
	tf_render_dir "$RP"
	proto_render_leg trackfix "$RP" rom.rpfix "$TF_PATH" --sav rom.sav --song-index 0
	# The leg's comparison is of real audio only if the render sounds (mGB's, above, is silent by design).
	sounds "packs: the trackfix render the protocol fixture rides sounds" "$RP/plain.wav"
fi

# 9. The consoles a product links or loads as packs (docs/downloadable-packs-cli-plan.md): a session file builds NES
#    and SMS systems. Run in both modes: both CLIs link no cart, and the default gets Mesen from the pack beside it and
#    the pack mode's from its install. The Mesen half boots two images this leg writes (a loadable iNES ROM, a Sega ROM
#    with its header), so it needs no cart. smsggdj's own tests are its repo's, and BlipToaster's run in its repo's CI.
CS="$TMP/console-session"
mkdir -p "$CS/tests"
cp "$FIX/ts-harness-console/tests/console.test.ts" "$CS/tests/"
if command -v node >/dev/null 2>&1; then
	node -e '
const fs = require("fs");
const nes = Buffer.alloc(0x10 + 0x4000);
nes.set([0x4e, 0x45, 0x53, 0x1a, 0x01, 0x00, 0x12, 0x00], 0);
nes.set([0x4c, 0x00, 0xc0], 0x10);
nes.set([0x00, 0xc0], 0x10 + 0x3ffc);
const sms = Buffer.alloc(0x8000);
sms.write("TMR SEGA", 0x7ff0, "latin1");
sms[0x7fff] = 0x40;
fs.writeFileSync(process.argv[1], nes);
fs.writeFileSync(process.argv[2], sms);
' "$CS/image.nes" "$CS/image.sms"
	check "consoles: the leg writes its NES and SMS images" 0 $?
	RP_NES_ROM="$CS/image.nes" RP_SMS_ROM="$CS/image.sms" "$CLI" test "$CS/tests" >"$TMP/console.out" 2>&1
	check "consoles: a session boots a NES image and an SMS image on Mesen" 0 $?
	contains "consoles: ...both cases passed" "$TMP/console.out" "# 2 passed, 0 skipped, 0 failed"
else
	echo "skip - consoles: node is absent, so the leg cannot write its NES and SMS images"
fi

# 9b. The fixture console, RetroPlug's own: a session boots its ROM on a CLI that links no console, from the pack on the
#     pack path (the default mode) or installed from its archive (the pack mode). Nothing outside RetroPlug is needed.
FC="$TMP/fixture-console"
mkdir -p "$FC/tests"
cp "$FIX/ts-harness-console/tests/fixture-console.test.ts" "$FC/tests/"
FIXDIR="$REPO/packages/native/test/packs/console-fixture"
RETROPLUG_PACK_PATH="$(packpath "$PACKS/consolefix/1.0.0")" RP_FIX_ROM="$FIXDIR/roms/tone.rpfix" \
	"$CLI" test "$FC/tests" >"$TMP/fixture-console.out" 2>&1
check "fixture console: a session boots it and a note sounds" 0 $?
contains "fixture console: ...the case passed" "$TMP/fixture-console.out" "# 1 passed, 0 skipped, 0 failed"

# 9c. The SDK's headless menu model (menuModel): a session composes trackfix's instance menu from its pack's ui half (on
#     the path in the default mode, installed in the pack mode) and runs its rows, on the real backend.
MM="$TMP/menu-model"
mkdir -p "$MM/tests"
cp "$FIX/ts-harness-console/tests/menu-model.test.ts" "$MM/tests/"
RETROPLUG_PACK_PATH="$(packpath "$TF_PATH")" RP_TF_ROM="$TF_ROM" RP_FIX_ROM="$FIXDIR/roms/tone.rpfix" \
	"$CLI" test "$MM/tests" --out "$TMP/build-menu-model" --fail-on-skip >"$TMP/menu-model.out" 2>&1
check "menu model: a session composes trackfix's instance menu and runs its rows" 0 $?
contains "menu model: ...every case passed" "$TMP/menu-model.out" "# 5 passed, 0 skipped, 0 failed"
# ...and refuses a pack whose ui half did not load: a copy of trackfix whose ui.js throws, beside the console.
MR="$TMP/menu-refused"
mkdir -p "$MR/tests" "$MR/trackfix"
cp "$FIX/ts-harness-console/tests/menu-model-refused.test.ts" "$MR/tests/"
cp -R "$PACKS/trackfix/1.0.0/." "$MR/trackfix/"
printf 'throw new Error("this ui half is broken on purpose");\nexport default {};\n' >"$MR/trackfix/js/ui.js"
RETROPLUG_PACKS_DIR="$TMP/no-packs" RETROPLUG_PACK_PATH="$(packpath "$PACKS/consolefix/1.0.0$PSEP$MR/trackfix")" \
	"$CLI" test "$MR/tests" --out "$TMP/build-menu-refused" --fail-on-skip >"$TMP/menu-refused.out" 2>&1
check "menu model: a pack whose ui half fails is named in the refusal" 0 $?
contains "menu model: ...the refusal case passed" "$TMP/menu-refused.out" "# 1 passed, 0 skipped, 0 failed"

# 9d. risa's own tests (packages/risa/test/cli, then test/parity), SDK-only, run as its repo will run them: from the
#     pack's folder (a case reads pack.json, package.json and its records there), on Mesen (beside the CLI, or installed
#     in the pack mode) with the in-tree risa pack on the path. risa's ROMs and the risa-written saves its oracle cases
#     read are in no repo: they are the local resources tree (RETROPLUG_RESOURCES_DIR, else ../resources), handed over
#     as `-- --resources <dir>` only where it holds roms/risa. Each file whose cases need it may skip its count
#     (RISA_CLI_SKIPS, RISA_PARITY_SKIPS), so a run without the tree (CI's) runs the public set and any other skip
#     fails; a by-hand full run passes the tree and allows none (spec/06).
RISA_CLI_SKIPS="rom-rules=1 oracle=15 dsp-risa-sync=2 dsp-risa-sync-grid=1 dsp-risa-sync-locate=2 layout-220=1 layout-230=1 kit-boot=2 live-load=1 overlay-live=1 render=5 rom-boot=1 rom-tool-release=2 runtime-live=1 songs-live=1 working-dirty=1"
RISA_PARITY_SKIPS="risa=2 blocks-tiny-risa=3 render-baseline=2"
RSD="$REPO/packages/risa"
RSP="$(packpath "$PACKS/risa/$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$RSD/pack.json" | head -1)")"
RES_DIR="${RETROPLUG_RESOURCES_DIR:-$REPO/../resources}"
RES_ARGS=()
if [ -d "$RES_DIR/roms/risa" ]; then RES_ARGS=(-- --resources "$(cd "$RES_DIR" && pwd)"); fi
RISA_ALLOW=()
for a in $RISA_CLI_SKIPS; do RISA_ALLOW+=(--allow-skip "$a"); done
(cd "$RSD" && RETROPLUG_PACK_PATH="$RSP" "$CLI" test test/cli --out "$TMP/build-risa" --fail-on-skip \
	${RISA_ALLOW[@]+"${RISA_ALLOW[@]}"} ${RES_ARGS[@]+"${RES_ARGS[@]}"}) >"$TMP/risa.out" 2>&1
check "risa: the pack's own tests pass" 0 $?
contains "risa: ...every file ran" "$TMP/risa.out" "PASS: 42/42 test file(s) ok"
# ...and the built pack's own halves: the kit contracts are imported (the other packages' modules the host provides) and
# the helpers are bundled, the cli half reaches the N8 bridge, and the protocol half is import-free, with its one node.
RSJ="$PACKS/risa/$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$RSD/pack.json" | head -1)/js"
grep -Eq 'from ?"@retroplug/dsp/kitJobs"' "$RSJ/app.js"
check "risa: js/app.js imports @retroplug/dsp/kitJobs" 0 $?
grep -Eq 'from ?"@retroplug/dsp/chain"' "$RSJ/app.js"
check "risa: js/app.js imports @retroplug/dsp/chain" 0 $?
grep -Eq 'from ?"@retroplug/dsp/pack"' "$RSJ/app.js"
check "risa: js/app.js bundles @retroplug/dsp/pack (no import of it)" 1 $?
grep -Eq 'from ?"@retroplug/tracker/nes/font"' "$RSJ/app.js"
check "risa: js/app.js bundles @retroplug/tracker/nes/font (no import of it)" 1 $?
grep -Eq 'from ?"@retroplug/n8/bridge"' "$RSJ/cli.js"
check "risa: js/cli.js imports @retroplug/n8/bridge" 0 $?
grep -Eq '(^|[^A-Za-z_])import[ {"(]' "$RSJ/protocol.js"
check "risa: js/protocol.js holds no import" 1 $?
grep -Eq 'rp\.risa\.sync' "$RSJ/protocol.js"
check "risa: js/protocol.js registers rp.risa.sync" 0 $?
# ...and its exact goldens (test/parity: the parity groups, the render baseline, the kit parity), whose cores power on
# in a fixed state; CI's linux x64 job is their target and sets the REQUIRE_TARGET variables.
RISA_PALLOW=()
for a in $RISA_PARITY_SKIPS; do RISA_PALLOW+=(--allow-skip "$a"); done
(cd "$RSD" && RETROPLUG_DETERMINISTIC=1 RETROPLUG_PACK_PATH="$RSP" "$CLI" test test/parity \
	--out "$TMP/build-risa-parity" --fail-on-skip ${RISA_PALLOW[@]+"${RISA_PALLOW[@]}"} \
	${RES_ARGS[@]+"${RES_ARGS[@]}"}) >"$TMP/risa-parity.out" 2>&1
check "risa: the pack's exact goldens hold" 0 $?
contains "risa: ...every parity file ran" "$TMP/risa-parity.out" "PASS: 4/4 test file(s) ok"

# 9e. The SDK's node rig (NodeRig) on a pack's protocol half, imported as a module (pack:<id>/protocol): trackfix's
#     sync node, on the path in the default mode and installed in the pack mode.
NR="$TMP/node-rig"
mkdir -p "$NR/tests"
cp "$FIX/ts-harness-console/tests/node-rig.test.ts" "$NR/tests/"
RETROPLUG_PACK_PATH="$(packpath "$TF_PATH")" \
	"$CLI" test "$NR/tests" --out "$TMP/build-node-rig" --fail-on-skip >"$TMP/node-rig.out" 2>&1
check "node rig: a test drives trackfix's protocol node through the SDK" 0 $?
contains "node rig: ...every case passed" "$TMP/node-rig.out" "# 2 passed, 0 skipped, 0 failed"

# 9f. The SDK's mock projects (mockProjects, over the rp:mock host): a store graph with no core, on trackfix (on the
#     path in the default mode, installed in the pack mode).
MP="$TMP/mock-projects"
mkdir -p "$MP/tests"
cp "$FIX/ts-harness-console/tests/mock-projects.test.ts" "$MP/tests/"
RETROPLUG_PACK_PATH="$(packpath "$TF_PATH")" \
	"$CLI" test "$MP/tests" --out "$TMP/build-mock-projects" --fail-on-skip >"$TMP/mock-projects.out" 2>&1
check "mock projects: a session's tracker host saves trackfix's song with no core" 0 $?
contains "mock projects: ...every case passed" "$TMP/mock-projects.out" "# 2 passed, 0 skipped, 0 failed"

# 9g. The SDK's kit compile (AudioDriver.compileKitFormat) dispatching to a loaded pack's registered format: trackfix's
#     NES DMC bank, on the path in the default mode and installed in the pack mode.
KF="$TMP/kit-format"
mkdir -p "$KF/tests"
cp "$FIX/ts-harness-console/tests/kit-format.test.ts" "$KF/tests/"
RETROPLUG_PACK_PATH="$(packpath "$TF_PATH")" \
	"$CLI" test "$KF/tests" --out "$TMP/build-kit-format" --fail-on-skip >"$TMP/kit-format.out" 2>&1
check "kit format: the SDK's compileKitFormat compiles trackfix's DMC bank" 0 $?
contains "kit format: ...every case passed" "$TMP/kit-format.out" "# 3 passed, 0 skipped, 0 failed"

# 10. Installing packs (docs/downloadable-packs-m4a-plan.md): the TS fixture pack's archive installed into a scratch
#     data root and loaded, a second version waiting for the next launch, a remove, a refused archive leaving nothing,
#     and --pack loading a development folder, standing in for an installed one and reaching a session child. The
#     archives are made here with retroplug_pack()'s own script, at the versions the cases need.
AR="$TMP/archives"
mkdir -p "$AR"
mkpack() { cmake -DDIR="$1" -DOUT="$2" -P "$REPO/cmake/pack-archive.cmake" >/dev/null; } # mkpack <folder> <file>
retag() { # retag <from folder> <to folder> <version>: a copy at another version
	rm -rf "$2"
	mkdir -p "$(dirname "$2")"
	cp -R "$1" "$2"
	sed -i.bak "s/\"version\": *\"1\.0\.0\"/\"version\": \"$3\"/" "$2/pack.json" && rm -f "$2/pack.json.bak"
}
mkpack "$PACKS/tsfix/1.0.0" "$AR/tsfix-1.0.0.rppack"
retag "$PACKS/tsfix/1.0.0" "$TMP/tsfix-next/1.0.1" 1.0.1
mkpack "$TMP/tsfix-next/1.0.1" "$AR/tsfix-1.0.1.rppack"
PK="$TMP/pk"
# a command on the scratch root, no development packs (none from the path, none beside the binary)
pk() { RETROPLUG_PACKS_DIR="$PK" RETROPLUG_PACK_PATH="" RETROPLUG_NO_BUNDLED_PACKS=1 "$CLI" "$@"; }

pk pack install "$AR/tsfix-1.0.0.rppack" >"$TMP/pk-1.out" 2>"$TMP/pk-1.err"
check "pack install: a fresh archive exits 0" 0 $?
contains_line "pack install: ...names the pack and its version" "$TMP/pk-1.out" "tsfix 1.0.0 installed"
contains_line "pack install: ...and loads it now" "$TMP/pk-1.out" "loaded"
[ -f "$PK/tsfix/1.0.0/pack.json" ] && echo "ok   - pack install: the version folder is in place" ||
	{ echo "FAIL - pack install: no $PK/tsfix/1.0.0/pack.json"; fails=$((fails + 1)); }
pk pack list --json >"$TMP/pk-list-1.json" 2>/dev/null
check "pack list --json exits 0" 0 $?
contains "pack list: ...the installed pack is loaded" "$TMP/pk-list-1.json" '"status": "loaded"'
contains "pack list: ...from the data root" "$TMP/pk-list-1.json" '"origin": "installed"'
pk tsfix-hello >"$TMP/pk-hello.out" 2>/dev/null
check "pack install: the installed pack's tool runs at the next launch" 0 $?
contains "pack install: ...the tool's output" "$TMP/pk-hello.out" "hello from the ts fixture pack"

# The install's own process loaded 1.0.0 at its launch, so 1.0.1 waits; the next command's launch settles, and loads it.
pk pack install "$AR/tsfix-1.0.1.rppack" >"$TMP/pk-2.out" 2>"$TMP/pk-2.err"
check "pack install: a second version exits 0" 0 $?
contains_line "pack install: ...it waits for the next launch, naming the loaded one" "$TMP/pk-2.out" \
	"takes effect at the next launch (1.0.0 is loaded)"
pk pack list --json >"$TMP/pk-list-2.json" 2>/dev/null
contains "pack list: the next launch loads 1.0.1" "$TMP/pk-list-2.json" '"version": "1.0.1"'
absent "pack list: ...with nothing pending" "$TMP/pk-list-2.json" '"pending"'
[ ! -e "$PK/tsfix/1.0.0" ] && echo "ok   - pack install: ...and its settle deleted 1.0.0" ||
	{ echo "FAIL - pack install: $PK/tsfix/1.0.0 is still there"; fails=$((fails + 1)); }
pk pack install "$AR/tsfix-1.0.1.rppack" >/dev/null 2>"$TMP/pk-again.err"
check "pack install: the same version again exits 1" 1 $?
contains "pack install: ...a fix ships as a new version" "$TMP/pk-again.err" "a fix ships as a new version"

pk pack remove tsfix >"$TMP/pk-rm.out" 2>&1
check "pack remove exits 0" 0 $?
contains_line "pack remove: ...at the next launch" "$TMP/pk-rm.out" "tsfix is removed at the next launch"
pk pack list --json >"$TMP/pk-list-3.json" 2>/dev/null
check "pack list: the listing after the remove exits 0" 0 $?
contains_line "pack list: the next launch has no tsfix" "$TMP/pk-list-3.json" "[]"
[ ! -e "$PK/tsfix" ] && echo "ok   - pack remove: the next launch deleted its folder" ||
	{ echo "FAIL - pack remove: $PK/tsfix is still there"; fails=$((fails + 1)); }
pk pack remove tsfix >/dev/null 2>"$TMP/pk-rm-again.err"
check "pack remove: an id that is not installed exits 1" 1 $?
contains "pack remove: ...saying so" "$TMP/pk-rm-again.err" "pack tsfix is not installed"

mkdir -p "$TMP/nopackjson"
cp -R "$PACKS/tsfix/1.0.0/js" "$TMP/nopackjson/"
(cd "$TMP/nopackjson" && cmake -E tar cf "$AR/bad.rppack" --format=zip js)
(cd "$PK" && find . | sort) >"$TMP/pk-before.txt"
pk pack install "$AR/bad.rppack" >/dev/null 2>"$TMP/pk-bad.err"
check "pack install: an archive with no pack.json exits 1" 1 $?
contains "pack install: ...naming what is missing" "$TMP/pk-bad.err" "has no pack.json at its root"
(cd "$PK" && find . | sort) >"$TMP/pk-after.txt"
if compgen -G "$PK/*/.install-*" >/dev/null || ! cmp -s "$TMP/pk-before.txt" "$TMP/pk-after.txt"; then
	echo "FAIL - pack install: a refused archive changed the data root"
	diff "$TMP/pk-before.txt" "$TMP/pk-after.txt" >&2
	fails=$((fails + 1))
else
	echo "ok   - pack install: a refused archive left the data root as it was"
fi

# 10b. The index commands (docs/downloadable-packs-part4a-plan.md, Task 10): `pack search`, `pack install <id>`, `pack
#      update` and `pack list`'s update mark against signed indexes made here by tools/fixtures/pack-index/make-index.js,
#      by path and over HTTP from tools/fixtures/pack-index/serve.js. Both fixtures are plain .js files the launcher runs
#      in-process (`run` on a .ts runs a child, which a signal to this script never reaches). Every case runs on fresh
#      roots, data and cache, so the developer's own cache is never read or written.
FXI="$REPO/tools/fixtures/pack-index"
APILEVEL="$(sed -n 's/.*"apiLevel": *\([0-9]*\).*/\1/p' "$PACKS/tsfix/1.0.0/pack.json" | head -1)"
PK2="$TMP/pk2" PK2C="$TMP/pk2c"
# pki <args>: a pack command on the current fresh roots, no development packs, no bundled ones
pki() {
	RETROPLUG_PACKS_DIR="$PK2" RETROPLUG_PACKS_CACHE_DIR="$PK2C" RETROPLUG_PACK_PATH="" RETROPLUG_NO_BUNDLED_PACKS=1 \
		"$CLI" "$@"
}
fresh() { # fresh <name>: new data and cache roots
	PK2="$TMP/pk2-$1"
	PK2C="$TMP/pk2c-$1"
	rm -rf "$PK2" "$PK2C"
	mkdir -p "$PK2" "$PK2C"
}
SRVLOG="$TMP/pack-index-serve.log"
rm -f "$TMP/pack-index.port"
timeout 300 "$CLI" "$FXI/serve.js" "$AR" "$TMP/pack-index.port" >"$SRVLOG" 2>&1 &
SRV=$!
wait_ready "$SRVLOG"
IDXPORT="$(cat "$TMP/pack-index.port" 2>/dev/null)"
[ -n "$IDXPORT" ] && echo "ok   - the index fixture server is listening" ||
	{ echo "FAIL - the index fixture server did not start"; cat "$SRVLOG" >&2; fails=$((fails + 1)); }
BASEURL="http://127.0.0.1:$IDXPORT"
IKEYFILE="$TMP/pack-index.key"
mkindex() { # mkindex <folder name> <sequence> <keyfile> <id> <version> <archive>...: the key it prints, base64
	local name=$1 seq=$2 keyfile=$3
	shift 3
	"$CLI" "$FXI/make-index.js" "$AR/$name" "$BASEURL" "$APILEVEL" "$seq" "$keyfile" "$@" | sed -n 's/^key //p'
}
IKEY="$(mkindex idx1 10 "$IKEYFILE" tsfix 1.0.0 "$AR/tsfix-1.0.0.rppack")"
[ -n "$IKEY" ] && echo "ok   - make-index.js wrote a signed index and printed its key" ||
	{ echo "FAIL - make-index.js printed no key"; fails=$((fails + 1)); }
IKEY2="$(mkindex idx1b 10 "$IKEYFILE" tsfix 1.0.0 "$AR/tsfix-1.0.0.rppack")"
[ "$IKEY" = "$IKEY2" ] && echo "ok   - make-index.js reuses the key file's key" ||
	{ echo "FAIL - the key file's key changed ($IKEY, $IKEY2)"; fails=$((fails + 1)); }

fresh main
export RETROPLUG_PACK_INDEX_KEY="$IKEY"
RETROPLUG_PACK_INDEX="$AR/idx1/index.json" pki pack search >"$TMP/pi-search.out" 2>"$TMP/pi-search.err"
check "pack search: an index by path exits 0" 0 $?
contains_line "pack search: ...lists the pack" "$TMP/pi-search.out" \
	"tsfix  1.0.0  MIT  https://github.com/retroplug/fixture  tsfix"
RETROPLUG_PACK_INDEX="$AR/idx1/index.json" pki pack search nomatch >"$TMP/pi-nomatch.out" 2>&1
check "pack search: a text nothing matches exits 0" 0 $?
contains_line "pack search: ...says so" "$TMP/pi-nomatch.out" "no packs match"
RETROPLUG_PACK_INDEX="$AR/idx1/index.json" pki pack install tsfix >"$TMP/pi-install.out" 2>"$TMP/pi-install.err"
check "pack install <id>: from an index by path, the archive over HTTP, exits 0" 0 $?
contains_line "pack install <id>: ...names the pack and its version" "$TMP/pi-install.out" "tsfix 1.0.0 installed"
contains_line "pack install <id>: ...and loads it now" "$TMP/pi-install.out" "loaded"
pki tsfix-hello >"$TMP/pi-hello.out" 2>/dev/null
check "pack install <id>: the installed pack's tool runs at the next launch" 0 $?
contains "pack install <id>: ...the tool's output" "$TMP/pi-hello.out" "hello from the ts fixture pack"

# Update: a newer index over 1.0.0 and 1.0.1, the same key, a higher sequence. list fetches nothing, so it sees the
# update only once a search has cached the new index.
mkindex idx2 20 "$IKEYFILE" tsfix 1.0.0 "$AR/tsfix-1.0.0.rppack" tsfix 1.0.1 "$AR/tsfix-1.0.1.rppack" >/dev/null
RETROPLUG_PACK_INDEX="$AR/idx2/index.json" pki pack list >"$TMP/pi-list-1.out" 2>&1
check "pack list: before the newer index is cached exits 0" 0 $?
absent "pack list: ...fetches nothing, so it shows no update" "$TMP/pi-list-1.out" "update available"
RETROPLUG_PACK_INDEX="$AR/idx2/index.json" pki pack search >"$TMP/pi-search2.out" 2>&1
check "pack search: the newer index exits 0" 0 $?
RETROPLUG_PACK_INDEX="$AR/idx2/index.json" pki pack list >"$TMP/pi-list-2.out" 2>&1
contains "pack list: ...then shows the update" "$TMP/pi-list-2.out" "update available: 1.0.1"
RETROPLUG_PACK_INDEX="$AR/idx2/index.json" pki pack update >"$TMP/pi-update.out" 2>"$TMP/pi-update.err"
check "pack update: exits 0" 0 $?
contains_line "pack update: ...the new version waits for the next launch" "$TMP/pi-update.out" \
	"takes effect at the next launch (1.0.0 is loaded)"
RETROPLUG_PACK_INDEX="$AR/idx2/index.json" pki pack update >"$TMP/pi-update2.out" 2>&1
check "pack update: again exits 0" 0 $?
contains "pack update: ...everything is up to date" "$TMP/pi-update2.out" "every installed pack is up to date"

# Rollback: the first index (a lower sequence, the same key) is refused once the newer one is cached.
RETROPLUG_PACK_INDEX="$AR/idx1/index.json" pki pack search >"$TMP/pi-rollback.out" 2>"$TMP/pi-rollback.err"
check "pack search: an index older than the cached one exits 1" 1 $?
contains "pack search: ...says it is older" "$TMP/pi-rollback.err" "older than the"

# Over HTTP, into another fresh root.
fresh http
RETROPLUG_PACK_INDEX="$BASEURL/idx2/index.json" pki pack install tsfix@1.0.0 >"$TMP/pi-http.out" 2>"$TMP/pi-http.err"
check "pack install <id>@<version>: the index and the archive over HTTP exits 0" 0 $?
contains_line "pack install <id>@<version>: ...installed" "$TMP/pi-http.out" "tsfix 1.0.0 installed"

# A refusal exits 1 with its reason, leaves the data root exactly as it was and no partial download behind.
refused() { # refused <label> <needle> <index location> <key> <pack command args...>
	local label=$1 needle=$2 loc=$3 key=$4
	shift 4
	fresh refused
	pki pack list >/dev/null 2>&1 # the first launch makes the data root's lock file; what follows must add nothing
	(cd "$PK2" && find . | sort) >"$TMP/pi-before.txt"
	RETROPLUG_PACK_INDEX="$loc" RETROPLUG_PACK_INDEX_KEY="$key" pki pack "$@" >/dev/null 2>"$TMP/pi-refused.err"
	check "$label: exits 1" 1 $?
	contains "$label: ...says why" "$TMP/pi-refused.err" "$needle"
	(cd "$PK2" && find . | sort) >"$TMP/pi-after.txt"
	if ! cmp -s "$TMP/pi-before.txt" "$TMP/pi-after.txt"; then
		echo "FAIL - $label: the data root changed"
		diff "$TMP/pi-before.txt" "$TMP/pi-after.txt" >&2
		fails=$((fails + 1))
	elif [ -n "$(ls -A "$PK2C/.downloads" 2>/dev/null)" ]; then
		echo "FAIL - $label: .downloads is not empty"
		ls -A "$PK2C/.downloads" >&2
		fails=$((fails + 1))
	else
		echo "ok   - $label: ...the data root is unchanged and .downloads is empty"
	fi
}
mkindex idx-other 10 "$TMP/pack-index-other.key" tsfix 1.0.0 "$AR/tsfix-1.0.0.rppack" >/dev/null
refused "pack install: an index signed by another key" "the index's signature does not verify" \
	"$AR/idx-other/index.json" "$IKEY" install tsfix
mkindex idx-edit 10 "$IKEYFILE" tsfix 1.0.0 "$AR/tsfix-1.0.0.rppack" >/dev/null
sed 's/"fixture"/"fixturf"/' "$AR/idx-edit/index.json" >"$TMP/index-edited.json"
cp "$TMP/index-edited.json" "$AR/idx-edit/index.json"
refused "pack install: an index edited after signing" "the index's signature does not verify" \
	"$AR/idx-edit/index.json" "$IKEY" install tsfix
# The same size with one byte changed, so only the hash differs.
cp "$AR/tsfix-1.0.0.rppack" "$AR/tsfix-flipped.rppack"
mkindex idx-hash 10 "$IKEYFILE" tsfix 1.0.0 "$AR/tsfix-flipped.rppack" >/dev/null
printf 'X' | dd of="$AR/tsfix-flipped.rppack" bs=1 seek=100 conv=notrunc 2>/dev/null
refused "pack install: an archive whose bytes differ from the index's" "does not have the SHA-256 the index named" \
	"$AR/idx-hash/index.json" "$IKEY" install tsfix
# The index says 1.0.1 but names the 1.0.0 archive, with that archive's own size and hash.
mkindex idx-swap 10 "$IKEYFILE" tsfix 1.0.1 "$AR/tsfix-1.0.0.rppack" >/dev/null
refused "pack install: an archive that is not the version the index named" \
	"the archive is tsfix 1.0.0, not the tsfix 1.0.1 the index named" "$AR/idx-swap/index.json" "$IKEY" install tsfix
refused "pack install: an id the index does not have" "the index has no pack named nope" \
	"$AR/idx1/index.json" "$IKEY" install nope
# An empty RETROPLUG_PACK_INDEX_KEY is no override: the built-in key is trusted, and it did not sign this test index.
refused "pack install: the built-in key does not verify a test index" "the index's signature does not verify" \
	"$AR/idx1/index.json" "" install tsfix

# The file install is unchanged.
fresh file
pki pack install "$AR/tsfix-1.0.0.rppack" >"$TMP/pi-file.out" 2>&1
check "pack install: a .rppack file still installs" 0 $?
contains_line "pack install: ...from the file" "$TMP/pi-file.out" "tsfix 1.0.0 installed"
# 10c. Part 5a's cases (docs/downloadable-packs-part5a-plan.md, Task 9), inside 10b's server and key: `pack for-rom`,
#      installing a pack with its set, the session's could-not-load hint, and an index install whose TS half throws.
#      The fixture console's pack declares a console rule (.rpfix, bytes RPFX\032 at 0) and its cart pack a cart rule
#      (CARTFIX within bytes 8..16) that needs the console's platform; make-index.js reads both from the pack.json
#      copies beside the archives.
R5="$TMP/part5a"
mkdir -p "$R5"
CFX="$PACKS/consolefix/1.0.0"
CFC="$PACKS/consolefix-cart/1.0.0"
mkpack "$CFX" "$AR/consolefix-1.0.0.rppack"
cp "$CFX/pack.json" "$AR/consolefix-1.0.0.rppack.pack.json"
mkpack "$CFC" "$AR/consolefix-cart-1.0.0.rppack"
cp "$CFC/pack.json" "$AR/consolefix-cart-1.0.0.rppack.pack.json"
mkindex idx5c 10 "$IKEYFILE" consolefix 1.0.0 "$AR/consolefix-1.0.0.rppack" \
	consolefix-cart 1.0.0 "$AR/consolefix-cart-1.0.0.rppack" >/dev/null
printf 'RPFX\032\001\000\000CARTFIX ' >"$R5/cart.rpfix"
cp "$REPO/packages/native/test/packs/console-fixture/roms/tone.rpfix" "$R5/tone.rpfix"
head -c 16 /dev/zero >"$R5/x.zzz"
IDX5C="$AR/idx5c/index.json"

fresh p5a
RETROPLUG_PACK_INDEX="$IDX5C" pki pack for-rom "$R5/cart.rpfix" >"$TMP/p5-cart.out" 2>"$TMP/p5-cart.err"
check "pack for-rom: a cart ROM exits 0" 0 $?
contains_line "pack for-rom: ...the cart pack matches it" "$TMP/p5-cart.out" \
	"consolefix-cart matches $R5/cart.rpfix as its cart"
contains_line "pack for-rom: ...the console's pack opens it" "$TMP/p5-cart.out" \
	"consolefix opens $R5/cart.rpfix as fixture"
contains_line "pack for-rom: ...the cart pack's install command" "$TMP/p5-cart.out" \
	"  install: retroplug-cli pack install consolefix-cart"
cartline="$(grep -nF "consolefix-cart matches" "$TMP/p5-cart.out" | head -1 | cut -d: -f1)"
consoleline="$(grep -nF "consolefix opens" "$TMP/p5-cart.out" | head -1 | cut -d: -f1)"
if [ -n "$cartline" ] && [ -n "$consoleline" ] && [ "$cartline" -lt "$consoleline" ]; then
	echo "ok   - pack for-rom: ...the cart match comes before the console's"
else
	echo "FAIL - pack for-rom: the cart match (line '$cartline') is not before the console's (line '$consoleline')"
	sed 's/^/       | /' "$TMP/p5-cart.out" >&2
	fails=$((fails + 1))
fi
RETROPLUG_PACK_INDEX="$IDX5C" pki pack for-rom "$R5/tone.rpfix" >"$TMP/p5-tone.out" 2>&1
check "pack for-rom: a console ROM exits 0" 0 $?
contains_line "pack for-rom: ...the console's pack opens it" "$TMP/p5-tone.out" \
	"consolefix opens $R5/tone.rpfix as fixture"
absent "pack for-rom: ...and no cart pack matches it" "$TMP/p5-tone.out" " matches "
RETROPLUG_PACK_INDEX="$IDX5C" pki pack for-rom "$R5/x.zzz" >"$TMP/p5-none.out" 2>&1
check "pack for-rom: a ROM nothing matches exits 0" 0 $?
contains "pack for-rom: ...says no pack opens it" "$TMP/p5-none.out" "no pack in the index opens"

# A set install needs a yes: off a terminal (stdin from /dev/null) it refuses and changes nothing.
pki pack list >/dev/null 2>&1 # the first launch makes the data root's lock file; what follows must add nothing
(cd "$PK2" && find . | sort) >"$TMP/p5-before.txt"
RETROPLUG_PACK_INDEX="$IDX5C" pki pack install consolefix-cart </dev/null >"$TMP/p5-noyes.out" 2>"$TMP/p5-noyes.err"
check "pack install <id>: a set off a terminal without --yes exits 1" 1 $?
contains "pack install <id>: ...says to run again with --yes" "$TMP/p5-noyes.err" \
	"needs more packs; run again with --yes"
contains_line "pack install <id>: ...the confirm lists the ROM under its pack" "$TMP/p5-noyes.out" \
	"  ROM: Cart fixture (MIT)"
(cd "$PK2" && find . | sort) >"$TMP/p5-after.txt"
if [ -n "$(ls -A "$PK2C/.downloads" 2>/dev/null)" ]; then
	echo "FAIL - pack install <id>: a refused set install left .downloads not empty"
	ls -A "$PK2C/.downloads" >&2
	fails=$((fails + 1))
elif cmp -s "$TMP/p5-before.txt" "$TMP/p5-after.txt"; then
	echo "ok   - pack install <id>: ...the data root is unchanged and .downloads is empty"
else
	echo "FAIL - pack install <id>: a refused set install changed the data root"
	diff "$TMP/p5-before.txt" "$TMP/p5-after.txt" >&2
	fails=$((fails + 1))
fi

RETROPLUG_PACK_INDEX="$IDX5C" pki pack install consolefix-cart --yes >"$TMP/p5-set.out" 2>"$TMP/p5-set.err"
check "pack install <id> --yes: a set exits 0" 0 $?
contains_line "pack install <id> --yes: ...the console's pack lands" "$TMP/p5-set.out" "consolefix 1.0.0 installed"
contains_line "pack install <id> --yes: ...then the cart pack" "$TMP/p5-set.out" "consolefix-cart 1.0.0 installed"
firstline="$(grep -nxF "consolefix 1.0.0 installed" "$TMP/p5-set.out" | head -1 | cut -d: -f1)"
secondline="$(grep -nxF "consolefix-cart 1.0.0 installed" "$TMP/p5-set.out" | head -1 | cut -d: -f1)"
if [ -n "$firstline" ] && [ -n "$secondline" ] && [ "$firstline" -lt "$secondline" ]; then
	echo "ok   - pack install <id> --yes: ...in dependency order"
else
	echo "FAIL - pack install <id> --yes: consolefix ('$firstline') is not before consolefix-cart ('$secondline')"
	sed 's/^/       | /' "$TMP/p5-set.out" >&2
	fails=$((fails + 1))
fi
[ "$(grep -cxF loaded "$TMP/p5-set.out")" = 2 ] && echo "ok   - pack install <id> --yes: ...both load now" ||
	{
		echo "FAIL - pack install <id> --yes: expected two 'loaded' lines"
		sed 's/^/       | /' "$TMP/p5-set.out" >&2
		fails=$((fails + 1))
	}
pki pack list --json >"$TMP/p5-list.json" 2>/dev/null
check "pack list: after the set install exits 0" 0 $?
[ "$(grep -cF '"status": "loaded"' "$TMP/p5-list.json")" = 2 ] && echo "ok   - pack list: ...both packs are loaded" ||
	{
		echo "FAIL - pack list: expected two loaded packs"
		sed 's/^/       | /' "$TMP/p5-list.json" >&2
		fails=$((fails + 1))
	}
pki pack roms >"$TMP/p5-roms.out" 2>&1
check "pack roms: the loaded packs' ROMs exit 0" 0 $?
contains_line "pack roms: ...the cart pack's heading" "$TMP/p5-roms.out" "consolefix-cart 1.0.0 (Console fixture cart)"
contains "pack roms: ...a ROM's name, licence and file" "$TMP/p5-roms.out" "Cart fixture (battery)  MIT"
contains "pack roms: ...in the pack's folder" "$TMP/p5-roms.out" "$PK2/consolefix-cart/1.0.0/roms/cartfix-battery.rpfix"
pki pack roms consolefix >"$TMP/p5-roms-none.out" 2>&1
check "pack roms <id>: a loaded pack with no ROM exits 0" 0 $?
contains_line "pack roms <id>: ...says it carries none" "$TMP/p5-roms-none.out" "consolefix carries no ROM"
pki pack roms nope >"$TMP/p5-roms-nope.out" 2>&1
check "pack roms <id>: a pack not loaded exits 1" 1 $?
contains "pack roms <id>: ...says so" "$TMP/p5-roms-nope.out" "pack roms: nope is not loaded"
RETROPLUG_PACK_INDEX="$IDX5C" pki pack for-rom "$R5/cart.rpfix" >"$TMP/p5-after-cart.out" 2>&1
check "pack for-rom: the cart ROM with both installed exits 0" 0 $?
contains_line "pack for-rom: ...it opens now" "$TMP/p5-after-cart.out" "$R5/cart.rpfix opens now as Fixture Console"
absent "pack for-rom: ...and no pack matches it" "$TMP/p5-after-cart.out" " matches "
absent "pack for-rom: ...nor opens it as a platform" "$TMP/p5-after-cart.out" " as fixture"

# The could-not-load hint: a session whose ROM nothing installed opens, on a fresh root, with the index cached.
cat >"$TMP/hint-session.ts" <<TS
import { runSession } from "retroplug-cli";
runSession((s) => {
	if (s.project.systems.addSystem("$R5/cart.rpfix") == null) throw new Error("could not load ROM");
});
TS
fresh hint
RETROPLUG_PACK_INDEX="$IDX5C" pki pack search >/dev/null 2>&1
check "the hint: the index is cached by a search" 0 $?
RETROPLUG_PACK_INDEX="$IDX5C" pki run "$TMP/hint-session.ts" >"$TMP/p5-hint.out" 2>&1
check "the hint: a session that cannot load the ROM exits 1" 1 $?
contains "the hint: ...reports the failure" "$TMP/p5-hint.out" "ERROR:"
contains "the hint: ...names the pack that can open it" "$TMP/p5-hint.out" \
	"Console fixture cart can open it: retroplug-cli pack install consolefix-cart"
fresh hint-nocache
RETROPLUG_PACK_INDEX="$IDX5C" pki run "$TMP/hint-session.ts" >"$TMP/p5-hint2.out" 2>&1
check "the hint: with no cached index the session exits 1" 1 $?
contains "the hint: ...points at pack for-rom" "$TMP/p5-hint2.out" \
	"no installed pack opens $R5/cart.rpfix; retroplug-cli pack for-rom $R5/cart.rpfix looks it up in the pack index"

# The terminal prompt, under script(1) (Linux only): the environment is written out, as script -c runs a new shell.
if [ "$(uname -s)" = Linux ] && command -v script >/dev/null 2>&1; then
	for answer in y n; do
		fresh "tty-$answer"
		printf '%s\n' "$answer" | timeout 60 script -qec "RETROPLUG_PACKS_DIR='$PK2' RETROPLUG_PACKS_CACHE_DIR='$PK2C' \
RETROPLUG_PACK_PATH= RETROPLUG_NO_BUNDLED_PACKS=1 RETROPLUG_PACK_INDEX='$IDX5C' \
RETROPLUG_PACK_INDEX_KEY='$RETROPLUG_PACK_INDEX_KEY' '$CLI' pack install consolefix-cart" /dev/null \
			>"$TMP/p5-tty-$answer.out" 2>&1
		code=$?
		if [ "$answer" = y ]; then
			check "pack install <id>: a terminal answered y exits 0" 0 $code
			contains "pack install <id>: ...installs the console's pack" "$TMP/p5-tty-y.out" "consolefix 1.0.0 installed"
			contains "pack install <id>: ...and the cart pack" "$TMP/p5-tty-y.out" "consolefix-cart 1.0.0 installed"
		else
			check "pack install <id>: a terminal answered n exits 1" 1 $code
			contains "pack install <id>: ...says it was cancelled" "$TMP/p5-tty-n.out" "pack install: cancelled"
			if [ -e "$PK2/consolefix" ] || [ -e "$PK2/consolefix-cart" ]; then
				echo "FAIL - pack install <id>: a cancelled install left a pack in $PK2"
				ls "$PK2" >&2
				fails=$((fails + 1))
			else
				echo "ok   - pack install <id>: ...nothing is installed"
			fi
		fi
	done
else
	echo "ok   - pack install <id>: the terminal prompt (skipped: not Linux, or no script(1))"
fi

# A cart pack installed BEFORE its console's pack (a file install; the loader refuses it for its missing platform):
# installing it by id from the index brings the console's pack in and does not download the cart again.
fresh cartfirst
pki pack install "$AR/consolefix-cart-1.0.0.rppack" >"$TMP/p5-cartfirst.out" 2>"$TMP/p5-cartfirst.err"
echo "ok   - pack install <file>: a cart alone installs and is refused for its platform (exit $?, accepted as is)"
RETROPLUG_PACK_INDEX="$IDX5C" pki pack install consolefix-cart --yes >"$TMP/p5-cf.out" 2>"$TMP/p5-cf.err"
check "pack install <id> --yes: a cart installed before its console exits 0" 0 $?
contains_line "pack install <id> --yes: ...the console's pack lands" "$TMP/p5-cf.out" "consolefix 1.0.0 installed"
contains_line "pack install <id> --yes: ...the cart is said to be installed already" "$TMP/p5-cf.out" \
	"consolefix-cart 1.0.0 is installed already; it loads at the next launch"
pki pack list --json >"$TMP/p5-cf-list.json" 2>/dev/null
[ "$(grep -cF '"status": "loaded"' "$TMP/p5-cf-list.json")" = 2 ] && echo "ok   - pack list: ...a new launch loads both" ||
	{
		echo "FAIL - pack list: expected two loaded packs after the cart-first install"
		sed 's/^/       | /' "$TMP/p5-cf-list.json" >&2
		fails=$((fails + 1))
	}

# An index install whose TS half throws: the pack stays installed, and the refusal names the throw without a stack.
mkpack "$PACKS/tsfix-throws/1.0.0" "$AR/tsfix-throws-1.0.0.rppack"
mkindex idx5c-throws 10 "$IKEYFILE" tsfix-throws 1.0.0 "$AR/tsfix-throws-1.0.0.rppack" >/dev/null
fresh throws
RETROPLUG_PACK_INDEX="$AR/idx5c-throws/index.json" pki pack install tsfix-throws \
	>"$TMP/p5-throws.out" 2>"$TMP/p5-throws.err"
check "pack install <id>: a pack whose TS half throws exits 1" 1 $?
contains "pack install <id>: ...says it is installed and did not load" "$TMP/p5-throws.err" \
	"installed, and did not load: the fixture half throws"
absent "pack install <id>: ...with no stack line" "$TMP/p5-throws.err" "pack:tsfix-throws/app:"
contains_line "pack install <id>: ...the pack stays installed" "$TMP/p5-throws.out" "tsfix-throws 1.0.0 installed"
[ -f "$PK2/tsfix-throws/1.0.0/pack.json" ] && echo "ok   - pack install <id>: ...its folder is in the data root" ||
	{ echo "FAIL - pack install <id>: no $PK2/tsfix-throws/1.0.0/pack.json"; fails=$((fails + 1)); }
unset RETROPLUG_PACK_INDEX_KEY

kill "$SRV" 2>/dev/null
wait "$SRV" 2>/dev/null
SRV=""

# pack new: the template beside the CLI (the build tree's build/templates/pack), scaffolded into a scratch folder.
NEWD="$TMP/pack-new"
mkdir -p "$NEWD"
env -u RP_TEMPLATE_DIR "$CLI" pack new my-pack "$NEWD/out" >"$NEWD/new.out" 2>"$NEWD/new.err"
check "pack new: a scaffold from the build tree exits 0" 0 $?
if grep -rqF "__ID" "$NEWD/out"; then
	echo "FAIL - pack new: a placeholder is left in $NEWD/out"
	grep -rF "__ID" "$NEWD/out" >&2
	fails=$((fails + 1))
else
	echo "ok   - pack new: no placeholder is left in the contents"
fi
if find "$NEWD/out" -name '*__ID*' | grep -q .; then
	echo "FAIL - pack new: a placeholder is left in a name"
	fails=$((fails + 1))
else
	echo "ok   - pack new: ...nor in a name"
fi
grep -rqF "rp_my_pack_package" "$NEWD/out" && echo "ok   - pack new: the C identifier form is in the tree" ||
	{ echo "FAIL - pack new: the C identifier form is not in the tree"; fails=$((fails + 1)); }
for sh in "$NEWD"/out/tools/*.sh; do
	[ -x "$sh" ] && echo "ok   - pack new: $(basename "$sh") is executable" ||
		{ echo "FAIL - pack new: $sh is not executable"; fails=$((fails + 1)); }
done
[ -f "$NEWD/out/.github/workflows/ci.yml" ] && echo "ok   - pack new: the dot folders are copied" ||
	{ echo "FAIL - pack new: no .github/workflows/ci.yml"; fails=$((fails + 1)); }
[ ! -e "$NEWD/out/sdk.json" ] && echo "ok   - pack new: a build tree writes no sdk.json" ||
	{ echo "FAIL - pack new: a build tree wrote sdk.json"; fails=$((fails + 1)); }
contains "pack new: ...and says fetch-sdk then needs an archive" "$NEWD/new.out" "RETROPLUG_SDK_ARCHIVE"
env -u RP_TEMPLATE_DIR "$CLI" pack new my-pack "$NEWD/out" >/dev/null 2>"$NEWD/again.err"
check "pack new: a non-empty target exits 1" 1 $?
contains "pack new: ...saying so" "$NEWD/again.err" "is not empty"
env -u RP_TEMPLATE_DIR "$CLI" pack new Bad_Id "$NEWD/bad" >/dev/null 2>"$NEWD/badid.err"
check "pack new: a bad id exits 1" 1 $?
contains "pack new: ...naming the id" "$NEWD/badid.err" "the id Bad_Id"
[ ! -e "$NEWD/bad" ] && echo "ok   - pack new: ...and writes nothing" ||
	{ echo "FAIL - pack new: a bad id made $NEWD/bad"; fails=$((fails + 1)); }
RP_TEMPLATE_DIR="$NEWD/nowhere" "$CLI" pack new my-pack "$NEWD/none" >/dev/null 2>"$NEWD/notpl.err"
check "pack new: a missing template exits 1" 1 $?
contains "pack new: ...saying to use the SDK's CLI" "$NEWD/notpl.err" "use the CLI of a RetroPlug SDK"
# Inside another repo (a .git above the working directory) the scaffold goes to <root>/retroplug, without .github/; in
# an empty clone, `pack new <id> .` takes the whole template.
mkdir -p "$NEWD/repo/.git" "$NEWD/repo/sub"
(cd "$NEWD/repo/sub" && env -u RP_TEMPLATE_DIR "$CLI" pack new my-pack >"$NEWD/inrepo.out" 2>"$NEWD/inrepo.err")
check "pack new: inside a repo exits 0" 0 $?
[ -f "$NEWD/repo/retroplug/pack.json" ] && echo "ok   - pack new: ...into <root>/retroplug" ||
	{ echo "FAIL - pack new: no $NEWD/repo/retroplug/pack.json"; fails=$((fails + 1)); }
[ ! -e "$NEWD/repo/retroplug/.github" ] && echo "ok   - pack new: ...without .github" ||
	{ echo "FAIL - pack new: $NEWD/repo/retroplug/.github was written"; fails=$((fails + 1)); }
[ -z "$(ls -A "$NEWD/repo/sub")" ] && echo "ok   - pack new: ...and the working directory is untouched" ||
	{ echo "FAIL - pack new: $NEWD/repo/sub is not empty"; fails=$((fails + 1)); }
contains "pack new: ...saying what CI job to add" "$NEWD/inrepo.out" "working-directory: retroplug"
mkdir -p "$NEWD/clone/.git"
(cd "$NEWD/clone" && env -u RP_TEMPLATE_DIR "$CLI" pack new my-pack . >/dev/null 2>"$NEWD/clone.err")
check "pack new: . in an empty clone exits 0" 0 $?
[ -f "$NEWD/clone/.github/workflows/ci.yml" ] && echo "ok   - pack new: ...the whole template, .github included" ||
	{ echo "FAIL - pack new: no $NEWD/clone/.github/workflows/ci.yml"; fails=$((fails + 1)); }
# A template file that cannot be read: the scaffold fails naming it and leaves no target folder (root reads anyway).
if [ "$(id -u)" != 0 ]; then
	cp -R "$REPO/build/templates/pack" "$NEWD/badtpl"
	chmod 000 "$NEWD/badtpl/LICENSE"
	RP_TEMPLATE_DIR="$NEWD/badtpl" "$CLI" pack new my-pack "$NEWD/failed" >/dev/null 2>"$NEWD/failed.err"
	check "pack new: an unreadable template file exits 1" 1 $?
	contains "pack new: ...the error names the file" "$NEWD/failed.err" "badtpl/LICENSE"
	[ ! -e "$NEWD/failed" ] && echo "ok   - pack new: ...and the target folder is gone" ||
		{ echo "FAIL - pack new: a failed scaffold left $NEWD/failed"; fails=$((fails + 1)); }
	chmod 644 "$NEWD/badtpl/LICENSE"
fi
# A fake SDK layout: a copy of the CLI in <sdk>/bin, the template in <sdk>/templates/pack and a retroplug-sdk.json,
# which pins sdk.json. (A copy, not a symlink: the CLI finds its SDK from its own exe path.)
FSDK="$NEWD/sdk"
mkdir -p "$FSDK/bin" "$FSDK/templates"
cp "$CLI" "$FSDK/bin/retroplug-cli"
cp -R "$REPO/build/templates/pack" "$FSDK/templates/pack"
printf '{\n  "commit": "0123456789abcdef0123456789abcdef01234567",\n  "dirty": true\n}\n' >"$FSDK/retroplug-sdk.json"
env -u RP_TEMPLATE_DIR RETROPLUG_NO_BUNDLED_PACKS=1 "$FSDK/bin/retroplug-cli" pack new sdk-pack "$NEWD/fromsdk" \
	>"$NEWD/sdk.out" 2>"$NEWD/sdk.err"
check "pack new: a scaffold from an SDK layout exits 0" 0 $?
contains "pack new: ...sdk.json pins the SDK's commit" "$NEWD/fromsdk/sdk.json" \
	'"commit": "0123456789abcdef0123456789abcdef01234567"'
contains "pack new: ...and the repo" "$NEWD/fromsdk/sdk.json" '"repo": "tommitytom/RetroPlug"'
contains "pack new: ...warning that the SDK was dirty" "$NEWD/sdk.out" "warning: this SDK was built from a dirty tree"
absent "pack new: ...with no archive notice" "$NEWD/sdk.out" "RETROPLUG_SDK_ARCHIVE"

PD="$TMP/pd"
RETROPLUG_PACKS_DIR="$PD" RETROPLUG_PACK_PATH="$(packpath "")" "$CLI" --pack "$PACKS/tsfix/1.0.0" --help \
	>"$TMP/pd-help.out" 2>&1
check "--pack: --help exits 0" 0 $?
contains "--pack: the development pack's tool is in the index" "$TMP/pd-help.out" "tsfix-hello"
RETROPLUG_PACKS_DIR="$PD" RETROPLUG_PACK_PATH="$(packpath "")" "$CLI" pack install "$AR/tsfix-1.0.0.rppack" \
	>/dev/null 2>&1
RETROPLUG_PACKS_DIR="$PD" RETROPLUG_PACK_PATH="$(packpath "")" "$CLI" --pack "$TMP/tsfix-next/1.0.1" pack list --json \
	>"$TMP/pd-list.json" 2>/dev/null
contains "--pack: a development folder stands in for the installed pack" "$TMP/pd-list.json" '"version": "1.0.1"'
contains "--pack: ...as a development pack" "$TMP/pd-list.json" '"origin": "development"'
contains "--pack: ...that overrides the installed one" "$TMP/pd-list.json" '"overridesInstalled": true'
SPK="$TMP/session-pack"
mkdir -p "$SPK/tests"
cp "$FIX/ts-harness-packs/tests/pack-role.test.ts" "$SPK/tests/"
RETROPLUG_PACK_PATH="$(packpath "")" RP_GB_ROM="$REPO/packages/mgb/rom/mGB.gb" \
	"$CLI" --pack "$PACKS/tsfix-render/1.0.0" test "$SPK/tests" >"$TMP/session-pack.out" 2>&1
check "--pack: a session child sees the development pack's role" 0 $?
contains "--pack: ...its construct hook ran in the child" "$TMP/session-pack.out" "tsfix-render: constructed"
mkdir -p "$TMP/pack-ui"
cp "$FIX/ts-harness-packs/tests/pack-ui.test.ts" "$TMP/pack-ui/"
RETROPLUG_PACK_PATH="$(packpath "")" "$CLI" --pack "$PACKS/tsfix/1.0.0" test "$TMP/pack-ui" >"$TMP/pack-ui.out" 2>&1
check "--pack: a session file imports a pack's ui half" 0 $?
"$CLI" --pack >/dev/null 2>"$TMP/pd-bare.err"
check "--pack with no folder exits 2" 2 $?
contains "--pack: ...saying what it needs" "$TMP/pd-bare.err" "--pack needs a pack's version folder"
# Settings > Packs' saved Development packs are an app host's (docs/downloadable-packs-m4b-plan.md): the CLI keeps
# --pack and RETROPLUG_PACK_PATH, so a consumer's run never loads a folder a developer saved in Settings.
UC="$TMP/user-config"
mkdir -p "$UC"
printf '{\n  "schemaVersion": 3,\n  "packs": {\n    "development": ["%s"]\n  }\n}\n' \
	"$PACKS/tsfix/1.0.0" >"$UC/config.json"
RETROPLUG_USER_CONFIG_DIR="$UC" RETROPLUG_PACKS_DIR="$TMP/uc-packs" RETROPLUG_PACK_PATH="" "$CLI" pack list --json \
	>"$TMP/uc-list.json" 2>/dev/null
check "Settings' Development packs: pack list exits 0" 0 $?
absent "Settings' Development packs: ...the CLI does not load them" "$TMP/uc-list.json" "tsfix"

echo
if [ "$fails" = "0" ]; then
	echo "PASS: retroplug-cli TypeScript harness"
else
	echo "FAIL: $fails check(s) failed"
fi
exit $((fails == 0 ? 0 : 1))
