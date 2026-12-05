// One passing case and one skipped case, imported through the SDK as a consumer's test is: the runner must count the
// skip from the result file the harness writes.
import { test, skip } from "retroplug-cli";

test("fixture: a case that passes", () => {});

test("fixture: a case that skips", () => {
  skip("fixture: a skip the runner must count");
});
