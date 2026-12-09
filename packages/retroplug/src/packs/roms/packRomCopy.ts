// Copying a pack's ROM into the user's roms folder (docs/downloadable-packs-part6-design.md section 3): a pack's folder
// is never written to (its files are the pack's, replaced whole on an update), so a ROM picked from From Installed
// Packs is copied to <user data>/roms/<pack id>/ and the copy is what loads, saves beside and a project remembers.
import type { Backend } from "../../backend";
import { packHostInfo } from "../index/packHostInfo";
import { extension, stem } from "../../pathUtil";
import type { PackRomEntry } from "./packRomList";

/** The most bytes a pack ROM may hold (the build and the index check hold the same limit). */
const MAX_ROM_BYTES = 4194304;
/** How many names a ROM may take: `<name>`, `<name>-<version>`, then `<name>-<version>-2` up to `-9`. */
const CANDIDATES = 10;

/** The user's roms folder: beside the packs data root (<data>/../roms), or "" when there is none. */
export function romsRootOf(packsData: string): string {
  const data = packsData.replace(/[\\/]+$/, "");
  if (data === "") return "";
  const cut = Math.max(data.lastIndexOf("/"), data.lastIndexOf("\\"));
  if (cut < 0) return "";
  const parent = cut === 0 ? "" : data.slice(0, cut);
  return `${parent}/roms`;
}

/** romsRootOf(packHostInfo()?.data ?? ""). */
export function romsRoot(): string {
  return romsRootOf(packHostInfo()?.data ?? "");
}

export type RomCopy = { readonly path: string; readonly copied: boolean } | { readonly refused: string };

const same = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** The pack ROM's copy under <root>/<pack id>/: the first candidate (<name><ext>, <name>-<version><ext>, then
 *  <name>-<version>-2<ext> up to -9) holding the same bytes, else the first absent one, written. A candidate holding
 *  other bytes is never written. */
export function copyPackRom(
  files: Pick<Backend, "readFile" | "writeFileAtomic" | "fileExists">,
  root: string,
  pack: { readonly id: string; readonly version: string },
  rom: PackRomEntry,
): RomCopy {
  if (root === "") {
    return { refused: `there is no user data folder to copy ${rom.name} into (HOME or LOCALAPPDATA is unset)` };
  }
  const bytes = files.readFile(rom.path);
  if (bytes === null) return { refused: `${rom.path} cannot be read` };
  if (bytes.length === 0) return { refused: `${rom.path} is empty` };
  if (bytes.length > MAX_ROM_BYTES) return { refused: `${rom.path} is over ${MAX_ROM_BYTES} bytes` };

  const folder = `${root}/${pack.id}`;
  const base = stem(rom.path);
  const ext = extension(rom.path);
  const names = [`${base}${ext}`, `${base}-${pack.version}${ext}`];
  for (let n = 2; names.length < CANDIDATES; n++) names.push(`${base}-${pack.version}-${n}${ext}`);

  let firstAbsent: string | null = null;
  for (const name of names) {
    const path = `${folder}/${name}`;
    if (!files.fileExists(path)) {
      firstAbsent ??= path;
      continue;
    }
    const held = files.readFile(path);
    if (held !== null && same(held, bytes)) return { path, copied: false };
  }
  if (firstAbsent === null) return { refused: `every copy name for ${base}${ext} in ${folder} is taken` };
  if (!files.writeFileAtomic(firstAbsent, bytes)) return { refused: `${firstAbsent} cannot be written` };
  return { path: firstAbsent, copied: true };
}
