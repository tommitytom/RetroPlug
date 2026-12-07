#!/usr/bin/env bash
# Fetches the RetroPlug pack SDK this repo builds against into a folder, for tools/ci.sh (RetroPlug's
# docs/downloadable-packs-part3-design.md section 1). The SDK is the retroplug-sdk-<platform> artifact of RetroPlug's
# build.yml run for the commit sdk.json pins: one retroplug-sdk-<platform>.tar.gz. With RETROPLUG_SDK_ARCHIVE set, that
# local archive is used instead (RetroPlug's own CI passes the one its run just made; a RetroPlug build's is
# build/sdk/retroplug-sdk-<platform>.tar.gz, from its retroplug-sdk target). Then npm installs the esbuild the SDK
# names.
#
#   tools/fetch-sdk.sh <out dir> [<platform>]
#
# <platform> defaults to this machine's: linux-x64, linux-arm64, macos-universal or windows-x64. The download needs gh,
# signed in (GH_TOKEN in CI).
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out="${1:?usage: tools/fetch-sdk.sh <out dir> [<platform>]}"
platform="${2:-}"
if [ -z "$platform" ]; then
	case "$(uname -s)-$(uname -m)" in
		Linux-x86_64) platform=linux-x64 ;;
		Linux-aarch64 | Linux-arm64) platform=linux-arm64 ;;
		Darwin-*) platform=macos-universal ;;
		MINGW*-x86_64 | MSYS*-x86_64 | CYGWIN*-x86_64) platform=windows-x64 ;;
		*) echo "fetch-sdk: no pack platform for $(uname -s) $(uname -m)" >&2; exit 2 ;;
	esac
fi
name="retroplug-sdk-$platform"
# json <file> <member>: one member of a JSON file.
json() {
	node -e 'console.log(require(require("path").resolve(process.argv[1]))[process.argv[2]])' "$1" "$2"
}

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
if [ -n "${RETROPLUG_SDK_ARCHIVE:-}" ]; then
	archive="$RETROPLUG_SDK_ARCHIVE"
else
	if [ ! -f "$here/sdk.json" ]; then
		echo "fetch-sdk: no sdk.json yet: set RETROPLUG_SDK_ARCHIVE to a RetroPlug build's" \
			"build/sdk/retroplug-sdk-<platform>.tar.gz" >&2
		exit 2
	fi
	repo="$(json "$here/sdk.json" repo)"
	commit="$(json "$here/sdk.json" commit)"
	run="$(gh run list -R "$repo" --workflow build.yml --commit "$commit" --status success --limit 1 \
		--json databaseId --jq '.[0].databaseId // empty')"
	if [ -z "$run" ]; then
		echo "fetch-sdk: $repo has no green build.yml run for $commit (re-run it, or bump sdk.json)" >&2
		exit 1
	fi
	gh run download "$run" -R "$repo" -n "$name" -D "$work/download"
	archive="$work/download/$name.tar.gz"
fi
[ -f "$archive" ] || { echo "fetch-sdk: no archive at $archive" >&2; exit 1; }

# Only a folder this script made (or an empty one) is replaced: a mistyped <out dir> must not lose anything.
if [ -e "$out" ] && [ -n "$(ls -A "$out")" ] && [ ! -f "$out/retroplug-sdk.json" ]; then
	echo "fetch-sdk: $out exists and is not an SDK folder; refusing to replace it" >&2
	exit 2
fi
rm -rf "$out"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
# Extracted from its own folder by a relative name: GNU tar reads a Windows drive letter (C:...) as a remote host.
(cd "$(dirname "$archive")" && tar -xzf "$(basename "$archive")" -C "$out" --strip-components=1)
got="$(json "$out/retroplug-sdk.json" platform)"
if [ "$got" != "$platform" ]; then
	echo "fetch-sdk: the archive is for $got, not $platform" >&2
	exit 1
fi
npm install --prefix "$out" --no-audit --no-fund --loglevel=error
echo "fetch-sdk: $name at RetroPlug $(json "$out/retroplug-sdk.json" commit), in $out"
