// The Suggested Pack row of a system's menu (docs/downloadable-packs-part5b-plan.md, Task 7): one per cart pack the
// held index has for the system's ROM, none when the ROM's hash is dismissed, and its children.
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { composeAppStores } from "../../src/appStores";
import { buildInstanceMenu, type MenuContext } from "../../ui/screens/menu/menuDefs";
import type { PackOffer } from "../../ui/app/offerState";
import type { PackHint } from "../../ui/app/packHints";
import type { MenuItem } from "@retroplug/ui/menu";
import { lsdjRom } from "../systems/fixtures";

const SHA = "ab".repeat(32);
const member = (id: string, version: string) => ({
  id,
  name: id,
  version,
  license: "MIT",
  source: "https://x.test/" + id,
});

function setup(hint: (path: string) => PackHint | undefined) {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/cool.gb", lsdjRom("LSDJ-V9.4.2"));
  stores.project.systems.loadRom("/roms/cool.gb");
  const offers: PackOffer[] = [];
  const build = (): MenuItem[] => {
    const ctx: MenuContext = {
      stores,
      settings: stores.project.settings(),
      userConfig: stores.userConfig.config(),
      bindings: stores.bindings.resolvedBindings(),
      systems: stores.project.systems.view(),
      recent: stores.recent.view(),
      version: "",
      newProject: () => {},
      loadProject: () => {},
      loadRomAsProject: () => {},
      requestExit: () => {},
      beginSongImport: () => {},
      offerPacks: (o) => void offers.push(o),
      packHints: hint,
    };
    return buildInstanceMenu({ ...ctx, system: ctx.systems[0] }).items;
  };
  return { stores, offers, build };
}

const hint: PackHint = {
  path: "/roms/cool.gb",
  sha: SHA,
  suggestions: [
    { id: "cart", name: "Cart Pack", version: "2.0.0", members: [member("console", "1.0.0"), member("cart", "2.0.0")] },
  ],
};

const native = (): Record<string, unknown> => globalThis as Record<string, unknown>;

test("plugin order: a separator, then the row, last; its children are the set and two actions", () => {
  const { build } = setup((p) => (p === "/roms/cool.gb" ? hint : undefined));
  const items = build();
  expect(items.at(-2)!.id).toBe("inst-sep-suggest");
  const row = items[items.length - 1];
  expect(row.id).toBe("inst-suggest-cart");
  expect(row.label).toBe("Suggested Pack: Cart Pack");
  const kids = row.children!;
  expect(kids.map((k) => k.label)).toEqual([
    "console 1.0.0", "License: MIT", "Source: https://x.test/console",
    "cart 2.0.0", "License: MIT", "Source: https://x.test/cart",
    "Install...", "Don't Suggest for This ROM",
  ]);
});

test("standalone order: the separator and the row sit directly before the exit separator", () => {
  const g = native();
  const was = g.__rp_isStandalone;
  g.__rp_isStandalone = true;
  try {
    const ids = setup(() => hint).build().map((i) => i.id);
    expect(ids.slice(-4)).toEqual(["inst-sep-suggest", "inst-suggest-cart", "inst-sep-exit", "inst-exit"]);
  } finally {
    if (was === undefined) delete g.__rp_isStandalone;
    else g.__rp_isStandalone = was;
  }
});

test("Install... offers that set as one choice, with nothing to run after", () => {
  const { build, offers } = setup(() => hint);
  const install = build().at(-1)!.children!.find((k) => k.label === "Install...")!;
  install.onSelect!();
  expect(offers.length).toBe(1);
  expect(offers[0].choices.map((c) => [c.key, c.label, c.answer])).toEqual([
    ["cart:cart", "Cart Pack 2.0.0", { members: hint.suggestions[0].members }],
  ]);
  expect(offers[0].then).toBe(undefined);
});

test("Don't Suggest for This ROM keeps the hash, and the row is gone", () => {
  const { build, stores } = setup(() => hint);
  build().at(-1)!.children!.find((k) => k.label === "Don't Suggest for This ROM")!.onSelect!();
  expect(stores.userConfig.config().packs.dismissedHints).toEqual([SHA]);
  expect(build().some((i) => i.id.startsWith("inst-suggest-"))).toBe(false);
});

test("no hint, no packHints seam: no row", () => {
  const ids = setup(() => undefined).build().map((i) => i.id);
  expect(ids.some((id) => id.startsWith("inst-suggest-") || id === "inst-sep-suggest")).toBe(false);
});
