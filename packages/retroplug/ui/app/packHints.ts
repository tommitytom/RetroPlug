// The Suggested Pack row's data (docs/downloadable-packs-part5b-plan.md, Task 7): for each live system with a ROM file,
// the cart packs of the held pack index whose rules match it, and (only when there is a match) the ROM's SHA-256, which
// the user's "Don't Suggest for This ROM" is kept by. No React: usePackHints.ts is the hook over it, and a menu reads
// `hintFor`. Nothing here touches the network; the index is the one already held.
import type { PackIndex } from "../../src/packs/index/indexFormat";
import type { SystemView } from "../../src/systemsStore";
import { plain } from "../../src/packs/index/text";
import { resolveContext } from "../../src/packs/resolve/context";
import { fileRangeReader } from "../../src/packs/resolve/fileReader";
import type { RomReader } from "../../src/packs/resolve/matchRom";
import { packsForRom, type ResolveContext, type SetMember } from "../../src/packs/resolve/resolve";
import { snapshot as packIndexSnapshot } from "./packIndex";

declare const tjs: { stat(path: string): Promise<{ size: number }> };

/** One cart pack that would add to a ROM: what its menu row shows and what Install... offers. */
export interface PackSuggestion {
  readonly id: string;
  /** The pack's name, as the index states it. */
  readonly name: string;
  /** The asked pack's version (the last member). */
  readonly version: string;
  /** The set to install, providers first; never empty. */
  readonly members: readonly SetMember[];
}

/** A ROM's suggestions and its SHA-256 (lowercase hex). */
export interface PackHint {
  readonly path: string;
  readonly sha: string;
  readonly suggestions: readonly PackSuggestion[];
}

/** What a compute needs from outside; the app's are `appDeps`, a test's are fakes. */
export interface HintDeps {
  readonly index: () => PackIndex | undefined;
  readonly context: () => ResolveContext;
  readonly reader: (path: string) => RomReader & { close(): Promise<void> };
  readonly sizeOf: (path: string) => Promise<number>;
  /** The SHA-256 of the file's bytes (`size` of them), lowercase hex. */
  readonly digest: (path: string, size: number) => Promise<string>;
}

/** A path's hash with the size it had: the key of the hash cache. */
export type HashCache = Map<string, { readonly size: number; readonly sha: string }>;

/** The hints for `paths`: a path with no cart match (or none readable) has none, and is never hashed. */
export async function computeHints(
  paths: readonly string[],
  deps: HintDeps,
  cache: HashCache,
): Promise<Map<string, PackHint>> {
  const out = new Map<string, PackHint>();
  const index = deps.index();
  if (!index) return out;
  for (const path of new Set(paths)) {
    if (path === "") continue;
    const reader = deps.reader(path);
    try {
      const answer = await packsForRom(index, deps.context(), path, reader);
      const suggestions: PackSuggestion[] = [];
      for (const m of answer.carts) {
        if (!("members" in m.set) || m.set.members.length === 0) continue;
        const asked = m.set.members[m.set.members.length - 1];
        const entry = index.packs.find((p) => p.id === m.id);
        suggestions.push({ id: m.id, name: entry?.name ?? asked.name, version: asked.version, members: m.set.members });
      }
      if (suggestions.length === 0) continue;
      const size = await deps.sizeOf(path);
      let held = cache.get(path);
      if (!held || held.size !== size) {
        held = { size, sha: (await deps.digest(path, size)).toLowerCase() };
        cache.set(path, held);
      }
      out.set(path, { path, sha: held.sha, suggestions });
    } catch (err) {
      console.warn(`[packs] reading ${path} for a suggested pack failed: ${String(err)}`);
    } finally {
      await reader.close().catch(() => {});
    }
  }
  return out;
}

/** The ROM files worth looking a pack up for: not an embedded ROM, a placeholder or a system with no ROM path. */
export function hintPaths(systems: readonly Pick<SystemView, "placeholder" | "embedded" | "romPath">[]): string[] {
  return systems.filter((s) => !s.placeholder && !s.embedded && s.romPath !== "").map((s) => s.romPath);
}

// --- the app's store ---

const hex = (b: ArrayBuffer): string => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

const appDeps: HintDeps = {
  index: () => packIndexSnapshot().s.index,
  context: resolveContext,
  reader: fileRangeReader,
  sizeOf: async (path) => (await tjs.stat(path)).size,
  digest: async (path, size) => {
    const bytes = await readAll(path, size);
    return hex(await crypto.subtle.digest("SHA-256", bytes));
  },
};

async function readAll(path: string, size: number): Promise<Uint8Array> {
  const reader = fileRangeReader(path);
  try {
    return await reader.read(0, size);
  } finally {
    await reader.close();
  }
}

let deps: HintDeps = appDeps;
let hints: ReadonlyMap<string, PackHint> = new Map();
let revision = 0;
const listeners = new Set<() => void>();
const cache: HashCache = new Map();
let running = false;
let wanted: readonly string[] | undefined;
let shown = "";

/** The suggestions held for a ROM path, if any. */
export function hintFor(path: string): PackHint | undefined {
  return hints.get(path);
}

/** A number that rises whenever the held hints changed. */
export function hintsRevision(): number {
  return revision;
}

export function subscribeHints(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

const keyOf = (m: ReadonlyMap<string, PackHint>): string => JSON.stringify([...m.values()]);

/** Compute the hints for `paths` against the index held now. Asks while one is computing are coalesced: the latest
 *  paths are computed once the running one ends. Publishes only when the answer changed. */
export function syncHints(paths: readonly string[]): void {
  wanted = [...paths];
  if (running) return;
  running = true;
  void (async () => {
    try {
      while (wanted) {
        const want = wanted;
        wanted = undefined;
        const next = await computeHints(want, deps, cache);
        // Newer paths were asked while this ran: its answer is for paths no longer wanted.
        if (wanted !== undefined) continue;
        const key = keyOf(next);
        if (key !== shown) {
          shown = key;
          hints = next;
          revision++;
          for (const l of [...listeners]) l();
        }
      }
    } finally {
      running = false;
    }
  })();
}

/** Test only: swap the deps (undefined restores the app's) and clear the held hints and the hash cache. */
export function resetPackHintsForTest(replace?: HintDeps): void {
  deps = replace ?? appDeps;
  hints = new Map();
  shown = "";
  wanted = undefined;
  cache.clear();
  revision++;
}

/** The plain label of a suggestion's row. */
export function suggestionLabel(s: PackSuggestion): string {
  return `Suggested Pack: ${plain(s.name)}`;
}
