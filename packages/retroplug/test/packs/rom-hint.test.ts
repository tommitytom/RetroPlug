// romPackHint: the line a session prints for a ROM no installed pack opens, from the cached pack index alone.
import { test, expect } from "@retroplug/testing";
import { API_LEVEL } from "../../src/generated/apiLevel";
import { fetchIndex } from "../../src/packs/index/fetchIndex";
import { romPackHint } from "../../src/packs/resolve/romHint";
import type { RomRule } from "../../src/packs/resolve/romRules";
import { indexOf, scratchDir, serveFiles, signedIndex } from "./indexFixture";

declare const tjs: {
  writeFile(p: string, d: Uint8Array | string): Promise<unknown>;
};

const consoleRule: RomRule = { platform: "fixture", extensions: [".rpfix"], bytes: [{ at: 0, hex: "525046581a" }] };
const cartRule: RomRule = { extensions: [".rpfix"], find: { text: "CARTFIX", within: [8, 16] } };

const version = (provides: string[], platforms: string[], romRules: RomRule[]) => ({
  version: "1.0.0",
  apiLevel: API_LEVEL,
  archives: { "linux-x64": { url: "https://example.test/a.rppack", sha256: "0".repeat(64), size: 1 } },
  provides: { platforms: provides },
  requires: { platforms, packs: [] },
  romRules,
});
const pack = (id: string, name: string, v: ReturnType<typeof version>) => ({
  id, name, description: "d", license: "MIT", source: "https://example.test/src", versions: [v],
});

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

function romBytes(tail: string): Uint8Array {
  const b = new Uint8Array(32);
  const head = "RPFX\x1a";
  for (let i = 0; i < head.length; i++) b[i] = head.charCodeAt(i);
  for (let i = 0; i < tail.length; i++) b[8 + i] = tail.charCodeAt(i);
  return b;
}

async function withHost<T>(dir: string, body: () => Promise<T>): Promise<T> {
  const g = globalThis as { __rp_packHost?: () => string };
  const saved = g.__rp_packHost;
  g.__rp_packHost = () => JSON.stringify({ platform: "linux-x64", data: `${dir}/data`, cache: `${dir}/cache` });
  try {
    return await body();
  } finally {
    g.__rp_packHost = saved;
  }
}

/** Caches a signed index through fetchIndex from a plain file, then runs `body` with the options that read it. */
async function withCachedIndex(
  packs: unknown[],
  body: (dir: string, opts: { location: string; keys: string[] }) => Promise<void>,
): Promise<void> {
  const dir = await scratchDir("rom-hint");
  const s = await signedIndex(indexOf(packs));
  await tjs.writeFile(`${dir}/index.json`, s.bytes);
  await tjs.writeFile(`${dir}/index.json.sig`, s.sig + "\n");
  const opts = { location: `${dir}/index.json`, keys: [s.key] };
  await withHost(dir, async () => {
    const r = await fetchIndex(opts);
    expect("index" in r).toBe(true);
    await body(dir, opts);
  });
}

const both = [
  pack("cart", "Console fixture cart", version([], ["fixture"], [cartRule])),
  pack("console", "Console fixture", version(["fixture"], [], [consoleRule])),
];

test("a ROM a console rule matches names the console pack", async () => {
  await withCachedIndex(both, async (dir, opts) => {
    await tjs.writeFile(`${dir}/x.rpfix`, romBytes("TONE    "));
    expect(await romPackHint(`${dir}/x.rpfix`, opts)).toBe(
      "Console fixture can open it: retroplug-cli pack install console",
    );
  });
});

test("a ROM a cart rule matches names the cart pack first", async () => {
  await withCachedIndex(both, async (dir, opts) => {
    await tjs.writeFile(`${dir}/x.rpfix`, romBytes("CARTFIX "));
    expect(await romPackHint(`${dir}/x.rpfix`, opts)).toBe(
      "Console fixture cart can open it: retroplug-cli pack install cart",
    );
  });
});

test("no cached index points at pack for-rom", async () => {
  const dir = await scratchDir("rom-hint");
  const s = await signedIndex(indexOf(both));
  await withHost(dir, async () => {
    expect(await romPackHint("x.rpfix", { location: `${dir}/none.json`, keys: [s.key] })).toBe(
      "no installed pack opens x.rpfix; retroplug-cli pack for-rom x.rpfix looks it up in the pack index",
    );
  });
});

test("a cached index with no match says so", async () => {
  await withCachedIndex(both, async (dir, opts) => {
    await tjs.writeFile(`${dir}/x.rpfix`, new Uint8Array(32));
    expect(await romPackHint(`${dir}/x.rpfix`, opts)).toBe(
      `no installed pack opens ${dir}/x.rpfix, and the cached pack index has none that does`,
    );
  });
});

test("the hint never fetches", async () => {
  const dir = await scratchDir("rom-hint");
  const s = await signedIndex(indexOf(both));
  const srv = serveFiles(
    new Map<string, Uint8Array | number>([
      ["/index.json", s.bytes],
      ["/index.json.sig", enc(s.sig + "\n")],
    ]),
  );
  try {
    await withHost(dir, async () => {
      const opts = { location: `${srv.base}/index.json`, keys: [s.key] };
      await fetchIndex(opts);
      srv.hits.clear();
      await tjs.writeFile(`${dir}/x.rpfix`, romBytes("TONE    "));
      expect(await romPackHint(`${dir}/x.rpfix`, opts)).toBe(
        "Console fixture can open it: retroplug-cli pack install console",
      );
      expect(srv.hits.size).toBe(0);
    });
  } finally {
    await srv.close();
  }
});

test("the hint prefers a match whose set has members", async () => {
  const stuck = pack("stuck", "Stuck cart", version([], ["nowhere"], [cartRule]));
  await withCachedIndex([stuck, ...both.slice(1)], async (dir, opts) => {
    await tjs.writeFile(`${dir}/x.rpfix`, romBytes("CARTFIX "));
    expect(await romPackHint(`${dir}/x.rpfix`, opts)).toBe(
      "Console fixture can open it: retroplug-cli pack install console",
    );
  });
});
