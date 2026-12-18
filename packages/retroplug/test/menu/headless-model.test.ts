// @rp-test-product desktop
// The headless menu model (ui/headless/menuModel.ts, docs/downloadable-packs-part6b1-plan.md): the instance menu
// buildInstanceMenu composes, as data, and its rows run the way Menu.tsx runs them, over MockBackend. It runs on
// trackfix (commitTrackfixUi) and on a test-local contribution `menufix` whose footer rows give what trackfix has no
// row for: a node MIDI stage, a cycler, a disabled row and two prompts. The CLI leg is
// tools/fixtures/ts-harness-console/tests/menu-model.test.ts.
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { composeAppStores, type AppStores } from "../../src/appStores";
import { buildInstanceMenu, type MenuContext } from "../../ui/screens/menu/menuDefs";
import { headlessMenu } from "../../ui/headless/menuModel";
import type { MenuNode } from "../../src/menuModelTypes";
import { action, cycler, type MenuItem } from "@retroplug/ui/menu";
import { defineUi } from "@retroplug/ui/contribution";
import { commitContributions } from "../../src/contributions/registry";
import { uiRegistry } from "../../ui/contributions/uiRegistries";
import { commitTrackfixUi, decodePatch, trackfixRom } from "../_trackfix";
import { projectCart, setN8LinkClient } from "@retroplug/n8/ui";
import { importHost } from "../../ui/host/uiHost";
import { setLaunchpadClient } from "@retroplug/launchpad/ui";
import { roleConfig } from "@retroplug/core/systemRoles";
import { stubNesRom } from "../_stubNes";

commitTrackfixUi();

// recorded-cases.ts exports the same builder, but importing it commits trackfix's ui a second time.
function ctxOf(stores: AppStores): MenuContext {
  return {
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
  };
}

// The stores of the case running: the zoom row writes a project setting through them.
let stores_: AppStores;
let level = 0;
let offRan = false;
let named: string | null = null;
let sure: string | null = null;

commitContributions([
  {
    registry: uiRegistry,
    pkg: "menufix",
    items: [
      defineUi({
        menus: [
          {
            placement: "instance.footer",
            build: (host, sys) =>
              sys
                ? [
                    action("menufix-stage", "Stage", () =>
                      host.systems.stageNodeMidi(host.systems.nodeIdOf(sys.id), [0xf0, 0x7d, 0x01, 0xf7])),
                    action("menufix-later", "Later", () => {
                      void (async () => {
                        for (let i = 0; i < 4; i++) await Promise.resolve();
                        host.systems.stageNodeMidi(host.systems.nodeIdOf(sys.id), [0xf8]);
                      })();
                    }),
                    cycler("menufix-level", "Level", ["A", "B", "C"], level, (n) => {
                      level = n;
                    }),
                    action("menufix-zoom", "Zoom", () => {
                      stores_.project.setZoom(stores_.project.settings().zoom === 2 ? 3 : 2);
                    }),
                    action("menufix-off", "Off", () => {
                      offRan = true;
                    }, true),
                    {
                      id: "menufix-name",
                      label: "Name",
                      kind: "prompt",
                      prompt: {
                        title: "Name",
                        initial: "x",
                        casing: "upper",
                        filter: (ch: string) => /[A-Z-]/.test(ch),
                        onConfirm: (v: string) => {
                          named = v;
                          return v.length > 4 ? "too long" : null;
                        },
                      },
                    },
                    {
                      id: "menufix-sure",
                      label: "Sure",
                      kind: "prompt",
                      prompt: {
                        title: "Sure?",
                        initial: "keep",
                        confirm: true,
                        onConfirm: (v: string) => {
                          sure = v;
                          return null;
                        },
                      },
                    },
                  ]
                : [],
          },
        ],
      }),
    ],
  },
]);

function boot(name: string): { be: MockBackend; stores: AppStores; id: number; menu: ReturnType<typeof headlessMenu> } {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed(`/roms/${name}.rpfix`, trackfixRom("TRAKFIX1"));
  const id = stores.project.systems.addSystem(`/roms/${name}.rpfix`)!;
  stores_ = stores;
  return { be, stores, id, menu: headlessMenu(stores) };
}

