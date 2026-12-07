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
  const pair = kp ?? (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]));
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const sign = async (b: Uint8Array): Promise<string> =>
    b64(new Uint8Array(await crypto.subtle.sign("Ed25519", pair.privateKey, b)));
  const bytes = new TextEncoder().encode(JSON.stringify(index, null, 2) + "\n");
  return { bytes, sig: await sign(bytes), key: b64(raw), sign };
}

export function indexOf(packs: unknown[], sequence = 1): unknown {
  return { schema: 1, sequence, packs };
}

export async function scratchDir(slug: string): Promise<string> {
  const base = (tjs.env.RETROPLUG_PACKS_CACHE_DIR ?? "/tmp").replace(/[\\/][^\\/]*$/, "");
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

/** A server on 127.0.0.1 answering a mapped path with its bytes, a mapped number with that status and anything else
 *  with 404. The map is read per request, so a test may change an entry between requests. */
export function serveFiles(files: Map<string, Uint8Array | number>): FileServer {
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
      if (typeof f === "number") return new Response("status", { status: f });
      return new Response(f, { status: 200 });
    },
  });
  return { base: `http://127.0.0.1:${server.port}`, hits, close: () => server.close() };
}
