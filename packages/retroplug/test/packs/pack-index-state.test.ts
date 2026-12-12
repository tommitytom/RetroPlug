// ui/app/packIndex.ts: the Available page's state (check, cached load, install, update, the launch check) against a
// local server, with __rp_packHost, __rp_packInstall and __rp_packState stubbed as download-pack.test.ts stubs them.
import { test, expect } from "@retroplug/testing";
import { API_LEVEL } from "../../src/generated/apiLevel";
import {
  checkNow,
  heldOrCached,
  install,
  installMembers,
  launchCheck,
  loadCached,
  resetPackIndexForTest,
  snapshot,
  subscribe,
  update,
  type PackIndexSnapshot,
} from "../../ui/app/packIndex";
import { packsSubmenu } from "../../ui/screens/menu/packsMenu";
import { offerExtensions } from "../../src/packs/resolve/offerExtensions";
import { forgetPackListing, packListingEpoch } from "../../ui/app/packActions";
import { indexOf, scratchDir, serveFiles, signedIndex, type FileServer, type ServedFile } from "./indexFixture";

declare const tjs: {
  env: Record<string, string | undefined>;
  utime(p: string, atime: Date, mtime: Date): Promise<void>;
};

declare function setTimeout(fn: () => void, ms: number): number;

const CHUNKS = 512;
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
    versions: [
      { ...ver("1.0.0"), romRules: [{ extensions: [".old"] }] },
      { ...ver("1.1.0"), romRules: [{ extensions: [".tsf", ".tsg"] }] },
    ],
  };
  // A pack that needs a newer API level than this RetroPlug: no version fits.
  const future = { ...entry, id: "future", versions: [{ ...ver("1.0.0"), apiLevel: API_LEVEL + 1, romRules: [{ extensions: [".nope"] }] }] };
  const s = await signedIndex(indexOf([entry, future]));
  files.set("/index.json", s.bytes);
  files.set("/index.json.sig", enc(s.sig + "\n"));
  // 512 chunks of 8 bytes: each is under 1% of the archive, so a percent per chunk would publish 512 times.
  const chunks = Array.from({ length: CHUNKS }, (_, i) => ARCHIVE.subarray(i * 8, (i + 1) * 8));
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

