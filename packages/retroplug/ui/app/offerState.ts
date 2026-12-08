// The pack offer modal's state and its pure reducers (the tree is projectModals.ts, the handlers useProjectModals.ts).
import type { PackIndex } from "../../src/packs/index/indexFormat";
import { installSet, type ResolveContext, type SetAnswer } from "../../src/packs/resolve/resolve";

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

/** Whether an offer may be raised over `pending`: over nothing, a notice or Missing Packs, never a prompt with cleanup
 *  of its own (relink, confirm, song prompts) and never another offer. */
export function canRaiseOffer(pending: { readonly kind: string } | null): boolean {
  return pending === null || pending.kind === "notice" || pending.kind === "missingPacks";
}

/** Whether the ROM (or whatever) that waited for the install can now go ahead: every member installed, took effect now
 *  and loaded, nothing stopped the set, and the asked pack was not left out as installed already (which loads only at
 *  the next launch). */
export function installReady(
  result: {
    readonly installed?: readonly { readonly takesEffect: string; readonly load?: object }[];
    readonly refused?: string;
  },
  installedAsked: object | undefined,
): boolean {
  if (result.refused !== undefined || installedAsked !== undefined) return false;
  return (result.installed ?? []).every(
    (r) => r.takesEffect === "now" && r.load !== undefined && !("refused" in r.load),
  );
}

/** The result notice with the offer's `then` on it, only while the offer that carries `then` is still the modal on
 *  screen: a drop, a project load or a song prompt may have replaced it during the download. */
export function resultNotice<N extends object>(
  pending: { readonly kind: string; readonly then?: () => void } | null,
  notice: N,
  then: (() => void) | undefined,
): N | (N & { readonly then: () => void }) {
  return then && pending?.kind === "packOffer" && pending.then === then ? { ...notice, then } : notice;
}

/** The Missing Packs notice's choice recomputed once providers are picked: the pack to install is the picked provider
 *  of a `platform:<key>` need, else the missing pack itself (its set may stop at a choice of its own, which the picks
 *  settle). Unchanged while there is nothing to install from yet. */
export function resolveMissing(
  index: PackIndex,
  ctx: ResolveContext,
  missing: { readonly id: string },
  answer: SetAnswer,
  providers: Readonly<Record<string, string>>,
): SetAnswer {
  const colon = missing.id.indexOf(":");
  const key = colon >= 0 && missing.id.slice(0, colon) === "platform" ? missing.id.slice(colon + 1) : undefined;
  const root =
    key !== undefined
      ? Object.prototype.hasOwnProperty.call(providers, key)
        ? providers[key]
        : undefined
      : missing.id;
  return root === undefined ? answer : installSet(index, ctx, root, undefined, { providers });
}
