// The fixture console's cart pack: a TS-only pack that requires the "fixture" platform, so it loads live only once
// consolefix has. Its one role is a feature with no settings, handed to no ROM.
import { definePackage } from "@retroplug/core/definePackage";

export default definePackage({
  roles: [{ kind: "consolefix-cart", category: "feature", schema: { parse: () => ({}) } }],
});
