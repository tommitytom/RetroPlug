// trackfix's catalog, integration, roles and sync node (packages/native/test/packs/console-fixture/tracker/ts): every
// SongCatalog member the shell's tracker code calls, on hand-built batteries and RAMs. What it proves: the catalog
// answers as a cart whose working song lives in work RAM behind a boot latch does (the working name, dirty, commit, the
// load and carry writes, the directory signal), the provider attaches the three roles to a trackfix ROM alone, and the
// sync node is a metronome the transport drives.
import { test, expect } from "@retroplug/testing";
import {
  blankSav,
  decodeSlots,
  decodeSongFile,
  encodeSongFile,
  encodePatch,
  imageOf,
  imageWrites,
  packSongs,
  trackfixIntegration,
  trackfixRam,
  trackfixRom,
  trackfixSongCatalog as cat,
  trackfixSyncNode,
  withBusy,
  withTracked,
  writeSlot,
} from "../_trackfix";
import { TRACKFIX_ROM_PROVIDER } from "../../../native/test/packs/console-fixture/tracker/ts/roles";
import { resolveAssetCatalog, resolveSongCatalog, resolveTracker } from "../../src/trackerRegistry";
import { encodeWorkingSong, decodeWorkingSong } from "@retroplug/tracker/workingSongBlob";
import { overlayLine } from "../../../native/test/packs/console-fixture/tracker/ts/ui/overlay";
import { NodeRig } from "../script/nodes/_rig";

const ROM = trackfixRom("TRAKFIX1");
/** Every named field of `v` equals its wanted value. */
const has = (v: unknown, want: Record<string, unknown>): boolean =>
  Object.keys(want).every((k) => (v as Record<string, unknown>)[k] === want[k]);
const song = (name: string, note: number) => ({ name, note });
const battery = (...songs: ReturnType<typeof song>[]) => packSongs(songs);

test("the provider attaches the marker, the assets and the sync role to a trackfix ROM alone", () => {
  const ctx = (header: Uint8Array, platform = "fixture") => ({ platform, core: "consolefix", header, embeddedRom: "" });
  expect(TRACKFIX_ROM_PROVIDER(ctx(ROM) as never)).toEqual([
    { kind: "trackfix", config: {} },
    { kind: "trackfix-assets", config: { overrides: [] } },
    { kind: "trackfix-sync", config: { note: 60 } },
  ]);
  expect(TRACKFIX_ROM_PROVIDER(ctx(trackfixRom("CARTFIX "), "fixture") as never)).toEqual([]);
  expect(TRACKFIX_ROM_PROVIDER(ctx(ROM, "gb") as never)).toEqual([]);
  const roles = TRACKFIX_ROM_PROVIDER(ctx(ROM) as never);
  expect(resolveTracker(roles)).toBe(trackfixIntegration);
  expect(resolveSongCatalog(roles)).toBe(cat);
  expect(resolveAssetCatalog(roles)).toBe(trackfixIntegration.assets);
});

test("list, isValidSav and import", () => {
  const sav = battery(song("ONE", 60), song("TWO", 62));
  expect(cat.list(sav)).toEqual([{ index: 0, name: "ONE" }, { index: 1, name: "TWO" }]);
  expect(cat.list(blankSav())).toEqual([]);
  expect(cat.isValidSav(sav)).toBe(true);
  expect(cat.isValidSav(blankSav())).toBe(true);
  expect(cat.isValidSav(new Uint8Array(31))).toBe(false);
  const junk = blankSav();
  junk[20] = 5;
  expect(cat.isValidSav(junk)).toBe(false);
  const into = cat.importSongs(battery(song("MINE", 50)), sav, [1, 0])!;
  expect(cat.list(into).map((s) => s.name)).toEqual(["MINE", "TWO", "ONE"]);
  expect(cat.importSongs(battery(song("A", 1), song("B", 2), song("C", 3)), sav, [0, 1])!.length).toBe(32);
  expect(cat.list(cat.importSongs(battery(song("A", 1), song("B", 2), song("C", 3)), sav, [0, 1])!).length).toBe(4);
  expect(cat.importSongs(battery(song("A", 1), song("B", 2), song("C", 3), song("D", 4)), sav, [0])).toBe(null); // full
  expect(cat.importSongs(blankSav(), sav, [7])).toBe(null);
  expect(cat.importSongs(blankSav(), junk, [0])).toBe(null);
});

