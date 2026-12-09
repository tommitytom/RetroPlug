// The carts' half of the script-node bundle's contents (script/bundle-no-zod.test.ts holds the shell's): risa's and
// smsggdj's sync nodes are in the bundle, each named by the exact path esbuild reports, so a cart's helper module
// cannot stand in for the node whose type it serves (the shell file holds the bundle to no zod, whatever is in it). The paths
// as bundle-no-zod.test.ts listed them before 81f58bc96. A cart file: it leaves with its carts.
//
// The bundle is built by test/script/bundleInputs.mjs in a node child, as the shell file builds it.
import { test, expect } from "@retroplug/testing";

interface ByteStream {
  getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> };
}
declare const tjs: {
  env: Record<string, string | undefined>;
  spawn(
    args: string[],
    opts: { stdout: "pipe"; stderr: "pipe" },
  ): {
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

async function scriptBundle(): Promise<{ inputs: string[]; bytes: number; appModules: string[] }> {
  const child = tjs.spawn([tjs.env.RP_NODE || "node", "test/script/bundleInputs.mjs"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, status] = await Promise.all([text(child.stdout), text(child.stderr), child.wait()]);
  if (status.term_signal || status.exit_status !== 0) throw new Error(`bundling src/script/bundle.ts failed: ${err}`);
  return JSON.parse(out) as { inputs: string[]; bytes: number; appModules: string[] };
}

test("the script-node bundle carries the carts' sync nodes, and no zod with them", async () => {
  const { inputs } = await scriptBundle();
  for (const node of ["../risa/ts/risaSyncNode.ts", "../smsggdj/ts/smsSyncNode.ts"])
    expect(inputs.includes(node), node).toBe(true);
  const zod = inputs.filter((path) => /(^|[\\/])zod(@[^\\/]*)?[\\/]/.test(path));
  expect(zod.length, `${zod.length} zod modules in the bundle, the first ${zod[0]}`).toBe(0);
});
