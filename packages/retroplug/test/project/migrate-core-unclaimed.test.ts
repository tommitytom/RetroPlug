// @rp-test-product desktop
// The v1 to v2 step on a platform no console of the build claims. A v1 file stored no `core`, so the step backfills the
// one the v1 writer implied; this file imports no stub console, so nothing registers `nes` here (the state of a build
// whose NES console is a pack not yet installed). The NES system must survive as a placeholder that keeps the
// backfilled core and its platform, so installing the pack brings it back, and a save does not lose it.
import { test, expect } from "@retroplug/testing";
import { parseConfig, serializeConfig, buildConfig, K_PROJECT } from "../../src/projectConfig";
import type { SystemEntry } from "../../src/systemsList";

const identity = (p: string) => p;

/** A v1 file: a Game Boy system and a NES system, neither storing a core. */
const V1_FILE = JSON.stringify({
  schemaVersion: "1", // pre-core
  settings: {},
  systems: [
    { platform: "gb", romPath: "/a.gb" },
    { platform: "nes", romPath: "/b.nes" },
  ],
});

test("v1→v2: a system whose console no package registers is kept as a placeholder, with its core backfilled", () => {
  const cfg = parseConfig(V1_FILE);
  expect(cfg.systems.map((s) => [s.platform, s.core])).toEqual([["gb", "sameboy"]]);
  const placeholders = cfg.placeholders ?? [];
  expect(placeholders.map((p) => p.index)).toEqual([1]);
  expect(placeholders[0]?.raw.platform).toBe("nes");
  expect(placeholders[0]?.raw.core).toBe("mesen"); // the v1 writer's NES core, from the step's frozen table
  expect(placeholders[0]?.raw.romPath).toBe("/b.nes");
  expect(placeholders[0]?.needs.map((n) => [n.what, n.key])).toEqual([["platform", "nes"]]);
});

test("an unclaimed v1 system survives a save: the saved file reloads it as the same placeholder", () => {
  const cfg = parseConfig(V1_FILE);
  // The save path's own shape (ProjectStore.save): the live systems, and each placeholder's raw JSON at its slot.
  const live = cfg.systems.map((s, id) => ({ ...s, id }) as unknown as SystemEntry);
  const held = (cfg.placeholders ?? []).map((p) => ({ slot: p.index, raw: p.raw }));
  const saved = serializeConfig(buildConfig(cfg.settings, live, "", held), "", identity);

  const back = parseConfig(saved);
  expect(back.schemaVersion).toBe(String(K_PROJECT)); // stamped current, so the reload runs no migration
  expect(back.systems.map((s) => [s.platform, s.core, s.romPath])).toEqual([["gb", "sameboy", "/a.gb"]]);
  const placeholders = back.placeholders ?? [];
  expect(placeholders.map((p) => [p.index, p.raw.platform, p.raw.core, p.raw.romPath])).toEqual([
    [1, "nes", "mesen", "/b.nes"],
  ]);
  expect(placeholders[0]?.needs.map((n) => [n.what, n.key])).toEqual([["platform", "nes"]]);
});
