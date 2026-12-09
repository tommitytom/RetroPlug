// downloadPack: the streamed, size-capped, digest-checked download and its install (src/packs/index/downloadPack.ts),
// against a local server. __rp_packInstall is a stub that starts reading the file it is handed (txiki has no
// synchronous read; the read is issued before the download's removal is).
import { test, expect } from "@retroplug/testing";
import { API_LEVEL } from "../../src/generated/apiLevel";
import { downloadPack } from "../../src/packs/index/downloadPack";
import { installPack } from "../../src/packs/installPack";
import { fetchIndex } from "../../src/packs/index/fetchIndex";
import { NO_KEY_REFUSAL } from "../../src/packs/index/indexTrust";
import { indexOf, scratchDir, serveFiles, signedIndex, type FileServer, type ServedFile } from "./indexFixture";

declare const tjs: {
  readFile(p: string): Promise<Uint8Array>;
  readDir(p: string): Promise<AsyncIterable<{ name: string }>>;
  writeFile(p: string, d: Uint8Array | string): Promise<unknown>;
  makeDir(p: string, o?: { recursive?: boolean }): Promise<void>;
  utime(p: string, atime: Date, mtime: Date): Promise<void>;
  symlink(target: string, path: string, o?: { type?: string }): Promise<void>;
  serve(options: { port: number; listenIp: string; fetch(req: Request): Response | Promise<Response> }): {
    readonly port: number;
    close(): Promise<void>;
  };
};
declare function setTimeout(fn: () => void, ms: number): number;

const ARCHIVE = new Uint8Array(1024).map((_, i) => (i * 7 + 3) & 255);
const hex = async (b: Uint8Array): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
/** An installer for downloadPack's seam: reads the file and records its size before it resolves (so before the
 *  download is removed), then goes through the real installPack and its stubbed __rp_packInstall. */
const reading = (sizes: number[]) => async (file: string, expect: { id: string; version: string }) => {
  sizes.push((await tjs.readFile(file)).length);
  return installPack(file, undefined, expect);
};
const tsfix = "tsfix 1.0.0's";

interface Call {
  readonly file: string;
  readonly id?: string;
  readonly version?: string;
}

interface Rig {
  readonly dir: string;
  readonly srv: FileServer;
  readonly files: Map<string, ServedFile>;
  readonly calls: Call[];
  /** The sizes the reading installer saw. */
  readonly sizes: number[];
  readonly key: string;
  readonly location: string;
}

async function names(p: string): Promise<string[]> {
  const out: string[] = [];
  try {
    for await (const e of await tjs.readDir(p)) out.push(e.name);
  } catch {
    // no folder
  }
  return out;
}

const entryFor = (archives: unknown): unknown => ({
  id: "tsfix",
  name: "TS fixture",
  description: "d",
  license: "MIT",
  source: "https://github.com/o/r",
  versions: [{ version: "1.0.0", apiLevel: API_LEVEL, archives }],
});

/** An index with tsfix 1.0.0 and 1.1.0 (archives at /a-<version>.rppack), served beside the archives. The install
 *  stub answers `restart` unless `install` says otherwise. */
async function withRig(body: (r: Rig) => Promise<void>, install?: (c: Call) => string): Promise<void> {
  const dir = await scratchDir("download-pack");
  const files = new Map<string, ServedFile>();
  const calls: Call[] = [];
  const sizes: number[] = [];
  const srv = serveFiles(files);
  const sha = await hex(ARCHIVE);
  const ver = (v: string) => ({
    version: v,
    apiLevel: API_LEVEL,
    archives: { "linux-x64": { url: `${srv.base}/a-${v}.rppack`, sha256: sha, size: ARCHIVE.length } },
  });
  const s = await signedIndex(indexOf([{ ...(entryFor({}) as object), versions: [ver("1.0.0"), ver("1.1.0")] }]));
  files.set("/index.json", s.bytes);
  files.set("/index.json.sig", enc(s.sig + "\n"));
  for (const v of ["1.0.0", "1.1.0"]) files.set(`/a-${v}.rppack`, ARCHIVE);
  const g = globalThis as Record<string, unknown>;
  const savedHost = g.__rp_packHost;
  const savedInstall = g.__rp_packInstall;
  g.__rp_packHost = () => JSON.stringify({ platform: "linux-x64", data: `${dir}/data`, cache: `${dir}/cache` });
  g.__rp_packInstall = (file: string, id?: string, version?: string): string => {
    const call: Call = { file, id, version };
    calls.push(call);
    return install
      ? install(call)
      : JSON.stringify({ id, version, dir: `${dir}/data/${id}/${version}`, takesEffect: "restart" });
  };
  try {
    await body({ dir, srv, files, calls, sizes, key: s.key, location: `${srv.base}/index.json` });
  } finally {
    g.__rp_packHost = savedHost;
    g.__rp_packInstall = savedInstall;
    await srv.close();
  }
}

