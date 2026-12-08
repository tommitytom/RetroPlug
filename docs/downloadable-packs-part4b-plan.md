# Downloadable packs part 4b: Settings > Packs' Available section, updates and the opt-in launch check. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Settings > Packs lists what the signed index offers and installs it with a button, offers "Update to x.y.z"
on installed packs, shows a download's progress on its row, and has a "Check for Updates at Launch" setting (off by
default) that fetches the index in the background at the first UI mount; the UI host's `fetch` is proven.

**Architecture:**
- **A pure page model plus one UI state module**, as M4b split `packSettings.ts` (pure) from `packActions.ts`
  (actions). `src/packs/packIndexPage.ts` turns an index, the listing and the download state into rows;
  `ui/app/packIndex.ts` holds the fetched index and the one download in flight as an immutable snapshot with a version
  and listeners (the N8 card job's pattern, `packages/n8/ts/ui/n8SdOps.ts:21-60`).
- **Everything stays inside Settings > Packs**, so the Settings order test and the rows around Packs do not move: an
  `Available` submenu, an `Update to x.y.z` button in an installed pack's submenu, and the launch setting as a cycler
  after `Development Packs`.
- **The setting is `packs.checkUpdatesAtLaunch` in config.json**, beside `packs.development`: additive, so no schema
  bump or migration, written only when on.
- **The launch check hangs off the UI's first mount** (`ui/main.tsx` `mountUI`): the UI bundle is evaluated once per
  context, so a module-level once flag is "after launch" in the DPF standalone and SDL and "the first editor open" in the
  plugin, whose control plane nothing pumps without an editor.
- **One push gate (Gate B), pre-approved for CI** (the user, 2026-12-08: pushing existing branches to run CI during part
  4).

**Tech Stack:** TypeScript, React on lv_binding_js (the menu tree), zod (config), the 4a client.

---

## Where this sits

[The part 4 design](downloadable-packs-part4-design.md) section 5. 4a is built (`dc583118c`, CI run 47948599497): the
client in `src/packs/index/`, the CLI's verbs. The survey is `.superpowers/part4/survey-4b.md`; file:line refs were
checked against the tree on 2026-12-08 (`dc583118c`).

## Decisions this plan makes

- **The Packs submenu's children**, in order (ids stable so `Menu.tsx`'s `openItems` survive progress updates):
  1. today's pack rows (`set-pack-<id>`), each installed pack with an update gaining, inside its submenu and before
     Remove, `button("set-pack-<id>-update", "Update to <v>")` (disabled while a download runs) and, while its download
     runs, `infoRow("set-pack-<id>-progress", "Downloading 42%")`;
  2. the warning row, the separator and `Install from File...` (unchanged);
  3. **`submenu("set-packs-available", "Available")`**, whose `onOpen` reads the cached index (never a fetch):
     - `infoRow("set-avail-state", …)`: `Index: checked <age> ago` (minutes, hours or days), `Index: not checked yet`,
       `Index: checking...`, or `Index: <refusal>` (e.g. `Index: this RetroPlug trusts no index key yet …`, which every
       host shows until 4c), with ` (offline)` appended when the last answer came from the cache;
     - `button("set-avail-refresh", "Check Now")` (keepOpen; disabled while checking or downloading);
     - one `submenu("set-avail-<id>", "<name> <version>")` per index pack not installed or loaded (`<name>` alone when no
       version fits), its children: `infoRow`s for the description, `License: …`, `Source: …`, then either
       `button("set-avail-<id>-install", "Install <version>")` (disabled while a download runs) or `infoRow` with the
       reason no version fits, and while its download runs `infoRow("set-avail-<id>-progress", "Downloading 42%")`;
     - `(Nothing Available)` as an `infoRow` when the index has nothing to offer;
  4. `Development Packs` (unchanged);
  5. **`cycler("set-packs-check", "Check for Updates at Launch", OFF_ON, …)`**.
  - The `Packs` row's own label becomes `Packs (Updates)` while an update is known (never in a recorded menu case: no
    index there).
