// What risa's CLI tests share: the resources tree a run may name (`retroplug-cli test test/cli -- --resources <dir>`:
// the local tree holding risa's released ROMs, its demo batteries and the risa-written saves the oracle cases read,
// which no repo carries), the CLI itself as a child (its render and risa-rom tools), the pack's halves by name, and a
// file of the pack's folder. Not a *.test.ts, so the harness strips it beside the tests and runs none of it.
import { hostArgs, keepAlive, MemoryRegion, skip, type Session } from "retroplug-cli";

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

/** The folder `--resources` names, or null (Mesen's convention, its test/cli/resources.ts). */
export function resourcesDir(): string | null {
  const args = hostArgs();
  const at = args.indexOf("--resources");
  return at >= 0 && at + 1 < args.length ? args[at + 1] : null;
}

/** `<resources>/<rel>`'s bytes. A skip, counted, when the run names no resources tree or the file is not in it: the CLI
 *  tier and the cart's CI allow each such file its count (--allow-skip), and a full run allows none. */
export function resource(s: Session, rel: string): Uint8Array {
  const dir = resourcesDir();
  if (dir == null) skip(`${rel}: the resources tree holds it, and no --resources names one`);
  const bytes = s.backend.readFile(`${dir}/${rel}`);
  if (!bytes) skip(`${rel}: not in ${dir}`);
  return bytes;
}

/** A released risa ROM of the resources tree (`roms/risa/risa-v<version>/risa-<version>-<region>.nes`). */
export const releasedRom = (s: Session, version: string, region: "pal" | "ntsc" = "pal"): Uint8Array =>
  resource(s, `roms/risa/risa-v${version}/risa-${version}-${region}.nes`);

/** A risa-written file the oracle cases read (`roms/risa/fixtures/<name>`), its bytes. */
export const oracleFile = (s: Session, name: string): Uint8Array => resource(s, `roms/risa/fixtures/${name}`);

/** A golden the oracle cases read (`roms/risa/fixtures/golden/<name>.json`), parsed. */
export const oracleJson = (s: Session, name: string): any =>
  JSON.parse(new TextDecoder().decode(oracleFile(s, `golden/${name}.json`)));

/** `bytes` written as `name` in this file's config folder (a fresh one per test file), to boot or edit there. */
export function stage(s: Session, name: string, bytes: Uint8Array): string {
  const path = `${s.backend.configDir()}/${name}`;
  if (!s.backend.writeFile(path, bytes)) throw new Error(`cannot write ${path}`);
  return path;
}

/** The image system `id` is running: `file`'s 16-byte header, then the PRG and the CHR-ROM read back from the core. A
 *  role's construct-time fold shows here after `reset(id)`, which boots what construct hands the core. */
export function bootedImage(s: Session, id: number, file: Uint8Array): Uint8Array {
  s.audio.renderAudio(20);
  const prg = s.backend.readMemory(id, MemoryRegion.Rom);
  const chr = s.backend.readMemory(id, MemoryRegion.Vram);
  if (!prg || !chr) throw new Error(`system ${id} has no PRG or CHR to read`);
  const out = new Uint8Array(16 + prg.length + chr.length);
  out.set(file.subarray(0, 16), 0);
  out.set(prg, 16);
  out.set(chr, 16 + prg.length);
  return out;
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
 *  or under `env` (the child's whole environment) when given. A file waiting on a child is past the host's bounded
 *  pump (about 10 s of waiting, then "session did not complete"), so it opts into the run-until-exit pump first, as
 *  test/parity/group.ts does: the harness ends the session with tjs.exit when its cases are done. */
export async function cli(
  args: string[],
  env?: Record<string, string>,
): Promise<{ status: number; out: string; err: string }> {
  keepAlive();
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

/** The pack's halves, by name (the CLI's pack loader serves them): the app half's named exports, the views and ui
 *  halves' (the overlay, the toggle), the cli half's tools, and the protocol half's node definitions in its
 *  manifest's order. */
export const app = (): Promise<any> => import("pack:risa/app");
export const viewsHalf = (): Promise<any> => import("pack:risa/views");
export const uiHalf = (): Promise<any> => import("pack:risa/ui");
export const cliHalf = (): Promise<any> => import("pack:risa/cli");
export const protocolNodes = async (): Promise<any[]> => (await import("pack:risa/protocol")).default;

/** A file of the pack's folder (the run's working directory), as JSON. */
export function packFile(s: Session, path: string): any {
  const bytes = s.backend.readFile(path);
  if (!bytes) throw new Error(`no ${path} in the pack's folder (run from it)`);
  return JSON.parse(new TextDecoder().decode(bytes));
}
