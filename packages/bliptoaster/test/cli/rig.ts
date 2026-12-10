// What BlipToaster's CLI tests share: the ROMs a run is given (`retroplug-cli test test/cli -- --roms <dir>`:
// RetroPlug's resources/roms in its tree, the ROM build's output in the cart's repo), the CLI itself as a child for the
// bliptoaster-rom tool, the image a booted system runs, and the pack's halves by name. Not a *.test.ts, so the harness
// strips it beside the tests and runs none of it.
import { hostArgs, MemoryRegion, type Session } from "retroplug-cli";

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

/** A ROM of the run's folder, by file name (`bliptoaster.nes`, `bliptoaster-vrc7.nes`, ...). */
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

/** `retroplug-cli bliptoaster-rom <args>` as a child of this test: the same binary, its pack path inherited. A throw in
 *  the tool is exit 1 with its message on stderr. */
export async function tool(args: string[]): Promise<{ status: number; out: string; err: string }> {
  return cli(["bliptoaster-rom", ...args]);
}

/** `retroplug-cli <args>` as a child of this test (its index, a subcommand), under the same environment, or under
 *  `env` (the whole environment of the child) when given. */
export async function cli(
  args: string[],
  env?: Record<string, string>,
): Promise<{ status: number; out: string; err: string }> {
  const opts = { stdout: "pipe" as const, stderr: "pipe" as const };
  const child = tjs.spawn([tjs.exePath, ...args], env ? { ...opts, env } : opts);
  const [out, err, st] = await Promise.all([text(child.stdout), text(child.stderr), child.wait()]);
  return { status: st.term_signal ? -1 : st.exit_status, out, err };
}

/** This run's environment with `RETROPLUG_PACK_PATH` replaced by `folders`, for a child that must not see the rest. */
export function envWithPackPath(folders: string[]): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(tjs.env)) if (v !== undefined) env[k] = v;
  env.RETROPLUG_PACK_PATH = folders.join(":");
  return env;
}

/** An environment variable of this run, or undefined. */
export function envVar(name: string): string | undefined {
  return tjs.env[name];
}

/** The folders on the pack path this run was given (`RETROPLUG_PACK_PATH`, split on `:` and `;`). */
export function packPathFolders(): string[] {
  return (tjs.env.RETROPLUG_PACK_PATH ?? "").split(/[:;]/).filter((p) => p !== "");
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

/** The pack's halves, by name (the CLI's pack loader serves them). */
export const app = (): Promise<any> => import("pack:bliptoaster/app");
export const cliHalf = (): Promise<any> => import("pack:bliptoaster/cli");

/** A file of the pack's folder (the run's working directory), as JSON. */
export function packFile(s: Session, path: string): any {
  const bytes = s.backend.readFile(path);
  if (!bytes) throw new Error(`no ${path} in the pack's folder (run from it)`);
  return JSON.parse(new TextDecoder().decode(bytes));
}
