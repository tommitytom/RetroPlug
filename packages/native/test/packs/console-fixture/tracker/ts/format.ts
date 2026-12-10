// A TEST FIXTURE: trackfix's byte formats, the one codec the cart, its tools and the tests share. It exists so the
// shell's tracker features (the song catalog with a working song in work RAM, asset lists, a project archive's working
// song) have a vehicle that needs no real cart; it copies the shape of smsggdj's (a battery directory plus a working
// song in RAM), at a size a test can write by hand. Imports nothing, so the pack's halves and a node script alike can
// use it.
//
// RAM (the fixture console's 16 bytes; bytes 0 to 8 are the console's own):
//   9 booted (the boot latch), 10 edited (1 = unsaved changes), 11 to 14 name (4 ASCII), 15 note (bits 0 to 6; 0 = no
//   song) and its groove (bit 7: what the cart's playback rewrites, which no edit and no save flag records; the core
//   reads bits 0 to 6 alone, so the groove sounds nothing)
// A list's song indices are dense (the catalog packs the songs from slot 0), while writeSlot and the tracked byte 25
// use physical slots: a hand-built battery with an empty slot in the middle compacts on the first load or commit, so a
// test builds its batteries with packSongs.
// Battery (32 bytes):
//   0 to 2 reserved, never read by the cart; 3 to 4 the magic "TF"; 5 to 24 four slots of 5 bytes (name 4, note 1; a
//   slot is empty when its note is 0; a slot's note byte carries its song's groove in bit 7, as RAM 15 does); 25 the
//   tracked slot (0xFF none); 26 busy (non-zero while the cart is mid-way through its own battery routine: a host save
//   waits it out); 27 to 31 zero. Blank is bytes 3 to 31 all zero.

export const TF_RAM = {
  LEN: 16,
  BOOTED: 9,
  EDITED: 10,
  NAME: 11,
  NAME_LEN: 4,
  NOTE: 15,
  GATE: 1,
  GROOVE: 0x80,
} as const;

export const TF_SAV = {
  LEN: 32,
  MAGIC_AT: 3,
  SLOTS_AT: 5,
  SLOT_LEN: 5,
  SLOT_COUNT: 4,
  TRACKED_AT: 25,
  BUSY_AT: 26,
  NONE: 0xff,
} as const;

/** The 8-byte width a working song's name is stored at (a project archive writes it at this width). */
export const IMAGE_NAME_LEN = 8;

/** One slot of the battery: a 4-character name and a note (1 to 127). */
export interface TfSlot {
  name: string;
  note: number;
  /** The song's groove bit, present only when set. */
  groove?: true;
}

/** What a working song is, in the shape of the shell's WorkingSongImage (packages/tracker/ts/songCatalog.ts). */
export interface TfImage {
  block: Uint8Array;
  name: Uint8Array;
  echo: Uint8Array;
  edited: boolean;
}

const MAGIC = [0x54, 0x46]; // "TF"
const ROM_MAGIC = [0x52, 0x50, 0x46, 0x58, 0x1a]; // "RPFX" 0x1A
const ROM_TITLE_PREFIX = "TRAKFIX";
const SONG_FILE_MAGIC = "TFSG";
const PATCH_FILE_MAGIC = "TFPA";
const WAVE_FILE_MAGIC = "TFWV";

const ascii = (s: string): number[] => Array.from(s, (c) => c.charCodeAt(0));

/** A name as 4 printable ASCII bytes, space padded; anything else (control, non-ASCII) becomes a space. */
export function nameBytes(name: string, len: number = TF_RAM.NAME_LEN): Uint8Array {
  const out = new Uint8Array(len).fill(0x20);
  for (let i = 0; i < len && i < name.length; i++) {
    const c = name.charCodeAt(i);
    out[i] = c >= 0x20 && c <= 0x7e ? c : 0x20;
  }
  return out;
}

/** A name read back from its bytes: up to the first NUL, trailing spaces trimmed. */
export function nameOf(bytes: ArrayLike<number>): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0) break;
    s += String.fromCharCode(bytes[i]);
  }
  return s.replace(/ +$/, "");
}

/** The fixture console's 16-byte ROM: the header, the flags (3 = battery and tracker), and an 8-character title. */
export function trackfixRom(title: string, flags = 3): Uint8Array {
  return Uint8Array.from([...ROM_MAGIC, 1, flags & 0xff, 0, ...nameBytes(title, 8)]);
}

/** A trackfix ROM: exactly the 16 bytes, version 1, the tracker flag, a title that starts with TRAKFIX. */
export function isTrackfixRom(bytes: ArrayLike<number>): boolean {
  if (bytes.length !== 16) return false;
  if (!ROM_MAGIC.every((v, i) => bytes[i] === v) || bytes[5] !== 1 || (bytes[6] & 2) === 0) return false;
  return ascii(ROM_TITLE_PREFIX).every((v, i) => bytes[8 + i] === v);
}

