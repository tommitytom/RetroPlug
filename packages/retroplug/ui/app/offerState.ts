// The pack offer modal's state and its pure reducers (the tree is projectModals.ts, the handlers useProjectModals.ts).
import type { SetAnswer } from "../../src/packs/resolve/resolve";

/** One thing the offer can install: a set (its members), a choice of providers, or the reason it cannot. */
export interface OfferChoice {
  readonly key: string;
  readonly label: string;
  readonly answer: SetAnswer;
  /** Recomputes `answer` once providers are picked (calls installSet with a fresh context at press time). */
  readonly resolve?: (providers: Readonly<Record<string, string>>) => SetAnswer;
}

export interface PackOffer {
  readonly title: string;
  readonly lead: readonly string[];
  readonly choices: readonly OfferChoice[];
  /** The providers picked so far, by platform. */
  readonly providers: Readonly<Record<string, string>>;
  /** Fetch the index and recompute `lead` and `choices`. */
  readonly lookUp?: () => Promise<{ lead: string[]; choices: OfferChoice[] }>;
  /** Runs after the install's result notice is dismissed, when the set installed with no refusal. */
  readonly then?: () => void;
}

/** `id` picked as the provider of `platform` for choice `key`: the pick joins the earlier ones and that choice's
 *  answer is recomputed with them. A choice with no `resolve`, or an unknown key, is left as it was. */
export function pickProvider(offer: PackOffer, key: string, platform: string, id: string): PackOffer {
  const providers = { ...offer.providers, [platform]: id };
  return {
    ...offer,
    providers,
    choices: offer.choices.map((c) => (c.key === key && c.resolve ? { ...c, answer: c.resolve(providers) } : c)),
  };
}
