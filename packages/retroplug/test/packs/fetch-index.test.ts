// fetchIndex: the signed pair, the one-file cache, the rollback floor and the offline fallback
// (src/packs/index/fetchIndex.ts), against a local server and local files.
import { test, expect } from "@retroplug/testing";
import { DEFAULT_INDEX_URL, fetchIndex, indexLocation, readCachedIndex } from "../../src/packs/index/fetchIndex";
import { indexOf, scratchDir, serveFiles, signedIndex } from "./indexFixture";

declare const tjs: {
  readFile(p: string): Promise<Uint8Array>;
  writeFile(p: string, d: Uint8Array | string): Promise<unknown>;
  makeDir(p: string, o?: { recursive?: boolean }): Promise<void>;
  serve(options: { port: number; listenIp: string; fetch(req: Request): Response | Promise<Response> }): {
    readonly port: number;
    close(): Promise<void>;
  };
};

const SHA = "a".repeat(64);
const pack = (id = "tsfix") => ({
  id,
  name: "TS fixture",
  description: "d",
  license: "MIT",
  source: "https://github.com/o/r",
  versions: [
    {
      version: "1.0.0",
      apiLevel: 4,
      archives: { "linux-x64": { url: "https://e.org/a.rppack", sha256: SHA, size: 10 } },
    },
  ],
});
const text = (u: Uint8Array): string => new TextDecoder().decode(u);
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

async function withHost<T>(dir: string, body: () => Promise<T>): Promise<T> {
  const g = globalThis as { __rp_packHost?: () => string };
  const saved = g.__rp_packHost;
  g.__rp_packHost = () => JSON.stringify({ platform: "linux-x64", data: `${dir}/data`, cache: `${dir}/cache` });
  try {
    return await body();
  } finally {
    g.__rp_packHost = saved;
  }
}

const served = (s: { bytes: Uint8Array; sig: string }) =>
  new Map<string, Uint8Array | number>([["/index.json", s.bytes], ["/index.json.sig", enc(s.sig + "\n")]]);

test("a good index is fetched and cached as the signature line then the served bytes", async () => {
  const dir = await scratchDir("fetch-index");
  const s = await signedIndex(indexOf([pack()]));
  const srv = serveFiles(served(s));
  try {
    await withHost(dir, async () => {
      const r = await fetchIndex({ location: `${srv.base}/index.json`, keys: [s.key] });
      expect("index" in r && r.fetched).toBe("network");
      const cached = text(await tjs.readFile(`${dir}/cache/.index/signed`));
      expect(cached).toBe(`${s.sig}\n${text(s.bytes)}`);
    });
  } finally {
    await srv.close();
  }
});

test("a higher sequence replaces the cache; a lower one is refused and the cache keeps the higher", async () => {
  const dir = await scratchDir("fetch-index");
  const first = await signedIndex(indexOf([pack()], 5));
  const files = served(first);
  const srv = serveFiles(files);
  const loc = `${srv.base}/index.json`;
  try {
    await withHost(dir, async () => {
      const keys = [first.key];
      expect("index" in (await fetchIndex({ location: loc, keys }))).toBe(true);
      const up = await signedIndex(indexOf([pack("two")], 7));
      // Same key: sign the next index with the first pair's key.
      const bytes = up.bytes;
      files.set("/index.json", bytes);
      files.set("/index.json.sig", enc((await first.sign(bytes)) + "\n"));
      const r2 = await fetchIndex({ location: loc, keys });
      expect("index" in r2 && r2.index.sequence).toBe(7);
      const low = await signedIndex(indexOf([pack()], 3));
      files.set("/index.json", low.bytes);
      files.set("/index.json.sig", enc((await first.sign(low.bytes)) + "\n"));
      expect(await fetchIndex({ location: loc, keys })).toEqual({
        refused: "the index's sequence 3 is older than the 7 this RetroPlug already has, so it may be a stale copy",
      });
      const kept = await readCachedIndex({ location: loc, keys });
      expect(kept?.sequence).toBe(7);
    });
  } finally {
    await srv.close();
  }
});

