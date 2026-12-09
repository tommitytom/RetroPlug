// What to install for a ROM, for a pack, and for a project's missing packs, against a verified index. Pure: the only
// I/O is the RomReader passed in; the host's state arrives as a ResolveContext.
import { chooseVersion } from "../index/chooseVersion";
import type { IndexEntry, IndexVersion, PackIndex } from "../index/indexFormat";
import { comparePackVersions } from "../index/packVersion";
import type { RomLicence } from "../packRoms";
import type { MissingPack } from "../needs";
import { cachingReader, matchRules, type RomReader } from "./matchRom";

export interface ResolveContext {
  /** The host's pack platform (packHostInfo().platform). */
  readonly platform: string;
  /** registeredPlatforms() ids: built in and loaded packs. */
  readonly loadedPlatforms: ReadonlySet<string>;
  /** installedVersions of the installed packs this process loaded (rows not refused). */
  readonly installed: readonly { id: string; version: string }[];
  /** installedVersions of the installed packs this process did not load (rows refused, for any reason): on disk, so
   *  never installed again at that version, but they provide no platform. */
  readonly refused: readonly { id: string; version: string }[];
}

export interface SetMember {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly source: string;
  /** The ROMs the chosen version carries, when it carries any. */
  readonly roms?: readonly RomLicence[];
}
export type SetAnswer =
  | {
      readonly members: readonly SetMember[];
      /** Set when the asked pack is left out because it is installed already (it did not load this launch). */
      readonly installedAsked?: { readonly id: string; readonly version: string };
    }
  | { readonly refused: string }
  | { readonly choice: { readonly platform: string; readonly packs: readonly string[] } };
export interface RomMatch { readonly id: string; readonly platform?: string; readonly set: SetAnswer }
export interface RomAnswer { readonly consoles: readonly RomMatch[]; readonly carts: readonly RomMatch[] }

interface Fit { readonly entry: IndexEntry; readonly version: IndexVersion }

const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function entryOf(index: PackIndex, id: string): IndexEntry | undefined {
  return index.packs.find((p) => p.id === id);
}

/** The version of `entry` this host would install, or the reason it cannot. */
function fitOf(entry: IndexEntry, ctx: ResolveContext, want?: string): Fit | { readonly refused: string } {
  const chosen = chooseVersion(entry, want, ctx.platform);
  if ("refused" in chosen) return chosen;
  const version = entry.versions.find((v) => comparePackVersions(v.version, chosen.version) === 0);
  return version ? { entry, version } : { refused: `${entry.id} has no version ${chosen.version}` };
}

/** Every platform that is provided now: loaded, or listed by an installed pack's index entry (its installed version
 *  when the index has it, else the one this host would choose). */
function providedPlatforms(index: PackIndex, ctx: ResolveContext): Set<string> {
  const out = new Set<string>(ctx.loadedPlatforms);
  for (const have of ctx.installed) {
    const entry = entryOf(index, have.id);
    if (!entry) continue;
    let version = entry.versions.find((v) => comparePackVersions(v.version, have.version) === 0);
    if (!version) {
      const fit = fitOf(entry, ctx);
      if ("refused" in fit) continue;
      version = fit.version;
    }
    for (const p of version.provides.platforms) out.add(p);
  }
  return out;
}

/** The index packs whose chosen version provides `platform`, by id. */
function providersOf(index: PackIndex, ctx: ResolveContext, platform: string): string[] {
  const out: string[] = [];
  for (const entry of index.packs) {
    const fit = fitOf(entry, ctx);
    if (!("refused" in fit) && fit.version.provides.platforms.indexOf(platform) >= 0) out.push(entry.id);
  }
  return out.sort();
}

/** Why no pack provides `platform`: the unfit ones (any version lists it) say why, else the index has none. */
function noProvider(index: PackIndex, ctx: ResolveContext, packId: string, platform: string): string {
  const unfit: { id: string; reason: string }[] = [];
  for (const entry of [...index.packs].sort(byId)) {
    if (!entry.versions.some((v) => v.provides.platforms.indexOf(platform) >= 0)) continue;
    const fit = fitOf(entry, ctx);
    // A fitting version that does not provide it is no candidate: only a refusal has a reason to give.
    if ("refused" in fit) unfit.push({ id: entry.id, reason: fit.refused });
  }
  if (unfit.length === 0) return `${packId} needs a pack providing ${platform}, and the index has none`;
  if (unfit.length === 1) return unfit[0].reason;
  const list = unfit.map((u) => `${u.id}: ${u.reason}`).join("; ");
  return `${packId} needs a pack providing ${platform}, and none fits this RetroPlug (${list})`;
}

