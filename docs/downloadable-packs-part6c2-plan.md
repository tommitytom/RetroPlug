# Downloadable packs part 6c-2: smsggdj moves to its own public repo. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** smsggdj's RetroPlug pack lives in the public repo `tommitytom/RetroPlug-smsggdj`, the pack at its root,
built and tested there on all four pack platforms against the RetroPlug SDK `sdk.json` pins and the Mesen release
`mesen.json` pins, released as `v0.1.0` (one `.rppack`), and listed in the pack index. RetroPlug deletes
`packages/smsggdj`; its `smsggdj-downstream` job runs the cart's own CI against each run's SDK and the Mesen pack
`mesen-downstream` builds, at the commit `.github/downstream/smsggdj.json` pins; the live workflow resolves an smsggdj
ROM to the cart and the set `mesen` + `smsggdj`, installs it with `pack install smsggdj --yes`, and runs one of the
cart's tests on the installed pair. The Reaper `sms-sync` and `gg-sync` legs stay, on a pack `tools/smsggdj-pack.sh`
builds from the cart repo, and `resources/roms` gains `LICENSE-smsggdj`.

**Architecture:**
- **The cart repo is approach C's shape at the root, with Mesen's release and test rules.** `CMakeLists.txt` calls
  `retroplug_pack(smsggdj TS_HALVES)` against the SDK; `tools/ci.sh` typechecks `ts/` and the tests, builds the pack,
  runs `test/cli` and (deterministic, exact on target) `test/parity` on the SDK's CLI with the pinned Mesen and the
  built pack, and archives it. `.github/workflows/ci.yml` runs it on four platforms; a `v*` tag releases the linux-x64
  leg's archive, which the index lists under all four (the pack is TypeScript only).
- **Two pins in the cart, one in RetroPlug.** `sdk.json` (a RetroPlug commit with a green `build.yml` run) and
  `mesen.json` (a Mesen release and its four SHA-256s, fetched by `tools/fetch-mesen.sh` with no token) in the cart;
  `.github/downstream/smsggdj.json` (`{ repo, commit }`) in RetroPlug, read by `smsggdj-downstream` and by
  `tools/smsggdj-pack.sh`.
- **RetroPlug proves the cart against itself.** `mesen-downstream` uploads the Mesen pack it built from this run's
  `packages/mesen`; `smsggdj-downstream` (needs `linux` and `mesen-downstream`) checks the cart out at its pin and runs
  its `tools/ci.sh` with `RETROPLUG_SDK_ARCHIVE` (this run's SDK), `RETROPLUG_MESEN_PACK` (that Mesen) and the
  exactness gate on. A RetroPlug or Mesen change that breaks the cart, or moves its audio, fails there.
- **Move, prove, then delete.** The cart repo is built, published, released and indexed first; RetroPlug's deletion,
  jobs and live step land in one push after that, so no state of RetroPlug's branch leaves smsggdj untested.

**Tech Stack:** Bash, CMake 3.27+, Ninja, Node 22 (the SDK's tools), TypeScript (the cart's tests), GitHub Actions,
`gh`, the pack index's tools (`/workspaces/retroplug-packs`, Node 20+). No Python anywhere.

---

## Where this sits

[The part 6 design](downloadable-packs-part6-design.md) section 7, "Decided after the 6c survey"; this is 6c-2. 6c-1 is
built and pushed (`feature/modularize` at `0908dd337`, its `build.yml` run 48590260863 green on all five jobs).
[The 6c-1 plan](downloadable-packs-part6c1-plan.md)'s "Not in 6c-1 (6c-2's)" is this plan's scope, with the two items
`.superpowers/part6/c1-controller-notes.md` adds: the cart repo's `ci.sh` typechecks `test/cli` (and `test/parity`)
against the SDK, and `sdk.json` pins `0908dd337` or later. The survey is `.superpowers/part6/survey-6c.md` (sections 3
to 7). The private cart's move (6b-2) is the closest precedent in shape; its plan lives in that cart's own repo, and
nothing of it is quoted here. Every RetroPlug file:line here was read at `0908dd337` on 2026-12-11.

**Verified by running (2026-12-11, scratch under `.superpowers/part6/c2-*`), not only by reading:**
- **The whole cart-repo CI, end to end, in a scratch copy of the planned layout** (`.superpowers/part6/c2-repo`:
  `git archive 0908dd337 packages/smsggdj`, the three ROMs and `LICENSE-smsggdj` from `packages/mesen/test/roms`, and
  the files Tasks 1 and 2 write): `tools/fetch-sdk.sh .retroplug-sdk` with `RETROPLUG_SDK_ARCHIVE` set to
  `build/sdk/retroplug-sdk-linux-x64.tar.gz` (built at `0908dd337`), then `RP_PARITY_REQUIRE_TARGET=1
  RP_RENDER_GOLDEN_REQUIRE_TARGET=1 tools/ci.sh .retroplug-sdk build-ci` exit 0 in 14 s: both typechecks,
  `fetch-mesen.sh` downloading `mesen-0.2.0-linux-x64.rppack` (SHA-256 `95b01b4a...c926`, the index's), `pack list`
  showing both loaded, `PASS: 21/21 test file(s) ok`, `PASS: 2/2 test file(s) ok`, the archive
  (`.superpowers/part6/c2-ci.log`). With `RETROPLUG_MESEN_PACK` set to the 6c-1 gate's own Mesen build
  (`gatec1-mesen-build/packs/mesen/0.2.0`), the same (`c2-ci-override.log`). Its refusals fire, each on a copy: a
  missing `test/roms/smsggdj_v0_45.gg`, a type error in `test/parity/rig.ts`, a `mesen.json` hash one digit off.
- **The tests' typecheck against the SDK** fails at first with exactly ten errors, all fixed by Task 2's annotations:
  nine where a value from `app()` (typed `any`) feeds a callback or `Array.from` (`sav.test.ts:47`;
  `working-song-fuzz.test.ts:137` (two), `:164` (two), `:173`, `:203` (which also causes `:210`), `:206`), and
  `import.meta.url` at `test/parity/sync-sms.test.ts:52`, which the SDK's `lib` does not declare (a declaration file
  in `types/` gives it). `ts/` typechecks under the SDK's own config unchanged.
- **The tests run with `--roms test/roms`** (repo-relative, as Mesen's tests name their ROMs), which also keeps a Git
  bash path off the Windows CLI.
- **The pack must enable C and C++** (`project(... LANGUAGES C CXX)`): with `LANGUAGES NONE` the SDK's config fails in
  `packages/testing/native/CMakeLists.txt`. So the Windows leg runs `tools/ci.sh` in the MSVC environment, as Mesen's
  does.
- **RetroPlug's helper** (`tools/smsggdj-pack.sh`, rehearsed as `.superpowers/part6/c2-helper.sh` against the scratch
  repo) builds a pack equal to the in-tree `build/packs/smsggdj/0.1.0` but for esbuild's source-path comments
  (`diff -r -I '^  // \.\./'`), and refuses a folder that is not a checkout (exit 2). Its pinned-commit fetch is
  verified in Task 7, once the repo exists.
- **The Reaper author with an out-of-tree pack**: `tools/author-sms-rplg.js` with the pack folder taken from
  `RP_CART_PACKS` (rehearsed as `.superpowers/part6/c2-author.js`) authors both fixtures (`sms: wrote ... (poked 52
  bytes)`, the same for `gg`) and names the missing folder when the variable points nowhere.
