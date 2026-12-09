// A ROM a loaded pack carries is picked from the menu's From Installed Packs rows, copied into the user's roms folder
// and loaded from the copy, and the pack's own folder is never written (docs/downloadable-packs-part6-design.md
// section 3). The runner loads consolefix and consolefix-cart (run-ui-tests.mjs, PACK_TESTS); the cart's two ROMs are
// its build's (retroplug-consolefix-cart-pack stages them), so the test reads them from the pack's own folder.
import { test, expect, ui, navTo, Key } from "ui-harness";
import { createRealBackend } from "../src/realBackend";
import { romsRootOf } from "../src/packs/roms/packRomCopy";
import { pumpUntil } from "./_packIndexFixture";

const g = globalThis as Record<string, unknown>;
const be = createRealBackend();

function press(row: string): void {
  expect(navTo(row)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(10);
}

function openMenu(): void {
  ui.tapKey(Key.Esc);
  ui.pump(8);
}

/** Every file under `dir`: relative path to bytes (pack.lock left out, as the native sameTree does). */
function snapshot(dir: string, rel = "", out = new Map<string, string>()): Map<string, string> {
  for (const name of be.listDir(`${dir}${rel ? "/" + rel : ""}`)) {
    if (name.endsWith("/")) {
      snapshot(dir, `${rel ? rel + "/" : ""}${name.slice(0, -1)}`, out);
      continue;
    }
    const path = `${rel ? rel + "/" : ""}${name}`;
    if (path === "pack.lock") continue;
    out.set(path, [...be.readFile(`${dir}/${path}`)!].join(","));
  }
  return out;
}

const bytesOf = (path: string): string => [...be.readFile(path)!].join(",");

test("a pack ROM is copied and loaded, a changed copy is kept, the pack folder never changes", async () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const state = JSON.parse((g.__rp_packState as () => string)()) as { loaded: { id: string; dir: string }[] };
  const cart = state.loaded.find((l) => l.id === "consolefix-cart");
  expect(cart != null).toBeTruthy();
  const dir = cart!.dir;
  const host = JSON.parse((g.__rp_packHost as () => string)()) as { data: string };
  const root = romsRootOf(host.data);
  expect(root !== "").toBeTruthy();
  const copies = `${root}/consolefix-cart`;
  const before = snapshot(dir);
  const packBytes = bytesOf(`${dir}/roms/cartfix-battery.rpfix`);

  // 1. The start menu: the row, its children, and the battery ROM loads from the copy.
  await pumpUntil(() => ui.findByTextContaining("Load From Installed Packs") != null, "the From Installed Packs row");
  press("Load From Installed Packs");
  expect(ui.findByText("Console fixture cart 1.0.0") != null).toBeTruthy();
  expect(ui.findByText("Cart fixture - MIT") != null).toBeTruthy();
  expect(ui.findByText("Cart fixture (battery) - MIT") != null).toBeTruthy();
  press("Cart fixture (battery)");
  await pumpUntil(() => ui.findByTestId("tile-0") != null, "the battery cart's tile");
  expect(bytesOf(`${copies}/cartfix-battery.rpfix`)).toBe(packBytes);

  // 2. Its save lands beside the copy, never in the pack's folder.
  openMenu();
  press("System");
  press("Save SRAM");
  ui.pump(20);
  expect(be.fileExists(`${copies}/cartfix-battery.sav`)).toBeTruthy();
  expect([...snapshot(dir).keys()].some((k) => k.endsWith(".sav"))).toBe(false);

  // 3. A changed copy is never written over: Add picks the next name.
  const changed = new TextEncoder().encode("RPFX\x1a\x01\x01\x00CHANGED ");
  expect(be.writeFileAtomic(`${copies}/cartfix-battery.rpfix`, changed)).toBeTruthy();
  openMenu();
  for (let i = 0; i < 3 && ui.findByText("Add Instance") == null; i++) openMenu();
  press("Add From Installed Packs");
  press("Cart fixture (battery)");
  await pumpUntil(() => ui.findByTestId("tile-1") != null, "the added instance's tile");
  expect(bytesOf(`${copies}/cartfix-battery-1.0.0.rpfix`)).toBe(packBytes);
  expect(bytesOf(`${copies}/cartfix-battery.rpfix`)).toBe([...changed].join(","));

  // The added instance runs from that copy: focus it, and its save lands beside it.
  const tile = ui.findByTestId("tile-1")!;
  ui.clickAt(tile.x + Math.floor(tile.width / 2), tile.y + Math.floor(tile.height / 2));
  ui.pump(10);
  openMenu();
  press("System");
  press("Save SRAM");
  ui.pump(20);
  expect(be.fileExists(`${copies}/cartfix-battery-1.0.0.sav`)).toBeTruthy();

  // 4. The pack's folder is as it was.
  expect([...snapshot(dir)]).toEqual([...before]);
});
