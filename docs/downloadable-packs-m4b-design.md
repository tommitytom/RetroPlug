# Downloadable packs, M4b: Settings > Packs and the Development packs list

Part 1 of [the loading design](downloadable-packs-loading-design.md) is built in milestones; this is M4b's design, the
second half of M4. M4a ([its design](downloadable-packs-m4a-design.md), [its plan](downloadable-packs-m4a-plan.md))
built the engine side: the `.rppack` archive, the installer, the CLI's `pack install`, `list`, `remove` and `--pack`,
and the plugin's re-reads after a live load. M4b puts it in front of the user: Settings > Packs, its saved
Development packs list (which the launch reads), and an install offer on M3's Missing Packs notice.
M5d (the plugin's two instances, Node, concurrency, sanitizers) comes after it.

## Where things stand (2026-12-01)

- **The functions are built (M4a).** `installPack(file)` and `removePack(id)` (`src/packs/installPack.ts`) never reject:
  an install answers Now (installed and loaded live, with the load's result), Restart (recorded pending, or active
  behind a loaded pack) or a refusal; a remove marks the pack for removal at the next launch. `packListing()`
  (`src/packs/packListing.ts`) answers one row per pack id from `__rp_packState` and the native, TS and Engine
  refusals. `loadPackNow(dir)` (M3) loads a development folder live and re-resolves the project.
- **The hooks are on every txiki context, the editor's included.** The plugin editor and the DPF standalone run the UI
  on the control plane's context (`PluginUI` reuses the DSP's shared host), and `retroplug-sdl` has one context, so
  Settings calls the functions directly, with no bridge.
- **Settings is a menu tree** (`settingsChildren` in `ui/screens/menu/menuDefs.ts`): submenus, actions, cyclers,
  `warn` rows, and `browseThen` for the OS or in-app file and folder pickers. UI tests stub `__rp_openFileBrowser`.
- **The launch takes development folders, but no GUI host passes any.** `ensureLaunchPacks(devDirs)` puts them ahead of
  `RETROPLUG_PACK_PATH`'s; the CLI passes its `--pack` folders, the plugin, the standalone and `retroplug-sdl` pass
  none. Native never reads `config.json`: it is TS-owned (`userConfig.ts`), and native only resolves its folder
  (`resolveConfigDir` in `HostRpcService.cpp`, `RETROPLUG_USER_CONFIG_DIR` overriding it for tests).
- **`pack.json` carries `license` and `source`**, which `PackManifest` reads and `__rp_packState` does not answer.
- **A native refusal carries no folder in TS** (`NativeRefusal`: id, reason, version, needsUpdate), though
  `PackRefusal` holds one. So a development folder whose `pack.json` does not read is refused under its folder's last
  segment, and a refused development pack that overrides an installed one shows on the installed row (two of M4a's
  open items).
- **The Missing Packs notice** (`ui/app/projectModals.ts`, M3) lists what a project needs and has only OK.

## Decisions (the user's, 2026-11-30 and 2026-12-01)

| Question | Decision |
|---|---|
| The page's shape | A submenu of the Settings menu tree: one row per pack opening to its details and actions, then Install from File... and a Development Packs submenu. No new screen type |
| Where the Development packs list lives | `config.json`, a shell-owned `packs.development` field of `UserConfig` that TS writes; native reads that one field at launch |
| Undoing a remove | A Keep action (native `keepPack`, a hook, `keepPack()` in TS, `pack keep <id>` in the CLI) |
| The Missing Packs notice | Gains Install from File...; part 5's Download offer joins it later and feeds the same install |
| Downloads | Not M4b: they need the index, signing and an HTTP client (parts 4 and 5) |

## 1. Native

All additive; nothing a pack builds against changes, so `RP_API_LEVEL` stays.

