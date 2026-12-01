// The live load (docs/downloadable-packs-m3-design.md section 7): one development pack folder loaded now. Native loads
// it into the process's table (__rp_packLoadNow) and answers; on a load this module set's loader runs again with the
// builders it has loaded with, which loads only the new pack's halves; either way the status listeners hear of it.
import { test, expect } from "@retroplug/testing";
import { catchUpPacks, loadPackNow, withoutUiHalves } from "../../src/packs/loadPackNow";
import { APP_BUILDERS, loadedBuilders, loadPacks, packStatus } from "../../src/packs/loadPacks";
import { subscribePackStatus } from "../../src/packs/refusals";
import type { PackHost, PackInfo } from "../../src/packs/packHost";

const g = globalThis as Record<string, unknown>;

test("a host with no live load answers so, and tells nobody", async () => {
  let told = 0;
  const off = subscribePackStatus(() => told++);
  expect(await loadPackNow("/packs/x/1.0.0")).toEqual({ refused: "this host loads no pack live" });
  expect(told).toBe(0);
  off();
});

test("a refused live load answers the refusal and tells the status listeners", async () => {
  g.__rp_packLoadNow = (dir: string) => JSON.stringify({ refused: `pack x is refused: nothing at ${dir}` });
  let told = 0;
  const off = subscribePackStatus(() => told++);
  expect(await loadPackNow("/packs/x/1.0.0")).toEqual({ refused: "pack x is refused: nothing at /packs/x/1.0.0" });
  expect(told).toBe(1);
  off();
  delete g.__rp_packLoadNow;
});

/** A pack whose only half is `protocol`, a data half: the loader commits it without importing anything. */
const dataPack = (id: string): PackInfo => ({
  id,
  version: "1.0.0",
  halves: ["protocol"],
  provides: { platforms: [], nodeTypes: [], roles: [] },
  requires: { packs: [], platforms: [] },
  protocol: { nodes: [], roles: {}, descriptors: {} },
});
const hostOf = (...packs: PackInfo[]): PackHost => ({
  list: () => packs,
  importHalf: async () => ({}),
  refuse: () => {},
});

test("a live load retries a pack TS refused, with the builder sets this module set has loaded with", async () => {
  const empty = hostOf();
  expect(loadedBuilders()).toBe(undefined);
  const ui = { ui: () => [] };
  await loadPacks(empty, APP_BUILDERS);
  await loadPacks(empty, ui);
  const union = loadedBuilders()!;
  expect(Object.keys(union).sort()).toEqual([...Object.keys(APP_BUILDERS), "ui"].sort());

  // TS refuses the pack at launch; a later builder set replaces the protocol builder in the union.
  const pack = dataPack("lpn-a");
  await loadPacks(hostOf(pack), {
    protocol: () => {
      throw new Error("a launch refusal");
    },
  });
  expect(packStatus().refused["lpn-a"]).toBe("a launch refusal");
  let seen = 0;
  await loadPacks(empty, { protocol: () => (seen++, []) });

  g.__rp_packLoadNow = () => JSON.stringify({ loaded: "lpn-a" });
  g.__rp_packList = () => JSON.stringify([pack]);
  let told = 0;
  const off = subscribePackStatus(() => told++);
  expect(await loadPackNow("/packs/lpn-a/1.0.0")).toEqual({ loaded: "lpn-a" });
  // The spy ran: the union's builders were used and the old refusal was forgotten. The commit schedules the
  // re-resolve, so the status listeners were not told a second time.
  expect(seen).toBe(1);
  expect(packStatus().loaded["lpn-a"]).toEqual(["protocol"]);
  expect(packStatus().refused["lpn-a"]).toBe(undefined);
  expect(told).toBe(0);
  off();
  delete g.__rp_packLoadNow;
  delete g.__rp_packList;
});

test("a pack the host loaded that this module set refuses answers the refusal", async () => {
  g.__rp_packLoadNow = () => JSON.stringify({ loaded: "lpn-b" });
  g.__rp_packList = () => JSON.stringify([dataPack("lpn-b")]);
  let told = 0;
  const off = subscribePackStatus(() => told++);
  const answer = await loadPackNow("/packs/lpn-b/1.0.0", {
    protocol: () => {
      throw new Error("its protocol half is not right");
    },
  });
  expect(answer).toEqual({ refused: "its protocol half is not right" });
  expect(told).toBe(1);
  off();
  delete g.__rp_packLoadNow;
  delete g.__rp_packList;
});

test("a catch-up loads what this module set has not, and moves the status only when nothing committed", async () => {
  const pack = dataPack("cu-a");
  g.__rp_packList = () => JSON.stringify([pack]);
  let told = 0;
  const off = subscribePackStatus(() => told++);
  let built = 0;
  await catchUpPacks({ protocol: () => (built++, []) });
  expect(built).toBe(1);
  expect(packStatus().loaded["cu-a"]).toEqual(["protocol"]);
  expect(told).toBe(0); // the commit schedules the re-resolve itself
  // Nothing new: the table moved for another reason (a refusal), so the status listeners hear of it.
  await catchUpPacks({ protocol: () => (built++, []) });
  expect(built).toBe(1);
  expect(told).toBe(1);
  off();
  delete g.__rp_packList;
});

test("a catch-up leaves a pack this module set refused alone", async () => {
  const pack = dataPack("cu-b");
  g.__rp_packList = () => JSON.stringify([pack]);
  await catchUpPacks({
    protocol: () => {
      throw new Error("refused here");
    },
  });
  expect(packStatus().refused["cu-b"]).toBe("refused here");
  let built = 0;
  await catchUpPacks({ protocol: () => (built++, []) });
  expect(built).toBe(0);
  expect(packStatus().refused["cu-b"]).toBe("refused here");
  delete g.__rp_packList;
});

test("withoutUiHalves drops the ui and views builders and keeps the rest", () => {
  const protocol = () => [];
  const kept = withoutUiHalves({ protocol, ui: () => [], views: () => [] });
  expect(Object.keys(kept)).toEqual(["protocol"]);
  expect(kept.protocol === protocol).toBe(true);
});

test("a catch-up with the ui halves dropped runs no ui builder for a pack whose only half is ui", async () => {
  const pack: PackInfo = { ...dataPack("cu-c"), halves: ["ui"] };
  g.__rp_packList = () => JSON.stringify([pack]);
  let built = 0;
  await catchUpPacks(withoutUiHalves({ ui: () => (built++, []) }));
  expect(built).toBe(0);
  expect(packStatus().loaded["cu-c"]).toBe(undefined);
  expect(packStatus().refused["cu-c"]).toBe(undefined);
  delete g.__rp_packList;
});

test("a catch-up tells the status listeners of a pack refused beside one that committed", async () => {
  const good = dataPack("cu-d");
  const bad = dataPack("cu-e");
  g.__rp_packList = () => JSON.stringify([good, bad]);
  let told = 0;
  const off = subscribePackStatus(() => told++);
  await catchUpPacks({
    protocol: (pkg) => {
      if (pkg === "cu-e") throw new Error("refused beside");
      return [];
    },
  });
  expect(packStatus().loaded["cu-d"]).toEqual(["protocol"]);
  expect(packStatus().refused["cu-e"]).toBe("refused beside");
  expect(told).toBe(1);
  off();
  delete g.__rp_packList;
});