- **Results**: an install or update's answer goes through `notify(installNotice(answer))`, as Install from File does,
  so a refusal reads the same; progress shows on the row. A fetch's refusal shows on `set-avail-state` only (no notice:
  Check Now is a quiet action).
- **One download at a time**: the state module refuses a second (`a download is already running`), and every Install,
  Update and Check Now button is disabled while one runs.
- **Progress**: `downloadPack` gains `onProgress?: (done: number, size: number) => void`, called per chunk; the state
  module rounds to whole percent and only publishes a change of percent.
- **The index's age**: `readCachedIndexInfo(opts?)` answers `{ index, savedAt }` (the cache file's mtime) or
  `undefined`; `readCachedIndex` stays and calls it. A fetch records its own `fetchedAt`.
- **`installedVersions` moves** from `cli/sessions/pack.ts:155-165` to `src/packs/index/chooseVersion.ts` (ui/ may not
  import cli/); the CLI imports it from there.
- **The launch check** runs only when `packs.checkUpdatesAtLaunch` is true: one `fetchIndex()` after the first mount,
  never an install. An editor closed mid-fetch stops the plugin's loop; the fetch's own timeout may then fire on reopen
  and land as a refusal on `set-avail-state`, which is acceptable and documented.
- **Recorded menu cases move on purpose**: the Packs submenu gains two children in every case that lists it; the cases
  are re-recorded with `RP_MENU_MATRIX_UPDATE=<cases>` in the same commit, and the review checks the diff is only those
  rows.

## File structure

| File | Responsibility |
|---|---|
| `packages/retroplug/src/packs/index/downloadPack.ts` | `onProgress` |
| `packages/retroplug/src/packs/index/fetchIndex.ts` | `readCachedIndexInfo` |
| `packages/retroplug/src/packs/index/chooseVersion.ts` | `installedVersions` (moved) |
| `packages/retroplug/cli/sessions/pack.ts` | imports `installedVersions` |
| `packages/retroplug/src/userConfig.ts`, `src/userConfigStore.ts` | `packs.checkUpdatesAtLaunch`, its setter |
| `packages/retroplug/src/packs/packIndexPage.ts` | the pure page model |
| `packages/retroplug/ui/app/packIndex.ts` | the index and download state, its actions, the launch check |
| `packages/retroplug/ui/app/usePackStatus.ts` | re-render on the state's version |
| `packages/retroplug/ui/screens/menu/packsMenu.ts`, `menuDefs.ts` | the rows |
| `packages/retroplug/ui/main.tsx` | the once-per-context launch check |
| tests: `test/packs/{download-pack,fetch-index,choose-version,pack-index-page,pack-index-state}.test.ts`, `test/config/*`, `test/menu/packs-menu.test.ts`, `test/menu/recorded-matrix.json`, `test-ui/packs-available.test.ts`, `scripts/run-ui-tests.mjs` | |

---

### Task 1: the client's three additions

**Files:** `src/packs/index/{downloadPack,fetchIndex,chooseVersion}.ts`, `cli/sessions/pack.ts`; tests
`test/packs/{download-pack,fetch-index,choose-version}.test.ts`, `test/cli/pack-tool.test.ts`.

- [ ] **Step 1: Failing tests.**
  - `download-pack`: a good download with `onProgress` records calls whose `done` rises to the archive's size and whose
    `size` is the index's; a refused download (hash mismatch) may have called it but never past `size`.
  - `fetch-index`: after a good fetch, `readCachedIndexInfo()` answers the same index and a `savedAt` within a few
    seconds of now; with no cache, `undefined`; with a tampered cache, `undefined`.
  - `choose-version`: the `installedVersions` cases move here from `test/cli/pack-tool.test.ts` unchanged.

  Run `pnpm test packs/download-pack`, `pnpm test packs/fetch-index`, `pnpm test packs/choose-version` (one filter
  each): fail.