test("a signature that matches only on the second request is retried once with a t= query", async () => {
  const dir = await scratchDir("fetch-index");
  const s = await signedIndex(indexOf([pack()]));
  const other = await signedIndex(indexOf([pack("other")]));
  const seen: string[] = [];
  const counts = new Map<string, number>();
  const server = tjs.serve({
    port: 0,
    listenIp: "127.0.0.1",
    fetch: (req: Request): Response => {
      const path = req.url.replace(/^[a-z]+:\/\/[^/]*/, "");
      seen.push(path);
      const bare = path.split("?")[0];
      const n = (counts.get(bare) ?? 0) + 1;
      counts.set(bare, n);
      if (bare === "/index.json") return new Response(s.bytes, { status: 200 });
      return new Response(n === 1 ? other.sig : s.sig, { status: 200 });
    },
  });
  try {
    await withHost(dir, async () => {
      const r = await fetchIndex({ location: `http://127.0.0.1:${server.port}/index.json`, keys: [s.key] });
      expect("index" in r && r.fetched).toBe("network");
      expect(counts.get("/index.json")).toBe(2);
      expect(counts.get("/index.json.sig")).toBe(2);
      expect(seen.filter((p) => /[?&]t=\d+/.test(p)).length).toBe(2);
      expect(seen[0].includes("?")).toBe(false);
    });
  } finally {
    await server.close();
  }
});

test("a pair that never verifies falls back to the cache, or is refused with none", async () => {
  const dir = await scratchDir("fetch-index");
  const s = await signedIndex(indexOf([pack()]));
  const other = await signedIndex(indexOf([pack("other")]));
  const files = served(s);
  const srv = serveFiles(files);
  const loc = `${srv.base}/index.json`;
  try {
    await withHost(dir, async () => {
      const keys = [s.key];
      files.set("/index.json.sig", enc(other.sig));
      expect(await fetchIndex({ location: loc, keys })).toEqual({ refused: "the index's signature does not verify" });
      files.set("/index.json.sig", enc(s.sig));
      expect("index" in (await fetchIndex({ location: loc, keys }))).toBe(true);
      files.set("/index.json.sig", enc(other.sig));
      const r = await fetchIndex({ location: loc, keys });
      expect("index" in r && r.fetched).toBe("cache");
      expect("index" in r && r.offline).toBe("the index's signature does not verify");
    });
  } finally {
    await srv.close();
  }
});

test("a 404 on the signature falls back to the cache naming the status and URL, or is refused with none", async () => {
  const dir = await scratchDir("fetch-index");
  const s = await signedIndex(indexOf([pack()]));
  const files = served(s);
  const srv = serveFiles(files);
  const loc = `${srv.base}/index.json`;
  try {
    await withHost(dir, async () => {
      const keys = [s.key];
      files.delete("/index.json.sig");
      const sigUrl = `${loc}.sig`;
      expect(await fetchIndex({ location: loc, keys })).toEqual({
        refused: `the index could not be fetched (HTTP 404 from ${sigUrl})`,
      });
      files.set("/index.json.sig", enc(s.sig));
      expect("index" in (await fetchIndex({ location: loc, keys }))).toBe(true);
      files.delete("/index.json.sig");
      const r = await fetchIndex({ location: loc, keys });
      expect("index" in r && r.fetched).toBe("cache");
      const offline = "index" in r ? (r.offline ?? "") : "";
      expect(offline.includes("HTTP 404")).toBe(true);
      expect(offline.includes(sigUrl)).toBe(true);
    });
  } finally {
    await srv.close();
  }
});

test("with the server closed the verified cache answers; a cache edited by one byte is refused", async () => {
  const dir = await scratchDir("fetch-index");
  const s = await signedIndex(indexOf([pack()]));
  const srv = serveFiles(served(s));
  const loc = `${srv.base}/index.json`;
  await withHost(dir, async () => {
    const keys = [s.key];
    expect("index" in (await fetchIndex({ location: loc, keys }))).toBe(true);
    await srv.close();
    const r = await fetchIndex({ location: loc, keys });
    expect("index" in r && r.fetched).toBe("cache");
    expect(("index" in r && r.offline ? r.offline.length : 0) > 0).toBe(true);
    const path = `${dir}/cache/.index/signed`;
    const raw = await tjs.readFile(path);
    const edited = raw.slice();
    edited[edited.length - 3] = edited[edited.length - 3] === 0x20 ? 0x21 : 0x20;
    await tjs.writeFile(path, edited);
    const bad = await fetchIndex({ location: loc, keys });
    expect("refused" in bad).toBe(true);
    const msg = "refused" in bad ? bad.refused : "";
    expect(msg.startsWith("the index could not be fetched (")).toBe(true);
    expect(msg.endsWith("), and the cached copy's signature does not verify")).toBe(true);
    expect(await readCachedIndex({ location: loc, keys })).toBe(undefined);
  });
});

