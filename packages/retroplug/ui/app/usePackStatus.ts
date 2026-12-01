// App re-renders when the packs' status moves (an install, a remove, a keep, a live load's refusal), so Settings >
// Packs draws what is true now. The revision is the value, so React re-renders only on a move.
import { useSyncExternalStore } from "react";
import { packStatusRevision, subscribePackStatus } from "../../src/packs/refusals";

export function usePackStatusRevision(): number {
  return useSyncExternalStore(subscribePackStatus, packStatusRevision);
}
