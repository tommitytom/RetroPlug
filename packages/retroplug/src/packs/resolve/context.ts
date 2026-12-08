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
    installed: installedVersions(packListing().rows),
  };
}
