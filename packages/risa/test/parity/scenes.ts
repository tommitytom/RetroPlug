// The scenes the risa parity groups share: how risa is brought up through the stores and made to sound, and the two
// helpers (`frames`, `Blocks`) every group sizes its segments with.
// Moved from RetroPlug's test-native/parity/cartScenes.ts and scenes.ts (part 6d-1).
import type { Rig } from "./rig.js";
import { resourcesDir } from "./resources.js";

export type Blocks = (frames: number) => number[];

export const frames = (sampleRate: number, ms: number): number => Math.round((sampleRate * ms) / 1000);

const dir = resourcesDir();
// With no resources dir the ROM has no path to name, so the case's need is the flag that would supply it.
const NO_TREE = "risa's resources (run with -- --resources <dir>)";

export const CART_ROMS = {
  // Sibling fixtures: cases that need them skip without the resources tree.
  // risa 2.3.0 carries the official host-sync receive path (the risa-sync role attaches to it), and the demo
  // battery is a song for it.
  risa: dir ? `${dir}/roms/risa/risa-v2.3.0/risa-2.3.0-pal.nes` : `risa-2.3.0-pal.nes ${NO_TREE}`,
  risaSong: dir ? `${dir}/roms/risa/let_go.srm` : `let_go.srm ${NO_TREE}`,
} as const;

/** risa materializes the song into working RAM while it boots, transport off. */
export const RISA_BOOT_MS = 2500;

/** risa 2.3.0 with the demo song as its battery (written beside the copy as .srm), as a new system. The risa-sync
 *  role attaches to it, so the host transport drives it. */
export function risa(rig: Rig): number {
  const copy = rig.rom(CART_ROMS.risa);
  const song = rig.session.backend.readFile(CART_ROMS.risaSong);
  if (!song) throw new Error(`cannot read ${CART_ROMS.risaSong}`);
  rig.writeFile(copy.replace(/\.[^./]+$/, ".srm"), song);
  const id = rig.project.systems.addSystem(copy);
  if (id == null) throw new Error("risa did not build");
  return id;
}
