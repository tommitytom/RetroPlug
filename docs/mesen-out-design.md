# Mesen out of RetroPlug: design

Branch `feature/mesen-out`, cut from `feature/modularize` (e337fdcac), with work on two other repos: RetroPlug-mesen
(the Mesen pack) and retroplug-packs (the index).

## The rule

RetroPlug treats the Mesen pack as if a third party had written it. RetroPlug's tree, build, tests and CI name no
pack: there is no submodule, no build of it, no test that loads it, no CI job that builds it and no shell code that
imports it. The only tie between the two is Mesen's entry in retroplug-packs (`packs/mesen.json`). The same holds for
the packs that ride Mesen (smsggdj, risa).

RetroPlug proves its pack contract with its own fixture packs; whether real packs still build and pass against a new
SDK is retroplug-packs' job.

The file-by-file inventory this design is built on is `.superpowers/mesen-extraction/inventory.md` (gitignored): every
build line, source file, test file, CI job and doc that names Mesen, with a destination for each.

## 1. What stays in RetroPlug

- **The N8 packages (`n8`, `n8-wire`)**, unchanged. They are real-hardware support that works with whichever pack
  claims the `nes` platform, as a third party's NES pack would: `N8_REAL_CART` (`rp.n8.nes`), the `nes-n8-midi` role,
  `rp.n8.midi-to-fifo` and the N8 card rows all key on the platform string, never on Mesen. Their tests run against a
  test-only stub console that claims `nes` and runs no emulator (section 4.2).
- **The SDK surface a NES pack builds against**: `n8-wire` (`N8ReliableLink.hpp`, `N8MenuGuard.hpp`,
  `ExpansionVolume.hpp`), `testing/native/src/LinkRomModel.hpp`, `DebugTarget.hpp`'s NES structs, `InputCapacity.hpp`,
  and the `@retroplug/tracker/nes/*` modules. They are already contract headers and modules, so `RP_API_LEVEL` already
  covers them: a breaking edit bumps it, and Mesen follows in its own repo.
- **`tools/fixtures/approach-c-pack`**, which proves a pack builds from the SDK alone.
- **The frozen v3 enum table** in `projectConfig.ts` (`V3_ROLE_ENUMS`): literal history a migration needs, not a
  dependency. An old NES project backfills `core: "mesen"` when a pack claiming `nes` is loaded, as today.

## 2. What leaves

1. **The submodule**: `packages/mesen` and its `.gitmodules` entry; Mesen in the pnpm workspace, the lockfile and
   `.pnpmfile.cjs`.
2. **Build wiring**:
   - `mesen` comes off `retroplug.products.dev`. The `dev` list then equals `desktop`, so it folds into `desktop`;
     `retroplug_check_shipped`, whose only job was keeping a dev-only package out of a shipped product, goes with it,
     as does `retroplug_check_product_lists`' requirement of a `dev` list. `product-registrations.json` is re-recorded
     in the same commit.
   - `RETROPLUG_DEV_PACKS`, `retroplug-dev-packs` and the staging of the Mesen pack into `build/bin/packs` and the
     plugin bundles (`packages/native/CMakeLists.txt`); the Mesen targets' `EXCLUDE_FROM_ALL` block in the root
     `CMakeLists.txt`; `retroplug-mesen-pack` as a dependency of `retroplug-host-packs` and `retroplug-ui-test-packs`.
   - `MODE.packs = ["mesen"]` and the staged-pack checks in both test runners (`packages/retroplug/scripts`).
   - `RETROPLUG_MESEN_LTO` and `RETROPLUG_DEV_PACKS=OFF` in `release.yml`.
   - `tools/build-mesen-all-consoles.sh`, `pnpm build:mesen-all`, `tools/mesen-history-filter.sh` (the Mesen repo's
     history is already split out), and Mesen's licence lines in `packaging/licenses`.
3. **`resources/roms/`** and the `__REPO_RESOURCES_DIR__` define: all twelve files are byte-identical to Mesen's
   `test/roms/`.
4. **CI**:
   - `mesen-downstream`, `smsggdj-downstream`, `risa-downstream`, `.github/downstream/*.json` and
     `pack-index-live.yml` move to retroplug-packs (section 5).
   - The native and UI tiers that load Mesen as a pack (`test:native:packs`, the UI twin) load the console fixture
     instead, so the pack-loading path keeps its CI coverage.
   - A new `sdk-fixture` job in `build.yml` builds the console-fixture pack out of tree from the staged SDK (as
     `approach-c-pack` is) and runs its tests through the SDK's `retroplug-cli`. It replaces what `mesen-downstream`
     gave RetroPlug's PR CI: proof, before merge, that a pack built from the SDK alone loads and runs.
