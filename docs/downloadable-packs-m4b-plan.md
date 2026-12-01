# Downloadable packs M4b: Settings > Packs and the Development packs list. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Settings > Packs lists every pack with its version, licence, source and status, installs a `.rppack` from a
file, removes an installed pack at the next launch and keeps one marked for removal. Its Development Packs list saves
development folders in `config.json`, loads a new one now and is loaded by every app host's next launch. The Missing
Packs notice offers Install from File....

**Architecture:**
- **Native, additive.**
  - `keepPack` clears a pack's removal under the one `state.lock` hold, as the `__rp_packKeep` hook.
  - `__rp_packState`'s loaded entries carry `license` and `source`, and `__rp_packRefusals` carries each refusal's
    folder (`dir`).
  - `developmentPacksFrom` (new, `host/packs/DevelopmentPacks`) reads `packs.development` out of `config.json`'s text.
  - `settingsDevelopmentPacks()` reads the user's `config.json`, and `ensureAppLaunchPacks()` loads the launch packs
    with them. The plugin, the standalone, `retroplug-sdl` and the UI test harness call it; the CLI keeps
    `ensureLaunchPacks(--pack folders)`.
- **The TS model.**
  - `UserConfig.packs.development` is the saved list. `UserConfigStore` gains `addDevelopmentPack` and
    `removeDevelopmentPack`.
  - `keepPack()` joins `removePack()`.
  - The listing's rows carry `dir`, `license`, `source` and `installed`, and the listing carries every refused folder
    (`folders`).
  - `src/packs/packSettings.ts` (new, pure) turns the listing and the saved list into the page's rows and every
    answer's notice text.
- **The UI.**
  - `ui/app/packActions.ts` (new) runs the actions: install, add folder, remove, keep, remove from the list. Each async
    one ends in a notice. It also caches the listing per pack-status revision.
  - `ui/screens/menu/packsMenu.ts` (new) maps the page to menu rows. `settingsChildren` adds the `Packs` submenu.
  - `MenuContext.notify` and `ProjectModals.notify` raise the notices, and the Missing Packs notice gains Install from
    File....
  - App re-renders when the pack status moves (`usePackStatusRevision`).

**Tech Stack:**
- C++20 (`host/packs/`, `host/js/PackLoaderCore.cpp`, `host/rpc/HostRpcService`, the host call sites) and
  reflect-cpp's `rfl::Generic` (through `graph/CanonicalJson.hpp`'s `parseJson`).
- TypeScript (`src/packs/`, `src/userConfig*.ts`, `ui/app/`, `ui/screens/menu/`, `cli/sessions/pack.ts`).
- The test tiers: Catch2, the pure tier, the UI tier (`run-ui-tests.mjs`), and `tools/run-cli-ts-tests.sh`.

---

## Where this sits

Part 1 of [the loading design](downloadable-packs-loading-design.md) is built in milestones. M4b's design is
[docs/downloadable-packs-m4b-design.md](downloadable-packs-m4b-design.md), and this plan builds it.

**Done:**
- M1;
- M2a to M2f;
- M3;
- M4a ([its plan](downloadable-packs-m4a-plan.md), pushed and CI green as run 46461229608);
- M5a, M5b, M5c;
- the CLI on a pack.

