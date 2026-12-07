import { test, expect } from "@retroplug/testing";
import { verifyIndex } from "../../src/packs/index/indexTrust";
import { indexOf, signedIndex } from "./indexFixture";

const SHA = "a".repeat(64);
const archive = (over: Record<string, unknown> = {}) =>
  ({ url: "https://example.org/a.rppack", sha256: SHA, size: 10, ...over });
const version = (over: Record<string, unknown> = {}) => ({
  version: "1.0.0",
  apiLevel: 4,
  archives: { "linux-x64": archive() },
  ...over,
});
const pack = (over: Record<string, unknown> = {}) => ({
  id: "tsfix",
  name: "TS fixture",
  description: "d",
  license: "MIT",
  source: "https://github.com/o/r",
  versions: [version()],
  ...over,
});

const MISSING = "this RetroPlug trusts no index key yet (set RETROPLUG_PACK_INDEX_KEY to use a test index)";

async function malformed(body: unknown, prefix: string, allowLocal = false): Promise<void> {
  const s = await signedIndex(body);
  const r = await verifyIndex(s.bytes, s.sig, [s.key], { allowLocal });
  expect("refused" in r).toBe(true);
  if ("refused" in r) expect(r.refused.startsWith(`the index is malformed: ${prefix}`)).toBe(true);
}

test("a good index verifies under its key, with or without a trailing newline on the signature", async () => {
  const s = await signedIndex(indexOf([pack()]));
  const r = await verifyIndex(s.bytes, s.sig, [s.key], { allowLocal: false });
  expect("index" in r).toBe(true);
  if ("index" in r) expect(r.index.packs[0].id).toBe("tsfix");
  expect("index" in (await verifyIndex(s.bytes, s.sig + "\n", [s.key], { allowLocal: false }))).toBe(true);
});

test("a changed byte, or another key's signature, does not verify; a second key may be the right one", async () => {
  const s = await signedIndex(indexOf([pack()]));
  const other = await signedIndex(indexOf([pack()]));
  const bad = new Uint8Array(s.bytes);
  bad[bad.length - 2] ^= 1;
  const text = "the index's signature does not verify";
  expect(await verifyIndex(bad, s.sig, [s.key], { allowLocal: false })).toEqual({ refused: text });
  expect(await verifyIndex(s.bytes, other.sig, [s.key], { allowLocal: false })).toEqual({ refused: text });
  expect("index" in (await verifyIndex(s.bytes, s.sig, [other.key, s.key], { allowLocal: false }))).toBe(true);
});

test("an empty key list refuses", async () => {
  const s = await signedIndex(indexOf([pack()]));
  expect(await verifyIndex(s.bytes, s.sig, [], { allowLocal: false })).toEqual({ refused: MISSING });
});

test("a signature or a key of the wrong shape is named", async () => {
  const s = await signedIndex(indexOf([pack()]));
  expect(await verifyIndex(s.bytes, btoa("short"), [s.key], { allowLocal: false })).toEqual({
    refused: "the index's signature is not an Ed25519 signature",
  });
  expect(await verifyIndex(s.bytes, "!!not base64!!", [s.key], { allowLocal: false })).toEqual({
    refused: "the index's signature is not an Ed25519 signature",
  });
  expect(await verifyIndex(s.bytes, s.sig, [btoa("short")], { allowLocal: false })).toEqual({
    refused: "a trusted index key is not an Ed25519 public key",
  });
});

test("another schema is refused, once signed", async () => {
  const s = await signedIndex({ schema: 2, sequence: 1, packs: [] });
  expect(await verifyIndex(s.bytes, s.sig, [s.key], { allowLocal: false })).toEqual({
    refused: "this RetroPlug reads index schema 1; update RetroPlug to read this index",
  });
});

test("a signed but malformed index names the field", async () => {
  await malformed({ schema: 1, packs: [] }, "sequence: ");
  await malformed(indexOf([pack({ id: "Bad_Id" })]), "packs[0].id: ");
  await malformed(indexOf([pack({ versions: [version({ version: "1.2" })] })]), "packs[0].versions[0].version: ");
  await malformed(
    indexOf([pack({ versions: [version({ archives: { "linux-x64": archive({ sha256: "a".repeat(63) }) } })] })]),
    "packs[0].versions[0].archives.linux-x64.sha256: ");
  await malformed(
    indexOf([pack({ versions: [version({ archives: { "linux-x64": archive({ size: 0 }) } })] })]),
    "packs[0].versions[0].archives.linux-x64.size: ");
  await malformed(indexOf([pack({ versions: [version({ apiLevel: "4" })] })]), "packs[0].versions[0].apiLevel: ");
  await malformed(indexOf([pack({ versions: [version(), version()] })]), "packs[0].versions[1].version: ");
  await malformed(
    indexOf([pack({ versions: [version({ archives: { "linux-x64": archive({ url: "http://127.0.0.1:80/a" }) } })] })]),
    "packs[0].versions[0].archives.linux-x64.url: ");
});

test("an http loopback archive URL is accepted under allowLocal", async () => {
  const s = await signedIndex(
    indexOf([pack({ versions: [version({ archives: { "linux-x64": archive({ url: "http://127.0.0.1:80/a" }) } })] })]));
  expect("index" in (await verifyIndex(s.bytes, s.sig, [s.key], { allowLocal: true }))).toBe(true);
});

test("an archive under a platform this client does not know is dropped, not refused", async () => {
  const s = await signedIndex(
    indexOf([pack({ versions: [version({ archives: { "beos-ppc": archive(), "linux-x64": archive() } })] })]));
  const r = await verifyIndex(s.bytes, s.sig, [s.key], { allowLocal: false });
  expect("index" in r).toBe(true);
  if ("index" in r) expect(Object.keys(r.index.packs[0].versions[0].archives)).toEqual(["linux-x64"]);
});
