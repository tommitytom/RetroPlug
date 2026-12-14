# Downloadable packs, part 6: cart code moves out

**Status (2026-12-11):** 6a is built: 6a-1 ([its plan](downloadable-packs-part6a1-plan.md)), 6a-2, pack-carried ROMs
([its plan](downloadable-packs-part6a2-plan.md)), 6a-3a, the fixture tracker cart and the shell's tests off the carts
([its plan](downloadable-packs-part6a3-plan.md)), and 6a-3b, the carts out of every product and Mesen 0.2.0 ([its
plan](downloadable-packs-part6a3b-plan.md)). 6b (BlipToaster) is built, as 6b-1 ([its
plan](downloadable-packs-part6b1-plan.md)) and 6b-2 (section 6). 6c-1 (smsggdj readied to move, section 7;
[its plan](downloadable-packs-part6c1-plan.md)) and 6c-2 (smsggdj in its own public repo, in the index, section 7;
[its plan](downloadable-packs-part6c2-plan.md)) are built. 6d-1 (risa readied to move, section 8; [its
plan](downloadable-packs-part6d1-plan.md)) is built, and 6d-2 (risa in its own public repo, in the index, section 8;
[its plan](downloadable-packs-part6d2-plan.md)) is built: part 6 is built.

Part 6 of [the loading design](downloadable-packs-loading-design.md)'s road: the cart integrations that ride Mesen's
platforms (BlipToaster, smsggdj and risa) leave RetroPlug's binaries and its tree, and reach users as packs from the
index. Part 2 moved the Mesen core out ([its design](downloadable-packs-part2-design.md)), part 3 built the SDK a pack
repo builds against, part 4 the signed index and installer, and part 5 the resolution that finds the pack a ROM or a
project needs ([its design](downloadable-packs-part5-design.md)); this part is the first real use of part 5's cart
rules and set installs. It is built in four milestones: 6a (the groundwork in RetroPlug, and Mesen 0.2.0), 6b
(BlipToaster), 6c (smsggdj) and 6d (risa). The survey behind it is `.superpowers/part6/survey.md`.

## Where things stand (2026-12-09, after part 5)

- **The shipped products link the three carts but no Mesen** (`package.json` `retroplug.products`: `desktop` and
  `plugin`). The carts are dormant until Mesen is installed: their ROM providers answer only `nes`, `sms` and `gg`,
  which only Mesen's consoles register. Installing Mesen lights them up with no further install.
- **All three are TypeScript only.** BlipToaster already builds as a pack (M5c, `retroplug_pack(bliptoaster
  TS_HALVES)`), for the test pack modes only. smsggdj's halves import only contract modules and should build as a pack
  unchanged. risa's do not: its app half value-imports `@retroplug/dsp/kitJobs`, `/chain` and `/pack`, its halves reach
  tracker's `nes/font` and `nes/chrImage`, and its cli half imports `@retroplug/n8/bridge` and dsp's root.
- **The Pico box runs BlipToaster's MIDI policy** (`rp.bliptoaster.midi-policy`, a device script pack) in its built-in
  plan, as do the plan exporter, the device check and four C++ tests. The node is a plain MIDI filter (it drops what
  `rp.core.midi-filter` drops with `polyAftertouch`, `channelAftertouch`, `systemCommon` and `realtime`); nothing in it
  is BlipToaster's.
- **The SDK cannot build a protocol half out of tree**: it ships `@retroplug/core` as declarations only, and dsp's kit
  chain and n8's bridge not at all. It does ship tracker's source, `nes/*` included.
- **About 90 RetroPlug test files ride the carts**, many of them shell tests (tracker catalogs, working songs, recents,
  the action-cycler rows, render) that use a cart only because it was there. Four of the five render-baseline cases CI
  runs are smsggdj songs. Mesen's parity goldens ride the carts' roles too, through the SDK's CLI, which is built from
  `desktop`.
- **Saved projects name a built-in package by its id** (`provenance.ts`), so a pack's id must equal today's package id
  for the Missing Packs offer to find it: `bliptoaster`, `smsggdj`, `risa`. Node types are not stored in projects.
- **The repos:** BlipToaster's ROM repo is the user's, MIT, and private; its CI already
  builds the six ROM variants (`make all-mappers`) and tracks no `.nes` in git. smsggdj's upstream
  (`little-scale/smsggdj`, MIT) and risa's (a source snapshot with no licence) are not the user's.

## Decisions (the user, 2026-12-09)