- **`keepPack(roots, id, why)`** (`PackInstall`): within the one exclusive `state.lock` hold, clears `remove` on the
  id's `state.json` entry. Refused, with the reason, for an id `state.json` does not name or one not marked for
  removal; with no `state.json`, nothing is created (as `removePack`). `__rp_packKeep(id)` answers `{ kept }` or
  `{ refused }`, turning a C++ exception into a refusal like its siblings, and is defined where `__rp_packRemove` is
  (txiki hosts only).
- **`__rp_packState`'s loaded entries gain `license` and `source`** from the manifest (empty strings when absent).
- **`__rp_packRefusals` answers each refusal's folder** (`dir`, the `PackRefusal`'s path, empty for none), and
  `NativeRefusal` gains `dir?`.
- **The saved list.** `developmentPacks()` (beside `resolveConfigDir`, in `retroplug-backend`, which `ProcessPacks` is
  in) reads `<config dir>/config.json` and answers `packs.development`'s strings as paths, in order. A missing or
  unreadable file, JSON that does not parse, or a `packs` or `development` of the wrong type reads as no folders; an
  entry that is not a string or not an absolute path is skipped with one stderr line each. It reads the field whatever
  the file's schema version (a newer RetroPlug's shape fails the type checks and reads as none). `resolveConfigDir`
  moves out of the anonymous namespace so both use it.
- **Which hosts read it.** The plugin (`PluginDSP`, and the editor's fallback in `PluginUI`), the DPF standalone (the
  same code) and `retroplug-sdl` call `ensureLaunchPacks(developmentPacks())`. The CLI does not: a consumer's test run
  must not load the folders in the developer's Settings, so it keeps `--pack` and `RETROPLUG_PACK_PATH`. The order of
  development folders is then the saved list's, ahead of `RETROPLUG_PACK_PATH`'s; two development folders of one id
  stay refused as today.

## 2. The TS model

- **`UserConfig.packs: { development: string[] }`**, defaulting to an empty list. Additive, so `USER_CONFIG_SCHEMA`
  stays 3 and no migration; `packs` becomes a shell root key, which no package may take as a config section.
  `UserConfigStore` gains `addDevelopmentPack(dir)` (no-op for a folder already listed) and
  `removeDevelopmentPack(dir)`. A folder is stored as the picker answers it (absolute); TS does not canonicalise it.
- **`keepPack(id)`** in `src/packs/installPack.ts`, beside `removePack`, with the same never-rejects shape
  (`{ kept } | { refused }`) and a `packStatusChanged()` on success.
- **`listingOf`**:
  - a loaded development row whose id `state.json` names carries `installed: <active version>` (and its `pending` and
    `remove`), so an installed version that a Restart install recorded behind a loaded development pack shows (M4a's
    open item);
  - a native refusal's `dir` is kept on the row (`dir?`);
  - `LoadedEntry` and the row carry `license` and `source`.
- **`src/packs/packSettings.ts`** (pure, no UI imports): `packSettingsRows(listing, developmentFolders)` answers the
  page as plain data:
  - one `PackSettingsRow` per listing row: `label` (`<name or id> <version>`), `status` (one of `loaded`, `refused`,
    `not loaded`, `update at next launch`, `removed at next launch`), `warn` (refused, or anything waiting on a
    restart), `details` (lines: version, licence, source, origin, the refusal's reason, "overrides installed 0.1.0",
    "0.2.0 at next launch"), and `actions` (`remove` for an installed pack not marked; `keep` for a marked one);
  - one `DevelopmentRow` per saved folder: the folder, the pack id it loaded or was refused as (matched by the loaded
    entry's or the refusal's `dir`), its status and reason, and `warn`; a saved folder nothing in the listing names
    reads "not loaded (added since launch, or not found)".
  - `installAnswerText(result)` and `keepAnswerText`/`removeAnswerText`: the notice lines for each answer (Now with
    the load's result, Restart naming both versions, a refusal's reason).

## 3. The UI

