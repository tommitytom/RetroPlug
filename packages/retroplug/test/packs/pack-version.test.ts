import { test, expect } from "@retroplug/testing";
import { comparePackVersions, isIndexPackId, isPackVersion } from "../../src/packs/index/packVersion";

test("the version grammar is native's", () => {
  for (const v of ["0.0.0", "1.2.3", "10.20.30", "999999999.0.1"]) expect(isPackVersion(v)).toBe(true);
  for (const v of ["", "1", "1.2", "1.2.3.4", "01.2.3", "1.02.3", "1.2.3-beta", " 1.2.3", "1.2.x", "1000000000.0.0"])
    expect(isPackVersion(v)).toBe(false);
});

test("versions compare numerically, not as strings", () => {
  expect(comparePackVersions("1.10.0", "1.9.9")).toBeGreaterThan(0);
  expect(comparePackVersions("1.2.3", "1.2.3")).toBe(0);
  expect(comparePackVersions("0.9.0", "1.0.0")).toBeLessThan(0);
});

test("the id grammar is native's isPackId: 1 to 64 of a-z 0-9 and dash, first a letter", () => {
  const longest = "a".repeat(64);
  for (const id of ["a", "z", "tsfix", "a-b", "a1", "a-", "a--b", longest, "a" + "-".repeat(63)])
    expect(isIndexPackId(id)).toBe(true);
  for (const id of ["", longest + "a", "Tsfix", "tsFix", "ts_fix", "1ts", "-ts", ".index", "ts.fix", "ts fix", "ts\n"])
    expect(isIndexPackId(id)).toBe(false);
});
