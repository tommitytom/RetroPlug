// The fixture's protocol node, built from all of the node API a pack bundles from the SDK's source (defineNode, the
// settings schema, TickClock, the CORE_BYTES port): while the DAW plays it writes one byte per 24-PPQN tick, the
// `value` setting, at the tick's own frame.
import { bytes, defineNode, type Block } from "@retroplug/core/defineNode";
import { s, type Infer } from "@retroplug/core/settingsSchema";
import { TickClock } from "@retroplug/core/clock";
import { CORE_BYTES } from "@retroplug/core/ports";

export const PULSE_NODE_TYPE = "rp.approach-c.pulse";

const PULSE_PPQN = 24;

const settings = s.object({ value: s.number(1) });

export type PulseSettings = Infer<typeof settings>;

export const pulseNode = defineNode<PulseSettings>({
  id: PULSE_NODE_TYPE,
  name: "approach-c pulse",
  category: "protocol",
  settings,
  reshapes: true,
  ports: { bytes: bytes.out(CORE_BYTES) },
  create: ({ settings: initial }) => {
    let value = initial.value;
    const clock = new TickClock();
    let block: Block | null = null;
    const out = new Uint8Array(1);
    const tick = (_t: number, off: number) => {
      out[0] = value & 0xff;
      block!.send("bytes", off, out);
    };
    return {
      process(b) {
        block = b;
        clock.begin(b);
        if (!clock.block.transport) return;
        clock.walk(PULSE_PPQN, tick);
      },
      onSettings(next) {
        value = next.value;
      },
    };
  },
});
