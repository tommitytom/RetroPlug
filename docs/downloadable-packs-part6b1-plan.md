# Downloadable packs part 6b-1: BlipToaster readied to move. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** everything BlipToaster's move (6b-2) needs is in RetroPlug, and none of RetroPlug's own coverage leaves with
it. The CLI SDK gains a headless menu model (`menuModel(session)`), so a pack repo tests the instance menu its ui half
contributes as the user sees it composed. The NES DMC kit format becomes tracker's
(`@retroplug/tracker/nes/dmcKitFormat`, `PACK_BUNDLED`), registered by risa as `risa` and by BlipToaster as
`bliptoaster`, so `bliptoaster-rom` compiles kits with only Mesen and BlipToaster loaded. BlipToaster's tests are
rewritten SDK-only into `packages/bliptoaster/test/cli/` (importing `retroplug-cli`, `pack:bliptoaster/*`,
`pack:mesen/*` and their flat siblings), run by RetroPlug's CLI tier in both modes, and the old copies are deleted. The
pack gains its cart rule.

**Architecture:**
- **The menu model is two modules and a seam.** `ui/headless/menuModel.ts` (`headlessMenu(stores)`) serialises what
  `buildInstanceMenu` composes and runs its rows the way `Menu.tsx` runs them, with a per-verb backend wrapper that
  answers file dialogs and records staged MIDI. `ui/headless/menuHost.ts` (`openMenuModel(session)`) loads the packs'
  ui halves and assembles the store graph from the session's own stores. It is a third host of the CLI's shared module
  set, `rp:menu`, registered in the set's table, and the SDK imports it **by name**, so `rp:sdk` carries no UI code
  and a session that never asks pays only the deserialise.
- **One DMC format, many ids.** `nesDmcKitFormat(id)` is a factory. A cart registers its own instance under its own id,
  so no cart's tool reaches another cart's pack. The kit goldens compile through the same module (the test-only copy
  `test/kit/nesDmcKit.ts` goes), so their bytes are the shipped module's by construction.
- **The shell keeps its coverage first.** Most of what BlipToaster's tests held for the shell is already held on
  trackfix, LSDj or a test-local role since 6a-3. Nine shell properties are not, and gain shell cases (Tasks 5 and 5b)
  before any BlipToaster test moves:
  - a direct `rolesForRom` derive, and a project saved before a derived field existed;
  - a duplicate booting from the patched ROM;
  - the menu's asset-ROM read cache (a warm rebuild reads the file no more);
  - an asset-only tracker ui (no `song` spec) building no Songs submenu;
  - the UI host's staging seam (`nodeIdOf`'s `sys-<id>`, `drivenCart`'s `cart-<id>`, `stageNodeMidi` forwarding);
  - an asset row's `Export...` verb closing the menu;
  - the lane budget at its boundary (`CC_SLOTS_PER_SYSTEM`);
  - the renderer inserting a pack row live (a Reset row appearing in the open menu after a pin, and leaving after it).
- **Move, prove, then delete.** BlipToaster's SDK-only tests land and run green in both CLI modes while the old copies
  still run. The last code task deletes the old copies, strips the shared `-carts` files of their BlipToaster cases and
  takes `carts.bliptoaster` out of `cart-tests.json`.

**Tech Stack:** TypeScript (the pure, native, UI and CLI tiers), Node 22+ (the runners, the build tools), Bash
(`tools/run-cli-ts-tests.sh`), esbuild (`tools/build-shared-modules.mjs`), the pack SDK.

---

## Where this sits

[The part 6 design](downloadable-packs-part6-design.md) section 6 opens with the 6b decisions; this is 6b-1. 6a is built
and pushed (tip `cc47b7b35`, Mesen at `v0.2.0`, API level 5). The 6b survey is `.superpowers/part6/survey-6b.md` and
the menu model's design investigation is `.superpowers/part6/menu-model-design.md`. Every file:line here was read at
`cc47b7b35` on 2026-12-10.

**Verified by running (2026-12-10, scratch under `.superpowers/part6/b1-*`), not only by reading:**
- `retroplug-cli bliptoaster-rom build-kit` with only Mesen and BlipToaster loaded fails today with `ERROR: no package
  registers the kit format "risa"` (exit 1).
- An out-of-tree `tsc` of `packages/bliptoaster/ts` against the SDK 0.2.0 types fails with exactly two TS2307s:
  `@retroplug/dsp/kitEffect` and `@retroplug/tracker/nes/kitSpec` (`bliptoasterRom.ts:23-24`). In place, the package's
  `node_modules` link resolves both to the workspace and the check passes falsely, so the proof must copy the package
  out, as `tools/check-contract-types.mjs` does.
- A test under `retroplug-cli test` can spawn the CLI: `tjs.spawn([tjs.exePath, "bliptoaster-rom", "info", rom])`
  exits 0 and prints `themes: 16`, with the pack from `--pack` or `RETROPLUG_PACK_PATH` inherited. `hostArgs()` carries
  `-- --roms <dir>`, and the working directory is the parent's.
- A booted NES's effective image reads back whole: `readMemory(id, MemoryRegion.Rom)` is the PRG (262144 bytes for
  `resources/roms/bliptoaster.nes`, equal to the file's) and `readMemory(id, MemoryRegion.Vram)` the CHR-ROM (32768,
  equal). After `setRoleConfig(id, "bliptoaster-assets", { settings: { theme: 11 } })` and `reset(id)`, one PRG byte
  differs. So the SDK can hold "the image construct hands the core", which the mock tests read from `lastBoot()`.
- A module in the CLI's table resolves from a dynamic import by bare name (`import("@retroplug/ui/menu")`), and an
  absent name rejects with `could not load 'rp:menu'`: the mechanism `rp:menu` relies on.
- The synthetic fixtures (`blipToasterRom()`, `blipToasterMultiKitRom()`) load on Mesen under the CLI and get the four
  roles. Mesen logs `[Error] Game has crashed (Invalid OP code - CPU crashed.)` for each (their code region is zeros):
  expected noise, not a failure.
- `N8Host::restore` (`packages/n8/native/src/n8/desktop/N8Host.cpp:383-402`) connects a link only when the config
  folder's `n8.cfg` enables it, and `retroplug-cli test` gives each file a fresh config folder, so a test's NES places
  `rp.n8.nes` with no link open. Staging bytes at it reaches no device.

**The local build is stale** (`build/bin/packs/mesen/0.1.1` while the tree is at 0.2.0): every implementer's first
verify runs after a full `./build.sh`.

## Not in 6b-1 (6b-2's)

- `pack.json`'s `roms`, its `source` change, the repo-level files (`sdk.json`, `mesen.json`, `tools/ci.sh`, the CI
  workflow, the README note), deleting `packages/bliptoaster`, the `bliptoaster-downstream` job, the index entry, the
  live workflow's `pack for-rom` cart check, the history pass and the public steps.
- `tools/sync-cli-to-bliptoaster.sh`, the Reaper params legs, `author-nes-rplg`, `nes-bench` and the hardware tooling,
  which keep `resources/roms/bliptoaster*.nes`.
- `packages/retroplug/package.json`'s `@retroplug/bliptoaster` devDependency (no-cart-literals still imports the
  package by path), `CMakeLists.txt`'s `retroplug_pack(bliptoaster TS_HALVES)`, and `retroplug-bliptoaster-pack` in
  `test:cli-ts` and `test:cli-ts:packs`.
