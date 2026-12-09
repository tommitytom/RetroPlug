// A TEST FIXTURE: trackfix's protocol half, the one node its sync role places. It imports @retroplug/core only, the
// halves tool's rule for a protocol half (its nodes run in the script contexts, which hold no other RetroPlug module).
import type { DefinedNode } from "@retroplug/core/defineNode";
import { trackfixSyncNode } from "./syncNode";

const protocolNodes: readonly DefinedNode<any>[] = [trackfixSyncNode];

export default protocolNodes;
