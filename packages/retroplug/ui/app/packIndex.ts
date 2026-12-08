// Settings > Packs' index state: the fetched index, the download in flight and the actions that move them. One module
// state per context, replaced (never mutated) on each change so a snapshot compares by identity. No React and nothing
// that imports it: the pure tier drives this directly, and usePackStatus.ts is the hook over it.
import { downloadPack, type DownloadPackResult } from "../../src/packs/index/downloadPack";
import { downloadSet, type DownloadSetResult } from "../../src/packs/index/downloadSet";
import type { PackIndex } from "../../src/packs/index/indexFormat";
import type { SetMember } from "../../src/packs/resolve/resolve";
import { fetchIndex, readCachedIndexInfo } from "../../src/packs/index/fetchIndex";
import { setOfferExtensions } from "../../src/packs/resolve/offerExtensions";
import { chooseVersion } from "../../src/packs/index/chooseVersion";
import { packHostInfo } from "../../src/packs/index/packHostInfo";
import { indexUpdates, percentOf, type DownloadState, type IndexState } from "../../src/packs/packIndexPage";
import { currentPackListing, forgetPackListing } from "./packActions";

export interface PackIndexSnapshot {
  readonly s: IndexState;
  readonly version: number; // rises on every change
}

let state: PackIndexSnapshot = { s: { checking: false }, version: 0 };
const listeners = new Set<() => void>();
let launchChecked = false;
let inFlight: Promise<void> | undefined;

/** The extensions of the console rules of each entry's version this host would install (an entry with no fitting
 *  version adds nothing), lowercase and without repeats. */
function indexExtensions(index: PackIndex | undefined): string[] {
  const out: string[] = [];
  if (index === undefined) return out;
  const platform = packHostInfo()?.platform ?? "";
  for (const entry of index.packs) {
    const chosen = chooseVersion(entry, undefined, platform);
    if ("refused" in chosen) continue;
    const version = entry.versions.find((v) => v.version === chosen.version);
    for (const rule of version?.romRules ?? []) {
      for (const ext of rule.extensions) {
        const e = ext.toLowerCase();
        if (!out.includes(e)) out.push(e);
      }
    }
  }
  return out;
}

function publish(next: IndexState): void {
  state = { s: next, version: state.version + 1 };
  setOfferExtensions(indexExtensions(next.index));
  for (const l of [...listeners]) l();
}

/** The current state: a new object after every change. */
export function snapshot(): PackIndexSnapshot {
  return state;
}

/** Call `fn` after every change; returns the unsubscribe. */
export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Fetch the index now (the network, falling back to the verified cache). While a check runs, that check's promise. */
export function checkNow(): Promise<void> {
  if (inFlight !== undefined) return inFlight;
  const run: Promise<void> = runCheck().finally(() => {
    if (inFlight === run) inFlight = undefined;
  });
  inFlight = run;
  return run;
}

async function runCheck(): Promise<void> {
  publish({ ...state.s, checking: true });
  const r = await fetchIndex();
  const { index: _i, at: _a, offline: _o, refusal: _r, ...rest } = state.s;
  if ("refused" in r) {
    // The refusal replaces the answer: a held index from an earlier check is no longer one to install from.
    publish({ ...rest, checking: false, refusal: r.refused });
    return;
  }
  const at = r.fetched === "cache" ? (r.savedAt ?? Date.now()) : Date.now();
  const answer: IndexState = { ...rest, checking: false, index: r.index, at };
  publish(r.offline !== undefined ? { ...answer, offline: r.offline } : answer);
}

/** Show the cached index without a request (the page opened). A no-op while a check runs or an index is held, and
 *  its answer is dropped if the state moved while it read. A held refusal becomes the cached copy's offline reason. */
export async function loadCached(): Promise<void> {
  if (state.s.checking || state.s.index !== undefined) return;
  const seen = state.version;
  const cached = await readCachedIndexInfo();
  if (!cached || state.version !== seen) return;
  const { refusal, ...rest } = state.s;
  publish({ ...rest, index: cached.index, at: cached.savedAt, ...(refusal !== undefined ? { offline: refusal } : {}) });
}

