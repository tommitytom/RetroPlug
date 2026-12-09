// trackfix's byte formats (packages/native/test/packs/console-fixture/tracker/ts/format.ts): the codec the fixture
// tracker cart, its tools and the shell's tests share. What it proves: every encoder round-trips, a battery written
// slot by slot reads back, a blank cart and a bad magic are told apart, names of 1 to 4 characters survive, and a ROM
// of the wrong length is not a trackfix ROM.
import { test, expect } from "@retroplug/testing";
import "../_trackfix";
import {
  IMAGE_NAME_LEN,
  TF_SAV,
  blankSav,
  decodePatch,
  decodeSlots,
  decodeSongFile,
  decodeWave,
  encodePatch,
  encodeSlot,
  encodeSongFile,
  encodeWave,
  imageOf,
  imageWrites,
  isBlankSav,
  isTrackfixRom,
  isValidSav,
  nameBytes,
  nameOf,
  packSongs,
  ramOf,
  songsOf,
  trackedSlot,
  trackfixRom,
  withTracked,
  writeSlot,
} from "../../../native/test/packs/console-fixture/tracker/ts/format";

test("a trackfix ROM is 16 bytes: the header, version 1, the tracker flag and a TRAKFIX title", () => {
  const rom = trackfixRom("TRAKFIX1");
  expect(rom.length).toBe(16);
  expect(Array.from(rom)).toEqual([
    0x52, 0x50, 0x46, 0x58, 0x1a, 1, 3, 0, 0x54, 0x52, 0x41, 0x4b, 0x46, 0x49, 0x58, 0x31,
  ]);
  expect(isTrackfixRom(rom)).toBe(true);
  expect(isTrackfixRom(trackfixRom("TRAKFIX2", 2))).toBe(true);
  expect(isTrackfixRom(trackfixRom("TRAKFIX1", 1))).toBe(false); // no tracker flag
  expect(isTrackfixRom(trackfixRom("CARTFIX "))).toBe(false); // another fixture cart
  expect(isTrackfixRom(rom.subarray(0, 14))).toBe(false);
  expect(isTrackfixRom(Uint8Array.from([...rom, 0]))).toBe(false);
  const wrongVersion = rom.slice();
  wrongVersion[5] = 2;
  expect(isTrackfixRom(wrongVersion)).toBe(false);
});

test("names are 4 printable ASCII characters, space padded, and read back trimmed", () => {
  for (const name of ["", "A", "AB", "ABC", "ABCD"]) {
    const bytes = nameBytes(name);
    expect(bytes.length).toBe(4);
    expect(nameOf(bytes)).toBe(name);
  }
  expect(nameBytes("ABCDEF").length).toBe(4);
  expect(nameOf(nameBytes("ABCDEF"))).toBe("ABCD");
  expect(Array.from(nameBytes("a\u0001é"))).toEqual([0x61, 0x20, 0x20, 0x20]); // control and non-ASCII become spaces
  expect(nameOf(Uint8Array.from([0x41, 0, 0x42, 0x20]))).toBe("A"); // a NUL ends the name
});

test("a slot, a song file and a patch file round trip", () => {
  expect(Array.from(encodeSlot({ name: "AB", note: 64 }))).toEqual([0x41, 0x42, 0x20, 0x20, 64]);
  const song = decodeSongFile(encodeSongFile({ name: "SONG", note: 70 }));
  expect(song).toEqual({ name: "SONG", note: 70 });
  expect(encodeSongFile({ name: "X", note: 1 }).length).toBe(9);
  expect(decodeSongFile(Uint8Array.of(1, 2, 3))).toBe(null);
  expect(decodeSongFile(encodeSongFile({ name: "X", note: 0 }))).toBe(null); // an empty slot is no song
  const patch = encodePatch("LEAD");
  expect(patch.length).toBe(8);
  expect(decodePatch(patch)).toEqual({ name: "LEAD" });
  expect(decodePatch(encodePatch("A"))).toEqual({ name: "A" });
  expect(decodePatch(patch.subarray(0, 7))).toBe(null);
  expect(decodePatch(encodeSongFile({ name: "A", note: 1 }))).toBe(null);
  // A wave file has its own magic: a patch is not a wave and a wave is not a patch.
  const wave = encodeWave("SINE");
  expect(wave.length).toBe(8);
  expect(Array.from(wave.subarray(0, 4))).toEqual([0x54, 0x46, 0x57, 0x56]); // "TFWV"
  expect(decodeWave(wave)).toEqual({ name: "SINE" });
  expect(decodeWave(wave.subarray(0, 7))).toBe(null);
  expect(decodeWave(patch)).toBe(null);
  expect(decodePatch(wave)).toBe(null);
});

