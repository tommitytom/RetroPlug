// ui/app/packIndex.ts: the Available page's state (check, cached load, install, update, the launch check) against a
// local server, with __rp_packHost, __rp_packInstall and __rp_packState stubbed as download-pack.test.ts stubs them.
import { test, expect } from "@retroplug/testing";
import { API_LEVEL } from "../../src/generated/apiLevel";
import {
  checkNow,
  install,
  launchCheck,
  loadCached,
  resetPackIndexForTest,
  snapshot,
  subscribe,
  update,
} from "../../ui/app/packIndex";
import { forgetPackListing, packListingEpoch } from "../../ui/app/packActions";
import { indexOf, scratchDir, serveFiles, signedIndex, type FileServer, type ServedFile } from "./indexFixture";

declare const tjs: {
  env: Record<string, string | undefined>;
  utime(p: string, atime: Date, mtime: Date): Promise<void>;
};

declare function setTimeout(fn: () => void, ms: number): number;

const ARCHIVE = new Uint8Array(4096).map((_, i) => (i * 7 + 3) & 255);
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const sha = async (b: Uint8Array): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");

interface Rig {
  readonly dir: string;
  readonly srv: FileServer;
  readonly files: Map<string, ServedFile>;
  readonly installs: { id?: string; version?: string }[];
}

/** A server with tsfix 1.0.0 and 1.1.0 (archives streamed in four chunks), the stubs and the env, then `body`. */
async function withRig(body: (r: Rig) => Promise<void>, installed: string[] = []): Promise<void> {
  const dir = await scratchDir("pack-index-state");
  const files = new Map<string, ServedFile>();
  const installs: { id?: string; version?: string }[] = [];
  const srv = serveFiles(files);
  const digest = await sha(ARCHIVE);
  const ver = (v: string) => ({
    version: v,
    apiLevel: API_LEVEL,
    archives: { "linux-x64": { url: `${srv.base}/a-${v}.rppack`, sha256: digest, size: ARCHIVE.length } },
  });
  const entry = {
    id: "tsfix",
    name: "TS fixture",
    description: "d",
    license: "MIT",
    source: "https://github.com/o/r",
    versions: [ver("1.0.0"), ver("1.1.0")],
  };
  const s = await signedIndex(indexOf([entry]));
  files.set("/index.json", s.bytes);
  files.set("/index.json.sig", enc(s.sig + "\n"));
  const quarter = ARCHIVE.length / 4;
  const chunks = [0, 1, 2, 3].map((i) => ARCHIVE.subarray(i * quarter, (i + 1) * quarter));
  for (const v of ["1.0.0", "1.1.0"]) files.set(`/a-${v}.rppack`, { chunks });
  const g = globalThis as Record<string, unknown>;
  const saved = [g.__rp_packHost, g.__rp_packInstall, g.__rp_packState];
  const savedEnv = [tjs.env.RETROPLUG_PACK_INDEX, tjs.env.RETROPLUG_PACK_INDEX_KEY];
  g.__rp_packHost = () => JSON.stringify({ platform: "linux-x64", data: `${dir}/data`, cache: `${dir}/cache` });
  g.__rp_packInstall = (_file: string, id?: string, version?: string): string => {
    installs.push({ id, version });
    return JSON.stringify({ id, version, dir: `${dir}/data/${id}/${version}`, takesEffect: "restart" });
  };
  g.__rp_packState = () =>
    JSON.stringify({ installed: installed.map((v) => ({ id: "tsfix", active: v })), loaded: [] });
  tjs.env.RETROPLUG_PACK_INDEX = `${srv.base}/index.json`;
  tjs.env.RETROPLUG_PACK_INDEX_KEY = s.key;
  resetPackIndexForTest();
  forgetPackListing(); // the listing is cached per status revision, and each case installs its own versions
  try {
    await body({ dir, srv, files, installs });
  } finally {
    resetPackIndexForTest();
    [g.__rp_packHost, g.__rp_packInstall, g.__rp_packState] = saved;
    for (const [name, value] of [["RETROPLUG_PACK_INDEX", savedEnv[0]], ["RETROPLUG_PACK_INDEX_KEY", savedEnv[1]]]) {
      if (value === undefined) delete tjs.env[name as string];
      else tjs.env[name as string] = value;
    }
    await srv.close();
  }
}

