// App re-renders when the Suggested Pack hints move, and recomputes them when a ROM path, the pack index or the pack
// status (an install moves it) changed. The paths are the live systems' ROM files: an embedded ROM, a placeholder and
// a system with no ROM path have none.
import { useEffect, useSyncExternalStore } from "react";
import type { SystemView } from "../../src/systemsStore";
import { hintPaths, hintsRevision, subscribeHints, syncHints } from "./packHints";
import { usePackStatusRevision } from "./usePackStatus";
import { packListingEpoch } from "./packActions";
import { snapshot as indexSnapshot } from "./packIndex";
import { packStatusRevision } from "../../src/packs/refusals";

export function usePackHints(systems: readonly SystemView[]): number {
  usePackStatusRevision(); // the subscription: a move of the status, the listing or the index renders this again
  // What the answer depends on: the pack status (an install moves it), the listing, and the held index itself. The
  // index's download progress moves its snapshot, not these, so a download does not recompute per percent.
  const status = packStatusRevision() + packListingEpoch();
  const index = indexSnapshot().s.index;
  const key = JSON.stringify(hintPaths(systems));
  useEffect(() => {
    syncHints(JSON.parse(key) as string[]);
  }, [key, status, index]);
  return useSyncExternalStore(subscribeHints, hintsRevision);
}