- **Where the packs live**: BlipToaster's in its ROM's repo, in a `retroplug/` folder; smsggdj and risa in repos of
  their own (`tommitytom/RetroPlug-smsggdj`, `tommitytom/RetroPlug-risa`), with the pack at the root as
  RetroPlug-mesen's is. All three move in part 6.
- **bliptoaster goes public** at its first pack release, after its README says which RetroPlug features it relies on
  are not yet released, and after a pass over its history (superseded for BlipToaster by section 6's first paragraph: it
  stays a private dev pack).
- **Download-only**: no cart is bundled with RetroPlug; part 5's offers (the Suggested Pack row, set install, the
  Missing Packs notice) are how users find them (superseded for BlipToaster by section 6's first paragraph: it stays a
  private dev pack).
- **The MIDI policy moves to the n8 package** as `rp.n8.midi-policy`, since it is the box's policy for any cart.
- **A pack's node types carry its id**: `rp.<pack id>.*`, held by the pack build and the loader; `rp.sms.sync`
  becomes `rp.smsggdj.sync`.
- **Mesen's goldens are re-recorded on Mesen alone**, once; each cart repo holds the goldens of its own roles over
  Mesen.
- **The shell's tests that ride a cart are rewritten** on LSDj and mGB, and on a small fixture tracker cart where those
  cannot cover a case.
- **The carts leave RetroPlug's tree entirely**: no submodules; a downstream job per cart in `build.yml`.
- **The BlipToaster pack carries its ROMs**, built by its CI, never committed.
- **Approach C for what a cart imports**: a stateless library is bundled from the SDK's source; a stateful or
  native-backed service is a contract module the host provides.

## 1. Names (6a)

- **The prefix rule.** A pack's node types (native, protocol, script) must begin `rp.<pack id>.`. The halves tool
  refuses a pack whose declared or registered types fall outside it, and the loader refuses the same at load, as it
  refuses a clash today. Built-in packages are held to it by the generator, with the shell's node packages (`core`,
  `dsp`, `host-io`) and `rp.midi.*` as today's exceptions. *Built:* the one exception is core's `rp.midi.route`, the
  only declared type outside its package; script packs are held with none, and native built-in types are named in C++
  where no check reads them, so three outside their package id stay held by `product-registrations.json` alone.
- **`rp.sms.sync` becomes `rp.smsggdj.sync`.** Its goldens, span labels and spec text follow; no project migration is
  needed, since projects do not store node types.
- **`rp.bliptoaster.midi-policy` becomes `rp.n8.midi-policy`**, moved with its source into `packages/n8` and still
  built as a device script pack, so the box goes on proving that path. The Pico plan (`pico/n8-host/plan.json`,
  `plan.cmake`), the plan exporter, the device check, the descriptor golden, `retroplug-mqjs-run-gc`'s case and the
  four C++ tests follow. *Built:* it is a script pack of the n8 package (script pack `n8`, so the box's boot line says
  `pack n8`), and every product listing n8 registers it. `rp.controller.session` also became `rp.launchpad.session`,
  being outside launchpad's prefix.

## 2. What a cart imports (6a)

- **Bundled from the SDK's source** (the `PACK_BUNDLED` route M5c built): `@retroplug/core`'s node API (`defineNode`,
  `register`, `clock`, `ports`, `settingsSchema`), which a protocol half bundles, and tracker's `nes/font` and
  `nes/chrImage`. The SDK stages their source beside the declarations it ships today.
- **Contract modules** (the host provides one instance): the kit-compile jobs (`@retroplug/dsp/kitJobs`, which drives
  native compiles) and the N8 bridge (`@retroplug/n8/bridge`, which holds the link). Whether `dsp/chain` and
  `dsp/pack` are pure enough to bundle or must follow `kitJobs` is the plan's to read and decide by the same rule.
  *Built:* `kitJobs` and `chain` are contracts (the host's native vocabulary, which a pack's frozen copy would hold
  against a newer host), `pack` is bundled (arithmetic, no imports), and `nes/types` is bundled too (risa
  re-exports it with `export *`). The contracts are a new list, `PACK_IMPORTS`, and the SDK stages core's and dsp's
  sources whole, declaring `NODE_API`. The approach C proof is the out-of-tree fixture pack
  `tools/fixtures/approach-c-pack`, built and run by `mesen-downstream`.
- **`NO_SLOT_REASON`** moves to `@retroplug/dsp/kitContract`, as M5c moved BlipToaster's.
- **`RP_API_LEVEL` goes from 4 to 5**, since the contract list grows. Mesen republishes at level 5 (section 5).

## 3. Pack-carried ROMs (6a)

