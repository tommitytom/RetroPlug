// A pure-tier test's trackfix: the fixture tracker cart on the fixture console
// (packages/native/test/packs/console-fixture), committed to the live registries as a pack's halves are at load, once
// per bundle and synchronously. A test that needs trackfix imports this module first.
//
// What is committed: the console's consoles half (TONE), its app half and trackfix's app half through the shell's own
// builders (APP_BUILDERS), and the two packages' protocol tables as plain registry items, as
// test/graph/protocol-live.test.ts commits them. Not through protocolAdditions: it holds each wired node to the
// descriptor the host's trial load read, and the pure tier has no host to read one from (both rp.consolefix.midi and
// rp.trackfix.sync are wired).
import { APP_BUILDERS } from "../src/packs/loadPacks";
import { commitContributions } from "../src/contributions/registry";
import { protocolNodesRegistry, roleNodesRegistry } from "../src/contributions/protocolRegistries";
import type { ProtocolNodeEntry, RoleNodeEntry } from "../src/graph/protocolSpec";
import { uiRegistry, viewsRegistry } from "../ui/contributions/uiRegistries";
import trackfixUi from "../../native/test/packs/console-fixture/tracker/ts/ui/index";
import trackfixViews from "../../native/test/packs/console-fixture/tracker/ts/ui/views";
import consolefixConsoles from "../../native/test/packs/console-fixture/ts/consoles";
import consolefixApp from "../../native/test/packs/console-fixture/ts/app";
import consolefixUi from "../../native/test/packs/console-fixture/ts/ui";
import trackfixApp from "../../native/test/packs/console-fixture/tracker/ts/app";
import consolefixManifest from "../../native/test/packs/console-fixture/package.json";
import trackfixManifest from "../../native/test/packs/console-fixture/tracker/package.json";

interface ProtocolMember {
  nodes: ProtocolNodeEntry[];
  roles: Record<string, string>;
}

const protocolOf = (manifest: { retroplug: { protocol: unknown } }): ProtocolMember =>
  manifest.retroplug.protocol as ProtocolMember;
const roleEntries = (member: ProtocolMember): RoleNodeEntry[] =>
  Object.entries(member.roles).map(([kind, node]) => ({ kind, node }));

const consolefixProtocol = protocolOf(consolefixManifest);
const trackfixProtocol = protocolOf(trackfixManifest);

commitContributions([
  ...APP_BUILDERS.consoles!("consolefix", consolefixConsoles),
  ...APP_BUILDERS.app!("consolefix", consolefixApp),
  ...APP_BUILDERS.app!("trackfix", trackfixApp),
  { registry: protocolNodesRegistry, pkg: "consolefix", items: consolefixProtocol.nodes },
  { registry: roleNodesRegistry, pkg: "consolefix", items: roleEntries(consolefixProtocol) },
  { registry: protocolNodesRegistry, pkg: "trackfix", items: trackfixProtocol.nodes },
  { registry: roleNodesRegistry, pkg: "trackfix", items: roleEntries(trackfixProtocol) },
]);

/** Commit trackfix's ui and views halves, as the UI's loader does (ui/packs/uiPacks.ts): a menu or overlay test
 *  calls it after importing this module, which has committed the app half. */
export function commitTrackfixUi(): void {
  commitContributions([
    { registry: uiRegistry, pkg: "trackfix", items: [trackfixUi] },
    { registry: viewsRegistry, pkg: "trackfix", items: trackfixViews.views ?? [] },
  ]);
}

/** Commit the fixture console's ui half (its SD Card rows), as the UI's loader does: a menu test that reads them calls
 *  it after importing this module. Not committed by default, so no recorded menu of a fixture system moves. */
export function commitConsolefixUi(): void {
  commitContributions([{ registry: uiRegistry, pkg: "consolefix", items: [consolefixUi] }]);
}

export type { TfSlot } from "../../native/test/packs/console-fixture/tracker/ts/format";
export {
  blankSav,
  decodePatch,
  decodeSlots,
  decodeSongFile,
  encodePatch,
  encodeSongFile,
  imageOf,
  imageWrites,
  isBlankSav,
  isBusy,
  isTrackfixRom,
  isValidSav,
  packSongs,
  ramOf as trackfixRam,
  trackfixRom,
  withBusy,
  withTracked,
  writeSlot,
} from "../../native/test/packs/console-fixture/tracker/ts/format";
export { TRACKFIX_ASSETS_ROLE, trackfixAssetCatalog } from "../../native/test/packs/console-fixture/tracker/ts/assets";
export { trackfixIntegration } from "../../native/test/packs/console-fixture/tracker/ts/integration";
export { trackfixSongCatalog } from "../../native/test/packs/console-fixture/tracker/ts/catalog";
export { trackfixSyncNode } from "../../native/test/packs/console-fixture/tracker/ts/syncNode";
