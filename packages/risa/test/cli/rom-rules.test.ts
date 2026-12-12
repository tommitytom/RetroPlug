// The cart rule pack.json publishes agrees with this pack's detector (ts/romDetect.ts's isRisaRomHeader, served as
// pack:risa/app) on every header risa's releases carry: a ROM the index offers risa for is one the pack's provider
// gives its roles once installed. The rule is the iNES 2.0 header's exact bytes every release from 0.9.1 to 2.3.0
// shares (NES 2.0, mapper 5 with battery and vertical mirroring, 64 KB PRG-NVRAM), not a text marker: only 2.3.0
// carries one in its header. The grammar has no bit masks, so for real ROMs the rule is a strict subset of the
// detector, which is the safe direction (the rule only suggests an install; the provider decides the roles). No risa
// ROM is committed anywhere: the headers are written here, and the released ROMs are checked when the run names the
// resources tree.
import { test, expect, bootSession, parseRomRules, romRulesProblems, matchRules, memoryReader } from "retroplug-cli";
import { app, packFile, resource } from "./rig.js";

const s = bootSession();
const pack = packFile(s, "pack.json");
const rules = parseRomRules(pack.romRules, pack.provides.platforms);
const { isRisaRomHeader } = await app();

/** A 16-byte iNES header from its bytes 0 to 12 (the rest zero), with `marker` written at 16 when given. */
function header(hex: string, marker?: string): Uint8Array {
  const b = new Uint8Array(marker ? 0x150 : 16);
  for (let i = 0; i < hex.length / 2; i++) b[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  if (marker) for (let i = 0; i < marker.length; i++) b[16 + i] = marker.charCodeAt(i);
  return b;
}
// Bytes 0 to 12 of the releases 1.0.0 to 2.3.0: byte 10 a0 (64 KB PRG-NVRAM), byte 12 00 on NTSC and 01 on PAL.
const RELEASE_NTSC = "4e45531a200453080000a00000";
const RELEASE = "4e45531a200453080000a00001"; // PAL

async function agree(bytes: Uint8Array, name: string, claimed: boolean) {
  expect(isRisaRomHeader(bytes), `${name}: the detector`).toBe(claimed);
  expect(await matchRules(rules, name, memoryReader(bytes)), `${name}: the rule`).toEqual(claimed ? [0] : []);
}

test("pack.json's cart rule is well formed: risa's header bytes, on .nes, for the nes platform", () => {
  expect(romRulesProblems(pack.romRules, pack.provides.platforms)).toEqual([]);
  expect(rules.length).toBe(1);
  expect(rules[0].platform).toBe(undefined); // a cart rule
  expect(rules[0].extensions).toEqual([".nes"]);
  expect(pack.romRules[0].bytes).toEqual([
    { at: 0, hex: "4e45531a" }, { at: 6, hex: "5308" }, { at: 10, hex: "a0" },
  ]);
  expect(pack.requires.platforms).toEqual(["nes"]);
});

test("the rule and the detector agree on the headers risa's releases carry", async () => {
  await agree(header(RELEASE), "risa-2.2.1-pal.nes", true);
  await agree(header(RELEASE_NTSC), "risa-2.2.1-ntsc.nes", true);
  await agree(header(RELEASE, "RISA230"), "risa-2.3.0-pal.nes", true);
  await agree(header("4e45531a200153080000a00001"), "risa-0.9.1-pal.nes", true); // 8 KB CHR
  await agree(header(RELEASE, "RISA-SYNC"), "risa-pal-sync.nes", true); // the sync prototype
});

test("a header the detector accepts and the rule leaves out is the documented subset", async () => {
  const mirrored = header("4e45531a200452080000a00000"); // horizontal mirroring
  const volatile = header("4e45531a200453080000a70000"); // 64 KB PRG-NVRAM and volatile PRG-RAM
  for (const [bytes, name] of [[mirrored, "h.nes"], [volatile, "v.nes"]] as const) {
    expect(isRisaRomHeader(bytes), `${name}: the detector`).toBe(true);
    expect(await matchRules(rules, name, memoryReader(bytes)), `${name}: the rule`).toEqual([]);
  }
});

test("headers the detector refuses, the rule refuses too", async () => {
  await agree(header("4e45531a200453000000a00000"), "ines1.nes", false); // iNES 1.0
  await agree(header("4e45531a200443080000a00000"), "mmc3.nes", false); // mapper 4
  await agree(header("4e45531a200451080000a00000"), "nobattery.nes", false); // no battery
  await agree(header("4e45531a200453080000900000"), "nvram32.nes", false); // 32 KB PRG-NVRAM
  await agree(new Uint8Array(16), "blank.nes", false);
});

test("another extension is the rule's refusal alone, and a bare header is the rule's alone", async () => {
  expect(isRisaRomHeader(header(RELEASE))).toBe(true);
  expect(await matchRules(rules, "risa.bin", memoryReader(header(RELEASE)))).toEqual([]);
  // The detector reads a whole 16-byte header; the rule only the bytes it names, so 11 to 15 bytes are its alone.
  const bare = header(RELEASE).subarray(0, 12);
  expect(isRisaRomHeader(bare)).toBe(false);
  expect(await matchRules(rules, "bare.nes", memoryReader(bare))).toEqual([0]);
  const short = header(RELEASE).subarray(0, 10); // ends before byte 10
  expect(await matchRules(rules, "short.nes", memoryReader(short))).toEqual([]);
});

test("every released risa ROM in the resources tree matches the rule and the detector", async () => {
  const roms = ["0.9.1", "1.0.0", "2.0.0", "2.1.0", "2.2.0", "2.2.1", "2.3.0"].flatMap((v) =>
    (["ntsc", "pal"] as const).map((r) => `roms/risa/risa-v${v}/risa-${v}-${r}.nes`));
  roms.push("roms/risa/risa-ntsc-sync.nes", "roms/risa/risa-pal-sync.nes");
  for (const rel of roms) await agree(resource(s, rel), rel.split("/").pop()!, true);
});
