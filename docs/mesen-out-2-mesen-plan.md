# Mesen out, part 2: the Mesen repo's new tests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land in RetroPlug-mesen, on a branch, every test half that leaves RetroPlug with Mesen (design
`docs/mesen-out-design.md` sections 3.1 and 4.3), each reaching the shell only through the SDK pinned in `sdk.json`;
move the per-console compile-out proof there; drop the `packages/mesen` mount from its docs; and list the retired items
as known gaps. The branch is then ready to merge, which happens only when the user asks.

**Architecture:** Six new CLI test files and two shared helpers in the flat `test/cli` folder, plus one test case added
to `app-cores.test.ts`. A ROM a core would not boot is classified through the SDK's mock projects (the shell's own
store over an in-memory backend that runs no core) and read back through declared surface only (a saved project file,
the unsaved-changes list); everything else boots real Mesen cores through `bootSession()` and the menu model. Recorded
data lives in `test/cli/recorded-*.json`, recorded the first time by an update variable in the test (the cart repos'
pattern) and cross-checked, before it is committed, against the RetroPlug values it replaces by small node scripts kept
in RetroPlug's gitignored `.superpowers/` folder. One table (the 598 knob rows) needs an SDK export that does not exist
yet: its task is gated on the user's decision (section "SDK gaps").

**Tech Stack:** TypeScript run by the SDK's `retroplug-cli test` (stripped, not compiled: erasable syntax only), the
SDK's `bootSession`, `mockProjects`, `menuModel`, `pack:mesen/*` halves; bash (`tools/*.sh`); CMake + Ninja + gcc 13;
GitHub Actions (`.github/workflows/ci.yml`); node 26 for the cross-check scripts (never Python).

---

## Review amendments

Made by the plan review, after the user's decisions D1 and D2; each is applied in the task it names.

- **D1, G1 approved:** RetroPlug exports `systemKnobs`, `droppedKnobs` and `SystemKnobs` (part 1's Task 0b). Task 10 is
  no longer optional: it runs last before Task 11, behind an explicit stop-and-ask gate (its Step 0) on that RetroPlug
  commit being pushed with a green `build.yml` run, and moves `sdk.json` to it. Every other task lands first, on the
  SDK `sdk.json` pins today.
- **D2, the Reaper legs:** the Known gaps entry names `n8-midi-timing` alone and points at RetroPlug's spec/07 entry
  "A DAW harness in the SDK" (part 4 writes it). `sms-sync` and `gg-sync` are smsggdj's and leave this repo's list (that
  entry carries them); `params-vrc7` is not a gap here (RetroPlug retargets it onto mGB, and the VRC7 lanes it held are
  BlipToaster's pack's).
- **The typecheck stays, standalone:** Task 9 no longer deletes `tsconfig.json` and the `typecheck` script. The SDK
  ships `types/tsconfig.json` with the `retroplug-cli` and contract declarations (a pack repo built on the SDK alone
  extends `./.retroplug-sdk/types/tsconfig.json`), so the tracked config extends it over `ts/` and `examples/`
  (exactly what `tools/ci.sh` checks), and `npm run typecheck` runs the SDK's TypeScript.
- **Every Appendix A row of part 1 has a home or a stated retirement:** the new section "Appendix A, row by row". Three
  rows needed new cases: the GBA's roles (row 15, added to Task 1's case), the schema's `fifoDepth` clamp (row 23,
  Task 2) and the menu model on a real NES probing no device (row 50, a new `menu-devices` file in Task 7). The file
  and case counts of Tasks 2, 7, 9 and 11 follow.
- **Pushes are gates:** Task 10 Step 0 and Task 11 Step 4 stop and ask; nothing here pushes on its own.

## Decisions the user owns (read before starting)

1. **SDK gap G1: decided, yes (D1).** Task 10 runs once RetroPlug's export commit (part 1's Task 0b) is pushed and
   its `build.yml` run is green; its Step 0 is the gate. Every other task runs on the SDK `sdk.json` pins today
   (RetroPlug `9b32598b3`); nothing else here waits on RetroPlug.
2. **Merging and pushing.** Nothing here is pushed, merged to `main` or opened as a PR without the user's word. The CI
   leg Task 8 adds is proven only by a run the user starts by pushing the branch.

## File Structure

All paths are in the standalone clone `/workspaces/RetroPlug-mesen` unless absolute.

| Path | Change | Responsibility |
|---|---|---|
| `test/cli/rig.ts` | create | Shared helpers: stage a ROM (with its `.sav`) in `configDir()`, an env var, read/write a repo file, capture `console.warn`. |
| `test/cli/fixtures.ts` | modify | Add `gbaRomIdle()`, a GBA image a Mesen core builds and idles on. |
| `test/cli/app-cores.test.ts` | modify | One new case: a NES carries `mesen` then `nes-n8-midi`, an SMS `mesen` alone. |
| `test/cli/mesen-role.test.ts` | create | The mesen role's schema: defaults, unknown-label fallback, whole-percent expansion volume, through the role and the store. |
| `test/cli/store-facts.test.ts` | create | A Sega machine from the region nibble; a stored `gameGear` not reported; `sdRoot: null` loads. |
| `test/cli/migrate-v3.test.ts` | create | Literal copy of RetroPlug's `V3_ROLE_ENUMS.mesen`, held to the schema; a v2 NES project loads to the frozen values. |
| `test/cli/console-cases.ts` | create | The ROM, field and value inputs of the console tables, each ROM case naming its RetroPlug row. |
| `test/cli/console-tables.test.ts` | create | Classify, battery and stream tables vs `recorded-consoles.json`; descriptor invariants. |
| `test/cli/recorded-consoles.json` | create (recorded) | The tables' record. |
| `test/cli/console-streams.test.ts` | create | Stream counts per export mode through real cores (`renderAudioPerChannel`). |
| `test/cli/menu-recorded.test.ts` | create | This pack's instance-menu rows and cycler steps vs `recorded-menu.json`. |
| `test/cli/menu-devices.test.ts` | create | The menu model on a real NES: no N8 row with no N8 attached, and no device probed. |
| `test/cli/recorded-menu.json` | create (recorded) | The menu record. |
| `test/cli/console-knobs.test.ts` | create, Task 10 | The 598 knob rows through `systemKnobs` / `droppedKnobs` vs `recorded-knobs.json`. |
| `test/cli/recorded-knobs.json` | create (recorded), Task 10 | The knob record. |
| `tools/build-all-consoles.sh` | create | The per-console compile-out proof, moved from RetroPlug's `tools/build-mesen-all-consoles.sh`, on the SDK. |
| `.github/workflows/ci.yml` | modify | Linux x64 runs the compile-out proof's `--off` mode. |
| `.gitignore` | modify | Ignore the proof's build folders; reword the pnpm comment. |
| `README.md`, `AGENTS.md` | modify | No mount; records; compile-out proof; "Known gaps". |
| `CMakeLists.txt`, `native/CMakeLists.txt`, `tools/ci.sh`, `test/parity/group.ts`, nine `native/test/*.cpp`, four `native/src/system/mesen/*`, `ts/app.ts` | modify (comments only) | Drop `packages/mesen/` paths, `pnpm` scripts and RetroPlug-checkout wording. |
| `package.json` | modify | The `typecheck` script runs the SDK's TypeScript over the tracked `tsconfig.json`. |
| `tsconfig.json` | modify | Extends the SDK's `.retroplug-sdk/types/tsconfig.json` over `ts/` and `examples/`, not RetroPlug's in-tree configs. |
| `sdk.json` | modify, Task 10 | Pin the RetroPlug commit that exports G1. |

