// The device-pack toolchain (scripts/build-device-pack.mjs, docs/modular-graph-phase-e4-design.md section 6) and
// defineNode in MicroQuickJS's subset. A device pack's TypeScript is bundled against an allowlist, lowered to ES5,
// scanned for library calls the engine lacks and compiled to bytecode, and its definitions run under Node and as
// bytecode on the engine as the hosts configure it (the desktop build's runner, retroplug-mqjs-run, on RetroPlug's own
// standard library; `pnpm test` builds it), whose transcripts must match byte for byte.
// Here:
//
// - test/graph/device-pack/scenario.ts, defineNode and its helpers at work as a device pack (every port kind a device
//   pack may have, every param type, settings and the ports that follow them, every refusal, a node's process on a
//   block), runs the same on both engines;
// - the toolchain refuses a pack that calls what the engine lacks (a Map, an `async`, a timer of mqjs's REPL, a method
//   whose name the SDK declares, a use beside a guard, a call in a helper the bundler wrote), naming the call and its
//   source line; one whose node has an audio port, as defineNode refuses it at definition, naming the node and the
//   port; one that imports outside its allowlist, naming the module and its importer; one the engine runs unlike Node,
//   naming the transcript line; one whose bytecode does not define its node types in its declared heap; one whose
//   device runtime (the bundle every node runs) does other than the full bundle does with the same blocks; and one
//   whose device runtime lays a node out otherwise;
// - the devtest package's script pack (packages/devtest/ts), which CMake compiles from its manifest
//   (_retroplug_script_targets in cmake/packages.cmake), has its bytecode at both widths, and the toolchain run by hand
//   on the same entry writes the same bytes.
//
// The toolchain is Node's (esbuild and TypeScript are not txiki modules), so the test runs it in a node child: the
// runner's own node (RP_NODE, which scripts/run-tests.mjs sets), else the node on the PATH when run by hand.
import { test, expect } from "@retroplug/testing";
import { tjs, readText } from "@retroplug/testing/tjs";

// The suite runs from packages/retroplug.
const FIXTURES = "test/graph/device-pack";
const OUT = ".test-build/device-pack";
const DEVTEST_BYTECODE = "../../build/packages/devtest/script";
// What defineNode says of a device pack's audio port, after naming the node and the port.
const NO_AUDIO = "which a device pack's node cannot have: audio stays C++";
// And of a device pack's settings field named like an integer, after naming the node and the field.
const NO_ORDER = "which a device pack's settings cannot keep in order";

/** Whether a path exists. */
async function exists(path: string): Promise<boolean> {
  try {
    await tjs.stat(path);
    return true;
  } catch {
    return false;
  }
}

/** `part` is in `whole`, which the failure prints. */
function contains(whole: string, part: string): void {
  expect(whole.includes(part), `${JSON.stringify(part)} is not in:\n${whole}`).toBe(true);
}

/** The toolchain on one entry, into OUT/<name>: its exit status and what it printed. */
async function buildPack(entry: string, name: string, heapBytes: number, packDir?: string, typesUnder?: string) {
  const args = [tjs.env.RP_NODE || "node", "scripts/build-device-pack.mjs", "--entry", entry, "--name", name,
                "--heap-bytes", String(heapBytes), "--out-dir", `${OUT}/${name}`];
  if (packDir) args.push("--pack-dir", packDir);
  if (typesUnder) args.push("--types-under", typesUnder);
  const child = tjs.spawn(args, { stdout: "pipe", stderr: "pipe" });
  // Both pipes drained beside the wait, so a child that fills one cannot block on it.
  const [out, err, status] = await Promise.all([readText(child.stdout), readText(child.stderr), child.wait()]);
  return { ok: !status.term_signal && status.exit_status === 0, out, err };
}

