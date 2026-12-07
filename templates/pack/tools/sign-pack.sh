#!/usr/bin/env bash
# Signs and notarizes this pack's native module on macOS, so a Mac loads it with the hardened runtime's library
# validation on. tools/ci.sh calls it on the built version folder when MACOS_SIGN_IDENTITY is set; the macOS CI leg
# (.github/workflows/ci.yml) sets up the keychain it signs from.
#
#   tools/sign-pack.sh <version folder>      e.g. build-ci/packs/<id>/<version>
#
# Needs MACOS_SIGN_IDENTITY (the Developer ID Application identity) in the environment, and for notarization
# MACOS_NOTARY_APPLE_ID, MACOS_NOTARY_PASSWORD (an app-specific password) and MACOS_NOTARY_TEAM_ID. Without
# MACOS_SIGN_IDENTITY it prints a notice and does nothing, so an unsigned CI run stays green. No secret is ever echoed.
# A bare dylib cannot be stapled: the notarization is checked online by the system the first time it loads.
set -euo pipefail

dir="${1:?usage: tools/sign-pack.sh <version folder>}"
if [ -z "${MACOS_SIGN_IDENTITY:-}" ]; then
	echo "sign-pack: MACOS_SIGN_IDENTITY is not set; leaving the pack unsigned"
	exit 0
fi
[ "$(uname -s)" = Darwin ] || { echo "sign-pack: signing needs macOS" >&2; exit 2; }
: "${MACOS_NOTARY_APPLE_ID:?sign-pack: MACOS_NOTARY_APPLE_ID is not set}"
: "${MACOS_NOTARY_PASSWORD:?sign-pack: MACOS_NOTARY_PASSWORD is not set}"
: "${MACOS_NOTARY_TEAM_ID:?sign-pack: MACOS_NOTARY_TEAM_ID is not set}"

modules=()
while IFS= read -r m; do modules+=("$m"); done < <(find "$dir/native" -name '*.dylib' | sort)
[ "${#modules[@]}" -gt 0 ] || { echo "sign-pack: no .dylib under $dir/native" >&2; exit 1; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

for m in "${modules[@]}"; do
	codesign --force --options runtime --timestamp --sign "$MACOS_SIGN_IDENTITY" "$m"
done

# One zip of the modules, which notarytool takes; --wait blocks until Apple has decided.
ditto -c -k --keepParent "$dir/native" "$work/pack.zip"
xcrun notarytool submit "$work/pack.zip" \
	--apple-id "$MACOS_NOTARY_APPLE_ID" --password "$MACOS_NOTARY_PASSWORD" --team-id "$MACOS_NOTARY_TEAM_ID" \
	--wait --output-format json > "$work/notary.json"
cat "$work/notary.json"
# notarytool exits 0 even for an Invalid result: the status is the proof, and Apple's log says why when it is not.
submit_id="$(plutil -extract id raw -o - "$work/notary.json")"
status="$(plutil -extract status raw -o - "$work/notary.json")"
if [ "$status" != "Accepted" ]; then
	echo "sign-pack: notarization status $status; Apple's log follows" >&2
	xcrun notarytool log "$submit_id" \
		--apple-id "$MACOS_NOTARY_APPLE_ID" --password "$MACOS_NOTARY_PASSWORD" --team-id "$MACOS_NOTARY_TEAM_ID" || true
	exit 1
fi

for m in "${modules[@]}"; do
	codesign -dv "$m" 2>&1 | grep -E 'Identifier|TeamIdentifier|Authority'
	codesign --verify --strict --verbose=2 "$m"
done
echo "sign-pack: signed and notarized ${#modules[@]} module(s)"
