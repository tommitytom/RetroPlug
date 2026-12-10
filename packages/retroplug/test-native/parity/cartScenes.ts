// The cart scenes the parity groups share (a cart helper, listed under risa): how risa is brought up through the
// stores and made to sound. The shell's scenes are scenes.ts; smsggdj's are its pack's (packages/smsggdj/test/parity).
import type { Rig } from "./rig";

declare const __RESOURCES_DIR__: string;

export const CART_ROMS = {
  // Sibling fixtures: cases that need them skip in CI.
  // risa 2.3.0 carries the official host-sync receive path (the risa-sync role attaches to it), and
  // let_go.srm is a song for it.
  risa: __RESOURCES_DIR__ + "/roms/risa/risa-v2.3.0/risa-2.3.0-pal.nes",
  risaSong: __RESOURCES_DIR__ + "/roms/risa/let_go.srm",
} as const;

/** risa materializes the song into working RAM while it boots, transport off. */
export const RISA_BOOT_MS = 2500;

/** risa 2.3.0 with let_go as its battery (written beside the copy as .srm), as a new system. The risa-sync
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
