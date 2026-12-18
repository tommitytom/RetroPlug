// The speed knobs (docs/handheld-perf-design.md section 3): a console names which of its setting fields are speed knobs
// and what their `auto` resolves to on each side, and the graph build resolves it per host.
import { test, expect } from "@retroplug/testing";
import type { ConsoleDescriptor, SpeedKnob } from "@retroplug/core/consoles";

test("a console descriptor may name speed knobs, each with its exact and its perf value", () => {
  const knob: SpeedKnob = { exact: "exact", perf: "fast", exactWhenLinked: true };
  const declared: Pick<ConsoleDescriptor, "speedKnobs"> = { speedKnobs: { pace: knob } };
  expect(declared.speedKnobs?.pace).toEqual({ exact: "exact", perf: "fast", exactWhenLinked: true });
});
