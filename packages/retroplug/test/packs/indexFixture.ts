// A signed pack index for the client's tests: a fresh Ed25519 keypair per call, so no private key is ever committed.
// scratchDir() gives each caller a folder of its own: the pure tier runs files in parallel (run-tests.mjs:38-43).
declare const tjs: {
  env: Record<string, string | undefined>;
  makeDir(p: string, o?: { recursive?: boolean }): Promise<void>;
  serve(options: { port: number; listenIp: string; fetch(req: Request): Response | Promise<Response> }): {
    readonly port: number;
    close(): Promise<void>;
  };
};

export interface SignedIndex {
  readonly bytes: Uint8Array;
  readonly sig: string; // base64 of the 64-byte signature, as index.json.sig holds it
  readonly key: string; // base64 of the 32-byte raw public key, as RETROPLUG_PACK_INDEX_KEY takes it
  sign(other: Uint8Array): Promise<string>;
}

const b64 = (u: Uint8Array): string => btoa(String.fromCharCode(...u));

export async function signedIndex(index: unknown, kp?: CryptoKeyPair): Promise<SignedIndex> {
  return signedText(JSON.stringify(index, null, 2) + "\n", kp);
}

/** Signs hand-written JSON text exactly as given (one JSON.stringify cannot produce, such as a __proto__ key). */
export async function signedText(text: string, kp?: CryptoKeyPair): Promise<SignedIndex> {
  const pair = kp ?? (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]));
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const sign = async (b: Uint8Array): Promise<string> =>
    b64(new Uint8Array(await crypto.subtle.sign("Ed25519", pair.privateKey, b)));
  const bytes = new TextEncoder().encode(text);
  return { bytes, sig: await sign(bytes), key: b64(raw), sign };
}

export function indexOf(packs: unknown[], sequence = 1): unknown {
  return { schema: 1, sequence, packs };
}

export async function scratchDir(slug: string): Promise<string> {
  const root = tjs.env.RETROPLUG_PACKS_CACHE_DIR;
  if (!root) throw new Error("scratchDir needs RETROPLUG_PACKS_CACHE_DIR (the test runner sets it)");
  const base = root.replace(/[\\/][^\\/]*$/, "");
  const dir = `${base}/${slug}-${crypto.randomUUID()}`;
  await tjs.makeDir(dir, { recursive: true });
  return dir;
}

export interface FileServer {
  readonly base: string;
  /** Requests answered so far, by path (the query is not part of the key). */
  readonly hits: Map<string, number>;
  close(): Promise<void>;
}

/** What a path answers: bytes (200), a status number (a body of "status", except 204 and 304, which carry none) or
 *  chunks. Without `length` the chunks are streamed and no Content-Length is sent. With it they are sent as one body
 *  carrying that Content-Length, which may lie, for a size check: above the body's size the stream closes early and
 *  the client's fetch fails at once ("Network request failed"; it does not wait), below it the body is truncated. A
 *  stall needs a server of the test's own, whose body stream never resolves its pull. */
export type ServedFile = Uint8Array | number | { readonly chunks: readonly Uint8Array[]; readonly length?: number };

/** A server on 127.0.0.1 answering a mapped path as above and anything else with 404. Keys are decoded paths
 *  ("/index.json"), without a query. The map is read per request, so a test may change an entry between requests.
 *  Callers close() in a finally, or the test process stays alive. */
export function serveFiles(files: Map<string, ServedFile>): FileServer {
  const hits = new Map<string, number>();
  const server = tjs.serve({
    port: 0,
    listenIp: "127.0.0.1",
    fetch: (req: Request): Response => {
      const rest = req.url.replace(/^[a-z]+:\/\/[^/]*/, "");
      const path = rest.split("?")[0];
      hits.set(path, (hits.get(path) ?? 0) + 1);
      const f = files.get(path);
      if (f === undefined) return new Response("not found", { status: 404 });
      if (typeof f === "number") return new Response(f === 204 || f === 304 ? null : "status", { status: f });
      if (f instanceof Uint8Array) return new Response(f, { status: 200 });
      const chunks = f.chunks;
      if (f.length !== undefined) {
        // txiki's server drops a Content-Length on a streamed body, so a stated length needs a buffered one.
        const joined = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
        let at = 0;
        for (const c of chunks) {
          joined.set(c, at);
          at += c.length;
        }
        return new Response(joined, { status: 200, headers: { "content-length": String(f.length) } });
      }
      let i = 0;
      const body = new ReadableStream({
        pull(c: { enqueue(v: Uint8Array): void; close(): void }) {
          if (i < chunks.length) c.enqueue(chunks[i++]);
          else c.close();
        },
      });
      return new Response(body, { status: 200 });
    },
  });
  return { base: `http://127.0.0.1:${server.port}`, hits, close: () => server.close() };
}
