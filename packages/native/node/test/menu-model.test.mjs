// The Node SDK has no menu model: menuModel(session) rejects, naming the binary that does serve one. Its host, rp:menu,
// is a module of the retroplug-cli binary's table (ui/headless/menuHost.ts), which the addon's SDK bundle does not
// carry, so the SDK's by-name import of it fails and the SDK says so.
//
//   node --test packages/native/node/test/menu-model.test.mjs
//
// Requires the addon and the built SDK (run.mjs builds both).

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "../../../..");
const ADDON = join(REPO, "build/node/retroplug.node");
const SDK = join(REPO, "build/cli-sdk/retroplug-cli.js");

const require = createRequire(import.meta.url);

test("the Node SDK's menuModel rejects, naming the binary that serves one", async () => {
  for (const p of [ADDON, SDK]) assert.ok(existsSync(p), `missing ${p}`);
  const scratch = mkdtempSync(join(tmpdir(), "rp-menu-model-"));
  try {
    const cfg = join(scratch, "cfg");
    mkdirSync(cfg, { recursive: true });
    process.env.RETROPLUG_USER_CONFIG_DIR = cfg;
    const addon = require(ADDON);
    globalThis[Symbol.for("plugin")] = { __rpcSend: addon.rpcSend, args: [] };
    globalThis.tjs = { exit: (c) => { process.exitCode = c; } };
    // The SDK bundle is ESM named .js under a commonjs package root, so it is imported as .mjs.
    const sdkMjs = join(scratch, "retroplug-cli.mjs");
    copyFileSync(SDK, sdkMjs);
    const sdk = await import(pathToFileURL(sdkMjs).href);
    await assert.rejects(sdk.menuModel(sdk.bootSession()), /retroplug-cli binary/);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
