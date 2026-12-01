// Settings > Packs' rows (docs/downloadable-packs-m4b-design.md section 3): the page model as menu items, each pack a
// submenu of its details and its actions, then Install from File... and the Development Packs submenu.
import { test, expect } from "@retroplug/testing";
import { packsMenuItems } from "../../ui/screens/menu/packsMenu";
import type { PackActions } from "../../ui/app/packActions";
import { packSettingsPage } from "../../src/packs/packSettings";
import type { MenuItem } from "@retroplug/ui/menu";

function actions(calls: string[]): PackActions {
  return {
    installFromFile: async () => void calls.push("install"),
    addFolder: async () => void calls.push("add"),
    remove: (id) => void calls.push(`remove ${id}`),
    keep: (id) => void calls.push(`keep ${id}`),
    removeFolder: (dir) => void calls.push(`removeFolder ${dir}`),
  };
}

const shape = (items: readonly MenuItem[]): unknown[] =>
  items.map((i) => ({
    id: i.id,
    label: i.label,
    ...(i.warn ? { warn: true } : {}),
    ...(i.children ? { children: shape(i.children) } : {}),
  }));

test("an empty page: no packs, then the install row and the Development Packs submenu", () => {
  expect(shape(packsMenuItems(packSettingsPage({ rows: [] }, []), actions([])))).toEqual([
    { id: "set-packs-none", label: "(No Packs)" },
    { id: "set-packs-sep", label: "" },
    { id: "set-packs-install", label: "Install from File..." },
    {
      id: "set-packs-dev",
      label: "Development Packs",
      children: [{ id: "set-packs-dev-add", label: "Add Folder..." }],
    },
  ]);
});

test("a pack row opens to its details, a warning row is warned, and each action reaches its call", () => {
  const calls: string[] = [];
  const page = packSettingsPage(
    {
      rows: [{ id: "pa", name: "PA", version: "1.0.0", origin: "installed", status: "loaded", remove: true }],
      state: "state.json: newer",
    },
    ["/w/pb/1.0.0"],
  );
  const items = packsMenuItems(page, actions(calls));
  expect(shape(items)).toEqual([
    {
      id: "set-pack-pa",
      label: "PA 1.0.0 - removed at next launch",
      warn: true,
      children: [
        { id: "set-pack-pa-d0", label: "Status: loaded" },
        { id: "set-pack-pa-d1", label: "Version: 1.0.0" },
        { id: "set-pack-pa-d2", label: "From: installed" },
        { id: "set-pack-pa-d3", label: "Next launch: removed" },
        { id: "set-pack-pa-keep", label: "Keep" },
      ],
    },
    { id: "set-packs-warning", label: "state.json: newer", warn: true },
    { id: "set-packs-sep", label: "" },
    { id: "set-packs-install", label: "Install from File..." },
    {
      id: "set-packs-dev",
      label: "Development Packs",
      children: [
        {
          id: "set-packs-dev-0",
          label: "/w/pb/1.0.0 - not loaded",
          warn: true,
          children: [
            { id: "set-packs-dev-0-d0", label: "Folder: /w/pb/1.0.0" },
            { id: "set-packs-dev-0-d1", label: "Pack: (unknown)" },
            { id: "set-packs-dev-0-d2", label: "Status: not loaded" },
            { id: "set-packs-dev-0-d3", label: "Reason: added since this launch, or not matched to a loaded folder" },
            { id: "set-packs-dev-0-remove", label: "Remove from List" },
          ],
        },
        { id: "set-packs-dev-add", label: "Add Folder..." },
      ],
    },
  ]);
  items[0].children!.find((i) => i.id === "set-pack-pa-keep")!.onSelect!();
  items[3].onSelect!();
  items[4].children![0].children!.find((i) => i.id === "set-packs-dev-0-remove")!.onSelect!();
  items[4].children![1].onSelect!();
  expect(calls).toEqual(["keep pa", "install", "removeFolder /w/pb/1.0.0", "add"]);
});
