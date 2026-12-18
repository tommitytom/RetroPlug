// tools/build-pack-halves.mjs (docs/downloadable-packs-m2c-plan.md): a package's halves built as a pack's, each one ES
// module importing only contract modules, and a package importing another package's module refused.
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

test("the fixture's halves are built, each importing only contracts, and its pack.json written", async () => {
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-halves-"));',
    'const fixture = path.join(repo, "packages/native/test/packs/ts-fixture");',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  const pack = await m.buildPackHalves({ packageDir: fixture, outDir: work, template: path.join(fixture, "pack.json") });',
    '  const imports = {};',
    '  for (const half of Object.keys(pack.halves)) {',
    '    const src = fs.readFileSync(path.join(work, pack.halves[half]), "utf8");',
    '    imports[half] = [...src.matchAll(/^import[^"\']*["\']([^"\']+)["\']/gm)].map((x) => x[1]);',
    '  }',
    '  const contracts = m.packExternals();',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '  process.stdout.write(JSON.stringify({ pack, imports, contracts }));',
    '}).catch((e) => { process.stderr.write(String(e && e.stack || e)); process.exit(1); });',
  ].join("\n");
  const run = await runNode(script);
  if (run.status !== 0) throw new Error(run.err);
  const { pack, imports, contracts } = JSON.parse(run.out) as {
    pack: { apiLevel: number; halves: Record<string, string> };
    imports: Record<string, string[]>;
    contracts: string[];
  };
  expect(pack.halves).toEqual({ app: "js/app.js", ui: "js/ui.js", cli: "js/cli.js" });
  expect(pack.apiLevel > 0).toBe(true);
  for (const [half, list] of Object.entries(imports)) {
    for (const name of list) {
      if (!contracts.includes(name)) throw new Error(`${half} imports ${name}, which is not a contract`);
    }
  }
  expect(imports.app).toEqual(["@retroplug/core/definePackage"]);
});

test("an app half that imports zod imports it from the host rather than bundling it", async () => {
  // zod is a SHARED_LIBRARIES entry (scripts/lib/contracts.mjs): one copy, the host's, so a pack's schemas and the
  // shell's are one type system, and an app half stays small.
  const app = [
    'import { z } from "zod";',
    'import { definePackage } from "@retroplug/core/definePackage";',
    "export const schema = z.object({",
    "  level: z.number().min(0).max(1).catch(0.5),",
    '  mode: z.enum(["a", "b"]).catch("a"),',
    "});",
    "export default definePackage({});",
  ].join("\n") + "\n";
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-zod-"));',
    'const pkg = path.join(work, "pkg");',
    'fs.mkdirSync(path.join(pkg, "ts"), { recursive: true });',
    'fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "zodfix", private: true,',
    '  retroplug: { app: "ts/app.ts" } }));',
    `fs.writeFileSync(path.join(pkg, "ts/app.ts"), ${JSON.stringify(app)});`,
    'const template = path.join(work, "template.json");',
    'fs.writeFileSync(template, JSON.stringify({ id: "zodfix", name: "x", version: "0.1.0", apiLevel: 0,',
    '  license: "MIT", source: "x", requires: { packs: [], platforms: [] },',
    '  provides: { platforms: [], nodeTypes: [], roles: [] }, halves: {} }));',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  const pack = await m.buildPackHalves({ packageDir: pkg, outDir: path.join(work, "v"), template });',
    '  const src = fs.readFileSync(path.join(work, "v", pack.halves.app), "utf8");',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '  process.stdout.write(JSON.stringify({ bytes: Buffer.byteLength(src),',
    '    imports: /^import[^"\']*["\']zod["\']/m.test(src), bundled: /class ZodError|\\$ZodError/.test(src) }));',
    '}).catch((e) => { process.stderr.write(String(e && e.stack || e)); process.exit(1); });',
  ].join("\n");
  const run = await runNode(script);
  if (run.status !== 0) throw new Error(run.err);
  const got = JSON.parse(run.out) as { bytes: number; imports: boolean; bundled: boolean };
  expect(got.imports).toBe(true);
  expect(got.bundled).toBe(false);
  expect(got.bytes < 64 * 1024, `app.js is ${got.bytes} bytes`).toBe(true);
});

test("a half's class fields lower as the tool's own TypeScript options say, whatever tsconfig is nearest", async () => {
  // A package whose own tsconfig asks for define semantics (ES2022, as a cart repo's may): the bundle still assigns
  // its fields in the constructor, as every half in the tree does (tools/ts-options.js), so a pack's bytes do not
  // depend on the tsconfig.json beside it.
  const app = [
    'import { definePackage } from "@retroplug/core/definePackage";',
    "export class Held {",
    "  kept = 1;",
    "  constructor(readonly rom: number) {}",
    "}",
    "export default definePackage({});",
  ].join("\n") + "\n";
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-fields-"));',
    'const pkg = path.join(work, "pkg");',
    'fs.mkdirSync(path.join(pkg, "ts"), { recursive: true });',
    'fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "fieldfix", private: true,',
    '  retroplug: { app: "ts/app.ts" } }));',
    'fs.writeFileSync(path.join(pkg, "tsconfig.json"), JSON.stringify({ compilerOptions: { target: "ES2022" } }));',
    `fs.writeFileSync(path.join(pkg, "ts/app.ts"), ${JSON.stringify(app)});`,
    'const template = path.join(work, "template.json");',
    'fs.writeFileSync(template, JSON.stringify({ id: "fieldfix", name: "x", version: "0.1.0", apiLevel: 0,',
    '  license: "MIT", source: "x", requires: { packs: [], platforms: [] },',
    '  provides: { platforms: [], nodeTypes: [], roles: [] }, halves: {} }));',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  await m.buildPackHalves({ packageDir: pkg, outDir: path.join(work, "v"), template });',
    '  const src = fs.readFileSync(path.join(work, "v/js/app.js"), "utf8");',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '  process.stdout.write(JSON.stringify({ defined: /__publicField/.test(src),',
    '    assigned: /this\\.rom = rom/.test(src) && /this\\.kept = 1/.test(src) }));',
    '}).catch((e) => { process.stderr.write(String(e && e.stack || e)); process.exit(1); });',
  ].join("\n");
  const run = await runNode(script);
  if (run.status !== 0) throw new Error(run.err);
  expect(JSON.parse(run.out)).toEqual({ defined: false, assigned: true });
});

