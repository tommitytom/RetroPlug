// Never finishes, with nothing left for the event loop to do: only `retroplug-cli test --timeout` ends it.
import { test } from "retroplug-cli";

test("fixture: awaits what never settles", () => new Promise<void>(() => {}));
