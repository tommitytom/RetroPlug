// A tracker cart's OWN name — its internal ROM title / version marker, distinct from the on-disk filename.
// LSDj reads the GB cartridge title at 0x134; trackfix reads its 8-character title (risa's marker scan is in
// packages/risa/test/cli/catalog.test.ts).
import "../_trackfix";
import { test, expect } from "@retroplug/testing";
import { resolveTracker } from "../../src/trackerRegistry";
import { lsdjRom } from "../systems/fixtures";
import { trackfixRom } from "../_trackfix";

const lsdjTracker = resolveTracker([{ kind: "lsdj-sync", config: {} }])!;
const trackfixTracker = resolveTracker([{ kind: "trackfix", config: {} }])!;

test("LSDj romName reads the versioned cartridge title (not the filename)", () => {
  expect(lsdjTracker.romName(lsdjRom("LSDJ-V9.4.2"))).toBe("LSDj v9.4.2");
  expect(lsdjTracker.romName(lsdjRom("LSDJ-V9.2.L"))).toBe("LSDj v9.2.L"); // a letter patch level is preserved
  expect(lsdjTracker.romName(lsdjRom("LSDJ"))).toBe(null); // an old bare title carries no version
});

test("trackfix romName reads the ROM's title, trimmed and lowercased", () => {
  expect(trackfixTracker.romName(trackfixRom("TRAKFIX1"))).toBe("trakfix1");
  expect(trackfixTracker.romName(trackfixRom("TRAKFIX2"))).toBe("trakfix2");
  expect(trackfixTracker.romName(new Uint8Array(16))).toBe(null); // not a trackfix image
});
