// The context menu's rules as pure functions: which rows show, where the cursor lands, which verb an action row is
// on, where the list scrolls to and when a held direction repeats.

import type { MenuItem } from "@retroplug/ui/menu";

/** A visible row and how many submenus it is inside. */
export interface FlatEntry {
  item: MenuItem;
  depth: number;
}

// Gamepad hold-to-repeat: unlike keys (the OS auto-repeats them into LVGL's keypad indev), SDL emits
// exactly ONE press event per gamepad-button press, so a held d-pad button would move the cursor exactly
// once. The menu re-fires the held directional nav itself (after an initial pause, then at a fixed period),
// mirroring the OS keyboard repeat the arrows already get for free. Timing runs off the LVGL tick (ms)
// the "frame" event carries, which the headless harness advances deterministically, so tests are stable.
const HOLD_REPEAT_DELAY_MS = 400; // first repeat this long into the hold (LVGL's indev long-press default)
const HOLD_REPEAT_PERIOD_MS = 100; // then every this (LVGL's indev long-press-repeat default)

/** The rows that show, depth-first, descending only into open submenus. */
export function flattenMenu(items: readonly MenuItem[], open: ReadonlySet<string>): FlatEntry[] {
  const flat: FlatEntry[] = [];
  const walk = (level: readonly MenuItem[], depth: number) => {
    for (const item of level) {
      flat.push({ item, depth });
      if (item.kind === "submenu" && open.has(item.id) && item.children) walk(item.children, depth + 1);
    }
  };
  walk(items, 0);
  return flat;
}

/** The row an Up or Down lands on, or -1 to stay: skips separators and disabled rows, wraps only when `fresh`. */
export function nextRow(entries: readonly FlatEntry[], cur: number, dir: 1 | -1, fresh: boolean): number {
  const inList = (i: number) => i >= 0 && i < entries.length;
  const skip = (from: number) => {
    let i = from;
    while (inList(i) && (entries[i].item.kind === "separator" || entries[i].item.disabled)) i += dir;
    return i;
  };
  let next = skip(cur + dir);
  if (inList(next)) return next;
  if (!fresh) return -1; // a held key's repeat stops at the edge
  // A fresh press at the edge wraps to the far end: going down wraps to the FIRST navigable row, going up to the LAST.
  next = skip(dir === 1 ? 0 : entries.length - 1);
  return inList(next) ? next : -1; // -1: nothing navigable at all
}

/** An action row's index, kept inside its list. */
export function clampAction(index: number, count: number): number {
  return Math.min(index, Math.max(0, count - 1));
}

/** The index one step along a non-empty list of `count` actions, wrapping. */
export function stepAction(index: number, dir: 1 | -1, count: number): number {
  return (index + dir + count) % count;
}

/** The scroll offset that keeps row `index` near the middle of the viewport, clamped at both ends. */
export function scrollTarget(o: { index: number; count: number; rowH: number; viewportH: number }): number {
  const visibleRows = Math.max(1, Math.floor(o.viewportH / o.rowH));
  const midpoint = Math.floor((visibleRows - 1) / 2);
  const maxScroll = Math.max(0, o.count * o.rowH - o.viewportH);
  return Math.min(Math.max(0, (o.index - midpoint) * o.rowH), maxScroll);
}

/** Whether a held direction fires on this tick (the LVGL tick wraps at 32 bits). */
export function repeatDue(tick: number, since: number, last: number): boolean {
  const u32 = (a: number, b: number) => (a - b + 0x100000000) % 0x100000000;
  return u32(tick, since) >= HOLD_REPEAT_DELAY_MS && u32(tick, last) >= HOLD_REPEAT_PERIOD_MS;
}
