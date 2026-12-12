// What the render baseline shares: the CLI itself as a child (its render tool) and an environment for it. Not a
// *.test.ts, so the harness strips it beside the tests and runs none of it. smsggdj's test/parity/run.ts, copied:
// `cli`, `envWith` and `text` are test/cli/rig.ts's, flat here so this folder imports no other (the hash the golden
// records is sources.ts's `fnv1a64Hex`).
import { keepAlive } from "retroplug-cli";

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

/** `retroplug-cli <args>` as a child of this test (its render tool), under this run's environment and pack path, or
 *  under `env` (the child's whole environment) when given. A file waiting on a child is past the host's bounded pump
 *  (about 10 s of waiting, then "session did not complete"), so it opts into the run-until-exit pump first, as
 *  group.ts does: the harness ends the session with tjs.exit when its cases are done. */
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
