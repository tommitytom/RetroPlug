// trackfix's battery tool (packages/native/test/packs/console-fixture/tracker/tools/make-sav.mjs): the bytes it writes
// for `PING:69 PONG:76` are the ones format.ts's writeSlot builds slot by slot, and a bad argument is refused with
// exit 2 and no file. The CLI's render leg and the render baseline's trackfix cases read that battery.
import { test, expect } from "@retroplug/testing";
import { blankSav, writeSlot } from "../../../native/test/packs/console-fixture/tracker/ts/format";

declare const tjs: {
  env: Record<string, string>;
  spawn(args: string[], opts: { stdout: "pipe"; stderr: "pipe" }): {
    stdout: { getReader(): { read(): Promise<{ value?: Uint8Array; done: boolean }> } };
    stderr: { getReader(): { read(): Promise<{ value?: Uint8Array; done: boolean }> } };
    wait(): Promise<{ exit_status: number; term_signal: string | null }>;
  };
  tmpDir: string;
  makeTempDir(template: string): Promise<string>;
  readFile(path: string): Promise<Uint8Array>;
  remove(path: string): Promise<void>;
  stat(path: string): Promise<unknown>;
};

const TOOL = "../native/test/packs/console-fixture/tracker/tools/make-sav.mjs";

async function drain(s: { getReader(): { read(): Promise<{ value?: Uint8Array; done: boolean }> } }): Promise<string> {
  const reader = s.getReader();
  let out = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) out += new TextDecoder().decode(value);
  }
  return out;
}

async function run(args: string[]): Promise<{ status: number; err: string }> {
  const child = tjs.spawn([tjs.env.RP_NODE || "node", TOOL, ...args], { stdout: "pipe", stderr: "pipe" });
  const [, err, status] = await Promise.all([drain(child.stdout), drain(child.stderr), child.wait()]);
  return { status: status.exit_status, err };
}

test("make-sav writes the battery format.ts builds for PING:69 PONG:76, byte for byte", async () => {
  const dir = await tjs.makeTempDir(`${tjs.tmpDir}/rp-make-sav-XXXXXX`);
  const out = `${dir}/metro.sav`;
  const r = await run([out, "PING:69", "PONG:76"]);
  expect(r.status, r.err).toBe(0);
  const want = writeSlot(writeSlot(blankSav(), 0, { name: "PING", note: 69 }), 1, { name: "PONG", note: 76 });
  expect(Array.from(await tjs.readFile(out))).toEqual(Array.from(want));
  await tjs.remove(out);
  await tjs.remove(dir);
});

test("make-sav refuses a name that is too long, a note out of range and no songs, writing nothing", async () => {
  const dir = await tjs.makeTempDir(`${tjs.tmpDir}/rp-make-sav-XXXXXX`);
  const out = `${dir}/bad.sav`;
  for (const args of [[out, "TOOLONG:69"], [out, "PING:0"], [out, "PING:128"], [out, "PING"], [out]]) {
    const r = await run(args);
    expect(r.status, args.join(" ")).toBe(2);
  }
  let exists = true;
  try {
    await tjs.stat(out);
  } catch {
    exists = false;
  }
  expect(exists, "no file was written").toBe(false);
  await tjs.remove(dir);
});