/** The toolchain in scenario mode on one scenario, into OUT/<name>. */
async function scenarioOf(file: string, name: string, heapBytes: number, packDir?: string) {
  const args = [tjs.env.RP_NODE || "node", "scripts/build-device-pack.mjs", "--scenario", file, "--name", name,
                "--heap-bytes", String(heapBytes), "--out-dir", `${OUT}/${name}`];
  if (packDir) args.push("--pack-dir", packDir);
  const child = tjs.spawn(args, { stdout: "pipe", stderr: "pipe" });
  const [out, err, status] = await Promise.all([readText(child.stdout), readText(child.stderr), child.wait()]);
  return { ok: !status.term_signal && status.exit_status === 0, out, err };
}

test("defineNode and its helpers run on MicroQuickJS as on Node, byte for byte", async () => {
  const run = await buildPack(`${FIXTURES}/scenario.ts`, "scenario", 1048576);
  expect(run.ok, `the toolchain refused the scenario:\n${run.out}${run.err}`).toBe(true);
  contains(run.out, "matches Node byte for byte");
  // The transcript the two engines agreed on: what the scenario prints, then every registered node's descriptor.
  const transcript = new TextDecoder().decode(await tjs.readFile(`${OUT}/scenario/scenario.transcript.txt`));
  const lines = transcript.split("\n");
  console.log(`# scenario transcript: ${lines.length - 1} lines`);
  for (const line of [
    `an audio input: rp.test.portable.audio: port "in" is audio, ${NO_AUDIO}`,
    `audio by settings: rp.test.portable.audio-later: port "sound" is audio, ${NO_AUDIO}`,
    '__proto__ twice: rp.t: "__proto__" is used by more than one port or param',
    "toString once: accepted",
    'capacity stray field: rp.t: port "o": capacity: unknown field "frames"',
    "an enum twice: rp.t: param \"m\": an enum lists a value twice",
    "an int's fraction: rp.t: param \"i\": an int param needs whole-number min, max and default",
    'fan-in settings {"inputs":99}: node type "rp.test.portable.fan-in": settings: inputs: Too big: expected ' +
      "number to be <=8",
    "counter sent: out@0=144,63/0 out@5=128,4/0 count@31=36 out@0=144,69/0 out@5=128,10/0 count@31=42",
    `an integer-like settings field: rp.t: settings field "7" is a number, ${NO_ORDER}`,
    `one in an array's items: rp.t: settings field "taps[].0" is a number, ${NO_ORDER}`,
    "# 4 node type(s)",
  ])
    expect(lines.includes(line), line).toBe(true);
});

test("a device pack that calls what MicroQuickJS lacks is refused, naming the call and its source line", async () => {
  const map = await buildPack(`${FIXTURES}/missing-call.ts`, "missing-call", 65536);
  expect(map.ok).toBe(false);
  contains(map.err, "calls library functions MicroQuickJS does not have");
  contains(map.err, "packages/retroplug/test/graph/device-pack/missing-call.ts:10: new Map");
  // Found as written, at its own line, before the lowering turns it into a Promise in a helper.
  const later = await buildPack(`${FIXTURES}/async-process.ts`, "async-process", 65536);
  expect(later.ok).toBe(false);
  contains(later.err, "packages/retroplug/test/graph/device-pack/async-process.ts:14: async (async/await)");
  // Globals of upstream mqjs's REPL, which the box's engine does not have; a function the pack declares itself under
  // one of their names is its own.
  const host = await buildPack(`${FIXTURES}/host-global.ts`, "host-global", 65536);
  expect(host.ok).toBe(false);
  contains(host.err, "device-pack/host-global.ts:20: setTimeout( (a global of mqjs's REPL");
  contains(host.err, "device-pack/host-global.ts:21: console.warn (a console method other than log");
  expect(host.err.includes("load("), host.err).toBe(false);
  // A method call in process() whose name the bundled SDK also declares (defineNode's startsWith, settingsSchema's
  // `from`): a declaration of the name elsewhere makes no call the pack's own.
  const methods = await buildPack(`${FIXTURES}/method-calls.ts`, "method-calls", 65536);
  expect(methods.ok).toBe(false);
  contains(methods.err, "device-pack/method-calls.ts:16: Array.from (Array.from/of)");
  contains(methods.err, "device-pack/method-calls.ts:16: .startsWith( (String.raw");
  // A guard accepts only what runs when it holds: the else-branch's Symbol is refused.
  const unguarded = await buildPack(`${FIXTURES}/guard-else.ts`, "guard-else", 65536);
  expect(unguarded.ok).toBe(false);
  contains(unguarded.err, "device-pack/guard-else.ts:15: Symbol (Symbol/Reflect/Proxy/Promise/WeakRef/Intl)");
  // A call in a helper the bundler wrote (esbuild's `using` reads Symbol), named with the line that pulled it in.
  const helper = await buildPack(`${FIXTURES}/using-resource.ts`, "using-resource", 65536);
  expect(helper.ok).toBe(false);
  contains(
    helper.err,
    "Symbol (Symbol/Reflect/Proxy/Promise/WeakRef/Intl) in the helper __knownSymbol that the bundler or the ES5 " +
      "lowering wrote, which packages/retroplug/test/graph/device-pack/using-resource.ts:15 pulls in (through __using)",
  );
});

