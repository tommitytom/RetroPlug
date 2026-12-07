// downloadPack: the streamed, size-capped, digest-checked download and its install (src/packs/index/downloadPack.ts),
// against a local server. __rp_packInstall is a stub that reads the file it is handed.
import { test, expect } from "@retroplug/testing";
import { downloadPack } from "../../src/packs/index/downloadPack";
import { indexOf, scratchDir, serveFiles, signedIndex, type FileServer, type ServedFile } from "./indexFixture";

declare const tjs: {
  readFile(p: string): Promise<Uint8Array>;
  readDir(p: string): Promise<AsyncIterable<{ name: string }>>;
  writeFile(p: string, d: Uint8Array | string): Promise<unknown>;
  makeDir(p: string, o?: { recursive?: boolean }): Promise<void>;
  utime(p: string, atime: Date, mtime: Date): Promise<void>;
  serve(options: { port: number; listenIp: string; fetch(req: Request): Response | Promise<Response> }): {
    readonly port: number;
    close(): Promise<void>;
  };
};

const ARCHIVE = new Uint8Array(1024).map((_, i) => (i * 7 + 3) & 255);
const hex = async (b: Uint8Array): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");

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

/** An index with tsfix 1.0.0 and 1.1.0 (both the same archive entry, at /a.rppack), served beside the archive. */
async function withRig(
  body: (r: Rig) => Promise<void>,
  opts?: { archive?: Uint8Array; sha?: string; size?: number; install?: (c: Call) => string },
): Promise<void> {
  const dir = await scratchDir("download-pack");
  const files = new Map<string, ServedFile>();
  const calls: Call[] = [];
  const srv = serveFiles(files);
  const archive = (v: string) => ({
    url: `${srv.base}/a-${v}.rppack`,
    sha256: opts?.sha ?? "",
    size: opts?.size ?? ARCHIVE.length,
  });
  const sha = opts?.sha ?? (await hex(ARCHIVE));
  const ver = (v: string) => ({
    version: v,
    apiLevel: 4,
    archives: { "linux-x64": { ...archive(v), sha256: sha } },
  });
  const s = await signedIndex(
    indexOf([
      {
        id: "tsfix",
        name: "TS fixture",
        description: "d",
        license: "MIT",
        source: "https://github.com/o/r",
        versions: [ver("1.0.0"), ver("1.1.0")],
      },
    ]),
  );
  files.set("/index.json", s.bytes);
  files.set("/index.json.sig", new TextEncoder().encode(s.sig + "\n"));
  for (const v of ["1.0.0", "1.1.0"]) files.set(`/a-${v}.rppack`, opts?.archive ?? ARCHIVE);
  const g = globalThis as Record<string, unknown>;
  const savedHost = g.__rp_packHost;
  const savedInstall = g.__rp_packInstall;
  g.__rp_packHost = () => JSON.stringify({ platform: "linux-x64", data: `${dir}/data`, cache: `${dir}/cache` });
  g.__rp_packInstall = (file: string, id?: string, version?: string): string => {
    const call: Call = { file, id, version };
    calls.push(call);
    return opts?.install
      ? opts.install(call)
      : JSON.stringify({ id, version, dir: `${dir}/data/${id}/${version}`, takesEffect: "restart" });
  };
  try {
    await body({ dir, srv, files, calls, key: s.key, location: `${srv.base}/index.json` });
  } finally {
    g.__rp_packHost = savedHost;
    g.__rp_packInstall = savedInstall;
    await srv.close();
  }
}

const tsfix = "tsfix 1.0.0's";

