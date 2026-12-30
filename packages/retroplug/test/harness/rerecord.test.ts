// Holds test/_rerecord.ts, which decides what a golden's re-record rewrites: every case or the named ones, never a
// misspelt one, and nothing in CI.
import { test, expect } from "@retroplug/testing";
import { casesToRecord, mergeRecord } from "../_rerecord";

const KNOWN = ["a", "b", "c"];

test("1 re-records every case, a list the named ones, and an unknown name is refused", () => {
  expect(casesToRecord("RP_X", "1", KNOWN, undefined)).toEqual(KNOWN);
  expect(casesToRecord("RP_X", "c, a", KNOWN, "")).toEqual(["c", "a"]);
  expect(() => casesToRecord("RP_X", "a,d", KNOWN, undefined)).toThrow("RP_X: no recorded case is called d");
});

test("a re-record is refused in CI, whatever it names", () => {
  expect(() => casesToRecord("RP_X", "1", KNOWN, "true")).toThrow("RP_X is refused in CI");
  expect(() => casesToRecord("RP_X", "a", KNOWN, "true")).toThrow("RP_X is refused in CI");
});

test("a merge keeps the record's order, touches the named cases only, and drops a case that is gone", () => {
  const merged = mergeRecord({ b: 1, gone: 1, a: 1 }, { a: 2, b: 2, c: 2 }, ["a", "c"]);
  expect(JSON.stringify(merged)).toBe('{"b":1,"a":2,"c":2}');
});
