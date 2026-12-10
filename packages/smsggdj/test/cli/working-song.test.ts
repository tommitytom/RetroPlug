// smsggdj's half of RetroPlug's working-song tests: the catalog and codec cases verbatim, and the answers each of the
// store's cases asked this catalog for (which slot a song is, whether playback only drifted it, what a Save writes).
// The store's flows themselves (observing the cart's RAM, tracking, Save into the live battery, the carry across a
// reset) are RetroPlug's, held on its fixture tracker cart.
//
// A working song that lives OUTSIDE the battery (smsggdj's work RAM) is in neither the project file nor
// the `.sav`, so until now three things threw it away without a word: closing the window, a reset, and the
// rows that replace what the cart holds.
import { test, expect } from "retroplug-cli";
import { app } from "./rig.js";
import { smsggdjRam, smsggdjRom } from "./fixtures.js";

const {
  smsggdjSongCatalog,
  smsggdjIntegration,
  resolveSmsggdjLayout,
  commonConfigOffsets,
  addSong,
  buildSav,
  ensureSongDirectory,
  isSmsggdjSav,
  listSongs,
  readSongBlock,
  readSongEcho,
  curSlot,
  hasDirectoryHoles,
  packDirectory,
  SMDJ4_BLOCK_LEN,
  sanitizeEcho,
  encodeWorkingSong,
  decodeWorkingSong,
} = await app();

// The shapes the tracker's catalog contract names, as far as these cases use them.
type TrackedSlot = { index: number; fingerprint: number; count?: number; above?: number };
type WorkingSongImage = {
  block: Uint8Array;
  name: Uint8Array;
  echo: Uint8Array;
  edited: boolean;
  settings?: Uint8Array;
  playing?: boolean;
  slot?: TrackedSlot;
};

const CART = 32 * 1024;
const layout = resolveSmsggdjLayout("0.45")!;

const block = (tag: number): Uint8Array => {
  const b = new Uint8Array(SMDJ4_BLOCK_LEN);
  for (let i = 0; i < SMDJ4_BLOCK_LEN; i += 4) b.set([tag, 0xff, 0, 0], i);
  return b;
};
const nameBytes = (s: string): Uint8Array => Uint8Array.from({ length: 8 }, (_, i) => (i < s.length ? s.charCodeAt(i) : 0x20));
const image = (tag: number, name: string, edited = true, echo: Uint8Array = new Uint8Array(8)): WorkingSongImage => ({
  block: block(tag),
  name: nameBytes(name),
  echo,
  edited,
});

/** A battery the cart has never saved into: no SMDJ4 directory at all. What every new user starts with -
 *  all zeros, as Mesen powers a new cart's RAM on (RamPowerOnState AllZeros). */
const freshBattery = (): Uint8Array => new Uint8Array(CART);

/** Work RAM holding `img` the way the cart holds it, booted. */
function ramWith(img: WorkingSongImage, booted = true): Uint8Array {
  const ram = smsggdjRam(layout, { block: img.block, edited: img.edited, booted });
  ram.set(img.name, layout.name);
  ram.set(img.echo, layout.echo);
  return ram;
}

/** The image the cart's own RAM reads as: what the store hands the catalog each frame. */
const read = (ram: Uint8Array): WorkingSongImage => smsggdjSongCatalog.readWorkingSong!(ram)!;

// --- the codec ---------------------------------------------------------------------------------------

test("ensureSongDirectory gives a never-saved battery an empty directory, keeping its OPTIONS block", () => {
  const raw = freshBattery();
  raw.set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0x3f60); // the cart's machine config, which no song edit may eat
  const sav = ensureSongDirectory(raw)!;
  expect(isSmsggdjSav(sav)).toBe(true);
  expect(listSongs(sav)).toEqual([]);
  expect(sav.subarray(0x3f60, 0x3f6a)).toEqual(Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10));
  expect(raw[0]).toBe(0); // a NEW image: the input is never mutated
});

