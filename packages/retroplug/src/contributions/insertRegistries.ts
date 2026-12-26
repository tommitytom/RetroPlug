// The audio inserts, as a live registry (docs/downloadable-packs-part3-design.md): the role kinds a pack declares an
// audio node for, which buildGraph places after the system's mix. A pack's `inserts` member commits at its load beside
// its protocol part (src/packs/insertPart.ts); the ports and params were held to the node's native descriptor there.
// Here the table's own rule: one owner per kind, and a kind is never also a protocol role (one node per
// sys-<id>/<kind>).
import { Registry } from "./registry";
import { roleNodesRegistry } from "./protocolRegistries";

/** One insert: the node placed for a role kind, its stereo audio ports, the role config field that switches it on
 *  (absent: on whenever the role is present), and the role config fields that are the node's params. */
export interface InsertEntry {
  readonly kind: string;
  readonly node: string;
  readonly input: string;
  readonly output: string;
  readonly enable?: string;
  readonly params: readonly string[];
}

export const audioInsertsRegistry = new Registry<InsertEntry>("audioInserts", (entries, view) => {
  const owners = new Map<string, string>();
  const roles = view(roleNodesRegistry);
  for (const { pkg, item } of entries) {
    const at = owners.get(item.kind);
    if (at !== undefined) {
      throw new Error(at === pkg
        ? `the pack ${pkg} declares the insert ${item.kind} twice`
        : `two packs declare the insert ${item.kind}: ${at} and ${pkg}`);
    }
    owners.set(item.kind, pkg);
    const role = roles.find((r) => r.item.kind === item.kind);
    if (role) {
      throw new Error(`the pack ${pkg}'s insert ${item.kind} is also a protocol role of ${role.pkg}: ` +
        "a role kind is placed as one node");
    }
  }
});

/** The insert declared for a role kind, if any. */
export function insertOf(kind: string): InsertEntry | undefined {
  return audioInsertsRegistry.items().find((i) => i.kind === kind);
}
