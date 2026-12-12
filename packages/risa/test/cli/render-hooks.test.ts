// risa's render hooks over a fake emulator host: what the shell's render library asks of the cart, without a core, an
// engine or a WAV. risa presses SELECT+START with two discarded prep chunks, reads its own sequencer flag for the end
// of a song, and says what it cannot do when the ROM predates a runtime layout. The last case is the one refusal that
// needs the whole tool: a song the cart cannot promote stops `render` before any boot.
// Moved from packages/risa/ts/test/renderHooks.test.ts and
// packages/retroplug/test/render/render-classify-risa.test.ts (part 6d-1).
import { test, expect, bootSession } from "retroplug-cli";
import { app, cli, stage } from "./rig.js";
import { risaRomBoot } from "./fixtures.js";
import { currentOne, legacyFive, srm } from "./saves.js";

const { risaIntegration, risaSongCatalog, loadSongToWorkingInSav, RISA_RENDER } = await app();

const s = bootSession();
const RISA = risaIntegration.render!;

/** A host over one work-RAM buffer, so a write is what the next read sees. Buttons and audio time are recorded, and
 *  the CPU answers what a case sets. */
function fakeHost(over: Record<string, unknown> & { ram?: Uint8Array } = {}): {
  host: any;
  ram: Uint8Array;
  buttons: [number, boolean][];
  audioMs: number[];
} {
  const ram = over.ram ?? new Uint8Array(0x2000);
  const buttons: [number, boolean][] = [];
  const audioMs: number[] = [];
  const host = {
    emulator: {
      renderAudio: (ms: number) => audioMs.push(ms),
      readCpu: () => null,
      readRam: () => ram,
      writeRam: (_id: number, offset: number, bytes: Uint8Array) => {
        if (offset < 0 || offset + bytes.length > ram.length) return false;
        ram.set(bytes, offset);
        return true;
      },
      pressButton: (_id: number, button: number, down: boolean) => buttons.push([button, down]),
      ...over,
    },
  };
  return { host, ram, buttons, audioMs };
}

/** A sink that answers one silent chunk per pull and counts the pulls: what a play gesture captures through. */
function fakeSink(): { sink: any; pulls: number[] } {
  const pulls: number[] = [];
  return {
    sink: {
      renderChunk: (ms: number) => {
        pulls.push(ms);
        return [new Float32Array(Math.round((ms * 44100) / 1000) * 2)];
      },
    },
    pulls,
  };
}

/** The request facts a hook is handed: no ROM or battery read, nothing pinned, no song, no savestate, the 10-minute
 *  cap. */
const facts = (over: Record<string, unknown> = {}): any => ({
  rom: null,
  sav: null,
  state: false,
  song: false,
  durationMs: undefined,
  maxDurationMs: 600000,
  ...over,
});

test("risa lists and seeds its catalog, and begins a song on SELECT+START", () => {
  // The cart's own 65 KB .srm container, as a real battery file is handed to the render.
  const sav = srm(currentOne());
  const songs = RISA.listSongs(sav);
  expect(songs.length > 0).toBe(true);
  expect(songs.map((x: { index: number; name: string }) => ({ index: x.index, name: x.name }))).toEqual(
    risaSongCatalog.list(sav),
  );
  const seed = RISA.seedSong!(sav, songs[0].index);
  expect(seed).toEqual(loadSongToWorkingInSav(sav, songs[0].index));
  // A slot the catalog does not hold seeds nothing.
  expect(RISA.seedSong!(sav, 31)).toBe(null);
  // ... and says why, in its own words: a legacy-layout catalog lists slots this build cannot promote.
  expect(RISA.seedRefusal!(31)).toBe("render: could not load risa song 31 (needs a current-layout catalog)");

  // The gesture: two discarded prep chunks, then the SELECT+START chunk captured as the lead-in.
  const { host, buttons } = fakeHost();
  const { sink, pulls } = fakeSink();
  const leadIn = RISA.pressPlay!(host, 1, new Uint8Array(0), sink);
  expect(pulls.length).toBe(3);
  expect(leadIn.length).toBe(1);
  expect(leadIn[0][0].length / 2).toBe(pulls[2] * 44.1); // interleaved stereo: frames are halves
  // The real chunk sizes: each pull is the shell's 100 ms play hold, so the captured chunk is 100 ms of audio. A
  // render's first reported duration is that chunk plus the one default 100 ms pull after it: 200 ms.
  expect(pulls).toEqual([100, 100, 100]);
  expect(Math.round(((leadIn[0][0].length / 2) / 44100) * 1000) + 100).toBe(200);
  // Start down, Start up (the nudge), then SELECT and START together, then both released.
  expect(buttons).toEqual([
    [7, true],
    [7, false],
    [6, true],
    [7, true],
    [7, false],
    [6, false],
  ]);
});

test("risa's probe reads its sequencer flag, and says why it cannot when the build has no layout", () => {
  const warnings: string[] = [];
  const rom = new Uint8Array(0x4000);
  rom.set([0x4e, 0x45, 0x53, 0x1a], 0); // iNES
  expect(RISA.playingProbe!(fakeHost().host, 1, rom, facts(), (m: string) => warnings.push(m))).toBe(null);
  expect(warnings.length).toBe(1);
  expect(warnings[0].includes("no runtime layout")).toBe(true);
  // It names the length the render falls back to, so the log says what the WAV will be.
  expect(warnings[0].includes("rendering a fixed 600000ms")).toBe(true);
});

test("risa's song listing keeps its own spelling", () => {
  expect(RISA.songList!.listing!([])).toBe("(no saved songs)");
  expect(RISA.songList!.empty).toBe("(no saved songs in the catalog)");
});

test("a song the cart cannot promote refuses the render before the boot, in the cart's words", async () => {
  // risa's listSongs reads a LEGACY-layout catalog too, and its seedSong cannot promote one: dropping the null would
  // boot the battery's own working song and name the file after another (the silent-wrong-song bug this guards).
  const legacy = legacyFive();
  expect(RISA_RENDER).toBe(RISA);
  expect(RISA.seedSong!(legacy, 0)).toBe(null);
  const message = "render: could not load risa song 0 (needs a current-layout catalog)";
  expect(RISA.seedRefusal!(0)).toBe(message);

  // And the whole tool says it: a non-zero exit, the message on stderr, and no WAV written.
  const rom = stage(s, "refused.nes", risaRomBoot());
  const sav = stage(s, "refused.sav", legacy);
  const wav = `${s.backend.configDir()}/refused.wav`;
  const run = await cli(["render", rom, "--sav", sav, "--song-index", "0", "--out", wav]);
  expect(run.status === 0, `exit ${run.status}`).toBe(false);
  expect(run.err.includes(message), run.err).toBe(true);
  expect(s.backend.fileExists(wav)).toBe(false);
});
