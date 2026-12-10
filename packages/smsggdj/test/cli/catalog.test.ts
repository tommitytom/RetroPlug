// The smsggdj SongCatalog + its TrackerIntegration: resolution, the Load-by-naming-a-slot mechanism,
// and the version gate that stops a build which cannot honour it from showing a dead menu.
import { test, expect, bootSession, menuModel, type MenuNode } from "retroplug-cli";
import { app, stage } from "./rig.js";
import { smsggdjRom as rom, smsggdjRam } from "./fixtures.js";

const s = bootSession();
const {
  smsggdjSongCatalog,
  smsggdjIntegration,
  buildSav,
  curSlot,
  SMDJ4_BLOCK_LEN,
  songLengthRows,
  sanitizeEcho,
  isGrooveEmpty,
  GLIDE_GROOVE_SEL,
  resolveSmsggdjLayout,
  supportedSmsggdjVersions,
  commonBootedOffset,
  identifySmsggdjVersion,
} = await app();

const CART = 32 * 1024;
const L45 = resolveSmsggdjLayout("0.45")!;
const song = (tag: number): Uint8Array => {
  const b = new Uint8Array(SMDJ4_BLOCK_LEN);
  for (let i = 0; i < SMDJ4_BLOCK_LEN; i += 4) b.set([tag, 0xff, 0, 0], i);
  return b;
};
const twoSongs = (): Uint8Array =>
  buildSav([{ block: song(1), name: "ALPHA" }, { block: song(2), name: "BETA" }], CART)!;

const rowOf = (items: readonly MenuNode[], id: string): MenuNode | undefined => {
  for (const i of items) {
    if (i.id === id) return i;
    const below = i.children ? rowOf(i.children, id) : undefined;
    if (below) return below;
  }
  return undefined;
};

test("the catalog resolves off sms-sync, for both machines", async () => {
  // The sync role is the marker, overloaded exactly as LSDj overloads lsdj-sync - and the provider
  // attaches it for .sms AND .gg, so one entry covers both machines. What the shell resolves the catalog and the
  // integration by is the role kind, so the cart's half is that the menu has its Songs for the marked images alone
  // and that its catalog and integration both name sms-sync.
  const model = await menuModel(s);
  const plain = rom();
  plain.fill(0, 0x3640, 0x3640 + "SMSGGDJ".length); // the build marker cleared: a generic Master System cart
  const images: [string, Uint8Array, boolean][] = [
    ["r.sms", rom(), true],
    ["r.gg", rom("0.45", 6), true],
    ["plain.sms", plain, false],
  ];
  for (const [name, bytes, marked] of images) {
    const id = s.project.systems.addSystem(stage(s, name, bytes));
    expect(id !== null, `${name} added`).toBe(true);
    const inst = rowOf(model.instance(id!).items, "inst-smsggdj");
    if (marked) {
      expect(inst !== undefined, `${name}: inst-smsggdj`).toBe(true);
      expect(inst!.children?.some((c) => c.id === "smsggdj-songs"), `${name}: smsggdj-songs`).toBe(true);
    } else {
      // A plain Master System cart has no sync role, so no Songs menu.
      expect(inst, `${name}: no inst-smsggdj`).toBe(undefined);
    }
    s.project.systems.removeSystem(id!);
  }
  expect(smsggdjSongCatalog.markerRole).toBe("sms-sync");
  expect(smsggdjIntegration.markerRole).toBe("sms-sync");
  expect(smsggdjIntegration.songs).toBe(smsggdjSongCatalog);
});

test("list + isValidSav over a real SMDJ4 image", () => {
  const sav = twoSongs();
  expect(smsggdjSongCatalog.list(sav)).toEqual([
    { index: 0, name: "ALPHA" },
    { index: 1, name: "BETA" },
  ]);
  expect(smsggdjSongCatalog.isValidSav(sav)).toBe(true);
  expect(smsggdjSongCatalog.isValidSav(new Uint8Array(CART))).toBe(false); // a blank cart is not a save
});

