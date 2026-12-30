// The context menu's look: its colours, its sizes at a zoom, and the hover styles. Every px is a baseline at zoom=3
// scaled by zoom/3.

export const ACCENT = "#4fc3f7"; // the menu's chrome: its border, its title, a focused row's text, the prompt box
export const FOCUS_BAR = "#14243f"; // the full-width highlight bar behind the focused row
export const CAPTURE_COLOR = "#ffb74d"; // orange: a capture-armed row
export const DISABLED_COLOR = "#666666"; // greyed text for an inert (unavailable-for-this-cart) row
export const WARN_COLOR = "#ffd54f"; // yellow: a warning row (a recent entry whose file is missing)

// Mouse-hover bar: a dimmer navy than the focus bar (FOCUS_BAR), so the row under the pointer reads as
// highlighted but subordinate to the keyboard-selected row. A pre-dimmed colour at full opacity (a
// state-style's background-opacity isn't reliably applied). LVGL toggles it on LV_STATE_HOVERED.
export const ROW_HOVER_STYLE = { "background-color": "#0d1626", "background-opacity": 255 } as const;
// The same idea one level in: an action-cycler's clickable cells (the verb, each arrow) light up under the
// pointer so it's clear the click lands on THEM, not on the row. Brighter than both bars above, since it
// paints on top of the focus bar: these cells only exist on the focused row.
export const CELL_HOVER_STYLE = { "background-color": "#2a4770", "background-opacity": 255 } as const;

const TITLE_FONT_BASE = 16;
const TITLE_REGION_BASE = 36;
const ITEM_FONT_BASE = 18;
const ITEM_PAD_VERT_BASE = 4;
const BASE_PAD_LEFT = 4;
const INDENT_STEP = 16;
const OUTER_PAD_LR_BASE = 8;
const OUTER_PAD_TB_BASE = 6;
// The `<  verb  >` element an "actionCycler" row shows while focused: a fixed-width region pinned to the
// row's right edge, with an arrow column at each end and the verb centred in what's left. Its width depends
// ONLY on the zoom (never on which verb is showing, or which row it is), which is the whole point: the two
// arrows then sit at the same x on every action-cycler row and don't budge as you step through the list.
// Real widgets rather than a padded string. The UI face is monospaced (packages/native/src/fonts/, wired up
// in packages/native/src/lv_conf.h), so spaces WOULD line up today, but then the row would owe its alignment
// to the face, and any future face that isn't monospaced would silently un-align every asset list. These
// widths are geometry: they hold whoever is drawing the glyphs. Capped against the menu width below so a
// narrow menu doesn't squeeze the name column out.
const ACTION_REGION_BASE = 260;
const ACTION_REGION_MAX_FRAC = 0.6;
const ACTION_ARROW_BASE = 22; // one arrow column; the glyph is centred in it, which is its side padding
const ACTION_PAD_RIGHT_BASE = 8; // inset the element's right edge from the highlight bar's

export interface MenuMetrics {
  /** A zoom=3 baseline px at this zoom. */
  r: (px: number) => number;
  titleFont: number;
  titleRegionH: number;
  itemFont: number;
  itemPadVert: number;
  basePadLeft: number;
  indentStep: number;
  outerPadLR: number;
  outerPadTB: number;
  actionRegionW: number;
  actionArrowW: number;
  actionPadRight: number;
}

export function menuMetrics(width: number, zoom: number): MenuMetrics {
  const s = zoom / 3;
  const r = (x: number) => Math.round(x * s);
  const outerPadLR = r(OUTER_PAD_LR_BASE);
  return {
    r,
    titleFont: r(TITLE_FONT_BASE),
    titleRegionH: r(TITLE_REGION_BASE),
    itemFont: r(ITEM_FONT_BASE),
    itemPadVert: r(ITEM_PAD_VERT_BASE),
    basePadLeft: r(BASE_PAD_LEFT),
    indentStep: r(INDENT_STEP),
    outerPadLR,
    outerPadTB: r(OUTER_PAD_TB_BASE),
    actionRegionW: Math.min(r(ACTION_REGION_BASE), Math.round((width - outerPadLR * 2) * ACTION_REGION_MAX_FRAC)),
    actionArrowW: r(ACTION_ARROW_BASE),
    actionPadRight: r(ACTION_PAD_RIGHT_BASE),
  };
}
