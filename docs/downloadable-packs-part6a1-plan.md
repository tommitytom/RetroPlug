# Downloadable packs part 6a-1: names, the policy node's home, and what a cart imports. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a pack's node types carry its id (`rp.<pack id>.`), held by the halves tool and the native loader, and a
built-in package's declared types carry its package id, held by the generator and the script toolchain;
`rp.sms.sync` is `rp.smsggdj.sync`; the box's MIDI policy is `rp.n8.midi-policy`, a device script pack of
`packages/n8`; a cart can import the host's kit jobs, kit chain and N8 bridge as contracts and bundle tracker's NES
helpers, dsp's packing and core's node API from the SDK's source; risa and smsggdj build as packs; an out-of-tree
TS-only pack built against the SDK proves it; `RP_API_LEVEL` is 5.

**Architecture:**
- **One check per reader, each on `provides.nodeTypes`.** Every half's types are already held to `provides.nodeTypes`
  (the halves tool for the protocol and script halves, `PackManifest` for `script`, `protocol` and `inserts`,
  `PackTable::checkPackage` for what a native library registers, the TS loader for a console's `nodeType`), so the
  prefix is checked once, on that list: by `tools/build-pack-halves.mjs` before it bundles, and by
  `parsePackManifest` after `provides` is read, so the installer (`PackArchive`) and the loader both refuse it before a
  library opens or a script compiles.
- **Built-ins are held where their types are declared.** The generator (`packages.mjs`) holds a package's
  `retroplug.protocol.nodes` to `rp.<package>.`, with core's `rp.midi.route` the one exception; the device-pack
  toolchain holds a package's script pack to the same through a new `--types-under` flag that
  `_retroplug_script_targets` passes. Native built-in types are named in C++ and stay held by the registration golden.
- **Approach C** as the design's rule reads the code: `@retroplug/dsp/kitJobs` and `@retroplug/dsp/chain` (they encode
  the offline job documents and reports of the host's own native nodes) and `@retroplug/n8/bridge` (it drives the
  host's one N8 link) are contracts, in a new `PACK_IMPORTS` list that every shared module set builds and no shell file
  imports; `@retroplug/dsp/pack` and tracker's `nes/font`, `nes/chrImage` and `nes/types` join `PACK_BUNDLED`; the SDK
  stages core's and dsp's TypeScript beside tracker's and declares the node API, the new contracts and the bundled
  modules.
- **The policy moves in three green commits:** n8 gains the script pack and the box runs it; the device check, the
  exporter and the script-pack cases follow; BlipToaster drops its script half.

**Tech Stack:** TypeScript (txiki), C++20 (Catch2), CMake, Node 22+ (the generator, the halves tool, the toolchain),
Bash, the Pico SDK 2.1.1 (the box and the device check), GitHub Actions.

---

## Where this sits

[The part 6 design](downloadable-packs-part6-design.md) sections 1 and 2, the first of 6a's plans. 6a-2 (pack-carried
ROMs and the fixture tracker cart, sections 3 and 4) and 6a-3 (the carts leave the products, Mesen 0.2.0, section 5)
are later plans. The survey is `.superpowers/part6/survey.md` (RetroPlug `8f66332aa`); every file:line here was checked
against `076cf427c` on 2026-12-09.

**Nothing leaves the tree in 6a-1.** The carts stay in `desktop`, `plugin` and `dev`; BlipToaster stays a pack for the
test pack modes (now with app, ui and cli halves only).

**Mesen is not re-released in 6a-1, and nothing in its repo changes.**
- The in-tree build follows the level: `packages/mesen/pack.json` carries no `apiLevel`; `retroplug_pack_module` stamps
  it from `RP_API_LEVEL` (`cmake/packs.cmake:142`) and the generated entry reports the same header's macro. So
  `retroplug-mesen-pack` is a level 5 pack the moment the header says 5, and the pack modes load it.
