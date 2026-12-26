#!/usr/bin/env node
// The proof of the generated contract declarations (tools/build-contract-types.mjs), run by `pnpm typecheck`: the
// generator writes into a temp directory, and the pack parts that import only contracts and react are typechecked
// against the emitted tsconfig, with nothing from the workspace sources reachable by a contract specifier. The check
// then deletes one emitted declaration and requires the same program to fail, so a proof that cannot fail is caught.
//
// The parts, each read for its imports:
//   console-fixture/ts/{app,consoles,protocol,ui}.ts, console-fixture/cart/ts/app.ts
//   ts-fixture/{ts/{app,ui,cli},render/ts/app,protocol/ts/{app,nodes,placer}}.ts
// A console pack's or a cart's ts/ is typechecked by its own repo's tools/ci.sh against an SDK, which retroplug-packs'
// packs-ci runs for every index entry; BlipToaster's by its repo's retroplug/tools/ci.sh. The protocol part's node API
// is proven here by ts-fixture/protocol. No part here imports a PACK_BUNDLED module (@retroplug/tracker/nes/*,
// ritAssets), but all.ts still checks every PACK_BUNDLED declaration, and approach C's tsc in build.yml's sdk-fixture
// job uses two of them (dsp/pack, tracker/nes/font) from a real part in CI.
// Not kept: ts-fixture/kinds/* (they import @retroplug/launchpad).
// No part here uses zod, @retroplug/core/configFields or retroplug-cli: all.ts checks their declarations, and a real
// pack's use of them is packs-ci's.
import { spawnSync } from "node:child_process";
import {
  copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync,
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

const PARTS = [
  `${PACKS}/console-fixture/ts/app.ts`,
  `${PACKS}/console-fixture/ts/consoles.ts`,
  `${PACKS}/console-fixture/ts/protocol.ts`,
  `${PACKS}/console-fixture/ts/ui.ts`,
  `${PACKS}/console-fixture/cart/ts/app.ts`,
  `${PACKS}/ts-fixture/ts/app.ts`,
  `${PACKS}/ts-fixture/ts/ui.ts`,
  `${PACKS}/ts-fixture/ts/cli.ts`,
  `${PACKS}/ts-fixture/render/ts/app.ts`,
  `${PACKS}/ts-fixture/protocol/ts/app.ts`,
  `${PACKS}/ts-fixture/protocol/ts/nodes.ts`,
  `${PACKS}/ts-fixture/protocol/ts/placer.ts`,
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
  // The parts are copied out of the repo: in place, a package's own node_modules link would resolve a contract
  // specifier to the workspace source and the generated declarations would never be what is checked.
  const copies = PARTS.map((part) => {
    const to = join(work, "parts", relative(ROOT, part));
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(part, to);
    return to;
  });
  // One file importing every mapped specifier, so each module (the UI kit, the host stand-ins, the SDK's own) is
  // checked as a consumer sees it, not only the ones the parts happen to import.
  const mapped = Object.keys(JSON.parse(readFileSync(join(types, "tsconfig.json"), "utf8")).compilerOptions.paths);
  const all = join(work, "parts", "all.ts");
  writeFileSync(all, `${mapped.map((s, i) => `import * as m${i} from ${JSON.stringify(s)};`).join("\n")}\n` +
    `export const all = [${mapped.map((_, i) => `m${i}`).join(", ")}];\n`);
  writeFileSync(config, JSON.stringify({ extends: "./types/tsconfig.json", include: [...copies, all] }));
  const tsc = () => spawnSync(process.execPath, [require.resolve("typescript-5/bin/tsc"), "-p", config],
    { encoding: "utf8" });

  const positive = tsc();
  if (positive.status !== 0) {
    console.error("contract-types: the pack parts do not typecheck against the generated declarations\n" +
      positive.stdout);
    failed = true;
  } else {
    console.log(`contract-types: ${PARTS.length} pack parts and all ${mapped.length} mapped modules typecheck ` +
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
