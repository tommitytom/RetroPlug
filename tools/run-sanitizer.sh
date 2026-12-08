#!/usr/bin/env bash
# Build + run the native host under a sanitizer to prove the audio-thread /
# control-thread seam is race-free (thread) and its cross-thread ownership handoff is
# leak / use-after-free free (address).
#
#   tools/run-sanitizer.sh thread  [slug]   # ThreadSanitizer  -> build-tsan/
#   tools/run-sanitizer.sh address [slug]   # AddressSanitizer -> build-asan/
#
# Default slugs are the two audio-thread tests (dsp-threaded + dsp-lifecycle); pass a slug to run
# just one. The Catch2 binaries are a separate job - build them by name into build-<san>/ if you want
# them instrumented too. Thread mode also builds and runs the Launchpad pack's transport binary by
# name: its swap case drives the UI, audio and device threads at once, so its rings are only CHECKED
# under this script (host slugs cannot reach it). The host lands in build-<san>/bin/ and needs a JS bundle argument, so this drives it via
# run-native-tests.mjs with the instrumented host. Sanitizer flags are global (CMakeLists.txt
# RETROPLUG_SANITIZE), so the host is instrumented automatically. Reuses the build-<san>/ dir
# (configure is idempotent); the load-bearing build/ is untouched.
#
# Both modes also run the packs (retroplug-packs-test), a live load under audio on retroplug-host-packs with
# instrumented packs (packless/live-load-audio, RETROPLUG_PACKS_BUILD, which holds the fixture console, its cart,
# tsfix-render and the Mesen and BlipToaster packs) and retroplug-classid-test "[pack-followers]".
#
# Exits nonzero on a build failure, a test failure, OR any sanitizer finding.
set -euo pipefail

mode="${1:-thread}"
case "$mode" in
    thread)  san=thread;  builddir=build-tsan ;;
    address) san=address; builddir=build-asan ;;
    *) echo "usage: $0 <thread|address> [slug]" >&2; exit 2 ;;
esac

repo="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo"

# Every binary below is a host that loads its launch packs: an empty scratch folder, never the user's.
packs_scratch="$(mktemp -d)"
trap 'rm -rf "$packs_scratch"' EXIT
export RETROPLUG_PACKS_DIR="$packs_scratch/packs" RETROPLUG_PACKS_CACHE_DIR="$packs_scratch/packs-cache"
# No run reaches the published index: a missing file fails at once (a test that wants an index sets its own).
export RETROPLUG_PACK_INDEX="$packs_scratch/no-index/index.json"
export RETROPLUG_USER_CONFIG_DIR="$packs_scratch/config"
unset RETROPLUG_PACK_PATH

slugs=("dsp-threaded" "dsp-lifecycle")
[ -n "${2:-}" ] && slugs=("$2")

echo "==> configuring $builddir (-DRETROPLUG_SANITIZE=$san)"
cmake -B "$builddir" \
    -DCMAKE_BUILD_TYPE=RelWithDebInfo \
    -DBUILD_TESTING=ON \
    -DRETROPLUG_SANITIZE="$san" \
    -DCMAKE_C_COMPILER=gcc -DCMAKE_CXX_COMPILER=g++

echo "==> building retroplug-host (instrumented)"
cmake --build "$builddir" -j"$(nproc)" --target retroplug-host retroplug-dev-packs

# Any finding aborts the host -> nonzero exit -> the runner reports the file failed. Thread mode
# reuses the Catch2 suppression file (efsw's teardown only; the seqlock is annotated in
# transport/SeqlockCopy.hpp rather than suppressed). Address mode
# detects leaks at exit — the cross-thread new/delete handoff is exactly what it guards.
if [ "$san" = thread ]; then
    export TSAN_OPTIONS="suppressions=$repo/packages/native/test/sanitizer/tsan.supp halt_on_error=1 second_deadlock_stack=1"
else
    export ASAN_OPTIONS="abort_on_error=1 detect_leaks=1"
    lsan="$repo/packages/native/test/sanitizer/lsan.supp"
    [ -f "$lsan" ] && export LSAN_OPTIONS="suppressions=$lsan"
fi
export RETROPLUG_HOST="$repo/$builddir/bin/retroplug-host"

rc=0
for slug in "${slugs[@]}"; do
    echo "==> running native test '$slug' under $san sanitizer"
    if ! node packages/retroplug/scripts/run-native-tests.mjs "$slug"; then
        echo "!! $slug failed under $san sanitizer" >&2
        rc=1
    fi
