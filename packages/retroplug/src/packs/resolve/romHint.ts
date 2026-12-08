// The line a failed session prints for a ROM nothing installed opens: the pack the cached index says would. It never
// fetches (readCachedIndex reads the cache only) and never rejects.
import { readCachedIndex, type IndexOptions } from "../index/fetchIndex";
import { resolveContext } from "./context";
import { fileRangeReader } from "./fileReader";
import { packsForRom, type RomAnswer, type RomMatch } from "./resolve";

export async function romPackHint(path: string, opts?: IndexOptions): Promise<string> {
  const lookup = `no installed pack opens ${path}; retroplug-cli pack for-rom ${path} looks it up in the pack index`;
  try {
    const index = await readCachedIndex(opts);
    if (!index) return lookup;
    const reader = fileRangeReader(path);
    let answer: RomAnswer;
    try {
      answer = await packsForRom(index, resolveContext(), path, reader);
    } finally {
      await reader.close();
    }
    const all: readonly RomMatch[] = [...answer.carts, ...answer.consoles];
    const match: RomMatch | undefined = all.find((m) => "members" in m.set) ?? all[0];
    if (!match) return `no installed pack opens ${path}, and the cached pack index has none that does`;
    const name = index.packs.find((p) => p.id === match.id)?.name ?? match.id;
    return `${name} can open it: retroplug-cli pack install ${match.id}`;
  } catch {
    return lookup;
  }
}
