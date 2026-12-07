// Download, verify and install one pack from the verified index (docs/downloadable-packs-part4a-plan.md, "Decisions
// this plan makes", Downloads). The archive streams into <cache>/.downloads/ and is refused as soon as it passes the
// size the index named; its SHA-256 is checked before native sees it, and native then checks the id and version again.
// Nothing here rejects: every failure is a refusal.
import { installPack, type InstallPackResult } from "../installPack";
import type { HalfBuilder } from "../loadPacks";
import type { HalfKind } from "../packHost";
import { chooseVersion } from "./chooseVersion";
import { fetchIndex, type IndexOptions } from "./fetchIndex";
import type { PackIndex } from "./indexFormat";
import { packHostInfo } from "./packHostInfo";

declare const tjs: {
  open(path: string, flags: string, mode?: number): Promise<{
    write(buffer: Uint8Array, offset?: number): Promise<number>;
    close(): Promise<void>;
  }>;
  readFile(path: string): Promise<Uint8Array>;
  readDir(path: string): Promise<AsyncIterable<{ name: string }>>;
  stat(path: string): Promise<{ mtim: Date }>;
  makeDir(path: string, options?: { recursive?: boolean }): Promise<void>;
  remove(path: string): Promise<void>;
};
declare function setTimeout(fn: () => void, ms: number): number;
declare function clearTimeout(id: number): void;

export type DownloadPackResult = InstallPackResult;

const STALL_MS = 60000;
const STALE_MS = 60 * 60 * 1000;

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** A refusal whose text is the whole answer. */
class Refusal extends Error {}

/** Remove what an earlier, killed run left in `.downloads/`. A file under an hour old may be another process's. */
async function sweep(dir: string): Promise<void> {
  try {
    const names: string[] = [];
    for await (const e of await tjs.readDir(dir)) names.push(e.name);
    for (const name of names) {
      try {
        const st = await tjs.stat(`${dir}/${name}`);
        if (Date.now() - st.mtim.getTime() > STALE_MS) await tjs.remove(`${dir}/${name}`);
      } catch {
        // gone already, or not ours to remove
      }
    }
  } catch {
    // no folder yet
  }
}

/** Stream `url` into `file`, never holding more than a chunk, and refuse once more than `size` bytes arrive. */
async function fetchArchive(
  url: string,
  file: string,
  size: number,
  label: string,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<void> {
  const abort = new AbortController();
  let timedOut = false;
  let timer: number | undefined;
  const arm = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timedOut = true;
      abort.abort();
    }, timeoutMs);
  };
  const onCancel = (): void => abort.abort();
  signal?.addEventListener("abort", onCancel);
  let out: Awaited<ReturnType<typeof tjs.open>> | undefined;
  try {
    if (signal?.aborted) throw new Refusal(`${label} download was cancelled`);
    arm();
    const res = await fetch(url, { headers: { "Accept-Encoding": "identity" }, signal: abort.signal });
    if (!res.ok) {
      abort.abort(); // stop the unread body from buffering
      throw new Refusal(`${label} archive could not be downloaded (HTTP ${res.status} from ${url})`);
    }
    const larger = new Refusal(`${label} archive is larger than the ${size} bytes the index named`);
    const stated = Number(res.headers.get("content-length"));
    if (res.headers.get("content-length") !== null && Number.isFinite(stated) && stated > size) {
      abort.abort();
      throw larger;
    }
    const reader = res.body?.getReader();
    if (!reader) throw new Refusal(`${label} archive could not be downloaded (no body from ${url})`);
    out = await tjs.open(file, "w", 0o644);
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      arm();
      total += value.length;
      if (total > size) {
        await reader.cancel();
        abort.abort();
        throw larger;
      }
      await out.write(value, total - value.length);
    }
    if (total !== size) throw new Refusal(`${label} archive is ${total} bytes, not the ${size} the index named`);
  } catch (e) {
    if (e instanceof Refusal) throw e;
    if (signal?.aborted) throw new Refusal(`${label} download was cancelled`);
    if (timedOut) {
      throw new Refusal(`${label} archive could not be downloaded (no data for ${timeoutMs / 1000} s from ${url})`);
    }
    throw new Refusal(`${label} archive could not be downloaded (${message(e)})`);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    signal?.removeEventListener("abort", onCancel);
    if (out) {
      try {
        await out.close();
      } catch {
        // the refusal already in flight is the answer
      }
    }
  }
}

const hex = (buf: ArrayBuffer): string =>
  Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

/** Download `id` (or `id` at `want`) from the index, verify it and install it. Never rejects: a refusal is the answer.
 *  `opts.index` is an index the caller already verified (pack update); `opts.signal` cancels (the CLI's Ctrl-C).
 *  `opts.timeoutMs` is the no-progress timeout, shortened by tests. */
export async function downloadPack(
  id: string,
  want?: string,
  opts?: IndexOptions & {
    readonly index?: PackIndex;
    readonly signal?: AbortSignal;
    readonly builders?: Partial<Record<HalfKind, HalfBuilder>>;
    readonly timeoutMs?: number;
  },
): Promise<DownloadPackResult> {
  let file: string | undefined;
  try {
    const info = packHostInfo();
    if (!info || !info.cache) return { refused: "this host installs no pack" };
    const dir = `${info.cache}/.downloads`;
    await sweep(dir);

    let index = opts?.index;
    if (!index) {
      const fetched = await fetchIndex(opts);
      if ("refused" in fetched) return fetched;
      index = fetched.index;
    }
    const entry = index.packs.find((p) => p.id === id);
    if (!entry) return { refused: `the index has no pack named ${id}` };
    const chosen = chooseVersion(entry, want, info.platform);
    if ("refused" in chosen) return chosen;
    const { version, archive } = chosen;
    const label = `${id} ${version}'s`;

    await tjs.makeDir(dir, { recursive: true });
    file = `${dir}/${id}-${version}-${crypto.randomUUID()}.rppack`;
    await fetchArchive(archive.url, file, archive.size, label, opts?.signal, opts?.timeoutMs ?? STALL_MS);

    // Read back rather than hashed on the way in: it digests exactly the bytes native will unzip, and the archive is
    // one buffer either way (the index's size, which native caps at 256 MiB, bounds it).
    const written = await tjs.readFile(file);
    if (hex(await crypto.subtle.digest("SHA-256", written)) !== archive.sha256.toLowerCase()) {
      return { refused: `${label} archive does not have the SHA-256 the index named` };
    }
    return await installPack(file, opts?.builders, { id, version });
  } catch (e) {
    return { refused: e instanceof Refusal ? e.message : `the download failed: ${message(e)}` };
  } finally {
    if (file) {
      try {
        await tjs.remove(file);
      } catch {
        // never created, or already gone
      }
    }
  }
}