/** A fresh cart's battery: all zero. */
export function blankSav(): Uint8Array {
  return new Uint8Array(TF_SAV.LEN);
}

/** Blank is bytes 3 to 31 zero, whatever bytes 0 to 2 hold (the core writes none of them). */
export function isBlankSav(sav: ArrayLike<number>): boolean {
  if (sav.length !== TF_SAV.LEN) return false;
  for (let i = TF_SAV.MAGIC_AT; i < TF_SAV.LEN; i++) if (sav[i] !== 0) return false;
  return true;
}

export function hasMagic(sav: ArrayLike<number>): boolean {
  return sav.length === TF_SAV.LEN && MAGIC.every((v, i) => sav[TF_SAV.MAGIC_AT + i] === v);
}

/** A battery this cart reads: 32 bytes that are blank or carry the magic. */
export function isValidSav(sav: ArrayLike<number>): boolean {
  return sav.length === TF_SAV.LEN && (isBlankSav(sav) || hasMagic(sav));
}

export function encodeSlot(slot: TfSlot): Uint8Array {
  return Uint8Array.from([...nameBytes(slot.name), (slot.note & 0x7f) | (slot.groove ? TF_RAM.GROOVE : 0)]);
}

/** The four physical slots, null where empty (note 0). Bytes of a battery with no magic read as no slots. */
export function decodeSlots(sav: Uint8Array): (TfSlot | null)[] {
  const out: (TfSlot | null)[] = [];
  for (let i = 0; i < TF_SAV.SLOT_COUNT; i++) {
    const at = TF_SAV.SLOTS_AT + i * TF_SAV.SLOT_LEN;
    const byte = hasMagic(sav) ? sav[at + 4] : 0;
    const note = byte & 0x7f;
    out.push(
      note === 0
        ? null
        : { name: nameOf(sav.subarray(at, at + 4)), note, ...(byte & TF_RAM.GROOVE ? { groove: true as const } : {}) },
    );
  }
  return out;
}

/** A copy of `sav` (a blank one when it is not a readable battery) with the magic and slot `i` set (null empties it).
 *  A battery that had no magic gets no tracked slot. */
export function writeSlot(sav: Uint8Array, i: number, slot: TfSlot | null): Uint8Array {
  const out = isValidSav(sav) ? sav.slice() : blankSav();
  // A blank battery has no tracked slot (0xFF), though its byte 25 is zero: writing the magic into one says so.
  if (!hasMagic(out)) out[TF_SAV.TRACKED_AT] = TF_SAV.NONE;
  out.set(MAGIC, TF_SAV.MAGIC_AT);
  const at = TF_SAV.SLOTS_AT + i * TF_SAV.SLOT_LEN;
  out.set(slot ? encodeSlot(slot) : new Uint8Array(TF_SAV.SLOT_LEN), at);
  return out;
}

/** The battery's tracked slot, or null (0xFF or past the slots). */
export function trackedSlot(sav: Uint8Array): number | null {
  const t = sav[TF_SAV.TRACKED_AT];
  return hasMagic(sav) && t < TF_SAV.SLOT_COUNT ? t : null;
}

export function withTracked(sav: Uint8Array, index: number | null): Uint8Array {
  const out = sav.slice();
  out[TF_SAV.TRACKED_AT] = index === null ? TF_SAV.NONE : index;
  return out;
}

/** Whether the cart is mid-way through its own battery routine (byte 26): a battery with no magic never is. */
export function isBusy(sav: Uint8Array): boolean {
  return hasMagic(sav) && sav[TF_SAV.BUSY_AT] !== 0;
}

/** A copy of `sav` with the busy byte set or cleared. */
export function withBusy(sav: Uint8Array, busy: boolean): Uint8Array {
  const out = sav.slice();
  out[TF_SAV.BUSY_AT] = busy ? 1 : 0;
  return out;
}

/** The songs of a battery as a dense list, in slot order. */
export function songsOf(sav: Uint8Array): TfSlot[] {
  return decodeSlots(sav).filter((s): s is TfSlot => s !== null);
}

/** A battery holding exactly `songs` packed from slot 0 (at most four), the tracked slot as given, and the reserved
 *  bytes (0 to 2) of `base` kept when it is a readable battery. */
export function packSongs(songs: readonly TfSlot[], tracked: number | null = null, base?: Uint8Array): Uint8Array {
  let sav = base && isValidSav(base) ? base.slice(0, TF_SAV.LEN) : blankSav();
  sav.fill(0, TF_SAV.MAGIC_AT);
  sav.set(MAGIC, TF_SAV.MAGIC_AT);
  songs.slice(0, TF_SAV.SLOT_COUNT).forEach((s, i) => (sav = writeSlot(sav, i, s)));
  return withTracked(sav, tracked);
}

