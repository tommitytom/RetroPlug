// The DAW lanes beside a role with no node: BlipToaster's chip table stays claimed beside the N8's MIDI node. This was
// the last case of placed-roles.test.ts, which now rides LSDj, mGB and trackfix; the table is BlipToaster's own, so
// the case stays with the cart.
import "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import { MidiRouting } from "@retroplug/core/midiRouting";
import type { RoleInstance } from "@retroplug/core/systemRoles";
import { projectParameterMap } from "../../src/parameterMap";
import { buildAppRegistry } from "../../src/appHost";

test("a role with no node keeps its DAW lane table beside a placed node of another kind", () => {
  const registry = buildAppRegistry();
  const lanes = (roles: readonly RoleInstance[]) =>
    projectParameterMap([{ roles: [...roles] }], MidiRouting.SendToAll, registry);
  // (BlipToaster's chip beside the N8's MIDI)
  const blip = lanes([
    { kind: "mesen", config: {} }, { kind: "nes-n8-midi", config: {} }, { kind: "bliptoaster", config: {} },
  ]);
  const blipTable = registry.roleType("bliptoaster")!.parameters!({});
  expect(blipTable.length).toBeGreaterThan(0);
  expect(blip.length).toBe(blipTable.length);
});
