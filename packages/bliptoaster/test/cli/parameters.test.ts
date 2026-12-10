// BlipToaster's DAW parameter lanes per build (docs/modular-graph-phase-f4a-design.md section 4.5): the table is the
// cart package's, and the shell's slot projection asks the `bliptoaster` role for the lanes of the chip its config names.
// The recording below was taken from the design commit's parameterMap.ts before the table moved, so this pins the
// MOVED table lane for lane: a lane added, dropped, renamed or renumbered changes what a host lists, and nothing else
// would notice.
import { test, expect, bootSession } from "retroplug-cli";
import { app, packFile } from "./rig.js";

const { blipToasterParameters, BLIPTOASTER_SPECS } = await app();

type Lane = { channel: number; cc: number; name: string; shortName: string };

/** The lanes as the shell expanded them before the move, recorded from 96d748e5c's parameterMap.ts. */
const RECORDED_LANES: Readonly<Record<string, readonly Lane[]>> = {
  "2a03": [
    { channel: 0, cc: 1, name: "Pulse 1 Duty", shortName: "P1 Duty" },
    { channel: 0, cc: 7, name: "Pulse 1 Volume", shortName: "P1 Vol" },
    { channel: 0, cc: 15, name: "Pulse 1 Velocity Curve", shortName: "P1 VelCrv" },
    { channel: 0, cc: 20, name: "Pulse 1 Envelope Mode", shortName: "P1 EnvMod" },
    { channel: 0, cc: 21, name: "Pulse 1 Sustain / Length Flag", shortName: "P1 Sus" },
    { channel: 0, cc: 22, name: "Pulse 1 Envelope Rate", shortName: "P1 EnvRat" },
    { channel: 0, cc: 23, name: "Pulse 1 Gate Length", shortName: "P1 Gate" },
    { channel: 0, cc: 24, name: "Pulse 1 Sweep Rate", shortName: "P1 SwpRat" },
    { channel: 0, cc: 25, name: "Pulse 1 Sweep Direction", shortName: "P1 SwpDir" },
    { channel: 0, cc: 26, name: "Pulse 1 Sweep Shift", shortName: "P1 SwpShf" },
    { channel: 0, cc: 64, name: "Pulse 1 Sustain Pedal", shortName: "P1 Pedal" },
    { channel: 0, cc: 115, name: "Pulse 1 MOD Hack", shortName: "P1 MOD" },
    { channel: 0, cc: 116, name: "Pulse 1 MOD Rate", shortName: "P1 MODRat" },
    { channel: 0, cc: 117, name: "Pulse 1 Fine Bend", shortName: "P1 Fine" },
    { channel: 1, cc: 1, name: "Pulse 2 Duty", shortName: "P2 Duty" },
    { channel: 1, cc: 7, name: "Pulse 2 Volume", shortName: "P2 Vol" },
    { channel: 1, cc: 15, name: "Pulse 2 Velocity Curve", shortName: "P2 VelCrv" },
    { channel: 1, cc: 20, name: "Pulse 2 Envelope Mode", shortName: "P2 EnvMod" },
    { channel: 1, cc: 21, name: "Pulse 2 Sustain / Length Flag", shortName: "P2 Sus" },
    { channel: 1, cc: 22, name: "Pulse 2 Envelope Rate", shortName: "P2 EnvRat" },
    { channel: 1, cc: 23, name: "Pulse 2 Gate Length", shortName: "P2 Gate" },
    { channel: 1, cc: 24, name: "Pulse 2 Sweep Rate", shortName: "P2 SwpRat" },
    { channel: 1, cc: 25, name: "Pulse 2 Sweep Direction", shortName: "P2 SwpDir" },
    { channel: 1, cc: 26, name: "Pulse 2 Sweep Shift", shortName: "P2 SwpShf" },
    { channel: 1, cc: 64, name: "Pulse 2 Sustain Pedal", shortName: "P2 Pedal" },
    { channel: 1, cc: 115, name: "Pulse 2 MOD Hack", shortName: "P2 MOD" },
    { channel: 1, cc: 116, name: "Pulse 2 MOD Rate", shortName: "P2 MODRat" },
    { channel: 1, cc: 117, name: "Pulse 2 Fine Bend", shortName: "P2 Fine" },
    { channel: 2, cc: 21, name: "Triangle Sustain / Length Flag", shortName: "Tri Sus" },
    { channel: 2, cc: 23, name: "Triangle Gate Length", shortName: "Tri Gate" },
    { channel: 2, cc: 27, name: "Triangle Linear Reload", shortName: "Tri LinRel" },
    { channel: 2, cc: 64, name: "Triangle Sustain Pedal", shortName: "Tri Pedal" },
    { channel: 2, cc: 117, name: "Triangle Fine Bend", shortName: "Tri Fine" },
    { channel: 3, cc: 7, name: "Noise Volume", shortName: "Noi Vol" },
    { channel: 3, cc: 15, name: "Noise Velocity Curve", shortName: "Noi VelCrv" },
    { channel: 3, cc: 20, name: "Noise Envelope Mode", shortName: "Noi EnvMod" },
    { channel: 3, cc: 21, name: "Noise Sustain / Length Flag", shortName: "Noi Sus" },
    { channel: 3, cc: 22, name: "Noise Envelope Rate", shortName: "Noi EnvRat" },
    { channel: 3, cc: 23, name: "Noise Gate Length", shortName: "Noi Gate" },
    { channel: 3, cc: 64, name: "Noise Sustain Pedal", shortName: "Noi Pedal" },
    { channel: 4, cc: 3, name: "DMC Sample Rate", shortName: "DMC Rate" },
    { channel: 4, cc: 9, name: "DMC Traveler Step", shortName: "DMC TrvStp" },
    { channel: 4, cc: 14, name: "DMC Kit / Index Mode", shortName: "DMC Kit" },
    { channel: 4, cc: 85, name: "DMC Address Override", shortName: "DMC AdrEn" },
    { channel: 4, cc: 86, name: "DMC Start Address", shortName: "DMC Start" },
    { channel: 4, cc: 87, name: "DMC Length Override", shortName: "DMC Len" },
    { channel: 4, cc: 88, name: "DMC Loop", shortName: "DMC Loop" },
    { channel: 4, cc: 89, name: "DMC Direct PCM", shortName: "DMC PCM" },
    { channel: 4, cc: 90, name: "DMC DAC Value", shortName: "DMC DAC" },
    { channel: 4, cc: 118, name: "DMC Wave Traveler", shortName: "DMC Trav" },
    { channel: 4, cc: 119, name: "DMC Traveler Speed", shortName: "DMC TrvSpd" },
  ],
  "vrc6": [
    { channel: 0, cc: 1, name: "Pulse 1 Duty", shortName: "P1 Duty" },
    { channel: 0, cc: 7, name: "Pulse 1 Volume", shortName: "P1 Vol" },
    { channel: 0, cc: 15, name: "Pulse 1 Velocity Curve", shortName: "P1 VelCrv" },
    { channel: 0, cc: 20, name: "Pulse 1 Envelope Mode", shortName: "P1 EnvMod" },
    { channel: 0, cc: 21, name: "Pulse 1 Sustain / Length Flag", shortName: "P1 Sus" },
    { channel: 0, cc: 22, name: "Pulse 1 Envelope Rate", shortName: "P1 EnvRat" },
    { channel: 0, cc: 23, name: "Pulse 1 Gate Length", shortName: "P1 Gate" },
    { channel: 0, cc: 24, name: "Pulse 1 Sweep Rate", shortName: "P1 SwpRat" },
    { channel: 0, cc: 25, name: "Pulse 1 Sweep Direction", shortName: "P1 SwpDir" },
    { channel: 0, cc: 26, name: "Pulse 1 Sweep Shift", shortName: "P1 SwpShf" },
    { channel: 0, cc: 64, name: "Pulse 1 Sustain Pedal", shortName: "P1 Pedal" },
    { channel: 0, cc: 115, name: "Pulse 1 MOD Hack", shortName: "P1 MOD" },
    { channel: 0, cc: 116, name: "Pulse 1 MOD Rate", shortName: "P1 MODRat" },
    { channel: 0, cc: 117, name: "Pulse 1 Fine Bend", shortName: "P1 Fine" },
    { channel: 1, cc: 1, name: "Pulse 2 Duty", shortName: "P2 Duty" },
    { channel: 1, cc: 7, name: "Pulse 2 Volume", shortName: "P2 Vol" },
    { channel: 1, cc: 15, name: "Pulse 2 Velocity Curve", shortName: "P2 VelCrv" },
    { channel: 1, cc: 20, name: "Pulse 2 Envelope Mode", shortName: "P2 EnvMod" },
    { channel: 1, cc: 21, name: "Pulse 2 Sustain / Length Flag", shortName: "P2 Sus" },
    { channel: 1, cc: 22, name: "Pulse 2 Envelope Rate", shortName: "P2 EnvRat" },
    { channel: 1, cc: 23, name: "Pulse 2 Gate Length", shortName: "P2 Gate" },
    { channel: 1, cc: 24, name: "Pulse 2 Sweep Rate", shortName: "P2 SwpRat" },
    { channel: 1, cc: 25, name: "Pulse 2 Sweep Direction", shortName: "P2 SwpDir" },
    { channel: 1, cc: 26, name: "Pulse 2 Sweep Shift", shortName: "P2 SwpShf" },
    { channel: 1, cc: 64, name: "Pulse 2 Sustain Pedal", shortName: "P2 Pedal" },
    { channel: 1, cc: 115, name: "Pulse 2 MOD Hack", shortName: "P2 MOD" },
    { channel: 1, cc: 116, name: "Pulse 2 MOD Rate", shortName: "P2 MODRat" },
    { channel: 1, cc: 117, name: "Pulse 2 Fine Bend", shortName: "P2 Fine" },
    { channel: 2, cc: 21, name: "Triangle Sustain / Length Flag", shortName: "Tri Sus" },
    { channel: 2, cc: 23, name: "Triangle Gate Length", shortName: "Tri Gate" },
    { channel: 2, cc: 27, name: "Triangle Linear Reload", shortName: "Tri LinRel" },
    { channel: 2, cc: 64, name: "Triangle Sustain Pedal", shortName: "Tri Pedal" },
    { channel: 2, cc: 117, name: "Triangle Fine Bend", shortName: "Tri Fine" },
    { channel: 3, cc: 7, name: "Noise Volume", shortName: "Noi Vol" },
    { channel: 3, cc: 15, name: "Noise Velocity Curve", shortName: "Noi VelCrv" },
    { channel: 3, cc: 20, name: "Noise Envelope Mode", shortName: "Noi EnvMod" },
    { channel: 3, cc: 21, name: "Noise Sustain / Length Flag", shortName: "Noi Sus" },
    { channel: 3, cc: 22, name: "Noise Envelope Rate", shortName: "Noi EnvRat" },
    { channel: 3, cc: 23, name: "Noise Gate Length", shortName: "Noi Gate" },
    { channel: 3, cc: 64, name: "Noise Sustain Pedal", shortName: "Noi Pedal" },
    { channel: 4, cc: 3, name: "DMC Sample Rate", shortName: "DMC Rate" },
    { channel: 4, cc: 9, name: "DMC Traveler Step", shortName: "DMC TrvStp" },
    { channel: 4, cc: 14, name: "DMC Kit / Index Mode", shortName: "DMC Kit" },
    { channel: 4, cc: 85, name: "DMC Address Override", shortName: "DMC AdrEn" },
    { channel: 4, cc: 86, name: "DMC Start Address", shortName: "DMC Start" },
    { channel: 4, cc: 87, name: "DMC Length Override", shortName: "DMC Len" },
    { channel: 4, cc: 88, name: "DMC Loop", shortName: "DMC Loop" },
    { channel: 4, cc: 89, name: "DMC Direct PCM", shortName: "DMC PCM" },
    { channel: 4, cc: 90, name: "DMC DAC Value", shortName: "DMC DAC" },
    { channel: 4, cc: 118, name: "DMC Wave Traveler", shortName: "DMC Trav" },
    { channel: 4, cc: 119, name: "DMC Traveler Speed", shortName: "DMC TrvSpd" },
    { channel: 5, cc: 1, name: "VRC6 Pulse 1 Duty", shortName: "V6P1 Duty" },
    { channel: 5, cc: 7, name: "VRC6 Pulse 1 Volume", shortName: "V6P1 Vol" },
    { channel: 5, cc: 15, name: "VRC6 Pulse 1 Velocity Curve", shortName: "V6P1 VelCrv" },
    { channel: 5, cc: 64, name: "VRC6 Pulse 1 Sustain Pedal", shortName: "V6P1 Pedal" },
    { channel: 5, cc: 117, name: "VRC6 Pulse 1 Fine Bend", shortName: "V6P1 Fine" },
    { channel: 6, cc: 1, name: "VRC6 Pulse 2 Duty", shortName: "V6P2 Duty" },
    { channel: 6, cc: 7, name: "VRC6 Pulse 2 Volume", shortName: "V6P2 Vol" },
    { channel: 6, cc: 15, name: "VRC6 Pulse 2 Velocity Curve", shortName: "V6P2 VelCrv" },
    { channel: 6, cc: 64, name: "VRC6 Pulse 2 Sustain Pedal", shortName: "V6P2 Pedal" },
    { channel: 6, cc: 117, name: "VRC6 Pulse 2 Fine Bend", shortName: "V6P2 Fine" },
    { channel: 7, cc: 7, name: "VRC6 Saw Volume", shortName: "Saw Vol" },
    { channel: 7, cc: 15, name: "VRC6 Saw Velocity Curve", shortName: "Saw VelCrv" },
    { channel: 7, cc: 64, name: "VRC6 Saw Sustain Pedal", shortName: "Saw Pedal" },
    { channel: 7, cc: 117, name: "VRC6 Saw Fine Bend", shortName: "Saw Fine" },
    { channel: 7, cc: 71, name: "VRC6 Saw Overdrive", shortName: "Saw Drive" },
    { channel: 11, cc: 1, name: "Poly Duty", shortName: "Poly Duty" },
    { channel: 11, cc: 7, name: "Poly Volume", shortName: "Poly Vol" },
    { channel: 11, cc: 15, name: "Poly Velocity Curve", shortName: "Poly VelCrv" },
    { channel: 11, cc: 64, name: "Poly Sustain Pedal", shortName: "Poly Pedal" },
    { channel: 11, cc: 115, name: "Poly MOD Hack", shortName: "Poly MOD" },
    { channel: 11, cc: 116, name: "Poly MOD Rate", shortName: "Poly MODRat" },
    { channel: 11, cc: 117, name: "Poly Fine Bend", shortName: "Poly Fine" },
  ],
  "vrc7": [
    { channel: 0, cc: 1, name: "Pulse 1 Duty", shortName: "P1 Duty" },
    { channel: 0, cc: 7, name: "Pulse 1 Volume", shortName: "P1 Vol" },
    { channel: 0, cc: 20, name: "Pulse 1 Envelope Mode", shortName: "P1 EnvMod" },
    { channel: 0, cc: 21, name: "Pulse 1 Sustain / Length Flag", shortName: "P1 Sus" },
    { channel: 0, cc: 22, name: "Pulse 1 Envelope Rate", shortName: "P1 EnvRat" },
    { channel: 0, cc: 23, name: "Pulse 1 Gate Length", shortName: "P1 Gate" },
    { channel: 0, cc: 24, name: "Pulse 1 Sweep Rate", shortName: "P1 SwpRat" },
    { channel: 0, cc: 25, name: "Pulse 1 Sweep Direction", shortName: "P1 SwpDir" },
    { channel: 0, cc: 26, name: "Pulse 1 Sweep Shift", shortName: "P1 SwpShf" },
    { channel: 0, cc: 64, name: "Pulse 1 Sustain Pedal", shortName: "P1 Pedal" },
    { channel: 0, cc: 115, name: "Pulse 1 MOD Hack", shortName: "P1 MOD" },
    { channel: 0, cc: 116, name: "Pulse 1 MOD Rate", shortName: "P1 MODRat" },
    { channel: 0, cc: 117, name: "Pulse 1 Fine Bend", shortName: "P1 Fine" },
    { channel: 1, cc: 1, name: "Pulse 2 Duty", shortName: "P2 Duty" },
    { channel: 1, cc: 7, name: "Pulse 2 Volume", shortName: "P2 Vol" },
    { channel: 1, cc: 20, name: "Pulse 2 Envelope Mode", shortName: "P2 EnvMod" },
    { channel: 1, cc: 21, name: "Pulse 2 Sustain / Length Flag", shortName: "P2 Sus" },
    { channel: 1, cc: 22, name: "Pulse 2 Envelope Rate", shortName: "P2 EnvRat" },
    { channel: 1, cc: 23, name: "Pulse 2 Gate Length", shortName: "P2 Gate" },
    { channel: 1, cc: 24, name: "Pulse 2 Sweep Rate", shortName: "P2 SwpRat" },
    { channel: 1, cc: 25, name: "Pulse 2 Sweep Direction", shortName: "P2 SwpDir" },
    { channel: 1, cc: 26, name: "Pulse 2 Sweep Shift", shortName: "P2 SwpShf" },
    { channel: 1, cc: 64, name: "Pulse 2 Sustain Pedal", shortName: "P2 Pedal" },
    { channel: 1, cc: 115, name: "Pulse 2 MOD Hack", shortName: "P2 MOD" },
    { channel: 1, cc: 116, name: "Pulse 2 MOD Rate", shortName: "P2 MODRat" },
    { channel: 1, cc: 117, name: "Pulse 2 Fine Bend", shortName: "P2 Fine" },
    { channel: 2, cc: 21, name: "Triangle Sustain / Length Flag", shortName: "Tri Sus" },
    { channel: 2, cc: 23, name: "Triangle Gate Length", shortName: "Tri Gate" },
    { channel: 2, cc: 27, name: "Triangle Linear Reload", shortName: "Tri LinRel" },
    { channel: 2, cc: 64, name: "Triangle Sustain Pedal", shortName: "Tri Pedal" },
    { channel: 2, cc: 117, name: "Triangle Fine Bend", shortName: "Tri Fine" },
    { channel: 3, cc: 7, name: "Noise Volume", shortName: "Noi Vol" },
    { channel: 3, cc: 20, name: "Noise Envelope Mode", shortName: "Noi EnvMod" },
    { channel: 3, cc: 21, name: "Noise Sustain / Length Flag", shortName: "Noi Sus" },
    { channel: 3, cc: 22, name: "Noise Envelope Rate", shortName: "Noi EnvRat" },
    { channel: 3, cc: 23, name: "Noise Gate Length", shortName: "Noi Gate" },
    { channel: 3, cc: 64, name: "Noise Sustain Pedal", shortName: "Noi Pedal" },
    { channel: 4, cc: 3, name: "DMC Sample Rate", shortName: "DMC Rate" },
    { channel: 4, cc: 9, name: "DMC Traveler Step", shortName: "DMC TrvStp" },
    { channel: 4, cc: 14, name: "DMC Kit / Index Mode", shortName: "DMC Kit" },
    { channel: 4, cc: 85, name: "DMC Address Override", shortName: "DMC AdrEn" },
    { channel: 4, cc: 86, name: "DMC Start Address", shortName: "DMC Start" },
    { channel: 4, cc: 87, name: "DMC Length Override", shortName: "DMC Len" },
    { channel: 4, cc: 88, name: "DMC Loop", shortName: "DMC Loop" },
    { channel: 4, cc: 89, name: "DMC Direct PCM", shortName: "DMC PCM" },
    { channel: 4, cc: 90, name: "DMC DAC Value", shortName: "DMC DAC" },
    { channel: 4, cc: 118, name: "DMC Wave Traveler", shortName: "DMC Trav" },
    { channel: 4, cc: 119, name: "DMC Traveler Speed", shortName: "DMC TrvSpd" },
    { channel: 5, cc: 7, name: "FM 1 Volume", shortName: "FM1 Vol" },
    { channel: 5, cc: 64, name: "FM 1 Sustain Pedal", shortName: "FM1 Pedal" },
    { channel: 5, cc: 117, name: "FM 1 Fine Bend", shortName: "FM1 Fine" },
    { channel: 5, cc: 70, name: "FM Sustain Level", shortName: "FMSus" },
    { channel: 5, cc: 71, name: "FM Harmonic Intensity", shortName: "FMHarm" },
    { channel: 5, cc: 72, name: "FM Release", shortName: "FMRel" },
    { channel: 5, cc: 73, name: "FM Attack", shortName: "FMAtk" },
    { channel: 5, cc: 74, name: "FM Brightness", shortName: "FMBrt" },
    { channel: 5, cc: 75, name: "FM Decay", shortName: "FMDec" },
    { channel: 5, cc: 102, name: "FM Modulator Multiple", shortName: "FMMMul" },
    { channel: 5, cc: 103, name: "FM Carrier Multiple", shortName: "FMCMul" },
    { channel: 5, cc: 104, name: "FM Modulator Attack", shortName: "FMMAtk" },
    { channel: 5, cc: 105, name: "FM Modulator Decay", shortName: "FMMDec" },
    { channel: 5, cc: 106, name: "FM Modulator Sustain", shortName: "FMMSus" },
    { channel: 5, cc: 107, name: "FM Modulator Release", shortName: "FMMRel" },
    { channel: 5, cc: 108, name: "FM Vibrato", shortName: "FMVib" },
    { channel: 5, cc: 109, name: "FM Tremolo", shortName: "FMTrm" },
    { channel: 5, cc: 110, name: "FM Sustaining Envelope", shortName: "FMEG" },
    { channel: 5, cc: 111, name: "FM Modulator Waveform", shortName: "FMMWav" },
    { channel: 5, cc: 112, name: "FM Carrier Waveform", shortName: "FMCWav" },
    { channel: 5, cc: 113, name: "FM Key-Scale Level", shortName: "FMKSL" },
    { channel: 5, cc: 114, name: "FM Key-Scale Rate", shortName: "FMKSR" },
    { channel: 6, cc: 7, name: "FM 2 Volume", shortName: "FM2 Vol" },
    { channel: 6, cc: 64, name: "FM 2 Sustain Pedal", shortName: "FM2 Pedal" },
    { channel: 6, cc: 117, name: "FM 2 Fine Bend", shortName: "FM2 Fine" },
    { channel: 7, cc: 7, name: "FM 3 Volume", shortName: "FM3 Vol" },
    { channel: 7, cc: 64, name: "FM 3 Sustain Pedal", shortName: "FM3 Pedal" },
    { channel: 7, cc: 117, name: "FM 3 Fine Bend", shortName: "FM3 Fine" },
    { channel: 8, cc: 7, name: "FM 4 Volume", shortName: "FM4 Vol" },
    { channel: 8, cc: 64, name: "FM 4 Sustain Pedal", shortName: "FM4 Pedal" },
    { channel: 8, cc: 117, name: "FM 4 Fine Bend", shortName: "FM4 Fine" },
    { channel: 9, cc: 7, name: "FM 5 Volume", shortName: "FM5 Vol" },
    { channel: 9, cc: 64, name: "FM 5 Sustain Pedal", shortName: "FM5 Pedal" },
    { channel: 9, cc: 117, name: "FM 5 Fine Bend", shortName: "FM5 Fine" },
    { channel: 10, cc: 7, name: "FM 6 Volume", shortName: "FM6 Vol" },
    { channel: 10, cc: 64, name: "FM 6 Sustain Pedal", shortName: "FM6 Pedal" },
    { channel: 10, cc: 117, name: "FM 6 Fine Bend", shortName: "FM6 Fine" },
    { channel: 11, cc: 7, name: "Poly Volume", shortName: "Poly Vol" },
    { channel: 11, cc: 64, name: "Poly Sustain Pedal", shortName: "Poly Pedal" },
    { channel: 11, cc: 117, name: "Poly Fine Bend", shortName: "Poly Fine" },
  ],
  "s5b": [
    { channel: 0, cc: 1, name: "Pulse 1 Duty", shortName: "P1 Duty" },
    { channel: 0, cc: 7, name: "Pulse 1 Volume", shortName: "P1 Vol" },
    { channel: 0, cc: 15, name: "Pulse 1 Velocity Curve", shortName: "P1 VelCrv" },
    { channel: 0, cc: 20, name: "Pulse 1 Envelope Mode", shortName: "P1 EnvMod" },
    { channel: 0, cc: 21, name: "Pulse 1 Sustain / Length Flag", shortName: "P1 Sus" },
    { channel: 0, cc: 22, name: "Pulse 1 Envelope Rate", shortName: "P1 EnvRat" },
    { channel: 0, cc: 23, name: "Pulse 1 Gate Length", shortName: "P1 Gate" },
    { channel: 0, cc: 24, name: "Pulse 1 Sweep Rate", shortName: "P1 SwpRat" },
    { channel: 0, cc: 25, name: "Pulse 1 Sweep Direction", shortName: "P1 SwpDir" },
    { channel: 0, cc: 26, name: "Pulse 1 Sweep Shift", shortName: "P1 SwpShf" },
    { channel: 0, cc: 64, name: "Pulse 1 Sustain Pedal", shortName: "P1 Pedal" },
    { channel: 0, cc: 115, name: "Pulse 1 MOD Hack", shortName: "P1 MOD" },
    { channel: 0, cc: 116, name: "Pulse 1 MOD Rate", shortName: "P1 MODRat" },
    { channel: 0, cc: 117, name: "Pulse 1 Fine Bend", shortName: "P1 Fine" },
    { channel: 1, cc: 1, name: "Pulse 2 Duty", shortName: "P2 Duty" },
    { channel: 1, cc: 7, name: "Pulse 2 Volume", shortName: "P2 Vol" },
    { channel: 1, cc: 15, name: "Pulse 2 Velocity Curve", shortName: "P2 VelCrv" },
    { channel: 1, cc: 20, name: "Pulse 2 Envelope Mode", shortName: "P2 EnvMod" },
    { channel: 1, cc: 21, name: "Pulse 2 Sustain / Length Flag", shortName: "P2 Sus" },
    { channel: 1, cc: 22, name: "Pulse 2 Envelope Rate", shortName: "P2 EnvRat" },
    { channel: 1, cc: 23, name: "Pulse 2 Gate Length", shortName: "P2 Gate" },
    { channel: 1, cc: 24, name: "Pulse 2 Sweep Rate", shortName: "P2 SwpRat" },
    { channel: 1, cc: 25, name: "Pulse 2 Sweep Direction", shortName: "P2 SwpDir" },
    { channel: 1, cc: 26, name: "Pulse 2 Sweep Shift", shortName: "P2 SwpShf" },
    { channel: 1, cc: 64, name: "Pulse 2 Sustain Pedal", shortName: "P2 Pedal" },
    { channel: 1, cc: 115, name: "Pulse 2 MOD Hack", shortName: "P2 MOD" },
    { channel: 1, cc: 116, name: "Pulse 2 MOD Rate", shortName: "P2 MODRat" },
    { channel: 1, cc: 117, name: "Pulse 2 Fine Bend", shortName: "P2 Fine" },
    { channel: 2, cc: 21, name: "Triangle Sustain / Length Flag", shortName: "Tri Sus" },
    { channel: 2, cc: 23, name: "Triangle Gate Length", shortName: "Tri Gate" },
    { channel: 2, cc: 27, name: "Triangle Linear Reload", shortName: "Tri LinRel" },
    { channel: 2, cc: 64, name: "Triangle Sustain Pedal", shortName: "Tri Pedal" },
    { channel: 2, cc: 117, name: "Triangle Fine Bend", shortName: "Tri Fine" },
    { channel: 3, cc: 7, name: "Noise Volume", shortName: "Noi Vol" },
    { channel: 3, cc: 15, name: "Noise Velocity Curve", shortName: "Noi VelCrv" },
    { channel: 3, cc: 20, name: "Noise Envelope Mode", shortName: "Noi EnvMod" },
    { channel: 3, cc: 21, name: "Noise Sustain / Length Flag", shortName: "Noi Sus" },
    { channel: 3, cc: 22, name: "Noise Envelope Rate", shortName: "Noi EnvRat" },
    { channel: 3, cc: 23, name: "Noise Gate Length", shortName: "Noi Gate" },
    { channel: 3, cc: 64, name: "Noise Sustain Pedal", shortName: "Noi Pedal" },
    { channel: 4, cc: 3, name: "DMC Sample Rate", shortName: "DMC Rate" },
    { channel: 4, cc: 9, name: "DMC Traveler Step", shortName: "DMC TrvStp" },
    { channel: 4, cc: 14, name: "DMC Kit / Index Mode", shortName: "DMC Kit" },
    { channel: 4, cc: 85, name: "DMC Address Override", shortName: "DMC AdrEn" },
    { channel: 4, cc: 86, name: "DMC Start Address", shortName: "DMC Start" },
    { channel: 4, cc: 87, name: "DMC Length Override", shortName: "DMC Len" },
    { channel: 4, cc: 88, name: "DMC Loop", shortName: "DMC Loop" },
    { channel: 4, cc: 89, name: "DMC Direct PCM", shortName: "DMC PCM" },
    { channel: 4, cc: 90, name: "DMC DAC Value", shortName: "DMC DAC" },
    { channel: 4, cc: 118, name: "DMC Wave Traveler", shortName: "DMC Trav" },
    { channel: 4, cc: 119, name: "DMC Traveler Speed", shortName: "DMC TrvSpd" },
    { channel: 5, cc: 7, name: "Square A Volume", shortName: "SqA Vol" },
    { channel: 5, cc: 20, name: "Square A Envelope Mode", shortName: "SqA EnvMod" },
    { channel: 5, cc: 64, name: "Square A Sustain Pedal", shortName: "SqA Pedal" },
    { channel: 5, cc: 117, name: "Square A Fine Bend", shortName: "SqA Fine" },
    { channel: 5, cc: 28, name: "S5B Envelope Rate", shortName: "S5BRat" },
    { channel: 5, cc: 29, name: "S5B Envelope Shape", shortName: "S5BShp" },
    { channel: 5, cc: 30, name: "S5B Noise Period", shortName: "S5BNoi" },
    { channel: 6, cc: 7, name: "Square B Volume", shortName: "SqB Vol" },
    { channel: 6, cc: 20, name: "Square B Envelope Mode", shortName: "SqB EnvMod" },
    { channel: 6, cc: 64, name: "Square B Sustain Pedal", shortName: "SqB Pedal" },
    { channel: 6, cc: 117, name: "Square B Fine Bend", shortName: "SqB Fine" },
    { channel: 7, cc: 7, name: "Square C Volume", shortName: "SqC Vol" },
    { channel: 7, cc: 20, name: "Square C Envelope Mode", shortName: "SqC EnvMod" },
    { channel: 7, cc: 64, name: "Square C Sustain Pedal", shortName: "SqC Pedal" },
    { channel: 7, cc: 117, name: "Square C Fine Bend", shortName: "SqC Fine" },
  ],
  "n163": [
    { channel: 0, cc: 1, name: "Pulse 1 Duty", shortName: "P1 Duty" },
    { channel: 0, cc: 7, name: "Pulse 1 Volume", shortName: "P1 Vol" },
    { channel: 0, cc: 15, name: "Pulse 1 Velocity Curve", shortName: "P1 VelCrv" },
    { channel: 0, cc: 20, name: "Pulse 1 Envelope Mode", shortName: "P1 EnvMod" },
    { channel: 0, cc: 21, name: "Pulse 1 Sustain / Length Flag", shortName: "P1 Sus" },
    { channel: 0, cc: 22, name: "Pulse 1 Envelope Rate", shortName: "P1 EnvRat" },
    { channel: 0, cc: 23, name: "Pulse 1 Gate Length", shortName: "P1 Gate" },
    { channel: 0, cc: 24, name: "Pulse 1 Sweep Rate", shortName: "P1 SwpRat" },
    { channel: 0, cc: 25, name: "Pulse 1 Sweep Direction", shortName: "P1 SwpDir" },
    { channel: 0, cc: 26, name: "Pulse 1 Sweep Shift", shortName: "P1 SwpShf" },
    { channel: 0, cc: 64, name: "Pulse 1 Sustain Pedal", shortName: "P1 Pedal" },
    { channel: 0, cc: 115, name: "Pulse 1 MOD Hack", shortName: "P1 MOD" },
    { channel: 0, cc: 116, name: "Pulse 1 MOD Rate", shortName: "P1 MODRat" },
    { channel: 0, cc: 117, name: "Pulse 1 Fine Bend", shortName: "P1 Fine" },
    { channel: 1, cc: 1, name: "Pulse 2 Duty", shortName: "P2 Duty" },
    { channel: 1, cc: 7, name: "Pulse 2 Volume", shortName: "P2 Vol" },
    { channel: 1, cc: 15, name: "Pulse 2 Velocity Curve", shortName: "P2 VelCrv" },
    { channel: 1, cc: 20, name: "Pulse 2 Envelope Mode", shortName: "P2 EnvMod" },
    { channel: 1, cc: 21, name: "Pulse 2 Sustain / Length Flag", shortName: "P2 Sus" },
    { channel: 1, cc: 22, name: "Pulse 2 Envelope Rate", shortName: "P2 EnvRat" },
    { channel: 1, cc: 23, name: "Pulse 2 Gate Length", shortName: "P2 Gate" },
    { channel: 1, cc: 24, name: "Pulse 2 Sweep Rate", shortName: "P2 SwpRat" },
    { channel: 1, cc: 25, name: "Pulse 2 Sweep Direction", shortName: "P2 SwpDir" },
    { channel: 1, cc: 26, name: "Pulse 2 Sweep Shift", shortName: "P2 SwpShf" },
    { channel: 1, cc: 64, name: "Pulse 2 Sustain Pedal", shortName: "P2 Pedal" },
    { channel: 1, cc: 115, name: "Pulse 2 MOD Hack", shortName: "P2 MOD" },
    { channel: 1, cc: 116, name: "Pulse 2 MOD Rate", shortName: "P2 MODRat" },
    { channel: 1, cc: 117, name: "Pulse 2 Fine Bend", shortName: "P2 Fine" },
    { channel: 2, cc: 21, name: "Triangle Sustain / Length Flag", shortName: "Tri Sus" },
    { channel: 2, cc: 23, name: "Triangle Gate Length", shortName: "Tri Gate" },
    { channel: 2, cc: 27, name: "Triangle Linear Reload", shortName: "Tri LinRel" },
    { channel: 2, cc: 64, name: "Triangle Sustain Pedal", shortName: "Tri Pedal" },
    { channel: 2, cc: 117, name: "Triangle Fine Bend", shortName: "Tri Fine" },
    { channel: 3, cc: 7, name: "Noise Volume", shortName: "Noi Vol" },
    { channel: 3, cc: 15, name: "Noise Velocity Curve", shortName: "Noi VelCrv" },
    { channel: 3, cc: 20, name: "Noise Envelope Mode", shortName: "Noi EnvMod" },
    { channel: 3, cc: 21, name: "Noise Sustain / Length Flag", shortName: "Noi Sus" },
    { channel: 3, cc: 22, name: "Noise Envelope Rate", shortName: "Noi EnvRat" },
    { channel: 3, cc: 23, name: "Noise Gate Length", shortName: "Noi Gate" },
    { channel: 3, cc: 64, name: "Noise Sustain Pedal", shortName: "Noi Pedal" },
    { channel: 4, cc: 3, name: "DMC Sample Rate", shortName: "DMC Rate" },
    { channel: 4, cc: 9, name: "DMC Traveler Step", shortName: "DMC TrvStp" },
    { channel: 4, cc: 14, name: "DMC Kit / Index Mode", shortName: "DMC Kit" },
    { channel: 4, cc: 85, name: "DMC Address Override", shortName: "DMC AdrEn" },
    { channel: 4, cc: 86, name: "DMC Start Address", shortName: "DMC Start" },
    { channel: 4, cc: 87, name: "DMC Length Override", shortName: "DMC Len" },
    { channel: 4, cc: 88, name: "DMC Loop", shortName: "DMC Loop" },
    { channel: 4, cc: 89, name: "DMC Direct PCM", shortName: "DMC PCM" },
    { channel: 4, cc: 90, name: "DMC DAC Value", shortName: "DMC DAC" },
    { channel: 4, cc: 118, name: "DMC Wave Traveler", shortName: "DMC Trav" },
    { channel: 4, cc: 119, name: "DMC Traveler Speed", shortName: "DMC TrvSpd" },
    { channel: 5, cc: 1, name: "Wave 0 Duty", shortName: "W0 Duty" },
    { channel: 5, cc: 7, name: "Wave 0 Volume", shortName: "W0 Vol" },
    { channel: 5, cc: 15, name: "Wave 0 Velocity Curve", shortName: "W0 VelCrv" },
    { channel: 5, cc: 64, name: "Wave 0 Sustain Pedal", shortName: "W0 Pedal" },
    { channel: 5, cc: 117, name: "Wave 0 Fine Bend", shortName: "W0 Fine" },
    { channel: 6, cc: 1, name: "Wave 1 Duty", shortName: "W1 Duty" },
    { channel: 6, cc: 7, name: "Wave 1 Volume", shortName: "W1 Vol" },
    { channel: 6, cc: 15, name: "Wave 1 Velocity Curve", shortName: "W1 VelCrv" },
    { channel: 6, cc: 64, name: "Wave 1 Sustain Pedal", shortName: "W1 Pedal" },
    { channel: 6, cc: 117, name: "Wave 1 Fine Bend", shortName: "W1 Fine" },
    { channel: 7, cc: 1, name: "Wave 2 Duty", shortName: "W2 Duty" },
    { channel: 7, cc: 7, name: "Wave 2 Volume", shortName: "W2 Vol" },
    { channel: 7, cc: 15, name: "Wave 2 Velocity Curve", shortName: "W2 VelCrv" },
    { channel: 7, cc: 64, name: "Wave 2 Sustain Pedal", shortName: "W2 Pedal" },
    { channel: 7, cc: 117, name: "Wave 2 Fine Bend", shortName: "W2 Fine" },
    { channel: 8, cc: 1, name: "Wave 3 Duty", shortName: "W3 Duty" },
    { channel: 8, cc: 7, name: "Wave 3 Volume", shortName: "W3 Vol" },
    { channel: 8, cc: 15, name: "Wave 3 Velocity Curve", shortName: "W3 VelCrv" },
    { channel: 8, cc: 64, name: "Wave 3 Sustain Pedal", shortName: "W3 Pedal" },
    { channel: 8, cc: 117, name: "Wave 3 Fine Bend", shortName: "W3 Fine" },
  ],
  "mmc5": [
    { channel: 0, cc: 1, name: "Pulse 1 Duty", shortName: "P1 Duty" },
    { channel: 0, cc: 7, name: "Pulse 1 Volume", shortName: "P1 Vol" },
    { channel: 0, cc: 15, name: "Pulse 1 Velocity Curve", shortName: "P1 VelCrv" },
    { channel: 0, cc: 20, name: "Pulse 1 Envelope Mode", shortName: "P1 EnvMod" },
    { channel: 0, cc: 21, name: "Pulse 1 Sustain / Length Flag", shortName: "P1 Sus" },
    { channel: 0, cc: 22, name: "Pulse 1 Envelope Rate", shortName: "P1 EnvRat" },
    { channel: 0, cc: 23, name: "Pulse 1 Gate Length", shortName: "P1 Gate" },
    { channel: 0, cc: 24, name: "Pulse 1 Sweep Rate", shortName: "P1 SwpRat" },
    { channel: 0, cc: 25, name: "Pulse 1 Sweep Direction", shortName: "P1 SwpDir" },
    { channel: 0, cc: 26, name: "Pulse 1 Sweep Shift", shortName: "P1 SwpShf" },
    { channel: 0, cc: 64, name: "Pulse 1 Sustain Pedal", shortName: "P1 Pedal" },
    { channel: 0, cc: 115, name: "Pulse 1 MOD Hack", shortName: "P1 MOD" },
    { channel: 0, cc: 116, name: "Pulse 1 MOD Rate", shortName: "P1 MODRat" },
    { channel: 0, cc: 117, name: "Pulse 1 Fine Bend", shortName: "P1 Fine" },
    { channel: 1, cc: 1, name: "Pulse 2 Duty", shortName: "P2 Duty" },
    { channel: 1, cc: 7, name: "Pulse 2 Volume", shortName: "P2 Vol" },
    { channel: 1, cc: 15, name: "Pulse 2 Velocity Curve", shortName: "P2 VelCrv" },
    { channel: 1, cc: 20, name: "Pulse 2 Envelope Mode", shortName: "P2 EnvMod" },
    { channel: 1, cc: 21, name: "Pulse 2 Sustain / Length Flag", shortName: "P2 Sus" },
    { channel: 1, cc: 22, name: "Pulse 2 Envelope Rate", shortName: "P2 EnvRat" },
    { channel: 1, cc: 23, name: "Pulse 2 Gate Length", shortName: "P2 Gate" },
    { channel: 1, cc: 24, name: "Pulse 2 Sweep Rate", shortName: "P2 SwpRat" },
    { channel: 1, cc: 25, name: "Pulse 2 Sweep Direction", shortName: "P2 SwpDir" },
    { channel: 1, cc: 26, name: "Pulse 2 Sweep Shift", shortName: "P2 SwpShf" },
    { channel: 1, cc: 64, name: "Pulse 2 Sustain Pedal", shortName: "P2 Pedal" },
    { channel: 1, cc: 115, name: "Pulse 2 MOD Hack", shortName: "P2 MOD" },
    { channel: 1, cc: 116, name: "Pulse 2 MOD Rate", shortName: "P2 MODRat" },
    { channel: 1, cc: 117, name: "Pulse 2 Fine Bend", shortName: "P2 Fine" },
    { channel: 2, cc: 21, name: "Triangle Sustain / Length Flag", shortName: "Tri Sus" },
    { channel: 2, cc: 23, name: "Triangle Gate Length", shortName: "Tri Gate" },
    { channel: 2, cc: 27, name: "Triangle Linear Reload", shortName: "Tri LinRel" },
    { channel: 2, cc: 64, name: "Triangle Sustain Pedal", shortName: "Tri Pedal" },
    { channel: 2, cc: 117, name: "Triangle Fine Bend", shortName: "Tri Fine" },
    { channel: 3, cc: 7, name: "Noise Volume", shortName: "Noi Vol" },
    { channel: 3, cc: 15, name: "Noise Velocity Curve", shortName: "Noi VelCrv" },
    { channel: 3, cc: 20, name: "Noise Envelope Mode", shortName: "Noi EnvMod" },
    { channel: 3, cc: 21, name: "Noise Sustain / Length Flag", shortName: "Noi Sus" },
    { channel: 3, cc: 22, name: "Noise Envelope Rate", shortName: "Noi EnvRat" },
    { channel: 3, cc: 23, name: "Noise Gate Length", shortName: "Noi Gate" },
    { channel: 3, cc: 64, name: "Noise Sustain Pedal", shortName: "Noi Pedal" },
    { channel: 4, cc: 3, name: "DMC Sample Rate", shortName: "DMC Rate" },
    { channel: 4, cc: 9, name: "DMC Traveler Step", shortName: "DMC TrvStp" },
    { channel: 4, cc: 14, name: "DMC Kit / Index Mode", shortName: "DMC Kit" },
    { channel: 4, cc: 85, name: "DMC Address Override", shortName: "DMC AdrEn" },
    { channel: 4, cc: 86, name: "DMC Start Address", shortName: "DMC Start" },
    { channel: 4, cc: 87, name: "DMC Length Override", shortName: "DMC Len" },
    { channel: 4, cc: 88, name: "DMC Loop", shortName: "DMC Loop" },
    { channel: 4, cc: 89, name: "DMC Direct PCM", shortName: "DMC PCM" },
    { channel: 4, cc: 90, name: "DMC DAC Value", shortName: "DMC DAC" },
    { channel: 4, cc: 118, name: "DMC Wave Traveler", shortName: "DMC Trav" },
    { channel: 4, cc: 119, name: "DMC Traveler Speed", shortName: "DMC TrvSpd" },
    { channel: 5, cc: 1, name: "MMC5 Pulse 1 Duty", shortName: "M5P1 Duty" },
    { channel: 5, cc: 7, name: "MMC5 Pulse 1 Volume", shortName: "M5P1 Vol" },
    { channel: 5, cc: 15, name: "MMC5 Pulse 1 Velocity Curve", shortName: "M5P1 VelCrv" },
    { channel: 5, cc: 20, name: "MMC5 Pulse 1 Envelope Mode", shortName: "M5P1 EnvMod" },
    { channel: 5, cc: 21, name: "MMC5 Pulse 1 Sustain / Length Flag", shortName: "M5P1 Sus" },
    { channel: 5, cc: 22, name: "MMC5 Pulse 1 Envelope Rate", shortName: "M5P1 EnvRat" },
    { channel: 5, cc: 23, name: "MMC5 Pulse 1 Gate Length", shortName: "M5P1 Gate" },
    { channel: 5, cc: 64, name: "MMC5 Pulse 1 Sustain Pedal", shortName: "M5P1 Pedal" },
    { channel: 5, cc: 115, name: "MMC5 Pulse 1 MOD Hack", shortName: "M5P1 MOD" },
    { channel: 5, cc: 116, name: "MMC5 Pulse 1 MOD Rate", shortName: "M5P1 MODRat" },
    { channel: 5, cc: 117, name: "MMC5 Pulse 1 Fine Bend", shortName: "M5P1 Fine" },
    { channel: 6, cc: 1, name: "MMC5 Pulse 2 Duty", shortName: "M5P2 Duty" },
    { channel: 6, cc: 7, name: "MMC5 Pulse 2 Volume", shortName: "M5P2 Vol" },
    { channel: 6, cc: 15, name: "MMC5 Pulse 2 Velocity Curve", shortName: "M5P2 VelCrv" },
    { channel: 6, cc: 20, name: "MMC5 Pulse 2 Envelope Mode", shortName: "M5P2 EnvMod" },
    { channel: 6, cc: 21, name: "MMC5 Pulse 2 Sustain / Length Flag", shortName: "M5P2 Sus" },
    { channel: 6, cc: 22, name: "MMC5 Pulse 2 Envelope Rate", shortName: "M5P2 EnvRat" },
    { channel: 6, cc: 23, name: "MMC5 Pulse 2 Gate Length", shortName: "M5P2 Gate" },
    { channel: 6, cc: 64, name: "MMC5 Pulse 2 Sustain Pedal", shortName: "M5P2 Pedal" },
    { channel: 6, cc: 115, name: "MMC5 Pulse 2 MOD Hack", shortName: "M5P2 MOD" },
    { channel: 6, cc: 116, name: "MMC5 Pulse 2 MOD Rate", shortName: "M5P2 MODRat" },
    { channel: 6, cc: 117, name: "MMC5 Pulse 2 Fine Bend", shortName: "M5P2 Fine" },
    { channel: 11, cc: 1, name: "Poly Duty", shortName: "Poly Duty" },
    { channel: 11, cc: 7, name: "Poly Volume", shortName: "Poly Vol" },
    { channel: 11, cc: 15, name: "Poly Velocity Curve", shortName: "Poly VelCrv" },
    { channel: 11, cc: 64, name: "Poly Sustain Pedal", shortName: "Poly Pedal" },
    { channel: 11, cc: 115, name: "Poly MOD Hack", shortName: "Poly MOD" },
    { channel: 11, cc: 116, name: "Poly MOD Rate", shortName: "Poly MODRat" },
    { channel: 11, cc: 117, name: "Poly Fine Bend", shortName: "Poly Fine" },
  ],
};

