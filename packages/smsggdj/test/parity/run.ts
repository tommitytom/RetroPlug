// What the render baseline shares: the CLI itself as a child (its render tool), an environment for it, and the hash the
// golden records. Not a *.test.ts, so the harness strips it beside the tests and runs none of it. `cli`, `envWith` and
// `text` are test/cli/rig.ts's, flat here so this folder imports no other; `fnv1a64Hex` is RetroPlug's
// (test-native/kit/sources.ts), copied.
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
 *  under `env` (the child's whole environment) when given. */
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

/** FNV-1a-64 of `bytes` as 16 lowercase hex digits (rp::hash::fnv1a64, the kit baseline's bank hash). The 64-bit
 *  state is two 32-bit halves: the prime is 2^40 + 0x1b3, so a multiply is the state times 0x1b3 plus the state
 *  shifted left 40, each half exact in a double before it is reduced. */
export function fnv1a64Hex(bytes: Uint8Array): string {
  let hi = 0xcbf29ce4;
  let lo = 0x84222325;
  for (let i = 0; i < bytes.length; i++) {
    lo = (lo ^ bytes[i]) >>> 0;
    const loProduct = lo * 0x1b3;
    const carry = Math.floor(loProduct / 0x100000000);
    const newHi = (Math.imul(hi, 0x1b3) >>> 0) + carry + (((lo & 0xffffff) << 8) >>> 0);
    lo = loProduct >>> 0;
    hi = newHi >>> 0;
  }
  return hi.toString(16).padStart(8, "0") + lo.toString(16).padStart(8, "0");
}