Scratch (gitignored in RetroPlug's worktree, never committed anywhere):
`/workspaces/mesen-out/.superpowers/mesen-extraction/mesen-run/` (logs, `cli-one.sh`) and
`/workspaces/mesen-out/.superpowers/mesen-extraction/xcheck/` (cross-check scripts and RetroPlug's records).

No new ROM goes into `test/roms`: every case boots a committed ROM or a synthetic image built in `fixtures.ts` /
`console-cases.ts`. No `--allow-skip` is added: no new case is gated on a ROM the repo lacks.

## Rules for implementers

- Work in `/workspaces/RetroPlug-mesen` only; the scratch folders above are the only other place you write. Never edit a
  tracked file of `/workspaces/mesen-out` or `/workspaces/cuttlefish`.
- Edit files with the Edit and Write tools (a deletion is `git rm <path>`). Stage by name (`git add <paths>`), never
  `git add -A` / `.`. Never `git stash`. Never push, merge, rebase onto `main` or open a PR.
- Commits carry no `Co-Authored-By` trailer and no attribution of any kind.
- Obey `/workspaces/RetroPlug-mesen/AGENTS.md`: a test imports only `retroplug-cli` and `pack:mesen/*`; `test/cli` is
  flat and a relative import spells `.js`; a battery cart boots from a copy in `configDir()`; every system a case builds
  is removed once its state is read; comments wrap at 120 columns, never use the em dash character, and never say
  "step N" or "Task N".
- Never use Python. Long runs (`tools/ci.sh`, `tools/build-all-consoles.sh`) go through the Bash tool's
  `run_in_background` and are waited on through their completion notification, never a bare `&` or `nohup`.
- A "pass" is an exit-zero run you saw. A first recording that disagrees with its cross-check, or a case that does not
  behave as this plan expects, is investigated (superpowers:systematic-debugging) and reported to the user: never
  re-record to make it pass, loosen an assertion, or add a skip.
- Never set `RP_PARITY_UPDATE`; `test/parity/baseline/` must not change on this branch.
- `sdk.json` moves only in Task 10, and only to a RetroPlug commit with a green `build.yml` run.

## The run helper used by every task

Task 0 writes `/workspaces/mesen-out/.superpowers/mesen-extraction/mesen-run/cli-one.sh`, which runs one file of
`test/cli` exactly as `tools/ci.sh` runs the folder. In the tasks, `CLI1` stands for that path:

```
CLI1=/workspaces/mesen-out/.superpowers/mesen-extraction/mesen-run/cli-one.sh
```

`$CLI1 <name filter> [more retroplug-cli test arguments]`, with any update variable set in front of it. A test file
needs no rebuild (the CLI strips it at run time); a change under `native/` or `ts/` needs the pack rebuilt by a
`tools/ci.sh` run first.

---

### Task 0: The standalone clone, its SDK and the baseline

**Files:** none tracked. Creates `/workspaces/RetroPlug-mesen` and the scratch folders.

- [ ] **Step 1: Read the part 1 plan's hand-off list.** If `/workspaces/mesen-out/docs/mesen-out-1-prep-plan.md`
  exists, read its appendix "Handed to the Mesen plan" and check that its rows are still the 51 this plan's "Appendix
  A, row by row" section maps (a home here or a stated retirement). A row added or changed since is reported to the
  user before Task 1.

- [ ] **Step 2: Clone and branch.**

```bash
gh repo clone tommitytom/RetroPlug-mesen /workspaces/RetroPlug-mesen
cd /workspaces/RetroPlug-mesen && git checkout -b feature/retroplug-tests main && git log --oneline -1 && cat sdk.json
```

Expected: `9064963 Mesen 0.3.1` (or a newer `main`: note its hash and read what it changed under `test/cli` before
going on) and `"commit": "9b32598b3d3f75066e82abf36a011a56da8e83bf"`.

- [ ] **Step 3: Fetch the pinned SDK.**

```bash
cd /workspaces/RetroPlug-mesen && tools/fetch-sdk.sh .retroplug-sdk
```

Expected last line: `fetch-sdk: retroplug-sdk-linux-x64 at RetroPlug 9b32598b3d3f75066e82abf36a011a56da8e83bf, in
/workspaces/RetroPlug-mesen/.retroplug-sdk`. If it answers that there is no green run, or the artifact expired, stop and
ask the user (re-running RetroPlug's `build.yml` is theirs to start).

- [ ] **Step 4: Write the scratch folders and the run helper.** Create
  `/workspaces/mesen-out/.superpowers/mesen-extraction/mesen-run/cli-one.sh` with the Write tool:

```bash
#!/usr/bin/env bash
# Runs the files of the Mesen repo's test/cli whose name holds <filter>, as tools/ci.sh runs the folder: the built pack
# as the one pack on the path and nothing of the user's (no bundled packs, an empty installed-packs root, no settings).
#   cli-one.sh <name filter> [retroplug-cli test arguments...]
set -euo pipefail
repo=/workspaces/RetroPlug-mesen
cd "$repo"
filter="${1:?usage: cli-one.sh <name filter> [retroplug-cli test arguments...]}"
shift
home="$repo/build-ci/cli-home"
mkdir -p "$home"
version="$(node -p 'require("./pack.json").version')"
RETROPLUG_NO_BUNDLED_PACKS=1 RETROPLUG_PACKS_DIR="$home/packs" RETROPLUG_PACKS_CACHE_DIR="$home/packs-cache" \
	RETROPLUG_USER_CONFIG_DIR="$home/config" \
	"$repo/.retroplug-sdk/bin/retroplug-cli" --pack "$repo/build-ci/packs/mesen/$version" \
	test test/cli "$filter" --out "$repo/build-ci/cli-test" --fail-on-skip "$@"
```

Then:

```bash
chmod +x /workspaces/mesen-out/.superpowers/mesen-extraction/mesen-run/cli-one.sh
mkdir -p /workspaces/mesen-out/.superpowers/mesen-extraction/xcheck
```

- [ ] **Step 5: Run `tools/ci.sh` once as the baseline** (the linux-x64 CI leg's form: gcc 13 and the parity goldens
  held to their target). Run it with `run_in_background` and wait for the notification:

```bash
cd /workspaces/RetroPlug-mesen && CC=gcc-13 CXX=g++-13 RP_PARITY_REQUIRE_TARGET=1 tools/ci.sh .retroplug-sdk build-ci \
  > /workspaces/mesen-out/.superpowers/mesen-extraction/mesen-run/baseline.log 2>&1; echo "exit $?"
```

Then `grep -E '^(ci:|PASS|FAIL|failed|skipped|test cases)' .../mesen-run/baseline.log`. Expected: `exit 0`;
`ci: typecheck passed`; `ci: compiler GNU 13.x matches the SDK's GNU 13.x`; Catch2's summary with 8 skipped (the
GBA cases without `RETROPLUG_RESOURCES_DIR`); `PASS: 42/42 test file(s) ok, 3 case(s) skipped` (test/cli);
`PASS: 12/12 test file(s) ok, 2 case(s) skipped` (test/parity); `ci: passed (linux-x64)`. Record the exact counts: the
final task compares against them. A red baseline is reported to the user before any task.

- [ ] **Step 6: Confirm the tree is clean** (`git status --short` prints nothing: `.retroplug-sdk/` and `build-ci/`
  are ignored). Nothing to commit.

---

### Task 1: The shared helpers, and the NES's roles on Mesen

The `nes-n8-midi` attach assertion of RetroPlug's dropped `tools/fixtures/ts-harness-console/tests/console.test.ts`.

**Files:**
- Create: `test/cli/rig.ts`
- Modify: `test/cli/fixtures.ts`
- Modify: `test/cli/app-cores.test.ts`

- [ ] **Step 1: Write `test/cli/rig.ts`:**

```ts
// What several CLI tests share: a ROM staged in this file's config folder (with its sibling battery), an environment
// variable of the run, a file of the repo read or written, and the warnings a call printed. Not a *.test.ts, so the
// harness strips it beside the tests and runs none of it.
import type { Session } from "retroplug-cli";

declare const tjs: { env: Record<string, string | undefined> };

/** An environment variable of this run (the CLI hands every file its parent's environment), or undefined. */
export function envVar(name: string): string | undefined {
  return tjs.env[name];
}

/** `bytes` written as `name` in this file's config folder (a fresh one per test file); the path. */
export function stage(s: Session, name: string, bytes: Uint8Array): string {
  const path = `${s.backend.configDir()}/${name}`;
  if (!s.backend.writeFile(path, bytes)) throw new Error(`cannot write ${path}`);
  return path;
}

/** The repo's ROM `rom` (a test/roms path) copied into the config folder as `name`, with its sibling `.sav`, when it
 *  has one, renamed to match: the store adopts a sibling battery and a rebuild flushes into it, which must never be the
 *  repo's own file. The copy's path. */
export function stageRom(s: Session, rom: string, name: string): string {
  const bytes = s.backend.readFile(rom);
  if (!bytes) throw new Error(`no ${rom} (run from the repo's root)`);
  const path = stage(s, name, bytes);
  const sav = s.backend.readFile(rom.slice(0, rom.lastIndexOf(".")) + ".sav");
  if (sav) stage(s, name.slice(0, name.lastIndexOf(".")) + ".sav", sav);
  return path;
}

/** A JSON file of the repo (the run's working directory), parsed. */
export function readRepoJson(s: Session, path: string): any {
  const bytes = s.backend.readFile(path);
  if (!bytes) throw new Error(`no ${path} (run from the repo's root, or record it with its test's update variable)`);
  return JSON.parse(new TextDecoder().decode(bytes));
}

/** `text` written to the repo file `path`: a re-record. */
export function writeRepoText(s: Session, path: string, text: string): void {
  if (!s.backend.writeFile(path, new TextEncoder().encode(text))) {
    throw new Error(`cannot write ${path} (run from the repo's root)`);
  }
}

/** What `fn` returned, and every console.warn it printed (the store logs a load's repairs there). */
export function warned<T>(fn: () => T): { result: T; warnings: string[] } {
  const warnings: string[] = [];
  const warn = console.warn;
  console.warn = (...args: unknown[]) => void warnings.push(args.map(String).join(" "));
  try {
    return { result: fn(), warnings };
  } finally {
    console.warn = warn;
  }
}
```

- [ ] **Step 2: Add the GBA image to `test/cli/fixtures.ts`.** Edit the header's first two lines:

old:
```
// Minimal ROM byte buffers for the CLI tests. Copied from RetroPlug's test/systems/fixtures.ts (part 3b), the two
// NES functions only: that file's other exports import RetroPlug's own packages. Not a *.test.ts, so
```
new:
```
// Minimal ROM byte buffers for the CLI tests. The two NES functions are copied from RetroPlug's test/systems/
// fixtures.ts (part 3b); the GBA image is this repo's own, since no ROM in test/roms is a GBA one. Not a *.test.ts, so
```

and append at the end of the file:

```ts

// The GBA logo the GBA descriptor's detector reads at 0x04 (ts/consoles.ts).
const GBA_LOGO = [
  0x24, 0xff, 0xae, 0x51, 0x69, 0x9a, 0xa2, 0x21, 0x3d, 0x84, 0x82, 0x0a, 0x84, 0xe4, 0x09, 0xad,
  0x11, 0x24, 0x8b, 0x98, 0xc0, 0x81, 0x7f, 0x21, 0xa3, 0x52, 0xbe, 0x19, 0x93, 0x09, 0xce, 0x20,
];

/** A minimal GBA image a Mesen core builds and idles on: an ARM branch-to-self as the entry point's first word (the
 *  cartridge's 0x08000000) and the logo at 0x04, which is all the detector reads, in 0x200 bytes (Mesen's LoadRom wants
 *  0xC0 at least). For a case that needs a GBA system to exist, not to play. */
export function gbaRomIdle(): Uint8Array {
  const b = new Uint8Array(0x200);
  b.set([0xfe, 0xff, 0xff, 0xea], 0); // b . (ARM, little-endian)
  b.set(GBA_LOGO, 0x04);
  return b;
}
```

- [ ] **Step 3: Add the roles case to `test/cli/app-cores.test.ts`.** Edit the import line:

old:
```
import { resourcesDir } from "./resources.js";
```
new:
```
import { resourcesDir } from "./resources.js";
import { gbaRomIdle } from "./fixtures.js";
import { stage, stageRom } from "./rig.js";
```

and append at the end of the file:

```ts

test("a NES boots on Mesen with the mesen role then the n8 MIDI role, an SMS and a GBA with the mesen role alone", () => {
  // The SDK's CLI links the n8 package, whose ROM provider attaches `nes-n8-midi` to every NES after the core's own
  // role; a Sega cart and a GBA get none. Moved from RetroPlug's tools/fixtures/ts-harness-console/tests/console.test.ts
  // (the NES and SMS) and test/system-settings/registry.test.ts (the provider order for a NES and a GBA), which ran
  // them while Mesen was part of RetroPlug.
  const s = bootSession();
  const cases: [string, string, string[]][] = [
    [stageRom(s, NES, "roles-bliptoaster.nes"), "nes", ["mesen", "nes-n8-midi"]],
    [stageRom(s, SMS, "roles-smsggdj.sms"), "sms", ["mesen"]],
    [stage(s, "roles-idle.gba", gbaRomIdle()), "gba", ["mesen"]],
  ];
  for (const [rom, platform, kinds] of cases) {
    const id = s.project.systems.addSystem(rom);
    expect(id != null, rom).toBe(true);
    try {
      const view = s.project.systems.view().find((v) => v.id === id)!;
      expect(view.platform, rom).toBe(platform);
      expect(view.core, rom).toBe("mesen");
      expect(view.roles.map((r) => r.kind), rom).toEqual(kinds);
    } finally {
      s.project.systems.removeSystem(id!);
    }
  }
});
```

(`app-cores.test.ts` does not import `fixtures.js` today; if it already does by the time this runs, add `gbaRomIdle` to
that import instead of a second line.)

- [ ] **Step 4: Run it.**

```bash
$CLI1 app-cores --allow-skip app-cores=1
```

Expected: TAP `1..5`, `ok 5 - a NES boots on Mesen with the mesen role then the n8 MIDI role, ...`, the GBA case
skipped as before, and `PASS: 1/1 test file(s) ok, 1 case(s) skipped`; exit 0.

- [ ] **Step 5: Commit.**

```bash
cd /workspaces/RetroPlug-mesen && git add test/cli/rig.ts test/cli/fixtures.ts test/cli/app-cores.test.ts
git commit -m "test: a NES carries the n8 MIDI role after the mesen role, as RetroPlug's console test held"
```

---

### Task 2: The mesen role's schema

The Mesen half of RetroPlug's `test/system-settings/registry.test.ts`: `systemRoleFor("mesen")` and its defaults, "mesen
schema: fills defaults + defaults an unknown region", "expansion volume is a whole percent", and the NES half of
"defaultRoles: system role first"; and the schema's half of `test/systems/store-resources.test.ts`'s "a stored
construct value the schema repairs takes the rebuild it needs" (the `fifoDepth` clamp).

**Files:**
- Create: `test/cli/mesen-role.test.ts`

- [ ] **Step 1: Write the test.**

```ts
// The mesen role (this pack's app half): the core-config role every Mesen system carries, the defaults its schema
// fills, the value an unknown label falls back to, and the whole percent its expansion volume is held to, read from the
// role itself and through the store a session drives (a NES's roles as the shell fills them, and an edit the store
// parses through the schema). Moved from RetroPlug's test/system-settings/registry.test.ts (its mesen cases) when Mesen
// left RetroPlug.
import { test, expect, bootSession } from "retroplug-cli";
import { stageRom } from "./rig.js";

const { MESEN_ROLE } = await import("pack:mesen/app");

/** What the schema fills for an empty config: every field at its default. */
const DEFAULTS = {
  region: "auto",
  removeSpriteLimit: false,
  enableFm: true,
  apuLatencyMs: 1.4,
  s5bNoise: "n8",
  mmc5PhaseReset: "n8",
  expansionVolume: 100,
  channelExportMode: "mix",
  sdRoot: "",
  fifo: "instant",
  fifoDepth: 0,
  fifoBytesPerSecond: 0,
  n8Link: "auto",
  n8LinkRttUs: 2200,
  driveRealCart: true,
};

test("the mesen role is a system role named after its core, and its schema fills every default", () => {
  expect(MESEN_ROLE.kind).toBe("mesen");
  expect(MESEN_ROLE.category).toBe("system");
  expect(MESEN_ROLE.schema.parse({})).toEqual(DEFAULTS);
});

test("an unknown region falls back to auto, and a field given keeps its value", () => {
  expect(MESEN_ROLE.schema.parse({ region: 99 })).toEqual(DEFAULTS);
  expect(MESEN_ROLE.schema.parse({ removeSpriteLimit: true })).toEqual({ ...DEFAULTS, removeSpriteLimit: true });
});

test("expansion volume is a whole percent from 0 to 200, as its node takes it", () => {
  // The node's param is an int: the planner rounds a document's value and the core takes whole percent, so the schema a
  // store holds rounds too.
  const volume = (v: unknown): number => MESEN_ROLE.schema.parse({ expansionVolume: v }).expansionVolume;
  expect(volume(25.7)).toBe(26);
  expect(volume(25.2)).toBe(25);
  expect(volume(-5)).toBe(0);
  expect(volume(250)).toBe(200);
  expect(volume(Number.NaN)).toBe(100); // the field's default, as a non-number gets
});

test("a FIFO depth beyond the node's range is clamped to its ceiling", () => {
  // The value an edit stores for a hand-edited depth: RetroPlug's store held, until Mesen left it, that a stored
  // 2_000_000 reaches the document as the node's default and that the next edit stores this clamp (the rebuild that
  // follows is the shell's, held there on its fixture console; the node's default is the knob table's construct column).
  const depth = (v: unknown): number => MESEN_ROLE.schema.parse({ fifoDepth: v }).fifoDepth;
  expect(depth(2_000_000)).toBe(1 << 20);
  expect(depth(-1)).toBe(0);
});

test("a NES system carries the mesen role first, at the schema's defaults", () => {
  const s = bootSession();
  const id = s.project.systems.addSystem(stageRom(s, "test/roms/bliptoaster.nes", "defaults.nes"));
  expect(id != null).toBe(true);
  try {
    const roles = s.project.systems.view().find((v) => v.id === id)!.roles;
    expect(roles[0]).toEqual({ kind: "mesen", config: DEFAULTS });
  } finally {
    s.project.systems.removeSystem(id!);
  }
});

test("the store holds an expansion-volume edit to the whole percent the schema gives", () => {
  const s = bootSession();
  const id = s.project.systems.addSystem(stageRom(s, "test/roms/bliptoaster.nes", "volume.nes"));
  expect(id != null).toBe(true);
  try {
    // A param edit: set live, so the system keeps its id.
    const stored = (v: number): unknown => {
      expect(s.project.systems.setRoleConfig(id!, "mesen", { expansionVolume: v }), `edit ${v}`).toBe(true);
      return s.project.systems.view().find((x) => x.id === id)!.roles.find((r) => r.kind === "mesen")!.config
        .expansionVolume;
    };
    expect(stored(25.7)).toBe(26);
    expect(stored(250)).toBe(200);
    expect(stored(-5)).toBe(0);
  } finally {
    s.project.systems.removeSystem(id!);
  }
});
```

- [ ] **Step 2: Run it.**

```bash
$CLI1 mesen-role
```

Expected: `1..6`, six `ok` lines, `PASS: 1/1 test file(s) ok`; exit 0.

- [ ] **Step 3: Commit.**

```bash
cd /workspaces/RetroPlug-mesen && git add test/cli/mesen-role.test.ts
git commit -m "test: the mesen role's defaults and whole-percent expansion volume, moved from RetroPlug"
```

---

### Task 3: Two store facts that are Mesen's

The Mesen half of RetroPlug's `test/systems/store-graph.test.ts`: "an adopt never reports a key its document supplies
itself (a Game Gear's gameGear)" and "a hand-edited sdRoot that is not a string loads at the node's empty root", plus
the registry's `platformEntry("gg").nodeSettings` fact, read here as the machine the core builds.

**Files:**
- Create: `test/cli/store-facts.test.ts`

- [ ] **Step 1: Write the test.**

```ts
// What the shell does with a Mesen system that is this pack's own fact. A Sega 8-bit cart's machine is its header's
// region nibble whatever its extension says, and a Game Gear's `gameGear` is a setting the shell writes from the
// platform, so a stored one is never reported as a dropped knob; the machine's proof is its picture's size, as
// app-cores' Game Gear case reads it. And an `sdRoot` a hand edit left null loads at the node's own empty root, with
// the load saying so, rather than failing. Moved from RetroPlug's test/systems/store-graph.test.ts (its Game Gear and
// sdRoot cases) when Mesen left RetroPlug.
import { test, expect, bootSession, type Session } from "retroplug-cli";
import { stageRom, warned } from "./rig.js";

const GG = "test/roms/smsggdj_v0_45.gg"; // its header's region nibble is 6: a Game Gear
const SMS = "test/roms/smsggdj_v0_45.sms"; // 4: a Master System
const NES = "test/roms/bliptoaster.nes";

/** The picture system `id` publishes after a second of rendering: its size, and whether it published at all. */
function picture(s: Session, id: number): string {
  s.audio.renderAudio(1000);
  const frame = s.backend.getFrame(id);
  return `${frame?.width}x${frame?.height} ${frame?.published ? "published" : "not published"}`;
}

test("a Game Gear header named .sms boots a Game Gear, and a Master System header named .gg a Master System", () => {
  const s = bootSession();
  const cases: [string, string, string, string][] = [
    [GG, "nibble-gg.sms", "gg", "160x144 published"],
    [SMS, "nibble-sms.gg", "sms", "256x192 published"],
  ];
  for (const [rom, name, platform, seen] of cases) {
    const id = s.project.systems.addSystem(stageRom(s, rom, name));
    expect(id != null, name).toBe(true);
    try {
      expect(s.project.systems.view().find((v) => v.id === id)!.platform, name).toBe(platform);
      expect(picture(s, id!), name).toBe(seen);
    } finally {
      s.project.systems.removeSystem(id!);
    }
  }
});

test("an adopted Game Gear's stored gameGear is not reported as a dropped knob, and it boots a Game Gear", () => {
  const s = bootSession();
  const rom = stageRom(s, GG, "adopt-gg.sms");
  const { result: id, warnings } = warned(() =>
    s.project.systems.adopt({ romPath: rom, core: "mesen", roles: [{ kind: "mesen", config: { gameGear: true } }] }),
  );
  expect(id != null).toBe(true);
  try {
    expect(warnings.filter((w) => w.includes("gameGear"))).toEqual([]);
    expect(s.project.systems.view().find((v) => v.id === id)!.platform).toBe("gg");
    expect(picture(s, id!)).toBe("160x144 published");
  } finally {
    s.project.systems.removeSystem(id!);
  }
});

test("a hand-edited sdRoot that is not a string loads at the node's empty root, and the load says so", () => {
  // A hand edit for "no SD root" is null. The document cannot carry it (the node reads a string), so the node's own
  // default, the empty root (a per-build scratch card), is written in its place, and the store keeps what the file
  // said.
  const s = bootSession();
  const rom = stageRom(s, NES, "sdroot.nes");
  const { result: id, warnings } = warned(() =>
    s.project.systems.adopt({ romPath: rom, core: "mesen", roles: [{ kind: "mesen", config: { sdRoot: null } }] }),
  );
  expect(id != null).toBe(true);
  try {
    expect(warnings.filter((w) => w.startsWith("[systems]"))).toEqual([
      `[systems] ${rom}: its stored mesen config holds a value this build does not read as written: ` +
        "dropped sdRoot null",
    ]);
    const config = s.project.systems.view().find((v) => v.id === id)!.roles.find((r) => r.kind === "mesen")!.config;
    expect(config.sdRoot).toBe(null);
    expect(picture(s, id!).endsWith(" published")).toBe(true);
  } finally {
    s.project.systems.removeSystem(id!);
  }
});
```

- [ ] **Step 2: Run it.**

```bash
$CLI1 store-facts
```

Expected: `1..3`, three `ok` lines, `PASS: 1/1 test file(s) ok`; exit 0.

- [ ] **Step 3: Commit.**

```bash
cd /workspaces/RetroPlug-mesen && git add test/cli/store-facts.test.ts
git commit -m "test: a Sega machine from its region nibble, and a null sdRoot loads, moved from RetroPlug's store tests"
```

---

### Task 4: The frozen v3 enum table (`V3_ROLE_ENUMS.mesen`, written by the v2 to v3 step)

The Mesen cross-check of RetroPlug's `test/project/migrate-v3-frozen.test.ts`. The literal it copies is RetroPlug's
`packages/retroplug/src/projectConfig.ts` lines 491-492 and 508 at `e337fdcac` (`V3_MESEN_REGIONS`,
`V3_MESEN_CHANNEL_EXPORTS`, `V3_ROLE_ENUMS.mesen`); check the copy against them before committing:

```bash
git -C /workspaces/mesen-out show e337fdcac:packages/retroplug/src/projectConfig.ts | sed -n '491,492p;506,510p'
```

**Files:**
- Create: `test/cli/migrate-v3.test.ts`

- [ ] **Step 1: Write the test.**

```ts
// RetroPlug's v2 to v3 project step rewrites a mesen role's integer region and channelExportMode to the strings it
// froze for them (V3_ROLE_ENUMS.mesen in RetroPlug's src/projectConfig.ts), and goes on writing those whatever this
// pack's enums become: so every frozen value must stay one this pack's schema accepts as written, or an old NES project
// loads at a default. A literal copy of the frozen table, held to the schema, and an old project loaded through the
// session to the values its integers meant. Moved from RetroPlug's test/project/migrate-v3-frozen.test.ts (its mesen
// cross-check) when Mesen left RetroPlug.
import { test, expect, bootSession } from "retroplug-cli";
import { stage, stageRom } from "./rig.js";

const { MESEN_ROLE } = await import("pack:mesen/app");

/** RetroPlug's V3_ROLE_ENUMS.mesen, copied as literals. A frozen list never moves: a difference from RetroPlug's is
 *  this copy's mistake, never a reason to change the list. */
const V3_MESEN: Readonly<Record<string, readonly string[]>> = {
  region: ["auto", "ntsc", "pal", "dendy", "ntscJapan"],
  channelExportMode: ["mix", "stereoModPins", "pinsPlusRef", "individualMono"],
};

for (const [field, frozen] of Object.entries(V3_MESEN)) {
  test(`every frozen mesen.${field} value is one the schema accepts as written`, () => {
    expect(frozen.filter((value) => MESEN_ROLE.schema.parse({ [field]: value })[field] !== value)).toEqual([]);
  });
}

test("a v2 NES project's integer region and export mode load as the values their writer meant", () => {
  const s = bootSession();
  const rom = stageRom(s, "test/roms/bliptoaster.nes", "v2.nes");
  for (let i = 0; i < V3_MESEN.region.length; i++) {
    const config: Record<string, number> = { region: i };
    if (i < V3_MESEN.channelExportMode.length) config.channelExportMode = i;
    const file = {
      schemaVersion: "2",
      settings: {},
      systems: [{ platform: "nes", core: "mesen", romPath: rom, roles: [{ kind: "mesen", config }] }],
    };
    const path = stage(s, `v2-${i}.rplg`, new TextEncoder().encode(JSON.stringify(file)));
    expect(s.project.load(path).kind, `ordinal ${i}`).toBe("loaded");
    const view = s.project.systems.view();
    expect(view.length, `ordinal ${i}`).toBe(1);
    try {
      const got = view[0].roles.find((r) => r.kind === "mesen")!.config;
      expect(got.region, `region ordinal ${i}`).toBe(V3_MESEN.region[i]);
      if (i < V3_MESEN.channelExportMode.length) {
        expect(got.channelExportMode, `channelExportMode ordinal ${i}`).toBe(V3_MESEN.channelExportMode[i]);
      }
    } finally {
      s.project.systems.removeSystem(view[0].id);
    }
  }
});
```

- [ ] **Step 2: Run it.**

```bash
$CLI1 migrate-v3
```

Expected: `1..3`, three `ok` lines, `PASS: 1/1 test file(s) ok`; exit 0.

- [ ] **Step 3: Commit.**

```bash
cd /workspaces/RetroPlug-mesen && git add test/cli/migrate-v3.test.ts
git commit -m "test: RetroPlug's frozen v2 mesen enums stay ones the schema accepts, and a v2 NES project loads to them"
```

---

### Task 5: The classify, battery and stream tables

The Mesen rows of RetroPlug's `test/consoles/registry.test.ts` + `cases.ts` + `recorded.ts` (classify, battery,
streams), the NES/GBA/Sega cases of `test/paths/rom-format.test.ts`, the NES/GBA/SMS/GG rules of
`test/systems/battery.test.ts` (and its "SystemView.battery is derived from the ROM header" NES half), and three
descriptor invariants RetroPlug held over every registered console: the probed fields, the role's fields reaching a
node, and the splits' tap modes. RetroPlug's values live, at `e337fdcac`, in
`packages/retroplug/test/consoles/recorded.ts`: `RECORDED_CLASSIFY` (line 14), `RECORDED_BATTERY` (line 31),
`RECORDED_STREAMS` (line 917).

**Files:**
- Create: `test/cli/console-cases.ts`
- Create: `test/cli/console-tables.test.ts`
- Create (recorded): `test/cli/recorded-consoles.json`
- Scratch: `/workspaces/mesen-out/.superpowers/mesen-extraction/xcheck/consoles.mjs`, `rp-recorded.mts`

- [ ] **Step 1: Write `test/cli/console-cases.ts`:**

```ts
// The inputs of console-tables.test.ts and console-knobs.test.ts: the ROM files the classification and battery tables
// are read over, and the node types, fields and values the knob table probes, as RetroPlug's test/consoles/cases.ts
// held them for this pack's consoles before Mesen left RetroPlug. Each ROM case names its row in RetroPlug's tables
// (`rp`: its index in CLASSIFY_CASES or BATTERY_CASES there, at RetroPlug e337fdcac), which is how the first recording
// was held equal to RetroPlug's. The Game Boy's own cases stayed there; the two polyglots carrying its logo are here
// because which console wins them is this pack's detectors' rank. Nothing here knows the SDK: it is bytes, extensions
// and values. Not a *.test.ts, so the harness strips it beside the tests and runs none of it.
import { nesRom, nesRomBattery } from "./fixtures.js";

export interface ClassifyCase {
  readonly name: string;
  /** The case's index in RetroPlug's CLASSIFY_CASES. */
  readonly rp: number;
  readonly bytes: Uint8Array;
  /** Lowercase, dot included; absent leaves the store no extension to fall back on. */
  readonly ext?: string;
}

export interface BatteryCase {
  readonly name: string;
  /** The case's index in RetroPlug's BATTERY_CASES. */
  readonly rp: number;
  readonly bytes: Uint8Array;
  readonly ext: string;
  /** The platform the file classifies as, whose battery rule the store reads it with. */
  readonly platform: string;
}

// iNES magic "NES\x1A" at offset 0, the GBA logo (its first 32 bytes) at 0x04, the Game Boy logo (48 bytes) at 0x104,
// and "TMR SEGA" at a Sega bank's end.
const NES_MAGIC = [0x4e, 0x45, 0x53, 0x1a];
const GBA_LOGO = [
  0x24, 0xff, 0xae, 0x51, 0x69, 0x9a, 0xa2, 0x21, 0x3d, 0x84, 0x82, 0x0a, 0x84, 0xe4, 0x09, 0xad,
  0x11, 0x24, 0x8b, 0x98, 0xc0, 0x81, 0x7f, 0x21, 0xa3, 0x52, 0xbe, 0x19, 0x93, 0x09, 0xce, 0x20,
];
const GB_LOGO = [
  0xce, 0xed, 0x66, 0x66, 0xcc, 0x0d, 0x00, 0x0b, 0x03, 0x73, 0x00, 0x83, 0x00, 0x0c, 0x00, 0x0d,
  0x00, 0x08, 0x11, 0x1f, 0x88, 0x89, 0x00, 0x0e, 0xdc, 0xcc, 0x6e, 0xe6, 0xdd, 0xdd, 0xd9, 0x99,
  0xbb, 0xbb, 0x67, 0x63, 0x6e, 0x0e, 0xec, 0xcc, 0xdd, 0xdc, 0x99, 0x9f, 0xbb, 0xb9, 0x33, 0x3e,
];
const SEGA_MAGIC = [0x54, 0x4d, 0x52, 0x20, 0x53, 0x45, 0x47, 0x41];

function buf(len: number, at: number, bytes: number[]): Uint8Array {
  const b = new Uint8Array(len);
  b.set(bytes, at);
  return b;
}

// A Sega image with its 16-byte header at `at`: the magic, then `region` as the high nibble of the header's last byte.
// 3/4 are Master System (Japan/Export), 5/6/7 Game Gear, 0 an unfilled homebrew field.
function segaRom(at: number, region: number, len = 0x20000): Uint8Array {
  const b = buf(len, at, SEGA_MAGIC);
  b[at + 0xf] = (region << 4) | 0x0c;
  return b;
}

// An iNES header carrying a flags6 byte (the battery bit is 0x02). RetroPlug's battery cases read a bare header; the
// store reaches the rule only for a file that classifies, so these carry the magic, which the rule does not read.
function inesHeader(flags6: number): Uint8Array {
  const b = buf(0x10, 0, NES_MAGIC);
  b[6] = flags6;
  return b;
}

// The shapes three carts' fixtures gave RetroPlug's tables, with none of a cart's markers: a Master System image 0x8200
// bytes long, an NES 2.0 header for mapper 5 (MMC5) with a battery in a 0x200-byte image, and a 32 KB NROM image with
// no battery.
function sms8200Rom(): Uint8Array {
  const b = buf(0x8200, 0x7ff0, SEGA_MAGIC);
  b[0x7ff0 + 0xf] = 4 << 4;
  return b;
}
function nes2Mmc5Rom(): Uint8Array {
  return buf(0x200, 0, [...NES_MAGIC, 0x20, 0x04, 0x53, 0x08, 0x00, 0x00, 0xa0]);
}
function nromRom(): Uint8Array {
  return buf(0x10 + 0x8000 + 0x2000, 0, [...NES_MAGIC, 0x02, 0x01, 0x01]);
}
function gbaRom(): Uint8Array {
  return buf(0x8000, 0x04, GBA_LOGO);
}
function garbage(): Uint8Array {
  return new Uint8Array(0x8000);
}

const nesOverGb = buf(0x8000, 0x104, GB_LOGO);
nesOverGb.set(NES_MAGIC, 0);
const gbaOverGb = buf(0x8000, 0x104, GB_LOGO);
gbaOverGb.set(GBA_LOGO, 0x04);

// RetroPlug's fixtures this pack's consoles answer, each with its index in RetroPlug's fixture list: its CLASSIFY_CASES
// held the ten fixtures bare, then each behind the five extensions in turn, so fixture f behind extension e is row
// 10 + 5f + e.
const FIXTURES: readonly [string, number, Uint8Array][] = [
  ["gbaRom", 3, gbaRom()],
  ["nesRom", 4, nesRom()],
  ["nesRomBattery", 5, nesRomBattery()],
  ["sms8200Rom", 6, sms8200Rom()],
  ["nes2Mmc5Rom", 7, nes2Mmc5Rom()],
  ["nromRom", 8, nromRom()],
  ["garbage", 9, garbage()],
];
const EXTENSIONS = [".gb", ".nes", ".sms", ".gg", ".bin"];

export const CLASSIFY_CASES: readonly ClassifyCase[] = [
  ...FIXTURES.map(([name, rp, bytes]) => ({ name, rp, bytes })),
  ...FIXTURES.flatMap(([name, f, bytes]) =>
    EXTENSIONS.map((ext, e) => ({ name: `${name}${ext}`, rp: 10 + 5 * f + e, bytes, ext })),
  ),
  // The synthetic headers the detectors are pinned on, and buffers no detector claims.
  { name: "nes magic, 64 bytes", rp: 60, bytes: buf(64, 0, NES_MAGIC) },
  { name: "nes magic, exactly 4 bytes", rp: 61, bytes: new Uint8Array(NES_MAGIC) },
  { name: "gba logo at 0x04", rp: 62, bytes: buf(0x2000, 0x04, GBA_LOGO) },
  { name: "gba logo, exactly to the guard", rp: 63, bytes: buf(0x04 + 32, 0x04, GBA_LOGO) },
  { name: "all zero", rp: 66, bytes: new Uint8Array(0x8000) },
  { name: "six bytes", rp: 67, bytes: new Uint8Array([1, 2, 3, 4, 5, 6]) },
  { name: "empty", rp: 68, bytes: new Uint8Array(0) },
  { name: "three bytes of the nes magic", rp: 69, bytes: new Uint8Array([0x4e, 0x45, 0x53]) },
  // The polyglots: two signatures in one file, so the detectors' order is what answers.
  { name: "polyglot: nes over gb", rp: 71, bytes: nesOverGb },
  { name: "polyglot: gba over gb", rp: 72, bytes: gbaOverGb },
  // Sega 8-bit: each bank-end offset, the copier-header shift, and every region nibble.
  { name: "sega at 0x7ff0", rp: 73, bytes: segaRom(0x7ff0, 4) },
  { name: "sega at 0x3ff0", rp: 74, bytes: segaRom(0x3ff0, 4) },
  { name: "sega at 0x1ff0", rp: 75, bytes: segaRom(0x1ff0, 4) },
  { name: "sega at 0x7ff0 + copier", rp: 76, bytes: segaRom(0x7ff0 + 0x200, 4) },
  { name: "sega at 0x1ff0 + copier, gg", rp: 77, bytes: segaRom(0x1ff0 + 0x200, 6) },
  { name: "sega region 3", rp: 78, bytes: segaRom(0x7ff0, 3) },
  { name: "sega region 4", rp: 79, bytes: segaRom(0x7ff0, 4) },
  { name: "sega region 5", rp: 80, bytes: segaRom(0x7ff0, 5) },
  { name: "sega region 6", rp: 81, bytes: segaRom(0x7ff0, 6) },
  { name: "sega region 7", rp: 82, bytes: segaRom(0x7ff0, 7) },
  { name: "sega unfilled region", rp: 83, bytes: segaRom(0x7ff0, 0) },
  { name: "sega unfilled region, .gg", rp: 84, bytes: segaRom(0x7ff0, 0), ext: ".gg" },
  { name: "sega unfilled region, .sms", rp: 85, bytes: segaRom(0x7ff0, 0), ext: ".sms" },
  { name: "sega unfilled region, .bin", rp: 86, bytes: segaRom(0x7ff0, 0), ext: ".bin" },
  { name: "headerless, .sms", rp: 87, bytes: new Uint8Array(0x8000), ext: ".sms" },
  { name: "headerless, .gg", rp: 88, bytes: new Uint8Array(0x8000), ext: ".gg" },
  { name: "sega truncated to the cheap tier", rp: 90, bytes: segaRom(0x7ff0, 4).subarray(0, 0x134) },
  { name: "sega one byte short of its header", rp: 91, bytes: segaRom(0x7ff0, 4).subarray(0, 0x7ff0 + 7) },
  // Precedence: real content always beats the extension.
  { name: "nes, .sms", rp: 92, bytes: buf(0x8000, 0, NES_MAGIC), ext: ".sms" },
  { name: "gba, .sms", rp: 94, bytes: buf(0x8000, 0x04, GBA_LOGO), ext: ".sms" },
  { name: "sega region 6, .sms", rp: 95, bytes: segaRom(0x7ff0, 6), ext: ".sms" },
  { name: "sega region 4, .gg", rp: 96, bytes: segaRom(0x7ff0, 4), ext: ".gg" },
];

/** The battery cases this pack's consoles answer: each console's own reading of its header. */
export const BATTERY_CASES: readonly BatteryCase[] = [
  { name: "nesRom (flags6 0)", rp: 0, bytes: nesRom(), ext: ".nes", platform: "nes" },
  { name: "nesRomBattery (flags6 0x12)", rp: 1, bytes: nesRomBattery(), ext: ".nes", platform: "nes" },
  { name: "iNES flags6 0x02", rp: 2, bytes: inesHeader(0x02), ext: ".nes", platform: "nes" },
  { name: "iNES flags6 0x01", rp: 3, bytes: inesHeader(0x01), ext: ".nes", platform: "nes" },
  { name: "iNES header, four bytes", rp: 4, bytes: new Uint8Array(NES_MAGIC), ext: ".nes", platform: "nes" },
  { name: "gbaRom", rp: 26, bytes: gbaRom(), ext: ".gba", platform: "gba" },
  { name: "sms zeroed header", rp: 27, bytes: new Uint8Array(0x8000), ext: ".sms", platform: "sms" },
  { name: "gg zeroed header", rp: 28, bytes: new Uint8Array(0x8000), ext: ".gg", platform: "gg" },
  { name: "sms with no header read", rp: 29, bytes: new Uint8Array(0), ext: ".sms", platform: "sms" },
  { name: "sms8200Rom", rp: 30, bytes: sms8200Rom(), ext: ".sms", platform: "sms" },
];

/** This pack's node types, as RetroPlug's tables keyed them. */
export const KNOB_TYPES = ["rp.mesen.nes", "rp.mesen.gba", "rp.mesen.sms"] as const;

/** The fields each node type owns (its descriptor's setting, construct-time and param fields), each probed with every
 *  value of KNOB_VALUES. */
export const OWN_FIELDS: Readonly<Record<string, readonly string[]>> = {
  "rp.mesen.nes": [
    "region",
    "removeSpriteLimit",
    "apuLatencyMs",
    "s5bNoise",
    "mmc5PhaseReset",
    "expansionVolume",
    "sdRoot",
    "fifo",
    "fifoDepth",
    "fifoBytesPerSecond",
    "n8Link",
    "n8LinkRttUs",
    "channelExportMode",
  ],
  "rp.mesen.gba": [],
  "rp.mesen.sms": ["enableFm"],
};

/** Fields a node type does NOT own, probed with the same values: another node's label field, another node's whole
 *  number, and a name no node has. A node carries none of them, whatever the value. */
export const FOREIGN_FIELDS: Readonly<Record<string, readonly string[]>> = {
  "rp.mesen.nes": ["enableFm", "fastBoot", "nope"],
  "rp.mesen.gba": ["enableFm", "fifoDepth", "nope"],
  "rp.mesen.sms": ["region", "fifoDepth", "nope"],
};

/** The values each field is probed with: absent, null, each accepted label and number, and values a node refuses. */
export const KNOB_VALUES: readonly unknown[] = [
  undefined,
  null,
  0,
  1,
  2,
  3,
  0.25,
  -1,
  1.5,
  6,
  100,
  2200,
  1 << 20,
  100_000_000,
  true,
  false,
  "",
  "mix",
  "individualMono",
  "instant",
  "auto",
  "pal",
  "n8",
  "removeDcOffset",
  "gbl",
  "/sd",
];
```

- [ ] **Step 2: Write `test/cli/console-tables.test.ts`:**

```ts
// The shell's answers for this pack's consoles, held to ./recorded-consoles.json: what a ROM file classifies as (the
// store's own classification: the content first, the extension where the content says nothing), whether the cart the
// store builds from it has a battery, and the streams each export mode names; and three invariants of the descriptors
// (the knob cases probe exactly the fields they carry, every field the mesen role fills reaches one of them, and each
// split arms the export mode its config patch names). The classification and the battery are read through a mock
// project, the store over an in-memory backend that runs no core, so a header no core would boot still classifies: the
// platform from the project file it saves, the battery from whether a battery written to the system is an unsaved
// change. These are the Mesen rows of RetroPlug's test/consoles/recorded.ts (RECORDED_CLASSIFY, RECORDED_BATTERY and
// RECORDED_STREAMS at RetroPlug e337fdcac), each record naming its row there (`rp`), and the first recording was held
// equal to them. Moved from RetroPlug's test/consoles/registry.test.ts, test/paths/rom-format.test.ts and
// test/systems/battery.test.ts when Mesen left RetroPlug; the shell's mechanism (the tiered reader, its refusals) is
// RetroPlug's, held there on its fixture console.
//
// A re-record is one run with the variable set, from the repo's root:
// `RP_MESEN_CONSOLES_UPDATE=1 retroplug-cli --pack <the pack> test test/cli console-tables`; read the diff.
import { test, expect, bootSession, mockProjects, type MockProject } from "retroplug-cli";
import { BATTERY_CASES, CLASSIFY_CASES, FOREIGN_FIELDS, KNOB_TYPES, OWN_FIELDS } from "./console-cases.js";
import { envVar, readRepoJson, writeRepoText } from "./rig.js";

const RECORD = "test/cli/recorded-consoles.json";
const s = bootSession();
const mock = await mockProjects(s);
const consoles = (await import("pack:mesen/consoles")).default.consoles;
const { MESEN_ROLE } = await import("pack:mesen/app");

interface Recorded {
  classify: { case: string; rp: number; platform: string }[];
  battery: { case: string; rp: number; battery: boolean }[];
  streams: { type: string; mode: number; ports: string[] | null }[];
}

/** The platform of each system of `m`, in slot order, as the project file it saves names it. */
function savedPlatforms(m: MockProject, count: number): string[] {
  const path = "/proj/saved.rplg";
  if (!m.project.save(path)) throw new Error("the mock project did not save");
  const saved = JSON.parse(new TextDecoder().decode(m.backend.readFile(path)!));
  const platforms = (saved.systems as { platform: string }[]).map((sys) => sys.platform);
  if (platforms.length !== count) throw new Error(`the project saved ${platforms.length} systems, not ${count}`);
  return platforms;
}

function classify(): Recorded["classify"] {
  const m = mock.create();
  const added: number[] = []; // the case each system was added for, in slot order
  CLASSIFY_CASES.forEach((c, i) => {
    const path = `/roms/c${i}${c.ext ?? ""}`;
    m.backend.seed(path, c.bytes);
    if (m.project.systems.addSystem(path) !== null) added.push(i);
  });
  const platforms = savedPlatforms(m, added.length);
  const platformOf = new Map(added.map((i, slot) => [i, platforms[slot]]));
  return CLASSIFY_CASES.map((c, i) => ({ case: c.name, rp: c.rp, platform: platformOf.get(i) ?? "unknown" }));
}

function battery(): Recorded["battery"] {
  const m = mock.create();
  const ids = BATTERY_CASES.map((c, i) => {
    const path = `/roms/b${i}${c.ext}`;
    m.backend.seed(path, c.bytes);
    const id = m.project.systems.addSystem(path);
    if (id === null) throw new Error(`${c.name} did not load`);
    // A battery the cart wrote: an unsaved change exactly when the store gave the cart a battery.
    m.backend.setSram(id, Uint8Array.of(1));
    return id;
  });
  const dirty = new Set(m.unsavedChanges().flatMap((item) => (item.kind === "sram" ? [item.id] : [])));
  const platforms = savedPlatforms(m, ids.length);
  BATTERY_CASES.forEach((c, i) => {
    if (platforms[i] !== c.platform) throw new Error(`${c.name} classified as ${platforms[i]}, not ${c.platform}`);
  });
  return BATTERY_CASES.map((c, i) => ({ case: c.name, rp: c.rp, battery: dirty.has(ids[i]) }));
}

/** Each node type's descriptor. */
function descriptorOf(type: string): any {
  const d = consoles.find((x: { nodeType: string }) => x.nodeType === type);
  if (!d) throw new Error(`no descriptor for ${type}`);
  return d;
}

function streams(): Recorded["streams"] {
  // A console that declares no streams reports the shell's one stereo mix: recorded as null, which is its declaration.
  return KNOB_TYPES.flatMap((type) => {
    const d = descriptorOf(type);
    return [0, 1, 2, 3].map((mode) => ({
      type,
      mode,
      ports: d.streams ? d.streams(mode).map((p: { port: string }) => p.port) : null,
    }));
  });
}

let current: Recorded | undefined;
const now = (): Recorded => (current ??= { classify: classify(), battery: battery(), streams: streams() });
const recorded = (): Recorded => readRepoJson(s, RECORD);

/** The record as text: one row a line, so a diff names the rows that moved. */
function text(r: Recorded): string {
  const rows = (list: unknown[]) => list.map((row) => `  ${JSON.stringify(row)}`).join(",\n");
  return `{\n "classify": [\n${rows(r.classify)}\n ],\n "battery": [\n${rows(r.battery)}\n ],\n` +
    ` "streams": [\n${rows(r.streams)}\n ]\n}\n`;
}

/** The rows of `got` that differ from `want`'s, each named by `label`. */
function differs<T>(got: T[], want: T[], label: (row: T) => string): string[] {
  return got.flatMap((row, i) =>
    JSON.stringify(row) === JSON.stringify(want[i])
      ? []
      : [`${label(row)}: ${JSON.stringify(row)}, recorded ${JSON.stringify(want[i])}`],
  );
}

if (envVar("RP_MESEN_CONSOLES_UPDATE") === "1") {
  test("re-record the console tables", () => writeRepoText(s, RECORD, text(now())));
}

test("the record holds exactly the case lists", () => {
  expect(recorded().classify.map((r) => r.case)).toEqual(CLASSIFY_CASES.map((c) => c.name));
  expect(recorded().battery.map((r) => r.case)).toEqual(BATTERY_CASES.map((c) => c.name));
  expect(recorded().streams.map((r) => `${r.type} ${r.mode}`)).toEqual(now().streams.map((r) => `${r.type} ${r.mode}`));
});

test("each ROM file classifies as recorded", () => {
  expect(differs(now().classify, recorded().classify, (r) => r.case)).toEqual([]);
});

test("each cart's battery is as recorded", () => {
  expect(differs(now().battery, recorded().battery, (r) => r.case)).toEqual([]);
});

test("each export mode names the recorded streams", () => {
  expect(differs(now().streams, recorded().streams, (r) => `${r.type} mode ${r.mode}`)).toEqual([]);
});

test("the knob cases probe exactly the fields each descriptor carries, and another console's field is on none", () => {
  const wrong: string[] = [];
  for (const type of KNOB_TYPES) {
    const d = descriptorOf(type);
    const fields = [
      ...Object.keys(d.settingFields ?? {}),
      ...Object.keys(d.constructFields ?? {}),
      ...(d.configParams ?? []),
    ];
    if (JSON.stringify([...fields].sort()) !== JSON.stringify([...OWN_FIELDS[type]].sort())) {
      wrong.push(`${type}: ${fields.join(",")} (the cases probe ${OWN_FIELDS[type].join(",")})`);
    }
    for (const field of FOREIGN_FIELDS[type]) if (fields.includes(field)) wrong.push(`${type} carries ${field}`);
  }
  expect(wrong).toEqual([]);
});

test("every field the mesen role fills reaches a node here, and a construct field falls back to its default", () => {
  // A field in no descriptor is dead: a knob added to the role and forgotten there would never reach a core. And a
  // construct-time field's fallback is what a document names when the stored config holds no value the node takes, so
  // it must be the schema's default, or an old project's sparse config would name another value than a fresh one and
  // its first edit would rebuild the system for nothing.
  const defaults = MESEN_ROLE.schema.parse({}) as Record<string, unknown>;
  const wrong: string[] = [];
  for (const field of Object.keys(defaults)) {
    // Placement, not a knob: it decides whether the shell places a real cart, and no node carries it.
    if (field === "driveRealCart") continue;
    const carriers = KNOB_TYPES.filter((type) => OWN_FIELDS[type].includes(field));
    if (carriers.length === 0) wrong.push(`${field} reaches no node`);
    for (const type of carriers) {
      const construct = descriptorOf(type).constructFields?.[field];
      if (!construct) continue;
      const fallback = JSON.stringify(construct.fallback);
      const fill = JSON.stringify(defaults[field]);
      if (fallback !== fill || !construct.takes(defaults[field])) {
        wrong.push(`${type}.${field}: fallback ${fallback}, default ${fill}`);
      }
    }
  }
  expect(wrong).toEqual([]);
});

test("each split arms the export mode its config patch names", () => {
  // The mode a render builds a node in (the split's configPatch label) and the mode the engine arms for a lone system
  // (its tapMode) must be the same ordinal, or a split renders one layout and arms another.
  const wrong: string[] = [];
  for (const d of consoles) {
    for (const [name, split] of Object.entries((d.splits ?? {}) as Record<string, any>)) {
      if (split.tapMode === undefined && split.configPatch === undefined) continue;
      const modes = d.exportModes;
      const label = modes === undefined ? undefined : split.configPatch?.[modes.field];
      const want = modes !== undefined && typeof label === "string" ? modes.values.indexOf(label) : -1;
      if (want < 0) wrong.push(`${d.id} ${name}: its patch names no export mode`);
      else if (split.tapMode !== want) wrong.push(`${d.id} ${name}: tapMode ${split.tapMode}, the mode is ${want}`);
    }
  }
  expect(wrong).toEqual([]);
  // The NES is this pack's one console with splits, so the loop above was not vacuous.
  const withSplits = consoles.filter((d: { splits?: unknown }) => d.splits !== undefined);
  expect(withSplits.map((d: { id: string }) => d.id)).toEqual(["mesen.nes"]);
});
```

- [ ] **Step 3: Record the tables the first time.**

```bash
RP_MESEN_CONSOLES_UPDATE=1 $CLI1 console-tables
```

Expected: `1..8`, eight `ok` lines (the first is `re-record the console tables`), `PASS: 1/1 test file(s) ok`; exit
0. `test/cli/recorded-consoles.json` now exists: 74 classify rows, 10 battery rows, 12 stream rows. A case that throws
(a battery file that does not load or classifies wrong) is a finding: report it, do not edit the case.

- [ ] **Step 4: Cross-check the recording against RetroPlug's values.** Extract RetroPlug's record:

```bash
X=/workspaces/mesen-out/.superpowers/mesen-extraction/xcheck
git -C /workspaces/mesen-out show e337fdcac:packages/retroplug/test/consoles/recorded.ts > $X/rp-recorded.mts
```

Write `$X/consoles.mjs` with the Write tool:

```js
// Holds the Mesen repo's test/cli/recorded-consoles.json to the rows RetroPlug's test/consoles/recorded.ts held at
// e337fdcac (RECORDED_CLASSIFY, RECORDED_BATTERY, RECORDED_STREAMS), by each row's `rp` index.
//   node consoles.mjs <rp-recorded.mts> <recorded-consoles.json>
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const [rpPath, mesenPath] = process.argv.slice(2);
const rp = await import(pathToFileURL(rpPath).href);
const m = JSON.parse(readFileSync(mesenPath, "utf8"));
const wrong = [];
for (const r of m.classify) {
  const want = rp.RECORDED_CLASSIFY[r.rp];
  if (r.platform !== want) wrong.push(`classify ${r.case} (rp ${r.rp}): ${r.platform}, RetroPlug ${want}`);
}
// Every row RetroPlug answered with one of this pack's platforms is carried.
const carried = new Set(m.classify.map((r) => r.rp));
const MESEN = new Set(["nes", "gba", "sms", "gg"]);
rp.RECORDED_CLASSIFY.forEach((answer, i) => {
  if (MESEN.has(answer) && !carried.has(i)) wrong.push(`classify rp ${i} (${answer}): not carried`);
});
for (const r of m.battery) {
  const want = rp.RECORDED_BATTERY[r.rp];
  if (r.battery !== want) wrong.push(`battery ${r.case} (rp ${r.rp}): ${r.battery}, RetroPlug ${want}`);
}
// A console that declares no streams reports the shell's one stereo mix.
for (const r of m.streams) {
  const row = rp.RECORDED_STREAMS.find(([type, mode]) => type === r.type && mode === r.mode);
  const ports = r.ports ?? ["mix"];
  if (!row) wrong.push(`streams ${r.type} mode ${r.mode}: no RetroPlug row`);
  else if (JSON.stringify(row[3]) !== JSON.stringify(ports)) {
    wrong.push(`streams ${r.type} mode ${r.mode}: ${JSON.stringify(ports)}, RetroPlug ${JSON.stringify(row[3])}`);
  }
}
const held = rp.RECORDED_STREAMS.filter(([type]) => type.startsWith("rp.mesen.")).length;
if (held !== m.streams.length) wrong.push(`streams: ${m.streams.length} rows, RetroPlug held ${held}`);
if (wrong.length) console.log(wrong.join("\n"));
console.log(`${m.classify.length} classify, ${m.battery.length} battery, ${m.streams.length} stream rows: ` +
  `${wrong.length} differ`);
process.exit(wrong.length ? 1 : 0);
```

Run:

```bash
node $X/consoles.mjs $X/rp-recorded.mts /workspaces/RetroPlug-mesen/test/cli/recorded-consoles.json
```

Expected: `74 classify, 10 battery, 12 stream rows: 0 differ`; exit 0. Any difference stops the task: it is either a
case transcribed wrong here (fix the case, re-record, re-check) or the store answering differently from RetroPlug's
pure functions (report it to the user with the row; do not commit the record).

- [ ] **Step 5: Run it as CI will.**

```bash
$CLI1 console-tables
```

Expected: `1..7`, seven `ok` lines, `PASS: 1/1 test file(s) ok`; exit 0. `git status --short` shows only the three new
files.

- [ ] **Step 6: Commit.**

```bash
cd /workspaces/RetroPlug-mesen
git add test/cli/console-cases.ts test/cli/console-tables.test.ts test/cli/recorded-consoles.json
git commit -m "test: the shell's classification, battery and streams for Mesen's consoles, from RetroPlug's tables"
```

---

### Task 6: Stream counts through real cores

The other half of RetroPlug's stream table: that the shell and the core render as many streams as the descriptor names.

**Files:**
- Create: `test/cli/console-streams.test.ts`

- [ ] **Step 1: Write the test.**

```ts
// How many streams a lone system of this pack reports in each export mode, through the render a session drives
// (renderAudioPerChannel: one interleaved pair per stream): a NES one for the mix, three for the pins, four for the
// pins and the reference mix and five for its channels, whether the mesen role's channelExportMode or the routing arms
// the mode; a GBA and a Master System the mix alone, whatever the mode. The ports each mode names are the descriptor's
// own, held by console-tables.test.ts; this holds that the core and the shell render that many. Moved from RetroPlug's
// test/consoles/registry.test.ts (its stream table's Mesen rows) when Mesen left RetroPlug.
import { test, expect, bootSession } from "retroplug-cli";
import { gbaRomIdle } from "./fixtures.js";
import { stage, stageRom } from "./rig.js";

const MODES = ["mix", "stereoModPins", "pinsPlusRef", "individualMono"];

const s = bootSession();
const systems = s.project.systems;
const NES = stageRom(s, "test/roms/bliptoaster.nes", "n.nes");
const SMS = stageRom(s, "test/roms/smsggdj_v0_45.sms", "s.sms");
const GBA = stage(s, "a.gba", gbaRomIdle());

/** The streams a lone system booted from `rom` reports after `arm` (handed its id), over a 100 ms render. */
function streamsOf(rom: string, arm: (id: number) => void): number {
  s.project.newProject(); // no other system, and the routing at its default
  const id = systems.addSystem(rom);
  if (id == null) throw new Error(`${rom} did not load`);
  arm(id);
  // A construct-time edit rebuilt the system under a new id: the live one is the project's only system.
  const live = systems.systems()[0].id;
  try {
    return s.audio.renderAudioPerChannel(live, 100).length;
  } finally {
    systems.removeSystem(live);
  }
}

/** The streams `rom` reports in each export mode, set through the mesen role. */
function byMode(rom: string): number[] {
  return MODES.map((mode) =>
    streamsOf(rom, (id) => {
      if (!systems.setRoleConfig(id, "mesen", { channelExportMode: mode })) throw new Error(`${rom}: ${mode} refused`);
    }),
  );
}

test("a NES reports 1, 3, 4 and 5 streams in the mix, pins, pins-plus-reference and channels modes", () => {
  expect(byMode(NES)).toEqual([1, 3, 4, 5]);
});

test("a NES under the pin and channel routings reports its pins and its channels", () => {
  expect(streamsOf(NES, () => expect(s.project.setAudioRouting("pinSplit")).toBe(true))).toBe(3);
  expect(streamsOf(NES, () => expect(s.project.setAudioRouting("channelSplit")).toBe(true))).toBe(5);
});

test("a GBA and a Master System report the mix alone in every mode", () => {
  expect(byMode(GBA)).toEqual([1, 1, 1, 1]);
  expect(byMode(SMS)).toEqual([1, 1, 1, 1]);
});
```

- [ ] **Step 2: Run it.**

```bash
$CLI1 console-streams
```

Expected: `1..3`, three `ok` lines, `PASS: 1/1 test file(s) ok`; exit 0. If the idle GBA image misbehaves in the core
(a crash, or no system), that is a finding about `gbaRomIdle()` to report, not a reason to drop the GBA leg.

- [ ] **Step 3: Commit.**

```bash
cd /workspaces/RetroPlug-mesen && git add test/cli/console-streams.test.ts
git commit -m "test: each export mode renders as many streams as Mesen's descriptor names"
```

---

### Task 7: The recorded instance menus

The `gba`, `nes`, `sms`, `gg` and `hand-nes` cases of RetroPlug's `test/menu/recorded-cases.ts` /
`recorded-matrix.json` (this pack's rows of them), which also hold the NES knob rows' labels of
`test/menu/leaves.test.ts` line 71. RetroPlug's values live at `e337fdcac` in
`packages/retroplug/test/menu/recorded-matrix.json` under the keys `gba`, `nes`, `sms`, `gg`, `hand-nes` (their
`tree` nodes whose id starts `sys-nes-` / `sys-sms-`, and their `rows` of the same ids).

A record holds this pack's rows only, as the cart repos' `menu-recorded` tests hold their subtree only: the shell's rows
around them are RetroPlug's to record.

**Files:**
- Create: `test/cli/menu-recorded.test.ts`, `test/cli/menu-devices.test.ts`
- Create (recorded): `test/cli/recorded-menu.json`
- Scratch: `/workspaces/mesen-out/.superpowers/mesen-extraction/xcheck/menu.mjs`, `rp-matrix.json`

- [ ] **Step 1: Write the test.**

```ts
// This pack's rows of the instance menu, replayed through the SDK's menu model and held to ./recorded-menu.json. For a
// GBA, a NES, a Master System, a Game Gear and a NES whose mesen config was written by hand: every row the pack's ui
// half contributes (the `sys-nes-*` and `sys-sms-*` ids: its role rows and its SD card builder's), the node it sits
// under, and each of its cyclers stepped one full cycle, read the way a user reads it: the label after each step, what
// the step wrote to the system's mesen config, and the node MIDI it staged. A record holds this pack's rows only; the
// shell's rows around them are RetroPlug's to record. They are this pack's rows of the `gba`, `nes`, `sms`, `gg` and
// `hand-nes` records of RetroPlug's test/menu/recorded-matrix.json at RetroPlug e337fdcac, and the first recording was
// held equal to them. Moved from RetroPlug's test/menu/recorded-trees.test.ts (and the NES knob rows of its
// test/menu/leaves.test.ts) when Mesen left RetroPlug.
//
// A re-record is one run with the variable set, from the repo's root:
// `RP_MESEN_MENU_UPDATE=1 retroplug-cli --pack <the pack> test test/cli menu-recorded`; read the diff.
import { test, expect, bootSession, menuModel, type MenuNode } from "retroplug-cli";
import { gbaRomIdle } from "./fixtures.js";
import { envVar, readRepoJson, stage, stageRom, writeRepoText } from "./rig.js";

const RECORD = "test/cli/recorded-menu.json";
const NES = "test/roms/bliptoaster.nes";
const SMS = "test/roms/smsggdj_v0_45.sms";
const GG = "test/roms/smsggdj_v0_45.gg";

const s = bootSession();
const menu = await menuModel(s);
const systems = s.project.systems;

/** The ids this pack's ui half contributes (ts/ui/index.ts): its rows and its SD card builder's. */
const OWN = /^sys-(nes|sms|gg|gba)-/;

interface Placed {
  parent: string;
  id: string;
  kind: string;
  label: string;
  disabled?: true;
}
interface Step {
  label: string;
  stored: Record<string, unknown>;
  staged: { nodeId: string; bytes: number[] }[];
}
interface Cycler {
  default: string;
  steps: Step[];
}
interface Recorded {
  nodes: Placed[];
  cyclers: Record<string, Cycler>;
}
interface Case {
  name: string;
  /** Build the case's one system; its id. */
  build(): number;
}

function add(path: string): number {
  const id = systems.addSystem(path);
  if (id == null) throw new Error(`${path} did not load`);
  return id;
}

const CASES: readonly Case[] = [
  { name: "gba", build: () => add(stage(s, "a.gba", gbaRomIdle())) },
  { name: "nes", build: () => add(stageRom(s, NES, "n.nes")) },
  { name: "sms", build: () => add(stageRom(s, SMS, "s.sms")) },
  { name: "gg", build: () => add(stageRom(s, GG, "g.gg")) },
  {
    // A project whose mesen config was written by hand: adopt keeps a core role's config as stored, which is the case
    // the rows' fallbacks exist for (an unknown label, a value out of range, a number or a string where a flag goes).
    name: "hand-nes",
    build: () => {
      const config = {
        region: "no-such-region",
        removeSpriteLimit: "yes",
        apuLatencyMs: 99,
        expansionVolume: -5,
        driveRealCart: 1,
        enableFm: "off",
      };
      const romPath = stageRom(s, NES, "h.nes");
      const id = systems.adopt({ romPath, core: "mesen", roles: [{ kind: "mesen", config }] });
      if (id == null) throw new Error("the hand-edited NES did not adopt");
      return id;
    },
  },
];

function clear(): void {
  for (const v of systems.view()) systems.removeSystem(v.id);
}

/** Every node of a tree that is this pack's, with the id of the node it sits under ("" at the top), in order. */
function placed(items: readonly MenuNode[], parent: string, out: Placed[] = []): Placed[] {
  for (const i of items) {
    if (OWN.test(i.id)) {
      const gate = i.disabled === true ? { disabled: true as const } : {};
      out.push({ parent, id: i.id, kind: i.kind, label: i.label, ...gate });
    }
    if (i.children) placed(i.children, i.id, out);
  }
  return out;
}

/** Node `id` anywhere in a tree. */
function find(items: readonly MenuNode[], id: string): MenuNode | undefined {
  for (const i of items) {
    if (i.id === id) return i;
    const below = i.children ? find(i.children, id) : undefined;
    if (below) return below;
  }
  return undefined;
}

/** System `id`'s mesen config, as the store holds it. */
function configOf(id: number): Record<string, unknown> {
  return systems.view().find((v) => v.id === id)?.roles.find((r) => r.kind === "mesen")?.config ?? {};
}

/** The keys at which `after` differs from `before`, with the value each holds after ("<absent>" for one removed). */
function diff(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
    out[key] = after[key] === undefined ? "<absent>" : after[key];
  }
  return out;
}

/** A staged node's id by its system's position rather than the id a run allocated: "sys-<id>" is "sys0". */
function nodeKey(nodeId: string): string {
  const m = /^(sys|cart)-(\d+)$/.exec(nodeId);
  if (!m) return nodeId;
  const at = systems.view().findIndex((v) => v.id === Number(m[2]));
  return at < 0 ? nodeId : `${m[1]}${at}`;
}

/** One case: its rows, then each cycler stepped one full cycle in document order (a row a step gates away ends its own
 *  cycle there, since there is no next label to read). */
async function recordCase(c: Case): Promise<Recorded> {
  clear();
  let id = c.build();
  try {
    const nodes = placed(menu.instance(id).items, "");
    const cyclers: Record<string, Cycler> = {};
    for (const node of nodes) {
      if (node.kind !== "cycler") continue;
      const start = find(menu.instance(id).items, node.id)?.label;
      if (start === undefined) continue;
      const steps: Step[] = [];
      for (let n = 0; n < 60; n++) {
        const before = configOf(id);
        const run = await menu.cycle(id, node.id, 1);
        if (run.system === null) throw new Error(`${c.name}: ${node.id} took its system away`);
        id = run.system; // a construct-time field's edit rebuilds the system under a new id
        const stored = diff(before, configOf(id));
        const staged = run.staged.map((m) => ({ nodeId: nodeKey(m.nodeId), bytes: [...m.bytes] }));
        const next = find(menu.instance(id).items, node.id);
        if (!next) {
          steps.push({ label: "<row gone>", stored, staged });
          break;
        }
        steps.push({ label: next.label, stored, staged });
        if (next.label === start) break;
      }
      cyclers[node.id] = { default: start, steps };
    }
    return { nodes, cyclers };
  } finally {
    clear();
  }
}

let current: Promise<Record<string, Recorded>> | undefined;
function now(): Promise<Record<string, Recorded>> {
  current ??= (async () => {
    const out: Record<string, Recorded> = {};
    for (const c of CASES) out[c.name] = await recordCase(c);
    return out;
  })();
  return current;
}

const recorded = (): Record<string, Recorded> => readRepoJson(s, RECORD);

if (envVar("RP_MESEN_MENU_UPDATE") === "1") {
  test("re-record the menu cases", async () => writeRepoText(s, RECORD, JSON.stringify(await now(), null, 1) + "\n"));
}

test("the records are exactly the cases", () => {
  expect(Object.keys(recorded()).sort()).toEqual(CASES.map((c) => c.name).sort());
});

test("a GBA shows no row of this pack", async () => {
  expect((await now()).gba).toEqual({ nodes: [], cyclers: {} });
});

for (const c of CASES) {
  test(`${c.name}: this pack's rows sit where they were recorded, with the recorded labels`, async () => {
    expect((await now())[c.name].nodes, `${c.name} nodes`).toEqual(recorded()[c.name].nodes);
  });

  test(`${c.name}: each of this pack's cyclers steps as recorded`, async () => {
    expect((await now())[c.name].cyclers, `${c.name} cyclers`).toEqual(recorded()[c.name].cyclers);
  });
}
```

- [ ] **Step 2: Record the menus the first time.**

```bash
RP_MESEN_MENU_UPDATE=1 $CLI1 menu-recorded
```

Expected: `1..13`, thirteen `ok` lines (the first `re-record the menu cases`), `PASS: 1/1 test file(s) ok`; exit 0.
`test/cli/recorded-menu.json` exists with the five cases.

- [ ] **Step 3: Cross-check the recording against RetroPlug's matrix.**

```bash
X=/workspaces/mesen-out/.superpowers/mesen-extraction/xcheck
git -C /workspaces/mesen-out show e337fdcac:packages/retroplug/test/menu/recorded-matrix.json > $X/rp-matrix.json
```

Write `$X/menu.mjs` with the Write tool:

```js
// Holds the Mesen repo's test/cli/recorded-menu.json to this pack's rows of RetroPlug's test/menu/recorded-matrix.json
// at e337fdcac: for the gba, nes, sms, gg and hand-nes cases, every node whose id is Mesen's (with its parent), and
// each such cycler's default and steps, a step's stored paths read inside the system's first role (the mesen role).
//   node menu.mjs <rp-matrix.json> <recorded-menu.json>
import { readFileSync } from "node:fs";

const [rpPath, mesenPath] = process.argv.slice(2);
const rp = JSON.parse(readFileSync(rpPath, "utf8"));
const mesen = JSON.parse(readFileSync(mesenPath, "utf8"));
const OWN = /^sys-(nes|sms|gg|gba)-/;
const PREFIX = "systems.sys0.roles.0.config.";
const CASES = ["gba", "nes", "sms", "gg", "hand-nes"];

function placed(items, parent, out = []) {
  for (const i of items) {
    if (OWN.test(i.id)) {
      out.push({ parent, id: i.id, kind: i.kind, label: i.label, ...(i.disabled === true ? { disabled: true } : {}) });
    }
    if (i.children) placed(i.children, i.id, out);
  }
  return out;
}

// JSON with every object's keys sorted, so two records compare by content rather than by key order.
function canon(v) {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v !== null && typeof v === "object") {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

const wrong = [];
if (canon(Object.keys(mesen).sort()) !== canon([...CASES].sort())) wrong.push(`cases: ${Object.keys(mesen).join(",")}`);
for (const name of CASES) {
  const r = rp[name];
  const cyclers = {};
  for (const [id, row] of Object.entries(r.rows)) {
    if (!OWN.test(id)) continue;
    const steps = row.steps.map((step) => {
      const stored = {};
      for (const [path, value] of Object.entries(step.stored)) {
        if (!path.startsWith(PREFIX)) wrong.push(`${name} ${id}: a step wrote ${path}, outside the mesen role`);
        else stored[path.slice(PREFIX.length)] = value;
      }
      return { label: step.label, stored, staged: step.staged };
    });
    cyclers[id] = { default: row.default, steps };
  }
  const want = canon({ nodes: placed(r.tree, ""), cyclers });
  const got = canon(mesen[name]);
  if (want !== got) wrong.push(`${name}:\n  mesen     ${got}\n  RetroPlug ${want}`);
}
if (wrong.length) console.log(wrong.join("\n"));
console.log(`${CASES.length} cases: ${wrong.length} differ`);
process.exit(wrong.length ? 1 : 0);
```

Run:

```bash
node $X/menu.mjs $X/rp-matrix.json /workspaces/RetroPlug-mesen/test/cli/recorded-menu.json
```

Expected: `5 cases: 0 differ`; exit 0. A difference is reported to the user with both lines before the record is
committed (the cases boot real cores here where RetroPlug's ran on its mock, so a label or step that differs is a real
difference in what the menu shows, not noise).

- [ ] **Step 4: Run it as CI will.**

```bash
$CLI1 menu-recorded
```

Expected: `1..12`, twelve `ok` lines, `PASS: 1/1 test file(s) ok`; exit 0.

- [ ] **Step 4b: The menu model on a real NES probes no device.** The NES half of RetroPlug's
  `tools/fixtures/ts-harness-console/tests/menu-model.test.ts` case "menuModel loads the packs' ui halves, and pins the
  devices off", which part 1 deleted there (its Appendix A row 50). Write `test/cli/menu-devices.test.ts`:

```ts
// The SDK's menu model on a real NES: the CLI links the N8 package, whose rows show on a NES once a physical N8 is
// detected, and the model pins the device seams to "no client", so composing and reading a NES's instance menu shows no
// N8 row and reaches no device over the RPC channel. Moved from the NES half of RetroPlug's
// tools/fixtures/ts-harness-console/tests/menu-model.test.ts when Mesen left RetroPlug. A file of its own: it wraps the
// CLI's RPC send for the whole run.
import { test, expect, bootSession, menuModel, type MenuNode } from "retroplug-cli";
import { stageRom } from "./rig.js";

// What crosses the RPC channel from here on, by method: the device seams (the N8 link, the Launchpad scan) reach their
// hosts through it, so a menu that probed a device would show here whether or not one is attached.
const plugin = (globalThis as Record<symbol, { __rpcSend: (request: unknown) => unknown }>)[Symbol.for("plugin")];
const methods: string[] = [];
const send = plugin.__rpcSend;
plugin.__rpcSend = (request: unknown): unknown => {
  methods.push((request as { method?: string }).method ?? "");
  return send(request);
};

const s = bootSession();
const model = menuModel(s);

const ids = (items: readonly MenuNode[]): string[] =>
  items.flatMap((i) => [i.id, ...(i.children ? ids(i.children) : [])]);

test("a NES's instance menu shows no N8 row with no N8 attached, and composing it probes no device", async () => {
  const menu = await model;
  const id = s.project.systems.addSystem(stageRom(s, "test/roms/bliptoaster.nes", "devices.nes"));
  expect(id != null).toBe(true);
  try {
    const mark = methods.length;
    const rows = ids(menu.instance(id!).items);
    expect(rows.some((row) => row.startsWith("sys-nes-")), "this pack's NES rows are there").toBe(true);
    expect(rows.some((row) => /^n8/.test(row))).toBe(false);
    const g = globalThis as Record<string, unknown>;
    expect(g.__rp_n8LinkClient).toBe(null);
    expect(g.__rp_launchpadClient).toBe(null);
    const probed = methods.slice(mark).filter((m) => /^(n8|launchpad)/i.test(m));
    expect(probed, "the menu reached a device over the channel").toEqual([]);
  } finally {
    s.project.systems.removeSystem(id!);
  }
});
```

Run `$CLI1 menu-devices`. Expected: `1..1`, `ok 1 - a NES's instance menu shows no N8 row ...`, `PASS: 1/1 test file(s)
ok`; exit 0. If `Symbol.for("plugin")` has no `__rpcSend` on this CLI, the file fails at its first line: report it
(RetroPlug's own CLI tier ran the same lines), do not drop the probe check.

- [ ] **Step 5: Commit.**

```bash
cd /workspaces/RetroPlug-mesen && git add test/cli/menu-recorded.test.ts test/cli/recorded-menu.json \
  test/cli/menu-devices.test.ts
git commit -m "test: Mesen's instance-menu rows, recorded from RetroPlug's menu matrix, and a NES's menu probes no device"
```

---

### Task 8: The compile-out proof moves here

RetroPlug's `tools/build-mesen-all-consoles.sh` (inventory 1e: MOVE) and its CI leg (`build.yml`'s "Mesen compile-out
proof (consoles OFF, -O0)", inventory 6) become this repo's, on the SDK. Mesen's AGENTS already makes the script the
proof of an upstream merge.

**Files:**
- Create: `tools/build-all-consoles.sh`
- Modify: `.github/workflows/ci.yml`
- Modify: `.gitignore`

- [ ] **Step 1: Write `tools/build-all-consoles.sh`:**

```bash
#!/usr/bin/env bash
# Builds Mesen with every console it emulates switched ON (MESEN_ENABLE_SNES / -PCE / -WS), which is upstream Mesen's
# own default and the one configuration this pack (native/CMakeLists.txt) turns off, and builds the OFF side a second
# way that catches a missed guard: at -O0 with the options OFF. The per-console compile-out is two-way, and the guards
# around a compiled-out console rot unnoticed if only the OFF Release build is ever compiled. Moved from RetroPlug's
# tools/build-mesen-all-consoles.sh when Mesen left RetroPlug; it configures this repo against a pack SDK.
#
#   tools/build-all-consoles.sh <sdk dir> [build dir]          # every console ON, Release (default build-all)
#   tools/build-all-consoles.sh <sdk dir> --off [build dir]    # every console OFF, Debug (-O0), default build-all-off
#
# <sdk dir> is a RetroPlug pack SDK (tools/fetch-sdk.sh), whose cmake/ folder the configure finds the contracts in.
#
# The ON run configures a build directory of its own (the package's cache defaults are OFF, and this passes the three
# -D options through), builds the `mesen` library and the pack, and asserts each of the four consoles' symbols is in
# the pack's module. Release, because that is what ships: the proof is that the ON side's guards hold where the drop is
# real.
#
# The OFF run configures its own directory as Debug and builds the `mesen` library alone. At -O0 a switch over a
# template parameter emits every arm instead of folding the unreachable ones away, so a call into a compiled-out console
# that Release left invisible is a reference in the archive. The archive is then held self-contained: no C++ symbol a
# member references may be one another member does not define (the C library's and libstdc++'s symbols resolve at the
# link, which this run does not do). A missed guard fails here even though it links in Release.
#
# That scan has two limits, both deliberate. It reports only an undefined name containing `::` (a C++ symbol in a class
# or namespace), so a dropped console reached through a global or C-linkage function is not caught by it; and its
# `nm` / `c++filt` parsing assumes GNU binutils and ELF, which is why the job count has a `sysctl` fallback but the scan
# does not. The four console symbol counts and the configure itself are format-neutral.
#
# Both modes exit non-zero on any failure, and print what they checked. Needs CMake 3.27+, Ninja and a C++20 compiler.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
sdk="$(cd "${1:?usage: tools/build-all-consoles.sh <sdk dir> [--off] [build dir]}" && pwd)"
shift
[ -f "$sdk/retroplug-sdk.json" ] || { echo "tools/build-all-consoles.sh: $sdk is not a RetroPlug SDK" >&2; exit 2; }
cd "$here"

if command -v nproc >/dev/null 2>&1; then
	jobs="$(nproc)"
else
	jobs="$(sysctl -n hw.ncpu)" # macOS / BSD
fi

mode="on"
if [[ "${1:-}" == "--off" ]]; then
	mode="off"
	shift
fi
if [[ "${1:-}" == --* ]]; then
	echo "tools/build-all-consoles.sh: unknown flag $1 (the ON mode is the default; --off is the only flag)" >&2
	exit 1
fi
case "$mode" in
	on) dir="${1:-build-all}" ;;
	off) dir="${1:-build-all-off}" ;;
