// ui/app/offerState.ts: the pack offer's pure reducers.
import { test, expect } from "@retroplug/testing";
import type { PackIndex } from "../../src/packs/index/indexFormat";
import { API_LEVEL } from "../../src/generated/apiLevel";
import type { SetAnswer } from "../../src/packs/resolve/resolve";
import {
  canRaiseOffer,
  installReady,
  lookUpLanded,
  pickProvider,
  resolveMissing,
  resultNotice,
  romChoices,
  type PackOffer,
} from "../../ui/app/offerState";

const offer = (): PackOffer => ({
  title: "t",
  lead: [],
  providers: {},
  choices: [
    {
      key: "a",
      label: "A",
      answer: { choice: { platform: "gb", packs: ["p1", "p2"] } },
      resolve: (p) => ({ refused: JSON.stringify(p) }),
    },
    { key: "b", label: "B", answer: { refused: "x" } },
  ],
});

test("a pick replaces that choice's answer and leaves the others", () => {
  const r = pickProvider(offer(), "a", "gb", "p2");
  expect(r.providers).toEqual({ gb: "p2" });
  expect(r.choices[0].answer).toEqual({ refused: '{"gb":"p2"}' });
  expect(r.choices[1]).toEqual(offer().choices[1]);
});

test("an earlier pick is kept, and the offer is not mutated", () => {
  const first = pickProvider(offer(), "a", "gb", "p1");
  const second = pickProvider(first, "a", "nes", "q1");
  expect(second.providers).toEqual({ gb: "p1", nes: "q1" });
  expect(second.choices[0].answer).toEqual({ refused: '{"gb":"p1","nes":"q1"}' });
  expect(first.providers).toEqual({ gb: "p1" });
});

test("a choice with no resolve, or an unknown key, is unchanged", () => {
  const o = offer();
  expect(pickProvider(o, "b", "gb", "p1").choices[1]).toBe(o.choices[1]);
  expect(pickProvider(o, "zz", "gb", "p1").choices[0].answer).toEqual(o.choices[0].answer);
});

const done = { takesEffect: "now", load: { loaded: "a" } };

test("canRaiseOffer: over nothing, a notice or Missing Packs only", () => {
  expect(canRaiseOffer(null)).toBe(true);
  expect(canRaiseOffer({ kind: "notice" })).toBe(true);
  expect(canRaiseOffer({ kind: "missingPacks" })).toBe(true);
  expect(canRaiseOffer({ kind: "notice", then: undefined })).toBe(true);
  // a notice carrying a pending retry is not replaced
  expect(canRaiseOffer({ kind: "notice", then: () => {} })).toBe(false);
  for (const kind of ["relink", "confirm", "songDiscard", "songReplace", "packOffer"]) {
    expect(canRaiseOffer({ kind })).toBe(false);
  }
});

test("installReady: only when every member loaded now, with no refusal and no installedAsked", () => {
  expect(installReady({ installed: [done, done] }, undefined)).toBe(true);
  expect(installReady({ installed: [done], refused: "x" }, undefined)).toBe(false);
  expect(installReady({ installed: [done] }, { id: "q" })).toBe(false);
  expect(installReady({ installed: [done, { takesEffect: "restart" }] }, undefined)).toBe(false);
  expect(installReady({ installed: [{ takesEffect: "now", load: { refused: "no" } }] }, undefined)).toBe(false);
});

test("resultNotice: then rides only while its own offer is on screen", () => {
  const then = (): void => {};
  const token = {};
  const own = { token, then };
  const n = { title: "T", body: "B" };
  expect(resultNotice({ kind: "packOffer", token }, n, own)).toEqual({ ...n, then });
  expect(resultNotice({ kind: "packOffer", token: {} }, n, own)).toBe(n);
  expect(resultNotice({ kind: "relink" }, n, own)).toBe(n);
  expect(resultNotice(null, n, own)).toBe(n);
  expect(resultNotice({ kind: "packOffer", token }, n, { token, then: undefined })).toBe(n);
  expect(resultNotice({ kind: "packOffer", token }, n, undefined)).toBe(n);
});

test("the token survives a provider pick", () => {
  const token = {};
  expect(pickProvider({ ...offer(), token }, "a", "gb", "p1").token).toBe(token);
});

test("lookUpLanded: lands on its own offer only, and an empty answer keeps lookUp", () => {
  const token = {};
  const lookUp = async () => ({ lead: [], choices: [] });
  const base: PackOffer = { ...offer(), token, lookUp };
  const r = { lead: ["L"], choices: [{ key: "k", label: "K", answer: { refused: "x" } }] };
  const own = lookUpLanded(base, token, r);
  expect(own.lead).toEqual(["L"]);
  expect(own.choices).toEqual(r.choices);
  expect(own.lookUp).toBe(undefined);
  expect(lookUpLanded(base, token, { lead: ["none"], choices: [] }).lookUp).toBe(lookUp);
  // another offer on screen when the answer lands is left as it was
  expect(lookUpLanded(base, {}, r)).toBe(base);
});

