// The resolver over hand-built indexes.
import { test, expect } from "@retroplug/testing";
import { API_LEVEL } from "../../src/generated/apiLevel";
import type { IndexEntry, IndexVersion, PackIndex } from "../../src/packs/index/indexFormat";
import type { MissingPack } from "../../src/packs/needs";
import { memoryReader } from "../../src/packs/resolve/matchRom";
import type { RomRule } from "../../src/packs/resolve/romRules";
import { installSet, missingPackOffers, packsForRom, type ResolveContext } from "../../src/packs/resolve/resolve";

interface Fields {
  provides?: string[];
  platforms?: string[];
  packs?: string[];
  romRules?: RomRule[];
  apiLevel?: number;
}

function v(version: string, f: Fields = {}): IndexVersion {
  return {
    version,
    apiLevel: f.apiLevel ?? API_LEVEL,
    archives: { "linux-x64": { url: `https://example.test/${version}.rppack`, sha256: "0".repeat(64), size: 1 } },
    provides: { platforms: f.provides ?? [] },
    requires: { platforms: f.platforms ?? [], packs: f.packs ?? [] },
    romRules: f.romRules ?? [],
  };
}

const pack = (id: string, ...versions: IndexVersion[]): IndexEntry => ({
  id, name: id, description: "d", license: "MIT", source: "https://example.test/src", versions,
});
const idx = (...packs: IndexEntry[]): PackIndex => ({ schema: 1, sequence: 1, packs });
const ctx = (over: Partial<ResolveContext> = {}): ResolveContext => ({
  platform: "linux-x64", loadedPlatforms: new Set(["gb"]), installed: [], ...over,
});
const member = (id: string, version = "1.0.0") => ({
  id, name: id, version, license: "MIT", source: "https://example.test/src",
});

const base = idx(
  pack("console", v("1.0.0", { provides: ["fixture"] })),
  pack("cart", v("1.0.0", { platforms: ["fixture"] })),
);

test("installSet: providers first, then the asked pack", () => {
  expect(installSet(base, ctx(), "cart")).toEqual({ members: [member("console"), member("cart")] });
});

test("installSet: loaded platform and installed provider are skipped", () => {
  const loaded = ctx({ loadedPlatforms: new Set(["fixture"]) });
  expect(installSet(base, loaded, "cart")).toEqual({ members: [member("cart")] });
  expect(installSet(base, ctx({ installed: [{ id: "console", version: "1.0.0" }] }), "cart")).toEqual({
    members: [member("cart")],
  });
});

test("installSet: two levels", () => {
  const i = idx(
    pack("console", v("1.0.0", { provides: ["fixture"] })),
    pack("lib", v("1.0.0", { platforms: ["fixture"] })),
    pack("cart", v("1.0.0", { packs: ["lib"] })),
  );
  expect(installSet(i, ctx(), "cart")).toEqual({ members: [member("console"), member("lib"), member("cart")] });
});

test("installSet: a choice, and a provider picked", () => {
  const i = idx(
    pack("console2", v("1.0.0", { provides: ["fixture"] })),
    pack("console", v("1.0.0", { provides: ["fixture"] })),
    pack("cart", v("1.0.0", { platforms: ["fixture"] })),
  );
  expect(installSet(i, ctx(), "cart")).toEqual({ choice: { platform: "fixture", packs: ["console", "console2"] } });
  expect(installSet(i, ctx(), "cart", undefined, { providers: { fixture: "console2" } })).toEqual({
    members: [member("console2"), member("cart")],
  });
});

test("installSet: refusals", () => {
  const cycle = idx(pack("a", v("1.0.0", { packs: ["b"] })), pack("b", v("1.0.0", { packs: ["a"] })));
  expect(installSet(cycle, ctx(), "a")).toEqual({ refused: "a and b require each other" });
  expect(installSet(idx(pack("cart", v("1.0.0", { platforms: ["fixture"] }))), ctx(), "cart")).toEqual({
    refused: "cart needs a pack providing fixture, and the index has none",
  });
  const unfit = idx(
    pack("console", v("1.0.0", { provides: ["fixture"], apiLevel: API_LEVEL + 1 })),
    pack("cart", v("1.0.0", { platforms: ["fixture"] })),
  );
  const r = installSet(unfit, ctx(), "cart");
  const why = installSet(unfit, ctx(), "console");
  expect(r).toEqual(why);
  const several = idx(
    pack("console", v("1.0.0", { provides: ["fixture"], apiLevel: API_LEVEL + 1 })),
    pack("console2", v("1.0.0", { provides: ["fixture"], apiLevel: API_LEVEL + 1 })),
    pack("cart", v("1.0.0", { platforms: ["fixture"] })),
  );
  const a = installSet(several, ctx(), "console");
  const b = installSet(several, ctx(), "console2");
  expect(installSet(several, ctx(), "cart")).toEqual({
    refused:
      "cart needs a pack providing fixture, and none fits this RetroPlug (console: " +
      ("refused" in a ? a.refused : "") + "; console2: " + ("refused" in b ? b.refused : "") + ")",
  });
  const direct = installSet(unfit, ctx(), "console");
  expect("refused" in direct && direct.refused.startsWith("console ")).toBe(true);
  expect(installSet(base, ctx(), "nope")).toEqual({ refused: "the index has no pack named nope" });
});