- [ ] **Step 2: Implement.** `onProgress` is called after each chunk is written, never throws into the download (wrap it:
  a throwing callback is ignored). `readCachedIndexInfo` reads the mtime with `tjs.stat` on `<cache>/.index/signed`
  after `loadCache` verified it, and never rejects. Move `installedVersions` with its doc comment; `pack.ts` imports it.
- [ ] **Step 3: Run** the three filters, `pnpm test cli/pack-tool`, `pnpm typecheck`: exit 0. **Commit** `packs: download
  progress, the cached index's age, and installedVersions beside chooseVersion`.

### Task 2: the setting

**Files:** `src/userConfig.ts` (`PackSettings` :58-60, `packsSchema` :64-72, `configFileShape` :152-188),
`src/userConfigStore.ts` (beside :256-258); tests under `test/config/`.

- [ ] **Step 1: Failing tests** (find the file that tests `packs.development` round trips and `configFileShape`; add
  there): a config with no `packs` reads `checkUpdatesAtLaunch: false`; `{"packs":{"checkUpdatesAtLaunch":true}}` reads
  true; a non-boolean reads false (`.catch(false)`); `configFileShape` writes `packs.checkUpdatesAtLaunch` only when
  true and still writes `packs.development` only when non-empty (each alone, both, neither); a pre-existing config.json
  round-trips byte-identical (the existing case at `test/config/config-sections.test.ts:142-149` must still pass);
  `setCheckPackUpdatesAtLaunch(true)` persists and notifies the `userConfig` channel.
- [ ] **Step 2: Implement** `checkUpdatesAtLaunch: z.boolean().catch(false).default(false)` in `packsSchema` (comment:
  additive, no migration), the `PackSettings` field, the write rule, and the store setter
  `setCheckPackUpdatesAtLaunch(on: boolean)` (`this.update((c) => ({ ...c, packs: { ...c.packs, checkUpdatesAtLaunch:
  on } }))`). Check native `DevelopmentPacks.hpp` reads only `packs.development` and ignores other keys (no change
  there).
- [ ] **Step 3: Run** `pnpm test config`, `pnpm typecheck`: exit 0. **Commit** `config: packs.checkUpdatesAtLaunch, off by
  default`.

### Task 3: the pure page model

**Files:** create `src/packs/packIndexPage.ts`, `test/packs/pack-index-page.test.ts`.

- [ ] **Step 1: Failing tests** over hand-built `PackIndex`, `PackListing` and download states (no hooks):

```ts
export interface DownloadState {
  readonly id: string;
  readonly version: string;
  readonly percent: number; // 0..100
}

export interface IndexState {
  readonly index?: PackIndex;
  readonly at?: number;        // ms since epoch: when the index was fetched or cached
  readonly offline?: string;   // set when the answer came from the cache after a failed fetch
  readonly refusal?: string;   // set when there is no usable index
  readonly checking: boolean;
  readonly download?: DownloadState;
}

export interface AvailableRow {
  readonly id: string;
  readonly label: string;          // "<name> <version>" or "<name>"
  readonly details: readonly string[]; // description, "License: …", "Source: …"
  readonly version?: string;       // the version Install would install
  readonly reason?: string;        // why none fits, when no version
  readonly percent?: number;       // while its download runs
}

export interface IndexPage {
  readonly state: string;          // the set-avail-state text
  readonly available: readonly AvailableRow[];
  readonly updates: ReadonlyMap<string, string>; // installed id -> newer version
  readonly busy: boolean;          // checking or downloading
}

export function indexPage(s: IndexState, listing: PackListing, platform: string, now: number): IndexPage;
export function ageText(ms: number): string; // "less than a minute", "5 minutes", "2 hours", "3 days"
```

  Cases: no index and no refusal: `Index: not checked yet`, nothing available; `checking`: `Index: checking...`; a
  refusal: `Index: <refusal>`; an index fetched 5 minutes ago: `Index: checked 5 minutes ago`, with ` (offline)` when
  `offline` is set; an index pack whose id is installed or loaded (any origin) is not in `available`; one whose
  `chooseVersion` refuses has `reason` and no `version`, label `<name>`; `updates` equals `updatesFor(index,
  installedVersions(listing.rows), platform)`; a download in flight sets `percent` on its available row and `busy`;
  `ageText` boundaries (59 s, 60 s, 59 min, 60 min, 23 h, 24 h; singular "1 minute", "1 hour", "1 day"); names,
  descriptions and details pass through the CLI's control-character stripping (move `plain` from `cli/sessions/pack.ts`
  to `src/packs/index/` beside `installedVersions` if needed, and import it in both).

  Run `pnpm test packs/pack-index-page`: fails.