for (const chip of ["2a03", "vrc6", "vrc7", "s5b", "n163", "mmc5"]) {
  test(`BlipToaster's ${chip} build serves exactly the lanes the shell's own table expanded`, () => {
    expect(blipToasterParameters({ chip })).toEqual(RECORDED_LANES[chip]);
  });
}

test("an unknown chip, or none, serves the 2A03 core's lanes", () => {
  // An older project (before the field) or a build newer than this table: the core set is never wrong for a build,
  // only narrower.
  expect(blipToasterParameters({ chip: "fictional" })).toEqual(RECORDED_LANES["2a03"]);
  expect(blipToasterParameters({})).toEqual(RECORDED_LANES["2a03"]);
});

// --- the per-chip behaviour of the tables (the cart's half of what the shell's slot projection reads) --------------

const lanes = (chip: string): Lane[] => blipToasterParameters({ chip });

test("BlipToaster 2A03 exposes the full core CC set, not a curated pick", () => {
  const names = lanes("2a03").map((p) => p.name);
  // the ones the first cut dropped
  for (const n of [
    "Pulse 1 MOD Hack", "Pulse 1 MOD Rate", "Pulse 1 Fine Bend", "Pulse 1 Envelope Mode",
    "Pulse 1 Gate Length", "Pulse 1 Sweep Direction", "Pulse 1 Velocity Curve", "Pulse 1 Sustain Pedal",
    "Triangle Linear Reload", "Noise Envelope Rate", "DMC Wave Traveler", "DMC Traveler Speed",
    "DMC Traveler Step", "DMC Address Override", "DMC Start Address", "DMC Direct PCM", "DMC DAC Value",
  ])
    expect(names.includes(n), n).toEqual(true);
  // ...and the ones that must never become lanes: panic messages and the RPN handshake
  for (const cc of [120, 121, 123, 100, 101, 6, 38])
    expect(lanes("2a03").some((p) => p.cc === cc), `CC${cc}`).toEqual(false);
});