test("load names the slot rather than moving the song, because the cart does the loading", () => {
  // The whole mechanism. This tracker's working song is work RAM, so there is nothing in the image to
  // move it into - `load` records WHICH song, and mutateLiveSav's cold boot is what makes the cart act.
  const sav = twoSongs();
  expect(smsggdjSongCatalog.workingName(sav)).toBe(null); // nothing loaded yet

  const loaded = smsggdjSongCatalog.load(sav, 1)!;
  expect(curSlot(loaded)).toBe(1);
  expect(smsggdjSongCatalog.workingName(loaded)).toBe("BETA");
  // No synthetic "[working]" row: the battery cannot describe a working song that lives in work RAM, and
  // answering from cur_slot named the last song SAVED, not the one being edited.
  expect(smsggdjSongCatalog.workingSong).toBe(undefined);

  // Only the marker byte moved: no song was rewritten, so every blob is where it was.
  const a = sav.slice(), b = loaded.slice();
  b[7] = a[7];
  expect(b).toEqual(a);

  expect(smsggdjSongCatalog.load(sav, 5)).toBe(null); // no such song
});

test("workingSongDirty needs work RAM, and says CLEAN when it has none", () => {
  // The predicate asks whether the working song's content exists in no saved slot, and on this console
  // that content is work RAM - so the interface passes it in. Without it the honest answer is false:
  // "I cannot tell" has to look like "nothing to lose", or the menu prompts on every edit forever.
  const sav = twoSongs();
  expect(smsggdjSongCatalog.workingSongDirty!(sav)).toBe(false); // no ram argument at all
  expect(smsggdjSongCatalog.workingSongDirty!(sav, new Uint8Array(16))).toBe(false); // too short to hold a song
});

test("a working song that matches a saved slot is clean; one that matches none is dirty", () => {
  const sav = twoSongs();
  // A running cart (booted), edited since its last save/load. The song block is at the base of work RAM.
  // Exactly BETA - its block and its name, as a cart that loaded BETA holds them. The name and echo are
  // part of the song (the cart saves both per song), so a block match alone is not "saved".
  const ram = smsggdjRam(L45, { block: song(2), edited: true, name: "BETA" });
  expect(smsggdjSongCatalog.workingSongDirty!(sav, ram)).toBe(false);

  ram[5] ^= 0xff; // ...now edited, and saved nowhere
  expect(smsggdjSongCatalog.workingSongDirty!(sav, ram)).toBe(true);

  ram.set(song(1), 0); // ALPHA's block under BETA's name: a song saved nowhere
  expect(smsggdjSongCatalog.workingSongDirty!(sav, ram)).toBe(true);
  const at = resolveSmsggdjLayout("0.45")!;
  ram.set(smsggdjRam(L45, { name: "ALPHA" }).subarray(at.name, at.name + at.nameLen), at.name); // exactly ALPHA - still saved
  expect(smsggdjSongCatalog.workingSongDirty!(sav, ram)).toBe(false);
});

test("a cart that has not been edited is clean, whatever its work RAM holds", () => {
  // The cart's own `song_edited` (editor.asm:141, "1 = song data changed since last save/load") has to
  // agree before anything is called unsaved, because content alone cannot tell an hour of work from a
  // song nobody has touched. The case that made this matter: a cart boots into the blank song `song_new`
  // gives it, that blank song is in no saved slot, and comparing content therefore called EVERY fresh
  // boot unsaved work - so loading a project from Recent offered to discard a song that never existed.
  const sav = twoSongs();
  const layout = resolveSmsggdjLayout("0.45")!;

  expect(smsggdjSongCatalog.workingSongDirty!(sav, smsggdjRam(L45))).toBe(false); // just booted, blank

  // Even a block matching no saved slot: song_new clears the flag, so a blank song is not lost work.
  const fresh = smsggdjRam(L45, { block: song(9) });
  expect(smsggdjSongCatalog.workingSongDirty!(sav, fresh)).toBe(false);

  fresh[layout.edited] = 1; // ...and the same bytes once the cart says they were typed
  expect(smsggdjSongCatalog.workingSongDirty!(sav, fresh)).toBe(true);
});

