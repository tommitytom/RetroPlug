// Install a resolved set: downloadPack per member, in order, sharing one verified index.
import type { InstallPackResult } from "../installPack";
import type { SetMember } from "../resolve/resolve";
import { downloadPack } from "./downloadPack";
import type { PackIndex } from "./indexFormat";

export type DownloadSetResult = {
  readonly installed: readonly Exclude<InstallPackResult, { refused: string }>[];
  readonly refused?: string;
};

/** Stops at the first refusal; an install whose live load was refused counts as one, since a provider that did not
 *  load leaves its dependants unloadable. `installed` is each member's install result, in order. `opts.index` must
 *  come from fetchIndex or readCachedIndex. Never rejects: a refusal is the answer. */
export async function downloadSet(
  members: readonly SetMember[],
  opts: Parameters<typeof downloadPack>[2] & {
    readonly index: PackIndex;
    readonly onMember?: (member: SetMember, i: number) => void;
    /** Called as each member lands, before a refused live load stops the set. */
    readonly onInstalled?: (
      member: SetMember,
      result: Exclude<InstallPackResult, { refused: string }>,
      i: number,
    ) => void;
  },
): Promise<DownloadSetResult> {
  const { onMember, onInstalled, ...pack } = opts;
  const installed: Exclude<InstallPackResult, { refused: string }>[] = [];
  for (let i = 0; i < members.length; i++) {
    const m = members[i];
    if (opts.signal?.aborted) return { installed, refused: `${m.id} ${m.version}'s download was cancelled` };
    try {
      onMember?.(m, i);
    } catch {
      // a progress display must not stop the install
    }
    const r = await downloadPack(m.id, m.version, pack);
    if ("refused" in r) return { installed, refused: r.refused };
    installed.push(r);
    try {
      onInstalled?.(m, r, i);
    } catch {
      // a progress display must not stop the install
    }
    if (r.takesEffect === "now" && "refused" in r.load) {
      return { installed, refused: `${r.id} ${r.version} is installed, and did not load: ${r.load.refused}` };
    }
  }
  return { installed };
}
