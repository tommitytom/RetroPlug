// Host blocks the risa groups run on: 1-frame blocks, and the ragged splits FL Studio hands a plugin. FL splits a host
// buffer at every automation and tempo point, so one buffer can arrive as blocks of 256, 33 or 1 frame, and an event's
// frame is an offset inside the block it lands in. Only what blocks-tiny-risa.test.ts uses: the splits, the block
// kinds and `Edges`, which place a transport point on a block edge.
// Moved from RetroPlug's test-native/parity/blocks-tiny.ts (part 6d-1), as Mesen's test/parity/blocks-tiny.ts has it.
import { cycle, even } from "./rig.js";
import type { Blocks } from "./scenes.js";

/** The design's ragged list (section 7.1). No buffer grid at all: 1-frame blocks between odd sizes, and a
 *  4096-frame block next to a 2-frame one, the largest swing in size from one block to the next, which is
 *  what a core's per-block run-ahead moves with. It sums to 4362 frames, a multiple of neither a 24-PPQN tick
 *  nor a console frame, so its edges drift against both from one cycle to the next rather than meeting them
 *  at one phase. */
export const FL_RAGGED = [33, 1, 222, 1, 7, 4096, 2];

/** FL's own shape: a fixed 256-frame buffer, split inside at automation points and never across one, as five
 *  buffers [256] [33 1 222] [255 1] [1 255] [7 249]. So the edges keep a 256-frame grid, and a buffer's last
 *  frame and the next buffer's first frame are each a 1-frame block, back to back. */
export const FL_BUFFER = [256, 33, 1, 222, 255, 1, 1, 255, 7, 249];

/** Every tiny-block partition, by name (the case-name suffix). Each segment's list starts its cycle afresh,
 *  so a segment's frame 0 is the first frame of a 33-frame block (`fl`) or of a 256-frame one (`fl256`). */
export const TINY_SPLITS: [string, Blocks][] = [
  ["1", (n) => even(n, 1)],
  ["fl", (n) => cycle(n, FL_RAGGED)],
  ["fl256", (n) => cycle(n, FL_BUFFER)],
];

/** Block kinds `Edges.next` looks for, by size. */
export const ONE = (n: number): boolean => n === 1;
export const SMALL = (n: number): boolean => n >= 2 && n <= 7;
export const BUFFER = (n: number): boolean => n >= 200 && n < 1024;
export const BIG = (n: number): boolean => n >= 1024;
export const ANY = (): boolean => true;

/** One segment's block list, and where its blocks' edges are. */
export class Edges {
  private readonly starts: number[] = [];
  // An explicit field: the stripper rejects a constructor parameter property.
  readonly blocks: number[];

  constructor(blocks: number[]) {
    this.blocks = blocks;
    let at = 0;
    for (const n of blocks) {
      this.starts.push(at);
      at += n;
    }
  }

  /** The index of the first block starting at or after frame `from` whose size passes `kinds[0]`; if no such
   *  block exists, the first passing `kinds[1]`, and so on. So `next(f, BIG, BUFFER, ANY)` is a 4096 block in
   *  `fl`, a buffer-sized one in `fl256` (it has no big block) and just the next block in `1`. */
  next(from: number, ...kinds: ((size: number) => boolean)[]): number {
    for (const kind of kinds) {
      const i = this.starts.findIndex((s, b) => s >= from && kind(this.blocks[b]));
      if (i >= 0) return i;
    }
    throw new Error(`no block of the kinds asked for starts at or after frame ${from}`);
  }

  /** Block `i`'s first frame, in segment frames. */
  first(i: number): number {
    if (i >= this.blocks.length) throw new Error(`block ${i} is past the segment's ${this.blocks.length} blocks`);
    return this.starts[i];
  }

  /** Block `i`'s last frame (its first, for a 1-frame block). */
  last(i: number): number {
    return this.first(i) + this.blocks[i] - 1;
  }

  /** The first frame of the next 1-frame block at or after frame `from`: `from` is a floor, not the point (in
   *  `fl` the first 1-frame block at or after frame 300 starts at frame 4395, 92 ms in). */
  nextOneFrame(from: number): number {
    return this.first(this.next(from, ONE));
  }
}
