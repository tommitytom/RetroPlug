// tools/stage-pack-roms.mjs (docs/downloadable-packs-part6a2-plan.md): a pack build stages the ROMs its repo built into
// roms/ by file name, and refuses a list it cannot hold. Each case runs in a fresh temporary folder with a template and
// sources it writes, so no fixture file is read.
import { test, expect } from "@retroplug/testing";

// Just enough of txiki's spawn and a child's pipe, declared locally as build-pack-halves.test.ts declares them.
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

interface Outcome {
  error: string | null;
  roms: string[] | null; // the files in <out>/roms, sorted, or null when the folder is absent
  mtime?: number;
  status?: number;
  stderr?: string;
}

// One node process runs every case and prints its outcomes.
const SCRIPT = String.raw`
const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");
const cp = require("child_process");
const repo = path.resolve(process.cwd(), "../..");
const tool = path.join(repo, "tools/stage-pack-roms.mjs");
const ent = (file, licenseFile = "roms/LICENSE") => ({ file, name: "N " + file, license: "MIT", licenseFile });
import(url.pathToFileURL(tool).href).then((m) => {
  const results = {};
  function run(name, { roms, sources = {}, args, pre = {}, outFiles = {}, twice = false }) {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-stage-roms-"));
    const out = path.join(work, "out");
    fs.mkdirSync(out);
    const template = path.join(work, "pk.pack.json");
    fs.writeFileSync(template, JSON.stringify({ id: "pk", version: "1.0.0", ...(roms === undefined ? {} : { roms }) }));
    const src = path.join(work, "src");
    fs.mkdirSync(src);
    const abs = {};
    for (const [n, bytes] of Object.entries(sources)) {
      fs.mkdirSync(path.dirname(path.join(src, n)), { recursive: true });
      fs.writeFileSync(path.join(src, n), bytes);
      abs[n] = path.join(src, n);
    }
    const list = (args ?? Object.keys(sources)).map((n) => abs[n] ?? path.join(src, n));
    for (const [n, bytes] of Object.entries(pre)) {
      fs.mkdirSync(path.dirname(path.join(out, n)), { recursive: true });
      fs.writeFileSync(path.join(out, n), bytes);
    }
    for (const [n, bytes] of Object.entries(outFiles)) fs.writeFileSync(path.join(out, n), bytes);
    const outcome = { error: null, roms: null };
    const stage = () => {
      try { m.stagePackRoms({ template, outDir: out, roms: list }); outcome.error = null; }
      catch (e) { outcome.error = String(e.message).split(work).join("<work>").split(path.sep).join("/"); }
    };
    stage();
    if (twice) {
      const staged = path.join(out, "roms", twice);
      fs.utimesSync(staged, 1000, 1000);
      stage();
      outcome.mtime = fs.statSync(staged).mtimeMs;
    }
    const dir = path.join(out, "roms");
    outcome.roms = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : null;
    if (name === "cli") {
      const call = (a) => cp.spawnSync(process.execPath, [tool, ...a], { encoding: "utf8" });
      const ok = call([template, out, ...list.flatMap((f) => ["--rom", f])]);
      const bad = call([template, out, "--rom", path.join(src, "nope.nes")]);
      const usage = call([template]);
      outcome.status = ok.status * 100 + bad.status * 10 + usage.status;
      outcome.stderr = bad.stderr.split(work).join("<work>").split(path.sep).join("/");
    }
    fs.rmSync(work, { recursive: true, force: true });
    results[name] = outcome;
  }
  const two = [ent("roms/a.nes"), ent("roms/b.nes")];
  const body = { "a.nes": "AAAA", "b.nes": "BBBB", LICENSE: "MIT text" };
  run("good", { roms: two, sources: body, pre: { "roms/old.nes": "stale" }, twice: "a.nes" });
  run("notNamed", { roms: [ent("roms/x.nes")], sources: { LICENSE: "l" } });
  run("notBuilt", { roms: [ent("roms/x.nes")], sources: { LICENSE: "l" }, args: ["LICENSE", "x.nes"] });
  run("unlisted", { roms: [ent("roms/a.nes")], sources: { "a.nes": "A", "extra.nes": "E", LICENSE: "l" } });
  run("sameName", { roms: [ent("roms/a.nes")], sources: { "a.nes": "A", "x/a.nes": "A2", LICENSE: "l" } });
  run("noMember", { roms: undefined, sources: { "a.nes": "A" } });
  run("nothing", { roms: undefined, sources: {} });
  run("dotdot", { roms: [ent("roms/../pack.json")], sources: { LICENSE: "l" } });
  run("device", { roms: [ent("roms/con.nes")], sources: { "con.nes": "A", LICENSE: "l" } });
  run("noLicence", { roms: [ent("roms/a.nes", "LICENSE")], sources: { "a.nes": "A" }, pre: { "roms/old.nes": "s" } });
  run("big", { roms: [ent("roms/a.nes")], sources: { "a.nes": Buffer.alloc(4194305, 1), LICENSE: "l" } });
  run("limit", { roms: [ent("roms/a.nes")], sources: { "a.nes": Buffer.alloc(4194304, 1), LICENSE: "l" } });
  run("empty", { roms: [ent("roms/a.nes")], sources: { "a.nes": "", LICENSE: "l" } });
  run("cli", { roms: two, sources: body, args: ["a.nes", "b.nes", "LICENSE"] });
  process.stdout.write(JSON.stringify(results));
}).catch((e) => { process.stderr.write(String(e && e.stack || e)); process.exit(1); });
`;