/** A song file (.tfsong): "TFSG" then the 5 slot bytes. */
export function encodeSongFile(slot: TfSlot): Uint8Array {
  return Uint8Array.from([...ascii(SONG_FILE_MAGIC), ...encodeSlot(slot)]);
}

export function decodeSongFile(bytes: Uint8Array): TfSlot | null {
  if (bytes.length !== 9 || !ascii(SONG_FILE_MAGIC).every((v, i) => bytes[i] === v)) return null;
  const byte = bytes[8];
  const note = byte & 0x7f;
  return note === 0
    ? null
    : { name: nameOf(bytes.subarray(4, 8)), note, ...(byte & TF_RAM.GROOVE ? { groove: true as const } : {}) };
}

/** A patch file (.tfpatch): "TFPA" then a 4-character name. */
export function encodePatch(name: string): Uint8Array {
  return Uint8Array.from([...ascii(PATCH_FILE_MAGIC), ...nameBytes(name)]);
}

export function decodePatch(bytes: Uint8Array): { name: string } | null {
  if (bytes.length !== 8 || !ascii(PATCH_FILE_MAGIC).every((v, i) => bytes[i] === v)) return null;
  return { name: nameOf(bytes.subarray(4, 8)) };
}

/** A wave file (.tfwave): "TFWV" then a 4-character name. */
export function encodeWave(name: string): Uint8Array {
  return Uint8Array.from([...ascii(WAVE_FILE_MAGIC), ...nameBytes(name)]);
}

export function decodeWave(bytes: Uint8Array): { name: string } | null {
  if (bytes.length !== 8 || !ascii(WAVE_FILE_MAGIC).every((v, i) => bytes[i] === v)) return null;
  return { name: nameOf(bytes.subarray(4, 8)) };
}

/** The working-song image of a name, a note and the edited flag: a 1-byte block, the name padded with spaces to 8, an
 *  8-byte zero echo (what encodeWorkingSong round-trips byte for byte). The block's bit 7 is the groove. */
export function imageOf(name: string | ArrayLike<number>, note: number, edited: boolean, groove = false): TfImage {
  const raw = typeof name === "string" ? nameBytes(name) : Uint8Array.from(name).subarray(0, TF_RAM.NAME_LEN);
  const padded = new Uint8Array(IMAGE_NAME_LEN).fill(0x20);
  padded.set(raw, 0);
  const block = Uint8Array.of((note & 0x7f) | (groove ? TF_RAM.GROOVE : 0));
  return { block, name: padded, echo: new Uint8Array(8), edited };
}

/** The RAM writes that put an image into a booted cart: bytes 10 to 15 as one write (edited, the name, the note). */
export function imageWrites(image: { block: Uint8Array; name: Uint8Array; edited: boolean }): {
  offset: number;
  bytes: Uint8Array;
}[] {
  const bytes = new Uint8Array(TF_RAM.LEN - TF_RAM.EDITED);
  bytes[0] = image.edited ? 1 : 0;
  bytes.set(image.name.subarray(0, TF_RAM.NAME_LEN), TF_RAM.NAME - TF_RAM.EDITED);
  bytes[TF_RAM.NOTE - TF_RAM.EDITED] = image.block[0] ?? 0;
  return [{ offset: TF_RAM.EDITED, bytes }];
}

/** A 16-byte fixture RAM as a test's MockBackend sets it: the latch, the edited flag, the name, the note and its
 *  groove, and the play state (RAM 1). */
export function ramOf(
  o: { booted?: boolean; edited?: boolean; name?: string; note?: number; groove?: boolean; playing?: boolean } = {},
): Uint8Array {
  const ram = new Uint8Array(TF_RAM.LEN);
  ram[TF_RAM.BOOTED] = o.booted ? 1 : 0;
  ram[TF_RAM.EDITED] = o.edited ? 1 : 0;
  ram.set(nameBytes(o.name ?? ""), TF_RAM.NAME);
  ram[TF_RAM.NOTE] = ((o.note ?? 0) & 0x7f) | (o.groove ? TF_RAM.GROOVE : 0);
  ram[TF_RAM.GATE] = o.playing ? 1 : 0;
  return ram;
}

/** A 32-bit FNV-1a over `bytes` (a small identity, not a checksum). */
export function fnv(bytes: ArrayLike<number>, from = 0, to = bytes.length): number {
  let h = 0x811c9dc5;
  for (let i = from; i < to; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
  return h >>> 0;
}