- **A 6b-2 risk this plan leaves visible:** the moved tests run here on `resources/roms`, and the repo's CI will run
  them on freshly built ROMs, which differ (the committed base ROM has `ff` at file offset 0x22, the built one `01`;
  `bliptoaster-rom-cli`'s settings case expects `font: 1`). A case that pins a byte of the committed ROM rather than
  deriving its specimen is named in Task 13's review.

## Global rules

Every implementer reads `.superpowers/part6/implementer-rules.md` first (Task 0 appends this plan's "6b-1 additions",
the last section here). Each task is one commit, made by the implementer, staging files by name, with the message the
task gives and no attribution. Comments and docs wrap at 120 columns, use no em dash, and never say "step N" or
"Task N". No Python. No binary is committed (the ROMs stay where they are; a test writes its own copies). No
`RP_API_LEVEL` change and no `packages/mesen` change.

**BlipToaster's leg, by hand** (from Task 6 on), from the pack's folder so `pack.json` and the records resolve:

```bash
cmake --build build --target retroplug-cli retroplug-bliptoaster-pack -j"$(nproc)"
(cd packages/bliptoaster && ../../build/bin/retroplug-cli --pack "$PWD/../../build/packs/bliptoaster/0.1.0" \
	test test/cli --out ../../.superpowers/part6/bt-cli --fail-on-skip -- --roms "$PWD/../../resources/roms")
```

A file filter is the folder-relative name without `.test.ts` after `test/cli` (`test test/cli roles`).

## Decisions this plan makes

- **`rp:menu` is registered through the cli set's table**, not a new compiled array: `tools/build-shared-modules.mjs`
  gains a host flag `table: true`, and such a host is written to `shared.tsv` after the shared modules, so
  `registerSharedModules` (`packages/native/src/host/js/SharedModules.cpp`) deserialises and resolves it with the rest,
  unevaluated. No C++ and no CMake change. The cost is one more unevaluated module read at every CLI launch.
- **The SDK reaches the host by a non-literal `import(name)`** (`packHost.ts:71`'s pattern), so esbuild leaves it alone,
  rule 9 is untouched (`cli/` reaches only `cli/` and `src/`), and the types live in `src/menuModelTypes.ts`, which
  both sides may import.
- **A verb settles by draining microtasks, not by a timer.** `browseThen`'s chain (dialog, then apply) is two ticks; 32
  rounds leave margin. A session run by path gets a bounded pump, where a timer might not fire.
- **The model writes no bindings file**: `BindingsStore` without `ensureDefaults()` resolves to the defaults
  (`src/bindingsStore.ts:131-139`). `UserConfigStore.load()` still writes `config.json` when absent, as a first launch
  does; spec/09 says so.
- **A refused ui half throws**: `menuModel` rejects naming every listed pack with a `ui` half whose half did not load,
  rather than returning a tree silently missing its rows.
- **The model follows the anchored system with `SystemsStore.currentId`** (`src/systemsStore.ts:250-264`), which every
  in-place rebuild records; `instance(id)` accepts an id a rebuild replaced.
- **The kit format's error wording is preserved**: `nesDmcKitFormat(id)` names its bank `${id} kit`, so risa's
  dropped-sample reason stays "the risa kit bank holds 16 samples, so this one is dropped"; `compileNesDmcKit`'s
  default bank name stays "NES DMC kit", which `kit-formats-risa.test.ts:95` reads.
- **BlipToaster's tests reach its code through its app half's named exports** (`pack:bliptoaster/app`), as Mesen's read
  `MESEN_ROLE`: `ts/app.ts` re-exports what the moved tests import. `ts/fixtures.ts` (synthetic builders, no imports)
  moves verbatim into `test/cli/fixtures.ts`.
- **The tool's tests spawn the CLI** (`tjs.exePath`), proven above; no SDK addition.
- **The recorded menus are `inst-bliptoaster` subtrees**, re-recorded with `RP_BT_MENU_UPDATE=1` into
  `packages/bliptoaster/test/cli/recorded-menu.json` and held equal to the old whole-tree records' subtrees by a
  scratch comparison before the old records go. `nes-two-bliptoaster`'s second NES becomes a loadable image (the old
  case's 16 KB iNES stub has no PRG count, which a real core refuses); it was never the recorded subject.
- **The cart scan keeps knowing BlipToaster** (`cart-scan.mjs` CART_IMPORTS, KIND_CART and the `.nes`/`.dbg` rule), so
  its probe needs no change: with `carts.bliptoaster` gone, a shell test that starts riding the cart fails as unlisted.
  `no-cart-literals` takes its guarded carts from its in-tree `CART_PACKS`, not from `cart-tests.json`'s keys, so the
  shell stays guarded against BlipToaster's ids until 6b-2.
- **`cartTests.mjs`'s `cartPackDir` refuses, naming the entry**, when a listed cart's `packages/<id>/pack.json` is gone,
  and `cart-tests.test.ts` holds that every listed cart's package is in the tree.
- **trackfix gains nothing for the action-cycler.** 6a-3b Task 1 built its Waves picker, and
  `test-ui/menu-action-cycler.test.ts:120` already holds every Fonts-leg assertion (the mapping table).
- **trackfix gains a settings row instead** (Task 5b): a `Live Wave` cycler over `trackfix-assets.settings.wave` and a
  `Reset Live Wave` row present only while it is pinned, built as `TrackerUi.extras.build` the way BlipToaster's
  settings rows are, so the UI tier holds a pack's cycler writing role config and a row appearing and leaving live.
- **The model owns its `fileSelection`** (built over its wrapped backend), since `FileSelection` calls
  `openFileBrowser` itself (`src/fileSelection.ts:146-182`): the shell's Swap/Add/Replace rows' dialogs are answered and
  recorded like a pack row's.
- **A prompt's `value` replaces its field** (as if cleared, then typed); a yes/no prompt (`confirm: true`) takes no
  keys, so it confirms its `initial ?? ""` whatever `value` is, as `Menu.tsx:376-385, :420` does.
- **`test/kit/nesDmcKit.ts` is deleted**: its five importers compile through `@retroplug/tracker/nes/dmcKitFormat`.
- **`build-pack-halves.test.ts:459-491` leaves BlipToaster** for a synthetic package that bundles every NES module
  `PACK_BUNDLED` lists, `dmcKitFormat` and `kitSpec` included, and imports only contracts.
- **`check-contract-types.mjs` holds BlipToaster's `ts/` out of tree** in `pnpm typecheck` until 6b-2, when the repo's
  own `tools/ci.sh` takes it over.
- **`retroplug-bliptoaster-pack` leaves `test:native`, `test:native:packs`, `test:ui` and `test:ui:packs`** once no file
  there rides it (Task 10); the CLI scripts keep it.

## The push plan

| Push | Commits | Why |
|---|---|---|
| P1 | Tasks 1 to 5b | the kit format, the menu model and the shell's new cases: each green on its own, and CI proves the SDK change on every platform before anything moves |
| P2 | Tasks 6 to 12 | BlipToaster's tests, the deletions and the docs; after the gate (Task 12) and the coverage review (Task 13) |

The controller pushes; an implementer never does.

---

## The mapping table

Every case of every BlipToaster-riding file, and where it lives after 6b-1. "bt" is `packages/bliptoaster/test/cli/`.
"Shell, held" names a case that already holds the shell's half today; "shell, new" one this plan adds. A cart-subject
case keeps its name in its new home unless the row says otherwise.

### Pure tier

| Old case | New home |
|---|---|
| `test/bliptoaster/rolesForRom.test.ts`: "the ROM's roles carry the build on the `bliptoaster` role, which derives it" | shell, new: `test/systems/role-derive.test.ts` "rolesForRom, the render's entry to the derive, gives a marked ROM its tag and an unmarked one no role" (derivefix, deep read through a reader serving any length); cart: bt `roles.test.ts` "a ROM's bliptoaster role carries the build its SIG tag, its label or its mapper names" |
| `test/cli/cli-carts.test.ts`: the registry tail names `bliptoaster-rom` | shell, held: the same case on `risa-rom` and `n8-sync`; cart: bt `tool.test.ts` "bliptoaster-rom is a command once the pack loads, and --help lists its recorded row" |
| `cli-carts`: every cart tool's summary and help are the recorded ones (bliptoaster's record) | bt `tool.test.ts` "the tool's summary and help are the recorded ones" (`pack:bliptoaster/cli`'s `blipToasterRomTool` against `recorded-help.json`, copied from `recorded-help-carts.json:14-16`) |
| `cli-carts`: the index lists each cart tool's recorded row (bliptoaster's row) | bt `tool.test.ts` (the `--help` case above: the exact row of `recorded-help-carts.json:22`) |
| `test/graph/placed-roles-bliptoaster.test.ts`: "a role with no node keeps its DAW lane table beside a placed node of another kind" | shell, held: `test/graph/placed-roles.test.ts:120` (lanefix beside `consolefix-midi`); cart: bt `parameters.test.ts` "the bliptoaster role serves a lane table for every build, and declares no node" |
| `test/menu/asset-file-actions-carts.test.ts`, bliptoaster's row of each of its 10 cases (`:103` to `:247`) | bt `menu-files.test.ts`, the same 10 names without the `bliptoaster: ` prefix; shell, held: the menu's browse-validate-persist path by `test/menu/asset-file-actions.test.ts` (7 cases on trackfix), and the kinds trackfix lacks (a verbatim font or kit bank exported, an overridden font exported, a theme replaced inline) by the shared `ritAssetOps` branches' own tests, `packages/tracker/ts/test/ritAssetOps.test.ts:103, :119, :131, :166, :211`, and the risa row that stays in this file |
| `test/menu/bliptoaster.test.ts`, its 15 cases | bt `menu.test.ts`, the same 15 names, on the menu model; and the shell properties four of them alone held, shell, new: `:63` (no Songs submenu without a `song` spec) by `test/menu/asset-live-slot.test.ts` "an asset-only tracker builds its asset submenu and no Songs"; `:364` (Export does not keep the menu open) by the same file's "a row's Export... closes the menu, its Select does not"; `:390-406` (a warm rebuild reads the ROM no more) by its "a rebuild reads the asset ROM once, from the menu's cache"; `:135-140`, `:346-348`, `:386-387` (the UI host stages at `sys-<id>` and the driven cart's `cart-<id>`, and forwards) by `test/menu/ui-host-staging.test.ts` |
| `test/menu/recorded-trees-carts.test.ts`: `bliptoaster`, `bliptoaster-pinned`, `nes-two-bliptoaster`, each "the menu tree is the recorded one" | bt `menu-recorded.test.ts` "<case>: the inst-bliptoaster subtree is the recorded one" |
| ... each "every cycler reads and writes what was recorded" | bt `menu-recorded.test.ts` "<case>: every cycler in it reads and writes what was recorded" |
| ... each "every card dialog offers what was recorded" | none needed: all three recorded `dialogs: {}` (the card rows are N8's, outside the subtree); stated in the new file's header |
| `test/menu/rom-patch-bliptoaster.test.ts`: "BlipToaster's bake carries the pinned SETTINGS too, and a settings pin alone un-greys the rows" | shell, held: `test/menu/rom-patch.test.ts:334` (editfix's settings pin, `lastBoot` bytes equal the baked file) and `:213`; cart: bt `menu.test.ts`, same name, the byte equality kept through the booted image (PRG + CHR read back) |
| `test/midi/parameterMap-bliptoaster.test.ts:39` "BlipToaster 2A03 exposes the full core CC set, not a curated pick" | bt `parameters.test.ts`, same name, through `blipToasterParameters({ chip })` (equal to `expandRomSpec(BLIPTOASTER_SPECS[chip])`) |
| `:54` "triangle has no volume and pulses have no linear reload" | bt `parameters.test.ts`, same name |
| `:61` "each BlipToaster build adds its own voices and controls" | bt `parameters.test.ts`, same name |
| `:74` "chip-global controls get ONE lane, not one per voice" | bt `parameters.test.ts`, same name |
| `:86` "no lane for CC76-79, or for CC1 on the VRC7 FM / S5B voices" | bt `parameters.test.ts`, same name |
| `:102` "VRC7 drops CC15, which that build does not implement" | bt `parameters.test.ts`, same name |
| `:107` "no ROM table overflows its system's slot budget" | shell, new: `test/midi/parameterMap.test.ts` "the lane budget is 160 per system, and a table at exactly the budget keeps every lane" (the constant pinned, and a test-local table of 160 lanes, which old `:157` exercised through VRC7 beside MMC5 and N163); cart: bt `parameters.test.ts`, same name, over the six builds against the literal 160 (mGB's size is RetroPlug's, not reachable from the SDK) |
| `:117` "an unknown or absent chip falls back to the 2A03 core" | bt `parameters.test.ts` "an unknown chip, or none, serves the 2A03 core's lanes" (moved from `ts/test`; covers it) |
| `:124` "the chip comes off the iNES mapper, with 69 resolving to the base build" | bt `romDetect.test.ts`, same name (new there: `inesMapper` and `blipToasterChip` over headers) |
| `:136` "an unreachable voice leaves its slot unclaimed rather than mis-routing" | shell, held: `parameterMap.test.ts:127` (paramfix); cart: bt `parameters.test.ts` "the DMC and FM lanes sit past the fourth voice, where only SendToAll reaches" |
| `:148` "claimed slots pack from 0 with no gaps" | shell, held: `parameterMap.test.ts:138` |
| `:157` "every claimed slot stays inside the pool and is claimed once" | shell, held: `parameterMap.test.ts:111` |
| `test/system-settings/registry-carts.test.ts:37`, the bliptoaster kinds in the role list | shell, held: `test/system-settings/registry.test.ts:62`; cart: bt `roles.test.ts` "the BlipToaster cart boots on the NES with BlipToaster's roles, after Mesen's and the N8's" |
| `registry-carts:47`, the BlipToaster ROM's provider order | shell, held: `registry.test.ts:74`; cart: the same bt case (the order `mesen, nes-n8-midi, bliptoaster, bliptoaster-assets`) |
| `registry-carts:70`, the cart's marker and asset roles have no protocol node | bt `rom-rules.test.ts` "the pack declares no node type and no protocol half" (`pack.json` `provides.nodeTypes`, `package.json` `retroplug`) |
| `test/systems/bliptoaster-assets.test.ts`, its 16 cases | bt `assets.test.ts`, the same 16 names, on `setRoleConfig` + `reset` + the booted image; shell, held: `test/systems/lsdj-assets.test.ts` (an empty role constructs with no romBytes, an override reaches the effective ROM, inline and linked, erase, Remove Override reverts); shell, new: `test/systems/store-resources.test.ts` "duplicate: the clone boots from the source's patched ROM, not the base one" (trackfix) for `:286` |
| `test/systems/store-role-union-carts.test.ts:109` "a project saved before `chip` existed re-derives it from the ROM" | shell, new: `role-derive.test.ts` "a project saved before the tag existed derives it on load"; cart: bt `roles.test.ts`, same name, through `adopt`, on the staged synthetic image with its mapper set to 85 |
| `:121` "a stale `chip` is corrected when the ROM at that path is a different build" | shell, held: `role-derive.test.ts:134`; cart: bt `roles.test.ts`, same name, verbatim on the staged synthetic image (mapper 24) |
| `:134` "both mapper-69 builds resolve through the store, tagged or not" | shell, held: `role-derive.test.ts:107` and `:117` (the tiered read, through `addSystem`), and `:134` (the `adopt` route, on a stale value); cart: bt `roles.test.ts`, same name, verbatim: all five assertions (`withSigChip(69, "S5B")`, `withSigChip(69, "2A03")`, `withLabel(69, "S5B")`, `withLabel(69, "2A03")`, and neither giving `2a03`) on staged synthetic images through `adopt` (a real ROM's SIG tag outranks its mapper, so a real ROM cannot stand in) |
| `:163` "re-deriving the chip leaves the rest of that role's config alone" | shell, held: `role-derive.test.ts:151`; cart: bt `roles.test.ts`, same name, verbatim on the staged synthetic image |
| `packages/bliptoaster/ts/test/romDetect.test.ts`, its 12 cases | bt `romDetect.test.ts`, the same 12 names |
| `packages/bliptoaster/ts/test/rom.test.ts`, its 19 cases | bt `rom.test.ts`, the same 19 names |
| `packages/bliptoaster/ts/test/parameters.test.ts`, its 7 cases (6 builds and the fallback) | bt `parameters.test.ts`, the same names |

### Native tier

| Old case | New home |
|---|---|
| `test-native/bliptoaster-rom-cli.test.ts`, its 10 cases | bt `tool.test.ts`, the same 10 names, each `blipToasterRomTool.run` a spawned `bliptoaster-rom` (a throw is exit 1); the four compiling cases (`:46`, `:61`, `:96`, `:313`) run on the `bliptoaster` format with no risa pack |
| `test-native/bliptoaster-rom.test.ts`, its 5 cases | bt `rom-boot.test.ts`, the same names but the first: "the ROM the run is given is detected, and its role set is attached" (the run's `--roms` folder, which here is the committed one) |

### UI tier

| Old case | New home |
|---|---|
| `test-ui/bliptoaster-settings.test.ts` (1 case) | the model's half: bt `menu.test.ts` "the Settings rows cycle both ways, Reset appears once a field is pinned and closes the menu, and Select moves the star and stays open" (on `resources/roms/bliptoaster.nes`, as the UI test); the renderer's half: shell, new: `test-ui/trackfix-settings.test.ts` "a pack's settings cycler writes its role and steps both ways, and its Reset row appears and leaves in the open menu" (Task 5b: a pack cycler writing role config, a row inserted and removed live, a row that closes the menu); held: the composed `[2] NEON < Select >` text and a picker's Select keeping the menu open by `test-ui/menu-action-cycler.test.ts:120` |
| `test-ui/menu-action-cycler-bliptoaster.test.ts` (1 case): the Kits leg | shell, held: `test-ui/menu-action-cycler.test.ts:43` (the same assertions on trackfix's Patches) |
| ... the Fonts leg (a live `*` row whose list is its picker, a two-verb list that wraps, arrows in the same columns across two lists) | shell, held: `test-ui/menu-action-cycler.test.ts:120` (trackfix's Waves under Patches: `[0] SINE * < Export... >`, the wrap, the box equal across lists, and a live row below a non-live one after Select); the verb lists: bt `menu.test.ts` "the Kits + Fonts submenus list the base ROM's assets ..." |

### CLI tier

| Old case | New home |
|---|---|
| `tools/fixtures/ts-harness-console/tests/cart-roles.test.ts:27` "the BlipToaster cart boots on the NES with BlipToaster's roles" | bt `roles.test.ts`, same name |
| `run-cli-ts-tests.sh:1074-1078`, `bliptoaster-rom info` prints `themes: 16` and `kits: 16 populated / 16 banks` | bt `tool.test.ts` "the real ROM's baked tables read in full: 16 named themes, 4 fonts, 16 kit banks" |
| `run-cli-ts-tests.sh:1079-1087`, the pack mode's `--help` without and with the cart's folder | shell, held: section 8's `tsfix-hello` (a pack's tool appears only with its pack); cart: bt `tool.test.ts`'s `--help` case, in both modes |

### New, with no old counterpart

- bt `rom-rules.test.ts`: the cart rule held to `romDetect.ts`.
- `test/menu/headless-model.test.ts` and `tools/fixtures/ts-harness-console/tests/menu-model.test.ts`: the menu model.
- `packages/native/node/test/menu-model.test.mjs`: the Node SDK's refusal.

---

### Task 0: the plan and the rules (controller)

- [ ] **Commit** this plan and the design doc's uncommitted edit: `git add docs/downloadable-packs-part6b1-plan.md
  docs/downloadable-packs-part6-design.md && git commit -m "docs: part 6b-1's plan"`.
- [ ] **Append** the "6b-1 additions" section (the last section of this plan) to
  `.superpowers/part6/implementer-rules.md`.
- [ ] **Full build once**: `./build.sh` (exit 0); `ls build/bin/packs/mesen` shows `0.2.0` alone.

### Task 1: the NES DMC kit format is tracker's

**Files:**
- Create `packages/tracker/ts/nes/dmcKitFormat.ts`.
- Modify `packages/tracker/package.json` (exports), `packages/risa/ts/kitFormat.ts`,
  `packages/retroplug/scripts/lib/contracts.mjs` (`PACK_BUNDLED`).
- Delete `packages/retroplug/test/kit/nesDmcKit.ts`; modify its importers `test/kit/kit.test.ts:1, :36`,
  `test/kit/kit-formats-risa.test.ts:14, :33`, `test-native/kit-baseline.test.ts:33`,
  `test-native/kit-compile.test.ts:24`, `test-native/risa-kit-parity.test.ts:1-6, :15`.
- Modify `packages/dsp/ts/kitContract.ts:42-44` (the `KitFormat` comment), spec/02 (`:1842-1849`, `:1902`), spec/06
  (`:1371`, `:1384`), spec/13 (`:30`), and `packages/retroplug/test/script/build-pack-halves.test.ts:496-516`.

- [ ] **The module**, `packages/tracker/ts/nes/dmcKitFormat.ts` (the body is `risa/ts/kitFormat.ts:28-58` moved, with
  the bank's name a parameter):

```ts
// The NES DMC kit bank format (docs/modular-graph-phase-d2-design.md section 5): an 8 KB bank of 16 PAL DPCM samples,
// each compiled from its source as a chain of offline graph jobs. The shared half of that compile - the window, the
// effects passes, the guard and non-finite refusals, every slot started at once - is @retroplug/dsp/kitJobs'; what is
// here is the slot: a sample resampled to the PAL DPCM rate, encoded to 7-bit levels (optionally peak-normalised) and
// packed with the DPCM header, then the bank assembled by ./kitBank.
//
// Every NES cart whose kits are this bank registers its own instance under its own id (risa's "risa", BlipToaster's
// "bliptoaster"), so a cart's tool and rows compile through the format its own pack registered and no cart needs
// another cart's pack (docs/downloadable-packs-part6-design.md section 6). A pack bundles this module (PACK_BUNDLED):
// it holds no state, and the job vocabulary it builds on (kitJobs, chain) is the host's contract.
//
// What a slot is when its window comes out empty is settled here rather than run, since a job can neither take an
// input of no frames nor record one.
import type { KitCompileResult, KitFormat, KitJobRunner } from "@retroplug/dsp/kitContract";
import { compileSlots, load, recorded, runEffects, type Compiled } from "@retroplug/dsp/kitJobs";
import { dpcmJob, resampleJob, resolveEffects } from "@retroplug/dsp/chain";
import { DMC_MAX_BYTES, packDmc, palDmcRate, resampledLength } from "@retroplug/dsp/pack";
import type { OfflineCap } from "@retroplug/core/offlineJob";
import { assembleKitBankPlaced, type AssembleSlot } from "./kitBank";
import type { NesDmcKitSpec, NesDmcSampleSpec } from "./kitSpec";
import { KIT_SAMPLE_REGION, KIT_SLOT_COUNT } from "./constants";

// The DMC window cap: at most a kit's worth of frames at the rate, scaled to the decoded rate in double with the
// product first (OfflineJobs' offlineWindow).
const dmcCap = (rate: number): OfflineCap => ({ frames: DMC_MAX_BYTES * 8, rate, arithmetic: "double-scale" });

async function dmcSlot(runner: KitJobRunner, spec: NesDmcSampleSpec): Promise<Compiled> {
  // the body of risa/ts/kitFormat.ts:31-41, unchanged
}

/** An NES DMC kit: the 8 KB bank (its 16 slots, the rest dropped), and each sample's reason. `bankName` words the
 *  reason a sample past the sixteenth gets ("the <bankName> bank holds 16 samples, so this one is dropped"). */
export async function compileNesDmcKit(
  runner: KitJobRunner,
  spec: NesDmcKitSpec,
  bankName = "NES DMC kit",
): Promise<KitCompileResult> {
  // the body of risa/ts/kitFormat.ts:44-58, with "risa kit" replaced by bankName
}

/** The DMC bank format under a cart's own id: what the cart's app half registers (`kitFormats`), and what its tool
 *  names in `host.kits.compile(id, spec)`. */
export function nesDmcKitFormat(id: string): KitFormat<NesDmcKitSpec> {
  const bankName = `${id} kit`;
  return { id, compile: (runner, spec) => compileNesDmcKit(runner, spec, bankName) };
}
```

- [ ] **Exports:** `packages/tracker/package.json` gains `"./nes/dmcKitFormat": "./ts/nes/dmcKitFormat.ts"` (after
  `./nes/kitSpec`). tracker already depends on `@retroplug/core` and `@retroplug/dsp`.
- [ ] **`PACK_BUNDLED`** (`contracts.mjs:117-130`) gains, after `@retroplug/tracker/nes/types`:

```js
  { specifier: "@retroplug/tracker/nes/kitSpec", reason: "the DMC kit-compile spec a NES cart's tool builds" },
  { specifier: "@retroplug/tracker/nes/dmcKitFormat",
    reason: "the DMC kit bank format each NES cart registers under its own id" },
```

  The comment above the NES group says "The NES ROM helpers and the DMC kit format the NES carts' asset views,
  patchers and tools share (risa's, BlipToaster's)."
- [ ] **risa** (`packages/risa/ts/kitFormat.ts`), whole file:

```ts
// risa's kit bank format: tracker's NES DMC bank (@retroplug/tracker/nes/dmcKitFormat) under risa's id, so the id the
// driver and risa's tool dispatch by stays "risa" and every bank compiles to the bytes it did. BlipToaster registers
// the same format under its own id.
import type { KitCompileResult, KitJobRunner } from "@retroplug/dsp/kitContract";
import type { NesDmcKitSpec, NesDmcSampleSpec } from "@retroplug/tracker/nes/kitSpec";
import { nesDmcKitFormat } from "@retroplug/tracker/nes/dmcKitFormat";

/** One source sample for the risa DMC compiler: tracker's shape under risa's own name. */
export type RisaDmcSampleSpec = NesDmcSampleSpec;

/** A whole risa DMC kit compile: a 6-char kit name + up to 16 samples. */
export type RisaKitCompileSpec = NesDmcKitSpec;

/** The risa DMC kit: an 8 KB bank of 16 DPCM samples. */
export const RISA_KIT_FORMAT = nesDmcKitFormat("risa");

/** risa's compile, as its tool and the parity test call it. */
export const compileRisaKit = (runner: KitJobRunner, spec: RisaKitCompileSpec): Promise<KitCompileResult> =>
  RISA_KIT_FORMAT.compile(runner, spec);
```

- [ ] **The refusal case keeps an unlisted example** (`build-pack-halves.test.ts:496-516`, "a half whose bundle
  reaches another package's file that PACK_BUNDLED does not list is refused, naming it"): its example,
  `nes/kitSpec.ts` (`:503`), is listed now, so the build would succeed and the case go red. Point it at
  `packages/tracker/ts/playbackModel.ts` (import-free, in no contract list and not `PACK_BUNDLED`): `:503`'s path
  and the `includes(...)` at `:513` change together, and the variable is renamed from `font` to `unlisted`. The
  commit message's body says the example moved because its file became bundleable, so the guard is not loosened.
- [ ] **The test copy goes**: `git rm packages/retroplug/test/kit/nesDmcKit.ts`; each importer imports
  `compileNesDmcKit` from `@retroplug/tracker/nes/dmcKitFormat`. Their comments say the DMC cases compile through the
  shipped tracker module, which risa and BlipToaster register. `risa-kit-parity.test.ts`'s header: risa's registered
  format is that module under risa's id, and the file holds the registration to the `kit-edges.json` bytes.
- [ ] **Comments and docs:**
  - `kitContract.ts:42-44`: "`id` is the format's own name: each NES cart registers tracker's DMC bank under its own id
    (`nes/dmcKitFormat`)."
  - spec/02 `:1842-1849`: the `PACK_BUNDLED` list adds `nes/kitSpec` and `nes/dmcKitFormat` (the DMC bank format each
    NES cart registers under its own id); `:1902` "LSDj's `ts/kitFormat.ts` and tracker's `nes/dmcKitFormat.ts`, over
    `@retroplug/dsp/kitJobs`".
  - spec/06 `:1371` the same; `:1384` the link to `nesDmcKit.ts` becomes one to
    `../packages/tracker/ts/nes/dmcKitFormat.ts`, "the module risa and BlipToaster register" (a dead link fails
    `pnpm check:docs`, so this edit is part of the commit that deletes the file).
  - spec/13 `:30` the same as spec/02's.
- [ ] **Verify** (exit 0 each):
  - `cmake --build build --target retroplug-risa-pack retroplug-bliptoaster-pack -j"$(nproc)"`
  - `pnpm typecheck`, `pnpm check:boundaries`, `pnpm check:docs`
  - `pnpm test kit`, `pnpm test script/build-pack-halves` (both files: risa's app still imports `kitJobs` and `chain`
    and bundles `dsp/pack`)
  - `RP_KIT_GOLDEN_REQUIRE_TARGET=1 pnpm test:native kit` (kit-baseline, kit-compile, kit-dither: no golden moves)
  - `RETROPLUG_RESOURCES_DIR=/workspaces/resources RP_FAIL_ON_SKIP=1 RP_KIT_GOLDEN_REQUIRE_TARGET=1 pnpm test:native
    risa` and the same with `test:native:packs` (risa-kit-parity, risa-kit, risa-rom-cli and the rest)
  - `pnpm test source-literals`
  - No golden file changes: `git status --short packages/native/test/audio/golden` is empty.
- [ ] **Commit:** `tracker: the NES DMC kit format is tracker's, and risa registers it under its id`, with the body
  line "build-pack-halves' refusal case names playbackModel.ts: kitSpec.ts is PACK_BUNDLED now."

### Task 2: BlipToaster compiles kits through its own format, and holds out of tree

**Files:**
- Create `packages/bliptoaster/ts/kitFormat.ts`.
- Modify `packages/bliptoaster/ts/app.ts`, `ts/cli/index.ts:1-2`, `ts/cli/bliptoasterRom.ts:1-24, :155, :394`,
  `packages/dsp/ts/kitContract.ts:6`, `tools/check-contract-types.mjs`,
  `packages/retroplug/test/kit/kit-formats-risa.test.ts:17`,
  `packages/retroplug/test/script/build-pack-halves.test.ts:459-491`.

- [ ] **`KitEffect` from a mapped module**: `kitContract.ts` gains `export type { KitEffect } from "./kitEffect";`
  after its imports (it is SHELL_IMPORTS', so the SDK maps it); `bliptoasterRom.ts:23` imports `KitEffect` from
  `@retroplug/dsp/kitContract`. `@retroplug/tracker/nes/kitSpec` is mapped since Task 1.
- [ ] **The format:** `packages/bliptoaster/ts/kitFormat.ts`:

```ts
// BlipToaster's kit bank format: tracker's NES DMC bank (@retroplug/tracker/nes/dmcKitFormat) under BlipToaster's own
// id, which its app half registers and its tool compiles through, so build-kit, import-sample and a patch that builds a
// kit need no other cart's pack.
import { nesDmcKitFormat } from "@retroplug/tracker/nes/dmcKitFormat";

export const BLIPTOASTER_KIT_FORMAT_ID = "bliptoaster";
export const BLIPTOASTER_KIT_FORMAT = nesDmcKitFormat(BLIPTOASTER_KIT_FORMAT_ID);
```

- [ ] **app.ts:** `kitFormats: [BLIPTOASTER_KIT_FORMAT]` after `trackerIntegrations`, and `import type {} from
  "@retroplug/dsp/packageContributions";` beside the tracker one. The header says the app also registers its kit format.
- [ ] **The tool:** `bliptoasterRom.ts:155, :394` compile with `BLIPTOASTER_KIT_FORMAT_ID`; its header (`:4-6`) and
  `cli/index.ts:1-2` say it compiles through BlipToaster's own format (tracker's DMC bank under its id).
- [ ] **The pure tier's count:** `kit-formats-risa.test.ts:17` becomes `expect(kitFormats().length).toBe(3);` with the
  comment "LSDj's, risa's and the third cart's, which `_cartPacks` commits beside it until its tests move into its
  pack". The case name stays. (Task 10 puts it back to 2.)
- [ ] **Out of tree in `pnpm typecheck`:** `tools/check-contract-types.mjs` adds BlipToaster's sources to `HALVES`:
  every `.ts` under `packages/bliptoaster/ts` but `ts/test/` (a small `readdirSync` walk at the top, sorted). Its
  header list gains "bliptoaster/ts/** (every source, until part 6b-2 moves the package: its pack imports only
  contracts and PACK_BUNDLED modules)". The copy keeps relative paths, so the package's own imports resolve inside it.
- [ ] **The halves case leaves BlipToaster** (`build-pack-halves.test.ts:459-491`): rename it "a half bundles the NES
  modules PACK_BUNDLED lists, the DMC kit format included, and imports only contracts" and build a synthetic package
  in the work folder instead of `packages/bliptoaster`, as the file's other synthetic cases do (`:430-447`):
  - `package.json` `{ name: "nesfix", private: true, retroplug: { app: "ts/app.ts" } }`, the template's id `nesfix`,
    `requires.platforms ["nes"]`, `provides.roles []`.
  - `ts/app.ts`:

```ts
import { definePackage } from "@retroplug/core/definePackage";
import { nesDmcKitFormat } from "@retroplug/tracker/nes/dmcKitFormat";
import type { NesDmcKitSpec } from "@retroplug/tracker/nes/kitSpec";
import { findMagicInRange } from "@retroplug/tracker/nes/find";
import { decodeThemeFromRom } from "@retroplug/tracker/nes/theme";
export const helpers = { findMagicInRange, decodeThemeFromRom };
export type Spec = NesDmcKitSpec;
export default definePackage({ kitFormats: [nesDmcKitFormat("nesfix")] });
```

  (`findMagicInRange`'s name is the one the old case greps, `:479`; read `nes/find.ts` and use its real export name if
  it differs.) Assert: halves `{ app: "js/app.js" }`; every import of `js/app.js` is in `packExternals()`;
  `@retroplug/dsp/kitJobs` and `@retroplug/dsp/chain` are among them; no import names `@retroplug/tracker/`; and the
  text holds `function findMagicInRange`, `function decodeThemeFromRom` and `function compileNesDmcKit`.
- [ ] **Verify** (exit 0 each):
  - `cmake --build build --target retroplug-cli retroplug-bliptoaster-pack -j"$(nproc)"`
  - The gap closes, with no risa pack: write a 0.1 s sine WAV and a kit spec into `.superpowers/part6/b1-kit/` (Node),
    then `RETROPLUG_PACK_PATH="$PWD/build/packs/bliptoaster/0.1.0" build/bin/retroplug-cli bliptoaster-rom build-kit
    .superpowers/part6/b1-kit/kit.json .superpowers/part6/b1-kit/out.rkit` exits 0 and writes 8192 bytes.
  - `pnpm typecheck` (the contract proof now typechecks BlipToaster out of tree: before the `kitContract` edit it fails
    naming `@retroplug/dsp/kitEffect`; check that once, then restore)
  - `pnpm test kit`, `pnpm test script/build-pack-halves`, `pnpm test source-literals`, `pnpm check:boundaries`
  - `pnpm test:native bliptoaster-rom-cli` and `pnpm test:native:packs bliptoaster-rom-cli` (its four compiling cases on
    the new id)
  - `pnpm test:cli-ts` (section 9's `bliptoaster-rom info`)
- [ ] **Commit:** `bliptoaster: kits compile through its own DMC format, and its sources typecheck out of tree`

### Task 3: the headless menu model's core

**Files:**
- Create `packages/retroplug/src/menuModelTypes.ts`, `packages/retroplug/ui/headless/menuModel.ts`,
  `packages/retroplug/test/menu/headless-model.test.ts`.

- [ ] **The types**, `src/menuModelTypes.ts` (types only; both `cli/` and `ui/` may import `src/`):

```ts
// The shapes of the headless menu model (docs/downloadable-packs-part6b1-plan.md): the instance menu the UI composes,
// as data, and what running one of its rows did. The SDK's menuModel (cli/sdk.ts) hands them to a session and the
// model (ui/headless/menuModel.ts) builds them; cli/sdk-types.d.ts declares the same shapes for consumers, and
// cli/sdkSurfaceCheck.ts holds the two equal.

/** A verb of an actionCycler row, in the order Left/Right walks them. */
export interface MenuVerb {
  readonly id: string;
  readonly label: string;
  readonly keepOpen?: true;
}

/** A prompt row's overlay: what it asks, what it starts with, and how a keystroke is cased. */
export interface MenuPrompt {
  readonly title: string;
  readonly initial?: string;
  readonly hint?: string;
  readonly confirm?: true;
  readonly casing?: "mixed" | "upper";
}

/** One row of the composed menu, MenuItem's fields (packages/ui/ts/menu/menuTree.ts) without its callbacks. A flag is
 *  present only when true, as the item builders attach them. */
export interface MenuNode {
  readonly id: string;
  readonly label: string;
  readonly kind: "action" | "submenu" | "separator" | "cycler" | "actionCycler" | "capture" | "prompt";
  readonly disabled?: true;
  readonly keepOpen?: true;
  readonly warn?: true;
  readonly children?: readonly MenuNode[];
  readonly actions?: readonly MenuVerb[];
  readonly prompt?: MenuPrompt;
}

/** A system's instance menu: its title and rows. */
export interface MenuSnapshot {
  readonly title: string;
  readonly items: readonly MenuNode[];
}

/** How a row is run: the answers to the file dialogs it opens, in order; a dialog with no answer left is cancelled. */
export interface MenuRunOptions {
  readonly browse?: string | null | readonly (string | null)[];
}

/** A file dialog a row opened, with the options it opened with. */
export interface MenuDialog {
  readonly title: string;
  readonly patterns: readonly string[];
  readonly saving?: boolean;
  readonly defaultName?: string;
  readonly startDir?: string;
  readonly directory?: boolean;
}

/** MIDI a row staged at one node, by the node's raw id (`sys-<id>`, `cart-<id>`). */
export interface MenuStaged {
  readonly nodeId: string;
  readonly bytes: readonly number[];
}

/** What running a row did. */
export interface MenuRunResult {
  /** The id the anchored system goes by now (a rebuild gives it a new one); null once it is gone. */
  readonly system: number | null;
  /** Whether the menu stays open after the row, by the menu's rule (a verb's own keepOpen, else its row's). */
  readonly keepOpen: boolean;
  readonly dialogs: readonly MenuDialog[];
  readonly staged: readonly MenuStaged[];
  /** A prompt's answer: null accepted, a string the error its overlay would show. Absent for any other row. */
  readonly error?: string | null;
}

/** The instance menus of a session's systems, rebuilt from the stores on every call, as the UI rebuilds them per
 *  render. Rows are addressed by id (a composed menu's ids are unique); a verb of an actionCycler row by its own id. */
export interface MenuModel {
  /** System `systemId`'s instance menu. An id a rebuild replaced is followed; an absent one throws. */
  instance(systemId: number): MenuSnapshot;
  /** Enter on a row: an action's or a cycler's onSelect, a submenu's onOpen, an actionCycler's first verb, or the verb
   *  `id` names. Refuses a disabled or absent row, a prompt and a capture. */
  select(systemId: number, id: string, opts?: MenuRunOptions): Promise<MenuRunResult>;
  /** Left (-1) or Right (1) on a cycler. */
  cycle(systemId: number, id: string, dir: 1 | -1, opts?: MenuRunOptions): Promise<MenuRunResult>;
  /** Type `value` into a prompt row, through its casing and its filter, and confirm it. `value` replaces the field
   *  (as if it had been cleared first); a yes/no prompt takes no keys, so it confirms its `initial` (or "") whatever
   *  `value` is. */
  confirm(systemId: number, id: string, value: string, opts?: MenuRunOptions): Promise<MenuRunResult>;
}
```

- [ ] **The model**, `ui/headless/menuModel.ts`:

```ts
// The headless menu model (docs/downloadable-packs-part6b1-plan.md): the instance menu buildInstanceMenu composes, as
// data, with its rows run the way ui/screens/menu/Menu.tsx runs them. The SDK's menuModel builds it over a session
// (ui/headless/menuHost.ts) and the pure tier over MockBackend. What only Menu.tsx owns (focus, which verb an action
// cycler is showing, the overlay's keystrokes) is not here.
//
// Three seams, all inside the stores it is handed:
//   - the backend is wrapped: while a row runs, a file dialog it opens is answered from the run's `browse` list (none
//     left is a cancel) and recorded, and node MIDI it stages is recorded and still delivered. The wrap looks each
//     method up at call time, so a test that patches one on the backend (a counting readFile) is seen;
//   - the N8 link and Launchpad clients are pinned to none, through the globals their modules read first
//     (n8/ts/ui/n8Devices.ts, launchpad/ts/ui/launchpadDevices.ts): a headless menu is a host with no devices, and
//     building the instance menu would otherwise probe them, which lists serial and MIDI ports;
//   - a row's promise chain (browseThen's dialog, then its apply) settles before the run answers, by draining
//     microtasks, not by a timer: a session the CLI runs by path gets a bounded pump.
import type { FileBrowserOpts } from "@retroplug/core/host";
import type { MenuAction, MenuItem, PromptSpec } from "@retroplug/ui/menu";
import type { AppStores } from "../../src/appStores";
import type { ControlPlaneBackend } from "../../src/backend";
import type { SystemView } from "../../src/systemsStore";
import type {
  MenuDialog, MenuModel, MenuNode, MenuRunOptions, MenuRunResult, MenuSnapshot, MenuStaged, MenuVerb,
} from "../../src/menuModelTypes";
import { FileSelection } from "../../src/fileSelection";
import { buildInstanceMenu, type MenuContext } from "../screens/menu/menuDefs";
import { applyCasing } from "../screens/menu/promptCasing";

/** What the run in progress records, and the answers it has left. */
interface Run {
  readonly answers: (string | null)[];
  readonly dialogs: MenuDialog[];
  readonly staged: MenuStaged[];
}

const verbOf = (a: MenuAction): MenuVerb => ({
  id: a.id,
  label: a.label,
  ...(a.keepOpen === true ? { keepOpen: true as const } : {}),
});

function serialise(i: MenuItem): MenuNode {
  const p = i.prompt;
  return {
    id: i.id,
    label: i.label,
    kind: i.kind,
    ...(i.disabled === true ? { disabled: true as const } : {}),
    ...(i.keepOpen === true ? { keepOpen: true as const } : {}),
    ...(i.warn === true ? { warn: true as const } : {}),
    ...(i.children ? { children: i.children.map(serialise) } : {}),
    ...(i.actions ? { actions: i.actions.map(verbOf) } : {}),
    ...(p
      ? {
          prompt: {
            title: p.title,
            ...(p.initial !== undefined ? { initial: p.initial } : {}),
            ...(p.hint !== undefined ? { hint: p.hint } : {}),
            ...(p.confirm === true ? { confirm: true as const } : {}),
            ...(p.casing !== undefined ? { casing: p.casing } : {}),
          },
        }
      : {}),
  };
}

/** The row `id` names, or the actionCycler row whose verb it names. */
function find(items: readonly MenuItem[], id: string): { item: MenuItem; verb?: MenuAction } | null {
  for (const item of items) {
    if (item.id === id) return { item };
    const verb = item.actions?.find((a) => a.id === id);
    if (verb) return { item, verb };
    const below = item.children ? find(item.children, id) : null;
    if (below) return below;
  }
  return null;
}

/** What the prompt's field holds once `value` is typed into it, cleared first: each character cased as the prompt
 *  says (a typed capital is a shifted key), dropped where the filter refuses it, and the field's 48-character cap
 *  (Menu.tsx's `:378-385`). A yes/no prompt takes no keys (`:376`), so its field stays what it opened with
 *  (`:420`). */
function typed(spec: PromptSpec, value: string): string {
  if (spec.confirm === true) return spec.initial ?? "";
  let out = "";
  for (const ch of value) {
    const cased = applyCasing(ch, ch !== ch.toLowerCase(), spec.casing);
    if (!spec.filter || spec.filter(cased)) out = (out + cased).slice(0, 48);
  }
  return out;
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 32; i++) await Promise.resolve();
};

export function headlessMenu(stores: AppStores): MenuModel {
  const g = globalThis as Record<string, unknown>;
  g.__rp_n8LinkClient = null;
  g.__rp_launchpadClient = null;

  let run: Run | null = null;
  const target = stores.backend;
  const backend = new Proxy(target, {
    get(t, key) {
      if (key === "openFileBrowser") {
        return (opts: FileBrowserOpts): Promise<string | null> => {
          if (!run) return Promise.resolve(null);
          run.dialogs.push({ ...opts, patterns: [...opts.patterns] });
          return Promise.resolve(run.answers.length > 0 ? run.answers.shift()! : null);
        };
      }
      if (key === "stageNodeMidi") {
        return (nodeId: string, bytes: number[]): boolean => {
          run?.staged.push({ nodeId, bytes: [...bytes] });
          return t.stageNodeMidi(nodeId, bytes);
        };
      }
      const value = Reflect.get(t, key) as unknown;
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(t) : value;
    },
  }) as ControlPlaneBackend;
  // The file selection the shell's own rows browse through (Swap ROM, Add and Replace Instance) calls
  // openFileBrowser itself (src/fileSelection.ts:146-182), so it is rebuilt over the wrapped backend too.
  const own: AppStores = { ...stores, backend, fileSelection: new FileSelection(backend, stores.project.systems) };
  const systems = own.project.systems;

  const live = (systemId: number): SystemView => {
    const id = systems.currentId(systemId);
    const sys = id === null ? undefined : systems.view().find((s) => s.id === id);
    if (!sys) throw new Error(`menuModel: there is no system ${systemId}`);
    return sys;
  };
  const ctx = (system: SystemView): MenuContext => ({
    stores: own,
    system,
    settings: own.project.settings(),
    userConfig: own.userConfig.config(),
    bindings: own.bindings.resolvedBindings(),
    systems: systems.view(),
    recent: own.recent.view(),
    version: own.backend.version(),
    newProject: () => {},
    loadProject: () => {},
    loadRomAsProject: () => {},
    requestExit: () => {},
    beginSongImport: () => {},
  });
  const tree = (systemId: number) => buildInstanceMenu(ctx(live(systemId)));

  async function runRow(
    systemId: number,
    id: string,
    opts: MenuRunOptions | undefined,
    act: (found: { item: MenuItem; verb?: MenuAction }) => { keepOpen: boolean; error?: string | null },
  ): Promise<MenuRunResult> {
    const anchor = live(systemId).id;
    const found = find(tree(anchor).items, id);
    if (!found) throw new Error(`menuModel: system ${systemId}'s instance menu has no row ${id}`);
    if (found.item.disabled === true) throw new Error(`menuModel: ${id} is disabled`);
    const browse = opts?.browse;
    run = { answers: browse === undefined ? [] : Array.isArray(browse) ? [...browse] : [browse as string | null],
      dialogs: [], staged: [] };
    try {
      const outcome = act(found);
      await settle();
      return {
        system: systems.currentId(anchor),
        keepOpen: outcome.keepOpen,
        dialogs: run.dialogs,
        staged: run.staged,
        ...(outcome.error !== undefined ? { error: outcome.error } : {}),
      };
    } finally {
      run = null;
    }
  }

  return {
    instance(systemId: number): MenuSnapshot {
      const t = tree(systemId);
      return { title: t.title, items: t.items.map(serialise) };
    },
    select: (systemId, id, opts) =>
      runRow(systemId, id, opts, ({ item, verb }) => {
        if (verb) {
          verb.onSelect();
          return { keepOpen: (verb.keepOpen ?? item.keepOpen) === true };
        }
        switch (item.kind) {
          case "submenu":
            item.onOpen?.();
            return { keepOpen: true };
          case "actionCycler": {
            const first = item.actions?.[0];
            if (!first) throw new Error(`menuModel: ${id} has no verb`);
            first.onSelect();
            return { keepOpen: (first.keepOpen ?? item.keepOpen) === true };
          }
          case "action":
          case "cycler":
            item.onSelect?.();
            return { keepOpen: item.keepOpen === true };
          default:
            throw new Error(`menuModel: ${id} is a ${item.kind} row, which select does not run`);
        }
      }),
    cycle: (systemId, id, dir, opts) =>
      runRow(systemId, id, opts, ({ item, verb }) => {
        if (verb || item.kind !== "cycler" || !item.onCycle) throw new Error(`menuModel: ${id} is not a cycler`);
        item.onCycle(dir);
        return { keepOpen: true };
      }),
    confirm: (systemId, id, value, opts) =>
      runRow(systemId, id, opts, ({ item, verb }) => {
        if (verb || item.kind !== "prompt" || !item.prompt) throw new Error(`menuModel: ${id} is not a prompt`);
        // The overlay closes on null and shows the error otherwise; the menu itself stays either way.
        return { keepOpen: true, error: item.prompt.onConfirm(typed(item.prompt, value)) };
      }),
  };
}
```

  Read `Menu.tsx:236-300` and `menuTree.ts:51-73` while writing it: `keepOpen` follows `Menu.tsx:259-266`
  (`picked?.keepOpen ?? item.keepOpen`, closed when falsy), and the `typeof value === "function"` bind keeps a class
  backend's `this` (MockBackend is one).
- [ ] **The pure test**, `test/menu/headless-model.test.ts`. Header: what the model is, that it runs on trackfix
  (`commitTrackfixUi()`) and a test-local contribution `menufix`, and that the CLI leg is
  `tools/fixtures/ts-harness-console/tests/menu-model.test.ts`. Setup:
  - `import { commitTrackfixUi, trackfixRom } from "../_trackfix";` then `commitTrackfixUi();`
  - `menufix`, committed as `recorded-cases.ts:39-41` commits trackfix's ui, with one `instance.footer` builder
    (`placement: "instance.footer"`, `build: (host, sys) => sys ? rows(host, sys) : []`) giving five rows:
    `action("menufix-stage", "Stage", () => host.systems.stageNodeMidi(host.systems.nodeIdOf(sys.id), [0xf0, 0x7d,
    0x01, 0xf7]))`; `cycler("menufix-level", "Level", ["A", "B", "C"], level, (n) => { level = n; })` over a
    module-level `let level = 0`; `action("menufix-off", "Off", () => { offRan = true; }, true)` (disabled); and a
    prompt row `{ id: "menufix-name", label: "Name", kind: "prompt", prompt: { title: "Name", initial: "x", casing:
    "upper", filter: (ch) => /[A-Z-]/.test(ch), onConfirm: (v) => { named = v; return v.length > 4 ? "too long" :
    null; } } }`; and a yes/no prompt row `{ id: "menufix-sure", label: "Sure", kind: "prompt", prompt: { title:
    "Sure?", initial: "keep", confirm: true, onConfirm: (v) => { sure = v; return null; } } }`.
  - `boot()`: `new MockBackend("/cfg")`, `composeAppStores({ backend: be })`, `be.seed("/roms/<case>.rpfix",
    trackfixRom("TRAKFIX1"))` (one path per case: the asset ROM cache is keyed by path), `addSystem`,
    `headlessMenu(stores)`.

  Cases:
  1. "instance mirrors buildInstanceMenu field for field, a flag present only when true": walk
     `menu.instance(id).items` beside `buildInstanceMenu({ ...ctxOf(stores), system }).items` (`ctxOf` is
     `recorded-cases.ts:86`'s, exported already), node by node, and hold for each pair: the same `id`, `label`,
     `kind`; `disabled`, `keepOpen`, `warn` present exactly when the item's is `true`; the children's and the
     verbs' counts equal; a verb's `id`, `label`, `keepOpen`; a prompt's `title`, `initial`, `hint`, `casing`, and
     `confirm` exactly when true. Then hold that every key a node carries is one of `DATA_KEYS`, a literal the
     typecheck keeps exhaustive, so a field added to `MenuItem` fails `pnpm typecheck` until the test (and the
     serialiser) decide on it:

```ts
const DATA_KEYS = ["id", "label", "kind", "children", "actions", "keepOpen", "disabled", "prompt", "warn"] as const
  satisfies readonly (keyof MenuItem)[];
type Callbacks = "onSelect" | "onCycle" | "onCoarseStep" | "onOpen" | "capture" | "onDelete";
// Every MenuItem key is a data key or a callback the model leaves out: a new key is a compile error here.
const _exhaustive: [Exclude<keyof MenuItem, (typeof DATA_KEYS)[number] | Callbacks>] extends [never] ? true : never =
  true;
void _exhaustive;
```

     The comparison is written field by field in the test, not through a copy of the serialiser.
  2. "select runs a verb by its id, and an action cycler's row by its first verb": `select(id, "trackfix-wave-1")` runs
     its first verb, `Select` (keepOpen true), and the `trackfix-assets` role's `settings.wave` is 1; `instance` now
     labels `trackfix-wave-1` `[1] SAW *`; `select(id, "trackfix-wave-0-select")` moves it back.
  3. "an Export answers its dialog from browse, and records the dialog": `select(id, "trackfix-patch-0-export", {
     browse: "/out/p0.tfpatch" })`: `keepOpen` false, `dialogs` is one `{ title, patterns: ["*.tfpatch"], saving: true,
     defaultName }` (read the title and name from trackfix's `ui/index.ts` export function), and `be.readFile("/out/
     p0.tfpatch")` decodes with trackfix's `decodePatch`.
  4. "a cancelled dialog, or one with no answer left, writes nothing": `browse: null`, then no `browse`: each run
     records its dialog, and `be.fileExists` is false for any path.
  5. "cycle steps a cycler both ways, and select steps it forward": `menufix-level` reads `Level: A`; `cycle(.., 1)` B,
     `cycle(.., -1)` A, `select` B; every result's `keepOpen` is true.
  6. "confirm types the value through the prompt's casing and filter, and answers its error": `confirm(id,
     "menufix-name", "ab-c!")` leaves `named === "AB-C"` (the field's `initial` "x" replaced) and `error === null`;
     `"abcdef"` answers `"too long"`; a fifth `menufix` row, a yes/no prompt (`confirm: true, initial: "keep"`),
     confirmed with `"ignored"` hands its `onConfirm` `"keep"`.
  7. "staged MIDI is recorded with its node id, and still reaches the backend": `select(id, "menufix-stage")` gives
     `staged` `[{ nodeId: \`sys-${id}\`, bytes: [0xf0, 0x7d, 0x01, 0xf7] }]` and `be.stageNodeMidiCalls` ends with it.
  8. "an absent row, a disabled one, a prompt selected and an action cycled are refused, naming the id": each rejects
     with a message containing its id; `offRan` stays false.
  9. "the anchored system is followed across a rebuild": `select(id, "trackfix-patch-0-delete")` (an erase override,
     then a reload); `result.system` equals `stores.project.systems.view()[0].id` and differs from `id`;
     `menu.instance(id)` (the old id) answers the rebuilt system's tree. Then `confirm(newId, "trackfix-patch-rom", "")`
     answers `error: null` and the file's byte 7 is 1.
  10. "the shell's own file rows browse through the model's dialogs too": `select(id, "sys-swaprom", { browse: null })`
      records one dialog titled "Swap ROM (keep SRAM)" and changes nothing; answered with a second trackfix ROM the case
      seeds (`browse: "/roms/<case>-2.rpfix"`), it records the dialog and the result's `system` is the swapped
      system's new id.
  11. "the model reaches no N8 or Launchpad client while it builds and runs the menu": before `headlessMenu`, set
      `globalThis[Symbol.for("plugin")] = { __rpcSend: (method) => { calls.push(method); throw new Error("no native
      backend in this test"); } }` (what an absent channel does, but recorded); build an `instance` for a trackfix
      system and for a NES one (`nesRom()` from `../systems/fixtures`), run case 3's export; then
      `calls.filter((m) => /^(n8|launchpad)/.test(m))` is `[]` and both globals are `null`. Restore the namespace in a
      `finally`. **Prove it can fail** (not committed): comment out the two pins and see `n8LinkConfig` recorded; say
      so in the report.
- [ ] **Verify** (exit 0): `pnpm test menu/headless-model`, `pnpm test menu`, `pnpm typecheck`,
  `pnpm check:boundaries` (the new `ui/` and `src/` files reach only what rule 9 allows).
- [ ] **Commit:** `ui: a headless menu model composes the instance menu as data and runs its rows`

### Task 4: the SDK's menuModel, over the CLI's rp:menu host

**Files:**
- Create `packages/retroplug/ui/packs/uiHalf.ts`, `packages/retroplug/ui/headless/menuHost.ts`,
  `tools/fixtures/ts-harness-console/tests/menu-model.test.ts`, `packages/native/node/test/menu-model.test.mjs`.
- Modify `packages/retroplug/ui/packs/uiPacks.ts`, `tools/build-shared-modules.mjs`, `packages/retroplug/cli/sdk.ts`,
  `cli/sdk-types.d.ts`, `cli/sdkSurfaceCheck.ts`, `scripts/lib/packages.mjs:1022-1023`,
  `test/packages/fixtures/expected/menus.ts:7-8`, `test/script/shared-modules.{mjs,test.ts}`,
  `test/script/bundle-split.mjs`, `test/script/bundle-ui-split.test.ts`, `packages/native/node/test/run.mjs:47-50`,
  `tools/run-cli-ts-tests.sh`, spec/09, spec/06.

- [ ] **The ui builder, shared** (`ui/packs/uiHalf.ts`):

```ts
// A pack's ui half as the UI registry takes it: the one builder the UI's loader (./uiPacks.ts) and the CLI's menu host
// (../headless/menuHost.ts) share. It reaches no view and no React, so the menu host can carry it.
import { uiRegistry } from "../contributions/uiRegistries";
import { objectExport, type HalfBuilder } from "../../src/packs/loadPacks";
import type { UiContribution } from "@retroplug/ui/contribution";

export const UI_HALF: HalfBuilder = (pkg, exported) => [
  { registry: uiRegistry, pkg, items: [objectExport("ui", exported) as unknown as UiContribution] },
];
```

  `uiPacks.ts:13` becomes `ui: UI_HALF`.
- [ ] **The host** (`ui/headless/menuHost.ts`):

```ts
// The CLI's menu host (rp:menu): a host of the cli shared module set, registered in the set's table, which the SDK's
// menuModel imports by name (docs/downloadable-packs-part6b1-plan.md). It seeds the product's ui contributions (the
// generated menus, through ../contributions/menus), loads every pack's ui half into this context, and builds the store
// graph the menu reads from the session's own stores: never composeAppStores, whose second ProjectStore would publish a
// graph without the session's systems (src/bootSession.ts).
import "../contributions/menus";
import { loadPacks, packStatus } from "../../src/packs/loadPacks";
import { nativePackHost } from "../../src/packs/packHost";
import { UserConfigStore } from "../../src/userConfigStore";
import { BindingsStore } from "../../src/bindingsStore";
import { FileSelection } from "../../src/fileSelection";
import { RenderJobs } from "../../src/renderJobs";
import type { AppStores } from "../../src/appStores";
import type { Session } from "../../src/bootSession";
import type { MenuModel } from "../../src/menuModelTypes";
import { UI_HALF } from "../packs/uiHalf";
import { headlessMenu } from "./menuModel";

/** The session's menu model. Rejects naming each pack whose ui half did not load, since its rows would be missing. The
 *  user config is loaded (and written when absent, as a first launch writes it); the bindings resolve to the defaults
 *  without a profile file. */
export async function openMenuModel(session: Session): Promise<MenuModel> {
  const host = nativePackHost();
  await loadPacks(host, { ui: UI_HALF });
  const status = packStatus();
  const missing = host
    .list()
    .filter((p) => p.halves.includes("ui") && !(status.loaded[p.id] ?? []).includes("ui"))
    .map((p) => `${p.id} (${status.refused[p.id] ?? "its ui half did not load"})`);
  if (missing.length > 0) throw new Error(`menuModel: these packs' menu rows are missing: ${missing.join("; ")}`);
  const { backend, project, recent, registry } = session;
  recent.load();
  const userConfig = new UserConfigStore(backend);
  userConfig.load();
  const stores: AppStores = {
    backend,
    registry,
    recent,
    userConfig,
    bindings: new BindingsStore(backend, userConfig),
    project,
    fileSelection: new FileSelection(backend, project.systems),
    renders: new RenderJobs(backend, () => project.systems.view().map((s) => s.id)),
  };
  return headlessMenu(stores);
}
```

- [ ] **The set** (`tools/build-shared-modules.mjs`):
  - the cli set's hosts gain `{ name: "rp:menu", entry: path.join(SHELL, "ui/headless/menuHost.ts"), table: true }`
    with the comment "The SDK's menu host (ui/headless/menuHost.ts): in the set's table, since the SDK imports it by
    name and no array of its own registers it";
  - `buildSharedModules` computes `const table = [...shared, ...hosts.filter((m) => spec.hosts.some((h) => h.name ===
    m.name && h.table === true))];`, writes `shared.tsv` from `table`, and returns `table: table.map((m) => m.name)`
    beside `shared` and `hosts`;
  - the header (`:8`, `:21`) says the cli set's third host and that a table host is registered with the shared modules.
  No CMake change: `cli.cmake:48` compiles `shared.tsv` into `rp_cli_modules`, and `main.cpp:377` registers it whole.
- [ ] **The SDK** (`cli/sdk.ts`), after the `loadPackNow` exports:

```ts
// The instance menu the UI composes, as data, with its rows run (docs/downloadable-packs-part6b1-plan.md). Its host,
// rp:menu (ui/headless/menuHost.ts), sits in the CLI's module table and is imported by name, so this module carries
// no UI code and a session that never asks pays nothing. The Node addon's SDK has no such host and rejects.
const importByName = (name: string): Promise<unknown> => import(name);
export async function menuModel(session: Session): Promise<MenuModel> {
  let host: { openMenuModel(session: Session): Promise<MenuModel> };
  try {
    host = (await importByName("rp:menu")) as typeof host;
  } catch (e) {
    throw new Error("menuModel: this host serves no menu model (the retroplug-cli binary's rp:menu does; the Node " +
      `addon's SDK has none): ${e instanceof Error ? e.message : String(e)}`);
  }
  return host.openMenuModel(session);
}
export type {
  MenuDialog, MenuModel, MenuNode, MenuPrompt, MenuRunOptions, MenuRunResult, MenuSnapshot, MenuStaged, MenuVerb,
} from "../src/menuModelTypes";
```

  with `import type { Session } from "./session";` and `import type { MenuModel } from "../src/menuModelTypes";` at
  the top.
- [ ] **The declaration** (`cli/sdk-types.d.ts`, a "The menu model" section after `loadPackNow`, `:712`): the nine
  interfaces exactly as `src/menuModelTypes.ts` writes them (the surface check compares them by identity), then:

```ts
/** The instance menus the UI composes for this session's systems, as data, with their rows run as the menu runs them
 *  (spec/09). Loads every pack's ui half into the session first, and rejects naming a pack whose ui half did not load,
 *  since its rows would be missing. The model is a host with no devices: no N8 or Launchpad row shows and no row
 *  reaches a link. It reads the session's own stores, plus the user config, which it writes to the config folder when
 *  absent (as a first launch does). The Node addon's SDK has no menu model and rejects. */
export declare function menuModel(session: Session): Promise<MenuModel>;
```

- [ ] **The surface check** (`cli/sdkSurfaceCheck.ts`): after the ROM-rule lines (`:115-122`), one `Exact` line each for
  `MenuVerb`, `MenuPrompt`, `MenuNode`, `MenuSnapshot`, `MenuRunOptions`, `MenuDialog`, `MenuStaged`,
  `MenuRunResult` and `MenuModel`, under the comment "The menu model: its shapes exactly; the function by its use
  below, since its session is the declared one there". In `sdkSurfaceCheck()` (`:230`), a use: `void (async () => {
  const menu: Dts.MenuModel = await menuModel(bootSession()); const t: Dts.MenuSnapshot = menu.instance(1); const r:
  Dts.MenuRunResult = await menu.select(1, t.items[0]?.id ?? "", { browse: ["/a", null] }); void r.staged; void (await
  menu.cycle(1, "x", -1)).keepOpen; void (await menu.confirm(1, "y", "NAME")).error; })();` with `menuModel` added to
  the file's `retroplug-cli` import.
- [ ] **The generated comment** (`scripts/lib/packages.mjs:1022-1023`): "Only ui/ imports this module (the UI, and the
  CLI's menu host rp:menu, which the SDK's menuModel loads by name): the control plane, the render worker, the SDK's own
  module and the planner carry no menu contribution." The same two lines in `test/packages/fixtures/expected/menus.ts`.
- [ ] **The set's tests:**
  - `shared-modules.mjs` adds `table: a.table` to its output; `shared-modules.test.ts`'s `Described` gains `table:
    string[]`, and "the cli set holds the shape and reaches no UI" becomes "the cli set holds the shape, its dispatcher
    and SDK reach no UI, and its menu host is in the table": hosts `["rp:cli", "rp:sdk", "rp:menu"]`; the existing
    `rp:sdk` and `rp:cli` assertions; `d.table.at(-1)` is `"rp:menu"` and each of its imports is earlier in the table or
    in `ALLOWED_EXTERNAL`; its closure holds `ui/screens/menu/menuDefs.ts` and no `/node_modules/react/`.
  - `bundle-split.mjs` (`:68-71`) adds `out["cli-sdk-host"] = cli.closures["rp:sdk"]` and `out["cli-menu"] =
    cli.closures["rp:menu"]`; `bundle-ui-split.test.ts` adds `"cli-sdk-host"` to `NON_UI` (its header lists the SDK's
    host), and a case "the SDK's menu host carries the menus and the product's ui modules, and no React, view or CLI
    tool": it holds `/ui/generated/menus.ts` and `/ui/screens/menu/menuDefs.ts`, and none of `/node_modules/react/`,
    `/packages/ui-react/`, `lv_binding_js`, `/ui/generated/views.ts`, a package's `/ts/ui/views.ts`, or an `isCli` path.
- [ ] **The Node SDK refuses** (`packages/native/node/test/menu-model.test.mjs`), scaffolded as
  `offline-yield.test.mjs:1-40` (the addon's `rpcSend` on `Symbol.for("plugin")`, a `tjs.exit`, the SDK copied to
  `.mjs` in a scratch folder): `await assert.rejects(sdk.menuModel(sdk.bootSession()), /retroplug-cli binary/)`. Add it
  to `run.mjs`'s `node --test` list.
- [ ] **The CLI leg** (`tools/fixtures/ts-harness-console/tests/menu-model.test.ts`, imports only `retroplug-cli`):
  header as section 9b's fixture test's, naming `RP_TF_ROM` and `RP_FIX_ROM`. `const s = bootSession(); const model =
  menuModel(s);` at the top (each case awaits `model`); a `stage(src, name)` helper copying a ROM into
  `s.backend.configDir()`; each case removes its systems (`s.project.systems.removeSystem(currentId)`) once read.
  Cases:
  1. "menuModel loads the packs' ui halves, and pins the devices off": a trackfix system's `instance` holds
     `inst-trackfix` with `trackfix-songs`, `trackfix-patchs`, `trackfix-waves` and the two bake rows; a consolefix
     `tone.rpfix` system's has no `inst-trackfix`; `globalThis.__rp_n8LinkClient` and `__rp_launchpadClient` are
     `null`; and a NES system, booted from a loadable iNES image the case writes into the config folder (section 9's
     `image.nes` recipe: 1 x 16 KB PRG, NROM, `JMP $C000` at the reset vector), shows no id matching `/^n8/`. The NES
     is the system an N8 row would appear on (the CLI mounts the N8 facet), so this is the half that can fail; it
     needs Mesen, which both modes load. The case removes all three systems once read.
  2. "a wave Select pins the role and keeps the menu open": `select(id, "trackfix-wave-1")`: `keepOpen` true; the
     `trackfix-assets` config's `settings.wave` is 1 in `view()`.
  3. "an Export with a browse answer writes the file, and its dialog is recorded": `trackfix-patch-0-export` to
     `${configDir}/p0.tfpatch`: the file exists, starts with the patch magic (trackfix's `format.ts`), and `dialogs[0]
     .patterns` is `["*.tfpatch"]`.
  4. "a Replace with a bad file records nothing": a 3-byte file through `trackfix-patch-0-replace`: the overrides stay
     `[]`, one dialog recorded.
  5. "Patch ROM in Place confirms and writes the ROM": `select(id, "trackfix-patch-0-delete")`, then `confirm(r.system,
     "trackfix-patch-rom", "")`: `error` null, the ROM file's byte 7 is 1 (one patch left), and the bake row is
     disabled again.
- [ ] **Section 9c** of `tools/run-cli-ts-tests.sh`, after 9b:

```bash
# 9c. The SDK's headless menu model (menuModel): a session composes trackfix's instance menu from its pack's ui half (on
#     the path in the default mode, installed in the pack mode) and runs its rows, on the real backend.
MM="$TMP/menu-model"
mkdir -p "$MM/tests"
cp "$FIX/ts-harness-console/tests/menu-model.test.ts" "$MM/tests/"
RETROPLUG_PACK_PATH="$(packpath "$TF_PATH")" RP_TF_ROM="$TF_ROM" RP_FIX_ROM="$FIXDIR/roms/tone.rpfix" \
	"$CLI" test "$MM/tests" --out "$TMP/build-menu-model" --fail-on-skip >"$TMP/menu-model.out" 2>&1
check "menu model: a session composes trackfix's instance menu and runs its rows" 0 $?
contains "menu model: ...every case passed" "$TMP/menu-model.out" "# 5 passed, 0 skipped, 0 failed"
```

- [ ] **Docs:**
  - spec/09 section 2: a bullet after "A live pack load" (`:54-62`): "**The menu model**: `menuModel(session)` composes
    each system's instance menu as the UI does (every loaded pack's ui half included), as data, and runs its rows:
    `instance`, `select`, `cycle`, `confirm`, with file dialogs answered from `browse` and the dialogs and staged MIDI
    each run caused returned. A host with no devices; it writes the user config when absent; the Node SDK rejects. The
    start menu, capture rows and Delete on a row are not modelled." A `Menu` row in the verb table (`:84-93`):
    `menuModel(session)` then `instance` / `select` / `cycle` / `confirm`.
  - spec/06, "The shared module sets" (`:96-112`): the cli set's third host `rp:menu` (`ui/headless/menuHost.ts`), in
    the set's table and imported by name; the `CLI_UI_IMPORTS` paragraph (`:521-524`): a test composes the menu too.
- [ ] **Verify** (exit 0 each): `cmake --build build --target retroplug-cli retroplug-cli-packs -j"$(nproc)"`;
  `pnpm typecheck`; `pnpm check:boundaries`; `pnpm check:docs`; `pnpm test script/shared-modules`;
  `pnpm test script/bundle-ui-split`; `pnpm test packages/packages-generator`; `pnpm test menu`; `pnpm test:cli-ts`;
  `pnpm test:cli-ts:packs`; `pnpm test:node`; `pnpm test:ui menu` (the UI still loads ui halves through `UI_HALF`).
  Record `time build/bin/retroplug-cli --help` before and after (three runs each) in the report; nothing gates on it.
- [ ] **Commit:** `cli: the SDK's menuModel composes a session's instance menu over the rp:menu host`

### Task 5: the shell properties only BlipToaster's pure tests held

**Files:**
- Modify `packages/retroplug/test/systems/role-derive.test.ts`, `test/systems/store-resources.test.ts`,
  `test/menu/asset-live-slot.test.ts`, `test/midi/parameterMap.test.ts`.
- Create `packages/retroplug/test/menu/ui-host-staging.test.ts`.

- [ ] **role-derive**, two cases after `:117`:

```ts
test("rolesForRom, the render's entry to the derive, gives a marked ROM its tag and an unmarked one no role", () => {
  // src/rolesForRom.ts is what both a fresh system's build and a render's classification call; the reader here serves
  // whatever length is asked for, as the render's does, so the labelled ROM's deep read lands.
  const reg = new RoleRegistry();
  registerCoreRoles(reg);
  registerFeatureRoles(reg);
  registerDerivefix(reg);
  registerRomProviders(reg);
  const rolesOf = (rom: Uint8Array) =>
    rolesForRom(reg, { readFilePrefix: (_path, length) => rom.subarray(0, length) },
      { core: "mesen", platform: "nes", romPath: "/roms/synth.nes" });
  const tag = (rom: Uint8Array): unknown =>
    (rolesOf(rom).find((r) => r.kind === "derivefix")?.config as { tag?: unknown } | undefined)?.tag;
  expect(tag(derivRom("L", "LBL"))).toBe("LBL");
  expect(tag(derivRom("T", "HDR"))).toBe("HDR");
  expect(rolesOf(nesRom()).some((r) => r.kind === "derivefix")).toBe(false);
});

test("a project saved before the tag existed derives it on load", () => {
  const { be, store } = newStore();
  be.seed("/roms/dv-before.nes", derivRom("T", "NEW"));
  const id = store.adopt({
    core: "mesen",
    romPath: "/roms/dv-before.nes",
    roles: [
      { kind: "mesen", config: {} },
      { kind: "derivefix", config: {} },
    ],
  });
  expect(id).toBeTruthy();
  expect(tagOf(store)).toBe("NEW");
});
```

  with `import { rolesForRom } from "../../src/rolesForRom";`. The header's line 7 becomes "BlipToaster's own role over
  its own ROMs is the cart's (its pack's test/cli/roles.test.ts)." (`roles.test.ts` is written in Task 7 and the old
  chip cases leave in Task 10; the sentence names where they end up).
- [ ] **store-resources**, a case after `:123` ("duplicate: re-reads the ROM ..."), modelled on
  `bliptoaster-assets.test.ts:286-304` over trackfix (`import "../_trackfix"` and `trackfixRom` from it; the store over
  `buildAppRegistry()`, which then carries trackfix's roles):

```ts
test("duplicate: the clone boots from the source's patched ROM, not the base one", () => {
  // The clone boots from the source's savestate, captured running the PATCHED image (an asset role's construct-time
  // fold); booting it under the base image would run that state against bytes it was never captured with.
  const be = new MockBackend("/cfg");
  const store = new SystemsStore(be, () => {}, buildAppRegistry());
  be.seed("/roms/dup.rpfix", trackfixRom("TRAKFIX1"));
  const id = store.addSystem("/roms/dup.rpfix")!;
  store.setRoleConfig(id, "trackfix-assets", { overrides: [{ type: "patch", slot: 2, name: "ZAP" }] });
  const src = store.reloadSystem(id)!;
  const patched = be.lastBoot()!.romBytes!;
  expect(patched[7]).toBe(3);
  const dup = store.duplicateSystem(src);
  expect(dup).toBeTruthy();
  const call = be.lastBoot()!;
  expect(call.state != null).toBeTruthy();
  expect(call.romBytes != null).toBeTruthy();
  expect(Array.from(call.rom!.bytes)).toEqual(Array.from(patched));
});
```

  Read the file's existing setup first; if it builds its store another way, follow it, keeping the assertions.
- [ ] **asset-live-slot** (its `livefix` is already an asset-only tracker ui on the fixture console, `:48-101`: a
  `trackers: [{ id, asset }]` with no `song`), three cases after `:167`, each over `livefix()` (`:125-139`), which
  the cases extend to hand back its `MockBackend` too:
  - "an asset-only tracker builds its asset submenu and no Songs": `inst-livefix`'s children hold `livefix-tones` and
    no `livefix-songs` (`menuDefs.ts:1088`). Moved from `test/menu/bliptoaster.test.ts:63`.
  - "a row's Export... closes the menu, its Select does not": on a non-live row, the `Export...` verb's `keepOpen` is
    `undefined` and `Select`'s is `true`. Moved from `bliptoaster.test.ts:364`.
  - "a rebuild reads the asset ROM once, from the menu's cache": `livefix()` gains a path parameter (`livefix(path =
    "/roms/live.rpfix")`, `:125-139`), and this case seeds `/roms/live-cache.rpfix`, a path no earlier case of the
    file (one process) has warmed. Patch `be.readFile` to count reads of that path (calling the original for every
    path) BEFORE the first build; the first build reads it at least once (the positive control: the asset cache,
    `menuDefs.ts:553-562`, and the title's `cartRomName` cache, `:1410-1417`, each read it once); reset the count;
    two more builds read it 0 times. Moved from `bliptoaster.test.ts:390-408`, with the control it lacked. The cache's
    eviction after a bake stays held by `rom-patch.test.ts:205-208`.
- [ ] **ui-host-staging** (new, `test/menu/ui-host-staging.test.ts`): the UI host's staging seam, which only
  BlipToaster's cycler cases and its recorded `sys0`/`cart0` staging held (`ui/host/uiHost.ts:149`, `:160`,
  `drivenCart`). A test-local ui contribution `stagefix` (an `instance.footer` builder, committed as
  `recorded-cases.ts:39-41` commits trackfix's) gives each system one action that stages `[0xf0, 0x7d, 0x02, 0xf7]` at
  `host.systems.nodeIdOf(sys.id)` and, when `host.systems.drivenCart()` names this system, at its `nodeId` too (the rule
  BlipToaster's rows follow; the rule is a pack's, the seam it runs through is the shell's). Over
  `composeAppStores({ backend: new MockBackend("/cfg") })`, building the menu with `buildInstanceMenu` and running the
  row's `onSelect` directly (no model, so the seam is held on its own):
  1. "one NES stages at its own node and at the cart node it drives": one `nesRom()` system: `be.stageNodeMidiCalls`'
     node ids are `[`sys-${id}`, `cart-${id}`]` and `drivenCart()` is `{ id, nodeId: `cart-${id}` }`.
  2. "with two NES systems the second stages at its own node only, and the first still drives the cart": the second
     system's row stages at `sys-<second>` alone, and `drivenCart()` names the first (`n8-sd-ops.test.ts:108-119`
     holds `drivenCart`'s rule; this holds what the host does with it).
  3. "a system that opts out of the cart stages at its own node only": `setRoleConfig(id, "mesen", { driveRealCart:
     false })` on the one NES, then its row stages at `sys-<id>` alone.
  Read `test/menu/bliptoaster.test.ts:128-140, :341-348, :367-388` first and carry every assertion they make about node
  ids into these cases.
- [ ] **The lane budget** (`parameterMap.test.ts`): a case "the lane budget is 160 per system, and a table at exactly
  the budget keeps every lane": `expect(CC_SLOTS_PER_SYSTEM).toBe(160)` under the comment "a pack sizes its lane
  table against this (BlipToaster's VRC7 build is about 130); a change is a decision its packs hear about"; and a
  `SPECS.full` build added to the test-local `paramfix` table, exactly `CC_SLOTS_PER_SYSTEM` lanes (one CC across
  enough voices, or several CCs, whatever reaches 160 with `expandRomSpec`): `projectParameterMap([pf("full")],
  MidiRouting.SendToAll, registry)` has 160 entries with slots `0..159`, and `:79`'s overflow loop now walks it too
  (it picks up every `SPECS` key). Old `parameterMap-bliptoaster.test.ts:157` exercised the boundary through VRC7,
  MMC5 and N163.
- [ ] **Verify** (exit 0): `pnpm test systems/role-derive`, `pnpm test systems/store-resources`,
  `pnpm test menu/asset-live-slot`, `pnpm test menu/ui-host-staging`, `pnpm test midi`, `pnpm test systems`,
  `pnpm test menu`, `pnpm typecheck`, `pnpm test source-literals/cart-tests` (no file rides a cart).
- [ ] **Commit:** `test: the shell holds what only BlipToaster's pure tests held: the derive, the duplicate, the asset
  cache, an asset-only tracker, the staging seam, Export closing, the lane budget`

### Task 5b: a pack's settings row in the UI tier, on trackfix

**Files:**
- Modify `packages/native/test/packs/console-fixture/tracker/ts/ui/index.ts` (and `assets.ts` if the reset needs a
  helper), `packages/native/test/packs/console-fixture/README.md` if it lists trackfix's rows,
  `packages/retroplug/test-ui/trackfix-settings.test.ts` (new, with its row in `run-ui-tests.mjs`'s PACK_TESTS and
  MUST_LOAD), `packages/retroplug/test/menu/trackfix.test.ts`,
  `packages/retroplug/test/menu/recorded-matrix.json` (the trackfix records).

The renderer inserting a pack's row into the open menu after a value changes, and a pack's `cycler` writing role
config, were held only by `test-ui/bliptoaster-settings.test.ts:45-83` (`settings-cyclers` and `audio-routing-pins`
step user and project config; submenu expansion, `test-ui/menu.test.ts:79, :98`, is the only other live insertion).
That is the area of AGENTS.md's `insertChildBefore` gotcha, so it is held on trackfix.

- [ ] **Read** `packages/bliptoaster/ts/ui/index.ts:110-158` (`settingsRows`, `settingsBuild`, `extras: { build }`)
  and trackfix's `ui/index.ts` and `assets.ts` (`liveWave`, the Waves spec's `selectedSlot` / `selectSlot`).
- [ ] **The rows**: `TRACKFIX_TRACKER_UI` gains `extras: { build }`, building at the top of the Trackfix submenu:
  - `cycler("trackfix-set-wave", "Live Wave", ["SINE", "SAW"], live, (n) => pin(n))`, where `live` is the wave the
    `trackfix-assets` config's `settings.wave` names (default 0) and `pin` writes it with the role-config edit the
    Waves picker's `selectSlot` uses (no reload);
  - while wave 1 is pinned (the role's schema stores `settings: { wave: 1 }` and drops wave 0, `assets.ts:110-119`, so
    "pinned" means "SAW"): `separator("trackfix-set-sep")` and `action("trackfix-set-reset", "Reset Live Wave",
    ...)`, which writes `{ settings: { wave: 0 } }` (the schema drops it) and then `host.systems.reload(sys.id)`, so
    the menu closes on it;
  - then `separator("trackfix-settings-sep")` before the existing rows.
  A ROM that is not a trackfix image builds none. The header comment says what the rows exist to reach.
- [ ] **The UI case** (`test-ui/trackfix-settings.test.ts`, its own file so it depends on no other case), "a pack's
  settings cycler writes its role and steps both ways, and its Reset row appears and leaves in the open menu": open
  Trackfix: `Live Wave: SINE` and no
  `Reset Live Wave`; Right: `Live Wave: SAW` and, with no reopen, `Reset Live Wave` on screen; Left: `Live Wave:
  SINE` and Reset gone from the open menu (a row removed live, the other half of the `insertChildBefore` area, which
  the old BlipToaster case never held); Right again: Reset back; Enter on Reset: the grid (`tile-0`); reopen: `Live
  Wave: SINE` and no Reset. Modelled on `bliptoaster-settings.test.ts:45-83`.
- [ ] **The pure menu test** (`test/menu/trackfix.test.ts`) gains the rows: present on a trackfix ROM, the cycler's
  labels, Reset present exactly while wave 1 is pinned, and Reset's `keepOpen` falsy.
- [ ] **Re-record** the trackfix records the new rows move: `RP_MENU_MATRIX_UPDATE=trackfix,trackfix-songs,
  trackfix-pinned,two-trackfix pnpm test menu/recorded-trees` (check the case names in `recorded-cases.ts`'s
  `CASES` first), then run again without it. The diff is those records gaining the rows, and the cycler's two recorded
  steps (one storing `settings.wave: 1`, the next dropping `settings`); anything else moving is reported, not
  committed.
- [ ] **Verify** (exit 0): `cmake --build build --target retroplug-trackfix-pack retroplug-trackfix-pack-archive
  -j"$(nproc)"`; `pnpm test fixtures-console`; `pnpm test menu`; `pnpm test:ui trackfix-settings`; `pnpm test:ui:packs
  trackfix-settings`; `pnpm test:ui menu-action-cycler` (its row positions on trackfix); `pnpm test:ui`;
  `pnpm test:cli-ts` (section 9c's trackfix menu); `pnpm test:native:packs` (the pack mode stages trackfix's pack);
  `pnpm typecheck`.
- [ ] **Commit:** `test: trackfix gains a settings cycler and a Reset row, so the UI tier holds a pack row inserted
  live`
- [ ] **Then (controller), push P1** and wait for `build.yml` green on every platform.

### Task 6: BlipToaster's pack test folder, its cart rule and its CLI leg

**Files:**
- Create `packages/bliptoaster/test/cli/{fixtures.ts,rig.ts,menuRig.ts,rom-rules.test.ts,romDetect.test.ts,
  rom.test.ts,parameters.test.ts}`, `resources/roms/LICENSE-bliptoaster` (a copy of
  `packages/mesen/test/roms/LICENSE-bliptoaster`), `packages/bliptoaster/.gitignore`.
- Modify `packages/bliptoaster/pack.json`, `packages/bliptoaster/ts/app.ts`, `tools/run-cli-ts-tests.sh`.
- Delete `packages/bliptoaster/ts/test/{romDetect,rom,parameters}.test.ts`.

- [ ] **The cart rule** (`pack.json`, after `provides`):

```json
  "romRules": [{ "extensions": [".nes"], "bytes": [{ "at": 16, "hex": "626c6970746f6173746572" }] }],
```

- [ ] **The half's named exports** (`ts/app.ts`, after the default export), so the tests reach the cart's own code
  through `pack:bliptoaster/app`:

```ts
// The cart's own code, as named exports of this half: its CLI tests (test/cli) import only the SDK and the pack's
// halves, never a path into ts/, so what they hold is what the pack ships.
export { BlipToasterRom } from "./rom/rom";
export {
  BLIPTOASTER_CHIP_SCAN_LEN, BLIPTOASTER_MARKER, blipToasterChip, blipToasterInfo, inesMapper, isBlipToasterRomHeader,
  needsChipLabelScan,
} from "./romDetect";
export { BLIPTOASTER_SPECS, blipToasterParameters } from "./parameters";
export { BLIPTOASTER_ROLE } from "./bliptoasterRole";
export { BLIPTOASTER_ASSETS_ROLE, applyConfigToRom, readOverrides, readSettings } from "./bliptoasterAssetsRole";
export { BLIPTOASTER_KIT_FORMAT_ID } from "./kitFormat";
export { bankToModel, isBankPopulated } from "@retroplug/tracker/nes/kitBank";
export { decodeThemeFromRom, parseRit, serializeRit } from "@retroplug/tracker/nes/theme";
```

  Add whatever else a moved test imports (grep each old file's imports; no moved test reads a settings constant:
  `rom.test.ts`'s `SETTINGS_OFFSET` is its own); remove nothing a half's default export needs.
- [ ] **The ignores**: `packages/bliptoaster/.gitignore` holds what `retroplug-cli test` writes beside a test folder
  (`cli/sdkAssets.ts:27-31`, `sdkDirFor`), as `packages/mesen/.gitignore` does:

```
# what retroplug-cli writes beside a test folder that imports its SDK (the declarations, for an editor)
test/sdk/
test/.rp-test-build/
```

  Check with `git check-ignore packages/bliptoaster/test/sdk/x packages/bliptoaster/test/.rp-test-build/x` (both
  print).
- [ ] **The helpers** (flat, `./name.js` imports, as Mesen's AGENTS.md requires):
  - `fixtures.ts`: `packages/bliptoaster/ts/fixtures.ts`'s builders copied unchanged, under a header rewritten to say
    they moved from `ts/` with the pack's tests, are flat beside them, and stay import-free; plus at the end:

```ts
/** A NES image a real core loads and idles on: one 16 KB PRG bank, NROM, `JMP $C000` at the reset vector. For a case
 *  that needs a second NES beside the cart, which a header-only stub (no PRG count) is not. */
export function loadableNesRom(): Uint8Array {
  const b = new Uint8Array(0x10 + 0x4000);
  b.set([0x4e, 0x45, 0x53, 0x1a, 0x01, 0x00, 0x00, 0x00], 0);
  b.set([0x4c, 0x00, 0xc0], 0x10);
  b.set([0x00, 0xc0], 0x10 + 0x3ffc);
  return b;
}
```

  - `rig.ts`:

```ts
// What BlipToaster's CLI tests share: the ROMs a run is given (`retroplug-cli test test/cli -- --roms <dir>`:
// RetroPlug's resources/roms in its tree, the ROM build's output in the cart's repo), the CLI itself as a child for the
// bliptoaster-rom tool, the image a booted system runs, and the pack's halves by name. Not a *.test.ts, so the harness
// strips it beside the tests and runs none of it.
import { hostArgs, MemoryRegion, type Session } from "retroplug-cli";

interface ByteStream {
  getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> };
}
declare const tjs: {
  exePath: string;
  env: Record<string, string | undefined>;
  spawn(args: string[], opts: { stdout: "pipe"; stderr: "pipe" }): {
    stdout: ByteStream | null;
    stderr: ByteStream | null;
    wait(): Promise<{ exit_status: number; term_signal: string | null }>;
  };
};

/** The folder `--roms` names. A run without one is a mistake, not a skip. */
export function romDir(): string {
  const args = hostArgs();
  const at = args.indexOf("--roms");
  if (at < 0 || at + 1 >= args.length) throw new Error("name the ROMs: retroplug-cli test test/cli -- --roms <dir>");
  return args[at + 1];
}

/** A ROM of the run's folder, by file name (`bliptoaster.nes`, `bliptoaster-vrc7.nes`, ...). */
export function romBytes(s: Session, name: string): Uint8Array {
  const bytes = s.backend.readFile(`${romDir()}/${name}`);
  if (!bytes) throw new Error(`no ${name} in ${romDir()}`);
  return bytes;
}

/** `bytes` written as `name` in this file's config folder (a fresh one per test file), to boot or edit there. */
export function stage(s: Session, name: string, bytes: Uint8Array): string {
  const path = `${s.backend.configDir()}/${name}`;
  if (!s.backend.writeFile(path, bytes)) throw new Error(`cannot write ${path}`);
  return path;
}

async function text(stream: ByteStream | null): Promise<string> {
  // as packages/retroplug/test/script/bundle-ui-split.test.ts:33-51 reads a child's pipe
}

/** `retroplug-cli bliptoaster-rom <args>` as a child of this test: the same binary, its pack path inherited. A throw in
 *  the tool is exit 1 with its message on stderr. */
export async function tool(args: string[]): Promise<{ status: number; out: string; err: string }> {
  const child = tjs.spawn([tjs.exePath, "bliptoaster-rom", ...args], { stdout: "pipe", stderr: "pipe" });
  const [out, err, st] = await Promise.all([text(child.stdout), text(child.stderr), child.wait()]);
  return { status: st.term_signal ? -1 : st.exit_status, out, err };
}

/** The image system `id` is running: `file`'s 16-byte header, then the PRG and the CHR-ROM read back from the core. A
 *  role's construct-time fold shows here after `reset(id)`, which boots what construct hands the core. */
export function bootedImage(s: Session, id: number, file: Uint8Array): Uint8Array {
  s.audio.renderAudio(20);
  const prg = s.backend.readMemory(id, MemoryRegion.Rom);
  const chr = s.backend.readMemory(id, MemoryRegion.Vram);
  if (!prg || !chr) throw new Error(`system ${id} has no PRG or CHR to read`);
  const out = new Uint8Array(16 + prg.length + chr.length);
  out.set(file.subarray(0, 16), 0);
  out.set(prg, 16);
  out.set(chr, 16 + prg.length);
  return out;
}

/** The pack's halves, by name (the CLI's pack loader serves them). */
export const app = (): Promise<any> => import("pack:bliptoaster/app");
export const cliHalf = (): Promise<any> => import("pack:bliptoaster/cli");

/** A file of the pack's folder (the run's working directory), as JSON. */
export function packFile(s: Session, path: string): any {
  const bytes = s.backend.readFile(path);
  if (!bytes) throw new Error(`no ${path} in the pack's folder (run from it)`);
  return JSON.parse(new TextDecoder().decode(bytes));
}
```

  - `menuRig.ts`: `findNode(items, id)`, `childrenOf(items, id)`, `actionsOf(items, id)` over the model's nodes, the
    shapes of `test/menu/bliptoaster.test.ts:32-41`; `rolesOf(s, id, kind)` (a system's role config from `view()`); and
    `flat(nodes)`, exactly `recorded-cases.ts:500-508`'s over `MenuNode` (id, kind, label, `disabled` only when true,
    children), key order kept.
- [ ] **`rom-rules.test.ts`** (new):

```ts
// The cart rule pack.json publishes (RetroPlug's docs/downloadable-packs-part5-design.md section 1) agrees with this
// pack's detector (ts/romDetect.ts, served as pack:bliptoaster/app): a ROM the index offers BlipToaster for is one the
// pack claims once installed. The rule reads the marker at 0x10, where every build's SIG block sits (it is first in
// PRG); the detector scans the first 0x150 bytes, so a marker elsewhere is the one case the two read differently.
import { test, expect, bootSession, parseRomRules, romRulesProblems, matchRules, memoryReader } from "retroplug-cli";
import { app, packFile, romBytes } from "./rig.js";
import { blipToasterRom, blipToasterMultiKitRom, loadableNesRom } from "./fixtures.js";

const s = bootSession();
const pack = packFile(s, "pack.json");
const rules = parseRomRules(pack.romRules, pack.provides.platforms);
const hex = (text: string): string => [...text].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");

async function agree(bytes: Uint8Array, name: string, claimed: boolean) {
  const { isBlipToasterRomHeader } = await app();
  expect(isBlipToasterRomHeader(bytes.subarray(0, 0x150))).toBe(claimed);
  expect(await matchRules(rules, name, memoryReader(bytes))).toEqual(claimed ? [0] : []);
}

test("pack.json's cart rule is well formed, and names the marker the detector reads", async () => {
  const { BLIPTOASTER_MARKER } = await app();
  expect(romRulesProblems(pack.romRules, pack.provides.platforms)).toEqual([]);
  expect(rules.length).toBe(1);
  expect(rules[0].platform).toBe(undefined); // a cart rule
  expect(rules[0].extensions).toEqual([".nes"]);
  expect(rules[0].bytes).toEqual([{ at: 16, hex: hex(BLIPTOASTER_MARKER) }]);
  expect(pack.requires.platforms).toEqual(["nes"]);
});

for (const name of ["bliptoaster.nes", "bliptoaster-vrc6.nes", "bliptoaster-vrc7.nes", "bliptoaster-s5b.nes",
  "bliptoaster-n163.nes", "bliptoaster-mmc5.nes"]) {
  test(`the rule and the detector agree on ${name}`, async () => {
    await agree(romBytes(s, name), name, true);
  });
}

test("the rule and the detector agree on the synthetic images, a plain NES and the superseded markers", async () => {
  await agree(blipToasterRom(), "synth.nes", true);
  await agree(blipToasterMultiKitRom(), "banked.nes", true);
  await agree(loadableNesRom(), "plain.nes", false);
  for (const old of ["evermidi-n8", "EVERMIDI"]) {
    const b = loadableNesRom();
    for (let i = 0; i < old.length; i++) b[0x10 + i] = old.charCodeAt(i);
    await agree(b, "old.nes", false);
  }
});

test("a marker away from 0x10 is the detector's alone, and another extension the rule's refusal", async () => {
  const { isBlipToasterRomHeader } = await app();
  const moved = new Uint8Array(0x4010);
  moved.set([0x4e, 0x45, 0x53, 0x1a], 0);
  for (const [i, c] of [..."bliptoaster"].entries()) moved[0x40 + i] = c.charCodeAt(0);
  expect(isBlipToasterRomHeader(moved.subarray(0, 0x150))).toBe(true);
  expect(await matchRules(rules, "moved.nes", memoryReader(moved))).toEqual([]);
  expect(await matchRules(rules, "synth.bin", memoryReader(blipToasterRom()))).toEqual([]);
});

test("the pack declares no node type and no protocol half", () => {
  // Its marker and asset roles place no node (RetroPlug's registry-carts held the same of its registered kinds).
  expect(pack.provides.nodeTypes).toEqual([]);
  expect(packFile(s, "package.json").retroplug.protocol).toBe(undefined);
});
```

- [ ] **The moved package tests** (`romDetect`, `rom`, `parameters`): each case keeps its name and body. The
  imports become one top-level `const { ... } = await app();` after the `retroplug-cli` import (a top-level await
  runs under `retroplug-cli test`, and `romDetect.test.ts`'s top-level `sigHeader` helper needs
  `BLIPTOASTER_MARKER` before any case), `../fixtures` becomes `./fixtures.js`, `@retroplug/tracker/nes/theme` comes
  from `app()` too, and `@retroplug/testing` becomes `retroplug-cli`. `parameters.test.ts`' `import type {
  RomParameter } from "@retroplug/core/romParameters"` goes (the SDK-only rule holds for type imports too): its
  record is typed with a local `type Lane = { channel: number; cc: number; name: string; shortName: string }`. Use
  the same top-level form in every new file of Tasks 7 to 9. `romDetect.test.ts` gains the case "the chip comes off
  the iNES mapper, with 69 resolving to the base build" (`parameterMap-bliptoaster.test.ts:124-134`, with its
  `inesHeader` helper). Then `git rm packages/bliptoaster/ts/test/*.test.ts`. `ts/fixtures.ts` stays until Task 10
  (`test/systems/cartFixtures.ts` re-exports it).
- [ ] **Section 9d** of `tools/run-cli-ts-tests.sh`, after 9c:

```bash
# 9d. BlipToaster's own tests (packages/bliptoaster/test/cli), SDK-only, run as its repo will run them: from the pack's
#     folder (a case reads pack.json and its records there, relative to the working directory: --out copies no JSON,
#     so a run from elsewhere fails, as packFile's error says), on Mesen (beside the CLI, or installed in the pack
#     mode) and the in-tree BlipToaster pack on the path, with RetroPlug's committed ROMs. The tool's cases spawn this
#     CLI, which inherits the path.
BTD="$REPO/packages/bliptoaster"
(cd "$BTD" && RETROPLUG_PACK_PATH="$(packpath "$(cart_path bliptoaster)")" \
	"$CLI" test test/cli --out "$TMP/build-bliptoaster" --fail-on-skip -- --roms "$REPO/resources/roms") \
	>"$TMP/bliptoaster.out" 2>&1
check "bliptoaster: the pack's own tests pass" 0 $?
contains "bliptoaster: ...every file ran" "$TMP/bliptoaster.out" "test file(s) ok"
absent "bliptoaster: ...and none was skipped" "$TMP/bliptoaster.out" "SKIP"
```

  (Read how `retroplug-cli test` prints a skip and match that word; `--fail-on-skip` fails the run on one anyway.) The
  script's header (`:17-23`) says a cart's own tests run from its folder.
- [ ] **The licence:** `cp packages/mesen/test/roms/LICENSE-bliptoaster resources/roms/LICENSE-bliptoaster`, and stage
  it by name.
- [ ] **Verify** (exit 0 each): `cmake --build build --target retroplug-bliptoaster-pack
  retroplug-bliptoaster-pack-archive -j"$(nproc)"` (the halves tool accepts the rule); the leg by hand (Global
  rules); `pnpm test:cli-ts`; `pnpm test:cli-ts:packs`; `pnpm test` (the pure tier no longer runs a `bliptoaster/*`
  slug); `pnpm test source-literals`; `pnpm typecheck`; `pnpm check:boundaries`.
- [ ] **Commit:** `bliptoaster: its tests move SDK-only into test/cli, its pack gains the cart rule`

### Task 7: BlipToaster's roles, parameters and boots, SDK-only

**Files:** create `packages/bliptoaster/test/cli/{roles.test.ts,rom-boot.test.ts}`; modify
`test/cli/parameters.test.ts`.

The porting rules, here and in Tasks 8 and 9:
- `@retroplug/testing` becomes `retroplug-cli`; `@retroplug/bliptoaster/*` and `@retroplug/risa/rom` become
  `await app()` or `await cliHalf()`; `../systems/cartFixtures` and `@retroplug/bliptoaster/testFixtures` become
  `./fixtures.js`.
- `createRealBackend()` / `createAudioDriver()` / `bootSession()` from the shell become one `bootSession()` per file;
  `directGraph()` becomes `new DirectGraph(s.backend, s.project.graph)`; `reloadSystem(id)` becomes `reset(id)` (it
  boots what construct hands the core, the asset fold included); `__REPO_RESOURCES_DIR__/roms/x` becomes `romBytes(s,
  "x")` staged with `stage()`; `/tmp/...` becomes `${s.backend.configDir()}/...`.
- MockBackend's `lastBoot()!.romBytes` / `.rom!.bytes` becomes `const now = s.project.systems.reset(id)!` and
  `bootedImage(s, now, file)`: `reset` answers the rebuilt system's NEW id (`cli/sdk-types.d.ts:486-491`), and the old
  one reads nothing. "No romBytes" (the base image) becomes `bootedImage` equal to the file. A construct-time
  `setRoleConfig` also rebuilds under a new id (`:453-463`): read it from `s.project.systems.systems()`.
- Every system a case builds is removed once read (`s.project.systems.removeSystem(id)`).
- A case that cannot be expressed exactly is ported to its nearest SDK form and named in the report with why.

- [ ] **`roles.test.ts`** (header: the cart's half of what RetroPlug's `rolesForRom`, `store-role-union` and
  `registry` tests hold on test-local roles; the ROMs are the run's):
  1. "the BlipToaster cart boots on the NES with BlipToaster's roles, after Mesen's and the N8's":
     `cart-roles.test.ts:27-34` on `bliptoaster.nes`, plus the kinds in order `["mesen", "nes-n8-midi", "bliptoaster",
     "bliptoaster-assets"]` (`registry-carts.test.ts:54-56`).
  2. "a ROM's bliptoaster role carries the build its SIG tag, its label or its mapper names": the old
     `rolesForRom.test.ts:28-52` assertions on staged synthetic images (`blipToasterRom()` with mapper 69 and the label
     `S5B` gives `s5b`, mapper 85 `vrc7`, 24 `vrc6`, unchanged `2a03`; a `loadableNesRom()` gets no `bliptoaster`
     role), through `addSystem`; then, as additions, the six real ROMs give `2a03`, `vrc6`, `vrc7`, `s5b`, `n163`,
     `mmc5`, and the real `-s5b` ROM with its SIG chip tag (marker + 14, 4 bytes) set to `ff` still gives `s5b`
     through its label (probed on 2026-12-10: it does).
  3. to 6. `store-role-union-carts.test.ts:109`, `:121`, `:134`, `:163`, by name, ported verbatim: each through
     `s.project.systems.adopt({ core: "mesen", romPath, roles })` on a STAGED SYNTHETIC image, then `view()`.
     `blipToasterWithMapper` (`:91-97`), `withSigChip` and `withLabel` (`:137-147`) are copied into the file. A real
     ROM cannot stand in: its SIG tag outranks its mapper (probed: real `bliptoaster.nes` with mapper 85 derives
     `2a03`). `:134` keeps all five assertions (`withSigChip(69, "S5B")` and `(69, "2A03")`, `withLabel(69, "S5B")`
     and `(69, "2A03")`, and neither giving `2a03`), each on its own staged path.
- [ ] **`parameters.test.ts`** gains `parameterMap-bliptoaster.test.ts:39`, `:54`, `:61`, `:74`, `:86`, `:102` and
  `:107` by name, with `expandRomSpec(BLIPTOASTER_SPECS[chip])` written `blipToasterParameters({ chip })` (the role's
  own expansion; `parameters.ts:202`), `:107`'s budget the literal 160 under the comment "RetroPlug's
  CC_SLOTS_PER_SYSTEM (src/parameterMap.ts), a host constant the SDK does not export; RetroPlug's own parameterMap test
  pins it" over the six builds only (`MGB_PARAMETERS` is RetroPlug's, and the SDK cannot reach it); and two new cases:
  - "the DMC and FM lanes sit past the fourth voice, where only SendToAll reaches": every `vrc7` lane named `DMC *` or
    `FM *` has `channel >= 4`, and some `Pulse 1 *` lane has `channel === 0` (the cart's half of `:136`).
  - "the bliptoaster role serves a lane table for every build, and declares no node": `BLIPTOASTER_ROLE.parameters!({
    chip })` is non-empty for each chip, and equals `blipToasterParameters({ chip })` (the cart's half of
    `placed-roles-bliptoaster.test.ts:11`).
- [ ] **`rom-boot.test.ts`**: `test-native/bliptoaster-rom.test.ts`'s five cases (`:38`, `:52`, `:83`, `:126`, `:172`)
  by the rules above, on `bliptoaster.nes` from `--roms`; the first renamed "the ROM the run is given is detected, and
  its role set is attached" (its comment: RetroPlug runs it on the committed ROM, the cart's repo on its build). The
  `.rkit` override case writes its bank into the config folder and boots it with `reset`.
- [ ] **Verify** (exit 0): the leg by hand, both `roles`, `parameters` and `rom-boot` green; `pnpm test:cli-ts` and
  `pnpm test:cli-ts:packs`.
- [ ] **Commit:** `bliptoaster: its roles, parameter lanes and boots are SDK-only tests`

### Task 8: BlipToaster's assets and tool, SDK-only

**Files:** create `packages/bliptoaster/test/cli/{assets.test.ts,tool.test.ts,recorded-help.json}`.

- [ ] **`assets.test.ts`**: `test/systems/bliptoaster-assets.test.ts`'s 16 cases by name. The store is the session's;
  `newStore()` becomes `bootSession()` and a staged ROM per case (a distinct name each); `store.setRoleConfig` +
  `store.reloadSystem` become `s.project.systems.setRoleConfig` + `reset`; `constructedSettings(be)` becomes `(await
  app()).BlipToasterRom.fromBytes(bootedImage(s, id, file)).settings()`; "no romBytes" becomes "the booted image equals
  the file". The Duplicate case (`:286`) uses `s.project.systems.duplicateSystem(src)` and compares the clone's
  `bootedImage` with the source's. `decodeThemeFromRom` comes from `app()`. Linked `.rkit` / `.chr` files are written
  to the config folder.
- [ ] **`tool.test.ts`**: `test-native/bliptoaster-rom-cli.test.ts`'s 10 cases by name. `blipToasterRomTool.run(
  cliHost(s), args)` becomes `await tool(args)` and an expected exit 0; `expect(() => run(...)).toThrow()` becomes an
  exit of 1 (and the stderr holds the old error's words where the old case named them). `writeSine` uses `encodeWav`
  from `retroplug-cli`. The boots (`graph.add(...)`) use `new DirectGraph(s.backend, s.project.graph)` as the old file's
  `graph` did. The `requireRom` / `skip` lines go: the ROM is the run's, never absent. Three more cases:
  - "bliptoaster-rom is a command once the pack loads, and --help lists its recorded row": spawn `[tjs.exePath,
    "--help"]` (add a `cli(args)` beside `tool` in `rig.ts` if cleaner) and find the exact row recorded in
    `recorded-help.json`'s `indexRow`.
  - "the tool's summary and help are the recorded ones": `(await cliHalf()).blipToasterRomTool`'s `summary` and `help`
    equal `recorded-help.json`'s.
  - "the real ROM's baked tables read in full" already exists (`:124`); add `info`'s two lines `themes: 16` and
    `kits: 16 populated / 16 banks` to it, from `run-cli-ts-tests.sh:1074-1078`.
  - The four compiling cases (`:46`, `:61`, `:96`, `:313`) open with a guard that they compile through BlipToaster's
    own format alone: `tjs.env.RETROPLUG_PACK_PATH` (split on `:` and `;`) names no folder whose last two segments
    are `risa/<version>`, so a run that put risa's pack on the path fails rather than proving the wrong format.
  `recorded-help.json` is `{ "summary", "help", "indexRow" }` copied from `packages/retroplug/test/cli/
  recorded-help-carts.json` (`tools[2]`, `indexRows`' BlipToaster row) by a Node one-liner, never retyped.
- [ ] **Verify** (exit 0): the leg by hand (`assets`, `tool` green; the four compiling cases run with no risa pack on
  the path); `pnpm test:cli-ts`; `pnpm test:cli-ts:packs`.
- [ ] **Commit:** `bliptoaster: its asset overrides and its CLI tool are SDK-only tests`

### Task 9: BlipToaster's menus on the menu model

**Files:** create `packages/bliptoaster/test/cli/{menu.test.ts,menu-files.test.ts,menu-recorded.test.ts,
recorded-menu.json}` and `.superpowers/part6/b1-compare-menu.mjs` (scratch, not committed).

- [ ] **The rules** (beside Task 7's): one `bootSession()` and one `await menuModel(s)` per file; a case stages its own
  ROM under its own name (the menu's asset cache is keyed by path); `buildInstanceMenu({...}).items` becomes
  `menu.instance(id).items`; `row.onCycle!(d)` becomes `await menu.cycle(id, rowId, d)`; `row.onSelect!()` and
  `verb.onSelect()` become `await menu.select(id, rowOrVerbId)`; `row.prompt!.onConfirm(v)` becomes `(await
  menu.confirm(id, rowId, v)).error`; `be.queueBrowse(p); fire(); await flush()` becomes `await menu.select(id, verbId,
  { browse: p })`; `be.stageNodeMidiCalls` and `be.fileBrowserCalls` become the result's `staged` and `dialogs`;
  `stores.project.systems.view()` becomes `s.project.systems.view()`; an id a run rebuilt is the result's `system`.
- [ ] **`menu.test.ts`**: `test/menu/bliptoaster.test.ts`'s 15 cases by name (the plain-NES half of `:49` on
  `loadableNesRom()`; `:390`'s read counter patches `s.backend.readFile`, which the model's wrapper sees at call time).
  Then:
  - "BlipToaster's bake carries the pinned SETTINGS too, and a settings pin alone un-greys the rows"
    (`rom-patch-bliptoaster.test.ts:39`): the pin through `setRoleConfig`; `reset` and `const effective =
    bootedImage(...)`; `confirm(id, "bliptoaster-patch-rom", "")` answers `error: null`; the ROM file now equals
    `effective` byte for byte; the rest as the old case.
  - "the Settings rows cycle both ways, Reset appears once a field is pinned and closes the menu, and Select moves the
    star and stays open" (`test-ui/bliptoaster-settings.test.ts`'s model half, on the run's `bliptoaster.nes`): the
    labels `Base MIDI Channel: 01` / `02` / `01`, `PPU Enabled: On` / `Off`, `Velocity Curve: Linear`; no `Theme:` or
    `Font:` row; Reset (`bliptoaster-set-reset`) absent, present once pinned, `keepOpen` false when selected, absent
    after; `[0] DFLT *`, then `select` of `[2] NEON`'s row (`Select`, its first verb) answers `keepOpen` true and moves
    the star.
- [ ] **`menu-files.test.ts`**: `asset-file-actions-carts.test.ts`'s 10 cases for the `bliptoaster` row of `CONSOLES`
  (`:58-61`), names without the prefix, the `Harness` (`:63-98`) rebuilt over the model (`fire(kind, slot, verb)` is a
  `select` of `bliptoaster-<kind>-<slot>-<verb>`, `overrides()` reads `view()`).
- [ ] **`menu-recorded.test.ts`** and its record:
  - three cases built as `recorded-trees-carts.test.ts:23-53`'s BlipToaster ones (`nes-two-bliptoaster`'s second NES
    is `loadableNesRom()`); each reads `menu.instance(view()[0].id).items`, finds `inst-bliptoaster`, records
    `flat([node])[0]`, then steps every cycler inside it a full cycle as `recorded-cases.ts:609-641` does, through
    `menu.cycle(.., 1)`: `stored` is the diff of `{ systems: { sys<i>: { roles: { "<j>": { kind, config } } } } }` from
    `view()` (same paths as the old snapshot's `systems` part), `staged` the result's, node ids as `nodeKey`
    (`recorded-cases.ts:534-539`) makes them.
  - `test("<case>: the inst-bliptoaster subtree is the recorded one")` and `test("<case>: every cycler in it reads and
    writes what was recorded")`, against `packFile(s, "test/cli/recorded-menu.json")`; and "the records are exactly the
    cases".
  - Re-record: when `tjs.env.RP_BT_MENU_UPDATE === "1"`, one case writes `{ "<case>": { "tree", "rows" } }` to
    `test/cli/recorded-menu.json` (`JSON.stringify(x, null, 1) + "\n"`, through `s.backend.writeFile`). Its header says
    the record is the subtree only (the shell's rows are RetroPlug's to record) and that all three old records'
    `dialogs` were `{}`.
  - Take the record: `(cd packages/bliptoaster && RP_BT_MENU_UPDATE=1 ../../build/bin/retroplug-cli --pack
    "$PWD/../../build/packs/bliptoaster/0.1.0" test test/cli menu-recorded --out ../../.superpowers/part6/bt-record
    -- --roms "$PWD/../../resources/roms")`.
  - **Hold it to the old records** with `.superpowers/part6/b1-compare-menu.mjs`:

```js
// The new inst-bliptoaster records against the subtrees of the old whole-tree records, key order aside.
import { readFileSync } from "node:fs";
const old = JSON.parse(readFileSync("packages/retroplug/test/menu/recorded-matrix-carts.json", "utf8"));
const now = JSON.parse(readFileSync("packages/bliptoaster/test/cli/recorded-menu.json", "utf8"));
const canon = (v) => Array.isArray(v) ? v.map(canon) : v && typeof v === "object"
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v;
const find = (items, id) => {
  for (const i of items) { if (i.id === id) return i; const c = i.children && find(i.children, id); if (c) return c; }
};
const ids = (n, out = new Set()) => { out.add(n.id); for (const c of n.children ?? []) ids(c, out); return out; };
let bad = 0;
for (const name of ["bliptoaster", "bliptoaster-pinned", "nes-two-bliptoaster"]) {
  const sub = find(old[name].tree, "inst-bliptoaster");
  const inSub = ids(sub);
  const rows = Object.fromEntries(Object.entries(old[name].rows).filter(([id]) => inSub.has(id)));
  const tree = JSON.stringify(canon(sub)) === JSON.stringify(canon(now[name]?.tree));
  const rowsSame = JSON.stringify(canon(rows)) === JSON.stringify(canon(now[name]?.rows));
  console.log(`${name}: tree ${tree ? "same" : "DIFFERENT"}, rows ${rowsSame ? "same" : "DIFFERENT"}`);
  if (!tree || !rowsSame) bad++;
}
process.exit(bad ? 1 : 0);
```

  `node .superpowers/part6/b1-compare-menu.mjs` exits 0 with all six "same". A difference is reported, not
  re-recorded around.
- [ ] **Verify** (exit 0): the comparison; the leg by hand without the flag; `pnpm test:cli-ts`;
  `pnpm test:cli-ts:packs`.
- [ ] **Commit:** `bliptoaster: its instance menus are SDK-only tests on the menu model, its subtrees recorded`

### Task 10: the old copies go, and the shared files lose only BlipToaster

**Files:**
- Delete `packages/retroplug/test/bliptoaster/rolesForRom.test.ts`, `test/graph/placed-roles-bliptoaster.test.ts`,
  `test/menu/bliptoaster.test.ts`, `test/menu/rom-patch-bliptoaster.test.ts`,
  `test/midi/parameterMap-bliptoaster.test.ts`, `test/systems/bliptoaster-assets.test.ts`,
  `test-native/bliptoaster-rom-cli.test.ts`, `test-native/bliptoaster-rom.test.ts`,
  `test-ui/bliptoaster-settings.test.ts`, `test-ui/menu-action-cycler-bliptoaster.test.ts`,
  `packages/bliptoaster/ts/fixtures.ts`.
- Modify `test/cli/cli-carts.test.ts`, `test/cli/recorded-help-carts.json`,
  `test/menu/asset-file-actions-carts.test.ts`, `test/menu/recorded-trees-carts.test.ts`,
  `test/menu/recorded-matrix-carts.json`, `test/system-settings/registry-carts.test.ts`,
  `test/systems/store-role-union-carts.test.ts`, `test/_cartPacks.ts`, `test/systems/cartFixtures.ts`,
  `test/kit/kit-formats-risa.test.ts:17`,
  `tools/fixtures/ts-harness-console/tests/cart-roles.test.ts`, `tools/run-cli-ts-tests.sh` (section 9),
  `scripts/cart-tests.json`, `scripts/lib/cartTests.mjs`, `test/source-literals/{cart-scan.mjs,cart-tests.test.ts,
  no-cart-literals.test.ts}`, `scripts/run-ui-tests.mjs:315-317`, the root `package.json` (four scripts),
  `packages/bliptoaster/package.json` (`./testFixtures`), and the comments naming a deleted file.

- [ ] **Before deleting**, for each file in the list: every case is in the mapping table, and its new home ran green in
  Tasks 5 to 9 (5b included). A case with no home stops the task and is reported.
- [ ] **The shared files**:
  - `cli-carts`: `CART_TOOLS` is `["risa-rom", "n8-sync"]`; `recorded-help-carts.json` loses `tools[2]` and the
    BlipToaster row of `indexRows` (a Node one-liner, `JSON.stringify(x, null, 2) + "\n"`, matching the file's own
    indentation: check the diff is those deletions alone). The header names its two carts. The index rows are padded
    to the longest tool name, which `analyze-capture` keeps at 15 with `bliptoaster-rom` gone: if a risa or n8 row's
    padding moves, report it.
  - `asset-file-actions-carts`: `CONSOLES` keeps risa; header and imports follow; the loop's names keep the `risa: `
    prefix.
  - `recorded-trees-carts`: the three cases leave `CART_CASES`, and `recorded-matrix-carts.json` loses their three keys
    (a Node one-liner writing `JSON.stringify(merged, null, 1) + "\n"`, as the file's recorder writes; the diff is those
    keys alone). The header names its cases.
  - `registry-carts`: `bliptoaster` and `bliptoaster-assets` leave the kinds list (`:42-43`) and `cartKinds` (`:74`);
    the BlipToaster line (`:54-56`) leaves the provider-order case; imports follow.
  - `store-role-union-carts`: the chip cases (`:87-176`, with any helper only they use) go; the header names smsggdj
    alone.
  - `_cartPacks.ts`: the BlipToaster imports (`:25-33`) and its three commits (`:70`, `:84`, `:93`) go; the header's
    order sentence names smsggdj and risa.
  - `cartFixtures.ts`: the BlipToaster block (`:11-19`) goes.
  - `kit-formats-risa.test.ts:17`: back to `toBe(2)`, its comment gone.
  - `cart-roles.test.ts`: the BlipToaster case goes; the header says smsggdj (BlipToaster's is its pack's own test now).
  - `run-cli-ts-tests.sh` section 9: `CARTS_PATH="$(cart_path smsggdj)"`, no `RP_NES_ROM`, the count `# 1 passed, 0
    skipped, 0 failed`, the check's label "a session boots smsggdj"; the `bliptoaster-rom info` lines and the pack
    mode's `--help` pair (`:1074-1087`) go (section 9d and section 8's `tsfix-hello` hold them); the section's header
    names smsggdj.
- [ ] **The lists**: `cart-tests.json` loses `carts.bliptoaster` whole. In the routing, `cartTests.mjs`'s `cartPackDir`
  throws when `packages/<id>/pack.json` is missing:

```js
export function cartPackDir(id, buildRoot) {
  const manifest = join(REPO, "packages", id, "pack.json");
  if (!existsSync(manifest)) {
    throw new Error(`cart-tests.json lists tests under carts.${id}, but packages/${id}/pack.json is gone: a cart ` +
      "that leaves the tree takes its entry with it");
  }
  return join(buildRoot, id, JSON.parse(readFileSync(manifest, "utf8")).version);
}
```

  `cart-scan.mjs` prints `orphans` beside `missing`: the ids of `data.carts` with no `packages/<id>/pack.json` under
  `root`; `cart-tests.test.ts` gains "every listed cart's package is in the tree" (`expect(orphans).toEqual([])`) and
  its `Scan` type the field. The scan's header says BlipToaster's tests left in 6b-1 for `packages/bliptoaster/test/cli`
  and that the scan still knows its names, so a shell test that starts riding the cart fails as unlisted; its rules and
  the probe case stay.
- [ ] **no-cart-literals**: `CART_LIST` is `Object.keys(CART_PACKS).sort()` (`:42`), with the comment "The cart
  packages still in this tree, whatever cart-tests.json lists: a cart whose tests left keeps its ids guarded until its
  package leaves"; the header (`:33-35`) says the same. `cartData` goes if nothing else reads it.
- [ ] **The runners and scripts**: `run-ui-tests.mjs:315-317` (the BlipToaster ROM copy and its comment) goes;
  `retroplug-bliptoaster-pack` leaves `test:native`, `test:native:packs`, `test:ui` and `test:ui:packs` in the root
  `package.json`.
- [ ] **The package**: `git rm packages/bliptoaster/ts/fixtures.ts`; its `./testFixtures` export goes from
  `packages/bliptoaster/package.json`.
- [ ] **Comments naming a deleted file** (each now names the case's home, from the mapping table):
  `test-ui/menu-action-cycler.test.ts:15-18`, `test/menu/asset-live-slot.test.ts:4-5`,
  `test/menu/rom-patch.test.ts:3-4`, `test/midi/parameterMap.test.ts:3-4`, `test/midi/role-parameters.test.ts:3`,
  `test/systems/role-derive.test.ts:7`, `test/systems/store-role-union.test.ts:18`, and spec/06 `:839`
  (`test/bliptoaster/romDetect`). Then this prints nothing:

```bash
git grep -n -e rom-patch-bliptoaster -e parameterMap-bliptoaster -e placed-roles-bliptoaster \
	-e 'bliptoaster-assets\.test' -e menu-action-cycler-bliptoaster -e 'bliptoaster-settings\.test' \
	-e bliptoaster-rom-cli -e 'bliptoaster-rom\.test' -e test/bliptoaster/ -e 'menu/bliptoaster\.test' \
	-e bliptoaster/ts/test -e bliptoaster/testFixtures -- ':!docs'
```
- [ ] **Verify** (exit 0 each): `pnpm test` (whole), `pnpm test source-literals`, `pnpm test:native`,
  `pnpm test:native:packs`, `pnpm test:ui`, `pnpm test:ui:packs`, `pnpm test:cli-ts`, `pnpm test:cli-ts:packs`,
  `pnpm typecheck`, `pnpm check:boundaries`, `pnpm check:docs`; and `RP_TEST_WITHOUT_PACK=mesen pnpm test:native`
  fails only cart-listed slugs and `nes-bench` (gate-a3a's check).
- [ ] **Commit:** `test: BlipToaster's old test copies go; its cases are its pack's SDK-only tests`

### Task 11: docs

**Files:** spec/06, spec/07, spec/09 (check), spec/14, `docs/downloadable-packs-part6-design.md`, the loading design
(if its road names 6b's halves).

- [ ] **spec/06**:
  - "The test tiers" (`:1486-1491`, "What still loads Mesen"): BlipToaster's tests are its pack's own,
    `packages/bliptoaster/test/cli`, SDK-only, run by `tools/run-cli-ts-tests.sh` section 9d in both modes from the
    pack's folder with `-- --roms resources/roms`; risa's and smsggdj's still run here.
  - The `test:cli-ts:packs` row (`:1594`): the installed packs are Mesen, `consolefix` and `trackfix` (it says
    BlipToaster today, stale since 6a-3b), and section 9d's leg.
  - The cart routing paragraph: `cartPackDir` refuses an entry whose package left.
- [ ] **spec/14** (`:217-236`): section 9's cart half is smsggdj's; 9c is the menu model on trackfix; 9d BlipToaster's
  own tests.
- [ ] **spec/09**: Task 4's bullet and row are there; nothing else.
- [ ] **spec/07**, Part 6's entry (`:203-209`): 6b-1 is built (the SDK's menu model, the DMC format in tracker,
  BlipToaster's tests SDK-only in its package, its cart rule); 6b-2 (the move, its CI and release, the public steps) is
  next. No new entry unless a task found one; a found one is triaged to its spec's known limits or a work entry, never
  a pasted question.
- [ ] **The design doc**, section 6, after the 6b-1 paragraph: "*Built (6b-1):* the menu model is the SDK's
  `menuModel(session)`, over a third host of the CLI's module set (`rp:menu`) that the SDK imports by name; tracker's
  `nes/dmcKitFormat` is a factory each NES cart registers under its own id (`risa`, `bliptoaster`), and the kit goldens
  compile through it; nine shell properties BlipToaster's tests alone had held (a direct `rolesForRom` derive and a
  field derived on load, a duplicate of a patched ROM, the menu's asset-ROM cache, an asset-only tracker's missing
  Songs, the UI host's staging seam, Export closing the menu, the lane budget, and a pack row inserted live in the
  rendered menu) are held on test-local roles and trackfix, which gained a settings cycler and a Reset row; the moved
  tests read a booted system's image back (PRG and CHR), so the bake's byte equality survived; `pack.json` has its
  cart rule, held to `romDetect.ts`." The status line at the top says 6b-1 is built.
- [ ] **Verify** (exit 0): `pnpm check:docs`.
- [ ] **Commit:** `docs: part 6b-1 is built: the SDK's menu model, the DMC format in tracker, BlipToaster's tests in
  its pack`

### Task 12: the gate (controller)

- [ ] Write `.superpowers/part6/gate-b1.sh` (below) and run it; every line of `gate-b1-local.txt` starts with `0`. A
  non-zero line is fixed in a task of its own before Task 13.

```bash
#!/usr/bin/env bash
# Gate B6-1's local verify set: each command's exit code into gate-b1-local.txt, logs beside it.
cd /workspaces/cuttlefish
out=.superpowers/part6/gate-b1-local.txt
logs=.superpowers/part6/gate-b1-logs
sdk=.superpowers/part6/sdk-gateb1
mkdir -p "$logs"
echo "Gate B6-1 local, $(date -u +%FT%TZ), RetroPlug $(git rev-parse --short HEAD)" > "$out"
run() {
	local name=$1; shift
	"$@" > "$logs/$name.log" 2>&1
	echo "$? $name: $*" >> "$out"
}
run build ./build.sh
run typecheck pnpm typecheck
run boundaries pnpm check:boundaries
run docs pnpm check:docs
run test pnpm test
run native pnpm test:native
run native-packs pnpm test:native:packs
run plugin pnpm test:plugin
run ui pnpm test:ui
run ui-packs pnpm test:ui:packs
run cli-ts pnpm test:cli-ts
run cli-ts-packs pnpm test:cli-ts:packs
run node pnpm test:node
run sdl-smoke pnpm sdl:smoke
fx="env RETROPLUG_RESOURCES_DIR=/workspaces/resources RP_FAIL_ON_SKIP=1"
run render-golden $fx RP_RENDER_GOLDEN_REQUIRE_TARGET=1 pnpm test:native render-baseline
run kit-golden env RP_KIT_GOLDEN_REQUIRE_TARGET=1 pnpm test:native kit-baseline
run kit-edges env RP_KIT_GOLDEN_REQUIRE_TARGET=1 pnpm test:native kit-compile
run kit-pure pnpm test kit
# risa's kit format is tracker's now: its cart files, fixtures present, in both modes.
run risa-fx $fx RP_KIT_GOLDEN_REQUIRE_TARGET=1 pnpm test:native risa
run risa-fx-packs $fx RP_KIT_GOLDEN_REQUIRE_TARGET=1 pnpm test:native:packs risa
# BlipToaster has no entry left, and no RetroPlug test file names it outside `mentions`.
run no-bt-entry node -e 'if (require("./packages/retroplug/scripts/cart-tests.json").carts.bliptoaster) process.exit(1)'
# Nothing but a cart test needs Mesen: run without it and hold the failures to cart-tests.json's lists.
for tier in native ui; do
	RP_TEST_WITHOUT_PACK=mesen pnpm test:$tier > "$logs/without-mesen-$tier.log" 2>&1
	node -e '
		const fs = require("fs");
		const [log, tier] = process.argv.slice(1);
		const m = fs.readFileSync(log, "utf8").match(/FAILED: (.*)$/m);
		const failed = m ? m[1].split(", ").map((s) => s.trim()) : [];
		const json = JSON.parse(fs.readFileSync("packages/retroplug/scripts/cart-tests.json", "utf8"));
		const slug = (p) => p.replace(/^.*\/test-(native|ui)\//, "").replace(/\.test\.tsx?$/, "");
		const carts = new Set(Object.values(json.carts).flatMap((c) => c[tier] ?? []).map(slug));
		// nes-bench is a bench of the Mesen core itself (a mention, not a cart test).
		const allowed = new Set(["nes-bench"]);
		const extra = failed.filter((s) => !carts.has(s) && !allowed.has(s));
		console.log(extra.length ? "NOT CART: " + extra.join(", ") : "only cart files failed: " + failed.length);
		process.exit(extra.length ? 1 : 0);
	' "$logs/without-mesen-$tier.log" "$tier" >> "$logs/without-mesen-$tier.check" 2>&1
	echo "$? without-mesen-$tier" >> "$out"
done
run sdk cmake --build build --target retroplug-sdk -j"$(nproc)"
rm -rf "$sdk"
run sdk-fetch env RETROPLUG_SDK_ARCHIVE="$PWD/build/sdk/retroplug-sdk-linux-x64.tar.gz" \
	packages/mesen/tools/fetch-sdk.sh "$sdk"
run mesen-downstream env CC=gcc-13 CXX=g++-13 RP_PARITY_REQUIRE_TARGET=1 \
	packages/mesen/tools/ci.sh "$sdk" .superpowers/part6/gateb1-mesen-build
run approach-c tools/fixtures/approach-c-pack/tools/ci.sh "$sdk" .superpowers/part6/gateb1-approach-c-build
# BlipToaster as its repo will build it: ts/ typechecked against the staged SDK alone (copied out of the workspace, so
# no node_modules link resolves a contract), and its tests on the SDK's CLI with mesen-downstream's Mesen pack.
bt=.superpowers/part6/gateb1-bt
rm -rf "$bt" && mkdir -p "$bt/pkg" && cp -r packages/bliptoaster/package.json packages/bliptoaster/ts "$bt/pkg/"
node -e 'const [f, s, h] = process.argv.slice(1), p = require("path");
require("fs").writeFileSync(f, JSON.stringify({ extends: p.join(s, "types/tsconfig.json"),
  include: [p.join(h, "ts")] }, null, 2));' "$PWD/$bt/tsconfig.json" "$PWD/$sdk" "$PWD/$bt/pkg"
run bt-typecheck node "$sdk/node_modules/typescript/bin/tsc" -p "$bt/tsconfig.json"
mesen_ver="$(node -p 'require("./packages/mesen/pack.json").version')"
# Both runs read no installed pack: their data root is an empty scratch folder.
export RETROPLUG_PACKS_DIR="$PWD/$bt/no-packs" RETROPLUG_PACKS_CACHE_DIR="$PWD/$bt/no-packs-cache"
run bt-on-sdk bash -c 'cd packages/bliptoaster && "$0/bin/retroplug-cli" --pack "$1" --pack "$2" \
	test test/cli --out "$3" --fail-on-skip -- --roms "$4"' "$PWD/$sdk" \
	"$PWD/.superpowers/part6/gateb1-mesen-build/packs/mesen/$mesen_ver" "$PWD/build/packs/bliptoaster/0.1.0" \
	"$PWD/$bt/cli-out" "$PWD/resources/roms"
# The menu model on the SDK's CLI: the same trackfix leg as section 9c, on the binary a pack repo gets.
# Its NES case needs Mesen, which no SDK carries: mesen-downstream's pack, as BlipToaster's run above takes it.
run menu-on-sdk bash -c 'd="$2/menu"; rm -rf "$d"; mkdir -p "$d/tests"
	cp tools/fixtures/ts-harness-console/tests/menu-model.test.ts "$d/tests/"
	RP_TF_ROM="$1/trackfix/1.0.0/roms/trackfix.rpfix" \
	RP_FIX_ROM="$PWD/packages/native/test/packs/console-fixture/roms/tone.rpfix" \
	"$0/bin/retroplug-cli" --pack "$1/consolefix/1.0.0" --pack "$1/trackfix/1.0.0" --pack "$3" \
	test "$d/tests" --out "$d/out" --fail-on-skip' \
	"$PWD/$sdk" "$PWD/build/packs" "$PWD/$bt" "$PWD/.superpowers/part6/gateb1-mesen-build/packs/mesen/$mesen_ver"
echo done >> "$out"
```

- [ ] **CI**: after Task 13, push P2 and wait for `build.yml` green on every platform (`mesen-downstream` included, on
  the unchanged pin). Record both runs in `.superpowers/part6/gate-b1-ci.txt`.

### Task 13: the coverage review (controller dispatches; an independent reviewer)

- [ ] **Dispatch** a reviewer that has not seen the implementation threads, with: this plan's mapping table; `git diff
  --stat <P1's tip>..HEAD -- packages/retroplug packages/bliptoaster tools/fixtures tools/run-cli-ts-tests.sh`; and the
  instruction: for every deleted test file and every edited shared `-carts` file, read the old file at `<P1's tip>`
  (`git show <rev>:<path>`) and its new home(s), and for **each old case, each assertion** say where it is held now
  (file and case), or that it is not; for each "shell, held" row, read the named shell case and confirm it asserts the
  same property; flag any case pinning a byte of the committed ROM that a freshly built ROM may not share (6b-2's
  risk); flag any SDK-form case weaker than the old one (a dropped equality, a looser matcher). Output:
  `.superpowers/part6/b1-coverage-review.txt`, one line per old case: `held` / `weaker: why` / `lost: why`.
- [ ] **Act on it**: every `weaker` or `lost` line is a fix task (a stronger case in the new home, or a shell case),
  committed before P2, or a line the user accepts in writing. The review's file and the fixes' commits go in the gate's
  notes.

## Gate B6-1

Every line of `gate-b1-local.txt` exits 0; `build.yml` green on P1's and P2's tips; the coverage review has no open
`weaker` or `lost` line. Then 6b-2 may pin its `sdk.json` to P2's tip.

## Open questions

None blocking. Two facts are settled by running, not reading, and each task says what to do either way: whether the
risa and n8-sync index rows keep their padding once `bliptoaster-rom` leaves the pure tier's registry (Task 10), and
whether the CLI's recorded `inst-bliptoaster` subtrees equal the mock's (Task 9; a difference stops there and is
reported).

## 6b-1 additions (for `.superpowers/part6/implementer-rules.md`)

```markdown
## 6b-1 additions

- Run a full `./build.sh` once before your first verify: the tree's build may predate your task's base (Mesen 0.2.0).
- BlipToaster's test/cli files import only `retroplug-cli`, `pack:bliptoaster/*`, `pack:mesen/*` and their flat
  siblings (`./name.js`); no `@retroplug/*` and no path into RetroPlug's tree. A helper may `declare const tjs` for its
  env or a child process. A file of the pack (pack.json, a record) is read relative to the pack's folder, so the leg
  runs from packages/bliptoaster; ROMs come from `-- --roms <dir>`.
- Run BlipToaster's leg by hand as the plan's "Global rules" say; `pnpm test:cli-ts` and `pnpm test:cli-ts:packs` run
  it as section 9d.
- Mesen logs `[Error] Game has crashed (Invalid OP code ...)` for the synthetic BlipToaster images: expected, not a
  failure.
- `packages/bliptoaster/test/cli/recorded-menu.json` is re-recorded only with `RP_BT_MENU_UPDATE=1` in the task that
  says so, and held to the old records by `.superpowers/part6/b1-compare-menu.mjs` before it is committed.
- No old BlipToaster test is deleted until each of its cases has a home in the plan's mapping table that ran green; a
  case ported weaker than it was is named in your report.
- No `RP_API_LEVEL` change, no `packages/mesen` change, no edit of `.github/workflows/pack-index-live.yml`.
```
