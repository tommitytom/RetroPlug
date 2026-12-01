// App re-renders when the packs' status moves (an install, a remove, a keep, a live load's refusal) or the page is
// opened or an action finishes (the listing is read again), so Settings > Packs draws what is true now. The snapshot is
// the summed counters, so React re-renders only on a move.
import { useSyncExternalStore } from "react";
import { packListingEpoch, subscribePackListing } from "./packActions";
import { packStatusRevision, subscribePackStatus } from "../../src/packs/refusals";

const subscribe = (listener: () => void): (() => void) => {
  const a = subscribePackStatus(listener);
  const b = subscribePackListing(listener);
  return () => (a(), b());
};

// Both counters only grow, so their sum changes exactly when either moves.
const snapshot = (): number => packStatusRevision() + packListingEpoch();

/** A number that moves whenever the pack status or the page's listing cache was dropped. */
export function usePackStatusRevision(): number {
  return useSyncExternalStore(subscribe, snapshot);
}