test("ensureSongDirectory refuses an older SMDJ format rather than flattening its songs", () => {
  // The cart's own rle_dir_ensure initialises over anything that is not SMDJ4, SMDJ3 songs included. A
  // host save is one the user did not watch happen, so it is stricter: those belong in migrate.html.
  const smdj3 = freshBattery();
  smdj3.set([0x53, 0x4d, 0x44, 0x4a, 0x33], 0); // "SMDJ3"
  expect(ensureSongDirectory(smdj3)).toBe(null);
  const ok = buildSav([{ block: block(1), name: "ALPHA" }], CART)!;
  expect(ensureSongDirectory(ok)).toBe(ok); // already SMDJ4: untouched, same image
});

test("addSong carries the echo settings and the cart's raw name bytes", () => {
  // It used to take a name string and write echo OFF, so a working song saved through it would have lost
  // its delay taps - audible, not cosmetic.
  const echo = Uint8Array.of(2, 4, 8, 2, 4, 0, 0xf4, 0x0c);
  const sav = addSong(buildSav([], CART)!, block(3), nameBytes("GAMMA"), echo)!;
  expect(listSongs(sav)).toEqual([{ index: 0, name: "GAMMA" }]);
  expect(readSongEcho(sav, 0)).toEqual(echo);
});

// --- the catalog -------------------------------------------------------------------------------------

test("an edited song on a cart that has never saved is UNSAVED, not clean", () => {
  // The regression. The dirty check required an SMDJ4 directory, and a cart only writes one on its first
  // SAVE - so every new user's first song read as clean and nothing ever warned about losing it.
  const ram = ramWith(image(5, "FIRST"));
  expect(smsggdjSongCatalog.workingSongDirty!(freshBattery(), ram)).toBe(true);
  // ...and the cart's own flag still decides: a fresh boot on the same battery is clean.
  expect(smsggdjSongCatalog.workingSongDirty!(freshBattery(), ramWith(image(5, "FIRST", false)))).toBe(false);
});

test("readWorkingSong lifts the block, name, echo and flag - and nothing from a cart still booting", () => {
  const echo = Uint8Array.of(1, 3, 5, 0, 0, 0, 0, 0);
  const img = image(6, "SIXES", true, echo);
  const got = smsggdjSongCatalog.readWorkingSong!(ramWith(img))!;
  expect(got.block).toEqual(img.block);
  expect(got.name).toEqual(img.name);
  expect(got.echo).toEqual(echo);
  expect(got.edited).toBe(true);
  expect(smsggdjSongCatalog.readWorkingSong!(ramWith(img, false))).toBe(null);
});

test("the carry's restore writes the block, name, echo and edited flag, and repaints every row", () => {
  // What settleCarries applies once the reset cart is up: the song read before the reset, put back into a blank boot.
  const echo = Uint8Array.of(2, 3, 4, 0, 0, 0, 0, 0);
  const song = read(ramWith(image(8, "CARRIED", true, echo)));
  const ram = smsggdjRam(layout); // the cart is up, blank, as song_new leaves it
  const writes = smsggdjIntegration.restoreWorkingSong!(smsggdjRom("0.45"), song, ram)!;
  expect(writes != null).toBe(true);
  for (const w of writes) ram.set(w.bytes, w.offset);
  expect(ram.subarray(layout.song, layout.song + SMDJ4_BLOCK_LEN)).toEqual(block(8));
  expect(ram.subarray(layout.name, layout.name + 8)).toEqual(nameBytes("CARRIED"));
  expect(ram.subarray(layout.echo, layout.echo + 3)).toEqual(echo.subarray(0, 3));
  expect(ram[layout.edited]).toBe(1); // still unsaved after the reset: a reset is not a save
  expect(ram.subarray(layout.dirtyRows, layout.dirtyRows + layout.dirtyRowsLen).every((b) => b === 1)).toBe(true);
});

test("commitWorkingSong appends to a fresh cart, and marks the song as the loaded one", () => {
  const r = smsggdjSongCatalog.commitWorkingSong!(freshBattery(), image(7, "NEWSONG"));
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  expect(listSongs(r.sav)).toEqual([{ index: 0, name: "NEWSONG" }]);
  expect(readSongBlock(r.sav, 0)).toEqual(block(7));
  expect(r.replaced).toBe(false);
  expect(curSlot(r.sav)).toBe(0);
});

