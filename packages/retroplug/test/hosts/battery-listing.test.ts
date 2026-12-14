// A battery listing's lines (docs/modular-graph-phase-f4b-design.md section 5.2): the header, one row per saved song
// and the refusal line, as `n8-load --show-song` prints them. The LSDj listing was recorded from 8a74339b9's `n8-load`
// `decodeAndPrint` before a cart's rows moved into its tracker integration, and its lines did not move with the code
// that composes them; trackfix's is the fixture cart's own listing, the vehicle for the composition. A real cart's
// listing is that cart's (risa's is in
// risa's repo, test/cli/catalog.test.ts).
import "../_trackfix";
import { test, expect } from "@retroplug/testing";
import { savBytes as lsdjSav } from "@retroplug/lsdj/testFixtures";
import type { BatteryListing } from "@retroplug/tracker/trackerIntegration";
import { batteryListing } from "../../src/batteryListing";
import { trackerIntegrations } from "../../src/trackerRegistry";
import { blankSav, packSongs } from "../_trackfix";

test("a trackfix battery lists its songs, one row per slot", () => {
  const sav = packSongs([{ name: "ONE", note: 60 }, { name: "TWO", note: 62 }]);
  expect(batteryListing(sav)).toEqual(["trackfix battery - 2 song(s):", "  [0] ONE  note 60", "  [1] TWO  note 62"]);
});

test("a blank trackfix battery is the cart's own and lists no songs", () => {
  expect(batteryListing(blankSav())).toEqual(["trackfix battery - 0 song(s):"]);
});

test("an LSDj battery lists its projects as the old listing did", () => {
  expect(batteryListing(lsdjSav("lsdj888"))).toEqual(["LSDj battery - 1 project(s):", "  [ 0] SNDTESTx"]);
});

test("an image no cart reads gets the one refusal line naming them in rank order", () => {
  // The names come from the registered listings, sorted by rank as the composition sorts them, so a cart added to or
  // removed from the products changes the line without changing this test.
  const listings: BatteryListing[] = [];
  for (const integration of trackerIntegrations()) {
    if (integration.batteryListing) listings.push(integration.batteryListing);
  }
  const names = listings.sort((a, b) => a.rank - b.rank).map((listing) => listing.name);
  expect(names.includes("trackfix") && names.includes("LSDj")).toBe(true);
  expect(batteryListing(new Uint8Array(0x8000))).toEqual([
    `unrecognized battery image (32768 bytes) - not a ${names.join(" or ")} save`,
  ]);
});
