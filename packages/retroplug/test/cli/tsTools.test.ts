// The pure parts of `retroplug-cli test` / `run`: argument parsing, file selection, and - the one with
// real teeth - the source-dir -> build-dir mapping.
//
// buildDirFor is worth guarding carefully because it is what makes stripped tests work at all. Stripping
// preserves an import specifier verbatim, so the emitted `.js` MUST sit at the same directory depth as
// the `.ts` it came from, or a sibling `./helper.js` resolves somewhere else. The "." vs ".." case below
// is not hypothetical: getting it wrong made every test fail to resolve its imports.
// (The SDK is exempt - it is a bare specifier served from the module registry, never a path.)
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { buildDirFor, isStrippableTs, outputName, buildTsDir, resolveBuildDir } from "../../cli/tsStrip";
import { sdkDirFor } from "../../cli/sdkAssets";
import { parseTestArgs, selectTests, resolveJobs, orderLongestFirst } from "../../cli/sessions/test";
import { parseRunArgs, splitPath } from "../../cli/sessions/run";

test("tsStrip: buildDirFor puts the build dir alongside the source dir, at the same depth", () => {
  // A bare name is a child of the working directory, so its parent is "." - ".." would place the build
  // dir one level too high and break every relative import out of it.
  expect(buildDirFor("tests")).toBe("./.rp-test-build");
  expect(buildDirFor("kit/tests")).toBe("kit/.rp-test-build");
  expect(buildDirFor("/abs/kit/tests")).toBe("/abs/kit/.rp-test-build");
  expect(buildDirFor("kit/tests/")).toBe("kit/.rp-test-build"); // trailing slash tolerated
});

test("sdkAssets: sdkDirFor sits alongside the SOURCE tests", () => {
  // Only the .d.ts is written, and only editors/tsc read it - nothing resolves it at run time (the SDK
  // itself is a bare specifier served from the module registry), so it keys off the source dir.
  expect(sdkDirFor("kit/tests")).toBe("kit/sdk");
  expect(sdkDirFor("/abs/kit/tests")).toBe("/abs/kit/sdk");
  expect(sdkDirFor("tests")).toBe("./sdk"); // bare name: same "." rule as buildDirFor
});

test("tsStrip: only non-declaration .ts is strippable, and .ts maps to .js", () => {
  expect(isStrippableTs("a.test.ts")).toBe(true);
  expect(isStrippableTs("a.d.ts")).toBe(false); // types only, nothing to emit
  expect(isStrippableTs("a.js")).toBe(false);
  expect(outputName("a.test.ts")).toBe("a.test.js");
  expect(outputName("helper.js")).toBe("helper.js"); // copied through unchanged
});

test("tsStrip: buildTsDir strips .ts, copies .js, and skips .d.ts and subdirectories", () => {
  const backend = new MockBackend();
  backend.writeFile("/kit/tests/a.test.ts", new TextEncoder().encode("const x: number = 1;"));
  backend.writeFile("/kit/tests/helper.js", new TextEncoder().encode("export const h = 1;"));
  backend.writeFile("/kit/tests/types.d.ts", new TextEncoder().encode("export declare const t: number;"));

  // Stand in for the compiled-in stripper (a pure-TS test has no native hook). Returning a marker lets
  // us prove the .ts went through it and the .js did not.
  const g = globalThis as { __stripTypes?: (s: string, f?: string) => string };
  const prev = g.__stripTypes;
  g.__stripTypes = (src) => `/*stripped*/${src}`;
  try {
    const { emitted, outDir, needsSdk } = buildTsDir(backend, "/kit/tests");
    expect(outDir).toBe("/kit/.rp-test-build");
    expect(emitted.sort().join(",")).toBe("a.test.js,helper.js"); // no types.d.ts
    // Nothing here imports the SDK, so none should be written next to it.
    expect(needsSdk).toBe(false);

    const dec = new TextDecoder();
    expect(dec.decode(backend.readFile("/kit/.rp-test-build/a.test.js")!)).toBe("/*stripped*/const x: number = 1;");
    expect(dec.decode(backend.readFile("/kit/.rp-test-build/helper.js")!)).toBe("export const h = 1;");
  } finally {
    g.__stripTypes = prev;
  }
});

test("tsStrip: buildTsDir reports needsSdk from the BARE specifier", () => {
  const backend = new MockBackend();
  backend.writeFile(
    "/kit/tests/a.test.ts",
    new TextEncoder().encode(`import { test } from "retroplug-cli";`),
  );
  const g = globalThis as { __stripTypes?: (s: string, f?: string) => string };
  const prev = g.__stripTypes;
  g.__stripTypes = (src) => src;
  try {
    expect(buildTsDir(backend, "/kit/tests").needsSdk).toBe(true);
  } finally {
    g.__stripTypes = prev;
  }
});

