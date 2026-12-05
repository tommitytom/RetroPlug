// Every sample rate Settings > Audio offers must render CORRECT audio, not merely open a device (the standalone's list
// runs to 192 kHz, and nothing in the path clamps: the rate goes Engine::setSampleRate -> GB_set_sample_rate). A core
// that mishandled a rate would still "work" from the host's point of view and play at the wrong speed, which shows up
// here as a whole-ratio pitch error. Proven on SameBoy running mGB (the Game Boy ROM committed at
// packages/mgb/rom/mGB.gb), which plays A4 (MIDI note 69, channel 1) once its ~1.5 s boot is over.
//
// The expected pitch is 440 Hz. mGB's A4 is the period 1750 in the ROM's tuning table (offset 0x2bf), which a Game Boy
// pulse plays at 131072 / (2048 - 1750) = 439.84 Hz, and that is what every rate reads. The tuning table is the ROM's, so a 44100 Hz render is read first and must itself be
// within a cent of 440 before the other rates are held to it.
import { test, expect } from "@retroplug/testing";
import { bootSession } from "../cli/session";
import { Timeline, renderTimeline } from "../cli/timeline";
import { detectPitch, centsError } from "../cli/pitch";
import { window } from "../cli/dsp";

// The 48 k family's top end and the 44.1 k family's, plus 48 k as the control.
const RATES = [48000, 88200, 96000, 192000];
const A4 = 440;

test("every offered sample rate renders mGB's A4 in tune on a Game Boy, including the ones above 48k", () => {
  const s = bootSession();

  const measure = (rate: number): number => {
    // setSampleRate requires an empty engine (the render-rate seam, deliberately off the audio thread), so the system
    // is added after the rate and removed before the next one.
    expect(s.audio.setSampleRate(rate)).toBeTruthy();
    expect(s.audio.sampleRate()).toBe(rate);
    const id = s.project.systems.loadEmbedded("mgb");
    if (id == null) throw new Error("loadEmbedded(mgb) failed");
    // The note starts at 1800 ms, after mGB's boot; the 1 s window starts 300 ms into it, past the attack.
    const tl = new Timeline().note(1800, 69, { channel: 1, velocity: 100, durationMs: 1600 });
    const pcm = renderTimeline(s, tl, { durationMs: 3200 });
    s.project.systems.removeSystem(id);
    const p = detectPitch(window(pcm, 2100, rate, rate), { sampleRate: rate, fmin: 30 });
    console.log(`# ${rate} Hz: detect=${p.hz.toFixed(2)}Hz (${centsError(p.hz, A4).toFixed(1)}c from ${A4})`);
    return p.hz;
  };

  const reference = measure(44100);
  expect(Math.abs(centsError(reference, A4)) < 1).toBeTruthy();
  for (const rate of RATES) {
    const hz = measure(rate);
    // A rate the core got wrong shows up as a whole-ratio pitch error (2x = 1200 cents), not a near miss.
    expect(hz > 0 && Math.abs(centsError(hz, A4)) < 10).toBeTruthy();
  }
});
