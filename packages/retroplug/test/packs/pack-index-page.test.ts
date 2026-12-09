import { test, expect } from "@retroplug/testing";
import { API_LEVEL } from "../../src/generated/apiLevel";
import type { IndexEntry, IndexVersion, PackIndex } from "../../src/packs/index/indexFormat";
import type { PackListing, PackRow } from "../../src/packs/packListing";
import {
  ageText,
  indexPage,
  percentOf,
  progressText,
  type IndexState,
} from "../../src/packs/packIndexPage";

const P = "linux-x64";
const NOW = 1_000_000_000_000;

const ver = (version: string, apiLevel = API_LEVEL, platforms: string[] = [P]): IndexVersion => ({
  version,
  apiLevel,
  archives: Object.fromEntries(
    platforms.map((p) => [p, { url: `https://example.test/${version}-${p}`, sha256: "0".repeat(64), size: 10 }]),
  ),
  provides: { platforms: [] },
  requires: { platforms: [], packs: [] },
  romRules: [],
});

const entry = (id: string, versions: IndexVersion[], over: Partial<IndexEntry> = {}): IndexEntry => ({
  id,
  name: id,
  description: `${id} description`,
  license: "MIT",
  source: "https://example.test/src",
  versions,
  ...over,
});

const index = (...packs: IndexEntry[]): PackIndex => ({ schema: 1, sequence: 1, packs });
const listing = (...rows: PackRow[]): PackListing => ({ rows });
const row = (id: string, over: Partial<PackRow> = {}): PackRow => ({
  id,
  version: "1.0.0",
  origin: "installed",
  status: "loaded",
  ...over,
});

const st = (over: Partial<IndexState> = {}): IndexState => ({ checking: false, ...over });

test("no index and no refusal reads not checked yet, with nothing available", () => {
  const p = indexPage(st(), listing(), P, NOW);
  expect(p.state).toBe("Index: not checked yet");
  expect(p.available).toEqual([]);
  expect(p.updates.size).toBe(0);
  expect(p.busy).toBe(false);
});

test("checking reads checking and is busy", () => {
  const p = indexPage(st({ checking: true }), listing(), P, NOW);
  expect(p.state).toBe("Index: checking...");
  expect(p.busy).toBe(true);
});

test("the state text's precedence: checking, then refusal, then the index, with an index held", () => {
  const held = { index: index(entry("a", [ver("1.0.0")])), at: NOW - 5 * 60_000 };
  expect(indexPage(st({ ...held, checking: true }), listing(), P, NOW).state).toBe("Index: checking...");
  expect(indexPage(st({ ...held, refusal: "no key" }), listing(), P, NOW).state).toBe("Index: no key");
  expect(indexPage(st({ ...held, checking: true, refusal: "no key" }), listing(), P, NOW).state).toBe(
    "Index: checking...",
  );
});

test("a refusal is the state text, control characters stripped", () => {
  const p = indexPage(st({ refusal: "no key\u001b[31m" }), listing(), P, NOW);
  expect(p.state).toBe("Index: no key [31m");
});

test("an index fetched 5 minutes ago, with and without offline", () => {
  const s = st({ index: index(entry("a", [ver("1.0.0")])), at: NOW - 5 * 60_000 });
  expect(indexPage(s, listing(), P, NOW).state).toBe("Index: checked 5 minutes ago");
  const o = indexPage({ ...s, offline: "network down" }, listing(), P, NOW);
  expect(o.state).toBe("Index: checked 5 minutes ago (offline: network down)");
});

test("an index without a time reads as just checked", () => {
  const p = indexPage(st({ index: index() }), listing(), P, NOW);
  expect(p.state).toBe("Index: checked less than a minute ago");
});

test("an available row's details end with the chosen version's ROM lines", () => {
  const roms = [{ name: "Cart", license: "MIT" }, { name: "Cart (battery)", license: "GPL-3.0" }];
  const e = entry("a", [ver("1.0.0"), { ...ver("1.2.0"), roms }], { name: "Alpha" });
  const p = indexPage(st({ index: index(e), at: NOW }), listing(), P, NOW);
  expect(p.available[0].details).toEqual([
    "a description", "License: MIT", "Source: https://example.test/src", "ROM: Cart (MIT)",
    "ROM: Cart (battery) (GPL-3.0)",
  ]);
});

test("an available row has its label, details and version", () => {
  const e = entry("a", [ver("1.0.0"), ver("1.2.0")], { name: "Alpha" });
  const p = indexPage(st({ index: index(e), at: NOW }), listing(), P, NOW);
  expect(p.available).toEqual([
    {
      id: "a",
      label: "Alpha 1.2.0",
      details: ["a description", "License: MIT", "Source: https://example.test/src"],
      version: "1.2.0",
    },
  ]);
});

test("an installed, development or loaded id is not available", () => {
  const i = index(
    entry("a", [ver("1.0.0")]),
    entry("b", [ver("1.0.0")]),
    entry("c", [ver("1.0.0")]),
    entry("d", [ver("1.0.0")]),
  );
  const l = listing(
    row("a"),
    row("b", { origin: "development", installed: undefined }),
    row("c", { status: "not loaded" }),
  );
  const p = indexPage(st({ index: i, at: NOW }), l, P, NOW);
  expect(p.available.map((r) => r.id)).toEqual(["d"]);
});

test("a pack no version fits has a reason, no version and its bare name", () => {
  const e = entry("a", [ver("1.0.0", API_LEVEL + 1)], { name: "Alpha" });
  const p = indexPage(st({ index: index(e), at: NOW }), listing(), P, NOW);
  const r = p.available[0]!;
  expect(r.label).toBe("Alpha");
  expect(r.version === undefined).toBe(true);
  expect((r.reason ?? "").includes("API level")).toBe(true);
});

