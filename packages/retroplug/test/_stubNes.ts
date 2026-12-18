// A pure-tier test's stand-in for a console pack claiming the `nes` platform (docs/mesen-out-design.md section 4.2).
// RetroPlug's N8 packages (`n8`, `n8-wire`) key on the platform id alone: N8_REAL_CART names `nes`, the `nes-n8-midi`
// ROM provider attaches to a `nes` ROM, and the card rows gate on a system that drives a cart. No product registers
// `nes` once the Mesen pack is a pack of its own repo, so the N8's paths need a console claiming it to be tested here.
// This is that console and nothing more: an iNES-header detector, a battery rule, the real-cart opt-out, a system role
// and a node type, rp.stubnes.nes, which buildGraph wires `midi` and `bytes` into as it does any console's. No core
// runs in this tier, so it has no native half, no product registers it, and no binary plans a document naming it
// (packages/native/test/engine-graph/BuildGraphGoldens.test.cpp leaves those golden rows out).
//
// Importing this module commits it, once per bundle, as a pack's consoles and app halves are committed at load (as
// test/_trackfix.ts commits the fixture console). A file that imports it starts with the line
// `// @rp-test-product desktop` and imports it directly: the runner then bundles it against the desktop product's
// registries, since the dev list's own `nes` console would refuse a second one (scripts/run-tests.mjs).
import { APP_BUILDERS } from "../src/packs/loadPacks";
import { commitContributions } from "../src/contributions/registry";
import { definePackage } from "@retroplug/core/definePackage";
import type { ConsoleDescriptor } from "@retroplug/core/consoles";
import type { RoleType } from "@retroplug/core/systemRoles";

/** The stub's package id, core and system role kind. */
export const STUB_NES_CORE = "stubnes";
/** The node type a stub NES system is placed with. */
export const STUB_NES_NODE_TYPE = "rp.stubnes.nes";

const INES_MAGIC = [0x4e, 0x45, 0x53, 0x1a]; // "NES" 0x1A

/** The stub's system role: the two knobs the N8's paths read, each kept only when a config sets it, so a configless
 *  system's role config is {}. `driveRealCart` is the platform's real-cart opt-out; `expansionVolume` (whole percent,
 *  0 to 200) is the param a driven cart takes from its system (buildGraph). */
export const STUB_NES_ROLE: RoleType = {
  kind: STUB_NES_CORE,
  category: "system",
  schema: {
    parse: (raw: unknown) => {
      const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
      const volume = o.expansionVolume;
      return {
        ...(typeof o.driveRealCart === "boolean" ? { driveRealCart: o.driveRealCart } : {}),
        ...(typeof volume === "number" && Number.isFinite(volume)
          ? { expansionVolume: Math.min(200, Math.max(0, Math.round(volume))) }
          : {}),
      };
    },
  },
};

/** The stub console: platform `nes`, found by the iNES magic in the first tier the fixture console's detector reads
 *  (16 bytes, so the registry's tiers stay the ones the fixture and the Game Boy make), its battery flags 6 bit 1. */
export const STUB_NES: ConsoleDescriptor = {
  id: "stubnes.nes",
  core: STUB_NES_CORE,
  nodeType: STUB_NES_NODE_TYPE,
  platforms: [{ id: "nes", label: "NES", extensions: [".nes"], realCartOptOut: "driveRealCart" }],
  detect: { prefixBytes: 16, rank: 0, run: (b) => (INES_MAGIC.every((v, i) => b[i] === v) ? "nes" : null) },
  hasBattery: (h) => h.length > 6 && (h[6] & 0x02) !== 0,
  configParams: ["expansionVolume"],
};

/** A ROM the stub classifies: an iNES header (one 16 KiB PRG bank; flags 6 bit 1 with `battery`) and a zeroed bank. */
export function stubNesRom({ battery = false }: { battery?: boolean } = {}): Uint8Array {
  const b = new Uint8Array(0x10 + 0x4000);
  b.set(INES_MAGIC, 0);
  b[4] = 1;
  if (battery) b[6] = 0x02;
  return b;
}

commitContributions([
  ...APP_BUILDERS.consoles!(STUB_NES_CORE, { consoles: [STUB_NES] }),
  ...APP_BUILDERS.app!(STUB_NES_CORE, definePackage({ roles: [STUB_NES_ROLE] })),
]);