test("a package importing another package's module is refused, naming it", async () => {
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-halves-"));',
    'fs.mkdirSync(path.join(work, "pkg/ts"), { recursive: true });',
    'fs.writeFileSync(path.join(work, "pkg/package.json"), JSON.stringify({ retroplug: { app: "ts/app.ts" } }));',
    'fs.writeFileSync(path.join(work, "pkg/ts/app.ts"), \'import app from "@retroplug/sameboy/app"; export default app;\');',
    'fs.writeFileSync(path.join(work, "pack.json"), JSON.stringify({ id: "x", halves: {} }));',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href)',
    '  .then((m) => m.buildPackHalves({ packageDir: path.join(work, "pkg"), outDir: path.join(work, "out"),',
    '    template: path.join(work, "pack.json") }))',
    '  .then(() => { process.stdout.write("built"); }, (e) => { process.stdout.write(String(e.message)); })',
    '  .finally(() => fs.rmSync(work, { recursive: true, force: true }));',
  ].join("\n");
  const run = await runNode(script);
  expect(run.out.includes("@retroplug/sameboy/app, which is not a contract module")).toBe(true);
});

// Runs the tool's CLI on n8's script pack from the repository root (the cases above run from the package, two levels
// down; n8 has no pack.json, so the template is a scratch one declaring `declared`) and prints a JSON record of the
// exit status, the streams and, when it wrote one, the pack's files.
function toolScript(declared: string[], only: string): string {
  return [
    'const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-script-test-"));',
    'const template = path.join(work, "template.json");',
    'fs.writeFileSync(template, JSON.stringify({ id: "n8", name: "x", version: "1.0.0", apiLevel: 0,',
    '  license: "MIT", source: "x", requires: { packs: [], platforms: [] },',
    `  provides: { platforms: [], nodeTypes: ${JSON.stringify(declared)}, roles: [] }, halves: {} }));`,
    'const out = path.join(work, "v");',
    'const r = cp.spawnSync(process.execPath, [path.join(repo, "tools/build-pack-halves.mjs"),',
    `  path.join(repo, "packages/n8"), out, template, "--only", ${JSON.stringify(only)}],`,
    '  { encoding: "utf8", cwd: repo });',
    'const read = (f) => { try { return fs.readFileSync(path.join(out, f), "utf8"); } catch (e) { return null; } };',
    'const rec = { status: r.status, stderr: r.stderr, pack: read("pack.json"), whole: read("js/script.js"),',
    '  runtime: read("js/script.device.js") };',
    'fs.rmSync(work, { recursive: true, force: true });',
    'process.stdout.write(JSON.stringify(rec));',
  ].join("\n");
}

interface ToolRun {
  status: number;
  stderr: string;
  pack: string | null;
  whole: string | null;
  runtime: string | null;
}

test("a package's device script pack becomes the pack's script half: the two ES5 bundles and the script member", async () => {
  const run = await runNode(toolScript(["rp.n8.midi-policy"], "script"));
  if (run.status !== 0) throw new Error(run.err);
  const rec = JSON.parse(run.out) as ToolRun;
  expect(rec.status, rec.stderr).toBe(0);
  const pack = JSON.parse(rec.pack as string);
  expect(pack.halves).toEqual({ script: "js/script.js" });
  expect(pack.script).toEqual({ runtime: "js/script.device.js", heapBytes: 24576, nodeTypes: ["rp.n8.midi-policy"] });
  // The bundles are the toolchain's ES5: no module syntax, the strict directive first.
  const whole = rec.whole as string;
  expect(whole.startsWith('"use strict"')).toBe(true);
  expect(/\bexport\b|\bimport\b/.test(whole)).toBe(false);
  expect((rec.runtime as string).length).toBeGreaterThan(0);
});

test("a script half whose types the template does not declare is refused, naming the type", async () => {
  const run = await runNode(toolScript([], "script"));
  if (run.status !== 0) throw new Error(run.err);
  const rec = JSON.parse(run.out) as ToolRun;
  expect(rec.status).toBe(1);
  expect(rec.stderr.includes(
    "the script half defines rp.n8.midi-policy, which the template's provides.nodeTypes does not declare")).toBe(true);
});

// The script half from a toolchain output folder (--script-from): copied, not rebuilt, and held to the template.
function scriptFromScript(declared: string[], files: boolean): string {
  return [
    'const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-script-from-"));',
    'const from = path.join(work, "toolchain");',
    'fs.mkdirSync(from);',
    `if (${files}) {`,
    '  fs.writeFileSync(path.join(from, "n8.js"), "var whole = 1;\\n");',
    '  fs.writeFileSync(path.join(from, "n8.device.js"), "var device = 1;\\n");',
    '  fs.writeFileSync(path.join(from, "n8.types.json"), JSON.stringify(["rp.n8.midi-policy"]));',
    '}',
    'const template = path.join(work, "template.json");',
    'fs.writeFileSync(template, JSON.stringify({ id: "n8", name: "x", version: "0.1.0", apiLevel: 0,',
    '  license: "MIT", source: "x", requires: { packs: [], platforms: [] },',
    `  provides: { platforms: [], nodeTypes: ${JSON.stringify(declared)}, roles: [] }, halves: {} }));`,
    'const out = path.join(work, "v");',
    'const r = cp.spawnSync(process.execPath, [path.join(repo, "tools/build-pack-halves.mjs"),',
    '  path.join(repo, "packages/n8"), out, template, "--only", "script", "--script-from", from],',
    '  { encoding: "utf8", cwd: repo });',
    'const read = (f) => { try { return fs.readFileSync(path.join(out, f), "utf8"); } catch (e) { return null; } };',
    'const rec = { status: r.status, stderr: r.stderr, pack: read("pack.json"), whole: read("js/script.js"),',
    '  runtime: read("js/script.device.js") };',
    'fs.rmSync(work, { recursive: true, force: true });',
    'process.stdout.write(JSON.stringify(rec));',
  ].join("\n");
}

