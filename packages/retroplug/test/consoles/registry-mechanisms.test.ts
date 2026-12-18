// The console registry's mechanisms that only a pack's consoles use (src/consoles.ts): a platform the extension alone
// classifies, a deep-tier detector that breaks a tie its content cannot by the file's extension, a platform's
// `nodeSettings` a placed node is built with, and two consoles' detectors claiming one file. A console pack's Master
// System and Game Gear held the first three and its NES and GBA the last, and that pack is of its own repo now, so
// this file commits consoles of its own that take each shape, as a pack's halves are committed at load (the
// `repairfix` console in test/systems/store-resources.test.ts is the pattern). Bundled against the desktop product,
// whose one console is the Game Boy (rank 2, on the 0x134-byte tier); every id here is this file's own.
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { SystemsStore } from "../../src/systemsStore";
import { buildAppRegistry } from "../../src/appHost";
import { classifyRom } from "../../src/systemsStore";
import { detectPlatform, platformEntry, registeredCores, sniffLengths } from "../../src/consoles";
import { rebuildKeyOf } from "../../src/graph/buildGraph";
import { definePackage } from "@retroplug/core/definePackage";
import type { ConsoleDescriptor } from "@retroplug/core/consoles";
import type { RoleType } from "@retroplug/core/systemRoles";
import type { HostBackend } from "../../src/backend";
import { APP_BUILDERS } from "../../src/packs/loadPacks";
import { commitContributions } from "../../src/contributions/registry";
import { warned } from "../_warnings";

const CORE = "mechfix";

// The extension each detector was shown, per call, so a test reads which detectors the shell hands one to.
const shown: { id: string; ext: string | undefined }[] = [];

const matchesAt = (b: Uint8Array, at: number, sig: readonly number[]): boolean =>
  b.length >= at + sig.length && sig.every((v, i) => b[at + i] === v);

// The deep console: its magic sits at the end of a bank (0x7ff0, as a Sega header does), so it reads the deepest
// prefix. The high nibble of the header's last byte names the machine, 1 for `mfa` and 2 for `mfb`; any other value is
// one the content cannot decide, and the extension breaks it, defaulting to `mfa`. Both its platforms are
// extension-only, and `mfb`'s node is built with a setting of its own, as a Game Gear's is with `gameGear`.
const DEEP_MAGIC = [0x4d, 0x45, 0x43, 0x48, 0x46, 0x49, 0x58, 0x21]; // "MECHFIX!"
const DEEP_AT = 0x7ff0;
const DEEP_PREFIX = 0x8200;
const DEEP: ConsoleDescriptor = {
  id: "mechfix.deep",
  core: CORE,
  nodeType: "rp.mechfix.deep",
  platforms: [
    { id: "mfa", label: "Mech A", extensions: [".mfa"], extensionOnly: true },
    { id: "mfb", label: "Mech B", extensions: [".mfb"], nodeSettings: { machineB: true }, extensionOnly: true },
  ],
  detect: {
    prefixBytes: DEEP_PREFIX,
    rank: 3,
    run: (b, ext) => {
      shown.push({ id: "mechfix.deep", ext });
      if (!matchesAt(b, DEEP_AT, DEEP_MAGIC)) return null;
      const nibble = (b[DEEP_AT + 0xf] ?? 0) >> 4;
      if (nibble === 1) return "mfa";
      if (nibble === 2) return "mfb";
      return ext === ".mfb" ? "mfb" : "mfa";
    },
  },
};

// Three consoles on the Game Boy's tier, each found by a 4-byte magic at offset 0, so a crafted file can carry one of
// them and the Game Boy logo at once. `mechfix.low` ranks below the Game Boy, and the two `tie` consoles rank above it
// and claim one magic between them; `tieb` registers before `tiea`, and `low` after the Game Boy, so registration order
// answers none of the ties.
const LOW_MAGIC = [0x4d, 0x46, 0x4c, 0x4f]; // "MFLO"
const TIE_MAGIC = [0x4d, 0x46, 0x54, 0x49]; // "MFTI"
const cheap = (
  id: string,
  platform: string,
  ext: string,
  rank: number,
  magic: readonly number[],
): ConsoleDescriptor => ({
  id,
  core: CORE,
  nodeType: `rp.${id}`,
  platforms: [{ id: platform, label: platform, extensions: [ext] }],
  detect: {
    prefixBytes: 0x134,
    rank,
    run: (b, e) => {
      shown.push({ id, ext: e });
      return matchesAt(b, 0, magic) ? platform : null;
    },
  },
});
const LOW = cheap("mechfix.low", "mflow", ".mfl", 0, LOW_MAGIC);
const TIE_B = cheap("mechfix.tieb", "mftieb", ".mftb", 5, TIE_MAGIC);
const TIE_A = cheap("mechfix.tiea", "mftiea", ".mfta", 5, TIE_MAGIC);

