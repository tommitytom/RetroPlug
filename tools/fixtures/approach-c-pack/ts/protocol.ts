// The fixture's protocol half: its one node.
import type { DefinedNode } from "@retroplug/core/defineNode";
import { pulseNode } from "./pulseNode";

const protocolNodes: readonly DefinedNode<any>[] = [pulseNode];

export default protocolNodes;
