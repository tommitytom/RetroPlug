// risa host sync in 1-frame blocks and FL-style ragged splits (blocks-tiny.ts has the lists): risa.test.ts's
// transport script (start, a tempo change, stop, a loop wrap's locate) with every point after a segment's start
// on a 1-frame block, where FL puts it: it splits a buffer at each tempo point and at the loop end, so the block
// after a wrap starts with the locate. The risa-sync role clocks risa at each tick's own frame, so its clocks
// land on block edges throughout, and the arm it sends on a locate flushes the FIFO. Mesen's audio is
// partition-invariant (the Mesen repo's blocks groups pin it), so these lanes pin the bytes the role sent and when,
// not the partition. A transport point one block late is invisible in `transport-1` (one block late is one frame
// late, which goes unheard there) and caught in `fl` and `fl256`: the same blind spot as the NES cases of the
// Mesen repo's blocks-tiny-nes. Needs risa's released ROM and its demo battery from the resources tree
// (`-- --resources <dir>`), so these skip without it.
// Moved from RetroPlug's test-native/parity/blocks-tiny-risa.test.ts (part 6d-1), its baseline unchanged.
import { runGroup, type ParityCase } from "./group.js";
import { Edges, TINY_SPLITS } from "./blocks-tiny.js";
import { frames, risa, RISA_BOOT_MS, CART_ROMS, type Blocks } from "./scenes.js";

const SR = 48000;

function transport(split: string, blocks: Blocks): ParityCase {
  const play = new Edges(blocks(frames(SR, 1500)));
  const stop = new Edges(blocks(frames(SR, 500)));
  const wrap = new Edges(blocks(frames(SR, 1500)));
  return {
    name: `transport-${split}`,
    needs: [CART_ROMS.risa, CART_ROMS.risaSong],
    sampleRate: SR,
    outputs: 2,
    audible: [0, 1],
    setup: (rig) => void risa(rig),
    segments: [
      { blocks: blocks(frames(SR, RISA_BOOT_MS)) },
      {
        blocks: play.blocks,
        transport: [{ at: 0, bpm: 120, ppq: 0, playing: true }, { at: play.nextOneFrame(frames(SR, 900)), bpm: 140 }],
      },
      { blocks: stop.blocks, transport: [{ at: stop.nextOneFrame(0), playing: false }] },
      // Playing again from ppq 4, then the wrap: a locate back to the loop start on a 1-frame block.
      {
        blocks: wrap.blocks,
        transport: [
          { at: 0, ppq: 4, playing: true },
          { at: wrap.nextOneFrame(300) /* ~92 ms in under `fl` */, ppq: 0 },
        ],
      },
    ],
  };
}

runGroup(
  "blocks-tiny-risa",
  TINY_SPLITS.map(([split, blocks]) => transport(split, blocks)),
  import.meta.url,
);
