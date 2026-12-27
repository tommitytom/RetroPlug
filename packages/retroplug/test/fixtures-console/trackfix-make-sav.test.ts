// trackfix's battery tool (packages/native/test/packs/console-fixture/tracker/tools/make-sav.mjs): the bytes it writes
// for `PING:69 PONG:76` are the ones format.ts's writeSlot builds slot by slot, and a bad argument is refused with
// exit 2 and no file. The CLI's render leg and the render baseline's trackfix cases read that battery.
import { test, expect } from "@retroplug/testing";
import { tjs, spawnCollect } from "@retroplug/testing/tjs";
import { blankSav, writeSlot } from "../../../native/test/packs/console-fixture/tracker/ts/format";

const TOOL = "../native/test/packs/console-fixture/tracker/tools/make-sav.mjs";

const run = (args: string[]) => spawnCollect([tjs.env.RP_NODE || "node", TOOL, ...args]);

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
