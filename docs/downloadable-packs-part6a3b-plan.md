# Downloadable packs part 6a-3b: the carts leave the products, and Mesen 0.2.0. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** no product links BlipToaster, smsggdj or risa. Each builds as an in-tree pack (`retroplug_pack(<id>
TS_HALVES)`, staged under `build/packs/<id>/<version>`), and exactly the tests `cart-tests.json` lists load it, in every
tier. `retroplug-part6-goldens-test` is gone. Mesen 0.2.0 is released at API level 5 with its goldens re-recorded on
Mesen alone (proven by `mesen-downstream` before it merges), listed in the index, and installed by the live workflow,
which is green again.

**Architecture:**
- **Routing first, inert while linked.** Each runner (native, UI, CLI script, pure tier) gives a listed file the packs
  of the carts its mode's product does not link. While the carts are still linked that set is empty, so the routing
  lands and is proven green before anything leaves. The commit that takes the carts out of the lists then flips the
  routing on with no runner edit.
- **The pure tier commits a cart as a pack would** (`test/_cartPacks.ts`, modelled on `test/_trackfix.ts`): the cart's
  app half through `APP_BUILDERS.app`, its protocol table as plain registry items from its package.json, and, on a
  test's call, its ui, views and cli halves. It skips a cart the dev list still links.
- **Label room before the gap.** The generator refuses a gap in the script nodes' span labels
  (`packages/retroplug/scripts/lib/packages.mjs:588-625`). The carts' labels (19, 20) move after LSDj's and Launchpad's
  first, so the carts' departure leaves 16 to 21 contiguous.
- **One push carries the golden move.** Taking the carts out of `desktop` changes the SDK's CLI
  (`cmake/sdk.cmake:11` ships `retroplug-cli`, the desktop product), which moves Mesen's goldens. That commit and the
  controller's `packages/mesen` bump to the re-recorded Mesen branch are pushed together, by the cross-repo rule.

**Tech Stack:** TypeScript (the four test tiers), Node 22+ (the runners), CMake, Bash (`tools/run-cli-ts-tests.sh`), C++
(two Catch2 files), GitHub Actions, the Mesen repo (`packages/mesen`) and the index repo
(`/workspaces/retroplug-packs`).

---

## Where this sits

[The part 6 design](downloadable-packs-part6-design.md) section 5 and its share of section 9's 6a gate. 6a-3a is built
and pushed ([its plan](downloadable-packs-part6a3-plan.md), tip `bf9da99db`), including its review's fix commits
(`1c8218ac3..b5bd8b685`, `bf9da99db`). Every file:line here was read at `bf9da99db` on 2026-12-09.

**What 6a-3a left** (the inputs this plan routes):
- `packages/retroplug/scripts/cart-tests.json`, with no `pending` left. Its counts are:

  | Cart | pure | native | UI | CLI | helpers |
  |---|---|---|---|---|---|
  | bliptoaster | 10 | 2 | 3 | 1 | 1 |
  | smsggdj | 13 | 14 | 2 | 1 | 5 |
  | risa | 22 | 20 | 1 | 0 | 6 |

  Files shared between carts are counted under each. `mentions` holds 5 files.
- The cart-only files 6a-3a's review restored: `*-carts.test.ts` pure files, `recorded-matrix-carts.json`,
  `build-graph-roles-carts.json`, `smsggdj-render-baseline.json`, `risa-kit-parity` and others.
- `.superpowers/part6/gate-a3a.sh`: its Mesen-free step compares slugs.

**Carried from 6a-3a's review:** two asset lists' action-cycler arrows lining up is a property of the shell's
`Menu.tsx`. Today only `test-ui/menu-action-cycler-bliptoaster.test.ts` (its Fonts leg) holds it. Task 1 moves it onto
trackfix before BlipToaster leaves anything.

**The user's decisions:** a dev standalone has no carts between 6a-3b and 6d unless the user adds an in-tree cart pack
as a development pack ("i dont mind if they are not available to me"). Pushes, the Mesen tag and release, and merging
the index PR once its check is green are pre-approved.

**Three repos.**
- RetroPlug: `/workspaces/cuttlefish`, `feature/modularize`.
- Mesen: `packages/mesen`, a branch `api-5` made from `origin/main` = `04d5c00` (`v0.1.1`).
- The index: `/workspaces/retroplug-packs`, a branch `add-mesen-0.2.0` made from `origin/main`.

The controller does the pointer bumps (`packages/mesen`), the pushes, the dispatches and the public steps. Implementers
commit in the repo their task names.

## The push plan

| Push | Commits | Why together |
|---|---|---|
| P1 | Tasks 1 to 5 | each green on its own; CI proves the inert routing |
| P2 | Task 6 and the controller's `packages/mesen` bump to `api-5` (Task 7's last step) | Task 6 moves Mesen's goldens (the SDK's CLI loses the carts); the bump brings the re-recorded goldens. Neither is pushed alone |
| P3 | Tasks 8, 8b, 9 and 11 | each green on its own; 8b lands before 9 deletes the binary whose check it takes over |
| (Mesen) | Task 12: `api-5` with the `sdk.json` pin and 0.2.0, fast-forwarded to `main`, tagged | after P3's run is green (its SDK is the pin) |
| (index) | Task 13: PR "Mesen 0.2.0" | after the release |
| P4 | Task 14: the pointer to `v0.2.0`, the live workflow, docs | after the index publishes |

Between Task 6's commit and the bump, only the local `mesen-downstream` is red. No push carries that state, and the
gate runs at the tips. The carts' Reaper legs (run by hand, spec/14) are broken from P2 until Task 11 lands in P3: the
plugin no longer links the carts and the legs do not yet put the cart packs on the path.

## Global rules

Every implementer reads `.superpowers/part6/implementer-rules.md` first (Task 0 adds the 6a-3b lines). Each task is one
commit, made by the implementer, staging files by name, with the message the task gives and no attribution. Comments and
docs wrap at 120 columns, use no em dash, and never say "step N" or "Task N". No Python. No binary is committed. An
implementer never bumps a submodule pointer, never pushes, never tags.

## Decisions this plan makes

- **A cart's in-tree pack:**
  - `version` is `0.1.0` for all three, as BlipToaster's is (`packages/bliptoaster/pack.json`); 6b-6d set the released
    versions in their repos.
  - `license` is `MIT`, which covers RetroPlug's integration code (risa's ROM is not carried).
  - `source` is `https://github.com/tommitytom/RetroPlug`.
  - `requires.platforms`: `["sms", "gg"]` for smsggdj, `["nes"]` for risa (Mesen provides both).
  - `provides`: smsggdj has `nodeTypes ["rp.smsggdj.sync"]` and roles `["sms-sync"]`. risa has `["rp.risa.sync"]` and
    `["risa", "risa-assets", "risa-sync"]`.
  - `halves {}`; the halves tool stamps them.
  - `romRules`: none here; 6b-6d add them in the cart repos.
- **Cross-origin load order is proven before any list changes** (Task 2), with no code: the CLI on `packs-desktop`
  (which does not link BlipToaster), Mesen from `build/bin/packs` beside it (the bundled lookup), BlipToaster alone on
  `RETROPLUG_PACK_PATH`. Until now only the pack mode loaded a cart as a pack, and there Mesen was on the path too. If
  `PackTable` (`src/host/packs/PackTable.cpp:201-228`) does not order the two origins, the plan stops there: a fix to
  the table is a task of its own before Task 3.
- **The pure tier's protocol nodes.** Three pure cart files read the shell's script bundle, which loses the carts in
  Task 6: `test/graph/protocol-nodes-carts.test.ts:13-17, 35-45`, `test/systems/store-graph-carts.test.ts:13-29`
  (`SCRIPT_NODES_GLOBAL` after importing `src/script/bundle`) and `test/script/bundle-no-zod-carts.test.ts:56-60` (the
  bundle's inputs). `_cartPacks.ts` therefore also exports `cartProtocolNodes`, the carts' protocol modules' node
  definitions (`packages/risa/ts/protocol.ts`, `packages/smsggdj/ts/protocol.ts` default exports), as
  `store-graph.test.ts:47` imports trackfix's. The first two files take their nodes from it in Task 3; the third's claim
  (the shell bundle carries the cart nodes) stops being true by design in Task 6 and goes then, its no-zod half held by
  Task 2's `build-pack-halves-carts` on the protocol halves the halves tool builds (which refuses a zod import,
  `tools/build-pack-halves.mjs:211`).