- **`pack.json` gains an optional `roms` list**, one entry per ROM: `{ "file": "roms/bliptoaster-vrc6.nes", "name":
  "BlipToaster (VRC6)", "license": "MIT", "licenseFile": "roms/LICENSE" }`. Native ignores unknown members, so this
  needs no API bump.
- **No ROM is committed.** A cart repo's CI builds its ROMs, and its pack build stages them into `roms/`; the pack
  build fails when a listed ROM was not built, refuses a path outside the pack, a missing licence file and a file over
  4 MiB. The `.rppack` carries the built files, so the index's SHA-256 covers them; the index repo's check repeats the
  pack build's checks on the archive.
- **From Installed Packs.** *Built:* the submenus sit beside Load..., Add Instance and Replace Instance (each stays a
  one-press action), as `Load From Installed Packs`, `Add From Installed Packs` and `Replace From Installed Packs`; the
  copy folder is the packs data root's sibling, and the copy name runs `<name>`, `<name>-<version>` and
  `<name>-<version>-2` to `-9` before a pick is refused. Load..., Add and Replace gain a submenu listing each installed
  pack's ROMs by name, grouped by pack, with the ROM's licence; it appears only when some installed pack carries one.
  Picking a ROM copies it to `<user data>/roms/<pack id>/` and loads the copy, since a `.sav` and a project are written
  beside the ROM, and a pack update replaces its folder. An existing copy is never overwritten: a changed ROM from a
  newer version is copied beside it under a versioned name (`bliptoaster-vrc6-0.2.0.nes`), so a project keeps the ROM it
  was made with.
- **`retroplug-cli pack roms [<id>]`** lists the installed packs' ROMs with their paths and licences.
- **Licences**: a ROM's licence shows in the submenu and in the install confirm beside the pack's own. *Built:* an
  index version carries `roms: [{ name, license }]` for the confirm, which the index check holds equal to the archive's
  `pack.json`.
- **Not here**: ROMs from the index without a pack, and ROMs that cannot be redistributed (risa's), which a pack does
  not carry.
- **The template's convention**: a pack inside another project's repo lives in `retroplug/` (`retroplug-cli pack new`
  scaffolds there when run inside an existing repo); a dedicated pack repo keeps it at its root. *Built:* the in-repo
  layout omits the template's `.github/`, and the output says what CI job to add.

## 4. The fixture tracker cart and the shell's tests (6a)

- **A fixture tracker cart** beside `consolefix-cart`, built from RetroPlug's own fixtures: a second tracker
  integration (a song catalog, a working song, recents, an asset list with action-cycler rows) on `consolefix`, enough
  for the shell's tests to keep a non-Game Boy integration and for render-baseline's fixture-free CI cases to stay at
  five.
- **The shell-subject tests that rode a cart** are rewritten on LSDj, mGB or the fixture cart, by part 3b's rule ("No
  RetroPlug test depends on an outside console pack"). The cart-subject tests (a cart's sav codec, its catalog, its
  roles, its CLI tool) stay with their package and leave with it.
  *Built (6a-3a):* the cart is `trackfix`, a TS-only pack on the fixture console (the console's tracker flag gives it a
  boot latch, a play toggle and a battery the core never writes); its songs live in work RAM, as smsggdj's do, and its
  play gate is its own (RAM byte 1). Cart-only test files stay where they are, beside their carts, and
  `packages/retroplug/scripts/cart-tests.json` lists every test that rides a cart, held by a test, so 6b to 6d delete
  a cart's tests by reading one list. The render baseline's five CI cases are four trackfix ones and the SGB jingle,
  and the kit goldens' NES DMC cases are keyed `nes-dmc` (risa's own render rows are a cart file).
- **`retroplug-part6-goldens-test` is deleted** with its `BuildGraphGoldens` Mesen rows; `retroplug-products-test`'s
  golden moves as the product lists change. *Built (6a-3b):* a fixture real cart on the fixture console holds the
  shell's real-cart path (a cart node's bytes equal what its system's FIFO accepted, byte for byte); the N8-specific end
  is Mesen's, and the SDK-visible recording `CartLink` it would need is a spec/07 item.

## 5. The carts become packs, and Mesen 0.2.0 (6a)

- **bliptoaster, smsggdj and risa leave the `desktop`, `plugin` and `dev` lists** and build as in-tree packs
  (`retroplug_pack(... TS_HALVES)`), staged where the test pack modes find them. No product links a cart; the SDK's CLI
  loses them once.