- [ ] **Step 2: Implement** as typed above; pure (no `tjs`, no hooks, `now` passed in).
- [ ] **Step 3: Run** it and `pnpm typecheck`: exit 0. **Commit** `packs: the Available page's model`.

### Task 4: the state module and its actions

**Files:** create `ui/app/packIndex.ts`; modify `ui/app/usePackStatus.ts`; test `test/packs/pack-index-state.test.ts`
(the pure tier runs on the standalone tjs, so `fetch` and `tjs.serve` work; stub `__rp_packHost` and `__rp_packInstall`
as `test/packs/download-pack.test.ts` does, and serve with `test/packs/indexFixture.ts`'s `serveFiles`).

- [ ] **Step 1: Failing tests.**
  - `checkNow()`: sets `checking` (one listener call), then `index` and `at` from a served index, `checking` false; a
    refused fetch sets `refusal`; an offline answer sets `offline`; a second `checkNow()` while one runs is a no-op.
  - `loadCached()`: answers the cache's index and `savedAt` as `at` without a request reaching the server.
  - `install(id)` / `update(id)`: refused when no index (`check for packs first`), when a download runs (`a download is
    already running`); otherwise `download` is set at 0, percent moves (listeners called once per whole percent), then
    clears, and the action resolves to `downloadPack`'s answer (passing the held index as `opts.index`, so no index
    request reaches the server); `update(id)` installs the version `updatesFor` names.
  - `launchCheck(config)`: with `packs.checkUpdatesAtLaunch` false, no request; true, one `checkNow()`; a second call in
    the same context does nothing (the once flag; a test-only `resetLaunchCheckForTest()` resets it).
  - `snapshot()` is a new object on every change and `version` rises; `subscribe` returns an unsubscribe.
- [ ] **Step 2: Implement** `packIndex.ts`: module state `{ s: IndexState; version: number }`, `snapshot()`,
  `subscribe(fn)`, `checkNow()`, `loadCached()`, `install(id)`, `update(id)`, `launchCheck(config)`. Each change replaces
  the snapshot and calls listeners. No `setTimeout` polling: the download's `onProgress` drives updates. `usePackStatus.ts`
  adds the state's version to its snapshot key and subscribes, as it does `subscribePackListing`.
- [ ] **Step 3: Run** `pnpm test packs/pack-index-state`, `pnpm typecheck`: exit 0. **Commit** `ui: the pack index's state:
  check, install, update and the launch check`.

### Task 5: the rows

**Files:** `ui/screens/menu/packsMenu.ts`, `ui/screens/menu/menuDefs.ts` (:1225-1230), `test/menu/packs-menu.test.ts`,
`test/menu/recorded-matrix.json` (re-recorded), `ui/app/packActions.ts` (if the notify plumbing lives there).

