// The resolver over hand-built indexes.
import { test, expect } from "@retroplug/testing";
import { chooseVersion } from "../../src/packs/index/chooseVersion";
import { API_LEVEL } from "../../src/generated/apiLevel";
import type { IndexEntry, IndexVersion, PackIndex } from "../../src/packs/index/indexFormat";
import type { MissingPack } from "../../src/packs/needs";
import { memoryReader } from "../../src/packs/resolve/matchRom";
import type { RomRule } from "../../src/packs/resolve/romRules";
import { setLines } from "../../src/packs/resolve/setText";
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
  platform: "linux-x64", loadedPlatforms: new Set(["gb"]), installed: [], refused: [], ...over,
});
const member = (id: string, version = "1.0.0") => ({
  id, name: id, version, license: "MIT", source: "https://example.test/src",
});

const base = idx(
  pack("console", v("1.0.0", { provides: ["fixture"] })),
  pack("cart", v("1.0.0", { platforms: ["fixture"] })),
);

test("installSet: a member's roms come from its chosen version, and are absent with none", () => {
  const roms = [{ name: "Cart", license: "MIT" }];
  const withRoms = idx(
    pack("console", v("1.0.0", { provides: ["fixture"] })),
    pack("cart", { ...v("1.0.0", { platforms: ["fixture"] }), roms }),
  );
  expect(installSet(withRoms, ctx(), "cart")).toEqual({
    members: [member("console"), { ...member("cart"), roms }],
  });
});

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
  expect(tone.consoles.map((m) => [m.id, m.platform])).toEqual([["console", "fixture"]]);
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

const refusal = (a: ReturnType<typeof installSet>): string => ("refused" in a ? a.refused : "");

test("installSet: members count for the needs after them", () => {
  const two = idx(
    pack("console", v("1.0.0", { provides: ["fixture"] })),
    pack("console2", v("1.0.0", { provides: ["fixture"] })),
    pack("cart", v("1.0.0", { packs: ["console2"], platforms: ["fixture"] })),
  );
  expect(installSet(two, ctx(), "cart")).toEqual({ members: [member("console2"), member("cart")] });
  const multi = idx(
    pack("console", v("1.0.0", { provides: ["fixture", "fixture2"] })),
    pack("consoleB", v("1.0.0", { provides: ["fixture2"] })),
    pack("cart", v("1.0.0", { platforms: ["fixture", "fixture2"] })),
  );
  expect(installSet(multi, ctx(), "cart")).toEqual({ members: [member("console"), member("cart")] });
  const diamond = idx(
    pack("console", v("1.0.0", { provides: ["fixture"] })),
    pack("left", v("1.0.0", { platforms: ["fixture"] })),
    pack("right", v("1.0.0", { platforms: ["fixture"] })),
    pack("top", v("1.0.0", { packs: ["left", "right"] })),
  );
  expect(installSet(diamond, ctx(), "top")).toEqual({
    members: [member("console"), member("left"), member("right"), member("top")],
  });
});

test("installSet: a pack may require its own platform", () => {
  const i = idx(pack("console", v("1.0.0", { provides: ["fixture"], platforms: ["fixture"] })));
  expect(installSet(i, ctx(), "console")).toEqual({ members: [member("console")] });
});

test("installSet: the asked pack is never skipped as installed", () => {
  const i = idx(pack("cart", v("1.0.0"), v("2.0.0")));
  const have = ctx({ installed: [{ id: "console", version: "1.0.0" }, { id: "cart", version: "1.0.0" }] });
  expect(installSet(i, have, "cart", "2.0.0")).toEqual({ members: [member("cart", "2.0.0")] });
  const o = missingPackOffers(i, have, [{ ...miss("cart"), status: "refused" }]);
  expect(o[0].offer).toEqual({ members: [member("cart", "2.0.0")] });
});

test("installSet: no invented reasons", () => {
  const i = idx(
    pack("console", v("1.0.0", { provides: ["fixture"] }), v("1.1.0")),
    pack("cart", v("1.0.0", { platforms: ["fixture"] })),
  );
  expect(installSet(i, ctx(), "cart")).toEqual({
    refused: "cart needs a pack providing fixture, and the index has none",
  });
});

test("installSet: an installed provider too old to provide the platform", () => {
  const i = idx(
    pack("console", v("1.0.0"), v("1.1.0", { provides: ["fixture"] })),
    pack("cart", v("1.0.0", { platforms: ["fixture"] })),
  );
  const have = ctx({ installed: [{ id: "console", version: "1.0.0" }] });
  expect(installSet(i, have, "cart")).toEqual({
    refused:
      "cart needs fixture, which console 1.1.0 provides; update console first (retroplug-cli pack update console)",
  });
});

test("installSet: cycles and missing dependencies name who", () => {
  const self = idx(pack("a", v("1.0.0", { packs: ["a"] })));
  expect(installSet(self, ctx(), "a")).toEqual({ refused: "a requires itself" });
  const three = idx(
    pack("a", v("1.0.0", { packs: ["b"] })),
    pack("b", v("1.0.0", { packs: ["c"] })),
    pack("c", v("1.0.0", { packs: ["a"] })),
  );
  expect(installSet(three, ctx(), "a")).toEqual({ refused: "a, b and c require each other" });
  const lacking = idx(pack("cart", v("1.0.0", { packs: ["lib"] })));
  expect(installSet(lacking, ctx(), "cart")).toEqual({
    refused: "cart needs lib, and the index has no pack named lib",
  });
});