- **Mesen 0.2.0**: built against the level 5 SDK, its goldens re-recorded on Mesen alone by the cross-repo rule (a
  Mesen branch against the SDK of this RetroPlug change, proven by `mesen-downstream`, then the pin bump and the
  merge), released, and its index entry merged by the user. The live workflow moves to 0.2.0. 0.1.x stays in the index
  for older builds; a level 5 build refuses it, and the index's `apiLevel` keeps a level 5 client from offering it.
  *Built (6a-3b):* the carts left the lists in one commit, and `packs-desktop` and `packs-plugin` went with it, folded
  into `desktop` and `plugin`; the cart packs build in-tree (`retroplug-<cart>-pack`) and load for their cart tests
  only, by the routing in `cart-tests.json`; the carts' span labels moved after LSDj's and Launchpad's; the carts'
  Reaper legs and authors load the cart's pack. Mesen's goldens did not move when the carts left. Mesen 0.2.0 is at API
  level 5 (`v0.2.0`), and the live workflow installs it.
- **Between 6a and 6d** a RetroPlug build has no carts and the index does not list them yet. Nothing is released from
  `main` in that window.

## 6. BlipToaster (6b)

**Decided during 6b-2** (the user, 2026-12-10): BlipToaster stays private, and so may other development carts (nesvj
among them). A private cart is a **dev pack with no index**: its repo keeps the pack in `retroplug/` and its own CI
builds and tests the `.rppack` (with an optional scheduled check against RetroPlug's newest green SDK); the user
installs it with Settings > Packs > Install from File, or lists a local build under Development Packs. It gets no public
release, no index entry and no downstream job in RetroPlug's CI (RetroPlug is public, and its logs would expose the
cart). RetroPlug still deletes the in-tree package. The live workflow's first cart-rule check moves to smsggdj (6c).
The text below is the design as it stood before this decision; where they differ, this paragraph wins.

**Decided after the 6b survey** (`.superpowers/part6/survey-6b.md`; the user, 2026-12-10): 6b is two milestones.
6b-1, in RetroPlug, readies the move: the CLI SDK gains a headless menu model (a pack repo tests the instance menu its
ui half contributes, composed as the user sees it), so BlipToaster's menu tests move nearly as written; the NES DMC kit
format becomes tracker's (`@retroplug/tracker/nes/dmcKitFormat`, `PACK_BUNDLED`), which risa registers as `risa` and
BlipToaster as `bliptoaster`, so `bliptoaster-rom` no longer needs risa's pack; the shell coverage only BlipToaster
gave (the action-cycler's Fonts leg, and the shell's parts of its parameter-map, role and store tests) moves onto
`trackfix` and the fixtures; and BlipToaster's own tests are rewritten in the SDK-only form (`retroplug-cli`,
`pack:bliptoaster/*`, `pack:mesen/*`) while still in the tree. 6b-2 moves the folder, builds its CI and release, and
does the public steps (superseded by the first paragraph: the repo stays private, so there are none).

*Built (6b-1):* the menu model is the SDK's `menuModel(session)`, over a third host of the CLI's module set
(`rp:menu`) that the SDK imports by name; tracker's `nes/dmcKitFormat` is a factory each NES cart registers under its
own id (`risa`, `bliptoaster`), and the kit goldens compile through it; nine shell properties BlipToaster's tests alone
had held (a direct `rolesForRom` derive and a field derived on load, a duplicate of a patched ROM, the menu's asset-ROM
cache, an asset-only tracker's missing Songs, the UI host's staging seam, Export closing the menu, the lane budget, and
a pack row inserted live in the rendered menu) are held on test-local roles and trackfix, which gained a settings
cycler and a Reset row; the moved tests read a booted system's image back (PRG and CHR), so the bake's byte equality
survived; `pack.json` has its cart rule, held to `romDetect.ts`.

*Built (6b-2):* BlipToaster's pack is a private dev pack in its own repo, which builds, tests and releases it
(privately); the user installs it from its file. RetroPlug deleted `packages/bliptoaster`, and
`tools/bliptoaster-pack.sh` builds the pack from a local checkout (`BLIPTOASTER_REPO`) for RetroPlug's dev tools. There
is no index entry, no downstream job and no live-workflow step.

**In the bliptoaster repo**, a `retroplug/` folder in the template's shape: `pack.json`, `package.json`, the app, ui
and cli halves (`bliptoaster-rom` goes with it), `sdk.json`, `mesen.json` (the Mesen release its tests run on),
`tools/ci.sh` and `test/cli` with the cart-subject tests moved from RetroPlug.