const indexHits = (r: Rig): number => r.srv.hits.get("/index.json") ?? 0;

test("checkNow sets checking, then the index and its time; a second call while one runs is a no-op", async () => {
  await withRig(async (r) => {
    let calls = 0;
    const seen: boolean[] = [];
    subscribe(() => (calls++, seen.push(snapshot().s.checking)));
    const before = Date.now();
    const a = checkNow();
    const b = checkNow();
    expect(calls).toBe(1);
    expect(snapshot().s.checking).toBe(true);
    await Promise.all([a, b]);
    expect(seen).toEqual([true, false]);
    const s = snapshot().s;
    expect(s.index?.packs[0].id).toBe("tsfix");
    expect(s.at !== undefined && s.at >= before).toBe(true);
    expect([s.checking, s.offline, s.refusal]).toEqual([false, undefined, undefined]);
    expect(indexHits(r)).toBe(1);
  });
});

test("a refused fetch sets the refusal", async () => {
  await withRig(async (r) => {
    r.files.set("/index.json", 404);
    await checkNow();
    const s = snapshot().s;
    expect(s.checking).toBe(false);
    expect(s.index).toBe(undefined);
    expect(typeof s.refusal).toBe("string");
  });
});

test("an offline answer is the cache's, with the cache's saved time", async () => {
  await withRig(async (r) => {
    await checkNow();
    const old = 1_000_000_000_000;
    await tjs.utime(`${r.dir}/cache/.index/signed`, new Date(old), new Date(old));
    r.files.set("/index.json", 500);
    await checkNow();
    const s = snapshot().s;
    expect(s.index?.packs[0].id).toBe("tsfix");
    expect(s.at).toBe(old);
    expect(typeof s.offline).toBe("string");
    expect(s.refusal).toBe(undefined);
  });
});

test("loadCached answers the cache and its saved time with no request", async () => {
  await withRig(async (r) => {
    await checkNow();
    const old = 1_000_000_000_000;
    await tjs.utime(`${r.dir}/cache/.index/signed`, new Date(old), new Date(old));
    resetPackIndexForTest();
    const hits = indexHits(r);
    await loadCached();
    expect(snapshot().s.index?.packs[0].id).toBe("tsfix");
    expect(snapshot().s.at).toBe(old);
    expect(indexHits(r)).toBe(hits);
  });
});

test("loadCached with no cache changes nothing, and is a no-op while a check runs", async () => {
  await withRig(async () => {
    const v = snapshot().version;
    await loadCached();
    expect(snapshot().version).toBe(v);
    const c = checkNow();
    const during = snapshot().version;
    await loadCached();
    expect(snapshot().version).toBe(during);
    await c;
  });
});

test("a slow loadCached finishing after a checkNow does not overwrite it", async () => {
  await withRig(async (r) => {
    await checkNow();
    const old = 1_000_000_000_000;
    await tjs.utime(`${r.dir}/cache/.index/signed`, new Date(old), new Date(old));
    resetPackIndexForTest();
    const slow = loadCached();
    r.files.set("/index.json", 500); // the check answers offline from the cache, with its own state
    await checkNow();
    const after = snapshot();
    await slow;
    expect(snapshot()).toBe(after);
    expect(typeof snapshot().s.offline).toBe("string");
  });
});

test("install and update are refused with no index, and while a download runs", async () => {
  await withRig(async (r) => {
    expect(await install("tsfix")).toEqual({ refused: "check for packs first" });
    expect(await update("tsfix")).toEqual({ refused: "check for packs first" });
    await checkNow();
    const first = install("tsfix");
    expect(snapshot().s.download).toEqual({ id: "tsfix", version: "1.1.0", percent: 0 });
    expect(await install("tsfix")).toEqual({ refused: "a download is already running" });
    expect(await update("tsfix")).toEqual({ refused: "a download is already running" });
    await first;
    expect(r.installs.length).toBe(1);
  });
});

