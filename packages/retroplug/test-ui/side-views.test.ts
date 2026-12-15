// A side view opening or closing beside a system's tile (docs/n8-sd-card-dma-design.md section 4.3): the panel takes
// the cell right after its own tile, and every other tile keeps its React identity. A remounted tile reopens every
// tile view's session, so a counting tile view is the proof: system 1's session is opened once, and stays so across
// the panel opening and closing beside system 0. (lv_binding_js appends a slot a render adds mid-list, so the grid
// places each cell absolutely and keys it by what it shows.)
import { test, expect, ui, navTo, Key } from "ui-harness";

type NamedAddition = { registry: string; pkg: string; items: unknown[] };
const commit = (additions: NamedAddition[]): void =>
  ((globalThis as Record<string, unknown>).__rp_commitUiContributions as (a: NamedAddition[]) => void)(additions);

test("a side panel opens right after its tile and no other tile or panel remounts", () => {
  const opened: number[] = [];
  let beside: readonly number[] = [];
  const listeners = new Set<() => void>();
  const openFor = {
    get: () => beside,
    subscribe: (cb: () => void) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
  };
  const setBeside = (ids: readonly number[]): void => {
    beside = ids;
    for (const cb of [...listeners]) cb();
    ui.pump(20);
  };

  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  commit([{
    registry: "views",
    pkg: "sidefixture",
    items: [
      {
        id: "sidefixture-count",
        label: "Count",
        placement: "tile",
        when: () => true,
        body: { kind: "readout", open: (_host: unknown, id: number) => (opened.push(id), null) },
      },
      {
        id: "sidefixture-panel", label: "Panel", placement: "side", openFor,
        body: { kind: "readout", open: () => null },
      },
    ],
  }]);
  ui.pump(10);

  expect(navTo("Load mGB")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(20);
  ui.tapKey(Key.Esc);
  ui.pump(10);
  expect(navTo("Duplicate Instance")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(20);
  const t0 = ui.findByTestId("tile-0")!;
  const t1 = ui.findByTestId("tile-1")!;
  expect(t0 != null && t1 != null).toBeTruthy();
  const ids = [...new Set(opened)];
  expect(ids.length).toBe(2);
  const [first, second] = ids;
  const opensOfSecond = (): number => opened.filter((id) => id === second).length;
  const before = opensOfSecond();
  expect(before > 0).toBeTruthy();
  expect(ui.findByTestId("side-sidefixture-panel-0")).toBe(null);

  // The panel opens beside system 0: it sits right after tile 0 (three cells, a 2x2 grid), and system 1's tile moved
  // to the next row without being remounted.
  setBeside([first]);
  const panel = ui.findByTestId("side-sidefixture-panel-0");
  expect(panel != null).toBeTruthy();
  const a = ui.findByTestId("tile-0")!;
  const c = ui.findByTestId("tile-1")!;
  expect(panel!.y).toBe(a.y);
  expect(panel!.x > a.x).toBeTruthy();
  expect(c.y > a.y).toBeTruthy();
  expect(opensOfSecond()).toBe(before);

  // Closing it takes the cell away, again without touching system 1.
  setBeside([]);
  expect(ui.findByTestId("side-sidefixture-panel-0")).toBe(null);
  expect(ui.findByTestId("tile-1")!.y).toBe(ui.findByTestId("tile-0")!.y);
  expect(opensOfSecond()).toBe(before);
});
