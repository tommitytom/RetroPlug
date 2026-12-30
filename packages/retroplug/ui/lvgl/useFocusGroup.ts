// useFocusGroup — claim the LVGL keyboard group for a focus surface (a menu, a modal).
//
// The reusable form of the createGroup / add-refs / setKeyboardGroup / restore-the-sink dance the legacy
// UI copy-pastes across Menu / KitEditor / AboutPanel. On mount (and whenever `deps` change) it builds a
// fresh group from the surface's ordered refs, focuses a target, and points the keypad at it; on cleanup
// it restores the app sink group (from FocusProvider) and destroys the group.
//
// useLayoutEffect (not useEffect) so the claim/restore runs in the commit's mutation phase: the lvgljs
// reconciler schedules passive effects via queueMicrotask, and LVGL's paint timers can fire in between —
// a passive claim would blip a frame, and a passive restore could run AFTER a sibling that re-mounted in
// the same commit already claimed the keypad, clobbering it.
//
// The legacy stray-focus guard (isRebuildingRef) is intentionally NOT here. The menu DOES keep its
// highlight in React state, but that state is updated only by explicit nav / click / rebuild and never
// from an LVGL onFocus event (see useMenuInput.ts), so a stray FOCUSED event has nothing to corrupt. Re-add
// the guard as an opt-in only if a real flicker appears.

import { useCallback, useLayoutEffect, useRef } from "react";
import { createGroup, setKeyboardGroup, type Group } from "lvgljs";

import { useSinkGroup } from "./FocusProvider";

export interface FocusGroupOptions {
  /** Rebuild the group when any of these change (e.g. the menu's visible-item key). */
  deps: unknown[];
  /** Which ref to focus after (re)building, given the ordered refs. Defaults to the first. */
  focusTarget?: (refs: unknown[]) => unknown;
  /** Whether the surface claims the keypad at all (default true). While false no group is made, and the claim is
   *  made when it turns true. */
  active?: boolean;
}

/** Returns a stable `focus(ref)` so the surface can move keypad focus (arrow nav) within its group. */
export function useFocusGroup(
  getRefs: () => unknown[],
  { deps, focusTarget, active = true }: FocusGroupOptions,
): (ref: unknown) => void {
  const sink = useSinkGroup();
  const groupRef = useRef<Group | null>(null);

  useLayoutEffect(() => {
    if (!active) return undefined;
    const group = createGroup();
    groupRef.current = group;
    const refs = getRefs().filter((r) => r != null);
    for (const ref of refs) group.add(ref);
    const target = focusTarget?.(refs) ?? refs[0];
    if (target) group.focus(target);
    setKeyboardGroup(group);
    return () => {
      setKeyboardGroup(sink ?? null);
      group.destroy();
      groupRef.current = null;
    };
    // Rebuild is keyed on `deps` (+ the sink), not on the getRefs/focusTarget closures.
  }, [sink, active, ...deps]);

  return useCallback((ref: unknown) => {
    if (ref) groupRef.current?.focus(ref);
  }, []);
}