test("triangle has no volume and pulses have no linear reload", () => {
  const core = lanes("2a03");
  expect(core.some((p) => p.name === "Triangle Volume")).toEqual(false);
  expect(core.some((p) => p.name === "Pulse 1 Linear Reload")).toEqual(false);
  expect(core.some((p) => p.name === "Triangle Linear Reload")).toEqual(true);
});

test("each BlipToaster build adds its own voices and controls", () => {
  const named = (chip: string) => lanes(chip).map((p) => p.name);
  expect(named("vrc6").includes("VRC6 Saw Overdrive")).toEqual(true);
  expect(named("vrc7").includes("FM 3 Volume")).toEqual(true);
  expect(named("s5b").includes("Square C Volume")).toEqual(true);
  expect(named("n163").includes("Wave 3 Volume")).toEqual(true);
  expect(named("mmc5").includes("MMC5 Pulse 2 Envelope Mode")).toEqual(true);
  // MMC5's squares have no sweep, unlike the 2A03 pulses they mirror
  expect(named("mmc5").includes("MMC5 Pulse 1 Sweep Rate")).toEqual(false);
  // the base build has none of them
  expect(named("2a03").some((n) => /VRC6|FM |Square [ABC]|Wave \d|MMC5/.test(n))).toEqual(false);
});