- **The routing's rule, one definition for all four tiers:** a listed file gets the packs of exactly the carts that
  list it whose id its mode's product list does not hold.
  - The modes' products: `desktop` / `packs-desktop` for the native and UI runners and the CLI script (`desktop` in both
    modes once Task 6 deletes `packs-desktop`), and the dev list for the pure tier.
  - The lists come from the root `package.json`.
  - A listed path is turned into the runner's slug.
  - The pack folder is `build/packs/<id>/<pack.json version>`, honouring `RETROPLUG_PACKS_BUILD`.
  - A path list is de-duplicated (the pack mode's BlipToaster is already on its path until Task 8).
- **`_cartPacks.ts` commits only carts the dev list does not link** (it reads `PACKAGE_IDS` from
  `src/generated/packages.ts`), so it is a no-op until Task 6. It exports:
  - `commitCartUi()`: the ui halves, and risa's views half;
  - `commitCartCli()`: the cli halves through `CLI_BUILDERS.cli`, `cli/packs/cliPacks.ts:9-19`.

  A cart file that needs those halves calls them, as trackfix's tests call `commitTrackfixUi()`. The carts are committed
  in the dev list's old order, smsggdj, risa, bliptoaster, so contributed menu entries, tools and role orders land where
  they did. Every cart record (`recorded-matrix-carts.json`, `build-graph-roles-carts.json`, the recorded help) is
  expected to hold byte for byte.
- **Labels:**
  - Task 4 moves `rp.lsdj.sync` 21 to 19, `rp.launchpad.session` 22 to 20, `rp.lsdj.serial-out` 23 to 21,
    `rp.risa.sync` 19 to 22 and `rp.smsggdj.sync` 20 to 23.
  - The bundle's order is span-label order (`packages.mjs:30`), so `ScriptNodes.test.cpp`'s order lists follow, and
    spec/08's label table with them.
  - In Task 6 the carts' labels leave the table with the carts, and Task 6 strips them (22, 23) from the carts'
    package.json files: a pack's script nodes take their labels at load, and the halves tool strips a manifest's
    (`tools/build-pack-halves.mjs:247-248`), so a label left there would be stale.
- **The protocol rig's cart case goes in Task 6.** `ProtocolNodes.test.cpp:855-858` ("the per-role graph drives risa and
  smsggdj host sync") plans on `ScriptHost::embeddedBundle()`, the desktop bundle, which no longer registers
  `rp.risa.sync` or `rp.smsggdj.sync`. It is cart-subject. Its two halves stay held:
  - **The shell's half, cart-free and in CI:** a protocol node's `bytes` wire reaching a real system in an Engine is
    held by render-baseline's `trackfix/sync/transport-120bpm` (`render-cases.ts:84-96`: a real Engine through
    `engineRun`, no song loaded, fixture "none"). Task 6 adds the half that makes it a proof of delivery rather than of
    sound: the same render with the transport stopped is silent, so the case's sound is the sync node's bytes reaching
    the core. buildGraph's wire into `sys-<id>.bytes` is held by `build-graph.test.ts:332, 483`.
  - **The carts' half**, with the carts as packs: native `dsp-risa-sync*` and `dsp-sms-sync*`, and the carts' role
    goldens in the pure `build-graph-role-goldens-carts`. Both leave with their carts in 6c and 6d.

  The C++ reader of `build-graph-roles-carts.json` (`ProtocolNodes.test.cpp:293-302`) and its define go with it. So does
  the rig's `bytes` stand-in (`:183`, the `io-<id>` node only that case wired), whose comment says why it is gone.
