// The two core-config "system" roles, for the tests that want a registry holding just those: @retroplug/sameboy's and
// the fixture console's (packages/native/test/packs/console-fixture), each its package's own app contribution. A test
// that is about one role's config, or about the graph that config feeds, registers the roles here rather than the
// whole app's registry, so a feature role's schema cannot leak into what it asserts. A test whose systems are fixture
// ROMs also imports ../_trackfix, which commits the console they classify as.
import type { RoleRegistry } from "@retroplug/core/systemRoles";
import { SAMEBOY_ROLE } from "@retroplug/sameboy";
import { CONSOLEFIX_ROLE } from "../../native/test/packs/console-fixture/ts/app";

/** Register SameBoy's and the fixture console's system roles. */
export function registerCoreRoles(registry: RoleRegistry): void {
  registry.registerRole(SAMEBOY_ROLE);
  registry.registerRole(CONSOLEFIX_ROLE);
}