test("--script-from copies a toolchain's bundles in as the script half, held to the template's types", async () => {
  const run = await runNode(scriptFromScript(["rp.n8.midi-policy"], true));
  if (run.status !== 0) throw new Error(run.err);
  const rec = JSON.parse(run.out) as ToolRun;
  expect(rec.status, rec.stderr).toBe(0);
  expect(rec.whole).toBe("var whole = 1;\n");
  expect(rec.runtime).toBe("var device = 1;\n");
  const pack = JSON.parse(rec.pack as string) as { halves: Record<string, string>; script: unknown };
  expect(pack.halves).toEqual({ script: "js/script.js" });
  expect(pack.script).toEqual({ runtime: "js/script.device.js", heapBytes: 24576, nodeTypes: ["rp.n8.midi-policy"] });

  const undeclared = JSON.parse((await runNode(scriptFromScript([], true))).out) as ToolRun;
  expect(undeclared.status).toBe(1);
  expect(undeclared.stderr.includes("the script half defines rp.n8.midi-policy, which the template's " +
    "provides.nodeTypes does not declare"), undeclared.stderr).toBe(true);
});

test("--script-from naming a folder without the toolchain's files is refused, saying what builds them", async () => {
  const rec = JSON.parse((await runNode(scriptFromScript(["rp.n8.midi-policy"], false))).out) as ToolRun;
  expect(rec.status).toBe(1);
  expect(rec.stderr.includes("retroplug-n8-script-pack"), rec.stderr).toBe(true);
});

test("a package's protocol member is built as a pack's protocol and placer halves", async () => {
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url"), vm = require("vm");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-protocol-"));',
    'const fixture = path.join(repo, "packages/native/test/packs/ts-fixture/protocol");',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  const pack = await m.buildPackHalves({ packageDir: fixture, outDir: work, template: path.join(fixture, "pack.json") });',
    '  const bundle = fs.readFileSync(path.join(work, "js/protocol.js"), "utf8");',
    '  const ctx = vm.createContext({});',
    '  vm.runInContext(bundle, ctx);',
    '  console.log(JSON.stringify({ halves: pack.halves, protocol: pack.protocol,',
    '    registered: ctx.__rp_scriptNodes.map((n) => n.id), imports: /^\\s*import\\b/m.test(bundle) }));',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '}).catch((e) => { console.error(e.message); process.exit(1); });',
  ].join("\n");
  const r = await runNode(script);
  expect(r.status, r.err).toBe(0);
  const got = JSON.parse(r.out);
  expect(got.halves).toEqual({ app: "js/app.js", protocol: "js/protocol.js", placer: "js/placer.js" });
  expect(got.protocol).toEqual({
    nodes: [{ type: "rp.tsfix-proto.echo", midiIn: "in", writes: [], midiOut: true }],
    roles: { "tsfix-proto": "rp.tsfix-proto.echo" },
  });
  expect(got.registered).toEqual(["rp.tsfix-proto.echo"]);
  expect(got.imports).toBe(false);
});

test("a protocol module importing another package is refused", async () => {
  // A scratch package: its node module imports @retroplug/sameboy, which a protocol half may not carry; then zod and an
  // unexported core subpath.
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-protocol-bad-"));',
    'const pkg = path.join(work, "pkg");',
    'fs.mkdirSync(path.join(pkg, "ts"), { recursive: true });',
    'fs.writeFileSync(path.join(pkg, "ts/nodes.ts"), "import { x } from \\"@retroplug/sameboy/cartridge\\";\\nexport default [x];\\n");',
    'const manifest = (extra) => ({ name: "bad", private: true, retroplug: { protocol: { module: "ts/nodes.ts",',
    '  nodes: [{ type: "rp.bad.n" }], roles: {}, ...extra } } });',
    'const template = path.join(work, "pack.json");',
    'fs.writeFileSync(template, JSON.stringify({ id: "bad", name: "b", version: "1.0.0", apiLevel: 0, license: "x",',
    '  source: "x", requires: { packs: [], platforms: [] }, provides: { platforms: [], nodeTypes: ["rp.bad.n"],',
    '  roles: [] }, halves: {} }));',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  const out = {};',
    '  for (const [name, extra] of [["foreign", {}], ["zod", {}], ["subpath", {}]]) {',
    '    if (name === "zod") fs.writeFileSync(path.join(pkg, "ts/nodes.ts"), "import { z } from \\"zod\\";\\nexport default [z];\\n");',
    '    if (name === "subpath") fs.writeFileSync(path.join(pkg, "ts/nodes.ts"), "import { x } from \\"@retroplug/core/nope\\";\\nexport default [x];\\n");',
    '    fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify(manifest(extra)));',
    '    try { await m.buildPackHalves({ packageDir: pkg, outDir: path.join(work, name), template }); out[name] = "built"; }',
    '    catch (e) { out[name] = e.message; }',
    '  }',
    '  console.log(JSON.stringify(out));',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '});',
  ].join("\n");
  const r = await runNode(script);
  expect(r.status, r.err).toBe(0);
  const got = JSON.parse(r.out);
  expect(got.foreign.includes("imports @retroplug/sameboy/cartridge: a protocol half bundles @retroplug/core alone"),
    got.foreign).toBe(true);
  expect(got.zod.includes("imports zod: a protocol half's nodes run in the script contexts, which carry no schema library"),
    got.zod).toBe(true);
  expect(got.subpath.includes("@retroplug/core/nope is not a module @retroplug/core exports"), got.subpath).toBe(true);
});

