// CHARACTERIZATION of the asset Export / Replace file actions, on trackfix's Patches (the shared AssetMenuSpec path).
//
// Every cart's asset rows are built by one spec: browse -> read -> validate -> build the override -> persist. The menu
// suites assert row IDS and labels, the systems suites reach past the menu via setRoleConfig, and no other UI test
// drives asset Export/Replace through the file browser, so this file pins BEHAVIOUR, not structure: what bytes land on
// disk, what override is recorded, and as much as anything what happens on the malformed inputs, since a silent
// `return` is this code's entire error-handling strategy and a refactor that turned one into a throw or a write would
// look green everywhere else. The cart kinds (an inline theme, a .chr font bank, a kit bank) are
// risa's pack's (risa's repo, test/cli/asset-files.test.ts).
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { composeAppStores, type AppStores } from "../../src/appStores";
import { buildInstanceMenu } from "../../ui/screens/menu/menuDefs";
import type { MenuAction, MenuItem } from "@retroplug/ui/menu";
import { commitTrackfixUi, decodePatch, encodePatch, trackfixRom } from "../_trackfix";
import { menuCtx } from "./_menuCtx";

commitTrackfixUi();

// Export browses fire-and-forget; flush the microtask chain browseThen kicks off.
const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

const kids = (items: MenuItem[], id: string): MenuItem[] => {
  const sm = items.find((i) => i.id === id);
  return sm && sm.kind === "submenu" ? sm.children ?? [] : [];
};
const verbs = (items: MenuItem[], id: string): MenuAction[] => {
  const row = items.find((i) => i.id === id);
  return row && row.kind === "actionCycler" ? row.actions ?? [] : [];
};


const ROM_PATH = "/roms/fix.rpfix";

type Harness = {
  be: MockBackend;
  stores: AppStores;
  /** A verb on a patch row, e.g. fire(0, "export"). */
  fire(slot: number, verb: string): Promise<void>;
  overrides(): { type: string; slot: number; name?: string; path?: string }[];
};

function boot(): Harness {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed(ROM_PATH, trackfixRom("TRAKFIX1"));
  stores.project.systems.addSystem(ROM_PATH);
  // Re-read the system every time rather than capturing it: replace ends in a reload, which rebuilds in place under a
  // NEW id, so a captured id goes stale after the first Replace. The menu has the same property.
  const sys = () => stores.project.systems.view()[0];
  const items = (): MenuItem[] => buildInstanceMenu({ ...menuCtx(stores), system: sys() }).items;
  return {
    be,
    stores,
    async fire(slot, verb) {
      const sub = kids(kids(items(), "inst-trackfix"), "trackfix-patchs");
      const v = verbs(sub, `trackfix-patch-${slot}`).find((a) => a.id === `trackfix-patch-${slot}-${verb}`);
      expect(v != null, `patch ${slot} has a ${verb} verb`).toBeTruthy();
      v!.onSelect!();
      await flush(); // browseThen resolves through a promise chain, for Replace as much as for Export
    },
    overrides() {
      const cfg = sys().roles.find((r) => r.kind === "trackfix-assets")?.config;
      const raw = (cfg as { overrides?: unknown } | undefined)?.overrides;
      return Array.isArray(raw) ? (raw as ReturnType<Harness["overrides"]>) : [];
    },
  };
}

// ---- Export ---------------------------------------------------------------------------------------

test("Export writes the base ROM's patch as a readable .tfpatch named for the slot", async () => {
  const h = boot();
  h.be.queueBrowse("/out/p0.tfpatch");
  await h.fire(0, "export");

  const written = h.be.readFile("/out/p0.tfpatch");
  expect(written != null, "a file was written").toBeTruthy();
  expect(decodePatch(written!)?.name, "the base patch's own name").toBe("SQR");
  const dialog = h.be.fileBrowserCalls[h.be.fileBrowserCalls.length - 1];
  expect(dialog.saving).toBe(true);
  expect(dialog.defaultName).toBe("SQR.tfpatch");
});

// Patches are linked by path, and the export branch reads the link. Covering only the base would leave the override
// branch free to silently fall back to the ROM.
test("Export of an OVERRIDDEN patch returns the linked file, not the ROM's", async () => {
  const h = boot();
  h.be.seed("/link/custom.tfpatch", encodePatch("MINE"));
  h.be.queueBrowse("/link/custom.tfpatch");
  await h.fire(0, "replace");
  expect(h.overrides().some((o) => o.type === "patch" && o.slot === 0), "the override took").toBeTruthy();

  h.be.queueBrowse("/out/roundtrip.tfpatch");
  await h.fire(0, "export");
  const out = h.be.readFile("/out/roundtrip.tfpatch");
  expect(out != null, "the override round-tripped").toBeTruthy();
  expect(decodePatch(out!)?.name, "the name came from the linked file").toBe("MINE");
});

// A linked file is a path, and the user is free to move it afterwards. Export then falls back to a patch built from
// the row's own label (this cart has no bank to copy), as the LSDj copy of these actions falls back to the ROM's. It
// used to write nothing at all, silently.
test("Export of an override whose linked file is GONE falls back to the base ROM", async () => {
  const h = boot();
  h.be.seed("/link/moved.tfpatch", encodePatch("GONE"));
  h.be.queueBrowse("/link/moved.tfpatch");
  await h.fire(0, "replace");
  h.be.deleteFile("/link/moved.tfpatch"); // the user moved it after linking

  h.be.queueBrowse("/out/stale.tfpatch");
  await h.fire(0, "export");
  const out = h.be.readFile("/out/stale.tfpatch");
  expect(out != null, "a patch is written rather than nothing").toBeTruthy();
  expect(decodePatch(out!) != null, "and it is a whole, valid .tfpatch").toBe(true);
  expect(decodePatch(out!)!.name, "the base ROM's patch, not the dead link's").toBe("SQR");
});

