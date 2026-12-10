// The carts' half of a role's host latency (controller/sync-latency.test.ts holds the shell's): risa's sync role
// declares no latency hook, since it does not lock its playback to the host's clock at a fixed distance. The kind as
// sync-latency.test.ts checked it before 81f58bc96. A cart file: it leaves with its cart.
import "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import { buildAppRegistry } from "../../src/appHost";

const registry = buildAppRegistry();
const latencyOf = (kind: string, config: Record<string, unknown>): number | undefined =>
  registry.roleType(kind)?.hostLatencyMs?.(config);

test("a cart's sync role that adds no latency declares no hook", () => {
  // risa's sync role: no host-locked playback, so nothing to compensate.
  for (const kind of ["risa-sync"]) {
    expect(registry.roleType(kind) !== undefined, `${kind} is registered`).toBe(true);
    expect(latencyOf(kind, { mode: "midiSync" })).toBe(undefined);
  }
});
