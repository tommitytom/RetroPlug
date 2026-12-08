// Fetching the signed pack index (docs/downloadable-packs-part4a-plan.md, "Decisions this plan makes"): the pair is
// fetched, verified, checked against the cached copy's sequence (the rollback floor) and cached as one file written by
// one rename. Nothing here rejects: every failure is a refusal or an offline fallback to the verified cache.
import { DOES_NOT_VERIFY, NO_KEY_REFUSAL, verifyIndex } from "./indexTrust";
import { trustedKeys } from "./indexKeys";
import { packHostInfo } from "./packHostInfo";
import type { PackIndex } from "./indexFormat";

declare const tjs: {
  env: Record<string, string | undefined>;
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, data: Uint8Array | string): Promise<unknown>;
  makeDir(path: string, options?: { recursive?: boolean }): Promise<void>;
  stat(path: string): Promise<{ mtim: Date }>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
};
declare function setTimeout(fn: () => void, ms: number): number;
declare function clearTimeout(id: number): void;

export const DEFAULT_INDEX_URL = "https://tommitytom.github.io/retroplug-packs/index.json";

const MAX_INDEX_BYTES = 8 * 1024 * 1024;
const MAX_SIG_BYTES = 1024;
const FETCH_TIMEOUT_MS = 30000;

export interface IndexOptions {
  readonly location?: string; // default indexLocation()
  readonly keys?: readonly string[]; // default trustedKeys()
  readonly timeoutMs?: number; // for tests: the whole-request limit, default FETCH_TIMEOUT_MS
}

export type FetchIndexResult =
  | {
      readonly index: PackIndex;
      readonly fetched: "network" | "cache";
      readonly offline?: string;
      /** On a cache answer: when the cache was saved, in milliseconds since the epoch. */
      readonly savedAt?: number;
    }
  | { readonly refused: string };

/** RETROPLUG_PACK_INDEX when set, else the published index. */
export function indexLocation(): string {
  return (typeof tjs !== "undefined" ? tjs.env.RETROPLUG_PACK_INDEX : undefined) || DEFAULT_INDEX_URL;
}

/** A fetch failure whose message is already the whole reason (a body past its cap). */
class TooLarge extends Error {}

interface Pair {
  readonly bytes: Uint8Array;
  readonly sig: string;
}

type Verdict = { readonly index: PackIndex } | { readonly refused: string };
type Attempt = { readonly pair: Pair; readonly verdict: Verdict } | { readonly failed: string };

const isRemote = (location: string): boolean => /^https?:\/\//.test(location);

function localPath(location: string): string {
  if (!location.startsWith("file://")) return location;
  let p = decodeURIComponent(location.slice("file://".length));
  if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1);
  return p;
}

