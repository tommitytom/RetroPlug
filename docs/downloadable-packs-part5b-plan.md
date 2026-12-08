# Downloadable packs part 5b: the offers in the UI. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the UI offers the packs a file needs, installed in order on one confirm that shows every licence: the Missing
Packs notice gains Install rows, a ROM nothing opens gets an offer (and opens once the pack is in), the open dialog
offers the cached index's ROM extensions, a ROM that matches a cart pack gets a quiet Suggested Pack row in its system's
menu, and Settings > Available installs a pack's whole set.

**Architecture:**
- **One download at a time, sets included.** `ui/app/packIndex.ts` (the Available page's store) gains `installSet`, so a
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

## Decisions this plan makes

- **The store's set install** (`packIndex.ts`):

  ```ts
  /** Install a resolved set, providers first, through downloadSet with the held index. Refuses with no index ("check
   *  for packs first") and while a download runs ("a download is already running"). */
  export async function installSet(members: readonly SetMember[]): Promise<DownloadSetResult | { refused: string }>;
  ```

  `IndexState.download` becomes `{ id, version, percent, member: number, of: number }` (the member being downloaded,
  1-based, and the set's size; a single install is member 1 of 1). `progressText` reads `Downloading <id> 42%` for a set
  of one and `Downloading <id> (1 of 2) 42%` for a longer one, `Installing...` at 100. The single-pack `download()` goes
  through the same path as a set of one. `forgetPackListing()` runs after every member that installed.
- **The result notice of a set** (`setInstallNotice(result, installedAsked?)` in `offerText.ts`): every member's
  `installNotice` body line joined, then the refusal if one stopped the set, then `<id> <v> is installed already; it
  loads at the next launch` when the asked pack was installed and refused. Title `Packs Installed`, or `Install Failed`
  when nothing installed.
- **The offer modal** (`PendingModal` kind `packOffer`):

  ```ts
  { kind: "packOffer"; title: string; lead: readonly string[]; choices: readonly OfferChoice[];
    lookUp: boolean; after?: () => void }
  interface OfferChoice { key: string; label: string; answer: SetAnswer; resolve?: (providers: Record<string, string>) => SetAnswer }
  ```

  Tree: `lead` as info rows; **Cancel** first (the cursor opens on it); each choice a submenu labelled `label`: a
  `{members}` answer lists one info row per member (`<name> <version>`, `License: <license>`, `Source: <source>`) and a
  button `Install` (`Install 2 Packs` for a set), disabled while busy; a `{choice}` answer lists `<platform> is provided
  by more than one pack:` and one button per provider that replaces the choice's answer with `resolve({ [platform]: id
  })`; a `{refused}` answer is one info row `Cannot install: <reason>`. **Look Up Online...** (when `lookUp`) fetches
  (`checkNow`) and rebuilds the choices; a progress info row shows while a download runs. Install calls `installSet`,
  then replaces the modal with the set's notice and, when something installed and nothing was refused, calls `after`.
- **The UI's set texts** are `offerText.ts`'s (pure, tested): `memberRows(member)`, `choiceLead(platform)`,
  `setInstallNotice`, `romOfferLead(fileName)`. `setLines` stays the CLI's. Pack names, versions, licences and file
  names come from data (the shell names no platform, extension or cart).
- **Which failures offer, and what retries:** `offerRom(path, retry)` runs when the file exists with bytes and
  `classifyRom` answers `"unknown"` (the same test `SystemsStore.unopenedRom` makes). Load... retries
  `loadRomAsProject(path)`; Add Instance `addSystem(path)` and its link group; Replace Instance `replaceSystem(id,
  path)`
  behind the song guard; Swap ROM `swapRom`; a drop re-runs `resolveDropAction` on its paths. A drop's `ignore` gains
  the
  unclassified path. Any other error keeps today's behaviour.
- **The offer's text:** title `No Pack Opens This ROM`; lead `No installed pack opens <file name>.`; choices: cart
  matches first (label `<name> <version> (adds to this ROM)`), then console matches (label `<name> <version>`); with the
  cached index answering nothing, the lead adds `The cached pack index has none that does.` (or `No pack index is cached
  yet.`) and Look Up Online... shows.
- **The Missing Packs notice:** each missing pack the cached index offers becomes a submenu `Install <name>...` holding
  the same set rows and Install; Look Up Online... shows when the cached index answers none of them. Its existing rows,
  OK first and Install from File... stay. After an install the placeholders come alive through M3's live load.
- **The open dialog's filter** adds the extensions of the cached index's console rules (lowercased, de-duplicated)
  through
  a provider the UI sets: `src/packs/resolve/offerExtensions.ts` holds `setOfferExtensions(list)` and
  `offerExtensions()`, `romPatterns()` appends them, and `packIndex.ts`'s `publish` sets them from the held index. The
  UI's mount reads the cache once (`loadCached`, no network) so the first dialog has them.
- **The cart hint:** for each live system, when the held index has cart matches whose set has members and the ROM's
  SHA-256 is not in `packs.dismissedHints`, the system's menu gains `Suggested Pack: <name>`, a submenu of the member
  rows,
  `Install...` (opens the offer modal for that set) and `Don't Suggest for This ROM`. `dismissedHints` is a list of
  lowercase SHA-256 hex strings, at most 256, the oldest dropped; written only when non-empty.
