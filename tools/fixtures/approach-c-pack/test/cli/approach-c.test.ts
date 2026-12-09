// The fixture's app half, run on the SDK's CLI: its kit format is registered under its id, and its compile runs the
// host's kit jobs (a contract) over a runner whose job rejects, settling the slot with the runner's own message.
import { test, expect } from "retroplug-cli";

test("the kit format compiles through the host's kit jobs", async () => {
  const app = await import("pack:approach-c/app");
  const format = app.APPROACH_C_KIT_FORMAT;
  expect(format.id, "the format's id").toBe("approach-c");
  const runner = { offlineRun: () => Promise.reject(new Error("no runner here")) };
  const result = await format.compile(runner, { samples: [{ path: "x.wav", name: "x", effects: [] }] });
  expect((result.errors[0] ?? "").includes("no runner here"), "the slot settled with the runner's reason").toBe(true);
  expect(app.blockTile().length, "the bundled font encoder ran").toBe(16);
});