const ROLE: RoleType = { kind: CORE, category: "system", schema: { parse: () => ({}) } };
commitContributions([
  ...APP_BUILDERS.consoles!(CORE, { consoles: [DEEP, TIE_B, TIE_A, LOW] }),
  ...APP_BUILDERS.app!(CORE, definePackage({ roles: [ROLE] })),
]);

// ---- the files ------------------------------------------------------------------------------------------------------

/** A deep-console image with its header's machine nibble at `nibble` (0 is the unfilled field). */
function deepRom(nibble: number): Uint8Array {
  const b = new Uint8Array(0x10000);
  b.set(DEEP_MAGIC, DEEP_AT);
  b[DEEP_AT + 0xf] = (nibble << 4) | 0x0c;
  return b;
}
/** A file carrying `magic` at offset 0 and, with `gb`, the Game Boy logo's first bytes at 0x104. */
function cheapRom(magic: readonly number[], gb: boolean): Uint8Array {
  const b = new Uint8Array(0x8000);
  b.set(magic, 0);
  if (gb) b.set(GB_LOGO, 0x104);
  return b;
}
const GB_LOGO = [
  0xce, 0xed, 0x66, 0x66, 0xcc, 0x0d, 0x00, 0x0b, 0x03, 0x73, 0x00, 0x83, 0x00, 0x0c, 0x00, 0x0d,
  0x00, 0x08, 0x11, 0x1f, 0x88, 0x89, 0x00, 0x0e, 0xdc, 0xcc, 0x6e, 0xe6, 0xdd, 0xdd, 0xd9, 0x99,
  0xbb, 0xbb, 0x67, 0x63, 0x6e, 0x0e, 0xec, 0xcc, 0xdd, 0xdc, 0x99, 0x9f, 0xbb, 0xb9, 0x33, 0x3e,
];

/** classifyRom over `bytes` named `path`, with the reads it made; detectPlatform over the whole buffer must agree. */
function classify(path: string, bytes: Uint8Array): { platform: string; reads: number[] } {
  const reads: number[] = [];
  const reader = {
    readFilePrefix: (_: string, length: number) => {
      reads.push(length);
      return bytes.subarray(0, Math.min(length, bytes.length));
    },
  } as unknown as HostBackend;
  const platform = classifyRom(reader, path);
  const dot = path.lastIndexOf(".");
  expect(detectPlatform(bytes, dot < 0 ? undefined : path.slice(dot).toLowerCase())).toBe(platform);
  return { platform, reads };
}

// ---- the cases ------------------------------------------------------------------------------------------------------

test("the bundle is the desktop product's and this file's: the tiers are the Game Boy's and the deep console's", () => {
  expect([...registeredCores()]).toEqual(["sameboy", CORE]);
  expect([...sniffLengths()]).toEqual([0x134, DEEP_PREFIX]);
});

test("a file whose content no detector claims is classified by an extension-only platform's extension alone", () => {
  const blank = new Uint8Array(0x8000);
  // Both tiers are read and both decline, so the extension is the last tier of all.
  expect(classify("/roms/homebrew.mfb", blank)).toEqual({ platform: "mfb", reads: [0x134, DEEP_PREFIX] });
  expect(classify("/roms/homebrew.MFA", blank).platform).toBe("mfa");
  // A platform that is not extension-only is never taken by its extension, and no extension is no answer.
  expect(classify("/roms/homebrew.mfl", blank).platform).toBe("unknown");
  expect(classify("/roms/homebrew.gb", blank).platform).toBe("unknown");
  expect(classify("/roms/homebrew", blank).platform).toBe("unknown");
});

