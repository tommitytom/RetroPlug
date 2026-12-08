// Settings > Packs > Available in the real app on the headless display: Check Now fetches a signed index served on
// loopback, the pack it offers installs with its Install button (the newest version, loaded now), and the launch
// cycler writes config.json. The runner stages the archives under ui.romDir() (run-ui-tests.mjs, PACK_FILES).
import { test, expect, ui, navTo, Key, settle } from "ui-harness";
import { createRealBackend } from "../src/realBackend";
import { serveTsfixIndex, pumpUntil } from "./_packIndexFixture";

const g = globalThis as Record<string, unknown>;
type Status = { loaded: Record<string, string[]> };
const status = (): Status => (g.__rp_packStatus as () => Status)();

function savedPacks(): { checkUpdatesAtLaunch?: boolean } | undefined {
  const be = createRealBackend();
  const bytes = be.readFile(be.configDir() + "/config.json");
  return bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as { packs?: never }).packs : undefined;
}

/** Settings > Packs open on the start menu. */
function showPacks(): void {
  if (ui.findByText("Install from File...") != null) return;
  if (ui.findByTextContaining("Packs") == null) {
    expect(navTo("Settings")).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(8);
  }
  expect(navTo("Packs")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

function open(row: string): void {
  expect(navTo(row)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

test("Check Now lists the signed index's pack, Install loads it, and the launch cycler is saved", async () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const served = await serveTsfixIndex(["1.0.0", "1.0.1"]);
  try {
    showPacks();
    open("Available");
    expect(ui.findByText("Index: not checked yet") != null).toBeTruthy();
    expect(ui.findByTextContaining("tsfix 1.0.1") == null).toBeTruthy();

    expect(navTo("Check Now")).toBeTruthy();
    ui.tapKey(Key.Enter);
    await pumpUntil(() => ui.findByText("Index: checked less than a minute ago") != null, "the index check");
    expect(ui.findByTextContaining("tsfix 1.0.1") != null).toBeTruthy();

    open("tsfix 1.0.1");
    expect(ui.findByText("License: MIT") != null).toBeTruthy();
    expect(navTo("Install 1.0.1")).toBeTruthy();
    ui.tapKey(Key.Enter);
    await pumpUntil(() => ui.findByTextContaining("tsfix 1.0.1 is installed and loaded.") != null, "the install");
    expect(navTo("OK")).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(20);

    expect(status().loaded.tsfix).toEqual(["app", "ui"]);
    showPacks();
    expect(ui.findByTextContaining("TS fixture pack 1.0.1 - loaded") != null).toBeTruthy();
    open("Available");
    expect(ui.findByTextContaining("tsfix 1.0.1") == null).toBeTruthy();

    // The cycler sits after Development Packs; Enter steps it Off -> On.
    expect(savedPacks()?.checkUpdatesAtLaunch).toBeFalsy();
    expect(navTo("Check for Updates at Launch")).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(20);
    expect(ui.findByTextContaining("Check for Updates at Launch") != null).toBeTruthy();
    expect(savedPacks()?.checkUpdatesAtLaunch).toBe(true);
  } finally {
    await settle(served.close());
  }
});
