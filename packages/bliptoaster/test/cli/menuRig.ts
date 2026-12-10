// What BlipToaster's menu tests share over the SDK's menu model: finders over its nodes, a system's role config, and
// the flat tree a record holds. Not a *.test.ts, so the harness strips it beside the tests and runs none of it.
import type { MenuNode, MenuVerb, Session } from "retroplug-cli";

/** The node `id` among `items`, or undefined. */
export function findNode(items: readonly MenuNode[], id: string): MenuNode | undefined {
  return items.find((i) => i.id === id);
}

/** A submenu's rows (none when `id` is absent or not a submenu). */
export function childrenOf(items: readonly MenuNode[], id: string): readonly MenuNode[] {
  const sm = findNode(items, id);
  return sm && sm.kind === "submenu" ? sm.children ?? [] : [];
}

/** An inline action-cycler row's verb list: the form every asset row takes (one row, its own actions). */
export function actionsOf(items: readonly MenuNode[], id: string): readonly MenuVerb[] {
  const row = findNode(items, id);
  return row && row.kind === "actionCycler" ? row.actions ?? [] : [];
}

/** The config of system `id`'s role of `kind`, as `view()` reports it (undefined when it has none). */
export function rolesOf(s: Session, id: number, kind: string): Record<string, unknown> | undefined {
  return s.project.systems.view().find((v) => v.id === id)?.roles.find((r) => r.kind === kind)?.config;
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
