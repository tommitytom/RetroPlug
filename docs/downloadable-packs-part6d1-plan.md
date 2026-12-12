# Downloadable packs part 6d-1: risa readied to move. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** everything risa's move (6d-2) needs is in RetroPlug, none of RetroPlug's own coverage leaves with it, and
none of risa's own data stays in the tree. The shell paths only risa's tests held move onto the fixtures (trackfix's
unsupported build, a pack-registered kit format reaching `compileKitFormat`, the slot re-assembly, the CLI tool order,
the views-half toggle); the SDK declares the kit compile and the offline runner it runs on; the halves tool pins its
TypeScript options for every half; `retroplug-cli render` gains `--role` and `--pull-ms`, so risa's render cases move
whole; the shell's own tests stop naming risa's real songs. risa's tests are rewritten SDK-only into
`packages/risa/test/cli/` and `test/parity/` (importing `retroplug-cli`, `pack:risa/*` and their flat siblings), run by
RetroPlug's CLI tier in both modes from the pack's folder: the public set everywhere, and the cases that need a risa
ROM or a risa-written save (an "oracle" case) only where the local resources tree is, each such file allowed its
counted skips. The real save data (three batteries, risa's tool output, a song
record, five goldens, one menu record) leaves the tree as plain files in `/workspaces/resources/roms/risa/fixtures/`;
then the old copies are deleted. The pack gains its cart rule (the iNES header bytes risa's releases share), its
`retroplug.requires` and a LICENSE.

**Architecture:**
- **Synthetic saves, written by the pack's own codec.** `makeEmptySave`, `writeRecord`, `encodeRecord`,
  `readWorking(initWorkingDefaults())` and `writeWorking` build every battery a structural case needs (a current
  catalog with a working song, a legacy catalog, a lone record, the 65 KB `.srm` container), in a flat test helper
  (`saves.ts`). Each stand-in's records are at the record version the real save's were (3 for the legacy five, 5 for
  the others) and carry a pre-v4 DMC instrument, so `decodeRecord`'s version gates and both of `migrateInstruments`'
  upgrades still run in every CI run. Song names are invented (`ALPHA` to `ECHO`, `MYSONG`, `EXTRA`); no byte, name or
  value of a real save is written into a tracked file.
- **An oracle case reads risa's bytes at run time.** A case whose subject is "byte-identical to what risa itself
  wrote" keeps every assertion and reads its input and its expected values from `<resources>/roms/risa/fixtures/`
  through `rig.ts`'s `resource()`, which skips (counted) when the run names no resources tree or the file is absent.
  The same helper serves the released ROMs (`<resources>/roms/risa/risa-v2.x/`); the snapshot's local build
  (`__RISA_SRC__`) is retired.
- **The menu, role and asset cases run on a real session.** A full-size synthetic risa image boots on Mesen, so the
  SDK's `menuModel`, the store's role configs and `readMemory(id, MemoryRegion.Rom)` / `Vram` hold what the
  mock-backend tests held, ROM-free. The image's fixed bank carries a `JMP` loop and the three vectors, so its CPU idles
  deterministically rather than running power-on RAM.
- **The render's last two knobs reach the CLI.** The render job already carries a role list and a pull size
  (`cli/sessions/render.ts:44` sends the whole `RenderOpts`; `src/render/worker.ts:43`, `:45`;
  `src/render/render.ts:215-253`, `:691`); only `cli/renderArgs.ts` set neither. Two additive flags close that, so the
  render golden (its NTSC region row included), the region case and the pull-size case move whole.
- **Move, prove, then delete.** The shell gains its cases first (P1); risa's SDK-only tests land and run green in both
  CLI modes while the old copies still run; the last code task deletes the old copies, the real data and their
  runner hooks, and leaves `carts.risa` with the Reaper author's two files.

**Tech Stack:** TypeScript (the pure, native, UI and CLI tiers, the SDK, the halves tool), Node 22+ (the runners and
the scratch scripts), Bash (`tools/run-cli-ts-tests.sh`), the pack SDK. No C++ changes. Revised after the
independent review (`.superpowers/part6/plan-review-6d1.md`, r1).

---

## Where this sits

[The part 6 design](downloadable-packs-part6-design.md) section 8, "Decided after the 6d survey"; this is 6d-1. 6c is
built and pushed (`feature/modularize` at `7756a2f79`, docs only since `bc374d189`). The survey is
`.superpowers/part6/survey-6d.md`. Every file:line here was read at `7756a2f79` on 2026-12-12.

**Verified by running (2026-12-12, scratch under `.superpowers/part6/d1-*`), not only by reading:**
- **The halves pin changes no in-tree pack's bytes and closes the class-field trap.** `.superpowers/part6/d1-halves/`
  built every in-tree pack the tool builds (mesen, consolefix, consolefix-cart, trackfix, risa, tsfix, tsfix-kind,
  tsfix-proto, tsfix-render, approach-c) with the tool as it is and again under `pin.cjs`, a `node --require` preload
  that hands the tool an esbuild whose `build()` adds `tsconfigRaw: tsOptions()` to any build naming none (22 builds,
  exactly the app, consoles, ui, views, cli and placer builds): `diff -r` of the two trees is empty for all ten. risa's
  package copied out of the tree (no tsconfig above it) and again under a cart repo's ES2022 tsconfig differs from the
  in-tree build before the pin (21 `__publicField` lines) and equals it after, path comments aside.
- **The extraction reproduces the embedded bytes.** `.superpowers/part6/d1-extract-risa-fixtures.mjs` (written while
  planning, untracked) reads the three fixture files at a commit through `git show` and writes the nine base64 entries
  as `<key>.bin`, the five goldens and the record generator: each `.bin` equals what the tracked TS decoders
  (`savBytes`, `opBytes`, `recordBytes`, bundled and run) produce, byte for byte; `multi_legacy.bin` equals the
  snapshot's `test_save_corruption_fixture.sav` and `legacy_4xtreme.bin` its `infu-4xtreme.srm`; `--check` passes.
- **Synthetic saves round-trip through the pack's codec** (`.superpowers/part6/d1-synth/synth.ts`, 23 checks, exit 0):
  a synthetic v7 record through `encodeRecord(decodeRecord())` and `readWorking(writeWorking())`; a current five-song
  catalog and a legacy one (the RSAV header written at 0x6000 with version 1, records by `writeRecord(...,
  LEGACY_LAYOUT)`), each chosen as its layout and listed in order; delete, move, add and replace on the legacy one;
  `songRecordBytes` and a re-add; `loadSongToWorkingInSav` (null on legacy; banks 0 to 3 the expanded record but the
  link byte, banks 4 to 7 untouched, linked, not dirty); an unsaved working song promoted by `saveWorkingToCatalog`;
  `importSongsFromSav` of two songs; `risaSongCatalog.list`; and a 65 KB `.srm` container normalizing to the same image.
- **A resources-gated SDK test skips and counts as Mesen's do** (`.superpowers/part6/d1-probe`, this tree's CLI, Mesen
  0.2.0 and the in-tree risa pack): with no `--resources`, two gated cases skip and `--fail-on-skip` fails (exit 1);
  `--allow-skip gated=2` passes, `gated=1` fails; with `-- --resources <tree>` all three pass with no skip; a
  `--resources` naming an empty folder skips the same two. `import("pack:risa/app")` loads in a CLI test.
- **The risa menu and assets role hold on a real session over synthetic images** (`.superpowers/part6/d1-menu`):
  `risaRom()` padded to a full-size image (0x88010 bytes) boots on Mesen with roles `mesen, nes-n8-midi, risa,
  risa-assets`; with a synthetic legacy battery staged as its `.sav`, `menuModel(s).instance(id)` lists `[0] ALPHA` to
  `[4] ECHO` under `risa-songs`; the same image with `RISA V9.9.9` composes `inst-risa` as the disabled action `Risa
  (Unsupported Version)`; `risaRomFull()` with a synthetic current battery whose working song is unlinked shows
  `risa-song-working` `[working] MYSONG (unsaved)`; and a `risa-assets` theme override followed by `reset(id)` boots a
  ROM whose `readMemory(id, MemoryRegion.Rom)` (the 512 KB PRG) differs from the file's in exactly the slot's 10
  theme bytes (from PRG 0x7e014). A `setRoleConfig` alone does not rebuild with the fold; the reset does. On Mesen's
  NES, `readMemory(id, MemoryRegion.Vram)` is the 32 KB CHR ROM (the image's CHR slot 1 found at 0x2000), so the
  booted image is the file's header, `Rom` and `Vram`.
- The old `risa` menu record (`recorded-matrix-carts.json`) is a fresh cart's tree (`(no saved songs)`); neither
  record's `inst-risa` subtree holds a cycler, and both records' `dialogs` are `{}`.
- **The version-faithful stand-ins** (`.superpowers/part6/d1-synth/synth2.ts`, 14 checks, exit 0): `songModel` with a
  pulse and a DMC instrument round-trips at every record version 2 to 7; the legacy five at v3 list as such and take
  delete, move and add; a v3 record's DMC kit index moves from byte 7 to 10 on expansion; a v5 `currentOne` lists v5,
  loads clean; a v3 record in a current catalog loads clean; import and promotion work on them.
- **The rule test's headers** (`.superpowers/part6/d1-names/hdr.ts`): the released ROMs' bytes 0 to 12 (`od`) are
  `4e45531a200453080000a0000X`, X 00 for NTSC and 01 for PAL (0.9.1: byte 5 `01`), and each header Task 7's rule test
  writes gets the answer the test expects from `isRisaRomHeader` and from the rule's bytes.
- **The song names risa's real saves hold** (listed from the local batteries with the pack's codec, `d1-names/`):
  `4XTREME BLUMARBL DBZ DBZ2-F ECOLISOL FUNK0 HEVY HOU HOU8 LETGO`, and the record's `RAVER`; outside the files 6d-1
  deletes, four tracked files still name some (`test/menu/song-import.test.ts`, `test/tracker/saveWorking.test.ts`,
  `ui/screens/menu/menuDefs.ts:1007`, `packages/tracker/ts/songCatalog.ts:113`).
- **The extraction refuses to replace another file**: a target folder holding a different file of one of its names
  exits 2 naming it and writes nothing; `--force` replaces; a rerun over its own output is idempotent.
- **Verified by the review's runs** (`.superpowers/part6/rv6d1/`): the pack's codec writes records at every version 2
  to 7 that round-trip byte for byte, a legacy v3 catalog lists, and a v5 record in a current catalog loads to working
  (`vprobe.ts`); a CLI test's `s.backend` carries `offlineRun` (`runner-tests`).
- **The pre-pin tool is staged**: `.superpowers/part6/sdk-gatec2` is an SDK of `e95873b48`, whose
  `tools/build-pack-halves.mjs`, `tools/ts-options.js` and `scripts/lib/contracts.mjs` equal `7756a2f79`'s, so the gate
  builds smsggdj's (at its pin, `/workspaces/RetroPlug-smsggdj` at `8e86833`) and Mesen's halves with the old and the
  new tool.

**The local build may be stale**: every implementer's first verify runs after a full `./build.sh`.

## Not in 6d-1 (6d-2's)

- Creating `tommitytom/RetroPlug-risa`, moving the folder, its CI, `sdk.json`/`mesen.json`/`tools/ci.sh`, its release,
  the index entry, `risa-downstream`, `.github/downstream/risa.json`, the live workflow's `pack for-rom` step,
  `pack.json`'s `source`, the README and its attribution of risa's author.
