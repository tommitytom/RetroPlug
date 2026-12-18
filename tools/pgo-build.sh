#!/usr/bin/env bash
# PGO for the SameBoy core and its wrapper (docs/handheld-perf-design.md section 6): every phase in ONE build
# directory, so each object's .gcda lands beside it and the use build reads the profile the gen build wrote.
#
#   tools/pgo-build.sh <build-dir> [cmake args...]
#
# Phases:
#   1. off   configure, build, run the workload and TIME it     (the baseline: same flags, same directory, no profile)
#   2. gen   configure, build, run the workload for the PROFILE only (an instrumented build's timing means nothing)
#   3. use   configure, build                                   (the profile is consumed here, and under LTO at link)
#   4. table run the workload again and print off against use, flagging a slower scenario; fail if any PCM hash moved
#
# <build-dir> with no CMakeCache.txt is configured fresh as a Release host build; [cmake args...] are passed to every
# configure, so keep them identical across the phases (a flag that differs between gen and use invalidates the
# profile). A cross build dir must be configured by tools/arm-build.sh first: that script owns the toolchain file and
# the host-side tjsc/pb12 paths this one cannot guess. A cross run trains under qemu-aarch64-static, whose timing is
# not device timing, so it skips phase 1 and phase 4's table, but still runs the use binary once with measurement off
# and compares its PCM hashes with the gen log's; the device measurement is the one that counts for speed.
#
# Env: RP_PGO_MS (measured window per pass; keep it at the default or above 1000, a shorter window makes the slowest
#      cores' scenarios fail), RP_PGO_ONLY (a scenario filter, for iterating),
#      RETROPLUG_RESOURCES_DIR (the sibling fixtures: without them the LSDj scenarios skip; the default is
#      <repo>/../resources), PGO_ROOT_ONLY=1 (write the qemu loader root and exit: tools/pgo-build.sh's loader check).
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo"

export RETROPLUG_RESOURCES_DIR="${RETROPLUG_RESOURCES_DIR:-$repo/../resources}"

dir="${1:-}"
if [[ -z "$dir" ]]; then
    echo "usage: tools/pgo-build.sh <build-dir> [cmake args...]" >&2
    exit 2
