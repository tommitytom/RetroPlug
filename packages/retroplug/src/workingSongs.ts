// WorkingSongs: the working song of each live system on a console that keeps it outside the battery - carried across
// a reboot, and tracked against the saved slot it came from. SystemsStore owns it and answers its public verbs by it;
// the tracked slot itself is on the SystemEntry (it is persisted), which this reaches through WorkingSongHost.
//
// Reset and a ROM-watch reload carry the BATTERY forward, which for LSDj and risa carries the working song with it, so
// on those consoles neither reboot costs the user their song. smsggdj keeps its working song in work RAM and boots
// blank, so a reboot alone would erase it: the song is lifted out of the old core as an image before the teardown,
// parked under the new id, and written back once the new cart is past its boot (the write has to wait - `song_new`
// blanks the block on the way up). Load SRAM / Load State / New SRAM are NOT carries: replacing what the cart holds is
// what the user asked for, so those confirm instead.

import type { ControlPlaneBackend } from "./backend";
import type { SystemEntry } from "./systemsList";
import { resolveSongCatalog, resolveTracker } from "./trackerRegistry";
import type { TrackedSlot, WorkingSongImage } from "@retroplug/tracker/songCatalog";

// Frames the slot watcher waits for a landed carry's queued writes to appear before it trusts the cart
// again; they normally appear on the next audio block, so this only bounds a cart that moved on.
const LANDING_FRAMES = 120;
// Frames a clean working song that matched no saved slot is re-checked before the verdict sticks (~1 s):
// long enough to outlast a battery that lags work RAM by a block or two, short enough to cost nothing.
const UNMATCHED_RECHECKS = 60;

/** What WorkingSongs reaches of the store that owns it. */
export interface WorkingSongHost {
  entry(id: number): SystemEntry | undefined;
  entries(): readonly SystemEntry[];
  /** Set the entry's `workingSlot`, quietly: no dirty, no change signal. */
  setSlot(id: number, slot: TrackedSlot | undefined): void;
  readonly backend: Pick<ControlPlaneBackend, "readRam" | "readSram" | "writeRam" | "readFile">;
}

export class WorkingSongs {
  // Working songs being carried across a reboot, keyed by the NEW system id - see carry.
  // No time budget: a carry is keyed by a system id, which dies with its system, so one that waits can
  // only ever land in the cart it was made for. A budget in UI frames would be spent by a host that stops
  // processing audio (the cart frozen mid-boot) without the cart moving at all.
  // Each holds the ROM of the cart it was parked for, which decides where the song goes: settling reads no file.
  // `saved` marks a duplicate's copy of a song its source had saved, which its own battery may not hold.
  private carries = new Map<number, { song: WorkingSongImage; rom: Uint8Array; saved: boolean }>();
  // Each system's last OBSERVED clean working song: its change signal, whether it matched a saved slot,
  // and how many more frames an unmatched one is re-checked - see observe.
  private observed = new Map<number, { signal: number; dir: number; matched: boolean; retries: number }>();
  // A carry's writes are queued, so for a block or so the cart still holds the blank song it booted into.
  // Until the restored song shows up the CARRIED song is the working song: the watcher must not read the
  // blank as an in-cart NEW, and Save, the unsaved prompt and an export must not read it as the song.
  // id -> the restored song, the change signal of the BLANK it is replacing, frames waited. Keyed on the
  // blank, not on the restored song: the window is exactly "RAM still shows the blank", so the moment
  // anything else is there - the restore, or an edit already made on top of it - the cart speaks for
  // itself again. Keyed on the restored song instead, an edit landing with the restore would keep the window
  // open, and a Save in it would store the pre-edit song and mark the newer one saved.
  private landing = new Map<number, { song: WorkingSongImage; blank: number; blankEdited: boolean; frames: number }>();
  // Each system's observed `edited` alongside its signal (see observe).
  private observedEdited = new Map<number, boolean>();

  constructor(private readonly host: WorkingSongHost) {}

