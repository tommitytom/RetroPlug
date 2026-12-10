// What smsggdj's menu tests share over the SDK's menu model: a finder over its nodes and the flat tree a record holds.
// Not a *.test.ts, so the harness strips it beside the tests and runs none of it.
import type { MenuNode } from "retroplug-cli";

/** The node `id` among `items`, or undefined. */
export function findNode(items: readonly MenuNode[], id: string): MenuNode | undefined {
  return items.find((i) => i.id === id);
}

/** A tree with its children inline, which is what was recorded: every node's identity and gate, in order. */
export function flat(nodes: readonly MenuNode[]): unknown[] {
  return nodes.map((i) => ({
    id: i.id,
    kind: i.kind,
    label: i.label,
    ...(i.disabled === true ? { disabled: true } : {}),
    ...(i.children ? { children: flat(i.children) } : {}),
  }));
}
