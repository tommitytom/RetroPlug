// What Available's Install does with the set the resolver answers (the pure decision; packIndexActions.ts acts on it).
import type { PackIndex } from "../../src/packs/index/indexFormat";
import { installSet, type ResolveContext } from "../../src/packs/resolve/resolve";
import { romChoices, type PackOffer } from "./offerState";

/** `direct`: exactly the asked pack is to install, so the plain install path runs. `offer`: anything else (a longer
 *  set, the asked pack installed already, a choice of providers, a refusal) is confirmed in the offer modal first. */
export type AvailableDecision = { readonly kind: "direct" } | { readonly kind: "offer"; readonly offer: PackOffer };

export function decideAvailable(index: PackIndex, ctx: ResolveContext, id: string): AvailableDecision {
  const set = installSet(index, ctx, id);
  if ("members" in set && !set.installedAsked && set.members.length === 1 && set.members[0].id === id) {
    return { kind: "direct" };
  }
  return {
    kind: "offer",
    offer: {
      title: "Install Pack",
      lead: [],
      choices: romChoices(index, { carts: [], consoles: [{ id, set }] }),
      providers: {},
    },
  };
}