test("nothing in work RAM is the cart's until it has booted: not a name, not an edit, not ready", () => {
  // Work RAM is readable from the moment the core exists, and for the cart's first seconds it is the
  // boot sequence's: `init` zero-fills it, `song_new` seeds the blank song, the cur-slot build's `boot_autoload` reloads
  // the last slot. `ints_on` is written once, right before the main loop, after all of that - the latch
  // every reader waits on. Before it, even a whole song with a name and the edited flag set is not
  // evidence of anything (it is what a poll caught mid-boot), and the answers are the empty ones.
  const sav = twoSongs();
  const booting = smsggdjRam(L45, { block: song(9), name: "MYSONG", edited: true, booted: false });
  expect(smsggdjSongCatalog.workingSongReady!(booting)).toBe(false);
  expect(smsggdjSongCatalog.workingName(sav, booting)).toBe(null);
  expect(smsggdjSongCatalog.workingSongDirty!(sav, booting)).toBe(false);

  // No RAM at all, or too little of it to hold the latch, is "cannot tell", and cannot-tell must read as
  // not ready: this is the gate in front of a WRITE, and a write into a cart that might be booting is
  // a write the boot erases.
  expect(smsggdjSongCatalog.workingSongReady!(undefined)).toBe(false);
  expect(smsggdjSongCatalog.workingSongReady!(new Uint8Array(16))).toBe(false);
  expect(smsggdjSongCatalog.workingSongReady!(new Uint8Array(commonBootedOffset()!))).toBe(false); // one short

  // The latch flips and the same bytes are the cart's.
  const up = smsggdjRam(L45, { block: song(9), name: "MYSONG", edited: true, booted: true });
  expect(smsggdjSongCatalog.workingSongReady!(up)).toBe(true);
  expect(smsggdjSongCatalog.workingName(sav, up)).toBe("MYSONG");
  expect(smsggdjSongCatalog.workingSongDirty!(sav, up)).toBe(true);
});

test("a song name is printable ASCII; anything else in the field is not a name", () => {
  // The cart writes names in ASCII - space-padded by `rle_name_default`, zero-padded by the codec's
  // directory writer - and both read back as the trimmed word. Bytes outside 0x20-0x7E are a snapshot
  // taken mid-write or bytes that were never a name, and the whole field is refused rather than the
  // odd bytes skipped: rows of box glyphs were recorded into Recent from exactly this.
  const sav = twoSongs();
  const layout = resolveSmsggdjLayout("0.45")!;
  const withRaw = (bytes: number[]): Uint8Array => {
    const ram = smsggdjRam(L45);
    ram.set(bytes, layout.name);
    return ram;
  };
  expect(smsggdjSongCatalog.workingName(sav, withRaw([0x44, 0x45, 0x4d, 0x4f, 0x20, 0x20, 0x20, 0x20]))).toBe("DEMO"); // "DEMO    "
  expect(smsggdjSongCatalog.workingName(sav, withRaw([0x44, 0x45, 0x4d, 0x4f, 0, 0, 0, 0]))).toBe("DEMO"); // "DEMO\0\0\0\0"
  expect(smsggdjSongCatalog.workingName(sav, withRaw([0x20, 0x20, 0x20, 0x20, 0x20, 0x20, 0x20, 0x20]))).toBe(null); // blank = no song
  expect(smsggdjSongCatalog.workingName(sav, withRaw([0x44, 0x45, 0x4d, 0x4f, 0x20, 0x20, 0x20, 0x7e]))).toBe("DEMO   ~"); // the printable range
  expect(smsggdjSongCatalog.workingName(sav, withRaw([0xa5, 0xa5, 0xa5, 0xa5, 0xa5, 0xa5, 0x20, 0x20]))).toBe(null); // high bytes
  expect(smsggdjSongCatalog.workingName(sav, withRaw([0x44, 0x45, 0x01, 0x4f, 0x20, 0x20, 0x20, 0x20]))).toBe(null); // a control byte inside
  expect(smsggdjSongCatalog.workingName(sav, withRaw([0x7f, 0x44, 0x45, 0x4d, 0x4f, 0, 0, 0]))).toBe(null); // DEL
  expect(smsggdjSongCatalog.workingName(sav, withRaw([0x44, 0x45, 0x4d, 0x4f, 0, 0xff, 0xff, 0xff]))).toBe("DEMO"); // past the terminator is not read
});

test("the working song is declared OUTSIDE the battery, which is what guards the other five ops", () => {
  // The flag the shared Songs menu reads. LSDj and risa leave it unset because their working song is
  // part of the image a battery edit rewrites, so their cold boot restores it and only Load is
  // destructive. Here every edit is, and the menu has to know that without special-casing the console.
  // (LSDj's and risa's lines are RetroPlug's: tracker/songCatalog.test.ts and tracker/risa-catalogs.test.ts.)
  expect(smsggdjSongCatalog.workingSongOutsideBattery).toBe(true);
});

