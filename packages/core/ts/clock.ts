// A protocol node's tick clock: its drift-free tick counter, kept on the node's instance. No system has two clocking
// protocols, so one counter a node is one counter a system. Made once in create, filled each block, so a block
// allocates nothing here.
import type { Block } from "./defineNode";
import { walkTicks, type TickBlock, type TickCallback } from "./ticks";

export class TickClock {
  /** This block's transport, as a tick walk reads it (and as master sync reads the block's length and rate). */
  readonly block: TickBlock = { frames: 0, sampleRate: 44100, tempo: 120, ppqStart: 0, transport: false };
  /** The tick the next walk starts from: 0 on a fresh instance. */
  next = 0;

  /** Read this block's transport. Called once at the top of every process, before any walk. */
  begin(b: Block): void {
    const t = b.transport;
    const into = this.block;
    into.frames = b.frames;
    into.sampleRate = t.sampleRate;
    into.tempo = t.tempo;
    into.ppqStart = t.ppq;
    into.transport = t.playing;
  }

  /** Each tick this block holds at `resolution` ticks a quarter, through `cb`, and the counter advanced past them.
   *  A walk `cb` throws out of leaves the counter where it was. */
  walk(resolution: number, cb: TickCallback): void {
    this.next = walkTicks(this.block, resolution, this.next, cb);
  }
}