const ver = (f: { provides?: string[]; platforms?: string[] }) => ({
  version: "1.0.0",
  apiLevel: API_LEVEL,
  archives: { "linux-x64": { url: "https://example.test/a.rppack", sha256: "0".repeat(64), size: 1 } },
  provides: { platforms: f.provides ?? [] },
  requires: { platforms: f.platforms ?? [], packs: [] },
  romRules: [],
});
const entry = (id: string, f: { provides?: string[]; platforms?: string[] }) => ({
  id, name: id, description: "d", license: "MIT", source: "s", versions: [ver(f)],
});
const ctx = { platform: "linux-x64", loadedPlatforms: new Set<string>(), installed: [], refused: [] };
const ids = (a: unknown): string[] => ((a as { members: { id: string }[] }).members ?? []).map((m) => m.id);

test("resolveMissing: a platform need installs the picked provider, and is unchanged before a pick", () => {
  const index: PackIndex = { schema: 1, sequence: 1, packs: [entry("c1", { provides: ["fx"] }), entry("c2", { provides: ["fx"] })] };
  const answer = { choice: { platform: "fx", packs: ["c1", "c2"] } };
  const need = { id: "platform:fx" };
  expect(resolveMissing(index, ctx, need, answer, {})).toBe(answer);
  expect(ids(resolveMissing(index, ctx, need, answer, { fx: "c2" }))).toEqual(["c2"]);
});

test("resolveMissing: a pack need whose set has a choice is settled by accumulated picks", () => {
  const index: PackIndex = {
    schema: 1,
    sequence: 1,
    packs: [
      entry("cart", { platforms: ["fx"] }),
      entry("c1", { provides: ["fx"], platforms: ["gy"] }),
      entry("c2", { provides: ["fx"] }),
      entry("d1", { provides: ["gy"] }),
      entry("d2", { provides: ["gy"] }),
    ],
  };
  const need = { id: "cart" };
  const first = { choice: { platform: "fx", packs: ["c1", "c2"] } };
  expect(ids(resolveMissing(index, ctx, need, first, { fx: "c2" }))).toEqual(["c2", "cart"]);
  const next = resolveMissing(index, ctx, need, first, { fx: "c1" });
  expect(next).toEqual({ choice: { platform: "gy", packs: ["d1", "d2"] } });
  expect(ids(resolveMissing(index, ctx, need, next, { fx: "c1", gy: "d2" }))).toEqual(["d2", "c1", "cart"]);
});

// romChoices: the ROM offer's rows from what the index answers.
const set = (id: string, name: string, version: string): SetAnswer => ({
  members: [{ id, name, version, license: "MIT", source: "s" }],
});
const noIndex = {
  packs: [
    { id: "refused-pack", name: "Refused Pack", versions: [] },
    { id: "choosy", name: "Choosy", versions: [] },
  ],
} as unknown as PackIndex;

test("romChoices lists the carts first, then the consoles, with the cart label marked", () => {
  const rows = romChoices(noIndex, {
    consoles: [{ id: "con", platform: "gb", set: set("con", "Con", "1.0.0") }],
    carts: [{ id: "cart", set: set("cart", "Cart", "2.0.0") }],
  });
  expect(rows.map((r) => r.label)).toEqual(["Cart 2.0.0 (adds to this ROM)", "Con 1.0.0"]);
  expect(rows.map((r) => r.key)).toEqual(["cart:cart", "console:con:gb"]);
});

test("a pack that opens two platforms is two choices with distinct keys", () => {
  const rows = romChoices(noIndex, {
    consoles: [
      { id: "con", platform: "gb", set: set("con", "Con", "1.0.0") },
      { id: "con", platform: "gg", set: set("con", "Con", "1.0.0") },
    ],
    carts: [],
  });
  expect(new Set(rows.map((r) => r.key)).size).toBe(2);
});

test("a refused or choice answer is labelled from the index entry, with no version", () => {
  const rows = romChoices(noIndex, {
    consoles: [
      { id: "refused-pack", platform: "gb", set: { refused: "no" } },
      { id: "choosy", platform: "gg", set: { choice: { platform: "gg", packs: ["a", "b"] } } },
    ],
    carts: [],
  });
  expect(rows.map((r) => r.label)).toEqual(["Refused Pack", "Choosy"]);
});
