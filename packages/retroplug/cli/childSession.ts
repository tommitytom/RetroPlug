// Running a session file in a CHILD retroplug-cli process, shared by the `test` and `run` tools.
//
// Both need this rather than importing the session into their own process, and for the same reason: the
// dispatcher has ALREADY booted a control plane for the tool itself (cli/cli.ts calls runSession /
// runLongSession before handing over), so a session file that calls bootSession() again would be the
// second control plane over one native Engine. That does not work: each publishes the engine's whole
// graph through its own EngineGraph, so either one's next edit publishes a graph without the other's
// systems, which frees their cores (src/bootSession.ts). The dispatcher and the SDK are also separate
// bundles with a system-id counter each, so the session's boot is refused any system id that the tool's
// cores still hold.
//
// Spawning also gives `test` the per-file isolation it needs anyway: a fresh Engine per file, and a fresh
// config dir so runs never cross-contaminate.

/** Just enough of a WHATWG ReadableStream for what we do with a child's pipe. Declared locally, like the
 *  `tjs` surface below, rather than pulling the DOM lib into this package's tsconfig for one type. */
interface ByteStream {
  getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> };
}

declare function setTimeout(fn: () => void, ms: number): number; // txiki's timers
declare function clearTimeout(id: number): void;

declare const tjs: {
  exePath: string;
  env: Record<string, string>;
  spawn(
    args: string[],
    options?: { env?: Record<string, string>; stdout?: "inherit" | "pipe" | "ignore"; stderr?: "inherit" | "pipe" | "ignore" },
  ): {
    wait(): Promise<{ exit_status: number; term_signal: string | null }>;
    kill(signal: "SIGKILL"): void;
    stdout: ByteStream | null;
    stderr: ByteStream | null;
  };
};

/** How long a killed child's pipes are still read. They close with it, unless a process it started holds them. */
const PIPE_GRACE_MS = 1000;

type Child = ReturnType<typeof tjs.spawn>;

/** Kill `proc` if `finished` has not settled after `timeoutMs`, and say whether that happened. SIGKILL, since a child
 *  stuck in a synchronous loop runs no handler. Resolves once `finished` has, or PIPE_GRACE_MS after the kill. Only
 *  the child itself is killed: a process it started and left running outlives it. */
async function within(proc: Child, finished: Promise<unknown>, timeoutMs: number): Promise<boolean> {
  let timedOut = false;
  let timer = 0;
  const gaveUp = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      timedOut = true;
      try {
        proc.kill("SIGKILL");
      } catch {
        // it has exited, and only its pipes are still open
      }
      timer = setTimeout(resolve, PIPE_GRACE_MS);
    }, timeoutMs);
  });
  await Promise.race([finished, gaveUp]);
  clearTimeout(timer);
  return timedOut;
}

/** Run `sessionPath` (a `.js` session) in a child retroplug-cli, inheriting stdio. Resolves to the
 *  child's exit code, treating a signal death as a failure. `env` overrides are merged over our own. */
export async function spawnSession(
  sessionPath: string,
  args: string[],
  env?: Record<string, string>,
): Promise<number> {
  const proc = tjs.spawn([tjs.exePath, sessionPath, ...args], {
    env: env ? { ...tjs.env, ...env } : tjs.env,
  });
  return exitCode(await proc.wait());
}

/** spawnSession with a limit: a child still running after `timeoutMs` is killed and reported as `timedOut`. */
export async function spawnSessionTimed(
  sessionPath: string,
  args: string[],
  env: Record<string, string>,
  timeoutMs: number,
): Promise<{ code: number; timedOut: boolean }> {
  const proc = tjs.spawn([tjs.exePath, sessionPath, ...args], { env: { ...tjs.env, ...env } });
  const exited = proc.wait();
  const timedOut = await within(proc, exited, timeoutMs);
  return { code: exitCode(await exited), timedOut };
}

function exitCode(status: { exit_status: number; term_signal: string | null }): number {
  return status.term_signal ? 1 : status.exit_status;
}

/** Pump one piped stream into `sink` as it arrives. Chunks from stdout and stderr land in ONE array so
 *  the merged text keeps roughly the order the child wrote it - a TAP line and the emulator log that
 *  explains it stay together, which is the whole point of reading a failed file's output. */
async function drain(stream: ByteStream | null, sink: Uint8Array[]): Promise<void> {
  if (!stream) return;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) sink.push(value);
  }
}

/** Like spawnSession, but CAPTURES the child's stdout+stderr instead of inheriting, and resolves with
 *  the merged text. Needed to run files concurrently: with inherited stdio several children write to
 *  the same terminal at once and the TAP streams shred each other.
 *
 *  Both pipes are drained CONCURRENTLY with the wait, not one after the other. A child that fills the
 *  stderr pipe buffer while we sit on `stdout.text()` would block forever otherwise - the classic pipe
 *  deadlock, and one that would only show up on a test file noisy enough to fill 64K.
 *
 *  A child still running (or whose pipes are still open) after `timeoutMs` is killed and reported as `timedOut`, with
 *  what it had written by then. */
export async function spawnSessionCaptured(
  sessionPath: string,
  args: string[],
  env: Record<string, string>,
  timeoutMs: number,
): Promise<{ code: number; output: string; timedOut: boolean }> {
  const proc = tjs.spawn([tjs.exePath, sessionPath, ...args], {
    env: { ...tjs.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });

  const chunks: Uint8Array[] = [];
  const exited = proc.wait();
  const drained = Promise.all([drain(proc.stdout, chunks), drain(proc.stderr, chunks), exited]);
  const timedOut = await within(proc, drained, timeoutMs);
  const status = await exited;

  // Concatenate before decoding: a multi-byte UTF-8 sequence split across two chunks would decode to
  // replacement characters if each chunk were decoded on its own.
  let total = 0;
  for (const c of chunks) total += c.length;
  const merged = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { merged.set(c, at); at += c.length; }

  return {
    code: exitCode(status),
    output: new TextDecoder().decode(merged),
    timedOut,
  };
}
