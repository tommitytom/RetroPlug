// The ROMs a pack carries, listed in pack.json's roms member (docs/downloadable-packs-part6-design.md section 3): the
// ROM's file in the pack's roms/ folder, a name and a licence to show, and the pack's file holding the licence text.
// One grammar for three readers: the client keeps the good entries (parsePackRoms), the pack build's staging tool
// (tools/stage-pack-roms.mjs) and the index repo refuse a pack with any problem (packRomsProblems,
// packRomFileProblems).
// No imports: the staging tool transpiles this file on its own. The index repo's tools/lib/packRoms.mjs is a copy;
// tools/fixtures/pack-roms/cases.json holds both to the same answers.
export interface PackRom {
  readonly file: string; // roms/<name>
  readonly name: string;
  readonly license: string;
  readonly licenseFile: string; // a path inside the pack
}
/** What an index version carries of each ROM: what the install confirm shows. */
export interface RomLicence { readonly name: string; readonly license: string }
export const PACK_ROM_LIMITS = { roms: 32, bytes: 4194304, text: 64, path: 128 } as const;

const L = PACK_ROM_LIMITS;
const ROM_KEYS = ["file", "name", "license", "licenseFile"];
const LICENCE_KEYS = ["name", "license"];
const NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}$/;
const TEXT = /^[\x20-\x7e]{1,64}$/;
const FILE_REASON = "must be roms/ and a file name of 1 to 64 of A-Z, a-z, 0-9, ., _ and -, not starting with a dot";
const PATH_REASON = "must be a path inside the pack: 1 to 4 parts of 1 to 64 of A-Z, a-z, 0-9, ., _ and -, none "
  + "starting with a dot, joined by /, at most 128 characters";
const TEXT_REASON = "must be 1 to 64 printable ASCII characters";
const RESERVED = " is a name Windows reserves (a device name, or a trailing .)";

// The names Windows reads as a device whatever their extension: native's windowsAlias set in
// packages/native/src/packs/PackArchive.cpp (the superscript digit forms cannot pass the ASCII pattern). Native's
// archive reader refuses them on every platform, so a pack holding one would pass a build and fail every install.
const WINDOWS_DEVICES = ["con", "prn", "aux", "nul", "com0", "com1", "com2", "com3", "com4", "com5", "com6", "com7",
  "com8", "com9", "lpt0", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9", "conin$", "conout$"];

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function unknownKeys(o: Record<string, unknown>, known: readonly string[], path: string, out: string[]): void {
  for (const k of Object.keys(o)) if (known.indexOf(k) < 0) out.push(path + "." + k + ": unknown key");
}

function reservedSegment(seg: string): boolean {
  if (seg.charAt(seg.length - 1) === ".") return true;
  const dot = seg.indexOf(".");
  return WINDOWS_DEVICES.indexOf((dot < 0 ? seg : seg.slice(0, dot)).toLowerCase()) >= 0;
}

/** A pattern problem (0), a reserved name (1) or none (-1) for a ROM's file. */
function fileFault(v: unknown): number {
  if (typeof v !== "string" || v.slice(0, 5) !== "roms/" || !NAME.test(v.slice(5))) return 0;
  return reservedSegment(v.slice(5)) ? 1 : -1;
}

function pathFault(v: unknown): number {
  if (typeof v !== "string" || v.length > L.path) return 0;
  const parts = v.split("/");
  if (parts.length > 4) return 0;
  for (const p of parts) if (!NAME.test(p)) return 0;
  for (const p of parts) if (reservedSegment(p)) return 1;
  return -1;
}

function textFault(v: unknown): boolean {
  return typeof v !== "string" || !TEXT.test(v);
}

function entryProblems(e: unknown, i: number, out: string[]): void {
  const at = "roms[" + i + "]";
  if (!isObject(e)) {
    out.push(at + ": must be an object");
    return;
  }
  unknownKeys(e, ROM_KEYS, at, out);
  const f = fileFault(e.file);
  if (f === 0) out.push(at + ".file: " + FILE_REASON);
  else if (f === 1) out.push(at + ".file: " + String(e.file) + RESERVED);
  if (textFault(e.name)) out.push(at + ".name: " + TEXT_REASON);
  if (textFault(e.license)) out.push(at + ".license: " + TEXT_REASON);
  const p = pathFault(e.licenseFile);
  if (p === 0) out.push(at + ".licenseFile: " + PATH_REASON);
  else if (p === 1) out.push(at + ".licenseFile: " + String(e.licenseFile) + RESERVED);
}

function goodEntry(e: unknown): e is PackRom {
  const probs: string[] = [];
  entryProblems(e, 0, probs);
  // An unknown key is a problem only to the checks: the parse keeps the entry's known keys.
  return probs.every((p) => p.slice(-13) === ": unknown key");
}

/** The problems of a whole `roms` list, each "roms...: <reason>"; [] for a good one. */
export function packRomsProblems(list: unknown): string[] {
  const out: string[] = [];
  if (!Array.isArray(list)) return ["roms: must be an array"];
  if (list.length > L.roms) return ["roms: must hold at most " + L.roms + " ROMs"];
  for (let i = 0; i < list.length; i++) entryProblems(list[i], i, out);
  // A case-fold clash is refused by native's archive reader (PackArchive.cpp), so it is a problem here.
  const seen: Record<string, number> = {};
  for (let j = 0; j < list.length; j++) {
    const e = list[j];
    if (!isObject(e) || fileFault(e.file) !== -1) continue;
    const file = e.file as string;
    const key = file.toLowerCase();
    if (seen[key] !== undefined) out.push("roms[" + j + "].file: " + file + " is listed twice");
    else seen[key] = j;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (!isObject(o) || pathFault(o.licenseFile) !== -1) continue;
      if ((o.licenseFile as string).toLowerCase() === key) {
        out.push("roms[" + j + "].file: " + file + " clashes with roms[" + i + "]'s licence file "
          + String(o.licenseFile));
        break;
      }
    }
  }
  return out;
}