test("the deepest tier's detector is shown the extension, and breaks a tie its content cannot decide by it", () => {
  // The header's nibble decides when it is filled, whatever the extension says ...
  expect(classify("/roms/a.mfb", deepRom(1))).toEqual({ platform: "mfa", reads: [0x134, DEEP_PREFIX] });
  expect(classify("/roms/b.mfa", deepRom(2)).platform).toBe("mfb");
  // ... and an unfilled one is the extension's, or the detector's own default without one.
  expect(classify("/roms/c.mfb", deepRom(0)).platform).toBe("mfb");
  expect(classify("/roms/c.mfa", deepRom(0)).platform).toBe("mfa");
  expect(classify("/roms/c.bin", deepRom(0)).platform).toBe("mfa");
  expect(classify("/roms/c", deepRom(0)).platform).toBe("mfa");
  // The extension reaches the deep detector alone: the detectors on the shorter tier answer on content only.
  shown.length = 0;
  classify("/roms/c.mfb", deepRom(0));
  expect(shown.filter((s) => s.id === "mechfix.deep").every((s) => s.ext === ".mfb")).toBe(true);
  expect(shown.filter((s) => s.id !== "mechfix.deep").every((s) => s.ext === undefined)).toBe(true);
  expect(shown.some((s) => s.id === "mechfix.deep")).toBe(true);
});

test("an extension never overrides a positive content match on an earlier tier", () => {
  // The cheap tier's answer costs one read, and the deep console's extension does not move it.
  expect(classify("/roms/x.mfb", cheapRom(LOW_MAGIC, false))).toEqual({ platform: "mflow", reads: [0x134] });
  expect(classify("/roms/x.mfa", cheapRom([], true))).toEqual({ platform: "gb", reads: [0x134] });
});

test("two consoles' detectors claiming one file: the lower rank wins, and a shared rank goes to the lower id", () => {
  // `low` (rank 0) registers after the Game Boy (rank 2) and still wins a file carrying both signatures ...
  expect(classify("/roms/p.gb", cheapRom(LOW_MAGIC, true)).platform).toBe("mflow");
  // ... and the Game Boy wins one it shares with a console of rank 5.
  expect(classify("/roms/p.mfta", cheapRom(TIE_MAGIC, true)).platform).toBe("gb");
  // The two rank-5 consoles claim one magic: `tiea` precedes `tieb` by id, though it registers after it.
  expect(classify("/roms/p.mftb", cheapRom(TIE_MAGIC, false)).platform).toBe("mftiea");
});

test("a platform's nodeSettings are what its placed node is built with, and a sibling platform's node has none", () => {
  expect(platformEntry("mfb")?.nodeSettings).toEqual({ machineB: true });
  expect(platformEntry("mfa")?.nodeSettings).toBe(undefined);
  const be = new MockBackend("/cfg");
  const store = new SystemsStore(be, () => {}, buildAppRegistry());
  be.seed("/roms/b.mfb", new Uint8Array(0x8000));
  be.seed("/roms/a.mfa", new Uint8Array(0x8000));
  // The stored config says otherwise, and the node is still the platform's machine: buildGraph writes the setting from
  // the platform, and the store does not report the stored key as one it dropped.
  const adopted = warned(() =>
    store.adopt({ romPath: "/roms/b.mfb", core: CORE, roles: [{ kind: CORE, config: { machineB: false } }] }),
  );
  const b = adopted.result!;
  expect(adopted.warnings.filter((w) => w.includes("machineB"))).toEqual([]);
  const a = store.addSystem("/roms/a.mfa")!;
  const nodeB = be.graphNode(`sys-${b}`)!;
  const nodeA = be.graphNode(`sys-${a}`)!;
  expect([nodeB.type, nodeA.type]).toEqual(["rp.mechfix.deep", "rp.mechfix.deep"]);
  expect(nodeB.settings?.machineB).toBe(true);
  expect(Object.prototype.hasOwnProperty.call(nodeA.settings ?? {}, "machineB")).toBe(false);
  // The machine is part of the node's rebuild key, so a document that changed it would ask for a new core.
  expect(rebuildKeyOf(nodeB).machineB).toBe(true);
  expect(Object.prototype.hasOwnProperty.call(rebuildKeyOf(nodeA), "machineB")).toBe(false);
  store.removeSystem(a);
  store.removeSystem(b);
});
