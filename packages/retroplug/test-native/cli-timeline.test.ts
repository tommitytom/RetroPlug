// renderTimeline drives a REAL booted session: a Timeline note scheduled at 1800 ms plays through the render (the
// persistent engine consumes the staged MIDI on the chunk after the event), so the returned PCM is audible. Proves the
// CLI event-scripting path end-to-end against a real core: mGB, the committed Game Boy ROM, loaded embedded, which
// plays a note on MIDI channel 1 once its ~1.5 s boot is over, so the note is scheduled after that boot. (The pure
// build() ordering/bytes are covered in the mock test/cli/timeline.test.ts; the NES Timeline smoke is the Mesen
// repo's test/cli/pack.test.ts.)
import { test, expect } from "@retroplug/testing";
import { bootSession } from "../cli/session";
import { Timeline, renderTimeline } from "../cli/timeline";

function rms(pcm: Float32Array): number {
  let s = 0;
  for (let i = 0; i < pcm.length; i++) s += pcm[i] * pcm[i];
  return pcm.length ? Math.sqrt(s / pcm.length) : 0;
}

test("a Timeline note plays through renderTimeline → audible PCM", () => {
  const s = bootSession();
  const id = s.project.systems.loadEmbedded("mgb");
  if (id == null) throw new Error("loadEmbedded(mgb) failed");

  // A ch1 note at 1800 ms (after mGB's boot, which ignores MIDI before it) held 400 ms, with no warm-up: the render's
  // t=0 is the boot, so the window from the note's start to the end of a 3000 ms render is the one that must sing, and
  // the window before it is the control that it was silent until the note was fired at its time.
  const tl = new Timeline().note(1800, 60, { durationMs: 400, channel: 1, velocity: 100 });
  const pcm = renderTimeline(s, tl, { durationMs: 3000 });

  const at = Math.round((pcm.length * 1800) / 3000) & ~1; // frames are interleaved pairs, so an even index
  expect(pcm.length > 0).toBeTruthy();
  const before = rms(pcm.subarray(0, at));
  const after = rms(pcm.subarray(at));
  expect(before < 0.01).toBeTruthy();
  expect(after > 0.001).toBeTruthy();
});
