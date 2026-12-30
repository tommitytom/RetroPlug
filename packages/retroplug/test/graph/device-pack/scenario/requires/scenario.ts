// A scenario importing a package its manifest names in retroplug.requires, which declares it as `dependencies` does.
import { greet } from "./ts/core";
import { PRO_MK3 } from "@retroplug/launchpad";

console.log(greet() + " " + PRO_MK3.name);