**Left after this plan:** M5d (the plugin's two instances, Node, concurrency, the sanitizer legs).

**The user's decisions (2026-11-30 and 2026-12-01), from the design:**
1. The page is a submenu of the Settings menu tree, not a screen of its own.
2. The Development packs list lives in `config.json`, a shell-owned field that native reads at launch.
3. A pack marked for removal can be kept.
4. The Missing Packs notice gains Install from File...; downloads are parts 4 and 5.

**What exists (read before starting).** Paths are relative to `packages/native/` for C++ and `packages/retroplug/`
for TS unless they start with `tools/`, `cmake/`, `spec/` or `docs/`.

*Native:*
- `src/host/packs/PackInstall.hpp`/`.cpp`:
  - `installPack`, `removePack(roots, id, table, why)` (line 159) and `loadInstalledNow`.
  - `refuse(why, reason)` (anonymous namespace) answers false.
  - `removePack` updates only when `state.json` exists, and refuses an id it does not name, with a development pack's
    own wording (line 178: "from --pack or RETROPLUG_PACK_PATH").
- `src/host/packs/PackState.hpp`:
  - `updatePackState(dataRoot, change, why)`: `change` returns false to write nothing, and the call still answers true.
  - `InstalledPack{id, active, pending, remove}` and `PackState::find`.
- `src/host/js/PackLoaderCore.cpp`:
  - `jsonString`, and `answer(ctx, arg, what, body)` (catches every C++ exception into `{"refused": ...}`).
  - `packRemove` (line 276), `packState` (line 292), `packRefusals` (line 186) and `installGlobals` (line 341, the
    `refusals` block).
  - `utf8Path(arg)`: a C string as a path.
- `src/host/packs/PackCandidate.hpp`: `PackRefusal{id, dir, reason, needsUpdate}`.
- `src/host/packs/PackManifest.hpp`: `license` and `source` are required strings.
- `src/host/packs/PackDirs.hpp`: `displayPath(p)` and `normalisedDir(dir)` (lexically normal, no trailing separator;
  the table stores every folder this way).
- `src/host/packs/ProcessPacks.hpp`/`.cpp` (in `retroplug-backend`): `processPacks()` and `ensureLaunchPacks(devDirs)`
  (`std::call_once`; only the first call's folders are used).
- `src/host/rpc/HostRpcService.cpp` line 27: `resolveConfigDir()` in an anonymous namespace (`RETROPLUG_USER_CONFIG_DIR`
  overrides it), behind `HostRpcService::configDir()`.
- `graph/CanonicalJson.hpp` (`packages/node-sdk/native/src/graph/`, on `retroplug-packs`' include path through
  `retroplug-graph`): `rp::graph::parseJson(std::string_view)` answers `rfl::Result<rfl::Generic>`. `PackManifest.cpp`
  line 589 shows the `to_object()` / `get(key)` / `to_array()` walk.
- **The launch call sites:**
  - `plugin/PluginDSP.cpp` lines 97 (`LaunchPacksFirst`) and 463 (`bootControlPlane`);
  - `plugin/PluginUI.cpp` line 265 (the editor's fallback);
  - `sdl/app.hpp` line 177 and `sdl/main.cpp` line 46;
  - `test/ui/UiHarness.hpp` line 61 and `test/ui/UiHarness.cpp` line 70;
  - `cli/main.cpp` line 262 (`ensureLaunchPacks(launch.packDirs)`), and `src/main.cpp` line 112 (the native test host).
- **The tests:**
  - `test/packs/PackInstall.test.cpp`: `archiveOf(tmp, id, version)`, `entryOf(root, id)` and `snapshot(root)`.
    `TEST_CASE` "the install, remove and state hooks answer JSON ..." (line 333) drives the hooks over a
    `BareRuntime`.
  - `test/packs/PackTestSupport.hpp`: `TempDir` (`path()`, `roots()`) and `ScopedEnv(name, value)`.
  - `test/plugin/PackModules.test.cpp` lines 140-162 pin `__rp_packRefusals()`'s JSON.
  - `cmake/tests.cmake` line 240: `retroplug-packs-test`'s `SOURCES`.

*TS:*
- `src/packs/refusals.ts`: `NativeRefusal`, `nativeRefusals()` (a map by id, the last wins),
  `forgetNativeRefusals()`, `subscribePackStatus(listener)` and `packStatusChanged()`.
- `src/packs/packListing.ts`: `InstalledEntry`, `LoadedEntry`, `NativePackState`, `PackRow`, `PackListing`,
  `listingOf(state, native, ts, engine)` and `packListing()`.
- `src/packs/installPack.ts`: `installPack(file, builders?)` and `removePack(id)`, which never reject.
- `src/packs/loadPackNow.ts`: `loadPackNow(dir, builders?)` answers `{loaded} | {refused}`.
- **The user config:**
  - `src/userConfig.ts`: `UserConfig`, `userConfigSchema` (zod), `DEFAULT_USER_CONFIG` and `CORE_CONFIG_KEYS`.
  - `src/userConfigSerialization.ts`: `configFileShape(model)` writes the shell's fields in a fixed order, so a file
    this build reads and writes back keeps its bytes.
  - `src/userConfigStore.ts`: `apply(fn)` answers `"written" | "unchanged" | "refused"` (refused: the read-only latch
    a newer file sets, or a failed write). `update(fn)` is `apply(...) === "written"`.
  - `src/contributions/appRegistries.ts` line 26: `SHELL_CONFIG_KEYS`, which `test/config/config-sections.test.ts`
    holds to `CORE_CONFIG_KEYS`, and whose text `test/packages/packages-generator.test.ts` line 343 pins.
- `cli/sessions/pack.ts`: `formatListing` and its `noteOf`.
- `@retroplug/core/path` (`src/pathUtil.ts` re-exports it): `basename`, `dirname` and `shortenMiddle`.

*UI:*
- `ui/screens/menu/menuDefs.ts`:
  - `MenuContext` (line 69);
  - `hostOf(ctx)` (a `UiHost`, with `dialogs.browse(opts)`);
  - `settingsChildren(ctx)` (line 1174): `const host = hostOf(ctx)` at line 1195, and the bindings separator
    `set-sep-bindings` at line 1219.
- `@retroplug/ui/menu` (`packages/ui/ts/menu/`): `MenuItem` (with `warn`), and the builders `action`, `infoRow`,
  `submenu(id, label, children, onOpen?)`, `separator` and `button`.
- **The project modals:**
  - `ui/app/projectModals.ts`: `PendingModal` (`notice`, `missingPacks`), `ProjectModalHandlers` and
    `buildProjectModal`. The Missing Packs notice's rows are the packs, "Kept and saved unchanged" and OK, and the
    cursor opens on OK (`test/menu/project-modals.test.ts` line 78 holds that: the first button is the safe one).
  - `ui/app/useProjectModals.ts`: `setPending`, `notices` (a `NoticeQueue`), and the `ProjectModals` it answers.
- `ui/App.tsx` line 346: the `MenuContext` App builds (`newProject: modals.newProject`, ...).
- `test/menu/recorded-trees.test.ts`: every case's menu tree is held to `test/menu/recorded-matrix.json`.
  `RP_MENU_MATRIX_UPDATE=<case>[,<case>...] pnpm test menu/recorded-trees` re-records the named cases.
- **The UI tier:**
  - `scripts/run-ui-tests.mjs`: `runOne` makes a scratch `cfgDir` and `romsDir` per test (lines 151-180), and runs the
    host with `RETROPLUG_USER_CONFIG_DIR=cfgDir` and `RETROPLUG_PACKS_DIR=cfgDir/packs` (line 222).
    `fixtureFolder(id)` is a fixture pack's staged folder.
  - A UI test stubs the next file dialog by setting `globalThis.__rp_openFileBrowser` to call
    `globalThis.__rp_onFileBrowserResult(path)` (`test-ui/recent-hotkeys.test.ts` line 17).
  - `navTo`, `ui.findByText` and `ui.findByTextContaining` come from `ui-harness`, and a submenu row's text ends in
    " >".
- **The TS fixture pack** (`build/packs/tsfix/1.0.0`, staged by `retroplug-ts-fixture-packs`):
  - name "TS fixture pack", licence MIT, source `packages/native/test/packs/ts-fixture`;
  - halves `app` (a `tsfix` feature role) and `ui` (the start menu's "TS Fixture Row"); it requires nothing.
- `tools/run-cli-ts-tests.sh` section 10 (line 933): `$PACKS`, `$TMP`, `check`, `contains` and `absent`.

## Decisions this plan makes

**What changes from the design:**
- **No `pack keep` in the CLI.** Every CLI launch settles `state.json` (`loadLaunchPacks` settles before it reads), so
  a removal marked by an earlier run is already applied when a later `pack keep` reads the file. A keep therefore
  happens in a process that has not launched since the remove: the one that removed, or another app host already
  running. The native `keepPack`, its hook and `keepPack()` in TS are built, and Settings > Packs uses them.
- **The Missing Packs notice's Install from File... comes after OK, not above it.** The notice opens on its first
  button, which must be the safe one (`project-modals.test.ts`). A stray Enter must not open a file dialog.

**Native:**
- **`keepPack` refuses three ways:** an id `state.json` does not name ("pack X is not installed", with no `state.json`
  nothing is created, as `removePack`), and one not marked for removal ("pack X is not marked for removal"). A pending
  version the remove cleared is not restored.
- **The removal refusal for a development pack** now names all three places a development pack comes from:
  "(<dir>, from --pack, RETROPLUG_PACK_PATH or Settings > Packs > Development Packs), not an installed one: take it off
  the pack path or the Development Packs list".
- **`developmentPacksFrom` is pure and in `retroplug-packs`.** Reading the file is `settingsDevelopmentPacks()` in
  `ProcessPacks.cpp` (`retroplug-backend`, where the config folder is resolved). `resolveConfigDir` becomes the public
  free function `resolveUserConfigDir()` in `HostRpcService.hpp`.
- **`ensureAppLaunchPacks()` has its own `call_once`**, so `config.json` is read once a process. Only the first launch
  call's folders count, as before.

**TS:**
- **`packs` is written to `config.json` only once it lists a folder.** A file that never had one reads and writes back
  byte for byte (`config-sections.test.ts` holds a pre-section file to that), and removing the last folder drops the
  key.
- **A development folder is matched by `folderKey`.** Backslashes become `/`, repeated separators collapse, `.`
  segments go, and `..` steps up; there is no case folding and no symlink resolution. Native stores `normalisedDir`,
  which is lexical too.
- **The listing is cached per pack-status revision.** `packStatusChanged()` bumps a revision (`packStatusRevision()`).
  Opening the Packs submenu and each finished install or folder add drop the cache. So `__rp_packState` (a
  `state.json` read) runs when the page could have changed, not at every App render, which builds the start menu while
  the project is empty.
- **Every async action ends in a notice:** Install from File... (Now, Restart, or refused) and Add Folder... (loaded,
  or refused). Remove, Keep and Remove from List show a notice only when refused; otherwise the row changes.
- **Add Folder... takes a picked `pack.json`'s folder.** On Windows a folder picker opens a file dialog
  (`FileBrowserOpts.directory`), so picking the folder's `pack.json` is how a Windows user names it.
- **The listing additions are optional fields**: `dir`, `license` and `source` (loaded rows), `installed` (a
  development row of an id `state.json` names), `dir` on a refused development row, and `folders` on the listing (only
  when a refusal has a folder). `pack list --json` prints them; `formatListing` adds a note for `installed`.

**UI:**
- **The page's rows:**
  - a pack row is a submenu `set-pack-<id>`, labelled "<name or id> <version> - <status>" and `warn` unless it is
    loaded with nothing waiting;
  - its children are info rows (`Status:`, `Version:`, `Licence:`, `Source:`, `From:`, `Reason:`, `Installed:`,
    `Next launch:`), then "Remove at Next Launch" or "Keep";
  - with no packs, the page shows "(No Packs)";
  - an unreadable `state.json` shows a `warn` info row with the reason.
- **The Development Packs submenu** (`set-packs-dev`) lists `set-packs-dev-<n>`, labelled
  "<folder, shortened to 36> - <status>" with `Folder:`, `Pack:`, `Status:` and `Reason:` rows and "Remove from List",
  then "Add Folder...".
- **Actions close the menu** (the menu's default for an action row), so a test reopens Settings > Packs after each one.

**What does not change:**
- **No API level bump.** Nothing a pack links or imports changes.
- **`USER_CONFIG_SCHEMA` stays 3** and `kPackStateVersion` stays 1: `packs` is additive.

## File structure

| File | Change |
|---|---|
| `packages/native/src/host/packs/PackInstall.hpp`, `.cpp` | `keepPack`; the development pack refusal's wording |
| `packages/native/src/host/packs/DevelopmentPacks.hpp`, `.cpp` (new) | `developmentPacksFrom` |
| `packages/native/src/host/js/PackLoaderCore.cpp`, `.hpp` | `__rp_packKeep`; `license`, `source` in `__rp_packState`; `dir` in `__rp_packRefusals` |
| `packages/native/src/host/rpc/HostRpcService.hpp`, `.cpp` | `resolveUserConfigDir()` public |
| `packages/native/src/host/packs/ProcessPacks.hpp`, `.cpp` | `settingsDevelopmentPacks`, `ensureAppLaunchPacks` |
| `packages/native/CMakeLists.txt` | `DevelopmentPacks.cpp` in `retroplug-packs` |
| `packages/native/plugin/PluginDSP.cpp`, `PluginUI.cpp`, `sdl/app.hpp`, `sdl/main.cpp`, `test/ui/UiHarness.hpp`, `.cpp` | `ensureAppLaunchPacks()` |
| `packages/native/cmake/tests.cmake` | `DevelopmentPacks.test.cpp` |
| `packages/native/test/packs/PackInstall.test.cpp`, `DevelopmentPacks.test.cpp` (new) | `[packs-install]`, `[packs-devlist]` |
| `packages/native/test/plugin/PackModules.test.cpp` | the refusal JSON's `dir` |
| `packages/retroplug/src/packs/refusals.ts` | `dir`, `nativeRefusalList`, `packStatusRevision` |
| `packages/retroplug/src/packs/packListing.ts` | the row and listing fields |
| `packages/retroplug/src/packs/installPack.ts` | `keepPack` |
| `packages/retroplug/src/packs/packSettings.ts` (new) | the page model, `folderKey`, the notice texts |
| `packages/retroplug/src/userConfig.ts`, `userConfigSerialization.ts`, `userConfigStore.ts`, `contributions/appRegistries.ts` | `packs.development` |
| `packages/retroplug/cli/sessions/pack.ts` | the `installed` note |
| `packages/retroplug/ui/app/packActions.ts`, `usePackStatus.ts` (new) | the actions, the cache, the re-render |
| `packages/retroplug/ui/screens/menu/packsMenu.ts` (new), `menuDefs.ts` | the page's rows, `MenuContext.notify` |
| `packages/retroplug/ui/app/projectModals.ts`, `useProjectModals.ts`, `ui/App.tsx` | `notify`, the notice's install |
| `packages/retroplug/test/packs/pack-listing.test.ts`, `install-pack.test.ts`, `pack-settings.test.ts` (new), `pack-actions.test.ts` (new) | pure cases |
| `packages/retroplug/test/config/user-config.test.ts`, `test/packages/packages-generator.test.ts`, `test/cli/pack-tool.test.ts` | pure cases |
| `packages/retroplug/test/menu/packs-menu.test.ts` (new), `project-modals.test.ts`, `recorded-matrix.json`, `recorded-trees.test.ts` | the menu |
| `packages/retroplug/scripts/run-ui-tests.mjs`, `test-ui/packs-settings.test.ts`, `packs-missing-install.test.ts`, `packs-development.test.ts`, `packs-development-launch.test.ts` (new) | the UI tier |
| `tools/run-cli-ts-tests.sh` | the CLI ignores the saved list |
| `spec/02`, `spec/03`, `spec/05`, `spec/07`, `spec/09`, the loading design, this plan | docs |

---

### Task 1: Native: `keepPack`, `__rp_packKeep`, and the hooks' licence, source and folder

**Files:**
- Modify: `packages/native/src/host/packs/PackInstall.hpp`, `PackInstall.cpp`
- Modify: `packages/native/src/host/js/PackLoaderCore.cpp`, `PackLoaderCore.hpp`
- Test: `packages/native/test/packs/PackInstall.test.cpp`, `packages/native/test/plugin/PackModules.test.cpp`

- [ ] **Step 1: Write the failing tests.** In `test/packs/PackInstall.test.cpp`, after the case "a removed pack's
  folder goes at the next launch once nobody holds it", add:

```cpp
TEST_CASE("a keep cancels a remove, and refuses an unmarked, an unknown or an uninstalled id", "[packs-install]") {
    TempDir tmp;
    PackTable table(rp::graph::productPackages(), tmp.roots().data);
    std::string why;
    REQUIRE(installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why));
    CHECK_FALSE(keepPack(tmp.roots(), "instfix", &why));
    CHECK(why == "pack instfix is not marked for removal");

    REQUIRE(removePack(tmp.roots(), "instfix", table, &why));
    REQUIRE(keepPack(tmp.roots(), "instfix", &why));
    const auto e = entryOf(tmp.roots().data, "instfix");
    REQUIRE(e);
    CHECK_FALSE(e->remove);
    CHECK(e->active == "1.0.0");

    CHECK_FALSE(keepPack(tmp.roots(), "nothere", &why));
    CHECK(why == "pack nothere is not installed");
    TempDir fresh;
    CHECK_FALSE(keepPack(fresh.roots(), "nothere", &why));
    CHECK(why == "pack nothere is not installed");
    CHECK_FALSE(fs::exists(fresh.roots().data));  // a refused keep creates nothing
}

TEST_CASE("a kept pack's folder stays at the next launch", "[packs-install]") {
    TempDir tmp;
    std::string why;
    {
        PackTable table({}, tmp.roots().data);
        REQUIRE(installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why));
        REQUIRE(removePack(tmp.roots(), "instfix", table, &why));
        REQUIRE(keepPack(tmp.roots(), "instfix", &why));
    }
    REQUIRE(settlePackState(tmp.roots().data, &why));
    CHECK(entryOf(tmp.roots().data, "instfix"));
    CHECK(fs::exists(tmp.roots().data / "instfix" / "1.0.0" / "pack.json"));
}

TEST_CASE("the keep hook answers JSON, and the state hook carries each loaded pack's licence and source",
          "[packs-install]") {
    TempDir tmp;
    ScopedEnv data("RETROPLUG_PACKS_DIR", tmp.roots().data.string());
    ScopedEnv cache("RETROPLUG_PACKS_CACHE_DIR", tmp.roots().cache.string());
    PackTable table({}, tmp.roots().data);
    BareRuntime rt;
    rp::host::installPackGlobals(rt.ctx, table, nullptr, 0, true);
    const auto call = [&](const std::string& expr) {
        return rt.eval("globalThis.__pt = " + expr + ";", JS_EVAL_TYPE_GLOBAL);
    };
    const std::string file = archiveOf(tmp, "instfix", "1.0.0").generic_string();
    REQUIRE_THAT(call("__rp_packInstall('" + file + "')"), ContainsSubstring(R"("takesEffect":"now")"));
    CHECK_THAT(call("__rp_packState()"),
               ContainsSubstring(R"("overridesInstalled":false,"license":"MIT","source":"packages/native/test/packs"})"));
    CHECK(call("__rp_packKeep('instfix')") == R"({"refused":"pack instfix is not marked for removal"})");
    CHECK(call("__rp_packRemove('instfix')") == R"({"removed":"instfix"})");
    CHECK(call("__rp_packKeep('instfix')") == R"({"kept":"instfix"})");
    CHECK_THAT(call("__rp_packState()"), ContainsSubstring(R"({"id":"instfix","active":"1.0.0"})"));
}
```

In the same file, update the existing cases to the new text:
- In "a remove waits for the next launch, ...", replace `CHECK_THAT(why, ContainsSubstring("--pack or RETROPLUG_PACK_PATH"));`
  with `CHECK_THAT(why, ContainsSubstring("--pack, RETROPLUG_PACK_PATH or Settings > Packs > Development Packs"));`.
- In "the install, remove and state hooks answer JSON ...", replace
  `ContainsSubstring(R"("origin":"installed","overridesInstalled":false})")` with
  `ContainsSubstring(R"("origin":"installed","overridesInstalled":false,)")`.

In `test/plugin/PackModules.test.cpp`, the refusal list now carries each folder:

```cpp
    CHECK(readString(rt, "globalThis.__rp_packRefusals()") ==
          R"([{"id":"pmold","reason":"pack pmold is built for API level 1","dir":"/packs/pmold/1.2.0","version":"1.2.0",)"
          R"("needsUpdate":true},)"
          R"({"id":"pmplain","reason":"pack pmplain has no library","dir":"/dev/pmplain","needsUpdate":false}])");
```

and in "the refusal list escapes a control character in a reason":

```cpp
    CHECK(readString(rt, "globalThis.__rp_packRefusals()") ==
          R"json([{"id":"pmctl","reason":"a\u000ab\u0009\"c\"\\d","dir":"/dev/pmctl","needsUpdate":false}])json");
```

Rename the first case to "the refusal list carries each refusal's reason, its folder, the folder's version and its
API-level flag".

- [ ] **Step 2: Run them to see them fail.**

Run: `cmake --build build --target retroplug-packs-test retroplug-plugin-test -j$(nproc)`
Expected: a compile error, `keepPack` is not declared.

- [ ] **Step 3: Implement `keepPack`.** In `PackInstall.hpp`, after `removePack`:

```cpp
// `id`'s removal at the next launch cancelled, as Settings > Packs' Keep does (docs/downloadable-packs-m4b-design.md
// section 1). An id state.json does not name, or one not marked for removal, is refused; with no state.json nothing is
// created. A pending version the remove cleared is not restored. Every launch settles, so a keep reaches a removal only
// in a process that has not launched since it was marked.
bool keepPack(const PackRoots& roots, const std::string& id, std::string* why);
```

In `PackInstall.cpp`, change `removePack`'s development-pack refusal and add `keepPack` after it:

```cpp
    if (const LoadedPack* loaded = table.find(id); loaded && loaded->origin == PackOrigin::Development)
        return refuse(why, "pack " + id + " is a development pack (" + displayPath(loaded->dir) +
                               ", from --pack, RETROPLUG_PACK_PATH or Settings > Packs > Development Packs), not an "
                               "installed one: take it off the pack path or the Development Packs list");
    return refuse(why, "pack " + id + " is not installed");
}

bool keepPack(const PackRoots& roots, const std::string& id, std::string* why) {
    std::error_code existsEc;
    if (roots.data.empty() || !fs::exists(roots.data / "state.json", existsEc))
        return refuse(why, "pack " + id + " is not installed");
    enum class Found { No, NotMarked, Kept } found = Found::No;
    const bool ok = updatePackState(
        roots.data,
        [&](PackState& s) {
            InstalledPack* e = s.find(id);
            if (!e) return false;
            if (!e->remove) {
                found = Found::NotMarked;
                return false;
            }
            found = Found::Kept;
            e->remove = false;
            return true;
        },
        why);
    if (!ok) return false;
    if (found == Found::No) return refuse(why, "pack " + id + " is not installed");
    if (found == Found::NotMarked) return refuse(why, "pack " + id + " is not marked for removal");
    return true;
}
```

- [ ] **Step 4: The hooks.** In `PackLoaderCore.cpp`:

After `packRemove`, add:

```cpp
// `id`'s removal at the next launch cancelled (host/packs/PackInstall's keepPack): {"kept": id} or {"refused": reason}.
JSValue packKeep(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    if (argc < 1) return JS_ThrowTypeError(ctx, "__rp_packKeep(id) takes a pack id");
    const char* id = JS_ToCString(ctx, argv[0]);
    if (!id) return JS_EXCEPTION;
    return answer(ctx, id, "the keep", [&]() -> std::string {
        std::string why;
        if (!packs::keepPack(packs::defaultPackRoots(), id, &why)) return "{\"refused\":" + jsonString(why) + "}";
        return "{\"kept\":" + jsonString(id) + "}";
    });
}
```

In `packState`, each loaded entry ends with its licence and source:

```cpp
                          "\",\"overridesInstalled\":" + (p->overridesInstalled ? "true" : "false") +
                          ",\"license\":" + jsonString(p->manifest.license) +
                          ",\"source\":" + jsonString(p->manifest.source) + "}";
```

and its comment says so: "every pack the table loaded ("loaded": id, name, version, folder, origin, overridesInstalled,
license, source; native-only ones included, ...)".

In `packRefusals`, the folder comes after the reason:

```cpp
            const std::string dir =
                r.dir.empty() ? std::string() : ",\"dir\":" + jsonString(packs::displayPath(r.dir));
            out += std::string(first ? "" : ",") + "{\"id\":" + jsonString(r.id) + ",\"reason\":" +
                   jsonString(r.reason) + dir + version + ",\"needsUpdate\":" + (r.needsUpdate ? "true" : "false") +
                   "}";
```

and its comment: "each pack's id, reason, its folder (when it has one), the folder's version when it is
<id>/<version>, ...".

In `installGlobals`, after `__rp_packRemove`:

```cpp
            JS_DefinePropertyValueStr(ctx, global, "__rp_packKeep",
                                      JS_NewCFunction(ctx, packKeep, "__rp_packKeep", 1), 0);
```

Add `__rp_packKeep` to every list of the hooks in `PackLoaderCore.cpp`'s and `PackLoaderCore.hpp`'s comments
(`grep -n "__rp_packRemove" packages/native/src/host/js/PackLoaderCore.*` finds them).

- [ ] **Step 5: Run the tests.**

Run: `cmake --build build --target retroplug-packs-test retroplug-plugin-test -j$(nproc) && build/bin/retroplug-packs-test "[packs-install]" && build/bin/retroplug-plugin-test "[pack-modules]"`
Expected: all pass.

- [ ] **Step 6: Commit.**

```bash
git add packages/native/src/host/packs/PackInstall.hpp packages/native/src/host/packs/PackInstall.cpp packages/native/src/host/js/PackLoaderCore.cpp packages/native/src/host/js/PackLoaderCore.hpp packages/native/test/packs/PackInstall.test.cpp packages/native/test/plugin/PackModules.test.cpp
git commit -m "packs: keepPack and __rp_packKeep; the pack state's licence and source, and each refusal's folder"
```

---

### Task 2: Native: the saved Development packs, read at an app host's launch

**Files:**
- Create: `packages/native/src/host/packs/DevelopmentPacks.hpp`, `DevelopmentPacks.cpp`
- Create: `packages/native/test/packs/DevelopmentPacks.test.cpp`
- Modify: `packages/native/CMakeLists.txt`, `packages/native/cmake/tests.cmake`
- Modify: `packages/native/src/host/rpc/HostRpcService.hpp`, `HostRpcService.cpp`
- Modify: `packages/native/src/host/packs/ProcessPacks.hpp`, `ProcessPacks.cpp`
- Modify: `packages/native/plugin/PluginDSP.cpp`, `PluginUI.cpp`, `packages/native/sdl/app.hpp`, `sdl/main.cpp`,
  `packages/native/test/ui/UiHarness.hpp`, `UiHarness.cpp`

- [ ] **Step 1: Write the failing test.** Create `test/packs/DevelopmentPacks.test.cpp`:

```cpp
// Settings > Packs' saved Development packs (docs/downloadable-packs-m4b-design.md section 1): config.json's
// packs.development, read by an app host's launch. Native reads that one field, whatever the file's schemaVersion, and
// anything it cannot use reads as no folders or is skipped with a reason.
//
// Run via `build/bin/retroplug-packs-test "[packs-devlist]"`.

#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_string.hpp>

#include <filesystem>
#include <fstream>
#include <string>
#include <vector>

#include "PackTestSupport.hpp"
#include "host/packs/DevelopmentPacks.hpp"
#include "host/packs/ProcessPacks.hpp"

namespace fs = std::filesystem;
using Catch::Matchers::ContainsSubstring;
using namespace rp::host::packs;
using namespace rp::host::packs::test;

namespace {

// An absolute folder spelled with '/', so the JSON needs no escaping on Windows either.
std::string folder(const TempDir& tmp, const std::string& name) { return (tmp.path() / name).generic_string(); }

std::string config(const std::string& development) {
    return R"({"schemaVersion":3,"defaultZoom":3,"packs":{"development":)" + development + "}}";
}

}  // namespace

TEST_CASE("config.json's development folders are read in order", "[packs-devlist]") {
    TempDir tmp;
    const std::string a = folder(tmp, "a"), b = folder(tmp, "b");
    std::vector<std::string> skipped;
    const auto dirs = developmentPacksFrom(config("[\"" + a + "\",\"" + b + "\"]"), &skipped);
    REQUIRE(dirs.size() == 2);
    CHECK(dirs[0].generic_string() == a);
    CHECK(dirs[1].generic_string() == b);
    CHECK(skipped.empty());
}

TEST_CASE("a config.json with no usable list reads as no folders", "[packs-devlist]") {
    std::vector<std::string> skipped;
    CHECK(developmentPacksFrom("", &skipped).empty());
    CHECK(developmentPacksFrom("not json", &skipped).empty());
    CHECK(developmentPacksFrom("[1,2]", &skipped).empty());
    CHECK(developmentPacksFrom(R"({"schemaVersion":3})", &skipped).empty());
    CHECK(developmentPacksFrom(R"({"packs":[]})", &skipped).empty());
    CHECK(developmentPacksFrom(R"({"packs":{"development":"/one/folder"}})", &skipped).empty());
    CHECK(skipped.empty());
}

TEST_CASE("an entry that is not a string or not absolute is skipped with its reason", "[packs-devlist]") {
    TempDir tmp;
    const std::string a = folder(tmp, "a"), b = folder(tmp, "b");
    std::vector<std::string> skipped;
    const auto dirs = developmentPacksFrom(config("[\"" + a + "\",3,\"relative/dir\",\"" + b + "\"]"), &skipped);
    REQUIRE(dirs.size() == 2);
    CHECK(dirs[1].generic_string() == b);
    REQUIRE(skipped.size() == 2);
    CHECK(skipped[0] == "packs.development[1] is not a string");
    CHECK(skipped[1] == "packs.development[2] (relative/dir) is not an absolute folder");
}

TEST_CASE("a newer RetroPlug's config.json is read for the field all the same", "[packs-devlist]") {
    TempDir tmp;
    const std::string a = folder(tmp, "a");
    const auto dirs = developmentPacksFrom(R"({"schemaVersion":99,"packs":{"development":[")" + a + R"("]}})",
                                           nullptr);
    REQUIRE(dirs.size() == 1);
    CHECK(dirs[0].generic_string() == a);
}

TEST_CASE("the saved list is read from the user's config folder", "[packs-devlist]") {
    TempDir tmp;
    ScopedEnv cfg("RETROPLUG_USER_CONFIG_DIR", tmp.path().string());
    CHECK(settingsDevelopmentPacks().empty());  // no config.json
    const std::string a = folder(tmp, "a");
    std::ofstream(tmp.path() / "config.json", std::ios::binary) << config("[\"" + a + "\"]");
    const auto dirs = settingsDevelopmentPacks();
    REQUIRE(dirs.size() == 1);
    CHECK(dirs[0].generic_string() == a);
}
```

Add it to `retroplug-packs-test`'s `SOURCES` in `cmake/tests.cmake`, after `PackInstall.test.cpp`:

```cmake
             test/packs/DevelopmentPacks.test.cpp  # Settings > Packs' saved Development packs, read from config.json
```

- [ ] **Step 2: Run it to see it fail.**

Run: `cmake --build build --target retroplug-packs-test -j$(nproc)`
Expected: a compile error, `host/packs/DevelopmentPacks.hpp` not found.

- [ ] **Step 3: `developmentPacksFrom`.** Create `src/host/packs/DevelopmentPacks.hpp`:

```cpp
#pragma once

#include <filesystem>
#include <string>
#include <string_view>
#include <vector>

// Settings > Packs' saved Development packs (docs/downloadable-packs-m4b-design.md section 1): config.json's
// packs.development, the absolute version folders the shell (src/userConfig.ts) writes, which an app host's launch loads
// ahead of RETROPLUG_PACK_PATH's (ProcessPacks.hpp, ensureAppLaunchPacks). config.json is TS-owned: native reads this
// one field, whatever the file's schemaVersion, so a shape a newer RetroPlug writes fails the checks below and reads as
// no folders.
namespace rp::host::packs {

// The folders `configJson` lists, in order. Text that does not parse, or a `packs` or `development` that is not an
// object or a list, answers none; an entry that is not a string or not an absolute path is skipped, and why is added to
// *skipped when given.
std::vector<std::filesystem::path> developmentPacksFrom(std::string_view configJson, std::vector<std::string>* skipped);

}  // namespace rp::host::packs
```

Create `src/host/packs/DevelopmentPacks.cpp`:

```cpp
#include "host/packs/DevelopmentPacks.hpp"

#include <rfl.hpp>

#include "graph/CanonicalJson.hpp"

namespace rp::host::packs {

std::vector<std::filesystem::path> developmentPacksFrom(std::string_view configJson, std::vector<std::string>* skipped) {
    std::vector<std::filesystem::path> out;
    const auto skip = [&](std::string reason) {
        if (skipped) skipped->push_back(std::move(reason));
    };
    const auto whole = rp::graph::parseJson(configJson);
    if (!whole) return out;
    const auto top = whole->to_object();
    if (!top) return out;
    const auto packs = top->get("packs");
    if (!packs) return out;
    const auto packsObject = packs->to_object();
    if (!packsObject) return out;
    const auto list = packsObject->get("development");
    if (!list) return out;
    const auto items = list->to_array();
    if (!items) return out;
    for (std::size_t i = 0; i < items->size(); ++i) {
        const std::string at = "packs.development[" + std::to_string(i) + "]";
        const auto text = (*items)[i].to_string();
        if (!text) {
            skip(at + " is not a string");
            continue;
        }
        std::filesystem::path dir;
        try {
            // UTF-8 on every platform: a Windows path's wide form comes from the char8_t spelling.
            dir = std::filesystem::path(std::u8string(reinterpret_cast<const char8_t*>(text->data()), text->size()));
        } catch (...) {
            skip(at + " is not a path");
            continue;
        }
        if (!dir.is_absolute()) {
            skip(at + " (" + *text + ") is not an absolute folder");
            continue;
        }
        out.push_back(std::move(dir));
    }
    return out;
}

}  // namespace rp::host::packs
```

If `rfl::Generic`'s accessors are spelled differently in this reflect-cpp (check `rfl/Generic.hpp`), use that header's
names. `to_object`, `to_array` and `get` are what `PackManifest.cpp` line 589 uses.

In `packages/native/CMakeLists.txt`, add to `retroplug-packs` after `PackInstall.cpp`:

```cmake
    # Settings > Packs' saved Development packs, read out of config.json's text (docs/downloadable-packs-m4b-plan.md)
    src/host/packs/DevelopmentPacks.cpp
```

- [ ] **Step 4: The config folder, the read, and the app launch.**
  - In `HostRpcService.hpp`, add `#include <filesystem>` and, after the class:

```cpp
// The per-OS user config folder (config.json, bindings/), the only implementation of it: RETROPLUG_USER_CONFIG_DIR
// overrides it, which gives every test an isolated real folder. Empty when none resolves. HostRpcService::configDir
// answers it, and an app host's launch reads Settings' Development packs from it (host/packs/ProcessPacks).
std::filesystem::path resolveUserConfigDir();
```

  - In `HostRpcService.cpp`, rename the anonymous namespace's `resolveConfigDir` to `resolveUserConfigDir` and move it
    out of the namespace (its body unchanged). `HostRpcService::configDir()` returns
    `resolveUserConfigDir().string()`.
  - In `ProcessPacks.hpp`, replace `ensureLaunchPacks`' comment's "(the CLI's --pack folders; Settings'
    Development packs are M4b's)" with "(the CLI's --pack folders, or an app host's saved Development packs:
    ensureAppLaunchPacks)", and add after it:

```cpp
// Settings > Packs' saved Development packs: config.json's packs.development in the user config folder
// (resolveUserConfigDir; RETROPLUG_USER_CONFIG_DIR in a test), each entry it skips printed to stderr. No folder, no file
// or no usable list answers none.
std::vector<std::filesystem::path> settingsDevelopmentPacks();

// An app host's launch (the plugin, the standalone, retroplug-sdl, the UI test harness): ensureLaunchPacks with
// settingsDevelopmentPacks(), config.json read once a process. The CLI calls ensureLaunchPacks with its --pack folders
// instead, so a consumer's test run never loads the folders a developer saved in Settings.
void ensureAppLaunchPacks();
```

  - In `ProcessPacks.cpp`, add `#include <fstream>`, `#include <iterator>`, `#include <string>`,
    `#include "host/packs/DevelopmentPacks.hpp"`, `#include "host/packs/PackDirs.hpp"` (if not already there) and
    `#include "host/rpc/HostRpcService.hpp"`, then:

```cpp
std::vector<std::filesystem::path> settingsDevelopmentPacks() {
    const std::filesystem::path dir = resolveUserConfigDir();
    if (dir.empty()) return {};
    std::ifstream in(dir / "config.json", std::ios::binary);
    if (!in) return {};
    const std::string text((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    std::vector<std::string> skipped;
    std::vector<std::filesystem::path> out = developmentPacksFrom(text, &skipped);
    for (const std::string& why : skipped)
        std::fprintf(stderr, "[packs] %s: %s\n", displayPath(dir / "config.json").c_str(), why.c_str());
    return out;
}

void ensureAppLaunchPacks() {
    static std::once_flag once;
    std::call_once(once, [] { ensureLaunchPacks(settingsDevelopmentPacks()); });
}
```

  - Every app host's launch call becomes `rp::host::packs::ensureAppLaunchPacks();`: `plugin/PluginDSP.cpp` (both),
    `plugin/PluginUI.cpp`, `sdl/app.hpp`, `sdl/main.cpp`, `test/ui/UiHarness.hpp` and `test/ui/UiHarness.cpp`. Keep
    each line's comment. `cli/main.cpp` and `src/main.cpp` (the native test host) keep `ensureLaunchPacks`.
    `grep -rn "ensureLaunchPacks()" packages/native` should then list only `src/main.cpp`.

- [ ] **Step 5: Run the tests and build every host.**

Run: `cmake --build build --target retroplug-packs-test -j$(nproc) && build/bin/retroplug-packs-test "[packs-devlist]" && cmake --build build -j$(nproc)`
Expected: the 5 cases pass, and the full build links (the plugin, the standalone, `retroplug-sdl` when configured,
the UI harness).

- [ ] **Step 6: Commit.**

```bash
git add packages/native/src/host/packs/DevelopmentPacks.hpp packages/native/src/host/packs/DevelopmentPacks.cpp packages/native/test/packs/DevelopmentPacks.test.cpp packages/native/CMakeLists.txt packages/native/cmake/tests.cmake packages/native/src/host/rpc/HostRpcService.hpp packages/native/src/host/rpc/HostRpcService.cpp packages/native/src/host/packs/ProcessPacks.hpp packages/native/src/host/packs/ProcessPacks.cpp packages/native/plugin/PluginDSP.cpp packages/native/plugin/PluginUI.cpp packages/native/sdl/app.hpp packages/native/sdl/main.cpp packages/native/test/ui/UiHarness.hpp packages/native/test/ui/UiHarness.cpp
git commit -m "packs: an app host's launch loads the Development packs config.json saves; the CLI does not"
```

---

### Task 3: TS: the listing's new fields, `keepPack`, and the status revision

**Files:**
- Modify: `packages/retroplug/src/packs/refusals.ts`, `packListing.ts`, `installPack.ts`
- Modify: `packages/retroplug/cli/sessions/pack.ts`
- Test: `packages/retroplug/test/packs/pack-listing.test.ts`, `install-pack.test.ts`, `test/cli/pack-tool.test.ts`

- [ ] **Step 1: Write the failing tests.**

In `test/packs/pack-listing.test.ts`:
- The first two cases' loaded rows now carry their folder: add `dir: "/p/a/1.0.0"` (and `/p/b/1.0.0`,
  `/p/c/1.0.0`) to each expected loaded row.
- Add these cases:

```ts
test("a loaded row carries its folder, its licence and source, and an installed version behind a development one", () => {
  const rows = listingOf(
    { installed: [{ id: "a", active: "2.0.0" }],
      loaded: [loaded("a", "development", { license: "MIT", source: "https://example.org/a" }),
        loaded("b", "installed", { license: "", source: "" })] },
    new Map(), {}, {},
  );
  expect(rows).toEqual([
    { id: "a", name: "A", version: "1.0.0", origin: "development", status: "loaded", dir: "/p/a/1.0.0",
      license: "MIT", source: "https://example.org/a", installed: "2.0.0" },
    { id: "b", name: "B", version: "1.0.0", origin: "installed", status: "loaded", dir: "/p/b/1.0.0" },
  ]);
});

test("a refused development folder's row carries its folder, and the listing every refused folder", () => {
  const g = globalThis as Record<string, unknown>;
  g.__rp_packState = () => JSON.stringify({ installed: [], loaded: [] });
  g.__rp_packRefusals = () => JSON.stringify([
    { id: "dev", reason: "pack dev has no library", dir: "/work/dev/1.0.0", version: "1.0.0" },
    { id: "dev", reason: "a second folder of dev is refused", dir: "/work/dev2/1.0.0", version: "1.0.0" },
    { id: "state.json", reason: "state.json: newer" },
  ]);
  forgetNativeRefusals();
  const listing = packListing();
  expect(listing.rows).toEqual([{ id: "dev", version: "1.0.0", origin: "development", status: "refused",
    reason: "a second folder of dev is refused", dir: "/work/dev2/1.0.0" }]);
  expect(listing.folders).toEqual([
    { dir: "/work/dev/1.0.0", id: "dev", reason: "pack dev has no library" },
    { dir: "/work/dev2/1.0.0", id: "dev", reason: "a second folder of dev is refused" },
  ]);
  delete g.__rp_packState;
  delete g.__rp_packRefusals;
  forgetNativeRefusals();
});
```

In `test/packs/install-pack.test.ts`, import `keepPack` and `packStatusRevision`:

```ts
test("a keep answers the hook's answer, tells the status listeners and moves the revision", () => {
  expect(keepPack("x")).toEqual({ refused: "this host keeps no pack" });
  g.__rp_packKeep = (id: string) => JSON.stringify({ kept: id });
  let told = 0;
  const off = subscribePackStatus(() => told++);
  const before = packStatusRevision();
  expect(keepPack("ip-a")).toEqual({ kept: "ip-a" });
  expect(told).toBe(1);
  expect(packStatusRevision()).toBe(before + 1);
  g.__rp_packKeep = () => JSON.stringify({ refused: "pack zz is not marked for removal" });
  expect(keepPack("zz")).toEqual({ refused: "pack zz is not marked for removal" });
  expect(told).toBe(1);
  g.__rp_packKeep = () => {
    throw new Error("locked");
  };
  expect((keepPack("x") as { refused: string }).refused.startsWith("the host's keep failed: ")).toBe(true);
  off();
  delete g.__rp_packKeep;
});
```

In `test/cli/pack-tool.test.ts`'s "the listing table", add a row and its line:

```ts
      { id: "over", version: "1.0.0", origin: "development", status: "loaded", installed: "2.0.0" },
```
```ts
    "over   1.0.0    development  loaded   installed 2.0.0 waits behind it",
```

(insert the row after `gone` and the line after the `gone` line).

- [ ] **Step 2: Run them to see them fail.**

Run: `pnpm test packs/pack-listing packs/install-pack cli/pack-tool`
Expected: FAIL, on `keepPack` and `packStatusRevision` (not exported), the rows' missing `dir`, and the note.

- [ ] **Step 3: `refusals.ts`.**
  - `NativeRefusal` gains `/** The refused folder, when the refusal names one. */ readonly dir?: string;`.
  - The native read fills a list beside the map:

```ts
let native: Map<string, NativeRefusal> | null = null;
let nativeList: NativeRefusal[] = [];

function readNative(): Map<string, NativeRefusal> {
  if (!native) {
    native = new Map();
    nativeList = [];
    const hook = (globalThis as RefusalHooks).__rp_packRefusals;
    if (hook) {
      try {
        nativeList = JSON.parse(hook()) as NativeRefusal[];
        for (const r of nativeList) native.set(r.id, r);
      } catch (e) {
        console.warn(`[packs] the host's refusal list did not read: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  return native;
}

/** The native table's refusals by pack id (the last for an id wins), read once and again after a live load. */
export function nativeRefusals(): ReadonlyMap<string, NativeRefusal> {
  return readNative();
}

/** Every native refusal in the table's order, two of one id included: Settings > Packs matches a development folder to
 *  its own refusal by `dir`. */
export function nativeRefusalList(): readonly NativeRefusal[] {
  readNative();
  return nativeList;
}
```

  - `forgetNativeRefusals` also sets `nativeList = []`.
  - The revision:

```ts
let revision = 0;

/** How many times the status has moved: Settings > Packs re-reads its listing when this changes, and App re-renders on
 *  it (ui/app/usePackStatus.ts). */
export function packStatusRevision(): number {
  return revision;
}
```

    and `packStatusChanged()` does `revision++;` before `forgetNativeRefusals();`.

- [ ] **Step 4: `packListing.ts`.**
  - `LoadedEntry` gains `readonly license?: string; readonly source?: string;`.
  - `PackRow` gains:

```ts
  /** The folder it loaded from, or a refused development folder's. */
  readonly dir?: string;
  /** pack.json's licence and source, for a pack this process loaded. */
  readonly license?: string;
  readonly source?: string;
  /** The version state.json names for a development pack's id: installed, standing behind the development folder. */
  readonly installed?: string;
```

  - Add:

```ts
/** A native refusal that names a folder. */
export interface FolderRefusal {
  readonly dir: string;
  readonly id: string;
  readonly reason: string;
}
```

    and `PackListing` gains `/** Every native refusal that names a folder, when any does. */ readonly folders?: readonly FolderRefusal[];`.
  - In `listingOf`'s loaded loop, the row is:

```ts
    const e = installed.get(p.id);
    rows.push({
      id: p.id,
      name: p.name,
      version: p.version,
      origin: p.origin,
      status: reason === undefined ? "loaded" : "refused",
      ...(reason !== undefined ? { reason } : {}),
      dir: p.dir,
      ...(p.license ? { license: p.license } : {}),
      ...(p.source ? { source: p.source } : {}),
      ...(p.overridesInstalled ? { overridesInstalled: true } : {}),
      ...(p.origin === "development" && e ? { installed: e.active } : {}),
      ...waiting(p.id),
    });
```

  - In the refused-folder loop, a refusal with a folder carries it: `...(r.dir ? { dir: r.dir } : {})`.
  - `packListing()` adds the folders:

```ts
  const folders: FolderRefusal[] = nativeRefusalList()
    .filter((r) => r.dir !== undefined && r.dir !== "" && r.id !== "state.json")
    .map((r) => ({ dir: r.dir as string, id: r.id, reason: r.reason }));
  const listing: PackListing = {
    rows,
    ...(state.refused !== undefined ? { state: state.refused } : {}),
    ...(folders.length ? { folders } : {}),
  };
  return listing;
```

    importing `nativeRefusalList` from `./refusals`. Update the file's head comment: "and Settings > Packs draws
    (`src/packs/packSettings.ts`)" replaces "(M4b) draws".

- [ ] **Step 5: `keepPack`.** In `installPack.ts`:
  - `InstallHooks` gains `__rp_packKeep?: (id: string) => string;`.
  - Add `export type KeepPackResult = { readonly kept: string } | { readonly refused: string };`.
  - After `removePack`:

```ts
/** Cancel `id`'s removal at the next launch (Settings > Packs' Keep). Every launch settles, so this reaches a removal
 *  only in a process that has not launched since it was marked; the CLI has no keep for that reason. */
export function keepPack(id: string): KeepPackResult {
  const hook = hooks().__rp_packKeep;
  if (!hook) return { refused: "this host keeps no pack" };
  let answer: KeepPackResult;
  try {
    answer = JSON.parse(hook(id)) as KeepPackResult;
  } catch (e) {
    return { refused: `the host's keep failed: ${message(e)}` };
  }
  if ("kept" in answer) packStatusChanged();
  return answer;
}
```

  - The head comment's "and Settings > Packs (M4b)" becomes "Settings > Packs (ui/app/packActions.ts), which also keeps
    a pack marked for removal".

- [ ] **Step 6: The CLI's note.** In `cli/sessions/pack.ts`'s `noteOf`, after the `overridesInstalled` note:

```ts
  if (row.installed) notes.push(`installed ${row.installed} waits behind it`);
```

- [ ] **Step 7: Run the tests and the type check.**

Run: `pnpm test packs/ cli/pack-tool && pnpm typecheck`
Expected: all pass.

- [ ] **Step 8: Commit.**

```bash
git add packages/retroplug/src/packs/refusals.ts packages/retroplug/src/packs/packListing.ts packages/retroplug/src/packs/installPack.ts packages/retroplug/cli/sessions/pack.ts packages/retroplug/test/packs/pack-listing.test.ts packages/retroplug/test/packs/install-pack.test.ts packages/retroplug/test/cli/pack-tool.test.ts
git commit -m "packs: the listing's folders, licences and installed versions, keepPack, and the status revision"
```

---

### Task 4: TS: `packs.development` in `config.json`

**Files:**
- Modify: `packages/retroplug/src/userConfig.ts`, `userConfigSerialization.ts`, `userConfigStore.ts`,
  `src/contributions/appRegistries.ts`
- Test: `packages/retroplug/test/config/user-config.test.ts`, `test/packages/packages-generator.test.ts`

- [ ] **Step 1: Write the failing tests.** In `test/config/user-config.test.ts`, add:

```ts
// --- Settings > Packs' Development packs ---

test("the Development packs list defaults empty, and a file without one writes none", () => {
  expect(DEFAULT_USER_CONFIG.packs).toEqual({ development: [] });
  expect(serialized(DEFAULT_USER_CONFIG).includes('"packs"')).toBe(false);
});

test("a packs block that is not the shape reads as an empty list; non-strings are dropped", () => {
  expect(parseUserConfig(JSON.stringify({ packs: [] }))!.packs).toEqual({ development: [] });
  expect(parseUserConfig(JSON.stringify({ packs: { development: "/one" } }))!.packs).toEqual({ development: [] });
  expect(parseUserConfig(JSON.stringify({ packs: { development: ["/a", 3, "", "/b"] } }))!.packs)
    .toEqual({ development: ["/a", "/b"] });
});

test("store: a development folder is added once, written after render, and removed with the key", () => {
  const { be, store } = newStore();
  store.load();
  expect(store.addDevelopmentPack("/work/mypack/1.0.0")).toBe("written");
  expect(store.addDevelopmentPack("/work/mypack/1.0.0")).toBe("unchanged");
  expect(store.config().packs.development).toEqual(["/work/mypack/1.0.0"]);
  const text = be.readText(CONFIG)!;
  expect(JSON.parse(text).packs).toEqual({ development: ["/work/mypack/1.0.0"] });
  expect(text.indexOf('"packs"')).toBeGreaterThan(text.indexOf('"render"'));
  expect(store.removeDevelopmentPack("/work/other/1.0.0")).toBe("unchanged");
  expect(store.removeDevelopmentPack("/work/mypack/1.0.0")).toBe("written");
  expect(be.readText(CONFIG)!.includes('"packs"')).toBe(false);
});

test("store: a config.json from a newer build refuses a development folder", () => {
  const { be, store } = newStore();
  const fromTheFuture = JSON.stringify({ schemaVersion: USER_CONFIG_SCHEMA + 1 });
  be.seed(CONFIG, fromTheFuture);
  store.load();
  expect(store.addDevelopmentPack("/work/mypack/1.0.0")).toBe("refused");
  expect(be.readText(CONFIG)).toBe(fromTheFuture);
});
```

In `test/packages/packages-generator.test.ts` (line 343), the shell keys end
`"useNativeFileDialogs, packs)",` instead of `"useNativeFileDialogs)",`.

- [ ] **Step 2: Run them to see them fail.**

Run: `pnpm test config/user-config packages/packages-generator config/config-sections`
Expected: FAIL (`packs` is undefined, `addDevelopmentPack` is not a function).

- [ ] **Step 3: The model.** In `src/userConfig.ts`:

```ts
/** Settings > Packs (docs/downloadable-packs-m4b-design.md section 2): the development pack folders (absolute version
 *  folders) an app host's next launch loads, ahead of RETROPLUG_PACK_PATH's. Native reads this field at that launch
 *  (packages/native/src/host/packs/DevelopmentPacks.hpp), so its shape is held on both sides. */
export interface PackSettings {
  development: string[];
}
```

`UserConfig` gains `packs: PackSettings; // Settings > Packs' Development packs`. Beside `renderSchema`:

```ts
// A missing or garbage `packs` block reads as an empty list, and a list keeps only its non-empty strings: the same
// tolerance native's reader has.
const packsSchema = z.preprocess(
  (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}),
  z.object({
    development: z.preprocess(
      (v) => (Array.isArray(v) ? v.filter((d) => typeof d === "string" && d !== "") : []),
      z.array(z.string()),
    ),
  }),
);
```

and `userConfigSchema` gains, after `useNativeFileDialogs`:

```ts
  packs: packsSchema, // additive → no migration; written only while it lists a folder (configFileShape)
```

- [ ] **Step 4: The file shape.** In `userConfigSerialization.ts`'s `configFileShape`, after the literal `out`:

```ts
  // Settings > Packs' Development packs, only while the list holds a folder: a file that never had one reads and writes
  // back byte for byte, and removing the last folder drops the key.
  if (core.packs.development.length > 0) out.packs = { development: [...core.packs.development] };
```

In `serializeUserConfig`'s comment, "Every core schema field must appear here" gains "(packs only while it lists a
folder)".