// ---- Replace --------------------------------------------------------------------------------------

test("Replace records an override BY PATH and leaves the .rpfix on disk untouched", async () => {
  const h = boot();
  const before = h.be.readFile(ROM_PATH)!;
  h.be.seed("/link/good.tfpatch", encodePatch("GOOD"));
  h.be.queueBrowse("/link/good.tfpatch");
  await h.fire(1, "replace");

  const ov = h.overrides().find((o) => o.type === "patch" && o.slot === 1);
  expect(ov != null, "an override was recorded").toBeTruthy();
  expect(ov!.path, "patches are linked by path, never inlined").toBe("/link/good.tfpatch");
  expect(ov!.name, "named for the file's own patch name").toBe("GOOD");
  expect([...h.be.readFile(ROM_PATH)!], "the base ROM is never written").toEqual([...before]);
});

// Every rejection path. A silent `return` is this code's whole error strategy, so each of these asserts the ABSENCE of
// an override, the only observable the caller gets.
test("Replace rejects a wrong-magic file, a wrong-size file and an empty one, silently", async () => {
  const h = boot();

  const wrongMagic = encodePatch("BAD!");
  wrongMagic[0] = 0x58;
  h.be.seed("/link/magic.tfpatch", wrongMagic);
  h.be.queueBrowse("/link/magic.tfpatch");
  await h.fire(0, "replace");
  expect(h.overrides().length, "a wrong magic records nothing").toBe(0);

  h.be.seed("/link/short.tfpatch", encodePatch("SHRT").subarray(0, 6)); // a truncated file
  h.be.queueBrowse("/link/short.tfpatch");
  await h.fire(0, "replace");
  expect(h.overrides().length, "a wrong-size file records nothing").toBe(0);

  h.be.seed("/link/empty.tfpatch", new Uint8Array(0));
  h.be.queueBrowse("/link/empty.tfpatch");
  await h.fire(0, "replace");
  expect(h.overrides().length, "an empty file records nothing").toBe(0);
});

test("Replace on a slot that already has an override replaces it rather than stacking", async () => {
  const h = boot();
  h.be.seed("/link/a.tfpatch", encodePatch("AAAA"));
  h.be.seed("/link/b.tfpatch", encodePatch("BBBB"));
  h.be.queueBrowse("/link/a.tfpatch");
  await h.fire(0, "replace");
  h.be.queueBrowse("/link/b.tfpatch");
  await h.fire(0, "replace");

  const patches = h.overrides().filter((o) => o.type === "patch" && o.slot === 0);
  expect(patches.length, "one override per slot").toBe(1);
  expect(patches[0].path).toBe("/link/b.tfpatch");
});

test("a cancelled browse records nothing and writes nothing", async () => {
  const h = boot();
  h.be.queueBrowse(null); // the user cancelled the dialog
  await h.fire(0, "replace");
  expect(h.overrides().length, "cancel is not an edit").toBe(0);

  h.be.queueBrowse(null);
  await h.fire(0, "export");
  expect(h.be.readFile("/out/never.tfpatch")).toBe(null);
});

// ---- Add and Delete -------------------------------------------------------------------------------

// The Patches list's "Add..." row (four slots, two of them the base ROM's).
const addRow = (h: Harness) => {
  const system = h.stores.project.systems.view()[0];
  const inst = buildInstanceMenu({ ...menuCtx(h.stores), system }).items;
  return kids(kids(inst, "inst-trackfix"), "trackfix-patchs").find((i) => i.id === "trackfix-patch-add")!;
};
const add = async (h: Harness, name: string): Promise<void> => {
  h.be.seed(`/link/${name}.tfpatch`, encodePatch(name));
  h.be.queueBrowse(`/link/${name}.tfpatch`);
  (addRow(h) as { onSelect: () => void }).onSelect();
  await flush();
};
const linked = (h: Harness) => h.overrides().map((o) => [o.slot, o.name, o.path]);

test("Add... links the picked file into the first free slot, and opens no dialog when every slot is used", async () => {
  const h = boot();
  await add(h, "ADD1");
  await add(h, "ADD2");
  expect(linked(h)).toEqual([
    [2, "ADD1", "/link/ADD1.tfpatch"],
    [3, "ADD2", "/link/ADD2.tfpatch"],
  ]);

  const dialogs = h.be.fileBrowserCalls.length;
  (addRow(h) as { onSelect: () => void }).onSelect();
  await flush();
  expect(h.be.fileBrowserCalls.length).toBe(dialogs);
});

test("Delete records an erase over a base slot, and only drops the override on a slot the base ROM lacks", async () => {
  const h = boot();
  await add(h, "ADD1");
  await h.fire(2, "delete");
  expect(h.overrides()).toEqual([]);

  await h.fire(0, "delete");
  expect(h.overrides() as unknown[]).toEqual([{ type: "patch", slot: 0, name: "", erase: true }]);
});
