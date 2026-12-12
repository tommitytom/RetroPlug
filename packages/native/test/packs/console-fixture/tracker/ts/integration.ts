// A TEST FIXTURE: trackfix's tracker integration, what a trackfix system's Songs and Patches menus are built over. It
// exists to give the shell's tracker code a vehicle with no real cart; it copies smsggdj's integration (the working
// song lives in work RAM, so a load is a poke and a reset carries the song as an image), at the size of the fixture
// console's 16 bytes of RAM. A write is refused before the boot latch (RAM byte 9), which erases the cart's song bytes
// as a cart's boot does.
import type { RamWrite, TrackerIntegration } from "@retroplug/tracker/trackerIntegration";
import { PLAY_HOLD_MS, type TrackerRender } from "@retroplug/tracker/trackerRender";
import type { SongInfo, WorkingSongImage } from "@retroplug/tracker/songCatalog";
import { trackfixAssetCatalog } from "./assets";
import { trackfixSongCatalog } from "./catalog";
import { TF_RAM, hasMagic, imageWrites, isTrackfixRom, songsOf } from "./format";

const booted = (ram?: Uint8Array): boolean => !!ram && ram.length >= TF_RAM.LEN && ram[TF_RAM.BOOTED] === 1;

function liveLoad(_rom: Uint8Array, sav: Uint8Array, index: number, ram?: Uint8Array): RamWrite[] | null {
  if (!booted(ram)) return null;
  const image = trackfixSongCatalog.slotImage?.(sav, index, ram);
  return image ? imageWrites(image) : null;
}

function restoreWorkingSong(_rom: Uint8Array, song: WorkingSongImage, ram?: Uint8Array): RamWrite[] | null {
  return booted(ram) ? imageWrites(song) : null;
}

// The boot latch flips at the end of the block that reaches 9600 frames (about 200 ms), so a render waits in steps.
const STEP_MS = 250;
const BOOT_STEPS = 24;
const PLAY_BUTTON = 0; // the console's play toggle

const isRom = (rom: Uint8Array | null): boolean => rom !== null && isTrackfixRom(rom);

/** The title of a trackfix build this integration has no layout for: the provider still attaches the cart (the title's
 *  TRAKFIX prefix), and the shell greys its submenu out, as a NES cart's pack does for a release it has no layout
 *  for. */
const UNSUPPORTED_TITLE = "TRAKFIX0";
const titleOf = (rom: Uint8Array): string => String.fromCharCode(...rom.subarray(8, 16));

/** The hooks the render library asks of a tracker: its songs, the live load after the latch, the play gesture and the
 *  probe that says the song is still sounding. */
export const TRACKFIX_RENDER: TrackerRender = {
  listSongs: (sav): readonly SongInfo[] => trackfixSongCatalog.list(sav),
  songNameLength: 4,

  loadSong: (host, id, rom, sav, index) => {
    for (let i = 0; i < BOOT_STEPS && !booted(host.emulator.readRam(id) ?? undefined); i++) {
      host.emulator.renderAudio(STEP_MS);
    }
    const writes = liveLoad(rom, sav, index, host.emulator.readRam(id) ?? undefined);
    if (!writes?.length) {
      throw new Error(`render: could not load trackfix song ${index}: the cart is not booted or the slot is empty`);
    }
    for (const w of writes) {
      if (!host.emulator.writeRam(id, w.offset, w.bytes)) {
        throw new Error(`render: work-RAM write refused at +${w.offset} loading trackfix song ${index}`);
      }
    }
    host.emulator.renderAudio(STEP_MS); // let the queued writes land
    const want = writes[0].bytes;
    const got = host.emulator.readRam(id)?.subarray(writes[0].offset, writes[0].offset + want.length);
    if (!got || want.some((b, i) => got[i] !== b)) {
      throw new Error(`render: trackfix song ${index} would not stay in work RAM`);
    }
  },

  // The toggle starts the song and it plays until the next press, so a cart already sounding is not pressed again.
  pressPlay: (host, id, rom, sink) => {
    if (!isRom(rom) || host.emulator.readRam(id)?.[TF_RAM.GATE]) return [];
    host.emulator.pressButton(id, PLAY_BUTTON, true);
    const head = sink.renderChunk(PLAY_HOLD_MS);
    host.emulator.pressButton(id, PLAY_BUTTON, false);
    return [head];
  },

  playingProbe: (host, id) => () => host.emulator.readRam(id)?.[TF_RAM.GATE] === 1,

  warnings: (facts, warn) => {
    if (!isRom(facts.rom) || facts.song || facts.state || !facts.sav || !hasMagic(facts.sav)) return;
    const songs = songsOf(facts.sav);
    if (songs.length === 0) return;
    warn(
      "render: trackfix boots to a BLANK song (it keeps no working song in the battery), so this will render " +
        "silence - pass --song <name> or --song-index <n> to play one of: " +
        songs.map((s, i) => `${i}:${s.name || "(unnamed)"}`).join(", "),
    );
  },
};

export const trackfixIntegration: TrackerIntegration = {
  id: "trackfix",
  label: "Trackfix",
  markerRole: "trackfix",
  songs: trackfixSongCatalog,
  assets: trackfixAssetCatalog,
  // The title, trimmed and lowercased: "TRAKFIX1" reads "trakfix1".
  romName: (rom) => (isRom(rom) ? String.fromCharCode(...rom.subarray(8, 16)).trim().toLowerCase() : null),
  isVersionSupported: (rom) => !isRom(rom) || titleOf(rom) !== UNSUPPORTED_TITLE,
  render: TRACKFIX_RENDER,
  liveLoad,
  restoreWorkingSong,
  batteryListing: {
    name: "trackfix",
    noun: "song",
    rank: 3,
    describe: (sav) =>
      trackfixSongCatalog.isValidSav(sav)
        ? songsOf(sav).map((s, i) => `  [${i}] ${s.name || "(unnamed)"}  note ${s.note}`)
        : null,
  },
};