test("chip-global controls get ONE lane, not one per voice", () => {
  // The VRC7 custom patch is a single shared user instrument (OPLL has only one), and the S5B envelope + noise
  // generator are chip-wide. Duplicating them per voice would be a lie.
  const vrc7 = lanes("vrc7");
  expect(vrc7.filter((p) => p.name === "FM Attack").length).toEqual(1);
  expect(vrc7.filter((p) => p.cc === 73).length).toEqual(1);
  const s5b = lanes("s5b");
  expect(s5b.filter((p) => p.cc === 29).length).toEqual(1);
  // ...while a genuinely per-voice control is repeated
  expect(vrc7.filter((p) => p.cc === 7 && p.name.startsWith("FM ")).length).toEqual(6);
});

test("no lane for CC76-79, or for CC1 on the VRC7 FM / S5B voices: the ROM no longer has an LFO", () => {
  // BlipToaster dropped its software vibrato/tremolo LFO (2026-10-22): CC76-79 do nothing, and CC1 was an alias of its
  // vibrato depth on the FM and 5B voices. Vibrato and tremolo are the DAW's to play, as pitch bend and CC7, and a
  // lane that moves nothing is worse than none.
  for (const chip of Object.keys(BLIPTOASTER_SPECS)) {
    expect(lanes(chip).some((p) => p.cc >= 76 && p.cc <= 79), chip).toEqual(false);
  }
  const fmOrPoly = (p: Lane): boolean => p.name.startsWith("FM ") || p.name.startsWith("Poly");
  expect(lanes("vrc7").some((p) => p.cc === 1 && fmOrPoly(p))).toEqual(false);
  expect(lanes("s5b").some((p) => p.cc === 1 && p.name.startsWith("Square "))).toEqual(false);
  // ...while the 2A03 pulses keep CC1 as duty
  expect(lanes("2a03").some((p) => p.cc === 1)).toEqual(true);
});

