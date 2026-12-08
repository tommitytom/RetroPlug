// The ROM rule grammar and matcher the SDK exports (a pack's romRules, docs/downloadable-packs-part5-design.md
// section 1): the same code the offers run, so a pack's own test can hold its rules to its detectors.
import { test, expect, parseRomRules, romRulesProblems, matchRules, memoryReader } from "retroplug-cli";

const rules = [{ platform: "nes", extensions: [".nes"], bytes: [{ at: 0, hex: "4e45531a" }] }];
const magic = new Uint8Array([0x4e, 0x45, 0x53, 0x1a]);

test("the grammar and the matcher answer through the SDK", async () => {
  const parsed = parseRomRules(rules, ["nes"]);
  expect(parsed.length).toBe(1);
  expect(romRulesProblems(rules, ["nes"])).toEqual([]);

  expect(await matchRules(parsed, "a.nes", memoryReader(magic))).toEqual([0]);
  expect(await matchRules(parsed, "a.gba", memoryReader(magic))).toEqual([]);
  expect(await matchRules(parsed, "a.nes", memoryReader(new Uint8Array([1, 2, 3, 4])))).toEqual([]);

  expect(romRulesProblems([{ extensions: [] }], []).length > 0).toBe(true);
  expect(romRulesProblems(rules, ["gba"]).length > 0).toBe(true);
});