/** The error message a run is refused with: a rejection that is not an Error is itself a failure. */
async function refusal(run: Promise<unknown>): Promise<string> {
  try {
    await run;
  } catch (e) {
    return (e as Error).message;
  }
  return "(the run was not refused)";
}

const rowOf = (items: readonly MenuNode[], id: string): MenuNode | undefined => {
  for (const i of items) {
    if (i.id === id) return i;
    const below = i.children ? rowOf(i.children, id) : undefined;
    if (below) return below;
  }
  return undefined;
};

// A new MenuItem key fails the typecheck here until the test (and the serialiser) decide on it.
const DATA_KEYS = [
  "id", "label", "kind", "children", "actions", "keepOpen", "disabled", "prompt", "warn",
] as const satisfies readonly (keyof MenuItem)[];
type Callbacks = "onSelect" | "onCycle" | "onCoarseStep" | "onOpen" | "capture" | "onDelete";
// Every MenuItem key is a data key or a callback the model leaves out: a new key is a compile error here.
const _exhaustive: [Exclude<keyof MenuItem, (typeof DATA_KEYS)[number] | Callbacks>] extends [never] ? true : never =
  true;
void _exhaustive;

function compare(node: MenuNode, item: MenuItem): void {
  expect(node.id).toBe(item.id);
  expect(node.label).toBe(item.label);
  expect(node.kind).toBe(item.kind);
  for (const key of Object.keys(node)) expect((DATA_KEYS as readonly string[]).includes(key)).toBe(true);
  expect(node.disabled === true).toBe(item.disabled === true);
  expect("disabled" in node).toBe(item.disabled === true);
  expect(node.keepOpen === true).toBe(item.keepOpen === true);
  expect("keepOpen" in node).toBe(item.keepOpen === true);
  expect(node.warn === true).toBe(item.warn === true);
  expect("warn" in node).toBe(item.warn === true);
  expect(node.children?.length).toBe(item.children?.length);
  item.children?.forEach((c, i) => compare(node.children![i], c));
  expect(node.actions?.length).toBe(item.actions?.length);
  item.actions?.forEach((a, i) => {
    const v = node.actions![i];
    expect(v.id).toBe(a.id);
    expect(v.label).toBe(a.label);
    expect(v.keepOpen).toBe(a.keepOpen === true ? true : undefined);
    expect("keepOpen" in v).toBe(a.keepOpen === true);
  });
  const p = item.prompt;
  expect(node.prompt === undefined).toBe(p === undefined);
  if (p && node.prompt) {
    expect(node.prompt.title).toBe(p.title);
    expect(node.prompt.initial).toBe(p.initial);
    expect(node.prompt.hint).toBe(p.hint);
    expect(node.prompt.casing).toBe(p.casing);
    expect(node.prompt.confirm).toBe(p.confirm === true ? true : undefined);
    expect("confirm" in node.prompt).toBe(p.confirm === true);
  }
}

test("instance mirrors buildInstanceMenu field for field, a flag present only when true", () => {
  const { be, stores, id, menu } = boot("mirror");
  const system = stores.project.systems.view().find((s) => s.id === id)!;
  const real = buildInstanceMenu({ ...ctxOf(stores), version: be.version(), system });
  const snap = menu.instance(id);
  expect(snap.title).toBe(real.title);
  expect(snap.items.length).toBe(real.items.length);
  expect(snap.items.length > 5).toBe(true);
  snap.items.forEach((n, i) => compare(n, real.items[i]));
  expect(rowOf(snap.items, "menufix-off")?.disabled).toBe(true);
  expect(rowOf(snap.items, "menufix-sure")?.prompt?.confirm).toBe(true);
});

test("projectSettings shows a row's write to the project's settings, and a plain read changes none", async () => {
  const { stores, id, menu } = boot("projset");
  const before = menu.projectSettings();
  expect(typeof before).toBe("object");
  menu.instance(id);
  expect(menu.projectSettings()).toEqual(before);
  await menu.select(id, "menufix-zoom");
  const after = menu.projectSettings();
  expect(after.zoom).toBe(stores.project.settings().zoom);
  expect(JSON.stringify(after) === JSON.stringify(before)).toBe(false);
  // A copy: writing it does not reach the store.
  after.zoom = 99;
  expect(stores.project.settings().zoom === 99).toBe(false);
});