test("load tracks the slot, delete compacts, reorder moves by list position", () => {
  const sav = battery(song("ONE", 60), song("TWO", 62), song("THRE", 64));
  const loaded = cat.load(sav, 1)!;
  expect(loaded[25]).toBe(1);
  expect(cat.list(loaded).length).toBe(3);
  expect(cat.load(sav, 3)).toBe(null);
  const del = cat.delete(loaded, 0)!;
  expect(cat.list(del).map((s) => s.name)).toEqual(["TWO", "THRE"]);
  expect(del[25]).toBe(0); // the tracked song moved down with its neighbours
  expect(cat.delete(sav, 5)).toBe(null);
  expect(cat.delete(loaded, 1)![25]).toBe(0xff); // the tracked song itself is gone
  const moved = cat.reorder!(loaded, 2, 0)!;
  expect(cat.list(moved).map((s) => s.name)).toEqual(["THRE", "ONE", "TWO"]);
  expect(moved[25]).toBe(2); // TWO is tracked and now at position 2
  expect(cat.reorder!(sav, 0, 0)).toBe(null);
  expect(cat.reorder!(sav, 0, 3)).toBe(null);
  expect(cat.reorder!(sav, 3, 0)).toBe(null);
});

test("the reserved bytes 0 to 2 survive every battery edit", () => {
  const sav = battery(song("ONE", 60), song("TWO", 62));
  sav.set([0xaa, 0xbb, 0xcc], 0);
  for (const out of [cat.load(sav, 0), cat.delete(sav, 0), cat.reorder!(sav, 0, 1), cat.importSongs(sav, sav, [0])]) {
    expect(Array.from(out!.subarray(0, 3))).toEqual([0xaa, 0xbb, 0xcc]);
  }
});

test("the working name: the RAM name once booted and a song is there, else null", () => {
  const sav = battery(song("ONE", 60));
  expect(cat.workingName(sav, trackfixRam({ booted: false, name: "ABCD", note: 64 }))).toBe(null);
  expect(cat.workingName(sav, trackfixRam({ booted: true, name: "ABCD", note: 0 }))).toBe(null);
  expect(cat.workingName(sav, trackfixRam({ booted: true, name: "", note: 64 }))).toBe(null);
  expect(cat.workingName(sav, trackfixRam({ booted: true, name: "AB", note: 64 }))).toBe("AB");
  const garbage = trackfixRam({ booted: true, name: "ABCD", note: 64 });
  garbage[12] = 0x07;
  expect(cat.workingName(sav, garbage)).toBe(null);
  expect(cat.workingName(sav)).toBe(null);
  expect(cat.workingSongReady!(trackfixRam({ booted: true }))).toBe(true);
  expect(cat.workingSongReady!(trackfixRam())).toBe(false);
  expect(cat.workingSongReady!(undefined)).toBe(false);
  expect(cat.workingSongOutsideBattery).toBe(true);
});

test("readWorkingSong and the dirty questions", () => {
  const sav = battery(song("ONE", 60));
  expect(cat.readWorkingSong!(trackfixRam({ booted: false, name: "ONE", note: 60 }))).toBe(null);
  const clean = trackfixRam({ booted: true, edited: false, name: "ONE", note: 60 });
  const read = cat.readWorkingSong!(clean)!;
  expect(Array.from(read.block)).toEqual([60]);
  expect(read.name.length).toBe(8);
  expect(read.edited).toBe(false);
  expect(cat.workingSongDirty!(sav, clean)).toBe(false);
  // Edited and in no slot: unsaved work.
  const edited = trackfixRam({ booted: true, edited: true, name: "NEW", note: 61 });
  expect(cat.workingSongDirty!(sav, edited)).toBe(true);
  expect(cat.workingSongImageDirty!(sav, cat.readWorkingSong!(edited)!)).toBe(true);
  // Edited but its content is a saved song: nothing to lose.
  expect(cat.workingSongDirty!(sav, trackfixRam({ booted: true, edited: true, name: "ONE", note: 60 }))).toBe(false);
  // Edited with no song, not booted, or no RAM: nothing to lose.
  expect(cat.workingSongDirty!(sav, trackfixRam({ booted: true, edited: true, note: 0 }))).toBe(false);
  expect(cat.workingSongDirty!(sav, trackfixRam({ booted: false, edited: true, name: "NEW", note: 61 }))).toBe(false);
  expect(cat.workingSongDirty!(sav)).toBe(false);
  // A battery that is not this cart's holds nothing, so an edited song is unsaved.
  expect(cat.workingSongDirty!(new Uint8Array(4), edited)).toBe(true);
});

