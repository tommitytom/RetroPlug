// A TEST FIXTURE: trackfix's replaceable assets, "patches" and "waves", and the role that folds them into the ROM. It
// exists to give the shell's asset menus (the action-cycler rows, Replace, Delete, Remove Override, Patch ROM in Place)
// a vehicle with no real cart; it copies BlipToaster's shape (a base list, an override list in a `*-assets` role, a
// construct-time patcher shared with the menu's bake). A patch is only counted: byte 7 of the ROM, which the fixture
// console never reads, holds the number of effective patches, so a patched ROM boots as the base does and differs from
// it by one byte.
import type { Host } from "@retroplug/core/host";
import type { ConstructSpec } from "@retroplug/core/constructSpec";
import type { RoleType } from "@retroplug/core/systemRoles";
import {
  effectiveAssets,
  readAssetOverrides,
  type AssetCatalog,
  type AssetOverride,
  type AssetSlot,
  type AssetTypeInfo,
} from "@retroplug/tracker/assetCatalog";
import { decodePatch, isTrackfixRom } from "./format";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const PATCH_TYPE: AssetTypeInfo = {
  kind: "patch",
  title: "Patches",
  noun: "Patch",
  patterns: ["*.tfpatch"],
  ext: ".tfpatch",
  addable: true,
  maxSlots: 4,
};

/** The second list, here for what the first cannot show: a PICKER list (the live wave wears `*`, every other row offers
 *  Select, the list is not addable) and two lists open at once, so the shell's action-cycler arrows are held in the
 *  same columns across lists of different shapes. A wave override is stored like a patch's and never applied to the
 *  ROM: byte 7 counts patches alone. */
const WAVE_TYPE: AssetTypeInfo = {
  kind: "wave",
  title: "Waves",
  noun: "Wave",
  patterns: ["*.tfwave"],
  ext: ".tfwave",
  addable: false,
  maxSlots: 2,
};

/** The two patches every tracker ROM carries. */
const BASE_PATCHES = ["SQR", "PLS"];

/** The two waves every tracker ROM carries. */
const BASE_WAVES = ["SINE", "SAW"];

/** The live wave a `trackfix-assets` config names: `settings.wave`, 0 or 1 (0 when absent or anything else). */
export function liveWave(config: Record<string, unknown> | undefined): number {
  const settings = config?.settings;
  const wave = isRecord(settings) ? settings.wave : 0;
  return wave === 1 ? 1 : 0;
}

/** One override entry: `path` links a .tfpatch file on disk (read at construct), `name` is its display label. */
export interface TrackfixOverride extends AssetOverride {
  path?: string;
}

const COUNT_AT = 7;

/** Fold `config`'s overrides onto the ROM: byte 7 becomes the number of effective patches. A ROM that is not a trackfix
 *  ROM, or a config that asks for nothing, comes back as it was. An entry whose file is unreadable or not a patch is
 *  skipped and reported, so a load drops it as the other carts' patchers do. */
export function applyConfigToRom(
  rom: Uint8Array,
  config: Record<string, unknown> | undefined,
  host: Host<"files" | "png">,
  onSkip?: (ov: AssetOverride, message: string) => void,
): Uint8Array {
  const overrides = readAssetOverrides(config) as TrackfixOverride[];
  if (!isTrackfixRom(rom) || overrides.length === 0) return rom;
  const kept: TrackfixOverride[] = [];
  for (const ov of overrides) {
    if (ov.type === "patch" && !ov.erase && ov.path !== undefined) {
      const bytes = host.files.readFile(ov.path);
      if (!bytes || !decodePatch(bytes)) {
        const message = bytes ? "not a .tfpatch file" : "the file cannot be read";
        if (onSkip) onSkip(ov, message);
        else console.log(`[trackfix-assets] skipped patch slot ${ov.slot}: ${message}`);
        continue;
      }
    }
    kept.push(ov);
  }
  const base = BASE_PATCHES.map((name, slot): AssetSlot => ({ slot, name }));
  const out = rom.slice();
  out[COUNT_AT] = effectiveAssets(base, kept, "patch", PATCH_TYPE.noun).length;
  return out;
}

export const trackfixAssetCatalog: AssetCatalog = {
  assetRole: "trackfix-assets",
  types: [PATCH_TYPE, WAVE_TYPE],
  baseSlots: (rom, kind) => {
    if (!isTrackfixRom(rom)) return [];
    const names = kind === "patch" ? BASE_PATCHES : kind === "wave" ? BASE_WAVES : [];
    return names.map((name, slot) => ({ slot, name }));
  },
  applyRoleConfig: applyConfigToRom,
};

/** The `trackfix-assets` role: no DSP behaviour, a construct-time patcher (the base ROM on disk is never touched). Its
 *  schema keeps the well-formed override entries and drops the rest. */
export const TRACKFIX_ASSETS_ROLE: RoleType = {
  kind: "trackfix-assets",
  category: "feature",
  schema: {
    parse: (raw: unknown) => {
      const list = isRecord(raw) && Array.isArray(raw.overrides) ? raw.overrides : [];
      const overrides = list.filter(
        (o): o is Record<string, unknown> =>
          isRecord(o) && typeof o.type === "string" && Number.isInteger(o.slot) && (o.slot as number) >= 0,
      );
      // The default wave is not stored, so a project that never picked one keeps the config it always had.
      return liveWave(isRecord(raw) ? raw : undefined) === 1 ? { overrides, settings: { wave: 1 } } : { overrides };
    },
  },
  onConstruct(spec: ConstructSpec, host: Host<"files" | "png">, config: Record<string, unknown>): ConstructSpec {
    if (readAssetOverrides(config).length === 0 || spec.romBytes || spec.embeddedRom || !spec.romPath) return spec;
    const base = host.files.readFile(spec.romPath);
    if (!base) return spec;
    const patched = applyConfigToRom(base, config, host);
    return patched !== base ? { ...spec, romBytes: patched } : spec;
  },
};
