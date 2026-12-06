// The fixture console's app half: its two roles and the ROM provider that attaches the second. Their schemas are
// hand-written `parse` objects (the role contract is structural), so the fixture's tsconfig needs no zod.
//
//   consolefix       the system role, whose kind is the core (as Mesen's is): transpose, layout and level
//   consolefix-midi  the feature role the protocol node is placed for, with no settings
import { definePackage } from "@retroplug/core/definePackage";
import type { RoleType, RomProvider } from "@retroplug/core/systemRoles";

const LAYOUT_VALUES = ["mix", "split", "splitRef", "voices"] as const;

const clamp = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;

export const CONSOLEFIX_ROLE: RoleType = {
  kind: "consolefix",
  category: "system",
  schema: {
    parse: (raw: unknown) => {
      const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
      return {
        transpose: clamp(o.transpose, -24, 24, 0),
        layout:
          typeof o.layout === "string" && (LAYOUT_VALUES as readonly string[]).includes(o.layout) ? o.layout : "mix",
        level: clamp(o.level, 0, 200, 100),
      };
    },
  },
};

export const CONSOLEFIX_MIDI_ROLE: RoleType = {
  kind: "consolefix-midi",
  category: "feature",
  schema: { parse: () => ({}) },
};

/** Any fixture ROM -> the MIDI passthrough to its core. */
export const CONSOLEFIX_MIDI_ROM_PROVIDER: RomProvider = (rom) =>
  rom.platform === "fixture" ? [{ kind: "consolefix-midi", config: {} }] : [];

export default definePackage({
  roles: [CONSOLEFIX_ROLE, CONSOLEFIX_MIDI_ROLE],
  romProviders: [CONSOLEFIX_MIDI_ROM_PROVIDER],
});
