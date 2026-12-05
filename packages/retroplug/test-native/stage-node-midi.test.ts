// backend.stageNodeMidi - control MIDI aimed at ONE node of the document, delivered straight to its core's
// ingress and NEVER through the routing node.
//
// The bypass IS the feature, so that is what this proves rather than mere delivery. Two identical fixture-console
// systems (consolefix, RetroPlug's own test console) run side by side; a message goes to the first only; the first's
// message counter moves and the second's does not. Through the musical path neither outcome would hold: the project's
// default routing is `sendToAll` (both systems would count it), and the fixture counts every message whatever its
// channel, so no channel trick could have separated them either. That leaves the direct ingress as the only way a UI
// knob can address the system whose menu it is.
//
// The fixture is the vehicle because it hears MIDI and has no protocol node in a DirectGraph: SameBoy has no `onMidi`,
// and mGB hears MIDI only through its protocol node, so neither could show a message arriving at the core. Its work
// RAM carries the evidence: byte 6 counts messages received and byte 5 is the byte length of the last one.
import { test, expect } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { createAudioDriver } from "../src/audioDriver";
import { directGraph } from "../src/graph/directGraph";
import { MemoryRegion } from "../src/backend";

// Structure for this file's directly built systems (docs/modular-graph-phase-b2-design.md section 2.4).
const graph = directGraph();

declare const __CONSOLEFIX_ROMS__: string;
const ROM = __CONSOLEFIX_ROMS__ + "/tone.rpfix";

const RAM_LAST_SIZE = 5; // the byte length of the last message the core received
const RAM_MESSAGES = 6; // the count of messages it received

// A ten-byte SysEx: it does not fit a message's inline bytes, so it is the owning-payload half of the command.
const SYSEX = [0xf0, 0x7d, 0x42, 0x03, 0, 1, 0, 9, 0, 0xf7];

test("stageNodeMidi reaches the system node it names, and only that one", () => {
  const be = createRealBackend();
  const audio = createAudioDriver();
  const spec = {
    romPath: ROM,
    platform: "fixture" as const,
    core: "consolefix" as const,
    embeddedRom: "",
    savPath: null,
    statePath: null,
  };
  expect(graph.add(spec, 1)).toBeTruthy();
  expect(graph.add(spec, 2)).toBeTruthy();
  const ram = (id: number) => be.readMemory(id, MemoryRegion.Ram)!;
  audio.renderAudio(100);
  expect(ram(1)[RAM_MESSAGES]).toBe(0);
  expect(ram(2)[RAM_MESSAGES]).toBe(0);

  // A note-on to system 1 only. Accepted optimistically - it is queued to the audio thread.
  expect(be.stageNodeMidi("sys-1", [0x90, 60, 100])).toBeTruthy();
  audio.renderAudio(100);
  expect(ram(1)[RAM_MESSAGES]).toBe(1); // it landed: system 1 counted it
  expect(ram(1)[RAM_LAST_SIZE]).toBe(3);
  expect(ram(2)[RAM_MESSAGES]).toBe(0); // and stayed off system 2 entirely
  expect(ram(2)[RAM_LAST_SIZE]).toBe(0);
  console.log(`[stageNodeMidi] a note-on to system 1 moved its message count, left system 2's at zero`);

  // The ten-byte SysEx reaches the core whole.
  expect(be.stageNodeMidi("sys-1", SYSEX)).toBeTruthy();
  audio.renderAudio(100);
  expect(ram(1)[RAM_MESSAGES]).toBe(2);
  expect(ram(1)[RAM_LAST_SIZE]).toBe(10);
  expect(ram(2)[RAM_MESSAGES]).toBe(0);

  // The one guard left: nothing to deliver. There is no upper bound any more - the raw ingress has no cap,
  // which is the whole reason a SysEx can get through at all.
  expect(be.stageNodeMidi("sys-1", [])).toBe(false);
  expect(be.stageNodeMidi("sys-4242", SYSEX)).toBeTruthy(); // queued optimistically; no such node

  graph.remove(1);
  graph.remove(2);
});