test("delete and reorder keep the loaded marker pointing at its own song", () => {
  const sav = smsggdjSongCatalog.load(twoSongs(), 1)!;
  expect(smsggdjSongCatalog.workingName(smsggdjSongCatalog.delete(sav, 0)!)).toBe("BETA"); // shifted to 0
  expect(smsggdjSongCatalog.workingName(smsggdjSongCatalog.reorder!(sav, 1, 0)!)).toBe("BETA");
  // Deleting the loaded song leaves nothing loaded, rather than a marker aimed at a stranger.
  expect(smsggdjSongCatalog.workingName(smsggdjSongCatalog.delete(sav, 1)!)).toBe(null);
});

test("romName reads the version, which is NOT adjacent to the build marker", () => {
  // v0.45 puts SMSGGDJ at $3640 and the version at $367B with the UI string table between them, so a
  // fixed-offset read would work today and break on the next build that adds a string.
  expect(smsggdjIntegration.romName(rom("0.46"))).toBe("smsggdj v0.46");
  expect(identifySmsggdjVersion(rom("0.45"))).toBe("0.45");
  expect(identifySmsggdjVersion(rom("0.46a"))).toBe("0.46a"); // point releases carry a letter
  expect(identifySmsggdjVersion(new Uint8Array(0x8000))).toBe(null); // no marker, no version
});

test("supported means we have that build's RAM layout, not that the cart autoloads", () => {
  // The gate was originally keyed on whether the CART restores a song at boot (cur_slot), which
  // greyed out the whole submenu for v0.45, including Export / Delete / Move / Add / Import, none of
  // which need the cart's help. The right question is risa's: do we have this build's symbol snapshot,
  // and therefore know where to write. An unknown build still greys out; only the question changed.
  expect(smsggdjIntegration.isVersionSupported!(rom("0.45"))).toBe(true); // committed snapshot
  expect(smsggdjIntegration.isVersionSupported!(rom("0.46"))).toBe(true); // alias to 0.45's
  expect(smsggdjIntegration.isVersionSupported!(rom("0.47"))).toBe(true); // alias to 0.45's
  expect(smsggdjIntegration.isVersionSupported!(rom("0.48"))).toBe(false); // no snapshot, no alias
  expect(smsggdjIntegration.isVersionSupported!(rom("1.0"))).toBe(false);
  expect(smsggdjIntegration.isVersionSupported!(new Uint8Array(0x8000))).toBe(false); // not an smsggdj ROM
});

test("the layout resolves for the snapshot version and for its alias, and for nothing else", () => {
  const l45 = resolveSmsggdjLayout("0.45")!;
  expect(l45 != null).toBe(true);
  expect(l45.song).toBe(0); // the block leads work RAM - the assumption every write rests on
  expect(l45.songLen).toBe(SMDJ4_BLOCK_LEN);
  expect(l45.echoLen).toBe(8); // eight contiguous db's, asserted at generation time
  expect(l45.nameLen).toBe(8);

  // An alias borrows the addresses but keeps its OWN label, so a reader can still tell them apart.
  const l46 = resolveSmsggdjLayout("0.46")!;
  expect(l46.version).toBe("0.46");
  expect(l46.name).toBe(l45.name);
  expect(l46.echo).toBe(l45.echo);

  // Both upstream releases after 0.45 alias it - checked by linking the tags, not assumed.
  for (const v of ["0.46", "0.47"]) {
    const l = resolveSmsggdjLayout(v)!;
    expect(l.version).toBe(v);
    expect(l.booted).toBe(l45.booted);
    expect(l.grooveSel).toBe(l45.grooveSel);
  }

  expect(resolveSmsggdjLayout("0.48")).toBe(null);
  expect(resolveSmsggdjLayout(null)).toBe(null);
  expect(supportedSmsggdjVersions().includes("0.45")).toBe(true);
});

test("liveLoad returns the block AND the metadata SMDJ4 keeps outside it", () => {
  // The reason a layout is needed at all: poking only the 6,912-byte block loads the right notes with
  // the previous song's ECHO settings, which is audible, and the previous song's name on screen.
  const sav = buildSav([{ block: song(1), name: "ALPHA" }, { block: song(2), name: "BETA" }], CART)!;
  const layout = resolveSmsggdjLayout("0.45")!;
  const writes = smsggdjIntegration.liveLoad!(rom("0.45"), sav, 1)!;
  expect(writes != null).toBe(true);

  const at = (offset: number) => writes.find((w: { offset: number }) => w.offset === offset);
  expect(at(layout.song)!.bytes).toEqual(song(2)); // the decoded block, at work-RAM offset 0
  expect(at(layout.name)!.bytes.length).toBe(8);
  expect(String.fromCharCode(...at(layout.name)!.bytes).trimEnd().replace(/\0+$/, "")).toBe("BETA");
  expect(at(layout.echo)!.bytes.length).toBe(8);
  expect(at(layout.edited)!.bytes).toEqual(Uint8Array.of(0)); // the cart's own load clears this

  // prj_slot is deliberately left alone - the cart READS it to decide what to load, it doesn't write it.
  expect(at(layout.slot)).toBe(undefined);

  // Every write must land inside the 8 KB region, or writeRam refuses it and the load half-applies.
  for (const w of writes) expect(w.offset + w.bytes.length <= 0x2000).toBe(true);
});

