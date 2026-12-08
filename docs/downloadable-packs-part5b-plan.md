# Downloadable packs part 5b: the offers in the UI. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the UI offers the packs a file needs, installed in order on one confirm that shows every licence: the Missing
Packs notice gains Install rows, a ROM nothing opens gets an offer (and opens once the pack is in), the open dialog
offers the cached index's ROM extensions, a ROM that matches a cart pack gets a quiet Suggested Pack row in its system's
menu, and Settings > Available installs a pack's whole set.

**Architecture:**
- **One download at a time, sets included.** `ui/app/packIndex.ts` (the Available page's store) gains `installMembers`,
  so a
  set's progress, the single-download guard and the busy flag stay in one place for every offer.
- **One offer modal.** A new `PendingModal` kind, `packOffer`, built by `buildProjectModal` from data the pure helpers
  in
  `src/packs/resolve/offerText.ts` produce: each choice a submenu of its set (name and version, licence, source per
  pack)
  with an Install button, a provider choice as buttons that re-resolve, Look Up Online... when the cached index has no
  answer, and a progress row. The Missing Packs notice, the unknown-ROM offer and Available's set confirm all use it.
- **Every ROM-open failure carries its path** to `offerRom(path, retry)` in `useProjectModals`, which reads the cached
  index (never the network), resolves with `packsForRom`, raises the offer, and runs `retry` after a successful install.
- **The cart hint is data in a small store** (`ui/app/packHints.ts`): per live system, the cart packs the cached index
  matches and the ROM's SHA-256, recomputed when the systems or the index change; the instance menu reads it
  synchronously. Dismissals are `config.json`'s `packs.dismissedHints` (additive, no migration).
- **No network unasked**: the offers read the cached index (`loadCached`); only Look Up Online..., Check Now, an Install
  or the opt-in launch check fetch.

**Tech Stack:** TypeScript, React on LVGL (lv_binding_js), the pure, UI and menu-matrix test tiers.

---

## Where this sits

[The part 5 design](downloadable-packs-part5-design.md) section 3, on 5a's resolver
([5a's plan](downloadable-packs-part5a-plan.md)). 5c (Mesen 0.1.1 with rules, its index entry, the live proof) is next.
The survey is `.superpowers/part5/survey-5b.md`; file:line references were checked against RetroPlug `0783d0fbd`.

**The user's decisions (2026-12-08):** the offers read the cached index and fetch only on Look Up Online...; a set is
confirmed once with every licence shown; the cart hint is a row in the system's own menu ("Suggested Pack: <name>":
details, Install..., Don't Suggest for This ROM), never a modal; pushes for CI are allowed throughout part 5.

**The plan review** is `.superpowers/part5/plan-review-5b.md` (2 blockers, 9 important, 5 minor); every finding is
folded in below.

## Decisions this plan makes

- **One test file per state.** A pack installed live stays installed for the rest of its UI test file (one host per
  file), and an index fetched stays cached. So each state is its own slug: `packs-native-install` (Task 1's spike),
  `packs-rom-offer` (a dropped ROM nothing opens), `packs-rom-offer-cart` (Load... on a cart ROM), `packs-rom-lookup`
  (no cache before the case), `packs-missing-offer`, `packs-cart-hint` and `packs-set-confirm`. Each is in
  `run-ui-tests.mjs`'s `PACK_FILES` with the consolefix and consolefix-cart archives; the runner writes `cart.rpfix`
  (`RPFX\x1a\x01\x00\x00CARTFIX `) and `cart2.rpfix` (`RPFX\x1a\x01\x00\x00CARTFIX2`), 16 bytes each, into the roms dir;
  `packs-cart-hint` also has consolefix on `RETROPLUG_PACK_PATH`, in both `PACK_TESTS` and `MUST_LOAD`.
- **The store installs members** (`ui/app/packIndex.ts`; named apart from the resolver's `installSet`):

  ```ts
  /** Install a resolved set's members, providers first, through downloadSet with the held index. Refuses with no
   *  index ("check for packs first") and while a download runs ("a download is already running"). */
  export async function installMembers(members: readonly SetMember[]): Promise<DownloadSetResult | { refused: string }>;
  ```

  `downloadSet.ts` exports `type DownloadSetResult` (its answer, named). `IndexState.download` becomes `{ ids, id, name,
  version, percent, member, of }`: every member's id, the one downloading (1-based `member` of `of`) and its name.
  `progressText(download)` reads `Downloading <name> 42%` for a set of one and `Downloading <name> (1 of 2) 42%` for
  more, `Installing...` at 100. `indexPage` shows a row's progress when its id is any of `ids`, so the asked pack's
  row shows its provider's progress. The single-pack `download()` is a set of one. `forgetPackListing()` runs after
  each member that installed. `checkNow()` returns the in-flight check's promise when one runs, and `heldOrCached()`
  answers the held index, else waits for an in-flight check, else reads the cache (never the network).
- **The result notice of a set** (`setInstallNotice(result, installedAsked?)`, `offerText.ts`): every member's
  `installNotice` body joined, then the refusal if one stopped the set, then `<id> <v> is installed already; it loads at
  the next launch.` with `installedAsked`. Title `Pack Installed` (one) or `Packs Installed` (more), `Install
  Incomplete` when one or more installed and a refusal then stopped the set, `Install Failed` when nothing installed.
  The offer's `then` rides on the notice only when every member loaded now, `installedAsked` is absent and the offer is
  still the pending modal when the result arrives (a retry could not succeed otherwise).
- **The offer modal** (`PendingModal` kind `packOffer`):

  ```ts
  { kind: "packOffer"; title: string; lead: readonly string[]; choices: readonly OfferChoice[];
    providers: Readonly<Record<string, string>>; lookUp?: () => Promise<{ lead: string[]; choices: OfferChoice[] }>;
    then?: () => void }
  interface OfferChoice { key: string; label: string; answer: SetAnswer;
    resolve?: (providers: Readonly<Record<string, string>>) => SetAnswer }
  ```

  Tree: `lead` as info rows; **Cancel** first; each choice a submenu `label`: a `{members}` answer lists per member
  `<name> <version>`, `License: <license>`, `Source: <source>` and a button `Install` (`Install 2 Packs` for more),
  disabled while busy; a `{choice}` answer lists `choiceLead(platform)` and one button per provider; a `{refused}`
  answer is `Cannot install: <reason>`. **Look Up Online...** shows when `lookUp` is set and calls it (it awaits
  `checkNow()`, then recomputes). A progress row shows while a download runs.
  - **A provider pick** is a pure reducer, `pickProvider(offer, key, platform, id): offer`, that adds the pick to
    `providers` (earlier picks kept) and replaces that choice's answer with `resolve(providers)`; `resolve` calls
    `installSet` with a fresh `resolveContext()` at press time.
  - **Install** runs `installMembers`, then raises `setInstallNotice` through `notify`. A `packOffer` is one of the
    kinds `offerNotice` replaces. The notice kind gains `then?: () => void`, run from its OK, and the offer's `then`
    rides on it when the set installed with no refusal and the modal epoch has not moved. So the result is read before
    the ROM opens, and a dirty project's confirm then comes after it.
  - **Cancel while a download runs** closes the modal; the download goes on (its progress shows in Settings > Packs >
    Available), its notice still shows when it ends, and `then` is dropped (the epoch moved).
- **Offers never displace another modal.** `offerPacks(offer)` raises a `packOffer` only over nothing, a notice or
  Missing Packs (the `offerNotice` rule); over a relink, confirm or song prompt it is dropped with a console line.
- **The UI's set texts** (`offerText.ts`, pure): `memberRows`, `choiceLead(platform)` (`<platform> is provided by more
  than one pack:`), `setInstallNotice`, `romOfferLead(fileName, state)`. `setLines` stays the CLI's. Names, versions,
  licences and file names come from data.
- **Which failures offer, and what retries** (`offerRom(path, retry, from)` in the hook):
  - **A pick** (Load..., Add Instance, Replace Instance, Swap ROM): when the file exists with bytes and `classifyRom`
    answers `"unknown"`. With no index held or cached, the lead says so and Look Up Online... shows.
  - **A drop:** only when the held or cached index matches the file (`packsForRom` finds a console or cart match); a
    non-ROM dropped by mistake (a .txt, a .png) stays ignored, as today. `resolveDropAction`'s final `ignore` carries
    the unclassified paths for this.
  - **Retries:** Load... `loadRomAsProject(path)`; Add `addSystem(path)` and its link group; Replace `replaceSystem(id,
    path)` behind the song guard; Swap `swapRom(id, path)`; a drop re-runs `resolveDropAction`. Every system id is
    mapped through `systems.currentId(id)` at retry time (a live load can rebuild systems under new ids).
- **The offer's text:** title `No Pack Opens This ROM`; lead `No installed pack opens <file name>.`; cart matches first
  (label `<name> <version> (adds to this ROM)`), then console matches (`<name> <version>`). With no index held or
  cached the lead adds `No pack index is cached yet.`; with an index that answers nothing, `No pack in the index opens
  this file.` Both show Look Up Online... (for a pick; a drop does not offer then).
- **The Missing Packs notice:** each missing pack the held or cached index offers gets a row `Install
  <MissingPack.name>...`
  (for a need with no provenance, `MissingPack.name` is `needs.ts`'s platform text) that opens the offer modal with
  that pack's one choice; opening it calls `notices.covered()`, so Cancel returns to the notice. After a set installs,
  the queue is cleared and the notice recomputed from `project.missingPacks()` (raised again only if packs are still
  missing). None offered: Look Up Online... (recompute after the fetch). OK stays first; Install from File... stays.
- **The open dialogs' filter** (`pickRom`, `browseSwap`, `pairSav`; not Export, relink Locate or a card's dialog)
  appends the cached index's console-rule extensions from `src/packs/resolve/offerExtensions.ts`
  (`setOfferExtensions(list)`, `offerExtensions()`), which `packIndex.ts`'s publish sets from the held index;
  `resetPackIndexForTest` clears them. The UI mount reads the cache once (`loadCached`, no network).
- **The Suggested Pack row:** `ui/app/packHints.ts` keeps, per live system with a ROM file (not embedded, not a
  placeholder), the cart matches of the held index whose set has members, then (only when there is a match) the ROM's
  SHA-256. Inputs: the systems' ROM paths, the index version and the pack status revision (an install moves it). The
  system's menu, top level after its existing rows, gains `Suggested Pack: <name>` (id `inst-suggest-<pack id>`) unless
  the hash is in `packs.dismissedHints`: the member rows, `Install...` (opens the offer modal with that set) and `Don't
  Suggest for This ROM`. `dismissedHints`: lowercase SHA-256 hex, at most 256, oldest dropped, written only when
  non-empty, no migration (an older build drops it on its next write, as with `checkUpdatesAtLaunch`; spec/05 says so).
- **Available's Install:** `installSet(index, resolveContext(), id)`; exactly the asked pack: today's install; anything
  else (a longer set, `installedAsked`, a choice, a refusal) opens the offer modal with one choice labelled `<name>
  <version>`. `offerPacks` reaches the packs menu and the instance menu through `MenuContext` (`menuDefs.ts`).

## File structure

| File | Responsibility |
|---|---|
| `packages/retroplug/src/packs/resolve/offerText.ts` | `memberRows`, `choiceLead`, `setInstallNotice`, `romOfferLead` |
| `packages/retroplug/src/packs/resolve/offerExtensions.ts` | the open dialogs' extra extensions |
| `packages/retroplug/src/packs/index/downloadSet.ts` | `DownloadSetResult` |
| `packages/retroplug/src/fileSelection.ts`, `src/fileDrop.ts` | the open dialogs' filter; `ignore`'s paths |
| `packages/retroplug/src/userConfig.ts`, `userConfigStore.ts` | `packs.dismissedHints`, `dismissPackHint(sha)` |
| `packages/retroplug/src/packs/packIndexPage.ts` | the set's download shape, `progressText` |
| `packages/retroplug/ui/app/packIndex.ts` | `installMembers`, `heldOrCached`, `checkNow`'s promise, the extensions |
| `packages/retroplug/ui/app/offerState.ts` | `pickProvider`, the offer's pure reducers |
| `packages/retroplug/ui/app/packHints.ts` | per-system cart matches and hashes |
| `packages/retroplug/ui/app/projectModals.ts`, `useProjectModals.ts` | `packOffer`, the notice's `then`, `offerPacks`, `offerRom`, Missing Packs |
| `packages/retroplug/ui/screens/menu/menuDefs.ts`, `packsMenu.ts`, `ui/app/packIndexActions.ts` | the picks' offers, the Suggested Pack row, Available's Install, `MenuContext.offerPacks`/`offerRom` |
| `packages/retroplug/ui/App.tsx`, `ui/stores/StoreProvider.tsx` | the drop's offer; the mount's cache read |
| `packages/retroplug/test-ui/_packIndexFixture.ts`, `scripts/run-ui-tests.mjs` | the fixture index; the slugs |

---

### Task 1: the fixture index and a live console install in the UI harness, proven on CI

**Files:** `test-ui/_packIndexFixture.ts`, `scripts/run-ui-tests.mjs`, `test-ui/packs-native-install.test.ts`

- [ ] **Step 1:** Generalise the fixture: `serveIndex(entries: { id, version }[])` serves a signed index over the staged
  archives `<romDir>/<id>-<version>.rppack`, reading each one's API level, name and fields (`provides.platforms`,
  `requires`, `romRules`) from its staged `pack.json`, and sets `RETROPLUG_PACK_INDEX` and `RETROPLUG_PACK_INDEX_KEY`.
  `serveTsfixIndex` becomes a wrapper so the existing tests pass unchanged.
- [ ] **Step 2:** The runner: the slugs in Decisions, each staging `consolefix-1.0.0.rppack` and
  `consolefix-cart-1.0.0.rppack` with their `pack.json`; `cart.rpfix` and `cart2.rpfix` written into the roms dir;
  `packs-cart-hint` in `PACK_TESTS` and `MUST_LOAD` with consolefix on the path.
- [ ] **Step 3:** `packs-native-install.test.ts`, with existing calls only: serve an index over consolefix; `await
  settle(downloadPack("consolefix"))`; installed and loaded; `stores.project.systems.addSystem(<tone.rpfix>)` returns an
  id. If a live native install does not load in the UI harness, stop and report.
- [ ] **Step 4: Run** `pnpm test:ui packs-native-install`, `packs-available`, `packs-update`, `packs-missing-install`
  and `pnpm test:ui:packs packs-native-install` (if the packs mode takes a slug; else the whole tier): exit 0.
  **Commit** `test: the UI harness serves an index over any fixture pack and installs a console pack live`.
- [ ] **Step 5: Push and dispatch** `build.yml` (`gh workflow run build.yml --ref feature/modularize`), and wait for it:
  the UI tier runs on Linux x64, arm64, macOS and Windows, and a live native install that fails on one of them must
  show up now, not at Gate B. A failure there is diagnosed before Task 2.

### Task 2: the store installs a set

**Files:** `ui/app/packIndex.ts`, `src/packs/packIndexPage.ts`, `src/packs/index/downloadSet.ts`,
`src/packs/resolve/offerText.ts` (`setInstallNotice`), `ui/screens/menu/packsMenu.ts` (:32, :47, the progress calls);
tests: `test/packs/pack-index-state.test.ts` (:290), `test/packs/pack-index-page.test.ts` (:206-209),
`test/menu/packs-menu.test.ts` (:205, :248), `test/packs/offer-text.test.ts`

- [ ] **Step 1: Failing tests:** `installMembers` refuses with no index and while a download runs; a two-member set
  publishes `member` 1 then 2 of 2 with each member's name and every id in `ids`, then clears `download`, and returns
  `downloadSet`'s answer; `checkNow()` during a check returns that check's promise; `heldOrCached()` waits for an
  in-flight check; `progressText` for one and for a set; the asked pack's Available row shows its provider's progress;
  `setInstallNotice` for all loaded, one taking effect at the next launch, a refusal after one installed, nothing
  installed, and `installedAsked`. Update the pinned texts and the download shape in the three existing test files.
- [ ] **Step 2: Implement** per Decisions.
- [ ] **Step 3: Run** `pnpm test packs`, `pnpm test menu/packs-menu`, `pnpm test menu/recorded-trees`, `pnpm typecheck`:
  exit 0. **Commit** `ui: the pack store installs a set, one download at a time`.

### Task 3: the offer modal

**Files:** `ui/app/projectModals.ts`, `ui/app/useProjectModals.ts`, `ui/app/offerState.ts`,
`src/packs/resolve/offerText.ts`; tests: `test/menu/project-modals.test.ts`, `test/menu/offer-state.test.ts`,
`test/packs/offer-text.test.ts`

- [ ] **Step 1: Failing tests:** over `buildProjectModal`: Cancel first, the lead, a two-member choice's six rows and
  `Install 2 Packs`; a choice's lead and provider buttons; a refusal's row; Look Up Online... only with `lookUp`; the
  Install button disabled and a progress row while busy. Over `offerNotice`: a notice replaces a `packOffer`. Over
  `pickProvider`: a pick replaces that choice's answer and keeps an earlier pick. The notice's `then` runs on OK only.
  The texts of `memberRows`, `choiceLead`, `romOfferLead`.
- [ ] **Step 2: Implement** the kind, the notice's `then`, the reducer, the hook's handlers (`installChoice`,
  `pickProvider`, `lookUp`) and `offerPacks` (raising only over nothing, a notice or Missing Packs), with the epoch
  guard on `then`.
- [ ] **Step 3: Run** `pnpm test menu/project-modals`, `menu/offer-state`, `pnpm test packs`, `pnpm typecheck`, `pnpm
  check:boundaries`: exit 0. **Commit** `ui: one offer modal for a pack's set, with its licences`.

### Task 4: the Missing Packs notice offers

**Files:** `ui/app/projectModals.ts` (`missingPacks`), `ui/app/useProjectModals.ts`; tests:
`test/menu/project-modals.test.ts`, `test-ui/packs-missing-offer.test.ts`

- [ ] **Step 1:** Per Decisions: `heldOrCached()` when the notice is raised, `missingPackOffers`, the rows, `covered()`
  on opening an offer, the queue cleared and the notice recomputed after an install, Look Up Online... when none is
  offered. Pure tree tests for the offered and the look-up forms.
- [ ] **Step 2: UI test:** a `.rplg` with a system on the `fixture` platform whose provenance names `consolefix` (shape:
  `src/provenance.ts`; write it as `packs-missing-install.test.ts` writes its project), dropped with consolefix not
  loaded and the index serving it: `Install Console fixture...`; Install; the result notice; OK; the placeholder is a
  live system and the Missing Packs notice does not come back.
- [ ] **Step 3: Run** `pnpm test:ui packs-missing-offer`, `packs-missing-install`, `pnpm test menu/project-modals`:
  exit 0. **Commit** `ui: the Missing Packs notice installs the packs the index has`.

### Task 5: a ROM nothing opens gets an offer, then opens

**Files:** `src/fileDrop.ts`, `ui/app/useProjectModals.ts` (`offerRom`), `ui/screens/menu/menuDefs.ts` (Load
:219-225, Add :1386, Replace :1394, Swap :365, `MenuContext`), `ui/App.tsx` (:287-335); tests:
`test/file-drop/route.test.ts`, `test-ui/packs-rom-offer.test.ts`, `packs-rom-offer-cart.test.ts`,
`packs-rom-lookup.test.ts`

- [ ] **Step 1: Failing pure tests:** `resolveDropAction`'s final `ignore` carries the unclassified paths (and none for
  a missing or empty file).
- [ ] **Step 2: Implement** `offerRom(path, retry, from)` per Decisions (a pick always offers; a drop only on a match),
  each call site with its retry and `currentId` mapping, and `MenuContext.offerRom`.
- [ ] **Step 3: UI tests:**
  - `packs-rom-offer`: an index over consolefix; drop `tone.rpfix`: `No installed pack opens tone.rpfix.` and `Console
    fixture 1.0.0`; Install; the result notice; OK; a system with that ROM is live. A dropped `.txt` raises nothing.
  - `packs-rom-offer-cart`: an index over both; Load... on `cart.rpfix` (the file browser stubbed as the existing tests
    do): the cart choice (`Console fixture cart 1.0.0 (adds to this ROM)`) is listed before the console's, its submenu
    shows both packs; Install; both load; OK; the ROM is open.
  - `packs-rom-lookup`: an index served but never fetched; Load... on `tone.rpfix`: `No pack index is cached yet.` and
    Look Up Online...; pressing it lists `Console fixture 1.0.0`.
- [ ] **Step 4: Run** `pnpm test file-drop/route`, `pnpm test`, `pnpm test:ui packs-rom-offer packs-rom-offer-cart
  packs-rom-lookup` (or one at a time), `pnpm typecheck`, `pnpm check:boundaries`: exit 0. **Commit** `ui: a ROM no
  pack opens offers the pack that would, then opens`.

### Task 6: the open dialogs offer the index's extensions

**Files:** `src/packs/resolve/offerExtensions.ts`, `src/fileSelection.ts` (`pickRom`, `browseSwap`, `pairSav`),
`ui/app/packIndex.ts` (publish, `resetPackIndexForTest`), `ui/stores/StoreProvider.tsx`; tests: the fileSelection
tests (find them), `test/menu/recorded-trees.test.ts`

- [ ] **Step 1: Failing tests:** with extensions set, the three open dialogs' patterns gain them (de-duplicated,
  lowercase) and Export, relink Locate and the cards' `romPatterns` do not; with none set, unchanged; the store's
  publish sets them from a held index's console rules and reset clears them.
- [ ] **Step 2: Implement**, and the mount's `loadCached`.
- [ ] **Step 3: Run** `pnpm test`, `pnpm test menu/recorded-trees` (unchanged: no index is held there), `pnpm test:ui
  packs-available`, `pnpm typecheck`: exit 0. **Commit** `ui: the open dialogs offer the cached index's ROM extensions`.

### Task 7: the Suggested Pack row

**Files:** `src/userConfig.ts`, `src/userConfigStore.ts`, `ui/app/packHints.ts`, `ui/screens/menu/menuDefs.ts` (the
system's menu); tests: the user-config tests (find them), `test/menu/*` for the row, `test-ui/packs-cart-hint.test.ts`

- [ ] **Step 1: Failing tests:** `dismissedHints` reads, de-duplicates, keeps the newest 256, is omitted when empty (a
  file without it round-trips byte for byte); `dismissPackHint(sha)` writes it; `packHints` gives a match (members,
  name, hash) for a ROM a held index's cart rule matches, none when dismissed, none for an embedded ROM, and hashes no
  ROM without a match (a counting digest seam); the row's tree.
- [ ] **Step 2: Implement** per Decisions; the App re-renders on the hint store's revision.
- [ ] **Step 3: UI test** (`packs-cart-hint`: consolefix loaded from the path, an index over consolefix-cart): open
  `cart2.rpfix`; its menu shows `Suggested Pack: Console fixture cart`; `Don't Suggest for This ROM`; the row is gone
  and `config.json` (read from disk) holds its hash. Then open `cart.rpfix`: the row; `Install...`; Install; the notice;
  the row is gone (the pack is installed).
- [ ] **Step 4:** `pnpm test menu/recorded-trees` unchanged (no index there); if it moves, re-record the named cases
      with
  `RP_MENU_MATRIX_UPDATE` and say why in the test's header. Run `pnpm test`, `pnpm test:ui packs-cart-hint`, `pnpm
  typecheck`: exit 0. **Commit** `ui: a ROM a cart pack matches gets a Suggested Pack row`.

### Task 8: Available installs a pack's set

**Files:** `ui/app/packIndexActions.ts`, `ui/screens/menu/packsMenu.ts`, `ui/screens/menu/menuDefs.ts`
(`PacksSubmenuDeps`); tests: `test/menu/packs-menu.test.ts`, `test-ui/packs-set-confirm.test.ts`

- [ ] **Step 1:** Per Decisions; a pure test for the decision (one pack installs; a set, `installedAsked`, a choice or a
  refusal opens the offer).
- [ ] **Step 2: UI test:** an index over both, neither installed: Settings > Packs > Available > Console fixture cart >
  Install opens the offer with both packs and their licences; Install; both load; both rows read loaded.
- [ ] **Step 3: Run** `pnpm test menu/packs-menu`, `pnpm test:ui packs-set-confirm`, `packs-available`: exit 0.
  **Commit** `ui: Available installs a pack with the packs it needs`.

### Task 9: docs and Gate B

**Files:** `spec/03-ts-layer.md` (the offers, the Suggested Pack row, the store's set install),
`spec/05-data-persistence.md`
(`packs.dismissedHints` and an older build dropping it), `spec/06-build-test.md` (the UI tests, the fixture, the
slugs), `spec/07-remaining-work.md` (delete 5b's item, as AGENTS.md says; add the open items found true), the loading
design's road, `docs/downloadable-packs-part5-design.md` (status; the cart hint is a menu row).

- [ ] **Step 1:** Write them (120 columns, no em dashes, no "step N"; never a JS `String.replace` whose replacement
  holds a `$`). **Commit** `docs: part 5b is built: the offers in the UI`.
- [ ] **Step 2: The local verify set**, exit codes into `.superpowers/part5/gate-b-local.txt`: `./build.sh`, `pnpm
  typecheck`, `pnpm check:boundaries`, `pnpm test`, `pnpm test:native`, `pnpm test:native:packs`, `pnpm test:plugin`,
  `pnpm test:ui`, `pnpm test:ui:packs`, `pnpm test:cli-ts`, `pnpm test:cli-ts:packs`. All exit 0.
- [ ] **Step 3: Push**, dispatch `build.yml`, record the run in `.superpowers/part5/gate-b-ci.txt`.

## Open questions this plan leaves (to spec/07 when found true)

- The offers appear only in an open editor; an editor-less plugin instance shows none (as every modal).
- The Suggested Pack row is easy to miss by design; nothing else announces a cart pack.
- With no index cached, a ROM no installed pack registers is not in the open dialogs' filter, and a drop of one raises
  nothing; a pick through All Files (where a dialog has it) reaches the offer.
- A ROM is hashed once per path and size; a ROM rewritten in place at the same size keeps its old hash until relaunch.
- A download outlives a cancelled offer; its notice still shows, and the action it was for does not run.