esac

fail() {
	echo "tools/build-all-consoles.sh: $*" >&2
	exit 1
}

# The four consoles' symbols, counted in <target> (a binary or an archive), printed one line: the OFF mode wants every
# count 0, the ON mode wants none of them 0, and a count 0 is the difference between the drop and its proof.
check_console_symbols() {
	local target="$1" want="$2"
	local snes gb pce ws
	snes="$(nm -C "$target" 2>/dev/null | grep -c 'SnesPpu::' || true)"
	gb="$(nm -C "$target" 2>/dev/null | grep -c 'GbPpu::' || true)"
	pce="$(nm -C "$target" 2>/dev/null | grep -c 'PceVdc::' || true)"
	ws="$(nm -C "$target" 2>/dev/null | grep -c 'WsPpu::' || true)"
	echo "SnesPpu $snes GbPpu $gb PceVdc $pce WsPpu $ws"
	local pair name count
	for pair in "SnesPpu:$snes" "GbPpu:$gb" "PceVdc:$pce" "WsPpu:$ws"; do
		name="${pair%%:*}"
		count="${pair#*:}"
		if [[ "$want" == "on" && "$count" -eq 0 ]]; then
			fail "$name is absent from $target, so the all-consoles options did not take effect"
		fi
		if [[ "$want" == "off" && "$count" -ne 0 ]]; then
			fail "$name is in $target with the consoles OFF, so a console was not compiled out"
		fi
	done
}

