// The pack index, schema 1 (docs/downloadable-packs-part4a-plan.md, "The index format"). Validated by hand: the
// grammar is small, and a zod schema in the shell bundle buys nothing here. A field this client does not know is
// ignored, and so is an archive under a platform name it does not know, so a fifth platform cannot break an older
// client.
import { comparePackVersions, isIndexPackId, isPackVersion } from "./packVersion";
import { parseRomLicences, type RomLicence } from "../packRoms";
import { PLATFORM_ID, parseRomRules, type RomRule } from "../resolve/romRules";

export const INDEX_PLATFORMS = ["linux-x64", "linux-arm64", "macos-universal", "windows-x64"] as const;

export interface IndexArchive {
  readonly url: string;
  readonly sha256: string;
  readonly size: number;
}

export interface IndexVersion {
  readonly version: string;
  readonly apiLevel: number;
  readonly archives: Readonly<Record<string, IndexArchive>>;
  readonly provides: { readonly platforms: readonly string[] };
  readonly requires: { readonly platforms: readonly string[]; readonly packs: readonly string[] };
  readonly romRules: readonly RomRule[];
  /** The ROMs the pack carries, as the index states their licences; absent when it carries none. */
  readonly roms?: readonly RomLicence[];
}

export interface IndexEntry {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly license: string;
  readonly source: string;
  readonly versions: readonly IndexVersion[];
}

export interface PackIndex {
  readonly schema: 1;
  readonly sequence: number;
  readonly packs: readonly IndexEntry[];
}

export interface ParseOptions {
  /** Accept `http://127.0.0.1:` archive URLs, for a test index served locally. */
  readonly allowLocal: boolean;
}

export type ParseResult = { readonly index: PackIndex } | { readonly refused: string };

