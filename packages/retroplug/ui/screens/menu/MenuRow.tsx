// One row of the context menu: a separator, an action-cycler's name and cells, or a plain line of text. No hooks, so
// these components add no LVGL object and no effect of their own.

import { Box, TextEx, type LvEvent, type LvKeyEvent } from "@retroplug/ui-react";
import type { MenuItem } from "@retroplug/ui/menu";
import {
  ACCENT,
  CAPTURE_COLOR,
  CELL_HOVER_STYLE,
  DISABLED_COLOR,
  FOCUS_BAR,
  ROW_HOVER_STYLE,
  WARN_COLOR,
  type MenuMetrics,
} from "./menuMetrics";

export interface MenuRowProps {
  item: MenuItem;
  depth: number;
  metrics: MenuMetrics;
  isFocused: boolean;
  isCapturing: boolean;
  /** A submenu row whose children show. */
  isOpen: boolean;
  /** Which of an actionCycler's verbs the row is on. */
  actionIndex: number;
  /** A text row's measured height, which a Box row is told to take (0 before the first measurement). */
  textRowH: number;
  /** Registers the row's LVGL object, the keypad group's member (not called for a separator). */
  rowRef: (node: unknown) => void;
  onItemKey: (e: LvKeyEvent) => void;
  onActivate: (item: MenuItem) => void;
  onFocusRow: (item: MenuItem) => void;
  onStep: (item: MenuItem, dir: 1 | -1) => void;
}

export function MenuRow(props: MenuRowProps) {
  if (props.item.kind === "separator") return <SeparatorRow metrics={props.metrics} />;
  if (props.item.kind === "actionCycler") return <ActionCyclerRow {...props} />;
  return <PlainRow {...props} />;
}

function SeparatorRow({ metrics: { r } }: { metrics: MenuMetrics }) {
  const padTB = r(4);
  const lineH = Math.max(1, r(1));
  return (
    <Box style={{ width: "100%", height: padTB * 2 + lineH, "background-opacity": 0, "padding-top": padTB, "padding-bottom": padTB }}>
      <Box style={{ width: "100%", height: lineH, "background-color": "#444444" }} />
    </Box>
  );
}

function rowColor({ item, isCapturing, isFocused }: MenuRowProps): string {
  return item.warn ? WARN_COLOR : item.disabled ? DISABLED_COLOR : isCapturing ? CAPTURE_COLOR : isFocused ? ACCENT : "#ffffff";
}

// The chrome every row shares: the full-width highlight bar, the depth indent, the vertical rhythm.
function rowStyle({ depth, isFocused, metrics: { r, itemPadVert, basePadLeft, indentStep } }: MenuRowProps) {
  return {
    width: "100%",
    "background-color": FOCUS_BAR,
    "background-opacity": isFocused ? 255 : 0,
    "padding-top": itemPadVert,
    "padding-bottom": itemPadVert,
    "padding-left": basePadLeft + depth * indentStep,
    "padding-right": r(4),
  };
}