test("commitWorkingSong writes back over the slot the song came from - never over a mere namesake", () => {
  const two = buildSav([{ block: block(1), name: "ALPHA" }, { block: block(2), name: "BETA" }], CART)!;

  // Loaded from slot 1 (tracked): Save writes back there.
  const slot1 = smsggdjSongCatalog.trackSlot!(two, 1)!;
  const back = smsggdjSongCatalog.commitWorkingSong!(two, { ...image(9, "BETA"), slot: slot1 });
  if (!back.ok) throw new Error(`refused: ${back.reason}`);
  expect(back.replaced).toBe(true);
  expect(back.index).toBe(1);
  expect(listSongs(back.sav).length).toBe(2);
  expect(readSongBlock(back.sav, 1)).toEqual(block(9));
  expect(readSongBlock(back.sav, 0)).toEqual(block(1));

  // A NEW song the user happened to call BETA (no tracked slot): appended. Name matching used to write it
  // straight over the unrelated saved BETA, silently.
  const namesake = smsggdjSongCatalog.commitWorkingSong!(two, image(9, "BETA"));
  if (!namesake.ok) throw new Error(`refused: ${namesake.reason}`);
  expect(namesake.replaced).toBe(false);
  expect(readSongBlock(namesake.sav, 1)).toEqual(block(2)); // the old BETA survives

  // A tracked slot that no longer carries the song's name (renamed in the cart = "save as"): appended.
  const renamed = smsggdjSongCatalog.commitWorkingSong!(two, { ...image(9, "GAMMA"), slot: slot1 });
  if (!renamed.ok) throw new Error(`refused: ${renamed.reason}`);
  expect(renamed.replaced).toBe(false);
  expect(listSongs(renamed.sav).length).toBe(3);
});

test("an untitled song saved over and over stays ONE slot", () => {
  // The reported regression: a blank name matched nothing, so every save appended another copy until the
  // cart was full. Saving tracks the slot, and the next save writes back over it.
  let sav = freshBattery();
  let slot: TrackedSlot | undefined;
  for (let i = 0; i < 5; i++) {
    const r = smsggdjSongCatalog.commitWorkingSong!(sav, { ...image(10 + i, ""), slot });
    if (!r.ok) throw new Error(`refused: ${r.reason}`);
    sav = r.sav;
    slot = smsggdjSongCatalog.trackSlot!(sav, r.index)!;
  }
  expect(listSongs(sav).length).toBe(1);
  expect(readSongBlock(sav, 0)).toEqual(block(14));
});

test("a directory with a hole is packed like the cart packs it, not rebuilt without the songs after it", () => {
  // Executed against the old code: entry 0 cleared, songs at 1 and 2, and a save returned an image holding
  // only the new song. listSongs stops at a hole, so the heap rebuild dropped everything after it.
  const holed = buildSav([{ block: block(1), name: "A" }, { block: block(2), name: "B" }, { block: block(3), name: "C" }], CART)!;
  holed[0x20] = 0; // entry 0's valid byte
  expect(hasDirectoryHoles(holed)).toBe(true);
  expect(listSongs(packDirectory(holed))).toEqual([{ index: 0, name: "B" }, { index: 1, name: "C" }]);

  const r = smsggdjSongCatalog.commitWorkingSong!(holed, image(9, "NEW"));
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  expect(listSongs(r.sav).map((x: { name: string }) => x.name)).toEqual(["B", "C", "NEW"]);
  expect(readSongBlock(r.sav, 0)).toEqual(block(2));
  expect(readSongBlock(r.sav, 1)).toEqual(block(3));

  // ...and the heap ops that cannot pack first refuse rather than rebuild a short list.
  expect(addSong(holed, block(9), "X")).toBe(null);
  // A song saved after the hole still counts as saved, so the working song is not wrongly unsaved.
  expect(smsggdjSongCatalog.workingSongImageDirty!(holed, image(3, "C"))).toBe(false);

  // The hole is the cart's FILES SAVE mid-way, which a host save waits out.
  expect(smsggdjSongCatalog.isBatteryBusy!(holed)).toBe(true);
  expect(smsggdjSongCatalog.isBatteryBusy!(packDirectory(holed))).toBe(false);
});