test("test: parseTestArgs takes dir + filter positionally and options anywhere", () => {
  const a = parseTestArgs(["tests"]);
  expect(a.dir).toBe("tests");
  expect(a.filter).toBe("");
  expect(a.rom).toBe(null);

  const b = parseTestArgs(["tests", "pulse", "--rom", "r.nes", "--out", "/tmp/o"]);
  expect(b.dir).toBe("tests");
  expect(b.filter).toBe("pulse");
  expect(b.rom).toBe("r.nes");
  expect(b.out).toBe("/tmp/o");

  // Options before the positionals, and `--` splitting off extra session args.
  const c = parseTestArgs(["--rom", "r.nes", "tests", "--", "-v", "--trace"]);
  expect(c.dir).toBe("tests");
  expect(c.rom).toBe("r.nes");
  expect(c.passthrough.join(" ")).toBe("-v --trace");
});

test("test: parseTestArgs reads --jobs/-j in every spelling, and a bad value falls back", () => {
  expect(parseTestArgs(["tests"]).jobs).toBe(null); // not given: resolveJobs decides
  expect(parseTestArgs(["tests", "--jobs", "4"]).jobs).toBe(4);
  expect(parseTestArgs(["tests", "--jobs=4"]).jobs).toBe(4);
  expect(parseTestArgs(["tests", "-j", "4"]).jobs).toBe(4);
  expect(parseTestArgs(["tests", "-j4"]).jobs).toBe(4);

  // Neither of these may run ZERO files - a suite that does nothing must not exit 0.
  expect(parseTestArgs(["tests", "-j0"]).jobs).toBe(null);
  expect(parseTestArgs(["tests", "-jwat"]).jobs).toBe(null);

  // The flag must not be mistaken for the positional filter.
  const a = parseTestArgs(["tests", "pulse", "-j", "8"]);
  expect(a.dir).toBe("tests");
  expect(a.filter).toBe("pulse");
  expect(a.jobs).toBe(8);
});

test("test: parseTestArgs reads --timeout in both spellings, and refuses what is not a positive number", () => {
  expect(parseTestArgs(["tests"]).timeout).toBe(600);
  expect(parseTestArgs(["tests", "--timeout", "30"]).timeout).toBe(30);
  expect(parseTestArgs(["tests", "--timeout=1.5"]).timeout).toBe(1.5);
  for (const bad of ["0", "-1", "soon", "10s", ""]) {
    expect(() => parseTestArgs(["tests", "--timeout", bad]), bad).toThrow("--timeout");
  }
  expect(() => parseTestArgs(["tests", "--timeout"])).toThrow("--timeout");
});

test("test: parseTestArgs reads --fail-on-skip and repeatable --allow-skip, and refuses a bad allowance", () => {
  const none = parseTestArgs(["tests"]);
  expect(none.failOnSkip).toBe(false);
  expect(JSON.stringify(none.allowSkip)).toBe("{}");

  const a = parseTestArgs(["tests", "--fail-on-skip", "--allow-skip", "a=2", "--allow-skip", "b=0"]);
  expect(a.failOnSkip).toBe(true);
  expect(a.dir).toBe("tests");
  expect(a.allowSkip.a).toBe(2);
  expect(a.allowSkip.b).toBe(0);

  expect(() => parseTestArgs(["tests", "--allow-skip", "a"])).toThrow("--allow-skip");
  expect(() => parseTestArgs(["tests", "--allow-skip", "a=-1"])).toThrow("--allow-skip");
  expect(() => parseTestArgs(["tests", "--allow-skip"])).toThrow("--allow-skip");
});

test("test: resolveJobs prefers the flag, then the env, then half the cores - never past the file count", () => {
  expect(resolveJobs(4, {}, 32, 50)).toBe(4); // flag wins
  expect(resolveJobs(null, { RP_TEST_JOBS: "6" }, 32, 50)).toBe(6); // then env
  expect(resolveJobs(4, { RP_TEST_JOBS: "6" }, 32, 50)).toBe(4); // flag beats env
  expect(resolveJobs(null, {}, 32, 50)).toBe(16); // then half the cores
  expect(resolveJobs(null, { RP_TEST_JOBS: "nope" }, 32, 50)).toBe(16); // junk env ignored

  // Spawning more children than there are files just makes idle workers.
  expect(resolveJobs(null, {}, 32, 3)).toBe(3);
  // Degenerate machines and empty lists still run something rather than nothing.
  expect(resolveJobs(null, {}, 1, 5)).toBe(1);
  expect(resolveJobs(null, {}, 0, 5)).toBe(1);
  expect(resolveJobs(null, {}, 32, 0)).toBe(1);
});