test("liveLoad reproduces load_rebase only when the transport is RUNNING", () => {
  // The cart's own load_rebase opens with `ret z` on play_state, so a load made while stopped needs none
  // of it. While playing it matters and is not a passing glitch: eng_len is the wrap point, so a song
  // loaded under a running transport without it loops at the PREVIOUS song's length indefinitely.
  const sav = buildSav([{ block: song(1), name: "ALPHA" }], CART)!;
  const layout = resolveSmsggdjLayout("0.45")!;
  const offsets = (ram?: Uint8Array) =>
    new Set(smsggdjIntegration.liveLoad!(rom("0.45"), sav, 0, ram)!.map((w: { offset: number }) => w.offset));

  const stopped = new Uint8Array(8192); // play_state = 0
  expect(offsets(stopped).has(layout.engLen)).toBe(false);
  expect(offsets(stopped).has(layout.liveQ)).toBe(false);
  expect(offsets(undefined).has(layout.engLen)).toBe(false); // no RAM at all: assume stopped, write less

  const playing = new Uint8Array(8192);
  playing[layout.playState] = 1;
  const w = smsggdjIntegration.liveLoad!(rom("0.45"), sav, 0, playing)!;
  const at = (off: number) => w.find((x: { offset: number }) => x.offset === off);
  expect(at(layout.engLen) != null).toBe(true);
  expect(at(layout.liveQ)!.bytes).toEqual(new Uint8Array(layout.liveQLen).fill(0xff)); // stale cells cleared
});

test("liveLoad leaves a CONT tempo glide running, as the cart's own groove_base does", () => {
  // groove_sel = 16 is the glide sentinel: groove_base resolves it to glide_scratch in WORK RAM, so
  // load_rebase's empty-groove check asks about RAM the load does not touch. Asked of the block, groove
  // 16 begins exactly at the block's end and read as empty, so every mid-glide load reset the groove.
  const sav = buildSav([{ block: song(1), name: "ALPHA" }], CART)!;
  const layout = resolveSmsggdjLayout("0.45")!;
  const resets = (ram: Uint8Array) =>
    smsggdjIntegration
      .liveLoad!(rom("0.45"), sav, 0, ram)!
      .some((w: { offset: number }) => w.offset === layout.grooveSel);

  const gliding = new Uint8Array(8192);
  gliding[layout.playState] = 1;
  gliding[layout.grooveSel] = GLIDE_GROOVE_SEL;
  gliding[layout.glideScratch] = 6; // a live scratch groove
  expect(resets(gliding)).toBe(false);

  // ...and the same rule the cart applies: an EMPTY scratch groove still stalls the clock, so it resets.
  gliding[layout.glideScratch] = 0;
  expect(resets(gliding)).toBe(true);

  // A block groove is still asked of the NEW block: kept when it has ticks, reset to 0 when it is empty.
  const ordinary = new Uint8Array(8192);
  ordinary[layout.playState] = 1;
  ordinary[layout.grooveSel] = 3;
  expect(resets(ordinary)).toBe(false); // song(1) fills every groove's first tick

  const hollow = song(1);
  hollow[0x1a00 + 3 * 16] = 0; // groove 3's first tick
  expect(isGrooveEmpty(hollow, 3)).toBe(true);
  const hollowSav = buildSav([{ block: hollow, name: "HOLLOW" }], CART)!;
  const w = smsggdjIntegration.liveLoad!(rom("0.45"), hollowSav, 0, ordinary)!;
  expect(w.find((x: { offset: number }) => x.offset === layout.grooveSel)!.bytes).toEqual(Uint8Array.of(0));

  // A stray sel above 16: groove_base computes sel * 16 in 8 bits, so 19 is groove 3 to the cart. It used
  // to read past the block end here, call that empty, and reset a groove the cart would have kept.
  ordinary[layout.grooveSel] = 19;
  expect(resets(ordinary)).toBe(false);
});