test("VRC7 drops CC15, which that build does not implement", () => {
  expect(lanes("vrc7").some((p) => p.cc === 15)).toEqual(false);
  expect(lanes("2a03").some((p) => p.cc === 15)).toEqual(true);
});

test("no ROM table overflows its system's slot budget", () => {
  // RetroPlug's CC_SLOTS_PER_SYSTEM (src/parameterMap.ts), a host constant the SDK does not export; RetroPlug's own
  // parameterMap test pins it. The projection truncates, so an over-long table silently loses entries instead of
  // failing. mGB's table is RetroPlug's, which this pack cannot reach: the six builds only.
  const CC_SLOTS_PER_SYSTEM = 160;
  const chips = Object.keys(BLIPTOASTER_SPECS);
  expect(chips.length).toEqual(6);
  for (const chip of chips) {
    const n = lanes(chip).length;
    if (n > CC_SLOTS_PER_SYSTEM) throw new Error(`${chip} needs ${n} lanes, budget is ${CC_SLOTS_PER_SYSTEM}`);
    expect(n > 0, chip).toEqual(true);
  }
});

test("the DMC and FM lanes sit past the fourth voice, where only SendToAll reaches", () => {
  // FourChannelsPerInstance cannot address a ROM's fifth voice onward, so DMC and every VRC7 FM lane go from a DAW's
  // table there (the shell's parameterMap test holds the projection); here, the lanes' channels say which they are.
  const vrc7 = lanes("vrc7");
  const past = vrc7.filter((p) => p.name.startsWith("DMC ") || p.name.startsWith("FM "));
  expect(past.length > 0).toEqual(true);
  for (const p of past) expect(p.channel >= 4, p.name).toEqual(true);
  const first = vrc7.filter((p) => p.name.startsWith("Pulse 1 "));
  expect(first.some((p) => p.channel === 0)).toEqual(true);
});

test("the bliptoaster role serves a lane table for every build, and declares no node", async () => {
  const { BLIPTOASTER_ROLE } = await app();
  expect(packFile(bootSession(), "pack.json").provides.nodeTypes).toEqual([]);
  for (const chip of Object.keys(BLIPTOASTER_SPECS)) {
    const served: Lane[] = BLIPTOASTER_ROLE.parameters!({ chip });
    expect(served.length > 0, chip).toEqual(true);
    expect(served).toEqual(blipToasterParameters({ chip }));
  }
  // The registered role's own fallback: an unknown chip or none reads the 2A03 core through the role, not only the
  // function it wraps.
  expect(BLIPTOASTER_ROLE.parameters!({ chip: "fictional" })).toEqual(RECORDED_LANES["2a03"]);
  expect(BLIPTOASTER_ROLE.parameters!({})).toEqual(RECORDED_LANES["2a03"]);
});
