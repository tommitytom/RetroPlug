// The `render` tool on risa (NES) savs, spawned as the real CLI against the released 2.2.1 PAL ROM: --list-songs lists
// the RSAV catalog, --song-index promotes a saved song to the working banks before the render (the play gesture,
// SELECT+START, makes it audible), the song length is auto-detected over the real core, a real song that ends is
// trimmed to its HFF stop, and a carried role config (region) reaches the render's core. Skips, counted, when the
// resources tree (`-- --resources <dir>`) holds no released ROM or battery; the long renders are the two last cases.
// Moved from packages/retroplug/test-native/risa-render.test.ts, risa-render-hff.test.ts and
// risa-render-region.test.ts (part 6d-1), which ran the render library in-process on the snapshot's local build; the
// bytes users get are the render baseline's (test/parity/render-baseline.test.ts).
import { test, expect, bootSession } from "retroplug-cli";
import { cli, oracleFile, oracleJson, releasedRom, resource, stage, wavSamples } from "./rig.js";

const s = bootSession();

// A real risa song whose last track HFFs at the end (~59 s): the only demo battery that stops rather than loops, so it
// is the one that proves seq_mode -> STOPPED end-detection over the real core. Its detected PAL length on the released
// ROM is a measured value, pinned from both sides: the hff case MEASURES it, and the region case uses it as the PAL leg
// of its ratio instead of rendering the same 59 s twice.
const HFF_PAL_MS = 59000;

const rms = (a: Float32Array): number => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * a[i];
  return a.length ? Math.sqrt(sum / a.length) : 0;
};

/** The `length: N ms (F frames @R Hz) hff:<bool>` line a render prints, as numbers. */
function lengthLine(out: string): { lengthMs: number; frames: number; hff: boolean } {
  const m = /length: (\d+) ms \((\d+) frames @\d+Hz\) hff:(true|false)/.exec(out);
  if (!m) throw new Error(`no length line in: ${out}`);
  return { lengthMs: Number(m[1]), frames: Number(m[2]), hff: m[3] === "true" };
}

/** The staged released 2.2.1 PAL ROM and the battery `name` (bytes), each staged in the config folder under `tag`. */
function staged(tag: string, battery: Uint8Array): { rom: string; sav: string } {
  return { rom: stage(s, `${tag}.nes`, releasedRom(s, "2.2.1")), sav: stage(s, `${tag}.srm`, battery) };
}

const wavPath = (name: string): string => `${s.backend.configDir()}/${name}`;

test("render --list-songs lists the risa catalog through the ROM's integration (renderSongs)", async () => {
  const { rom, sav } = staged("list", oracleFile(s, "v2_blumarbl.bin")); // current v2 catalog, one song
  const want: string = oracleJson(s, "v2_blumarbl")[0].name;

  const run = await cli(["render", rom, "--sav", sav, "--list-songs"]);
  expect(run.status, run.err).toBe(0);
  const songs = [...run.out.matchAll(/^\s+(\d+): (.*)$/gm)].map((m) => ({ index: Number(m[1]), name: m[2] }));
  expect(songs.length).toBe(1);
  expect(songs[0].index).toBe(0);
  expect(songs[0].name).toBe(want);
});

test("render --song-index promotes a risa catalog song to working + renders non-silent audio", async () => {
  const { rom, sav } = staged("promote", oracleFile(s, "v2_blumarbl.bin"));
  const name: string = oracleJson(s, "v2_blumarbl")[0].name;
  const out = wavPath("promote.wav");
  const run = await cli(["render", rom, "--sav", sav, "--song-index", "0", "--duration", "2s", "--out", out]);
  expect(run.status, run.err).toBe(0);

  const pcm = wavSamples(s.backend.readFile(out)!);
  const level = rms(pcm);
  console.log(`[risa-render] --song-index 0 (${name}) -> ${pcm.length} samples, RMS ${level.toFixed(4)}`);
  expect(level > 0.001).toBe(true); // the promoted working song actually plays (SELECT+START gesture)
});

