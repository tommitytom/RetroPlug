// The shared `.rit` asset menu actions (ritAssetOps.ts): Export and Replace of a theme, a CHR font bank and a DMC kit
// bank, for any cart that supplies a role kind and a ROM reader. The carts' menus drive these through their own ROMs
// (retroplug's menu/asset-file-actions-carts.test.ts); this file drives them directly, with a test-local cart (a
// role kind and a ROM reader built from the shared NES formats) over a fake host, so the actions are held with no
// cart at all: what lands on disk, what override is recorded, the fallback from a dead link, and every refusal.
import { test, expect } from "@retroplug/testing";
import type { FileBrowserOpts, Host, SystemInfo } from "@retroplug/core/host";
import type { RoleInstance } from "@retroplug/core/systemRoles";
import type { AssetTypeInfo } from "../assetCatalog";
import { exportRitAsset, replaceRitAsset, type RitAssetOps, type RitAssetRomReader } from "../ritAssetOps";
import { CHR_BANK_SIZE, KIT_BANK_SIZE } from "../nes/constants";
import { assembleKitBank } from "../nes/kitBank";
import { decodeThemeFromRom, parseRit } from "../nes/theme";

const ROLE = "ritfix-assets";
const ROM_PATH = "/roms/ritfix.nes";

const THEME: AssetTypeInfo = {
  kind: "theme",
  title: "Themes",
  noun: "Theme",
  patterns: ["*.rit"],
  ext: ".rit",
  addable: false,
  maxSlots: 16,
};
const FONT: AssetTypeInfo = { ...THEME, kind: "font", title: "Fonts", noun: "Font", patterns: ["*.chr"], ext: ".chr" };
const KIT: AssetTypeInfo = { ...THEME, kind: "kit", title: "Kits", noun: "Kit", patterns: ["*.rkit"], ext: ".rkit" };

// The base ROM's assets, as the test-local reader serves them: theme 0's record and name, a kit bank, a font bank.
const THEME_RECORD = Uint8Array.of(0x0d, 0x30, 0x10, 0x20, 0x05, 0x15, 0x25);
const THEME_NAME = Uint8Array.from("BASE", (c) => c.charCodeAt(0));
const BASE_KIT = assembleKitBank("BASE", [{ dpcm: Uint8Array.of(0x55, 0xaa), rate: 12, loop: false, name: "KIK" }]);
const BASE_FONT = new Uint8Array(CHR_BANK_SIZE).fill(0x11);

const reader: RitAssetRomReader = {
  getTheme: (slot) => (slot === 0 ? { recordBytes: THEME_RECORD, nameBytes: THEME_NAME } : null),
  getKitBank: (slot) => (slot === 0 ? BASE_KIT : null),
  getChrFontSlot: (slot) => (slot === 0 ? BASE_FONT : null),
};

interface Harness {
  host: Host<"files" | "dialogs" | "systems">;
  ops: RitAssetOps;
  files: Map<string, Uint8Array>;
  /** The paths the next browses answer, in order; null is a cancel. */
  browses: (string | null)[];
  dialogs: FileBrowserOpts[];
  configs: { id: number; kind: string; config: Record<string, unknown> }[];
  reloads: number[];
  opened: string[];
  sys(): SystemInfo;
}

function harness(roles: RoleInstance[] = []): Harness {
  const files = new Map<string, Uint8Array>();
  const h: Harness = {
    files,
    browses: [],
    dialogs: [],
    configs: [],
    reloads: [],
    opened: [],
    ops: {
      role: ROLE,
      openRom: (_host, romPath) => {
        h.opened.push(romPath);
        return romPath === ROM_PATH ? reader : null;
      },
    },
    host: {
      files: {
        readFile: (path: string) => files.get(path) ?? null,
        writeFileAtomic: (path: string, bytes: Uint8Array) => (files.set(path, bytes.slice()), true),
      },
      dialogs: {
        browse: (opts: FileBrowserOpts) => {
          h.dialogs.push(opts);
          return Promise.resolve(h.browses.shift() ?? null);
        },
      },
      systems: {
        setRoleConfig: (id: number, kind: string, config: Record<string, unknown>) => {
          h.configs.push({ id, kind, config });
          return true;
        },
        reload: (id: number) => void h.reloads.push(id),
      },
    } as unknown as Host<"files" | "dialogs" | "systems">,
    sys: () => ({ id: 7, romPath: ROM_PATH, roles }) as unknown as SystemInfo,
  };
  return h;
}

