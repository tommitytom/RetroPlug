// What smsggdj's CLI tests share: the ROMs a run is given (`retroplug-cli test test/cli -- --roms <dir>`: RetroPlug's
// resources/roms in its tree, the repo's test/roms in the cart's), the CLI itself as a child (its render tool), the
// pack's halves by name, and a file of the pack's folder. Not a *.test.ts, so the harness strips it beside the tests
// and runs none of it.
import { hostArgs, type Session } from "retroplug-cli";

interface ByteStream {
  getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> };
}
declare const tjs: {
  exePath: string;
  env: Record<string, string | undefined>;
  spawn(args: string[], opts: { stdout: "pipe"; stderr: "pipe"; env?: Record<string, string> }): {
    stdout: ByteStream | null;
    stderr: ByteStream | null;
    wait(): Promise<{ exit_status: number; term_signal: string | null }>;
  };
};

/** The folder `--roms` names. A run without one is a mistake, not a skip. */
export function romDir(): string {
  const args = hostArgs();
  const at = args.indexOf("--roms");
  if (at < 0 || at + 1 >= args.length) throw new Error("name the ROMs: retroplug-cli test test/cli -- --roms <dir>");
  return args[at + 1];
}

/** A ROM of the run's folder, by file name (`smsggdj_v0_45.sms`, `.gg`, `.sav`). */
export function romBytes(s: Session, name: string): Uint8Array {
  const bytes = s.backend.readFile(`${romDir()}/${name}`);
  if (!bytes) throw new Error(`no ${name} in ${romDir()}`);
  return bytes;
}

/** `bytes` written as `name` in this file's config folder (a fresh one per test file), to boot or edit there. */
export function stage(s: Session, name: string, bytes: Uint8Array): string {
  const path = `${s.backend.configDir()}/${name}`;
  if (!s.backend.writeFile(path, bytes)) throw new Error(`cannot write ${path}`);
  return path;
}

async function text(stream: ByteStream | null): Promise<string> {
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

/** `retroplug-cli <args>` as a child of this test (its render tool, say), under this run's environment and pack path,
 *  or under `env` (the child's whole environment) when given. */
export async function cli(
  args: string[],
  env?: Record<string, string>,
): Promise<{ status: number; out: string; err: string }> {
  const opts = { stdout: "pipe" as const, stderr: "pipe" as const };
  const child = tjs.spawn([tjs.exePath, ...args], env ? { ...opts, env } : opts);
  const [out, err, st] = await Promise.all([text(child.stdout), text(child.stderr), child.wait()]);
  return { status: st.term_signal ? -1 : st.exit_status, out, err };
}

/** This run's environment with `extra` set over it, for a child. */
export function envWith(extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(tjs.env)) if (v !== undefined) env[k] = v;
  return { ...env, ...extra };
}

/** An environment variable of this run, or undefined. */
export function envVar(name: string): string | undefined {
  return tjs.env[name];
}

/** The 16-bit PCM WAV `bytes` (what the render tool writes) as samples in [-1, 1), interleaved as written. */
export function wavSamples(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 12; at + 8 <= bytes.length; ) {
    const id = String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
    const size = view.getUint32(at + 4, true);
    if (id === "data") {
      const n = Math.floor(Math.min(size, bytes.length - at - 8) / 2);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = view.getInt16(at + 8 + i * 2, true) / 32768;
      return out;
    }
    at += 8 + size + (size & 1);
  }
  throw new Error("not a WAV with a data chunk");
}

/** The pack's halves, by name (the CLI's pack loader serves them): the app half's named exports, and the protocol
 *  half's node definitions in its manifest's order. */
export const app = (): Promise<any> => import("pack:smsggdj/app");
export const protocolNodes = async (): Promise<any[]> => (await import("pack:smsggdj/protocol")).default;

/** A file of the pack's folder (the run's working directory), as JSON. */
export function packFile(s: Session, path: string): any {
  const bytes = s.backend.readFile(path);
  if (!bytes) throw new Error(`no ${path} in the pack's folder (run from it)`);
  return JSON.parse(new TextDecoder().decode(bytes));
}