fi
shift
# Make the path absolute ONCE: an absolute argument followed by "$repo/" would be "$repo//absolute".
if [[ "$dir" != /* ]]; then dir="$repo/$dir"; fi
extra=("$@")
cache="$dir/CMakeCache.txt"
bin="$dir/bin/retroplug-cli"
# The compile database is what phase 3's proof (control_object) reads: the recorded command of one profiled TU.
json="$dir/compile_commands.json"

cross=0
if [[ -f "$cache" ]] && grep -q '^CMAKE_TOOLCHAIN_FILE:' "$cache"; then
    cross=1
fi
for a in ${extra[@]+"${extra[@]}"}; do
    case "$a" in -DCMAKE_TOOLCHAIN_FILE=*) cross=1 ;; esac
done
if [[ "$cross" == 1 && ! -f "$cache" ]]; then
    echo "!! $dir is a cross build dir with no configure: run tools/arm-build.sh first (it passes the toolchain" >&2
    echo "   file, -DTJSC_EXECUTABLE, -DSAMEBOY_PB12_EXECUTABLE and -DRP_MODC_EXECUTABLE), then this script reuses" >&2
    echo "   that cache." >&2
    exit 2
fi

configure() { # configure <phase: off|gen|use>
    if [[ -f "$cache" ]]; then
        cmake -S . -B "$dir" -DRETROPLUG_PGO="$1" -DCMAKE_EXPORT_COMPILE_COMMANDS=ON ${extra[@]+"${extra[@]}"}
    else
        cmake -S . -B "$dir" -G Ninja -DCMAKE_BUILD_TYPE=Release -DRETROPLUG_PGO="$1" \
            -DCMAKE_EXPORT_COMPILE_COMMANDS=ON ${extra[@]+"${extra[@]}"}
    fi
}

build() {
    cmake --build "$dir" --target retroplug-cli retroplug-sdl -j"$(nproc)"
}

# The counters in the CLI (the number of profile-carrying TUs in it). Non-zero in gen, zero in use: that is what says
# the phase switch really happened, since -Wno-missing-profile keeps the use build silent either way.
gcov_symbols() { nm -C "$bin" 2>/dev/null | grep -c '__gcov' || true; }

# Hot/cold splitting is what a READ profile actually does to the codegen, but the .cold COUNT is only a proxy: it can
# net DOWN while the hottest TUs split clearly more, because PGO's inlining and profile-guided cloning can remove more
# symbols than the partitions add. So the count is printed for the record and the proof is the control object below:
# do not put a count rule back here.
cold_symbols() { nm "$bin" 2>/dev/null | grep -c '\.cold$' || true; }

# The five profiled TUs with the most counters (the largest .gcda). GCC writes a .gcda only where the code ran, so each
# of these carries a real profile.
hottest_objects() {
    find "$dir" -name '*.gcda' -printf '%s\t%p\n' | sort -rn | head -5 | cut -f2
}

# Recompile one profiled TU with its OWN recorded command, with -o (and -MF) moved to a scratch path. GCC names the
# profile after the object it is writing, so this compile finds no .gcda: same compiler, same flags, same source, and
# the only difference from the build's object is whether the profile data reaches it. Identical objects therefore say
# the use build read no profile, which is what -w plus -fprofile-partial-training would otherwise hide.
control_object() { # control_object <absolute object path> <scratch .o>
    node -e '
        const fs = require("fs"), path = require("path"), cp = require("child_process");
        const [db, obj, out] = process.argv.slice(1);
        const entry = JSON.parse(fs.readFileSync(db, "utf8")).find((c) => {
            const o = c.output || (/ -o ([^ ]+)/.exec(c.command) || [])[1];
            return o !== undefined && path.resolve(c.directory, o) === obj;
        });
        if (!entry) { console.error("no compile command for " + obj + " in " + db); process.exit(2); }
        const cmd = entry.command.replace(/ -o [^ ]+/, " -o " + out).replace(/-MF [^ ]+/, "-MF " + out + ".d");
        const r = cp.spawnSync("bash", ["-c", cmd], { cwd: entry.directory, stdio: ["ignore", "ignore", "inherit"] });
        process.exit(r.status === null ? 1 : r.status);
    ' "$json" "$1" "$2"
}

# The positive half of the phase-3 check: at least one hot profiled TU must compile DIFFERENTLY from the same compile
# with no profile in reach.
profile_read() {
    local obj
    [[ -f "$json" ]] || { echo "!! no compile database at $json: cannot prove the profile was read" >&2; return 1; }
    while read -r obj; do
        obj="${obj%.gcda}.o"
        control_object "$obj" "$dir/pgo-control.o" || { echo "!! the control compile of $obj failed" >&2; return 1; }
        if ! cmp -s "$obj" "$dir/pgo-control.o"; then
            echo "    ${obj#"$dir"/}: the use object differs from the same compile with its profile out of reach"
            return 0
        fi
        echo "    ${obj#"$dir"/}: identical with and without its profile"
    done < <(hottest_objects)
    echo "!! no profiled TU changed: the use build never read a profile" >&2
    return 1
}

# The aarch64 workload's loader tree. The shipped binary's dependencies are spread over two trees: the cross
# toolchain's own target root (glibc 2.39, libstdc++, libgcc_s, ld.so - the binary's floor is GLIBC_2.38, which the
# glibc-2.35 sysroot cannot satisfy) and the sysroot itself (SDL2, ALSA, libffi, X11, wayland and their own
# dependencies). One merged directory, the toolchain's files LAST so its libc and loader win, is what resolves the
# lot; /usr/lib/aarch64-linux-gnu inside it is the same directory, which is where libpulse's RUNPATH points.
qemu_root() {
    local root="$dir/pgo-qemu-root" src f
    rm -rf "$root"
    mkdir -p "$root/lib" "$root/usr/lib"
    ln -sfn ../../lib "$root/usr/lib/aarch64-linux-gnu"
    # The loader searches /lib/aarch64-linux-gnu FIRST and qemu otherwise falls back to this host's own copy of that
    # directory; this makes it the merged root's own /lib.
    ln -sfn . "$root/lib/aarch64-linux-gnu"
    for src in "$repo/.arm64/sysroot/lib/aarch64-linux-gnu" \
               "$repo/.arm64/sysroot/usr/lib/aarch64-linux-gnu" \
               /usr/aarch64-linux-gnu/lib; do
        for f in "$src"/*; do ln -sfn "$f" "$root/lib/$(basename "$f")"; done
    done
    ln -sfn "$repo/.arm64/sysroot/usr/lib/aarch64-linux-gnu/pulseaudio" "$root/lib/pulseaudio"
}

runner=()
if [[ "$cross" == 1 ]]; then
    command -v qemu-aarch64-static >/dev/null || {
        echo "!! qemu-aarch64-static not found: the cross training run needs it (apt-get install qemu-user-static)" >&2
        exit 2
    }
    qemu_root
    runner=(qemu-aarch64-static -L "$dir/pgo-qemu-root")
    if [[ "${PGO_ROOT_ONLY:-0}" == "1" ]]; then
        echo "==> qemu root: $dir/pgo-qemu-root"
        exit 0
    fi
fi

mkdir -p "$dir/pgo-config"
node tools/build-session.js tools/pgo/train.ts "$dir/pgo-train.js"
node tools/build-session.js tools/pgo/report.ts "$dir/pgo-report.js"

# One workload run. Its own config dir, so nothing of the user's is read or written; deterministic cores, so two runs
# of one build are comparable. retroplug-cli links no SDL2, so SDL_* variables would do nothing and are not set.
workload() { # workload <0|1: measure> <log>
    # The guarded expansion keeps the empty (host) array out of the command under `set -u`, and it has to close with
    # `"}`: bash ends the alternate word at the first `}` outside the quotes, so a `]` there would be glued onto the
    # last element and qemu would then seek its loader under "<root>]".
    env -u RETROPLUG_PACK_PATH \
        RETROPLUG_USER_CONFIG_DIR="$dir/pgo-config" \
        RETROPLUG_PACKS_DIR="$dir/pgo-config/packs" \
        RETROPLUG_PACKS_CACHE_DIR="$dir/pgo-config/packs-cache" \
        RETROPLUG_PACK_INDEX="$dir/pgo-config/no-index/index.json" \
        RETROPLUG_DETERMINISTIC=1 RP_PGO_REPO="$repo" RP_PGO_MEASURE="$1" \
        ${runner[@]+"${runner[@]}"} "$bin" "$dir/pgo-train.js" | tee "$2"
}

cold_off=""
if [[ -x "$bin" ]]; then cold_off="$(cold_symbols)"; fi

if [[ "$cross" == 0 ]]; then
    echo "==> 1/4 off: baseline timing"
    configure off
    build
    cold_off="$(cold_symbols)"
    echo "    .cold symbols in the CLI: $cold_off (baseline)"
    workload 1 "$dir/pgo-off.log"
else
    echo "==> 1/4 off: skipped, a cross build's timing is measured on the device"
    echo "    .cold symbols in the CLI (PGO off): ${cold_off:-not built yet}"
fi

echo "==> 2/4 gen: instrument and train"
# A stale profile from an older tree would be a mismatch, not data: every phase starts from no counters.
find "$dir" -name '*.gcda' -delete
configure gen
build
gen_gcov="$(gcov_symbols)"
echo "    __gcov symbols in the CLI: $gen_gcov (want more than 0)"
[[ "$gen_gcov" -gt 0 ]] || { echo "!! the gen build carries no profile counters" >&2; exit 1; }
workload 0 "$dir/pgo-gen.log"
n="$(find "$dir" -name '*.gcda' | wc -l)"
echo "    $n .gcda files under $dir (want one per instrumented object)"
[[ "$n" -gt 0 ]] || { echo "!! no profile was written: the workload missed the instrumented objects" >&2; exit 1; }

echo "==> 3/4 use: consume the profile"
configure use
build
use_gcov="$(gcov_symbols)"
echo "    __gcov symbols in the CLI: $use_gcov (want 0)"
[[ "$use_gcov" -eq 0 ]] || { echo "!! the use build still carries profile counters" >&2; exit 1; }
echo "    .cold symbols in the CLI: $(cold_symbols) (off ${cold_off:-?}; a proxy, for the record)"
profile_read
rm -f "$dir/pgo-control.o" "$dir/pgo-control.o.d"

if [[ "$cross" == 0 ]]; then
    echo "==> 4/4 use: measure and compare"
    workload 1 "$dir/pgo-use.log"
    env -u RETROPLUG_PACK_PATH RETROPLUG_USER_CONFIG_DIR="$dir/pgo-config" \
        RETROPLUG_PACKS_DIR="$dir/pgo-config/packs" RETROPLUG_PACKS_CACHE_DIR="$dir/pgo-config/packs-cache" \
        RETROPLUG_PACK_INDEX="$dir/pgo-config/no-index/index.json" \
        "$bin" "$dir/pgo-report.js" "$dir/pgo-off.log" "$dir/pgo-use.log"
    echo "==> built: $dir/bin/retroplug-cli and $dir/bin/retroplug-sdl"
else
    echo "==> 4/4 use: compare PCM under qemu (no timing)"
    workload 0 "$dir/pgo-use-hash.log"
    if ! diff -u <(grep '^PGO-HASH' "$dir/pgo-gen.log") <(grep '^PGO-HASH' "$dir/pgo-use-hash.log"); then
        echo "!! PGO changed the audio: the gen and use hashes differ" >&2
        exit 1
    fi
    echo "==> built: $dir/bin/retroplug-cli and $dir/bin/retroplug-sdl (device measures the speed)"
fi
