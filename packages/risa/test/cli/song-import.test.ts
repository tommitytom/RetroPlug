// risa's half of the Songs menu's "import from a .sav" (the shell's song-import test holds the rest, on LSDj and
// trackfix): risa's own battery predicate, its refusal of a wrong-console save in its words, and the checked subset
// appended into risa's five-song catalog. What the menu composes from these (the notice, the pick list, the write
// cycle) is the shell's; here are the answers it asks the catalog for.
// Moved from packages/retroplug/test/menu/song-import-risa.test.ts (part 6d-1).
import { test, expect } from "retroplug-cli";
import { app } from "./rig.js";
import { legacyFive } from "./saves.js";

const { isRisaSav, risaSongCatalog, risaIntegration, normalizeSaveContainer, listSongs } = await app();

const CATALOG = (): Uint8Array => normalizeSaveContainer(legacyFive()).save; // ALPHA, BRAVO, CHARLIE, DELTA, ECHO

test("isRisaSav accepts its own save and rejects another console's and garbage", () => {
  expect(isRisaSav(CATALOG())).toBe(true);
  expect(isRisaSav(new Uint8Array(0x20000))).toBe(false); // another console's 128 KB battery: no RSAV catalog
  expect(isRisaSav(new Uint8Array(16))).toBe(false);
});

test("planImport rejects a wrong-console save for risa too, and reports a source with no songs", () => {
  // The import modal composes "Not a valid <label> save." from the catalog's isValidSav and the integration's label,
  // and a notice for a source whose list is empty.
  expect(risaSongCatalog.isValidSav(new Uint8Array(0x20000))).toBe(false);
  expect(risaSongCatalog.isValidSav(CATALOG())).toBe(true);
  expect(risaIntegration.label).toBe("Risa");
  const empty = new Uint8Array(0x10000); // 64 KB of zeros: valid size, no RSAV catalog
  expect(risaSongCatalog.list(empty)).toEqual([]);
});

test("applyImport appends only the checked risa songs into the live catalog", () => {
  const before = listSongs(CATALOG()).map((x: { name: string }) => x.name); // the target already holds the five
  const out = risaSongCatalog.importSongs(CATALOG(), CATALOG(), [0, 2]); // ALPHA + CHARLIE
  expect(out !== null).toBe(true);
  expect(listSongs(out).map((x: { name: string }) => x.name)).toEqual([...before, before[0], before[2]]);
  expect(before).toEqual(["ALPHA", "BRAVO", "CHARLIE", "DELTA", "ECHO"]);
});
