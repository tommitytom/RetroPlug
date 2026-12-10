// BlipToaster's contribution to the app: the two roles its ROM provider attaches, the provider itself and its
// asset-only tracker integration. BlipToaster is an NES MIDI synth rather than a tracker, so it has no song battery:
// the roles are a marker (which build of the cart, for the parameter map) and the cart's ROM overrides, and the
// integration carries assets alone. The app also registers its kit format.
import { definePackage } from "@retroplug/core/definePackage";
import { BLIPTOASTER_ROLE } from "./bliptoasterRole";
import { BLIPTOASTER_ASSETS_ROLE } from "./bliptoasterAssetsRole";
import { BLIPTOASTER_ROM_PROVIDER } from "./romProvider";
import { blipToasterIntegration } from "./bliptoasterIntegration";
import { BLIPTOASTER_KIT_FORMAT } from "./kitFormat";
// The keys the owner packages add to the contract (their modules augment PackageContributions): type-only, so nothing
// loads at run time.
import type {} from "@retroplug/tracker/packageContributions";
import type {} from "@retroplug/dsp/packageContributions";

export default definePackage({
  // The marker role first, then the asset role: the provider attaches them in that order, and the app's role list
  // registers every kind where buildAppRegistry always did.
  roles: [BLIPTOASTER_ROLE, BLIPTOASTER_ASSETS_ROLE],
  // The provider attaches both roles by the ROM's baked marker, in the order the registry offers it.
  romProviders: [BLIPTOASTER_ROM_PROVIDER],
  // The Songs and Assets menus' consoles, in the order they are searched (a system's first match wins).
  trackerIntegrations: [blipToasterIntegration],
  // The kit bank format its tool and a patch that builds a kit compile through.
  kitFormats: [BLIPTOASTER_KIT_FORMAT],
});