- [ ] **Step 1: Failing tests** in `packs-menu.test.ts`: `packsMenuItems(page, indexPage, act)` (extend the signature;
  keep the existing cases passing with an empty `IndexPage`) builds exactly the Decisions' children, ids and labels: the
  Available submenu with its state row, Check Now, per-pack submenus (details, Install or the reason, the progress row
  while downloading), `(Nothing Available)`; an installed pack with an update has `Update to <v>` before Remove and the
  Packs label `Packs (Updates)`; every Install, Update and Check Now is disabled while `busy`; the launch cycler shows Off
  or On from the config and calls `setCheckPackUpdatesAtLaunch`; Install calls `act.installAvailable(id)`, Update
  `act.update(id)`, Check Now `act.checkNow()`; the Available submenu's `onOpen` calls `act.loadCached()`.

  Run `pnpm test menu/packs-menu`: fails.
- [ ] **Step 2: Implement.** `menuDefs.ts` passes the `IndexPage` (built from `snapshot()`, the listing,
  `packHostInfo()?.platform ?? ""` and `Date.now()`) and the actions: `installAvailable` and `update` await the state
  module and then `notify(installNotice(answer))`, as `installFromFile` does. Buttons are `keepOpen`.
- [ ] **Step 3: The recorded cases.** Run `pnpm test menu/recorded-trees`: the cases listing `set-packs` now differ by
  the two new children. Re-record exactly those with `RP_MENU_MATRIX_UPDATE=<comma-separated case names>` (the test's
  failure names them; `recorded-trees.test.ts:57-76`), then rerun without the variable: exit 0. `git diff --stat
  test/menu/recorded-matrix.json` and a read of the diff show only `set-packs-available`, `set-avail-*` and
  `set-packs-check` rows added (and no other row moved); record that check in the commit message body.
- [ ] **Step 4: Run** `pnpm test menu` (all menu files), `pnpm typecheck`: exit 0. **Commit** `ui: Settings > Packs lists
  what the index offers, installs and updates from it`.

### Task 6: the launch check at the first mount

**Files:** `ui/main.tsx` (`mountUI`, :32-37).

- [ ] **Step 1:** In `mountUI`, after the app mounts, call `launchCheck(<the user config snapshot>)` (read it the way
  App's stores do: `pluginNamespace().stores` in the plugin, the UI's own stores elsewhere; check `ui/stores/` for the
  accessor). It never awaits in the mount path.
- [ ] **Step 2:** Covered by Task 4's `launchCheck` tests and Task 7's UI case; run `pnpm test`, `pnpm typecheck`: exit 0.
  **Commit** `ui: check for pack updates after the first mount when the setting is on`.

### Task 7: the UI tier

**Files:** create `test-ui/packs-available.test.ts`; modify `scripts/run-ui-tests.mjs` (`PACK_FILES` :167-172, and the
pack-mode tables if the case needs `__MODE_PACKS__`).

- [ ] **Step 1: The case.** Stage `tsfix-1.0.0.rppack` and `tsfix-1.0.1.rppack` through `PACK_FILES` for the slug
  `packs-available`. In the test (async, the pump loop of `test-ui/render-job.test.ts:24-36`):
  - **The UI host's fetch smoke** (the design's per-host item 4a left to 4b): `tjs.serve` on `127.0.0.1:0` answers a
    `fetch` with 200 and its body.
  - Build a signed index over the two archives (`test/packs/indexFixture.ts`: `signedIndex`, sizes and SHA-256 from
    `tjs.readFile` and `crypto.subtle.digest`, the platform from `__rp_packHost()`, the level `API_LEVEL`), serve the
    index, its signature and the archives with `serveFiles`, and set `tjs.env.RETROPLUG_PACK_INDEX` and
    `RETROPLUG_PACK_INDEX_KEY` in-test.
  - Open Settings > Packs > Available: the state row reads `Index: not checked yet`; Check Now; pump until the state row
    reads `Index: checked less than a minute ago` and `tsfix 1.0.1` is listed; open it, Install 1.0.1 (the index offers
    both; the newest is chosen): the notice says it is installed and loaded (confirm it), and tsfix leaves Available and
    appears among the pack rows, loaded (`__rp_packStatus`).
  - Turn the launch cycler On: config.json in `RETROPLUG_USER_CONFIG_DIR` gains `"checkUpdatesAtLaunch": true` under
    `packs`.
  - **A second file, `test-ui/packs-update.test.ts`** (its own process, so its own roots; staged the same way): install
    tsfix 1.0.0 through Install from File, serve an index over 1.0.0 and 1.0.1, Check Now: the tsfix row offers `Update
    to 1.0.1` and the Packs row reads `Packs (Updates)`; Update: the notice says it takes effect at the next launch
    (1.0.0 is loaded), and the tsfix row's status reads `update at next launch`.