- **`pack.json`**: id `bliptoaster`; `requires.platforms: ["nes"]`; a cart rule, `.nes` with the marker
  `bliptoaster` at 0x10 (the bytes `romDetect.ts` reads), held to `romDetect.ts` by a test as Mesen's rules are held to
  its detectors; `roms`, the six variants (base, VRC6, VRC7, S5B, N163, MMC5).
- **CI**: the existing job builds the ROMs; a pack job builds the pack against `sdk.json`'s SDK and tests it with the
  `mesen.json` release (`retroplug-cli --pack <mesen> --pack <bliptoaster> test`). A `v*` tag releases the `.rppack`
  and the six ROMs as plain assets from that one build. One archive serves every platform (the pack is TypeScript
  only), listed under all four in the index.
- **Before it goes public**: a note near the top of the README that the RetroPlug features it relies on (NES through
  the Mesen pack, the N8 bridge, the BlipToaster pack and its `bliptoaster-rom` command) are in RetroPlug's
  development branch and not in a release yet, with a spec/07 item to remove the note when a release carries them; a
  pass over the history; then the user makes the repo public, or tells the agent to. Its AGENTS.md path to
  `romDetect.ts` is corrected.
- **The index**: a `bliptoaster` entry, as a PR the user merges.
- **RetroPlug**: `packages/bliptoaster` is deleted. A `bliptoaster-downstream` job in `build.yml` checks the repo out at
  a pinned commit, builds its ROMs and runs its pack CI against the run's SDK and the pinned Mesen. The live workflow
  runs `pack for-rom` on a BlipToaster ROM and expects `bliptoaster matches ... as its cart` with the set `mesen` and
  `bliptoaster`, then installs `bliptoaster` and finds both loaded: the first live use of a cart rule and a set
  install. `tools/sync-cli-to-bliptoaster.sh` and the repo's harness tests keep their prebuilt CLI; moving them onto
  the SDK is a spec/07 item.

## 7. smsggdj (6c)

`tommitytom/RetroPlug-smsggdj`, the pack at its root, the same shape as 6b without `roms` (the ROM is little-scale's
to publish). Its rule: `.sms` and `.gg` with `find "SMSGGDJ"` within the first 0x8000 bytes (the text `smsSync.ts`
reads), held to its detector by a test; `requires.platforms: ["sms", "gg"]`. Its protocol half registers
`rp.smsggdj.sync`. Its tests use the MIT smsggdj fixtures with their licence beside them, and its goldens of the
`sms-sync` role over Mesen are recorded there. RetroPlug deletes `packages/smsggdj`, adds `smsggdj-downstream`, and the
live workflow checks its rule.

**Decided after the 6c survey** (`.superpowers/part6/survey-6c.md`; the user, 2026-12-10): 6c is two milestones, as 6b
was. 6c-1, in RetroPlug, readies the move:

- **The SDK serves the node API and `NodeRig` to tests**, and a test may import a pack's protocol half
  (`pack:<id>/protocol`), so smsggdj's node unit tests move as written and risa's can follow. The SDK's `DirectGraph`
  gains `setPipeline`, for the sync tests' negative control and the drift test.
- **The shell paths only smsggdj's tests held move onto trackfix**: it gains a busy byte (`isBatteryBusy`) and a drift
  byte its playback rewrites (`isPlaybackDrift`), and a case loads a row onto a cart already holding its twin. The two
  `writeSram` cases become a shell file of their own on mGB.
- **smsggdj's tests are rewritten in the SDK-only form** while still in the tree. A file whose shell flow a trackfix
  twin already holds, and whose cart content a moved test holds, is not carried over; the coverage review checks each
  one.
- **`pack.json`** gains its cart rule (`.sms` and `.gg`, `find "SMSGGDJ"` within the first 0x8000 bytes), held to
  `romDetect.ts` by a test as Mesen's are; its `requires.packs` names core, tracker and ui; it gains a LICENSE.

6c-2 moves the package to `tommitytom/RetroPlug-smsggdj`, built by hand from the approach-c fixture's shape (the
`pack new` template stays native-only):

- **Its CI** tests on all four platforms against the `sdk.json` SDK and the `mesen.json` Mesen release (`{ repo,
  version, sha256: { <platform>: hex } }`, fetched from public release assets with no token), and a `v*` tag releases
  the one archive from the linux-x64 leg. Its ROM fixtures and their `LICENSE-smsggdj` are committed. The render and
  parity goldens are exact on the SDK's `linux-x64-gnu13` compiler only, trusting the pinned Mesen release.
