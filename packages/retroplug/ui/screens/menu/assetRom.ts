// The shell's per-path caches of what a ROM holds (its bytes and its cart's own name), and what reads through them:
// the version gate of a tracker's submenu and the context a contributed menu builder is handed. A read that failed is
// not cached. A path's entries are dropped when a system is booted from it (add, load, reload, any in-place rebuild)
// and when the file watcher reports it changed, in a host that watches; every entry is dropped when the App mounts
// (watchRomFiles). Patch ROM in Place drops the bytes of the ROM it rewrites (invalidateAssetRom). A file rewritten by
// anything else stays cached until one of these happens.

import { romPatterns } from "../../../src/fileSelection";
import type { TrackerIntegration } from "@retroplug/tracker/trackerIntegration";
import type { HostBackend } from "../../../src/backend";
import type { SystemsStore } from "../../../src/systemsStore";
import type { MenuBuildContext } from "@retroplug/ui/contribution";
import type { MenuContext } from "./menuContext";

// Read + cache the base ROM bytes once per romPath (the menu rebuilds every render; the catalog re-parses on
// demand — cheap vs the file read). Shared by both consoles (romPath is unique per ROM).
const assetRomCache = new Map<string, Uint8Array>();
export function assetRomBytes(be: HostBackend, romPath: string): Uint8Array | null {
  const cached = assetRomCache.get(romPath);
  if (cached) return cached;
  const bytes = romPath ? be.readFile(romPath) : null;
  if (bytes) assetRomCache.set(romPath, bytes);
  return bytes;
}
// Drop a cached base ROM: the file on disk no longer matches what we parsed (Patch ROM in Place rewrote it).
// Without this the asset submenus keep listing the PRE-patch slots and Delete's base-slot test reads stale.
export const invalidateAssetRom = (romPath: string): void => void assetRomCache.delete(romPath);

// The ROM's own internal name (LSDj title / risa "RISA V" marker) is a full-file scan; cache it per romPath and
// tracker so the per-render title composition doesn't re-scan a 512 KB ROM.
const cartRomNameCache = new Map<string, Map<string, string | null>>();
export function cartRomName(backend: Pick<HostBackend, "readFile">, tracker: TrackerIntegration, romPath: string): string | null {
  const cached = cartRomNameCache.get(romPath)?.get(tracker.id);
  if (cached !== undefined) return cached;
  const rom = romPath ? backend.readFile(romPath) : null;
  if (!rom) return null;
  const name = tracker.romName(rom);
  const names = cartRomNameCache.get(romPath) ?? new Map<string, string | null>();
  cartRomNameCache.set(romPath, names.set(tracker.id, name));
  return name;
}

/** Keep both caches true to the files: drop a ROM's entries when the systems store says its file may have changed.
 *  Returns the unsubscribe. Everything cached before this call is dropped too, since a change may have gone unheard. */
export function watchRomFiles(systems: Pick<SystemsStore, "addOnRomFilesChanged">): () => void {
  assetRomCache.clear();
  cartRomNameCache.clear();
  return systems.addOnRomFilesChanged((romPaths) => {
    for (const romPath of romPaths) {
      invalidateAssetRom(romPath);
      cartRomNameCache.delete(romPath);
    }
  });
}

// A detected tracker cart whose embedded version this build has no layout for is DETECTED but not driveable
// (the Songs/Assets rows read that layout). We grey the submenu out as "(Unsupported Version)" rather than
// hiding it, so it's clear the cart IS a tracker we just don't support this version of. LSDj drives every
// version (no predicate); risa only the versions with a bundled layout.
export function trackerVersionSupported(t: TrackerIntegration, be: HostBackend, romPath: string): boolean {
  if (!t.isVersionSupported) return true;
  const rom = assetRomBytes(be, romPath);
  return !rom || t.isVersionSupported(rom); // unreadable ROM -> can't disprove support; leave the submenu live
}

/** What a contributed builder reads beyond the host: the project's systems and the shell's per-path base-ROM cache (a
 *  catalogue parses a ROM once per path rather than once per menu build, and a bake drops it when it rewrites one). */
export function buildContext(ctx: Pick<MenuContext, "stores" | "systems">): MenuBuildContext {
  return {
    // A peer-only row (a Link Group) counts live systems: a placeholder is no peer.
    systems: ctx.systems.filter((v) => !v.placeholder),
    assetRom: (path) => assetRomBytes(ctx.stores.backend, path),
    romPatterns: romPatterns(),
  };
}
