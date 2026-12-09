// The ROMs the loaded packs carry, as the menu reads them (docs/downloadable-packs-part6-design.md section 3). Cached
// on the identity of the pack listing, which moves with the packs' status and contributions, so a menu build reads no
// file twice and a ROM that appears after a live install shows at once.
import type { Backend } from "../../src/backend";
import { packRomGroups, type PackRomGroup } from "../../src/packs/roms/packRomList";
import { romsRoot } from "../../src/packs/roms/packRomCopy";
import { currentPackListing } from "./packActions";

export interface PackRomsView {
  /** The user's roms folder the copies go under ("" when the host has no user data folder). */
  readonly root: string;
  readonly groups: readonly PackRomGroup[];
}

let cache: { readonly key: unknown; readonly view: PackRomsView } | null = null;

export function currentPackRoms(files: Pick<Backend, "readFile" | "fileExists">): PackRomsView {
  const listing = currentPackListing();
  if (!cache || cache.key !== listing) {
    cache = { key: listing, view: { root: romsRoot(), groups: packRomGroups(listing.rows, files) } };
  }
  return cache.view;
}
