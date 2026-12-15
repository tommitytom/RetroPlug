// The storages a system's nodes present (rp.system.storage/1): its own node's, then the driven cart's when the system
// drives one, each asked storage.info and kept when it answers; one that refuses or fails is left out
// (docs/n8-sd-card-dma-design.md section 4.2). The UI host's systems.storages is this over the backend; tests give it
// the mock's.
import type { CapabilityArgs, CapabilityOp, CapabilityResults, StorageRef } from "./capability";
import { systemNodeId } from "./graph/buildGraph";

export interface StorageDeps {
  capability<O extends CapabilityOp>(nodeId: string, op: O, args: CapabilityArgs): Promise<CapabilityResults[O]>;
  drivenCart(): { id: number; nodeId: string } | null;
}

export async function listStorages(systemId: number, deps: StorageDeps): Promise<StorageRef[]> {
  const nodes = [systemNodeId(systemId)];
  const cart = deps.drivenCart();
  if (cart && cart.id === systemId) nodes.push(cart.nodeId);
  const out: StorageRef[] = [];
  for (const nodeId of nodes) {
    try {
      const info = await deps.capability(nodeId, "storage.info", {});
      out.push({ nodeId, ...info });
    } catch {
      // A node that presents no storage, or a cart not connected: no storage to list.
    }
  }
  return out;
}