5. **Retired, not moved** (each becomes a work entry in the Mesen repo's docs, not in RetroPlug's spec/07):
   - The Reaper legs `n8-midi-timing`, `sms-sync` and `gg-sync`, with `author-nes-rplg.ts`, `author-sms-rplg.ts` and
     their tools, parked behind a RetroPlug spec/07 entry "A DAW harness in the SDK" (the user's decision D2). The
     Mesen repo has no DAW harness; `reaper:mgb-midi-timing` and the LSDj legs still prove the shell's DAW timing.
     `params-vrc7` is not retired: the params legs (Linux and Windows) are retargeted onto mGB's ROM, so the plugin's
     parameter path stays covered in RetroPlug.
   - `test-native/nes-bench.test.ts`: it only means something on a `RETROPLUG_PROFILE` host, which the SDK does not
     have. RetroPlug's half (the MIDI-to-FIFO script node's cost) stays held by `ScriptBench.test.cpp` and
     `dsp-bench.test.ts`.
6. **Docs**: AGENTS.md's Mesen submodule and downstream-pin rules; the spec sections that describe Mesen as part of
   RetroPlug (inventory section 7), rewritten to speak of "a NES pack" where they need one; Mesen's README and AGENTS
   stop describing it as mounted at `packages/mesen`.

## 3. The tests

From the inventory: 29 files retarget onto the console fixture (five of them onto the stub `nes` console), 3 onto
SameBoy, 17 split between a retarget and a move, 3 move whole (the two Reaper authors and `nes-bench`, all retired
above), 2 are dropped as already covered in the Mesen repo (`tools/fixtures/ts-harness-console/tests/console.test.ts`
with its CLI leg, and `smsSyncSong.ts`), and 13 are edited in place (a golden row, an exclusion, a filter). All 17
parity baseline groups left in RetroPlug are Game Boy. Nothing in the Mesen repo duplicates a RetroPlug test, so every
moved half is a new test there.

### 3.1 Moved tests reach the shell only through the SDK

A test that moves to the Mesen repo imports only the SDK (`retroplug-cli`, `pack:mesen/*`), as the repo's AGENTS.md
requires. Where it used to call a shell function, it checks the outcome through the SDK's public surface: it writes
the ROM image it needs to a temp file, loads it, and reads the platform, battery, streams and knobs back, or reads rows
through the SDK's menu model. If a check needs something the SDK does not offer, the SDK gains a public call; the
Mesen repo never reaches into RetroPlug's tree. This covers:

- **The ~620 recorded rows** of `consoles/registry.test.ts` / `recorded.ts` for NES, GBA, SMS and GG (classify,
  battery, knob fields, streams): they become a Mesen test that the shell treats Mesen's ROMs as Mesen declares them.
  The registry's mechanism cases (the two-tier reader, a misdeclared detector refused, the refusal naming the set,
  contributions built once) retarget onto Game Boy and the fixture.
- **The Mesen role's schema** (defaults, clamps, whole-percent expansion volume) and the store cases that are Mesen
  facts (a Game Gear from the region nibble, `sdRoot: null`).
- **The instance menus** for gba, nes, sms, gg and `hand-nes`: a recorded-menu test in Mesen's `test/cli`, as the
  cart repos already have.
- **The `migrate-v3-frozen` cross-check**: Mesen's repo keeps a literal copy of `V3_ROLE_ENUMS.mesen` and checks its
  current enums still accept every value the migration writes.