/** Run `body` with the pack host's cache pointing at an empty folder. */
async function withoutCache(r: Rig, body: () => Promise<void>): Promise<void> {
  const g = globalThis as Record<string, unknown>;
  const host = g.__rp_packHost;
  g.__rp_packHost = () => JSON.stringify({ platform: "linux-x64", data: `${r.dir}/data`, cache: `${r.dir}/none` });
  try {
    await body();
  } finally {
    g.__rp_packHost = host;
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

test("loadCached with no cache changes nothing", async () => {
  await withRig(async () => {
    const before = snapshot();
    await loadCached();
    expect(snapshot()).toBe(before);
  });
});

test("loadCached is a no-op while a check runs", async () => {
  await withRig(async (r) => {
    await checkNow();
    resetPackIndexForTest();
    const c = checkNow();
    const during = snapshot();
    await loadCached();
    expect(snapshot()).toBe(during);
    await c;
    expect(r.srv.hits.get("/index.json")).toBe(2);
  });
});

test("loadCached is a no-op when an index is held", async () => {
  await withRig(async (r) => {
    await checkNow();
    r.files.set("/index.json", 500);
    await checkNow(); // offline: the held index carries an offline reason
    const held = snapshot();
    await loadCached();
    expect(snapshot()).toBe(held);
    expect(typeof snapshot().s.offline).toBe("string");
  });
});

test("loadCached over a held refusal publishes the cache as offline with that reason", async () => {
  await withRig(async (r) => {
    await checkNow();
    const old = 1_000_000_000_000;
    await tjs.utime(`${r.dir}/cache/.index/signed`, new Date(old), new Date(old));
    resetPackIndexForTest();
    // A refusal held with no index: a failed check against an empty cache, then the cache is the real one again.
    r.files.set("/index.json", 500);
    await withoutCache(r, checkNow);
    expect(snapshot().s.index).toBe(undefined);
    expect(typeof snapshot().s.refusal).toBe("string");
    await loadCached();
    const s = snapshot().s;
    expect(s.index?.packs[0].id).toBe("tsfix");
    expect(s.at).toBe(old);
    expect(typeof s.offline).toBe("string");
    expect(s.refusal).toBe(undefined);
  });
});

test("the Packs row's onOpen loads the cached index without a request", async () => {
  await withRig(async (r) => {
    await checkNow();
    resetPackIndexForTest();
    const hits = indexHits(r);
    const row = packsSubmenu({
      development: [],
      browse: async () => null,
      notify: () => {},
      userConfig: {
        addDevelopmentPack: () => "written",
        removeDevelopmentPack: () => "written",
        setCheckPackUpdatesAtLaunch: () => true,
      },
      checkAtLaunch: false,
      index: { state: "", available: [], updates: new Map(), busy: false },
    });
    expect(snapshot().s.index).toBe(undefined);
    row.onOpen!();
    while (snapshot().s.index === undefined) await new Promise((res) => setTimeout(() => res(undefined), 5));
    expect(snapshot().s.index?.packs[0].id).toBe("tsfix");
    expect(indexHits(r)).toBe(hits);
  });
});

test("a slow loadCached finishing after a checkNow does not overwrite it", async () => {
  await withRig(async (r) => {
    await checkNow();
    const old = 1_000_000_000_000;
    await tjs.utime(`${r.dir}/cache/.index/signed`, new Date(old), new Date(old));
    resetPackIndexForTest();
    const published: PackIndexSnapshot[] = [];
    subscribe(() => published.push(snapshot()));
    const slow = loadCached();
    r.files.set("/index.json", 500); // the check answers offline from the cache, with its own state
    const v0 = snapshot().version;
    await checkNow();
    const after = snapshot();
    expect(after.version).toBe(v0 + 2);
    await slow;
    expect(snapshot()).toBe(after);
    expect(published.length).toBe(2);
    expect(published.some((p) => p.s.checking && p.s.index !== undefined)).toBe(false);
    expect(typeof snapshot().s.offline).toBe("string");
    expect(snapshot().s.at).toBe(old);
  });
});

test("a refusal drops a held index", async () => {
  await withRig(async (r) => {
    await checkNow();
    expect(snapshot().s.index !== undefined).toBe(true);
    // No cache to fall back on: the next check's failure is a refusal, and the index is no longer held.
    r.files.set("/index.json", 500);
    await withoutCache(r, checkNow);
    expect(snapshot().s.index).toBe(undefined);
    expect(snapshot().s.at).toBe(undefined);
    expect(typeof snapshot().s.refusal).toBe("string");
    expect(await install("tsfix")).toEqual({ refused: "check for packs first" });
  });
});

test("install and update are refused with no index, and while a download runs", async () => {
  await withRig(async (r) => {
    expect(await install("tsfix")).toEqual({ refused: "check for packs first" });
    expect(await update("tsfix")).toEqual({ refused: "check for packs first" });
    await checkNow();
    const first = install("tsfix");
    expect(snapshot().s.download).toEqual({
      ids: ["tsfix"],
      id: "tsfix",
      name: "TS fixture",
      version: "1.1.0",
      percent: 0,
      member: 1,
      of: 1,
    });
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
    expect(moves.length > 0 && moves.length <= 100 && moves.length < CHUNKS).toBe(true);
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

test("install and update refuse before a download state when the entry or a fitting version is missing", async () => {
  await withRig(
    async (r) => {
      await checkNow();
      const seen: boolean[] = [];
      subscribe(() => seen.push(snapshot().s.download !== undefined));
      const before = snapshot();
      expect(await install("nope")).toEqual({ refused: "the index has no pack named nope" });
      expect(await update("nope")).toEqual({ refused: "the index has no update for nope" });
      const future = await install("future");
      expect("refused" in future && future.refused.startsWith("future has no version for API level")).toBe(true);
      expect(seen).toEqual([]);
      expect(snapshot()).toBe(before);
      expect(r.installs).toEqual([]);
    },
    ["1.0.0"],
  );
});

const member = (id: string, version: string, name = id) => ({ id, name, version, license: "MIT", source: "s" });

test("installMembers refuses with no index and while a download runs", async () => {
  await withRig(async (r) => {
    expect(await installMembers([member("tsfix", "1.1.0")])).toEqual({ refused: "check for packs first" });
    await checkNow();
    const first = install("tsfix");
    expect(await installMembers([member("tsfix", "1.1.0")])).toEqual({ refused: "a download is already running" });
    await first;
    expect(r.installs.length).toBe(1);
  });
});

test("installMembers publishes each member in turn, clears, and answers downloadSet's", async () => {
  await withRig(async (r) => {
    await checkNow();
    const epoch = packListingEpoch();
    const seen: string[] = [];
    subscribe(() => {
      const d = snapshot().s.download;
      if (d === undefined) return seen.push("none");
      expect(d.ids).toEqual(["tsfix", "tsfix"]);
      seen.push(`${d.member}/${d.of} ${d.name}`);
    });
    const answer = await installMembers([member("tsfix", "1.0.0", "First"), member("tsfix", "1.1.0", "Second")]);
    expect("refused" in answer).toBe(false);
    expect("installed" in answer && answer.installed.length).toBe(2);
    expect(seen[0]).toBe("1/2 First");
    expect(seen.includes("2/2 Second")).toBe(true);
    expect(seen.indexOf("2/2 Second") > seen.lastIndexOf("1/2 First")).toBe(true);
    expect(seen[seen.length - 1]).toBe("none");
    expect(snapshot().s.download).toBe(undefined);
    expect(r.installs).toEqual([
      { id: "tsfix", version: "1.0.0" },
      { id: "tsfix", version: "1.1.0" },
    ]);
    expect(packListingEpoch()).toBe(epoch + 2);
  });
});

test("install and update refuse while installMembers runs", async () => {
  await withRig(async () => {
    await checkNow();
    const run = installMembers([member("tsfix", "1.1.0")]);
    expect(await install("tsfix")).toEqual({ refused: "a download is already running" });
    expect(await update("tsfix")).toEqual({ refused: "a download is already running" });
    await run;
  });
});

test("checkNow during a check returns that check's promise", async () => {
  await withRig(async (r) => {
    const a = checkNow();
    const b = checkNow();
    expect(a).toBe(b);
    await a;
    expect(indexHits(r)).toBe(1);
    // A third call after the first settled starts a new check. It is awaited here: left in flight, it could settle
    // after the next case's reset and hand that case a held index it never fetched.
    const c = checkNow();
    expect(c === a).toBe(false);
    await c;
  });
});

test("heldOrCached answers the held index, waits for a check, else reads the cache and never the network", async () => {
  await withRig(async (r) => {
    expect(await heldOrCached()).toBe(undefined);
    expect(indexHits(r)).toBe(0);
    const pending = checkNow();
    const waited = heldOrCached();
    await pending;
    expect((await waited)?.packs[0].id).toBe("tsfix");
    expect(await heldOrCached()).toBe(snapshot().s.index);
    expect(indexHits(r)).toBe(1);
    // A fresh context reads the cache the check wrote.
    resetPackIndexForTest();
    expect((await heldOrCached())?.packs[0].id).toBe("tsfix");
    expect(indexHits(r)).toBe(1);
  });
});

test("heldOrCached waits for a check that starts during its cache read", async () => {
  await withRig(async () => {
    await checkNow(); // writes the cache
    resetPackIndexForTest();
    const w = heldOrCached();
    const c = checkNow();
    await c;
    expect((await w)?.packs[0].id).toBe("tsfix");
  });
});

test("launchCheck: off asks nothing, and its first call is the context's only one", async () => {
  await withRig(async (r) => {
    launchCheck({ packs: { checkUpdatesAtLaunch: false } });
    launchCheck({ packs: { checkUpdatesAtLaunch: true } }); // the setting was off at launch: no check later
    expect(snapshot().s.checking).toBe(false);
    await new Promise((res) => setTimeout(() => res(undefined), 20));
    expect(indexHits(r)).toBe(0);
  });
});

test("launchCheck: on runs one check, and a second call in the context does nothing", async () => {
  await withRig(async (r) => {
    launchCheck({ packs: { checkUpdatesAtLaunch: true } });
    expect(snapshot().s.checking).toBe(true);
    while (snapshot().s.checking) await new Promise((res) => setTimeout(() => res(undefined), 5));
    expect(indexHits(r)).toBe(1);
    launchCheck({ packs: { checkUpdatesAtLaunch: true } });
    expect(snapshot().s.checking).toBe(false);
    await new Promise((res) => setTimeout(() => res(undefined), 20));
    expect(indexHits(r)).toBe(1);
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

test("publish sets the open dialogs' extensions from the chosen versions, and reset clears them", async () => {
  await withRig(async () => {
    expect(offerExtensions()).toEqual([]);
    await checkNow();
    // 1.1.0 is the version this host installs (not 1.0.0), and the pack with no fitting version adds nothing.
    expect(offerExtensions()).toEqual([".tsf", ".tsg"]);
    resetPackIndexForTest();
    expect(offerExtensions()).toEqual([]);
  });
});
