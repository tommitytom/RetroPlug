// The context menu's pure rules (ui/screens/menu/menuNav): the visible rows, the cursor's moves, an action row's
// verb, the scroll-follow offset and the held direction's timing.
import { test, expect } from "@retroplug/testing";
import type { MenuItem } from "@retroplug/ui/menu";
import { clampAction, flattenMenu, nextRow, repeatDue, scrollTarget, stepAction } from "../../ui/screens/menu/menuNav";

const row = (id: string, extra: Partial<MenuItem> = {}): MenuItem => ({ id, label: id, kind: "action", ...extra });

const tree: MenuItem[] = [
  row("a"),
  row("sub", { kind: "submenu", children: [row("sub-1"), row("deep", { kind: "submenu", children: [row("deep-1")] })] }),
  row("z"),
];

test("only open submenus are walked, each row at its depth", () => {
  const shown = (open: string[]) => flattenMenu(tree, new Set(open)).map((e) => `${e.depth}:${e.item.id}`);
  expect(shown([])).toEqual(["0:a", "0:sub", "0:z"]);
  expect(shown(["sub"])).toEqual(["0:a", "0:sub", "1:sub-1", "1:deep", "0:z"]);
  expect(shown(["sub", "deep"])).toEqual(["0:a", "0:sub", "1:sub-1", "1:deep", "2:deep-1", "0:z"]);
  expect(shown(["deep"])).toEqual(["0:a", "0:sub", "0:z"]); // open inside a closed submenu
});

const entries = flattenMenu(
  [row("off", { disabled: true }), row("a"), row("sep", { kind: "separator" }), row("off2", { disabled: true }), row("b"), row("sep2", { kind: "separator" })],
  new Set(),
);

test("Up and Down skip separators and disabled rows", () => {
  expect(nextRow(entries, 1, 1, true)).toBe(4);
  expect(nextRow(entries, 4, -1, true)).toBe(1);
  expect(nextRow(entries, 3, 1, false)).toBe(4); // the cursor sitting on a disabled row moves off it
});

test("only a fresh press wraps at an edge", () => {
  expect(nextRow(entries, 4, 1, true)).toBe(1);
  expect(nextRow(entries, 1, -1, true)).toBe(4);
  expect(nextRow(entries, 4, 1, false)).toBe(-1);
  expect(nextRow(entries, 1, -1, false)).toBe(-1);
  const none = flattenMenu([row("sep", { kind: "separator" }), row("off", { disabled: true })], new Set());
  expect(nextRow(none, 1, 1, true)).toBe(-1);
  expect(nextRow(none, 1, -1, true)).toBe(-1);
  const one = flattenMenu([row("a")], new Set());
  expect(nextRow(one, 0, 1, true)).toBe(0);
  expect(nextRow(one, 0, 1, false)).toBe(-1);
});

test("an action index steps round its list and stays inside one that shrank", () => {
  expect(stepAction(2, 1, 3)).toBe(0);
  expect(stepAction(0, -1, 3)).toBe(2);
  expect(stepAction(1, 1, 3)).toBe(2);
  expect(clampAction(3, 3)).toBe(2);
  expect(clampAction(1, 3)).toBe(1);
  expect(clampAction(2, 0)).toBe(0);
});

test("the scroll keeps the row near the middle and stops at both ends", () => {
  const at = (index: number) => scrollTarget({ index, count: 20, rowH: 10, viewportH: 55 }); // five whole rows
  expect(at(0)).toBe(0);
  expect(at(2)).toBe(0);
  expect(at(3)).toBe(10);
  expect(at(10)).toBe(80);
  expect(at(19)).toBe(145);
  expect(scrollTarget({ index: 2, count: 3, rowH: 10, viewportH: 55 })).toBe(0); // a list that fits never scrolls
  expect(scrollTarget({ index: 5, count: 10, rowH: 10, viewportH: 5 })).toBe(50); // under one row high
});

test("a held direction repeats after the delay, then once a period, across the tick's wrap", () => {
  expect(repeatDue(1399, 1000, 1000)).toBe(false);
  expect(repeatDue(1400, 1000, 1000)).toBe(true);
  expect(repeatDue(1499, 1000, 1400)).toBe(false);
  expect(repeatDue(1500, 1000, 1400)).toBe(true);
  const since = 0xffffff00;
  expect(repeatDue(0x80, since, since)).toBe(false); // 384 ms on
  expect(repeatDue(0x90, since, since)).toBe(true); // 400 ms on
});
