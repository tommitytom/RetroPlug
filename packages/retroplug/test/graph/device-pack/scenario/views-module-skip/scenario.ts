// A scenario over the portable core of a package with views and no menu: the manifest's `views` module is the desktop's,
// as its `ui` one is, so the whole-core scan skips it though no index marks its directory.
import { whole } from "./ts/core";

console.log("whole 4: " + whole(4));
