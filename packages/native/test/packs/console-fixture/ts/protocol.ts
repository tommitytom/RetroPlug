// The fixture console's protocol half: rp.consolefix.midi, which passes every routed MIDI message whole to the core's
// MIDI input. buildGraph wires routed MIDI only into a role's protocol node, never straight into a system node, so the
// fixture console needs one to be played; this is the n8 package's passthrough (packages/n8/ts/n8MidiToFifoNode.ts)
// under its own id. Its input is `midiIn` and its output `midi`, named for the system node's input it is wired to.
import { defineNode, events } from "@retroplug/core/defineNode";
import type { DefinedNode } from "@retroplug/core/defineNode";
import { CORE_MIDI } from "@retroplug/core/ports";

export const CONSOLEFIX_MIDI_NODE_TYPE = "rp.consolefix.midi";

const consolefixMidiNode = defineNode({
  id: CONSOLEFIX_MIDI_NODE_TYPE,
  name: "Console fixture MIDI",
  category: "protocol",
  reshapes: true,
  ports: { midiIn: events.in(), midi: events.out(CORE_MIDI) },
  create: () => ({
    process(b) {
      const messages = b.messages("midiIn");
      for (let i = 0; i < messages.length; i++) b.send("midi", messages[i].frame, messages[i].data);
    },
  }),
});

const protocolNodes: readonly DefinedNode<any>[] = [consolefixMidiNode];

export default protocolNodes;