test("test: orderLongestFirst puts the slowest first and unmeasured files ahead of everything", () => {
  const tests = ["a.test.js", "b.test.js", "c.test.js"];
  expect(orderLongestFirst(tests, { "a.test.js": 100, "b.test.js": 9000, "c.test.js": 500 }).join(","))
    .toBe("b.test.js,c.test.js,a.test.js");

  // No record = could be the expensive one, so it leads rather than trails.
  expect(orderLongestFirst(tests, { "a.test.js": 100, "c.test.js": 500 }).join(","))
    .toBe("b.test.js,c.test.js,a.test.js");

  // No timings at all, or junk values, degrade to the listed order rather than something arbitrary.
  expect(orderLongestFirst(tests, {}).join(",")).toBe("a.test.js,b.test.js,c.test.js");
  expect(orderLongestFirst(tests, { "b.test.js": NaN } as Record<string, number>).join(","))
    .toBe("a.test.js,b.test.js,c.test.js");

  // A stale entry for a file that no longer exists must not resurrect it.
  expect(orderLongestFirst(["a.test.js"], { "gone.test.js": 9000, "a.test.js": 1 }).join(",")).toBe("a.test.js");
});

test("test: selectTests picks *.test.js only, applies the filter, and sorts", () => {
  const emitted = ["z.test.js", "helper.js", "a.test.js", "notes.js", "m.test.js"];
  expect(selectTests(emitted, "").join(",")).toBe("a.test.js,m.test.js,z.test.js");
  expect(selectTests(emitted, "m.").join(",")).toBe("m.test.js");
  expect(selectTests(emitted, "nope").length).toBe(0);
});

test("run: parseRunArgs keeps the session path first and forwards the rest verbatim", () => {
  const a = parseRunArgs(["repro/probe.ts", "rom.nes", "--flag"]);
  expect(a.session).toBe("repro/probe.ts");
  expect(a.sessionArgs.join(" ")).toBe("rom.nes --flag");

  // --out is ours only BEFORE the session path; after it, it belongs to the session.
  const b = parseRunArgs(["--out", "/tmp/o", "p.ts", "--out", "theirs"]);
  expect(b.out).toBe("/tmp/o");
  expect(b.session).toBe("p.ts");
  expect(b.sessionArgs.join(" ")).toBe("--out theirs");
});

test("run: splitPath treats a bare name as living in the current directory", () => {
  expect(splitPath("a/b/c.ts").dir).toBe("a/b");
  expect(splitPath("a/b/c.ts").file).toBe("c.ts");
  expect(splitPath("c.ts").dir).toBe(".");
  expect(splitPath("c.ts").file).toBe("c.ts");
});

// resolveBuildDir: the sibling build dir when it is writable; a temp-dir fallback when it is not (a session
// straight under /tmp maps to /.rp-test-build, which nobody can write); --out verbatim, never probed.
function backendRefusing(prefix: string): MockBackend & { writes: string[] } {
  const b = new MockBackend() as MockBackend & { writes: string[] };
  b.writes = [];
  const orig = b.writeFile.bind(b);
  b.writeFile = (path: string, bytes: Uint8Array) => {
    b.writes.push(path);
    return path.startsWith(prefix) ? false : orig(path, bytes);
  };
  return b;
}

test("resolveBuildDir keeps the writable sibling and removes its probe marker", () => {
  const b = backendRefusing("/nowhere");
  const r = resolveBuildDir(b, "kit/tests", null, "/tmp");
  expect(r).toEqual({ outDir: "kit/.rp-test-build", fellBack: false });
  expect(b.writes).toEqual(["kit/.rp-test-build/.rp-writable"]);
  expect(b.fileExists("kit/.rp-test-build/.rp-writable")).toBe(false); // the probe leaves nothing behind
});

test("resolveBuildDir falls back under the temp dir when the sibling cannot be written", () => {
  const b = backendRefusing("/.rp-test-build");
  const r = resolveBuildDir(b, "/tmp", null, "/var/tmp/");
  expect(r.fellBack).toBe(true);
  expect(r.outDir).toBe("/var/tmp/rp-test-build/tmp"); // keyed on the source path, trailing slash trimmed
  // A different source dir with the same unwritable sibling gets its own fallback, so two sessions never
  // share stripped output.
  expect(resolveBuildDir(b, "/probes", null, "/var/tmp").outDir).toBe("/var/tmp/rp-test-build/probes");
  // ...while one whose sibling IS writable (/tmp/probes -> /tmp/.rp-test-build) stays put.
  expect(resolveBuildDir(b, "/tmp/probes", null, "/var/tmp")).toEqual({ outDir: "/tmp/.rp-test-build", fellBack: false });
});

test("resolveBuildDir honours --out without probing anything", () => {
  const b = backendRefusing("/");
  expect(resolveBuildDir(b, "/tmp", "/somewhere/out", "/var/tmp")).toEqual({ outDir: "/somewhere/out", fellBack: false });
  expect(b.writes).toEqual([]);
});