  /** The working song `id` holds that lives outside its battery, from a carry still in flight if there is
   *  one (the live cart is still booting and holds nothing yet), else from live work RAM. Null for a
   *  console whose working song is in the battery, or a cart with nothing readable. */
  image(id: number): WorkingSongImage | null {
    const pending = this.carries.get(id);
    if (pending) return pending.song;
    const e = this.host.entry(id);
    const catalog = e ? resolveSongCatalog(e.roles) : undefined;
    if (!catalog?.readWorkingSong) return null;
    const ram = this.host.backend.readRam(id);
    const song = ram ? catalog.readWorkingSong(ram) : null;
    const land = this.landing.get(id);
    if (land && (!song || (catalog.fingerprintOf?.(song) === land.blank && song.edited === land.blankEdited))) return land.song;
    return song && e!.workingSlot ? { ...song, slot: e!.workingSlot } : song;
  }

  /** Record that system `id`'s working song is the saved song at `index` - it was just loaded from there,
   *  or saved into it - as the battery holds that slot NOW. What a later Save writes back over instead of
   *  appending a copy. Stored on the system, so it is persisted with the project and survives a reset or
   *  a savestate restore; it is bookkeeping, not an edit, so it does not dirty the project. */
  noteSlot(id: number, index: number): void {
    const e = this.host.entry(id);
    const sram = e ? this.host.backend.readSram(id) : null;
    const catalog = e ? resolveSongCatalog(e.roles) : undefined;
    const slot = e && sram ? (catalog?.trackSlot?.(sram, index) ?? null) : null;
    this.setWorkingSlot(id, slot ?? undefined);
    // The battery just moved by OUR hand (a host save): rebase the watcher's directory baseline, so its next
    // look does not take this change for the CART saving - which it lets an exact match win over drift.
    const seen = this.observed.get(id);
    if (seen && sram && catalog?.directorySignal) seen.dir = catalog.directorySignal(sram);
  }

