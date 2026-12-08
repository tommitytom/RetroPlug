// App re-renders when the packs' status moves (an install, a remove, a keep, a live load's refusal) or the page is
// opened or an action finishes (the listing is read again) or the pack index's state changes (a check, a download's
// progress), so Settings > Packs draws what is true now. The snapshot is the summed counters, so React re-renders only
// on a move.
import { useSyncExternalStore } from "react";
import { packListingEpoch, subscribePackListing } from "./packActions";
import { snapshot as indexSnapshot, subscribe as subscribePackIndex } from "./packIndex";
import { packStatusRevision, subscribePackStatus } from "../../src/packs/refusals";

const subscribe = (listener: () => void): (() => void) => {
  const a = subscribePackStatus(listener);
  const b = subscribePackListing(listener);
  const c = subscribePackIndex(listener);
  return () => (a(), b(), c());
};

// Every counter only grows, so their sum changes exactly when any moves.
const snapshot = (): number => packStatusRevision() + packListingEpoch() + indexSnapshot().version;

/** A number that moves whenever the pack status, the page's listing cache or the pack index's state changed. */
export function usePackStatusRevision(): number {
  return useSyncExternalStore(subscribe, snapshot);
}