// A recording registrar a kinds bundle runs against, in a bare vm context: no process, and console absent.
const RECORD = [
  'const calls = [];',
  'const ctx = vm.createContext({ __rp_registerKindItems(kind, items, ids) {',
  '  calls.push({ kind, ids, itemIds: items.map((i) => i.id) });',
  '} });',
].join("\n");

test("a package's kind items are built as a pack's kinds half and kinds member", async () => {
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url"), vm = require("vm");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-kinds-"));',
    'const fixture = path.join(repo, "packages/native/test/packs/ts-fixture/kinds");',
    RECORD,
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  const pack = await m.buildPackHalves({ packageDir: fixture, outDir: work, template: path.join(fixture, "pack.json") });',
    '  const bundle = fs.readFileSync(path.join(work, "js/kinds.js"), "utf8");',
    '  vm.runInContext(bundle, ctx);',
    '  console.log(JSON.stringify({ halves: pack.halves, kinds: pack.kinds, calls, imports: /^\\s*import\\b/m.test(bundle) }));',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '}).catch((e) => { console.error(e.message); process.exit(1); });',
  ].join("\n");
  const r = await runNode(script);
  expect(r.status, r.err).toBe(0);
  const got = JSON.parse(r.out);
  expect(got.halves).toEqual({ app: "js/app.js", kinds: "js/kinds.js" });
  expect(got.kinds).toEqual({ controllerApps: [{ id: "tsfix-app" }] });
  expect(got.calls).toEqual([{ kind: "controllerApps", ids: ["tsfix-app"], itemIds: ["tsfix-app"] }]);
  expect(got.imports).toBe(false);
});

test("lsdj-launchpad's real kind items build as a pack's, with their data and their runtime", async () => {
  // The real package, built from a temp template with only its kinds half (its app half imports other packages, which
  // the app half bundler refuses). Its runtime imports @retroplug/lsdj/playback/predict, which the bundle must carry,
  // and the bundle runs in a context with no process and no console.
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url"), vm = require("vm");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-lsdj-kinds-"));',
    'const pkg = path.join(repo, "packages/lsdj-launchpad");',
    'const template = path.join(work, "template.json");',
    'fs.writeFileSync(template, JSON.stringify({ id: "lsdj-launchpad", name: "l", version: "1.0.0", apiLevel: 0, license: "x",',
    '  source: "x", requires: { packs: [], platforms: [] }, provides: { platforms: [], nodeTypes: [], roles: [] }, halves: {} }));',
    RECORD,
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  const out = path.join(work, "out");',
    '  const pack = await m.buildPackHalves({ packageDir: pkg, outDir: out, template, only: ["kinds"] });',
    '  const bundle = fs.readFileSync(path.join(out, "js/kinds.js"), "utf8");',
    '  vm.runInContext(bundle, ctx);',
    '  const manifest = JSON.parse(fs.readFileSync(path.join(pkg, "package.json"), "utf8")).retroplug.protocol.kinds;',
    '  console.log(JSON.stringify({ halves: Object.keys(pack.halves), kinds: pack.kinds, manifest, calls, ownRegistry: bundle.includes("registerControllerApps") }));',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '}).catch((e) => { console.error(e.message); process.exit(1); });',
  ].join("\n");
  const r = await runNode(script);
  expect(r.status, r.err).toBe(0);
  const got = JSON.parse(r.out);
  expect(got.ownRegistry).toBe(false);
  expect(got.halves).toEqual(["kinds"]);
  const dropModule = (entries: Record<string, unknown>[]) => entries.map(({ module: _m, ...rest }) => rest);
  expect(got.kinds).toEqual({ controllerApps: dropModule(got.manifest.controllerApps) });
  expect(got.calls).toEqual([{ kind: "controllerApps", ids: ["lsdj-midimap"], itemIds: ["lsdj-midimap"] }]);
});

test("a kinds half importing a schema or UI library, or a kind's own registry, is refused", async () => {
  const SPECS = ["zod", "react", "react/jsx-runtime", "lvgljs", "lvgljs-ui", "@retroplug/launchpad/apps"];
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-kinds-bad-"));',
    'const pkg = path.join(work, "pkg");',
    'fs.mkdirSync(path.join(pkg, "ts"), { recursive: true });',
    'fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "bad", private: true, retroplug: {',
    '  protocol: { kinds: { controllerApps: [{ id: "bad-app", module: "ts/rt.ts" }] } } } }));',
    'const template = path.join(work, "pack.json");',
    'fs.writeFileSync(template, JSON.stringify({ id: "bad", name: "b", version: "1.0.0", apiLevel: 0, license: "x",',
    '  source: "x", requires: { packs: [], platforms: [] }, provides: { platforms: [], nodeTypes: [], roles: [] }, halves: {} }));',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  const out = {};',
    `  for (const spec of ${JSON.stringify(SPECS)}) {`,
    '    fs.writeFileSync(path.join(pkg, "ts/rt.ts"), "import { x } from \\"" + spec + "\\";\\nexport default { id: \\"bad-app\\", x };\\n");',
    '    try { await m.buildPackHalves({ packageDir: pkg, outDir: path.join(work, spec.replace(/\\W/g, "_")), template }); out[spec] = "built"; }',
    '    catch (e) { out[spec] = e.message; }',
    '  }',
    '  console.log(JSON.stringify(out));',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '});',
  ].join("\n");
  const r = await runNode(script);
  expect(r.status, r.err).toBe(0);
  const got = JSON.parse(r.out);
  for (const spec of SPECS.slice(0, 5)) {
    expect(got[spec].includes(`imports ${spec}: a kinds half runs in the script contexts, which carry no schema or UI library`),
      got[spec]).toBe(true);
  }
  expect(got["@retroplug/launchpad/apps"].includes("imports @retroplug/launchpad/apps: a kinds half registers its items " +
    "through __rp_registerKindItems, never the kind's own registry"), got["@retroplug/launchpad/apps"]).toBe(true);
});

