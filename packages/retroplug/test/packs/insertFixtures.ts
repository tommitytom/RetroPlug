// A pack whose protocol half places the role `id` as an echo node: the kind an insert may not also be.
import type { PackInfo } from "../../src/packs/packHost";

export function protocolPackInfo(id: string) {
  const type = `rp.${id}.echo`;
  const info: PackInfo = {
    id, version: "1.0.0", halves: ["app", "protocol", "placer"],
    provides: { platforms: [], nodeTypes: [type], roles: [id] },
    requires: { packs: [], platforms: [] },
    protocol: {
      nodes: [{ type, midiIn: "in", writes: [], midiOut: true }],
      roles: { [id]: type },
      descriptors: { [type]: { id: type, version: "1.0.0", name: id, category: "script",
        requires: { heap: false, threads: false },
        ports: [{ id: "in", dir: "in", kind: "events" }, { id: "midiOut", dir: "out", kind: "events" }],
        params: [], settings: { type: "object" } } as any },
    },
  };
  const modules: Record<string, unknown> = {
    app: { roles: [{ kind: id, category: "feature", schema: { parse: () => ({}) } }],
      projectSections: [{ key: `${id}-model`, schema: { parse: () => ({}) }, defaults: () => ({}) }] },
    placer: { key: `${id}-model`, place: () => ({}) },
  };
  return { info, modules };
}