// The browse settles through a promise chain; flush it.
const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

const lastOverrides = (h: Harness): Record<string, unknown>[] =>
  (h.configs[h.configs.length - 1]?.config.overrides ?? []) as Record<string, unknown>[];

test("Export of a base theme writes the ROM's theme as readable .rit JSON, named for the row", async () => {
  const h = harness();
  h.browses.push("/out/base.rit");
  exportRitAsset(h.ops, h.host, h.sys(), THEME, 0, "BASE THEME");
  await flush();
  expect(h.dialogs[0]).toEqual({
    title: "Export theme 0",
    patterns: ["*.rit"],
    saving: true,
    defaultName: "BASE_THEME.rit",
  });
  const text = new TextDecoder().decode(h.files.get("/out/base.rit")!);
  expect(text.endsWith("\n")).toBe(true);
  expect(parseRit(JSON.parse(text)).theme).toEqual(decodeThemeFromRom(THEME_RECORD, THEME_NAME));
});

test("Export of an inline theme writes the override's theme, not the ROM's, and never opens the ROM", async () => {
  const inline = { ...decodeThemeFromRom(THEME_RECORD, THEME_NAME), name: "MINE", bg: "0x0F" };
  const h = harness([{ kind: ROLE, config: { overrides: [{ type: "theme", slot: 0, name: "MINE", theme: inline }] } }]);
  h.browses.push("/out/mine.rit");
  exportRitAsset(h.ops, h.host, h.sys(), THEME, 0, "MINE");
  await flush();
  const theme = parseRit(JSON.parse(new TextDecoder().decode(h.files.get("/out/mine.rit")!))).theme;
  expect(theme.name).toBe("MINE");
  expect(theme.bg).toBe("0x0F");
  expect(h.opened).toEqual([]);
});

test("Export of a kit or font writes the linked file when overridden, else the base ROM's bank verbatim", async () => {
  const linkedFont = new Uint8Array(CHR_BANK_SIZE).fill(0xab);
  const h = harness([
    { kind: ROLE, config: { overrides: [{ type: "font", slot: 0, name: "F", path: "/link/f.chr" }] } },
  ]);
  h.files.set("/link/f.chr", linkedFont);
  h.browses.push("/out/font.chr", "/out/kit.rkit");
  exportRitAsset(h.ops, h.host, h.sys(), FONT, 0, "F");
  await flush();
  exportRitAsset(h.ops, h.host, h.sys(), KIT, 0, "BASE");
  await flush();
  expect([...h.files.get("/out/font.chr")!]).toEqual([...linkedFont]);
  expect([...h.files.get("/out/kit.rkit")!]).toEqual([...BASE_KIT]);
});

test("Export of an override whose linked file is gone falls back to the base ROM's bank", async () => {
  const h = harness([
    { kind: ROLE, config: { overrides: [{ type: "kit", slot: 0, name: "K", path: "/link/gone.rkit" }] } },
  ]);
  h.browses.push("/out/kit.rkit");
  exportRitAsset(h.ops, h.host, h.sys(), KIT, 0, "K");
  await flush();
  expect([...h.files.get("/out/kit.rkit")!]).toEqual([...BASE_KIT]);
});

test("Export writes nothing for a slot the ROM does not have, or when the browse is cancelled", async () => {
  const h = harness();
  h.browses.push("/out/none.chr", null);
  exportRitAsset(h.ops, h.host, h.sys(), FONT, 3, "F3");
  await flush();
  exportRitAsset(h.ops, h.host, h.sys(), FONT, 0, "F0");
  await flush();
  expect([...h.files.keys()]).toEqual([]);
});