test("a kinds entry with no id or no module is refused", async () => {
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-kinds-entry-"));',
    'const pkg = path.join(work, "pkg");',
    'fs.mkdirSync(pkg, { recursive: true });',
    'const template = path.join(work, "pack.json");',
    'fs.writeFileSync(template, JSON.stringify({ id: "bad", name: "b", version: "1.0.0", apiLevel: 0, license: "x",',
    '  source: "x", requires: { packs: [], platforms: [] }, provides: { platforms: [], nodeTypes: [], roles: [] }, halves: {} }));',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  const out = {};',
    '  for (const [name, entry] of [["noId", { module: "ts/rt.ts" }], ["noModule", { id: "bad-app" }]]) {',
    '    fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "bad", private: true, retroplug: {',
    '      protocol: { kinds: { controllerApps: [entry] } } } }));',
    '    try { await m.buildPackHalves({ packageDir: pkg, outDir: path.join(work, name), template }); out[name] = "built"; }',
    '    catch (e) { out[name] = e.message; }',
    '  }',
    '  console.log(JSON.stringify(out));',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '});',
  ].join("\n");
  const r = await runNode(script);
  expect(r.status, r.err).toBe(0);
  const got = JSON.parse(r.out);
  expect(got.noId).toBe("a retroplug.protocol.kinds.controllerApps entry has no id");
  expect(got.noModule).toBe("retroplug.protocol.kinds.controllerApps: bad-app has no module");
});

test("a package declaring a contribution kind of its own, and a runtime reaching a kind's registry through another module, are refused", async () => {
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-kinds-own-"));',
    'const pkg = path.join(work, "pkg");',
    'fs.mkdirSync(path.join(pkg, "ts"), { recursive: true });',
    'const template = path.join(work, "pack.json");',
    'fs.writeFileSync(template, JSON.stringify({ id: "bad", name: "b", version: "1.0.0", apiLevel: 0, license: "x",',
    '  source: "x", requires: { packs: [], platforms: [] }, provides: { platforms: [], nodeTypes: [], roles: [] }, halves: {} }));',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  const out = {};',
    '  const run = async (name, retroplug) => {',
    '    fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "bad", private: true, retroplug }));',
    '    try { await m.buildPackHalves({ packageDir: pkg, outDir: path.join(work, name), template }); out[name] = "built"; }',
    '    catch (e) { out[name] = e.message; }',
    '  };',
    '  await run("own", { kinds: { thing: {} } });',
    '  fs.writeFileSync(path.join(pkg, "ts/rt.ts"), "import { controllerSessionNode as x } from \\"@retroplug/launchpad/controllerSession\\";\\nexport default { id: \\"bad-app\\", x };\\n");',
    '  await run("transitive", { protocol: { kinds: { controllerApps: [{ id: "bad-app", module: "ts/rt.ts" }] } } });',
    '  console.log(JSON.stringify(out));',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '});',
  ].join("\n");
  const r = await runNode(script);
  expect(r.status, r.err).toBe(0);
  const got = JSON.parse(r.out);
  expect(got.own).toBe("retroplug.kinds: a pack cannot declare a contribution kind of its own (docs/downloadable-packs-m2f-plan.md)");
  expect(got.transitive.includes("rt.ts imports a kind's own registry module: a kinds half registers its items through " +
    "__rp_registerKindItems, never the kind's own registry"), got.transitive).toBe(true);
});

const nesApp = [
  'import { definePackage } from "@retroplug/core/definePackage";',
  'import { nesDmcKitFormat } from "@retroplug/tracker/nes/dmcKitFormat";',
  'import type { NesDmcKitSpec } from "@retroplug/tracker/nes/kitSpec";',
  'import { findMagicInRange } from "@retroplug/tracker/nes/find";',
  'import { decodeThemeFromRom } from "@retroplug/tracker/nes/theme";',
  "export const helpers = { findMagicInRange, decodeThemeFromRom };",
  "export type Spec = NesDmcKitSpec;",
  'export default definePackage({ kitFormats: [nesDmcKitFormat("nesfix")] });',
].join("\n") + "\n";

test("a half bundles the NES modules PACK_BUNDLED lists, the DMC kit format included, and imports only " +
  "contracts", async () => {
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-nes-"));',
    'const pkg = path.join(work, "pkg");',
    'fs.mkdirSync(path.join(pkg, "ts"), { recursive: true });',
    'fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "nesfix", private: true,',
    '  retroplug: { app: "ts/app.ts" } }));',
    `fs.writeFileSync(path.join(pkg, "ts/app.ts"), ${JSON.stringify(nesApp)});`,
    'const template = path.join(work, "template.json");',
    'fs.writeFileSync(template, JSON.stringify({ id: "nesfix", name: "x", version: "0.1.0", apiLevel: 0,',
    '  license: "MIT", source: "x", requires: { packs: [], platforms: ["nes"] },',
    '  provides: { platforms: [], nodeTypes: [], roles: [] }, halves: {} }));',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  const pack = await m.buildPackHalves({ packageDir: pkg, outDir: path.join(work, "v"), template });',
    '  const src = fs.readFileSync(path.join(work, "v", pack.halves.app), "utf8");',
    '  const imports = [...src.matchAll(/^import[^"\']*["\']([^"\']+)["\']/gm)].map((x) => x[1]);',
    '  const contracts = m.packExternals();',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '  process.stdout.write(JSON.stringify({ halves: pack.halves, imports, contracts,',
    '    findBundled: /function findMagicInRange\\b/.test(src),',
    '    themeBundled: /function decodeThemeFromRom\\b/.test(src),',
    '    kitBundled: /function compileNesDmcKit\\b/.test(src) }));',
    '}).catch((e) => { process.stderr.write(String(e && e.stack || e)); process.exit(1); });',
  ].join("\n");
  const run = await runNode(script);
  if (run.status !== 0) throw new Error(run.err);
  const got = JSON.parse(run.out) as { halves: Record<string, string>; imports: string[]; contracts: string[];
    findBundled: boolean; themeBundled: boolean; kitBundled: boolean };
  expect(got.halves).toEqual({ app: "js/app.js" });
  for (const name of got.imports) {
    if (!got.contracts.includes(name)) throw new Error(`app imports ${name}, which is not a contract`);
  }
  expect(got.imports.includes("@retroplug/dsp/kitJobs")).toBe(true);
  expect(got.imports.includes("@retroplug/dsp/chain")).toBe(true);
  expect(got.imports.some((n) => n.startsWith("@retroplug/tracker/"))).toBe(false);
  expect(got.findBundled).toBe(true);
  expect(got.themeBundled).toBe(true);
  expect(got.kitBundled).toBe(true);
});

