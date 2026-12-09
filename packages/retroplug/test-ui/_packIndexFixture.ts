// A signed pack index over the staged tsfix archives, served on loopback, for the Settings > Packs tests that fetch
// one. Every wait on real work goes through settle() (a bare await can run the runner's loop budget out); the
// archives are read with the synchronous real backend.
import { ui, settle, navTo, Key } from "ui-harness";
import { createRealBackend } from "../src/realBackend";
import { signedIndex, indexOf, serveFiles, type FileServer, type ServedFile } from "../test/packs/indexFixture";

declare const tjs: { env: Record<string, string | undefined> };

export interface ServedIndex {
  readonly server: FileServer;
  close(): Promise<void>;
}

const hex = (b: ArrayBuffer): string => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

interface StagedManifest {
  apiLevel: number;
  name?: string;
  provides?: { platforms?: string[] };
  requires?: { platforms?: string[]; packs?: string[] };
  romRules?: unknown[];
  roms?: { name: string; license: string }[];
}

/** The manifest the runner staged for `id` at `version` (run-ui-tests.mjs, PACK_FILES): the generated API level
 *  module is not importable in a product's UI bundle, and an index version must carry the level the pack's own
 *  manifest states for the install to accept it. */
function stagedManifest(be: ReturnType<typeof createRealBackend>, id: string, version: string): StagedManifest {
  const bytes = be.readFile(`${be.configDir()}/stage/${id}/${version}/pack.json`);
  if (!bytes) throw new Error(`the runner staged no ${id} ${version} manifest`);
  return JSON.parse(new TextDecoder().decode(bytes)) as StagedManifest;
}

/** Serve a signed index over `<id>-<version>.rppack` for each entry (archives under ui.romDir()), listed under the
 *  entry's `name` or the manifest's, each version carrying its staged manifest's API level, platforms, requires and
 *  ROM rules, and point the host's index location and trusted key at it. */
export async function serveIndex(
  entries: readonly { id: string; version: string; name?: string }[],
): Promise<ServedIndex> {
  const be = createRealBackend();
  const host = (globalThis as Record<string, unknown>).__rp_packHost as () => string;
  const platform = (JSON.parse(host()) as { platform: string }).platform;
  const files = new Map<string, ServedFile>();
  const server = serveFiles(files);
  const byId = new Map<string, { name: string; versions: unknown[] }>();
  for (const { id, version, name: indexName } of entries) {
    const manifest = stagedManifest(be, id, version);
    const name = `${id}-${version}.rppack`;
    const bytes = be.readFile(`${ui.romDir()}/${name}`);
    if (!bytes) throw new Error(`no staged archive ${name}`);
    const sha256 = hex(await settle(crypto.subtle.digest("SHA-256", bytes)));
    files.set(`/${name}`, bytes);
    const pack = byId.get(id) ?? { name: indexName ?? manifest.name ?? id, versions: [] };
    byId.set(id, pack);
    pack.versions.push({
      version,
      apiLevel: manifest.apiLevel,
      provides: { platforms: manifest.provides?.platforms ?? [] },
      requires: { platforms: manifest.requires?.platforms ?? [], packs: manifest.requires?.packs ?? [] },
      romRules: manifest.romRules ?? [],
      ...(manifest.roms ? { roms: manifest.roms.map((r) => ({ name: r.name, license: r.license })) } : {}),
      archives: { [platform]: { url: `${server.base}/${name}`, sha256, size: bytes.length } },
    });
  }
  const signed = await settle(
    signedIndex(
      indexOf(
        [...byId].map(([id, p]) => ({
          id,
          name: p.name,
          description: `The ${p.name} fixture pack`,
          license: "MIT",
          source: `https://example.org/${id}`,
          versions: p.versions,
        })),
      ),
    ),
  );
  files.set("/index.json", signed.bytes);
  files.set("/index.json.sig", new TextEncoder().encode(signed.sig + "\n"));
  tjs.env.RETROPLUG_PACK_INDEX = `${server.base}/index.json`;
  tjs.env.RETROPLUG_PACK_INDEX_KEY = signed.key;
  return { server, close: () => server.close() };
}

/** The tsfix pack's index: one entry per version, listed under its id. */
export function serveTsfixIndex(versions: readonly string[]): Promise<ServedIndex> {
  return serveIndex(versions.map((version) => ({ id: "tsfix", version, name: "tsfix" })));
}

/** Pump until `done()` holds (real work the menu started), or throw. */
export async function pumpUntil(done: () => boolean, what: string, ms = 20000): Promise<void> {
  const until = Date.now() + ms;
  while (!done() && Date.now() < until) {
    ui.pump(1);
    await Promise.resolve();
  }
  if (!done()) throw new Error(`timed out waiting for ${what}`);
}

/** Settings > Packs > Available > Check Now on the start menu, then back out to its top: the app holds the index, as
 *  it would after a user looked. (The app and the test bundle each keep their own pack index, so the check runs in the
 *  app.) */
export async function checkIndexInApp(): Promise<void> {
  const open = (row: string): void => {
    if (!navTo(row)) throw new Error(`no row ${row}`);
    ui.tapKey(Key.Enter);
    ui.pump(8);
  };
  open("Settings");
  open("Packs");
  open("Available");
  open("Check Now");
  await pumpUntil(() => ui.findByText("Index: checked less than a minute ago") != null, "the index check");
  for (let i = 0; i < 3; i++) {
    ui.tapKey(Key.Esc);
    ui.pump(8);
  }
}
