// The SDK's kit compile (AudioDriver.compileKitFormat) dispatching to a format a loaded pack registered: trackfix's NES
// DMC bank (its app half registers tracker's format under its own id). Run by tools/run-cli-ts-tests.sh section 9g with
// trackfix on the pack path (the default mode) or installed (the pack mode).
import { test, expect, bootSession, keepAlive } from "retroplug-cli";

keepAlive(); // the compile's offline jobs settle outside the harness's own pumps
const s = bootSession();

/** A 16-bit mono PCM WAV at 44.1 kHz: a decaying 220 Hz sine, `frames` long. */
function wav(frames: number): Uint8Array {
  const out = new Uint8Array(44 + frames * 2);
  const v = new DataView(out.buffer);
  const tag = (at: number, s: string) => { for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i); };
  tag(0, "RIFF"); v.setUint32(4, 36 + frames * 2, true); tag(8, "WAVE");
  tag(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 44100, true); v.setUint32(28, 88200, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  tag(36, "data"); v.setUint32(40, frames * 2, true);
  for (let i = 0; i < frames; i++) {
    v.setInt16(44 + i * 2, Math.round(Math.sin((i / 44100) * 2 * Math.PI * 220) * Math.exp(-i / 3000) * 30000), true);
  }
  return out;
}

test("compileKitFormat dispatches to a loaded pack's registered format: trackfix's DMC bank", async () => {
  const path = `${s.backend.configDir()}/kik.wav`;
  expect(s.backend.writeFile(path, wav(8000))).toBe(true);
  const spec = { name: "TEST", samples: [{ path, name: "KIK", rate: 12, effects: [] }] };
  const { bytes, errors } = await s.audio.compileKitFormat("trackfix", spec);
  expect(bytes.length).toBe(0x2000);
  expect(errors[0]).toBe(null);
  expect(bytes[0x1f40]).toBe(0xa5); // the bank's populated magic
  expect(String.fromCharCode(...bytes.subarray(0x1ec0, 0x1ec4))).toBe("TEST"); // its name
});

test("an id no loaded pack registers is refused, naming it", async () => {
  let message = "";
  try {
    await s.audio.compileKitFormat("nope", { name: "", samples: [] });
  } catch (e) {
    message = e instanceof Error ? e.message : String(e);
  }
  expect(message.includes('no package registers the kit format "nope"')).toBe(true);
});

test("the session backend's offlineRun runs a job on the queue the kit compile uses", async () => {
  // No document: the job hands back the input `returns` names. Input 0 is handle 1 (offlineInputRef: res:<i + 1>).
  const samples = Float32Array.from({ length: 64 }, (_, i) => Math.sin(i / 4) * 0.5);
  const input = { samples, channels: 1, rate: 44100 };
  const handle = s.backend.offlineRun({ inputs: [input], returns: [1], frames: 64, rate: 44100 });
  expect(typeof handle.cancel).toBe("function");
  const result = await handle;
  expect(result.buffers.length).toBe(1);
  expect(Array.from(result.buffers[0].samples)).toEqual(Array.from(samples));
});