/** The held index, else the one an in-flight check lands, else the cached one (never the network). */
export async function heldOrCached(): Promise<PackIndex | undefined> {
  if (state.s.index !== undefined) return state.s.index;
  if (inFlight === undefined) await loadCached();
  // A check that started while the cache was read dropped its answer: wait for that check instead.
  if (state.s.index === undefined && inFlight !== undefined) await inFlight;
  return state.s.index;
}

async function download(id: string, want: string | undefined): Promise<DownloadPackResult> {
  const s = state.s;
  if (s.index === undefined) return { refused: "check for packs first" };
  if (s.download !== undefined) return { refused: "a download is already running" };
  const index = s.index;
  const entry = index.packs.find((p) => p.id === id);
  if (!entry) return { refused: `the index has no pack named ${id}` };
  const chosen = chooseVersion(entry, want, packHostInfo()?.platform ?? "");
  if ("refused" in chosen) return chosen;
  const version = chosen.version;
  let percent = 0;
  const shown = (): DownloadState => ({ ids: [id], id, name: entry.name, version, percent, member: 1, of: 1 });
  try {
    publish({ ...s, download: shown() });
    const answer = await downloadPack(id, want, {
      index,
      onProgress: (done, size) => {
        const p = percentOf(done, size);
        if (p === percent) return;
        percent = p;
        publish({ ...state.s, download: shown() });
      },
    });
    if (!("refused" in answer)) forgetPackListing();
    return answer;
  } finally {
    const { download: _d, ...rest } = state.s;
    publish(rest);
  }
}

/** Install a resolved set's members, providers first, through downloadSet with the held index. Refuses with no
 *  index ("check for packs first") and while a download runs ("a download is already running"). */
export async function installMembers(members: readonly SetMember[]): Promise<DownloadSetResult | { refused: string }> {
  const s = state.s;
  if (s.index === undefined) return { refused: "check for packs first" };
  if (s.download !== undefined) return { refused: "a download is already running" };
  if (members.length === 0) return { installed: [] };
  const index = s.index;
  const ids = members.map((m) => m.id);
  let at: { m: SetMember; i: number } = { m: members[0], i: 0 };
  let percent = 0;
  const show = (): void => {
    const { m, i } = at;
    publish({
      ...state.s,
      download: { ids, id: m.id, name: m.name, version: m.version, percent, member: i + 1, of: members.length },
    });
  };
  try {
    show();
    return await downloadSet(members, {
      index,
      onMember: (m, i) => {
        at = { m, i };
        percent = 0;
        if (i > 0) show();
      },
      onProgress: (done, size) => {
        const p = percentOf(done, size);
        if (p === percent) return;
        percent = p;
        show();
      },
      onInstalled: () => forgetPackListing(),
    });
  } finally {
    const { download: _d, ...rest } = state.s;
    publish(rest);
  }
}

/** Install the newest fitting version of `id` from the held index. */
export function install(id: string): Promise<DownloadPackResult> {
  return download(id, undefined);
}

/** Install the version the held index offers as an update to the installed `id`. */
export async function update(id: string): Promise<DownloadPackResult> {
  const s = state.s;
  if (s.index === undefined) return { refused: "check for packs first" };
  if (s.download !== undefined) return { refused: "a download is already running" };
  const want = indexUpdates(s.index, currentPackListing().rows, packHostInfo()?.platform ?? "").get(id);
  if (want === undefined) return { refused: `the index has no update for ${id}` };
  return download(id, want);
}

/** One check after the first mount when Settings > Packs' launch setting is on; later calls in this context do
 *  nothing. */
export function launchCheck(config: { readonly packs: { readonly checkUpdatesAtLaunch: boolean } }): void {
  if (launchChecked) return;
  launchChecked = true;
  if (config.packs.checkUpdatesAtLaunch) void checkNow();
}

/** Test only: the state, its version, the listeners, the launch flag and the check in flight back to a fresh
 *  context. */
export function resetPackIndexForTest(): void {
  state = { s: { checking: false }, version: 0 };
  listeners.clear();
  launchChecked = false;
  inFlight = undefined;
  setOfferExtensions([]);
}
