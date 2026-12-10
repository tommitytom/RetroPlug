// The tests that ride a cart (BlipToaster, smsggdj, risa) are DATA: packages/retroplug/scripts/cart-tests.json lists
// them per cart and tier, and lists the few files that may spell a cart id as data under `mentions`. There is no
// `pending` list: every shell test is off the carts, and a test that rides one without being listed fails below. This
// test holds the list to the tree, so a cart's tests are removed (milestones 6b to 6d) by reading one list, and a test
// that starts to ride a cart cannot do so unnoticed.
//
// "Rides" is test/source-literals/cart-scan.mjs's definition (its header has it): a cart package import, a cart helper
// import, a ROM or source name, or a cart's role kind or node type spelled as a string. The scan is Node's, so this
// test spawns it, as no-cart-literals.test.ts spawns its own. It is a scan, not a compiler pass, because these trees
// are not judged by the boundary check.
import { test, expect } from "@retroplug/testing";

interface ByteStream {
  getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> };
}
declare const tjs: {
  env: Record<string, string | undefined>;
  makeDir(path: string, opts: { recursive: boolean }): Promise<void>;
  writeFile(path: string, data: string): Promise<void>;
  remove(path: string, opts: { recursive: boolean }): Promise<void>;
  spawn(
    args: string[],
    opts: { stdout: "pipe"; stderr: "pipe" },
  ): {
    stdout: ByteStream | null;
    stderr: ByteStream | null;
    wait(): Promise<{ exit_status: number; term_signal: string | null }>;
  };
};

const TIERS = ["ts", "native", "ui", "cli", "helpers"] as const;
type Tier = (typeof TIERS)[number];
type TierLists = Record<Tier, string[]>;

interface CartTests {
  carts: Record<string, TierLists>;
  mentions: string[];
}

interface Scan {
  riding: Record<string, string[]>;
  data: CartTests;
  missing: string[];
  orphans: string[];
}

async function text(stream: ByteStream | null): Promise<string> {
  if (!stream) return "";
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  let total = 0;
  for (const c of chunks) total += c.length;
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  return new TextDecoder().decode(all);
}

async function scan(extra: string[] = []): Promise<Scan> {
  const args = [tjs.env.RP_NODE || "node", "test/source-literals/cart-scan.mjs", ...extra];
  const child = tjs.spawn(args, { stdout: "pipe", stderr: "pipe" });
  const [out, err, status] = await Promise.all([text(child.stdout), text(child.stderr), child.wait()]);
  if (status.term_signal || status.exit_status !== 0) throw new Error(`the cart scan failed: ${err || out}`);
  return JSON.parse(out) as Scan;
}

const scanned = scan();

/** The cart ids a file's direct reasons name (`cart:<id>`): an import of a cart package or a cart literal. A helper
 *  import names none, since a helper may serve every cart. */
function directCarts(reasons: string[]): string[] {
  return reasons.filter((reason) => reason.startsWith("cart:")).map((reason) => reason.slice("cart:".length));
}

function listedIn(data: CartTests): Set<string> {
  const listed = new Set<string>();
  for (const cart of Object.values(data.carts)) {
    for (const tier of TIERS) for (const path of cart[tier]) listed.add(path);
  }
  for (const path of data.mentions) listed.add(path);
  return listed;
}

test("every file that rides a cart is listed, with the reasons it rides", async () => {
  const { riding, data } = await scanned;
  const listed = listedIn(data);
  const unlisted = Object.entries(riding)
    .filter(([path]) => !listed.has(path))
    .map(([path, reasons]) => `${path}: ${reasons.filter((reason) => !reason.startsWith("cart:")).join(", ")}`);
  expect(unlisted).toEqual([]);
});

test("every listed path exists", async () => {
  const { missing } = await scanned;
  expect(missing).toEqual([]);
});

test("every listed cart's package is in the tree", async () => {
  const { orphans } = await scanned;
  expect(orphans).toEqual([]);
});