test("commitWorkingSong writes the tracked slot while it still holds the song, else the first free one", () => {
  const sav = battery(song("ONE", 60), song("TWO", 62));
  // An untracked song appends.
  const appended = cat.commitWorkingSong!(sav, imageOf("NEW", 70, true));
  expect(has(appended, { ok: true, index: 2, replaced: false })).toBe(true);
  if (appended.ok) {
    expect(cat.list(appended.sav).map((s) => s.name)).toEqual(["ONE", "TWO", "NEW"]);
    expect(appended.sav[25]).toBe(2);
  }
  // A tracked song, edited in note, overwrites its slot.
  const tracked = { ...imageOf("TWO", 99, true), slot: cat.trackSlot!(sav, 1)! };
  const over = cat.commitWorkingSong!(sav, tracked);
  expect(has(over, { ok: true, index: 1, replaced: true })).toBe(true);
  if (over.ok) expect(decodeSlots(over.sav)[1]).toEqual({ name: "TWO", note: 99 });
  // Renamed since: appended, as the other carts do, since overwriting has no undo.
  const renamed = { ...imageOf("TWOX", 99, true), slot: cat.trackSlot!(sav, 1)! };
  expect(has(cat.commitWorkingSong!(sav, renamed), { ok: true, index: 2, replaced: false })).toBe(true);
  // The slot changed under the tracker: appended.
  const stale = { ...imageOf("TWO", 99, true), slot: { index: 1, fingerprint: 1 } };
  expect(has(cat.commitWorkingSong!(sav, stale), { ok: true, index: 2, replaced: false })).toBe(true);
  // Full, a blank song, and a battery this cart does not read.
  const full = battery(song("A", 1), song("B", 2), song("C", 3), song("D", 4));
  expect(cat.commitWorkingSong!(full, imageOf("NEW", 70, true))).toEqual({ ok: false, reason: "full" });
  expect(cat.commitWorkingSong!(sav, imageOf("NONE", 0, true))).toEqual({ ok: false, reason: "format" });
  expect(cat.commitWorkingSong!(new Uint8Array(3), imageOf("NEW", 70, true))).toEqual({ ok: false, reason: "format" });
  // A blank battery takes the first song into slot 0.
  const first = cat.commitWorkingSong!(blankSav(), imageOf("FRST", 40, true));
  expect(has(first, { ok: true, index: 0 })).toBe(true);
});

test("the clean song's slot, trackSlot and the fingerprints", () => {
  const sav = battery(song("ONE", 60), song("TWO", 62));
  const one = cat.trackSlot!(sav, 0)!;
  expect(one.index).toBe(0);
  expect(cat.trackSlot!(sav, 3)).toBe(null);
  expect(cat.trackSlot!(sav, 1)!.fingerprint !== one.fingerprint).toBe(true);
  expect(cat.slotOfCleanSong!(sav, imageOf("TWO", 62, false))).toEqual(cat.trackSlot!(sav, 1));
  expect(cat.slotOfCleanSong!(sav, imageOf("TWO", 62, true))).toBe(null); // edited: no claim
  expect(cat.slotOfCleanSong!(sav, imageOf("NEW", 62, false))).toBe(null);
  expect(cat.slotOfCleanSong!(blankSav(), imageOf("TWO", 62, false))).toBe(null);
  const keep = { ...imageOf("TWO", 62, false), slot: cat.trackSlot!(sav, 1)! };
  expect(cat.slotOfCleanSong!(sav, keep)).toBe(keep.slot);
  expect(cat.fingerprintOf!(imageOf("A", 60, false))).toBe(cat.fingerprintOf!(imageOf("A", 60, true)));
  expect(cat.fingerprintOf!(imageOf("A", 60, false)) !== cat.fingerprintOf!(imageOf("A", 61, false))).toBe(true);
  expect(cat.fingerprintOf!(imageOf("A", 60, false)) !== cat.fingerprintOf!(imageOf("B", 60, false))).toBe(true);
});