test("a device pack the engine runs unlike Node is refused, at the transcript line where they part", async () => {
  // A computed "__proto__" key, which the ES5 lowering makes an assignment: Node sets the prototype, the engine an own
  // key, so the node has one port on the reference and two on the engine.
  const run = await buildPack(`${FIXTURES}/proto-key.ts`, "proto-key", 65536);
  expect(run.ok).toBe(false);
  contains(run.err, "MicroQuickJS (deps/mquickjs, 6d4d7eb) disagrees with Node at line 2 of the transcript");
  contains(run.err, '"ports":[{"id":"out","dir":"out","kind":"events"}]');
  contains(run.err, '"ports":[{"id":"__proto__","dir":"in","kind":"events"},{"id":"out","dir":"out","kind":"events"}]');
  // Refused after its bytecode was made: nothing of it is left, neither an output nor the work files (a directory of
  // the run's own, named for the pack and the process).
  for (const file of ["proto-key.js", "proto-key.device.js", "proto-key.mqjs64.bin", "proto-key.mqjs32.bin",
                      "proto-key.pack64.c", "proto-key.pack32.c", "proto-key.transcript.txt"])
    expect(await exists(`${OUT}/proto-key/${file}`), file).toBe(false);
  const left: string[] = [];
  if (await exists(`${OUT}/proto-key`)) for await (const e of await tjs.readDir(`${OUT}/proto-key`)) left.push(e.name);
  expect(left.filter((name) => name.startsWith(".proto-key.work")), "the work files").toEqual([]);
});

test("a device pack whose bytecode does not define its node types in its declared heap is refused", async () => {
  // devtest defines its nodes in about 12 KiB of a 64-bit context, and the check's context at 64 bits is 3/2 of the
  // declared heap (the box's figure): 4096 bytes declared is a 6 KiB context there. (Below 4 KiB, the least context
  // the engine sets itself up in, the host refuses to make one, saying so.)
  const run = await buildPack("../devtest/ts/index.ts", "devtest-small", 4096, "../devtest");
  expect(run.ok).toBe(false);
  contains(run.err, "its bytecode does not define its node types in its declared heap of 4096 bytes");
  contains(run.err, "InternalError: out of memory");
});

test("a device pack's types are held to the prefix --types-under names, and to none without it", async () => {
  // devtest registers rp.devtest.*: a package's script pack is built under rp.<package>. (cmake/packages.cmake).
  const wrong = await buildPack("../devtest/ts/index.ts", "devtest-prefix", 57344, "../devtest", "rp.other.");
  expect(wrong.ok).toBe(false);
  contains(wrong.err, "the pack registers rp.devtest.script-transpose, which does not begin rp.other.");
  const right = await buildPack("../devtest/ts/index.ts", "devtest-prefix-ok", 57344, "../devtest", "rp.devtest.");
  expect(right.ok, `the toolchain refused devtest under its own prefix:\n${right.out}${right.err}`).toBe(true);
  const none = await buildPack("../devtest/ts/index.ts", "devtest-prefix-none", 57344, "../devtest");
  expect(none.ok, `the toolchain refused devtest with no prefix:\n${none.out}${none.err}`).toBe(true);
});