- [ ] **Step 5: The store.** In `userConfigStore.ts`, beside `setUseNativeFileDialogs`:

```ts
  /** Settings > Packs' saved Development packs, which an app host's next launch loads. */
  developmentPacks(): string[] {
    return [...this.current.packs.development];
  }

  /** Add `dir` to the Development packs: "written", "unchanged" when it is listed already, or "refused" when
   *  config.json would not take it (a newer build's file, a failed write). */
  addDevelopmentPack(dir: string): "written" | "unchanged" | "refused" {
    return this.apply((model) => {
      const list = model.core.packs.development;
      return list.includes(dir) ? model : { ...model, core: { ...model.core, packs: { development: [...list, dir] } } };
    });
  }

  /** Take `dir` off the Development packs, as addDevelopmentPack answers. Its pack stays loaded until the next launch. */
  removeDevelopmentPack(dir: string): "written" | "unchanged" | "refused" {
    return this.apply((model) => {
      const list = model.core.packs.development;
      return list.includes(dir)
        ? { ...model, core: { ...model.core, packs: { development: list.filter((d) => d !== dir) } } }
        : model;
    });
  }
```

- [ ] **Step 6: The shell's keys.** In `src/contributions/appRegistries.ts`, `SHELL_CONFIG_KEYS` ends
  `"render", "useNativeFileDialogs", "packs"]`.

