// App re-renders when the Suggested Pack hints move, and recomputes them when a ROM path, the pack index or the pack
// status (an install moves it) changed. The paths are the live systems' ROM files: an embedded ROM, a placeholder and
// a system with no ROM path have none.
import { useEffect, useSyncExternalStore } from "react";
import type { SystemView } from "../../src/systemsStore";
import { hintPaths, hintsRevision, subscribeHints, syncHints } from "./packHints";
import { usePackStatusRevision } from "./usePackStatus";

export function usePackHints(systems: readonly SystemView[]): number {
  const status = usePackStatusRevision();
  const key = JSON.stringify(hintPaths(systems));
  useEffect(() => {
    syncHints(JSON.parse(key) as string[]);
  }, [key, status]);
  return useSyncExternalStore(subscribeHints, hintsRevision);
}
