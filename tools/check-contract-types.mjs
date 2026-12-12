#!/usr/bin/env node
// The proof of the generated contract declarations (tools/build-contract-types.mjs), run by `pnpm typecheck`: the
// generator writes into a temp directory, and the pack halves that import only contracts, zod, react and
// retroplug-cli are typechecked against the emitted tsconfig, with nothing from the workspace sources reachable by a
// contract specifier. The check then deletes one emitted declaration and requires the same program to fail, so a
// proof that cannot fail is caught.
//
// The halves, each read for its imports:
//   console-fixture/ts/{app,consoles,protocol}.ts, console-fixture/cart/ts/app.ts
//   mesen/ts/{app,consoles,enums,index}.ts and mesen/ts/ui/index.ts
//   ts-fixture/{ts/{app,ui,cli},render/ts/app,protocol/ts/{app,nodes,placer}}.ts
//   mesen/test/cli/cli-labels.test.ts (retroplug-cli only)
//   risa/ts/** but ts/test (until part 6d-2 moves the package: its halves import only contracts, PACK_BUNDLED modules,
//   NODE_API (the protocol half) and zod)
// smsggdj's ts/ is typechecked by its repo's tools/ci.sh, which build.yml's smsggdj-downstream runs against each
// run's SDK; the protocol half's node API is still proven here by ts-fixture/protocol.
// BlipToaster's ts/ is typechecked by its repo's retroplug/tools/ci.sh. With it gone no half here imports a
// PACK_BUNDLED module (@retroplug/tracker/nes/*, ritAssets), but all.ts still checks every PACK_BUNDLED declaration,
// and approach C's tsc in mesen-downstream uses two of them (dsp/pack, tracker/nes/font) from a real half in
// CI.
// Not kept: ts-fixture/kinds/* (they import @retroplug/launchpad), and
// mesen/test/cli/ui.test.ts (it imports the `pack:` modules the CLI serves, which have no declarations here).
import { spawnSync } from "node:child_process";
import {
  copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildContractTypes } from "./build-contract-types.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const require = createRequire(import.meta.url);
const PACKS = "packages/native/test/packs";

// Every .ts under a folder (relative to ROOT) but the test folder, sorted.
function sources(dir) {
  const out = [];
  for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) { if (e.name !== "test") out.push(...sources(rel)); }
    else if (e.name.endsWith(".ts")) out.push(rel);
  }
  return out.sort();
}

const HALVES = [
  `${PACKS}/console-fixture/ts/app.ts`,
  `${PACKS}/console-fixture/ts/consoles.ts`,
  `${PACKS}/console-fixture/ts/protocol.ts`,
  `${PACKS}/console-fixture/cart/ts/app.ts`,
  "packages/mesen/ts/app.ts",
  "packages/mesen/ts/consoles.ts",
  "packages/mesen/ts/enums.ts",
  "packages/mesen/ts/index.ts",
  "packages/mesen/ts/ui/index.ts",
  `${PACKS}/ts-fixture/ts/app.ts`,
  `${PACKS}/ts-fixture/ts/ui.ts`,
  `${PACKS}/ts-fixture/ts/cli.ts`,
  `${PACKS}/ts-fixture/render/ts/app.ts`,
  `${PACKS}/ts-fixture/protocol/ts/app.ts`,
  `${PACKS}/ts-fixture/protocol/ts/nodes.ts`,
  `${PACKS}/ts-fixture/protocol/ts/placer.ts`,
  "packages/mesen/test/cli/cli-labels.test.ts",
  ...sources("packages/risa/ts").filter((f) => !f.includes("/ts/test/")),
].map((p) => join(ROOT, p));

const work = mkdtempSync(join(tmpdir(), "rp-contract-proof-"));
let failed = false;
try {
  const types = join(work, "types");
  await buildContractTypes({
    outDir: types,
    react: join(ROOT, "deps/dpf.js/deps/lv_binding_js/node_modules/@types/react"),
    zod: join(ROOT, "packages/core/node_modules/zod"),
  });
  const config = join(work, "tsconfig.json");
  // The halves are copied out of the repo: in place, a package's own node_modules link would resolve a contract
  // specifier to the workspace source and the generated declarations would never be what is checked.
  const copies = HALVES.map((half) => {
    const to = join(work, "halves", relative(ROOT, half));
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(half, to);
    return to;
  });
  // One file importing every mapped specifier, so each module (the UI kit, the host stand-ins, the SDK's own) is
  // checked as a consumer sees it, not only the ones the halves happen to import.
  const mapped = Object.keys(JSON.parse(readFileSync(join(types, "tsconfig.json"), "utf8")).compilerOptions.paths);
  const all = join(work, "halves", "all.ts");
  writeFileSync(all, `${mapped.map((s, i) => `import * as m${i} from ${JSON.stringify(s)};`).join("\n")}\n` +
    `export const all = [${mapped.map((_, i) => `m${i}`).join(", ")}];\n`);
  writeFileSync(config, JSON.stringify({ extends: "./types/tsconfig.json", include: [...copies, all] }));
  const tsc = () => spawnSync(process.execPath, [require.resolve("typescript-5/bin/tsc"), "-p", config],
    { encoding: "utf8" });

  const positive = tsc();
  if (positive.status !== 0) {
    console.error("contract-types: the pack halves do not typecheck against the generated declarations\n" +
      positive.stdout);
    failed = true;
  } else {
    console.log(`contract-types: ${HALVES.length} pack halves and all ${mapped.length} mapped modules typecheck ` +
      "against the generated declarations");
    unlinkSync(join(types, "packages/core/ts/definePackage.d.ts"));
    const negative = tsc();
    if (negative.status === 0 || !/TS2307.*definePackage/.test(negative.stdout)) {
      console.error("contract-types: deleting an emitted declaration did not fail with TS2307 naming it (the proof " +
        `is blind)\n${negative.stdout}`);
      failed = true;
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
