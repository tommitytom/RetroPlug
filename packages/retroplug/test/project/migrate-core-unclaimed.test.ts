// @rp-test-product desktop
// The v1 to v2 step on a platform no console of the build claims. A v1 file stored no `core`, so the step backfills the
// one the v1 writer implied; this file imports no stub console, so nothing registers `nes` here (the state of a build
// whose NES console is a pack not yet installed). The NES system must survive as a placeholder that keeps the
// backfilled core and its platform, so installing the pack brings it back, and a save does not lose it.
import { test, expect } from "@retroplug/testing";
import { parseConfig } from "../../src/projectConfig";

test("v1→v2: a system whose console no package registers is kept as a placeholder, with its core backfilled", () => {
  const raw = JSON.stringify({
    schemaVersion: "1", // pre-core
    settings: {},
    systems: [
      { platform: "gb", romPath: "/a.gb" },
      { platform: "nes", romPath: "/b.nes" },
    ],
  });
  const cfg = parseConfig(raw);
  expect(cfg.systems.map((s) => [s.platform, s.core])).toEqual([["gb", "sameboy"]]);
  const placeholders = cfg.placeholders ?? [];
  expect(placeholders.map((p) => p.index)).toEqual([1]);
  expect(placeholders[0]?.raw.platform).toBe("nes");
  expect(placeholders[0]?.raw.core).toBe("mesen"); // the v1 writer's NES core, from the step's frozen table
  expect(placeholders[0]?.raw.romPath).toBe("/b.nes");
  expect(placeholders[0]?.needs.map((n) => [n.what, n.key])).toEqual([["platform", "nes"]]);
});