test("slotImage is what liveLoad then readWorkingSong give", () => {
  const sav = battery(song("ONE", 60), song("TWO", 62));
  const ram = trackfixRam({ booted: true, edited: true, name: "OLD", note: 5 });
  const image = cat.slotImage!(sav, 1, ram)!;
  expect(cat.slotImage!(sav, 2, ram)).toBe(null);
  const writes = trackfixIntegration.liveLoad!(ROM, sav, 1, ram)!;
  expect(writes).toEqual(imageWrites(image));
  const landed = ram.slice();
  for (const w of writes) landed.set(w.bytes, w.offset);
  const read = cat.readWorkingSong!(landed)!;
  expect(read).toEqual(image);
  expect(read.edited).toBe(false);
  expect(landed[9]).toBe(1); // the latch is not touched
});

test("liveLoad and restoreWorkingSong are refused before the latch and write bytes 10 to 15 after it", () => {
  const sav = battery(song("ONE", 60));
  const before = trackfixRam({ booted: false });
  const after = trackfixRam({ booted: true });
  expect(trackfixIntegration.liveLoad!(ROM, sav, 0, before)).toBe(null);
  expect(trackfixIntegration.liveLoad!(ROM, sav, 0)).toBe(null);
  expect(trackfixIntegration.liveLoad!(ROM, sav, 4, after)).toBe(null);
  const load = trackfixIntegration.liveLoad!(ROM, sav, 0, after)!;
  expect(load).toEqual([{ offset: 10, bytes: Uint8Array.of(0, 0x4f, 0x4e, 0x45, 0x20, 60) }]);
  const carried = { ...imageOf("CARR", 71, true) };
  expect(trackfixIntegration.restoreWorkingSong!(ROM, carried, before)).toBe(null);
  expect(trackfixIntegration.restoreWorkingSong!(ROM, carried, undefined)).toBe(null);
  // The restore keeps the image's edited flag.
  expect(trackfixIntegration.restoreWorkingSong!(ROM, carried, after)).toEqual([
    { offset: 10, bytes: Uint8Array.of(1, 0x43, 0x41, 0x52, 0x52, 71) },
  ]);
  expect(trackfixIntegration.restoreWorkingSong!(ROM, imageOf("CARR", 71, false), after)![0].bytes[0]).toBe(0);
  expect(cat.workingSongSavedWrites!()).toEqual([{ offset: 10, bytes: Uint8Array.of(0) }]);
});

test("a working song round trips a project archive byte for byte", () => {
  for (const edited of [false, true]) {
    const image = { ...imageOf("ARCH", 66, edited), slot: cat.trackSlot!(battery(song("ARCH", 66)), 0)! };
    const back = decodeWorkingSong(encodeWorkingSong(image))!;
    expect(Array.from(back.block)).toEqual(Array.from(image.block));
    expect(Array.from(back.name)).toEqual(Array.from(image.name));
    expect(Array.from(back.echo)).toEqual(Array.from(image.echo));
    expect(back.edited).toBe(edited);
    expect(back.slot?.index).toBe(0);
    expect(Array.from(encodeWorkingSong(back))).toEqual(Array.from(encodeWorkingSong(image)));
  }
});

test("the directory signal moves with a slot or the tracked slot and not with bytes 0 to 2", () => {
  const sav = battery(song("ONE", 60), song("TWO", 62));
  const signal = cat.directorySignal!(sav);
  expect(cat.directorySignal!(writeSlot(sav, 1, song("TWO", 63))) !== signal).toBe(true);
  expect(cat.directorySignal!(writeSlot(sav, 3, song("NEW", 1))) !== signal).toBe(true);
  expect(cat.directorySignal!(withTracked(sav, 1)) !== signal).toBe(true);
  const reserved = sav.slice();
  reserved.set([9, 8, 7], 0);
  expect(cat.directorySignal!(reserved)).toBe(signal);
  const tail = sav.slice();
  tail[28] = 1;
  expect(cat.directorySignal!(tail)).toBe(signal);
});

