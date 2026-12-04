# Downloadable packs, part 2: Mesen moves out

Part 2 of [the loading design](downloadable-packs-loading-design.md)'s road: Mesen leaves this repo for one of its
own, and no binary RetroPlug ships links it. Part 1 (M1 to M5d) made Mesen loadable as a pack and gave every test tier a
pack mode that passes against it; this part makes the pack the only way a shipped binary gets Mesen. It is built in two
milestones: 2a makes the shipped binaries run without Mesen while its code is still in this tree, and 2b cuts the repo.

Status: both are built; 2b is [its plan](downloadable-packs-part2b-plan.md).

## Where things stand (2026-12-03, before 2a)

- **Mesen is two trees.** `packages/mesen` (54 files: the `retroplug-mesen` library, its roles, `pack.json`, the TS
  halves, 11 Catch2 files in `retroplug-mesen-test` and one UI test) and `deps/mesen` (1364 files: SourMesen/Mesen2 at
  `b9fa69d`, trimmed to Core, Lua, SevenZip and Utilities, with 46 files carrying `RetroPlug:` edits). The root adds
  `deps/mesen` with SNES, PCE and WS compiled out; `tools/build-mesen-all-consoles.sh` proves both sides.
- **The `desktop` and `plugin` lists name `mesen`**, so the standalone, the plugin formats, JACK, the CLI, SDL, the Node
  addon and several test binaries link it statically; the release's licence bundle is GPLv3 because of it. The pack
  lists (`packs-host`, `packs-desktop`, `packs-plugin`) leave out `mesen` and `bliptoaster`.
- **Most NES and SMS coverage lives outside the package.** About 110 of the 197 parity cases, about 80 `test-native`
  files, 9 `test-ui` files and the CLI suite's real-ROM render boot a NES or SMS, as do risa's, smsggdj's and
  BlipToaster's emulator-backed tests (those packages stay here until part 6). Shell Catch2 files in
  `retroplug-engine-graph-test`, `retroplug-audio-test` and `retroplug-packs-test` include `system/mesen/*` headers.
- **Every host but the Node addon loads packs** (`ensureAppLaunchPacks`): the standalone, the plugin, SDL and the CLI.
  A development pack comes from Settings' list or `RETROPLUG_PACK_PATH`; a pack builds to
  `build/packs/<id>/<version>/`.
- **Nothing on this branch has shipped**: no user has a release with the modular build, so dropping Mesen from the
  shipped lists costs nobody an upgrade path.

## Decisions (the user's, 2026-12-03)

| Question | Decision |
|---|---|
| How this repo gets Mesen once its code lives elsewhere | A submodule, built only as a pack (never linked into a shipped binary); part 3 makes the Mesen repo build on its own |
| How much of the suite part 2 rehomes | None: every NES and SMS test stays here and runs against the pack, its goldens unchanged; only what cannot build without static Mesen is handled. Tests move with part 3 |
| The repo's shape | Today's layout: the package at the root, the core under `deps/mesen/`, history carried over |
| Its visibility | Public, as RetroPlug and RetroPlug-BlastEm are |
| Its name (2026-12-05) | `RetroPlug-mesen`, not `-mesen2`: the repo is RetroPlug's Mesen pack whatever upstream it builds on, so a later port to MesenCE (likely a fresh one, not a merge of today's edits) is a new version of the same `mesen` pack, not a second pack |
| How a consumer's CLI (BlipToaster, nesvj) gets Mesen | A `packs/` folder beside the binary, which every host reads |

## 1. Shipped binaries without Mesen (2a)

- **`desktop` and `plugin` drop `mesen`.** The standalone, the plugin formats, JACK, the CLI and SDL link no GPL code;
  the release's licence bundle (`packaging/licenses`) drops Mesen's GPLv3 and its notices, and the pack carries its own
  `LICENSE`. `packages/mesen/pack.json`'s licence and the loading design's sample both say
  `GPL-3.0-only`, because the upstream tree's `LICENSE` is the GPLv3 text and carries no "or later" grant; the pack's
  `LICENSE` is that text (`packages/mesen/LICENSE`).
