// The inputs the console registry's recorded tables were taken over (test/consoles/registry.test.ts): the ROM fixtures
// every store test builds its headers from, the synthetic headers test/paths/rom-format.test.ts pins detection on, and
// the battery of values each system-node field is probed with.
//
// The tables themselves are in recorded.ts, recorded from the code as it was BEFORE the descriptors existed
// (detectPlatform and romHasBattery in src/platform.ts, buildGraph's SETTING_FIELDS / CONSTRUCT_FIELDS / CONFIG_PARAMS
// and streamsOf). Nothing here knows a platform: it is bytes, extensions and values.
import { gbRom, gbRomBattery, garbage, lsdjRom } from "../systems/fixtures";

export interface ClassifyCase {
  readonly name: string;
  readonly bytes: Uint8Array;
  /** Lowercase, dot included; absent leaves the sniffer no extension to fall back on. */
  readonly ext?: string;
}

// The GB logo (48 bytes) at 0x104: the byte array rom-format.test.ts transcribes independently from the C++ gate.
const GB_LOGO = [
  0xce, 0xed, 0x66, 0x66, 0xcc, 0x0d, 0x00, 0x0b, 0x03, 0x73, 0x00, 0x83, 0x00, 0x0c, 0x00, 0x0d,
  0x00, 0x08, 0x11, 0x1f, 0x88, 0x89, 0x00, 0x0e, 0xdc, 0xcc, 0x6e, 0xe6, 0xdd, 0xdd, 0xd9, 0x99,
  0xbb, 0xbb, 0x67, 0x63, 0x6e, 0x0e, 0xec, 0xcc, 0xdd, 0xdc, 0x99, 0x9f, 0xbb, 0xb9, 0x33, 0x3e,
];

function buf(len: number, at: number, bytes: number[]): Uint8Array {
  const b = new Uint8Array(len);
  b.set(bytes, at);
  return b;
}

// A raw GB header prefix carrying a given cartridge-type byte at $147.
function gbHeader(cartType: number): Uint8Array {
  const b = new Uint8Array(0x150);
  b[0x147] = cartType;
  return b;
}

/** The extensions every fixture is also offered: none, the Game Boy's own, and one naming no console. */
const EXTENSIONS: readonly (string | undefined)[] = [undefined, ".gb", ".bin"];

/** The ROM fixtures every store test builds, and the ones whose header a test may mislabel, each crossed with the
 *  extensions the sniffer consults. */
export const CLASSIFY_CASES: readonly ClassifyCase[] = [
  // The fixtures, as they are on disk (no extension offered) ...
  { name: "gbRom", bytes: gbRom() },
  { name: "gbRomBattery", bytes: gbRomBattery() },
  { name: "lsdjRom", bytes: lsdjRom() },
  { name: "garbage", bytes: garbage() },
  // ... and every one of them behind each extension, since only the extension tiers read it.
  ...(
    [
      ["gbRom", gbRom()],
      ["gbRomBattery", gbRomBattery()],
      ["lsdjRom", lsdjRom()],
      ["garbage", garbage()],
    ] as const
  ).flatMap(([name, bytes]) => EXTENSIONS.filter((ext) => ext !== undefined).map((ext) => ({ name: `${name}${ext}`, bytes, ext }))),
  // The synthetic headers rom-format.test.ts pins the detectors on.
  { name: "gb logo at 0x104", bytes: buf(0x8000, 0x104, GB_LOGO) },
  { name: "gb logo, exactly to the guard", bytes: buf(0x104 + 48, 0x104, GB_LOGO) },
  { name: "all zero", bytes: new Uint8Array(0x8000) },
  { name: "six bytes", bytes: new Uint8Array([1, 2, 3, 4, 5, 6]) },
  { name: "empty", bytes: new Uint8Array(0) },
  { name: "gb logo one byte short", bytes: buf(0x104 + 47, 0x104, GB_LOGO.slice(0, 47)) },
  { name: "headerless, .gb", bytes: new Uint8Array(0x8000), ext: ".gb" },
  // Precedence: real content always beats the extension.
  { name: "gb, .gg", bytes: buf(0x8000, 0x104, GB_LOGO), ext: ".gg" },
];

export interface BatteryCase {
  readonly name: string;
  readonly header: Uint8Array;
  readonly platform: string;
}

// Every GB cartridge type the rule names, and a few it does not.
const GB_BATTERY_TYPES = [0x03, 0x06, 0x09, 0x0d, 0x0f, 0x10, 0x13, 0x1b, 0x1e, 0x22, 0xff];
const GB_PLAIN_TYPES = [0x00, 0x01, 0x02, 0x08, 0x1a, 0xfe];

/** The headers the battery rule is read on, each with the platform it is read for. */
export const BATTERY_CASES: readonly BatteryCase[] = [
  { name: "gbRom (type 0x00)", header: gbRom(), platform: "gb" },
  { name: "gbRomBattery (type 0x03)", header: gbRomBattery(), platform: "gb" },
  { name: "lsdjRom (type 0x03)", header: lsdjRom(), platform: "gb" },
  ...GB_BATTERY_TYPES.map((type) => ({
    name: `gb cartridge type 0x${type.toString(16)}`,
    header: gbHeader(type),
    platform: "gb",
  })),
  ...GB_PLAIN_TYPES.map((type) => ({
    name: `gb cartridge type 0x${type.toString(16)}`,
    header: gbHeader(type),
    platform: "gb",
  })),
  { name: "gb header, four bytes", header: new Uint8Array(4), platform: "gb" },
];

/** The node types each system-node table was keyed by. */
export const KNOB_TYPES = ["rp.sameboy.gb"] as const;

/** The fields each type's OWN tables named (SETTING_FIELDS, CONSTRUCT_FIELDS and CONFIG_PARAMS as buildGraph kept them),
 *  so each is probed with every value of the battery below. rp.sameboy.gb's `linkGroupId` is here because the role
 *  config carries it and no table keys on it: it is wiring, not a knob. */
export const OWN_FIELDS: Readonly<Record<string, readonly string[]>> = {
  "rp.sameboy.gb": [
    "model", "fastBoot", "idleSkip", "highpass", "colorCorrection", "dmgPalette", "lightTemperature", "linkGroupId",
  ],
};

/** Fields a type does NOT own, probed with the same battery: a label field of another node, a whole number of another
 *  node, and a name no node has. A node carries none of them, whatever the value: a stored knob whose name is misspelt
 *  must be left out rather than sent to a core that would ignore it. `fifoDepth` is now a name no
 *  registered node owns and `sdRoot` the fixture console's; both are kept because the recorded GB rows probe them. */
export const FOREIGN_FIELDS: Readonly<Record<string, readonly string[]>> = {
  "rp.sameboy.gb": ["fifoDepth", "sdRoot", "nope"],
};

/** The values each field is probed with: absent (the config holds no value), null, each accepted label and number, and
 *  values a node refuses (another field's label, a fraction where a whole number is read, a number out of range). */
export const KNOB_VALUES: readonly unknown[] = [
  undefined,
  null,
  0,
  1,
  2,
  3,
  0.25,
  -1,
  1.5,
  6,
  100,
  2200,
  1 << 20,
  100_000_000,
  true,
  false,
  "",
  "mix",
  "individualMono",
  "instant",
  "auto",
  "pal",
  "n8",
  "removeDcOffset",
  "gbl",
  "/sd",
];

/** The export modes streamsOf is recorded for: every branch it has (mix, the three pin layouts, the five channels). */
export const STREAM_MODES: readonly number[] = [0, 1, 2, 3];
