// The grid's cells: each system's tile, then the side views open beside it (docs/n8-sd-card-dma-design.md section
// 4.3). Every size and hit test is over the cells, so a side panel takes a place in the layout as a system does.
import { test, expect } from "@retroplug/testing";
import { gridCells, hitTestTile, gridContentSize, SystemLayout } from "../../ui/screens/grid/layout";

const AUTO = SystemLayout.Auto;

test("no side view open: one cell per system, in slot order", () => {
  const cells = gridCells(["a", "b"], () => []);
  expect(cells.map((c) => `${c.kind}:${c.system}:${c.index}`)).toEqual(["system:a:0", "system:b:1"]);
});

test("a side view open beside a system sits right after its tile, keyed by the system's index", () => {
  const cells = gridCells(["a", "b"], (s) => (s === "a" ? ["files"] : []));
  expect(cells.map((c) => (c.kind === "side" ? `side:${c.view}:${c.index}` : `system:${c.system}`))).toEqual([
    "system:a",
    "side:files:0",
    "system:b",
  ]);
  const two = gridCells(["a"], () => ["x", "y"]);
  expect(two.map((c) => c.kind)).toEqual(["system", "side", "side"]);
});

test("one system and its side panel lay out as two cells side by side, and each half hits its own cell", () => {
  const cells = gridCells(["a"], () => ["files"]);
  // count 2 -> 2x1; zoom 2 -> each cell 320x288, the grid 640x288.
  const size = gridContentSize(cells.length, AUTO, 2);
  expect(size.width).toBe(640);
  expect(size.height).toBe(288);
  const win = { width: 640, height: 288 };
  expect(hitTestTile(10, 10, cells.length, AUTO, 2, 2, win)).toBe(0);
  expect(hitTestTile(330, 10, cells.length, AUTO, 2, 2, win)).toBe(1);
});
