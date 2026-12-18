# Mesen out, part 1: RetroPlug preparation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every RetroPlug suite independent of the Mesen pack while Mesen is still mounted at `packages/mesen`,
so that the removal (part 4) deletes build wiring and nothing else: the shared mock reads node types from the
registries, the console fixture gains the knobs the retargets need, a pure-tier stub console claims `nes` for the N8's
paths, every test that runs Mesen code is retargeted onto SameBoy, the fixture or the stub (or deleted, its Mesen half
handed to the Mesen repo's plan), the no-cart-literals guard keeps Mesen's ids once Mesen is unlinked, and
`RP_TEST_WITHOUT_PACK=mesen` proves the native and UI tiers need no Mesen.

**Architecture:** Design `docs/mesen-out-design.md` sections 4.1, 4.2 and 3.2; inventory
`.superpowers/mesen-extraction/inventory.md`. Each task is one commit and leaves every suite it can reach green with
Mesen still present. The pure tier's registries come from the `dev` product, which links Mesen's TS halves; a test
console that claims `nes` (the stub) would collide with Mesen's own NES descriptor there, so the pure-tier runner gains
a per-file opt-in (`// @rp-test-product desktop`) that bundles a file against the `desktop` product's registries (the
dev list without Mesen), and the last pure-tier task flips every file to it. This plan also retires `nes-bench` and the
Reaper NES/SMS legs (design section 2.5): they do not depend on the submodule going, so they are retired here rather
than in part 4; the params legs that autoloaded a NES ROM are retargeted onto mGB on the Game Boy instead (Task 18).
Removing the submodule, the product lists, `RETROPLUG_DEV_PACKS`, the runners' `MODE.packs`,
`resources/roms`, the CI jobs and the docs is part 4's (`docs/mesen-out-4-remove-plan.md`); the tests that move to the
Mesen repo are part 2's (`docs/mesen-out-2-mesen-plan.md`), and every case this plan deletes is listed for it in
Appendix A.

**Tech Stack:** TypeScript on txiki.js (the pure, native and UI tiers), esbuild, C++20 with Catch2 (the console fixture
pack and the engine-graph tests), CMake, pnpm, bash.

## Review amendments

Made by the plan review, after the user's decisions D1 to D3; each is applied in the task it names.

- **D1, the knob answers are public:** a new Task 0b, the first commit, exports `systemKnobs`, `droppedKnobs` and the
  `SystemKnobs` type from the CLI SDK (TDD: a run-time leg of `pnpm test:cli-ts` and the compile-time
  `cli/sdkSurfaceCheck.ts`). It ends in a stop-and-ask push gate: part 2's knob task needs that commit pushed with a
  green `build.yml`. It is first so the pushed commit carries none of the extraction.
- **D2, the params legs are retargeted, not retired:** Task 18 now keeps `tools/run-reaper-params.ps1`,
  `reaper:win-params` and the shell script's autoload mode, and points them at mGB's own ROM file
  (`packages/mgb/rom/mGB.gb`, title `MGB`, so the `mgb` ROM provider labels the lanes) on the Game Boy;
  `params-vrc7` becomes `params-autoload`. Only `n8-midi-timing`, `sms-sync` and `gg-sync` (and `nes-bench`) leave;
  they are parked, not handed to the Mesen repo: part 4's spec/07 entry "A DAW harness in the SDK" carries them.
- **Appendix A:** the "Retired, not moved" paragraph follows D2; "Found while planning" item 9 is replaced.
- **Cross-plan names checked:** `_stubNes.ts` exports (`STUB_NES`, `STUB_NES_ROLE`, `STUB_NES_CORE`,
  `STUB_NES_NODE_TYPE`, `stubNesRom`), `// @rp-test-product desktop` and `alsoFrom` match part 4's undo (its Task 4);
  every Appendix A row has a home or a stated retirement in part 2's "Appendix A, row by row" table.

---

## Rules for implementers

- Work in `/workspaces/mesen-out` (branch `feature/mesen-out`). Every path below is relative to it.
- Every edit to a tracked file is made with the Edit or Write tool. A file is deleted with `git rm <path>`, which also
  stages the deletion. Never sed, awk, a heredoc or a script against a tracked file (the exceptions are listed below).
- Never use Python. Never write the em dash character. Wrap prose and comments at 120 columns. No "step N" or
  "Task N" in a code comment.
- Stage files by name (`git add <path> ...`), never `git add -A` or `git add .`. Never `git stash`. Never push. Never
  open a PR. Commit messages carry no `Co-Authored-By` trailer and no attribution of any kind.
- Never `rm -rf build`. Never reset, stash, commit or bump `deps/sameboy` (it is dirty after a configure, as expected).
  Never bump a submodule pointer.
- Build a single target with `cmake --build build --target <t> -j$(nproc)`. A change to the UI or the fixture pack's
  halves also needs the bare `cmake --build build -j$(nproc)` before the UI tier.
- A "tests pass" claim needs an actual exit-zero run of the command the step names. When a step says "expected:
  exit 0", paste the summary line into the task's report.
- If a step's expected output does not match and the fix is not obvious from this plan, stop and report: do not
  improvise a design change, do not loosen an assertion to make it pass, do not delete a case this plan keeps.
- The three sanctioned data rewrites, given in full where they are used: the node one-liner that deletes
  `recorded-matrix.json`'s departed keys (Task 11) and the two untracked node scripts under
  `.superpowers/mesen-extraction/scripts/` (Task 14). Everything else is the Edit or Write tool.
- A file this plan bundles against the desktop product carries `// @rp-test-product desktop` as its first line.
- `cart-tests.json` and `skip-baseline.json` entries follow their files: a deleted file's entries go in the same
  commit.

## The gates

Each task names the gate its commit must pass. Run the commands in order, from the repository root; each must exit 0.

- **Gate P (a diff only under `packages/retroplug/test/`, `packages/retroplug/testing/`, `packages/n8/ts/test/` or
  `packages/retroplug/scripts/run-tests.mjs`):** those files are bundled by the pure-tier runner alone (the native and
  UI files import only `gbRom`, `gbRomBattery`, `lsdjRom` and `garbage` from `test/systems/fixtures.ts`, which no task
  changes).
  ```sh
  pnpm typecheck
  pnpm test
  ```
- **Gate G (Gate P, and a golden the engine-graph binary reads, or its C++):**
  ```sh
  pnpm typecheck
  pnpm test
  pnpm test:plugin engine-graph
  ```
