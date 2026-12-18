#!/usr/bin/env bash
# Builds and tests this TS-only pack on its own against a RetroPlug pack SDK (templates/pack/tools/fetch-sdk.sh,
# with RETROPLUG_SDK_ARCHIVE naming a build's SDK archive): the typecheck of ts/, the pack's build, checks on what the
# halves import, then the CLI tests (test/cli) on the SDK's retroplug-cli with the built pack on its pack path, and
# last the .rppack.
#
#   tools/ci.sh <sdk dir> <build dir>
#
# Needs CMake 3.27+, Ninja and Node. Fails on the first check that does not hold, naming it.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
sdk="$(cd "${1:?usage: tools/ci.sh <sdk dir> <build dir>}" && pwd)"
mkdir -p "${2:?usage: tools/ci.sh <sdk dir> <build dir>}"
build="$(cd "$2" && pwd)"
# json <file> <member>: one member of a JSON file.
json() {
	node -e 'console.log(require(require("path").resolve(process.argv[1]))[process.argv[2]])' "$1" "$2"
}
fail() {
	echo "ci: FAILED: $*" >&2
	exit 1
}
# holds <file> <pattern> <what>: the file matches the extended regex.
holds() {
	grep -Eq -- "$2" "$1" || fail "$3"
}
# lacks <file> <pattern> <what>: the file does not match it.
lacks() {
	if grep -Eq -- "$2" "$1"; then fail "$3"; fi
}

[ -f "$sdk/retroplug-sdk.json" ] || { echo "ci: $sdk is not a RetroPlug SDK (no retroplug-sdk.json)" >&2; exit 2; }
platform="$(json "$sdk/retroplug-sdk.json" platform)"
echo "ci: RetroPlug SDK $platform at $(json "$sdk/retroplug-sdk.json" commit)"
id="$(json "$here/pack.json" id)"
version="$(json "$here/pack.json" version)"

if [ ! -f "$sdk/node_modules/typescript/bin/tsc" ]; then
	echo "ci: $sdk has no TypeScript (run fetch-sdk.sh)" >&2
	exit 2
fi
# ts/ alone: test/cli imports `pack:` modules, which have no declarations. Written by node, which gets the paths in the
# platform's own form and escapes them for JSON.
node -e 'const [f, s, h] = process.argv.slice(1), p = require("path");
require("fs").writeFileSync(f, JSON.stringify({ extends: p.join(s, "types/tsconfig.json"),
  include: [p.join(h, "ts")] }, null, 2));' "$build/tsconfig.json" "$sdk" "$here"
node "$sdk/node_modules/typescript/bin/tsc" -p "$build/tsconfig.json" || fail "the typecheck of ts/"
echo "ci: typecheck passed"

args=(-S "$here" -B "$build" -G Ninja -DCMAKE_BUILD_TYPE=Release "-DRetroPlugSDK_DIR=$sdk/cmake")
if [ "$platform" = macos-universal ]; then args+=("-DCMAKE_OSX_ARCHITECTURES=arm64;x86_64"); fi
cmake "${args[@]}" || fail "the configure"
jobs="${NUMBER_OF_PROCESSORS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu)}"
cmake --build "$build" --target "retroplug-$id-pack" -j "$jobs" || fail "the pack's build"

pack="$build/packs/$id/$version"
node -e '
const h = Object.keys(require(process.argv[1]).halves).sort().join(",");
if (h !== "app,cli,protocol") { console.error("halves are " + h); process.exit(1); }' "$pack/pack.json" ||
	fail "pack.json's halves are not app, cli and protocol"
holds "$pack/js/app.js" '@retroplug/dsp/kitJobs' "js/app.js does not import @retroplug/dsp/kitJobs"
holds "$pack/js/app.js" '@retroplug/dsp/chain' "js/app.js does not import @retroplug/dsp/chain"
lacks "$pack/js/app.js" 'from ?"@retroplug/dsp/pack"' "js/app.js imports @retroplug/dsp/pack (it is bundled)"
lacks "$pack/js/app.js" 'from ?"@retroplug/tracker/nes/font"' \
	"js/app.js imports @retroplug/tracker/nes/font (it is bundled)"
holds "$pack/js/cli.js" '@retroplug/n8/bridge' "js/cli.js does not import @retroplug/n8/bridge"
lacks "$pack/js/protocol.js" '(^|[^A-Za-z_])import[ {"(]' "js/protocol.js holds an import"
holds "$pack/js/protocol.js" 'rp\.approach-c\.pulse' "js/protocol.js does not hold rp.approach-c.pulse"
echo "ci: the halves' imports hold"
[ -s "$pack/roms/approach-c.bin" ] || fail "the pack's roms/approach-c.bin is missing or empty"
[ -f "$pack/LICENSE" ] || fail "the pack's LICENSE (the ROM's licence file) was not staged"
echo "ci: the ROM is staged"

exe=""
if [ "$platform" = windows-x64 ]; then exe=".exe"; fi
# The CLI runs from the pack's own folder with the built version folder as its one pack and nothing of the user's: no
# packs beside the CLI, an empty installed-packs root, no settings.
home="$build/cli-home"
rm -rf "$home"
mkdir -p "$home"
cd "$here"
clirun() {
	RETROPLUG_DETERMINISTIC=1 RETROPLUG_NO_BUNDLED_PACKS=1 RETROPLUG_PACKS_DIR="$home/packs" \
		RETROPLUG_PACKS_CACHE_DIR="$home/packs-cache" RETROPLUG_USER_CONFIG_DIR="$home/config" \
		"$sdk/bin/retroplug-cli$exe" --pack "$pack" "$@"
}
list="$(clirun pack list --json)" || fail "pack list"
loaded='"id":"approach-c"[^}]*"status":"loaded"|"status":"loaded"[^}]*"id":"approach-c"'
echo "$list" | tr -d ' \n' | grep -Eq "$loaded" ||
	fail "pack list does not show approach-c as loaded: $list"
clirun --help | grep -q 'approach-c-flags' || fail "--help does not list approach-c-flags"
roms="$(clirun pack roms approach-c)" || fail "pack roms approach-c"
echo "$roms" | grep -Eq 'approach-c test ROM  MIT' || fail "pack roms does not list the ROM: $roms"
clirun test test/cli --out "$build/cli-test" --fail-on-skip || fail "the CLI tests"

# Last, so the archive holds what was tested.
cmake "-DDIR=$pack" "-DOUT=$build/packs/$id-$version.rppack" -P "$sdk/cmake/pack-archive.cmake" || fail "the archive"
cmake -E tar tf "$build/packs/$id-$version.rppack" | grep -Fxq roms/approach-c.bin ||
	fail "the archive does not list roms/approach-c.bin"
echo "ci: passed ($platform)"
