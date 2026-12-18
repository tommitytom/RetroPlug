// The UI host's staging seam (ui/host/uiHost.ts: `nodeIdOf`, `drivenCart`, `stageNodeMidi`): a menu row that sends a
// message to a console stages it at its own system's node, and at the real cart's node too when this system is the one
// that drives it. Which node is whose is the shell's; WHAT a row sends and when it also reaches the cart is a pack's
// rule. A pack's rows follow it by hand (BlipToaster's settings rows stage the whole settings block at both nodes), so
// this file holds the seam they run through, on a test-local ui contribution, `stagefix`, whose one footer row follows
// that rule. The rows run directly, with no menu model, so the seam is held on its own.
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { composeAppStores, type AppStores } from "../../src/appStores";
import { buildInstanceMenu, type MenuContext } from "../../ui/screens/menu/menuDefs";
import { action, type MenuItem } from "@retroplug/ui/menu";
import { defineUi, type UiHost } from "@retroplug/ui/contribution";
import { commitContributions } from "../../src/contributions/registry";
import { uiRegistry } from "../../ui/contributions/uiRegistries";
import "../_trackfix";
import { toneRom } from "../systems/fixtures";
import { realCartsRegistry } from "../../src/contributions/consoleRegistries";

// The fixture console's real cart, which no shipped half registers: committed here (as
// test/graph/build-graph-role-goldens.test.ts does), so a fixture system drives one and buildGraph places cart-<id>.
commitContributions([
  { registry: realCartsRegistry, pkg: "consolefix", items: [{ platform: "fixture", cartNode: "rp.consolefix.cart" }] },
] as never);

const STAGED = [0xf0, 0x7d, 0x02, 0xf7];
// The host the footer's build last received: a case asks it what drives the cart directly, since a message staged at an
// unplaced node is dropped by the backend and so cannot tell the two rules apart.
let seen: UiHost | null = null;

commitContributions([
  {
    registry: uiRegistry,
    pkg: "stagefix",
    items: [
      defineUi({
        menus: [
          {
            placement: "instance.footer",
            build: (host, sys) => {
              if (!sys) return [];
              seen = host;
              return [
                action("stagefix-stage", "Stage", () => {
                  host.systems.stageNodeMidi(host.systems.nodeIdOf(sys.id), STAGED);
                  const cart = host.systems.drivenCart();
                  if (cart && cart.id === sys.id) host.systems.stageNodeMidi(cart.nodeId, STAGED);
                }),
              ];
            },
          },
        ],
      }),
    ],
  },
]);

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

function boot(paths: string[]): { be: MockBackend; stores: AppStores; ids: number[] } {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  const ids = paths.map((p) => {
    be.seed(p, toneRom());
    return stores.project.systems.addSystem(p)!;
  });
  return { be, stores, ids };
}

/** Run system `id`'s Stage row, built from the store's CURRENT view (a role edit may have rebuilt the system). */
function stage(stores: AppStores, id: number): UiHost {
  const system = stores.project.systems.view().find((s) => s.id === id);
  expect(system !== undefined).toBe(true);
  const row = buildInstanceMenu({ ...ctxOf(stores), system: system! }).items.find(
    (i: MenuItem) => i.id === "stagefix-stage",
  );
  expect(row !== undefined).toBe(true);
  row!.onSelect!();
  return seen!;
}

const nodes = (be: MockBackend): string[] => be.stageNodeMidiCalls.map((c) => c.nodeId);

test("one fixture system stages at its own node and at the cart node it drives", () => {
  const { be, stores, ids } = boot(["/roms/one.rpfix"]);
  const [id] = ids;
  expect(stores.project.systems.view().length).toBe(1);
  const host = stage(stores, id);
  expect(host.systems.drivenCart()).toEqual({ id, nodeId: `cart-${id}` });
  expect(nodes(be)).toEqual([`sys-${id}`, `cart-${id}`]);
  expect(be.stageNodeMidiCalls.every((c) => c.bytes.join() === STAGED.join())).toBe(true);
});

test("with two fixture systems the second stages at its own node only, and the first still drives the cart", () => {
  const { be, stores, ids } = boot(["/roms/first.rpfix", "/roms/second.rpfix"]);
  const [first, second] = ids;
  // The cart belongs to the first fixture system in slot order: the second must not reach it.
  const host = stage(stores, second);
  expect(host.systems.drivenCart()?.id).toBe(first);
  expect(nodes(be)).toEqual([`sys-${second}`]);
  expect(nodes(be).some((n) => n === `cart-${first}` || n === `cart-${second}`)).toBe(false);
  // The first one still drives it: its row reaches both nodes.
  be.stageNodeMidiCalls.length = 0;
  stage(stores, first);
  expect(nodes(be)).toEqual([`sys-${first}`, `cart-${first}`]);
});

test("a system that opts out of the cart stages at its own node only", () => {
  const { be, stores, ids } = boot(["/roms/optout.rpfix"]);
  const [id] = ids;
  stores.project.systems.setRoleConfig(id, "consolefix", { driveRealCart: false });
  const now = stores.project.systems.view()[0].id;
  const host = stage(stores, now);
  expect(host.systems.drivenCart()).toBe(null);
  expect(nodes(be)).toEqual([`sys-${now}`]);
});