/** Point tsfix 1.0.0 (linux-x64) at `url` with `size`, re-signed under a fresh key, which is returned. */
async function repoint(r: Rig, url: string, size: number): Promise<string> {
  const s = await signedIndex(
    indexOf([entryFor({ "linux-x64": { url, sha256: await hex(ARCHIVE), size } })]),
  );
  r.files.set("/index.json", s.bytes);
  r.files.set("/index.json.sig", enc(s.sig + "\n"));
  return s.key;
}

/** A server of its own answering the archive with `chunks`, then a body whose pull never resolves. */
function stalledServer(chunks: Uint8Array[], onChunk?: () => void) {
  let hits = 0;
  const server = tjs.serve({
    port: 0,
    listenIp: "127.0.0.1",
    fetch: (): Response => {
      hits++;
      let i = 0;
      const body = new ReadableStream({
        pull(c: { enqueue(v: Uint8Array): void }): Promise<void> | void {
          if (i >= chunks.length) return new Promise<void>(() => {});
          c.enqueue(chunks[i++]);
          onChunk?.();
        },
      });
      return new Response(body, { status: 200 });
    },
  });
  return { url: `http://127.0.0.1:${server.port}/a.rppack`, hits: () => hits, close: () => server.close() };
}

test("a good download installs, leaves .downloads empty and sends Accept-Encoding: identity", async () => {
  const dir = await scratchDir("download-pack");
  const seen: string[] = [];
  const calls: Call[] = [];
  const sizes: number[] = [];
  const g = globalThis as Record<string, unknown>;
  const savedHost = g.__rp_packHost;
  const savedInstall = g.__rp_packInstall;
  let srv: { readonly port: number; close(): Promise<void> } | undefined;
  let idx: FileServer | undefined;
  try {
    srv = tjs.serve({
      port: 0,
      listenIp: "127.0.0.1",
      fetch: (req: Request): Response => {
        seen.push(req.headers.get("accept-encoding") ?? "");
        return new Response(ARCHIVE, { status: 200 });
      },
    });
    const url = `http://127.0.0.1:${srv.port}/a.rppack`;
    const s = await signedIndex(
      indexOf([entryFor({ "linux-x64": { url, sha256: await hex(ARCHIVE), size: ARCHIVE.length } })]),
    );
    idx = serveFiles(
      new Map<string, ServedFile>([["/index.json", s.bytes], ["/index.json.sig", enc(s.sig + "\n")]]),
    );
    g.__rp_packHost = () => JSON.stringify({ platform: "linux-x64", data: `${dir}/data`, cache: `${dir}/cache` });
    g.__rp_packInstall = (file: string, id?: string, version?: string): string => {
      calls.push({ file, id, version });
      return JSON.stringify({ id, version, dir: "d", takesEffect: "restart" });
    };
    const r = await downloadPack("tsfix", undefined, {
      location: `${idx.base}/index.json`,
      keys: [s.key],
      install: reading(sizes),
    });
    expect(r).toEqual({ id: "tsfix", version: "1.0.0", dir: "d", takesEffect: "restart" });
    expect(calls.length).toBe(1);
    expect([calls[0].id, calls[0].version, sizes]).toEqual(["tsfix", "1.0.0", [1024]]);
    expect(calls[0].file.includes("/.downloads/tsfix-1.0.0-")).toBe(true);
    expect(await names(`${dir}/cache/.downloads`)).toEqual([]);
    expect(seen).toEqual(["identity"]);
  } finally {
    g.__rp_packHost = savedHost;
    g.__rp_packInstall = savedInstall;
    await srv?.close();
    await idx?.close();
  }
});

test("downloadPack(id, version) installs that version", async () => {
  await withRig(async (r) => {
    const res = await downloadPack("tsfix", "1.0.0", { location: r.location, keys: [r.key] });
    expect("refused" in res).toBe(false);
    expect([r.calls[0].id, r.calls[0].version]).toEqual(["tsfix", "1.0.0"]);
    expect(r.srv.hits.get("/a-1.0.0.rppack")).toBe(1);
    expect(r.srv.hits.get("/a-1.1.0.rppack")).toBe(undefined);
  });
});

test("an archive of 1025 bytes is refused as larger, 1023 as the wrong size; the stub is never called", async () => {
  await withRig(async (r) => {
    const o = { location: r.location, keys: [r.key] };
    r.files.set("/a-1.0.0.rppack", new Uint8Array(1025));
    expect(await downloadPack("tsfix", "1.0.0", o)).toEqual({
      refused: `${tsfix} archive is larger than the 1024 bytes the index named`,
    });
    r.files.set("/a-1.0.0.rppack", new Uint8Array(1023));
    expect(await downloadPack("tsfix", "1.0.0", o)).toEqual({
      refused: `${tsfix} archive is 1023 bytes, not the 1024 the index named`,
    });
    expect(r.calls.length).toBe(0);
    expect(await names(`${r.dir}/cache/.downloads`)).toEqual([]);
  });
});