test("an index larger than 8 MiB is refused", async () => {
  const dir = await scratchDir("fetch-index");
  const s = await signedIndex(indexOf([pack()]));
  const big = new Uint8Array(8 * 1024 * 1024 + 1);
  const srv = serveFiles(new Map<string, Uint8Array | number>([["/index.json", big], ["/index.json.sig", enc(s.sig)]]));
  try {
    await withHost(dir, async () => {
      expect(await fetchIndex({ location: `${srv.base}/index.json`, keys: [s.key] })).toEqual({
        refused: "the index is larger than 8 MiB",
      });
    });
  } finally {
    await srv.close();
  }
});

test("a plain path and a file:// URL with a space in a folder name are read as a fetch", async () => {
  const dir = await scratchDir("fetch-index");
  const s = await signedIndex(indexOf([pack()]));
  const folder = `${dir}/with space`;
  await tjs.makeDir(folder, { recursive: true });
  await tjs.writeFile(`${folder}/index.json`, s.bytes);
  await tjs.writeFile(`${folder}/index.json.sig`, s.sig + "\n");
  await withHost(dir, async () => {
    const plain = await fetchIndex({ location: `${folder}/index.json`, keys: [s.key] });
    expect("index" in plain && plain.fetched).toBe("network");
    const encoded = folder.split("/").map(encodeURIComponent).join("/");
    const url = `file://${encoded.startsWith("/") ? "" : "/"}${encoded}/index.json`;
    expect(url.includes("%20")).toBe(true);
    const viaUrl = await fetchIndex({ location: url, keys: [s.key] });
    expect("index" in viaUrl && viaUrl.fetched).toBe("network");
  });
});

test("an empty key list refuses before any request", async () => {
  const dir = await scratchDir("fetch-index");
  const s = await signedIndex(indexOf([pack()]));
  const srv = serveFiles(served(s));
  try {
    await withHost(dir, async () => {
      const r = await fetchIndex({ location: `${srv.base}/index.json`, keys: [] });
      expect("refused" in r && r.refused.startsWith("this RetroPlug trusts no index key yet")).toBe(true);
      expect(srv.hits.size).toBe(0);
    });
  } finally {
    await srv.close();
  }
});

test("readCachedIndex answers the verified cached index, or undefined with none, without a request", async () => {
  const dir = await scratchDir("fetch-index");
  const s = await signedIndex(indexOf([pack()]));
  const srv = serveFiles(served(s));
  const loc = `${srv.base}/index.json`;
  try {
    await withHost(dir, async () => {
      const keys = [s.key];
      expect(await readCachedIndex({ location: loc, keys })).toBe(undefined);
      expect(srv.hits.size).toBe(0);
      await fetchIndex({ location: loc, keys });
      const before = srv.hits.get("/index.json");
      const cached = await readCachedIndex({ location: loc, keys });
      expect(cached?.packs[0].id).toBe("tsfix");
      expect(srv.hits.get("/index.json")).toBe(before);
    });
  } finally {
    await srv.close();
  }
});

test("a host with no __rp_packHost, or no cache root, keeps no index", async () => {
  const g = globalThis as { __rp_packHost?: () => string };
  const saved = g.__rp_packHost;
  const refused = { refused: "this host keeps no pack index" };
  try {
    delete g.__rp_packHost;
    expect(await fetchIndex({ location: "/nowhere/index.json", keys: ["k"] })).toEqual(refused);
    g.__rp_packHost = () => JSON.stringify({ platform: "linux-x64", data: "", cache: "" });
    expect(await fetchIndex({ location: "/nowhere/index.json", keys: ["k"] })).toEqual(refused);
  } finally {
    g.__rp_packHost = saved;
  }
});

test("indexLocation is the published index when nothing is set", () => {
  expect(indexLocation()).toBe(DEFAULT_INDEX_URL);
});
