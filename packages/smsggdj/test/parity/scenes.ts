// The smsggdj scenes the parity groups render: the cart as a new system with its battery seeding the options block
// (the SYNC mode), and the segments that take it from power-on to playing. The ROMs are the run's (--roms). Moved from
// RetroPlug's test-native/parity/cartScenes.ts (part 6c-1).
import type { Rig, Segment } from "./rig.js";
import { romDir } from "./roms.js";
import { buildSmsMetronomeSav, pokeMetronomeIntoWram, SMS_SYNC_IN24, SMS_SYNC_OFF, WRAM_BASE } from "./smsSyncSong.js";

export type Blocks = (frames: number) => number[];

export const frames = (sampleRate: number, ms: number): number => Math.round((sampleRate * ms) / 1000);

export const SMS_BOOT_MS = 3000;
const PAUSE = 7;

/** smsggdj as a new system, its battery seeding the options block (the SYNC mode). The cart does not autoload a song
 *  (smsSyncSong.ts has why), so `smsStart` pokes it in. With `sync` off the song free-runs; with it on (IN24) it waits
 *  for the host transport, which sms-sync turns into its clock. */
export function smsggdj(rig: Rig, machine: "sms" | "gg", sync: boolean): number {
  const rom = rig.rom(`${romDir()}/smsggdj_v0_45.${machine}`);
  rig.writeFile(rom.replace(/\.[^./]+$/, ".sav"), buildSmsMetronomeSav(sync ? SMS_SYNC_IN24 : SMS_SYNC_OFF));
  const id = rig.project.systems.addSystem(rom);
  if (id == null) throw new Error(`smsggdj (${machine}) did not build`);
  if (sync) rig.project.systems.setRoleConfig(id, "sms-sync", { machine });
  return id;
}

/** The segments that take a just-added smsggdj from power-on to playing: boot (3 s), poke the metronome song into work
 *  RAM, PAUSE. They are the boot segments; the case renders its own after them. */
export function smsStart(sampleRate: number, blocks: Blocks, slot = 0): Segment[] {
  return [
    {
      blocks: blocks(frames(sampleRate, SMS_BOOT_MS)),
      after: (rig) => {
        const id = rig.id(slot);
        const caps = {
          writeCpu: (_: number, addr: number, v: number) =>
            rig.project.systems.writeRam(id, addr - WRAM_BASE, Uint8Array.of(v)),
        };
        if (pokeMetronomeIntoWram(caps, id) === 0) throw new Error("the metronome song is the blank one");
        rig.press(slot, PAUSE, true);
      },
    },
    { blocks: blocks(frames(sampleRate, 100)), after: (rig) => rig.press(slot, PAUSE, false) },
    { blocks: blocks(frames(sampleRate, 100)) },
  ];
}
