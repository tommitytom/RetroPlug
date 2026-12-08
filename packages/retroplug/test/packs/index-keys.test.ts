import { test, expect } from "@retroplug/testing";
import { PACK_INDEX_KEYS } from "../../src/packs/index/indexKeys";

declare const atob: (s: string) => string;

function decode(key: string): Uint8Array {
  return Uint8Array.from(atob(key), (c) => c.charCodeAt(0));
}

test("a built-in index key is shipped", () => {
  expect(PACK_INDEX_KEYS.length > 0).toBe(true);
});

test("every built-in index key is 32 bytes and imports as an Ed25519 public key", async () => {
  for (const key of PACK_INDEX_KEYS) {
    const raw = decode(key);
    expect(raw.length).toBe(32);
    const imported = await crypto.subtle.importKey("raw", raw, { name: "Ed25519" }, false, ["verify"]);
    expect(imported.type).toBe("public");
  }
});

test("no built-in index key is all zero or the identity encoding", () => {
  for (const key of PACK_INDEX_KEYS) {
    const raw = decode(key);
    const rest = Array.from(raw.subarray(1));
    expect(rest.every((b) => b === 0) && (raw[0] === 0 || raw[0] === 1)).toBe(false);
    expect(Array.from(raw).every((b) => b === 0)).toBe(false);
  }
});