- **RetroPlug** pins the cart's commit in `.github/downstream/smsggdj.json` (an AGENTS.md rule says how it is bumped),
  and `smsggdj-downstream` runs its CI against this run's SDK and the Mesen pack `mesen-downstream` built, with the
  exactness gate on. The live workflow's bare Mesen install becomes `pack for-rom` on the smsggdj ROM (the cart and the
  set `mesen` + `smsggdj`), then `pack install smsggdj --yes`, both found loaded. The Reaper `sms-sync` and `gg-sync`
  legs stay, through `tools/smsggdj-pack.sh` (`SMSGGDJ_REPO`), and RetroPlug keeps its smsggdj ROMs with
  `LICENSE-smsggdj` beside them.
- **The cart repo's CI typechecks its `test/cli` and `test/parity`** against the SDK: in RetroPlug's tree they are in
  no tsconfig, so nothing checks their types until the repo does.

*Built (6c-1):* `pack:<id>/protocol` is served to a test as a module of its node definitions (the bundle run against a
list of its own), and the SDK serves `NodeRig` and declares the node types and `DirectGraph.setPipeline`; trackfix
gained a busy byte (26) and a groove bit (bit 7 of the note byte) that playback rewrites while its play toggle runs, so
the shell's drift hold, busy wait and explicit Load onto a twin are held on it (and the trackfix fuzz runs drift and the
busy byte as a run of its own); a construct-time `Tap Layout` row on trackfix holds the open menu following a rebuild;
the live battery write is a shell test on mGB, and the store's Save and carry of a work-RAM song a real-core one on
trackfix; smsggdj's tests are SDK-only in `packages/smsggdj/test/cli` (21 files) and `test/parity` (2), the sync-sms
baseline and the render golden moved byte for byte, and its randomized fuzz runs over the SDK's mock projects
(`mockProjects`, a store graph with no core and the tracker host's verbs, over an `rp:mock` host imported by name as
`rp:menu` is); `pack.json` has its cart rule, held to `isSmsggdjRom`, the package its `retroplug.requires`
(`@retroplug/core`, `tracker` and `ui`: what this section's "requires.packs" meant, since those are RetroPlug packages
and no packs) and RetroPlug's MIT LICENSE. The SDK serves no node API values: a node test drives its pack's own
protocol node, which carries the node API the pack ships, so `NodeRig` and the declared node types are all a test needs
(risa's node test takes the same form in 6d). A known gap until 6c-2, accepted by the user: ALL of smsggdj's tests run in
RetroPlug's CLI tier (`test:cli-ts`), which CI runs on the linux x64 job alone. That covers its real-core cases and its
goldens' off-target self-agreement, and also its formerly pure-tier codec, catalog, working-song, role-union and fuzz
cases, which ran on every platform's `pnpm test`; 6c-2's cart CI, on all four platforms, restores them.

*Built (6c-2):* smsggdj's pack is the public repo `tommitytom/RetroPlug-smsggdj`, a byte copy of the package at its root
with a fresh history. Its CI (`ci.yml`, `tools/ci.sh`) typechecks `ts/` and the tests against the SDK its `sdk.json`
pins, builds the pack, and runs all 23 test files (`test/cli` and the exact goldens of `test/parity`) on the pinned
Mesen release (`mesen.json`, fetched by `tools/fetch-mesen.sh`) on all four platforms, with RetroPlug's case counts, so
the interim platform gap is closed. `v0.1.0` is released (one `.rppack`, listed under every platform) and in the
index (`packs/smsggdj.json`, API level 5). The tests needed ten type annotations once checked against the SDK's
declarations, and one finding: on Windows the render tests hit the CLI's bounded pump (about 10 s of waiting on a child
ends a session that has not called `keepAlive()`), so the cart's `cli()` helpers call `keepAlive()` first. RetroPlug
pins the cart's commit in `.github/downstream/smsggdj.json` (AGENTS.md holds the rule for moving it) and
`smsggdj-downstream` runs the cart's `tools/ci.sh` against each run's SDK and the Mesen pack `mesen-downstream` builds,
with the goldens exact. The live workflow resolves an smsggdj ROM to the cart and the set `mesen` + `smsggdj`, installs
it with `pack install smsggdj --yes`, plays NES on the installed Mesen and runs the cart's `roles` test on the
installed pair. `tools/smsggdj-pack.sh` builds the pack for the Reaper `sms-sync` and `gg-sync` legs from the pinned
commit, and `resources/roms` gained `LICENSE-smsggdj`. `packages/smsggdj`, its generator script and its entry in
`cart-tests.json` are gone, the departed cart held by `no-cart-literals`.

## 8. risa (6d)