test("a save persists the cart's OPTIONS, as config_save does", () => {
  const settings = Uint8Array.of(3, 1, 0, 1, 2, 5, 6);
  const r = smsggdjSongCatalog.commitWorkingSong!(freshBattery(), { ...image(7, "OPTS"), settings });
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  // "CF", the seven settings, their 8-bit sum - at $3F60 on a 32 KB cart.
  expect(r.sav.subarray(0x3f60, 0x3f6a)).toEqual(Uint8Array.of(0x43, 0x46, 3, 1, 0, 1, 2, 5, 6, 18));
});

test("commitWorkingSong says WHY it cannot: an old format, a damaged save, a full cart", () => {
  const smdj3 = freshBattery();
  smdj3.set([0x53, 0x4d, 0x44, 0x4a, 0x33], 0);
  expect(smsggdjSongCatalog.commitWorkingSong!(smdj3, image(1, "X"))).toEqual({ ok: false, reason: "format" });

  const damaged = buildSav([{ block: block(1), name: "ALPHA" }], CART)!;
  damaged[0x20 + 6] ^= 0xff; // slot 0's stored checksum
  expect(smsggdjSongCatalog.commitWorkingSong!(damaged, image(1, "X"))).toEqual({ ok: false, reason: "corrupt" });

  // An 8 KB cart is one bank with the config at $1F60: the worst-case reservation leaves room for one song.
  const small = buildSav([{ block: block(1), name: "ONLY" }], 8 * 1024)!;
  expect(smsggdjSongCatalog.commitWorkingSong!(small, image(2, "MORE"))).toEqual({ ok: false, reason: "full" });
});

test("the archived working song round-trips byte for byte, and anything else decodes to nothing", () => {
  const song: WorkingSongImage = { ...image(3, "RT"), settings: Uint8Array.of(1, 2, 3, 4, 5, 6, 7), slot: { index: 4, fingerprint: 0xdeadbeef } };
  const back = decodeWorkingSong(encodeWorkingSong(song))!;
  expect(back.block).toEqual(song.block);
  expect(back.name).toEqual(song.name);
  expect(back.settings).toEqual(song.settings);
  expect(back.slot).toEqual(song.slot);
  expect(back.edited).toBe(true);
  const bad = encodeWorkingSong(song);
  bad[4] = 4; // a newer version
  expect(decodeWorkingSong(bad)).toBe(null);
  expect(decodeWorkingSong(encodeWorkingSong(song).subarray(0, 100))).toBe(null);
});

test("an echo-only edit is an unsaved change, and Save stores the echo", () => {
  // The block is unchanged, and isSongSaved compared only the block - so an edit on the cart's ECHO
  // screen (which sets song_edited) read as saved: no prompt, Save did nothing, the echo was lost.
  // The store's half is RetroPlug's; the cart's: the catalog calls the echo-edited song dirty, and a commit tracked at
  // the slot it came from replaces that slot with the echo.
  const sav = buildSav([{ block: block(1), name: "ALPHA" }], CART)!;
  const clean = read(ramWith(image(1, "ALPHA", false)));
  expect(smsggdjSongCatalog.workingSongDirty!(sav, ramWith(image(1, "ALPHA", false)))).toBe(false);
  const slot = smsggdjSongCatalog.slotOfCleanSong!(sav, clean)!;
  expect(slot.index).toBe(0);

  const echo = Uint8Array.of(2, 4, 8, 0, 0, 0, 0, 0);
  const edited = ramWith(image(1, "ALPHA", true, echo));
  expect(smsggdjSongCatalog.workingSongDirty!(sav, edited)).toBe(true);
  expect(smsggdjSongCatalog.workingSongImageDirty!(sav, read(edited))).toBe(true);
  const r = smsggdjSongCatalog.commitWorkingSong!(sav, { ...read(edited), slot });
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  expect(r.index).toBe(0);
  expect(r.replaced).toBe(true);
  expect(readSongEcho(r.sav, 0)).toEqual(echo);
});

