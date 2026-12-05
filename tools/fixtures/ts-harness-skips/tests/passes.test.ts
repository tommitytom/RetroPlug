// A second file with nothing skipped, so a run of this folder has two files and --jobs 2 really runs them in parallel.
import { test } from "retroplug-cli";

test("fixture: a case that passes in the other file", () => {});