test("a blank battery with bytes 0 to 2 set is still blank and valid", () => {
  const sav = blankSav();
  sav.set([1, 2, 3], 0);
  expect(cat.isValidSav(sav)).toBe(true);
  expect(cat.list(sav)).toEqual([]);
  expect(has(cat.commitWorkingSong!(sav, imageOf("FRST", 40, true)), { ok: true, index: 0 })).toBe(true);
});

test("the integration: the ROM name, the listing and the assets", () => {
  expect(trackfixIntegration.romName(ROM)).toBe("trakfix1");
  expect(trackfixIntegration.romName(trackfixRom("CARTFIX "))).toBe(null);
  expect(trackfixIntegration.isVersionSupported!(ROM)).toBe(true);
  expect(trackfixIntegration.isVersionSupported!(trackfixRom("TRAKFIX0"))).toBe(false);
  expect(trackfixIntegration.playback).toBe(undefined);
  expect(trackfixIntegration.markerRole).toBe("trackfix");
  const listing = trackfixIntegration.batteryListing!;
  expect(listing.describe(battery(song("ONE", 60)))).toEqual(["  [0] ONE  note 60"]);
  expect(listing.describe(new Uint8Array(4))).toBe(null);
  const assets = trackfixIntegration.assets;
  expect(assets.assetRole).toBe("trackfix-assets");
  expect(assets.baseSlots(ROM, "patch")).toEqual([{ slot: 0, name: "SQR" }, { slot: 1, name: "PLS" }]);
  expect(assets.baseSlots(trackfixRom("CARTFIX "), "patch")).toEqual([]);
  expect(assets.baseSlots(ROM, "other")).toEqual([]);
});

test("the sync node sends nothing while stopped and a note-on and note-off pair per beat at 120 bpm", () => {
  const rig = new NodeRig(trackfixSyncNode, {});
  expect(rig.run({ frames: 22050, playing: false, ppq: 0, tempo: 120 })).toEqual([]);
  const sent = rig.run({ frames: 22050, playing: true, ppq: 0, tempo: 120 });
  expect(sent.map((m) => ({ port: m.port, frame: m.frame, data: m.data }))).toEqual([
    { port: "bytes", frame: 0, data: [0x90, 60, 0x7f] },
    { port: "bytes", frame: 11025, data: [0x80, 60, 0] },
  ]);
  const next = rig.run({ frames: 22050, playing: true, ppq: 1, tempo: 120 });
  expect(next.map((m) => m.data[0])).toEqual([0x90, 0x80]);
  rig.set({ note: 72 });
  expect(rig.run({ frames: 22050, playing: true, ppq: 2, tempo: 120 })[0].data).toEqual([0x90, 72, 0x7f]);
  expect(rig.run({ frames: 22050, playing: false, ppq: 3, tempo: 120 })).toEqual([]);
});

test("the assets patcher counts the effective patches into byte 7 and skips an unreadable file", () => {
  const files = new Map([["/p/good.tfpatch", encodePatch("GOOD")], ["/p/bad.tfpatch", Uint8Array.of(1, 2, 3)]]);
  const host = { files: { readFile: (path: string) => files.get(path) ?? null } } as never;
  const apply = trackfixIntegration.assets.applyRoleConfig;
  expect(apply(ROM, undefined, host)).toBe(ROM); // nothing asked for: the base, untouched
  expect(apply(ROM, { overrides: [] }, host)).toBe(ROM);
  const add = apply(ROM, { overrides: [{ type: "patch", slot: 2, path: "/p/good.tfpatch" }] }, host);
  expect(add[7]).toBe(3);
  expect(add.length).toBe(16);
  expect(ROM[7]).toBe(0);
  expect(Array.from(add.subarray(0, 7))).toEqual(Array.from(ROM.subarray(0, 7)));
  expect(Array.from(add.subarray(8))).toEqual(Array.from(ROM.subarray(8)));
  const replace = apply(ROM, { overrides: [{ type: "patch", slot: 0, path: "/p/good.tfpatch" }] }, host);
  expect(replace[7]).toBe(2);
  const erase = apply(ROM, { overrides: [{ type: "patch", slot: 1, erase: true }] }, host);
  expect(erase[7]).toBe(1);
  const skipped: string[] = [];
  const onSkip = (ov: { slot: number }, why: string) => skipped.push(`${ov.slot}: ${why}`);
  const bad = apply(ROM, { overrides: [{ type: "patch", slot: 2, path: "/p/bad.tfpatch" }] }, host, onSkip);
  expect(bad[7]).toBe(2);
  expect(skipped).toEqual(["2: not a .tfpatch file"]);
  const missing = apply(ROM, { overrides: [{ type: "patch", slot: 3, path: "/p/none.tfpatch" }] }, host, onSkip);
  expect(missing[7]).toBe(2);
  expect(skipped[1]).toBe("3: the file cannot be read");
  expect(apply(trackfixRom("CARTFIX "), { overrides: [{ type: "patch", slot: 2 }] }, host)[7]).toBe(0);
});

