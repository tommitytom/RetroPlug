// Installing and removing a pack from TS (docs/downloadable-packs-m4a-design.md section 3): the native hook installs
// and, for a pack taking effect now, loads natively; this module set's loader then loads its halves, as a live load
// does.
import { test, expect } from "@retroplug/testing";
import { installPack, keepPack, removePack } from "../../src/packs/installPack";
import { packStatus } from "../../src/packs/loadPacks";
import { packStatusRevision, subscribePackStatus } from "../../src/packs/refusals";
import type { PackInfo } from "../../src/packs/packHost";

const g = globalThis as Record<string, unknown>;

const dataPack = (id: string): PackInfo => ({
  id,
  version: "1.0.0",
  halves: ["protocol"],
  provides: { platforms: [], nodeTypes: [], roles: [] },
  requires: { packs: [], platforms: [] },
  protocol: { nodes: [], roles: {}, descriptors: {} },
});

test("a host with no installer answers so", async () => {
  expect(await installPack("/tmp/x.rppack")).toEqual({ refused: "this host installs no pack" });
  expect(removePack("x")).toEqual({ refused: "this host removes no pack" });
});

test("a refused archive answers the refusal", async () => {
  g.__rp_packInstall = () => JSON.stringify({ refused: "x.rppack has no pack.json at its root" });
  expect(await installPack("/tmp/x.rppack")).toEqual({ refused: "x.rppack has no pack.json at its root" });
  delete g.__rp_packInstall;
});

test("an install over a loaded pack waits for the next launch, and the status listeners hear of it", async () => {
  const native = { id: "ip-a", version: "1.0.1", dir: "/p/ip-a/1.0.1", takesEffect: "restart", loadedVersion: "1.0.0" };
  g.__rp_packInstall = () => JSON.stringify(native);
  let told = 0;
  const off = subscribePackStatus(() => told++);
  expect(await installPack("/tmp/ip-a.rppack")).toEqual(native);
  expect(told).toBe(1);
  off();
  delete g.__rp_packInstall;
});

test("an install taking effect now loads the pack's halves in this module set", async () => {
  g.__rp_packInstall = () =>
    JSON.stringify({
      id: "ip-b", version: "1.0.0", dir: "/p/ip-b/1.0.0", takesEffect: "now", load: { loaded: "ip-b" },
    });
  g.__rp_packList = () => JSON.stringify([dataPack("ip-b")]);
  const answer = await installPack("/tmp/ip-b.rppack", { protocol: () => [] });
  expect(answer).toEqual({
    id: "ip-b", version: "1.0.0", dir: "/p/ip-b/1.0.0", takesEffect: "now", load: { loaded: "ip-b" },
  });
  expect(packStatus().loaded["ip-b"]).toEqual(["protocol"]);
  delete g.__rp_packInstall;
  delete g.__rp_packList;
});

test("an install whose native load is refused stays installed and answers the load's refusal", async () => {
  g.__rp_packInstall = () =>
    JSON.stringify({ id: "ip-c", version: "1.0.0", dir: "/p/ip-c/1.0.0", takesEffect: "now",
      load: { refused: "pack ip-c has no library for linux-x64" } });
  let told = 0;
  const off = subscribePackStatus(() => told++);
  const answer = await installPack("/tmp/ip-c.rppack");
  expect(answer).toEqual({ id: "ip-c", version: "1.0.0", dir: "/p/ip-c/1.0.0", takesEffect: "now",
    load: { refused: "pack ip-c has no library for linux-x64" } });
  expect(told).toBe(1);
  off();
  delete g.__rp_packInstall;
});

test("a remove answers the hook's answer and tells the status listeners", () => {
  g.__rp_packRemove = (id: string) => JSON.stringify({ removed: id });
  let told = 0;
  const off = subscribePackStatus(() => told++);
  expect(removePack("ip-a")).toEqual({ removed: "ip-a" });
  expect(told).toBe(1);
  g.__rp_packRemove = () => JSON.stringify({ refused: "pack zz is not installed" });
  expect(removePack("zz")).toEqual({ refused: "pack zz is not installed" });
  expect(told).toBe(1);
  off();
  delete g.__rp_packRemove;
});

test("an install hook that throws or answers non-JSON is a refusal, not a rejection", async () => {
  const refusedWith = (answer: unknown, prefix: string): void => {
    const text = (answer as { refused?: string }).refused ?? "";
    expect(text.startsWith(prefix)).toBe(true);
  };
  g.__rp_packInstall = () => {
    throw new Error("disk full");
  };
  refusedWith(await installPack("/tmp/x.rppack"), "the host's install failed: ");
  g.__rp_packInstall = () => "not json";
  refusedWith(await installPack("/tmp/x.rppack"), "the host's install failed: ");
  delete g.__rp_packInstall;
});

test("a remove hook that throws or answers non-JSON is a refusal", () => {
  const refusedWith = (answer: unknown, prefix: string): void => {
    const text = (answer as { refused?: string }).refused ?? "";
    expect(text.startsWith(prefix)).toBe(true);
  };
  g.__rp_packRemove = () => {
    throw new Error("locked");
  };
  refusedWith(removePack("x"), "the host's remove failed: ");
  g.__rp_packRemove = () => "not json";
  refusedWith(removePack("x"), "the host's remove failed: ");
  delete g.__rp_packRemove;
});

test("a keep answers the hook's answer, tells the status listeners and moves the revision", () => {
  expect(keepPack("x")).toEqual({ refused: "this host keeps no pack" });
  g.__rp_packKeep = (id: string) => JSON.stringify({ kept: id });
  let told = 0;
  const off = subscribePackStatus(() => told++);
  const before = packStatusRevision();
  expect(keepPack("ip-a")).toEqual({ kept: "ip-a" });
  expect(told).toBe(1);
  expect(packStatusRevision()).toBe(before + 1);
  g.__rp_packKeep = () => JSON.stringify({ refused: "pack zz is not marked for removal" });
  expect(keepPack("zz")).toEqual({ refused: "pack zz is not marked for removal" });
  expect(told).toBe(1);
  expect(packStatusRevision()).toBe(before + 1);
  g.__rp_packKeep = () => "not json";
  expect((keepPack("x") as { refused: string }).refused.startsWith("the host's keep failed: ")).toBe(true);
  g.__rp_packKeep = () => {
    throw new Error("locked");
  };
  expect((keepPack("x") as { refused: string }).refused.startsWith("the host's keep failed: ")).toBe(true);
  off();
  delete g.__rp_packKeep;
});

test("an index's expectation reaches the hook as its id and version, and none as one argument", async () => {
  const seen: unknown[][] = [];
  g.__rp_packInstall = (...args: unknown[]) => {
    seen.push(args);
    return JSON.stringify({ refused: "stub" });
  };
  await installPack("/tmp/x.rppack", undefined, { id: "tsfix", version: "1.0.1" });
  await installPack("/tmp/x.rppack");
  delete g.__rp_packInstall;
  expect(seen).toEqual([["/tmp/x.rppack", "tsfix", "1.0.1"], ["/tmp/x.rppack"]]);
});