test("installSet: an unknown opts.providers id is ignored", () => {
  const i = idx(
    pack("console", v("1.0.0", { provides: ["fixture"] })),
    pack("console2", v("1.0.0", { provides: ["fixture"] })),
    pack("cart", v("1.0.0", { platforms: ["fixture"] })),
  );
  expect(installSet(i, ctx(), "cart", undefined, { providers: { fixture: "zzz" } })).toEqual({
    choice: { platform: "fixture", packs: ["console", "console2"] },
  });
});

test("installSet: want picks a version", () => {
  const i = idx(pack("cart", v("1.0.0"), v("2.0.0")));
  expect(installSet(i, ctx(), "cart", "1.0.0")).toEqual({ members: [member("cart", "1.0.0")] });
  const none = installSet(i, ctx(), "cart", "3.0.0");
  expect("refused" in none && none.refused === "cart has no version 3.0.0").toBe(true);
});

const consoleRule: RomRule = { platform: "fixture", extensions: [".rpfix"], bytes: [{ at: 0, hex: "525046581a" }] };
const cartRule: RomRule = { extensions: [".rpfix"], find: { text: "CARTFIX", within: [8, 16] } };
const romIndex = idx(
  pack("cart", v("1.0.0", { platforms: ["fixture"], romRules: [cartRule] })),
  pack("console", v("1.0.0", { provides: ["fixture"], romRules: [consoleRule] })),
);

function rom(tail: string): Uint8Array {
  const b = new Uint8Array(32);
  const text = "RPFX\x1a";
  for (let i = 0; i < text.length; i++) b[i] = text.charCodeAt(i);
  for (let i = 0; i < tail.length; i++) b[8 + i] = tail.charCodeAt(i);
  return b;
}

test("packsForRom: console and cart matches", async () => {
  const a = await packsForRom(romIndex, ctx(), "c.rpfix", memoryReader(rom("CARTFIX ")));
  expect(a.consoles).toEqual([{ id: "console", platform: "fixture", set: { members: [member("console")] } }]);
  expect(a.carts).toEqual([{ id: "cart", set: { members: [member("console"), member("cart")] } }]);
});

test("packsForRom: provided platform, installed cart, other file, other extension", async () => {
  const r = memoryReader(rom("CARTFIX "));
  const loaded = await packsForRom(romIndex, ctx({ loadedPlatforms: new Set(["fixture"]) }), "c.rpfix", r);
  expect(loaded.consoles).toEqual([]);
  expect(loaded.carts).toEqual([{ id: "cart", set: { members: [member("cart")] } }]);
  const inst = await packsForRom(romIndex, ctx({ installed: [{ id: "cart", version: "1.0.0" }] }), "c.rpfix", r);
  expect(inst.carts).toEqual([]);
  const tone = await packsForRom(romIndex, ctx(), "c.rpfix", memoryReader(rom("TONE    ")));
  expect(tone.consoles.length).toBe(1);
  expect(tone.carts).toEqual([]);
  expect(await packsForRom(romIndex, ctx(), "c.nes", r)).toEqual({ consoles: [], carts: [] });
});

test("packsForRom: the chosen version's rules apply", async () => {
  const i = idx(
    pack(
      "console",
      v("1.0.0", { provides: ["fixture"], romRules: [consoleRule] }),
      v("1.1.0", { provides: ["fixture"] }),
    ),
  );
  expect(await packsForRom(i, ctx(), "c.rpfix", memoryReader(rom("CARTFIX ")))).toEqual({ consoles: [], carts: [] });
});

const miss = (id: string): MissingPack => ({ id, name: id, status: "missing", systems: 1, roles: 0 });

test("missingPackOffers", () => {
  const two = idx(
    pack("console", v("1.0.0", { provides: ["fixture"] })),
    pack("console2", v("1.0.0", { provides: ["fixture"] })),
    pack("cart", v("1.0.0")),
  );
  const ids = ["cart", "platform:fixture", "core:x", "nope", "platform:zzz"];
  const o = missingPackOffers(two, ctx(), ids.map(miss));
  expect(o[0].offer).toEqual({ members: [member("cart")] });
  expect(o[1].offer).toEqual({ choice: { platform: "fixture", packs: ["console", "console2"] } });
  expect(o[2].offer === undefined).toBe(true);
  expect(o[3].offer === undefined).toBe(true);
  expect(o[4].offer === undefined).toBe(true);
  const one = missingPackOffers(base, ctx(), [miss("platform:fixture")]);
  expect(one[0].offer).toEqual({ members: [member("console")] });
});
