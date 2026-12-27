// The txiki.js runtime the test bundles run under, typed once, and the process helpers the tests share. A test that
// needs the runtime imports `tjs` from here, so a file's use of it shows in its imports; nothing declares it ambient,
// because the shell's sources share the tests' program and their plugin hosts have no `tjs`.

/** A readable byte stream, as a spawned process's stdout and stderr are. */
export interface ByteStream {
  getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> };
}

/** How a spawned stream is wired: the parent's, a pipe the parent reads, or none. */
export type StdioMode = "inherit" | "pipe" | "ignore";

export interface SpawnOptions {
  env?: Record<string, string | undefined>;
  stdout?: StdioMode;
  stderr?: StdioMode;
}

export interface TjsExit {
  exit_status: number;
  term_signal: string | null;
}

/** A spawned process. */
export interface TjsProcess {
  stdout: ByteStream | null;
  stderr: ByteStream | null;
  wait(): Promise<TjsExit>;
  kill(signal: string): void;
}

/** The part of a request a `serve` handler reads. */
export interface ServeRequest {
  url: string;
  headers: { get(name: string): string | null };
}

/** A running `serve`. */
export interface TjsServer {
  readonly port: number;
  close(): Promise<void>;
}

/** The members of txiki's `tjs` global the tests use. */
export interface Tjs {
  env: Record<string, string | undefined>;
  exePath: string;
  tmpDir: string;
  exit(code: number): never;
  spawn(args: string[], options?: SpawnOptions): TjsProcess;
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, data: Uint8Array | string): Promise<void>;
  readDir(path: string): Promise<AsyncIterable<{ name: string }>>;
  stat(path: string): Promise<unknown>;
  utime(path: string, atime: Date, mtime: Date): Promise<void>;
  makeDir(path: string, options?: { recursive?: boolean }): Promise<void>;
  makeTempDir(template: string): Promise<string>;
  remove(path: string, options?: { recursive?: boolean }): Promise<void>;
  symlink(target: string, path: string, options?: { type?: string }): Promise<void>;
  serve(options: {
    port: number;
    listenIp: string;
    fetch(req: ServeRequest): unknown;
  }): TjsServer;
}

export const tjs: Tjs = (globalThis as unknown as { tjs: Tjs }).tjs;

/** Everything `stream` yields, decoded as UTF-8; "" for a null stream. */
export async function readText(stream: ByteStream | null): Promise<string> {
  if (!stream) return "";
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  let total = 0;
  for (const c of chunks) total += c.length;
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  return new TextDecoder().decode(all);
}

/** Run `args` to completion, collecting its exit status and both streams. */
export async function spawnCollect(args: string[]): Promise<{ status: number; out: string; err: string }> {
  const child = tjs.spawn(args, { stdout: "pipe", stderr: "pipe" });
  const [out, err, s] = await Promise.all([readText(child.stdout), readText(child.stderr), child.wait()]);
  return { status: s.exit_status, out, err };
}

/** Run a script under Node (`RP_NODE`, or `node` on the path). */
export const runNode = (script: string) => spawnCollect([tjs.env.RP_NODE || "node", "-e", script]);
