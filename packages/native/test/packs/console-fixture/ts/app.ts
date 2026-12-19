// The fixture console's app half: its two roles and the ROM provider that attaches the second. Their schemas are
// hand-written `parse` objects (the role contract is structural), so the fixture's tsconfig needs no zod.
//
//   consolefix       the system role, whose kind is the core: transpose, layout and level, and, each only when a
//                    config sets it, `driveRealCart` (the platform's opt-out, which a test's real cart reads),
//                    `sdRoot` (the folder the core reports as its card), `expansionVolume` (the param a driven
//                    cart takes from its system) and `pace` (the speed knob: `auto`, `exact` or `fast`)
//   consolefix-midi  the feature role the protocol node is placed for, with no settings
import { definePackage } from "@retroplug/core/definePackage";
import type { RoleType, RomProvider } from "@retroplug/core/systemRoles";

const LAYOUT_VALUES = ["mix", "split", "splitRef", "voices"] as const;
const PACE_VALUES = ["auto", "exact", "fast"] as const;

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
        // The platform's realCartOptOut, the card's folder, the cart's expansion volume and the speed knob: each kept
        // when a config sets it, and absent otherwise, so no existing config moves.
        ...(typeof o.driveRealCart === "boolean" ? { driveRealCart: o.driveRealCart } : {}),
        ...(typeof o.sdRoot === "string" ? { sdRoot: o.sdRoot } : {}),
        ...(typeof o.pace === "string" && (PACE_VALUES as readonly string[]).includes(o.pace) ? { pace: o.pace } : {}),
        ...(typeof o.expansionVolume === "number" && Number.isFinite(o.expansionVolume)
          ? { expansionVolume: clamp(o.expansionVolume, 0, 200, 100) }
          : {}),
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

/** The audio insert's role (package.json `retroplug.inserts`): the ring modulator on the system's mix, switched on by
 *  `enabled`, its `frequency` (Hz) the node's param. */
export const CONSOLEFIX_RING_ROLE: RoleType = {
  kind: "consolefix-ring",
  category: "feature",
  schema: {
    parse: (raw: unknown) => {
      const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
      return { enabled: o.enabled === true, frequency: clamp(o.frequency, 1, 2000, 30) };
    },
  },
};

const RING_TITLE = "TONERING";

/** Only the ROM titled TONERING (bytes 8 to 15 of the header) carries the insert, so no other fixture ROM's role list
 *  moves. */
export const CONSOLEFIX_RING_ROM_PROVIDER: RomProvider = (rom) =>
  rom.platform === "fixture" && RING_TITLE.split("").every((c, i) => rom.header[8 + i] === c.charCodeAt(0))
    ? [{ kind: "consolefix-ring", config: { enabled: false, frequency: 30 } }]
    : [];

export default definePackage({
  roles: [CONSOLEFIX_ROLE, CONSOLEFIX_MIDI_ROLE, CONSOLEFIX_RING_ROLE],
  romProviders: [CONSOLEFIX_MIDI_ROM_PROVIDER, CONSOLEFIX_RING_ROM_PROVIDER],
});
