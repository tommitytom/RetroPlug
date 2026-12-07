// The pack listing (docs/downloadable-packs-m4a-design.md section 3): one row per pack id, which `pack list` prints
// and Settings > Packs draws (`src/packs/packSettings.ts`). Read from the host's pack state (__rp_packState:
// state.json's entries and every pack the process's table loaded), the native table's refusals and this module set's
// TS and Engine refusals (packStatus). A pack refused once per context collapses to one row, since rows are keyed by
// id.
import { nativeRefusalList, type NativeRefusal } from "./refusals";
import { packStatus } from "./loadPacks";

export interface InstalledEntry {
  readonly id: string;
  readonly active: string;
  readonly pending?: string;
  readonly remove?: boolean;
}

export interface LoadedEntry {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly dir: string;
  readonly origin: "installed" | "development";
  readonly overridesInstalled: boolean;
  readonly license?: string;
  readonly source?: string;
}

/** __rp_packState's answer. */
export interface NativePackState {
  readonly installed: readonly InstalledEntry[];
  readonly loaded: readonly LoadedEntry[];
  /** state.json did not read (corrupt, or a newer RetroPlug's). */
  readonly refused?: string;
}

export interface PackRow {
  readonly id: string;
  /** pack.json's name, for a pack this process loaded. */
  readonly name?: string;
  /** The version loaded; else the installed one; else the refused folder's. */
  readonly version?: string;
  readonly origin: "installed" | "development";
  readonly status: "loaded" | "refused" | "not loaded";
  readonly reason?: string;
  /** The folder it loaded from, or a refused development folder's. */
  readonly dir?: string;
  /** pack.json's licence and source, for a pack this process loaded. */
  readonly license?: string;
  readonly source?: string;
  /** The version state.json names for a development pack's id: installed, standing behind the development folder. */
  readonly installed?: string;
  /** Refused for its API level. */
  readonly needsUpdate?: boolean;
  /** A development pack standing in for an installed one. */
  readonly overridesInstalled?: boolean;
  /** The version the next launch switches to. */
  readonly pending?: string;
  /** Removed at the next launch. */
  readonly remove?: boolean;
  /** A newer version the cached index offers (`pack list` only; never fetched for it). */
  readonly update?: string;
}

/** A native refusal that names a folder. */
export interface FolderRefusal {
  readonly dir: string;
  readonly id: string;
  readonly reason: string;
}

export interface PackListing {
  readonly rows: readonly PackRow[];
  /** Every native refusal that names a folder, when any does. */
  readonly folders?: readonly FolderRefusal[];
  /** Why state.json did not read, when it did not. */
  readonly state?: string;
}

/** `o[k]` when `k` is an own key: a pack id such as `constructor` must not read the prototype. */
const own = (o: Readonly<Record<string, string>>, k: string): string | undefined =>
  Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined;

/** The rows, pure. Loaded packs in load order, then installed packs this process did not load, then refused folders
 *  of no other row's id. `ts` and `engine` are this module set's refusals by id. */
export function listingOf(
  state: NativePackState,
  native: ReadonlyMap<string, NativeRefusal>,
  ts: Readonly<Record<string, string>>,
  engine: Readonly<Record<string, string>>,
): PackRow[] {
  const installed = new Map(state.installed.map((e) => [e.id, e]));
  const waiting = (id: string): Partial<PackRow> => {
    const e = installed.get(id);
    return { ...(e?.pending ? { pending: e.pending } : {}), ...(e?.remove ? { remove: true } : {}) };
  };
  const refusal = (r: NativeRefusal): Pick<PackRow, "status" | "reason" | "needsUpdate"> => ({
    status: "refused",
    reason: r.reason,
    ...(r.needsUpdate ? { needsUpdate: true } : {}),
  });
  const rows: PackRow[] = [];
  const seen = new Set<string>();
  for (const p of state.loaded) {
    const reason = own(ts, p.id) ?? own(engine, p.id);
    const e = installed.get(p.id);
    rows.push({
      id: p.id,
      name: p.name,
      version: p.version,
      origin: p.origin,
      status: reason === undefined ? "loaded" : "refused",
      ...(reason !== undefined ? { reason } : {}),
      dir: p.dir,
      ...(p.license ? { license: p.license } : {}),
      ...(p.source ? { source: p.source } : {}),
      ...(p.overridesInstalled ? { overridesInstalled: true } : {}),
      ...(p.origin === "development" && e ? { installed: e.active } : {}),
      ...waiting(p.id),
    });
    seen.add(p.id);
  }
  for (const e of state.installed) {
    if (seen.has(e.id)) continue;
    const r = native.get(e.id);
    rows.push({ id: e.id, version: e.active, origin: "installed", status: "not loaded", ...(r ? refusal(r) : {}),
      ...waiting(e.id) });
    seen.add(e.id);
  }
  for (const [id, r] of native) {
    if (seen.has(id) || id === "state.json") continue;
    rows.push({ id, ...(r.version ? { version: r.version } : {}), origin: "development", ...refusal(r),
      ...(r.dir ? { dir: r.dir } : {}) });
    seen.add(id);
  }
  return rows;
}

interface StateHook {
  __rp_packState?: () => string;
}

/** This process's listing: the host's state and the refusals this module set has heard of. */
export function packListing(): PackListing {
  const hook = (globalThis as StateHook).__rp_packState;
  if (!hook) return { rows: [] };
  let state: NativePackState;
  try {
    state = JSON.parse(hook()) as NativePackState;
  } catch (e) {
    return { rows: [], state: `the host's pack state did not read: ${e instanceof Error ? e.message : String(e)}` };
  }
  const status = packStatus();
  const rows = listingOf(state, new Map(Object.entries(status.native)), status.refused, status.engine);
  const folders: FolderRefusal[] = nativeRefusalList()
    .filter((r) => r.dir !== undefined && r.dir !== "" && r.id !== "state.json")
    .map((r) => ({ dir: r.dir as string, id: r.id, reason: r.reason }));
  const listing: PackListing = {
    rows,
    ...(state.refused !== undefined ? { state: state.refused } : {}),
    ...(folders.length ? { folders } : {}),
  };
  return listing;
}