test("trackfix's app half imports the kit contracts and bundles the DMC helpers, as a NES cart's does", async () => {
  // RetroPlug's own fixture cart, built whole: the in-tree package whose half proves the PACK_IMPORTS externals a NES
  // cart's kit format reaches (dsp/kitJobs, dsp/chain) stay imports, and tracker's DMC module is bundled.
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-trackfix-"));',
    'const pkg = path.join(repo, "packages/native/test/packs/console-fixture/tracker");',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  await m.buildPackHalves({ packageDir: pkg, outDir: work, template: path.join(pkg, "pack.json") });',
    '  const src = fs.readFileSync(path.join(work, "js/app.js"), "utf8");',
    '  const imports = [...src.matchAll(/^import[^"\']*["\']([^"\']+)["\']/gm)].map((x) => x[1]);',
    '  process.stdout.write(JSON.stringify({ imports, contracts: m.packExternals(),',
    '    kitBundled: /function compileNesDmcKit\\b/.test(src) }));',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '}).catch((e) => { process.stderr.write(String(e && e.stack || e)); process.exit(1); });',
  ].join("\n");
  const run = await runNode(script);
  if (run.status !== 0) throw new Error(run.err);
  const got = JSON.parse(run.out) as { imports: string[]; contracts: string[]; kitBundled: boolean };
  for (const name of got.imports) {
    if (!got.contracts.includes(name)) throw new Error(`app imports ${name}, which is not a contract`);
  }
  expect(got.imports.includes("@retroplug/dsp/kitJobs")).toBe(true);
  expect(got.imports.includes("@retroplug/dsp/chain")).toBe(true);
  // trackfix's integration imports tracker's contract modules (assetCatalog, trackerRender), which stay imports; the
  // NES helpers are what must be bundled.
  expect(got.imports.some((n) => n === "@retroplug/dsp/pack" || n.startsWith("@retroplug/tracker/nes/"))).toBe(false);
  expect(got.kitBundled).toBe(true);
});

test("a half whose bundle reaches another package's file that PACK_BUNDLED does not list is refused, naming it", async () => {
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-reach-"));',
    'fs.mkdirSync(path.join(work, "pkg/ts"), { recursive: true });',
    'fs.writeFileSync(path.join(work, "pkg/package.json"), JSON.stringify({ retroplug: { app: "ts/app.ts" } }));',
    'const unlisted = path.join(repo, "packages/tracker/ts/playbackModel.ts");',
    'fs.writeFileSync(path.join(work, "pkg/ts/app.ts"), `import * as f from ${JSON.stringify(unlisted)}; export default { roles: [], f };`);',
    'fs.writeFileSync(path.join(work, "pack.json"), JSON.stringify({ id: "x", halves: {} }));',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href)',
    '  .then((m) => m.buildPackHalves({ packageDir: path.join(work, "pkg"), outDir: path.join(work, "out"),',
    '    template: path.join(work, "pack.json") }))',
    '  .then(() => { process.stdout.write("built"); }, (e) => { process.stdout.write(String(e.message)); })',
    '  .finally(() => fs.rmSync(work, { recursive: true, force: true }));',
  ].join("\n");
  const run = await runNode(script);
  expect(run.out.includes("packages/tracker/ts/playbackModel.ts"), run.out).toBe(true);
  expect(run.out.includes("ts/app.ts"), run.out).toBe(true);
  expect(run.out.includes("PACK_BUNDLED"), run.out).toBe(true);
});

