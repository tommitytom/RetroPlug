// The pack index, schema 1 (docs/downloadable-packs-part4a-plan.md, "The index format"). Validated by hand: the
// grammar is small, and a zod schema in the shell bundle buys nothing here. A field this client does not know is
// ignored, and so is an archive under a platform name it does not know, so a fifth platform cannot break an older
// client.
import { comparePackVersions, isIndexPackId, isPackVersion } from "./packVersion";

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

class Malformed extends Error {
  constructor(path: string, what: string) {
    super(`the index is malformed: ${path}: ${what}`);
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function str(o: Record<string, unknown>, key: string, path: string): string {
  const v = o[key];
  if (typeof v !== "string") throw new Malformed(`${path}.${key}`, "not a string");
  return v;
}

function archive(v: unknown, path: string, opts: ParseOptions): IndexArchive {
  if (!isRecord(v)) throw new Malformed(path, "not an object");
  const url = str(v, "url", path);
  const local = opts.allowLocal && url.startsWith("http://127.0.0.1:");
  if (!url.startsWith("https://") && !local) throw new Malformed(`${path}.url`, "not an https:// URL");
  const sha256 = str(v, "sha256", path);
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Malformed(`${path}.sha256`, "not 64 lowercase hex digits");
  const size = v.size;
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size <= 0)
    throw new Malformed(`${path}.size`, "not a positive integer");
  return { url, sha256, size };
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
  const archives: Record<string, IndexArchive> = {};
  for (const name of Object.keys(raw)) {
    const a = archive(raw[name], `${path}.archives.${name}`, opts);
    if ((INDEX_PLATFORMS as readonly string[]).includes(name)) archives[name] = a;
  }
  return { version: ver, apiLevel, archives };
}

function entry(v: unknown, path: string, opts: ParseOptions): IndexEntry {
  if (!isRecord(v)) throw new Malformed(path, "not an object");
  const id = str(v, "id", path);
  if (!isIndexPackId(id)) throw new Malformed(`${path}.id`, "not a pack id");
  const name = str(v, "name", path);
  const description = str(v, "description", path);
  const license = str(v, "license", path);
  const source = str(v, "source", path);
  if (!source.startsWith("https://")) throw new Malformed(`${path}.source`, "not an https:// URL");
  const raw = v.versions;
  if (!Array.isArray(raw) || raw.length === 0) throw new Malformed(`${path}.versions`, "not a non-empty array");
  const versions: IndexVersion[] = [];
  raw.forEach((rv, i) => {
    const parsed = version(rv, `${path}.versions[${i}]`, opts);
    if (versions.some((o) => comparePackVersions(o.version, parsed.version) === 0))
      throw new Malformed(`${path}.versions[${i}].version`, `${parsed.version} appears twice`);
    versions.push(parsed);
  });
  return { id, name, description, license, source, versions };
}

/** Parses index.json's bytes. Only for bytes whose signature has verified (indexTrust.verifyIndex). */
export function parseIndex(bytes: Uint8Array, opts: ParseOptions): ParseResult {
  try {
    let doc: unknown;
    try {
      doc = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new Malformed("(document)", "not JSON");
    }
    if (!isRecord(doc)) throw new Malformed("(document)", "not an object");
    if (doc.schema !== 1)
      return { refused: "this RetroPlug reads index schema 1; update RetroPlug to read this index" };
    const sequence = doc.sequence;
    if (typeof sequence !== "number" || !Number.isSafeInteger(sequence) || sequence < 0)
      throw new Malformed("sequence", "not a non-negative integer");
    if (!Array.isArray(doc.packs)) throw new Malformed("packs", "not an array");
    const packs = doc.packs.map((p, i) => entry(p, `packs[${i}]`, opts));
    return { index: { schema: 1, sequence, packs } };
  } catch (e) {
    if (e instanceof Malformed) return { refused: e.message };
    throw e;
  }
}