- Deleting `packages/risa`, the Reaper `risa-sync` leg (`tools/author-risa-rplg.js`, `test-native/author-risa-rplg.ts`,
  `test-native/risaSyncSong.ts`, `tools/reaper-risa-author.lua`, the suite's entries, `reaper:risa-sync(-author)`), the
  generic cart machinery (`cartTests.mjs`, the runners' routing, `_rp_cart_packages`, `test/_cartPackages.ts`),
  `no-cart-literals.test.ts`'s `CART_PACKS` (risa stays there while its package is in the tree; 6d-2 freezes it in
  `DEPARTED_CARTS`), `gen-risa-symbols.mjs` (it moves to the cart as `tools/gen-symbols.mjs`), the package's `exports`
  map (only `./testFixtures` goes here), `packages/retroplug/package.json`'s `@retroplug/risa` devDependency,
  `retroplug-risa-pack(-archive)` in `test:cli-ts(:packs)` (the new leg needs the pack) and in `packages/native`'s
  `retroplug-cli-packs` dependencies, and `test/script/shared-modules.test.ts:141`.
- AGENTS.md: a rule for risa's ROM-gated goldens (who re-runs them, when) comes with 6d-2's downstream pin rule.
- **A known coverage gap, between the P2 push and 6d-2's cart CI**, three groups that ran on all four CI platforms
  (linux x64, linux arm64, macOS, Windows through `test.bat`) and whose SDK-only homes run in the CLI tier, which CI
  runs on the linux x64 job alone (`build.yml:141-155`):
  - risa's own pure tests (`packages/risa/ts/test`, 14 files, 112 cases) in `pnpm test`;
  - the 20 shell pure-tier risa files `carts.risa.ts` lists (92 call sites: menu/risa's 21, risa-working-song's 11,
    asset-file-actions' 10, risa-assets' 8 and the rest) in `pnpm test`;
  - 7 native-tier cases in `pnpm test:native` (`build.yml:112`, `:363`, `:569`): risa-kit `:38` and `:96`,
    risa-kit-parity's two, the two parity groups' "the baseline holds only these cases", and risa-render-baseline's
    "the matrix is the golden's" (Task 2's trackfix-kit keeps the shell's half of risa-kit on every platform).

  Until 6d-2's cart CI, which tests on all four, they run on linux x64 only. 6c-1 had the same kind of gap, accepted by
  the user; Task 15 records all three groups in the design doc and Task 17 in the gate's notes, so the user's
  acceptance is of the whole gap.
- **Nothing that needs a risa ROM or a risa-written save runs in any CI, before or after** (no RetroPlug CI has ever had
  a risa ROM). The cart's goldens are exact only on a by-hand run with the resources tree on `linux-x64-gnu13`
  (Task 17's gate runs it).

## Global rules

Every implementer reads `.superpowers/part6/implementer-rules.md` first (Task 0 appends this plan's "6d-1 additions",
the last section here). Each task is one commit, made by the implementer, staging files by name, with the message the
task gives and no attribution. Comments and docs wrap at 120 columns, use no em dash, and never say "step N" or
"Task N". No Python, ever: risa's `migrate_legacy_sav.py` is never run, and `gen-risa-record-fixtures.mjs` (which runs
it) is never run either. No binary is committed. No `RP_API_LEVEL` change and no `packages/mesen` change. A task that
deletes or moves a path a doc links to fixes the link in the same commit (`pnpm check:docs` in its verify).

**risa's leg, by hand** (from Task 7 on; Task 0 writes both scripts, untracked):

```bash
cmake --build build --target retroplug-cli retroplug-risa-pack -j"$(nproc)"
.superpowers/part6/d1-risa-leg.sh public          # as CI runs it: no resources, each gated file its allowed skips
.superpowers/part6/d1-risa-leg.sh full            # the resources tree, no skip allowed, test/parity exact
.superpowers/part6/d1-risa-leg.sh public catalog  # test/cli filtered to one file (folder-relative, no .test.ts)
.superpowers/part6/d1-tc.sh [--restage]           # ts/, test/cli and test/parity typechecked against a staged SDK
```

`public` and `full` read the allowed-skip lists from `tools/run-cli-ts-tests.sh` (`RISA_CLI_SKIPS`,
`RISA_PARITY_SKIPS`), the one place they live. A file filter applies to `test/cli` only.

**The porting rules** (Tasks 8 to 13):
- `@retroplug/testing` and `@retroplug/testing/rig` become `retroplug-cli`; `@retroplug/risa/*` and the package's
  `../risaSav`-style relative imports become one top-level `const { ... } = await app();` after the `retroplug-cli`
  import (`app` from `./rig.js`); a views or ui half export is `await viewsHalf()` / `await uiHalf()`; a protocol node
  comes from `await protocolNodes()`; `../systems/cartFixtures` and `../fixtures` (the ROM builders) become
  `./fixtures.js`; a type from `@retroplug/*` becomes a local `type` (or `any` where it only named a stand-in's shape).
- **The saves**: `savBytes("v2_blumarbl")` becomes `currentOne()`, `savBytes("multi_legacy")` `legacyFive()`,
  `savBytes("legacy_4xtreme")` `legacyOne()`, `opBytes("xtreme_record")` `extraRecord()` (all `./saves.js`). Where the
  old case passed the raw fixture (66560 bytes, a 65 KB `.srm`) rather than its normalized image, the port passes
  `srm(...)` of the stand-in. Names follow the stand-in: the five-song legacy catalog's become `ALPHA, BRAVO, CHARLIE,
  DELTA, ECHO` in catalog order, the current battery's song `MYSONG`, the lone record's `EXTRA`. A length, version or
  byte the old case wrote as a literal of the real save becomes the stand-in's own value, read from it
  (`recordBytesAt(...).length`, `listSongs(...)[i].version`): never a guess, never the real save's value. The
  stand-ins' records are at the real saves' versions (3 and 5), so a version literal usually stays what it was; a
  model read back through `readWorking` is v7, as `working.test.ts:99` asserts.
- **An oracle case** (the mapping table marks each "or") goes to `oracle.test.ts` with its name and every assertion,
  its bytes read by `oracleFile(s, "<key>.bin")` and its goldens by `oracleJson(s, "golden/<name>.json")`. A literal
  the old case wrote from the real save (a song name, a version, a length, a names list) is read from the golden or
  derived from the input's own listing at run time (`names(input)` with the op's effect applied), so the file states
  no risa data.
- `createRealBackend()` / `createAudioDriver()` become one `const s = bootSession()` per file (`s.backend`, `s.audio`);
  `directGraph()` becomes `new DirectGraph(s.backend, s.project.graph)`; a `MockBackend` + `composeAppStores` +
  `buildInstanceMenu` case becomes the real session's stores and `await menuModel(s)`, the ROM staged with `stage()`
  and booted with `s.project.systems.addSystem`, its battery a `.sav` staged beside it before the boot (or
  `loadRom(path, { explicitSav })`); `be.setSram(id, x)` on the mock becomes that staged `.sav`; `be.lastBoot()` reads
  become `s.backend.readSram(id)`, or the booted image: the file's 16-byte header, then `s.backend.readMemory(id,
  MemoryRegion.Rom)` (the PRG) and `readMemory(id, MemoryRegion.Vram)` (on Mesen's NES, the CHR ROM).
  A store edit that the mock rebuilt with `reloadSystem` is followed by `s.project.systems.reset(id)` (its returned id).
- `__RISA_SRC__ + "/build/risa-pal.nes"` becomes `releasedRom(s, "2.2.1")`; a `__RESOURCES_DIR__` path becomes
  `resource(s, "<the same relative path>")`; the snapshot's `website/play/demos/hevander.srm` becomes
  `resource(s, "roms/risa/hevander.srm")`. The `if (!be.fileExists(...)) skip(...)` lines go (the helper skips). A
  value the old case measured on the snapshot's local build (a length, a decoded field, a duration) is re-measured
  once on the released ROM: equal, it stays; different, the task reports both values and the new one is used (the
  release is what the cart's users run). Either way the data rule below decides what may stay a literal.
- **The data rule** (the implementer rules repeat it word for word): no tracked file takes a byte of risa's saves,
  ROMs or source snapshot, nor a song name one of them holds (the list in Where this sits). A test that loads such a
  save reads the name it asserts from that save at run time (`listSongs(battery)[0].name`, or the golden row
  `oracleJson` reads), and an identifier or comment that spelled one becomes neutral (`LETGO` becomes `SYNC_BATTERY`,
  "Play LETGO" becomes "play the song"). A value measured by booting or rendering them (a render length such as
  `ECOLI_PAL_MS = 59000`, the hff window 55000 to 63000, a hash, an RMS) is derived, not risa data, and may stay a
  literal in a gated test, as the render golden's hashes do; Task 16 asks the user once to confirm that. A file name
  of the resources tree in a path is fine.
- The render library (`runRenderJob`, `renderCase`) becomes the CLI spawned as a child (`cli(["render", ...])` from
  `./rig.js`, which calls `keepAlive()` first); a decoded WAV becomes `wavSamples(bytes)`. A spec's `roles` become
  `--role <kind>.<field>=<value>` flags and its `pullMs` `--pull-ms <n>` (Task 6b); a result the old case read off the
  job (`hff`, `lengthMs`) is read off the child's `length: N ms (... frames ...) hff:<bool>` line
  (`src/render/render.ts:823`).
- Every system a case builds is removed once read (`s.project.systems.removeSystem(id)`, or `graph.remove(id)`).
- A case keeps its name in its new home unless the mapping table says otherwise. A case that cannot be expressed
  exactly is ported to its nearest SDK form and named in the report with why; a case the table does not name is a
  finding, not a drop.

## Decisions this plan makes

- **The data leaves as plain files, extracted at a commit.** The controller runs the untracked extraction script once,
  at Task 0's commit, into `/workspaces/resources/roms/risa/fixtures/` (a plain folder, never a repo): `<key>.bin` for
  `v2_blumarbl`, `legacy_4xtreme`, `multi_legacy`, `xtreme_record`, `del_multi_2`, `move_multi_0to3`,
  `append_multi_4x`, `replace_multi_1_4x` and `raver_v7`; `golden/<name>.json` for the five goldens; and
  `tools/gen-risa-record-fixtures.mjs`, a byte copy of the script that made `recordFixtures.ts` (never run: it invokes
  Python). Task 14 deletes the tracked copies. Git history is not rewritten. The script refuses to replace a different
  file already there (exit 2, naming it, nothing written) unless `--force`, writes each file through `<name>.tmp` and a
  rename, and Task 0 checks the folder is absent (or `--check` passes) before it writes.
- **The stand-ins are version-faithful.** `saves.ts` writes `legacyFive()`'s records at version 3, and `currentOne()`'s
  catalog record, `legacyOne()` and `extraRecord()` at version 5, the versions the real saves' goldens record, each
  with a pulse instrument and a DMC instrument whose kit index sits at byte 7. So a public case that expanded a real v3
  or v5 record (`load.test.ts:15`, `songOps-safety.test.ts:227`, `menu/risa.test.ts:180`, `:372`, risa-working-song)
  still takes `decodeRecord`'s pre-v6 phrase bitmap and pre-v5 aux-lane branches (`codec/record.ts:130-131`,
  `:154-171`) and `migrateInstruments`' pre-v4 DMC move and pre-v7 envelope upgrade (`codec/working.ts:155-157`) on
  every CI run. Two new public cases hold the codec at each version: every record version 2 to 7 round-trips through
  `encodeRecord` / `decodeRecord` byte for byte (`codec/record.ts:268`, `:408` encode the model's own version), and a
  pre-v4 DMC instrument's kit index moves to byte 10 on expansion.
- **The cart rule is the header bytes**: `[{ "extensions": [".nes"], "bytes": [{ "at": 0, "hex": "4e45531a" }, { "at":
  6, "hex": "5308" }, { "at": 10, "hex": "a0" }] }]`, a strict subset of `isRisaRomHeader` for real ROMs. The rule
  test is synthetic headers only, plus every released ROM when `--resources` is given (one gated case). Two documented
  edges, each asserted: a header with horizontal mirroring (byte 6 `0x52`) or volatile PRG-RAM (byte 10 `0xa7`) passes
  the detector and not the rule (the safe direction: the rule only suggests an install); and a bare 11 to 15 byte
  header matches the rule while the detector, which reads a whole 16-byte header, refuses it.
- **trackfix's unsupported build is its title `TRAKFIX0`.** The console refuses any ROM version byte but 1
  (`ConsoleFixture.cpp:450`), and a trackfix ROM's title is its build marker (the provider matches the `TRAKFIX`
  prefix), as risa's `RISA V` marker is risa's. `isVersionSupported` answers false for `TRAKFIX0` alone; no existing
  test uses that title.
- **trackfix registers tracker's DMC format under its own id** (`nesDmcKitFormat("trackfix")`, as risa and BlipToaster
  did): the shell then holds a pack-registered format reaching `compileKitFormat`, risa-kit's slot re-assembly on the
  real engine, and (in `build-pack-halves.test.ts`) the PACK_IMPORTS externals `dsp/kitJobs` and `dsp/chain` in a real
  built half, which only risa's halves held. `n8/bridge` as an external of a real half is held by approach C in
  `mesen-downstream` alone after 6d-1 (thinned, named).
- **The SDK declares the kit compile and the runner it runs on**: `AudioDriver.compileKitFormat<S>(id, spec):
  Promise<KitCompileResult>` (what a pack's tool already calls, `cli/cliHost.ts:24`) and `Backend.offlineRun(request):
  OfflineRunHandle` with the offline job's request, result and handle types (`packages/core/ts/offlineJob.ts`,
  `src/offline.ts:163-169`; the real backend has it, `src/realBackend.ts:181`). Both additive (no `RP_API_LEVEL`
  change), both held by `sdkSurfaceCheck`. The runner is declared rather than reached through an `any` because the cart
  repo typechecks `test/` against the SDK. No `loadSram`: the ports use remove plus `loadRom(path, { explicitSav })`.
- **risa-kit-parity holds at full strength on one engine**: rp `kit-parity.test.ts` compiles each spec through
  `s.audio.compileKitFormat("risa", spec)` (risa's registered, dispatched format: stronger than the old direct call)
  and through the app half's re-exported `compileNesDmcKit(s.backend, spec)` (the session backend's `offlineRun` is
  the same shared queue, `src/realBackend.ts:150-153`, `:181`), compares the two banks on every host, then holds the
  bank to the kit-edges record. The scripted-runner case stays in rc `kit-format.test.ts` too.
- **`retroplug-cli render` gains `--role <kind>.<field>=<value>` and `--pull-ms <n>`** (Task 6b, P1): repeatable
  `--role`, the fields of one kind merged into one `{ kind, config }` in first-seen order, a value `JSON.parse`d when
  it is a JSON scalar (number, `true`, `false`, `null`, a quoted string) and kept as the raw string otherwise; `roles`
  and `pullMs` set only when given, so every existing render's `RenderOpts` is unchanged. Everything past the parser
  already carries both (Architecture). So the render golden moves whole (its NTSC row as `--role mesen.region=ntsc`),
  `risa-render-region` is held as written, the pull-size case moves (`--pull-ms`), and no render case is weaker.
  The flags are proven on the fixture console in CI (Task 6b's leg), without risa.
- **The shell's tests stop naming risa's songs** (Task 6c): the four tracked files that outlive 6d-1 and name a song a
  real risa save holds get invented names, no assertion changed but the names; the gate greps the tree outside `docs/`
  for every such name.
- **`build.yml`'s two CLI-tier steps gain `RP_KIT_GOLDEN_REQUIRE_TARGET: "1"`**, so the kit parity, which ran under it
  in the native tier, keeps its target guard in its new tier. The controller makes that edit inside Task 13 (the task
  that first needs it), in the same commit; an implementer does not edit `build.yml`.
- **The trackfix overlay toggle is added** (`test-ui/trackfix-overlay.test.ts`): today the views-half toggle runs in no
  CI at all (`overlay-actions.test.ts:17` skips without LSDj's ROM, `risa-overlay` without risa's), so a fixture-free
  trackfix case is coverage CI gains, at the cost of one small file.
- **The CLI tool order is a tsfix assertion** in `run-cli-ts-tests.sh` section 8: the index's command rows begin with
  the shell's six and end with `tsfix-hello`, the one pack tool on that path.
- **One oracle file.** The true oracle cases (15) live in `test/cli/oracle.test.ts`, one file in the allowed-skip list;
  a structural case that also had an oracle aspect is split: its structure on a synthetic save in the public file, its
  risa-written half in `oracle.test.ts` under the same name with " (risa's own bytes)" appended.
- **The allowed skips are one list per folder in `tools/run-cli-ts-tests.sh`**, `RISA_CLI_SKIPS` and
  `RISA_PARITY_SKIPS` (space-separated `<file>=<n>`), which section 9d and the by-hand script read. Fewer skips is never
  an error (`--allow-skip` caps), so a dev box with the resources tree runs more; a missing file under a given tree
  skips, which the full run (no allowance) fails.
- **The CLI tier hands `--resources` when the tree holds `roms/risa`** (`RETROPLUG_RESOURCES_DIR`, else
  `../resources`, as `run-native-tests.mjs:119`), so a plain `pnpm test:cli-ts` here runs nearly everything, and CI
  (no tree) the public set. The gate also runs the tier with an empty resources folder, as CI does.
- **No ROM and no `test/roms` in the package**: synthetic images are built in test code (`fixtures.ts`), the released
  ROMs read from the resources tree.
- **Goldens move byte for byte** (`parity/baseline/risa.json`, `blocks-tiny-risa.json`, the whole render golden,
  kit-edges' two `nes-dmc` rows), re-recorded only by their own recorders and only if a task's run proves the
  release-ROM port differs, which is reported, not committed silently. The render golden's blumarbl rows are hashes of
  audio rendered from a snapshot-derived save: derived values, public by the survey's verdict (survey :685-686) and
  the data rule (Global rules), which also keeps measured lengths and windows as literals; Task 16 asks the user once,
  one question for both, and records the answer.
- **The menu record is re-recorded on the synthetic catalog** (`test/cli/recorded-menu.json`, `inst-risa` subtrees
  only, cases `risa` and `risa-songs`), held by `.superpowers/part6/d1-compare-menu.mjs` to the old record's subtrees
  with each song row's name mapped by its index to the stand-in's.
- **The synthetic images idle in a loop**: `withBootLoop(rom)` writes `JMP $FF00` at PRG 0x7FF00 and points the NMI,
  reset and IRQ vectors there (MMC5 maps the last 8 KB bank at `$E000` at power-on), clear of the theme table at the
  bank's start; `risaRomBoot()` and every staged `risaRomFull()` a case boots carry it. A CPU running power-on RAM
  (random unless `RETROPLUG_DETERMINISTIC`) could write the battery the menu cases compare exactly.
- **`pack.json` keeps `source`** (6d-2 changes it); **`retroplug.requires`** names `@retroplug/core`, `dsp`, `n8`,
  `tracker` and `ui`; the `@retroplug/testing` devDependency goes with `ts/test`; `./testFixtures` leaves the exports.
- **The LICENSE is RetroPlug's own MIT text** (`cp LICENSE packages/risa/LICENSE`): the pack's code, ported or not, is
  published under it with the user's permission from risa's author for the ported parts.
- **`packages/risa/types/test-env.d.ts`** (smsggdj's, with risa's name) is tracked now, so the tests typecheck against
  the SDK from the first task that writes one (`d1-tc.sh`), not only in 6d-2's CI.
- **`check-contract-types.mjs` typechecks `packages/risa/ts` out of tree in `pnpm typecheck`**, as 6c-1 did for
  smsggdj (`git show b5c7a8572 -- tools/check-contract-types.mjs`), once `risaRom.ts:20` imports `KitEffect` from
  `@retroplug/dsp/kitContract`.

## The push plan

| Push | Commits | Why |
|---|---|---|
| P1 | Tasks 1 to 6c | the halves pin, trackfix's kit format and unsupported build, the SDK's kit compile and runner, the CLI order, the overlay toggle, the render's `--role` and `--pull-ms`, the invented song names: each green on its own; CI proves them on every platform before anything moves |
| P2 | Tasks 7 to 15 | risa's tests, the deletions and the docs; after the coverage review (Task 16) and the gate (Task 17) |

The controller pushes; an implementer never does. `build.yml` is dispatched by hand.

---

## The mapping table

Every case of every risa-riding file and of `packages/risa/ts/test`, and where it lives after 6d-1. "rc" is
`packages/risa/test/cli/`, "rp" `packages/risa/test/parity/`, "or" `rc oracle.test.ts` (resources-gated). "Shell,
held" names a case that already holds the shell's half; "shell, new" one this plan adds (Tasks 1 to 6c). "Gated" means
the case reads a released ROM or a resources battery through `resource()` and skips without the tree. A cart case keeps
its old name unless the row gives one.

### The package's own tests (`packages/risa/ts/test`, pure tier today)

| Old case | New home |
|---|---|
| `kit.test.ts`, its 6 cases (`risaRomFull`) | rc `kit.test.ts`, same names, verbatim |
| `rom.test.ts`, its 7 cases | rc `rom.test.ts`, same names, verbatim |
| `runtime.test.ts`, its 8 cases | rc `runtime.test.ts`, same names, verbatim |
| `risaSync.test.ts`, its 14 cases (`NodeRig`) | rc `sync-node.test.ts`, same names, on `(await protocolNodes())[0]` and `pack.json`'s `provides.nodeTypes[0]` |
| `risa-sync-translator.test.ts`, 5 | rc `sync-translator.test.ts`, same names |
| `sync-locate.test.ts`, 5 | rc `sync-locate.test.ts`, same names |
| `ui-views.test.ts`, 3 | rc `ui-views.test.ts`, same names; `overlayView`, `risaDebug`, `risaDebugOverlay` from the views half's named exports |
| `renderHooks.test.ts:68` (v2_blumarbl) | rc `render-hooks.test.ts`, same name, on `currentOne()` |
| `renderHooks.test.ts:98`, `:109` | rc `render-hooks.test.ts`, same names |
| `load.test.ts:15`, `:36`, `:43`, `:49`, `:55` | rc `load.test.ts`, same names: `:15`, `:36` on `currentOne()`'s normalized image, `:43` on `srm(currentOne())`, `:49` on `srm(legacyFive())`, `:55` verbatim |
| `record.test.ts:63`, `:71`, `:76`, `:83` (RAVER v7 and blumarbl v5 against risa's own parser) | or, same names (`raver_v7.bin`, `v2_blumarbl.bin`, `golden/record_raver_v7.json`, `golden/record_blumarbl_v5.json`) |
| `record.test.ts:88`, `:93` (length mismatches) | rc `record.test.ts`, same names, on `extraRecord()` (v5); plus new "every record version 2 to 7 round-trips through encodeRecord/decodeRecord byte for byte" (a `songModel` per version: decoded at its version, re-encoded identical, expanded to a 32 KB working image) |
| `sav.test.ts:22`, `:47`, `:53` (listings against risa's analyzer goldens) | or, same names (names, versions, lengths read from the goldens) |
| `sav.test.ts:31` (workingSongInfo) | rc `sav.test.ts`, same name, on `currentOne()` (`{ name: "MYSONG", unsaved: false }`, then unlinked, then no magic) |
| `sav.test.ts:61` (chooseCatalogLayout per fixture) | rc `sav.test.ts`, same name, on `currentOne()` and `legacyOne()`; and or "chooseCatalogLayout picks current over legacy and the right region per fixture (risa's own bytes)" on the two real batteries |
| `sav.test.ts:68`, `:82`, `:94`, `:104` | rc `sav.test.ts`, same names, verbatim |
| `sav.test.ts:74` (container sizes; one line on the 65 KB+tail fixture) | rc `sav.test.ts`, same name, that line on `srm(currentOne())` |
| `working.test.ts:39` (RAVER round trip, byte for byte) | or, same name |
| `working.test.ts:45` | rc `working.test.ts`, same name, verbatim |
| `working.test.ts:56`, `:110`, `:145`, `:156`, `:170` (RAVER only as a base record) | rc `working.test.ts`, same names, on `songModel("MYSONG", 7)` (a record with settings, a song cell, a chain and a phrase row, which `:56` reads) |
| `working.test.ts:75` (v5 blumarbl instrument upgrade) | or, same name; and rc `working.test.ts` new "writeWorking upgrades a pre-v7 pulse instrument's envelope in place, every branch" (a model with `recordVersion` 5 and a pulse instrument per branch of `:83-96`: env 0, 8, below 8, above 8) and new "a pre-v4 DMC instrument's kit index moves to byte 10 on expansion" (a v3 `songModel`'s DMC instrument, expanded) |
| `songOps.test.ts:30`, `:36`, `:42`, `:48` (byte-identical to risa's tool) | or, same names (`multi_legacy.bin`, `xtreme_record.bin`, the four op outputs); the names after each op derived from the input's listing; and rc `song-ops.test.ts` four new "... (synthetic catalog)" twins asserting the names and a re-parse on `legacyFive()` / `extraRecord()` |
| `songOps.test.ts:54`, `:65`, `:72`, `:79`, `:87` | rc `song-ops.test.ts`, same names, on `legacyFive()` and `extraRecord()` (`:54`'s length is `CHARLIE`'s own record length) |
| `songOps.test.ts:93`, `:100` | rc `song-ops.test.ts`, same names, on `currentOne()` (`MYSONG`) |
| `songOps-safety.test.ts`, its 21 cases | rc `song-ops-safety.test.ts`, same names, each on the stand-ins of its old fixtures (a full catalog for `:161` built by `writeRecord` until it throws) |

### Pure tier (the shell's `-carts` and risa files)

| Old case | New home |
|---|---|
| `cli/cli-carts.test.ts:15` (the carts' tools follow the shell's and the packages') | shell, new: `run-cli-ts-tests.sh` section 8, the index's rows begin with the shell's six and end with the pack's tool (Task 5); cart: rc `cli-tools.test.ts` "the pack's tools close the index, risa-rom then n8-sync" (a spawned `--help`: the last two command rows) |
| `cli-carts:21`, `:31`, `:42` | rc `cli-tools.test.ts`, same names (prefix `cli carts:` dropped), over `(await import("pack:risa/cli")).default` and a spawned `--help`; `:31` against `rc recorded-help.json`, a byte copy of `test/cli/recorded-help-carts.json` |
| `controller/sync-latency-carts.test.ts:12` | rc `roles.test.ts` "risa-sync declares no host-latency hook" (`RISA_SYNC_ROLE.hostLatencyMs`); shell, held: `controller/sync-latency.test.ts` |
| `graph/build-graph-role-goldens-carts.test.ts:101` (the `rig/risa` golden) and `:111` (risa's node feeding `sys-1.bytes`) | not carried as a document (the SDK has no planned-document view; named); shell, held: `graph/build-graph-role-goldens.test.ts` (trackfix-sync placed per system, feeding its system's bytes); cart: rc `sync-node.test.ts` "its ports are the protocol entry package.json declares: one bytes output into its system", rc `roles.test.ts` "setPipeline places risa-sync as its node, leaving nothing out" (a booted synthetic image), and gated rc `dsp-risa-sync.test.ts` (the node as the sole clock) |
| `graph/protocol-nodes-carts.test.ts:22`, `:32` | rc `sync-node.test.ts` "its ports are the protocol entry package.json declares..." and "the protocol half defines rp.risa.sync alone, which risa-sync places"; shell, held: `graph/protocol-nodes.test.ts` |
| `hosts/battery-listing-risa.test.ts:10` | rc `catalog.test.ts`, same name, on `currentSave(["ALPHA","BRAVO"])` (rows from `risaIntegration.batteryListing`, header name and noun); and or, same name + " (risa's own bytes)" on `v2_blumarbl.bin`, the row's fields from its golden; shell, held: `hosts/battery-listing.test.ts` (the header and the rank) |
| `kit/kit-formats-risa.test.ts:16` (`kitFormats()` two entries; `"risa"` resolves) | shell, new: `test/kit/kit-formats-pack.test.ts` (a pack's registered format resolves by its own id, beside LSDj's, Task 2); cart: rc `kit-format.test.ts` "the pack registers tracker's DMC format under risa, and the driver dispatches it" (`app.default.kitFormats` is `[RISA_KIT_FORMAT]`, id `risa`, and `s.audio.compileKitFormat("risa", spec)` writes an 8 KB bank) |
| `kit-formats-risa:22` (an id two formats name is refused) | shell, held: `kit/kit-formats.test.ts:26` |
| `kit-formats-risa:70` (risa's compiler is the shared composition) | rc `kit-format.test.ts`, same name, verbatim over its scripted runner (`compileRisaKit`, `compileNesDmcKit`, `OfflineRunError` from the app half) |
| `menu/asset-file-actions-carts.test.ts`, its 10 cases (`${c.id}: ...` for risa) | rc `asset-files.test.ts`, the same 10 names with `risa: ` as the prefix, through `menuModel` on a staged `risaRomFull()` with `browse` answers; shell, held: `menu/asset-file-actions.test.ts` (trackfix) |
| `menu/recorded-trees-carts.test.ts`, `risa`: tree, cyclers, dialogs | rc `menu-recorded.test.ts` "risa: the inst-risa subtree is the recorded one" (on `risaRomBoot()`, no battery) and "risa: the inst-risa subtrees hold no cycler"; held to the old record by `d1-compare-menu.mjs`; no dialog case (both old records' `dialogs` are `{}`) |
| `recorded-trees-carts`, `risa-songs`: the same three | rc `menu-recorded.test.ts` "risa-songs: the inst-risa subtree is the recorded one" (on `risaRomBoot()` with `legacyFive()`); held by the compare script with the names mapped |
| `recorded-trees-carts`, "re-record" and "the cart records are exactly the cart cases" | rc `menu-recorded.test.ts` "the records are exactly the cases" (and its `RP_RISA_MENU_UPDATE=1` recorder) |
| `menu/risa.test.ts:85` | rc `menu.test.ts`, same name: a plain NES image composes no `inst-risa`; `risaRomBoot()` with `legacyFive()` lists `[0] ALPHA` to `[4] ECHO` after `Add...` |
| `menu/risa.test.ts:104` (`(Unsupported Version)`) | rc `menu.test.ts`, same name (`RISA V9.9.9`, the label `Risa (Unsupported Version)`, disabled); shell, new: `menu/trackfix.test.ts` "an unsupported trackfix build greys the submenu out as a disabled '(Unsupported Version)' row" (Task 4) |
| `menu/risa.test.ts:122` to `:211`, `:230` to `:295`, `:316` to `:386`, `:400`, `:414`, `:430` (19 cases) | rc `menu.test.ts`, same names, through `menuModel` (`select`, `confirm`, `browse`) on staged synthetic images and batteries (`legacyFive()` for `CATALOG()`, `currentOne()` and its unlinked or emptied forms for the working-song cases); an end-to-end assertion on the battery reads `s.backend.readSram` of the id the run result names; shell, held: `menu/song-guard.test.ts:59-167`, `menu/lsdj-songs.test.ts:85`, `tracker/live-sav.test.ts:62`, `menu/trackfix.test.ts:57-171` |
| `menu/rom-patch-risa.test.ts:36` | rc `rom-patch.test.ts`, same name: an inline theme override, `confirm` on `risa-patch-rom`, the `.nes` on disk read back and its theme decoded; shell, held: `menu/rom-patch.test.ts:170-334` |
| `menu/song-import-risa.test.ts:70` (isLsdjSav / isRisaSav) | risa half: rc `song-import.test.ts` "isRisaSav accepts its own save and rejects another console's and garbage" (`legacyFive()`, a 128 KB zero buffer, 16 bytes); LSDj half: shell, held: `menu/song-import.test.ts:84` (`isLsdjSav` rejects another console's save) |
| `song-import-risa:83` (LSDj's planImport rejects a risa save) | shell, held: `menu/song-import.test.ts:97` (LSDj's planImport rejects another console's save, "Not a valid LSDj save.") |
| `song-import-risa:96` ("Not a valid Risa save."; a source with no songs) | rc `song-import.test.ts`, same name, as the catalog's answers the modal composes: `risaSongCatalog.isValidSav` false for a non-risa save, `risaIntegration.label` `Risa`, and `list` of a 64 KB zero image empty; shell, held: `menu/song-import.test.ts:110` (the message composed from a tracker's label) |
| `song-import-risa:108` (applyImport appends the checked songs) | rc `song-import.test.ts`, same name: `risaSongCatalog.importSongs(legacyFive(), legacyFive(), [0, 2])` lists the five then `ALPHA`, `CHARLIE`; shell, held: `menu/song-import.test.ts:161` |
| `render/render-classify-risa.test.ts:50` | rc `render-hooks.test.ts`, same name: `RISA_RENDER.seedSong(legacyFive(), 0)` is null, `seedRefusal(0)` is the message, and a spawned `render` of `risaRomBoot()` with `legacyFive()` exits non-zero with that message on stderr and writes no WAV; shell, held: `render/render-classify.test.ts:250` (refused before any boot) |
| `render/risa-autodetect.test.ts:138`, `:160`, `:183` | held by composition (a line for Task 16's reviewer): the fixture-free end-to-end auto-detect over the render library with risa's probe becomes the shell's twins, `render/autodetect.test.ts:124`, `:149`, `:172` (trackfix), risa's probe unit, rc `render-hooks.test.ts:98`, and gated rc `render.test.ts` (HFF on the real core) |
| `risa/detect.test.ts:22`, `:29`, `:52`, `:61`, `:75` | rc `detect.test.ts`, same names; `:29` and `:75` through `RISA_ROM_PROVIDER({ platform, header })` itself; plus new "the provider's roles reach a booted system" (`risaRomBoot()` and its `RISA230` twin: `view().roles` kinds) |
| `script/build-pack-halves-carts.test.ts:50` | shell, new: `script/build-pack-halves.test.ts` "trackfix's app half imports the kit contracts and bundles the DMC helpers" (Task 2); cart: every half is imported by an rc file (app everywhere, protocol `sync-node`, ui `menu`, views `ui-views`, cli `cli-tools`); `n8/bridge` as an external of a real built half: thinned to approach C in `mesen-downstream` (named) |
| `system-settings/registry-carts.test.ts:37`, `:46` | rc `roles.test.ts` "the pack's roles are risa, risa-assets, risa-sync" (`app.default.roles`' kinds) and "a risa image's roles are Mesen's, the N8's, then risa's, and risa-sync only with the marker" (`view().roles` of `risaRomBoot()` and its `RISA230` twin); shell, held: `system-settings/registry.test.ts` |
| `registry-carts:65` (only risa-sync has a node) | rc `sync-node.test.ts` "the protocol half defines rp.risa.sync alone, which risa-sync places" (`package.json`'s `protocol.roles`) |
| `systems/risa-assets.test.ts`, its 8 cases | rc `assets-role.test.ts`, same names: `setRoleConfig(id, "risa-assets", ...)` then `reset(id)` on a staged `risaRomFull()`; "constructs with no romBytes" becomes the booted image equal to the file's; an applied override is read from the booted image (the file's header, `readMemory(id, MemoryRegion.Rom)`, the PRG, and `MemoryRegion.Vram`, the CHR) decoded through `RisaRom`; a skipped override leaves the booted image equal to the file's; shell, held: `systems/lsdj-assets.test.ts` |
| `systems/store-graph-carts.test.ts:88` (its `risa-sync` half) | rc `roles.test.ts` "whatever a loaded project stores for risa-sync, its node is handed settings it accepts" (smsggdj's form: per stored config, `adopt` inside a local `warned()`, the repaired config one `risaSyncNode.parseSettings` takes unchanged, `systemCount()` 1, removed); shell, held: `systems/store-graph.test.ts:805`, `:1017` |
| `tracker/risa-catalogs.test.ts:17` | rc `catalog.test.ts`, same name: the menu model builds `risa-songs` for `risaRomBoot()` and no `inst-risa` for a plain NES; `risaSongCatalog.markerRole` and `risaAssetCatalog.markerRole` are `risa`; `risaIntegration.songs` and `.assets` are them (`toBe`); shell, held: `tracker/songCatalog.test.ts:11`, `fixtures-console/trackfix-catalog.test.ts:45` |
| `risa-catalogs:29`, `:65` | rc `catalog.test.ts`, same names, verbatim on `risaRomFull()` |
| `risa-catalogs:41`, `:51` | rc `catalog.test.ts`, same names, on `currentOne()` |
| `tracker/risa-working-song.test.ts`, its 11 cases | rc `catalog.test.ts`, same names, on the stand-ins (`workingSongTargets` from the app half); `:88`'s legacy catalog `legacyFive()`, `:158`'s legacy answer `legacyOne()` |

### Native tier

| Old case | New home |
|---|---|
| `dsp-risa-sync.test.ts:31`, `:73` (2.3.0 + let_go) | rc `dsp-risa-sync.test.ts`, gated, same names; GUARD's negative control `graph.setPipeline(id, [])` |
| `dsp-risa-sync-grid.test.ts:57` | rc `dsp-risa-sync-grid.test.ts`, gated (the ROM), same name; its battery `buildRisaMetronomeSav()` from rc `risaSyncSong.ts` |
| `dsp-risa-sync-locate.test.ts:28`, `:99` | rc `dsp-risa-sync-locate.test.ts`, gated, same names |
| `risa-220-layout.test.ts:22`, `risa-230-layout.test.ts:25` | rc `layout-220.test.ts`, `layout-230.test.ts`, gated, same names (`loadRom` + `explicitSav`) |
| `risa-kit.test.ts:38`, `:96` | rc `kit-format.test.ts`, same names, through `s.audio.compileKitFormat("risa", ...)`; shell, new: `test-native/trackfix-kit.test.ts` (both properties on a pack-registered format, Task 2) |
| `risa-kit.test.ts:67`, `:131` | rc `kit-boot.test.ts`, gated (2.2.1 PAL), same names |
| `risa-kit-parity.test.ts:77`, `:99` | rp `kit-parity.test.ts`, same names, every assertion: `s.audio.compileKitFormat("risa", ...)` against `compileNesDmcKit(s.backend, ...)` (the app half's), bytes equal on every host, then rp `golden/kit-edges.json` (the two rows, verbatim) |
| `risa-load.test.ts:23` | rc `live-load.test.ts`, gated (2.2.1 PAL + `v2_blumarbl.bin`), same name; `loadSram` becomes remove + `loadRom(path, { explicitSav })` |
| `risa-render-baseline.test.ts:77`, `:85` | rp `render-baseline.test.ts`, same names, all four cases (the NTSC row as `--role mesen.region=ntsc`); `:85` gated, each render a spawned `render` with `RETROPLUG_DETERMINISTIC=1` |
| `risa-render-baseline.test.ts:138` (pull) | rp `render-baseline.test.ts`, same name, gated: the pins case rendered at `--pull-ms 100`, `37` and `250`, each file's hash and size equal across the three |
| `risa-render.test.ts:22`, `:32`, `:73` | rc `render.test.ts`, gated, same names, spawned `render` (`--list-songs`, `--song-index`) on 2.2.1 PAL with `v2_blumarbl.bin` |
| `risa-render.test.ts:45`, `:57`, `:88` | shell, held: `ui-seam:343`, `render-classify:216`, `engine-run:161`/`:226`, `part-files:136`, `render-document:40`, `render-cases:106` |
| `risa-render-hff.test.ts:13` | rc `render.test.ts`, gated, same name, spawned `render` with `ecoli_soul.srm` |
| `risa-render-region.test.ts:22` | rc `render.test.ts`, same name, gated, as written: a spawned `render` of 2.2.1 PAL with `ecoli_soul.srm` and `--role mesen.region=ntsc`, `hff:true` and the length read off its `length:` line, the same ratio to the PAL length and the same tolerance |
| `risa-rom-cli.test.ts:39`, `:62`, `:78`, `:92`, `:117` | rc `rom-tool.test.ts`, same names, spawned `risa-rom` verbs on a staged `risaRomFull()`, every file-level assertion; the boots of `:39` and `:117`: rc `rom-tool-release.test.ts`, gated, same names on 2.2.1 PAL |
| `risa-rom.test.ts:20` | rc `rom-boot.test.ts`, gated, same name (`DirectGraph.add({ romBytes })`) |
| `risa-runtime.test.ts:20` | rc `runtime-live.test.ts`, gated, same name, `hevander.srm` of the resources tree |
| `risa-songs.test.ts:18` | rc `songs-live.test.ts`, gated, same name (2.2.1 PAL + `v2_blumarbl.bin`) |
| `risa-working-dirty.test.ts:15` | rc `working-dirty.test.ts`, gated on the three `.srm` (it never boots a ROM), same name |
| `parity/risa.test.ts` (2 cases + "the baseline holds only these cases") | rp `risa.test.ts`, same group and names, against rp `baseline/risa.json` (byte copy) |
| `parity/blocks-tiny-risa.test.ts` (3 cases + the baseline case) | rp `blocks-tiny-risa.test.ts`, same, against rp `baseline/blocks-tiny-risa.json` (byte copy) |

### UI tier

| Old case | New home |
|---|---|
| `test-ui/risa-overlay.test.ts:12` | shell, new: `test-ui/trackfix-overlay.test.ts` (hidden by default, one backtick shows it, a second hides it; Task 6); cart: rc `ui-views.test.ts` (the readout's lines, the toggle action) and gated rc `overlay-live.test.ts` "the overlay's readout names the version identified from the live PRG" (2.2.1 PAL booted, `overlayView`'s lines over its `readRam` and ROM hold `v2.2.1`) |

### New, with no old counterpart

- rc `rom-rules.test.ts`: the cart rule held to `isRisaRomHeader`.
- `tools/fixtures/ts-harness-console/tests/kit-format.test.ts`: the SDK's `compileKitFormat` on trackfix's format.
- `packages/retroplug/test/script/build-pack-halves.test.ts`: a pinned class-field build, and trackfix's kit externals.
- `packages/retroplug/test/cli/renderArgs.test.ts` and `run-cli-ts-tests.sh` section 6d: `render`'s `--role` and
  `--pull-ms` (Task 6b).

---

### Task 0: the plan, the rules, the scratch scripts and the extraction (controller)

- [ ] **Commit** this plan: `git add docs/downloadable-packs-part6d1-plan.md && git commit -m "docs: part 6d-1's plan"`.
  Call its hash `<base>` (the tree before this milestone, which Task 16's reviewer reads the old files at).
- [ ] **Append** the "6d-1 additions" section (the last section of this plan) to
  `.superpowers/part6/implementer-rules.md`.
- [ ] **Full build once**: `./build.sh` (exit 0).
- [ ] **The pre-pin SDK is there**: `.superpowers/part6/sdk-gatec2/retroplug-sdk.json` names commit `e95873b48`, and
  `git diff e95873b48 <base> -- tools/build-pack-halves.mjs tools/ts-options.js
  packages/retroplug/scripts/lib/contracts.mjs` prints nothing (the gate builds halves with it as the old tool).
- [ ] **The extraction** (writes outside the repo, commits nothing). First the folder: `ls
  /workspaces/resources/roms/risa/fixtures` fails (absent), or the `--check` line below exits 0 (it holds exactly the
  script's own files); anything else stops the task and is reported (never `--force` without the user). Then:

```bash
X=.superpowers/part6/d1-extract-risa-fixtures.mjs; F=/workspaces/resources/roms/risa/fixtures
node "$X" --rev <base> --out "$F"
node "$X" --rev <base> --out "$F" --check
```

  The write refuses (exit 2, nothing written) a target holding other bytes. The second prints `same` for 15 files
  and exits 0; `ls /workspaces/resources/roms/risa/fixtures` shows the nine
  `.bin`, `golden/` (five), `tools/` and `MANIFEST.txt`. Nothing under `/workspaces/resources` is a repo
  (`git -C /workspaces/resources rev-parse` fails): check, and stop if it is one.
- [ ] **The scratch scripts** (untracked, under `.superpowers/part6/`; `chmod +x`). `d1-tc.sh`:

```bash
#!/usr/bin/env bash
# risa's typecheck as its repo will run it (6d-1): ts/ and the tests (test/cli, test/parity, types/) against a pack SDK
# staged from this tree's build, copied out of the workspace so no node_modules link resolves a contract.
#   .superpowers/part6/d1-tc.sh [--restage]   (restage after a change to the SDK's declarations)
set -euo pipefail
cd /workspaces/cuttlefish
S="$PWD/.superpowers/part6"
sdk="$S/sdk-d1"
out="$S/d1-tc"
if [ "${1:-}" = --restage ] || [ ! -f "$sdk/retroplug-sdk.json" ]; then
	cmake --build build --target retroplug-sdk -j"$(nproc)"
	rm -rf "$sdk"
	RETROPLUG_SDK_ARCHIVE="$PWD/build/sdk/retroplug-sdk-linux-x64.tar.gz" packages/mesen/tools/fetch-sdk.sh "$sdk"
fi
rm -rf "$out"
mkdir -p "$out/pkg"
cp -r packages/risa/ts "$out/pkg/"
rm -rf "$out/pkg/ts/test"
for d in types test; do [ -d "packages/risa/$d" ] && cp -r "packages/risa/$d" "$out/pkg/"; done
node -e 'const [b, s, h] = process.argv.slice(1), p = require("path"), fs = require("fs");
const base = p.join(s, "types/tsconfig.json");
fs.writeFileSync(p.join(b, "tsconfig.json"), JSON.stringify({ extends: base, include: [p.join(h, "ts")] }));
fs.writeFileSync(p.join(b, "tsconfig.test.json"), JSON.stringify({ extends: base,
  compilerOptions: { module: "ES2022", target: "ES2022" },
  include: [p.join(h, "test/cli"), p.join(h, "test/parity"), p.join(h, "types")] }));' "$out" "$sdk" "$out/pkg"
node "$sdk/node_modules/typescript/bin/tsc" -p "$out/tsconfig.json"
echo "d1-tc: ts/ typechecks"
if [ -d "$out/pkg/test" ]; then
	node "$sdk/node_modules/typescript/bin/tsc" -p "$out/tsconfig.test.json"
	echo "d1-tc: the tests typecheck"
fi
```

  `d1-risa-leg.sh`:

```bash
#!/usr/bin/env bash
# risa's leg by hand (6d-1): from packages/risa, on this tree's retroplug-cli with Mesen beside it and the in-tree risa
# pack on the path, in a fresh home. `public` is CI's run: no resources tree, each gated file allowed the skips
# tools/run-cli-ts-tests.sh lists (RISA_CLI_SKIPS, RISA_PARITY_SKIPS). `full` hands the resources tree and allows no
# skip, test/parity exact (linux-x64-gnu13). A second argument filters test/cli to one file. RISA_RES names another
# resources tree for `full` (a mutation proof's altered copy); the default is /workspaces/resources.
#   [RISA_RES=<dir>] .superpowers/part6/d1-risa-leg.sh public|full [<file>]
set -uo pipefail
cd /workspaces/cuttlefish
mode="${1:?usage: d1-risa-leg.sh public|full [<file>]}"
filter="${2:-}"
eval "$(grep -E '^RISA_(CLI|PARITY)_SKIPS=' tools/run-cli-ts-tests.sh)"
version="$(node -p 'require("./packages/risa/pack.json").version')"
pack="$PWD/build/packs/risa/$version"
out="$PWD/.superpowers/part6/d1-leg-$mode"
rm -rf "$out"
mkdir -p "$out/home"
export RETROPLUG_PACKS_DIR="$out/home/packs" RETROPLUG_PACKS_CACHE_DIR="$out/home/cache"
export RETROPLUG_USER_CONFIG_DIR="$out/home/config"
cli="$PWD/build/bin/retroplug-cli"
allow=()
res=()
if [ "$mode" = public ]; then
	for a in ${RISA_CLI_SKIPS:-}; do allow+=(--allow-skip "$a"); done
else
	res=(-- --resources "${RISA_RES:-/workspaces/resources}")
fi
(cd packages/risa && "$cli" --pack "$pack" test test/cli ${filter:+"$filter"} --out "$out/cli" --fail-on-skip \
	${allow[@]+"${allow[@]}"} ${res[@]+"${res[@]}"}) >"$out/cli.log" 2>&1
c=$?
echo "test/cli: exit $c ($(grep -E '^(PASS|FAIL):' "$out/cli.log" | tail -1))"
[ -n "$filter" ] && exit $c
[ -d packages/risa/test/parity ] || exit $c
pallow=()
if [ "$mode" = public ]; then for a in ${RISA_PARITY_SKIPS:-}; do pallow+=(--allow-skip "$a"); done; fi
(cd packages/risa && RETROPLUG_DETERMINISTIC=1 RP_PARITY_REQUIRE_TARGET=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1 \
	RP_KIT_GOLDEN_REQUIRE_TARGET=1 "$cli" --pack "$pack" test test/parity --out "$out/parity" --fail-on-skip \
	${pallow[@]+"${pallow[@]}"} ${res[@]+"${res[@]}"}) >"$out/parity.log" 2>&1
p=$?
echo "test/parity: exit $p ($(grep -E '^(PASS|FAIL):' "$out/parity.log" | tail -1))"
[ $c = 0 ] && [ $p = 0 ]
```

  and `d1-compare-menu.mjs` (Task 11b runs it):

```js
// The new inst-risa records against the subtrees of the old whole-tree records (recorded-matrix-carts.json at <base>),
// key order aside, each song row's name mapped by its index to the synthetic catalog's.
//   node .superpowers/part6/d1-compare-menu.mjs <base>
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const base = process.argv[2];
const old = JSON.parse(execFileSync("git", ["show", `${base}:packages/retroplug/test/menu/recorded-matrix-carts.json`],
  { maxBuffer: 1 << 26 }).toString());
const now = JSON.parse(readFileSync("packages/risa/test/cli/recorded-menu.json", "utf8"));
const FIVE = ["ALPHA", "BRAVO", "CHARLIE", "DELTA", "ECHO"]; // saves.ts's legacy stand-in, in catalog order
const rename = (label) => label.replace(/^\[(\d+)\] .*$/, (m, i) => `[${i}] ${FIVE[Number(i)]}`);
const canon = (v) => Array.isArray(v) ? v.map(canon) : v && typeof v === "object"
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, k === "label" ? rename(v[k]) : canon(v[k])])) : v;
const find = (items, id) => {
  for (const i of items) { if (i.id === id) return i; const c = i.children && find(i.children, id); if (c) return c; }
};
const ids = (n, out = new Set()) => { out.add(n.id); for (const c of n.children ?? []) ids(c, out); return out; };
let ok = true;
for (const name of ["risa", "risa-songs"]) {
  const sub = find(old[name].tree, "inst-risa");
  const inSub = ids(sub);
  const tree = JSON.stringify(canon(sub)) === JSON.stringify(canon(now[name]?.tree));
  const rows = Object.keys(old[name].rows ?? {}).filter((id) => inSub.has(id)).length === 0;
  const dialogs = Object.keys(old[name].dialogs ?? {}).length === 0;
  console.log(`${name}: tree ${tree ? "same" : "DIFFERENT"}, rows ${rows ? "none in the subtree" : "SOME"}, ` +
    `old dialogs ${dialogs ? "empty" : "NOT EMPTY"}`);
  ok &&= tree && rows && dialogs;
}
process.exit(ok ? 0 : 1);
```

### Task 1: the halves tool pins its TypeScript options for every half

**Files:** modify `tools/build-pack-halves.mjs` (`:457`), `packages/retroplug/test/script/build-pack-halves.test.ts`.

The app, consoles, ui, views, cli and placer halves are bundled with no `tsconfigRaw` (`:457-475`), so esbuild reads
the nearest tsconfig.json: in the tree, `tsconfig.base.json`'s ES2020 (assignment semantics); out of the tree, a cart
repo's own (smsggdj's is ES2022) or none, which lowers class fields through `__publicField`. `tools/ts-options.js`'s
header already says every build names its options; these did not.

- [ ] **Before editing**, snapshot every in-tree pack's halves with the tool as it is (scratch, the planning run's
  list; `.superpowers/part6/d1-halves/run.sh` is the same loop with the preload):

```bash
R=/workspaces/cuttlefish; H=$R/.superpowers/part6/d1-t1
CF=packages/native/test/packs/console-fixture; CW=build/packs-console-fixture/pack-work
TS=packages/native/test/packs/ts-fixture
snap() { # snap <out root>: each in-tree pack's halves built by the tool as the tree holds it now
	for p in "mesen packages/mesen build/packages/mesen/pack-work/retroplug-mesen-pack.pack.json" \
		"consolefix $CF $CW/retroplug-consolefix-pack.pack.json" \
		"consolefix-cart $CF/cart $CW/retroplug-consolefix-cart-pack.pack.json" \
		"trackfix $CF/tracker $CW/retroplug-trackfix-pack.pack.json" \
		"risa packages/risa build/pack-work/retroplug-risa-pack.pack.json" \
		"tsfix $TS $TS/pack.json" \
		"tsfix-kind $TS/kinds $TS/kinds/pack.json" \
		"tsfix-proto $TS/protocol $TS/protocol/pack.json" \
		"tsfix-render $TS/render $TS/render/pack.json" \
		"approach-c tools/fixtures/approach-c-pack tools/fixtures/approach-c-pack/pack.json"; do
		set -- $p
		node "$R/tools/build-pack-halves.mjs" "$R/$2" "$1/$1" "$R/$3" || echo "BUILD FAILED: $1"
	done
}
rm -rf "$H" && mkdir -p "$H/before" "$H/after" && (cd "$H/before" && snap .)
```

  (If a template under `build/` is missing, `./build.sh` writes it.)
- [ ] **The pin**, in the `esbuild.build({...})` call at `:457`, after `target: "es2020",`:

```js
      // The TypeScript options are this build's own (tools/ts-options.js), as the protocol and kinds builds' are: with
      // none named, esbuild reads the nearest tsconfig.json, so a pack built out of RetroPlug's tree lowered its class
      // fields differently (a cart repo's ES2022 target is define semantics) and its bytes depended on that file.
      tsconfigRaw: tsOptions(),
