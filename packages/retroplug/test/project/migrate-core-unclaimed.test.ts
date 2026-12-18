// The v1 to v2 step on a platform no console of the build claims. A v1 file stored no `core`, so the step backfills the
// one the v1 writer implied; this file imports no stub console, so nothing registers `nes` or `gba` here (the state of
// a build whose NES and GBA console is a pack not yet installed). Each such system must survive as a placeholder that
// keeps the backfilled core and its platform, so installing the pack brings it back, and a save does not lose it.
import { test, expect } from "@retroplug/testing";
import { parseConfig, serializeConfig, buildConfig, K_PROJECT } from "../../src/projectConfig";
import type { SystemEntry } from "../../src/systemsList";

const identity = (p: string) => p;

/** A v1 file: a Game Boy system, a NES system and a GBA system, none storing a core. */
const V1_FILE = JSON.stringify({
  schemaVersion: "1", // pre-core
  settings: {},
  systems: [
    { platform: "gb", romPath: "/a.gb" },
    { platform: "nes", romPath: "/b.nes" },
    { platform: "gba", romPath: "/c.gba" },
  ],
});

test("v1→v2: a system whose console no package registers is kept as a placeholder, with its core backfilled", () => {
  const cfg = parseConfig(V1_FILE);
  expect(cfg.systems.map((s) => [s.platform, s.core])).toEqual([["gb", "sameboy"]]);
  const placeholders = cfg.placeholders ?? [];
  // The v1 writer's core for each, from the step's frozen table: the NES and the GBA both ran on mesen.
  expect(placeholders.map((p) => [p.index, p.raw.platform, p.raw.core, p.raw.romPath])).toEqual([
    [1, "nes", "mesen", "/b.nes"],
    [2, "gba", "mesen", "/c.gba"],
  ]);
  expect(placeholders.map((p) => p.needs.map((n) => [n.what, n.key]))).toEqual([
    [["platform", "nes"]],
    [["platform", "gba"]],
  ]);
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
    [2, "gba", "mesen", "/c.gba"],
  ]);
  expect(placeholders.map((p) => p.needs.map((n) => [n.what, n.key]))).toEqual([
    [["platform", "nes"]],
    [["platform", "gba"]],
  ]);
});
