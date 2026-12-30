// LSDj's other lsdj-sync modes, each with the stimulus it answers to: free-running (off, keyboard),
// row launches from MIDI notes (midiMap), live keys (keyboardMidi), raw MIDI on the serial port
// (midiPassthrough), and LSDj as the source: MI.OUT notes and clocks (midiOut) and LSDj's own clock
// driving the host (masterSync), both captured as MIDI out. lsdj.ts has the scenes.
import { runGroup, type ParityCase } from "./group";
import { blocks, denseSongSav, lsdj, lsdjCase, midiOutSav, songSav, SR, tap } from "./lsdj";
import { frames, ROMS } from "./scenes";
import { even } from "./rig";

const play = (ms: number) => ({ blocks: blocks(frames(SR, ms)) });
const by1024 = (n: number) => even(n, 1024);
const at = (ms: number) => frames(SR, ms);

const cases: ParityCase[] = [
  lsdjCase("off", ROMS.lsdj, (rig) => lsdj(rig, ROMS.lsdj, songSav("None"), { mode: "off" }), [...tap(), play(1500)]),
  // The role emits nothing for Keyboard (it needs a host keys feed, which is not built), so this case only
  // pins that the mode stays inert.
  lsdjCase("keyboard", ROMS.lsdj, (rig) => lsdj(rig, ROMS.lsdj, songSav("Keyboard"), { mode: "keyboard" }), [...tap(), play(1500)]),
  // MI.MAP launches a row from a note, and its clock (the role's 0xFF stream, one per tick) only runs while the
  // host transport does, so the transport starts with the launch: otherwise the row freezes on its first step.
  lsdjCase("midiMap", ROMS.arduinoboy, (rig) => lsdj(rig, ROMS.arduinoboy, denseSongSav("MidiMap"), { mode: "midiMap" }), [
    play(500),
    {
      blocks: blocks(at(2000)),
      transport: [{ at: 0, bpm: 120, ppq: 0, playing: true }],
      midi: [{ at: 0, bytes: [0x90, 0, 100] }, { at: at(1800), bytes: [0x80, 0, 0] }],
    },
  ]),
  lsdjCase("keyboardMidi", ROMS.arduinoboy, (rig) => lsdj(rig, ROMS.arduinoboy, songSav("Keyboard"), { mode: "keyboardMidi" }), [
    ...tap(),
    play(500),
    { blocks: blocks(at(1500)), midi: [48, 52, 55, 60, 64, 67].map((key, i) => ({ at: at(250 * i), bytes: [0x90, key, 100] })) },
  ]),
  // Raw MIDI forwarded to the serial port, byte for byte. A cart armed in SYNC=MIDI steps on each byte it
  // receives, so a run of clock bytes plays the song (with SYNC off the bytes leave no trace at all).
  lsdjCase("midiPassthrough", ROMS.lsdj, (rig) => lsdj(rig, ROMS.lsdj, denseSongSav("Midi"), { mode: "midiPassthrough" }), [
    ...tap(),
    { blocks: blocks(at(1500)), midi: Array.from({ length: 72 }, (_, i) => ({ at: at(20 * i), bytes: [0xf8] })) },
  ]),
  // Play, stop, play again, with MI.OUT's MIDI captured: the transport's 0xFA and 0xFC and the NoteOns the song's N
  // commands send (docs/known-bugs-batch-2-design.md section 3).
  lsdjCase("midiOut", ROMS.arduinoboy, (rig) => lsdj(rig, ROMS.arduinoboy, midiOutSav(), { mode: "midiOut" }), [
    ...tap(),
    play(2000),
    ...tap(),
    play(400),
    ...tap(),
    play(2000),
  ]),
  // LSDj as the clock master, captured as MIDI out: start, clocks (about 51 a second), and the stop a 200 ms
  // silence sends. The core only listens to the bytes LSDj clocks out itself (docs/lsdj-master-sync-fix-design.md):
  // clocking a stopped LSDj would turn it slave and keep this mode from playing at 48 kHz. The two cases run in
  // different block sizes: 1024 frames here, 512 at 48 kHz.
  lsdjCase(
    "masterSync-44100",
    ROMS.lsdj,
    (rig) => lsdj(rig, ROMS.lsdj, songSav("Lsdj"), { mode: "masterSync" }),
    [...tap(0, 44100, by1024), { blocks: by1024(frames(44100, 1500)) }, ...tap(0, 44100, by1024), { blocks: by1024(frames(44100, 1200)) }],
    2,
    [0, 1],
    44100,
    by1024,
  ),
  lsdjCase("masterSync-48000", ROMS.lsdj, (rig) => lsdj(rig, ROMS.lsdj, songSav("Lsdj"), { mode: "masterSync" }), [...tap(), play(1500), ...tap(), play(1200)]),
];

runGroup("lsdj-modes", cases);