test("PACK_BUNDLED names only modules their packages export, none of them a contract", async () => {
  const script = [
    'const path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const fs = require("fs");',
    'Promise.all([import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href),',
    '  import(url.pathToFileURL(path.join(repo, "packages/retroplug/scripts/lib/contracts.mjs")).href)]).then(([m, c]) => {',
    '  const files = m.bundledModuleFiles();',
    '  const names = (list) => list.map((e) => e.specifier);',
    '  const lists = { SHELL_IMPORTS: names(c.SHELL_IMPORTS), UI_IMPORTS: names(c.UI_IMPORTS),',
    '    CLI_UI_IMPORTS: names(c.CLI_UI_IMPORTS), PACK_IMPORTS: names(c.PACK_IMPORTS), NODE_API: names(c.NODE_API) };',
    '  const unexported = [];',
    '  for (const s of [...lists.PACK_IMPORTS, ...lists.NODE_API]) {',
    '    const [, pkg, sub] = /^@retroplug\\/([^/]+)\\/(.+)$/.exec(s);',
    '    const exp = JSON.parse(fs.readFileSync(path.join(repo, "packages", pkg, "package.json"), "utf8")).exports;',
    '    if (typeof exp["./" + sub] !== "string") unexported.push(s);',
    '  }',
    '  lists.unexported = unexported;',
    '  process.stdout.write(JSON.stringify({ specifiers: [...files.keys()], contracts: m.packExternals(), lists }));',
    '}).catch((e) => { process.stderr.write(String(e && e.stack || e)); process.exit(1); });',
  ].join("\n");
  const run = await runNode(script);
  if (run.status !== 0) throw new Error(run.err);
  const got = JSON.parse(run.out) as { specifiers: string[]; contracts: string[]; lists: Record<string, string[]> };
  expect(got.specifiers.length > 0).toBe(true);
  for (const s of got.specifiers) expect(got.contracts.includes(s), s).toBe(false);
  // PACK_IMPORTS and NODE_API name modules their packages export; PACK_IMPORTS is disjoint from the other contract
  // lists and PACK_BUNDLED, NODE_API from every contract list.
  const l = got.lists;
  expect(l.PACK_IMPORTS.length > 0 && l.NODE_API.length > 0).toBe(true);
  expect(l.unexported, "exported by their packages").toEqual([]);
  const others = [...l.SHELL_IMPORTS, ...l.UI_IMPORTS, ...l.CLI_UI_IMPORTS];
  for (const s of l.PACK_IMPORTS) {
    expect(others.includes(s) || got.specifiers.includes(s), s).toBe(false);
  }
  for (const s of l.NODE_API) expect([...others, ...l.PACK_IMPORTS].includes(s), s).toBe(false);
});

test("a half importing the CLI's UI contracts (@retroplug/ui/format) builds, the import left external", async () => {
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-halves-"));',
    'const fixture = path.join(repo, "packages/native/test/packs/ts-fixture");',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  const pack = await m.buildPackHalves({ packageDir: fixture, outDir: work, template: path.join(fixture, "pack.json") });',
    '  const ui = fs.readFileSync(path.join(work, pack.halves.ui), "utf8");',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '  process.stdout.write(JSON.stringify({ ui, contracts: m.packExternals() }));',
    '}).catch((e) => { process.stderr.write(String(e && e.stack || e)); process.exit(1); });',
  ].join("\n");
  const run = await runNode(script);
  if (run.status !== 0) throw new Error(run.err);
  const { ui, contracts } = JSON.parse(run.out) as { ui: string; contracts: string[] };
  expect(contracts.includes("@retroplug/ui/format")).toBe(true);
  expect(/^import[^"']*["']@retroplug\/ui\/format["']/m.test(ui)).toBe(true);
});

test("a package's retroplug.inserts is copied into the stamped pack.json, and a malformed one is refused", async () => {
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-inserts-"));',
    'const pkg = path.join(work, "pkg");',
    'fs.mkdirSync(pkg, { recursive: true });',
    'const template = path.join(work, "pack.json");',
    'fs.writeFileSync(template, JSON.stringify({ id: "ins", name: "i", version: "1.0.0", apiLevel: 0, license: "x",',
    '  source: "x", requires: { packs: [], platforms: [] }, provides: { platforms: [], nodeTypes: ["rp.ins.fx"],',
    '  roles: ["fx"] }, halves: { native: "rp-ins" }, inserts: { stale: { node: "gone" } } }));',
    'const good = { node: "rp.ins.fx", input: "in", output: "out", enable: "on", params: ["freq"] };',
    'const cases = { good, extra: { ...good, mix: "x" }, noInput: { node: "rp.ins.fx", output: "out" },',
    '  noOutput: { node: "rp.ins.fx", input: "in" }, noNode: { input: "in", output: "out" },',
    '  badParams: { ...good, params: [1] }, badEnable: { ...good, enable: 3 } };',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  const out = {};',
    '  for (const [name, insert] of Object.entries(cases)) {',
    '    fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "ins", private: true,',
    '      retroplug: { inserts: { fx: insert } } }));',
    '    try { const p = await m.buildPackHalves({ packageDir: pkg, outDir: path.join(work, name), template });',
    '      out[name] = { inserts: p.inserts, written: JSON.parse(fs.readFileSync(path.join(work, name, "pack.json"), "utf8")).inserts }; }',
    '    catch (e) { out[name] = e.message; }',
    '  }',
    '  fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "ins", private: true }));',
    '  const none = await m.buildPackHalves({ packageDir: pkg, outDir: path.join(work, "none"), template });',
    '  out.none = "inserts" in none;',
    '  console.log(JSON.stringify(out));',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '}).catch((e) => { console.error(e.message); process.exit(1); });',
  ].join("\n");
  const r = await runNode(script);
  expect(r.status, r.err).toBe(0);
  const got = JSON.parse(r.out);
  const good = { node: "rp.ins.fx", input: "in", output: "out", enable: "on", params: ["freq"] };
  expect(got.good.inserts).toEqual({ fx: good });
  expect(got.good.written).toEqual({ fx: good });
  expect(got.extra).toBe('retroplug.inserts.fx holds "mix", which is no member of it');
  expect(got.noInput).toBe('retroplug.inserts.fx has no "input"');
  expect(got.noOutput).toBe('retroplug.inserts.fx has no "output"');
  expect(got.noNode).toBe('retroplug.inserts.fx has no "node"');
  expect(got.badParams).toBe("retroplug.inserts.fx.params is a list of role config field names");
  expect(got.badEnable).toBe("retroplug.inserts.fx.enable is a role config field name");
  expect(got.none).toBe(false);
});