  /** Keep each tracked slot true to what the cart did ITSELF, every frame (the UI calls it per frame).
   *  Only an UNEDITED song says anything: the cart clears its unsaved flag exactly when its working song
   *  is replaced wholesale - its own LOAD, SAVE, NEW. Then the song either matches a saved slot (track
   *  it) or matches none (a NEW song, or one from outside the battery: track nothing, so Save appends).
   *  It has to run this often, not on the half-second song poll: an in-cart NEW followed by an edit
   *  inside one poll interval kept the OLD slot, and Save then wrote the new song over the old one.
   *  Cheap while nothing changes: a work-RAM snapshot and a fingerprint, the battery read only when the
   *  clean song's content moves. */
  observe(): void {
    for (const e of this.host.entries()) {
      if (this.carries.has(e.id)) continue; // the booting cart holds nothing of its own yet
      const catalog = resolveSongCatalog(e.roles);
      if (!catalog?.readWorkingSong || !catalog.slotOfCleanSong || !catalog.fingerprintOf) continue;
      const ram = this.host.backend.readRam(e.id);
      const song = ram ? catalog.readWorkingSong(ram) : null;
      if (!song) continue;
      const fp = catalog.fingerprintOf(song);
      const land = this.landing.get(e.id);
      if (land) {
        // Still the pre-restore blank: wait for the carry's writes (bounded, in case the cart moved on).
        if (fp === land.blank && song.edited === land.blankEdited && ++land.frames < LANDING_FRAMES) continue;
        this.landing.delete(e.id);
        // Landed as written: the song is where it was meant to go - track that slot and settle this state.
        // An edited song is trusted to its slot (it is the host's own record of where it came from); a clean
        // one only while that slot still holds it, or holds it but for drift that happened before the
        // reboot - else it is a song the cart had just loaded from elsewhere, and normal matching decides.
        const intended = land.song.slot;
        if (fp === catalog.fingerprintOf(land.song) && song.edited === land.song.edited && intended && this.slotStillFits(e.id, intended, song)) {
          this.setWorkingSlot(e.id, intended);
          this.observed.set(e.id, { signal: fp, dir: catalog.directorySignal?.(this.host.backend.readSram(e.id) ?? new Uint8Array(0)) ?? 0, matched: true, retries: 0 });
          this.observedEdited.set(e.id, song.edited);
          continue;
        }
      }
      const sram = this.host.backend.readSram(e.id);
      if (!sram) continue;
      // The battery's directory is part of the question too: a song the cart SAVES to a new row without
      // being edited changes the battery and not the working song, and keying on the song alone would leave the
      // tracking on the old row - where the next host Save would then write, over the original.
      const dir = catalog.directorySignal?.(sram) ?? 0;
      const seen = this.observed.get(e.id);
      // An unchanged song is settled once it matched a slot. One that matched NONE is re-checked for a
      // while: a cart that saves clears its unsaved flag in the same routine that writes its battery, and
      // reading the two a block apart can take a just-saved song for a NEW one, and a cached verdict would
      // drop its slot for good.
      const same = seen && seen.signal === fp && seen.dir === dir && this.observedEdited.get(e.id) === song.edited;
      if (same && (seen.matched || seen.retries-- <= 0)) continue;
      // Only an UNEDITED song moves the tracking. An edited one says nothing about which slot it is - even
      // byte-identical to a saved song: that is also what one frame of an edit passing through an older
      // copy's value looks like, and taking it as a load would move the tracking onto the old copy for good, so
      // Save would overwrite it. The cart's own loads clear its flag a few blocks after writing the song, and
      // THAT observation retargets.
      if (song.edited) {
        this.observed.set(e.id, { signal: fp, dir, matched: true, retries: 0 });
        this.observedEdited.set(e.id, true);
        continue;
      }
      // Still the tracked song with only what PLAYBACK rewrites changed (a `T` command rewrites the active
      // groove inside the block, and never sets the flag): keep the tracking - and keep it even when that
      // drift happens to make the song byte-identical to ANOTHER saved slot (an older version that differed
      // only in tempo), which a plain match would take for an in-cart load, moving Save onto the older version.
      // Unless the battery's directory moved too: then the cart SAVED (the drifted song, to a new row), and
      // the exact match is where it went.
      const dirMoved = !!seen && seen.dir !== dir;
      const drift = !dirMoved && e.workingSlot && catalog.isPlaybackDrift?.(sram, e.workingSlot, song) ? e.workingSlot : null;
      const slot = drift ?? catalog.slotOfCleanSong(sram, { ...song, slot: e.workingSlot });
      if (!same) this.observed.set(e.id, { signal: fp, dir, matched: !!slot, retries: UNMATCHED_RECHECKS });
      else seen!.matched = !!slot;
      this.observedEdited.set(e.id, false);
      this.setWorkingSlot(e.id, slot ?? undefined);
    }
  }

  /** Set (or clear) a system's tracked slot - quietly: no dirty, no change signal (nothing renders it). */
  private setWorkingSlot(id: number, slot: TrackedSlot | undefined): void {
    this.host.setSlot(id, slot);
    for (const held of [this.carries.get(id), this.landing.get(id)]) if (held) held.song = { ...held.song, slot };
  }

  /** The song a carry for `id` is holding has just been saved into the battery, so when it lands it
   *  must land clean rather than re-raising the unsaved flag it was captured with. */
  markSaved(id: number): void {
    for (const held of [this.carries.get(id), this.landing.get(id)]) if (held) held.song = { ...held.song, edited: false };
  }

  hasCarries(): boolean {
    return this.carries.size > 0;
  }