- **A `dev` list, shipped by nothing**: the `desktop` list plus `mesen`. It is for what links Mesen statically and is
  never released: the Node addon (its pack loading stays
  [spec/07's entry](../spec/07-remaining-work.md#the-node-addon-loads-no-pack)), the Catch2 binaries that include Mesen's headers or link `retroplug-mesen` (as they are; no test is rewritten), and
  the pure tier's generated registry, so its goldens keep their `rp.mesen.*` documents. A configure check refuses a
  shipped target (one `release.yml` packages) whose product is on `dev`.
- **The goldens that move are the products' own.** `product-registrations.json`'s rows for the shipped products'
  targets lose `rp.mesen.*`, and no row is added (the `dev` list's binaries keep theirs); nothing else may move.
- **`packs-desktop` is now `desktop` without `bliptoaster`**, and `packs-host` and `packs-plugin` likewise; the pack
  modes keep loading both packs.

## 2. `packs/` beside the executable (2a)

- **Every host loads the version folders under `<executable's folder>/packs/<id>/<version>/`** (the layout
  `build/packs/` and the installed root share) as development packs, after Settings' list and `RETROPLUG_PACK_PATH`, so
  an explicit choice still wins. A bundled folder is a development pack, so it stands in for an installed pack of its id
  and gives way silently to an explicit folder. A plugin's executable folder is the one inside its
  bundle. Settings > Packs shows them
  as development packs, from that folder.
- **The build puts the Mesen pack there.** `build/bin/packs/mesen/` holds the built pack, and the dev build's plugin
  bundles get a copy in their binary folder, so every binary in the dev loop, every test host and every Reaper leg has
  NES and SMS as today, with no environment and no by-hand step.
- **`RETROPLUG_NO_BUNDLED_PACKS=1` turns the lookup off**, for the cases that need a host without Mesen
  (`packless/missing-packs`, `packless/live-load-audio`, the pack modes' own staging) and any harness that stages its
  own pack set.
- **The consumer sync** (`tools/sync-cli-to-bliptoaster.sh`) copies the pack beside the synced CLI, so BlipToaster's
  and nesvj's harnesses need no edit.

## 3. Tests (2a)

- **The default tiers run on the shipped lists with the pack.** `test:native`, `test:ui` and `test:cli-ts` run on hosts
  built from `desktop` that get Mesen from `build/bin/packs/`. The parity, kit and render goldens are unchanged byte for
  byte: that is the proof that a shipped binary loses nothing (as M5b proved the pack mode).
- **The skip baseline does not grow.** A case that skipped because a fixture is absent still skips for that reason
  alone.
- **Mesen's own tests travel in the package** and run where they run today (`retroplug-mesen-test` in `test:plugin`,
  its UI test in `pnpm test`).
- **The by-hand legs** (the Reaper NES and SMS legs, `reaper:params-vrc7`, the SDL legs, the hardware lab's CLI) keep
  their commands and get the pack from beside their binary; spec/14 says so once, in the hosts section.

## 4. The repo (2b)

- **`tommitytom/RetroPlug-mesen`, public.** Its root is today's `packages/mesen` (`package.json`, `pack.json`,
  `native/`, `ts/`, `tsconfig.json`, `examples/`) and its `deps/mesen/` is today's `deps/mesen`. The history of both
  paths comes across through `git filter-branch` (an index filter mapping `packages/mesen/` to the root and
  `deps/mesen/` to `deps/mesen/`), so blame survives; the first commit after the cut names the RetroPlug commit it was
  cut from.
- **RetroPlug mounts it at `packages/mesen`** as a submodule, so pnpm's workspace, the package's CMake and every path
  that names `packages/mesen` stay as they are; this repo's `deps/mesen` is deleted, and the root's
  `add_subdirectory(deps/mesen)` becomes the package's own (its `native/CMakeLists.txt` adds `../deps/mesen` with the
  same console switches). CI and the release already init submodules recursively.
- **The package's rules go with it.** The `RetroPlug:` markers, the upstream merge recipe, `build:mesen-all`'s two modes
  and the LTO rule move into the Mesen repo's own `AGENTS.md`; RetroPlug's `AGENTS.md` keeps one line pointing there,
  and its submodule rule (no pointer bump without checking) covers the new pointer. The skills that say "edit
  `deps/mesen` directly" name the submodule.
- **It builds only inside RetroPlug's configure** until part 3 gives it an SDK; its `package.json` keeps its
  `workspace:*` dependencies, which resolve only in RetroPlug's workspace.

## 5. Not in part 2

Moving tests into the Mesen repo and running its CI on its own (part 3). Loosening the real N8 cart's placement, which
`buildGraph` still makes only beside an emulated NES (`driveRealCart` stays a field of Mesen's role). The Node addon
loading packs (spec/07). The web build: `feature/web`'s `web` product lists `mesen` and so bakes it in from the
submodule at its merge. Other branches that build on Mesen (`feature/snes`, `feature/wonderswan`, `feature/mesen-sms`)
rebase onto the submodule when they merge; their Mesen commits go to the Mesen repo.

## 6. Docs

spec/00 and spec/01 (Mesen as a pack, not a built-in), spec/02 (the `packs/` lookup, the Mesen consoles' build section
pointing at the Mesen repo), spec/06 (the `dev` list, the tiers on the shipped lists, `deps/mesen` gone, the vendored
cores list), spec/09 (Mesen's debugger is the pack's), spec/14 (where the by-hand legs get the pack), README (what
ships, and NES as a pack), the loading design's road ("Built (part 2)") and spec/07 (the part 2 item and what this
leaves open).