test("select runs a verb by its id, and an action cycler's row by its first verb", async () => {
  const { stores, id, menu } = boot("verbs");
  expect(rowOf(menu.instance(id).items, "trackfix-wave-1")?.label.includes("*")).toBe(false);
  const r = await menu.select(id, "trackfix-wave-1");
  expect(r.keepOpen).toBe(true);
  expect(r.system).toBe(id);
  expect(rowOf(menu.instance(id).items, "trackfix-wave-1")?.label).toBe("[1] SAW *");
  const sys = stores.project.systems.view().find((s) => s.id === id)!;
  const config = roleConfig(sys.roles, "trackfix-assets") as { settings?: { wave?: number } };
  expect(config.settings?.wave).toBe(1);
  const back = await menu.select(id, "trackfix-wave-0-select");
  expect(back.keepOpen).toBe(true);
  expect(rowOf(menu.instance(id).items, "trackfix-wave-1")?.label).toBe("[1] SAW");
  expect(rowOf(menu.instance(id).items, "trackfix-wave-0")?.label).toBe("[0] SINE *");
});

test("an Export answers its dialog from browse, and records the dialog", async () => {
  const { be, id, menu } = boot("export");
  const r = await menu.select(id, "trackfix-patch-0-export", { browse: "/out/p0.tfpatch" });
  expect(r.keepOpen).toBe(false);
  expect(r.dialogs.length).toBe(1);
  expect(r.dialogs[0].title).toBe("Export patch 0");
  expect(r.dialogs[0].patterns).toEqual(["*.tfpatch"]);
  expect(r.dialogs[0].saving).toBe(true);
  expect(r.dialogs[0].defaultName).toBe("SQR.tfpatch");
  const bytes = be.readFile("/out/p0.tfpatch");
  expect(bytes === null).toBe(false);
  expect(decodePatch(bytes!) === null).toBe(false);
});

test("a cancelled dialog, or one with no answer left, writes nothing", async () => {
  const { be, id, menu } = boot("cancel");
  const before = be.paths();
  const a = await menu.select(id, "trackfix-patch-0-export", { browse: null });
  expect(a.dialogs.length).toBe(1);
  const b = await menu.select(id, "trackfix-patch-0-export");
  expect(b.dialogs.length).toBe(1);
  expect(be.fileExists("/out/p0.tfpatch")).toBe(false);
  expect(be.paths()).toEqual(before);
});

test("cycle steps a cycler both ways, and select steps it forward", async () => {
  level = 0;
  const { id, menu } = boot("cycle");
  const label = () => rowOf(menu.instance(id).items, "menufix-level")?.label;
  expect(label()).toBe("Level: A");
  const up = await menu.cycle(id, "menufix-level", 1);
  expect(up.keepOpen).toBe(true);
  expect(label()).toBe("Level: B");
  expect((await menu.cycle(id, "menufix-level", -1)).keepOpen).toBe(true);
  expect(label()).toBe("Level: A");
  expect((await menu.select(id, "menufix-level")).keepOpen).toBe(true);
  expect(label()).toBe("Level: B");
});

test("confirm types the value through the prompt's casing and filter, and answers its error", async () => {
  const { id, menu } = boot("confirm");
  const ok = await menu.confirm(id, "menufix-name", "ab-c!");
  expect(named).toBe("AB-C");
  expect(ok.error).toBe(null);
  const bad = await menu.confirm(id, "menufix-name", "abcdef");
  expect(bad.error).toBe("too long");
  await menu.confirm(id, "menufix-name", "-".repeat(60));
  expect(named?.length).toBe(48);
  const yes = await menu.confirm(id, "menufix-sure", "ignored");
  expect(sure).toBe("keep");
  expect(yes.error).toBe(null);
});