`tommitytom/RetroPlug-risa`, the same shape, on the contracts of section 2. Its rule: `.nes` with `find "RISA"` in the
first 0x150 bytes (the grammar cannot express its header's bit masks; the test holds the rule to `romDetect.ts` on
synthetic headers, since no risa ROM can be redistributed). Its emulator cases need a risa ROM, so they skip in its CI
as they do in RetroPlug's today, and run where the user's resources tree is. RetroPlug deletes `packages/risa` and
adds `risa-downstream`.

**Decided (the user, 2026-12-11): the licence.** The pack's code that was ported from risa's own source (the save
codec from its ROM patcher, the generated RAM symbols, the ROM layout constants) is used with permission, so the pack
is published under its own licence and gets an index entry like smsggdj's. risa itself is never published: no file of
its source snapshot, no ROM, no kit or other asset copied out of it goes into the cart repo, its releases or any test
fixture; tests that need a risa ROM keep reading it from a local resources tree. Decided (the user, 2026-12-14):
risa's author's permission also covers BlipToaster's use of risa's kits, fonts, theme and ROM code in its ROMs, which
RetroPlug and RetroPlug-mesen carry as test ROMs.

**Decided after the 6d survey** (`.superpowers/part6/survey-6d.md`; the user, 2026-12-12):

- **The risa save data RetroPlug already carries** (test fixtures holding saves from the source snapshot, two of them
  byte copies, and the goldens quoting them) is removed from the tree in 6d and moves to the local resources tree;
  the cases that read it read it from there, and the structural cases are rebuilt on synthetic saves. Git history keeps
  it; the user checks with risa's author whether that is acceptable, and history is rewritten only if they ask.
- **The Reaper `risa-sync` leg is deleted** with the package (spec/14's rule: a cart's legs leave with the cart); the
  cart repo's sync and drift tests are its headless twins.
