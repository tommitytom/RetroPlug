#!/usr/bin/env bash
# Builds RetroPlug's fixture console OUT OF RetroPlug's tree, against a RetroPlug pack SDK alone, and runs its tests
# through the SDK's own retroplug-cli: the proof build.yml's sdk-fixture job gives every run that a pack built from the
# SDK loads and runs. ../sdk/CMakeLists.txt is the project: it finds the SDK and adds this folder's CMakeLists.txt as
# RetroPlug's configure does, so the three packs (consolefix, consolefix-cart, trackfix) and consolefix's Catch2 binary
# are the targets the test tiers build in the tree.
#
#   packages/native/test/packs/console-fixture/tools/ci.sh <sdk dir> <build dir>
#
# The SDK folder is what templates/pack/tools/fetch-sdk.sh writes (RETROPLUG_SDK_ARCHIVE names a local archive, such as
# a RetroPlug build's build/sdk/retroplug-sdk-<platform>.tar.gz). Needs CMake 3.27+, Ninja and Node. Fails on the first
# check that does not hold, naming it.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
repo="$(cd "$here/../../../../.." && pwd)"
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

[ -f "$sdk/retroplug-sdk.json" ] || { echo "ci: $sdk is not a RetroPlug SDK (no retroplug-sdk.json)" >&2; exit 2; }
platform="$(json "$sdk/retroplug-sdk.json" platform)"
echo "ci: RetroPlug SDK $platform at $(json "$sdk/retroplug-sdk.json" commit)"
exe=""
sep=":"
if [ "$platform" = windows-x64 ]; then
	exe=".exe"
	sep=";"
fi

args=(-S "$here/sdk" -B "$build" -G Ninja -DCMAKE_BUILD_TYPE=Release "-DRetroPlugSDK_DIR=$sdk/cmake")
if [ "$platform" = macos-universal ]; then args+=("-DCMAKE_OSX_ARCHITECTURES=arm64;x86_64"); fi
cmake "${args[@]}" || fail "the configure"
jobs="${NUMBER_OF_PROCESSORS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu)}"
cmake --build "$build" -j "$jobs" --target retroplug-consolefix-pack retroplug-consolefix-cart-pack \
	retroplug-trackfix-pack retroplug-consolefix-test || fail "the packs' and the test binary's build"

packs="$build/packs"
for id in consolefix consolefix-cart trackfix; do
	[ -f "$packs/$id/1.0.0/pack.json" ] || fail "$id was not staged at $packs/$id/1.0.0"
done
[ -s "$packs/trackfix/1.0.0/roms/trackfix.rpfix" ] || fail "trackfix's ROM was not staged"
echo "ci: the three packs are staged"

"$build/bin/retroplug-consolefix-test$exe" || fail "retroplug-consolefix-test"

# The CLI runs with the three built packs as its whole pack path and nothing of the user's: no packs beside the CLI,
# an empty installed-packs root, no settings, no index.
home="$build/cli-home"
rm -rf "$home"
mkdir -p "$home"
clirun() {
	RETROPLUG_NO_BUNDLED_PACKS=1 RETROPLUG_PACKS_DIR="$home/packs" RETROPLUG_PACKS_CACHE_DIR="$home/packs-cache" \
		RETROPLUG_USER_CONFIG_DIR="$home/config" RETROPLUG_PACK_INDEX="$home/no-index/index.json" \
		RETROPLUG_PACK_PATH="$packs/consolefix/1.0.0$sep$packs/consolefix-cart/1.0.0$sep$packs/trackfix/1.0.0" \
		"$sdk/bin/retroplug-cli$exe" "$@"
}
list="$(clirun pack list --json)" || fail "pack list"
for id in consolefix consolefix-cart trackfix; do
	loaded="\"id\":\"$id\"[^}]*\"status\":\"loaded\"|\"status\":\"loaded\"[^}]*\"id\":\"$id\""
	echo "$list" | tr -d ' \n' | grep -Eq "$loaded" || fail "pack list does not show $id as loaded: $list"
done
echo "ci: the SDK's CLI loads the three packs"

# The fixture console's CLI cases (tools/fixtures/ts-harness-console/tests): a session boots the console from its pack,
# a note sounds and its speed knob resolves; the headless menu model composes trackfix's instance menu and runs its
# rows; the node rig drives trackfix's protocol node.
work="$build/cli-tests"
rm -rf "$work"
mkdir -p "$work/tests"
for t in fixture-console menu-model node-rig; do
	cp "$repo/tools/fixtures/ts-harness-console/tests/$t.test.ts" "$work/tests/"
done
out="$build/cli-tests.out"
if ! RP_FIX_ROM="$here/roms/tone.rpfix" RP_TF_ROM="$packs/trackfix/1.0.0/roms/trackfix.rpfix" \
	clirun test "$work/tests" --out "$build/cli-test" --fail-on-skip >"$out" 2>&1; then
	cat "$out"
	fail "the CLI tests"
fi
cat "$out"
grep -Eq '# [0-9]+ passed, 0 skipped, 0 failed' "$out" || fail "the CLI tests' summary"

# Last, so the archives hold what was tested.
cmake --build "$build" -j "$jobs" --target retroplug-consolefix-pack-archive retroplug-trackfix-pack-archive ||
	fail "the archives"
for f in consolefix-1.0.0 trackfix-1.0.0; do
	cmake -E tar tf "$packs/$f.rppack" | grep -Fxq pack.json || fail "$f.rppack does not list pack.json"
done
echo "ci: passed ($platform)"