- [ ] **Step 7: Run the tests and the type check.**

Run: `pnpm test config/ packages/packages-generator && pnpm typecheck`
Expected: all pass. `config-sections.test.ts`'s pre-section file still round-trips byte for byte, and its
`SHELL_CONFIG_KEYS` case matches `CORE_CONFIG_KEYS`.

- [ ] **Step 8: Commit.**

```bash
git add packages/retroplug/src/userConfig.ts packages/retroplug/src/userConfigSerialization.ts packages/retroplug/src/userConfigStore.ts packages/retroplug/src/contributions/appRegistries.ts packages/retroplug/test/config/user-config.test.ts packages/retroplug/test/packages/packages-generator.test.ts
git commit -m "config: Settings > Packs' Development packs list (packs.development), written only while it lists one"
```

---

### Task 5: TS: the page model, `packSettings.ts`

**Files:**
- Create: `packages/retroplug/src/packs/packSettings.ts`
- Test: `packages/retroplug/test/packs/pack-settings.test.ts`

- [ ] **Step 1: Write the failing test.** Create `test/packs/pack-settings.test.ts`:

```ts
// Settings > Packs as plain data (docs/downloadable-packs-m4b-design.md section 2): a row per pack with its status,
// details and actions, a row per saved development folder matched to what loaded or was refused from it, and the
// notice each answer raises.
import { test, expect } from "@retroplug/testing";
import { developmentNotice, folderKey, installNotice, packSettingsPage } from "../../src/packs/packSettings";
import type { PackListing } from "../../src/packs/packListing";

test("folderKey: separators, trailing slashes, . and .. are spelled one way", () => {
  expect(folderKey("/a/b/")).toBe("/a/b");
  expect(folderKey("/a//b/./c/../d")).toBe("/a/b/d");
  expect(folderKey("C:\\work\\pack\\1.0.0\\")).toBe("C:/work/pack/1.0.0");
  expect(folderKey("/")).toBe("/");
  expect(folderKey("/a/..")).toBe("/");
});

const listing: PackListing = {
  rows: [
    { id: "mesen", name: "Mesen", version: "0.1.0", origin: "installed", status: "loaded", dir: "/d/mesen/0.1.0",
      license: "GPL-3.0-only", source: "https://example.org/mesen" },
    { id: "blip", name: "BlipToaster", version: "0.1.0", origin: "installed", status: "loaded", pending: "0.2.0" },
    { id: "gone", version: "1.0.0", origin: "installed", status: "loaded", remove: true },
    { id: "dev", name: "Dev", version: "1.0.0", origin: "development", status: "loaded", dir: "/work/dev/1.0.0",
      installed: "0.9.0" },
    { id: "old", version: "0.9.0", origin: "installed", status: "refused", reason: "pack old is built for API level 2",
      needsUpdate: true },
    { id: "later", version: "2.0.0", origin: "installed", status: "not loaded" },
  ],
  folders: [{ dir: "/work/broken/1.0.0", id: "broken", reason: "pack broken has no library" }],
};

test("a pack row's label, status, warning, details and actions", () => {
  const page = packSettingsPage(listing, []);
  expect(page.packs.map((p) => [p.label, p.warn, p.canRemove, p.canKeep])).toEqual([
    ["Mesen 0.1.0 - loaded", false, true, false],
    ["BlipToaster 0.1.0 - update at next launch", true, true, false],
    ["gone 1.0.0 - removed at next launch", true, false, true],
    ["Dev 1.0.0 - loaded", false, true, false],
    ["old 0.9.0 - refused", true, true, false],
    ["later 2.0.0 - not loaded", true, true, false],
  ]);
  expect(page.packs[0].details).toEqual([
    "Status: loaded", "Version: 0.1.0", "Licence: GPL-3.0-only", "Source: https://example.org/mesen", "From: installed",
  ]);
  expect(page.packs[1].details).toContain("Next launch: 0.2.0");
  expect(page.packs[2].details).toContain("Next launch: removed");
  expect(page.packs[3].details).toEqual([
    "Status: loaded", "Version: 1.0.0", "From: development folder /work/dev/1.0.0",
    "Installed: 0.9.0, behind this development folder",
  ]);
  expect(page.packs[4].details).toContain("Reason: pack old is built for API level 2");
});

test("a saved folder is matched to its loaded pack or its refusal by folder, else it is not loaded", () => {
  const page = packSettingsPage(listing, ["/work/dev/1.0.0/", "/work/broken/1.0.0", "/work/new/1.0.0"]);
  expect(page.development.map((d) => [d.label, d.id, d.status, d.warn])).toEqual([
    ["/work/dev/1.0.0/ - loaded", "dev", "loaded", false],
    ["/work/broken/1.0.0 - refused", "broken", "refused", true],
    ["/work/new/1.0.0 - not loaded", undefined, "not loaded", true],
  ]);
  expect(page.development[1].details).toEqual([
    "Folder: /work/broken/1.0.0", "Pack: broken", "Status: refused", "Reason: pack broken has no library",
  ]);
  expect(page.development[2].details).toEqual([
    "Folder: /work/new/1.0.0", "Pack: (unknown)", "Status: not loaded", "Reason: added since this launch",
  ]);
});

test("a long folder is shortened in its label and whole in its details", () => {
  const long = "/a/very/long/path/to/a/development/pack/folder/1.0.0";
  const page = packSettingsPage({ rows: [] }, [long]);
  expect(page.development[0].label.length).toBe(36 + " - not loaded".length);
  expect(page.development[0].details[0]).toBe(`Folder: ${long}`);
});

test("an unreadable state.json is the page's warning", () => {
  expect(packSettingsPage({ rows: [], state: "state.json: version 9 is newer" }, []).warning)
    .toBe("state.json: version 9 is newer");
});

test("the notices an install and a folder load raise", () => {
  expect(installNotice({ refused: "x.rppack has no pack.json at its root" }))
    .toEqual({ title: "Install Failed", body: "x.rppack has no pack.json at its root" });
  expect(installNotice({ id: "a", version: "1.0.0", dir: "/d", takesEffect: "now", load: { loaded: "a" } }))
    .toEqual({ title: "Pack Installed", body: "a 1.0.0 is installed and loaded." });
  expect(installNotice({ id: "a", version: "1.0.0", dir: "/d", takesEffect: "now", load: { refused: "it threw" } }))
    .toEqual({ title: "Pack Installed", body: "a 1.0.0 is installed, and did not load: it threw" });
  expect(installNotice({ id: "a", version: "1.0.1", dir: "/d", takesEffect: "restart", loadedVersion: "1.0.0" }))
    .toEqual({ title: "Pack Installed", body: "a 1.0.1 takes effect at the next launch (1.0.0 is loaded)." });
  expect(installNotice({ id: "a", version: "1.0.1", dir: "/d", takesEffect: "restart" }))
    .toEqual({ title: "Pack Installed", body: "a 1.0.1 takes effect at the next launch." });
  expect(developmentNotice("/w/a/1.0.0", { loaded: "a" }))
    .toEqual({ title: "Pack Loaded", body: "a is loaded from /w/a/1.0.0." });
  expect(developmentNotice("/w/a/1.0.0", { refused: "no pack.json" }))
    .toEqual({ title: "Pack Not Loaded", body: "/w/a/1.0.0 stays on the list, and did not load: no pack.json" });
});
```

