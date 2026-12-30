// Pure systems-list logic: immutable ordering transforms over the live systems +
// the decision kernels the store composes. No Backend, no IO — so every rule (list
// ordering, sav-suffix ownership, the paired-sav override test, sibling-ROM pairing,
// focus fallback) is unit-testable in isolation. The store (systemsStore.ts) wires
// these to the Backend + the pure paths kernels on top.
//
// Ports: list ordering from the DSP handlers (PluginDSP.cpp:406-458); the
// assignSavSuffix ownership predicate; buildSystemFromPath's weakly_canonical
// "is this pick my sibling?" override test; findSiblingRom's candidate loop.

import { siblingSavPath, siblingRomCandidates } from "./savPaths";
import type { TrackedSlot } from "@retroplug/tracker/songCatalog";
import type { Platform, Core } from "./platform";
import type { CommonSettings } from "./systemSettings";
import type { RoleInstance } from "@retroplug/core/systemRoles";
import type { Provenance } from "./provenance";
import type { SystemResources } from "./graph/systemResources";

/** The per-system record TS owns. `savSuffix` + `savPath` (an override, `""` when the
 *  natural sibling is used) are the persistent identity. `platform` (what the ROM is) and
 *  `core` (the emulator running it) are the two orthogonal axes; `settings` are the universal
 *  per-system knobs; `roles` are the generic per-system roles (core-config "system" role +
 *  optional feature roles) — everything core/feature-specific lives here, not in fixed fields. */
export interface SystemEntry {
  id: number;
  platform: Platform;
  core: Core;
  romPath: string;
  savPath: string; // override; "" = derive from romPath + savSuffix
  savSuffix: number;
  embeddedRom: string; // "" unless a binary-baked ROM (e.g. "mgb")
  battery: boolean; // derived (not serialized): the cart has battery-backed save memory
  settings: CommonSettings;
  roles: RoleInstance[];
  /** The ROM's name a console that stages its ROM as a file takes its battery identity from (graph/systemResources.ts):
   *  its file's stem, or an embedded ROM's marker. Not serialized: it follows `romPath`/`embeddedRom`. */
  romName: string;
  /** The resources the node that places this system boots it from, as the store's pool holds them (not serialized):
   *  its ROM, and the seed its core starts with. Every boot puts its own, so a rebuild replaces both and a duplicate
   *  holds resources of its own. */
  resources: SystemResources;
  /** The saved song slot a work-RAM working song (smsggdj) came from, when known - see
   *  SystemsStore.noteSongSlot. Persisted, so a reopened session saves back over the same slot. */
  workingSlot?: TrackedSlot;
  /** Where each of `roles` sits in the order a save writes, index for index: set when a load moved a role ahead
   *  (RoleRepair.suggestedFirst), so the file keeps the order it had
   *  (docs/downloadable-packs-m3-design.md section 3). Absent: `roles` is that order. Not serialized. */
  savedOrder?: readonly number[];
  /** The role kinds it stores that had no registered type when it was first built (their construct hooks did not run
   *  then): a commit that registers one with a hook rebuilds it (SystemsStore.retryMissingRoles). A reset or duplicate
   *  keeps the mark, though it runs the hook of a kind registered by then, on the config as stored. Not serialized. */
  builtWithout?: readonly string[];
  /** The provenance the system was read with: what a save names for a role kind nothing registers now. Not
   *  rewritten here; buildConfig writes a fresh one. */
  provenance?: Provenance;
}

/** The live system with `id`, or undefined. */
export function findById(list: SystemEntry[], id: number): SystemEntry | undefined {
  return list.find((e) => e.id === id);
}

/** Append `entry` (add semantics). */
export function appendEntry(list: SystemEntry[], entry: SystemEntry): SystemEntry[] {
  return [...list, entry];
}

/** Drop the entry with `id`; survivors keep their ids and relative order. */
export function removeById(list: SystemEntry[], id: number): SystemEntry[] {
  return list.filter((e) => e.id !== id);
}

