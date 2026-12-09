// downloadSet: a resolved set installed in order against one verified index (src/packs/index/downloadSet.ts).
import { test, expect } from "@retroplug/testing";
import { API_LEVEL } from "../../src/generated/apiLevel";
import { downloadSet } from "../../src/packs/index/downloadSet";
import { fetchIndex } from "../../src/packs/index/fetchIndex";
import { installPack, type InstallPackResult } from "../../src/packs/installPack";
import type { SetMember } from "../../src/packs/resolve/resolve";
import { indexOf, scratchDir, serveFiles, signedIndex, type ServedFile } from "./indexFixture";

const ARCHIVE = new Uint8Array(256).map((_, i) => (i * 5 + 1) & 255);
const hex = async (b: Uint8Array): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

const member = (id: string): SetMember => ({
  id,
  name: id,
  version: "1.0.0",
  license: "MIT",
  source: "https://x.test",
});
const MEMBERS = [member("console"), member("cart")];

async function withRig(
  body: (r: {
    location: string;
    key: string;
    hits: Map<string, number>;
  }) => Promise<void>,
  install: (id: string) => string,
): Promise<void> {
  const dir = await scratchDir("download-set");
  const files = new Map<string, ServedFile>();
  const srv = serveFiles(files);
  const sha = await hex(ARCHIVE);
  const entry = (id: string): object => ({
    id,
    name: id,
    description: "d",
    license: "MIT",
    source: "https://github.com/o/r",
    versions: [
      {
        version: "1.0.0",
        apiLevel: API_LEVEL,
        archives: { "linux-x64": { url: `${srv.base}/${id}.rppack`, sha256: sha, size: ARCHIVE.length } },
      },
    ],
  });
  const s = await signedIndex(indexOf([entry("console"), entry("cart")]));
  files.set("/index.json", s.bytes);
  files.set("/index.json.sig", enc(s.sig + "\n"));
  for (const id of ["console", "cart"]) files.set(`/${id}.rppack`, ARCHIVE);
  const g = globalThis as Record<string, unknown>;
  const savedHost = g.__rp_packHost;
  const savedInstall = g.__rp_packInstall;
  g.__rp_packHost = () => JSON.stringify({ platform: "linux-x64", data: `${dir}/data`, cache: `${dir}/cache` });
  g.__rp_packInstall = (_file: string, id?: string) => install(id ?? "");
  try {
    await body({ location: `${srv.base}/index.json`, key: s.key, hits: srv.hits });
  } finally {
    g.__rp_packHost = savedHost;
    g.__rp_packInstall = savedInstall;
    await srv.close();
  }
}

const restart = (id: string): string =>
  JSON.stringify({ id, version: "1.0.0", dir: `d/${id}`, takesEffect: "restart" });
const seam = (file: string, want: { id: string; version: string }): Promise<InstallPackResult> =>
  installPack(file, undefined, want);

test("downloadSet installs the members in order with one index fetch", async () => {
  await withRig(async (r) => {
    const f = await fetchIndex({ location: r.location, keys: [r.key] });
    if ("refused" in f) throw new Error(f.refused);
    const seen: string[] = [];
    const res = await downloadSet(MEMBERS, {
      index: f.index,
      install: seam,
      onMember: (m, i) => seen.push(`${i}:${m.id}`),
    });
    expect(res.refused).toBe(undefined);
    expect(res.installed.map((x) => ("refused" in x ? "?" : x.id))).toEqual(["console", "cart"]);
    expect(seen).toEqual(["0:console", "1:cart"]);
    expect(r.hits.get("/index.json")).toBe(1);
    const landed: string[] = [];
    await downloadSet(MEMBERS, {
      index: f.index,
      install: seam,
      onInstalled: (m, result, i) => landed.push(`${i}:${m.id}:${result.id}`),
    });
    expect(landed).toEqual(["0:console:console", "1:cart:cart"]);
  }, restart);
});

test("downloadSet stops at the first refusal", async () => {
  await withRig(
    async (r) => {
      const f = await fetchIndex({ location: r.location, keys: [r.key] });
      if ("refused" in f) throw new Error(f.refused);
      const res = await downloadSet(MEMBERS, { index: f.index, install: seam });
      expect(res).toEqual({ installed: [], refused: "no room" });
      expect(r.hits.get("/cart.rppack")).toBe(undefined);
    },
    () => JSON.stringify({ refused: "no room" }),
  );
});

test("downloadSet counts a load that was refused as a refusal", async () => {
  await withRig(
    async (r) => {
      const f = await fetchIndex({ location: r.location, keys: [r.key] });
      if ("refused" in f) throw new Error(f.refused);
      const res = await downloadSet(MEMBERS, { index: f.index, install: seam });
      expect(res.installed.map((x) => ("refused" in x ? "?" : x.id))).toEqual(["console"]);
      expect(res.refused).toBe("console 1.0.0 is installed, and did not load: x");
      expect(r.hits.get("/cart.rppack")).toBe(undefined);
    },
    (id) => JSON.stringify({ id, version: "1.0.0", dir: "d", takesEffect: "now", load: { refused: "x" } }),
  );
});

test("downloadSet stops at an aborted signal before a member", async () => {
  await withRig(async (r) => {
    const f = await fetchIndex({ location: r.location, keys: [r.key] });
    if ("refused" in f) throw new Error(f.refused);
    const abort = new AbortController();
    const res = await downloadSet(MEMBERS, {
      index: f.index,
      signal: abort.signal,
      install: async (file, want) => {
        const done = await seam(file, want);
        abort.abort();
        return done;
      },
    });
    expect(res.installed.length).toBe(1);
    expect(res.refused).toBe("cart 1.0.0's download was cancelled");
    expect(r.hits.get("/cart.rppack")).toBe(undefined);
  }, restart);
});