test("a device pack's audio port is refused at definition, naming the node and the port", async () => {
  const run = await buildPack(`${FIXTURES}/audio-port.ts`, "audio-port", 65536);
  expect(run.ok).toBe(false);
  contains(
    run.err,
    'defining its node types threw: rp.test.device.midi-to-gate: port "gate" is audio, which a device pack\'s node ' +
      "cannot have: audio stays C++",
  );
});

test("a device pack that imports outside its allowlist is refused, naming the module and its importer", async () => {
  const run = await buildPack(`${FIXTURES}/outside-import.ts`, "outside-import", 65536);
  expect(run.ok).toBe(false);
  contains(
    run.err,
    "packages/core/ts/canonicalJson.ts " +
      "(imported by packages/retroplug/test/graph/device-pack/outside-import.ts)",
  );
});

test("a scenario's whole core is scanned, and a pack's declared dependency opens nothing", async () => {
  // A core module the scenario never imports, whose unexercised Number.isInteger MicroQuickJS would fail on: the
  // scenario's own bundle drops it, so only the whole-core scan can see it.
  const core = await scenarioOf(`${FIXTURES}/scenario/core-missing-call/scenario.ts`, "core-missing-call", 65536);
  expect(core.ok).toBe(false);
  contains(core.err, "the package's core calls library functions MicroQuickJS does not have");
  contains(core.err, "Number.isInteger (Number.isInteger and friends) in " +
           "packages/retroplug/test/graph/device-pack/scenario/core-missing-call/ts");
  // A node pack's allowlist does not grow with its manifest, which is the guarantee scenario mode must not loosen.
  const declared = await buildPack(`${FIXTURES}/node-pack-declared/node.ts`, "node-pack-declared", 65536);
  expect(declared.ok).toBe(false);
  contains(declared.err, "the pack imports modules outside its allowlist");
  contains(declared.err, "packages/launchpad/ts/decode.ts (imported by packages/retroplug/test/graph/device-pack/" +
           "node-pack-declared/node.ts)");
});

test("a scenario may import what its package's retroplug.requires names, as it may a dependency", async () => {
  // pnpm links a `requires` name beside the manifest as it does a dependency, and the toolchain finds a declared package
  // by that link, so the fixture is copied out and given one.
  const at = `${OUT}/requires-package`;
  const link = "const fs = require('fs'), path = require('path'); const [from, to, target] = process.argv.slice(1); " +
    "fs.rmSync(to, { recursive: true, force: true }); fs.cpSync(from, to, { recursive: true }); " +
    "const scope = path.join(to, 'node_modules/@retroplug'); fs.mkdirSync(scope, { recursive: true }); " +
    "fs.symlinkSync(path.resolve(target), path.join(scope, 'launchpad'), 'junction');";
  const child = tjs.spawn([tjs.env.RP_NODE || "node", "-e", link, `${FIXTURES}/scenario/requires`, at, "../launchpad"],
    { stdout: "pipe", stderr: "pipe" });
  const [err, status] = await Promise.all([readText(child.stderr), child.wait()]);
  expect(status.exit_status, err).toBe(0);
  const run = await scenarioOf(`${at}/scenario.ts`, "scenario-requires", 65536);
  expect(run.ok, `the toolchain refused the scenario:\n${run.out}${run.err}`).toBe(true);
});

test("a missing argument is named by its flag", async () => {
  const flags = ["--name", "flags", "--heap-bytes", "65536", "--out-dir", `${OUT}/flags`];
  for (const missing of ["--name", "--heap-bytes", "--out-dir"]) {
    const at = flags.indexOf(missing);
    const child = tjs.spawn(
      [tjs.env.RP_NODE || "node", "scripts/build-device-pack.mjs", "--entry", `${FIXTURES}/scenario.ts`,
       ...flags.slice(0, at), ...flags.slice(at + 2)],
      { stdout: "pipe", stderr: "pipe" },
    );
    const [err, status] = await Promise.all([readText(child.stderr), child.wait()]);
    expect(status.exit_status, missing).toBe(2);
    contains(err, `build-device-pack: ${missing} is required`);
  }
});

