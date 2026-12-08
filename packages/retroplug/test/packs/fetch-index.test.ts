// fetchIndex: the signed pair, the one-file cache, the rollback floor and the offline fallback
// (src/packs/index/fetchIndex.ts), against a local server and local files.
import { test, expect } from "@retroplug/testing";
import {
  DEFAULT_INDEX_URL,
  fetchIndex,
  indexLocation,
  readCachedIndex,
  readCachedIndexInfo,
} from "../../src/packs/index/fetchIndex";
import { indexOf, scratchDir, serveFiles, signedIndex } from "./indexFixture";

declare const tjs: {
  env: Record<string, string | undefined>;
  readFile(p: string): Promise<Uint8Array>;
  readDir(p: string): Promise<AsyncIterable<{ name: string }>>;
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
      const names: string[] = [];
      for await (const e of await tjs.readDir(`${dir}/cache/.index`)) names.push(e.name);
      expect(names).toEqual(["signed"]);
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
      const before = await tjs.readFile(`${dir}/cache/.index/signed`);
      const hitsBefore = srv.hits.get("/index.json") ?? 0;
      files.set("/index.json.sig", enc(other.sig));
      const r = await fetchIndex({ location: loc, keys });
      expect("index" in r && r.fetched).toBe("cache");
      expect("index" in r && r.offline).toBe("the index's signature does not verify");
      expect((srv.hits.get("/index.json") ?? 0) - hitsBefore).toBe(2);
      expect(text(await tjs.readFile(`${dir}/cache/.index/signed`))).toBe(text(before));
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
  let closed = false;
  const closeOnce = async (): Promise<void> => {
    if (!closed) await srv.close();
    closed = true;
  };
  try {
    await withHost(dir, async () => {
      const keys = [s.key];
      expect("index" in (await fetchIndex({ location: loc, keys }))).toBe(true);
      await closeOnce();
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
  } finally {
    await closeOnce();
  }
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
      expect("refused" in r && r.refused.startsWith("this RetroPlug trusts no index key")).toBe(true);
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
  const saved = tjs.env.RETROPLUG_PACK_INDEX;
  delete tjs.env.RETROPLUG_PACK_INDEX;
  try {
    expect(indexLocation()).toBe(DEFAULT_INDEX_URL);
  } finally {
    if (saved !== undefined) tjs.env.RETROPLUG_PACK_INDEX = saved;
  }
});

test("the runner points the index away from the published one", async () => {
  const set = tjs.env.RETROPLUG_PACK_INDEX;
  expect(set !== undefined && set !== "").toBe(true);
  expect(set === DEFAULT_INDEX_URL).toBe(false);
  expect(indexLocation()).toBe(set);
  let readable = true;
  try {
    await tjs.readFile(set as string);
  } catch {
    readable = false;
  }
  expect(readable).toBe(false);
});

test("a signature wrapped at 76 columns verifies and is cached readably", async () => {
  const dir = await scratchDir("fetch-index");
  const s = await signedIndex(indexOf([pack()]));
  const wrapped = s.sig.replace(/(.{76})/g, "$1\n") + "\n";
  expect(wrapped.trim().includes("\n")).toBe(true);
  const srv = serveFiles(
    new Map<string, Uint8Array | number>([["/index.json", s.bytes], ["/index.json.sig", enc(wrapped)]]),
  );
  const loc = `${srv.base}/index.json`;
  let closed = false;
  try {
    await withHost(dir, async () => {
      const r = await fetchIndex({ location: loc, keys: [s.key] });
      expect("index" in r && r.fetched).toBe("network");
      await srv.close();
      closed = true;
      const again = await fetchIndex({ location: loc, keys: [s.key] });
      expect("index" in again && again.fetched).toBe("cache");
    });
  } finally {
    if (!closed) await srv.close();
  }
});

test("an oversized index or signature answers the verified cache, or is refused with none", async () => {
  const dir = await scratchDir("fetch-index");
  const s = await signedIndex(indexOf([pack()]));
  const files = served(s);
  const srv = serveFiles(files);
  const loc = `${srv.base}/index.json`;
  try {
    await withHost(dir, async () => {
      const keys = [s.key];
      files.set("/index.json.sig", enc("A".repeat(1025)));
      expect(await fetchIndex({ location: loc, keys })).toEqual({ refused: "the signature is larger than 1 KiB" });
      files.set("/index.json.sig", enc(s.sig));
      expect("index" in (await fetchIndex({ location: loc, keys }))).toBe(true);
      files.set("/index.json.sig", enc("A".repeat(1025)));
      const a = await fetchIndex({ location: loc, keys });
      expect("index" in a && a.fetched).toBe("cache");
      expect("index" in a && a.offline).toBe("the signature is larger than 1 KiB");
      files.set("/index.json.sig", enc(s.sig));
      files.set("/index.json", new Uint8Array(8 * 1024 * 1024 + 1));
      const b = await fetchIndex({ location: loc, keys });
      expect("index" in b && b.fetched).toBe("cache");
      expect("index" in b && b.offline).toBe("the index is larger than 8 MiB");
    });
  } finally {
    await srv.close();
  }
});

test("the signature sits beside the path of a location with a query, and the retry adds t= to both", async () => {
  const dir = await scratchDir("fetch-index");
  const s = await signedIndex(indexOf([pack()]));
  const other = await signedIndex(indexOf([pack("other")]));
  const seen: string[] = [];
  let sigHits = 0;
  const server = tjs.serve({
    port: 0,
    listenIp: "127.0.0.1",
    fetch: (req: Request): Response => {
      const path = req.url.replace(/^[a-z]+:\/\/[^/]*/, "");
      seen.push(path);
      if (path.startsWith("/index.json.sig")) {
        return new Response(++sigHits === 1 ? other.sig : s.sig, { status: 200 });
      }
      if (path.startsWith("/index.json")) return new Response(s.bytes, { status: 200 });
      return new Response("no", { status: 404 });
    },
  });
  try {
    await withHost(dir, async () => {
      const r = await fetchIndex({ location: `http://127.0.0.1:${server.port}/index.json?v=1`, keys: [s.key] });
      expect("index" in r && r.fetched).toBe("network");
      expect(seen.slice(0, 2)).toEqual(["/index.json?v=1", "/index.json.sig?v=1"]);
      expect(/^\/index\.json\?v=1&t=\d+$/.test(seen[2])).toBe(true);
      expect(/^\/index\.json\.sig\?v=1&t=\d+$/.test(seen[3])).toBe(true);
    });
  } finally {
    await server.close();
  }
});

test("only a signature failure is retried; a validly signed malformed index is fetched once", async () => {
  const dir = await scratchDir("fetch-index");
  const s = await signedIndex({ schema: 2, sequence: 1, packs: [] });
  const srv = serveFiles(served(s));
  try {
    await withHost(dir, async () => {
      const r = await fetchIndex({ location: `${srv.base}/index.json`, keys: [s.key] });
      expect("refused" in r).toBe(true);
      expect(srv.hits.get("/index.json")).toBe(1);
      expect(srv.hits.get("/index.json.sig")).toBe(1);
    });
  } finally {
    await srv.close();
  }
});

test("a tampered cache at a higher sequence is no rollback floor", async () => {
  const dir = await scratchDir("fetch-index");
  const high = await signedIndex(indexOf([pack()], 9));
  const low = await signedIndex(indexOf([pack()], 4));
  const srv = serveFiles(served(low));
  try {
    await withHost(dir, async () => {
      await tjs.makeDir(`${dir}/cache/.index`, { recursive: true });
      // A higher sequence under a signature that does not belong to it.
      await tjs.writeFile(`${dir}/cache/.index/signed`, `${low.sig}\n${text(high.bytes)}`);
      const r = await fetchIndex({ location: `${srv.base}/index.json`, keys: [low.key] });
      expect("index" in r && r.fetched).toBe("network");
      expect("index" in r && r.index.sequence).toBe(4);
    });
  } finally {
    await srv.close();
  }
});

test("a lower index is refused against a verified 5 and the cache bytes are unchanged", async () => {
  const dir = await scratchDir("fetch-index");
  const five = await signedIndex(indexOf([pack()], 5));
  const three = await signedIndex(indexOf([pack()], 3));
  const files = served(five);
  const srv = serveFiles(files);
  const loc = `${srv.base}/index.json`;
  try {
    await withHost(dir, async () => {
      const keys = [five.key];
      expect("index" in (await fetchIndex({ location: loc, keys }))).toBe(true);
      const before = text(await tjs.readFile(`${dir}/cache/.index/signed`));
      files.set("/index.json", three.bytes);
      files.set("/index.json.sig", enc(await five.sign(three.bytes)));
      expect(await fetchIndex({ location: loc, keys })).toEqual({
        refused: "the index's sequence 3 is older than the 5 this RetroPlug already has, so it may be a stale copy",
      });
      expect(text(await tjs.readFile(`${dir}/cache/.index/signed`))).toBe(before);
    });
  } finally {
    await srv.close();
  }
});

test("a body that does not finish in time answers the verified cache, or is refused with none", async () => {
  const dir = await scratchDir("fetch-index");
  const s = await signedIndex(indexOf([pack()]));
  let stall = true;
  const server = tjs.serve({
    port: 0,
    listenIp: "127.0.0.1",
    fetch: (req: Request): Response => {
      if (req.url.endsWith(".sig")) return new Response(s.sig, { status: 200 });
      if (!stall) return new Response(s.bytes, { status: 200 });
      let sent = false;
      const body = new ReadableStream({
        pull(c: { enqueue(v: Uint8Array): void }): Promise<void> | void {
          if (sent) return new Promise<void>(() => {});
          sent = true;
          c.enqueue(enc("x"));
        },
      });
      return new Response(body, { status: 200, headers: { "content-length": "1000" } });
    },
  });
  const loc = `http://127.0.0.1:${server.port}/index.json`;
  const timeout = `the index could not be fetched (not finished within 0.2 s from ${loc})`;
  try {
    await withHost(dir, async () => {
      const keys = [s.key];
      expect(await fetchIndex({ location: loc, keys, timeoutMs: 200 })).toEqual({ refused: timeout });
      stall = false;
      expect("index" in (await fetchIndex({ location: loc, keys }))).toBe(true);
      stall = true;
      const r = await fetchIndex({ location: loc, keys, timeoutMs: 200 });
      expect("index" in r && r.fetched).toBe("cache");
      expect("index" in r && r.offline).toBe(timeout);
    });
  } finally {
    await server.close();
  }
});

test("readCachedIndexInfo answers the index and when it was saved, or undefined with none or a tampered cache", async () => {
  const dir = await scratchDir("fetch-index");
  const s = await signedIndex(indexOf([pack()]));
  const srv = serveFiles(served(s));
  const loc = `${srv.base}/index.json`;
  try {
    await withHost(dir, async () => {
      const keys = [s.key];
      expect(await readCachedIndexInfo({ location: loc, keys })).toBe(undefined);
      const before = Date.now();
      const fetched = await fetchIndex({ location: loc, keys });
      expect("index" in fetched && fetched.fetched).toBe("network");
      const info = await readCachedIndexInfo({ location: loc, keys });
      expect(info?.index.packs[0].id).toBe("tsfix");
      expect(info !== undefined && Math.abs(info.savedAt - before) < 5000).toBe(true);
      const path = `${dir}/cache/.index/signed`;
      const raw = await tjs.readFile(path);
      const edited = raw.slice();
      edited[edited.length - 3] = edited[edited.length - 3] === 0x20 ? 0x21 : 0x20;
      await tjs.writeFile(path, edited);
      expect(await readCachedIndexInfo({ location: loc, keys })).toBe(undefined);
    });
  } finally {
    await srv.close();
  }
});

test("a cache answer carries the time the cache was saved", async () => {
  const dir = await scratchDir("fetch-index");
  const s = await signedIndex(indexOf([pack()]));
  const srv = serveFiles(served(s));
  const loc = `${srv.base}/index.json`;
  try {
    await withHost(dir, async () => {
      const keys = [s.key];
      const first = await fetchIndex({ location: loc, keys });
      expect("index" in first && first.savedAt === undefined).toBe(true);
      await srv.close();
      const r = await fetchIndex({ location: loc, keys });
      expect("index" in r && r.fetched).toBe("cache");
      const saved = "index" in r ? r.savedAt : undefined;
      expect(saved !== undefined && Math.abs(saved - Date.now()) < 10000).toBe(true);
    });
  } finally {
    await srv.close().catch(() => undefined);
  }
});
