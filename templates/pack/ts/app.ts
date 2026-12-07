// This pack's app half: the `__ID__` role and the ROM provider that attaches it to every ROM. The role is a feature
// role; package.json's `retroplug.inserts` makes it an audio insert, so RetroPlug places the ring modulator node
// (rp.__ID__.ring) on each system's mix while `enabled` is true and hands it `frequency` as the node's param.
//
// The schema is a hand-written `parse` (the role contract is structural), so the pack needs no zod: it clamps and
// falls back, never throws, so a project written by another version still loads.
import { definePackage } from "@retroplug/core/definePackage";
import type { RoleType, RomProvider } from "@retroplug/core/systemRoles";

const clamp = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;

/** The ring modulator's role: `enabled` switches the node on, `frequency` (Hz, 1 to 2000) is its one param. */
export const RING_ROLE: RoleType = {
  kind: "__ID__",
  category: "feature",
  schema: {
    parse: (raw: unknown) => {
      const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
      return { enabled: o.enabled === true, frequency: clamp(o.frequency, 1, 2000, 30) };
    },
  },
};

/** Every ROM carries the role, off until the user switches it on. */
export const RING_ROM_PROVIDER: RomProvider = () => [{ kind: "__ID__", config: { enabled: false, frequency: 30 } }];

export default definePackage({
  roles: [RING_ROLE],
  romProviders: [RING_ROM_PROVIDER],
});
