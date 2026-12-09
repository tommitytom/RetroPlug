// The Available page's model (Settings > Packs): the fetched index, the pack listing and the download in flight, as
// the text and rows the menu draws. Pure: no hooks, no tjs, and the clock is passed in.
import type { PackIndex } from "./index/indexFormat";
import { chooseVersion, installedVersions, updatesFor } from "./index/chooseVersion";
import { plain } from "./index/text";
import type { PackListing } from "./packListing";

export interface DownloadState {
  readonly ids: readonly string[]; // every member of the set being installed, in order
  readonly id: string; // the member downloading now
  readonly name: string; // its name in the index
  readonly version: string;
  readonly percent: number; // 0..100
  readonly member: number; // 1-based position of `id` in the set
  readonly of: number; // the set's size
}

export interface IndexState {
  readonly index?: PackIndex;
  readonly at?: number; // ms since epoch: when the index was fetched or cached
  readonly offline?: string; // set when the answer came from the cache after a failed fetch
  readonly refusal?: string; // set when there is no usable index
  readonly checking: boolean;
  readonly download?: DownloadState;
}

export interface AvailableRow {
  readonly id: string;
  readonly label: string; // "<name> <version>" or "<name>"
  readonly details: readonly string[]; // description, "License: ...", "Source: ..."
  readonly version?: string; // the version Install would install
  readonly reason?: string; // why none fits, when no version
  readonly percent?: number; // while its download runs
}

export interface IndexPage {
  readonly state: string; // the set-avail-state text
  /** Empty when the index offers nothing: the menu shows `(Nothing Available)`. */
  readonly available: readonly AvailableRow[];
  readonly updates: ReadonlyMap<string, string>; // installed id -> newer version
  readonly busy: boolean; // checking or downloading
  /** The download in flight (a pack's update or an install set), for the progress rows. */
  readonly download?: DownloadState;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const unit = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "less than a minute", "5 minutes", "2 hours", "3 days". A negative age (a clock or mtime in the future) reads as
 *  less than a minute. */
export function ageText(ms: number): string {
  if (ms < MINUTE) return "less than a minute";
  if (ms < HOUR) return unit(Math.floor(ms / MINUTE), "minute");
  if (ms < DAY) return unit(Math.floor(ms / HOUR), "hour");
  return unit(Math.floor(ms / DAY), "day");
}

/** Whole percent of `done` in `size`, clamped to 0..100; a zero or negative size is 0. */
export function percentOf(done: number, size: number): number {
  if (!(size > 0)) return 0;
  return Math.min(100, Math.max(0, Math.floor((done * 100) / size)));
}

/** The progress row's text: once the archive is complete the hash check and install still run. A set of more than
 *  one names the member and its place. */
export function progressText(d: DownloadState): string {
  if (d.percent >= 100) return "Installing...";
  const name = plain(d.name);
  return d.of > 1 ? `Downloading ${name} (${d.member} of ${d.of}) ${d.percent}%` : `Downloading ${name} ${d.percent}%`;
}

function stateText(s: IndexState, now: number): string {
  if (s.checking) return "Index: checking...";
  if (s.refusal !== undefined) return `Index: ${plain(s.refusal)}`;
  if (s.index === undefined) return "Index: not checked yet";
  const age = s.at === undefined ? 0 : now - s.at;
  return `Index: checked ${ageText(age)} ago${s.offline !== undefined ? ` (offline: ${plain(s.offline)})` : ""}`;
}

/** id to the newer version the index offers, for each installed pack. A development-only row counts its installed copy,
 *  which stays behind the folder: no Update is offered on it. */
export function indexUpdates(index: PackIndex, rows: PackListing["rows"], platform: string): Map<string, string> {
  return updatesFor(index, installedVersions(rows.filter((r) => r.origin === "installed")), platform);
}

export function indexPage(s: IndexState, listing: PackListing, platform: string, now: number): IndexPage {
  const known = new Set(listing.rows.map((r) => r.id));
  const available: AvailableRow[] = [];
  let updates: ReadonlyMap<string, string> = new Map();

  if (s.index !== undefined) {
    for (const e of s.index.packs) {
      if (known.has(e.id)) continue;
      const name = plain(e.name);
      const details = [plain(e.description), `License: ${plain(e.license)}`, `Source: ${plain(e.source)}`];
      const chosen = chooseVersion(e, undefined, platform);
      if (!("refused" in chosen)) {
        const roms = e.versions.find((v) => v.version === chosen.version)?.roms ?? [];
        for (const r of roms) details.push(`ROM: ${plain(r.name)} (${plain(r.license)})`);
      }
      const percent = s.download?.ids.includes(e.id) ? s.download.percent : undefined;
      const base = "refused" in chosen
        ? { id: e.id, label: name, details, reason: plain(chosen.refused) }
        : { id: e.id, label: `${name} ${chosen.version}`, details, version: chosen.version };
      available.push(percent === undefined ? base : { ...base, percent });
    }
    updates = indexUpdates(s.index, listing.rows, platform);
  }

  return {
    state: stateText(s, now),
    available,
    updates,
    busy: s.checking || s.download !== undefined,
    ...(s.download !== undefined ? { download: s.download } : {}),
  };
}
