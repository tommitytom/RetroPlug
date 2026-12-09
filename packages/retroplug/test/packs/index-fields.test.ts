import { test, expect } from "@retroplug/testing";
import { API_LEVEL } from "../../src/generated/apiLevel";
import { parseVerifiedIndex } from "../../src/packs/index/indexFormat";

const SHA = "a".repeat(64);
const version = (v: string, over: Record<string, unknown> = {}) => ({
  version: v,
  apiLevel: API_LEVEL,
  archives: { "linux-x64": { url: "https://example.org/a.rppack", sha256: SHA, size: 10 } },
  ...over,
});
const pack = (id: string, versions: unknown[]) => ({
  id,
  name: "n",
  description: "d",
  license: "MIT",
  source: "https://github.com/o/r",
  versions,
});

function read(packs: unknown[]) {
  const bytes = new TextEncoder().encode(JSON.stringify({ schema: 1, sequence: 1, packs }));
  const r = parseVerifiedIndex(bytes, { allowLocal: false });
  if (!("index" in r)) throw new Error("refused: " + r.refused);
  return r.index;
}

test("a version with no new fields reads empty provides, requires and romRules", () => {
  const v = read([pack("a", [version("1.0.0")])]).packs[0].versions[0];
  expect(v.provides).toEqual({ platforms: [] });
  expect(v.requires).toEqual({ platforms: [], packs: [] });
  expect(v.romRules).toEqual([]);
});

test("a version with all three reads them back", () => {
  const rule = { platform: "fixture", extensions: [".rpfix"] };
  const v = read([
    pack("a", [
      version("1.0.0", {
        provides: { platforms: ["fixture"] },
        requires: { platforms: ["gb"], packs: ["lib"] },
        romRules: [rule],
      }),
    ]),
  ]).packs[0].versions[0];
  expect(v.provides).toEqual({ platforms: ["fixture"] });
  expect(v.requires).toEqual({ platforms: ["gb"], packs: ["lib"] });
  expect(v.romRules).toEqual([rule]);
});

test("a version's roms read as written, a bad entry is dropped, an unknown key is ignored", () => {
  const good = { name: "Cart", license: "MIT" };
  const v = read([
    pack("a", [
      version("1.0.0", { roms: [good, { name: "n".repeat(65), license: "MIT" }, { ...good, size: 3 }] }),
      version("1.1.0", { roms: "x" }),
      version("1.2.0"),
    ]),
  ]).packs[0].versions;
  expect(v.find((x) => x.version === "1.0.0")!.roms).toEqual([good, good]);
  expect(v.find((x) => x.version === "1.1.0")!.roms).toBe(undefined);
  expect(v.find((x) => x.version === "1.2.0")!.roms).toBe(undefined);
});

test("a malformed provides or requires drops that version only", () => {
  for (const bad of [
    { provides: "x" },
    { provides: { platforms: [1] } },
    { requires: { packs: ["Bad Id"] } },
    { requires: { platforms: "gb" } },
    { requires: { platforms: ["GB"] } },
    { provides: { platforms: ["a".repeat(33)] } },
  ]) {
    const e = read([pack("a", [version("1.0.0", bad), version("1.1.0")])]).packs[0];
    expect(e.versions.map((v) => v.version)).toEqual(["1.1.0"]);
  }
});

test("an entry left with no versions is dropped, and the rest of the index reads", () => {
  const index = read([pack("a", [version("1.0.0", { provides: "x" })]), pack("b", [version("1.0.0")])]);
  expect(index.packs.map((p) => p.id)).toEqual(["b"]);
});

test("a bad rule is dropped, and a console rule naming an unprovided platform too", () => {
  const good = { platform: "fixture", extensions: [".rpfix"] };
  const v = read([
    pack("a", [
      version("1.0.0", {
        provides: { platforms: ["fixture"] },
        romRules: [good, { extensions: "nope" }, { platform: "other", extensions: [".x"] }],
      }),
    ]),
  ]).packs[0].versions[0];
  expect(v.romRules).toEqual([good]);
});

test("an unknown member inside provides or requires is ignored", () => {
  const v = read([
    pack("a", [
      version("1.0.0", {
        provides: { platforms: [], nodeTypes: ["x"] },
        requires: { platforms: [], packs: [], future: 1 },
      }),
    ]),
  ]).packs[0].versions[0];
  expect(v.provides).toEqual({ platforms: [] });
  expect(v.requires).toEqual({ platforms: [], packs: [] });
});

test("a romRules that is not an array keeps the version with no rules", () => {
  const v = read([pack("a", [version("1.0.0", { romRules: "x" })])]).packs[0].versions[0];
  expect(v.romRules).toEqual([]);
});
