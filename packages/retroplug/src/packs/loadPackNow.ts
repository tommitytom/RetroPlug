// The live load (docs/downloadable-packs-m3-design.md section 7): one development pack folder loaded now, a development
// and test hook that Settings > Packs' Add Folder... calls (`pack install` reaches finishLiveLoad through its hook).
// Native loads the folder into the process's table (__rp_packLoadNow: PackTable::load, every Engine registering it at
// its next setGraph, a kinds part waiting for the next launch as M2f decided); on a load this module set's loader runs
// again with the builders it has loaded with, which loads only the new pack's parts, and the registry commit
// re-resolves the open project (ProjectStore.reresolve). The status listeners hear of a refusal, or of a load that
// committed nothing, too, so a placeholder waiting for the pack shows it refused. `{ loaded }` is the answer once TS
// accepted the pack as well: a pack native loaded that this module set then refuses (its app part throws, its manifest
// does not hold, it ran past the load budget) answers `{ refused }` with the TS reason. An install's hook loads
// natively itself, as an installed pack, and hands its answer to `finishLiveLoad`.
//
// A pack refused in TS is tried again: its refusal is forgotten before the loader runs. Limits that stay, all of the
// host's: QuickJS-ng caches a module by its import name (`pack:<id>/<part>`) in the context's `loaded_modules`. A part
// that compiled and resolved stays cached for the context's life; a part whose body threw is cached with its
// rejection, so a later import rejects with the old error. A pack.json fix is never re-read, since the same folder
// answers the `LoadedPack` the table already holds (PackTable::loadLocked's same-folder branch). A pack refused for
// running past the load budget stays out of `__rp_packList` for the process. Only a part that failed to compile, or
// whose import the contract guard refused, picks up new code on a retry; the rest take a restart.
import { APP_BUILDERS, forgetRefused, loadedBuilders, loadPacks, packStatus, type PartBuilder } from "./loadPacks";
import { nativePackHost, type PartKind } from "./packHost";
import { forgetNativeRefusals, packStatusChanged } from "./refusals";

/** Load the pack whose version folder is `dir` into this session now (docs/downloadable-packs-m3-design.md section 7):
 *  the next system booted sees what it provides, and an open project's placeholders it provides come alive. Resolves to
 *  `{ loaded: <pack id> }` once the host and this session's loader both took the pack, or `{ refused: <why> }` (the
 *  host's refusal, or this session's loader's for a part that throws, a manifest that does not hold or a load past its
 *  budget); never rejects. The Node addon's SDK loads no pack and answers a
 *  refusal. */
export type LoadPackNowResult = { loaded: string } | { refused: string };

interface LiveLoadHook {
  __rp_packLoadNow?: (dir: string) => string;
}

/** Load the pack whose version folder is `dir` now. Never rejects: a refusal is the answer. `builders` defaults to the
 *  ones this module set has loaded with (the control plane's, the UI's once its editor loaded them, a CLI session's),
 *  or the control plane's before any load. */
export async function loadPackNow(
  dir: string,
  builders?: Partial<Record<PartKind, PartBuilder>>,
): Promise<LoadPackNowResult> {
  const hook = (globalThis as LiveLoadHook).__rp_packLoadNow;
  if (!hook) return { refused: "this host loads no pack live" };
  let answer: LoadPackNowResult;
  try {
    answer = JSON.parse(hook(dir)) as LoadPackNowResult;
  } catch (e) {
    return { refused: `the host's live load failed: ${e instanceof Error ? e.message : String(e)}` };
  }
  return finishLiveLoad(answer, builders);
}

/** What a live load does once native answered (loadPackNow's hook, or an install's, which loads the folder natively as
 *  an installed pack): a refusal moves the status; a load runs this module set's loader with the builders it has
 *  loaded with, and answers loaded only once TS took the pack too. Never rejects. */
export async function finishLiveLoad(
  answer: LoadPackNowResult,
  builders?: Partial<Record<PartKind, PartBuilder>>,
): Promise<LoadPackNowResult> {
  if ("refused" in answer) {
    packStatusChanged();
    return answer;
  }
  const partsBefore = packStatus().loaded[answer.loaded]?.length ?? 0;
  forgetRefused(answer.loaded);
  await loadPacks(nativePackHost(), builders ?? loadedBuilders() ?? APP_BUILDERS);
  // A load that committed a part has scheduled the re-resolve through the registry's commit; one that committed
  // nothing (the folder was already loaded, or TS refused the pack again) moves only the status.
  const status = packStatus();
  // Forgotten just above, so a refusal now is this attempt's.
  const refusedNow = status.refused[answer.loaded];
  if (refusedNow !== undefined || (status.loaded[answer.loaded]?.length ?? 0) === partsBefore) packStatusChanged();
  return refusedNow !== undefined ? { refused: refusedNow } : answer;
}

const loadedParts = (): number => Object.values(packStatus().loaded).reduce((n, parts) => n + parts.length, 0);

/** A plugin instance catching up with the process's table after a live load in another instance
 *  (docs/downloadable-packs-m5d-design.md section 1): this module set's loader again, with no native load, which loads
 *  only the parts of packs the table holds and this module set has not loaded or refused. A commit schedules the
 *  re-resolve; a catch-up that committed nothing moves the status, since the table moved for a refusal the
 *  placeholders and Settings > Packs should read. Never rejects. */
export async function catchUpPacks(builders?: Partial<Record<PartKind, PartBuilder>>): Promise<void> {
  forgetNativeRefusals();
  const before = loadedParts();
  const refusedBefore = Object.keys(packStatus().refused).length;
  await loadPacks(nativePackHost(), builders ?? loadedBuilders() ?? APP_BUILDERS);
  // A pack refused beside one that committed still reaches the status listeners.
  if (loadedParts() === before || Object.keys(packStatus().refused).length > refusedBefore) packStatusChanged();
}

/** `builders` without the UI's parts. A catch-up another instance's editor drives runs while that editor's LVGL
 *  instance is current, so this instance's `ui` and `views` parts are not imported then; each editor mount
 *  loads whatever of them this module set lacks (loadUiPacks). */
export function withoutUiParts(
  builders: Partial<Record<PartKind, PartBuilder>>,
): Partial<Record<PartKind, PartBuilder>> {
  const { ui: _ui, views: _views, ...rest } = builders;
  return rest;
}
