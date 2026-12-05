// The split routings on a Game Boy, at every host width; split.ts has the why. The NES splits are the Mesen repo's.
import { runGroup, type ParityCase } from "./group";
import { range, single, splitSegments, SR } from "./split";
import { mgb, mgbFile } from "./scenes";

const cases: ParityCase[] = [];
for (const outputs of [2, 4, 8] as const) {
  // A Game Boy splits into 4 stereo pairs: 8 lanes, or Stereo (bit-identical to it) when the host is narrower.
  cases.push(single(`gb-channelSplit-o${outputs}`, "channelSplit", outputs, outputs === 8 ? range(8) : [0, 1], (rig) => mgb(rig), [0, 1, 2, 3]));
}
// A Game Boy under PinSplit has no pins (buildGraph, in graph/buildGraph.ts, splits pins only on a NES):
// Stereo, bit-identical.
cases.push(single("gb-pinSplit-o8", "pinSplit", 8, [0, 1], (rig) => mgb(rig), [0, 1, 2, 3]));
// Splits are single-system: with two (the embedded mGB and a copy of the mGB file), the project renders as Stereo.
cases.push({
  name: "gb-channelSplit-two-systems",
  sampleRate: SR,
  outputs: 8,
  audible: [0, 1],
  setup: (rig) => {
    mgb(rig);
    mgbFile(rig);
    rig.project.setAudioRouting("channelSplit");
  },
  segments: splitSegments([0, 1, 2, 3]),
});

runGroup("routing-split", cases);
