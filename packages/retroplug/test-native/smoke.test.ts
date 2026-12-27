// Smoke: the whole native pipeline end-to-end — CMake host binary → the
// Symbol.for("plugin") RPC namespace → the realBackend sync client → an esbuild bundle →
// the TAP harness → tjs.exit. If configDir round-trips the host's
// RETROPLUG_USER_CONFIG_DIR, every layer is wired. `CONFIG_DIR` is injected by the
// runner (esbuild define) to the same temp dir the host was given.
import { test, expect } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { CONFIG_DIR } from "./_defines";

test("configDir returns the config dir the native host was given", () => {
  const be = createRealBackend();
  expect(be.configDir()).toBe(CONFIG_DIR);
});