// Anchored, so a userinfo part ("host@evil") or a backslash cannot move the real host.
const HTTPS_URL = /^https:\/\/[a-z0-9.-]+(:[0-9]{1,5})?\/[^\s\\#@]*$/i;
const LOOPBACK_URL = /^http:\/\/127\.0\.0\.1:[0-9]{1,5}\/[^\s\\#@]*$/;

class Malformed extends Error {
  constructor(path: string, what: string) {
    super(`the index is malformed: ${path}: ${what}`);
  }
}

// A version this client cannot read (a malformed provides or requires): the entry skips it, the index still reads.
class DropVersion extends Error {}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function str(o: Record<string, unknown>, key: string, path: string): string {
  const v = o[key];
  if (typeof v !== "string") throw new Malformed(`${path}.${key}`, "not a string");
  return v;
}

function archive(v: unknown, path: string, opts: ParseOptions): IndexArchive {
  if (!isRecord(v)) throw new Malformed(path, "not an object");
  const url = str(v, "url", path);
  if (!HTTPS_URL.test(url) && !(opts.allowLocal && LOOPBACK_URL.test(url)))
    throw new Malformed(`${path}.url`, "not an https:// URL");
  const sha256 = str(v, "sha256", path);
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Malformed(`${path}.sha256`, "not 64 lowercase hex digits");
  const size = v.size;
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size <= 0)
    throw new Malformed(`${path}.size`, "not a positive integer");
  return { url, sha256, size };
}

function idList(o: Record<string, unknown>, key: string, ok: (s: string) => boolean): string[] {
  const v = o[key];
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new DropVersion();
  for (const x of v) if (typeof x !== "string" || !ok(x)) throw new DropVersion();
  return v as string[];
}

function version(v: unknown, path: string, opts: ParseOptions): IndexVersion {
  if (!isRecord(v)) throw new Malformed(path, "not an object");
  const ver = str(v, "version", path);
  if (!isPackVersion(ver)) throw new Malformed(`${path}.version`, "not a MAJOR.MINOR.PATCH version");
  const apiLevel = v.apiLevel;
  if (typeof apiLevel !== "number" || !Number.isSafeInteger(apiLevel) || apiLevel < 0)
    throw new Malformed(`${path}.apiLevel`, "not a non-negative integer");
  const raw = v.archives;
  if (!isRecord(raw)) throw new Malformed(`${path}.archives`, "not an object");
  // No prototype, so a platform named __proto__ or constructor is an ordinary (dropped) key.
  const archives: Record<string, IndexArchive> = Object.create(null);
  for (const name of Object.keys(raw)) {
    const a = archive(raw[name], `${path}.archives.${name}`, opts);
    if ((INDEX_PLATFORMS as readonly string[]).includes(name)) archives[name] = a;
  }
  const provides = v.provides === undefined ? {} : v.provides;
  const requires = v.requires === undefined ? {} : v.requires;
  if (!isRecord(provides) || !isRecord(requires)) throw new DropVersion();
  const platforms = idList(provides, "platforms", (s) => PLATFORM_ID.test(s));
  const roms = parseRomLicences(v.roms);
  return {
    version: ver,
    apiLevel,
    archives,
    provides: { platforms },
    requires: {
      platforms: idList(requires, "platforms", (s) => PLATFORM_ID.test(s)),
      packs: idList(requires, "packs", isIndexPackId),
    },
    romRules: parseRomRules(v.romRules, platforms),
    ...(roms.length > 0 ? { roms } : {}),
  };
}

function entry(v: unknown, path: string, opts: ParseOptions): IndexEntry | undefined {
  if (!isRecord(v)) throw new Malformed(path, "not an object");
  const id = str(v, "id", path);
  if (!isIndexPackId(id)) throw new Malformed(`${path}.id`, "not a pack id");
  const name = str(v, "name", path);
  const description = str(v, "description", path);
  const license = str(v, "license", path);
  const source = str(v, "source", path);
  if (!HTTPS_URL.test(source)) throw new Malformed(`${path}.source`, "not an https:// URL");
  const raw = v.versions;
  if (!Array.isArray(raw) || raw.length === 0) throw new Malformed(`${path}.versions`, "not a non-empty array");
  const versions: IndexVersion[] = [];
  raw.forEach((rv, i) => {
    let parsed: IndexVersion;
    try {
      parsed = version(rv, `${path}.versions[${i}]`, opts);
    } catch (e) {
      if (e instanceof DropVersion) return;
      throw e;
    }
    if (versions.some((o) => comparePackVersions(o.version, parsed.version) === 0))
      throw new Malformed(`${path}.versions[${i}].version`, `${parsed.version} appears twice`);
    versions.push(parsed);
  });
  return versions.length === 0 ? undefined : { id, name, description, license, source, versions };
}

/** Parses index.json's bytes. Only for bytes whose signature has verified (indexTrust.verifyIndex), so nothing else
 *  may call it. */
export function parseVerifiedIndex(bytes: Uint8Array, opts: ParseOptions): ParseResult {
  try {
    let doc: unknown;
    try {
      doc = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new Malformed("(document)", "not JSON");
    }
    if (!isRecord(doc)) throw new Malformed("(document)", "not an object");
    if (typeof doc.schema !== "number") throw new Malformed("schema", "not a number");
    if (doc.schema !== 1)
      return { refused: "this RetroPlug reads index schema 1; update RetroPlug to read this index" };
    const sequence = doc.sequence;
    if (typeof sequence !== "number" || !Number.isSafeInteger(sequence) || sequence < 0)
      throw new Malformed("sequence", "not a non-negative integer");
    if (!Array.isArray(doc.packs)) throw new Malformed("packs", "not an array");
    const packs: IndexEntry[] = [];
    doc.packs.forEach((p, i) => {
      const e = entry(p, `packs[${i}]`, opts);
      if (!e) return;
      if (packs.some((o) => o.id === e.id)) throw new Malformed(`packs[${i}].id`, `${e.id} appears twice`);
      packs.push(e);
    });
    return { index: { schema: 1, sequence, packs } };
  } catch (e) {
    if (e instanceof Malformed) return { refused: e.message };
    throw e;
  }
}
