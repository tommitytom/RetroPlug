// detectPlatform - classify a ROM by magic bytes, over the same magic the console packages'
// ROM gates check (the fixture console's RPFX magic and
// packages/sameboy/native/src/system/sameboy/RomFormat.hpp). The priority is this sniffer's own, a native gate
// reading its own console's magic alone, and short/empty buffers are unknown via the length guards. The magic and
// logo byte-arrays here are transcribed independently from the C++ so a wrong copy in the implementation is caught.
//
// No registered console classifies by extension alone: a file carrying no magic is unknown whatever it is called.
// The precedence tests at the bottom are the ones that matter - an extension must never beat real content.
import { test, expect } from "@retroplug/testing";
import "../_trackfix";
import { detectPlatform } from "../../src/platform";

// The fixture console's magic "RPFX" 0x1A at offset 0.
const TONE_MAGIC = [0x52, 0x50, 0x46, 0x58, 0x1a]; // "RPFX" 0x1A

// Game Boy Nintendo logo (48 bytes) at offset 0x104.
const GB_LOGO = [
  0xce, 0xed, 0x66, 0x66, 0xcc, 0x0d, 0x00, 0x0b, 0x03, 0x73, 0x00, 0x83, 0x00, 0x0c, 0x00, 0x0d,
  0x00, 0x08, 0x11, 0x1f, 0x88, 0x89, 0x00, 0x0e, 0xdc, 0xcc, 0x6e, 0xe6, 0xdd, 0xdd, 0xd9, 0x99,
  0xbb, 0xbb, 0x67, 0x63, 0x6e, 0x0e, 0xec, 0xcc, 0xdd, 0xdc, 0x99, 0x9f, 0xbb, 0xb9, 0x33, 0x3e,
];

// A zero-filled buffer of `len` with `bytes` written at `at`.
function buf(len: number, at: number, bytes: number[]): Uint8Array {
  const b = new Uint8Array(len);
  b.set(bytes, at);
  return b;
}

test("fixture: the RPFX magic at offset 0", () => {
  expect(detectPlatform(buf(16, 0, TONE_MAGIC))).toBe("fixture");
  expect(detectPlatform(new Uint8Array(TONE_MAGIC))).toBe("fixture"); // exactly 5 bytes
});

test("gb: Game Boy logo at 0x104 (DMG + CGB carts share it)", () => {
  expect(detectPlatform(buf(0x8000, 0x104, GB_LOGO))).toBe("gb");
  expect(detectPlatform(buf(0x104 + 48, 0x104, GB_LOGO))).toBe("gb"); // exactly to the guard
});

test("unknown: no recognizable magic", () => {
  expect(detectPlatform(new Uint8Array(0x8000))).toBe("unknown"); // all zero
  expect(detectPlatform(new Uint8Array([1, 2, 3, 4, 5, 6]))).toBe("unknown");
  // No registered console classifies by extension alone, so a headerless file is unknown whatever it is called.
  expect(detectPlatform(new Uint8Array(0x8000), ".gb")).toBe("unknown");
  expect(detectPlatform(new Uint8Array(0x8000), ".rpfix")).toBe("unknown");
  expect(detectPlatform(new Uint8Array(0x8000))).toBe("unknown");
});

test("unknown: short / empty buffers fall through the length guards", () => {
  expect(detectPlatform(new Uint8Array(0))).toBe("unknown");
  expect(detectPlatform(new Uint8Array(TONE_MAGIC.slice(0, 4)))).toBe("unknown"); // 4 bytes, not the whole magic
  expect(detectPlatform(buf(0x104 + 47, 0x104, GB_LOGO.slice(0, 47)))).toBe("unknown"); // one byte short of the GB guard
});

test("precedence: real content always beats the extension", () => {
  // The whole point of the extension tiers is that they are LAST. A mislabelled file still classifies
  // by what it actually is - otherwise a file renamed to the wrong extension would be handed to the wrong core.
  expect(detectPlatform(buf(0x8000, 0x104, GB_LOGO), ".rpfix")).toBe("gb");
  expect(detectPlatform(buf(16, 0, TONE_MAGIC), ".gb")).toBe("fixture");
});
