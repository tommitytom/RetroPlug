// A pack's kit bank format (its app half's `kitFormats`) resolves by its own id once the half is committed, beside the
// product's own (src/kitFormats.ts): trackfix registers tracker's NES DMC bank under "trackfix", as a NES cart
// registers it under the cart's id. kit-formats.test.ts holds the product's list and the refusals; this file commits
// trackfix's app half (test/_trackfix.ts), so it is a file of its own.
import "../_trackfix";
import { test, expect } from "@retroplug/testing";
import { kitFormats, kitFormat } from "../../src/kitFormats";
import { LSDJ_KIT_FORMAT } from "@retroplug/lsdj/kitFormat";

test("a pack's committed kit format resolves by its own id beside the product's, each id once", () => {
  expect(kitFormat("trackfix").id).toBe("trackfix");
  expect(kitFormat("lsdj") === LSDJ_KIT_FORMAT).toBe(true);
  const ids = kitFormats().map((f) => f.id);
  expect(ids.includes("trackfix")).toBe(true);
  expect(new Set(ids).size).toBe(ids.length);
});
