#!/usr/bin/env bash
# Builds BlipToaster's RetroPlug pack from a checkout of its own (private) ROM repo, the pack in its retroplug/ folder,
# against the pack SDK this RetroPlug build stages, for the dev tools that load the cart's pack beside a binary of this
# tree: tools/sync-cli-to-bliptoaster.sh and the Reaper params legs (reaper:params-vrc7, reaper:win-params,
# run-reaper-suite.sh's params-vrc7). The pack carries the six ROMs in <rom dir>: by default <repo>/build, which `make
# all-mappers` fills; RetroPlug's resources/roms holds an older build of the same six. The repo's own CI builds the same
# pack against the SDK its retroplug/sdk.json pins.
#
#   tools/bliptoaster-pack.sh [<bliptoaster repo> [<rom dir>]]    (default repo: ../bliptoaster, beside this one)
#
# Its last line of output is the pack's version folder, build/bliptoaster-pack/build/packs/bliptoaster/<version>, for
# RETROPLUG_PACK_PATH or RP_CART_PACKS; everything else goes to stderr. Needs CMake 3.27+, Ninja, Node and npm.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ ! -d "${1:-$REPO/../bliptoaster}" ]; then
	echo "bliptoaster-pack: ${1:-$REPO/../bliptoaster} is not a directory (a BlipToaster checkout is expected)" >&2
	exit 2
fi
bt="$(cd "${1:-$REPO/../bliptoaster}" && pwd)"
if [ ! -f "$bt/retroplug/pack.json" ]; then
	echo "bliptoaster-pack: $bt has no retroplug/pack.json (a BlipToaster checkout from before its pack moved in?)" >&2
	exit 2
fi
roms="$(cd "${2:-$bt/build}" && pwd)"
out="$REPO/build/bliptoaster-pack"
node "$REPO/scripts/cmake-build.js" retroplug-sdk >&2
archive="$(node -e 'const fs = require("fs"), p = require("path"), d = process.argv[1];
const a = fs.readdirSync(d).filter((f) => /^retroplug-sdk-.+\.tar\.gz$/.test(f));
if (a.length !== 1) {
  console.error("bliptoaster-pack: expected one SDK archive in " + d + ", found " + a.length);
  process.exit(1);
}
console.log(p.join(d, a[0]));' "$REPO/build/sdk")"
platform="$(basename "$archive" .tar.gz)"
platform="${platform#retroplug-sdk-}"
# RetroPlug's own template copy of fetch-sdk.sh: with an archive it needs nothing of the cart's repo.
RETROPLUG_SDK_ARCHIVE="$archive" "$REPO/templates/pack/tools/fetch-sdk.sh" "$out/sdk" "$platform" >&2
# The pack's build folder is this script's own and is made afresh: a configure from another checkout's source refuses
# a cache it did not write.
rm -rf "$out/build"
cmake -S "$bt/retroplug" -B "$out/build" -G Ninja -DCMAKE_BUILD_TYPE=Release "-DRetroPlugSDK_DIR=$out/sdk/cmake" \
	"-DBLIPTOASTER_ROM_DIR=$roms" >&2
jobs="${NUMBER_OF_PROCESSORS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu)}"
cmake --build "$out/build" --target retroplug-bliptoaster-pack -j "$jobs" >&2
version="$(node -p 'require(process.argv[1]).version' "$bt/retroplug/pack.json")"
# Through node so Git Bash on Windows prints a Windows path the caller can use.
node -p 'require("path").resolve(process.argv[1])' "$out/build/packs/bliptoaster/$version"
