// The cart scenes the parity groups share (a cart helper, listed under smsggdj and risa): how each in-repo or sibling
// cart is brought up through the stores and made to sound. `smsStart` takes the case's sample rate and a block
// splitter, so the same scene can be rendered in any host block size. The shell's scenes are scenes.ts.
import type { Rig, Segment } from "./rig";
import { frames, type Blocks } from "./scenes";
import { buildSmsMetronomeSav, pokeMetronomeIntoWram, SMS_SYNC_IN24, SMS_SYNC_OFF, WRAM_BASE } from "../smsSyncSong";

declare const __REPO_RESOURCES_DIR__: string;
declare const __RESOURCES_DIR__: string;

export const CART_ROMS = {
  sms: __REPO_RESOURCES_DIR__ + "/roms/smsggdj_v0_45.sms",
  gg: __REPO_RESOURCES_DIR__ + "/roms/smsggdj_v0_45.gg",
  // Sibling fixtures: cases that need them skip in CI.
  // risa 2.3.0 carries the official host-sync receive path (the risa-sync role attaches to it), and
  // let_go.srm is a song for it.
  risa: __RESOURCES_DIR__ + "/roms/risa/risa-v2.3.0/risa-2.3.0-pal.nes",
  risaSong: __RESOURCES_DIR__ + "/roms/risa/let_go.srm",
} as const;

export const SMS_BOOT_MS = 3000;
const PAUSE = 7;

/** smsggdj as a new system, its battery seeding the options block (the SYNC mode). The cart does not
 *  autoload a song (smsSyncSong.ts has why), so `smsStart` pokes it in. With `sync` off the song free-runs;
 *  with it on (IN24) it waits for the host transport, which sms-sync turns into its clock. */
export function smsggdj(rig: Rig, machine: "sms" | "gg", sync: boolean): number {
  const rom = rig.rom(machine === "sms" ? CART_ROMS.sms : CART_ROMS.gg);
  rig.writeFile(rom.replace(/\.[^./]+$/, ".sav"), buildSmsMetronomeSav(sync ? SMS_SYNC_IN24 : SMS_SYNC_OFF));
  const id = rig.project.systems.addSystem(rom);
  if (id == null) throw new Error(`smsggdj (${machine}) did not build`);
  if (sync) rig.project.systems.setRoleConfig(id, "sms-sync", { machine });
  return id;
}

/** The segments that take a just-added smsggdj from power-on to playing: boot (3 s), poke the metronome
 *  song into work RAM, PAUSE. They are the boot segments; the case renders its own after them. */
export function smsStart(sampleRate: number, blocks: Blocks, slot = 0): Segment[] {
  return [
    {
      blocks: blocks(frames(sampleRate, SMS_BOOT_MS)),
      after: (rig) => {
        const id = rig.id(slot);
        const caps = { writeCpu: (_: number, addr: number, v: number) => rig.project.systems.writeRam(id, addr - WRAM_BASE, Uint8Array.of(v)) };
        if (pokeMetronomeIntoWram(caps, id) === 0) throw new Error("the metronome song did not differ from a blank one");
        rig.press(slot, PAUSE, true);
      },
    },
    { blocks: blocks(frames(sampleRate, 100)), after: (rig) => rig.press(slot, PAUSE, false) },
    { blocks: blocks(frames(sampleRate, 100)) },
  ];
}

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
