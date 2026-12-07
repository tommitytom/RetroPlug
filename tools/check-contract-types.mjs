#!/usr/bin/env node
// The proof of the generated contract declarations (tools/build-contract-types.mjs), run by `pnpm typecheck`: the
// generator writes into a temp directory, and the pack halves that import only contracts, zod, react and
// retroplug-cli are typechecked against the emitted tsconfig, with nothing from the workspace sources reachable by a
// contract specifier. The check then deletes one emitted declaration and requires the same program to fail, so a
// proof that cannot fail is caught.
//
// The halves, each read for its imports:
//   console-fixture/ts/{app,consoles}.ts, console-fixture/cart/ts/app.ts
//   mesen/ts/{app,consoles,enums,index}.ts and mesen/ts/ui/index.ts
//   ts-fixture/ts/{app,ui,cli}.ts
// Not kept: console-fixture/ts/protocol.ts (it imports core/defineNode and core/ports, which are not contracts), and
// the render, protocol and kinds halves of the other fixtures.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildContractTypes } from "./build-contract-types.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const require = createRequire(import.meta.url);
const PACKS = "packages/native/test/packs";

const HALVES = [
  `${PACKS}/console-fixture/ts/app.ts`,
  `${PACKS}/console-fixture/ts/consoles.ts`,
  `${PACKS}/console-fixture/cart/ts/app.ts`,
  "packages/mesen/ts/app.ts",
  "packages/mesen/ts/consoles.ts",
  "packages/mesen/ts/enums.ts",
  "packages/mesen/ts/index.ts",
  "packages/mesen/ts/ui/index.ts",
  `${PACKS}/ts-fixture/ts/app.ts`,
  `${PACKS}/ts-fixture/ts/ui.ts`,
  `${PACKS}/ts-fixture/ts/cli.ts`,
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
  writeFileSync(config, JSON.stringify({ extends: "./types/tsconfig.json", include: copies }));
  const tsc = () => spawnSync(process.execPath, [require.resolve("typescript-5/bin/tsc"), "-p", config],
    { encoding: "utf8" });

  const positive = tsc();
  if (positive.status !== 0) {
    console.error(`contract-types: the pack halves do not typecheck against the generated declarations\n${positive.stdout}`);
    failed = true;
  } else {
    console.log(`contract-types: ${HALVES.length} pack halves typecheck against the generated declarations`);
    unlinkSync(join(types, "packages/core/ts/definePackage.d.ts"));
    const negative = tsc();
    if (negative.status === 0) {
      console.error("contract-types: deleting an emitted declaration did not fail the typecheck (the proof is blind)");
      failed = true;
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
