#!/usr/bin/env bash
# Builds smsggdj's RetroPlug pack (its own repo, tommitytom/RetroPlug-smsggdj) against the pack SDK this RetroPlug build
# stages, for the dev tools that load the cart's pack beside a binary of this tree: the Reaper sms-sync and gg-sync
# legs (reaper:sms-sync, reaper:gg-sync and their -author twins, run-reaper-suite.sh) and their fixture author,
# tools/author-sms-rplg.js. The repo is <checkout> if given, else $SMSGGDJ_REPO, else the commit
# .github/downstream/smsggdj.json pins (the one build.yml's smsggdj-downstream job tests), fetched into
# build/smsggdj-pack/src.
#
#   tools/smsggdj-pack.sh [<checkout>]
#
# Its last line of output is the pack's version folder, build/smsggdj-pack/build/packs/smsggdj/<version>, for
# RP_CART_PACKS; everything else goes to stderr. Needs CMake 3.27+, Ninja, Node, npm and, for the pinned commit, git.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out="$REPO/build/smsggdj-pack"
src="${1:-${SMSGGDJ_REPO:-}}"
if [ -z "$src" ]; then
	pin="$REPO/.github/downstream/smsggdj.json"
	url="https://github.com/$(node -p 'require(process.argv[1]).repo' "$pin").git"
	commit="$(node -p 'require(process.argv[1]).commit' "$pin")"
	src="$out/src"
	# Fetched once per pin: a folder already at the pinned commit is used as it is.
	if [ "$(git -C "$src" rev-parse HEAD 2>/dev/null || true)" != "$commit" ]; then
		rm -rf "$src"
		git init -q "$src" >&2
		git -C "$src" fetch -q --depth 1 "$url" "$commit" >&2
		git -C "$src" checkout -q FETCH_HEAD >&2
	fi
	echo "smsggdj-pack: $url at $commit" >&2
fi
src="$(cd "$src" && pwd)"
if [ ! -f "$src/pack.json" ] || [ ! -f "$src/tools/ci.sh" ]; then
	echo "smsggdj-pack: $src is not a checkout of smsggdj's pack repo (no pack.json and tools/ci.sh at its root)" >&2
	exit 2
fi
node "$REPO/scripts/cmake-build.js" retroplug-sdk >&2
archive="$(node -e 'const fs = require("fs"), p = require("path"), d = process.argv[1];
const a = fs.readdirSync(d).filter((f) => /^retroplug-sdk-.+\.tar\.gz$/.test(f));
if (a.length !== 1) {
  console.error("smsggdj-pack: expected one SDK archive in " + d + ", found " + a.length);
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
cmake -S "$src" -B "$out/build" -G Ninja -DCMAKE_BUILD_TYPE=Release "-DRetroPlugSDK_DIR=$out/sdk/cmake" >&2
jobs="${NUMBER_OF_PROCESSORS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu)}"
cmake --build "$out/build" --target retroplug-smsggdj-pack -j "$jobs" >&2
echo "$out/build/packs/smsggdj/$(node -p 'require(process.argv[1]).version' "$src/pack.json")"