- [ ] **Step 2: Run** `pnpm test:ui packs-available` (the runner's filter form: check it) and the whole `pnpm test:ui`:
  exit 0. If the case must skip anywhere, it is a real `skip(reason)` and its slug goes into the skip baseline; it should
  not need to. **Commit** `test: Settings > Packs installs and updates from a signed index in the UI host`.

### Task 8: docs

**Files:** `spec/03-ts-layer.md` or `spec/13-subsystems.md` (wherever Settings > Packs is described: grep "Install from
File"), `spec/06-build-test.md` (the new tests, the setting), `spec/07-remaining-work.md` (4b built; open items found;
the "UI host's fetch smoke is 4b's" item deleted), `docs/downloadable-packs-part4-design.md` (status 4b built; section 5
corrected to what was built: results as notices, the rows' layout, the launch check's trigger), the loading design's
road line.

- [ ] **Step 1:** Write them (120 columns, no em dashes, no "step N").
- [ ] **Step 2: Commit** `docs: part 4b is built: Settings > Packs' Available section, updates and the launch check`.

### Task 9: Gate B

- [ ] **Step 1:** The local verify set (`.superpowers/part4/gate-a-verify.sh`, its output renamed to `gate-b-local.txt`):
  every command exits 0.
- [ ] **Step 2:** Push `feature/modularize`, dispatch `build.yml`, watch it in the background, record the run in
  `.superpowers/part4/gate-b-ci.txt`.

## Open questions this plan leaves

- An editor closed mid-download in the plugin stops the loop; the download's stall timer may refuse it on reopen, and a
  plugin destroyed mid-download can reach txiki's teardown segfault (spec/07's 4a item).
- Before 4c every host shows `Index: this RetroPlug trusts no index key yet …` in Available; that is the honest state.
- One download at a time; a queue is not built.

## Changes from the plan review

The review is `.superpowers/part4/plan-review-4b.md`. Its findings change the tasks above as follows, and where this
section and a task differ, this section wins. Each implementer reads its task, this section, and the review's entries it
names.