test("an empty platform gives a reason", () => {
  const p = indexPage(st({ index: index(entry("a", [ver("1.0.0")])), at: NOW }), listing(), "", NOW);
  expect(p.available[0]!.version === undefined).toBe(true);
  expect(p.available[0]!.reason).toBe("this platform has no pack archives");
});

test("an empty index has nothing available", () => {
  const p = indexPage(st({ index: index(), at: NOW }), listing(), P, NOW);
  expect(p.available).toEqual([]);
});

test("names, descriptions and details pass through plain", () => {
  const e = entry("a", [ver("1.0.0")], {
    name: "Al\u001bpha",
    description: "d\u0007esc",
    license: "M\u0000IT",
    source: "s\u007frc",
  });
  const r = indexPage(st({ index: index(e), at: NOW }), listing(), P, NOW).available[0]!;
  expect(r.label).toBe("Al pha 1.0.0");
  expect(r.details).toEqual(["d esc", "License: M IT", "Source: s rc"]);
});

test("updates are the newer fitting versions of installed packs", () => {
  const i = index(entry("a", [ver("1.0.0"), ver("2.0.0")]), entry("b", [ver("1.0.0")]));
  const l = listing(row("a"), row("b"));
  const p = indexPage(st({ index: i, at: NOW }), l, P, NOW);
  expect([...p.updates]).toEqual([["a", "2.0.0"]]);
});

test("a pending version counts, and a row marked for removal is left out", () => {
  const i = index(entry("a", [ver("2.0.0")]), entry("b", [ver("2.0.0")]));
  const l = listing(row("a", { pending: "2.0.0" }), row("b", { remove: true }));
  const p = indexPage(st({ index: i, at: NOW }), l, P, NOW);
  expect(p.updates.size).toBe(0);
});

test("a development-only row is offered no update", () => {
  const i = index(entry("a", [ver("2.0.0")]), entry("b", [ver("2.0.0")]));
  const l = listing(
    row("a", { origin: "development", installed: "1.0.0", overridesInstalled: true }),
    row("b", { origin: "development" }),
  );
  const p = indexPage(st({ index: i, at: NOW }), l, P, NOW);
  expect(p.updates.size).toBe(0);
});

test("a download in flight sets percent on its row and busy", () => {
  const i = index(entry("a", [ver("1.0.0")]), entry("b", [ver("1.0.0")]));
  const download = { ids: ["a"], id: "a", name: "a", version: "1.0.0", percent: 42, member: 1, of: 1 };
  const p = indexPage(st({ index: i, at: NOW, download }), listing(), P, NOW);
  expect(p.busy).toBe(true);
  expect(p.available.find((r) => r.id === "a")!.percent).toBe(42);
  expect(p.available.find((r) => r.id === "b")!.percent === undefined).toBe(true);
});

test("ageText boundaries", () => {
  const m = 60_000;
  const h = 60 * m;
  const d = 24 * h;
  expect(ageText(0)).toBe("less than a minute");
  expect(ageText(59_000)).toBe("less than a minute");
  expect(ageText(60_000)).toBe("1 minute");
  expect(ageText(2 * m)).toBe("2 minutes");
  expect(ageText(59 * m)).toBe("59 minutes");
  expect(ageText(60 * m)).toBe("1 hour");
  expect(ageText(2 * h)).toBe("2 hours");
  expect(ageText(23 * h)).toBe("23 hours");
  expect(ageText(24 * h)).toBe("1 day");
  expect(ageText(3 * d)).toBe("3 days");
});

test("a negative age reads less than a minute", () => {
  expect(ageText(-5 * 60_000)).toBe("less than a minute");
  const p = indexPage(st({ index: index(), at: NOW + 3_600_000 }), listing(), P, NOW);
  expect(p.state).toBe("Index: checked less than a minute ago");
});

const dl = (percent: number, member = 1, of = 1) => ({
  ids: ["a", "b"].slice(0, of),
  id: "a",
  name: "Pack A",
  version: "1.0.0",
  percent,
  member,
  of,
});

test("progress text: the name and a percent, then Installing at 100", () => {
  expect(progressText(dl(0))).toBe("Downloading Pack A 0%");
  expect(progressText(dl(42))).toBe("Downloading Pack A 42%");
  expect(progressText(dl(99))).toBe("Downloading Pack A 99%");
  expect(progressText(dl(100))).toBe("Installing...");
});

test("progress text of a set names the member and its place", () => {
  expect(progressText(dl(42, 1, 2))).toBe("Downloading Pack A (1 of 2) 42%");
  expect(progressText(dl(100, 2, 2))).toBe("Installing...");
});

test("the asked pack's row shows its provider's progress", () => {
  const i = index(entry("asked", [ver("1.0.0")]), entry("prov", [ver("1.0.0")]), entry("other", [ver("1.0.0")]));
  const download = { ...dl(42, 1, 2), ids: ["prov", "asked"], id: "prov" };
  const p = indexPage(st({ index: i, at: NOW, download }), listing(), P, NOW);
  expect(p.available.find((r) => r.id === "asked")!.percent).toBe(42);
  expect(p.available.find((r) => r.id === "prov")!.percent).toBe(42);
  expect(p.available.find((r) => r.id === "other")!.percent === undefined).toBe(true);
});

test("percentOf rounds down, clamps and guards a zero size", () => {
  expect(percentOf(0, 0)).toBe(0);
  expect(percentOf(5, 0)).toBe(0);
  expect(percentOf(1, 3)).toBe(33);
  expect(percentOf(3, 3)).toBe(100);
  expect(percentOf(9, 3)).toBe(100);
  expect(percentOf(-1, 3)).toBe(0);
});