configure() {
	local type="$1" enable="$2"
	cmake -S "$here" -B "$dir" -G Ninja "-DCMAKE_BUILD_TYPE=$type" "-DRetroPlugSDK_DIR=$sdk/cmake" \
		"-DMESEN_ENABLE_SNES=$enable" "-DMESEN_ENABLE_PCE=$enable" "-DMESEN_ENABLE_WS=$enable"
}

if [[ "$mode" == "on" ]]; then
	configure Release ON
	cmake --build "$dir" --target mesen -j"$jobs"
	cmake --build "$dir" --target retroplug-mesen-pack -j"$jobs"
	module="$(ls "$dir"/packs/mesen/*/native/*/rp-mesen.* 2>/dev/null | head -1)"
	[[ -n "$module" ]] || fail "the pack's module was not built under $dir/packs/mesen"
	check_console_symbols "$module" on
	echo "tools/build-all-consoles.sh: $dir built Mesen and its pack with every console ON"
	exit 0
fi

configure Debug OFF
cmake --build "$dir" --target mesen -j"$jobs"

archive="$dir/deps/mesen/libmesen.a"
[[ -f "$archive" ]] || fail "$archive was not built"
check_console_symbols "$archive" off

scan="$(mktemp -d)"
trap 'rm -rf "${scan:?}"' EXIT
# An archive's references are per member: an undefined symbol of one member may be defined by any other (which is what
# pulls that member in at a real link), so the two sets are read over the whole archive and the difference is what
# nothing there defines. Weak undefined symbols are left out: they resolve to 0, which is not a dropped console.
nm "$archive" | awk 'NF == 2 && $1 == "U" { print $2 }' | sort -u > "$scan/undefined"
nm "$archive" | awk 'NF == 3 && $2 != "U" { print $3 }' | sort -u > "$scan/defined"
missing="$(comm -23 "$scan/undefined" "$scan/defined")"
# A mesen symbol is a C++ name in a class or namespace. What the archive legitimately leaves undefined is libstdc++'s
# and the C++ ABI's, their typeinfo and vtables included; anything else with a `::` is a member this archive lacks.
unresolved=""
if [[ -n "$missing" ]]; then
	unresolved="$(printf '%s\n' "$missing" | c++filt \
		| sed -E 's/^(typeinfo for|vtable for|VTT for|non-virtual thunk to|virtual thunk to) //' \
		| grep -E '::' | grep -Ev '^(std|__cxxabiv1|__gnu_cxx)::' || true)"
