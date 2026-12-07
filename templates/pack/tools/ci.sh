#!/usr/bin/env bash
# Builds and tests this pack on its own against a RetroPlug pack SDK (tools/fetch-sdk.sh): the TypeScript typecheck of
# ts/ and test/cli/, the pack and its Catch2 test binary, then the CLI tests (test/cli) on the SDK's retroplug-cli with
# the built pack on its pack path, and last the .rppack. With MACOS_SIGN_IDENTITY set (the macOS CI leg, once the
# repository holds the signing secrets) the module is signed and notarized by tools/sign-pack.sh after the build and
# before the CLI tests, so the tested module is the signed one, and the archive carries it.
#
#   tools/ci.sh <sdk dir> <build dir>
#
# Needs CMake 3.27+, Ninja, a C++20 compiler (in the MSVC environment on Windows) and Node.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
sdk="$(cd "${1:?usage: tools/ci.sh <sdk dir> <build dir>}" && pwd)"
mkdir -p "${2:?usage: tools/ci.sh <sdk dir> <build dir>}"
build="$(cd "$2" && pwd)"
# json <file> <member>: one member of a JSON file.
json() {
	node -e 'console.log(require(require("path").resolve(process.argv[1]))[process.argv[2]])' "$1" "$2"
}

[ -f "$sdk/retroplug-sdk.json" ] || { echo "ci: $sdk is not a RetroPlug SDK (no retroplug-sdk.json)" >&2; exit 2; }
platform="$(json "$sdk/retroplug-sdk.json" platform)"
echo "ci: RetroPlug SDK $platform at $(json "$sdk/retroplug-sdk.json" commit)"
id="$(json "$here/pack.json" id)"
version="$(json "$here/pack.json" version)"

# The typecheck: the SDK's tsconfig extended over this repo's TypeScript, written into the build folder so nothing of
# it is tracked (the tracked tsconfig.json is for editors) and run with the TypeScript the SDK installed.
if [ ! -f "$sdk/node_modules/typescript/bin/tsc" ]; then
	echo "ci: $sdk has no TypeScript (run tools/fetch-sdk.sh)" >&2
	exit 2
fi
# Written by node, which gets the paths in the platform's own form (Git bash's /d/a/... is not one on Windows) and
# escapes them for JSON.
node -e 'const [f, s, h] = process.argv.slice(1), p = require("path");
require("fs").writeFileSync(f, JSON.stringify({ extends: p.join(s, "types/tsconfig.json"),
  include: [p.join(h, "ts"), p.join(h, "test/cli")] }, null, 2));' "$build/tsconfig.json" "$sdk" "$here"
node "$sdk/node_modules/typescript/bin/tsc" -p "$build/tsconfig.json"
echo "ci: typecheck passed"

args=(-S "$here" -B "$build" -G Ninja -DCMAKE_BUILD_TYPE=Release "-DRetroPlugSDK_DIR=$sdk/cmake")
if [ "$platform" = macos-universal ]; then args+=("-DCMAKE_OSX_ARCHITECTURES=arm64;x86_64"); fi
cmake "${args[@]}"
jobs="${NUMBER_OF_PROCESSORS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu)}"
cmake --build "$build" --target "retroplug-$id-pack" "retroplug-$id-test" -j "$jobs"

exe=""
if [ "$platform" = windows-x64 ]; then exe=".exe"; fi
"$build/bin/retroplug-$id-test$exe"

pack="$build/packs/$id/$version"
if [ "$platform" = macos-universal ] && [ -n "${MACOS_SIGN_IDENTITY:-}" ]; then
	"$here/tools/sign-pack.sh" "$pack"
	# The notary credentials are for the signing alone: the CLI tests and the parity run must not inherit them.
	unset MACOS_NOTARY_APPLE_ID MACOS_NOTARY_PASSWORD MACOS_NOTARY_TEAM_ID
fi

# The CLI tests run from the repo's root, with the built version folder as their one pack and nothing of the user's:
# no packs beside the CLI, an empty installed-packs root, no settings. The cores power on in a fixed state, so the
# renders the tests compare are repeatable.
home="$build/cli-home"
rm -rf "$home"
mkdir -p "$home"
cd "$here"
RETROPLUG_DETERMINISTIC=1 RETROPLUG_NO_BUNDLED_PACKS=1 RETROPLUG_PACKS_DIR="$home/packs" \
	RETROPLUG_PACKS_CACHE_DIR="$home/packs-cache" RETROPLUG_USER_CONFIG_DIR="$home/config" \
	"$sdk/bin/retroplug-cli$exe" --pack "$pack" test test/cli --out "$build/cli-test" --fail-on-skip

# Last, so the archive holds what was tested (and signed).
cmake "-DDIR=$pack" "-DOUT=$build/packs/$id-$version.rppack" -P "$sdk/cmake/pack-archive.cmake"
echo "ci: passed ($platform)"
