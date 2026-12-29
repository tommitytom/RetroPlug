// Never finishes and never yields to the event loop: only killing the process ends it.
import { test } from "retroplug-cli";

test("fixture: loops for ever", () => {
  console.log("fixture: entering the loop");
  for (;;) {
    // never yields
  }
});