- **Available's set confirm:** Install on an Available pack resolves `installSet`; a set of one installs as today; a
  longer set, a choice or `installedAsked` opens the offer modal with that one choice.

## File structure

| File | Responsibility |
|---|---|
| `packages/retroplug/src/packs/resolve/offerText.ts` | `memberRows`, `choiceLead`, `setInstallNotice`, `romOfferLead` |
| `packages/retroplug/src/packs/resolve/offerExtensions.ts` | the dialog's extra extensions |
| `packages/retroplug/src/fileSelection.ts` | `romPatterns()` appends them |
| `packages/retroplug/src/fileDrop.ts` | `ignore` carries the unclassified path |
| `packages/retroplug/src/userConfig.ts`, `userConfigStore.ts` | `packs.dismissedHints`, `dismissPackHint(sha)` |
| `packages/retroplug/ui/app/packIndex.ts` | `installSet`, the set's progress, the extensions |
| `packages/retroplug/ui/app/packHints.ts` | per-system cart matches and ROM hashes |
| `packages/retroplug/ui/app/projectModals.ts`, `useProjectModals.ts` | `packOffer`, `offerRom`, the Missing Packs rows |
| `packages/retroplug/ui/screens/menu/menuDefs.ts`, `packsMenu.ts` | the failure paths, the Suggested Pack row, Available's confirm |
| `packages/retroplug/ui/App.tsx`, `ui/stores/StoreProvider.tsx` | the drop's offer, the mount's cache read |
| `packages/retroplug/test-ui/_packIndexFixture.ts` | a fixture index over any staged archives, with their fields |
| `packages/retroplug/scripts/run-ui-tests.mjs` | the new slugs' archives and packs |
| `packages/retroplug/test/...`, `test-ui/packs-{rom-offer,missing-offer,cart-hint,set-confirm}.test.ts` | the tests |

---

### Task 1: the fixture index and a live console install in the UI harness (a spike that stays as a test)

**Files:** `test-ui/_packIndexFixture.ts`, `scripts/run-ui-tests.mjs`, `test-ui/packs-rom-offer.test.ts` (first case
only)

- [ ] **Step 1:** Generalise the fixture: `serveIndex(entries: { id, version, name?, fields?: { provides?, requires?,
  romRules? } }[])` serves a signed index over the staged archives `<romDir>/<id>-<version>.rppack`, reading each
  archive's API level and fields from its staged `pack.json` (as `serveTsfixIndex` reads tsfix's), and sets
  `RETROPLUG_PACK_INDEX` and `RETROPLUG_PACK_INDEX_KEY`. Keep `serveTsfixIndex` as a wrapper so existing tests pass.
