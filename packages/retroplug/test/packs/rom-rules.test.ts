// The ROM rule grammar, held to tools/fixtures/rom-rules/cases.json, which the index repo's copy is held to as well.
// The case file is imported at bundle time (the pure runner's __RESOURCES_DIR__ is absent in CI).
import { test, expect } from "@retroplug/testing";
import cases from "../../../../tools/fixtures/rom-rules/cases.json";
import { parseRomRules, romExtension, romRulesProblems } from "../../src/packs/resolve/romRules";

const platforms = cases.platforms;
const good = cases.good as unknown[];

test("every good rule has no problem and is kept", () => {
  expect(romRulesProblems(good, platforms)).toEqual([]);
  expect(parseRomRules(good, platforms)).toEqual(good);
});

test("every bad rule has exactly its problem and is dropped", () => {
  expect(cases.bad.length).toBeGreaterThan(10);
  for (const c of cases.bad) {
    expect(romRulesProblems([c.rule], platforms), c.problem).toEqual([c.problem]);
    expect(parseRomRules([c.rule], platforms), c.problem).toEqual([]);
  }
});

test("a bad rule among good ones is dropped and the order kept", () => {
  const list = [...good.slice(0, 2), cases.bad[1].rule, ...good.slice(2)];
  expect(parseRomRules(list, platforms)).toEqual(good);
});

test("more than 32 rules is a problem and the first 32 are kept", () => {
  const list = Array.from({ length: 33 }, () => good[0]);
  expect(romRulesProblems(list, platforms)).toEqual(["romRules: must hold at most 32 rules"]);
  expect(parseRomRules(list, platforms).length).toBe(32);
});

test("a non-array is one problem and no rules", () => {
  expect(romRulesProblems("x", [])).toEqual(["romRules: must be an array"]);
  expect(parseRomRules("x", [])).toEqual([]);
  expect(parseRomRules(undefined, [])).toEqual([]);
});

test("a kept rule is a fresh object of the known keys", () => {
  const kept = parseRomRules(good, platforms);
  const [a, b, , d] = [kept[0], kept[1], 0, kept[3]];
  const [ga, gb, , gd] = [good[0], good[1], 0, good[3]] as any[];
  expect(a === ga).toBe(false);
  expect(a.extensions === ga.extensions).toBe(false);
  expect(a.bytes![0] === ga.bytes[0]).toBe(false);
  expect(b.find!.within === gb.find.within).toBe(false);
  expect(d.find!.within === gd.find.within).toBe(false);
});

test("romExtension is lowercase with the dot, and a dotfile has none", () => {
  expect(romExtension("a/b/Game.NES")).toBe(".nes");
  expect(romExtension("a.b/noext")).toBe("");
  expect(romExtension("C:\\x\\y.Gb")).toBe(".gb");
  expect(romExtension("dir/.nes")).toBe("");
});