  /** Host writes that put `song` into system `id`'s work RAM have been QUEUED: until they show up, `song`
   *  is the working song as far as Save, the unsaved prompt, an export and a song request are concerned -
   *  not whatever the cart still holds. Used for a carry landing and for a host Load: a Save in the gap
   *  after a Load (the audio thread stalled, the writes not applied) would store the very song the user has just
   *  agreed to discard, over its own saved slot. The window is "RAM unchanged from when the writes were
   *  queued" (content AND unsaved flag), so any other change - the writes landing, or the cart moving on -
   *  ends it. None at all when RAM already equals `song`: there is nothing to wait out, and a window keyed
   *  on the song's own content would swallow the cart's next same-content LOAD. */
  expect(id: number, song: WorkingSongImage, ramNow?: Uint8Array): void {
    const e = this.host.entry(id);
    const catalog = e ? resolveSongCatalog(e.roles) : undefined;
    if (!catalog?.fingerprintOf || !catalog.readWorkingSong) return;
    const ram = ramNow ?? this.host.backend.readRam(id) ?? undefined;
    const before = ram ? catalog.readWorkingSong(ram) : null;
    if (!before) return;
    const blank = catalog.fingerprintOf(before);
    // `song.slot` is where this song belongs - the carried slot, or the slot a Load is loading. It becomes
    // the tracking when the writes are seen to land (observe), or now if RAM already holds the
    // song. Leaving it to the watcher's own matching instead would let an exact twin elsewhere win: an explicit
    // Load of row 0 onto a cart already holding row 0's content would keep tracking another row, and a session
    // reopened from a stale-transport savestate would lose the drift relation and retarget to a twin.
    if (blank === catalog.fingerprintOf(song) && before.edited === song.edited) {
      if (song.slot && this.slotStillFits(id, song.slot, song)) this.setWorkingSlot(id, song.slot);
      return;
    }
    this.landing.set(id, { song: { ...song }, blank, blankEdited: before.edited, frames: 0 });
  }

  /** Whether `slot` is still where `song` belongs: always for an edited song (the host's own record of where
   *  it came from), and for a clean one while that slot holds it - or holds it but for groove drift that
   *  happened before a reboot (a restore does not carry the transport flag, so the content alone decides). */
  private slotStillFits(id: number, slot: TrackedSlot, song: WorkingSongImage): boolean {
    if (song.edited) return true;
    const e = this.host.entry(id);
    const catalog = e ? resolveSongCatalog(e.roles) : undefined;
    const sram = this.host.backend.readSram(id);
    if (!catalog || !sram) return false;
    return catalog.slotOfCleanSong?.(sram, { ...song, slot })?.index === slot.index || !!catalog.isPlaybackDrift?.(sram, slot, song, true);
  }

  /** True while a carry for `id` is pending OR has landed but its queued writes have not shown up in work
   *  RAM yet - the window in which the cart's RAM is not its song. A song request waits it out. */
  isRestoring(id: number): boolean {
    return this.carries.has(id) || this.landing.has(id);
  }

  /** The working song system `id` is still waiting to have put back. */
  pending(id: number): WorkingSongImage | null {
    return this.carries.get(id)?.song ?? null;
  }

  /** The working song a project export must ship BESIDE the savestate, for a console that keeps it in work
   *  RAM: always, read live (or the carry still to land). The savestate is republished only every ~0.5 s,
   *  while the battery, the tracked slot and this song are all current - so a session saved in that lag
   *  would reopen as a mix of moments: a song saved since but reading clean over a battery that predated the
   *  save (silent loss), or a stale song tracked to a slot it never came from (Save would overwrite it). Shipped
   *  live with the battery written over the savestate's on load, the reopened cart is one moment again. */
  exportable(id: number): WorkingSongImage | null {
    return this.pending(id) ?? this.image(id);
  }

