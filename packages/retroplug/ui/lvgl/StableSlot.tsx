// StableSlot — a fixed-position wrapper for one item in a reordering/swapping list.
//
// lv_binding_js's insertChildBefore always appends (it ignores the beforeChild arg), so when React
// reorders children or swaps a child's type at a stable position, the new widget lands at the END of the
// LVGL child list, not where its JSX says. The workaround: give each item a wrapper View whose position
// in the parent NEVER changes (keyed by a stable id), and only ever swap the wrapper's SINGLE child —
// appendChild lands correctly when the parent holds at most one child. This standardizes the legacy
// SystemGrid `slot-${id}` pattern.
//
// The parent sets a stable React `key` on each StableSlot; pass the matching `testId` so the harness can
// findByTestId it (inert in production — the __rp_tagTestId hook only exists in the UI test harness).

import type { ReactNode } from "react";

import { Box, tagTestId } from "@retroplug/ui-react";

export function StableSlot({
  testId,
  width,
  height,
  align,
  children,
}: {
  testId: string;
  width: number;
  height: number;
  /** Where the slot sits in a non-flex parent (the grid places every cell this way, so the order LVGL holds the slots
   *  in does not matter); absent = the parent's own layout places it. */
  align?: { type: number; pos: [number, number] };
  children: ReactNode;
}) {
  return (
    <Box innerRef={tagTestId(testId)} align={align} style={{ width, height, "background-opacity": 0 }}>
      {children}
    </Box>
  );
}
