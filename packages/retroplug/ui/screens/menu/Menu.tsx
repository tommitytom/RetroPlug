// The context-menu renderer: a tree of rows under a title, driven by the keyboard, the mouse and a controller
// (useMenuInput), and scrolled to follow the cursor.
//
// The focus highlight is React state updated only by explicit nav, click and rebuild, never by LVGL onFocus events, so
// a stray FOCUSED event has nothing to corrupt; LVGL still owns the keypad focus, claimed by useFocusGroup. The row
// list is re-keyed on the visible set (`visibleKey`), because lv_binding_js appends where React means to insert.
//
// LVGL turns Enter on the focused row into PRESSED then CLICKED, so the row's onClick activates it. Up and Down move
// the cursor; Left and Right cycle a "cycler" item's value, or pick which of an "actionCycler" row's actions Enter
// runs. Esc is not handled here: whoever opened the menu owns closing it.

import { useLayoutEffect, useRef, useState } from "react";
import { Text } from "lvgljs-ui";

import { Box } from "@retroplug/ui-react";
import type { MenuTree } from "@retroplug/ui/menu";
import { ACCENT, menuMetrics } from "./menuMetrics";
import { scrollTarget } from "./menuNav";
import { MenuRow } from "./MenuRow";
import { PromptOverlay } from "./PromptOverlay";
import { useMenuInput } from "./useMenuInput";

export interface MenuProps {
  width: number;
  height: number;
  zoom: number; // integer 1..6
  tree: MenuTree;
  onClose: () => void;
  /** Whether this menu takes keys and pad input (default true). A side cell's menu (Files) takes it only while its
   *  cell has focus, so it never steals the game's keys. */
  inputActive?: boolean;
}

export function Menu({ width, height, zoom, tree, onClose, inputActive = true }: MenuProps) {
  const metrics = menuMetrics(width, zoom);
  const { r, titleFont, titleRegionH, outerPadLR, outerPadTB } = metrics;

  // The inner scrollable container + a cached row height, for the keyboard scroll-follow effect below.
  const innerViewRef = useRef<{ scrollToY?: (y: number, animate: boolean) => void } | null>(null);
  const itemHeightRef = useRef<number>(0);
  // A Text row sizes itself to its line; a Box row (actionCycler) does not: LVGL gives a plain object a
  // default size and lv_binding_js's style layer exposes no LV_SIZE_CONTENT, so a Box has to be TOLD how tall
  // a row is. It's measured off a real Text row below rather than derived from `itemFont`, because font-size
  // is snapped to the nearest size the font table actually carries: at small zooms the requested size is not the
  // rendered line height. Until that measurement lands (one frame), fall back to a close estimate.
  const [textRowH, setTextRowH] = useState(0);
  const {
    flat,
    flatRef,
    refsByIdRef,
    focusedId,
    capturingId,
    openItems,
    prompt,
    actionIndexOf,
    onItemKey,
    activate,
    focusRow,
    stepItem,
  } = useMenuInput({ items: tree.items, onClose, inputActive });
  const visibleKey = flat.map((f) => f.item.id).join(",");

  // Keyboard scroll-follow: keep the focused row near the viewport midpoint so an expanded submenu that
  // overflows the window still tracks the cursor. Container-level scrollToY with explicit midpoint math
  // (clamped at the ends): the child's scrollIntoView didn't follow the cursor. useLayoutEffect so the
  // scroll lands before paint (no blip when a submenu toggle remounts the inner container). Driven by focusedId (arrow
  // nav + click), visibleKey (expand/collapse), height + zoom.
  useLayoutEffect(() => {
    const view = innerViewRef.current;
    const entries = flatRef.current;
    if (!view?.scrollToY || entries.length === 0) return;

    // Measure a real row once (font + padding are constant): the first focusable row. Separators are thinner,
    // and an actionCycler row is a Box wearing whatever height we last told it, so it can't be the yardstick.
    const firstItem = entries.find((f) => f.item.kind !== "separator" && f.item.kind !== "actionCycler");
    const firstRef = firstItem
      ? (refsByIdRef.current.get(firstItem.item.id) as { getBoundingClientRect?: () => { height: number } } | undefined)
      : undefined;
    const measured = firstRef?.getBoundingClientRect?.().height;
    if (measured && measured > 0) {
      itemHeightRef.current = measured;
      setTextRowH(measured); // what the Box rows size themselves to, so every row lines up
    }
    const itemH = itemHeightRef.current;
    if (itemH <= 0) return;

    const focusedFlatIdx = entries.findIndex((f) => f.item.id === focusedId);
    if (focusedFlatIdx < 0) return;

    const viewportH = height - titleRegionH; // matches the inner container's height
    const target = scrollTarget({ index: focusedFlatIdx, count: entries.length, rowH: itemH, viewportH });
    view.scrollToY(target, false); // LV_ANIM_OFF so rapid Down-holds don't lag the cursor
  }, [focusedId, visibleKey, height, zoom]);

  return (
    <Box
      style={{
        width,
        height,
        "background-color": "#000000",
        "border-width": 1,
        "border-color": ACCENT,
        display: "flex",
        "flex-direction": "column",
        "padding-left": outerPadLR,
        "padding-right": outerPadLR,
        "padding-top": outerPadTB,
        "padding-bottom": outerPadTB,
      }}
    >
      <Text style={{ "text-color": ACCENT, "font-size": titleFont, "padding-bottom": r(4) }}>{tree.title}</Text>
      {/* Re-keyed on the visible set: a submenu toggle fully remounts the row list so every Text mounts via
          appendChild in JSX order (lv_binding_js's insertChildBefore just appends). */}
      <Box
        key={visibleKey}
        innerRef={innerViewRef}
        style={{
          width: "100%",
          height: height - titleRegionH,
          "background-opacity": 0,
          display: "flex",
          "flex-direction": "column",
          "align-items": "stretch",
          overflow: "auto",
          "scroll-dir": "none", // desktop: no drag-scroll / scrollbar; keyboard scroll still works
        }}
      >
        {flat.map(({ item, depth }) => (
          <MenuRow
            key={item.id}
            item={item}
            depth={depth}
            metrics={metrics}
            isFocused={focusedId === item.id}
            isCapturing={capturingId === item.id}
            isOpen={openItems.has(item.id)}
            actionIndex={actionIndexOf(item)}
            textRowH={textRowH}
            rowRef={(node) => {
              if (node) refsByIdRef.current.set(item.id, node);
              else refsByIdRef.current.delete(item.id);
            }}
            onItemKey={onItemKey}
            onActivate={activate}
            onFocusRow={focusRow}
            onStep={stepItem}
          />
        ))}
      </Box>
      {prompt && <PromptOverlay prompt={prompt} width={width} metrics={metrics} />}
    </Box>
  );
}
