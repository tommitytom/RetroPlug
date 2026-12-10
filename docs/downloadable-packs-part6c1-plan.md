# Downloadable packs part 6c-1: smsggdj readied to move. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** everything smsggdj's move (6c-2) needs is in RetroPlug, and none of RetroPlug's own coverage leaves with it.
A test may import a pack's protocol half (`pack:<id>/protocol`, its node definitions as the default export) and drive
one with the SDK's `NodeRig`; the SDK's `DirectGraph` declares `setPipeline`. The shell paths only smsggdj's tests held
(the playback-drift hold, the busy wait, an explicit Load onto a twin, the live battery write) move onto `trackfix` and
mGB. smsggdj's tests are rewritten SDK-only into `packages/smsggdj/test/cli/` and `test/parity/` (importing
`retroplug-cli`, `pack:smsggdj/*` and their flat siblings), run by RetroPlug's CLI tier in both modes from the pack's
folder, with their goldens moved byte for byte; then the old copies are deleted. The pack gains its cart rule, its
`retroplug.requires` and a LICENSE.

**Architecture:**
- **A protocol half is a module to a test.** It is global code (an IIFE appending to `__rp_scriptNodes`), so the pack
  loader (`PackLoaderCore.cpp`) serves `pack:<id>/protocol` as a module wrapped around it: the bundle runs against a
  list of its own and the module default-exports that list, in the manifest's order; the context's own
  `__rp_scriptNodes` is put back. The shell never imports one (`loadPacks.ts`' `DATA_HALVES`), so this is a test's
  door; `native`, `script` and `kinds` stay refused. risa's node tests (6d) use it unchanged.
- **The SDK serves the rig, not a second node API.** `sdk.ts` exports `NodeRig` (and the `BlockSpec`, `In`, `Sent`
  types) from `@retroplug/testing/rig`, which becomes a shell contract module; `sdk-types.d.ts` declares a curated view
  of the node types it drives (`DefinedNode`, `NodeInstance`, `NodeBlock`, ...). A test's node is its pack's own
  definition, which carries its own bundled copy of core's node API: that copy is what the pack ships, so it is what
  the test holds. `DirectGraph.setPipeline` exists on the real class already; the declaration gains it.
- **trackfix gains the two hooks smsggdj alone implemented.** A busy byte in its battery (26) that `isBatteryBusy`
  reads, and a groove bit (bit 7 of the note byte, in RAM 15 and in each slot) that its `isPlaybackDrift` treats as
  what playback rewrites, while the play toggle runs (RAM 1, now reported as the image's `playing`). The fixture core is
  untouched: it already reads only bits 0 to 6 of the note, and writes no battery byte past 2. The pure tier's tests
  write those bytes, as smsggdj's mock tests wrote its groove table.
- **A store case's cart content is the catalog's answers.** A mock-store test of smsggdj held two things at once: the
  shell's flow (held now by its trackfix twin) and the answers smsggdj's catalog gives the store (`slotOfCleanSong`,
  `isPlaybackDrift`, `commitWorkingSong`, ...). The SDK-only rewrite asserts those answers directly, through
  `pack:smsggdj/app`; a real-core case is ported to the real core through `bootSession()`.
- **Move, prove, then delete.** The shell gains its cases first; smsggdj's SDK-only tests land and run green in both CLI
  modes while the old copies still run; the last code task deletes the old copies, strips the shared `-carts` files of
  their smsggdj cases and takes `carts.smsggdj` out of `cart-tests.json`.

**Tech Stack:** C++ (the pack loader, its Catch2 case), TypeScript (the pure, native, UI and CLI tiers, the SDK),
Node 22+ (the runners), Bash (`tools/run-cli-ts-tests.sh`), the pack SDK.

---

## Where this sits

[The part 6 design](downloadable-packs-part6-design.md) section 7 opens with the 6c decisions; this is 6c-1. 6b is built
and pushed (tip `351c83020`). The 6c survey is `.superpowers/part6/survey-6c.md`. Every file:line here was read at
`351c83020` on 2026-12-10.

**Verified by running (2026-12-10, scratch under `.superpowers/part6/c1-probe/`), not only by reading:**
- A session under `retroplug-cli test` with the smsggdj pack on the path, on mGB placed by a `DirectGraph`: the battery
  is 32768 bytes, `writeSram` at 0x7f00 lands, a write past the end, an empty one and one to a missing system are
  refused, and a compare-and-set write is accepted, judged at apply (a stale `expect` leaves the battery, a matching one
  writes it, a wrong-length one is refused). So `sms-working-song-save.test.ts:73` holds on mGB.
- The SDK's `DirectGraph` already has `setPipeline` at run time (only the declaration lacks it), and
  `setPipeline(1, [{ kind: "sms-sync", config: { machine: "sms" } }])` places the role on a directly built SMS with the
  smsggdj pack loaded (no role left out), and `setPipeline(1, [])` removes it.
- `import("pack:smsggdj/protocol")` fails today: `could not load 'pack:smsggdj/protocol': no loaded pack has that half`.
- `retroplug-cli render` spawned from a test, on the four `smsggdj-render-cases.ts` specs (`--song-index`, `--song`,
  `--sample-rate 48000`, `--transport --bpm 120`), writes WAVs whose fnv1a64 (RetroPlug's `fnv1a64Hex`) equals
  `test-native/golden/smsggdj-render-baseline.json`'s four hashes and sizes exactly, **with `RETROPLUG_DETERMINISTIC=1`
  in the child's environment** (twice, the same); without it the hashes differ. So the render golden moves unchanged.
- Mesen's SDK-only parity harness (`packages/mesen/test/parity/{group,rig,digest,smsSyncSong}.ts`), with a scenes file
  carrying `smsggdj(rig, machine, sync)` and `smsStart`, runs RetroPlug's `parity/sync-sms.test.ts` cases against
  `parity/baseline/sync-sms.json` **unchanged**: 5/5 pass under `RP_PARITY_REQUIRE_TARGET=1` and
  `RETROPLUG_DETERMINISTIC=1`, and one changed digit in the baseline fails `gg-transport`. So the parity golden moves
  unchanged.
- `menuModel(session)` composes `inst-smsggdj` (Songs, the patch separator, Patch ROM in Place, Export Patched ROM...)
  for the synthetic `smsggdjRom()` image, and the provider attaches `sms-sync` with `machine: "sms"`.
- `packages/smsggdj/ts` (without `ts/test`) typechecks out of tree against the SDK's types (the survey's run).

**The local build may be stale**: every implementer's first verify runs after a full `./build.sh`.

## Not in 6c-1 (6c-2's)

- Creating `tommitytom/RetroPlug-smsggdj`, moving the folder, its CI and release, `pack.json`'s `source`,
  `sdk.json`/`mesen.json`/`tools/ci.sh`/`tools/fetch-mesen.sh`, `smsggdj-downstream`, `.github/downstream/smsggdj.json`,
  the live workflow's `pack for-rom` check, the index entry, `tools/smsggdj-pack.sh`, the Reaper `sms-sync`/`gg-sync`
  legs (`tools/author-sms-rplg.js` and its bundle `test-native/author-sms-rplg.ts`, which stay and keep
  `test-native/smsSyncSong.ts`), `LICENSE-smsggdj` in `resources/roms`, `gen-smsggdj-symbols.mjs` and the root
  `smsggdj:gen-symbols` script.
- `no-cart-literals.test.ts` (smsggdj stays in its `CART_PACKS` while the package is in the tree),
  `packages/retroplug/package.json`'s `@retroplug/smsggdj` devDependency, the package's `exports` map,
  `CMakeLists.txt`'s `retroplug_pack(smsggdj TS_HALVES)`, `test/script/shared-modules.test.ts:136`, and
  `retroplug-smsggdj-pack` in `test:cli-ts` and `test:cli-ts:packs` (the new leg needs it).
- **A 6c-2 risk this plan leaves visible:** the moved tests run here on `resources/roms`; the cart repo will commit the
  same three files (byte-identical to `packages/mesen/test/roms/smsggdj_v0_45.*`, the survey's `cmp`), so no case pins a
  byte a rebuilt ROM would not share.
- **A known coverage gap, between the 6c-1 push and 6c-2's cart CI:** today smsggdj's native and UI files run in
  `pnpm test:native` and `pnpm test:ui` on four CI jobs (linux x64, linux arm64 at `build.yml:362, :368`, Windows
  through `test.bat` at `:464`, macOS at `:568, :574`). Their SDK-only homes run in the CLI tier, which CI runs on the
  linux x64 job alone (`:141-154`). So until 6c-2's cart CI, which the design has test on all four platforms, smsggdj's
  real-core cases (the GG EXT-port sync, the boot timeline, the battery, the renders, the drift) and the off-target
  self-agreement of `sync-sms` and the render baseline run on linux x64 only. 6c-2 restores them; BlipToaster's 6b-1 had
  the same gap. The user accepted it until 6c-2; Task 14 records it in the design doc.

## Global rules

Every implementer reads `.superpowers/part6/implementer-rules.md` first (Task 0 appends this plan's "6c-1 additions",
the last section here). Each task is one commit, made by the implementer, staging files by name, with the message the
task gives and no attribution. Comments and docs wrap at 120 columns, use no em dash, and never say "step N" or
"Task N". No Python. No binary is committed. No `RP_API_LEVEL` change and no `packages/mesen` change.

**smsggdj's leg, by hand** (from Task 7 on), from the pack's folder so `pack.json`, the records and the goldens
resolve:

```bash
cmake --build build --target retroplug-cli retroplug-smsggdj-pack -j"$(nproc)"
(cd packages/smsggdj && ../../build/bin/retroplug-cli --pack "$PWD/../../build/packs/smsggdj/0.1.0" \
	test test/cli --out ../../.superpowers/part6/c1-cli --fail-on-skip -- --roms "$PWD/../../resources/roms")
```

and, from Task 12 on, its exact-golden folder:

```bash
(cd packages/smsggdj && RETROPLUG_DETERMINISTIC=1 RP_PARITY_REQUIRE_TARGET=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1 \
	../../build/bin/retroplug-cli --pack "$PWD/../../build/packs/smsggdj/0.1.0" \
	test test/parity --out ../../.superpowers/part6/c1-parity --fail-on-skip -- --roms "$PWD/../../resources/roms")
```

A file filter is the folder-relative name without `.test.ts` (`test test/cli rom-rules`).

**The porting rules** (Tasks 7 to 12):
- `@retroplug/testing` and `@retroplug/testing/rig` become `retroplug-cli`; `@retroplug/smsggdj/*` and the package's
  `../codec/sav`-style relative imports become one top-level `const { ... } = await app();` after the `retroplug-cli`
  import (`app` from `./rig.js`); a protocol node comes from `await protocolNodes()`; `../systems/cartFixtures` becomes
  `./fixtures.js` (`smsggdjRam` takes the layout as its first argument); `./smsSyncSong` (RetroPlug's) becomes
  `./smsSyncSong.js` (Mesen's copy); type imports from `@retroplug/*` go too (a local `type` where a signature needs
  one).
- `createRealBackend()` / `createAudioDriver()` become one `const s = bootSession()` per file (`s.backend`, `s.audio`);
  `directGraph()` becomes `new DirectGraph(s.backend, s.project.graph)`; a `new ProjectStore(...)` becomes `s.project`;
  `__REPO_RESOURCES_DIR__ + "/roms/x"` becomes `stage(s, "<this file's own name for it>", romBytes(s, "x"))`;
  `__CONFIG_DIR__` and `/tmp/...` become `s.backend.configDir()`. The `if (!be.fileExists(rom)) skip(...)` lines go:
  the ROMs are the run's, and a missing one is the run's mistake (`romBytes` throws).
- The render library (`runRenderJob`, `renderCase`) becomes the CLI spawned as a child (`cli(["render", ...])` from
  `./rig.js`); a decoded WAV becomes `wavSamples(bytes)`.
- Every system a case builds is removed once read (`s.project.systems.removeSystem(id)`, or `graph.remove(id)` for a
  directly placed one).
- A case keeps its name in its new home unless the mapping table says otherwise. A case that cannot be expressed
  exactly is ported to its nearest SDK form and named in the report with why.

## Decisions this plan makes

- **`pack:<id>/protocol` is served in every context**, not only a test's: the loader cannot tell them apart, the shell
  never imports a data half (`DATA_HALVES`), and a pack's own module importing another pack's half is still refused by
  the guard (a `pack:` name is no contract). The wrapper saves and restores `__rp_scriptNodes`, so an import registers
  nothing; a bundle that throws fails the import with its own throw.
- **The SDK additions are additive, so `RP_API_LEVEL` stays.** A `SHELL_IMPORTS` entry is built into the app, cli and
  render shared-module sets (`tools/build-shared-modules.mjs:50, :71, :87`), so `@retroplug/testing/rig` also becomes a
  contract any pack half may import; `pack:<id>/protocol` becomes importable; and `rp:mock` is a new host of the cli
  set, which no pack half can import (the guard refuses an `rp:` name from a `pack:` module), with `mockProjects` and
  its types new SDK surface. Nothing a pack did before is refused or changed (`rp_pack.h:23-26` bumps the level for a
  break, not an addition); a cart that uses any of them pins an SDK at least this new through its `sdk.json`.
- **The SDK gains mock projects, over an `rp:mock` host** (the user's decision). smsggdj's randomized fuzz models the
  cart (it writes work RAM and battery between blocks, with no core) and drives the shell's tracker host, so the SDK
  serves exactly that: `mockProjects(session)`, whose `create()` is a `MockBackend` under a store graph built over the
  session's packs, with the six tracker-host verbs bound to it, and views of the store and backend members the fuzz
  calls. It is 6b-1's `menuModel` mechanism (a host in the cli set's table, imported by name, absent from the Node SDK),
  named for any tracker cart's model (risa's working-song tests could take it), and no wider than the fuzz needs.
- **The SDK exports `NodeRig` and declares the node types, and exports no node API values** (no `defineNode`, `bytes`,
  `TickClock`, settings schema). This meets the design's "the SDK serves the node API and `NodeRig` to tests": what a
  node test needs of the node API is the node itself and the types to drive it, and the node is served whole, by the
  pack's own protocol half, with the copy of the node API that half bundles and ships (a test of a node rebuilt from an
  SDK copy would hold a different build than the one the pack runs). No moved test defines a node. risa's node test
  (6d) uses it unchanged: `risaSync.test.ts` imports only `NodeRig`, `BlockSpec`, `Sent`, its node and its type id
  (`packages/risa/ts/test/risaSync.test.ts:5-7`), which become `const [risaSyncNode] = (await
  import("pack:risa/protocol")).default` and `pack.json`'s `provides.nodeTypes[0]`, as `sync-node.test.ts` does here;
  its translator and locate tests are app-half code. `@retroplug/testing/rig` joins `SHELL_IMPORTS` (rule 9 judges
  `cli/sdk.ts`); its imports are types only, so the shared module it becomes evaluates nothing of core's. The rig's `on`
  and `bytesOn` helpers are not exported (no moved test uses them; the names are too plain for the SDK's namespace).
- **trackfix's drift is a bit, not a byte.** RAM is full (bytes 9 to 15 are the tracker's), and bit 7 of the note byte
  is free in RAM and in each slot (the core and every reader mask it today). The drift has to be part of a slot's
  identity, or two versions of one song that differ only in what playback rewrites (smsggdj's "older version's exact
  tempo") could not be expressed. A clear groove bit changes no byte, fingerprint or image anything records today.
- **trackfix's busy flag is battery byte 26**, zero today (a packed battery zeroes 3 to 31), outside
  `directorySignal`'s bytes (3 to 25), and written by no core: the pure tier sets it, as smsggdj's mock tests set a
  hole.
- **The busy wait and the drift hold are deterministic cases in the trackfix twin; drift and the cart's battery routine
  also join the trackfix fuzz as a run of its own.** The fuzz runs with timers unpumped (`__rp_timersPumped = false`),
  so `isBatteryBusy` there refuses at once rather than waits: the wait itself is the twin's, and the fuzz holds the
  refusal (a host Save while the cart is busy answers `refused: busy` and writes nothing), under random pressure that
  smsggdj's permanent run never applied (only `FUZZ_RACE=1`'s long run reached its busy path). The two ops join as a
  second permanent test with its own weights and seeds, so the existing test's sequences do not move.
- **`working-song-save.test.ts` is not carried over as a file.** Its shell flows are the trackfix twin's (with this
  plan's new cases) and, on a real core, the new `test-native/trackfix-working-song-save.test.ts`; its cart content is
  `working-song.test.ts`'s catalog cases (every catalog-level case verbatim, and the catalog answers each store case
  relied on) and the real-core `sms-working-song-*` ports. The mapping table names a home for every case.
- **`working-song-fuzz.test.ts` (smsggdj's randomized model) moves whole** to `packages/smsggdj/test/cli` over the
  SDK's mock projects (Task 8b), its seeds, weights and invariants unchanged and held so: the two forms' step counts and
  notes are identical, and a mutation each form finds, both find.
- **The two UI files and `app-song-recents-sms` are not carried over.** Their flows are the trackfix twins'
  (`recent-trackfix`, `working-song-trackfix`, `app-song-recents-trackfix`, `trackfix-construct-carry`) and the new
  `test-ui/trackfix-construct-row.test.ts` (a construct-time row of the instance menu rebuilds the system, and the open
  menu follows it to the new id); their cart content (v0.45's boot timing, the window title's names, the FM toggle's
  carry) is `sms-boot-timeline`, `catalog` (`romName`, `workingName`), `sms-working-song-save`'s carry case and
  Mesen's own `construct-edit.test.ts` (FM is a construct-time Mesen field).
- **The construct-time menu row is trackfix's, on a ROM of its own.** No in-tree non-cart system has a construct-time
  row in its instance menu (SameBoy declares no construct fields; the fixture console's `layout` has no row). trackfix's
  ui half gains a `Tap Layout` cycler over the fixture console's construct-time `layout`, built only for a trackfix ROM
  titled `TRAKFIXL`, which no existing test uses (they use `TRAKFIX1` and `TRAKFIX2`): so no menu record and no menu
  case moves, and the row runs without Mesen (the without-Mesen gate is unaffected).
- **The goldens move byte for byte.** `parity/baseline/sync-sms.json` and `golden/smsggdj-render-baseline.json` are
  copied into `packages/smsggdj/test/parity/` (`baseline/sync-sms.json`, `golden/render-baseline.json`) and pass there
  unchanged (proved above); the old copies go with the old tests. Their gates keep RetroPlug's and Mesen's spelling
  (`RP_PARITY_UPDATE`, `RP_PARITY_REQUIRE_TARGET`, `RP_RENDER_GOLDEN_UPDATE`, `RP_RENDER_GOLDEN_REQUIRE_TARGET`), exact
  on `linux-x64-gnu13` only. The render-baseline's two pull cases are not carried over (the CLI has no `--pull`); the
  property is the shell's, held on trackfix by `render-chunks.test.ts:48`, `:53` and `:58`, the first host-synced.
- **The exact goldens live in `test/parity/`**, run with `RETROPLUG_DETERMINISTIC=1`, as Mesen's are; `test/cli` runs
  without it. The render test also passes the variable to its children explicitly, so it holds whatever folder runs it.
- **`--roms` is required**, as BlipToaster's was: RetroPlug passes `resources/roms`, the cart repo will pass its
  `test/roms`.
- **`pack.json` keeps `source`** (6c-2 changes it); **`retroplug.requires`** names `@retroplug/core`,
  `@retroplug/tracker` and `@retroplug/ui` (AGENTS.md's rule), and the `@retroplug/testing` devDependency goes with
  `ts/test`.
- **The LICENSE is RetroPlug's own MIT text, copied** (`cp LICENSE packages/smsggdj/LICENSE`: "Copyright (c) 2019-2026
  Tom Yaxley", which the user confirmed): the package's code was written in RetroPlug, under RetroPlug's licence and
  holder, as `tools/fixtures/approach-c-pack/LICENSE` is. little-scale's MIT licence is the ROM's, and travels with the
  ROM fixtures in 6c-2.
- **`build.yml`'s two CLI steps gain `RP_PARITY_REQUIRE_TARGET: "1"`** (the linux x64 job is the parity target, and the
  CLI tier now carries a parity group), and their stale smsggdj render comment is corrected in the same edit.
- **The Reaper legs keep `test-native/author-sms-rplg.ts` and `test-native/smsSyncSong.ts`** until 6c-2; they are all
  `carts.smsggdj` lists after Task 13 (its `helpers`), so 6c-2 deletes the entry with the legs.
- **A store-level assertion the SDK cannot make is held by a shell test on a real core, named.** The SDK has no
  `unsavedChanges`, `saveWorkingSong` or carry settle: `sms-working-song-save`'s store assertions (the unsaved list
  naming the song, `hasUnsavedChanges` through the boot and after the teardown, `hasCarries`) move to the new
  `test-native/trackfix-working-song-save.test.ts`, the same two flows on trackfix's real core; the cart's halves (the
  name the list shows, the commit, the restore) stay with smsggdj, at full strength.

## The push plan

| Push | Commits | Why |
|---|---|---|
| P1 | Tasks 1 to 6b | the loader, the SDK and the shell's new cases: each green on its own, and CI proves the SDK change on every platform before anything moves |
| P2 | Tasks 7 to 14 | smsggdj's tests, the deletions and the docs; after the coverage review (Task 15) and the gate (Task 16) |

The controller pushes; an implementer never does. `build.yml` is dispatched by hand.

---

## The mapping table

Every case of every smsggdj-riding file, and where it lives after 6c-1. "sm" is `packages/smsggdj/test/cli/`, "smp"
`packages/smsggdj/test/parity/`. "Shell, held" names a case that already holds the shell's half; "shell, new" one this
plan adds (Tasks 3 to 6). A cart case keeps its old name unless the row gives one.

### Pure tier

| Old case | New home |
|---|---|
| `controller/sync-latency-carts.test.ts:12` (its `sms-sync` kind) | sm `sms-sync.test.ts` "sms-sync declares no host-latency hook"; shell, held: `controller/sync-latency.test.ts:38`; the risa kind stays in the file |
| `dsp/sms-sync.test.ts`, its 11 cases | sm `sms-sync.test.ts`, the same 11 names; `:73` and `:97` through `SMSGGDJ_ROM_PROVIDER` itself (every platform the old case named), plus the new "the provider's role reaches a booted system, on both machines" (`addSystem` of the synthetic SMS and GG images, `view().roles`) |
| `graph/build-graph-role-goldens-carts.test.ts:106` (the golden, its sms systems) | the case becomes risa's alone (`rig/risa`, re-recorded); cart: sm `dsp-sms-sync.test.ts` GUARD B (the node placed per system is the sole clock, on SMS and GG, and removing it stops the song) and sm `sync-node.test.ts` "its ports are the protocol entry package.json declares"; shell, held: `graph/build-graph-role-goldens.test.ts:320-455` (`trackfix-sync` placed per system, `sys-2/trackfix-sync.bytes` into `sys-2.bytes`) |
| `graph/build-graph-role-goldens-carts.test.ts:116` (the sms node and wire lines) | as the row above |
| `graph/protocol-nodes-carts.test.ts:24` (`smsSyncNode`'s ports) | sm `sync-node.test.ts` "its ports are the protocol entry package.json declares"; shell, held: `graph/protocol-nodes.test.ts:50` |
| `graph/protocol-nodes-carts.test.ts:34` (`sms-sync` placed as `rp.smsggdj.sync`) | sm `sync-node.test.ts` "the protocol half defines rp.smsggdj.sync alone, which sms-sync places"; shell, held: `graph/protocol-nodes.test.ts:60` |
| `menu/recorded-trees-carts.test.ts`, the `smsggdj` case's "the menu tree is the recorded one" | sm `menu-recorded.test.ts` "smsggdj: the inst-smsggdj subtree is the recorded one" (held equal to the old record's subtree by `.superpowers/part6/c1-compare-menu.mjs`); shell, held: `menu/recorded-trees.test.ts` (the shell's rows) |
| ... "every cycler reads and writes what was recorded" | the old record's 16 cycler rows all lie outside `inst-smsggdj` (Mesen's `sys-sms-fm`, the shell's System, Project and Settings rows): shell, held: `menu/recorded-trees.test.ts`'s `sms` and `gg` records, which record the same rows (`sys-sms-fm` included) on a plain SMS and GG; sm `menu-recorded.test.ts` "smsggdj: the inst-smsggdj subtree has no cycler" guards the subtree (a cycler added there must gain a recorded case) |
| ... "every card dialog offers what was recorded" | none needed: the old record's `dialogs` is `{}` (checked by the compare script), stated in the new file's header |
| `script/build-pack-halves-carts.test.ts:90` | shell, held: the same file's risa case and `script/build-pack-halves.test.ts:231` (a protocol member built as a protocol half) and `:259` (a protocol module importing another package refused); cart: the in-tree pack builds in every CLI run (`retroplug-smsggdj-pack`), its ui half loads in sm `menu-recorded`, its app half in every sm file, and sm `sync-node.test.ts` imports the protocol half and finds `rp.smsggdj.sync` alone (a bundle with an `import` would not load as global code) |
| `system-settings/registry-carts.test.ts:37` (`sms-sync` among the kinds) | sm `roles.test.ts` "the cart's roles are Mesen's, then sms-sync, on both machines"; shell, held: `system-settings/registry.test.ts`; the risa kinds stay |
| `registry-carts:47` (`kinds("mesen", "sms", smsggdjRom())`) | sm `roles.test.ts`, as the row above (the order `mesen, sms-sync`) |
| `registry-carts:67` (`sms-sync` has a node) | sm `sync-node.test.ts` "the protocol half defines rp.smsggdj.sync alone, which sms-sync places" (`package.json`'s `protocol.roles`) |
| `systems/store-graph-carts.test.ts:89` (its `sms-sync` half) | sm `roles.test.ts` "whatever a loaded project stores for sms-sync, its node is handed settings it accepts": per stored config, the system builds, its repaired config is one the protocol half's own node parses unchanged, and the engine's document planned (`s.audio.systemCount()` counts the system after a block: a refused document leaves the engine on the last one, which had none); the placement of the role's node by type is the shell's, held: `systems/store-graph.test.ts:805` and `:1017` (trackfix-sync's node placed, every kind's stored config planning with no refusal); the risa half stays |
| `systems/store-role-union-carts.test.ts`, its 3 cases | sm `roles.test.ts`, the same 3 names, through `adopt` on the staged synthetic images; shell, held: `systems/store-role-union.test.ts:186`, `:230`, `:245` |
| `tracker/smsggdj-catalog.test.ts:24` (resolution) | sm `catalog.test.ts` "the catalog resolves off sms-sync, for both machines": the menu model builds `smsggdj-songs` for the marked SMS and GG images and no `inst-smsggdj` for a plain one; the catalog's `markerRole` is `sms-sync`, and the integration's `markerRole` is `sms-sync` with its `songs` the catalog (what `resolveTracker` resolves by); shell, held: `tracker/songCatalog.test.ts:11` (catalog resolution by marker role) and `graph/placed-roles.test.ts:83` and `fixtures-console/trackfix-catalog.test.ts:45` (`resolveTracker` by marker role) |
| `smsggdj-catalog:159`'s smsggdj line | sm `catalog.test.ts`, same name, smsggdj's line |
| `smsggdj-catalog:159`'s LSDj and risa lines | shell, new: `tracker/songCatalog.test.ts:22` gains LSDj's; `tracker/risa-catalogs.test.ts:41` gains risa's (Task 6) |
| `smsggdj-catalog`, its other 18 cases | sm `catalog.test.ts`, the same 18 names, verbatim |
| `tracker/working-song-save.test.ts:72`, `:82`, `:92`, `:103`, `:112`, `:123`, `:132`, `:159`, `:174`, `:194`, `:202`, `:533`, `:748`, `:792`, `:805`, `:950` (the 16 that call the catalog and codec alone) | sm `working-song.test.ts`, the same 16 names, verbatim; `:174` also asserts the catalog's `isBatteryBusy` is true of the holed battery and false of it packed (the cart's half of the busy wait) |
| `:613` "an echo-only edit is an unsaved change, and Save stores the echo" | sm `working-song.test.ts`, same name: `workingSongImageDirty` of the echo-edited image against the battery is true, and `commitWorkingSong` replaces slot 0 with that echo (`readSongEcho`); shell, held: twin `:150` (Save into the live battery) and `:180` (an unsaved song is an unsaved change) |
| `:716` "two slots with one block but different echo are different songs to the slot tracker" | sm `working-song.test.ts`, same name: the two images' `fingerprintOf` differ; `slotOfCleanSong` of Y with X's tracked slot answers index 1; a commit of edited Y tracked at 1 replaces 1 and leaves X's echo; shell, held: twin `:362` (an in-cart load re-syncs the tracking) |
| `:735` "a slot saved with out-of-range echo still matches once loaded, raw or sanitized" | sm `working-song.test.ts`, same name: `slotOfCleanSong` answers 0 for the raw and the sanitized echo; shell, held: twin `:362` |
| `:919` "playback rewriting the groove table does not drop the tracked slot" | sm `working-song.test.ts`, same name: `isPlaybackDrift` is true of the groove-rewritten image while playing, false of it stopped (true with `anyTransport`), and false of a new song; shell, new: twin "playback rewriting the groove keeps the tracked slot, and the same change on a stopped cart drops it" |
| `:962` "a CONT-only change is unsaved work, and Save writes just the options, not a second copy" | sm `working-song.test.ts`, same name: `workingSongImageDirty` is true of the settings-only change; the commit replaces slot 0, the battery keeps one song, and 0x3f62 to 0x3f68 hold the settings; the cart's `workingSongSavedWrites()` applied to its RAM leave its flag 0 and `workingSongDirty` false against the committed battery; shell, held: twin `:150` |
| `:983` "an unedited song the cart saves to a new row moves the tracking there, battery change alone" | sm `working-song.test.ts`, same name: `directorySignal` moves with the cart's own save; `slotOfCleanSong` of the drifted song against the grown battery answers 1; a commit of the edited song tracked at 1 leaves row 0's block whole; shell, held: twin `:741`; shell, new: twin "a drifted song the cart saves to a new row moves the tracking there" |
| `:1022` "playback drift onto an older version's exact tempo keeps tracking the version being played" | sm `working-song.test.ts`, same name: `isPlaybackDrift(sav, v2's slot, v1's content playing)` is true, though `slotOfCleanSong` alone answers 0; shell, new: twin "playback drift onto an older version's exact groove keeps tracking the version being played" |
| `:1054` "an explicit Load of a row the cart already matches tracks that row, not a twin elsewhere" | sm `working-song.test.ts`, same name: `slotImage(sav, 0)` is v1 clean and `slotOfCleanSong` of it with row 0's tracked slot answers 0; shell, new: twin, the same name (on drift) and "an explicit Load of a row whose twin is tracked tracks the row asked for" (two identical slots) |
| (none: `systemsStore.ts:1197`'s `anyTransport`) | shell, new: twin "a song restored without its transport keeps the slot its groove drifted from" |
| (none: `liveSav.ts:283-285`'s wait) | shell, new: twin "a host Save waits out the cart's own battery routine, then saves" |
| `working-song-save`'s other 31 cases (store flows, each with a twin of the same name in the trackfix file, checked by name; five of the catalog cases above, `:103`, `:123`, `:132`, `:159` and `:533`, have same-named twins too: `:229`, `:246`, `:259`, `:270`, `:284`, `:313`, `:328`, `:373`, `:387`, `:404`, `:427`, `:447`, `:464`, `:478`, `:501`, `:515`, `:572`, `:590`, `:628`, `:661`, `:670`, `:686`, `:698`, `:760`, `:775`, `:822`, `:844`, `:882`, `:903`, `:1008`, `:1042`) | shell, held: `working-song-save-trackfix.test.ts`, the same name (the reviewer checks each pair); cart: the catalog answers in sm `working-song.test.ts` and `catalog.test.ts`, and the real-core sm `sms-working-song-save` (Save into the battery, the carry), `sms-working-song-dirty`, `sms-live-song-load` and `sms-boot-timeline` |
| `tracker/working-song-fuzz.test.ts` (2 seeds' runs, 1 test) | sm `working-song-fuzz.test.ts`, the same test, seeds, weights, invariants and switches, over the SDK's mock projects (Task 8b: identical step counts and notes, the same mutations found); shell, held besides: `working-song-fuzz-trackfix.test.ts`'s run and its second run with playback drift and the cart's battery routine (Task 5) |

### Native tier

| Old case | New home |
|---|---|
| `app-song-recents-sms.test.ts:42` (both machines) | shell, held: `test-native/app-song-recents-trackfix.test.ts` (the owed project row, a Recent row's song landing after the latch); cart: sm `sms-boot-timeline.test.ts` (v0.45's latch, a write before it erased) and sm `catalog.test.ts` (`workingName`, `romName`) |
| `dsp-sms-sync-drift.test.ts:112` (both machines) | sm `dsp-sms-sync-drift.test.ts`, same names, `setPipeline` through the SDK's `DirectGraph` |
| `dsp-sms-sync.test.ts:145`, `:166`, `:213` (both machines) | sm `dsp-sms-sync.test.ts`, same names; GUARD B's negative control is `graph.setPipeline(id, [])` |
| `parity/sync-sms.test.ts` (4 cases + the baseline's keys) | smp `sync-sms.test.ts`, the same 4 case names (and Mesen's group's "the baseline holds only these cases"), against `smp/baseline/sync-sms.json`, copied unchanged |
| `project-role-union-sms.test.ts:49` | sm `roles.test.ts`, same name, through `s.project.load` of the same stale `.rplg` |
| `sms-boot-timeline.test.ts:113`, `:149`, `:192` (both machines) | sm `sms-boot-timeline.test.ts`, same names |
| `sms-layout.test.ts:73`, `:151`, `:207` | sm `sms-layout.test.ts`, same names |
| `sms-live-song-load.test.ts:47` | sm `sms-live-song-load.test.ts`, same name |
| `sms-render.test.ts:86`, `:99`, `:114`, `:133`, `:148` | sm `sms-render.test.ts`, same names, each render a spawned `retroplug-cli render` |
| `sms-render.test.ts:179` (`validateRenderOpts`) | shell, held: `test/render/render-classify.test.ts:291` (a song flag refused on a ROM with no tracker, a Game Boy ROM there) and `render-baseline`'s trackfix `songIndex`/`song` cases (a song flag accepted on a non-GB console); cart: sm `sms-render.test.ts:86` and `:99` (the flags accepted on sms and gg) |
| `sms-repaint.test.ts:67` | sm `sms-repaint.test.ts`, same name |
| `sms-sram.test.ts:95`, `:132`, `:162`, `:205` | sm `sms-sram.test.ts`, same names |
| `sms-working-song-dirty.test.ts:55` | sm `sms-working-song-dirty.test.ts`, same name |
| `sms-working-song-save.test.ts:73` | sm `sms-working-song-save.test.ts`, the same name, verbatim on the staged smsggdj cart (Mesen's own battery write: its overrun and empty refusals, the missing system, the stale, matching and wrong-length `expect`); and shell, new: `test-native/sram-write.test.ts` "writeSram lands in the live battery, readSram sees it that block, a conditional write is judged at apply" (on mGB, Task 6: the same contract on a second core, which stays when smsggdj leaves) |
| `sms-working-song-save.test.ts:101` | shell, new: `test-native/sram-write.test.ts`, the same name, verbatim (Task 6) |
| `sms-working-song-save.test.ts:134` (both machines) | sm `sms-working-song-save.test.ts`, same names: the catalog's `workingSongDirty` and `workingName` ("MYSONG", the name the unsaved list shows), the commit into the live battery, the cart's flag cleared by its saved writes, `workingSongDirty` false after, and the `.sav` holding the song after the system's teardown flush; shell, new: `test-native/trackfix-working-song-save.test.ts` "Save puts the working song in the battery and the .sav, and the teardown keeps it there" (on trackfix's real core: `hasUnsavedChanges`, the unsaved list's song item by name, `saveWorkingSong`, `flushDirtySram`, the teardown, `hasUnsavedChanges` false after); shell, held: twin `:150`, `:180` and `test-ui/working-song-trackfix.test.ts` |
| `sms-working-song-save.test.ts:169` (both machines) | sm `sms-working-song-save.test.ts`, same names: the image read, `reset`, the boot, the integration's `restoreWorkingSong` writes applied as `settleCarries` applies them, the song held a second on and still flagged, `workingSongDirty` true; shell, new: `test-native/trackfix-working-song-save.test.ts` "a reset carries an unsaved song through the boot that would blank it, still unsaved" (on trackfix's real core: `hasCarries` after the reset, `hasUnsavedChanges` true mid-boot, the settle loop, `hasUnsavedChanges` true after); shell, held: twin `:225`, `test-native/trackfix-construct-carry.test.ts` and `test-ui/working-song-trackfix.test.ts` |
| `smsggdj-render-baseline.test.ts`, "the matrix is the golden's" and "smsggdj renders to the files the golden records" | smp `render-baseline.test.ts`, the same two names, against `smp/golden/render-baseline.json`, copied unchanged |
| `smsggdj-render-baseline.test.ts`, the two pull cases | shell, held: `test-native/render-chunks.test.ts:48` (a host-synced render at every pull), `:53` and `:58` |

### UI tier

| Old case | New home |
|---|---|
| `test-ui/recent-smsggdj.test.ts:51` | shell, held: `test-ui/recent-trackfix.test.ts`; cart: sm `sms-boot-timeline` (the latch, the erased early write) and sm `catalog` (`romName` "smsggdj v0.45", `workingName`) |
| `test-ui/working-song-smsggdj.test.ts` (1 case) | shell, new: `test-ui/trackfix-construct-row.test.ts` (a construct-time row toggled in the open instance menu rebuilds the system under a new id, the menu follows it, open, and the rebuilt system's row reads the new value; Esc then closes it: `:72-91`'s menu half, Task 6b); shell, held: `test-ui/working-song-trackfix.test.ts` (the carry across a rebuild, the close prompt naming the song, Save & Quit) and `test-native/trackfix-construct-carry.test.ts` (a construct-time role edit carrying the song); cart: sm `sms-working-song-save` (the restore and the save into the battery) and Mesen's `test/cli/construct-edit.test.ts` (FM is a construct-time field of the Mesen role) |

### CLI tier

| Old case | New home |
|---|---|
| `tools/fixtures/ts-harness-console/tests/cart-roles.test.ts:27` | sm `roles.test.ts` "smsggdj boots on the SMS with its sync role" (and its GG twin, new) |

### The package's own tests

| Old case | New home |
|---|---|
| `packages/smsggdj/ts/test/sav.test.ts` (16), `rle.test.ts` (6), `renderHooks.test.ts` (4) | sm `sav.test.ts`, `rle.test.ts`, `render-hooks.test.ts`, the same names |
| `packages/smsggdj/ts/test/smsSync.test.ts` (13) | sm `sync-node.test.ts`, the same 13 names, on the protocol half's node |

### New, with no old counterpart

- sm `rom-rules.test.ts`: the cart rule held to `isSmsggdjRom`.
- `tools/fixtures/ts-harness-console/tests/node-rig.test.ts`: the SDK's `NodeRig` on `pack:trackfix/protocol`.
- `packages/native/test/packs/PackProtocol.test.cpp`: the protocol half as a module.
- `test/fixtures-console/trackfix-catalog.test.ts`: trackfix's busy byte and groove bit.
- `test-ui/trackfix-construct-row.test.ts`: the menu following a construct-time rebuild, on trackfix.
- `tools/fixtures/ts-harness-console/tests/mock-projects.test.ts` and
  `packages/native/node/test/mock-projects.test.mjs`: the SDK's mock projects on trackfix, and the Node SDK's refusal.
- `test-native/trackfix-working-song-save.test.ts`: the store's Save and carry on trackfix's real core.

---

### Task 0: the plan and the rules (controller)

- [ ] **Commit** this plan and the design doc's uncommitted edit: `git add docs/downloadable-packs-part6c1-plan.md
  docs/downloadable-packs-part6-design.md && git commit -m "docs: part 6c-1's plan"`.
- [ ] **Append** the "6c-1 additions" section (the last section of this plan) to
  `.superpowers/part6/implementer-rules.md`.
- [ ] **Full build once**: `./build.sh` (exit 0).

### Task 1: a test imports a pack's protocol half

**Files:** modify `packages/native/src/host/js/PackLoaderCore.cpp`, `packages/native/test/packs/PackProtocol.test.cpp`,
`spec/02-native-host.md` (`:1707`).

- [ ] **The wrapper**, in `PackLoaderCore.cpp`'s anonymous namespace, before `loadPackHalfImpl`:

```cpp
// A protocol half is global code, the IIFE tools/build-pack-halves.mjs writes: it appends its definitions to
// __rp_scriptNodes for the script host, and is no ES module. A test imports it as one
// (docs/downloadable-packs-part6c1-plan.md) whose default export is those definitions, in the order the bundle
// registers them (the manifest's): the bundle runs against a list of its own, and whatever the context held under the
// name is put back, so the import registers nothing there. A bundle that throws fails the import with its throw.
std::string protocolModule(const std::string& bundle) {
    std::string out =
        "const __rp_held = Object.getOwnPropertyDescriptor(globalThis, \"__rp_scriptNodes\");\n"
        "const __rp_nodes = [];\n"
        "globalThis.__rp_scriptNodes = __rp_nodes;\n"
        "try {\n";
    out += bundle;
    out +=
        "\n} finally {\n"
        "  if (__rp_held) Object.defineProperty(globalThis, \"__rp_scriptNodes\", __rp_held);\n"
        "  else delete globalThis.__rp_scriptNodes;\n"
        "}\n"
        "export default Object.freeze(__rp_nodes.slice());\n";
    return out;
}
```

- [ ] **`loadPackHalfImpl`**: the refusal drops `protocol` (`if (!pack || half == "native" || half == "script" || half
  == "kinds")`), and the read becomes:

```cpp
    const std::string read((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    // A protocol half is wrapped as a module of its definitions (protocolModule); every other half is one already.
    const std::string source = half == "protocol" ? protocolModule(read) : read;
```

  The comment above the refusal says `native` (a library), `script` (a device bundle) and `kinds` (registrations into
  the built-in script contexts) are no modules, and a protocol half is served wrapped.
- [ ] **The Catch2 case** (`PackProtocol.test.cpp:110`, "the pack list carries a protocol half's data, and
  pack:<id>/protocol is no module"): renamed "the pack list carries a protocol half's data, and pack:<id>/protocol is a
  module of its definitions that registers none"; the last `CHECK` becomes:

```cpp
    // A test imports the half as a module: its default export is the definitions, in the manifest's order, and the
    // context's own list is untouched (none here before, none after).
    CHECK(rt.eval("import('pack:protofix/protocol').then((m) => { globalThis.__pt = m.default.map((n) => n.id).join(); "
                  "}, (e) => { globalThis.__pt = 'error ' + e.message; });",
                  JS_EVAL_TYPE_MODULE) == "rp.protofix.up,rp.protofix.idle");
    CHECK(rt.eval("globalThis.__pt = typeof globalThis.__rp_scriptNodes;", JS_EVAL_TYPE_GLOBAL) == "undefined");
    // A context that already holds a list keeps it, and its contents.
    BareRuntime other;
    rp::host::installBarePackLoader(other.ctx, table, nullptr, 0);
    CHECK(other.eval("globalThis.__rp_scriptNodes = ['kept']; import('pack:protofix/protocol').then((m) => { "
                     "globalThis.__pt = m.default.length + ' ' + globalThis.__rp_scriptNodes.join(); }, (e) => { "
                     "globalThis.__pt = 'error ' + e.message; });",
                     JS_EVAL_TYPE_MODULE) == "2 kept");
```

  The file's header (`:1-3`) adds "and served to a test as a module of its definitions".
- [ ] **spec/02** `:1707`: "Both module loaders refuse `pack:<id>/protocol`, as they refuse `script`." becomes "Both
  module loaders serve `pack:<id>/protocol` to a test as a module whose default export is the half's definitions (the
  bundle runs against a list of its own, and the context's `__rp_scriptNodes` is put back); the shell never imports one
  (the loader commits the data halves from the pack list), and `script`, `native` and `kinds` stay refused."
- [ ] **Verify** (exit 0 each):
  - `cmake --build build --target retroplug-packs-test retroplug-cli -j"$(nproc)"`
  - `build/bin/retroplug-packs-test "[packs-protocol]"`
  - `pnpm test:plugin` (the whole Catch2 tier: `retroplug-packs-test` and `retroplug-packs-heap-test` among it)
  - The probe: `.superpowers/part6/c1-probe/tests/probe.test.ts` (scratch, written while planning) run as
    `RETROPLUG_PACK_PATH="$PWD/build/packs/smsggdj/0.1.0" build/bin/retroplug-cli test .superpowers/part6/c1-probe/tests
    --out .superpowers/part6/c1-probe/out` now prints `protocol ok [ "default" ]` where it printed the refusal.
  - `pnpm check:docs`
- [ ] **Commit:** `packs: a test imports a pack's protocol half as a module of its node definitions`

### Task 2: the SDK serves the node rig and declares setPipeline

**Files:** modify `packages/retroplug/scripts/lib/contracts.mjs` (`SHELL_IMPORTS`), `packages/retroplug/cli/sdk.ts`,
`packages/retroplug/cli/sdk-types.d.ts`, `packages/retroplug/cli/sdkSurfaceCheck.ts`, `tools/run-cli-ts-tests.sh`,
`spec/09-cli-debugging.md`. Create `tools/fixtures/ts-harness-console/tests/node-rig.test.ts`.

- [ ] **The contract** (`contracts.mjs`, after `@retroplug/testing`):

```js
  { specifier: "@retroplug/testing/rig", reason: "the script-node rig the SDK serves a pack's node tests (NodeRig)" },
```

- [ ] **`sdk.ts`**, after the `DirectGraph` export:

```ts
// A script node driven as the script host drives one (packages/testing/ts/rig.ts), for a pack's own node tests. The
// node a test drives is its pack's: `(await import("pack:<id>/protocol")).default` is the protocol half's definitions
// in its manifest's order, each carrying the pack's own bundled copy of core's node API, which is the copy the pack
// ships. So the SDK serves the rig and declares the node types it drives, and defines no node of its own.
export { NodeRig } from "@retroplug/testing/rig";
export type { BlockSpec, In, Sent } from "@retroplug/testing/rig";
```

- [ ] **`sdk-types.d.ts`**: `DirectGraph` gains, after `setRouting`:

```ts
  /** System `id`'s roles, in order, placed as the protocol nodes their kinds have, each role's config its node's
   *  settings (a role kept from the last call keeps its node and its state). A role with no node is left out, and so
   *  is one whose kind is already placed or whose node would write an input an earlier role's node writes, which
   *  `leftOut` hears of. `[]` removes every protocol node the system had. False when `id` is not placed here, or the
   *  document did not plan. */
  setPipeline(
    id: number,
    roles: { kind: string; config: Record<string, unknown> }[],
    leftOut?: (role: { kind: string; input: string | null; by: string }) => void,
  ): boolean;
```

  and a section before "The menu model":

```ts
// ─── Script-node tests (NodeRig over a pack's protocol half). ──────────────────────────────────────────

/** The transport a block carries: its sample rate, tempo, position at the block's start, and whether it plays. */
export interface NodeTransport {
  sampleRate: number;
  tempo: number;
  ppq: number;
  playing: boolean;
}

/** A message an events or bytes input hands a node; `data` is valid only during the process call. */
export interface NodeMessage {
  frame: number;
  data: Uint8Array;
  flags: number;
}

/** A control input's or a param's stream for one block: its start value, then its frame-ordered changes. */
export interface ControlStream {
  start: number;
  changes: readonly { frame: number; value: number }[];
}

/** The block a node's process call is handed (packages/core/ts/defineNode.ts's Block). */
export interface NodeBlock {
  frames: number;
  transport: NodeTransport;
  audio(port: string): Float32Array[];
  messages(port: string): readonly NodeMessage[];
  send(port: string, frame: number, data: ArrayLike<number>, flags?: number): boolean;
  forward(port: string, message: { frame: number; data: ArrayLike<number>; flags?: number }): boolean;
  control(id: string): ControlStream;
  emit(port: string, frame: number, value: number): boolean;
}

/** A node instance its definition's create made. */
export interface NodeInstance<S = unknown> {
  process(block: NodeBlock): void | "fault";
  activate?(sampleRate: number, maxFrames: number): boolean | void;
  portsChanged?(connected: readonly boolean[]): void;
  onSettings?(settings: S): void;
}

/** One port of a node's resolved layout. */
export interface NodePort {
  id: string;
  dir: string;
  kind: string;
  capacity?: { messages: number; bytes: number };
}

/** A node definition as core's defineNode returns it, the view a test drives: a pack's protocol half
 *  (`import("pack:<id>/protocol")`) default-exports a list of them, in its manifest's order. */
export interface DefinedNode<S> {
  id: string;
  reshapes?: true;
  parseSettings(raw: unknown): S;
  layout(settings: S): { ports: NodePort[]; params: unknown[] };
  descriptor(): { id: string; ports: NodePort[]; settings?: unknown };
  create(ctx: { settings: S; sampleRate: number; maxFrames: number }): NodeInstance<S>;
}

/** An input message as a test writes it. */
export interface In {
  frame: number;
  data: number[];
  flags?: number;
}

/** One send, in the order the node made it. */
export interface Sent {
  port: string;
  /** The frame the node sent. */
  frame: number;
  /** The frame the port's queue holds it at: raised to the last one sent on the port this block. */
  queued: number;
  data: number[];
  flags: number;
}

/** One block a test runs: its length, its transport (stopped at 0 ppq, 120 bpm and 44.1 kHz unless given), its inputs'
 *  messages and its controls' streams, by port. */
export interface BlockSpec {
  frames: number;
  playing?: boolean;
  ppq?: number;
  tempo?: number;
  sampleRate?: number;
  inputs?: Record<string, readonly In[]>;
  controls?: Record<string, ControlStream>;
}

/** A script node driven as the script host drives one, over a stand-in for its Block (packages/testing/ts/rig.ts):
 *  settings parsed on the control side and crossed as JSON, a plan swap's onSettings only when they changed, a block
 *  that holds the node to its layout and throws once its process call has returned, and every send recorded. */
export declare class NodeRig<S> {
  node: NodeInstance<S>;
  settings: S;
  /** How many instances create made: 1, and one more for each settings change the definition does not reshape. */
  creates: number;
  /** The last block's sends, kept when its process threw. */
  last: Sent[];
  /** What each of the last block's sends was handed, index for index with `last`. */
  sources: ArrayLike<number>[];
  readonly def: DefinedNode<S>;
  readonly sampleRate: number;
  readonly maxFrames: number;
  constructor(def: DefinedNode<S>, raw?: unknown, sampleRate?: number, maxFrames?: number);
  /** New settings at a plan swap; true when the node saw the change (settings unchanged by their JSON reach no hook,
   *  and a changed layout without `reshapes` is a new instance). */
  set(raw: unknown): boolean;
  /** The layout's ports, each as `dir kind id`. */
  ports(): string[];
  /** One block, and every send it made; a throw from process is the caller's, the sends before it kept in `last`. */
  run(spec: BlockSpec): Sent[];
}
```

  (Read `packages/testing/ts/rig.ts` and `packages/core/ts/defineNode.ts` while writing it: a field the real types
  carry that this omits is fine, one this invents is not.)
- [ ] **`sdkSurfaceCheck.ts`**, after the menu model's lines:

```ts
// The node rig: its data shapes exactly, the class and the definition it drives one-way (the declaration is a curated
// view of core's defineNode types, which cli/ may not import: the real definition type is read off the class).
type RealDefinedNode = ConstructorParameters<typeof Sdk.NodeRig<{ machine: string }>>[0];
export type _In = Assert<Exact<Sdk.In, Dts.In, "In">>;
export type _Sent = Assert<Exact<Sdk.Sent, Dts.Sent, "Sent">>;
export type _BlockSpec = Assert<Exact<Sdk.BlockSpec, Dts.BlockSpec, "BlockSpec">>;
export type _DefinedNode = Assert<
  Covers<RealDefinedNode, Dts.DefinedNode<{ machine: string }>,
    "DefinedNode: the declaration describes a member core's node definitions do not have">
>;
export type _NodeRig = Assert<
  Covers<InstanceType<typeof Sdk.NodeRig>, InstanceType<typeof Dts.NodeRig>,
    "NodeRig: the declaration describes a member the class does not have">
>;
export type _NodeRigCtorArity = Assert<
  Exact<ConstructorParameters<typeof Sdk.NodeRig>["length"], ConstructorParameters<typeof Dts.NodeRig>["length"],
    "NodeRig's constructor takes a different number of arguments than the declaration says">
>;
```

  `_DirectGraph` (`:145`) already holds `setPipeline` one-way. If `_BlockSpec`'s `Exact` fails only because the two
  `ControlStream` declarations are distinct types, make it `Covers` both ways and say so in the report.
- [ ] **The fixture leg**, `tools/fixtures/ts-harness-console/tests/node-rig.test.ts`:

```ts
// The SDK's NodeRig drives a pack's protocol node, imported from the pack's own protocol half (pack:<id>/protocol,
// docs/downloadable-packs-part6c1-plan.md): trackfix's sync node, RetroPlug's own fixture, so the shell holds the
// mechanism whatever cart uses it. Run by tools/run-cli-ts-tests.sh section 9e with trackfix on the pack path (the
// default mode) or installed (the pack mode).
import { test, expect, NodeRig } from "retroplug-cli";

const nodes = (await import("pack:trackfix/protocol")).default as readonly unknown[];

test("the protocol half is its definitions, in the manifest's order, and registers none in this context", () => {
  expect(nodes.map((n) => (n as { id: string }).id)).toEqual(["rp.trackfix.sync"]);
  expect((globalThis as Record<string, unknown>).__rp_scriptNodes).toBe(undefined);
});

test("the sync node sends nothing while stopped and a note-on and note-off pair per beat at 120 bpm", () => {
  const rig = new NodeRig(nodes[0] as never, {});
  expect(rig.ports()).toEqual(["out bytes bytes"]);
  expect(rig.run({ frames: 22050, playing: false, ppq: 0, tempo: 120 })).toEqual([]);
  const sent = rig.run({ frames: 22050, playing: true, ppq: 0, tempo: 120 });
  expect(sent.map((m) => ({ port: m.port, frame: m.frame, data: m.data }))).toEqual([
    { port: "bytes", frame: 0, data: [0x90, 60, 0x7f] },
    { port: "bytes", frame: 11025, data: [0x80, 60, 0] },
  ]);
  expect(rig.set({ note: 72 })).toBe(true);
  expect(rig.run({ frames: 22050, playing: true, ppq: 1, tempo: 120 })[0].data).toEqual([0x90, 72, 0x7f]);
  expect(rig.creates).toBe(1);
  expect(() => rig.set({ note: 500 })).toThrow();
});
```

  (The second case is `test/fixtures-console/trackfix-catalog.test.ts:268`'s, through the half. If the CLI's control
  context does hold a `__rp_scriptNodes` of its own, the first case asserts that it is the same object before and after
  the import instead, and the report says so.)
- [ ] **Section 9e** of `tools/run-cli-ts-tests.sh`, after 9c's refusal leg:

```bash
# 9e. The SDK's node rig (NodeRig) on a pack's protocol half, imported as a module (pack:<id>/protocol): trackfix's
#     sync node, on the path in the default mode and installed in the pack mode.
NR="$TMP/node-rig"
mkdir -p "$NR/tests"
cp "$FIX/ts-harness-console/tests/node-rig.test.ts" "$NR/tests/"
RETROPLUG_PACK_PATH="$(packpath "$TF_PATH")" \
	"$CLI" test "$NR/tests" --out "$TMP/build-node-rig" --fail-on-skip >"$TMP/node-rig.out" 2>&1
check "node rig: a test drives trackfix's protocol node through the SDK" 0 $?
contains "node rig: ...every case passed" "$TMP/node-rig.out" "# 2 passed, 0 skipped, 0 failed"
```

- [ ] **spec/09**, a bullet after "The menu model": "**A pack's node tests**: `NodeRig` drives a script node as the
  script host does (settings parsed and crossed as JSON, a block held to the layout, every send recorded), over the
  definitions a test imports from its pack's protocol half (`(await import("pack:<id>/protocol")).default`, in the
  manifest's order); the SDK declares the node types it drives (`DefinedNode`, `NodeBlock`, ...) and defines no node.
  `DirectGraph.setPipeline(id, roles)` places a directly built system's protocol roles (`[]` removes them)." The verb
  table gains a row `| Node tests | new NodeRig(def, settings), then run / set / ports |`.
- [ ] **Verify** (exit 0 each): `pnpm typecheck`; `pnpm check:boundaries`; `pnpm test script/` (the shared-module and
  bundle cases; a case listing the CLI's module set may need the new module: add it, and say so); `pnpm test
  boundaries`; `cmake --build build --target retroplug-cli retroplug-cli-packs retroplug-sdk -j"$(nproc)"`;
  `pnpm test:cli-ts`; `pnpm test:cli-ts:packs`; `pnpm test:node`; `pnpm check:docs`. Then the negative proof: with
  `setPipeline` removed from the declaration once, `pnpm typecheck` still passes (one-way `Covers`), and with a member
  `nope(): void` added to the declared `NodeRig`, it fails naming NodeRig; restore both.
- [ ] **Commit:** `cli: the SDK serves NodeRig for a pack's protocol node, and declares DirectGraph.setPipeline`

### Task 2b: the SDK's mock projects, over the CLI's rp:mock host

**Files:**
- Create `packages/retroplug/src/mockProjectTypes.ts`, `packages/retroplug/testing/mockHost.ts`,
  `tools/fixtures/ts-harness-console/tests/mock-projects.test.ts`,
  `packages/native/node/test/mock-projects.test.mjs`.
- Modify `tools/build-shared-modules.mjs` (the cli set's hosts), `packages/retroplug/cli/sdk.ts`,
  `packages/retroplug/cli/sdk-types.d.ts`, `packages/retroplug/cli/sdkSurfaceCheck.ts`,
  `packages/retroplug/test/script/shared-modules.test.ts`, `packages/native/node/test/run.mjs`,
  `tools/run-cli-ts-tests.sh`, `spec/09-cli-debugging.md`, `spec/06-build-test.md` (`:113`).

What it is: a test drives a tracker cart's catalog through the shell's own tracker host, over a backend that runs no
core, and writes the cart's work RAM and battery itself between "blocks": smsggdj's randomized fuzz (Task 8b) is such a
model, and risa's working-song tests could be one. It is 6b-1's menu-model mechanism again (`0ea7d2a8e`, `5b7f074b3`):
a third host of the cli shared-module set, `rp:mock`, in the set's table (registered with the shared modules,
unevaluated, and run the first time something imports it), which the SDK imports **by name**, so `rp:sdk` carries none
of it and the Node SDK, which has no such host, rejects. The surface is what that fuzz uses and nothing more.

- [ ] **The shapes**, `src/mockProjectTypes.ts` (types only; `cli/` and `testing/` may import `src/`): the views are
  `Pick`s of the real classes, so the compiler holds the host to them, plus the mock's own members.

```ts
// The shapes of the SDK's mock projects (docs/downloadable-packs-part6c1-plan.md): a store graph over an in-memory
// backend that runs no core, and the shell's tracker-host verbs bound to it, for a test that models a tracker cart
// (writes its work RAM and battery itself) against the host. The SDK's mockProjects hands them to a session, the host
// (testing/mockHost.ts) builds them; cli/sdk-types.d.ts declares the same shapes for consumers, and
// cli/sdkSurfaceCheck.ts holds the declaration to these one-way. Only what a tracker-host fuzz uses is here.
import type { ControlPlaneBackend } from "./backend";
import type { ProjectStore } from "./projectStore";
import type { SystemsStore } from "./systemsStore";
import type { LiveSavTarget, WorkingSongSave } from "./tracker/liveSav";
import type { UnsavedItem } from "./unsavedChanges";

/** What the mock recorded of a system it built: the savestate and battery it was seeded with. */
export interface MockBootView {
  readonly stateBytes?: Uint8Array;
  readonly sramBytes?: Uint8Array;
}

/** The backend: the control plane's file, memory and graph calls (a test may wrap any of them), and the mock's own
 *  seeding of files and of each system's work RAM and battery. */
export type MockBackendView = Pick<
  ControlPlaneBackend,
  "readFile" | "readRam" | "readSram" | "writeRam" | "writeSram" | "setGraph" | "readState" | "unzip"
> & {
  seed(path: string, contents: string | Uint8Array): void;
  setRam(id: number, bytes: Uint8Array): void;
  setSram(id: number, bytes: Uint8Array): void;
  bootOf(system: number): MockBootView | undefined;
};

/** The systems store's members a tracker-host model drives. */
export type MockSystemsStore = Pick<
  SystemsStore,
  | "addSystem" | "currentId" | "hasCarries" | "isRestoringSong" | "loadSram" | "loadState" | "newSramAs"
  | "observeWorkingSongs" | "pendingCarry" | "primary" | "reloadSystem" | "reset" | "saveState" | "setFocus"
  | "setRoleConfig" | "settleCarries" | "swapRom" | "systems" | "workingSongImage"
>;

/** The project store's members a tracker-host model drives, with its systems store. */
export type MockProjectStore = Pick<
  ProjectStore,
  "save" | "exportBytes" | "loadBytes" | "requestSong" | "settleSong" | "confirmSong" | "cancelSong" | "hasSongRequest"
> & { readonly systems: MockSystemsStore };

/** One mock project: its backend, its stores, and the tracker host's verbs bound to them (the shell's
 *  src/tracker/liveSav.ts and src/unsavedChanges.ts). */
export interface MockProject {
  readonly backend: MockBackendView;
  readonly project: MockProjectStore;
  saveWorkingSong(sys: LiveSavTarget): Promise<WorkingSongSave>;
  mutateLiveSav(sys: LiveSavTarget, fn: (sav: Uint8Array) => Uint8Array | null): boolean;
  savEditWouldDiscard(sys: LiveSavTarget): boolean;
  songLoadWouldDiscard(sys: LiveSavTarget): boolean;
  unsavedChanges(): UnsavedItem[];
  hasUnsavedChanges(): boolean;
}

/** A session's mock projects: each `create()` a fresh backend and store graph, over the packs this context loaded. */
export interface MockProjects {
  create(): MockProject;
}
```

  (Read each member's real signature while writing: a `Pick` of a name that is not there fails to compile, which is the
  point. Export `UnsavedItem`, `LiveSavTarget` and `WorkingSongSave` where they are declared if they are not exported.
  Add a member only when Task 8b's port needs it, and say so.)
- [ ] **The host**, `testing/mockHost.ts` (the mock's own folder; rule 9 does not judge `testing/`):

```ts
// The CLI's mock host (rp:mock): a host of the cli shared-module set, registered in the set's table, which the SDK's
// mockProjects imports by name (docs/downloadable-packs-part6c1-plan.md). Each project is a MockBackend (no core: the
// test writes each system's work RAM and battery) under a ProjectStore built over the registries this context holds,
// the packs the session loaded included, and the tracker host's verbs bound to the two.
import { MockBackend } from "./mockBackend";
import { ProjectStore } from "../src/projectStore";
import { RecentStore } from "../src/recentStore";
import { buildAppRegistry } from "../src/appHost";
import { mutateLiveSav, saveWorkingSong, savEditWouldDiscard, songLoadWouldDiscard } from "../src/tracker/liveSav";
import { hasUnsavedChanges, unsavedChanges } from "../src/unsavedChanges";
import type { Session } from "../src/bootSession";
import type { MockProject, MockProjects } from "../src/mockProjectTypes";

/** A session's mock projects. The session is asked for so its packs have loaded before a project's registry is
 *  built. */
export async function openMockProjects(_session: Session): Promise<MockProjects> {
  return {
    create(): MockProject {
      const backend = new MockBackend("/cfg");
      const project = new ProjectStore(backend, new RecentStore(backend), buildAppRegistry());
      const systems = project.systems;
      return {
        backend,
        project,
        saveWorkingSong: (sys) => saveWorkingSong(backend, systems, sys),
        mutateLiveSav: (sys, fn) => mutateLiveSav(backend, systems, sys, fn),
        savEditWouldDiscard: (sys) => savEditWouldDiscard(systems, sys),
        songLoadWouldDiscard: (sys) => songLoadWouldDiscard(systems, sys),
        unsavedChanges: () => unsavedChanges(backend, project),
        hasUnsavedChanges: () => hasUnsavedChanges(backend, project),
      };
    },
  };
}
```

- [ ] **The set's table**: `tools/build-shared-modules.mjs`'s cli hosts gain, after `rp:menu`,
  `{ name: "rp:mock", entry: path.join(SHELL, "testing/mockHost.ts"), table: true },` with the comment "The SDK's mock
  host (testing/mockHost.ts): in the set's table, imported by name, as rp:menu"; the header's cli line names it.
  `shared-modules.test.ts`'s cli case (`5b7f074b3`'s form) expects the hosts `["rp:cli", "rp:sdk", "rp:menu",
  "rp:mock"]`, the table ending `rp:menu`, `rp:mock`, each table host's imports earlier in the table or external, and
  `rp:sdk`'s closure holding no `/testing/mockBackend.ts`.
- [ ] **The SDK**, `cli/sdk.ts`, after `menuModel`:

```ts
// Mock projects (docs/downloadable-packs-part6c1-plan.md): a store graph over an in-memory backend that runs no core,
// with the tracker host's verbs bound to it, for a test that models a tracker cart against the host. Its host, rp:mock
// (testing/mockHost.ts), sits in the CLI's module table and is imported by name, as rp:menu is; the Node addon's SDK
// has none and rejects.
export async function mockProjects(session: Session): Promise<MockProjects> {
  let host: { openMockProjects(session: Session): Promise<MockProjects> };
  try {
    host = (await importByName("rp:mock")) as typeof host;
  } catch (e) {
    throw new Error("mockProjects: this host serves no mock projects (the retroplug-cli binary's rp:mock does; the " +
      `Node addon's SDK has none): ${e instanceof Error ? e.message : String(e)}`);
  }
  return host.openMockProjects(session);
}
export type {
  MockBackendView, MockBootView, MockProject, MockProjects, MockProjectStore, MockSystemsStore,
} from "../src/mockProjectTypes";
```

  (`MockProjects` imported as a type at the file's top beside `MenuModel`.)
- [ ] **The declaration**, `sdk-types.d.ts`, a section after the menu model's: `mockProjects(session: Session):
  Promise<MockProjects>`, and hand-written `MockBootView`, `MockBackendView`, `MockSystemsStore`, `MockProjectStore`,
  `MockProject`, `MockProjects` with each member's real signature written out over the declaration's own types (its
  `Session`, `SystemView`, `LoadOutcome` where they fit; `WorkingSongImage`, `TrackedSlot`, `LiveSavTarget`,
  `WorkingSongSave` and `UnsavedItem` declared beside them from `packages/tracker/ts/songCatalog.ts`,
  `src/tracker/liveSav.ts` and `src/unsavedChanges.ts`, documented as there). A parameter or result type the
  declaration does not carry is written as the narrowest shape the members use (`setGraph`'s request as `{ readonly
  slots: readonly number[] }`, its result `{ ok: boolean }`).
- [ ] **The check**, `sdkSurfaceCheck.ts`:

```ts
// Mock projects: the real shapes cover the declared ones (the declaration is a curated view: a store member's real
// parameter types are wider than the views it declares), and the function by its use below.
export type _MockProjects = Assert<
  Covers<Sdk.MockProjects, Dts.MockProjects, "MockProjects: the declaration describes a member the host does not build">
>;
export type _MockProject = Assert<
  Covers<Sdk.MockProject, Dts.MockProject, "MockProject: the declaration describes a member the host does not build">
>;
```

  and, in the usage function, `void mockProjects(s).then((m) => m.create().project.systems.systems());`. The two
  name-set checks already hold `mockProjects` declared and exported. If a `Covers` fails only on a method whose real
  parameter is a store's own class (method bivariance cannot reconcile a view with the class), declare that parameter as
  the real one's declared counterpart and say so in the report.
- [ ] **The fixture leg**, `tools/fixtures/ts-harness-console/tests/mock-projects.test.ts`:

```ts
// The SDK's mock projects (mockProjects): a store graph over an in-memory backend that runs no core, with the tracker
// host's verbs bound to it, proved on trackfix, RetroPlug's own fixture tracker cart: the test writes the cart's work
// RAM and battery itself, and the shell's Save, unsaved-changes list and slot tracking answer as over the real engine.
// Run by tools/run-cli-ts-tests.sh section 9f with trackfix on the pack path (the default mode) or installed (the pack
// mode).
import { test, expect, bootSession, mockProjects } from "retroplug-cli";

(globalThis as { __rp_timersPumped?: boolean }).__rp_timersPumped = false; // a Save's first look decides
const s = bootSession();
const mock = await mockProjects(s);

// trackfix's 16-byte ROM: "RPFX" 0x1A, version 1, flags 3 (battery and tracker), 0, the title.
const ROM = Uint8Array.from([0x52, 0x50, 0x46, 0x58, 0x1a, 1, 3, 0, ...Array.from("TRAKFIX1", (c) => c.charCodeAt(0))]);
/** trackfix's work RAM: the boot latch up, the edited flag, a 4-character name and a note. */
function ram(name: string, note: number, edited: boolean): Uint8Array {
  const r = new Uint8Array(16);
  r[9] = 1;
  r[10] = edited ? 1 : 0;
  for (let i = 0; i < 4; i++) r[11 + i] = i < name.length ? name.charCodeAt(i) : 0x20;
  r[15] = note;
  return r;
}

test("a mock project carries trackfix with no core, and the tracker host saves its song into the battery", async () => {
  const m = mock.create();
  const { backend, project } = m;
  backend.seed("/roms/tf.rpfix", ROM);
  const id = project.systems.addSystem("/roms/tf.rpfix")!;
  backend.setSram(id, new Uint8Array(32));
  backend.seed("/roms/tf.sav", new Uint8Array(32));
  project.save("/proj/p.rplg");
  backend.setRam(id, ram("LIVE", 70, true));
  expect(m.hasUnsavedChanges()).toBe(true);
  expect(m.unsavedChanges().some((i) => i.kind === "song" && i.name === "LIVE")).toBe(true);
  const sys = project.systems.systems()[0];
  expect(m.savEditWouldDiscard(sys)).toBe(true);
  expect(await m.saveWorkingSong(sys)).toEqual({ kind: "saved", index: 0, replaced: false });
  expect(backend.readRam(id)![10]).toBe(0); // the cart's own flag, cleared as its save clears it
  expect(backend.readSram(id)![3]).toBe(0x54); // the battery's magic, "TF", now written
  expect(m.hasUnsavedChanges()).toBe(false);
  expect(m.savEditWouldDiscard(sys)).toBe(false);
  expect(m.songLoadWouldDiscard(sys)).toBe(false);
  project.systems.observeWorkingSongs();
  expect(project.systems.workingSongImage(id)!.slot!.index).toBe(0);
  expect(m.mutateLiveSav(sys, (sav) => sav.slice())).toBe(true);
});

test("each project is fresh and its own, and the session's engine builds nothing for it", () => {
  const a = mock.create();
  const b = mock.create();
  a.backend.seed("/roms/only-a.rpfix", ROM);
  expect(a.backend.readFile("/roms/only-a.rpfix")).toEqual(ROM);
  expect(b.backend.readFile("/roms/only-a.rpfix")).toBe(null);
  expect(a.project.systems.addSystem("/roms/only-a.rpfix") !== null).toBe(true);
  expect(b.project.systems.systems().length).toBe(0);
  expect(s.audio.systemCount()).toBe(0);
});
```

- [ ] **Section 9f** of `tools/run-cli-ts-tests.sh`, after 9e:

```bash
# 9f. The SDK's mock projects (mockProjects, over the rp:mock host): a store graph with no core, on trackfix (on the
#     path in the default mode, installed in the pack mode).
MP="$TMP/mock-projects"
mkdir -p "$MP/tests"
cp "$FIX/ts-harness-console/tests/mock-projects.test.ts" "$MP/tests/"
RETROPLUG_PACK_PATH="$(packpath "$TF_PATH")" \
	"$CLI" test "$MP/tests" --out "$TMP/build-mock-projects" --fail-on-skip >"$TMP/mock-projects.out" 2>&1
check "mock projects: a session's tracker host saves trackfix's song with no core" 0 $?
contains "mock projects: ...every case passed" "$TMP/mock-projects.out" "# 2 passed, 0 skipped, 0 failed"
```

- [ ] **The Node SDK refuses**: `packages/native/node/test/mock-projects.test.mjs` is `menu-model.test.mjs` with
  `sdk.mockProjects(sdk.bootSession())` rejecting `/retroplug-cli binary/`; `run.mjs` lists it.
- [ ] **spec/06** (`:113`): "the third, `rp:menu` (...), is an entry of the set's table" becomes "the third and fourth,
  `rp:menu` (...) and `rp:mock` ([testing/mockHost.ts](../packages/retroplug/testing/mockHost.ts), the SDK's
  `mockProjects` host), are entries of the set's table". **spec/09**, a bullet after the node-test one: "**Mock
  projects**: `mockProjects(session)` hands a test fresh projects over an in-memory backend that runs no core
  (`create()`), with the tracker host's verbs bound to each (`saveWorkingSong`, `mutateLiveSav`, `savEditWouldDiscard`,
  `songLoadWouldDiscard`, `unsavedChanges`, `hasUnsavedChanges`): a test that models a tracker cart writes its work RAM
  and battery itself (`backend.setRam`, `setSram`) and drives the stores. The Node SDK rejects."
- [ ] **Verify** (exit 0 each): `pnpm typecheck` (the `Pick`s and the surface check); `pnpm check:boundaries`; `pnpm
  test script/`; `cmake --build build --target retroplug-cli retroplug-cli-packs retroplug-sdk -j"$(nproc)"`;
  `pnpm test:cli-ts` and `pnpm test:cli-ts:packs` (section 9f, 2 passed); `pnpm test:node` (the refusal);
  `pnpm check:docs`. Once, with `rp:mock`'s table entry removed in a scratch edit, 9f fails with the SDK's
  "serves no mock projects" message; restore.
- [ ] **Commit:** `cli: the SDK's mockProjects serve a store graph with no core and the tracker host's verbs, over rp:mock`

### Task 3: trackfix gains a busy byte, a groove bit and its play state

**Files:** modify `packages/native/test/packs/console-fixture/tracker/ts/format.ts`, `.../tracker/ts/catalog.ts`,
`packages/retroplug/test/_trackfix.ts`, `packages/retroplug/test/fixtures-console/trackfix-catalog.test.ts`,
`packages/native/test/packs/console-fixture/README.md` (the RAM table's 9 to 15 row).

- [ ] **`format.ts`**:
  - The header's RAM line: "15 note (bits 0 to 6; 0 = no song) and its groove (bit 7: what the cart's playback
    rewrites, which no edit and no save flag records; the core reads bits 0 to 6 alone, so the groove sounds nothing)".
    The battery line: "a slot's note byte carries its song's groove in bit 7, as RAM 15 does; 25 the tracked slot (0xFF
    none); 26 busy (non-zero while the cart is mid-way through its own battery routine: a host save waits it out); 27
    to 31 zero".
  - `TF_RAM` gains `GROOVE: 0x80`; `TF_SAV` gains `BUSY_AT: 26`.
  - `TfSlot` gains `/** The song's groove bit, present only when set. */ groove?: true;`.
  - `encodeSlot`: `Uint8Array.from([...nameBytes(slot.name), (slot.note & 0x7f) | (slot.groove ? TF_RAM.GROOVE : 0)])`.
  - `decodeSlots`: `const byte = hasMagic(sav) ? sav[at + 4] : 0; const note = byte & 0x7f;` and
    `out.push(note === 0 ? null : { name: nameOf(sav.subarray(at, at + 4)), note, ...(byte & TF_RAM.GROOVE ? { groove:
    true as const } : {}) });`.
  - `decodeSongFile`: the same split of `bytes[8]`.
  - `imageOf(name, note, edited, groove = false)`: its block is `Uint8Array.of((note & 0x7f) | (groove ? TF_RAM.GROOVE
    : 0))`; its doc names the bit.
  - `imageWrites`: `bytes[TF_RAM.NOTE - TF_RAM.EDITED] = image.block[0] ?? 0;` (the whole byte: a carry puts the groove
    back).
  - `ramOf(o: { booted?, edited?, name?, note?, groove?: boolean; playing?: boolean })`: `ram[TF_RAM.NOTE] = ((o.note ??
    0) & 0x7f) | (o.groove ? TF_RAM.GROOVE : 0);` and `ram[TF_RAM.GATE] = o.playing ? 1 : 0;`.
  - New, after `withTracked`:

```ts
/** Whether the cart is mid-way through its own battery routine (byte 26): a battery with no magic never is. */
export function isBusy(sav: Uint8Array): boolean {
  return hasMagic(sav) && sav[TF_SAV.BUSY_AT] !== 0;
}

/** A copy of `sav` with the busy byte set or cleared. */
export function withBusy(sav: Uint8Array, busy: boolean): Uint8Array {
  const out = sav.slice();
  out[TF_SAV.BUSY_AT] = busy ? 1 : 0;
  return out;
}
```

- [ ] **`catalog.ts`**:
  - The header's last sentence becomes: "Every SongCatalog member the shell's tracker code calls is here, except
    `workingSong` / `saveWorkingToSlot` (they describe a working song that lives in the battery, as risa's does;
    this one is in RAM). Its busy byte and groove bit stand for the multi-block routines and the playback rewrites a
    real cart has (smsggdj's FILES SAVE and `T` command), so the shell's busy wait and drift hold have a vehicle; the
    fixture core writes neither, and a test sets them."
  - `const grooveOf = (song: WorkingSongImage): boolean => ((song.block[0] ?? 0) & TF_RAM.GROOVE) !== 0;` beside
    `noteOf`.
  - `slotPrint(slot)`: `fnv([...nameBytes(slot.name), (slot.note & 0x7f) | (slot.groove ? TF_RAM.GROOVE : 0)])` (the
    same value as today for a slot with no groove).
  - `readWorkingSong`:

```ts
function readWorkingSong(ram: Uint8Array): WorkingSongImage | null {
  if (!isBooted(ram)) return null;
  const note = ram[TF_RAM.NOTE];
  const name = ram.subarray(TF_RAM.NAME, TF_RAM.NAME + TF_RAM.NAME_LEN);
  const image = imageOf(name, note & 0x7f, ram[TF_RAM.EDITED] !== 0, (note & TF_RAM.GROOVE) !== 0);
  // The play toggle's state (RAM 1 for a tracker ROM): only while it runs can a groove change be playback's.
  return ram[TF_RAM.GATE] !== 0 ? { ...image, playing: true } : image;
}
```

  - `slotOfImage`: `({ name: ..., note: noteOf(song), ...(grooveOf(song) ? { groove: true as const } : {}) })`.
  - `savedSlotOf`: `songsOf(sav).findIndex((s) => s.note === song.note && s.name === song.name && !!s.groove ===
    !!song.groove)`.
  - `slotImage`: `imageOf(song.name, song.note, false, !!song.groove)`.
  - Two members, after `directorySignal`:

```ts
  // The busy byte (battery 26): set while the cart is mid-way through its own battery routine, so a host save waits it
  // out rather than rebuilding the battery under it (liveSav's saveWorkingSong).
  isBatteryBusy: (sav) => isBusy(sav),
  // The tracked slot still holds the song it held when tracked, and the working song is that song but for its groove
  // bit, which playback rewrites: only while the cart plays, unless `anyTransport` asks for the content alone (a song
  // restored across a reboot, whose transport the restore does not carry).
  isPlaybackDrift: (sav, slot, song, anyTransport) => {
    if (!song.playing && !anyTransport) return false;
    const held = songsOf(sav)[slot.index];
    if (!held || slotPrint(held) !== slot.fingerprint) return false;
    const mine = slotOfImage(song);
    return held.name === mine.name && held.note === mine.note;
  },
```

- [ ] **`_trackfix.ts`** re-exports `isBusy` and `withBusy` beside the others.
- [ ] **`trackfix-catalog.test.ts`** gains, after its last catalog case:

```ts
test("isBatteryBusy reads the busy byte, and isPlaybackDrift holds a groove-only change while the cart plays", () => {
  const cat = trackfixSongCatalog;
  const sav = packSongs([{ name: "SONG", note: 60 }, { name: "SONG", note: 60, groove: true }]);
  expect(cat.isBatteryBusy!(sav)).toBe(false);
  expect(cat.isBatteryBusy!(withBusy(sav, true))).toBe(true);
  expect(cat.isBatteryBusy!(withBusy(blankSav(), true))).toBe(false); // no magic: no cart routine to wait on
  // The groove is part of a slot: two versions of a song that differ only in it are two slots, and a song tracks the
  // one it is.
  expect(decodeSlots(sav)[1]).toEqual({ name: "SONG", note: 60, groove: true });
  const v1 = cat.trackSlot!(sav, 0)!;
  const ram = (o: { note: number; groove?: boolean; playing?: boolean }) =>
    trackfixRam({ booted: true, name: "SONG", ...o });
  const played = cat.readWorkingSong!(ram({ note: 60, groove: true, playing: true }))!;
  expect(played.playing).toBe(true);
  expect(played.block).toEqual(Uint8Array.of(60 | 0x80));
  expect(cat.slotOfCleanSong!(sav, played)!.index).toBe(1); // a plain match finds the other version
  expect(cat.isPlaybackDrift!(sav, v1, played)).toBe(true); // ...while drift keeps the one tracked
  const stopped = cat.readWorkingSong!(ram({ note: 60, groove: true }))!;
  expect(stopped.playing).toBe(undefined);
  expect(cat.isPlaybackDrift!(sav, v1, stopped)).toBe(false);
  expect(cat.isPlaybackDrift!(sav, v1, stopped, true)).toBe(true);
  const other = cat.readWorkingSong!(ram({ note: 61, playing: true }))!;
  expect(cat.isPlaybackDrift!(sav, v1, other)).toBe(false); // a new note is no drift
  // A carry writes the groove back with the note.
  expect(imageWrites(played)[0].bytes[15 - 10]).toBe(60 | 0x80);
});
```

  (Add `withBusy`, `decodeSlots`, `imageWrites` to the file's `_trackfix` import if absent.)
- [ ] **Verify** (exit 0 each): `pnpm typecheck`; `pnpm test fixtures-console`; `pnpm test tracker` (every trackfix
  and smsggdj file, both fuzz runs: nothing moves); `pnpm test`; `pnpm test:native trackfix` and `pnpm test:native
  render`; `RP_RENDER_GOLDEN_REQUIRE_TARGET=1 pnpm test:native render-baseline` (its exit zero is the proof that the
  trackfix renders' goldens hold: the run compares every hash on this target); `pnpm test:ui trackfix`;
  `pnpm test:cli-ts`.
- [ ] **Commit:** `test: trackfix gains a busy byte, a groove bit playback rewrites and its play state`

### Task 4: the shell paths only smsggdj held, on trackfix

**Files:** modify `packages/retroplug/test/tracker/working-song-save-trackfix.test.ts`.

The file's `ramWith` takes `groove` and `playing` (the `Song` interface gains `groove?: boolean; playing?: boolean`,
passed to `trackfixRam`), and its import from `../_trackfix` gains `withBusy` and `isBusy`. The header's sentence about
working-song-save.test.ts becomes: "It is the shell's half of what smsggdj's working-song tests held (their catalog
answers are that cart's own tests, in its pack); the playback-drift hold, the busy wait and an explicit Load onto a twin
are held here on trackfix's groove bit and busy byte." Then, at the end of the file:

- [ ] **The drift hold** (`systemsStore.ts:1134`):

```ts
// --- playback drift (SystemsStore.observeWorkingSongs, slotStillFits) ------------------------------------------

test("playback rewriting the groove keeps the tracked slot, and the same change on a stopped cart drops it", () => {
  // The cart's playback rewrites the song's groove without setting its unsaved flag; read as a new song, the tracking
  // was dropped and the next Save appended a copy. Only while the cart plays, though: a stopped cart's groove change
  // looks exactly like an in-cart NEW over a groove template.
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([ALFA]));
  be.setRam(id, ramWith({ name: "ALFA", note: 60, edited: false }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot?.index).toBe(0);
  be.setRam(id, ramWith({ name: "ALFA", note: 60, edited: false, groove: true })); // stopped
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot).toBe(undefined);
  be.setRam(id, ramWith({ name: "ALFA", note: 60, edited: false })); // back to the saved song: tracked again
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot?.index).toBe(0);
  be.setRam(id, ramWith({ name: "ALFA", note: 60, edited: false, groove: true, playing: true }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot?.index).toBe(0);
  // ...whereas an in-cart NEW (a different song, still clean, still playing) drops it.
  be.setRam(id, ramWith({ name: "", note: 77, edited: false, playing: true }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot).toBe(undefined);
});

test("playback drift onto an older version's exact groove keeps tracking the version being played", () => {
  // v1 (slot 0) and v2 (slot 1) differ only in their groove. Playing v2, playback sets v1's groove: the song is now
  // identical to v1, which a plain match took for an in-cart LOAD of v1, so the next edit and Save overwrote v1. The
  // directory did not move, so it was playback.
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([{ name: "SONG", note: 60 }, { name: "SONG", note: 60, groove: true }]));
  be.setRam(id, ramWith({ name: "SONG", note: 60, edited: false, groove: true }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1);
  be.setRam(id, ramWith({ name: "SONG", note: 60, edited: false, playing: true }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1);
});

test("a drifted song the cart saves to a new row moves the tracking there", async () => {
  // With playback drift first, the cart's own save of the drifted song to a new row changes the battery and not the
  // working song: the directory moved, so it is a save and not drift, and the exact match is where it went. Tracking
  // left on the old row would have Save overwrite the original with its groove changed.
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([ALFA]));
  be.setRam(id, ramWith({ name: "ALFA", note: 60, edited: false }));
  systems.observeWorkingSongs(); // tracked at 0
  be.setRam(id, ramWith({ name: "ALFA", note: 60, edited: false, groove: true, playing: true }));
  systems.observeWorkingSongs(); // drift: tracking held at 0
  expect(systems.workingSongImage(id)!.slot!.index).toBe(0);
  be.setSram(id, packSongs([ALFA, { name: "ALFA", note: 60, groove: true }])); // the cart's own SAVE to a new row
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1);
  be.setRam(id, ramWith({ name: "ALFA", note: 70, groove: true, playing: true })); // edited
  expect((await saveWorkingSong(be, systems, systems.systems()[0])).kind).toBe("saved");
  expect(decodeSlots(be.readSram(id)!)[0]).toEqual(ALFA); // the original, groove and all
});

test("a song restored without its transport keeps the slot its groove drifted from", () => {
  // slotStillFits' second half: a carried or loaded song that work RAM already holds keeps the slot it belongs to when
  // it differs from that slot only by its groove, though a restore does not carry the transport (the drift happened
  // before the reboot). Here RAM holds v1's content, which a plain match tracks to row 0, and the song the host expects
  // is v2's.
  const { be, systems, id } = tfProject();
  const sav = packSongs([{ name: "SONG", note: 60 }, { name: "SONG", note: 60, groove: true }]);
  be.setSram(id, sav);
  be.setRam(id, ramWith({ name: "SONG", note: 60, edited: false }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(0);
  systems.expectSong(id, { ...image("SONG", 60, false), slot: tf.trackSlot!(sav, 1)! }, be.readRam(id)!);
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1);
});
```

- [ ] **The explicit Load onto a twin** (`systemsStore.ts:1168-1185`):

```ts
test("an explicit Load of a row the cart already matches tracks that row, not a twin elsewhere", () => {
  // Playing v2 (tracked 1), drift made the song identical to row 0, and the user then Loaded row 0 from the Songs menu:
  // once the load landed nothing told the tracking, which drift kept on row 1. The Load's own target becomes the
  // tracking when its writes are seen to land.
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([{ name: "SONG", note: 60 }, { name: "SONG", note: 60, groove: true }]));
  be.setRam(id, ramWith({ name: "SONG", note: 60, edited: false, groove: true }));
  systems.observeWorkingSongs();
  be.setRam(id, ramWith({ name: "SONG", note: 60, edited: false, playing: true }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1); // drift: still v2
  expect(loadSongLive(be, systems, systems.systems()[0], 0)).toBe(true);
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(0); // the user asked for row 0
});

test("an explicit Load of a row whose twin is tracked tracks the row asked for", () => {
  // Two byte-identical rows: the watcher's match takes the first. A Load of the second, onto a cart already holding
  // its content, tracks the second (there is nothing to wait for, so the target is tracked at once).
  const { be, systems, id } = tfProject();
  be.setSram(id, packSongs([ALFA, ALFA]));
  be.setRam(id, ramWith({ name: "ALFA", note: 60, edited: false }));
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(0);
  expect(loadSongLive(be, systems, systems.systems()[0], 1)).toBe(true);
  systems.observeWorkingSongs();
  expect(systems.workingSongImage(id)!.slot!.index).toBe(1);
});
```

- [ ] **The busy wait** (`liveSav.ts:283-285`):

```ts
// --- the cart's own battery routine (SongCatalog.isBatteryBusy) ----------------------------------------------------

test("a host Save waits out the cart's own battery routine, then saves", async () => {
  // A cart part-way through a battery routine of its own (smsggdj's FILES SAVE frees the old copy before writing the
  // new one) must not have the battery rebuilt under it: Save waits until the routine is done. trackfix's busy byte
  // stands for the routine, and the cart clears it 100 ms on.
  const { be, systems, id } = tfProject();
  be.setSram(id, withBusy(packSongs([ALFA]), true));
  be.setRam(id, ramWith({ name: "LIVE", note: 70 }));
  const busyAtWrite: boolean[] = [];
  const real = be.writeSram.bind(be);
  be.writeSram = (i, off, bytes, expect) => {
    busyAtWrite.push(isBusy(be.readSram(i)!));
    return real(i, off, bytes, expect);
  };
  const timers = globalThis as unknown as { setTimeout: (f: () => void, ms: number) => void };
  timers.setTimeout(() => be.setSram(id, withBusy(be.readSram(id)!, false)), 100);
  const saved = await saveWorkingSong(be, systems, systems.systems()[0]);
  expect(saved).toEqual({ kind: "saved", index: 1, replaced: false });
  expect(busyAtWrite.length > 0).toBe(true);
  expect(busyAtWrite.every((busy) => !busy)).toBe(true); // nothing was written while the cart was busy
  expect(names(be.readSram(id)!)).toEqual(["ALFA", "LIVE"]);
});
```

  (The file needs `decodeSlots`, `image` and `loadSongLive`, all imported already, and the `ALFA` constant.)
- [ ] **Each new case goes red without its code path**, checked once and restored (scratch backups under
  `.superpowers/part6/`, never committed): with `isPlaybackDrift` removed from trackfix's catalog, the first, second,
  third and fourth drift cases and the first Load case fail; with `systemsStore.ts:1197`'s
  `|| !!catalog.isPlaybackDrift?.(sram, slot, song, true)` removed, "a song restored without its transport..." fails;
  with `isBatteryBusy` removed, the busy case fails (a write while busy); with the `setWorkingSlot(id, song.slot)`
  call in `expectSong`'s already-holds branch (`systemsStore.ts:1179-1182`) removed, both Load cases fail. Record which
  cases failed for each in the report.
- [ ] **Verify** (exit 0 each): `pnpm test tracker/working-song-save-trackfix`; `pnpm test tracker`; `pnpm test`;
  `pnpm typecheck`; `pnpm test source-literals` (the file still names no cart).
- [ ] **Commit:** `test: the shell's drift hold, busy wait and explicit Load onto a twin are held on trackfix`

### Task 5: the trackfix fuzz gains playback drift and the cart's battery routine, as a run of its own

**Files:** modify `packages/retroplug/test/tracker/working-song-fuzz-trackfix.test.ts`.

- [ ] **The model carries the groove**: `Song` gains `groove?: boolean`; `key` appends `"~"` when it is set (so every
  existing key is unchanged); `contentOf` copies it; `slotOf` is `({ name: s.name, note: noteOf(s.tag), ...(s.groove ?
  { groove: true as const } : {}) })` and `songOfSlot` reads `s.groove`; `songOfImage` reads `tagOfNote(img.block[0] &
  0x7f)` and `groove: (img.block[0] & 0x80) !== 0` when set; `encodeRam` passes `groove: r.song.groove` to
  `trackfixRam`; `decodeRam` reads `tagOfNote(ram[NOTE] & 0x7f)` and the bit. `edit` sets `groove: false`. Nothing else
  of the existing ops changes, so the existing run's sequences and outcomes do not move. The file's `_trackfix` import
  gains `isBusy` and `withBusy`.
- [ ] **The two ops**, in `doStep`'s switch, after `play`:

```ts
      case "drift": {
        // The cart's playback rewriting the song's groove (bit 7 of trackfix's note byte): only while it plays, and
        // never setting the edited flag, so unsaved work stays as it was and the song is the one it was.
        this.settleCart(inst);
        const t = inst.truth;
        if (t.tag === 0) return "drift (no song)"; // the blank song has no groove to rewrite
        const next: Song = { ...contentOf(t), groove: !t.groove };
        this.setRam(inst, (r) => {
          r.song = next;
          r.playing = true;
        });
        inst.truth = { ...next, edited: t.edited };
        return `drift [${inst.k}] -> ${key(next)}`;
      }
      case "cbusy": {
        // The cart in a battery routine of its own (smsggdj's FILES SAVE frees the old copy before it writes the new
        // one): trackfix's busy byte is up for a few blocks, then down, and no other battery byte moves. A host Save in
        // that window must refuse (`busy`) and write nothing (hostSave checks it).
        this.settleCart(inst);
        const sram = be.readSram(inst.id)!;
        if (!isBusy(withBusy(sram, true))) return "cbusy (no directory)"; // a battery with no magic has no routine
        be.setSram(inst.id, withBusy(sram, true));
        const ops: Op[] = [];
        for (let n = 1 + (s.a % 4); n > 0; n--) ops.push({ label: "busy", run: () => {} });
        ops.push({
          label: "done",
          run: () => {
            const now = be.readSram(inst.id);
            if (now) be.setSram(inst.id, withBusy(now, false));
          },
        });
        inst.ops = ops;
        return `cbusy [${inst.k}] for ${ops.length - 1} blocks`;
      }
```

- [ ] **`hostSave` holds the refusal**, at its top and after its call:

```ts
    // The cart mid-way through a battery routine: Save waits for it, and with no timer pumped here it refuses at once.
    const busyBefore = isBusy(this.be.readSram(inst.id)!);
    const sramBefore = this.be.readSram(inst.id)!.slice();
```

  and, right after `const r = await saveWorkingSong(...)`:

```ts
    if (busyBefore) {
      if (r.kind !== "refused" || r.reason !== "busy")
        throw new Violation("INV3-busy", `Save answered ${JSON.stringify(r)} while the cart was in a battery routine`);
      const after = this.be.readSram(inst.id)!;
      if (after.length !== sramBefore.length || after.some((v, i) => v !== sramBefore[i]))
        throw new Violation("INV3-busy", "Save wrote the battery while the cart was in a battery routine");
      return out;
    }
```

  (`out` is built from `r` before this check, so move its line above it.)
- [ ] **Its own weights and seeds**: `gen(r, n, weights = WEIGHTS)` picks from `weights` (and its total); a
  `WEIGHTS_EXTRA = [...WEIGHTS, ["drift", 2], ["cbusy", 1]]`; and a second permanent test beside the first:

```ts
// The same frame with playback drift and the cart's own battery routine among its ops (smsggdj's model had both): its
// own weights, so the run above keeps its sequences, and its own seed offset.
const EXTRA_SEED = 0x5d1f7;

if (!ITER) {
  test("the working song survives playback drift and the cart's battery routine, across two instances", async () => {
    const notes: Notes = {};
    const started = realNow();
    let steps = 0;
    for (const seed of SEEDS) {
      for (const stall of STALLS) {
        const seq = gen(rng(seed + stall * 7777 + EXTRA_SEED), LEN, WEIGHTS_EXTRA);
        const out = await run(seq, notes, stall);
        steps += out.steps;
        if (out.inv) {
          const trace: string[] = [];
          await run(seq, {}, stall, trace);
          throw new Error(`extra seed ${seed} stall ${stall}: ${out.msg}\n${trace.slice(-25).join("\n")}`);
        }
      }
    }
    console.log(`# ${steps} steps clean (drift, busy) in ${realNow() - started} ms; notes ${JSON.stringify(notes)}`);
  });
}
```

  The long run (`FUZZ_ITER`) takes `FUZZ_EXTRA=1` to use `WEIGHTS_EXTRA`; the header lists it, and its sentence about
  smsggdj's model becomes "...(its model of a FILES LOAD unpacking over several blocks and its CONT / echo bookkeeping
  are that cart's behaviour and have no trackfix form; its playback drift and its battery routines do: the groove bit
  and the busy byte, in the second run)".
- [ ] **Each op is seen to matter**, once, in a scratch copy (discarded): with `isPlaybackDrift` removed from trackfix's
  catalog, `FUZZ_ITER=300 FUZZ_EXTRA=1` finds a violation; with `isBatteryBusy` removed, it finds `INV3-busy`. Record
  both in the report. (If either finds nothing in 300 iterations, raise the weight of its op in `WEIGHTS_EXTRA` until
  it does, and say so.)
- [ ] **A failing seed is triaged, not silenced**: trace it with `FUZZ_REPLAY`; a model error is fixed in the model; a
  store misbehaviour is the file's convention (the seed stays in `SEEDS` commented out with what it found, under "What
  this found") AND the task reports DONE_WITH_CONCERNS naming it, for the controller to decide. Never loosen an
  invariant to pass.
- [ ] **Verify** (exit 0 each): `pnpm test tracker/working-song-fuzz-trackfix` (both tests; record each one's time from
  its `#` line: if the second takes more than twice the first, report it); `FUZZ_ITER=200 FUZZ_EXTRA=1 pnpm test
  tracker/working-song-fuzz-trackfix` (exit 0, or a triaged report); `pnpm typecheck`.
- [ ] **Commit:** `test: the trackfix fuzz runs playback drift and the cart's battery routine, as a run of its own`

### Task 6: the live battery write, the store's Save and carry on a real core, and the other carts' flags

**Files:** create `packages/retroplug/test-native/sram-write.test.ts`,
`packages/retroplug/test-native/trackfix-working-song-save.test.ts`; modify
`packages/retroplug/scripts/run-native-tests.mjs` (`CONSOLE_FIXTURE_FILES`),
`packages/retroplug/test/tracker/songCatalog.test.ts:22`, `packages/retroplug/test/tracker/risa-catalogs.test.ts:41`.

- [ ] **`sram-write.test.ts`**:

```ts
// The live battery write (ControlPlaneBackend.writeSram, EngineRpcService::writeSram) on a REAL core: what
// saveWorkingSong rests on. Bytes written into the battery are what readSram reads the block they land; a write past
// the battery, of nothing, or to no system is refused whole; and a write made conditional on what the battery held
// (`expect`, a compare-and-set) is judged when it is applied. The cart's half (a working song saved into smsggdj's
// battery) is that pack's own test. Both cases run on mGB (SameBoy, MBC1 with 32 KB of cart RAM, shipped in the repo),
// at the far end of its battery, which mGB never touches, so anything that moves those bytes is the publish path and
// not the cart.
import { test, expect } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { createAudioDriver } from "../src/audioDriver";
import { directGraph } from "../src/graph/directGraph";

declare const __MGB_ROM__: string;

const TICK_MS = 50;
// Placed directly (docs/modular-graph-phase-b2-design.md section 2.4): no store, no battery file.
const graph = directGraph();
const be = createRealBackend();
const audio = createAudioDriver();

/** mGB placed as system `id`, past its own boot (which initialises its settings at the start of cart RAM). */
function mgb(id: number): void {
  const spec = {
    romPath: __MGB_ROM__, platform: "gb", core: "sameboy", embeddedRom: "", savPath: null, statePath: null,
  };
  expect(graph.add(spec, id)).toBeTruthy();
  audio.renderAudio(1500);
}

test("writeSram lands in the live battery, readSram sees it that block, a conditional write is judged at apply", () => {
  const id = 9002;
  mgb(id);
  const size = be.readSram(id)!.length;
  expect(size).toBe(32 * 1024);
  const at = 0x7f00;
  const payload = Uint8Array.from([0x53, 0x4d, 0x44, 0x4a, 0x34, 0x99]);
  expect(be.writeSram(id, at, payload)).toBeTruthy();
  audio.renderAudio(TICK_MS);
  // A stale snapshot here is the auto-save mirror flushing the PRE-write battery straight back over the file the write
  // was made for.
  expect(be.readSram(id)!.subarray(at, at + 6)).toEqual(payload);
  expect(be.writeSram(id, size - 2, Uint8Array.of(1, 2, 3))).toBeFalsy(); // overruns by one: refused whole
  expect(be.writeSram(id, 0, new Uint8Array(0))).toBeFalsy();
  expect(be.writeSram(9999, 0, Uint8Array.of(1))).toBeFalsy(); // no such system

  // Conditional: applied only while the battery still holds `expect`. A stale `expect` (the cart wrote the battery
  // after the caller's snapshot) leaves it untouched, and readSram shows what it holds now.
  const fresh = Uint8Array.of(7, 7, 7, 7, 7, 7);
  expect(be.writeSram(id, at, fresh, Uint8Array.of(0, 0, 0, 0, 0, 0))).toBeTruthy(); // accepted, judged at apply
  audio.renderAudio(TICK_MS);
  expect(be.readSram(id)!.subarray(at, at + 6)).toEqual(payload); // refused: the battery held `payload`
  expect(be.writeSram(id, at, fresh, payload)).toBeTruthy();
  audio.renderAudio(TICK_MS);
  expect(be.readSram(id)!.subarray(at, at + 6)).toEqual(fresh); // matched: applied
  expect(be.writeSram(id, at, fresh, Uint8Array.of(1))).toBeFalsy(); // `expect` of the wrong length
  expect(graph.remove(id)).toBeTruthy();
});
```

  then `sms-working-song-save.test.ts:101`'s case verbatim (its body from `const be = createRealBackend();` on, with
  the file-level `be`, `audio` and `graph` used instead of its own, its `skip` line dropped: the ROM is the repo's),
  keeping its name and comment.
- [ ] **`trackfix-working-song-save.test.ts`**: `test-native/sms-working-song-save.test.ts:133-197`'s two cases, by name
  without the `[${tag}]` prefix, on trackfix's real core (header: the store's Save and carry of a work-RAM song on a
  REAL core, the shell's half of what smsggdj's real-core file held, naming no path Task 13 deletes, since its grep
  would catch it; the runner loads consolefix and trackfix for it).
  Its `freshCart` stages `__TRACKFIX_PACK__ + "/roms/trackfix.rpfix"` (a battery cart, tracker flag set) into
  `__CONFIG_DIR__` with no `.sav` beside it, and `project.systems.addSystem`s it; `bootUp` renders 50 ms ticks until
  `be.readRam(id())![TF_RAM.BOOTED] === 1`; `compose` writes `nameBytes("MYSG")` at `TF_RAM.NAME`, a note of 67 at
  `TF_RAM.NOTE` and 1 at `TF_RAM.EDITED` (imports from `../../native/test/packs/console-fixture/tracker/ts/format`, as
  `trackfix-construct-carry.test.ts` does). Every store assertion stays: `hasUnsavedChanges` true and the
  `unsavedChanges` list holding a `song` item named `MYSG`; `saveWorkingSong` with one block answering `{ kind: "saved",
  index: 0, replaced: false }`; the battery listing the song (`decodeSlots`); the cart's flag 0 a block later;
  `flushDirtySram` putting it in the `.sav`; `project.systems.clear()` keeping it there; `hasUnsavedChanges` false.
  The carry: `reset` gives a new id, `hasCarries()` is true, `hasUnsavedChanges` is true mid-boot, the settle loop
  lands it, and a second on the note, the name and the flag (1) hold and `hasUnsavedChanges` is still true. The file
  sets `__rp_timersPumped = false` as the old one did, and registers as `["trackfix-working-song-save", ["consolefix",
  "trackfix"]]` in `CONSOLE_FIXTURE_FILES`.
- [ ] **The other carts' flags**: `songCatalog.test.ts`'s "lsdj catalog lists projects + reads the active (working) song
  name" gains `expect(lsdjSongCatalog.workingSongOutsideBattery).toBe(undefined); // its working song is part of the
  battery image an edit rewrites`; `risa-catalogs.test.ts`'s "risa catalog lists the RSAV catalog + reads the
  working-song name after a Load" gains `expect(risaSongCatalog.workingSongOutsideBattery).toBe(undefined); // as
  LSDj's: part of the battery image`.
- [ ] **Verify** (exit 0 each): `pnpm test:native sram-write` and `pnpm test:native:packs sram-write` (2 passed each);
  `pnpm test:native trackfix-working-song-save` and `pnpm test:native:packs trackfix-working-song-save` (2 passed
  each); once, in a scratch copy, with `saveWorkingSong`'s `finish` (`liveSav.ts`) not called, the Save case fails on
  the flag; `pnpm test tracker/songCatalog`; `pnpm test tracker/risa-catalogs`; `pnpm test source-literals`
  (`sram-write` rides no cart); `pnpm typecheck`.
- [ ] **Commit:** `test: the live battery write on mGB, the store's Save and carry on trackfix's real core, and LSDj's and risa's in-battery songs`

### Task 6b: the open menu follows a construct-time rebuild, on trackfix

**Files:** create `packages/retroplug/test-ui/trackfix-construct-row.test.ts`; modify
`packages/native/test/packs/console-fixture/tracker/ts/ui/index.ts` (`settingsBuild`),
`packages/retroplug/scripts/run-ui-tests.mjs` (the file's packs, beside `trackfix-settings`).

The property `test-ui/working-song-smsggdj.test.ts:72-91` alone held: a construct-time row of the instance menu rebuilds
the system under a new id, and the open menu follows the rebuilt system (still open, at its top level, the row reading
the new value), where it once stranded on the dead id, open but invisible, eating the next Esc. `App.tsx:177` and
`:420` hold it (`currentId(menuSystemId)`).

- [ ] **The row** (`settingsBuild`, after the Reset block and before `trackfix-settings-sep`):

```ts
    // The fixture console's construct-time field as a row, for a ROM titled TRAKFIXL alone: a change rebuilds the
    // system under a new id (the console's node is built per layout), which the open menu has to follow. It stands for
    // a console's construct-time setting row (Mesen's FM Audio); the title keeps every other trackfix menu as it was.
    ...(titleOf(rom) === "TRAKFIXL"
      ? [
          cycler("trackfix-set-layout", "Tap Layout", LAYOUT_LABELS, layoutIndex(sys), (i) => {
            host.systems.setRoleConfig(sys.id, "consolefix", { layout: LAYOUTS[i] });
          }),
        ]
      : []),
```

  with, beside `settingsBuild`:

```ts
const LAYOUTS = ["mix", "split", "splitRef", "voices"] as const;
const LAYOUT_LABELS = ["MIX", "SPLIT", "SPLITREF", "VOICES"];
/** The 8-character title a trackfix ROM carries at byte 8. */
const titleOf = (rom: Uint8Array): string => String.fromCharCode(...rom.subarray(8, 16));
/** The index of the system's fixture-console layout (its construct-time field), the fallback `mix` when unset. */
function layoutIndex(sys: SystemInfo): number {
  const at = LAYOUTS.indexOf(roleConfig(sys.roles, "consolefix")?.layout as (typeof LAYOUTS)[number]);
  return at < 0 ? 0 : at;
}
```

  (Read `host.systems.setRoleConfig`'s UI-host signature and the `consolefix` role's kind in
  `packages/native/test/packs/console-fixture/ts/app.ts` while writing it; the doc comment above `settingsBuild` gains
  "and, for a `TRAKFIXL` ROM, a construct-time `Tap Layout` row".)
- [ ] **`trackfix-construct-row.test.ts`**:

```ts
// A construct-time row toggled in the open instance menu, on trackfix: the fixture console's `layout` is read only at
// construct, so the edit rebuilds the system under a new id, and the open menu follows it (still open, at its top
// level: the tile is keyed by id, so its menu mounts fresh), and the rebuilt system's row reads the new value; Esc then
// closes it. It used to strand on the dead id instead, open but invisible, eating the next Esc. The ROM is trackfix's
// own image titled TRAKFIXL, the one title its ui half builds this row for. The runner puts consolefix and trackfix on
// RETROPLUG_PACK_PATH for this file (run-ui-tests.mjs).
import { test, expect, ui, navTo, Key } from "ui-harness";
import { createRealBackend } from "../src/realBackend";
import { trackfixRom } from "../../native/test/packs/console-fixture/tracker/ts/format";

const g = globalThis as Record<string, unknown>;
const labelOf = (prefix: string) => ui.findByTextContaining(prefix)?.text ?? "(missing)";
/** Whether the instance menu is showing ("Add Instance" is on no other menu). */
const instanceMenuOpen = (): boolean => ui.findByTextContaining("Add Instance") != null;

function press(row: string): void {
  expect(navTo(row)).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(8);
}

test("a construct-time row rebuilds the system, and the open menu follows it to the new id with the new value", () => {
  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  const be = createRealBackend();
  const rom = ui.romDir() + "/trackfix-layout.rpfix";
  expect(be.writeFile(rom, trackfixRom("TRAKFIXL"))).toBeTruthy();
  g.__rp_openFileBrowser = () => (g.__rp_onFileBrowserResult as (p: string) => void)(rom);
  press("Load...");
  ui.pump(30);
  expect(ui.findByTestId("tile-0") != null).toBeTruthy();
  const idOf = (): number => {
    for (let id = 1; id < 64; id++) if (be.readRam(id)?.length === 16) return id;
    return 0;
  };
  const before = idOf();
  expect(before > 0).toBeTruthy();

  ui.tapKey(Key.Esc);
  ui.pump(8);
  press("Trackfix");
  expect(labelOf("Tap Layout")).toBe("Tap Layout: MIX");
  press("Tap Layout"); // Enter steps a cycler forward
  ui.pump(20);

  // The system was rebuilt under a new id, and the menu followed it: open, at its top level.
  const after = idOf();
  expect(after > 0 && after !== before).toBeTruthy();
  expect(instanceMenuOpen()).toBe(true);
  press("Trackfix");
  expect(labelOf("Tap Layout")).toBe("Tap Layout: SPLIT");

  // Esc leaves the submenu, a second closes the menu: nothing stranded on the dead id eats a key.
  ui.tapKey(Key.Esc);
  ui.pump(8);
  if (instanceMenuOpen() && ui.findByTextContaining("Tap Layout") != null) {
    ui.tapKey(Key.Esc);
    ui.pump(8);
  }
  ui.tapKey(Key.Esc);
  ui.pump(8);
  expect(instanceMenuOpen()).toBe(false);
});
```

  (`idOf` finds the fixture console's system by its 16-byte RAM; if more than one system could be live in this file it
  is wrong, and the file builds one. If the harness's first Esc from a submenu closes the whole menu, as
  `working-song-smsggdj` allowed for, the guarded second Esc is skipped; keep the final assertion.)
- [ ] **The runner**: `run-ui-tests.mjs` gains `"trackfix-construct-row": ["consolefix", "trackfix"],` in BOTH of its
  maps, beside each `"trackfix-settings"` line: `PACK_TESTS` (`:164`, what goes on the path, so the default mode has
  the packs) and `MUST_LOAD` (`:177`, what the pack mode's prelude requires to have loaded).
- [ ] **It fails when the property breaks**, once, in a scratch edit restored afterwards: with `App.tsx:420`'s
  `stores.project.systems.currentId(menuSystemId)` replaced by `menuSystemId` (and `:177`'s likewise), the case fails
  (the menu does not follow the rebuild); record which assertion failed.
- [ ] **No other trackfix menu moved**: `pnpm test menu` (the recorded matrix's trackfix records and
  `test/menu/trackfix.test.ts` unchanged: their ROMs are `TRAKFIX1` and `TRAKFIX2`), `pnpm test:ui trackfix` (the
  settings and menu files), and the 9c menu-model leg in `pnpm test:cli-ts`.
- [ ] **Verify** (exit 0 each): `pnpm test:ui trackfix-construct-row` and `pnpm test:ui:packs trackfix-construct-row`;
  the three runs above; `pnpm typecheck`; `pnpm test source-literals`.
- [ ] **Commit:** `test: the open menu follows a construct-time rebuild to the new id, on trackfix's Tap Layout row`

### Task 7: smsggdj's pack test folder, its cart rule and its CLI leg

**Files:**
- Create `packages/smsggdj/LICENSE` (`cp LICENSE packages/smsggdj/LICENSE`), `packages/smsggdj/.gitignore`,
  `packages/smsggdj/test/cli/{rig.ts,fixtures.ts,smsSyncSong.ts,rom-rules.test.ts,sync-node.test.ts}`.
- Move `packages/smsggdj/ts/test/{sav,rle}.test.ts` to `test/cli/` and `ts/test/renderHooks.test.ts` to
  `test/cli/render-hooks.test.ts` (`git mv`), and delete `ts/test/smsSync.test.ts` once `sync-node.test.ts` holds it.
- Modify `packages/smsggdj/pack.json`, `packages/smsggdj/package.json`, `packages/smsggdj/ts/app.ts`,
  `packages/smsggdj/ts/smsSync.ts:40, :44`, `tools/check-contract-types.mjs`, `tools/run-cli-ts-tests.sh`,
  `pnpm-lock.yaml`.

- [ ] **The cart rule** (`pack.json`, after `provides`):

```json
  "romRules": [{ "extensions": [".sms", ".gg"], "find": { "text": "SMSGGDJ", "within": [0, 32768] } }],
```

- [ ] **`package.json`**: `dependencies` keeps `zod` alone; `devDependencies` keeps `typescript` alone (the
  `@retroplug/testing` entry goes with `ts/test`); `retroplug` gains `"requires": ["@retroplug/core",
  "@retroplug/tracker", "@retroplug/ui"]` first. Then `pnpm install` (exit 0) and stage `pnpm-lock.yaml`: its diff is
  the smsggdj importer's lines alone (read it; anything else is reported).
- [ ] **The marker's text and window, exported**: `smsSync.ts:40` and `:44` become `export const SMSGGDJ_MARKER` and
  `export const MARKER_SEARCH_LEN`.
- [ ] **The half's named exports** (`ts/app.ts`, after the default export):

```ts
// The cart's own code, as named exports of this half: its tests (test/cli, test/parity) import only the SDK and the
// pack's halves, never a path into ts/, so what they hold is what the pack ships. The working-song codec is the host's
// contract module, passed through so a test round-trips this cart's image through the one a project carries.
export {
  GG_SYNC_IDLE_LEVELS, MARKER_SEARCH_LEN, SMSGGDJ_MARKER, SMS_SYNC_COUNTER_MOD, SMS_SYNC_IDLE_LEVELS,
  SMS_SYNC_MAX_CLOCKS_PER_POLL, SMS_SYNC_PPQN, ggSyncLevels, isSmsggdjRom, smsSyncLevels,
} from "./smsSync";
export { identifySmsggdjVersion } from "./romDetect";
export { SMSGGDJ_ROM_PROVIDER } from "./romProvider";
export { smsggdjSongCatalog } from "./smsggdjSongCatalog";
export { smsggdjIntegration } from "./smsggdjIntegration";
export {
  GLIDE_GROOVE_SEL, SMDJ4_BLOCK_LEN, addSong, blockChecksum, buildSav, curSlot, deleteSong, ensureSongDirectory,
  hasDirectoryHoles, importSongs, isGrooveEmpty, isSmsggdjSav, isSongSaved, listSongs, packDirectory, readSongBlock,
  readSongEcho, renameSong, reorderSongs, replaceSong, sanitizeEcho, setCurSlot, songLengthRows,
} from "./codec/sav";
export { RLE_UNIT, rleCompress, rleDecompress, rlePack } from "./codec/rle";
export {
  commonBootedOffset, commonConfigOffsets, commonSongEditedOffset, resolveSmsggdjLayout, supportedSmsggdjVersions,
} from "./runtime/layout";
export { SMSGGDJ_SYMBOLS } from "./runtime/symbols.generated";
export { decodeWorkingSong, encodeWorkingSong } from "@retroplug/tracker/workingSongBlob";
```

  Add whatever else a moved test imports (grep each old file's imports as Tasks 7 to 12 reach it); remove nothing the
  default export needs. The header (`:1-4`) adds "Its named exports are the cart's own code, for its tests."
- [ ] **Out of tree in `pnpm typecheck`**: `tools/check-contract-types.mjs` gains the `sources(dir)` walk 6b-1 added
  (`git show 3d09abf87 -- tools/check-contract-types.mjs`) and `...sources("packages/smsggdj/ts"),` at the end of
  `HALVES`; its header list gains "smsggdj/ts/** (every source, until part 6c-2 moves the package: its halves import
  only contracts, NODE_API (the protocol half) and zod)". Check it once, running the proof itself (`pnpm typecheck`
  runs each workspace package's own `tsc` first, which would stop on a foreign import before the proof ran): with
  `import type {} from "@retroplug/tracker/playbackModel";` added to `ts/app.ts` (a tracker module the workspace
  resolves through smsggdj's `requires`, and no contract maps), `node tools/check-contract-types.mjs` exits non-zero and
  its output names `halves/packages/smsggdj/ts/app.ts` (TS2307); remove the line, and it exits 0.
- [ ] **The ignores**: `packages/smsggdj/.gitignore` is BlipToaster's (`git show
  548cf7abc^:packages/bliptoaster/.gitignore`): `test/sdk/` and `test/.rp-test-build/`. Check with `git check-ignore
  packages/smsggdj/test/sdk/x packages/smsggdj/test/.rp-test-build/x` (both print).
- [ ] **The helpers** (flat, `./name.js` imports):
  - `smsSyncSong.ts`: `cp packages/mesen/test/cli/smsSyncSong.ts packages/smsggdj/test/cli/smsSyncSong.ts`, then its
    header (Edit) says it is the metronome song and SMDJ4 battery the cart's tests author, the copy Mesen's tests carry
    (RetroPlug's `test-native/smsSyncSong.ts` keeps one for its Reaper author until part 6c-2).
  - `rig.ts`:

```ts
// What smsggdj's CLI tests share: the ROMs a run is given (`retroplug-cli test test/cli -- --roms <dir>`: RetroPlug's
// resources/roms in its tree, the repo's test/roms in the cart's), the CLI itself as a child (its render tool), the
// pack's halves by name, and a file of the pack's folder. Not a *.test.ts, so the harness strips it beside the tests
// and runs none of it.
import { hostArgs, type Session } from "retroplug-cli";

interface ByteStream {
  getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> };
}
declare const tjs: {
  exePath: string;
  env: Record<string, string | undefined>;
  spawn(args: string[], opts: { stdout: "pipe"; stderr: "pipe"; env?: Record<string, string> }): {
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

/** A ROM of the run's folder, by file name (`smsggdj_v0_45.sms`, `.gg`, `.sav`). */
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
  if (!stream) return "";
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  let total = 0;
  for (const c of chunks) total += c.length;
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  return new TextDecoder().decode(all);
}

/** `retroplug-cli <args>` as a child of this test (its render tool, say), under this run's environment and pack path,
 *  or under `env` (the child's whole environment) when given. */
export async function cli(
  args: string[],
  env?: Record<string, string>,
): Promise<{ status: number; out: string; err: string }> {
  const opts = { stdout: "pipe" as const, stderr: "pipe" as const };
  const child = tjs.spawn([tjs.exePath, ...args], env ? { ...opts, env } : opts);
  const [out, err, st] = await Promise.all([text(child.stdout), text(child.stderr), child.wait()]);
  return { status: st.term_signal ? -1 : st.exit_status, out, err };
}

/** This run's environment with `extra` set over it, for a child. */
export function envWith(extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(tjs.env)) if (v !== undefined) env[k] = v;
  return { ...env, ...extra };
}

/** An environment variable of this run, or undefined. */
export function envVar(name: string): string | undefined {
  return tjs.env[name];
}

/** The 16-bit PCM WAV `bytes` (what the render tool writes) as samples in [-1, 1), interleaved as written. */
export function wavSamples(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 12; at + 8 <= bytes.length; ) {
    const id = String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
    const size = view.getUint32(at + 4, true);
    if (id === "data") {
      const n = Math.floor(Math.min(size, bytes.length - at - 8) / 2);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = view.getInt16(at + 8 + i * 2, true) / 32768;
      return out;
    }
    at += 8 + size + (size & 1);
  }
  throw new Error("not a WAV with a data chunk");
}

/** The pack's halves, by name (the CLI's pack loader serves them): the app half's named exports, and the protocol
 *  half's node definitions in its manifest's order. */
export const app = (): Promise<any> => import("pack:smsggdj/app");
export const protocolNodes = async (): Promise<any[]> => (await import("pack:smsggdj/protocol")).default;

/** A file of the pack's folder (the run's working directory), as JSON. */
export function packFile(s: Session, path: string): any {
  const bytes = s.backend.readFile(path);
  if (!bytes) throw new Error(`no ${path} in the pack's folder (run from it)`);
  return JSON.parse(new TextDecoder().decode(bytes));
}
```

  - `fixtures.ts` (import-free, as BlipToaster's was): `smsggdjRom(version = "0.45", regionNibble = 4)` copied from
    `packages/retroplug/test/systems/cartFixtures.ts:17-26` unchanged with its doc, and `smsggdjRam(layout, opts)`
    from `:33-46` with the layout a first parameter instead of `resolveSmsggdjLayout("0.45")`:

```ts
/** The offsets of a supported build's work RAM the fixtures write (the app half's resolveSmsggdjLayout). */
export interface RamLayout {
  song: number;
  name: number;
  nameLen: number;
  edited: number;
  booted: number;
}
```

    (A caller passes `(await app()).resolveSmsggdjLayout("0.45")`.) The header says they are the synthetic images
    RetroPlug's cart fixtures built, moved with the cart's tests, flat beside them and import-free.
- [ ] **`rom-rules.test.ts`**:

```ts
// The cart rule pack.json publishes (RetroPlug's docs/downloadable-packs-part5-design.md section 1) agrees with this
// pack's detector (ts/smsSync.ts's isSmsggdjRom, served as pack:smsggdj/app): a ROM the index offers smsggdj for is one
// the pack's provider gives its sync role once installed. Both look for the ASCII marker anywhere in the first 0x8000
// bytes, which is why the rule is a `find` and not a `bytes` test: the .sms build carries it at 0x3640, the .gg at
// 0x6b56. The platform is the one difference: the rule keys on the extension, the provider on the platform Mesen's
// detector gives the file, and for .sms and .gg those agree (Mesen's own rom-rules test holds its extension-only
// platforms).
import { test, expect, bootSession, parseRomRules, romRulesProblems, matchRules, memoryReader } from "retroplug-cli";
import { app, packFile, romBytes } from "./rig.js";

const s = bootSession();
const pack = packFile(s, "pack.json");
const rules = parseRomRules(pack.romRules, pack.provides.platforms);
const { SMSGGDJ_MARKER, MARKER_SEARCH_LEN, isSmsggdjRom } = await app();

/** A zeroed image of `len` bytes with `text` at `at` (cut short where it runs past the end). */
function marked(at: number, text: string = SMSGGDJ_MARKER, len = 0x20000): Uint8Array {
  const b = new Uint8Array(len);
  for (let i = 0; i < text.length && at + i < len; i++) b[at + i] = text.charCodeAt(i);
  return b;
}

async function agree(bytes: Uint8Array, name: string, claimed: boolean) {
  expect(isSmsggdjRom(bytes), `${name}: the detector`).toBe(claimed);
  expect(await matchRules(rules, name, memoryReader(bytes)), `${name}: the rule`).toEqual(claimed ? [0] : []);
}

test("pack.json's cart rule is well formed, and finds the detector's marker as far in as the detector reads", () => {
  expect(romRulesProblems(pack.romRules, pack.provides.platforms)).toEqual([]);
  expect(rules.length).toBe(1);
  expect(rules[0].platform).toBe(undefined); // a cart rule
  expect(rules[0].extensions).toEqual([".sms", ".gg"]);
  expect(rules[0].find).toEqual({ text: SMSGGDJ_MARKER, within: [0, MARKER_SEARCH_LEN] });
  expect(pack.requires.platforms).toEqual(["sms", "gg"]);
});

for (const name of ["smsggdj_v0_45.sms", "smsggdj_v0_45.gg"]) {
  test(`the rule and the detector agree on ${name}`, async () => {
    await agree(romBytes(s, name), name, true);
  });
}

test("they agree at the window's edges: the first byte, 0x3640, the last full fit, one byte past it", async () => {
  await agree(marked(0), "first.sms", true);
  await agree(marked(0x3640), "v045.sms", true);
  await agree(marked(MARKER_SEARCH_LEN - SMSGGDJ_MARKER.length), "last.gg", true);
  await agree(marked(MARKER_SEARCH_LEN - SMSGGDJ_MARKER.length + 1), "straddle.sms", false);
  await agree(marked(MARKER_SEARCH_LEN), "past.sms", false);
});

test("they agree on a near miss and a plain image, and another extension is the rule's refusal alone", async () => {
  await agree(marked(0x1000, "SMS\0GDJ"), "near.sms", false);
  await agree(new Uint8Array(0x8000), "plain.gg", false);
  expect(isSmsggdjRom(marked(0x3640))).toBe(true);
  expect(await matchRules(rules, "marked.bin", memoryReader(marked(0x3640)))).toEqual([]);
});
```

- [ ] **`sync-node.test.ts`**: `ts/test/smsSync.test.ts`'s 13 cases by name, bodies unchanged, over:

```ts
// rp.smsggdj.sync (ts/smsSyncNode.ts) as this pack's protocol half ships it, driven through the SDK's NodeRig: the
// DAW transport as smsggdj's sync transport, a 2-bit counter held on two port lines at 24 PPQN, each step a LEVEL WORD
// on its `bytes` output. Both machines: a Master System's controller port 2 (TR + TH), a Game Gear's EXT port
// (PC4/PC5 + PC6), picked by `machine`. The encoding's pure cases and the ROM provider's are ./sms-sync.test.ts's.
//
// Protocol reference: smsggdj's GGSYNC.md and src/engine.asm:576-590 / :646-661.
import { test, expect, bootSession, NodeRig, type BlockSpec, type Sent } from "retroplug-cli";
import { app, packFile, protocolNodes } from "./rig.js";

const s = bootSession();
const [smsSyncNode] = await protocolNodes();
const SMS_SYNC_NODE_TYPE: string = packFile(s, "pack.json").provides.nodeTypes[0];
const { ggSyncLevels, smsSyncLevels, SMS_SYNC_MAX_CLOCKS_PER_POLL, SMS_SYNC_PPQN } = await app();
```

  then two cases:

```ts
test("the protocol half defines rp.smsggdj.sync alone, which sms-sync places", async () => {
  // The halves tool builds the half from package.json's protocol member; pack.json provides the type it defines.
  expect((await protocolNodes()).map((n) => n.id)).toEqual(["rp.smsggdj.sync"]);
  expect(packFile(s, "pack.json").provides.nodeTypes).toEqual(["rp.smsggdj.sync"]);
  expect(packFile(s, "package.json").retroplug.protocol.roles).toEqual({ "sms-sync": "rp.smsggdj.sync" });
});

test("its ports are the protocol entry package.json declares: one bytes output into its system, no MIDI in", () => {
  expect(packFile(s, "package.json").retroplug.protocol.nodes).toEqual([
    { type: "rp.smsggdj.sync", midiIn: null, writes: ["bytes"] },
  ]);
  const port = (p: { dir: string; kind: string; id: string }) => `${p.dir} ${p.kind} ${p.id}`;
  expect(smsSyncNode.descriptor().ports.map(port)).toEqual(["out bytes bytes"]);
});
```

  Then `git rm packages/smsggdj/ts/test/smsSync.test.ts`.
- [ ] **The moved package tests** (`git mv` first, then Edit): `sav.test.ts`, `rle.test.ts` and `render-hooks.test.ts`
  keep every case and body; their imports follow the porting rules (`renderHooks`' `import type` lines become local
  `type` aliases of what its cases build: `any` where the old type only named a stand-in's shape). Then
  `ls packages/smsggdj/ts/test` is empty (the folder goes).
- [ ] **Section 9d** of `tools/run-cli-ts-tests.sh`, after 9c's refusal leg and before 9e:

```bash
# 9d. smsggdj's own tests (packages/smsggdj/test/cli), SDK-only, run as its repo will run them: from the pack's folder
#     (a case reads pack.json, package.json and its records there, relative to the working directory), on Mesen (beside
#     the CLI, or installed in the pack mode) with the in-tree smsggdj pack on the path, and RetroPlug's committed ROMs.
#     A case that spawns the CLI (its render tool) hands the child the same path.
SMD="$REPO/packages/smsggdj"
SMP="$(packpath "$(cart_path smsggdj)")"
(cd "$SMD" && RETROPLUG_PACK_PATH="$SMP" \
	"$CLI" test test/cli --out "$TMP/build-smsggdj" --fail-on-skip -- --roms "$REPO/resources/roms") \
	>"$TMP/smsggdj.out" 2>&1
check "smsggdj: the pack's own tests pass" 0 $?
contains "smsggdj: ...every file ran" "$TMP/smsggdj.out" "PASS: 5/5 test file(s) ok"
absent "smsggdj: ...and none was skipped" "$TMP/smsggdj.out" "SKIP"
```

  (Tasks 8 to 11 raise the count as files land: 8, 9, 11, 16, 21.) The script's header (`:25-26`) says smsggdj's own
  tests run from its folder, as Mesen's do.
- [ ] **The licence**: `cp LICENSE packages/smsggdj/LICENSE` (RetroPlug's own MIT text, unchanged), staged by name;
  `cmake --build build --target retroplug-smsggdj-pack -j"$(nproc)"` then stages it into
  `build/packs/smsggdj/0.1.0/LICENSE` (check).
- [ ] **Verify** (exit 0 each): `cmake --build build --target retroplug-smsggdj-pack retroplug-smsggdj-pack-archive
  retroplug-cli -j"$(nproc)"` (the halves tool accepts the rule); the leg by hand (Global rules, 5 files); `pnpm
  test:cli-ts`; `pnpm test:cli-ts:packs`; `pnpm test` (no `smsggdj/*` pure slug runs any more); `pnpm test
  source-literals`; `pnpm typecheck`; `pnpm check:boundaries`.
- [ ] **Commit:** `smsggdj: its tests move SDK-only into test/cli, its pack gains the cart rule, its requires and a LICENSE`

### Task 8: smsggdj's sync levels, catalog and working-song answers, SDK-only

**Files:** create `packages/smsggdj/test/cli/{sms-sync.test.ts,catalog.test.ts,working-song.test.ts}`; modify
`tools/run-cli-ts-tests.sh` (the count, 8).

- [ ] **`sms-sync.test.ts`**: `test/dsp/sms-sync.test.ts`'s 11 cases by name. `:73` and `:97` call the provider itself:
  `const kinds = (platform: string, header: Uint8Array) => SMSGGDJ_ROM_PROVIDER({ platform, header }).map((r) =>
  r.kind)` (read `RomProvider`'s input in `packages/core/ts/systemRoles.ts` and pass what it names), so the old
  assertions hold as written (the `nes` and `gb` lines included). Two more:
  - "the provider's role reaches a booted system, on both machines": `addSystem` of `stage(s, "p.sms",
    smsggdjRom())` and of `stage(s, "p.gg", smsggdjRom("0.45", 6))`; each `view()`'s `sms-sync` config is `{ machine:
    "sms" }` / `{ machine: "gg" }`; each removed.
  - "sms-sync declares no host-latency hook": `expect(SMS_SYNC_ROLE.hostLatencyMs).toBe(undefined)` (`SMS_SYNC_ROLE`
    is the app half's named export already).
- [ ] **`catalog.test.ts`**: `tracker/smsggdj-catalog.test.ts`'s 20 cases by name, verbatim but:
  - `:24` becomes: one `await menuModel(s)`; the marked SMS and GG images and a plain one (the marker cleared) staged
    and added; the marked two's `instance(id).items` hold `inst-smsggdj` with a child `smsggdj-songs`, the plain one's
    no `inst-smsggdj`; `smsggdjSongCatalog.markerRole` is `"sms-sync"`; and the old `resolveTracker` line's cart
    content, what the shell resolves a tracker by: `smsggdjIntegration.markerRole` is `"sms-sync"` and
    `smsggdjIntegration.songs` is `smsggdjSongCatalog` (`toBe`). Each system removed.
  - `:159` keeps smsggdj's line alone (LSDj's and risa's are RetroPlug's since Task 6).
  - `smsggdjRam(...)` calls pass the 0.45 layout first.
- [ ] **`working-song.test.ts`** (header: smsggdj's half of RetroPlug's working-song tests: the catalog and codec cases
  verbatim, and the answers each of the store's cases asked this catalog for; the store's flows are RetroPlug's, held on
  its fixture tracker cart): its `block`, `nameBytes`, `image`, `freshBattery` and `ramWith` helpers copied from
  `working-song-save.test.ts:41-69` (`ramWith` over `smsggdjRam(layout, ...)`), then:
  - The 16 catalog cases (`:72`, `:82`, `:92`, `:103`, `:112`, `:123`, `:132`, `:159`, `:174`, `:194`, `:202`, `:533`,
    `:748`, `:792`, `:805`, `:950`) verbatim by name. `:174` gains, at its end:
    `expect(smsggdjSongCatalog.isBatteryBusy!(holed)).toBe(true);` and
    `expect(smsggdjSongCatalog.isBatteryBusy!(packDirectory(holed))).toBe(false);`, with the comment "the hole is the
    cart's FILES SAVE mid-way, which a host save waits out".
  - The store cases' catalog answers, each a case of the old name (the mapping table's rows give each one's
    assertions): `:613`, `:716`, `:735`, `:919`, `:962`, `:983`, `:1022`, `:1054`. Build each from the old case's
    batteries and images: where the old case set RAM and called `observeWorkingSongs`, read the image with
    `smsggdjSongCatalog.readWorkingSong!(ram)` (so `playing` comes from the cart's own play-state byte, as the old cases
    set `layout.playState`) and assert the catalog member the store calls at that point (`slotOfCleanSong`,
    `isPlaybackDrift`, `fingerprintOf`, `directorySignal`, `workingSongImageDirty`, `commitWorkingSong`, `slotImage`,
    `trackSlot`); where the old case saved, assert `commitWorkingSong`'s result on the battery it would have read, and
    where it then read the cart's flag (`:962`'s last line), apply `workingSongSavedWrites!()` to the RAM and assert
    the flag is 0 and `workingSongDirty!(committed, ram)` is false.
- [ ] **Verify** (exit 0 each): the leg by hand (8 files); `pnpm test:cli-ts`; `pnpm test:cli-ts:packs`. The old files
  still run: `pnpm test dsp/sms-sync`, `pnpm test tracker`.
- [ ] **Commit:** `smsggdj: its sync levels, catalog and working-song answers are SDK-only tests`

### Task 8b: smsggdj's randomized fuzz, SDK-only over mock projects

**Files:** create `packages/smsggdj/test/cli/working-song-fuzz.test.ts`; modify `tools/run-cli-ts-tests.sh` (the
count, 9).

The file is `packages/retroplug/test/tracker/working-song-fuzz.test.ts` moved whole: its model, its six invariants, its
`WEIGHTS`, `SEEDS`, `LEN`, `STALLS`, its `FUZZ_*` switches, its known-findings record and its two tests, with only its
reach into RetroPlug replaced. The old file keeps running until Task 13.

- [ ] **Copy, then port by these rules alone** (`cp` the old file to its new path, then Edit):
  - The imports become `import { test, bootSession, mockProjects, type MockBackendView, type MockProject,
    type MockProjectStore, type MockSystemsStore, type WorkingSongImage } from "retroplug-cli";`, one top-level
    `const { ... } = await app();` for every smsggdj and tracker name it used (the catalog, the layout, the codec,
    `decodeWorkingSong`), `app` from `./rig.js`, and `smsggdjRom`/`smsggdjRam` from `./fixtures.js` (`smsggdjRam`'s
    callers pass the 0.45 layout first). `import "../_cartPacks"` goes: the pack loads the catalog.
  - At the top, BEFORE the existing global switches (`__rp_timersPumped` and the `Date.now = () => vclock` freeze):
    `const mock = await mockProjects(bootSession());`, so the session boots and the packs load on the real clock (a
    boot-time wait keyed on `Date.now` would hang under the frozen one rather than fail); the old file had no session
    to boot.
  - `World`'s first three fields become `readonly m: MockProject = mock.create(); be: MockBackendView =
    this.m.backend; project: MockProjectStore = this.m.project; systems: MockSystemsStore = this.project.systems;`.
  - The verbs are the project's: `saveWorkingSong(this.be, this.systems, x)` becomes `this.m.saveWorkingSong(x)`;
    `mutateLiveSav(be, systems, sys, fn)` becomes `this.m.mutateLiveSav(sys, fn)`; `savEditWouldDiscard(systems, sys)`
    and `songLoadWouldDiscard(systems, sys)` become `this.m.savEditWouldDiscard(sys)` and
    `this.m.songLoadWouldDiscard(sys)`; `hasUnsavedChanges(be, this.project)` and `unsavedChanges(be, this.project)`
    become `this.m.hasUnsavedChanges()` and `this.m.unsavedChanges()`.
  - A type the file named from RetroPlug's tree (`WorkingSongImage` aside) becomes the SDK's declared one or a local
    `type`. Nothing else changes: no case, step, weight, seed, invariant or message. If a store or backend member the
    model calls is missing from Task 2b's views, add it there (its own small commit, `cli: ...`, with the surface check)
    before this one, and say so.
  - The header's first line says it is smsggdj's own fuzz, moved from RetroPlug's
    `test/tracker/working-song-fuzz.test.ts` (part 6c-1) onto the SDK's mock projects, which give it RetroPlug's tracker
    host over a backend with no core; the rest of the header stands.
- [ ] **It is the same fuzz**: run the old one and the new one, each once without `FUZZ_*` (`pnpm test
  tracker/working-song-fuzz` and the leg by hand with the filter `working-song-fuzz`). Each prints `# <n> steps clean in
  <t> ms; notes {...}`: the step count and the notes JSON are identical (the times differ). Record both lines in the
  report. A difference stops the task and is reported.
- [ ] **It still finds what it found** (a mutation run, in scratch copies, discarded): with smsggdj's catalog's
  `isPlaybackDrift` member removed (`packages/smsggdj/ts/smsggdjSongCatalog.ts`, then `cmake --build build --target
  retroplug-smsggdj-pack -j"$(nproc)"`), `FUZZ_ITER=200 FUZZ_SEED=1` finds a violation in the new form, and the old form
  under the same mutation and switches finds the same one (the same invariant and message). Then with
  the busy wait in `saveWorkingSong` (`src/tracker/liveSav.ts:283-286`) removed, `retroplug-cli` rebuilt and
  `FUZZ_RACE=1`, the same. If a mutation
  finds nothing in 200 iterations in either form, raise `FUZZ_ITER` until the old form does, run the new form at the
  same count, and say so. Restore the sources, then rebuild `retroplug-smsggdj-pack` and `retroplug-cli` (the busy-wait
  mutation is in `liveSav.ts`, which the CLI bundles through rp:mock).
- [ ] **Verify** (exit 0 each): the leg by hand (9 files); `pnpm test:cli-ts`; `pnpm test:cli-ts:packs`; the old file
  still passes: `pnpm test tracker/working-song-fuzz`.
- [ ] **Commit:** `smsggdj: its randomized working-song fuzz is an SDK-only test over the SDK's mock projects`

### Task 9: smsggdj's roles and its recorded menu

**Files:** create `packages/smsggdj/test/cli/{roles.test.ts,menu-recorded.test.ts,menuRig.ts,recorded-menu.json}` and
`.superpowers/part6/c1-compare-menu.mjs` (scratch, not committed); modify `tools/run-cli-ts-tests.sh` (the count, 11).

- [ ] **`roles.test.ts`** (header: the cart's half of what RetroPlug's role-union, registry and store-graph tests hold
  on its own fixtures; the ROMs are the run's), each case removing its systems:
  1. "smsggdj boots on the SMS with its sync role": `cart-roles.test.ts:27-33` on `stage(s, "cart.sms", romBytes(s,
     "smsggdj_v0_45.sms"))` through `loadRom`; and "...and on the Game Gear, its sync role tagged gg" on the `.gg`
     (platform `gg`, `sms-sync`'s `machine` `gg`).
  2. "the cart's roles are Mesen's, then sms-sync, on both machines": `view().roles` kinds of the synthetic SMS and GG
     images equal `["mesen", "sms-sync"]` (`registry-carts.test.ts:63`).
  3. to 5. `store-role-union-carts.test.ts`'s three cases by name, through `s.project.systems.adopt({ romPath, core:
     "mesen", roles })` on staged synthetic images, with a local `warned()` (`packages/retroplug/test/_warnings.ts`'s,
     copied). If the real store warns more than the mock did, assert the `sms-sync` warning is exactly one and name the
     case in the report as ported weaker.
  6. "whatever a loaded project stores for sms-sync, its node is handed settings it accepts": for each config of
     `store-graph-carts.test.ts:70-82`'s `ADVERSARIAL` list, `adopt` the synthetic SMS with `roles: [{ kind: "sms-sync",
     config }]` inside `warned()`, then render 20 ms: the system builds (`adopt` answers an id, `view()` holds it with
     its `sms-sync` role); the config `view()` reports is what the protocol half's own node takes, unchanged
     (`expect(smsSyncNode.parseSettings(config)).toEqual(config)`, and it is `{ machine: "sms" }` or `{ machine: "gg"
     }`); and the document planned (`s.audio.systemCount()` is 1: a refused document leaves the engine on the last one
     it planned, which after the previous removal had none). The system is removed (and `systemCount()` is 0). The
     old case's node-by-type read (`be.graphNode`) is the shell's placement, held by `store-graph.test.ts:805`.
     **Prove once that the `systemCount()` check can fail** (a scratch copy, discarded): make the protocol half's node
     refuse a config the store keeps (in `packages/smsggdj/ts/smsSyncNode.ts`, throw from `parseSettings` for `machine:
     "gg"`; the role's own schema still keeps it), rebuild `retroplug-smsggdj-pack`, and run the case: for the `gg`
     configs `systemCount()` stays 0 and the case fails. Record the failing assertion in the report, restore the source
     and rebuild the pack. If no refusal can be induced through the store, say in the report that the check rests on the
     plan's assumption, and that the planner's refusal and the node's placement are the shell's, held by
     `store-graph.test.ts:805` and `:1017`.
  7. "a project saved before sms-sync existed loads WITH it, and the DAW can clock it":
     `project-role-union-sms.test.ts:49` through `s.project.load` of the same stale `.rplg` (its `romPath` the staged
     `.sms`, the battery `buildSmsMetronomeSav(SMS_SYNC_IN24)` from `./smsSyncSong.js`), `s.audio` for the driver and
     `pokeMetronomeIntoWram(s.backend, id)`.
- [ ] **`menuRig.ts`**: `git show 548cf7abc^:packages/bliptoaster/test/cli/menuRig.ts` with its header naming smsggdj.
- [ ] **`menu-recorded.test.ts`**: built as BlipToaster's was (`git show
  548cf7abc^:packages/bliptoaster/test/cli/menu-recorded.test.ts`), with one case, `smsggdj`, built as
  `recorded-trees-carts.test.ts:25` builds it (`addSystem(stage(s, "s.sms", smsggdjRom()))`), the subtree
  `inst-smsggdj`, the record `test/cli/recorded-menu.json`, and the variable `RP_SMSGGDJ_MENU_UPDATE`. The subtree
  holds no cycler (every cycler of the old record is a shell or Mesen row outside it, which RetroPlug's `sms` and `gg`
  records hold), so the file has no cycler-steps case; it has "smsggdj: the inst-smsggdj subtree is the recorded one",
  "the records are exactly the cases", and "smsggdj: the inst-smsggdj subtree has no cycler" (the subtree's walked
  `kind === "cycler"` rows are `[]`, with the comment "a cycler added here needs a recorded-steps case, as BlipToaster's
  menu-recorded had"). The record holds `{ tree }` alone. Its header says the old whole-tree record's `dialogs` were
  `{}`, so there is no dialog case. Take the record:
  `(cd packages/smsggdj && RP_SMSGGDJ_MENU_UPDATE=1 ../../build/bin/retroplug-cli --pack
  "$PWD/../../build/packs/smsggdj/0.1.0" test test/cli menu-recorded --out ../../.superpowers/part6/c1-record -- --roms
  "$PWD/../../resources/roms")`.
- [ ] **Hold it to the old record** with `.superpowers/part6/c1-compare-menu.mjs`:

```js
// The new inst-smsggdj record against the subtree of the old whole-tree record, key order aside.
import { readFileSync } from "node:fs";
const old = JSON.parse(readFileSync("packages/retroplug/test/menu/recorded-matrix-carts.json", "utf8")).smsggdj;
const now = JSON.parse(readFileSync("packages/smsggdj/test/cli/recorded-menu.json", "utf8")).smsggdj;
const canon = (v) => Array.isArray(v) ? v.map(canon) : v && typeof v === "object"
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v;
const find = (items, id) => {
  for (const i of items) { if (i.id === id) return i; const c = i.children && find(i.children, id); if (c) return c; }
};
const ids = (n, out = new Set()) => { out.add(n.id); for (const c of n.children ?? []) ids(c, out); return out; };
const sub = find(old.tree, "inst-smsggdj");
const inSub = ids(sub);
const rows = Object.keys(old.rows).filter((id) => inSub.has(id));
const tree = JSON.stringify(canon(sub)) === JSON.stringify(canon(now?.tree));
const rowsSame = rows.length === 0; // the old record's cyclers all lie outside the subtree
const dialogs = Object.keys(old.dialogs ?? {}).length === 0;
console.log(`smsggdj: tree ${tree ? "same" : "DIFFERENT"}, rows ${rowsSame ? "none in the subtree" : "SOME"}, ` +
  `old dialogs ${dialogs ? "empty" : "NOT EMPTY"}`);
process.exit(tree && rowsSame && dialogs ? 0 : 1);
```

  `node .superpowers/part6/c1-compare-menu.mjs` exits 0 printing "same", "none in the subtree", "empty". A difference is
  reported, not re-recorded around.
- [ ] **Verify** (exit 0 each): the comparison; the leg by hand without the flag (11 files); `pnpm test:cli-ts`;
  `pnpm test:cli-ts:packs`.
- [ ] **Commit:** `smsggdj: its roles and its recorded instance menu are SDK-only tests`

### Task 10: smsggdj on the real core, its sync, boot and layout

**Files:** create `packages/smsggdj/test/cli/{dsp-sms-sync.test.ts,dsp-sms-sync-drift.test.ts,sms-boot-timeline.test.ts,
sms-layout.test.ts,sms-live-song-load.test.ts}`; modify `tools/run-cli-ts-tests.sh` (the count, 16).

- [ ] Each is the RetroPlug `test-native/` file of the same name, every case by name and every assertion kept, by the
  porting rules. `dsp-sms-sync`'s and `dsp-sms-sync-drift`'s `graph.setPipeline(...)` calls stand as written on the
  SDK's `DirectGraph`; GUARD B keeps its negative control (`setPipeline(id, [])` while armed, the song silent, then the
  role back). A ROM each `MACHINES` entry names is staged once per file under its own name. Their headers keep the
  old explanations and add "Moved from RetroPlug's test-native/<name>.test.ts (part 6c-1)."
- [ ] **Verify** (exit 0 each): the leg by hand (16 files); `pnpm test:cli-ts`; `pnpm test:cli-ts:packs`. Then the
  role is the clock on the SDK too: in a scratch copy of `dsp-sms-sync.test.ts` with GUARD B's restoring
  `setPipeline(id, withSync(m))` removed, the case fails (the song never resumes); discard the copy.
- [ ] **Commit:** `smsggdj: its sync, drift, boot timeline, layout and live load are SDK-only tests on the real core`

### Task 11: smsggdj on the real core, its renders, battery and working song

**Files:** create `packages/smsggdj/test/cli/{sms-render.test.ts,sms-repaint.test.ts,sms-sram.test.ts,
sms-working-song-dirty.test.ts,sms-working-song-save.test.ts}`; modify `tools/run-cli-ts-tests.sh` (the count, 21).

- [ ] **`sms-render.test.ts`**: `:86`, `:99`, `:114`, `:133`, `:148` by name. Each render is
  `cli(["render", rom, "--sav", sav, ...flags, "--out", wav])` with the batteries written into the config folder; a
  result the old case read from the job (`status`, its message, its warning) is the child's exit status and its stdout
  and stderr (the job's console lines are echoed there); a decoded WAV is `wavSamples(s.backend.readFile(wav)!)`, held
  to the same thresholds. `:148`'s savestate comes from `s.backend.readState(id)` written to a file and passed as
  `--state`. `:179` is not carried over (the mapping table). The header says the render is the CLI's own render tool,
  the job the render library runs.
- [ ] **`sms-repaint.test.ts`**, **`sms-sram.test.ts`**, **`sms-working-song-dirty.test.ts`**: their RetroPlug files'
  cases by name, by the porting rules.
- [ ] **`sms-working-song-save.test.ts`** (header: smsggdj's working song saved into its real battery and carried across
  a reboot, on the shipped v0.45 build; the store's own Save and carry are RetroPlug's, held on its fixture tracker
  cart, and here the cart's halves run as the store runs them: its catalog's commit and saved writes, its
  integration's restore; the store's own assertions are RetroPlug's `test-native/trackfix-working-song-save.test.ts`, on
  trackfix's real core), with the old file's `:73` first:
  - "writeSram lands in the live battery, and readSram sees it the block it lands": `:73` verbatim on the staged
    `.sms` fresh cart (`freshCart(ROMS[0], "sms-writesram")` ported), at the old case's offset 0x100: Mesen's own
    battery write, its 32 KB size, the overrun and empty refusals, the missing system, and the compare-and-set judged at
    apply (stale, matching and wrong-length `expect`). RetroPlug's `sram-write.test.ts` holds the same contract on mGB.

  then per machine:
  - "[<tag>] Save puts the working song in the battery and the .sav, and the teardown keeps it there": a fresh cart
    adopted from a staged copy with no battery beside it (as `freshCart`, `:39-71`); booted; the metronome composed;
    `smsggdjSongCatalog.workingSongDirty!(readSram, readRam)` is true; `const r = commitWorkingSong!(sram,
    readWorkingSong!(ram))` is `ok`, index 0, not replaced; `s.backend.writeSram(id, 0, r.sav, sram)` and one block;
    `listSongs` and `readSongBlock` as the old case; each `workingSongSavedWrites!()` write applied with `writeRam` and
    one block: the cart's flag is 0, and `workingSongDirty` is false; then `s.project.systems.removeSystem(id)` (the
    teardown flush) and the `.sav` beside the copy holds the song. Before the commit, `workingName!(sram, ram)` is
    `"MYSONG"`: the name the unsaved list shows (the old `unsavedChanges` item's `name`).
  - "[<tag>] a reset carries an unsaved song through the boot that would blank it, still unsaved": composed; `const
    song = readWorkingSong!(ram)`; `const now = s.project.systems.reset(id)!`; render in 50 ms ticks until
    `workingSongReady!(readRam(now))`; `smsggdjIntegration.restoreWorkingSong!(rom, song, readRam(now))` written with
    `writeRam`, as `settleCarries` writes them; one second on, the block, the name and the flag (1) are the old case's,
    and `workingSongDirty!(readSram(now), readRam(now))` is true (the old `hasUnsavedChanges`'s cart input).
- [ ] **Verify** (exit 0 each): the leg by hand (21 files); `pnpm test:cli-ts`; `pnpm test:cli-ts:packs`; and the old
  native files still pass: `pnpm test:native sms` and `pnpm test:native:packs sms`. Report each old assertion this task
  holds in a nearer form (the store's ones are Task 6's `trackfix-working-song-save`), as Task 15's reviewer will read
  them.
- [ ] **Commit:** `smsggdj: its renders, battery, dirty flag, save and carry are SDK-only tests on the real core`

### Task 12: smsggdj's exact goldens, in test/parity

**Files:** create `packages/smsggdj/test/parity/{group.ts,rig.ts,digest.ts,smsSyncSong.ts,roms.ts,scenes.ts,run.ts,
sync-sms.test.ts,render-baseline.test.ts,baseline/sync-sms.json,golden/render-baseline.json}`; modify
`tools/run-cli-ts-tests.sh`, `.github/workflows/build.yml` (`:137-154`).

- [ ] **The harness**, copied then given its header (Edit):
  `cp packages/mesen/test/parity/{group,rig,digest,smsSyncSong}.ts packages/smsggdj/test/parity/`; each header's
  "Moved from RetroPlug's ..." line becomes "Mesen's parity harness (RetroPlug-mesen's test/parity), copied: a cart's
  goldens ride Mesen's engine, so they run on its harness". Nothing else changes (`PARITY_DIR` is `test/parity`,
  relative to the pack's folder).
- [ ] **`roms.ts`**: `romDir()` as `test/cli/rig.ts`'s (the `--roms` folder; a run without one throws).
- [ ] **`scenes.ts`**:

```ts
// The smsggdj scenes the parity groups render: the cart as a new system with its battery seeding the options block
// (the SYNC mode), and the segments that take it from power-on to playing. The ROMs are the run's (--roms). Moved from
// RetroPlug's test-native/parity/cartScenes.ts (part 6c-1).
import type { Rig, Segment } from "./rig.js";
import { romDir } from "./roms.js";
import { buildSmsMetronomeSav, pokeMetronomeIntoWram, SMS_SYNC_IN24, SMS_SYNC_OFF, WRAM_BASE } from "./smsSyncSong.js";

export type Blocks = (frames: number) => number[];

export const frames = (sampleRate: number, ms: number): number => Math.round((sampleRate * ms) / 1000);

export const SMS_BOOT_MS = 3000;
const PAUSE = 7;

/** smsggdj as a new system, its battery seeding the options block (the SYNC mode). The cart does not autoload a song
 *  (smsSyncSong.ts has why), so `smsStart` pokes it in. With `sync` off the song free-runs; with it on (IN24) it waits
 *  for the host transport, which sms-sync turns into its clock. */
export function smsggdj(rig: Rig, machine: "sms" | "gg", sync: boolean): number {
  const rom = rig.rom(`${romDir()}/smsggdj_v0_45.${machine}`);
  rig.writeFile(rom.replace(/\.[^./]+$/, ".sav"), buildSmsMetronomeSav(sync ? SMS_SYNC_IN24 : SMS_SYNC_OFF));
  const id = rig.project.systems.addSystem(rom);
  if (id == null) throw new Error(`smsggdj (${machine}) did not build`);
  if (sync) rig.project.systems.setRoleConfig(id, "sms-sync", { machine });
  return id;
}

/** The segments that take a just-added smsggdj from power-on to playing: boot (3 s), poke the metronome song into work
 *  RAM, PAUSE. They are the boot segments; the case renders its own after them. */
export function smsStart(sampleRate: number, blocks: Blocks, slot = 0): Segment[] {
  return [
    {
      blocks: blocks(frames(sampleRate, SMS_BOOT_MS)),
      after: (rig) => {
        const id = rig.id(slot);
        const caps = {
          writeCpu: (_: number, addr: number, v: number) =>
            rig.project.systems.writeRam(id, addr - WRAM_BASE, Uint8Array.of(v)),
        };
        if (pokeMetronomeIntoWram(caps, id) === 0) throw new Error("the metronome song is the blank one");
        rig.press(slot, PAUSE, true);
      },
    },
    { blocks: blocks(frames(sampleRate, 100)), after: (rig) => rig.press(slot, PAUSE, false) },
    { blocks: blocks(frames(sampleRate, 100)) },
  ];
}
```

- [ ] **`sync-sms.test.ts`**: `test-native/parity/sync-sms.test.ts` whole, its imports `./group.js`, `./rig.js` and
  `./scenes.js` (`frames`, `smsggdj`, `smsStart`), its last line `runGroup("sync-sms", cases, import.meta.url);`, its
  header adding the move line. **`baseline/sync-sms.json`**, unchanged:
  `cp packages/retroplug/test-native/parity/baseline/sync-sms.json packages/smsggdj/test/parity/baseline/`.
- [ ] **`render-baseline.test.ts`** and **`golden/render-baseline.json`** (unchanged:
  `cp packages/retroplug/test-native/golden/smsggdj-render-baseline.json \
  packages/smsggdj/test/parity/golden/render-baseline.json`): the two non-pull cases of
  `smsggdj-render-baseline.test.ts` by name, its four cases and batteries from `smsggdj-render-cases.ts` (the
  cases' `spec` objects become the CLI flags: `songIndex` `--song-index`, `song` `--song`, `durationMs`
  `--duration <n>ms`, `sampleRate` `--sample-rate`, `transport` `--transport`, `bpm` `--bpm`;
  the sync case's explicit `roles` go, since the pack's provider attaches the same `sms-sync { machine: "sms" }`), each
  render `cli(["render", ...], envWith({ RETROPLUG_DETERMINISTIC: "1" }))` (a child that does not find the smsggdj pack
  this way is handed `RETROPLUG_PACK_PATH` explicitly, and the report says so) from a local copy of `test/cli/rig.ts`'s
  `cli`, `envWith` and `text` (flat: this folder's own `run.ts`), its hash RetroPlug's `fnv1a64Hex`
  (`packages/retroplug/test-native/kit/sources.ts:165-178`, copied), its "sounds" test the old one (a non-zero byte past
  the 44-byte header). The rules are the old file's: the length and the sizes everywhere, the hashes on
  `linux-x64-gnu13` only (`s.audio.buildTarget()`), `RP_RENDER_GOLDEN_REQUIRE_TARGET=1` refusing another host,
  `RP_RENDER_GOLDEN_UPDATE=1` re-recording (refused off target), a second render agreeing where hashes are not
  compared; the golden read and written relative to the pack's folder (`test/parity/golden/render-baseline.json`) with
  the old file's `goldenText`. Its header says the pull cases stay RetroPlug's (render-chunks, on trackfix) since the
  CLI takes no pull size.
- [ ] **The leg's parity run**, in section 9d after the test/cli run:

```bash
# ...and its exact goldens (test/parity: the sync-sms parity group and the render baseline), whose cores power on in a
# fixed state; CI's linux x64 job is their target and sets the REQUIRE_TARGET variables.
(cd "$SMD" && RETROPLUG_DETERMINISTIC=1 RETROPLUG_PACK_PATH="$SMP" \
	"$CLI" test test/parity --out "$TMP/build-smsggdj-parity" --fail-on-skip -- --roms "$REPO/resources/roms") \
	>"$TMP/smsggdj-parity.out" 2>&1
check "smsggdj: the pack's exact goldens hold" 0 $?
contains "smsggdj: ...both files ran" "$TMP/smsggdj-parity.out" "PASS: 2/2 test file(s) ok"
absent "smsggdj: ...and none was skipped" "$TMP/smsggdj-parity.out" "SKIP"
```

- [ ] **`build.yml`**: both CLI steps (`:142-154`) gain `RP_PARITY_REQUIRE_TARGET: "1"` beside
  `RP_RENDER_GOLDEN_REQUIRE_TARGET`; the first step's comment becomes "The render legs and smsggdj's pack tests compare
  WAV hashes and parity digests to their goldens only on the goldens' build target; this job is that target, so a
  foreign build fails here instead of skipping."; the second's last sentence becomes "...with Mesen installed and a
  cart's pack on the path of the cases that boot it; smsggdj's goldens hold on the installed Mesen pack too." (`:151`'s
  stale claim goes.)
- [ ] **Verify** (exit 0 each): the parity leg by hand (Global rules; 2 files, `sync-sms` 5 cases and
  `render-baseline` 2, every hash compared); the same once with one digit of each golden changed in a scratch copy of
  the folder, failing (then discarded); `RP_PARITY_UPDATE=1` and `RP_RENDER_GOLDEN_UPDATE=1` runs rewrite both goldens
  byte-identical (`git status --short packages/smsggdj/test/parity` shows only the new files, unmodified after the
  re-record); `pnpm test:cli-ts`; `pnpm test:cli-ts:packs`; `git diff --check .github/workflows/build.yml`.
- [ ] **Commit:** `smsggdj: its parity group and render baseline are SDK-only tests in test/parity, their goldens moved unchanged`

### Task 13: the old copies go, and the shared files lose only smsggdj

**Files:**
- Delete (paths under `packages/retroplug/` but the last): `test/dsp/sms-sync.test.ts`,
  `test/systems/store-role-union-carts.test.ts`, `test/tracker/smsggdj-catalog.test.ts`,
  `test/tracker/working-song-save.test.ts`, `test/tracker/working-song-fuzz.test.ts`,
  `test-native/app-song-recents-sms.test.ts`,
  `test-native/dsp-sms-sync-drift.test.ts`, `test-native/dsp-sms-sync.test.ts`,
  `test-native/project-role-union-sms.test.ts`, `test-native/sms-boot-timeline.test.ts`,
  `test-native/sms-layout.test.ts`, `test-native/sms-live-song-load.test.ts`, `test-native/sms-render.test.ts`,
  `test-native/sms-repaint.test.ts`, `test-native/sms-sram.test.ts`, `test-native/sms-working-song-dirty.test.ts`,
  `test-native/sms-working-song-save.test.ts`, `test-native/smsggdj-render-baseline.test.ts`,
  `test-native/smsggdj-render-cases.ts`, `test-native/parity/sync-sms.test.ts`,
  `test-native/parity/baseline/sync-sms.json`, `test-native/golden/smsggdj-render-baseline.json`,
  `test-ui/recent-smsggdj.test.ts`, `test-ui/working-song-smsggdj.test.ts`, and
  `tools/fixtures/ts-harness-console/tests/cart-roles.test.ts` (the gate checks each).
- Modify `test/controller/sync-latency-carts.test.ts`, `test/graph/build-graph-role-goldens-carts.test.ts`,
  `test/graph/golden/build-graph-roles-carts.json`, `test/graph/protocol-nodes-carts.test.ts`,
  `test/menu/recorded-trees-carts.test.ts`, `test/menu/recorded-matrix-carts.json`,
  `test/script/build-pack-halves-carts.test.ts`, `test/system-settings/registry-carts.test.ts`,
  `test/systems/store-graph-carts.test.ts`, `test/_cartPacks.ts`, `test/systems/cartFixtures.ts`,
  `test-native/parity/cartScenes.ts`, `scripts/cart-tests.json`, `test/source-literals/cart-scan.mjs` (header),
  `scripts/run-native-tests.mjs` (`:137`, `:299-302`), `scripts/run-ui-tests.mjs` (`:325-328`), the root `package.json`
  (four scripts), `tools/run-cli-ts-tests.sh` (section 9's cart half), and the comments naming a deleted file.

- [ ] **Before deleting**, for each file in the list: every case is in the mapping table and its new home ran green in
  Tasks 3 to 12. A case with no home stops the task and is reported.
- [ ] **The shared files**:
  - `sync-latency-carts`: the loop is `["risa-sync"]`; the header names risa alone.
  - `build-graph-role-goldens-carts`: the case is risa's alone (`name: "rig/risa"`, `model([nes(1, [N8, RISA])], ...)`,
    the `sms` and `smsSync` helpers and `"rp.mesen.sms"`'s PLATFORM line kept only if still used); the second case
    checks `sys-1/risa-sync` alone. The header drops the C++ claim (no `ProtocolNodes.test.cpp` case plans it any more:
    `git grep risa-and-smsggdj` finds none) and says "Its one case is a NES on the N8 and risa (`rig/risa`)". Re-record
    with `RP_GOLDEN_UPDATE=1 pnpm test graph/build-graph-role-goldens-carts`, run again without it, and read the diff:
    the document loses `sys-2` and `sys-3` (their nodes, wires and slots) and nothing of `sys-1`'s moves; anything else
    is reported, not committed.
  - `protocol-nodes-carts`: `CART_MODULES` is `[risaSyncNode]`; the `sms-sync` row leaves `placed`; the
    `@retroplug/smsggdj/smsSyncNode` import goes; the header names risa.
  - `recorded-trees-carts`: the `smsggdj` case leaves `CART_CASES` and `smsggdjRom` the import. The record file loses
    its `smsggdj` key through the file's own recorder, not by hand (the key is some 1500 lines, which no Edit can hold,
    and the rules allow no ad-hoc rewrite of a tracked file): the re-record test's merge (Edit) keeps only the cases
    `CART_CASES` names, `const merged = Object.fromEntries(Object.entries(recorded as unknown as Record<string,
    unknown>).filter(([name]) => known.has(name)));`, with the comment "a record whose case left is dropped by the next
    re-record"; then `RP_MENU_MATRIX_UPDATE=risa pnpm test menu/recorded-trees-carts` rewrites the file, and `git diff
    packages/retroplug/test/menu/recorded-matrix-carts.json` is the `smsggdj` key's removal alone (`risa` and
    `risa-songs` byte-identical); anything else is reported, not committed. Then the run without the variable passes.
    The header names risa's two cases and says smsggdj's is its pack's
    (`packages/smsggdj/test/cli/menu-recorded.test.ts`).
  - `build-pack-halves-carts`: the `:90` case goes; the header names risa.
  - `registry-carts`: `"sms-sync"` leaves the kinds list and `cartKinds`; the `kinds("mesen", "sms", smsggdjRom())` line
    goes; the node-table case's `|| kind === "sms-sync"` goes; imports and comments follow.
  - `store-graph-carts`: the `"sms-sync"` entry and `be.seed("/roms/smsggdj.sms", ...)` go, and `smsggdjRom` the import.
  - `_cartPacks.ts`: smsggdj's imports, its `protocolItems`/`APP_BUILDERS` commit and its ui entry go;
    `cartProtocolNodes` is `[...risaProtocolNodes]`; the header names risa and says smsggdj's tests are its pack's.
  - `cartFixtures.ts`: `smsggdjRom`, `smsggdjRam` and the layout import go.
  - `parity/cartScenes.ts`: `CART_ROMS.sms`/`gg`, `SMS_BOOT_MS` (if only smsggdj's), `PAUSE` (likewise), `smsggdj` and
    `smsStart` go, with the `smsSyncSong` import; the header names risa's scenes.
- [ ] **The lists**: `carts.smsggdj` keeps only what 6c-2 owns, the Reaper author's two files:
  `helpers: ["packages/retroplug/test-native/author-sms-rplg.ts", "packages/retroplug/test-native/smsSyncSong.ts"]`,
  its `ts`, `native`, `ui` and `cli` lists empty; `carts.risa.ts` loses `test/tracker/smsggdj-catalog.test.ts`, and
  `carts.risa.helpers` keeps `_cartPacks.ts`, `cartFixtures.ts` and `parity/cartScenes.ts` (now risa's alone). The
  scan's header (`cart-scan.mjs:2-4`) adds "smsggdj's tests left the shell in 6c-1 for its pack's
  (packages/smsggdj/test); its entry keeps the Reaper author's files until 6c-2, and the scan still knows its names, so
  a shell test that starts riding the cart fails as unlisted." `no-cart-literals.test.ts` does not change.
- [ ] **The runners and scripts**: `run-native-tests.mjs` loses `smsggdj-render-baseline` from `DETERMINISTIC_FILES`
  and the `__SMSGGDJ_RENDER_GOLDEN__` define; `run-ui-tests.mjs:325-328` (the smsggdj ROM copy and its comment) goes;
  `retroplug-smsggdj-pack` leaves `test:native`, `test:native:packs`, `test:ui` and `test:ui:packs` in the root
  `package.json` (it stays in `test:cli-ts` and `test:cli-ts:packs`).
- [ ] **`run-cli-ts-tests.sh` section 9**: the cart half (`:1063-1075`: the `cart-roles` copy, its run and checks, and
  the comment after them) goes; the section's header (`:1038-1042`) describes the Mesen half alone and says smsggdj's
  own tests are 9d's. `cart_path` and `CART_PRODUCT` stay (9d calls them).
- [ ] **Comments naming a deleted file** (each now names the case's home, from the mapping table, or RetroPlug's own
  twin): `test-native/{app-song-recents-trackfix:2-3,project-role-union:5-7,trackfix-construct-carry:3,
  parity/rig.ts:102,105,parity/scenes.ts:3,parity/risa.test.ts:2-3,render-baseline.test.ts:19,render-cases.ts:12-13,
  render-chunks.test.ts:21}`,
  `test-ui/{_packsPrelude.ts:7,recent-trackfix:3,working-song-trackfix:3,9}`,
  `test/{menu/recorded-trees:9,project/recent-tracker:5,project/song-request:5,recent/list:48,systems/battery:53,
  systems/store-role-union:6,18,tracker/saveWorking:6,tracker/working-song-fuzz-trackfix:7,
  tracker/working-song-save-trackfix}` (read each; edit only what names a deleted path). Then this prints nothing:

```bash
git grep -n -e 'dsp/sms-sync' -e store-role-union-carts -e smsggdj-catalog -e 'working-song-save\.test' \
	-e app-song-recents-sms -e dsp-sms-sync -e project-role-union-sms -e sms-boot-timeline \
	-e sms-layout -e sms-live-song-load -e 'sms-render\.test' -e sms-repaint -e 'sms-sram\.test' \
	-e sms-working-song -e smsggdj-render-baseline -e smsggdj-render-cases -e 'parity/sync-sms' -e recent-smsggdj \
	-e working-song-smsggdj -e 'tests/cart-roles' -- ':!docs' ':!spec' ':!packages/smsggdj' \
	':!packages/retroplug/scripts/gen-smsggdj-symbols.mjs' ':!tools/run-reaper-suite.sh'
```

  (spec/ is Task 14's. The two excluded files are 6c-2's and are not edited here: `gen-smsggdj-symbols.mjs:22` names
  `test-native/sms-layout.test.ts` and moves with the package, and `run-reaper-suite.sh:144` names
  `test-native/dsp-sms-sync-drift` in a Reaper leg's note, which 6c-2 rewrites with the legs. Every other hit is a real
  leftover.)
- [ ] **Verify** (exit 0 each): `pnpm test` (whole), `pnpm test source-literals`, `pnpm test:native`,
  `pnpm test:native:packs`, `pnpm test:ui`, `pnpm test:ui:packs`, `pnpm test:cli-ts`, `pnpm test:cli-ts:packs`,
  `pnpm typecheck`, `pnpm check:boundaries`; `RETROPLUG_RESOURCES_DIR=/workspaces/resources RP_FAIL_ON_SKIP=1 pnpm
  test:native parity/risa` (cartScenes' risa half); and `RP_TEST_WITHOUT_PACK=mesen pnpm test:native` fails only
  cart-listed slugs and `nes-bench` (the gate's check).
- [ ] **Commit:** `test: smsggdj's old test copies go; its cases are its pack's SDK-only tests`

### Task 14: docs

**Files:** spec/02 (`:1837`), spec/06, spec/07, spec/13 (`:62-72`), spec/14 (`:217-236`), `README.md` (check),
`docs/downloadable-packs-part6-design.md`.

- [ ] **spec/06**:
  - The shared module sets (`:113`): Task 2b named `rp:mock` beside `rp:menu`; check the paragraph reads true of the
    tree as built, and that spec/09's mock-projects bullet (Task 2b's) names the fuzz as its first user.
  - The CLI tier and "What still loads Mesen" (`:1486-1508`): smsggdj's tests are its pack's own,
    `packages/smsggdj/test/{cli,parity}`, SDK-only, run by `tools/run-cli-ts-tests.sh` section 9d in both modes from the
    pack's folder with `-- --roms resources/roms`, `test/parity` under `RETROPLUG_DETERMINISTIC=1`; risa's still run
    here.
  - The parity baseline section (`:1266-1267`, `sync-sms` "until part 6") and the render baseline (`:1457-1461`): the
    sync-sms group and smsggdj's four renders are its pack's goldens (`test/parity/baseline/sync-sms.json`,
    `test/parity/golden/render-baseline.json`), on the same target and variables; the two pull cases are render-chunks'
    trackfix ones.
  - `:855`, `:857` (the `smsggdj/rle` slug and `test/dsp/sms-sync`): the pure tier runs no smsggdj slug.
  - The stale claims `:177`, `:193` and `:1616` (a smsggdj render or protocol leg in the CLI harness): the CLI legs
    render trackfix; smsggdj's renders are its pack's tests. `:1616`'s `test:cli-ts:packs` row: smsggdj's tests run
    on the installed Mesen pack too.
  - The testing package (`:877`): the TS script-node rig (`NodeRig`, `@retroplug/testing/rig`) is a shell contract the
    SDK serves a pack's node tests, over its protocol half imported as a module.
  - The trackfix fixture's paragraph (where trackfix's tracker behaviour is described): its busy byte, groove bit and
    play state, and which hooks they serve.
- [ ] **spec/02** `:1837`: smsggdj's and risa's in-tree packs are built this way; smsggdj's loads for its own tests'
  CLI leg, risa's for its cart tests.
- [ ] **spec/14** (`:217-236`): section 9 is the Mesen half; 9c the menu model; 9d smsggdj's own tests (test/cli, then
  test/parity); 9e the node rig on trackfix's protocol half. "a cart test's cart (smsggdj)" becomes "smsggdj's pack, on
  the path of its own tests".
- [ ] **spec/13** `:62-72`: the code line keeps `packages/smsggdj/ts/...` (until 6c-2) and corrects the core to
  `packages/mesen/native/src/system/mesen/MesenSmsSystem.*`; "Prove a change" becomes the smsggdj leg by hand (this
  plan's Global rules) for `dsp-sms-sync-drift`, then the Reaper legs.
- [ ] **spec/07**: the Part 6 entry (`:205-213`): `:207`'s order sentence becomes "BlipToaster first, then smsggdj, then
  risa"; the status adds "6c-1 is built (a test imports a pack's protocol half and drives it with the SDK's `NodeRig`;
  trackfix holds the drift hold, the busy wait and an explicit Load onto a twin; smsggdj's tests are SDK-only in its
  package, its goldens moved unchanged; its cart rule); 6c-2 (the repo, its CI and release, the downstream job, the
  live workflow's cart-rule check, the index entry) is next". `:641`'s `dsp-sms-sync` (the kernel test names) and
  `:838`'s `sms-render` (the in-process render tests) name the pack's tests (`packages/smsggdj/test/cli/...`) where the
  entry still applies, or leave the entry if it no longer does. No new entry unless a task found one; a found one is
  triaged to its spec's known limits or a work entry, never a pasted question.
- [ ] **`README.md`** (`:144-150`, `:164-169`, `:298-305`): smsggdj's behaviour for users stays; nothing names a test
  path. Change nothing unless a line names a deleted file.
- [ ] **The design doc**, section 7, after the 6c paragraph: "*Built (6c-1):* `pack:<id>/protocol` is served to a test
  as a module of its node definitions (the bundle run against a list of its own), and the SDK serves `NodeRig` and
  declares the node types and `DirectGraph.setPipeline`; trackfix gained a busy byte (26) and a groove bit (bit 7 of the
  note byte) that playback rewrites while its play toggle runs, so the shell's drift hold, busy wait and explicit Load
  onto a twin are held on it (and the trackfix fuzz runs drift and the busy byte as a run of its own); a construct-time
  row on trackfix holds the open menu following a rebuild; the live battery write is a shell test on mGB, and the
  store's Save and carry of a work-RAM song a real-core one on trackfix; smsggdj's tests are SDK-only in
  `packages/smsggdj/test/cli` and `test/parity`, the sync-sms baseline and the render golden moved byte for byte, and
  its randomized fuzz over the SDK's mock projects (`mockProjects`, a store graph with no core and the tracker host's
  verbs, over an `rp:mock` host imported by name as `rp:menu` is); `pack.json` has its cart rule, held to
  `isSmsggdjRom`, the package its `retroplug.requires` (`@retroplug/core`, `tracker` and `ui`: what this section's
  'requires.packs' meant, since those are RetroPlug packages and no packs) and RetroPlug's MIT LICENSE. The SDK serves
  no node API values: a node test drives its pack's own protocol node, which carries the node API the pack ships, so
  `NodeRig` and the declared node types are all a test needs (risa's node test takes the same form in 6d). A known gap
  until 6c-2, accepted by the user: smsggdj's real-core cases and its goldens' off-target self-agreement run in
  RetroPlug's CLI tier, which CI runs on linux x64 alone, where they ran on four platforms in the native and UI tiers;
  6c-2's cart CI, on all four, restores them." The status line at the top says 6c-1 is built.
- [ ] **Verify** (exit 0): `pnpm check:docs`; and `git grep -n "packages/smsggdj/ts/test\|test/dsp/sms-sync" -- spec`
  prints nothing.
- [ ] **Commit:** `docs: part 6c-1 is built: a pack's protocol half under the SDK's NodeRig, trackfix's drift and busy hooks, smsggdj's tests in its pack`

### Task 15: the coverage review (controller dispatches; an independent reviewer)

- [ ] **Dispatch** a reviewer that has not seen the implementation threads, with: this plan's mapping table; `git diff
  --stat <base>..HEAD -- packages/retroplug packages/smsggdj packages/native/test/packs tools/fixtures
  tools/run-cli-ts-tests.sh`; and the instruction: for every deleted test file and every edited shared `-carts` file,
  read the old file at `<base>` (`git show <base>:<path>`; `<base>` is Task 0's commit, the tree before this
  milestone) and its new home(s), and
  for **each old case, each assertion** say where it is held now (file and case), or that it is not; for each "shell,
  held" and "shell, new" row, read the named shell case and confirm it asserts the same property, on the same code path
  (`systemsStore.ts:1134`, `:1168-1185`, `:1197`, `liveSav.ts:283-285` for the new ones, each checked by reading the
  case against the code); for each of `working-song-save.test.ts`'s 31 store cases, confirm the same-named trackfix twin
  exists and asserts the same flow; for `sms-working-song-save`'s store assertions, confirm
  `test-native/trackfix-working-song-save.test.ts` makes each on a real core; for `working-song-smsggdj`'s menu half,
  confirm `test-ui/trackfix-construct-row.test.ts`; flag any SDK-form case weaker than the old one (a dropped
  equality, a looser matcher, a threshold moved); for the fuzz, confirm Task 8b's report shows the two forms' step
  counts and notes identical and the mutations found by both. Output: `.superpowers/part6/c1-coverage-review.txt`, one
  line per old case: `held` / `weaker: why` / `lost: why`. (The platform gap is the user's accepted one, until 6c-2;
  the review does not list it.)
- [ ] **Act on it**: every `weaker` or `lost` line is a fix task (a stronger case in the new home, or a shell case),
  committed before P2, or a line the user accepts in writing. The review's file and the fixes' commits go in the gate's
  notes.

### Task 16: the gate, then the push (controller)

- [ ] Write `.superpowers/part6/gate-c1.sh` (below) and run it; every line of `gate-c1-local.txt` starts with `0`. A
  non-zero line is fixed in a task of its own, and the gate runs again.

```bash
#!/usr/bin/env bash
# Gate C6-1's local verify set: each command's exit code into gate-c1-local.txt, logs beside it.
cd /workspaces/cuttlefish
out=.superpowers/part6/gate-c1-local.txt
logs=.superpowers/part6/gate-c1-logs
S="$PWD/.superpowers/part6"
sdk="$S/sdk-gatec1"
mkdir -p "$logs"
echo "Gate C6-1 local, $(date -u +%FT%TZ), RetroPlug $(git rev-parse --short HEAD)" > "$out"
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
run native env RP_PARITY_REQUIRE_TARGET=1 RP_KIT_GOLDEN_REQUIRE_TARGET=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1 \
	pnpm test:native
run native-packs env RP_PARITY_REQUIRE_TARGET=1 RP_KIT_GOLDEN_REQUIRE_TARGET=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1 \
	pnpm test:native:packs
run plugin pnpm test:plugin
run ui pnpm test:ui
run ui-packs pnpm test:ui:packs
run cli-ts env RP_PARITY_REQUIRE_TARGET=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1 pnpm test:cli-ts
run cli-ts-packs env RP_PARITY_REQUIRE_TARGET=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1 pnpm test:cli-ts:packs
run node pnpm test:node
run sdl-smoke pnpm sdl:smoke
fx="env RETROPLUG_RESOURCES_DIR=/workspaces/resources RP_FAIL_ON_SKIP=1"
run render-golden $fx RP_RENDER_GOLDEN_REQUIRE_TARGET=1 pnpm test:native render-baseline
run render-chunks pnpm test:native render-chunks
# The shared files kept their risa halves: risa's cart files, fixtures present, in both modes.
run risa-fx $fx RP_KIT_GOLDEN_REQUIRE_TARGET=1 RP_PARITY_REQUIRE_TARGET=1 pnpm test:native risa
run risa-fx-packs $fx RP_KIT_GOLDEN_REQUIRE_TARGET=1 RP_PARITY_REQUIRE_TARGET=1 pnpm test:native:packs risa
run risa-pure pnpm test risa
# The trackfix fuzz's second run (drift and the cart's battery routine), long.
run fuzz-extra env FUZZ_ITER=300 FUZZ_EXTRA=1 pnpm test tracker/working-song-fuzz-trackfix
# The contract proof itself (pnpm typecheck runs it last; here on its own, with smsggdj's ts/ among its halves).
run contract-types node tools/check-contract-types.mjs
# smsggdj's entry holds only what 6c-2 owns: the Reaper author's two files (Task 13).
run sms-entry node -e '
	const c = require("./packages/retroplug/scripts/cart-tests.json").carts.smsggdj;
	const want = { ts: [], native: [], ui: [], cli: [],
		helpers: ["packages/retroplug/test-native/author-sms-rplg.ts", "packages/retroplug/test-native/smsSyncSong.ts"] };
	process.exit(JSON.stringify(c) === JSON.stringify(want) ? 0 : 1);'
# Every file Task 13 deletes is gone (one check per path, so none can hide behind a pattern).
for p in test/dsp/sms-sync.test.ts test/systems/store-role-union-carts.test.ts test/tracker/smsggdj-catalog.test.ts \
	test/tracker/working-song-save.test.ts test/tracker/working-song-fuzz.test.ts \
	test-native/app-song-recents-sms.test.ts \
	test-native/dsp-sms-sync-drift.test.ts test-native/dsp-sms-sync.test.ts test-native/project-role-union-sms.test.ts \
	test-native/sms-boot-timeline.test.ts test-native/sms-layout.test.ts test-native/sms-live-song-load.test.ts \
	test-native/sms-render.test.ts test-native/sms-repaint.test.ts test-native/sms-sram.test.ts \
	test-native/sms-working-song-dirty.test.ts test-native/sms-working-song-save.test.ts \
	test-native/smsggdj-render-baseline.test.ts test-native/smsggdj-render-cases.ts test-native/parity/sync-sms.test.ts \
	test-native/parity/baseline/sync-sms.json test-native/golden/smsggdj-render-baseline.json \
	test-ui/recent-smsggdj.test.ts test-ui/working-song-smsggdj.test.ts; do
	run "gone-$(basename "$p")" test ! -e "packages/retroplug/$p"
done
run gone-cart-roles test ! -e tools/fixtures/ts-harness-console/tests/cart-roles.test.ts
# The moved tests import only retroplug-cli, pack:smsggdj/* and flat siblings: in the tree, a stray @retroplug/* import
# resolves through the CLI's shared modules and a ../../ path on disk, so both SDK runs would pass; this catches them.
run sm-imports bash -c '! git grep -n -E "from \"@retroplug/|from \"(\.\./){2,}|import\(\"@retroplug/" \
	-- packages/smsggdj/test'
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
	packages/mesen/tools/ci.sh "$sdk" "$S"/gatec1-mesen-build
run approach-c tools/fixtures/approach-c-pack/tools/ci.sh "$sdk" "$S"/gatec1-approach-c-build
# smsggdj as its repo will build it: ts/ typechecked against the staged SDK alone (copied out of the workspace, so no
# node_modules link resolves a contract), and its tests on the SDK's CLI with mesen-downstream's Mesen pack and the
# in-tree smsggdj pack, in fresh homes, the parity folder deterministic and exact.
sm="$S/gatec1-smsggdj"
rm -rf "$sm" && mkdir -p "$sm/pkg" && cp -r packages/smsggdj/package.json packages/smsggdj/ts "$sm/pkg/"
node -e 'const [f, s, h] = process.argv.slice(1), p = require("path");
require("fs").writeFileSync(f, JSON.stringify({ extends: p.join(s, "types/tsconfig.json"),
  include: [p.join(h, "ts")] }, null, 2));' "$sm/tsconfig.json" "$sdk" "$sm/pkg"
run sm-typecheck node "$sdk/node_modules/typescript/bin/tsc" -p "$sm/tsconfig.json"
mesen_ver="$(node -p 'require("./packages/mesen/pack.json").version')"
mesen="$S/gatec1-mesen-build/packs/mesen/$mesen_ver"
export RETROPLUG_PACKS_DIR="$sm/no-packs" RETROPLUG_PACKS_CACHE_DIR="$sm/no-packs-cache"
run sm-cli-on-sdk bash -c 'cd packages/smsggdj && RETROPLUG_NO_BUNDLED_PACKS=1 "$0/bin/retroplug-cli" --pack "$1" \
	--pack "$2" test test/cli --out "$3" --fail-on-skip -- --roms "$4"' "$sdk" "$mesen" \
	"$PWD/build/packs/smsggdj/0.1.0" "$sm/cli-out" "$PWD/resources/roms"
run sm-parity-on-sdk bash -c 'cd packages/smsggdj && RETROPLUG_NO_BUNDLED_PACKS=1 RETROPLUG_DETERMINISTIC=1 \
	RP_PARITY_REQUIRE_TARGET=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1 "$0/bin/retroplug-cli" --pack "$1" --pack "$2" \
	test test/parity --out "$3" --fail-on-skip -- --roms "$4"' "$sdk" "$mesen" \
	"$PWD/build/packs/smsggdj/0.1.0" "$sm/parity-out" "$PWD/resources/roms"
# The mock projects on the SDK's CLI: section 9f's leg on the binary a pack repo gets (smsggdj's fuzz rides them in
# sm-cli-on-sdk above).
run mock-projects-on-sdk bash -c 'd="$1/mock-projects"; rm -rf "$d"; mkdir -p "$d/tests"
	cp tools/fixtures/ts-harness-console/tests/mock-projects.test.ts "$d/tests/"
	"$0/bin/retroplug-cli" --pack "$2/consolefix/1.0.0" --pack "$2/trackfix/1.0.0" \
	test "$d/tests" --out "$d/out" --fail-on-skip' "$sdk" "$sm" "$PWD/build/packs"
# The node rig on the SDK's CLI: section 9e's leg on the binary a pack repo gets.
run node-rig-on-sdk bash -c 'd="$1/node-rig"; rm -rf "$d"; mkdir -p "$d/tests"
	cp tools/fixtures/ts-harness-console/tests/node-rig.test.ts "$d/tests/"
	"$0/bin/retroplug-cli" --pack "$2/consolefix/1.0.0" --pack "$2/trackfix/1.0.0" \
	test "$d/tests" --out "$d/out" --fail-on-skip' "$sdk" "$sm" "$PWD/build/packs"
echo done >> "$out"
```

- [ ] **The push**: after Task 15's review has no open `weaker` or `lost` line and every gate line is `0`, the
  controller pushes P1's tip first if it was not pushed (its `build.yml` run dispatched by hand and green on every
  platform), then P2's; `build.yml` is dispatched by hand on P2's tip and must be green on every platform
  (`mesen-downstream` included, on the unchanged pin). Both runs are recorded in `.superpowers/part6/gate-c1-ci.txt`.

## Gate C6-1

Every line of `gate-c1-local.txt` exits 0; `build.yml` green on P1's and P2's tips; the coverage review has no open
`weaker` or `lost` line. Then 6c-2 may pin its `sdk.json` to P2's tip.

## Open questions

- Facts settled by running, not reading, each task saying what to do either way: whether the real store warns more than
  the mock did for a refused `sms-sync` config (Task 9), and whether the second run of the trackfix fuzz finds anything
  (Task 5; a finding is triaged and reported, never silenced).

## 6c-1 additions (for `.superpowers/part6/implementer-rules.md`)

```markdown
## 6c-1 additions

- Run a full `./build.sh` once before your first verify: the tree's build may predate your task's base.
- smsggdj's test/cli and test/parity files import only `retroplug-cli`, `pack:smsggdj/*` and their flat siblings
  (`./name.js`); no `@retroplug/*` and no path into RetroPlug's tree (type imports included). A helper may
  `declare const tjs` for its env or a child process. A file of the pack (pack.json, package.json, a record, a golden)
  is read relative to the pack's folder, so the leg runs from packages/smsggdj; ROMs come from `-- --roms <dir>`.
- Run smsggdj's leg by hand as the plan's "Global rules" say; `pnpm test:cli-ts` and `pnpm test:cli-ts:packs` run it as
  section 9d. The test/parity folder runs with `RETROPLUG_DETERMINISTIC=1`.
- The goldens that move (`baseline/sync-sms.json`, `golden/render-baseline.json`) are copied byte for byte and must pass
  unchanged; a re-record is a finding to report, not a fix. `packages/smsggdj/test/cli/recorded-menu.json` is recorded
  only with `RP_SMSGGDJ_MENU_UPDATE=1` in Task 9, and held to the old record by `.superpowers/part6/c1-compare-menu.mjs`
  before it is committed.
- trackfix's new bytes (battery 26, the note byte's bit 7) are written by tests, never by the fixture core: no C++ of
  the console fixture changes in 6c-1.
- No old smsggdj test is deleted until each of its cases has a home in the plan's mapping table that ran green; a case
  ported weaker than it was is named in your report.
- No `RP_API_LEVEL` change, no `packages/mesen` change, no edit of `.github/workflows/pack-index-live.yml`; `build.yml`
  is edited in Task 12 alone.
- Every edit to a tracked file is made with the Edit or Write tool (a `cp` or `git mv` that creates a file is a byte
  copy, allowed where the plan names it; a record or golden is rewritten only by its own recorder under the variable the
  task names). Never `pkill`/`killall` by pattern: kill only a pid you started.
```
