// The risa half of tracker-working-dirty: the confirm-on-Load gate against REAL risa catalogs. Broader risa coverage
// than the synthetic saves allow - those are mostly legacy-layout, whose load-to-working declines, so the real .srm
// songs are the only multi-song risa sample we have. It never boots a ROM: it reads the three demo batteries of the
// resources tree (`-- --resources <dir>`) and skips, counted, without them.
// Moved from packages/retroplug/test-native/risa-working-dirty.test.ts (part 6d-1).
import { test, expect, bootSession } from "retroplug-cli";
import { app, resource } from "./rig.js";

const s = bootSession();
const { risaSongCatalog, BANK_DATA, WRAM_BANK_SIZE, SAVE_CURRENT_ENTRY_OFFSET } = await app();

const RISA_SRMS = ["hevander", "ecoli_soul", "let_go"];

test("risa: every song in the real .srm carts loads clean (no false positives)", () => {
  let checked = 0;
  for (const name of RISA_SRMS) {
    const bytes: Uint8Array = resource(s, `roms/risa/${name}.srm`);
    for (const song of risaSongCatalog.list(bytes)) {
      const loaded = risaSongCatalog.load(bytes, song.index);
      if (!loaded) continue;
      // risa's load leaves the working song unlinked; saveWorkingToCatalog is what links it. Link it here
      // so the CONTENT comparison is what's under test (the unlinked case is covered in the pure-TS twin).
      const linked = risaLink(loaded, song.index);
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