/** The good entries in order (each a fresh object of the four keys), at most 32; a non-array is []. An unknown key
 *  in an entry is ignored (only packRomsProblems refuses it). A list with a duplicate keeps the first entry of a
 *  file. */
export function parsePackRoms(list: unknown): PackRom[] {
  const out: PackRom[] = [];
  if (!Array.isArray(list)) return out;
  const seen: Record<string, boolean> = {};
  for (const e of list.slice(0, L.roms)) {
    if (!goodEntry(e)) continue;
    const key = e.file.toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    out.push({ file: e.file, name: e.name, license: e.license, licenseFile: e.licenseFile });
  }
  return out;
}

/** The problems of a good list against the folder or archive it describes: `sizeOf(path)` is the file's size, or
 *  undefined when there is none. Each "roms[i].file: ..." or "roms[i].licenseFile: ...". */
export function packRomFileProblems(roms: readonly PackRom[], sizeOf: (path: string) => number | undefined): string[] {
  const out: string[] = [];
  for (let i = 0; i < roms.length; i++) {
    const r = roms[i];
    const size = sizeOf(r.file);
    const at = "roms[" + i + "]";
    if (size === undefined) out.push(at + ".file: " + r.file + " is not in the pack");
    else if (size === 0) out.push(at + ".file: " + r.file + " is empty");
    else if (size > L.bytes) out.push(at + ".file: " + r.file + " is " + size + " bytes, over the limit of " + L.bytes);
    if (sizeOf(r.licenseFile) === undefined) out.push(at + ".licenseFile: " + r.licenseFile + " is not in the pack");
  }
  return out;
}

/** The index's projection of a list. */
export function romLicencesOf(roms: readonly PackRom[]): RomLicence[] {
  return roms.map((r) => ({ name: r.name, license: r.license }));
}

function licenceProblems(e: unknown, i: number, out: string[]): void {
  const at = "roms[" + i + "]";
  if (!isObject(e)) {
    out.push(at + ": must be an object");
    return;
  }
  unknownKeys(e, LICENCE_KEYS, at, out);
  if (textFault(e.name)) out.push(at + ".name: " + TEXT_REASON);
  if (textFault(e.license)) out.push(at + ".license: " + TEXT_REASON);
}

/** The problems of an index version's `roms`, each "roms...: <reason>". */
export function romLicencesProblems(list: unknown): string[] {
  if (!Array.isArray(list)) return ["roms: must be an array"];
  if (list.length > L.roms) return ["roms: must hold at most " + L.roms + " ROMs"];
  const out: string[] = [];
  for (let i = 0; i < list.length; i++) licenceProblems(list[i], i, out);
  return out;
}

/** The good entries of an index version's `roms`; a non-array is []. */
export function parseRomLicences(list: unknown): RomLicence[] {
  const out: RomLicence[] = [];
  if (!Array.isArray(list)) return out;
  for (const e of list.slice(0, L.roms)) {
    if (isObject(e) && !textFault(e.name) && !textFault(e.license)) {
      out.push({ name: e.name as string, license: e.license as string });
    }
  }
  return out;
}
