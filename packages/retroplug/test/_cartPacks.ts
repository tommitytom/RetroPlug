// A pure-tier test's cart: risa, committed to the live registries as a pack's halves are at load, once per bundle and
// synchronously, when the dev list does not link it. A cart test imports this module first, as test/_trackfix.ts's
// tests do for trackfix. smsggdj's tests are its pack's (packages/smsggdj/test), not the shell's.
//
// A cart the dev list still links is skipped: the generated registries have already committed it, and the registries
// refuse a second claim of a role. So the module is a no-op while a product's dev list holds the cart.
//
// What is committed: each cart's app half through the shell's own builders (APP_BUILDERS), and its protocol table as
// plain registry items from its package.json, as test/graph/protocol-live.test.ts commits them (not through
// protocolAdditions: it holds each wired node to the descriptor the host's trial load read, and the pure tier has no
// host to read one from). The ui, views and cli halves are a test's own call (commitCartUi, commitCartCli), as the
// loaders of the UI and the CLI commit them.
import { APP_BUILDERS } from "../src/packs/loadPacks";
import { commitContributions, type Addition } from "../src/contributions/registry";
import { protocolNodesRegistry, roleNodesRegistry } from "../src/contributions/protocolRegistries";
import type { ProtocolNodeEntry, RoleNodeEntry } from "../src/graph/protocolSpec";
import { uiRegistry, viewsRegistry } from "../ui/contributions/uiRegistries";
import { CLI_BUILDERS } from "../cli/packs/cliPacks";
import { PACKAGE_IDS } from "../src/generated/packages";
import type { DefinedNode } from "@retroplug/core/defineNode";
import risaApp from "../../risa/ts/app";
import risaUi from "../../risa/ts/ui/index";
import risaViews from "../../risa/ts/ui/views";
import risaCli from "../../risa/ts/cli/index";
import risaProtocolNodes from "../../risa/ts/protocol";
import risaManifest from "../../risa/package.json";

interface ProtocolMember {
  nodes: ProtocolNodeEntry[];
  roles: Record<string, string>;
}

const protocolOf = (manifest: { retroplug: { protocol: unknown } }): ProtocolMember =>
  manifest.retroplug.protocol as ProtocolMember;
const roleEntries = (member: ProtocolMember): RoleNodeEntry[] =>
  Object.entries(member.roles).map(([kind, node]) => ({ kind, node }));

/** The carts' protocol modules' node definitions (risa's sync node), whether or not a product links it: what a script
 *  host registers for it, which the shell's bundle no longer carries once no product does. */
export const cartProtocolNodes: readonly DefinedNode<any>[] = [...risaProtocolNodes];

const linked = new Set<string>(PACKAGE_IDS);
const unlinked = (id: string): boolean => !linked.has(id);

const protocolItems = (id: string, manifest: { retroplug: { protocol: unknown } }): Addition<any>[] => {
  const member = protocolOf(manifest);
  return [
    { registry: protocolNodesRegistry, pkg: id, items: member.nodes },
    { registry: roleNodesRegistry, pkg: id, items: roleEntries(member) },
  ];
};

// The additions are of mixed item types, so the tuple-typed commit takes them as one untyped list.
const commit = (additions: Addition<any>[]): void => commitContributions(additions as never);

commit([
  ...(unlinked("risa") ? [...APP_BUILDERS.app!("risa", risaApp), ...protocolItems("risa", risaManifest)] : []),
]);

/** Commit the unlinked carts' ui halves, and risa's views half, as the UI's loader does (ui/packs/uiPacks.ts): a menu,
 *  overlay or tracker test calls it after importing this module, which has committed the app halves. */
export function commitCartUi(): void {
  commit([
    ...(unlinked("risa")
      ? [
          { registry: uiRegistry, pkg: "risa", items: [risaUi] },
          { registry: viewsRegistry, pkg: "risa", items: risaViews.views ?? [] },
        ]
      : []),
  ]);
}

/** Commit the unlinked carts' cli halves through the CLI's own builder (cli/packs/cliPacks.ts), so a test reads their
 *  tools as the dispatcher does. */
export function commitCartCli(): void {
  commit([...(unlinked("risa") ? CLI_BUILDERS.cli!("risa", risaCli) : [])]);
}
