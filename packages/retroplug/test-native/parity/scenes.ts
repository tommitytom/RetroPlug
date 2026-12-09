// The systems and stimuli the parity groups share: how each ROM that is not a cart's is brought up through the stores
// and made to sound. The stimulus helper (`phrase`) takes the case's sample rate, so the same scene can be rendered in
// any host block size. The cart scenes (smsggdj, risa) are cartScenes.ts, a cart helper.
import type { Rig } from "./rig";

declare const __MGB_ROM__: string;
declare const __RESOURCES_DIR__: string;

export const ROMS = {
  mgb: __MGB_ROM__,
  // Sibling fixtures: cases that need them skip in CI (the carts' are CART_ROMS in cartScenes.ts).
  lsdj: __RESOURCES_DIR__ + "/roms/lsdj/lsdj9_4_2.gb",
  arduinoboy: __RESOURCES_DIR__ + "/roms/lsdj/lsdj9_3_3-arduinoboy.gb",
} as const;

export type Blocks = (frames: number) => number[];

export const frames = (sampleRate: number, ms: number): number => Math.round((sampleRate * ms) / 1000);

const note = (ch: number, key: number, vel = 100) => [0x90 | ch, key, vel];
const off = (ch: number, key: number) => [0x80 | ch, key, 0];

/** A phrase of notes on `channels`, placed at irregular frames so they land inside blocks of every size,
 *  with one note-off and the next note-on sharing a frame (a tie: their list order is recorded). */
export function phrase(sampleRate: number, channels: number[], startMs = 0): { at: number; bytes: number[] }[] {
  const at = (ms: number) => frames(sampleRate, startMs + ms);
  const out: { at: number; bytes: number[] }[] = [];
  channels.forEach((ch, i) => {
    const key = 48 + ((7 * i) % 36); // 48..83, so key + 12 stays a valid MIDI key
    out.push({ at: at(3 + 37 * i), bytes: note(ch, key) });
    out.push({ at: at(211 + 37 * i), bytes: off(ch, key) });
    out.push({ at: at(211 + 37 * i), bytes: note(ch, key + 12, 90) });
    out.push({ at: at(397 + 41 * i) + 1, bytes: off(ch, key + 12) });
    out.push({ at: at(433 + 29 * i), bytes: note(ch, key + 5, 70) });
  });
  return out.sort((a, b) => a.at - b.at);
}

/** mGB (the embedded build), loaded through the stores. MGB_CHANNELS are its two pulse voices and the wave
 *  voice, the channels a case plays a phrase on. */
export function mgb(rig: Rig): number {
  const id = rig.project.systems.loadEmbedded("mgb");
  if (id == null) throw new Error("mGB did not build");
  return id;
}
export const MGB_CHANNELS = [0, 1, 2];

/** Another mGB, from the in-repo file: loadEmbedded("mgb") REPLACES the focused tile rather than adding one, so it
 *  can only ever bring up the first. */
export function mgbFile(rig: Rig): number {
  return rig.add(ROMS.mgb);
}

/** How long a system needs after power-on before MIDI reaches it: mGB's boot plus its firmware init
 *  (~1.5 s; MIDI sent sooner is dropped, and what renders is only the boot). Every MIDI-driven scene renders
 *  this first. */
export const BOOT_MS = 1500;