- **Gate F (the design's per-commit gate, design section 5):**
  ```sh
  pnpm typecheck
  pnpm test
  pnpm test:native
  pnpm test:ui
  pnpm test:plugin
  pnpm test:native:packs
  pnpm test:cli-ts
  ```
  Gate F+ is Gate F and then `pnpm test:ui:packs` and `pnpm test:cli-ts:packs`.

Expected on success: `pnpm test`, `pnpm test:native` and `pnpm test:ui` end with `# <n> test file(s) passed` (and a
skip summary that the skip baseline accepts); `pnpm test:plugin` ends with every binary passing; `pnpm test:cli-ts`
ends with its pass count and no `not ok`. Any `FAILED` line is a failure.

## File structure

Created:

| Path | Responsibility |
|---|---|
| `tools/fixtures/ts-harness-sdk/tests/knobs.test.ts` | Task 0b: the SDK's `systemKnobs` and `droppedKnobs` answer on the real CLI |
| `packages/retroplug/test/_stubNes.ts` | The pure tier's stand-in console claiming `nes`: descriptor, system role, ROM builder, committed at import |
| `packages/retroplug/test/consoles/stub-nes.test.ts` | Holds the stub: it classifies, places, and wakes the N8's real cart |
| `packages/native/test/packs/console-fixture/ts/ui.ts` | The fixture console's UI half: the System submenu's SD Card rows |
| `packages/retroplug/test/packages/fixtures/tree/packages/alpha/pack.json` | A generator fixture package named by its pack.json (provenance's name half) |
| `packages/native/test/packages/read/ConsoleN8Declared.json`, `ConsoleN8WireDeclared.json`, `packages/native/test/packages/refused-native/ConsoleN8Undeclared.json` | The boundary fixtures' "console-shaped package", renamed from `MesenN8*` |
| `.superpowers/mesen-extraction/scripts/retarget-build-graph.mjs`, `compare-goldens.mjs` | Untracked helpers: rewrite `build-graph.json`'s NES models; compare a re-recorded golden with HEAD's |
| `.superpowers/mesen-extraction/guard-ids.txt` | Untracked: the no-cart-literals guard's id line, recorded before the freeze |

Modified (by task):

| Task | Paths |
|---|---|
| 0b | `tools/run-cli-ts-tests.sh`, `packages/retroplug/cli/{sdk.ts,sdk-types.d.ts,sdkSurfaceCheck.ts}` |
| 1 | `packages/retroplug/testing/mockBackend.ts` |
| 2 | `packages/native/test/packs/console-fixture/{ts/app.ts,ts/consoles.ts,package.json,ConsoleFixture.cpp,FixtureCart.hpp,FixtureCart.cpp,README.md,test/ConsoleFixture.test.cpp}`, `packages/native/test/packs/ConsoleFixturePack.test.cpp`, `packages/native/test/engine-graph/SystemNode.test.cpp`, `tools/check-contract-types.mjs`, `packages/retroplug/test/systems/fixtures.ts`, `packages/retroplug/test/_trackfix.ts` |
| 3 | `packages/retroplug/test/source-literals/no-cart-literals.test.ts` |
| 4 | `packages/retroplug/scripts/run-tests.mjs`, `tools/product-generated.js` |
| 5 | `packages/retroplug/test/_coreRoles.ts`, `test/packages/define-package.test.ts`, `test/system-settings/{construct-settings,registry,serialize,store}.test.ts` |
| 6 | `test/systems/{battery,kind,role-derive,store-mutate,store-resources}.test.ts` |
| 7 | `test/systems/store-graph.test.ts` |
| 8 | `test/consoles/{registry.test.ts,cases.ts,recorded.ts}`, `test/paths/{rom-format,siblings}.test.ts` |
| 9 | `test/render/{render-classify,ui-seam}.test.ts`, `test/capability/{capability,storage}.test.ts`, `test/meta.test.ts`, `test/graph/extension.test.ts` |
| 10 | `test/menu/{launchpad,lsdj-assets,trackfix,leaves,ui-host-staging}.test.ts` |
| 11 | `test/menu/{recorded-trees.test.ts,recorded-cases.ts,recorded-matrix.json}` |
| 12 | `test/menu/{n8-sd-ops,headless-model}.test.ts`, `test/services.test.ts` |
| 13 | `test/graph/{build-graph,build-graph-inserts,engine-graph}.test.ts` |
| 14 | `test/graph/{build-graph-goldens.test.ts,golden/build-graph.json}`, `packages/native/test/engine-graph/BuildGraphGoldens.test.cpp` (comments) |
| 15 | `test/graph/{build-graph-role-goldens.test.ts,golden/build-graph-roles.json}`, `packages/native/test/engine-graph/{ProtocolNodes,BuildGraphGoldens}.test.cpp` |
| 16 | `test/project/{migrate-core,migrate-role-rename,migrate-string-enums,migrate-v3-frozen,provenance}.test.ts`, `test/packages/fixtures/expected/packages.ts`, `packages/retroplug/src/projectConfig.ts` (comment) |
| 17 | `test/script/{build-pack-halves,shared-modules}.test.ts`, `test/controller/sync-latency.test.ts`, `tools/fixtures/ts-harness-console/tests/menu-model.test.ts`, `tools/run-cli-ts-tests.sh`, `tools/fixtures/approach-c-pack/{README.md,tools/ci.sh}` |
| 18 | `package.json`, `tools/run-reaper-suite.sh`, `tools/run-reaper-suite.ps1`, `tools/run-reaper-params.sh`, `tools/run-reaper-params.ps1`, `tools/bliptoaster-pack.sh` (comment), `packages/retroplug/scripts/{skip-baseline.json,cart-tests.json,lib/nativeBundle.mjs}` |
| 19 | `packages/retroplug/test-ui/files.test.ts`, `packages/retroplug/scripts/{run-ui-tests.mjs,cart-tests.json}` |
| 20 | `packages/native/cmake/tests.cmake`, `packages/native/test/packages/refused-native/N8WireUndeclared.json` |
| 21 | `packages/retroplug/scripts/run-tests.mjs`, every file carrying `// @rp-test-product desktop`, `test/systems/fixtures.ts`, `packages/retroplug/testing/mockBackend.ts` |

Deleted:

| Task | Paths |
|---|---|
| 17 | `tools/fixtures/ts-harness-console/tests/console.test.ts` |
| 18 | `packages/retroplug/test-native/{nes-bench.test.ts,author-nes-rplg.ts,author-sms-rplg.ts,smsSyncSong.ts}`, `tools/{author-nes-rplg.js,author-sms-rplg.js,smsggdj-pack.sh,reaper-nes-timing-author.lua,reaper-sms-author.lua}` |
| 20 | `packages/native/test/packages/read/{MesenN8Declared,MesenN8WireDeclared}.json`, `packages/native/test/packages/refused-native/MesenN8Undeclared.json` |

Left for part 4 (each needs the submodule or the product list to change first, so it cannot land here green):
`packages/native/test/packs/BoundaryRules.test.cpp`'s `!= "mesen"` exclusion (deleting it now scans Mesen's sources);
`Packages.test.cpp`'s header and `product-registrations.json`'s nine `rp.mesen.*` lines (they follow `products.dev`);
the runners' `MODE.packs`, `MESEN_*` and staged checks, `__MESEN_PACK__`, `__REPO_RESOURCES_DIR__` and
`resources/roms/`; `tools/run-cli-ts-tests.sh`'s pack-mode `mesen` archive; `tools/check-contract-types.mjs`'s Mesen
entries; `tools/sync-cli-to-bliptoaster.sh`; and every comment-only mention.

## Task 0: Prepare the worktree (no commit)

The worktree was made without its submodules and has never been built.

- [ ] **Step 1: Initialise the submodules.**
  ```sh
  cd /workspaces/mesen-out && git submodule update --init --recursive
  ```
  Expected: exit 0, and `git submodule status` lists every submodule with no leading `-`. If git reports a linked
  worktree FATAL, stop and report it; do not repair git by hand.
- [ ] **Step 2: Install the JS dependencies, the nested one included (AGENTS.md, "Clone `--recursive`").**
  ```sh
  pnpm install && (cd deps/dpf.js/deps/lv_binding_js && pnpm install)
  ```
- [ ] **Step 3: Configure and build everything, then the pack and test targets the gates use.**
  ```sh
  ./build.sh
  cmake --build build -j$(nproc)
  ```
  Expected: exit 0. `deps/sameboy` now shows as modified in `git status`: that is expected, leave it.
- [ ] **Step 4: Prove the starting point green.** Run Gate F+ (all nine commands). Expected: all exit 0. Record the
  pure tier's file count line (`# <n> test file(s) passed`) in the task report; later tasks compare against it.
- [ ] **Step 5: Record the no-cart-literals guard's ids before anything moves.**
  ```sh
  mkdir -p .superpowers/mesen-extraction/scripts
  pnpm test source-literals/no-cart-literals 2>&1 | grep "# the registry's ids" > .superpowers/mesen-extraction/guard-ids.txt
  wc -l .superpowers/mesen-extraction/guard-ids.txt
  ```
  Expected: `1`. The line names `gb, gba, gg, nes, sms` among the platform ids and `mesen` among the cores.

## Task 0b: The CLI SDK exports the shell's knob answers

**Files:**
- Create: `tools/fixtures/ts-harness-sdk/tests/knobs.test.ts`
- Modify: `tools/run-cli-ts-tests.sh` (a leg after 5c2), `packages/retroplug/cli/sdk.ts`,
  `packages/retroplug/cli/sdk-types.d.ts`, `packages/retroplug/cli/sdkSurfaceCheck.ts`

The Mesen repo records what the shell does with each field and value of its node types' configs (part 2's knob table,
598 rows that leave RetroPlug's `test/consoles/recorded.ts` in Task 8). The answers are `systemKnobs` and `droppedKnobs`
(`packages/retroplug/src/graph/buildGraph.ts`), which the SDK does not export. This commit exports them, additively (no
`RP_API_LEVEL` bump: nothing a pack builds against changes). It is the first commit of the branch so it can be pushed
on its own: part 2 pins its `sdk.json` to it. RetroPlug holds an SDK export two ways, and this task uses both: the
compile-time `cli/sdkSurfaceCheck.ts` (in `pnpm typecheck`) holds the declaration to the implementation, and a
`tools/fixtures/ts-harness-sdk` file run by `tools/run-cli-ts-tests.sh` (`pnpm test:cli-ts`) calls each export on the
real CLI.

- [ ] **Step 1: The failing run-time test.** Create `tools/fixtures/ts-harness-sdk/tests/knobs.test.ts`:
  ```ts
  // The shell's knob answers, public so a console pack's repo can record them for its own node types: systemKnobs splits
  // a core config into the live settings, the construct-time fields and the params a system node carries, and
  // droppedKnobs names the fields the node would refuse as written. Called on the Game Boy's node type, whose descriptor
  // (packages/sameboy/ts/consoles.ts) has live settings and no construct-time field or param of its own.
  import { test, expect, systemKnobs, droppedKnobs, type SystemKnobs } from "retroplug-cli";

  test("systemKnobs splits a Game Boy's core config as its descriptor declares it", () => {
    const knobs: SystemKnobs = systemKnobs({
      type: "rp.sameboy.gb",
      coreConfig: { model: "cgbE", fastBoot: true, lightTemperature: 0.5, nope: 1 },
      gainDb: -6,
    });
    expect(knobs).toEqual({
      settings: { model: "cgbE", fastBoot: true, lightTemperature: 0.5 },
      construct: {},
      params: { gain: -6 },
    });
  });

  test("a value the node would refuse is left out, and droppedKnobs names it with its value", () => {
    const config = { model: "nope", fastBoot: "yes", lightTemperature: 2, nope: 1 };
    expect(systemKnobs({ type: "rp.sameboy.gb", coreConfig: config }).settings).toEqual({});
    expect(droppedKnobs("rp.sameboy.gb", config)).toEqual([
      ["model", "nope"],
      ["fastBoot", "yes"],
      ["lightTemperature", 2],
    ]);
  });
  ```
  (`nope` is no field of the node, so it is neither carried nor dropped: `droppedKnobs` names only a field the node
  declares.)
- [ ] **Step 2: Its leg.** In `tools/run-cli-ts-tests.sh`, after the 5c2 leg (the block ending
  `contains "the rules case ran and passed" "$out" "# 1 passed, 0 skipped, 0 failed"`) and its blank line, add:
  ```bash
  # 5c3. The shell's knob answers the SDK exports (systemKnobs, droppedKnobs), a leg of its own for the same reason as
  #      5c.
  KNFIX="$TMP/knobs"
  mkdir -p "$KNFIX/tests"
  cp "$FIX/ts-harness-sdk/tests/knobs.test.ts" "$KNFIX/tests/"
  out="$TMP/knobs.log"
  "$CLI" test "$KNFIX/tests" >"$out" 2>&1
  check "the SDK's knob answers answer" 0 $?
  contains "the knob cases ran and passed" "$out" "# 2 passed, 0 skipped, 0 failed"
  ```
- [ ] **Step 3: Watch it fail.**
  ```sh
  bash -n tools/run-cli-ts-tests.sh && pnpm test:cli-ts
  ```
  Expected: exit 1, with `FAIL - the SDK's knob answers answer (expected exit 0, got 1)` and `FAIL - the knob cases
  ran and passed` (the file imports two names the SDK does not export). Any other `FAIL -` line is a red baseline:
  stop and report it.
- [ ] **Step 4: The export.** In `packages/retroplug/cli/sdk.ts`, after the two `loadPackNow` lines
  (`export { loadPackNow } from "../src/packs/loadPackNow";` and its `export type` line), add:
  ```ts
  // The shell's knob answers: what a system node of a type carries of a core config (its live settings, its
  // construct-time fields, its params) and which fields it would refuse as written. A console pack's repo records them
  // for its own node types.
  export { systemKnobs, droppedKnobs } from "../src/graph/buildGraph";
  export type { SystemKnobs } from "../src/graph/buildGraph";
  ```
- [ ] **Step 5: The declaration.** Append to `packages/retroplug/cli/sdk-types.d.ts`, after its last declaration
  (`export declare function memoryReader(bytes: Uint8Array): RomReader;`):
  ```ts
  /** A system node's knobs as the shell builds its document: its live settings, its construct-time fields (each in
   *  full, the node's default where the config holds none it takes) and its params. */
  export interface SystemKnobs {
    settings: Record<string, unknown>;
    construct: Record<string, unknown>;
    params: Record<string, number>;
  }
  /** The knobs the shell hands a system node of `type` for a core config, read from the console descriptors this
   *  session holds (a loaded pack's included): a setting the node would refuse is left out, a construct-time field it
   *  would refuse takes the node's default, and `gainDb` is the `gain` param. */
  export declare function systemKnobs(system: {
    type: string;
    coreConfig?: Readonly<Record<string, unknown>>;
    gainDb?: number;
  }): SystemKnobs;
  /** The fields of `config` the shell does not carry as written for a node of `type`, with their values. */
  export declare function droppedKnobs(type: string, config: Readonly<Record<string, unknown>>): [string, unknown][];
  ```
- [ ] **Step 6: The surface check.** In `packages/retroplug/cli/sdkSurfaceCheck.ts`, after the line
  `export type _memoryReader = Assert<Exact<typeof Sdk.memoryReader, typeof Dts.memoryReader, "memoryReader">>;` add:
  ```ts
  // The shell's knob answers: the data shape exactly, the two functions by signature.
  export type _SystemKnobs = Assert<Exact<Sdk.SystemKnobs, Dts.SystemKnobs, "SystemKnobs">>;
  export type _systemKnobs = Assert<Exact<typeof Sdk.systemKnobs, typeof Dts.systemKnobs, "systemKnobs">>;
  export type _droppedKnobs = Assert<Exact<typeof Sdk.droppedKnobs, typeof Dts.droppedKnobs, "droppedKnobs">>;
  ```
  If `pnpm typecheck` then reports one of these three as "not the same type", change the declaration (Step 5) until
  it spells the implementation's type exactly (`systemKnobs` takes `Pick<GraphSystem, "type" | "coreConfig" |
  "gainDb">`, `SystemNodeType` is `string`); never weaken `Exact` to `Covers`.
- [ ] **Step 7: Run.**
  ```sh
  pnpm typecheck && pnpm test && pnpm test:cli-ts && pnpm test:cli-ts:packs
  ```
  Expected: exit 0 each; `pnpm test` the same file count as Task 0; both CLI runs print `ok   - the SDK's knob
  answers answer` and `ok   - the knob cases ran and passed`, and end `PASS: retroplug-cli TypeScript harness`.
- [ ] **Step 8: Commit.**
  ```sh
  git add tools/fixtures/ts-harness-sdk/tests/knobs.test.ts tools/run-cli-ts-tests.sh packages/retroplug/cli/sdk.ts \
    packages/retroplug/cli/sdk-types.d.ts packages/retroplug/cli/sdkSurfaceCheck.ts
  git commit -m "cli: the SDK exports the shell's knob answers, systemKnobs and droppedKnobs"
  ```
- [ ] **Step 9: STOP: the push gate (the user's).** Report the commit's hash to the user and ask them to push it, on a
  branch of their choosing, and to tell you when its `build.yml` run is green. Suggest `feature/modularize` (a
  cherry-pick there gets a new hash): it is the branch retroplug-packs' `packs-ci` reads by default, and part 2's
  `sdk.json` and part 3's acceptance run both need a green run of this commit. The commit carries no part of the
  extraction, so the design's "nothing pushed before the coverage review" is not at stake. Write the hash the user
  pushed, and its green `build.yml` run id, to `.superpowers/mesen-extraction/sdk-knobs-commit.txt` (one line,
  `<40-hex hash> <run id>`) when they report it; part 2's knob task reads it. Do not wait for the push to go on with
  Task 1: nothing in this plan depends on it.

## Task 1: The mock backend reads its system and cart node types from the registries

**Files:**
- Modify: `packages/retroplug/testing/mockBackend.ts:17-18` (imports), `:148-150`, `:594-595`, `:601`, `:716`, `:744`

Today the mock treats `rp.sameboy.gb` and `rp.mesen.*` as the only system node types (resources are checked, systems
booted) and `rp.n8.nes` as the only cart node. After this task a system node type is any registered console's
(`consoleDescriptors()`), and a cart node type is any registered real cart's (`registeredRealCarts()`), read as each
document arrives, so a console or cart a test commits (the fixture console, the fixture cart, the stub NES) counts.
The `rp.mesen.gba` title arm (`:846`) stays until Task 21, when no GBA can be placed: deleting it now would move the
`gba` instance menu's record before Task 11 deletes that case.

- [ ] **Step 1: Add the import.** After the line `import { rebuildKeyOf } from "../src/graph/buildGraph";` add:
  ```ts
  import { consoleDescriptors, registeredRealCarts } from "../src/consoles";
  ```
- [ ] **Step 2: Replace the system type set.** Replace
  ```ts
  // The node types a document places a system with: the ones whose settings name a rom resource
  // (graph/systemResources.ts), and the only ones the mock checks for one.
  const SYSTEM_NODE_TYPES = new Set(["rp.sameboy.gb", "rp.mesen.nes", "rp.mesen.gba", "rp.mesen.sms"]);
  ```
  with
  ```ts
  // The node types a document places a system with: every registered console's (src/consoles.ts), read as each document
  // arrives, so a console a test commits after the mock is made (the fixture console, a stub) is one too. They are the
  // ones whose settings name a rom resource (graph/systemResources.ts), and the only ones the mock checks for one.
  const isSystemNodeType = (type: string): boolean => consoleDescriptors().some((console) => console.nodeType === type);
  // A physical cart's node type: every registered real cart's whose platform a console declares (rp.n8.nes beside a
  // console claiming `nes`, the fixture cart a test commits).
  const isCartNodeType = (type: string): boolean => registeredRealCarts().some((cart) => cart.cartNode === type);
  ```
- [ ] **Step 3: Use them.** Replace
  ```ts
      // The document's cart nodes, which the capability jobs address by id (one rp.n8.nes at most, its type unique).
      this.cartNodes = new Set([...nodes.values()].filter((n) => n.type === "rp.n8.nes").map((n) => n.id));
  ```
  with
  ```ts
      // The document's cart nodes, which the capability jobs address by id (one at most: a document places one cart).
      this.cartNodes = new Set([...nodes.values()].filter((n) => isCartNodeType(n.type)).map((n) => n.id));
  ```
  and replace `    if (!SYSTEM_NODE_TYPES.has(node.type)) return null;` with
  `    if (!isSystemNodeType(node.type)) return null;`.
- [ ] **Step 4: Reword the two comments that name the N8 node as the only cart.** In the comment line that begins
  `  // The cart a document's rp.n8.nes node stands for, as the card jobs see it`, replace `rp.n8.nes node` with
  `real-cart node` (the rest of the line and the two lines after it stay). Replace
  `  /** The ids of the last document's rp.n8.nes nodes. */` with
  `  /** The ids of the last document's real-cart nodes (isCartNodeType). */`.
- [ ] **Step 5: Check no other reader of the old set remains.**
  ```sh
  grep -n "SYSTEM_NODE_TYPES\|\"rp.n8.nes\"" packages/retroplug/testing/mockBackend.ts
  ```
  Expected: no output.
- [ ] **Step 6: Run Gate P.** Expected: exit 0, and the same file count as Task 0. A fixture-console system placed
  through the store now has its resources checked; every store places them, so no case should move. If one fails with
  a `settings-invalid` or `create-failed` refusal on `rp.consolefix.tone`, stop and report the case.
- [ ] **Step 7: Commit.**
  ```sh
  git add packages/retroplug/testing/mockBackend.ts
  git commit -m "test(mock): system and cart node types come from the console and real-cart registries"
  ```

## Task 2: The console fixture gains a card, an SD Card row and the expansion volume

**Files:**
- Modify: `packages/native/test/packs/console-fixture/ts/app.ts`, `ts/consoles.ts`, `package.json`, `README.md`
- Create: `packages/native/test/packs/console-fixture/ts/ui.ts`
- Modify: `packages/native/test/packs/console-fixture/ConsoleFixture.cpp:512-529` (params),
  `FixtureCart.hpp`, `FixtureCart.cpp`, `test/ConsoleFixture.test.cpp` (a new case after line 1265)
- Modify: `packages/native/test/packs/ConsoleFixturePack.test.cpp:133-145`,
  `packages/native/test/engine-graph/SystemNode.test.cpp:1207-1213`, `tools/check-contract-types.mjs:38-41`
- Modify: `packages/retroplug/test/systems/fixtures.ts` (two ROM builders), `packages/retroplug/test/_trackfix.ts`
  (`commitConsolefixUi`)

What the retargets need from the fixture, and nothing more:

- `sdRoot` (for `test-ui/files.test.ts` and the menu's SD Card case): the core already reports the folder its
  construct-time `sdRoot` setting names as its storage, labelled "Fixture Card" (`ConsoleFixture.hpp:213-217`,
  `ConsoleFixture.cpp:493-563`), but the TS half never sends one. The `consolefix` role keeps `sdRoot` when a config
  sets it, `TONE` declares it construct-time with fallback `undefined` (a configless node carries none:
  `canonicalJson` and the harness's `toEqual` drop an undefined member, so no document of a configless fixture system
  moves), and a new UI half offers the "SD Card: ..." row.
- `expansionVolume` (for the cart cases of `build-graph.test.ts` and `store-graph.test.ts`): buildGraph gives a
  driven cart its system's `expansionVolume` config param (`src/graph/buildGraph.ts:616-621`). The `consolefix` role
  keeps it when a config sets it (whole percent, 0..200), `TONE.configParams` lists it, `rp.consolefix.tone` declares
  the param (the fixture has no expansion chip, so the core never reads it), and `rp.consolefix.cart` declares it and
  logs its latest value, as `rp.n8.nes` sends its latest to the link.

Both are kept only when a config sets them, so no existing config, document or golden moves in this task.

- [ ] **Step 1: The role keeps both knobs.** In `ts/app.ts`, replace the header's role line
  ```ts
  //   consolefix       the system role, whose kind is the core (as Mesen's is): transpose, layout and level, and
  //                    `driveRealCart` when a config sets it (the platform's opt-out, which a test's real cart reads)
  ```
  with
  ```ts
  //   consolefix       the system role, whose kind is the core: transpose, layout and level, and, each only when a
  //                    config sets it, `driveRealCart` (the platform's opt-out, which a test's real cart reads),
  //                    `sdRoot` (the folder the core reports as its card) and `expansionVolume` (the param a driven
  //                    cart takes from its system)
  ```
  and replace
  ```ts
          // The platform's realCartOptOut: kept when a boolean, and absent otherwise, so no existing config moves.
          ...(typeof o.driveRealCart === "boolean" ? { driveRealCart: o.driveRealCart } : {}),
  ```
  with
  ```ts
          // The platform's realCartOptOut, the card's folder and the cart's expansion volume: each kept when a config
          // sets it, and absent otherwise, so no existing config moves.
          ...(typeof o.driveRealCart === "boolean" ? { driveRealCart: o.driveRealCart } : {}),
          ...(typeof o.sdRoot === "string" ? { sdRoot: o.sdRoot } : {}),
          ...(typeof o.expansionVolume === "number" && Number.isFinite(o.expansionVolume)
            ? { expansionVolume: clamp(o.expansionVolume, 0, 200, 100) }
            : {}),
  ```
- [ ] **Step 2: The descriptor declares them.** In `ts/consoles.ts`, replace the header's last sentence
  ```ts
  // 16-byte .rpfix. It declares a construct-time field (layout, which moves the node's build), a live one (transpose), a
  // param its role config carries (level) and the streams its tap modes report, so the tests that need those
  // have them without an outside pack.
  ```
  with
  ```ts
  // 16-byte .rpfix. It declares two construct-time fields (layout, which moves the node's build, and sdRoot, the card's
  // folder), a live one (transpose), two params its role config carries (level, and expansionVolume, which a driven
  // cart takes from its system) and the streams its tap modes report, so the tests that need those have them without
  // an outside pack.
  ```
  and replace
  ```ts
    constructFields: { layout: { takes: label(LAYOUT_VALUES), fallback: "mix" } },
    configParams: ["level"],
  ```
  with
  ```ts
    // sdRoot's fallback is undefined: a config naming no card leaves the node's settings without one, so no configless
    // fixture system's document carries the field.
    constructFields: {
      layout: { takes: label(LAYOUT_VALUES), fallback: "mix" },
      sdRoot: { takes: (v) => typeof v === "string", fallback: undefined },
    },
    configParams: ["level", "expansionVolume"],
  ```
- [ ] **Step 3: Write the UI half.** Create `packages/native/test/packs/console-fixture/ts/ui.ts`:
  ```ts
  // The fixture console's UI half: the System submenu's card rows, so the shell's Files view (ui/views/files) and the
  // menu's card rows have a vehicle with no outside pack. The core reports the folder its `sdRoot` names as its storage
  // (ConsoleFixture.hpp storageRootInto, labelled "Fixture Card"); `sdRoot` is construct-time, so a pick rebuilds the
  // system (setRoleConfig does), carrying the battery. A builder rather than a row, since a row cycles fixed values and
  // this one is a folder picked through the host's dialog.
  import type { SystemInfo } from "@retroplug/core/host";
  import { shortenMiddle } from "@retroplug/core/path";
  import { findRole } from "@retroplug/core/systemRoles";
  import { defineUi, type MenuBuilder, type UiHost } from "@retroplug/ui/contribution";
  import { action, browseThen, type MenuItem } from "@retroplug/ui/menu";

  /** The longest row label before the folder's middle is elided. */
  const SD_LABEL_MAX = 38;

  /** The folder the core's card maps to, as the consolefix role holds it ("" or absent: no card). */
  export function sdRootOf(sys: SystemInfo): string {
    const root = findRole(sys.roles, "consolefix")?.config.sdRoot;
    return typeof root === "string" ? root : "";
  }

  /** The card rows: the folder, picked with the host's folder dialog, and while one is set, a row that takes it away. */
  export function sdCardRows(host: UiHost, sys: SystemInfo): MenuItem[] {
    const root = sdRootOf(sys);
    const prefix = "SD Card: ";
    const shown = root ? shortenMiddle(root, SD_LABEL_MAX - prefix.length) : "None";
    const pick: MenuItem = {
      ...action("sys-consolefix-sdroot", `${prefix}${shown}`, () =>
        browseThen(host, { title: "SD Card Folder", patterns: [], directory: true, startDir: root }, (path) =>
          host.systems.setRoleConfig(sys.id, "consolefix", { sdRoot: path }),
        ),
      ),
      keepOpen: true,
    };
    if (!root) return [pick];
    const clear = action("sys-consolefix-sdroot-clear", "No SD Card", () =>
      host.systems.setRoleConfig(sys.id, "consolefix", { sdRoot: "" }),
    );
    return [pick, { ...clear, keepOpen: true }];
  }

  export const SD_CARD_MENU: MenuBuilder = {
    placement: "system.settings",
    build: (host, sys) =>
      sys !== null && sys.platform === "fixture" && findRole(sys.roles, "consolefix") ? sdCardRows(host, sys) : [],
  };

  export default defineUi({ menus: [SD_CARD_MENU] });
  ```
  In `package.json`, after `"app": "ts/app.ts",` add `"ui": "ts/ui.ts",`.
- [ ] **Step 4: The pure tier can commit it.** In `packages/retroplug/test/_trackfix.ts`, after
  `import consolefixApp from "../../native/test/packs/console-fixture/ts/app";` add
  `import consolefixUi from "../../native/test/packs/console-fixture/ts/ui";`, and after the `commitTrackfixUi`
  function add:
  ```ts
  /** Commit the fixture console's ui half (its SD Card rows), as the UI's loader does: a menu test that reads them calls
   *  it after importing this module. Not committed by default, so no recorded menu of a fixture system moves. */
  export function commitConsolefixUi(): void {
    commitContributions([{ registry: uiRegistry, pkg: "consolefix", items: [consolefixUi] }]);
  }
  ```
- [ ] **Step 5: The contract typecheck covers the new half.** In `tools/check-contract-types.mjs`, after
  `` `${PACKS}/console-fixture/ts/protocol.ts`, `` add `` `${PACKS}/console-fixture/ts/ui.ts`, ``, and in the header
  comment change `console-fixture/ts/{app,consoles,protocol}.ts` to `console-fixture/ts/{app,consoles,protocol,ui}.ts`.
- [ ] **Step 6: The tone node declares the param.** In `ConsoleFixture.cpp`, replace
  ```cpp
  using LevelParam = rp::int_param<"Level", rp::range{0, 200, 100}, "%">;
  ```
  with
  ```cpp
  using LevelParam = rp::int_param<"Level", rp::range{0, 200, 100}, "%">;
  // The expansion volume a driven cart takes from its system (buildGraph gives the cart node the system's own knob), in
  // n8wire/ExpansionVolume.hpp's range, restated since the fixture links no n8 package. The fixture has no expansion
  // chip, so the core never reads it: the node declares it so a document carrying the knob plans, and the cart's twin
  // (FixtureCart.cpp) is what a test reads.
  using ExpansionVolumeParam = rp::int_param<"Expansion volume", rp::range{0, 200, 100}, "%">;
  ```
  and replace
  ```cpp
      struct {
          GainParam  gain;
          LevelParam level;
      } params;
  ```
  with
  ```cpp
      struct {
          GainParam            gain;
          LevelParam           level;
          ExpansionVolumeParam expansionVolume;
      } params;
  ```
- [ ] **Step 7: The cart declares it and logs it.** In `FixtureCart.hpp`, add `#include <limits>` after
  `#include <cstdint>`, and replace the `FixtureCartLog` struct with:
  ```cpp
  // What the cart node received, as the fixture system files the same input: a `midi` message of up to
  // MidiEvent::kDataSize bytes under `midi`, a longer one and every `bytes` message under `bytes`; and the latest
  // `expansionVolume` its param carried, as rp.n8.nes sends its latest to the link (NaN while none has reached it).
  struct FixtureCartLog {
      std::vector<std::uint8_t> midi;
      std::vector<std::uint8_t> bytes;
      std::uint64_t midiOver = 0;   // the bytes past the cap
      std::uint64_t bytesOver = 0;
      double expansionVolume = std::numeric_limits<double>::quiet_NaN();
  };
  ```
  In `FixtureCart.cpp`, add `#include <limits>` after `#include <mutex>`; in `struct SharedLog` add the member
  `double expansionVolume = std::numeric_limits<double>::quiet_NaN();` after `ByteLog bytes;`; replace
  `    return {log.midi.bytes(), log.bytes.bytes(), log.midi.over(), log.bytes.over()};` with
  `    return {log.midi.bytes(), log.bytes.bytes(), log.midi.over(), log.bytes.over(), log.expansionVolume};`; in
  `clearFixtureCartLog()` add `    log.expansionVolume = std::numeric_limits<double>::quiet_NaN();` after
  `    log.bytes.clear();`. In `struct FixtureCart`, after the `inputs` member add:
  ```cpp
      // The expansion volume a driven cart takes from its system, in rp.n8.nes's range (n8wire/ExpansionVolume.hpp's).
      struct {
          rp::int_param<"Expansion volume", rp::range{0, 200, 100}, "%"> expansionVolume;
      } params;
  ```
  and at the end of `process`, after the `bytes` loop and inside the lock, add:
  ```cpp
          // The param's latest value, as rp.n8.nes takes it for the link: NaN reaches a param only over a wire, and
          // moves nothing.
          const double volume = params.expansionVolume.latest();
          if (volume == volume) log.expansionVolume = volume;
  ```
  Update the file's header comment's first sentence to say the node also takes the `expansionVolume` param and logs
  its latest value.
- [ ] **Step 8: Write the failing Catch2 case.** In `test/ConsoleFixture.test.cpp`, after the case
  `"rp.consolefix.cart logs exactly what the system beside it accepted, long MIDI under bytes"` add:
  ```cpp
  TEST_CASE("rp.consolefix.cart takes the expansion volume a driven cart is given, and logs its latest value",
            "[consolefix][cart]") {
      rp::testing::NodeRig rig{kRate, 512, {rp_consolefix_package()}, toneRom};
      clearFixtureCartLog();
      CHECK(std::isnan(fixtureCartLog().expansionVolume));
      // The cart beside a tone system and a feed, as the case above places it, with the param buildGraph gives a driven
      // cart from its system's knob.
      const auto result = rig.set(
          R"({"nodes":[{"id":"feed","type":"rp.test.feed"},{"id":"sys","type":"rp.consolefix.tone","settings":{)" +
          rig.boot("rp.consolefix.tone", 1) +
          R"(}},{"id":"cart","type":"rp.consolefix.cart","params":{"expansionVolume":40}},)"
          R"({"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],"wires":[)"
          R"({"from":"sys.mix","to":"out.out.1-2"},)"
          R"({"from":"feed.midi","to":"sys.midi"},{"from":"feed.midi","to":"cart.midi"}]})");
      std::string why;
      for (const auto& e : result.errors) why += e.nodeId + "." + e.port + " " + e.code + ": " + e.message + "; ";
      INFO(why);
      REQUIRE(result.ok);
      std::array<std::vector<float>, 2> lanes{std::vector<float>(512), std::vector<float>(512)};
      std::array<float*, 2> ptrs{lanes[0].data(), lanes[1].data()};
      rp_transport transport{kRate, 120.0, 0.0, 0};
      rig.host->processBlock(512, transport, ptrs.data(), 2);
      CHECK(fixtureCartLog().expansionVolume == 40.0);
      REQUIRE(rig.host->setParam("cart", "expansionVolume", 75.0));
      rig.host->processBlock(512, transport, ptrs.data(), 2);
      CHECK(fixtureCartLog().expansionVolume == 75.0);
      clearFixtureCartLog();
      CHECK(std::isnan(fixtureCartLog().expansionVolume));
  }
  ```
  Steps 6 and 7 are already in the tree, so build and run it now:
  ```sh
  cmake --build build --target retroplug-consolefix-test -j$(nproc) && build/bin/retroplug-consolefix-test "[cart]"
  ```
  Expected: `All tests passed`. (To see it fail first, run the same with Step 7's `process` lines commented out:
  the first `CHECK(... == 40.0)` fails on NaN. Restore them before going on.)
- [ ] **Step 9: The two C++ checks that enumerate the fixture.** In
  `packages/native/test/engine-graph/SystemNode.test.cpp`, replace
  ```cpp
  TEST_CASE("every system node takes its gain as a param, and the fixture console its level",
            "[engine-graph][system-node][params]") {
      NodeRig rig(kRate);
      CHECK(declaredParams(rig, "rp.sameboy.gb") == std::vector<std::string>{"gain float -90..12 0 dB"});
      CHECK(declaredParams(rig, "rp.consolefix.tone") ==
            std::vector<std::string>{"gain float -90..12 0 dB", "level int 0..200 100 %"});
  }
  ```
  with
  ```cpp
  TEST_CASE("every system node takes its gain as a param, and the fixture console its level and expansion volume",
            "[engine-graph][system-node][params]") {
      NodeRig rig(kRate);
      CHECK(declaredParams(rig, "rp.sameboy.gb") == std::vector<std::string>{"gain float -90..12 0 dB"});
      CHECK(declaredParams(rig, "rp.consolefix.tone") ==
            std::vector<std::string>{"gain float -90..12 0 dB", "level int 0..200 100 %",
                                     "expansionVolume int 0..200 100 %"});
  }
  ```
  In `packages/native/test/packs/ConsoleFixturePack.test.cpp`, replace
  ```cpp
      // The halves member is a flat object, so its text is exactly the four members the pack carries (no ui half).
      const std::string member = json.substr(halves, end - halves);
      for (const char* entry : {"\"native\": \"rp-consolefix\"", "\"app\": \"js/app.js\"",
                                "\"consoles\": \"js/consoles.js\"", "\"protocol\": \"js/protocol.js\""}) {
          INFO(entry);
          CHECK(member.find(entry) != std::string::npos);
      }
      CHECK(member.find("\"ui\"") == std::string::npos);
      CHECK(std::count(member.begin(), member.end(), ':') == 5);  // "halves": and the four members
      for (const char* js : {"js/app.js", "js/consoles.js", "js/protocol.js"}) {
  ```
  with
  ```cpp
      // The halves member is a flat object, so its text is exactly the five members the pack carries (its ui half the
      // System submenu's SD Card rows).
      const std::string member = json.substr(halves, end - halves);
      for (const char* entry : {"\"native\": \"rp-consolefix\"", "\"app\": \"js/app.js\"",
                                "\"consoles\": \"js/consoles.js\"", "\"protocol\": \"js/protocol.js\"",
                                "\"ui\": \"js/ui.js\""}) {
          INFO(entry);
          CHECK(member.find(entry) != std::string::npos);
      }
      CHECK(std::count(member.begin(), member.end(), ':') == 6);  // "halves": and the five members
      for (const char* js : {"js/app.js", "js/consoles.js", "js/protocol.js", "js/ui.js"}) {
  ```
- [ ] **Step 10: The pure tier's fixture ROM builders.** In `packages/retroplug/test/systems/fixtures.ts`, after
  `garbage()` add:
  ```ts
  /** A fixture-console ROM (packages/native/test/packs/console-fixture, README "The ROM"): "RPFX" 0x1A, version 1, the
   *  flags byte (bit 0 battery), 0, and an 8-byte ASCII title padded with spaces. Classifies as `fixture` once the
   *  fixture console is committed (test/_trackfix.ts). */
  function fixtureRom(title: string, flags: number): Uint8Array {
    const b = new Uint8Array(16);
    b.set([0x52, 0x50, 0x46, 0x58, 0x1a, 0x01, flags, 0x00], 0);
    for (let i = 0; i < 8; i++) b[8 + i] = i < title.length ? title.charCodeAt(i) : 0x20;
    return b;
  }

  /** A plain fixture-console ROM: no battery, no tracker flag. */
  export function toneRom(title = "TONE"): Uint8Array {
    return fixtureRom(title, 0x00);
  }

  /** A fixture-console ROM with the battery flag. */
  export function toneRomBattery(): Uint8Array {
    return fixtureRom("TONEBATT", 0x01);
  }
  ```
- [ ] **Step 11: README.** In `packages/native/test/packs/console-fixture/README.md`, change the `ts/` row of the
  pieces table to ``| `ts/` | the `app` (two roles, a ROM provider), `consoles` (one descriptor), `protocol`
  (`rp.consolefix.midi`), `ui` (the System submenu's SD Card rows) |``; in "The real cart", change the first bullet's
  first sentence to "**The node** takes the inputs `rp.n8.nes` takes (`midi` and `bytes`) and its `expansionVolume`
  param, renders nothing, appends what each input carries to `rp::consolefix::fixtureCartLog()` and keeps the param's
  latest value there (`expansionVolume`, NaN until one arrives)."; and after "## The work RAM and the input"'s last
  paragraph add:
  ```md
  ## The card and the expansion volume

  `sdRoot`, a `consolefix` role field kept only when a config sets it and construct-time on the node, is the folder the
  core reports as its storage ("Fixture Card"); the UI half's "SD Card: ..." row picks it and "No SD Card" clears it,
  each rebuilding the system. `expansionVolume`, kept only when a config sets it (whole percent, 0 to 200), is a param of
  both `rp.consolefix.tone` (which ignores it: the fixture has no expansion chip) and `rp.consolefix.cart` (which logs
  it), since buildGraph gives a driven cart its system's own value. A config with neither moves no document.
  ```
- [ ] **Step 12: Build and run Gate F+.** First `cmake --build build -j$(nproc)` (the fixture's halves and the UI).
  Expected: every command exits 0. No golden moves (both new fields are absent from every existing config). The UI
  tier now shows "SD Card: None" in a fixture system's System submenu: no UI or CLI case asserts that submenu's exact
  rows (`packs-rom-pick` walks past it with `navTo`, which steps down at most 24 rows).
- [ ] **Step 13: Commit.**
  ```sh
  git add packages/native/test/packs/console-fixture/ts/app.ts packages/native/test/packs/console-fixture/ts/consoles.ts \
    packages/native/test/packs/console-fixture/ts/ui.ts packages/native/test/packs/console-fixture/package.json \
    packages/native/test/packs/console-fixture/README.md packages/native/test/packs/console-fixture/ConsoleFixture.cpp \
    packages/native/test/packs/console-fixture/FixtureCart.hpp packages/native/test/packs/console-fixture/FixtureCart.cpp \
    packages/native/test/packs/console-fixture/test/ConsoleFixture.test.cpp \
    packages/native/test/packs/ConsoleFixturePack.test.cpp packages/native/test/engine-graph/SystemNode.test.cpp \
    tools/check-contract-types.mjs packages/retroplug/test/systems/fixtures.ts packages/retroplug/test/_trackfix.ts
  git commit -m "test(consolefix): an SD card row, sdRoot and the expansion volume on the tone and the cart"
  ```

## Task 3: Freeze Mesen's ids beside the departed carts

**Files:**
- Modify: `packages/retroplug/test/source-literals/no-cart-literals.test.ts:24-69` (the guarded sets) and a new case

`no-cart-literals` derives what it guards from the registered descriptors, so once no product links Mesen (Task 21
for the pure tier, part 4 for good) `nes`, `.nes`, `gba`, `.gba`, `sms`, `.sms`, `gg`, `.gg`, the core `mesen`, the
node types `rp.mesen.*` and the prefix `rp.mesen.` would stop being guarded, and the fixture expectations at
`:193-201` would fail. They are frozen as a departed console, as `DEPARTED_CARTS` freezes the carts. A new case holds
the freeze to the registry's own ids while a product still links the console, so it is a copy of what left, not a
guess; once none links it, the case has nothing to compare and the freeze alone guards.

- [ ] **Step 1: Add the frozen table.** After the line `const CART_KNOWLEDGE = Object.values(DEPARTED_CARTS).flat();`
  add:
  ```ts

  /** The consoles whose pack left this tree, with the ids their descriptors register (platform ids, ROM extensions and
   *  node types; the key is the core, its role kind and its package's id), frozen as they stood when they left: the
   *  shell still spells none of them. Mesen's NES, GBA, Master System and Game Gear are a pack of its own repo
   *  (RetroPlug-mesen) since docs/mesen-out-design.md. While a product still links one, the case below holds its
   *  registered ids to these. */
  const DEPARTED_CONSOLES: Record<
    string,
    { readonly platforms: readonly string[]; readonly extensions: readonly string[]; readonly nodeTypes: readonly string[] }
  > = {
    mesen: {
      platforms: ["gba", "gg", "nes", "sms"],
      extensions: [".gba", ".gg", ".nes", ".sms"],
      nodeTypes: ["rp.mesen.gba", "rp.mesen.nes", "rp.mesen.sms"],
    },
  };
  const DEPARTED = Object.values(DEPARTED_CONSOLES);
  ```
- [ ] **Step 2: Merge them into the guarded sets.** Replace
  ```ts
  const PLATFORM_IDS = [
    ...new Set(consoleDescriptors().flatMap((console) => console.platforms.map((platform) => platform.id))),
  ].sort();
  const ROM_EXTENSIONS = [
    ...new Set(consoleDescriptors().flatMap((console) => console.platforms.flatMap((platform) => platform.extensions))),
  ].sort();
  const CORE_IDS = [...new Set(consoleDescriptors().map((console) => console.core))].sort();
  ```
  with
  ```ts
  const PLATFORM_IDS = [
    ...new Set([
      ...consoleDescriptors().flatMap((console) => console.platforms.map((platform) => platform.id)),
      ...DEPARTED.flatMap((console) => console.platforms),
    ]),
  ].sort();
  const ROM_EXTENSIONS = [
    ...new Set([
      ...consoleDescriptors().flatMap((console) => console.platforms.flatMap((platform) => platform.extensions)),
      ...DEPARTED.flatMap((console) => console.extensions),
    ]),
  ].sort();
  const CORE_IDS = [...new Set([...consoleDescriptors().map((console) => console.core), ...Object.keys(DEPARTED_CONSOLES)])].sort();
  ```
  (wrap the last line at 120 columns as the formatter does: break after `new Set([`). Replace
  ```ts
    ...new Set([...consoleDescriptors().map((console) => console.nodeType), ...declaredNodeTypes()]),
  ```
  with
  ```ts
    ...new Set([
      ...consoleDescriptors().map((console) => console.nodeType),
      ...DEPARTED.flatMap((console) => console.nodeTypes),
      ...declaredNodeTypes(),
    ]),
  ```
  and replace
  ```ts
  const NODE_PREFIXES = PACKAGE_IDS.filter((id) => !SHELL_NODE_PACKAGES.includes(id))
    .concat(Object.keys(DEPARTED_CARTS))
    .map((id) => `rp.${id}.`)
    .sort();
  ```
  with
  ```ts
  const NODE_PREFIXES = [
    ...new Set(
      PACKAGE_IDS.filter((id) => !SHELL_NODE_PACKAGES.includes(id))
        .concat(Object.keys(DEPARTED_CARTS), Object.keys(DEPARTED_CONSOLES))
        .map((id) => `rp.${id}.`),
    ),
  ].sort();
  ```
  In the comment above `NODE_PREFIXES`, change "The departed carts' prefixes are guarded through DEPARTED_CARTS." to
  "The departed carts' and consoles' prefixes are guarded through DEPARTED_CARTS and DEPARTED_CONSOLES.".
- [ ] **Step 3: Add the case that holds the freeze.** After the first test (the shell's sources case) add:
  ```ts
  test("a departed console's frozen ids are its descriptors' own while a product still links it", () => {
    // The freeze is what keeps a departed console's ids guarded once no product links it. While one still does, the
    // registry's ids for that core are held to the frozen ones; with none linked there is nothing to compare.
    for (const [core, frozen] of Object.entries(DEPARTED_CONSOLES)) {
      const linked = consoleDescriptors().filter((console) => console.core === core);
      if (linked.length === 0) continue;
      const platforms = linked.flatMap((console) => console.platforms);
      expect([...new Set(platforms.map((platform) => platform.id))].sort()).toEqual([...frozen.platforms]);
      expect([...new Set(platforms.flatMap((platform) => platform.extensions))].sort()).toEqual([...frozen.extensions]);
      expect(linked.map((console) => console.nodeType).sort()).toEqual([...frozen.nodeTypes]);
    }
  });
  ```
- [ ] **Step 4: Run it and compare the guarded ids.**
  ```sh
  pnpm test source-literals/no-cart-literals 2>&1 | grep "# the registry's ids" | diff - .superpowers/mesen-extraction/guard-ids.txt
  ```
  Expected: no diff output (Mesen is still linked here, so the frozen ids add nothing new), and the file passes.
- [ ] **Step 5: Run Gate P.** Expected: exit 0.
- [ ] **Step 6: Commit.**
  ```sh
  git add packages/retroplug/test/source-literals/no-cart-literals.test.ts
  git commit -m "test(source-literals): Mesen's ids frozen as a departed console beside the departed carts"
  ```

## Task 4: The stub `nes` console, and the pure-tier runner's per-file desktop product

**Files:**
- Modify: `packages/retroplug/scripts/run-tests.mjs:19` (imports), `:54` (after `generate();`), `runOne` (`:132-150`)
- Modify: `tools/product-generated.js` (an `alsoFrom` option; the default is unchanged)
- Create: `packages/retroplug/test/_stubNes.ts`, `packages/retroplug/test/consoles/stub-nes.test.ts`

The pure tier bundles every file against the `dev` product's generated registries, which link Mesen's consoles.
Committing a second descriptor claiming `nes` there is refused by the consoles registry ("two console descriptors
declare the platform nes"), so a file that registers the stub is bundled against the `desktop` product's registries
(the dev list without Mesen), through the same resolver the per-product bundles use (`tools/product-generated.js`,
as `test/consoles/product-without-console.test.ts` already does for `packs-host`). The opt-in is the first line
`// @rp-test-product desktop`; a file that imports `_stubNes` without it fails at bundling, naming why. Task 21 makes
desktop every file's product and removes the marker. The resolver redirects only imports made from the shell's
`src/`, `ui/` and `cli/`, and refuses a bundle that still carries a dev-list generated module; sixteen pure-tier files
(`no-cart-literals`, `kinds-live`, `controller/registry`, the `packs/*` index tests, ...) import a generated module
directly from `test/`, so the resolver gains an `alsoFrom` option naming further importer folders, and the runner
names `test/` and `testing/`.

- [ ] **Step 0: The resolver's `alsoFrom`.** In `tools/product-generated.js`, replace
  `function productGenerated({ dir } = {}) {` with `function productGenerated({ dir, alsoFrom = [] } = {}) {`; after
  the line that computes `productTree` add:
  ```js
    // The importers whose generated imports are redirected: the shell's own trees, and any folder a caller adds (the
    // pure-tier runner adds the shell's test/ and testing/, whose files import a generated module directly).
    const importerTrees = [
      ...["src", "ui", "cli"].map((tree) => path.join(SHELL, tree)),
      ...alsoFrom.map((folder) => path.resolve(folder)),
    ];
  ```
  and replace
  `        if (!["src", "ui", "cli"].some((tree) => under(importer, path.join(SHELL, tree)))) return undefined;` with
  `        if (!importerTrees.some((tree) => under(importer, tree))) return undefined;`. In the header, after "and
  neither is an import from anywhere else" add "(but from a folder the caller names in `alsoFrom`)", and add the
  usage line `//   productGenerated({ dir, alsoFrom: ["<more importer folders>"] })`. With no `alsoFrom` the plugin
  behaves exactly as before.

- [ ] **Step 1: The runner reads the marker.** In `run-tests.mjs`, change
  `import { readdirSync, mkdirSync, existsSync, mkdtempSync, rmSync } from "node:fs";` to
  `import { readdirSync, mkdirSync, existsSync, mkdtempSync, rmSync, readFileSync } from "node:fs";` and after it add
  `import { createRequire } from "node:module";`. After the line `generate();` add:
  ```js

  // A file whose source carries the line `// @rp-test-product desktop` is bundled against the desktop product's
  // registries instead (the dev list without the console packs only it links), through the resolver the per-product
  // bundles use. It is how a file commits a test console claiming a platform a dev-only package claims: test/_stubNes.ts
  // claims `nes`, and the consoles registry refuses two descriptors declaring one platform.
  generate({ product: "desktop" });
  const { productGenerated } = createRequire(import.meta.url)("../../../tools/product-generated.js");
  const DESKTOP_TREE = join(REPO, "build/products/desktop/packages/retroplug");
  const PRODUCT_MARKER = /^\/\/ @rp-test-product (\S+)$/m;
  const IMPORTS_STUB_NES = /["'](?:\.\.?\/)+_stubNes["']/;
  ```
- [ ] **Step 2: `runOne` honours it.** In `runOne`, after `mkdirSync(dirname(outFile), { recursive: true });` add:
  ```js
    const source = readFileSync(file, "utf8");
    const product = PRODUCT_MARKER.exec(source)?.[1];
    if (product !== undefined && product !== "desktop") {
      flush(`BUILD FAILED: ${slug}`, `// @rp-test-product names ${product}: the runner bundles against desktop alone`);
      return false;
    }
    if (product === undefined && IMPORTS_STUB_NES.test(source)) {
      flush(
        `BUILD FAILED: ${slug}`,
        "it imports test/_stubNes.ts without the line `// @rp-test-product desktop`: the dev list's own `nes` console " +
          "would refuse the stub's",
      );
      return false;
    }
  ```
  and in the `build({ ... })` options, after `outfile: outFile,` add
  `      ...(product ? { plugins: [productGenerated({ dir: DESKTOP_TREE, alsoFrom: IMPORTERS })] } : {}),`, with
  `const IMPORTERS = [join(PKG, "test"), join(PKG, "testing")];` added beside `DESKTOP_TREE`.
- [ ] **Step 3: Write the stub.** Create `packages/retroplug/test/_stubNes.ts`:
  ```ts
  // A pure-tier test's stand-in for a console pack claiming the `nes` platform (docs/mesen-out-design.md section 4.2).
  // RetroPlug's N8 packages (`n8`, `n8-wire`) key on the platform id alone: N8_REAL_CART names `nes`, the `nes-n8-midi`
  // ROM provider attaches to a `nes` ROM, and the card rows gate on a system that drives a cart. No product registers
  // `nes` once the Mesen pack is a pack of its own repo, so the N8's paths need a console claiming it to be tested here.
  // This is that console and nothing more: an iNES-header detector, a battery rule, the real-cart opt-out, a system role
  // and a node type, rp.stubnes.nes, which buildGraph wires `midi` and `bytes` into as it does any console's. No core
  // runs in this tier, so it has no native half, no product registers it, and no binary plans a document naming it
  // (packages/native/test/engine-graph/BuildGraphGoldens.test.cpp leaves those golden rows out).
  //
  // Importing this module commits it, once per bundle, as a pack's consoles and app halves are committed at load (as
  // test/_trackfix.ts commits the fixture console). A file that imports it starts with the line
  // `// @rp-test-product desktop` and imports it directly: the runner then bundles it against the desktop product's
  // registries, since the dev list's own `nes` console would refuse a second one (scripts/run-tests.mjs).
  import { APP_BUILDERS } from "../src/packs/loadPacks";
  import { commitContributions } from "../src/contributions/registry";
  import { definePackage } from "@retroplug/core/definePackage";
  import type { ConsoleDescriptor } from "@retroplug/core/consoles";
  import type { RoleType } from "@retroplug/core/systemRoles";

  /** The stub's package id, core and system role kind. */
  export const STUB_NES_CORE = "stubnes";
  /** The node type a stub NES system is placed with. */
  export const STUB_NES_NODE_TYPE = "rp.stubnes.nes";

  const INES_MAGIC = [0x4e, 0x45, 0x53, 0x1a]; // "NES" 0x1A

  /** The stub's system role: the two knobs the N8's paths read, each kept only when a config sets it, so a configless
   *  system's role config is {}. `driveRealCart` is the platform's real-cart opt-out; `expansionVolume` (whole percent,
   *  0 to 200) is the param a driven cart takes from its system (buildGraph). */
  export const STUB_NES_ROLE: RoleType = {
    kind: STUB_NES_CORE,
    category: "system",
    schema: {
      parse: (raw: unknown) => {
        const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
        const volume = o.expansionVolume;
        return {
          ...(typeof o.driveRealCart === "boolean" ? { driveRealCart: o.driveRealCart } : {}),
          ...(typeof volume === "number" && Number.isFinite(volume)
            ? { expansionVolume: Math.min(200, Math.max(0, Math.round(volume))) }
            : {}),
        };
      },
    },
  };

  /** The stub console: platform `nes`, found by the iNES magic in the first tier the fixture console's detector reads
   *  (16 bytes, so the registry's tiers stay the ones the fixture and the Game Boy make), its battery flags 6 bit 1. */
  export const STUB_NES: ConsoleDescriptor = {
    id: "stubnes.nes",
    core: STUB_NES_CORE,
    nodeType: STUB_NES_NODE_TYPE,
    platforms: [{ id: "nes", label: "NES", extensions: [".nes"], realCartOptOut: "driveRealCart" }],
    detect: { prefixBytes: 16, rank: 0, run: (b) => (INES_MAGIC.every((v, i) => b[i] === v) ? "nes" : null) },
    hasBattery: (h) => h.length > 6 && (h[6] & 0x02) !== 0,
    configParams: ["expansionVolume"],
  };

  /** A ROM the stub classifies: an iNES header (one 16 KiB PRG bank; flags 6 bit 1 with `battery`) and a zeroed bank. */
  export function stubNesRom({ battery = false }: { battery?: boolean } = {}): Uint8Array {
    const b = new Uint8Array(0x10 + 0x4000);
    b.set(INES_MAGIC, 0);
    b[4] = 1;
    if (battery) b[6] = 0x02;
    return b;
  }

  commitContributions([
    ...APP_BUILDERS.consoles!(STUB_NES_CORE, { consoles: [STUB_NES] }),
    ...APP_BUILDERS.app!(STUB_NES_CORE, definePackage({ roles: [STUB_NES_ROLE] })),
  ]);
  ```
- [ ] **Step 4: Write the stub's own test.** Create `packages/retroplug/test/consoles/stub-nes.test.ts`:
  ```ts
  // @rp-test-product desktop
  // test/_stubNes.ts, the pure tier's console claiming `nes`, wakes what RetroPlug's N8 packages register for that
  // platform, as a NES pack's console does: the real cart (rp.n8.nes) is offered for it, and its descriptor classifies,
  // places and reads the battery of an iNES ROM. The counterpart of product-without-console.test.ts, where nothing
  // claims `nes` and the cart is dormant. Bundled against the desktop product, so no other console claims `nes`.
  import { test, expect } from "@retroplug/testing";
  import { STUB_NES_CORE, STUB_NES_NODE_TYPE, stubNesRom } from "../_stubNes";
  import {
    defaultCoreFor,
    detectPlatform,
    realCartOf,
    registeredCores,
    registeredRealCarts,
    romHasBattery,
    systemNodeTypeFor,
  } from "../../src/consoles";

  test("the bundle is the desktop product's: the stub is the one console besides the Game Boy", () => {
    expect([...registeredCores()]).toEqual(["sameboy", STUB_NES_CORE]);
  });

  test("an iNES ROM classifies as nes, places the stub's node and reads its battery bit", () => {
    expect(detectPlatform(stubNesRom())).toBe("nes");
    expect(systemNodeTypeFor("nes")).toBe(STUB_NES_NODE_TYPE);
    expect(defaultCoreFor("nes")).toBe(STUB_NES_CORE);
    expect(romHasBattery(stubNesRom({ battery: true }), "nes")).toBe(true);
    expect(romHasBattery(stubNesRom(), "nes")).toBe(false);
  });

  test("with a console claiming nes, the N8's real cart is active for it", () => {
    expect(realCartOf("nes")).toEqual({ platform: "nes", cartNode: "rp.n8.nes" });
    expect(registeredRealCarts().some((cart) => cart.platform === "nes")).toBe(true);
  });
  ```
- [ ] **Step 5: Run it, and prove the refusal.**
  ```sh
  pnpm test consoles/stub-nes
  ```
  Expected: `# 1 test file(s) passed`. Then, with the Edit tool, delete the file's first line, run
  `pnpm test consoles/stub-nes` again, and expect `BUILD FAILED: consoles/stub-nes` naming the missing marker; restore
  the line and rerun to green.
- [ ] **Step 6: Run Gate F** (`tools/product-generated.js` also serves the CMake product bundles; its default path is
  unchanged, and the full gate shows it). Expected: exit 0 each, the pure tier one file more than Task 0's count.
- [ ] **Step 7: Commit.**
  ```sh
  git add tools/product-generated.js packages/retroplug/scripts/run-tests.mjs packages/retroplug/test/_stubNes.ts \
    packages/retroplug/test/consoles/stub-nes.test.ts
  git commit -m "test: a stub console claiming nes for the N8's paths, bundled against the desktop product"
  ```

## Task 5: The core roles helper and the system-settings tests move onto the fixture

**Files:**
- Modify: `packages/retroplug/test/_coreRoles.ts` (whole file), `test/packages/define-package.test.ts:16,23,30,39`
- Modify: `test/system-settings/construct-settings.test.ts:11,48-78`, `test/system-settings/registry.test.ts`
  (first line, `:19`, `:47-58`, `:66-67`, `:75-90`, `:98-107`, `:125-145`, `:182-185`),
  `test/system-settings/serialize.test.ts:11,46-63`, `test/system-settings/store.test.ts:14,61-97`

`_coreRoles.ts` gains `CONSOLEFIX_ROLE` and keeps `MESEN_ROLE` for now: `graph/build-graph.test.ts` and
`graph/build-graph-role-goldens.test.ts` parse `mesen` configs through it until Tasks 13 and 15 move them, and Task 15
drops it. `system-settings/registry.test.ts` reads the ROM-provider order on a `nes` ROM, an N8 subject, so it moves
onto the stub and is bundled against the desktop product.

- [ ] **Step 1: `_coreRoles.ts`.** Replace the whole file with:
  ```ts
  // The core-config "system" roles, for the tests that want a registry holding just those: @retroplug/sameboy's, the
  // fixture console's (packages/native/test/packs/console-fixture) and, until graph/build-graph.test.ts and
  // graph/build-graph-role-goldens.test.ts stop parsing its configs, @retroplug/mesen's. Each is its package's own app
  // contribution. A test that is about one role's config, or about the graph that config feeds, registers the roles
  // here rather than the whole app's registry, so a feature role's schema cannot leak into what it asserts. A test whose
  // systems are fixture ROMs also imports ../_trackfix, which commits the console they classify as.
  import type { RoleRegistry } from "@retroplug/core/systemRoles";
  import { SAMEBOY_ROLE } from "@retroplug/sameboy";
  import { MESEN_ROLE } from "@retroplug/mesen";
  import { CONSOLEFIX_ROLE } from "../../native/test/packs/console-fixture/ts/app";

  /** Register SameBoy's, the fixture console's and Mesen's system roles. */
  export function registerCoreRoles(registry: RoleRegistry): void {
    registry.registerRole(SAMEBOY_ROLE);
    registry.registerRole(CONSOLEFIX_ROLE);
    registry.registerRole(MESEN_ROLE);
  }
  ```
- [ ] **Step 2: `define-package.test.ts`.** Replace `import { MESEN_ROLE } from "@retroplug/mesen";` with
  `import { CONSOLEFIX_ROLE } from "../../../native/test/packs/console-fixture/ts/app";`, then replace `MESEN_ROLE`
  with `CONSOLEFIX_ROLE` in `const roles = [SAMEBOY_ROLE, MESEN_ROLE];` (`:23`), `roles: [SAMEBOY_ROLE, MESEN_ROLE],`
  (`:30`) and `role: [SAMEBOY_ROLE, MESEN_ROLE],` (`:39`).
- [ ] **Step 3: `construct-settings.test.ts`.** Replace `import { gbRom, nesRom } from "../systems/fixtures";` with
  ```ts
  import "../_trackfix";
  import { gbRom, toneRom } from "../systems/fixtures";
  ```
  and replace the whole case `"adopt gives the node the saved mesen (NES) role config, its construct-time fields
  included"` (`:48-78`) with:
  ```ts
  test("adopt gives the node the saved consolefix role config, its construct-time fields included", () => {
    const { be, store } = makeStore();
    be.seed("/roms/a.rpfix", toneRom());

    // A saved fixture system whose consolefix role carries a non-default live field (transpose) and a construct-time
    // one (sdRoot). The store finds the role via r.kind === core, and a fixture system's core is "consolefix".
    const roles = [{ kind: "consolefix", config: { transpose: 5, sdRoot: "/sd" } }];
    store.adopt({ romPath: "/roms/a.rpfix", roles });

    const id = store.view()[0].id;
    const boot = be.bootOf(id);
    expect(boot?.type).toBe("rp.consolefix.tone");
    expect(canon(boot?.settings)).toEqual(canon({
      system: id,
      rom: "res:1",
      romName: "a",
      transpose: 5,
      sdRoot: "/sd",
      // Every construct-time field the stored config leaves out is written at the node's default: an absent field and
      // one at its default are different rebuild keys, so a document must never depend on which it held.
      layout: "mix",
    }));
    expect("level" in (boot?.settings ?? {})).toBe(false); // a param rides the node's params, not its settings
  });
  ```
- [ ] **Step 4: `system-settings/registry.test.ts`.** Insert `// @rp-test-product desktop` as the file's first line.
  Replace `import { gbRom, gbaRom, lsdjRom, nesRom, sameboyRoleConfig } from "../systems/fixtures";` with
  ```ts
  import { gbRom, lsdjRom, sameboyRoleConfig } from "../systems/fixtures";
  import { stubNesRom } from "../_stubNes";
  ```
  Then:
  - Case `"systemRoleFor: the core registers a SameBoy and a Mesen system role"`: retitle it
    `"systemRoleFor: the core registers a SameBoy and a fixture-console system role"`, keep its SameBoy lines, and
    replace its Mesen lines (`:55-58`, the `reg.systemRoleFor("mesen")` block) with:
    ```ts
      const fixture = reg.systemRoleFor("consolefix");
      expect(fixture?.kind).toBe("consolefix");
      expect(fixture?.category).toBe("system");
      expect(fixture?.schema.parse({})).toEqual({ transpose: 0, layout: "mix", level: 100 });
    ```
  - Case `"the app's roles are the product's kinds, and a duplicate is what the generated module refuses"`: replace
    ```ts
      expect(ownKinds().sort()).toEqual([
        "consolefix", "consolefix-midi", "consolefix-ring", "lsdj-assets", "lsdj-sync", "mesen", "mgb", "nes-n8-midi",
        "sameboy", "trackfix", "trackfix-assets", "trackfix-sync",
      ]);
    ```
    with
    ```ts
      expect(ownKinds().sort()).toEqual([
        "consolefix", "consolefix-midi", "consolefix-ring", "lsdj-assets", "lsdj-sync", "mgb", "nes-n8-midi", "sameboy",
        "stubnes", "trackfix", "trackfix-assets", "trackfix-sync",
      ]);
    ```
  - Case `"the product's ROM providers fix a system's role-list order"`: replace
    `  expect(kinds("mesen", "nes", nesRom())).toEqual(["mesen", "nes-n8-midi"]);` with
    `  expect(kinds("stubnes", "nes", stubNesRom())).toEqual(["stubnes", "nes-n8-midi"]);`, and delete
    `  expect(kinds("mesen", "gba", gbaRom())).toEqual(["mesen"]);` (the GB and fixture lines already show a platform
    other than `nes` gets no `nes-n8-midi`).
  - Case `"every field a system role's schema fills reaches some system node"`: replace the node type list
    (`:98`) with `  const types: SystemNodeType[] = ["rp.sameboy.gb", "rp.consolefix.tone"];` and the kinds expectation
    (`:100`) with `  expect(system.map((t) => t.kind)).toEqual(["sameboy", "consolefix"]);`; in the comment at
    `:106-107` change "rp.n8.nes" to "its real cart's node".
  - Delete the cases `"mesen schema: fills defaults + defaults an unknown region"` (`:125-131`) and
    `"mesen schema: expansion volume is a whole percent, as its node takes it"` (`:133-145`). (Appendix A.)
  - Case `"defaultRoles: system role first, then provider-matched feature roles"`: replace its NES lines
    (`:182-185`, the `defaultRoles("mesen", "nes", ...)` expectation and its comment) with:
    ```ts
      // A fixture system gets the consolefix system role (no feature provider registered in this reg, so just it).
      expect(reg.defaultRoles("consolefix", "fixture", headerWithTitle("SMB3"))).toEqual([
        { kind: "consolefix", config: { transpose: 0, layout: "mix", level: 100 } },
      ]);
    ```
- [ ] **Step 5: `serialize.test.ts`.** Replace the fixtures import (`:11`) with
  ```ts
  import "../_trackfix";
  import { gbRom, toneRom, sameboyRoleConfig } from "../systems/fixtures";
  ```
  and replace the case `"a customized NES (mesen) role round-trips through serialize → parse → adopt"` (`:46-63`)
  with:
  ```ts
  test("a customized fixture (consolefix) role round-trips through serialize → parse → adopt", () => {
    const be = new MockBackend("/cfg");
    be.seed("/proj/a.rpfix", toneRom());
    const s1 = new SystemsStore(be, () => {}, reg());
    const id = s1.addSystem("/proj/a.rpfix") as number;
    s1.setRoleConfig(id, "consolefix", { transpose: -7 });

    const cfg = buildConfig(DEFAULT_SETTINGS, s1.systems());
    expect(cfg.systems[0].roles).toEqual([{ kind: "consolefix", config: { transpose: -7, layout: "mix", level: 100 } }]);

    const back = parseConfig(serializeConfig(cfg, "", identity));
    const be2 = new MockBackend("/cfg");
    be2.seed("/proj/a.rpfix", toneRom());
    const s2 = new SystemsStore(be2, () => {}, reg());
    for (const sys of back.systems) s2.adopt(sys);

    expect(s2.view()[0].roles[0].config.transpose).toBe(-7); // restored
  });
  ```
  If `cfg.systems[0].roles` also lists `consolefix-midi` (the fixture's ROM provider attaches it when `reg()` holds the
  app's providers), extend the expectation with `{ kind: "consolefix-midi", config: {} }` after the first entry; read
  `reg()` in the file to see which providers it registers before running.
- [ ] **Step 6: `store.test.ts`.** Replace the fixtures import (`:14`) with
  ```ts
  import "../_trackfix";
  import { gbRom, toneRom, sameboyRoleConfig } from "../systems/fixtures";
  ```
  and replace the case `"a NES system auto-gets the mesen system role; editing region crosses to the emulator in the
  document"` (`:61-97`) with:
  ```ts
  test("a fixture system auto-gets the consolefix system role; editing transpose crosses to the emulator in the document", () => {
    const { be, store } = newStore();
    be.seed("/roms/g.rpfix", toneRom());
    const id = store.addSystem("/roms/g.rpfix") as number;
    const v = store.view()[0];
    expect(v.platform).toBe("fixture");
    expect(v.roles[0]).toEqual({ kind: "consolefix", config: { transpose: 0, layout: "mix", level: 100 } });

    expect(store.setRoleConfig(id, "consolefix", { transpose: 5 })).toBeTruthy();
    expect(store.view()[0].roles[0].config.transpose).toBe(5);
    // Its node's settings, labels as the role spells them; its params, the gain and the level.
    expect(be.graphNode(`sys-${id}`)).toEqual(
      canon({
        id: `sys-${id}`,
        type: "rp.consolefix.tone",
        settings: {
          system: id, rom: "res:1", romName: "g", transpose: 5,
          layout: "mix", // the construct-time field its node builds the core with
        },
        params: { gain: 0, level: 100 },
      }),
    );
  });
  ```
- [ ] **Step 7: Run the five files, then Gate P.**
  ```sh
  pnpm test system-settings && pnpm test packages/define-package
  ```
  Expected: every file passes. Then Gate P: exit 0.
- [ ] **Step 8: Commit.**
  ```sh
  git add packages/retroplug/test/_coreRoles.ts packages/retroplug/test/packages/define-package.test.ts \
    packages/retroplug/test/system-settings/construct-settings.test.ts \
    packages/retroplug/test/system-settings/registry.test.ts packages/retroplug/test/system-settings/serialize.test.ts \
    packages/retroplug/test/system-settings/store.test.ts
  git commit -m "test(system-settings): the role cases ride the fixture console, the provider order the stub nes"
  ```

## Task 6: The systems tests move onto the fixture and the Game Boy

**Files:**
- Modify: `test/systems/battery.test.ts:10,18-23,31-36,45-58,60-78`, `test/systems/kind.test.ts:7,17-18`,
  `test/systems/role-derive.test.ts`, `test/systems/store-mutate.test.ts:9` and six cases,
  `test/systems/store-resources.test.ts:19`, its construct-edit, path-only and DirectGraph cases, and `:616-638`

- [ ] **Step 1: `battery.test.ts`.** Replace the fixtures import with
  ```ts
  import "../_trackfix";
  import { gbRom, gbRomBattery, toneRom, toneRomBattery } from "./fixtures";
  ```
  Replace the helper `nesHeader` (`:18-23`) with:
  ```ts
  // A raw fixture header carrying a given flags byte (byte 6).
  function toneHeader(flags: number): Uint8Array {
    const b = new Uint8Array(0x10);
    b[6] = flags;
    return b;
  }
  ```
  Replace the case `"romHasBattery: NES reads iNES flags6 bit 1"` (`:31-36`) with:
  ```ts
  test("romHasBattery: the fixture console reads header byte 6 bit 0", () => {
    expect(romHasBattery(toneRom(), "fixture")).toBe(false); // flags = 0
    expect(romHasBattery(toneRomBattery(), "fixture")).toBe(true); // flags bit 0
    expect(romHasBattery(toneHeader(0x01), "fixture")).toBe(true); // just the battery bit
    expect(romHasBattery(toneHeader(0x02), "fixture")).toBe(false); // another bit, no battery
  });
  ```
  Replace the two cases `"romHasBattery: GBA and short headers never wrongly grey a save"` (`:45-49`) and
  `"romHasBattery: SMS/GG default on - ..."` (`:51-58`) with one:
  ```ts
  test("romHasBattery: a platform with no battery rule defaults on, and a short header never wrongly greys a save", () => {
    // A platform no rule covers (a console that declares none, or one no console registers) cannot say a cart has no
    // save, so a battery cart's save rows are never greyed: default on, even with no header read at all.
    expect(romHasBattery(new Uint8Array(0x8000), "norule")).toBe(true);
    expect(romHasBattery(new Uint8Array(0), "norule")).toBe(true);
    expect(romHasBattery(new Uint8Array(4), "fixture")).toBe(false); // too short for byte 6
    expect(romHasBattery(new Uint8Array(4), "gb")).toBe(false); // too short for $147
  });
  ```
  In `"SystemView.battery is derived from the ROM header at construct"` (`:60-78`), seed `/roms/plain.rpfix` with
  `toneRom()` and `/roms/batt.rpfix` with `toneRomBattery()` in place of the two `.nes` seeds and add calls, and rename
  `plainNes`/`battNes` to `plainTone`/`battTone`; the assertions stay.
- [ ] **Step 2: `kind.test.ts`.** Replace the fixtures import with `import "../_trackfix";` and
  `import { gbRom, toneRom } from "./fixtures";`. In `"a system's classified platform picks the node it is placed as,
  and the core its entry names"`, replace the NES row (`:17`) with
  `    ["/roms/a.rpfix", toneRom(), "rp.consolefix.tone", "fixture", "consolefix"],` and delete the GBA row
  `    ["/roms/a.gba", gbaRom(), "rp.mesen.gba", "gba", "mesen"],`.
- [ ] **Step 3: `role-derive.test.ts`.** Replace `import { nesRom } from "./fixtures";` with `import "../_trackfix";`
  and `import { toneRom } from "./fixtures";`. Then:
  - In the test-local `derivefix` provider (`:66`), the platform test `platform === "nes"` becomes
    `platform === "fixture"`; the comment at `:61` says "a fixture ROM" for "a NES ROM", `:96` says
    "the consolefix system role", `:127` says "no fixture cart".
  - In `derivRom` (`:71-78`), replace `const b = nesRom();` with
    ```ts
      const b = new Uint8Array(0x4000);
      b.set(toneRom()); // the fixture header (bytes 0 to 15); DERIV sits just past it, at 0x10
    ```
  - Every path `/roms/dv-*.nes` becomes `/roms/dv-*.rpfix`; `/roms/game.nes` seeded with `nesRom()` becomes
    `/roms/game.rpfix` with `toneRom()`.
  - In `"rolesForRom, the render's entry to the derive, ..."`: `{ core: "mesen", platform: "nes", romPath: ... }`
    (`:145`) becomes `{ core: "consolefix", platform: "fixture", romPath: "/roms/synth.rpfix" }`, and `nesRom()`
    (`:150`) becomes `toneRom()`.
  - Every `core: "mesen"` (`:157,174,191,216`) becomes `core: "consolefix"`, and every `{ kind: "mesen", config: {} }`
    (`:160,177,194,219`) becomes `{ kind: "consolefix", config: {} }`.
  - Replace the case `"a stored tag survives a ROM the backend cannot read"` (`:205-225`): it relied on a missing
    `.sms` classifying by its extension, which no registered console does any more. Make `newStore` take a backend
    (`function newStore(be: MockBackend = new CountingBackend("/cfg"))`, keeping its body), and replace the case with:
    ```ts
    /** A backend that answers only the classification's read (the fixture console's 16-byte tier): every longer prefix,
     *  the roles' header among them, comes back unreadable. */
    class ClassifyOnlyBackend extends MockBackend {
      override readFilePrefix(path: string, length: number): Uint8Array | null {
        return length <= 16 ? super.readFilePrefix(path, length) : null;
      }
    }

    test("a stored tag survives a ROM the backend cannot read", () => {
      // The old load path returned the stored roles unchanged when the read came back empty, and it must still: a
      // derivation run on zero bytes would write the fallback over the tag the project stored. The file classifies, but
      // no read past that lands, so it reaches the roles with nothing to read (the ROM on disk says NEW).
      const be = new ClassifyOnlyBackend("/cfg");
      const { store } = newStore(be);
      be.seed("/roms/dv-gone.rpfix", derivRom("T", "NEW"));
      let handed: readonly { kind: string; config: Record<string, unknown> }[] = [];
      (store as unknown as { boot: (spec: unknown, entry: { roles: typeof handed }) => null }).boot = (_spec, entry) => {
        handed = entry.roles;
        return null;
      };
      const id = store.adopt({
        core: "consolefix",
        romPath: "/roms/dv-gone.rpfix",
        roles: [{ kind: "consolefix", config: {} }, { kind: "derivefix", config: { tag: "KEEP" } }],
      });
      expect(id === null).toBe(true);
      expect(handed.find((r) => r.kind === "derivefix")?.config.tag).toBe("KEEP");
    });
    ```
    Check `MockBackend`'s prefix-read method's real name and signature first (`grep -n "readFilePrefix\|prefix" \
    packages/retroplug/testing/mockBackend.ts`) and use it if it differs; the override's rule stays "16 bytes or
    fewer answer, anything longer is null".
- [ ] **Step 4: `store-mutate.test.ts`.** Replace the fixtures import with `import "../_trackfix";` and
  `import { gbRom, gbRomBattery, toneRom, lsdjRom, garbage } from "./fixtures";`. Then:
  - `"addSystem adopts an existing <rom>.srm battery when there is no <rom>.sav (NES/risa)"`: retitle it
    `"addSystem adopts an existing <rom>.srm battery when there is no <rom>.sav"` and use `/roms/tune.gb` with
    `gbRom()` and `/roms/tune.srm` (the sibling rule is platform-blind, `systemsStore.ts:1829`); assertions unchanged.
  - `"addSystem prefers <rom>.sav over <rom>.srm, and derives .sav when neither exists"`: `a.nes`/`b.nes` become
    `a.gb`/`b.gb` with `gbRom()`.
  - `"swapRom: changes the ROM in place carrying the live battery, reclassifying the new ROM"`: seed
    `/roms/b.rpfix` with `toneRom()` (comment: "a different platform, to prove the new ROM is classified afresh"),
    every `/roms/b.nes` becomes `/roms/b.rpfix`, and the platform expectation (`:126`) becomes
    `expect(v[0].platform).toBe("fixture");`.
  - `"swapRom: swapping a background (non-focused) instance leaves focus put"`: `/roms/c.nes` becomes
    `/roms/c.rpfix` with `toneRom()`.
  - `"resolveSiblingRom: picks the sibling ROM, skipping a present non-ROM of the same stem"`: seed
    `/roms/game.rpfix` with `toneRom()` (comment "present + valid -> the pick") in place of `game.gba`, and expect
    `"/roms/game.rpfix"`; `.gb` comes before `.rpfix` in `romExtensions()`, so the garbage `game.gb` is still probed
    first and skipped.
  - `"inheritLinkGroup: a non-SameBoy parent is a no-op (link groups are a GB concept)"`: seed `/roms/a.rpfix` with
    `toneRom()` (comment "consolefix core: no sameboy role") and add it as the parent.
- [ ] **Step 5: `store-resources.test.ts`.** Replace the fixtures import with
  `import { gbRom, toneRom } from "./fixtures";` (`_trackfix` is already imported). Then:
  - Path-only cases (`/roms/b.nes` to `/roms/b.rpfix` with `toneRom()`): `"every put is balanced by a release once
    every system is gone"`, `"a project load drops the system a refusal names, with a note, and publishes the rest"`
    (its refusal text `"the ROM is not a NES ROM"`, if spelled so, becomes `"the ROM is not a fixture ROM"`),
    `"clear publishes the empty document and then gives every system's resources back"`, `"clear warns when the empty
    document is refused and still releases what it held"`, `"clear offers every handle it holds to the engine even when
    one release throws"`, `"discard drops one system and its resources at once, publishing nothing"`, `"discard offers
    every handle of the system it drops even when one release throws"`.
  - Construct-edit cases (`/roms/a.nes` to `/roms/a.rpfix` with `toneRom()`; `layout` and `sdRoot` stand in for
    `fifo` and `fifoDepth`):
    - `"a construct-time edit resets the system: ..."`: the edit becomes
      `store.setRoleConfig(id, "consolefix", { layout: "split", sdRoot: "/sd" })`, and the boot expectations read
      `settings.layout` `"split"` and `settings.sdRoot` `"/sd"`.
    - `"reset of the id a construct-time edit replaced resets what it became, ..."`: the same edit and assertions.
    - `"reset follows a chain of rebuilds: ..."`: the first edit `{ layout: "split" }`, the second
      `{ sdRoot: "/sd" }`; assert `layout` `"split"` and `sdRoot` `"/sd"`.
    - `"the replaced-id map is capped: ..."`: the edits become ``{ sdRoot: `/sd/${1000 + i}` }`` and the final
      expectation `...settings.sdRoot).toBe("/sd/1199")`.
    - `"reset of a replaced id whose live system was removed answers null"` and `"only reset follows a replaced id:
      ..."`: `{ layout: "split" }`.
    - `"a construct-time edit that moves nothing rebuilds nothing, and a live knob stays a document"`:
      `{ layout: "mix" }`, then `{ transpose: 5 }` (comment "a live setting: a document").
    - `"a construct-time edit whose rebuild is refused leaves the system as it was"`: `{ layout: "split" }`, and the
      kept-config expectation becomes `expect(store.systems()[0].roles[0].config.layout).toBe("mix");`.
  - `"a sparse stored core config keeps live edits live, and only a construct-time edit rebuilds"`: the system is
    `store.adopt({ romPath: "/roms/a.rpfix", core: "consolefix", roles: [{ kind: "consolefix", config: { transpose:
    3 } }] })!`; the first expectation `be.graphNode(...)?.settings?.layout` is `"mix"`; the live edits are
    `{ transpose: 5 }` (settings transpose 5), `{ level: 40 }` (a param: no document; the param call has
    `paramId === "level" && value === 40`), `{ transpose: -2 }`; the construct edit is `{ layout: "split" }`
    (settings layout `"split"`, and the rebuilt node keeps `transpose` -2). Delete the `n8LinkRttUs` 2200 line.
  - Delete the case `"a stored construct value the schema repairs takes the rebuild it needs, rather than a refused
    document"` (`:616-638`): its subject is a stored construct value a zod schema repairs to something other than the
    node's fallback, which the fixture's hand-written parse cannot express. (Appendix A.)
  - DirectGraph cases (`"DirectGraph puts each system's resources and releases them ..."`, `"DirectGraph puts a
    throwing publish back as a refused one, ..."`, `"DirectGraph gives back a refused change's resources and keeps
    the ones it still places"`): seed `/roms/b.rpfix` with `toneRom()`; the `spec` helper's parameters become
    `platform: "gb" | "fixture", core: "sameboy" | "consolefix"`; `spec("/roms/b.nes", "nes", "mesen")` becomes
    `spec("/roms/b.rpfix", "fixture", "consolefix")`; the third case's `const nes: ConstructSpec = ...` becomes
    `const tone: ConstructSpec = { romPath: "/roms/b.rpfix", platform: "fixture", core: "consolefix", ... }` and
    `g.add(tone, 2)`.
- [ ] **Step 6: Check nothing in the five files still names Mesen.**
  ```sh
  grep -n "mesen\|nesRom\|gbaRom\|smsRom\|ggRom\|\.nes\"\|rp\.n8" packages/retroplug/test/systems/{battery,kind,role-derive,store-mutate,store-resources}.test.ts
  ```
  Expected: no output.
- [ ] **Step 7: Run them, then Gate P.** `pnpm test systems/battery && pnpm test systems/kind && pnpm test
  systems/role-derive && pnpm test systems/store-mutate && pnpm test systems/store-resources`; then Gate P. Expected:
  exit 0.
- [ ] **Step 8: Commit.**
  ```sh
  git add packages/retroplug/test/systems/battery.test.ts packages/retroplug/test/systems/kind.test.ts \
    packages/retroplug/test/systems/role-derive.test.ts packages/retroplug/test/systems/store-mutate.test.ts \
    packages/retroplug/test/systems/store-resources.test.ts
  git commit -m "test(systems): battery, kind, derive, mutate and resources cases on the fixture console and the Game Boy"
  ```

## Task 7: The store-graph tests move onto the fixture console and its cart

**Files:**
- Modify: `test/systems/store-graph.test.ts` (imports `:38`, file scope after `:49`, header `:2,9`, `project()`
  `:100`, `NES_CONSTRUCT` `:155-164`, the cases named below, `NATIVE_TYPES` `:950-952`, `:1023`, `:1381-1459`,
  `:1525-1526`, `:1554-1568`)

The file commits the fixture's real cart for its whole bundle, so every fixture system drives `rp.consolefix.cart`
unless its config opts out, which is what the cart cases need; the cart's expansion volume is the fixture's new param.

- [ ] **Step 1: Imports and the cart.** Replace the fixtures import (`:38`) with
  `import { gbRom, lsdjRom, toneRom } from "./fixtures";` and add
  `import { realCartsRegistry } from "../../src/contributions/consoleRegistries";`. After the file's `otherfix`
  commit (around `:49`) add:
  ```ts
  // The fixture console's real cart (rp.consolefix.cart), which no shipped half registers: committed for the whole file,
  // so every fixture system drives it unless its config opts out (driveRealCart), as the cart cases below need.
  commitContributions([
    { registry: realCartsRegistry, pkg: "consolefix", items: [{ platform: "fixture", cartNode: "rp.consolefix.cart" }] },
  ] as never);
  ```
  In the header, "re-arming the NES tap" (`:2`) becomes "re-arming the tap", and "a NES's expansion volume" (`:9`)
  becomes "a console config's param (the fixture's level or expansion volume)".
- [ ] **Step 2: The whole-file renames.** `project()`'s `be.seed("/roms/c.nes", nesRom());` (`:100`) becomes
  `be.seed("/roms/c.rpfix", toneRom());`; every `/roms/c.nes` becomes `/roms/c.rpfix`; every `setRoleConfig(...,
  "mesen", ...)` becomes `setRoleConfig(..., "consolefix", ...)`. Replace `NES_CONSTRUCT` (`:155-164`) with:
  ```ts
  // Every construct-time field of a fixture node at its default: buildGraph writes them all, so the document never
  // depends on whether the stored config held one.
  const TONE_CONSTRUCT = { layout: "mix" };
  ```
  and every use of `NES_CONSTRUCT` with `TONE_CONSTRUCT`.
- [ ] **Step 3: The cases.**
  - `"a replace takes the slot of the system it replaces"` (`:205-207`):
    ```ts
      // The replacing fixture system boots in the default (mix) layout, and the graph places it as one.
      expect(be.bootOf(c)?.type).toBe("rp.consolefix.tone");
      expect(be.bootOf(c)?.settings.layout).toBe("mix");
    ```
  - `"a gain or expansion-volume edit sets its param live and publishes nothing"` (`:210-239`): the two edits become
    `sys.setRoleConfig(c, "consolefix", { expansionVolume: 40 })`; the comment at `:225` reads "A fixture system that
    drives a cart carries the knob on the cart's node too"; the `paramCalls` entries (`sys-c` and `cart-c`
    `expansionVolume` 40) are unchanged; the two params expectations (`:233,238`) become
    `canon({ gain: -90, level: 100, expansionVolume: 40 })`; add after them
    ``  expect(be.graphNode(`cart-${c}`)?.params).toEqual({ expansionVolume: 40 });``.
  - `"driving a real cart is placement, not a knob: ..."` (`:241-266`): the comment at `:245` reads "A fixture system
    drives the cart by default (this file commits it)"; the cart type expectations (`:246,264`) become
    `toBe("rp.consolefix.cart")`; the role kinds at `:249,260,263` become `"consolefix"`; the system type (`:256`)
    becomes `toBe("rp.consolefix.tone")`.
  - `"a setting edit publishes its system node's settings, ..."` (`:282-284`):
    ```ts
      sys.setRoleConfig(c, "consolefix", { transpose: 5, expansionVolume: 25 }); // the document carries the param too
      expect(be.graphNode(`sys-${c}`)?.settings?.transpose).toBe(5);
      expect(be.graphNode(`sys-${c}`)?.params).toEqual(canon({ gain: 0, level: 100, expansionVolume: 25 }));
    ```
  - `"a knob edit reaches the engine as a document or a param, ..."` (`:308-310`):
    ```ts
      sys.setRoleConfig(c, "consolefix", { transpose: -3, expansionVolume: 150, level: 80 });
      sys.setRoleConfig(c, "consolefix", { expansionVolume: 120 });
      // The gain and the last expansion volume set live (the fixture system drives the cart, so its knob reaches both
    ```
    keeping the rest of that comment and the log expectation.
  - `"a loaded project's saved gain and core config reach its system's node in the load's document"`: `:325` becomes
    `sys.setRoleConfig(c, "consolefix", { expansionVolume: 60, transpose: 4 });`, `:333`
    `canon({ gain: 0, level: 100, expansionVolume: 60 })`, `:334`
    ``expect(be.graphNode(`sys-${lc}`)?.settings?.transpose).toBe(4);``.
  - `"a routing change re-arms the tap, even to the mode already set"` and `"a load where one system does not build
    publishes once, with the rest"`: paths only (the fixture's pins split has `tapMode` 1, so `{ arm: { id: c, mode:
    1 } }` holds).
  - `"a pinSplit project's lone NES arms the tap in the load's publish"`: retitle it `"a pinSplit project's lone
    fixture system arms the tap in the load's publish"`; path `c.rpfix`, local `nes` renamed `tone`.
  - `"each document places the routing and a protocol node for each role that has one, in slot order"`: `:816`
    becomes ``expect(be.protocolNodes(c)).toEqual([`sys-${c}/consolefix-midi`]);``.
  - `NATIVE_TYPES` (`:950-952`): delete `"rp.mesen.nes", "rp.mesen.gba", "rp.mesen.sms"` and `"rp.n8.nes"`, and add
    `"rp.consolefix.cart"` (the committed cart is placed in the adversarial documents, and the refusal check fails
    closed on an unknown type).
  - `"whatever a loaded project stores for a protocol role, ..."`: `:1023` becomes
    `"nes-n8-midi": { romPath: "/roms/t.rpfix" },` (protocol-node placement has no platform gate).
  - `"a ROM that earns no tracker marker leaves the stored marker order standing, either way round"`: the system role
    becomes `const fixture: RoleInstance = { kind: "consolefix", config: {} };`, the seed
    `be.seed("/roms/plain.rpfix", toneRom());` (comment "Readable bytes no tracker provider claims: classified from its
    fixture header, earned by nobody."), the adopts `sys.adopt({ romPath: "/roms/plain.rpfix", core: "consolefix",
    roles: [fixture, ...order] })!` and `sys.adopt({ romPath: "/roms/gone.rpfix", core: "consolefix", roles: [fixture,
    ...orders[0]] })` (unclassifiable, so `null`; the expectations stay).
  - `"a stored core config value the system node would refuse is noted, so a dropped knob leaves a trace"`
    (`:1381-1427`): replace the body after its first comment with:
    ```ts
      // A core config's param is a knob too: a value that is not a finite number cannot ride a document's param, so it is
      // dropped like a refused setting field and noted with it.
      const tone = (over: Record<string, unknown>) =>
        sys.adopt({ romPath: "/roms/c.rpfix", core: "consolefix", roles: [{ kind: "consolefix", config: over }] })!;
      const dropped = warned(() => tone({ transpose: 30, level: "40" }));
      expect(knobs(be, dropped.result!)).toEqual(canon(TONE_CONSTRUCT));
      expect(be.graphNode(`sys-${dropped.result}`)?.params).toEqual({ gain: 0 }); // the param is left out, not sent
      expect(dropped.warnings).toEqual([
        '[systems] /roms/c.rpfix: its stored consolefix config holds a value this build does not read as written: ' +
          'dropped transpose 30, dropped level "40"',
      ]);
      expect(warned(() => tone({ level: null })).warnings).toEqual([
        '[systems] /roms/c.rpfix: its stored consolefix config holds a value this build does not read as written: ' +
          'dropped level null',
      ]);
      // A construct-time field is a node setting too, so an unreadable one is dropped the same way: the document names the
      // node's own default in its place, and the load says so. A finite fraction rides the param, as any number does, and
      // the planner rounds it.
      const construct = warned(() => tone({ transpose: 7, layout: "futureBuild", level: 25.7, sdRoot: "/sd" }));
      expect(construct.warnings).toEqual([
        '[systems] /roms/c.rpfix: its stored consolefix config holds a value this build does not read as written: ' +
          'dropped layout "futureBuild"',
      ]);
      const settings = be.bootOf(construct.result!)!.settings;
      expect(settings.transpose).toBe(7);
      expect(settings.layout).toBe("mix"); // the refused label's place is the node's default, written out
      expect(settings.sdRoot).toBe("/sd");
      expect(be.graphNode(`sys-${construct.result}`)?.params).toEqual(canon({ gain: 0, level: 25.7 }));
      // The store still keeps what the file said, for a build that knows the label.
      const kept = sys.view().find((v) => v.id === construct.result)!.roles.find((r) => r.kind === "consolefix")!.config;
      expect(kept.layout).toBe("futureBuild");
      expect(kept.level).toBe(25.7);
      // An integer field is an integer natively, so a fraction is a value the node would not read as written: left out and
      // noted like any other, never silently truncated.
      const fractional = warned(() => tone({ transpose: 2.5 }));
      expect(fractional.warnings).toEqual([
        '[systems] /roms/c.rpfix: its stored consolefix config holds a value this build does not read as written: ' +
          'dropped transpose 2.5',
      ]);
      expect(knobs(be, fractional.result!)).toEqual(canon(TONE_CONSTRUCT)); // no transpose: left out, not truncated
    ```
  - Delete `"an adopt never reports a key its document supplies itself (a Game Gear's gameGear)"` (`:1429-1443`) and
    `"a hand-edited sdRoot that is not a string loads at the node's empty root, not a failed load"` (`:1445-1459`).
    (Appendix A.)
  - `"DirectGraph's core config: a link group rewires, a setting rides its node, an unknown field is refused"`
    (`:1525-1526`): the partials list becomes
    ```ts
      for (const partial of [{ model: 1 }, { layout: "split" }, { transpose: 3 }, { toString: "loud" },
        { linkGroupId: -1 }, { model: "mgb", layout: 1 }]) // the last: one bad field refuses the whole edit
    ```
  - `"DirectGraph sends the document again after a live param moved its node away from it"` (`:1554-1568`):
    ```ts
      be.seed("/roms/c.rpfix", toneRom());
      const g = new DirectGraph(be);
      const tone = { romPath: "/roms/c.rpfix", platform: "fixture" as const, core: "consolefix" as const, embeddedRom: "",
        savPath: null, statePath: null };
      expect(g.add(tone, 1)).toBe(true);
      expect(g.setCoreConfig(1, { level: 200 })).toBe(true);
      expect(g.setParam(1, "level", 100)).toBe(true); // live: the node is at 100, the last document at 200
      const n = be.graphRequests.length;
      expect(g.setCoreConfig(1, { level: 200 })).toBe(true);
      expect(be.graphRequests.length).toBe(n + 1);
      expect(be.graphNode("sys-1")?.params).toEqual({ level: 200 });
    ```
- [ ] **Step 4: Check, run, Gate P.**
  ```sh
  grep -n "mesen\|nesRom\|\.nes\"\|rp\.n8\.nes\|NES_CONSTRUCT" packages/retroplug/test/systems/store-graph.test.ts
  pnpm test systems/store-graph
  ```
  Expected: the grep prints nothing; the file passes. Then Gate P: exit 0.
- [ ] **Step 5: Commit.**
  ```sh
  git add packages/retroplug/test/systems/store-graph.test.ts
  git commit -m "test(systems): store-graph's knob, cart and repair cases on the fixture console and its cart"
  ```

## Task 8: The consoles registry and the path tests keep the Game Boy rows and retarget the mechanisms

**Files:**
- Modify: `test/consoles/registry.test.ts`, `test/consoles/cases.ts`, `test/consoles/recorded.ts`,
  `test/paths/rom-format.test.ts`, `test/paths/siblings.test.ts`

`recorded.ts` is hand-kept frozen data (recorded once from the pre-descriptor code; no recorder, no update variable):
its NES, GBA, SMS and GG rows are deleted here and handed to the Mesen repo (Appendix A), and its Game Boy rows stay.
The registry's mechanism cases retarget onto the Game Boy and the fixture console; they assert registry-wide lists,
so `registry.test.ts` and `siblings.test.ts` are bundled against the desktop product. Do not add a fixture-over-GB
polyglot to any table: under `classifyRom` the fixture's 16-byte tier answers before the Game Boy's 0x134 tier, while
`detectPlatform` ranks the Game Boy first (see "Found while planning" at the end).

- [ ] **Step 1: `registry.test.ts`, imports.** Insert `// @rp-test-product desktop` as the first line. After
  `import { test, expect } from "@retroplug/testing";` add
  ```ts
  import "../_trackfix";
  import { toneRom } from "../systems/fixtures";
  ```
  and remove `realCartsRegistry` and `realCartOf` from the imports (their last users go below).
- [ ] **Step 2: The tiered reader's expectation is the registry's tiers.** In `"a ROM classifies through the tiered
  reader, with the answers and the reads the old classifyRom made"`, replace
  ```ts
      // The cheap tier is the 0x134 detectors over the file's first 0x134 bytes: a file one of them claims costs that one
      // read, and anything else pays the deep read too (the Sega header sits at a bank's end).
      const cheap = detectPlatform(c.bytes.subarray(0, 0x134), undefined);
      const want = cheap === "unknown" ? [0x134, 0x8200] : [0x134];
  ```
  with
  ```ts
      // The tiers are the registry's prefix lengths, shortest first: a file one tier's detectors claim costs the reads
      // up to that tier, and anything else reads every tier.
      const lengths = sniffLengths();
      const tier = lengths.findIndex((n) => detectPlatform(c.bytes.subarray(0, n), undefined) !== "unknown");
      const cheap = tier < 0 ? "unknown" : detectPlatform(c.bytes.subarray(0, lengths[tier]), undefined);
      const want = tier < 0 ? [...lengths] : lengths.slice(0, tier + 1);
  ```
  (If `cheap` is no longer read after this, delete its line.)
- [ ] **Step 3: The two-tier case.** In `"a ROM is read in two tiers, the cheap one first, and the deep one only when
  the first declines"`, replace
  ```ts
    // A Nintendo header answers in the first read and pays nothing more, whatever its extension says.
    expect(load("/roms/cart.gb", bytesOf(gbLike(), 0x8000))).toBe("gb");
    expect(reads).toEqual([0x134]);
    // A Sega header sits at the end of a bank, so a file the cheap tier declines costs the deep read.
    expect(load("/roms/cart.sms", bytesOf(segaLike(), 0x20000))).toBe("sms");
    expect(reads).toEqual([0x134, 0x8200]);
    // And a file carrying nothing at all is the second read's extension fallback.
    expect(load("/roms/cart.gg", new Uint8Array(0x8000))).toBe("gg");
    expect(reads).toEqual([0x134, 0x8200]);
    // The registry's tiers are the descriptors' distinct prefix lengths, ascending.
    expect(sniffLengths()).toEqual([0x134, 0x8200]);
  ```
  with
  ```ts
    // The fixture's magic answers in the first, 16-byte read and pays nothing more, whatever its extension says.
    expect(load("/roms/cart.gb", toneRom())).toBe("fixture");
    expect(reads).toEqual([16]);
    // The Game Boy logo sits past the first tier, so a file the first tier declines costs the second read.
    expect(load("/roms/cart.rpfix", bytesOf(gbLike(), 0x8000))).toBe("gb");
    expect(reads).toEqual([16, 0x134]);
    // And a file carrying nothing reads every tier, and no registered console takes it by its extension alone.
    expect(load("/roms/cart.gb", new Uint8Array(0x8000))).toBe("unknown");
    expect(reads).toEqual([16, 0x134]);
    // The registry's tiers are the descriptors' distinct prefix lengths, ascending.
    expect(sniffLengths()).toEqual([16, 0x134]);
  ```
  and delete the helper `segaLike()` (`:345-347`).
- [ ] **Step 4: The streams case.** In `"every stream layout the old streamsOf reported is the one buildGraph wires"`,
  replace
  ```ts
      // Reach each mode the way a store does: the pins and channels splits by the routing (the engine's arm), the pin
      // reference layout by the stored export label. Only a NES reads either.
      const split = type === "rp.mesen.nes" && (mode === 1 || mode === 3);
      const routing = split ? (mode === 1 ? "pinSplit" : "channelSplit") : "onePerInstance";
  ```
  with
  ```ts
      // The recorded type (the Game Boy) declares no export modes, so every mode is reached under the one routing; a
      // console's pins and channels splits are held by the build-graph goldens' fixture-console rows.
      const routing = "onePerInstance";
  ```
  and replace the `PLATFORM_OF` table (`:200-205`) with
  ```ts
  const PLATFORM_OF: Readonly<Record<string, string>> = {
    "rp.sameboy.gb": "gb",
  };
  ```
- [ ] **Step 5: The registry's own shape.** In `"the registry holds the consoles the product's packages contribute,
  each node type once"`, replace `  expect(cores).toEqual(["sameboy", "mesen"]);` with
  `  expect(cores).toEqual(["sameboy", "consolefix"]);`, and delete from `  // The N8 is the one registered real cart,
  and it names a platform a descriptor registers.` to the end of the case (the `realCartOf("nes")` lines and the Game
  Gear's `nodeSettings` line): the N8's cart is held active by `consoles/stub-nes.test.ts` and dormant by
  `consoles/product-without-console.test.ts`, and the Game Gear is Mesen's (Appendix A). In `"a detector that answers a
  platform its own descriptor does not list is refused, naming the console"`, `core: "mesen",` becomes
  `core: "consolefix",`. In `"projectConfig refuses an unknown platform and core, naming the registered set"`, replace
  ```ts
    // The order is the descriptors': the product's, then a package's own list (mesen declares its GBA before its NES, so
    // the extension lists keep the order the shell's own lists had).
    expect(known).toEqual(["gb", "gba", "nes", "sms", "gg"]);
    expect(registeredCores()).toEqual(["sameboy", "mesen"]);
  ```
  with
  ```ts
    // The order is the descriptors': the product's, then each committed package's (this file commits the fixture
    // console).
    expect(known).toEqual(["gb", "fixture"]);
    expect(registeredCores()).toEqual(["sameboy", "consolefix"]);
  ```
  the refusal text `` `unknown core "gambatte" (known: sameboy, mesen)` `` with
  `` `unknown core "gambatte" (known: sameboy, consolefix)` ``, and `{ platform: "n64", core: "mesen" },` with
  `{ platform: "n64", core: "consolefix" },`. Delete the case `"the dev product holds every real cart it registers
  active"` (`:349-355`): its premise (the dev list links every console its carts name) ends with Mesen, and the two
  files named above hold both states of the cart.
- [ ] **Step 6: `cases.ts`.** The import (`:8`) becomes
  `import { gbRom, gbRomBattery, garbage, lsdjRom } from "../systems/fixtures";`. Delete `NES_MAGIC` and `GBA_LOGO`
  (`:17-23`; the comment above them becomes "// The GB logo (48 bytes) at 0x104: the byte array rom-format.test.ts
  transcribes independently from the C++ gate."), `SEGA_MAGIC` (`:29`), `segaRom` (`:37-43`), `nesHeader` (`:51-55`,
  and fix the comment at `:45` to name only the GB header), `sms8200Rom`, `nes2Mmc5Rom`, `nromRom` (`:57-70`) and the
  polyglots (`:72-75`). The extension list (`:78`) becomes `[undefined, ".gb", ".bin"]` with its doc "none, the Game
  Boy's own, and one naming no console". From both fixture lists (`:87-92`, `:100-105`) delete `gbaRom`, `nesRom`,
  `nesRomBattery`, `sms8200Rom`, `nes2Mmc5Rom`, `nromRom`. In `CLASSIFY_CASES`, keep lines `84-86, 93, 97-99, 106,
  114-118, 120, 141, 146` and delete `110-113, 119, 121-140, 142-143, 145, 147-149`. Delete the nes, gba, sms and gg
  battery rows (`:164-168`, `:183-187`). `KNOB_TYPES` (`:191`) becomes `["rp.sameboy.gb"] as const`. Delete the
  `rp.mesen.*` entries of `OWN_FIELDS` (`:198-214`) and `FOREIGN_FIELDS` (`:222-224`), and fix the comment at
  `:217-219`: `fifoDepth` and `sdRoot` are now names no registered node owns, kept because the recorded GB rows probe
  them. Before deleting, read each range and confirm it is the named code; if the line numbers have drifted, delete by
  the names given.
- [ ] **Step 7: `recorded.ts`.** Replace `RECORDED_CLASSIFY` (`:14-28`) with
  ```ts
  export const RECORDED_CLASSIFY: readonly string[] = [
    "gb", "gb", "gb", "unknown", "gb", "gb", "gb", "gb",
    "gb", "gb", "unknown", "unknown", "gb", "gb", "unknown", "unknown",
    "unknown", "unknown", "unknown", "gb",
  ];
  ```
  (index 0 gbRom, 1 gbRomBattery, 2 lsdjRom, 3 garbage; 4 to 11 the four fixtures each with `.gb` then `.bin`; 12 a GB
  logo, 13 a GB logo exactly to the guard, 14 all zero, 15 six bytes, 16 empty, 17 a GB logo one byte short, 18 a
  headerless `.gb`, 19 a GB with `.gg`; each is the original recorded answer at its old index). Replace
  `RECORDED_BATTERY` (`:31-34`) with
  ```ts
  export const RECORDED_BATTERY: readonly boolean[] = [
    false, true, true, true, true, true, true, true, true, true, true, true, true, true,
    false, false, false, false, false, false, false,
  ];
  ```
  Delete `RECORDED_KNOBS`' `rp.mesen.*` rows (`:309-906`, contiguous by type: nes `309-724`, gba `725-802`, sms
  `803-906`) and `RECORDED_STREAMS`' NES, GBA and SMS rows (`:922-933`). Add to the header's first line: "the Game
  Boy rows; the other consoles' rows left with Mesen (its repo's test/cli)".
- [ ] **Step 8: `rom-format.test.ts`.** Add `import "../_trackfix";` and
  `const TONE_MAGIC = [0x52, 0x50, 0x46, 0x58, 0x1a]; // "RPFX" 0x1A`. Delete `NES_MAGIC` (`:17`), `GBA_LOGO`
  (`:19-23`), `SEGA_MAGIC` (`:33`) and `segaRom` (`:42-48`). Replace `"nes: iNES magic at offset 0"` (`:50-53`) with:
  ```ts
  test("fixture: the RPFX magic at offset 0", () => {
    expect(detectPlatform(buf(16, 0, TONE_MAGIC))).toBe("fixture");
    expect(detectPlatform(new Uint8Array(TONE_MAGIC))).toBe("fixture"); // exactly 5 bytes
  });
  ```
  Delete `"gba: Nintendo logo at 0x04"`, `"priority: NES beats a GB logo, GBA beats a GB logo"`, `"sega: TMR SEGA at
  each bank-end offset"`, `"sega: a copier-headered dump shifts the header by 0x200 and still classifies"`, `"sega:
  the region nibble picks the machine"`, `"sega: an unfilled region nibble defers to the extension, then defaults to
  sms"`, `"sega: a headerless ROM classifies from the extension alone"` and `"sega: the header must be reachable in the
  buffer that was read"` (Appendix A). In `"unknown: short / empty buffers fall through the length guards"`, replace
  `  expect(detectPlatform(new Uint8Array([0x4e, 0x45, 0x53]))).toBe("unknown"); // 3 bytes, not the full NES magic`
  with
  `  expect(detectPlatform(new Uint8Array(TONE_MAGIC.slice(0, 4)))).toBe("unknown"); // 4 bytes, not the whole magic`.
  In `"unknown: no recognizable magic"` add:
  ```ts
    // No registered console classifies by extension alone, so a headerless file is unknown whatever it is called.
    expect(detectPlatform(new Uint8Array(0x8000), ".gb")).toBe("unknown");
    expect(detectPlatform(new Uint8Array(0x8000), ".rpfix")).toBe("unknown");
    expect(detectPlatform(new Uint8Array(0x8000))).toBe("unknown");
  ```
  In `"precedence: real content always beats the extension"`, replace
  ```ts
    expect(detectPlatform(buf(0x8000, 0, NES_MAGIC), ".sms")).toBe("nes");
    expect(detectPlatform(buf(0x8000, 0x104, GB_LOGO), ".gg")).toBe("gb");
    expect(detectPlatform(buf(0x8000, 0x04, GBA_LOGO), ".sms")).toBe("gba");
    // And a real region nibble beats a contradicting extension too.
    expect(detectPlatform(segaRom(0x7ff0, 6), ".sms")).toBe("gg");
    expect(detectPlatform(segaRom(0x7ff0, 4), ".gg")).toBe("sms");
  ```
  with
  ```ts
    expect(detectPlatform(buf(0x8000, 0x104, GB_LOGO), ".rpfix")).toBe("gb");
    expect(detectPlatform(buf(16, 0, TONE_MAGIC), ".gb")).toBe("fixture");
  ```
  Rewrite the header (`:1-12`) to say what the file now holds: the fixture console's magic and the Game Boy logo, the
  length guards, and that no registered console classifies by extension alone.
- [ ] **Step 9: `siblings.test.ts`.** Insert `// @rp-test-product desktop` as the first line and add
  `import "../_trackfix";`. `siblingRomCandidates` walks `romExtensions()` in registry order, now `.gb, .gbc, .rpfix`:
  in each expected list at `:76-83, 87-100, 105-112, 114-121, 125-132`, replace the block of `.gba`, `.nes`, `.sms`,
  `.gg` lines with one `.rpfix` line (in `:87-100`, for both stems, `game-2.*` then `game.*`). For example `:76-83`
  becomes:
  ```ts
    expect(siblingRomCandidates("/roms/game.sav")).toEqual([
      "/roms/game.gb",
      "/roms/game.gbc",
      "/roms/game.rpfix",
    ]);
  ```
- [ ] **Step 10: Run, Gate P.**
  ```sh
  pnpm test consoles && pnpm test paths
  grep -n "mesen\|\"nes\"\|\"gba\"\|\"sms\"\|\"gg\"" packages/retroplug/test/consoles/registry.test.ts packages/retroplug/test/consoles/cases.ts packages/retroplug/test/paths/rom-format.test.ts packages/retroplug/test/paths/siblings.test.ts
  ```
  Expected: both test runs pass; the grep prints nothing. Then Gate P: exit 0.
- [ ] **Step 11: Commit.**
  ```sh
  git add packages/retroplug/test/consoles/registry.test.ts packages/retroplug/test/consoles/cases.ts \
    packages/retroplug/test/consoles/recorded.ts packages/retroplug/test/paths/rom-format.test.ts \
    packages/retroplug/test/paths/siblings.test.ts
  git commit -m "test(consoles): the registry keeps its Game Boy rows; tiers, sets and siblings ride the fixture"
  ```

## Task 9: Render, capability, storage and the mock's own sanity cases

**Files:**
- Modify: `test/render/render-classify.test.ts:157-159,355-368`, `test/render/ui-seam.test.ts:395-401`,
  `test/capability/capability.test.ts:181-184`, `test/capability/storage.test.ts:10-19` and its call sites,
  `test/meta.test.ts` (the rebuild-key case), `test/graph/extension.test.ts:10,29,36`

- [ ] **Step 1: `render-classify.test.ts`.** In the `splitConsoles` helper, replace the `want` line and its loop
  (`:157-159`) with:
  ```ts
    const want = split === "pins" ? ["Fixture Console"] : ["Game Boy", "Fixture Console"];
    for (const label of want) expect(labels.includes(label), `${split}: ${label}`).toBe(true);
    if (split === "pins") expect(labels.includes("Game Boy"), "pins: no Game Boy").toBe(false);
  ```
  In `"the --split refusals are rebuilt from the descriptors, so today's consoles print the old words"`, the comment at
  `:355` reads "(the fixture console for pins; a Game Boy and the fixture console for channels)", and the gba and sms
  refusal lines (`:363-368`) are replaced by:
  ```ts
    expect(messageOf(() => validateRenderOpts(opts({ rom: "/roms/cart.bin", split: "channels" }), "unknown"))).toBe(
      `render: --split channels needs a ${channels} ROM (got other)`,
    );
  ```
  (no registered console lacks `channels` now, so the channels refusal is held on a platform none registers).
- [ ] **Step 2: `ui-seam.test.ts`.** In `"validSplits: gates channels/pins on platform"`, replace `:395-401` with:
  ```ts
    // The console descriptor's own declaration decides: the Game Boy channels, the fixture console channels and pins, a
    // platform no console registers neither.
    expect(validSplits({ platform: "gb" })).toEqual(["mix", "channels"]);
    expect(validSplits({ platform: "fixture" })).toEqual(["mix", "channels", "pins"]);
    expect(validSplits({ platform: "none" })).toEqual(["mix"]);
  ```
  If the file does not import `../_trackfix`, add it.
- [ ] **Step 3: `capability.test.ts`.** Add `import "../_trackfix";` and add `toneRom` to the fixtures import. In
  `"a battery-less cart's dump refuses, and a console without a title field answers an empty one"`, replace the NES
  system (`:181-184`) with:
  ```ts
    be2.seed("/roms/cart.rpfix", toneRom());
    const tone = project2.systems.addSystem("/roms/cart.rpfix");
    expect(tone).toBeTruthy();
    expect(await be2.capability(`sys-${tone}`, "rom.title")).toBe("");
  ```
  The `n8-1` and `café.nes` strings at `:118-152` are names handed to a fake job queue and stay.
- [ ] **Step 4: `storage.test.ts`.** Replace `import { nesRom } ...` with:
  ```ts
  import "../_trackfix";
  import { toneRom } from "../systems/fixtures";
  import { commitContributions } from "../../src/contributions/registry";
  import { realCartsRegistry } from "../../src/contributions/consoleRegistries";
  // The fixture console's real cart, which no shipped half registers: committed here, so a fixture system drives one and
  // the document places cart-<id> beside it, which listStorages reads as the driven cart's card.
  commitContributions([
    { registry: realCartsRegistry, pkg: "consolefix", items: [{ platform: "fixture", cartNode: "rp.consolefix.cart" }] },
  ] as never);
  ```
  Rename the helper `nes()` (`:12-19`) to `tone()`, seeding `"/roms/g.rpfix"` with `toneRom()` and adding that path;
  every call site (`:22,47,98,122,146`) calls `tone()`. The mock's own card strings (`"N8 SD Card"`, `"busy: the cart
  is running another job"`) are the mock's model of a real cart's card and stay.
- [ ] **Step 5: `meta.test.ts`.** Add `import "./_trackfix";`. In `"mock backend: a document that moves a system
  node's rebuild key under a live id is refused, as native refuses it"`, the node becomes
  `type: "rp.consolefix.tone"` with `settings: { system: 1, rom: \`res:${rom.id}\`, romName: "a", layout: "mix",
  ...over }`, and the edits become: live `doc({ transpose: 3 })` and `doc({ transpose: -5 })` (each `ok`),
  construct-time `doc({ layout: "voices" })` and `doc({ transpose: -5, sdRoot: "/sd" })` (each refused with `live`),
  the `romName` and `rom` lines unchanged, and the last line `doc({ transpose: -5 })` `ok`. If the case's ROM is seeded
  with `nesRom()`, seed `toneRom()` (import it from `./systems/fixtures`).
- [ ] **Step 6: `extension.test.ts` (string data only).** The opaque `NodeInfo` (`:10`) becomes
  `const tone: NodeInfo = { id: "sys-3", type: "rp.consolefix.tone", rom: { markers: ["trackfix"] } };` and the
  `nes` uses at `:29,36` become `tone`.
- [ ] **Step 7: Run, Gate P.** `pnpm test render && pnpm test capability && pnpm test meta && pnpm test
  graph/extension`, then Gate P. Expected: exit 0.
- [ ] **Step 8: Commit.**
  ```sh
  git add packages/retroplug/test/render/render-classify.test.ts packages/retroplug/test/render/ui-seam.test.ts \
    packages/retroplug/test/capability/capability.test.ts packages/retroplug/test/capability/storage.test.ts \
    packages/retroplug/test/meta.test.ts packages/retroplug/test/graph/extension.test.ts
  git commit -m "test: render splits, capability titles, storages and the mock's rebuild key on the fixture console"
  ```

## Task 10: The menu leaves and controls move onto the Game Boy and the fixture console

**Files:**
- Modify: `test/menu/launchpad.test.ts:37,268-272,288-289`, `test/menu/lsdj-assets.test.ts:11,66-68`,
  `test/menu/trackfix.test.ts:12,60-61`, `test/menu/leaves.test.ts` (imports `:12` and the cases below),
  `test/menu/ui-host-staging.test.ts:15,70` and its three cases

- [ ] **Step 1: The negative controls (RETARGET-GB).**
  - `launchpad.test.ts`: the import (`:37`) becomes `import { gbRom, lsdjRom } from "../systems/fixtures";`. In the
    helper `submenu`, the doc comment (`:268`) reads `/** Seed a plain Game Boy cart (no tracker role, so the block
    holds Launchpad alone), then the submenu's rows. */` and `be.seed("/roms/a.nes", nesRom());` /
    `stores.project.systems.addSystem("/roms/a.nes");` (`:271-272`) become `be.seed("/roms/a.gb", gbRom());` /
    `stores.project.systems.addSystem("/roms/a.gb");`. The helper `midiSettingsRows` (`:288-289`) gets the same two
    lines.
  - `lsdj-assets.test.ts`: the import (`:11`) becomes `import { gbRomBattery } from "../systems/fixtures";`. Retitle
    `"the LSDj submenu shows Kits / Fonts / Palettes asset submenus for a full ROM (not for a plain NES)"` to
    `"... (not for a plain Game Boy ROM)"`; `:66-68` become
    ```ts
      // A plain Game Boy ROM (no LSDJ title) → no lsdj-sync role → no LSDj submenu.
      be.seed("/roms/plain.gb", gbRomBattery());
      const plainId = stores.project.systems.addSystem("/roms/plain.gb")!;
    ```
  - `trackfix.test.ts`: the import (`:12`) becomes `import { toneRom } from "../systems/fixtures";`; in `"the
    Trackfix submenu appears only for a trackfix ROM and holds Songs and Patches"`, `:60-61` become
    `be.seed("/roms/plain.rpfix", toneRom());` /
    `const plainId = stores.project.systems.addSystem("/roms/plain.rpfix")!;`
    (same platform as trackfix, but no tracker flag and no TRAKFIX title: a sharper control than a NES).
- [ ] **Step 2: `leaves.test.ts`, imports.** Replace
  `import { gbRom, gbRomBattery, ggRom, lsdjRom, nesRom, nesRomBattery, smsRom } from "../systems/fixtures";` with
  ```ts
  import { commitConsolefixUi } from "../_trackfix";
  import { gbRom, gbRomBattery, lsdjRom, toneRom, toneRomBattery } from "../systems/fixtures";

  // The fixture console's ui half (its SD Card rows), for the card case below; no other case reads a fixture system's
  // System submenu rows.
  commitConsolefixUi();
  ```
- [ ] **Step 3: `leaves.test.ts`, the cases.**
  - Replace the whole case `"the System submenu shows NES core knobs for a NES system, and the SameBoy knobs for GB"`
    (`:79-103`) with:
    ```ts
    test("the System submenu shows the SameBoy knobs for GB only", () => {
      const be = new MockBackend("/cfg");
      const stores = composeAppStores({ backend: be });
      const systemMenuFor = (id: number) => {
        const sys = stores.project.systems.view().find((s) => s.id === id)!;
        return submenuChildren(buildInstanceMenu({ ...ctxOf(stores), system: sys }).items, "inst-system");
      };
      be.seed("/roms/a.gb", gbRom());
      expect(findItem(systemMenuFor(stores.project.systems.addSystem("/roms/a.gb")!), "sys-model")).toBeTruthy();
      // The SameBoy rows are gated on the platform: another console's system shows none of them.
      be.seed("/roms/t.rpfix", toneRom());
      expect(findItem(systemMenuFor(stores.project.systems.addSystem("/roms/t.rpfix")!), "sys-model")).toBe(undefined);
    });
    ```
    (The NES rows' labels are Mesen's: Appendix A.)
  - Replace the whole case `"SD Card picks the folder the NES's emulated N8 card maps to, and Use Scratch SD Card puts
    it back"` (`:106-133`) with:
    ```ts
    test("SD Card picks the folder the fixture console's card maps to, and No SD Card takes it away", async () => {
      const be = new MockBackend("/cfg");
      const stores = composeAppStores({ backend: be });
      be.seed("/roms/g.rpfix", toneRom());
      stores.project.systems.addSystem("/roms/g.rpfix");
      // A construct-time edit rebuilds the system under a new id, so each read follows the one system there is.
      const current = () => stores.project.systems.view()[0].id;
      const menu = () => {
        const sys = stores.project.systems.view()[0];
        return submenuChildren(buildInstanceMenu({ ...ctxOf(stores), system: sys }).items, "inst-system");
      };
      expect(findItem(menu(), "sys-consolefix-sdroot")?.label).toBe("SD Card: None");
      expect(findItem(menu(), "sys-consolefix-sdroot-clear")).toBe(undefined); // no card to take away

      be.queueBrowse("/cards/fixture");
      const pick = findItem(menu(), "sys-consolefix-sdroot")!;
      expect(pick.keepOpen).toBe(true);
      pick.onSelect!();
      await flush();
      const opts = be.fileBrowserCalls[be.fileBrowserCalls.length - 1];
      expect(opts.directory).toBe(true);
      // sdRoot is construct-time, so the pick rebuilds the system with the card in its settings.
      expect(be.bootOf(current())!.settings.sdRoot).toBe("/cards/fixture");
      expect(findItem(menu(), "sys-consolefix-sdroot")?.label).toBe("SD Card: /cards/fixture");

      findItem(menu(), "sys-consolefix-sdroot-clear")!.onSelect!();
      expect(be.bootOf(current())!.settings.sdRoot).toBe("");
      expect(findItem(menu(), "sys-consolefix-sdroot")?.label).toBe("SD Card: None");
    });
    ```
    This keeps the shell's half (a construct-time pick through the host's dialog rebuilds the system with the folder);
    Mesen's own rows are Appendix A's.
  - `"Audio Routing offers the splits only for a single system (Channels), and the pin modes only for a NES"`:
    retitle it `"... and the pin modes only for a console that declares them"`; its comment at `:474` reads
    `// Both pin modes need a console that declares splits.pins: a GB wraps straight from Channels back to Stereo,
    never landing on`.
  - Delete `"Audio Routing offers no pin modes for a single SMS or Game Gear, only Channels"` (`:487-507`): on the
    Game Boy it would repeat the previous case's GB leg line for line, and the Game Gear from its region nibble is
    Mesen's (Appendix A).
  - `"Audio Routing offers both pin modes for a single NES, after Channels"`: retitle it `"Audio Routing offers both
    pin modes for a single fixture console (it declares splits.pins), after Channels"`; `:512`
    `be.seed("/roms/g.rpfix", toneRom());`; `:515` `// One fixture console: the full cycle is Stereo -> 2/Inst ->
    1/Inst -> Channels -> Pins -> Stereo Pins -> wrap.`; `:516` `stores.project.systems.addSystem("/roms/g.rpfix");`;
    `:531` `// last row is the pins-only one rather than a fixed index into the full table.`.
  - `"Link Group stays hidden for a NES peer (SameBoy serial link only); Replace / Remove still show"`: retitle it
    `"Link Group stays hidden for a fixture-console peer (SameBoy serial link only); Replace / Remove still show"`;
    `:539-542` become
    ```ts
      be.seed("/roms/a.rpfix", toneRom());
      be.seed("/roms/b.rpfix", toneRom());
      const first = stores.project.systems.addSystem("/roms/a.rpfix")!;
      stores.project.systems.addSystem("/roms/b.rpfix"); // a fixture peer → multi-instance
    ```
    and `:548`'s comment reads `// the fixture console has no link cable → row gated out`.
  - `"instance menu MIDI Clock (standalone): ..."`: `:554-555` become `be.seed("/roms/a.gb", gbRom());` /
    `const id = stores.project.systems.addSystem("/roms/a.gb")!;`.
  - `"Save SRAM + New SRAM hide/grey out for a battery-less cart; Load SRAM stays live"`: the comment at `:780` reads
    `(GB MBC1+RAM+BATTERY, the fixture's flags bit 0)`; `:787-788` become `be.seed("/roms/batt.rpfix",
    toneRomBattery());` / `const fixBatt = sysItems("/roms/batt.rpfix");`; `nesBatt` becomes `fixBatt` (`:789-790`);
    the comment at `:792` reads `(GB ROM-only, plain fixture)`; `:797-798` become `be.seed("/roms/plain.rpfix",
    toneRom());` / `const fixPlain = sysItems("/roms/plain.rpfix");`; `nesPlain` becomes `fixPlain` (`:799-804`).
  - `"render Output Dir: ..."`: `:1556-1557` become `be.seed("/carts/tune.gb", gbRom());` /
    `const plainId = stores.project.systems.addSystem("/carts/tune.gb")!;`, and `nesId` becomes `plainId`
    (`:1558,1563,1570`).
  - `"the SameBoy display rows cycle their role config, gated by model and GB-only"`: `:1685` reads `// The fixture
    console carries no display rows: they're SameBoy knobs, and the consolefix role has no such fields.`; `:1686`
    `be.seed("/roms/a.rpfix", toneRom());`; `:1687-1691` add `/roms/a.rpfix` as `fixId`, and `nesSys`/`nesItems`
    become `fixSys`/`fixItems`.
  - `"the System submenu offers Files... only for a system that presents a storage, once it has asked"`:
    `:1916-1919` become
    ```ts
      be.seed("/roms/a.rpfix", toneRom());
      be.seed("/roms/b.rpfix", toneRom());
      const withCard = stores.project.systems.addSystem("/roms/a.rpfix")!;
      const without = stores.project.systems.addSystem("/roms/b.rpfix")!;
    ```
- [ ] **Step 4: `ui-host-staging.test.ts`.** Replace `import { nesRom } from "../systems/fixtures";` with
  ```ts
  import "../_trackfix";
  import { toneRom } from "../systems/fixtures";
  import { realCartsRegistry } from "../../src/contributions/consoleRegistries";
  ```
  (add `import { commitContributions } from "../../src/contributions/registry";` if the file does not import it), and
  after the imports:
  ```ts
  // The fixture console's real cart, which no shipped half registers: committed here (as
  // test/graph/build-graph-role-goldens.test.ts does), so a fixture system drives one and buildGraph places cart-<id>.
  commitContributions([
    { registry: realCartsRegistry, pkg: "consolefix", items: [{ platform: "fixture", cartNode: "rp.consolefix.cart" }] },
  ] as never);
  ```
  In the helper `boot`, `be.seed(p, nesRom());` (`:70`) becomes `be.seed(p, toneRom());`. Retitle `"one NES stages at
  its own node and at the cart node it drives"` to `"one fixture system stages at its own node and at the cart node it
  drives"` and boot `["/roms/one.rpfix"]`; retitle `"with two NES systems the second stages at its own node only, and
  the first still drives the cart"` to `"with two fixture systems ..."`, boot `["/roms/first.rpfix",
  "/roms/second.rpfix"]`, comment `// The cart belongs to the first fixture system in slot order: the second must not
  reach it.`; in `"a system that opts out of the cart stages at its own node only"` boot `["/roms/optout.rpfix"]` and
  the opt-out becomes `stores.project.systems.setRoleConfig(id, "consolefix", { driveRealCart: false });`.
- [ ] **Step 5: Check, run, Gate P.**
  ```sh
  grep -n "nesRom\|smsRom\|ggRom\|gbaRom\|\"mesen\"\|sys-nes-" packages/retroplug/test/menu/{launchpad,lsdj-assets,trackfix,leaves,ui-host-staging}.test.ts
  pnpm test menu/launchpad && pnpm test menu/lsdj-assets && pnpm test menu/trackfix && pnpm test menu/leaves && pnpm test menu/ui-host-staging
  ```
  Expected: the grep prints nothing; all five pass. Then Gate P: exit 0.
- [ ] **Step 6: Commit.**
  ```sh
  git add packages/retroplug/test/menu/launchpad.test.ts packages/retroplug/test/menu/lsdj-assets.test.ts \
    packages/retroplug/test/menu/trackfix.test.ts packages/retroplug/test/menu/leaves.test.ts \
    packages/retroplug/test/menu/ui-host-staging.test.ts
  git commit -m "test(menu): negative controls on the Game Boy; pins, links, batteries, cards and staging on the fixture"
  ```

## Task 11: The recorded menus: Mesen's instance menus leave, the N8's ride the stub

**Files:**
- Modify: `test/menu/recorded-cases.ts` (imports `:29`, header `:3`, `segaRom` `:155-162`, the cases below),
  `test/menu/recorded-trees.test.ts` (first line, `:2`, a new case), `test/menu/recorded-matrix.json`

The matrix keys records by case name; the test reads only `CASES`, so a deleted or renamed case's record would stay
in the file unread. Those keys are removed by a node one-liner (the one sanctioned data rewrite of this task), and a
new case holds the keys to the cases from now on. Because `recorded-trees.test.ts` imports the stub, it is bundled
against the desktop product, so the N8 cases' dialogs lose `*.gba *.sms *.gg` here, once.

| Case | Becomes |
|---|---|
| `gba`, `nes`, `sms`, `gg`, `hand-nes` | deleted (Mesen's own instance menus: Appendix A) |
| `nes-n8`, `start-n8`, `standalone-start` | the same names on `stubNesRom()` (N8 subjects) |
| `nes-launchpad` | `gb-launchpad`, on `gbRom()` at `/roms/g.gb` |
| `nes-multi` | `fixture-multi`, two `toneRom()` systems at `/roms/a.rpfix`, `/roms/b.rpfix` |
| `hand-controller`, `standalone-instance`, `standalone-scan` | the same names on `gbRom()` at `/roms/g.gb` |

- [ ] **Step 1: `recorded-cases.ts`.** Replace the import (`:29`)
  `import { gbRom, gbRomBattery, gbaRom, lsdjRom, nesRom } from "../systems/fixtures";` with
  ```ts
  import { gbRom, gbRomBattery, lsdjRom, toneRom } from "../systems/fixtures";
  import { stubNesRom } from "../_stubNes";
  ```
  Delete the `segaRom` helper (`:155-162`). In the header (`:3`), "each console" becomes "the Game Boy, the fixture
  console and test/_stubNes.ts's NES (for the N8)". Then, in `CASES`:
  - Delete `{ name: "gba", menu: "instance", build: (be, s) => void add(be, s, "/roms/g.gba", gbaRom()) }`, the `nes`
    case (`add(be, s, "/roms/g.nes", nesRom())`), the `sms` case (`segaRom(4)`), the `gg` case (`segaRom(6)`) and the
    `hand-nes` case (`adoptHandEdited(be, s, "/roms/h.nes", nesRom(), "mesen", { region: "no-such-region", ... })`).
  - In `nes-n8`, `start-n8` and `standalone-start`, replace `nesRom()` with `stubNesRom()` (the paths stay `.nes`).
  - Replace the `nes-launchpad` case with
    ```ts
    { name: "gb-launchpad", menu: "instance", launchpad: true, build: (be, s) => { add(be, s, "/roms/g.gb", gbRom()); launchpadProject(s, "lsdj-midimap"); } },
    ```
    keeping the surrounding layout (one case a line, as the file has it).
  - Replace the `nes-multi` case with
    ```ts
    { name: "fixture-multi", menu: "instance", build: (be, s) => { add(be, s, "/roms/a.rpfix", toneRom()); add(be, s, "/roms/b.rpfix", toneRom()); } },
    ```
  - In `hand-controller`, `standalone-instance` and `standalone-scan`, replace `add(be, s, "/roms/g.nes", nesRom())`
    with `add(be, s, "/roms/g.gb", gbRom())`.
  Do not commit the consolefix ui half in this file: it would move every fixture case's record.
- [ ] **Step 2: `recorded-trees.test.ts`.** Insert `// @rp-test-product desktop` as the first line, and after the
  imports add `import "../_stubNes";`. In the header (`:2`), "every console" becomes "the Game Boy, the fixture console
  and the stub NES". After the `updateCases` block and before `for (const c of CASES)` add:
  ```ts
  test("the matrix records exactly the cases this file builds", () => {
    // A case renamed or deleted leaves its record behind, which no comparison reads: the keys and the cases must match.
    expect(Object.keys(recorded as unknown as RecordedMatrix).sort()).toEqual(CASES.map((c) => c.name).sort());
  });
  ```
- [ ] **Step 3: Remove the departed cases' records.**
  ```sh
  node -e 'const fs=require("fs");const p="packages/retroplug/test/menu/recorded-matrix.json";const m=JSON.parse(fs.readFileSync(p,"utf8"));for(const k of ["gba","nes","sms","gg","hand-nes","nes-launchpad","nes-multi"]){if(!(k in m))throw new Error("no record "+k);delete m[k];}fs.writeFileSync(p,JSON.stringify(m,null,1)+"\n");'
  ```
  Expected: exit 0, and `git diff --stat` shows only deletions in `recorded-matrix.json`.
- [ ] **Step 4: See which records move.**
  ```sh
  pnpm test menu/recorded-trees 2>&1 | grep -E "^not ok|FAILED"
  ```
  Expected: the failing cases are a subset of `nes-n8, start-n8, standalone-start, gb-launchpad, fixture-multi,
  hand-controller, standalone-instance, standalone-scan` and the new keys case (it fails until the two renamed cases
  are recorded). Any other case failing means the desktop bundle moved a record this plan did not expect: stop and
  report the case and its diff.
- [ ] **Step 5: Re-record exactly those cases.**
  ```sh
  RP_MENU_MATRIX_UPDATE=nes-n8,start-n8,standalone-start,gb-launchpad,fixture-multi,hand-controller,standalone-instance,standalone-scan pnpm test menu/recorded-trees
  pnpm test menu/recorded-trees
  ```
  Expected: the update run writes the file (it fails the rewritten cases, as its header says); the plain run passes.
  `git diff packages/retroplug/test/menu/recorded-matrix.json` touches only those eight keys and the seven deleted ones:
  in `nes-n8`, `start-n8` and `standalone-start` the `sys-nes-*` rows and the NES pins rows go and the `n8-load-rom`
  dialog patterns lose `*.gba *.sms *.gg`; in the GB cases the NES rows become the Game Boy's.
- [ ] **Step 6: Gate P, commit.** Run Gate P (exit 0), then:
  ```sh
  git add packages/retroplug/test/menu/recorded-cases.ts packages/retroplug/test/menu/recorded-trees.test.ts \
    packages/retroplug/test/menu/recorded-matrix.json
  git commit -m "test(menu): recorded menus keep the shell's cases; the N8's ride the stub nes, Mesen's own leave"
  ```

## Task 12: The N8 card rows, the headless devices case and the services ride the stub

**Files:**
- Modify: `test/menu/n8-sd-ops.test.ts` (first line, `:16`, every `nesRom()`, `:264`, `:434-439`),
  `test/menu/headless-model.test.ts` (first line, `:20`, `:350`), `test/services.test.ts` (first line, `:19`,
  `:21-28`, `:81`)

These are RetroPlug-owned N8 subjects: they need a system on platform `nes`, which only the stub gives once Mesen
leaves. Each file imports the stub and is bundled against the desktop product.

- [ ] **Step 1: `n8-sd-ops.test.ts`.** Insert `// @rp-test-product desktop` as the first line. Replace
  `import { nesRom, gbRom } from "../systems/fixtures";` with `import { gbRom } from "../systems/fixtures";` and
  `import { stubNesRom } from "../_stubNes";`. Replace every `nesRom()` with `stubNesRom()` (`:52` in `n8Submenu`,
  `:123`, `:251`, `:252`, `:256`, `:392`), keeping the `.nes` paths; `romPatterns()`' `*.nes` (`:127-128`) now comes
  from the stub's extension and stays. In `"a handover to another NES keeps the ROM this runtime booted on the card"`,
  `:264` becomes `stores.project.systems.setRoleConfig(a, "stubnes", { driveRealCart: false });`. In `"the expansion
  volume is NOT an N8 row: the driven cart's node carries it from the system's knob"`, replace
  ```ts
      stores.project.systems.setRoleConfig(id, "mesen", { expansionVolume: 50 });
  ```
  with
  ```ts
      stores.project.systems.setRoleConfig(id, "stubnes", { expansionVolume: 50 });
  ```
  and replace
  ```ts
      stores.project.systems.setRoleConfig(id, "mesen", { region: "pal" });
  ```
  with
  ```ts
      // A document-moving edit (a second system, which drives no cart) publishes the next document.
      be.seed("/roms/b.gb", gbRom());
      stores.project.systems.addSystem("/roms/b.gb");
  ```
  and update the comment above (`"(a settings edit publishes one here)"`) to "(adding a system publishes one here)".
- [ ] **Step 2: `headless-model.test.ts`.** Insert `// @rp-test-product desktop` as the first line. Replace
  `import { nesRom } from "../systems/fixtures";` with `import { stubNesRom } from "../_stubNes";`. In `"the model
  reaches no N8 or Launchpad client while it builds and runs the menu"`, `be.seed("/roms/devices.nes", nesRom());`
  (`:350`) becomes `be.seed("/roms/devices.nes", stubNesRom());`. With the stub the N8's cart is placed, so the "no
  probe" assertion has a cart to not probe.
- [ ] **Step 3: `services.test.ts`.** Insert `// @rp-test-product desktop` as the first line. Replace
  `import { nesRom } from "./systems/fixtures";` with `import { gbRom } from "./systems/fixtures";` and
  `import { stubNesRom } from "./_stubNes";`. Replace the helper `rig` (`:21-28`) with:
  ```ts
  /** A full UI host over a mock store graph with one system: a Game Boy, or with `drivesCart` the stub NES, which drives
   *  the N8 cart. */
  function rig(drivesCart = false): { stores: AppStores; host: UiHost } {
    const be = new MockBackend("/cfg");
    const stores = composeAppStores({ backend: be });
    const path = drivesCart ? "/roms/a.nes" : "/roms/a.gb";
    be.seed(path, drivesCart ? stubNesRom() : gbRom());
    stores.project.systems.addSystem(path);
    const host = createUiHost(stores, { views: { open: () => {} }, beginImport: () => {} });
    return { stores, host };
  }
  ```
  (keep the `createUiHost` arguments the current helper passes, if they differ from these). In `"the N8 card poll
  repaints only when the job's snapshot moves, and a job does move it"`, `:81` becomes `const { host } = rig(true);`.
  Every other case keeps `rig()` (the Launchpad cases at `:121,140,169` and the generic ones at `:249,263,277`).
- [ ] **Step 4: Run, Gate P.** `pnpm test menu/n8-sd-ops && pnpm test menu/headless-model && pnpm test services`,
  then Gate P. Expected: exit 0.
- [ ] **Step 5: Commit.**
  ```sh
  git add packages/retroplug/test/menu/n8-sd-ops.test.ts packages/retroplug/test/menu/headless-model.test.ts \
    packages/retroplug/test/services.test.ts
  git commit -m "test(n8): the card rows, the headless devices case and the card poll ride the stub nes"
  ```

## Task 13: buildGraph's wiring tables move onto the fixture, the N8 pipeline onto the stub

**Files:**
- Modify: `test/graph/build-graph.test.ts` (first line, header `:9`, imports, helpers `:41-43`, `:269`, `:627-636`, the
  cases below), `test/graph/build-graph-inserts.test.ts` (imports, `nes` helper `:27-37`, two cases),
  `test/graph/engine-graph.test.ts` (imports, `nes` helper `:23`, its uses)

`build-graph.test.ts` commits the fixture's real cart for its bundle (as `build-graph-role-goldens.test.ts` does), so a
configless fixture system drives `rp.consolefix.cart`, and imports the stub for the four N8 pipeline cases. The other
two files lacked `_trackfix`, without which a fixture system has no descriptor (no tap, no split).

- [ ] **Step 1: `build-graph.test.ts`, the file's frame.** Insert `// @rp-test-product desktop` as the first line. In
  the header (`:9`) "a NES's expansion volume as params" becomes "a console's config params (the fixture's level and
  expansion volume) as params". After `import "../_trackfix";` add:
  ```ts
  import "../_stubNes";
  import { commitContributions } from "../../src/contributions/registry";
  import { realCartsRegistry } from "../../src/contributions/consoleRegistries";
  ```
  Replace the `nes` helper (`:41-43`, `const nes = (id: number, exportMode = 0, pipeline: ProtocolRole[] = []):
  GraphSystem => ({ ... });`) with:
  ```ts
  const tone = (id: number, exportMode = 0, pipeline: ProtocolRole[] = []): GraphSystem => ({
    id, platform: "fixture", type: "rp.consolefix.tone", linkGroup: 0, exportMode, resources: { rom: id }, romName: `rom${id}`, pipeline,
  });
  // The N8 pipeline's subject only: a NES no core runs (test/_stubNes.ts), so the n8 package's role, node and cart are
  // live.
  const stubNes = (id: number, pipeline: ProtocolRole[] = []): GraphSystem => ({
    id, platform: "nes", type: "rp.stubnes.nes", linkGroup: 0, exportMode: 0, resources: { rom: id }, romName: `rom${id}`, pipeline,
  });
  // The fixture's real cart, which no shipped half registers (as build-graph-role-goldens.test.ts commits it).
  const FIXTURE_CART_NODE = "rp.consolefix.cart";
  commitContributions([
    { registry: realCartsRegistry, pkg: "consolefix", items: [{ platform: "fixture", cartNode: FIXTURE_CART_NODE }] },
  ] as never);
  ```
  Delete the `sms` helper (`:269`) and the `gba` helper (`:633`). After `const N8 = role("nes-n8-midi");` add
  `const CFX = role("consolefix-midi");`. Replace
  `const coreConfig = (kind: "sameboy" | "mesen", over: Record<string, unknown> = {}): Record<string, unknown> =>` with
  `const coreConfig = (kind: "sameboy" | "consolefix", over: Record<string, unknown> = {}): Record<string, unknown> =>`
  and its comment's "(@retroplug/sameboy, @retroplug/mesen)" with "(@retroplug/sameboy, the fixture console's)". Replace
  `NES_CONSTRUCT` (`:634-636`) with:
  ```ts
  // Every construct-time field of a fixture node at its default (sdRoot's fallback is undefined, so a configless node
  // carries none): buildGraph writes them all, so a document never depends on whether a stored config held one.
  const TONE_CONSTRUCT = { layout: "mix" };
  ```
- [ ] **Step 2: `build-graph.test.ts`, the cases.** By title (the expected values follow from `TONE`'s streams: mode
  1 `voice.a`, `voice.b`; mode 2 adds `voice.ref`; mode 3 `channels.a` to `channels.e`; pins tap mode 1, channels 3):
  - `"Stereo sums every system into one pair, in slot order"`: `built([gb(1), nes(2), gb(3)])` becomes
    `built([gb(1), tone(2), gb(3)])`.
  - `"a system node names its core by its system id, and a Game Boy's its capture"`: the NES line becomes
    ``expect(built([tone(5)]).node("sys-5")).toEqual({ id: "sys-5", type: "rp.consolefix.tone", settings: { system: 5,
    rom: "res:5", romName: "rom5", ...TONE_CONSTRUCT } });``.
  - `"only Game Boys link: a link group on any other system is ignored"`: `const other: GraphSystem = { ...tone(2),
    linkGroup: 1 };`.
  - `"a single NES splits into channels, pins, or pins on pairs"`: retitle it `"a single fixture console splits into
    channels, pins, or pins on pairs"` and replace its body with:
    ```ts
      const channels = built([tone(1)], "channelSplit", multi(8));
      expect(channels.lane(0)).toEqual(["sys-1.channels.a"]);
      expect(channels.lane(4)).toEqual(["sys-1.channels.e"]);
      expect(channels.lane(5)).toEqual([]);
      const pins = built([tone(1)], "pinSplit", multi(8));
      expect(pins.lane(0)).toEqual(["sys-1.voice.a"]);
      expect(pins.lane(1)).toEqual(["sys-1.voice.b"]);
      expect(pins.lane(2)).toEqual([]);
      const pairs = built([tone(1)], "stereoPinSplit", multi(8));
      expect(pairs.lane(2)).toEqual(["sys-1.voice.b"]); // each pin mirrored onto both lanes of its pair
      expect(pairs.lane(3)).toEqual(["sys-1.voice.b"]);
      // Too narrow for its lanes (two pins on pairs need 4): the mix feeds the host as in Stereo (the tap is still armed,
      // the narrow-host defect).
      expect(built([tone(1)], "stereoPinSplit", multi(3)).lane(0)).toEqual(["split-1.out1"]);
      // Two systems: every split renders as Stereo.
      expect(built([tone(1), gb(2)], "channelSplit", multi(8)).lane(0)).toEqual(["split-1.out1", "split-2.out1"]);
    ```
  - `"every host lane of a lone NES is fed as the split routers fed it"`: retitle it `"... of a lone fixture console
    ..."`; the system is `tone(1)` and the expectations become
    ```ts
      expect(lanes("channelSplit")).toEqual([
        ["sys-1.channels.a"], ["sys-1.channels.b"], ["sys-1.channels.c"], ["sys-1.channels.d"],
        ["sys-1.channels.e"], [], [], [],
      ]);
      expect(lanes("pinSplit")).toEqual([["sys-1.voice.a"], ["sys-1.voice.b"], [], [], [], [], [], []]);
      expect(lanes("stereoPinSplit")).toEqual([
        ["sys-1.voice.a"], ["sys-1.voice.a"], ["sys-1.voice.b"], ["sys-1.voice.b"], [], [], [], [],
      ]);
    ```
  - `"PerSystem and PerChannel lay the shapes the render calls want"`: `built([gb(1), tone(2)], "stereo", { kind:
    "perSystem" })` with its expectations unchanged, then
    ```ts
      // ChannelSplit arms the lone console's five channels, and PerChannel lays the armed streams.
      const perChannel = built([tone(2)], "channelSplit", { kind: "perChannel" });
      expect(perChannel.from("out.out.1")).toBe("sys-2.channels.a");
      expect(perChannel.from("out.out.9")).toBe("sys-2.channels.e");
      expect(perChannel.buses).toEqual(Array(10).fill(1));
      // With no arm, the streams are the ones the core was built with (splitRef: three voices).
      expect(built([tone(2, 2)], "stereo", { kind: "perChannel" }).buses).toEqual(Array(6).fill(1));
    ```
  - `"the tap is armed for a lone NES under a split routing, and for nothing else"`: retitle it `"... for a lone
    console ..."`; every `nes(5)` becomes `tone(5)` and `[nes(5), nes(6)]` becomes `[tone(5), tone(6)]`; the expected
    arms are unchanged.
  - The four N8 pipeline cases, `"each type buildGraph places is the id its node module registers"`, `"the script
    nodes that feed the systems go before them, in slot then pipeline order, and LSDj's decoder after them"`, `"the
    routing fans the host's MIDI out to the systems in slot order, into each node that reads it"` and `"each protocol
    node feeds its system's inputs of the same name, and a system with none has no input wired"`: every
    `nes(2, 0, [N8, TRACKFIX])` becomes `stubNes(2, [N8, TRACKFIX])`, and every `sms(n, [TRACKFIX_B])` becomes
    `tone(n, 0, [TRACKFIX_B])`; the expectations are unchanged (`cart-2` in the node order is now the N8's cart,
    live through the stub; no `tone` stands before slot 2, so the stub's system is the first that drives a cart).
  - `"LSDj's decoder is placed only on a Game Boy, the one system with a serial out to decode"`:
    `nes(4, 0, [LSDJ("midiOut")])` becomes `tone(4, 0, [LSDJ("midiOut")])`.
  - `"the cart node is the first NES in slot order that drives one, fanned out from what feeds its core"`: retitle it
    `"the cart node is the first system in slot order that drives one, fanned out from what feeds its core"` and
    replace its NES lines with:
    ```ts
      const g = built([gb(1), tone(9, 0, [CFX, TRACKFIX]), tone(3, 0, [CFX])]);
      expect(g.node("cart-9")).toEqual({ id: "cart-9", type: FIXTURE_CART_NODE });
      expect(g.into("cart-9.midi")).toEqual(["sys-9/consolefix-midi.midi"]);
      expect(g.into("cart-9.bytes")).toEqual(["sys-9/trackfix-sync.bytes"]);
      expect(g.into("sys-9.midi")).toEqual(["sys-9/consolefix-midi.midi"]);
      expect(g.into("sys-9.bytes")).toEqual(["sys-9/trackfix-sync.bytes"]);
      expect(built([tone(4, 0, [CFX])]).into("cart-4.bytes")).toEqual([]);
      expect(built([tone(4)]).document.wires.some((w) => w.to.startsWith("cart-"))).toBe(false);
    ```
    keeping its Game Boy-only and empty lines.
  - `"two NESes that both drive a cart still give one cart node, the first in slot order"`: retitle it `"two systems
    that both drive a cart ..."`; the systems become `[tone(4, 0, [CFX]), tone(7, 0, [CFX])]` and `:496` becomes
    `expect(g.into("sys-7.midi")).toEqual(["sys-7/consolefix-midi.midi"]);`.
  - `"a platform with no registered cart has nothing to opt out of, so it drives one"`: its expectations become
    ```ts
      expect(drivesRealCartOf({ driveRealCart: false }, "gb")).toBe(true);
      expect(drivesRealCartOf({}, "gb")).toBe(true);
      expect(drivesRealCartOf(undefined, "gb")).toBe(true);
      expect(drivesRealCartOf({ driveRealCart: false }, "fixture")).toBe(false);
      expect(drivesRealCartOf({ driveRealCart: false })).toBe(false);
      expect(drivesRealCartOf({ driveRealCart: true }, "fixture")).toBe(true);
    ```
    with its comment reading "The Game Boy registers no cart, so the fixture's opt-out field drives one on a GB".
  - `"a cart node carries the system's expansion volume param, the same value its emulated node gets"`:
    ```ts
      const withKnob = (volume: number) => built([{ ...tone(2, 0, [CFX]), coreConfig: { expansionVolume: volume } }]);
      expect(withKnob(40).node("cart-2")?.params).toEqual({ expansionVolume: 40 });
      expect(withKnob(40).node("sys-2")?.params).toEqual({ expansionVolume: 40 });
      expect(built([tone(2, 0, [CFX])]).node("cart-2")?.params).toBe(undefined);
    ```
  - `"each system node's settings carry its core config's setting fields, and its params its gain and a NES's
    expansion volume"`: retitle it `"... and its params its gain and its console's config params"`; replace the
    `mesen` config and the NES, GBA and SMS rows with:
    ```ts
      const fixture = coreConfig("consolefix", { transpose: -3, layout: "voices", level: 150, expansionVolume: 40, sdRoot: "/sd" });
      const g = built([
        { ...gb(1), coreConfig: sameboy, gainDb: -6 },
        { ...tone(2), coreConfig: fixture, gainDb: 3 },
        { ...gb(3), coreConfig: fixture, gainDb: -1.5 }, // another console's config reaches none of its fields
      ]);
    ```
    keep the `sys-1` expectation, and replace the NES/GBA/SMS expectations and the export-mode check with:
    ```ts
      expect(g.node("sys-2")).toEqual({
        id: "sys-2", type: "rp.consolefix.tone",
        settings: { system: 2, rom: "res:2", romName: "rom2", transpose: -3, layout: "voices", sdRoot: "/sd" },
        params: { gain: 3, level: 150, expansionVolume: 40 },
      });
      expect(g.node("sys-3")).toEqual({
        id: "sys-3", type: "rp.sameboy.gb", settings: { system: 3, rom: "res:3", romName: "rom3", serialOutCapture: "off" },
        params: { gain: -1.5 },
      });
      const exportLabel = "splitRef";
      const configured = { ...tone(2, 2), coreConfig: coreConfig("consolefix", { layout: exportLabel }) };
      expect(exportModeOf(configured.type, configured.coreConfig)).toBe(configured.exportMode);
      expect(built([configured]).node("sys-2")?.settings?.layout).toBe(exportLabel);
    ```
  - `"a system with no core config carries its construct-time fields at their defaults, and no knob or param"`:
    ```ts
      const g = built([gb(1), tone(2)]);
      for (const id of [1, 2]) expect(g.node(`sys-${id}`)?.params, `sys-${id}`).toBe(undefined);
      expect(g.node("sys-2")?.settings).toEqual({ system: 2, rom: "res:2", romName: "rom2", ...TONE_CONSTRUCT });
      expect(built([{ ...tone(2), coreConfig: { transpose: 5 } }]).node("sys-2")).toEqual({
        id: "sys-2", type: "rp.consolefix.tone",
        settings: { system: 2, rom: "res:2", romName: "rom2", transpose: 5, ...TONE_CONSTRUCT },
      });
    ```
    (the SMS `enableFm` line is deleted: Appendix A).
  - `"a knob the node would refuse is left out, so one stored config cannot refuse every system's document"`: the
    systems become `{ ...tone(2), coreConfig: { transpose: 12, layout: "stereo", level: "150", expansionVolume: "40" },
    gainDb: 999 }` and `{ ...tone(3), coreConfig: { transpose: 2.5 } }`, and the expectations
    ```ts
      expect(g.node("sys-2")).toEqual({ id: "sys-2", type: "rp.consolefix.tone", settings: { system: 2, rom: "res:2", romName: "rom2", transpose: 12, ...TONE_CONSTRUCT }, params: { gain: 999 } });
      expect(g.node("sys-3")).toEqual({ id: "sys-3", type: "rp.consolefix.tone", settings: { system: 3, rom: "res:3", romName: "rom3", ...TONE_CONSTRUCT } });
    ```
  - `"a Game Boy captures its serial out for the mode its lsdj-sync node runs: ..."`: `:710` becomes
    `expect(built([tone(2, 0, [CFX])]).node("sys-2")?.settings?.serialOutCapture).toBe(undefined);`.
  - `"a split and the NES tap need one slot, not one live system; ..."` (retitle "... and the tap ...") and `"a
    reordered slot list is ignored; one-per-instance lanes and the per-channel shape count slots"`:
    `systems: [tone(3)]`; assertions unchanged.
- [ ] **Step 3: `build-graph-inserts.test.ts`.** Add `import "../_trackfix";`. Rename the `nes` helper (`:27-37`) to
  `tone` with `platform: "fixture", type: "rp.consolefix.tone"` (its shape otherwise unchanged). In `"a split that
  fell back places the insert; a valid split and perChannel do not"`: `build([tone(1, [ring()]), tone(2)],
  "channelSplit", multi(16))`, `build([tone(1, [ring()])], "channelSplit", multi(16))`, `build([tone(1, [ring()])],
  "stereo", { kind: "perChannel" })`. In `"a split with no room, or a pin split on a console without pins, falls back
  and places the insert"`: `build([tone(1, [ring()])], "channelSplit", multi(2))`. Assertions unchanged.
- [ ] **Step 4: `engine-graph.test.ts`.** Add `import "../_trackfix";`. The helper (`:23`) becomes
  ``const tone = (id: number): GraphSystem => ({ id, platform: "fixture", type: "rp.consolefix.tone", linkGroup: 0,
  exportMode: 0, resources: { rom: id }, romName: `rom${id}`, pipeline: [] });``; every `nes(4)` becomes `tone(4)` and
  `[nes(4), nes(5)]` becomes `[tone(4), tone(5)]` (`:89-92, 139-148, 155-162, 169, 303-315`); the arms (`{ id: 4,
  mode: 1 }` for pinSplit, `{ id: 4, mode: 3 }` for channelSplit) are unchanged; retitle `"a shape change does not
  re-arm a lone NES's tap..."` to `"... a lone console's tap..."`.
- [ ] **Step 5: Check, run, Gate P.**
  ```sh
  grep -n "rp\.mesen\|\bnes(\|\bsms(\|\bgba(\|NES_CONSTRUCT\|\"mesen\"" packages/retroplug/test/graph/build-graph.test.ts packages/retroplug/test/graph/build-graph-inserts.test.ts packages/retroplug/test/graph/engine-graph.test.ts
  pnpm test graph/build-graph && pnpm test graph/build-graph-inserts && pnpm test graph/engine-graph
  ```
  Expected: the grep prints nothing (`stubNes(` is not matched); all three pass. Then Gate P: exit 0.
- [ ] **Step 6: Commit.**
  ```sh
  git add packages/retroplug/test/graph/build-graph.test.ts packages/retroplug/test/graph/build-graph-inserts.test.ts \
    packages/retroplug/test/graph/engine-graph.test.ts
  git commit -m "test(graph): wiring tables on the fixture console and its cart, the N8 pipeline on the stub nes"
  ```

## Task 14: build-graph.json's NES rows move onto the fixture console

**Files:**
- Modify: `test/graph/build-graph-goldens.test.ts` (header `:22-24`, the count `:44`, a recorder),
  `test/graph/golden/build-graph.json`
- Modify (comments only): `packages/native/test/engine-graph/BuildGraphGoldens.test.cpp:5-10,13-14`
- Create (untracked): `.superpowers/mesen-extraction/scripts/retarget-build-graph.mjs`,
  `.superpowers/mesen-extraction/scripts/compare-goldens.mjs`

420 of the 840 rows name `rp.mesen.*` (and, being driven, an `rp.n8.nes` cart): the sets `nes`, `nes-built-pins`,
`nes-built-pins-ref`, `nes-built-channels`, `gb-nes`, `lone-nes-id-4`, and the NES, GBA and SMS systems of
`two-link-groups`, `group-of-one`, `nine-mixed` and `sparse-ids`. No NES model there carries an `expansionVolume`, so
the cart column is the bare `{"id":"cart-<id>","type":"rp.n8.nes"}` node. The rows move onto the fixture console in
the layout their export mode named (0 `mix`, 1 `split`, 2 `splitRef`, 3 `voices`). This file commits no fixture cart,
so the moved rows place none (the cart's fan-out is the role goldens' `fixture/real-cart` row), which is also what
`BuildGraphGoldens.test.cpp` requires of this file (`CHECK(goldens.carts == 0)`). `nes` and `nes-built-pins` are
dropped rather than moved: `fixture` and `fixture-built-split` already are those shapes on the fixture console (they
differ from a moved row only in the `romName` string). The file has no recorder today (its header says a change is
rewritten by a script mapping each model through buildGraph); this task adds one, as the role goldens have, so the
documents are buildGraph's own and the next change is a re-record.

- [ ] **Step 1: The recorder.** In `build-graph-goldens.test.ts`, after the imports add:
  ```ts
  declare const tjs: { env: Record<string, string | undefined>; writeFile(path: string, data: string): Promise<void> };

  const GOLDEN_PATH = "test/graph/golden/build-graph.json";

  /** The file as buildGraph builds it from the recorded models, laid out as build-graph-roles.json is: each distinct
   *  document once, in the order the cases first build it, one to a line, then the cases, one to a line, each naming
   *  its document by index. */
  function record(cases: readonly GoldenCase[]): string {
    const documents: string[] = [];
    const out = cases.map(({ name, model }) => {
      const built = buildGraph(model);
      const doc = canonicalJson(built.document);
      let index = documents.indexOf(doc);
      if (index < 0) index = documents.push(doc) - 1;
      return { name, model, document: index, slots: built.slots, tapArm: built.tapArm };
    });
    return `{"documents":[\n${documents.join(",\n")}\n],"cases":[\n${out.map((c) => canonicalJson(c)).join(",\n")}\n]}\n`;
  }
  ```
  (place it after the `interface GoldenCase` and `const goldens` declarations so both are in scope), and make the
  case `"buildGraph builds the translator's document, slots and tap for every golden model"` async with, as its first
  lines:
  ```ts
    if (tjs.env.RP_GOLDEN_UPDATE === "1") {
      await tjs.writeFile(GOLDEN_PATH, record(goldens.cases));
      console.log(`# recorded ${goldens.cases.length} cases into ${GOLDEN_PATH}`);
      return;
    }
  ```
  Change `expect(goldens.cases.length).toBe(840);` to `expect(goldens.cases.length).toBe(756);`.
- [ ] **Step 2: The header.** Replace
  ```ts
  // The 84 rows of the old gba and sms sets now ride the fixture console (rp.consolefix.tone): fixture/ built in `mix`
  // and fixture-built-split/ built in `split`, so its split routings carry tap arms with no cart behind them. The
  // 420 NES rows stay on Mesen, with a cart, until part 6.
  ```
  with
  ```ts
  // The 84 rows of the old gba and sms sets ride the fixture console (rp.consolefix.tone): fixture/ built in `mix` and
  // fixture-built-split/ built in `split`, so its split routings carry tap arms with no cart behind them. The NES rows
  // followed when Mesen left RetroPlug (docs/mesen-out-design.md): nes/ and nes-built-pins/ went (fixture/ and
  // fixture-built-split/ are their shapes), nes-built-pins-ref/ and nes-built-channels/ became fixture-built-split-ref/
  // and fixture-built-voices/, gb-nes/ and lone-nes-id-4/ became gb-fixture/ and lone-fixture-id-4/, and every other
  // set's NES, GBA and Master System is a fixture console in the layout its export mode named. No fixture cart is
  // registered here, so no row places a cart: the cart's fan-out is build-graph-roles.json's (fixture/real-cart).
  // Since then buildGraph records this file: RP_GOLDEN_UPDATE=1 pnpm test graph/build-graph-goldens writes it from the
  // recorded models.
  ```
- [ ] **Step 3: The model rewrite script.** Create `.superpowers/mesen-extraction/scripts/retarget-build-graph.mjs`:
  ```js
  // Rewrites packages/retroplug/test/graph/golden/build-graph.json's case models: every rp.mesen.* system becomes a
  // fixture console in the layout its export mode named, the two NES sets the fixture sets already are go, and the sets
  // that named a NES are renamed. The documents, slots and tap arms are left for the test's recorder to rebuild.
  import { readFileSync, writeFileSync } from "node:fs";

  const path = "packages/retroplug/test/graph/golden/build-graph.json";
  const golden = JSON.parse(readFileSync(path, "utf8"));
  const LAYOUTS = ["mix", "split", "splitRef", "voices"];
  const DROPPED = new Set(["nes", "nes-built-pins"]);
  const RENAMED = {
    "nes-built-pins-ref": "fixture-built-split-ref",
    "nes-built-channels": "fixture-built-voices",
    "gb-nes": "gb-fixture",
    "lone-nes-id-4": "lone-fixture-id-4",
  };
  const TONE_ROM = new Set(["nes-built-pins-ref", "nes-built-channels"]);
  const cases = [];
  for (const c of golden.cases) {
    const [set, ...rest] = c.name.split("/");
    if (DROPPED.has(set)) continue;
    const systems = c.model.systems.map((s) => {
      if (!s.type.startsWith("rp.mesen.")) return s;
      const { coreConfig: _old, ...keep } = s;
      return {
        ...keep,
        type: "rp.consolefix.tone",
        platform: "fixture",
        coreConfig: { layout: LAYOUTS[s.exportMode] },
        ...(TONE_ROM.has(set) ? { romName: "tone" } : {}),
      };
    });
    cases.push({ ...c, name: [RENAMED[set] ?? set, ...rest].join("/"), model: { ...c.model, systems } });
  }
  writeFileSync(path, JSON.stringify({ documents: golden.documents, cases }));
  console.log(`${golden.cases.length} cases in, ${cases.length} out`);
  ```
  And `.superpowers/mesen-extraction/scripts/compare-goldens.mjs`:
  ```js
  // Compares a re-recorded golden with HEAD's, case by case: which cases kept their name but resolve to another model,
  // document, slots or tap, and which sets left or arrived. Usage: node compare-goldens.mjs <path in the repo>
  import { readFileSync } from "node:fs";
  import { execFileSync } from "node:child_process";

  const path = process.argv[2];
  const before = JSON.parse(execFileSync("git", ["show", `HEAD:${path}`], { encoding: "utf8" }));
  const after = JSON.parse(readFileSync(path, "utf8"));
  const resolved = (g) =>
    new Map(g.cases.map((c) => [c.name, JSON.stringify([c.model, g.documents[c.document], c.slots, c.tapArm])]));
  const b = resolved(before);
  const a = resolved(after);
  const changed = [...a.keys()].filter((n) => b.has(n) && b.get(n) !== a.get(n)).sort();
  const gone = [...b.keys()].filter((n) => !a.has(n)).sort();
  const added = [...a.keys()].filter((n) => !b.has(n)).sort();
  const sets = (names) => [...new Set(names.map((n) => n.split("/")[0]))].sort();
  const listed = (names) => (names.length <= 40 ? names : `${names.length} cases`);
  console.log(JSON.stringify({
    changedSets: sets(changed), goneSets: sets(gone), addedSets: sets(added),
    changed: listed(changed), gone: listed(gone), added: listed(added),
  }, null, 1));
  ```
- [ ] **Step 4: Rewrite the models, then record.**
  ```sh
  node .superpowers/mesen-extraction/scripts/retarget-build-graph.mjs
  RP_GOLDEN_UPDATE=1 pnpm test graph/build-graph-goldens
  pnpm test graph/build-graph-goldens
  node .superpowers/mesen-extraction/scripts/compare-goldens.mjs packages/retroplug/test/graph/golden/build-graph.json
  grep -c "rp.mesen\|rp.n8.nes" packages/retroplug/test/graph/golden/build-graph.json
  ```
  Expected: `840 cases in, 756 out`; the update run prints `# recorded 756 cases`; the plain run passes; the compare
  prints `changedSets` `["group-of-one","nine-mixed","sparse-ids","two-link-groups"]` with `changed` `168 cases`,
  `goneSets` `["gb-nes","lone-nes-id-4","nes","nes-built-channels","nes-built-pins","nes-built-pins-ref"]` with
  `gone` `252 cases`, and `addedSets` `["fixture-built-split-ref","fixture-built-voices","gb-fixture",
  "lone-fixture-id-4"]` with `added` `168 cases`; the grep prints `0`. Any other set in `changedSets` means a row that
  should not move moved: stop and report.
- [ ] **Step 5: The engine-graph binary's comments.** In `BuildGraphGoldens.test.cpp`'s header, "a NES's ten channels"
  becomes "the fixture console's five channels", "the N8 cart\n// node" becomes "the fixture cart\n// node", and "A NES
  in the case's model carries its\n// export mode as its node's construct-time setting" becomes "A fixture console in
  the case's model carries its\n// layout (its export mode) as its node's construct-time setting" (rewrap at 120).
- [ ] **Step 6: Gate G.** Expected: exit 0. The engine-graph binary now plans the moved rows on the real engine (they
  were skipped as Mesen rows), each with no cart.
- [ ] **Step 7: Commit.**
  ```sh
  git add packages/retroplug/test/graph/build-graph-goldens.test.ts packages/retroplug/test/graph/golden/build-graph.json \
    packages/native/test/engine-graph/BuildGraphGoldens.test.cpp
  git commit -m "test(graph): build-graph.json's NES rows ride the fixture console, and buildGraph records the file"
  ```

## Task 15: The role goldens' N8 rows ride the stub, their console rows the fixture

**Files:**
- Modify: `test/graph/build-graph-role-goldens.test.ts` (first line, header `:18-23`, imports `:38`, `PLATFORM` and
  the helpers `:52-73`, `CORE_ROLES` `:135-145`, `everyNode` `:147-162`, two `CASES` entries, the protocol-node list
  `:412-417`), `test/graph/golden/build-graph-roles.json`
- Modify: `packages/retroplug/test/_coreRoles.ts` (drop `MESEN_ROLE`)
- Modify: `packages/retroplug/test/system-settings/registry.test.ts` (drop Task 5's interim `&& t.kind !== "mesen"`
  filter and its comment in "every field a system role's schema fills reaches some system node")
- Modify: `packages/native/test/engine-graph/ProtocolNodes.test.cpp:225`,
  `packages/native/test/engine-graph/BuildGraphGoldens.test.cpp:36-38,226-240,538-539,561,602`

19 of the file's 40 rows name `rp.mesen.*`: `every-node/*` (5), `controller/system/first`,
`audio/lone-nes/channelSplit/multi8`, `audio/lone-nes/pinSplit/perChannel`, `audio/two-nes-and-gg/perSystem`, and ten
`rig/*` rows (`mgb-and-n8/*` 4, `state/nes-added`, `state/arduinoboy-removed`, `state/arduinoboy-again`,
`state/divided-and-reordered`, `stress/lsdj-and-nes`, `stress/controller`). The N8 rows keep the N8 role on the stub's
NES, so `rp.n8.midi-to-fifo` still runs inside buildGraph's per-role graph in `ProtocolNodes.test.cpp`'s rig (whose
systems are probes, so a stub type needs no native node, and whose recorded digests do not depend on the system's
type). The two `lone-nes` split rows move to the fixture console with trackfix's roles and the fixture cart, so the
split and the cart fan-out are planned and run on the real engine. `audio/two-nes-and-gg` keeps its two stub NES and
trades the Game Gear for a fixture console. `BuildGraphGoldens.test.cpp` then skips the stub rows as it skipped
Mesen's, and its Mesen filter goes: after this task no golden row names `rp.mesen.*`.

- [ ] **Step 1: The test file's frame.** Insert `// @rp-test-product desktop` as the first line. Replace
  `import { CHANNEL_EXPORT_VALUES } from "@retroplug/mesen/enums";` with
  ```ts
  import { STUB_NES_NODE_TYPE, STUB_NES_ROLE } from "../_stubNes";
  import { TONE } from "../../../native/test/packs/console-fixture/ts/consoles";
  ```
  In the header, replace "and\n// the N8 cart's node." with "and\n// the fixture cart's node (the N8's rows, on
  test/_stubNes.ts's console, are this file's record alone: no binary plans them)." (rewrap at 120).
- [ ] **Step 2: The helpers.** Replace the `PLATFORM` table and the `system`, `nes`, `sms`, `gba` helpers:
  ```ts
  const PLATFORM: Record<SystemNodeType, GraphSystem["platform"]> = {
    "rp.sameboy.gb": "gb",
    "rp.mesen.nes": "nes",
    "rp.mesen.gba": "gba",
    "rp.mesen.sms": "sms",
  };
  ```
  with
  ```ts
  const PLATFORM: Record<SystemNodeType, GraphSystem["platform"]> = {
    "rp.sameboy.gb": "gb",
    [STUB_NES_NODE_TYPE]: "nes",
    "rp.consolefix.tone": "fixture",
  };
  ```
  In `system`, its comment's "A NES's export mode is one of its node's construct-time settings" becomes "A fixture
  console's layout (its export mode) is one of its node's construct-time settings", and
  ```ts
    ...(type === "rp.mesen.nes" ? { coreConfig: { channelExportMode: CHANNEL_EXPORT_VALUES[exportMode] } } : {}),
  ```
  becomes
  ```ts
    ...(type === "rp.consolefix.tone" ? { coreConfig: { layout: TONE.exportModes!.values[exportMode] } } : {}),
  ```
  Replace
  ```ts
  const nes = (id: number, roles: RoleInstance[], exportMode = 0) => system(id, "rp.mesen.nes", roles, 0, exportMode);
  const sms = (id: number, roles: RoleInstance[]) => system(id, "rp.mesen.sms", roles);
  const gba = (id: number, roles: RoleInstance[]) => system(id, "rp.mesen.gba", roles);
  ```
  with
  ```ts
  const nes = (id: number, roles: RoleInstance[]) => system(id, STUB_NES_NODE_TYPE, roles);
  const tone = (id: number, roles: RoleInstance[], exportMode = 0) =>
    system(id, "rp.consolefix.tone", roles, 0, exportMode);
  ```
  and after `const N8: RoleInstance = { kind: "nes-n8-midi", config: {} };` add
  `const CONSOLEFIX_MIDI: RoleInstance = { kind: "consolefix-midi", config: {} };`.
- [ ] **Step 3: The knobs.** In the `CORE_ROLES` block, its comment's "(@retroplug/sameboy, @retroplug/mesen)" becomes
  "(@retroplug/sameboy, the fixture console's, the stub NES's)"; after `registerCoreRoles(CORE_ROLES);` add
  `CORE_ROLES.registerRole(STUB_NES_ROLE);`; `knobbed`'s `kind: "sameboy" | "mesen"` becomes
  `kind: "sameboy" | "consolefix" | "stubnes"`. Replace `everyNode`'s NES, SMS and GBA entries
  ```ts
    knobbed(nes(3, [N8]), "mesen", -3, {
      region: "pal", removeSpriteLimit: true, apuLatencyMs: 2, s5bNoise: "chip", mmc5PhaseReset: "chip", expansionVolume: 40,
    }),
    knobbed(sms(4, []), "mesen", 1.5),
    knobbed(gba(5, []), "mesen", 2.5),
  ```
  with
  ```ts
    knobbed(nes(3, [N8]), "stubnes", -3, { expansionVolume: 40 }),
    knobbed(tone(4, [CONSOLEFIX_MIDI], 1), "consolefix", 1.5, { transpose: 5, layout: "split", level: 80 }),
    knobbed(tone(5, []), "consolefix", 2.5),
  ```
  and rewrite the comment above `everyNode` to: "Every protocol node type on the system type it is placed for: mGB and
  an LSDj decoding MI.OUT on Game Boys (...as it reads now...), the N8 on the stub NES (whose cart is driven too, its
  expansion volume the cart's param), and two fixture consoles, one on its MIDI passthrough with every knob away from
  its default, one with its gain alone." (keep the LSDj sentence as it is).
- [ ] **Step 4: The two audio rows.** Delete the two `lone-nes` entries from `CASES`:
  ```ts
    // A lone NES split into its channels (the tap armed), its N8 node feeding the cart's node too.
    {
      name: "audio/lone-nes/channelSplit/multi8",
      model: model([nes(1, [N8])], { routing: "channelSplit", shape: { kind: "multi", channels: 8 } }),
    },
    // A lone NES's pins on pairs, one pair a stream.
    { name: "audio/lone-nes/pinSplit/perChannel", model: model([nes(1, [N8])], { routing: "pinSplit", shape: { kind: "perChannel" } }) },
  ```
  and replace
  ```ts
    // Each system on its own pair: two NES on the N8 and a Game Gear.
    {
      name: "audio/two-nes-and-gg/perSystem",
      model: model([nes(1, [N8]), nes(2, [N8]), sms(3, [])], { shape: { kind: "perSystem" } }),
    },
  ```
  with
  ```ts
    // Each system on its own pair: two NES on the N8 and a fixture console.
    {
      name: "audio/two-nes-and-fixture/perSystem",
      model: model([nes(1, [N8]), nes(2, [N8]), tone(3, [])], { shape: { kind: "perSystem" } }),
    },
  ```
  After the `CASES.push({ name: "fixture/real-cart", ... });` call add:
  ```ts
  // A lone fixture console split into its channels (the tap armed), and its pins on pairs, its protocol nodes feeding the
  // fixture cart's node too: the split and the fan-out planned and run together on the real engine.
  CASES.push(
    {
      name: "audio/lone-fixture/channelSplit/multi8",
      model: model([fixtureSystem(1, true)], { routing: "channelSplit", shape: { kind: "multi", channels: 8 } }),
    },
    {
      name: "audio/lone-fixture/pinSplit/perChannel",
      model: model([fixtureSystem(1, true)], { routing: "pinSplit", shape: { kind: "perChannel" } }),
    },
  );
  ```
- [ ] **Step 5: The protocol-node coverage case.** In `"every protocol node type, both controller targets and every
  routing mode are planned"`, replace `    "rp.n8.midi-to-fifo on rp.mesen.nes",` with
  ```ts
      `rp.n8.midi-to-fifo on ${STUB_NES_NODE_TYPE}`,
      "rp.consolefix.midi on rp.consolefix.tone",
  ```
- [ ] **Step 6: `_coreRoles.ts` loses Mesen.** Its last reader moved (build-graph.test.ts in Task 13, this file now).
  Replace the whole file with:
  ```ts
  // The two core-config "system" roles, for the tests that want a registry holding just those: @retroplug/sameboy's and
  // the fixture console's (packages/native/test/packs/console-fixture), each its package's own app contribution. A test
  // that is about one role's config, or about the graph that config feeds, registers the roles here rather than the
  // whole app's registry, so a feature role's schema cannot leak into what it asserts. A test whose systems are fixture
  // ROMs also imports ../_trackfix, which commits the console they classify as.
  import type { RoleRegistry } from "@retroplug/core/systemRoles";
  import { SAMEBOY_ROLE } from "@retroplug/sameboy";
  import { CONSOLEFIX_ROLE } from "../../native/test/packs/console-fixture/ts/app";

  /** Register SameBoy's and the fixture console's system roles. */
  export function registerCoreRoles(registry: RoleRegistry): void {
    registry.registerRole(SAMEBOY_ROLE);
    registry.registerRole(CONSOLEFIX_ROLE);
  }
  ```
  In `packages/retroplug/test/system-settings/registry.test.ts`, case "every field a system role's schema fills
  reaches some system node", delete Task 5's interim `&& t.kind !== "mesen"` from the `.filter` and the two-line
  comment above it that explains it (mesen's role is no longer registered, so the filter is dead and its comment false).
  Then `grep -rn "\"mesen\"" packages/retroplug/test/graph packages/retroplug/test/_coreRoles.ts
  packages/retroplug/test/system-settings/registry.test.ts` must print nothing.
- [ ] **Step 7: Re-record and compare.**
  ```sh
  RP_GOLDEN_UPDATE=1 pnpm test graph/build-graph-role-goldens
  pnpm test graph/build-graph-role-goldens
  node .superpowers/mesen-extraction/scripts/compare-goldens.mjs packages/retroplug/test/graph/golden/build-graph-roles.json
  grep -c "rp.mesen" packages/retroplug/test/graph/golden/build-graph-roles.json
  ```
  Expected: `# recorded 40 cases`; the plain run passes; the compare's `changed` lists exactly these 16 names:
  `controller/system/first`, `every-node/fourChannelsPerInstance`, `every-node/midiChannelToInstance`,
  `every-node/no-routing`, `every-node/oneChannelPerInstance`, `every-node/sendToAll`,
  `rig/mgb-and-n8/fourChannelsPerInstance`, `rig/mgb-and-n8/midiChannelToInstance`,
  `rig/mgb-and-n8/oneChannelPerInstance`, `rig/mgb-and-n8/sendToAll`, `rig/state/arduinoboy-again`,
  `rig/state/arduinoboy-removed`, `rig/state/divided-and-reordered`, `rig/state/nes-added`, `rig/stress/controller`,
  `rig/stress/lsdj-and-nes`; `gone` is `audio/lone-nes/channelSplit/multi8`, `audio/lone-nes/pinSplit/perChannel`,
  `audio/two-nes-and-gg/perSystem`; `added` is `audio/lone-fixture/channelSplit/multi8`,
  `audio/lone-fixture/pinSplit/perChannel`, `audio/two-nes-and-fixture/perSystem`; the grep prints `0`. Any other
  name in `changed` means a row that should not move moved: stop and report.
- [ ] **Step 8: `ProtocolNodes.test.cpp`.** Replace
  ```cpp
  const std::set<std::string> kSystemTypes{"rp.sameboy.gb", "rp.mesen.nes", "rp.mesen.gba", "rp.mesen.sms"};
  ```
  with
  ```cpp
  // The system node types the rig's probes stand in for: the Game Boy, the fixture console, and the pure tier's stub NES
  // (packages/retroplug/test/_stubNes.ts), which the role goldens' N8 rows run on and no binary registers.
  const std::set<std::string> kSystemTypes{"rp.sameboy.gb", "rp.consolefix.tone", "rp.stubnes.nes"};
  ```
- [ ] **Step 9: `BuildGraphGoldens.test.cpp`.** Replace
  ```cpp
  // A Mesen row: its document names a node a Mesen pack carries (rp.mesen.*) or the N8 cart node (rp.n8.nes). Those rows
  // need the Mesen package, which this binary does not load, so they are left out.
  bool namesMesenNode(const std::string& document) {
  ```
  with
  ```cpp
  // A stub-console row: its document names the pure tier's stand-in for a console claiming `nes` (rp.stubnes.nes,
  // packages/retroplug/test/_stubNes.ts), which no binary registers, so the N8 rows planned on it (their rp.n8.nes cart
  // and rp.n8.midi-to-fifo included) are the TS goldens' record alone and are left out here.
  bool namesStubNode(const std::string& document) {
  ```
  and in its body `        if (type.rfind("rp.mesen.", 0) == 0 || type == "rp.n8.nes") return true;` with
  `        if (type.rfind("rp.stubnes.", 0) == 0) return true;`. In `planAll`, `isMesen` becomes `isStub` (its three
  uses), `namesMesenNode(d)` becomes `namesStubNode(d)`, the comment `// The rows on RetroPlug's own consoles; the Mesen
  rows are left out.` becomes `// The rows on RetroPlug's own consoles; the stub-console rows are left out.`, and the
  comment above the kept `REQUIRE(goldens.documents[c.document].find("rp.mesen.") == std::string::npos);` becomes
  `// No golden row names Mesen: its consoles are a pack of its own repo.`. Replace
  ```cpp
          // Any cart that is not the fixture's is the N8's, on a Mesen system, which this binary does not load.
          return "cart-" + std::to_string(id) + " is a Mesen row, which this binary does not hold";
  ```
  with
  ```cpp
          // Any cart that is not the fixture's is the N8's, which only a stub-console row places, and those are left out.
          return "cart-" + std::to_string(id) + " is not the fixture's cart, which this binary does not hold";
  ```
  The comment at `:602` "The fixture console's cart holds here what the Mesen rows hold on a NES: the fixture row
  places a cart" becomes "The fixture console's cart is held here end to end: the fixture rows place a cart". In the
  header (`:36-38`), replace "A row whose document names\n// an rp.mesen.* or rp.n8.nes node is Mesen's, and no binary
  in this tree plans it: the documents themselves are held\n// by the TS goldens, and Mesen's own sessions plan the NES
  shapes." with "A row whose document names\n// rp.stubnes.nes (packages/retroplug/test/_stubNes.ts's console claiming
  `nes`) is the pure tier's alone, and no binary\n// in this tree plans it: the documents themselves are held by the
  TS goldens." (rewrap at 120).
- [ ] **Step 10: Build and run the engine-graph binary, then Gate G.**
  ```sh
  cmake --build build --target retroplug-engine-graph-test -j$(nproc)
  build/bin/retroplug-engine-graph-test "[protocol-nodes]"
  build/bin/retroplug-engine-graph-test "[goldens]"
  ```
  Expected: both `All tests passed`; the protocol-node digests (`rig.matches`) are unchanged, because a probe stands in
  for the system whatever its type. Then Gate G: exit 0.
- [ ] **Step 11: Commit.**
  ```sh
  git add packages/retroplug/test/graph/build-graph-role-goldens.test.ts \
    packages/retroplug/test/graph/golden/build-graph-roles.json packages/retroplug/test/_coreRoles.ts \
    packages/retroplug/test/system-settings/registry.test.ts \
    packages/native/test/engine-graph/ProtocolNodes.test.cpp packages/native/test/engine-graph/BuildGraphGoldens.test.cpp
  git commit -m "test(graph): role goldens' N8 rows on the stub nes, split rows on the fixture; engine skips stub rows"
  ```

## Task 16: The migrations and provenance

**Files:**
- Modify: `test/project/migrate-core.test.ts`, `test/project/migrate-role-rename.test.ts`,
  `test/project/migrate-string-enums.test.ts`, `test/project/migrate-v3-frozen.test.ts:1-25,59-74`,
  `test/project/provenance.test.ts:33-44`, `test/packages/fixtures/expected/packages.ts:47-48`
- Create: `test/packages/fixtures/tree/packages/alpha/pack.json`

The three migration tests feed frozen history spelling platform `nes`; a system whose platform no console registers is
a placeholder, so they register the stub (design 4.2) and spell the core it registers, `stubnes`, where a file states
an explicit core (the parse validates the core against the registered set). The role kinds in their inputs (`mesen`,
`evermidi`, ...) are history the parse keeps verbatim, and stay. `migrate-v3-frozen` keeps its literal freeze; its
cross-check against Mesen's current enums leaves (Appendix A), and its `mesen` ordinal mapping is read off the
placeholder a v2 NES system becomes once nothing claims `nes`, which is what an old NES project does after Mesen leaves.

- [ ] **Step 1: `migrate-core.test.ts`.** Insert `// @rp-test-product desktop` as the first line and add
  `import "../_stubNes";` after the `@retroplug/testing` import. In
  `"v1→v2: core is backfilled from platform on load"`, replace the systems and expectations with:
  ```ts
      systems: [
        { platform: "gb", romPath: "/a.gb" }, // → sameboy
        { platform: "nes", romPath: "/b.nes" }, // → stubnes: the console claiming nes here (test/_stubNes.ts)
      ],
    });
    const cfg = parseConfig(raw);
    expect(cfg.systems.map((s) => s.core)).toEqual(["sameboy", "stubnes"]);
    expect(cfg.systems.map((s) => s.platform)).toEqual(["gb", "nes"]);
  ```
  In `"a v2 config keeps its explicit core (migration is a no-op)"`, `core: "mesen"` becomes `core: "stubnes"` (still
  an explicit, non-default core for `gb`) and the expectation `toBe("stubnes")`. In `"core round-trips through
  save/load"`, the entry's `core: "mesen"` becomes `core: "stubnes"` and both expectations `toBe("stubnes")`.
- [ ] **Step 2: `migrate-role-rename.test.ts`.** Insert `// @rp-test-product desktop` as the first line and add
  `import "../_stubNes";`. Replace every `core: "mesen",` (in `v3Project`, the idempotent case, the substring case and
  the round-trip entry) with `core: "stubnes",`. The role `{ kind: "mesen", config: { region: "ntsc" } }` and every
  expectation stay: the subject is the cart rename, and the parse keeps an unregistered role kind as written.
- [ ] **Step 3: `migrate-string-enums.test.ts`.** Insert `// @rp-test-product desktop` as the first line and add
  `import "../_stubNes";`. In `"v2→v3: integer role-config enums migrate to strings; numeric fields stay numeric"`,
  the NES system's `core: "mesen",` becomes `core: "stubnes",`; its `mesen` role and the expectation
  `{ kind: "mesen", config: { region: "pal", removeSpriteLimit: false, channelExportMode: "individualMono" } }` stay
  (the step rewrites by the frozen table's `mesen` key, whoever registers the platform).
- [ ] **Step 4: `migrate-v3-frozen.test.ts`.** Insert `// @rp-test-product desktop` as the first line. Delete
  `import { REGION_VALUES, CHANNEL_EXPORT_VALUES } from "@retroplug/mesen/enums";` and the two `mesen` rows of
  `CASES`. In the header, replace "This asserts every frozen value is still one the owning package's schema accepts"
  with "This asserts every frozen value of a package this tree holds is still one its schema accepts (the Mesen pack's
  repo holds its own two lists to its schema)". After the `for (const ... of CASES)` loop add:
  ```ts
  // The v2 writer's `mesen` lists: no package of this tree registers the platform, core or role, so a v2 NES system loads
  // as a placeholder, and the step's rewrite is read off the placeholder's raw (migrated) entry.
  for (const field of ["region", "channelExportMode"]) {
    test(`v2→v3 maps every mesen.${field} ordinal on a system no package registers`, () => {
      for (const [index, value] of V3_ROLE_ENUMS.mesen[field].entries()) {
        const cfg = parseConfig(v2("nes", "mesen", "mesen", { [field]: index }));
        const roles = cfg.placeholders?.[0]?.raw.roles as { kind: string; config: Record<string, unknown> }[] | undefined;
        expect(roles?.find((r) => r.kind === "mesen")?.config[field], `mesen.${field} ordinal ${index}`).toBe(value);
      }
    });
  }
  ```
  First confirm the placeholder's shape with `grep -n "placeholders\|PlaceholderThin\|raw:" \
  packages/retroplug/src/projectConfig.ts`; if the member names differ (`placeholders`, `raw`), use the real ones.
- [ ] **Step 5: `provenance.test.ts`.** Retitle `"a built-in package is recorded by its id, and by its pack.json name
  where it has one"` to `"a built-in package is recorded by its id, which is its name where its pack.json gives none"`
  and delete its Mesen half:
  ```ts
    // The dev list links Mesen, whose pack.json names it: a project saved here names Mesen on a build where it is a pack.
    const [nes] = buildConfig(DEFAULT_SETTINGS, [
      entry({ platform: "nes", core: "mesen", romPath: "/roms/a.nes", roles: [{ kind: "mesen", config: {} }] }),
    ]).systems;
    expect(nes.provenance?.platform).toEqual({ id: "mesen", name: "Mesen" });
    expect(nes.provenance?.roles?.mesen).toEqual({ id: "mesen", name: "Mesen" });
  ```
  No other product package has a pack.json, so the "named by its pack.json" half moves to the generator's golden: create
  `packages/retroplug/test/packages/fixtures/tree/packages/alpha/pack.json` with
  ```json
  { "id": "alpha", "name": "Alpha" }
  ```
  and in `test/packages/fixtures/expected/packages.ts` replace
  ```ts
  export const PACKAGE_NAMES: Readonly<Record<string, string>> = {
  };
  ```
  with
  ```ts
  export const PACKAGE_NAMES: Readonly<Record<string, string>> = {
    "alpha": "Alpha",
  };
  ```
  (`scripts/lib/packages.mjs`'s `packNames()` reads a package's pack.json `name`; both generator scenarios that list
  `alpha` share this expected file).
- [ ] **Step 6: Run, Gate P.**
  ```sh
  pnpm test project && pnpm test packages
  grep -n "@retroplug/mesen\|core: \"mesen\"" packages/retroplug/test/project/*.test.ts
  ```
  Expected: both runs pass; the grep prints nothing (`migrate-v3-frozen`'s `v2("nes", "mesen", "mesen", ...)` passes
  its core positionally). Then Gate P: exit 0.
- [ ] **Step 7: Commit.**
  ```sh
  git add packages/retroplug/test/project/migrate-core.test.ts packages/retroplug/test/project/migrate-role-rename.test.ts \
    packages/retroplug/test/project/migrate-string-enums.test.ts packages/retroplug/test/project/migrate-v3-frozen.test.ts \
    packages/retroplug/test/project/provenance.test.ts packages/retroplug/test/packages/fixtures/tree/packages/alpha/pack.json \
    packages/retroplug/test/packages/fixtures/expected/packages.ts
  git commit -m "test(project): migrations on the stub nes, the frozen mesen lists read off a placeholder"
  ```

## Task 17: The tooling tests and the CLI harness lose their Mesen halves

**Files:**
- Modify: `test/script/build-pack-halves.test.ts:82-100`, `test/script/shared-modules.test.ts:141`,
  `test/controller/sync-latency.test.ts:41`, `tools/fixtures/ts-harness-console/tests/menu-model.test.ts:71-79,94,103`,
  `tools/run-cli-ts-tests.sh:1080-1106`, `tools/fixtures/approach-c-pack/README.md:9-11`,
  `tools/fixtures/approach-c-pack/tools/ci.sh:2-3`
- Delete: `tools/fixtures/ts-harness-console/tests/console.test.ts`

- [ ] **Step 1: `build-pack-halves.test.ts`.** Replace the case `"Mesen's app half imports zod from the host"`
  (`:82-100`) with a test-local package that imports zod (as the file already writes `nesfix` near `:498`):
  ```ts
  test("an app half that imports zod imports it from the host rather than bundling it", async () => {
    // zod is a SHARED_LIBRARIES entry (scripts/lib/contracts.mjs): one copy, the host's, so a pack's schemas and the
    // shell's are one type system, and an app half stays small.
    const app = [
      'import { z } from "zod";',
      'import { definePackage } from "@retroplug/core/definePackage";',
      "export const schema = z.object({",
      "  level: z.number().min(0).max(1).catch(0.5),",
      '  mode: z.enum(["a", "b"]).catch("a"),',
      "});",
      "export default definePackage({});",
    ].join("\n") + "\n";
    const script = [
      'const fs = require("fs"), os = require("os"), path = require("path"), url = require("url");',
      'const repo = path.resolve(process.cwd(), "../..");',
      'const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-pack-zod-"));',
      'const pkg = path.join(work, "pkg");',
      'fs.mkdirSync(path.join(pkg, "ts"), { recursive: true });',
      'fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "zodfix", private: true,',
      '  retroplug: { app: "ts/app.ts" } }));',
      `fs.writeFileSync(path.join(pkg, "ts/app.ts"), ${JSON.stringify(app)});`,
      'const template = path.join(work, "template.json");',
      'fs.writeFileSync(template, JSON.stringify({ id: "zodfix", name: "x", version: "0.1.0", apiLevel: 0,',
      '  license: "MIT", source: "x", requires: { packs: [], platforms: [] },',
      '  provides: { platforms: [], nodeTypes: [], roles: [] }, halves: {} }));',
      'import(url.pathToFileURL(path.join(repo, "tools/build-pack-halves.mjs")).href).then(async (m) => {',
      '  const pack = await m.buildPackHalves({ packageDir: pkg, outDir: path.join(work, "v"), template });',
      '  const src = fs.readFileSync(path.join(work, "v", pack.halves.app), "utf8");',
      '  fs.rmSync(work, { recursive: true, force: true });',
      '  process.stdout.write(JSON.stringify({ bytes: Buffer.byteLength(src),',
      '    imports: /^import[^"\']*["\']zod["\']/m.test(src), bundled: /class ZodError|\\$ZodError/.test(src) }));',
      '}).catch((e) => { process.stderr.write(String(e && e.stack || e)); process.exit(1); });',
    ].join("\n");
    const run = await runNode(script);
    if (run.status !== 0) throw new Error(run.err);
    const got = JSON.parse(run.out) as { bytes: number; imports: boolean; bundled: boolean };
    expect(got.imports).toBe(true);
    expect(got.bundled).toBe(false);
    expect(got.bytes < 64 * 1024, `app.js is ${got.bytes} bytes`).toBe(true);
  });
  ```
  Before writing it, read the case it replaces and the `nesfix` case near `:498`: use the helper names the file
  really has (`runNode`, its result's `status`, `out`, `err`) and the `buildPackHalves` argument names the `nesfix`
  case passes; keep `\\$` (the replaced case's single-quoted `\$` could never match `$ZodError`).
- [ ] **Step 2: Two vacuous lines.** In `shared-modules.test.ts`, delete
  `expect(cli.some((p) => p.includes("/packages/mesen/")), "Mesen is the pack's").toBe(false);` (`:141`). In
  `sync-latency.test.ts`, `for (const kind of ["sameboy", "mesen", "mgb", "trackfix-sync"]) {` (`:41`) becomes
  `for (const kind of ["sameboy", "consolefix", "mgb", "trackfix-sync"]) {` (`_trackfix` is imported at `:7`).
- [ ] **Step 3: The CLI harness's NES half.** `git rm tools/fixtures/ts-harness-console/tests/console.test.ts` (its
  NES and SMS boots are Mesen's own `test/cli/app-cores.test.ts`; its `nes-n8-midi` attach is Appendix A). In
  `tools/run-cli-ts-tests.sh`, delete leg 9, from `# 9. The consoles a product links or loads as packs
  (docs/downloadable-packs-cli-plan.md): a session file builds NES` through its closing `fi` and the blank line after it
  (`:1080-1106` before Task 0b added its ten-line leg 5c3; find it by its text), so the file goes from leg 8's end
  straight to `# 9b. The fixture console, RetroPlug's own: ...`. In
  `tools/fixtures/ts-harness-console/tests/menu-model.test.ts`, in `"menuModel loads the packs' ui halves, and pins
  the devices off"`, delete the iNES image and its load (`:71-79`, from `  // A loadable iNES image (1 x 16 KB PRG,
  NROM, JMP $C000 at the reset vector): the system an N8 row would appear on,` to `  const nesId = load(nesPath);`),
  delete `  expect(ids(menu.instance(nesId).items).some((id) => /^n8/.test(id))).toBe(false);` (`:94`), and drop
  `nesId` from the cleanup list (`:103`: `for (const id of [tf.id, fix]) s.project.systems.removeSystem(id);`). The
  device pins and the probe check (`:98-101`) stay; the pure tier's `menu/headless-model.test.ts` holds the no-probe
  assertion on a NES that drives the N8's cart (Task 12).
- [ ] **Step 4: approach C's SDK pointer.** In `tools/fixtures/approach-c-pack/README.md`, replace
  ```md
  It builds only against a RetroPlug pack SDK, never the repo's tree. To run it, fetch an SDK (`packages/mesen/tools/
  fetch-sdk.sh <dir>`) and run `tools/ci.sh <sdk dir> <build dir>`. RetroPlug's CI does this on every build
  (`mesen-downstream`).
  ```
  with
  ```md
  It builds only against a RetroPlug pack SDK, never the repo's tree. To run it, fetch an SDK
  (`RETROPLUG_SDK_ARCHIVE=<build>/sdk/retroplug-sdk-<platform>.tar.gz templates/pack/tools/fetch-sdk.sh <dir>
  <platform>`, the archive a RetroPlug build's `retroplug-sdk` target writes) and run `tools/ci.sh <sdk dir> <build
  dir>`. RetroPlug's CI does this on every build.
  ```
  and in `tools/ci.sh` replace `(packages/mesen/tools/fetch-sdk.sh, or` / `# the template's tools/fetch-sdk.sh)` with
  `(templates/pack/tools/fetch-sdk.sh,` / `# with RETROPLUG_SDK_ARCHIVE naming a build's SDK archive)` (rewrap the two
  comment lines at 120).
- [ ] **Step 5: Run.**
  ```sh
  pnpm typecheck && pnpm test && pnpm test:cli-ts && pnpm test:cli-ts:packs
  bash -n tools/run-cli-ts-tests.sh
  ```
  Expected: every command exits 0; leg 9c still reports `# 5 passed, 0 skipped, 0 failed`.
- [ ] **Step 6: Commit.**
  ```sh
  git add packages/retroplug/test/script/build-pack-halves.test.ts packages/retroplug/test/script/shared-modules.test.ts \
    packages/retroplug/test/controller/sync-latency.test.ts tools/fixtures/ts-harness-console/tests/menu-model.test.ts \
    tools/run-cli-ts-tests.sh tools/fixtures/approach-c-pack/README.md tools/fixtures/approach-c-pack/tools/ci.sh
  git commit -m "test(cli): the harness boots no NES; the zod and latency checks use the repo's own packages"
  ```
  (`git rm` already staged `console.test.ts`.)

## Task 18: Retire nes-bench and the Reaper NES and SMS legs; the params autoload legs ride mGB

**Files:**
- Delete: `packages/retroplug/test-native/{nes-bench.test.ts,author-nes-rplg.ts,author-sms-rplg.ts,smsSyncSong.ts}`,
  `tools/{author-nes-rplg.js,author-sms-rplg.js,smsggdj-pack.sh,reaper-nes-timing-author.lua,reaper-sms-author.lua}`
- Modify: `package.json` (scripts), `tools/run-reaper-suite.sh`, `tools/run-reaper-suite.ps1`,
  `tools/run-reaper-params.sh`, `tools/run-reaper-params.ps1`, `tools/bliptoaster-pack.sh:3-5`,
  `packages/retroplug/scripts/skip-baseline.json:131-134, 321-324`, `packages/retroplug/scripts/cart-tests.json:4-5`,
  `packages/retroplug/scripts/lib/nativeBundle.mjs:1-11`

Design section 2.5 retires the NES and SMS legs rather than moving them: no repo has a DAW harness but RetroPlug.
`n8-midi-timing`, `sms-sync` and `gg-sync` are parked: part 4's spec/07 entry "A DAW harness in the SDK" says how they
return (`n8-midi-timing` in the Mesen repo, `sms-sync` and `gg-sync` in smsggdj's) and names e337fdcac, where their
scripts and fixtures last existed. `nes-bench` is retired (it needs a `RETROPLUG_PROFILE` host). The params legs are
the user's exception (decision D2): they hold the plugin's parameter path on a real host, and `reaper:win-params` is
the only one Windows has, so they are RETARGETED, not retired. Their autoload mode loads a thin `.rplg` naming a ROM
file and checks the lanes the host lists; today that ROM is BlipToaster's VRC7 build on the Mesen pack, after this task
it is mGB's own file, `packages/mgb/rom/mGB.gb`, on the Game Boy: its header title is `MGB`, so the `mgb` ROM provider
(`packages/mgb/ts/romProvider.ts`) gives it the `mgb` role, whose table (`packages/mgb/ts/parameters.ts`, held lane by
lane by `packages/mgb/ts/test/parameters.test.ts`) labels 24 lanes, every one reachable under the thin project's
default `sendToAll` routing. `params-vrc7` becomes `params-autoload`; `reaper:win-params` keeps its name. The expected
lanes are a spread that only the mGB table produces: one per voice, and the WAV voice's own names for CC 1 and CC 2
(`PU1 Pulse Width`, `PU2 Envelope`, `WAV Shape`, `WAV Shape Offset`, `Noise Envelope`, `Noise Sustain`). The click mode
(`reaper:params`, `-clap`) is untouched. `tools/bliptoaster-pack.sh` stays: `sync:bliptoaster` uses it. The `.rpp`
projects are gitignored and authored, so there is nothing to delete for them.

- [ ] **Step 1: Delete the files.**
  ```sh
  git rm packages/retroplug/test-native/nes-bench.test.ts packages/retroplug/test-native/author-nes-rplg.ts \
    packages/retroplug/test-native/author-sms-rplg.ts packages/retroplug/test-native/smsSyncSong.ts \
    tools/author-nes-rplg.js tools/author-sms-rplg.js tools/smsggdj-pack.sh tools/reaper-nes-timing-author.lua \
    tools/reaper-sms-author.lua
  ```
- [ ] **Step 2: `package.json`.** Delete the scripts `reaper:n8-midi-timing-author`, `reaper:n8-midi-timing`,
  `reaper:sms-sync-author`, `reaper:sms-sync`, `reaper:gg-sync-author` and `reaper:gg-sync` (one line each; keep the
  JSON valid). Replace the whole `"reaper:params-vrc7": ...` line with
  ```json
      "reaper:params-autoload": "node scripts/cmake-build.js retroplug-vst3 && RP_PARAMS_ROM=packages/mgb/rom/mGB.gb tools/run-reaper-params.sh",
  ```
  and the whole `"reaper:win-params": ...` line with
  ```json
      "reaper:win-params": "node scripts/cmake-build.js retroplug-vst3 && powershell -NoProfile -ExecutionPolicy Bypass -Command \"$env:RP_PARAMS_ROM='packages/mgb/rom/mGB.gb'; ./tools/run-reaper-params.ps1\"",
  ```
  (no `retroplug-dev-packs`, no BlipToaster pack: mGB is the Game Boy's, in every product).
- [ ] **Step 3: `run-reaper-suite.sh`.**
  - Header: "fan out all fourteen" becomes "fan out all eleven", "(8 audio renders + 6 editor/host checks)" becomes
    "(5 audio renders + 6 editor/host checks)", "build + author + run all 14" becomes "build + author + run all 11";
    delete the `RP_SUITE_NO_BUILD` note's "(params-vrc7, sms-sync and gg-sync then FAIL: ...)" continuation lines and
    the `BLIPTOASTER_REPO=<checkout>` usage lines (`:15-19`), leaving `#   RP_SUITE_NO_BUILD=1
    tools/run-reaper-suite.sh   # skip the plugin build + fixture regen`.
  - `RENDER_SCENARIOS=(mgb-smoke mgb-midi-timing n8-midi-timing lsdj-midi-metro lsdj-arduinoboy-metro lsdj-midi-drift
    sms-sync gg-sync)` becomes `RENDER_SCENARIOS=(mgb-smoke mgb-midi-timing lsdj-midi-metro lsdj-arduinoboy-metro
    lsdj-midi-drift)`.
  - Delete the `n8-midi-timing` block (its `AUTHOR_LUA`, `FIXTURE`, `RPP`, `WAV`, `JACKP`, `ANALYZE` lines and the
    blank line after), and the `# smsggdj host sync:` comment with the `sms-sync` block and the `# The Game Gear twin.`
    comment with the `gg-sync` block.
  - `EDITOR_SCENARIOS=(editor editor-reopen editor-autoload params-vst3 params-clap params-vrc7)` becomes
    `EDITOR_SCENARIOS=(editor editor-reopen editor-autoload params-vst3 params-clap params-autoload)`;
    `EDITOR_SCRIPT[params-vrc7]="tools/run-reaper-params.sh"` becomes
    `EDITOR_SCRIPT[params-autoload]="tools/run-reaper-params.sh"`, and
    `EDITOR_ENV[params-vrc7]="RP_PARAMS_ROM=resources/roms/bliptoaster-vrc7.nes"` becomes
    `EDITOR_ENV[params-autoload]="RP_PARAMS_ROM=packages/mgb/rom/mGB.gb"`.
  - Delete the three `LEG_BROKEN[params-vrc7]`, `LEG_BROKEN[sms-sync]`, `LEG_BROKEN[gg-sync]` lines before the build
    block; in the build block, `node scripts/cmake-build.js retroplug-vst3 retroplug-clap \` /
    `retroplug-dev-packs || { ...` becomes one line `node scripts/cmake-build.js retroplug-vst3 retroplug-clap || {
    echo "[suite] build failed" >&2; exit 1; }` (no remaining leg loads the Mesen pack); delete the BlipToaster pack
    `if BT_PACK=... fi` block (with its `# BlipToaster's pack, ...` comment), the smsggdj pack `if SMS_PACK=... fi`
    block (with its comment), the `node tools/author-nes-rplg.js` line, and the `# smsggdj's two authors ...` comment
    with its `if [ -z "${LEG_BROKEN[sms-sync]:-}" ]; then ... fi` block. Keep the `LEG_BROKEN`, `EDITOR_PACKS` and
    `CART_PACKS` declarations: `run_one`, `run_render` and `run_editor` read them with `:-` defaults.
- [ ] **Step 4: `run-reaper-suite.ps1`.** Delete the three entries `@{ Tag = 'n8-midi-timing' ... }`,
  `@{ Tag = 'sms-sync' ... }` and `@{ Tag = 'gg-sync' ... AuthorStem = 'reaper-gg-sync' }`, each with the blank line
  before it, so the array ends with the `lsdj-midi-drift` entry followed by `)`.
- [ ] **Step 5: `run-reaper-params.sh`'s autoload mode loads mGB on the Game Boy.** Four edits, each old text exact:
  - The header: after the line `#   SKIP (exit 2): couldn't click-load mGB (setup issue), result inconclusive` and the
    blank `#` line after it, insert
    ```bash
    # With RP_PARAMS_ROM=<rom> (`pnpm reaper:params-autoload`, mGB's own ROM file) the plugin comes up with a thin
    # project naming that ROM instead, nothing is clicked, and the check is that the host lists the lanes
    # RP_PARAMS_EXPECT_LANES names (exit 0, 1 or 2 as above).
    #
    ```
  - The expected lanes: replace the four comment lines from `# Autoload mode only: \`;\`-separated lane names` through
    `# 2A03 table fails here.` and the `RP_PARAMS_EXPECT_LANES="${RP_PARAMS_EXPECT_LANES:-Pulse 1 Duty;...}"` line with
    ```bash
    # Autoload mode only: `;`-separated lane names (without the "1: " system prefix) the loaded project's ROM must expose.
    # Defaults to a spread of mGB's map (packages/mgb/ts/parameters.ts): a lane of each of its four voices, and the WAV
    # voice's own names for CC 1 and CC 2, so a table that fell back to another voice's names, or no table, fails here.
    RP_PARAMS_EXPECT_LANES="${RP_PARAMS_EXPECT_LANES:-PU1 Pulse Width;PU2 Envelope;WAV Shape;WAV Shape Offset;Noise Envelope;Noise Sustain}"
    ```
  - The cart packs: delete the two comment lines `# The cart packs the ROM's cart needs (no product links a cart): ...`
    and `# which clears the variable for an isolated run.` with the three-line `if [ -n "${RP_CART_PACKS:-}" ]; then`
    / `    export RETROPLUG_PACK_PATH="$RP_CART_PACKS"` / `fi` block and the blank line after it (no leg passes a cart
    pack any more).
  - The thin project: in the `# Autoload mode (RP_PARAMS_ROM=<rom>): ...` comment, `Deterministic (no mouse), and the
    only coverage of the per-chip BlipToaster parameter tables, which the click-driven mGB path never reaches.` becomes
    `Deterministic (no mouse), and the one params path the Windows twin runs.` (rewrap at 120), and the `printf` line
    `  printf '{"schemaVersion":"4","settings":{},"systems":[{"platform":"nes","core":"mesen","romPath":"%s"}]}\n' \`
    becomes
    `  printf '{"schemaVersion":"4","settings":{},"systems":[{"platform":"gb","core":"sameboy","romPath":"%s"}]}\n' \`.
  The rest of the autoload mode (the `rp-params-done` wait, the claimed count, the per-lane `grep -qF`) is unchanged.
- [ ] **Step 5b: `run-reaper-params.ps1`'s ROM mode loads mGB too.** Five edits, each old text exact:
  - The header usage line `    $env:RP_PARAMS_ROM='resources\roms\bliptoaster-vrc7.nes'; tools\run-reaper-params.ps1`
    becomes `    $env:RP_PARAMS_ROM='packages\mgb\rom\mGB.gb'; tools\run-reaper-params.ps1`.
  - The default lanes: `else { 'Pulse 1 Duty;FM 1 Volume;FM 6 Volume;FM Attack;FM Key-Scale Rate;FM 3 LFO Shape;FM 3
    Tremolo Depth' }` (one line in the file) becomes
    `else { 'PU1 Pulse Width;PU2 Envelope;WAV Shape;WAV Shape Offset;Noise Envelope;Noise Sustain' }`.
  - The refusal's hint: `        Write-Host '      Set RP_PARAMS_ROM (e.g. resources\roms\bliptoaster-vrc7.nes) for the' -ForegroundColor Yellow`
    becomes `        Write-Host '      Set RP_PARAMS_ROM (e.g. packages\mgb\rom\mGB.gb) for the' -ForegroundColor Yellow`.
  - The thin project: `        $json = '{"schemaVersion":"4","settings":{},"systems":[{"platform":"nes","core":"mesen","romPath":"' +`
    becomes `        $json = '{"schemaVersion":"4","settings":{},"systems":[{"platform":"gb","core":"sameboy","romPath":"' +`.
  - The cart packs: delete the two comment lines `    # The cart packs the ROM's cart needs (no product links a cart):
    ...` / `    # environment was brought up, which clears the variable for an isolated run.` and the line
    `    if ($env:RP_CART_PACKS) { $env:RETROPLUG_PACK_PATH = $env:RP_CART_PACKS }` with the blank line after it. Leave
    `RETROPLUG_PACK_PATH` in the `finally` block's cleanup list (clearing an unset variable is harmless).
  This box has no `pwsh`, so the `.ps1` cannot be run or parsed here: re-read the five edits against the file, and say
  in the report that `pnpm reaper:win-params` is the user's to run on Windows.
- [ ] **Step 5c: Run the Linux autoload leg once.** `tools/reaper-env.sh` puts the device guard in front of every
  Reaper leg it brings up (spec/14, "The device guard"), so the bare script is the guarded run:
  ```sh
  pnpm reaper:params-autoload
  ```
  Expected: exit 0, a line `run-reaper-params[vst3]: fx='VST3i: RetroPlug ...' rom=mGB.gb claimed=<n> lanes` with
  `<n>` 24 or more (mGB's 24 lanes, plus any other system-1 slot the plugin names), the guard's summary with no
  `FAIL: the guard refused a card playback` line, and `PASS: the host reports this build's lanes (<n> claimed).`. If
  Reaper is not installed here (the script then fails at `reaper_env_up`), record that in the report and go on: the leg
  is by hand, not in CI. A `FAIL: the host does not report '1: ...'` is a real failure: read
  `build/reaper-params-vst3.txt` and stop and report.
- [ ] **Step 6: Comments that named the deleted files.** In `tools/bliptoaster-pack.sh`, the header's "tree:
  tools/sync-cli-to-bliptoaster.sh and the Reaper params legs (reaper:params-vrc7, reaper:win-params,\n#
  run-reaper-suite.sh's params-vrc7)." becomes "tree: tools/sync-cli-to-bliptoaster.sh." (rewrap). In
  `packages/retroplug/scripts/lib/nativeBundle.mjs`, "The native runner (scripts/run-native-tests.mjs) and the\n//
  cart's fixture author (tools/author-sms-rplg.js) both build through it, so the author's bundle meets the host\n//
  exactly as a test's does." becomes "The native runner (scripts/run-native-tests.mjs) builds through it."; and
  "`modePacks` is the one parameter that differs between a\n// mode (Mesen alone) and a cart's author (Mesen and the
  cart); the host finds" becomes "`modePacks` is what differs between the modes; the host finds" (rewrap the
  paragraph at 120).
- [ ] **Step 7: The baselines.** In `skip-baseline.json`, delete both
  ```json
    "nes-bench": {
     "skipped": 1,
     "total": 1
    },
  ```
  entries (the `native` mode's at `:131-134` and the `native-packs` mode's at `:321-324`; if either is its object's last
  member, remove the comma before it instead). In `cart-tests.json`, delete the `mentions` lines
  `"packages/retroplug/test-native/author-sms-rplg.ts",` and `"packages/retroplug/test-native/nes-bench.test.ts",`.
  Check both parse:
  ```sh
  node -e 'for (const f of ["packages/retroplug/scripts/skip-baseline.json","packages/retroplug/scripts/cart-tests.json"]) JSON.parse(require("fs").readFileSync(f,"utf8"))'
  ```
- [ ] **Step 8: Nothing names them any more.**
  ```sh
  git grep -n "nes-bench\|author-nes-rplg\|author-sms-rplg\|smsSyncSong\|smsggdj-pack\|reaper-nes-timing-author\|reaper-sms-author\|n8-midi-timing\|sms-sync\b\|gg-sync\|params-vrc7\|bliptoaster-vrc7" -- . ':!docs' ':!spec' ':!.superpowers'
  git grep -n -i "mesen" -- tools/run-reaper-params.sh tools/run-reaper-params.ps1 tools/run-reaper-suite.sh
  git grep -n "mGB.gb" -- package.json tools/run-reaper-suite.sh tools/run-reaper-params.ps1
  bash -n tools/run-reaper-suite.sh && bash -n tools/run-reaper-params.sh
  ```
  Expected: the first grep prints nothing but lines in files part 4 owns that describe the history (if any appear
  outside `docs/` and `spec/`, list them in the report; `sms-sync` as smsggdj's role kind in source-literals'
  `DEPARTED_CARTS` is a role id, not the leg, and stays; `bliptoaster-vrc7` in `resources/roms` file names is part 4's);
  the second prints nothing; the third lists the two `package.json` scripts, the suite's
  `EDITOR_ENV[params-autoload]` and the `.ps1`'s two lines; both `bash -n` exit 0.
- [ ] **Step 9: Run.**
  ```sh
  pnpm typecheck && pnpm test && pnpm test:native && pnpm test:native:packs
  ```
  Expected: exit 0 each; the native runs no longer list `nes-bench`, and the skip baseline accepts both modes.
- [ ] **Step 10: Commit.**
  ```sh
  git add package.json tools/run-reaper-suite.sh tools/run-reaper-suite.ps1 tools/run-reaper-params.sh \
    tools/run-reaper-params.ps1 tools/bliptoaster-pack.sh packages/retroplug/scripts/skip-baseline.json \
    packages/retroplug/scripts/cart-tests.json packages/retroplug/scripts/lib/nativeBundle.mjs
  git commit -m "tools: retire nes-bench and the Reaper NES and SMS legs; the params autoload legs load mGB"
  ```

## Task 19: The Files view's UI test rides the fixture console's card

**Files:**
- Modify: `packages/retroplug/test-ui/files.test.ts:1-4,8,26,41,53,104`,
  `packages/retroplug/scripts/run-ui-tests.mjs:150-184` (PACK_TESTS, MUST_LOAD), `:296-297`,
  `packages/retroplug/scripts/cart-tests.json:6`

- [ ] **Step 1: The test.** Replace the header (`:1-4`) with
  ```ts
  // Files end to end on the headless display (docs/n8-sd-card-dma-design.md section 4.4): the fixture console
  // (consolefix, tone.rpfix) whose card is picked through System > SD Card (the file dialog answered by a stub), its
  // card listed in the Files cell beside the tile, and every action run against the card, checked on disk. The cell has
  // the keyboard while it is focused, and the pick's rebuild keeps it beside the same system.
  ```
  and make these replacements:
  - `test("Files lists the NES's SD card beside it, adds, copies out, makes a folder and deletes", () => {` becomes
    `test("Files lists the fixture console's card beside it, adds, copies out, makes a folder and deletes", () => {`
  - `  ui.fileDrop(ui.romDir() + "/bliptoaster.nes", 0, 0);` becomes `  ui.fileDrop(ui.romDir() + "/tone.rpfix", 0, 0);`
  - `  expect(navTo("SD Card: Scratch", 40)).toBeTruthy();` becomes `  expect(navTo("SD Card: None", 40)).toBeTruthy();`
  - `  expect(ui.findByTextContaining("Files: SD Card: /") != null).toBeTruthy();` becomes
    `  expect(ui.findByTextContaining("Files: Fixture Card: /") != null).toBeTruthy();`
  - `  expect(ui.findByText("Files: SD Card: /nesvj") != null).toBeTruthy(); // back in its parent` becomes
    `  expect(ui.findByText("Files: Fixture Card: /nesvj") != null).toBeTruthy(); // back in its parent`
  The second pick's `navTo("SD Card: ", 40)` still finds the pick row ("SD Card: <folder>"; the clear row reads "No SD
  Card").
- [ ] **Step 2: The runner loads the fixture for it, and stops staging a NES.** In `run-ui-tests.mjs`, add
  `  files: ["consolefix"],` to `PACK_TESTS` (after `"audio-routing-pins": ["consolefix"],`) and to `MUST_LOAD` (after
  its `"audio-routing-pins"` entry), and delete
  ```js
    // BlipToaster, the NES the Files test (test-ui/files.test.ts) boots on Mesen (the file is tracked).
    copyFileSync(join(REPO, "resources/roms/bliptoaster.nes"), join(romsDir, "bliptoaster.nes"));
  ```
  (`tone.rpfix` is already staged into every UI file's roms dir). In `cart-tests.json`, delete
  `"packages/retroplug/test-ui/files.test.ts",` from `mentions`.
- [ ] **Step 3: Run it, both modes.**
  ```sh
  cmake --build build -j$(nproc)
  pnpm test:ui files && pnpm test:ui:packs files
  ```
  Expected: `# 1 UI test file(s) passed` in each.
- [ ] **Step 4: Gate.** `pnpm typecheck && pnpm test && pnpm test:ui && pnpm test:ui:packs`. Expected: exit 0 each.
- [ ] **Step 5: Commit.**
  ```sh
  git add packages/retroplug/test-ui/files.test.ts packages/retroplug/scripts/run-ui-tests.mjs \
    packages/retroplug/scripts/cart-tests.json
  git commit -m "test(ui): Files picks and lists the fixture console's card, so no UI file boots a NES"
  ```

## Task 20: The package-boundary fixtures' console-shaped package is no longer called mesen

**Files:**
- Create: `packages/native/test/packages/read/ConsoleN8Declared.json`, `.../read/ConsoleN8WireDeclared.json`,
  `.../refused-native/ConsoleN8Undeclared.json`
- Delete: `packages/native/test/packages/read/MesenN8Declared.json`, `.../read/MesenN8WireDeclared.json`,
  `.../refused-native/MesenN8Undeclared.json`
- Modify: `packages/native/test/packages/refused-native/N8WireUndeclared.json`,
  `packages/native/cmake/tests.cmake:537-541,567`

The rule under test is the declared-dependencies boundary; the fixture is "a console package reaching the N8 pack",
named after Mesen only because Mesen was that package. It becomes `console`, target `retroplug-console`.

- [ ] **Step 1: The three renamed fixtures.** Create `read/ConsoleN8Declared.json`:
  ```json
  {
    "package": "console",
    "declared": [
      "node-sdk",
      "n8"
    ],
    "devDeclared": [],
    "test": false,
    "links": [
      "retroplug-console=retroplug-node-sdk",
      "retroplug-console=retroplug-n8"
    ],
    "includes": [
      "retroplug-console=@PACKAGES@/n8/native/src"
    ],
    "owners": [
      "retroplug-node-sdk=node-sdk",
      "retroplug-n8=n8"
    ]
  }
  ```
  `read/ConsoleN8WireDeclared.json`:
  ```json
  {
    "package": "console",
    "declared": [
      "node-sdk",
      "n8-wire"
    ],
    "devDeclared": [],
    "test": false,
    "links": [
      "retroplug-console=retroplug-node-sdk",
      "retroplug-console=retroplug-n8-wire"
    ],
    "includes": [
      "retroplug-console=@PACKAGES@/n8-wire/native/src"
    ],
    "owners": [
      "retroplug-node-sdk=node-sdk",
      "retroplug-n8-wire=n8-wire"
    ]
  }
  ```
  `refused-native/ConsoleN8Undeclared.json`:
  ```json
  {
    "package": "console",
    "declared": [
      "node-sdk",
      "system"
    ],
    "devDeclared": [],
    "test": false,
    "links": [
      "retroplug-console=retroplug-node-sdk",
      "retroplug-console=retroplug-n8"
    ],
    "includes": [],
    "owners": [
      "retroplug-node-sdk=node-sdk",
      "retroplug-n8=n8"
    ]
  }
  ```
  Then `git rm` the three `MesenN8*.json` files. In `refused-native/N8WireUndeclared.json`, `"package": "mesen"`
  becomes `"package": "console"` and both `retroplug-mesen=` prefixes become `retroplug-console=`.
- [ ] **Step 2: `tests.cmake`.** Replace
  ```cmake
      # A Mesen-shaped package reaching the N8 pack must declare it.
      "MesenN8Undeclared|links retroplug-n8, a target of the n8 package, which mesen does not declare"
  ```
  with
  ```cmake
      # A console package reaching the N8 pack must declare it.
      "ConsoleN8Undeclared|links retroplug-n8, a target of the n8 package, which console does not declare"
  ```
  replace `"N8WireUndeclared|links retroplug-n8-wire, a target of the n8-wire package, which mesen does not declare"`
  with `"N8WireUndeclared|links retroplug-n8-wire, a target of the n8-wire package, which console does not declare"`,
  and in the `foreach(_rp_read IN ITEMS ...)` list replace `MesenN8Declared MesenN8WireDeclared` with
  `ConsoleN8Declared ConsoleN8WireDeclared`.
- [ ] **Step 3: Reconfigure** (the configure runs every boundary fixture):
  ```sh
  cmake -S . -B build
  git grep -n "MesenN8\|which mesen does not" -- packages cmake
  ```
  Expected: the configure exits 0; the grep prints nothing.
- [ ] **Step 4: Commit.**
  ```sh
  git add packages/native/test/packages/read/ConsoleN8Declared.json \
    packages/native/test/packages/read/ConsoleN8WireDeclared.json \
    packages/native/test/packages/refused-native/ConsoleN8Undeclared.json \
    packages/native/test/packages/refused-native/N8WireUndeclared.json packages/native/cmake/tests.cmake
  git commit -m "build: the boundary fixtures' console package is a console, not mesen"
  ```

## Task 21: Every pure-tier file is bundled against the desktop product

**Files:**
- Modify: `packages/retroplug/scripts/run-tests.mjs` (the Task 4 block and `runOne`),
  `packages/retroplug/test/_stubNes.ts` (header), every file whose first line is `// @rp-test-product desktop`, `packages/retroplug/test/systems/fixtures.ts`,
  `packages/retroplug/testing/mockBackend.ts:843-846`

With every retarget in, no pure-tier file needs Mesen's registries: the runner bundles every file against the desktop
product, which proves it (a file still reaching Mesen fails here), and the marker goes.

- [ ] **Step 1: Confirm no pure-tier file imports Mesen.**
  ```sh
  git grep -n "@retroplug/mesen" -- packages/retroplug/test packages/retroplug/testing 'packages/*/ts/test'
  ```
  Expected: no output.
- [ ] **Step 2: The runner.** In `run-tests.mjs`, replace the Task 4 block after `generate();` with:
  ```js

  // Every file is bundled against the desktop product's registries (the dev list without the console packs only it
  // links), through the resolver the per-product bundles use: the pure tier holds the shell to the consoles RetroPlug's
  // own packages and test fixtures register, and test/_stubNes.ts claims `nes` with no other console claiming it.
  generate({ product: "desktop" });
  const { productGenerated } = createRequire(import.meta.url)("../../../tools/product-generated.js");
  const DESKTOP_TREE = join(REPO, "build/products/desktop/packages/retroplug");
  // A test file (and the shared mock) imports some generated modules directly: those imports are redirected too.
  const IMPORTERS = [join(PKG, "test"), join(PKG, "testing")];
  ```
  In `runOne`, delete the `source`/`product` reads and the two `BUILD FAILED` refusals added in Task 4, and replace
  `      ...(product ? { plugins: [productGenerated({ dir: DESKTOP_TREE, alsoFrom: IMPORTERS })] } : {}),` with
  `      plugins: [productGenerated({ dir: DESKTOP_TREE, alsoFrom: IMPORTERS })],`. If `readFileSync` is no longer used, drop it from the
  `node:fs` import.
- [ ] **Step 3: The markers go.** List them and delete the first line of each with the Edit tool:
  ```sh
  git grep -l "^// @rp-test-product desktop" -- packages
  ```
  Expected list (from Tasks 4, 5, 7, 8, 11, 12, 13, 15, 16): `test/consoles/stub-nes.test.ts`,
  `test/system-settings/registry.test.ts`, `test/systems/store-graph.test.ts`, `test/consoles/registry.test.ts`,
  `test/paths/siblings.test.ts`,
  `test/menu/recorded-trees.test.ts`, `test/menu/n8-sd-ops.test.ts`, `test/menu/headless-model.test.ts`,
  `test/services.test.ts`, `test/graph/build-graph.test.ts`, `test/graph/build-graph-role-goldens.test.ts`,
  `test/project/migrate-core.test.ts`, `test/project/migrate-core-unclaimed.test.ts` (the v1 fix 808cde689),
  `test/project/migrate-role-rename.test.ts`,
  `test/project/migrate-string-enums.test.ts`, `test/project/migrate-v3-frozen.test.ts`. In `_stubNes.ts`'s header,
  replace "A file that imports it starts with the line\n// `// @rp-test-product desktop` and imports it directly: the
  runner then bundles it against the desktop product's\n// registries, since the dev list's own `nes` console would
  refuse a second one (scripts/run-tests.mjs)." with "The pure tier bundles every file against the desktop product's
  registries\n// (scripts/run-tests.mjs), where no other console claims `nes`." (rewrap). In `stub-nes.test.ts`, the
  header's last sentence "Bundled against the desktop product, so no other console claims `nes`." stays true.
- [ ] **Step 4: The Mesen ROM builders and the mock's GBA title go.**
  ```sh
  git grep -n "nesRom\b\|nesRomBattery\|gbaRom\|smsRom\|ggRom" -- packages tools
  ```
  Expected: only their definitions in `packages/retroplug/test/systems/fixtures.ts`. Delete `GBA_LOGO`, `gbaRom`,
  `nesRom`, `nesRomBattery`, `segaRom`, `smsRom` and `ggRom` from that file. In `mockBackend.ts`, replace
  ```ts
        // The title field of the node's console, as each core's CoreRom reads it: a Game Boy's and a GBA's, printable
        // ASCII up to the first byte that is not (a title filling its 15 bytes stops before the CGB flag at $0143).
        const type = this.systemNodes.get(system)?.type;
        const [start, length] = type === "rp.sameboy.gb" ? [0x134, 16] : type === "rp.mesen.gba" ? [0xa0, 12] : [0, 0];
  ```
  with
  ```ts
        // The title field of the node's console, as its core's CoreRom reads it: a Game Boy's, printable ASCII up to the
        // first byte that is not (a title filling its 15 bytes stops before the CGB flag at $0143). Any other console
        // here answers an empty title.
        const type = this.systemNodes.get(system)?.type;
        const [start, length] = type === "rp.sameboy.gb" ? [0x134, 16] : [0, 0];
  ```
- [ ] **Step 5: The guard still guards Mesen's ids.**
  ```sh
  pnpm test source-literals/no-cart-literals 2>&1 | grep "# the registry's ids" | diff - .superpowers/mesen-extraction/guard-ids.txt
  ```
  Expected: no diff. The registry no longer holds Mesen here, and `DEPARTED_CONSOLES` keeps every id it had. (The
  freeze's own case now finds no `mesen` console and compares nothing, as designed.)
- [ ] **Step 6: Gate P, and the count.** Expected: exit 0, and the pure tier's file count is Task 0's plus one
  (`consoles/stub-nes`). A file failing here still reaches Mesen through something the inventory missed: stop and
  report it with the failure.
- [ ] **Step 7: Commit.**
  ```sh
  git add packages/retroplug/scripts/run-tests.mjs packages/retroplug/test/_stubNes.ts \
    packages/retroplug/test/systems/fixtures.ts packages/retroplug/testing/mockBackend.ts \
    packages/retroplug/test/consoles/stub-nes.test.ts packages/retroplug/test/system-settings/registry.test.ts \
    packages/retroplug/test/systems/store-graph.test.ts \
    packages/retroplug/test/consoles/registry.test.ts packages/retroplug/test/paths/siblings.test.ts \
    packages/retroplug/test/menu/recorded-trees.test.ts packages/retroplug/test/menu/n8-sd-ops.test.ts \
    packages/retroplug/test/menu/headless-model.test.ts packages/retroplug/test/services.test.ts \
    packages/retroplug/test/graph/build-graph.test.ts packages/retroplug/test/graph/build-graph-role-goldens.test.ts \
    packages/retroplug/test/project/migrate-core.test.ts packages/retroplug/test/project/migrate-role-rename.test.ts \
    packages/retroplug/test/project/migrate-core-unclaimed.test.ts \
    packages/retroplug/test/project/migrate-string-enums.test.ts packages/retroplug/test/project/migrate-v3-frozen.test.ts
  git commit -m "test: the pure tier bundles every file against the desktop product, which links no Mesen"
  ```
  Before committing, `git grep -l "@rp-test-product" -- packages` must print nothing.

## Task 22: The gate: no native or UI file needs the Mesen pack

**Files:** none (no commit, unless a fix is needed, which is a stop-and-report).

The runners' proof switch (`packages/retroplug/scripts/run-native-tests.mjs:47-63`, `run-ui-tests.mjs:45-63`): with
`RP_TEST_WITHOUT_PACK=mesen` the default mode drops `mesen` from the prelude's must-load list, skips the "staged beside
the host" check and sets `RETROPLUG_NO_BUNDLED_PACKS=1`, so a staged Mesen cannot leak in; a file that still needs the
pack fails, and the run ends `# N/M native test file(s) FAILED: ...` with exit 1. It is the default mode's switch only
(under `--packs` it exits 1 at once). `pnpm test:native` and `pnpm test:ui` pass the environment through.

- [ ] **Step 1: The native tier without Mesen.**
  ```sh
  RP_TEST_WITHOUT_PACK=mesen pnpm test:native
  ```
  Expected: the first line `# RP_TEST_WITHOUT_PACK=mesen: a proof run without the mesen pack; a file that fails needs
  it`, then `# <n> native test file(s) passed`, exit 0, and the skip baseline accepted. A failing file, or a skip count
  above the baseline, is a file that still needs Mesen: stop and report it.
- [ ] **Step 2: The UI tier without Mesen.**
  ```sh
  RP_TEST_WITHOUT_PACK=mesen pnpm test:ui
  ```
  Expected: as above for the UI runner (`# <n> UI test file(s) passed`), exit 0.
- [ ] **Step 3: The pure tier and the tree.**
  ```sh
  git grep -n "@retroplug/mesen\|rp\.mesen\." -- packages/retroplug/test packages/retroplug/testing packages/retroplug/test-native packages/retroplug/test-ui 'packages/*/ts/test' tools/fixtures
  ```
  Expected: only `packages/retroplug/test/source-literals/no-cart-literals.test.ts` (the frozen `rp.mesen.*` node
  types).
- [ ] **Step 4: Gate F+ once more, from a full build.** `cmake --build build -j$(nproc)`, then the nine commands.
  Expected: all exit 0.
- [ ] **Step 5: Report** the two proof runs' summary lines, the grep's output and Gate F+'s results. The coverage
  review (`.superpowers/mesen-extraction/coverage-map.md`, by a reviewer who did not write these changes) maps every
  deleted case against Appendix A before anything is pushed.

## Found while planning

Points where the code disagreed with, or sharpened, the design. The plan takes the resolution stated; none changes
what the design asks for.

1. **The stub cannot be committed in the pure tier while Mesen is linked.** The pure tier's registries are the `dev`
   product's, which link Mesen's NES descriptor, and the consoles registry refuses a second descriptor claiming `nes`.
   The plan adds a per-file opt-in (`// @rp-test-product desktop`) that bundles a file against the `desktop` product,
   and Task 21 makes it every file's product. After this plan `run-tests.mjs` generates and bundles against `desktop`
   explicitly; part 4, which folds `dev` into `desktop`, should keep that product name or adjust the runner.
2. **`ProtocolNodes.test.cpp`'s NES rig rows go onto the stub, not the fixture.** Design 4.1.4 says they follow the role
   goldens "onto the fixture", while 4.2 puts the role goldens' N8 rows on the stub; the rig rows are those N8 rows.
   On the stub, `rp.n8.midi-to-fifo` keeps running in buildGraph's composed per-role graph (inventory hard case H1) and
   the rig's recorded digests do not move (probes stand in for every system). `kSystemTypes` gains both
   `rp.consolefix.tone` (as the design says) and `rp.stubnes.nes`.
3. **build-graph.json's cart column holds no expansion volume.** No NES model in it carries `expansionVolume`; its
   cart column is a bare `rp.n8.nes` node, and `BuildGraphGoldens.test.cpp` requires that file's rows place no cart
   (`CHECK(goldens.carts == 0)`), so the moved rows place none. The fixture cart's `expansionVolume` param is still
   needed, by `build-graph.test.ts`'s and `store-graph.test.ts`'s cart-param cases.
4. **The ts-harness `menu-model` NES half cannot use the stub**: it runs in the CLI tier, and the stub is pure-tier
   only. Its NES half is deleted; the pure tier's `headless-model` devices case holds the same "no N8 probe" assertion
   on the stub, and a real-NES twin is handed to the Mesen plan.
5. **The role goldens' `audio/lone-nes/*` rows carry the N8 role but go to the fixture**, with trackfix's roles and the
   fixture cart: their subject is a lone console's split plus the cart fan-out, and the stub declares no splits.
6. **The gates.** Design 5 asks every 4.1 commit to pass all six suites. A diff confined to pure-tier test files cannot
   reach the native, UI, plugin or CLI tiers (they bundle none of those files, and import only GB builders from
   `test/systems/fixtures.ts`), so such tasks run Gate P; every task touching a fixture, a golden the C++ reads, a
   runner, a tool or a native or UI file runs the wider gate it names, and Task 22 runs Gate F+ at the end.
7. **A pre-existing classifier disagreement.** `classifyRom` reads the registry's tiers shortest first and stops at the
   first answer; `detectPlatform` ranks every detector over the whole buffer. With the fixture console (16-byte tier,
   rank 9) beside the Game Boy (0x134 tier, rank 2), a file carrying both magics is `fixture` to the first and `gb` to
   the second, so `TONE`'s comment "Rank 9: never wins a tie with a real console's detection" is false under
   `classifyRom`. No retarget relies on it; it is not fixed here.
8. **Mechanisms left with no registered user.** Once Mesen leaves, no descriptor in the tree exercises
   `extensionOnly`, `nodeSettings` (the Game Gear), the deepest-tier extension tie-break or `providerHeaderBytes`, and
   no schema repairs a construct-time value to something other than its node's fallback (`store-resources`' deleted
   case). Their shell code stays, held only by the Mesen repo's tests through the SDK. A test-local descriptor in
   RetroPlug could hold them; the design does not ask for one.
9. **Windows would have lost its only params leg.** `reaper:win-params` is `params-vrc7`'s twin and
   `run-reaper-params.ps1` has no other runnable path, so retiring `params-vrc7` (design 2.5) would have retired both.
   The user decided (D2) to retarget them instead: Task 18 points both autoload paths at mGB's ROM file.
10. **`tools/bliptoaster-pack.sh` stays**: `sync:bliptoaster` (`tools/sync-cli-to-bliptoaster.sh:63`) uses it.

## Appendix A: Handed to the Mesen plan

Every case or row set this plan deletes from RetroPlug whose subject is a Mesen fact. Part 2
(`docs/mesen-out-2-mesen-plan.md`) owns the new tests; the coverage reviewer matches each row here to one there, or to
a retirement. Until part 2 lands, each is a coverage gap, acceptable only because nothing is pushed before the
coverage review passes.

| # | RetroPlug file (task) | Case or row set deleted | What it asserted |
|---|---|---|---|
| 1 | `test/consoles/recorded.ts` + `cases.ts` (8) | `RECORDED_CLASSIFY`'s 77 non-GB rows: inputs `gbaRom`, `nesRom`, `nesRomBattery`, `sms8200Rom`, `nes2Mmc5Rom` (NES 2.0 MMC5), `nromRom` crossed with every extension; the GB fixtures under `.nes`, `.sms`, `.gg` (9 rows); `garbage` under `.nes`, `.sms`, `.gg`; synthetic NES, GBA and 3-byte-NES rows; the two polyglots (NES over GB, GBA over GB); the 19 Sega rows; the nes/gba/sega precedence rows | `classifyRom`'s answer for each (gba 10, gg 8, nes 28, sms 18, plus the moved unknown and gb answers) and its reads (`[0x134]` or `[0x134, 0x8200]`) |
| 2 | `test/consoles/recorded.ts` + `cases.ts` (8) | `RECORDED_BATTERY`'s 10 non-GB rows | `romHasBattery`: NES 5 rows (flags 6 bit 1), GBA 1 (true), SMS 3 and GG 1 (always true) |
| 3 | `test/consoles/recorded.ts` + `cases.ts` (8) | `RECORDED_KNOBS`' 598 rows: `rp.mesen.nes` 416 (13 own fields plus `enableFm`, `fastBoot`, `nope`, by 26 values), `rp.mesen.gba` 78, `rp.mesen.sms` 104 | `systemKnobs` settings, construct and params, and `droppedKnobs`, per field and value |
| 4 | `test/consoles/recorded.ts` (8) | `RECORDED_STREAMS`' 12 NES, GBA and SMS rows | the perChannel streams: NES mode 0 mix, 1 pins (6 buses), 2 pins plus mix ref (8), 3 channels (10); GBA and SMS mix only |
| 5 | `test/consoles/cases.ts` (8) | `OWN_FIELDS` and `FOREIGN_FIELDS` for `rp.mesen.nes`, `.gba`, `.sms` | each Mesen node type declares exactly its own fields and none of another's |
| 6 | `test/consoles/registry.test.ts` (8) | in "the registry holds the consoles ...": `platformEntry("gg")?.nodeSettings` and the platform order | the Game Gear's node needs `{ gameGear: true }`; Mesen's platforms register as `gba, nes, sms, gg` after the product's |
| 7 | `test/consoles/registry.test.ts` (8) | in "a ROM is read in two tiers ...": the SMS and headerless `.gg` reads | a Sega header costs the deep read (`[0x134, 0x8200]`); a headerless `.gg` classifies by extension on the second read |
| 8 | `test/paths/rom-format.test.ts` (8) | `"nes: iNES magic at offset 0"`, `"gba: Nintendo logo at 0x04"`, `"priority: NES beats a GB logo, GBA beats a GB logo"` | the NES and GBA magics, and their rank over a GB logo |
| 9 | `test/paths/rom-format.test.ts` (8) | the six `"sega: ..."` cases (bank-end offsets, copier header, region nibble, unfilled nibble with extension, headerless by extension, header reachable in the read buffer) | Sega detection: TMR SEGA at each bank end, a 0x200 copier shift, region 4 sms / 6 gg, extension fallback and default sms, extension-only classification, the truncation guard |
| 10 | `test/paths/rom-format.test.ts` (8) | in `"precedence: real content always beats the extension"`: the NES, GBA and Sega lines | NES content over `.sms`, GBA over `.sms`, a region nibble over a contradicting extension |
| 11 | `test/paths/siblings.test.ts` (8) | the `.gba`, `.nes`, `.sms`, `.gg` candidates | `siblingRomCandidates` lists Mesen's extensions, in its descriptor order, after the Game Boy's |
| 12 | `test/system-settings/registry.test.ts` (5) | `"systemRoleFor: ..."`'s Mesen half | `MESEN_ROLE.schema.parse({})` is its full default object (15 fields, `driveRealCart: true` among them), category `system` |
| 13 | `test/system-settings/registry.test.ts` (5) | `"mesen schema: fills defaults + defaults an unknown region"` | `{ region: 99 }` parses to `"auto"`; `{ removeSpriteLimit: true }` is the defaults plus that field |
| 14 | `test/system-settings/registry.test.ts` (5) | `"mesen schema: expansion volume is a whole percent, as its node takes it"` | 25.7 to 26, 25.2 to 25, -5 to 0, 250 to 200, NaN to 100 |
| 15 | `test/system-settings/registry.test.ts` (5) | the provider order's Mesen lines | `kinds("mesen", "nes", ...)` is `["mesen", "nes-n8-midi"]`; `kinds("mesen", "gba", ...)` is `["mesen"]` |
| 16 | `test/system-settings/registry.test.ts` (5) | `"every field a system role's schema fills reaches some system node"`'s Mesen half | every `mesen` field is a setting, construct field or param of some `rp.mesen.*` node, and the construct fallbacks equal the schema's defaults |
| 17 | `test/system-settings/registry.test.ts` (5) | `"defaultRoles: ..."`'s NES line | `defaultRoles("mesen", "nes", ...)` is the `mesen` role at its defaults alone |
| 18 | `test/system-settings/construct-settings.test.ts` (5) | `"adopt gives the node the saved mesen (NES) role config, its construct-time fields included"` | the boot settings carry `region`, `removeSpriteLimit`, `sdRoot`, `fifo`, every construct default (`fifoDepth`, `fifoBytesPerSecond`, `n8Link`, `n8LinkRttUs`, `channelExportMode`), and no `gameGear` |
| 19 | `test/system-settings/store.test.ts` (5) | `"a NES system auto-gets the mesen system role; editing region crosses to the emulator in the document"` | a NES gets the `mesen` role's defaults; a region edit publishes the full `rp.mesen.nes` settings with params `{ gain, expansionVolume: 100 }` |
| 20 | `test/system-settings/serialize.test.ts` (5) | `"a customized NES (mesen) role round-trips through serialize → parse → adopt"` | a `mesen` role with `region: "pal"` round-trips with its full default object |
| 21 | `test/systems/battery.test.ts` (6) | `"romHasBattery: NES reads iNES flags6 bit 1"`, `"... GBA and short headers ..."`, `"romHasBattery: SMS/GG default on ..."` | NES: plain false, battery true, `0x02` true, `0x01` false, 4-byte header false; GBA true; SMS and GG true, even with an empty header (smsggdj's reason) |
| 22 | `test/systems/kind.test.ts` (6) | the NES and GBA rows | `.nes` places `rp.mesen.nes` on `nes` with core `mesen`; `.gba` places `rp.mesen.gba` on `gba` with core `mesen` |
| 23 | `test/systems/store-resources.test.ts` (6) | `"a stored construct value the schema repairs takes the rebuild it needs, rather than a refused document"` | a stored `fifoDepth: 2_000_000` reaches the document as 0 (the schema's repair) and the next edit rebuilds at `1 << 20` (the review restored the shell mechanism in RetroPlug on a test-local `repairfix` console, f01a99196, and Mesen holds the NES half) |
| 24 | `test/systems/store-resources.test.ts` (6) | the `fifo` and `fifoDepth` construct edits (now `layout` and `sdRoot`), and the sparse-config case's `n8LinkRttUs` 2200 default line | a Mesen construct-time edit rebuilds the system, and a sparse Mesen config's document names `n8LinkRttUs` at its 2200 default (Mesen's `test/cli/construct-edit.test.ts` holds the first already: confirm; the 2200 default is also in rows 27 and 37) |
| 25 | `test/systems/store-graph.test.ts` (7) | `"an adopt never reports a key its document supplies itself (a Game Gear's gameGear)"` | a Game Gear classified by its region nibble boots with `gameGear: true` and no repair note |
| 26 | `test/systems/store-graph.test.ts` (7) | `"a hand-edited sdRoot that is not a string loads at the node's empty root, not a failed load"` | `sdRoot: null` boots with `sdRoot: ""` and the note `dropped sdRoot null` |
| 27 | `test/systems/store-graph.test.ts` (7) | the repair-log case's Mesen half | fractional `fifoDepth`, `fifoBytesPerSecond`, `n8LinkRttUs` are dropped and noted, their defaults 0, 0, 2200 written; `region: "PAL"` and `expansionVolume: "40"` dropped; `fifo: "futureBuild"` becomes `"instant"` |
| 28 | `test/systems/store-graph.test.ts` (7) | `"a replace takes the slot of the system it replaces"`'s NES line | a NES replace boots `rp.mesen.nes` with `channelExportMode: "mix"` |
| 29 | `test/menu/leaves.test.ts` (10) | `"the System submenu shows NES core knobs for a NES system ..."`'s NES half | the shell renders "Region: Auto", "Remove Sprite Limit: Off", "APU Latency: 1.4 ms", "Expansion Volume: 100% (unity)", "Drive Real Cart: On", "SD Card: Scratch" for a NES, and no `sys-model` (Mesen's `ui.test.ts` checks ids and gates, not labels) |
| 30 | `test/menu/leaves.test.ts` (10) | `"SD Card picks the folder the NES's emulated N8 card maps to, and Use Scratch SD Card puts it back"` | on a NES, the pick rebuilds the system with `settings.sdRoot`, "Use Scratch SD Card" writes `""`, and the label reads "SD Card: Scratch" again (`ui.test.ts:58` holds the builder only) |
| 31 | `test/menu/leaves.test.ts` (10) | `"Audio Routing offers no pin modes for a single SMS or Game Gear, only Channels"` | SMS and GG get Channels and no Pins; a GG classifies from region nibble 6 |
| 32 | `test/menu/leaves.test.ts` (10) | the NES legs of the pin-mode, Link Group and Save SRAM cases | the NES declares `splits.pins` (both pin modes after Channels), has no link cable (Link Group hidden for a NES peer), and its iNES battery bit drives the Save SRAM rows |
| 33 | `test/menu/recorded-cases.ts` + `recorded-matrix.json` (11) | cases `gba`, `nes`, `sms`, `gg` | Mesen's whole instance menu trees and every cycler's steps (`sys-nes-*`, `sys-sms-fm`: the values each writes, `expansionVolume` 0 to 200, the `driveRealCart` toggle), and the NES Pins rows |
| 34 | `test/menu/recorded-cases.ts` + `recorded-matrix.json` (11) | case `hand-nes` | the fallback labels and writes for a hand-edited `mesen` config (`region: "no-such-region"`, `removeSpriteLimit: "yes"`, `apuLatencyMs: 99`, `expansionVolume: -5`, `driveRealCart: 1`, `enableFm: "off"`) |
| 35 | `test/menu/recorded-matrix.json` (11) | the `sys-nes-*` rows inside `nes-n8`, `start-n8`, `standalone-start`, `nes-launchpad`, `nes-multi`, `hand-controller`, `standalone-*`, and `n8-load-rom`'s `*.gba *.sms *.gg` | the same rows as 33 on a NES hosting the shell's cases, and the N8 Load ROM dialog offering Mesen's extensions |
| 36 | `test/graph/build-graph.test.ts` (13) | the NES split, tap and stream lines of the split, lane, PerChannel and tap cases | NES channels split: `channels.sq1, sq2, tri, noise, dmc` on lanes 0 to 4, PerChannel `out.out.1` sq1 to `out.out.9` dmc, 10 mono buses; pins split `pins.pulse, pins.tnd, pins.expansion` on lanes 0 to 2 and mirrored pairs, too narrow at `multi(4)`; export mode 1 gives 6 mono buses; tap modes pins 1, channels 3 |
| 37 | `test/graph/build-graph.test.ts` (13) | the NES, GBA and SMS knob rows (`NES_CONSTRUCT`, the full-config row, the defaults row, the refusals row, the live-region row) | NES settings `region, removeSpriteLimit, apuLatencyMs, s5bNoise, mmc5PhaseReset: "n8", sdRoot, fifo, fifoDepth: 0, fifoBytesPerSecond: 0, n8Link: "auto", n8LinkRttUs: 2200, channelExportMode: "mix"` and params `{ gain, expansionVolume }`; GBA takes none of a `mesen` config; SMS takes `enableFm`, default true; `region: "PAL"`, `apuLatencyMs: 9`, `removeSpriteLimit: 1`, `expansionVolume: "40"` dropped, `s5bNoise: "n8"` kept; `exportModeOf("rp.mesen.nes", { channelExportMode: "individualMono" })` is 3 |
| 38 | `test/graph/build-graph.test.ts` (13) | the cart cases' NES and GBA lines | the N8 cart on a Mesen NES takes the system's `expansionVolume` as its param; the NES's `driveRealCart` opt-out does not apply to a GBA |
| 39 | `test/graph/engine-graph.test.ts` (13) | the lone-NES arms | a lone NES under pinSplit arms tap mode 1, under channelSplit mode 3 |
| 40 | `test/graph/golden/build-graph.json` (14) | the 420 NES, GBA and SMS rows (sets `nes`, `nes-built-pins`, `nes-built-pins-ref`, `nes-built-channels`, `gb-nes`, `lone-nes-id-4`, and the Mesen systems of `two-link-groups`, `group-of-one`, `nine-mixed`, `sparse-ids`) | buildGraph's documents for `rp.mesen.nes` in each export mode (with its `rp.n8.nes` cart), `rp.mesen.gba` and `rp.mesen.sms`, under all 42 routings and shapes; and that each plans on an engine with Mesen loaded |
| 41 | `test/graph/golden/build-graph-roles.json` (15) | the Mesen content of `every-node/*`, `audio/lone-nes/*`, `audio/two-nes-and-gg/perSystem` | `rp.mesen.nes` with the N8 role and knobs `region: "pal"`, `removeSpriteLimit`, `apuLatencyMs: 2`, `s5bNoise: "chip"`, `mmc5PhaseReset: "chip"`, `expansionVolume: 40` (cart param 40); SMS and GBA with gain alone; a lone NES's channels and pins splits with the N8 cart; two NES and a Game Gear per system |
| 42 | `test/meta.test.ts` (9) | the rebuild-key case on `rp.mesen.nes` | `region` and `removeSpriteLimit` are live; `fifo` and `n8Link` are construct-time (a change under a live id is refused) |
| 43 | `test/render/render-classify.test.ts` (9) | the NES, GBA and SMS lines of `splitConsoles` and the refusals | "NES" is among the pins and channels consoles, "Game Boy Advance" in neither; the gba channels and sms pins refusal texts |
| 44 | `test/render/ui-seam.test.ts` (9) | `validSplits` for nes, gba, sms, gg | nes `[mix, channels, pins]`; gba, sms, gg `[mix]` |
| 45 | `test/project/migrate-v3-frozen.test.ts` (16) | `"every frozen mesen.region value is still one the package accepts"`, `"every frozen mesen.channelExportMode value is still one the package accepts"` | `V3_ROLE_ENUMS.mesen`'s lists are accepted by Mesen's current `REGION_VALUES` and `CHANNEL_EXPORT_VALUES` (the Mesen repo keeps a literal copy, design 3.1) |
| 46 | `test/project/migrate-core.test.ts` (16) | the v1 `gba` row and the `mesen` core | a v1 NES and GBA backfill `core: "mesen"` when Mesen is loaded |
| 47 | `test/project/provenance.test.ts` (16) | the Mesen half of `"a built-in package is recorded by its id, and by its pack.json name ..."` | a saved NES system's platform and `mesen` role are recorded as `{ id: "mesen", name: "Mesen" }` |
| 48 | `test/script/build-pack-halves.test.ts` (17) | `"Mesen's app half imports zod from the host"` | Mesen's real app half imports zod from the host, bundles no `ZodError`, and stays under 64 KiB |
| 49 | `tools/fixtures/ts-harness-console/tests/console.test.ts` (17, dropped) | `"a NES image boots on Mesen with the n8 MIDI role"` | the CLI boots a NES on Mesen with `nes-n8-midi` attached (the boot is in Mesen's `test/cli/app-cores.test.ts`; the `nes-n8-midi` attach is not, and is to be added there) |
| 50 | `tools/fixtures/ts-harness-console/tests/menu-model.test.ts` (17) | the NES half of `"menuModel loads the packs' ui halves, and pins the devices off"` | the SDK's `menuModel` on a real NES shows no `n8` rows and probes no device |
| 51 | `packages/retroplug/test-ui/files.test.ts` (19) | the NES half of the Files case | the Files view beside a real NES's emulated card: "SD Card: Scratch" first, the card titled "SD Card", BlipToaster booted from `resources/roms` |

Retired, not moved (design 2.5, as the user's decision D2 amends it), all in Task 18:
- `test-native/nes-bench.test.ts`: a work entry in the Mesen repo's README "Known gaps" (part 2's Task 9).
- The Reaper legs `n8-midi-timing`, `sms-sync` and `gg-sync`, with `author-nes-rplg.ts`, `author-sms-rplg.ts`,
  `tools/author-{nes,sms}-rplg.js`, `tools/smsggdj-pack.sh` and `tools/reaper-{nes-timing,sms}-author.lua`: parked, not
  handed over. Part 4's spec/07 entry "A DAW harness in the SDK" says how they return (the SDK gains the plugin
  binaries and the Reaper harness; `n8-midi-timing` then returns in the Mesen repo, `sms-sync` and `gg-sync` in
  smsggdj's) and names e337fdcac, where they last existed. The Mesen repo's "Known gaps" names `n8-midi-timing` and
  points at that entry.
- Not retired: `params-vrc7` (now `params-autoload`) and `win-params` stay in RetroPlug, retargeted onto mGB; what they
  held of BlipToaster's per-chip VRC7 tables is BlipToaster's pack's, not Mesen's, and no other test reaches it.

Dropped as already in the Mesen repo: `test-native/smsSyncSong.ts` (copies in Mesen's `test/cli` and `test/parity`).
