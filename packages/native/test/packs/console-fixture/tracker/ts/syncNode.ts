// A TEST FIXTURE: the node the `trackfix-sync` role places, rp.trackfix.sync. It exists to give the shell a protocol
// node the HOST TRANSPORT drives (rp.consolefix.midi passes MIDI in and never reads the clock), so a host-synced render
// and the per-role node wiring have a fixture-free vehicle; it copies the shape of smsggdj's sync node (a tick walk
// over a TickClock, writes to the system's `bytes` input, nothing while stopped). It plays a metronome: a note-on on
// each quarter note and the note-off an eighth later.
import { bytes, defineNode } from "@retroplug/core/defineNode";
import type { Block } from "@retroplug/core/defineNode";
import { s, type Infer } from "@retroplug/core/settingsSchema";
import { TickClock } from "@retroplug/core/clock";
import { CORE_BYTES } from "@retroplug/core/ports";

export const TRACKFIX_SYNC_NODE_TYPE = "rp.trackfix.sync";

const settings = s.object({ note: s.int({ min: 0, max: 127, default: 60 }) });

export type TrackfixSyncSettings = Infer<typeof settings>;

/** Eighth-note ticks: an even tick is a quarter note (the note-on), an odd one the eighth after it (the note-off). */
const TICKS_PER_QUARTER = 2;

export const trackfixSyncNode = defineNode<TrackfixSyncSettings>({
  id: TRACKFIX_SYNC_NODE_TYPE,
  name: "trackfix Host Sync",
  category: "protocol",
  settings,
  reshapes: true,
  ports: { bytes: bytes.out(CORE_BYTES) },
  create: ({ settings: initial }) => {
    let note = initial.note;
    const clock = new TickClock();
    const on = new Uint8Array(3);
    const off = new Uint8Array(3);
    let block: Block | null = null;
    const tick = (t: number, frame: number) => {
      const msg = t % TICKS_PER_QUARTER === 0 ? on : off;
      msg[0] = t % TICKS_PER_QUARTER === 0 ? 0x90 : 0x80;
      msg[1] = note;
      msg[2] = t % TICKS_PER_QUARTER === 0 ? 0x7f : 0;
      block!.send("bytes", frame, msg);
    };
    return {
      process(b) {
        block = b;
        clock.begin(b);
        if (!clock.block.transport) return;
        clock.walk(TICKS_PER_QUARTER, tick);
      },
      onSettings(next) {
        note = next.note;
      },
    };
  },
});
