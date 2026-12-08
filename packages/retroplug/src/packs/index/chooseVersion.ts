// Which version of an index entry this host installs, and which installed packs have a newer one. Pure: the index is
// already verified and parsed (indexFormat.parseVerifiedIndex).
import { API_LEVEL } from "../../generated/apiLevel";
import type { PackRow } from "../packListing";
import { comparePackVersions } from "./packVersion";
import type {
  IndexArchive,
  IndexEntry,
  IndexVersion,
  PackIndex,
} from "./indexFormat";

export type Chosen =
  | { readonly version: string; readonly archive: IndexArchive }
  | { readonly refused: string };

/** The archive a version carries for a platform. An own-property lookup: the archives object came from JSON, and a
 *  platform named "constructor" must not find an inherited member. */
function archiveFor(
  v: IndexVersion,
  platform: string,
): IndexArchive | undefined {
  return Object.prototype.hasOwnProperty.call(v.archives, platform)
    ? v.archives[platform]
    : undefined;
}

const newestFirst = (versions: readonly IndexVersion[]): IndexVersion[] =>
  [...versions].sort((a, b) => comparePackVersions(b.version, a.version));

export function chooseVersion(
  entry: IndexEntry,
  want: string | undefined,
  platform: string,
): Chosen {
  if (platform === "") return { refused: "this platform has no pack archives" };
  const sorted = newestFirst(entry.versions);

  if (want !== undefined) {
    const v = sorted.find((o) => comparePackVersions(o.version, want) === 0);
    if (!v) return { refused: `${entry.id} has no version ${want}` };
    if (v.apiLevel !== API_LEVEL)
      return {
        refused: `${entry.id} ${v.version} needs API level ${v.apiLevel}, and this RetroPlug is ${API_LEVEL}`,
      };
    const archive = archiveFor(v, platform);
    if (!archive)
      return {
        refused: `${entry.id} ${v.version} has no archive for ${platform}`,
      };
    return { version: v.version, archive };
  }

  const fitting = sorted.filter((v) => v.apiLevel === API_LEVEL);
  if (fitting.length === 0) {
    const newest = sorted[0];
    const what = newest
      ? ` (the newest, ${newest.version}, needs level ${newest.apiLevel})`
      : "";
    return {
      refused: `${entry.id} has no version for API level ${API_LEVEL}${what}`,
    };
  }
  for (const v of fitting) {
    const archive = archiveFor(v, platform);
    if (archive) return { version: v.version, archive };
  }
  return { refused: `${entry.id} has no archive for ${platform}` };
}

/** id to the newest fitting version newer than the given one, for each given id the index carries. The caller passes
 *  each installed pack's newer of its active and pending versions. */
export function updatesFor(
  index: PackIndex,
  installed: readonly { id: string; version: string }[],
  platform: string,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const have of installed) {
    const entry = index.packs.find((p) => p.id === have.id);
    if (!entry) continue;
    const chosen = chooseVersion(entry, undefined, platform);
    if ("refused" in chosen) continue;
    if (comparePackVersions(chosen.version, have.version) > 0)
      out.set(have.id, chosen.version);
  }
  return out;
}

/** The installed packs and the version each counts at: the newer of the active and the pending one, a development
 *  row standing for the installed version behind it. Rows marked for removal are left out. */
export function installedVersions(rows: readonly PackRow[]): { id: string; version: string }[] {
  const out: { id: string; version: string }[] = [];
  for (const r of rows) {
    if (r.remove) continue;
    const active = r.origin === "installed" ? r.version : r.installed;
    if (active === undefined) continue;
    const newer = r.pending !== undefined && comparePackVersions(r.pending, active) > 0 ? r.pending : active;
    out.push({ id: r.id, version: newer });
  }
  return out;
}
