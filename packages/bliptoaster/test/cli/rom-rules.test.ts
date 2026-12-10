// The cart rule pack.json publishes (RetroPlug's docs/downloadable-packs-part5-design.md section 1) agrees with this
// pack's detector (ts/romDetect.ts, served as pack:bliptoaster/app): a ROM the index offers BlipToaster for is one the
// pack claims once installed. The rule reads the marker at 0x10, where every build's SIG block sits (it is first in
// PRG); the detector scans the first 0x150 bytes, so a marker elsewhere is the one case the two read differently.
import { test, expect, bootSession, parseRomRules, romRulesProblems, matchRules, memoryReader } from "retroplug-cli";
import { app, packFile, romBytes } from "./rig.js";
import { blipToasterRom, blipToasterMultiKitRom, loadableNesRom } from "./fixtures.js";

const s = bootSession();
const pack = packFile(s, "pack.json");
const rules = parseRomRules(pack.romRules, pack.provides.platforms);
const hex = (text: string): string => [...text].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");

async function agree(bytes: Uint8Array, name: string, claimed: boolean) {
  const { isBlipToasterRomHeader } = await app();
  expect(isBlipToasterRomHeader(bytes.subarray(0, 0x150))).toBe(claimed);
  expect(await matchRules(rules, name, memoryReader(bytes))).toEqual(claimed ? [0] : []);
}

test("pack.json's cart rule is well formed, and names the marker the detector reads", async () => {
  const { BLIPTOASTER_MARKER } = await app();
  expect(romRulesProblems(pack.romRules, pack.provides.platforms)).toEqual([]);
  expect(rules.length).toBe(1);
  expect(rules[0].platform).toBe(undefined); // a cart rule
  expect(rules[0].extensions).toEqual([".nes"]);
  expect(rules[0].bytes).toEqual([{ at: 16, hex: hex(BLIPTOASTER_MARKER) }]);
  expect(pack.requires.platforms).toEqual(["nes"]);
});

for (const name of ["bliptoaster.nes", "bliptoaster-vrc6.nes", "bliptoaster-vrc7.nes", "bliptoaster-s5b.nes",
  "bliptoaster-n163.nes", "bliptoaster-mmc5.nes"]) {
  test(`the rule and the detector agree on ${name}`, async () => {
    await agree(romBytes(s, name), name, true);
  });
}

test("the rule and the detector agree on the synthetic images, a plain NES and the superseded markers", async () => {
  await agree(blipToasterRom(), "synth.nes", true);
  await agree(blipToasterMultiKitRom(), "banked.nes", true);
  await agree(loadableNesRom(), "plain.nes", false);
  for (const old of ["evermidi-n8", "EVERMIDI"]) {
    const b = loadableNesRom();
    for (let i = 0; i < old.length; i++) b[0x10 + i] = old.charCodeAt(i);
    await agree(b, "old.nes", false);
  }
});

test("a marker away from 0x10 is the detector's alone, and another extension the rule's refusal", async () => {
  const { isBlipToasterRomHeader } = await app();
  const moved = new Uint8Array(0x4010);
  moved.set([0x4e, 0x45, 0x53, 0x1a], 0);
  for (const [i, c] of [..."bliptoaster"].entries()) moved[0x40 + i] = c.charCodeAt(0);
  expect(isBlipToasterRomHeader(moved.subarray(0, 0x150))).toBe(true);
  expect(await matchRules(rules, "moved.nes", memoryReader(moved))).toEqual([]);
  expect(await matchRules(rules, "synth.bin", memoryReader(blipToasterRom()))).toEqual([]);
});

test("the pack declares no node type and no protocol half", () => {
  // Its marker and asset roles place no node (RetroPlug's registry-carts held the same of its registered kinds).
  expect(pack.provides.nodeTypes).toEqual([]);
  expect(packFile(s, "package.json").retroplug.protocol).toBe(undefined);
});

test("both roles are features, which place no node of their own", async () => {
  const { BLIPTOASTER_ROLE, BLIPTOASTER_ASSETS_ROLE } = await app();
  expect(BLIPTOASTER_ROLE.category).toBe("feature");
  expect(BLIPTOASTER_ASSETS_ROLE.category).toBe("feature");
});
