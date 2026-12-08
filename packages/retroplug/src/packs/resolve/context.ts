// The resolver's view of this process: its pack platform, the platforms registered now and the installed packs.
import { registeredPlatforms } from "../../consoles";
import { installedVersions } from "../index/chooseVersion";
import { packHostInfo } from "../index/packHostInfo";
import { packListing } from "../packListing";
import type { ResolveContext } from "./resolve";

export function resolveContext(): ResolveContext {
  return {
    platform: packHostInfo()?.platform ?? "",
    loadedPlatforms: new Set(registeredPlatforms().map((p) => p.id)),
    // A refused pack (say, for its API level) is on disk but provides nothing: leave it out so its platforms are not
    // taken as provided and a set can bring a fitting version in.
    installed: installedVersions(packListing().rows.filter((r) => r.status !== "refused")),
  };
}