/** The signature's location: `.sig` goes on the path, before any query or fragment. */
function sigLocation(location: string): string {
  const at = location.search(/[?#]/);
  return at < 0 ? `${location}.sig` : `${location.slice(0, at)}.sig${location.slice(at)}`;
}

function bust(url: string): string {
  const hash = url.indexOf("#");
  const base = hash < 0 ? url : url.slice(0, hash);
  const tail = hash < 0 ? "" : url.slice(hash);
  return `${base}${base.includes("?") ? "&" : "?"}t=${Date.now()}${tail}`;
}

const tooLarge = (what: string): TooLarge =>
  new TooLarge(what === "index" ? "the index is larger than 8 MiB" : "the signature is larger than 1 KiB");

async function readBody(res: Response, cap: number, what: string): Promise<Uint8Array> {
  const reader = res.body?.getReader();
  if (!reader) {
    const all = new Uint8Array(await res.arrayBuffer());
    if (all.length > cap) throw tooLarge(what);
    return all;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.length;
    if (total > cap) {
      await reader.cancel();
      throw tooLarge(what);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

async function getRemote(url: string, cap: number, what: string, timeoutMs: number): Promise<Uint8Array> {
  const abort = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    abort.abort();
  }, timeoutMs);
  try {
    const res = await fetch(url, { signal: abort.signal });
    if (!res.ok) {
      abort.abort(); // stop the unread body from buffering
      throw new Error(`HTTP ${res.status} from ${url}`);
    }
    return await readBody(res, cap, what);
  } catch (e) {
    if (timedOut) throw new Error(`not finished within ${timeoutMs / 1000} s from ${url}`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function getLocal(path: string, cap: number, what: string): Promise<Uint8Array> {
  const bytes = await tjs.readFile(path);
  if (bytes.length > cap) throw tooLarge(what);
  return bytes;
}

async function readPair(location: string, bustCache: boolean, timeoutMs: number): Promise<Pair> {
  const sigAt = sigLocation(location);
  let bytes: Uint8Array;
  let sig: Uint8Array;
  if (isRemote(location)) {
    const [a, b] = bustCache ? [bust(location), bust(sigAt)] : [location, sigAt];
    bytes = await getRemote(a, MAX_INDEX_BYTES, "index", timeoutMs);
    sig = await getRemote(b, MAX_SIG_BYTES, "signature", timeoutMs);
  } else {
    bytes = await getLocal(localPath(location), MAX_INDEX_BYTES, "index");
    sig = await getLocal(localPath(sigAt), MAX_SIG_BYTES, "signature");
  }
  // A wrapped signature (GNU base64 wraps at 76) is one line in the cache, which splits at the first newline.
  return { bytes, sig: new TextDecoder().decode(sig).replace(/\s+/g, "") };
}

const failureText = (e: unknown): string =>
  e instanceof TooLarge ? e.message : `the index could not be fetched (${e instanceof Error ? e.message : String(e)})`;

async function attempt(
  location: string,
  keys: readonly string[],
  allowLocal: boolean,
  timeoutMs: number,
): Promise<Attempt> {
  let pair: Pair;
  let verdict: Verdict;
  try {
    pair = await readPair(location, false, timeoutMs);
    verdict = await verifyIndex(pair.bytes, pair.sig, keys, { allowLocal });
  } catch (e) {
    return { failed: failureText(e) };
  }
  // A pair from two publishes fails its signature, and one more fetch past the CDN may match; any other refusal
  // (malformed, schema, key shape) would refuse again.
  if ("refused" in verdict && verdict.refused === DOES_NOT_VERIFY && isRemote(location)) {
    try {
      const again = await readPair(location, true, timeoutMs);
      return { pair: again, verdict: await verifyIndex(again.bytes, again.sig, keys, { allowLocal }) };
    } catch {
      // keep the first verdict's reason
    }
  }
  return { pair, verdict };
}

const signedPath = (cache: string): string => `${cache}/.index/signed`;

type Cached = { readonly index: PackIndex } | { readonly bad: true } | undefined;

/** The cached pair if it is there and verifies; `bad` when it is there and does not. */
async function loadCache(cache: string, keys: readonly string[], allowLocal: boolean): Promise<Cached> {
  let raw: Uint8Array;
  try {
    raw = await tjs.readFile(signedPath(cache));
  } catch {
    return undefined;
  }
  const nl = raw.indexOf(10);
  if (nl < 0) return { bad: true };
  const sig = new TextDecoder().decode(raw.subarray(0, nl));
  const r = await verifyIndex(raw.subarray(nl + 1), sig, keys, { allowLocal });
  return "index" in r ? { index: r.index } : { bad: true };
}

async function writeCache(cache: string, pair: Pair): Promise<void> {
  const dir = `${cache}/.index`;
  const tmp = `${signedPath(cache)}.${crypto.randomUUID()}.tmp`;
  try {
    await tjs.makeDir(dir, { recursive: true });
    const head = new TextEncoder().encode(`${pair.sig}\n`);
    const out = new Uint8Array(head.length + pair.bytes.length);
    out.set(head, 0);
    out.set(pair.bytes, head.length);
    await tjs.writeFile(tmp, out);
    await tjs.rename(tmp, signedPath(cache));
  } catch {
    try {
      await tjs.remove(tmp);
    } catch {
      // nothing to clean up
    }
  }
}

export async function fetchIndex(opts: IndexOptions = {}): Promise<FetchIndexResult> {
  try {
    return await fetchIndexUnguarded(opts);
  } catch (e) {
    return { refused: failureText(e) };
  }
}

async function fetchIndexUnguarded(opts: IndexOptions): Promise<FetchIndexResult> {
  const keys = opts.keys ?? trustedKeys();
  const location = opts.location ?? indexLocation();
  const allowLocal = location !== DEFAULT_INDEX_URL;
  if (keys.length === 0) return { refused: NO_KEY_REFUSAL };
  const host = packHostInfo();
  if (!host || !host.cache) return { refused: "this host keeps no pack index" };

  const cached = await loadCache(host.cache, keys, allowLocal);
  const good = cached && "index" in cached ? cached.index : undefined;

  // A failed fetch answers the verified cache, with the reason; with none it is the refusal, and a cache that is there
  // but does not verify says so.
  const fallback = async (why: string): Promise<FetchIndexResult> => {
    if (good) return { index: good, fetched: "cache", offline: why, savedAt: await savedAtOf(host.cache) };
    if (cached) return { refused: `${why}, and the cached copy's signature does not verify` };
    return { refused: why };
  };

  const tried = await attempt(location, keys, allowLocal, opts.timeoutMs ?? FETCH_TIMEOUT_MS);
  if ("failed" in tried) return fallback(tried.failed);
  const { pair, verdict } = tried;
  if ("refused" in verdict) return fallback(verdict.refused);
  if (good && verdict.index.sequence < good.sequence) {
    return {
      refused:
        `the index's sequence ${verdict.index.sequence} is older than the ${good.sequence} this RetroPlug already ` +
        "has, so it may be a stale copy",
    };
  }
  await writeCache(host.cache, pair);
  return { index: verdict.index, fetched: "network" };
}

/** The verified cached index, or undefined with none; reads nothing from the network and never rejects. */
export async function readCachedIndex(opts: IndexOptions = {}): Promise<PackIndex | undefined> {
  return (await readCachedIndexInfo(opts))?.index;
}

/** The cache file's modification time in milliseconds, or undefined when it cannot be read. */
async function savedAtOf(cache: string): Promise<number | undefined> {
  try {
    return (await tjs.stat(signedPath(cache))).mtim.getTime();
  } catch {
    return undefined;
  }
}

/** The verified cached index and when it was saved (the cache file's mtime, in milliseconds), or undefined with none;
 *  reads nothing from the network and never rejects. */
export async function readCachedIndexInfo(
  opts: IndexOptions = {},
): Promise<{ readonly index: PackIndex; readonly savedAt: number } | undefined> {
  try {
    const keys = opts.keys ?? trustedKeys();
    const location = opts.location ?? indexLocation();
    const host = packHostInfo();
    if (keys.length === 0 || !host || !host.cache) return undefined;
    const cached = await loadCache(host.cache, keys, location !== DEFAULT_INDEX_URL);
    if (!cached || !("index" in cached)) return undefined;
    const savedAt = await savedAtOf(host.cache);
    return savedAt === undefined ? undefined : { index: cached.index, savedAt };
  } catch {
    return undefined;
  }
}
