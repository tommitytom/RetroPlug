// The pack ROMs grammar, held to tools/fixtures/pack-roms/cases.json, which the index repo's copy is held to as well.
// The case file is imported at bundle time (the pure runner's __RESOURCES_DIR__ is absent in CI).
import { test, expect } from "@retroplug/testing";
import cases from "../../../../tools/fixtures/pack-roms/cases.json";
import {
  PACK_ROM_LIMITS, packRomFileProblems, packRomsProblems, parsePackRoms, parseRomLicences, romLicencesOf,
  romLicencesProblems,
} from "../../src/packs/packRoms";

const good = cases.good as unknown[];
const KEYS = ["file", "name", "license", "licenseFile"];

function known(rom: unknown): unknown {
  const o = rom as Record<string, unknown>;
  return Object.fromEntries(KEYS.filter((k) => k in o).map((k) => [k, o[k]]));
}

test("every good list has no problem and is kept whole", () => {
  expect(good.length).toBeGreaterThanOrEqual(4);
  expect(packRomsProblems(good)).toEqual([]);
  expect(parsePackRoms(good)).toEqual(good);
});

test("every bad case has exactly its problem and is dropped, or kept without the unknown key", () => {
  expect(cases.bad.length).toBeGreaterThanOrEqual(16);
  for (const c of cases.bad) {
    expect(packRomsProblems([c.rom]), c.problem).toEqual([c.problem]);
    expect(parsePackRoms([c.rom]), c.problem).toEqual(c.kept ? [known(c.rom)] : []);
  }
});

test("a bad entry among good ones is dropped and the order kept", () => {
  const list = [...good.slice(0, 2), cases.bad[3].rom, ...good.slice(2)];
  expect(parsePackRoms(list)).toEqual(good);
});

test("a ROM beside a licence file of the same name in another case is a clash", () => {
  const list = [
    { file: "roms/license", name: "A", license: "MIT", licenseFile: "roms/x" },
    { file: "roms/b.nes", name: "B", license: "MIT", licenseFile: "roms/LICENSE" },
  ];
  expect(packRomsProblems(list)).toEqual([
    "roms[0].file: roms/license clashes with roms[1]'s licence file roms/LICENSE",
  ]);
});

test("entries sharing one licence file are fine", () => {
  expect(packRomsProblems([good[0], { ...(good[0] as object), file: "roms/other.nes" }])).toEqual([]);
});

test("more than 32 entries is the one list problem and 32 are kept", () => {
  const list = Array.from({ length: 33 }, (_, i) => ({ ...(good[0] as object), file: `roms/r${i}.nes` }));
  expect(packRomsProblems(list)).toEqual(["roms: must hold at most 32 ROMs"]);
  expect(parsePackRoms(list).length).toBe(PACK_ROM_LIMITS.roms);
  expect(packRomsProblems(list.slice(0, 32))).toEqual([]);
});

test("a non-array is one problem and no ROMs", () => {
  expect(packRomsProblems("x")).toEqual(["roms: must be an array"]);
  expect(parsePackRoms("x")).toEqual([]);
  expect(parsePackRoms(undefined)).toEqual([]);
});

test("a duplicate file is a problem and the first entry is kept", () => {
  const a = { file: "roms/a.nes", name: "first", license: "MIT", licenseFile: "roms/LICENSE" };
  const b = { file: "roms/A.nes", name: "second", license: "MIT", licenseFile: "roms/LICENSE" };
  expect(packRomsProblems([a, b])).toEqual(["roms[1].file: roms/A.nes is listed twice"]);
  expect(parsePackRoms([a, b])).toEqual([a]);
});

test("a kept entry is a fresh object of the four keys", () => {
  const kept = parsePackRoms(good);
  expect(kept[0] === good[0]).toBe(false);
  expect(Object.keys(kept[0])).toEqual(KEYS);
});

test("packRomFileProblems gives each file reason and nothing for 1 and 4194304 bytes", () => {
  const roms = parsePackRoms(good).slice(0, 1);
  const sized = (n: number | undefined) => (p: string) => (p === roms[0].file ? n : 1);
  expect(packRomFileProblems(roms, sized(1))).toEqual([]);
  expect(packRomFileProblems(roms, sized(4194304))).toEqual([]);
  expect(packRomFileProblems(roms, sized(undefined))).toEqual(["roms[0].file: roms/a.nes is not in the pack"]);
  expect(packRomFileProblems(roms, sized(0))).toEqual(["roms[0].file: roms/a.nes is empty"]);
  expect(packRomFileProblems(roms, sized(4194305))).toEqual([
    "roms[0].file: roms/a.nes is 4194305 bytes, over the limit of 4194304",
  ]);
  expect(packRomFileProblems(roms, (p) => (p === "roms/LICENSE" ? undefined : 5))).toEqual([
    "roms[0].licenseFile: roms/LICENSE is not in the pack",
  ]);
});

test("romLicencesOf projects the name and the licence", () => {
  expect(romLicencesOf(parsePackRoms(good))).toEqual(
    (good as { name: string; license: string }[]).map((r) => ({ name: r.name, license: r.license })),
  );
});

test("the projection's good cases have no problem and its bad cases exactly theirs", () => {
  expect(romLicencesProblems(cases.licencesGood)).toEqual([]);
  expect(parseRomLicences(cases.licencesGood)).toEqual(cases.licencesGood);
  expect(cases.licencesBad.length).toBeGreaterThanOrEqual(6);
  for (const c of cases.licencesBad) {
    expect(romLicencesProblems([c.entry]), c.problem).toEqual([c.problem]);
    const kept = parseRomLicences([c.entry]);
    expect(kept.length, c.problem).toBe(c.kept ? 1 : 0);
    if (c.kept) expect(kept[0]).toEqual({ name: "A", license: "MIT" });
  }
  expect(romLicencesProblems("x")).toEqual(["roms: must be an array"]);
  expect(parseRomLicences("x")).toEqual([]);
  expect(romLicencesProblems(Array.from({ length: 33 }, () => cases.licencesGood[0]))).toEqual([
    "roms: must hold at most 32 ROMs",
  ]);
});