test("two slots with one block but different echo are different songs to the slot tracker", () => {
  // An echo A/B saved in the cart: host Load of X, then the cart's own LOAD of Y. Echo was neither in the
  // change signal nor in the tracked-slot shortcut, so X stayed tracked and Save wrote Y's edits over X.
  const echoX = Uint8Array.of(1, 2, 3, 0, 0, 0, 0, 0);
  const echoY = Uint8Array.of(2, 4, 8, 0, 0, 0, 0, 0);
  const sav = buildSav([{ block: block(1), name: "SONG", echo: echoX }, { block: block(1), name: "SONG", echo: echoY }], CART)!;
  const x = read(ramWith(image(1, "SONG", false, echoX)));
  const y = read(ramWith(image(1, "SONG", false, echoY)));
  const slotX = smsggdjSongCatalog.slotOfCleanSong!(sav, x)!;
  expect(slotX.index).toBe(0);
  expect(smsggdjSongCatalog.fingerprintOf!(x) === smsggdjSongCatalog.fingerprintOf!(y)).toBe(false);
  // The cart loads Y itself: with X still tracked, the tracker moves to Y's row.
  const slotY = smsggdjSongCatalog.slotOfCleanSong!(sav, { ...y, slot: slotX })!;
  expect(slotY.index).toBe(1);
  expect(smsggdjSongCatalog.isPlaybackDrift!(sav, slotX, y)).toBe(false); // not playback: the cart loaded Y
  // Y's edits, tracked at 1, are written back over Y and leave X's echo alone.
  const editedY = read(ramWith(image(6, "SONG", true, echoY)));
  expect(smsggdjSongCatalog.workingSongImageDirty!(sav, editedY)).toBe(true);
  const r = smsggdjSongCatalog.commitWorkingSong!(sav, { ...editedY, slot: slotY });
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  expect(r.index).toBe(1);
  expect(r.replaced).toBe(true);
  expect(readSongEcho(r.sav, 0)).toEqual(echoX); // X untouched
});

test("a slot saved with out-of-range echo still matches once loaded, raw or sanitized", () => {
  // buildSav / addSong write echo 0 by default (taps of 0, which the cart sanitizes to 1). The cart's
  // PROJECT load sanitizes and its FILES load does not, so RAM can hold either - and a raw compare never
  // matched the sanitized copy, so the song was untracked and the next Save appended a duplicate.
  const sav = buildSav([{ block: block(1), name: "ALPHA" }], CART)!;
  for (const echo of [new Uint8Array(8), sanitizeEcho(new Uint8Array(8))]) {
    const song = read(ramWith(image(1, "ALPHA", false, echo)));
    expect(smsggdjSongCatalog.slotOfCleanSong!(sav, song)?.index).toBe(0);
  }
});

test("a tracked song shifted down by an in-cart CLEAR above it is written back where it went", () => {
  // Its fingerprint did not change, so nothing re-tracked it; the stale index failed and Save appended,
  // leaving the older copy behind as a duplicate.
  const two = buildSav([{ block: block(1), name: "A" }, { block: block(2), name: "B" }], CART)!;
  const tracked = smsggdjSongCatalog.trackSlot!(two, 1)!;
  const shifted = buildSav([{ block: block(2), name: "B" }], CART)!; // the cart CLEARed slot 0
  const r = smsggdjSongCatalog.commitWorkingSong!(shifted, { ...image(7, "B"), slot: tracked });
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  expect(r).toEqual({ ok: true, sav: r.sav, index: 0, replaced: true });
  expect(listSongs(r.sav).length).toBe(1);
});

test("relocation never picks a backup copy the deletions could not have moved the song to", () => {
  // Executed against 0ab09ee7: [A, X, A-backup], A tracked at 0 and edited, the cart CLEARs slot 0 -
  // Save "found" A at index 1 (the backup) and wrote the edit over it. One song gone can only have moved
  // things DOWN one slot; slot 0 itself was the deleted one, so there is nowhere A can have gone.
  const sav = buildSav([{ block: block(1), name: "A" }, { block: block(2), name: "X" }, { block: block(1), name: "A" }], CART)!;
  const tracked = smsggdjSongCatalog.trackSlot!(sav, 0)!;
  const cleared = buildSav([{ block: block(2), name: "X" }, { block: block(1), name: "A" }], CART)!;
  const r = smsggdjSongCatalog.commitWorkingSong!(cleared, { ...image(7, "A"), slot: tracked });
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  expect(r.replaced).toBe(false);
  expect(readSongBlock(r.sav, 1)).toEqual(block(1)); // the backup survives
});

