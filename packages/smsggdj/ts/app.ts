// smsggdj's contribution to the app: the `sms-sync` role whose work is rp.smsggdj.sync, the ROM provider that attaches it
// (by the cart's build marker, not by platform) and its Songs/Assets tracker integration. The role's schema is what the
// stores parse, persist and hand the node as its settings; `machine` is additive with a default, so no migration step:
// an existing project stamped before it existed parses as "sms", which is what those projects were. Its named exports
// are the cart's own code, for its tests.
import { definePackage } from "@retroplug/core/definePackage";
import type { RoleType } from "@retroplug/core/systemRoles";
import { z } from "zod";
import { SMSGGDJ_ROM_PROVIDER } from "./romProvider";
import { smsggdjIntegration } from "./smsggdjIntegration";
// The key the tracker package adds to the contract (its module augments PackageContributions): type-only, so nothing
// loads at run time.
import type {} from "@retroplug/tracker/packageContributions";

// sms-sync: clocks smsggdj by holding a 2-bit counter on controller port 2 (TR + TH) at 24 PPQN, or a Game Gear's EXT
// port for `machine: "gg"`. `rp.smsggdj.sync` runs it (./smsSyncNode).
export const SMS_SYNC_ROLE: RoleType = {
  kind: "sms-sync",
  category: "feature",
  schema: z.object({ machine: z.enum(["sms", "gg"]).default("sms") }),
};

export default definePackage({
  roles: [SMS_SYNC_ROLE],
  romProviders: [SMSGGDJ_ROM_PROVIDER],
  trackerIntegrations: [smsggdjIntegration],
});

// The cart's own code, as named exports of this half: its tests (test/cli, test/parity) import only the SDK and the
// pack's halves, never a path into ts/, so what they hold is what the pack ships. The working-song codec is the host's
// contract module, passed through so a test round-trips this cart's image through the one a project carries.
export {
  GG_SYNC_IDLE_LEVELS, MARKER_SEARCH_LEN, SMSGGDJ_MARKER, SMS_SYNC_COUNTER_MOD, SMS_SYNC_IDLE_LEVELS,
  SMS_SYNC_MAX_CLOCKS_PER_POLL, SMS_SYNC_PPQN, ggSyncLevels, isSmsggdjRom, smsSyncLevels,
} from "./smsSync";
export { identifySmsggdjVersion } from "./romDetect";
export { SMSGGDJ_ROM_PROVIDER } from "./romProvider";
export { smsggdjSongCatalog } from "./smsggdjSongCatalog";
export { smsggdjIntegration } from "./smsggdjIntegration";
export {
  GLIDE_GROOVE_SEL, SMDJ4_BLOCK_LEN, addSong, blockChecksum, buildSav, curSlot, deleteSong, ensureSongDirectory,
  hasDirectoryHoles, importSongs, isGrooveEmpty, isSmsggdjSav, isSongSaved, listSongs, packDirectory, readConfig,
  readSongBlock, readSongEcho, renameSong, reorderSongs, replaceSong, sanitizeEcho, setCurSlot, songLengthRows,
  unwrapSong, wrapSong,
} from "./codec/sav";
export { RLE_UNIT, rleCompress, rleDecompress, rlePack } from "./codec/rle";
export {
  commonBootedOffset, commonConfigOffsets, commonSongEditedOffset, resolveSmsggdjLayout, supportedSmsggdjVersions,
} from "./runtime/layout";
export { SMSGGDJ_SYMBOLS } from "./runtime/symbols.generated";
export { decodeWorkingSong, encodeWorkingSong } from "@retroplug/tracker/workingSongBlob";