test("Replace of a theme records it INLINE from the .rit, and reloads the system", async () => {
  const h = harness();
  const rit = { version: 1, theme: { ...decodeThemeFromRom(THEME_RECORD, THEME_NAME), name: "NEON" } };
  h.files.set("/link/neon.rit", new TextEncoder().encode(JSON.stringify(rit)));
  h.browses.push("/link/neon.rit");
  replaceRitAsset(h.ops, h.host, h.sys(), THEME, 1);
  await flush();
  expect(h.dialogs[0]).toEqual({ title: "Replace theme 1", patterns: ["*.rit"] });
  expect(h.configs.map((c) => [c.id, c.kind])).toEqual([[7, ROLE]]);
  const [ov] = lastOverrides(h);
  expect(ov.type).toBe("theme");
  expect(ov.slot).toBe(1);
  expect(ov.name).toBe("NEON");
  expect(ov.path).toBe(undefined);
  expect((ov.theme as { name: string }).name).toBe("NEON");
  expect(h.reloads).toEqual([7]);
});

test("Replace of a kit or font records it BY PATH, named for the kit or the file, and writes no ROM", async () => {
  const h = harness();
  const drums = assembleKitBank("DRUMS", [{ dpcm: Uint8Array.of(1), rate: 4, loop: true, name: "SN" }]);
  h.files.set("/link/drums.rkit", drums);
  h.files.set("/link/glyphs.chr", new Uint8Array(CHR_BANK_SIZE).fill(7));
  h.browses.push("/link/drums.rkit");
  replaceRitAsset(h.ops, h.host, h.sys(), KIT, 2);
  await flush();
  expect(lastOverrides(h)).toEqual([{ type: "kit", slot: 2, name: "DRUMS", path: "/link/drums.rkit" }]);
  h.browses.push("/link/glyphs.chr");
  replaceRitAsset(h.ops, h.host, h.sys(), FONT, 0);
  await flush();
  expect(lastOverrides(h)).toEqual([{ type: "font", slot: 0, name: "glyphs", path: "/link/glyphs.chr" }]);
  expect(h.files.has(ROM_PATH)).toBe(false);
});

test("Replace on an overridden slot replaces it rather than stacking, and keeps the other slots'", async () => {
  const kept = { type: "font", slot: 1, name: "KEEP", path: "/link/keep.chr" };
  const old = { type: "font", slot: 0, name: "OLD", path: "/link/old.chr" };
  const h = harness([{ kind: ROLE, config: { overrides: [old, kept] } }]);
  h.files.set("/link/new.chr", new Uint8Array(CHR_BANK_SIZE));
  h.browses.push("/link/new.chr");
  replaceRitAsset(h.ops, h.host, h.sys(), FONT, 0);
  await flush();
  expect(lastOverrides(h)).toEqual([kept, { type: "font", slot: 0, name: "new", path: "/link/new.chr" }]);
});

test("Replace refuses a malformed .rit, a wrong-size .chr, a wrong-size or unpopulated kit, and a cancel, silently",
  async () => {
    const h = harness();
    h.files.set("/link/bad.rit", new TextEncoder().encode("{ not json"));
    h.files.set("/link/short.chr", new Uint8Array(CHR_BANK_SIZE / 2));
    h.files.set("/link/empty.rkit", new Uint8Array(KIT_BANK_SIZE));
    h.files.set("/link/long.rkit", new Uint8Array(KIT_BANK_SIZE + 1));
    const tries: [AssetTypeInfo, string | null][] = [
      [THEME, "/link/bad.rit"],
      [FONT, "/link/short.chr"],
      [KIT, "/link/empty.rkit"],
      [KIT, "/link/long.rkit"],
      [KIT, "/link/missing.rkit"],
      [FONT, null],
    ];
    for (const [type, path] of tries) {
      h.browses.push(path);
      replaceRitAsset(h.ops, h.host, h.sys(), type, 0);
      await flush();
    }
    expect(h.dialogs.length).toBe(tries.length);
    expect(h.configs).toEqual([]);
    expect(h.reloads).toEqual([]);
  });