- **`no-cart-literals` keeps guarding the carts.** Its guarded set is the registries'
  (`test/source-literals/no-cart-literals.test.ts:20-45`), which lose the carts in Task 6. So the test adds the
  `cart-tests.json` carts' ids, role kinds and node types to the guard explicitly, with their node prefixes
  (`rp.<cart>.`, as `NODE_PREFIXES` at `:55` holds the built-ins') and their kit-format and integration ids
  (`:60-66`), read from the carts' manifests and app halves. The `projectConfig.ts`
  `"bliptoaster"` exception (`:80`) stays: the v3 to v4 migration names it as raw JSON.
- **The shell's cart dependencies move to `devDependencies`** of `packages/retroplug/package.json` in Task 6: only the
  test trees import them, which the boundary check does not judge (`check-boundaries.mjs:9`). `pnpm install` follows,
  and `pnpm-lock.yaml` is committed. 6b-6d remove them.
- **`packs-desktop` and `packs-plugin` are deleted in Task 6, the commit that makes them equal `desktop` /
  `plugin`.** `retroplug_product` keys `RP_BUNDLE_PACKAGES_<list>` on the first content-equal list
  (`cmake/packages.cmake:2033`), so a later deletion would leave `retroplug_cli(retroplug-cli-packs packs-desktop)`
  (`packages/native/CMakeLists.txt:291`) and `retroplug_bundles(packs-desktop)` (`:448`) reading an empty list
  (`product-bundles.cmake:40-53`, `cli.cmake:15`'s FATAL) and break the configure. The pack-mode targets keep their
  names and build from `desktop` / `plugin` in that same commit. `packs-host` stays (it is `plugin` plus `midi`,
  `launchpad` and `lsdj-launchpad`).
- **The pack modes' own pack is Mesen alone** (Task 8). `MODE.packs` becomes `["mesen"]`; a cart joins a file's
  must-load list only through the routing.
- **CLI consumers:** `tools/sync-cli-to-bliptoaster.sh` copies `build/packs/bliptoaster/<version>` into the consumer's
  `bin/packs/bliptoaster/<version>`. That is beside the synced CLI, where its bundled lookup finds it as it finds Mesen
  (the folder the script already replaces whole). risa's and smsggdj's tools have no consumer.
- **Mesen:**
  - The `sms-sync` role leaves `test/cli/construct-edit.test.ts:117`'s adopt. The case is about an SMS FM edit on
    Mesen, and its battery sets SYNC OFF, so the role was never its subject.
  - The parity goldens that move are re-recorded on `api-5`.
  - README:45-47 and AGENTS.md:66-70 say the goldens ride Mesen alone.

---

### Task 0: the plan and the rules (controller)

- [ ] **Commit this plan** and the 6a-3 plan's pointer to it: `git add docs/downloadable-packs-part6a3b-plan.md
  docs/downloadable-packs-part6a3-plan.md && git commit -m "docs: part 6a-3b's plan"`.
- [ ] Append to `.superpowers/part6/implementer-rules.md`:

```markdown
## 6a-3b additions

- The Mesen repo is packages/mesen, branch `api-5` (the controller makes it from origin/main). Its AGENTS.md
  binds: tests import only `retroplug-cli` and `pack:mesen/*`, helpers flat in test/cli, battery carts booted from
  configDir().
- The index repo is /workspaces/retroplug-packs, branch `add-mesen-0.2.0` (the controller makes it). Node built-ins
  only, `npm test`; its AGENTS.md binds.
- The controller bumps packages/mesen, pushes, tags, releases and merges. An implementer does none of these.
- A cart record (recorded-matrix-carts.json, build-graph-roles-carts.json, test/cli/recorded-*.json, a parity baseline)
  that moves in a task not predicting it is reported, not re-recorded.
```

### Task 1: trackfix's second asset list, and the shell holds the two-list arrows

**Files:**
- Modify `packages/native/test/packs/console-fixture/tracker/ts/{format.ts,assets.ts,ui/index.ts}` and
  `packages/native/test/packs/console-fixture/README.md` (if it lists trackfix's assets).
- Modify `packages/retroplug/test-ui/menu-action-cycler.test.ts`, `packages/retroplug/test/menu/trackfix.test.ts`,
  `test/fixtures-console/trackfix-format.test.ts` and `test/menu/recorded-matrix.json` (the trackfix records).

- [ ] **Read:**
  - `test-ui/menu-action-cycler-bliptoaster.test.ts:95-125`, the Fonts leg: a live `*` row whose list is its picker, a
    non-addable list of two verbs that wraps, arrows in the same columns across two lists;
  - `packages/bliptoaster/ts/ui/index.ts:85-110` (`selectedSlot` / `selectSlot`);
  - `ui/screens/menu/menuDefs.ts:619-675`;
  - trackfix's `assets.ts` and `ui/index.ts`.
- [ ] **The kind:**
  - Type: `wave` (`title "Waves"`, `noun "Wave"`, `patterns ["*.tfwave"]`, `ext ".tfwave"`, `addable false`,
    `maxSlots 2`).
  - Base slots on every tracker ROM: `[0] SINE` and `[1] SAW`.
  - File format: `format.ts` gains `encodeWave` / `decodeWave`, `TFWV` followed by a 4-character name, 8 bytes.
  - The live wave is the `trackfix-assets` role config's `settings.wave` (0 or 1, default 0), kept by the role's
    `parse`. The asset spec's `selectedSlot(kind "wave")` reads it, and `selectSlot` writes it with the role-config
    edit the menu's other rows use.
  - A wave override is stored like a patch's and ignored by `applyConfigToRom`: byte 7 still counts patches alone, so
    every patch case holds.
  - The header comment says what the second list exists to reach: a picker list, and two lists open at once.
- [ ] **The test** (`menu-action-cycler.test.ts`, the shell's), a new case modelled on the bliptoaster file's Fonts leg:
  1. Expand Patches, then Waves (`navTo` walks down; Waves sits below).
  2. Walk to the row carrying `*`. Assert it is `[n] <name> * < Export... >` and that `arrowBox()` equals the Patches
     row's box.
  3. Assert Right gives `Replace...`, then wraps to `Export...` (a live row offers no Select; a base wave with no
     override has no Delete and no Remove Override).
  4. A non-live wave row shows `Select` among its verbs. Its Enter makes it the live one; re-open and find the `*`
     moved.
- [ ] **The pure menu test** (`test/menu/trackfix.test.ts`) gains the Waves submenu's rows and the `Select` verb.
  `trackfix-format` gains the wave round trip.
- [ ] **Re-record** the four trackfix menu records the new submenu moves:
  `RP_MENU_MATRIX_UPDATE=trackfix,trackfix-songs,trackfix-pinned,two-trackfix pnpm test menu/recorded-trees`, then run
  again without it. The diff is those four records gaining the Waves rows; nothing else moves.
- [ ] **Verify** (exit 0):
  - `cmake --build build --target retroplug-trackfix-pack -j$(nproc)`
  - `pnpm test fixtures-console`, `pnpm test menu`
  - `pnpm test:ui menu-action-cycler`, `pnpm test:ui:packs menu-action-cycler`
  - `pnpm test asset-file-actions` (patch counting unchanged)
  - `pnpm typecheck`
- [ ] **Commit:** `test: trackfix gains a wave picker, so the shell holds the action cycler's arrows across two lists`

### Task 2: smsggdj and risa build as in-tree packs; cross-origin loading proven

**Files:** create `packages/smsggdj/pack.json`, `packages/risa/pack.json`,
`packages/retroplug/test/script/build-pack-halves-carts.test.ts`; modify the root `CMakeLists.txt`,
`packages/retroplug/test/script/build-pack-halves.test.ts`, `packages/retroplug/scripts/cart-tests.json` and the root
`package.json` (scripts).

- [ ] **Manifests:** shaped as `packages/bliptoaster/pack.json`, with the members in "Decisions".
- [ ] **CMake:** after `retroplug_pack(bliptoaster TS_HALVES)` (`CMakeLists.txt:420`), add `retroplug_pack(smsggdj
  TS_HALVES)` and `retroplug_pack(risa TS_HALVES)`. Rewrite the comment above to name all three ("the cart packages,
  built as packs the tests load where no product links them; part 6 moves them out of this tree"). The targets are
  `retroplug-smsggdj-pack`, `retroplug-risa-pack` and their `-archive`s.
- [ ] **The halves test:** the two cart cases (`build-pack-halves.test.ts:259-326`) move unchanged to a cart file,
  `build-pack-halves-carts.test.ts` (with the helpers they call, copied or imported from the shell file as its
  structure allows). They assert more than a build that succeeds: the halves set, the registered types, a protocol half
  with no `import`, risa's app importing `@retroplug/dsp/kitJobs` and `dsp/chain` while bundling `dsp/pack` and
  `tracker/nes/font`, and its cli importing `@retroplug/n8/bridge`. Each case gains one assertion, the no-zod half of
  `bundle-no-zod-carts` (which Task 6 deletes): the built `js/protocol.js` names its node type and holds no `zod`. The
  new file is listed under `carts.risa.ts` and `carts.smsggdj.ts`; the shell file no longer rides a cart and leaves
  both lists.
- [ ] **Scripts:** add `retroplug-smsggdj-pack retroplug-risa-pack` to `test:native`, `test:native:packs`, `test:ui`,
  `test:ui:packs`, `test:cli-ts` and `test:cli-ts:packs`. Add `retroplug-smsggdj-pack-archive
  retroplug-risa-pack-archive` to `test:cli-ts:packs`. Task 3's routing needs them built in every mode.
- [ ] **The cross-origin proof** (no code; record the output in `.superpowers/part6/t2-cross-origin.txt`):

```bash
cmake --build build --target retroplug-cli-packs retroplug-dev-packs retroplug-bliptoaster-pack -j"$(nproc)"
# retroplug-cli-packs (packs-desktop: no BlipToaster linked) sits in build/bin, beside build/bin/packs/mesen, which its
# bundled lookup loads; BlipToaster comes from the path alone.
RETROPLUG_PACK_PATH="$PWD/build/packs/bliptoaster/0.1.0" build/bin/retroplug-cli-packs pack list
RETROPLUG_PACK_PATH="$PWD/build/packs/bliptoaster/0.1.0" build/bin/retroplug-cli-packs \
	bliptoaster-rom info resources/roms/bliptoaster.nes
d=.superpowers/part6/t2-cart-roles && rm -rf "$d" && mkdir -p "$d/tests" \
	&& cp tools/fixtures/ts-harness-console/tests/cart-roles.test.ts "$d/tests/"
RETROPLUG_PACK_PATH="$PWD/build/packs/bliptoaster/0.1.0" RP_NES_ROM="$PWD/resources/roms/bliptoaster.nes" \
	RP_SMS_ROM="$PWD/resources/roms/smsggdj_v0_45.sms" build/bin/retroplug-cli-packs test "$d/tests"
```

  Expected:
  - `pack list` shows mesen and bliptoaster loaded.
  - `info` prints `themes: 16`.
  - The session's BlipToaster case passes; its NES role kinds come from the bundled Mesen and the path's BlipToaster.
    The smsggdj case also passes: `packs-desktop` still links smsggdj.

  Anything else stops the plan here and is reported.
- [ ] **Verify** (exit 0):
  - `cmake --build build --target retroplug-smsggdj-pack retroplug-risa-pack retroplug-smsggdj-pack-archive
    retroplug-risa-pack-archive -j$(nproc)`; the staged folders hold `pack.json` with the stamped `halves` and
    `apiLevel` 5, and `js/app.js`, `js/protocol.js`, `js/ui.js`, plus `js/views.js` and `js/cli.js` for risa
  - `pnpm test script/build-pack-halves` (both files), `pnpm test source-literals`, `pnpm typecheck`
- [ ] **Commit:** `packs: smsggdj and risa build as in-tree packs beside BlipToaster`

### Task 3: every tier routes a cart test to the cart's pack where no product links it (inert while linked)

**Files:**
- Create `packages/retroplug/scripts/lib/cartTests.mjs` and `packages/retroplug/test/_cartPacks.ts`.
- Modify `packages/retroplug/scripts/{run-native-tests.mjs,run-ui-tests.mjs}` and `tools/run-cli-ts-tests.sh`.
- Modify every pure file in `carts.*.ts` (one import line; plus a `commitCartUi()` / `commitCartCli()` call where the
  file needs that half).

- [ ] **`cartTests.mjs`:** exports `cartPacksFor(relPath, productList) -> string[]`, the carts listing the file whose id
  the list lacks; `cartPackDir(id, buildRoot) -> string`; and `cartSlugs(tier)`, the slug-to-ids map, slugs made by
  stripping `test-native/` / `test-ui/` and `.test.ts`, as gate-a3a's check does. It reads `cart-tests.json` and the
  root `package.json` once. Its header says it is the single definition of the routing ("Decisions").
- [ ] **Native runner:**
  - `const cartIds = (slug) => cartPacksFor(<path of slug>, products[MODE.product])`.
  - In both modes, a slug with cart ids gets their folders on `RETROPLUG_PACK_PATH`: after `fixtureDirs`, and in the
    pack mode after `MESEN_PACK`, the list de-duplicated.
  - `__MODE_PACKS__` gains the ids.
  - The built-check names `retroplug-<id>-pack` when such a slug runs.
  - In the default mode the bundled lookup stays on (Mesen beside the host).
- [ ] **UI runner:** the same through `PACK_TESTS` / `MUST_LOAD` (computed per slug and merged with the static maps),
  with `fixtureFolder(<cart>)` resolving to the cart's staged folder.
- [ ] **CLI script:**
  - A function `cart_path <id>...` prints the colon-joined folders of the ids the CLI's product (`desktop`, or
    `packs-desktop` in the pack mode) does not list. It reads the root `package.json` with `node -e`; the script already
    needs Node for its image writers.
  - In the pack mode the install loop (`:43-53`) becomes `mesen consolefix trackfix`: a cart installed into the shared
    data root would load in every pack-mode case, where the goal is that exactly the listed legs load one.
  - In both modes the cart legs (`cart-roles.test.ts` at `:1058-1064`, `bliptoaster-rom info` at `:1065-1068`) run with
    `RETROPLUG_PACK_PATH="$(packpath "$(cart_path bliptoaster smsggdj)")"` (in the pack mode `packpath` adds to the
    installed packs).
  - The pack mode's `--help` pair at `:1069-1075` keeps its negative (no pack, no `bliptoaster-rom`) and checks the
    positive with the cart's folder on the path, since the cart is no longer installed.
- [ ] **`test/_cartPacks.ts`:**
  - Modelled on `test/_trackfix.ts:1-48`.
  - Static imports of each cart's `app`, `ui`, `views` (risa) and `cli` halves, and of its `package.json` (relative
    paths, as `_trackfix.ts` reaches the fixture).
  - `const linked = new Set(PACKAGE_IDS)`.
  - One `commitContributions` of the unlinked carts' `APP_BUILDERS.app` additions and protocol items, in the order
    smsggdj, risa, bliptoaster.
  - `commitCartUi()` and `commitCartCli()`, each a no-op for a linked cart.
  - `cartProtocolNodes`: the carts' protocol modules' node definitions, exported whether or not a cart is linked.
  - Its header says why it skips linked carts (the registries refuse a second claim of a role).
- [ ] **Pure cart files:** each of `carts.*.ts` imports `../_cartPacks` (the right depth) first. Those that build menus
  or read cli tools call the halves they need, so they hold once the dev list loses the carts. Which ones: the menu,
  recorded-tree, rom-patch, asset-file-actions and song-import cart files (ui), and none yet (cli; Task 6's split adds
  one). `graph/protocol-nodes-carts` and `systems/store-graph-carts` take their sync nodes from `cartProtocolNodes`
  instead of `SCRIPT_NODES_GLOBAL` after `src/script/bundle` (`protocol-nodes-carts.test.ts:13-17, 35-45`,
  `store-graph-carts.test.ts:13-29`); the shell bundle still carries them here, so the assertions hold on either source.
- [ ] **Inertness, proven:** before the edit, record each suite's pass and skip counts (`pnpm test`, `pnpm test:native`,
  `pnpm test:native:packs`, `pnpm test:ui`, `pnpm test:ui:packs`, `pnpm test:cli-ts`, `pnpm test:cli-ts:packs`) in
  `.superpowers/part6/t3-before.txt`. After it, each suite has the same counts. The pack mode's BlipToaster files are
  the one place a path changes, and only by de-duplication.
- [ ] **Verify** (exit 0): the seven suites above, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm test
  source-literals`.
- [ ] **Commit:** `test: every tier routes a cart test to the cart's in-tree pack where its product links no cart`

