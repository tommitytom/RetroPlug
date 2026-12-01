// Where a pack was refused, as this module set hears of it (docs/downloadable-packs-m3-design.md section 5): the native
// table's refusals (__rp_packRefusals: an API level, no library for this platform, discovery, and the TS loaders'
// reports), this set's TS loader's, and this context's Engine's (every setGraph answer's refusedPacks). What a
// placeholder's card and a missing role's row read, and Settings > Packs after them. Imports nothing, so the
// loader, the graph and the needs can all read it.

/** A refusal as the native table answers it. */
export interface NativeRefusal {
  readonly id: string;
  readonly reason: string;
  /** The refused folder's version, when it is a `<id>/<version>` folder. */
  readonly version?: string;
  /** Refused for its API level. */
  readonly needsUpdate?: boolean;
  /** The refused folder, when the refusal names one. */
  readonly dir?: string;
}

interface RefusalHooks {
  __rp_packRefusals?: () => string;
}

let native: Map<string, NativeRefusal> | null = null;
let nativeList: NativeRefusal[] = [];
const ts = new Map<string, string>();
const engine = new Map<string, string>();

function readNative(): Map<string, NativeRefusal> {
  if (!native) {
    native = new Map();
    nativeList = [];
    const hook = (globalThis as RefusalHooks).__rp_packRefusals;
    if (hook) {
      try {
        const list: unknown = JSON.parse(hook());
        if (!Array.isArray(list)) throw new Error("the answer is not a list");
        for (const r of list as NativeRefusal[]) native.set(r.id, r);
        nativeList = list as NativeRefusal[];
      } catch (e) {
        native = new Map();
        nativeList = [];
        console.warn(`[packs] the host's refusal list did not read: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  return native;
}

/** The native table's refusals by pack id (the last for an id wins), read once and again after a live load. */
export function nativeRefusals(): ReadonlyMap<string, NativeRefusal> {
  return readNative();
}

/** Every native refusal in the table's order, two of one id included: Settings > Packs matches a development folder to
 *  its own refusal by `dir`. */
export function nativeRefusalList(): readonly NativeRefusal[] {
  readNative();
  return nativeList;
}

/** Read the native refusals again at the next ask (a live load may have added one). */
export function forgetNativeRefusals(): void {
  native = null;
  nativeList = [];
}

/** The TS loader's refusal of `id` (src/packs/loadPacks.ts calls this from its refuse). */
export function noteTsRefusal(id: string, reason: string): void {
  ts.set(id, reason);
}

/** `id` is to be tried again (a live load of it): its TS refusal is stale, and the native ones are read again. */
export function forgetRefusalsOf(id: string): void {
  ts.delete(id);
  forgetNativeRefusals();
}

const loadedIds = new Set<string>();

/** `id` loaded in this module set: a native or TS refusal under it is another folder's or an earlier attempt's, and
 *  no longer says anything about a need of it (statusOf). */
export function noteLoadedPack(id: string): void {
  loadedIds.add(id);
}

export function isLoadedPack(id: string): boolean {
  return loadedIds.has(id);
}

export function tsRefusals(): ReadonlyMap<string, string> {
  return ts;
}

/** An Engine's refusals as a setGraph answer lists them. Recorded only: a publish is under way, so nothing is told. */
export function noteEngineRefusals(list: readonly { readonly id: string; readonly reason: string }[]): void {
  for (const { id, reason } of list) engine.set(id, reason);
}

export function engineRefusals(): ReadonlyMap<string, string> {
  return engine;
}

let revision = 0;

/** How many times the status has moved: Settings > Packs re-reads its listing when this changes, and App re-renders on
 *  it (ui/app/usePackStatus.ts). */
export function packStatusRevision(): number {
  return revision;
}

const listeners = new Set<() => void>();

/** Call `listener` when the packs' status moves outside a registry commit (a live load answered: a pack loaded or
 *  refused natively). Returns the unsubscribe. */
export function subscribePackStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The status moved: the native refusals are read again, and every listener told (a listener's throw is reported). */
export function packStatusChanged(): void {
  revision++;
  forgetNativeRefusals();
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (e) {
      console.warn(`[packs] a status listener threw: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
