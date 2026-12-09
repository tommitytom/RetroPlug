// The risa half of tracker-working-dirty (a cart test; it leaves with risa): the confirm-on-Load gate against REAL
// risa catalogs. Broader risa coverage than the pure-TS fixtures allow - those are mostly legacy-layout, whose
// load-to-working declines, so the real .srm songs are the only multi-song risa sample we have. The LSDj half, which
// needs a booted cart, stays in tracker-working-dirty.
import { test, expect, skip } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { risaSongCatalog } from "@retroplug/risa/risaSongCatalog";
import { BANK_DATA, WRAM_BANK_SIZE, SAVE_CURRENT_ENTRY_OFFSET } from "@retroplug/risa/codec/constants";

declare const __RESOURCES_DIR__: string;

const RISA_ROM = __RESOURCES_DIR__ + "/roms/risa/risa-v2.3.0/risa-2.3.0-pal.nes";
const RISA_SRMS = ["hevander", "ecoli_soul", "let_go"];

test("risa: every song in the real .srm carts loads clean (no false positives)", () => {
  const be = createRealBackend();
  if (!be.fileExists(RISA_ROM)) skip("no risa ROM");

  let checked = 0;
  for (const name of RISA_SRMS) {
    const src = __RESOURCES_DIR__ + `/roms/risa/${name}.srm`;
    if (!be.fileExists(src)) continue;
    const bytes = be.readFile(src)!;
    for (const s of risaSongCatalog.list(bytes)) {
      const loaded = risaSongCatalog.load(bytes, s.index);
      if (!loaded) continue;
      // risa's load leaves the working song unlinked; saveWorkingToCatalog is what links it. Link it here
      // so the CONTENT comparison is what's under test (the unlinked case is covered in the pure-TS twin).
      const linked = risaLink(loaded, s.index);
      expect(risaSongCatalog.workingSongDirty!(linked)).toBe(false);
      checked++;
    }
  }
  console.log(`[working-dirty] risa: ${checked} real-cart slot loads, all clean`);
  expect(checked > 0).toBe(true);
});

// Stamp risa's 'current entry' byte, linking the working song to catalog slot `index`.
function risaLink(sav: Uint8Array, index: number): Uint8Array {
  const out = sav.slice();
  out[BANK_DATA * WRAM_BANK_SIZE + SAVE_CURRENT_ENTRY_OFFSET] = index & 0xff;
  return out;
}
