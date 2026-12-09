// The carts' halves built as packs (tools/build-pack-halves.mjs, docs/downloadable-packs-part6a3b-plan.md): risa and
// smsggdj each build whole from their real package, the protocol half carries no import and no zod, and the helpers
// risa's app needs are imported from the contracts or bundled in. A cart file (cart-tests.json), moved here verbatim
// from build-pack-halves.test.ts.
import "../_cartPacks";
import { test, expect } from "@retroplug/testing";

// Just enough of txiki's spawn and a child's pipe, declared locally as bundle-protocol.test.ts declares them.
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

async function runNode(script: string): Promise<{ status: number; out: string; err: string }> {
  const child = tjs.spawn([tjs.env.RP_NODE || "node", "-e", script], { stdout: "pipe", stderr: "pipe" });
  const [out, err, s] = await Promise.all([text(child.stdout), text(child.stderr), child.wait()]);
  return { status: s.exit_status, out, err };
}

test("risa builds as a pack: every half, the kit contracts imported and the helpers bundled", async () => {
  // The real package built whole, from a scratch template (docs/downloadable-packs-part6a1-plan.md, Task 11).
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url"), vm = require("vm");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-risa-"));',
    'const pkg = path.join(repo, "packages/risa");',
    'const template = path.join(work, "template.json");',
    'fs.writeFileSync(template, JSON.stringify({ id: "risa", name: "risa", version: "1.0.0", apiLevel: 0, license: "x",',
    '  source: "x", requires: { packs: [], platforms: [] },',
    '  provides: { platforms: [], nodeTypes: ["rp.risa.sync"], roles: ["risa","risa-assets","risa-sync"] }, halves: {} }));',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  const out = path.join(work, "out");',
    '  await m.buildPackHalves({ packageDir: pkg, outDir: out, template });',
    '  const read = (f) => fs.readFileSync(path.join(out, f), "utf8");',
    '  const packJson = JSON.parse(read("pack.json"));',
    '  const ctx = vm.createContext({});',
    '  vm.runInContext(read("js/protocol.js"), ctx);',
    '  console.log(JSON.stringify({ halves: Object.keys(packJson.halves), app: read("js/app.js"),',
    '    cli: fs.existsSync(path.join(out, "js/cli.js")) ? read("js/cli.js") : "", protocol: read("js/protocol.js"),',
    '    registered: ctx.__rp_scriptNodes.map((n) => n.id) }));',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '}).catch((e) => { console.error(e.message); process.exit(1); });',
  ].join("\n");
  const r = await runNode(script);
  expect(r.status, r.err).toBe(0);
  const got = JSON.parse(r.out) as { halves: string[]; app: string; cli: string; protocol: string; registered: string[] };
  expect([...got.halves].sort()).toEqual(["app","cli","protocol","ui","views"]);
  expect(got.registered).toEqual(["rp.risa.sync"]);
  expect(/^\s*import\b/m.test(got.protocol)).toBe(false);
  expect(got.app.includes('from "@retroplug/dsp/kitJobs"')).toBe(true);
  expect(got.app.includes('from "@retroplug/dsp/chain"')).toBe(true);
  expect(got.app.includes('from "@retroplug/dsp/pack"')).toBe(false);
  expect(got.app.includes('from "@retroplug/tracker/nes/font"')).toBe(false);
  expect(got.cli.includes('from "@retroplug/n8/bridge"')).toBe(true);
  // The protocol half names its node type and holds no zod (the halves tool refuses one).
  expect(got.protocol.includes("rp.risa.sync")).toBe(true);
  expect(/["']zod(\/[^"']*)?["']/.test(got.protocol)).toBe(false);
});

test("smsggdj builds as a pack: app, ui and protocol", async () => {
  // The real package built whole, from a scratch template (docs/downloadable-packs-part6a1-plan.md, Task 11).
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url"), vm = require("vm");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-smsggdj-"));',
    'const pkg = path.join(repo, "packages/smsggdj");',
    'const template = path.join(work, "template.json");',
    'fs.writeFileSync(template, JSON.stringify({ id: "smsggdj", name: "smsggdj", version: "1.0.0", apiLevel: 0, license: "x",',
    '  source: "x", requires: { packs: [], platforms: [] },',
    '  provides: { platforms: [], nodeTypes: ["rp.smsggdj.sync"], roles: ["sms-sync"] }, halves: {} }));',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  const out = path.join(work, "out");',
    '  await m.buildPackHalves({ packageDir: pkg, outDir: out, template });',
    '  const read = (f) => fs.readFileSync(path.join(out, f), "utf8");',
    '  const packJson = JSON.parse(read("pack.json"));',
    '  const ctx = vm.createContext({});',
    '  vm.runInContext(read("js/protocol.js"), ctx);',
    '  console.log(JSON.stringify({ halves: Object.keys(packJson.halves), app: read("js/app.js"),',
    '    cli: fs.existsSync(path.join(out, "js/cli.js")) ? read("js/cli.js") : "", protocol: read("js/protocol.js"),',
    '    registered: ctx.__rp_scriptNodes.map((n) => n.id) }));',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '}).catch((e) => { console.error(e.message); process.exit(1); });',
  ].join("\n");
  const r = await runNode(script);
  expect(r.status, r.err).toBe(0);
  const got = JSON.parse(r.out) as { halves: string[]; app: string; cli: string; protocol: string; registered: string[] };
  expect([...got.halves].sort()).toEqual(["app","protocol","ui"]);
  expect(got.registered).toEqual(["rp.smsggdj.sync"]);
  expect(/^\s*import\b/m.test(got.protocol)).toBe(false);
  // The protocol half names its node type and holds no zod (the halves tool refuses one).
  expect(got.protocol.includes("rp.smsggdj.sync")).toBe(true);
  expect(/["']zod(\/[^"']*)?["']/.test(got.protocol)).toBe(false);
});