test("render auto-detects risa song length via seq_mode (HFF stop) over the real core", async () => {
  const { rom, sav } = staged("autolen", oracleFile(s, "v2_blumarbl.bin"));
  const out = wavPath("autolen.wav");
  // No --duration -> the risa auto-detect path: render to the seq_mode STOPPED edge, capped at --max-duration.
  // (A looping song caps out with hff:false; either way the auto-detect path reports a length + real audio.)
  const run = await cli(["render", rom, "--sav", sav, "--song-index", "0", "--max-duration", "3s", "--out", out]);
  expect(run.status, run.err).toBe(0);
  const res = lengthLine(run.out);
  console.log(`[risa-render] auto-detect: hff=${res.hff} lengthMs=${res.lengthMs} frames=${res.frames}`);
  expect(res.lengthMs !== undefined).toBe(true); // the auto-detect path engaged (a fixed render reports none)
  // This song loops and never HFFs: the render ends at the cap, hff false, with everything kept (no trim). The length
  // is the cap exactly only if the captured SELECT+START chunk is one 100 ms pull's worth, as the hooks case holds.
  expect(res.hff, "a song that never HFFs ends at the cap").toBe(false);
  expect(res.lengthMs, "the cap, untrimmed").toBe(3000);
  expect(res.frames > 0).toBe(true);
  expect(rms(wavSamples(s.backend.readFile(out)!)) > 0.001).toBe(true); // real audio, whether it HFF-stops or caps
});

test("render auto-detects a real risa song's HFF stop (hff true) and trims to it over the real core", async () => {
  const { rom, sav } = staged("hff", resource(s, "roms/risa/ecoli_soul.srm"));
  const out = wavPath("hff.wav");
  // The song's working song HFFs its last track at the end -> seq_mode STOPPED; auto-detect must end there, not at the
  // cap. The cap sits just past the song so a regression (never detecting the stop) is visible.
  const run = await cli(["render", rom, "--sav", sav, "--max-duration", "65s", "--out", out]);
  expect(run.status, run.err).toBe(0);
  const res = lengthLine(run.out);
  console.log(`[risa-render-hff] auto-detect: hff=${res.hff} lengthMs=${res.lengthMs} frames=${res.frames}`);
  expect(res.hff).toBe(true); // the song's HFF end drove seq_mode -> STOPPED, detected over the real core
  expect(res.lengthMs > 55000 && res.lengthMs < 63000).toBe(true); // ~59 s, well under the 65 s cap

  // Pin the exact figure too, not just the window: the region case uses HFF_PAL_MS as the PAL leg of its ratio
  // rather than re-rendering this same 59 s. This assertion is what stops that reference going stale.
  expect(res.lengthMs, "the PAL reference the region case compares against").toBeCloseTo(HFF_PAL_MS, 1000);

  const pcm = wavSamples(s.backend.readFile(out)!);
  expect(pcm.length).toBe(res.frames); // the WAV is trimmed exactly to the detected stop (no silent tail)
  expect(rms(pcm) > 0.001).toBe(true);
});

test("a carried role config configures the render's core (region moves the detected song length)", async () => {
  // This cart boots with RANDOMIZED NES RAM, so two renders of the same song differ by ~3 dB and no level comparison
  // here means anything. The console clock is structural instead: PAL's 50 Hz against NTSC's 60 makes the same song
  // play ~16% faster, which the HFF end-detection reads off the cart's own sequencer rather than off the audio. Only
  // the NTSC leg is rendered; the PAL leg is HFF_PAL_MS, measured and asserted by the hff case.
  const { rom, sav } = staged("region", resource(s, "roms/risa/ecoli_soul.srm"));
  const run = await cli([
    "render", rom, "--sav", sav, "--max-duration", "80s", "--out", wavPath("region-ntsc.wav"),
    "--role", "mesen.region=ntsc",
  ]);
  expect(run.status, run.err).toBe(0);
  const res = lengthLine(run.out);
  expect(res.hff, "ntsc: the song's HFF end was detected").toBe(true);

  const ntsc = res.lengthMs;
  const ratio = ntsc / HFF_PAL_MS;
  console.log(
    `[risa-render-region] carried region: pal ${HFF_PAL_MS} ms (ref) -> ntsc ${ntsc} ms (ratio ${ratio.toFixed(3)})`,
  );

  // 50/60 = 0.833 at the frame rate the cart sequences on; the detection granularity is a render chunk, so allow a
  // little either side. A role that never reached the core would put this at exactly 1.000.
  expect(ratio, "NTSC runs the same song ~16% faster").toBeCloseTo(0.84, 0.03);
});