fi
if [[ -n "$unresolved" ]]; then
	printf '%s\n' "$unresolved" >&2
	fail "$archive references $(printf '%s\n' "$unresolved" | wc -l) C++ symbol(s) no member defines," \
		"so a call into a compiled-out console was left unguarded"
fi
echo "tools/build-all-consoles.sh: $dir built Mesen at -O0 with every console OFF," \
	"and the archive references nothing it does not define"
```

Then `chmod +x tools/build-all-consoles.sh` (git records the mode; check with `git diff --stat` after staging that it
is `100755`).

- [ ] **Step 2: Ignore its build folders.** In `.gitignore`, edit:

old:
```
build/
build-ci/
```
new:
```
build/
build-ci/
build-all/
build-all-off/
```

- [ ] **Step 3: Add the CI leg.** In `.github/workflows/ci.yml`, edit:

old:
```
        run: tools/ci.sh .retroplug-sdk build-ci

      - name: Build and test (in the MSVC environment)
```
new:
```
        run: tools/ci.sh .retroplug-sdk build-ci

      # Every console OFF at -O0, so a call into a compiled-out console that a Release link folds away is caught. Linux
      # x64 only: the scan reads GNU nm output. The ON mode is run by hand at an upstream merge (AGENTS.md).
      - name: Compile-out proof (consoles OFF, -O0)
        if: matrix.platform == 'linux-x64'
        run: tools/build-all-consoles.sh .retroplug-sdk --off build-all-off

      - name: Build and test (in the MSVC environment)
