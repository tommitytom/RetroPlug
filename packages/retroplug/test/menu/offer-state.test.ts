// ui/app/offerState.ts: the pack offer's pure reducers.
import { test, expect } from "@retroplug/testing";
import { pickProvider, type PackOffer } from "../../ui/app/offerState";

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