test("staged MIDI is recorded with its node id, and still reaches the backend", async () => {
  const { be, id, menu } = boot("stage");
  const r = await menu.select(id, "menufix-stage");
  const want = { nodeId: `sys-${id}`, bytes: [0xf0, 0x7d, 0x01, 0xf7] };
  expect(r.staged).toEqual([want]);
  expect(be.stageNodeMidiCalls[be.stageNodeMidiCalls.length - 1]).toEqual(want);
  const later = await menu.select(id, "menufix-later");
  expect(later.staged).toEqual([{ nodeId: `sys-${id}`, bytes: [0xf8] }]);
});

test("an absent row, a disabled one, a prompt selected and an action cycled are refused, naming the id", async () => {
  offRan = false;
  const { id, menu } = boot("refuse");
  expect(await refusal(menu.select(id, "no-such-row")).then((m) => m.includes("no-such-row"))).toBe(true);
  expect(await refusal(menu.select(id, "menufix-off")).then((m) => m.includes("menufix-off"))).toBe(true);
  expect(await refusal(menu.select(id, "menufix-name")).then((m) => m.includes("menufix-name"))).toBe(true);
  expect(await refusal(menu.cycle(id, "menufix-stage", 1)).then((m) => m.includes("menufix-stage"))).toBe(true);
  expect(await refusal(menu.confirm(id, "menufix-stage", "x")).then((m) => m.includes("menufix-stage"))).toBe(true);
  expect(offRan).toBe(false);
});

test("the anchored system is followed across a rebuild", async () => {
  const { be, stores, id, menu } = boot("rebuild");
  const r = await menu.select(id, "trackfix-patch-0-delete");
  const now = stores.project.systems.view()[0].id;
  expect(r.system).toBe(now);
  expect(now === id).toBe(false);
  expect(menu.instance(id).title).toBe(menu.instance(now).title);
  expect(rowOf(menu.instance(id).items, "trackfix-patch-rom")?.disabled).toBeFalsy();
  const patched = await menu.confirm(now, "trackfix-patch-rom", "");
  expect(patched.error).toBe(null);
  expect(be.readFile("/roms/rebuild.rpfix")![7]).toBe(1);
});

test("the shell's own file rows browse through the model's dialogs too", async () => {
  const { be, stores, id, menu } = boot("swap");
  const before = stores.project.systems.view()[0].id;
  const none = await menu.select(id, "sys-swaprom", { browse: null });
  expect(none.dialogs.length).toBe(1);
  expect(none.dialogs[0].title).toBe("Swap ROM (keep SRAM)");
  expect(none.system).toBe(before);
  be.seed("/roms/swap-2.rpfix", trackfixRom("TRAKFIX1"));
  const done = await menu.select(id, "sys-swaprom", { browse: "/roms/swap-2.rpfix" });
  expect(done.dialogs.length).toBe(1);
  expect(done.system).toBe(stores.project.systems.view()[0].id);
  expect(done.system === before).toBe(false);
});

test("the model reaches no N8 or Launchpad client while it builds and runs the menu", async () => {
  const g = globalThis as Record<string | symbol, unknown>;
  const key = Symbol.for("plugin");
  const was = g[key];
  const calls: string[] = [];
  g[key] = {
    __rpcSend: (req: { method: string }) => {
      calls.push(req.method);
      throw new Error("no native backend in this test");
    },
  };
  // The device modules latch their first answer; an earlier case latched none, so unlatch them or this case would
  // see no probe whatever the model pinned.
  setN8LinkClient(undefined);
  setLaunchpadClient(undefined);
  try {
    const { be, stores, id, menu } = boot("devices");
    menu.instance(id);
    be.seed("/roms/devices.nes", stubNesRom());
    const nes = stores.project.systems.addSystem("/roms/devices.nes")!;
    menu.instance(nes);
    // The stub NES drives the N8's cart, so there is a cart for the model to not probe.
    expect(projectCart(importHost(stores.backend, stores.project.systems))!.nodeId).toBe(`cart-${nes}`);
    await menu.select(id, "trackfix-patch-0-export", { browse: "/out/d.tfpatch" });
    expect(calls.filter((m) => /^(n8|launchpad)/.test(m))).toEqual([]);
    expect(g.__rp_n8LinkClient).toBe(null);
    expect(g.__rp_launchpadClient).toBe(null);
  } finally {
    g[key] = was;
    setN8LinkClient(undefined);
    setLaunchpadClient(undefined);
  }
});