test("the whole-core scan skips the package's app module, and only it", async () => {
  // The control plane's half is the desktop's (zod's), so the one module the manifest names as `app` is not scanned: a
  // pack whose app calls what the engine lacks still proves its core. Every OTHER module is scanned, so a zod module
  // that is merely imported by the app is still refused - which is why a control-plane helper must live in the app
  // module, not beside it.
  const skipped = await scenarioOf(`${FIXTURES}/scenario/app-module-skip/scenario.ts`, "scenario-app-module-skip", 65536,
    `${FIXTURES}/scenario/app-module-skip`);
  expect(skipped.ok, `the whole-core scan refused the app module's own call:\n${skipped.out}${skipped.err}`).toBe(true);
  contains(skipped.out, "no library calls outside MicroQuickJS's stdlib, in the core's 1 module(s)");
  // A manifest's `ui` member names the desktop's menu half: its INDEX marks the whole directory as control-plane code, so
  // a package whose menu reaches what the engine lacks still proves its core (the device packs' own menus are where the
  // rule matters most: they run the same package's core on the box).
  const ui = await scenarioOf(`${FIXTURES}/scenario/ui-module-skip/scenario.ts`, "scenario-ui-module-skip", 65536,
    `${FIXTURES}/scenario/ui-module-skip`);
  expect(ui.ok, `the whole-core scan refused the ui module's own call:\n${ui.out}${ui.err}`).toBe(true);
  contains(ui.out, "no library calls outside MicroQuickJS's stdlib, in the core's 1 module(s)");
  // A `views` member names desktop code too, with no `ui` index beside it to mark the directory.
  const views = await scenarioOf(`${FIXTURES}/scenario/views-module-skip/scenario.ts`, "scenario-views-module-skip",
    65536, `${FIXTURES}/scenario/views-module-skip`);
  expect(views.ok, `the whole-core scan refused the views module's own call:\n${views.out}${views.err}`).toBe(true);
  contains(views.out, "no library calls outside MicroQuickJS's stdlib, in the core's 1 module(s)");
  // And a module the app IMPORTS is not skipped: the scan sees it, so the zod-using half must be the app module itself.
  const sibling = await scenarioOf(`${FIXTURES}/scenario/app-module-sibling/scenario.ts`, "scenario-app-module-sibling",
    65536, `${FIXTURES}/scenario/app-module-sibling`);
  expect(sibling.ok).toBe(false);
  contains(sibling.err, "Number.isInteger (Number.isInteger and friends) in " +
    "packages/retroplug/test/graph/device-pack/scenario/app-module-sibling/ts: return Number.isInteger(row);");
});

test("a core module that imports the package's app module is refused by name", async () => {
  // The app module is the control plane's (zod's), which the whole-core scan skips by design. A core that reaches it
  // would put it in a node's bundle too, so the toolchain refuses the import itself: the run would otherwise be refused
  // by whatever zod's internals call, naming neither module.
  const run = await scenarioOf(`${FIXTURES}/scenario/app-module-imported/scenario.ts`, "scenario-app-module-imported",
    65536, `${FIXTURES}/scenario/app-module-imported`);
  expect(run.ok).toBe(false);
  contains(run.err, "packages/retroplug/test/graph/device-pack/scenario/app-module-imported/ts/core.ts imports the " +
    "package's app module packages/retroplug/test/graph/device-pack/scenario/app-module-imported/ts/app.ts");
});

