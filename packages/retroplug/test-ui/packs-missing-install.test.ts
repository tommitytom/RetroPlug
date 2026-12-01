// The Missing Packs notice's Install from File... (docs/downloadable-packs-m4b-design.md section 3): a project naming
// the TS fixture pack's role loads with the notice, the notice installs the pack's archive, and the role comes alive,
// so the system's menu no longer marks it missing. The runner stages the archive under ui.romDir().
import { test, expect, ui, navTo, Key } from "ui-harness";
import { createRealBackend } from "../src/realBackend";

const g = globalThis as Record<string, unknown>;
type Status = { loaded: Record<string, string[]> };
const status = (): Status => (g.__rp_packStatus as () => Status)();

test("the notice installs the missing pack, and its role is placed", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const be = createRealBackend();
  const project = ui.romDir() + "/rp-needs-tsfix.rplg";
  const doc = {
    schemaVersion: "4",
    settings: {},
    systems: [
      { platform: "gb", core: "sameboy", embeddedRom: "mgb",
        roles: [{ kind: "sameboy", config: {} }, { kind: "mgb", config: {} }, { kind: "tsfix", config: {} }],
        provenance: { roles: { tsfix: { id: "tsfix", name: "TS fixture pack" } } } },
    ],
  };
  expect(be.writeFile(project, new TextEncoder().encode(JSON.stringify(doc)))).toBeTruthy();
  ui.fileDrop(project, 0, 0);
  ui.pump(40);
  expect(ui.findByText("Missing Packs") != null).toBeTruthy();
  expect(ui.findByTextContaining("TS fixture pack: 1 role") != null).toBeTruthy();

  g.__rp_openFileBrowser = () =>
    (g.__rp_onFileBrowserResult as (p: string) => void)(ui.romDir() + "/tsfix-1.0.0.rppack");
  expect(navTo("Install from File...")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(40);
  expect(ui.findByTextContaining("tsfix 1.0.0 is installed and loaded.") != null).toBeTruthy();
  expect(navTo("OK")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(30);
  expect(ui.findByText("Missing Packs") == null).toBeTruthy();
  expect(status().loaded.tsfix).toEqual(["app", "ui"]);

  ui.tapKey(Key.Esc); // the system's menu
  ui.pump(10);
  expect(ui.findByTextContaining("New Project") != null).toBeTruthy(); // the menu is open
  expect(ui.findByTextContaining("pack missing [!]") == null).toBeTruthy();
  ui.tapKey(Key.Esc);
  ui.pump(10);
});