- `mesen-downstream` (`.github/workflows/build.yml:603-650`) builds Mesen's `tools/ci.sh` against the run's SDK,
  whose `rp_pack.h` and CLI are level 5, so Mesen builds and tests at level 5 with no Mesen commit. Nothing 6a-1 changes
  reaches Mesen's tests: no Mesen file names `rp.sms.sync`, `rp.bliptoaster.midi-policy` or a level (checked with `git
  -C packages/mesen grep`: only its release workflow reads `apiLevel`, at `.github/workflows/ci.yml:183`), the renames
  move no audio, and Mesen registers only `rp.mesen.*`, which the prefix rule passes. The two SDK additions it meets
  (core's and dsp's sources, more declarations) are additive; the halves tool's `bundledModuleFiles()` throws when a
  `PACK_BUNDLED` module's package is not in the SDK, which is why Task 11 stages dsp in the same commit that lists
  `@retroplug/dsp/pack`.
- Mesen's own CI builds against `sdk.json`'s pin (`ad015c8`, level 4) and is untouched. Mesen 0.2.0 (6a-3) pins a level
  5 SDK, re-records its goldens on Mesen alone and is released then.
- **The live workflow goes red, and 6a-1 must not touch `.github/workflows/pack-index-live.yml`.** It installs Mesen
  0.1.1 (level 4) from the index with the CLI of the newest green `build.yml` run on `feature/modularize`
  (`pack-index-live.yml:3-6, 50-51`); a level 5 CLI's `chooseVersion` refuses a level 4 version, so `pack for-rom` names
  no pack and `pack install mesen` fails. Its `schedule` fires only from the default branch, where the file does not
  exist (`git ls-tree origin/main .github/workflows/`), and its `push` trigger fires only when the file itself changes,
  so nothing runs it unless someone edits it or dispatches it. Task 6 records in spec/07 that the live proof is red
  against level 5 builds until 6a-3's Mesen 0.2.0.

**Pushes:** the user pre-approved pushing `feature/modularize` and dispatching `build.yml` for part 6; the gate does
both once its local set is green. Never force-push; never touch `main`.

## Global rules

Every implementer reads `.superpowers/part6/implementer-rules.md` first (Task 0 writes it). Each task is one commit,
made by the implementer, staging files by name. Comments and docs wrap at 120 columns, use no em dash, and never say
"step N".

## Decisions this plan makes

- **Where the prefix is checked.** On `provides.nodeTypes` only, since every half's types are held to that list
  already. The halves tool refuses with `<id>: pack.json's provides.nodeTypes names <type>, which does not begin
  rp.<id>. (a pack's node types carry its id)`; `parsePackManifest` refuses with `provides.nodeTypes names <type>, which
  does not begin rp.<id>. (a pack's node types carry its id)` (the loader prefixes `pack.json: `). The manifest check
  runs after the whole `provides` block, so a malformed list keeps its own refusal, and after the API-level peek, so a
  pack of another level is refused for its level. The TS loader adds no check: it sees only packs the native table
  loaded.
- **A clash between two packs is now impossible** (two ids, two prefixes); the clash checks stay, for a pack whose id
  is a built-in family (`core`, `lsdj`, `midi`) and for a library's own packages. The tests that staged a clash between
  two packs are rewritten onto a clash with a built-in: a `PackTable` whose built-ins include the test binary's static
  copy of the good fixture (`rp_packfixture_package()`), and a protocol fixture whose id is `midi`.
- **Built-in exceptions, narrowed.** The design names the shell's node packages (`core`, `dsp`, `host-io`) and
  `rp.midi.*`. The generator sees only declared types (protocol nodes), and the only declared type outside its package
  is core's `rp.midi.route` (spec/07's "One owner for the `rp.midi` family"), so that one type is the exception.
  Script packs are held by the toolchain with no exception. Native built-in types are named in C++ where no generator
  reads them; three sit outside their package id (host-io's `rp.host.midi-in/out`, graph-runtime's
  `rp.host.audio-out`, device-io's `rp.device.midi-in`), and they stay held by `product-registrations.json` alone,
  recorded in spec/07.
- **`rp.controller.session` becomes `rp.launchpad.session`.** It is launchpad's protocol node and outside its prefix;
  the design's exceptions do not cover it. Projects store no node types (`projectConfig.ts:348-392`: a system is its
  ROM, save and role kinds with configs), so, as for smsggdj, no migration.
- **The policy node.** `packages/n8/ts/midiPolicy.ts` (n8's `index.ts` is its `.` export already), `retroplug.script`
  `{ "entry": "ts/midiPolicy.ts", "device": true, "heapBytes": 24576 }`; id `rp.n8.midi-policy`, name `N8 MIDI policy`,
  category `n8`; its script pack is named `n8` (package `rp.n8.script`, `rp_n8_script_package`, `rp_script_n8`), so the
  box's boot line says `pack n8`. Every product listing n8 registers it, the `packs-*` products and the device check's
  among them (they registered no policy before).
- **kitJobs and chain are contracts, pack is bundled.** Read by the design's rule, `kitJobs.ts` holds no state and
  reaches native only through the `KitJobRunner` its caller passes, so "stateless" alone would bundle it. It is a
  contract on the rule's other arm: it and `chain.ts` are the host's native vocabulary (the documents of `rp.dsp.*` and
  `rp.core.buffer-*` with their settings, the load job's report fields, the guard reasons `rp.dsp.biquad` and
  `rp.dsp.dither`), which a pack's frozen copy would hold against a newer host's nodes. `pack.ts` is arithmetic over
  sample formats with no imports, so it is `PACK_BUNDLED`.
- **A new list, `PACK_IMPORTS`**, not `SHELL_IMPORTS`: no shell file imports these, and rule 9's unused-entry check
  (`check-boundaries.mjs:967-982`) would fail them there. Every shared module set builds them, `packExternals()` keeps
  them external, the SDK declares them, and they are part of the API level.
- **`@retroplug/tracker/nes/types` joins `PACK_BUNDLED`** beside `font` and `chrImage`: risa's `rom/index.ts:10`
  re-exports it with `export *`, which esbuild bundles as a module even though it holds only types.
- **`NO_SLOT_REASON`**: risa's `cli/risaRom.ts:22` imports it from `@retroplug/dsp/kitContract`, which already exports
  it (M5c). lsdj's import (`lsdjRom.ts:21`) stays: lsdj is built in.
- **The SDK stages core's and dsp's `ts/` whole** (without `test/`), as it stages tracker's, rather than a computed
  closure of the node API; the halves tool keeps its rule that a protocol half bundles `@retroplug/core` alone. A new
  list `NODE_API` (core's `defineNode`, `register`, `clock`, `ports`, `settingsSchema`) is what the SDK declares for a
  protocol or script half's typecheck.
- **`RP_API_LEVEL` moves in a commit of its own, just before the loader's prefix rule**, the change that refuses a pack
  a level 4 host loaded; its history line names the rule, and Task 11 adds the contracts to it.
- **risa and smsggdj prove themselves in the halves tool's test**, every half built from the package with a scratch
  template; neither gains a `pack.json` or a CMake pack target until 6a-3.
- **The out-of-tree proof is a TS-only fixture pack**, `tools/fixtures/approach-c-pack` (id `approach-c`), shaped as
  the template with no native half: built by the SDK's own CMake functions and halves tool, typechecked against the
  SDK's declarations, loaded by the SDK's CLI, its app half run there. `mesen-downstream` runs it on every build. The
  `pack new` template itself is not changed.
- **Fixture remedies** (Tasks 8 and 9): `packfixture-clone` and `packfixture-scriptclash` take their own prefixes;
  `packfixture-pair`'s second package takes `rp.packfixture-pair.second`; `packfixture-duplicate` is deleted (its
  manifest is now refused before its library opens, which `PackManifest.test.cpp` covers, and its registry clash is the
  built-in holder case); the script fixtures (`scriptfix*`) keep their folders and take the id `devtest`, whose types
  their bundle registers (no `packs-*` product lists devtest); `consolefix-heap` becomes id `consolefix` at version
  `0.1.0` (`build/packs/consolefix/0.1.0`, beside the console fixture's `1.0.0`); `protofix-clash` takes the id `midi`;
  `instfix` in `PackArchive.test.cpp` registers `rp.instfix.tone`; the toolchain fixture `system-category` keeps its
  type (the toolchain is held only through `--types-under`, which test packs do not pass).
- **No hardware run.** The box's firmware changes a type id, a pack name and its boot lines; the node's code is the
  same. The device check's image gains n8's pack and a type case for `rp.n8.midi-policy`, which only the rig runs
  (spec/07 says so). The rig's next `pico/n8-host/loop.sh` and device-check run are the check.

## File map

| Area | Files |
|---|---|
| smsggdj rename | `packages/smsggdj/{package.json,ts/smsSyncNode.ts,ts/app.ts,ts/smsSync.ts,ts/test/smsSync.test.ts}`, `packages/retroplug/test/graph/{golden/build-graph-roles.json,build-graph-role-goldens.test.ts}`, `packages/native/test/engine-graph/ScriptNodes.test.cpp`, comments in `packages/retroplug/src/render/render.ts`, `test/dsp/sms-sync.test.ts`, `scripts/lib/packages.mjs` and `test/packages/fixtures/expected/packages.ts`, `test/source-literals/no-cart-literals.test.ts`; spec/00, spec/04, spec/08 |
| launchpad rename | `packages/launchpad/{package.json,ts/nodeTypes.ts,ts/session.ts,ts/control/placer.ts}`, `packages/lsdj/ts/playback/predict.ts`, `packages/retroplug/src/app.ts`, the role golden, `test/graph/plugin-product.test.ts`, `test/script/bundle-ui-split.test.ts`, `test/script/nodes/controller-session.test.ts`, `packages/native/test/engine-graph/{ScriptNodes,ScriptPacks}.test.cpp`, `packages/native/test/packs/PackKinds.test.cpp`; spec/00, 02, 03, 04, 08, 13 |
| the policy in n8 | `packages/n8/{package.json,ts/midiPolicy.ts}`, `packages/bliptoaster/{package.json,pack.json,ts/index.ts}`, `pico/n8-host/{plan.json,plan.cmake,CMakeLists.txt,main.cpp,BoxStats.hpp,README.md}`, `pico/README.md`, `packages/graph-runtime/{device-check/CMakeLists.txt,device-check/DeviceCheck.hpp,device-check/main.cpp,export-plan/CMakeLists.txt,native/CMakeLists.txt}`, `tools/build-device-check.sh`, `packages/native/cmake/tests.cmake`, `packages/native/test/device-mode/{BlipToaster.test.cpp -> N8MidiPolicy.test.cpp,BoxHost.test.cpp,DeviceCheck.test.cpp,ScriptPack.test.cpp,golden/*}`, `packages/native/test/engine-graph/{Packages.test.cpp,golden/product-registrations.json}`, `packages/native/test/packs/PackScript.test.cpp`, `packages/retroplug/test/script/build-pack-halves.test.ts`, `CMakeLists.txt` (comments); spec/01, 02, 06, 13 |
| API level | `packages/node-sdk/native/src/graph/rp_pack.h`, `packages/retroplug/test/packs/{download-pack,download-set}.test.ts`; spec/02, spec/07 |
| prefix rule | `tools/build-pack-halves.mjs`, `packages/native/src/host/packs/PackManifest.cpp`, the pack tests and fixtures under `packages/native/test/packs/` (Tasks 8 and 9 list them), `packages/native/cmake/tests.cmake` |
| built-ins held | `packages/retroplug/scripts/lib/packages.mjs`, `packages/retroplug/test/packages/{packages-generator.test.ts,run-generator.mjs,fixtures/**}`, `packages/retroplug/scripts/build-device-pack.mjs`, `cmake/packages.cmake`, `packages/retroplug/test/graph/device-pack.test.ts` |
| approach C | `packages/retroplug/scripts/lib/contracts.mjs`, `tools/build-shared-modules.mjs`, `tools/build-pack-halves.mjs`, `tools/build-contract-types.mjs`, `tools/check-contract-types.mjs`, `cmake/sdk/stage-sdk.cmake`, `packages/risa/ts/cli/risaRom.ts`, `packages/retroplug/test/script/build-pack-halves.test.ts`, `tools/fixtures/approach-c-pack/**` (new), `.github/workflows/build.yml` |
| docs | spec/00, 01, 02, 03, 04, 06, 07, 08, 13; the part 6 design's status and sections 1 and 2 |

---

### Task 0: the implementer rules for part 6 (controller)

- [ ] **Commit this plan:** `git add docs/downloadable-packs-part6a1-plan.md && git commit -m "docs: part 6a-1's
  plan"` (by name; no attribution), so the gate's clean-tree check can hold.
- [ ] Write `.superpowers/part6/implementer-rules.md` (gitignored; not committed):

```markdown
# Rules for every part 6 implementer (RetroPlug, /workspaces/cuttlefish, branch feature/modularize)

- Commit your task's work yourself with the plan's commit message; stage files BY NAME (never `git add -A`/`.`); a
  `git mv` stages itself.
- Commits carry NO Co-Authored-By trailer and no attribution of any kind.
- Never push. Never force anything. Never run a bare `git stash`. Never `rm -rf build`.
- `deps/sameboy` is dirty on purpose: never reset, stash, commit or touch it. Do not bump any submodule pointer
  (`packages/mesen` included: 6a-1 changes nothing in the Mesen repo).
- Never edit `.github/workflows/pack-index-live.yml`: its push trigger runs the live proof, which is red against a
  level 5 build until Mesen 0.2.0 (6a-3).
- NO PYTHON: never write python, and never invoke python or python3 yourself. Node and shell are fine. Running the
  repo's existing suites that still call python3 (`pnpm test:cli-ts`'s render legs, `tools/run-cli-ts-tests.sh`; a
  recorded spec/07 item) is allowed: run them, do not skip them.
- Never use the em dash character anywhere. Comments and docs wrap at 120 columns; never write "step N" in comments.
- Edit files with the Edit/Write tools, not `sed -i`.
- The pack index signing key backup in /workspaces/.retroplug-index-key/ is never read, printed, copied or moved.
- Build one target with `cmake --build build --target <t> -j$(nproc)` (always -j); binaries land in `build/bin/`.
  The pure TS tier: `pnpm test <slug>` from the repo root (a package's own tests are `<package>/<path>`);
  `pnpm typecheck`; `pnpm check:boundaries`.
- A golden is re-recorded only with the variable the task names (RP_GOLDEN_UPDATE, RP_GRAPH_GOLDEN_UPDATE,
  RP_PLAN_BLOB_UPDATE, RP_PRODUCT_REGISTRATIONS_UPDATE), then run again without it; read the diff before committing,
  and report a golden that moves in a way the task does not predict instead of committing it.
- The device builds (`pnpm device:check`, `pnpm device:box`) need the Pico SDK 2.1.1 with TinyUSB at
  /workspaces/pico-sdk (or PICO_SDK_PATH) and Pico-PIO-USB at /workspaces/Pico-PIO-USB. /opt/pico-sdk has no TinyUSB.
  If /workspaces/pico-sdk is missing, clone it as build.yml does: `git clone --depth 1 --branch 2.1.1
  https://github.com/raspberrypi/pico-sdk.git /workspaces/pico-sdk && git -C /workspaces/pico-sdk submodule update
  --init --depth 1 lib/tinyusb`.
- Logs and scratch you keep go under .superpowers/part6/ (gitignored), never /tmp.
- A "tests pass" claim needs an actual exit 0 you ran. Report: status (DONE / DONE_WITH_CONCERNS / NEEDS_CONTEXT /
  BLOCKED), the commit hash, the commands run with their exit codes, and anything you deviated from in the plan and why.
- Delete any core dumps your runs leave (`find . -maxdepth 3 -name 'core*' -size +10M`).
```

### Task 1: `rp.sms.sync` becomes `rp.smsggdj.sync`

**Files:** `packages/smsggdj/package.json` (the protocol node and the `sms-sync` role's node; the role kind stays
`sms-sync`), `packages/smsggdj/ts/smsSyncNode.ts:15` (`SMS_SYNC_NODE_TYPE`), comments in `ts/app.ts:1,15`,
`ts/smsSync.ts:5`, `ts/test/smsSync.test.ts:1`; `packages/retroplug/test/graph/golden/build-graph-roles.json` (16
occurrences on 14 lines), `test/graph/build-graph-role-goldens.test.ts:381` (a case label),
`packages/native/test/engine-graph/ScriptNodes.test.cpp:2564,2853` (the bundle's type list), the comments at
`src/render/render.ts:520`, `test/dsp/sms-sync.test.ts:4`, `scripts/lib/packages.mjs:934` and its generated copy
`test/packages/fixtures/expected/packages.ts:38` ("a few name a console instead" is no longer true: say a package's node
types start `rp.<package>.`), `test/source-literals/no-cart-literals.test.ts:53`; spec/00:105, spec/04:202,277,310,
spec/08:271.

- [ ] **Find every reference** first: `git grep -n "rp\.sms\.sync\|rp\.sms\b" -- . ':!docs'` (19 lines in 17 files at
  `076cf427c`). Leave `spec/07-remaining-work.md:203` to Task 9, which deletes that sentence. The span label stays
  20; `src/generated/scriptNodes.ts` is generated (gitignored) and follows.
- [ ] **Rename** in the files above. Keep the exported constant's name `SMS_SYNC_NODE_TYPE` (it is smsggdj's own).
- [ ] **Re-record the role golden:** `RP_GOLDEN_UPDATE=1 pnpm test graph/build-graph-role-goldens`. The golden's
  diff is the type alone: `git diff --word-diff packages/retroplug/test/graph/golden` shows no changed word but
  `rp.sms.sync` to `rp.smsggdj.sync`.
- [ ] **Verify** (exit 0 each): `pnpm test graph/build-graph-role-goldens`, `pnpm test graph`, `pnpm test smsggdj`,
  `pnpm test dsp/sms-sync`, `pnpm test packages/packages-generator`, `pnpm test source-literals`, `pnpm typecheck`,
  `pnpm check:boundaries`; `cmake --build build --target retroplug-engine-graph-test retroplug-part6-goldens-test
  -j$(nproc)`, then `build/bin/retroplug-engine-graph-test` and `build/bin/retroplug-part6-goldens-test` (they plan
  and run the role golden's documents, `ProtocolNodes.test.cpp` and `BuildGraphGoldens.test.cpp`); `pnpm test:native
  sms` (the `sms-*` files), `pnpm test:native dsp-sms-sync`, `pnpm test:native dsp-sms-sync-drift`, `pnpm
  test:native parity/sync-sms` and `pnpm test:native app-song-recents-sms` (the files that run the renamed node; the
  filter is a slug prefix, so `sms` alone misses them).
- [ ] **Commit:** `smsggdj: its sync node is rp.smsggdj.sync`

### Task 2: `rp.controller.session` becomes `rp.launchpad.session`

**Files:** `packages/launchpad/package.json:9,57`, `ts/nodeTypes.ts:6-7` (keep the constant's name
`CONTROLLER_SESSION_NODE_TYPE`), comments in `ts/session.ts:109`, `ts/control/placer.ts:6`,
`packages/lsdj/ts/playback/predict.ts:156`, `packages/retroplug/src/app.ts` (a comment; the shell spells no node type);
`test/graph/golden/build-graph-roles.json` (11), `test/graph/plugin-product.test.ts`,
`test/script/bundle-ui-split.test.ts`, `test/script/nodes/controller-session.test.ts`,
`packages/native/test/engine-graph/ScriptNodes.test.cpp:2564,2853`,
`ScriptPacks.test.cpp`, `packages/native/test/packs/PackKinds.test.cpp`; spec/00, 02, 03, 04 (5), 08 (2), 13.

- [ ] `git grep -c "rp\.controller\.session" -- . ':!docs'` lists them; rename all. The span label stays 22.
- [ ] Re-record the role golden as in Task 1 (`RP_GOLDEN_UPDATE=1 pnpm test graph/build-graph-role-goldens`); only the
  type changes.
- [ ] **Verify** (exit 0 each): `pnpm test graph`, `pnpm test script`, `pnpm test launchpad`, `pnpm typecheck`,
  `pnpm check:boundaries`, `pnpm test source-literals`; `cmake --build build --target retroplug-engine-graph-test
  retroplug-packs-test retroplug-part6-goldens-test -j$(nproc)` and the three binaries; `pnpm test:native` and
  `pnpm test:ui` (the controller and MI.MAP files place the session node).
- [ ] **Commit:** `launchpad: the controller session node is rp.launchpad.session`

### Task 3: n8 carries the MIDI policy, and the box runs it

The node moves to n8 as `rp.n8.midi-policy`; BlipToaster keeps its own copy until Task 5, so every commit builds. The
box's list drops bliptoaster here (it counts one script pack, `pico/n8-host/CMakeLists.txt:89-115`).

**Files:** create `packages/n8/ts/midiPolicy.ts`; modify `packages/n8/package.json`, `pico/n8-host/{plan.json,
plan.cmake,CMakeLists.txt,main.cpp,BoxStats.hpp,README.md}`, `pico/README.md:20`; `git mv
packages/native/test/device-mode/BlipToaster.test.cpp packages/native/test/device-mode/N8MidiPolicy.test.cpp` and
`git mv packages/native/test/device-mode/golden/rp.bliptoaster.midi-policy.descriptor.json
packages/native/test/device-mode/golden/rp.n8.midi-policy.descriptor.json`; modify `BoxHost.test.cpp`,
`golden/box-plan.hex`, `DeviceCheck.test.cpp` (its one-script-pack helpers), `packages/native/cmake/tests.cmake` (the
device-mode source list, `RP_MQJS_MAX_PACKS` at `:911`), `tools/build-device-check.sh:129,144`,
`packages/native/test/engine-graph/{Packages.test.cpp:8,golden/product-registrations.json}`, `CMakeLists.txt:288-293`
(comment); spec/01:474, spec/02:447, spec/13:102, spec/07.

- [ ] **The node.** `packages/n8/ts/midiPolicy.ts` is `packages/bliptoaster/ts/index.ts` with `id:
  "rp.n8.midi-policy"`, `name: "N8 MIDI policy"`, `category: "n8"`, the export `midiPolicyNode` and the same body. Its
  header says what it is: the box's MIDI policy for whatever cart the N8 runs (it drops what `rp.core.midi-filter` drops
  with `polyAftertouch`, `channelAftertouch`, `systemCommon` and `realtime`, which no cart's FIFO is fed), a device
  script pack the box's built-in plan runs (`pico/n8-host/plan.json`), compiled by the device-pack toolchain at 64 bits
  for the desktop and 32 for the box. Keep the comment block on what passes and why, without the BlipToaster wording.
- [ ] **The manifest.** In `packages/n8/package.json`'s `retroplug`, after `consoles`:
  ```json
  "script": { "entry": "ts/midiPolicy.ts", "device": true, "heapBytes": 24576 },
  ```
  and the description gains "the box's MIDI policy, rp.n8.midi-policy, a device script pack". n8 already declares
  `@retroplug/core`. `retroplug_package(n8)` now defines `retroplug-n8-script-pack` and `retroplug-n8-script`
  (`cmake/packages.cmake:1404-1412`); the configure's boundary check passes it as it passes bliptoaster's.
- [ ] **The box.** `plan.json`'s policy node type is `rp.n8.midi-policy`; `plan.cmake:24` `set(N8_HOST_PACKAGES core
  device-io n8)` and its header comment (lines 6-11) names the n8 package's node; `CMakeLists.txt` drops
  `retroplug_package(bliptoaster)` (`:87`) and rewords `:63-64`, `:235`, `:249`; `main.cpp:7`, `BoxStats.hpp:5`,
  `README.md` (`:24`, `:203-205`, `:435-460`, the boot lines `[host]   pack n8, <bytes> bytes` and `pack n8: heap ...`)
  and `pico/README.md:20` follow. The README's HW-verified rows stay as history (they say what was verified then).
- [ ] **The device-mode tests.** In `N8MidiPolicy.test.cpp`, the declarations become `rp_n8_script_package`,
  `rp_n8_script_package_device_mode` and `rp_script_n8`, every `rp.bliptoaster.midi-policy` becomes `rp.n8.midi-policy`,
  the manifest check at `:239` expects `{"id":"rp.n8.script","version":"1.0.0"}`, the golden path names the new file,
  and the tag `[bliptoaster]` becomes `[n8-policy]`; the header names n8. In `BoxHost.test.cpp` (`:13`, `:67-71`,
  `:84-89`, `:116-128`, `:550-565`, `:991-997`) the same symbols, `rp_n8_package()` registered
  once with the script package beside it, and the boot lines `pack n8`. In `tests.cmake` the source list names
  `N8MidiPolicy.test.cpp`.
- [ ] **The device check carries two script packs now.** n8 is on its list (`device-check/packages.cmake:8`), so its
  product registers n8's script pack beside devtest's (`cmake/packages.cmake:1705-1708`), the case generator writes
  `rp.n8.midi-policy` as a type case (`device-check/cases/main.cpp:15-18`), and `kEntries` names n8's script entry
  before devtest's. `DeviceCheck.test.cpp` assumes one script pack, so in this commit:
  - `imageScriptSource()` (`:172-177`) picks devtest's entry by package name (`devtest`), not the first script entry;
    its comment and `imageScriptPack()`'s say "devtest's script pack"; the cases on it (`:808-811`, `:846-859`,
    `:946`, `:1013`, `:1100`) then run devtest's pack as before.
  - `withScriptPack()` (`:772-776`) replaces devtest's package only (match its `memory->name`), not every package with
    memory.
  - `:1221` ("a package with no policy stops it at the type") passes devtest's pack by name, as now.
  - `devicePackages()` (`:165-169`) registers each script pack at the heap the image gives it: devtest's at
    `RP_DEVICE_CHECK_SCRIPT_HEAP_BYTES` (the image's `RP_SCRIPT_HEAP_BYTES_devtest`, `device-check/CMakeLists.txt:76`),
    every other at its manifest's `heap_bytes` (n8's 24576), so "every type in the image's arena" (`:251-272`) still
    mirrors the image.
  - Count the device-mode host's registrations against `RP_MQJS_MAX_PACKS=16` (`tests.cmake:911`): this commit adds
    n8's product registration and its copies (desktop, device mode, the check's heap) while BlipToaster's still exist;
    raise the figure, with its comment, only if a case reports the host's table full. The check image's own tables
    (4 packs by default on a device) hold devtest's and n8's product packs and the policy case's copy: 3.
  - `tools/build-device-check.sh:129,144`: `libretroplug-n8-script` is `n8: the script pack` (else it is counted as
    "toolchain"); the bliptoaster line stays until Task 4.
  - The image grows by n8's pack (its flash and bss; the script prints both) and gains a type case for
    `rp.n8.midi-policy` that only the rig runs, and 6a-1 runs no hardware: add to spec/07's "Pack tests still missing"
    (or the box's hardware entry) that the device check's `rp.n8.midi-policy` type case is unproven on hardware until
    the next rig run.
- [ ] **Registration order.** A script pack registers beside its package's native entries, in the list's order
  (`cmake/packages.cmake:1705-1708`), so in `product-registrations.json` `rp.n8.midi-policy` lands right after
  `rp.n8.nes`, before `rp.host.midi-in` and `rp.host.midi-out`, and `rp.bliptoaster.midi-policy` stays last (bliptoaster
  has no native entry). Reword `CMakeLists.txt:290-293` ("the device script packs, rp.bliptoaster last, so a pack's
  types move none of the others") to say this: a package's script pack registers with its native entries, and only
  the registration golden reads the order. `Packages.test.cpp:8`'s comment names `rp.n8.midi-policy` after `rp.n8.nes`.
- [ ] **Goldens.** `cmake --build build --target retroplug-device-mode-test retroplug-products-test
  retroplug-export-plan -j$(nproc)`, then `RP_GRAPH_GOLDEN_UPDATE=1 build/bin/retroplug-device-mode-test
  "[n8-policy]"` (the descriptor: id, name and category change, nothing else), `RP_PLAN_BLOB_UPDATE=1
  build/bin/retroplug-device-mode-test "[box]"` (`box-plan.hex`: the type id's bytes change, and the blob's length
  by the difference in the id's length), `RP_PRODUCT_REGISTRATIONS_UPDATE=1 build/bin/retroplug-products-test`
  (`rp.n8.midi-policy` joins every product listing n8, the `packs-*` ones included, right after `rp.n8.nes`;
  `rp.bliptoaster.midi-policy` stays last where bliptoaster is listed). Then each binary again without the variable.
  `device-check-plan.hex`, `device-check-script-plan.hex` and `plan-blob.hex` must not change here.
- [ ] **Verify** (exit 0 each): `build/bin/retroplug-device-mode-test`, `build/bin/retroplug-products-test`
  (`Packages.test.cpp` is its only source), `pnpm device:box` (both USB variants link under the trap; the plan
  exports with `--packages core,device-io,n8`), `pnpm device:check` (its product now registers n8's script pack
  beside devtest's and its cases header gains n8's entry and type case; it must build under the trap), `pnpm
  typecheck`, `pnpm check:boundaries`, `pnpm test source-literals`.
- [ ] **Commit:** `n8: the box's MIDI policy is rp.n8.midi-policy, a script pack of the n8 package`

### Task 4: the device check, the exporter and the script-pack cases follow

**Files:** `packages/graph-runtime/device-check/{CMakeLists.txt:86-89,150, DeviceCheck.hpp:318,382-394,423,
main.cpp:24,74-76,409-414}`, `packages/graph-runtime/export-plan/CMakeLists.txt:11-16`,
`packages/graph-runtime/native/CMakeLists.txt:146` (comment), `tools/build-device-check.sh:4,129,144`,
`packages/native/test/device-mode/{DeviceCheck.test.cpp:1169-1194, ScriptPack.test.cpp:14,77,916-942,2184}`,
`packages/native/cmake/tests.cmake:909` (comment); spec/06:1506,1649,1662.

- [ ] **The device check** drops `retroplug_package(bliptoaster)` and its comment (n8 is on its list,
  `device-check/packages.cmake:8`, so its product registers n8's script pack already, and `retroplug-n8-script` is
  linked through it; link it by name in `:150` only if the policy case's `rp_script_n8` does not resolve without).
  `main.cpp`'s policy case registers `rp_script_n8` at its own heap; `DeviceCheck.hpp`'s `kPolicyType` is
  `rp.n8.midi-policy` and `kPolicyBoxHeapBytes` names n8's manifest. Check that the check image's MicroQuickJS tables
  (`RP_MQJS_MAX_PACKS`, 4 by default on a device) hold devtest's and n8's product packs and the policy case's copy.
- [ ] **The exporter:** `RP_EXPORT_PLAN_PACKAGES core dsp n8 launchpad device-io devtest`, its comment naming n8's
  script pack.
- [ ] **`tools/build-device-check.sh`**: drop the `libretroplug-bliptoaster-script` owner and its line in the list at
  `:144`, and reword `:4`.
- [ ] **The cases:** `DeviceCheck.test.cpp`'s policy case and `ScriptPack.test.cpp`'s deadline case (`:916-942`, "in
  n8's policy heap and devtest's") and `[debug-gc]` case (`:2184`: `Pack{&rp_script_n8, build + "/packages/n8/script",
  16}`) use `rp_script_n8`; the `[bliptoaster]` tags become `[n8-policy]`.
- [ ] **Verify** (exit 0 each): `cmake --build build --target retroplug-device-mode-test retroplug-export-plan
  retroplug-mqjs-run-gc -j$(nproc)`, `build/bin/retroplug-device-mode-test` (all of it, `[device-check]`,
  `[script-pack]` and `[debug-gc]` among it), `pnpm device:check`, `pnpm device:box`. If `device-check-plan.hex` or
  `device-check-script-plan.hex` moves, say why in the report (the check's product registers one more pack; the blob
  should not carry the registry), and re-record only once explained.
- [ ] **Commit:** `device: the check, the exporter and the script-pack cases run n8's policy`

### Task 5: BlipToaster drops its script half

**Files:** delete `packages/bliptoaster/ts/index.ts`; modify `packages/bliptoaster/package.json` (no `retroplug.script`;
the description drops the policy), `packages/bliptoaster/pack.json` (`provides.nodeTypes: []`),
`packages/native/cmake/tests.cmake:322,337-341` (`retroplug-packs-test` links no `retroplug-bliptoaster-script` and
depends on `retroplug-n8-script-pack` for the toolchain output its first case compiles),
`packages/native/test/packs/PackScript.test.cpp`, `packages/retroplug/test/script/build-pack-halves.test.ts`,
`packages/native/test/engine-graph/golden/product-registrations.json`, `CMakeLists.txt:417-420` (comment), the stale
BlipToaster wording in `packages/graph-runtime/native/src/script/MqjsHost.cpp:1286`, `MqjsHost.hpp:141,153,204,240`
("bliptoaster's pack/heap": n8's policy now) and `packages/native/cmake/tests.cmake:854,909`; spec/02:1813-1823.

- [ ] **PackScript.test.cpp.** The compile case (`:69`) lists `Pack{"n8", 24576, {"rp.n8.midi-policy"}}` with
  `toolchainOut("n8")`. "BlipToaster's script half as a pack filters MIDI exactly as its static build does" is deleted:
  no in-tree pack carries a script half built from a package's own script pack now (`scriptfix` covers a pack's script
  half; the box and device-mode tests cover the node). "BlipToaster's pack folder carries its app, ui, cli and script
  halves" becomes "... its app, ui and cli halves": those three exist, `js/script.js` and `js/script.device.js` do not,
  `load.pack->script` is null and `requiresPlatforms` is still `["nes"]`. Drop the `rp_bliptoaster_script_package`
  declaration.
- [ ] **build-pack-halves.test.ts.** The script-half cases (`:124-232`) build n8's: `toolScript` runs the tool on
  `packages/n8` with a scratch template `{ id: "n8", ..., provides: { nodeTypes: ["rp.n8.midi-policy"], ... } }` (n8
  has no `pack.json`; give `toolScript` the declared types as an argument instead of a template path), `--only script`;
  expected `nodeTypes: ["rp.n8.midi-policy"]`; the undeclared case expects `the script half defines rp.n8.midi-policy,
  which the template's provides.nodeTypes does not declare`; `scriptFromScript` writes `n8.js`, `n8.device.js` and
  `n8.types.json` with an `n8` template, and the missing-files case expects `retroplug-n8-script-pack`. The case at
  `:490-520` (BlipToaster's app, ui and cli halves) keeps BlipToaster; update its template's `nodeTypes` to `[]` if it
  names the policy.
- [ ] **Products golden:** `RP_PRODUCT_REGISTRATIONS_UPDATE=1 build/bin/retroplug-products-test`: only
  `rp.bliptoaster.midi-policy` leaves the rows.
- [ ] **Verify** (exit 0 each): `pnpm test script/build-pack-halves`, `cmake --build build --target retroplug-packs-test
  retroplug-products-test retroplug-bliptoaster-pack -j$(nproc)`, `build/bin/retroplug-packs-test`,
  `build/bin/retroplug-products-test`, `build/bin/retroplug-engine-graph-test`, `pnpm test:native:packs`,
  `pnpm test:cli-ts:packs` (the BlipToaster pack installs and loads with three halves), `pnpm typecheck`,
  `pnpm check:boundaries`, and `git grep -n "rp\.bliptoaster\.midi-policy\|bliptoaster_script\|rp_script_bliptoaster"
  -- . ':!docs'` prints nothing.
- [ ] **Commit:** `bliptoaster: no script half; its pack is the app, ui and cli halves`

### Task 6: `RP_API_LEVEL` 4 to 5

**Files:** `packages/node-sdk/native/src/graph/rp_pack.h:31-33`,
`packages/retroplug/test/packs/{download-pack.test.ts:70,84, download-set.test.ts:44}`;
spec/02:1391-1397 (the level's history in prose), spec/07.

- [ ] **The header:** `#define RP_API_LEVEL 5u`, and the history comment gains: `5: a pack's node types carry its id
  (provides.nodeTypes must begin rp.<pack id>.), so a pack a level-4 host loaded may be refused.` (Task 11 appends the
  contracts.)
- [ ] **The TS tests** that choose a version: `apiLevel: API_LEVEL` imported from `../../src/generated/apiLevel` in
  `download-pack.test.ts` and `download-set.test.ts`. `fetch-index.test.ts` and `index-trust.test.ts` parse only, and
  keep their literal 4 (a valid level for the format); run them to be sure.
- [ ] **spec/07:** a checklist line and an entry, "The live index proof waits on Mesen 0.2.0": `pack-index-live.yml`
  installs Mesen 0.1.1 (level 4) with the newest green build's CLI, which is level 5 from this commit, so a dispatch is
  red until 6a-3 publishes Mesen 0.2.0 at level 5 and moves the workflow's `MESEN_TAG`; nothing runs it meanwhile (its
  schedule needs the default branch, its push trigger an edit of the file). spec/02's level sentence names level 5's
  reason beside level 4's.
- [ ] **Verify** (exit 0 each): `pnpm test packs`, `./build.sh` (`build/packs/mesen/0.1.1/pack.json` says
  `"apiLevel": 5`), `cmake --build build --target
  retroplug-packs-test -j$(nproc) && build/bin/retroplug-packs-test` (the `api-older` and `api-newer` fixtures are 4
  and 6 now), `pnpm test:cli-ts` (the index cases read the level from `tsfix`'s stamped `pack.json`),
  `pnpm test:native:packs` (after it, `build/packs/consolefix/1.0.0/pack.json`, which only the pack targets restamp,
  says `"apiLevel": 5`), `pnpm test:cli-ts:packs`, `pnpm check:docs`.
- [ ] **Commit:** `packs: API level 5`

### Task 7: the halves tool holds a pack's node types to its id

**Files:** `tools/build-pack-halves.mjs` (beside the `romRules` check, `:409-415`),
`packages/retroplug/test/script/build-pack-halves.test.ts`.

- [ ] **Failing tests** in `build-pack-halves.test.ts`, run as its other refusal cases are (a scratch template and
  package, the tool's exit status and stderr): a template `{ id: "pk", provides: { nodeTypes: ["rp.pk.a", "rp.other.b"]
  } }` is refused with exit 1 and `pk: pack.json's provides.nodeTypes names rp.other.b, which does not begin rp.pk. (a
  pack's node types carry its id)`; `rp.pk` alone (no dot after the id) and `rp.pkx.a` are refused the same way; a
  template with `["rp.pk.a"]` passes, and its written `pack.json` keeps the list. Check every existing case's template
  conforms (`bliptoaster`, `tsfix-proto`, `risa`, `bad`, `ins`, `rr`, `lsdj-launchpad`, `x`) and fix any that does not.
- [ ] **Implement**, before any half is bundled:
  ```js
  // A pack's node types carry its id (docs/downloadable-packs-part6-design.md section 1): every half's types are held
  // to provides.nodeTypes below, so holding that list holds them all. The loader refuses the same (PackManifest.cpp).
  const own = `rp.${pack.id}.`;
  for (const type of pack.provides?.nodeTypes ?? []) {
    if (typeof type !== "string" || !type.startsWith(own) || type.length === own.length) {
      throw new Error(`${pack.id}: pack.json's provides.nodeTypes names ${type}, which does not begin ${own} ` +
        "(a pack's node types carry its id)");
    }
  }
  ```
- [ ] **Verify** (exit 0 each): `pnpm test script/build-pack-halves`; `node scripts/cmake-build.js
  retroplug-bliptoaster-pack retroplug-mesen-pack retroplug-ts-fixture-packs retroplug-consolefix-pack
  retroplug-consolefix-cart-pack` (every in-tree pack with TS halves still builds).
- [ ] **Commit:** `packs: the halves build refuses a node type outside rp.<pack id>.`

### Task 8: the native fixture packs carry their ids

Everything here conforms before the rule exists, so this commit is green on its own and Task 9's rule changes no
fixture.

**Files:** `packages/native/test/packs/fixture/{CMakeLists.txt,FixtureSecond.cpp,manifests/packfixture-clone.json,
manifests/packfixture-pair.json,manifests/packfixture-scriptclash.json}`, `packages/native/test/packs/{PackLoader,
PackEngines,PackDiscovery,PackState,PackScript,PackArchive}.test.cpp`,
`packages/native/test/packs/script-fixture/CMakeLists.txt`,
`packages/native/test/packs/console-fixture/heap/consolefix-heap.pack.json`,
`packages/native/test/packs/heap/PackHeap.test.cpp:42`, `packages/native/cmake/{tests.cmake,warnings.cmake:59}`.

- [ ] **A clash with a built-in** (replaces the clone case, `PackLoader.test.cpp:274-278`): a table whose built-ins are
  `rp::graph::productPackages()` plus this binary's static `rp_packfixture_package()`; loading `packfixture` is refused
  with `registers node type rp.packfixture.tone, which package rp.packfixture has registered already`, and the table is
  empty. Name the case "a pack whose type a built-in package holds is refused".
- [ ] **packfixture-clone** loses `PREFIX rp.packfixture` (`fixture/CMakeLists.txt`); its manifest declares
  `rp.packfixture-clone.tone` and `.gain`; `PackDiscovery.test.cpp:279-300` and `PackState.test.cpp:173` use it as a
  second, unrelated pack (reword the comment "the two register the same node types"; check the cases still prove what
  they name).
- [ ] **packfixture-scriptclash** loses `PREFIX test.clash`; its manifest declares `rp.packfixture-scriptclash.tone`
  and `.gain`; `PackEngines.test.cpp:186-226`'s script pack (still loaded as `test.clash`) defines
  `rp.packfixture-scriptclash.sink` and `.tone`, and `placeTone` names them, so the pack still clashes with the script
  pack's first version.
- [ ] **packfixture-pair**: `FixtureSecond.cpp`'s `RP_PACKFIXTURE_PREFIX` is `"rp.packfixture-pair.second"`; the
  manifest declares the four types; `PackLoader.test.cpp:324-337` expects them and drops the half that loaded
  `packfixture` after the pair (no longer a clash). For `PackEngines.test.cpp:148-165` the holder needs the second
  package's types: add
  `retroplug_package_library(retroplug-packfixture-second-nodes ${_rp_fixture_dir}/FixtureSecond.cpp)` linked to
  `retroplug-node-sdk`, link it into `retroplug-packs-test` beside `retroplug-packfixture-nodes`, add it to
  `warnings.cmake:59`, declare `extern "C" const rp_package* rp_packfixture_second_package(void);` and hand that to
  `holder.addNodePackage`. (The pair module already links both sources into one library, so the two static libraries
  share no symbol but their distinct entries.)
- [ ] **The script fixtures** keep their folders (`scriptfix`, `-twin`, `-types`, `-syntax`, `-nofile`) and take
  `FIX_ID` `devtest`, the id whose types devtest's bundles register (`script-fixture/CMakeLists.txt:25-55`; a
  development folder need not be named after its id, `PackTable.cpp:311-315`). `PackScript.test.cpp:123-177`:
  `packageIds` is `rp.devtest.script`; `table.find("devtest")`; the twin, loaded after `scriptfix`, is refused as
  `pack devtest is loaded already from ...` (before anything compiles, so the 40-loads case still holds the slot
  count); `-types`, `-syntax` and `-nofile` keep their refusals, each in a table of its own, but for `-syntax`'s
  file name: the compile names `<id>.js` (`PackScript.cpp:19-24`), so `PackScript.test.cpp:150` expects
  `devtest.js`. No `packs-*` product lists devtest, so nothing built in holds those types.
- [ ] **consolefix-heap** becomes `"id": "consolefix"`, `"version": "0.1.0"`, `"halves": { "native": "rp-consolefix" }`
  (staged at `build/packs/consolefix/0.1.0`); `PackHeap.test.cpp:42`'s `heapPack()` follows. Check `cmake --build`
  makes two `rp-consolefix` modules in two folders without a collision; `run-ui-tests.mjs:231-235`'s `fixtureFolder`
  falls back to `1.0.0` when it finds two version folders, which is the console fixture's. If the two modules collide
  on any platform, compile the heap module with a type prefix of its own instead and say so in the report.
- [ ] **PackArchive.test.cpp:195,234:** the `instfix` manifests declare `rp.instfix.tone`.
- [ ] **Verify** (exit 0 each): `cmake --build build --target retroplug-packs-test retroplug-packs-heap-test
  retroplug-script-fixture-packs -j$(nproc)`, `build/bin/retroplug-packs-test`, `build/bin/retroplug-packs-heap-test`,
  `node scripts/cmake-build.js retroplug-consolefix-pack && pnpm test:ui packs` (a UI test that stages the console
  fixture still finds `1.0.0`), and `pnpm test:native:packs`.
- [ ] **Commit:** `test: the pack fixtures carry their ids; a clash is staged against a built-in`

### Task 9: the loader refuses a node type outside the pack's id

**Files:** `packages/native/src/host/packs/PackManifest.cpp` (after the `provides` block, `:461-470`),
`packages/native/test/packs/{PackManifest,PackLoader,PackProtocol}.test.cpp`,
`packages/native/test/packs/fixture/{CMakeLists.txt,manifests/packfixture-duplicate.json}` (the variant deleted),
`packages/native/test/packs/protocol-fixture/{CMakeLists.txt:7,protofix-clash/pack.json.in}`; spec/02 (the manifest
section), spec/07 (the part 6 entry).

- [ ] **Failing tests** in `PackManifest.test.cpp` (`[packs-manifest]`), with `manifestWith("provides", ...)` on the
  base manifest (id `demo`): `{"platforms":[],"nodeTypes":["rp.demo.tone","rp.other.x"],"roles":[]}` is refused with
  `provides.nodeTypes names rp.other.x, which does not begin rp.demo. (a pack's node types carry its id)`; `rp.demo` and
  `rp.demox.a` the same; `["rp.demo.tone"]` passes. The existing refusals at `:102-113` keep their texts (the new check
  runs after all three lists). A manifest at another API level with a foreign type is refused for its level.
- [ ] **Implement** after the `provides` block:
  ```cpp
  // A pack's node types carry its id (docs/downloadable-packs-part6-design.md section 1). Every half's types are held
  // to provides.nodeTypes (script, protocol and inserts below, a native library's in PackTable), so this one check
  // holds them all, before a library opens or a script compiles; it also makes a clash between two packs impossible.
  const std::string own = "rp." + m.id + ".";
  for (const auto& type : m.providesNodeTypes)
      if (type.size() <= own.size() || type.compare(0, own.size(), own) != 0) {
          refuse(why, "provides.nodeTypes names " + echoed(type) + ", which does not begin " + own +
                          " (a pack's node types carry its id)");
          return std::nullopt;
      }
  ```
- [ ] **packfixture-duplicate is deleted** (its `_rp_fixture_variant` line, its manifest, its `CMakeLists.txt` header
  line and its `checkRefused` in `PackLoader.test.cpp:267-268`): its manifest is refused before its library opens now,
  and Task 8's built-in holder case holds the registry's clash.
- [ ] **protofix-clash** takes `"id": "midi"` (its folder stays): the one pack id whose prefix holds a built-in script
  node, so the protocol trial's clash with `rp.midi.route` stays reachable; `PackProtocol.test.cpp:74`'s refusal keeps
  `rp.midi.route` and the helper checks `table.find("midi")`. The case at `:86-107` ("a pack whose type an earlier
  pack's protocol half holds") becomes "a pack naming another pack's type is refused by its prefix": the same
  `protofix-again` manifest, refused with `provides.nodeTypes names rp.protofix.up, which does not begin
  rp.protofix-again.`.
- [ ] **spec/07:** the part 6 entry's "Decide too whether a downloaded pack's protocol node types are held to a prefix
  ..." sentence goes (decided and built). spec/02's manifest section states the rule, where it is checked and that the
  clash checks remain for an id that is a built-in family.
- [ ] **Verify** (exit 0 each): `cmake --build build --target retroplug-packs-test -j$(nproc) &&
  build/bin/retroplug-packs-test`, `pnpm test:native:packs`, `pnpm test:ui:packs`, `pnpm test:cli-ts:packs`,
  `pnpm test:cli-ts` (every in-tree pack, archive and index case still loads), `pnpm test:plugin packs`.
- [ ] **Commit:** `packs: the loader refuses a node type outside rp.<pack id>.`

### Task 10: a built-in package's declared types carry its id

**Files:** `packages/retroplug/scripts/lib/packages.mjs` (the protocol node loop, `:523-560`),
`packages/retroplug/test/packages/{packages-generator.test.ts,run-generator.mjs}` and its fixture tree
(`fixtures/tree/packages/retroplug/{package.json,src/script/nodes.ts}`, `fixtures/expected/{protocol,scriptNodes}.ts`),
`packages/retroplug/scripts/build-device-pack.mjs` (`parseArgs` `:161-175`, after `typeIds` `:828`),
`cmake/packages.cmake` (`retroplug_device_script_pack` `:1501-1530`, `_retroplug_script_targets` `:1404-1412`),
`packages/retroplug/test/graph/device-pack.test.ts`.

- [ ] **Failing tests.** `packages-generator.test.ts`: a fixture package `alpha` declaring a protocol node `rp.beta.x`
  is refused with `alpha: the node rp.beta.x does not begin rp.alpha. (a package's node types carry its id; core's
  rp.midi.route is the one exception)`; a `core` fixture declaring `rp.midi.route` passes. `device-pack.test.ts`: the
  toolchain on a fixture pack registering `rp.t` with `--types-under rp.other.` exits non-zero with `build-device-pack:
  the pack registers rp.t, which does not begin rp.other.`; without the flag it builds as before.
- [ ] **The generator**, in the node loop after the `type` check:
  ```js
  // A package's node types carry its id, as a pack's do (docs/downloadable-packs-part6-design.md section 1). The one
  // exception is core's MIDI routing node, whose family the midi package names (spec/07, "One owner for the rp.midi
  // family"). Native types are named in C++, where this generator does not read them.
  const own = `rp.${pkg.name}.`;
  const excepted = pkg.name === "core" && node.type === "rp.midi.route";
  if (!excepted && (!node.type.startsWith(own) || node.type.length === own.length)) {
    throw new Error(`${pkg.name}: the node ${node.type} does not begin ${own} (a package's node types carry its id; ` +
      "core's rp.midi.route is the one exception)");
  }
  ```
  The fixture tree's shell package declares `rp.fixture.shell`: rename it `rp.retroplug.shell` (and the test's
  `rp.fixture.extra` to `rp.retroplug.extra`) in the tree, `run-generator.mjs`, the expected files and the test's
  expectations (`:372`, `:375`, `:737`, `:867`, `:874`, `:970`).
- [ ] **The duplicate-type scenario** (`run-generator.mjs:1202-1207`, expected at `packages-generator.test.ts:877-880`)
  sets the shell's node type to `rp.alpha.midi`, which the prefix check now refuses first (`retroplug: the node
  rp.alpha.midi does not begin rp.retroplug. ...`). Make it the prefix-refusal case (it is the `alpha`/`rp.beta.x` case
  above, in the shell; keep one of the two). A cross-package duplicate is now possible only within one family: stage it
  as a new `duplicate-type` scenario in which the fixture `core` package declares `rp.midi.route` and a scenario-made
  package `midi` (added to the scenario tree's product list) declares it too, expecting `two packages declare the
  script node rp.midi.route: core and midi`. If adding a package to a scenario takes more than one helper in
  `run-generator.mjs`, keep the prefix case alone and say in the report that the duplicate check now guards only core's
  exception, held by reading.
- [ ] **The toolchain:** `--types-under <prefix>` (optional; `--entry` mode only) refuses, after the Node reference run
  lists `typeIds`, any type that does not begin `<prefix>` or equals it. `retroplug_device_script_pack` takes an
  optional `TYPES_UNDER <prefix>` and passes it; `_retroplug_script_targets(<package>)` passes `TYPES_UNDER
  "rp.${package}."`, so n8's and devtest's script packs are held; the test packs (`scripttest`, `hog`, `slowload`,
  `system-category`) and the halves tool pass nothing.
- [ ] **Verify** (exit 0 each): `pnpm test packages`, `pnpm test graph/device-pack`, `node
  packages/retroplug/scripts/lib/packages.mjs` (the real tree passes), `./build.sh` (n8's and devtest's script packs
  rebuild with the flag), `pnpm typecheck`, `pnpm check:boundaries`.
- [ ] **Commit:** `packages: a package's protocol and script node types carry its id`

### Task 11: approach C: the pack contracts, the bundled modules, and risa and smsggdj as packs

**Files:** `packages/retroplug/scripts/lib/contracts.mjs`, `tools/build-shared-modules.mjs:40-82`,
`tools/build-pack-halves.mjs:64-70` (`packExternals`), `cmake/sdk/stage-sdk.cmake:48-50`,
`packages/risa/ts/cli/risaRom.ts:22`, `packages/node-sdk/native/src/graph/rp_pack.h` (the history line),
`packages/retroplug/test/script/build-pack-halves.test.ts`.

- [ ] **The lists** in `contracts.mjs`, after `CLI_UI_IMPORTS`:
  ```js
  /** The contract modules the host provides a pack that no shell file imports (docs/downloadable-packs-part6-design.md
   *  section 2): a native-backed service whose one instance is the host's. Every shared module set builds them beside
   *  SHELL_IMPORTS, every pack half leaves them external, and the SDK declares them; rule 9 does not read this list,
   *  since no shell file imports one. Part of the API level (graph/rp_pack.h). */
  export const PACK_IMPORTS = [
    { specifier: "@retroplug/dsp/kitJobs",
      reason: "the kit compiler's passes: the native decode, effects and recordings a format's slots run on" },
    { specifier: "@retroplug/dsp/chain",
      reason: "the offline job documents of the host's own rp.dsp and rp.core nodes a kit pass is built from" },
    { specifier: "@retroplug/n8/bridge", reason: "the MIDI to N8 bridge loop over the host's one N8 link" },
  ];

  /** The node API a protocol or script half bundles its own copy of (its nodes run in script contexts, which hold no
   *  RetroPlug module): no contract, but the SDK stages its source and declares it, so a pack outside the tree can
   *  bundle and typecheck it. */
  export const NODE_API = [
    { specifier: "@retroplug/core/defineNode", reason: "a node's definition, its ports and its block" },
    { specifier: "@retroplug/core/register", reason: "registerScriptNodes, which a script or protocol entry calls" },
    { specifier: "@retroplug/core/clock", reason: "the tick clock a sync node counts the transport with" },
    { specifier: "@retroplug/core/ports", reason: "the core port names a cart's node writes" },
    { specifier: "@retroplug/core/settingsSchema", reason: "a node's settings schema" },
  ];
  ```
  `PACK_BUNDLED` gains, after `nes/theme`: `@retroplug/tracker/nes/font` (the CHR tile codec), `@retroplug/tracker/
  nes/chrImage` (the CHR bank as an image), `@retroplug/tracker/nes/types` (the NES asset types, which a cart's ROM view
  re-exports), and a dsp entry `@retroplug/dsp/pack` (the LSDj and DMC sample packing and the PAL DMC rates). Update
  the list's comment: its first group serves the NES carts, the dsp entry any kit format.
- [ ] **The readers:** `build-shared-modules.mjs` adds `PACK_IMPORTS` to the `app`, `cli` and `render` sets' contracts
  (a pack's app half loads in all three, its cli half in the CLI); `build-pack-halves.mjs`'s `packExternals()` adds
  them; `build-contract-types.mjs` is Task 12's.
- [ ] **risa:** `cli/risaRom.ts` imports `NO_SLOT_REASON` from `@retroplug/dsp/kitContract`.
- [ ] **The SDK** stages the source the new bundling needs, after tracker's (`stage-sdk.cmake:48-50`):
  ```cmake
  # The node API a protocol or script half bundles (contracts.mjs' NODE_API) and dsp's PACK_BUNDLED module, as source:
  # core's and dsp's TypeScript, without their tests, as tracker's above.
  foreach(_p core dsp)
      file(COPY "${REPO}/packages/${_p}/package.json" "${REPO}/packages/${_p}/ts"
           DESTINATION "${OUT_DIR}/packages/${_p}" PATTERN "test" EXCLUDE)
  endforeach()
  ```
  `bundledModuleFiles()` resolves every `PACK_BUNDLED` entry at the start of every halves build, Mesen's included, so
  dsp must be staged in this commit.
- [ ] **rp_pack.h's history line** gains: `and the pack contracts gained @retroplug/dsp/kitJobs, /chain and
  @retroplug/n8/bridge (contracts.mjs' PACK_IMPORTS).`
- [ ] **Tests** in `build-pack-halves.test.ts`:
  - "PACK_BUNDLED names only modules their packages export, none of them a contract" (`:549`) also holds
    `PACK_IMPORTS` and `NODE_API`: every entry exported by its package, `PACK_IMPORTS` disjoint from the other contract
    lists and from `PACK_BUNDLED`, `NODE_API` disjoint from every contract list.
  - **risa as a pack:** the tool on `packages/risa` with a scratch template (id `risa`, `provides: { platforms: [],
    nodeTypes: ["rp.risa.sync"], roles: ["risa", "risa-assets", "risa-sync"] }`) builds every half: exit 0;
    `pack.json`'s `halves` are `app`, `ui`, `views`, `protocol` and `cli`; `js/app.js` has an import from
    `"@retroplug/dsp/kitJobs"` and from `"@retroplug/dsp/chain"` and none from `"@retroplug/dsp/pack"` or
    `"@retroplug/tracker/nes/font"`; `js/cli.js` imports `"@retroplug/n8/bridge"`; `js/protocol.js` has no `import`.
    Replace the protocol-only risa case (`:262-288`) with this one if it covers it.
  - **smsggdj as a pack:** the same with id `smsggdj`, `nodeTypes: ["rp.smsggdj.sync"]`, roles `["sms-sync"]`
    (its app's one role): halves `app`, `ui`, `protocol`.
  - If a half is refused, the message names the file and the module that imports it; classify it by the design's rule
    (stateless: `PACK_BUNDLED`; stateful or native-backed: `PACK_IMPORTS`), add it, and say so in the report.
- [ ] **Verify** (exit 0 each): `pnpm test script/build-pack-halves`, `pnpm test script/shared-modules`, `pnpm
  check:boundaries`, `pnpm typecheck`, `./build.sh` (the module sets rebuilt; the CLI's embedded SDK hash moves with
  the cli set, as spec/07's SDK gaps say), `pnpm test:cli-ts`, `pnpm test:native kit` and `pnpm test:native
  risa-kit` (LSDj and risa kits now reach `kitJobs` and `chain` as named modules), `pnpm test:ui`, `cmake --build
  build --target retroplug-sdk -j$(nproc)` and `ls
  build/sdk/retroplug-sdk-linux-x64/packages/{core/ts/defineNode.ts,dsp/ts/pack.ts}`; then Mesen against it:
  `RETROPLUG_SDK_ARCHIVE=$PWD/build/sdk/retroplug-sdk-linux-x64.tar.gz packages/mesen/tools/fetch-sdk.sh
  .superpowers/part6/sdk-6a1 && CC=gcc-13 CXX=g++-13 RP_PARITY_REQUIRE_TARGET=1 packages/mesen/tools/ci.sh
  .superpowers/part6/sdk-6a1 .superpowers/part6/mesen-build-6a1` (exit 0; this is `mesen-downstream`, locally).
- [ ] **Commit:** `packs: dsp's kit jobs and chain and n8's bridge are pack contracts; risa and smsggdj build as packs`

### Task 12: the SDK declares the node API, the pack contracts and the bundled modules

**Files:** `tools/build-contract-types.mjs:107-112`, `tools/check-contract-types.mjs:8-45`.

- [ ] **The emit** covers `SHELL_IMPORTS`, `UI_IMPORTS`, `CLI_UI_IMPORTS`, `PACK_IMPORTS`, `PACK_BUNDLED` and
  `NODE_API`; the header comment says why (a pack bundles the last two and still typechecks them; the SDK ships their
  source for the bundle and their declarations for the check).
- [ ] **The proof:** `check-contract-types.mjs` keeps `console-fixture/ts/protocol.ts` and `ts-fixture/protocol/ts/
  nodes.ts` (they import `core/defineNode` and `core/ports`, now declared) and drops them from its "Not kept" note.
- [ ] **Verify** (exit 0 each): `pnpm typecheck` (it runs `check-contract-types.mjs`, whose deletion check must still
  fail the program once), `cmake --build build --target retroplug-sdk -j$(nproc)`, then
  `build/sdk/retroplug-sdk-linux-x64/types/tsconfig.json`'s `paths` name `@retroplug/core/defineNode`,
  `@retroplug/dsp/kitJobs`, `@retroplug/n8/bridge` and `@retroplug/tracker/nes/font`.
- [ ] **Commit:** `sdk: declarations for the node API, the pack contracts and the bundled modules`

### Task 13: an out-of-tree TS-only pack proves approach C

**Files:** create `tools/fixtures/approach-c-pack/{README.md,LICENSE,CMakeLists.txt,package.json,pack.json,
ts/protocol.ts,ts/pulseNode.ts,ts/app.ts,ts/cli.ts,test/cli/approach-c.test.ts,tools/ci.sh}`; modify
`.github/workflows/build.yml` (`mesen-downstream`, after the template's steps).

- [ ] **The pack** (id `approach-c`, version `0.1.0`, MIT), shaped as `templates/pack` with no native half, so it
  builds against an SDK and nothing of the repo:
  - `CMakeLists.txt`: the template's preamble, `find_package(RetroPlugSDK REQUIRED CONFIG)`, `retroplug_package(
    approach-c DIR "${CMAKE_CURRENT_SOURCE_DIR}")`, `retroplug_pack(approach-c TS_HALVES)`.
  - `package.json`: `"name": "retroplug-approach-c"`, `"type": "module"`, `retroplug`: `requires` (`@retroplug/core`,
    `@retroplug/dsp`, `@retroplug/tracker`, `@retroplug/n8`), `app: "ts/app.ts"`, `cli: "ts/cli.ts"`, `protocol: {
    module: "ts/protocol.ts", nodes: [{ type: "rp.approach-c.pulse" }] }` (unwired, no label: a pack's nodes take their
    labels at load).
  - `pack.json`: the template's members (`id`, `name`, `version`, `license`, `source`, `requires`) with `provides: {
    platforms: [], nodeTypes: ["rp.approach-c.pulse"], roles: [] }` and `halves: {}`.
  - `ts/pulseNode.ts`: a node built from all of the node API, modelled on `packages/smsggdj/ts/smsSyncNode.ts`:
    `defineNode` with a `settingsSchema` setting, a `TickClock`, and a `CORE_BYTES` output, writing one byte per
    24-PPQN tick; `ts/protocol.ts` default-exports `[pulseNode]`.
  - `ts/app.ts`: `definePackage` contributing one `kitFormats` entry, id `approach-c`, whose `compile(runner, spec)`
    runs `compileSlots` and `load` (`@retroplug/dsp/kitJobs`, a contract), `resampleJob` (`@retroplug/dsp/chain`, a
    contract), `packDmc` and `palDmcRate` (`@retroplug/dsp/pack`, bundled) and returns the bank; it also exports a
    function using `encodeTile` from `@retroplug/tracker/nes/font` (bundled), so both bundled routes are in the half. It
    needs `import type {} from "@retroplug/dsp/packageContributions"` for `kitFormats` to typecheck, as
    `packages/risa/ts/app.ts:16` has.
  - `ts/cli.ts`: `defineCliTools` with one tool `approach-c-flags` that prints `COMMON_FLAGS` from
    `@retroplug/n8/bridge` (a contract).
  - `test/cli/approach-c.test.ts`: imports `pack:approach-c/app` and asserts its kit format's id, then calls `compile`
    with a runner whose `offlineRun` rejects with `no runner here` on a spec of one sample, and expects the result's
    `errors[0]` to contain `no runner here` (the host's `kitJobs` ran the slot and settled it).
  - `tools/ci.sh <sdk> <build>`: the template's `ci.sh` without the native test binary: the typecheck of `ts/`
    (`test/cli` imports `pack:` modules, which have no declarations), the configure and `cmake --build "$build"
    --target retroplug-approach-c-pack -j`, then checks on `$build/packs/approach-c/0.1.0`: `pack.json`'s halves are
    `app`, `cli` and `protocol`; `js/app.js` imports `@retroplug/dsp/kitJobs` and `@retroplug/dsp/chain` and does not
    import `@retroplug/dsp/pack` or `@retroplug/tracker/nes/font`; `js/cli.js` imports `@retroplug/n8/bridge`;
    `js/protocol.js` holds no `import` and holds `rp.approach-c.pulse`. Then the SDK's CLI with fresh roots as the
    template's `ci.sh` sets them: `--pack <dir> pack list --json` holds `"status": "loaded"` for `approach-c`;
    `--pack <dir> --help` lists `approach-c-flags`; `--pack <dir> test test/cli --fail-on-skip` passes. Last, the
    `.rppack` (`pack-archive.cmake`). Fail on the first check that does not hold, naming it.
  - `README.md` (a few lines): what the fixture proves, that it builds only against an SDK, and how to run it.
- [ ] **CI:** in `mesen-downstream`, after the template's two steps:
  ```yaml
      # Approach C (docs/downloadable-packs-part6-design.md section 2): a TS-only pack built outside the tree against
      # this run's SDK bundles core's node API and dsp's packing from the SDK's source and imports the host's kit jobs,
      # kit chain and N8 bridge, and the SDK's CLI loads it and runs its app half.
      - name: Approach C, a TS-only pack built against this run's SDK
        run: tools/fixtures/approach-c-pack/tools/ci.sh "$RUNNER_TEMP/retroplug-sdk" "$RUNNER_TEMP/approach-c-build"
  ```
- [ ] **Verify** (exit 0 each): `cmake --build build --target retroplug-sdk -j$(nproc)`;
  `RETROPLUG_SDK_ARCHIVE=$PWD/build/sdk/retroplug-sdk-linux-x64.tar.gz packages/mesen/tools/fetch-sdk.sh
  .superpowers/part6/sdk-6a1`; `tools/fixtures/approach-c-pack/tools/ci.sh .superpowers/part6/sdk-6a1
  .superpowers/part6/approach-c-build`. Then prove the check can fail: with `@retroplug/dsp/kitJobs` taken out of
  the staged SDK's `contracts.mjs` `PACK_IMPORTS` (in `.superpowers/part6/sdk-6a1`, a scratch copy), the build fails
  naming `kitJobs`; restore the SDK by fetching it again. `pnpm check:boundaries` and `pnpm typecheck` (the fixture is
  outside every workspace and scan).
- [ ] **Commit:** `test: an out-of-tree TS-only pack bundles the node API and imports the pack contracts`

### Task 14: docs

**Files:** spec/02 (the pack contracts, `PACK_IMPORTS` and `NODE_API`, `PACK_BUNDLED`'s new entries, the SDK
staging core's and dsp's sources, `RP_API_LEVEL`'s level 5 reasons), spec/06 (the SDK's content: core and dsp sources,
the new declarations; `mesen-downstream`'s approach-C step; the generator's and the toolchain's type checks with
`--types-under`; the halves tool's prefix check; `test:plugin`'s `[n8-policy]` and `N8MidiPolicy.test.cpp`),
spec/13 (the box's policy node in n8), spec/00 (the n8 and bliptoaster rows of the package layout), spec/07, the part 6
design.

- [ ] **spec/07**, real work only, as entries: "Native built-in node types hold no prefix" (host-io's
  `rp.host.midi-in/out`, graph-runtime's `rp.host.audio-out` and device-io's `rp.device.midi-in` are outside their
  package ids, named in C++ where no check reads them, held by `product-registrations.json` alone); in "Pack tests still
  missing", a clause: no in-tree pack carries a script half built from a package's own script pack, so
  `retroplug_pack`'s `--script-from` path is held by the halves tool's own cases alone. Read "What a pack may
  reach" and "The pack SDK's gaps" and change what 6a-1 changed in them (a protocol half's core comes from the SDK's
  source now; the device-pack toolchain is still not in the SDK), nothing else.
- [ ] **The part 6 design:** the status line says 6a-1 is built, with this plan; sections 1 and 2 say where the build
  differs: the built-in exception is core's `rp.midi.route` alone and native built-ins are not held;
  `rp.controller.session` became `rp.launchpad.session`; `kitJobs` and `chain` are contracts and `pack` is bundled, and
  why; `nes/types` is bundled too.
- [ ] **Verify:** `pnpm check:docs` (exit 0);
  `git grep -n "rp\.sms\.sync\|rp\.controller\.session\|rp\.bliptoaster\.midi-policy" -- spec` prints nothing.
- [ ] **Commit:** `docs: part 6a-1 is built: node types carry their ids, the policy is n8's, approach C`

## Gate A6

- [ ] **The local set:** `.superpowers/part6/gate-a.sh`, each command's exit code in
  `.superpowers/part6/gate-a-local.txt` and its log beside it:

```bash
#!/usr/bin/env bash
# Gate A6's local verify set: each command's exit code into gate-a-local.txt, logs beside it.
cd /workspaces/cuttlefish
out=.superpowers/part6/gate-a-local.txt
logs=.superpowers/part6/gate-a-logs
sdk=.superpowers/part6/sdk-gate
mkdir -p "$logs"
echo "Gate A6 local, $(date -u +%FT%TZ), RetroPlug $(git rev-parse --short HEAD)" > "$out"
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
run sdl-smoke pnpm sdl:smoke
run device-check pnpm device:check
run device-box pnpm device:box
run sdk cmake --build build --target retroplug-sdk -j"$(nproc)"
rm -rf "$sdk"
run sdk-fetch env RETROPLUG_SDK_ARCHIVE="$PWD/build/sdk/retroplug-sdk-linux-x64.tar.gz" \
	packages/mesen/tools/fetch-sdk.sh "$sdk"
run mesen-downstream env CC=gcc-13 CXX=g++-13 RP_PARITY_REQUIRE_TARGET=1 \
	packages/mesen/tools/ci.sh "$sdk" .superpowers/part6/gate-mesen-build
rm -rf .superpowers/part6/gate-example
run template-new "$sdk/bin/retroplug-cli" pack new example .superpowers/part6/gate-example
run template-ci .superpowers/part6/gate-example/tools/ci.sh "$sdk" .superpowers/part6/gate-example-build
run approach-c tools/fixtures/approach-c-pack/tools/ci.sh "$sdk" .superpowers/part6/gate-approach-c-build
echo done >> "$out"
```

  Every line reads `0`. Also: `git status --porcelain` shows nothing but `deps/sameboy`; `git -C packages/mesen status
  --porcelain` is empty and `git submodule status packages/mesen` still names `04d5c008` (`v0.1.1`);
  `git diff 076cf427c -- .github/workflows/pack-index-live.yml` is empty.
- [ ] **CI** (pre-approved): once every local line reads `0`, `git push origin feature/modularize` and `gh workflow run
  build.yml --ref feature/modularize`; watch it in the background (`gh run watch <id> --exit-status`, run with
  `run_in_background`), and record the run id and each job's conclusion (linux, linux-arm64, windows, macos,
  `mesen-downstream` with its approach-C step) in `.superpowers/part6/gate-a-ci.txt`. A failure is diagnosed and fixed,
  never re-run away without a reason. The live workflow is not run (it is red against level 5 by design, spec/07).

## Open questions

None. The controller settled the two this plan raised (2026-12-09): the launchpad rename stands, and `kitJobs` and
`chain` stay contracts (they build the host's native kernel job documents, so the host owns that code), with
`dsp/pack` bundled.
