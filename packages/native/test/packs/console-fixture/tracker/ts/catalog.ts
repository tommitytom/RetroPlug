// A TEST FIXTURE: trackfix's song catalog, over the fixture console's 16-byte RAM and 32-byte battery (./format). It
// exists to give the shell's song features a vehicle with the model smsggdj's catalog has (a working song in work RAM,
// outside the battery, behind a boot latch) at a size a test writes by hand. Every SongCatalog member the shell's
// tracker code calls is here, except `workingSong` / `saveWorkingToSlot` (they describe a working song that lives in
// the battery, as risa's does; this one is in RAM). Its busy byte and groove bit stand for the multi-block routines and
// the playback rewrites a real cart has (smsggdj's FILES SAVE and `T` command), so the shell's busy wait and drift
// hold have a vehicle; the fixture core writes neither, and a test sets them.
import type {
  SongCatalog,
  SongInfo,
  TrackedSlot,
  WorkingSongCommit,
  WorkingSongImage,
} from "@retroplug/tracker/songCatalog";
import {
  TF_RAM,
  TF_SAV,
  fnv,
  imageOf,
  isBusy,
  isValidSav,
  nameBytes,
  nameOf,
  packSongs,
  songsOf,
  trackedSlot,
  type TfSlot,
} from "./format";

/** Has the cart passed its boot latch? No RAM is "not ready", the safe polarity for a write. */
function isBooted(ram?: Uint8Array): boolean {
  return !!ram && ram.length >= TF_RAM.LEN && ram[TF_RAM.BOOTED] === 1;
}

/** The slot's identity: its name, note and groove, so a tracked slot only counts while it holds the song it held. */
function slotPrint(slot: TfSlot): number {
  return fnv([...nameBytes(slot.name), (slot.note & 0x7f) | (slot.groove ? TF_RAM.GROOVE : 0)]);
}

/** The cart's name field read from RAM, or null when it is not printable text. */
function ramName(ram: Uint8Array): string | null {
  const bytes = ram.subarray(TF_RAM.NAME, TF_RAM.NAME + TF_RAM.NAME_LEN);
  for (const c of bytes) if (c !== 0 && (c < 0x20 || c > 0x7e)) return null;
  return nameOf(bytes);
}

function readWorkingSong(ram: Uint8Array): WorkingSongImage | null {
  if (!isBooted(ram)) return null;
  const note = ram[TF_RAM.NOTE];
  const name = ram.subarray(TF_RAM.NAME, TF_RAM.NAME + TF_RAM.NAME_LEN);
  const image = imageOf(name, note & 0x7f, ram[TF_RAM.EDITED] !== 0, (note & TF_RAM.GROOVE) !== 0);
  // The play toggle's state (RAM 1 for a tracker ROM): only while it runs can a groove change be playback's.
  return ram[TF_RAM.GATE] !== 0 ? { ...image, playing: true } : image;
}

const noteOf = (song: WorkingSongImage): number => (song.block[0] ?? 0) & 0x7f;
const grooveOf = (song: WorkingSongImage): boolean => ((song.block[0] ?? 0) & TF_RAM.GROOVE) !== 0;

/** The song an image holds, as a slot. */
const slotOfImage = (song: WorkingSongImage): TfSlot => ({
  name: nameOf(song.name.subarray(0, TF_RAM.NAME_LEN)),
  note: noteOf(song),
  ...(grooveOf(song) ? { groove: true as const } : {}),
});

/** The index of a slot holding exactly `song` (name, note and groove), or -1. Indices are positions in `list`. */
function savedSlotOf(sav: Uint8Array, song: TfSlot): number {
  return songsOf(sav).findIndex((s) => s.note === song.note && s.name === song.name && !!s.groove === !!song.groove);
}

function trackSlot(sav: Uint8Array, index: number): TrackedSlot | null {
  const song = songsOf(sav)[index];
  return song ? { index, fingerprint: slotPrint(song) } : null;
}

/** A song is unsaved work when the cart flagged it edited, it is a song at all, and no slot already holds it. */
function imageDirty(sav: Uint8Array, song: WorkingSongImage): boolean {
  if (!song.edited || noteOf(song) === 0) return false;
  return !isValidSav(sav) || savedSlotOf(sav, slotOfImage(song)) < 0;
}

/** The slot a save of `song` overwrites: its tracked slot while that slot still holds the song it held and carries the
 *  song's name, else -1 (append). */
function saveTarget(sav: Uint8Array, song: WorkingSongImage): number {
  const tracked = song.slot;
  if (!tracked) return -1;
  const held = songsOf(sav)[tracked.index];
  return held && slotPrint(held) === tracked.fingerprint && held.name === slotOfImage(song).name ? tracked.index : -1;
}