// An actionCycler is laid out rather than written: name (taking the slack) + a fixed-width element
// at the right edge, arrows pinned to ITS edges and the verb centred between them. The element
// belongs to the CURSOR: an unfocused row is just its name, so a list reads as a column of names
// and only the row you're on offers anything to do. The row is a Box, not a Text, which makes it
// the group member LVGL focuses and the object that takes the row's key/click events.
//
// The MOUSE aims at the cells, not the row: clicking the verb runs it, clicking an arrow steps the
// pick, and clicking anywhere else on the row only moves the cursor there. So a stray click on a
// row can't run something the pointer was never over, which matters precisely because the element
// is invisible until the row is focused.
function ActionCyclerRow(props: MenuRowProps) {
  const { item, isFocused, actionIndex, textRowH, rowRef, onItemKey, onActivate, onFocusRow, onStep } = props;
  const { r, itemFont, itemPadVert, actionRegionW, actionArrowW, actionPadRight } = props.metrics;
  const verb = item.actions?.[actionIndex]?.label ?? "";
  // The row's vertical padding is carried by the CELLS, not the row, so each of them is as tall as
  // the row is. A label is only as tall as its line, so with the padding on the Box the pointer would
  // meet a 21px-tall child over the text and the 29px-tall Box in the strip above and below it, and a
  // hover highlight that changes height as it moves. Padding a label expands its box without moving
  // the text, so this keeps the rows aligned to the pixel with the Text rows around them.
  const cell = {
    "text-color": rowColor(props),
    "font-size": itemFont,
    "background-opacity": 0,
    "padding-top": itemPadVert,
    "padding-bottom": itemPadVert,
  } as const;
  // Texts are created LV_OBJ_FLAG_EVENT_BUBBLE (components/text/text.cpp), so a cell's click would
  // ALSO reach the row's onClick below; each cell stops it.
  const onCell = (run: () => void) => (e: LvEvent) => {
    e?.stopPropagation?.();
    run();
  };
  // No flex-grow on the action element: lv_binding_js's flex pipe
  // (deps/dpf.js/deps/lv_binding_js/src/render/react/core/style/pipe/flex.ts) silently drops
  // `flex-grow` unless the CHILD's own style also says `display: "flex"`, which would turn a label
  // into a flex container. The row leans on `space-between` instead (read off the container, so it
  // needs no such thing) to push the element to its right edge, and the element itself is three
  // EXPLICIT columns (arrow | verb | arrow) summing to its width. Explicit rather than
  // space-between inside, because space-between distributes the remainder and drifts the last item
  // by a pixel as the verb's width changes; fixed columns put the arrows on the same pixel every
  // time. The verb is a content-sized label CENTRED in the middle column rather than a label filling
  // it, so the hover highlight and the hit target are the words themselves, not the whole column.
  return (
    <Box
      innerRef={rowRef}
      style={{
        ...rowStyle(props),
        height: textRowH || itemFont + itemPadVert * 2 + r(3),
        "padding-top": 0, // the cells carry it, so each of them is the full height of the row
        "padding-bottom": 0,
        "padding-right": actionPadRight,
        display: "flex",
        "flex-direction": "row",
        "align-items": "center",
        "justify-content": "space-between",
      }}
      onHoveredStyle={item.disabled ? undefined : ROW_HOVER_STYLE}
      onKey={onItemKey}
      onClick={() => onFocusRow(item)}
    >
      {/* The name fills the row's slack so it, not the Box behind it, is the hover target wherever
          the pointer sits on the left of the row: a clickable child steals LV_STATE_HOVERED from
          its ancestor, so a content-sized name would make the row's bar blink out over the text itself.
          `display: flex` is not decoration: lv_binding_js's flex pipe reads `flex-grow` only off a
          style that also declares it (a label with no children lays nothing out either way). The
          bar is the unfocused row's affordance; a focused row already wears its cursor. */}
      <TextEx
        style={{ ...cell, display: "flex", "flex-grow": 1 }}
        onHoveredStyle={item.disabled || isFocused ? undefined : ROW_HOVER_STYLE}
      >
        {item.label}
      </TextEx>
      {isFocused && (
        <Box style={{ width: actionRegionW, display: "flex", "flex-direction": "row", "align-items": "center", "background-opacity": 0 }}>
          <TextEx
            style={{ ...cell, width: actionArrowW, "text-align": "center" }}
            onHoveredStyle={CELL_HOVER_STYLE}
            onClick={onCell(() => onStep(item, -1))}
          >
            {"<"}
          </TextEx>
          {/* Overflow is clipped by this column (Box resets overflow to hidden), so a verb too long
              for it is cut rather than wrapped onto a second line that would grow the row. */}
          <Box
            style={{
              width: actionRegionW - actionArrowW * 2,
              display: "flex",
              "flex-direction": "row",
              "justify-content": "center",
              "align-items": "center",
              "background-opacity": 0,
            }}
          >
            <TextEx style={cell} onHoveredStyle={CELL_HOVER_STYLE} onClick={onCell(() => onActivate(item))}>
              {verb}
            </TextEx>
          </Box>
          <TextEx
            style={{ ...cell, width: actionArrowW, "text-align": "center" }}
            onHoveredStyle={CELL_HOVER_STYLE}
            onClick={onCell(() => onStep(item, 1))}
          >
            {">"}
          </TextEx>
        </Box>
      )}
    </Box>
  );
}

function PlainRow(props: MenuRowProps) {
  const { item, isCapturing, isOpen, rowRef, onItemKey, onActivate } = props;
  let label: string;
  if (item.kind === "submenu") label = `${item.label} ${isOpen ? "v" : ">"}`;
  else if (isCapturing) {
    const colon = item.label.indexOf(":"); // keep the "<Button>: " head, swap the value for a prompt
    const what = item.capture?.source === "gamepad" ? "button" : "key";
    label = `${colon >= 0 ? item.label.slice(0, colon) : item.label}: Press a ${what}...`;
  } else label = item.label;
  return (
    <TextEx
      ref={rowRef}
      style={{ ...rowStyle(props), "text-color": rowColor(props), "font-size": props.metrics.itemFont }}
      onHoveredStyle={item.disabled ? undefined : ROW_HOVER_STYLE}
      onKey={onItemKey}
      onClick={() => onActivate(item)}
    >
      {label}
    </TextEx>
  );
}