test("songLengthRows follows the cart's own scan, including its minimum of 1", () => {
  // engine.asm:2282-2308: scan the 128x4 grid backwards for the last byte that is not $FF, then
  // ceil(bytes / 4), floored at 1. A zero would stall the sequencer, so an empty song is one row long.
  const empty = new Uint8Array(SMDJ4_BLOCK_LEN).fill(0xff);
  expect(songLengthRows(empty)).toBe(1);

  const one = new Uint8Array(SMDJ4_BLOCK_LEN).fill(0xff);
  one[0x1300] = 0; // a chain in row 0, column 0
  expect(songLengthRows(one)).toBe(1);

  const four = new Uint8Array(SMDJ4_BLOCK_LEN).fill(0xff);
  four[0x1300 + 3 * 4] = 0; // row 3
  expect(songLengthRows(four)).toBe(4);

  const full = new Uint8Array(SMDJ4_BLOCK_LEN).fill(0xff);
  full[0x1300 + 511] = 0; // the very last byte of the grid
  expect(songLengthRows(full)).toBe(128);
});

test("echo is sanitized the way the cart sanitizes it, so a bad entry cannot reach the engine", () => {
  // echo_sanitize (engine.asm:982-1011) runs after the cart's OWN load. Skipping it would let a corrupt
  // or foreign directory entry put an out-of-range mode or a zero delay tap into the live engine.
  expect(sanitizeEcho(Uint8Array.of(9, 0, 99, 0xff, 0xff, 7, 0, 0))).toEqual(
    Uint8Array.of(0, 1, 15, 0x0f, 0x0f, 1, 0, 0),
  );
  // A legal set passes through untouched, transposes included - every signed byte is valid there.
  const ok = Uint8Array.of(2, 4, 8, 2, 4, 0, 0xf4, 0x0c);
  expect(sanitizeEcho(ok)).toEqual(ok);
  expect(sanitizeEcho(ok) === ok).toBe(false); // a NEW array: the caller's directory bytes are never mutated
});

test("liveLoad declines rather than guessing", () => {
  const sav = buildSav([{ block: song(1), name: "ALPHA" }], CART)!;
  expect(smsggdjIntegration.liveLoad!(rom("0.48"), sav, 0)).toBe(null); // no layout for that build
  expect(smsggdjIntegration.liveLoad!(new Uint8Array(0x8000), sav, 0)).toBe(null); // not an smsggdj ROM
  expect(smsggdjIntegration.liveLoad!(rom("0.45"), sav, 3)).toBe(null); // no song in that slot

  // A song whose stored checksum no longer matches is refused, not poked in half-decoded.
  const corrupt = sav.slice();
  corrupt[32 + 6] ^= 0xff;
  expect(smsggdjIntegration.liveLoad!(rom("0.45"), corrupt, 0)).toBe(null);
});

test("workingName is the cart's own song_name when there is a live cart, the save's record only without one", () => {
  // What makes the working-song row, per-song recents and the window title work on every released build,
  // none of which has a cur_slot byte.
  const sav = twoSongs();
  expect(smsggdjSongCatalog.workingName(sav, smsggdjRam(L45, { name: "MYSONG" }))).toBe("MYSONG");

  // Blank work RAM means the cart has loaded nothing, which is not a song called "".
  expect(smsggdjSongCatalog.workingName(sav, smsggdjRam(L45))).toBe(null);
  // No RAM at all (an offline .sav): fall back to the save's own record, which no released cart writes.
  expect(smsggdjSongCatalog.workingName(sav)).toBe(null);
  const named = smsggdjSongCatalog.load(sav, 1)!; // ...but RetroPlug's load does
  expect(smsggdjSongCatalog.workingName(named)).toBe("BETA");
  // A live cart answers ALONE: cur_slot says what the cart will autoload at boot, not what it holds now,
  // so a blank or still-booting cart is "no song" even when the save names one. (A cur-slot cart that DID
  // autoload it has the name in RAM, and answers from there.)
  expect(smsggdjSongCatalog.workingName(named, smsggdjRam(L45))).toBe(null);
  expect(smsggdjSongCatalog.workingName(named, smsggdjRam(L45, { name: "BETA", booted: false }))).toBe(null);
  expect(smsggdjSongCatalog.workingName(named, smsggdjRam(L45, { name: "BETA" }))).toBe("BETA");
});
