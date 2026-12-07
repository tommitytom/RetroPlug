# Downloadable packs part 3c: the template, the contracts, the audio insert and signing. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An outside developer runs `retroplug-cli pack new <id>`, gets a pack repo that typechecks, builds, tests and
(given Apple credentials) signs against RetroPlug's SDK on four platforms, and whose native audio effect a user can turn
on per system in the app; RetroPlug's CI proves that template on every change, and the first-party Mesen pack is signed
and notarized.

**Architecture:**
- **Three milestones, three push gates, as 3b's were.** 3c-1 is RetroPlug: packs name their contract dependencies in
  `retroplug.requires`, the SDK ships the contracts as `.d.ts` declarations, a pack can declare **audio inserts** (its
  native nodes between a system's mix and the output, switched by roles), the hosts accept other teams' packs, and
  `templates/pack/` ships in the SDK with `retroplug-cli pack new`, scaffolded and tested on every change. 3c-2 is the
  Mesen repo: it moves to `retroplug.requires`, typechecks against the SDK's declarations, and signs and notarizes its
  macOS pack. 3c-3 is RetroPlug's pointer bump.
- **The audio insert is a role-declared data table, like the protocol tables**, never a placer slot or a `RoleType`
  field. It is absent from a document unless a role turns it on, so every existing golden stays byte-identical.
- **The pin rule holds:** the Mesen repo's `sdk.json` names a green RetroPlug commit, so 3c-2 pins Gate A.

**Tech Stack:** C++20, TypeScript (5.7 for declaration emit, the packages' 7 for typecheck), CMake, Bash, pnpm 10,
GitHub Actions (macOS codesign, notarytool).

---

## Where this sits

[The part 3 design](downloadable-packs-part3-design.md) section 5 is this milestone, with the two items 3a deferred to
it (design sections 1 and 2: the contract declarations and `retroplug.requires`). 3b is built: RetroPlug `23cc18a45`,
Mesen `1fee342` pinning `8c1c82025`. The surveys are `.superpowers/part3c/survey-{template-signing,contracts-requires,
audio-insert}.md`, and the review that reshaped this plan is `.superpowers/part3c/plan-review.md` (its B/I/M numbers
are cited below). Every file:line here was checked against the tree on 2026-12-07.

**The user's decisions (2026-12-07):**
- **Signing is proven during 3c** with the six `MACOS_*` secrets (`MACOS_CERTIFICATE`, `MACOS_CERTIFICATE_PWD`,
  `MACOS_SIGN_IDENTITY`, `MACOS_NOTARY_APPLE_ID`, `MACOS_NOTARY_PASSWORD`, `MACOS_NOTARY_TEAM_ID`, as `release.yml`
  names them) added to `tommitytom/RetroPlug-mesen`. The user adds them when they can; until then the signing leg is
  built and shown to skip cleanly, and its real run waits for them.
- **The template's example is a small native effect node.**
- **3c adds an audio insert**, so that effect is usable in the app (planning found no way for a pack to put a native
  audio node into the app's graph).
- **Pushing to run CI is pre-approved for 3c** (the user, 2026-12-07): each gate pushes once its local verify is green.

## Decisions this plan makes

- **Audio inserts, declared per role kind** in a package's `package.json`: `retroplug.inserts: { "<kind>": { node,
  input, output, enable?, params? } }`. The halves tool copies it into the stamped `pack.json` (as it rebuilds
  `protocol` from `package.json`, `build-pack-halves.mjs:236-274`, :366-370); nothing hand-writes it in `pack.json`.
  - `node` is a type the pack's **native** half provides (`provides.nodeTypes`, registered by the native half); `kind`
    is one of the pack's `provides.roles`; a kind in both `protocol.roles` and `inserts` is refused (one node per
    `sys-<id>/<kind>`). `input`/`output` are stereo audio ports of the node. `enable` names the role config field that
    turns it on (absent: on whenever the role is present). `params` names role config fields that are the node's
    params.
  - In the document the insert is `sys-<id>/<kind>`, placed after the system nodes, with `settings` = the role config
    minus the `params` fields and `params` = those fields (a param is a document `params` member: B3), so a reload or
    a render reproduces a live edit.
  - A system may carry several (`GraphSystem.inserts: []`), chained in the system's role order: mix, the first, the
    next, then wherever the mix went (I7).
  - Placed exactly when buildGraph reads the system's mix: stereo, the per-instance routings, perSystem renders, and a
    split routing that fell back (`buildGraph.ts:609-617`, :637-654); never under a valid split or perChannel, which
    read streams (I6). A helper `mixOf(system)` replaces the two reads of `sys-<id>.mix` (:585, :641).
  - The store: an edit to an insert role's config republishes when a non-`params` field moved (today a non-protocol
    role publishes nothing: `systemsStore.ts:1365`, I1); a `params`-only edit, when the insert is placed, sends
    `backend.setParam("sys-<id>/<kind>", key, value)` (any node id works: `backend.ts:183`) and publishes nothing.
  - The id `sys-<id>/<kind>` is what the project store's recovery drops when a node type is unknown
    (`projectStore.ts:413-427`, :1219-1229), so a project whose pack is missing still opens.
  - DirectGraph does not place inserts (it is the third publisher, `protocolNodes.ts:11-15`); the spec says so.
  - Not a placer slot (a project-wide model, pack JS inside buildGraph, no way to redirect `sys.mix`); not a `RoleType`
    field (buildGraph reads no registry; the planner bundle carries no schema). In-tree product packages do not use
    inserts yet, so no generated in-tree table is built (YAGNI, M5): packs only.
- **`RP_API_LEVEL` 3 to 4**: a level-3 host would load an insert-declaring pack with a dead effect. The level is stamped at
  build everywhere (`packs.cmake:142`, `build-pack-halves.mjs:421`), so no manifest literal changes; update
  `PackManifest.cpp:25-26`'s comment and spec/02 so "unknown members are ignored" and "a bump refuses" read together
  (M2).
- **`retroplug.requires` and `retroplug.devRequires`**: flat arrays of `@retroplug/*` names, read by the three readers
  beside `dependencies`/`devDependencies` (`check-boundaries.mjs` `workspace()` :194-230; `packages.cmake`
  `_retroplug_read_declarations` :557-589; `scripts/lib/packages.mjs` `order()` :248-300). Not by
  `build-device-pack.mjs:264` (a device scenario's manifest is RetroPlug's own, M4). In the RetroPlug workspace a root
  `.pnpmfile.cjs` `readPackage` hook turns a workspace project's `retroplug.requires`/`devRequires` into
  `workspace:*` dependencies, so pnpm links them and every in-tree resolver (tsc, the test bundlers' esbuild) keeps
  working (B1). Task 1 proves pnpm 10 applies the hook to workspace projects with a fixture package; if it does not,
  the fallback is that an in-tree package keeps its `workspace:*` entries beside `retroplug.requires` (nothing installs
  a pack repo's `package.json` outside RetroPlug, so they are harmless there), and the template declares only
  `retroplug.requires`.
- **The declarations are generated**: `tools/build-contract-types.mjs` runs the root's `typescript-5` (5.7.3) `tsc
  --declaration --emitDeclarationOnly` over the union of `SHELL_IMPORTS`, `UI_IMPORTS` and `CLI_UI_IMPORTS` entries
  with `rootDir` the repo, then copies the `.d.ts` inputs tsc does not emit (`core/ts/runtime.d.ts`,
  `packages/retroplug/ui/types/lvgljs-ui.d.ts`) and `packages/retroplug/cli/sdk-types.d.ts` (as the `retroplug-cli`
  module), and writes `types/tsconfig.json` (I3): `paths` for every contract specifier, `react`, `react/jsx-runtime`,
  `zod`, `lvgljs`, `lvgljs-ui` and `retroplug-cli`; the base's `lib` (`["ES2020","ES2022.Array"]`), `target`,
  `module`, `moduleResolution: "bundler"`, `jsx: "react-jsx"`, `strict`, `skipLibCheck: true` (the emitted
  `configFields.d.ts` fails lib checking under 5.7), `files: [runtime.d.ts]`. The SDK's `package.json` pins
  `typescript`, `@types/react` and `zod` (SHARED_LIBRARIES' version) beside esbuild, installed by `fetch-sdk.sh`'s
  existing `npm install --prefix`.
- **A pack repo's standalone typecheck** is generated by its `tools/ci.sh` into the build dir
  (`{ "extends": "<sdk>/types/tsconfig.json", "include": [<repo>/ts, <repo>/test/cli] }`) and run with
  `node "<sdk>/node_modules/typescript/bin/tsc" -p ...` (portable to Windows Git bash, B2). A tracked `tsconfig.json`
  serves editors only in the template; Mesen keeps its in-tree one (I14).
- **CLI_UI_IMPORTS reach packs everywhere**: `packExternals()` (`build-pack-halves.mjs:52-58`) and the app's shared
  module set (`tools/build-shared-modules.mjs:43-52`) both gain it, so a pack half importing `@retroplug/ui/format`
  builds and loads in the CLI and in the standalone (I5).
- **The template**, `templates/pack/`, staged into the SDK at `templates/pack` and copied into the build tree at
  `build/templates/pack` by a real build dependency of `retroplug-cli` (M14); the CLI looks in `RP_TEMPLATE_DIR`, then
  `dirname(tjs.exePath)/../templates/pack`, else fails saying to use the SDK's CLI.
  - A ring modulator: `rp.<id>.ring`, stereo in, stereo out, one param `frequency` (1 to 2000 Hz, default 30), on
    `graph/node.hpp`, under 120 lines.
  - Halves: app (a feature role `<id>` with config `{ enabled: false, frequency: 30 }`, hand-written `parse` like
    `consolefix`'s, and a RomProvider attaching it to every ROM); ui (two role rows, `toggle` and `range`,
    `ui/ts/contribution.ts:141-166`); `retroplug.inserts.<id> = { node: "rp.<id>.ring", input: "in", output: "out",
    enable: "enabled", params: ["frequency"] }`.
  - Tests: Catch2 on the SDK's node rig (a constant in gives `c * sin(2 pi f t)` sample for sample); a `retroplug-cli`
    test by audio only (no SDK growth): under `RETROPLUG_DETERMINISTIC=1`, fresh boots of the CLI's embedded mGB
    (`loadEmbedded("mgb")`) driven by the same notes render dry, wet (role enabled) and wet-then-disabled; wet differs
    from dry, disabled equals dry byte for byte (I10).
  - Repo files: `tools/fetch-sdk.sh`, `tools/ci.sh` (Mesen's generic parts plus the generated typecheck), tracked
    `100755`; `tools/sign-pack.sh`; `sdk.json`; a four-platform `.github/workflows/ci.yml` with the gated macOS signing
    leg; `.gitignore` (with `.retroplug-sdk/`, `build/`, `build-ci/`, `test/sdk/`, `test/.rp-test-build/`, M15);
    `README.md` (including: a pack installed live attaches its role to running systems at the next load, M10);
    `LICENSE` naming the author's choice.
  - `pack new <id> [dir]`: id `[a-z][a-z0-9-]{1,30}`, a non-empty target refused, `__ID__` and `__ID_C__` (the C
    identifier form) replaced in contents and names, `tools/*.sh` chmod 755 after the rewrite (I11). `sdk.json` comes
    from the SDK's `retroplug-sdk.json` beside the CLI (`{ repo: "tommitytom/RetroPlug", commit }`, warning when
    `dirty`); from a build tree it writes none and says `fetch-sdk.sh` then needs `RETROPLUG_SDK_ARCHIVE`.
  - **Every RetroPlug CI leg compiles the template** (M6): a configure-time instance (`tplcheck`) of its native library
    and Catch2 test, built and run by `test:plugin`, so `/W4 /WX` and Apple clang meet it here first.
- **No script half in the template**: the SDK still cannot build one (part 6).
- **Signing a pack**: the macOS CI leg sets up the keychain in a workflow step (`release.yml:363-373`), gated on a
  job-level `HAS_SIGNING` and `runner.os == 'macOS'`; `tools/ci.sh` builds the pack, then, when
  `MACOS_SIGN_IDENTITY` is set, calls `tools/sign-pack.sh <version dir>` before the CLI tests (so the tested module is
  the signed one) and archives last with `cmake -DDIR -DOUT -P <sdk>/cmake/pack-archive.cmake` (I13). `sign-pack.sh`
  signs the module (`codesign --force --options runtime --timestamp`), submits a zip of it to `notarytool --wait`,
  fails unless the status is `Accepted` (printing `notarytool log` otherwise; the status is the notarization proof,
  M12), and prints `codesign -dv` (team) and `codesign --verify --strict`. A bare dylib cannot be stapled; the design
  accepts the online check. Secrets are never echoed.
- **The hosts' entitlement**: `packaging/macos/host.entitlements` (`com.apple.security.cs.disable-library-validation`),
  passed to `release.yml`'s `sign` on `RetroPlug.app`'s own bundle call (not the main executable, which the bundle
  call re-signs, I12) and on `retroplug-cli`; plugins unchanged. `build.yml`'s macOS job lints the plist; the first
  release proves it.

## Rules (all tasks)

- Read AGENTS.md first. Commits stage files by name, carry no `Co-Authored-By` and no attribution; never touch
  `deps/sameboy`; no bare `git stash`; never force-push; never touch RetroPlug's `main`.
- Comments and docs never say "step N" or "Task N", wrap at 120 columns, never use the em dash character.
- Edit with the file editor; no `sed -i`/`perl` over sources, and **never Python, not even an empty `python3`**.
- `/W4 /WX` on our targets: new targets join `packages/native/cmake/warnings.cmake`'s list.
- A golden change is never noise: inserts leave every existing golden byte-identical; new golden cases are additive.
- Every new check must be able to fail: each task runs one negative check, recorded in `.superpowers/part3c/`.
- A commit that finishes a spec/07 item deletes it in that commit (M9).

---

# Milestone 3c-1: RetroPlug's own

### Task 1: `retroplug.requires`, and the workspace resolves it

**Files:** create `.pnpmfile.cjs`; modify `packages/retroplug/scripts/check-boundaries.mjs` (`workspace()`, header
:66-69), `packages/retroplug/scripts/lib/packages.mjs` (`order()`), `cmake/packages.cmake`
(`_retroplug_read_declarations`); fixtures under `packages/native/test/packages/` (configure-time) and the boundary
checker's tests.

- [ ] **Step 1: The hook, proved first.** A throwaway workspace package (not committed) declaring only
  `retroplug.requires: ["@retroplug/core"]`: after `pnpm install`, `packages/<it>/node_modules/@retroplug/core` links
  to `../core` and its TS imports of `@retroplug/core/consoles` typecheck. If pnpm 10 does not run `readPackage` for
  workspace projects, stop, record it, and take the fallback (in-tree packages keep `workspace:*` beside
  `retroplug.requires`); either way `pnpm install --frozen-lockfile` must pass with the committed lockfile.
- [ ] **Step 2: Failing tests** for the readers: a configure fixture whose native dependency is declared only in
  `retroplug.requires` builds; one whose test target links `testing` declared only in `retroplug.devRequires` builds;
  undeclared still fails with today's text; a malformed member (not an array of `@retroplug/*` strings) fails naming
  the package; the TS checker passes a fixture importing `@retroplug/core/consoles` with the member and fails without;
  `order()` refuses a product listing a package before one it names in `retroplug.requires` (M7).
- [ ] **Step 3:** Implement; reconfigure (`./build.sh`), `pnpm check:boundaries`, `pnpm typecheck`, `pnpm test`, the
  fixture tests. Negative: drop the new read from one reader, see its fixture fail.
- [ ] **Step 4: Commit**: `git commit -m "packages: a package may name its contracts in retroplug.requires"`.

### Task 2: The contract declarations

**Files:** create `tools/build-contract-types.mjs`, a proof test (`packages/retroplug/test/sdk/contract-types.test.ts`
or a `tools/` script that `pnpm typecheck` runs).

- [ ] **Step 1:** The generator, as the decisions section specifies, writing into a given directory.
- [ ] **Step 2: The proof** (I4): run the generator into a temp dir, then typecheck the halves that import only
  contracts (list them: `console-fixture/ts/{app,consoles}.ts`, `console-fixture/cart/ts/app.ts`, Mesen's
  `ts/{app,consoles}.ts` and `ts/ui/index.ts`, the ts-fixture app halves that import no `@retroplug/launchpad`) with a
  tsconfig extending the generated one. Passes; negative: delete one emitted `.d.ts`, it fails.
- [ ] **Step 3: Commit**: `git commit -m "sdk: the contract modules as generated declarations, with a tsconfig a pack
  extends"`.

### Task 3: The SDK ships the declarations, and CLI_UI_IMPORTS reach packs

**Files:** `cmake/sdk/stage-sdk.cmake` (run the generator into `types/`; `package.json` gains `typescript`,
`@types/react`, `zod`), `cmake/sdk.cmake`, `tools/build-pack-halves.mjs` (`packExternals()`),
`tools/build-shared-modules.mjs` (the app set), a halves-tool test and a `test:ui:packs` case (a fixture half importing
`@retroplug/ui/format` builds and loads in the UI host).

- [ ] **Step 1: Failing tests** (the halves tool refuses `@retroplug/ui/format` today; the UI host fails to resolve it).
- [ ] **Step 2:** Implement; `cmake --build build --target retroplug-sdk -j$(nproc)`, then extract the archive, run
  `npm install --prefix <sdk>` and typecheck Task 2's halves against `<sdk>/types/tsconfig.json` with the SDK's own
  `tsc`. `pnpm test`, `pnpm test:ui:packs`.
- [ ] **Step 3: Commit**: `git commit -m "sdk: the declarations and their TypeScript ship in the SDK, and the UI
  contracts reach a pack everywhere"`.

### Task 4: The insert in the pack manifest, and API level 4

**Files:** `packages/node-sdk/native/src/graph/rp_pack.h` (4, with the history line), `packages/native/src/host/packs/
PackManifest.{hpp,cpp}` (`inserts`, closed keys; membership: `node` in `provides.nodeTypes`, kind in
`provides.roles`, kind not in `protocol.roles`, as protocol's checks at :571-574; the :25-26 comment),
`PackTable.cpp` (the insert node is registered by the native half, :405-421), `packages/native/src/host/js/
PackLoaderCore.cpp` (hand TS `inserts` and each insert node's native descriptor), `tools/build-pack-halves.mjs` (copy
`retroplug.inserts` into the stamped `pack.json`, closed-key check), manifest tests in `packages/native/test/packs/`,
a halves-tool test.

- [ ] **Step 1: Failing tests**: a well-formed insert loads; each refusal (node not provided, node not native, kind
  not a provided role, kind also a protocol role, missing `input`/`output`, unknown key) gives a reason; the halves
  tool copies and checks the member.
- [ ] **Step 2:** Implement, bump the level, `cmake --build build -j$(nproc)`; `pnpm test:plugin`,
  `pnpm test:native:packs`, `pnpm test:cli-ts:packs` (every pack loads at 4).
- [ ] **Step 3: Commit**: `git commit -m "packs: a pack may declare audio inserts; RP_API_LEVEL 4"`.

### Task 5: `consolefix`'s ring node

**Files:** `packages/native/test/packs/console-fixture/` (a native node `rp.consolefix.ring` in a new `FixtureRing.cpp`,
on the package entry beside `rp.consolefix.tone`; `provides.nodeTypes` gains it), `test/ConsoleFixture.test.cpp`.

- [ ] **Step 1:** Failing Catch2 case (a constant in gives `c * sin(2 pi f t)` sample for sample at 48 kHz; the param
  moves the frequency); implement; the fixture binary and `pnpm test:plugin` pass.
- [ ] **Step 2: Commit**: `git commit -m "test: consolefix gains a ring-modulator node"`.

### Task 6: Inserts in the TS registry

**Files:** create `packages/retroplug/src/contributions/insertRegistries.ts` (a live `audioInsertsRegistry`); modify
`src/packs/{loadPacks,protocolHalf}.ts` (commit a pack's inserts, checked against the native descriptors PackLoaderCore
hands over: stereo audio `input`/`output`, `enable` a string, `params` strings that are the node's params).

- [ ] **Step 1: Failing tests** (pure tier, as `protocolHalf`'s are): a valid insert commits; non-stereo ports, a param
  the node lacks, a kind already a protocol role, each refused with a reason (I15's negatives).
- [ ] **Step 2:** Implement; `pnpm test`, `pnpm typecheck`. Commit: `git commit -m "packs: a pack's inserts join a live
  registry, checked against its native node"`.

### Task 7: Inserts in the graph

**Files:** `src/graph/buildGraph.ts` (`GraphSystem.inserts`, `mixOf`, placement after the system nodes, settings and
params split), `packages/retroplug/test/graph/` tests, `test/graph/golden/build-graph-roles.json` (additive cases).

- [ ] **Step 1: Failing tests**: one insert under stereo, onePerInstance, twoPerInstance and perSystem wires
  `sys-1.mix -> sys-1/<kind>.<input>` and `<output>` where the mix went, with `settings` and `params` split (a model
  with `frequency: 440` emits `params: { frequency: 440 }`); two inserts chain in role order; a split routing with two
  systems (fallen back) places it; a valid split and perChannel do not; a linked pair (sumOrder) places each system's
  own. Existing goldens unchanged (their tests are the check).
- [ ] **Step 2:** Implement; add golden cases through the recorder (`RP_GOLDEN_UPDATE=1 pnpm test
  graph/build-graph-role-goldens`): one insert under stereo and onePerInstance, two chained; the diff is additions only.
  The cases name `rp.consolefix.ring` (Task 5), which `BuildGraphGoldens.test.cpp` plans through the statically linked
  fixture (:164).
- [ ] **Step 3:** `pnpm test`, `pnpm test:plugin`. Commit: `git commit -m "graph: a system's audio inserts sit between
  its mix and the output"`.

### Task 8: Inserts in the store, held end to end on `consolefix`

**Files:** `src/stores/systemsStore.ts` (`graphSystems` fills `inserts` for enabled insert roles; `setRoleConfig`
publishes or sets live as the decisions section says); `console-fixture/package.json` (`retroplug.inserts.
consolefix-ring`, a feature role `consolefix-ring` `{ enabled: false, frequency: 30 }`, attached by a RomProvider only
for a new `roms/tone-ring.rpfix`, so no existing role list moves, I8); create `roms/tone-ring.rpfix` (README records the
bytes); create `packages/retroplug/test-native/insert-ring.test.ts`.

- [ ] **Step 1: Failing tests**: a store test (enable publishes a document with the insert; a `frequency` edit while
  enabled sends one `setParam` on `sys-1/consolefix-ring` and publishes nothing; while disabled, publishes nothing and
  sets nothing). The test-native file, in pack mode, wraps the backend to capture `setGraph` documents (I9): enabling
  publishes `sys-1/consolefix-ring` with `params.frequency`; a `frequency` edit adds no `setGraph`; under
  `RETROPLUG_DETERMINISTIC=1` fresh boots render dry, wet and wet-then-disabled: wet differs from dry, disabled equals
  dry byte for byte; save, reload, render equals the live-edited render (B3); a project saved with the role, opened
  with the pack moved aside, opens without the insert.
- [ ] **Step 2:** Implement; `pnpm test`, `pnpm test:native:packs`, every consolefix test file unchanged in its
  assertions. Commit: `git commit -m "graph: an insert role switches its node on and moves its params live, held on
  consolefix"`.

### Task 9: The template's native half and its in-tree build

**Files:** create `templates/pack/{CMakeLists.txt,native/CMakeLists.txt,native/src/Ring.cpp,native/test/Ring.test.cpp,
pack.json,LICENSE}`; `packages/native/cmake/tests.cmake` (the `tplcheck` instance: configure_file each template native
file with `__ID__`=`tplcheck`, `__ID_C__`=`tplcheck`, build its library and Catch2 binary, on the warnings list);
`scripts/run-plugin-tests.mjs` and the root `test:plugin` build list (run it).

- [ ] **Step 1:** Write the native half and the Catch2 test (as consolefix's ring case); the `tplcheck` binary builds
  and passes in `pnpm test:plugin`. Negative: break the ring's math, see the case fail.
- [ ] **Step 2: Commit**: `git commit -m "templates: the pack template's ring-modulator node, compiled and tested on every
  leg"`.

### Task 10: The template's TS halves, tests and repo files

**Files:** create `templates/pack/{package.json,tsconfig.json,ts/app.ts,ts/ui/index.ts,test/cli/ring.test.ts,
tools/fetch-sdk.sh,tools/ci.sh,tools/sign-pack.sh,sdk.json,.github/workflows/ci.yml,.gitignore,README.md}` (shell
scripts tracked `100755`); `cmake/sdk/stage-sdk.cmake` (stage `templates/pack`); the CLI build copies it to
`build/templates/pack`.

- [ ] **Step 1:** Write them. Prove by hand: copy to `/tmp/tpl`, substitute `example` with a throwaway Node one-liner,
  `RETROPLUG_SDK_ARCHIVE=$PWD/build/sdk/retroplug-sdk-linux-x64.tar.gz /tmp/tpl/tools/fetch-sdk.sh /tmp/tpl-sdk`,
  `/tmp/tpl/tools/ci.sh /tmp/tpl-sdk /tmp/tpl-build`: the generated typecheck, the build, the Catch2 test and the CLI
  test pass; `tools/sign-pack.sh` without `MACOS_SIGN_IDENTITY` prints its skip notice and exits 0. Negative: a
  type error in `ts/app.ts` fails `ci.sh`'s typecheck.
- [ ] **Step 2: Commit**: `git commit -m "templates: the pack template's halves, tests, CI and tools"`.

### Task 11: `retroplug-cli pack new`

**Files:** `packages/retroplug/cli/sessions/pack.ts`, `packages/retroplug/test/cli/pack-tool.test.ts`,
`test/cli/recorded-help.json` and `recorded-index.json` (re-recorded), `tools/run-cli-ts-tests.sh` section 10.

- [ ] **Step 1: Failing tests**: parsing; bad ids; the e2e case (build tree, `RP_TEMPLATE_DIR` unset) scaffolds into a
  scratch dir: no `__ID` left (`grep -r`), `tools/*.sh` executable, no `sdk.json` and the notice printed, a non-empty
  target refused.
- [ ] **Step 2:** Implement (`tjs.readDir`, `tjs.makeDir`, the backend's `readFile`/`writeFile`, `tjs.chmod`).
  `pnpm test`, `pnpm test:cli-ts`. Commit: `git commit -m "cli: pack new scaffolds a pack from the SDK's template"`.

### Task 12: The downstream job builds the template from the SDK

**Files:** `.github/workflows/build.yml` (`mesen-downstream`: keep the job id and its check name, M8; add steps).

- [ ] **Step 1:** After the Mesen steps: `"$RUNNER_TEMP/retroplug-sdk/bin/retroplug-cli" pack new example
  "$RUNNER_TEMP/example"`, check `example/sdk.json` names this run's commit, then `"$RUNNER_TEMP/example/tools/ci.sh"
  "$RUNNER_TEMP/retroplug-sdk" "$RUNNER_TEMP/example-build"`. Prove locally with the SDK archive as the job would;
  record in `.superpowers/part3c/task12-downstream.txt`. Commit: `git commit -m "ci: the downstream job scaffolds,
  builds and tests the pack template from the SDK"`.

### Task 13: The hosts accept other teams' packs

**Files:** create `packaging/macos/host.entitlements`; `.github/workflows/release.yml` (`sign` with entitlements on the
`RetroPlug.app` bundle call and on `retroplug-cli`; after signing, `codesign -d --entitlements :- ` on each, failing if
the key is absent); `build.yml` macOS job (`plutil -lint`).

- [ ] **Step 1:** Write; `actionlint` if available, else a read-through against `release.yml:379-406`. Commit:
  `git commit -m "release: the standalone and the CLI load packs other teams signed"`.

### Task 14: Docs, and Gate A

- [ ] **Step 1: Docs.** spec/02 (the manifest's `inserts`, API level 4 and the unknown-members rule), spec/03 or
  wherever roles and protocol nodes are specified (inserts: placement rule, chaining, params, DirectGraph places none,
  a live-installed pack's role reaches running systems at the next load), spec/06 (`retroplug.requires`, the
  `.pnpmfile.cjs` hook, the SDK's `types/`, `templates/pack`, the `tplcheck` instance, the downstream job), spec/09
  (`pack new`), AGENTS.md (one line: a pack names its contracts in `retroplug.requires`), spec/07 (what this milestone
  closed is deleted by its own commits; add: the entitlement proven at the first release, inserts per stream for
  splits, the halves tool not yet one bundled `.mjs` (M11), signing awaiting the secrets if they are still absent), the
  part 3 design's section 5 (inserts) and Status.
- [ ] **Step 2: Verify** (`.superpowers/part3c/gate-a-local.txt`): `./build.sh`, `cmake --build build -j$(nproc)`,
  `pnpm test:plugin`, `pnpm test`, `pnpm test:native`, `pnpm test:ui`, `pnpm test:cli-ts`, `pnpm test:native:packs`,
  `pnpm test:ui:packs`, `pnpm test:cli-ts:packs`, `pnpm sdl:smoke`, `pnpm typecheck`, `pnpm check:boundaries`,
  `pnpm check:docs`, `tools/run-sanitizer.sh` thread and address, `retroplug-sdk`, the Mesen repo's `ci.sh` against
  this tree's SDK, and Task 12's template steps.
- [ ] **Step 3:** Commit; push `feature/modularize` (pre-approved) and dispatch `build.yml`; watch it green.

---

# Milestone 3c-2: the Mesen repo (branch `part3c`)

### Task 15: Mesen names its contracts and typechecks against the SDK

**Files:** `package.json` (`@retroplug/*` to `retroplug.requires`/`devRequires`, or beside `workspace:*` under Task 1's
fallback; `zod` stays), `tools/ci.sh` (the generated standalone typecheck), `sdk.json` (Gate A), `README.md`.

- [ ] **Step 1:** In RetroPlug's tree: `pnpm install` (the lockfile change is held, uncommitted in RetroPlug, until
  Task 17), `pnpm typecheck`, `pnpm test`, `pnpm test:native`, `pnpm test:ui`, `pnpm check:boundaries`, a reconfigure.
- [ ] **Step 2:** Standalone `tools/ci.sh` against Gate A's SDK typechecks and passes; negative: a non-contract import
  fails it. Commit: `git commit -m "Name the RetroPlug contracts in retroplug.requires, and typecheck against the SDK's
  declarations"`.

### Task 16: Mesen's macOS pack is signed and notarized

**Files:** create `tools/sign-pack.sh` (the template's); `tools/ci.sh` (build the pack, sign when
`MACOS_SIGN_IDENTITY` is set, test, archive last); `.github/workflows/ci.yml` (job-level `HAS_SIGNING`, the keychain
step `if: env.HAS_SIGNING == 'true' && runner.os == 'macOS'`, the six secrets as env for that leg, the signed
`.rppack` uploaded); `AGENTS.md` (the secrets are the user's; never echoed).

- [ ] **Step 1:** Write; locally the skip path runs (no secrets): `ci.sh` passes and says the module is unsigned.
- [ ] **Step 2:** Push `part3c`, dispatch the Mesen CI: green on four platforms, the macOS leg printing the skip notice
  while the secrets are absent. When the user has added them, re-dispatch: the macOS leg signs, notarytool says
  `Accepted`, `codesign -dv` names the team, and the uploaded `.rppack` holds the signed module. If the secrets are
  still absent at the end of 3c, record that in spec/07 and leave the re-dispatch to the user's morning.
- [ ] **Step 3:** Fast-forward Mesen `main` to `part3c` and push it (pre-approved).

---

# Milestone 3c-3: RetroPlug's pointer

### Task 17: The pointer and Gate C

- [ ] **Step 1:** Bump `packages/mesen` to Mesen `main`, checked with `git diff --submodule=log packages/mesen`
  (exactly Tasks 15 and 16); commit the lockfile change held since Task 15, if any.
- [ ] **Step 2:** Docs: spec/07 drops the closed 3c items; the part 3 design's Status (part 3 built); the loading
  design's road (part 3 built, M11).
- [ ] **Step 3:** Task 14's verify set; commit; push (pre-approved); watch all five jobs green.

---

## What 3c leaves open

- The hosts' library-validation entitlement is proven at the first release.
- Inserts per stream for valid split and per-channel routings.
- The SDK cannot build a script half until part 6.
- The halves tool still ships as three files, not one bundled `.mjs`.
- A downloaded pack's trust is part 4's signed index; signing here covers first-party packs.
