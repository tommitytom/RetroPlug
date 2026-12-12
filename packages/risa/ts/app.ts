// risa's contribution to the app: its three roles (the menu-gating marker, the asset-override role and the sync role
// whose work is rp.risa.sync), the ROM provider that attaches them, its Songs/Assets tracker integration and its DMC
// kit bank format. A list's order within the package is the order it registers in where one list carries several;
// where it sits among the product's other lists is the product list's order, which is behaviour for the ROM
// providers, and for a tracker integration when a system stores two node-less markers (roles and kit formats are looked
// up by kind or id). Its named exports are the cart's own code, for its tests.
import { definePackage } from "@retroplug/core/definePackage";
import { RISA_ROLE, RISA_SYNC_ROLE } from "./risaRole";
import { RISA_ASSETS_ROLE } from "./risaAssetsRole";
import { RISA_ROM_PROVIDER } from "./romProvider";
import { risaIntegration } from "./risaIntegration";
import { RISA_KIT_FORMAT } from "./kitFormat";
// The keys the owner packages add to the contract (their modules augment PackageContributions): type-only, so nothing
// loads at run time.
import type {} from "@retroplug/tracker/packageContributions";
import type {} from "@retroplug/dsp/packageContributions";

export default definePackage({
  roles: [RISA_ROLE, RISA_ASSETS_ROLE, RISA_SYNC_ROLE],
  romProviders: [RISA_ROM_PROVIDER],
  trackerIntegrations: [risaIntegration],
  kitFormats: [RISA_KIT_FORMAT],
});

// The cart's own code, as named exports of this half: its tests (test/cli, test/parity) import only the SDK and the
// pack's halves, never a path into ts/, so what they hold is what the pack ships. A contract value a test needs at run
// time (workingSongTargets, OfflineRunError) and the shared DMC compiler the pack bundles are passed through.
export {
  CURRENT_LAYOUT, LEGACY_LAYOUT, chooseCatalogLayout, decodeRecord, decodeSongName, deleteRecord, encodeRecord,
  expandRecordToWorking, initWorkingDefaults, isRisaSav, kSaveSize, listSongs, makeEmptySave, moveRecord,
  normalizeSaveContainer, parseCatalog, readWorking, recordBytesAt, workingSongInfo, writeRecord, writeWorking,
} from "./risaSav";
export {
  BANK_DATA, SAVE_CURRENT_ENTRY_OFFSET, SAVE_MAGIC_OFFSET, WRAM_BANK_SIZE,
} from "./codec/constants";
export {
  addSongRecordToSav, canSaveWorkingToCatalog, deleteSongInSav, importSongsFromSav, loadSongToWorkingInSav,
  moveSongInSav, replaceSongRecordInSav, saveWorkingToCatalog, saveWorkingToSlot, songRecordBytes, workingSongDirty,
  workingSongRecord, workingSongSlot,
} from "./risaSongOps";
export { risaSongCatalog } from "./risaSongCatalog";
export { risaAssetCatalog } from "./risaAssetCatalog";
export { risaIntegration } from "./risaIntegration";
export { RISA_RENDER } from "./risaRender";
export { RISA_ROLE, RISA_SYNC_ROLE } from "./risaRole";
export { RISA_ASSETS_ROLE, RISA_CHR_BANK_SIZE, applyOverridesToRom, readOverrides } from "./risaAssetsRole";
export { isRisaRomHeader, isRisaSyncRom, risaMarkerVersion } from "./romDetect";
export { RISA_ROM_PROVIDER } from "./romProvider";
export { RISA_KIT_FORMAT, compileRisaKit } from "./kitFormat";
export {
  RISA_CLOCK, RISA_LOCATE_STATUS, RISA_LOCATE_SUB, RISA_PPQN, RISA_START, RISA_STOP, risaArmPacket, risaLocate,
} from "./risaSync";
export { RisaSyncTranslator } from "./risaSyncTranslator";
export {
  decodeRisaState, identifyRisaVersion, resolveRisaLayout, screenFromByte, supportedRisaVersions,
} from "./runtime";
export { RISA_SYMBOLS } from "./runtime/symbols.generated";
export {
  RisaRom, assembleKitBank, bankToModel, decodeThemeFromRom, deriveMetaFromBank, dpcmDecode, encodeThemeName,
  encodeThemeRecord, isBankPopulated, parseRit, serializeRit, decodeTile, encodeTile,
} from "./rom";
export { compileNesDmcKit } from "@retroplug/tracker/nes/dmcKitFormat";
export { workingSongTargets } from "@retroplug/tracker/songCatalog";
export { OfflineRunError } from "@retroplug/core/offlineJob";
