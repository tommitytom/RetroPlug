// Settings > Packs' index state: the fetched index, the download in flight and the actions that move them. One module
// state per context, replaced (never mutated) on each change so a snapshot compares by identity. No React and nothing
// that imports it: the pure tier drives this directly, and usePackStatus.ts is the hook over it.
import { downloadPack, type DownloadPackResult } from "../../src/packs/index/downloadPack";
import { fetchIndex, readCachedIndexInfo } from "../../src/packs/index/fetchIndex";
import { chooseVersion } from "../../src/packs/index/chooseVersion";
import { packHostInfo } from "../../src/packs/index/packHostInfo";
import { indexUpdates, percentOf, type IndexState } from "../../src/packs/packIndexPage";
import { currentPackListing, forgetPackListing } from "./packActions";

export interface PackIndexSnapshot {
  readonly s: IndexState;
  readonly version: number; // rises on every change
}

let state: PackIndexSnapshot = { s: { checking: false }, version: 0 };
const listeners = new Set<() => void>();
let launchChecked = false;

function publish(next: IndexState): void {
  state = { s: next, version: state.version + 1 };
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

/** Fetch the index now (the network, falling back to the verified cache). A no-op while a check runs. */
export async function checkNow(): Promise<void> {
  if (state.s.checking) return;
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
  publish({ ...s, download: { id, version, percent } });
  try {
    const answer = await downloadPack(id, want, {
      index,
      onProgress: (done, size) => {
        const p = percentOf(done, size);
        if (p === percent) return;
        percent = p;
        publish({ ...state.s, download: { id, version, percent } });
      },
    });
    if (!("refused" in answer)) forgetPackListing();
    return answer;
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

/** Test only: the state, its version, the listeners and the launch flag back to a fresh context. */
export function resetPackIndexForTest(): void {
  state = { s: { checking: false }, version: 0 };
  listeners.clear();
  launchChecked = false;
}