- [ ] **Step 2:** In `run-ui-tests.mjs`, stage `consolefix-1.0.0.rppack` and `consolefix-cart-1.0.0.rppack` (with their
  `pack.json`) for the slugs `packs-rom-offer`, `packs-missing-offer`, `packs-cart-hint` and `packs-set-confirm`, and
  write a `cart.rpfix` into the roms dir for them (`RPFX\x1a\x01\x00\x00CARTFIX `, 16 bytes; written by the runner,
  never a path literal in a test). `packs-cart-hint` also puts `consolefix` on `RETROPLUG_PACK_PATH` (as
  `packs-settings` does), the others do not.
- [ ] **Step 3:** The first case of `packs-rom-offer.test.ts`, a spike proving the harness can do what 5b needs,
  through existing calls only: serve an index over consolefix; `await settle(downloadPack("consolefix"))` (or the
  store's `install`); the answer is installed and loaded; then `stores.project.systems.addSystem(<tone.rpfix>)` returns
  an id. If a live native install does not load in the UI harness, stop and report (the plan's offers that install a
  console pack would then be proven only in the CLI tier, and Task 5's test changes).
- [ ] **Step 4:** Run `pnpm test:ui packs-rom-offer` and the existing `packs-available`, `packs-update`: exit 0.
  **Commit** `test: the UI harness serves an index over any fixture pack and installs a console pack live`.

### Task 2: the store installs sets

**Files:** `ui/app/packIndex.ts`, `src/packs/packIndexPage.ts` (`progressText`, the download shape),
`src/packs/resolve/offerText.ts` (`setInstallNotice`), tests: `test/packs/pack-index-state.test.ts`,
`test/packs/pack-index-page.test.ts`, `test/packs/offer-text.test.ts`

- [ ] **Step 1: Failing tests:** `installSet` with no index refuses `check for packs first`; while a download runs,
  `a download is already running`; a two-member set publishes `member: 1, of: 2` then `member: 2, of: 2`, clears
  `download` at the end and returns `downloadSet`'s answer (use downloadPack's `install` seam through a test hook the
  store accepts, or a served index as the existing state tests do); `progressText` for both shapes;
  `setInstallNotice` for: all loaded, one taking effect at the next launch, a refusal after one installed, nothing
  installed, and `installedAsked`.
- [ ] **Step 2: Implement** per Decisions. `download(id, want)` becomes a set of one through the same path.
- [ ] **Step 3: Run** `pnpm test packs`, `pnpm test menu/packs-menu`, `pnpm typecheck`: exit 0. **Commit** `ui: the pack
  store installs a set, one download at a time`.

### Task 3: the offer modal

**Files:** `ui/app/projectModals.ts`, `ui/app/useProjectModals.ts`, `src/packs/resolve/offerText.ts`, tests:
`test/menu/project-modals.test.ts`, `test/packs/offer-text.test.ts`

- [ ] **Step 1: Failing tests** (pure, over `buildProjectModal`): a `packOffer` with one two-member choice gives Cancel
  first, the lead rows, a submenu with six member rows and `Install 2 Packs`; a choice answer gives the lead and one
  button per provider, pressing one replaces the answer with `resolve`'s; a refusal gives `Cannot install: <reason>`;
  `lookUp` adds Look Up Online...; while busy the Install button is disabled and the progress row shows; `memberRows`,
  `choiceLead`, `romOfferLead` texts.
- [ ] **Step 2: Implement** the kind, its handlers in `useProjectModals` (`installChoice(key)`, `pickProvider(key,
  platform, id)`, `lookUp()`), and `offerPacks(offer)` returned by the hook for the callers below. Install replaces the
  modal with `setInstallNotice` through `notify` and then calls `after` when the set installed with no refusal.
- [ ] **Step 3: Run** `pnpm test menu/project-modals`, `pnpm test packs`, `pnpm typecheck`, `pnpm check:boundaries`:
  exit 0. **Commit** `ui: one offer modal for a pack's set, with its licences`.

### Task 4: the Missing Packs notice offers

**Files:** `ui/app/projectModals.ts` (the `missingPacks` tree), `ui/app/useProjectModals.ts`, tests:
`test/menu/project-modals.test.ts`, `test-ui/packs-missing-offer.test.ts`

- [ ] **Step 1:** When the notice is raised, `loadCached()`; with an index held, `missingPackOffers(index,
  resolveContext(), packs)`; each offered pack becomes `Install <name>...` opening the offer modal with its choice
  (`after` closes it); none offered and the index lacks an answer: Look Up Online... (fetch, then recompute). Pure tree
  tests for both.
- [ ] **Step 2: UI test:** a `.rplg` whose system is on the `fixture` platform with provenance naming `consolefix`
  (write it as `packs-missing-install.test.ts` writes its tsfix project; check the provenance shape in
  `src/provenance.ts`) dropped with consolefix not loaded and the index serving it: the notice shows `Install Console
  fixture...`; Install installs it; the placeholder becomes a live system.
- [ ] **Step 3: Run** `pnpm test:ui packs-missing-offer`, `packs-missing-install`, `pnpm test menu/project-modals`:
  exit 0. **Commit** `ui: the Missing Packs notice installs the packs the index has`.

### Task 5: a ROM nothing opens gets an offer, and the dialog offers the index's extensions

**Files:** `src/fileDrop.ts`, `src/fileSelection.ts`, `src/packs/resolve/offerExtensions.ts`,
`ui/app/useProjectModals.ts`
(`offerRom`), `ui/screens/menu/menuDefs.ts` (Load :219-225, Add :1386, Replace :1394, Swap :365), `ui/App.tsx`
(:287-335),
`ui/stores/StoreProvider.tsx` (the mount's `loadCached`), tests: `test/files/*` (find the fileDrop and fileSelection
tests), `test-ui/packs-rom-offer.test.ts`

- [ ] **Step 1: Failing pure tests:** `resolveDropAction` on an unclassified file answers `ignore` with its path; on a
  missing or empty file, `ignore` with no path; `romPatterns()` appends `offerExtensions()` (patterned as the existing
  ones) and stays unchanged with none set.
- [ ] **Step 2: Implement** `offerRom(path, retry)` in the hook: `loadCached()`, `packsForRom` over a `fileRangeReader`
  with `resolveContext()`, then `offerPacks` with the texts in Decisions (or, with no match and no cache, the lead and
  Look Up Online...). Thread every failure in the table of Decisions to it through `ctx.offerRom` (menu) and
  `modals.offerRom` (App), each with its retry.
- [ ] **Step 3: UI test** (`packs-rom-offer`, after Task 1's case, on a fresh state): drop `tone.rpfix` with nothing
  loading it and an index over consolefix: the offer shows `No installed pack opens tone.rpfix.` and `Console fixture
  1.0.0`; Install; the notice; OK; a system with that ROM is live. Then Load... on `cart.rpfix` with an index over both
  (consolefix not installed in this case's fresh root if the harness allows; otherwise a second slug): the cart choice
  is listed first with both packs. With no cached index the lead says so and Look Up Online... fetches and lists the
  choice.
- [ ] **Step 4:** Check `test/menu/recorded-matrix.json` still passes (`pnpm test menu/recorded-trees`); the N8 dialog's
  recorded filter must not move (no index is held there). Run `pnpm test`, `pnpm test:ui packs-rom-offer`, `pnpm
  typecheck`, `pnpm check:boundaries`: exit 0. **Commit** `ui: a ROM no pack opens offers the pack that would, then
  opens`.

### Task 6: the Suggested Pack row

**Files:** `src/userConfig.ts`, `src/userConfigStore.ts`, `ui/app/packHints.ts`, `ui/screens/menu/menuDefs.ts` (the
system's menu), tests: `test/config/*` (find the user-config tests), `test/menu/*` for the row,
`test-ui/packs-cart-hint.test.ts`

- [ ] **Step 1: Failing tests:** the config's `dismissedHints` reads, de-duplicates, keeps the newest 256 and is omitted
  when empty (a file without it round-trips byte for byte); `dismissPackHint(sha)` writes it; the store
  `packHints` gives, for a system whose ROM a held index's cart rule matches and whose hash is not dismissed, the match
  (members, name); a dismissed hash gives none; the row's tree (pure): `Suggested Pack: <name>` with the member rows,
  `Install...` and `Don't Suggest for This ROM`.
- [ ] **Step 2: Implement.** `packHints.ts` keeps `Map<romPath, { sha, matches }>`, recomputed (async, coalesced) when
  the systems' ROM paths or the held index change, hashing a ROM with `crypto.subtle.digest` once per path and size; it
  bumps a revision the App already re-renders on (reuse `usePackStatusRevision`'s inputs or add one). The instance menu
  adds the row only from the map, synchronously.
- [ ] **Step 3: UI test:** consolefix loaded (PACK_PATH), `cart.rpfix` opened, an index over consolefix-cart: the
  system's menu shows `Suggested Pack: Console fixture cart`; `Install...` opens the offer, Install installs it (a
  TS-only
  pack, its platform loaded, so it loads now); the row is gone. A second ROM: `Don't Suggest for This ROM` removes the
  row and `config.json` holds its hash; a reboot of the UI keeps it gone.
- [ ] **Step 4:** `pnpm test menu/recorded-trees` still passes (no index in the matrix, so no row); if it moves,
      re-record
  the named cases with `RP_MENU_MATRIX_UPDATE` and document it in the test's header. Run `pnpm test`, `pnpm test:ui
  packs-cart-hint`, `pnpm typecheck`: exit 0. **Commit** `ui: a ROM a cart pack matches gets a Suggested Pack row`.

### Task 7: Available installs a pack's set

**Files:** `ui/app/packIndexActions.ts`, `ui/screens/menu/packsMenu.ts`, tests: `test/menu/packs-menu.test.ts`,
`test-ui/packs-set-confirm.test.ts`

- [ ] **Step 1:** `installAvailable(id)`: `installSet(index, resolveContext(), id)`; a set of exactly the asked pack
  installs as today; otherwise `offerPacks` with one choice (label `<name> <version>`). Pure test for the decision.
- [ ] **Step 2: UI test:** an index over consolefix and consolefix-cart, neither installed: Settings > Packs > Available
  > Console fixture cart > Install opens the offer listing both packs with their licences; Install installs both in
  order; both rows read loaded.
- [ ] **Step 3: Run** `pnpm test menu/packs-menu`, `pnpm test:ui packs-set-confirm`, `packs-available`: exit 0.
  **Commit** `ui: Available installs a pack with the packs it needs`.

### Task 8: docs and Gate B

**Files:** `spec/03-ts-layer.md` (the offers, the Suggested Pack row, the store's set install), `spec/06-build-test.md`
(the new UI tests and the fixture), `spec/07-remaining-work.md` (5b built; its open items), the loading design's road,
`docs/downloadable-packs-part5-design.md` (status, and where the build differs: the cart hint is a menu row).

- [ ] **Step 1:** Write them (120 columns, no em dashes, no "step N"; never a JS `String.replace` with a `$` in the
  replacement text). **Commit** `docs: part 5b is built: the offers in the UI`.
- [ ] **Step 2: The local verify set**, exit codes into `.superpowers/part5/gate-b-local.txt`: `./build.sh`, `pnpm
  typecheck`, `pnpm check:boundaries`, `pnpm test`, `pnpm test:native`, `pnpm test:native:packs`, `pnpm test:plugin`,
  `pnpm test:ui`, `pnpm test:ui:packs`, `pnpm test:cli-ts`, `pnpm test:cli-ts:packs`. All exit 0.
- [ ] **Step 3: Push** `feature/modularize`, dispatch `build.yml` (`gh workflow run build.yml --ref feature/modularize`;
  it runs on push only for `main`), record the run in `.superpowers/part5/gate-b-ci.txt`.

## Open questions this plan leaves (to spec/07 when found true)

- The offers appear only in an open editor; an editor-less plugin instance shows none (as every modal).
- The Suggested Pack row is easy to miss by design; nothing else announces a cart pack.
- The dialog's extra extensions come from the cached index; with none cached, a `.nes` with no Mesen is still not in
  the filter (dropping it, or All Files where the platform's dialog has it, reaches the offer).
- A ROM is hashed once per path and size; a ROM rewritten in place at the same size keeps its old hash until relaunch.
