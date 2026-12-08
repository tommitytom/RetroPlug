// ui/app/offerState.ts: the pack offer's pure reducers.
import { test, expect } from "@retroplug/testing";
import { canRaiseOffer, installReady, pickProvider, resultNotice, type PackOffer } from "../../ui/app/offerState";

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
  const n = { title: "T", body: "B" };
  expect(resultNotice({ kind: "packOffer", then }, n, then)).toEqual({ ...n, then });
  expect(resultNotice({ kind: "packOffer", then: () => {} }, n, then)).toBe(n);
  expect(resultNotice({ kind: "relink" }, n, then)).toBe(n);
  expect(resultNotice(null, n, then)).toBe(n);
  expect(resultNotice({ kind: "packOffer", then }, n, undefined)).toBe(n);
});