```

- [ ] **Byte-identical, every pack**: `(cd "$H/after" && snap .)` (the `snap` above), then `diff -r "$H/before"
  "$H/after"` prints nothing. A difference stops the task and is reported, not explained away.
- [ ] **The regression case**, `build-pack-halves.test.ts`, after "Mesen's app half imports zod...":

```ts
test("a half's class fields lower as the tool's own TypeScript options say, whatever tsconfig is nearest", async () => {
  // A package whose own tsconfig asks for define semantics (ES2022, as a cart repo's may): the bundle still assigns
  // its fields in the constructor, as every half in the tree does (tools/ts-options.js), so a pack's bytes do not
  // depend on the tsconfig.json beside it.
  const app = [
    'import { definePackage } from "@retroplug/core/definePackage";',
    "export class Held {",
    "  kept = 1;",
    "  constructor(readonly rom: number) {}",
    "}",
    "export default definePackage({});",
  ].join("\n") + "\n";
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-fields-"));',
    'const pkg = path.join(work, "pkg");',
    'fs.mkdirSync(path.join(pkg, "ts"), { recursive: true });',
    'fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "fieldfix", private: true,',
    '  retroplug: { app: "ts/app.ts" } }));',
    'fs.writeFileSync(path.join(pkg, "tsconfig.json"), JSON.stringify({ compilerOptions: { target: "ES2022" } }));',
    `fs.writeFileSync(path.join(pkg, "ts/app.ts"), ${JSON.stringify(app)});`,
    'const template = path.join(work, "template.json");',
    'fs.writeFileSync(template, JSON.stringify({ id: "fieldfix", name: "x", version: "0.1.0", apiLevel: 0,',
    '  license: "MIT", source: "x", requires: { packs: [], platforms: [] },',
    '  provides: { platforms: [], nodeTypes: [], roles: [] }, halves: {} }));',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  await m.buildPackHalves({ packageDir: pkg, outDir: path.join(work, "v"), template });',
    '  const src = fs.readFileSync(path.join(work, "v/js/app.js"), "utf8");',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '  process.stdout.write(JSON.stringify({ defined: /__publicField/.test(src),',
    '    assigned: /this\\.rom = rom/.test(src) && /this\\.kept = 1/.test(src) }));',
    '}).catch((e) => { process.stderr.write(String(e && e.stack || e)); process.exit(1); });',
  ].join("\n");
  const run = await runNode(script);
  if (run.status !== 0) throw new Error(run.err);
  expect(JSON.parse(run.out)).toEqual({ defined: false, assigned: true });
});
```

  It fails with the pin removed (a scratch revert of the one line, restored): record that run in the report.
- [ ] **Verify** (exit 0 each): `pnpm test script/build-pack-halves`; `pnpm test script/`; `pnpm typecheck`;
  `cmake --build build --target retroplug-risa-pack retroplug-mesen-pack retroplug-trackfix-pack -j"$(nproc)"`;
  `pnpm test:cli-ts`; `pnpm test:cli-ts:packs`.
- [ ] **Commit:** `tools: the halves tool names its TypeScript options for every half, so a pack's bytes never depend on a tsconfig`

### Task 2: trackfix registers tracker's DMC kit format; the driver's dispatch and the slot re-assembly on it

**Files:**
- Create `packages/retroplug/test-native/trackfix-kit.test.ts`, `packages/retroplug/test/kit/kit-formats-pack.test.ts`.
- Modify `packages/native/test/packs/console-fixture/tracker/ts/app.ts`,
  `packages/native/test/packs/console-fixture/README.md` (trackfix's contributions),
  `packages/retroplug/scripts/run-native-tests.mjs` (`CONSOLE_FIXTURE_FILES`),
  `packages/retroplug/test/script/build-pack-halves.test.ts`.

Only risa's tests dispatch `compileKitFormat` to a format a pack registered (LSDj's is built in), and only risa-kit
`:96` holds the slot re-assembly on a real engine. trackfix takes both, as a NES cart registers tracker's DMC bank.

- [ ] **The registration**, `tracker/ts/app.ts`: the header's list gains "and a kit bank format (tracker's NES DMC bank
  under trackfix's id, as a NES cart registers it, so the shell's kit dispatch has a pack-registered format)"; then

```ts
import { nesDmcKitFormat } from "@retroplug/tracker/nes/dmcKitFormat";
// The key the dsp package adds to the contract (its module augments PackageContributions): type-only.
import type {} from "@retroplug/dsp/packageContributions";
```

  and `kitFormats: [nesDmcKitFormat("trackfix")],` after `trackerIntegrations`. Read `packages/risa/ts/app.ts` and
  `kitFormat.ts` while writing: this is the same call under trackfix's id.
- [ ] **The pure case**, `test/kit/kit-formats-pack.test.ts`:

```ts
// A pack's kit bank format (its app half's `kitFormats`) resolves by its own id once the half is committed, beside the
// product's own (src/kitFormats.ts): trackfix registers tracker's NES DMC bank under "trackfix", as a NES cart
// registers it under the cart's id. kit-formats.test.ts holds the product's list and the refusals; this file commits
// trackfix's app half (test/_trackfix.ts), so it is a file of its own.
import "../_trackfix";
import { test, expect } from "@retroplug/testing";
import { kitFormats, kitFormat } from "../../src/kitFormats";
import { LSDJ_KIT_FORMAT } from "@retroplug/lsdj/kitFormat";

test("a pack's committed kit format resolves by its own id beside the product's, each id once", () => {
  expect(kitFormat("trackfix").id).toBe("trackfix");
  expect(kitFormat("lsdj") === LSDJ_KIT_FORMAT).toBe(true);
  const ids = kitFormats().map((f) => f.id);
  expect(ids.includes("trackfix")).toBe(true);
  expect(new Set(ids).size).toBe(ids.length);
});
```