- **The cart rule is the iNES header's exact bytes** risa's releases share (the survey's section 6), not
  `find "RISA"`, which only 2.3.0 carries; its test holds it to `romDetect.ts` on synthetic headers.
- **6d is two milestones**, as 6c was: 6d-1 readies the package in RetroPlug (the rule, the test data split, the shell
  paths only risa held moved onto the fixtures, the SDK additions, the tests rewritten SDK-only), and 6d-2 moves it.

*Built (6d-1):* [its plan](downloadable-packs-part6d1-plan.md). The halves tool names its TypeScript options for every
half, so a pack's bytes no longer depend on a tsconfig (risa's class fields exposed it). trackfix registers tracker's
DMC kit format, which holds the driver's dispatch to a pack's format, the slot re-assembly and the kit externals of a
real built half; its build 0 holds the `(Unsupported Version)` row, a pack's CLI tools closing the index is held on
tsfix, and the views-half toggle runs fixture-free on trackfix. The SDK declares `AudioDriver.compileKitFormat` and
`Backend.offlineRun`, and `retroplug-cli render` takes `--role` and `--pull-ms`, so risa's render cases moved whole.
The shell's tests name no song risa's saves hold. risa's tests are SDK-only in `packages/risa/test/cli` (42 files) and
`test/parity` (4): the structural cases run on synthetic saves the pack's codec writes at the real saves' record
versions, and the 15 oracle cases and every ROM case read the local resources tree through `--resources`, skipping,
counted, without it. That tree is a plain folder next to the repo (`roms/risa`: the released ROMs and `fixtures/`), in
no repo; a by-hand full run hands it over and allows no skip, from the pack's folder, with `test/parity` exact on
`linux-x64-gnu13` (spec/06's CLI tier has the commands and the local cost). risa's real save data (three batteries,
risa's tool output, a song record, five goldens, a menu record) left the tree for that folder's `fixtures/` (git
history keeps it), and the data rule holds: no tracked file takes a byte of risa's saves, ROMs or source, nor a song
name one of them holds, a name appearing only as a local resources file's own name in a path; a value measured by
booting or rendering them (a render length, a hash) is derived and may stay a literal in a gated test. `pack.json` has
the header-bytes cart rule, held to `isRisaRomHeader`; the package has its `retroplug.requires` and RetroPlug's MIT
LICENSE. **A known gap until 6d-2, accepted by the user:** three groups that ran on all four CI platforms run on linux
x64 alone, in RetroPlug's CLI tier: risa's own 112 pure cases, the 20 shell pure-tier risa files, and 7 native cases
(risa-kit's two, risa-kit-parity's two, the two parity groups' baseline cases and the render baseline's matrix case).
Nothing that needs a risa ROM or a risa-written save has ever run in a CI. 6d-2's cart CI, on all four platforms,
restores the three groups.

*Built (6d-2):* risa's pack is the public repo `tommitytom/RetroPlug-risa`, a byte copy of the package at its root with
a fresh history, carrying nothing of risa itself: a scan of its tree, its history, its release and its index entry for
the song names risa's saves hold and for the local fixtures' bytes is clean. Its CI (`ci.yml`, `tools/ci.sh`)
typechecks `ts/` and the tests against the SDK its `sdk.json` pins, builds the pack, checks what its halves import
(the kit jobs, kit chain and N8 bridge the host provides) and runs its 47 test files (`test/cli`, 43, and
`test/parity`, 4) on the pinned Mesen release on all four platforms: the public set, each file whose cases need risa's
ROMs or saves allowed exactly its count of skips (the counts RetroPlug's CLI tier allowed), so 6d-1's interim platform
gap is closed. Its first Windows run found a real bug the Linux-only runs could not: `risa-rom` treated only a leading
`/` as an absolute path, fixed in the cart and held by a pure path-rules test. `RISA_RESOURCES=<tree> tools/ci.sh` is
the full run: no skip, the goldens exact on `linux-x64-gnu13`. `v0.1.0` is released (one `.rppack`, listed under every
platform) and in the index (`packs/risa.json`, API level 5, the header-bytes rule). RetroPlug pins the cart's commit in
`.github/downstream/risa.json`, `risa-downstream` runs its `tools/ci.sh` against each run's SDK and Mesen with its
public goldens exact, and AGENTS.md's pin rule names the ROM-gated goldens' by-hand run. The live workflow resolves a
16-byte risa header to the set `mesen` + `risa` in a home of its own, installs it and runs risa's `roles` test on the
installed pair. `packages/risa`, the Reaper `risa-sync` leg (its headless twins are the cart's `dsp-risa-sync`,
`dsp-risa-sync-grid` and `dsp-risa-sync-locate` and its `risa` parity group), the CLI tier's section 9d and the in-tree
cart routing (`cartTests.mjs`, `_rp_cart_packages`, `_cartPackages.ts`) are gone; `cart-tests.json` lists no cart and
still guards the shell, and risa's ids are frozen in `DEPARTED_CARTS`. RetroPlug's tracked docs no longer spell a song
name of risa's saves nor embed one (git history keeps them, as decided). Nothing that needs a risa ROM or save runs in
any CI: its full run is by hand.

## 9. Gates

Each milestone ends with a local gate script, `build.yml` green on every platform, and the live workflow green.

- **6a**: RetroPlug green with no cart in any product; the prefix rule, the renames, pack ROMs (the build and index
  checks' refusals, a UI test that picks a pack ROM and loads a copy while the pack folder is untouched, `pack roms`),
  the fixture tracker cart (render-baseline's CI cases at five), an out-of-tree template pack that bundles core's
  source and imports `kitJobs` (approach C proven), the box plan with `rp.n8.midi-policy` (device check, descriptor
  golden); Mesen 0.2.0 released at level 5 with its re-recorded goldens proven by `mesen-downstream`, in the index,
  and installed by the live workflow.
- **6b**: the cart repo's CI green, its private release made, its scheduled check green once.
- **6c, 6d**: the cart repo's CI green and its release published; its downstream job green; its index entry
  merged; the live workflow's `pack for-rom` check of its rule green.

## 10. Open items for the user

None: the three index PRs (Mesen 0.2.0, smsggdj 0.1.0, risa 0.1.0) are merged.

## 11. Risks

- **Unmerged branches** (`feature/web`, `feature/snes`, `feature/megadrive`, `feature/wonderswan`, `feature/m8`)
  edit the product lists 6a changes; their merges get harder.
- **The level 5 bump** makes Mesen 0.1.x refused by new builds; 6a ships Mesen 0.2.0 in the same milestone.
- **risa's contract work** is the least known part of 6a; if it grows, it splits into a milestone of its own without
  holding BlipToaster back.
- **Two-way golden coupling**: Mesen's goldens no longer ride the carts, but each cart repo's ride Mesen, so a Mesen
  change that moves audio is re-recorded in the cart repos too.

## 12. Docs

spec/00 (the package layout), spec/02 (the prefix rule, pack ROMs, the contract additions), spec/03 (From Installed
Packs), spec/06 (the SDK's new content, the downstream jobs, the template's `retroplug/` convention, the index's
`roms`), spec/09 (`pack roms`), spec/13 (the box's policy node), spec/07 (part 6's open items as they are found, never
a pasted list) and the loading design's road.