test("an echo A/B pair shifted down together: Save writes back to the variant that was loaded", () => {
  // Executed against 0ab09ee7: the slot check compared block + name only, so after a CLEAR above both,
  // the stale index (now the OTHER variant) passed and its echo was overwritten.
  const echoX = Uint8Array.of(1, 2, 3, 0, 0, 0, 0, 0);
  const echoY = Uint8Array.of(2, 4, 8, 0, 0, 0, 0, 0);
  const three = buildSav(
    [{ block: block(5), name: "X" }, { block: block(1), name: "A", echo: echoX }, { block: block(1), name: "A", echo: echoY }],
    CART,
  )!;
  const tracked = smsggdjSongCatalog.trackSlot!(three, 1)!; // the echoX variant
  const shifted = buildSav([{ block: block(1), name: "A", echo: echoX }, { block: block(1), name: "A", echo: echoY }], CART)!;
  const r = smsggdjSongCatalog.commitWorkingSong!(shifted, { ...image(7, "A", true, echoX), slot: tracked });
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  expect(r.index).toBe(0); // where echoX went
  expect(readSongEcho(r.sav, 1)).toEqual(echoY); // the other variant untouched
});

test("playback rewriting the groove table does not drop the tracked slot", () => {
  // The cart's `T` command rewrites the active groove inside the block during play without setting the
  // unsaved flag; the clean song then matched no slot and its tracking was dropped, so the next Save
  // appended a copy instead of writing back.
  const sav = buildSav([{ block: block(1), name: "ALPHA" }], CART)!;
  const slot = smsggdjSongCatalog.slotOfCleanSong!(sav, read(ramWith(image(1, "ALPHA", false))))!;
  expect(slot.index).toBe(0);
  const played = ramWith(image(1, "ALPHA", false));
  played[0x1a00 + 3] ^= 0x07; // a groove tick, rewritten by playback...
  played[layout.playState] = 1; // ...which only happens while the transport runs
  const playedImg = read(played);
  expect(playedImg.playing).toBe(true);
  expect(smsggdjSongCatalog.slotOfCleanSong!(sav, playedImg)).toBe(null); // no saved slot holds it as it is now
  expect(smsggdjSongCatalog.isPlaybackDrift!(sav, slot, playedImg)).toBe(true); // ...so the tracking is held

  // ...and the same groove-only change on a STOPPED cart is not drift (an in-cart NEW over a groove
  // template looks exactly like it) - it drops the tracking.
  const stopped = ramWith(image(1, "ALPHA", false));
  stopped[0x1a00 + 4] ^= 0x07;
  const stoppedImg = read(stopped);
  expect(stoppedImg.playing).toBe(false);
  expect(smsggdjSongCatalog.isPlaybackDrift!(sav, slot, stoppedImg)).toBe(false);
  expect(smsggdjSongCatalog.slotOfCleanSong!(sav, { ...stoppedImg, slot })).toBe(null); // ...and no row holds it
  // (a song restored across a reboot carries no transport: judged on its content alone, it is drift)
  expect(smsggdjSongCatalog.isPlaybackDrift!(sav, slot, stoppedImg, true)).toBe(true);

  // ...whereas an in-cart NEW (a different song, still clean) does drop it.
  const fresh = read(ramWith(image(3, "", false)));
  expect(smsggdjSongCatalog.isPlaybackDrift!(sav, slot, fresh)).toBe(false);
  expect(smsggdjSongCatalog.slotOfCleanSong!(sav, { ...fresh, slot })).toBe(null);
});

test("a cleared original never sends Save to a backup copy directly above it", () => {
  // Executed against f50e0ceb: [X, A-backup, A], A tracked at 2, the cart CLEARs slot 2 - the count bound
  // opened a window over slot 1 and the edit was written over the backup.
  const sav = buildSav([{ block: block(5), name: "X" }, { block: block(1), name: "A" }, { block: block(1), name: "A" }], CART)!;
  const tracked = smsggdjSongCatalog.trackSlot!(sav, 2)!;
  const cleared = buildSav([{ block: block(5), name: "X" }, { block: block(1), name: "A" }], CART)!;
  const r = smsggdjSongCatalog.commitWorkingSong!(cleared, { ...image(7, "A"), slot: tracked });
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  expect(r.replaced).toBe(false);
  expect(readSongBlock(r.sav, 1)).toEqual(block(1)); // the backup survives
});

