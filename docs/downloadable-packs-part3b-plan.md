# Downloadable packs part 3b: the tests move. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every case whose subject is Mesen runs in the Mesen repo (`tommitytom/RetroPlug-mesen`, mounted here at
`packages/mesen`) on `retroplug-cli`'s public SDK, and RetroPlug's own tests depend on no outside console pack: a shell
case that rode a NES rides a Game Boy (mGB) or RetroPlug's own fixture console pack instead.

**Architecture:**
- **Three milestones, three push gates.** 3b-1 is RetroPlug alone: the SDK grows the calls the moved cases need, the
  CLI's test command counts skips, the CLI serves the UI contract modules, a fixture console pack (`consolefix`)
  exists, and every shell case that rode a NES moves onto it or onto mGB. 3b-2 moves the single-file tests: the Mesen
  repo gains them, pinned to 3b-1's SDK, and RetroPlug deletes them. 3b-3 moves the parity groups byte-identically and
  re-records RetroPlug's mixed groups on Game Boys.
- **A moved case is a translation, never a relaxation.** It keeps every assertion, threshold and expected value; only
  the means change (`bootSession()` for the shell's stores, `"retroplug-cli"` for every import, paths relative to the
  Mesen repo's root). A case that cannot be translated without weakening it stops the task.
- **A moved golden is the same bytes.** Each parity baseline entry that moves is the entry RetroPlug holds, and the
  Mesen repo's run compares against it unchanged on `linux-x64-gnu13`.
- **The pin rule from 3a holds:** the Mesen repo's `sdk.json` names a green RetroPlug commit, so each Mesen milestone
  pins the previous RetroPlug gate.

**Tech Stack:** TypeScript (the CLI SDK, `retroplug-cli test`), C++20 (the fixture console's native half), CMake,
Bash, Node (runners; never Python), GitHub Actions.

---

## Where this sits

[The part 3 design](downloadable-packs-part3-design.md) section 4 is this milestone. Part 3a built the SDK and the
Mesen repo's own CI ([its plan](downloadable-packs-part3a-plan.md); RetroPlug `37765dce6` and `dd1d238c8`, Mesen
`ea6f021`, `sdk.json` pinning `ab050ff73`).

**The user's decisions (2026-12-05), on top of the design's:**
- **No RetroPlug test depends on an outside console pack** ("imagine that someone else completely unrelated to my work
  made a megadrive pack. would the tests be in my repo? nope."). A shell case that needs some console pack runs on a
  fixture console pack RetroPlug owns. Mesen stays loaded by RetroPlug's tiers only for the risa, smsggdj and
  BlipToaster cases, whose packages are still in this tree until part 6 (the design's "stays until part 6").
- **The GBA cases move and skip in the Mesen repo's CI**: nanoloop is a commercial ROM in the sibling resources tree, so
  they run by hand there.
- **The routing groups become all Game Boy here**, and the mixed SameBoy-plus-Mesen versions are not kept anywhere.

**The sort** (read-only surveys, 2026-12-05, kept in `.superpowers/part3b/inventory-{a,b,c}.md` and
`fixture-console-design.md`; this plan restates every decision it acts on):

| Tier | Moves | Game Boy or fixture here | Stays until part 6 | Boots nothing |
|---|---|---|---|---|
| test-native, single files (90 files) | about 80 cases | about 25 | about 60 | the rest |
| parity (197 cases, 26 groups) | 72 (+3 in non-baseline files) | 36 | 9 | 80 |
| test-ui (54 files) | Mesen's UI rows (`packages/mesen/ts/test/ui.test.ts`) | 2 files | 5 files | the rest |
| hosts and harnesses | `retroplug-mesen-test` leaves `test:plugin` | `sdl:smoke`'s NES case, `reaper:two-instances-pack`, `test:cli-ts:packs`, `test:node` | `test:cli-ts`'s smsggdj legs, the smsggdj/risa/VRC7 Reaper legs | |

**What exists (read before starting):**
- `packages/retroplug/cli/sdk.ts` is the SDK's barrel (re-exports `bootSession`, `Timeline`, `renderTimeline`,
  `DirectGraph`, `test`/`expect`/`skip`, the DSP helpers); `cli/sdk-types.d.ts` (834 lines) is the hand-written
  declaration consumers compile against; `cli/sdkSurfaceCheck.ts` makes `pnpm typecheck` fail when the two drift (value
  NAME sets two-way, plain data types exactly; the declared interfaces are a curated narrower view, checked member by
  member where a line says so). Add a line there for every addition.
- `bootSession()` (`src/bootSession.ts`, re-exported by `cli/session.ts`) returns the shell's real `Session`: the real
  backend, `ProjectStore` (as `project`), `SystemsStore` (as `project.systems`) and audio driver. So every call this plan
  declares already works at run time under `retroplug-cli`; what a moved case lacks is the declaration.
- `retroplug-cli test <dir>` (`cli/sessions/test.ts`) strips each `*.test.ts`, runs each file in a child
  `retroplug-cli` (`cli/childSession.ts`) with `RETROPLUG_USER_CONFIG_DIR=<out>/.cfg/<file>` (a fresh dir per file), in
  a pool (`--jobs`), and prints `PASS: n/m test file(s) ok`. The harness (`packages/testing/ts/harness.ts`) prints TAP:
  `ok N - name # SKIP reason` and a summary `# P passed, S skipped, F failed`; a skip is not a failure. Nothing in the
  CLI counts skips today.
- The native runner (`scripts/run-native-tests.mjs`) defines `__REPO_RESOURCES_DIR__` (`<repo>/resources`, committed
  ROMs), `__RESOURCES_DIR__` (the sibling tree, absent in CI), `__MGB_ROM__` (`packages/mgb/rom/mGB.gb`), `__CONFIG_DIR__`
  (per file), `__PARITY_DIR__`, `__SELF_BUNDLE__`; sets `RETROPLUG_DETERMINISTIC=1` for `parity/*` and
  `render-baseline`/`render-chunks`/`render-cli`; prepends `_packsPrelude.ts`, which fails when a pack in
  `__MODE_PACKS__` did not load (`["mesen"]`, or `["mesen","bliptoaster"]` under `--packs`).
- `scripts/skip-baseline.json` pins which files may skip and how many; a listed file that no longer runs, or has fewer
  cases, fails the ratchet. Rewrites therefore use mGB (committed, fixture-free), never LSDj (sibling tree).
- `packages/native/test/packs/fixture/` is the native fixture pack (nodes only, no console) the pack loader's C++ tests
  use; `packages/native/cmake/tests.cmake` adds it EXCLUDE_FROM_ALL.
- The SDK's `retroplug-cli` is built from the `desktop` product list, which links `sameboy`, `mgb`, `n8`,
  `bliptoaster`, `smsggdj` and `risa`. So in the Mesen repo `bliptoaster.nes` still gets BlipToaster's roles and the
  `nes-n8-midi` role, and an smsggdj ROM gets `sms-sync`: a moved case may name those role KINDS as strings, but may not
  import any `@retroplug/*` module. Part 6 takes those packages out of `desktop`; the moved goldens that ride their
  roles are re-recorded then, as a real change.
- The Mesen repo builds and tests with `tools/fetch-sdk.sh <out>` and `tools/ci.sh <sdk> <build>`; the CLI tests run
  from its root (`retroplug-cli --pack <build>/packs/mesen/<ver> test test/cli --out <build>/cli-test`), with
  `RETROPLUG_NO_BUNDLED_PACKS=1` and empty packs and config roots.

## Decisions this plan makes

- **The scratch directory is `backend.configDir()`**, declared: each CLI test file already gets its own config dir, so
  it is per file, portable to Windows and cleaned by the runner. `/tmp` and `__CONFIG_DIR__` both become it.
- **Fixture-gated moved cases live in `test/local/`** in the Mesen repo and are run by hand with the resources folder as
  a session argument (`retroplug-cli --pack <p> test test/local -- --resources <dir>`, read with `hostArgs()`). CI runs
  `test/cli` and `test/parity` with `--fail-on-skip`, so a CI-run case can never skip silently.
- **`retroplug-cli test` counts skips through a result file**, not by parsing output: it sets `RP_TEST_RESULT_FILE`
  per child, the harness writes `{passed, skipped, failed}` there when the variable is set, and the parent totals them.
  Parsing would miss a serial run, whose output is inherited, not captured.
- **The CLI serves `@retroplug/ui/contribution`, `@retroplug/ui/menu` and `@retroplug/ui/format`** (plain TS, no React)
  so a pack's `ui` half imports under it; `@retroplug/ui-react` stays the UI host's alone. Then Mesen's `ui.test.ts`
  moves to the Mesen repo and RetroPlug's pure tier stops running a pack's test (closes spec/07's "ui.test.ts stays in
  the pure tier").
- **The fixture console is `consolefix`**, in `packages/native/test/packs/console-fixture/`, as designed in
  `.superpowers/part3b/fixture-console-design.md` and restated in Task 4: a gated two-voice square wave whose "ROM" is a
  16-byte `.rpfix` file, a 32-byte battery, a savestate, a 16-byte RAM mirror, a framebuffer, one live field
  (`transpose`), one construct-time field (`layout`: `mix` or `split`), one publishing param (`level`), an honest
  `splits.pins`, and a MIDI passthrough protocol half. Not a workspace package, in no product, never staged beside a
  binary; a test opts in per file.
- **`retroplug-mesen-test` leaves RetroPlug's `test:plugin`**: the Mesen repo's four-platform matrix and RetroPlug's
  `mesen-downstream` job run it.
- **What stays here, Mesen-subject, by hand only:** `nes-bench` (a `RETROPLUG_PROFILE` benchmark the SDK's CLI is not
  built for) and `reaper:n8-midi-timing` (a DAW leg; the SDK has no plugin). Both become spec/07 lines.
- **A RetroPlug change that moves a Mesen golden** is re-recorded on a Mesen branch against the SDK built from that
  change, the RetroPlug change points `packages/mesen` at the branch commit (so `mesen-downstream` proves it), and once
  RetroPlug's run is green the branch bumps `sdk.json` to that commit and merges to Mesen's `main`. Written into spec/06
  and the Mesen repo's AGENTS.md in Task 15.
- **The pack's compiler is held, not assumed.** The SDK's `retroplug-sdk.json` names its compiler; under
  `RP_PARITY_REQUIRE_TARGET=1`, the Mesen repo's `tools/ci.sh` refuses a pack build whose compiler differs, so "on
  target" covers the pack as well as the CLI's `buildTarget()`.

## Rules for a moved test

Applied by Tasks 10, 11, 13 and 14 to every file they move. The destination is `packages/mesen/test/cli/<name>.test.ts`
(or `test/parity/`, `test/local/`), keeping RetroPlug's file name.

| RetroPlug | Mesen repo |
|---|---|
| `import { test, expect, skip } from "@retroplug/testing"` | `from "retroplug-cli"` |
| `../cli/session`, `../cli/timeline`, `../cli/pitch`, `../cli/dsp`, `../cli/reg-decode`, `../cli/audio-assert`, `../cli/spectrogram`, `../cli/wav` | `from "retroplug-cli"` (each is re-exported by `cli/sdk.ts`) |
| types from `../src/backend` (`ApuState`, `DebugEvent`, `ExpansionAudioState`, `BreakInfo`, ...) and the value `MemoryRegion` | `from "retroplug-cli"` |
| `createRealBackend()` + `new RecentStore` + `new ProjectStore` + `buildAppRegistry()` + `createAudioDriver()` | `const s = bootSession()`; then `s.backend`, `s.project`, `s.project.systems`, `s.audio` |
| `directGraph()` + `createAudioDriver()` | `const s = bootSession(); const g = new DirectGraph(s.backend, s.project.graph);` driven by `s.audio` |
| `project.systems.view()[0].id` after an `adopt` | the id `adopt` returned |
| `project.systems.clear()` | `removeSystem(id)` for each id in `systems()` |
| `project.systems.primary()` | `systems()[0]` |
| `__REPO_RESOURCES_DIR__ + "/roms/<f>"` | `"test/roms/<f>"` (the CLI tests run from the repo's root) |
| `__CONFIG_DIR__`, `/tmp/...` | `s.backend.configDir()` |
| `__RESOURCES_DIR__` (sibling fixtures) | `resourcesDir()` from `test/local/lib/resources.ts` (Task 9), and the file goes in `test/local/` |
| `test/systems/fixtures.ts`'s `nesRom()` / `nesRomBattery()` | `test/cli/lib/fixtures.ts` (Task 9) |
| `./smsSyncSong`, `./audio-levels-lib` | `test/cli/lib/smsSyncSong.ts`, `test/cli/lib/audio-levels-lib.ts` (Task 9) |

And:
- No `@retroplug/*` import and no path into RetroPlug's tree. Role kinds (`"nes-n8-midi"`, `"bliptoaster"`,
  `"sms-sync"`) are strings and stay.
- Every assertion, tolerance, expected value, render length and warm-up stays as it is. If a call has no SDK form
  (none should remain after Task 1), stop and report rather than weaken the case.
- Every system a case builds is removed once its state is read (AGENTS.md's test-speed trap); a case that leaked one
  in RetroPlug (`expansion-audio-state`'s `chipOf`) is fixed in the move.
- The file's header comment says what it proves, as RetroPlug's did, plus one line: `Moved from RetroPlug's
  test-native/<name>.test.ts (part 3b).` Comments wrap at 120 columns and never say "step N" or "Task N".

## File structure

**RetroPlug:**
- `packages/retroplug/cli/sdk-types.d.ts`, `cli/sdk.ts`, `cli/sdkSurfaceCheck.ts` (Task 1);
  `cli/sessions/test.ts`, `packages/testing/ts/harness.ts` (Task 2); the CLI's contract module set (Task 3).
- Create `packages/native/test/packs/console-fixture/` (Task 4): `CMakeLists.txt`, `pack.json`, `package.json`,
  `ConsoleFixture.cpp`, `ts/app.ts`, `ts/consoles.ts`, `ts/protocol.ts`, `roms/tone.rpfix`, `roms/tone-battery.rpfix`,
  `roms/refused.rpfix`, and `test/ConsoleFixture.test.cpp`; modify `packages/native/cmake/tests.cmake`.
- Runners (Tasks 5, 6): `packages/retroplug/scripts/run-native-tests.mjs`, `run-ui-tests.mjs`,
  `tools/run-cli-ts-tests.sh`, `tools/run-sdl-smoke.sh`, `tools/run-reaper-two-instances-pack.sh`,
  `tools/run-sanitizer.sh`, the root `package.json`.
- Tests rewritten here (Tasks 5, 7, 12, 15), listed in each task.
- Docs (Tasks 8, 12, 15): `spec/06-build-test.md`, `spec/07-remaining-work.md`, `spec/14-hosts-harnesses.md`,
  `docs/downloadable-packs-part3-design.md`, `docs/downloadable-packs-loading-design.md`, `AGENTS.md` if a rule moves.

**The Mesen repo:**
- `sdk.json` (Tasks 9, 13), `tools/ci.sh`, `test/roms/` (the BlipToaster mapper variants and `bliptoaster.dbg`),
  `test/cli/lib/`, `test/local/`, `test/cli/*.test.ts` (Tasks 10, 11), `test/parity/` (Tasks 13, 14),
  `.github/workflows/ci.yml`, `README.md`, `AGENTS.md`; delete `ts/test/ui.test.ts` (Task 11).

---

# Milestone 3b-1: RetroPlug's own (RetroPlug only)

### Task 1: The SDK declares what the moved cases call

**Files:**
- Modify: `packages/retroplug/cli/sdk-types.d.ts`, `packages/retroplug/cli/sdk.ts`,
  `packages/retroplug/cli/sdkSurfaceCheck.ts`
- Test: `tools/fixtures/ts-harness-sdk/tests/` (a new `surface-3b.test.ts`), run by `pnpm test:cli-ts`

Every member below already exists at run time on the object `bootSession()` returns; check each signature against its
implementation before declaring it (the file and line are given), and declare it exactly.

- [ ] **Step 1: Write the run-time test first.** Create `tools/fixtures/ts-harness-sdk/tests/surface-3b.test.ts`
  (look at the folder's other tests for the shape, and at how `tools/run-cli-ts-tests.sh` runs that folder). It boots
  mGB and calls each new member once:

```ts
// The calls part 3b declared for the moved Mesen cases, each called once on a live Game Boy through the public SDK:
// a declaration that names a member the session does not have fails here, at run time, as well as in the typecheck.
import { test, expect, bootSession, MemoryRegion } from "retroplug-cli";

test("the part 3b surface answers on a live system", () => {
  const s = bootSession();
  const id = s.project.systems.loadEmbedded("mgb");
  expect(id != null).toBe(true);
  s.audio.renderAudio(200);
  const dir = s.backend.configDir();
  expect(typeof dir).toBe("string");
  expect(dir.length > 0).toBe(true);
  expect(s.backend.getFrame(id!)!.width).toBe(160);
  expect(s.backend.readRam(id!) !== null).toBe(true);
  expect(s.backend.readState(id!) !== null).toBe(true);
  expect(MemoryRegion.Ram).toBe(0);
  const row = s.project.systems.view()[0];
  expect(row.platform).toBe("gb");
  expect(row.core).toBe("sameboy");
  expect(row.roles.some((r) => r.kind === "mgb")).toBe(true);
  expect(s.project.systems.setGain(id!, -6)).toBe(true);
  expect(s.project.systems.readRam(id!) !== null).toBe(true);
  expect(s.project.systems.writeRam(id!, 0, new Uint8Array([1]))).toBe(true);
  const dup = s.project.systems.duplicateSystem(id!);
  expect(dup != null).toBe(true);
  expect(s.audio.systemCount()).toBe(2);
  expect(s.audio.setPpq(0)).toBe(true);
  expect(typeof s.audio.buildTarget()).toBe("string");
  const r = s.audio.renderBlocks(2, [{ frames: 256 }, { frames: 256, midi: [{ frame: 0, bytes: [0x90, 60, 100] }] }]);
  expect(r.lanes.length).toBe(2);
  expect(r.lanes[0].length).toBe(512);
  expect(s.project.setAudioRouting("twoPerInstance")).toBe(true);
  expect(s.project.setMidiRouting("sendToAll")).toBe(true);
  s.project.newProject();
  expect(s.project.systems.systems().length).toBe(0);
});
```

- [ ] **Step 2: Run it and watch the typecheck fail.** `pnpm typecheck` must fail on every undeclared member (the
  fixture tests are compiled against the declaration through the `retroplug-cli` specifier; if they are not, the
  run-time test still proves the members exist, and Step 4's surface lines prove the declarations). Run
  `pnpm test:cli-ts` and confirm the new file runs (it passes at run time already, which is the point: the members
  exist).

- [ ] **Step 3: Declare.** In `cli/sdk-types.d.ts`, add, beside the existing members and in their comment style:

```ts
// Backend (implementation: src/backend.ts:103, :211, :214, :221, :247, :308)
  /** This session's own folder for scratch files: per test file under `retroplug-cli test`, so a case can write a
   *  ROM copy or a battery it will delete, on every platform. */
  configDir(): string;
  /** The system's latest published savestate (null when it has none or `id` is absent). */
  readState(id: number): Uint8Array | null;
  /** The battery as the last block published it (null with no battery). */
  readSram(id: number): Uint8Array | null;
  /** Work RAM as the last block published it. A snapshot, unlike `readMemory`'s live debugger read. */
  readRam(id: number): Uint8Array | null;
  /** Queue a battery write at `offset`, applied at the next block; with `expect`, only if the battery there still
   *  holds those bytes. False when refused. */
  writeSram(id: number, offset: number, bytes: Uint8Array, expect?: Uint8Array): boolean;
  /** The latest framebuffer: `published` is false until the core has drawn one. */
  getFrame(id: number): FrameData | null;

export interface FrameData { width: number; height: number; published: boolean; pixels: Uint8Array; }
/** Memory regions for `readMemory`: the values the native `rp::MemoryType` takes. */
export declare const MemoryRegion: {
  readonly Ram: 0; readonly Rom: 1; readonly Sram: 2; readonly Vram: 3; readonly IORegisters: 4; readonly HRam: 5;
  readonly OAM: 6; readonly NametableRam: 7; readonly ExtWorkRam: 8;
};

// SystemsStore (implementation: src/systemsStore.ts:294, :759, :900-928, :1243, :1290)
  /** The live systems, in project order, as the store sees them. */
  view(): SystemView[];
  duplicateSystem(id: number): number | null;
  setGain(id: number, db: number): boolean;
  readSram(id: number): Uint8Array | null;
  readRam(id: number): Uint8Array | null;
  writeRam(id: number, offset: number, bytes: Uint8Array): boolean;
  saveSram(id: number, path: string): boolean;
  newSram(id: number): number | null;

/** A live system, as `view()` lists it: the fields a test reads (the store's own type carries more). */
export interface SystemView {
  id: number; platform: string; core: string; romPath: string; battery: boolean;
  roles: { kind: string; config: Record<string, unknown> }[];
}

// AudioDriver (implementation: src/audioDriver.ts:50-76, :115, :146, :148, :192)
  setPpq(ppq: number): boolean;
  /** The live systems the engine renders. */
  systemCount(): number;
  /** The host's build target, e.g. "linux-x64-gnu13": where the bit-exact goldens are recorded. */
  buildTarget(): string;
  /** Render `blocks` as a DAW would hand them, `outputs` lanes wide. */
  renderBlocks(outputs: 2 | 4 | 6 | 8, blocks: RenderBlock[]): RenderBlocksResult;

export interface RenderBlock {
  frames: number;
  midi?: { frame: number; bytes: number[] }[];
  controller?: number[][];
  playing?: boolean;
  bpm?: number;
  ppq?: number;
}
export interface RenderBlocksResult {
  lanes: Float32Array[];
  midiOut: { block: number; system: number; frame: number; data: Uint8Array }[];
}

// Session.project (implementation: src/projectStore.ts:832, :840, :854)
export type AudioRouting = "stereo" | "twoPerInstance" | "onePerInstance" | "channelSplit" | "pinSplit" | "stereoPinSplit";
export type MidiRouting = "sendToAll" | "fourChannelsPerInstance" | "oneChannelPerInstance" | "midiChannelToInstance";
  project: {
    systems: SystemsStore;
    graph: EngineGraph;
    /** Drop every system and start an empty project (the per-case reset a rig needs). */
    newProject(): void;
    setAudioRouting(mode: AudioRouting): boolean;
    setMidiRouting(mode: MidiRouting): boolean;
  };
```

  Copy each doc comment's substance from the implementation's own comment rather than the sketch above where the
  implementation says more (and keep the `SystemsStore.view` declaration's old comment's warning about rebuilds).
  The two routing unions copy `AUDIO_ROUTING_VALUES` (`src/settingsEnums.ts:38`) and `MIDI_ROUTING_VALUES`
  (`packages/core/ts/midiRouting.ts:8`); the surface check's `Exact` lines on them (Step 4) catch a value added on
  either side. In `cli/sdk.ts` export the value `MemoryRegion` (from `../src/backend`) and the types `FrameData`, `SystemView`,
  `RenderBlock`, `RenderBlocksResult`, `AudioRouting`, `MidiRouting`.

- [ ] **Step 4: Hold the surface.** In `cli/sdkSurfaceCheck.ts` add an `Exact` line for each new plain data type
  (`FrameData`, `RenderBlock`, `RenderBlocksResult`; `SystemView` is a curated subset, so a `Covers` line from the real
  `SystemView` to the declared one) and a member check for each new method, in the file's existing style. The value
  name sets (`_NoUndeclaredValues`, `_NoPhantomValues`) then hold `MemoryRegion` both ways.

- [ ] **Step 5: Verify.** `pnpm typecheck` exits 0; `pnpm test:cli-ts` exits 0 with `surface-3b` passing. If a fixture
  file under `.rp-test-build/` was deleted by the run, `git restore tools/fixtures/.rp-test-build/`.

- [ ] **Step 6: Commit.** `git add packages/retroplug/cli/sdk-types.d.ts packages/retroplug/cli/sdk.ts
  packages/retroplug/cli/sdkSurfaceCheck.ts tools/fixtures/ts-harness-sdk/tests/surface-3b.test.ts`, then
  `git commit -m "cli: the SDK declares the calls the Mesen cases moving out of RetroPlug make"`.

### Task 2: `retroplug-cli test` counts skips, and `--fail-on-skip` fails on one

**Files:**
- Modify: `packages/testing/ts/harness.ts`, `packages/retroplug/cli/sessions/test.ts`, `cli/sdk-types.d.ts` (the
  `test` command is documented there if its options are), the CLI's usage text in `cli/sessions/test.ts`
- Test: a fixture `tools/fixtures/ts-harness/tests/skips.test.ts` and its leg in `tools/run-cli-ts-tests.sh`

- [ ] **Step 1: Write the failing leg.** Add `tools/fixtures/ts-harness/tests/skips.test.ts` with one passing case and
  one `skip("fixture: a skip the runner must count")`. In `tools/run-cli-ts-tests.sh`, beside the existing legs that run
  `tools/fixtures/ts-harness`, add a leg that runs ONLY that file (`retroplug-cli test <dir> skips`, the filter argument
  the command takes) and asserts:
  - without `--fail-on-skip`: exit 0, and the summary line reads `PASS: 1/1 test file(s) ok, 1 case(s) skipped`;
  - with `--fail-on-skip`: exit 1, and the output names `skips.test.js` as skipping;
  - with `--jobs 1` (inherited stdio) the count is the same: the leg that proves the result file, not output parsing,
    carries it.
  Check how the script's other legs assert output (its `want`/`grep` helpers) and use the same.

- [ ] **Step 2: Run it.** `pnpm test:cli-ts` fails on the new leg (no count is printed).

- [ ] **Step 3: The harness writes its result.** In `packages/testing/ts/harness.ts`, where the summary line
  `# P passed, S skipped, F failed` is printed, also: when the environment variable `RP_TEST_RESULT_FILE` is set,
  write `{"passed":P,"skipped":S,"failed":F}` to that path. Read the variable through what the harness already uses to
  reach its host (check how it detects txiki versus the native host; under the native host `tjs` may be absent, and the
  native runners never set the variable, so do nothing there). Write with the host's file API; a failed write prints a
  warning on stderr and changes nothing else.

- [ ] **Step 4: The parent totals.** In `cli/sessions/test.ts`'s `runOne`, set
  `RP_TEST_RESULT_FILE: <out>/.cfg/<name>/.rp-test-result.json` in the child's `env` beside
  `RETROPLUG_USER_CONFIG_DIR`, delete that file before the spawn, and after it read it with `s.backend.readFile` (a file
  missing after a zero exit means the file ran no harness: count nothing). `runAll` sums `skipped` and collects the
  files that skipped; the summary becomes `PASS: n/m test file(s) ok, k case(s) skipped` (the `, k case(s) skipped`
  part only when k > 0, so existing consumers' greps of `PASS: n/m test file(s) ok` still match). Parse `--fail-on-skip`
  in `parseTestArgs`; with it, k > 0 prints `skipped: <files>` and exits 1. Add the flag to the usage text.

- [ ] **Step 5: Verify.** `pnpm test:cli-ts` exits 0 (the new leg passes); `pnpm test` exits 0 (the harness change
  does not move the pure tier); `pnpm test:native` exits 0.

- [ ] **Step 6: Commit.** Stage the four files by name;
  `git commit -m "cli: test counts skipped cases, and --fail-on-skip fails a run with any"`.

### Task 3: The CLI serves the UI contract modules, so a pack's ui half loads under it

**Files:**
- Investigate, then modify: the CLI's contract module set (find it from `packages/retroplug/scripts/lib/contracts.mjs`
  `SHELL_IMPORTS`, the shared module sets M2b built (`retroplug-modc`, docs/downloadable-packs-m2b-plan.md), and how
  `retroplug-cli` resolves a `pack:<id>/<half>` import's bare specifiers)
- Test: `tools/fixtures/ts-harness-packs/` (a ts fixture pack with a `ui` half, if one exists; else add a `ui` half to
  the smallest TS fixture pack), and a test file that imports it under the CLI

- [ ] **Step 1: Reproduce the refusal.** Under `retroplug-cli --pack <a pack with a ui half> test`, a file that does
  `await import("pack:<id>/ui")` is refused today with `imports '@retroplug/ui/contribution', which is not a RetroPlug
  contract module` (3a's probe, on Mesen). Write that file as a failing test against a RetroPlug-owned fixture pack
  (`tools/fixtures/ts-harness-packs/...`; if no TS fixture pack has a `ui` half, give one a minimal `ui` half:
  `export default defineUi({ rows: [] })` from `@retroplug/ui/contribution`, checking `defineUi`'s real signature).
  Assert the import resolves and its default export has the shape `defineUi` returns.

- [ ] **Step 2: Find where the CLI's served set is declared** and how a module in it is built (the UI host builds
  `@retroplug/ui/*` for its own runtime; the CLI must get the same plain-TS modules, never `@retroplug/ui-react`). Write
  what you found as the commit message's first paragraph.

- [ ] **Step 3: Serve `@retroplug/ui/contribution`, `@retroplug/ui/menu` and `@retroplug/ui/format` to the CLI**, by
  the mechanism the set already uses for `SHELL_IMPORTS`. If `contracts.mjs` must gain a list (for instance
  `CLI_UI_IMPORTS`, the plain-TS subset of `UI_IMPORTS`), add it with a reason line per entry in the file's style, and
  make `pnpm check:boundaries` keep `src/` and `cli/` from IMPORTING them (they are served, not used by the shell). Check
  `packages/ui/package.json`'s dependencies (`@retroplug/core`, `@retroplug/tracker`): whatever those modules import must
  already be served or must come along.

- [ ] **Step 4: Does serving more modules change the API level?** It adds no contract and breaks no pack, so
  `RP_API_LEVEL` stays. Confirm `packages/node-sdk/native/src/graph/rp_pack.h`'s comment on what the level covers agrees;
  if it lists the CLI's served set, follow its rule.

- [ ] **Step 5: Verify.** The Step 1 test passes; `pnpm typecheck`, `pnpm check:boundaries`, `pnpm test`,
  `pnpm test:cli-ts` exit 0. Then the real target: with an in-tree build, run
  `build/bin/retroplug-cli --pack build/packs/mesen/0.1.0 test <a scratch dir holding one test that imports
  pack:mesen/ui>` and confirm `MESEN_ROWS` loads (a scratch check, not committed; Task 11 moves the real test).

- [ ] **Step 6: Commit.** Stage by name;
  `git commit -m "cli: serve the plain UI contract modules, so a pack's ui half loads under the CLI"`.

### Task 4: The fixture console pack, `consolefix`

**Files:**
- Create: `packages/native/test/packs/console-fixture/CMakeLists.txt`, `pack.json`, `package.json`,
  `ConsoleFixture.cpp`, `ts/app.ts`, `ts/consoles.ts`, `ts/protocol.ts`, `roms/tone.rpfix`, `roms/tone-battery.rpfix`,
  `roms/refused.rpfix`, `README.md` (what it is and why it ships nowhere), `test/ConsoleFixture.test.cpp`
- Modify: `packages/native/cmake/tests.cmake` (one `add_subdirectory(... EXCLUDE_FROM_ALL)`, the test binary),
  `packages/native/cmake/warnings.cmake` (the new targets on the `/W4 /WX` list), the ts-fixture tsconfig's `include`
  (so `pnpm typecheck` checks the TS halves)

Read first, and model every piece on it: `packages/system/native/src/system/SystemNode.hpp` (the `SystemNode<Self,
Core, Settings>` template, lines 171-430), `SystemBase.hpp`, `SystemBuild.hpp`; Mesen's node
(`packages/mesen/native/src/system/mesen/MesenNode.cpp:117-360`) and build function (`MesenBackend.cpp:85-96`);
SameBoy's build function (`packages/sameboy/native/.../SameBoyBackend.cpp:12-41`); the native fixture pack
(`packages/native/test/packs/fixture/CMakeLists.txt`); the n8 package's protocol member and node
(`packages/n8/package.json`, `packages/n8/ts/n8MidiToFifoNode.ts`); the TS protocol fixture's hand-written schema
(`ts-fixture/protocol/ts/app.ts`); the console contract (`packages/core/ts/consoles.ts:105-138`).

**The console, exactly:**

| Piece | Definition |
|---|---|
| ROM (`.rpfix`, 16 bytes) | 0-4 magic `"RPFX" 0x1A`; 5 version (1 builds; any other value is refused by the build function with `refuseBuild`); 6 flags (bit 0 = battery); 7 reserved 0; 8-15 title, ASCII, space-padded. `tone.rpfix`: version 1, flags 0, title `TONE    `. `tone-battery.rpfix`: flags 1, title `TONEBATT`. `refused.rpfix`: version 0, title `REFUSED `. Write them with `printf` in a one-off shell command and commit the bytes; record the command in `README.md`. |
| Sound | Silent until a MIDI note-on. Two voices from one 32-bit phase accumulator: A = square(phase), B = square(2 x phase). Frequency `440 * 2^((note + transpose - 69) / 12)`, set at note-on and when `transpose` moves. Amplitude `0.25 * level / 100`, then the node's gain. A note-off (or a note-on at velocity 0) for the sounding note closes the gate. MIDI applies at the block's start. |
| Layouts | `mix` (the default): `(A + B) / 2` on both lanes, so its RMS is `0.25 * level/100 * sqrt(0.5)` at any pitch. `split`: A on lane 0, B on lane 2 (each mono stream written to its lane `2k` only, the NES's rule, `MesenNode.cpp:234-236`); `channelLayoutInto` reports `{"Voice A", false}, {"Voice B", false}` in split and the default `{"Mix", true}` in mix. |
| Battery | 32 bytes when flag bit 0 is set: bytes 0-1 the note-on count (little endian), byte 2 the last note. |
| Work RAM | 16 bytes through `getMemory(Ram)`: [0] note, [1] gate, [2] layout (0 mix, 1 split), [3] transpose (int8), [4] level percent. |
| Savestate | Fixed size: 8-byte magic `RPFXST01`, phase, note, gate, transpose, level, then the battery and the RAM. Power-on state is all zeros (deterministic without `RETROPLUG_DETERMINISTIC`). |
| Framebuffer | 160 x 144, a checkerboard whose two colours follow the note and the gate; published once per block. |
| Boot line | The build function prints `[consolefix] built system <id>` to stderr. |
| Settings | `transpose` live, -24..24, default 0; `layout` construct-time (`Key` names it; a moved layout rebuilds under a new id), `mix`/`split`, default `mix`. |
| Params | `gain` (the shared `GainParam`) and `level`: `rp::int_param<"Level", rp::range{0, 200, 100}, "%">`, applied value-guarded as `MesenNode.cpp:287-298` applies its extra param. |
| Node type | `rp.consolefix.tone`, category `system`, inputs `serialIn`, `midi`, `bytes`, `buttons` (all four, as `applyInputs` names them), output `mix` (stereo), `adjust_layout` adding mono outputs `voice.a` and `voice.b`; `lanes` picks the split ports only when the core is in split layout and a split port is connected. |
| Entry | `extern "C"` package entry `rp_consolefix_package`, one `rp_package` with the node type. |

**The TS halves:**

```ts
// ts/consoles.ts
import { label, intIn, type ConsoleDescriptor, type ConsolesContribution } from "@retroplug/core/consoles";

const LAYOUT_VALUES = ["mix", "split"] as const;
const MAGIC = [0x52, 0x50, 0x46, 0x58, 0x1a]; // "RPFX" 0x1A

export const TONE: ConsoleDescriptor = {
  id: "consolefix.tone",
  core: "consolefix",
  nodeType: "rp.consolefix.tone",
  platforms: [{ id: "fixture", label: "Fixture Console", extensions: [".rpfix"] }],
  // rank 9: never wins a tie with a real console's detection
  detect: { prefixBytes: 16, rank: 9, run: (b) => (MAGIC.every((v, i) => b[i] === v) ? "fixture" : null) },
  hasBattery: (h) => h.length > 6 && (h[6] & 1) !== 0,
  settingFields: { transpose: intIn(-24, 24) },
  constructFields: { layout: { takes: label(LAYOUT_VALUES), fallback: "mix" } },
  configParams: ["level"],
  streams: (mode) =>
    mode === 1
      ? [{ port: "voice.a", stereo: false }, { port: "voice.b", stereo: false }]
      : [{ port: "mix", stereo: true }],
  exportModes: { field: "layout", values: LAYOUT_VALUES },
  splits: { pins: { names: ["a", "b"], configPatch: { layout: "split" } } },
};

export default { consoles: [TONE] } satisfies ConsolesContribution;
```

  Check every member name and helper signature against `packages/core/ts/consoles.ts` before writing; the sketch is
  the design's reading of it, and the contract wins where they differ (`detect`'s shape, `streams`' argument,
  `exportModes`, `splits`).
- `ts/app.ts`: two roles and a ROM provider, with hand-written `schema: { parse }` objects (no zod), as
  `ts-fixture/protocol/ts/app.ts` does: `consolefix` (category `system`; config `{ transpose: 0, layout: "mix", level:
  100 }`, parse fills defaults and clamps) and `consolefix-midi` (category `feature`, empty config);
  `romProviders: [(rom) => (rom.platform === "fixture" ? [{ kind: "consolefix-midi", config: {} }] : [])]`.
- `ts/protocol.ts`: the node `rp.consolefix.midi`, `n8MidiToFifoNode.ts`'s body under its own id: every routed message
  passes whole to its `midi` output (buildGraph wires routed MIDI only into a role's protocol node,
  `src/graph/buildGraph.ts:503-518`).
- `package.json` (name `@retroplug-test/console-fixture`, private) with `retroplug.app`, `retroplug.consoles` and
  `retroplug.protocol` (`module`, `nodes: [{ type: "rp.consolefix.midi", midiIn: "midiIn", writes: ["midi"] }]`,
  `roles: { "consolefix-midi": "rp.consolefix.midi" }`), as n8's.
- `pack.json`: id `consolefix`, name `Console fixture`, version `1.0.0`, license `MIT`, `provides.platforms:
  ["fixture"]`, `provides.nodeTypes: ["rp.consolefix.tone", "rp.consolefix.midi"]`, `provides.roles: ["consolefix",
  "consolefix-midi"]`, `halves.native: "rp-consolefix"`.

**Build** (`CMakeLists.txt`):

```cmake
# RetroPlug's fixture console (docs/downloadable-packs-part3b-plan.md): the console pack RetroPlug's own tests load
# when they need one, so none of them depends on an outside pack. EXCLUDE_FROM_ALL (tests.cmake), in no product, never
# staged beside a binary: a test puts build/packs/consolefix/1.0.0 on its pack path.
retroplug_package_library(retroplug-consolefix-nodes ${CMAKE_CURRENT_SOURCE_DIR}/ConsoleFixture.cpp)
target_link_libraries(retroplug-consolefix-nodes PUBLIC retroplug-system)
retroplug_pack_module(retroplug-consolefix-pack
    MANIFEST  ${CMAKE_CURRENT_SOURCE_DIR}/pack.json
    LIBS      retroplug-consolefix-nodes
    ENTRIES   rp_consolefix_package
    TS_HALVES ${CMAKE_CURRENT_SOURCE_DIR})
```

  plus an archive target (`retroplug-consolefix-pack-archive`, `consolefix-1.0.0.rppack`) by whatever public route
  `cmake/packs.cmake` offers; if only the private `_retroplug_pack_archive` exists, call it and say why in a comment, or
  run `cmake -P cmake/pack-archive.cmake` from the CLI runner as `run-ui-tests.mjs:157-166` does. Confirm
  `retroplug_pack_module`'s output list names `js/protocol.js` (`cmake/packs.cmake:168-174` names the other halves); if
  it does not, add it, so a protocol-only edit rebuilds.

- [ ] **Step 1: Write the failing Catch2 test.** `test/ConsoleFixture.test.cpp`, built as
  `retroplug-consolefix-test` through `retroplug_add_test_binary`, linking `retroplug-consolefix-nodes` (the static
  twin, as `MesenPack.test.cpp` links Mesen's) and `retroplug-testing-allocator`. Cases, each building the core through
  the node's `kBuild` from a request it fills:
  - `tone.rpfix` builds; `refused.rpfix` (version 0) is refused with a reason;
  - silent until a note-on; after note-on 69 the mix lane's RMS is `0.25 * sqrt(0.5)` within 1e-3, and the same after
    `transpose = 12` (pitch-independent);
  - `level = 50` halves the RMS (-6.02 dB within 0.05);
  - split layout: two streams, lane 0 carries A, lane 2 carries B, lanes 1 and 3 untouched;
  - battery: with `tone-battery.rpfix`, three note-ons leave bytes 0-1 = 3, byte 2 = the last note; without the flag,
    `sram()` is null;
  - RAM mirror bytes [0..4] after a note-on with transpose 2 and level 40;
  - a savestate captured mid-note and loaded into a fresh core renders the same next block bit for bit;
  - the framebuffer is 160 x 144 and changes when the gate opens.
  Add `retroplug-consolefix-test` to `run-plugin-tests.mjs`' `BINARIES` and to `test:plugin`'s build list.

- [ ] **Step 2: Run it to see it fail** (`node scripts/cmake-build.js retroplug-consolefix-test` fails to build: no
  source yet).

- [ ] **Step 3: Write `ConsoleFixture.cpp`, the TS halves, the ROMs and the CMake**, per the tables above.

- [ ] **Step 4: Verify.** `node scripts/cmake-build.js retroplug-consolefix-test retroplug-consolefix-pack &&
  build/bin/retroplug-consolefix-test` exits 0; `build/packs/consolefix/1.0.0/` holds `pack.json`,
  `native/linux-x64/rp-consolefix.so` and `js/{app,consoles,protocol}.js`; `pnpm typecheck` exits 0; then a live load:
  `RETROPLUG_PACK_PATH=build/packs/consolefix/1.0.0 build/bin/retroplug-cli` on a scratch session that
  `addSystem("packages/native/test/packs/console-fixture/roms/tone.rpfix")`, stages a note and finds the mix audible
  (a scratch check; Task 6 commits the real one). The full build still excludes it:
  `cmake --build build -j$(nproc)` does not build `retroplug-consolefix-pack` (check the build log).

- [ ] **Step 5: Commit.** Stage every new file by name and the three modified files;
  `git commit -m "test: consolefix, RetroPlug's own fixture console pack"`.

### Task 5: RetroPlug's tests that needed a console pack run on `consolefix`

**Files:**
- Modify: `packages/retroplug/scripts/run-native-tests.mjs`, `packages/retroplug/scripts/run-ui-tests.mjs`, the root
  `package.json` (`test:native`, `test:native:packs`, `test:ui`, `test:ui:packs` build `retroplug-consolefix-pack`)
- Modify: `test-native/packless/live-load-audio.test.ts`, `test-native/packless/missing-packs.test.ts`,
  `test-native/param-republish.test.ts`, `test-native/app-construct-edit.test.ts`, `test-ui/packs-settings.test.ts`
- Rename: `test-ui/audio-routing-nes.test.ts` to `test-ui/audio-routing-pins.test.ts`

- [ ] **Step 1: The runners opt a file in.** In `run-native-tests.mjs`, add `CONSOLEFIX_PACK =
  join(PACKS_BUILD_ROOT, "consolefix", "1.0.0")`, the defines `__CONSOLEFIX_PACK__` and `__CONSOLEFIX_ROMS__`
  (`packages/native/test/packs/console-fixture/roms`), a "not built" check beside Mesen's, and
  `CONSOLE_FIXTURE_FILES = new Set(["param-republish", "app-construct-edit", "packless/live-load-audio",
  "packless/missing-packs"])`: for those slugs the fixture folder is appended to `RETROPLUG_PACK_PATH` (in the default
  mode, set to it alone rather than deleted) and the bundle's `__MODE_PACKS__` is `[...MODE.packs, "consolefix"]`.
  Where a `packless/` file must not load it at launch (it live-loads with `loadPackNow`), use the define instead of the
  path and leave `__MODE_PACKS__` alone; read each file to decide. In `run-ui-tests.mjs`, the same opt-in for
  `audio-routing-pins` and `packs-settings` through its `PACK_TESTS` mechanism, and copy `roms/tone.rpfix` into the
  staged ROM dir beside `bliptoaster.nes`. `MODE.packs` stays as it is (Mesen and BlipToaster serve the part 6 cases).

- [ ] **Step 2: Rewrite each file on the fixture, keeping what it proves.** Read each file in full first.
  - `packless/live-load-audio`: the project becomes `[mGB, a fixture system with a stored tsfix-render role]`; live-load
    `__CONSOLEFIX_PACK__` then `tsfix-render` while audio plays; the frame counter advances through and after;
    `systemCount() === 2`; the placeholder and its missing roles are gone; a staged note makes the fixture's
    per-system RMS exceed 0.001. The fixture system in a project document is
    `{ platform: "fixture", core: "consolefix", romPath: __CONSOLEFIX_ROMS__ + "/tone.rpfix", roles: [{ kind:
    "consolefix", config: {} }, { kind: "consolefix-midi", config: {} }], provenance: { platform: CF, roles: {
    consolefix: CF, "consolefix-midi": CF } } }` with `CF = { id: "consolefix", name: "Console fixture", version:
    "1.0.0" }`.
  - `packless/missing-packs`: the NES system becomes the fixture system with a third stored role `tsfix-render`; the
    missing-packs list becomes `["tsfix-proto-kind", "consolefix", "tsfix-render", "packfixture-api-older"]` with the
    same columns; the save is byte-identical; loading `consolefix` brings the system up in its slot under its id with
    `missingRoles` = `["tsfix-render"]`; loading `tsfix-render` leaves none missing, it renders, `readState` is non-null
    and `getFrame().published` is true. BlipToaster's `requires.platforms` ordering is no longer exercised here: add a
    line saying the C++ loader tests hold it (find the `requires.platforms` case in
    `packages/native/test/packs/PackLoader.test.cpp`; if there is none, add one there, against a manifest variant in the
    native fixture's `manifests/`).
  - `param-republish`: case 1, `addSystem(tone.rpfix)`; a level is note-on + the RMS of 600 ms;
    `setRoleConfig(id, "consolefix", { level: 50 })` (a param: live, no publish) reads -6.02 dB within the file's
    tolerance; `setRoleConfig(id, "consolefix", { transpose: 12, level: 100 })` (a setting moves: publishes, carrying
    level 100) reads full again. Case 2 on `DirectGraph` with spec `{ platform: "fixture", core: "consolefix", ... }`,
    `setPipeline(77, [{ kind: "consolefix-midi" }])`, then the file's existing `setCoreConfig`/`setParam` sequence on
    `level` (200, 100, 200). The VRC6 fixture-ROM skip goes away (the ROM is committed): update
    `scripts/skip-baseline.json` if the file is listed (it must then be removed, not lowered).
  - `app-construct-edit`: the NES and SMS cases become fixture cases that prove the shell's half; their Mesen half
    moves in Task 11. Case by case:
    1. (NES FIFO profile) and 3. (NES channel export) become one case "a construct-time edit rebuilds under a new id
       with no Reset": `renderAudioPerChannel(id, 200).length === 1`; `setRoleConfig(id, "consolefix", { layout:
       "split" })`; the store's live id is new; `renderAudioPerChannel(rebuilt, 200).length === 2`;
       `readMemory(rebuilt, MemoryRegion.Ram)[2] === 1`.
    2. (pre-C3 reset): `{ layout: "split" }` then `{ layout: "mix" }` (a chain of two rebuilds), then `reset(id)` with
       the ORIGINAL id answers a live id distinct from both, `systems()` is `[that id]`, the stored role config holds
       `layout: "mix"`, `readState` is non-null and a note sounds (RMS > 0.001).
    4. (SMS FM, the battery carried across a construct rebuild): `tone-battery.rpfix` copied to `__CONFIG_DIR__`, three
       notes played, `readSram` saved; `{ layout: "split" }` rebuilds; `readSram(rebuilt)` equals the saved bytes.
    6. (sparse stored config): `adopt({ romPath, core: "consolefix", roles: [{ kind: "consolefix", config: {
       transpose: 2 } }] })`; `transpose: 5` keeps the id (live); `level: 40` keeps it (param); `transpose: 0` keeps it
       (the publish after a param-only edit names `layout` at its fallback); add a second system; `layout: "split"`
       rebuilds the first, and `readMemory(rebuilt, MemoryRegion.Ram)[2] === 1` (two systems, so the RAM mirror rather
       than a per-channel render).
    7. (a ROM rewritten on disk): two fixture images with different titles copied to `__CONFIG_DIR__`; overwrite the
       first with the second; `reset` and a `layout` edit each boot the bytes on disk (`readMemory(id, Rom)` bytes 8-15
       name the new title); delete the file and the next rebuild fails as the original case says.
    8. (one unreadable ROM): a project of mGB, `tone.rpfix` and `refused.rpfix` loads two systems with the file's note
       about the third.
    5. (LSDj) stays as it is.
    Keep each case's original name where its claim is unchanged; rename where the vehicle is in the name.
  - `test-ui/packs-settings`: `"Mesen 0."` becomes `findByTextContaining("Console fixture 1.0.0")`; the
    `__MODE_PACKS__` assertion is unchanged (the runner composes it).
  - `test-ui/audio-routing-nes` becomes `audio-routing-pins`: drop `ui.romDir() + "/tone.rpfix"` instead of the NES,
    same key sequence; the Pins and Stereo Pins rows appear because the fixture declares `splits.pins`. The header says
    so. The NES's own declaration is checked in the Mesen repo (Task 11).

- [ ] **Step 3: Verify.** `pnpm test:native param-republish app-construct-edit packless`, `pnpm test:native:packs
  packless`, `pnpm test:ui audio-routing-pins packs-settings`, `pnpm test:ui:packs packs-settings` each exit 0; then
  the whole tiers `pnpm test:native`, `pnpm test:native:packs`, `pnpm test:ui`, `pnpm test:ui:packs` exit 0 with the
  skip baseline unchanged or shrunk, never grown. Restore `tools/fixtures/.rp-test-build/` if a run deleted it.

- [ ] **Step 4: Commit.** Stage by name;
  `git commit -m "test: the shell's pack and construct-time cases ride consolefix, not Mesen"`.

### Task 6: The hosts' pack legs ride `consolefix`

**Files:**
- Modify: `tools/run-sdl-smoke.sh`, `tools/run-reaper-two-instances-pack.sh` (and whatever authors its project),
  `tools/run-cli-ts-tests.sh`, `tools/run-sanitizer.sh`, the root `package.json` (`sdl:smoke`,
  `reaper:two-instances-pack`, `test:cli-ts`, `test:cli-ts:packs` build `retroplug-consolefix-pack` and, where it is
  installed, its archive)
- Create: `tools/fixtures/ts-harness-console/tests/fixture-console.test.ts`

- [ ] **Step 1: `sdl:smoke`'s pack case.** The NES case (`tools/run-sdl-smoke.sh` around lines 91-100) becomes a
  fixture case: the project `{"platform":"fixture","core":"consolefix","romPath":"<repo>/packages/native/test/packs/
  console-fixture/roms/tone.rpfix"}`, run with `RETROPLUG_PACK_PATH=build/packs/consolefix/1.0.0` for that run only
  (the script unsets the variable globally); require `\[packs\] loaded consolefix `, `autoload -> true` and
  `^\[consolefix\] built system`, and the non-blank screen check as the NES case had it. The comment says what it
  proves: `retroplug-sdl` opens a native pack module and runs its system. Run it under the device guard as the script
  already does; never open a real device.

- [ ] **Step 2: `reaper:two-instances-pack`.** Replace `build/nes.rplg.zip` (`tools/author-nes-rplg.js`) with a
  fixture project: first check whether the plugin's `RETROPLUG_AUTOLOAD_PROJECT` (`PluginDSP.cpp:599-600`) takes a
  plain `.rplg`; if it does, the runner writes one (the fixture system plus a stored `tsfix-render` role, absolute
  `romPath`); if not, author a `.rplg.zip` on `retroplug-host` with the fixture on its pack path, as `author-nes-rplg.js`
  does for the NES. `RETROPLUG_LIVE_LOAD_TEST` names the fixture's and `tsfix-render`'s folders; the verdict pattern
  `*'"bliptoaster"'*'"mesen"'*'"placeholders":0'*` becomes `*'"consolefix"'*'"tsfix-render"'*'"placeholders":0'*`;
  track 2's note sounds the fixture. This leg is by hand (spec/14): run it once, under its usual Reaper harness, and keep
  its output in `.superpowers/part3b/reaper-two-instances-pack.txt`. `reaper:n8-midi-timing` keeps `author-nes-rplg.js`
  (it stays by hand on Mesen; spec/07).

- [ ] **Step 3: `test:cli-ts`.** Write `tools/fixtures/ts-harness-console/tests/fixture-console.test.ts`: boot
  `tone.rpfix` (its path as a session argument, `hostArgs()`, the way the folder's other tests take their ROMs), assert
  `view()[0].platform === "fixture"`, `core === "consolefix"`, `consolefix-midi` among its roles, and a note renders
  above silence. Run it in `tools/run-cli-ts-tests.sh`'s default mode with `RETROPLUG_PACK_PATH` naming the fixture
  folder, and in `--packs` mode with `consolefix-1.0.0.rppack` installed beside Mesen's and BlipToaster's (the install
  loop reads versions from `packages/$id/pack.json`, so the fixture's path is its own line). Section 9's BlipToaster
  and smsggdj cases stay as they are (part 6).

- [ ] **Step 4: The sanitizer tree.** `tools/run-sanitizer.sh` (around lines 121-123) builds the instrumented
  `retroplug-consolefix-pack` into its `RETROPLUG_PACKS_BUILD` in place of the Mesen and BlipToaster packs for
  `packless/live-load-audio`; if other files it runs still need Mesen, keep Mesen beside it. Run
  `tools/run-sanitizer.sh` for `packless/live-load-audio` once (ASan and TSan as the script offers) and record the
  outcome in `.superpowers/part3b/sanitizer.txt`.

- [ ] **Step 5: Verify.** `pnpm sdl:smoke`, `pnpm test:cli-ts`, `pnpm test:cli-ts:packs` exit 0.

- [ ] **Step 6: Commit.** Stage by name;
  `git commit -m "tools: the SDL smoke, the CLI's pack legs and the two-instance Reaper leg ride consolefix"`.

### Task 7: Shell cases that rode a NES ride a Game Boy

Each case below proves something about the shell, and the NES (or SMS) was only its vehicle; it is rewritten in place
on mGB (`loadEmbedded("mgb")`, or `__MGB_ROM__` copied to `__CONFIG_DIR__` where a file is needed), keeping its claim.
mGB is committed, so nothing new skips. mGB plays a note on MIDI channel 1 after about 1.5 s of boot (see
`test-native/app-play-mgb.test.ts`); its cart is MBC1 + RAM with no battery.

**Files (all under `packages/retroplug/`):**

| File | Case(s) | Rewrite |
|---|---|---|
| `test-native/app-cores.test.ts` | "the store picks a system's node type from the detected ROM, not the extension" | copy mGB to `__CONFIG_DIR__/lies.nes`; the system's `platform` is `gb` and its node type `rp.sameboy.gb`; a frame is published after a render. Cases 1-4 stay for now (they move in Task 11). |
| `test-native/app-empty-sav.test.ts` | both | mGB beside a 0-byte `.sav` in `__CONFIG_DIR__`; first confirm `readSram` answers null on mGB (no battery), which keeps the case's "seed falls back to the 0-byte file" path; liveness is mGB's note (RMS > 0.001); the project JSON is `{ platform: "gb", core: "sameboy", romPath, roles: [{ kind: "sameboy" }, { kind: "mgb" }] }` (check the role kinds `addSystem` gives mGB). |
| `test-native/capability.test.ts` | all 3 | `graph.add({ romPath: __MGB_ROM__, platform: "gb", core: "sameboy", ... })`, no `coreConfig.enableFm`; `rom.header` becomes the GB header (0x150 bytes); `rom.title` the GB header's title (read it from the ROM's bytes 0x134-0x143 in the test, rather than pinning a guess); check whether `sram.dump` on mGB (RAM, no battery) answers or refuses, and assert what the capability contract says for that case (read `src/capability.ts`); the RAM offsets must lie in SameBoy's `readRam` region (check its length). |
| `test-native/cli-timeline.test.ts` | the one | `loadEmbedded("mgb")`, a Timeline note on channel 1 at 1800 ms (after mGB's boot), RMS > 0.001 in the window after it. The NES Timeline smoke is the Mesen repo's `test/cli/pack.test.ts`. |
| `test-native/write-ram.test.ts` | all 5 | mGB through `DirectGraph`; each offset inside SameBoy's work RAM; read back with `readRam`. |
| `test-native/stage-node-midi.test.ts` | the one | two mGB systems; per-system audio shows each got the channel it was routed. |
| `test-native/render-cli.test.ts` | the cancel case | the render spec `sameboy/mgb-sgb` the render baseline already has (`render-cases.ts`), cancelled mid-run, same exit and output assertions. |
| `test-native/risa-render.test.ts` | song-named output, the onExists rename, a carried gainDb (the three shell cases; read the file to find them) | mGB through the render library, keeping each assertion about the output name, the rename and the gain; the risa cases stay (part 6). |
| `test-ui/ui-services.test.ts` | "a native N8 change repaints the menu" | drop `mGB.gb` instead of `bliptoaster.nes` (the N8 Pro submenu is not gated on the platform). |
| `packages/native/node/test/emu-parity.test.mjs`, `emu-ops.mjs` | the NES leg | removed; the mGB half already runs the same ops; the `getApuState` key check moves out with it (it was NES-only, and the addon loads no pack, so it could not run since M5d: spec/07's Node item). |

And one addition, since `audio-sample-rates` (RetroPlug's only real-core sample-rate test) moves in Task 10:

- Create `test-native/audio-sample-rates-gb.test.ts`: at 48000, 88200, 96000 and 192000 Hz, mGB plays A4 (note 69) on
  channel 1; `detectPitch` of a 1 s window after the note reads 440 Hz within 10 cents (the moved file's tolerance).
  Check mGB's A4 against a first run at 44100 before trusting 440 (mGB's tuning table is the ROM's); if mGB's A4 is not
  440 within a cent at 44100, assert against the 44100 reading instead, and say so in the header.

- [ ] **Step 1: For each row, rewrite the case and run it alone** (`pnpm test:native <slug>`, `pnpm test:ui <slug>`,
  `pnpm test:node`), until it passes. A rewritten case that cannot keep its claim on mGB stops the task: report which,
  and why.
- [ ] **Step 2: Verify the tiers.** `pnpm test:native`, `pnpm test:ui`, `pnpm test:native:packs`, `pnpm test:ui:packs`
  exit 0; the skip baseline does not grow.
- [ ] **Step 3: Commit.** Stage by name;
  `git commit -m "test: the shell cases that rode a NES ride mGB, and a Game Boy sample-rate case"`.

### Task 8: Docs, and Gate A (needs the user)

- [ ] **Step 1: Docs.**
  - spec/06: the SDK's new members in "The pack SDK" section (one line each is enough; the `.d.ts` is the reference);
    `retroplug-cli test --fail-on-skip` and the skip count; `consolefix` (what it is, where it builds, that a test opts
    in, that it ships nowhere); the tiers' list of what still loads Mesen and why (the part 6 packages only).
  - spec/14: `sdl:smoke`'s pack case, `reaper:two-instances-pack`, `test:cli-ts`'s fixture console legs, `test:node`
    (mGB only).
  - spec/07: delete what closed (the Node addon item's NES remark if it has one); add nothing yet.
  - `docs/downloadable-packs-part3-design.md`: section 4 gains the user's three 3b decisions and the fixture console;
    Status says "3b-1 is built".
- [ ] **Step 2: Commit.** `git commit -m "docs: part 3b-1, the SDK's new calls, the skip count and consolefix"`.
- [ ] **Step 3: Full local verification before asking.** `pnpm test`, `pnpm test:native`, `pnpm test:native:packs`,
  `pnpm test:ui`, `pnpm test:ui:packs`, `pnpm test:plugin`, `pnpm test:cli-ts`, `pnpm test:cli-ts:packs`,
  `pnpm sdl:smoke`, `pnpm typecheck`, `pnpm check:boundaries` each exit 0 (`.superpowers/verify/tip-verify-par.sh` runs
  most of them; see its notes). Record the outcome in `.superpowers/part3b/gate-a-local.txt`.
- [ ] **Step 4: Ask the user** to push `feature/modularize` and run CI (Gate A). Nothing in the Mesen repo changes in
  this milestone. After the push, watch the run to its end; on green, record the run id and each job's result in
  `.superpowers/part3b/ci-<run>.txt`. The RetroPlug commit of this green run is "Gate A's commit" below.

---

# Milestone 3b-2: the single-file tests move

### Task 9: The Mesen repo is ready to take tests

All in `packages/mesen` (its own repo, branch `main`), committed there.

**Files:**
- Modify: `sdk.json` (Gate A's commit), `tools/ci.sh`, `.github/workflows/ci.yml` if `ci.sh`'s invocation changes,
  `README.md`, `AGENTS.md`
- Create: `test/roms/bliptoaster-vrc6.nes`, `bliptoaster-s5b.nes`, `bliptoaster-mmc5.nes`, `bliptoaster-n163.nes`,
  `bliptoaster-vrc7.nes`, `bliptoaster.dbg` (copied from RetroPlug's `resources/roms/`, byte-identical: check with
  `cmp`), `test/cli/lib/fixtures.ts`, `test/cli/lib/smsSyncSong.ts`, `test/cli/lib/audio-levels-lib.ts`,
  `test/local/lib/resources.ts`, `test/local/README.md`

- [ ] **Step 1: Pin and copy.** `sdk.json`'s `commit` becomes Gate A's. Copy the ROMs and check each with `cmp`
  against `resources/roms/`; state their licence as the existing ROMs' (BlipToaster's README in `test/roms/` if there
  is one; extend it). Copy `smsSyncSong.ts` and `audio-levels-lib.ts` from `packages/retroplug/test-native/` unchanged
  but for a header line `Copied from RetroPlug's test-native/<file> (part 3b); a pure helper with no imports.`; copy
  the two functions `nesRom()` and `nesRomBattery()` from `packages/retroplug/test/systems/fixtures.ts` into
  `test/cli/lib/fixtures.ts` (functions only: that file imports `@retroplug/smsggdj`).
- [ ] **Step 2: The local folder.** `test/local/lib/resources.ts`:

```ts
// The resources folder a by-hand run names (`retroplug-cli --pack <p> test test/local -- --resources <dir>`): the
// sibling tree that holds ROMs no public repo may carry (nanoloop, risa builds). A case calls skip() when it is absent,
// which is why test/local never runs in CI (tools/ci.sh runs test/cli and test/parity with --fail-on-skip).
import { hostArgs } from "retroplug-cli";

export function resourcesDir(): string | null {
  const args = hostArgs();
  const i = args.indexOf("--resources");
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
}
```

  Check that `retroplug-cli test <dir> -- <args>` hands `<args>` to each file's `hostArgs()` (`cli/sessions/test.ts`'s
  `passthrough`); if the separator differs, follow the command and fix the comment. `test/local/README.md` says how to
  run the folder and what it needs.
- [ ] **Step 3: `tools/ci.sh` runs with `--fail-on-skip`.** The CLI test line gains `--fail-on-skip`. Run
  `RETROPLUG_SDK_ARCHIVE=<RetroPlug>/build/sdk/retroplug-sdk-linux-x64.tar.gz tools/fetch-sdk.sh .retroplug-sdk` (build
  the archive first in RetroPlug: `cmake --build build --target retroplug-sdk -j$(nproc)`; the archive must come from
  Gate A's commit, so build from a clean tree at it), then `tools/ci.sh .retroplug-sdk build-ci`: exits 0.
- [ ] **Step 4: Commit** in the Mesen repo, staging by name:
  `git commit -m "Pin the SDK of RetroPlug's part 3b-1, and take the ROMs and helpers the moving tests need"`.

### Task 10: The import-swap moves (Mesen repo)

These files already ran on the SDK's own modules (`cli/session`, `cli/timeline`, the DSP helpers); each moves by the
rules above with its imports swapped. For a mixed file only the listed cases move; the rest stay in RetroPlug.

| RetroPlug file | Cases that move | Needs |
|---|---|---|
| `cli-apu-envelope` | the one | |
| `cli-breakpoints` | the one | |
| `cli-cpu-write` | the one | |
| `cli-drain-events` | both | |
| `cli-labels` | the one | `test/roms/bliptoaster.dbg` (its pinned addresses come from that hand-written file) |
| `cli-midi-length` | the 6-byte run; the SysEx then note | (the third, "stageMidiIn refuses...", boots nothing and stays) |
| `cli-observe` | the one | `MemoryRegion` from the SDK |
| `cli-profile` | the one | |
| `cli-trace` | the one | |
| `cli-write-cpu` | the one | |
| `cartridge-accuracy` | both | `bliptoaster-s5b.nes`, `bliptoaster-mmc5.nes` |
| `expansion-audio-state` | all 6 | the four mapper variants; `nesRomBattery()`; case 1's ROM goes to `configDir()`; `chipOf` removes its systems |
| `expansion-volume` | both | `bliptoaster-vrc6.nes` |
| `dsp-audio-assert` | "F1 -> F7: VRC6 A4 decoded Hz is in tune" | `bliptoaster-vrc6.nes` (the four synthetic cases stay) |
| `dsp-pitch` | "detectPitch on emulator 2A03 pulse matches getApuState decoded Hz within 5 cents" | (synthetic cases stay) |
| `dsp-reg-decode` | "decodeExpansionWrites(vrc6) reconstructs the note-on registers..." | `bliptoaster-vrc6.nes` (synthetic cases stay) |
| `dsp-spectrogram` | "stft on an emulator 2A03 A440 shows the fundamental..." | (the others stay) |
| `audio-sample-rates` | the one | (Task 7 added RetroPlug's Game Boy twin) |
| `mmc5-mod-hack` | the one | `bliptoaster-mmc5.nes` |
| `nes-invariants` | all 7 | |
| `nes-region-apply` | the one | |
| `ppu-state` | the one | |
| `s5b-envelope-noise` | both | `bliptoaster-s5b.nes` |
| `nes-core-bytes` | the 9 NES cases | (the mGB `drainCoreBytes`-empty case stays in RetroPlug) |
| `nes-capture-mix-drain` | both | `clear()` becomes `removeSystem` |

- [ ] **Step 1: Move each file** to `packages/mesen/test/cli/<name>.test.ts` by the rules. For a mixed file, the Mesen
  file holds only its moving cases, and keeps RetroPlug's name (a reader finds the twin).
- [ ] **Step 2: Run each moved file alone** against the SDK from Task 9's Step 3:
  `RETROPLUG_NO_BUNDLED_PACKS=1 ... .retroplug-sdk/bin/retroplug-cli --pack build-ci/packs/mesen/0.1.0 test test/cli
  <slug> --fail-on-skip` (the env as `tools/ci.sh` sets it), until it passes. Then compare: run the same case in
  RetroPlug (`pnpm test:native <slug>`) and check both print the same measured numbers where the case prints any (a
  pitch, an RMS, a cents error). A difference is a finding: stop and report it.
- [ ] **Step 3: Whole run.** `tools/ci.sh .retroplug-sdk build-ci` exits 0, no skips.
- [ ] **Step 4: Commit** in the Mesen repo: `git commit -m "test: the debugger, APU and expansion cases move here from
  RetroPlug, on the CLI SDK"`.

### Task 11: The store-based moves and Mesen's UI rows (Mesen repo)

These files built the shell's stores by hand; each moves onto `bootSession()` by the rules, using Task 1's
declarations.

| RetroPlug file | Cases that move | Notes |
|---|---|---|
| `app-cores` | NES, SMS, GG boots (cases 1, 3, 4) | `getFrame` for the published frame and the geometry; `view()[0].platform`. Case 2 (GBA) goes to `test/local/app-cores-gba.test.ts`, skipping without `resourcesDir()`. Case 5 stayed in RetroPlug (Task 7). |
| `app-mesen-persistence` | all 4 | `readState`, `duplicateSystem`, `getFrame`, `readSram`, `saveSram`, `newSram`, `view()[0].platform`; synthetic ROMs in `configDir()` with `nesRom()`/`nesRomBattery()`; case 3's bare `new SystemsStore(...)` becomes `addSystem(bad) === null` and `systems().length === 0` (same claim: Mesen's `LoadRom` refuses it and nothing is built) |
| `app-mesen-settings` | both | `getFrame`; `view()[0].roles` for the region read-back |
| `app-play-nes` | the one | `setGain`; `view()[0].roles` holds `nes-n8-midi` |
| `app-play-nes-channels`, `app-play-nes-mono` | each | the id `adopt` returns |
| `audio-levels-nes`, `audio-levels-nes-pins` | each | `test/cli/lib/audio-levels-lib.ts` |
| `app-construct-edit` | 1 (NES FIFO profile edit reaches the core: rxCapacity 0, 2048, 4096), 3 (NES channel export 1 to 5 streams), 4 (SMS FM edit silences an FM song, battery carried) | to `test/cli/construct-edit.test.ts`; case 4 copies the SMS ROM and its battery to `configDir()` first (so no rebuild flushes into `test/roms/`), and uses `readSram`. RetroPlug keeps the shell's half (Task 5). |
| `bliptoaster-rom` case 2 and `risa-rom`'s romBytes case | one case: "romBytes boots a NES system over a nonexistent romPath" | on `bliptoaster.nes` through `new DirectGraph(s.backend, s.project.graph)` with `ConstructSpec.romBytes`; `getFrame(id).published` |
| `mesen-state-ceiling` | the NES leg | `readState`; the GBA leg goes to `test/local/mesen-state-ceiling-gba.test.ts` |
| `sms-fm` | all 3 | `smsSyncSong.ts` |
| `sms-sram` | the SRAM probe case and the battery publish cadence case | `readRam`/`readSram` (the published snapshots, not `readMemory`); smsggdj's four symbol addresses written in as constants with a comment naming their source (`@retroplug/smsggdj/runtime/symbols.generated` at Gate A's commit) |
| `sms-working-song-save` | the writeSram case | `backend.writeSram` with `expect`; `readSram` |
| `risa-m0-spike` | the one | to `test/local/` (its ROM is a risa build from the sibling tree) |

And Mesen's own UI test:
- Move `ts/test/ui.test.ts` to `test/cli/ui.test.ts`: `test`/`expect` from `retroplug-cli`, and
  `MESEN_ROWS`/`MESEN_ROLE`/`consoles` from `await import("pack:mesen/ui")`, `pack:mesen/app`, `pack:mesen/consoles`
  (Task 3 made the `ui` half importable). Delete `ts/test/` (RetroPlug's pure runner then has no Mesen test to walk).
- Add to `test/cli/ui.test.ts` the descriptor half of RetroPlug's old `audio-routing-nes`: the NES's descriptor
  declares `splits.pins` and the SMS, GG and GBA descriptors do not.

- [ ] **Step 1: Move each file** by the rules and the notes above.
- [ ] **Step 2: Run each alone, then the whole folder**, as in Task 10; compare printed numbers with RetroPlug's run
  of the same case. `test/local` runs once by hand: `... test test/local -- --resources /workspaces/resources` passes
  with no skip on this machine (record the output in RetroPlug's `.superpowers/part3b/mesen-local.txt`).
- [ ] **Step 3: Whole run.** `tools/ci.sh .retroplug-sdk build-ci` exits 0, no skips.
- [ ] **Step 4: Docs.** The Mesen repo's README and AGENTS.md: the test folders (`test/cli` in CI, `test/local` by
  hand with `--resources`), the rules for a test here (the SDK only, no `@retroplug/*`), and that the part 6 packages'
  roles come from the SDK's CLI.
- [ ] **Step 5: Commit** in the Mesen repo: `git commit -m "test: the store cases and the UI rows move here from
  RetroPlug, on the CLI SDK"`.

### Task 12: RetroPlug lets them go, and Gate B (needs the user)

**Files (RetroPlug):** the moved files and cases deleted; `packages/mesen` pointer; `package.json` and
`scripts/run-plugin-tests.mjs` (`retroplug-mesen-test` out of `test:plugin`); `scripts/skip-baseline.json`; docs.

- [ ] **Step 1: Delete what moved.** Whole files: `cli-apu-envelope`, `cli-breakpoints`, `cli-cpu-write`,
  `cli-drain-events`, `cli-labels`, `cli-observe`, `cli-profile`, `cli-trace`, `cli-write-cpu`, `cartridge-accuracy`,
  `expansion-audio-state`, `expansion-volume`, `audio-sample-rates`, `mmc5-mod-hack`, `nes-invariants`,
  `nes-region-apply`, `ppu-state`, `s5b-envelope-noise`, `nes-capture-mix-drain`, `app-mesen-persistence`,
  `app-mesen-settings`, `app-play-nes`, `app-play-nes-channels`, `app-play-nes-mono`, `audio-levels-nes`,
  `audio-levels-nes-pins`, `mesen-state-ceiling`, `sms-fm`, `risa-m0-spike`, `test-native/author-nes-rplg.ts` only if
  nothing uses it any more (`reaper:n8-midi-timing` does: keep it). Cases from mixed files: `cli-midi-length` (2),
  `dsp-audio-assert`, `dsp-pitch`, `dsp-reg-decode`, `dsp-spectrogram` (1 each), `nes-core-bytes` (9; rename the file to
  what its remaining mGB case proves), `app-cores` (1-4), `bliptoaster-rom` (2), `risa-rom` (the romBytes case),
  `sms-sram` (2), `sms-working-song-save` (1). A helper with no user left (`audio-levels-lib.ts` is still used by
  `audio-levels-gb`: keep it) is deleted. `ts/test/ui.test.ts` left with the Mesen commit.
- [ ] **Step 2: `test:plugin` stops running `retroplug-mesen-test`** (out of `run-plugin-tests.mjs`' `BINARIES` and the
  build list). Its target stays defined (the Mesen package's CMake defines it; `mesen-downstream` and the Mesen repo run
  it).
- [ ] **Step 3: The skip baseline.** Run the tiers with `--update-skip-baseline` only if a listed file left or shrank
  (the ratchet says which); the update may only remove or lower entries.
- [ ] **Step 4: Bump `packages/mesen`** to the Mesen commit of Task 11 (`git -C packages/mesen log -1`), checked:
  `git diff --submodule=log packages/mesen` lists exactly Tasks 9-11's commits.
- [ ] **Step 5: Docs.** spec/06: the tiers no longer hold these cases, `test:plugin`'s list; spec/07: delete "ui.test.ts
  stays in the pure tier" and "the SMS/GG cases prove boot only" (the Mesen repo now carries sms-fm and the SMS SRAM
  cases), add `nes-bench` and `reaper:n8-midi-timing` as Mesen-subject legs that stay here by hand until the SDK carries
  a profiling CLI and a plugin; the part 3 design's Status: "3b-2 is built".
- [ ] **Step 6: Verify.** The full local set of Task 8 Step 3, plus the downstream run by hand:
  `packages/mesen/tools/fetch-sdk.sh` against this tree's `retroplug-sdk` archive and `tools/ci.sh` (as
  `mesen-downstream` does). Record in `.superpowers/part3b/gate-b-local.txt`.
- [ ] **Step 7: Commit** (RetroPlug), staging by name:
  `git commit -m "test: the Mesen cases now run in the Mesen repo; RetroPlug keeps the shell's half"`.
- [ ] **Step 8: Ask the user** to push the Mesen repo's `main` (its CI runs against Gate A's SDK and must be green
  first), then RetroPlug's `feature/modularize` (Gate B). Watch both runs; record them in `.superpowers/part3b/`.

---

# Milestone 3b-3: the parity groups move

### Task 13: The parity rig on the SDK, and the whole groups (Mesen repo)

The rig (`packages/retroplug/test-native/parity/rig.ts`, `group.ts`, `digest.ts`, `scenes.ts`, `blocks.ts`,
`blocks-tiny.ts`, `split.ts`) is copied to `packages/mesen/test/parity/` and moved onto the SDK; then the six groups
that boot only Mesen move with their baselines unchanged.

**Groups moving whole:** `blocks-nes` (12), `blocks-sms` (12), `blocks-gg` (12), `blocks-tiny-nes` (6),
`routing-split-expansion` (10), and `gba` (2, to `test/local/parity-gba.test.ts`: nanoloop).

- [ ] **Step 1: Pin.** `sdk.json` names Gate B's RetroPlug commit (the rig needs nothing newer than Gate A, but pinning
  the latest green run keeps the downstream job and the pin on one SDK).
- [ ] **Step 2: Port the rig.** `digest.ts` copies as is (pure). `rig.ts`: `bootSession` from `retroplug-cli`;
  `RenderBlock` from the SDK; the per-case reset is `project.newProject()`, the ROM copies go under
  `backend.configDir() + "/parity-roms"`; everything else it calls is declared since Task 1 (`setPpq`, `systemCount`,
  `droppedMessages`, `renderBlocks`, `setAudioRouting`, `readRam`, `readSram`, `writeRam`, `setGain`, `view()`'s
  `battery`). `group.ts`: `test`/`expect`/`skip` from `retroplug-cli`; `__PARITY_DIR__` becomes `"test/parity/baseline"`
  (relative to the repo's root); `RP_PARITY_UPDATE`, `RP_PARITY_ONLY`, `RP_PARITY_DUMP`, `RP_PARITY_REQUIRE_TARGET`
  read from the environment as today. The alone-run check (a re-record spawns the file itself per case): it uses
  `tjs.spawn`, `tjs.exePath` and its own path; under `retroplug-cli test` the file is the stripped `.js` in the out dir,
  so take its path from `import.meta.url` (check txiki gives the stripped file's path there) and pass `--pack` through
  the inherited `RETROPLUG_PACK_PATH`. If `import.meta.url` does not name the stripped file, stop and report: the SDK
  then needs a `selfPath()` (a RetroPlug change and another gate), and the check is not dropped. `scenes.ts`: only the
  scenes the moving groups use (NES, SMS, GG and their mapper variants, mGB where a moved case pairs one); ROM paths
  `test/roms/...`; `smsSyncSong` from `test/cli/lib/`; `ChannelExportMode` from the pack's own `ts/enums.ts` (a type
  import from the repo's own source, which the stripper drops).
- [ ] **Step 3: Copy the baselines** `parity/baseline/{blocks-nes,blocks-sms,blocks-gg,blocks-tiny-nes,
  routing-split-expansion,gba}.json` from RetroPlug unchanged (`cmp` after copying).
- [ ] **Step 4: Determinism and the compiler.** `tools/ci.sh` gains a second CLI invocation for `test/parity` with
  `RETROPLUG_DETERMINISTIC=1` (the CLI hands every file its parent's environment, so the variable cannot be per file
  as the native runner sets it). When `RP_PARITY_REQUIRE_TARGET=1` is set, `ci.sh` first checks the pack's compiler
  (CMake's `CMAKE_CXX_COMPILER_ID` and major version, read from `<build>/CMakeCache.txt`) equals the SDK's
  `retroplug-sdk.json` `compiler`, and fails naming both if not. `.github/workflows/ci.yml`'s linux-x64 leg sets
  `RP_PARITY_REQUIRE_TARGET=1` and `CC=gcc-13 CXX=g++-13`.
- [ ] **Step 5: Prove the same bytes.** On this machine (linux-x64-gnu13), with the SDK built from Gate B's commit:
  `RP_PARITY_REQUIRE_TARGET=1 tools/ci.sh .retroplug-sdk build-ci` passes every moved group against the copied
  baselines with no re-record. That pass IS the byte-identity proof (every lane's FNV, the MIDI out, SRAM and RAM
  compared exactly). Also run one group with `RP_PARITY_UPDATE=1 RP_PARITY_ONLY=<one case>` in a scratch copy to prove
  the re-record path and the alone-run check work here, then discard the scratch copy. Record both in RetroPlug's
  `.superpowers/part3b/parity-moved.txt`.
- [ ] **Step 6: Commit** in the Mesen repo: `git commit -m "test: the parity rig on the CLI SDK, and the NES, SMS, GG
  and expansion groups with their baselines unchanged"`.

### Task 14: The split groups' Mesen halves (Mesen repo)

| RetroPlug group | Cases that move | To |
|---|---|---|
| `edits-live` | `nes-apu-latency-live`, `vrc6-expansion-volume-live` | `test/parity/edits-live-nes.test.ts`, baseline `edits-live-nes.json` |
| `render-shapes` | `perSystem-nes-channelSplit`, `perChannel-nes-mix`, `-pins`, `-channels`, `-pinsPlusRef`, `-stereoModPins-role`, `-individualMono-role` | `render-shapes-nes`, `render-shapes-nes.json` |
| `routing-split` | `nes-channelSplit-o2/o4/o8`, `nes-pinSplit-o2/o4/o8`, `nes-stereoPinSplit-o2/o4/o8` | `routing-split-nes`, `routing-split-nes.json` |
| `edits-structure` | `pinSplit-then-stereo` | `edits-structure-nes`, `edits-structure-nes.json` (the state it restores is the mesen role's channel export mode, which only a pin-bearing console has; RetroPlug's half is a fixture twin, Task 15) |
| `determinism.test.ts` (no baseline) | "two Mesen NES boots power on with identical work RAM", "two smsggdj plays render identical audio" | `test/parity/determinism.test.ts` |
| `host-midi-order.test.ts` (no baseline) | "a NES takes the frame-0 CC at frame 0" | `test/parity/host-midi-order.test.ts` |

- [ ] **Step 1: Split each baseline** with a Node one-liner (no Python) that copies the moving cases' entries from
  RetroPlug's `parity/baseline/<group>.json` into the new file, in the group's case order, and writes the result in the
  baseline's own format (one value per line, as `group.ts` writes it). Check: each moved entry is byte-identical to the
  RetroPlug entry it came from (a second one-liner compares them).
- [ ] **Step 2: Write the group files** with only the moving cases, from the RetroPlug group files and their shared
  modules (`edits.ts`, `split.ts`, `routing.ts` as the cases need).
- [ ] **Step 3: Prove the same bytes** as Task 13 Step 5: the whole `test/parity` passes against the split baselines
  with no re-record.
- [ ] **Step 4: Commit** in the Mesen repo: `git commit -m "test: the NES halves of the mixed parity groups, with their
  entries unchanged"`.

### Task 15: RetroPlug's parity groups become Game Boy groups, and Gate C (needs the user)

**Files (RetroPlug):** `packages/retroplug/test-native/parity/*`, `parity/baseline/*`, `scripts/skip-baseline.json`,
`packages/mesen` pointer, docs.

- [ ] **Step 1: Delete what moved.** The six whole groups' test files and baselines; the moved cases from
  `edits-live`, `render-shapes`, `routing-split`, `edits-structure`, `determinism`, `host-midi-order`, and their
  baseline entries (those groups' remaining entries are unchanged: a Node one-liner drops the moved keys and nothing
  else; check with a diff that only those lines went). Remove `parity/gba` from `skip-baseline.json`'s `native` and
  `native-packs` lists. Drop the NES, SMS, GG and GBA scenes nothing uses from `scenes.ts`.
- [ ] **Step 2: Rewrite the mixed cases on Game Boys**, one group at a time, and re-record only their entries:
  - `routing-stereo`, `routing-twoPerInstance`, `routing-onePerInstance` (`routing.ts`): `BY_SLOT` becomes mGB (embedded)
    and copies of the mGB file only, told apart by the gains the cases already set (`setGain(id, -i)`); the 9 n2, n3
    and n5 cases of each group are re-recorded, the 3 n1 cases (mGB alone) keep their entries. The comment that the
    table crosses the SameBoy and Mesen boundary goes; say that a cross-core sum is no longer held here (the user's
    decision, 2026-12-05).
  - `midi-routing` (all 5): `setup3` becomes three mGB systems (embedded, a file copy, a second file copy); the
    "fourChannelsPerInstance gives the third system channels 8..11" silence still holds (mGB listens on 0..3).
  - `edits-structure`: `replace-mid-run` replaces mGB with a second mGB file copy (a store edit; the cross-core replace
    is no longer held); `pinSplit-then-stereo`'s shell half becomes a fixture case only if `consolefix` is loaded in
    parity runs, which it is not: instead add `channelSplit-then-stereo` on mGB (leaving a channel split restores the
    stereo routing's streams), and say the pin half is the Mesen repo's.
  - `render-shapes`: `perSystem-mixed` becomes mGB, mGB file, mGB file at distinct gains.
  - `routing-split`: `gb-channelSplit-two-systems` becomes two mGB systems.
  Re-record each rewritten entry alone: `RP_PARITY_UPDATE=1 RP_PARITY_ONLY=<case> pnpm test:native parity/<group>` on
  this machine (linux-x64-gnu13), then run the group unfiltered without the variable: it must pass, and the alone-run
  check must have run at the re-record. Every entry not rewritten stays byte-identical (check with `git diff` on the
  baseline: only rewritten cases' lines change).
- [ ] **Step 3: Verify.** `RP_PARITY_REQUIRE_TARGET=1 pnpm test:native parity` exits 0; with the fixtures,
  `RP_FAIL_ON_SKIP=1 RETROPLUG_RESOURCES_DIR=/workspaces/resources pnpm test:native parity` exits 0; the full local set
  of Task 8 Step 3; the downstream run by hand as in Task 12 Step 6. Then the proof that nothing else boots Mesen: move
  `build/bin/packs/mesen` aside, run `pnpm test:native` and `pnpm test:ui`, and check that every failing file is one
  this plan's last section lists as staying until part 6; record the list in `.superpowers/part3b/without-mesen.txt`
  and move the pack back. A file not on that list is a case this plan missed: sort it before the commit.
- [ ] **Step 4: Docs.**
  - spec/06's parity section: the counts after the move (the survey's figure is 125 cases, 82 fixture-free and 43
    fixture-gated, in 23 groups; count them from the files, do not copy the survey), what the Mesen repo holds, the
    re-record rule across the two repos (the decision above, in full), that the Mesen goldens depend on the part 6
    packages' roles through the SDK's CLI and are re-recorded when those packages leave `desktop`.
  - The Mesen repo's AGENTS.md: the same rule from its side, `test/parity`'s determinism invocation,
    `RP_PARITY_REQUIRE_TARGET` and the compiler check.
  - AGENTS.md (RetroPlug): the parity bullet names the two repos in one clause, if it no longer reads true as it is.
  - spec/07: the Downloadable packs entry's part 3 line says 3b is built; delete closed items.
  - The part 3 design's Status: "3b is built"; the loading design's road item 3 likewise.
- [ ] **Step 5: Commit** in RetroPlug after bumping `packages/mesen` to Task 14's commit (checked with
  `git diff --submodule=log`): `git commit -m "test: the parity groups that booted Mesen run in the Mesen repo; the
  mixed groups are Game Boy groups"`.
- [ ] **Step 6: Ask the user** to push the Mesen repo's `main`, then RetroPlug (Gate C). Watch both runs to the end;
  record them in `.superpowers/part3b/`.

---

## What stays in RetroPlug after 3b, and why

- **The part 6 packages' emulator cases** (risa, smsggdj, BlipToaster): the `risa-*`, `sms-*` (but the moved cases),
  `dsp-risa-sync*`, `dsp-sms-sync*`, `app-song-recents-sms`, `bliptoaster-rom*` (but case 2), `render-*`'s smsggdj and
  risa rows, `kit-*` (no boot), parity's `risa`, `blocks-tiny-risa`, `sync-sms`; the UI tier's `bliptoaster-settings`,
  `recent-smsggdj`, `working-song-smsggdj`, `risa-overlay`, `overlay-actions` and the two `menu-action-cycler` files (the
  shell's renderer through BlipToaster's Kits rows, the one fixture-free cart with action-cycler rows); `test:cli-ts`'s
  smsggdj render legs and section 9's console cases; the smsggdj, risa and VRC7 Reaper legs. They are the one reason
  RetroPlug's tiers still load Mesen, and part 6 moves them with their packages.
- **By hand, Mesen-subject, no SDK route yet:** `nes-bench` (a profiling CLI) and `reaper:n8-midi-timing` (a plugin).
- **Nothing else boots a NES, SMS, GG or GBA.** Task 15's Step 3 proves it with Mesen's pack moved aside.