test("a pack's romRules are checked against its platforms, and a good list is written through unchanged", async () => {
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-romrules-"));',
    'const pkg = path.join(work, "pkg");',
    'fs.mkdirSync(pkg, { recursive: true });',
    'fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "rr", private: true }));',
    'const template = path.join(work, "pack.json");',
    'const base = { id: "rr", name: "r", version: "1.0.0", apiLevel: 0, license: "x", source: "x",',
    '  requires: { packs: [], platforms: [] }, provides: { platforms: [], nodeTypes: [], roles: [] }, halves: {} };',
    'const good = [{ extensions: [".rr"], bytes: [{ at: 0, hex: "5252" }] }];',
    'const cases = { good, bad: [{ extensions: ["nes"] }] };',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  const out = {};',
    '  for (const [name, romRules] of Object.entries(cases)) {',
    '    fs.writeFileSync(template, JSON.stringify({ ...base, romRules }));',
    '    try { await m.buildPackHalves({ packageDir: pkg, outDir: path.join(work, name), template });',
    '      out[name] = JSON.parse(fs.readFileSync(path.join(work, name, "pack.json"), "utf8")).romRules; }',
    '    catch (e) { out[name] = e.message; }',
    '  }',
    '  console.log(JSON.stringify(out));',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '}).catch((e) => { console.error(e.message); process.exit(1); });',
  ].join("\n");
  const r = await runNode(script);
  expect(r.status, r.err).toBe(0);
  const got = JSON.parse(r.out);
  expect(got.good).toEqual([{ extensions: [".rr"], bytes: [{ at: 0, hex: "5252" }] }]);
  expect(got.bad).toBe("rr: pack.json's romRules: romRules[0].extensions[0]: must be a dot and 1 to 8 of a-z and 0-9");
});

test("a pack's node types must begin rp.<pack id>., and a list that does is written through", async () => {
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-prefix-"));',
    'const pkg = path.join(work, "pkg");',
    'fs.mkdirSync(pkg, { recursive: true });',
    'fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "pk", private: true }));',
    'const template = path.join(work, "pack.json");',
    'const base = { id: "pk", name: "p", version: "1.0.0", apiLevel: 0, license: "x", source: "x",',
    '  requires: { packs: [], platforms: [] }, provides: { platforms: [], roles: [] }, halves: {} };',
    'const cases = { mixed: ["rp.pk.a", "rp.other.b"], bare: ["rp.pk"], longer: ["rp.pkx.a"], good: ["rp.pk.a"] };',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  const out = {};',
    '  for (const [name, nodeTypes] of Object.entries(cases)) {',
    '    fs.writeFileSync(template, JSON.stringify({ ...base, provides: { ...base.provides, nodeTypes } }));',
    '    try { await m.buildPackHalves({ packageDir: pkg, outDir: path.join(work, name), template });',
    '      out[name] = JSON.parse(fs.readFileSync(path.join(work, name, "pack.json"), "utf8")).provides.nodeTypes; }',
    '    catch (e) { out[name] = e.message; }',
    '  }',
    '  console.log(JSON.stringify(out));',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '}).catch((e) => { console.error(e.message); process.exit(1); });',
  ].join("\n");
  const r = await runNode(script);
  expect(r.status, r.err).toBe(0);
  const got = JSON.parse(r.out);
  const refusal = (type: string): string =>
    `pk: pack.json's provides.nodeTypes names ${type}, which does not begin rp.pk. (a pack's node types carry its id)`;
  expect(got.mixed).toBe(refusal("rp.other.b"));
  expect(got.bare).toBe(refusal("rp.pk"));
  expect(got.longer).toBe(refusal("rp.pkx.a"));
  expect(got.good).toEqual(["rp.pk.a"]);
});

test("a half the run does not build leaves no file from an earlier run, and native/ is left alone", async () => {
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-stale-"));',
    'const pkg = path.join(work, "pkg");',
    'fs.mkdirSync(pkg, { recursive: true });',
    'const from = path.join(work, "toolchain");',
    'fs.mkdirSync(from);',
    'fs.writeFileSync(path.join(from, "pk.js"), "var whole = 1;\\n");',
    'fs.writeFileSync(path.join(from, "pk.device.js"), "var device = 1;\\n");',
    'fs.writeFileSync(path.join(from, "pk.types.json"), JSON.stringify(["rp.pk.a"]));',
    'const template = path.join(work, "pack.json");',
    'fs.writeFileSync(template, JSON.stringify({ id: "pk", name: "p", version: "1.0.0", apiLevel: 0, license: "x",',
    '  source: "x", requires: { packs: [], platforms: [] }, provides: { platforms: [], nodeTypes: ["rp.pk.a"],',
    '  roles: [] }, halves: {} }));',
    'const out = path.join(work, "v");',
    'const list = (d) => fs.existsSync(d) ? fs.readdirSync(d).sort() : [];',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  const rec = {};',
    '  const withScript = { name: "pkg", private: true, retroplug: { script: { entry: "ts/p.ts", device: true,',
    '    heapBytes: 1024 } } };',
    '  fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify(withScript));',
    '  await m.buildPackHalves({ packageDir: pkg, outDir: out, template, scriptFrom: from });',
    '  rec.first = list(path.join(out, "js"));',
    '  fs.mkdirSync(path.join(out, "native/linux-x64"), { recursive: true });',
    '  fs.writeFileSync(path.join(out, "native/linux-x64/pk.so"), "x");',
    '  fs.writeFileSync(path.join(out, "notes.txt"), "x");',
    '  fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "pkg", private: true }));',
    '  const pack = await m.buildPackHalves({ packageDir: pkg, outDir: out, template });',
    '  rec.second = list(path.join(out, "js"));',
    '  rec.native = list(path.join(out, "native/linux-x64"));',
    '  rec.top = list(out);',
    '  rec.script = pack.script === undefined && pack.halves.script === undefined;',
    '  console.log(JSON.stringify(rec));',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '}).catch((e) => { console.error(e.message); process.exit(1); });',
  ].join("\n");
  const r = await runNode(script);
  expect(r.status, r.err).toBe(0);
  const got = JSON.parse(r.out);
  expect(got.first).toEqual(["script.device.js", "script.js"]);
  expect(got.second).toEqual([]);
  expect(got.native).toEqual(["pk.so"]);
  expect(got.top).toEqual(["js", "native", "notes.txt", "pack.json"]);
  expect(got.script).toBe(true);
});
