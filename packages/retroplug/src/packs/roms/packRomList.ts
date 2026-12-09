// The ROMs the loaded packs carry (docs/downloadable-packs-part6-design.md section 3): each loaded pack's own pack.json
// read from its folder, its roms member parsed (packRoms.ts), and an entry kept only when its file and its licence
// file are in the folder. Pure over the rows and the file calls; the menu (ui/app/packRoms.ts) and `pack roms` read it.
import type { Backend } from "../../backend";
import type { PackRow } from "../packListing";
import { parsePackRoms, type PackRom } from "../packRoms";

export interface PackRomEntry extends PackRom {
  /** The ROM in the pack's folder. */
  readonly path: string;
}

export interface PackRomGroup {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly dir: string;
  readonly roms: readonly PackRomEntry[];
}

const inDir = (dir: string, rel: string): string => `${dir.replace(/[\\/]+$/, "")}/${rel}`;

function romsOf(dir: string, files: Pick<Backend, "readFile" | "fileExists">): PackRomEntry[] {
  const bytes = files.readFile(inDir(dir, "pack.json"));
  if (bytes === null) return [];
  let manifest: unknown;
  try {
    manifest = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return [];
  }
  if (typeof manifest !== "object" || manifest === null) return [];
  return parsePackRoms((manifest as { roms?: unknown }).roms)
    .filter((r) => files.fileExists(inDir(dir, r.file)) && files.fileExists(inDir(dir, r.licenseFile)))
    .map((r) => ({ ...r, path: inDir(dir, r.file) }));
}

/** The loaded packs' ROM groups, in the rows' order; a pack with no surviving entry has no group. */
export function packRomGroups(
  rows: readonly PackRow[],
  files: Pick<Backend, "readFile" | "fileExists">,
): PackRomGroup[] {
  const groups: PackRomGroup[] = [];
  for (const row of rows) {
    if (row.status !== "loaded" || row.dir === undefined) continue;
    const roms = romsOf(row.dir, files);
    if (roms.length === 0) continue;
    groups.push({ id: row.id, name: row.name ?? row.id, version: row.version ?? "", dir: row.dir, roms });
  }
  return groups;
}