test("a streamed body past the size is refused while it is still streaming", async () => {
  await withRig(async (r) => {
    // Two 600-byte chunks, then a body that never ends: only an early refusal answers before the stall timeout.
    const stalled = stalledServer([new Uint8Array(600), new Uint8Array(600)]);
    try {
      const key = await repoint(r, stalled.url, 1024);
      const res = await downloadPack("tsfix", "1.0.0", { location: r.location, keys: [key], stallMs: 30000 });
      expect(res).toEqual({ refused: `${tsfix} archive is larger than the 1024 bytes the index named` });
      expect(r.calls.length).toBe(0);
      expect(await names(`${r.dir}/cache/.downloads`)).toEqual([]);
    } finally {
      await stalled.close();
    }
  });
});

test("a stated Content-Length over the size is refused up front", async () => {
  await withRig(async (r) => {
    r.files.set("/a-1.0.0.rppack", { chunks: [new Uint8Array(10)], length: 5000 });
    expect(await downloadPack("tsfix", "1.0.0", { location: r.location, keys: [r.key] })).toEqual({
      refused: `${tsfix} archive is larger than the 1024 bytes the index named`,
    });
    expect(r.calls.length).toBe(0);
  });
});

test("an index size over 256 MiB is refused before anything is fetched", async () => {
  await withRig(async (r) => {
    const key = await repoint(r, `${r.srv.base}/a-1.0.0.rppack`, 256 * 1024 * 1024 + 1);
    expect(await downloadPack("tsfix", "1.0.0", { location: r.location, keys: [key] })).toEqual({
      refused: `${tsfix} archive is larger than the 256 MiB a pack may be`,
    });
    expect(r.srv.hits.get("/a-1.0.0.rppack")).toBe(undefined);
  });
});

test("a stalled body is abandoned after the no-progress timeout", async () => {
  await withRig(async (r) => {
    const stalled = stalledServer([new Uint8Array(100)]);
    try {
      const key = await repoint(r, stalled.url, 1024);
      const res = await downloadPack("tsfix", "1.0.0", { location: r.location, keys: [key], stallMs: 300 });
      expect(res).toEqual({
        refused: `${tsfix} archive could not be downloaded (no data for 0.3 s from ${stalled.url})`,
      });
      expect(r.calls.length).toBe(0);
      expect(await names(`${r.dir}/cache/.downloads`)).toEqual([]);
    } finally {
      await stalled.close();
    }
  });
});

test("the signal cancels a download in flight, and a signal already aborted fetches nothing", async () => {
  await withRig(async (r) => {
    const abort = new AbortController();
    const stalled = stalledServer([new Uint8Array(100)], () => setTimeout(() => abort.abort(), 100));
    try {
      const key = await repoint(r, stalled.url, 1024);
      const res = await downloadPack("tsfix", "1.0.0", {
        location: r.location,
        keys: [key],
        stallMs: 30000,
        signal: abort.signal,
      });
      expect(res).toEqual({ refused: `${tsfix} download was cancelled` });
      expect(r.calls.length).toBe(0);
      expect(await names(`${r.dir}/cache/.downloads`)).toEqual([]);
      const before = stalled.hits();
      const again = await downloadPack("tsfix", "1.0.0", { location: r.location, keys: [key], signal: abort.signal });
      expect(again).toEqual({ refused: `${tsfix} download was cancelled` });
      expect(stalled.hits()).toBe(before);
    } finally {
      await stalled.close();
    }
  });
});

test("the right size with one byte changed fails the digest", async () => {
  await withRig(async (r) => {
    const bad = ARCHIVE.slice();
    bad[500] ^= 1;
    r.files.set("/a-1.0.0.rppack", bad);
    expect(await downloadPack("tsfix", "1.0.0", { location: r.location, keys: [r.key] })).toEqual({
      refused: `${tsfix} archive does not have the SHA-256 the index named`,
    });
    expect(r.calls.length).toBe(0);
    expect(await names(`${r.dir}/cache/.downloads`)).toEqual([]);
  });
});

test("an archive URL answering 500 is refused with its status and URL", async () => {
  await withRig(async (r) => {
    r.files.set("/a-1.0.0.rppack", 500);
    expect(await downloadPack("tsfix", "1.0.0", { location: r.location, keys: [r.key] })).toEqual({
      refused: `${tsfix} archive could not be downloaded (HTTP 500 from ${r.srv.base}/a-1.0.0.rppack)`,
    });
    expect(r.calls.length).toBe(0);
  });
});

