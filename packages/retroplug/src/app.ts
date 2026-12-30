// The shell's own app contribution, its package.json's retroplug.app, which the generated module
// (src/generated/packages.ts) seeds into the live registries with every package's. Every list is empty: each console
// and cart that contributes one has its own package (its app module), and what is in this tree is the stores,
// the graph and the UI. The controller session node (rp.launchpad.session) is the launchpad pack's `protocol` member
// (label 20) and the MI.MAP app is the lsdj-launchpad bridge's `controllerApps` contribution, which is why no list here
// names either.
//
// The module stays because the generated registry reads it, and because an empty list is a statement: a role added
// here would be a role no package owns, which the boundary work exists to prevent.
import { definePackage } from "@retroplug/core/definePackage";
// The keys the owner packages add to the contract (their modules augment PackageContributions): type-only, so nothing
// loads at run time.
import type {} from "@retroplug/tracker/packageContributions";
import type {} from "@retroplug/dsp/packageContributions";

export default definePackage({
  roles: [],
  romProviders: [],
  trackerIntegrations: [],
  kitFormats: [],
});