- [ ] **Step 2: Run it to see it fail.**

Run: `pnpm test packs/pack-settings`
Expected: FAIL, `../../src/packs/packSettings` cannot be resolved.

- [ ] **Step 3: Write `src/packs/packSettings.ts`.**

```ts
// Settings > Packs as plain data (docs/downloadable-packs-m4b-design.md section 2): the listing (packListing.ts) and the
// saved Development packs (config.json's packs.development) turned into the page's rows, and every answer's notice
// text, so the page (ui/screens/menu/packsMenu.ts), the Missing Packs notice and their tests read one function. Pure.
import type { PackListing, PackRow } from "./packListing";
import type { InstallPackResult } from "./installPack";
import type { LoadPackNowResult } from "./loadPackNow";
import { shortenMiddle } from "../pathUtil";

export type PackStatusWord = "loaded" | "refused" | "not loaded" | "update at next launch" | "removed at next launch";

export interface PackSettingsRow {
  readonly id: string;
  /** "<name or id> <version> - <status>" */
  readonly label: string;
  readonly status: PackStatusWord;
  /** Refused, not loaded, or waiting on the next launch. */
  readonly warn: boolean;
  /** The rows under it: "Status: ...", "Version: ...", "Licence: ...", ... */
  readonly details: readonly string[];
  /** It has a state.json entry not marked for removal. */
  readonly canRemove: boolean;
  /** It is marked for removal. */
  readonly canKeep: boolean;
}

export interface DevelopmentRow {
  /** The folder as saved. */
  readonly folder: string;
  /** "<folder, shortened> - <status>" */
  readonly label: string;
  /** The pack id it loaded or was refused as. */
  readonly id?: string;
  readonly status: "loaded" | "refused" | "not loaded";
  readonly warn: boolean;
  readonly details: readonly string[];
}

export interface PackSettingsPage {
  readonly packs: readonly PackSettingsRow[];
  readonly development: readonly DevelopmentRow[];
  /** Why state.json did not read, when it did not. */
  readonly warning?: string;
}

export interface Notice {
  readonly title: string;
  readonly body: string;
}

/** How long a development folder's label may be before its middle is shortened. */
const FOLDER_LABEL_WIDTH = 36;

/** A folder spelled one way for matching (native stores each pack folder lexically normalised): `\` as `/`, no
 *  repeated or trailing separator, no `.` segment, `..` stepping up. No case folding and no symlink resolution. */
export function folderKey(p: string): string {
  const parts = p.replace(/\\/g, "/").split("/");
  const out: string[] = [];
  parts.forEach((s, i) => {
    if (s === "." || (s === "" && i > 0)) return;
    if (s === ".." && out.length > 1 && out[out.length - 1] !== "..") {
      out.pop();
      return;
    }
    out.push(s);
  });
  return out.join("/") || "/";
}

function statusWord(row: PackRow): PackStatusWord {
  if (row.remove) return "removed at next launch";
  if (row.pending) return "update at next launch";
  return row.status;
}

function packRow(row: PackRow): PackSettingsRow {
  const status = statusWord(row);
  const title = [row.name ?? row.id, row.version].filter((s) => s !== undefined && s !== "").join(" ");
  const details: string[] = [`Status: ${row.status}`];
  if (row.version) details.push(`Version: ${row.version}`);
  if (row.license) details.push(`Licence: ${row.license}`);
  if (row.source) details.push(`Source: ${row.source}`);
  details.push(row.origin === "installed" ? "From: installed" : `From: development folder${row.dir ? ` ${row.dir}` : ""}`);
  if (row.reason) details.push(`Reason: ${row.reason}`);
  if (row.installed) details.push(`Installed: ${row.installed}, behind this development folder`);
  if (row.pending) details.push(`Next launch: ${row.pending}`);
  if (row.remove) details.push("Next launch: removed");
  const hasEntry = row.origin === "installed" || row.installed !== undefined;
  return {
    id: row.id,
    label: `${title} - ${status}`,
    status,
    warn: status !== "loaded",
    details,
    canRemove: hasEntry && row.remove !== true,
    canKeep: row.remove === true,
  };
}

function developmentRow(folder: string, listing: PackListing): DevelopmentRow {
  const key = folderKey(folder);
  const row = listing.rows.find((r) => r.origin === "development" && r.dir !== undefined && folderKey(r.dir) === key);
  const refusal = row ? undefined : listing.folders?.find((f) => folderKey(f.dir) === key);
  const id = row?.id ?? refusal?.id;
  const status: DevelopmentRow["status"] = row
    ? row.status === "loaded" ? "loaded" : row.status === "refused" ? "refused" : "not loaded"
    : refusal ? "refused" : "not loaded";
  const reason = row ? row.reason : refusal ? refusal.reason : "added since this launch";
  return {
    folder,
    label: `${shortenMiddle(folder, FOLDER_LABEL_WIDTH)} - ${status}`,
    ...(id !== undefined ? { id } : {}),
    status,
    warn: status !== "loaded",
    details: [`Folder: ${folder}`, `Pack: ${id ?? "(unknown)"}`, `Status: ${status}`,
      ...(reason ? [`Reason: ${reason}`] : [])],
  };
}

/** The page: every listing row, then every saved folder in the order saved. */
export function packSettingsPage(listing: PackListing, development: readonly string[]): PackSettingsPage {
  return {
    packs: listing.rows.map(packRow),
    development: development.map((folder) => developmentRow(folder, listing)),
    ...(listing.state !== undefined ? { warning: listing.state } : {}),
  };
}

/** The notice an install from a file raises (Settings > Packs, the Missing Packs notice). */
export function installNotice(r: InstallPackResult): Notice {
  if ("refused" in r) return { title: "Install Failed", body: r.refused };
  const head = `${r.id} ${r.version}`;
  if (r.takesEffect === "restart") {
    const loaded = r.loadedVersion ? ` (${r.loadedVersion} is loaded)` : "";
    return { title: "Pack Installed", body: `${head} takes effect at the next launch${loaded}.` };
  }
  if ("refused" in r.load) return { title: "Pack Installed", body: `${head} is installed, and did not load: ${r.load.refused}` };
  return { title: "Pack Installed", body: `${head} is installed and loaded.` };
}

/** The notice a development folder's live load raises (Settings > Packs > Development Packs > Add Folder...). */
export function developmentNotice(folder: string, r: LoadPackNowResult): Notice {
  if ("refused" in r) return { title: "Pack Not Loaded", body: `${folder} stays on the list, and did not load: ${r.refused}` };
  return { title: "Pack Loaded", body: `${r.loaded} is loaded from ${folder}.` };
}
```

The long-folder test expects `shortenMiddle(folder, 36)` to answer exactly 36 characters for a longer folder; if
`shortenMiddle` answers otherwise, fix the test's arithmetic to what it answers, not the helper.

- [ ] **Step 4: Run the tests and the checks.**

Run: `pnpm test packs/pack-settings && pnpm typecheck && pnpm check:boundaries`
Expected: all pass.

- [ ] **Step 5: Commit.**

```bash
git add packages/retroplug/src/packs/packSettings.ts packages/retroplug/test/packs/pack-settings.test.ts
git commit -m "packs: Settings > Packs' page as data, its development folders matched by folder, and its notices"
```

---

### Task 6: UI: the actions, the Packs submenu, and the notices

**Files:**
- Create: `packages/retroplug/ui/app/packActions.ts`, `packages/retroplug/ui/app/usePackStatus.ts`
- Create: `packages/retroplug/ui/screens/menu/packsMenu.ts`
- Modify: `packages/retroplug/ui/screens/menu/menuDefs.ts`, `ui/app/useProjectModals.ts`, `ui/App.tsx`
- Modify: `packages/retroplug/test/menu/recorded-matrix.json`, `test/menu/recorded-trees.test.ts` (its header)
- Test: `packages/retroplug/test/packs/pack-actions.test.ts`, `packages/retroplug/test/menu/packs-menu.test.ts`

- [ ] **Step 1: Write the failing tests.** Create `test/packs/pack-actions.test.ts`:

```ts
// Settings > Packs' actions (docs/downloadable-packs-m4b-design.md section 3) over fake hooks and a fake picker: each
// async action ends in a notice, a cancelled picker does nothing, a folder is saved before it loads, and a refusal of
// remove, keep or the config write is the only time the synchronous ones speak.
import { test, expect } from "@retroplug/testing";
import { packActions, type PackActionHost } from "../../ui/app/packActions";
import type { Notice } from "../../src/packs/packSettings";
import type { FileBrowserOpts } from "@retroplug/core/host";

const g = globalThis as Record<string, unknown>;

function host(picked: string | null, saved: "written" | "unchanged" | "refused" = "written") {
  const notices: Notice[] = [];
  const asked: FileBrowserOpts[] = [];
  const config: string[] = [];
  const h: PackActionHost = {
    browse: async (opts) => {
      asked.push(opts);
      return picked;
    },
    notify: (n) => notices.push(n),
    userConfig: {
      addDevelopmentPack: (dir) => (config.push(`+${dir}`), saved),
      removeDevelopmentPack: (dir) => (config.push(`-${dir}`), saved),
    },
  };
  return { h, notices, asked, config };
}

test("Install from File... asks for a .rppack and says what the install did", async () => {
  g.__rp_packInstall = (file: string) =>
    JSON.stringify({ id: "pa", version: "1.0.1", dir: `/d/pa/1.0.1`, takesEffect: "restart", loadedVersion: file });
  const { h, notices, asked } = host("/in/pa.rppack");
  await packActions(h).installFromFile();
  expect(asked).toEqual([{ title: "Install Pack", patterns: ["*.rppack"] }]);
  expect(notices).toEqual([{ title: "Pack Installed", body: "pa 1.0.1 takes effect at the next launch (/in/pa.rppack is loaded)." }]);
  delete g.__rp_packInstall;
});

test("a cancelled picker installs and saves nothing", async () => {
  const { h, notices, config } = host(null);
  await packActions(h).installFromFile();
  await packActions(h).addFolder();
  expect(notices).toEqual([]);
  expect(config).toEqual([]);
});

test("Add Folder... saves the folder, loads it now and says so; a picked pack.json names its folder", async () => {
  g.__rp_packLoadNow = (dir: string) => JSON.stringify({ refused: `nothing at ${dir}` });
  const one = host("/work/pa/1.0.0");
  await packActions(one.h).addFolder();
  expect(one.asked[0]).toEqual({ title: "Add Development Pack", patterns: ["pack.json"], directory: true });
  expect(one.config).toEqual(["+/work/pa/1.0.0"]);
  expect(one.notices).toEqual([{ title: "Pack Not Loaded",
    body: "/work/pa/1.0.0 stays on the list, and did not load: nothing at /work/pa/1.0.0" }]);
  const two = host("C:\\work\\pb\\1.0.0\\pack.json");
  await packActions(two.h).addFolder();
  expect(two.config).toEqual(["+C:\\work\\pb\\1.0.0"]);
  delete g.__rp_packLoadNow;
});

test("a folder config.json will not take is not loaded", async () => {
  let loads = 0;
  g.__rp_packLoadNow = () => (loads++, JSON.stringify({ loaded: "pa" }));
  const { h, notices } = host("/work/pa/1.0.0", "refused");
  await packActions(h).addFolder();
  expect(loads).toBe(0);
  expect(notices[0].title).toBe("Not Saved");
  delete g.__rp_packLoadNow;
});

test("remove, keep and Remove from List speak only when refused", () => {
  g.__rp_packRemove = (id: string) => JSON.stringify(id === "pa" ? { removed: id } : { refused: `pack ${id} is not installed` });
  g.__rp_packKeep = (id: string) => JSON.stringify({ refused: `pack ${id} is not marked for removal` });
  const { h, notices, config } = host(null);
  const act = packActions(h);
  act.remove("pa");
  expect(notices).toEqual([]);
  act.remove("zz");
  act.keep("pa");
  act.removeFolder("/work/pa/1.0.0");
  expect(notices).toEqual([
    { title: "Remove Failed", body: "pack zz is not installed" },
    { title: "Keep Failed", body: "pack pa is not marked for removal" },
  ]);
  expect(config).toEqual(["-/work/pa/1.0.0"]);
  delete g.__rp_packRemove;
  delete g.__rp_packKeep;
});
```

Create `test/menu/packs-menu.test.ts`:

```ts
// Settings > Packs' rows (docs/downloadable-packs-m4b-design.md section 3): the page model as menu items, each pack a
// submenu of its details and its actions, then Install from File... and the Development Packs submenu.
import { test, expect } from "@retroplug/testing";
import { packsMenuItems } from "../../ui/screens/menu/packsMenu";
import type { PackActions } from "../../ui/app/packActions";
import { packSettingsPage } from "../../src/packs/packSettings";
import type { MenuItem } from "@retroplug/ui/menu";

function actions(calls: string[]): PackActions {
  return {
    installFromFile: async () => void calls.push("install"),
    addFolder: async () => void calls.push("add"),
    remove: (id) => void calls.push(`remove ${id}`),
    keep: (id) => void calls.push(`keep ${id}`),
    removeFolder: (dir) => void calls.push(`removeFolder ${dir}`),
  };
}

const shape = (items: readonly MenuItem[]): unknown[] =>
  items.map((i) => ({ id: i.id, label: i.label, ...(i.warn ? { warn: true } : {}),
    ...(i.children ? { children: shape(i.children) } : {}) }));

test("an empty page: no packs, then the install row and the Development Packs submenu", () => {
  expect(shape(packsMenuItems(packSettingsPage({ rows: [] }, []), actions([])))).toEqual([
    { id: "set-packs-none", label: "(No Packs)" },
    { id: "set-packs-sep", label: "" },
    { id: "set-packs-install", label: "Install from File..." },
    { id: "set-packs-dev", label: "Development Packs", children: [{ id: "set-packs-dev-add", label: "Add Folder..." }] },
  ]);
});

test("a pack row opens to its details and its action, a warning row is warned, and each action reaches its call", () => {
  const calls: string[] = [];
  const page = packSettingsPage({
    rows: [{ id: "pa", name: "PA", version: "1.0.0", origin: "installed", status: "loaded", remove: true }],
    state: "state.json: newer",
  }, ["/w/pb/1.0.0"]);
  const items = packsMenuItems(page, actions(calls));
  expect(shape(items)).toEqual([
    { id: "set-pack-pa", label: "PA 1.0.0 - removed at next launch", warn: true, children: [
      { id: "set-pack-pa-d0", label: "Status: loaded" },
      { id: "set-pack-pa-d1", label: "Version: 1.0.0" },
      { id: "set-pack-pa-d2", label: "From: installed" },
      { id: "set-pack-pa-d3", label: "Next launch: removed" },
      { id: "set-pack-pa-keep", label: "Keep" },
    ] },
    { id: "set-packs-warning", label: "state.json: newer", warn: true },
    { id: "set-packs-sep", label: "" },
    { id: "set-packs-install", label: "Install from File..." },
    { id: "set-packs-dev", label: "Development Packs", children: [
      { id: "set-packs-dev-0", label: "/w/pb/1.0.0 - not loaded", warn: true, children: [
        { id: "set-packs-dev-0-d0", label: "Folder: /w/pb/1.0.0" },
        { id: "set-packs-dev-0-d1", label: "Pack: (unknown)" },
        { id: "set-packs-dev-0-d2", label: "Status: not loaded" },
        { id: "set-packs-dev-0-d3", label: "Reason: added since this launch" },
        { id: "set-packs-dev-0-remove", label: "Remove from List" },
      ] },
      { id: "set-packs-dev-add", label: "Add Folder..." },
    ] },
  ]);
  items[0].children!.find((i) => i.id === "set-pack-pa-keep")!.onSelect!();
  items[3].onSelect!();
  items[4].children![0].children!.find((i) => i.id === "set-packs-dev-0-remove")!.onSelect!();
  items[4].children![1].onSelect!();
  expect(calls).toEqual(["keep pa", "install", "removeFolder /w/pb/1.0.0", "add"]);
});
```

- [ ] **Step 2: Run them to see them fail.**

Run: `pnpm test packs/pack-actions menu/packs-menu`
Expected: FAIL, the modules cannot be resolved.

- [ ] **Step 3: `ui/app/packActions.ts`.**

```ts
// Settings > Packs' actions and the Missing Packs notice's install (docs/downloadable-packs-m4b-design.md section 3):
// each runs one of the shell's pack functions and answers through a notice, so the page and the notice share one
// spelling of every outcome. Also the listing the page draws, cached per pack-status revision: reading it is a
// state.json read, and App builds the start menu (Settings among it) at every render while the project is empty. No
// React: the pure tier drives this with a fake picker and fake hooks.
import type { FileBrowserOpts } from "@retroplug/core/host";
import { basename, dirname } from "../../src/pathUtil";
import { installPack, keepPack, removePack } from "../../src/packs/installPack";
import { loadPackNow } from "../../src/packs/loadPackNow";
import { packListing, type PackListing } from "../../src/packs/packListing";
import { developmentNotice, installNotice, type Notice } from "../../src/packs/packSettings";
import { packStatusRevision } from "../../src/packs/refusals";
import type { UserConfigStore } from "../../src/userConfigStore";

export interface PackActionHost {
  /** The host's file or folder picker: the picked path, or null for a cancel. */
  readonly browse: (opts: FileBrowserOpts) => Promise<string | null>;
  readonly notify: (notice: Notice) => void;
  readonly userConfig: Pick<UserConfigStore, "addDevelopmentPack" | "removeDevelopmentPack">;
}

export interface PackActions {
  installFromFile(): Promise<void>;
  addFolder(): Promise<void>;
  remove(id: string): void;
  keep(id: string): void;
  removeFolder(folder: string): void;
}

const NOT_SAVED: Notice = {
  title: "Not Saved",
  body: "config.json would not take the change: a newer RetroPlug wrote it, or it cannot be written.",
};

let cache: { readonly revision: number; readonly listing: PackListing } | null = null;

/** The listing Settings > Packs draws: read again once the packs' status moved or forgetPackListing was called. */
export function currentPackListing(): PackListing {
  const revision = packStatusRevision();
  if (!cache || cache.revision !== revision) cache = { revision, listing: packListing() };
  return cache.listing;
}

/** Read the listing again at the next ask: the page opened, or an action finished. */
export function forgetPackListing(): void {
  cache = null;
}

/** A picked folder, or the folder of a picked pack.json (a Windows folder picker opens a file dialog). */
const folderOf = (picked: string): string => (basename(picked) === "pack.json" ? dirname(picked) : picked);

export function packActions(host: PackActionHost): PackActions {
  return {
    async installFromFile() {
      const file = await host.browse({ title: "Install Pack", patterns: ["*.rppack"] });
      if (!file) return;
      const answer = await installPack(file);
      forgetPackListing();
      host.notify(installNotice(answer));
    },
    async addFolder() {
      const picked = await host.browse({ title: "Add Development Pack", patterns: ["pack.json"], directory: true });
      if (!picked) return;
      const folder = folderOf(picked);
      if (host.userConfig.addDevelopmentPack(folder) === "refused") {
        host.notify(NOT_SAVED);
        return;
      }
      const answer = await loadPackNow(folder);
      forgetPackListing();
      host.notify(developmentNotice(folder, answer));
    },
    remove(id) {
      const r = removePack(id);
      if ("refused" in r) host.notify({ title: "Remove Failed", body: r.refused });
    },
    keep(id) {
      const r = keepPack(id);
      if ("refused" in r) host.notify({ title: "Keep Failed", body: r.refused });
    },
    removeFolder(folder) {
      if (host.userConfig.removeDevelopmentPack(folder) === "refused") host.notify(NOT_SAVED);
    },
  };
}
```

Check `dirname("C:\\work\\pb\\1.0.0\\pack.json")` answers `C:\\work\\pb\\1.0.0` (`@retroplug/core/path`'s `dirname`
splits on both separators; if it does not, the test's second case tells you, and the fix belongs in `folderOf`, not the
shared helper).

- [ ] **Step 4: `ui/app/usePackStatus.ts`.**

```ts
// App re-renders when the packs' status moves (an install, a remove, a keep, a live load's refusal), so Settings >
// Packs draws what is true now. The revision is the value, so React re-renders only on a move.
import { useSyncExternalStore } from "react";
import { packStatusRevision, subscribePackStatus } from "../../src/packs/refusals";

export function usePackStatusRevision(): number {
  return useSyncExternalStore(subscribePackStatus, packStatusRevision);
}
```

- [ ] **Step 5: `ui/screens/menu/packsMenu.ts`.**

```ts
// Settings > Packs' rows (docs/downloadable-packs-m4b-design.md section 3): the page model (src/packs/packSettings.ts)
// as menu items. Each pack is a submenu of its details (read-only rows) and its action; then Install from File... and
// the Development Packs submenu, its saved folders and Add Folder.... The rows' actions close the menu, the default for
// an action row; an install or a folder load answers with a notice.
import { action, infoRow, separator, submenu, type MenuItem } from "@retroplug/ui/menu";
import type { FileBrowserOpts } from "@retroplug/core/host";
import { packSettingsPage, type Notice, type PackSettingsPage } from "../../../src/packs/packSettings";
import type { UserConfigStore } from "../../../src/userConfigStore";
import { currentPackListing, forgetPackListing, packActions, type PackActions } from "../../app/packActions";

const warned = (item: MenuItem, warn: boolean): MenuItem => (warn ? { ...item, warn: true } : item);

/** The Packs submenu's children for `page`, each action reaching `act`. */
export function packsMenuItems(page: PackSettingsPage, act: PackActions): MenuItem[] {
  const packs = page.packs.map((p) =>
    warned(
      submenu(`set-pack-${p.id}`, p.label, [
        ...p.details.map((line, i) => infoRow(`set-pack-${p.id}-d${i}`, line)),
        ...(p.canRemove ? [action(`set-pack-${p.id}-remove`, "Remove at Next Launch", () => act.remove(p.id))] : []),
        ...(p.canKeep ? [action(`set-pack-${p.id}-keep`, "Keep", () => act.keep(p.id))] : []),
      ]),
      p.warn,
    ),
  );
  const development = page.development.map((d, i) =>
    warned(
      submenu(`set-packs-dev-${i}`, d.label, [
        ...d.details.map((line, j) => infoRow(`set-packs-dev-${i}-d${j}`, line)),
        action(`set-packs-dev-${i}-remove`, "Remove from List", () => act.removeFolder(d.folder)),
      ]),
      d.warn,
    ),
  );
  return [
    ...(packs.length ? packs : [infoRow("set-packs-none", "(No Packs)")]),
    ...(page.warning !== undefined ? [warned(infoRow("set-packs-warning", page.warning), true)] : []),
    separator("set-packs-sep"),
    action("set-packs-install", "Install from File...", () => void act.installFromFile()),
    submenu("set-packs-dev", "Development Packs", [
      ...development,
      action("set-packs-dev-add", "Add Folder...", () => void act.addFolder()),
    ]),
  ];
}

export interface PacksSubmenuDeps {
  /** The saved Development packs (config.json's packs.development). */
  readonly development: readonly string[];
  readonly browse: (opts: FileBrowserOpts) => Promise<string | null>;
  readonly notify: (notice: Notice) => void;
  readonly userConfig: Pick<UserConfigStore, "addDevelopmentPack" | "removeDevelopmentPack">;
}

/** Settings' `Packs` row: opening it reads the listing again. */
export function packsSubmenu(deps: PacksSubmenuDeps): MenuItem {
  const page = packSettingsPage(currentPackListing(), deps.development);
  const act = packActions({ browse: deps.browse, notify: deps.notify, userConfig: deps.userConfig });
  return submenu("set-packs", "Packs", packsMenuItems(page, act), forgetPackListing);
}
```

- [ ] **Step 6: Settings, the context and App.**
  - In `menuDefs.ts`, `MenuContext` gains:

```ts
  /** Show a notice (Settings > Packs' answers). App raises it as a project modal; a menu test's context leaves it out,
   *  and the answer goes to the console. */
  notify?: (notice: Notice) => void;
```

    with `import type { Notice } from "../../../src/packs/packSettings";` and
    `import { packsSubmenu } from "./packsMenu";`.
  - In `settingsChildren`, after `separator("set-sep-bindings"),`:

```ts
    packsSubmenu({
      development: ctx.userConfig.packs.development,
      browse: (opts) => host.dialogs.browse(opts),
      notify: ctx.notify ?? ((n) => console.warn(`[packs] ${n.title}: ${n.body}`)),
      userConfig: ctx.stores.userConfig,
    }),
```

  - In `useProjectModals.ts`, `ProjectModals` gains `/** Show a notice in front of the app (Settings > Packs'
    answers). */ notify: (notice: Notice) => void;`. In the hook:

```ts
  // A result for the user (Settings > Packs, the Missing Packs notice's install): a notice in front of the app; a
  // missing-packs notice on screen is done with.
  const notify = (notice: Notice): void => {
    notices.current.dismissed();
    setPending({ kind: "notice", title: notice.title, body: notice.body });
  };
```

    and return `notify` with the rest.
  - In `App.tsx`, call `usePackStatusRevision();` beside the other store hooks (its value is unused; it re-renders App),
    and add `notify: modals.notify,` to the `MenuContext`.
  - A menu test whose context hand-builds a `userConfig` without `packs` now fails in `settingsChildren`; give it
    `DEFAULT_USER_CONFIG`'s (`pnpm typecheck` finds the typed ones, and `pnpm test menu/` the rest). Do not make
    `settingsChildren` tolerate a missing field.

- [ ] **Step 7: The recorded menus.** Every recorded case's Settings menu now carries the Packs row, which is a
  deliberate change.
  1. Run `pnpm test menu/recorded-trees`, and note each failing case's name (the "... : the menu tree is the recorded
     one" lines).
  2. Run `RP_MENU_MATRIX_UPDATE=<those names, comma-separated> pnpm test menu/recorded-trees`.
  3. Check the record grew and nothing else moved:
     `git diff packages/retroplug/test/menu/recorded-matrix.json | grep '^-' | grep -v '^---'` prints nothing.
     Each added block is the `set-packs` submenu of `packs-menu.test.ts`'s empty page.
  4. Run `pnpm test menu/recorded-trees` again: it passes.
  5. In `recorded-trees.test.ts`'s header, after the paragraph on the deliberate splices, add: "M4b's Packs submenu
     (docs/downloadable-packs-m4b-plan.md) was re-recorded the same way into every case whose Settings menu shows: an
     empty page in a host with no pack hooks."

- [ ] **Step 8: Run the tiers that read the menu.**

Run: `pnpm test packs/ menu/ config/ && pnpm typecheck && pnpm check:boundaries`
Expected: all pass.

- [ ] **Step 9: Commit.**

```bash
git add packages/retroplug/ui/app/packActions.ts packages/retroplug/ui/app/usePackStatus.ts packages/retroplug/ui/screens/menu/packsMenu.ts packages/retroplug/ui/screens/menu/menuDefs.ts packages/retroplug/ui/app/useProjectModals.ts packages/retroplug/ui/App.tsx packages/retroplug/test/packs/pack-actions.test.ts packages/retroplug/test/menu/packs-menu.test.ts packages/retroplug/test/menu/recorded-matrix.json packages/retroplug/test/menu/recorded-trees.test.ts
git commit -m "ui: Settings > Packs: the packs, Install from File..., Keep, and the Development Packs list"
```

---

### Task 7: UI: the Missing Packs notice installs from a file

**Files:**
- Modify: `packages/retroplug/ui/app/projectModals.ts`, `ui/app/useProjectModals.ts`
- Test: `packages/retroplug/test/menu/project-modals.test.ts`

- [ ] **Step 1: Write the failing test.** In `test/menu/project-modals.test.ts`:
  - `setup()`'s handlers gain `installFromFile: () => calls.push("installFromFile"),`.
  - The missing-packs case expects
    `["MPX: 1 system", "Kept and saved unchanged", "OK", "Install from File..."]`, still opens on
    `missing-packs-ok`, and then:

```ts
  tree.items.find((i) => i.id === "missing-packs-install")!.onSelect!();
  expect(calls).toEqual(["close", "installFromFile"]);
```

    (replacing the case's last `expect(calls).toEqual(["close"]);`).

- [ ] **Step 2: Run it to see it fail.**

Run: `pnpm test menu/project-modals`
Expected: FAIL (a type error on `installFromFile`, or the missing row).

- [ ] **Step 3: The notice.** In `projectModals.ts`:
  - `ProjectModalHandlers` gains
    `/** The Missing Packs notice's Install from File...: pick a .rppack, install it, and say what happened. */ installFromFile: () => void;`.
  - `buildProjectModal` takes it from `h`, and the missing-packs tree's items end:

```ts
        button("missing-packs-ok", "OK", onClose),
        // After OK: the notice opens on its first button, which must be the safe one (a stray Enter opens no dialog).
        button("missing-packs-install", "Install from File...", installFromFile),
```

- [ ] **Step 4: Wire it.** In `useProjectModals.ts`:

```ts
  // The Missing Packs notice's Install from File...: the same install Settings > Packs runs. A Now install's load
  // re-resolves the project, so its placeholders and missing roles come alive (M3).
  const installFromFile = (): void => {
    void packActions({
      browse: (opts) => stores.backend.openFileBrowser(opts),
      notify,
      userConfig: stores.userConfig,
    }).installFromFile();
  };
```

importing `packActions` from `./packActions`, and pass `installFromFile` in `buildProjectModal`'s handlers. If
`stores.backend.openFileBrowser`'s answer type differs from `Promise<string | null>`, adapt it in the lambda.

- [ ] **Step 5: Run the tests.**

Run: `pnpm test menu/ && pnpm typecheck`
Expected: all pass.

- [ ] **Step 6: Commit.**

```bash
git add packages/retroplug/ui/app/projectModals.ts packages/retroplug/ui/app/useProjectModals.ts packages/retroplug/test/menu/project-modals.test.ts
git commit -m "ui: the Missing Packs notice installs a pack from a file"
```

---

### Task 8: The UI tier: the page, the notice's install, and the saved folders

**Files:**
- Modify: `packages/retroplug/scripts/run-ui-tests.mjs`
- Create: `packages/retroplug/test-ui/packs-settings.test.ts`, `packs-missing-install.test.ts`,
  `packs-development.test.ts`, `packs-development-launch.test.ts`

- [ ] **Step 1: The runner stages archives and folders.** In `run-ui-tests.mjs`:
  - Import `cpSync` and `writeFileSync` from `node:fs`, and `spawnSync` from `node:child_process`.
  - After `PACK_TESTS`:

```js
// The archives and development folders a Settings > Packs test reaches under ui.romDir() (docs/downloadable-packs-
// m4b-plan.md), made from the TS fixture's staged folder: an archive with retroplug_pack()'s own script at each version
// a case needs, and a development folder as a copy. A case marked `saved` finds its folders in config.json's
// Development packs before the host starts, so the launch loads them.
const PACK_FILES = {
  "packs-settings": { archives: [["tsfix", "1.0.0"], ["tsfix", "1.0.1"]] },
  "packs-missing-install": { archives: [["tsfix", "1.0.0"]] },
  "packs-development": { folders: ["tsfix"] },
  "packs-development-launch": { folders: ["tsfix"], saved: true },
};

/** `id`'s staged fixture folder copied to `to`, its pack.json at `version`. */
function stageFixture(id, version, to) {
  cpSync(fixtureFolder(id), to, { recursive: true });
  const manifest = join(to, "pack.json");
  writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, "utf8")), version }, null, 2) + "\n");
}

/** The slug's archives and folders (PACK_FILES), staged under its scratch folders. Throws on a failed archive. */
function stagePackFiles(slug, cfgDir, romsDir) {
  const spec = PACK_FILES[slug];
  if (!spec) return;
  for (const [id, version] of spec.archives ?? []) {
    const folder = join(cfgDir, "stage", id, version);
    stageFixture(id, version, folder);
    const out = join(romsDir, `${id}-${version}.rppack`);
    const run = spawnSync("cmake", [`-DDIR=${folder}`, `-DOUT=${out}`, "-P", join(REPO, "cmake/pack-archive.cmake")],
      { encoding: "utf8" });
    if (run.status !== 0) throw new Error(`could not make ${out}: ${run.stderr || run.error}`);
  }
  const folders = (spec.folders ?? []).map((id) => {
    const to = join(romsDir, "dev", id, "1.0.0");
    stageFixture(id, "1.0.0", to);
    return to;
  });
  // schemaVersion 3 is USER_CONFIG_SCHEMA (src/userConfigSerialization.ts); an older stamp would migrate.
  if (spec.saved) writeFileSync(join(cfgDir, "config.json"),
    JSON.stringify({ schemaVersion: 3, packs: { development: folders } }, null, 2) + "\n");
}
```

  - In `runOne`, after the ROMs are copied into `romsDir` and before the bundle is built, call it inside the existing
    failure pattern:

```js
  try {
    stagePackFiles(slug, cfgDir, romsDir);
  } catch (e) {
    flush(`SETUP FAILED: ${slug}`, `${e?.message ?? e}`);
    rmSync(cfgDir, { recursive: true, force: true });
    return false;
  }
```

- [ ] **Step 2: `test-ui/packs-settings.test.ts`.**

```ts
// Settings > Packs in the real app on the headless display (docs/downloadable-packs-m4b-design.md section 3): the page
// lists the packs, Install from File... installs the TS fixture pack's archive and loads it now, a second version waits
// for the next launch, Remove then Keep round-trip, and the same version again is refused. The runner stages the
// archives under ui.romDir() (run-ui-tests.mjs, PACK_FILES). In the pack mode the page lists Mesen and BlipToaster too.
import { test, expect, ui, navTo, Key } from "ui-harness";

const g = globalThis as Record<string, unknown>;
type Status = { loaded: Record<string, string[]> };
const status = (): Status => (g.__rp_packStatus as () => Status)();

/** The next file dialog answers `path`. */
function pickNext(path: string): void {
  g.__rp_openFileBrowser = () => (g.__rp_onFileBrowserResult as (p: string) => void)(path);
}

/** Settings > Packs open on the start menu (an empty project). */
function showPacks(): void {
  if (ui.findByText("Install from File...") != null) return;
  if (ui.findByTextContaining("Packs") == null) {
    expect(navTo("Settings")).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(8);
  }
  expect(navTo("Packs")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

/** Run the focused row, then dismiss the notice it raises after checking its body. */
function runAndConfirm(row: string, body: string): void {
  expect(navTo(row)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(40);
  expect(ui.findByTextContaining(body) != null).toBeTruthy();
  expect(navTo("OK")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(20);
}

test("Settings > Packs installs now, waits for the next launch, removes and keeps, and refuses a reinstall", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const packMode = status().loaded.mesen !== undefined;
  showPacks();
  if (packMode) {
    expect(ui.findByTextContaining("Mesen 0.") != null).toBeTruthy();
    expect(ui.findByTextContaining("BlipToaster 0.") != null).toBeTruthy();
  } else {
    expect(ui.findByText("(No Packs)") != null).toBeTruthy();
  }
  expect(ui.findByText("TS Fixture Row") == null).toBeTruthy();

  pickNext(ui.romDir() + "/tsfix-1.0.0.rppack");
  runAndConfirm("Install from File...", "tsfix 1.0.0 is installed and loaded.");
  expect(status().loaded.tsfix).toEqual(["app", "ui"]);
  expect(ui.findByText("TS Fixture Row") != null).toBeTruthy();
  showPacks();
  expect(ui.findByTextContaining("TS fixture pack 1.0.0 - loaded") != null).toBeTruthy();

  pickNext(ui.romDir() + "/tsfix-1.0.1.rppack");
  runAndConfirm("Install from File...", "tsfix 1.0.1 takes effect at the next launch (1.0.0 is loaded).");
  showPacks();
  expect(navTo("TS fixture pack 1.0.0 - update at next launch")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(ui.findByText("Licence: MIT") != null).toBeTruthy();
  expect(ui.findByText("Next launch: 1.0.1") != null).toBeTruthy();
  expect(navTo("Remove at Next Launch")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(20);

  showPacks();
  expect(navTo("TS fixture pack 1.0.0 - removed at next launch")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(navTo("Keep")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(20);
  showPacks();
  expect(ui.findByTextContaining("TS fixture pack 1.0.0 - loaded") != null).toBeTruthy();

  pickNext(ui.romDir() + "/tsfix-1.0.0.rppack");
  runAndConfirm("Install from File...", "a fix ships as a new version");
});
```

The menu's expansion state after an action closes it is the harness's: if `showPacks` does not reach the page after a
notice, change only the helper (more `Key.Esc`, or opening Settings again), never the assertions.

- [ ] **Step 3: `test-ui/packs-missing-install.test.ts`.**

```ts
// The Missing Packs notice's Install from File... (docs/downloadable-packs-m4b-design.md section 3): a project naming the
// TS fixture pack's role loads with the notice, the notice installs the pack's archive, and the role comes alive, so
// the system's menu no longer marks it missing. The runner stages the archive under ui.romDir().
import { test, expect, ui, navTo, Key } from "ui-harness";
import { createRealBackend } from "../src/realBackend";

const g = globalThis as Record<string, unknown>;

test("the notice installs the missing pack, and its role is placed", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const be = createRealBackend();
  const project = ui.romDir() + "/rp-needs-tsfix.rplg";
  const doc = {
    schemaVersion: "4",
    settings: {},
    systems: [
      { platform: "gb", core: "sameboy", embeddedRom: "mgb",
        roles: [{ kind: "sameboy", config: {} }, { kind: "mgb", config: {} }, { kind: "tsfix", config: {} }],
        provenance: { roles: { tsfix: { id: "tsfix", name: "TS fixture pack" } } } },
    ],
  };
  expect(be.writeFile(project, new TextEncoder().encode(JSON.stringify(doc)))).toBeTruthy();
  ui.fileDrop(project, 0, 0);
  ui.pump(40);
  expect(ui.findByText("Missing Packs") != null).toBeTruthy();
  expect(ui.findByTextContaining("TS fixture pack: 1 role") != null).toBeTruthy();

  g.__rp_openFileBrowser = () => (g.__rp_onFileBrowserResult as (p: string) => void)(ui.romDir() + "/tsfix-1.0.0.rppack");
  expect(navTo("Install from File...")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(40);
  expect(ui.findByTextContaining("tsfix 1.0.0 is installed and loaded.") != null).toBeTruthy();
  expect(navTo("OK")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(30);

  ui.tapKey(Key.Esc); // the system's menu
  ui.pump(10);
  expect(ui.findByTextContaining("pack missing [!]") == null).toBeTruthy();
  ui.tapKey(Key.Esc);
  ui.pump(10);
});
```

If the missing-role row's text differs (M3's `missing-packs.test.ts` reads "MPUI Roles pack missing [!]"), match this
case to what the M3 code draws for a provenance name of "TS fixture pack".

- [ ] **Step 4: `test-ui/packs-development.test.ts`.**