test("installSet: opts.providers is an own-property lookup", () => {
  const i = idx(
    pack("console", v("1.0.0", { provides: ["constructor"] })),
    pack("console2", v("1.0.0", { provides: ["constructor"] })),
    pack("cart", v("1.0.0", { platforms: ["constructor"] })),
  );
  expect(installSet(i, ctx(), "cart", undefined, { providers: {} })).toEqual({
    choice: { platform: "constructor", packs: ["console", "console2"] },
  });
});

test("installSet: unfit provider and unfit dependency refuse with chooseVersion text", () => {
  const consoleEntry = pack("console", v("1.0.0", { provides: ["fixture"], apiLevel: API_LEVEL + 1 }));
  const i = idx(consoleEntry, pack("cart", v("1.0.0", { platforms: ["fixture"] })));
  const want = chooseVersion(consoleEntry, undefined, "linux-x64");
  const text = "refused" in want ? want.refused : "";
  expect(text === "").toBe(false);
  expect(refusal(installSet(i, ctx(), "cart"))).toBe(text);
  const dep = idx(consoleEntry, pack("cart", v("1.0.0", { packs: ["console"] })));
  expect(refusal(installSet(dep, ctx(), "cart"))).toBe(text);
});

test("packsForRom: one match per pack and per platform", async () => {
  const second: RomRule = { extensions: [".rpfix"], bytes: [{ at: 0, hex: "52" }] };
  const consoleTwo: RomRule = { platform: "fixture", extensions: [".rpfix"], bytes: [{ at: 0, hex: "52" }] };
  const i = idx(
    pack("cart", v("1.0.0", { romRules: [cartRule, second] })),
    pack("console", v("1.0.0", { provides: ["fixture"], romRules: [consoleRule, consoleTwo] })),
  );
  const a = await packsForRom(i, ctx(), "c.rpfix", memoryReader(rom("CARTFIX ")));
  expect(a.carts.map((m) => m.id)).toEqual(["cart"]);
  expect(a.consoles.map((m) => m.id)).toEqual(["console"]);
});

test("installSet: an explicit provider pick wins over a stale installed provider", () => {
  const i = idx(
    pack("console", v("1.0.0"), v("2.0.0", { provides: ["fixture"] })),
    pack("console2", v("1.0.0", { provides: ["fixture"] })),
    pack("cart", v("1.0.0", { platforms: ["fixture"] })),
  );
  const have = ctx({ installed: [{ id: "console", version: "1.0.0" }] });
  expect(installSet(i, have, "cart", undefined, { providers: { fixture: "console2" } })).toEqual({
    members: [member("console2"), member("cart")],
  });
  expect(refusal(installSet(i, have, "cart"))).toBe(
    "cart needs fixture, which console 2.0.0 provides; update console first (retroplug-cli pack update console)",
  );
});

test("setLines: members padded, a refusal, a choice", () => {
  const m = (id: string, version: string, license: string): ReturnType<typeof member> => ({
    ...member(id),
    version,
    license,
    source: `https://example.test/${id}`,
  });
  expect(setLines({ members: [m("console", "1.0.0", "MIT"), m("cart", "10.2.0", "GPL-3.0")] })).toEqual([
    "console 1.0.0  MIT      https://example.test/console",
    "cart 10.2.0    GPL-3.0  https://example.test/cart",
  ]);
  expect(setLines({ refused: "no" })).toEqual(["cannot install: no"]);
  expect(setLines({ choice: { platform: "fixture", packs: ["a", "b", "c"] } })).toEqual([
    "fixture is provided by a, b and c; install one of them first: retroplug-cli pack install a",
  ]);
  expect(setLines({ choice: { platform: "fixture", packs: ["a", "b"] } })).toEqual([
    "fixture is provided by a and b; install one of them first: retroplug-cli pack install a",
  ]);
});

test("installSet: an installed cart that did not load is not installed again", () => {
  const cart = { id: "cart", version: "1.0.0" };
  expect(installSet(base, ctx({ refused: [cart] }), "cart")).toEqual({
    members: [member("console")],
    installedAsked: cart,
  });
  expect(installSet(base, ctx({ refused: [cart], loadedPlatforms: new Set(["fixture"]) }), "cart")).toEqual({
    refused: "cart 1.0.0 is installed already",
  });
  expect(installSet(base, ctx({ installed: [cart], loadedPlatforms: new Set(["fixture"]) }), "cart")).toEqual({
    refused: "cart 1.0.0 is installed already",
  });
});

test("installSet: a refused console with a fitting newer version comes in again", () => {
  const i = idx(
    pack("console", v("1.0.0", { provides: ["fixture"] }), v("2.0.0", { provides: ["fixture"] })),
    pack("cart", v("1.0.0", { platforms: ["fixture"] })),
  );
  const have = ctx({ refused: [{ id: "console", version: "1.0.0" }] });
  expect(installSet(i, have, "cart")).toEqual({ members: [member("console", "2.0.0"), member("cart")] });
  const same = ctx({ refused: [{ id: "console", version: "2.0.0" }] });
  expect(installSet(i, same, "cart")).toEqual({ members: [member("cart")] });
});

test("packsForRom: a refused installed cart still matches, its set the providers it needs", async () => {
  const r = memoryReader(rom("CARTFIX "));
  const cart = { id: "cart", version: "1.0.0" };
  const a = await packsForRom(romIndex, ctx({ refused: [cart] }), "c.rpfix", r);
  expect(a.carts).toEqual([{ id: "cart", set: { members: [member("console")], installedAsked: cart } }]);
});