test("a battery written slot by slot reads back, and the tracked slot rides byte 25", () => {
  let sav = blankSav();
  expect(sav.length).toBe(TF_SAV.LEN);
  sav = writeSlot(sav, 0, { name: "ONE", note: 60 });
  sav = writeSlot(sav, 2, { name: "TWO", note: 62 });
  expect(Array.from(sav.subarray(3, 5))).toEqual([0x54, 0x46]);
  expect(decodeSlots(sav)).toEqual([{ name: "ONE", note: 60 }, null, { name: "TWO", note: 62 }, null]);
  expect(songsOf(sav)).toEqual([{ name: "ONE", note: 60 }, { name: "TWO", note: 62 }]);
  expect(trackedSlot(sav)).toBe(null);
  const tracked = withTracked(sav, 2);
  expect(tracked[25]).toBe(2);
  expect(trackedSlot(tracked)).toBe(2);
  expect(trackedSlot(withTracked(tracked, null))).toBe(null);
  expect(decodeSlots(writeSlot(sav, 0, null))[0]).toBe(null);
  expect(isValidSav(sav)).toBe(true);
});

test("packSongs packs from slot 0, keeps the reserved bytes of its base and drops what a base's slots held", () => {
  const base = writeSlot(blankSav(), 3, { name: "OLD", note: 9 });
  base.set([1, 2, 3], 0);
  const out = packSongs([{ name: "NEW", note: 5 }], 0, base);
  expect(Array.from(out.subarray(0, 3))).toEqual([1, 2, 3]);
  expect(songsOf(out)).toEqual([{ name: "NEW", note: 5 }]);
  expect(trackedSlot(out)).toBe(0);
  expect(packSongs(Array.from({ length: 6 }, (_, i) => ({ name: `S${i}`, note: i + 1 }))).length).toBe(32);
  expect(songsOf(packSongs(Array.from({ length: 6 }, (_, i) => ({ name: `S${i}`, note: i + 1 })))).length).toBe(4);
});

test("blank is bytes 3 to 31 zero, whatever bytes 0 to 2 hold; a bad magic or length is not valid", () => {
  expect(isBlankSav(blankSav())).toBe(true);
  expect(isValidSav(blankSav())).toBe(true);
  const reserved = blankSav();
  reserved.set([0xff, 0xaa, 0x55], 0);
  expect(isBlankSav(reserved)).toBe(true);
  expect(isValidSav(reserved)).toBe(true);
  const junk = blankSav();
  junk[10] = 1; // content with no magic
  expect(isBlankSav(junk)).toBe(false);
  expect(isValidSav(junk)).toBe(false);
  expect(decodeSlots(junk).every((s) => s === null)).toBe(true);
  const badMagic = writeSlot(blankSav(), 0, { name: "A", note: 1 });
  badMagic[3] = 0x58;
  expect(isValidSav(badMagic)).toBe(false);
  expect(isValidSav(new Uint8Array(31))).toBe(false);
  expect(isValidSav(new Uint8Array(33))).toBe(false);
  expect(isValidSav(new Uint8Array(0))).toBe(false);
});

test("a working-song image is a 1-byte block, a name padded to 8 and an 8-byte echo, and writes bytes 10 to 15", () => {
  const image = imageOf("ABC", 66, true);
  expect(Array.from(image.block)).toEqual([66]);
  expect(image.name.length).toBe(IMAGE_NAME_LEN);
  expect(nameOf(image.name)).toBe("ABC");
  expect(Array.from(image.name.subarray(3))).toEqual([0x20, 0x20, 0x20, 0x20, 0x20]);
  expect(Array.from(image.echo)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  expect(image.edited).toBe(true);
  expect(imageWrites(image)).toEqual([{ offset: 10, bytes: Uint8Array.of(1, 0x41, 0x42, 0x43, 0x20, 66) }]);
  expect(imageWrites(imageOf("", 1, false))[0].bytes[0]).toBe(0);
  // From RAM bytes verbatim: the name's first 4 bytes, the rest spaces.
  expect(imageOf(Uint8Array.of(0, 0, 0, 0), 3, false).name.length).toBe(8);
});

test("ramOf builds the 16-byte fixture RAM", () => {
  const ram = ramOf({ booted: true, edited: true, name: "HI", note: 64 });
  expect(ram.length).toBe(16);
  expect(ram[9]).toBe(1);
  expect(ram[10]).toBe(1);
  expect(nameOf(ram.subarray(11, 15))).toBe("HI");
  expect(ram[15]).toBe(64);
  expect(ramOf()[9]).toBe(0);
});
