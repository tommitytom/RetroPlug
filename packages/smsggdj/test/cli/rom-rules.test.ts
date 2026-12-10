// The cart rule pack.json publishes (RetroPlug's docs/downloadable-packs-part5-design.md section 1) agrees with this
// pack's detector (ts/smsSync.ts's isSmsggdjRom, served as pack:smsggdj/app): a ROM the index offers smsggdj for is one
// the pack's provider gives its sync role once installed. Both look for the ASCII marker anywhere in the first 0x8000
// bytes, which is why the rule is a `find` and not a `bytes` test: the .sms build carries it at 0x3640, the .gg at
// 0x6b56. The platform is the one difference: the rule keys on the extension, the provider on the platform Mesen's
// detector gives the file, and for .sms and .gg those agree (Mesen's own rom-rules test holds its extension-only
// platforms).
import { test, expect, bootSession, parseRomRules, romRulesProblems, matchRules, memoryReader } from "retroplug-cli";
import { app, packFile, romBytes } from "./rig.js";

const s = bootSession();
const pack = packFile(s, "pack.json");
const rules = parseRomRules(pack.romRules, pack.provides.platforms);
const { SMSGGDJ_MARKER, MARKER_SEARCH_LEN, isSmsggdjRom } = await app();

/** A zeroed image of `len` bytes with `text` at `at` (cut short where it runs past the end). */
function marked(at: number, text: string = SMSGGDJ_MARKER, len = 0x20000): Uint8Array {
  const b = new Uint8Array(len);
  for (let i = 0; i < text.length && at + i < len; i++) b[at + i] = text.charCodeAt(i);
  return b;
}

async function agree(bytes: Uint8Array, name: string, claimed: boolean) {
  expect(isSmsggdjRom(bytes), `${name}: the detector`).toBe(claimed);
  expect(await matchRules(rules, name, memoryReader(bytes)), `${name}: the rule`).toEqual(claimed ? [0] : []);
}

test("pack.json's cart rule is well formed, and finds the detector's marker as far in as the detector reads", () => {
  expect(romRulesProblems(pack.romRules, pack.provides.platforms)).toEqual([]);
  expect(rules.length).toBe(1);
  expect(rules[0].platform).toBe(undefined); // a cart rule
  expect(rules[0].extensions).toEqual([".sms", ".gg"]);
  expect(rules[0].find).toEqual({ text: SMSGGDJ_MARKER, within: [0, MARKER_SEARCH_LEN] });
  expect(pack.requires.platforms).toEqual(["sms", "gg"]);
});

for (const name of ["smsggdj_v0_45.sms", "smsggdj_v0_45.gg"]) {
  test(`the rule and the detector agree on ${name}`, async () => {
    await agree(romBytes(s, name), name, true);
  });
}

test("they agree at the window's edges: the first byte, 0x3640, the last full fit, one byte past it", async () => {
  await agree(marked(0), "first.sms", true);
  await agree(marked(0x3640), "v045.sms", true);
  await agree(marked(MARKER_SEARCH_LEN - SMSGGDJ_MARKER.length), "last.gg", true);
  await agree(marked(MARKER_SEARCH_LEN - SMSGGDJ_MARKER.length + 1), "straddle.sms", false);
  await agree(marked(MARKER_SEARCH_LEN), "past.sms", false);
});

test("they agree on a near miss and a plain image, and another extension is the rule's refusal alone", async () => {
  await agree(marked(0x1000, "SMS\0GDJ"), "near.sms", false);
  await agree(new Uint8Array(0x8000), "plain.gg", false);
  expect(isSmsggdjRom(marked(0x3640))).toBe(true);
  expect(await matchRules(rules, "marked.bin", memoryReader(marked(0x3640)))).toEqual([]);
});