- **`ui/screens/menu/packsMenu.ts`** maps the model to menu items; `settingsChildren` adds one `Packs` submenu row
  (after the bindings editors' separator). The page:
  - the pack rows, `warn` coloured, each opening to its details as info rows and its actions;
  - a separator, **Install from File...** and a **Development Packs** submenu.
- **Install from File...** opens the picker (`browseThen`, `*.rppack`), awaits `installPack(path)` and shows the
  answer as a notice (`pending.kind === "notice"`). A Now install's re-resolve and registry commit redraw the page.
- **Remove** and **Keep** call `removePack`/`keepPack` and show a refusal as a notice; success just redraws the row.
- **Development Packs** lists the saved folders (`DevelopmentRow`), each opening to its status, its reason and
  **Remove from List** (saved at once, effective at the next launch, since native code is never unloaded; the row's
  status says so). **Add Folder...** picks a directory, saves it, then calls `loadPackNow(dir)`; a folder whose load
  is refused stays saved and shows why, so a developer fixes the build and relaunches.
- **The Missing Packs notice** gains **Install from File...** above OK, through the same install-and-notice function;
  a Now install resolves the placeholders by M3's re-resolve.
- **Both hosts show it.** The plugin and the standalone share the data root and `config.json`, and the editor's idle
  poll already carries a live load's parameter map and latency to the DAW. A live load reaching the plugin's other
  instances stays M5d's.

## 4. The CLI

`pack keep <id>`: answers "kept <id>" or the refusal, exit 1. `pack`'s help and the recorded help and index update.

## 5. Tests

- **Native (Catch2, `retroplug-packs-test` and the backend's):** `keepPack` on a marked pack, an unmarked one, an
  unknown id and with no `state.json`; `__rp_packState`'s `license` and `source`; `__rp_packRefusals`'s `dir`;
  `developmentPacks()` on no file, bad JSON, wrong types, a relative entry, a non-string entry and a good list
  (through `RETROPLUG_USER_CONFIG_DIR`).
- **TS (vitest):** `packSettingsRows` for every status and action, development rows matched by folder (and the
  unmatched case), `listingOf`'s `installed`, `dir`, `license` and `source`, the answer texts, the user-config field's
  default and round trip, and `addDevelopmentPack`'s no-op for a listed folder.
- **UI tier (`test:ui:packs`, Mesen and BlipToaster loaded as packs):**
  - Settings > Packs shows both loaded with licence and source;
  - Install from File... on a fixture archive answers Now and the new row appears;
  - installing the archive of a loaded id answers Restart and the row turns `warn`;
  - Remove then Keep round-trips the row;
  - Add Folder... loads a fixture development pack live and saves it to `config.json`; Remove from List takes it out
    of the file;
  - the Missing Packs notice's button installs the missing pack and the placeholder becomes a system.
  Each test installs into a scratch data root (`RETROPLUG_PACKS_DIR`) and a scratch config dir.
- **A launch reads the list:** a plugin-tier or native case that a `config.json` naming a fixture development folder
  loads it through `ensureLaunchPacks(developmentPacks())`, and that the CLI does not.
- **CLI:** `pack keep` in `test/cli/pack-tool.test.ts` and the harness's pack mode section.

## 6. Not in M4b

Downloads, the index and signing (parts 4 and 5); `pack dev` verbs in the CLI; a live load reaching every plugin
instance in a module set and two processes installing at once (M5d); a render job's refusals in Settings (they stay
its console lines).

## 7. Docs

spec/02's packs section (`keepPack`, the hooks' new fields, the launch reading `packs.development`), spec/03 (the
Settings > Packs page, `packSettings`), spec/05 (the `packs` field of `config.json`), spec/09 (`pack keep`), the
loading design's "Built (M4b)" notes, the README's pack paragraph, and spec/07: M4b's item deleted, the M4a open items
this closes deleted, and M4b's own open questions added.
