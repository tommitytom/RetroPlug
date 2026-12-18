// The tracker song-catalog layer: resolution by marker role + trackfix's list/workingName over a hand-built battery
// and RAM. The LSDj workingName round-trips against a booted core are in test-native, and risa's own catalog cases
// are in risa's repo, test/cli/catalog.test.ts.
import "../_trackfix";
import { test, expect } from "@retroplug/testing";
import { lsdjSongCatalog } from "@retroplug/lsdj/lsdjSongCatalog";
import { resolveSongCatalog } from "../../src/trackerRegistry";
import { savFrom, type SavInput } from "@retroplug/lsdj";
import { packSongs, trackfixRam, trackfixSongCatalog, writeSlot, blankSav } from "../_trackfix";

test("resolveSongCatalog selects the catalog by marker role (undefined for a non-tracker system)", () => {
  expect(resolveSongCatalog([{ kind: "lsdj-sync", config: {} }])).toBe(lsdjSongCatalog);
  const roles = [{ kind: "trackfix", config: {} }, { kind: "trackfix-assets", config: {} }];
  expect(resolveSongCatalog(roles)).toBe(trackfixSongCatalog);
  expect(resolveSongCatalog([{ kind: "consolefix", config: {} }])).toBe(undefined);
  expect(lsdjSongCatalog.markerRole).toBe("lsdj-sync");
  expect(trackfixSongCatalog.markerRole).toBe("trackfix");
  expect(trackfixSongCatalog.reorder != null).toBe(true); // trackfix is positional
  expect(lsdjSongCatalog.reorder != null).toBe(true); // LSDj reorders by swapping saved slots
});

test("lsdj catalog lists projects + reads the active (working) song name", () => {
  const song = { formatVersion: 22, rows: [{ chains: [0] }], chains: [{ phrases: [0] }], phrases: [{ notes: [1], instruments: [0] }], instruments: [{ type: "pulse" as const }] };
  const sav = savFrom({ activeProjectIndex: 0, projects: [{ name: "HELLO", version: 0, song }] } as SavInput);
  expect(lsdjSongCatalog.list(sav).some((s) => s.index === 0 && s.name === "HELLO")).toBe(true);
  expect(lsdjSongCatalog.workingName(sav)).toBe("HELLO");
  // its working song is part of the battery image an edit rewrites
  expect(lsdjSongCatalog.workingSongOutsideBattery).toBe(undefined);
});

test("trackfix catalog lists the battery's songs and reads the working name from the booted cart's RAM", () => {
  const battery = packSongs([{ name: "PING", note: 69 }, { name: "PONG", note: 76 }]);
  expect(trackfixSongCatalog.list(battery)).toEqual([{ index: 0, name: "PING" }, { index: 1, name: "PONG" }]);
  // A blank battery lists nothing, and so does one that is not the cart's.
  expect(trackfixSongCatalog.list(blankSav())).toEqual([]);
  expect(trackfixSongCatalog.list(new Uint8Array(7))).toEqual([]);
  // The working song is in RAM, outside the battery: there is no name without a RAM, before the boot latch, or while
  // the song is blank; after the latch it is the name the cart holds.
  expect(trackfixSongCatalog.workingName(battery)).toBe(null);
  expect(trackfixSongCatalog.workingName(battery, trackfixRam({ booted: false, name: "PING", note: 69 }))).toBe(null);
  expect(trackfixSongCatalog.workingName(battery, trackfixRam({ booted: true }))).toBe(null);
  expect(trackfixSongCatalog.workingName(battery, trackfixRam({ booted: true, name: "PING", note: 69 }))).toBe("PING");
  expect(trackfixSongCatalog.workingSongOutsideBattery).toBe(true);
});

test("trackfix catalog's writeSlot batteries list in slot order, an emptied slot drops out", () => {
  let sav = writeSlot(blankSav(), 0, { name: "AAAA", note: 60 });
  sav = writeSlot(sav, 1, { name: "BBBB", note: 62 });
  sav = writeSlot(sav, 0, null);
  expect(trackfixSongCatalog.list(sav).map((s) => s.name)).toEqual(["BBBB"]);
  expect(trackfixSongCatalog.isValidSav(sav)).toBe(true);
  expect(trackfixSongCatalog.isValidSav(new Uint8Array(33))).toBe(false);
});

test("lsdjSongCatalog.workingSong names the active slot; an UNLINKED working song has no name, so no row", () => {
  const song = { formatVersion: 22, rows: [{ chains: [0] }], chains: [{ phrases: [0] }], phrases: [{ notes: [1], instruments: [0] }], instruments: [{ type: "pulse" as const }] };
  const sav = savFrom({ activeProjectIndex: 0, projects: [{ name: "HELLO", version: 0, song }] } as SavInput);
  // Linked: it borrows slot 0's name, and reports linked so saving overwrites that slot.
  expect(lsdjSongCatalog.workingSong!(sav)).toEqual({ name: "HELLO", linked: true });

  // Unlinked: LSDj keeps names on the stored project, so there is genuinely nothing to label a row with -
  // the one place its answer differs from risa, and for a reason in the format rather than in the rule.
  const unlinked = sav.slice();
  unlinked[0x8140] = 0xff;
  expect(lsdjSongCatalog.workingSong!(unlinked)).toBe(null);
  // It is still dirty, so the load guard (which CAN ask for a name) still warns before destroying it.
  expect(lsdjSongCatalog.workingSongDirty!(unlinked)).toBe(true);
});
