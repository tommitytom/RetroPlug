// Settings > Packs > Development Packs (docs/downloadable-packs-m4b-design.md section 3): Add Folder... saves the
// folder in config.json and loads it now, its row names the pack it loaded, and Remove from List takes it out of the
// file while the pack stays loaded until the next launch. The runner stages the folder under ui.romDir()/dev.
import { test, expect, ui, navTo, Key } from "ui-harness";
import { createRealBackend } from "../src/realBackend";

const g = globalThis as Record<string, unknown>;
type Status = { loaded: Record<string, string[]> };
const status = (): Status => (g.__rp_packStatus as () => Status)();

function savedPacks(): unknown {
  const be = createRealBackend();
  const bytes = be.readFile(be.configDir() + "/config.json");
  return bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as { packs?: unknown }).packs : undefined;
}

function showDevelopment(): void {
  if (ui.findByText("Add Folder...") != null) return;
  if (ui.findByTextContaining("Development Packs") == null) {
    if (ui.findByTextContaining("Packs") == null) {
      expect(navTo("Settings")).toBeTruthy();
      ui.tapKey(Key.Enter);
      ui.pump(8);
    }
    expect(navTo("Packs")).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(8);
  }
  expect(navTo("Development Packs")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

test("Add Folder... saves and loads a development pack; Remove from List takes it off the list", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const folder = ui.romDir() + "/dev/tsfix/1.0.0";
  showDevelopment();
  g.__rp_openFileBrowser = () => (g.__rp_onFileBrowserResult as (p: string) => void)(folder);
  expect(navTo("Add Folder...")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(40);
  expect(ui.findByTextContaining(`tsfix is loaded from ${folder}.`) != null).toBeTruthy();
  expect(navTo("OK")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(20);
  expect(status().loaded.tsfix).toEqual(["app", "ui"]);
  expect(savedPacks()).toEqual({ development: [folder] });

  showDevelopment();
  // The folder's own row ends in the folder's tail; the pack's row above it also ends in " - loaded".
  expect(navTo("/1.0.0 - loaded")).toBeTruthy();
  if (ui.findByText("Pack: tsfix") == null) {
    ui.tapKey(Key.Enter);
    ui.pump(8);
  }
  expect(ui.findByText("Pack: tsfix") != null).toBeTruthy();
  expect(navTo("Remove from List")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(20);
  expect(savedPacks() === undefined).toBeTruthy();
  expect(status().loaded.tsfix).toEqual(["app", "ui"]); // loaded until the next launch
});
