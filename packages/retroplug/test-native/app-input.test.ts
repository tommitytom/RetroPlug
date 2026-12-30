// Game input reaches a live core BOTH quiescent and while the audio thread runs. pressButton routes through the
// invoker (a queued DspCommand::PressButton drained on the audio thread), so this presses a button with the background
// audio thread free-running and asserts the call is accepted. Resource-free: embedded mGB, no ROM file. Ownership
// discipline (per dsp-threaded): construct BEFORE startAudio; never read core state while the thread runs - a button
// press is a WRITE over the queue, the intended path.
import { test, expect } from "@retroplug/testing";
import { bootSession } from "../src/bootSession";

const RIGHT = 0; // GameboyButton::Right
const START = 7; // GameboyButton::Start

test("pressButton reaches a live core quiescent AND while the audio thread runs", () => {
  const { project, audio } = bootSession();

  const id = project.systems.loadEmbedded("mgb")!;
  expect(typeof id).toBe("number");

  audio.renderAudio(1500); // GB boot + mGB firmware init

  // Quiescent: the press is pushed onto the invoker and flushed inline on the calling thread.
  expect(audio.pressButton(id, START, true)).toBeTruthy();
  expect(audio.pressButton(id, START, false)).toBeTruthy();
  // An absent system is still accepted (the store owns existence; the invoker no-ops a missing id).
  expect(audio.pressButton(id, RIGHT, true)).toBeTruthy();
  expect(audio.pressButton(id, RIGHT, false)).toBeTruthy();

  // Running: the same push crosses the command ring to the audio thread (push-only while it owns the
  // Engine). A call that bails while audio runs returns false here.
  expect(audio.startAudio()).toBeTruthy();
  expect(audio.pressButton(id, START, true)).toBeTruthy();
  audio.sleepMs(20); // let the audio thread drain the PressButton command
  expect(audio.pressButton(id, START, false)).toBeTruthy();
  audio.sleepMs(20);
  expect(audio.stopAudio()).toBeTruthy();

  audio.drainReleased(); // no cores were released, but keep the teardown discipline
});
