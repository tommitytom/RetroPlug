// The ROMs a parity run is given (`retroplug-cli test test/parity -- --roms <dir>`: RetroPlug's resources/roms in its
// tree, the repo's test/roms in the cart's). Not a *.test.ts, so the harness strips it beside the tests and runs none
// of it. As test/cli/rig.ts's.
import { hostArgs } from "retroplug-cli";

/** The folder `--roms` names. A run without one is a mistake, not a skip. */
export function romDir(): string {
  const args = hostArgs();
  const at = args.indexOf("--roms");
  if (at < 0 || at + 1 >= args.length) throw new Error("name the ROMs: retroplug-cli test test/parity -- --roms <dir>");
  return args[at + 1];
}
