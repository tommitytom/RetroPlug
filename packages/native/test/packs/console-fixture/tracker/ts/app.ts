// A TEST FIXTURE: trackfix's app half, the fixture tracker cart on the fixture console. It is a TS-only pack that
// requires the "fixture" platform (so it loads live only once consolefix has), and it exists to give the shell's
// tracker features a vehicle that needs no real cart: its three roles, the ROM provider that attaches them and its
// tracker integration (Songs with a working song in work RAM, Patches, render hooks) and a kit bank format (tracker's
// NES DMC bank under trackfix's id, as a NES cart registers it, so the shell's kit dispatch has a pack-registered
// format). It copies the shape of smsggdj's app half.
import { definePackage } from "@retroplug/core/definePackage";
import { TRACKFIX_ASSETS_ROLE, TRACKFIX_ROLE, TRACKFIX_ROM_PROVIDER, TRACKFIX_SYNC_ROLE } from "./roles";
import { trackfixIntegration } from "./integration";
import { nesDmcKitFormat } from "@retroplug/tracker/nes/dmcKitFormat";
// The key the tracker package adds to the contract (its module augments PackageContributions): type-only.
import type {} from "@retroplug/tracker/packageContributions";
// The key the dsp package adds to the contract (its module augments PackageContributions): type-only.
import type {} from "@retroplug/dsp/packageContributions";

export default definePackage({
  roles: [TRACKFIX_ROLE, TRACKFIX_ASSETS_ROLE, TRACKFIX_SYNC_ROLE],
  romProviders: [TRACKFIX_ROM_PROVIDER],
  trackerIntegrations: [trackfixIntegration],
  kitFormats: [nesDmcKitFormat("trackfix")],
});
