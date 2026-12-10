// The carts' half of the protocol node table's checks (graph/protocol-nodes.test.ts holds the shell's, over every
// package's entries but the carts'): risa's entry names exactly the ports its node module declares, in the direction
// buildGraph wires it, and its role kind is placed as a type the script-node bundle registers. The checks as
// protocol-nodes.test.ts ran them over the whole table before 81f58bc96. A cart file: it leaves with its cart.
import { cartProtocolNodes } from "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import type { DefinedNode } from "@retroplug/core/defineNode";
import { protocolNodes, roleNodes, protocolNodeOf, type ProtocolNodeSpec } from "../../src/graph/protocolNodes";
import { portKey, portsOf } from "../../src/graph/protocolSpec";
import { risaSyncNode } from "@retroplug/risa/risaSyncNode";
import { CART_PACKAGES } from "../_cartPackages";
import { protocolNodesRegistry } from "../../src/contributions/protocolRegistries";

const CART_MODULES: readonly DefinedNode<any>[] = [risaSyncNode];

const cartTypes = new Set(
  protocolNodesRegistry.entries().filter((e) => CART_PACKAGES.has(e.pkg)).map((e) => e.item.type),
);
const cartTable = (): [string, ProtocolNodeSpec][] =>
  (Object.entries(protocolNodes()) as [string, ProtocolNodeSpec][]).filter(([type]) => cartTypes.has(type));

test("the carts' protocol table entries name exactly the ports their node modules declare", () => {
  const entries = cartTable();
  expect(entries.map(([type]) => type).sort()).toEqual(CART_MODULES.map((d) => d.id).sort());
  for (const [type, spec] of entries) {
    const def = CART_MODULES.find((d) => d.id === type)!;
    // Default settings: no protocol node's ports follow its settings.
    expect(def.descriptor().ports.map(portKey).sort(), type).toEqual(portsOf(spec));
  }
});

test("the carts' sync roles are placed as their node types, and the script bundle registers each", () => {
  // The carts' protocol modules' nodes, which a script host registers for them (as a pack's protocol half, once no
  // product's bundle carries them).
  const registered = new Set(cartProtocolNodes.map((d) => d.id));
  const placed = Object.entries(roleNodes()).filter(([, type]) => cartTypes.has(type));
  expect(placed.sort()).toEqual([["risa-sync", "rp.risa.sync"]]);
  for (const [kind, type] of placed) {
    expect(registered.has(type), `${kind} -> ${type}`).toBe(true);
    expect(protocolNodeOf(kind)).toBe(type);
  }
  // It is no `out` (placed after its system): it writes its system's bytes, before it.
  for (const [type, spec] of cartTable()) expect(spec.out, type).toBe(undefined);
});