test("a CONT-only change is unsaved work, and Save writes just the options, not a second copy", () => {
  // The cart saves CONT in its OPTIONS block and sets song_edited for it, but the block does not change -
  // so the host said "nothing to save" while the cart said UNSAVED, forever.
  const opts = Uint8Array.of(0x43, 0x46, 0, 0, 0, 0, 0, 0x0e, 3, 0x11); // "CF", cont=0
  const sav = buildSav([{ block: block(1), name: "ALPHA" }], CART, opts)!;
  const song = { ...image(1, "ALPHA", true), settings: Uint8Array.of(0, 0, 0, 0, 2, 0x0e, 3) }; // cont=2
  const ram = ramWith(song);
  const offsets: number[] = commonConfigOffsets()!;
  offsets.forEach((o, i) => (ram[o] = song.settings[i]));
  expect(read(ram).settings).toEqual(song.settings);
  expect(smsggdjSongCatalog.workingSongImageDirty!(sav, read(ram))).toBe(true);
  expect(smsggdjSongCatalog.workingSongDirty!(sav, ram)).toBe(true);
  const r = smsggdjSongCatalog.commitWorkingSong!(sav, read(ram));
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  expect(r.index).toBe(0);
  expect(r.replaced).toBe(true);
  expect(listSongs(r.sav).length).toBe(1);
  expect(r.sav.subarray(0x3f60 + 2, 0x3f60 + 9)).toEqual(song.settings);

  // The cart's own SAVE clears its flag (rle.asm:817), which the host writes after it commits: applied to the RAM, the
  // flag reads 0 and the song is no longer unsaved against the battery just committed.
  expect(ram[layout.edited]).toBe(1);
  for (const w of smsggdjSongCatalog.workingSongSavedWrites!()) ram.set(w.bytes, w.offset);
  expect(ram[layout.edited]).toBe(0);
  expect(smsggdjSongCatalog.workingSongDirty!(r.sav, ram)).toBe(false);
});

test("an unedited song the cart saves to a new row moves the tracking there, battery change alone", () => {
  // Found by the randomized cart model: the watcher keyed only on the WORKING song, which a save of an
  // unedited song does not change - so tracking stayed on the old row and the next host Save wrote there.
  // With playback drift first, that destroyed the original row's groove table.
  const sav1 = buildSav([{ block: block(1), name: "" }], CART)!;
  const slot0 = smsggdjSongCatalog.slotOfCleanSong!(sav1, read(ramWith(image(1, "", false))))!;
  expect(slot0.index).toBe(0);
  const drifted = ramWith(image(1, "", false));
  drifted[0x1a00 + 5] ^= 0x03; // playback rewrote a groove tick
  drifted[layout.playState] = 1;
  const driftedImg = read(drifted);
  expect(smsggdjSongCatalog.isPlaybackDrift!(sav1, slot0, driftedImg)).toBe(true); // drift: tracking held at 0
  // The cart's own SAVE to a new row: the battery grows, the working song does not change.
  const sav2 = buildSav([{ block: block(1), name: "" }, { block: drifted.slice(0, SMDJ4_BLOCK_LEN), name: "" }], CART)!;
  expect(smsggdjSongCatalog.directorySignal!(sav2) === smsggdjSongCatalog.directorySignal!(sav1)).toBe(false);
  const moved = smsggdjSongCatalog.slotOfCleanSong!(sav2, { ...driftedImg, slot: slot0 })!;
  expect(moved.index).toBe(1);
  const edited = drifted.slice();
  edited[layout.edited] = 1;
  edited[7] ^= 0x01;
  expect(smsggdjSongCatalog.workingSongImageDirty!(sav2, read(edited))).toBe(true);
  const r = smsggdjSongCatalog.commitWorkingSong!(sav2, { ...read(edited), slot: moved });
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  expect(r.index).toBe(1);
  expect(readSongBlock(r.sav, 0)).toEqual(block(1)); // the original, groove table and all
});