- **The `nes-n8-midi` attach assertion** from the dropped ts-harness console test (the SDK's CLI links the N8).

### 3.2 The guard against the shell naming a departed console

`no-cart-literals` derives its guarded set from the registered descriptors, so once Mesen is unlinked `nes`, `.nes`,
`mesen` and `rp.mesen.*` would stop being guarded. They are frozen beside `DEPARTED_CARTS` as a departed console, so
the shell can never start naming them again.

## 4. Order

Each RetroPlug commit before the removal keeps every suite green with Mesen still present.

### 4.1 RetroPlug, prepare
1. `packages/retroplug/testing/mockBackend.ts` reads its system and cart node types from the registries instead of
   hardcoding `rp.mesen.*` and `rp.n8.nes`.
2. The console fixture gains `sdRoot` and an SD Card row (for `test-ui/files.test.ts`) and an expansion-volume param on
   its cart (for the cart column of the build-graph goldens).
3. The stub `nes` console (4.2).
4. The retargets and the retargeted halves of the splits, re-recording each golden in the commit that moves it, with
   only the rows it moves changing. `ProtocolNodes.test.cpp`'s `kSystemTypes` gains `rp.consolefix.tone` and loses
   `rp.mesen.*`; its NES rig rows follow the TS role goldens onto the fixture. `BuildGraphGoldens.test.cpp`'s
   Mesen-row filter goes once the TS goldens hold no NES rows.

### 4.2 The stub `nes` console
A TS test helper (`packages/retroplug/test/_stubNes.ts`) that registers a console descriptor claiming platform `nes`:
an iNES-header detector, a battery rule, `realCartOptOut: "driveRealCart"`, and a node type `rp.stubnes.nes` taking
`midi` and `bytes`. Every test that needs it runs in the pure TS tier, where no core runs, so it has no native half:
n8-sd-ops, services, the headless-model devices case, the N8 recorded menus, the N8 rows of the role and build-graph
goldens, the registry's provider order, the ts-harness menu-model NES half, and three migration tests. No product
registers it. `BuildGraphGoldens.test.cpp`, which plans every golden document on a real Engine, skips the rows naming
`rp.stubnes.nes`, as it skips Mesen's rows today.

### 4.3 RetroPlug-mesen
On a branch: the moved tests and halves (3.1) land, green against the SDK pinned in `sdk.json`. The README and AGENTS
lose the `packages/mesen` mount, and the retired items of section 2.5 become a work list there. Merged to `main` once
green; no release is needed, since the pack itself does not change.

### 4.4 retroplug-packs
A `packs-ci` workflow, on a schedule, on demand (with an input naming a RetroPlug commit) and on a pull request that
touches `packs/`: for each entry it checks out `source` at its default branch, fetches the SDK of the chosen RetroPlug
commit (default: the newest commit of RetroPlug's default branch with a green `build.yml`), and runs the pack's own
`tools/ci.sh`. Mesen runs first and hands its pack to the entries that need it (smsggdj, risa), as `build.yml` does
today. A second job installs every entry from the live index, as `pack-index-live.yml` does. Its pins and tags move
with it.

### 4.5 RetroPlug, remove
One change removes everything in section 2.1-2.4 and adds the `sdk-fixture` job. It lands only after 4.3 and 4.4 are
green, so a cross-pack check exists before RetroPlug drops its own.

### 4.6 Docs
AGENTS.md, spec, README (section 2.6), in RetroPlug and the Mesen repo.

## 5. Verification

"Green" is an exit-zero run.

| Step | Gate |
|---|---|
| 4.1, each commit | `pnpm test`, `test:native`, `test:ui`, `test:plugin`, `test:native:packs` and `test:cli-ts` green; a re-recorded golden moves only the rows the commit moves. |
| 4.1, done | `RP_TEST_WITHOUT_PACK=mesen pnpm test:native` and its UI twin report no file that still needs the pack. |
| 4.3 | The Mesen repo's `tools/ci.sh` green with the new tests; its parity goldens unmoved. |
| 4.4 | `packs-ci`, run by hand against a chosen RetroPlug commit, builds and tests Mesen, smsggdj and risa and passes the live-index install. |
| 4.5 | `build.yml` green on all four platforms, `sdk-fixture` included; `git grep -i mesen` finds nothing in code, build files or CI beyond the departed-console guard. |
| After 4.5 | `packs-ci` green against the SDK built from `feature/mesen-out`'s tip; the private dev packs' jobs rerun green (they fetch a released Mesen, so they should not move). |

**Coverage review.** Before anything is pushed, an independent reviewer that did not write the changes maps every
moved, retargeted or dropped assertion from its old place to its new one, or to an explicit retirement in section 2.5.
The map is kept in `.superpowers/mesen-extraction/coverage-map.md`.

**Pushes** to any of the three repos happen only when the user asks; CI runs in each are needed along the way.

## 6. After this

The handheld port (`feature/handheld-perf-port`, design 5326e8108) is redesigned on top of this: its Mesen half lives
only in the Mesen repo, and PGO runs once per repo with no tie between them.