- **Task 0 (new, first): txiki frees a runtime only after its in-flight requests finish (review I3, and spec/07's 4a
  teardown item).** `TJS_FreeRuntime` (`txiki/src/vm.c`) frees the JS context and then runs `uv_run` to close the loop,
  so a libuv request still in flight (a `tjs.open` handle's close, a file read, a thread-pool Ed25519 verify, a fetch's
  socket work) completes into freed memory and segfaults. Fix at the root: before the context is freed, drain the
  loop's active requests while the context is still alive, turning the loop with `uv_run(UV_RUN_NOWAIT)` and a 1 ms
  sleep (`UV_RUN_ONCE` would block on servers and timers) until a deadline (2 s), and run no JS between turns (a settled
  promise only queues its jobs; the handlers and the job queue are gated while the runtime is freed, because the
  embedder has already destroyed what that JS would call); whatever settles then settles into a live context. Check
  how lws client handles and the http server behave in the same window (close them first if txiki tracks them). Tests:
  a txiki test if txiki's suite can
  express it, and a RetroPlug Catch2 case on a `TjsHostRuntime` (beside `packages/native/test/plugin/ClassIdReserve.test.cpp`)
  that starts a file read, a crypto verify and a fetch against a local stalled `tjs.serve`, then shuts the runtime down:
  no crash in 20 runs (and a crash before the fix, recorded). Carry it up the chain (txiki, lv_binding_js, dpf.js on
  `retroplug-exit-hook`, RetroPlug's pointer) and remove the CLI's now-redundant reason in its 2 s wait comment only if
  the wait itself stays (the wait still lets the download's `finally` remove the partial file, so it stays). The commit
  deletes spec/07's 4a teardown item. Then the plugin's launch check needs no special casing.
- **Task 1 (B1, M1, I6):** the UI host's fetch smoke moves here as `test-ui/host-fetch-ui.test.ts`, with the `settle()`
  helper the review gives (added to `test-ui/uiHarness.ts`), and its commit deletes the spec/07 clause it finishes. The
  mtime field is `mtim`. `fetchIndex`'s cache answer also returns the cache's `savedAt` (I4).
- **Task 2 (I2, M2, M3):** `addDevelopmentPack` and `removeDevelopmentPack` (`userConfigStore.ts:271`, `:281`) spread the
  existing `packs` block; `PackSettings.checkUpdatesAtLaunch` is required; add the on-then-add-then-remove case; fix the
  existing expectations at `user-config.test.ts:305-315` (the review's M2) rather than loosening them.
- **Task 3 (M6, M10):** the progress text is `Downloading 42%` and `Installing...` at 100%; guard a zero size and a
  negative age (`ageText` of a future time reads `less than a minute`).
- **Task 4 (I4, M9):** an offline answer's `at` is the cache's `savedAt`; `loadCached()` is a no-op while `checking` and
  discards its answer if the state's version moved while it ran; a test-only full reset; `packIndex.ts` imports no
  React and nothing under `ui/` that does.
- **Task 5 (I5, I7, M4, M5):** the `Packs` submenu's `onOpen` calls `loadCached()` too (so Update shows without opening
  Available); `(Nothing Available)` is `infoRow("set-avail-none", "(Nothing Available)")`; an Update is offered only on
  an `installed` row, never on a development-only row; the re-record's expected diff is the new tree rows plus one
  `rows` entry per case for the `set-packs-check` cycler (its two steps writing `user.packs.checkUpdatesAtLaunch`), in
  all 35 cases; add a re-record note to `recorded-trees.test.ts`'s header as M4b's; the `PackActions` and
  `PacksSubmenuDeps` signatures the review's M4 lists; `forgetPackListing()` after an index install.
- **Task 6 (I1):** the launch check runs from an App (or StoreProvider) mount effect that has the stores,
  `useEffect(() => launchCheck(stores.userConfig.config()), [])`, the once flag kept in `packIndex.ts`; no per-host
  accessor in `ui/main.tsx`. Add `test-ui/packs-launch-check.test.ts` with a runner flag that pre-writes
  `{"schemaVersion":3,"packs":{"checkUpdatesAtLaunch":true}}`: with no key, the Available state row reads the no-key
  refusal instead of `not checked yet` (no network).
- **Task 7 (B1, M5, M8):** every await on real work goes through `settle()`; archives are read with the synchronous
  `createRealBackend().readFile`; the index entries carry `name: "tsfix"`; menu matching uses "containing" (labels end in
  ` >` or ` v`); after each notice the test re-opens Packs; run `packs-update` and `pnpm test:ui:packs` too.
- **Task 9 (M10):** copy `gate-a-verify.sh` to `gate-b-verify.sh` writing `gate-b-local.txt`.
- **Open questions** gain: several plugin instances each run their own launch check (one fetch each); the age text is
  computed when the menu renders and does not tick while it stays open.