let cached: Promise<Record<string, Outcome>> | undefined;
function outcomes(): Promise<Record<string, Outcome>> {
  cached ??= runNode(SCRIPT).then((run) => {
    if (run.status !== 0) throw new Error(run.err);
    return JSON.parse(run.out) as Record<string, Outcome>;
  });
  return cached;
}

test("a good stage copies the ROMs, removes a stale file and leaves an unchanged one alone", async () => {
  const r = (await outcomes()).good;
  expect(r.error).toBe(null);
  expect(r.roms).toEqual(["LICENSE", "a.nes", "b.nes"]);
  expect(r.mtime).toBe(1000000);
});

test("a listed ROM that ROMS does not name is refused, naming the pack", async () => {
  expect((await outcomes()).notNamed.error).toBe("pk: pack.json lists roms/x.nes, which ROMS does not name");
});

test("a ROMS file that does not exist is a ROM that was not built", async () => {
  expect((await outcomes()).notBuilt.error).toBe("pk: roms/x.nes was not built: <work>/src/x.nes does not exist");
});

test("a ROMS file nothing lists is refused", async () => {
  expect((await outcomes()).unlisted.error).toBe(
    "pk: ROMS names <work>/src/extra.nes, which pack.json's roms does not list",
  );
});

test("two ROMS files of one name are refused", async () => {
  expect((await outcomes()).sameName.error).toBe("pk: ROMS names two files called a.nes");
});

test("ROMS with no roms member is refused, and no roms member with no ROMS stages nothing", async () => {
  const o = await outcomes();
  expect(o.noMember.error).toBe("pk: ROMS names 1 files, and pack.json lists no roms");
  expect(o.nothing.error).toBe(null);
  expect(o.nothing.roms).toBe(null);
});

test("a grammar problem is refused as pack.json's own", async () => {
  const o = await outcomes();
  expect(o.dotdot.error?.startsWith("pk: pack.json's roms[0].file: must be roms/ and a file name")).toBe(true);
  expect(o.device.error).toBe(
    "pk: pack.json's roms[0].file: roms/con.nes is a name Windows reserves (a device name, or a trailing .)",
  );
});

test("a failed file check removes roms/ whole", async () => {
  const o = await outcomes();
  expect(o.noLicence.error).toBe("pk: roms[0].licenseFile: LICENSE is not in the pack");
  expect(o.noLicence.roms).toBe(null);
  expect(o.big.error).toBe("pk: roms[0].file: roms/a.nes is 4194305 bytes, over the limit of 4194304");
  expect(o.big.roms).toBe(null);
  expect(o.empty.error).toBe("pk: roms[0].file: roms/a.nes is empty");
  expect(o.empty.roms).toBe(null);
});

test("a ROM of exactly 4 MiB is staged", async () => {
  const r = (await outcomes()).limit;
  expect(r.error).toBe(null);
  expect(r.roms).toEqual(["LICENSE", "a.nes"]);
});

test("the command line exits 0 on a stage, 1 on a refusal and 2 on a usage error", async () => {
  const r = (await outcomes()).cli;
  expect(r.status).toBe(12);
  expect(r.stderr?.startsWith("pk: ")).toBe(true);
});
