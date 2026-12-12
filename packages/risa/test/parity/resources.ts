// The resources folder a by-hand run names (`retroplug-cli --pack <p> test test/cli -- --resources <dir>`): the
// sibling tree holding ROMs no public repo may carry (nanoloop, risa builds). A case that needs one calls skip() when
// this answers null, and tools/ci.sh names that file in --allow-skip with its count, so no other skip passes CI.
import { hostArgs } from "retroplug-cli";

export function resourcesDir(): string | null {
  const args = hostArgs();
  const i = args.indexOf("--resources");
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
}
