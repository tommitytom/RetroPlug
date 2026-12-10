// The routing of a cart's tests to the cart's in-tree pack: the one definition every runner shares (the native and UI
// runners, tools/run-cli-ts-tests.sh through its own call of this module, and the pure tier's test/_cartPacks.ts, which
// reads the same rule in TypeScript).
//
// scripts/cart-tests.json lists, per cart, the test files that ride it (the cart's package.json names it; its pack is
// built by retroplug_pack(<id> TS_HALVES) and staged under build/packs/<id>/<pack.json version>). A listed file gets
// the packs of exactly the carts that list it whose id its mode's product list does not hold: while a product still
// links a cart the set is empty and the routing is inert, and the commit that takes the cart out of the lists turns it
// on with no runner edit. The products' lists are the root package.json's `retroplug.products`.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const TIERS = ["ts", "native", "ui", "cli"];

let cached;
const load = () =>
  (cached ??= {
    carts: JSON.parse(readFileSync(join(REPO, "packages/retroplug/scripts/cart-tests.json"), "utf8")).carts,
    products: JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")).retroplug.products,
  });

/** The product list `name` names in the root package.json (an empty list for a name it does not hold). */
export const productList = (name) => load().products[name] ?? [];

/** The ids of the carts that list the repo-relative `relPath` and are absent from `list`, in cart-tests.json order. */
export function cartPacksFor(relPath, list) {
  const linked = new Set(list);
  const path = relPath.split("\\").join("/");
  return Object.entries(load().carts)
    .filter(([id, cart]) => !linked.has(id) && TIERS.some((tier) => (cart[tier] ?? []).includes(path)))
    .map(([id]) => id);
}

/** The folder a cart's pack is staged in: <buildRoot>/<id>/<version of packages/<id>/pack.json>. It refuses, naming the
 *  entry, a cart whose pack.json is gone: a cart that leaves the tree takes its cart-tests.json entry with it. */
export function cartPackDir(id, buildRoot) {
  const manifest = join(REPO, "packages", id, "pack.json");
  if (!existsSync(manifest)) {
    throw new Error(`cart-tests.json lists tests under carts.${id}, but packages/${id}/pack.json is gone: a cart ` +
      "that leaves the tree takes its entry with it");
  }
  return join(buildRoot, id, JSON.parse(readFileSync(manifest, "utf8")).version);
}

/** The slug-to-ids map of a tier's files ("native" or "ui"), for the cart ids absent from `list`. A slug is the
 *  path under test-<tier>/ with the .test.ts suffix stripped. */
export function cartSlugs(tier, list) {
  const out = new Map();
  for (const [id, cart] of Object.entries(load().carts)) {
    if (new Set(list).has(id)) continue;
    for (const path of cart[tier] ?? []) {
      const slug = path.replace(/^.*\/test-(native|ui)\//, "").replace(/\.test\.tsx?$/, "");
      out.set(slug, [...(out.get(slug) ?? []), id]);
    }
  }
  return out;
}

/** `cartSlugs`' ids for one slug, as a list. */
export const cartIdsForSlug = (tier, slug, list) => cartSlugs(tier, list).get(slug) ?? [];

// Run as a script, it is the shell tier's lookup: `node cartTests.mjs <product> <buildRoot> <id>...` prints, joined by
// the host's path separator, the staged folders of the ids the product does not link.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [product, buildRoot, ...ids] = process.argv.slice(2);
  const linked = new Set(productList(product));
  const sep = process.platform === "win32" ? ";" : ":";
  const dirs = ids.filter((id) => !linked.has(id) && existsSync(join(REPO, "packages", id, "pack.json")));
  process.stdout.write(dirs.map((id) => cartPackDir(id, buildRoot)).join(sep));
}
