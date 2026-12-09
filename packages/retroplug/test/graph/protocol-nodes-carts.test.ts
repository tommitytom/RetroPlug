// The carts' half of the protocol node table's checks (graph/protocol-nodes.test.ts holds the shell's, over every
// package's entries but the carts'): risa's and smsggdj's entries name exactly the ports their node modules declare, in
// the direction buildGraph wires each, and their role kinds are placed as types the script-node bundle registers. The
// checks as protocol-nodes.test.ts ran them over the whole table before 81f58bc96. A cart file: it leaves with its
// carts.
import { test, expect } from "@retroplug/testing";
import type { DefinedNode } from "@retroplug/core/defineNode";
import { protocolNodes, roleNodes, protocolNodeOf, type ProtocolNodeSpec } from "../../src/graph/protocolNodes";
import { portKey, portsOf } from "../../src/graph/protocolSpec";
import { SCRIPT_NODES_GLOBAL } from "@retroplug/core/register";
import { risaSyncNode } from "@retroplug/risa/risaSyncNode";
import { smsSyncNode } from "@retroplug/smsggdj/smsSyncNode";
import { CART_PACKAGES } from "../_cartPackages";
import { protocolNodesRegistry } from "../../src/contributions/protocolRegistries";
// The production bundle's entry point: importing it registers its node types on SCRIPT_NODES_GLOBAL.
import "../../src/script/bundle";

const CART_MODULES: readonly DefinedNode<any>[] = [risaSyncNode, smsSyncNode];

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
  const registered = new Set(
    ((globalThis as Record<string, unknown>)[SCRIPT_NODES_GLOBAL] as DefinedNode<any>[]).map((d) => d.id),
  );
  const placed = Object.entries(roleNodes()).filter(([, type]) => cartTypes.has(type));
  expect(placed.sort()).toEqual([
    ["risa-sync", "rp.risa.sync"],
    ["sms-sync", "rp.smsggdj.sync"],
  ]);
  for (const [kind, type] of placed) {
    expect(registered.has(type), `${kind} -> ${type}`).toBe(true);
    expect(protocolNodeOf(kind)).toBe(type);
  }
  // Neither is an `out` (placed after its system): each writes its system's bytes, before it.
  for (const [type, spec] of cartTable()) expect(spec.out, type).toBe(undefined);
});