test("no path is in two of mentions and the carts' lists, or twice in one cart, and `pending` is gone", async () => {
  const { data } = await scanned;
  expect(Object.keys(data).sort()).toEqual(["carts", "mentions"]);
  const where = new Map<string, string[]>();
  const note = (path: string, place: string) => where.set(path, [...(where.get(path) ?? []), place]);
  for (const [id, cart] of Object.entries(data.carts)) {
    const own = new Set<string>();
    for (const tier of TIERS) {
      for (const path of cart[tier]) {
        expect(own.has(path), `${path} is in two of ${id}'s lists`).toBe(false);
        own.add(path);
      }
    }
    for (const path of own) note(path, `carts.${id}`);
  }
  for (const path of new Set(data.mentions)) note(path, "mentions");
  const clashes = [...where.entries()]
    .filter(([, places]) => places.some((place) => place === "mentions") && places.length > 1)
    .map(([path, places]) => `${path}: ${places.join(", ")}`);
  expect(clashes).toEqual([]);
});

test("a cart file is listed under every cart its direct reasons name", async () => {
  const { riding, data } = await scanned;
  const short: string[] = [];
  for (const cart of Object.values(data.carts)) {
    for (const tier of TIERS) {
      for (const path of cart[tier]) {
        for (const id of directCarts(riding[path] ?? [])) {
          if (!data.carts[id]?.[tier].includes(path)) {
            short.push(`${path} names ${id} but is not in carts.${id}.${tier}`);
          }
        }
      }
    }
  }
  expect([...new Set(short)]).toEqual([]);
});

test("a mentions file imports no cart and no cart helper", async () => {
  const { riding, data } = await scanned;
  const importing = data.mentions
    .filter((path) =>
      (riding[path] ?? []).some((reason) => reason.startsWith("import:") || reason.startsWith("helper:")),
    )
    .sort();
  expect(importing).toEqual([]);
});

// The scan's own guard: a probe tree (--root, with an empty --data) holding one file per shape the scan must catch
// and one that only mentions them in comments, so a rule that stops matching fails here rather than letting a cart
// test go unlisted. The two shapes the first scan missed, a bare pack id and BlipToaster's symbols file, are among
// them. This file spells those names as data, so it is listed under `mentions`.
test("the scan catches a cart's pack id, its ROM and symbols names and its kinds, and not a comment", async () => {
  const cache = tjs.env.RETROPLUG_PACKS_CACHE_DIR;
  if (!cache) throw new Error("the probe needs RETROPLUG_PACKS_CACHE_DIR (the test runner sets it)");
  const root = `${cache.replace(/[\\/][^\\/]*$/, "")}/cart-scan-probe-${crypto.randomUUID()}`;
  const dir = `${root}/packages/retroplug/test/probe`;
  try {
    await tjs.makeDir(dir, { recursive: true });
    const files: Record<string, string> = {
      "pack-id.test.ts": 'const pack = "smsggdj";\n',
      "symbols.test.ts": "const dbg = `${dir}/bliptoaster.dbg`;\n",
      "rom.test.ts": 'const rom = "/roms/bliptoaster.nes";\n',
      "kind.test.ts": 'const kind = "sms-sync";\n',
      "comment.test.ts": '// "smsggdj", "bliptoaster.dbg" and "risa-sync" in a comment\nconst ok = 1;\n',
    };
    for (const [name, body] of Object.entries(files)) await tjs.writeFile(`${dir}/${name}`, body);
    await tjs.writeFile(`${root}/cart-tests.json`, '{"carts":{},"mentions":[]}\n');
    const { riding } = await scan(["--root", root, "--data", `${root}/cart-tests.json`]);
    const at = (name: string) => riding[`packages/retroplug/test/probe/${name}`] ?? [];
    expect(at("pack-id.test.ts")).toEqual(["literal:smsggdj", "cart:smsggdj"]);
    expect(at("symbols.test.ts")).toEqual(["literal:/bliptoaster.dbg", "cart:bliptoaster"]);
    expect(at("rom.test.ts")).toEqual(["literal:/roms/bliptoaster.nes", "cart:bliptoaster"]);
    expect(at("kind.test.ts")).toEqual(["literal:sms-sync", "cart:smsggdj"]);
    expect(at("comment.test.ts")).toEqual([]);
  } finally {
    await tjs.remove(root, { recursive: true });
  }
});
