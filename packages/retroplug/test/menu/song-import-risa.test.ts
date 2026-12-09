// risa's half of the Songs menu's "import from a .sav" (menu/song-import.test.ts holds the shell's, on LSDj and
// trackfix): risa's own battery predicate, its refusal of a wrong-console save in its words, an LSDj cart's refusal of
// a risa save, and the checked subset appended into risa's five-song catalog. The cases as song-import.test.ts held
// them before 6ce5ff231, verbatim. A cart file: it leaves with risa.
//
// The write cycle (applyImport) is asserted against the last constructCall's sramBytes, as the shell file's is.
import { commitCartUi } from "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { composeAppStores, type AppStores } from "../../src/appStores";
import { planImport, applyImport, type PickState } from "../../ui/app/songImport";
import type { SystemView } from "../../src/systemsStore";
import { savFrom, injectSong, isLsdjSav } from "@retroplug/lsdj";
import { ROM_SIZE, BANK_SIZE, PALETTE_SIZE, PALETTE_CHECK } from "@retroplug/lsdj/rom";
import { gbRomBattery } from "../systems/fixtures";
import { risaRom } from "../systems/cartFixtures";
import { savBytes } from "@retroplug/risa/testFixtures";
import { normalizeSaveContainer, listSongs, isRisaSav } from "@retroplug/risa/risaSav";

commitCartUi();

const lastSram = (be: MockBackend): Uint8Array => be.lastBoot()!.sram!.bytes;

// A full 1 MiB LSDj ROM (title "LSDJ..." -> the provider attaches lsdj-sync). Mirrors lsdj-songs.test.ts.
function lsdjRom1M(): Uint8Array {
  const b = new Uint8Array(ROM_SIZE);
  b.set(gbRomBattery(), 0);
  const title = "LSDJ-V9.4.2";
  for (let i = 0; i < title.length; i++) b[0x134 + i] = title.charCodeAt(i);
  const count = 2;
  b.set(PALETTE_CHECK, 1 * BANK_SIZE + 0x100 + count * PALETTE_SIZE);
  const nb = 27 * BANK_SIZE + 0x200;
  for (let i = 0; i < 3 + 2 * count; i++) for (let j = 0; j < 4; j++) b[nb + i * 5 + j] = 0x41 + j;
  b[nb + 15 + 2 * count * 5 + 4] = 0x01;
  return b;
}

// A source LSDj sav carrying three named songs at slots 0,1,2.
function lsdjSource(): Uint8Array {
  const song = savFrom({}).subarray(0, 0x8000).slice();
  let s = savFrom({});
  s = injectSong(s, 0, "AAA", 1, song)!;
  s = injectSong(s, 1, "BBB", 2, song)!;
  s = injectSong(s, 2, "CCC", 3, song)!;
  return s;
}

const RISA_CATALOG = () => normalizeSaveContainer(savBytes("multi_legacy")).save; // HOU8,HOU,DBZ,DBZ2-F,FUNK0

function lsdjSystem(): { be: MockBackend; stores: AppStores; sys: () => SystemView; id: number } {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/song.gb", lsdjRom1M());
  const id = stores.project.systems.addSystem("/roms/song.gb")!;
  be.setSram(id, savFrom({})); // an empty target battery
  return { be, stores, id, sys: () => stores.project.systems.view().find((s) => s.id === id)! };
}

function risaSystem(battery: Uint8Array): { be: MockBackend; stores: AppStores; id: number; sys: () => SystemView } {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/song.nes", risaRom());
  const id = stores.project.systems.addSystem("/roms/song.nes")!;
  be.setSram(id, battery);
  return { be, stores, id, sys: () => stores.project.systems.view().find((s) => s.id === id)! };
}

// --- validation predicates ------------------------------------------------------------------------------

test("isLsdjSav / isRisaSav accept their own console and reject the other + garbage", () => {
  const lsdj = lsdjSource();
  const risa = RISA_CATALOG();
  expect(isLsdjSav(lsdj)).toBe(true);
  expect(isLsdjSav(risa)).toBe(false);
  expect(isLsdjSav(new Uint8Array(16))).toBe(false);
  expect(isRisaSav(risa)).toBe(true);
  expect(isRisaSav(lsdj)).toBe(false);
  expect(isRisaSav(new Uint8Array(16))).toBe(false);
});

// --- planImport (validate + list) -----------------------------------------------------------------------

test("planImport lists a same-console source's songs (all checked) and rejects a wrong-console save", () => {
  const { sys } = lsdjSystem();
  const ok = planImport(sys(), lsdjSource());
  expect(ok.kind).toBe("pick");
  const pick = ok as PickState;
  expect(pick.songs.map((s) => s.name)).toEqual(["AAA", "BBB", "CCC"]);
  expect([...pick.checked].sort()).toEqual([0, 1, 2]); // every song checked by default

  const bad = planImport(sys(), RISA_CATALOG()); // a risa sav in an LSDj cart
  expect(bad.kind).toBe("notice");
  expect((bad as { body: string }).body).toBe("Not a valid LSDj save.");
});

test("planImport rejects a wrong-console save for risa too, and reports a source with no songs", () => {
  const { sys } = risaSystem(RISA_CATALOG());
  const bad = planImport(sys(), lsdjSource());
  expect(bad.kind).toBe("notice");
  expect((bad as { body: string }).body).toBe("Not a valid Risa save.");

  const empty = planImport(sys(), new Uint8Array(0x10000)); // 64 KB of zeros: valid size, no RSAV catalog
  expect(empty.kind).toBe("notice");
});

// --- applyImport ----------------------------------------------------------------------------------------

test("applyImport appends only the checked risa songs into the live catalog", () => {
  const { be, stores, sys } = risaSystem(RISA_CATALOG()); // target already holds the 5
  const pick = planImport(sys(), RISA_CATALOG()) as PickState;
  const subset: PickState = { ...pick, checked: new Set([0, 2]) }; // HOU8 + DBZ

  expect(applyImport(stores, subset)).toEqual({ requested: 2, imported: 2 });
  expect(listSongs(lastSram(be)).map((s) => s.name)).toEqual(["HOU8", "HOU", "DBZ", "DBZ2-F", "FUNK0", "HOU8", "DBZ"]);
});