/** Swap the entry with `id` for `next`, preserving its slot index (load/replace/
 *  reload semantics). Returns the same array reference when `id` isn't present. */
export function replaceById(list: SystemEntry[], id: number, next: SystemEntry): SystemEntry[] {
  const idx = list.findIndex((e) => e.id === id);
  if (idx < 0) return list;
  const out = list.slice();
  out[idx] = next;
  return out;
}

/** `roles` in the order a save writes them (SystemEntry.savedOrder). */
export function inSavedOrder<T>(roles: readonly T[], savedOrder: readonly number[] | undefined): T[] {
  if (!savedOrder || savedOrder.length !== roles.length) return roles.slice();
  return roles
    .map((role, k) => ({ role, at: savedOrder[k] ?? k }))
    .sort((a, b) => a.at - b.at)
    .map((r) => r.role);
}

/** True when a live system for `romPath` already holds `suffix` — the `isOwned`
 *  predicate for nextFreeSavSuffix. Exact string match on romPath (as native does). */
export function isSuffixOwned(list: SystemEntry[], romPath: string, suffix: number): boolean {
  return list.some((e) => e.romPath === romPath && e.savSuffix === suffix);
}

/** Decide whether a picked `.sav` becomes a persisted savPath override. It does NOT
 *  when it's just this instance's natural sibling — equal (after canonicalize) to the
 *  suffix-N sibling OR the plain suffix-0 sibling; then the suffix mechanism owns the
 *  file and `""` is returned. A genuinely different file returns the raw pick. Mirrors
 *  buildSystemFromPath's weakly_canonical test. */
export function resolveSavOverride(
  romPath: string,
  suffix: number,
  pickedSav: string,
  canonicalize: (p: string) => string,
): string {
  if (!pickedSav) return "";
  const picked = canonicalize(pickedSav);
  const sibN = canonicalize(siblingSavPath(romPath, suffix));
  const sib0 = canonicalize(siblingSavPath(romPath, 0));
  return picked !== sibN && picked !== sib0 ? pickedSav : "";
}

/** The sibling ROM for a picked `.sav`: the first `siblingRomCandidates` path that
 *  both `exists` and `classify`es as a real ROM (not "unknown"), else null. The pure
 *  core of findSiblingRom; the store injects `exists`/`classify` from the Backend. */
export function pickSiblingRom(
  savPath: string,
  exists: (path: string) => boolean,
  classify: (path: string) => Platform | "unknown",
): string | null {
  for (const cand of siblingRomCandidates(savPath)) {
    if (exists(cand) && classify(cand) !== "unknown") return cand;
  }
  return null;
}

/** The focus after removing `removedId`: unchanged when a non-focused system went
 *  away, else the new front of `remaining` (or 0 when the list is now empty). */
export function nextFocusAfterRemove(
  remaining: SystemEntry[],
  removedId: number,
  focusedId: number,
): number {
  if (focusedId !== removedId) return focusedId;
  return remaining.length ? remaining[0].id : 0;
}

/** One slot of a project in save order: a live system, or a held one (a placeholder) at its slot number. */
export type Slot<L, H> = { live: L } | { held: H };

/** `live` and `held` merged into slots: each held entry at its `slot`, the live ones in order around them. Never loses
 *  an entry: a held slot past the end (which no edit leaves) goes last. */
export function mergeSlots<L, H extends { readonly slot: number }>(
  live: readonly L[],
  held: readonly H[],
): Slot<L, H>[] {
  const order = [...held].sort((a, b) => a.slot - b.slot);
  const out: Slot<L, H>[] = [];
  let next = 0;
  for (const h of order) {
    while (next < live.length && out.length < h.slot) out.push({ live: live[next++] });
    out.push({ held: h });
  }
  while (next < live.length) out.push({ live: live[next++] });
  return out;
}
