// Matching a file against ROM rules, over memory and over a real file.
import { test, expect } from "@retroplug/testing";
import { cachingReader, matchRules, memoryReader, type RomReader } from "../../src/packs/resolve/matchRom";
import { fileRangeReader } from "../../src/packs/resolve/fileReader";
import type { RomRule } from "../../src/packs/resolve/romRules";
import { scratchDir } from "./indexFixture";

declare const tjs: { writeFile(path: string, data: Uint8Array): Promise<void> };

const nesRule: RomRule = { platform: "nes", extensions: [".nes"], bytes: [{ at: 0, hex: "4e45531a" }] };

function ines(size: number): Uint8Array {
  const b = new Uint8Array(size);
  b.set([0x4e, 0x45, 0x53, 0x1a]);
  return b;
}

function withText(size: number, at: number, text: string): Uint8Array {
  const b = new Uint8Array(size);
  for (let i = 0; i < text.length; i++) b[at + i] = text.charCodeAt(i);
  return b;
}

function counting(inner: RomReader): { reader: RomReader; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    reader: { read(o, l) { calls.push(o + ":" + l); return inner.read(o, l); } },
  };
}

test("a bytes rule matches on the extension (any case) and the head", async () => {
  expect(await matchRules([nesRule], "Game.NES", memoryReader(ines(40960)))).toEqual([0]);
  expect(await matchRules([nesRule], "game.sfc", memoryReader(ines(40960)))).toEqual([]);
  const bad = ines(40960);
  bad[3] = 0;
  expect(await matchRules([nesRule], "game.nes", memoryReader(bad))).toEqual([]);
});

test("a find rule matches inside its window only", async () => {
  const far: RomRule = { extensions: [".nes"], find: { text: "RISA V", within: [16, 1048592] } };
  expect(await matchRules([far], "x.nes", memoryReader(withText(600 * 1024, 300000, "RISA V")))).toEqual([0]);
  const near: RomRule = { extensions: [".nes"], find: { text: "RISA V", within: [32, 64] } };
  expect(await matchRules([near], "x.nes", memoryReader(withText(4096, 20, "RISA V")))).toEqual([]);
  expect(await matchRules([near], "x.nes", memoryReader(withText(4096, 62, "RISA V")))).toEqual([]);
  expect(await matchRules([near], "x.nes", memoryReader(withText(4096, 58, "RISA V")))).toEqual([0]);
  const hex: RomRule = { extensions: [".nes"], find: { hex: "524953", within: [32, 64] } };
  expect(await matchRules([hex], "x.nes", memoryReader(withText(4096, 40, "RIS")))).toEqual([0]);
});

test("a file shorter than a bytes test does not match and does not throw", async () => {
  const rule: RomRule = { extensions: [".nes"], bytes: [{ at: 100, hex: "ff" }] };
  expect(await matchRules([rule], "x.nes", memoryReader(new Uint8Array(50)))).toEqual([]);
  expect(await matchRules([rule], "x.nes", memoryReader(new Uint8Array(0)))).toEqual([]);
});

test("an extension-only rule matches any content", async () => {
  const rule: RomRule = { extensions: [".rpfix"] };
  expect(await matchRules([rule], "a.rpfix", memoryReader(new Uint8Array(3)))).toEqual([0]);
});

test("the head is read once and each distinct window once", async () => {
  const rules: RomRule[] = [
    nesRule,
    { extensions: [".nes"], bytes: [{ at: 1, hex: "45" }] },
    { extensions: [".nes"], find: { text: "AB", within: [100, 200] } },
    { extensions: [".nes"], find: { text: "CD", within: [100, 200] } },
    { extensions: [".nes"], find: { text: "EF", within: [100, 300] } },
  ];
  const { reader, calls } = counting(memoryReader(ines(100000)));
  expect(await matchRules(rules, "a.nes", reader)).toEqual([0, 1]);
  expect(calls).toEqual(["0:65536", "100:100", "100:200"]);
});

test("matchRules answers the matching indexes in order", async () => {
  const rules: RomRule[] = [{ extensions: [".sfc"] }, nesRule, { extensions: [".nes"] }];
  expect(await matchRules(rules, "a.nes", memoryReader(ines(100)))).toEqual([1, 2]);
});

test("two matchRules calls through one cachingReader read the head once", async () => {
  const { reader, calls } = counting(memoryReader(ines(100000)));
  const shared = cachingReader(reader);
  expect(await matchRules([nesRule], "a.nes", shared)).toEqual([0]);
  expect(await matchRules([nesRule], "a.nes", shared)).toEqual([0]);
  expect(calls).toEqual(["0:65536"]);
});

test("a rule outside the limits is skipped without a read", async () => {
  const rules: RomRule[] = [
    { extensions: [".nes"], bytes: [{ at: 65535, hex: "0000" }] },
    { extensions: [".nes"], find: { text: "A", within: [0, 2097152] } },
    { extensions: [".nes"], find: { text: "A", within: [67108864, 67108865] } },
    { extensions: [".nes"], find: { text: "A", within: [5, 5] } },
  ];
  const { reader, calls } = counting(memoryReader(new Uint8Array(100000)));
  expect(await matchRules(rules, "a.nes", reader)).toEqual([]);
  expect(calls).toEqual([]);
});

test("a window past the end and a bytes test over the end do not match or throw", async () => {
  const past: RomRule = { extensions: [".nes"], find: { text: "A", within: [1000, 2000] } };
  expect(await matchRules([past], "a.nes", memoryReader(new Uint8Array(50)))).toEqual([]);
  const over: RomRule = { extensions: [".nes"], bytes: [{ at: 49, hex: "0000" }] };
  expect(await matchRules([over], "a.nes", memoryReader(new Uint8Array(50)))).toEqual([]);
});

test("two reads started together share one open", async () => {
  const dir = await scratchDir("match-rom");
  const bytes = new Uint8Array(4096);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 13) & 0xff;
  await tjs.writeFile(`${dir}/two.bin`, bytes);
  const reader = fileRangeReader(`${dir}/two.bin`);
  try {
    const [a, b] = await Promise.all([reader.read(0, 8), reader.read(100, 8)]);
    expect(Array.from(a)).toEqual(Array.from(bytes.subarray(0, 8)));
    expect(Array.from(b)).toEqual(Array.from(bytes.subarray(100, 108)));
  } finally {
    await reader.close();
  }
  await reader.close();
});

test("fileRangeReader reads a range, is short past the end, and names a missing file", async () => {
  const dir = await scratchDir("match-rom");
  const bytes = new Uint8Array(100 * 1024);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 7) & 0xff;
  await tjs.writeFile(`${dir}/big.bin`, bytes);
  const reader = fileRangeReader(`${dir}/big.bin`);
  try {
    expect(Array.from(await reader.read(90000, 16))).toEqual(Array.from(bytes.subarray(90000, 90016)));
    expect((await reader.read(bytes.length - 10, 100)).length).toBe(10);
    expect((await reader.read(bytes.length + 5, 10)).length).toBe(0);
  } finally {
    await reader.close();
  }
  const missing = fileRangeReader(`${dir}/nope.bin`);
  let message = "";
  try {
    await missing.read(0, 4);
  } catch (e) {
    message = (e as Error).message;
  } finally {
    await missing.close();
  }
  expect(message.startsWith(`could not read ${dir}/nope.bin: `)).toBe(true);
});