test("the debug overlay reads the name from RAM once the cart has booted", () => {
  expect(overlayLine(trackfixRam({ booted: false, name: "ABCD", note: 64 }))).toBe("TRACKFIX --");
  expect(overlayLine(trackfixRam({ booted: true, name: "ABCD", note: 64 }))).toBe("TRACKFIX ABCD");
  expect(overlayLine(trackfixRam({ booted: true }))).toBe("TRACKFIX (unnamed)");
});

test("isBatteryBusy reads the busy byte, and isPlaybackDrift holds a groove-only change while the cart plays", () => {
  const sav = packSongs([{ name: "SONG", note: 60 }, { name: "SONG", note: 60, groove: true }]);
  expect(cat.isBatteryBusy!(sav)).toBe(false);
  expect(cat.isBatteryBusy!(withBusy(sav, true))).toBe(true);
  expect(cat.isBatteryBusy!(withBusy(blankSav(), true))).toBe(false); // no magic: no cart routine to wait on
  // The groove is part of a slot: two versions of a song that differ only in it are two slots, and a song tracks the
  // one it is.
  expect(decodeSlots(sav)[1]).toEqual({ name: "SONG", note: 60, groove: true });
  const v1 = cat.trackSlot!(sav, 0)!;
  const ram = (o: { note: number; name?: string; groove?: boolean; playing?: boolean }) =>
    trackfixRam({ booted: true, name: "SONG", ...o });
  const played = cat.readWorkingSong!(ram({ note: 60, groove: true, playing: true }))!;
  expect(played.playing).toBe(true);
  expect(played.block).toEqual(Uint8Array.of(60 | 0x80));
  expect(cat.slotOfCleanSong!(sav, played)!.index).toBe(1); // a plain match finds the other version
  expect(cat.isPlaybackDrift!(sav, v1, played)).toBe(true); // ...while drift keeps the one tracked
  const stopped = cat.readWorkingSong!(ram({ note: 60, groove: true }))!;
  expect(stopped.playing).toBe(undefined);
  expect(cat.isPlaybackDrift!(sav, v1, stopped)).toBe(false);
  expect(cat.isPlaybackDrift!(sav, v1, stopped, true)).toBe(true);
  const other = cat.readWorkingSong!(ram({ note: 61, playing: true }))!;
  expect(cat.isPlaybackDrift!(sav, v1, other)).toBe(false); // a new note is no drift
  const renamed = cat.readWorkingSong!(ram({ note: 60, name: "OTHR", playing: true }))!;
  expect(cat.isPlaybackDrift!(sav, v1, renamed)).toBe(false); // a different song is no drift
  // The tracked slot no longer holds what it held: no drift.
  expect(cat.isPlaybackDrift!(packSongs([{ name: "SONG", note: 60, groove: true }]), v1, played)).toBe(false);
  // The groove travels with a slot's image and with a song file.
  expect(cat.slotImage!(sav, 1)!.block).toEqual(Uint8Array.of(60 | 0x80));
  expect(decodeSongFile(encodeSongFile({ name: "SONG", note: 60, groove: true }))).toEqual({
    name: "SONG",
    note: 60,
    groove: true,
  });
  expect(decodeSongFile(encodeSongFile({ name: "SONG", note: 60 }))).toEqual({ name: "SONG", note: 60 });
  // A carry writes the groove back with the note.
  expect(imageWrites(played)[0].bytes[15 - 10]).toBe(60 | 0x80);
});