- [ ] **The real-engine cases**, `test-native/trackfix-kit.test.ts` (header: a pack-registered kit format through the
  driver's `compileKitFormat`, on the real engine, trackfix's NES DMC bank; the shell names no cart; the runner puts
  consolefix and trackfix on the path for it): three cases.
  1. "a pack's registered DMC format compiles a WAV through the driver into an 8 KB bank that decodes back to audio":
     `risa-kit.test.ts:38-65` with `"trackfix"` for `"risa"`, the WAV written under `be.configDir()`, `bankToModel`,
     `isBankPopulated`, `dpcmDecode` from `@retroplug/tracker/nes/kitBank` and the spec typed `NesDmcKitSpec`
     (`@retroplug/tracker/nes/kitSpec`); every assertion kept; and at its end the bank equals
     `(await compileNesDmcKit(offlineRunner(), spec)).bytes` (`../src/realBackend`'s `offlineRunner`,
     `@retroplug/tracker/nes/dmcKitFormat`'s `compileNesDmcKit`): the dispatch reaches the shared module and nothing
     else.
  2. "assembleKitBank re-packs separately-compiled DPCM byte-identically to a whole-kit compile": `risa-kit.test.ts:96`
     verbatim but the id and the WAV paths (`be.configDir()`), with tracker's `assembleKitBank`.
  3. "an id no loaded pack registers is refused, naming it": `compileKitFormat("nope", spec)` rejects with a message
     holding `no package registers the kit format "nope"` (a `try`/`catch` and `expect(message.includes(...))`).
- [ ] **The runner**: `CONSOLE_FIXTURE_FILES` gains `["trackfix-kit", ["consolefix", "trackfix"]],`.
- [ ] **The real halves**, `build-pack-halves.test.ts`, after the NES bundling case:

```ts
test("trackfix's app half imports the kit contracts and bundles the DMC helpers, as a NES cart's does", async () => {
  // RetroPlug's own fixture cart, built whole: the in-tree package whose half proves the PACK_IMPORTS externals a NES
  // cart's kit format reaches (dsp/kitJobs, dsp/chain) stay imports, and tracker's DMC module is bundled.
  const script = [
    'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
    'const repo = path.resolve(process.cwd(), "../..");',
    'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-trackfix-"));',
    'const pkg = path.join(repo, "packages/native/test/packs/console-fixture/tracker");',
    'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
    '  await m.buildPackHalves({ packageDir: pkg, outDir: work, template: path.join(pkg, "pack.json") });',
    '  const src = fs.readFileSync(path.join(work, "js/app.js"), "utf8");',
    '  const imports = [...src.matchAll(/^import[^"\']*["\']([^"\']+)["\']/gm)].map((x) => x[1]);',
    '  process.stdout.write(JSON.stringify({ imports, contracts: m.packExternals(),',
    '    kitBundled: /function compileNesDmcKit\\b/.test(src) }));',
    '  fs.rmSync(work, { recursive: true, force: true });',
    '}).catch((e) => { process.stderr.write(String(e && e.stack || e)); process.exit(1); });',
  ].join("\n");
  const run = await runNode(script);
  if (run.status !== 0) throw new Error(run.err);
  const got = JSON.parse(run.out) as { imports: string[]; contracts: string[]; kitBundled: boolean };
  for (const name of got.imports) {
    if (!got.contracts.includes(name)) throw new Error(`app imports ${name}, which is not a contract`);
  }
  expect(got.imports.includes("@retroplug/dsp/kitJobs")).toBe(true);
  expect(got.imports.includes("@retroplug/dsp/chain")).toBe(true);
  expect(got.imports.some((n) => n === "@retroplug/dsp/pack" || n.startsWith("@retroplug/tracker/"))).toBe(false);
  expect(got.kitBundled).toBe(true);
});
```

- [ ] **README** (console-fixture's, trackfix's section): one sentence, "trackfix's app half also registers tracker's
  NES DMC kit format under its own id, the shell's pack-registered kit format (`test-native/trackfix-kit`)."
- [ ] **Each new case goes red without its code path**, once, restored after: with `kitFormats` removed from trackfix's
  app, the pure case and real-engine cases 1 and 2 fail (rebuild `retroplug-trackfix-pack` for the native run); record
  the failing assertions in the report.
- [ ] **Verify** (exit 0 each): `pnpm test kit/kit-formats-pack`; `pnpm test kit`; `pnpm test script/build-pack-halves`;
  `pnpm test fixtures-console`; `pnpm test:native trackfix-kit` and `pnpm test:native:packs trackfix-kit` (3 passed
  each); `pnpm test:native trackfix` and `pnpm test:ui trackfix` (every trackfix file still loads its app half);
  `pnpm test:cli-ts` and `pnpm test:cli-ts:packs` (9c to 9f on trackfix); `pnpm typecheck`; `pnpm check:boundaries`;
  `pnpm test source-literals`. If `check:boundaries` refuses the fixture's import of
  `@retroplug/tracker/nes/dmcKitFormat` or `@retroplug/dsp/packageContributions`, stop and report (do not widen an
  allowlist without the controller).
- [ ] **Commit:** `test: trackfix registers tracker's DMC kit format, so a pack-registered format and the slot re-assembly are held on it`

### Task 3: the SDK declares the kit compile and the offline runner

**Files:** modify `packages/retroplug/cli/sdk.ts`, `packages/retroplug/cli/sdk-types.d.ts`,
`packages/retroplug/cli/sdkSurfaceCheck.ts`, `tools/run-cli-ts-tests.sh`, `spec/09-cli-debugging.md`; create
`tools/fixtures/ts-harness-console/tests/kit-format.test.ts`.

`bootSession().audio` is the real driver, whose `compileKitFormat` exists at run time (`src/audioDriver.ts:105`,
`:287`) and is what a pack's CLI tool compiles through (`cli/cliHost.ts:24`); `bootSession().backend` has
`offlineRun` (`src/backend.ts:288`, `src/realBackend.ts:181`), the runner a pack's DMC compiler takes
(`packages/dsp/ts/kitContract.ts:40-42`). The declaration lacks both.

- [ ] **`sdk.ts`**, beside the other type re-exports: `export type { KitCompileResult } from
  "@retroplug/dsp/kitContract";` and `export type { OfflineBuffer, OfflineCap, OfflineCapArithmetic, OfflineFileInput,
  OfflineInput, OfflineInputReport, OfflineOutput, OfflineRunRequest, OfflineRunResult, OfflineSamplesInput } from
  "@retroplug/core/offlineJob";` (both SHELL_IMPORTS contracts, `scripts/lib/contracts.mjs:28`, `:35`), and `export
  type { OfflineRunHandle } from "../src/offline";`.
- [ ] **`sdk-types.d.ts`, the runner**: `Backend` gains, beside its other job members:

```ts
  /** Run an offline graph job (a document over sample or file inputs, for `frames` frames at `rate`) on this
   *  session's shared offline queue, the one the kit compile runs on: it is the `KitJobRunner` a pack's DMC compiler
   *  takes. The handle is the job's promise, and `cancel()` ends a job still held or running. */
  offlineRun(request: OfflineRunRequest): OfflineRunHandle;
```

  and, after `Backend`, the ten request and result types written out as `packages/core/ts/offlineJob.ts:20-98`
  declares them (their docs copied), and the handle:

```ts
/** An offline job's promise, with a way to cancel it: true while there was a job to cancel (it then rejects with the
 *  reason "cancelled"), false once it finished. */
export interface OfflineRunHandle extends Promise<OfflineRunResult> {
  cancel(): boolean;
}
```

- [ ] **`sdk-types.d.ts`, the kit compile**: `AudioDriver` gains, after `renderBlocks`:

```ts
  /** Compile a kit bank through the format a package or a loaded pack registered under `id` (its app half's
   *  `kitFormats`): LSDj's `"lsdj"`, a NES cart's DMC bank under the cart's id. `spec` is the format's own (a name and
   *  its samples, each a source audio file and its effects). Resolves with the bank and, per sample, null or why it was
   *  dropped; rejects naming an id nothing registers. What a pack's CLI tool compiles through. */
  compileKitFormat<S>(id: string, spec: S): Promise<KitCompileResult>;
```

  and, after `AudioDriver`:

```ts
/** A compiled kit bank: its bytes, and per sample null or the reason it is not in the bank. */
export interface KitCompileResult {
  bytes: Uint8Array;
  errors: (string | null)[];
}
```

- [ ] **`sdkSurfaceCheck.ts`**: `export type _KitCompileResult = Assert<Exact<Sdk.KitCompileResult,
  Dts.KitCompileResult, "KitCompileResult">>;` beside `_AudioRouting`, and one `Exact` line per offline type
  (`_OfflineRunRequest`, `_OfflineRunResult`, ... each `Assert<Exact<Sdk.X, Dts.X, "X">>`), and `_OfflineRunHandle`
  the same. `_AudioDriverExact` (`:272`) and `_BackendExact` (`:271`) already hold the new members, since they pick
  the declaration's keys. If an `Exact` fails only on a generic method's or a promise type's identity, make that
  check `Covers` both ways and say so in the report.
- [ ] **The fixture leg**, `tools/fixtures/ts-harness-console/tests/kit-format.test.ts`:

```ts
// The SDK's kit compile (AudioDriver.compileKitFormat) dispatching to a format a loaded pack registered: trackfix's NES
// DMC bank (its app half registers tracker's format under its own id). Run by tools/run-cli-ts-tests.sh section 9g with
// trackfix on the pack path (the default mode) or installed (the pack mode).
import { test, expect, bootSession, keepAlive } from "retroplug-cli";

keepAlive(); // the compile's offline jobs settle outside the harness's own pumps
const s = bootSession();

/** A 16-bit mono PCM WAV at 44.1 kHz: a decaying 220 Hz sine, `frames` long. */
function wav(frames: number): Uint8Array {
  const out = new Uint8Array(44 + frames * 2);
  const v = new DataView(out.buffer);
  const tag = (at: number, s: string) => { for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i); };
  tag(0, "RIFF"); v.setUint32(4, 36 + frames * 2, true); tag(8, "WAVE");
  tag(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 44100, true); v.setUint32(28, 88200, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  tag(36, "data"); v.setUint32(40, frames * 2, true);
  for (let i = 0; i < frames; i++) {
    v.setInt16(44 + i * 2, Math.round(Math.sin((i / 44100) * 2 * Math.PI * 220) * Math.exp(-i / 3000) * 30000), true);
  }
  return out;
}

test("compileKitFormat dispatches to a loaded pack's registered format: trackfix's DMC bank", async () => {
  const path = `${s.backend.configDir()}/kik.wav`;
  expect(s.backend.writeFile(path, wav(8000))).toBe(true);
  const spec = { name: "TEST", samples: [{ path, name: "KIK", rate: 12, effects: [] }] };
  const { bytes, errors } = await s.audio.compileKitFormat("trackfix", spec);
  expect(bytes.length).toBe(0x2000);
  expect(errors[0]).toBe(null);
  expect(bytes[0x1f40]).toBe(0xa5); // the bank's populated magic
  expect(String.fromCharCode(...bytes.subarray(0x1ec0, 0x1ec4))).toBe("TEST"); // its name
});

test("an id no loaded pack registers is refused, naming it", async () => {
  let message = "";
  try {
    await s.audio.compileKitFormat("nope", { name: "", samples: [] });
  } catch (e) {
    message = e instanceof Error ? e.message : String(e);
  }
  expect(message.includes('no package registers the kit format "nope"')).toBe(true);
});

test("the session backend's offlineRun runs a job on the queue the kit compile uses", async () => {
  // No document: the job hands back the input `returns` names, handle 1 (packages/core/ts/offlineJob.ts).
  const samples = Float32Array.from({ length: 64 }, (_, i) => Math.sin(i / 4) * 0.5);
  const input = { samples, channels: 1, rate: 44100 };
  const handle = s.backend.offlineRun({ inputs: [input], returns: [1], frames: 64, rate: 44100 });
  expect(typeof handle.cancel).toBe("function");
  const result = await handle;
  expect(result.buffers.length).toBe(1);
  expect(Array.from(result.buffers[0].samples)).toEqual(Array.from(samples));
});
```

  (Read `src/offline.ts`'s `run` and `toWire` and `packages/dsp/ts/kitJobs.ts`' requests while writing the third case:
  if input 0's handle is not 1, use the one they use, and say so. If `keepAlive()` keeps the file's session from
  ending, drop it and say so: the compile then fits the bounded pump.)
- [ ] **Section 9g** of `tools/run-cli-ts-tests.sh`, after 9f:

```bash
# 9g. The SDK's kit compile (AudioDriver.compileKitFormat) dispatching to a loaded pack's registered format: trackfix's
#     NES DMC bank, on the path in the default mode and installed in the pack mode.
KF="$TMP/kit-format"
mkdir -p "$KF/tests"
cp "$FIX/ts-harness-console/tests/kit-format.test.ts" "$KF/tests/"
RETROPLUG_PACK_PATH="$(packpath "$TF_PATH")" \
	"$CLI" test "$KF/tests" --out "$TMP/build-kit-format" --fail-on-skip >"$TMP/kit-format.out" 2>&1
check "kit format: the SDK's compileKitFormat compiles trackfix's DMC bank" 0 $?
contains "kit format: ...every case passed" "$TMP/kit-format.out" "# 3 passed, 0 skipped, 0 failed"
```

- [ ] **spec/09**, a bullet after the mock-projects one: "**The kit compile**: `audio.compileKitFormat(id, spec)`
  compiles a kit bank through the format registered under `id`, as a pack's own CLI tool does, and rejects an id
  nothing registers. Under `retroplug-cli` that is a built-in package's or a loaded pack's format (a NES cart's DMC
  bank under the cart's id); a Node SDK session loads no packs, so it reaches only the built-in ones.
  `backend.offlineRun(request)` runs an offline graph job on the same queue: the runner a pack's DMC compiler takes. It
  runs on both hosts (the Node host runs offline jobs too, `packages/native/node/test/offline-yield.test.mjs`)."
  The verb table gains `| Kit compile | audio.compileKitFormat(id, spec), backend.offlineRun(request) |`.
- [ ] **Verify** (exit 0 each): `pnpm typecheck`; `pnpm check:boundaries`; `pnpm test script/`; `cmake --build build
  --target retroplug-cli retroplug-cli-packs retroplug-sdk -j"$(nproc)"`; `pnpm test:cli-ts` and `pnpm
  test:cli-ts:packs` (9g, 3 passed); `pnpm test:node`; `pnpm check:docs`. Then the negative proofs: with a member
  `nope(): void` added to the declared `AudioDriver` once, `pnpm typecheck` fails naming AudioDriver; with a field
  `nope: number` added to the declared `OfflineRunRequest`, it fails naming OfflineRunRequest; restore both.
- [ ] **Commit:** `cli: the SDK declares the kit compile and the offline runner a pack's DMC compiler takes`

### Task 4: trackfix's unsupported build holds the `(Unsupported Version)` row

**Files:** modify `packages/native/test/packs/console-fixture/tracker/ts/integration.ts` (`:90`),
`packages/native/test/packs/console-fixture/README.md`, `packages/retroplug/test/menu/trackfix.test.ts`,
`packages/retroplug/test/fixtures-console/trackfix-catalog.test.ts` (`:258`).

The branch `menuDefs.ts:568-572`, `:1514-1516` (a detected tracker whose integration refuses the ROM's version shows a
disabled `<label> (Unsupported Version)` row) is held only by `menu/risa.test.ts:104`; trackfix's `isVersionSupported`
is constant true.

- [ ] **`integration.ts`**: `isVersionSupported: (rom) => !isRom(rom) || titleOf(rom) !== UNSUPPORTED_TITLE,` with,
  beside `isRom`:

```ts
/** The title of a trackfix build this integration has no layout for: the provider still attaches the cart (the title's
 *  TRAKFIX prefix), and the shell greys its submenu out, as a NES cart's pack does for a release it has no layout
 *  for. */
const UNSUPPORTED_TITLE = "TRAKFIX0";
const titleOf = (rom: Uint8Array): string => String.fromCharCode(...rom.subarray(8, 16));
```

  (A ROM that is not trackfix's answers true: the predicate is asked only of a detected cart.)
- [ ] **`trackfix.test.ts`**, after the first case:

```ts
test("an unsupported trackfix build greys the submenu out as a disabled '(Unsupported Version)' row", () => {
  // The provider still attaches trackfix (the title's TRAKFIX prefix), so the cart is DETECTED; its integration has no
  // layout for build 0, so the shell offers a disabled row rather than Songs and Patches rows that read nothing.
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/old.rpfix", trackfixRom("TRAKFIX0"));
  const id = stores.project.systems.addSystem("/roms/old.rpfix")!;
  const sys = stores.project.systems.view().find((s) => s.id === id)!;
  expect(sys.roles.map((r) => r.kind).includes("trackfix")).toBe(true);
  const item = findItem(buildInstanceMenu({ ...ctxOf(stores), system: sys }).items, "inst-trackfix")!;
  expect(item.kind).toBe("action"); // a disabled leaf, not the submenu
  expect(item.label).toBe("Trackfix (Unsupported Version)");
  expect(item.disabled).toBe(true);
});
```

- [ ] **`trackfix-catalog.test.ts:258`** gains
  `expect(trackfixIntegration.isVersionSupported!(trackfixRom("TRAKFIX0"))).toBe(false);` (import `trackfixRom` from
  `../_trackfix` if absent).
- [ ] **README**: trackfix's title list says `TRAKFIX0` is the build its integration does not support.
- [ ] **It goes red**, once, restored after: with `menuDefs.ts:1514`'s condition forced true, the new case fails; record
  it.
- [ ] **Verify** (exit 0 each): `pnpm test menu/trackfix`; `pnpm test menu` (the recorded matrices' trackfix records use
  `TRAKFIX1`/`TRAKFIX2` and do not move); `pnpm test fixtures-console`; `pnpm test:ui trackfix`; `pnpm test:cli-ts`
  (9c's menu model); `pnpm typecheck`; `pnpm test source-literals`.
- [ ] **Commit:** `test: trackfix's build 0 is unsupported, so the shell's (Unsupported Version) row is held on it`

### Task 5: a pack's CLI tools close the index, held on tsfix

**Files:** modify `tools/run-cli-ts-tests.sh` (section 8, after `:900`).

`cli-carts.test.ts:15` alone holds that a pack's tools land after the shell's six and the packages'; section 8 holds
only that `tsfix-hello` appears.

- [ ] After `contains "packs: a pack's tool is in the index" ...`:

```bash
# ...and it closes the index: the shell's six commands first, then the packages' tools, then the pack's (cli/tools.ts
# composes a pack's tools after everything the binary links).
order="$(awk '/^commands:/ { on = 1; next } on && NF == 0 { exit } on { print $1 }' "$TMP/packs-help.out" |
	tr '\n' ' ')"
case "$order" in
"test run render analyze-capture grab-frame pack "*"tsfix-hello ")
	echo "ok   - packs: the pack's tool closes the index, after the shell's and the packages'" ;;
*)
	echo "FAIL - packs: the index's order is: $order"
	fails=$((fails + 1)) ;;
esac
```

- [ ] **It can fail**: run the `awk`/`case` once in a scratch shell over a copy of `$TMP/packs-help.out` with the
  `tsfix-hello` row moved above `n8-play` (an edited copy under `.superpowers/part6/`), and see `FAIL`; record it.
- [ ] **Verify** (exit 0 each): `pnpm test:cli-ts`; `pnpm test:cli-ts:packs`.
- [ ] **Commit:** `tools: the CLI tier holds a pack's tools after the shell's and the packages' in the index`

### Task 6: the views-half toggle runs fixture-free, on trackfix

**Files:** create `packages/retroplug/test-ui/trackfix-overlay.test.ts`; modify
`packages/retroplug/scripts/run-ui-tests.mjs` (`PACK_TESTS` and `MUST_LOAD`, beside `"trackfix-construct-row"`).

`overlay-actions.test.ts` toggles trackfix's overlay only after LSDj's ROM loads (`:17` skips without it), and
`risa-overlay` needs a risa ROM, so the views-half toggle runs in no CI today.

- [ ] **The case** (header: a pack's views half on trackfix alone, fixture-free: its overlay is hidden by default, one
  backtick shows it, a second hides it; the runner puts consolefix and trackfix on the path): boot, stage
  `trackfixRom("TRAKFIX1")` into `ui.romDir()` and load it through `__rp_openFileBrowser` and `Load...` exactly as
  `trackfix-construct-row.test.ts:26-31` does, then `expect(ui.findByTestId("trackfix-overlay")).toBe(null)`, tap
  `BACKTICK` (`0x60`, as `overlay-actions.test.ts:9`) and pump, the overlay present, tap again and pump, absent.
- [ ] **The runner**: `"trackfix-overlay": ["consolefix", "trackfix"],` in `PACK_TESTS` and in `MUST_LOAD`.
- [ ] **It goes red**, once, restored after: with trackfix's views half's toggle action unbound (or its overlay view
  removed from `tracker/ts/ui/views.ts`), the case fails; record which assertion.
- [ ] **Verify** (exit 0 each): `pnpm test:ui trackfix-overlay` and `pnpm test:ui:packs trackfix-overlay`; `pnpm
  test:ui trackfix`; `pnpm typecheck`; `pnpm test source-literals`.
- [ ] **Commit:** `test: the views-half overlay toggle runs fixture-free, on trackfix alone`

### Task 6b: `render` takes a role config and a pull size

**Files:** modify `packages/retroplug/cli/renderArgs.ts`, `packages/retroplug/test/cli/renderArgs.test.ts`,
`packages/retroplug/test/cli/recorded-help.json` (the `render` entry's `help`), `tools/run-cli-ts-tests.sh` (section
6d), `spec/09-cli-debugging.md` (the render table), and three comments the flags make stale:
`packages/retroplug/src/render/types.ts:36-40` ("Absent from a CLI render, which has no project to take them from":
now "absent from a CLI render unless it passes `--role`"), `packages/retroplug/src/render/worker.ts:41-42` (the same)
and `packages/retroplug/cli/sessions/render.ts:6-7` (the synopsis gains `[--role k.f=v ...] [--pull-ms n]`).

The render job already carries both: the CLI sends its whole `RenderOpts` as the engine job's spec
(`cli/sessions/render.ts:44`), the worker passes `spec.roles` and `spec.pullMs` on (`src/render/worker.ts:43`, `:45`),
`buildSystem` adopts the carried roles (`src/render/render.ts:215-253`, a split's patch folded into them) and the pull
is `o.pullMs ?? PLAY_HOLD_MS` (`:691`). Only the parser sets neither. Read those lines first and stop if any differs.

- [ ] **The parser** (`renderArgs.ts`): `import type { RoleInstance } from "@retroplug/core/systemRoles";`; in
  `parseRenderArgs`, `const roles: RoleInstance[] = [];` and `let pullMs: number | undefined;`, two cases

```ts
      case "--role": addRole(roles, next(i, a)); i++; break;
      case "--pull-ms": pullMs = intValue(a, next(i, a)); i++; break;
```

  and the return gains `...(roles.length ? { roles } : {}), ...(pullMs !== undefined ? { pullMs } : {})` (so a render
  without either has the `RenderOpts` it had). Beside `parseDuration`:

```ts
/** One `--role <kind>.<field>=<value>`, merged into `roles`: one entry per kind, in first-seen order, as a project's
 *  instance carries its roles. The value is a JSON scalar when it parses as one (a number, true, false, null, a quoted
 *  string), else the text as given. */
function addRole(roles: RoleInstance[], raw: string): void {
  const m = /^([^.=\s]+)\.([^=\s]+)=([\s\S]*)$/.exec(raw);
  if (!m) throw new Error(`render: --role needs <kind>.<field>=<value> (got ${raw})`);
  const [, kind, field, text] = m;
  let value: unknown = text;
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed === null || ["number", "boolean", "string"].includes(typeof parsed)) value = parsed;
  } catch {
    // not JSON: the text as given
  }
  let role = roles.find((r) => r.kind === kind);
  if (!role) roles.push((role = { kind, config: {} }));
  role.config[field] = value;
}
```

  (If `RoleInstance.config` is not a writable record, build the config objects locally and push them, and say so.)
  The header's synopsis line and `RENDER_HELP`'s options gain, after `--no-start` (the shell names no core, so the
  example is generic):

```text
  --role <kind>.<field>=<value>
                         Set one field of a role's config on the system the render builds, as a project's
                         instance carries it (repeatable; e.g. a console's region). The value is a number,
                         true, false, null or a quoted string when it parses as one, else the text as given.
  --pull-ms <ms>         How much audio each pull asks the engine for (default: 100). A test knob: with a fixed
                         --duration a render's bytes do not depend on it; an auto-length render polls for the
                         song's end once a pull, so its detected end can move by up to a pull.
```

- [ ] **The record**: `test/cli/recorded-help.json`'s `render` `help` string is the new `RENDER_HELP`, changed by Edit
  (the same lines, as `\n`-joined JSON text); `pnpm test cli/cli` passes on it. The commit message names the record.
- [ ] **`renderArgs.test.ts`** gains:
  1. "render args: --role sets a role's fields, merging one kind's in first-seen order": `--role a.x=1 --role b.y=true
     --role a.z="s" --role a.w=text --role a.n=null` gives `roles` `[{ kind: "a", config: { x: 1, z: "s", w: "text",
     n: null } }, { kind: "b", config: { y: true } }]`.
  2. "render args: without --role and --pull-ms neither is set, and --pull-ms sets the pull": a bare `<rom>`'s result
     has no `roles` and no `pullMs` key (`"roles" in o` false); `--pull-ms 37` gives 37.
  3. "render args: a malformed --role or --pull-ms is refused": `--role nodot`, `--role k.f`, `--role .f=1`, `--pull-ms
     0`, `--pull-ms x`, `--role` with no value, each throws.
- [ ] **The CLI-tier leg**, section 6d, after the golden's size and hash checks and before the interrupted render:

```bash
	# --role and --pull-ms reach the render: a live field of the fixture console's role (its transpose) moves the audio,
	# and on a fixed --duration the pull size moves no byte (render-chunks' property, through the binary).
	(cd "$RD" && RETROPLUG_PACK_PATH="$(packpath "$TF_PATH")" RETROPLUG_DETERMINISTIC=1 "$CLI" render trackfix.rpfix \
		--sav metro.sav --song-index 0 --duration 4s --role consolefix.transpose=12 --out metro-up.wav \
		>"$TMP/render-role.out" 2>&1)
	check "render --role exits 0" 0 $?
	(cd "$RD" && RETROPLUG_PACK_PATH="$(packpath "$TF_PATH")" RETROPLUG_DETERMINISTIC=1 "$CLI" render trackfix.rpfix \
		--sav metro.sav --song-index 0 --duration 4s --pull-ms 37 --out metro-37.wav >"$TMP/render-pull.out" 2>&1)
	check "render --pull-ms exits 0" 0 $?
	if cmp -s "$RD/metro.wav" "$RD/metro-up.wav"; then
		echo "FAIL - render --role consolefix.transpose=12 wrote the same WAV as no role"
		fails=$((fails + 1))
	else
		echo "ok   - render --role reaches the system the render builds (the WAV moved)"
	fi
	if cmp -s "$RD/metro.wav" "$RD/metro-37.wav"; then
		echo "ok   - render --pull-ms 37 writes the same bytes as the default pull"
	else
		echo "FAIL - render --pull-ms 37 changed the WAV"
		fails=$((fails + 1))
	fi
	(cd "$RD" && "$CLI" render trackfix.rpfix --role nodot >"$TMP/render-badrole.out" 2>&1)
	check "render --role without <kind>.<field>=<value> is refused" 1 $?
	contains "...naming the form" "$TMP/render-badrole.out" "--role needs <kind>.<field>=<value>"
```

  (Read the consolefix role's schema, `packages/native/test/packs/console-fixture/ts/app.ts:14-30`: `transpose` is
  live. If a carried role list replaces the provider's roles in a CLI render, so trackfix's song does not load, stop
  and report: the region row relies on the old engine-job path, which merged them.)
- [ ] **spec/09**: the render table gains `--role <kind>.<field>=<value>` (repeatable) and `--pull-ms <ms>` (a test
  knob: no byte moves with a fixed `--duration`; an auto-length render's detected end can move by a pull), as the help
  says.
- [ ] **Verify** (exit 0 each): `pnpm test cli/renderArgs`; `pnpm test cli/cli`; `pnpm test`; `pnpm typecheck`; `pnpm
  test source-literals`; `cmake --build build --target retroplug-cli retroplug-cli-packs -j"$(nproc)"`; `pnpm
  test:cli-ts`; `pnpm test:cli-ts:packs`; `pnpm test:native render`; `pnpm check:docs`.
- [ ] **Commit:** `cli: render takes --role and --pull-ms, as the UI's render carries a role config; recorded-help.json's render help with them`

### Task 6c: the shell's tests name invented songs, not risa's

**Files:** modify `packages/retroplug/test/menu/song-import.test.ts` (`:53-57`, `:165`, `:168`),
`packages/retroplug/test/tracker/saveWorking.test.ts` (`:79-84`), `packages/retroplug/ui/screens/menu/menuDefs.ts`
(`:1007`, a comment), `packages/tracker/ts/songCatalog.ts` (`:113`, a comment).

The song names risa's real saves hold (Where this sits) appear in four files that outlive 6d-1. Each becomes an
invented one of the same shape: in `song-import.test.ts` (trackfix's four-character names) `HOU8` becomes `KIT8`, `HOU`
`KIT`, `DBZ` `OAK` and the comment's `FUNK` `PINE`; in `saveWorking.test.ts` `ECOLISOL` becomes `SUNDOWNS` (its
lowercase, space-padded variant `sundowns `), `DBZ` `OAK`, `FUNK0` `PINE0`; `menuDefs.ts:1007`'s `ECOLISOL`
`SUNDOWNS`; `songCatalog.ts:113`'s `BLUMARBL` `MYSONG`. Nothing else in any assertion changes: every list, index,
case and padding stays.

- [ ] **The renames**, by Edit, each occurrence.
- [ ] **Nothing left outside what Task 14 deletes**: `git grep -l -w -E
  'HOU8|HOU|DBZ|DBZ2-F|FUNK0|4XTREME|BLUMARBL|RAVER|ECOLISOL|HEVY|LETGO' -- ':!docs'` lists only files Task 14 deletes
  (those `carts.risa` lists, `packages/risa/ts/test/`, `packages/risa/ts/fixtures.ts`,
  `packages/retroplug/test/menu/recorded-matrix-carts.json`, `packages/retroplug/scripts/gen-risa-record-fixtures.mjs`);
  read the list.
- [ ] **Verify** (exit 0 each): `pnpm test menu/song-import`; `pnpm test tracker/saveWorking`; `pnpm test`; `pnpm
  typecheck`.
- [ ] **Commit:** `test: the shell's tests name invented songs, not the ones risa's own saves hold`

### Task 7: risa's pack test folder, its cart rule, its requires, its LICENSE and its CLI leg

**Files:**
- Create `packages/risa/LICENSE` (`cp LICENSE packages/risa/LICENSE`), `packages/risa/.gitignore` (BlipToaster's:
  `git show 548cf7abc^:packages/bliptoaster/.gitignore`), `packages/risa/types/test-env.d.ts`,
  `packages/risa/test/cli/{rig.ts,fixtures.ts,saves.ts,rom-rules.test.ts,sync-node.test.ts}`.
- Modify `packages/risa/pack.json`, `packages/risa/package.json`, `packages/risa/ts/app.ts`,
  `packages/risa/ts/ui/views.ts`, `packages/risa/ts/cli/risaRom.ts` (`:20`), `tools/check-contract-types.mjs`,
  `tools/run-cli-ts-tests.sh`, `pnpm-lock.yaml`.

- [ ] **The cart rule** (`pack.json`, after `provides`):

```json
  "romRules": [{ "extensions": [".nes"],
    "bytes": [{ "at": 0, "hex": "4e45531a" }, { "at": 6, "hex": "5308" }, { "at": 10, "hex": "a0" }] }],
```

- [ ] **`package.json`**: `dependencies` keeps `zod` alone; `devDependencies` stay until Task 14 (`ts/test` still
  runs); `retroplug` gains `"requires": ["@retroplug/core", "@retroplug/dsp", "@retroplug/n8", "@retroplug/tracker",
  "@retroplug/ui"]` first; the description's stale "(span label 22)" goes. Then `pnpm install` (exit 0) and stage
  `pnpm-lock.yaml`: its diff is the risa importer's lines alone (read it; anything else is reported).
- [ ] **`risaRom.ts:20`**: `import type { KitEffect } from "@retroplug/dsp/kitContract";` (the contract re-exports it,
  `packages/dsp/ts/kitContract.ts:8`; `@retroplug/dsp/kitEffect` is in no contract list).
- [ ] **Out of tree in `pnpm typecheck`**: `tools/check-contract-types.mjs` gains the `sources(dir)` walk 6c-1 had
  (`git show b5c7a8572 -- tools/check-contract-types.mjs`) and `...sources("packages/risa/ts").filter((f) =>
  !f.includes("/ts/test/")),` at the end of `HALVES`; the header's list gains "risa/ts/** but ts/test (until part 6d-2
  moves the package: its halves import only contracts, PACK_BUNDLED modules, NODE_API (the protocol half) and zod)".
  Prove it once (`pnpm typecheck` runs each package's own `tsc` first, so run the proof itself): with `import type {}
  from "@retroplug/dsp/kitEffect";` added to `ts/app.ts`, `node tools/check-contract-types.mjs` exits non-zero naming
  `halves/packages/risa/ts/app.ts` (TS2307); remove the line, and it exits 0.
- [ ] **The half's named exports** (`ts/app.ts`, after the default export; its header gains "Its named exports are the
  cart's own code, for its tests."):

```ts
// The cart's own code, as named exports of this half: its tests (test/cli, test/parity) import only the SDK and the
// pack's halves, never a path into ts/, so what they hold is what the pack ships. A contract value a test needs at run
// time (workingSongTargets, OfflineRunError) and the shared DMC compiler the pack bundles are passed through.
export {
  CURRENT_LAYOUT, LEGACY_LAYOUT, chooseCatalogLayout, decodeRecord, decodeSongName, deleteRecord, encodeRecord,
  expandRecordToWorking, initWorkingDefaults, isRisaSav, kSaveSize, listSongs, makeEmptySave, moveRecord,
  normalizeSaveContainer, parseCatalog, readWorking, recordBytesAt, workingSongInfo, writeRecord, writeWorking,
} from "./risaSav";
export {
  BANK_DATA, SAVE_CURRENT_ENTRY_OFFSET, SAVE_MAGIC_OFFSET, WRAM_BANK_SIZE,
} from "./codec/constants";
export {
  addSongRecordToSav, canSaveWorkingToCatalog, deleteSongInSav, importSongsFromSav, loadSongToWorkingInSav,
  moveSongInSav, replaceSongRecordInSav, saveWorkingToCatalog, saveWorkingToSlot, songRecordBytes, workingSongDirty,
  workingSongRecord, workingSongSlot,
} from "./risaSongOps";
export { risaSongCatalog } from "./risaSongCatalog";
export { risaAssetCatalog } from "./risaAssetCatalog";
export { risaIntegration } from "./risaIntegration";
export { RISA_RENDER } from "./risaRender";
export { RISA_ROLE, RISA_SYNC_ROLE } from "./risaRole";
export { RISA_ASSETS_ROLE, RISA_CHR_BANK_SIZE, applyOverridesToRom, readOverrides } from "./risaAssetsRole";
export { isRisaRomHeader, isRisaSyncRom, risaMarkerVersion } from "./romDetect";
export { RISA_ROM_PROVIDER } from "./romProvider";
export { RISA_KIT_FORMAT, compileRisaKit } from "./kitFormat";
export {
  RISA_CLOCK, RISA_LOCATE_STATUS, RISA_LOCATE_SUB, RISA_PPQN, RISA_START, RISA_STOP, risaArmPacket, risaLocate,
} from "./risaSync";
export { RisaSyncTranslator } from "./risaSyncTranslator";
export {
  RISA_SYMBOLS, decodeRisaState, identifyRisaVersion, resolveRisaLayout, screenFromByte, supportedRisaVersions,
} from "./runtime";
export {
  RisaRom, assembleKitBank, bankToModel, decodeThemeFromRom, deriveMetaFromBank, dpcmDecode, encodeThemeName,
  encodeThemeRecord, isBankPopulated, parseRit, serializeRit, decodeTile, encodeTile,
} from "./rom";
export { compileNesDmcKit } from "@retroplug/tracker/nes/dmcKitFormat";
export { workingSongTargets } from "@retroplug/tracker/songCatalog";
export { OfflineRunError } from "@retroplug/core/offlineJob";
```

  Each name must exist where it is taken from (a wrong one fails the build: read `ts/rom/index.ts`,
  `ts/runtime/index.ts` and the modules above); add whatever a later task's port imports, in that task, and remove
  nothing the default export needs. No `export *`. Then the views half (`ts/ui/views.ts`), after its default export:

```ts
// The overlay and the toggle the views half ships, as named exports for the pack's own tests (test/cli/ui-views).
export { overlayView } from "./overlayView";
export { risaDebug, risaDebugOverlay } from "./debugOverlay";
```

- [ ] **The ignores and the test types**: `packages/risa/.gitignore` is BlipToaster's (`test/sdk/`,
  `test/.rp-test-build/`): `git check-ignore packages/risa/test/sdk/x packages/risa/test/.rp-test-build/x` prints
  both. `types/test-env.d.ts` is `/workspaces/RetroPlug-smsggdj/types/test-env.d.ts` with `pack:smsggdj/app`,
  `pack:smsggdj/protocol` as `pack:risa/app`, `pack:risa/protocol` in its comment (Write; nothing else changes).
- [ ] **`test/cli/rig.ts`**:

```ts
// What risa's CLI tests share: the resources tree a run may name (`retroplug-cli test test/cli -- --resources <dir>`:
// the local tree holding risa's released ROMs, its demo batteries and the risa-written saves the oracle cases read,
// which no repo carries), the CLI itself as a child (its render and risa-rom tools), the pack's halves by name, and a
// file of the pack's folder. Not a *.test.ts, so the harness strips it beside the tests and runs none of it.
import { hostArgs, keepAlive, skip, type Session } from "retroplug-cli";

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

/** The folder `--resources` names, or null (Mesen's convention, its test/cli/resources.ts). */
export function resourcesDir(): string | null {
  const args = hostArgs();
  const at = args.indexOf("--resources");
  return at >= 0 && at + 1 < args.length ? args[at + 1] : null;
}

/** `<resources>/<rel>`'s bytes. A skip, counted, when the run names no resources tree or the file is not in it: the CLI
 *  tier and the cart's CI allow each such file its count (--allow-skip), and a full run allows none. */
export function resource(s: Session, rel: string): Uint8Array {
  const dir = resourcesDir();
  if (dir == null) skip(`${rel}: the resources tree holds it, and no --resources names one`);
  const bytes = s.backend.readFile(`${dir}/${rel}`);
  if (!bytes) skip(`${rel}: not in ${dir}`);
  return bytes;
}

/** A released risa ROM of the resources tree (`roms/risa/risa-v<version>/risa-<version>-<region>.nes`). */
export const releasedRom = (s: Session, version: string, region: "pal" | "ntsc" = "pal"): Uint8Array =>
  resource(s, `roms/risa/risa-v${version}/risa-${version}-${region}.nes`);

/** A risa-written file the oracle cases read (`roms/risa/fixtures/<name>`), its bytes. */
export const oracleFile = (s: Session, name: string): Uint8Array => resource(s, `roms/risa/fixtures/${name}`);

/** A golden the oracle cases read (`roms/risa/fixtures/golden/<name>.json`), parsed. */
export const oracleJson = (s: Session, name: string): any =>
  JSON.parse(new TextDecoder().decode(oracleFile(s, `golden/${name}.json`)));

/** `bytes` written as `name` in this file's config folder (a fresh one per test file), to boot or edit there. */
export function stage(s: Session, name: string, bytes: Uint8Array): string {
  const path = `${s.backend.configDir()}/${name}`;
  if (!s.backend.writeFile(path, bytes)) throw new Error(`cannot write ${path}`);
  return path;
}
```

  then smsggdj's `text`, `cli` (with `keepAlive();` as its first line and the comment "a child outlasts the CLI's
  bounded pump, so the session is kept alive while it runs"), `envWith`, `envVar`, `wavSamples` and `packFile`, copied
  from `/workspaces/RetroPlug-smsggdj/test/cli/rig.ts` unchanged, and the halves:

```ts
/** The pack's halves, by name (the CLI's pack loader serves them): the app half's named exports, the views and ui
 *  halves' (the overlay, the toggle), the cli half's tools, and the protocol half's node definitions in its
 *  manifest's order. */
export const app = (): Promise<any> => import("pack:risa/app");
export const viewsHalf = (): Promise<any> => import("pack:risa/views");
export const uiHalf = (): Promise<any> => import("pack:risa/ui");
export const cliHalf = (): Promise<any> => import("pack:risa/cli");
export const protocolNodes = async (): Promise<any[]> => (await import("pack:risa/protocol")).default;
```

- [ ] **`test/cli/fixtures.ts`** (import-free; header: the synthetic risa images RetroPlug's tests built, RetroPlug's
  own bytes, moved with the cart's tests): `risaRom`, `setRisaVersionMarker` and `risaRomFull` copied from
  `packages/risa/ts/fixtures.ts:46-111` unchanged with their docs (Write: read the lines, write them), and

```ts
/** `rom` (a full-size image: 16 + 512 KB PRG + 32 KB CHR) with an idle loop its CPU runs from power-on: `JMP $FF00` at
 *  $FF00 and the NMI, reset and IRQ vectors pointing there. MMC5 maps the PRG's last 8 KB bank at $E000 at power-on;
 *  the loop sits at that bank's end, clear of the theme table at its start. Without it the CPU runs from $0000, the
 *  power-on RAM (random unless RETROPLUG_DETERMINISTIC), which could write the battery a case compares. */
export function withBootLoop(rom: Uint8Array): Uint8Array {
  const prg = 0x10; // the PRG's first byte in the file
  const bank = prg + 0x80000 - 0x2000; // the last 8 KB bank: CPU $E000
  rom.set([0x4c, 0x00, 0xff], bank + 0x1f00); // $FF00: JMP $FF00
  rom.set([0x00, 0xff, 0x00, 0xff, 0x00, 0xff], bank + 0x1ffa); // NMI, reset, IRQ -> $FF00
  return rom;
}

/** `risaRom()`'s header and marker in a full-size image, zero but for them and the idle loop, which Mesen boots. */
export function risaRomBoot(version = "2.2.1"): Uint8Array {
  const rom = new Uint8Array(0x88010);
  rom.set(risaRom().subarray(0, 0x20), 0);
  setRisaVersionMarker(rom, version);
  return withBootLoop(rom);
}

/** A plain NROM image Mesen boots (a JMP to itself): no risa header, so the provider attaches nothing of risa's. */
export function plainNes(): Uint8Array {
  const rom = new Uint8Array(0x10 + 0x4000);
  rom.set([0x4e, 0x45, 0x53, 0x1a, 0x01, 0x00, 0x12, 0x00], 0);
  rom.set([0x4c, 0x00, 0xc0], 0x10);
  rom.set([0x00, 0xc0], 0x10 + 0x3ffc);
  return rom;
}
```

  (`plainNes` is section 9's NES image, `tools/run-cli-ts-tests.sh:1043-1047`.) A case that boots `risaRomFull()`
  stages `withBootLoop(risaRomFull())`; a pure case (`kit`, `rom`) reads `risaRomFull()` as it is. Prove the loop once,
  in a scratch test under `.superpowers/part6/d1-boot/` run on the leg's CLI: `risaRomBoot()` booted for 500 ms logs no
  "Game has crashed" line, and `getCpuRegisters(id)`'s `pc` is `0xff00` to `0xff02`; record it.
- [ ] **`test/cli/saves.ts`** (the stand-ins every structural case reads; the planning probe's builders, which passed):

```ts
// Synthetic risa batteries, written with the pack's own codec (pack:risa/app): no byte of them is risa's. They stand in
// for the real saves RetroPlug's tests once embedded, which now live only in the local resources tree, for the oracle
// cases: a current (v2 at 0x8000) catalog whose working song is linked to slot 0 and edited since, a legacy (v1 at
// 0x6000) catalog of five songs, a one-song legacy catalog, a lone record, and the 65 KB .srm container a cart's
// battery file is. Each record is at the version the real save's were (3 for the legacy five, 5 for the others), so the
// codec's version-gated decode and its instrument migrations run on them. The names are invented.
import { app } from "./rig.js";

const A = await app();

/** The five songs of the legacy stand-in, in catalog order. */
export const FIVE = ["ALPHA", "BRAVO", "CHARLIE", "DELTA", "ECHO"];

/** The DMC kit index a stand-in's instrument 1 carries: at byte 7 below record version 4, which expansion moves to
 *  byte 10 (codec/working.ts's migrateInstruments). */
export const DMC_KIT = 2;

/** A song model at record `version`: the blank working image's record, named, `seed` (1 to 126) setting its tempo, its
 *  first song cell, one chain, one phrase with notes on every third row, instrument 0 (a pulse) and instrument 1 (a
 *  DMC instrument whose kit index sits where `version` keeps it). */
export function songModel(name: string, seed: number, version = 7): any {
  const r = A.readWorking(A.initWorkingDefaults());
  r.recordVersion = version;
  r.name = name;
  r.settings[1] = 100 + seed;
  r.song[0][0] = seed;
  const chain = new Uint8Array(32).fill(0xff);
  chain[0] = seed;
  chain[1] = 0;
  r.chains[seed] = chain;
  const phrase = new Uint8Array(64);
  for (let row = 0; row < 16; row++) {
    phrase[row * 4] = row % 3 ? 0xff : 36 + (seed % 48);
    phrase[row * 4 + 1] = row % 3 ? 0xff : 0;
  }
  r.phrases[seed] = phrase;
  r.instruments[0] = Uint8Array.of(seed & 0x0f, 6, 6, 0, 0, 0, 0, 0xff, 0, 0, 0, 0);
  r.instruments[1] = version < 4
    ? Uint8Array.of(0, 0, 0, 0, 0, 0, 3, DMC_KIT, 0, 0, 0, 0)
    : Uint8Array.of(0, 0, 0, 0, 0, 0, 3, 0xff, 0, 0, DMC_KIT, 0);
  return r;
}

/** `songModel` encoded as a whole catalog record (its 16-byte header and payload), at record `version`. */
export const songRecord = (name: string, seed: number, version = 7): Uint8Array =>
  A.encodeRecord(songModel(name, seed, version));

/** A 64 KB current (v2) battery holding `names` at record `version` (seeds `first`, `first + 1`, ...), banks 0 to 3
 *  zero. */
export function currentSave(names: string[], version = 5, first = 1): Uint8Array {
  const save = A.makeEmptySave();
  names.forEach((n, i) => A.writeRecord(save, i, songRecord(n, first + i, version), A.CURRENT_LAYOUT));
  return save;
}

/** A 64 KB legacy (v1) battery holding `names` at record `version`: the RSAV header at 0x6000, as makeEmptySave writes
 *  the current one. */
export function legacySave(names: string[], version = 3, first = 1): Uint8Array {
  const save = new Uint8Array(A.kSaveSize);
  save.set([0x52, 0x53, 0x41, 0x56], A.LEGACY_LAYOUT.offset);
  save[A.LEGACY_LAYOUT.offset + 4] = A.LEGACY_LAYOUT.version;
  names.forEach((n, i) => A.writeRecord(save, i, songRecord(n, first + i, version), A.LEGACY_LAYOUT));
  return save;
}

/** `save` with `model` expanded into banks 0 to 3 as its working song, linked to slot `linkedTo` (null: unlinked). */
export function withWorking(save: Uint8Array, model: any, linkedTo: number | null): Uint8Array {
  const out = save.slice();
  out.set(A.writeWorking(model), 0);
  out[A.BANK_DATA * A.WRAM_BANK_SIZE + A.SAVE_CURRENT_ENTRY_OFFSET] = linkedTo ?? 0xff;
  return out;
}

/** `save` in a cart's 65 KB battery file (the 64 KB image and a 1 KB tail), the container the old fixtures were. */
export function srm(save: Uint8Array): Uint8Array {
  const out = new Uint8Array(0x10400);
  out.set(save, 0);
  return out;
}

/** The stand-ins, each named after the real save's shape it takes, at its records' version: one v5 song whose working
 *  song (the live RAM, so a v7 model) is linked to it and differs; five v3 songs; one v5 song; one v5 record. */
export const currentOne = (): Uint8Array => withWorking(currentSave(["MYSONG"], 5), songModel("MYSONG", 42), 0);
export const legacyFive = (): Uint8Array => legacySave(FIVE, 3);
export const legacyOne = (): Uint8Array => legacySave(["EXTRA"], 5, 9);
export const extraRecord = (): Uint8Array => songRecord("EXTRA", 9, 5);
```

  **Prove the helper loads and the stand-ins hold their versions**, once, in a scratch copy
  (`.superpowers/part6/d1-saves/tests/`: `rig.ts`, `saves.ts` and one test) run as the leg runs `test/cli`: the test
  imports `legacyFive`, `currentOne` and `extraRecord` from `./saves.js` (a helper with a top-level `await`) and
  asserts `listSongs(legacyFive())` is the five names at version 3, `listSongs(currentOne())[0].version` is 5,
  `decodeRecord(extraRecord()).recordVersion` is 5, and `loadSongToWorkingInSav(currentOne(), 0)` is not null. If the
  harness does not load a helper with a top-level `await`, `saves.ts` exports `async function saves()` returning the
  builders instead, every later test awaits it once at its top, and the report says so.

- [ ] **`test/cli/rom-rules.test.ts`**:

```ts
// The cart rule pack.json publishes agrees with this pack's detector (ts/romDetect.ts's isRisaRomHeader, served as
// pack:risa/app) on every header risa's releases carry: a ROM the index offers risa for is one the pack's provider
// gives its roles once installed. The rule is the iNES 2.0 header's exact bytes every release from 0.9.1 to 2.3.0
// shares (NES 2.0, mapper 5 with battery and vertical mirroring, 64 KB PRG-NVRAM), not a text marker: only 2.3.0
// carries one in its header. The grammar has no bit masks, so for real ROMs the rule is a strict subset of the
// detector, which is the safe direction (the rule only suggests an install; the provider decides the roles). No risa
// ROM is committed anywhere: the headers are written here, and the released ROMs are checked when the run names the
// resources tree.
import { test, expect, bootSession, parseRomRules, romRulesProblems, matchRules, memoryReader } from "retroplug-cli";
import { app, packFile, resource } from "./rig.js";

const s = bootSession();
const pack = packFile(s, "pack.json");
const rules = parseRomRules(pack.romRules, pack.provides.platforms);
const { isRisaRomHeader } = await app();

/** A 16-byte iNES header from its bytes 0 to 12 (the rest zero), with `marker` written at 16 when given. */
function header(hex: string, marker?: string): Uint8Array {
  const b = new Uint8Array(marker ? 0x150 : 16);
  for (let i = 0; i < hex.length / 2; i++) b[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  if (marker) for (let i = 0; i < marker.length; i++) b[16 + i] = marker.charCodeAt(i);
  return b;
}
// Bytes 0 to 12 of the releases 1.0.0 to 2.3.0: byte 10 a0 (64 KB PRG-NVRAM), byte 12 00 on NTSC and 01 on PAL.
const RELEASE_NTSC = "4e45531a200453080000a00000";
const RELEASE = "4e45531a200453080000a00001"; // PAL

async function agree(bytes: Uint8Array, name: string, claimed: boolean) {
  expect(isRisaRomHeader(bytes), `${name}: the detector`).toBe(claimed);
  expect(await matchRules(rules, name, memoryReader(bytes)), `${name}: the rule`).toEqual(claimed ? [0] : []);
}

test("pack.json's cart rule is well formed: risa's header bytes, on .nes, for the nes platform", () => {
  expect(romRulesProblems(pack.romRules, pack.provides.platforms)).toEqual([]);
  expect(rules.length).toBe(1);
  expect(rules[0].platform).toBe(undefined); // a cart rule
  expect(rules[0].extensions).toEqual([".nes"]);
  expect(pack.romRules[0].bytes).toEqual([
    { at: 0, hex: "4e45531a" }, { at: 6, hex: "5308" }, { at: 10, hex: "a0" },
  ]);
  expect(pack.requires.platforms).toEqual(["nes"]);
});

test("the rule and the detector agree on the headers risa's releases carry", async () => {
  await agree(header(RELEASE), "risa-2.2.1-pal.nes", true);
  await agree(header(RELEASE_NTSC), "risa-2.2.1-ntsc.nes", true);
  await agree(header(RELEASE, "RISA230"), "risa-2.3.0-pal.nes", true);
  await agree(header("4e45531a200153080000a00001"), "risa-0.9.1-pal.nes", true); // 8 KB CHR
  await agree(header(RELEASE, "RISA-SYNC"), "risa-pal-sync.nes", true); // the sync prototype
});

test("a header the detector accepts and the rule leaves out is the documented subset", async () => {
  const mirrored = header("4e45531a200452080000a00000"); // horizontal mirroring
  const volatile = header("4e45531a200453080000a70000"); // 64 KB PRG-NVRAM and volatile PRG-RAM
  for (const [bytes, name] of [[mirrored, "h.nes"], [volatile, "v.nes"]] as const) {
    expect(isRisaRomHeader(bytes), `${name}: the detector`).toBe(true);
    expect(await matchRules(rules, name, memoryReader(bytes)), `${name}: the rule`).toEqual([]);
  }
});

test("headers the detector refuses, the rule refuses too", async () => {
  await agree(header("4e45531a200453000000a00000"), "ines1.nes", false); // iNES 1.0
  await agree(header("4e45531a200443080000a00000"), "mmc3.nes", false); // mapper 4
  await agree(header("4e45531a200451080000a00000"), "nobattery.nes", false); // no battery
  await agree(header("4e45531a200453080000900000"), "nvram32.nes", false); // 32 KB PRG-NVRAM
  await agree(new Uint8Array(16), "blank.nes", false);
});

test("another extension is the rule's refusal alone, and a bare header is the rule's alone", async () => {
  expect(isRisaRomHeader(header(RELEASE))).toBe(true);
  expect(await matchRules(rules, "risa.bin", memoryReader(header(RELEASE)))).toEqual([]);
  // The detector reads a whole 16-byte header; the rule only the bytes it names, so 11 to 15 bytes are its alone.
  const bare = header(RELEASE).subarray(0, 12);
  expect(isRisaRomHeader(bare)).toBe(false);
  expect(await matchRules(rules, "bare.nes", memoryReader(bare))).toEqual([0]);
  const short = header(RELEASE).subarray(0, 10); // ends before byte 10
  expect(await matchRules(rules, "short.nes", memoryReader(short))).toEqual([]);
});

test("every released risa ROM in the resources tree matches the rule and the detector", async () => {
  const roms = ["0.9.1", "1.0.0", "2.0.0", "2.1.0", "2.2.0", "2.2.1", "2.3.0"].flatMap((v) =>
    (["ntsc", "pal"] as const).map((r) => `roms/risa/risa-v${v}/risa-${v}-${r}.nes`));
  roms.push("roms/risa/risa-ntsc-sync.nes", "roms/risa/risa-pal-sync.nes");
  for (const rel of roms) await agree(resource(s, rel), rel.split("/").pop()!, true);
});
```

  (The headers were checked against the released ROMs' own bytes and both answers while planning, Where this sits.)
- [ ] **`test/cli/sync-node.test.ts`**: `ts/test/risaSync.test.ts`'s 14 cases by name, bodies unchanged, over:

```ts
// rp.risa.sync (ts/risaSyncNode.ts) as this pack's protocol half ships it, driven through the SDK's NodeRig: the DAW
// transport as risa's host-sync byte stream on its `bytes` output (the 5-byte F9 locate, FA start, F8 clocks at 24
// PPQN, FC stop), into the N8 FIFO a 2.3.0 build reads. The locate arithmetic's pure cases are ./sync-locate.test.ts's.
import { test, expect, bootSession, NodeRig, type BlockSpec, type Sent } from "retroplug-cli";
import { packFile, protocolNodes } from "./rig.js";

const s = bootSession();
const [risaSyncNode] = await protocolNodes();
const RISA_SYNC_NODE_TYPE: string = packFile(s, "pack.json").provides.nodeTypes[0];
```

  then two cases:

```ts
test("the protocol half defines rp.risa.sync alone, which risa-sync places", async () => {
  // The halves tool builds the half from package.json's protocol member; pack.json provides the type it defines.
  expect((await protocolNodes()).map((n) => n.id)).toEqual(["rp.risa.sync"]);
  expect(packFile(s, "pack.json").provides.nodeTypes).toEqual(["rp.risa.sync"]);
  expect(packFile(s, "package.json").retroplug.protocol.roles).toEqual({ "risa-sync": "rp.risa.sync" });
});

test("its ports are the protocol entry package.json declares: one bytes output into its system, no MIDI in", () => {
  expect(packFile(s, "package.json").retroplug.protocol.nodes).toEqual([
    { type: "rp.risa.sync", midiIn: null, writes: ["bytes"] },
  ]);
  const port = (p: { dir: string; kind: string; id: string }) => `${p.dir} ${p.kind} ${p.id}`;
  expect(risaSyncNode.descriptor().ports.map(port)).toEqual(["out bytes bytes"]);
});
```

  (If `risaSync.test.ts:16`'s port expectations differ from `out bytes bytes`, the old case's are the truth: use them in
  both and say so.)
- [ ] **Section 9d** of `tools/run-cli-ts-tests.sh`, after 9c's refusal leg and before 9e, with the two lists at column
  0 (the by-hand script reads them by `^RISA_`):

```bash
# 9d. risa's own tests (packages/risa/test/cli, then test/parity), SDK-only, run as its repo will run them: from the
#     pack's folder (a case reads pack.json, package.json and its records there), on Mesen (beside the CLI, or installed
#     in the pack mode) with the in-tree risa pack on the path. risa's ROMs and the risa-written saves its oracle cases
#     read are in no repo: they are the local resources tree (RETROPLUG_RESOURCES_DIR, else ../resources), handed over
#     as `-- --resources <dir>` only where it holds roms/risa. Each file whose cases need it may skip its count
#     (RISA_CLI_SKIPS, RISA_PARITY_SKIPS), so a run without the tree (CI's) runs the public set and any other skip
#     fails; a by-hand full run passes the tree and allows none (spec/06).
RISA_CLI_SKIPS="rom-rules=1"
RISA_PARITY_SKIPS=""
RSD="$REPO/packages/risa"
RSP="$(packpath "$PACKS/risa/$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$RSD/pack.json" | head -1)")"
RES_DIR="${RETROPLUG_RESOURCES_DIR:-$REPO/../resources}"
RES_ARGS=()
if [ -d "$RES_DIR/roms/risa" ]; then RES_ARGS=(-- --resources "$(cd "$RES_DIR" && pwd)"); fi
RISA_ALLOW=()
for a in $RISA_CLI_SKIPS; do RISA_ALLOW+=(--allow-skip "$a"); done
(cd "$RSD" && RETROPLUG_PACK_PATH="$RSP" "$CLI" test test/cli --out "$TMP/build-risa" --fail-on-skip \
	${RISA_ALLOW[@]+"${RISA_ALLOW[@]}"} ${RES_ARGS[@]+"${RES_ARGS[@]}"}) >"$TMP/risa.out" 2>&1
check "risa: the pack's own tests pass" 0 $?
contains "risa: ...every file ran" "$TMP/risa.out" "PASS: 2/2 test file(s) ok"
```

  (Tasks 8 to 12 raise the count as files land, and each adds its gated files to `RISA_CLI_SKIPS`; Task 13 adds the
  parity run.) The script's header (`:25-27`) says risa's own tests run from its folder, as Mesen's do.
- [ ] **The licence**: `cp LICENSE packages/risa/LICENSE`, staged by name; `cmake --build build --target
  retroplug-risa-pack -j"$(nproc)"` stages it into `build/packs/risa/0.1.0/LICENSE` (check).
- [ ] **Verify** (exit 0 each): `cmake --build build --target retroplug-risa-pack retroplug-risa-pack-archive
  retroplug-cli -j"$(nproc)"` (the tool accepts the rule); `.superpowers/part6/d1-risa-leg.sh public` and `full`
  (2 files each; `full` with no skip); `.superpowers/part6/d1-tc.sh --restage`; `pnpm test:cli-ts`; `pnpm
  test:cli-ts:packs`; `pnpm test risa` (the old package tests still run); `pnpm test source-literals`; `pnpm
  typecheck`; `pnpm check:boundaries`.
- [ ] **Commit:** `risa: its tests start SDK-only in test/cli, its pack gains the cart rule, its requires and a LICENSE`

### Task 8: risa's ROM, runtime, sync, views, detection and kit code, SDK-only

**Files:** create `packages/risa/test/cli/{kit,rom,runtime,sync-translator,sync-locate,ui-views,detect,
kit-format}.test.ts`; modify `tools/run-cli-ts-tests.sh` (the count, 10).

- [ ] **`kit`, `rom`, `runtime`, `sync-translator`, `sync-locate`, `ui-views`**: the `ts/test` files of the same
  subject, every case by name and every body, by the porting rules (`risaRomFull`/`risaRom` from `./fixtures.js`;
  `overlayView`, `risaDebug`, `risaDebugOverlay` from `await viewsHalf()`; `Host`, `SystemInfo`, `UiHost` local types).
  Their headers keep the old explanations and add "Moved from packages/risa/ts/test/<name> (part 6d-1)."
- [ ] **`detect.test.ts`**: `packages/retroplug/test/risa/detect.test.ts`'s five cases by name; `:29` and `:75` call
  the provider itself (`const kinds = (platform: string, header: Uint8Array) => RISA_ROM_PROVIDER({ platform, header
  }).map((r: { kind: string }) => r.kind)`; read `RomProvider`'s input in `packages/core/ts/systemRoles.ts` and pass
  what it names), so the old assertions hold as written; and new "the provider's roles reach a booted system":
  `addSystem` of `stage(s, "r.nes", risaRomBoot())` and of `stage(s, "s.nes", <risaRomBoot() with "RISA230" at
  16>)`; their `view()` role kinds include `risa` and `risa-assets`, and `risa-sync` only on the second; each removed.
- [ ] **`kit-format.test.ts`** (header: risa's kit bank format, tracker's NES DMC bank under risa's id, as its tool and
  the driver compile it):
  1. "the pack registers tracker's DMC format under risa, and the driver dispatches it":
     `(await app()).default.kitFormats` is `[RISA_KIT_FORMAT]` (`toBe` on the element) with id `"risa"`; then
     `kit-formats-risa.test.ts:16`'s second line's subject on the real driver: `s.audio.compileKitFormat("risa",
     spec)` writes an 8 KB populated bank.
  2. `kit-formats-risa.test.ts:70`'s case by name, verbatim over its scripted runner (copied with its `scriptedRunner`;
     the request and result types local `any`-shaped, `OfflineRunError` from the app half, so `kitJobs.ts:38`'s
     `instanceof` holds).
  3. `risa-kit.test.ts:38`'s and 4. `:96`'s cases by name, through `s.audio.compileKitFormat("risa", ...)`, the WAVs
     written under `s.backend.configDir()` by a local `writeSine` (a 16-bit PCM WAV, Task 3's `wav()` shape at the old
     frequencies and lengths), `bankToModel`, `isBankPopulated`, `dpcmDecode`, `assembleKitBank` from the app half.
- [ ] **Verify** (exit 0 each): the leg by hand, `public` and `full` (10 files); `.superpowers/part6/d1-tc.sh`;
  `pnpm test:cli-ts`; `pnpm test:cli-ts:packs`; the old files still pass (`pnpm test risa`, `pnpm test risa/detect`,
  `pnpm test kit/kit-formats-risa`).
- [ ] **Commit:** `risa: its ROM, runtime, sync, views, detection and kit cases are SDK-only tests`

### Task 9: risa's save codec on synthetic saves, and its oracle cases on risa's own bytes

**Files:** create `packages/risa/test/cli/{sav,record,working,load,song-ops,song-ops-safety,render-hooks,
oracle}.test.ts`; modify `tools/run-cli-ts-tests.sh` (the count, 18; `oracle=15` joins `RISA_CLI_SKIPS`).

- [ ] **The public files**, each case as the mapping table's package rows say, by the porting rules: `sav` (7), `record`
  (`:88`, `:93`, and the new every-version round trip), `working` (`:45`, `:56`, `:110`, `:145`, `:156`, `:170`, the
  new pre-v7 envelope case and the new pre-v4 DMC case), `load` (5), `song-ops` (`:54`, `:65`, `:72`, `:79`, `:87`,
  `:93`, `:100`, and the four "(synthetic catalog)" twins of `:30` to `:48`: the op on `legacyFive()` /
  `extraRecord()`, the names it lists, and a re-parse), `song-ops-safety` (21), `render-hooks`
  (`renderHooks.test.ts`'s 3, and `render-classify-risa.test.ts:50` as the table says, its spawned render
  `cli(["render", rom, "--sav", sav, "--song-index", "0", "--out", wav])` from the config folder: a non-zero exit, the
  message on stderr, no WAV at `wav`).
- [ ] **The new working case** "writeWorking upgrades a pre-v7 pulse instrument's envelope in place, every branch": for
  each `env` of 0, 8, 3 and 12 (and `vol` 9), a `songModel("MYSONG", 7)` with `recordVersion` 5 and instrument 0
  `[0, vol, env, 0, 0, 0, 0 /* pulse */, 0xff, 0, 0, 0, 0]`; `writeWorking`'s instrument 0 is `working.test.ts:83-96`'s
  expectation for that branch (the same three formulas).
- [ ] **The new record case**, in rc `record.test.ts`, "every record version 2 to 7 round-trips through
  encodeRecord/decodeRecord byte for byte": for each version, `songRecord("V<n>", 5, n)` decodes at version `n` with
  its name, re-encodes to the same bytes, and `expandRecordToWorking` of it is a 32 KB image. **The new DMC case**, in
  rc `working.test.ts` (the mapping table's row), "a pre-v4 DMC instrument's kit index moves to byte 10 on
  expansion": `expandRecordToWorking(songRecord("OLD", 3, 3))`'s instrument 1 (bank 1, `0x1280 + 12`) holds
  `DMC_KIT` at byte 10, and a v5 record's the same, untouched. Both go red once with `migrateInstruments`'
  `dmcMove` forced false, or `encodeRecord` writing version 7 whatever the model says (scratch edits of the pack,
  restored, its pack rebuilt): record which fails.
- [ ] **`oracle.test.ts`** (header: the cases whose subject is risa's own bytes: a battery, a record or a catalog edit
  written by risa or its tools, which the pack's codec must read or reproduce exactly. No repo carries those bytes: they
  are the user's local resources tree, `roms/risa/fixtures/` (written from RetroPlug's history by
  `.superpowers/part6/d1-extract-risa-fixtures.mjs`), so every case here skips, counted, without `--resources`; the
  expected names, versions and lengths are read from the goldens there, so this file states none of risa's data): the 15
  "or" rows of the mapping table, each with its old name (and " (risa's own bytes)" where the table says), every
  assertion kept. `savBytes(k)` becomes `oracleFile(s, `${k}.bin`)`, `opBytes(k)` and `recordBytes(k)` the same, the
  goldens `oracleJson(s, "<name>")`; a literal of the real save becomes its golden's field or a value derived from the
  input's own listing (`:30`'s expected names are `names(MULTI)` less index 2). `record.test.ts`'s `summarize` comes
  along unchanged, and both files' `blumarblRecord` as `v5Record` (the same body). All 15 are written here, the
  battery listing's real form (`battery-listing-risa.test.ts:10` + " (risa's own bytes)": its row's name, version and
  length from `golden/v2_blumarbl.json`) included; Task 10 writes only the public form.
- [ ] **No risa data in the files**: `git grep -n -w -E
  'HOU8|HOU|DBZ|DBZ2-F|FUNK0|4XTREME|BLUMARBL|RAVER|ECOLISOL|HEVY|LETGO|6905|3226|1649|2262' -- packages/risa/test`
  prints nothing (a hit is a literal to derive).
- [ ] **The oracle cases are real**, once: `.superpowers/part6/d1-risa-leg.sh full oracle` passes 15 with no skip.
  Then a mutated tree: `M=.superpowers/part6/d1-res-mut; mkdir -p $M/roms/risa && cp -r
  /workspaces/resources/roms/risa/fixtures $M/roms/risa/`, one byte of `$M/roms/risa/fixtures/del_multi_2.bin` changed
  with a `node -e` one-liner (a scratch file, not a tracked one), and `RISA_RES=$PWD/$M
  .superpowers/part6/d1-risa-leg.sh full oracle` fails in `:30`'s port alone; record it, then `rm -rf $M` (it is a copy
  of risa's data).
- [ ] **Verify** (exit 0 each): the leg by hand, `public` (18 files, 16 skips: `rom-rules` 1, `oracle` 15) and `full`
  (no skip); `.superpowers/part6/d1-tc.sh`; `pnpm test:cli-ts`; `pnpm test:cli-ts:packs`; `pnpm test risa` (the old
  ones still pass).
- [ ] **Commit:** `risa: its save codec is tested SDK-only on synthetic saves, and on risa's own bytes where the resources tree is`

### Task 10: risa's catalogs, working song, import and battery listing

**Files:** create `packages/risa/test/cli/{catalog,song-import}.test.ts`; modify `tools/run-cli-ts-tests.sh` (the
count, 20).

- [ ] **`catalog.test.ts`** (header: risa's half of RetroPlug's catalog, working-song and battery-listing tests: the
  catalog's answers the shell's tracker host asks for; the store's flows are RetroPlug's, on its fixture tracker cart):
  `risa-catalogs.test.ts`'s 5, `risa-working-song.test.ts`'s 11 and `battery-listing-risa.test.ts:10` by name, as the
  mapping table says. `:17` builds the menu model once (`await menuModel(s)`), stages and boots `risaRomBoot()` and
  `plainNes()`, and removes both. The battery listing's rows are `risaIntegration.batteryListing.describe(save)` for
  `currentSave(["ALPHA", "BRAVO"])` (v5 records): `  [ 0] ALPHA     v5  <len>B` and `  [ 1] BRAVO ...` (read the
  old line's padding off `battery-listing-risa.test.ts:13` and the composer in `ts/risaIntegration.ts`; `<len>` is
  `recordBytesAt(save, CURRENT_LAYOUT, i).length`), its `name` `risa` and `noun` `song`.
- [ ] **`song-import.test.ts`**: `song-import-risa.test.ts:70` (risa's half), `:96` and `:108` as the mapping table
  says.
- [ ] **Verify** (exit 0 each): the leg by hand, `public` and `full` (20 files); `.superpowers/part6/d1-tc.sh`; `pnpm
  test:cli-ts`; `pnpm test:cli-ts:packs`; the old files still pass (`pnpm test tracker/risa`, `pnpm test
  hosts/battery-listing-risa`, `pnpm test menu/song-import-risa`).
- [ ] **Commit:** `risa: its catalogs, working song, import and battery listing are SDK-only tests`

### Task 11a: risa's roles, assets and ROM patch on a real session

**Files:** create `packages/risa/test/cli/{roles,assets-role,asset-files,rom-patch}.test.ts`; modify
`tools/run-cli-ts-tests.sh` (the count, 24).

- [ ] **`roles.test.ts`** (header: the cart's half of RetroPlug's role-registry, store-graph, sync-latency and
  planned-document tests), each case removing its systems: "the pack's roles are risa, risa-assets, risa-sync"
  (`(await app()).default.roles` kinds); "a risa image's roles are Mesen's, the N8's, then risa's, and risa-sync only
  with the marker" (`view().roles` of `risaRomBoot()`: `["mesen", "nes-n8-midi", "risa", "risa-assets"]`; with `RISA230`
  at 16, the same then `"risa-sync"`); "risa-sync declares no host-latency hook"; "setPipeline places risa-sync as its
  node, leaving nothing out" (`new DirectGraph(s.backend, s.project.graph)`, the marked image added at an id of its own,
  `setPipeline(id, [{ kind: "risa-sync", config: {} }], (r) => left.push(r))` true with `left` empty, then
  `setPipeline(id, [])` true; removed); and "whatever a loaded project stores for risa-sync, its node is handed settings
  it accepts" (smsggdj's `roles.test.ts` case 6, `/workspaces/RetroPlug-smsggdj/test/cli/roles.test.ts`, over
  `store-graph-carts.test.ts`'s `ADVERSARIAL` configs for `risa-sync`, its `warned()` copied from
  `packages/retroplug/test/_warnings.ts`; prove the `systemCount()` check can fail once, as 6c-1's Task 9 did, and
  record it).
- [ ] **`assets-role.test.ts`**: `risa-assets.test.ts`'s 8 cases by name, as the mapping table says. A case's patched
  ROM is `RisaRom.fromBytes(<the file's 16-byte header, then readMemory(id, MemoryRegion.Rom), then readMemory(id,
  MemoryRegion.Vram)>)` read after `reset(id)` (the planning probe's form; `Vram` is the CHR a font override
  patches); "on-disk .nes untouched" is `s.backend.readFile(rom)` against the staged bytes. A linked `.chr` or `.rkit`
  is written under `s.backend.configDir()`.
- [ ] **`asset-files.test.ts`**: `asset-file-actions-carts.test.ts`'s 10 cases for risa (`CONSOLES[...]` risa's entry),
  names `risa: <the old suffix>`, through `menuModel` (`select` with `browse` answers; a cancelled browse is `browse:
  null`); written files read back with `s.backend.readFile`; the override recorded is the system's `risa-assets` config
  (`s.project.systems.view()`), and the ROM on disk unchanged. Read the old file's `boot()` and `Harness` for what each
  case needs; the trackfix twins in `menu/asset-file-actions.test.ts` show the same flows.
- [ ] **`rom-patch.test.ts`**: `rom-patch-risa.test.ts:36` by name, as the mapping table says (`confirm` on
  `risa-patch-rom`; the `.nes` read back, its theme decoded as the old case did).
- [ ] **Verify** (exit 0 each): the leg by hand, `public` and `full` (24 files); `.superpowers/part6/d1-tc.sh`; `pnpm
  test:cli-ts`; `pnpm test:cli-ts:packs`.
- [ ] **Commit:** `risa: its roles, asset overrides and ROM patch are SDK-only tests on a booted synthetic image`

### Task 11b: risa's menu and its recorded subtrees

**Files:** create `packages/risa/test/cli/{menu,menu-recorded}.test.ts`, `packages/risa/test/cli/menuRig.ts`,
`packages/risa/test/cli/recorded-menu.json`; modify `tools/run-cli-ts-tests.sh` (the count, 26).

- [ ] **`menu.test.ts`**: `menu/risa.test.ts`'s 21 cases by name, as the mapping table says. A case stages its ROM
  (`risaRomBoot()` or `risaRomFull()`) and its battery beside it (`<name>.sav`), boots it with `addSystem`, runs rows
  with `m.select` / `m.confirm` / `m.cycle` (each run's `system` is the id to read next: a song Load or Delete reboots),
  and reads the battery with `s.backend.readSram(id)`. Each old `sameBytes` / list assertion keeps its form on the
  stand-in's values. `:104` stages `risaRomBoot("9.9.9")`.
- [ ] **`menuRig.ts`**: `/workspaces/RetroPlug-smsggdj/test/cli/menuRig.ts` with its header naming risa.
- [ ] **`menu-recorded.test.ts`**: smsggdj's (`/workspaces/RetroPlug-smsggdj/test/cli/menu-recorded.test.ts`) with two
  cases, `risa` (`risaRomBoot()`, no battery) and `risa-songs` (`risaRomBoot()` with `legacyFive()` as its `.sav`), the
  subtree `inst-risa`, the record `test/cli/recorded-menu.json`, the variable `RP_RISA_MENU_UPDATE`; cases "<name>: the
  inst-risa subtree is the recorded one", "the records are exactly the cases" and "risa: the inst-risa subtrees hold no
  cycler" (its comment as smsggdj's). Its header says the old records' `dialogs` were `{}`, so there is no dialog case.
  Take the record: `(cd packages/risa && RP_RISA_MENU_UPDATE=1 ../../build/bin/retroplug-cli --pack
  "$PWD/../../build/packs/risa/0.1.0" test test/cli menu-recorded --out ../../.superpowers/part6/d1-record)`.
- [ ] **Hold it to the old records**: `node .superpowers/part6/d1-compare-menu.mjs <base>` exits 0 printing "same",
  "none in the subtree" and "empty" for both. A difference is reported, not re-recorded around.
- [ ] **Verify** (exit 0 each): the comparison; the leg by hand, `public` and `full`, without the variable (26 files);
  `.superpowers/part6/d1-tc.sh`; `pnpm test:cli-ts`; `pnpm test:cli-ts:packs`; the old files still pass (`pnpm test
  menu/risa`, `pnpm test menu/recorded-trees-carts`).
- [ ] **Commit:** `risa: its instance menu and its recorded subtrees are SDK-only tests on a booted synthetic image`

### Task 11c: risa's CLI tools

**Files:** create `packages/risa/test/cli/{cli-tools,rom-tool}.test.ts`, `packages/risa/test/cli/recorded-help.json`
(`cp packages/retroplug/test/cli/recorded-help-carts.json packages/risa/test/cli/recorded-help.json`); modify
`tools/run-cli-ts-tests.sh` (the count, 28).

- [ ] **`cli-tools.test.ts`**: the four rows of the mapping table (`cli-carts:15`'s cart half, `:21`, `:31`, `:42`);
  the tools are `(await cliHalf()).default` (read `packages/core/ts/cliTool.ts` for `defineCliTools`' value), the index
  a spawned `cli(["--help"])`'s stdout. The record is read relative to the pack's folder.
- [ ] **`rom-tool.test.ts`**: `risa-rom-cli.test.ts`'s five cases by name on a staged `risaRomFull()`, each verb a
  spawned `cli(["risa-rom", <verb>, ...])` from the config folder, every file-level assertion kept; the two that booted
  the result construct it with `addSystem` and render one block (the synthetic PRG runs nothing: the real boot is
  Task 12's `rom-tool-release`).
- [ ] **Verify** (exit 0 each): the leg by hand, `public` and `full` (28 files); `.superpowers/part6/d1-tc.sh`;
  `pnpm test:cli-ts`; `pnpm test:cli-ts:packs`; `pnpm test cli/cli-carts` still passes.
- [ ] **Commit:** `risa: its CLI tools' registry, help and verbs are SDK-only tests`

### Task 12: risa on its released ROMs, where the resources tree is

**Files:** create `packages/risa/test/cli/{risaSyncSong.ts,dsp-risa-sync,dsp-risa-sync-grid,dsp-risa-sync-locate,
layout-220,layout-230,kit-boot,live-load,overlay-live,render,rom-boot,rom-tool-release,runtime-live,songs-live,
working-dirty}.test.ts` (the helper without the suffix); modify `tools/run-cli-ts-tests.sh` (the count, 42;
`RISA_CLI_SKIPS` gains `dsp-risa-sync=2 dsp-risa-sync-grid=1 dsp-risa-sync-locate=2 layout-220=1 layout-230=1
kit-boot=2 live-load=1 overlay-live=1 render=5 rom-boot=1 rom-tool-release=2 runtime-live=1 songs-live=1
working-dirty=1`).

- [ ] **`risaSyncSong.ts`**: `packages/retroplug/test-native/risaSyncSong.ts` with its codec from `await app()` (it
  keeps RetroPlug's copy for the Reaper author until 6d-2); its header says so.
- [ ] **Each file** is the RetroPlug `test-native/` file the mapping table names, each case by name, every assertion,
  by the porting rules: ROMs by `releasedRom(s, "2.3.0")` / `"2.2.0"` / `"2.2.1"`, batteries by `resource(s,
  "roms/risa/<name>.srm")` or `oracleFile(s, "v2_blumarbl.bin")`, each staged into the config folder before it boots
  (a battery cart is never booted from the resources tree, which a flush would write). By the data rule: a song name
  the old case wrote as a literal (`BLUMARBL` at `risa-load.test.ts:38`, `:61`, `:62`, `risa-render.test.ts:29`,
  `risa-songs.test.ts:42`) is read at run time from the battery the case loads (`listSongs(battery)[0].name`, or
  `oracleJson(s, "v2_blumarbl")[0].name` for `v2_blumarbl.bin`); the identifier and comments `LETGO`
  (`dsp-risa-sync.test.ts:20`, `risa-220-layout.test.ts:18`, `:41`, `risa-230-layout.test.ts:21`, `:46`) become
  `SYNC_BATTERY` and "the song"; measured values (`ECOLI_PAL_MS`, the hff window) stay literals. `render.test.ts` holds
  `risa-render.test.ts:22`, `:32`, `:73`, `risa-render-hff.test.ts:13` and `risa-render-region.test.ts:22`, each a
  spawned `render`: the region case as written, with `--role mesen.region=ntsc` (Task 6b), `hff:true` and the length
  read off the child's `length:` line, against the PAL length the old file used (`risa-render-lib.ts`'s
  `ECOLI_PAL_MS`), the same `toBeCloseTo(0.84, 0.03)`. `overlay-live.test.ts` (header: the overlay's readout over a
  live core, the version identified from its PRG; `risa-overlay.test.ts:12`'s readout half): 2.2.1 PAL staged and
  booted for 1 s, then `overlayView`'s lines (from `await viewsHalf()`, built as rc `ui-views.test.ts` builds them, over
  `s.backend.readRam(id)` and the staged ROM's bytes) hold `v2.2.1`; read `ts/ui/overlayView.ts` for what it reads.
- [ ] **The first full run on the released ROMs**: `.superpowers/part6/d1-risa-leg.sh full` passes 42 files with no
  skip. Each value the old case recorded on the snapshot's local build (`risa-load`, `risa-render`, `-hff`, `-region`,
  `risa-rom`, `risa-rom-cli`, `risa-runtime`, `risa-songs`, `risa-kit`'s boots) is re-measured there: the report lists
  each such literal, its old value and its value on the release, and changes only those that differ.
- [ ] **Verify** (exit 0 each): Task 9's names grep, run again over every file this task wrote: `git grep -n -w -E
  'HOU8|HOU|DBZ|DBZ2-F|FUNK0|4XTREME|BLUMARBL|RAVER|ECOLISOL|HEVY|LETGO|6905|3226|1649|2262' -- packages/risa/test`
  prints nothing; the leg by hand, `public` (42 files, 38 skips in the listed files alone) and `full`;
  `.superpowers/part6/d1-tc.sh`; `pnpm test:cli-ts`; `pnpm test:cli-ts:packs`; and the old native files with the
  fixtures still pass: `RETROPLUG_RESOURCES_DIR=/workspaces/resources pnpm test:native risa`.
- [ ] **Commit:** `risa: its sync, layout, kit, load, render, runtime and battery cases run on the released ROMs where the resources tree is`

### Task 13: risa's exact goldens, in test/parity

**Files:** create `packages/risa/test/parity/{group,rig,digest,resources,scenes,blocks-tiny,run,sources}.ts`,
`packages/risa/test/parity/{risa,blocks-tiny-risa,render-baseline,kit-parity}.test.ts`,
`packages/risa/test/parity/baseline/{risa,blocks-tiny-risa}.json`,
`packages/risa/test/parity/golden/{render-baseline,kit-edges}.json`; modify `tools/run-cli-ts-tests.sh` (9d's parity
run; `RISA_PARITY_SKIPS="risa=2 blocks-tiny-risa=3 render-baseline=2"`); and, by the controller in the same commit,
`.github/workflows/build.yml`'s two CLI-tier steps (`:141-155`) gain `RP_KIT_GOLDEN_REQUIRE_TARGET: "1"` beside the
other two (the kit parity ran under it in the native tier, `:108-111`, `:124-127`); an implementer does not edit
`build.yml`, so the controller stages that edit before the implementer's commit and checks `git diff --check
.github/workflows/build.yml`.

- [ ] **The harness**, copied then given its header (Edit): `cp packages/mesen/test/parity/{group,rig,digest,
  resources}.ts packages/risa/test/parity/`; each header's "Moved from RetroPlug's ..." line becomes "Mesen's parity
  harness (RetroPlug-mesen's test/parity), copied: a cart's goldens ride Mesen's engine, so they run on its harness".
  **`blocks-tiny.ts` is written, not copied** (Write): only what `blocks-tiny-risa.test.ts` uses, `FL_RAGGED`,
  `FL_BUFFER`, `TINY_SPLITS`, the size predicates (`ONE`, `SMALL`, `BUFFER`, `BIG`, `ANY`) and `Edges`, taken from
  Mesen's copy (`packages/mesen/test/parity/blocks-tiny.ts:21-86`), whose `Edges` declares its field explicitly (the
  shell's `constructor(readonly blocks: number[])` is a parameter property, which `retroplug-cli test` refuses), its
  imports `cycle`, `even` from `./rig.js` and `type Blocks` from `./scenes.js` alone (Mesen's `NES_CHANNELS`, `ROMS`,
  `phrase` and `BOOT_MS` are not risa's); its header names both sources.
- [ ] **`scenes.ts`**: `test-native/parity/cartScenes.ts` with `CART_ROMS`' two paths built from `resourcesDir()` as
  Mesen's `gba.test.ts:17-19` does (a path naming the flag when no tree is given, so `needs` skips), and `frames` and
  `type Blocks` (both imported by `blocks-tiny-risa.test.ts:12` and `type Blocks` by `./blocks-tiny.js`) from the
  shell's `parity/scenes.ts`, exported; `d1-tc.sh` catches a missing type export the stripper would erase; header:
  moved from RetroPlug's `cartScenes.ts` (part 6d-1).
- [ ] **`risa.test.ts`**, **`blocks-tiny-risa.test.ts`**: the RetroPlug groups whole, imports flat, last line
  `runGroup("<group>", cases, import.meta.url);` as smsggdj's `sync-sms.test.ts`. The baselines unchanged: `cp
  packages/retroplug/test-native/parity/baseline/{risa,blocks-tiny-risa}.json packages/risa/test/parity/baseline/`.
- [ ] **`render-baseline.test.ts`** and **`golden/render-baseline.json`**: `cp
  packages/retroplug/test-native/golden/risa-render-baseline.json
  packages/risa/test/parity/golden/render-baseline.json` (whole, unchanged); the test is smsggdj's
  `render-baseline.test.ts` (`/workspaces/RetroPlug-smsggdj/test/parity/`) with `risa-render-cases.ts`'s four cases as
  CLI flags (`songIndex` `--song-index`, `durationMs` `--duration <n>ms`, `split` `--split`, `roles` `--role
  mesen.region=ntsc`), the ROM `releasedRom(s, "2.2.1")`, `ecoli_soul.srm` and `v2_blumarbl.bin` staged, each render
  `cli(["render", ...], envWith({ RETROPLUG_DETERMINISTIC: "1" }))` from `./run.js` (smsggdj's `run.ts`, with
  `keepAlive()` in its `cli`). "the matrix is the golden's" runs everywhere; "risa renders to the files the golden
  records" is gated (one skip); and `risa-render-baseline.test.ts:138` by name, gated (the second skip): the pins case
  rendered with `--pull-ms 100`, `37` and `250`, each sounding, each file's hash and size equal across the three.
- [ ] **`kit-parity.test.ts`**, **`sources.ts`**, **`golden/kit-edges.json`**: `risa-kit-parity.test.ts`'s two cases by
  name, every assertion. `heldToRecord` compiles `s.audio.compileKitFormat("risa", spec)` (risa's registered format,
  the one the driver and its tool dispatch) and `A.compileNesDmcKit(s.backend, spec)` (the app half's shared module,
  on the session backend's declared `offlineRun`, Task 3: the same queue), expects the two banks equal on every host,
  then holds the bank to the record (size everywhere, hash on `linux-x64-gnu13`, `RP_KIT_GOLDEN_REQUIRE_TARGET=1`
  refusing another host). `sources.ts` is `cp
  packages/retroplug/test-native/kit/sources.ts` then its header and any import made flat (only what the two cases use
  may stay). `golden/kit-edges.json` is `{ "target": <kit-edges.json's>, "cases": { <the two rows the cases read,
  verbatim> } }` (Write, the values copied).
- [ ] **9d's parity run**, after the test/cli run:

```bash
# ...and its exact goldens (test/parity: the parity groups, the render baseline, the kit parity), whose cores power on
# in a fixed state; CI's linux x64 job is their target and sets the REQUIRE_TARGET variables.
RISA_PALLOW=()
for a in $RISA_PARITY_SKIPS; do RISA_PALLOW+=(--allow-skip "$a"); done
(cd "$RSD" && RETROPLUG_DETERMINISTIC=1 RETROPLUG_PACK_PATH="$RSP" "$CLI" test test/parity \
	--out "$TMP/build-risa-parity" --fail-on-skip ${RISA_PALLOW[@]+"${RISA_PALLOW[@]}"} \
	${RES_ARGS[@]+"${RES_ARGS[@]}"}) >"$TMP/risa-parity.out" 2>&1
check "risa: the pack's exact goldens hold" 0 $?
contains "risa: ...every parity file ran" "$TMP/risa-parity.out" "PASS: 4/4 test file(s) ok"
```

- [ ] **Verify** (exit 0 each): the leg by hand, `full` (every hash compared, no skip) and `public` (3 + 4 + 3 + 2
  cases, 7 skipped); the `full` run once more with one digit of each golden changed in a scratch copy of the folder,
  failing (then discarded); `RP_PARITY_UPDATE=1` and `RP_RENDER_GOLDEN_UPDATE=1` full runs rewrite the goldens
  byte-identical (`git status --short packages/risa/test/parity` shows only the new files, unmodified); `pnpm
  test:cli-ts`; `pnpm test:cli-ts:packs`; `RETROPLUG_RESOURCES_DIR=/workspaces/resources RP_FAIL_ON_SKIP=1 pnpm
  test:native parity/risa` (the old groups still pass). If a golden does not hold on the SDK form, stop and report
  (never re-record to pass).
- [ ] **Commit:** `risa: its parity groups, render baseline and kit parity are SDK-only tests in test/parity, goldens whole; CI's CLI tier requires the kit target`

### Task 14: the old copies, risa's real data and their hooks go

**Files:**
- Delete (under `packages/retroplug/` unless named): the 20 `ts` files and 19 `native` files `carts.risa` lists,
  `test-ui/risa-overlay.test.ts`, `test/_cartPacks.ts`, `test/systems/cartFixtures.ts`,
  `test-native/parity/cartScenes.ts`, `test-native/risa-render-cases.ts`, `test-native/risa-render-lib.ts`,
  `test-native/golden/risa-render-baseline.json`, `test-native/parity/baseline/{risa,blocks-tiny-risa}.json`,
  `test/graph/golden/build-graph-roles-carts.json`, `test/menu/recorded-matrix-carts.json`,
  `test/cli/recorded-help-carts.json`, `scripts/gen-risa-record-fixtures.mjs`, `packages/risa/ts/fixtures.ts` and
  `packages/risa/ts/test/` whole (`git rm -r`).
- Modify `scripts/cart-tests.json`, `scripts/skip-baseline.json`, `scripts/run-native-tests.mjs` (`:126-129`, `:137`,
  `:272`, `:295-298`), `scripts/run-ui-tests.mjs` (`:335-342`), the root `package.json` (`test:native`,
  `test:native:packs`, `test:ui`, `test:ui:packs`), `packages/risa/package.json` (`./testFixtures` and the
  `devDependencies`' `@retroplug/testing`), `pnpm-lock.yaml`, `spec/06-build-test.md` (`:871`, `:1479-1483`), and the
  comments naming a deleted path.

- [ ] **Before deleting**, for each file in the list: every case is in the mapping table and its new home ran green in
  Tasks 2 to 13 (the full run included). A case with no home stops the task and is reported.
- [ ] **The data is outside the tree first**: `node .superpowers/part6/d1-extract-risa-fixtures.mjs --rev <base> --out
  /workspaces/resources/roms/risa/fixtures --check` exits 0.
- [ ] **The lists**: `carts.risa` keeps only what 6d-2 owns, `helpers: ["packages/retroplug/test-native/
  author-risa-rplg.ts", "packages/retroplug/test-native/risaSyncSong.ts"]`, its `ts`, `native`, `ui` and `cli` lists
  empty; the scan's header (`test/source-literals/cart-scan.mjs:2-5`) adds "risa's tests left the shell in 6d-1 for its
  pack's (packages/risa/test); its entry keeps the Reaper author's files until 6d-2, and the scan still knows its names,
  so a shell test that starts riding the cart fails as unlisted." `no-cart-literals.test.ts` does not change.
- [ ] **The skip baseline**: the 38 entries of deleted files go, each removed with the Edit tool (`native` and
  `native-packs` 18 each, `ui` and `ui-packs` `risa-overlay`): the list is `node -e 'const b =
  require("./packages/retroplug/scripts/skip-baseline.json"); for (const [s, v] of Object.entries(b)) console.log(s,
  Object.keys(v).filter((k) => /risa/.test(k)).join(" "))'`, which prints four empty lists after. Never
  `--update-skip-baseline` here: this box's fixtures would drop other files' CI entries.
- [ ] **The runners and scripts**: `run-native-tests.mjs` loses `RISA_SRC` and its comment, the `__RISA_SRC__` define,
  `risa-render-baseline` from `DETERMINISTIC_FILES` and the `__RISA_RENDER_GOLDEN__` define; `run-ui-tests.mjs`
  loses the `risa.nes` staging; `retroplug-risa-pack` leaves `test:native`, `test:native:packs`, `test:ui` and
  `test:ui:packs` (it stays in `test:cli-ts(:packs)`, the Reaper scripts and `retroplug-cli-packs`).
- [ ] **The package**: `package.json`'s `./testFixtures` export and `@retroplug/testing` devDependency go; `pnpm
  install`; the lockfile's diff is the risa importer's `@retroplug/testing` lines alone (read it).
- [ ] **spec/06**: `:870-876`'s example list drops `risa/record` and `packages/risa/ts/test/golden` (risa's tests are
  its pack's, `packages/risa/test`), and `test/risa/detect` leaves the shell's list (it was a cart file; now rc
  `detect.test.ts`); `:1479-1483`'s risa rows say risa's renders are its pack's (`packages/risa/test/parity/
  render-baseline.test.ts`: four cases, the NTSC one through `--role`, and the pull case through `--pull-ms`), naming
  no song (the battery files by their file names at most). `pnpm check:docs` passes.
- [ ] **Comments naming a deleted path** each name the case's new home (the mapping table) or RetroPlug's twin. Then
  this prints nothing:

```bash
git grep -n -E -e 'test-native/(risa-|dsp-risa-sync)|parity/(risa|blocks-tiny-risa)\.test' \
	-e 'cartScenes|_cartPacks|cartFixtures|-carts\.(test\.ts|json)|-risa\.test' \
	-e 'risa-(catalogs|working-song|assets\.test|autodetect|overlay)|test/risa/detect|menu/risa\.test' \
	-e 'risa-render-(cases|lib|baseline)|recordFixtures|opFixtures|testFixtures|gen-risa-record-fixtures' \
	-e 'risa/ts/(test|fixtures)|\brisa-working-dirty\b' -- ':!docs' ':!spec' ':!packages/risa/test' \
	':!tools/run-reaper-suite.sh' ':!tools/run-reaper-suite.ps1' ':!tools/author-risa-rplg.js' \
	':!packages/retroplug/test-native/author-risa-rplg.ts' ':!packages/retroplug/test-native/risaSyncSong.ts' \
	':!packages/lsdj'
```

  (The excluded files are 6d-2's and are not edited here, or LSDj's own `./testFixtures`; `packages/risa/test` names
  its sources in "Moved from" lines. Every other hit is a real leftover: `test-native/tracker-working-dirty.test.ts:2`
  names `risa-working-dirty` with no path, and the bare pattern catches it.)
- [ ] **Scratch copies of risa's data go**: `rm -rf .superpowers/part6/d1-extract/out .superpowers/part6/d1-res-mut`
  (gitignored, but copies on disk in the worktree); the resources tree's folder stays the only copy outside history.
- [ ] **No risa data left in the tree**: `git grep -n -I -E 'v2_blumarbl|legacy_4xtreme|multi_legacy|xtreme_record|
  raver_v7|del_multi_2|move_multi_0to3|append_multi_4x|replace_multi_1_4x' -- ':!docs' ':!spec'` prints only
  `packages/risa/test/cli/oracle.test.ts` and the other test files that read those files by name (file names, not
  bytes), and `git ls-files | xargs sha256sum` shares no hash with `/workspaces/resources/roms/risa/fixtures/*.bin`
  (a `node` one-liner comparing the two sets; it prints `0 shared`).
- [ ] **Verify** (exit 0 each): `pnpm test` (whole: no `risa/*` slug runs), `pnpm test source-literals`, `pnpm
  test:native`, `pnpm test:native:packs`, `pnpm test:ui`, `pnpm test:ui:packs`, `pnpm test:cli-ts`, `pnpm
  test:cli-ts:packs`, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm check:docs`; the leg by hand `public` and
  `full`; and `RP_TEST_WITHOUT_PACK=mesen pnpm test:native` fails only `nes-bench` (the gate's check).
- [ ] **Commit:** `test: risa's old test copies, its real save data and their runner hooks leave the tree; its cases are its pack's`

### Task 15: docs

**Files:** spec/02 (`:1834-1849`), spec/06, spec/07, spec/09 (check), spec/11 (`:179`, `:184`), spec/13 (`:47-60`),
spec/14 (section 9's list), `README.md` (check), `packages/native/test/packs/console-fixture/README.md` (check),
`docs/downloadable-packs-part6-design.md`.

- [ ] **spec/06**: the CLI tier and "What still loads Mesen" (`:1486-1535`): risa's tests are its pack's own,
  `packages/risa/test/{cli,parity}`, SDK-only, run by section 9d in both modes from the pack's folder, `--resources`
  handed when the tree holds `roms/risa`, each gated file allowed its count (`RISA_CLI_SKIPS`, `RISA_PARITY_SKIPS`);
  the by-hand full run (the tree, no allowance, `linux-x64-gnu13` for the goldens) is the only place risa's ROM cases
  and goldens run. Say the local cost: with the resources tree present, `pnpm test:cli-ts` and `:packs` each run the
  gated set too (several HFF renders of about 35 s, the parity groups), so a CI-shaped quick run sets
  `RETROPLUG_RESOURCES_DIR` to an empty folder. The parity section (`:1289-1290`, `risa` and `blocks-tiny-risa`
  "until part 6 moves them"): they are risa's pack's goldens. `:65`, `:75`, `:214` (risa's pack as the example
  target, the cli-packs dependency): true still, check. `:1202-1217` (the routing): no listed shell file rides risa
  now; the entry keeps the Reaper author's files. The trackfix paragraph: its kit format (`trackfix-kit`), its build
  0 (`TRAKFIX0`, the unsupported row) and its overlay case. The kit section: the SDK's `compileKitFormat` and
  `offlineRun`. The render section: `render`'s `--role` and `--pull-ms` (Task 6b), and the CLI leg that proves them on
  the fixture console.
- [ ] **spec/02** `:1834-1849`: risa's in-tree pack loads for its own tests' CLI leg (section 9d), no longer for shell
  cart tests; PACK_BUNDLED's "which risa's ... share" stays true (its halves still bundle them).
- [ ] **spec/11** `:179`, `:184`: `risa-autodetect` and `pnpm test:native risa-render` name the shell's trackfix twins
  and risa's pack's `render.test.ts` (gated) instead.
- [ ] **spec/13** `:47-60`: the code line keeps `packages/risa/ts/...` (until 6d-2); "Prove a change" becomes the leg by
  hand (`public`, then `full` with the resources tree), then the Reaper leg.
- [ ] **spec/14**: section 9d is risa's own tests (test/cli, then test/parity), 9g the SDK's kit compile on trackfix.
- [ ] **spec/07**: the Part 6 entry (`:210-221`): `:221` becomes "Risa: 6d-1 is built (risa's tests are SDK-only in its
  package, its real save data left the tree for the local resources tree, the shell paths it held are trackfix's);
  6d-2 (the repo, its CI and release, the downstream job, the live workflow's check, the index entry, the package and
  the Reaper leg leaving) is next; a dev standalone has no cart until then." `:689` (`dsp-risa-sync`) and `:885-888`
  (`risa-render`, `risa-autodetect`) name the pack's files or leave the entry if it no longer applies. New as a known
  limit in spec/06's CLI-tier text, not spec/07: risa's ROM cases and goldens run only on a by-hand run with the
  resources tree. No new spec/07 entry unless Task 16 left one the user chose to keep open.
- [ ] **The design doc**, section 8, after the 6d decisions: a "*Built (6d-1):*" paragraph: the halves tool names its
  TypeScript options for every half (a pack's bytes no longer depend on a tsconfig, which risa's class fields exposed);
  trackfix registers tracker's DMC kit format (the driver's dispatch to a pack's format, the slot re-assembly and the
  kit externals of a real half are held on it), its build 0 holds the `(Unsupported Version)` row, a pack's CLI tools
  closing the index is held on tsfix, and the views-half toggle runs fixture-free on trackfix; the SDK declares
  `AudioDriver.compileKitFormat` and `Backend.offlineRun`; `retroplug-cli render` takes `--role` and `--pull-ms`; the
  shell's tests name no song risa's saves hold; risa's tests are SDK-only in `packages/risa/test/cli` (42 files) and
  `test/parity` (4), the structural cases on synthetic saves the pack's codec writes at the real saves' record
  versions, the 15 oracle cases and every ROM case reading the local resources tree through `--resources` and
  skipping, counted, without it; its real save data (three batteries, risa's tool output, a song record, five goldens,
  a menu record) left the tree for `/workspaces/resources/roms/risa/fixtures/` (history keeps it); `pack.json` has the
  header-bytes rule, held to `isRisaRomHeader`, the package its `retroplug.requires` and RetroPlug's MIT LICENSE. The
  known gap until 6d-2, accepted by the user: three groups that ran on all four platforms run on linux x64 alone in
  RetroPlug's CLI tier (risa's own 112 pure cases, the 20 shell pure-tier risa files, and 7 native cases: risa-kit's
  two, risa-kit-parity's two, the two parity groups' baseline cases and the render baseline's matrix case); 6d-2's
  cart CI, on all four platforms, restores them. The status line names 6d-1 as built.
- [ ] **Verify** (exit 0): `pnpm check:docs`; `git grep -n "packages/risa/ts/test\|risa-render-cases\|risa-autodetect"
  -- spec` prints nothing.
- [ ] **Commit:** `docs: part 6d-1 is built: risa's tests are its pack's, its save data is local, its shell paths are trackfix's`

### Task 16: the coverage review (controller dispatches; an independent reviewer)

- [ ] **Dispatch** a reviewer that has not seen the implementation threads, with: this plan's mapping table; `git diff
  --stat <base>..HEAD -- packages/retroplug packages/risa packages/native/test/packs tools`; the logs of the last
  `d1-risa-leg.sh full` and `public` runs; and the instruction: for every deleted test file (`git show <base>:<path>`)
  and every file of `packages/risa/ts/test` at `<base>`, read each old case and its new home(s), and for **each old
  case, each assertion** say where it is held now (file and case), or that it is not; for each "shell, held" and
  "shell, new" row, read the named shell case and confirm it asserts the same property on the same code path; for each
  synthetic stand-in, confirm the ported case exercises the same branch the real save did (a legacy catalog where the
  old case used a legacy one, a linked working song where it was linked, a 65 KB container where it was raw, and the
  record version where the real save had a pre-v7 one: a v3 or v5 record where the old case decoded or expanded one,
  so `decodeRecord`'s version gates and `migrateInstruments`' DMC move and envelope upgrade still run); judge the two
  compositions the mapping table names (`risa-autodetect`'s end-to-end auto-detect, held by the trackfix twins, risa's
  probe unit and the gated render; `risa-overlay`'s live readout, held by `trackfix-overlay`, `ui-views` and the gated
  `overlay-live`) as `held` or `weaker`; for each
  oracle case, confirm every assertion survived and no risa literal was inlined; confirm every gated case ran in the
  full run's log and skipped only in the public one; flag any SDK-form case weaker than the old one (a dropped
  equality, a looser matcher, a threshold moved, a literal re-measured). Output:
  `.superpowers/part6/d1-coverage-review.txt`, one line per old case: `held` / `weaker: why` / `lost: why`. (The
  platform gap until 6d-2 is the user's accepted one; the review does not list it.)
- [ ] **Act on it**: every `weaker` or `lost` line is a fix task (a stronger case in the new home, or a shell case),
  committed before P2, or a line the user accepts in writing. With the review, the user is asked one question: that
  values measured by booting or rendering risa's ROMs and saves (the gated tests' literals such as `ECOLI_PAL_MS` and
  the hff window) and the blumarbl golden hashes (audio rendered from a snapshot-derived save) stay public, as the data
  rule and the survey's verdict hold; the answer is recorded (no change if they do). The review's file, that answer
  and the fixes' commits go in the gate's notes.

### Task 17: the gate, then the push (controller)

- [ ] Write `.superpowers/part6/gate-d1.sh` (below) and run it; every line of `gate-d1-local.txt` starts with `0`. A
  non-zero line is fixed in a task of its own, and the gate runs again.

```bash
#!/usr/bin/env bash
# Gate D6-1's local verify set: each command's exit code into gate-d1-local.txt, logs beside it.
cd /workspaces/cuttlefish
out=.superpowers/part6/gate-d1-local.txt
logs=.superpowers/part6/gate-d1-logs
S="$PWD/.superpowers/part6"
sdk="$S/sdk-gated1"
nores="$S/gated1-no-resources"
mkdir -p "$logs" "$nores"
echo "Gate D6-1 local, $(date -u +%FT%TZ), RetroPlug $(git rev-parse --short HEAD)" > "$out"
run() {
	local name=$1; shift
	"$@" > "$logs/$name.log" 2>&1
	echo "$? $name: $*" >> "$out"
}
req="RP_PARITY_REQUIRE_TARGET=1 RP_KIT_GOLDEN_REQUIRE_TARGET=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1"
run build ./build.sh
run typecheck pnpm typecheck
run boundaries pnpm check:boundaries
run docs pnpm check:docs
run test pnpm test
run native env $req pnpm test:native
run native-packs env $req pnpm test:native:packs
run plugin pnpm test:plugin
run ui pnpm test:ui
run ui-packs pnpm test:ui:packs
# The CLI tier as CI runs it (no resources tree: risa's public set, each gated file its count) and as this box does.
run cli-ts-ci env RETROPLUG_RESOURCES_DIR="$nores" $req pnpm test:cli-ts
run cli-ts-packs-ci env RETROPLUG_RESOURCES_DIR="$nores" $req pnpm test:cli-ts:packs
run cli-ts env RETROPLUG_RESOURCES_DIR=/workspaces/resources $req pnpm test:cli-ts
run cli-ts-packs env RETROPLUG_RESOURCES_DIR=/workspaces/resources $req pnpm test:cli-ts:packs
run node pnpm test:node
run sdl-smoke pnpm sdl:smoke
fx="env RETROPLUG_RESOURCES_DIR=/workspaces/resources RP_FAIL_ON_SKIP=1"
run render-golden $fx RP_RENDER_GOLDEN_REQUIRE_TARGET=1 pnpm test:native render-baseline
run render-chunks pnpm test:native render-chunks
run trackfix-kit pnpm test:native trackfix-kit
run trackfix-kit-packs pnpm test:native:packs trackfix-kit
# risa's leg by hand: CI's form, and the full run (the resources tree, no skip, the goldens exact on this target).
run risa-public .superpowers/part6/d1-risa-leg.sh public
run risa-full .superpowers/part6/d1-risa-leg.sh full
run risa-tc .superpowers/part6/d1-tc.sh --restage
run contract-types node tools/check-contract-types.mjs
# The data is outside the tree, and nothing of it inside.
run fixtures-out node .superpowers/part6/d1-extract-risa-fixtures.mjs --rev "$(git log --format=%H \
	--grep="docs: part 6d-1's plan" -1)" --out /workspaces/resources/roms/risa/fixtures --check
run no-risa-bytes node -e '
	const { execFileSync } = require("child_process"), fs = require("fs"), crypto = require("crypto");
	const h = (b) => crypto.createHash("sha256").update(b).digest("hex");
	const dir = "/workspaces/resources/roms/risa/fixtures";
	const bins = fs.readdirSync(dir).filter((f) => f.endsWith(".bin"));
	const theirs = new Set(bins.map((f) => h(fs.readFileSync(`${dir}/${f}`))));
	const files = execFileSync("git", ["ls-files", "-z"], { maxBuffer: 1 << 28 }).toString().split("\0").filter(Boolean);
	const shared = files.filter((f) => { try { return theirs.has(h(fs.readFileSync(f))); } catch { return false; } });
	console.log(`${shared.length} shared`, shared.join(" "));
	process.exit(shared.length ? 1 : 0);'
# The song names risa's real saves hold appear nowhere in the tree outside docs/ (Task 6c renamed the shell's, Task 14
# deleted the rest). The render golden's lowercase case names are battery file names and stay.
run no-risa-names bash -c '! git grep -n -I -w -E \
	"HOU8|HOU|DBZ|DBZ2-F|FUNK0|4XTREME|BLUMARBL|RAVER|ECOLISOL|HEVY|LETGO" -- ":!docs"'
# risa's entry holds only what 6d-2 owns: the Reaper author's two files (Task 14).
run risa-entry node -e '
	const c = require("./packages/retroplug/scripts/cart-tests.json").carts.risa;
	const want = { ts: [], native: [], ui: [], cli: [],
		helpers: ["packages/retroplug/test-native/author-risa-rplg.ts", "packages/retroplug/test-native/risaSyncSong.ts"] };
	process.exit(JSON.stringify(c) === JSON.stringify(want) ? 0 : 1);'
# Every path Task 14 deletes is gone (one check per path, so none can hide behind a pattern).
base="$(git log --format=%H --grep="docs: part 6d-1's plan" -1)"
for p in $(git show "$base:packages/retroplug/scripts/cart-tests.json" | node -e '
		const c = JSON.parse(require("fs").readFileSync(0, "utf8")).carts.risa;
		console.log([...c.ts, ...c.native, ...c.ui].join("\n"))') \
	packages/retroplug/test/_cartPacks.ts packages/retroplug/test/systems/cartFixtures.ts \
	packages/retroplug/test-native/parity/cartScenes.ts packages/retroplug/test-native/risa-render-cases.ts \
	packages/retroplug/test-native/risa-render-lib.ts packages/retroplug/test-native/golden/risa-render-baseline.json \
	packages/retroplug/test-native/parity/baseline/risa.json \
	packages/retroplug/test-native/parity/baseline/blocks-tiny-risa.json \
	packages/retroplug/test/graph/golden/build-graph-roles-carts.json \
	packages/retroplug/test/menu/recorded-matrix-carts.json packages/retroplug/test/cli/recorded-help-carts.json \
	packages/retroplug/scripts/gen-risa-record-fixtures.mjs packages/risa/ts/fixtures.ts packages/risa/ts/test; do
	run "gone-$(echo "$p" | tr '/' '_')" test ! -e "$p"
done
# The moved tests import only retroplug-cli, pack:risa/* and flat siblings: in the tree, a stray @retroplug/* import
# resolves through the CLI's shared modules and a ../../ path on disk, so both SDK runs would pass; this catches them.
run risa-imports bash -c '! git grep -n -E "from \"@retroplug/|from \"(\.\./){2,}|import\(\"@retroplug/" \
	-- packages/risa/test'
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
		const allowed = new Set(["nes-bench"]); // a bench of the Mesen core itself (a mention, not a cart test)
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
	packages/mesen/tools/ci.sh "$sdk" "$S"/gated1-mesen-build
run approach-c tools/fixtures/approach-c-pack/tools/ci.sh "$sdk" "$S"/gated1-approach-c-build
# risa as its repo will build it: the SDK's own halves tool over a copy of the package with no tsconfig above it builds
# the halves the tree built, path comments aside (the class-field pin), and its tests on the SDK's CLI with
# mesen-downstream's Mesen pack and the in-tree risa pack, in fresh homes: CI's form, then the full one.
rs="$S/gated1-risa"
rm -rf "$rs" && mkdir -p "$rs/pkg"
cp -r packages/risa/package.json packages/risa/pack.json packages/risa/ts "$rs/pkg/"
run risa-halves-oot node "$sdk/tools/build-pack-halves.mjs" "$rs/pkg" "$rs/halves" \
	"$PWD/build/pack-work/retroplug-risa-pack.pack.json"
run risa-halves-same diff -r -I '^\s*// ' "$rs/halves/js" "$PWD/build/packs/risa/0.1.0/js"
mesen_ver="$(node -p 'require("./packages/mesen/pack.json").version')"
mesen="$S/gated1-mesen-build/packs/mesen/$mesen_ver"
eval "$(grep -E '^RISA_(CLI|PARITY)_SKIPS=' tools/run-cli-ts-tests.sh)"
export RETROPLUG_PACKS_DIR="$rs/no-packs" RETROPLUG_PACKS_CACHE_DIR="$rs/no-packs-cache"
run risa-cli-on-sdk bash -c 'cd packages/risa && a=(); for x in $4; do a+=(--allow-skip "$x"); done
	RETROPLUG_NO_BUNDLED_PACKS=1 "$0/bin/retroplug-cli" --pack "$1" --pack "$2" test test/cli --out "$3" \
	--fail-on-skip "${a[@]}"' "$sdk" "$mesen" "$PWD/build/packs/risa/0.1.0" "$rs/cli-out" "$RISA_CLI_SKIPS"
run risa-parity-on-sdk bash -c 'cd packages/risa && a=(); for x in $4; do a+=(--allow-skip "$x"); done
	RETROPLUG_NO_BUNDLED_PACKS=1 RETROPLUG_DETERMINISTIC=1 RP_PARITY_REQUIRE_TARGET=1 RP_KIT_GOLDEN_REQUIRE_TARGET=1 \
	RP_RENDER_GOLDEN_REQUIRE_TARGET=1 "$0/bin/retroplug-cli" --pack "$1" --pack "$2" test test/parity --out "$3" \
	--fail-on-skip "${a[@]}"' "$sdk" "$mesen" "$PWD/build/packs/risa/0.1.0" "$rs/parity-out" "$RISA_PARITY_SKIPS"
run risa-full-on-sdk bash -c 'cd packages/risa && for d in cli parity; do
	RETROPLUG_NO_BUNDLED_PACKS=1 RETROPLUG_DETERMINISTIC=1 RP_PARITY_REQUIRE_TARGET=1 RP_KIT_GOLDEN_REQUIRE_TARGET=1 \
	RP_RENDER_GOLDEN_REQUIRE_TARGET=1 "$0/bin/retroplug-cli" --pack "$1" --pack "$2" test "test/$d" \
	--out "$3/$d" --fail-on-skip -- --resources /workspaces/resources || exit 1; done' \
	"$sdk" "$mesen" "$PWD/build/packs/risa/0.1.0" "$rs/full-out"
# The halves pin moves no published pack's bytes: smsggdj (its repo at RetroPlug's downstream pin, an ES2022 tsconfig)
# and Mesen built by the pre-pin tool (sdk-gatec2, e95873b48) and by this SDK's, path comments aside; then smsggdj's
# own CI script against this SDK and mesen-downstream's Mesen pack, as smsggdj-downstream runs it.
old="$S/sdk-gatec2"
smr=/workspaces/RetroPlug-smsggdj
pin="$(node -p 'require("./.github/downstream/smsggdj.json").commit')"
run smsggdj-at-pin test "$(git -C "$smr" rev-parse HEAD)" = "$pin"
for p in "smsggdj $smr" "mesen $PWD/packages/mesen"; do
	set -- $p
	run "$1-halves-old" node "$old/tools/build-pack-halves.mjs" "$2" "$S/gated1-pin/old/$1" "$2/pack.json"
	run "$1-halves-new" node "$sdk/tools/build-pack-halves.mjs" "$2" "$S/gated1-pin/new/$1" "$2/pack.json"
	run "$1-halves-same" diff -r -I '^\s*// ' "$S/gated1-pin/old/$1/js" "$S/gated1-pin/new/$1/js"
done
run smsggdj-downstream env RETROPLUG_MESEN_PACK="$mesen" RP_PARITY_REQUIRE_TARGET=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1 \
	"$smr/tools/ci.sh" "$sdk" "$S/gated1-smsggdj-build"
# The kit compile on the SDK's CLI: section 9g's leg on the binary a pack repo gets.
run kit-format-on-sdk bash -c 'd="$1/kit-format"; rm -rf "$d"; mkdir -p "$d/tests"
	cp tools/fixtures/ts-harness-console/tests/kit-format.test.ts "$d/tests/"
	"$0/bin/retroplug-cli" --pack "$2/consolefix/1.0.0" --pack "$2/trackfix/1.0.0" \
	test "$d/tests" --out "$d/out" --fail-on-skip' "$sdk" "$rs" "$PWD/build/packs"
echo done >> "$out"
```

  (`risa-full-on-sdk` runs `test/cli` without `RETROPLUG_DETERMINISTIC` in 6c-1's form if a case there needs the
  random power-on; if so, split the loop and say so.)
- [ ] **The gate's notes** (`.superpowers/part6/gate-d1-notes.txt`): the coverage review's file and its fix commits,
  the user's answer on measured values and the blumarbl golden hashes, and the accepted CI gap stated whole (the
  three groups of "Not in 6d-1", with their counts). After the gate, `ls .superpowers/part6/d1-extract/out
  .superpowers/part6/d1-res-mut` fails (no scratch copy of risa's data is left in the worktree; Task 14 removed them,
  and a gate run made none).
- [ ] **The push**: after Task 16's review has no open `weaker` or `lost` line (the user's acceptances recorded) and
  every gate line is `0`, the controller pushes P1's tip first if it was not pushed (its `build.yml` run dispatched by
  hand and green on every platform), then P2's; `build.yml` is dispatched by hand on P2's tip and must be green on every
  platform (`mesen-downstream` and `smsggdj-downstream` included, on their unchanged pins). Both runs are recorded in
  `.superpowers/part6/gate-d1-ci.txt`.

## Gate D6-1

Every line of `gate-d1-local.txt` exits 0; `build.yml` green on P1's and P2's tips; the coverage review has no open
`weaker` or `lost` line, the accepted ones recorded. Then 6d-2 may pin its `sdk.json` to P2's tip.

## Open questions

- For the user, at Task 16, one question: whether values measured by booting or rendering risa's ROMs and saves and
  the blumarbl golden hashes stay public, as the data rule and the survey judged; and the two compositions the
  mapping table names, if the reviewer calls either `weaker`.
- Settled by running, each task saying what to do either way: whether a value recorded on the snapshot's local build
  holds on the released ROM (Task 12), whether the real store warns more than the mock did for a stored `risa-sync`
  config (Task 11a), whether `keepAlive()` lets the kit-format leg's session end (Task 3), whether a helper with a
  top-level `await` loads (Task 7), and whether a CLI render's carried roles merge with the provider's (Task 6b).

## 6d-1 additions (for `.superpowers/part6/implementer-rules.md`)

```markdown
## 6d-1 additions

- Run a full `./build.sh` once before your first verify: the tree's build may predate your task's base.
- risa's test/cli and test/parity files import only `retroplug-cli`, `pack:risa/*` and their flat siblings
  (`./name.js`); no `@retroplug/*` and no path into RetroPlug's tree (type imports included). A helper may
  `declare const tjs` for its env or a child process. A file of the pack (pack.json, package.json, a record, a golden)
  is read relative to the pack's folder, so the leg runs from packages/risa.
- The data rule: no tracked file takes a byte of risa's saves, ROMs or source snapshot, nor a song name one of them
  holds (the list in Where this sits). A test that loads such a save reads the name it asserts from that save at run
  time (`listSongs(battery)[0].name`, or the golden row `oracleJson` reads), and an identifier or comment that spelled
  one becomes neutral (`LETGO` becomes `SYNC_BATTERY`, "Play LETGO" becomes "play the song"). A value measured by
  booting or rendering them (a render length such as `ECOLI_PAL_MS = 59000`, the hff window 55000 to 63000, a hash, an
  RMS) is derived, not risa data, and may stay a literal in a gated test, as the render golden's hashes do; Task 16
  asks the user once to confirm that. A file name of the resources tree in a path is fine. Synthetic saves use the
  plan's invented names (ALPHA to ECHO, MYSONG, EXTRA); an oracle case reads its bytes and expected values from
  `<resources>/roms/risa/fixtures/` at run time.
- Never run risa's tools, `migrate_legacy_sav.py`, `gen-risa-record-fixtures.mjs` or any Python; never write into
  `/workspaces/resources` (Task 0's extraction is the controller's); boot a risa battery from a copy in the config
  folder, never in place.
- Run risa's leg by hand as the plan's "Global rules" say (`d1-risa-leg.sh public` and `full`, `d1-tc.sh`); `pnpm
  test:cli-ts` and `pnpm test:cli-ts:packs` run it as section 9d. A gated file joins `RISA_CLI_SKIPS` /
  `RISA_PARITY_SKIPS` with its exact count in the task that writes it; `full` must run it with no skip.
- The goldens that move are copied byte for byte, whole, and must pass unchanged; a re-record is a finding to report,
  not a fix. A render spec's `roles` and `pullMs` become `render`'s `--role` and `--pull-ms` (Task 6b).
- A synthetic stand-in keeps the record version of the real save it replaces (`saves.ts`: v3 legacy five, v5 for the
  rest); never build a stand-in at v7 for a case whose old fixture was older, and never boot a synthetic image
  without `withBootLoop`.
- `packages/risa/test/cli/recorded-menu.json` is
  recorded only with `RP_RISA_MENU_UPDATE=1` in Task 11b, and held to the old records by
  `.superpowers/part6/d1-compare-menu.mjs` before it is committed.
- No old risa test is deleted until each of its cases has a home in the plan's mapping table that ran green, the full
  run included; a case ported weaker than it was is named in your report.
- No `RP_API_LEVEL` change, no `packages/mesen` change, no edit of `.github/workflows/pack-index-live.yml` or
  `build.yml` (Task 13's `build.yml` edit, one line in each of its two CLI-tier steps, is the controller's), no change
  to the Reaper leg's files (6d-2's).
- Every edit to a tracked file is made with the Edit or Write tool (a `cp`, `git mv` or `git rm` the plan names is the
  exception; a record or golden is rewritten only by its own recorder under the variable the task names, except
  `packages/retroplug/test/cli/recorded-help.json`, which has no recorder and is edited by Edit with a help change, as
  `7e203718d` and `f148d3806` did, named in the commit (Task 6b); the skip baseline only by Edit). Never
  `pkill`/`killall` by pattern: kill only a pid you started.
```


