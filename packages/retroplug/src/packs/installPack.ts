// Installing and removing packs (docs/downloadable-packs-m4a-design.md sections 2 and 3): `pack install` and
// `pack remove`, and Settings > Packs (ui/app/packActions.ts), which also keeps a pack marked for removal. Native
// checks and unpacks the archive and records it in state.json (__rp_packInstall, host/packs/PackInstall); a pack
// this process has not loaded takes effect now, native loading the folder as an installed pack and this module set's
// loader then loading its halves (finishLiveLoad). One this process has loaded takes effect at the next launch: native
// code is never unloaded, and a context caches a pack's halves by name.
// A pack that installs and is then refused at its load stays installed, and the answer carries the load's refusal.
import { finishLiveLoad, type LoadPackNowResult } from "./loadPackNow";
import type { HalfBuilder } from "./loadPacks";
import type { HalfKind } from "./packHost";
import { packStatusChanged } from "./refusals";

interface Installed {
  readonly id: string;
  readonly version: string;
  /** The version folder it was unpacked into. */
  readonly dir: string;
}

export type InstallPackResult =
  | { readonly refused: string }
  | (Installed & { readonly takesEffect: "now"; readonly load: LoadPackNowResult })
  | (Installed & { readonly takesEffect: "restart"; readonly loadedVersion?: string });

export type RemovePackResult = { readonly removed: string } | { readonly refused: string };

export type KeepPackResult = { readonly kept: string } | { readonly refused: string };

interface InstallHooks {
  __rp_packInstall?: (file: string, id?: string, version?: string) => string;
  __rp_packRemove?: (id: string) => string;
  __rp_packKeep?: (id: string) => string;
}

const hooks = (): InstallHooks => globalThis as InstallHooks;
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Install the `.rppack` at `file`. Never rejects: a refusal is the answer. `builders` as loadPackNow's.
 *  `expect` is the id and version an index promised the archive is; native refuses an archive that is not that,
 *  before writing anything. */
export async function installPack(
  file: string,
  builders?: Partial<Record<HalfKind, HalfBuilder>>,
  expect?: { readonly id: string; readonly version: string },
): Promise<InstallPackResult> {
  const hook = hooks().__rp_packInstall;
  if (!hook) return { refused: "this host installs no pack" };
  let answer: InstallPackResult;
  try {
    answer = JSON.parse(expect ? hook(file, expect.id, expect.version) : hook(file)) as InstallPackResult;
  } catch (e) {
    return { refused: `the host's install failed: ${message(e)}` };
  }
  if ("refused" in answer) return answer;
  if (answer.takesEffect === "restart") {
    packStatusChanged();
    return answer;
  }
  return { ...answer, load: await finishLiveLoad(answer.load, builders) };
}

/** Remove `id` at the next launch. */
export function removePack(id: string): RemovePackResult {
  const hook = hooks().__rp_packRemove;
  if (!hook) return { refused: "this host removes no pack" };
  let answer: RemovePackResult;
  try {
    answer = JSON.parse(hook(id)) as RemovePackResult;
  } catch (e) {
    return { refused: `the host's remove failed: ${message(e)}` };
  }
  if ("removed" in answer) packStatusChanged();
  return answer;
}

/** Cancel `id`'s removal at the next launch (Settings > Packs' Keep). Every launch settles, so this reaches a removal
 *  only in a process that has not launched since it was marked; the CLI has no keep for that reason. */
export function keepPack(id: string): KeepPackResult {
  const hook = hooks().__rp_packKeep;
  if (!hook) return { refused: "this host keeps no pack" };
  let answer: KeepPackResult;
  try {
    answer = JSON.parse(hook(id)) as KeepPackResult;
  } catch (e) {
    return { refused: `the host's keep failed: ${message(e)}` };
  }
  if ("kept" in answer) packStatusChanged();
  return answer;
}