### Task 4: the carts' span labels move last

**Files:** `packages/{lsdj,launchpad,risa,smsggdj}/package.json` (the `label`s),
`packages/native/test/engine-graph/ScriptNodes.test.cpp` (`:2553-2567`, `:2840-2857`), spec/08 (the label table, grep
`rp.lsdj.serial-out`), and any test or doc the grep below names.

- [ ] **Relabel:** `rp.lsdj.sync` 19, `rp.launchpad.session` 20, `rp.lsdj.serial-out` 21, `rp.risa.sync` 22,
  `rp.smsggdj.sync` 23.
- [ ] **Follow:**
  - `grep -rn "rp.lsdj.serial-out\|names\[2[0-3]\]\|DSP_SPAN_TYPE_BASE" packages/native/test packages/retroplug spec`;
    every expectation of a label number or of the bundle's order follows.
  - `ScriptNodes`' two order lists become `route, mgb, n8, lsdj.sync, launchpad.session, lsdj.serial-out, risa.sync,
    smsggdj.sync`. The second case's title reads "16 to 23 ... the carts last", and `names[23] == "rp.smsggdj.sync"`.
- [ ] **Regenerate:** `node packages/retroplug/scripts/lib/packages.mjs`. `src/generated/scriptNodes.ts` follows.
- [ ] **Verify** (exit 0):
  - `cmake --build build --target retroplug-engine-graph-test retroplug-host retroplug-cli -j$(nproc)`
  - `node packages/retroplug/scripts/run-plugin-tests.mjs engine-graph-test`
  - `pnpm test`, `pnpm test:native`, `pnpm typecheck`
- [ ] **Commit:** `graph: the carts' span labels move after LSDj's and Launchpad's, so their departure leaves no gap`

### Task 5: Settings > Packs' UI test names no cart

**Files:** `packages/retroplug/test-ui/packs-settings.test.ts`, `cart-tests.json` (the file leaves
`carts.bliptoaster.ui`).

