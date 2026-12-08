// What Available's Install does with the resolver's answer (ui/app/availableInstall.ts): the asked pack alone installs
// as before; a longer set, the asked pack installed already, a choice or a refusal is confirmed in the offer modal.
import { test, expect } from "@retroplug/testing";
import { API_LEVEL } from "../../src/generated/apiLevel";
import type { IndexEntry, IndexVersion, PackIndex } from "../../src/packs/index/indexFormat";
import type { ResolveContext } from "../../src/packs/resolve/resolve";
import { decideAvailable } from "../../ui/app/availableInstall";

function v(version: string, f: { provides?: string[]; platforms?: string[]; apiLevel?: number } = {}): IndexVersion {
  return {
    version,
    apiLevel: f.apiLevel ?? API_LEVEL,
    archives: { "linux-x64": { url: `https://example.test/${version}.rppack`, sha256: "0".repeat(64), size: 1 } },
    provides: { platforms: f.provides ?? [] },
    requires: { platforms: f.platforms ?? [], packs: [] },
    romRules: [],
  };
}
const pack = (id: string, ...versions: IndexVersion[]): IndexEntry => ({
  id, name: `${id} name`, description: "d", license: "MIT", source: "https://example.test/src", versions,
});
const idx = (...packs: IndexEntry[]): PackIndex => ({ schema: 1, sequence: 1, packs });
const ctx = (over: Partial<ResolveContext> = {}): ResolveContext => ({
  platform: "linux-x64", loadedPlatforms: new Set(["gb"]), installed: [], refused: [], ...over,
});

const base = idx(pack("console", v("1.0.0", { provides: ["fx"] })), pack("cart", v("2.0.0", { platforms: ["fx"] })));

test("the asked pack alone installs directly", () => {
  expect(decideAvailable(base, ctx(), "console")).toEqual({ kind: "direct" });
  expect(decideAvailable(base, ctx({ loadedPlatforms: new Set(["fx"]) }), "cart")).toEqual({ kind: "direct" });
});

test("a longer set opens the offer with one choice named for the asked pack", () => {
  const d = decideAvailable(base, ctx(), "cart");
  expect(d.kind).toBe("offer");
  if (d.kind !== "offer") return;
  expect(d.offer.choices.map((c) => c.label)).toEqual(["cart name 2.0.0"]);
  expect("members" in d.offer.choices[0].answer && d.offer.choices[0].answer.members.map((m) => m.id)).toEqual([
    "console",
    "cart",
  ]);
  expect(d.offer.then).toBe(undefined);
});

test("the asked pack installed already opens the offer", () => {
  const d = decideAvailable(base, ctx({ installed: [{ id: "cart", version: "2.0.0" }] }), "cart");
  expect(d.kind).toBe("offer");
  if (d.kind === "offer") expect(d.offer.choices[0].label).toBe("cart name 2.0.0");
});

test("a choice of providers opens the offer, and a pick resolves it", () => {
  const two = idx(
    pack("a", v("1.0.0", { provides: ["fx"] })),
    pack("b", v("1.0.0", { provides: ["fx"] })),
    pack("cart", v("2.0.0", { platforms: ["fx"] })),
  );
  const d = decideAvailable(two, ctx(), "cart");
  expect(d.kind).toBe("offer");
  if (d.kind !== "offer") return;
  const c = d.offer.choices[0];
  expect("choice" in c.answer).toBe(true);
  // The pick re-runs the resolver against the live context (the test host's, not ctx), so only that it answers.
  expect(c.resolve!({ fx: "a" })).toBeTruthy();
});

test("a refusal opens the offer", () => {
  const d = decideAvailable(idx(pack("old", v("1.0.0", { apiLevel: API_LEVEL + 9 }))), ctx(), "old");
  expect(d.kind).toBe("offer");
  if (d.kind === "offer") expect("refused" in d.offer.choices[0].answer).toBe(true);
});