test("playback drift onto an older version's exact tempo keeps tracking the version being played", () => {
  // v1 (slot 0) and v2 (slot 1) differ only in their groove table. Playing v2, a `T` command sets v1's
  // tempo: the song is now byte-identical to v1, which a plain match took for an in-cart LOAD of v1 - so
  // the next edit + Save overwrote v1. The directory did not move, so it was playback.
  const v1 = block(1);
  const v2 = block(1);
  v2[0x1a00 + 2] = 0x33;
  const sav = buildSav([{ block: v1, name: "SONG" }, { block: v2, name: "SONG" }], CART)!;
  const slot = smsggdjSongCatalog.slotOfCleanSong!(
    sav,
    read(ramWith({ block: v2, name: nameBytes("SONG"), echo: new Uint8Array(8), edited: false })),
  )!;
  expect(slot.index).toBe(1);
  const playing = ramWith({ block: v1, name: nameBytes("SONG"), echo: new Uint8Array(8), edited: false });
  playing[layout.playState] = 1;
  const playingImg = read(playing);
  // Alone, the content is v1's: a plain match says row 0 (an in-cart load of v1) ...
  expect(smsggdjSongCatalog.slotOfCleanSong!(sav, playingImg)!.index).toBe(0);
  // ... and it is the drift of the tracked row 1 that tells the store it was playback.
  expect(smsggdjSongCatalog.isPlaybackDrift!(sav, slot, playingImg)).toBe(true);
});

test("an explicit Load of a row the cart already matches tracks that row, not a twin elsewhere", () => {
  // Found by the fuzzer: playing v2 (tracked 1), drift made the song byte-identical to row 0, the user then
  // Loaded row 0 from the Songs menu - and once the load landed nothing told the tracking, which drift kept
  // on row 1. The Load's own target now becomes the tracking when its writes are seen to land.
  const v1 = block(1);
  const v2 = block(1);
  v2[0x1a00 + 2] = 0x33;
  const sav = buildSav([{ block: v1, name: "SONG" }, { block: v2, name: "SONG" }], CART)!;
  const sanitized = sanitizeEcho(new Uint8Array(8));
  const slot1 = smsggdjSongCatalog.slotOfCleanSong!(
    sav,
    read(ramWith({ block: v2, name: nameBytes("SONG"), echo: sanitized, edited: false })),
  )!;
  expect(slot1.index).toBe(1); // v2 tracked at 1
  // Playing v2, drift made the song v1's bytes: the tracking is held at row 1.
  const playing = ramWith({ block: v1, name: nameBytes("SONG"), echo: sanitized, edited: false });
  playing[layout.playState] = 1;
  expect(smsggdjSongCatalog.isPlaybackDrift!(sav, slot1, read(playing))).toBe(true); // drift: still v2
  // What a Load of row 0 writes: the row as a clean song, which is v1 exactly.
  const loaded = smsggdjSongCatalog.slotImage!(sav, 0, playing)!;
  expect(loaded.block).toEqual(v1);
  expect(loaded.edited).toBe(false);
  const writes = smsggdjIntegration.liveLoad!(smsggdjRom("0.45"), sav, 0, playing)!;
  expect(writes.length > 0).toBe(true); // loadSongLive's true
  const landed = playing.slice();
  for (const w of writes) landed.set(w.bytes, w.offset);
  const after = read(landed);
  // The Load's writes land as the image the store waited for, so the watcher tracks the row asked for.
  expect(smsggdjSongCatalog.fingerprintOf!(after)).toBe(smsggdjSongCatalog.fingerprintOf!(loaded));
  expect(after.edited).toBe(false);
  const slot0 = smsggdjSongCatalog.trackSlot!(sav, 0)!;
  expect(smsggdjSongCatalog.slotOfCleanSong!(sav, { ...after, slot: slot0 })!.index).toBe(0);
  // Matched against row 0's own tracking it is row 0 ...
  expect(smsggdjSongCatalog.slotOfCleanSong!(sav, { ...loaded, slot: slot0 })!.index).toBe(0);
  // ... and not the twin the drift had kept: with row 1 still tracked, the content matches row 0 alone.
  expect(smsggdjSongCatalog.slotOfCleanSong!(sav, { ...loaded, slot: slot1 })!.index).toBe(0);
});