test("an unknown id, a malformed version and a missing key are refused", async () => {
  await withRig(async (r) => {
    expect(await downloadPack("nope", undefined, { location: r.location, keys: [r.key] })).toEqual({
      refused: "the index has no pack named nope",
    });
    expect(await downloadPack("tsfix", "1.2", { location: r.location, keys: [r.key] })).toEqual({
      refused: "1.2 is not a pack version",
    });
    expect(await downloadPack("tsfix", undefined, { location: r.location, keys: [] })).toEqual({
      refused: NO_KEY_REFUSAL,
    });
    expect(r.calls.length).toBe(0);
  });
});

test("the host refusing the archive is the answer, and .downloads is emptied", async () => {
  const refusal = "the archive is tsfix 1.0.0, not tsfix 1.0.1";
  await withRig(
    async (r) => {
      const o = { location: r.location, keys: [r.key], install: reading(r.sizes) };
      expect(await downloadPack("tsfix", "1.0.0", o)).toEqual({ refused: refusal });
      expect(r.calls.length).toBe(1);
      expect(r.sizes).toEqual([1024]);
      expect(await names(`${r.dir}/cache/.downloads`)).toEqual([]);
    },
    () => JSON.stringify({ refused: refusal }),
  );
});

test("a leftover over an hour old is swept; one a minute old and a folder stay", async () => {
  await withRig(async (r) => {
    const dl = `${r.dir}/cache/.downloads`;
    await tjs.makeDir(`${dl}/old-dir`, { recursive: true });
    await tjs.writeFile(`${dl}/old.rppack`, "x");
    await tjs.writeFile(`${dl}/new.rppack`, "y");
    const now = Date.now();
    const old = new Date(now - 2 * 3600 * 1000);
    await tjs.utime(`${dl}/old.rppack`, old, old);
    await tjs.utime(`${dl}/old-dir`, old, old);
    await tjs.utime(`${dl}/new.rppack`, new Date(now - 60 * 1000), new Date(now - 60 * 1000));
    await downloadPack("tsfix", undefined, { location: r.location, keys: [r.key] });
    expect((await names(dl)).sort()).toEqual(["new.rppack", "old-dir"]);
  });
});

test("a .downloads that is a link is not swept", async () => {
  await withRig(async (r) => {
    const elsewhere = `${r.dir}/elsewhere`;
    await tjs.makeDir(elsewhere, { recursive: true });
    await tjs.writeFile(`${elsewhere}/old.rppack`, "x");
    const old = new Date(Date.now() - 2 * 3600 * 1000);
    await tjs.utime(`${elsewhere}/old.rppack`, old, old);
    await tjs.makeDir(`${r.dir}/cache`, { recursive: true });
    await tjs.symlink(elsewhere, `${r.dir}/cache/.downloads`, { type: "junction" });
    await downloadPack("tsfix", undefined, { location: r.location, keys: [r.key] });
    expect(await names(elsewhere)).toEqual(["old.rppack"]);
  });
});

test("opts.index given: no index request reaches the server", async () => {
  await withRig(async (r) => {
    const f = await fetchIndex({ location: r.location, keys: [r.key] });
    if (!("index" in f)) throw new Error("fixture index refused");
    r.srv.hits.clear();
    const res = await downloadPack("tsfix", undefined, { location: r.location, keys: [r.key], index: f.index });
    expect("refused" in res).toBe(false);
    expect(r.srv.hits.get("/index.json")).toBe(undefined);
    expect(r.srv.hits.get("/index.json.sig")).toBe(undefined);
  });
});

test("onProgress rises to the archive's size, and a throwing callback is ignored", async () => {
  await withRig(async (r) => {
    const seen: [number, number][] = [];
    const res = await downloadPack("tsfix", "1.0.0", {
      location: r.location,
      keys: [r.key],
      onProgress: (done, size) => {
        seen.push([done, size]);
        throw new Error("a broken callback");
      },
    });
    expect("refused" in res).toBe(false);
    expect(seen.length > 0).toBe(true);
    expect(seen.every(([, size]) => size === 1024)).toBe(true);
    expect(seen.every(([done], i) => done > 0 && (i === 0 || done >= seen[i - 1][0]))).toBe(true);
    expect(seen[seen.length - 1][0]).toBe(1024);
  });
});

test("a refused download never reports progress past the size", async () => {
  await withRig(async (r) => {
    const bad = ARCHIVE.slice();
    bad[500] ^= 1;
    r.files.set("/a-1.0.0.rppack", bad);
    const seen: [number, number][] = [];
    const res = await downloadPack("tsfix", "1.0.0", {
      location: r.location,
      keys: [r.key],
      onProgress: (done, size) => seen.push([done, size]),
    });
    expect("refused" in res).toBe(true);
    expect(seen.every(([done, size]) => done <= size && size === 1024)).toBe(true);
  });
});
