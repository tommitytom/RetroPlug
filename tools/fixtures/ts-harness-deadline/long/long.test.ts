// A case that takes more event-loop turns than a plain session's pump count (20,000) and runs past its wall-clock
// deadline (10 s), without keepAlive(): the harness holds a test file open until it has reported.
import { test } from "retroplug-cli";

test("fixture: a case past both of a plain session's bounds", async () => {
  const end = Date.now() + 10200;
  while (Date.now() < end) {
    // synchronous work, as a fuzz case's steps are
  }
  for (let i = 0; i < 20500; i++) await new Promise<void>((r) => setTimeout(r, 0));
});
