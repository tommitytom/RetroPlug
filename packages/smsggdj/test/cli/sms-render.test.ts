// Rendering an smsggdj cart, over the real core: the CLI's own render tool, spawned as a child (the job the render
// library runs; the bytes users get are the render golden's, in test/parity).
//
// Before this, `render smsggdj.sms --sav set.sav` produced a silent WAV, and did so quietly. Three things
// were missing and all three are checked here: --song/--song-index was rejected outright for SMS/GG, no
// play gesture was ever pressed (pressPlay knew gb and nes only), and nothing warned that the result
// could only be silence.
//
// The song load is what makes this console different from LSDj and risa. Their working song lives in the
// battery, so the render seeds SRAM before boot and the cart comes up playing it. smsggdj keeps its
// working song in work RAM and boots deliberately BLANK (song_new), so the render has to write the song
// into the running core afterwards - and, measured on the shipped v0.45, a write at 1500 or 2000 ms is
// silently undone by that same song_new. Worse, a write at 1750 ms verifies as a byte-perfect 6,912-byte
// block and is wiped 400 ms later, so "write and read it back" is not sufficient on its own. The loader
// therefore waits for song_new's own footprint (wave_ram's preset waves) before writing, then requires
// the block to hold. The regression this guards is silence, so every case asserts on audio.
// A result the in-process job gave (its status, its message, its warning) is the child's exit status and its output.
// Moved from RetroPlug's test-native/sms-render.test.ts (part 6c-1); its validateRenderOpts case is not carried over:
// the flags being accepted on sms and gg is held by the first two cases here, and the refusal on a ROM with no tracker
// is RetroPlug's (test/render/render-classify.test.ts).
import { test, expect, bootSession } from "retroplug-cli";
import { app, cli, envWith, romBytes, stage, wavSamples } from "./rig.js";
import { buildMetronomeBlock, buildConfigBlock, SMS_SYNC_OFF } from "./smsSyncSong.js";

const s = bootSession();
const systems = s.project.systems;
const { buildSav, smsggdjIntegration } = await app();

const ROM = stage(s, "sms-render.sms", romBytes(s, "smsggdj_v0_45.sms"));
const GG_ROM = stage(s, "sms-render.gg", romBytes(s, "smsggdj_v0_45.gg"));
const SAV = `${s.backend.configDir()}/sms-render.sav`;

// The render's own determinism switch, passed to every child so a folder that does not set it holds the same.
const env = envWith({ RETROPLUG_DETERMINISTIC: "1" });

const rms = (a: Float32Array): number => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * a[i];
  return a.length ? Math.sqrt(sum / a.length) : 0;
};

/** A two-song battery whose songs have populated arrangements, with the cart's own SYNC left OFF so
 *  playback free-runs rather than waiting on a host clock. */
function writeSav(): void {
  const low = buildMetronomeBlock();
  const high = buildMetronomeBlock();
  const songs = [{ block: low, name: "ALPHA" }, { block: high, name: "BETA" }];
  const sav = buildSav(songs, 32 * 1024, buildConfigBlock(SMS_SYNC_OFF))!;
  expect(s.backend.writeFile(SAV, sav)).toBeTruthy();
}

/** `retroplug-cli render rom --sav SAV <flags> --out out`, the exit status and what it said. */
async function render(rom: string, flags: string[], out: string): Promise<{ status: number; said: string; out: string; err: string }> {
  const r = await cli(["render", rom, "--sav", SAV, ...flags, "--out", out], env);
  return { status: r.status, said: r.out + "\n" + r.err, out: r.out, err: r.err };
}

test("--song-index loads the song into the booted cart and renders real audio", async () => {
  writeSav();
  const out = `${s.backend.configDir()}/rp-sms-render.wav`;
  const r = await render(ROM, ["--song-index", "0", "--duration", "2500ms"], out);
  expect(r.status, r.said).toBe(0);

  const pcm = wavSamples(s.backend.readFile(out)!);
  const level = rms(pcm);
  console.log(`[sms-render] --song-index 0 -> ${pcm.length} samples, RMS ${level.toFixed(4)}`);
  expect(level > 0.001).toBe(true);
});