- **The coverage check** (`.superpowers/part6/c2-coverage.mjs`, Task 13's, written and tried): on the rehearsal logs
  against the 6c-1 gate's own run of both folders it prints `23 files, 159 cases, as RetroPlug ran them`; a log with
  one case fewer in three files fails it, naming each.
- **The index**: `origin/main` of `tommitytom/retroplug-packs` is `641547b` (Mesen 0.2.0 merged, PR #6); `packs/` holds
  `mesen.json` alone. `node tools/fields.mjs` on the scratch archive prints `requires` (`platforms: ["sms", "gg"],
  packs: []`) and the `romRules`; a version's `provides` holds platforms only, so smsggdj's entry has none.
- **Not verifiable here**: the macOS, Windows and linux-arm64 legs (Task 5 is their proof), the pinned-commit fetch and
  the live `pack for-rom` (each needs the repo or the entry to exist first).

## Not in 6c-2

- risa (6d), and risa's index entry, which waits on its licence.
- A TS-only variant of `pack new`'s template: the repo is hand-built from approach C's shape (the design's decision).
- The Windows Reaper wrapper (`tools/run-reaper-suite.ps1`): its legs carry no cart pack today (spec/07's "The Windows
  Reaper wrappers and the cart packs"); Task 11 widens that entry to the author, which now needs the pack too.
- Fixing smsggdj's busy battery after a cut-off save (spec/07's entry stays, and Task 11 points it at the cart repo),
  and a fuzz invariant that a clean tracked song's Save replaces its slot (Task 11 adds it to spec/07).
- Regenerating `ts/runtime/symbols.generated.ts`: the generator moves (Task 2), its output does not change.

## Global rules

Every implementer reads `.superpowers/part6/implementer-rules.md` first (Task 0 appends this plan's "6c-2 additions",
the last section here). Each task is one commit, made by the implementer, staging files by name, with the message the
task gives and no attribution, in the repo the task names. Comments and docs wrap at 120 columns, use no em dash, and
never say "step N" or "Task N". No Python. No `RP_API_LEVEL` change, no `packages/mesen` change.

**The two working trees:**
- **The cart: `/workspaces/RetroPlug-smsggdj`**, a new git repo on `main` (Task 1 makes it);
  `C=/workspaces/RetroPlug-smsggdj` below. Its ROM fixtures are the one place in part 6 where binaries are committed
  (the design's decision: MIT, the same bytes RetroPlug-mesen commits).
- **RetroPlug: `/workspaces/cuttlefish`**, branch `feature/modularize`.

**The cart's CI by hand** (from Task 2 on), from `$C`, on an SDK of this RetroPlug tree:

```bash
cmake --build /workspaces/cuttlefish/build --target retroplug-sdk -j"$(nproc)"
archive=/workspaces/cuttlefish/build/sdk/retroplug-sdk-linux-x64.tar.gz
(cd /workspaces/RetroPlug-smsggdj && RETROPLUG_SDK_ARCHIVE="$archive" tools/fetch-sdk.sh .retroplug-sdk && \
	RP_PARITY_REQUIRE_TARGET=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1 tools/ci.sh .retroplug-sdk build-ci)
```

`tools/fetch-sdk.sh .retroplug-sdk` without `RETROPLUG_SDK_ARCHIVE` fetches the pinned SDK through `gh` (CI's way).

## Decisions this plan makes

- **A byte copy, a fresh history.** The cart repo starts from `git archive <the plan commit> packages/smsggdj` (the
  package is unchanged since `0908dd337`, which Task 1 checks), not a history-preserving cut as Mesen's was: the
  package's history is RetroPlug's, which stays public, and the README's "Where it came from" names the commit.
- **What changes in the copy**: `pack.json`'s `source` becomes `https://github.com/tommitytom/RetroPlug-smsggdj`
  (fixed from the first release on); `package.json` takes the template's shape (`retroplug-smsggdj`, no `exports`, no
  `dependencies`/`devDependencies`/`scripts`, the same `retroplug` member); `tsconfig.json` becomes the editor config
  over the SDK; the ten type annotations; a few comments that named RetroPlug's tree; the generator. Nothing in `ts/`
  changes but `codec/rle.ts:13`'s comment. The version stays `0.1.0`.
- **The LICENSE is RetroPlug's MIT text** (already the package's); the ROM fixtures' is little-scale's,
  `test/roms/LICENSE-smsggdj`, a byte copy of RetroPlug-mesen's (which is upstream's `LICENSE`). `ci.sh` holds both
  present and the pack's staged `LICENSE` equal to the repo's.
- **The ROM fixtures** are byte copies of `packages/mesen/test/roms/smsggdj_v0_45.{sms,gg,sav}` (equal by `cmp` to
  `resources/roms/`). The `.sav` was authored in RetroPlug; it travels under the same licence heading, as in Mesen's
  repo.
- **The tests' typecheck is its own program**: the SDK's `types/tsconfig.json` with `module`/`target` `ES2022` (the
  tests await at top level), over `test/cli`, `test/parity` and a tracked `types/test-env.d.ts` (`declare module
  "pack:*"` and `interface ImportMeta { readonly url: string }`), written into the build folder by `ci.sh`.
- **`mesen.json` is `{ repo, version, sha256: { <platform>: <hex> } }`** with Mesen 0.2.0's four SHA-256s (the index's
  values); `tools/fetch-mesen.sh` downloads the public release asset with `curl`, checks the hash and unpacks it into
  `<out>/<version>`. This format is new public API: spec/06 documents it (Task 11).
- **Four platforms, one archive.** Every leg builds and tests its own pack; the `release` job ships the linux-x64
  leg's (`smsggdj-<version>.rppack`), gathering it and the notes on every run into a `release-files` artifact (so the
  gathering is proven before a tag) and creating the release only on a `v*` tag. The linux-x64 leg sets
  `RP_PARITY_REQUIRE_TARGET=1` and `RP_RENDER_GOLDEN_REQUIRE_TARGET=1`; no compiler gate is needed (the pack compiles
  nothing; the goldens ride the SDK's CLI, whose target the tests read, and the pinned Mesen release, trusted as built
  by Mesen's own gcc-13 leg).
- **No canary in the cart repo**: RetroPlug's `smsggdj-downstream` runs the cart against every RetroPlug run, in public.
- **The first push goes straight to `main`** of the new, empty repo; CI on `main` is the proof before the tag. A fix is
  a plain follow-up commit; nothing is force-pushed; nothing is tagged until all four legs and the `release` job are
  green.
- **A platform failure in the cart's CI is a finding, not a skip.** The 23 files ran on all four platforms before 6c-1
  in their old forms; their SDK forms have run on linux-x64 only. A leg that fails is root-caused
  (superpowers:systematic-debugging) and fixed where the fault is (the cart's test, or RetroPlug's CLI or SDK in a
  RetroPlug commit of its own, before the downstream pin); a platform gate on a case needs the user's agreement.
- **The generator moves**: RetroPlug's `packages/retroplug/scripts/gen-smsggdj-symbols.mjs` becomes the cart's
  `tools/gen-symbols.mjs` (its paths and the header it writes say so; the generated file's first line is edited to
  match, its offsets untouched), and RetroPlug's `smsggdj:gen-symbols` script goes.
- **The index entry**: `packs/smsggdj.json`, name `smsggdj`, description `Master System and Game Gear music tracker by
  little-scale: its songs and battery in the Songs menu, and DAW transport sync`, `MIT`, the source above, version
  `0.1.0` at API level 5 with `fields.mjs`'s `requires` and `romRules` and the one archive under all four platforms.
  The agent opens the PR and merges it once its check is green (the user's standing approval), then waits for
  `publish.yml`.
- **RetroPlug's downstream pin** is `.github/downstream/smsggdj.json`, `{ "repo": "tommitytom/RetroPlug-smsggdj",
  "commit": "<40 hex>" }`, at the commit `v0.1.0` tags. AGENTS.md gains the rule for bumping it, and a later public cart
  (risa) adds a file beside it.
- **`mesen-downstream` uploads its built Mesen archive** (`mesen-downstream-pack`, a day's retention) and
  `smsggdj-downstream` unpacks it into `<tmp>/mesen/<version>`, so the cart runs on the Mesen this run's
  `packages/mesen` pointer builds (what its goldens ride), not on its own `mesen.json`'s release.
- **The live workflow keeps its NES `for-rom` check** and replaces the bare `pack install mesen` with the smsggdj set:
  `pack for-rom` on the cart repo's `test/roms/smsggdj_v0_45.sms` (before anything is installed: once Mesen is
  installed, sms is provided and no set prints), `pack install smsggdj --yes`, both loaded in `pack list`; Mesen's
  `app-play-nes` then runs on the set-installed Mesen, and the cart's `roles` test, at `SMSGGDJ_TAG`, on the installed
  pair (no `--pack`).
- **The Reaper legs take the pack from `tools/smsggdj-pack.sh`**: with no argument and no `SMSGGDJ_REPO` it builds the
  commit RetroPlug's pin names, fetched into `build/smsggdj-pack/src` (public, no token); `tools/author-sms-rplg.js`
  takes the pack folder from `RP_CART_PACKS`, as the render already does, and keeps authoring on RetroPlug's own
  `resources/roms` ROMs. `run-reaper-suite.sh` marks only `sms-sync` and `gg-sync` broken when the pack does not build.
- **`cart-tests.json` loses `carts.smsggdj`** with the package (its rule: a cart that leaves takes its entry), and the
  Reaper author, which spells `sms-sync` as data and imports no cart, moves to `mentions`; `smsSyncSong.ts` rides
  nothing once no list names it a helper. `no-cart-literals.test.ts` freezes `smsggdj: ["smsggdj", "sms-sync"]` in
  `DEPARTED_CARTS` (pack id and integration id, role kind; no kit format), so the shell stays held against them.
- **RetroPlug keeps `resources/roms/smsggdj_v0_45.*`** for the Reaper legs and adds `resources/roms/LICENSE-smsggdj`
  (a byte copy of RetroPlug-mesen's).
- **The cart repo's README and release notes say RetroPlug's pack support is unreleased**, as BlipToaster's do;
  spec/07's entry for that note covers both carts (Task 11).

## The public steps and the push plan

All are pre-approved for part 6 (creating the repo, its release, the index PR and its merge on a green check, pushing
`feature/modularize` for CI). The controller does each; an implementer pushes, tags and merges nothing.

| Id | Repo | What | When |
|---|---|---|---|
| PC1 | `tommitytom/RetroPlug-smsggdj` | `gh repo create --public`, push `main` (Tasks 1 to 4), CI green on four legs and `release` | Task 5 |
| PC2 | same | tag `v0.1.0` on that `main`, push the tag; the release `v0.1.0` with `smsggdj-0.1.0.rppack` | Task 5 |
| PI | `tommitytom/retroplug-packs` | branch `add-smsggdj-0.1.0`, PR, `check` green, merge, `publish` green | Task 6 |
| PR1 | `tommitytom/RetroPlug` | `feature/modularize` (Tasks 7 to 11), `build.yml` dispatched and green, `pack-index-live` green | Task 13 |

PI comes after PC2 (the check downloads the release); PR1 after PI is published (the live workflow runs on the push of
its own file and needs the entry). Never `--force`; `git push origin main`, `git push origin v0.1.0`,
`git push origin add-smsggdj-0.1.0` and `git push origin feature/modularize` only.

---

### Task 0: the plan, the rules and the baseline (controller)

- [ ] **The SDK pin is green**: `gh run view 48590260863 -R tommitytom/RetroPlug --json conclusion,headSha` is
  `success` at `0908dd337c050c1570f5871628ae3ae536f764d0`.
- [ ] **Nothing exists yet**: `gh repo view tommitytom/RetroPlug-smsggdj` fails (no such repo);
  `/workspaces/RetroPlug-smsggdj` does not exist; `git -C /workspaces/retroplug-packs fetch -q` then
  `git -C /workspaces/retroplug-packs ls-tree --name-only origin/main packs/` lists `packs/mesen.json` alone.
- [ ] **Commit the plan** (`docs/downloadable-packs-part6c2-plan.md`): `docs: the part 6c-2 plan: smsggdj moves to its
  own public repo`. Its commit is `<P>` below.
- [ ] **Append** the "6c-2 additions" section (the last section here) to `.superpowers/part6/implementer-rules.md`.
- [ ] **The baseline**: RetroPlug's own run of both of smsggdj's folders at `<P>`, the reference Task 13 holds the moved
  tests to, then the two logs as one:

```bash
cd /workspaces/cuttlefish
./build.sh > .superpowers/part6/c2-t0-build.log 2>&1
s="$PWD/.superpowers/part6"
mesen="$PWD/build/bin/packs/mesen/$(node -p 'require("./packages/mesen/pack.json").version')"
sm="$PWD/build/packs/smsggdj/0.1.0"
roms="$PWD/resources/roms"
# baseline <folder> <env...>: one folder of smsggdj's tests on this tree's CLI, Mesen and smsggdj named, a fresh home.
baseline() {
	local dir=$1; shift
	(cd packages/smsggdj && env "$@" RETROPLUG_NO_BUNDLED_PACKS=1 RETROPLUG_PACKS_DIR="$s/c2-baseline-home/packs" \
		RETROPLUG_PACKS_CACHE_DIR="$s/c2-baseline-home/cache" RETROPLUG_USER_CONFIG_DIR="$s/c2-baseline-home/config" \
		../../build/bin/retroplug-cli --pack "$mesen" --pack "$sm" test "test/$dir" --out "$s/c2-baseline-$dir" \
		--fail-on-skip -- --roms "$roms") > "$s/c2-baseline-$dir.log" 2>&1
}
baseline cli RP_NONE=1
baseline parity RETROPLUG_DETERMINISTIC=1 RP_PARITY_REQUIRE_TARGET=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1
grep -F 'PASS: 21/21 test file(s) ok' "$s/c2-baseline-cli.log"
grep -F 'PASS: 2/2 test file(s) ok' "$s/c2-baseline-parity.log"
cat "$s/c2-baseline-cli.log" "$s/c2-baseline-parity.log" > "$s/c2-baseline.log"
```

  (Mesen is the copy `retroplug-dev-packs` stages beside the CLI, named with `--pack` as 6c-1's gate named its Mesen;
  `RP_NONE=1` is a no-op variable so the `cli` call has the same shape.)

### Task 1: the pack moves in (cart)

**Files** (all under `$C`): copied from RetroPlug: `LICENSE`, `pack.json`, `package.json`, `tsconfig.json`,
`.gitignore`, `ts/**`, `test/cli/**`, `test/parity/**`; copied from RetroPlug-mesen:
`test/roms/smsggdj_v0_45.{sms,gg,sav}`, `test/roms/LICENSE-smsggdj`; created: `.gitattributes`, `CMakeLists.txt`,
`types/test-env.d.ts`.

- [ ] **First**: `git -C /workspaces/cuttlefish diff --stat 0908dd337 HEAD -- packages/smsggdj` prints nothing.
- [ ] **The copy** (byte copies, not edits; the package's untracked `test/sdk/` and `node_modules/` do not come):

```bash
mkdir -p /workspaces/RetroPlug-smsggdj && cd /workspaces/RetroPlug-smsggdj && git init -q -b main
git -C /workspaces/cuttlefish archive HEAD packages/smsggdj | tar -x -C . --strip-components=2
mkdir -p test/roms
for f in smsggdj_v0_45.sms smsggdj_v0_45.gg smsggdj_v0_45.sav LICENSE-smsggdj; do
	cp "/workspaces/cuttlefish/packages/mesen/test/roms/$f" test/roms/
done
for f in sms gg sav; do cmp "test/roms/smsggdj_v0_45.$f" "/workspaces/cuttlefish/resources/roms/smsggdj_v0_45.$f"; done
```

  Every later change to these files is made with the Edit or Write tool.
- [ ] **`pack.json`**: `"source": "https://github.com/tommitytom/RetroPlug"` becomes
  `"source": "https://github.com/tommitytom/RetroPlug-smsggdj"`; nothing else changes.
- [ ] **`package.json`**, whole (the description is the copied one, verbatim):

```json
{
  "name": "retroplug-smsggdj",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "<the copied description, verbatim>",
  "retroplug": {
    "requires": ["@retroplug/core", "@retroplug/tracker", "@retroplug/ui"],
    "app": "ts/app.ts",
    "ui": "ts/ui/index.ts",
    "protocol": {
      "module": "ts/protocol.ts",
      "nodes": [{ "type": "rp.smsggdj.sync", "midiIn": null, "writes": ["bytes"] }],
      "roles": { "sms-sync": "rp.smsggdj.sync" }
    }
  }
}
```

- [ ] **`tsconfig.json`**, whole (for an editor, after `tools/fetch-sdk.sh .retroplug-sdk`; `tools/ci.sh` writes its
  own two):

```json
{
  "extends": "./.retroplug-sdk/types/tsconfig.json",
  "compilerOptions": { "module": "ES2022", "target": "ES2022" },
  "include": ["ts", "test/cli", "test/parity", "types"]
}
```

- [ ] **`.gitattributes`**, whole (Mesen's, `packages/mesen/.gitattributes`, less the C++ and `.nes` lines: Windows
  runners check out with `core.autocrlf`, and a CRLF `tools/*.sh` fails at its first line in Git bash, as Mesen's did
  before its `44c6883`):

```
# Pin these as text: git's binary-file heuristic can trip on UTF-8 in a comment and hide the real diff.
*.ts    diff
*.js    diff
*.md    diff
# The test ROMs are binary; never diffed or converted.
*.sms   binary
*.gg    binary
*.sav   binary
# The scripts run in Git Bash on Windows runners, whose checkout converts line endings (core.autocrlf).
*.sh    text eol=lf
```

- [ ] **`.gitignore`**, whole:

```
# tools/fetch-sdk.sh's default folder, and tools/ci.sh's build folder as CI names it
.retroplug-sdk/
build-ci/
build/
# what retroplug-cli writes beside a test folder that imports its SDK (the declarations, for an editor)
test/sdk/
test/.rp-test-build/
```

- [ ] **`types/test-env.d.ts`**:

```ts
// What retroplug-cli gives a test at run time that no declaration file names: the pack halves it serves
// (`pack:smsggdj/app`, `pack:smsggdj/protocol`, ...), which a test reaches through rig.ts's `app()` and
// `protocolNodes()`, typed `any`, and a module's own URL (`import.meta.url`), which a parity group hands its runner.
declare module "pack:*";
interface ImportMeta {
  readonly url: string;
}
```

- [ ] **`CMakeLists.txt`**:

```cmake
# smsggdj's RetroPlug pack, built on its own against the pack SDK: tools/ci.sh configures this file with
# RetroPlugSDK_DIR set to the SDK's cmake/ folder. TypeScript only (its app, ui and protocol halves), and it carries no
# ROM: smsggdj's ROMs are little-scale's to publish, on smsggdj's own releases page. C and C++ are enabled because the
# SDK's config defines its testing libraries, though nothing of this pack compiles.
cmake_minimum_required(VERSION 3.27...3.31)  # 3.27: what RetroPlug's root requires; it also sets CMP0091 NEW

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type (Release, Debug, RelWithDebInfo, MinSizeRel)" FORCE)
endif()

project(retroplug-smsggdj LANGUAGES C CXX)

find_package(RetroPlugSDK REQUIRED CONFIG)
retroplug_package(smsggdj DIR "${CMAKE_CURRENT_SOURCE_DIR}")
retroplug_pack(smsggdj TS_HALVES)
```

- [ ] **Verify** (exit 0 each): `RETROPLUG_SDK_ARCHIVE=/workspaces/cuttlefish/build/sdk/retroplug-sdk-linux-x64.tar.gz
  /workspaces/cuttlefish/templates/pack/tools/fetch-sdk.sh /workspaces/cuttlefish/.superpowers/part6/c2-t1-sdk`
  (after `cmake --build /workspaces/cuttlefish/build --target retroplug-sdk -j"$(nproc)"`); `cmake -S $C -B
  /workspaces/cuttlefish/.superpowers/part6/c2-t1-build -G Ninja
  -DRetroPlugSDK_DIR=/workspaces/cuttlefish/.superpowers/part6/c2-t1-sdk/cmake` and `cmake --build ... --target
  retroplug-smsggdj-pack-archive`; `node /workspaces/retroplug-packs/tools/fields.mjs <the .rppack>` prints the
  `requires` and `romRules` above; `diff -r -I '^  // \.\./' <the built version folder>
  /workspaces/cuttlefish/build/packs/smsggdj/0.1.0` shows only `pack.json`'s `source` line; `git -C $C status --short`
  lists only the files above (no `build/`, `.retroplug-sdk/` or `test/sdk/`).
- [ ] **Commit** (in `$C`, `git add` of each path above by name, the ROMs included): `smsggdj's RetroPlug pack moves
  here from RetroPlug's packages/smsggdj (at <P>)`, with `<P>` the full hash.

### Task 2: the pins, the CI script and the tests' types (cart)

**Files:** create `$C/{sdk.json,mesen.json,tools/fetch-sdk.sh,tools/fetch-mesen.sh,tools/ci.sh,tools/gen-symbols.mjs}`;
modify `$C/test/cli/{sav.test.ts,working-song-fuzz.test.ts,rig.ts,smsSyncSong.ts}`, `$C/test/parity/roms.ts`,
`$C/ts/codec/rle.ts`, `$C/ts/runtime/symbols.generated.ts` (its first line).

The rehearsed copies of the three scripts are `.superpowers/part6/c2-repo/tools/` (its `ci.log` beside it is their
green run); write the files with the Write tool from the text below, which is theirs.

- [ ] **`sdk.json`**:

```json
{
  "repo": "tommitytom/RetroPlug",
  "commit": "0908dd337c050c1570f5871628ae3ae536f764d0"
}
```

- [ ] **`mesen.json`** (the index's SHA-256s of Mesen 0.2.0's four release archives):

```json
{
  "repo": "tommitytom/RetroPlug-mesen",
  "version": "0.2.0",
  "sha256": {
    "linux-x64": "95b01b4a55f409eb496f7c55fa1305d0bf5f675cb20313a661e1eb7aae37c926",
    "linux-arm64": "31f1e38097faaaee006fa0b2fc29060f5d6814a21fa6b7361a378525765c59fe",
    "macos-universal": "776b688f37101b498acfd3a8aa49964a4f8d2275ab7665515f5d6476e5b8e3d4",
    "windows-x64": "8afd8e475fab7c8eef4bfcaeb75234cbf51ecbe082da59186e1c432f9928a1dd"
  }
}
```

- [ ] **`tools/fetch-sdk.sh`**: a byte copy of RetroPlug's `templates/pack/tools/fetch-sdk.sh` (`cp`, then `chmod +x`).
- [ ] **`tools/fetch-mesen.sh`** (`chmod +x`):

```bash
#!/usr/bin/env bash
# Fetches the Mesen pack smsggdj's tests run on: the release mesen.json pins (mesen-<version>-<platform>.rppack from
# <repo>'s v<version> release), checked against mesen.json's SHA-256 for the platform and unpacked into
# <out dir>/<version>, the version folder `retroplug-cli --pack` takes. The release is public, so no token is needed.
#
#   tools/fetch-mesen.sh <out dir> [<platform>]
#
# <platform> defaults to this machine's: linux-x64, linux-arm64, macos-universal or windows-x64. Needs curl, CMake and
# Node.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out="${1:?usage: tools/fetch-mesen.sh <out dir> [<platform>]}"
platform="${2:-}"
if [ -z "$platform" ]; then
	case "$(uname -s)-$(uname -m)" in
		Linux-x86_64) platform=linux-x64 ;;
		Linux-aarch64 | Linux-arm64) platform=linux-arm64 ;;
		Darwin-*) platform=macos-universal ;;
		MINGW*-x86_64 | MSYS*-x86_64 | CYGWIN*-x86_64) platform=windows-x64 ;;
		*) echo "fetch-mesen: no pack platform for $(uname -s) $(uname -m)" >&2; exit 2 ;;
	esac
fi
# json <file> <member>: one member of a JSON file.
json() {
	node -e 'console.log(require(require("path").resolve(process.argv[1]))[process.argv[2]])' "$1" "$2"
}
repo="$(json "$here/mesen.json" repo)"
version="$(json "$here/mesen.json" version)"
want="$(node -e 'const s = (require(require("path").resolve(process.argv[1])).sha256 || {})[process.argv[2]];
if (!s) { console.error("fetch-mesen: mesen.json pins no sha256 for " + process.argv[2]); process.exit(1); }
console.log(s);' "$here/mesen.json" "$platform")"
asset="mesen-$version-$platform.rppack"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
curl -fsSL --retry 3 -o "$work/$asset" "https://github.com/$repo/releases/download/v$version/$asset"
got="$(node -e 'const c = require("crypto"), f = require("fs");
console.log(c.createHash("sha256").update(f.readFileSync(process.argv[1])).digest("hex"));' "$work/$asset")"
if [ "$got" != "$want" ]; then
	echo "fetch-mesen: $asset has SHA-256 $got, and mesen.json pins $want" >&2
	exit 1
fi

# Only a folder this script made (one holding Mesen's pack.json), or an empty one, is replaced.
dest="$out/$version"
if [ -e "$dest" ] && [ -n "$(ls -A "$dest")" ] && [ ! -f "$dest/pack.json" ]; then
	echo "fetch-mesen: $dest exists and is not a pack folder; refusing to replace it" >&2
	exit 2
fi
rm -rf "$dest"
mkdir -p "$dest"
(cd "$dest" && cmake -E tar xf "$work/$asset")
[ "$(json "$dest/pack.json" id)" = mesen ] || { echo "fetch-mesen: $asset is not the mesen pack" >&2; exit 1; }
[ "$(json "$dest/pack.json" version)" = "$version" ] ||
	{ echo "fetch-mesen: $asset is not Mesen $version" >&2; exit 1; }
echo "fetch-mesen: Mesen $version ($platform) in $dest"
```

- [ ] **`tools/ci.sh`** (`chmod +x`):

```bash
#!/usr/bin/env bash
# Builds and tests smsggdj's RetroPlug pack on its own against a RetroPlug pack SDK (tools/fetch-sdk.sh): the
# typecheck of ts/ and of the tests (test/cli, test/parity) against the SDK's declarations, the pack (its TS halves),
# checks on what it carries, then the CLI tests (test/cli) and the exact goldens (test/parity, deterministic) on the
# SDK's retroplug-cli with the Mesen release mesen.json pins and the built pack on its pack path, on the ROMs in
# test/roms, and last the .rppack. The repo's CI runs it on every pack platform against the SDK sdk.json pins and
# mesen.json's Mesen, and RetroPlug's CI against the SDK and the Mesen pack each of its own runs makes (its
# smsggdj-downstream job, through RETROPLUG_MESEN_PACK).
#
#   tools/ci.sh <sdk dir> <build dir>
#
# RETROPLUG_MESEN_PACK, when set, names a Mesen version folder to test on instead of fetching mesen.json's
# (tools/fetch-mesen.sh). The goldens in test/parity are exact bytes on linux-x64-gnu13 only: RP_PARITY_REQUIRE_TARGET=1
# and RP_RENDER_GOLDEN_REQUIRE_TARGET=1 (the repo's linux-x64 leg) fail a case off that target rather than let it hold
# only its self-agreement. Needs CMake 3.27+, Ninja, a C and C++ compiler (the MSVC environment on Windows), Node and
# curl. Fails on the first check that does not hold, naming it.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
sdk="$(cd "${1:?usage: tools/ci.sh <sdk dir> <build dir>}" && pwd)"
mkdir -p "${2:?usage: tools/ci.sh <sdk dir> <build dir>}"
build="$(cd "$2" && pwd)"
roms="$here/test/roms"  # checked here; the tests are handed it relative to the repo (below)
# json <file> <member>: one member of a JSON file.
json() {
	node -e 'console.log(require(require("path").resolve(process.argv[1]))[process.argv[2]])' "$1" "$2"
}
fail() {
	echo "ci: FAILED: $*" >&2
	exit 1
}

[ -f "$sdk/retroplug-sdk.json" ] || { echo "ci: $sdk is not a RetroPlug SDK (no retroplug-sdk.json)" >&2; exit 2; }
platform="$(json "$sdk/retroplug-sdk.json" platform)"
echo "ci: RetroPlug SDK $platform at $(json "$sdk/retroplug-sdk.json" commit)"
id="$(json "$here/pack.json" id)"
version="$(json "$here/pack.json" version)"
for name in smsggdj_v0_45.sms smsggdj_v0_45.gg smsggdj_v0_45.sav LICENSE-smsggdj; do
	[ -s "$roms/$name" ] || fail "test/roms/$name is missing"
done

# The typecheck: the SDK's tsconfig extended over ts/ as the halves are bundled, then over the tests with ES2022
# modules (they await at top level) and the pack: modules declared, written into the build folder so nothing of it is
# tracked, and run with the TypeScript the SDK installed. Written by node, which gets the paths in the platform's own
# form (Git bash's /d/a/... is not one on Windows) and escapes them for JSON.
if [ ! -f "$sdk/node_modules/typescript/bin/tsc" ]; then
	echo "ci: $sdk has no TypeScript (run tools/fetch-sdk.sh)" >&2
	exit 2
fi
node -e 'const [b, s, h] = process.argv.slice(1), p = require("path"), fs = require("fs");
const base = p.join(s, "types/tsconfig.json");
fs.writeFileSync(p.join(b, "tsconfig.json"), JSON.stringify({ extends: base, include: [p.join(h, "ts")] }, null, 2));
fs.writeFileSync(p.join(b, "tsconfig.test.json"), JSON.stringify({ extends: base,
  compilerOptions: { module: "ES2022", target: "ES2022" },
  include: [p.join(h, "test/cli"), p.join(h, "test/parity"), p.join(h, "types")] }, null, 2));' "$build" "$sdk" "$here"
node "$sdk/node_modules/typescript/bin/tsc" -p "$build/tsconfig.json" || fail "the typecheck of ts/"
node "$sdk/node_modules/typescript/bin/tsc" -p "$build/tsconfig.test.json" || fail "the typecheck of the tests"
echo "ci: typecheck passed (ts/, test/cli, test/parity)"

args=(-S "$here" -B "$build" -G Ninja -DCMAKE_BUILD_TYPE=Release "-DRetroPlugSDK_DIR=$sdk/cmake")
if [ "$platform" = macos-universal ]; then args+=("-DCMAKE_OSX_ARCHITECTURES=arm64;x86_64"); fi
cmake "${args[@]}" || fail "the configure"
jobs="${NUMBER_OF_PROCESSORS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu)}"
cmake --build "$build" --target "retroplug-$id-pack" -j "$jobs" || fail "the pack's build"

pack="$build/packs/$id/$version"
node -e '
const h = Object.keys(require(process.argv[1]).halves).sort().join(",");
if (h !== "app,protocol,ui") { console.error("halves are " + h); process.exit(1); }' "$pack/pack.json" ||
	fail "pack.json's halves are not app, protocol and ui"
cmp -s "$here/LICENSE" "$pack/LICENSE" || fail "the pack's LICENSE was not staged"
echo "ci: the halves and the LICENSE are staged"

mesen="${RETROPLUG_MESEN_PACK:-}"
if [ -z "$mesen" ]; then
	"$here/tools/fetch-mesen.sh" "$build/mesen" "$platform"
	mesen="$build/mesen/$(json "$here/mesen.json" version)"
fi
mesen="$(cd "$mesen" && pwd)"
echo "ci: Mesen $(json "$mesen/pack.json" version) from $mesen"

exe=""
if [ "$platform" = windows-x64 ]; then exe=".exe"; fi
# The CLI runs from the repo's root (a test reads pack.json and its records there) with Mesen and the built version
# folder as its packs and nothing of the user's: no packs beside the CLI, an empty installed-packs root, no settings.
home="$build/cli-home"
rm -rf "$home"
mkdir -p "$home"
cd "$here"
clirun() {
	RETROPLUG_NO_BUNDLED_PACKS=1 RETROPLUG_PACKS_DIR="$home/packs" RETROPLUG_PACKS_CACHE_DIR="$home/packs-cache" \
		RETROPLUG_USER_CONFIG_DIR="$home/config" "$sdk/bin/retroplug-cli$exe" --pack "$mesen" --pack "$pack" "$@"
}
list="$(clirun pack list --json)" || fail "pack list"
for want in mesen "$id"; do
	echo "$list" | tr -d ' \n' | grep -Eq "\"id\":\"$want\"[^}]*\"status\":\"loaded\"" ||
		fail "pack list does not show $want as loaded: $list"
done
# The ROMs by the repo-relative path, as Mesen's tests name theirs: the tests read it through the CLI's own file calls,
# and a relative path is one the CLI reads on every platform (Git bash's /d/a/... is not a Windows path).
clirun test test/cli --out "$build/cli-test" --fail-on-skip -- --roms test/roms || fail "the CLI tests"
# The goldens hash exact output, so their cores power on in a fixed state: the CLI hands every file its parent's
# environment, so the variable is set for this whole invocation.
RETROPLUG_DETERMINISTIC=1 clirun test test/parity --out "$build/parity-test" --fail-on-skip -- --roms test/roms ||
	fail "the goldens (test/parity)"

# Last, so the archive holds what was tested.
cmake "-DDIR=$pack" "-DOUT=$build/packs/$id-$version.rppack" -P "$sdk/cmake/pack-archive.cmake" || fail "the archive"
entries="$(cmake -E tar tf "$build/packs/$id-$version.rppack")"
for entry in pack.json LICENSE js/app.js js/protocol.js js/ui.js; do
	echo "$entries" | grep -Fxq "$entry" || fail "the archive does not list $entry"
done
echo "ci: passed ($platform)"
```

- [ ] **The tests' types** (each a value from `app()`, typed `any`, whose callback parameter or `Array.from` result
  needs its own type; no behaviour changes):
  - `test/cli/sav.test.ts:47`: `listSongs(sav).map((s) => s.name)` becomes `listSongs(sav).map((s: { name: string })
    => s.name)`.
  - `test/cli/working-song-fuzz.test.ts`: `:137` `ECHO[k].every((x, i) => x === e[i])` becomes `ECHO[k].every((x:
    number, i: number) => x === e[i])`; `:164` `CFG.forEach((o, i) => ...)` becomes `CFG.forEach((o: number, i:
    number) => ...)`; `:173` `CFG.map((o) => ram[o])` becomes `CFG.map((o: number) => ram[o])`; `:203` `Array.from(cfg)`
    becomes `Array.from(cfg as ArrayLike<number>)`; `:206` `listSongs(p).map((s) => {` becomes `listSongs(p).map((s: {
    index: number; name: string }) => {`.
  - `test/parity/sync-sms.test.ts:52`'s `import.meta.url` is declared by `types/test-env.d.ts` (Task 1); no edit.
- [ ] **Comments that named RetroPlug's tree** (only these; the "Moved from RetroPlug's ..." provenance lines stay):
  `test/cli/rig.ts:1-2` ("RetroPlug's resources/roms in its tree, the repo's test/roms in the cart's") and
  `test/parity/roms.ts:1-2` say the ROMs are `test/roms`'s (`tools/ci.sh` passes `--roms test/roms`);
  `test/cli/smsSyncSong.ts:1-2` says RetroPlug keeps a copy for its Reaper author (`test-native/smsSyncSong.ts`), with
  no "until part 6c-2"; `ts/codec/rle.ts:13`'s `packages/smsggdj/ts/test/rle.test.ts` becomes `test/cli/rle.test.ts`.
- [ ] **`tools/gen-symbols.mjs`**: a copy of RetroPlug's `packages/retroplug/scripts/gen-smsggdj-symbols.mjs`
  (`cp`), then edited: `OUT` becomes `new URL("../ts/runtime/symbols.generated.ts", import.meta.url)`; the header's
  first line names `ts/runtime/symbols.generated.ts` and its usage line `node tools/gen-symbols.mjs`; the header's
  `test-native/sms-layout.test.ts` becomes `test/cli/sms-layout.test.ts`; the
  `GENERATED by scripts/gen-smsggdj-symbols.mjs` in the template it writes becomes `GENERATED by tools/gen-symbols.mjs`.
  `ts/runtime/symbols.generated.ts:1` gets the same words (one Edit of that line; no offset changes).
- [ ] **Verify** (exit 0 each): the cart's CI by hand (Global rules), its log holding `ci: typecheck passed (ts/,
  test/cli, test/parity)`, `ci: Mesen 0.2.0 from .../build-ci/mesen/0.2.0`, `PASS: 21/21 test file(s) ok`,
  `PASS: 2/2 test file(s) ok` and `ci: passed (linux-x64)`;
  `tools/fetch-sdk.sh /workspaces/cuttlefish/.superpowers/part6/c2-t2-pinned` from `$C` with no
  `RETROPLUG_SDK_ARCHIVE` (the pin resolves through `gh` to run 48590260863's artifact);
  `node --check tools/gen-symbols.mjs`, and `SMSGGDJ_SYM=/nonexistent SMSGGDJ_VERSION=0.45 node
  tools/gen-symbols.mjs` exits 1 with `no symbol file at /nonexistent`, writing nothing (`git -C $C status --short`
  shows only this task's files). The refusals, each on a scratch
  copy (`rsync -a --exclude .git --exclude build-ci $C/ /workspaces/cuttlefish/.superpowers/part6/c2-t2-neg-<n>/`,
  never `$C`), each expected to exit 1 with its `ci: FAILED:` line: `test/roms/smsggdj_v0_45.gg` moved out;
  `const broken: number = "x";` appended to `test/parity/rig.ts` (`the typecheck of the tests`); one hex digit of
  `mesen.json`'s linux-x64 hash changed (`fetch-mesen: ... and mesen.json pins ...`, exit 1).
- [ ] **Commit:** `tools/ci.sh builds and tests the pack against the pinned SDK and Mesen, its tests typechecked too`

### Task 3: the README and the agent guide (cart)

**Files:** create `$C/README.md`, `$C/AGENTS.md`, `$C/CLAUDE.md` (`@AGENTS.md`, one line).

- [ ] **`README.md`**:

```markdown
# RetroPlug smsggdj pack

RetroPlug's pack for [smsggdj](https://github.com/little-scale/smsggdj), little-scale's music tracker for the Sega
Master System and Game Gear: its songs and battery in RetroPlug's Songs menu (a live load writes the working song into
the running cart), DAW transport sync over the controller port (the `sms-sync` role, node `rp.smsggdj.sync`), and the
ROM rule RetroPlug matches an smsggdj ROM by, so it offers this pack when one is opened. It is a downloadable pack of
[RetroPlug](https://github.com/tommitytom/RetroPlug), TypeScript only, and needs the Mesen pack for the consoles.

> RetroPlug's pack support (the pack index, Mesen as a pack, this pack) is in RetroPlug's development branch and not
> in a RetroPlug release yet.

## Install

`retroplug-cli pack install smsggdj` installs it with Mesen; in RetroPlug, opening an smsggdj ROM offers it (the
system menu's Suggested Pack row). This pack carries no ROM: download smsggdj from
[its releases page](https://github.com/little-scale/smsggdj/releases).

## Licence

MIT (`LICENSE`). The ROM fixtures in `test/roms` are smsggdj's, under its own MIT licence: `test/roms/LICENSE-smsggdj`.

## Test ROMs

`test/roms/smsggdj_v0_45.sms` and `.gg` are smsggdj v0.45's builds, and `.sav` a battery holding songs, authored in
RetroPlug; all three are byte-identical to RetroPlug's `resources/roms/` copies and RetroPlug-mesen's `test/roms/`.

## How it builds

`tools/fetch-sdk.sh .retroplug-sdk` fetches the RetroPlug pack SDK `sdk.json` pins (`gh` signed in; or
`RETROPLUG_SDK_ARCHIVE=<archive>` for a local one), then `tools/ci.sh .retroplug-sdk build-ci` does what CI does: the
typecheck of `ts/` and of the tests, the pack, the CLI tests and the goldens on the Mesen release `mesen.json` pins
(`tools/fetch-mesen.sh`; `RETROPLUG_MESEN_PACK=<folder>` tests on another Mesen), and
`build-ci/packs/smsggdj-<version>.rppack`. It needs CMake 3.27+, Ninja, Node 22, curl and a C and C++ compiler (the
SDK's CMake config wants one, though the pack compiles nothing; on Windows run it from the MSVC environment).

## The pins

- `sdk.json`: `{ repo, commit }`, a RetroPlug commit whose `build.yml` run is green; its SDK artifacts last 90 days.
- `mesen.json`: `{ repo, version, sha256: { <platform>: <hex> } }`, a Mesen release and the SHA-256 of each platform's
  archive (the pack index's values). A pack loads only at exactly RetroPlug's API level, so an SDK past the pinned
  Mesen's level waits for a Mesen release at the new level.

RetroPlug's own CI builds this repo at the commit its `.github/downstream/smsggdj.json` pins (its
`smsggdj-downstream` job), against each run's SDK and the Mesen that run builds.

## The tests

`test/cli` holds the CLI tests, `test/parity` the goldens: `sync-sms` (every lane's hash, the SRAM and the work RAM of
each sync case, in `baseline/`) and `render-baseline` (four renders' WAV hashes, in `golden/`). They import only the
SDK (`retroplug-cli`, `pack:smsggdj/*`) and their flat siblings, and run from this repo's root with the ROMs named by
`-- --roms test/roms`:

    retroplug-cli --pack <mesen folder> --pack <built pack folder> test test/cli --fail-on-skip -- --roms test/roms
    RETROPLUG_DETERMINISTIC=1 retroplug-cli --pack <mesen folder> --pack <built pack folder> \
        test test/parity --fail-on-skip -- --roms test/roms

The goldens are one target's bytes (`linux-x64-gnu13`): elsewhere a case must agree with itself, and with
`RP_PARITY_REQUIRE_TARGET=1` and `RP_RENDER_GOLDEN_REQUIRE_TARGET=1` (the linux-x64 CI leg) every case must match on
target. A mismatch is a real change to the audio, never noise; an intentional one re-records on the target with
`RP_PARITY_UPDATE=1` or `RP_RENDER_GOLDEN_UPDATE=1`.

## Cutting a release

Bump `version` in `pack.json` and `package.json`, merge to `main`, tag `v<version>` on `main` and push the tag. Every
leg checks the tag against `pack.json`; the `release` job publishes the linux-x64 leg's
`smsggdj-<version>.rppack` (one archive serves every platform) with the licence, API level, SDK commit, Mesen version
and SHA-256 in the notes. Then a pull request to
[the pack index](https://github.com/tommitytom/retroplug-packs) adds the version (`node tools/fields.mjs <archive>`
prints its fields).

## The symbols

`ts/runtime/symbols.generated.ts` holds the work-RAM offsets of each smsggdj version, written by `tools/gen-symbols.mjs`
from a wla-dx symbol file (its header says how to make one). A local build is not byte-identical to the released ROM,
so a new version's offsets are certified on the released ROM by `test/cli/sms-layout.test.ts`.

## Where it came from

RetroPlug's `packages/smsggdj`, moved here at RetroPlug commit `<P>`; its history before that is RetroPlug's.
```

  (`<P>` is the full hash; the fenced commands above are indented four spaces in the file, as written, so the
  README's own fence is not closed by them.)
- [ ] **`AGENTS.md`**:

```markdown
# Agent guide: smsggdj's RetroPlug pack

Rules only. How packs load, the hosts and the test tiers are RetroPlug's docs
(https://github.com/tommitytom/RetroPlug, `spec/`); this repo builds on its own against RetroPlug's pack SDK (README,
How it builds), and RetroPlug's CI builds it too, at the commit RetroPlug's `.github/downstream/smsggdj.json` pins.

## Workflow

- **Don't push or open PRs without an explicit ask**, and commits carry no `Co-Authored-By` trailer and no attribution.
- **`sdk.json` pins the RetroPlug commit whose CI built the SDK this repo builds against**: bump it deliberately, only
  to a commit with a green `build.yml` run (its artifacts last 90 days; an expired pin is re-run there or bumped).
  **`mesen.json` pins the Mesen release the tests run on**, with the index's four SHA-256s; bump both together.
- **`tools/ci.sh` is what CI runs**; run it before pushing.
- **A published version never changes and `pack.json`'s `source` never changes**: a fix is a new version, released
  from a `v<version>` tag and added to the pack index.
- **Comments never say "step N" or "Task N"**, wrap at 120 columns, and never use the em dash character. No Python.

## The pack

- **TypeScript only**: the app, ui and protocol halves import only RetroPlug's contract modules (`retroplug.requires`:
  core, tracker, ui) and zod; its node types are `rp.smsggdj.*`.
- **`pack.json`'s cart rule is held to `isSmsggdjRom` by `test/cli/rom-rules.test.ts`**: change them together.
- **`ts/runtime/symbols.generated.ts` is `tools/gen-symbols.mjs`'s**: never hand-edit an offset; a new smsggdj version's
  are certified on its released ROM (`test/cli/sms-layout.test.ts`).

## The tests

- **`test/cli` and `test/parity` are flat and hold their helpers beside the tests**: `retroplug-cli test` strips only
  the folder's own files, so a relative import is `./name.js` and a helper never lives in a subfolder.
- **A test imports only the SDK** (`retroplug-cli`, `pack:smsggdj/*`) and its flat siblings: no `@retroplug/*`, no path
  into RetroPlug's tree. `tools/ci.sh` typechecks both folders against the SDK.
- **ROMs come from `-- --roms <dir>`** (`test/roms` in `tools/ci.sh`); a missing one throws, it never skips. A battery
  cart is booted from a copy in `configDir()`, and every system a case builds is removed once its state is read.
- **A skip fails CI** (`--fail-on-skip`), and no skip is allowed.
- **A golden mismatch is a real change to the audio, never noise.** `test/parity` runs as its own invocation with
  `RETROPLUG_DETERMINISTIC=1` (the CLI hands every file its parent's environment). The goldens are `linux-x64-gnu13`'s
  bytes: under `RP_PARITY_REQUIRE_TARGET=1` and `RP_RENDER_GOLDEN_REQUIRE_TARGET=1` (the linux-x64 leg here, and
  RetroPlug's `smsggdj-downstream`) every case must match on target; elsewhere a case must agree with itself. A change
  of this repo's own that moves a golden re-records it on the target in the same commit.
- **The goldens ride RetroPlug's CLI and Mesen.** A RetroPlug or Mesen change that moves them is re-recorded on a branch
  here against the SDK (and the Mesen) built from that change; RetroPlug points `.github/downstream/smsggdj.json` at the
  branch commit, so its `smsggdj-downstream` job proves the new goldens; once RetroPlug's run is green and a Mesen
  release carries any Mesen change, the branch bumps `sdk.json` (and `mesen.json`) and merges to `main`. `main` never
  holds a golden no green run has proved.
```

- [ ] **Verify**: `awk 'length > 120' README.md AGENTS.md` prints nothing; `grep -nP '\x{2014}' README.md AGENTS.md`
  prints nothing (no em dash); every relative path either file names exists in `$C` (read them).
- [ ] **Commit:** `README and agent guide: what the pack is, how it builds and tests, the pins and the release`

### Task 4: the workflow builds, tests and releases the pack (cart)

**Files:** create `$C/.github/workflows/ci.yml`.

- [ ] **`ci.yml`**:

```yaml
# The pack built and tested on every pack platform (tools/fetch-sdk.sh, then tools/ci.sh) against the RetroPlug SDK
# sdk.json pins and the Mesen release mesen.json pins; the linux-x64 leg holds the goldens exact. Reading RetroPlug's
# build artifacts (the SDK) takes a token, this run's own by default, or RETROPLUG_SDK_TOKEN (a read-only token for
# tommitytom/RetroPlug) if one is set.
#
# The release job gathers the linux-x64 leg's .rppack and the release notes on every run (the release-files artifact),
# so the gathering is proven before a tag; on a v<version> tag, which every leg checks against pack.json's version, it
# creates the GitHub release from them. One archive serves every platform: the pack is TypeScript only.
name: ci

on:
  workflow_dispatch:
  pull_request:
  push:
    branches: [main]
    tags: ['v*']

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

jobs:
  pack:
    strategy:
      fail-fast: false
      matrix:
        include:
          # The runners RetroPlug's build.yml builds each platform's SDK (and its retroplug-cli) on.
          - { platform: linux-x64, runner: ubuntu-24.04 }
          - { platform: linux-arm64, runner: ubuntu-24.04-arm }
          - { platform: macos-universal, runner: macos-15 }
          - { platform: windows-x64, runner: windows-2025-vs2026 }
    runs-on: ${{ matrix.runner }}
    env:
      GH_TOKEN: ${{ secrets.RETROPLUG_SDK_TOKEN || github.token }}
    steps:
      - uses: actions/checkout@v7

      - uses: actions/setup-node@v6
        with:
          node-version: 22

      - name: Check the tag against the pack's version
        shell: bash
        run: |
          version="$(node -p 'require("./pack.json").version')"
          if [ "${GITHUB_REF_TYPE}" = tag ] && [ "${GITHUB_REF_NAME}" != "v$version" ]; then
            echo "::error::the tag ${GITHUB_REF_NAME} is not v$version (pack.json's version)"
            exit 1
          fi
          echo "pack version $version (ref ${GITHUB_REF})"

      - name: Install build tools (Linux; libasound and libffi for the CLI)
        if: runner.os == 'Linux'
        run: |
          sudo apt-get update -qq
          sudo apt-get install -yqq --no-install-recommends cmake ninja-build libasound2t64 libffi8

      - name: Install build tools (macOS)
        if: runner.os == 'macOS'
        run: brew install ninja

      # The goldens are exact bytes on linux-x64-gnu13, the target RetroPlug's SDK CLI is built for: on this leg every
      # case must match them, rather than only agree with itself.
      - name: Hold the goldens exact (Linux x64)
        if: matrix.platform == 'linux-x64'
        run: |
          echo "RP_PARITY_REQUIRE_TARGET=1" >> "$GITHUB_ENV"
          echo "RP_RENDER_GOLDEN_REQUIRE_TARGET=1" >> "$GITHUB_ENV"

      - name: Fetch the pinned SDK
        shell: bash
        run: tools/fetch-sdk.sh .retroplug-sdk ${{ matrix.platform }}

      - name: Build and test
        if: runner.os != 'Windows'
        run: tools/ci.sh .retroplug-sdk build-ci

      - name: Build and test (in the MSVC environment)
        if: runner.os == 'Windows'
        shell: cmd
        run: |
          for /f "usebackq tokens=*" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -prerelease -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSINSTALL=%%i"
          call "%VSINSTALL%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
          set "PATH=%VSINSTALL%\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin;%VSINSTALL%\Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja;%PATH%"
          "%ProgramFiles%\Git\bin\bash.exe" tools/ci.sh .retroplug-sdk build-ci

      - uses: actions/upload-artifact@v7
        with:
          name: smsggdj-pack-${{ matrix.platform }}
          path: build-ci/packs/*.rppack
          if-no-files-found: error

  # On every run it gathers the release's file and notes (the release-files artifact); on a v* tag it creates the
  # release from them. It holds no secret; its token is this run's own.
  release:
    needs: pack
    runs-on: ubuntu-24.04
    permissions:
      contents: write
    env:
      GH_TOKEN: ${{ github.token }}
    steps:
      - uses: actions/checkout@v7

      - uses: actions/download-artifact@v8
        with:
          name: smsggdj-pack-linux-x64
          path: pack-in

      - name: Gather the file and write the notes
        shell: bash
        run: |
          set -euo pipefail
          version="$(jq -r .version pack.json)"
          if [ "${GITHUB_REF_TYPE}" = tag ] && [ "${GITHUB_REF_NAME}" != "v$version" ]; then
            echo "::error::the tag ${GITHUB_REF_NAME} is not v$version (pack.json's version)"
            exit 1
          fi
          [ "$(find pack-in -name '*.rppack' | wc -l)" = 1 ] || { echo "::error::expected one .rppack" >&2; exit 1; }
          mkdir out
          cp "pack-in/smsggdj-$version.rppack" out/
          api="$(unzip -p "out/smsggdj-$version.rppack" pack.json | jq -r .apiLevel)"
          sdk="$(jq -r .commit sdk.json)"
          mesen="$(jq -r .version mesen.json)"
          {
            echo "smsggdj $version: the smsggdj pack for RetroPlug (Master System and Game Gear)."
            echo
            echo "- Licence: MIT"
            echo "- \`smsggdj-$version.rppack\` is TypeScript only (one archive for every platform), RetroPlug API"
            echo "  level $api, built against the RetroPlug SDK at commit \`$sdk\` and tested on Mesen $mesen on"
            echo "  all four platforms. It needs the Mesen pack: \`retroplug-cli pack install smsggdj\` installs both,"
            echo "  and RetroPlug offers it when an smsggdj ROM is opened."
            echo "- It carries no ROM: smsggdj is little-scale's, from"
            echo "  https://github.com/little-scale/smsggdj/releases."
            echo "- RetroPlug's pack support is in RetroPlug's development branch and not in a RetroPlug release yet."
            echo
            echo "SHA-256:"
            echo
            echo '```'
            (cd out && sha256sum -- *)
            echo '```'
          } > notes.md
          cat notes.md

      - name: Create the release
        if: startsWith(github.ref, 'refs/tags/v')
        shell: bash
        run: |
          version="$(jq -r .version pack.json)"
          gh release create "v$version" out/* --verify-tag --repo "$GITHUB_REPOSITORY" \
            --title "smsggdj $version" --notes-file notes.md

      - name: Keep the files
        if: ${{ !startsWith(github.ref, 'refs/tags/v') }}
        uses: actions/upload-artifact@v7
        with:
          name: release-files
          path: |
            out/
            notes.md
          if-no-files-found: error
```

- [ ] **Verify** locally: read the file against Mesen's `packages/mesen/.github/workflows/ci.yml` (the Windows step and
  the matrix are its, verbatim); `node -e` with no YAML parser is not a check, so CI is the check, at PC1.
- [ ] **Commit:** `ci: build and test the pack on four platforms, and release it from a v* tag`

### Task 5: the repo goes public, CI, the release (controller)

- [ ] **PC1**: `gh repo create tommitytom/RetroPlug-smsggdj --public --description "smsggdj's pack for RetroPlug:
  Master System and Game Gear songs, battery and DAW sync"`; `git -C $C remote add origin
  https://github.com/tommitytom/RetroPlug-smsggdj.git`; `git -C $C push -u origin main`. Watch `gh run list -R
  tommitytom/RetroPlug-smsggdj`: `pack` green on all four legs and `release` green. A 403 at `Fetch the pinned SDK`
  means the token cannot read RetroPlug's artifacts (Mesen's default token has always read them); stop and ask the
  user for the `RETROPLUG_SDK_TOKEN` secret.
- [ ] **A red leg** (see "A platform failure" in the decisions): read its log, root-cause it, and fix it in a task of
  its own (a cart commit pushed to `main`, or a RetroPlug commit, after which the cart's `sdk.json` moves to that
  commit's green run); re-run until all four and `release` are green. Record each finding in
  `.superpowers/part6/c2-controller-notes.md`.
- [ ] **The gathered files**: `gh run download <run> -R tommitytom/RetroPlug-smsggdj -n release-files -D
  .superpowers/part6/c2-release-files`: `out/smsggdj-0.1.0.rppack` and `notes.md`; `node
  /workspaces/retroplug-packs/tools/fields.mjs` on the archive prints the `requires` and `romRules` of Task 1.
- [ ] **PC2**: `git -C $C tag v0.1.0 && git -C $C push origin v0.1.0`; the tag's run green on four legs and `release`;
  `gh release view v0.1.0 -R tommitytom/RetroPlug-smsggdj --json assets` lists `smsggdj-0.1.0.rppack` alone.
- [ ] **Installed from its file** (this tree's CLI, a fresh home, no index): download the asset with `curl -fsSL`
  (public, no token) into `.superpowers/part6/c2-v010/`, then with `RETROPLUG_PACKS_DIR`, `RETROPLUG_PACKS_CACHE_DIR`
  and `RETROPLUG_USER_CONFIG_DIR` under `.superpowers/part6/c2-v010/home`: `build/bin/retroplug-cli pack install
  .superpowers/part6/c2-v010/smsggdj-0.1.0.rppack` prints `smsggdj 0.1.0 installed`, and `pack list` shows smsggdj
  loaded.
- [ ] **Record** the runs (branch `main`, tag `v0.1.0`), the tag's commit `<T>` and the asset's SHA-256 and size in
  `.superpowers/part6/gate-c2-ci.txt`.

### Task 6: the index entry (controller)

**Files** (in `/workspaces/retroplug-packs`, on a new branch `add-smsggdj-0.1.0` from `origin/main`): create
`packs/smsggdj.json`.

- [ ] `git -C /workspaces/retroplug-packs fetch -q && git -C /workspaces/retroplug-packs switch -c add-smsggdj-0.1.0
  origin/main` (its working tree is clean first; nothing of the user's is there).
- [ ] **`packs/smsggdj.json`** (`<sha256>` and `<size>` the release asset's, from Task 5; the four archives identical):

```json
{
  "id": "smsggdj",
  "name": "smsggdj",
  "description": "Master System and Game Gear music tracker by little-scale: its songs and battery in the Songs menu, and DAW transport sync",
  "license": "MIT",
  "source": "https://github.com/tommitytom/RetroPlug-smsggdj",
  "versions": [
    {
      "version": "0.1.0",
      "apiLevel": 5,
      "requires": { "platforms": ["sms", "gg"], "packs": [] },
      "romRules": [{ "extensions": [".sms", ".gg"], "find": { "text": "SMSGGDJ", "within": [0, 32768] } }],
      "archives": {
        "linux-x64": { "url": "https://github.com/tommitytom/RetroPlug-smsggdj/releases/download/v0.1.0/smsggdj-0.1.0.rppack", "sha256": "<sha256>", "size": <size> },
        "linux-arm64": { "url": "<the same>", "sha256": "<sha256>", "size": <size> },
        "macos-universal": { "url": "<the same>", "sha256": "<sha256>", "size": <size> },
        "windows-x64": { "url": "<the same>", "sha256": "<sha256>", "size": <size> }
      }
    }
  ]
}
```

  Written with the Write tool in the layout `packs/mesen.json` uses (one member per line, the URL spelled out four
  times). `requires` and `romRules` are exactly `fields.mjs`'s output; `provides` is absent (it holds platforms only,
  and smsggdj provides none).
- [ ] **Verify** (exit 0): `node tools/check.mjs <a checkout of origin/main's packs/> packs/` (the README's local form;
  it downloads the asset and holds the entry to its `pack.json`); the repo's own tests (`npm test` or `node --test`,
  as its README says) unchanged and green.
- [ ] **PI**: commit `smsggdj 0.1.0: RetroPlug API level 5` (no attribution); `git push -u origin add-smsggdj-0.1.0`;
  `gh pr create -R tommitytom/retroplug-packs --title "smsggdj 0.1.0" --body "<what it adds; the release URL; the
  check's local run>"` (no "Generated with" line); wait for `check` green on both Node versions; `gh pr merge <n> -R
  tommitytom/retroplug-packs --merge`; wait for `publish.yml` green; then
  `curl -fsSL https://tommitytom.github.io/retroplug-packs/index.json` lists `smsggdj`.
- [ ] **The live index, locally** (this tree's CLI, a fresh home, the built-in index URL and key, no bundled packs):
  `pack search smsggdj` lists it; `pack for-rom $C/test/roms/smsggdj_v0_45.sms` prints `smsggdj matches ... as its
  cart`, then the set lines `  mesen 0.2.0 ...` and `  smsggdj 0.1.0 ...` and `  install: retroplug-cli pack install
  smsggdj`; `pack install smsggdj --yes` prints `installing smsggdj needs:`, `mesen 0.2.0 installed` and
  `smsggdj 0.1.0 installed`; `pack list` shows both loaded. Record the PR, its merge and the publish run in
  `gate-c2-ci.txt`.

### Task 7: the Reaper legs build the pack from the cart repo, and RetroPlug pins it (RetroPlug)

**Files:** create `.github/downstream/smsggdj.json`, `tools/smsggdj-pack.sh`, `resources/roms/LICENSE-smsggdj`; modify
`tools/author-sms-rplg.js`, `package.json` (`reaper:sms-sync`, `reaper:sms-sync-author`, `reaper:gg-sync`,
`reaper:gg-sync-author`), `tools/run-reaper-suite.sh`.

- [ ] **`.github/downstream/smsggdj.json`** (`<T>` from Task 5, the full hash):

```json
{
  "repo": "tommitytom/RetroPlug-smsggdj",
  "commit": "<T>"
}
```

- [ ] **`resources/roms/LICENSE-smsggdj`**: `cp packages/mesen/test/roms/LICENSE-smsggdj resources/roms/` (a byte copy).
- [ ] **`tools/smsggdj-pack.sh`** (`chmod +x`; the text rehearsed as `.superpowers/part6/c2-helper.sh`, without that
  copy's `RP_HELPER_REPO` override):

```bash
#!/usr/bin/env bash
# Builds smsggdj's RetroPlug pack (its own repo, tommitytom/RetroPlug-smsggdj) against the pack SDK this RetroPlug build
# stages, for the dev tools that load the cart's pack beside a binary of this tree: the Reaper sms-sync and gg-sync
# legs (reaper:sms-sync, reaper:gg-sync and their -author twins, run-reaper-suite.sh) and their fixture author,
# tools/author-sms-rplg.js. The repo is <checkout> if given, else $SMSGGDJ_REPO, else the commit
# .github/downstream/smsggdj.json pins (the one build.yml's smsggdj-downstream job tests), fetched into
# build/smsggdj-pack/src.
#
#   tools/smsggdj-pack.sh [<checkout>]
#
# Its last line of output is the pack's version folder, build/smsggdj-pack/build/packs/smsggdj/<version>, for
# RP_CART_PACKS; everything else goes to stderr. Needs CMake 3.27+, Ninja, Node, npm and, for the pinned commit, git.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out="$REPO/build/smsggdj-pack"
src="${1:-${SMSGGDJ_REPO:-}}"
if [ -z "$src" ]; then
	pin="$REPO/.github/downstream/smsggdj.json"
	url="https://github.com/$(node -p 'require(process.argv[1]).repo' "$pin").git"
	commit="$(node -p 'require(process.argv[1]).commit' "$pin")"
	src="$out/src"
	# Fetched once per pin: a folder already at the pinned commit is used as it is.
	if [ "$(git -C "$src" rev-parse HEAD 2>/dev/null || true)" != "$commit" ]; then
		rm -rf "$src"
		git init -q "$src" >&2
		git -C "$src" fetch -q --depth 1 "$url" "$commit" >&2
		git -C "$src" checkout -q FETCH_HEAD >&2
	fi
	echo "smsggdj-pack: $url at $commit" >&2
fi
src="$(cd "$src" && pwd)"
if [ ! -f "$src/pack.json" ] || [ ! -f "$src/tools/ci.sh" ]; then
	echo "smsggdj-pack: $src is not a checkout of smsggdj's pack repo (no pack.json and tools/ci.sh at its root)" >&2
	exit 2
fi
node "$REPO/scripts/cmake-build.js" retroplug-sdk >&2
archive="$(node -e 'const fs = require("fs"), p = require("path"), d = process.argv[1];
const a = fs.readdirSync(d).filter((f) => /^retroplug-sdk-.+\.tar\.gz$/.test(f));
if (a.length !== 1) {
  console.error("smsggdj-pack: expected one SDK archive in " + d + ", found " + a.length);
  process.exit(1);
}
console.log(p.join(d, a[0]));' "$REPO/build/sdk")"
platform="$(basename "$archive" .tar.gz)"
platform="${platform#retroplug-sdk-}"
# RetroPlug's own template copy of fetch-sdk.sh: with an archive it needs nothing of the cart's repo.
RETROPLUG_SDK_ARCHIVE="$archive" "$REPO/templates/pack/tools/fetch-sdk.sh" "$out/sdk" "$platform" >&2
# The pack's build folder is this script's own and is made afresh: a configure from another checkout's source refuses
# a cache it did not write.
rm -rf "$out/build"
cmake -S "$src" -B "$out/build" -G Ninja -DCMAKE_BUILD_TYPE=Release "-DRetroPlugSDK_DIR=$out/sdk/cmake" >&2
jobs="${NUMBER_OF_PROCESSORS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu)}"
cmake --build "$out/build" --target retroplug-smsggdj-pack -j "$jobs" >&2
echo "$out/build/packs/smsggdj/$(node -p 'require(process.argv[1]).version' "$src/pack.json")"
```

- [ ] **`tools/author-sms-rplg.js`**: the pack folder is `process.env.RP_CART_PACKS` (the variable the render already
  reads), not `cartPackDir("smsggdj", PACKS_BUILD)`; `cartPackDir`'s import and `PACKS_BUILD` go if nothing else uses
  them; an unset or empty variable, or a folder with no `pack.json`, is refused before anything resolves the path (an
  unset one would otherwise throw `path.resolve`'s TypeError), saying `RP_CART_PACKS names no built smsggdj pack:
  <value, or "(unset)">` and `build one:  RP_CART_PACKS="$(tools/smsggdj-pack.sh | tail -n 1)"`.
  The header's last paragraph (`:17-20`) says the pack is built from smsggdj's own repo by `tools/smsggdj-pack.sh`,
  and its folder handed over as `RP_CART_PACKS`; Mesen is staged beside the host (`retroplug-dev-packs`).
- [ ] **`package.json`**, the four scripts, each the same shape (shown for `reaper:sms-sync`; the `-author` twins and
  `gg-sync` keep their own tails, author argument and `REAPER_AUTHOR_STEM`): `node scripts/cmake-build.js retroplug-vst3
  retroplug-dev-packs && RP_CART_PACKS=\"$(tools/smsggdj-pack.sh | tail -n 1)\" && [ -f \"$RP_CART_PACKS/pack.json\" ]
  && export RP_CART_PACKS && node tools/author-sms-rplg.js && tools/run-reaper-render.sh examples/reaper/sms_sync.rpp
  build/sms.rplg.zip && tools/reaper-timing-analyze.py build/reaper-sms-sync.wav --drift`. pnpm runs a script under
  `sh` without pipefail, so the `pack.json` test is what stops a failed helper from running the leg with no pack.
  `retroplug-smsggdj-pack` leaves all four build lists.
- [ ] **`tools/run-reaper-suite.sh`**: `CART_PACKS[sms-sync]` and `[gg-sync]` (`:82-83`) go;
  `LEG_BROKEN[sms-sync]` and `LEG_BROKEN[gg-sync]` are set beside `params-vrc7`'s before the build block ("the smsggdj
  pack was not built (RP_SUITE_NO_BUILD=1)"); the build line (`:245`) loses `retroplug-smsggdj-pack`; after the
  BlipToaster block:

```bash
    # smsggdj's pack, from its repo (RetroPlug's pin, or SMSGGDJ_REPO), for sms-sync and gg-sync alone: without it those
    # two legs fail, not the suite.
    if SMS_PACK="$(tools/smsggdj-pack.sh 2>"$RESULTS_DIR/smsggdj-pack.log" | tail -n 1)" &&
        [ -f "$SMS_PACK/pack.json" ]; then
        CART_PACKS[sms-sync]="$SMS_PACK"
        CART_PACKS[gg-sync]="$SMS_PACK"
        unset 'LEG_BROKEN[sms-sync]' 'LEG_BROKEN[gg-sync]'
    else
        LEG_BROKEN[sms-sync]="the smsggdj pack did not build ($RESULTS_DIR/smsggdj-pack.log)"
        LEG_BROKEN[gg-sync]="${LEG_BROKEN[sms-sync]}"
    fi
```

  and the two author lines (`:260-262`), which today `exit 1` the whole suite on a failure, run with
  `RP_CART_PACKS="${CART_PACKS[sms-sync]:-}"` and only when `LEG_BROKEN[sms-sync]` is unset; a failure of either sets
  `LEG_BROKEN` for its own leg (`sms-sync` for the `.sms` author, `gg-sync` for the `.gg` one, naming its fixture log)
  instead of exiting, so a cart problem fails the cart's legs and the suite's others run. The usage header (`:15-16`),
  which says only `params-vrc7` fails under `RP_SUITE_NO_BUILD=1`, names `sms-sync` and `gg-sync` too.
- [ ] **Verify** (exit 0 each): `tools/smsggdj-pack.sh | tail -n 1` with no argument and no `SMSGGDJ_REPO` fetches `<T>`
  into `build/smsggdj-pack/src` (stderr names it) and names a folder holding `pack.json` and `js/protocol.js`; a second
  run fetches nothing; `tools/smsggdj-pack.sh /workspaces/RetroPlug-smsggdj | tail -n 1` the same from the local
  checkout; `mkdir -p /tmp/c2-nowhere && tools/smsggdj-pack.sh /tmp/c2-nowhere` exits 2 with its message;
  `RP_CART_PACKS="$(tools/smsggdj-pack.sh | tail -n 1)" node tools/author-sms-rplg.js` and the same with
  `resources/roms/smsggdj_v0_45.gg` each print `authored ...`, and with `RP_CART_PACKS=/nonexistent`, with it empty and
  with it unset each exit 1 with the refusal (no stack trace); `bash -n tools/run-reaper-suite.sh`. **The render,
  without its Python analyzer** (never run `tools/reaper-timing-analyze.py`): the `reaper:sms-sync` line up to and
  including `tools/run-reaper-render.sh examples/reaper/sms_sync.rpp build/sms.rplg.zip`, then
  `build/bin/retroplug-cli analyze-capture build/reaper-sms-sync.wav` reports a level above its floor (Reaper runs
  under the device guard through `reaper-env.sh`; kill only a pid you started). If Reaper cannot run here, say so in
  the report and stop at the author.
- [ ] **Commit:** `tools: the smsggdj pack for the Reaper sync legs is built from its repo, at the commit RetroPlug
  pins`

### Task 8: `packages/smsggdj` leaves RetroPlug (RetroPlug)

**Files:** delete `packages/smsggdj/`, `packages/retroplug/scripts/gen-smsggdj-symbols.mjs`; modify `CMakeLists.txt`,
`packages/native/CMakeLists.txt`, `package.json`, `packages/retroplug/package.json`, `pnpm-lock.yaml`,
`packages/retroplug/README.md`, `packages/retroplug/scripts/cart-tests.json`,
`packages/retroplug/test/source-literals/{no-cart-literals.test.ts,cart-scan.mjs}`,
`packages/retroplug/test/script/shared-modules.test.ts`, `tools/check-contract-types.mjs`, `tools/run-cli-ts-tests.sh`,
`.github/workflows/build.yml` (two comments only), the comments listed below, and the doc links `check:docs` reports.

- [ ] **First**: `git diff --stat <P> HEAD -- packages/smsggdj` prints nothing (nothing changed here after Task 1's
  copy). If it does, port the change to the cart repo first.
- [ ] **The package**: `git rm -r packages/smsggdj` (its untracked `test/sdk/` and `node_modules/` go with `rm -rf
  packages/smsggdj` after); `git rm packages/retroplug/scripts/gen-smsggdj-symbols.mjs`.
- [ ] **The build**:
  - `CMakeLists.txt:403`: `set(_rp_cart_packages risa)`; `:420-422` the comment names risa alone and adds
    "smsggdj's pack is its own repo's since part 6c-2 (tommitytom/RetroPlug-smsggdj)"; `:423`
    `retroplug_pack(smsggdj TS_HALVES)` goes.
  - `packages/native/CMakeLists.txt:295`: the list loses `retroplug-smsggdj-pack`.
  - `package.json`: `:23` `smsggdj:gen-symbols` goes; `:29` (`test:cli-ts`) loses `retroplug-smsggdj-pack`; `:30`
    (`test:cli-ts:packs`) loses `retroplug-smsggdj-pack` and `retroplug-smsggdj-pack-archive`.
  - `packages/retroplug/package.json:32`: the `@retroplug/smsggdj` devDependency goes; `pnpm install`; `pnpm-lock.yaml`
    loses the importer and the link (stage it).
- [ ] **`tools/run-cli-ts-tests.sh`**: section 9d (`:1097-1117`) goes whole; `:25` names `packages/mesen/test/cli` alone
  and adds "smsggdj's tests run in its own repo's CI and in build.yml's smsggdj-downstream"; `:1041`'s "smsggdj's own
  tests are 9d's" becomes "smsggdj's own tests are its repo's". 9d was `cart_path`'s only caller, so `cart_path`,
  `CART_PRODUCT` and their comment (`:62-66`) go, and the header's sentence at `:21` that names `cart_path` says a
  cart's leg puts its pack on its own path (risa's runs on its in-tree pack until 6d); `bash -n` and the suite hold it.
- [ ] **`cart-tests.json`**: `carts.smsggdj` goes whole; `packages/retroplug/test-native/author-sms-rplg.ts` joins
  `mentions` (sorted as the list is).
- [ ] **`no-cart-literals.test.ts`**: the two smsggdj imports (`:25`, `:27`) go; `CART_PACKS` and `CART_APPS` lose
  `smsggdj`; `DEPARTED_CARTS` gains `smsggdj: ["smsggdj", "sms-sync"]`, and its doc comment adds "smsggdj's pack is its
  own public repo's since part 6c-2". `:86`'s comment ("A few packages' nodes are named for a console instead
  (smsggdj's rp.smsggdj.sync)") is stale since 6a-1's rename: it says the departed carts' prefixes are guarded through
  `DEPARTED_CARTS`.
- [ ] **`cart-scan.mjs:3-5`**: "smsggdj's tests left the shell in 6c-1 and its package in 6c-2, for its own repo
  (`test/cli`, `test/parity`)", in place of "its entry keeps the Reaper author's files until 6c-2". Its rules and the
  probe stay.
- [ ] **`shared-modules.test.ts:142`**: the smsggdj line goes.
- [ ] **`tools/check-contract-types.mjs`**: `:13-14` and `:65` go (and `sources()` with its imports if nothing else
  calls it). The header says smsggdj's `ts/` is typechecked by its repo's `tools/ci.sh`, which `smsggdj-downstream`
  runs against each run's SDK; the protocol half's node API is still proven here by `ts-fixture/protocol`.
- [ ] **`build.yml:142` and `:151`**: the two comments stop naming smsggdj's pack tests (the first: "The render legs
  compare WAV hashes and parity digests ..."; the second ends at "a cart's pack on the path of the cases that boot
  it"). No step changes in this task.
- [ ] **Comments naming `packages/smsggdj/test/...`** now name "smsggdj's repo (`test/cli/<file>`)" or
  "(`test/parity/<file>`)": `test-native/app-song-recents-trackfix.test.ts:3`, `test-native/parity/cartScenes.ts:2`,
  `test-native/render-baseline.test.ts:20`, `test-native/render-cases.ts:13`, `test-native/render-chunks.test.ts:21`,
  `test-ui/recent-trackfix.test.ts:4`, `test-ui/working-song-trackfix.test.ts:4`, `test/_cartPacks.ts:3`,
  `test/menu/recorded-trees-carts.test.ts:7`, `test/menu/recorded-trees.test.ts:11`,
  `test/script/build-pack-halves-carts.test.ts:4`, `test/systems/store-role-union.test.ts:18`,
  `test/tracker/working-song-fuzz-trackfix.test.ts:8` (all under `packages/retroplug/`);
  `packages/retroplug/README.md:47` drops `@retroplug/smsggdj`.
- [ ] **Doc links**: `pnpm check:docs` names every link into the deleted folder; each becomes a link to the same file
  in the public repo (`https://github.com/tommitytom/RetroPlug-smsggdj/blob/main/<path>`). Known:
  `spec/00-overview.md:105`, `spec/04-roles-protocol-nodes.md:192, :587, :590`, `spec/06-build-test.md:1472`. (The
  prose around them is Task 11's.)
- [ ] **The grep gate** prints nothing (`cart-scan.mjs` keeps `@retroplug/smsggdj` on purpose; spec/ and docs/ are
  Task 11's and the plans'):

```bash
git grep -n -E 'packages/smsggdj|@retroplug/smsggdj|retroplug-smsggdj-pack|cart_path smsggdj|gen-smsggdj-symbols|smsggdj:gen-symbols' \
	-- ':!docs' ':!spec' ':!pnpm-lock.yaml' ':!packages/retroplug/test/source-literals/cart-scan.mjs'
```

- [ ] **Stale build outputs out of the way** first, so a local run cannot pass on a pack CI could not build: `mkdir -p
  .superpowers/part6/c2-stale && mv build/packs/smsggdj build/packs/smsggdj-0.1.0.rppack .superpowers/part6/c2-stale/`
  (whichever exist; never `rm -rf build`).
- [ ] **Verify** (exit 0 each): `./build.sh`; `pnpm typecheck`; `pnpm check:boundaries`; `pnpm check:docs`;
  `pnpm test`; `pnpm test source-literals`; `pnpm test:native`; `pnpm test:native:packs`; `pnpm test:ui`;
  `pnpm test:ui:packs`; `pnpm test:cli-ts`; `pnpm test:cli-ts:packs`.
- [ ] **Commit:** `smsggdj: the package leaves for its own repo; nothing here builds or reads it`

### Task 9: `smsggdj-downstream`, and the pin's rule (RetroPlug)

**Files:** modify `.github/workflows/build.yml`, `AGENTS.md`.

- [ ] **`mesen-downstream`** gains, after its `Mesen, out of tree, against this run's SDK` step:

```yaml
      # The Mesen pack this run's packages/mesen builds, for smsggdj-downstream: a cart's goldens ride the Mesen its
      # RetroPlug commit points at, not the release its own repo pins.
      - uses: actions/upload-artifact@v7
        with:
          name: mesen-downstream-pack
          path: ${{ runner.temp }}/mesen-build/packs/mesen-*.rppack
          if-no-files-found: error
          retention-days: 1
```

- [ ] **The new job**, after `mesen-downstream`:

```yaml
  # smsggdj's pack, from its own repo at the commit .github/downstream/smsggdj.json pins, built and tested by its own
  # tools/ci.sh against this run's SDK and the Mesen pack mesen-downstream built, with its goldens exact: a RetroPlug
  # change that breaks the cart, or moves its audio, fails here (AGENTS.md says how the pin moves). A failed
  # mesen-downstream skips this job rather than failing it: the run is red either way, but its cart result is missing.
  smsggdj-downstream:
    needs: [linux, mesen-downstream]
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v7
        with:
          submodules: false

      - name: Read the pin
        id: pin
        run: |
          echo "repo=$(jq -r .repo .github/downstream/smsggdj.json)" >> "$GITHUB_OUTPUT"
          echo "commit=$(jq -r .commit .github/downstream/smsggdj.json)" >> "$GITHUB_OUTPUT"

      - uses: actions/checkout@v7
        with:
          repository: ${{ steps.pin.outputs.repo }}
          ref: ${{ steps.pin.outputs.commit }}
          path: smsggdj

      - name: Install build tools (and the CLI's libasound, libffi)
        run: |
          sudo apt-get update -qq
          sudo apt-get install -yqq --no-install-recommends cmake ninja-build libasound2t64 libffi8

      - uses: actions/setup-node@v6
        with:
          node-version: 22

      - uses: actions/download-artifact@v6
        with:
          name: retroplug-sdk-linux-x64
          path: ${{ runner.temp }}/sdk-archive

      - uses: actions/download-artifact@v6
        with:
          name: mesen-downstream-pack
          path: ${{ runner.temp }}/mesen-archive

      - name: smsggdj, at its pin, against this run's SDK and Mesen
        env:
          RETROPLUG_SDK_ARCHIVE: ${{ runner.temp }}/sdk-archive/retroplug-sdk-linux-x64.tar.gz
          RP_PARITY_REQUIRE_TARGET: "1"
          RP_RENDER_GOLDEN_REQUIRE_TARGET: "1"
        run: |
          set -euo pipefail
          # The archive unpacked as the version folder --pack takes: <tmp>/mesen/<version>.
          archive="$(ls "$RUNNER_TEMP"/mesen-archive/mesen-*.rppack)"
          unpacked="$RUNNER_TEMP/mesen-unpacked"
          mkdir -p "$unpacked"
          (cd "$unpacked" && cmake -E tar xf "$archive")
          version="$(jq -r .version "$unpacked/pack.json")"
          mkdir -p "$RUNNER_TEMP/mesen"
          mv "$unpacked" "$RUNNER_TEMP/mesen/$version"
          smsggdj/tools/fetch-sdk.sh "$RUNNER_TEMP/retroplug-sdk" linux-x64
          RETROPLUG_MESEN_PACK="$RUNNER_TEMP/mesen/$version" \
            smsggdj/tools/ci.sh "$RUNNER_TEMP/retroplug-sdk" "$RUNNER_TEMP/smsggdj-build"
```

  (`download-artifact@v6` is the version this file's other downloads use; the Mesen archive's name comes from
  `packages/mesen/tools/ci.sh`'s last `cmake -P` line, `mesen-<version>.rppack`.)
- [ ] **`AGENTS.md`**, after the Mesen submodule rule (one bullet; the file stays under 200 lines):

```markdown
- **`.github/downstream/<cart>.json` pins the commit of a public cart's repo that `build.yml`'s `<cart>-downstream`
  job builds** (smsggdj's today): bump it as a submodule pointer is, only to a commit whose own CI is green; a RetroPlug
  change that moves a cart's goldens points it at a cart branch re-recorded against that change, which merges once
  RetroPlug's run is green ([The pack SDK](spec/06-build-test.md#the-pack-sdk)).
```

- [ ] **Verify** (exit 0 each): `node -e` parse of the pin (`require("./.github/downstream/smsggdj.json")` has `repo`
  and a 40-hex `commit`); a by-hand run of the new step's script on this machine, with `RUNNER_TEMP` a scratch folder
  under `.superpowers/part6/c2-t9/`, the SDK archive `build/sdk/retroplug-sdk-linux-x64.tar.gz` copied to
  `sdk-archive/`, the Mesen archive from `packages/mesen/tools/ci.sh .superpowers/part6/c2-t9/sdk
  .superpowers/part6/c2-t9/mesen-build` (that SDK folder fetched first with
  `RETROPLUG_SDK_ARCHIVE=build/sdk/retroplug-sdk-linux-x64.tar.gz packages/mesen/tools/fetch-sdk.sh
  .superpowers/part6/c2-t9/sdk`; built with `CC=gcc-13 CXX=g++-13 RP_PARITY_REQUIRE_TARGET=1`) copied to
  `mesen-archive/`, and `smsggdj/` a `git worktree`-free clone of
  `/workspaces/RetroPlug-smsggdj` at `<T>`: `ci: passed (linux-x64)`; `wc -l AGENTS.md` under 200;
  `pnpm check:docs`.
- [ ] **Commit:** `ci: smsggdj-downstream builds and tests the cart at its pin against each run's SDK and Mesen`

### Task 10: the live workflow resolves and installs the smsggdj set (RetroPlug)

**Files:** modify `.github/workflows/pack-index-live.yml`.

- [ ] **The header** (`:1-14`): the proof installs the smsggdj set (Mesen with it) from the index after resolving an
  smsggdj ROM to it, then plays NES on the installed Mesen and runs the cart's `roles` test on the installed pair; the
  rest of the header stands.
- [ ] **`env`**: `SMSGGDJ_TAG: v0.1.0` beside `MESEN_TAG`.
- [ ] **A checkout** after Mesen's:

```yaml
      - name: Check out smsggdj at the release tag
        uses: actions/checkout@v4
        with:
          repository: tommitytom/RetroPlug-smsggdj
          ref: ${{ env.SMSGGDJ_TAG }}
          path: smsggdj
```

- [ ] **The install step** (renamed `Search, resolve and install the smsggdj set from the live index`): after the NES
  `for-rom` check (kept), the `pack install mesen` lines become:

```bash
          # The cart's ROM before anything is installed: the cart's rule names smsggdj, with Mesen in its set (once
          # Mesen is installed, sms is provided and no set prints).
          sms_ver="${SMSGGDJ_TAG#v}"
          mesen_ver="${MESEN_TAG#v}"
          "$cli" pack for-rom smsggdj/test/roms/smsggdj_v0_45.sms | tee "$home/for-rom-sms.txt"
          # The cart's own block alone, from its head to its install line: Mesen's console block ("mesen opens ... as
          # sms") lists Mesen too, so a grep over the whole output would not prove the cart's set holds it.
          awk '/^smsggdj matches .* as its cart$/ { f = 1 } f { print } f && /^  install: / { exit }' \
            "$home/for-rom-sms.txt" > "$home/cart-block.txt"
          grep -q "smsggdj matches .* as its cart" "$home/cart-block.txt"
          grep -Eq "^  mesen $mesen_ver " "$home/cart-block.txt"
          grep -Eq "^  smsggdj $sms_ver " "$home/cart-block.txt"
          grep -qx "  install: retroplug-cli pack install smsggdj" "$home/cart-block.txt"
          # A set install from CI takes --yes (a non-TTY stdin without it is refused).
          "$cli" pack install smsggdj --yes | tee "$home/install.txt"
          grep -q "installing smsggdj needs:" "$home/install.txt"
          grep -q "mesen $mesen_ver installed" "$home/install.txt"
          grep -q "smsggdj $sms_ver installed" "$home/install.txt"
          "$cli" pack list | tee "$home/list.txt"
          grep -i mesen "$home/list.txt" | grep -qi loaded
          grep -i smsggdj "$home/list.txt" | grep -qi loaded
```

- [ ] **A last step**, after `app-play-nes`:

```yaml
      - name: smsggdj's roles on the installed pair (the cart's own test)
        working-directory: smsggdj
        run: |
          exe=""
          if [ "${{ matrix.platform }}" = windows-x64 ]; then exe=".exe"; fi
          # No --pack: smsggdj and Mesen are the ones the set install put in RETROPLUG_PACKS_DIR.
          "$RUNNER_TEMP/sdk/bin/retroplug-cli$exe" test test/cli roles --out "$RUNNER_TEMP/roles-out" \
            --fail-on-skip -- --roms test/roms
```

- [ ] **Verify**: the install step's new lines by hand on this machine (Task 6's local live check is that run; repeat
  it with `$C` as `smsggdj/`), then the roles step: from `$C`, with the fresh home Task 6 installed into and no
  `--pack`, `build/bin/retroplug-cli test test/cli roles --out <scratch> --fail-on-skip -- --roms test/roms` passes.
  The workflow itself is checked at PR1 (its push runs it).
- [ ] **Commit:** `ci: the live proof resolves an smsggdj ROM to its set and installs it with --yes`

### Task 11: docs (RetroPlug)

**Files:** `spec/00`, `02`, `04`, `06`, `07`, `08`, `13`, `14`, `README.md`, `docs/downloadable-packs-part6-design.md`.

- [ ] **spec/00** (`:105`): the carts row loses `packages/smsggdj/`; after the table, one sentence: smsggdj's pack
  (the `sms-sync` role, its catalogs and node) is a public pack in its own repo (link), in the pack index.
- [ ] **spec/02** (`:1834`, `:1840`): `build/packs/smsggdj/0.1.0` goes; risa's in-tree pack is built this way, and
  smsggdj's the same way out of tree in its own repo.
- [ ] **spec/04**: the links Task 8 repointed keep their sentences; `:191-192` says `sms-sync` is in smsggdj's pack
  (its repo).
- [ ] **spec/06**:
  - `:65` and `:214` name `retroplug-mesen-pack` and `retroplug-risa-pack(-archive)` as the examples; `:75` the
    `retroplug-cli-packs` row depends on the Mesen and risa packs.
  - `:800` and `:864`: an example that named `@retroplug/smsggdj/...` names a risa or trackfix one.
  - `:1192-1198` (the cart-tests data rule): smsggdj's entry is gone; the Reaper author is a `mentions` file.
  - `:1278-1281` and `:1470-1474`: `sync-sms` and the render baseline are smsggdj's repo's (`test/parity`), proved
    in RetroPlug by `smsggdj-downstream`.
  - `:1365`: the Mesen-goldens sentence no longer says the SDK's CLI gives an smsggdj ROM `sms-sync` (it links no cart).
  - `:1521-1531` ("What still loads Mesen"): risa alone in this tree; smsggdj's 23 files run in its repo's CI (four
    platforms) and in `smsggdj-downstream`; the interim platform gap is closed.
  - `:1638` (`test:cli-ts:packs`): section 9d is gone.
  - `:1653`: `sms-sync` and `gg-sync` build their pack with `tools/smsggdj-pack.sh`.
  - After the `mesen-downstream` paragraph (`:500-506`) and before **A private cart**, a new paragraph, **A public
    cart**: its repo holds the pack at the root (smsggdj's, `tommitytom/RetroPlug-smsggdj`, is the one today), built
    and tested by its own CI on all four platforms against the SDK `sdk.json` pins and the Mesen release `mesen.json`
    pins, and released from a `v*` tag as one archive the index lists under every platform. `mesen.json` is `{ repo,
    version, sha256: { <platform>: <hex> } }` (the index's hashes), fetched with no token by the cart's
    `tools/fetch-mesen.sh`. RetroPlug pins the cart's commit in `.github/downstream/<cart>.json` (`{ repo, commit }`),
    and `<cart>-downstream` runs the cart's `tools/ci.sh` against the run's SDK and the Mesen `mesen-downstream` built
    (`RETROPLUG_MESEN_PACK`), with the goldens exact; the dev tools that need the pack build it with
    `tools/<cart>-pack.sh`, from that pin or a local checkout. The pin moves as AGENTS.md says. Then the private
    cart's paragraph begins "A cart whose repo is private ..." unchanged.
  - Already stale, fixed here: `:1628` (the `test:plugin` row) says `ProtocolNodes.test.cpp` covers "risa and smsggdj
    sync", and that file has no smsggdj case: it says "risa sync" (read the file to confirm before the edit).
  - No spec sentence keeps `packages/smsggdj`, `@retroplug/smsggdj` or `retroplug-smsggdj-pack`, even as history: the
    gate's grep (Task 12) covers spec/; a sentence about what was there names "smsggdj's former in-tree package".
- [ ] **spec/07**:
  - The Part 6 entry (`:207-219`): 6c is built (smsggdj's pack is a public pack in its own repo, in the index at 0.1.0,
    `smsggdj-downstream` in `build.yml`, the live workflow's first cart-rule and set-install check); risa (6d) is next.
  - `BlipToaster's README says its RetroPlug features are unreleased` becomes `The cart repos say RetroPlug's pack
    support is unreleased` (checklist line and entry): BlipToaster's README and release notes, and smsggdj's README
    and release notes, each lose the note in a commit there after the first RetroPlug release that carries it. The
    checklist line at `:23` links the entry by `#fragment`, which `check:docs` does not check: its fragment changes
    with the heading (`#the-cart-repos-say-retroplugs-pack-support-is-unreleased`).
  - `smsggdj's Save after a reboot cut off its own save` (`:249-253`): the fix is in smsggdj's repo (its catalog's
    `isBatteryBusy`, with a test in its `test/cli`), released as a new version and indexed; "moves with the cart in
    6c-2" goes.
  - A new entry under "Package split", with its checklist line, **smsggdj's fuzz takes an append for a write-back**:
    its `working-song-fuzz` accepts a host Save of a clean tracked song that appends (`replaced: false`) where it
    should replace the song's slot, so a lost tracking (as a dead `isPlaybackDrift` causes) passes it; the
    deterministic working-song cases hold drift today; an invariant that such a Save replaces its slot would let the
    fuzz hold it too. (The correction at the end of `.superpowers/part6/c1-controller-notes.md`.)
  - A new entry under "Package split", with its checklist line, **The pack template has no `.gitattributes`**:
    `templates/pack/` (and so every `pack new` scaffold) and the approach-c fixture ship `tools/*.sh` with no
    `*.sh text eol=lf`, so a scaffolded repo's Windows CI checks them out CRLF and bash fails at their first line, as
    Mesen's did before its `44c6883` and as smsggdj's repo avoids with its own file; the template gains Mesen's lines
    (and `pack new` copies them), with a test that the scaffold carries them.
  - The Node addon entry (`:489`): its proof needs a cart pack the addon can reach: smsggdj's, built by
    `tools/smsggdj-pack.sh`, or risa's in-tree one.
  - `:660-661` and `:858`: the kernel-name and in-process-render lists name smsggdj's tests in its repo.
  - "The Windows Reaper wrappers and the cart packs": the ps1 `sms-sync` and `gg-sync` authors now need the pack too
    (`RP_CART_PACKS`), so those two legs fail at their author on Windows until the wrapper builds it.
- [ ] **spec/08** (`:340`): `rp.smsggdj.sync` is not in the desktop bundle (no product carries a cart since 6a-3b):
  the sentence names the types the bundle does label, read from `packages/retroplug/src/generated/` after the build.
- [ ] **spec/13** (`:18`, `:62-73`): the smsggdj entry's code is its repo's (`ts/smsSync.ts`, `smsggdjSongCatalog.ts`,
  `smsggdjAssetCatalog.ts`), its "Prove a change" is the cart's `tools/ci.sh` (or `dsp-sms-sync-drift` alone from its
  repo) and `smsggdj-downstream` here, then `pnpm reaper:sms-sync` / `reaper:gg-sync`; `:69`'s stale core path names
  `packages/mesen`.
- [ ] **spec/14** (`:22-24`, `:31-34`, `:231-237`): the sync legs build the pack with `tools/smsggdj-pack.sh` (the
  pinned commit, or `SMSGGDJ_REPO`), and without it the two legs fail alone; the helper fetches the SDK's esbuild
  with npm and rebuilds the pack on every call, so these legs need GitHub (for the pinned commit) and the npm
  registry; section 9d is gone, smsggdj's tests are its repo's.
- [ ] **README.md**: after the cart table (`:144-150`), "smsggdj's support is a pack (`smsggdj`) from the pack index:
  RetroPlug offers it when an smsggdj ROM is opened, or `retroplug-cli pack install smsggdj`."
- [ ] **The design doc**: the status line says 6c-2 is built; section 7 gains a "*Built (6c-2):*" paragraph after
  6c-1's: the public repo and its four-platform CI, `v0.1.0` released and indexed, `smsggdj-downstream`, the pin file
  and its AGENTS.md rule, the live workflow's set install, `tools/smsggdj-pack.sh` and `LICENSE-smsggdj`, the package
  deleted, the ten type annotations the tests needed, and that the interim platform gap is closed. Section 9's 6c line
  and section 10 stay (risa's licence and risa's index PR remain).
- [ ] **Verify** (exit 0): `pnpm check:docs`; `awk 'length > 120'` over each edited file prints nothing in a line this
  task touched; no em dash in an added line (`git diff -U0 | grep '^+' | grep -cP '\x{2014}'` is 0).
- [ ] **Commit:** `docs: part 6c-2 is built: smsggdj's pack is a public pack in its own repo and the index`

### Task 12: the gate (controller)

- [ ] Write `.superpowers/part6/gate-c2.sh` (below) and run it; every line of `gate-c2-local.txt` starts with `0`. A
  non-zero line is fixed in a task of its own before PR1.

```bash
#!/usr/bin/env bash
# Gate C6-2's local verify set: each command's exit code into gate-c2-local.txt, logs beside it.
cd /workspaces/cuttlefish
S=.superpowers/part6
out=$S/gate-c2-local.txt
logs=$S/gate-c2-logs
sdk=$S/sdk-gatec2
mkdir -p "$logs"
echo "Gate C6-2 local, $(date -u +%FT%TZ), RetroPlug $(git rev-parse --short HEAD)" > "$out"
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
run cli-ts env RP_RENDER_GOLDEN_REQUIRE_TARGET=1 RP_PARITY_REQUIRE_TARGET=1 pnpm test:cli-ts
run cli-ts-packs env RP_RENDER_GOLDEN_REQUIRE_TARGET=1 RP_PARITY_REQUIRE_TARGET=1 pnpm test:cli-ts:packs
run node pnpm test:node
run sdl-smoke pnpm sdl:smoke
# The package is gone and nothing outside docs/ (the plans and designs) names it or its targets, spec/ included.
run no-sm-package test ! -e packages/smsggdj
run no-sm-refs bash -c '! git grep -n -E \
	"packages/smsggdj|@retroplug/smsggdj|retroplug-smsggdj-pack|cart_path smsggdj|gen-smsggdj-symbols|smsggdj:gen-symbols" \
	-- ":!docs" ":!pnpm-lock.yaml" ":!packages/retroplug/test/source-literals/cart-scan.mjs"'
run pin node -e 'const p = require("./.github/downstream/smsggdj.json");
if (p.repo !== "tommitytom/RetroPlug-smsggdj" || !/^[0-9a-f]{40}$/.test(p.commit)) process.exit(1)'
# The cart at its pin, three ways: on this tree's SDK and this tree's Mesen (what smsggdj-downstream does), on this
# tree's SDK and the Mesen release its mesen.json pins (its own CI's Mesen), and on the SDK its sdk.json pins.
run sdk cmake --build build --target retroplug-sdk -j"$(nproc)"
sm=$S/gatec2-smsggdj
rm -rf "$sm"
run sm-clone bash -c 'git clone -q https://github.com/tommitytom/RetroPlug-smsggdj.git "$0" &&
	git -C "$0" checkout -q "$(node -p "require(\"./.github/downstream/smsggdj.json\").commit")"' "$sm"
rm -rf "$sdk"
run sm-sdk env RETROPLUG_SDK_ARCHIVE="$PWD/build/sdk/retroplug-sdk-linux-x64.tar.gz" "$sm/tools/fetch-sdk.sh" "$sdk"
run mesen-downstream env CC=gcc-13 CXX=g++-13 RP_PARITY_REQUIRE_TARGET=1 \
	packages/mesen/tools/ci.sh "$sdk" $S/gatec2-mesen-build
mesen_ver="$(node -p 'require("./packages/mesen/pack.json").version')"
run sm-this-tree env RETROPLUG_MESEN_PACK="$PWD/$S/gatec2-mesen-build/packs/mesen/$mesen_ver" \
	RP_PARITY_REQUIRE_TARGET=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1 "$sm/tools/ci.sh" "$sdk" $S/gatec2-sm-build
run sm-pinned-mesen env RP_PARITY_REQUIRE_TARGET=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1 \
	"$sm/tools/ci.sh" "$sdk" $S/gatec2-sm-pinned-build
rm -rf $S/sdk-gatec2-pinned
run sm-pinned-sdk bash -c 'cd "$0" && tools/fetch-sdk.sh "$1"' "$sm" "$PWD/$S/sdk-gatec2-pinned"
run sm-pinned env RP_PARITY_REQUIRE_TARGET=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1 \
	"$sm/tools/ci.sh" $S/sdk-gatec2-pinned $S/gatec2-sm-pinned-sdk-build
run approach-c tools/fixtures/approach-c-pack/tools/ci.sh "$sdk" $S/gatec2-approach-c-build
# The dev helper the Reaper legs use builds the pack at the pin.
run sm-helper bash -c 'set -o pipefail; d="$(tools/smsggdj-pack.sh | tail -n 1)" && test -f "$d/js/protocol.js"'
# Every test file that left RetroPlug runs, with RetroPlug's case counts, in all three of the cart's ways.
run coverage node $S/c2-coverage.mjs <P> $S/c2-baseline.log \
	"$logs/sm-this-tree.log" "$logs/sm-pinned-mesen.log" "$logs/sm-pinned.log"
echo done >> "$out"
```

  (`<P>` written in as the full hash. `ci.sh`'s CLI runs print to the logs `run` captures, so the coverage check reads
  them.)

### Task 13: the coverage check on the cart's CI, and the push (controller)

- [ ] **The check** on the cart repo's own CI, where the tests now live: for each of the `v0.1.0` tag run's four `pack`
  legs, `gh run view --job <id> -R tommitytom/RetroPlug-smsggdj --log > .superpowers/part6/c2-ci-<platform>.log`,
  then `node .superpowers/part6/c2-coverage.mjs <P> .superpowers/part6/c2-baseline.log <the four logs>` from
  `/workspaces/cuttlefish` (it reads `<P>` with `git ls-tree`). Each prints `23 files, <n> cases, as RetroPlug ran
  them`. A file that did not run, or ran with fewer cases, stops the milestone. This closes 6c-1's interim gap: all of
  smsggdj's cases run on four platforms again.
- [ ] **PR1** (only after PI is published): `git push origin feature/modularize`; `gh workflow run build.yml -R
  tommitytom/RetroPlug --ref feature/modularize`; every job green, `smsggdj-downstream` among them; its log through
  `c2-coverage.mjs` as above (`23 files`). The push also runs `pack-index-live.yml` (its own file changed): green on
  all four platforms, with `smsggdj matches`, `smsggdj 0.1.0 installed` and the roles test's `PASS` in each leg's log.
  That push-triggered run starts before PR1's `build.yml` run finishes, so it takes an older green run's SDK: once
  PR1's `build.yml` run is green, always dispatch `gh workflow run pack-index-live.yml -R tommitytom/RetroPlug --ref
  feature/modularize` again, and check each leg's `SDK from build.yml run <id>` line names PR1's run (so a RetroPlug
  fix made during Task 5 is proven live too). Both runs green. Record every run id in `gate-c2-ci.txt`.
- [ ] **At the end**: the memory direction file and `MEMORY.md` say 6c is done;
  `.superpowers/part6/c2-controller-notes.md` holds anything found on the way.

## Gate C6-2

Every line of `gate-c2-local.txt` exits 0; the cart repo's CI green on `main` and on `v0.1.0` on all four legs, with
the release holding `smsggdj-0.1.0.rppack`; the index entry merged and published; RetroPlug's `build.yml` green on
PR1's tip, `smsggdj-downstream` included; `pack-index-live` green on all four platforms; the coverage check green on
the gate's three logs, the tag's four legs and `smsggdj-downstream`.

## Decisions for the controller to check

- **The cart repo's history starts at the copy** (no history filter). If the user wants RetroPlug's history of the
  package carried, that is a re-cut before PC1, never after (it would mean a force-push).
- **Four legs, one released archive** (the linux-x64 leg's). The other legs test their own builds of the same source.
- **The index entry's description** and the repo's description are this plan's words; the user may reword either
  (the entry by a new PR before or after merge; a published entry's description can change, its versions cannot).
- **`smsggdj-downstream` runs on the in-run Mesen**, so a Mesen change that moves smsggdj's audio fails it until the
  cart's goldens are re-recorded on a branch (AGENTS.md's rule).
- **The live workflow's `roles` test** is one cart file on the installed pair, the cheapest that boots both machines
  and the sync role; the full suite is the cart CI's.
- **RetroPlug keeps `resources/roms/smsggdj_v0_45.*`** for the Reaper legs, now beside `LICENSE-smsggdj`.

## 6c-2 additions (for `.superpowers/part6/implementer-rules.md`)

```markdown
## 6c-2 additions

- The cart's work happens in /workspaces/RetroPlug-smsggdj (branch main), RetroPlug's in /workspaces/cuttlefish. In
  the cart repo an implementer pushes nothing, tags nothing and creates no release; the controller does each. Its
  AGENTS.md binds there once Task 3 writes it.
- The cart repo commits its ROM fixtures (test/roms: the three smsggdj_v0_45 files and LICENSE-smsggdj), byte copies of
  RetroPlug-mesen's; no other binary is committed in either repo.
- A test in the cart's test/cli or test/parity imports only `retroplug-cli`, `pack:smsggdj/*` and its flat siblings;
  the cart's CI by hand (the plan's Global rules) is the verify for any change there. A golden is never re-recorded:
  a mismatch is a finding to report.
- RetroPlug's .github/workflows/build.yml is edited in Tasks 8 (two comments) and 9 only, pack-index-live.yml in Task
  10 only, and .github/downstream/smsggdj.json is written in Task 7 only, at the commit the plan names.
- Never run tools/reaper-timing-analyze.py or any Python: a Reaper render is checked with `retroplug-cli
  analyze-capture`.
- Every edit to a tracked file, in either repo, is made with the Edit or Write tool (the byte copies the plan names,
  `git archive` and `cp`, are the exceptions). Never `pkill`/`killall` by pattern.
```
