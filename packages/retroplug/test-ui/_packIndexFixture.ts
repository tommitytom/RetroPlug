// A signed pack index over the staged tsfix archives, served on loopback, for the Settings > Packs tests that fetch
// one. Every wait on real work goes through settle() (a bare await can run the runner's loop budget out); the
// archives are read with the synchronous real backend.
import { ui, settle } from "ui-harness";
import { createRealBackend } from "../src/realBackend";
import { signedIndex, indexOf, serveFiles, type FileServer, type ServedFile } from "../test/packs/indexFixture";

declare const tjs: { env: Record<string, string | undefined> };

export interface ServedIndex {
  readonly server: FileServer;
  close(): Promise<void>;
}

/** The API level the staged fixture was built at: the generated module is not importable in a product's UI bundle, and
 *  an index version must carry the level the pack's own manifest states for the install to accept it. */
function stagedApiLevel(be: ReturnType<typeof createRealBackend>, version: string): number {
  const bytes = be.readFile(`${be.configDir()}/stage/tsfix/${version}/pack.json`);
  if (!bytes) throw new Error("the runner staged no tsfix manifest");
  return (JSON.parse(new TextDecoder().decode(bytes)) as { apiLevel: number }).apiLevel;
}

const hex = (b: ArrayBuffer): string => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** Serve a signed index over `tsfix-<version>.rppack` for each version (archives under ui.romDir()) and point the
 *  host's index location and trusted key at it. */
export async function serveTsfixIndex(versions: readonly string[]): Promise<ServedIndex> {
  const be = createRealBackend();
  const host = (globalThis as Record<string, unknown>).__rp_packHost as () => string;
  const platform = (JSON.parse(host()) as { platform: string }).platform;
  const apiLevel = stagedApiLevel(be, versions[0]);
  const files = new Map<string, ServedFile>();
  const server = serveFiles(files);
  const entries = [];
  for (const version of versions) {
    const name = `tsfix-${version}.rppack`;
    const bytes = be.readFile(`${ui.romDir()}/${name}`);
    if (!bytes) throw new Error(`no staged archive ${name}`);
    const sha256 = hex(await settle(crypto.subtle.digest("SHA-256", bytes)));
    files.set(`/${name}`, bytes);
    entries.push({
      version,
      apiLevel,
      archives: { [platform]: { url: `${server.base}/${name}`, sha256, size: bytes.length } },
    });
  }
  const signed = await settle(
    signedIndex(
      indexOf([
        {
          id: "tsfix",
          name: "tsfix",
          description: "The TS fixture pack",
          license: "MIT",
          source: "https://example.org/tsfix",
          versions: entries,
        },
      ]),
    ),
  );
  files.set("/index.json", signed.bytes);
  files.set("/index.json.sig", new TextEncoder().encode(signed.sig + "\n"));
  tjs.env.RETROPLUG_PACK_INDEX = `${server.base}/index.json`;
  tjs.env.RETROPLUG_PACK_INDEX_KEY = signed.key;
  return { server, close: () => server.close() };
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