test("a core module that imports the package's ui module, by its directory, is refused by name", async () => {
  // A `ui` member whose module is its directory's index marks the whole directory as the menu's, as the scan's own skip
  // does. A core module reaching into it would carry the menu's half (the host, the shell's hooks) into a node's
  // bundle, so the toolchain refuses the import itself rather than let the scan report one of its library calls.
  const run = await scenarioOf(`${FIXTURES}/scenario/ui-module-imported/scenario.ts`, "scenario-ui-module-imported",
    65536, `${FIXTURES}/scenario/ui-module-imported`);
  expect(run.ok).toBe(false);
  contains(run.err, "packages/retroplug/test/graph/device-pack/scenario/ui-module-imported/ts/core.ts imports the " +
    "package's ui module packages/retroplug/test/graph/device-pack/scenario/ui-module-imported/ts/ui/index.ts");
});

test("a core module that imports a file beside the ui module's index is refused, naming the directory", async () => {
  // The ui member's index marks its whole DIRECTORY as control-plane code, as the scan's own skip does, so a helper
  // beside it is refused too: the exact module path is not what makes the directory the menu's.
  const run = await scenarioOf(`${FIXTURES}/scenario/ui-directory-imported/scenario.ts`,
    "scenario-ui-directory-imported", 65536, `${FIXTURES}/scenario/ui-directory-imported`);
  expect(run.ok).toBe(false);
  contains(run.err, "packages/retroplug/test/graph/device-pack/scenario/ui-directory-imported/ts/core.ts imports the " +
    "package's ui module packages/retroplug/test/graph/device-pack/scenario/ui-directory-imported/ts/ui");
});

test("a core module that imports the package's cli module is refused by name", async () => {
  // A tool runs on the host and takes paths; it is no part of a node's bundle. The `cli` member marks its module the
  // same way `ui`'s does, so a core reaching it is refused by the toolchain rather than carried onto the engine.
  const run = await scenarioOf(`${FIXTURES}/scenario/cli-module-imported/scenario.ts`, "scenario-cli-module-imported",
    65536, `${FIXTURES}/scenario/cli-module-imported`);
  expect(run.ok).toBe(false);
  contains(run.err, "packages/retroplug/test/graph/device-pack/scenario/cli-module-imported/ts/core.ts imports the " +
    "package's cli module packages/retroplug/test/graph/device-pack/scenario/cli-module-imported/ts/cli/index.ts");
});

test("a core module that imports outside the allowlist is refused, even one no scenario reaches", async () => {
  // The scenario's own allowlist sees only what the scenario imports; the core bundle is every module of the package's
  // `ts/`, so it needs the same rule or a module nothing runs could import another package and pass.
  const run = await scenarioOf(`${FIXTURES}/scenario/core-outside-import/scenario.ts`, "scenario-core-outside-import",
    65536, `${FIXTURES}/scenario/core-outside-import`);
  expect(run.ok).toBe(false);
  contains(run.err, "the package's core imports modules outside its allowlist");
  contains(run.err, "packages/core/ts/canonicalJson.ts (imported by " +
    "packages/retroplug/test/graph/device-pack/scenario/core-outside-import/ts/other.ts)");
});