```

- [ ] **Step 4: Run both modes.** Each with `run_in_background`, one after the other:

```bash
cd /workspaces/RetroPlug-mesen && CC=gcc-13 CXX=g++-13 tools/build-all-consoles.sh .retroplug-sdk --off build-all-off \
  > /workspaces/mesen-out/.superpowers/mesen-extraction/mesen-run/compile-out-off.log 2>&1; echo "exit $?"
cd /workspaces/RetroPlug-mesen && CC=gcc-13 CXX=g++-13 tools/build-all-consoles.sh .retroplug-sdk build-all \
  > /workspaces/mesen-out/.superpowers/mesen-extraction/mesen-run/compile-out-on.log 2>&1; echo "exit $?"
```

Expected: both `exit 0`. The OFF log ends with `SnesPpu 0 GbPpu 0 PceVdc 0 WsPpu 0` and `tools/build-all-consoles.sh:
build-all-off built Mesen at -O0 with every console OFF, and the archive references nothing it does not define`; the ON
log ends with four non-zero counts and `tools/build-all-consoles.sh: build-all built Mesen and its pack with every
console ON`. `git status --short` shows neither build folder.

- [ ] **Step 5: Commit.**

```bash
cd /workspaces/RetroPlug-mesen && git add tools/build-all-consoles.sh .github/workflows/ci.yml .gitignore
git commit -m "tools: the per-console compile-out proof moves here from RetroPlug, and CI runs its OFF mode"
```

---

### Task 9: No mount, the records, and the known gaps

The docs and comments stop describing this repo as mounted in RetroPlug (design 2.6, 4.3); the retired items of design
section 2.5 become a "Known gaps" list; the tracked `tsconfig.json` and `typecheck` script stop extending RetroPlug's
in-tree configs and typecheck against the SDK instead.

**Files:**
- Modify: `README.md`, `AGENTS.md`, `CMakeLists.txt`, `native/CMakeLists.txt`, `tools/ci.sh`, `.gitignore`,
  `package.json`, `tsconfig.json`, `test/parity/group.ts`, `ts/app.ts`, the nine `native/test/*.cpp` and four
  `native/src/system/mesen/*` files listed in Step 4

- [ ] **Step 1: `README.md`.** Five edits.

(a) old:
```
edits). It is one package of [RetroPlug](https://github.com/tommitytom/RetroPlug), loaded at run time as a downloadable
pack.
```
new:
```
edits). It is a downloadable pack for [RetroPlug](https://github.com/tommitytom/RetroPlug), which loads it at run time;
it builds and tests against RetroPlug's pack SDK alone.
```

(b) old:
```
- `smsggdj_v0_45.sms`, `.gg` and `.sav` are smsggdj's, MIT: `test/roms/LICENSE-smsggdj`.

Each is byte-identical to RetroPlug's `resources/roms/` copy.
```
new:
```
- `smsggdj_v0_45.sms`, `.gg` and `.sav` are smsggdj's, MIT: `test/roms/LICENSE-smsggdj`.
```

(c) old:
```
(`nes-n8-midi`), from the SDK's CLI; the cart packages' roles are their own repos' since RetroPlug's part 6.
```
new:
```
(`nes-n8-midi`), from the SDK's CLI; the cart packages' roles are their own repos' since RetroPlug's part 6.

Some files of `test/cli` are records a test holds the run to, each written only by its test's update variable, whose
diff is read before it is committed: `recorded-consoles.json` (`RP_MESEN_CONSOLES_UPDATE=1`, `console-tables`) and
`recorded-menu.json` (`RP_MESEN_MENU_UPDATE=1`, `menu-recorded`). Each was first recorded when its tests moved here from
RetroPlug, and held equal then to the record RetroPlug kept (each record's test names where).
```

(d) old: the two bullets of "## How it builds", from `- **On its own**, against RetroPlug's pack SDK:` to
`  declarations stand in).` (the whole section body). new:
```
Against RetroPlug's pack SDK, the only way it builds (RetroPlug's tree builds no pack):

- `tools/fetch-sdk.sh .retroplug-sdk` fetches the SDK `sdk.json` pins (a RetroPlug CI run's artifact; needs `gh`,
  signed in, and Node; to use a local RetroPlug build's SDK, set `RETROPLUG_SDK_ARCHIVE=<file>`), then
  `tools/ci.sh .retroplug-sdk build` typechecks `ts/` and `examples/` against the SDK's contract declarations (`types/`,
  with the TypeScript the SDK installed), builds the pack at `build/packs/mesen/<version>/` with its `.rppack`, and runs
  `retroplug-mesen-test` and the CLI tests in `test/cli` on the SDK's `retroplug-cli`. It needs CMake 3.27+, Ninja and a
  C++20 compiler (on Windows, in the MSVC environment, with Git Bash). The local archive is a RetroPlug build's
  `build/sdk/retroplug-sdk-<platform>.tar.gz` (its `retroplug-sdk` target). On macOS, CI signs and notarizes the module
  (`tools/sign-pack.sh`) when the repo holds the six `MACOS_*` secrets; without them it builds an unsigned pack and says
  so in a notice.
- `package.json` names the `@retroplug/*` contracts the pack imports in `retroplug.requires` (`devRequires` for the
  tests); no package manager runs over them: the SDK's declarations stand in. After the fetch, `npm run typecheck`
  checks `ts/` and `examples/` against them with the SDK's TypeScript (`tsconfig.json` extends
  `.retroplug-sdk/types/tsconfig.json`), as `tools/ci.sh` does, and an editor reads the same config.
- `tools/build-all-consoles.sh <sdk dir>` is the per-console compile-out proof: every console ON (Release, the pack's
  module must hold all four), and with `--off` every console OFF at -O0 (the archive must reference nothing it does not
  define). CI's linux-x64 leg runs `--off`; an upstream merge runs both (`AGENTS.md`).
```

(e) Insert before `## Where it came from` (old: `## Where it came from`; new: the block below followed by a blank line
and `## Where it came from`):
```
## Known gaps

What RetroPlug tested of this pack until Mesen left it, with nothing here in its place yet. Each is work, not a rule:

- **The Reaper leg `n8-midi-timing`.** A NES's MIDI timing through the real VST3 in Reaper (BlipToaster on Mesen,
  with the author of its project), which RetroPlug ran until Mesen left it. This repo has no DAW harness, and the SDK
  ships no plugin binary or Reaper harness yet: RetroPlug's spec/07 entry "A DAW harness in the SDK" is that work, and
  once it lands the leg returns here (its scripts and fixtures are in RetroPlug's history at `e337fdcac`). RetroPlug's
  `reaper:mgb-midi-timing` and its LSDj legs still hold the shell's own DAW timing.
- **`nes-bench`.** The per-block cost and JS allocation of a NES core with its `rp.n8.midi-to-fifo` node under a MIDI
  workload. It means something only on a `RETROPLUG_PROFILE` host, which the SDK does not ship; RetroPlug still holds
  the node's own cost (`ScriptBench.test.cpp`).
- **The knob table.** What the shell's `systemKnobs` and `droppedKnobs` answer for every field and value of this pack's
  three node types (598 rows of RetroPlug's `test/consoles/recorded.ts` at `e337fdcac`). The SDK `sdk.json` pins
  exports neither; RetroPlug added both for this table, and the table lands here once `sdk.json` moves to that commit.
```

- [ ] **Step 2: `AGENTS.md`.** Eight edits, each old text exact.

(a) old:
```
Rules only. How the pack loads, the hosts and the test tiers are RetroPlug's docs
(https://github.com/tommitytom/RetroPlug, `spec/`); this repo is mounted there at `packages/mesen` and builds there or
on its own against RetroPlug's pack SDK (README, How it builds).
```
new:
```
Rules only. How the pack loads, the hosts and the test tiers are RetroPlug's docs
(https://github.com/tommitytom/RetroPlug, `spec/`). This repo builds and tests against RetroPlug's pack SDK alone
(README, How it builds): RetroPlug's tree names no pack, and the one tie between the two is this pack's entry in
retroplug-packs (`packs/mesen.json`).
```

(b) old:
```
- **A change lands here first, then RetroPlug bumps its pointer**: commit on a branch here, push it, and commit the new
  `packages/mesen` pointer in RetroPlug in the change that needs it. RetroPlug never bumps the pointer without checking
  what it pulls in.
```
new:
```
- **RetroPlug builds and tests no pack**: a change lands on a branch here and merges to `main` once `tools/ci.sh` is
  green against the SDK `sdk.json` pins; retroplug-packs' `packs-ci` runs `tools/ci.sh` against the SDK of a chosen
  RetroPlug commit, which is how a RetroPlug change that breaks this pack is caught.
```

(c) old:
```
- **An upstream merge re-applies the marked edits over the new snapshot, then runs both modes of RetroPlug's
  `tools/build-mesen-all-consoles.sh`** (from the RetroPlug checkout): the default ON mode builds every console, and
```
new:
```
- **An upstream merge re-applies the marked edits over the new snapshot, then runs both modes of
  `tools/build-all-consoles.sh`**: the default ON mode builds every console, and
```

(d) old:
```
- **The native half is the pack's, never a shipped binary's**: RetroPlug's shipped products do not list `mesen`, and a
  configure check refuses one that does.
```
new:
```
- **The native half is the pack's alone**: RetroPlug links Mesen into no binary and loads the pack at run time.
```

(e) old:
```
- **`test/cli` is flat and holds the helpers beside the tests** (`fixtures.ts`, `resources.ts`): `retroplug-cli test`
```
new:
```
- **`test/cli` is flat and holds the helpers beside the tests** (`fixtures.ts`, `resources.ts`, `rig.ts`,
  `console-cases.ts`): `retroplug-cli test`
```
(then re-wrap that bullet's next line so the paragraph stays under 120 columns).

(f) old:
```
  once its state is read.
```
new:
```
  once its state is read.
- **A record in `test/cli` (`recorded-*.json`) moves only through its test's update variable, and the diff is read**:
  a row that moves is a change in what the shell does with this pack, never noise (README, The CLI tests).
```

(g) old:
```
repo's linux-x64 CI leg, and RetroPlug's `mesen-downstream` job) or `RP_PARITY_UPDATE=1`, `tools/ci.sh` first refuses
```
new:
```
repo's linux-x64 CI leg, and retroplug-packs' `packs-ci`) or `RP_PARITY_UPDATE=1`, `tools/ci.sh` first refuses
```

(h) old:
```
- **A RetroPlug change that moves a golden here** is re-recorded on a branch of this repo against the SDK built from
  that RetroPlug change; the RetroPlug change points `packages/mesen` at the branch commit, so its `mesen-downstream`
  job proves the new goldens against its own SDK; and once RetroPlug's run is green, the branch bumps `sdk.json` to
  that RetroPlug commit and merges to `main`. `main` never holds a golden no green RetroPlug run has proved.
```
new:
```
- **A RetroPlug change that moves a golden here** is re-recorded on a branch of this repo against the SDK built from
  that RetroPlug change (`RETROPLUG_SDK_ARCHIVE` names a local build's archive); once that RetroPlug commit's
  `build.yml` run is green, the branch bumps `sdk.json` to it, retroplug-packs' `packs-ci` run against it is green, and
  the branch merges to `main`. `main` never holds a golden no green RetroPlug run has proved.
```

- [ ] **Step 3: Build files and tooling.**

`CMakeLists.txt`, old:
```
# The Mesen pack built on its own, against RetroPlug's pack SDK (RetroPlug's docs/downloadable-packs-part3-design.md):
# tools/fetch-sdk.sh fetches the SDK sdk.json pins, and tools/ci.sh configures this file with RetroPlugSDK_DIR set to
# its cmake/ folder. In a RetroPlug checkout, which mounts this repo at packages/mesen, RetroPlug's own configure adds
# native/ directly and never reads this file.
```
new:
```
# The Mesen pack, built against RetroPlug's pack SDK (RetroPlug's docs/downloadable-packs-part3-design.md):
# tools/fetch-sdk.sh fetches the SDK sdk.json pins, and tools/ci.sh configures this file with RetroPlugSDK_DIR set to
# its cmake/ folder.
```
and old `# its -archive), staged at build/packs/mesen/<version>/ as RetroPlug's build stages it.` new
`# its -archive), staged at build/packs/mesen/<version>/.`

`native/CMakeLists.txt`, old:
```
# by retroplug_package(mesen): RetroPlug's configure in its checkout, or this repo's root CMakeLists.txt against the
# pack SDK.
```
new:
```
# by retroplug_package(mesen), from this repo's root CMakeLists.txt against the pack SDK.
```
and old:
```
# the sender's half of the reliable link is the N8 pack's own test binary's. Run by `pnpm test:plugin`.
# Its ROMs are this repo's own copies (test/roms/), so it builds the same in RetroPlug's checkout and on its own.
```
new:
```
# the sender's half of the reliable link is the N8 pack's own test binary's. Run by tools/ci.sh.
# Its ROMs are this repo's own copies (test/roms/).
```

`tools/ci.sh`, old:
```
# The repo's CI runs it on every pack platform against the SDK sdk.json pins, and RetroPlug's CI runs it against
# the SDK each of its own runs makes (its mesen-downstream job).
```
new:
```
# The repo's CI runs it on every pack platform against the SDK sdk.json pins, and retroplug-packs' packs-ci runs it
# against the SDK of a chosen RetroPlug commit.
```
and old (two lines):
```
# The typecheck: the SDK's tsconfig extended over this repo's TypeScript, written into the build folder so nothing of
# it is tracked (the tracked tsconfig.json is RetroPlug's in-tree one) and run with the TypeScript the SDK installed.
```
new (three lines):
```
# The typecheck: the SDK's tsconfig extended over this repo's TypeScript, written into the build folder (the SDK folder
# is this script's argument; the tracked tsconfig.json is the same config over .retroplug-sdk, for an editor and
# `npm run typecheck`) and run with the TypeScript the SDK installed.
```

`.gitignore`, old `# pnpm's links, made by RetroPlug's workspace install` new
`# a package manager's links (nothing here runs one; tools/fetch-sdk.sh installs into the SDK folder)`.

`package.json`, old:
```
    "typecheck": "node ../retroplug/scripts/lib/packages.mjs && tsc -p tsconfig.json"
```
new:
```
    "typecheck": "node .retroplug-sdk/node_modules/typescript/bin/tsc -p tsconfig.json"
```

`tsconfig.json` (RetroPlug's in-tree config, which extends `../../tsconfig.base.json` and
`../retroplug/tsconfig.host-modules.json`, files only a RetroPlug checkout has): replace the whole file with the Write
tool by the same config `tools/ci.sh` writes, over the SDK folder `tools/fetch-sdk.sh .retroplug-sdk` fills (the
SDK's `types/tsconfig.json` maps `retroplug-cli` and every contract module to its declarations, for a pack repo built
on the SDK alone):

```json
{
  "extends": "./.retroplug-sdk/types/tsconfig.json",
  "include": ["ts", "examples"]
}
```

Then prove it, against the SDK Task 0 fetched:

```bash
cd /workspaces/RetroPlug-mesen && npm run typecheck; echo "exit=$?"
```

Expected: `exit=0` with no diagnostics (the same files and base `tools/ci.sh`'s typecheck passes on). The tests under
`test/` stay out of it, as in `tools/ci.sh`: they import `pack:mesen/*`, which no declaration names.

- [ ] **Step 4: Comment-only edits.** Each row is one Edit (old text to new text), the rest of the line unchanged:

| File | Old | New |
|---|---|---|
| `test/parity/group.ts` | ``and `pnpm test:native parity` runs every group`` | ``and `retroplug-cli test test/parity` runs every group`` |
| `native/CMakeLists.txt` | `(tools/build-mesen-all-consoles.sh reads libmesen.a there)` | `(tools/build-all-consoles.sh reads libmesen.a there)` |
| `native/CMakeLists.txt` | `(tools/build-mesen-all-consoles.sh, which proves that side)` | `(tools/build-all-consoles.sh, which proves that side)` |
| `ts/app.ts` | `NES, GBA and SMS nodes from packages/mesen/native.` | `NES, GBA and SMS nodes from native/.` |
| `native/src/system/mesen/MesenNesConfig.hpp` | `(packages/mesen/ts/app.ts)` | `(ts/app.ts)` |
| `native/src/system/mesen/MesenNesSystem.hpp` | `(packages/mesen/ts/app.ts)` | `(ts/app.ts)` |
| `native/src/system/mesen/MesenNode.cpp` | `(packages/mesen/ts/app.ts clampedNumber` | `(ts/app.ts clampedNumber` |
| `native/src/system/mesen/MesenNode.cpp` | `(packages/mesen/ts/enums.ts)` | `(ts/enums.ts)` |
| `native/src/system/mesen/MesenNode.cpp` | `(packages/mesen/ts/app.ts clampedInt)` | `(ts/app.ts clampedInt)` |
| `native/src/system/mesen/MesenNode.cpp` | `named in packages/mesen/package.json:` | `named in package.json:` |
| `native/src/system/mesen/MesenNode.hpp` | `named in packages/mesen/package.json:` | `named in package.json:` |
| `native/test/NesApuLatency.test.cpp` | ``Run via `pnpm test:plugin`.`` | `Run by tools/ci.sh (retroplug-mesen-test).` |
| `native/test/NesApuLatency.test.cpp` | `(path to resources/roms/bliptoaster.nes)` | `(path to test/roms/bliptoaster.nes)` |
| `native/test/NesN8FifoTiming.test.cpp` | ``Run via `pnpm test:plugin`.`` | `Run by tools/ci.sh.` |
| `native/test/GbaAudio.test.cpp` | ``Run via `pnpm test:plugin`.`` | `Run by tools/ci.sh (retroplug-mesen-test).` |
| `native/test/N8ReliableLink.test.cpp` | ``Run via `pnpm test:plugin` (retroplug-mesen-test).`` | `Run by tools/ci.sh (retroplug-mesen-test).` |
| `native/test/NesTeardown.test.cpp` | ``Run via `pnpm test:plugin`.`` | `Run by tools/ci.sh (retroplug-mesen-test).` |
| `native/test/SmsAudio.test.cpp` | ``Run via `pnpm test:plugin`.`` | `Run by tools/ci.sh (retroplug-mesen-test).` |
| `native/test/SmsAudio.test.cpp` | `(path to resources/roms/smsggdj_v0_45.sms)` | `(path to test/roms/smsggdj_v0_45.sms)` |
| `native/test/SmsAudio.test.cpp` | `(path to resources/roms/smsggdj_v0_45.gg)` | `(path to test/roms/smsggdj_v0_45.gg)` |
| `native/test/NesEverdriveFifo.test.cpp` | ``Run via `pnpm test:plugin` (retroplug-audio-test).`` | `Run by tools/ci.sh (retroplug-mesen-test).` |
| `native/test/NesStems.test.cpp` | ``Run via `pnpm test:plugin`.`` | `Run by tools/ci.sh (retroplug-mesen-test).` |
| `native/test/NesStems.test.cpp` | `(path to resources/roms/bliptoaster.nes)` | `(path to test/roms/bliptoaster.nes)` |
| `native/test/GbaFirmware.test.cpp` | ``Run via `pnpm test:plugin`.`` | `Run by tools/ci.sh (retroplug-mesen-test).` |

(`NesN8FifoTiming.test.cpp`'s line carries text before the sentence, so it gets the short form to stay under 120
columns.)

- [ ] **Step 5: The gate.**

```bash
cd /workspaces/RetroPlug-mesen
git grep -nE "packages/mesen|pnpm|mounts this repo|RetroPlug's checkout|mesen-downstream" -- . ':!deps'
git grep -nE "resources/roms|build-mesen-all|tsconfig.host-modules" -- . ':!deps'
```

Expected: no output from either. Also `git grep -nP "\x{2014}" -- README.md AGENTS.md tools test/cli` prints nothing
(no em dash), and `awk 'length > 120 { print FILENAME ":" FNR }' README.md AGENTS.md tools/*.sh test/cli/*.ts` prints
nothing.

- [ ] **Step 6: Rebuild and run the whole of `tools/ci.sh`** (native comments and `ts/app.ts` changed, so the pack is
  rebuilt; `run_in_background`):

```bash
cd /workspaces/RetroPlug-mesen && CC=gcc-13 CXX=g++-13 RP_PARITY_REQUIRE_TARGET=1 tools/ci.sh .retroplug-sdk build-ci \
  > /workspaces/mesen-out/.superpowers/mesen-extraction/mesen-run/docs.log 2>&1; echo "exit $?"
```

Expected: `exit 0`, `ci: typecheck passed`, `PASS: 49/49 test file(s) ok, 3 case(s) skipped` (Task 0's 42, and
`mesen-role`, `store-facts`, `migrate-v3`, `console-tables`, `console-streams`, `menu-recorded` and `menu-devices`),
`PASS: 12/12 test file(s) ok, 2 case(s) skipped`, `ci: passed (linux-x64)`.

- [ ] **Step 7: Commit.**

```bash
cd /workspaces/RetroPlug-mesen && git add README.md AGENTS.md CMakeLists.txt native/CMakeLists.txt tools/ci.sh \
  .gitignore package.json tsconfig.json test/parity/group.ts ts/app.ts native/src/system/mesen/MesenNesConfig.hpp \
  native/src/system/mesen/MesenNesSystem.hpp native/src/system/mesen/MesenNode.cpp \
  native/src/system/mesen/MesenNode.hpp native/test/NesApuLatency.test.cpp native/test/NesN8FifoTiming.test.cpp \
  native/test/GbaAudio.test.cpp native/test/N8ReliableLink.test.cpp native/test/NesTeardown.test.cpp \
  native/test/SmsAudio.test.cpp native/test/NesEverdriveFifo.test.cpp native/test/NesStems.test.cpp \
  native/test/GbaFirmware.test.cpp
git commit -m "docs: this repo builds against the SDK alone, RetroPlug mounts it nowhere, the retired tests are gaps"
```

---

### Task 10: The knob table (behind the RetroPlug push gate)

G1 is approved (D1): RetroPlug's part 1 exports `systemKnobs`, `droppedKnobs` and `SystemKnobs` from `retroplug-cli`
in its first commit (part 1's Task 0b). This task needs that commit pushed with a green `build.yml` run, which is the
user's to do, so it runs after Tasks 1 to 9 have landed. If the user merges this branch before the gate clears, do this
task later on a new branch `feature/console-knobs` from `main`; until then the "Known gaps" entry Task 9 wrote stays.

**Files:**
- Modify: `sdk.json`
- Create: `test/cli/console-knobs.test.ts`, `test/cli/recorded-knobs.json` (recorded)
- Modify: `README.md` (drop the knob-table gap, name the record)
- Scratch: `/workspaces/mesen-out/.superpowers/mesen-extraction/xcheck/knobs.mjs`

- [ ] **Step 0: STOP: the gate.** Read `/workspaces/mesen-out/.superpowers/mesen-extraction/sdk-knobs-commit.txt`
  (part 1's Task 0b writes `<40-hex hash> <build.yml run id>` there once the user reports the push). If the file is
  missing, stop and ask the user whether RetroPlug's knob-export commit is pushed and its `build.yml` run green, and
  wait for the hash; never push RetroPlug yourself. With the hash and run id in hand, confirm:

```bash
gh run view <run id> -R tommitytom/RetroPlug --json conclusion,headSha --jq '"\(.conclusion) \(.headSha)"'
```

  Expected: `success <the 40-hex hash>`. Anything else: stop and report.

- [ ] **Step 1: Pin the SDK that exports G1.** Edit `sdk.json`'s `commit` to that hash (40 hex characters). Then:

```bash
cd /workspaces/RetroPlug-mesen && tools/fetch-sdk.sh .retroplug-sdk
grep -rl --include='*.d.ts' "declare function systemKnobs" .retroplug-sdk
```

Expected: the fetch's last line names the new commit, and `grep` lists at least one declaration file. Run the
whole `tools/ci.sh` (as Task 9 Step 6, log `knobs-pin.log`): it must pass with the parity goldens unmoved. If a parity
case fails at the new pin, stop: the RetroPlug change moved audio, which AGENTS.md's golden rule handles, not this task.
Commit the pin alone:

```bash
git add sdk.json && git commit -m "Pin the SDK that exports the shell's knob answers"
```

- [ ] **Step 2: Write `test/cli/console-knobs.test.ts`:**

```ts
// The shell's knob answers for this pack's node types, held to ./recorded-knobs.json: each field a node type owns and
// three it does not (console-cases.ts), probed with every value of the battery there, and what the shell's systemKnobs
// carries for it (the node's live setting, its construct-time field and its param, each "-" where it carries none) and
// whether droppedKnobs reports it as a value the node would refuse. The Mesen rows of RetroPlug's
// test/consoles/recorded.ts (RECORDED_KNOBS at RetroPlug e337fdcac), in its spelling and order; the first recording was
// held equal to them. Moved from RetroPlug's test/consoles/registry.test.ts when Mesen left RetroPlug.
//
// A re-record is one run with the variable set, from the repo's root:
// `RP_MESEN_KNOBS_UPDATE=1 retroplug-cli --pack <the pack> test test/cli console-knobs`; read the diff.
import { test, expect, bootSession, droppedKnobs, systemKnobs } from "retroplug-cli";
import { FOREIGN_FIELDS, KNOB_TYPES, KNOB_VALUES, OWN_FIELDS } from "./console-cases.js";
import { envVar, readRepoJson, writeRepoText } from "./rig.js";

const RECORD = "test/cli/recorded-knobs.json";
// The session loads this pack, whose descriptors the shell's answers read.
const s = bootSession();

type Row = [
  type: string,
  field: string,
  value: string,
  settings: string,
  construct: string,
  params: string,
  dropped: boolean,
];

const ABSENT = "-";
const spell = (v: unknown): string => (v === undefined ? "undefined" : JSON.stringify(v));

function rows(): Row[] {
  const out: Row[] = [];
  for (const type of KNOB_TYPES) {
    for (const field of [...OWN_FIELDS[type], ...FOREIGN_FIELDS[type]]) {
      for (const value of KNOB_VALUES) {
        const config = { [field]: value };
        const knobs = systemKnobs({ type, coreConfig: config });
        const has = (o: Record<string, unknown>): boolean => Object.prototype.hasOwnProperty.call(o, field);
        out.push([
          type,
          field,
          spell(value),
          has(knobs.settings) ? spell(knobs.settings[field]) : ABSENT,
          has(knobs.construct) ? spell(knobs.construct[field]) : ABSENT,
          has(knobs.params) ? spell(knobs.params[field]) : ABSENT,
          droppedKnobs(type, config).length > 0,
        ]);
      }
    }
  }
  return out;
}

let current: Row[] | undefined;
const now = (): Row[] => (current ??= rows());
const recorded = (): Row[] => readRepoJson(s, RECORD);

if (envVar("RP_MESEN_KNOBS_UPDATE") === "1") {
  test("re-record the knob table", () => {
    writeRepoText(s, RECORD, `[\n${now().map((row) => ` ${JSON.stringify(row)}`).join(",\n")}\n]\n`);
  });
}

test("the record holds exactly the probed fields and values", () => {
  expect(recorded().map((r) => `${r[0]} ${r[1]} ${r[2]}`)).toEqual(now().map((r) => `${r[0]} ${r[1]} ${r[2]}`));
});

test("every probed knob is answered as recorded", () => {
  const want = recorded();
  const wrong = now().flatMap((row, i) =>
    JSON.stringify(row) === JSON.stringify(want[i]) ? [] : [`${row.slice(0, 3).join(" ")}: ${JSON.stringify(row)}`],
  );
  if (wrong.length) console.log(`# knobs differ:\n#   ${wrong.slice(0, 40).join("\n#   ")}`);
  expect(wrong).toEqual([]);
});
```

- [ ] **Step 3: Record, then cross-check.**

```bash
RP_MESEN_KNOBS_UPDATE=1 $CLI1 console-knobs
```

Expected: `1..3`, three `ok`, `PASS: 1/1 test file(s) ok`. Write `$X/knobs.mjs` (X as in Task 5):

```js
// Holds the Mesen repo's test/cli/recorded-knobs.json to the rp.mesen.* rows of RetroPlug's RECORDED_KNOBS at
// e337fdcac, row by row, keyed by type, field and value.
//   node knobs.mjs <rp-recorded.mts> <recorded-knobs.json>
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const [rpPath, mesenPath] = process.argv.slice(2);
const rp = await import(pathToFileURL(rpPath).href);
const mesen = JSON.parse(readFileSync(mesenPath, "utf8"));
const key = (r) => `${r[0]} ${r[1]} ${r[2]}`;
const mesenRows = rp.RECORDED_KNOBS.filter((r) => r[0].startsWith("rp.mesen."));
const want = new Map(mesenRows.map((r) => [key(r), JSON.stringify(r)]));
const got = new Map(mesen.map((r) => [key(r), JSON.stringify(r)]));
const wrong = [];
for (const [k, v] of want) if (got.get(k) !== v) wrong.push(`${k}: mesen ${got.get(k) ?? "(missing)"}, RetroPlug ${v}`);
for (const k of got.keys()) if (!want.has(k)) wrong.push(`${k}: not a RetroPlug row`);
if (wrong.length) console.log(wrong.join("\n"));
console.log(`${got.size} knob rows: ${wrong.length} differ`);
process.exit(wrong.length ? 1 : 0);
```

```bash
node $X/knobs.mjs $X/rp-recorded.mts /workspaces/RetroPlug-mesen/test/cli/recorded-knobs.json
```

Expected: `598 knob rows: 0 differ`; exit 0. A difference is reported to the user, not committed.

- [ ] **Step 4: Run it as CI will.** `$CLI1 console-knobs`: `1..2`, two `ok`, `PASS: 1/1 test file(s) ok`.

- [ ] **Step 5: README.** Delete the "**The knob table.**" bullet (three lines) from "## Known gaps", and in the records
  paragraph of "The CLI tests" edit old `` and
`recorded-menu.json` (`RP_MESEN_MENU_UPDATE=1`, `menu-recorded`). `` to `` `recorded-menu.json`
(`RP_MESEN_MENU_UPDATE=1`, `menu-recorded`) and `recorded-knobs.json` (`RP_MESEN_KNOBS_UPDATE=1`, `console-knobs`). ``,
re-wrapping the paragraph under 120 columns.

- [ ] **Step 6: Commit.**

```bash
cd /workspaces/RetroPlug-mesen && git add test/cli/console-knobs.test.ts test/cli/recorded-knobs.json README.md
git commit -m "test: the shell's knob answers for Mesen's node types, recorded from RetroPlug's table"
```

---

### Task 11: The branch green, the goldens unmoved

**Files:** none changed.

- [ ] **Step 1: The whole of `tools/ci.sh`** (`run_in_background`):

```bash
cd /workspaces/RetroPlug-mesen && CC=gcc-13 CXX=g++-13 RP_PARITY_REQUIRE_TARGET=1 tools/ci.sh .retroplug-sdk build-ci \
  > /workspaces/mesen-out/.superpowers/mesen-extraction/mesen-run/final.log 2>&1; echo "exit $?"
```

Expected: `exit 0`; the Catch2 counts equal Task 0's; `PASS: 50/50 test file(s) ok, 3 case(s) skipped` (49/49 if
Task 10 is still waiting on its gate); `PASS: 12/12 test file(s) ok, 2 case(s) skipped`; `ci: passed (linux-x64)`.

- [ ] **Step 2: The compile-out proof's OFF mode once more** (CI's form, `run_in_background`):
  `tools/build-all-consoles.sh .retroplug-sdk --off build-all-off`, exit 0 with the OFF success line.

- [ ] **Step 3: The goldens are unmoved and the tree is clean.**

```bash
cd /workspaces/RetroPlug-mesen && git status --short && git diff --stat main -- test/parity
git log --oneline main..HEAD
```

Expected: `git status` prints nothing; the `test/parity` diff against `main` touches only the one comment line of
`test/parity/group.ts` and nothing under `test/parity/baseline/`; the log lists this plan's commits (11: Tasks 1 to 9,
then Task 10's two; 9 if Task 10 is still waiting on its gate).

- [ ] **Step 4: STOP: hand off; the push and the merge are the user's.** Report to the user: the branch
  `feature/retroplug-tests` in `/workspaces/RetroPlug-mesen`, its commits, the counts from Step 1, both cross-check
  outputs (and the knob one, if run), and the "Coverage map" and "Appendix A, row by row" sections below for the
  design's independent coverage review. Ask whether to push the branch. Do nothing further until they answer: it is
  pushed, merged to `main` or opened as a PR only on their word (a push is also what runs the new CI leg for the first
  time). Tell them that once `main` carries Task 10, retroplug-packs' `packs-ci` must build Mesen against a RetroPlug
  commit at or after the one `sdk.json` pins (an older SDK lacks the knob exports `console-knobs` imports).

---

## SDK gaps

**G1 (approved, D1; RetroPlug's part 1 Task 0b makes the export below, with a run-time leg in its `test:cli-ts`;
Task 10 waits only on its push): the shell's knob answers are not public.** The 598 knob rows of RetroPlug's
`test/consoles/recorded.ts` record what `systemKnobs` (`packages/retroplug/src/graph/buildGraph.ts:275`) and
`droppedKnobs` (`:294`) answer for each Mesen node type, field and value: which value rides the node as a live setting,
which as a construct-time field (with its fallback), which as a param, and which the node would refuse. Nothing in the
SDK shows that split: a session sees a knob only by its effect on a running core, a mock project's published document
is not declared (and could not tell a setting from a construct field), and the store's load warning also names keys no
build reads, so it is not `droppedKnobs`. Smallest public addition, in RetroPlug:

- `packages/retroplug/cli/sdk.ts`: `export { systemKnobs, droppedKnobs } from "../src/graph/buildGraph";` and
  `export type { SystemKnobs } from "../src/graph/buildGraph";`
- `packages/retroplug/cli/sdk-types.d.ts`:

```ts
/** A system node's knobs as the shell builds its document: its live settings, its construct-time fields (each in full,
 *  the node's default where the config holds none it takes) and its params. */