test("--song selects by name, and the Game Gear build renders too", async () => {
  writeSav();
  const out = `${s.backend.configDir()}/rp-gg-render.wav`;
  // Same layout entry as the .sms build (the two v0.45 links have an identical RAM label set), same play
  // button - on GG it is a real Start rather than the SMS Pause NMI, but it is the same wire index.
  const r = await render(GG_ROM, ["--song", "beta", "--duration", "2500ms"], out);
  expect(r.status, r.said).toBe(0);

  const level = rms(wavSamples(s.backend.readFile(out)!));
  console.log(`[sms-render] --song beta on .gg -> RMS ${level.toFixed(4)}`);
  expect(level > 0.001).toBe(true);
});

test("with no song selected the render is silent, and says so before doing it", async () => {
  writeSav();
  const out = `${s.backend.configDir()}/rp-sms-nosong.wav`;
  // This is the ONE case that legitimately renders silence: the cart boots blank on purpose and there is
  // no working song in the battery to fall back on. It is not an error (rendering the boot state is a
  // real thing to want), so the contract is that it warns and names the songs it could have played.
  const r = await render(ROM, ["--duration", "800ms"], out);
  expect(r.status, r.said).toBe(0);

  const lvl = rms(wavSamples(s.backend.readFile(out)!));
  console.log(`[sms-render] no-song rms=${lvl.toFixed(6)} said=${JSON.stringify(r.said)}`);
  expect(lvl < 0.0005).toBe(true); // still silent - the diagnosis, not a fix
  expect(r.err.includes("--song")).toBe(true);
  expect(r.err.includes("ALPHA")).toBe(true); // the warning lists what it could have played
});

test("a song that cannot be loaded fails loudly instead of rendering silence", async () => {
  writeSav();
  const out = `${s.backend.configDir()}/rp-sms-bad.wav`;
  const r = await render(ROM, ["--song-index", "7", "--duration", "500ms"], out);
  // An empty slot is caught before the boot. The point is that it is an ERROR: a silent WAV that looks
  // like a successful render is the failure mode this whole path exists to remove.
  expect(r.status !== 0).toBe(true);
  expect(r.err.includes("slot 7 is empty")).toBe(true);
});

test("a render restored from a savestate plays what was loaded, without re-toggling the transport", async () => {
  writeSav();

  // What the UI's System > Render does for this console: the battery does NOT describe the working song
  // (it lives in work RAM), so the job carries a SAVESTATE of the live cart. Build that state here - load a
  // song into a running cart and start it - then render from it with no --song at all.
  const id = systems.addSystem(ROM, { explicitSav: SAV })!;
  expect(id != null).toBeTruthy();
  s.audio.renderAudio(3000);
  const romBytesNow = s.backend.readFile(ROM)!;
  const savNow = s.backend.readFile(SAV)!;
  for (const w of smsggdjIntegration.liveLoad!(romBytesNow, savNow, 1, s.backend.readRam(id) ?? undefined)!) {
    expect(systems.writeRam(id, w.offset, w.bytes)).toBeTruthy();
  }
  s.audio.pressButton(id, 7, true);
  s.audio.renderAudio(100);
  s.audio.pressButton(id, 7, false);
  s.audio.renderAudio(500);
  const state = s.backend.readState(id);
  expect(state != null).toBeTruthy();
  const statePath = `${s.backend.configDir()}/rp-smsggdj-render.ss0`;
  expect(s.backend.writeFile(statePath, state!)).toBeTruthy();
  // The state is read; the live cart is removed so it does not keep playing beside the child's render.
  expect(systems.removeSystem(id)).toBeTruthy();

  const out = `${s.backend.configDir()}/rp-sms-state.wav`;
  const r = await render(ROM, ["--state", statePath, "--duration", "2000ms"], out);
  expect(r.status, r.said).toBe(0);
  const level = rms(wavSamples(s.backend.readFile(out)!));
  console.log(`[sms-render] from a playing savestate -> RMS ${level.toFixed(4)}`);
  // The press is a TOGGLE: a blind one would have STOPPED this cart and rendered silence.
  expect(level > 0.001).toBe(true);
});
