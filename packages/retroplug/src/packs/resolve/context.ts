// The resolver's view of this process: its pack platform, the platforms registered now and the installed packs.
import { registeredPlatforms } from "../../consoles";
import { installedVersions } from "../index/chooseVersion";
import { packHostInfo } from "../index/packHostInfo";
import { packListing } from "../packListing";
import type { ResolveContext } from "./resolve";

export function resolveContext(): ResolveContext {
  const rows = packListing().rows;
  return {
    platform: packHostInfo()?.platform ?? "",
    loadedPlatforms: new Set(registeredPlatforms().map((p) => p.id)),
    // A refused pack (any kind of refusal) is on disk but provides nothing, so its platforms are not taken as provided.
    installed: installedVersions(rows.filter((r) => r.status !== "refused")),
    refused: installedVersions(rows.filter((r) => r.status === "refused")),
  };
}