```ts
// Settings > Packs > Development Packs (docs/downloadable-packs-m4b-design.md section 3): Add Folder... saves the folder
// in config.json and loads it now, its row names the pack it loaded, and Remove from List takes it out of the file
// while the pack stays loaded until the next launch. The runner stages the folder under ui.romDir()/dev.
import { test, expect, ui, navTo, Key } from "ui-harness";
import { createRealBackend } from "../src/realBackend";

const g = globalThis as Record<string, unknown>;
type Status = { loaded: Record<string, string[]> };
const status = (): Status => (g.__rp_packStatus as () => Status)();

function savedPacks(): unknown {
  const be = createRealBackend();
  const bytes = be.readFile(be.configDir() + "/config.json");
  return bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as { packs?: unknown }).packs : undefined;
}

function showDevelopment(): void {
  if (ui.findByText("Add Folder...") != null) return;
  if (ui.findByTextContaining("Development Packs") == null) {
    if (ui.findByTextContaining("Packs") == null) {
      expect(navTo("Settings")).toBeTruthy();
      ui.tapKey(Key.Enter);
      ui.pump(8);
    }
    expect(navTo("Packs")).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(8);
  }
  expect(navTo("Development Packs")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

test("Add Folder... saves and loads a development pack; Remove from List takes it off the list", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const folder = ui.romDir() + "/dev/tsfix/1.0.0";
  showDevelopment();
  g.__rp_openFileBrowser = () => (g.__rp_onFileBrowserResult as (p: string) => void)(folder);
  expect(navTo("Add Folder...")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(40);
  expect(ui.findByTextContaining(`tsfix is loaded from ${folder}.`) != null).toBeTruthy();
  expect(navTo("OK")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(20);
  expect(status().loaded.tsfix).toEqual(["app", "ui"]);
  expect(savedPacks()).toEqual({ development: [folder] });

  showDevelopment();
  expect(navTo(" - loaded")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(ui.findByText("Pack: tsfix") != null).toBeTruthy();
  expect(navTo("Remove from List")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(20);
  expect(savedPacks()).toBeUndefined();
  expect(status().loaded.tsfix).toEqual(["app", "ui"]); // loaded until the next launch
});
```

The `navTo(" - loaded")` starts from the Development Packs row, so the next match is the folder's own row (the pack
rows sit above it). If the ui-harness backend's `readFile` or `configDir` are spelled differently, use
`test-ui/missing-packs.test.ts`'s `createRealBackend` usage as the model.

- [ ] **Step 5: `test-ui/packs-development-launch.test.ts`.**

```ts
// A launch loads the Development packs config.json saves (docs/downloadable-packs-m4b-design.md section 1): the runner
// writes the TS fixture pack's folder into config.json before the host starts (run-ui-tests.mjs, PACK_FILES `saved`),
// the UI harness's launch (ensureAppLaunchPacks) loads it, and Settings > Packs > Development Packs shows it loaded.
import { test, expect, ui, navTo, Key } from "ui-harness";

const g = globalThis as Record<string, unknown>;
type Status = { loaded: Record<string, string[]> };
const status = (): Status => (g.__rp_packStatus as () => Status)();

test("the saved development folder loads at launch and its row says so", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  expect(status().loaded.tsfix).toEqual(["app", "ui"]);
  expect(ui.findByText("TS Fixture Row") != null).toBeTruthy();
  expect(navTo("Settings")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(navTo("Packs")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(ui.findByTextContaining("TS fixture pack 1.0.0 - loaded") != null).toBeTruthy();
  expect(navTo("Development Packs")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(navTo(" - loaded")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
  expect(ui.findByText("Pack: tsfix") != null).toBeTruthy();
});
```

- [ ] **Step 6: Run both UI modes.**

Run: `pnpm test:ui packs- && pnpm test:ui:packs packs-`
Expected: the four new files pass in both modes, beside `packs-ts-fixture`. Then run the whole tiers once,
`pnpm test:ui && pnpm test:ui:packs`, and expect every file to pass (the skip baseline unchanged).

- [ ] **Step 7: Commit.**

```bash
git add packages/retroplug/scripts/run-ui-tests.mjs packages/retroplug/test-ui/packs-settings.test.ts packages/retroplug/test-ui/packs-missing-install.test.ts packages/retroplug/test-ui/packs-development.test.ts packages/retroplug/test-ui/packs-development-launch.test.ts
git commit -m "test: Settings > Packs, the Missing Packs notice's install, and the Development packs a launch loads"
```

---

### Task 9: The CLI harness: the CLI does not load Settings' Development packs

**Files:**
- Modify: `tools/run-cli-ts-tests.sh` (section 10)

- [ ] **Step 1: The check.** At the end of section 10, after the `--pack` with no folder check:

```bash
# Settings > Packs' saved Development packs are an app host's (docs/downloadable-packs-m4b-plan.md): the CLI keeps
# --pack and RETROPLUG_PACK_PATH, so a consumer's run never loads a folder a developer saved in Settings.
UC="$TMP/user-config"
mkdir -p "$UC"
printf '{\n  "schemaVersion": 3,\n  "packs": {\n    "development": ["%s"]\n  }\n}\n' "$PACKS/tsfix/1.0.0" >"$UC/config.json"
RETROPLUG_USER_CONFIG_DIR="$UC" RETROPLUG_PACKS_DIR="$TMP/uc-packs" RETROPLUG_PACK_PATH="" "$CLI" pack list --json \
	>"$TMP/uc-list.json" 2>/dev/null
check "Settings' Development packs: pack list exits 0" 0 $?
absent "Settings' Development packs: ...the CLI does not load them" "$TMP/uc-list.json" "tsfix"
```

Also update any harness check that reads the old removal wording: `grep -n "RETROPLUG_PACK_PATH)" tools/run-cli-ts-tests.sh`
must not match a check on the refusal text "from --pack or RETROPLUG_PACK_PATH".

- [ ] **Step 2: Run both modes.**

Run: `pnpm test:cli-ts && pnpm test:cli-ts:packs`
Expected: PASS in both. Save the logs as `.superpowers/m4b/cli-ts.log` and `cli-ts-packs.log`.

- [ ] **Step 3: Commit.**

```bash
git add tools/run-cli-ts-tests.sh
git commit -m "test: the CLI loads no Development pack that Settings saves"
```

---

### Task 10: Docs and verification

**Files:**
- Modify: `spec/02-native-host.md`, `spec/03-ts-layer.md`, `spec/05-data-persistence.md`, `spec/09-cli-debugging.md`
- Modify: `spec/07-remaining-work.md` (Downloadable packs, line 159)
- Modify: `docs/downloadable-packs-loading-design.md` (section 4)
- Modify: `docs/downloadable-packs-m4b-plan.md` (this plan's last two sections)

- [ ] **Step 1: spec/02.** In the packs section:
  - **The hooks** (line 1529): `__rp_packKeep(id)` answers `{ kept }` or `{ refused }`. `__rp_packState`'s loaded
    entries carry `license` and `source`, and `__rp_packRefusals` carries each refusal's `dir`.
  - **The installer:** `keepPack`, and why it reaches a removal only in a process that has not launched since (every
    launch settles).
  - **The launch load** (line 1541): replace "and Settings > Packs' Development packs will feed it (M4b)" with:
    app hosts call `ensureAppLaunchPacks()`, which passes `settingsDevelopmentPacks()` (config.json's
    `packs.development`, read by `developmentPacksFrom`); the CLI and the native test host do not.

- [ ] **Step 2: spec/03, spec/05, spec/09.**
  - spec/03: in the packs bullets (line 555), add a "Settings > Packs" bullet:
    - `packSettings.ts`, the page model;
    - `packActions.ts` and its listing cache per `packStatusRevision`;
    - `packsMenu.ts`;
    - the notices, and the Missing Packs notice's install.
    
    Where the menus are described (line 611 or 740), name the Packs row.
  - spec/05: the `config.json` row (line 137) lists `packs` (`{ development: string[] }`, written only while it lists a
    folder, read by native at an app host's launch).
  - spec/09: in "The `pack` command and `--pack`", say the CLI does not load Settings' Development packs, and that it
    has no `keep` (every launch settles).

- [ ] **Step 3: spec/07.** Edit the Downloadable packs entry:
  1. **"what is left of it is M4b (...), and M5d (...)"** becomes "what is left of it is M5d (...)". Add M4b to the
     done list with a link to this plan.
  2. **Delete** M4a's open item "`listingOf` hides an installed version that a Restart install recorded `active` ...
     but M4b's in-process Settings page would show it" (the rows' `installed` shows it).
  3. **Reword** M4a's "a development folder whose `pack.json` does not read is refused under its folder's last segment
     ..., so Development packs wants the pack's id (M4b)" to what stays open: the Development Packs row shows the
     folder, and the pack rows and `pack list` still name it by the segment.
  4. **Reword** M4a's "a development pack that overrides an installed one and is refused natively shows on the
     installed row with the development folder's reason, since `NativeRefusal` carries no folder": the refusal now
     carries `dir` and the Development Packs row is right, but the installed row still reads the id's last refusal.
  5. **Rewrite** M2d's "Settings > Packs (M4b) does not show a pack refused only there" without "(M4b)".
  6. **Add** "Open from M4b", one sentence per design question from Step 5.

- [ ] **Step 4: The loading design.** In section 4, the three M4b mentions (lines 252, 262, 268) become
  "**Built (M4b)**" notes linking this plan: Settings > Packs calls `installPack`, `loadPackNow`, `removePack` and
  `keepPack`, and the Development packs list feeds `ensureAppLaunchPacks`.

- [ ] **Step 5: The plan's own sections.** Fill in "After the reviews" and confirm or drop each expected design question
  under "Design questions this plan found" against the code.

- [ ] **Step 6: The verification.**
  1. Run:
     - `pnpm test`, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm check:docs`;
     - `pnpm test:native`, `pnpm test:native:packs`;
     - `pnpm test:ui`, `pnpm test:ui:packs`;
     - `pnpm test:plugin`;
     - `pnpm test:cli-ts`, `pnpm test:cli-ts:packs`;
     - `build/bin/retroplug-packs-test`.

     Save each log under `.superpowers/m4b/`. Expected: every one passes, except the known machine-local `app-cores`
     GBA case in the native tiers, as in M3 and M4a.
  2. The parity, kit and render goldens are among those tiers. A byte that moved is a real change (AGENTS.md): stop and
     report it with both hashes rather than re-record.
  3. Run the parallel tip-verify, `env -u RETROPLUG_RESOURCES_DIR TV_SKIP_SDLCTL=1 .superpowers/verify/tip-verify-par.sh`,
     with its run directory at `.superpowers/verify/runs/m4b`, and compare it against `runs/m4a`. Expected: additions
     only.

- [ ] **Step 7: Commit.**

```bash
git add spec/02-native-host.md spec/03-ts-layer.md spec/05-data-persistence.md spec/09-cli-debugging.md spec/07-remaining-work.md docs/downloadable-packs-loading-design.md docs/downloadable-packs-m4b-plan.md
git commit -m "docs: M4b, Settings > Packs, Keep, and the Development packs list a launch loads"
```

---

### Task 11: The CI gate

This needs the user's approval to push. Once approved:
1. Push `feature/modularize`.
2. Run `gh workflow run build.yml --ref feature/modularize`.
3. Read every job.

What the jobs exercise:
- **Linux.** Both CLI harness modes with `RP_RENDER_GOLDEN_REQUIRE_TARGET=1`, and the UI tiers if the job runs them
  (the runner's archive staging calls `cmake`).
- **Windows.**
  - `DevelopmentPacks.cpp`, `keepPack`, the hooks and the `resolveUserConfigDir` move build under `/W4 /WX`; a
    warning there is fixed, not suppressed. Watch the `char8_t` path conversion. `resolveUserConfigDir`'s
    `std::getenv` calls already build there; the move changes only the function's linkage.
  - `DevelopmentPacks.test.cpp`'s folders are spelled with `/`, so its JSON needs no escaping.
- **macOS and linux-arm64.** The native changes build and their tiers pass.

## After the reviews

What each task's review changed, and where the code differs from this text:

- **The pack-modules Catch2 cases** are in `retroplug-classid-test`, not `retroplug-plugin-test`.
- **The page re-reads its listing when it opens.** Opening Packs only changes Menu's own state, so App did not
  re-render and the page could be stale. `forgetPackListing` now bumps a listing epoch with listeners
  (`ui/app/packActions.ts`), App re-renders on that and on the pack status revision (`ui/app/usePackStatus.ts`), and the
  cache is keyed on `packStatusRevision` and `contributionsVersion` (a live load in this module set that commits without
  a status change, the bridge's `__rp_loadPackNow` or the CLI SDK's `loadPackNow`, invalidates it).
- **Notices wait behind a prompt.** A notice raised while a relink, song or confirm prompt is up could overwrite it
  without its cleanup; `offerNotice` (pure, tested, `ui/app/projectModals.ts`) decides inside `setPending`'s updater and
  held notices queue, shown one per close (dropped if the editor unmounts).
- **A development row keeps its own status**; its installed copy's next launch is on its "Installed:" line.
- **`folderKey`** handles `..` at a root and a UNC prefix.
- **Native:** `packFolderId` (`PackDirs`) names a refused development folder by its pack id for the table
  (`PackTable::refuse`) and for discovery, closing part of M4a's "refused under its folder's last segment" item.
  `ensureAppLaunchPacks` catches a failed read of the saved list (it runs in a plugin constructor), and an earlier
  `ensureLaunchPacks` call drops the saved list (documented).
- **The CLI** prints `installed` only without `overridesInstalled`; a non-array refusal answer leaves both readers
  empty; `keep`'s refused-revision and non-JSON answers are covered; a status change re-reads the folders.
- **`addDevelopmentPack("")`** answers "unchanged"; the skip reason is JSON-quoted, not the raw text.
- **Tests:** the override listing case carries `installed`; `leaves.test.ts`'s Settings order gained `set-packs`
  and the recorded matrix grew by 35 blocks (additions only); the UI runner's filter is a prefix; the Missing Packs
  case also checks no notice returns after OK; the CLI harness checks the CLI loads no saved Development pack.

## Design questions this plan found

Each holds against the code:

- **A keep reaches a removal only in a process that has not launched since it was marked.** Every launch settles, so
  the CLI has no `keep`, and a remove made in the standalone is applied by any process launched afterwards (a CLI run
  among them) before another running host could keep it.
- **A keep does not restore the pending version the remove cleared.**
- **Folders are matched lexically.** No case folding (Windows, macOS) and no symlink resolution: a folder saved under
  another spelling of the folder that loaded shows "not loaded".
- **The listing's installed row still reads the id's last native refusal**, which can be a development folder's of the
  same id.
- **Remove from List leaves the pack loaded until the next launch**; adding the folder back in the same run answers the
  earlier load (the table's same-folder branch).
- **A Settings install, or a folder's live load, reaches only this module set** (each plugin instance has its own;
  M5d).
- **The page reads `state.json` when it opens or the status moves**, not when another process installs or removes (no
  watch on `state.json`).
- **A Windows folder picker opens a file dialog**, so Add Folder... takes a picked `pack.json`'s folder.
- **`packs` is written to `config.json` only while it lists a folder**, the one shell field that is not always written.
- **The saved list dedupes by exact string**: `/a/b` and `/a/b/` are two entries (`UserConfigStore.addDevelopmentPack`),
  though `folderKey` matches them to one loaded folder.
- **`folderKey` keeps a leading `//` on POSIX**, which native's `lexically_normal` drops; a picker never produces one.
- **`keepPack` and `removePack` answer "not installed"** when `state.json` cannot be looked for, not the read error.
