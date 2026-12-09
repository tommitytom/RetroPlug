// The tests that ride a cart (BlipToaster, smsggdj, risa) are DATA: packages/retroplug/scripts/cart-tests.json lists
// them per cart and tier, lists the shell files not yet rewritten off the carts under `pending`, and lists the few
// files that may spell a cart id as data under `mentions`. This test holds the list to the tree, so a cart's
// tests are removed (milestones 6b to 6d) by reading one list, and a test that starts to ride a cart cannot do so
// unnoticed.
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
  pending: TierLists;
  mentions: string[];
}

interface Scan {
  riding: Record<string, string[]>;
  data: CartTests;
  missing: string[];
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

async function scan(): Promise<Scan> {
  const args = [tjs.env.RP_NODE || "node", "test/source-literals/cart-scan.mjs"];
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
  for (const tier of TIERS) for (const path of data.pending[tier]) listed.add(path);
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

test("no path is in two of pending, mentions and the carts' lists, or twice in one cart", async () => {
  const { data } = await scanned;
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
  const pending = new Set<string>();
  for (const tier of TIERS) for (const path of data.pending[tier]) pending.add(path);
  for (const path of pending) note(path, "pending");
  for (const path of new Set(data.mentions)) note(path, "mentions");
  const clashes = [...where.entries()]
    .filter(([, places]) => places.some((place) => place === "pending" || place === "mentions") && places.length > 1)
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