  /** Write every parked working song whose cart has finished booting back into it. Called once per frame
   *  by the UI while any are parked; a carry whose system has gone is dropped. */
  settle(): void {
    for (const [id, c] of this.carries) {
      const e = this.host.entry(id);
      const catalog = e ? resolveSongCatalog(e.roles) : undefined;
      const tracker = e ? resolveTracker(e.roles) : undefined;
      if (!e || !catalog || !tracker?.restoreWorkingSong) {
        this.carries.delete(id);
        continue;
      }
      const ram = this.host.backend.readRam(id) ?? undefined;
      if (!catalog.workingSongReady?.(ram)) continue;
      this.carries.delete(id);
      // A duplicate boots a savestate that can predate its source's last save: there the song is unsaved.
      const song = c.saved && !this.isSaved(id, c.song) ? { ...c.song, edited: true } : c.song;
      this.setWorkingSlot(id, song.slot);
      this.expect(id, { ...song, slot: song.slot ?? e.workingSlot }, ram);
      const writes = tracker.restoreWorkingSong(c.rom, song, ram);
      if (!writes) {
        console.warn(`[systems] working song for system ${id} dropped: this build has no layout to restore it into`);
        continue;
      }
      for (const w of writes) if (!this.host.backend.writeRam(id, w.offset, w.bytes)) break;
    }
  }

  /** The working song to carry out of `e` ahead of its rebuild. A carry still pending for it wins: a second
   *  reset inside the boot window would otherwise lift the blank song the cart is still booting into. That
   *  carry stays parked: a rebuild that fails leaves `e` running and still owed its song, and one that
   *  succeeds forgets `e`, the carry with it. */
  lift(e: SystemEntry): WorkingSongImage | null {
    const song = this.image(e.id);
    // Flagged edited but byte-identical to a saved song: a song the cart has just LOADED and not yet
    // marked clean (it clears the flag a few blocks after writing the song) - or an edit that happens to
    // match a saved copy. Either way nothing is lost by carrying it clean, and carried edited it would
    // land "unsaved" forever on a cart that will never clear that flag. The slot is NOT moved here: once
    // it lands clean, the watcher's first observation retargets it from the cart's own state.
    const catalog = resolveSongCatalog(e.roles);
    const sram = song?.edited ? this.host.backend.readSram(e.id) : null;
    // Content only: the OPTIONS differing (the dirty predicate counts those) does not make the SONG new,
    // and counting it here would carry a just-loaded song as edited with the slot it replaced.
    if (song && sram && catalog?.slotOfCleanSong?.(sram, { ...song, edited: false })) {
      return { ...song, edited: false };
    }
    return song;
  }

  /** Whether `song` is a clean one that a saved slot of system `id`'s battery holds. */
  isSaved(id: number, song: WorkingSongImage | null): boolean {
    const e = this.host.entry(id);
    const catalog = e ? resolveSongCatalog(e.roles) : undefined;
    const sram = this.host.backend.readSram(id);
    if (!song || song.edited || !sram) return false;
    return !!catalog?.slotOfCleanSong?.(sram, { ...song, slot: undefined });
  }

  /** The ROM a carry of `song` into a cart of `romPath` is laid out by, read before anything is committed. Null when
   *  there is a file and it cannot be read, which fails the change that would carry the song; undefined when nothing
   *  is read (no song, or a ROM with no file). */
  romFor(song: WorkingSongImage | null, romPath: string): Uint8Array | null | undefined {
    if (!song || !romPath) return undefined;
    const rom = this.host.backend.readFile(romPath);
    if (!rom) console.warn(`[systems] ${romPath}: cannot be read to carry the working song`);
    return rom;
  }

  /** Park `song` to be written into system `id` once its cart is up, with the ROM that says where it goes (romFor, of
   *  that cart). Nothing to do without a song; one with no ROM is dropped here. */
  carry(id: number, song: WorkingSongImage | null, rom: Uint8Array | null | undefined, saved = false): void {
    if (!song) return;
    if (rom) this.carries.set(id, { song, rom, saved });
    else console.warn(`[systems] working song for system ${id} dropped: its ROM cannot be read`);
  }

  /** Drop the bookkeeping of `id`, which has stopped being live (removed, discarded or replaced). */
  forget(id: number): void {
    this.carries.delete(id);
    this.observed.delete(id);
    this.observedEdited.delete(id);
    this.landing.delete(id);
  }

  /** Drop it all: every system is going (SystemsStore.clear). */
  clear(): void {
    this.carries.clear();
    this.observed.clear();
    this.observedEdited.clear();
    this.landing.clear();
  }
}