function commitWorkingSong(sav: Uint8Array, song: WorkingSongImage): WorkingSongCommit {
  if (!isValidSav(sav) || noteOf(song) === 0) return { ok: false, reason: "format" };
  const songs = songsOf(sav);
  const target = saveTarget(sav, song);
  const index = target >= 0 ? target : songs.length;
  if (index >= TF_SAV.SLOT_COUNT) return { ok: false, reason: "full" };
  songs[index] = slotOfImage(song);
  return { ok: true, sav: packSongs(songs, index, sav), index, replaced: target >= 0 };
}

function reposition(tracked: number | null, map: (t: number) => number | null): number | null {
  return tracked === null ? null : map(tracked);
}

export const trackfixSongCatalog: SongCatalog = {
  markerRole: "trackfix",

  list: (sav): SongInfo[] => songsOf(sav).map((s, index) => ({ index, name: s.name })),
  isValidSav: (bytes) => isValidSav(bytes),

  importSongs: (target, source, indices) => {
    if (!isValidSav(target) || !isValidSav(source)) return null;
    const have = songsOf(target);
    const from = songsOf(source);
    let added = 0;
    for (const i of indices) {
      const song = from[i];
      if (!song || have.length >= TF_SAV.SLOT_COUNT) continue;
      have.push(song);
      added++;
    }
    return added === 0 ? null : packSongs(have, trackedSlot(target), target);
  },

  // The live cart answers alone; with no RAM there is no working name (the battery's tracked slot is the cart's own
  // bookkeeping, not a name it displays).
  workingName: (_sav, ram) => {
    if (!ram || !isBooted(ram) || (ram[TF_RAM.NOTE] & 0x7f) === 0) return null;
    return ramName(ram) || null;
  },

  workingSongReady: (ram) => isBooted(ram),
  workingSongOutsideBattery: true,

  workingSongDirty: (sav, ram) => {
    const song = ram ? readWorkingSong(ram) : null;
    return song ? imageDirty(sav, song) : false;
  },
  readWorkingSong,
  workingSongImageDirty: imageDirty,
  commitWorkingSong,

  slotOfCleanSong: (sav, song) => {
    if (song.edited || !isValidSav(sav)) return null;
    const mine = slotOfImage(song);
    if (song.slot) {
      const held = songsOf(sav)[song.slot.index];
      if (held && slotPrint(held) === song.slot.fingerprint && slotPrint(held) === slotPrint(mine)) return song.slot;
    }
    const index = savedSlotOf(sav, mine);
    return index >= 0 ? trackSlot(sav, index) : null;
  },
  trackSlot,
  fingerprintOf: (song) => fnv([...song.block, ...song.name, ...song.echo]),

  // Every byte that makes a slot or the tracked slot what it is, and none of the reserved ones.
  directorySignal: (sav) => fnv(sav, TF_SAV.MAGIC_AT, TF_SAV.TRACKED_AT + 1),

  // The busy byte (battery 26): set while the cart is mid-way through its own battery routine, so a host save waits it
  // out rather than rebuilding the battery under it (liveSav's saveWorkingSong).
  isBatteryBusy: (sav) => isBusy(sav),
  // The tracked slot still holds the song it held when tracked, and the working song is that song but for its groove
  // bit, which playback rewrites: only while the cart plays, unless `anyTransport` asks for the content alone (a song
  // restored across a reboot, whose transport the restore does not carry).
  isPlaybackDrift: (sav, slot, song, anyTransport) => {
    if (!song.playing && !anyTransport) return false;
    const held = songsOf(sav)[slot.index];
    if (!held || slotPrint(held) !== slot.fingerprint) return false;
    const mine = slotOfImage(song);
    return held.name === mine.name && held.note === mine.note;
  },

  slotImage: (sav, index) => {
    const song = songsOf(sav)[index];
    return song ? imageOf(song.name, song.note, false, !!song.groove) : null;
  },

  // `song_edited = 0`, as the cart's own save does.
  workingSongSavedWrites: () => [{ offset: TF_RAM.EDITED, bytes: Uint8Array.of(0) }],

  // Naming the slot is the whole of a load: the cart acts on the live write the integration's liveLoad makes.
  load: (sav, index) => (songsOf(sav)[index] ? packSongs(songsOf(sav), index, sav) : null),

  delete: (sav, index) => {
    const songs = songsOf(sav);
    if (!songs[index]) return null;
    songs.splice(index, 1);
    const tracked = reposition(trackedSlot(sav), (t) => (t === index ? null : t > index ? t - 1 : t));
    return packSongs(songs, tracked, sav);
  },

  reorder: (sav, from, to) => {
    const songs = songsOf(sav);
    if (from === to || !songs[from] || to < 0 || to >= songs.length) return null;
    const order = songs.map((_, i) => i);
    order.splice(to, 0, ...order.splice(from, 1));
    const tracked = reposition(trackedSlot(sav), (t) => order.indexOf(t));
    return packSongs(order.map((i) => songs[i]), tracked, sav);
  },
};