export interface SystemKnobs {
  settings: Record<string, unknown>;
  construct: Record<string, unknown>;
  params: Record<string, number>;
}
/** The knobs the shell hands a node of `type` for a core config, read from the console descriptors this session holds,
 *  a loaded pack's included. */
export declare function systemKnobs(system: {
  type: string;
  coreConfig?: Readonly<Record<string, unknown>>;
  gainDb?: number;
}): SystemKnobs;
/** The fields of `config` the shell does not carry as written for `type`, with their values. */
export declare function droppedKnobs(type: string, config: Readonly<Record<string, unknown>>): [string, unknown][];
```

- one line each in `packages/retroplug/cli/sdkSurfaceCheck.ts`, as that file asks of every addition.

It is additive (no `RP_API_LEVEL` bump), and the two functions are already the one place the shell decides a knob's
fate. Until Task 10 lands, the "Known gaps" entry stands for it, the shell's mechanism stays held in RetroPlug on its
fixture console, and Mesen's end-to-end knob behaviour stays held by `app-mesen-settings`, `construct-edit`,
`expansion-volume`, `nes-region-apply` and Task 5's descriptor invariants.

**Checked and not gaps** (each worked around with declared surface):

- *A platform or battery for a ROM no core boots* (most classify and battery cases: Mesen's LoadRom refuses them, so a
  real session's `addSystem` answers null): read through `mockProjects`, from the project file `save` writes
  (`readFile`) and from `unsavedChanges()` after `setSram`. The mock's `systems()` entries do carry `platform` at run
  time, but undeclared, so the tests do not read it.
- *A stream's port names*: the descriptor's own `streams(mode)` (`pack:mesen/consoles`), with the counts through
  `renderAudioPerChannel`; how the shell wires streams to output buses is RetroPlug's mechanism.
- *`pack:mesen/enums`* is not a served half (the CLI serves `app`, `ui`, `consoles`, `protocol`): the frozen-enum check
  reads `MESEN_ROLE.schema` instead, which is the stronger check.
- *The tiered reads* (0x134, then 0x8200) of RetroPlug's classify test are the shell's mechanism, retargeted there.

## Coverage map (the Mesen half, for the design's coverage review)

| RetroPlug at `e337fdcac` | Here |
|---|---|
| `test/consoles/registry.test.ts` + `recorded.ts` + `cases.ts`: classify rows answering nes/gba/sms/gg (and the Mesen-image rows answering unknown) | `console-tables`: "each ROM file classifies as recorded" (74 rows, `rp` 3-9, 25-63, 66-69, 71-88, 90-92, 94-96) |
| same: `RECORDED_BATTERY` rows 0-4, 26-30 | `console-tables`: "each cart's battery is as recorded" |
| same: `RECORDED_STREAMS` rp.mesen.* (12) | `console-tables` streams (ports) + `console-streams` (counts) |
| same: `RECORDED_KNOBS` rp.mesen.* (598) | `console-knobs` (Task 10; README "Known gaps" until its gate clears) |
| same: "the fields cases.ts probes are the ones the descriptors hold" (Mesen types) | `console-tables`: "the knob cases probe exactly the fields ..." |
| same: "each split's tap mode is the export mode its config patch names" (the NES's splits) | `console-tables`: "each split arms the export mode ..." |
| same: `platformEntry("gg")?.nodeSettings` is `{ gameGear: true }` | `store-facts`: the Game Gear cases (the machine by its picture) |
| `test/paths/rom-format.test.ts`: nes, gba, sega (offsets, copier, nibble, unfilled, headerless, truncation, precedence) | `console-tables` classify rows `rp` 60-63, 69, 71-96 |
| `test/systems/battery.test.ts`: NES/GBA/SMS/GG rule cases; "SystemView.battery is derived ..." NES half | `console-tables` battery (the store derives it) |
| `test/system-settings/registry.test.ts`: `systemRoleFor("mesen")` defaults; "mesen schema: fills defaults + defaults an unknown region"; "expansion volume is a whole percent"; `defaultRoles` NES gets the mesen role | `mesen-role` (six cases, with the `fifoDepth` clamp of `test/systems/store-resources.test.ts`) |
| same: "every field a system role's schema fills reaches some system node" (the mesen half) | `console-tables`: "every field the mesen role fills reaches one of this pack's nodes ..." |
| `test/systems/store-graph.test.ts`: "an adopt never reports ... (a Game Gear's gameGear)"; "a hand-edited sdRoot that is not a string loads ..." | `store-facts` (two cases) plus the region-nibble case |
| `test/menu/recorded-cases.ts` + `recorded-matrix.json`: `gba`, `nes`, `sms`, `gg`, `hand-nes` (Mesen's rows, their cyclers) | `menu-recorded` + `recorded-menu.json` |
| `test/menu/leaves.test.ts:71-103`: the NES knob rows' labels and the SD Card row on a NES | `menu-recorded` (`nes` nodes); the SD Card's behaviour was already `ui.test.ts` |
| `test/project/migrate-v3-frozen.test.ts`: "every frozen mesen.* value is still one the package accepts" | `migrate-v3` (literal copy, schema check, v2 load) |
| `tools/fixtures/ts-harness-console/tests/console.test.ts` (+ CLI leg 9): NES boots on Mesen with `nes-n8-midi`; SMS on Mesen | `app-cores`: the roles case |
| `tools/build-mesen-all-consoles.sh`, `build.yml` "Mesen compile-out proof" | `tools/build-all-consoles.sh`, `ci.yml` "Compile-out proof" |
| `tools/fixtures/ts-harness-console/tests/menu-model.test.ts`: the NES half (no `n8` row, no device probed) | `menu-devices` (Task 7) |
| `test-native/nes-bench.test.ts`; Reaper `n8-midi-timing` with `author-nes-rplg.ts` | README "Known gaps" (retired, design 2.5; `n8-midi-timing` returns once RetroPlug's spec/07 "A DAW harness in the SDK" lands) |
| Reaper `sms-sync`, `gg-sync` with `author-sms-rplg.ts` | Not this repo's: smsggdj's legs, carried by RetroPlug's spec/07 "A DAW harness in the SDK" |
| Reaper `params-vrc7`, `win-params` | Not moved: they stay in RetroPlug, retargeted onto mGB (part 1 Task 18) |

## Appendix A, row by row (part 1's hand-off list)

Every row of part 1's "Appendix A: Handed to the Mesen plan" (51 rows), with its home here or why it is retired. A
retirement names where RetroPlug keeps the shell's mechanism the row exercised: the Mesen fact moves here, the
mechanism stays there on the Game Boy, the fixture console or the stub `nes` console.

| A | Home here | Or retired, because |
|---|---|---|
| 1 | `console-tables` "each ROM file classifies as recorded" | |
| 2 | `console-tables` "each cart's battery is as recorded" | |
| 3 | `console-knobs` (Task 10) | |
| 4 | `console-tables` streams; `console-streams` counts | |
| 5 | `console-tables` "the knob cases probe exactly the fields ..." | |
| 6 | the Game Gear's `nodeSettings`: `store-facts` (the machine a Game Gear header boots) | the platform order is the registry's mechanism, held in RetroPlug on the Game Boy and the fixture (part 1 Task 8) |
| 7 | the SMS and headerless `.gg` answers: `console-tables` classify rows | the tier reads (`[0x134, 0x8200]`) are the shell's two-tier reader, held in RetroPlug (part 1 Task 8) |
| 8 | `console-tables` classify rows (`rp` 60-63, 69) | |
| 9 | `console-tables` classify rows (`rp` 71-96) | |
| 10 | `console-tables` classify rows (the precedence rows) | |
| 11 | this pack's extensions: the existing `rom-rules.test.ts` ("pack.json's romRules ... carry the platforms' own extensions") and the classify rows by extension | `siblingRomCandidates`' listing is the shell's, held in RetroPlug on the Game Boy and the fixture (part 1 Task 8) |
| 12 | `mesen-role` "the mesen role is a system role ... fills every default" | |
| 13 | `mesen-role` "an unknown region falls back to auto ..." | |
| 14 | `mesen-role` "expansion volume is a whole percent ..." | |
| 15 | `app-cores` roles case (Task 1): NES `mesen, nes-n8-midi`; GBA and SMS `mesen` alone | |
| 16 | `console-tables` "every field the mesen role fills reaches a node here ..." | |
| 17 | `mesen-role` "a NES system carries the mesen role first, at the schema's defaults" | |
| 18 | the construct-time fields and their defaults: `console-tables` (role fields reach a node, construct fields fall back) and `console-knobs`' construct column; the boot reading them: the existing `construct-edit` | the adopt carrying a stored config to the boot settings is the store's, held in RetroPlug on the fixture (part 1 Task 5) |
| 19 | the NES's defaults: `mesen-role`; a region edit reaching the core: the existing `nes-region-apply` and `app-mesen-settings` | the published document's shape is the store's, held in RetroPlug on the fixture (part 1 Task 5) |
| 20 | the full default object: `mesen-role`; a saved and loaded NES role: `migrate-v3`'s project loads | serialize, parse and adopt are the shell's, held in RetroPlug on the fixture (part 1 Task 5) |
| 21 | `console-tables` battery rows | |
| 22 | NES, SMS and GBA platform and core: `app-cores` roles case; the node types: `console-cases.ts`' `KNOB_TYPES` held by `console-tables` | |
| 23 | the schema's clamp: `mesen-role` "a FIFO depth beyond the node's range ..."; the node's default for a refused depth: `console-knobs` | the adopt-then-rebuild of a repaired stored value: `construct-edit` "a stored fifoDepth the schema repairs ..." (added in review, through `rxCapacity`), and in RetroPlug on a test-local console in `test/systems` (added in review: the fixture console cannot express it) |
| 24 | the existing `construct-edit` ("a NES FIFO profile edit reaches the core with no Reset ...") | |
| 25 | `store-facts` "an adopted Game Gear's stored gameGear is not reported ..." | |
| 26 | `store-facts` "a hand-edited sdRoot that is not a string loads ..." | |
| 27 | which values a NES node refuses: `console-knobs`' dropped column (fractions, labels, strings); a load noting what it dropped: `store-facts`' sdRoot case | the repair log's wording and its other fields are the store's, held in RetroPlug on the fixture (part 1 Task 7) |
| 28 | `channelExportMode: "mix"` as the default: `mesen-role` | a replace taking its predecessor's slot is the store's, held in RetroPlug on the fixture (part 1 Task 7) |
| 29 | `menu-recorded` (`nes` labels) | |
| 30 | the existing `ui.test.ts` "the SD card rows pick a folder for the NES's emulated card, and put the scratch card back" | the rebuild a pick takes is the shell's, held in RetroPlug on the fixture's SD Card row (part 1 Tasks 2 and 10) |
| 31 | the existing `ui.test.ts` "only the NES descriptor declares splits.pins ..."; the GG from region nibble 6: `console-tables` | the Audio Routing rows' gating is the shell's, held in RetroPlug on the fixture (part 1 Task 10) |
| 32 | the NES's `splits.pins`: `ui.test.ts`; its battery bit: `console-tables` | Link Group hidden without a link cable and the Save SRAM rows are the shell's, held in RetroPlug on the Game Boy and the fixture (part 1 Task 10) |
| 33 | `menu-recorded` (`gba`, `nes`, `sms`, `gg`) | |
| 34 | `menu-recorded` (`hand-nes`) | |
| 35 | the `sys-nes-*` rows: `menu-recorded` (`nes`); this pack's extensions: `rom-rules.test.ts` | the N8 cases and the Load ROM dialog's filter are RetroPlug's, recorded there on the stub `nes` console (part 1 Task 11) |
| 36 | the NES's splits and stream ports: `console-tables`; their counts per export mode: `console-streams` | the lanes, buses and tap wiring are buildGraph's, held in RetroPlug on the fixture (part 1 Task 13) |
| 37 | `console-knobs`; `exportModeOf`'s mode 3: `console-tables` "each split arms the export mode ..." | |
| 38 | `expansionVolume` as the NES node's param: `console-knobs`' params column; the Drive Real Cart field: `ui.test.ts` | the cart taking its system's param, and the opt-out applying per platform, are buildGraph's, held in RetroPlug on the fixture cart and the stub (part 1 Task 13) |
| 39 | `console-tables` "each split arms the export mode its config patch names" | |
| 40 | this pack's inputs to them (streams, splits, knobs): `console-tables`, `console-streams`, `console-knobs`; real NES documents planned on Mesen: the existing parity groups and `app-play-*` | the 420 golden documents are buildGraph's output over descriptors, held in RetroPlug on the fixture (part 1 Task 14); the whole-set plan on Mesen is a work entry part 4 carries to this repo |
| 41 | the knob values: `console-knobs`; the NES N8 role's attach: `app-cores` | the golden role documents are buildGraph's, held in RetroPlug on the fixture and the stub (part 1 Task 15) |
| 42 | which fields are live and which construct-time: `console-knobs` (settings and construct columns); the live edit's effect: `app-mesen-settings`, `construct-edit` | |
| 43 | which consoles declare which splits: `console-tables` and `ui.test.ts` | the refusal texts are the render seam's, held in RetroPlug on the fixture (part 1 Task 9) |
| 44 | `ui.test.ts` (only the NES declares pins) and `console-tables` | |
| 45 | `migrate-v3` | |
| 46 | a NES project naming `core: "mesen"` loading on this pack: `migrate-v3`'s v2 loads | the v1 backfill picks the loaded pack claiming the platform, the shell's mechanism, held in RetroPlug on the stub (part 1 Task 16) |
| 47 | | the provenance record is the shell's, held in RetroPlug on a fixture package named by its pack.json (part 1 Task 16); this pack's id and name are its `pack.json`'s |
| 48 | | zod coming from the host is `build-pack-halves`' rule, held in RetroPlug on a test-local package (part 1 Task 17); this pack's built halves load and run in every CLI test here |
| 49 | `app-cores` roles case | |
| 50 | `menu-devices` (Task 7) | |
| 51 | the emulated card's pick: `ui.test.ts` | the Files view is the shell's UI, held in RetroPlug on the fixture console's card (part 1 Task 19); the SDK has no UI tier |

## Self-review against the design and the inventory

- Design 3.1, every bullet: the ~620 rows (classify, battery and streams in Task 5/6; knobs in Task 10 behind G1); the
  mesen schema (Task 2); the store facts (Task 3); the five instance menus (Task 7); the frozen-v3 cross-check with a
  literal copy (Task 4); the `nes-n8-midi` attach (Task 1). Every moved test imports only `retroplug-cli` and
  `pack:mesen/*`.
- Design 4.3: the branch is green against the pinned SDK (Task 11), README and AGENTS lose the mount (Task 9), the
  retired items of 2.5 are a work list (Task 9), merge only on the user's word (Task 11), no release.
- Inventory: every SPLIT row's MOVE half and the DROP of `console.test.ts` map to a task (Coverage map); the 1e MOVE of
  `tools/build-mesen-all-consoles.sh` and its CI step is Task 8; `tools/mesen-history-filter.sh` is deleted by RetroPlug
  (design 2.2), not moved; `smsSyncSong.ts` is already here twice.
- No new ROM, no new `--allow-skip`, no parity baseline touched, no Python, no em dash.