test("install moves percent once per whole percent, clears, answers downloadPack's and asks no index", async () => {
  await withRig(async (r) => {
    await checkNow();
    const hits = indexHits(r);
    const epoch = packListingEpoch();
    const percents: (number | undefined)[] = [];
    subscribe(() => percents.push(snapshot().s.download?.percent));
    const answer = await install("tsfix");
    expect(answer).toEqual({
      id: "tsfix",
      version: "1.1.0",
      dir: `${r.dir}/data/tsfix/1.1.0`,
      takesEffect: "restart",
    });
    expect(percents[0]).toBe(0);
    expect(percents[percents.length - 1]).toBe(undefined);
    const moves = percents.slice(1, -1) as number[];
    expect(moves.length > 0).toBe(true);
    for (let i = 0; i < moves.length; i++) expect(moves[i] > (i === 0 ? 0 : moves[i - 1])).toBe(true);
    expect(moves[moves.length - 1]).toBe(100);
    expect(snapshot().s.download).toBe(undefined);
    expect(indexHits(r)).toBe(hits);
    expect(r.installs).toEqual([{ id: "tsfix", version: "1.1.0" }]);
    expect(packListingEpoch() > epoch).toBe(true);
  });
});

test("a refused install clears the download and leaves the listing alone", async () => {
  await withRig(async (r) => {
    await checkNow();
    r.files.set("/a-1.1.0.rppack", 404);
    const epoch = packListingEpoch();
    const answer = await install("tsfix");
    expect("refused" in answer).toBe(true);
    expect(snapshot().s.download).toBe(undefined);
    expect(packListingEpoch()).toBe(epoch);
  });
});

test("update installs the version updatesFor names", async () => {
  await withRig(
    async (r) => {
      await checkNow();
      const answer = await update("tsfix");
      expect("refused" in answer).toBe(false);
      expect(r.installs).toEqual([{ id: "tsfix", version: "1.1.0" }]);
      expect(await update("nothing")).toEqual({ refused: "the index has no update for nothing" });
    },
    ["1.0.0"],
  );
});

test("update with the newest installed has nothing to install", async () => {
  await withRig(
    async (r) => {
      await checkNow();
      expect("refused" in (await update("tsfix"))).toBe(true);
      expect(r.installs).toEqual([]);
    },
    ["1.1.0"],
  );
});

test("launchCheck: off asks nothing, on checks once per context", async () => {
  await withRig(async (r) => {
    launchCheck({ packs: { checkUpdatesAtLaunch: false } });
    await checkNow().then(() => resetPackIndexForTest());
    const base = indexHits(r);
    launchCheck({ packs: { checkUpdatesAtLaunch: false } });
    expect(indexHits(r)).toBe(base);
    expect(snapshot().s.checking).toBe(false);

    resetPackIndexForTest();
    launchCheck({ packs: { checkUpdatesAtLaunch: true } });
    expect(snapshot().s.checking).toBe(true);
    while (snapshot().s.checking) await new Promise((res) => setTimeout(() => res(undefined), 5));
    expect(indexHits(r)).toBe(base + 1);
    launchCheck({ packs: { checkUpdatesAtLaunch: true } });
    expect(snapshot().s.checking).toBe(false);
    await new Promise((res) => setTimeout(() => res(undefined), 20));
    expect(indexHits(r)).toBe(base + 1);
  });
});

test("snapshot is a new object per change, version rises, and subscribe unsubscribes", async () => {
  await withRig(async () => {
    const a = snapshot();
    let calls = 0;
    const off = subscribe(() => calls++);
    await checkNow();
    const b = snapshot();
    expect(b === a).toBe(false);
    expect(b.version > a.version).toBe(true);
    expect(calls).toBe(2);
    off();
    await checkNow();
    expect(calls).toBe(2);
    expect(snapshot().version > b.version).toBe(true);
  });
});
