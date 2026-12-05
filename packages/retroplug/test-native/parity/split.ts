// One system's channels fanned across the host's outputs: ChannelSplit (a Game Boy's 4 stereo channels), and PinSplit,
// which splits pins only on a NES, so a Game Boy under it renders Stereo. A split needs its lanes: a Game Boy on a host
// too narrow for it, and any two-system project, fall back to Stereo (bit-identical to it). The NES splits (its 5 mono
// core channels, its 3 output pins, and the fallback to the mix a NES takes on a narrow host) are the Mesen repo's
// routing-split-nes and routing-split-expansion groups. The cases are routing-split.test.ts.
import type { ParityCase } from "./group";
import { even, type Rig } from "./rig";
import { BOOT_MS, frames, phrase } from "./scenes";
import type { AudioRouting } from "../../src/settingsEnums";

export const SR = 48000;
export const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const blocks = (n: number) => even(n, 512);

/** Boot, then a phrase on `channels` (16 channels' worth of phrase runs just over a second). */
export const splitSegments = (channels: number[]): ParityCase["segments"] => [
  { blocks: blocks(frames(SR, BOOT_MS)) },
  { blocks: blocks(frames(SR, channels.length > 4 ? 1100 : 600)), midi: withNoise(phrase(SR, channels)) },
];

/** phrase() gives channel index 3 keys 69/81/74, and BlipToaster's noise voice answers keys 36..67, so the NES noise
 *  channel would never sound. One in-range noise note at irregular frames put it on a NES ChannelSplit's lane 3 and
 *  in its TND pin; the Mesen repo's NES cases keep it, and the Game Boy cases here were recorded with it (mGB's
 *  noise voice plays it), so it stays. */
function withNoise(midi: { at: number; bytes: number[] }[]): { at: number; bytes: number[] }[] {
  return [...midi, { at: frames(SR, 17) + 5, bytes: [0x93, 48, 100] }, { at: frames(SR, 317) + 3, bytes: [0x83, 48, 0] }].sort((a, b) => a.at - b.at);
}

/** One system under `mode`. */
export function single(
  name: string,
  mode: AudioRouting,
  outputs: 2 | 4 | 8,
  audible: number[],
  add: (rig: Rig) => unknown,
  channels: number[],
): ParityCase {
  return {
    name,
    sampleRate: SR,
    outputs,
    audible,
    setup: (rig) => {
      add(rig);
      rig.project.setAudioRouting(mode);
    },
    segments: splitSegments(channels),
  };
}
