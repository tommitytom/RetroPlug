// The risa half of a battery listing's lines (docs/modular-graph-phase-f4b-design.md section 5.2), recorded from
// 8a74339b9's `n8-load` `decodeAndPrint` before a cart's rows moved into its tracker integration: the header names the
// cart, and each row is the slot, the name, the record version and its length. The rest of the listing's cases are
// hosts/battery-listing.test.ts, on trackfix and LSDj.
import "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import { savBytes as risaSav } from "@retroplug/risa/testFixtures";
import { batteryListing } from "../../src/batteryListing";

test("a risa battery lists its songs as the old listing did", () => {
  // Recorded from the old code: the header names the cart, and each row is the slot, the name, the record version and
  // its length.
  expect(batteryListing(risaSav("v2_blumarbl"))).toEqual([
    "risa battery - 1 song(s):",
    "  [ 0] BLUMARBL  v5  6905B",
  ]);
});