done

# The pack's own transport binary (EXCLUDE_FROM_ALL, so built here by name): the claimed pair's rings, the writer
# thread, the facet and one case that runs a producer thread, the audio thread and the UI thread at once.
if [ "$san" = thread ]; then
    echo "==> building retroplug-launchpad-test (instrumented)"
    cmake --build "$builddir" -j"$(nproc)" --target retroplug-launchpad-test
    echo "==> running the Launchpad pack's transport under thread sanitizer"
    if ! "$repo/$builddir/bin/retroplug-launchpad-test"; then
        echo "!! retroplug-launchpad-test failed under thread sanitizer" >&2
        rc=1
    fi
    # The midi package's stream binary: the output set replaced under a send in flight, a close under one, the input ring
    # with several producers and a delivery thread. TSan checks happens-before, not the weak-memory reordering the
    # handshake's seq_cst is for (that one is argued in MidiStream::retire), but it is what catches a port freed under a
    # send on this machine.
    echo "==> building retroplug-midi-test (instrumented)"
    cmake --build "$builddir" -j"$(nproc)" --target retroplug-midi-test
    echo "==> running the midi package's stream under thread sanitizer"
    if ! "$repo/$builddir/bin/retroplug-midi-test"; then
        echo "!! retroplug-midi-test failed under thread sanitizer" >&2
        rc=1
    fi
    # The audio host over the fake backend: the ring cut by the renderer below and copied by the callback above, the
    # selection changed under a pull, the fallback's stop beside a pull, and the stats one thread reports. The fake
    # pulls on its own thread, so the orders between those two are what TSan watches.
    echo "==> building retroplug-audio-host-test (instrumented)"
    cmake --build "$builddir" -j"$(nproc)" --target retroplug-audio-host-test
    echo "==> running the audio host under thread sanitizer"
    if ! "$repo/$builddir/bin/retroplug-audio-host-test"; then
        echo "!! retroplug-audio-host-test failed under thread sanitizer" >&2
        rc=1
    fi
fi

# The packs, in both modes: a pack loaded on one thread while another plans and a third renders (thread), and the
# loader's libraries, held folders and the Mesen pack's two copies in one process (address). The pack modules (the
# fixture console's and the Mesen package's) are instrumented with the rest, since the sanitizer flags are global.
echo "==> building retroplug-packs-test (instrumented)"
cmake --build "$builddir" -j"$(nproc)" --target retroplug-packs-test
echo "==> running the packs under $san sanitizer"
if ! "$repo/$builddir/bin/retroplug-packs-test"; then
    echo "!! retroplug-packs-test failed under $san sanitizer" >&2
    rc=1
fi

# A live load while the audio thread runs, through the whole host (docs/downloadable-packs-m5d-design.md section 3):
# the fixture console (RetroPlug's own) and the render fixture pack (tsfix-render) loaded into a playing project on
# retroplug-host-packs, the host and every pack instrumented (the fixture cart is built beside them for the other
# pack cases). Mesen and BlipToaster are built beside them: in --packs mode run-native-tests.mjs exits unless they
# exist, whatever file is filtered.
echo "==> building retroplug-host-packs, the fixture packs and the Mesen and BlipToaster packs (instrumented)"
cmake --build "$builddir" -j"$(nproc)" --target retroplug-host-packs retroplug-consolefix-pack \
    retroplug-consolefix-cart-pack retroplug-ts-fixture-packs retroplug-mesen-pack retroplug-bliptoaster-pack
echo "==> running the live load under audio under $san sanitizer"
if ! RETROPLUG_HOST_PACKS="$repo/$builddir/bin/retroplug-host-packs" RETROPLUG_PACKS_BUILD="$repo/$builddir/packs" \
        node packages/retroplug/scripts/run-native-tests.mjs --packs packless/live-load-audio; then
    echo "!! the live load under audio failed under $san sanitizer" >&2
    rc=1
fi

# The followers over two real contexts (the registry's own cases are in retroplug-packs-test above).
echo "==> building retroplug-classid-test (instrumented)"
cmake --build "$builddir" -j"$(nproc)" --target retroplug-classid-test
echo "==> running the pack followers under $san sanitizer"
if ! "$repo/$builddir/bin/retroplug-classid-test" "[pack-followers]"; then
    echo "!! the pack followers failed under $san sanitizer" >&2
    rc=1
fi

[ "$rc" -eq 0 ] && echo "==> host passed under $san sanitizer"
exit "$rc"
