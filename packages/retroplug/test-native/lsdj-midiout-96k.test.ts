// Arduinoboy MIDIOUT (MI.OUT, mode 7) at 96 kHz: the case lsdj-midiout.test.ts runs at 44.1 (./lsdjMidiOut.ts), at a
// rate where a wrong clocking decodes NoteOns that are none of the song's.
import { test } from "@retroplug/testing";
import { midiOutCase } from "./lsdjMidiOut";

test("MIDIOUT (mode 7) at 96 kHz: a real LSDj's decoded MI.OUT is exactly the MIDI its song plays", () => {
  midiOutCase(96000);
});