test("a scenario's allowlist, silence, throw and disagreement are each refused, and it takes no node entry", async () => {
  // A package the scenario's own manifest does not declare: named with the module that imported it.
  const undeclared = await scenarioOf(`${FIXTURES}/scenario/undeclared/scenario.ts`, "scenario-undeclared", 65536);
  expect(undeclared.ok).toBe(false);
  contains(undeclared.err, "the scenario imports modules outside its allowlist");
  contains(undeclared.err, "packages/launchpad/ts/index.ts (imported by packages/retroplug/test/graph/device-pack/" +
           "scenario/undeclared/scenario.ts)");
  // Nothing printed proves nothing ran.
  const silent = await scenarioOf(`${FIXTURES}/scenario/silent/scenario.ts`, "scenario-silent", 65536);
  expect(silent.ok).toBe(false);
  contains(silent.err, "the scenario prints nothing, so it proves nothing ran");
  // A throw is named with what it said.
  const thrown = await scenarioOf(`${FIXTURES}/scenario/throwing/scenario.ts`, "scenario-throwing", 65536);
  expect(thrown.ok).toBe(false);
  contains(thrown.err, "the scenario threw under Node: the cart is not connected");
  // Agreeing is not enough: a line the two engines print differently is refused at that line.
  const differs = await scenarioOf(`${FIXTURES}/scenario/mismatched/scenario.ts`, "scenario-mismatched", 65536);
  expect(differs.ok).toBe(false);
  contains(differs.err, "disagrees with Node at line 1 of the scenario's transcript");
  // One or the other, never both.
  const both = await (async () => {
    const child = tjs.spawn(
      [tjs.env.RP_NODE || "node", "scripts/build-device-pack.mjs", "--entry", `${FIXTURES}/scenario.ts`,
       "--scenario", `${FIXTURES}/scenario/silent/scenario.ts`, "--name", "both", "--heap-bytes", "65536",
       "--out-dir", `${OUT}/both`],
      { stdout: "pipe", stderr: "pipe" },
    );
    const [out, err, status] = await Promise.all([readText(child.stdout), readText(child.stderr), child.wait()]);
    return { ok: !status.term_signal && status.exit_status === 0, out, err };
  })();
  expect(both.ok).toBe(false);
  contains(both.err, "--entry and --scenario name different things; pass one");
});

test("a device pack whose device runtime does other than the pack does is refused", async () => {
  const run = await buildPack(`${FIXTURES}/runtime-differs.ts`, "runtime-differs", 65536);
  expect(run.ok).toBe(false);
  contains(run.err,
           "the device's runtime of the pack does not do what the pack does: over the same blocks its nodes' output " +
             "digests to ");
});

test("a device pack whose device runtime lays a node out otherwise is refused, where the layouts part", async () => {
  const run = await buildPack(`${FIXTURES}/layout-differs.ts`, "layout-differs", 65536);
  expect(run.ok).toBe(false);
  contains(run.err, "the device's runtime lays a node out unlike the pack, at line 3:");
  contains(run.err, `"capacity":{"messages":32}`);
});

// A bytecode file's header (mquickjs.h's JSBytecodeHeader): magic 0xacfb and the version, whose bit 15 says 64-bit,
// then the address it is relocated to, which the toolchain leaves at 0 (the loader relocates it to where it lies).
function header(bytes: Uint8Array, wide: boolean) {
  const word = (at: number) => bytes[at] | (bytes[at + 1] << 8);
  let base = 0;
  for (let i = 0; i < (wide ? 8 : 4); i++) base += bytes[4 + i];
  return { magic: word(0), version: word(2), base };
}

test("devtest's script pack is built from its manifest at both widths, the same bytes every time", async () => {
  const wide = await tjs.readFile(`${DEVTEST_BYTECODE}/devtest.mqjs64.bin`);
  const narrow = await tjs.readFile(`${DEVTEST_BYTECODE}/devtest.mqjs32.bin`);
  console.log(`# devtest bytecode: ${wide.length} bytes at 64-bit, ${narrow.length} at 32-bit`);
  expect(header(wide, true)).toEqual({ magic: 0xacfb, version: 0x8001, base: 0 });
  expect(header(narrow, false)).toEqual({ magic: 0xacfb, version: 0x0001, base: 0 });
  // The 32-bit form is the device's runtime of the pack (the box's), which keeps neither the definitions' checks nor
  // their descriptors, so it is far the smaller.
  expect(narrow.length > 1024 && narrow.length * 2 < wide.length).toBe(true);
  // The toolchain by hand, on the entry and heap the manifest names, writes what CMake's target wrote.
  const run = await buildPack("../devtest/ts/index.ts", "devtest", 57344, "../devtest");
  expect(run.ok, `${run.out}${run.err}`).toBe(true);
  const same = async (file: string, built: Uint8Array) => {
    const again = await tjs.readFile(`${OUT}/devtest/${file}`);
    return again.length === built.length && again.every((b, i) => b === built[i]);
  };
  expect(await same("devtest.mqjs64.bin", wide)).toBe(true);
  expect(await same("devtest.mqjs32.bin", narrow)).toBe(true);
});