test("a good download installs, leaves .downloads empty and sends Accept-Encoding: identity", async () => {
  const dir = await scratchDir("download-pack");
  const seen: string[] = [];
  const sha = await hex(ARCHIVE);
  const calls: { file: string; id?: string; version?: string; bytes?: Uint8Array }[] = [];
  const reads: Promise<void>[] = [];
  const srv = tjs.serve({
    port: 0,
    listenIp: "127.0.0.1",
    fetch: (req: Request): Response => {
      const path = req.url.replace(/^[a-z]+:\/\/[^/]*/, "").split("?")[0];
      if (path.endsWith(".rppack")) {
        seen.push(req.headers.get("accept-encoding") ?? "");
        return new Response(ARCHIVE, { status: 200 });
      }
      return new Response("not found", { status: 404 });
    },
  });
  // The index is served by a second server so this one sees only archive requests.
  const base = `http://127.0.0.1:${srv.port}`;
  const s = await signedIndex(
    indexOf([
      {
        id: "tsfix",
        name: "TS fixture",
        description: "d",
        license: "MIT",
        source: "https://github.com/o/r",
        versions: [
          { version: "1.0.0", apiLevel: 4, archives: { "linux-x64": { url: `${base}/a.rppack`, sha256: sha, size: 1024 } } },
        ],
      },
    ]),
  );
  const idx = serveFiles(
    new Map<string, ServedFile>([["/index.json", s.bytes], ["/index.json.sig", new TextEncoder().encode(s.sig + "\n")]]),
  );
  const g = globalThis as Record<string, unknown>;
  const savedHost = g.__rp_packHost;
  const savedInstall = g.__rp_packInstall;
  g.__rp_packHost = () => JSON.stringify({ platform: "linux-x64", data: `${dir}/data`, cache: `${dir}/cache` });
  g.__rp_packInstall = (file: string, id?: string, version?: string): string => {
    calls.push({ file, id, version });
    reads.push(
      tjs.readFile(file).then((b) => {
        calls[calls.length - 1].bytes = b;
      }),
    );
    return JSON.stringify({ id, version, dir: "d", takesEffect: "restart" });
  };
  try {
    const r = await downloadPack("tsfix", undefined, { location: `${idx.base}/index.json`, keys: [s.key] });
    await Promise.all(reads);
    expect(r).toEqual({ id: "tsfix", version: "1.0.0", dir: "d", takesEffect: "restart" });
    expect(calls.length).toBe(1);
    expect([calls[0].id, calls[0].version]).toEqual(["tsfix", "1.0.0"]);
    expect(calls[0].file.includes("/.downloads/tsfix-1.0.0-")).toBe(true);
    expect(calls[0].bytes).toEqual(ARCHIVE);
    expect(await names(`${dir}/cache/.downloads`)).toEqual([]);
    expect(seen).toEqual(["identity"]);
  } finally {
    g.__rp_packHost = savedHost;
    g.__rp_packInstall = savedInstall;
    await srv.close();
    await idx.close();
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

test("a streamed body past the size is refused while streaming", async () => {
  await withRig(async (r) => {
    const chunk = new Uint8Array(600);
    r.files.set("/a-1.0.0.rppack", { chunks: [chunk, chunk, chunk] });
    expect(await downloadPack("tsfix", "1.0.0", { location: r.location, keys: [r.key] })).toEqual({
      refused: `${tsfix} archive is larger than the 1024 bytes the index named`,
    });
    expect(r.calls.length).toBe(0);
    expect(await names(`${r.dir}/cache/.downloads`)).toEqual([]);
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

test("a stalled body is abandoned after the no-progress timeout", async () => {
  await withRig(async (r) => {
    // A server of its own: one chunk, then a pull that never resolves.
    const stalled = tjs.serve({
      port: 0,
      listenIp: "127.0.0.1",
      fetch: (): Response => {
        let sent = false;
        const body = new ReadableStream({
          pull(c: { enqueue(v: Uint8Array): void }): Promise<void> | void {
            if (sent) return new Promise<void>(() => {});
            sent = true;
            c.enqueue(new Uint8Array(100));
          },
        });
        return new Response(body, { status: 200 });
      },
    });
    try {
      const url = `http://127.0.0.1:${stalled.port}/a.rppack`;
      const sha = await hex(ARCHIVE);
      const entry = { url, sha256: sha, size: 1024 };
      const s = await signedIndex(
        indexOf([
          {
            id: "tsfix",
            name: "n",
            description: "d",
            license: "MIT",
            source: "https://github.com/o/r",
            versions: [{ version: "1.0.0", apiLevel: 4, archives: { "linux-x64": entry } }],
          },
        ]),
      );
      r.files.set("/index.json", s.bytes);
      r.files.set("/index.json.sig", new TextEncoder().encode(s.sig + "\n"));
      const res = await downloadPack("tsfix", "1.0.0", { location: r.location, keys: [s.key], timeoutMs: 300 });
      expect(res).toEqual({ refused: `${tsfix} archive could not be downloaded (no data for 0.3 s from ${url})` });
      expect(r.calls.length).toBe(0);
      expect(await names(`${r.dir}/cache/.downloads`)).toEqual([]);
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

test("an unknown id, and a missing key, are refused", async () => {
  await withRig(async (r) => {
    expect(await downloadPack("nope", undefined, { location: r.location, keys: [r.key] })).toEqual({
      refused: "the index has no pack named nope",
    });
    const noKey = await downloadPack("tsfix", undefined, { location: r.location, keys: [] });
    expect("refused" in noKey && noKey.refused.length > 0).toBe(true);
    expect(r.calls.length).toBe(0);
  });
});

test("the host refusing the archive is the answer, and .downloads is emptied", async () => {
  const refusal = "the archive is tsfix 1.0.0, not tsfix 1.0.1";
  await withRig(
    async (r) => {
      expect(await downloadPack("tsfix", "1.0.0", { location: r.location, keys: [r.key] })).toEqual({
        refused: refusal,
      });
      expect(r.calls.length).toBe(1);
      expect(await names(`${r.dir}/cache/.downloads`)).toEqual([]);
    },
    { install: () => JSON.stringify({ refused: refusal }) },
  );
});

test("a leftover over an hour old is swept; one a minute old stays", async () => {
  await withRig(async (r) => {
    const dl = `${r.dir}/cache/.downloads`;
    await tjs.makeDir(dl, { recursive: true });
    await tjs.writeFile(`${dl}/old.rppack`, "x");
    await tjs.writeFile(`${dl}/new.rppack`, "y");
    const now = Date.now();
    await tjs.utime(`${dl}/old.rppack`, new Date(now - 2 * 3600 * 1000), new Date(now - 2 * 3600 * 1000));
    await tjs.utime(`${dl}/new.rppack`, new Date(now - 60 * 1000), new Date(now - 60 * 1000));
    await downloadPack("tsfix", undefined, { location: r.location, keys: [r.key] });
    expect(await names(dl)).toEqual(["new.rppack"]);
  });
});

test("opts.index given: no index request reaches the server", async () => {
  await withRig(async (r) => {
    const first = await fetchIndexOf(r);
    r.srv.hits.clear();
    const res = await downloadPack("tsfix", undefined, { location: r.location, keys: [r.key], index: first });
    expect("refused" in res).toBe(false);
    expect(r.srv.hits.get("/index.json")).toBe(undefined);
    expect(r.srv.hits.get("/index.json.sig")).toBe(undefined);
  });
});

async function fetchIndexOf(r: Rig) {
  const { fetchIndex } = await import("../../src/packs/index/fetchIndex");
  const f = await fetchIndex({ location: r.location, keys: [r.key] });
  if (!("index" in f)) throw new Error("fixture index refused");
  return f.index;
}