- [ ] **Rewrite:** `:50` (and the header's `:6`) hold the page to every loaded pack by its own name and version, read
  from `__rp_packList()` (each `PackInfo`'s `name` and `version`, `src/packs/packHost.ts:36-45, 66-76`): for each,
  `findByTextContaining(`${name} ${version}`)` is present. The negative `:50` held in the default mode (a linked package
  is no pack row) stays as a named negative, since the UI harness has no find-all (`uiHarness.ts:33-54`): the name of a
  package every desktop build links, `LSDj` and `Launchpad` (their manifests' names), is absent from the page
  (`findByTextContaining` null for each). Delete the BlipToaster line. The case's subject is the page; the pack mode's
  extra pack is whatever the mode loads.
- [ ] **Verify** (exit 0): `pnpm test:ui packs-settings`, `pnpm test:ui:packs packs-settings`,
  `pnpm test source-literals/cart-tests`.
- [ ] **Commit:** `test: Settings > Packs' test holds the page to the packs the mode loaded, naming none`

**Then (controller), push P1:** push `feature/modularize`, run `gh workflow run build.yml --ref feature/modularize`,
and wait for every job green. Record the run in `.superpowers/part6/gate-a3b-ci.txt`.

### Task 6: the carts leave every product

**Files:**
- Root: `package.json` (`retroplug.products`) and `CMakeLists.txt` (`:401-404`).
- `packages/retroplug/package.json`, `pnpm-lock.yaml`.
- `packages/retroplug/test/cli/cli.test.ts`, `test/cli/recorded-help.json`, `test/cli/recorded-index.json`; create
  `test/cli/cli-carts.test.ts` and `test/cli/recorded-help-carts.json`.
- `packages/retroplug/test/source-literals/no-cart-literals.test.ts`.
- `packages/native/test/engine-graph/{ScriptNodes.test.cpp,ProtocolNodes.test.cpp}`, `packages/native/cmake/tests.cmake`
  (the cart-goldens define).
- The pack-mode targets' lists: `packages/native/CMakeLists.txt` (`:220-235`, `:288-299`, `:444-456`),
  `packages/native/cmake/{plugin.cmake,cli.cmake}`; the runners' `MODE.product`
  (`packages/retroplug/scripts/{run-native-tests.mjs,run-ui-tests.mjs}`) and the CLI script's `cart_path` product.
- `packages/{risa,smsggdj}/package.json` (their stale labels).
- `packages/retroplug/test/script/shared-modules.test.ts` (`:114-125` builds the `packs-desktop` cli set).
- `packages/retroplug/test-native/render-baseline.test.ts` (the sync case's silent twin).
- Delete `packages/retroplug/test/script/bundle-no-zod-carts.test.ts`.
- `tools/sync-cli-to-bliptoaster.sh`, `cart-tests.json`, spec/06 (the products table).

- [ ] **Lists:** remove `bliptoaster`, `smsggdj` and `risa` from `dev`, `desktop`, `plugin` and `packs-host`, and
  delete `packs-desktop` and `packs-plugin` outright: once the carts leave, each equals `desktop` / `plugin`, and an
  equal list never gets its `RP_BUNDLE_PACKAGES_<list>` (`cmake/packages.cmake:2033` keys it on the first content-equal
  list), so leaving them would break the configure ("Decisions").
- [ ] **The pack-mode targets** build from `desktop` / `plugin` in this commit: `retroplug-host-packs`,
  `retroplug-ui-test-packs` (`retroplug_bundles(desktop)`), `retroplug_cli(retroplug-cli-packs desktop)`
  (`CMakeLists.txt:291`) and `retroplug-plugin-packs`. They share those lists' bundle sets, so drop any code that built
  a second set. `plugin-packs`' `EXCLUDE_FROM_ALL` (`plugin.cmake:117-124`) must not exclude
  `retroplug-app-modules-plugin`: check `cmake --build build -j$(nproc)` still builds the plugin's modules. The comment
  "its list differing from every other's" goes. The runners' `MODE.product` is `desktop` in both modes (the pack modes
  read `build/products/desktop`), and `cart_path` reads `desktop` in both. `typecheck-products.mjs` then checks
  `desktop`, `plugin` and `packs-host`; `retroplug-products-test`'s golden keeps its 17 rows (the targets are
  unchanged).
- [ ] **shared-modules:** the case at `:114-125` builds the `desktop` cli set instead of `packs-desktop` (its title,
  `describe("cli", "desktop")` and the `/products/desktop/...` paths), every assertion kept, and its "not the shell's"
  checks gain `/packages/risa/` and `/packages/smsggdj/` beside BlipToaster's and Mesen's. Whether `desktop` has a tree
  of its own under `build/products/` or is the dev list's (`packages.mjs:1680-1690`) decides the paths; read it.
- [ ] **Labels:** delete `"label": 22` from `packages/risa/package.json` and `"label": 23` from
  `packages/smsggdj/package.json` (a pack's script nodes take theirs at load). Run the halves build of both
  (`retroplug-risa-pack`, `retroplug-smsggdj-pack`) to confirm the tool needs none.
- [ ] **bundle-no-zod-carts:** delete it (`git rm`) and drop it from `cart-tests.json`. Its claim, that the shell's
  script bundle carries the carts' sync nodes, stops being true by design here; its no-zod half is held by Task 2's
  `build-pack-halves-carts` on the protocol halves the halves tool builds.
- [ ] **The sync render's silent twin:** `render-baseline.test.ts` gains a case that renders
  `trackfix/sync/transport-120bpm`'s spec with `transport: false` and asserts every sample of the output is zero (no
  song is loaded, `render-cases.ts:84-101`, so the case's sound can only be the sync node's bytes reaching the core). It
  is fixture-free, so CI runs it; it writes no golden entry. Its header line names it as the engine-level holder of a
  protocol node's `bytes` wire that the protocol rig's cart case held.
- [ ] **CMake:** `set(_rp_cart_packages bliptoaster smsggdj risa)` with a comment ("in no product: built only as the
  packs the tests load, until part 6 moves each out"), and the `foreach` (`:403`) gains it after `_rp_last_packages`, so
  `retroplug_pack` (`cmake/packs.cmake:420-423`) finds each package's dir. Then configure (`./build.sh` or `cmake -B
  build`) and read its output: `retroplug_check_product_lists` and `retroplug_check_shipped` pass.
- [ ] **The shell's dependencies:** the three carts move from `dependencies` to `devDependencies`; run `pnpm install`.
- [ ] **cli/cli split:**
  - Shell: `:21-32`'s expected index loses `risa-rom` and `bliptoaster-rom`; `:40-48` (risa-rom's help) moves to
    `cli-carts.test.ts`. The two tools' entries move verbatim from `recorded-help.json` to `recorded-help-carts.json`,
    and their two rows leave `recorded-index.json`. These records have no update variable; each move is a cut and
    paste, proven by `node -e` deep-equal against `HEAD`.
  - Carts: `cli-carts.test.ts` imports `../_cartPacks`, calls `commitCartCli()`, and asserts the two tools' summaries
    and help equal their records, with the index listing them after the shell's and the packages' tools. List it under
    `carts.risa.ts` and `carts.bliptoaster.ts`.
- [ ] **ScriptNodes:** the two order lists drop the carts (six types, labels 16 to 21, `names[21] ==
  "rp.lsdj.serial-out"`, the title "16 to 21").
- [ ] **ProtocolNodes:** delete the cart case (`:854-878`) and the carts' goldens reader (`:293-302`, falling back to
  the shell's goldens alone). Delete the rig's `bytes` stand-in (`:183`, the `io-<id>` node only that case wired), with
  a line in the rig's header saying no shell structure wires a system's `bytes`. Delete
  `RP_BUILD_GRAPH_CART_ROLE_GOLDENS_PATH` and the block that defines it (`tests.cmake:147-155`). The commit body names
  the holders of both halves ("Decisions": the sync render and its silent twin, `build-graph.test.ts:332, 483`;
  `dsp-*-sync*` and the carts' role goldens).
- [ ] **no-cart-literals:** the guard set adds the carts' ids, role kinds, node types, node prefixes (`rp.<cart>.`,
  beside `NODE_PREFIXES` at `:55`) and kit-format and integration ids (as `:60-66` reads the built-ins'), read from
  `cart-tests.json`'s carts, their package.json and pack.json files and their app halves, so the shell stays held
  against naming them. `projectConfig.ts`'s `"bliptoaster"` exception stays.
- [ ] **The sync script:** builds `retroplug-bliptoaster-pack` with the rest (`:36`). After copying `build/bin/packs`,
  it copies `build/packs/bliptoaster/<version>` (the version read from `packages/bliptoaster/pack.json`) to
  `$DEST_KIT/bin/packs/bliptoaster/<version>`. The comment says why.
- [ ] **Regenerate** (`node packages/retroplug/scripts/lib/packages.mjs`, then a configure). Check:
  - `src/generated/packages.ts`'s `PACKAGE_IDS` holds no cart;
  - `grep -c "rp.risa.sync\|rp.smsggdj.sync" packages/retroplug/src/generated/*.ts` is 0.
- [ ] **What must hold unchanged:**
  - `recorded-matrix-carts.json`, `build-graph-roles-carts.json` and `smsggdj-render-baseline.json` (no update variable
    is set; their tests pass);
  - `product-registrations.json` (`retroplug-products-test`: native types only);
  - `migrate-role-rename` (raw JSON, no cart registered).
- [ ] **Verify** (exit 0):
  - `./build.sh` (a fresh configure: no list is read empty), `cmake --build build --target retroplug-plugin-packs-vst3
    -j$(nproc)`, `pnpm typecheck`, `pnpm check:boundaries`
  - `pnpm test`, `pnpm test:native`, `pnpm test:native:packs`, `pnpm test:plugin`
  - `pnpm test:ui`, `pnpm test:ui:packs`, `pnpm test:cli-ts`, `pnpm test:cli-ts:packs`, `pnpm sdl:smoke`
  - The Mesen-free check of gate-a3a for `native` and `ui` (only cart files and `nes-bench` fail)
  - `node -e` over the root `package.json`: no list holds a cart
  - `build/bin/retroplug-cli --help` names neither `bliptoaster-rom` nor `risa-rom`, and with
    `RETROPLUG_PACK_PATH=$PWD/build/packs/risa/0.1.0` it names `risa-rom`
  - The consumers: `pnpm sync:bliptoaster`, then `/workspaces/bliptoaster/retroplug-cli/bin/retroplug-cli --help`
    names `bliptoaster-rom`, and `make -C /workspaces/bliptoaster test` exits 0 (the consumer's own suite; it writes
    only its gitignored `bin/`). Then `tools/sync-cli-to-bliptoaster.sh /workspaces/nesvj` (the second consumer of
    the script) and nesvj's own suite as its README runs it, exit 0; nesvj uses no cart tool, so this proves the sync
    still works there.
  - The cart goldens, run with their fixtures so a moved record cannot hide behind a skip: for every native slug in
    `cart-tests.json` and in both modes, `RETROPLUG_RESOURCES_DIR=/workspaces/resources RP_FAIL_ON_SKIP=1 pnpm
    test:native <slug>` and `... test:native:packs <slug>` (a loop; the files that skip for a reason other than a
    fixture, if any, are named in the commit body), and the UI cart files the same way with `test:ui` /
    `test:ui:packs`.

  `mesen-downstream` is expected red here (Task 7), and the carts' Reaper legs are broken until Task 11 (by hand only).
- [ ] **Commit:** `products: the carts leave every product list, and packs-desktop and packs-plugin go with them`

### Task 7: Mesen's goldens on Mesen alone (Mesen repo, branch `api-5`), and the pointer (controller)

**Files (Mesen repo):** `test/cli/construct-edit.test.ts`, create `test/cli/n8-fifo-routed.test.ts`,
`test/parity/{scenes.ts,blocks.ts,determinism.test.ts}`,
`README.md`, `AGENTS.md`, and the `test/parity/baseline/*.json` of the groups that move.

- [ ] **The SDK of Task 6:** in RetroPlug, `cmake --build build --target retroplug-sdk -j$(nproc)`. Then in
  `packages/mesen`:
  `RETROPLUG_SDK_ARCHIVE=/workspaces/cuttlefish/build/sdk/retroplug-sdk-linux-x64.tar.gz tools/fetch-sdk.sh
  /workspaces/cuttlefish/.superpowers/part6/sdk-6a3b`.
- [ ] **construct-edit:** the adopt at `:116-119` passes `roles: [{ kind: "mesen", config: { enableFm: true } }]`. The
  comment above says the case is Mesen's FM edit and its battery's SYNC OFF needs no sync role.
- [ ] **scenes.ts:** the dead `sync` path goes (`test/parity/scenes.ts:51-58`: its `setRoleConfig(id, "sms-sync", ...)`
  names a role the SDK no longer has, and every caller passes `false`: `blocks.ts:60`, `determinism.test.ts:47`). The
  parameter goes from `smsggdj()` and its two callers.
- [ ] **Run before re-recording:**
  `CC=gcc-13 CXX=g++-13 RP_PARITY_REQUIRE_TARGET=1 tools/ci.sh /workspaces/cuttlefish/.superpowers/part6/sdk-6a3b
  /workspaces/cuttlefish/.superpowers/part6/mesen-build-6a3b`. Write each failing parity group into
  `.superpowers/part6/t7-parity.txt`. Expected: at most `blocks-sms` and `blocks-gg`, the groups with baselines that
  boot smsggdj (`test/parity/blocks.ts:57-61`), which no longer get `rp.smsggdj.sync`. `determinism` has no baseline
  file (it compares a run with itself, `determinism.test.ts:44-60`), so it can only pass or fail, never be re-recorded:
  a failure there is a real determinism bug, reported. The NES groups are not expected to move (BlipToaster's roles
  place no node). **A NES group that moves, or any group outside these, is not re-recorded: the implementer stops, and
  the controller asks the user**, since by the cross-repo rule it is a real RetroPlug change to Mesen's audio.
- [ ] **Re-record `blocks-sms` / `blocks-gg` only, if they failed:** `RP_PARITY_UPDATE=1 RP_PARITY_ONLY=<case> ...` per
  moved case, as the README's "The parity tests" says. Then the run above without the variable must exit 0. If none
  moved, there is no baseline commit.
- [ ] **The emulated end of the N8 path, in Mesen's repo.** A new `test/cli/n8-fifo-routed.test.ts` (flat, SDK imports
  only, a battery-free ROM so no copy is needed): adopt `test/roms/bliptoaster.nes` with roles `mesen` `{ driveRealCart:
  true }` and `nes-n8-midi`, route host MIDI to it, stage notes and a long SysEx (longer than a MIDI event's inline
  data, so it takes the bytes path), render, and assert:
  - `getCoreTransportStats(id).droppedBytes` is 0;
  - every staged byte reached the ROM, read off the ROM's own state as `nes-core-bytes.test.ts:398` and
    `cli-midi-length.test.ts` read it.

  With the carts out of the SDK's CLI, this keeps the emulated end of what `retroplug-part6-goldens-test` held, through
  buildGraph's documents, in the repo that owns the FIFO. The cart side (`rp.n8.nes`'s pushes) cannot be read through
  the SDK today: the CLI's `rp.n8.nes` link is the real serial provider, and no SDK call reads what the node pushed.
  Task 14 records that as spec/07 work. Commit (Mesen repo): `A routed NES's N8 FIFO takes every byte, a long SysEx
  included`.
- [ ] **Docs:**
  - README:45-47: "The roles these tests see are Mesen's and n8's (`nes-n8-midi`), from the SDK's CLI; the cart
    packages' roles are their own repos' since RetroPlug's part 6."
  - AGENTS.md:66-70: the paragraph becomes "The goldens ride Mesen alone: the SDK's CLI links no cart (RetroPlug's part
    6). A cart repo's goldens ride this pack, so a change here that moves audio is re-recorded there too."
- [ ] **Commits (Mesen repo, by name):**
  - `The construct-edit FM case adopts Mesen's role alone`
  - `The parity scenes drop smsggdj's dead sync path, whose role the SDK no longer has`
  - `The smsggdj parity groups re-recorded with no sync node, as RetroPlug's SDK no longer links the cart` (only if a
    group moved; the body names each group)
  - `The goldens ride Mesen alone`
- [ ] **Then (controller):**
  1. `git -C packages/mesen push origin api-5` (a branch push runs no Mesen CI).
  2. In RetroPlug, `git -C packages/mesen log 04d5c00..HEAD` shows exactly the commits above.
  3. Commit `mesen: the pointer moves to api-5, its goldens re-recorded on Mesen alone`.
  4. The local `mesen-downstream` line of the gate script (with the Task 6 SDK) exits 0.
  5. Push P2 (Task 6 and this commit together), dispatch `build.yml`, and wait for every job green, `mesen-downstream`
     included.

### Task 8: the pack modes' own pack is Mesen alone

**Files:** `packages/retroplug/scripts/{run-native-tests.mjs,run-ui-tests.mjs}`,
`packages/retroplug/test-native/_packsPrelude.ts`, `packages/retroplug/test-ui/_packsPrelude.ts`, root `package.json`
(the `test:*:packs` build lists), `tools/run-cli-ts-tests.sh` (`:18-23`, `:36-55`), `tools/run-sanitizer.sh`
(`:126-130`), `packages/native/CMakeLists.txt` (`:220`, `:288-299`, `:444`), `packages/native/cmake/plugin.cmake`
(`:135`), `.github/workflows/build.yml` (`:120-153`).

- [ ] **Runners:**
  - `MODE.packs` becomes `["mesen"]` in both pack modes.
  - `BLIPTOASTER_PACK`, `BLIPTOASTER_VERSION` and `__BLIPTOASTER_PACK__` go: the routing carries every cart. Grep
    first; no test reads the define.
  - The pack-built check names Mesen alone.
  - The mode comments say "Mesen from RETROPLUG_PACK_PATH, the bundled lookup off; a cart test's cart from the path".
- [ ] **Scripts and targets:**
  - `test:*:packs` keep the three cart packs (Task 2) and drop nothing else.
  - `retroplug-cli-packs`' dependency loop (`:295`) builds Mesen's pack and the three carts'.
  - `run-sanitizer.sh` builds Mesen's alone (its pack run is `packless/live-load-audio`).
- [ ] **CLI script:** the header (`:18-23`) and install comment (`:36-40`) stop naming BlipToaster as the pack mode's
  pack.
- [ ] **CI and comments:** `build.yml`'s three step names become "... with Mesen and the carts loaded as packs" and its
  comment at `:120`; `plugin.cmake:135` and `native/CMakeLists.txt:220, 288, 444` say "the desktop's (the plugin's)
  list, loading Mesen and the carts as packs".
- [ ] **Verify** (exit 0): `pnpm test:native:packs`, `pnpm test:ui:packs`, `pnpm test:cli-ts:packs`, and
  `tools/run-sanitizer.sh` (its pack leg) if it runs in under 20 minutes here; else its configure and build lines alone.
- [ ] **Commit:** `test: the pack modes load Mesen alone, and each cart test its own cart`

### Task 8b: a fixture real cart holds the cart fan-out end to end, byte for byte

The user's choice: the end-to-end check that a real-cart node's bytes equal what an emulated FIFO accepted outlives
`retroplug-part6-goldens-test`, on the fixture console. It lands before Task 9 deletes that binary.

**Why not `rp.n8.nes` itself.** The N8's `RealCart` is registered for the `nes` platform alone
(`packages/n8/ts/consoles.ts:12`), which only Mesen's consoles register. The bytes it pushes go to an
`rp::n8::CartLink` from the device registry (`BuildGraphGoldens.test.cpp:258-270`'s `RecordingCart`, installed by
`installCart`), and the only emulated FIFO they are held against is Mesen's (`MesenNesSystem::acceptedBytes()`,
`:456-460`). So driving the N8 path needs Mesen's N8 emulation. The shell's half of the path is generic, though:
the `RealCart` registry (`ConsolesContribution.realCarts`, `packages/core/ts/consoles.ts:140-155`), the platform's
`realCartOptOut` field, `drivenCartSystem` and `buildGraph`'s fan-out of each protocol node's `midi` and `bytes` to
`cart-<id>` (`src/graph/buildGraph.ts:612-625`), and the planner. A fixture `RealCart` on the `fixture` platform
runs exactly that, with no n8 and no Mesen. n8's link keeps its own tests (`packages/n8/native/test`).

**Files:**
- `packages/native/test/packs/console-fixture/{ConsoleFixture.hpp,ConsoleFixture.cpp,pack.json,README.md,
  ts/consoles.ts,ts/app.ts,test/ConsoleFixture.test.cpp}`; create `console-fixture/FixtureCart.{hpp,cpp}` and add it to
  `console-fixture/CMakeLists.txt`.
- `packages/native/test/engine-graph/BuildGraphGoldens.test.cpp` (the shell binary's branch).
- `packages/retroplug/test/graph/build-graph-role-goldens.test.ts` and `test/graph/golden/build-graph-roles.json`.
- Any pure test that holds a whole `consolefix` role config (the grep below).

- [ ] **The fixture's native support** (the smallest the check needs):
  - **The emulated FIFO's log.** `ToneSystem` gains `acceptedMidi()` and `acceptedBytes()`: the bytes its `midi` and
    `bytes` inputs handed the core, each in arrival order, appended where `onMidi` and `pushCoreBytes` take them
    (`ConsoleFixture.cpp:133-242`, before parsing, so a byte the core ignores still counts as accepted, as the N8 FIFO
    counts its bytes). Each is capped at 65536 bytes, with a counter of the bytes past the cap, which a test asserts
    zero. They are read only after an Engine has stopped (the audio thread appends).
  - **The cart node** `rp.consolefix.cart` (`FixtureCart.cpp`, registered in `consolefixPackage()`'s `kTypes`,
    `ConsoleFixture.cpp:577`, and in `pack.json`'s `provides.nodeTypes`). It takes the same inputs as `rp.n8.nes`: a
    `midi` input and a `bytes` input (read `rp.n8.nes`'s descriptor in `packages/n8/native` for the exact port names and
    kinds, which `buildGraph` wires by name). It renders nothing and appends what each input carries to a process-wide
    log, filing each `midi` message as the system node does: one longer than `MidiEvent::kDataSize` goes under `bytes`
    (`SystemNode.hpp:405-409` hands it to `pushCoreBytes`), so the cart's two logs line up with the system's two by
    construction. The log is `rp::consolefix::fixtureCartLog()`: a mutex-guarded `{ midi, bytes }` pair with the same
    cap, and a `clearFixtureCartLog()`. One log per process, as `BuildGraphGoldens`' one `RecordingCart` serves the
    whole plan: a document places one cart at most (`drivenCartSystem`). In a pack's `.so` nothing reads it, and it
    stays bounded.
- [ ] **The fixture's TS: the `RealCart` is registered test-locally, never shipped.**
  - `ts/consoles.ts` gains only the TONE platform entry's `realCartOptOut: "driveRealCart"`, and `ts/app.ts`'s
    `CONSOLEFIX_ROLE` `parse` keeps `driveRealCart` when it is a boolean (and writes nothing when it is absent, so no
    existing config changes).
  - The fixture's consoles half does **not** register `realCarts`. Shipped, the cart would be committed by
    `_trackfix.ts:37` in 34 pure files and by the pack in every native and UI fixture run, and `drivesRealCartOf`
    drives on an absent value (`buildGraph.ts:166-180`). A configless system (`DirectGraph` in `stage-node-midi`, a
    raw-config model) would gain a cart, and a fixture system ahead of a NES would take the project's one cart from
    the N8.
  - With no `RealCart` for `fixture`, `drivesRealCartOf` answers "drives" but `drivenCartSystem` finds no cart for the
    platform, so nothing moves.
  - The `RealCart` `{ platform: "fixture", cartNode: "rp.consolefix.cart" }` is committed by the tests that need it:
    `build-graph-role-goldens.test.ts` commits it (`commitContributions([{ registry: realCartsRegistry, pkg:
    "consolefix", items: [...] }])`) before building its fixture row. `ConsoleFixture.test.cpp` needs none: its
    document is hand-built, and the C++ goldens plan the recorded document.
- [ ] **The golden row** (`build-graph-role-goldens.test.ts`, after its test-local `RealCart` commit), a new case
  `fixture/real-cart`, driven:
  - two fixture systems, both `trackfix.rpfix` ROMs with the provider's roles (`consolefix-midi`, `trackfix`,
    `trackfix-assets`, `trackfix-sync`);
  - slot 1's `consolefix` config is `driveRealCart: false`, slot 2's is `true`, so the first-in-slot rule places
    `cart-2`;
  - MIDI routed to both, so slot 2's `consolefix-midi` sends `midi` and its `trackfix-sync` sends `bytes` (the driven
    run plays the transport).

  Re-record: `RP_GOLDEN_UPDATE=1 pnpm test graph/build-graph-role-goldens`, then run without it. The diff is the new
  case and its document only, holding `cart-2` of type `rp.consolefix.cart` wired from
  `sys-2/consolefix-midi.midi` and `sys-2/trackfix-sync.bytes`. A pure assertion in the same file holds that wiring
  by name, so the golden cannot be re-recorded into a document without the fan-out.
- [ ] **The C++ check** (`BuildGraphGoldens.test.cpp`, the shell binary's branch, `#if !RP_TEST_MESEN_ROWS`):
  - `cartNodeIds` (`:273-286`) also takes `rp.consolefix.cart`.
  - In `plan`, before the run, `clearFixtureCartLog()`. After it, for a cart on a `ToneSystem`
    (`dynamic_cast<ToneSystem*>(e.findSystem(id))`), compare `fixtureCartLog().midi` with `acceptedMidi()` and
    `.bytes` with `acceptedBytes()`, each byte for byte (`std::equal` and equal sizes; on a mismatch, the first
    differing index and both bytes in the message). Both logs must be non-empty for the fixture row, so the row cannot
    pass on MIDI alone or on bytes alone (the driven run's routed MIDI fills `midi`, `trackfix-sync`'s metronome and a
    long SysEx in the driven stimulus fill `bytes`; if the driven stimulus sends no message longer than
    `MidiEvent::kDataSize`, the `bytes` side is the metronome's alone, which suffices). Then count the cart and add its
    bytes.
  - The `#else` that returns "is a part 6 row" (`:463-467`) answers this fixture cart, and still that message for
    any other cart type.
  - The role goldens' shell case (`:529-535`): `CHECK(roles.carts == 0)` becomes `CHECK(roles.carts > 0)` and
    `CHECK(roles.cartBytes > 0)`, with comments saying the fixture cart holds what the Mesen rows held. The plain
    goldens' `CHECK(goldens.carts == 0)` (`:524`) stays: no plain row drives a cart.
- [ ] **ConsoleFixture.test.cpp:** `acceptedMidi` / `acceptedBytes` record what `onMidi` and `pushCoreBytes` took, in
  order, and the cap's counter. `rp.consolefix.cart` on a hand-built document (a `midi` and a `bytes` source wired
  to it and to a TONE system) logs exactly what the system accepted.
- [ ] **README:** the cart node, the two logs, `driveRealCart`, why the fixture has a real cart (this task's "why"),
  and that no shipped half registers it (a test commits the `RealCart`).
- [ ] **Verify** (exit 0):
  - `cmake --build build --target retroplug-consolefix-test retroplug-engine-graph-test retroplug-consolefix-pack
    -j$(nproc)`
  - `node packages/retroplug/scripts/run-plugin-tests.mjs consolefix engine-graph-test`
  - `pnpm test graph`, `pnpm test`
  - `pnpm test:native` and `pnpm test:native:packs` (the pack's `.so` registers the new type)
  - `pnpm test:ui`, `pnpm test:ui:packs`, `pnpm test:cli-ts`, `pnpm test:cli-ts:packs` (the fixture loads everywhere)
  - Mutation check, by hand and reverted: make the fixture cart drop its first `bytes` byte, see the C++ case fail
    naming the index, and restore.
- [ ] **Commit:** `test: a fixture real cart holds a cart node's bytes to what its system's FIFO accepted, byte for
  byte`

### Task 9: `retroplug-part6-goldens-test` goes with its Mesen rows

**Files:** `packages/native/cmake/tests.cmake` (`:233-260`),
`packages/native/test/engine-graph/{BuildGraphGoldens.test.cpp,GraphDocs.hpp,NodeRig.hpp}` (whatever
`RP_TEST_MESEN_ROWS` gates: `BuildGraphGoldens.test.cpp:62, 165, 354, 456, 539-557`, `GraphDocs.hpp:63-65`),
`packages/retroplug/scripts/run-plugin-tests.mjs` (`:54`), root `CMakeLists.txt` (`:407-409`'s comment),
`packages/native/test/engine-graph/golden/product-registrations.json`, spec/07.

- [ ] **The products golden:** its `retroplug-part6-goldens-test` row leaves (`Packages.test.cpp:121-123` refuses a row
  whose product is gone). Re-record by name: `RP_PRODUCT_REGISTRATIONS_UPDATE=1 build/bin/retroplug-products-test
  "[packages-dump]"`, then run `retroplug-products-test` without it. The diff is that one row and nothing else.

- [ ] **Delete** the binary's definition and every `#if RP_TEST_MESEN_ROWS` block, with the defines only it read
  (`RP_BLIPTOASTER_ROM_PATH`, `RP_SMS_ROM_PATH`, and any other its grep finds). Then `grep -rn "RP_TEST_MESEN_ROWS\|
  part6-goldens" packages CMakeLists.txt scripts tools spec .github` is empty, except spec/07's history-free mention,
  which goes too.
- [ ] **What stays:** `BuildGraphGoldens` in `retroplug-engine-graph-test` (the shell's rows, the fixture console's).
- [ ] **What goes, and what still holds it.** The binary holds one check nothing else does: that a document which drives
  the N8 cart gives its cart node exactly the bytes its NES's real FIFO accepted, end to end through buildGraph's
  documents on a Mesen core (`BuildGraphGoldens.test.cpp:445-470, 550-559`: a `RecordingCart`'s pushes against
  `MesenNesSystem::acceptedBytes()`). What holds it after the binary goes, cart-free:
  - buildGraph's fan-out (what feeds `sys-<id>` also feeds `cart-<id>`): `build-graph.test.ts:476-517`;
  - the engine delivering one source's bytes to both an emulated node and an `rp.n8.nes` link, every byte the port
    carries: `HostIo.test.cpp:185-197` (`serialOutToCart`, on SameBoy);
  - the N8 link's own pushes and FIFO protocol: `packages/n8/native/test/{N8CartLink,N8Host,N8ReliableLink}.test.cpp`;
  - the combination, end to end through buildGraph's documents and byte for byte: Task 8b's fixture real cart
    (`rp.consolefix.cart` on the `fixture` platform, its pushes held to the fixture FIFO's accepted bytes in
    `retroplug-engine-graph-test`'s role goldens), the user's choice.

  - **the NES rows' planning on Mesen** (the 420 rows: the ten channels, the export-mode settings fields,
    `rp.n8.midi-to-fifo` into a NES): the documents themselves stay held in TS by the shell's goldens
    (`build-graph.json`, `build-graph-roles.json`); a real Mesen plans buildGraph NES documents in Mesen's own
    `test/cli` sessions (`app-play-nes`, `app-play-nes-channels`, `app-play-nes-mono`, `audio-levels-nes(-pins)`,
    `nes-capture-mix-drain`, `nes-core-bytes`) and its parity groups (`routing-split-nes`, `render-shapes-nes`,
    `edits-*-nes`). **The gap:** those plan a handful of NES shapes, not all 420 rows against the planner; nothing
    plans every golden NES document on Mesen after this task. The commit body says so, and spec/07 gains an entry
    (Task 14).

  What is not held in RetroPlug is only the N8-specific end, the NES FIFO behind `rp.n8.nes`, which is Mesen's and
  n8's to hold. The commit body names the four holders above.
- [ ] **spec/07:** the "Part 6" entry's sentence "`retroplug-part6-goldens-test` is deleted with its rows" goes.
- [ ] **Verify** (exit 0): `./build.sh`, `pnpm test:plugin`, `node packages/retroplug/scripts/run-plugin-tests.mjs
  engine-graph-test`.
- [ ] **Commit:** `test: retroplug-part6-goldens-test goes with its Mesen rows`

### Task 10: folded into Task 6

`packs-desktop` and `packs-plugin` go in Task 6, the commit that makes them equal `desktop` / `plugin`: deleting them
later would leave a configure in between that cannot run. The number is kept so the push plan's references hold.

### Task 11: the carts' Reaper legs and authors carry the cart pack

**Files:** `tools/author-sms-rplg.js`, `tools/author-risa-rplg.js`, create
`packages/retroplug/scripts/lib/nativeBundle.mjs` (the native runner's bundle step, shared), `run-native-tests.mjs` (it
calls the shared step), `tools/run-reaper-render.sh`, `tools/run-reaper-params.sh`, `tools/run-reaper-params.ps1`,
root `package.json` (the `reaper:sms-sync*`, `gg-sync*`, `risa-sync*`, `params-vrc7`, `win-params` scripts), spec/14.

- [ ] **The shared bundle step:**
  - Factor `run-native-tests.mjs`'s esbuild call into `nativeBundle.mjs`: the prelude, the product tree, the externals
    and the defines, with `__MODE_PACKS__` a parameter. The runner calls it unchanged in effect: its suites' counts are
    the same before and after.
  - The two authors build their bundles through it, with `__MODE_PACKS__ ["mesen", "<cart>"]`, and run the host with
    `RETROPLUG_PACK_PATH` set to the cart's staged folder.
  - Each script's npm entry builds `retroplug-<cart>-pack` and `retroplug-dev-packs` first.
- [ ] **The Reaper legs:** `run-reaper-render.sh` and `run-reaper-params.sh` / `.ps1` take `RP_CART_PACKS` (folders) and
  export it as `RETROPLUG_PACK_PATH` to Reaper. The `reaper:*` scripts of the five cart legs set it to their cart's
  staged folder and build the cart pack first.
- [ ] **spec/14:** the cart legs name their cart pack, and say they leave with the cart.
- [ ] **Verify:**
  - (exit 0) `node tools/author-sms-rplg.js` writes `build/sms.rplg.zip`; `node tools/author-sms-rplg.js
    resources/roms/smsggdj_v0_45.gg` writes `build/gg.rplg.zip`; `unzip -l` lists the ROM and the battery.
  - `node tools/author-risa-rplg.js` exits 0 or reports its missing risa ROM as before.
  - `pnpm test:native`: the same counts as before the factoring.
  - The Reaper legs themselves are by hand (spec/14); run `pnpm reaper:sms-sync` only if Reaper is set up here, and
    record which.
- [ ] **Commit:** `tools: the carts' Reaper legs and authors load the cart's in-tree pack`

**Then (controller), push P3:** push, dispatch `build.yml`, wait for every job green. The tip's commit is Mesen's SDK
pin (Task 12).

### Task 12: Mesen 0.2.0 (Mesen repo `api-5`, then the controller)

**Files (Mesen repo):** `sdk.json`, `pack.json`, `package.json`, `README.md` (its "Cutting a release" if it names a
version).

- [ ] **Pin:** `sdk.json`'s `commit` becomes the full hash of P3's tip, whose `build.yml` run is green (its SDK artifact
  is what the release builds against).
- [ ] **Version:** `pack.json` and `package.json` `version` become `0.2.0`. `apiLevel` stays absent from `pack.json`;
  CMake stamps it (5).
- [ ] **Verify locally:** fetch that commit's SDK artifact (`gh run download <run> -n retroplug-sdk-linux-x64`, into an
  empty folder under `.superpowers/part6/sdk-p3/`), then:
  `RETROPLUG_SDK_ARCHIVE=<it> tools/fetch-sdk.sh .superpowers/part6/sdk-0.2.0` and
  `CC=gcc-13 CXX=g++-13 RP_PARITY_REQUIRE_TARGET=1 tools/ci.sh <sdk> <build>` exit 0. The staged folder is
  `build/packs/mesen/0.2.0` (the folder follows `pack.json`).
- [ ] **Commits (Mesen repo):** `Pin the SDK of RetroPlug's part 6a-3b` (sdk.json); `Mesen 0.2.0` (the versions).
- [ ] **Then (controller), as part 5c's Task 2:**
  1. Push `api-5`.
  2. `gh workflow run ci.yml -R tommitytom/RetroPlug-mesen --ref api-5 -f dry_run=true` and wait for it green: four
     `pack` legs with LTO, signing and the `release` job's four archives. Dispatch once only: two dispatches on one ref
     cancel each other.
  3. `git -C packages/mesen push origin api-5:main` (a fast-forward from `04d5c00`) and its run green.
  4. Tag `v0.2.0` on that commit and push the tag. The release run publishes "Mesen 0.2.0" with four archives.
  5. Record the run ids, asset names, sizes and SHA-256s in `.superpowers/part6/mesen-0.2.0-assets.txt`.

### Task 13: the index lists Mesen 0.2.0 (index repo, controller)

- [ ] `git -C /workspaces/retroplug-packs fetch origin && git -C /workspaces/retroplug-packs switch -c add-mesen-0.2.0
  origin/main`.
- [ ] Download the four release archives into a new, empty folder `.superpowers/part6/mesen-0.2.0/`. Run
  `node tools/fields.mjs <archive>` on each; all four must print the same `provides`, `romRules` and `roms` (none).
- [ ] Add version `0.2.0` to `packs/mesen.json` after `0.1.1`. It takes `apiLevel` 5, the four `archives` (`url`,
  `sha256`, `size`) and the printed fields. `0.1.0` and `0.1.1` stay unchanged: a level 4 build still finds them, and a
  level 5 client skips them by `apiLevel`.
- [ ] `npm test`, and `node tools/check.mjs <origin/main's packs, extracted with git archive into an empty folder>
  packs` (exit 0 each; the check downloads and compares).
- [ ] Commit `Mesen 0.2.0: API level 5`, push the branch, and open the PR "Mesen 0.2.0". Its body says what changed and
  that the check compares the fields with the archives. As PRs #1 and #3, it carries no attribution line. Wait for its
  `check` green, then `gh pr merge --merge` (pre-approved). Wait for the publish run green. Record both in
  `.superpowers/part6/index-pr-6a3b.txt`.

### Task 14: RetroPlug follows: the pointer, the live workflow and the docs

**Files:** `packages/mesen` (controller), `.github/workflows/pack-index-live.yml`, spec/00, 02, 06, 07, 08, 14, the part
6 design, the loading design.

- [ ] **Pointer (controller):** `packages/mesen` moves to `v0.2.0`. `git -C packages/mesen log <Task 7's tip>..v0.2.0`
  is Task 12's two commits. Build `retroplug-mesen-pack`, check that `build/packs/mesen/0.2.0` exists (a stale `0.1.1`
  folder beside it is removed: `tools/build-mesen-all-consoles.sh:84` takes the first folder it finds), and run `pnpm
  test:native:packs`, `pnpm test:ui:packs` and `pnpm test:cli-ts:packs` (exit 0 each). Commit `mesen: the pointer moves
  to v0.2.0`.
- [ ] **The live workflow (implementer):**
  - `MESEN_TAG: v0.2.0` (`pack-index-live.yml:51`).
  - The install grep (`:110`) becomes `grep -q "mesen 0.2.0 installed"`.
  - The for-rom check (`:107-108`) stays.
- [ ] **spec/07, two new work entries:**
  - **"The cart side of the N8 path outside RetroPlug":** an SDK-visible recording `CartLink` (an env-selected fake
    provider in the CLI, and an accessor for what `rp.n8.nes` pushed), so Mesen's `n8-fifo-routed` can hold the cart
    node's pushes against the FIFO it already holds. Linked from Task 7's and Task 9's notes.
  - **"No test plans every golden NES document on Mesen":** Task 9's gap, with the Mesen sessions that plan a subset.
- [ ] **spec/07:** delete "The live index proof waits on Mesen 0.2.0", both its checklist line and its entry; the
  workflow change is the commit that finishes it. Part 6's entry says 6a is built. The next work is 6b (BlipToaster's
  repo), with the dev standalone's missing carts until 6d.
- [ ] **Docs:**
  - spec/00: the package layout; the carts are in-tree packs in no product.
  - spec/02: the cart packs beside the fixture packs.
  - spec/06:
    - the products table without `packs-desktop` / `packs-plugin`;
    - the cart routing (`cart-tests.json`, `cartTests.mjs`, `_cartPacks.ts`);
    - the downstream rule's part 6 sentence: Mesen's goldens ride Mesen alone;
    - a dev standalone gets a cart as a development pack (`build/packs/<id>/<version>` in Settings > Packs).
  - spec/08: the labels (Task 4 did the table; check).
  - spec/14: the Reaper cart legs (Task 11 did them; check).
  - The part 6 design: status "6a is built", and section 5's `Built:` notes (the labels moved, the rig's cart case went,
    the two lists deleted).
  - The loading design's road: part 6's 6a.
- [ ] **Commits:** `ci: the live index proof installs Mesen 0.2.0` (workflow and spec/07) and `docs: part 6a is built:
  the carts are in-tree packs in no product, Mesen 0.2.0 is live`.
- [ ] **Then (controller), push P4:** dispatch `build.yml`, and wait for every job green. The live workflow runs on its
  push trigger (the file changed). Wait for it green on all four platforms. If it is red, its spec/07 item comes back
  in the fix's place, and the gate is not passed. Record both in `gate-a3b-ci.txt`.

## Gate A6-3b

`.superpowers/part6/gate-a3b.sh`: gate-a3a.sh's lines, with its names, log folder and SDK folder renamed `3b`, plus:

```bash
# No product list names a cart.
run no-cart-products node -e '
	const lists = require("./package.json").retroplug.products;
	const carts = Object.keys(require("./packages/retroplug/scripts/cart-tests.json").carts);
	const bad = Object.entries(lists).flatMap(([n, l]) => l.filter((p) => carts.includes(p)).map((p) => `${n}: ${p}`));
	if (bad.length) { console.error(bad.join("\n")); process.exit(1); }'
# The SDK's CLI links no cart tool, and loads one from its pack.
run sdk-cli-no-carts bash -c '! "$0/bin/retroplug-cli" --help | grep -q "bliptoaster-rom\|risa-rom"' "$sdk"
# risa requires the nes platform, and the SDK's bin/ has no packs/ beside it, so Mesen goes on the path too.
mesen_ver="$(node -p 'require("./packages/mesen/pack.json").version')"
run sdk-cli-cart-pack bash -c 'RETROPLUG_PACK_PATH="$PWD/build/packs/mesen/$1:$PWD/build/packs/risa/0.1.0" \
	"$0/bin/retroplug-cli" --help | grep -q risa-rom' "$sdk" "$mesen_ver"
# The cart goldens with their fixtures, in both modes, so a moved record cannot hide behind a skip.
for mode in "" ":packs"; do
	for slug in $(node -p 'const j = require("./packages/retroplug/scripts/cart-tests.json");
		[...new Set(Object.values(j.carts).flatMap((c) => c.native))]
		.map((p) => p.replace(/^.*\/test-native\//, "").replace(/\.test\.ts$/, "")).join(" ")'); do
		run "cart-fx${mode}-${slug//\//-}" $fx pnpm test:native$mode "$slug"
	done
	for slug in $(node -p 'const j = require("./packages/retroplug/scripts/cart-tests.json");
		[...new Set(Object.values(j.carts).flatMap((c) => c.ui))]
		.map((p) => p.replace(/^.*\/test-ui\//, "").replace(/\.test\.ts$/, "")).join(" ")'); do
		run "cart-fx-ui${mode}-${slug//\//-}" $fx pnpm test:ui$mode "$slug"
	done
done
# Every cart's pack builds and archives.
run cart-packs cmake --build build --target retroplug-bliptoaster-pack-archive retroplug-smsggdj-pack-archive \
	retroplug-risa-pack-archive -j"$(nproc)"
# Mesen 0.2.0 is what the tree points at.
run mesen-tag bash -c 'test "$(git -C packages/mesen describe --tags --exact-match)" = v0.2.0'
```

Every line exits 0, as do the Mesen-free checks (only cart files and `nes-bench` fail without Mesen). A cart file that
skips with the fixtures present for a reason other than a fixture (none is known) is named in the gate's notes, not
waved through.

**CI:**
- `build.yml` green on P1's, P2's, P3's and P4's tips, `mesen-downstream` included (on `api-5` at P2 and P3, on
  `v0.2.0` at P4).
- Mesen's dry run, its `main` run and the `v0.2.0` release run green.
- The index PR's check and its publish run green.
- `pack-index-live.yml` green on all four platforms, installing Mesen 0.2.0.

## Open questions

None blocking. Settled: the end-to-end real-cart check survives `retroplug-part6-goldens-test` on a fixture real cart
(the user, 2026-12-09; Task 8b). One fact is settled by running, not by reading: whether `rp.smsggdj.sync`'s absence
moves Mesen's `blocks-sms` and `blocks-gg` goldens (Task 7 records it either way). One risk stops the
plan by design: if Task 2's cross-origin proof fails, the pack table's ordering across the bundled and path origins
needs a fix first.
