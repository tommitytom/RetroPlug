// A TEST FIXTURE: trackfix's marker role, its sync role and the ROM provider that attaches the three roles to a
// trackfix ROM. It exists so the shell's role machinery (a ROM provider, a marker that gates the tracker menus, a
// feature role with a protocol node, a per-ROM config) has a vehicle with no real cart; it copies smsggdj's `sms-sync`
// provider, which matches a cart by its build marker (the ROM's title) rather than by platform. The schemas are
// hand-written `parse` objects, so the fixture's tsconfig needs no zod.
import type { RoleType, RomProvider } from "@retroplug/core/systemRoles";
import { isTrackfixRom } from "./format";
import { TRACKFIX_ASSETS_ROLE } from "./assets";

/** The marker role: it identifies a trackfix system and gates its Songs and Patches menus. No settings. */
export const TRACKFIX_ROLE: RoleType = {
  kind: "trackfix",
  category: "feature",
  schema: { parse: () => ({}) },
};

const clampNote = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(127, Math.max(0, Math.round(v))) : 60;

/** The sync role `rp.trackfix.sync` runs: a metronome note the host transport drives. */
export const TRACKFIX_SYNC_ROLE: RoleType = {
  kind: "trackfix-sync",
  category: "feature",
  schema: {
    parse: (raw: unknown) => ({
      note: clampNote(typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>).note : undefined),
    }),
  },
};

/** Every trackfix ROM, whatever its platform's other roles: the marker, an empty assets role and the sync role. */
export const TRACKFIX_ROM_PROVIDER: RomProvider = (rom) =>
  rom.platform === "fixture" && isTrackfixRom(rom.header)
    ? [
        { kind: "trackfix", config: {} },
        { kind: "trackfix-assets", config: { overrides: [] } },
        { kind: "trackfix-sync", config: { note: 60 } },
      ]
    : [];

export { TRACKFIX_ASSETS_ROLE };
