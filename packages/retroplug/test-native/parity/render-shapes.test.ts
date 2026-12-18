// The two output shapes renderBlocks does not reach: renderAudioPerSystem (each system on its own pair; the
// CLI analyze session and the SDK use it) and renderAudioPerChannel (one system's streams, a pair each; the
// render library's exports use it). Each case boots through renderBlocks, then renders one shape segment
// with held notes staged at frame 0.
import { runGroup, type ParityCase } from "./group";
import { even, type Rig } from "./rig";
import { BOOT_MS, frames, mgb, mgbFile } from "./scenes";

const SR = 48000;
const boot = { blocks: even(frames(SR, BOOT_MS), 512) };

/** Notes held on `channels` (no note-off: a shape segment stages everything at frame 0). Key 48 on channel 3 was
 *  chosen for BlipToaster's noise voice (36..67), whose cases a NES pack's repo holds; mGB's noise voice takes it
 *  too. */
const held = (channels: number[]) => channels.map((ch, i) => ({ at: 0, bytes: [0x90 | ch, ch === 3 ? 48 : 60 + 4 * i, 100] }));

function perChannel(name: string, audible: number[], setup: (rig: Rig) => void): ParityCase {
  return { name, sampleRate: SR, outputs: 2, audible, setup, segments: [boot, { blocks: [], shape: { perChannel: 0, ms: 600 }, midi: held([0, 1, 2, 3]) }] };
}

const cases: ParityCase[] = [
  {
    // The embedded mGB, then one copied mGB file loaded twice (its instances told apart by their sav suffix), all Game
    // Boys: distinct gains tell them apart.
    name: "perSystem-mixed",
    sampleRate: SR,
    outputs: 2,
    audible: [0, 1, 2, 3, 4, 5],
    setup: (rig) => {
      mgb(rig);
      mgbFile(rig);
      mgbFile(rig);
      for (let i = 0; i < 3; i++) rig.project.systems.setGain(rig.id(i), -2 * i);
    },
    segments: [boot, { blocks: [], shape: { perSystem: true, ms: 600 }, midi: held([0, 1, 2, 3]) }],
  },
  // A Game Boy's four stems, a stereo pair each.
  perChannel("perChannel-mgb", [0, 1, 2, 3, 4, 5, 6, 7], (rig) => mgb(rig)),
];

runGroup("render-shapes", cases);
