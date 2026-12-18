// The core-config "system" roles, for the tests that want a registry holding just those: @retroplug/sameboy's, the
// fixture console's (packages/native/test/packs/console-fixture) and, until graph/build-graph.test.ts and
// graph/build-graph-role-goldens.test.ts stop parsing its configs, @retroplug/mesen's. Each is its package's own app
// contribution. A test that is about one role's config, or about the graph that config feeds, registers the roles
// here rather than the whole app's registry, so a feature role's schema cannot leak into what it asserts. A test whose
// systems are fixture ROMs also imports ../_trackfix, which commits the console they classify as.
import type { RoleRegistry } from "@retroplug/core/systemRoles";
import { SAMEBOY_ROLE } from "@retroplug/sameboy";
import { MESEN_ROLE } from "@retroplug/mesen";
import { CONSOLEFIX_ROLE } from "../../native/test/packs/console-fixture/ts/app";

/** Register SameBoy's, the fixture console's and Mesen's system roles. */
export function registerCoreRoles(registry: RoleRegistry): void {
  registry.registerRole(SAMEBOY_ROLE);
  registry.registerRole(CONSOLEFIX_ROLE);
  registry.registerRole(MESEN_ROLE);
}