export function installSet(
  index: PackIndex,
  ctx: ResolveContext,
  id: string,
  want?: string,
  opts?: { readonly providers?: Readonly<Record<string, string>> },
): SetAnswer {
  const installed = new Set(ctx.installed.map((i) => i.id));
  const refusedAt = new Map<string, string>(ctx.refused.map((r) => [r.id, r.version]));
  const provided = providedPlatforms(index, ctx);
  const members: SetMember[] = [];
  let installedAsked: { id: string; version: string } | undefined;
  const done = new Set<string>();
  const path: string[] = [];
  let stop: SetAnswer | undefined;

  const visit = (packId: string, wantVersion: string | undefined, needer?: string): void => {
    if (stop) return;
    const at = path.indexOf(packId);
    if (at >= 0) {
      const loop = path.slice(at);
      if (loop.length === 1) stop = { refused: `${packId} requires itself` };
      else {
        const names = loop.slice(0, -1).join(", ") + " and " + loop[loop.length - 1];
        stop = { refused: `${names} require each other` };
      }
      return;
    }
    // A loaded dependency is skipped; the asked pack is a member unless its chosen version is the installed one.
    if (done.has(packId) || (needer !== undefined && installed.has(packId))) return;
    const entry = entryOf(index, packId);
    if (!entry) {
      stop = {
        refused:
          needer === undefined
            ? `the index has no pack named ${packId}`
            : `${needer} needs ${packId}, and the index has no pack named ${packId}`,
      };
      return;
    }
    const fit = fitOf(entry, ctx, wantVersion);
    if ("refused" in fit) {
      stop = { refused: fit.refused };
      return;
    }
    // A pack on disk at the chosen version cannot be installed again, loaded or not.
    const have = ctx.installed.find((i) => i.id === packId)?.version ?? refusedAt.get(packId);
    const same = have !== undefined && comparePackVersions(have, fit.version.version) === 0;
    if (same && needer !== undefined) return;
    if (same) installedAsked = { id: packId, version: fit.version.version };
    path.push(packId);
    for (const need of fit.version.requires.packs) visit(need, undefined, packId);
    // The pack's own platforms count as provided from here on: for its later needs and for the members after it.
    for (const p of fit.version.provides.platforms) provided.add(p);
    for (const platform of fit.version.requires.platforms) {
      if (stop) break;
      if (provided.has(platform)) continue;
      const providers = providersOf(index, ctx, platform);
      if (providers.length === 0) {
        stop = { refused: noProvider(index, ctx, packId, platform) };
        break;
      }
      const table = opts?.providers;
      const picked = table && Object.prototype.hasOwnProperty.call(table, platform) ? table[platform] : undefined;
      if (picked !== undefined && providers.indexOf(picked) >= 0 && !installed.has(picked)) {
        visit(picked, undefined, packId);
        continue;
      }
      const stale = providers.find((p) => installed.has(p));
      if (stale !== undefined) {
        // A provider is in the providers list only because its chosen version fits, so the lookup always finds it.
        const ver = (fitOf(entryOf(index, stale) as IndexEntry, ctx) as Fit).version.version;
        stop = {
          refused:
            `${packId} needs ${platform}, which ${stale} ${ver} provides; ` +
            `update ${stale} first (retroplug-cli pack update ${stale})`,
        };
        break;
      }
      if (providers.length === 1) visit(providers[0], undefined, packId);
      else stop = { choice: { platform, packs: providers } };
    }
    path.pop();
    if (stop) return;
    done.add(packId);
    if (same) return;
    members.push({
      id: entry.id,
      name: entry.name,
      version: fit.version.version,
      license: entry.license,
      source: entry.source,
      ...(fit.version.roms ? { roms: fit.version.roms } : {}),
    });
  };

  visit(id, want);
  if (stop) return stop;
  if (installedAsked && members.length === 0) {
    return { refused: `${installedAsked.id} ${installedAsked.version} is installed already` };
  }
  return installedAsked ? { members, installedAsked } : { members };
}

export async function packsForRom(
  index: PackIndex,
  ctx: ResolveContext,
  path: string,
  reader: RomReader,
): Promise<RomAnswer> {
  const shared = cachingReader(reader);
  const installed = new Set(ctx.installed.map((i) => i.id));
  const provided = providedPlatforms(index, ctx);
  const consoles: RomMatch[] = [];
  const carts: RomMatch[] = [];
  for (const entry of [...index.packs].sort(byId)) {
    const fit = fitOf(entry, ctx);
    if ("refused" in fit) continue;
    const rules = fit.version.romRules;
    if (rules.length === 0) continue;
    const hits = await matchRules(rules, path, shared);
    const seen = new Set<string>();
    let cart = false;
    for (const i of hits) {
      const platform = rules[i].platform;
      if (platform === undefined) {
        if (!cart && !installed.has(entry.id)) {
          cart = true;
          carts.push({ id: entry.id, set: installSet(index, ctx, entry.id) });
        }
      } else if (!provided.has(platform) && !seen.has(platform)) {
        seen.add(platform);
        consoles.push({ id: entry.id, platform, set: installSet(index, ctx, entry.id) });
      }
    }
  }
  return { consoles, carts };
}

export function missingPackOffers(
  index: PackIndex,
  ctx: ResolveContext,
  missing: readonly MissingPack[],
): { readonly missing: MissingPack; readonly offer?: SetAnswer }[] {
  return missing.map((m) => {
    const colon = m.id.indexOf(":");
    if (colon < 0) return entryOf(index, m.id) ? { missing: m, offer: installSet(index, ctx, m.id) } : { missing: m };
    if (m.id.slice(0, colon) !== "platform") return { missing: m };
    const key = m.id.slice(colon + 1);
    const providers = providersOf(index, ctx, key);
    if (providers.length === 0) return { missing: m };
    if (providers.length === 1) return { missing: m, offer: installSet(index, ctx, providers[0]) };
    return { missing: m, offer: { choice: { platform: key, packs: providers } } };
  });
}
