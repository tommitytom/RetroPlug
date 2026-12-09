// The carts' half of a role's host latency (controller/sync-latency.test.ts holds the shell's): risa's and smsggdj's
// sync roles declare no latency hook, since neither locks its playback to the host's clock at a fixed distance. The
// kinds as sync-latency.test.ts checked them before 81f58bc96. A cart file: it leaves with its carts.
import "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import { buildAppRegistry } from "../../src/appHost";

const registry = buildAppRegistry();
const latencyOf = (kind: string, config: Record<string, unknown>): number | undefined =>
  registry.roleType(kind)?.hostLatencyMs?.(config);

test("a cart's sync role that adds no latency declares no hook", () => {
  // risa's and smsggdj's sync roles: no host-locked playback, so nothing to compensate.
  for (const kind of ["risa-sync", "sms-sync"]) {
    expect(registry.roleType(kind) !== undefined, `${kind} is registered`).toBe(true);
    expect(latencyOf(kind, { mode: "midiSync" })).toBe(undefined);
  }
});
