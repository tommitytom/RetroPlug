// The shell's per-path cache of base ROM bytes, and what reads through it: the version gate of a tracker's submenu
// and the context a contributed menu builder is handed.

import { romPatterns } from "../../../src/fileSelection";
import type { TrackerIntegration } from "@retroplug/tracker/trackerIntegration";
import type { HostBackend } from "../../../src/backend";
import type { MenuBuildContext } from "@retroplug/ui/contribution";
import type { MenuContext } from "./menuContext";

// Read + cache the base ROM bytes once per romPath (the menu rebuilds every render; the catalog re-parses on
// demand — cheap vs the file read). Shared by both consoles (romPath is unique per ROM).
const assetRomCache = new Map<string, Uint8Array | null>();
export function assetRomBytes(be: HostBackend, romPath: string): Uint8Array | null {
  if (assetRomCache.has(romPath)) return assetRomCache.get(romPath) ?? null;
  const bytes = romPath ? be.readFile(romPath) : null;
  assetRomCache.set(romPath, bytes);
  return bytes;
}
// Drop a cached base ROM: the file on disk no longer matches what we parsed (Patch ROM in Place rewrote it).
// Without this the asset submenus keep listing the PRE-patch slots and Delete's base-slot test reads stale.
export const invalidateAssetRom = (romPath: string): void => void assetRomCache.delete(romPath);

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
