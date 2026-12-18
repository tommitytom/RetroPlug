#!/usr/bin/env bash
# Build retroplug-cli and copy it into a consumer repo's retroplug-cli/ harness (bliptoaster by default).
# This is the "sync" step, and it is a BINARIES-ONLY copy: they're platform-specific and NOT committed on
# the consumer side (retroplug-cli/bin/ is gitignored there), and the CLI carries the test SDK embedded as
# a MODULE: a test's `import ... from "retroplug-cli"` resolves from QuickJS's loaded-module table, so the
# SDK never becomes a file at all. Only its .d.ts is written out, for editors and tsc.
#
#   tools/sync-cli-to-bliptoaster.sh [dest-repo]      (default dest-repo: ../bliptoaster, relative to this repo)
#
# Two binaries and a packs folder go over, because the consumer's image has no C++ toolchain and cannot build either:
#   retroplug-cli        the harness + every hardware command (n8-load / n8-play / analyze-capture / ...).
#   retroplug-n8-hwtest  the bare low-level N8 device access (peek/poke/memwr/fifowr/fiford/sniff) that the
#                        nes-hardware-lab skill documents. EXCLUDE_FROM_ALL, so it's built by name here.
#
#   packs/               BlipToaster's own pack, built from the consumer's own retroplug/ folder by
#                        tools/bliptoaster-pack.sh, and any further pack version folders RP_SYNC_PACKS names
#                        (colon-separated, e.g. a console pack's own build); the CLI loads them from beside itself.
#
# Populates <dest>/retroplug-cli/bin/. The sdk/ directory materializes itself on first run.
# (Future: the consumer devcontainer pulls the binaries from a GitHub release instead of this local copy.)
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST="${1:-$REPO/../bliptoaster}"

# Resolve DEST to an absolute path (it must already exist).
if [ ! -d "$DEST" ]; then
	echo "error: destination repo not found: $DEST" >&2
	echo "usage: tools/sync-cli-to-bliptoaster.sh [dest-repo]" >&2
	exit 1
fi
DEST="$(cd "$DEST" && pwd)"

BINS=(retroplug-cli retroplug-n8-hwtest)
DEST_KIT="$DEST/retroplug-cli"

echo "==> building ${BINS[*]}"
node "$REPO/scripts/cmake-build.js" "${BINS[@]}"

mkdir -p "$DEST_KIT/bin"
for bin in "${BINS[@]}"; do
	src="$REPO/build/bin/$bin"
	if [ ! -x "$src" ]; then
		echo "error: binary not found after build: $src" >&2
		exit 1
	fi
	echo "==> copying $bin into $DEST_KIT/bin"
	install -m 0755 "$src" "$DEST_KIT/bin/$bin"
done

# The packs beside the synced CLI, which loads them from there as development packs (docs/downloadable-packs-part2-
# design.md section 2). The folder is this script's, replaced whole, so a pack no longer synced does not linger. No
# RetroPlug build stages a console pack: RP_SYNC_PACKS names the version folders to copy (a console pack's own build,
# such as its repo's build/packs/<id>/<version>); without it the consumer installs its console pack from the index
# (retroplug-cli pack install <id>).
rm -rf "$DEST_KIT/bin/packs"
mkdir -p "$DEST_KIT/bin/packs"
IFS=: read -r -a SYNC_PACKS <<<"${RP_SYNC_PACKS:-}"
for pack in "${SYNC_PACKS[@]}"; do
	[ -n "$pack" ] || continue
	if [ ! -f "$pack/pack.json" ]; then
		echo "error: RP_SYNC_PACKS names $pack, which is not a pack's version folder (no pack.json)" >&2
		exit 1
	fi
	id="$(node -e 'console.log(require(require("path").resolve(process.argv[1])).id)' "$pack/pack.json")"
	mkdir -p "$DEST_KIT/bin/packs/$id"
	cp -R "$pack" "$DEST_KIT/bin/packs/$id/$(basename "$pack")"
done
# BlipToaster's own pack, built from the consumer's checkout (its retroplug/ folder) against this build's SDK, carrying
# the six ROMs its `make all-mappers` builds: `bliptoaster-rom` and the cart's roles there are the consumer's source.
echo "==> building the consumer's ROMs and its RetroPlug pack"
make -C "$DEST" all-mappers
BLIP_PACK="$("$REPO/tools/bliptoaster-pack.sh" "$DEST" | tail -n 1)"
mkdir -p "$DEST_KIT/bin/packs/bliptoaster"
cp -R "$BLIP_PACK" "$DEST_KIT/bin/packs/bliptoaster/$(basename "$BLIP_PACK")"
echo "==> copied the packs beside the CLI: $(ls "$DEST_KIT/bin/packs" | tr '\n' ' ')"

echo "==> done. runtime deps of the copied binaries:"
for bin in "${BINS[@]}"; do
	echo "--- $bin"
	ldd "$DEST_KIT/bin/$bin" || true
done
for lib in "$DEST_KIT"/bin/packs/*/*/native/*/rp-*.so; do
	[ -e "$lib" ] && { echo "--- $lib"; ldd "$lib" || true; }
done
echo
echo "synced:"
for bin in "${BINS[@]}"; do
	echo "  $DEST_KIT/bin/$bin   ($(du -h "$DEST_KIT/bin/$bin" | cut -f1))"
done
echo "  $DEST_KIT/bin/packs/"
echo '  (the SDK ships INSIDE retroplug-cli; only sdk/retroplug-cli.d.ts is written out, on the next test / run)'
