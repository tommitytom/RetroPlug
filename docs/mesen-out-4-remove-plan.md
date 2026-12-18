# Mesen out, part 4: removal, sdk-fixture and docs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** RetroPlug's tree, build, tests and CI name no pack: the `packages/mesen` submodule, the `dev` product list,
the dev-pack staging, the in-repo NES/SMS ROMs and the downstream CI jobs leave, a new `sdk-fixture` job proves on every
run that a pack built from the SDK alone loads and runs, and the docs speak of "a NES pack" (design sections 2.1 to 2.4,
2.6, 4.5 and 4.6 of [mesen-out-design.md](mesen-out-design.md)).

**Architecture:** Parts 1 to 3 (RetroPlug's test retargets, the Mesen repo's new tests, retroplug-packs' `packs-ci`)
land first and are green; this part only deletes and rewires. The order keeps every commit building and green: the
`sdk-fixture` job and the fixture-pack tiers arrive while Mesen is still mounted; then the `dev` list folds into
`desktop` (which stops configuring Mesen at all); then the CI jobs that `packs-ci` replaced leave; then the docs; then
the submodule, the lockfile entry, the ROMs and the last build references go; last, every comment and fixture name that
still says Mesen is reworded, and the gates run.

**Tech Stack:** CMake 3.27+ (Ninja), pnpm 10 workspace, Node 22 scripts (`.mjs`), TypeScript tests on txiki
(`retroplug-host`, `retroplug-ui-test`, `retroplug-cli`), Catch2, GitHub Actions, bash.

## Review amendments

Made by the plan review, after the user's decisions D2 and D3; each is applied where it says.

- **D2, the params legs are retargeted, not retired** (part 1's Task 18 points `params-autoload`, the renamed
  `params-vrc7`, and `reaper:win-params` at mGB's ROM file): Task 1 Step 4's precondition greps expect them; Task 6's
  spec/06, spec/12 and spec/14 edits say so (three params legs on Linux, `reaper:win-params` on Windows), and spec/07's
  "Windows Reaper wrappers" deletion gives the right reason.
- **D2, the NES and SMS legs are parked:** Task 6's spec/07 section adds the entry "A DAW harness in the SDK"
  (checklist line and detail entry), naming e337fdcac as where `n8-midi-timing`, `sms-sync` and `gg-sync` last existed;
  spec/14 points at it instead of at "work entries in the Mesen repo".
- **D3, a packs-ci run gates a change to what packs ride:** Task 6's AGENTS.md section adds the rule; it replaces the
  "risa by hand" rule, and AGENTS.md stays far under 200 lines.
- **Task 1's precondition** also checks the Mesen repo's `main` carries `tools/build-all-consoles.sh` (part 2's Task 8)
  and no longer says the pure tier first runs without Mesen in Task 4 (part 1's Task 21 already bundles it against
  `desktop`).
- **`n8-load` losing its default ROM** (Task 7 Step 6): every caller was checked (this tree's tools, scripts, docs and
  spec; the dev packs' repos; the hardware-lab notes): each passes a ROM or a read-only
  option, so none relied on the default. The step gains a failing test first (`n8-session.test.ts`).
- **The grep gate** (Task 9 Step 3) lists each allowed file with what may remain in it; Task 8 Step 5's rule now also
  covers a test's display name `Mesen` beside an opaque `"mesen"` id.
- **Cross-plan checks:** Task 2 takes `mesen-downstream`'s pack-template and approach-C steps into `sdk-fixture`;
  Task 4 undoes part 1's `// @rp-test-product desktop` / `alsoFrom` machinery once `dev` folds into `desktop`; Task 9
  Step 7's packs-ci run is against this tip, which carries part 1's knob export, so Mesen's `sdk.json` pin is never
  newer than it.

---

## Ordering, and why each commit stands alone

| Task | Commit | Why it is here |
|---|---|---|
| 1 | none | The precondition: parts 1 to 3 done and green. Nothing below may patch around a part 1 leftover. |
| 2 | `ci: the sdk-fixture job ...` | Adds the replacement for `mesen-downstream` before anything is taken away; `mesen-downstream`'s own SDK proofs (the pack template, approach C) move into it, since they are RetroPlug's and stay. Independent of Mesen. |
| 3 | `test: the pack tiers load the fixture console ...` | The runners and harnesses stop needing the Mesen pack while it is still built, so every tier is already green without it before the build stops making it. |
| 4 | `packages: the dev list folds into desktop ...` | Dropping `mesen` from `dev` makes `dev` equal `desktop`, so the fold and the drop are one edit. Mesen stays mounted but is no longer configured, built, staged or declared by the shell. Separable from the submodule's removal: the configure only reads packages a list names, and the shell stops declaring `@retroplug/mesen` here, so a mounted but unlisted Mesen is inert (it is still a pnpm workspace member, which costs nothing). This is also the first commit whose pure tier runs without Mesen's TS halves. |
| 5 | `ci: the downstream jobs and the live index check move ...` | Gated on `packs-ci` being green (task 1), so a cross-pack check exists before RetroPlug drops its own. `packs-ci` takes the `.github/downstream/*.json` pins' purpose through its dispatch input, so those files go. |
| 6 | `docs: ...` | Before the submodule goes, because `pnpm check:docs` exempts links into a submodule only while it is one: every relative link into `packages/mesen/` must be gone first, or task 7's commit fails the Doc links step. |
| 7 | `mesen: the submodule leaves ...` | The workspace member, the lockfile importer, the ROMs, `__REPO_RESOURCES_DIR__` and the contract-types halves go with the directory they point into. |
| 8 | `chore: no code or build file names Mesen ...` | Comment and fixture-name sweep, and the two code identifiers the grep would match; no behaviour. Last, so the grep gate reads the final tree. |
| 9 | none | The gates: local suites, the grep, then (on the user's ask) the push, `build.yml` on all four platforms with `sdk-fixture`, and `packs-ci` against this branch's SDK. |

## File Structure

Created:
- `packages/native/test/packs/console-fixture/sdk/CMakeLists.txt`: a standalone project that finds the pack SDK and
  adds the fixture's own `CMakeLists.txt` (one folder up), so the fixture builds out of tree exactly as in the tree.
- `packages/native/test/packs/console-fixture/tools/ci.sh`: builds the three fixture packs and consolefix's Catch2
  binary against an SDK, runs them, and runs the fixture's CLI cases through the SDK's `retroplug-cli`.

Deleted:
- `packages/mesen` (the submodule) and its `.gitmodules` section.
- `.github/downstream/smsggdj.json`, `.github/downstream/risa.json`, `.github/workflows/pack-index-live.yml`.
- `cmake/stage-dev-packs.cmake`, `tools/build-mesen-all-consoles.sh`, `tools/mesen-history-filter.sh`.
- `resources/roms/` (all twelve tracked files; `resources/` then holds nothing tracked).
- `tools/fixtures/ts-harness-console/tests/console.test.ts` (only if part 1 left it).

Renamed: three boundary fixtures under `packages/native/test/packages/` (`MesenN8*` to `ConsoleN8*`).

Modified (by task): root `package.json`, `pnpm-lock.yaml`, `.pnpmfile.cjs`, `.gitignore`, `CMakeLists.txt`,
`cmake/packages.cmake`, `cmake/packs.cmake`, `cmake/sdk/stage-sdk.cmake`, `cmake/toolchains/aarch64-cortex-a53.cmake`,
`packages/native/CMakeLists.txt`, `packages/native/cmake/{product-bundles,tests,node-addon,warnings,plugin}.cmake`,
`packages/native/test/packages/product-lists/CMakeLists.txt`,
`packages/native/test/engine-graph/golden/product-registrations.json`, `packages/retroplug/package.json`,
`packages/retroplug/scripts/{run-native-tests,run-ui-tests,run-plugin-tests,typecheck-products}.mjs`,
`packages/retroplug/scripts/lib/{packages,nativeBundle}.mjs`, `packages/retroplug/test-native/_packsPrelude.ts`,
`packages/retroplug/test-ui/_packsPrelude.ts`, the generator's tests and fixtures under `packages/retroplug/test/packages/`,
`packages/retroplug/test/script/{bundleInputs.mjs,bundle-protocol.test.ts,shared-modules.test.ts}`,
`packages/retroplug/test/cli/{cli.test.ts,recorded-help.json}`, `packages/retroplug/test/consoles/registry.test.ts`,
`packages/n8/ts/cli/n8Load.ts`, `packages/n8/native/src/n8/N8Node.cpp`,
`packages/system/native/src/system/InputCapacity.hpp`,
`tools/{run-cli-ts-tests.sh,run-sanitizer.sh,run-reaper-suite.sh,sync-cli-to-bliptoaster.sh,check-contract-types.mjs,
product-generated.js,bundle-native-test.mjs}`, `tools/fixtures/approach-c-pack/{README.md,tools/ci.sh}`,
`.github/workflows/{build.yml,release.yml}`, `build.sh`, `build.bat`, `packaging/licenses/{README.txt,
THIRD-PARTY-NOTICES.txt}`, `.devcontainer/Dockerfile` (a comment), `AGENTS.md`, `README.md`, `spec/*.md`, live docs under
`docs/`, `.claude/skills/{cli-debug,feature-dev}/SKILL.md`, and the comment-only files task 8 lists.

## Rules for implementers

- Edit tracked files with the Edit and Write tools only; delete tracked files with `git rm` (a directory with
  `git rm -r`), rename with `git mv`. No `sed -i`, no scripted rewrites, never Python.
- Stage by name (`git add <path> ...`). Never `git add -A`, `git add .` or `git commit -a`. Never `git stash`.
- Never `rm -rf build`. A reconfigure is `cmake -S . -B build`; if CMake then fails on a stale cache entry or a stale
  path under `build/`, investigate and report it rather than wiping anything.
- Never touch `deps/sameboy` (it is dirty after every configure, by design), and never bump any submodule pointer.
- Never push, never open a PR and never dispatch another repo's workflow without the user's explicit ask. Task 9's push
  is a stop-and-ask gate.
- Commits carry no `Co-Authored-By` trailer and no attribution of any kind.
- `packages/native/cmake/warnings.cmake` only loses names here (Windows `/W4 /WX`): never add a `/wd` to quiet a
  warning; a CI-only warning is fixed in our code.
- No em dash anywhere (code, comments, docs, commit messages). Wrap prose and comments at 120 columns.
- No "step N" / "Task N" references inside code comments or doc text.
- Verification is an exit-zero run, read, not assumed. Every `pnpm test*` below ends with `echo "exit=$?"` and must
  print `exit=0`.
- Work files (SDK unpacks, build trees for the fixture proof, logs, text to carry to other repos) go under
  `.superpowers/mesen-extraction/` (gitignored), not `/tmp`.
- A failure that traces to a part 1 test still reading a Mesen descriptor, ROM or pack is a part 1 leftover: stop and
  report it with the file and case; do not retarget it here.

---

### Task 1: The precondition (no commit)

**Files:** none modified.

- [ ] **Step 1: The tree is the expected one.**

```bash
cd /workspaces/mesen-out
git status --short
git log --oneline -1
```

Expected: `git status --short` prints nothing, or only ` M deps/sameboy` (the configure's patches, expected). The log
shows part 1's last commit on `feature/mesen-out`.

- [ ] **Step 2: A clean build of the tip.**

```bash
cmake -S . -B build
cmake --build build -j$(nproc); echo "exit=$?"
```

Expected: `exit=0`.

- [ ] **Step 3: No native or UI file needs the Mesen pack.** The switch is `RP_TEST_WITHOUT_PACK` (read by
  `packages/retroplug/scripts/run-native-tests.mjs` and `run-ui-tests.mjs`; default mode only).

```bash
RP_TEST_WITHOUT_PACK=mesen pnpm test:native; echo "exit=$?"
RP_TEST_WITHOUT_PACK=mesen pnpm test:ui; echo "exit=$?"
```

Expected: each prints `# RP_TEST_WITHOUT_PACK=mesen: a proof run without the mesen pack; a file that fails needs it`,
no `test file(s) FAILED` line, and `exit=0`. Any failure is a part 1 leftover: stop and report the file names. (The
pure tier has no such switch and needs none: part 1's last pure-tier task bundles every file against the `desktop`
product, which links no Mesen, so Step 6's `pnpm test` already proves it; task 4 then makes `desktop` the default and
removes that machinery.)

- [ ] **Step 4: Part 1's retirements and retargets are in.**

```bash
ls packages/retroplug/test/_stubNes.ts
git ls-files packages/retroplug/test-native/nes-bench.test.ts packages/retroplug/test-native/author-nes-rplg.ts \
  packages/retroplug/test-native/author-sms-rplg.ts packages/retroplug/test-native/smsSyncSong.ts \
  tools/author-nes-rplg.js tools/author-sms-rplg.js
git grep -n 'reaper:n8-midi-timing\|reaper:sms-sync\|reaper:gg-sync\|reaper:params-vrc7' -- package.json
git grep -n 'n8-midi-timing\|sms-sync\|gg-sync\|params-vrc7' -- tools/run-reaper-suite.sh tools/run-reaper-suite.ps1
git grep -c 'mGB.gb' -- package.json tools/run-reaper-suite.sh tools/run-reaper-params.ps1
git grep -n -i 'mesen' -- tools ':!tools/check-contract-types.mjs' ':!tools/run-cli-ts-tests.sh' \
  ':!tools/run-sanitizer.sh' ':!tools/sync-cli-to-bliptoaster.sh' ':!tools/build-mesen-all-consoles.sh' \
  ':!tools/mesen-history-filter.sh' ':!tools/fixtures/approach-c-pack' ':!tools/fixtures/ts-harness-console' \
  ':!tools/fixtures/ts-harness-sdk'
git grep -n '__REPO_RESOURCES_DIR__' -- packages/retroplug/test packages/retroplug/test-native packages/retroplug/test-ui \
  tools/fixtures
git grep -n 'bliptoaster\.nes\|smsggdj_v0_45' -- packages/retroplug/test packages/retroplug/test-native \
  packages/retroplug/test-ui tools/fixtures
git grep -n 'rp\.mesen\.\|@retroplug/mesen' -- packages/retroplug/test packages/retroplug/test-native \
  packages/retroplug/test-ui packages/retroplug/testing packages/native/test tools/fixtures
```

Expected: `_stubNes.ts` is listed; the `git grep -c 'mGB.gb'` prints `package.json:2`, `tools/run-reaper-suite.sh:1`
and `tools/run-reaper-params.ps1:2` (part 1's retarget of the params legs: `reaper:params-autoload` and
`reaper:win-params` stay, on mGB); every other command prints nothing, except the last, which may print only lines of
`packages/retroplug/test/source-literals/no-cart-literals.test.ts` (the departed-console freeze) and of the migration
tests under `packages/retroplug/test/project/` (frozen v1 to v3 inputs). In particular the `tools` grep must not list
`tools/run-reaper-params.sh` or `tools/run-reaper-params.ps1` (their autoload mode wrote a `"core":"mesen"` project
until part 1 pointed it at the Game Boy). Anything else is a precondition failure: stop and report it; do not edit
around it here.

- [ ] **Step 5: Every other `resources/roms` reader is one this plan handles.**

```bash
git grep -n 'resources/roms' -- ':!docs' ':!spec' ':!*.md'
```

Expected: hits only in `.devcontainer/Dockerfile`, `packages/n8/ts/cli/n8Load.ts`,
`packages/native/test/engine-graph/EngineJobs.test.cpp`, `packages/native/test/ui/UiRunner.cpp`,
`packages/retroplug/scripts/run-native-tests.mjs`, `packages/retroplug/scripts/run-ui-tests.mjs`,
`packages/retroplug/test-native/lsdj-codec-corpus.test.ts` (the sibling `../resources`),
`packages/retroplug/test-native/render-cases.ts`, `packages/retroplug/test-ui/uiHarness.ts`,
`packages/retroplug/test/cli/recorded-help.json`, `tools/author-lsdj-rplg.js` (the sibling tree) and
`tools/bliptoaster-pack.sh` (if part 1 kept it). Any other file is a precondition failure.

- [ ] **Step 6: The full suites are green at the starting tip.**

```bash
pnpm typecheck; echo "exit=$?"
pnpm check:boundaries; echo "exit=$?"
pnpm check:docs; echo "exit=$?"
pnpm test; echo "exit=$?"
pnpm test:native; echo "exit=$?"
pnpm test:ui; echo "exit=$?"
pnpm test:plugin; echo "exit=$?"
pnpm test:native:packs; echo "exit=$?"
pnpm test:ui:packs; echo "exit=$?"
pnpm test:cli-ts; echo "exit=$?"
pnpm test:cli-ts:packs; echo "exit=$?"
```

Expected: `exit=0` eleven times.

- [ ] **Step 7: Parts 2 and 3 are green.** Read-only `gh` queries:

```bash
gh run list -R tommitytom/RetroPlug-mesen --branch main --status success --limit 1 \
  --json databaseId,headSha,workflowName,createdAt
gh run list -R tommitytom/retroplug-packs --workflow packs-ci.yml --status success --limit 3 \
  --json databaseId,headSha,event,displayTitle,createdAt
```

Then the files part 2 lands there, read from `main`:

```bash
for f in tools/build-all-consoles.sh test/cli/recorded-consoles.json test/cli/recorded-menu.json \
  test/cli/menu-devices.test.ts; do
  gh api "repos/tommitytom/RetroPlug-mesen/contents/$f?ref=main" --jq .path
done
```

Expected: the Mesen repo's `main` has a green run whose head carries part 2's tests, and the loop prints the four
paths (a `Not Found` for any of them, `tools/build-all-consoles.sh` above all, means part 2 has not merged: stop and
report; task 5 deletes RetroPlug's copy of the compile-out script and its CI step); `packs-ci` has a green
`workflow_dispatch` run that built and tested Mesen, smsggdj and risa and passed the live-index install. If
`packs-ci.yml` is named otherwise in retroplug-packs, read its name with `gh workflow list -R tommitytom/retroplug-packs`
and use that. No green `packs-ci` run means task 5 must not start: stop and report.

---

### Task 2: The `sdk-fixture` job

The console fixture builds out of RetroPlug's tree against the staged SDK, the way `tools/fixtures/approach-c-pack` is
built today (by `mesen-downstream`'s last step, `tools/fixtures/approach-c-pack/tools/ci.sh "$RUNNER_TEMP/retroplug-sdk"
...`, after `packages/mesen/tools/fetch-sdk.sh` unpacked the SDK). The SDK is unpacked by the template's own
`templates/pack/tools/fetch-sdk.sh`, which takes a local archive through `RETROPLUG_SDK_ARCHIVE`. The job also takes over
`mesen-downstream`'s two template steps and its approach-C step: those are RetroPlug's own SDK checks and stay in
RetroPlug, so nothing they proved is lost when task 5 deletes `mesen-downstream`.

**Files:**
- Create: `packages/native/test/packs/console-fixture/sdk/CMakeLists.txt`
- Create: `packages/native/test/packs/console-fixture/tools/ci.sh`
- Modify: `packages/native/test/packs/console-fixture/README.md` (one paragraph)
- Modify: `.github/workflows/build.yml` (new job before `mesen-downstream`; three steps leave `mesen-downstream`)
- Modify: `cmake/sdk/stage-sdk.cmake:10`, `tools/fixtures/approach-c-pack/README.md` (one sentence)

- [ ] **Step 1: The standalone project.** Create `packages/native/test/packs/console-fixture/sdk/CMakeLists.txt`:

```cmake
# The fixture console built OUT OF RetroPlug's tree, against a RetroPlug pack SDK alone: ../tools/ci.sh configures this
# folder with RetroPlugSDK_DIR set to the SDK's cmake/ folder. The fixture's own CMakeLists.txt, one folder up, is added
# as RetroPlug's configure adds it (packages/native/cmake/tests.cmake), so the packs and the test binary built here are
# the targets the test tiers build in the tree: retroplug-consolefix-pack (with its -archive), the cart's and
# trackfix's packs, and retroplug-consolefix-test.
cmake_minimum_required(VERSION 3.27...3.31)  # 3.27: what RetroPlug's root requires; it also sets CMP0091 NEW

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type (Release, Debug, RelWithDebInfo, MinSizeRel)" FORCE)
endif()

project(retroplug-consolefix LANGUAGES C CXX)

find_package(RetroPlugSDK REQUIRED CONFIG)
# A source folder outside this one takes an explicit binary folder.
add_subdirectory("${CMAKE_CURRENT_SOURCE_DIR}/.." console-fixture)
```

- [ ] **Step 2: The CI script.** Create `packages/native/test/packs/console-fixture/tools/ci.sh`:

```bash
#!/usr/bin/env bash
# Builds RetroPlug's fixture console OUT OF RetroPlug's tree, against a RetroPlug pack SDK alone, and runs its tests
# through the SDK's own retroplug-cli: the proof build.yml's sdk-fixture job gives every run that a pack built from the
# SDK loads and runs. ../sdk/CMakeLists.txt is the project: it finds the SDK and adds this folder's CMakeLists.txt as
# RetroPlug's configure does, so the three packs (consolefix, consolefix-cart, trackfix) and consolefix's Catch2 binary
# are the targets the test tiers build in the tree.
#
#   packages/native/test/packs/console-fixture/tools/ci.sh <sdk dir> <build dir>
#
# The SDK folder is what templates/pack/tools/fetch-sdk.sh writes (RETROPLUG_SDK_ARCHIVE names a local archive, such as
# a RetroPlug build's build/sdk/retroplug-sdk-<platform>.tar.gz). Needs CMake 3.27+, Ninja and Node. Fails on the first
# check that does not hold, naming it.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
repo="$(cd "$here/../../../../.." && pwd)"
sdk="$(cd "${1:?usage: tools/ci.sh <sdk dir> <build dir>}" && pwd)"
mkdir -p "${2:?usage: tools/ci.sh <sdk dir> <build dir>}"
build="$(cd "$2" && pwd)"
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
exe=""
sep=":"
if [ "$platform" = windows-x64 ]; then
	exe=".exe"
	sep=";"
fi

args=(-S "$here/sdk" -B "$build" -G Ninja -DCMAKE_BUILD_TYPE=Release "-DRetroPlugSDK_DIR=$sdk/cmake")
if [ "$platform" = macos-universal ]; then args+=("-DCMAKE_OSX_ARCHITECTURES=arm64;x86_64"); fi
cmake "${args[@]}" || fail "the configure"
jobs="${NUMBER_OF_PROCESSORS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu)}"
cmake --build "$build" -j "$jobs" --target retroplug-consolefix-pack retroplug-consolefix-cart-pack \
	retroplug-trackfix-pack retroplug-consolefix-test || fail "the packs' and the test binary's build"

packs="$build/packs"
for id in consolefix consolefix-cart trackfix; do
	[ -f "$packs/$id/1.0.0/pack.json" ] || fail "$id was not staged at $packs/$id/1.0.0"
done
[ -s "$packs/trackfix/1.0.0/roms/trackfix.rpfix" ] || fail "trackfix's ROM was not staged"
echo "ci: the three packs are staged"

"$build/bin/retroplug-consolefix-test$exe" || fail "retroplug-consolefix-test"

# The CLI runs with the three built packs as its whole pack path and nothing of the user's: no packs beside the CLI,
# an empty installed-packs root, no settings, no index.
home="$build/cli-home"
rm -rf "$home"
mkdir -p "$home"
clirun() {
	RETROPLUG_NO_BUNDLED_PACKS=1 RETROPLUG_PACKS_DIR="$home/packs" RETROPLUG_PACKS_CACHE_DIR="$home/packs-cache" \
		RETROPLUG_USER_CONFIG_DIR="$home/config" RETROPLUG_PACK_INDEX="$home/no-index/index.json" \
		RETROPLUG_PACK_PATH="$packs/consolefix/1.0.0$sep$packs/consolefix-cart/1.0.0$sep$packs/trackfix/1.0.0" \
		"$sdk/bin/retroplug-cli$exe" "$@"
}
list="$(clirun pack list --json)" || fail "pack list"
for id in consolefix consolefix-cart trackfix; do
	loaded="\"id\":\"$id\"[^}]*\"status\":\"loaded\"|\"status\":\"loaded\"[^}]*\"id\":\"$id\""
	echo "$list" | tr -d ' \n' | grep -Eq "$loaded" || fail "pack list does not show $id as loaded: $list"
done
echo "ci: the SDK's CLI loads the three packs"

# The fixture console's CLI cases (tools/fixtures/ts-harness-console/tests): a session boots the console from its pack
# and a note sounds; the headless menu model composes trackfix's instance menu and runs its rows; the node rig drives
# trackfix's protocol node.
work="$build/cli-tests"
rm -rf "$work"
mkdir -p "$work/tests"
for t in fixture-console menu-model node-rig; do
	cp "$repo/tools/fixtures/ts-harness-console/tests/$t.test.ts" "$work/tests/"
done
out="$build/cli-tests.out"
if ! RP_FIX_ROM="$here/roms/tone.rpfix" RP_TF_ROM="$packs/trackfix/1.0.0/roms/trackfix.rpfix" \
	clirun test "$work/tests" --out "$build/cli-test" --fail-on-skip >"$out" 2>&1; then
	cat "$out"
	fail "the CLI tests"
fi
cat "$out"
grep -Eq '# [0-9]+ passed, 0 skipped, 0 failed' "$out" || fail "the CLI tests' summary"

# Last, so the archives hold what was tested.
cmake --build "$build" -j "$jobs" --target retroplug-consolefix-pack-archive retroplug-trackfix-pack-archive ||
	fail "the archives"
for f in consolefix-1.0.0 trackfix-1.0.0; do
	cmake -E tar tf "$packs/$f.rppack" | grep -Fxq pack.json || fail "$f.rppack does not list pack.json"
done
echo "ci: passed ($platform)"
```

Then mark it executable before staging: `chmod +x packages/native/test/packs/console-fixture/tools/ci.sh`.

- [ ] **Step 3: The README says so.** In `packages/native/test/packs/console-fixture/README.md`, after the paragraph
  that ends ``A plain `cmake --build build` does not build it.`` (line 9), insert a blank line and:

```markdown
`tools/ci.sh <sdk dir> <build dir>` builds the same three packs and the core's Catch2 binary OUT of RetroPlug's tree,
against a pack SDK alone (`sdk/CMakeLists.txt` is that project), and runs the binary and the fixture's CLI cases
(`tools/fixtures/ts-harness-console/tests`) through the SDK's own `retroplug-cli`: `build.yml`'s `sdk-fixture` job runs
it on every build, so a file a pack's build needs and the SDK lacks fails before a merge.
```

- [ ] **Step 4: The job.** In `.github/workflows/build.yml`, insert immediately before the comment line
  `# The first-party Mesen pack (the packages/mesen submodule, tommitytom/RetroPlug-mesen) built and tested out of tree`
  (the line above `mesen-downstream:`), keeping one blank line between jobs:

```yaml
  # RetroPlug's fixture console (packages/native/test/packs/console-fixture: consolefix, its cart and trackfix) built
  # and tested OUT OF TREE against the SDK this run's linux job made, through the SDK's own retroplug-cli: a pack built
  # from the SDK alone loads and runs, proved on every run before a merge. A file a pack's build needs and the SDK
  # lacks fails here (cmake/sdk/stage-sdk.cmake). The job also scaffolds the pack template from the SDK's CLI and
  # builds and tests it, and builds approach C, a TS-only pack (docs/downloadable-packs-part6-design.md section 2).
  # Linux x64 only: retroplug-packs' packs-ci builds the published packs against each commit's SDK.
  sdk-fixture:
    needs: linux
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v7
        with:
          submodules: false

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

      - name: This run's SDK, unpacked by the template's fetch script
        env:
          RETROPLUG_SDK_ARCHIVE: ${{ runner.temp }}/sdk-archive/retroplug-sdk-linux-x64.tar.gz
        run: templates/pack/tools/fetch-sdk.sh "$RUNNER_TEMP/retroplug-sdk" linux-x64

      - name: The fixture console, out of tree, against this run's SDK
        run: >-
          packages/native/test/packs/console-fixture/tools/ci.sh "$RUNNER_TEMP/retroplug-sdk"
          "$RUNNER_TEMP/consolefix-build"

      # The SDK's own CLI scaffolds the template, the scaffold records this run's commit, and its own tools/ci.sh
      # builds and tests it against the same SDK (docs/downloadable-packs-part3c-plan.md).
      - name: The pack template, scaffolded from this run's SDK
        run: |
          "$RUNNER_TEMP/retroplug-sdk/bin/retroplug-cli" pack new example "$RUNNER_TEMP/example"
          sdk_commit="$(node -e 'console.log(require(process.argv[1]).commit)' "$RUNNER_TEMP/example/sdk.json")"
          if [ "$sdk_commit" != "${{ github.sha }}" ]; then
            echo "the scaffold's sdk.json names $sdk_commit, this run is ${{ github.sha }}" >&2
            exit 1
          fi

      - name: The pack template, built and tested against this run's SDK
        run: '"$RUNNER_TEMP/example/tools/ci.sh" "$RUNNER_TEMP/retroplug-sdk" "$RUNNER_TEMP/example-build"'

      # Approach C (docs/downloadable-packs-part6-design.md section 2): a TS-only pack built outside the tree against
      # this run's SDK bundles core's node API and dsp's packing from the SDK's source and imports the host's kit jobs,
      # kit chain and N8 bridge, and the SDK's CLI loads it and runs its app half.
      - name: Approach C, a TS-only pack built against this run's SDK
        run: tools/fixtures/approach-c-pack/tools/ci.sh "$RUNNER_TEMP/retroplug-sdk" "$RUNNER_TEMP/approach-c-build"

```

- [ ] **Step 5: Those three proofs leave `mesen-downstream`.** In the same file, inside `mesen-downstream`, delete from
  the comment line `# The job also proves the pack template: the SDK's own CLI scaffolds it, the scaffold records this
  run's commit,` through the step `- name: Approach C, a TS-only pack built against this run's SDK` and its `run:` line
  (the job then ends with its `upload-artifact` step for `mesen-downstream-pack`).

- [ ] **Step 6: The pointers at `mesen-downstream` follow.**
  - `cmake/sdk/stage-sdk.cmake` line 10: replace `# a file a pack's build needs and this list lacks fails the out-of-tree
    build (RetroPlug CI's mesen-downstream job).` with
    `# a file a pack's build needs and this list lacks fails the out-of-tree build (build.yml's sdk-fixture job).`
  - `tools/fixtures/approach-c-pack/README.md`: part 1 (its task 17) already points the SDK fetch at
    `templates/pack/tools/fetch-sdk.sh`; its last sentence `RetroPlug's CI does this on every build.` becomes
    `` RetroPlug's CI does this on every build (`build.yml`'s `sdk-fixture` job). `` (`tools/ci.sh`'s header needs
    nothing more).

- [ ] **Step 7: Prove it locally, out of tree.**

```bash
cmake --build build --target retroplug-sdk -j$(nproc); echo "exit=$?"
RETROPLUG_SDK_ARCHIVE="$PWD/build/sdk/retroplug-sdk-linux-x64.tar.gz" \
  templates/pack/tools/fetch-sdk.sh .superpowers/mesen-extraction/sdk linux-x64; echo "exit=$?"
packages/native/test/packs/console-fixture/tools/ci.sh .superpowers/mesen-extraction/sdk \
  .superpowers/mesen-extraction/consolefix-build; echo "exit=$?"
tools/fixtures/approach-c-pack/tools/ci.sh .superpowers/mesen-extraction/sdk \
  .superpowers/mesen-extraction/approach-c-build; echo "exit=$?"
```

Expected: `exit=0` four times; the fixture script prints `ci: the three packs are staged`, the Catch2 summary
`All tests passed`, `ci: the SDK's CLI loads the three packs`, a `# N passed, 0 skipped, 0 failed` line and
`ci: passed (linux-x64)`. If the configure or the build fails on a file the SDK lacks, the fix is in
`cmake/sdk/stage-sdk.cmake` (stage the file), never a path back into the repo from `sdk/CMakeLists.txt`; if the halves
build refuses an import, report it (the fixture builds in the tree with the same tool). The in-tree tiers are untouched:

```bash
pnpm test:native core-counters; echo "exit=$?"
pnpm test:plugin; echo "exit=$?"
```

Expected: `exit=0` twice.

- [ ] **Step 8: Commit.**

```bash
git add packages/native/test/packs/console-fixture/sdk/CMakeLists.txt \
  packages/native/test/packs/console-fixture/tools/ci.sh packages/native/test/packs/console-fixture/README.md \
  .github/workflows/build.yml cmake/sdk/stage-sdk.cmake tools/fixtures/approach-c-pack/README.md
git commit -m "ci: the sdk-fixture job builds the fixture console out of tree against each run's SDK" \
  -m "The console fixture's packs and Catch2 binary build from the staged SDK alone and run through the SDK's own
retroplug-cli; the pack template and approach C move into the same job from mesen-downstream."
```

---

### Task 3: The runners and harnesses stop needing Mesen; the pack tiers load the fixture console

After this task no runner reads `packages/mesen`, no tier requires a pack it did not put on its own path, and the pack
modes run every file with RetroPlug's fixture console loaded as a pack at launch (design 2.4, second bullet). The bundled
lookup (packs beside the host, `build/bin/packs/`) is off in every mode, so a stale folder an older build staged is
never read.

**Files:**
- Modify: `packages/retroplug/scripts/run-native-tests.mjs`, `packages/retroplug/scripts/run-ui-tests.mjs`,
  `packages/retroplug/scripts/lib/nativeBundle.mjs:3,9-11`, `packages/retroplug/scripts/run-plugin-tests.mjs:7`,
  `packages/retroplug/test-native/_packsPrelude.ts:5,8-9`, `packages/retroplug/test-ui/_packsPrelude.ts:5,11-12`
- Modify: `tools/run-cli-ts-tests.sh`, `tools/run-sanitizer.sh`, root `package.json` (three scripts)
- Modify: `packages/native/CMakeLists.txt` (three dependency blocks, four comments), `.github/workflows/build.yml`
  (three step names and two comments)
- [ ] **Step 1: The native runner's header.** In `run-native-tests.mjs`, replace lines 12-16 (from `// Two modes, the
  default (Mesen from the pack staged beside retroplug-host)` through `// __PACKS_BUILD_DIR__.`) with:

```js
// Two modes, the default (no launch pack: a file in CONSOLE_FIXTURE_FILES gets its fixture packs on
// RETROPLUG_PACK_PATH) and --packs (RetroPlug's fixture console on RETROPLUG_PACK_PATH for every file, on
// retroplug-host-packs), described over MODE below.
// A file under test-native/packless/ runs in the --packs mode only, with no prelude and no RETROPLUG_PACK_PATH: it
// loads what it needs itself (loadPackNow), from the folders the runner defines as __CONSOLEFIX_PACK__, its
// siblings, and __PACKS_BUILD_DIR__.
```

- [ ] **Step 2: The native runner's modes.** Replace lines 32-70 (from `// The two modes
  (docs/downloadable-packs-part2a-plan.md), each on a host that loads packs.` through
  `const MESEN_PACK = join(PACKS_BUILD_ROOT, "mesen", MESEN_VERSION);`) with:

```js
// The two modes (docs/downloadable-packs-part2a-plan.md), each on a host that loads packs. A bundle reads its mode's
// product's generated registries, leaves the host's shared contract modules (the render set's names, zod among them)
// external so the test and a pack's halves share one instance of each, and starts with a prelude that loads the launch
// packs' halves and fails, naming why, when one of the mode's packs did not load.
//   default  retroplug-host, built from the desktop list: no launch pack; a file in CONSOLE_FIXTURE_FILES gets its
//            fixture packs on RETROPLUG_PACK_PATH.
//   --packs  retroplug-host-packs, built from the desktop list again: RetroPlug's own fixture console (consolefix)
//            on RETROPLUG_PACK_PATH for every file, so every case runs with a console that came as a pack; a packless
//            file meets a host with none.
// In both, the bundled lookup is off (RETROPLUG_NO_BUNDLED_PACKS=1): a file never meets a pack a build left beside
// the host.
const PACKS = process.argv.slice(2).includes("--packs");
const MODE = PACKS
  ? { product: "desktop", target: "retroplug-host-packs", hostEnv: "RETROPLUG_HOST_PACKS", packs: ["consolefix"] }
  : { product: "desktop", target: "retroplug-host", hostEnv: "RETROPLUG_HOST", packs: [] };
// RETROPLUG_PACKS_BUILD points the pack mode at another build's packs (tools/run-sanitizer.sh's instrumented ones), so
// an instrumented host never loads an uninstrumented pack.
const PACKS_BUILD_ROOT = process.env.RETROPLUG_PACKS_BUILD || join(REPO, "build/packs");
```

- [ ] **Step 3: The packless note.** Replace the comment above `const PACKLESS = "packless/";` (`// A file under
  packless/ runs in the pack mode only, with no pack on the path and no prelude: the host links neither` / `// Mesen nor
  BlipToaster and loads nothing until the file does (docs/downloadable-packs-m3-plan.md).`) with:

```js
// A file under packless/ runs in the pack mode only, with no pack on the path and no prelude: the host links no
// console beyond the Game Boy and loads nothing until the file does (docs/downloadable-packs-m3-plan.md).
```

- [ ] **Step 4: The Mesen build checks go.** Delete from `for (const [name, dir, target] of [` (the loop over
  `["Mesen", MESEN_PACK, "retroplug-mesen-pack"]`) through the closing `}` of the `if (!PACKS && !WITHOUT_PACK &&
  !existsSync(join(BESIDE, "pack.json")))` block, with the `BESIDE` comment and declaration between them. Keep the
  line above the loop, `const buildName = relative(REPO, dirname(PACKS_BUILD_ROOT)) || "build";`, and its comment.

- [ ] **Step 5: The fixture check covers the pack mode.** Replace the condition line
  `if (tests.some((t) => CONSOLE_FIXTURE_FILES.has(t.slug) || (PACKS && t.slug.startsWith(PACKLESS)))) {` and its
  comment with:

```js
// The fixture console's packs are needed by the pack mode (every file loads the console) and by the files that load
// them in the default mode; a default-mode run of other files (tools/run-profile.sh) needs none built.
if (PACKS || tests.some((t) => CONSOLE_FIXTURE_FILES.has(t.slug))) {
```

- [ ] **Step 6: The defines and the environment.** In `runOne`:
  - delete the line `const fixture = CONSOLE_FIXTURE_FILES.has(slug);` (its one reader goes below);
  - delete the define line `__MESEN_PACK__: JSON.stringify(MESEN_PACK.replaceAll("\\", "/")),`;
  - replace the block from `if (PACKS) {` through its `} else { ... }` closing brace (the one that sets
    `env.RETROPLUG_PACK_PATH` from `MESEN_PACK` and handles `WITHOUT_PACK`) with:

```js
  // The bundled lookup is off in both modes: a file meets only the packs its mode and its own entry put on the path.
  env.RETROPLUG_NO_BUNDLED_PACKS = "1";
  const packPath = packless ? [] : [...new Set([...(PACKS ? [CONSOLEFIX_PACK] : []), ...fixtureDirs(slug)])];
  if (packPath.length) env.RETROPLUG_PACK_PATH = packPath.join(SEP);
  else delete env.RETROPLUG_PACK_PATH;
```

  The `modePacks` argument (`[...new Set([...MODE.packs, ...fixtureIds])]`) is unchanged: in the pack mode the prelude
  now requires `consolefix` loaded, and a packless file runs with no prelude.

- [ ] **Step 7: The UI runner's modes.** In `run-ui-tests.mjs`, replace lines 32-66 (from `// The two modes
  (docs/downloadable-packs-part2a-plan.md), each on a harness that loads packs.` through
  `const MESEN_PACK = join(REPO, "build/packs/mesen", MESEN_VERSION);`) with:

```js
// The two modes (docs/downloadable-packs-part2a-plan.md), each on a harness that loads packs. A bundle reads its mode's
// product's generated registries, leaves the harness's shared contract modules (the app set's names, zod among them)
// external, and starts with a prelude that loads the launch packs' halves and fails when one of the mode's packs did
// not load.
//   default  retroplug-ui-test, built from the desktop list: no launch pack; a slug in PACK_TESTS gets its packs on
//            RETROPLUG_PACK_PATH.
//   --packs  retroplug-ui-test-packs, built from the desktop list again: RetroPlug's own fixture console (consolefix)
//            on RETROPLUG_PACK_PATH for every file but the ones that install or stage it themselves (modePacks, below).
// In both, the bundled lookup is off (RETROPLUG_NO_BUNDLED_PACKS=1): a file never meets a pack a build left beside
// the harness.
const PACKS = process.argv.slice(2).includes("--packs");
const MODE = PACKS
  ? { product: "desktop", target: "retroplug-ui-test-packs", hostEnv: "RETROPLUG_UI_TEST_PACKS",
      packs: ["consolefix"] }
  : { product: "desktop", target: "retroplug-ui-test", hostEnv: "RETROPLUG_UI_TEST", packs: [] };
```

  (Line 67, `const PRODUCT_TREE = ...`, stays until task 4.)

- [ ] **Step 8: The UI runner's build checks.** Replace the loop over `["Mesen", MESEN_PACK, "retroplug-mesen-pack"]`
  and the `BESIDE` block after it (lines 86-107 before this task's edits) with:

```js
// The pack mode's console is RetroPlug's own fixture (packages/native/test/packs/console-fixture).
if (PACKS && !existsSync(join(REPO, "build/packs/consolefix/1.0.0/pack.json"))) {
  console.error(
    "the fixture console pack is not built: build/packs/consolefix/1.0.0\n" +
      "build it:  cmake --build build --target retroplug-consolefix-pack -j$(nproc)",
  );
  process.exit(1);
}
```

- [ ] **Step 9: The UI pack mode's exceptions.** Directly after the `const CONSOLEFIX_SLUGS = [...]` declaration, add:

```js
// The pack mode's launch packs for a slug: the fixture console, but for a slug that installs or stages it itself
// (CONSOLEFIX_SLUGS: its cases start with no console loaded and put one in), which meets the default mode's set.
const modePacks = (slug) => (CONSOLEFIX_SLUGS.includes(slug) ? [] : MODE.packs);
```

  Then:
  - `packPath` becomes:

```js
const packPath = (slug) =>
  [...new Set([...modePacks(slug), ...(PACK_TESTS[slug] ?? [])].map(fixtureFolder))].join(SEP);
```

  - the `__MODE_PACKS__` define becomes
    `__MODE_PACKS__: JSON.stringify([...new Set([...modePacks(slug), ...(MUST_LOAD[slug] ?? [])])]),`
  - the two spawn-environment lines
    `...(PACKS || PACK_TESTS[slug] ? { RETROPLUG_PACK_PATH: packPath(slug) } : {}),` and
    `...(PACKS || WITHOUT_PACK ? { RETROPLUG_NO_BUNDLED_PACKS: "1" } : {}),` become:

```js
      ...(packPath(slug) ? { RETROPLUG_PACK_PATH: packPath(slug) } : {}),
      RETROPLUG_NO_BUNDLED_PACKS: "1",
```

- [ ] **Step 10: The preludes and three comments.**
  - `test-native/_packsPrelude.ts` lines 8-9 and `test-ui/_packsPrelude.ts` lines 11-12: replace
    `// The packs this run's mode must have loaded (the runner's MODE.packs): Mesen alone, and a fixture file's fixture`
    / `// packs.` with
    `// The packs this run's mode must have loaded (the runner's MODE.packs: the fixture console in the pack mode, none in`
    / `// the default), and a fixture file's fixture packs.`
  - Both preludes' line 5 `// needs a NES.` becomes `// needs a console.`
  - `scripts/lib/nativeBundle.mjs`'s header, as part 1 (its task 18) left it: in the sentence
    ``` `modePacks` is what differs between the modes; the host finds ...```, the place the host finds a pack becomes
    `on RETROPLUG_PACK_PATH` alone (drop the `or beside the binary` clause), and after `differs between the modes` add
    ` (the fixture console in the pack mode, none in the default) and a file's own fixture packs`; rewrap at 120.
  - `scripts/run-plugin-tests.mjs` line 7: replace
    `// (retroplug-sameboy-test; the Mesen package's retroplug-mesen-test runs in its own repo and the downstream CI job),`
    with `// (retroplug-sameboy-test; a console pack's own binary runs in its own repo's CI),`.

- [ ] **Step 11: The CLI harness.** In `tools/run-cli-ts-tests.sh`:
  - lines 24-25 (`# Mesen's own tests (packages/mesen/test/cli) run from its folder, as its repo does; smsggdj's and
    risa's tests run in` / `# their own repos' CI and in build.yml's smsggdj-downstream and risa-downstream.`) become:

```bash
# A published pack's own tests run in its own repo's CI and in retroplug-packs' packs-ci, against this repo's SDK.
```

  - lines 35-37 become:

```bash
# No mode reads the packs beside the CLI (build/bin/packs/, which older builds staged): each case meets only the packs
# its mode installs or its own pack path names.
export RETROPLUG_NO_BUNDLED_PACKS=1
```

  - lines 40-55 (from `# The pack mode's packs, installed from the archives retroplug_pack() writes` through the
    loop's `done`) become:

```bash
# The pack mode's packs, installed from the archives retroplug_pack() writes (docs/downloadable-packs-m4a-plan.md) into
# the scratch data root below: the fixture console's pack (RetroPlug's own, packages/native/test/packs/console-fixture)
# first, then its tracker cart (trackfix), which requires the platform the console brings. A run without one built
# stops here, naming it.
BASE_PACKS=""
PACK_ARCHIVES=()
if [ "$PACKS_MODE" = 1 ]; then
	for id in consolefix trackfix; do
		manifest="$REPO/packages/native/test/packs/console-fixture/pack.json"
		if [ "$id" = trackfix ]; then manifest="$REPO/packages/native/test/packs/console-fixture/tracker/pack.json"; fi
		ver="$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$manifest" | head -1)"
		archive="$REPO/build/packs/$id-$ver.rppack"
		if [ ! -f "$archive" ]; then
			echo "error: the $id pack's archive is not built at $archive (pnpm test:cli-ts:packs builds it)" >&2
			exit 2
		fi
		PACK_ARCHIVES+=("$archive")
	done
```

    (the `fi` after it stays).
  - the 5c leg's comment (`# 5c. The calls the Mesen cases moved out of RetroPlug make, each called once on a live
    Game Boy: a declaration naming` / `#     a member the session lacks fails here. A leg of its own, because section 5
    copies one file by name.`) becomes:

```bash
# 5c. The SDK calls the console packs' cases make (declared when they moved out of RetroPlug), each called once on a
#     live Game Boy: a declaration naming a member the session lacks fails here. A leg of its own, because section 5
#     copies one file by name.
```

  - leg 9 (the NES and SMS boot) and `tools/fixtures/ts-harness-console/tests/console.test.ts` are already gone (part
    1's task 17); `bash -n tools/run-cli-ts-tests.sh` after these edits must exit 0.

- [ ] **Step 12: The sanitizer script.** In `tools/run-sanitizer.sh`:
  - lines 18-20 become:

```bash
# Both modes also run the packs (retroplug-packs-test), a live load under audio on retroplug-host-packs with
# instrumented packs (packless/live-load-audio, RETROPLUG_PACKS_BUILD, which holds the fixture console, its cart and
# tsfix-render) and retroplug-classid-test "[pack-followers]".
```

  - line 55: `cmake --build "$builddir" -j"$(nproc)" --target retroplug-host retroplug-dev-packs` becomes
    `cmake --build "$builddir" -j"$(nproc)" --target retroplug-host`.
  - the comment above `echo "==> building retroplug-packs-test (instrumented)"` becomes:

```bash
# The packs, in both modes: a pack loaded on one thread while another plans and a third renders (thread), and the
# loader's libraries and held folders in one process (address). The pack modules (the fixture console's among them)
# are instrumented with the rest, since the sanitizer flags are global.
```

  - in the live-load comment, delete the last sentence (`Mesen is built beside them: in --packs mode
    run-native-tests.mjs exits unless it exists, whatever` / `# file is filtered.`), and the build lines become:

```bash
echo "==> building retroplug-host-packs and the fixture packs (instrumented)"
cmake --build "$builddir" -j"$(nproc)" --target retroplug-host-packs retroplug-consolefix-pack \
    retroplug-consolefix-cart-pack retroplug-ts-fixture-packs
```

- [ ] **Step 13: The three pack scripts.** In the root `package.json`:
  - `test:native:packs`: delete ` retroplug-mesen-pack` from its build list.
  - `test:ui:packs`: delete ` retroplug-mesen-pack` from its build list.
  - `test:cli-ts:packs`: delete ` retroplug-mesen-pack retroplug-mesen-pack-archive` from its build list.

- [ ] **Step 14: The pack hosts stop depending on the Mesen pack.** In `packages/native/CMakeLists.txt`:
  - delete the three-line block `if(TARGET retroplug-mesen-pack)` / `add_dependencies(retroplug-host-packs
    retroplug-mesen-pack)  # the pack its suite loads` / `endif()`;
  - delete the four-line loop `foreach(_pack retroplug-mesen-pack)` ... `endforeach()` after `retroplug-cli-packs`;
  - delete the three-line block `if(TARGET retroplug-mesen-pack)` / `add_dependencies(retroplug-ui-test-packs
    retroplug-mesen-pack)` / `endif()`;
  - the `retroplug-host` comment's last sentence (`It loads the launch packs (src/main.cpp): the native tier's` /
    `# default mode, on the desktop list, gets Mesen from the pack staged beside it (retroplug-dev-packs, below).`)
    becomes `It loads the launch packs (src/main.cpp): the native tier` / `# runs it with the bundled lookup off, so a
    file meets only the packs it puts on RETROPLUG_PACK_PATH.`;
  - the `retroplug-host-packs` comment becomes:

```cmake
# retroplug-host-packs: the same test host on the desktop list, loading the launch packs: the native tier's pack mode
# runs every file on it with RetroPlug's fixture console loaded as a pack from RETROPLUG_PACK_PATH
# (docs/downloadable-packs-m5b-plan.md, `pnpm test:native:packs`). Built by name.
```

  - the `retroplug-cli-packs` comment becomes:

```cmake
# retroplug-cli-packs: the CLI on the desktop list, which installs its packs from their archives; `pnpm
# test:cli-ts:packs` runs the whole CLI suite on it with the fixture console and trackfix installed
# (docs/downloadable-packs-cli-plan.md). Built by name, never released.
```

  - the `retroplug-ui-test-packs` comment becomes:

```cmake
# retroplug-ui-test-packs: the UI harness on the desktop list's app module set and UI bundle, so the UI tier's pack
# mode runs every file with RetroPlug's fixture console loaded as a pack (docs/downloadable-packs-m5b-plan.md, `pnpm
# test:ui:packs`). The harness loads the launch packs already (UiHarness.hpp). Built by name.
```

- [ ] **Step 15: CI's step names.** In `.github/workflows/build.yml` (linux job):
  - the comment `# Mesen built as a whole pack (build/packs/mesen) and loaded at launch into hosts that link no console
    beyond the` / `# Game Boy: the same two tiers, on the pack hosts.` becomes `# The same two tiers on the pack hosts,
    with RetroPlug's fixture console (build/packs/consolefix) loaded at` / `# launch for every file, so every case runs
    with a console that came as a pack.`;
  - `- name: Native tier with Mesen loaded as a pack` becomes `- name: Native tier with the fixture console loaded as a
    pack`;
  - `- name: UI tier with Mesen loaded as a pack` becomes `- name: UI tier with the fixture console loaded as a pack`;
  - `- name: CLI TypeScript harness with Mesen loaded as a pack` becomes `- name: CLI TypeScript harness with the fixture
    packs installed`, and its comment `# The same suite on retroplug-cli-packs, which links no cart, with Mesen
    installed.` becomes `# The same suite on retroplug-cli-packs, with the fixture console and trackfix installed from
    their archives.`

- [ ] **Step 16: Verify.**

```bash
cmake -S . -B build
cmake --build build -j$(nproc); echo "exit=$?"
pnpm test:native; echo "exit=$?"
pnpm test:ui; echo "exit=$?"
pnpm test:native:packs; echo "exit=$?"
pnpm test:ui:packs; echo "exit=$?"
pnpm test:cli-ts; echo "exit=$?"
pnpm test:cli-ts:packs; echo "exit=$?"
git grep -n 'MESEN\|WITHOUT_PACK\|retroplug-mesen-pack' -- packages/retroplug/scripts tools/run-cli-ts-tests.sh \
  tools/run-sanitizer.sh package.json packages/native/CMakeLists.txt
```

Expected: `exit=0` seven times; the grep prints nothing. In the pack modes, a file that fails only because the fixture
console is now loaded at launch (a case that asserts no console pack, or installs consolefix itself) is handled the way
the UI's `CONSOLEFIX_SLUGS` is: for the native runner, add a `const OWN_CONSOLE = new Set([...])` beside
`CONSOLE_FIXTURE_FILES` naming that slug with a one-line reason, and leave `CONSOLEFIX_PACK` and `"consolefix"` out of
its path and must-load list (`PACKS && !OWN_CONSOLE.has(slug)`); never widen it to a file that fails for any other
reason (that is a real failure to investigate).

- [ ] **Step 17: Commit.**

```bash
git add packages/retroplug/scripts/run-native-tests.mjs packages/retroplug/scripts/run-ui-tests.mjs \
  packages/retroplug/scripts/lib/nativeBundle.mjs packages/retroplug/scripts/run-plugin-tests.mjs \
  packages/retroplug/test-native/_packsPrelude.ts packages/retroplug/test-ui/_packsPrelude.ts \
  tools/run-cli-ts-tests.sh tools/run-sanitizer.sh package.json packages/native/CMakeLists.txt \
  .github/workflows/build.yml
git commit -m "test: the pack tiers load the fixture console, and no runner or harness needs the Mesen pack" \
  -m "The pack modes run every file with RetroPlug's fixture console loaded as a pack at launch; no mode reads packs
beside a binary; RP_TEST_WITHOUT_PACK and the Mesen build checks go, and the CLI's pack mode installs the fixture
packs alone."
```

---

### Task 4: The `dev` list folds into `desktop`; no build stages a pack

Dropping `mesen` from `retroplug.products.dev` leaves `dev` equal to `desktop`, so `dev` is deleted and `desktop`
becomes the union list every other list is a subsequence of. What each user becomes:

| User | Becomes |
|---|---|
| `retroplug.products.dev` (root `package.json`) | deleted; `desktop` is the union |
| `RP_DEV_PACKAGES` (root `CMakeLists.txt`) | deleted; its users read `RP_DESKTOP_PACKAGES` (already set from `desktop`) |
| the root's `retroplug_package()` loop | iterates `RP_DESKTOP_PACKAGES` |
| `retroplug_check_product_lists` | holds every list but `desktop` to `desktop` |
| `retroplug_check_shipped`, its call, the `shipped-dev-only` configure case | deleted: a package only the dev list carried was its whole subject; AGENTS.md gets a rule in its place (every listed package ships) |
| `retroplug_examples` | iterates `RP_DESKTOP_PACKAGES` |
| product bundles: the `dev` set (the shell's own tree, `build/native`, unsuffixed targets) | the `desktop` set is now that tree; `build/products/desktop/` is no longer written, and the desktop bundle targets lose their `-desktop` suffix (`retroplug-app-modules`, `retroplug-script-bundle`, `retroplug-cli-bundle`, ...) |
| `retroplug-render-host-test`, `retroplug-products-test`, the Node addon (`PACKAGES ${RP_DEV_PACKAGES}`) | `PACKAGES ${RP_DESKTOP_PACKAGES}` |
| `retroplug-audio-test`, `retroplug-engine-graph-test` (`${RP_PRODUCT_PACKAGES_desktop}`, "the dev list without mesen") | unchanged list, comment says "the desktop list" |
| the TS generator's `DEV = "dev"` (the shell's tree, the default product) | `UNION = "desktop"`, exported |
| `typecheck-products.mjs`'s skip of `dev` | skips `UNION` (the shell's own program covers it) |
| the native and UI runners' product tree (`build/products/desktop/...`) | none: `desktop` bundles from the shell's tree with no redirect plugin |
| the pure tier's runner (part 1's task 21: `generate({ product: "desktop" })`, `DESKTOP_TREE`, `productGenerated({ dir: DESKTOP_TREE, alsoFrom: IMPORTERS })`) | `generate()` alone and no plugin: the default product is now `desktop`, written into the shell's own tree, which is what the bundles read |
| `tools/product-generated.js`'s `alsoFrom` option (part 1's task 4, whose one caller was that runner) | removed, back to `productGenerated({ dir })` |
| `product-registrations.json` | the three `rp.mesen.*` ids leave the rows of `retroplug-node`, `retroplug-products-test` and `retroplug-render-host-test` |
| `registry.test.ts`'s "the dev product holds every real cart it registers active" | the same case, named for the desktop product (the file imports part 1's stub `nes` console, so every cart is active) |

**Files:**
- Modify: `package.json`, `CMakeLists.txt`, `cmake/packages.cmake`, `cmake/packs.cmake:360`,
  `packages/native/cmake/product-bundles.cmake`, `packages/native/CMakeLists.txt`, `packages/native/cmake/node-addon.cmake`,
  `packages/native/cmake/tests.cmake`, `packages/native/cmake/warnings.cmake`,
  `packages/native/test/packages/product-lists/CMakeLists.txt`,
  `packages/native/test/engine-graph/golden/product-registrations.json`,
  `packages/native/src/host/packs/PackDirs.hpp:55-58`, `packages/native/test/packs/console-fixture/README.md:7-8`
- Modify: `packages/retroplug/package.json`, `pnpm-lock.yaml`
- Modify: `packages/retroplug/scripts/lib/packages.mjs`, `packages/retroplug/scripts/lib/nativeBundle.mjs`,
  `packages/retroplug/scripts/run-ui-tests.mjs`, `packages/retroplug/scripts/run-tests.mjs`,
  `packages/retroplug/scripts/typecheck-products.mjs`, `tools/product-generated.js`
- Modify: `packages/retroplug/test/packages/{run-generator.mjs,packages-generator.test.ts}`,
  `packages/retroplug/test/packages/fixtures/tree/package.json`,
  `packages/retroplug/test/packages/fixtures/expected/{consoles,menus,packages,placers,protocol,scriptNodes,views}.ts`,
  `packages/retroplug/test/script/{bundleInputs.mjs,bundle-protocol.test.ts,shared-modules.test.ts}`,
  `packages/retroplug/test/cli/cli.test.ts:22`, `packages/retroplug/test/consoles/registry.test.ts` (one case)
- Modify: `.github/workflows/release.yml`, `.github/workflows/build.yml` (four artifact lists), `build.sh:13`,
  `build.bat:13,167`, `tools/sync-cli-to-bliptoaster.sh`, `AGENTS.md` (`tools/run-reaper-suite.sh` already builds no
  `retroplug-dev-packs`: part 1's task 18)
- Delete: `cmake/stage-dev-packs.cmake`

- [ ] **Step 1: The manifest.** In the root `package.json`, delete the two lines of `"dev": [...]` under
  `retroplug.products` (from `"dev": ["core", ...` through `"mgb", "lsdj", ..., "mesen", "host-io", "native"],`).
  `desktop` is then the first list.

- [ ] **Step 2: The root configure.**
  - Lines 283-287 become:

```cmake
# The packages the desktop list carries (retroplug_product); a product that differs from it lists its own.
# The LIST is the root package.json's retroplug.products.desktop, the one both languages hold every other list to (each
# is its subsequence), so it is the union. CMake and the TS generator (packages/retroplug/scripts/lib/packages.mjs)
# read the same lists, so the two languages cannot register different products, and a package follows the ones it
# depends on (the generator refuses a list that does not).
```

  - Delete lines 334-336 (`if(NOT DEFINED RP_PRODUCT_PACKAGES_dev)` ... `endif()`) and line 340
    (`set(RP_DEV_PACKAGES "${RP_PRODUCT_PACKAGES_dev}")`). Line 341's comment becomes `# The shipped desktop product's
    list (the standalone's hosts, the CLI, retroplug-sdl), and the union every other list is held to.`
  - Lines 346-347 become `# A list that is not the desktop list is its subsequence, which packages.cmake's rule refuses
    otherwise (and the TS` / `# generator does, with its own words, writing the product's tree from the list).`
  - Delete lines 384-388 (the `RETROPLUG_DEV_PACKS` comment, `option(...)` and the blank line after it).
  - Line 389's `# Every package the dev list names is registered by iterating that list,` becomes
    `# Every package the desktop list names is registered by iterating that list,`.
  - Line 403: `foreach(_rp_package IN LISTS _rp_first_packages _rp_test_packages RP_DESKTOP_PACKAGES _rp_last_packages)`.
  - Delete lines 406-415 (the blank line, the two-line `# A release links no Mesen ...` comment and the
    `if(NOT RETROPLUG_DEV_PACKS)` ... `endif()` block).

- [ ] **Step 3: `cmake/packages.cmake`.**
  - In `retroplug_check_product_lists` (comment from line 1625, function to 1656): every `dev` becomes `desktop`:
    the comment's `every list but the dev list` and `the dev list's own` become `every list but the desktop list` and
    `the desktop list's own`; `if(_rp_name STREQUAL "dev")` becomes `if(_rp_name STREQUAL "desktop")`;
    `list(FIND RP_DEV_PACKAGES ...` becomes `list(FIND RP_DESKTOP_PACKAGES ...`; the three message fragments
    `"retroplug.products.dev does not"`, `"retroplug.products.dev has it in: a product list is a subsequence of the "`
    and `"dev list's"` become `"retroplug.products.desktop does not"`,
    `"retroplug.products.desktop has it in: a product list is a subsequence of the "` and `"desktop list's"`.
  - Delete `retroplug_check_shipped` whole: its comment (from `# retroplug_check_shipped(<product>...): a product a
    release packages`) through its `endfunction()`, and the blank line after it.
  - Line 1689 (in `retroplug_product`'s comment): `a product says it carries a different set from the dev list's` becomes
    `a product says it carries a different set from the desktop list's`.
  - Lines 2024-2025: `(every test binary naming RP_DEV_PACKAGES shares the dev list's)` becomes
    `(every test binary naming RP_DESKTOP_PACKAGES shares the desktop list's)`.
  - Line 2675 (`retroplug_examples`): `foreach(_package IN LISTS RP_DESKTOP_PACKAGES)`.

- [ ] **Step 4: `packages/native/cmake/product-bundles.cmake`.**
  - Lines 7-11 become:

```cmake
# The desktop list's four bundles are the shell's own tree's, written under the binary directory's native/, the paths
# every existing reference reads; every other list (the plugin's, the pack host's) has its own set, under
# build/products/<name>/, built from the tree the generator writes for that list
# (docs/modular-graph-phase-f5a-design.md section 7.2). A product's packages are one of the root manifest's lists:
# retroplug_product() refuses packages that are no list's, since a bundle set is built from a list's tree.
```

  - Line 23: `# The dev list's are the shell's own tree's` becomes `# The desktop list's are the shell's own tree's`.
  - Line 54: `if(_key STREQUAL "desktop")`.
  - Line 82: `(the dev list's is the` becomes `(the desktop list's is the`.
  - Lines 204 and 206: `(build/native for the dev list)` and `empty for the dev list (the shell's)` become
    `(build/native for the desktop list)` and `empty for the desktop list (the shell's)`.
  - Lines 220-226 become:

```cmake
# The desktop list's set, the shell's own tree (build/native), which the standalone's hosts, the CLI and retroplug-sdl
# embed (CP_BUNDLE_C, UI_BUNDLE_C, APP_MODULES_C), made first so a product whose packages equal it shares it.
# A product declared with LIST <name> gets its own set through retroplug_product().
set_property(GLOBAL PROPERTY RP_BUNDLE_PACKAGES_desktop "${RP_PRODUCT_PACKAGES_desktop}")
retroplug_bundles(desktop)
```

    (the three `set(CP_BUNDLE_C ...)`, `set(UI_BUNDLE_C ...)`, `set(APP_MODULES_C ...)` lines after it stay).

- [ ] **Step 5: `packages/native/CMakeLists.txt`.**
  - `retroplug_product(retroplug-render-host-test PACKAGES ${RP_DEV_PACKAGES})` becomes
    `retroplug_product(retroplug-render-host-test PACKAGES ${RP_DESKTOP_PACKAGES})`.
  - Delete the whole dev-packs block: from `# --- The development packs beside the dev build's binaries
    (docs/downloadable-packs-part2-design.md section 2).` through the `endif()` after
    `message(STATUS "no Mesen pack on this platform: the dev build's binaries have no NES, GBA or SMS")`, and the blank
    line after it.
  - Delete the three lines `# The products a release packages link no package only the dev list carries (Mesen):
    retroplug-sdl too, which is built` / ``# by `all` and ships once the standalone is release-ready.`` /
    `retroplug_check_shipped(retroplug retroplug-cli retroplug-sdl)` and the blank line after them.
  - `git rm cmake/stage-dev-packs.cmake`.
  - `cmake/packs.cmake` line 360: `# The version folder the module is staged in, for a target that copies the pack
    elsewhere (retroplug-dev-packs).` becomes `# The version folder the module is staged in, for a target that copies the
    pack elsewhere.`

- [ ] **Step 6: The other dev-list binaries and comments.**
  - `packages/native/cmake/node-addon.cmake` lines 44-45 become `# The desktop list: the addon is never released, and it
    loads no pack (spec/07).` / `retroplug_product(retroplug-node PACKAGES ${RP_DESKTOP_PACKAGES})`.
  - `packages/native/cmake/tests.cmake` lines 116 and 195: the trailing comment `# the dev list without mesen: it loads
    no Mesen core` becomes `# the desktop list`.
  - `tests.cmake` lines 216-225 become:

```cmake
# The product table and its golden (test/engine-graph/Packages.test.cpp): a binary of its own, since the table must link
# every package any product names (cmake/packages.cmake, retroplug_product_table). It runs no core: it reads each
# product's registration and constructs an Engine that holds one product's packages.
retroplug_add_test_binary(
    NAME     retroplug-products-test
    SOURCES  test/engine-graph/Packages.test.cpp       # each product registers the node types its golden row holds
    LIBS     retroplug-backend                         # Engine, the graph and the script host
    PACKAGES ${RP_DESKTOP_PACKAGES}
```

    (its `DEFS` line stays).
  - `tests.cmake` lines 708-709: delete `"shipped-dev-only|refused|carries beta, which only retroplug.products.dev
    lists")` and close the list on the line before it, which becomes
    `"device-with-backends|refused|a device product links no audio backend, so AUDIO_BACKENDS names nothing it could")`.
  - `packages/native/test/packages/product-lists/CMakeLists.txt`: delete the header's two lines describing
    `shipped-dev-only`; `subsequence-out-of-order  a list that reverses the dev list's order` becomes
    `subsequence-out-of-order  a list that reverses the desktop list's order`; lines 32-41 become:

```cmake
# The root configure's globals, as it reads them from the root manifest: a list is only judged against the desktop
# list's.
set(RP_DESKTOP_PACKAGES "alpha;beta")
set(RP_PRODUCT_PACKAGES_desktop "alpha;beta")
set(RP_PRODUCT_PACKAGES_out-of-order "beta;alpha")
set(RP_PRODUCT_PACKAGES_twice "alpha;alpha")
# One list at a time, so the case under test is the one the rule reaches first (the rule walks the names in order).
if(PRODUCT_LIST_CASE STREQUAL "subsequence-twice")
    set(RP_PRODUCT_LIST_NAMES "desktop;twice")
else()
    set(RP_PRODUCT_LIST_NAMES "desktop;out-of-order")
endif()
```

    `retroplug_product(rp_fixture_product LIST dev PACKAGES alpha)` becomes
    `retroplug_product(rp_fixture_product LIST desktop PACKAGES alpha)`; delete the
    `elseif(PRODUCT_LIST_CASE STREQUAL "shipped-dev-only")` branch (its comment and five body lines).
  - `packages/native/cmake/warnings.cmake`: line 12 `the vendored subtrees (mesen, sameboy,` becomes
    `the vendored subtrees (sameboy,`; line 35 `retroplug-sameboy retroplug-mesen retroplug-host-io` becomes
    `retroplug-sameboy retroplug-host-io`; line 37 `retroplug-sameboy-test retroplug-mesen-test` becomes
    `retroplug-sameboy-test`, and line 36's comment `# The console packages' test binaries,` becomes
    `# The console package's test binary,`; line 96 `-- the same treatment sameboy/mesen/vcpkg get --` becomes
    `-- the same treatment sameboy/vcpkg get --` (the file's `--` is two hyphens, kept).
  - `packages/native/src/host/packs/PackDirs.hpp` lines 55-58 become:

```cpp
// packsBeside(moduleDir()): the development packs a consumer's CLI kit carries beside its binary
// (docs/downloadable-packs-part2-design.md section 2; no RetroPlug build stages any). RETROPLUG_NO_BUNDLED_PACKS=1
// answers none, for a host that must start without them (every test tier's hosts, and a test of a missing pack).
```

  - `packages/native/test/packs/console-fixture/README.md` lines 7-8: ``it is never staged beside a binary (not in
    `retroplug-dev-packs`): a test puts`` becomes `it is never staged beside a binary: a test puts`.

- [ ] **Step 7: The generator.** In `packages/retroplug/scripts/lib/packages.mjs`:
  - lines 103-106 become:

```js
// The list the shell's own tree is generated from (src/generated, ui/generated, cli/generated), and the reference every
// other list is a subsequence of: the union, so the typecheck and the pure tier see every package. It is the shipped
// desktop product's list; a product that carries less (`plugin`, `packs-host`) has a tree of its own under the build
// directory.
export const UNION = "desktop";
```

  - every use of the identifier `DEV` becomes `UNION` (lines 257, 267, 591, 610, 1686, 1698, 1700, 1722, 1723, 1729,
    1742, 1893, 1939); the local `const dev = products[DEV];` (line 1698) becomes `const base = products[UNION];`, and
    its readers `!Array.isArray(dev) || !dev.length` (1699), `validateList(dev, DEV)` (1722) and `dev.indexOf(name, at)`
    (1727) read `base`;
  - in the comments at lines 51-52, 92, 109, 254-255, 266, 611, 625, 1141, 1310, 1681, 1702, 1704, 1738 and 1894,
    `the dev list` becomes `the desktop list` (and `the DEV list` at 254 becomes `the UNION list`); line 1137's
    `A non-dev product's` becomes `A non-desktop product's`.
  - `packages/retroplug/scripts/typecheck-products.mjs`: lines 2-3 become `// Type-checks every non-desktop product's
    generated tree (docs/modular-graph-phase-f5a-design.md sections 7.2 and 11,` / `// item 5): for each list the root
    package.json's retroplug.products declares but the desktop list, the generator writes`; line 30's comment says
    `The desktop list's tree` for `The dev list's tree`; line 31 becomes `  if (product === UNION) continue;`; the
    import becomes `import { generate, UNION } from "./lib/packages.mjs";`.
  - `tools/product-generated.js`: in the comments at lines 2, 7, 16, 42, 48 and 69, `dev list` / `DEV list` becomes
    `desktop list`; line 80's message `one of the dev list's generated ` becomes `one of the desktop list's generated `.

- [ ] **Step 8: The runners read the shell's tree for `desktop`.**
  - `packages/retroplug/scripts/lib/nativeBundle.mjs`: add `import { UNION } from "./packages.mjs";` beside the other
    imports; line 31 becomes

```js
/** The generated registries of `product`, which a bundle reads in place of src/generated; none for the union list,
 *  whose registries are the shell's own src/generated. */
export const productTree = (product) =>
  product === UNION ? undefined : join(REPO, "build/products", product, "packages/retroplug");
```

    and the `plugins:` line becomes `plugins: [productGenerated({ dir: productTree(product) })].filter(Boolean),`.
  - `packages/retroplug/scripts/run-ui-tests.mjs`: the import becomes
    `import { generate, UNION } from "./lib/packages.mjs";`; `const PRODUCT_TREE = ...` becomes

```js
const PRODUCT_TREE =
  MODE.product === UNION ? undefined : join(REPO, "build/products", MODE.product, "packages/retroplug");
```

    and both `plugins: [productGenerated({ dir: PRODUCT_TREE })],` lines become
    `plugins: [productGenerated({ dir: PRODUCT_TREE })].filter(Boolean),`.
  - `packages/retroplug/scripts/run-tests.mjs` (as part 1's task 21 left it): delete the block after `generate();`,
    from its comment `// Every file is bundled against the desktop product's registries` through
    `const IMPORTERS = [join(PKG, "test"), join(PKG, "testing")];` (the `generate({ product: "desktop" })` call,
    `productGenerated`'s `createRequire`, `DESKTOP_TREE` and `IMPORTERS`); in `runOne`'s `build({ ... })` options delete
    `      plugins: [productGenerated({ dir: DESKTOP_TREE, alsoFrom: IMPORTERS })],`; drop `createRequire` from the
    `node:module` import if nothing else reads it (delete the import line if it held only that). Directly above
    `generate();` put:

```js
// The pure tier bundles against the shell's own generated tree, the desktop list's (the union every product is held
// to): test/_stubNes.ts claims `nes` there with no other console claiming it.
```

  - `tools/product-generated.js`: the `alsoFrom` option goes with its one caller. `function productGenerated({ dir,
    alsoFrom = [] } = {}) {` becomes `function productGenerated({ dir } = {}) {`; delete the `importerTrees` block part 1
    added (its two-line comment and the `const importerTrees = [ ... ];` statement); the line
    `        if (!importerTrees.some((tree) => under(importer, tree))) return undefined;` becomes
    `        if (!["src", "ui", "cli"].some((tree) => under(importer, path.join(SHELL, tree)))) return undefined;`;
    in the header delete the clause `(but from a folder the caller names in `alsoFrom`)` and the usage line
    `//   productGenerated({ dir, alsoFrom: ["<more importer folders>"] })`.
    Confirm with `git grep -n alsoFrom` (no output).

- [ ] **Step 9: The generator's tests and fixtures.**
  - `test/packages/fixtures/tree/package.json`: `"dev": ["zeta", "alpha", "beta"],` becomes
    `"desktop": ["zeta", "alpha", "beta"],`.
  - `test/packages/run-generator.mjs`: line 91 `json.retroplug.products.dev = names;` becomes
    `json.retroplug.products.desktop = names;`; line 458 `dev: outputs()` becomes `union: outputs()`; the comments at
    lines 13, 453-454, 462, 1121-1123 say `desktop list` / `UNION list` for `dev list` / `DEV list`.
  - `test/packages/packages-generator.test.ts`: lines 396-397 read `report.union`; the expected messages at 421 and 430
    say `retroplug.products.desktop:` for `retroplug.products.dev:`; test titles and comments that say `the dev list`
    say `the desktop list`.
  - `test/packages/fixtures/expected/*.ts` (seven files): line 1's `from the dev product's package list` becomes
    `from the desktop product's package list`; `packages.ts` line 2's `retroplug.products.dev)` becomes
    `retroplug.products.desktop)`; `menus.ts` and `placers.ts` line 7's `` `retroplug.products.dev` `` becomes
    `` `retroplug.products.desktop` ``.
  - `test/script/bundleInputs.mjs` lines 20-23: `retroplug.products.dev` becomes `retroplug.products.desktop` (twice),
    and the comment's `the dev product's packages` becomes `the desktop product's packages`.
  - `test/script/bundle-protocol.test.ts` line 70: `product = "dev"` becomes `product = "desktop"`.
  - `test/script/shared-modules.test.ts`: delete the case `test("the desktop cli set is built from its own generated
    tree and carries no tool its list leaves out", ...)` whole (lines 133-142): the desktop set is now the shell's own
    tree, which the `"the cli set holds the shape ..."` case above it holds, and its last assertion named Mesen.
  - `test/cli/cli.test.ts` line 22: `` `retroplug.products.dev` `` becomes `` `retroplug.products.desktop` ``.
  - `test/consoles/registry.test.ts`, the case `"the dev product holds every real cart it registers active"`: the name
    becomes `"the desktop product holds every real cart it registers active, once a console claims its platform"`, and
    its comment's `in the dev product` / `since the dev list links every console package` become `in the desktop product
    (with the stub nes console this file imports)` / `since the stub claims the one platform a built-in cart names`.
    The assertions stay (part 1's stub, imported by this file, claims `nes`).

- [ ] **Step 10: The shell stops declaring Mesen.** In `packages/retroplug/package.json`, delete the line
  `"@retroplug/mesen": "workspace:*",` (line 18). Then:

```bash
pnpm install; echo "exit=$?"
git diff --stat pnpm-lock.yaml
```

Expected: `exit=0`; the lockfile diff removes the shell importer's `'@retroplug/mesen'` link (two to four lines). The
`packages/mesen` importer stays until task 7.

- [ ] **Step 11: The registration golden.** In
  `packages/native/test/engine-graph/golden/product-registrations.json`, delete the three consecutive lines
  `"rp.mesen.nes",` / `"rp.mesen.gba",` / `"rp.mesen.sms",` in each of the rows `retroplug-node`,
  `retroplug-products-test` and `retroplug-render-host-test` (nine lines; each block sits between `"rp.n8.midi-policy",`
  and `"rp.host.midi-in",`, so the JSON stays valid). Hand-edited rather than re-recorded: the dump
  (`RP_PRODUCT_REGISTRATIONS_UPDATE=1 build/bin/retroplug-products-test "[packages-dump]"`) writes only the products
  this configure declares, and the `retroplug-node` row is an opt-in one (`RETROPLUG_NODE_ADDON`). Cross-check after the
  build:

```bash
build/bin/retroplug-products-test "[packages-dump]" 2>&1 | grep -c 'rp\.mesen'
build/bin/retroplug-products-test "[packages]"; echo "exit=$?"
```

Expected: `0`, then `exit=0`.

- [ ] **Step 12: CI and release.**
  - `.github/workflows/build.yml`: in each of the four `Upload artifacts` steps, delete the comment line
    `# build/bin/packs is what the dev build stages beside its binaries (the Mesen pack: NES, GBA, SMS, GG).` and the
    path line `build/bin/packs`.
  - `.github/workflows/release.yml`:
    - linux job: delete the four comment lines above `- name: Build` (`# Nothing a release builds links Mesen now ...`
      through `# handheld.`); `run: ./build.sh -DRETROPLUG_MESEN_LTO=ON -DRETROPLUG_DEV_PACKS=OFF` becomes
      `run: ./build.sh`.
    - linux-arm64 job: delete `# Nothing this build links is Mesen (see the linux job's comment on
      RETROPLUG_DEV_PACKS).`; its `run:` becomes `run: ./build.sh`.
    - windows job: delete the same comment line; `run: build.bat -DRETROPLUG_MESEN_LTO=ON -DRETROPLUG_DEV_PACKS=OFF`
      becomes `run: build.bat`.
    - macos job: delete `# RETROPLUG_DEV_PACKS=OFF: nothing this build links is Mesen (see the linux job's comment).`;
      in the configure, `-DRETROPLUG_SDL2_FRAMEWORK=ON \` becomes `-DRETROPLUG_SDL2_FRAMEWORK=ON` and the two lines
      `-DRETROPLUG_MESEN_LTO=ON \` and `-DRETROPLUG_DEV_PACKS=OFF` are deleted.
    - the four packaging guards: `# No pack ships in a release yet (docs/downloadable-packs-part2-design.md): a staged
      packs/ folder would put` / `# Mesen in the zip.` becomes `# No pack ships in a release yet
      (docs/downloadable-packs-part2-design.md): a packs/ folder` / `# in dist/ would put one in the zip.` (the Windows
      one says `packs folder`, as now). The checks themselves stay.
  - `build.sh` line 13 and `build.bat` lines 13 and 167: `-DRETROPLUG_MESEN_LTO=ON (what release.yml passes)` becomes
    `-DRETROPLUG_NODE_ADDON=ON (the opt-in Node addon)` (keep each line's prefix: `#                           # `,
    `rem                          # `, `echo                          # `).

- [ ] **Step 13: The last tool that built `retroplug-dev-packs`.**
  - `tools/sync-cli-to-bliptoaster.sh`: lines 13-14 (`#   packs/               the packs the dev build stages (Mesen)
    and BlipToaster's own pack, built from the consumer's` / `#                        own retroplug/ folder by
    tools/bliptoaster-pack.sh; the CLI loads them from beside itself.`) become:

```bash
#   packs/               BlipToaster's own pack, built from the consumer's own retroplug/ folder by
#                        tools/bliptoaster-pack.sh, and any further pack version folders RP_SYNC_PACKS names
#                        (colon-separated, e.g. a console pack's own build); the CLI loads them from beside itself.
```

    lines 36-37 become `echo "==> building ${BINS[*]}"` / `node "$REPO/scripts/cmake-build.js" "${BINS[@]}"`; and the
    block from `# The packs the dev build stages beside its binaries (build/bin/packs/: Mesen, which the CLI no longer
    links), copied` through `cp -R "$REPO/build/bin/packs" "$DEST_KIT/bin/packs"` becomes:

```bash
# The packs beside the synced CLI, which loads them from there as development packs (docs/downloadable-packs-part2-
# design.md section 2). The folder is this script's, replaced whole, so a pack no longer synced does not linger. No
# RetroPlug build stages a console pack: RP_SYNC_PACKS names the version folders to copy (a console pack's own build,
# such as its repo's build/packs/<id>/<version>); without it the consumer installs its console pack from the index
# (retroplug-cli pack install <id>).
rm -rf "$DEST_KIT/bin/packs"
mkdir -p "$DEST_KIT/bin/packs"
IFS=: read -r -a SYNC_PACKS <<<"${RP_SYNC_PACKS:-}"
for pack in "${SYNC_PACKS[@]}"; do
	[ -n "$pack" ] || continue
	if [ ! -f "$pack/pack.json" ]; then
		echo "error: RP_SYNC_PACKS names $pack, which is not a pack's version folder (no pack.json)" >&2
		exit 1
	fi
	id="$(node -e 'console.log(require(require("path").resolve(process.argv[1])).id)' "$pack/pack.json")"
	mkdir -p "$DEST_KIT/bin/packs/$id"
	cp -R "$pack" "$DEST_KIT/bin/packs/$id/$(basename "$pack")"
done
```

    (the BlipToaster pack block after it is unchanged).

- [ ] **Step 14: AGENTS.md: the shipped-products rule gets its successor.** Replace the two lines
  ``- **No shipped product links a package only the `dev` list carries**: Mesen reaches a shipped binary as a pack`` /
  ``  (`retroplug_check_shipped`; [spec/06](spec/06-build-test.md#the-packages)).`` with:

```markdown
- **Every package a product list names ships**: a package that may not reach a shipped binary (GPL code among them)
  is no list's; it is a pack of its own repo ([spec/06](spec/06-build-test.md#the-packages)).
```

  (Task 6 does not touch this rule again.)

- [ ] **Step 15: Verify.** The configure re-runs the product-list fixtures (`product-lists-*` cases in tests.cmake).
  This is the first run of the pure tier and the typecheck without Mesen's TS halves: a failure there from a test that
  still reads a Mesen descriptor (a `nesRom()` classified through the registry, a `mesen` role parsed) is a part 1
  leftover (the rule above); the real-cart case of step 9 is this task's.

```bash
cmake -S . -B build; echo "exit=$?"
grep -c 'retroplug-mesen\|RETROPLUG_DEV_PACKS' build/CMakeCache.txt
cmake --build build -j$(nproc); echo "exit=$?"
ls build/products
pnpm typecheck; echo "exit=$?"
pnpm check:boundaries; echo "exit=$?"
pnpm test; echo "exit=$?"
pnpm test:native; echo "exit=$?"
pnpm test:ui; echo "exit=$?"
pnpm test:plugin; echo "exit=$?"
pnpm test:native:packs; echo "exit=$?"
pnpm test:ui:packs; echo "exit=$?"
pnpm test:cli-ts; echo "exit=$?"
pnpm test:cli-ts:packs; echo "exit=$?"
pnpm sdl:smoke; echo "exit=$?"
git grep -n 'RP_DEV_PACKAGES\|PRODUCT_PACKAGES_dev\|products\.dev\|retroplug_check_shipped\|RETROPLUG_DEV_PACKS\|retroplug-dev-packs\|RETROPLUG_MESEN_LTO\|stage-dev-packs' \
  -- ':!docs' ':!spec' ':!*.md'
head -2 packages/retroplug/src/generated/packages.ts; grep -c mesen packages/retroplug/src/generated/*.ts
```

Expected: every `exit=0`. The `CMakeCache.txt` count may be non-zero (a cache entry an older configure wrote: harmless,
and never wiped); `ls build/products` may still list an old `desktop/` folder from before (stale and unread; leave it)
and lists `packs-host` and `plugin`. The `git grep` prints nothing. The generated header reads `from the desktop
product's package list`, and every `grep -c` count is `0`.

- [ ] **Step 16: Commit.**

```bash
git add package.json CMakeLists.txt cmake/packages.cmake cmake/packs.cmake \
  packages/native/cmake/product-bundles.cmake packages/native/CMakeLists.txt packages/native/cmake/node-addon.cmake \
  packages/native/cmake/tests.cmake packages/native/cmake/warnings.cmake \
  packages/native/test/packages/product-lists/CMakeLists.txt \
  packages/native/test/engine-graph/golden/product-registrations.json packages/native/src/host/packs/PackDirs.hpp \
  packages/native/test/packs/console-fixture/README.md packages/retroplug/package.json pnpm-lock.yaml \
  packages/retroplug/scripts/lib/packages.mjs packages/retroplug/scripts/lib/nativeBundle.mjs \
  packages/retroplug/scripts/run-ui-tests.mjs packages/retroplug/scripts/run-tests.mjs \
  packages/retroplug/scripts/typecheck-products.mjs tools/product-generated.js \
  packages/retroplug/test/packages/run-generator.mjs packages/retroplug/test/packages/packages-generator.test.ts \
  packages/retroplug/test/packages/fixtures/tree/package.json packages/retroplug/test/packages/fixtures/expected \
  packages/retroplug/test/script/bundleInputs.mjs packages/retroplug/test/script/bundle-protocol.test.ts \
  packages/retroplug/test/script/shared-modules.test.ts packages/retroplug/test/cli/cli.test.ts \
  packages/retroplug/test/consoles/registry.test.ts \
  .github/workflows/build.yml .github/workflows/release.yml build.sh build.bat \
  tools/sync-cli-to-bliptoaster.sh AGENTS.md
git commit -m "packages: the dev list folds into desktop, and no build stages a pack beside its binaries" \
  -m "With mesen off it, the dev list equalled desktop: desktop is now the union every list is held to and the shell's
own tree. retroplug_check_shipped (AGENTS.md keeps the rule), RETROPLUG_DEV_PACKS, retroplug-dev-packs and the
release's Mesen flags go; the registration golden loses the three rp.mesen ids."
```

(`cmake/stage-dev-packs.cmake`'s `git rm` is already staged.)

---

### Task 5: The downstream jobs and the live index check leave (they are `packs-ci`'s now)

Starts only if task 1 step 7 found a green `packs-ci` run. The template and approach-C steps already moved to
`sdk-fixture` (task 2), so `mesen-downstream` holds nothing RetroPlug keeps.

**Files:**
- Modify: `.github/workflows/build.yml` (three jobs and one step deleted), root `package.json` (`build:mesen-all`),
  `.gitignore:26-28`
- Delete: `.github/downstream/smsggdj.json`, `.github/downstream/risa.json`, `.github/workflows/pack-index-live.yml`,
  `tools/build-mesen-all-consoles.sh`

- [ ] **Step 1: The three jobs.** In `.github/workflows/build.yml`, delete from the comment line
  `# The first-party Mesen pack (the packages/mesen submodule, tommitytom/RetroPlug-mesen) built and tested out of tree`
  through the end of the file (`mesen-downstream`, `smsggdj-downstream` and `risa-downstream` with their comments). The
  file then ends with the `sdk-fixture` job's last step; make sure it ends with exactly one newline.

- [ ] **Step 2: The compile-out proof.** In the linux job, delete the five-line comment `# The Mesen compile-out proof
  (docs/modular-graph-phase-f2-design.md section 11): ...` through `# run.`, the step
  `- name: Mesen compile-out proof (consoles OFF, -O0)` with its `run: tools/build-mesen-all-consoles.sh --off`, and
  the blank line after it. (The proof is the Mesen repo's; task 1 step 7 checked that repo carries its own copy.)

- [ ] **Step 3: The files.**

```bash
git rm .github/downstream/smsggdj.json .github/downstream/risa.json .github/workflows/pack-index-live.yml \
  tools/build-mesen-all-consoles.sh
```

  In the root `package.json`, delete the line `"build:mesen-all": "tools/build-mesen-all-consoles.sh",`. In
  `.gitignore`, delete lines 26-28 (`# the Mesen all-consoles build dirs (tools/build-mesen-all-consoles.sh: ON, and
  --off at -O0)`, `/build-mesen-all/`, `/build-mesen-all-off/`).

- [ ] **Step 4: Verify.**

```bash
node -e 'const y=require("fs").readFileSync(".github/workflows/build.yml","utf8"); for (const j of ["linux","linux-arm64","windows","macos","sdk-fixture"]) if (!new RegExp("^  "+j+":$","m").test(y)) throw new Error("missing job "+j); for (const j of ["mesen-downstream","smsggdj-downstream","risa-downstream"]) if (new RegExp("^  "+j+":$","m").test(y)) throw new Error("job still there: "+j); console.log("jobs ok")'
git grep -n -i 'downstream\|build-mesen-all\|pack-index-live' -- .github package.json .gitignore tools
pnpm check:docs; echo "exit=$?"
```

Expected: `jobs ok`; the grep prints nothing; `exit=0` (if a live doc linked a deleted file, task 6's text for that
line is applied now and staged with this commit). If `actionlint` is installed, `actionlint .github/workflows/build.yml`
prints nothing.

- [ ] **Step 5: Commit.**

```bash
git add .github/workflows/build.yml package.json .gitignore
git commit -m "ci: the downstream jobs and the live index check move to retroplug-packs' packs-ci" \
  -m "mesen-downstream, smsggdj-downstream, risa-downstream, their pins and pack-index-live leave build.yml; packs-ci
builds every index entry against a chosen commit's SDK, its dispatch input in the pins' place. The Mesen compile-out
proof is the Mesen repo's."
```

---

### Task 6: The docs say a NES pack (design 2.6)

AGENTS.md, README, the specs, the live docs under `docs/` and the two skills stop describing Mesen as part of RetroPlug.
This commit lands before task 7 because `pnpm check:docs` exempts a link into a submodule only while it is one.

How to apply these steps:
- Line numbers are at 838aa1e41 and move with parts 1 to 3's commits: find each passage by its quoted beginning and end,
  and re-read the whole section first. Where part 1 already rewrote a passage, change only what is still false.
- Replacement text is complete; wrap at 120 columns, no em dash (a kept passage that has one gets a colon or a comma).
- `docs/*-plan.md` records are history: `tools/check-doc-links.mjs` only warns on a dead link in one, and they are never
  edited. The dated designs and sketches below get only their link targets repointed.
- Text a step marks as "carry to ..." (a Mesen repo, smsggdj, risa or retroplug-packs work entry) does not go into this
  tree: collect it, verbatim, in `.superpowers/mesen-extraction/carry-to-other-repos.md` (gitignored) for the user to
  hand to those repos' work lists, and name the file in the final report.
- A count or slug a step could not verify (parity counts, file counts, a test's case names) is checked against the tree
  before writing it; the step's note says which.

**Files:** `AGENTS.md`, `README.md`, `packages/retroplug/README.md`, `spec/README.md`, `spec/00-overview.md` to
`spec/14-hosts-harnesses.md`, `docs/lsdj.md`, `docs/sdl-standalone.md`, `docs/modular-graph-phase-b0-design.md`,
`docs/modular-graph-phase-c2-design.md`, `docs/modular-graph-phase-c3-design.md`, `docs/modular-graph-phase-c4-design.md`,
`docs/nesflix-sync.md`, `docs/nes-video-streamer.md`, `.claude/skills/cli-debug/SKILL.md`,
`.claude/skills/feature-dev/SKILL.md`. `docs/sms-support.md` stays as written (a dated design record; spec/05 and spec/13
link it).

#### AGENTS.md

(The shipped-products rule already changed in task 4. AGENTS.md ends near 118 lines, under the 200 limit; check with
`wc -l AGENTS.md` after the edits.)

- [ ] **Replace the Mesen submodule rule and the downstream/risa rules with the third-party rule** (AGENTS.md lines 32-41)
  Replace the passage beginning `- **Mesen is the \`packages/mesen\` submodule (RetroPlug-mesen)**: its rules` and
  ending `before it lands, and before risa's pin moves` / `([The pack SDK](spec/06-build-test.md#the-pack-sdk)).` with:
  ```markdown
  - **Mesen is a third party's pack, and so are the carts that ride it (smsggdj, risa)**: RetroPlug's tree, build,
    tests and CI name none of them, and the only tie is their entries in the retroplug-packs index. RetroPlug proves
    its pack contract with its own fixture packs (`build.yml`'s `sdk-fixture` job among them); whether a real pack
    still builds and passes against a new SDK is retroplug-packs' `packs-ci`, whose pins and rules are that repo's
    AGENTS.md. A doc that needs a NES says "a NES pack" ([The pack SDK](spec/06-build-test.md#the-pack-sdk)).
  - **A change to a path packs ride (sync, render, kit, the N8, the SDK contract) gets a green `packs-ci` run before it
    merges**: once its commit is pushed and its `build.yml` run is green, `packs-ci` is dispatched in retroplug-packs
    with `retroplug_commit` set to it, and every entry must pass ([The index repo](spec/06-build-test.md#the-index-repo)).
  ```
  (The second bullet replaces the old rule that risa's ROM-gated cases are run by hand before such a change lands.
  The input's name is the one part 3 gave `packs-ci.yml`'s `workflow_dispatch`; check it with `gh workflow view
  packs-ci.yml -R tommitytom/retroplug-packs --yaml` and use that name if it differs.)

- [ ] **Drop the Mesen clause from the parity rule** (AGENTS.md lines 107-109)
  Replace the passage beginning `- **A parity failure is a real change to the audio, never noise**; an intentional`
  and ending `([the parity baseline](spec/06-build-test.md#the-parity-baseline-test-nativeparity)).` with:
  ```markdown
  - **A parity failure is a real change to the audio, never noise**; an intentional one re-records the groups it moves
    in the same commit ([the parity baseline](spec/06-build-test.md#the-parity-baseline-test-nativeparity)).
  ```

#### README.md, packages/retroplug/README.md, spec/README.md, spec/00 to spec/05

**README.md**

- [ ] **Intro: the consoles come from a pack** (README.md lines 2-7, section "# RetroPlug")
  Replace the passage beginning `A frontend for the [SameBoy](https://github.com/LIJI32/SameBoy) Game Boy and` and
  ending `audio plugin (CLAP / VST3 / VST2 / AU) in your favourite DAW!` with:
  ```markdown
  A frontend for the [SameBoy](https://github.com/LIJI32/SameBoy) Game Boy emulator, and through packs for other
  consoles' emulators, with a focus on music creation. The binaries carry the Game Boy; the NES, GBA, Master System and
  Game Gear come as the Mesen pack ([RetroPlug-mesen](https://github.com/tommitytom/RetroPlug-mesen), a build of
  [Mesen](https://github.com/SourMesen/Mesen2)), a separate pack in the pack index: RetroPlug offers it when one of
  their ROMs is opened, or `retroplug-cli pack install mesen`. It runs standalone and can be used as an
  audio plugin (CLAP / VST3 / VST2 / AU) in your favourite DAW!
  ```
  Note: this assumes Mesen's index entry carries console `romRules` (spec/03's "A ROM nothing opens" offers from them),
  as the carts' entries do; check `packs/mesen.json` in retroplug-packs.

- [ ] **render: the other consoles are a pack's** (README.md lines 294-295, section "### Rendering from the command
  line") Replace the passage beginning ``The `render` command boots a Game Boy (`.gb` / `.gbc`), NES (`.nes`), GBA
  (`.gba`),`` and ending `ROM and writes its audio to a WAV file. For` with:
  ```markdown
  The `render` command boots a Game Boy (`.gb` / `.gbc`) ROM, or one of a console an installed pack runs (the Mesen
  pack's NES `.nes`, GBA `.gba`, Master System `.sms` or Game Gear `.gg`), and writes its audio to a WAV file. For
  ```

- [ ] **Building: no submodule, no LTO knob, no staged pack** (README.md lines 342-355, section "## Building")
  Replace the passage beginning ``That second `pnpm install` is not optional on a fresh checkout:`` and ending
  ``(`-DRETROPLUG_DEV_PACKS=OFF`) stages none.`` with:
  ```markdown
  That second `pnpm install` is not optional on a fresh checkout: `lv_binding_js` is a
  nested workspace of its own, and without it the UI bundle cannot resolve `react`. The Mesen
  pack is not part of this tree: it is its own repo,
  [RetroPlug-mesen](https://github.com/tommitytom/RetroPlug-mesen), built against RetroPlug's SDK and installed like any
  other pack.

  `build.sh` passes any `-D<var>=<value>` straight through to the configure.

  The built artifacts land in `build/bin/` (standalone, `.clap`, `.vst3`, VST2, AU, and
  `retroplug-cli`). No pack is staged beside them: install one (`retroplug-cli pack install <id>`, or Settings > Packs),
  or point `RETROPLUG_PACK_PATH` at a development pack's folder.
  ```

- [ ] **Acknowledgements keep the credit** (README.md line 359, section "## Acknowledgements")
  Keep the Mesen line (the intro credits and links it too; RetroPlug users still play the NES through it).

- [ ] **License: no path into the tree** (README.md lines 398-401, section "## License")
  Replace the passage beginning `RetroPlug's own code is MIT. The shipped binaries contain no GPL-3.0 code:` and ending
  ``packaging/licenses/README.txt` says.`` with:
  ```markdown
  RetroPlug's own code is MIT. The shipped binaries contain no GPL-3.0 code: Mesen (GPL-3.0) is
  a separate pack in its own repo that carries its own licence, and the bundled
  third-party components are listed in `packaging/licenses/THIRD-PARTY-NOTICES.txt`, as
  `packaging/licenses/README.txt` says.
  ```

  README line 74 (the NES and Master System settings) and the stems bullet near line 306 stay: both are true once the
  pack is installed, and the intro says where those consoles come from.

**packages/retroplug/README.md**

- [ ] **Package table: sameboy alone** (line 46, section "## Where the rest lives")
  Replace the row whose first cell is `` `@retroplug/sameboy`, `@retroplug/mesen` `` with:
  ```markdown
  | `@retroplug/sameboy` | The Game Boy's role and its settings enums, beside its native half. Every other console is a pack's, in its own repo (the Mesen pack's NES, GBA, Master System and Game Gear). |
  ```

**spec/README.md**

- [ ] **Intro package list** (lines 6-9)
  Replace the passage beginning ``[`dsp`](../packages/dsp), the consoles' contract and halves in`` and ending
  ``[`n8`](../packages/n8) (BlipToaster's pack is a separate`` with:
  ```markdown
  [`dsp`](../packages/dsp), the consoles' contract in [`system`](../packages/system) and the Game Boy in
  [`sameboy`](../packages/sameboy) (every other console is a pack in its own repo, as the Mesen pack is) with the host
  MIDI nodes in [`host-io`](../packages/host-io), the box's device nodes [`device-io`](../packages/device-io), the test
  nodes [`devtest`](../packages/devtest) and the Everdrive N8 pack [`n8`](../packages/n8) (BlipToaster's pack is a separate
  ```

- [ ] **09 row: the debugger is a pack's** (line 45, the docs table)
  Replace the row whose first cell is `[09-cli-debugging.md](09-cli-debugging.md)` with:
  ```markdown
  | [09-cli-debugging.md](09-cli-debugging.md) | **Built** (the plumbing tier). The CLI as a scriptable ROM-test harness: the session runner + `Timeline` + WAV/screenshot output, the compiled-in `render` subcommand, and the debug RPC facet a console pack's debugger is surfaced through (the Mesen pack's NES: decoded APU/PPU state, CPU/memory peeks + poke, breakpoints, trace, profiler, cc65 labels), so an agent can drive a NES and assert on its state. |
  ```

- [ ] **10 row: the NES split is a pack's** (line 46, the docs table)
  Replace the row whose first cell is `[10-multichannel-audio-out.md](10-multichannel-audio-out.md)` with:
  ```markdown
  | [10-multichannel-audio-out.md](10-multichannel-audio-out.md) | **Built.** Outputting the individual console sound channels of one instance: Game Boy → 8 outputs (a stereo pair per channel, via a tracked SameBoy tap), and a console pack's own tap (the Mesen pack's NES: 5 mono stems or the hardware "stereo-mod" pins). One mode-driven host seam (`channelLayout()` + a lane-counted `finishBlock`, with the graph TS builds wiring each stream to its lanes), the `channelSplit` / `pinSplit` / `stereoPinSplit` plugin options (menu rows `Channels` / `Pins` / `Stereo Pins`; a stereo stream takes a lane pair, a mono one a single lane, so the NES fits 8 outputs - except `Stereo Pins`, which spends a pair per pin so each is its own DAW track), and a `renderAudioPerChannel` CLI RPC feeding multichannel / per-stereo / per-mono WAV export. |
  ```
  (Row 13, risa and smsggdj, stays: both are still packs.)

**spec/00-overview.md**

- [ ] **Opening sentence** (lines 3-5)
  Replace the passage beginning `RetroPlug is a multi-instance chiptune plugin: it hosts Game Boy (SameBoy) and` and
  ending `and drives music-tracker workflows (LSDj sync, mGB,` with:
  ```markdown
  RetroPlug is a multi-instance chiptune plugin: it hosts Game Boy (SameBoy) emulator cores, and
  those of any console a pack brings (the Mesen pack's NES/GBA/SMS/GG), inside a DAW or as a
  standalone app, wires their serial/MIDI/audio together, and drives music-tracker workflows (LSDj sync, mGB,
  ```

- [ ] **Package layout: the console row is sameboy alone** (line 97, section "## Package layout")
  Replace the row whose first cell is `` [`packages/sameboy/`](../packages/sameboy) / [`packages/mesen/`](../packages/mesen) `` with:
  ```markdown
  | [`packages/sameboy/`](../packages/sameboy) | The Game Boy console beside its TS: `SameBoySystem`, its build function and the Game Boy node (`rp.sameboy.gb`). Its TS is the console descriptor the shell classifies a ROM with and places a system by (its detectors' rank, extensions, settings, split modes, link cable and real cart), plus its roles. `sameboy` declares `system`. Every other console is a pack's, built against the same contract (the Mesen pack's, below). | Every product. |
  ```

- [ ] **Package layout: n8-wire row** (line 104)
  Replace the row whose first cell is `` [`packages/n8-wire/`](../packages/n8-wire) `` with:
  ```markdown
  | [`packages/n8-wire/`](../packages/n8-wire) | The header-only wire between a console and the N8: `N8ReliableLink.hpp` (the reliable link's sender), `N8MenuGuard.hpp` (the N8 menu guard's decisions) and the expansion-volume range, heap-free and device-ready, so a NES pack's emulated FIFO, the cart's desktop link and the Pico box's cart link share one definition instead of a NES pack depending on `n8`. It is part of the SDK a NES pack builds against, under `RP_API_LEVEL`. | `n8`; a NES pack (the Mesen pack) through the SDK; the Pico box's cart link through `n8`. |
  ```

- [ ] **The Mesen pack beside the carts' packs** (lines 115-118)
  Replace the passage beginning ``smsggdj's pack (the `sms-sync` role, its catalogs and its node) and risa's`` and
  ending ``[risa's](https://github.com/tommitytom/RetroPlug-risa)), in the pack index.`` with:
  ```markdown
  The Mesen pack (the NES, GBA, Master System and Game Gear: their systems, the `mesen` role, the emulated N8 FIFO and the
  `rp.mesen.*` nodes) is a public pack in its own repo
  ([RetroPlug-mesen](https://github.com/tommitytom/RetroPlug-mesen)), in the pack index; this tree has no copy of it
  and treats it as a third party's pack. smsggdj's pack (the `sms-sync` role, its catalogs and its node) and risa's (the
  `risa`, `risa-assets` and `risa-sync` roles, its codec, catalogs, asset views, node and the `risa-rom` and `n8-sync`
  tools) are public packs in their own repos ([smsggdj's](https://github.com/tommitytom/RetroPlug-smsggdj),
  [risa's](https://github.com/tommitytom/RetroPlug-risa)), in the pack index, and both ride the Mesen pack.
  ```

**spec/01-architecture.md**

- [ ] **The products link no Mesen** (lines 456-460, section "### The packages and the device build")
  Replace the passage beginning ``product lists); `packages/native`'s manifest lists the types not yet carved`` and
  ending `` `dev` list's binaries (the tests that include it, the Node addon). Each`` with:
  ```markdown
  product lists). The shipped products link SameBoy's Game Boy and no other console: the NES, GBA, SMS and GG come from
  the Mesen pack, a third party's pack as far as this tree is concerned (its own repo, in the pack index), loaded at run
  time from an installed pack or a development folder
  ([02](02-native-host.md#packs-a-packages-native-half-loaded-at-run-time)), and no product links it. Each
  ```
  (The old clause about `sameboy` and `host_io` being "not yet carved" was already false: both are packages; if the
  list of native packages just before this passage lacks them, add `sameboy` (the Game Boy) and `host-io` (the host MIDI
  I/O nodes) to it.)

- [ ] **Invariant 9: a pack's process statics** (lines 576-577, section "## 7. Threading / ownership invariants")
  Replace the passage beginning ``(An engine job's whole `Engine` is its own too; what parallel`` and ending
  ``Mesen's setup and `SimpleLock`, SameBoy's patched statics.)`` with:
  ```markdown
  (An engine job's whole `Engine` is its own too; what parallel
     cores share is process-wide state made safe: SameBoy's patched statics, and a console pack's core's own, which its
     pack makes safe.)
  ```

- [ ] **Deferred: state snapshots on every core** (lines 589-593, section "### Not yet built / deferred")
  Replace the passage beginning `(State` / `snapshots are now armed for **both** cores` and ending
  `duplicate work on NES/GBA too.)` with:
  ```markdown
  (State
    snapshots are armed for every core: SameBoy's in
    [`SameBoyBackend.cpp`](../packages/sameboy/native/src/system/sameboy/SameBoyBackend.cpp), and a console pack's by
    its own build function, as the Mesen pack's does, so `readSram`/state-based duplicate work on a pack's console too.)
  ```

- [ ] **Key files: the node row** (line 606, section "## Key files")
  Replace the row whose first cell begins `[MesenNode.cpp](../packages/mesen/native/src/system/mesen/MesenNode.cpp)` with:
  ```markdown
  | [`SameBoyNode.cpp`](../packages/sameboy/native/src/system/sameboy/SameBoyNode.cpp) / [`HostIoNodes.cpp`](../packages/host-io/native/src/host/graph/HostIoNodes.cpp) / [`N8Node.cpp`](../packages/n8/native/src/n8/N8Node.cpp) / [`SurfaceNodes.cpp`](../packages/launchpad/native/src/launchpad/SurfaceNodes.cpp) / [`HostServices.hpp`](../packages/host-io/native/src/host/graph/HostServices.hpp) | the Game Boy as a node (owning its core; a console pack's nodes are its own), the host MIDI I/O nodes, the cart's node and the control surface's two, and the host services they ask for |
  ```

**spec/02-native-host.md**

- [ ] **pressButton row** (line 163, section "### `EngineRpcService`: emulator / MIDI / transport")
  Replace the row whose first cell is `` `pressButton` `` with:
  ```markdown
  | `pressButton` | `(uint32 id, uint32 button, bool down) → bool` | joypad transition → the addressed core. A `button` above 255 is sent as 0xFF, a byte no console's table names (SameBoy bounds one, and a console pack's table names no button for it: each of the Mesen pack's consoles' remaps answers -1), so a malformed value drives nothing rather than wrapping onto a real button |
  ```

- [ ] **The Engine's NodeRegistry list** (lines 257-259, section "### `Engine`")
  Replace the passage beginning `` `rp.host`, `rp.sameboy`, `rp.mesen`, `rp.host.io`, `rp.n8`, `rp.script`, and each
  script node pack`` and ending `` `loadScriptPack` loaded), a `ResourceTable`,`` with:
  ```markdown
  `rp.host`, `rp.sameboy`, `rp.host.io`, `rp.n8`, `rp.script`, each loaded pack's native packages (the Mesen pack's
  `rp.mesen`), and each script node pack `loadScriptPack` loaded), a `ResourceTable`,
  ```

- [ ] **The system nodes in the block order** (lines 291-292)
  Replace the passage beginning `` `rp.sameboy.gb`, `rp.mesen.nes`, `rp.mesen.gba`, `rp.mesen.sms`), each`` and ending
  `` a `SystemNode<T>` over a`` with:
  ```markdown
  `rp.sameboy.gb`, and a console pack's, such as the Mesen pack's `rp.mesen.nes`), each a `SystemNode<T>` over a
  ```

- [ ] **A core with a ring of its own** (lines 300-301)
  Replace the passage beginning `(the NES, which collects` and ending `tap rings too)` with:
  ```markdown
  (a console pack's may: the Mesen pack's NES collects its audio in a mix ring and, with the tap armed, tap rings too)
  ```

- [ ] **Input order: one queue for MIDI and bytes** (lines 382-383, section "### Host I/O, the system nodes' inputs and
  queue capacities") Replace the passage beginning `The order shows only on the NES, where MIDI and bytes land in the
  same FIFO:` and ending `discards the MIDI queued ahead of it.` with:
  ```markdown
  The order shows only on a core that lands MIDI and bytes in one queue, as a NES pack's N8 FIFO does (the Mesen
  pack's): a flushed byte message discards the MIDI queued ahead of it.
  ```

- [ ] **The core side's bounds: the Game Boy's, and a pack's own** (lines 400-433, same section)
  Replace the passage beginning `The core side is bounded too, and fixed: each core sizes its ingress queues` and ending
  `answers 0x13 when the cart cannot back it.` with:
  ```markdown
  The core side is bounded too, and fixed: each core sizes its ingress queues when it is built, from what one
  block's input can deliver ([InputCapacity.hpp](../packages/system/native/src/system/InputCapacity.hpp), the
  capacities the sources' outputs above declare: `serialIn` and `midi` 4096 messages / 72 KiB, `bytes` 256 /
  1 KiB, `buttons` 64, a Game Boy's `serialOut` 8256 / 8256), so a block that carries host MIDI, raw bytes,
  serial-in bytes or presses allocates nothing in the core. A Game Boy's queues are its presses (1024, sixteen blocks of
  a saturated buttons input, because presses are scheduled ahead; they cannot coalesce, since each is scheduled and meant
  to be seen, so a quiescent session that pushes more than 1024 transitions between two blocks drops the tail, though
  never a held button's release, for which the queue keeps its last slots) and its serial-in (a run a message over a
  byte ring of two blocks' `serialIn` or one `serialOut`). A console pack's core sizes its own queues from the same
  header (the Mesen pack documents its consoles' in its own repo). A push past a bound is dropped rather than grown, and
  counted: the core reports `inputAccepted()` and `inputDropped()`, the same vocabulary as a graph queue's overflow. The
  reliable link (n8-wire's `N8ReliableLink.hpp`) refuses nothing: a full 48-frame window gives up the window (its
  unacked frames) and re-syncs.
  ```

- [ ] **Settings and params: the link** (line 544, section "### The system nodes' settings and params")
  Replace the passage beginning `A system's live knobs are its node's
  ([MesenNode.cpp](../packages/mesen/native/src/system/mesen/MesenNode.cpp),` through the end of that line with:
  ```markdown
  A system's live knobs are its node's ([SameBoyNode.cpp](../packages/sameboy/native/src/system/sameboy/SameBoyNode.cpp),
  on [SystemNode.hpp](../packages/system/native/src/system/SystemNode.hpp)'s knob helpers,
  ```
  (the next line stays as it is).

- [ ] **Settings table: drop the Mesen rows** (lines 553-555, same section)
  Delete the rows whose first cells are `` `rp.mesen.nes` ``, `` `rp.mesen.gba` `` and `` `rp.mesen.sms` ``, then
  insert after the table, before `- **Values.**`, this paragraph and a blank line:
  ```markdown
  A console pack's system node declares its own settings and params the same way, on the same template (the Mesen
  pack's NES, GBA and SMS nodes, in its own repo).
  ```

- [ ] **Values: romName** (lines 559-560)
  Replace the passage beginning ``and `romName` is the ROM's file stem, which Mesen stages`` and ending
  ``(a node that sends none stages under `system-<id>`).`` with:
  ```markdown
  and `romName` is the ROM's file stem, for a core that stages its ROM under a name
    for its battery (the Mesen pack's Master System and Game Gear do).
  ```

- [ ] **Values: the enum tuples** (line 564)
  Replace the passage beginning ``each package's `ts/enums.ts`: [sameboy](../packages/sameboy/ts/enums.ts),
  [mesen](../packages/mesen/ts/enums.ts),`` through the end of that line with:
  ```markdown
    each package's `ts/enums.ts`: [sameboy](../packages/sameboy/ts/enums.ts),
  ```

- [ ] **Values: ranges** (line 573)
  Replace `` (`lightTemperature` -1 to 1, `apuLatencyMs` 0.25 to 6, NaN included) `` with
  `` (`lightTemperature` -1 to 1, NaN included) ``.

- [ ] **Values: construct-time fields** (lines 578-583)
  Replace the passage beginning `The` / `construct-time fields are the ones the core reads as it boots and has no setter
  for: NES` and ending `and a platform never changes under a live id.` with:
  ```markdown
  The
    construct-time fields are the ones the core reads as it boots and has no setter for: the Game Boy has none, and a
    console pack's node names its own (the Mesen pack's NES its `sdRoot`, FIFO and N8 link fields and
    `channelExportMode`, its Master System `enableFm` and `gameGear`). `buildGraph` writes every field the core-config
    role carries, the node's default where the stored config holds no value the node takes; a platform's own node
    settings (a Game Gear's `gameGear`) are its descriptor's, written for that platform alone, and a platform never
    changes under a live id.
  ```

- [ ] **Allocation bullet** (lines 622-637)
  Replace the passage beginning `- **Allocation.** A warmed core's whole block allocates and frees nothing,` and ending
  `applies in place, a NES's setters but its region, and every param allocate nothing at all.` with:
  ```markdown
  - **Allocation.** A warmed core's whole block allocates and frees nothing, emulation included: its audio ring and its
    per-block scratches are sized at activation (the block size arrives in the build request, `maxBlockFrames`, and a
    later host growth re-activates the graph quiescently, where `reserveAudio` moves the sizes with no block in flight).
    That holds with a block's host input staged into it too: every ingress queue a press, a MIDI run, a serial byte or a
    raw message lands in is bounded and sized when the core is built, and a push past its bound is dropped and counted
    (above), so the counted window may carry what a node applies before the core's `prepareForBlock`. What still
    allocates on the block thread is work that makes something: a Game Boy's model change restarts the core
    (`GB_alloc` / `GB_init`), which allocates, as it did on the command ring, and a console pack's core may have its own
    (the Mesen pack's are its repo's to list)
    ([07-remaining-work.md](07-remaining-work.md#allocations-left-on-the-block-thread)). A Game Boy's knobs, the ones it
    applies in place, and every param allocate nothing at all.
  ```

- [ ] **First-block bullet** (lines 638-645)
  Replace the passage beginning `- **A freshly built core's first block is the warmed block with one exception.**` and
  ending `case pins that block to exactly one capture and nothing else.` with:
  ```markdown
  - **A freshly built core's first block is the warmed block with one exception.** A core the Engine builds also arms its
    boot savestate capture for the first block (`enableStateSnapshot`). A Game Boy's capture is one `resize` of the
    scratch it reuses, so its first block pays that one allocation and its periodic captures of the same model are free
    (a model switch grows that scratch by the state delta, inside the restart's own allocations); a console pack's
    capture is its core's own (the Mesen pack's is a whole savestate through Mesen's serializer, which allocates by
    nature). Either way the first-block case pins that block to exactly one capture and nothing else.
  ```

- [ ] **setGraph: the tap numbering** (lines 664-665, section "### Graph requests")
  Replace the passage beginning `from 1 to 3 (the NES's own numbering,` and ending `and a NES's tap is the only one
  today)` with:
  ```markdown
  from 1 to 3 (the numbering a NES pack's tap uses, the Mesen pack's, which the engine validates rather than the
  capability: the arm travels as a byte TS numbers)
  ```

- [ ] **systemKnobs: the core-config role** (lines 753-754)
  Replace `` (the role whose kind is its core, `sameboy` `` / `` or `mesen`) `` with:
  ```markdown
  (the role whose kind is its core, `sameboy`,
    or a console pack's such as the Mesen pack's `mesen`)
  ```

- [ ] **SyncTap: a core as its own tap** (lines 800-801, section "### `QueuedInvoker`")
  Replace the passage beginning `a NES's tap is the core object, so the address differs` and ending `within one class,
  tap equality is core equality.` with:
  ```markdown
  a core may be its own tap (the Mesen pack's NES is), so the address differs from the core
  pointer's by a per-class constant and, within one class, tap equality is core equality.
  ```

- [ ] **kDefaultBlockFrames: one name** (lines 931-933)
  Replace the passage beginning ``A core built outside a plan keeps `SystemBase::kDefaultBlockFrames` (8192, held to``
  and ending `so two names stand for one contract until they collapse).` with:
  ```markdown
  A core built outside a plan keeps `SystemBase::kDefaultBlockFrames` (8192, held to
  `Engine::kDefaultMaxBlockFrames` by a test).
  ```
  Note: check that the sentence's other name was Mesen's own constant before cutting; if the second name is the
  shell's, keep the clause.

- [ ] **Replace the Mesen builds section** (lines 973-1010)
  Replace the whole section, from the heading ``### The Mesen consoles' builds: `rp::mesen::build{Nes,Gba,Sms}Core` ``
  to its last line (``snapshot once more per emulated frame, through `RenderedFrame`'s by-value constructor; the NES,
  GBA and SMS refill a member instead.``), with:
  ```markdown
  ### A console pack's build

  A console a pack carries builds through the same seam: its node's package, in the pack's native half, exports the build
  function, which gates the ROM on its own console's signature, reads its own config out of the request and returns an
  already-`onActivate`'d system, so the engine builds it exactly as it builds the Game Boy. The Mesen pack's builds (its
  NES, GBA and Master System / Game Gear) are its own repo's to document
  ([RetroPlug-mesen](https://github.com/tommitytom/RetroPlug-mesen)).
  ```

- [ ] **Console classes: intro** (lines 1230-1231, section "## The console packages' classes, as the host wraps them")
  Replace the passage beginning `The host links no console: a product links the console packages it lists` and ending
  ``[`packages/mesen`](../packages/mesen)), and every one of them builds on the`` with:
  ```markdown
  The host links no console: a product links the console packages it lists
  ([`packages/sameboy`](../packages/sameboy), the one in this tree), a pack carries any other, and every one of them
  builds on the
  ```

- [ ] **Console classes: the Mesen row** (line 1240)
  Replace the row whose first cell is
  `` [`MesenNesSystem` / `MesenGbaSystem` / `MesenSmsSystem`](../packages/mesen/native/src/system/mesen/) `` with:
  ```markdown
  | A console pack's system classes | a pack's cores build on the same `SystemBase`, in the pack's native half (the Mesen pack's NES, GBA and SMS/GG). A core that implements [`ChannelTap`](../packages/system/native/src/system/ChannelTap.hpp) is a `SyncTap` target: the console fixture's (a member `Tap`) and the Mesen pack's NES (which implements the interface itself, `channelTap()` returning `this`). The engine's tap names no console: it forward-declares `ChannelTap` and includes no core header, and with C5's cart node it has no console check at all |
  ```

- [ ] **Console classes: the node files** (line 1248)
  Replace `` (`system/sameboy/SameBoyNode.cpp`, `system/mesen/MesenNode.cpp`) `` with
  `` (`system/sameboy/SameBoyNode.cpp`, and a pack's in its native half) ``.

- [ ] **Discovery beside the binary: nothing staged in the tree** (lines 1493-1500, section "### Packs: a package's
  native half loaded at run time") Replace the passage beginning `The dev build stages the Mesen` / ``pack there
  (`retroplug-dev-packs`` and ending `so it loads none until a` / `release ships the pack.` with:
  ```markdown
  No build of this tree stages a pack
  there; a consumer's synced CLI kit carries the folder beside its binary
  ([14](14-hosts-harnesses.md#retroplug-cli-as-a-test-harness)). A bundled folder is a development pack, so
  it stands in for an installed pack of its id, and it gives way silently, with no refusal, to an id an explicit folder
  (a host's or `RETROPLUG_PACK_PATH`'s) gave; two bundled folders of one id are refused as given twice.
  `RETROPLUG_NO_BUNDLED_PACKS=1` turns the lookup off, for a host that must start without them (every test tier's
  hosts, which give their own set on `RETROPLUG_PACK_PATH`, and a test of a missing pack). A shipped binary has no
  `packs/` folder, so every pack it loads is an installed one or a development folder.
  ```

- [ ] **Module symbols: packs-consolefix** (line 1842)
  Replace `` (`[packs-loader]` and `[packs-mesen]` read the modules' dynamic symbols on Linux). `` with
  `` (`[packs-loader]` and `[packs-consolefix]` read the modules' dynamic symbols on Linux). `` (the tree already
  has no `[packs-mesen]`; `ConsoleFixturePack.test.cpp` is `[packs-consolefix]`).

- [ ] **Heap test, RTTI scan and the bit-for-bit pack** (lines 1848-1854)
  Replace the passage beginning ``[packs-boundary]` scans the`` / ``contract headers for an owning return or parameter,
  and `retroplug-packs-heap-test` loads the Mesen package`` and ending `holds the two to the same PCM and work RAM, bit
  for bit, on every platform.` with:
  ```markdown
  `[packs-boundary]` scans the
  contract headers for an owning return or parameter, and `retroplug-packs-heap-test` loads the console fixture
  (`consolefix-heap`) as a pack with a heap of its own (`-static-libstdc++` on Linux, `/MT` on Windows; macOS skips)
  under a tagging allocator on both sides and holds the blocks each frees to its own, through builds, refusals,
  snapshots, debug services and destruction. The host casts nothing by RTTI (`[packs-boundary]` scans every package's
  native source, and the shell's own source and hosts), and `[packs-consolefix]` boots a fixture console through the
  console-fixture package built as a pack beside its static build and holds the two to the same PCM and work RAM, bit
  for bit.
  ```

- [ ] **M5b: a console loads as a pack** (lines 1856-1865)
  Replace the passage beginning `**A pack of whole halves, and the pack hosts.** Four things M5b added, so Mesen loads
  as a pack.` and ending `and a depfile re-runs the halves when a` / `source they bundle changes.` with:
  ```markdown
  **A pack of whole halves, and the pack hosts.** Four things M5b added, so a console loads as a pack. A built-in REAL
  cart (the N8, whose platform only a console provides) whose platform no console registers is dormant:
  `src/consoles.ts` lists only the active carts, and the cart seeds when a pack's consoles register the platform, rather
  than throwing at seed (a case holds every cart active once a console claims each platform the carts name, a typo
  guard). zod is a shared library (`contracts.mjs` `SHARED_LIBRARIES`, in all three module sets and in
  `packExternals`), so a pack's halves and the shell build their schemas with one instance and a pack's app half carries
  no copy; `RP_API_LEVEL` is 3 for it. A pack folder has one `pack.json` writer: `retroplug_pack(<id> TS_HALVES)` builds
  the native module and runs `tools/build-pack-halves.mjs` on the manifest template the configure stamps, so
  `build/packs/<id>/<version>` names the native, app, consoles and ui halves (a console pack's, which only an
  out-of-tree repo builds now, as the Mesen pack's does), and a depfile re-runs the halves when a source they bundle
  changes.
  ```

- [ ] **The default modes' hosts load no launch pack** (lines 1900-1902)
  Replace the passage beginning `The default` / ``modes' hosts (`retroplug-host`, `retroplug-ui-test`) run it too,``
  and ending `staged beside them.` with:
  ```markdown
  The default
  modes' hosts (`retroplug-host`, `retroplug-ui-test`) run it too, on the shipped `desktop` list, with no pack beside
  them; the pack modes load the console fixture (`consolefix`) from `RETROPLUG_PACK_PATH` for every file.
  ```

- [ ] **Key files: the node types** (lines 2065-2067, section "## Key files")
  Replace the passage beginning ``The node types are their packages': [`MesenNode.cpp`]`` and ending
  `` ([`SameBoyNode.cpp`](../packages/sameboy/native/src/system/sameboy/SameBoyNode.cpp)), the host MIDI I/O nodes' ``
  with:
  ```markdown
  The node types are their packages': the Game Boy's
    ([`SameBoyNode.cpp`](../packages/sameboy/native/src/system/sameboy/SameBoyNode.cpp), with its settings and params, on
    [`SystemNode.hpp`](../packages/system/native/src/system/SystemNode.hpp)), the host MIDI I/O nodes'
  ```

- [ ] **Key files: the build functions** (line 2076)
  Replace `` [`SameBoyBackend.cpp`](../packages/sameboy/native/src/system/sameboy/SameBoyBackend.cpp), [`MesenBackend.cpp`](../packages/mesen/native/src/system/mesen/MesenBackend.cpp) - the consoles' build functions. `` with:
  ```markdown
  [`SameBoyBackend.cpp`](../packages/sameboy/native/src/system/sameboy/SameBoyBackend.cpp) - the Game Boy's build function (a console pack's is in its own native half).
  ```

  Lines 158, 231, 563, 602, 686-705, 723 and 796 of spec/02 speak of "a NES" generically and name no Mesen: they stay.

**spec/03-ts-layer.md**

- [ ] **Construct-time fields are a pack's** (lines 128-129, section "### SystemsStore")
  Replace the passage beginning ``param alone (a NES's `expansionVolume`) is set live with `setParam`; and a
  construct-time field (the FIFO and its`` and ending `` `channelExportMode`, SMS `enableFm`) rebuilds the system at
  once through the reset`` with:
  ```markdown
    param alone (a NES's `expansionVolume`) is set live with `setParam`; and a construct-time field (on the Mesen pack's
    consoles: the FIFO and its overrides, `sdRoot`, the N8 link, `channelExportMode`, SMS `enableFm`) rebuilds the
    system at once through the reset
  ```

- [ ] **DirectGraph: a pack's construct-time fields** (line 323, section "### The engine's graph")
  Replace `(a NES's or SMS's construct-time fields are written at their node's defaults)` with
  `(a console pack's construct-time fields, the Mesen pack's NES or SMS ones for example, are written at their node's
  defaults)`. Line 576 ("Needs the Mesen pack", an example of what `needs.ts` builds) stays.

**spec/04-roles-protocol-nodes.md**

- [ ] **Role kinds table: examples** (line 31, section "## The two role kinds")
  Replace the row whose first cell is `Examples today` with:
  ```markdown
  | Examples today | `sameboy` (and a console pack's, such as the Mesen pack's `mesen`) | `mgb`, `lsdj-sync`, `risa-sync`, `lsdj-assets` |
  ```

- [ ] **Built-in roles: the system roles, without Mesen's internals** (lines 152-216, section "## The built-in roles")
  Replace the passage beginning `**System roles** ([@retroplug/sameboy](../packages/sameboy/ts/app.ts),` and ending
  ``getCoreTransportStats` reports both queue depths and the cumulative`` / `drop count ([09](09-cli-debugging.md)).`
  with:
  ```markdown
  **System roles** ([@retroplug/sameboy](../packages/sameboy/ts/app.ts), and a console pack's own), each owned by the
  package whose core it configures, keyed by core value, each enum a label mirroring a native enum (the label tuples in
  [@retroplug/sameboy/ts/enums.ts](../packages/sameboy/ts/enums.ts)), which is what a `.rplg` saves and what the system
  node reads:

  | Role | Config (zod, defaults) |
  |---|---|
  | `sameboy` | `model` (`"cgbC"`), `highpass` (`"accurate"`), `linkGroupId` 0-255, `fastBoot` bool (true), plus the display group (`colorCorrection`, `dmgPalette`, `lightTemperature`) |

  A console pack's role is its pack's to document: the Mesen pack's `mesen` role (one for its NES, GBA and Master System /
  Game Gear, in [its repo](https://github.com/tommitytom/RetroPlug-mesen)) carries, among its knobs, the NES's
  `expansionVolume` (the cartridge sound chip's level, percent of unity: the same value the cart node rescales into a
  connected N8's `master_vol`) and `sdRoot`, the host directory its emulated EverDrive N8 SD card maps to.

  Not every system-role field is live. The live ones are the system node's knobs (below); a construct-time field (the
  Mesen pack's `channelExportMode`, `sdRoot`, FIFO profile, N8 link and `enableFm`, for example) is read only when the
  core is **constructed**, so an edit is a rebuild the same call makes: `setRoleConfig(id, …)` builds a new system under
  a new id with the battery carried, and no `reset(id)` follows it: code written against the old contract may still issue
  one, and a reset of the old id resets its replacement ([03](03-ts-layer.md) has the construct-time paragraph and the
  forwarding). (A field may be read at construct and also be a knob: a live edit of the Mesen pack's `region` resets the
  core, as switching a console's region would.) A console's storage (`rp.system.storage/1`,
  [02](02-native-host.md#device-nodes-their-links-and-capability-jobs)), such as the Mesen pack's NES SD card or the
  console fixture's card, is what Files browses, and the menu rows that set it are its pack's `system.settings` rows.
  ```
  Note: check the `sameboy` row's defaults against `packages/sameboy/ts/app.ts` before writing it (the old table is
  the source).

- [ ] **rp.n8.midi-to-fifo feeds a NES pack's FIFO** (lines 332-333, section "## The protocol nodes")
  Replace the passage beginning `` - **`rp.n8.midi-to-fifo`** sends each routed message whole to the NES core's `midi`
  input, which feeds the`` and ending `always-attached N8 FIFO.` with:
  ```markdown
  - **`rp.n8.midi-to-fifo`** sends each routed message whole to the NES system's `midi` input, which a NES pack's core
    feeds to its emulated N8 FIFO (the Mesen pack's NES has one always attached).
  ```

- [ ] **Key files: the system-roles line** (lines 613-614)
  Replace the passage beginning `- [packages/sameboy/ts/app.ts](../packages/sameboy/ts/app.ts) and
  [packages/mesen/ts/app.ts]` and ending `each contributed by the package whose core it configures.` with:
  ```markdown
  - [packages/sameboy/ts/app.ts](../packages/sameboy/ts/app.ts): the `sameboy` system-role, contributed by the package
    whose core it configures (a console pack contributes its own, as the Mesen pack does `mesen`).
  ```

- [ ] **Key files: the system node** (lines 653-654)
  Replace the passage beginning `- [MesenNode.cpp](../packages/mesen/native/src/system/mesen/MesenNode.cpp): each system
  node's settings, params` and ending `and inputs, applied before its core runs.` with:
  ```markdown
  - [SystemNode.hpp](../packages/system/native/src/system/SystemNode.hpp) and
    [SameBoyNode.cpp](../packages/sameboy/native/src/system/sameboy/SameBoyNode.cpp): each system node's settings, params
    and inputs, applied before its core runs.
  ```

**spec/05-data-persistence.md**

- [ ] **core derivation** (line 33, section "## The project model")
  Rewrite the sentence that holds `(nes/gba → mesen, else sameboy), mirroring how the runtime kind was always` (it says
  `core` is "deliberately not stored", which was already false: `core` has been persisted since v2,
  `projectConfig.ts:52-54`) as:
  ```markdown
  `core` is stored since v2; a v1 project's is derived once, by the v1 to v2 migration (`defaultCoreFor`): the core of
  the console registered for that platform, `sameboy` for a Game Boy and the claiming pack's for any other (`mesen` for
  the Mesen pack's NES and GBA), so a v1 NES project backfills its core only where a pack claiming `nes` is loaded.
  ```

- [ ] **provenance: a built-in package becoming a pack** (lines 334-335)
  Replace the passage beginning `so a project saved where Mesen is built in names it when` and ending `it opens where
  Mesen is a pack.` with:
  ```markdown
  so a project saved where a package is built in names it when
  it opens where that package is a pack.
  ```

  Lines 55 and 400-410 (smsggdj's working song) stay: smsggdj is still a pack, the mechanism is the shell's, and the
  link to `docs/sms-support.md` resolves (that record stays).

#### spec/06-build-test.md

- [ ] **The configure no longer adds a Mesen submodule** (lines 13-15, section "One configure")
  Replace the passage beginning ``deps/dpf.js` submodule, the cores and libraries under`` and ending
  ``(`packages/mesen` among them, a submodule); r8brain`` with:
  ```markdown
  `deps/dpf.js` submodule, the cores and libraries under `deps/` (SameBoy, efsw, catch2) and the packages; r8brain
  ```

- [ ] **Drop the `mesen` target row** (line 51, section "CMake targets")
  Delete the table row whose first cell is `` `mesen` (the emulator, in the Mesen submodule) ``.

- [ ] **The F2 packages row loses `retroplug-mesen`** (line 52)
  Replace the row whose first cell is `` `retroplug-system` / `retroplug-sameboy` / `retroplug-mesen` /
  `retroplug-host-io` `` with:
  ```markdown
  | `retroplug-system` / `retroplug-sameboy` / `retroplug-host-io` | static lib | The F2 packages (`docs/modular-graph-phase-f2-design.md` section 2), one row for the three: `system` is the console-neutral contract every console implements and the engine drives (`SystemBase` and the capabilities, the build request and build function, `HostSystems`, the `SystemNode` template); `sameboy` is the Game Boy core, its config, boot ROMs, button table, ROM gate and `rp.sameboy.gb`; `host-io` is `rp.host.midi-in` / `-out` and the engine host-I/O record. Each declares its dependencies in its `package.json` and each keeps its include paths; the transport primitives the cores and the host share are `system`'s (`packages/system/native/src/transport/`), and `retroplug-backend` keeps `SampleCache`, `FileSync` and lodepng. `src/lsdj/` is test-reference code only: its effect wrappers, compiled into the two test binaries that hold the dither and the buffer-reading nodes to them. Nothing in production calls `rp::lsdj::processEffect`: it is not the kit path, so do not wire a caller back to it. | yes (via consumers) |
  ```

- [ ] **The pack-module row loses its Mesen example** (line 65)
  Replace the row whose first cell is `` `retroplug-<package>-pack` (`retroplug-mesen-pack`) `` with:
  ```markdown
  | `retroplug-<package>-pack` | MODULE | A package's native half as a pack (`retroplug_pack()`, cmake/packs.cmake), staged at `build/packs/<id>/<version>/`. `EXCLUDE_FROM_ALL`, built by name or by what loads it, and absent where there is no pack folder for the platform. The fixtures' packs (`retroplug-consolefix-pack` and `retroplug-trackfix-pack` among them, and the fixture pack's variants in `packages/native/test/packs/fixture`) are modules of the same kind through `retroplug_pack_module()`, built only for the tests that load them, and the console fixture's also out of tree by `build.yml`'s `sdk-fixture` job. | no |
  ```

- [ ] **The CLI-packs and test-host rows** (lines 75-76)
  Replace the two rows whose first cells are `` `retroplug-cli-packs` `` and `` `retroplug-host` `` with:
  ```markdown
  | `retroplug-cli-packs` | executable | `build/bin/retroplug-cli-packs`: the CLI built on the `desktop` product again (no cart is linked), `EXCLUDE_FROM_ALL`, test-only and never released, and on the /W4 /WX list. `test:cli-ts:packs` runs the CLI suite on it with the fixture console and trackfix installed. | no |
  | `retroplug-host` | executable | `build/bin/retroplug-host` - the real-Backend test host that evals a TS bundle over `__rpcSend`, on the shipped `desktop` list; no pack is staged beside it. | yes |
  ```

- [ ] **App-modules twins: the desktop is now the unsuffixed set** (line 81)
  Inside the row, replace `` `retroplug-app-modules` (a `-<suffix>` twin per product list) `` with
  `` `retroplug-app-modules` (a `-<suffix>` twin per product list but `desktop`) ``.

- [ ] **The products-test sentence in the Catch2 row** (line 85)
  Inside the row, replace the passage beginning `` `retroplug-products-test` holds the generated product table's ``
  and ending `` runs no core, and it outlives part 6. `` with:
  ```markdown
  `retroplug-products-test` holds the generated product table's registration golden (`[packages]`): the table links every product's packages, so the binary links each list's packages statically and runs no core, and it outlives part 6.
  ```

- [ ] **The packs-test row: the fixture console is the pack under test** (line 86)
  Inside the row, replace `` the Mesen package as a pack (`[packs-mesen]`) `` with
  `` the fixture console as a pack (`[packs-consolefix]`) ``.

- [ ] **The archive targets' examples** (lines 213-215, section "The pack archive")
  Replace the passage beginning ``retroplug_pack()` ([cmake/packs.cmake](../cmake/packs.cmake)) also declares`` and
  ending ``_retroplug_pack_archive`; none for a platform with no pack folder), which`` with:
  ```markdown
  `retroplug_pack()` ([cmake/packs.cmake](../cmake/packs.cmake)) also declares `retroplug-<package>-pack-archive`
  (the fixtures' `retroplug-consolefix-pack-archive` and `retroplug-trackfix-pack-archive` are declared the same way by
  `_retroplug_pack_archive`; none for a platform with no pack folder), which
  ```

- [ ] **`test:cli-ts:packs` installs two archives** (lines 233-236)
  Replace the passage beginning ``**`test:cli-ts:packs` installs, it does not point.** Each run builds the three
  archives`` and ending ``sees only what it has`` / `loaded),` with:
  ```markdown
  **`test:cli-ts:packs` installs, it does not point.** Each run builds the two archives (`consolefix` and `trackfix`),
  and the harness installs them with `retroplug-cli-packs pack install` into its scratch data root (`consolefix` first:
  `trackfix` requires the `fixture` platform `consolefix` brings, and a live load in one process sees only what it has
  loaded),
  ```

- [ ] **Drop the sentence on Mesen's release CI** (lines 371-374, section "The index repo")
  Replace the passage beginning `entry, PR #1; the first publish was empty).` and ending ``and RetroPlug's
  `packages/mesen` pointer follows.`` with `entry, PR #1; the first publish was empty).`

- [ ] **The live proof is now the index repo's `packs-ci`** (lines 380-385)
  Replace the passage beginning ``**The live proof.** `.github/workflows/pack-index-live.yml` runs on dispatch`` and
  ending `` `.superpowers/part4/gate-c-ci.txt`. `` with:
  ```markdown
  **`packs-ci`.** The index repo's `packs-ci` workflow runs on a schedule, on demand with an input naming a RetroPlug
  commit, and on a pull request that touches `packs/`. For each index entry it checks out the entry's `source` at its
  default branch, fetches the SDK of the chosen RetroPlug commit (by default the newest commit of RetroPlug's default
  branch with a green `build.yml`) and runs the pack's own `tools/ci.sh`, Mesen first, handing its pack to the carts
  that ride it (smsggdj, risa); a second job installs every entry from the live index, running `pack for-rom` on each
  pack's ROM first, so the index's ROM rules are held to name the pack before it is installed. It took over what this
  repo's `pack-index-live.yml` and its downstream jobs did (their pins became its dispatch input, `retroplug_commit`,
  and `source_refs` for a cart branch). A change here to a path packs ride (sync, render, kit, the N8, the SDK
  contract) gets a green run dispatched against its commit before it merges (AGENTS.md). RetroPlug's own proof that an
  SDK-built pack loads is `build.yml`'s `sdk-fixture` job ([the pack SDK](#the-pack-sdk)).
  ```
  (Part 3's live job keeps `pack for-rom` before each install, as `pack-index-live.yml` had it: checked at review.)

- [ ] **The ROM-rule limit names no Mesen test** (line 450, "Known limits")
  Replace `- A ROM rule matches what a pack declares, not what its detectors do (Mesen's test holds its own to agree).`
  with:
  ```markdown
  - A ROM rule matches what a pack declares, not what its detectors do (a pack's own tests are what hold the two to
    agree).
  ```

- [ ] **The live-workflow limit becomes `packs-ci`'s** (lines 458-460)
  Replace the passage beginning ``- The live workflow takes its CLI from the newest successful `build.yml` run`` and
  ending `level (a reminder, not noise).` with:
  ```markdown
  - The index repo's `packs-ci` takes its SDK, by default, from the newest commit of RetroPlug's default branch with a
    green `build.yml`, so a run that starts before a change's own build is green tests the previous build; and an
    `RP_API_LEVEL` bump fails its live-index install until each pack republishes at the new level (a reminder, not
    noise).
  ```

- [ ] **Approach C runs in `sdk-fixture`** (lines 487-489, section "The pack SDK")
  Replace the passage beginning ``Its `tools/ci.sh` is a`` and ending `a change here that moves audio is re-recorded
  there too.` with `` Its `tools/ci.sh` is a step of `build.yml`'s `sdk-fixture` job, so every build runs it. ``

- [ ] **`mesen-downstream` becomes `sdk-fixture`** (lines 501-507)
  Replace the passage beginning ``build.yml` uploads each platform's archive as the run's`` and ending `and a battery
  holding a song).` with:
  ```markdown
  `build.yml` uploads each platform's archive as the run's `retroplug-sdk-<platform>` artifact (kept 90 days), and its
  `sdk-fixture` job (after `linux`, on ubuntu-24.04, Linux x64 only) proves that a pack built from the SDK alone loads
  and runs. It unpacks the run's linux-x64 SDK with
  [templates/pack/tools/fetch-sdk.sh](../templates/pack/tools/fetch-sdk.sh) (`RETROPLUG_SDK_ARCHIVE`), and
  [packages/native/test/packs/console-fixture/tools/ci.sh](../packages/native/test/packs/console-fixture/tools/ci.sh)
  builds the console fixture's packs (`consolefix`, `consolefix-cart`, `trackfix`) and `consolefix`'s Catch2 binary out
  of tree against it (the fixture's `sdk/CMakeLists.txt` is a standalone project that finds the SDK and adds the
  fixture's own `CMakeLists.txt`), runs that binary and the fixture-console, menu-model and node-rig CLI tests
  (`tools/fixtures/ts-harness-console/tests`) through the SDK's `retroplug-cli` with the out-of-tree packs on the pack
  path, and writes their `.rppack` archives; the job then scaffolds and builds the pack template (below) and builds
  Approach C (above). A change here that breaks the pack contract, or an SDK missing a file a pack needs, fails here.
  Whether the published packs still build and pass against a new SDK is the index repo's `packs-ci`
  ([the index repo](#the-index-repo)), not a job of this repo's.
  ```

- [ ] **A public cart: `packs-ci` in place of the pins and downstream jobs** (lines 509-520)
  Replace the passage beginning `**A public cart.** A cart whose repo is public` and ending `run is by hand (AGENTS.md's
  rule says when).` with:
  ```markdown
  **A public cart.** A cart whose repo is public (smsggdj's, `tommitytom/RetroPlug-smsggdj`, and risa's,
  `tommitytom/RetroPlug-risa`) holds
  its pack at the root, built and tested by its own CI on all four platforms against the SDK its `sdk.json` pins and the
  Mesen release its `mesen.json` pins, and released from a `v*` tag as one archive the index lists under every platform.
  `mesen.json` is `{ repo, version, sha256: { <platform>: <hex> } }` (the index's hashes), fetched with no token by the
  cart's `tools/fetch-mesen.sh`. The index repo's `packs-ci` runs the cart's `tools/ci.sh` against the chosen SDK and the
  Mesen pack its run built first; RetroPlug pins no cart and builds none. A cart whose tests need files no repo may carry
  (risa's ROMs and saves) reads them from a local resources tree through `-- --resources`, its `tools/ci.sh` allowing
  each such file its count of skips, so its CI and `packs-ci` run its public set and the full run is by hand (the
  cart's repo says when).
  ```

- [ ] **A private cart: no `packs-ci` run** (lines 527-528)
  Replace ``It has no index entry and no downstream job in `build.yml`, because RetroPlug's CI logs are`` / `public;`
  with `` It has no index entry, and so no `packs-ci` run, because the index repo's CI logs are `` / `public;`.

- [ ] **The template's second check is `sdk-fixture`'s** (lines 566-568)
  Replace the passage beginning ``tplcheck`, and `mesen-downstream` also scaffolds a pack from the run's SDK`` and
  ending ``runs the scaffold's own `tools/ci.sh` against that SDK.`` with:
  ```markdown
  `tplcheck`, and `sdk-fixture` scaffolds a pack from the run's SDK (`retroplug-cli pack new`), requires its `sdk.json`
  to name the run's commit, and runs the scaffold's own `tools/ci.sh` against that SDK.
  ```

- [ ] **The SDK's known limits** (lines 579-591)
  Replace ``**Known limits** of the SDK and the Mesen repo (accepted; the open work is in`` with
  ``**Known limits** of the SDK (accepted; the open work is in``. Then replace the passage beginning `- The authoring
  tools and example sessions bundle against the shell's tree` and ending `resolve in a checkout but not on GitHub's web
  view.` with:
  ```markdown
  - The authoring tools and example sessions bundle against the shell's tree (the `desktop` list), and they run
    `retroplug-host` with no `RETROPLUG_PACKS_DIR`, so they read the user's installed packs too (it works; no tier
    exercises it).
  ```
  and add to spec/06's "Build gotchas" (after its last bullet) one bullet:
  ```markdown
  - **A checkout that once held the Mesen submodule keeps `packages/mesen/` as untracked files** after it moves to a
    commit without it (git leaves a submodule's work tree in place). Delete the folder by hand; never let `pnpm install`
    or a configure read it (`packages/*` would sweep a stray `package.json` into the workspace).
  ```

- [ ] **The fixture console: no dev-packs target, built by `sdk-fixture`, loaded by every pack-mode file** (lines
  636-646, section "The fixture console (`consolefix`)") Replace the passage beginning `it is missing. It is in no
  product list and never staged beside a binary` and ending ``audio-routing-pins` and `packs-settings` name
  `consolefix`.`` with:
  ```markdown
  it is missing. It is in no product list and never staged beside a binary: a test puts
  `build/packs/consolefix/1.0.0` on its pack path or loads it with `loadPackNow`, and `build.yml`'s `sdk-fixture` job
  builds it out of tree from the SDK alone ([the pack SDK](#the-pack-sdk)). A test opts in per file, and the pack modes
  load it for every file:

  - `run-native-tests.mjs` keeps `CONSOLE_FIXTURE_FILES` (`param-republish`, `app-construct-edit`, `stage-node-midi`,
    `app-empty-sav` among them), which get the pack on `RETROPLUG_PACK_PATH` and in the bundle's `__MODE_PACKS__`; under
    `--packs` `consolefix` is the mode's one pack, on every file's path; the `packless/` files load it themselves and
    take only the defines (`__CONSOLEFIX_ROMS__` and the pack folders).
  - `run-ui-tests.mjs` keeps `PACK_TESTS` (the packs a slug has on its path) and `MUST_LOAD` (the packs the host must
    have loaded, which a pack refused by design is not in): `audio-routing-pins`, `files` and `packs-settings` name
    `consolefix`; under `--packs` every slug gets it but `CONSOLEFIX_SLUGS`, which install or stage it themselves.
  ```

- [ ] **The product lists: `desktop` is the union** (lines 741-751, section "The packages")
  Replace the passage beginning ``**Every list but `dev` gets its own tree**, and its own bundles`` and ending `and
  none carries Mesen. The desktop's run also writes the typecheck paths:` with:
  ```markdown
  **Every list but `desktop` gets its own tree**, and its own bundles (the control plane and the React UI as one
  shared module set, plus the script nodes and the render worker): `generate({ product })` (the
  CLI's `--product` with `--build-dir`, or `--products-dir` for the typecheck's tree) writes
  `build/products/<name>/packages/retroplug/{src,ui}/generated/` (`plugin`'s and `packs-host`'s), in the shell's shape,
  with a `tsconfig.json` over it that `pnpm typecheck` runs for every list but `desktop` (into
  `packages/retroplug/.products/`, so the typecheck creates no `build/` for a build to mistake for a configured tree);
  the shell's own tree (generated from the `desktop` list) is the one CLI tree there is. The shell's sources
  read their `../generated/*` modules through esbuild's `onResolve`
  ([tools/product-generated.js](../tools/product-generated.js)): a bundle built for a product answers those relative
  imports with the product's file. A product list is validated as the `desktop` list is, and it must be a SUBSEQUENCE of
  the `desktop` list, in its relative order; its script-node span labels are its own positions (the plugin and the
  desktop both number their six script nodes 16 to 21; the carts' sync nodes are their packs' and take their labels at
  load). **The `desktop` list** (`retroplug.products.desktop`) is the union and the reference every other list is held
  to, in both languages: the shell's own tree (`src/generated`, `ui/generated`, `cli/generated`) is generated from it,
  so the typecheck and the pure tier see every package, and `retroplug-node`, `retroplug-render-host-test` and the test
  binaries that take the whole list name it (`RP_DESKTOP_PACKAGES`). **`desktop` and `plugin`** are the shipped lists:
  every package either names ships, and any other console reaches them as a pack, never linked. No product list
  carries a cart (`bliptoaster`, `smsggdj`, `risa`): all three live in repos of their own and none is in this tree, so
  the pack modes build on the `desktop` and `plugin` lists themselves. The desktop's run also writes the typecheck
  paths:
  ```

- [ ] **The literal guard keeps a departed console's ids** (lines 863-864)
  Replace the passage beginning `console or a cart a product adds is guarded without an edit to the test` and ending
  `which may not read the registry (decision 13).` with:
  ```markdown
  console or a cart a product adds is guarded without an edit to the test, and its knowledge stays its package's. One
  that left the tree stays guarded by a frozen list the registry no longer derives: the departed carts' ids
  (`DEPARTED_CARTS`) and, beside them, the departed console's (`DEPARTED_CONSOLES`: Mesen's `nes`, `.nes`, `mesen` and
  `rp.mesen.*` among them). The exemptions are the frozen v2 to v3 step's four package role-kind keys, which may not read
  the registry (decision 13).
  ```

- [ ] **Cart tests run in `packs-ci`, not downstream jobs** (lines 882-885)
  Replace the passage beginning ``runner's slug for one is `<package>/<path>``` and ending
  ``[`smsggdj-downstream`](#the-packages)). Tests of the stores,`` with:
  ```markdown
  runner's slug for one is `<package>/<path>` (`lsdj/sav`, `n8/n8MidiToFifo`; risa's and smsggdj's tests are their
  repos', run by their CI and by the index repo's `packs-ci`), so a filter's spelling follows the
  move (the pure tier runs no smsggdj slug: its tests are its repo's own). Tests of the stores,
  ```

- [ ] **`LinkRomModel.hpp` is SDK contract** (lines 896-897)
  Replace ``LinkRomModel.hpp` (BlipToaster's link ROM's rules, driven from`` / ``both sides of the N8/Mesen edge),``
  with:
  ```markdown
  `LinkRomModel.hpp` (BlipToaster's link ROM's rules, which the N8's sender here and a NES pack's emulated cart FIFO
  are both held to; the SDK carries it, so a breaking edit bumps `RP_API_LEVEL`),
  ```

- [ ] **Adding a package: its place in `desktop`** (lines 960-964, "Adding a package" item 4)
  Replace the passage beginning ``4. Its place in `retroplug.products.dev` (the root`` and ending ``subsequence of the
  `dev` list in the same order,`` with:
  ```markdown
  4. Its place in `retroplug.products.desktop` (the root [package.json](../package.json)), and in `plugin` where the
     plugin carries it, is after its dependencies: the
     list is the dependency order and the registration order both, and the generator refuses a package listed before one
     it depends on. A package that may not reach a shipped binary (GPL code among them) is no list's: it is a pack of its
     own repo. A product that differs from the `desktop` list names its own list (`retroplug.products.<name>`),
     which is a subsequence of the `desktop` list in the same order,
  ```

- [ ] **A console package's native half: one in tree** (lines 1157-1180)
  Replace ``three rules the two console packages (four node types between them) follow (F2,`` with:
  ```markdown
  three rules a console package follows (`sameboy` here; a console pack's native half follows them too, against the
  SDK's `system`) (F2,
  ```
  then replace ``(`mesen` declares `n8-wire`,`` / ``whose reliable-link header its emulated FIFO speaks)`` with
  ``(a NES pack that emulates`` / ``the N8's FIFO declares `n8-wire`, whose reliable-link header that FIFO speaks)``;
  replace ``its third-party library (`sameboy`, `mesen`)`` with ``its third-party library (`sameboy`)``; and replace
  ``(`retroplug-sameboy-test`; `retroplug-mesen-test` is the Mesen repo's)`` with ``(`retroplug-sameboy-test`)``.

- [ ] **The `blocks-tiny-*` files** (lines 1205-1207, section "Hosts → test tiers")
  Replace ``so `parity-blocks-tiny` runs the four `parity/blocks-tiny-*` files`` with the count the tree holds
  (`ls packages/retroplug/test-native/parity/blocks-tiny-*.test.ts | wc -l`, three at the time of writing).

- [ ] **No `__REPO_RESOURCES_DIR__`** (lines 1251-1253, section "Skips are reported, and ratcheted")
  Replace the passage beginning ``Fixtures are reached through injected paths, never a literal:
  `__REPO_RESOURCES_DIR__` (committed,`` and ending ``runner injects as the native one does),`` with:
  ```markdown
  Fixtures are reached through injected paths, never a literal: `__RESOURCES_DIR__` (the sibling resources tree,
  `RETROPLUG_RESOURCES_DIR`, which the pure runner injects as the native one does),
  ```

- [ ] **Parity: the Game Boy groups, the rest in their packs' repos** (lines 1284-1300, section "The parity baseline")
  Replace the case, group and file counts (`renders 125 scripted cases in 20 groups`, `The suite is 24 files`) with the
  tree's (count the baseline JSONs' case keys and the `.test.ts` files under `test-native/parity/`; 116, 17 and 21 at
  the time of writing). Then replace the passage beginning `The Mesen repo holds the groups whose subject is Mesen` and
  ending ``and proved in RetroPlug by `smsggdj-downstream`.`` with:
  ```markdown
  Every group here boots a Game Boy. The groups whose subject is another console are its pack's repo's: a NES pack's
  (the Mesen repo's `test/parity`, on the CLI SDK's `retroplug-cli`,
  [the part 3b plan](../docs/downloadable-packs-part3b-plan.md), with `determinism`'s NES and smsggdj cases and
  `host-midi-order`'s NES case), risa's (`risa` and `blocks-tiny-risa`, its repo's `test/parity`, the ROM cases in its
  full run) and smsggdj's (`sync-sms`, `test/parity/sync-sms.test.ts` in
  [its repo](https://github.com/tommitytom/RetroPlug-smsggdj) on its `baseline/sync-sms.json`, moved byte for byte,
  exact on the same target and under the same variables). Each runs in its repo's CI and in the index repo's
  `packs-ci`, never here.
  ```
  Note: the CI counts at lines 1410-1412 are recounted the same way.

- [ ] **blocks-tiny: the Game Boy groups, risa's elsewhere** (lines 1328-1335)
  Replace ``The four `blocks-tiny-*` groups`` with the tree's count, and replace ``parallel) and risa's host sync in the
  same partitions, their tempo and transport points on 1-frame blocks.`` with:
  ```markdown
  parallel) in the same partitions, their tempo and transport points on 1-frame blocks (risa's host sync is its repo's
    `blocks-tiny-risa`).
  ```

- [ ] **Determinism names no Mesen core** (lines 1344-1345)
  Replace ``off, Mesen NES RAM all zeros, the SMS VDP starting at scanline 0. The app keeps the random power-on.`` with:
  ```markdown
  off (a console pack that reads the same switch, through `system`'s header in the SDK, powers on fixed too). The app
    keeps the random power-on.
  ```

- [ ] **The Mesen goldens are held in their own repo** (lines 1359-1362)
  Replace the passage beginning ``The Mesen repo's goldens are the same target's bytes: RetroPlug's
  `mesen-downstream``` and ending `every moved case to its baseline on target.` with:
  ```markdown
    The Mesen repo's goldens are the same target's bytes, held there by its own `tools/ci.sh`, which first refuses a
    pack built by another compiler than the SDK's (`retroplug-sdk.json`'s `compiler` against the pack build's
    `compiler.txt`, ID and major version); no RetroPlug job runs them.
  ```

- [ ] **A RetroPlug change that moves a pack's golden** (lines 1381-1388)
  Replace the passage beginning `- **A RetroPlug change that moves a Mesen golden**` and ending `by the same rule, as a
  real` / `change.` with:
  ```markdown
  - **A RetroPlug change that moves a pack's golden** fails no job here: the index repo's `packs-ci` meets it, on a run
    dispatched with the change's commit (whose `build.yml` run made its SDK) or once that commit is the newest green one,
    and the pack re-records in its own repo against that SDK, as a real change. Dispatch `packs-ci` on a branch's commit
    before merging a change to the sync, render, kit or N8 paths the packs ride.
  ```

- [ ] **risa's kit parity: no downstream job** (line 1474, section "The kit baselines")
  Replace ``(`RP_KIT_GOLDEN_REQUIRE_TARGET=1` on its repo's linux-x64 leg and in `risa-downstream`).`` with
  ``(`RP_KIT_GOLDEN_REQUIRE_TARGET=1` on its repo's linux-x64 leg).``

- [ ] **smsggdj's renders: no downstream job** (lines 1501-1503, section "The render baseline")
  Drop the clause that names `smsggdj-downstream`, so the sentence reads ``spawning the CLI's `render` with
  `RETROPLUG_DETERMINISTIC=1`), held to its `test/parity/golden/render-baseline.json`,`` / ``whose records are the ones
  the old golden held, on the same target``.

- [ ] **The two modes: no launch pack by default, the fixture under `--packs`** (lines 1539-1547, section "The test
  tiers") Replace the passage beginning `**The native and UI tiers' two modes.**` and ending ``retroplug-host` loads the
  launch packs in both.`` with:
  ```markdown
  **The native and UI tiers' two modes.** Both runner modes bundle the pack way: against their mode's product tree, with
  the render set's shared modules external and a prelude (`_packsPrelude.ts`) that awaits the launch packs' halves and
  fails, naming why, unless every pack of the mode loaded (the runners' `__MODE_PACKS__` define names them, and
  `packs-settings` holds the Packs page to that set rather than to the host's own report). The default mode runs on the
  shipped `desktop` list with no launch pack: a file in a runner's fixture table gets `consolefix` or `trackfix` on
  `RETROPLUG_PACK_PATH` ([the fixture console](#the-fixture-console-consolefix)). `--packs` runs every file on `desktop`
  again (`retroplug-host-packs`, `retroplug-ui-test-packs`) with the fixture console on `RETROPLUG_PACK_PATH`, the mode's
  one pack (`consolefix`, which the prelude requires), so every case runs with a console that came as a pack; a
  `packless/` file meets a host with none. Both modes set `RETROPLUG_NO_BUNDLED_PACKS=1`, so no file meets a pack a
  build left beside a host. `retroplug-host` loads the launch packs in both.
  ```

- [ ] **"What still loads Mesen" becomes "no shell test rides an outside pack"** (lines 1549-1577)
  Replace the passage beginning `**What still loads Mesen.** No cart test is left in this tree` and ending `and run on
  the SDK's node rig there).` with:
  ```markdown
  **No shell test rides an outside pack.** No cart test is left in this tree, and no console pack's either: a NES pack's
  tests are its own repo's, and BlipToaster's, smsggdj's and risa's tests are their repos'. BlipToaster's 11 test files
  are its pack's own, run in its repo's CI by the `pack` job and by its scheduled check, against the SDK. **risa's tests
  are its repo's own**: its 47 files (`test/cli`, 43, and `test/parity`, 4), SDK-only like smsggdj's, run in its repo's
  CI on all four platforms (the public set, each gated file its count of skips) and in the index repo's `packs-ci`; the
  ROM cases and the goldens that need them run in the full run by hand, with the resources tree on `linux-x64-gnu13`.
  Its structural cases run on synthetic saves the pack's own codec writes (at the record versions the real saves held),
  so a public run needs no risa file; its ROM cases and its oracle cases read the local resources tree
  (`<resources>/roms/risa`), which is in no repo, through `-- --resources`. smsggdj's tests are its repo's own too
  (`test/cli`, 21 files, and `test/parity`, 2), SDK-only (importing `retroplug-cli`, `pack:smsggdj/*` and their flat
  siblings): its CI runs all 23 on all four platforms, and the index repo's `packs-ci` runs them against a RetroPlug SDK
  and the Mesen pack it built first ([the part 6 design](../docs/downloadable-packs-part6-design.md) section 7). Every
  other case that touched a NES, SMS or GBA either moved to the Mesen repo's own tests or rides mGB,
  [`consolefix`](#the-fixture-console-consolefix), `trackfix` or the stub `nes` console, so no RetroPlug shell test
  depends on an outside console pack. The stub (`packages/retroplug/test/_stubNes.ts`, node type `rp.stubnes.nes`, core
  `stubnes`) is a pure-TS console descriptor claiming platform `nes`, with no native half and in no product: the N8
  packages (`n8`, `n8-wire`) act whenever some pack claims `nes`, so their tests plan against it in the pure tier, where
  no core runs. In the C++ tier `retroplug-products-test` links the `desktop` list's packages for the product table and
  runs no core, and `retroplug-engine-graph-test`, `retroplug-audio-test`, `retroplug-packs-test` and
  `retroplug-packs-heap-test` load no outside pack (the cases that rode a NES ride `consolefix` or mGB; the
  Mesen-subject ones are the Mesen repo's own).
  ```
  Note: the file counts (11, 47, 43, 4, 21, 2, 23) are copied from the old text; keep them unless they changed.

- [ ] **`test:native` row: no launch pack** (line 1661, section "pnpm scripts")
  Inside the row, replace `Real-host suite, Mesen from the pack beside the host (` with `Real-host suite, with no launch
  pack (`, and replace ``the empty record; Mesen's two are held in the Mesen repo's `test/cli/nes-core-bytes.test.ts`).``
  with `the empty record).`

- [ ] **`test:ui` row** (line 1663)
  Replace the row whose first cell is `` `test:ui` `` with:
  ```markdown
  | `test:ui` | `retroplug-ui-test` | LVGL React UI suite, with no launch pack. `test-ui/files.test.ts` runs the fixture console (`consolefix`, `tone.rpfix`, its card picked through System > SD Card with the file dialog stubbed) with Files open beside it, every action run against the card and checked on disk, then a second card picked and the view checked to follow the rebuilt system; `side-views.test.ts` holds the side-cell layout and remount rules. |
  ```

- [ ] **`test:native:packs` row: the fixture is the mode's pack** (line 1664)
  Replace the row whose first cell is `` `test:native:packs` `` with:
  ```markdown
  | `test:native:packs` | `retroplug-host-packs` | The native tier again with the console fixture loaded as a pack (`run-native-tests.mjs --packs`): files bundle against the `desktop` registries with the render set's shared modules (zod among them) external, a prelude awaits `loadAppPacks()` and fails unless the mode's pack (`consolefix`) is loaded, and `RETROPLUG_PACK_PATH` names `build/packs/consolefix/<version>` then a fixture file's other fixture packs, with the bundled lookup off. Proves the whole tier runs with a console pack loaded at run time. Files under `test-native/packless/` run in this mode only, with no prelude and no pack on the path: they load what they need through `loadPackNow` from the folders the runner defines (`__CONSOLEFIX_PACK__`, `__PACKS_BUILD_DIR__`), which is what proves a project naming missing packs (`missing-packs.test.ts`, `live-load.test.ts`). The script also builds `retroplug-ts-fixture-packs` and `retroplug-packfixture-api-older-pack`, the fixture packs those cases load. Linux CI only. |
  ```

- [ ] **`test:plugin` row: the Mesen clauses** (line 1666; replacements inside the row)
  1. Replace ``links no shell target; the Mesen package's `-mesen-test` is defined by its CMake and runs in the Mesen
     repo and RetroPlug's `mesen-downstream` job, no longer here)`` with `links no shell target)`.
  2. Replace `packs in running Engines and the Mesen package as a pack,` with `packs in running Engines and the fixture
     console as a pack,`.
  3. Replace `each console's bits held against a directly built core, a Master System's staged stem, and a refused plan`
     with `each console's bits held against a directly built core, and a refused plan`.
  4. Replace the passage beginning `a Mesen audio ring's fill, drain, wrap, growth and overflow counter` and ending
     ``so they `SKIP`, counted, where the resources tree has none) with every counted window`` with `the whole block for
     a Game Boy and for the fixture console, each also through the Engine across its state publishes, with every
     counted window`.
  5. Replace `a live arm sizing nothing, a re-activation growing the ring,` with `a live arm sizing nothing (on the
     fixture console), a re-activation growing a Game Boy core's block buffers,`.
  6. Replace ``(NES, SMS, its two rebuild knobs and a Game Boy built directly and through the backend; a GBA `SKIP`s
     without its fixture)`` with `(a Game Boy built directly and by the Engine)`.
  7. Replace the passage beginning ``(`[video]`, a frame's buffers being reused) and Mesen's cleared controller state``
     and ending `as each is built once per process)` with ``(`[video]`, a frame's buffers being reused)``.
  8. Replace `the tap a capability only a NES offers (the engine's tap` with `the tap a capability a console declares,
     the fixture console's and not the Game Boy's (the engine's tap`.
  9. Replace `with what the system it drives fed its own N8 FIFO (one cart per document, the matrix's quiet block
     comparing empty to empty)` with ``with what the system it drives accepted (the fixture console's cart; one cart per
     document, the matrix's quiet block comparing empty to empty; a row naming the stub console's `rp.stubnes.nes` is
     left out, as no binary here plans it)``.
  10. Replace `every routing, every LSDj sync mode, risa sync, a controller session` with `every routing, every LSDj
     sync mode, a controller session`.
  Note: read `SystemNode.test.cpp`, `ProtocolNodes.test.cpp` (whose `kSystemTypes` part 1 gave `rp.consolefix.tone`
  and `rp.stubnes.nes`) and `BuildGraphGoldens.test.cpp` as part 1 left them, and make each clause say what they hold
  (clauses 3 to 7 were already stale before this branch).

- [ ] **Drop `build:mesen-all`** (line 1672)
  Delete the table row whose first cell is `` `build:mesen-all` ``.

- [ ] **The CLI rows** (lines 1675-1676)
  Replace the rows whose first cells are `` `test:cli-ts` `` and `` `test:cli-ts:packs` `` with:
  ```markdown
  | `test:cli-ts` | `retroplug-cli` | Runs a directory of `.ts` tests through the CLI's own embedded stripper + harness - the consumer-kit path ([09-cli-debugging.md](09-cli-debugging.md)); no mode reads packs beside the CLI, so a leg loads only the packs it names. In CI. |
  | `test:cli-ts:packs` | `retroplug-cli-packs`, the two packs (`consolefix`, `trackfix`) and their archives, the fixture packs | `tools/run-cli-ts-tests.sh --packs`: the same suite on the `desktop` CLI again, with the fixture console and `trackfix` packs installed from their `.rppack` archives (at their `pack.json` versions) into its scratch data root, so a session's fixture-console and menu-model cases (sections 9b and 9c) run on pack-loaded code; section 10 ([the pack archive](#the-pack-archive)) runs in both modes. In CI, on the linux x86 job (`RP_RENDER_GOLDEN_REQUIRE_TARGET=1`). |
  ```

- [ ] **`reaper:all` counts and the suite's legs** (line 1680, and lines 1689-1696, section "Running the Reaper leg in
  parallel") Rewrite the `reaper:all` row's counts and the leg list from `tools/run-reaper-suite.sh` as part 1 (its task
  18) left it: the suite runs 11 checks, the 5 renders (`mgb-smoke`, `mgb-midi-timing`, `lsdj-midi-metro`,
  `lsdj-arduinoboy-metro`, `lsdj-midi-drift`) and the 6 editor/host ones (`editor`, `editor-reopen`, `editor-autoload`,
  `params-vst3`, `params-clap`, `params-autoload`), and the two multi-instance checks (`reaper:two-instances`, `-load`)
  stay outside it. Delete the sentences about `sms-sync` and `gg-sync` building their pack with
  `tools/smsggdj-pack.sh` and the suite marking them broken (from `` `sms-sync` and `gg-sync` build their pack `` through
  `` marks only those two broken when it does not build. ``); `params-autoload` loads mGB's ROM file and needs no pack.
  The row's em dash becomes ` - `. Read the section's text against `tools/run-reaper-suite.sh`'s header once written:
  the two must agree.

- [ ] **The dpf.js seam: `--recursive` fetches no Mesen** (lines 1723-1724, section "The dpf.js seam")
  Replace ``(clone with `--recursive`, which also fetches the`` / ``packages/mesen` submodule).`` with
  ``(clone with `--recursive`).``

- [ ] **Each console's core: SameBoy alone** (line 1754)
  Replace ``core is its package's (`retroplug-sameboy`, `retroplug-mesen`);`` with ``core is its package's
  (`retroplug-sameboy`);``.

- [ ] **The pack-path verification row** (line 1773, section "The headless verification loop")
  Replace the row whose first cell begins `**The pack path**` with:
  ```markdown
  | **The pack path**: a pack's folder (`TS_HALVES`, `build-pack-halves.mjs`), the pack hosts, `ensureLaunchPacks`, a shared module set, a dormant cart | `pnpm test:native:packs && pnpm test:ui:packs` | The whole native and UI tiers against the fixture console loaded as a pack; the two scripts build the pack hosts and the pack folders by name first (`retroplug-host-packs` or `retroplug-ui-test-packs`, and `retroplug-consolefix-pack`). A change to a pack's halves (`tools/build-pack-halves.mjs`, `PACK_BUNDLED`, a half's source) is proved by `pnpm test script/build-pack-halves`, `retroplug-packs-test "[packs-script]"` and the two pack modes, and a change to what the SDK stages (`cmake/sdk/stage-sdk.cmake`) by `packages/native/test/packs/console-fixture/tools/ci.sh` against a freshly staged SDK (`build.yml`'s `sdk-fixture` job). |
  ```

- [ ] **Sanitizer: instrumented fixture packs, the fixture's two copies** (lines 1885-1891, section "Sanitizer
  specifics") Replace ``retroplug-host-packs` with the Mesen pack built instrumented into `build-<san>/packs`;`` with
  ``retroplug-host-packs` with the fixture packs built instrumented into `build-<san>/packs`;``, and replace `the
  address run also holds the Mesen package's static build and its pack, two copies of one core,` with `the address run
  also holds the fixture console's static build and its pack, two copies of one core,`.

- [ ] **Build gotchas: the Mesen bullets out, the pack licence kept** (lines 1940-1975, section "Build gotchas")
  Replace the passage beginning `- **Mesen's core is in the Mesen repo, and its rules are that repo's.**` and ending
  ``since the per-TU `-w` cannot reach it.`` with:
  ```markdown
  - **A pack carries its own licence.** A `LICENSE` file beside its manifest (the fixture console's
    [LICENSE](../packages/native/test/packs/console-fixture/LICENSE)) is copied into the pack's folder by
    `retroplug_pack_module()`, which `retroplug_pack()` calls, so every copy and archive of the pack carries it.
  - **No release ships a pack.** Each release job fails if a `packs/` folder reaches `dist/` (`release.yml`'s packaging
    steps); a console beyond the Game Boy reaches a user as an installed pack.
  ```

#### spec/07-remaining-work.md

Every Mesen-only, smsggdj-only and risa-only entry leaves (with its checklist line); the ones that are still
RetroPlug's work lose their Mesen wording. The table's MOVE texts are carried to the other repos (see "How to apply").

**Disposition table**

| Entry | Disposition | Why | Text to carry elsewhere (MOVE) |
|---|---|---|---|
| The cart repos say RetroPlug's pack support is unreleased (210-215) | MOVE | The work is a commit in each cart repo. | **BlipToaster** (its work list): "The README and release notes say the NES through the Mesen pack, the N8 bridge and this pack with `bliptoaster-rom` are in RetroPlug's development branch and not in a release. The first RetroPlug release that carries packs is followed by a commit here that removes the note." **smsggdj and risa** (each): "The README and release notes say RetroPlug's pack support is in its development branch and not in a release. The first RetroPlug release that carries packs is followed by a commit here that removes the note." |
| BlipToaster's harness on the SDK (217-221) | REWRITE | Still RetroPlug's (the sync tool is here), but the NES pack can no longer come from a RetroPlug checkout. | |
| The cart side of the N8 path outside RetroPlug (223-228) | REWRITE | The work is SDK work (RetroPlug's); only the wording names Mesen as the consumer. | |
| A Mesen test that failed once in CI (230-236) | MOVE | The test lives in the Mesen repo. Merged with the drift entry below. | Mesen: "**The NES split-render drift case is flaky.** `test/cli/nes-capture-mix-drain.test.ts`'s case "a NES split export's 1500 ms mix settle is the unarmed mix's, so the render does not drift" has failed three times and passed on rerun each time: on RetroPlug's macOS CI while the case was RetroPlug's (run 45833854438), on this repo's Windows CI, and in RetroPlug's `mesen-downstream` job (run 48557648483). Each time the armed and the plain post-settle mix first differed at sample 314. It assumes two Mesen cores' sound is bit-identical despite the NES's random power-on RAM; another reading is a real drift that depends on timing. Work: find the nondeterminism and make the case deterministic, never by loosening it." |
| smsggdj's Save after a reboot cut off its own save (238-243) | MOVE | smsggdj's code. | smsggdj: "**A Save after a reboot cut off the cart's own save.** A reboot that cuts off the cart's FILES SAVE routine leaves a hole in its song directory, so `isBatteryBusy` stays true and RetroPlug's Save refuses until the cart rewrites its directory. Work: decide and implement how the pack recovers (for example, treat a hole present at boot as not busy) in the catalog's `isBatteryBusy`, with a test in `test/cli`, released as a new version and indexed." |
| smsggdj's fuzz takes an append for a write-back (245-250) | MOVE | smsggdj's test. | smsggdj: "**The fuzz takes an append for a write-back.** `working-song-fuzz` accepts a host Save of a clean tracked song that appends (`replaced: false`) where it should replace the song's slot, so a lost tracking (as a dead `isPlaybackDrift` causes) passes it; the deterministic working-song cases hold drift today. Work: an invariant that such a Save replaces its slot, so the fuzz holds it too." |
| The pack template has no .gitattributes (252-257) | REWRITE | RetroPlug's template. "Mesen's lines" pointed into the removed submodule. | |
| A CLI test waiting on a child needs keepAlive() (259-265) | KEEP | RetroPlug's work; smsggdj is cited only as an external repo that met it. | |
| No test plans every golden NES document on Mesen (267-272) | MOVE | Moot here: the build-graph goldens' NES rows went onto the console fixture (the role goldens' N8 rows onto the stub `nes` console), and no RetroPlug test can plan on Mesen. | Mesen: "**No test plans every NES document shape on Mesen.** RetroPlug's build-graph goldens hold their former NES rows on its own fixture console (and its role goldens' N8 rows on a stub console that runs no core), and its part 6 deleted the binary that planned each golden NES document on Mesen in one place. This repo's sessions plan a subset, so a document whose plan breaks on Mesen alone (a sync role, a split routing, the N8 cart node beside a NES) is not seen unless one of them carries it. A test that plans the whole set on Mesen, through the SDK, is missing." |
| The Windows Reaper wrappers and the cart packs (274-280) | DELETE | Moot. The legs that needed a cart pack on Windows (`sms-sync`, `gg-sync`) are parked (the new entry "A DAW harness in the SDK" below), and `reaper:win-params` now autoloads mGB, which needs no pack (part 1 dropped `RP_CART_PACKS` from both params scripts); no remaining Reaper leg loads a cart pack. | (none) |
| Resolution's gaps (431-441) | REWRITE | The Mesen 0.1.0 sentence is about the index's data, which is retroplug-packs'. | retroplug-packs: "An installed Mesen 0.1.0 provides nothing in the index's eyes (its index version has no fields) until it updates to 0.1.1, so `for-rom` can offer Mesen to someone who has 0.1.0 installed but not loaded." |
| The pack SDK's gaps (462-471) | REWRITE | "the downstream job is Linux x64 only" moves with the downstream jobs. `nes-bench` is retired and `reaper:n8-midi-timing` parked. | retroplug-packs: "**packs-ci's platforms.** RetroPlug's downstream jobs built on Linux x64 only, so an SDK break on Windows or macOS showed only in a pack's own CI; packs-ci decides whether it builds each entry on more." The `nes-bench` clause ("it comes back only once the SDK carries a profiling CLI") is the Mesen repo's "Known gaps" (part 2); the plugin half is the new entry "A DAW harness in the SDK". |
| The unmerged branches' Mesen and core commits (484-489) | REWRITE (heading kept) | The branches are RetroPlug's; the pointer bump and `tools/mesen-history-filter.sh` are gone. | Mesen: "**RetroPlug's unmerged branches carry Mesen commits.** `feature/snes`, `feature/wonderswan`, `feature/mesen-sms` and `feature/web` edit Mesen as it was in RetroPlug's old submodule; each one's Mesen commits land here, on a branch of their own, when that RetroPlug branch merges." |
| The Node addon loads no pack (497-509) | REWRITE | Still RetroPlug's (the addon), but the proof named Mesen, smsggdj and `tools/smsggdj-pack.sh`. | |
| P3: cores borrow their pinned ROM (568-574) | REWRITE | RetroPlug's seam; the Mesen and Master System specifics move. | Mesen: "**P3: cores borrow their pinned ROM.** Mesen's cores keep their own ROM copies on top of the `rom` resource a RetroPlug node pins for the system's life, so a 32 MB GBA ROM is +32 MB per system, per plugin instance, and a Master System re-reads its staged file on reset. RetroPlug's P3 has cores borrow their node's pinned bytes; Mesen's cores follow once the SDK hands them over." |
| P7: the rest of the capability split (584-592) | REWRITE | Drop the `MesenNode.cpp` parenthetical. | Mesen: "**One node file per console.** `MesenNode.cpp` holds all three consoles' nodes; RetroPlug's P7 wants a node file per console." |
| Allocations left on the block thread (608-626) | REWRITE | Bullets 1 (the Mesen state publish) and 2 (the N8 firmware's SD path: `_txQueue` is in Mesen's `NesEverdriveFifo.hpp`) are Mesen's. | Mesen: "**Allocations left on the block thread.** A Mesen core's 0.5 s state publish allocates inside its streaming serializer, every 24 k frames at 48 kHz, so every `[alloc]` case on an Engine-built Mesen core charges a whole interval uncounted first. The emulated N8 firmware's SD path still allocates (`NesEverdriveFifo.hpp`: `std::string` and `std::filesystem` in its command handlers, a bigger directory listing). The other half is its `_txQueue`'s unbounded growth when a ROM writes `CMD_USB_WR` and no host drains it; bounding it would change the "never drop a byte the device would deliver" contract. No block test drives an SD command, so the SD path's allocations are ROM-dependent. The same queue is a `std::vector` the debug `drainCoreBytes` RPC swaps empty, so a non-link ROM's next write after a drain grows it. (RetroPlug's C4 design, section 12.)" |
| Dead code and the kernel test names (667-681) | REWRITE | Renaming risa's and smsggdj's cases is their repos' work. | risa: "A `test/cli/dsp-risa-sync` case name still says "the kernel" where it means the protocol nodes (RetroPlug's B3b kept every test identity it did not have to change)." smsggdj: "`test/cli/dsp-sms-sync` and `plugin-controlplane` case names still say "the kernel" where they mean the protocol nodes (RetroPlug's B3b kept every test identity it did not have to change)." |
| Threaded engine cases are smoke runs (695-705) | REWRITE | The case's GBA was already swapped for the console fixture (64a370db6), so the text is stale. | |
| The NES split-render drift case fails on macOS now and then (707-715) | MOVE | Same Mesen test as "A Mesen test that failed once in CI". | (merged into that entry's carry text above) |
| A stale tracker sync role stays placed (793-809) | KEEP | A shell bug in `protocolPipeline` / `rebuildInPlace`; risa is only the example. | |
| CI sees 6 of 10 render cases (830-835) | REWRITE | The render baseline is all Game Boy already; "a NES" and "BlipToaster" are a NES pack's. | |
| A GBA render case (837-840) | MOVE | The GBA is Mesen's. | Mesen: "**A GBA render case.** No render case covers the GBA: without a BIOS the GBA ROM the tests boot renders exact silence. (RetroPlug's D3 design, section 10.)" |
| Render residuals (848-870), last bullet | REWRITE | The bullet names Mesen as the example. | |
| The behavioural render tests run in-process (872-878) | KEEP | smsggdj is only a contrast; the work is RetroPlug's. | |
| The CLI's N8 tools stream unframed and unguarded (946-955) | KEEP | Moving `n8-bridge` onto the native link is RetroPlug's work; risa's `n8-sync` is a fact in the list. | |
| NES per-mapper expansion sub-channels (972-979) | MOVE | Mesen's mixer and mappers. `resources/roms` and `reaper:params-vrc7` both go. | Mesen: "**NES per-mapper expansion sub-channels.** Per-console channel output ships end to end; the open piece is the per-mapper expansion voices (VRC6 pulse and saw, VRC7's six FM channels, N163, MMC5, FDS, S5B). They live inside each mapper's audio class before they sum into the chip's `AudioChannel` delta, so they need a per-mapper audio tap deeper than the `NesSoundMixer` edit; VRC7's emu2413 core is the one large tap. Test material is not the obstacle: `test/roms/bliptoaster-{vrc6,vrc7,n163,mmc5,s5b}.nes` are committed. (RetroPlug's `spec/10-multichannel-audio-out.md` section 3b.)" |
| Mesen .mlb labels in the CLI debugger (1004-1007) | MOVE | The label path (`LabelManager`, `Cc65DbgParser.hpp`) is in the Mesen repo. | Mesen: "**`.mlb` labels in the CLI debugger.** `loadLabels` reads cc65 `.dbg` files (`native/src/debug/Cc65DbgParser.hpp`) into the NES debug session's `LabelManager`; Mesen's native `.mlb` label files need a new parser (Mesen's C# one isn't vendored). A CLI-only nicety." |
| Files: streamed copies, rename and move (1098-1115) | KEEP | "The emulated card" names no pack, and the streamed transfer through the storage capability is RetroPlug's. | |
| Deferred: One Mesen library for every product (1138-1141) | MOVE | Mesen's cache defaults; `tools/build-mesen-all-consoles.sh` leaves. | Mesen (deferred): "**One library for every product**, built with the package's cache defaults: a product that wants fewer consoles, or an embedder who wants SNES back, flips a cache variable (the all-consoles build proves the ON build); a library per console set is a later question the compile-out filter's table is written to make cheap." |

Entries checked that need nothing: Downloadable packs, Pack tests still missing, The first release that carries packs, the Pico entries, Input-drop counters, The tap's mode bound ("the NES numbering" names a platform, not a pack), and DAW MIDI to a cart with no NES system. A grep found no line about the dev list, dev packs, `RP_TEST_WITHOUT_PACK` or `__REPO_RESOURCES_DIR__`.

**Steps**

- [ ] **Delete the moved and moot checklist lines** (spec/07 lines 22, 25, 26, 27, 30, 31, 84, 99, 118, 122)
  Delete exactly these lines:
  ```markdown
  - [ ] [The cart repos say RetroPlug's pack support is unreleased](#the-cart-repos-say-retroplugs-pack-support-is-unreleased)
  - [ ] [A Mesen test that failed once in CI](#a-mesen-test-that-failed-once-in-ci)
  - [ ] [smsggdj's Save after a reboot cut off its own save](#smsggdjs-save-after-a-reboot-cut-off-its-own-save)
  - [ ] [smsggdj's fuzz takes an append for a write-back](#smsggdjs-fuzz-takes-an-append-for-a-write-back)
  - [ ] [No test plans every golden NES document on Mesen](#no-test-plans-every-golden-nes-document-on-mesen)
  - [ ] [The Windows Reaper wrappers and the cart packs](#the-windows-reaper-wrappers-and-the-cart-packs)
  - [ ] [The NES split-render drift case fails on macOS now and then](#the-nes-split-render-drift-case-fails-on-macos-now-and-then)
  - [ ] [A GBA render case](#a-gba-render-case)
  - [ ] [NES per-mapper expansion sub-channels](#nes-per-mapper-expansion-sub-channels)
  - [ ] [Mesen .mlb labels in the CLI debugger](#mesen-mlb-labels-in-the-cli-debugger)
  ```

- [ ] **Delete the moved and moot detail entries** (spec/07)
  Delete each of these entries, from its heading up to the next `### ` or `## ` heading:
  - `### The cart repos say RetroPlug's pack support is unreleased` (210-216)
  - `### A Mesen test that failed once in CI` (230-237)
  - `### smsggdj's Save after a reboot cut off its own save` (238-244)
  - `### smsggdj's fuzz takes an append for a write-back` (245-251)
  - `### No test plans every golden NES document on Mesen` (267-273)
  - `### The Windows Reaper wrappers and the cart packs` (274-281)
  - `### The NES split-render drift case fails on macOS now and then` (707-716)
  - `### A GBA render case` (837-841)
  - `### NES per-mapper expansion sub-channels` (972-980)
  - `### Mesen .mlb labels in the CLI debugger` (1004-1008)

  Also delete the Deferred bullet that begins `- **One Mesen library for every product**, built with the package's
  cache defaults` and ends `([F2 design](../docs/modular-graph-phase-f2-design.md) section 10).` (lines 1138-1141).

- [ ] **Add the entry "A DAW harness in the SDK"** (the user's decision D2: the parked Reaper legs come back through it)
  In the checklist's **Package split** group, after the line
  `- [ ] [Downloadable packs](#downloadable-packs)`, add:
  ```markdown
  - [ ] [A DAW harness in the SDK](#a-daw-harness-in-the-sdk)
  ```
  and after the `### Downloadable packs` detail entry (before `### BlipToaster's harness on the SDK`, once the entry
  between them is deleted above), add:
  ```markdown
  ### A DAW harness in the SDK

  A pack's repo cannot run its own legs in a real DAW: the SDK ships no plugin binary (VST3, CLAP) and none of the
  Reaper harness, so the legs that drove a pack through the plugin left RetroPlug with the packs and run nowhere. They
  are `reaper:n8-midi-timing` (a NES's MIDI timing through the VST3, BlipToaster on the Mesen pack) and
  `reaper:sms-sync` / `reaper:gg-sync` (smsggdj's host sync on the Master System and the Game Gear). Work: the SDK
  gains the plugin binaries and the harness, [tools/reaper-env.sh](../tools/reaper-env.sh)'s per-job JACK, Xvfb and
  Reaper-config isolation (with its device guard) and a scenario runner (author a project with a pack on the path,
  render it, analyze the WAV), so a pack repo runs its own DAW legs; then `n8-midi-timing` returns in the Mesen repo and
  `sms-sync` / `gg-sync` in smsggdj's. Their scripts and fixtures were last in this tree at `e337fdcac`
  (`tools/author-nes-rplg.js`, `tools/author-sms-rplg.js`, `packages/retroplug/test-native/author-nes-rplg.ts`,
  `author-sms-rplg.ts`, `smsSyncSong.ts`, `tools/reaper-nes-timing-author.lua`, `tools/reaper-sms-author.lua`,
  `tools/smsggdj-pack.sh`, their `run-reaper-suite.sh` blocks and their `run-reaper-suite.ps1` entries), to recover
  from history. Until then the shell's DAW timing is held by
  `reaper:mgb-midi-timing` and the LSDj legs, and the plugin's parameter path by the `reaper:params*` legs on mGB
  ([14](14-hosts-harnesses.md)). With the harness a cart pack's own parameter lanes also return to a real host: the
  per-chip tables `reaper:params-vrc7` once listed through BlipToaster's pack are held today only by that pack's own
  table tests, never by a host listing them.
  ```
  `pnpm check:docs` does not check fragments, so check the anchor by hand: the heading reads exactly
  `### A DAW harness in the SDK`, which GitHub anchors as `#a-daw-harness-in-the-sdk`, the checklist line's target.

- [ ] **Rewrite BlipToaster's harness entry** (spec/07 lines 217-221)
  Replace the passage beginning `Its \`retroplug-cli/\` harness runs on a CLI and packs` and ending
  `design](../docs/downloadable-packs-part6-design.md) section 6.)` with:
  ```markdown
  Its `retroplug-cli/` harness runs on a CLI, a NES pack and its own pack that `tools/sync-cli-to-bliptoaster.sh`
  gathers on a developer's machine, so its ROM tests cannot run in its CI. On the SDK its `retroplug/sdk.json` pins (as
  the pack's tests run) they could, and the sync would retire. ([The part 6
  design](../docs/downloadable-packs-part6-design.md) section 6.)
  ```

- [ ] **Rewrite the cart side of the N8 path** (spec/07 lines 225-228)
  Replace the passage beginning `Mesen's \`n8-fifo-routed\` holds a routed NES's N8 FIFO` and ending
  `([6a-3b's plan](../docs/downloadable-packs-part6a3b-plan.md).)` with:
  ```markdown
  A NES pack can hold a routed NES's N8 FIFO against what its emulation accepted (the Mesen pack's `n8-fifo-routed`
  does), but nothing in the SDK records what `rp.n8.nes` pushed to its `CartLink`: the recording link is the C++ test's
  `RecordingCart`. The CLI needs an env-selected fake provider and an accessor for the bytes `rp.n8.nes` pushed, so a
  NES pack's repo can hold the cart node's pushes against the FIFO it already holds.
  ([6a-3b's plan](../docs/downloadable-packs-part6a3b-plan.md).)
  ```

- [ ] **Rewrite the template .gitattributes entry** (spec/07 lines 254-257)
  Replace the passage beginning `` `templates/pack/` (and so every `pack new` scaffold) and the approach-c`` and
  ending `(and \`pack new\` copies them), with a test that the scaffold carries them.` with:
  ```markdown
  `templates/pack/` (and so every `pack new` scaffold) and the approach-c fixture ship `tools/*.sh` with no
  `*.sh text eol=lf`, so a scaffolded repo's Windows CI checks them out CRLF and bash fails at their first line, as the
  Mesen pack's repo met before its `44c6883` and as smsggdj's repo avoids with its own file. Work: the template gains a
  `.gitattributes` with the lines the Mesen pack's holds (`*.sh text eol=lf`, its ROMs `binary`, its sources `diff`),
  `pack new` copies it, and a test holds that the scaffold carries it.
  ```

- [ ] **Drop the Mesen 0.1.0 sentence from Resolution's gaps** (spec/07 lines 437-439)
  Delete the passage beginning `An` / `installed Mesen 0.1.0 provides nothing in the index's eyes` and ending
  `so \`for-rom\` can offer Mesen to someone who has 0.1.0 installed but not loaded.` The entry then reads:
  ```markdown
  `pack update` does not resolve a new version's `requires`, so an update newly needing a platform installs and is
  refused at the next launch; a dependency installed and refused at the version the index offers is skipped, so its
  dependant installs and is refused at its live load without saying why; and an unknown ROM dropped together with its
  `.sav` raises no offer (a pick pairs the save and offers). An `.sms` or `.gg` whose header names the other
  machine is offered under its extension's platform (a rule cannot read the region nibble; the same pack either way).
  ([5a's plan](../docs/downloadable-packs-part5a-plan.md),
  [5b's](../docs/downloadable-packs-part5b-plan.md).)
  ```

- [ ] **Rewrite the pack SDK's gaps** (spec/07 lines 464-471)
  Replace the passage beginning `The SDK's \`packages.cmake\` cannot build a script half` and ending
  `[M5c's](../docs/downloadable-packs-m5c-plan.md), [the CLI plan](../docs/downloadable-packs-cli-plan.md).)` with:
  ```markdown
  The SDK's `packages.cmake` cannot build a script half (`retroplug.script` runs `build-device-pack.mjs`, which the SDK
  does not carry); a TS-only pack is declared from the root, since a package with no `native/` has no CMakeLists to call
  `retroplug_pack()` from; a pack's own tests are not typechecked (the `pack:<id>/*` modules have no declarations); the
  halves tool ships as three files, not one bundled `.mjs`; and the embedded SDK's hash follows the cli set's split, so
  a dispatcher-only change rewrites a consumer's `.d.ts` stamp. ([3a's plan](../docs/downloadable-packs-part3a-plan.md),
  [3c's](../docs/downloadable-packs-part3c-plan.md), [M5c's](../docs/downloadable-packs-m5c-plan.md), [the CLI
  plan](../docs/downloadable-packs-cli-plan.md).)
  ```

- [ ] **Rewrite the unmerged branches' entry** (spec/07 lines 486-489; the heading stays)
  Replace the passage beginning `The branches that edit Mesen (\`feature/snes\`, \`feature/wonderswan\`` and ending
  `[M5a's](../docs/downloadable-packs-m5a-plan.md).)` with:
  ```markdown
  The branches that edit Mesen (`feature/snes`, `feature/wonderswan`, `feature/mesen-sms`, `feature/web`) were cut
  while Mesen was the `packages/mesen` submodule. At each one's merge its Mesen commits go to the RetroPlug-mesen repo,
  ported into that repo's layout by hand (the history filter left with the submodule), and its RetroPlug half takes no
  tie to Mesen back: no submodule, and no build, test or CI step that names it. Their cores take M5a's conversion (no
  heap ownership across the boundary, results through a sink). ([2b's plan](../docs/downloadable-packs-part2b-plan.md),
  [M5a's](../docs/downloadable-packs-m5a-plan.md).)
  ```

- [ ] **Rewrite the Node addon entry's proof** (spec/07 lines 499-509)
  Replace the passage beginning `The Node addon (\`packages/native/node\`) and the Node SDK` and ending
  `[M5d's` / `design](../docs/downloadable-packs-m5d-design.md) section 5.)` with:
  ```markdown
  The Node addon (`packages/native/node`) and the Node SDK (`build/cli-sdk`) load no pack, so the addon's sessions see
  none. A native load is the launch's (`ensureLaunchPacks` on the addon's own process, before its first Engine); the TS
  halves need a `module.register` hook that resolves a pack's halves, whose `pack:<id>/<half>` imports and shared
  modules (`react`, `zod`, the contract modules) it points at the shell's own copies, as the txiki hosts' loader does.
  The proof is a PCM parity case: the addon with the console fixture's packs (`consolefix` and its cart pack) renders
  what QuickJS renders with them, bit for bit, as it does built in (the parity case runs two mGBs today, its NES leg
  having gone with the NES in the packs). `feature/web` calls `ensureAppLaunchPacks` where it calls the launch load at
  its merge, which stays where it is. ([The loading design](../docs/downloadable-packs-loading-design.md) section 5's
  "Each host", [M5d's design](../docs/downloadable-packs-m5d-design.md) section 5.)
  ```

- [ ] **Rewrite P3** (spec/07 lines 570-574)
  Replace the passage beginning `Each system holds one more full copy of its ROM:` and ending
  `[C4](../docs/modular-graph-phase-c4-design.md) section 12.)` with:
  ```markdown
  Each system holds one more full copy of its ROM: the `rom` resource a node pins for the system's life is on top of the
  vector the build hands the core and any copy the core keeps of its own, so a large ROM costs its size again per
  system, per plugin instance. Phase C's P3, cores borrowing their node's pinned ROM bytes, would remove it. It needs a
  regenerated SameBoy patch, and a pack's core can borrow only what the build seam hands it, so the seam's change is an
  SDK change under `RP_API_LEVEL`. ([C3 design](../docs/modular-graph-phase-c3-design.md) section 11,
  [C4](../docs/modular-graph-phase-c4-design.md) section 12.)
  ```

- [ ] **Rewrite P7** (spec/07 lines 586-592)
  Replace the passage beginning `C5 built three capabilities (\`rp.system.memory/1\`, \`.sram/1\`, \`.rom/1\`).` and
  ending `[C5](../docs/modular-graph-phase-c5-design.md) section` / `11.)` with:
  ```markdown
  C5 built three capabilities (`rp.system.memory/1`, `.sram/1`, `.rom/1`). P7's remainder is the rest of the `SystemBase`
  capability split: video, buttons and debug are still `SystemBase` virtuals (`framebuffer()`, `pressButton`,
  `getCpuRegisters` / `readCpuByte` / `debugTarget`), `state/1` is still the system-id RPC (`readState(id)`), the tap
  is still `ChannelTap` rather than `rp.system.tap/1`, and there is one node file per package, not one node file per
  console. ([Main design](../docs/modular-graph-design.md) section 6.4, [C4](../docs/modular-graph-phase-c4-design.md)
  section 12, [C5](../docs/modular-graph-phase-c5-design.md) section 11.)
  ```

- [ ] **Rewrite Allocations left on the block thread** (spec/07 lines 610-626)
  Replace the passage beginning `A warmed block allocates nothing; these are the exceptions:` and ending
  `section 12, [C5](../docs/modular-graph-phase-c5-design.md) section 11.)` with:
  ```markdown
  A warmed block allocates nothing; these are the exceptions:
  - A Game Boy's `serialOutLog_` is cleared each block but grows to the largest block's capture while MI.OUT capture is
    armed (off the steady-state path the `[alloc]` cases hold).
  - `rp.host.midi-out` appends a `std::vector` per message to the engine's host output (`Engine::midiOut_`, the
    `rp.engine.host-io/3` service): an allocation for every message out; a flat arena, as the staging has, would remove
    the vector per message.
  - A retained generation of a script pack is freed only at a reclaim (see the closed-editor entry below).

  ([B3a design](../docs/modular-graph-phase-b3a-design.md) section 10, [C4](../docs/modular-graph-phase-c4-design.md)
  section 12, [C5](../docs/modular-graph-phase-c5-design.md) section 11.)
  ```

- [ ] **Rewrite the kernel test names bullet** (spec/07 lines 675-678)
  Replace the bullet beginning `- Some test-native case names still say "the kernel" (in \`dsp-lsdj-midisync\`,` and
  ending `test identity it did not have to change.` with:
  ```markdown
  - A test-native case name still says "the kernel" (in `dsp-lsdj-midisync`) where it means the protocol nodes; B3b
    kept every test identity it did not have to change.
  ```

- [ ] **Rewrite Threaded engine cases are smoke runs** (spec/07 lines 697-705)
  Replace the passage beginning `The engine-level threaded cases are smoke runs, not race detectors.` and ending
  `([D2 design](../docs/modular-graph-phase-d2-design.md) section` / `11.)` with:
  ```markdown
  The engine-level threaded cases are smoke runs, not race detectors. Against a snapshot registry whose claim freed a
  buffer the publish wrote, `EngineGraph.test.cpp`'s large claim beside a publishing Game Boy (a GBA then, the console
  fixture now, whose state ceiling is the larger) reported nothing in three runs under each sanitizer, though ad hoc
  runs at 256-frame blocks caught it and the registry-level case fails on it. The C3 case (a system joining and leaving
  beside an audio thread) was never run against it, and alternates one Game Boy with an empty plan, so no claim grows
  beside a publishing plan. Why the large-claim case stays silent is unproven: ThreadSanitizer sees an ordering between
  the `setGraph` path and the block thread (a probe written each block stopped racing at `GraphHost::reclaim`), but the
  pairing release was not found, so "an Engine hides the race" is a reading, not a finding, and until it is understood
  these are weak race detectors. ([D2 design](../docs/modular-graph-phase-d2-design.md) section 11.)
  ```

- [ ] **Rewrite CI sees 6 of 10 render cases** (spec/07 lines 832-835)
  Replace the passage beginning `CI sees 6 of 10 render-baseline cases (five trackfix ones` and ending
  `design](../docs/modular-graph-phase-d3-design.md) section 10.)` with:
  ```markdown
  CI sees 6 of 10 render-baseline cases (five trackfix ones and mGB as a Super Game Boy); the LSDj cases need
  fixtures, and nothing of a split render or a Game Boy's stems runs there. MIDI-driven renders (an mGB render fed a
  MIDI file) would close it and are not built. ([D3 design](../docs/modular-graph-phase-d3-design.md) section 10.)
  ```

- [ ] **Rewrite the render residuals' core-print bullet** (spec/07 lines 867-868)
  Replace the bullet beginning `- Cores print straight to the process: Mesen's load log goes to fd 1` and ending
  `so in the CLI the two can interleave differently.` with:
  ```markdown
  - Cores print straight to the process: a core's own log (a NES pack's load log, for one) goes to fd 1 while the
    job's console lines arrive through the drain, so in the CLI the two can interleave differently.
  ```

#### spec/08 to spec/14

**spec/08-profiling.md**

- [ ] **dsp-bench alone measures the zero** (spec/08-profiling.md line 51, section "## 3. What the per-block path allocates today")
  Replace the passage beginning `` `dsp-bench` and `nes-bench` measure 0 allocations`` and ending `a block (section 9).` with:
  ```markdown
  `dsp-bench` measures 0 allocations a block (section 9).
  ```

- [ ] **The cores paragraph speaks of a pack's core** (spec/08-profiling.md lines 61-73, section "## 3. What the per-block path allocates today")
  Replace the passage beginning `**The cores.** Since C4 a system core allocates nothing` and ending `lists the rest as open work.` with:
  ```markdown
  **The cores.** Since C4 a system core allocates nothing in a warmed block either: SameBoy's two scratch sets are sized
  at activation from the build request's `maxBlockFrames`, and a pack's core is held to the same in its own repo (the
  Mesen repo's cases hold its audio ring, per-block scratches, tap rings and frame and controller-state buffers). That
  holds with a block's host input staged into it too, since the input-queue stage: every queue a press, a MIDI run, a
  serial byte or a raw message lands in is bounded and sized when the core is built. The C++ suite holds that promise
  directly for SameBoy and the console fixture (`retroplug-engine-graph-test`'s `[alloc]` cases,
  [06-build-test.md](06-build-test.md)); the profile benches measure the JS side, so their 0 is the script host's, not
  the core's. What still allocates inside a long run is a Game Boy's model restart and its serial-out capture log,
  beside what a pack's core does in its own (Mesen's: its 0.5 s savestate capture, through its streaming serializer, a
  NES's region reset and the emulated N8 cart's SD-command path, its repo's to hold); the model restart is accepted
  ([02-native-host.md](02-native-host.md)), and
  [07-remaining-work.md](07-remaining-work.md#allocations-left-on-the-block-thread) lists the rest as open work.
  ```
  Note: 07's "Allocations left on the block thread" entry lists the Mesen items. If the spec/07 step moves them to the Mesen repo, this sentence still holds.

- [ ] **dsp-bench's proof window loses its NES twin** (spec/08-profiling.md lines 301-309, section "## 8", the seeded-MIDI benchmark bullet)
  Replace the passage beginning `` `allocCalls`, not in `maxBlockAllocCalls`); what lands inside the block`` and ending `and does the same. After the mGB window, the mGB systems gone,` with:
  ```markdown
    `allocCalls`, not in `maxBlockAllocCalls`); what lands inside the block is `fillMessages` making each fresh port's
    reused `Message[]` and its pool the first time the node calls `messages()` (the new `rp.mgb.midi`, and
    `rp.midi.route`, whose reshape freed its port arrays when its outputs grew). That count
    must be above 0; pre-making those arrays at create time would move the allocation out of the block, and the
    assertion would need another trigger. (The runtime's peak heap cannot be the proof: it is never reset, and the
    bundle's load puts ~300 KB in it before the window opens.) Skips (a counted `skip`) under a non-profile host so
    the normal sweep stays fast and green. After the mGB window, the mGB systems gone,
  ```

- [ ] **nes-bench's figures become history** (spec/08-profiling.md lines 358-373, section "## 9. Verification (done)")
  Replace the passage beginning `- **On the script host.** With the kernel running` and ending `The script nodes are under 0.2% of a block's work; the cores are the rest.` with:
  ```markdown
  - **On the script host.** With the kernel running as the `rp.dsp.kernel` script node (B3a), the same run
    (Profile A, 1 mGB core, 2000 blocks, a `build-prof` host) measured **33.81 allocs/block**, ~2.1 KB/block,
    `maxBlockAllocs` 62; nes-bench, its twin on the Mesen core (retired since, when the Mesen pack left the tree),
    20.14, ~1.3 KB and 44.
  - **On the protocol nodes (B3b).** The same runs measured **0 allocs/block** and 0 bytes, `maxBlockAllocs` 0,
    in both: dsp-bench with a peak heap of 307096 bytes at 16.6× real time, nes-bench 305064 bytes at 10.8×
    (2243 us a block, nearly all of it the Mesen core). The bundle's load leaves no cycles in the audio runtime
    (B3a's, which carried zod and the kernel's role registry, left about 144 KiB for the first quiescent reclaim
    to collect), so the end-of-window `runGc` reads what the window itself left in cycles: 0 bytes, in dsp-bench
    and nes-bench alike. `allocsPerBlock` is the stable metric: the byte counts are bytes requested, which move
    with the heap's layout. A trace (`tools/run-profile.sh trace`, 64 blocks of dsp-bench) has `rp.midi.route`
    at 1.37 us a block and `rp.mgb.midi` at 0.83 (each the whole `process` span of its node, so the `js-call` and
    `marshal` spans nest inside those figures); the means over every `js-call` and `marshal` span in the trace, the
    two nodes' together, are about 0.95 and 0.11 us, against 1428 us of `apu-render` and 2.0 of `state-publish`;
    nes-bench's had `rp.midi.route` at 1.09 us and `rp.n8.midi-to-fifo` at 0.53, against 2151 of `apu-render` and
    3.7 of `state-publish` (that node's cost is `ScriptBench`'s to hold now, below). The script nodes are under 0.2%
    of a block's work; the cores are the rest.
  ```

**spec/09-cli-debugging.md**

- [ ] **The status speaks of a pack's debugger** (spec/09-cli-debugging.md lines 3-21, section "# 09")
  Replace the passage beginning `**Status: built.** The **CLI session runner** (a standalone` and ending `[07-remaining-work.md](07-remaining-work.md#mesen-mlb-labels-in-the-cli-debugger).` with:
  ```markdown
  **Status: built.** The **CLI session runner** (a standalone txiki binary that runs a JavaScript
  session), **event scripting** (the `Timeline`), **WAV/screenshot** output, the compiled-in `render`
  subcommand, AND the **full stimulus → observe → assert → report** loop are all shipped. A console pack's
  debugger (a NES pack's: Mesen, in its own repo, is one) is surfaced through a dedicated **`debug` RPC facet**
  ([DebugRpcService](../packages/native/src/host/rpc/DebugRpcService.cpp)): decoded APU/PPU state,
  CPU-bus peek + poke (`readCpu`/`writeCpu`), region reads, CPU registers + step + PC-run, breakpoints
  (`setBreakpoints`/`runUntilBreak`, with a real `$40F1` FIFO read-watchpoint that fires), execution
  trace + step-into/over/out, a draining, frame-stamped register-event log (`drainEvents`), the
  core→host raw byte stream (`drainCoreBytes`: the NES cartridge's `CMD_USB_WR` back-channel; see
  below), profiler +
  disassembler + call stack, and cc65 `.dbg` labels with a name lookup (`loadLabels` + `symbolAddress`,
  C names and statics included), resolving the live system via `Engine::findSystem` (the
  control-thread / direct-render regime). `Timeline.at(ms, fn)` is the observe/assert hook, and a
  TAP-emitting `cli/sessions/rom-test.ts` is the agent-facing example. The live NES cases are a NES pack's: the
  Mesen repo's CLI tests run them on a real BlipToaster ROM (section 4).

  **Mesen's native `.mlb` label files** still need a new parser (Mesen's C# one isn't vendored; cc65 `.dbg` labels
  ship). The parser belongs to the Mesen pack, whose debug target reads its own label files, so the item is the Mesen
  repo's work. (The facet's own open items are section 6's.)
  ```
  Note: this assumes the spec/07 step moves "Mesen .mlb labels in the CLI debugger" to the Mesen repo. If it stays in spec/07, restore the link.

- [ ] **The goal boots a NES pack's core** (spec/09-cli-debugging.md lines 28-35, section "## 1. The goal")
  Replace the passage beginning `The CLI's most valuable role is as a **scriptable test harness` and ending `iterates on the ROM and re-runs.` with:
  ```markdown
  The CLI's most valuable role is as a **scriptable test harness for developing a ROM against a real
  emulator core**. The motivating case is a hand-written NES ROM (e.g. `bliptoaster.nes`, an Everdrive-style
  MIDI→APU synth) developed **outside this repo**: an agent authors a TypeScript session that boots the
  ROM on a real NES core (a NES pack's, as Mesen's is), drives it (MIDI notes, button presses, transport),
  **observes** the resulting machine state, **asserts** expectations, and gets a machine-readable **pass/fail**,
  then iterates on the ROM and re-runs.
  ```

- [ ] **Mesen's examples are its repo's** (spec/09-cli-debugging.md lines 115-122, section "## 2. What the CLI is today")
  Replace the passage beginning `Example sessions are their cart's: `mgb-smoke.ts`, `analyze-mgb.ts`` and ending `a dev convenience that needs the build tree.` with:
  ```markdown
  Example sessions are their cart's: `mgb-smoke.ts`, `analyze-mgb.ts` and `export-mgb-channels.ts` in
  [mgb/examples](../packages/mgb/examples), `analyze-lsdj-sync.ts` in [lsdj/examples](../packages/lsdj/examples),
  and the cart-free `render-rom.ts`, `render-song.ts` and `rom-test.ts` (the TAP-emitting debug/observe example) in
  [cli/sessions](../packages/retroplug/cli/sessions). Each package lists them in its manifest's `retroplug.examples`,
  and the `retroplug-example-session` CMake target bundles every one through
  [tools/build-session.js](../tools/build-session.js) to `build/cli/<name>.js`, with the `retroplug-cli` SDK left
  external (the binary serves it from its loaded-module table). They are **loose `.js`** run by path
  (`retroplug-cli build/cli/<name>.js …`): a dev convenience that needs the build tree. A pack carries its own in its
  repo: Mesen's `export-nes-channels.ts` and `export-nes-mono.ts` are in
  [its examples](https://github.com/tommitytom/RetroPlug-mesen/tree/main/examples).
  ```

- [ ] **Section 4 becomes the pack's debug target** (spec/09-cli-debugging.md lines 260-288, section "## 4. Mesen's debugger is compiled in")
  Replace the passage beginning `## 4. Mesen's debugger is compiled in` and ending `on the MIDI FIFO at `$40F1`** that fires.` with:
  ```markdown
  ## 4. The debugger is the pack's

  The facet carries no debugger of its own: it forwards to the one a console pack's system hands over, so a host has it
  when that pack is loaded ([02](02-native-host.md#packs-a-packages-native-half-loaded-at-run-time)). How a pack builds
  its debugger is its repo's to document: Mesen's NES compiles in upstream Mesen's own
  ([RetroPlug-mesen](https://github.com/tommitytom/RetroPlug-mesen)).

  - **The contract.** A system answers `SystemBase::debugTarget()` with an `rp::IDebugTarget`
    ([DebugTarget.hpp](../packages/system/native/src/system/DebugTarget.hpp): breakpoints, steps, trace, profiler,
    labels, disassembly, call stack, the event log, and the NES APU, expansion-audio and PPU structs), or with null for
    a core that has none; the CPU peek and poke, the registers, `runUntilPc`, `drainCoreBytes`, `coreTransportStats`
    and `coreCounters` are `SystemBase` virtuals beside it. Both are contract headers under `RP_API_LEVEL`, so a NES
    pack builds its target against the SDK, and a breaking edit to the NES structs bumps the level.
  - **The surfacing is the `debug` facet.**
    [DebugRpcService](../packages/native/src/host/rpc/DebugRpcService.cpp) resolves the live system via
    `Engine::findSystem(id)` and forwards to `SystemBase::…` / `debugTarget()->…`. The facet was ported from the
    earlier (now-removed) harness surface rather than hand-rolled, so it is a strict wrapper over the pack's
    `IDebugTarget`.
  - **Where it is proven.** In RetroPlug, on the console fixture's debug target, a pretend CPU
    ([ConsoleFixtureDebug.cpp](../packages/native/test/packs/console-fixture/ConsoleFixtureDebug.cpp)):
    `ConsoleFixture.test.cpp` holds every service it answers, its breakpoints, steps, events and trace ring, and
    `test-native/core-counters.test.ts` reads its counters through the facet; the CLI's NES decoders
    ([cli/reg-decode.ts](../packages/retroplug/cli/reg-decode.ts)) are held by synthetic cases
    (`test-native/dsp-reg-decode.test.ts`). The live NES cases are a NES pack's: Mesen's `test/cli/cli-*.test.ts` run
    them on a real BlipToaster ROM, including a **read-watchpoint on the MIDI FIFO at `$40F1`** that fires.
  ```

- [ ] **The inventory's middle column becomes the contract** (spec/09-cli-debugging.md lines 292-314, section "## 5. Capability inventory")
  Replace the passage beginning `The whole inventory is **built**` and ending (the table's last row) `throws with the frame position of the first violation. |` with:
  ```markdown
  The whole inventory is **built**: each is a method on the `debug` facet (`DebugRpcService`),
  resolving the live system via `Engine::findSystem` and forwarding to `SystemBase::…` / `debugTarget()->…`,
  proven live on a real BlipToaster ROM by a NES pack's tests (Mesen's `test/cli/cli-*.test.ts`). The **Contract**
  column is what the pack's system answers through; where a cell names Mesen, it describes Mesen's NES, one NES pack.

  | Status | Capability | Contract | RPC(s) + session use |
  |---|---|---|---|
  | **Built** | **Decoded per-channel APU state** (pulse1/2, triangle, noise, dmc): period, frequency Hz, duty, length, and the envelope three ways (`envelopeVolume` = the register nibble, `envelopeLevel` = the live decay counter, `envelopeOutput` = what the mixer uses) | `IDebugTarget::getApuState()` → `rp::ApuState` | `getApuState(id): ApuState` → `.at(t, s => expect(s.backend.getApuState(id).pulse1.envelopeOutput).toBeGreaterThan(0))`. **The centerpiece**: the only way to observe MIDI→sound. The expansion twin `getExpansionAudioState` (`expansionAudioStateInto`) covers VRC6/VRC7/S5B/N163/MMC5 from the PROGRAMMED registers. |
  | **Built** | **CPU-bus peek + region reads** (incl. the `$40F1` Everdrive MIDI FIFO) | `SystemBase::readCpuByte`; `getMemory(MemoryType)` | `readCpu(id, addr): number\|null` (mapped I/O / FIFO); `readMemory(id, region): Uint8Array` (`MemoryRegion.Ram/OAM/…`). |
  | **Built** | CPU registers + step + PC-run + register-write | `SystemBase::getCpuRegisters` / `stepInstruction` / `setCpuRegister` / `runUntilPc` | `getCpuRegisters(id): CpuRegister[]`, `stepInstruction(id)`, `setCpuRegister(id, name, value)`, `runUntilPc(id, target, maxCycles)`. |
  | **Built** | **Breakpoints + `runUntilBreak`**: exec/read/write watchpoints with expression conditions (`[$40F0]!=0`, `Y==0`, scanline/cycle gates) | `IDebugTarget::setBreakpoints` (`BreakpointSpec`) / `runUntilBreak`; a `condition` is the target's own expression syntax | `setBreakpoints(id, Breakpoint[]): bool` + `runUntilBreak(id, maxCycles): BreakInfo`. The `$40F1` read-watch fires. Mesen's NES expression tokens are `value` / `address` / `iswrite` / `oppc` plus `frame` / `cycle` / `scanline` / `sprite0hit` / `spriteoverflow`: the last group is what makes a PPU-timing condition expressible. Prefer `drainBreakHits` (below) unless you actually want to stop. |
  | **Built** | Execution trace + step trio | `IDebugTarget::setTraceEnabled` / `readTraceInto`, `step` / `stepOver` / `stepOut` | `setTrace(id, on)`, `readTrace(id, count): TraceLine[]` (`{pc, text}`), `stepInto/stepOver/stepOut(id): BreakInfo`. |
  | **Built** | **cc65 symbol labels + name lookup** | `IDebugTarget::loadLabels(path)` / `symbolAddress(name)`; Mesen's reads a cc65 `.dbg`, resolving the `csym` C-name records (statics included) through their `sym`/`exp` chain | `loadLabels(id, path): bool` (name-resolves disasm/profile/callstack) + `symbolAddress(id, name): number\|null` (`g_frame`, a static `s_mode1`, or an assembler label; pair with `readCpu` to read a ROM variable by name). Mesen's native **`.mlb`** files need a new parser in its repo. |
  | **Built** | Profiler + disassembler + call stack | `IDebugTarget::beginProfile` / `readProfileInto`, `disassembleInto`, `callStackInto` | `beginProfile/readProfile(id)`, `disassemble(id, addr, count)`, `getCallStack(id)`. |
  | **Built** | **Register-event log**: every `$2000-$401F` + mapper register access, NMI/IRQ, DMA read, with PC/scanline/cycle and a `frame` stamp | `IDebugTarget::drainEventsInto(Sink<DebugEvent>)`; Mesen's stamps each event with its event manager's own frame counter, incremented where the log rotates, so the stamp never flips mid-vblank | `drainEvents(id)` returns only what is NEW since the last call, oldest first, so a dense poll's concatenation is the distinct set (no dedupe key needed; `frame:scanline:cycle` is a stable identity). Mesen's NES retains the frame in progress + the previous one, so poll at least once per ~16 ms; a slower poll loses frames, never repeats. |
  | **Built** | PPU state (scanline/cycle/scroll) | `IDebugTarget::ppuStateInto(Sink<PpuState>)` | `getPpuState(id)`. Marginal for an audio ROM (the framebuffer is already published for screenshots); the tilemap/sprite/palette **viewers** are not wrapped. |
  | **Built** | Memory **write**/poke (arrange state before assertions) | `SystemBase::writeCpuByte` | `writeCpu(id, addr, val)`. On Mesen's NES the poke has side effects **disabled**, so it reaches PRG/CHR RAM but not mapped I/O: a `writeCpu` to `$40F0` does NOT enter the Everdrive FIFO. |
  | **Built** | **Core→host raw bytes**: the direction `stageMidiIn` doesn't cover. On the NES the ROM frames a `CMD_USB_WR` to `$40F0` and the cartridge hands the payload to the host (on hardware the N8's MCU forwards it out of the USB port; `retroplug-n8-hwtest fiford` reads the same stream). Lets a ROM being streamed to acknowledge what it consumed, so the host paces to it instead of guessing. | `SystemBase::drainCoreBytesInto(ByteSink)`; on a NES pack, its emulated cartridge FIFO (Mesen's `NesEverdriveFifo`, which parses `$40F0` writes as Edio commands exactly as the device's MCU does) | `drainCoreBytes(id): Uint8Array`, a `SystemBase` virtual (`drainCoreBytes`, the inverse of a system node's `bytes` input), so no debug target is created. Take-not-peek; empty for a core with no such transport. On Mesen's NES the same FIFO serves the emulated **SD card**, whose root is its role's `sdRoot`, and the `CMD_F_FRD_MEM` **DMA** that reads a file off it straight into CHR-RAM or PRG (observable with `readMemory(id, MemoryRegion.Vram)` or `MemoryRegion.Rom`; the `$40FF` wait it makes the ROM do is modelled from the hardware transfer rate). |
  | **Built** | **Transport depth + loss**: what that FIFO is holding and what it has DROPPED. Mesen's emulated queue is unbounded and instant by default, so a ROM can never be starved and never loses a byte; `setRoleConfig(id, "mesen", { fifo: "hardware" })` rebuilds the system under a new id with the cartridge's 2048-byte depth and ~150 KB/s wire. Both absences hide a bug class: a ROM that cannot lose a byte never has its recovery path exercised, and one handed a chunk atomically is never starved mid-structure. | `SystemBase::coreTransportStats()` → `CoreTransportStats` (Mesen's NES fills it from its FIFO's two stages, the wire then fifo_a) | `getCoreTransportStats(id): { rxDepth, rxCapacity, droppedBytes, wirePending, txDepth }`. `droppedBytes` is cumulative (a read does not clear it), so sample and subtract; plotting `rxDepth` over a run is how a starvation bug shows itself. The bus a DMA holds is counted in `getCoreCounters(id)` (`n8.dmcFetchesDuringDma`, `n8.cartReadsDuringDma`), not here. |
  | **Built** | **A core's own counters by name**: a number only one core has (the NES's reads of cartridge space while a DMA holds the bus) with no new RPC and no new `CoreTransportStats` field. A core reports `{ name, value }` pairs, dotted names, static strings. | `SystemBase::coreCountersInto(Sink<CoreCounter>)`, which Mesen's NES overrides | `getCoreCounters(id): Record<string, number>` (the RPC answers `{ name, value }[]` and `realBackend` folds it), empty for a core that counts nothing. Mesen's NES: `n8.dmcFetchesDuringDma` (a DMC sample fetch from cartridge space inside a transfer's window, answered `$00`) and `n8.cartReadsDuringDma` (an ordinary CPU read there); both cumulative for the run. RetroPlug's own case reads the console fixture's (`test-native/core-counters.test.ts`). |
  | **Built** | **Passive breakpoint capture**: the firings a target recorded during an ORDINARY render, not under `runUntilBreak`, which makes a breakpoint condition a **continuous invariant** instead of something only a single-stepping run can see. Mesen's NES records a break and resumes rather than blocking, and steps one instruction at a time, so its render loop notes each hit. | `IDebugTarget::drainBreakHitsInto(Sink<BreakHit>)` (none by default) | `drainBreakHits(id): { hits, overflow }`, each hit carries `pc`, `address`, `value`, `scanline`, `cycle`, `cpuCycle`. Wrapped by `renderTimeline(s, tl, { invariants: [{ system, symbol, max }] })`, which resolves the symbol, installs the watchpoint, and throws with the frame position of the first violation. |
  ```
  Note: I dropped the "(spec/04)" pointers on `sdRoot` and `fifo` because spec/04 line 162's `mesen` role row will probably be cut by the spec/04 step. If spec/04 keeps it, the pointers can come back.

- [ ] **The proof bullet names the fixture and the pack's repo** (spec/09-cli-debugging.md lines 331-332, section "## 6. Integration", the **Built.** list)
  Replace the passage beginning `- **Proof**` and ending `plus the agent-facing `cli/sessions/rom-test.ts`.` with:
  ```markdown
  - **Proof**: the console fixture's debug target in RetroPlug (section 4), one live case per capability in a NES
    pack's repo (Mesen's `test/cli/cli-*.test.ts`: breakpoint PCs, the `$40F1` watch), plus the agent-facing
    `cli/sessions/rom-test.ts`.
  ```

- [ ] **The first remaining item drops the .mlb parser** (spec/09-cli-debugging.md lines 336-337, section "## 6. Integration", **Remaining.**)
  Replace the passage beginning `1. **Mesen native `.mlb` labels** need a new parser` and ending `Both are CLI-only niceties.` with:
  ```markdown
  1. **The PPU tilemap/sprite/palette viewers** are unwrapped (the contract has none), a CLI-only nicety. Mesen's
     native `.mlb` labels are its repo's: the parser belongs to its debug target (cc65 `.dbg` ships).
  ```

- [ ] **Drop the patched-core caveat** (spec/09-cli-debugging.md lines 370-373, section "## 7. Caveats & gotchas")
  Delete the passage beginning `- **Patched core, in the Mesen submodule.**` and ending `A Mesen bump **must re-apply** them or breakpoints/stepping break.`

- [ ] **The threading caveat is the shell's** (spec/09-cli-debugging.md lines 374-376, section "## 7. Caveats & gotchas")
  Replace the passage beginning `- **Single-threaded / emulation-thread-only.**` and ending `but is **unsafe from the audio thread**.` with:
  ```markdown
  - **Single-threaded / control-thread-only.** A debug op runs on the calling thread against a core the audio thread is
    not running (Mesen's NES claims its emulation thread for the op). This fits the CLI's single-threaded direct-render
    model but is **unsafe from the audio thread**.
  ```

- [ ] **The NES-scope caveat speaks of packs; Mesen's teardown and InitDebugger caveats go** (spec/09-cli-debugging.md lines 382-390, section "## 7. Caveats & gotchas")
  Replace the passage beginning `- **NES-only.** Only `MesenNesSystem` has a `debugTarget()`` and ending `keep that laziness.` with:
  ```markdown
  - **NES-shaped.** The structs and the CLI's decoders are the NES's: a NES pack's target answers them (Mesen's NES;
    its GBA has no target), the console fixture's answers with stand-ins (`getApuState()` returns an empty state), and
    SameBoy returns nullptr, so on a Game Boy the reads degrade gracefully (`getApuState` → an empty `ApuState`, the
    CPU/breakpoint reads → empty/false), never throwing. The harness is NES-scoped today.
  ```

- [ ] **Still-unwrapped caveat on the contract; the ROM-bug caveat goes with resources/roms** (spec/09-cli-debugging.md lines 397-403, section "## 7. Caveats & gotchas")
  Replace the passage beginning `- **Still unwrapped.** The PPU tilemap/sprite/palette **viewers**` and ending `chase it as an integration defect.` with:
  ```markdown
  - **Still unwrapped.** The contract has no PPU tilemap/sprite/palette **viewer** (`getPpuState`'s scalar state is
    wrapped) and no standalone expression evaluation (breakpoint conditions are the target's to evaluate). cc65 `.dbg`
    labels are shipped; Mesen's native `.mlb` label files need a **new parser** in its repo.
  ```

**spec/10-multichannel-audio-out.md**

- [ ] **The status splits the shell's work from the pack's** (spec/10-multichannel-audio-out.md lines 3-6, section "# 10")
  Replace the passage beginning `**Status: built (§10 steps 1–7)` and ending `(07-remaining-work.md#nes-per-mapper-expansion-sub-channels)).**` with:
  ```markdown
  **Status: built (§10, items 1-7): the host seam, the SameBoy GB tap, the CLI GB export, the plugin GB
  option and NES-in-plugin (mono-lane packing) are RetroPlug's; the NES stereo-mod pins and the NES 5-individual-mono
  core stems are a NES pack's, built in Mesen's. The one open piece is the per-mapper expansion sub-channels (§3b),
  the Mesen repo's work.**
  ```
  Note: this assumes the spec/07 step moves "NES per-mapper expansion sub-channels" to the Mesen repo.

- [ ] **The thesis bullets lose the MesenNode link** (spec/10-multichannel-audio-out.md lines 27-35, section "## 0. Thesis and feasibility")
  Replace the passage beginning `- Each system node exposes its streams as output ports` and ending `(r8brain is LSDj-kit-only, a separate path.)` with:
  ```markdown
  - Each system node exposes its streams as output ports beside its `mix`: a Game Boy's `ch1`-`ch4`
    (stereo), a NES's `pins.*` and `channels.*` taps (mono, on a NES pack's node: Mesen's `rp.mesen.nes`).
  - Sample rates: **SameBoy renders at the host rate** (`GB_set_sample_rate`), so its per-channel streams
    need no resampling. **Mesen's NES does NOT**: its mixer renders at a fixed **96 kHz** and resamples to the host,
    so its per-channel streams **must resample too**, each through its own resampler mirroring the mix's path so the
    pins stay sample-aligned with each other and re-sum. (r8brain is LSDj-kit-only, a separate path.)
  ```

- [ ] **Feasibility table: the NES row is the pack's** (spec/10-multichannel-audio-out.md lines 37 and 42, section "## 0. Thesis and feasibility")
  Replace the line `Per-console feasibility (both facts verified against the vendored source):` with:
  ```markdown
  Per-console feasibility (both facts verified against each core's source):
  ```
  Replace the table row whose first cell is `**NES** (Mesen)` with:
  ```markdown
  | **NES** (a NES pack: Mesen's) | 5+ mono stems, **or** the hardware stereo-mod pins (pulse \| TND) + expansion | **The pack's own edit**: Mesen has no public per-channel audio getter, so its repo carries a small mixer edit. |
  ```

- [ ] **The NES mixer fact links into the Mesen repo** (spec/10-multichannel-audio-out.md lines 50-55, section "## 0. Thesis and feasibility")
  Replace the passage beginning `- **Mesen `NesSoundMixer::GetOutputVolume`**` and ending `individual channels **cannot** be linearly summed back.` with:
  ```markdown
  - **The NES mix** (Mesen's `NesSoundMixer::GetOutputVolume`, in
    [its repo](https://github.com/tommitytom/RetroPlug-mesen/blob/main/deps/mesen/Core/NES/NesSoundMixer.cpp)) computes
    `squareVolume = f(Square1 + Square2)` and `tndVolume = g(DMC + 2.75·Triangle + 1.85·Noise)` as two
    **non-linear-DAC** terms, then adds the six expansion terms linearly and casts to `int16`. Those two terms are exactly
    the two 2A03 output pins the hardware "stereo mod" taps; the non-linear DACs over *group* sums are why the five
    individual channels **cannot** be linearly summed back.
  ```

- [ ] **Section 3's head: the shell wires what a NES pack declares** (spec/10-multichannel-audio-out.md lines 159-174, section "## 3. NES design (Mesen)")
  Replace the passage beginning `## 3. NES design (Mesen)` and ending `with no change to `DISTRHO_PLUGIN_NUM_OUTPUTS`. See §4.` with:
  ```markdown
  ## 3. NES design (a NES pack's tap), secondary and CLI-first

  The shell wires the streams a NES pack's system declares (below) and asks nothing else of it; how the pack taps them
  is its own. Mesen, the NES pack in [its own repo](https://github.com/tommitytom/RetroPlug-mesen), had no public
  per-channel audio getter, so it carries a small mixer edit (one of its `RetroPlug:`-marked edits): per-**stream**
  band-limited buffers beside the mix, all at the mix's rate so they stay phase/rate-aligned with it, behind a flag,
  with the default mixed output untouched.

  NES was **CLI-only in v1**: five mono streams cannot map onto four *stereo* pairs without more than 8
  compile-time ports. **Now shipped in the plugin too** via the mono-lane packing that was the deferred
  follow-on: a mono stream takes ONE lane rather than a pair, so the 5 core channels fit lanes 0..4 and
  the 3 pins fit lanes 0..2, with no change to `DISTRHO_PLUGIN_NUM_OUTPUTS`. See §4.
  ```

- [ ] **3a without Mesen's source links** (spec/10-multichannel-audio-out.md lines 176-195, section "### 3a. Stereo-mod mode")
  Replace the passage beginning `### 3a. Stereo-mod mode (the flagship faithful NES output)` and ending `or **3** (+ lumped expansion).` with:
  ```markdown
  ### 3a. Stereo-mod mode (the flagship faithful NES output)

  Model the real hardware mod: the 2A03 emits on two pins with separate non-linear DACs: pin1 = the two
  pulse channels jointly, pin2 = TND (Triangle+Noise+DMC) jointly. These are exactly the two non-linear-DAC terms the
  mono mix sums (§0), so a pack emits them as two mono streams and `pulse + TND` reproduces the mix. They are emitted
  at the same scale/rounding as the mix path, without the cosmetic stereo/panning post-effects. An optional 0..1
  "separation" blend param mirrors the mod's stereo pot (open decision, §8).

  - **Bit-exactness:** exact for a plain (non-expansion) ROM (`squareVolume` + `tndVolume` are `uint16` in Mesen's
    mixer); with expansion present, an independently-truncated expansion stream re-sums within ~1 LSB (the six
    expansion terms are doubles truncated once in the combined `int16` cast).
  - **Expansion in stereo-mod mode = a single lumped channel (decision).** When an expansion mapper is
    active, the pack sums the six per-chip expansion terms (Mesen's coefficients: FDS×20, MMC5×43, N163×20, S5B×15,
    VRC6×5, VRC7×1) into **one** additional mono stream. Expansion mixes linearly on the cartridge side,
    so summing is correct here. Gated on a mapper with expansion audio; silent (absent) for a plain ROM.
    So stereo-mod mode = **2 outs** (pulse | TND), or **3** (+ lumped expansion).
  ```

- [ ] **3b: the sub-channel taps are the Mesen repo's open work** (spec/10-multichannel-audio-out.md lines 197-212, section "### 3b. Multiple-mono mode")
  Replace the passage beginning `### 3b. Multiple-mono mode (each channel individually)` and ending `outside the `AudioChannel` enum (open decision).` with:
  ```markdown
  ### 3b. Multiple-mono mode (each channel individually)

  Output every channel on its own mono stream:

  - The **5 core channels** (Pulse1, Pulse2, Triangle, Noise, DMC), from the mixer's per-channel levels.
    These are honest **pre-DAC linear levels** and are labelled **"does not sum"** (the non-linear DACs
    over group sums mean channels sharing a pin cross-compress: a loud DMC ducks triangle/noise; SMB
    exploits this). Good for isolation/analysis, not a bit-exact decomposition.
  - **Each individual expansion sub-channel (decision: "a lot for VRC7 but that's ok").** The individual expansion
    voices (VRC6 = 2 pulse + 1 saw; VRC7 = 6 FM; N163 = up to 8; MMC5 = 2 square + PCM; FDS = 1; S5B = 3) live inside
    each chip's emulation before they sum into the chip's one output (Mesen's mixer keys its deltas per chip), so
    surfacing them needs a **per-mapper audio tap**, deeper than the mixer edit. It is not built: it is the Mesen
    repo's open work. Because it is CLI-only, an arbitrary channel count (e.g. 5 + 6 = 11 for a VRC7 ROM) is fine.
    EPSM is a separate path outside the per-chip channels (open decision).
  ```

- [ ] **Menu rows gate on pins, not the NES** (spec/10-multichannel-audio-out.md line 216, section "## 4. Plugin output option")
  Replace the passage `Menu rows: `Channels`, and (NES only)` with:
  ```markdown
  Menu rows: `Channels`, and (on a console with pins: a NES)
  ```

- [ ] **The mono-lane note names Mesen's NES without its class** (spec/10-multichannel-audio-out.md line 238, section "## 4. Plugin output option")
  Replace the passage `backend writes only the L lane (`MesenNesSystem::finishBlock` fills `outs[2k]`).` with:
  ```markdown
  backend writes only the L lane (Mesen's NES fills `outs[2k]`).
  ```

- [ ] **Tap arming on the ChannelTap contract** (spec/10-multichannel-audio-out.md lines 254-271, section "## 4. Plugin output option")
  Replace the passage beginning `- **NES tap arming (the load-bearing part for NES).**` and ending `so routing is the single owner in a live host.` with:
  ```markdown
  - **Tap arming (the load-bearing part for NES).** A core's per-channel tap is the `ChannelTap` capability its system
    hands over (`SystemBase::channelTap()`, [ChannelTap.hpp](../packages/system/native/src/system/ChannelTap.hpp)), its
    mode the number the core config's `channelExportMode` carries. A NES's tap mode was **construct-only**, so a split
    mode would have silently rendered a plain stereo mix. The `SyncTap` command arms it live through
    `ChannelTap::setExportMode` (the split's `tapMode`: on a NES either pin mode → 1, `ChannelSplit` → 3) **without
    rebuilding the core**: a routing flip must not reset a playing game the way a region change does. TS sends a
    re-arm on every edit that builds or drops a core and on every routing change (`buildGraph`'s `tapArm` names
    the NES and the mode), and the plan's swap command carries it as a `SyncTap` trailer, dispatched in
    the same pop right after the plan is adopted, so the arming lands with the wiring, against the plan
    just adopted. It records `{ SystemId, core, prevMode }` (`Engine::armedTap_`) for what it armed and
    restores that first on every run (even when the wanted mode is unchanged; each run resets the
    capture streams). The core pointer is compared, never followed: a core that has gone counts as gone
    and its mode is never handed to another. The CLI / render path, which legitimately sets
    `channelExportMode` at construct and never selects a split routing, is never disturbed. `buildGraph`
    wires tap ports only when the mode it computes for the core (the routing's arm, else the export mode
    `exportModeOf` reads from its core config) is the one those ports need, so the wiring and the armed tap agree by
    the time the NES runs. It is a construct-time setting of the NES's node, not a live one (a change rebuilds the
    system), so routing is the single owner in a live host.
  ```

- [ ] **Gating reads the console's pins layout** (spec/10-multichannel-audio-out.md lines 273-274, section "## 4. Plugin output option")
  Replace the passage beginning `both pin modes additionally require it to be a NES, since` and ending `nothing else has output pins.` with:
  ```markdown
  both pin modes additionally require its console to declare a pins layout
    (a NES pack's does; the console fixture's does too, for the shell's own tests).
  ```

- [ ] **CLI prerequisite names the pack's tap** (spec/10-multichannel-audio-out.md lines 299-300, section "## 5. CLI output option")
  Replace the passage `plus the SameBoy/Mesen` / `taps.` (ending `taps. `renderAudioPerChannel` is a thin RPC over that seam.`) with:
  ```markdown
  plus the SameBoy tap and a NES pack's. `renderAudioPerChannel` is a thin RPC over that seam.
  ```

- [ ] **The data flow's NES tap is the pack's** (spec/10-multichannel-audio-out.md lines 337-338, section "## 6. Data flow")
  Replace the passage beginning `NES: `NesSoundMixer::EndFrame`'s` and ending `per-stream blip buffers.` with:
  ```markdown
  NES: the pack's per-stream buffers (Mesen's mixer edit, §3).
  ```

- [ ] **Items 5-7 of the build order: the pack's half and the shell's guards** (spec/10-multichannel-audio-out.md lines 457-503, section "## 10. Phased build order")
  Replace the passage beginning `5. **NES stereo-mod pins - DONE (the flagship faithful mode).**` and ending `fall-back on a narrow host or a second system).` with:
  ```markdown
  5. **NES stereo-mod pins - DONE (the flagship faithful mode), in the Mesen pack.** Mesen's mixer edit taps the two
     2A03 output pins, **Pulse** (`squareVolume`) and **TND** (`tndVolume`), plus a **lumped Expansion** term, into
     three mono streams, each resampled to the host as the mix is, behind a capture flag so the mixed path stays
     byte-identical when off. Its NES system reports a 3-mono `channelLayout()` (Pulse/TND/Expansion) under its role's
     `channelExportMode` (set at construct; additive, no migration), gates its block pull on the lanes the node wires
     (`SystemBase::setBlockLanes`), and fans the streams into the lanes in `finishBlock`. The shell's side is CLI-only:
     `renderAudioPerChannel` needs no change (it sizes N from `channelLayout()`; the mono pins ride the interleaved
     carrier with a silent R). Mesen's `export-nes-channels.ts` example writes 3 mono WAVs + one 3-channel WAV, and its
     repo's tests hold the separation (a ch1 note lights the Pulse pin while TND and Expansion stay silent, R lanes
     silent) and the fidelity proof (a mix-reference stream through the same per-stream resampler, so Σ(pins) == the
     reference exactly).
  6. **NES 5-mono - DONE (the "does not sum" isolation mode), in the Mesen pack.** `channelExportMode == 3`
     (IndividualMono) reports the 5 core channels (Square1/Square2/Triangle/Noise/DMC) as raw mono stems, each
     channel's pre-DAC linear level through the same per-stream path as the pins; the shell's
     `finishBlock`/`renderAudioPerChannel`/`menuDefs` were unchanged. Mesen's `export-nes-mono.ts` example writes 5
     mono + one 5-channel WAV, and its repo's tests hold the isolation (ch1→Square1, ch3→Triangle, ch4→Noise each light
     only their own stream). **Remaining**, the Mesen repo's: the per-mapper expansion sub-channel taps (VRC6
     pulse/saw, VRC7 6×FM, N163, … inside each chip's emulation; VRC7's FM core is the one large tap).
  7. **NES in the plugin - DONE (mono-lane packing).** The split wiring takes a lane stride: 2 keeps
     the GB pair-per-stream layout byte-identical, 1 gives a mono stream one lane, so the NES's 5 core
     channels fit lanes 0..4 and its 3 pins lanes 0..2 without widening
     `DISTRHO_PLUGIN_NUM_OUTPUTS`. `pinSplit` and `stereoPinSplit` are the pin modes, for a console that declares
     pins (a NES; `buildGraph` falls back to Stereo for both on any other console); `channelSplit` now means "this
     system's channels", GB or NES. Menu rows are `Channels`, `Pins` and `Stereo Pins` (`validAudioRoutings`),
     replacing the mis-read `Channels (1 GB)`. `Stereo Pins` spends a whole pair per pin (mirrored L=R, by
     the wiring so the CLI export keeps its silent R) because the plugin's outputs are stereo PAIRS: under
     the packed `Pins` layout, Pulse and TND share one DAW track and hosts that only bus whole pairs cannot
     separate them.
     The graph builder works the lane plan out when it builds the document, rather than the audio thread
     counting a `channelLayout()` vector every block, and the `SyncTap` command arms the NES tap
     **live**: `channelExportMode` was construct-only, so without it a split mode silently rendered the
     plain mix. It restores what it armed on the way out, leaving the CLI/render construct-time path
     untouched. Guards: `FixtureSplitRouting.test.cpp` (the console fixture's tap through the Engine: armed live and
     fanned across mono lanes, restored with the plain stereo mix on leaving the split, disarmed with a fall-back to
     Stereo when a second system arrives, and a routing edit's plan and its arming landing in one ring slot), plus
     `buildGraph`'s split cases in `pnpm test graph` (channels and pins mono-packed, pins on pairs, and the fall-back
     on a narrow host or a second system); on a real NES core, the Mesen repo holds them (its `routing-split-nes`
     parity group among them).
  ```

**spec/11-ui-rendering.md**

- [ ] **Parallel-core safety: SameBoy's patches, a pack's own** (spec/11-ui-rendering.md lines 94-99, section "## Engine jobs - the pool")
  Replace the passage beginning `and share the 64-job bound with graph jobs, so a kit compile always finds a worker.` and ending `([06-build-test.md](06-build-test.md)).` with:
  ```markdown
  and share the 64-job bound with graph jobs, so a kit compile always finds a worker. Process-wide state that parallel
  cores touch is made safe: SameBoy's `Core/random.c`, `camera.c` and `sgb.c` statics are patched
  ([06-build-test.md](06-build-test.md)), and a pack's core is its own repo's to make safe (Mesen's setup is a
  function-local static, initialised once whichever thread builds the first core, and its `SimpleLock` is atomic).
  ```

- [ ] **A split folds into the core-config role, whatever the core** (spec/11-ui-rendering.md lines 138-139, section "## The UI seam")
  Replace the passage beginning `places it), and folds a NES split's `channelExportMode`` and ending `correctly boots the ROM as it ships.` with:
  ```markdown
    places it), and folds a split's `configPatch` INTO the carried core-config role (the role named after the core, a
    NES pack's `channelExportMode` for one) rather than replacing the list. A CLI render carries neither: it has no
    project to copy and correctly boots the ROM as it ships.
  ```

- [ ] **A knob's own test is its pack's** (spec/11-ui-rendering.md lines 189-190, section "## Verification", "Carried configuration")
  Replace the passage beginning `What` (end of line 188) / `each knob then does to the audio is its own test` and ending `(`pnpm test:native expansion-volume`).` with:
  ```markdown
  What each knob then does to the audio is its own pack's test (a NES's Expansion Volume is the Mesen repo's
    `test/cli/expansion-volume.test.ts`).
  ```

- [ ] **CI's continuous-path coverage is trackfix's** (spec/11-ui-rendering.md lines 200-203, section "## Not yet built / deferred")
  Replace the passage beginning `- **MIDI-driven renders** - a render sends no MIDI` and ending `the continuous path is smsggdj and the SGB jingle only.` with:
  ```markdown
  - **MIDI-driven renders** - a render sends no MIDI, so mGB renders silence; with it, CI would cover SameBoy's stems
    fixture-free. The render baseline's LSDj cases need fixtures, so CI's coverage of the continuous path is trackfix's
    songs and the SGB jingle only.
  ```
  Note: `test-native/render-cases.ts:5-13` already says the fixture-free cases are trackfix's and the SGB jingle, and that smsggdj's live in its pack. The old text was already stale.

**spec/12-dynamic-parameters.md**

- [ ] **The intro's autoload leg is mGB's** (spec/12-dynamic-parameters.md lines 12-15, section "# Dynamic parameters")
  Replace the passage beginning `Verified against real Reaper in both formats` and ending `build diverged from the original plan and why.` with:
  ```markdown
  Verified against real Reaper in both formats (`pnpm reaper:params` / `reaper:params-clap`), and by autoloading a ROM
  file (`reaper:params-autoload`, and `reaper:win-params` on Windows; section 6). Section 1 describes DPF as it stood
  before the fork and section 2 what the formats allow; sections 3-5 describe the design as built, and section 9
  records where the build diverged from the original plan and why.
  ```

- [ ] **The autoload real-host check loads mGB's ROM file** (spec/12-dynamic-parameters.md lines 304-309, section "## 6. Verification")
  Replace the passage beginning `- **Real hosts, per-chip.** `pnpm reaper:params-vrc7`` and ending `Point `RP_PARAMS_ROM` at any build to check another.` with:
  ```markdown
  - **Real hosts, autoloaded.** `pnpm reaper:params-autoload` (and `pnpm reaper:win-params`, its Windows twin through
    [tools/run-reaper-params.ps1](../tools/run-reaper-params.ps1)) autoloads mGB's own ROM file
    (`packages/mgb/rom/mGB.gb`) through a hand-written thin `.rplg` (no `roles` key, so loading it re-runs the ROM
    providers - the detection chain under test) and asserts the host reports mGB's lanes: one of each voice, and the
    WAV voice's own names for CC 1 and CC 2. Deterministic, no mouse, and the one params path Windows runs. Point
    `RP_PARAMS_ROM` at another ROM, with `RP_PARAMS_EXPECT_LANES`, to check its table. Until the Mesen pack left this
    tree, the leg autoloaded BlipToaster's VRC7 build on it; no real-host check reaches a NES cart's per-chip tables
    now.
  ```

- [ ] **Three params legs in the suite** (spec/12-dynamic-parameters.md lines 315-317, section "## 6. Verification")
  Replace the passage beginning `through the UI also covers the editor idle poll. All three are in` and ending `none is in CI (they need a full DAW + X stack).` with:
  ```markdown
    through the UI also covers the editor idle poll. All three are in
    [run-reaper-suite.sh](../tools/run-reaper-suite.sh) as `params-vst3` / `params-clap` / `params-autoload`;
    none is in CI (they need a full DAW + X stack).
  ```

**spec/13-subsystems.md**

- [ ] **risa is proven by packs-ci** (spec/13-subsystems.md lines 57-59, section "### risa (NES / MMC5)")
  Replace the passage beginning `- **Prove a change:** the cart's `tools/ci.sh` (the public set)` and ending `[spec/06](06-build-test.md#the-test-tiers).` with:
  ```markdown
  - **Prove a change:** the cart's `tools/ci.sh` (the public set) and its full run (`RISA_RESOURCES=<tree>`, no skip, the
    goldens exact on `linux-x64-gnu13`), then retroplug-packs' `packs-ci`, which runs the public set against a RetroPlug
    commit's SDK and the Mesen pack. The tier's rules are in
    [spec/06](06-build-test.md#the-test-tiers).
  ```

- [ ] **smsggdj rides a pack that lives elsewhere** (spec/13-subsystems.md lines 63-74, section "### smsggdj (Master System / Game Gear)")
  Replace the passage beginning `### smsggdj (Master System / Game Gear)` and ending `- Deeper: [docs/sms-support.md](../docs/sms-support.md).` with:
  ```markdown
  ### smsggdj (Master System / Game Gear)

  The SMS/GG tracker, a cart pack that rides a pack providing the Master System and Game Gear consoles (Mesen's, in its
  own repo). Like risa it follows the DAW transport with no MIDI: `sms-sync` drives a 2-bit counter on controller port
  2. The Game Gear build is the same project shape one layer down: it reads its EXT parallel port (`$01`/PC4-PC6)
  instead.

  - Code: its repo's (a public pack, in the pack index), `ts/smsSync.ts`, `smsggdjSongCatalog.ts` and
    `smsggdjAssetCatalog.ts`; the core is the Mesen pack's `MesenSmsSystem`
    ([RetroPlug-mesen](https://github.com/tommitytom/RetroPlug-mesen)).
  - **Prove a change:** the cart's `tools/ci.sh` in its repo (or `dsp-sms-sync-drift` alone, which measures the ROM's own
    row counter), and retroplug-packs' `packs-ci`, which runs it against a RetroPlug commit's SDK and the Mesen pack.
    Its real-DAW legs (`reaper:sms-sync` / `reaper:gg-sync`) are parked until the SDK carries a DAW harness and they
    return in its repo ([07](07-remaining-work.md#a-daw-harness-in-the-sdk)); RetroPlug's Reaper suite holds the
    shell's DAW timing on mGB and LSDj.
  - Deeper: [docs/sms-support.md](../docs/sms-support.md).
  ```
  Note: `docs/sms-support.md` is a dated Mesen design record. The link holds as long as the docs step keeps it.

- [ ] **The N8's emulated twin is a NES pack's** (spec/13-subsystems.md lines 101-102, section "### The Everdrive N8 bridge")
  Replace the passage beginning `The emulated twin is the` and ending `which every NES ROM gets at `$40F0`/`$40F1`.` with:
  ```markdown
  The emulated twin is a NES pack's: Mesen's
    [NesEverdriveFifo.hpp](https://github.com/tommitytom/RetroPlug-mesen/blob/main/native/src/system/mesen/NesEverdriveFifo.hpp),
    which every NES ROM there gets at `$40F0`/`$40F1`.
  ```

- [ ] **System nodes: SameBoy's and a pack's** (spec/13-subsystems.md lines 379-380, section "## The modular graph" (Phase B1 paragraph))
  Replace the passage beginning `one system node per core (`rp.sameboy.gb`, `rp.mesen.nes`,` and ending `` `rp.mesen.gba`, `rp.mesen.sms`)`` with:
  ```markdown
  one system node per core (`rp.sameboy.gb`, or a pack's own, as the Mesen pack's `rp.mesen.nes`,
  `rp.mesen.gba` and `rp.mesen.sms` are)
  ```

**spec/14-hosts-harnesses.md**

- [ ] **Three parameter legs, and the Windows twin** (spec/14-hosts-harnesses.md line 11, section "# 14 - Hosts and harnesses")
  Replace the passage `the parameter legs (`reaper:params`, `-clap`, `-vrc7`) are` with:
  ```markdown
  the parameter legs (`reaper:params`, `-clap`, `-autoload`, and `reaper:win-params` on Windows) are
  ```

- [ ] **No leg loads a NES pack; the NES and Sega legs are parked** (spec/14-hosts-harnesses.md lines 16-40, section "# 14 - Hosts and harnesses")
  Replace the passage beginning `**Where Mesen comes from.** The shipped binaries link no Mesen` and ending `with RetroPlug's pointer bumped ([06](06-build-test.md#build-gotchas)).` with:
  ```markdown
  **No leg here loads a NES pack.** The shipped binaries link no console pack, and the Reaper and SDL legs that boot a
  console boot mGB, LSDj or the fixture console; a host that needs a pack's console takes it as any host does,
  installed or from a `RETROPLUG_PACK_PATH` folder. `RETROPLUG_PACKS_VERBOSE=1` prints which pack each launch loaded
  and from where ([02](02-native-host.md#packs-a-packages-native-half-loaded-at-run-time)).

  **The NES and Sega legs are parked.** `reaper:n8-midi-timing`, `reaper:sms-sync` and `reaper:gg-sync` rode the Mesen
  pack and a cart pack (BlipToaster's, smsggdj's); they left when the Mesen pack did, with their authors
  (`author-nes-rplg`, `author-sms-rplg`) and `tools/smsggdj-pack.sh`, and come back in the packs' own repos once the
  SDK carries a DAW harness ([07](07-remaining-work.md#a-daw-harness-in-the-sdk)). `reaper:mgb-midi-timing` and the
  LSDj legs still prove the shell's DAW timing ([docs/lsdj.md](../docs/lsdj.md)), and the parameter legs that
  autoloaded a BlipToaster VRC7 build now autoload mGB's ROM file ([12](12-dynamic-parameters.md) section 6).
  `tools/bliptoaster-pack.sh` stays: the BlipToaster sync step builds the consumer's pack with it
  ([below](#retroplug-cli-as-a-test-harness)).
  ```
  Part 1 dropped `RP_CART_PACKS` from both params scripts; if `run-reaper-render.sh` and `run-reaper-author.sh` still
  read it (no leg sets it now), add one sentence saying those two wrappers export it as `RETROPLUG_PACK_PATH` after
  `reaper_env_up`, for a cart's leg run by hand.

- [ ] **Windows: the params twin stays, on mGB** (spec/14-hosts-harnesses.md lines 93-95, section "### Reaper on Windows")
  The passage naming `reaper:win-editor` ([tools/run-reaper-editor.ps1](../tools/run-reaper-editor.ps1)) and
  `reaper:win-params` ([tools/run-reaper-params.ps1](../tools/run-reaper-params.ps1)) stays as written: both scripts
  remain. Read the whole "Reaper on Windows" section: wherever it says what `reaper:win-params` loads (a BlipToaster or
  VRC7 ROM, a cart pack, `RP_CART_PACKS`), that text becomes "`reaper:win-params` autoloads mGB's ROM file through a
  thin `.rplg` and checks the lanes the host lists; its mouse-driven "Load mGB" variant is refused on Windows (exit
  2) until its click offsets are calibrated there".

- [ ] **The pack hosts load the console fixture** (spec/14-hosts-harnesses.md lines 180-188, section "## The pack hosts")
  Replace the passage beginning `` `retroplug-host-packs` and `retroplug-ui-test-packs` sit beside`` and ending `build the packs by name (`retroplug-mesen-pack`) before they run.` with:
  ```markdown
  `retroplug-host-packs` and `retroplug-ui-test-packs` sit beside `retroplug-host` and `retroplug-ui-test`: the same test
  hosts built on the `desktop` product again, which links no cart, and run by `pnpm test:native:packs` and
  `pnpm test:ui:packs` (what they prove is [06](06-build-test.md#pnpm-scripts)'s). Each runs `ensureLaunchPacks` before
  any Engine exists; the native one also loads the pack host runtime, registers the product's render modules and
  installs the pack loader. Both are built by name, get no device (no audio, video or serial), and run on the Linux CI
  job only; `RETROPLUG_PACK_PATH` names the console fixture's folder (`build/packs/consolefix/<version>`), which every
  file loads, and `RETROPLUG_NO_BUNDLED_PACKS=1` turns the beside-the-binary lookup off.
  `pnpm test:native:packs` and `pnpm test:ui:packs` build the packs by name (`retroplug-consolefix-pack` among them)
  before they run.
  ```
  Note: keep the `RETROPLUG_NO_BUNDLED_PACKS=1` clause only if the runners still set it once nothing is staged beside a binary.

- [ ] **The CLI harness: no Mesen copy, two packs, the sdk-fixture job, packs-ci** (spec/14-hosts-harnesses.md lines 214-236, section "## retroplug-cli as a test harness")
  Replace the passage beginning `` `retroplug-cli test <dir>` strips and runs a directory`` and ending `(`compileKitFormat` dispatching to trackfix's registered DMC format).` with:
  ```markdown
  `retroplug-cli test <dir>` strips and runs a directory of `.ts` tests, and `retroplug-cli run <session.ts>` does one
  file, so a consumer repo (BlipToaster) needs no Node, npm, esbuild or node_modules: its kit is the binary plus tests,
  and nothing else. [tools/sync-cli-to-bliptoaster.sh](../tools/sync-cli-to-bliptoaster.sh) is the sync step, a
  copy of two binaries, `retroplug-cli` and `retroplug-n8-hwtest` (the bare N8 device access the
  nes-hardware-lab skill uses), into the consumer's `retroplug-cli/bin/`, and it builds the consumer's ROMs and its own
  pack (`tools/bliptoaster-pack.sh`, from the consumer's `retroplug/` folder) into `bin/packs/bliptoaster/`, with the
  pack modules' runtime dependencies listed at the end; no SDK file goes over. The NES pack the consumer's tests boot is
  not RetroPlug's build: it is Mesen's, from the pack index or a build of its repo.
  The harness's own check is `pnpm test:cli-ts`,
  which CI runs on the linux job, and `pnpm test:cli-ts:packs`, its pack mode: the suite on `retroplug-cli-packs` (the
  `desktop` CLI again, linking no cart code) with two packs (the fixture console and its tracker cart `trackfix`)
  installed from their archives and the beside-the-binary lookup off. CI's `sdk-fixture` job runs the harness from
  outside the tree: it builds the console-fixture packs against the run's SDK and runs their tests through the SDK's
  `retroplug-cli`. Section 9c
  is the SDK's menu model on trackfix (`menu-model.test.ts`: `menuModel(session)` composes trackfix's instance menu from
  its pack's ui half and runs its rows, and a copy whose ui half throws is named in the refusal). Mesen's, smsggdj's and
  risa's tests are their repos', run by their CI and by retroplug-packs' `packs-ci` against a RetroPlug commit's SDK.
  Section 9e is the node rig (`NodeRig`) on trackfix's protocol half, imported as a module
  (`pack:<id>/protocol`), and 9f the SDK's mock projects
  on trackfix (BlipToaster's own tests are its repo's, run by its CI against the SDK), and 9g the SDK's kit compile
  (`compileKitFormat` dispatching to trackfix's registered DMC format).
  ```
  Note: "from the pack index or a build of its repo" deliberately leaves the source of Mesen open, because the sync-script rework (inventory row 112) has not picked one. Make the sentence match whatever that commit does.
  Also: leg 9 (the Mesen console section) is deleted per the inventory, so this text drops it. "Section 9b" further down stays as is.

Two cross-checks apply to these steps: spec/09 line 21 and spec/10 line 6 link fragments of spec/07 entries this task
deletes (`check:docs` skips fragments), and the spec/09 and spec/10 rewrites above already drop both; and spec/14 has no
Reaper legs table (the leg list is spec/06's, handled above, and `docs/lsdj.md`'s, below).

#### Live docs under docs/, and the dated records' links

These are all the links in `docs/*.md` that the checker will look at and that break once the submodule and the
deleted files go. The list comes from a node pass that copies the checker's fence rule, run over every tracked
`docs/*.md`. It matched `packages/mesen/`, `resources/roms`, `build-mesen-all`, `mesen-history-filter`,
`.github/downstream`, `pack-index-live`, `stage-dev-packs`, `author-nes-rplg` / `author-sms-rplg` (`.js` and `.ts`),
`nes-bench`, `smsggdj-pack`, `bliptoaster-pack`, `reaper-nes-timing-author`, `reaper-sms-author`, `smsSyncSong`,
`ts-harness-console/tests/console`, the retired `.rpp` fixtures, `packless/live-load` and `run-reaper-params.ps1`.

The suggested `git grep` finds 58 lines; all but these 9 are inside fenced blocks in plan records:

| file:line | Link | Fix |
|---|---|---|
| docs/lsdj.md:454 | `[tools/reaper-nes-timing-author.lua](../tools/reaper-nes-timing-author.lua)` | Goes with the bullet (step below). |
| docs/lsdj.md:455 | `[tools/author-nes-rplg.js](../tools/author-nes-rplg.js)` | Goes with the bullet. |
| docs/lsdj.md:456 | `[test-native/author-nes-rplg.ts](../packages/retroplug/test-native/author-nes-rplg.ts)` | Goes with the bullet. |
| docs/modular-graph-phase-b0-design.md:200 | `[nes-capture-mix-drain.test.ts](../packages/mesen/test/cli/nes-capture-mix-drain.test.ts)` | `[nes-capture-mix-drain.test.ts](https://github.com/tommitytom/RetroPlug-mesen/blob/main/test/cli/nes-capture-mix-drain.test.ts)` |
| docs/modular-graph-phase-c2-design.md:33 | `[MesenNode.cpp](../packages/mesen/native/src/system/mesen/MesenNode.cpp)` | `[MesenNode.cpp](https://github.com/tommitytom/RetroPlug-mesen/blob/main/native/src/system/mesen/MesenNode.cpp)` |
| docs/modular-graph-phase-c3-design.md:43 | same `MesenNode.cpp` link | same replacement |
| docs/modular-graph-phase-c4-design.md:30 | `[MesenAudioDevice.hpp](../packages/mesen/native/src/system/mesen/MesenAudioDevice.hpp)` | `[MesenAudioDevice.hpp](https://github.com/tommitytom/RetroPlug-mesen/blob/main/native/src/system/mesen/MesenAudioDevice.hpp)` |
| docs/nesflix-sync.md:56 | `[NesEverdriveFifo.hpp](../packages/mesen/native/src/system/mesen/NesEverdriveFifo.hpp)` | `[NesEverdriveFifo.hpp](https://github.com/tommitytom/RetroPlug-mesen/blob/main/native/src/system/mesen/NesEverdriveFifo.hpp)` |
| docs/nesflix-sync.md:58 | `[NesN8FifoRole.hpp](../packages/mesen/native/src/system/mesen/roles/NesN8FifoRole.hpp)` | `[NesN8FifoRole.hpp](https://github.com/tommitytom/RetroPlug-mesen/blob/main/native/src/system/mesen/roles/NesN8FifoRole.hpp)` |
| docs/nes-video-streamer.md:30 | `[NesEverdriveFifo.hpp](../packages/mesen/native/src/system/mesen/NesEverdriveFifo.hpp)` | the same GitHub URL as nesflix-sync.md:56 |

- All six Mesen target paths exist on Mesen 0.3.1 (`git cat-file -e`), so the GitHub URLs resolve.
- One plan record, `docs/n8-bridge-plan.md:81`, has `[MIDI-in sample timing](../packages/mesen/native/src/system/mesen/roles/NesN8FifoRole.hpp)`. It only warns, and the checker's own rule says plan records are never edited, so leave it.
- No checked docs link into `resources/roms`, `.github/downstream`, `pack-index-live.yml`, `cmake/stage-dev-packs.cmake`, `nes-bench` or the build-mesen and history-filter tools.
- No docs link uses a `#L` anchor into `build.yml`, `release.yml`, `package.json` or the CMake files, so those files shrinking does not trip the past-EOF check.

Steps:

- [ ] **Delete the retired NES Reaper leg from the LSDj reference** (docs/lsdj.md lines 449-461)
  Delete the bullet beginning `- **Host MIDI-in intra-block timing (NES)**` and ending
  `Regenerate with` / `` `pnpm reaper:n8-midi-timing-author`. `` (13 lines, through line 461). This also removes the
  three links above. The `../resources/roms/` lines (483, 551, 563) refer to the sibling resources tree outside the
  repo and stay.

- [ ] **Rewrite the SDL standalone's performance notes** (docs/sdl-standalone.md lines 317-335)
  Replace the passage beginning `Profiled with the in-tree harness (\`dsp-bench\` / \`nes-bench\` under a` and ending
  `accepting NES as best-effort. (Note: LTO *regresses* SameBoy` / `` `-O3` no-LTO.) `` with:
  ```markdown
  Profiled with the in-tree harness (`dsp-bench` under a `RETROPLUG_PROFILE` host; the `DSP_SPAN_*` trace spans, which
  since B3b name each script node's span by its type). Audio-thread JS was ~0.5% of a block when this was measured,
  under the DSP kernel, and B3b's protocol nodes took it under 0.2% with no allocation a block
  ([spec/08](../spec/08-profiling.md)): the emulator core dominates. One item stands out, most relevant on constrained
  (low-power) devices:

  - **Savestate-serialize spike.** `SnapshotRegistry::publishSystem`, which `Engine::processBlock` calls for each system
    of the running plan, pumps core state to the control plane on the audio thread every block (a framebuffer copy)
    plus a **full savestate serialize every 0.5 s** (`SystemBase::publishStateSnapshot` → `captureStateSnapshot`, which
    runs *inside* the core block). For a heavy core (a NES pack's, for one) that serialize is a large periodic
    audio-thread spike, while it's consumed only **on demand** (save-state / save-project / render; nothing polls it,
    and a battery auto-save uses the savestate-independent `readSram`). → **On-demand / request-gated capture** (the
    control thread flags "capture now", the audio thread serializes on the next block, the caller waits ~1 block)
    removes the spike during play. Instrumented via `DSP_SPAN_PUBLISH`.

  A core's own cost per block is its package's or its pack's to tune: LTO *regresses* SameBoy (a tight computed-goto
  core), so it stays `-O3` no-LTO.
  ```
  Carry to the Mesen work list: "**NES core cost on a low-power core.** Mesen is far heavier than SameBoy per block
  and can miss realtime there; LTO buys about 10%, sample rate and block size do not help (Mesen emulates a full
  NES-second per wall-second), and the remaining levers are a lighter, less accurate NES core or accepting the NES as
  best-effort."

- [ ] **Repoint the dated designs' Mesen links** (docs/modular-graph-phase-b0-design.md:200, c2-design.md:33,
  c3-design.md:43, c4-design.md:30)
  In each line, change only the link target, as the table above gives; the link text and the prose stay.

- [ ] **Repoint the NES sketches' Mesen links** (docs/nesflix-sync.md:56 and :58, docs/nes-video-streamer.md:30)
  Same treatment. Both files are dated sketches (`Status (2026-09-21)`), so their prose ("RetroPlug already attaches an
  emulated EverDrive N8 FIFO to every NES ROM", "Mesen emulates any mapper") stays as the record it is.

Docs left as written:
- **docs/package-split.md** is dated (2026-11-07) and has no checked link that breaks, so leave it.
- **docs/cli-improvements.md** and **docs/risa-host-sync-report.md** are status-dated records; leave them.
- **The other live docs** (arm64-cross-build, sdl-release-readiness, n8-*, bliptoaster-fifo-robustness-bug, ui-shared-utils-audit) name no in-tree Mesen.
- **docs/audit-2026-09-20.md:251** mentions `resources/roms/bliptoaster-*.nes` in prose (not a link) and is a dated audit; leave it.

**docs/sms-support.md: keep it as history, unchanged.**
- It is a design record: its own header calls itself "the scoping document that produced the work", and section 12 is "Current as of the Game Gear sync commit".
- None of its links is checked and broken: the scan found no link into `packages/mesen` or a deleted file.
- Deleting it would break `spec/05-data-persistence.md:410` and `spec/13-subsystems.md:74` (both "Deeper:" links) for no gain. Dated plans also cite it (only inside fences).
- Its section 12 lists open SMS/GG items, but those are Mesen's and smsggdj's and never were spec/07's.
- The spec rewriters should decide whether spec/05:410 and spec/13:74 keep pointing at it; spec/13's smsggdj section is being rewritten anyway.

#### The skills

**.claude/skills/cli-debug/SKILL.md**

- [ ] **Description** (lines 4-9)
  Replace the passage beginning `Debug and fix issues that a retroplug-cli consumer (e.g. the BlipToaster NES ROM)` and
  ending `bug to run down from the RetroPlug side.` with:
  ```markdown
    Debug and fix issues that a retroplug-cli consumer (e.g. the BlipToaster NES ROM) reports against the
    tooling: a sound channel silent/wrong, MIDI/pitch/timing off, a harness test failing, missing emulator
    introspection, or an "is this a Mesen/SameBoy bug?" question. Reproduce on the CURRENT source, root-cause
    across the layers (RetroPlug native/host vs the CLI SDK vs a NES pack's core, which is the RetroPlug-mesen
    repo's, vs the consumer's own ROM), fix the layer you own here, add a regression test, then sync the rebuilt
    CLI back to the consumer and confirm its suite. Use whenever you have a consumer handoff or a CLI-tooling bug
    to run down from the RetroPlug side.
  ```

- [ ] **Intro** (lines 14-18)
  Replace the passage beginning `You are in the **RetroPlug** repo` and ending `you have the full source. Use it.`
  with:
  ```markdown
  You are in the **RetroPlug** repo: the Game Boy core (SameBoy), the native host, the plugin, the DSP, the N8
  packages and the `retroplug-cli` test harness + SDK. The NES is a pack: Mesen lives in its own repo,
  [RetroPlug-mesen](https://github.com/tommitytom/RetroPlug-mesen), built against this repo's SDK, and RetroPlug's
  tree, build and tests name it nowhere. Downstream **consumers** (e.g. the BlipToaster NES ROM, a sibling checkout:
  the sync default is `../bliptoaster`) drive ROMs through the CLI and report issues, often as handoff docs
  (`<consumer>/RETROPLUG-CLI-HANDOFF*.md`). Your advantage over the consumer: you have the full source of the host and
  the SDK, and the Mesen repo has the NES core's. Use them.
  ```

- [ ] **Which layer owns the bug** (lines 25-29)
  Replace the list beginning `1. **RetroPlug native / emulator / host**` and ending `do **not** "fix" it here.` with:
  ```markdown
  1. **RetroPlug native / host** (this repo): the integration, the N8 packages (the `nes-n8-midi` role's
     `rp.n8.midi-to-fifo` node, the real cart), SameBoy and its tracked patches.
  2. **The CLI SDK / TS backend** (this repo): a method exists in `realBackend` but isn't in the typed SDK surface, or
     a readout is missing entirely.
  3. **The NES pack** (the RetroPlug-mesen repo): the vendored Mesen core, its emulated N8 FIFO and SD card (the N8
     MIDI FIFO Edio protocol was a real bug there), its debug session. Fix it in that repo, against the SDK it pins
     (`sdk.json`); if the fix needs something the SDK does not offer, the SDK gains a public call here first (a break
     bumps `RP_API_LEVEL`).
  4. **The consumer's own artifact (the ROM)**: report back with evidence; do **not** "fix" it here.
  ```

- [ ] **Instrument the native side** (lines 45-48)
  Replace the bullet beginning `- **Instrument the native side.** Env-gated` and ending
  `so its dirty tree is EXPECTED - never reset/commit it).` with:
  ```markdown
  - **Instrument the native side.** Env-gated `fprintf(stderr, …)` traces are the workhorse - grep for existing ones
    (e.g. `RP_N8LINK_TRACE` here, `RP_FIFO_TRACE` in the NES pack). For a one-off, add a temporary trace to the
    relevant host source and **revert it after** (`deps/sameboy` is patched-at-configure, so its dirty tree is
    EXPECTED - never reset/commit it). A trace in the NES core goes in a RetroPlug-mesen checkout, run through
    `retroplug-cli --pack <built pack folder>` (its README's "The CLI tests"), and is reverted there.
  ```

- [ ] **Source map** (lines 54-67)
  Replace the list beginning `- **N8 USB MIDI FIFO** (host MIDI → ROM at` and ending
  `[spec/06's Build gotchas](../../../spec/06-build-test.md#build-gotchas)).` with:
  ```markdown
  - **N8 USB MIDI FIFO** (host MIDI → ROM at `$40F0/$40F1`, Edio protocol): RetroPlug's half is the `nes-n8-midi`
    role's `rp.n8.midi-to-fifo` script node (`packages/n8/ts/n8MidiToFifoNode.ts`), which writes the NES system node's
    `midi` input, and the real cart's link (`packages/n8`, `packages/n8-wire`). The emulated FIFO is the NES pack's:
    `native/src/system/mesen/NesEverdriveFifo.hpp`, driven from `MesenNesSystem.cpp`, in RetroPlug-mesen.
  - **Emulated NES expansion audio**: the NES pack's, in RetroPlug-mesen: `deps/mesen/Core/NES/Mappers/Audio/`
    (`Vrc6Audio.h`, `Vrc7Audio.h`→`emu2413`, `Sunsoft5bAudio.h`, `Namco163Audio.h`) + the mappers under
    `deps/mesen/Core/NES/Mappers/{Konami,Sunsoft,Namco}/`.
  - **Debug reads / RPCs**: `packages/system/native/src/system/DebugTarget.hpp` (`rp::` state structs + virtuals, a
    contract header under `RP_API_LEVEL`), `packages/native/src/host/rpc/DebugRpcService.{hpp,cpp}` +
    `packages/native/src/host/rpc/BackendRpcRegistration.hpp` (registration). The session that reads a live NES core
    is the pack's (`native/src/system/mesen/MesenNesDebugSession.{hpp,cpp}` in RetroPlug-mesen).
  - **TS backend + CLI SDK**: `packages/retroplug/src/{backend.ts,realBackend.ts}`,
    `packages/retroplug/testing/mockBackend.ts`, `packages/retroplug/cli/{sdk-types.d.ts,sdk.ts}`.
  - **Cores**: `deps/sameboy` (GB, tracked patches: see
    [spec/06's Build gotchas](../../../spec/06-build-test.md#build-gotchas)). The NES core is `deps/mesen` in
    RetroPlug-mesen: edit it there, on a branch of that repo (its AGENTS.md has the `RetroPlug:` marker and
    upstream-merge rules).
  ```

- [ ] **Add a debug RPC recipe** (lines 85-91)
  Replace the paragraph beginning `**Add a debug RPC** (new introspection a consumer needs).` and ending
  `match exactly. Build + sync.` with:
  ```markdown
  **Add a debug RPC** (new introspection a consumer needs). Mirror `getApuState`/`getExpansionAudioState`
  across every layer: an `rp::` struct + defaulted virtual in `DebugTarget.hpp` (a contract header: a break bumps
  `RP_API_LEVEL`) → the method in `DebugRpcService.{hpp,cpp}` → register in `BackendRpcRegistration.hpp` → TS
  `backend.ts` (interface + method + method-name union) + `realBackend.ts` (a `call(...)`) + `mockBackend.ts` (a stub)
  → the CLI SDK `cli/{sdk-types.d.ts,sdk.ts}` → a `test-native` guard on the console fixture (its read in
  `packages/native/test/packs/console-fixture/ConsoleFixtureDebug.cpp`). Field names are the JSON keys (reflect-cpp
  auto-serializes), so the C++ struct and TS interface must match exactly. Build + sync. The NES read itself
  (`MesenNesDebugSession.{hpp,cpp}`) is then the RetroPlug-mesen repo's change, against an SDK that carries the
  virtual.
  ```

- [ ] **Gotchas: the Mesen submodule line** (lines 105-106)
  Replace the bullet beginning `- \`packages/mesen/deps/mesen\` is in the Mesen submodule: edit it there` and ending
  `before committing either.` with:
  ```markdown
  - The NES core is not here: Mesen is the RetroPlug-mesen repo, a pack built against this repo's SDK. Edit, test and
    revert instrumentation there; a RetroPlug change it needs is an SDK change here first.
  ```

Unchanged, because they are still true: the golden rule (31-32), "Reproduce on CURRENT source" (36-39), the
fix-and-verify list (71-81), "Expose an existing backend method", "Attribute ROM vs core", and the other gotchas.

**.claude/skills/feature-dev/SKILL.md**

- [ ] **Emulator cores + systems** (lines 54-56)
  Replace the bullet beginning `- **Emulator cores + systems** - \`packages/mesen/deps/mesen\` (NES)` and ending
  `behavior for a console feature lives here.` with:
  ```markdown
  - **Emulator cores + systems** - `deps/sameboy` (GB), wrapped by `packages/sameboy/native/src/system/sameboy/`
    (`SystemBase` from `packages/system`, the contract a console implements). The NES is a pack: Mesen lives in the
    [RetroPlug-mesen](https://github.com/tommitytom/RetroPlug-mesen) repo, built against this repo's SDK, so new NES
    emulator behavior lands there; what it needs from RetroPlug is an SDK change here (a contract header or module,
    under `RP_API_LEVEL`).
  ```

- [ ] **MIDI + transport** (lines 63-64)
  Replace the bullet beginning `- **MIDI + transport**` and ending `routing in \`packages/core/ts/midiRouting.ts\`.` with:
  ```markdown
  - **MIDI + transport** - host MIDI → `Engine::stageMidi` → the system's ingress (SameBoy serial; a NES through the
    N8's `rp.n8.midi-to-fifo` node, `packages/n8/ts/n8MidiToFifoNode.ts`, into the NES pack's emulated FIFO); routing
    in `packages/core/ts/midiRouting.ts`.
  ```

- [ ] **Debug / introspection** (lines 65-67)
  Replace the bullet beginning `- **Debug / introspection** (the consumer's observability)` and ending
  `the debugger/profiler). See spec/09.` with:
  ```markdown
  - **Debug / introspection** (the consumer's observability) - `packages/system/native/src/system/DebugTarget.hpp`
    (the contract a console's debug session implements; the NES one, `MesenNesDebugSession`, is the RetroPlug-mesen
    repo's) + `packages/native/src/host/rpc/DebugRpcService` (`getApuState`, `getExpansionAudioState`, `drainEvents`,
    `readCpu`, the debugger/profiler). See spec/09.
  ```

- [ ] **New introspection recipe** (lines 87-91)
  Replace the bullet beginning `- **New introspection / readout a consumer test needs**` and ending
  `C++ field names must equal the TS keys.` with:
  ```markdown
  - **New introspection / readout a consumer test needs** → add a debug RPC: an `rp::` struct + defaulted
    virtual in `DebugTarget.hpp` (a contract header: a break bumps `RP_API_LEVEL`) → the method in
    `DebugRpcService.{hpp,cpp}` → register in `BackendRpcRegistration.hpp` → TS
    `backend.ts`/`realBackend.ts`/`mockBackend.ts` → the CLI SDK `cli/{sdk-types.d.ts,sdk.ts}` → a `test-native`
    guard on the console fixture. reflect-cpp auto-serializes; C++ field names must equal the TS keys. The NES read
    (`MesenNesDebugSession`) then lands in the RetroPlug-mesen repo, against an SDK carrying the virtual.
  ```

- [ ] **New emulator behavior recipe** (lines 97-99)
  Replace the bullet beginning `- **New emulator behavior** → the core (Mesen: edit` and ending
  `Revert temporary instrumentation in the submodule before committing either.` with:
  ```markdown
  - **New emulator behavior** → the core and its wrapping system: SameBoy here, through `deps/sameboy`'s tracked
    patch; the NES in the RetroPlug-mesen repo (edit its `deps/mesen` there, on a branch of that repo, and revert
    temporary instrumentation before committing).
  ```

- [ ] **Gotchas: the submodule line** (lines 120-121)
  Replace the bullet beginning `- \`deps/sameboy\`'s dirty tree is expected (patched at configure);` and ending
  `revert instrumentation before committing either.` with:
  ```markdown
  - `deps/sameboy`'s dirty tree is expected (patched at configure). The NES core is not in this tree: Mesen is the
    RetroPlug-mesen repo, a pack built against this repo's SDK; edit and test it there.
  ```

Unchanged: the spec list, the Method, Audio / DSP, RPC + SDK surface, Roles (adding to
`retroplug.products.desktop` is right once `dev` folds into it), Persistence, Assets, Harness + build/sync, and the
other recipes and gotchas.

- [ ] **Verify.**

```bash
pnpm check:docs; echo "exit=$?"
wc -l AGENTS.md
git diff -U0 -- AGENTS.md README.md packages/retroplug/README.md spec docs .claude | grep '^+' | grep -cP '\x{2014}'
git grep -n 'packages/mesen\|mesen-downstream\|smsggdj-downstream\|risa-downstream\|pack-index-live\|build:mesen-all\|retroplug-dev-packs\|RETROPLUG_DEV_PACKS\|products\.dev\|RP_TEST_WITHOUT_PACK\|__REPO_RESOURCES_DIR__' \
  -- AGENTS.md README.md 'packages/*/README.md' spec .claude
```

Expected: `exit=0`; AGENTS.md under 200 lines; the em dash count (`\x{2014}`) is `0`; the last grep prints nothing
(links into the Mesen repo are `https://github.com/tommitytom/RetroPlug-mesen/...` URLs, which it does not match).

- [ ] **Commit.**

```bash
git add AGENTS.md README.md packages/retroplug/README.md spec docs/lsdj.md docs/sdl-standalone.md \
  docs/modular-graph-phase-b0-design.md docs/modular-graph-phase-c2-design.md docs/modular-graph-phase-c3-design.md \
  docs/modular-graph-phase-c4-design.md docs/nesflix-sync.md docs/nes-video-streamer.md \
  .claude/skills/cli-debug/SKILL.md .claude/skills/feature-dev/SKILL.md
git commit -m "docs: Mesen is a pack of its own repo; the specs say a NES pack" \
  -m "AGENTS.md loses the submodule, pin and risa-by-hand rules for one third-party rule; the specs, README, live docs
and skills describe the sdk-fixture job, the pack tiers on the fixture console and packs-ci; spec/07's Mesen-only,
smsggdj-only and risa-only entries leave for their repos' lists."
```

---

### Task 7: The submodule leaves

**Files:**
- Delete: `packages/mesen` (gitlink and `.gitmodules` section), `tools/mesen-history-filter.sh`, `resources/roms/`
- Modify: `pnpm-lock.yaml`, `.pnpmfile.cjs:1`, `tools/check-contract-types.mjs`,
  `packages/retroplug/scripts/run-native-tests.mjs`, `packages/retroplug/scripts/run-ui-tests.mjs`,
  `tools/bundle-native-test.mjs:37`, `packages/n8/ts/cli/n8Load.ts`, `packages/retroplug/test/cli/recorded-help.json`,
  `packages/retroplug/test-native/n8-session.test.ts` (one case),
  `packaging/licenses/README.txt`, `packaging/licenses/THIRD-PARTY-NOTICES.txt`, `.devcontainer/Dockerfile:173-174`,
  `packages/native/test/engine-graph/EngineJobs.test.cpp:20-21`, `packages/retroplug/test-native/render-cases.ts:5`,
  `packages/retroplug/test-ui/uiHarness.ts:150`, `packages/native/test/ui/UiRunner.cpp:293`, `tools/bliptoaster-pack.sh`
  (its header), `CMakeLists.txt:95-97`, `packages/native/CMakeLists.txt:2`

- [ ] **Step 1: The submodule.**

```bash
git rm packages/mesen
git diff --cached --stat
git config -f .gitmodules --get-regexp 'submodule\.packages/mesen' ; echo "exit=$?"
```

Expected: the staged diff shows `packages/mesen` deleted and `.gitmodules` modified (three lines gone); the last command
prints nothing and `exit=1`. If `git rm` refuses (the submodule's working tree has changes), stop and report; never
`-f`. Leave `.git/modules/packages/mesen` alone: it lives in the clone's common git directory and every worktree whose
branch still has the submodule (`feature/modularize` among them) uses it. Once this branch is merged and checked out
over an old tree, an untracked `packages/mesen/` folder may linger there; that is the user's to delete by hand (spec/06's
Build gotchas, task 6, says so).

- [ ] **Step 2: The workspace and the hook.** `packages/*` no longer matches a Mesen folder, so
  `pnpm-workspace.yaml` needs no edit. `.pnpmfile.cjs` line 1 becomes:

```js
// A workspace package (or a pack that lives in this tree, like the fixture packs) names the RetroPlug packages it uses in
```

  Then (the hook's checksum is in the lockfile, AGENTS.md):

```bash
pnpm install; echo "exit=$?"
git diff --stat pnpm-lock.yaml
grep -c 'packages/mesen\|@retroplug/mesen' pnpm-lock.yaml
```

Expected: `exit=0`; the lockfile diff drops the `packages/mesen` importer (and any package only Mesen used) and changes
`pnpmfileChecksum`; the count is `0`.

- [ ] **Step 3: The contract-types proof.** In `tools/check-contract-types.mjs`, lines 8-21 (from `// The halves, each
  read for its imports:` through the line that ends ``mesen/test/cli/ui.test.ts (it imports the `pack:` modules the CLI
  serves, which have no declarations here).``) become:

```js
// The halves, each read for its imports:
//   console-fixture/ts/{app,consoles,protocol}.ts, console-fixture/cart/ts/app.ts
//   ts-fixture/{ts/{app,ui,cli},render/ts/app,protocol/ts/{app,nodes,placer}}.ts
// A console pack's or a cart's ts/ is typechecked by its own repo's tools/ci.sh against an SDK, which retroplug-packs'
// packs-ci runs for every index entry; BlipToaster's by its repo's retroplug/tools/ci.sh. The protocol half's node API
// is proven here by ts-fixture/protocol. No half here imports a PACK_BUNDLED module (@retroplug/tracker/nes/*,
// ritAssets), but all.ts still checks every PACK_BUNDLED declaration, and approach C's tsc in build.yml's sdk-fixture
// job uses two of them (dsp/pack, tracker/nes/font) from a real half in CI.
// Not kept: ts-fixture/kinds/* (they import @retroplug/launchpad).
```

  and in `HALVES` delete the six entries `"packages/mesen/ts/app.ts"`, `"packages/mesen/ts/consoles.ts"`,
  `"packages/mesen/ts/enums.ts"`, `"packages/mesen/ts/index.ts"`, `"packages/mesen/ts/ui/index.ts"` and
  `"packages/mesen/test/cli/cli-labels.test.ts"`.

- [ ] **Step 4: The history filter.** `git rm tools/mesen-history-filter.sh` (a one-off; the Mesen repo's history is
  already split out).

- [ ] **Step 5: The ROMs and their define.**

```bash
git rm -r resources/roms
git ls-files resources
```

Expected: the second command prints nothing.
  - `packages/retroplug/scripts/run-native-tests.mjs`: delete the three lines from the comment that begins
    `// The in-repo resources dir` (it names `resources/roms/bliptoaster.nes`) through
    `const REPO_RESOURCES_DIR = join(REPO, "resources");`, and the define line
    `__REPO_RESOURCES_DIR__: JSON.stringify(REPO_RESOURCES_DIR),`.
  - `tools/bundle-native-test.mjs` line 37: delete `__REPO_RESOURCES_DIR__: JSON.stringify(RES),`.
  - `packages/retroplug/scripts/run-ui-tests.mjs` (part 1's task 19 already removed the BlipToaster copy): replace the
    LSDj staging (from `// Stage an LSDj ROM too when one is present (local or the sibling resources tree)` through the
    `for` loop's closing `}`) with:

```js
  // Stage an LSDj ROM too when the sibling resources tree has one: the LSDj-overlay test drops it; absent, that test
  // SKIPs. It's a large external asset, so this is best-effort. The tree comes through the same override the native
  // runner uses, so a fixture-less run (which is how the skip baseline is generated) can be simulated here too.
  const resourcesDir = process.env.RETROPLUG_RESOURCES_DIR || join(REPO, "../resources");
  const lsdj = join(resourcesDir, "roms/lsdj/lsdj9_4_2.gb");
  if (existsSync(lsdj)) copyFileSync(lsdj, join(romsDir, "lsdj9_4_2.gb"));
```

  - Confirm nothing reads the define any more:

```bash
git grep -n '__REPO_RESOURCES_DIR__\|REPO_RESOURCES_DIR'
```

Expected: nothing. A hit in a test file is a part 1 leftover: stop and report it.

- [ ] **Step 6: `n8-load` loses its default ROM.** Its default was `resources/roms/bliptoaster.nes`, a path into the
  ROMs this task deletes (it only ever worked from the repo root). No caller relies on it: at review time every
  `n8-load` invocation in this tree (`tools/`, `package.json`, `pico/`, `docs/`, `spec/`,
  `packages/retroplug/test-native/n8-session.test.ts`), in the dev packs' repos and in the hardware-lab notes passes a
  ROM path or a read-only option (`--info`, `--ls`, `--sniff`, `--put-file`, ...); the usage line
  `n8-load [options] [<rom.nes>]` stays true. Re-check this tree
  before editing (`git grep -n "n8-load" -- tools package.json pico packages`); a bare `n8-load`, or one with only
  `--srm`/`--serial`, is a caller to update in this commit (give it `build/bliptoaster.nes`'s path from its context),
  or to report if it is in another repo.

  First the failing test. In `packages/retroplug/test-native/n8-session.test.ts`, after the case
  `"n8-load boots a ROM with its battery through the menu, and the running cart answers as a game"`, add:

```ts
test("n8-load with no ROM and nothing to read refuses before it opens the cart, naming what it needs", () => {
  // Its old default, a ROM in this repo's resources folder, left with the NES ROMs, so a boot names its ROM.
  expect(() => n8Load()).toThrow("n8-load needs a ROM to boot");
  expect(() => n8Load("--srm", local("game.srm"))).toThrow("n8-load needs a ROM to boot");
});
```

  Run `pnpm test:native n8-session; echo "exit=$?"`: expect `exit=1` with this case failing (the tool tries to read
  `resources/roms/bliptoaster.nes`, or boots it, instead of refusing). Then, in `packages/n8/ts/cli/n8Load.ts`:
  - delete line 41, `const DEFAULT_ROM = "resources/roms/bliptoaster.nes";`;
  - the help line `"  <rom.nes>          upload this local ROM to usb-games/ and boot it (default:
    resources/roms/bliptoaster.nes)",` becomes `"  <rom.nes>          upload this local ROM to usb-games/ and boot
    it",`;
  - the `romPath` expression's last line `: positional(args) ?? (sdPath || readOnly ? undefined : DEFAULT_ROM);`
    becomes `: positional(args);`, and directly after the `const romPath = ...;` statement add:

```ts
    if (romPath === undefined && !sdPath && !readOnly && getFile == null && putFile == null && !isPatch)
      throw new Error("n8-load needs a ROM to boot: n8-load <rom.nes>, or --sd-path <path> for one on the card");
```

  - `packages/retroplug/test/cli/recorded-help.json`: in the `n8-load` entry's `help` string, delete the substring
    ` (default: resources/roms/bliptoaster.nes)`.

  Run `pnpm test:native n8-session; echo "exit=$?"` again: `exit=0`, every case passing. Add
  `packages/retroplug/test-native/n8-session.test.ts` to this task's commit.

- [ ] **Step 7: Comments that named the ROMs.**
  - `.devcontainer/Dockerfile` lines 173-174: `# --- cc65: 6502/NES toolchain (ca65/cc65/ld65) for building NES test ROMs
    such as bliptoaster` / ``# (resources/roms/bliptoaster.nes). The distro package (2.19-1, 2020) predates the `c_sp`
    C-stack-pointer`` become `# --- cc65: 6502/NES toolchain (ca65/cc65/ld65) for building NES test ROMs such as
    BlipToaster's` / ``# (its repo's `make all-mappers`). The distro package (2.19-1, 2020) predates the `c_sp`
    C-stack-pointer``.
  - `packages/native/test/engine-graph/EngineJobs.test.cpp` lines 20-21: `The ROMs are the` / `// repo's own
    (resources/roms), which render silence` becomes `The ROM is the` / `// repo's own (mGB, packages/mgb/rom), which
    renders silence` (keep the rest of the sentence).
  - `packages/retroplug/test-native/render-cases.ts` line 5: `The repo's own ROMs (resources/roms) render digital
    silence through the render library:` becomes `The repo's own ROM (mGB, packages/mgb/rom) renders digital silence
    through the render library:`.
  - `packages/retroplug/test-ui/uiHarness.ts` line 150: `/** The absolute resources/roms directory (so a test can drop
    a real, bootable ROM by path). */` becomes `/** The absolute staged ROMs directory (so a test can drop a real,
    bootable ROM by path). */`.
  - `packages/native/test/ui/UiRunner.cpp` line 293: `// The resources/roms directory (RETROPLUG_UI_TEST_ROMS, set by
    run-ui-tests.mjs) so a test can drop a` becomes `// The staged ROMs directory (RETROPLUG_UI_TEST_ROMS, set by
    run-ui-tests.mjs) so a test can drop a`.
  - `tools/bliptoaster-pack.sh` (`tools/sync-cli-to-bliptoaster.sh` still builds with it): its header, from
    `# Builds BlipToaster's RetroPlug pack from a checkout` through `# pack against the SDK its retroplug/sdk.json pins.`,
    becomes:

```bash
# Builds BlipToaster's RetroPlug pack from a checkout of its own (private) ROM repo, the pack in its retroplug/ folder,
# against the pack SDK this RetroPlug build stages, for the dev tool that loads the cart's pack beside a binary of this
# tree: tools/sync-cli-to-bliptoaster.sh. The pack carries the six ROMs in <rom dir>: by default <repo>/build, which
# `make all-mappers` fills. The repo's own CI builds the same pack against the SDK its retroplug/sdk.json pins.
```

- [ ] **Step 8: The licence bundle.**
  - `packaging/licenses/README.txt` lines 15-17 become:

```text
The RetroPlug binaries in this download contain no GPL-3.0 code. A console
beyond the Game Boy comes as a separate pack, which carries its own licence.
```

  - `packaging/licenses/THIRD-PARTY-NOTICES.txt` lines 7-10 become:

```text
The RetroPlug binaries in this distribution include the components below, each
under its own license, and no GPL-3.0 code: a console beyond the Game Boy is a
separate pack, which carries its own licence. The complete corresponding
source for this release, including all components below, is available at:
```

- [ ] **Step 9: The build-file comments that pointed into the submodule.**
  - `CMakeLists.txt` lines 95-97: `# quieted here instead - see retroplug_silence_dep_warnings below, plus the two` /
    `# vendored cores that need more than a flag (SameBoy: cmake/sameboy.cmake;` / `# Mesen:
    packages/mesen/deps/mesen/CMakeLists.txt).` become `# quieted here instead - see retroplug_silence_dep_warnings
    below, plus the vendored` / `# core that needs more than a flag (SameBoy: cmake/sameboy.cmake).`
  - `packages/native/CMakeLists.txt` line 2: `A console lives in its package (packages/sameboy, packages/mesen), the`
    becomes `A console lives in its package (packages/sameboy) or comes as a pack, the` (keep line 3).

- [ ] **Step 10: Reconfigure and verify.**

```bash
cmake -S . -B build; echo "exit=$?"
cmake --build build -j$(nproc); echo "exit=$?"
pnpm typecheck; echo "exit=$?"
pnpm check:boundaries; echo "exit=$?"
pnpm check:docs; echo "exit=$?"
pnpm test; echo "exit=$?"
pnpm test:native; echo "exit=$?"
pnpm test:ui; echo "exit=$?"
pnpm test:plugin; echo "exit=$?"
pnpm test:native:packs; echo "exit=$?"
pnpm test:ui:packs; echo "exit=$?"
pnpm test:cli-ts; echo "exit=$?"
pnpm test:cli-ts:packs; echo "exit=$?"
git grep -n 'packages/mesen' -- ':!docs' ':!spec' ':!*.md'
```

Expected: every `exit=0`; the grep prints nothing. The `[settings]` oracle (`SystemNode.test.cpp`, which globs
`packages/*/ts/*.ts`) no longer reads Mesen's enums; a case that fails there because a name is now declared nowhere is a
part 1 leftover: report it. If the configure trips on a cached path under `build/packages/mesen`, investigate (the
configure should never read it again) and report; never delete `build/`.

- [ ] **Step 11: Commit.**

```bash
git add .pnpmfile.cjs pnpm-lock.yaml tools/check-contract-types.mjs packages/retroplug/scripts/run-native-tests.mjs \
  packages/retroplug/scripts/run-ui-tests.mjs tools/bundle-native-test.mjs packages/n8/ts/cli/n8Load.ts \
  packages/retroplug/test/cli/recorded-help.json packaging/licenses/README.txt \
  packaging/licenses/THIRD-PARTY-NOTICES.txt .devcontainer/Dockerfile \
  packages/native/test/engine-graph/EngineJobs.test.cpp packages/retroplug/test-native/render-cases.ts \
  packages/retroplug/test-ui/uiHarness.ts packages/native/test/ui/UiRunner.cpp tools/bliptoaster-pack.sh \
  CMakeLists.txt packages/native/CMakeLists.txt packages/retroplug/test-native/n8-session.test.ts
git commit -m "mesen: the submodule leaves; RetroPlug names no pack" \
  -m "packages/mesen, its workspace importer, the in-repo NES and SMS ROMs, __REPO_RESOURCES_DIR__ and the history
filter go. Mesen is a pack of its own repo, tied to RetroPlug only by its entry in retroplug-packs. n8-load now names
the ROM it boots."
```

(The `git rm`s of `packages/mesen`, `.gitmodules`' section, `tools/mesen-history-filter.sh` and `resources/roms` are
already staged.)

---

### Task 8: No code or build file names Mesen

After tasks 2 to 7 the remaining hits are comments, two test-only literals, a test's scan exclusion and two code
identifiers the case-insensitive grep matches (part 1 already renamed the boundary fixtures' package to `console`, its
task 20). The non-test sources get the exact rewrites below; the test files (which part 1 also edited, so their lines
are only known at run time) follow the rule and the list after them.

**Files:** the ones the tables and lists below name.

- [ ] **Step 1: The non-test sources' comments.** Apply each row: copy only the text inside the pads, so the
  indentation stays exact (`␣` marks a leading space where the table shows one).

Each cell is one source line, shown as `` ␣text␣ `` (one pad space each side); `<br>` separates lines of one row.
Every new line is at most 120 columns and has no em dash (an old line's em dash becomes a colon or parentheses).

**packages/native/package.json**

| line | old | new |
|---|---|---|
| 5 | `...are packages of their own (sameboy, mesen, host-io, system); this tree...` | `...are packages of their own (sameboy, host-io, system); this tree...` (only `mesen, ` is dropped; the JSON string stays one line) |

**packages/core/ts/platform.ts**

| line | old | new |
|---|---|---|
| 6 | `` // "sameboy", "mesen"), because a console is a package that contributes its descriptor, and a closed union here would `` | `` // "sameboy", a pack's), because a console is a package that contributes its descriptor, and a closed union here would `` |

**packages/host-io/native/src/host/graph/HostIoNodes.hpp**

| line | old | new |
|---|---|---|
| 32 | `` // that places the package by hand calls it too, as it calls the console packages' (SameBoyNode.hpp, MesenNode.hpp). `` | `` // that places the package by hand calls it too, as it calls a console package's (SameBoyNode.hpp). `` |

**packages/n8-wire/native/src/n8wire/ExpansionVolume.hpp**

| lines | old | new |
|---|---|---|
| 3-7 | `` // The expansion-volume range rp.mesen.nes and rp.n8.nes share (docs/modular-graph-phase-f5a-design.md section 4): whole ``<br>`` // percent of unity, so the emulated NES's chip and a real cart's master-volume register are set from one range and a ``<br>`` // document sounds the same on either. One TS knob drives both nodes, and the two nodes' types are in two packages ``<br>`` // (`mesen` and `n8`), so the range lives where both of them can reach it and neither owns it. Only the cart's side ``<br>`` // rescales it (rp::n8::expansionVolumeRegister, in the n8 pack). `` | `` // The expansion-volume range a NES pack's system node and rp.n8.nes share (docs/modular-graph-phase-f5a-design.md ``<br>`` // section 4): whole percent of unity, so the emulated NES's chip and a real cart's master-volume register are set from ``<br>`` // one range and a document sounds the same on either. One TS knob drives both nodes, and the two nodes' types are in ``<br>`` // two packages (a NES pack and `n8`), so the range lives where both of them can reach it and neither owns it. Only the ``<br>`` // cart's side rescales it (rp::n8::expansionVolumeRegister, in the n8 pack). `` |

**packages/n8/native/src/n8/N8Node.cpp** (4 leading spaces)

| lines | old | new |
|---|---|---|
| 43-44 | `` ␣␣␣␣// rp.mesen.nes's two inputs the cart's FIFO is fed from, shaped as that node's are, so a source wired to one wires ``<br>`` ␣␣␣␣// to the other. `` | `` ␣␣␣␣// A NES pack's system node's two inputs the cart's FIFO is fed from, shaped as that node's are, so a source wired ``<br>`` ␣␣␣␣// to one wires to the other. `` |

**packages/n8/native/src/n8/N8Node.hpp**

| lines | old | new |
|---|---|---|
| 14-19 | `` //                      and `bytes` inputs as rp.mesen.nes, so a system's protocol nodes feed both by fan-out, pushed at ``<br>`` //                      the link with their frames, its MIDI then its bytes; a `connected` control output, 1 while the ``<br>`` //                      cart is attached and streaming (0 in a host with no cart, and while a job holds the link); the ``<br>`` //                      `expansionVolume` param, rescaled onto the cart's master-volume register; and the battery file ``<br>`` //                      and ROM as capability jobs (rp.system.sram/1, rp.system.rom/1) the link runs. No audio: the ``<br>`` //                      console makes it. `` | `` //                      and `bytes` inputs as a NES pack's system node, so a system's protocol nodes feed both by ``<br>`` //                      fan-out, pushed at the link with their frames, its MIDI then its bytes; a `connected` control ``<br>`` //                      output, 1 while the cart is attached and streaming (0 in a host with no cart, and while a job ``<br>`` //                      holds the link); the `expansionVolume` param, rescaled onto the cart's master-volume register; ``<br>`` //                      and the battery file and ROM as capability jobs (rp.system.sram/1, rp.system.rom/1) the link ``<br>`` //                      runs. No audio: the console makes it. `` |
| 25 | `` // n8wire/ExpansionVolume.hpp's, the one rp.mesen.nes declares its own param from. `` | `` // n8wire/ExpansionVolume.hpp's, the one a NES pack's system node declares its own param from. `` |

**packages/n8/ts/app.ts**

| line | old | new |
|---|---|---|
| 11 | `` // NES host-MIDI: routed MIDI to the core's MIDI input (to the always-attached N8 FIFO). A role on a Mesen NES, and `` | `` // NES host-MIDI: routed MIDI to the core's MIDI input (to the always-attached N8 FIFO). A role on a pack's NES, and `` |

**packages/native/src/host/engine/Engine.cpp**

| line | old | new |
|---|---|---|
| 934 (16 spaces) | `` // A Mesen core's press queue is applied whole at the next block's prepare, before the emulator polls `` | `` // A pack core's press queue is applied whole at the next block's prepare, before the emulator polls `` |
| 1489 (4 spaces) | `` return registry_.readSram(id);    // published copy: per block for Mesen, per savestate for SameBoy; never live `` | `` return registry_.readSram(id);    // published copy: per block for pack cores, per savestate for SameBoy; never live `` |

**packages/native/src/host/engine/Engine.hpp** (4 leading spaces)

| lines | old | new |
|---|---|---|
| 104-106 | `` // running plan's cores, so a host sample-rate change re-rates them in place (SameBoy GB_set_sample_rate, Mesen ``<br>`` // resampler). Safe to call with cores live only when the audio thread isn't draining: the plugin calls it from DPF's ``<br>`` // sampleRateChanged, which fires only while deactivated; the CLI, before any build. `` | `` // running plan's cores, so a host sample-rate change re-rates them in place (SameBoy GB_set_sample_rate, a pack ``<br>`` // core's resampler). Safe to call with cores live only when the audio thread isn't draining: the plugin calls it ``<br>`` // from DPF's sampleRateChanged, which fires only while deactivated; the CLI, before any build. `` |
| 301 | `` // Mesen boot, a live id, a full snapshot pool, no builder) is activate-failed on that node. A refused plan destroys `` | `` // core boot, a live id, a full snapshot pool, no builder) is activate-failed on that node. A refused plan destroys `` |

**packages/native/src/host/engine/OfflineJobs.hpp**

| lines | old | new |
|---|---|---|
| 74-76 | `` //   - Mesen's per-process home folder, under which each core's scratch paths (the SMS staged ROM, the GBA BIOS, the ``<br>`` //     NES SD card) are numbered per core by atomic counters rather than by system id, which every job's Engine starts ``<br>`` //     at 1; `` | `` //   - a console pack's per-process home folder, under which each core's scratch paths (the SMS staged ROM, the GBA ``<br>`` //     BIOS, the NES SD card) are numbered per core by atomic counters rather than by system id, which every job's ``<br>`` //     Engine starts at 1; `` |
| 77-78 | `` //   - Mesen's MessageManager, whose process-wide SimpleLock keeps its holder and count in atomics (two cores built on ``<br>`` //     two threads at once raced on them as plain members); `` | `` //   - its core's MessageManager, whose process-wide SimpleLock keeps its holder and count in atomics (two cores built ``<br>`` //     on two threads at once raced on them as plain members); `` |
| 79 | `` //   - Mesen's three lazily built process tables. The NES game database (GameDatabase, which every iNES load reaches) `` | `` //   - its three lazily built process tables. The NES game database (GameDatabase, which every iNES load reaches) `` |
| 85 | `` //     MesenShared.test.cpp's "[mesen-statics]" (the two flags red as plain bools under ThreadSanitizer); `` | `` //     that pack's own tests (the two flags red as plain bools under ThreadSanitizer); `` |
| 96-97 | `` // per runtime, and a RenderHost registers no class), and the thread-local state Mesen keeps (its notification dispatch ``<br>`` // buffers, which hold no reference past a send, and SimpleLock's thread id) is per thread by design. `` | `` // per runtime, and a RenderHost registers no class), and the thread-local state a console pack's core keeps (its ``<br>`` // notification dispatch buffers, which hold no reference past a send, and SimpleLock's thread id) is per thread by ``<br>`` // design. `` |

**packages/native/src/host/engine/SnapshotRegistry.cpp** (4 leading spaces)

| line | old | new |
|---|---|---|
| 57 | `` // carries per-core headroom: Mesen savestates grow within a session, and a SameBoy model switch `` | `` // carries per-core headroom: a pack core's savestates can grow within a session, and a SameBoy model switch `` |
| 72 | `` // SRAM region (Mesen's streamed format leaves stateRegions() empty) publishes its battery straight `` | `` // SRAM region (a pack core's streamed format can leave stateRegions() empty) publishes its battery straight `` |
| 132 | `` // Core-sourced SRAM (Mesen) EVERY block, like WRAM, straight off the live accessor: a memcpy, no allocation. It `` | `` // Core-sourced SRAM EVERY block, like WRAM, straight off the live accessor: a memcpy, no allocation. It `` |

**packages/native/src/host/engine/SnapshotRegistry.hpp** (4 leading spaces)

| line | old | new |
|---|---|---|
| 113 | `` // variable-size (Mesen) savestate stays tear-free in one publish and the slot can carry headroom `` | `` // variable-size savestate stays tear-free in one publish and the slot can carry headroom `` |

**packages/native/src/host/packs/PackDirs.hpp**

| lines | old | new |
|---|---|---|
| 32-33 | `` // The file a pack's native half named `name` (pack.json's halves.native) is, inside native/<platform>/: rp-mesen.so, ``<br>`` // rp-mesen.dylib, rp-mesen.dll. `` | `` // The file a pack's native half named `name` (pack.json's halves.native) is, inside native/<platform>/: <name>.so, ``<br>`` // <name>.dylib, <name>.dll. `` |

**packages/native/src/host/rpc/DebugRpcService.cpp**

| line | old | new |
|---|---|---|
| 80 (4 spaces) | `` dbg->drainEventsInto(rp::appendTo(events));  // events Mesen logged for the frame just rendered `` | `` dbg->drainEventsInto(rp::appendTo(events));  // events the core logged for the frame just rendered `` |
| 136 | the line `// Breakpoints + run-until-break` (em dash) `route through the Mesen NES debug target (null on SameBoy/GBA →` | `` // Breakpoints + run-until-break: route through a NES pack's debug target (null on SameBoy → `` |
| 166 | the line `// Execution trace + single-step` (em dash) `all route through the Mesen NES debug target (null on SameBoy/GBA →` | `` // Execution trace + single-step: all route through a NES pack's debug target (null on SameBoy → `` |
| 211-212 | the line `// Profiler + disassembler + call stack` (em dash) `all route through the Mesen NES debug target (null on` / `` // SameBoy/GBA → no-op/empty). `` | `` // Profiler + disassembler + call stack: all route through a NES pack's debug target (null on ``<br>`` // SameBoy → no-op/empty). `` |

**packages/native/src/host/rpc/DebugRpcService.hpp** (line 22 has no indent; the rest 4 spaces)

| line | old | new |
|---|---|---|
| 22 | `` // Most route through the system's rp::IDebugTarget (a Mesen NES target; null on SameBoy/GBA → `` | `` // Most route through the system's rp::IDebugTarget (a NES pack's debug target; null on SameBoy → `` |
| 30 | `` // getApuState/getPpuState/drainEvents need a Mesen NES debug target (empty on SameBoy/GBA); the CPU `` | `` // getApuState/getPpuState/drainEvents need a NES pack's debug target (empty on SameBoy); the CPU `` |
| 50 | `` // one is opted into with the "mesen" role's `fifo` profile. Zeroes on cores without a transport. `` | `` // one is opted into with a NES pack's core-config role's `fifo` profile. Zeroes on cores without a transport. `` |
| 55-56 | `` // Load a cc65 `.dbg` symbol file so profiler/disassembly output shows function names. Needs a Mesen ``<br>`` // NES debug target (false on SameBoy/GBA, a gone id, or read/parse failure). `` | `` // Load a cc65 `.dbg` symbol file so profiler/disassembly output shows function names. Needs a NES ``<br>`` // pack's debug target (false on SameBoy, a gone id, or read/parse failure). `` |
| 67 | `` // --- breakpoints / run-until-break (needs a Mesen NES debug target; false/empty on SameBoy/GBA) --- `` | `` // --- breakpoints / run-until-break (needs a NES pack's debug target; false/empty on SameBoy) --- `` |
| 69 | `` // write over [start,end] with an optional Mesen condition expression. runUntilBreak steps the core `` | `` // write over [start,end] with an optional condition expression. runUntilBreak steps the core `` |
| 76 | `` // usual, then ask what tripped: that makes a Mesen condition ("value > 15", "scanline < 240") a `` | `` // usual, then ask what tripped: that makes a condition ("value > 15", "scanline < 240") a `` |
| 81-82 | `` // --- execution trace + single-step (needs a Mesen NES debug target; empty/false on SameBoy/GBA) --- ``<br>`` // setTrace toggles Mesen's per-instruction trace logger; readTrace returns up to `count` most-recent `` | `` // --- execution trace + single-step (needs a NES pack's debug target; empty/false on SameBoy) --- ``<br>`` // setTrace toggles the core's per-instruction trace logger; readTrace returns up to `count` most-recent `` |
| 91 | `` // --- profiler + disassembler + call stack (needs a Mesen NES debug target; empty/false on else) --- `` | `` // --- profiler + disassembler + call stack (needs a NES pack's debug target; empty/false on else) --- `` |

**packages/native/src/host/rpc/EngineRpcService.cpp** (4 leading spaces)

| line | old | new |
|---|---|---|
| 379 | `` // Such a value is 0xFF instead, a byte no console's table names (SameBoy bounds it, each Mesen console's remap `` | `` // Such a value is 0xFF instead, a byte no console's table names (SameBoy bounds it, a console pack's remap `` |

**packages/retroplug/cli/reg-decode.ts** (2 leading spaces on 79, 117, 144, 166; 4 on 84, 149)

| line | old | new |
|---|---|---|
| 79 | `` // Direct-addressed (Mesen masks addr & 0xF003): $9xxx pulse1, $Axxx pulse2, $Bxxx saw; low 2 bits pick `` | `` // Direct-addressed (the NES core masks addr & 0xF003): $9xxx pulse1, $Axxx pulse2, $Bxxx saw; low 2 bits pick `` |
| 84 | `` // Mesen routes VRC6 audio via `switch(addr & 0xF003)`, so match on the masked address (mirrors like `` | `` // The NES core routes VRC6 audio via `switch(addr & 0xF003)`, so match on the masked address (mirrors like `` |
| 117 | `` // Latch+data. Mesen routes VRC7 writes via `switch(addr & 0xF038)`: $9010 selects the OPLL register, `` | `` // Latch+data. The NES core routes VRC7 writes via `switch(addr & 0xF038)`: $9010 selects the OPLL register, `` |
| 144 | `` // Latch+data (Mesen masks addr & 0xE000): $C000 selects the PSG register, $E000 writes it. `` | `` // Latch+data (the NES core masks addr & 0xE000): $C000 selects the PSG register, $E000 writes it. `` |
| 149 | `` // Mesen stores the full 8-bit register-select ($C000) and only writes ($E000) when it is <= 0x0F. `` | `` // The NES core stores the full 8-bit register-select ($C000) and only writes ($E000) when it is <= 0x0F. `` |
| 166 | `` // Latch+data with an auto-incrementing RAM pointer (Mesen masks addr & 0xF800): $F800 sets the pointer `` | `` // Latch+data with an auto-incrementing RAM pointer (the NES core masks addr & 0xF800): $F800 sets the pointer `` |

**packages/retroplug/cli/sdk-types.d.ts** (151 no indent; 186, 225, 240 one space; 355 to 631 three spaces)

| line | old | new |
|---|---|---|
| 151 | `` /** One Mesen event-viewer event (`drainEvents`): a register access / NMI / IRQ / DMA read. `frame` is `` | `` /** One NES event-viewer event (`drainEvents`): a register access / NMI / IRQ / DMA read. `frame` is `` |
| 186 | `` *  optional Mesen expression (e.g. "Y == 0"), empty for unconditional. */ `` | `` *  optional condition expression (e.g. "Y == 0"), empty for unconditional. */ `` |
| 225 | `` *  with `max` / `min` / `equals`, or supply a raw Mesen `condition` for anything else. A violation fails `` | `` *  with `max` / `min` / `equals`, or supply a raw debugger `condition` for anything else. A violation fails `` |
| 240 | `` *  `text` is the disassembly + register state Mesen logged for it. */ `` | `` *  `text` is the disassembly + register state the core logged for it. */ `` |
| 355 | `` *  call, oldest first, each stamped with its `frame`. Mesen retains only the frame in progress plus the `` | `` *  call, oldest first, each stamped with its `frame`. The core retains only the frame in progress plus the `` |
| 371 | `` *  be non-zero when the queue is bounded, which is opt-in: `setRoleConfig(id, "mesen", { fifo: `` | `` *  be non-zero when the queue is bounded, which is opt-in: `setRoleConfig(id, sys.core, { fifo: `` |
| 376 | `` *  Cumulative, so sample and subtract. Mesen's NES: `n8.dmcFetchesDuringDma`, `n8.cartReadsDuringDma` (spec/09). */ `` | `` *  Cumulative, so sample and subtract. E.g. a NES pack's `n8.dmcFetchesDuringDma`, `n8.cartReadsDuringDma` ``<br>`` *  (spec/09). */ `` |
| 394 | `` *  then ask what tripped, which is what makes a Mesen condition a CONTINUOUS invariant instead of `` | `` *  then ask what tripped, which is what makes a condition a CONTINUOUS invariant instead of `` |
| 567 | `` *  E.g. `setRoleConfig(id, "mesen", { region: "pal" })` switches a running NES to PAL; a construct-time edit `` | `` *  E.g. `setRoleConfig(id, sys.core, { region: "pal" })` switches a running NES to PAL; a construct-time edit `` |
| 570 | `` *  `sdRoot` is the construct-time "mesen" knob a ROM test tends to want: the host directory the `` | `` *  `sdRoot` is a NES pack's construct-time knob a ROM test tends to want: the host directory the `` |
| 631 | `` *  example sessions call it (packages/{mgb,mesen}/examples/export-*.ts), so a `` | `` *  example sessions call it (packages/mgb/examples/export-*.ts), so a `` |

(`sys.core` is a real field, `SystemView.core`; a core-config role's kind is the system's core.)

**packages/retroplug/cli/sdkSurfaceCheck.ts** (2 leading spaces)

| line | old | new |
|---|---|---|
| 377 | `` // The calls the Mesen cases moving out of RetroPlug make (the run-time twin is `` | `` // The calls a console pack's cases make, the ones that moved out of RetroPlug (the run-time twin is `` |

**packages/retroplug/cli/timeline.ts** (115 one space)

| line | old | new |
|---|---|---|
| 115 | `` *  `max` / `min` / `equals`, or pass a raw Mesen `condition` for anything those don't cover. `` | `` *  `max` / `min` / `equals`, or pass a raw debugger `condition` for anything those don't cover. `` |
| 133 | `` /** The Mesen expression that means "this invariant was VIOLATED": the watchpoint fires on the bad `` | `` /** The debugger condition that means "this invariant was VIOLATED": the watchpoint fires on the bad `` |

**packages/retroplug/ui/App.tsx** (2 leading spaces)

| lines | old | new |
|---|---|---|
| 137-139 | `` // "Expansion Volume" knob drives Mesen's expansion channels, and the driven cart's node carries the same value as its ``<br>`` // own `expansionVolume` param, which the node sends to the cart's master-volume register (and again on every ``<br>`` // reconnect). The graph does that; the UI pushes nothing. `` | `` // "Expansion Volume" knob drives the core's expansion channels, and the driven cart's node carries the same value as ``<br>`` // its own `expansionVolume` param, which the node sends to the cart's master-volume register (and again on every ``<br>`` // reconnect). The graph does that; the UI pushes nothing. `` |

**packages/retroplug/ui/screens/menu/menuDefs.ts** (2 leading spaces)

| line | old | new |
|---|---|---|
| 470 | `` // config: the SameBoy display group and the Mesen per-platform knobs, in the product order their packages sit in. `` | `` // config: the SameBoy display group and a pack's per-platform knobs, in the product order their packages sit in. `` |

**packages/ui/ts/contribution.ts** (2 leading spaces)

| line | old | new |
|---|---|---|
| 165 | `` /** The role kind whose config holds `key` ("sameboy", "mesen", "lsdj-sync"). */ `` | `` /** The role kind whose config holds `key` ("sameboy", "lsdj-sync"). */ `` |

**packages/retroplug/src/packs/needs.ts**

| line | old | new |
|---|---|---|
| 110 | `` /** A need as a placeholder's card says it: "Needs the Mesen pack", "Mesen 1.2 needs updating for this RetroPlug". */ `` | `` /** A need as a placeholder's card says it: "Needs the risa pack", "risa 1.2 needs updating for this RetroPlug". */ `` |

(A JSDoc example; the real strings come from `need.pack.name`, and no test asserts this text.)

**packages/retroplug/src/backend.ts** (349, 420 two spaces; 351 to 411 three; 709, 750 one; 675 none)

| line | old | new |
|---|---|---|
| 349 | `` /** Drain the register/DMA/NMI/IRQ events Mesen's event viewer logged ($4000-$4013 APU regs, `` | `` /** Drain the register/DMA/NMI/IRQ events the core's event viewer logged ($4000-$4013 APU regs, `` |
| 351 | `` *  with its `frame`. Mesen retains only the frame in progress plus the previous one, so poll at least `` | `` *  with its `frame`. The core retains only the frame in progress plus the previous one, so poll at least `` |
| 371 | `` *  garbled output. It can only be non-zero when the queue is bounded, which is opt-in: the `mesen` `` | `` *  garbled output. It can only be non-zero when the queue is bounded, which is opt-in: a NES pack's core-config `` |
| 377 | `` *  Cumulative, so sample and subtract. Mesen's NES: `n8.dmcFetchesDuringDma`, `n8.cartReadsDuringDma` (spec/09). */ `` | `` *  Cumulative, so sample and subtract. E.g. a NES pack's `n8.dmcFetchesDuringDma`, `n8.cartReadsDuringDma` ``<br>`` *  (spec/09). */ `` |
| 400 | `` *  execute/read/write watch over `[start,end]` with an optional Mesen condition expression. Returns `` | `` *  execute/read/write watch over `[start,end]` with an optional condition expression. Returns `` |
| 411 | `` *  tripped. That turns a Mesen condition (`value > 15`, `scanline < 240`) into a CONTINUOUS invariant `` | `` *  tripped. That turns a condition (`value > 15`, `scanline < 240`) into a CONTINUOUS invariant `` |
| 420 | `` /** Toggle Mesen's per-instruction execution trace logger. Returns false when the id is gone or the `` | `` /** Toggle the core's per-instruction execution trace logger. Returns false when the id is gone or the `` |
| 675 | the line `/** One Mesen event-viewer event (`drainEvents`)` (em dash) `a register access / NMI / IRQ / DMA read. `frame` is the` | `` /** One NES event-viewer event (`drainEvents`): a register access / NMI / IRQ / DMA read. `frame` is the `` |
| 709 | `` *  `text` is the formatted disassembly + register state Mesen logged for it. */ `` | `` *  `text` is the formatted disassembly + register state the core logged for it. */ `` |
| 750 | `` *  range). `end` defaults to `start` (single address); `condition` is an optional Mesen expression `` | `` *  range). `end` defaults to `start` (single address); `condition` is an optional condition expression `` |

(Line 372, ``role's `fifo` profile defaults to "instant"...``, stays and continues the new line 371.)

**packages/retroplug/src/contributions/consoleRegistries.ts** (1 leading space)

| line | old | new |
|---|---|---|
| 37 | `` *  beside Mesen's NES) waits for the pack's consoles, and src/consoles.ts lists only the carts whose platform is `` | `` *  beside a pack's NES) waits for the pack's consoles, and src/consoles.ts lists only the carts whose platform is `` |

**packages/retroplug/src/graph/buildGraph.ts** (101, 175 two spaces; 167, 194 one)

| line | old | new |
|---|---|---|
| 101 | `` /** The config of the system's core-config role, the one whose kind is its core (`sameboy` or `mesen`, the role each `` | `` /** The config of the system's core-config role, the one whose kind is its core (`sameboy` or a pack's, the role each `` |
| 167 | `` *  (`realCartOptOut`: a NES's `driveRealCart`, mesen's Mesen role) is not `false`. An absent value drives `` | `` *  (`realCartOptOut`: a NES's `driveRealCart`, in its pack's core-config role) is not `false`. An absent value drives `` |
| 175 | `` // A platform with no cart has nothing to opt out of, so it drives one (a GBA's mesen config keeps the NES's field). `` | `` // A platform with no cart has nothing to opt out of, so it drives one (a GBA's core config keeps the NES's field). `` |
| 194 | `` *  core-config role's config as `coreConfig` (a SystemView's is roleConfig(roles, "mesen")). */ `` | `` *  core-config role's config as `coreConfig` (a SystemView's is roleConfig(roles, core)). */ `` |
| 204 | `` // core config, under the names and in the labels the role config spells them (the sameboy and mesen packages' role `` | `` // core config, under the names and in the labels the role config spells them (the sameboy package's and a pack's role `` |
| 206 | `` // SameBoyNode.cpp and MesenNode.cpp), and the params it takes from the system. A value the node would refuse (another `` | `` // SameBoyNode.cpp and a pack's own), and the params it takes from the system. A value the node would refuse (another `` |

**packages/retroplug/src/graph/directGraph.ts** (130 two spaces, 131 three)

| lines | old | new |
|---|---|---|
| 130-131 | `` /** Edit system `id`'s core config as the stores' core-config role spells it (`sameboy` or `mesen`, ``<br>`` *  the sameboy and mesen packages: an `` | `` /** Edit system `id`'s core config as the stores' core-config role spells it (`sameboy` or a pack's, ``<br>`` *  the sameboy package or that pack: an `` |

**packages/retroplug/src/graph/systemResources.ts** (continuations one space)

| lines | old | new |
|---|---|---|
| 54-55 | `` /** The ROM's name: the file's stem, or an embedded ROM's marker (`"mgb"`). Mesen stages a Master System or Game Gear ``<br>`` *  ROM as a file and takes its battery stem from that name; every other console only needs a name that is its own. */ `` | `` /** The ROM's name: the file's stem, or an embedded ROM's marker (`"mgb"`). An SMS pack's core may stage a Master ``<br>`` *  System or Game Gear ROM as a file and take its battery stem from that name; any other core only needs a name that ``<br>`` *  is its own. */ `` |

**packages/retroplug/src/settingsEnums.ts**

| line | old | new |
|---|---|---|
| 8 | `` // @retroplug/sameboy's, the Mesen ones @retroplug/mesen's, the LSDj ones @retroplug/lsdj's, MIDI routing's are `` | `` // @retroplug/sameboy's, a console pack's its pack's, the LSDj ones @retroplug/lsdj's, MIDI routing's are `` |

**packages/retroplug/src/systemSettings.ts**

| line | old | new |
|---|---|---|
| 3 | `` // (@retroplug/sameboy, @retroplug/mesen); LSDj etc. are feature roles. ("Common" here = common to all cores; not to be `` | `` // (@retroplug/sameboy, or a pack's); LSDj etc. are feature roles. ("Common" here = common to all cores; not to be `` |

**packages/retroplug/src/systemsStore.ts**

| line | old | new |
|---|---|---|
| 119 | `` // GB_save_battery_size, Mesen via the NesSaveRam region), so any non-empty all-zero buffer blanks the SRAM. `` | `` // GB_save_battery_size, a NES pack's core via its save-RAM region), so any non-empty all-zero buffer blanks the SRAM. `` |

**packages/retroplug/src/tracker/liveSav.ts** (1 leading space)

| line | old | new |
|---|---|---|
| 256 | `` *  The image is rebuilt from a battery SNAPSHOT (republished every block on Mesen, but still a moment old `` | `` *  The image is rebuilt from a battery SNAPSHOT (republished every block for a pack's core, but still a moment old `` |

**packages/sameboy/native/src/system/sameboy/SameBoySystem.cpp** (4 leading spaces)

| line | old | new |
|---|---|---|
| 613 | `` // press this core took, as a Mesen console answers for a byte outside its table, so it takes no slot, adds no `` | `` // press this core took, as a console pack's core answers for a byte outside its table, so it takes no slot, adds no `` |

**packages/sameboy/native/src/system/sameboy/SameBoySystem.hpp** (4 leading spaces)

| line | old | new |
|---|---|---|
| 58 | `` // so the entry that stands for a button is the last one naming it. A test seam of the shape MesenNesSystem's is: `` | `` // so the entry that stands for a button is the last one naming it. A test seam of the shape a NES pack's has: `` |

**packages/system/native/src/system/InputCapacity.hpp**

| line | old | new |
|---|---|---|
| 36 | `` // A Mesen core's press queue holds one transition a button: it applies the whole queue before the emulator polls its `` | `` // A pack core's press queue holds one transition a button: it applies the whole queue before the emulator polls its `` |

(Line 42 is code: step 2.)

**packages/system/native/src/system/MemoryType.hpp**

| lines | old | new |
|---|---|---|
| 12-14 | `` // Lives in the `rp` namespace so the type doesn't collide with Mesen's ``<br>`` // global `enum class MemoryType` in TUs that pull in both ``<br>`` // (MesenNesSystem.cpp / MesenGbaSystem.cpp). `` | `` // Lives in the `rp` namespace so the type doesn't collide with a pack core's ``<br>`` // global `enum class MemoryType` in TUs that pull in both (a NES or GBA ``<br>`` // pack's system sources). `` |
| 18 | `` //   MemoryType     SameBoy (GB)     NES (Mesen)        GBA (Mesen)          SMS/GG (Mesen) `` | `` //   MemoryType     SameBoy (GB)     NES (pack core)    GBA (pack core)      SMS/GG (pack core) `` |
| 39 | `` // Mesen exposes two more SMS regions with no tag here: SmsBootRom and the VDP's `` | `` // An SMS pack's core exposes two more SMS regions with no tag here: SmsBootRom and the VDP's `` |

**packages/system/native/src/system/DebugTarget.hpp** (385: 4 leading spaces)

| line | old | new |
|---|---|---|
| 40 | `` // disassembly + register state Mesen logged for that instruction. `` | `` // disassembly + register state the core logged for that instruction. `` |
| 55 | `` // single address (== start). `condition` is an optional Mesen expression `` | `` // single address (== start). `condition` is an optional condition expression `` |
| 75 | `` // runUntilBreak. Mesen's headless driver does not block on a break - it records it and returns - so `` | `` // runUntilBreak. A NES pack's headless driver does not block on a break - it records it and returns - so `` |
| 107 | `` // Mesen's ApuState (packages/mesen/deps/mesen/Core/NES/NesTypes.h). The raw $4000-$4013 APU `` | `` // the ApuState a NES pack's core keeps. The raw $4000-$4013 APU `` |
| 185 | `` // convention (pulse1/pulse2), not Mesen's Square1/Square2. `` | `` // convention (pulse1/pulse2), not the core's Square1/Square2. `` |
| 242 | `` // subset of Mesen's NesPpuState (packages/mesen/deps/mesen/Core/NES/NesTypes.h). `scanline` `` | `` // subset of a NES pack core's NesPpuState. `scanline` `` |
| 269-270 | `` // One Mesen event-viewer event (a register read/write, NMI, IRQ, DMA read, ``<br>`` // etc.). Mesen's event manager logs these per PPU frame and retains only the `` | `` // One NES event-viewer event (a register read/write, NMI, IRQ, DMA read, ``<br>`` // etc.). The core's event manager logs these per PPU frame and retains only the `` |
| 295 | `` // Implemented by the Mesen backends on top of Mesen's debugger; SameBoy has `` | `` // Implemented by a NES pack's backend on top of its core's debugger; SameBoy has `` |
| 304 | `` // harness's single thread). Mesen's DebugBreakHelper no-ops there, so there is `` | `` // harness's single thread). A NES pack's break helper no-ops there, so there is `` |
| 385 | `` // Drain the events Mesen's event viewer logged (register reads/writes to `` | `` // Drain the events the core's event viewer logged (register reads/writes to `` |

**packages/system/native/src/system/SystemBase.hpp** (58 no indent; 420-421 five spaces; the rest four)

| lines | old | new |
|---|---|---|
| 58 | `` // MesenNesSystem (NES), MesenGbaSystem, MesenSmsSystem. `` | `` // and each console pack's own. `` |
| 219 | `` // not implement it; SameBoy + both Mesen systems override. `` | `` // not implement it; SameBoy + a console pack's systems override. `` |
| 243 | `` // cleanly); SameBoySystem / MesenNesSystem / MesenGbaSystem override. `` | `` // cleanly); SameBoySystem and a console pack's systems override. `` |
| 260-263 | `` // SameBoy implements all of these. So do the Mesen NES and GBA backends, over ``<br>`` // Mesen's own debugger. SMS is the one partial backend: registers, PC and the ``<br>`` // side-effect-free readCpuByte, but no stepInstruction() `` (em dash) `` it keeps the ``<br>`` // unsupported default (0). `` | `` // SameBoy implements all of these. A console pack's backend may too, over its ``<br>`` // core's own debugger; one that serves only part (registers, PC and the ``<br>`` // side-effect-free readCpuByte, but no stepInstruction()) keeps the ``<br>`` // unsupported default (0) for the rest. `` |
| 293 | `` // it. The Mesen backends route it through the memory manager's debug write. `` | `` // it. A pack's backend may route it through its core's debug write. `` |
| 348-349 | `` // Returns nullptr when the backend has no debugger (SameBoy). The Mesen ``<br>`` // backends return a live session. One capability object rather than a `` | `` // Returns nullptr when the backend has no debugger (SameBoy). A NES ``<br>`` // pack's backend returns a live session. One capability object rather than a `` |
| 363 | `` // publish (Mesen savestates are variable-size). `` | `` // publish (a pack core's savestates may be variable-size). `` |
| 403-404 | `` // hold (0 if state snapshots aren't enabled). An external shadow buffer `` (em dash) `` the ``<br>`` // SnapshotRegistry `` (em dash) `` sizes its own slot to this so neither a variable-size (Mesen) savestate nor a `` | `` // hold (0 if state snapshots aren't enabled). An external shadow buffer (the ``<br>`` // SnapshotRegistry) sizes its own slot to this so neither a variable-size savestate nor a `` |
| 420-421 | `` *  the top if one was supplied. The Mesen backends end onActivate with exactly this, so it lives here ``<br>`` *  rather than three times over; SameBoy seeds its own battery and restores its state inline. A `` | `` *  the top if one was supplied. A console pack's backends can end onActivate with exactly this, so it lives ``<br>`` *  here rather than once per backend; SameBoy seeds its own battery and restores its state inline. A `` |
| 441 | `` // SameBoySystem (with region offsets) and the Mesen systems (full state, `` | `` // SameBoySystem (with region offsets) and a console pack's systems (full state, `` |
| 445 | `` // current one: Mesen adds headroom because its savestates grow within a session, SameBoy because a `` | `` // current one: a pack's core adds headroom when its savestates grow within a session, SameBoy because a `` |

**packages/system/native/src/system/SystemBuild.hpp** (4 leading spaces)

| line | old | new |
|---|---|---|
| 53 | `` // SameBoyConfig, a MesenNesConfig): the node holds the config for the duration of the call. `build` null is a `` | `` // SameBoyConfig, or a pack's own): the node holds the config for the duration of the call. `build` null is a `` |

**packages/system/native/src/system/SystemNode.hpp**

| line | old | new |
|---|---|---|
| 46 | `` // (packages/sameboy/ts/enums.ts, packages/mesen/ts/enums.ts), which is the name of its C++ enumerator with the first `` | `` // (packages/sameboy/ts/enums.ts, or a pack's own), which is the name of its C++ enumerator with the first `` |

**packages/system/native/src/util/Determinism.hpp**

| lines | old | new |
|---|---|---|
| 5-6 | `` // reset), Mesen NES RAM powers on as all zeros (NesConfig defaults to Random), and the SMS/GG VDP starts ``<br>`` // at scanline 0 (SmsConfig::RandomizeVdpStartScanline, a field RetroPlug adds to the vendored Mesen). `` | `` // reset), a NES pack's RAM powers on as all zeros (its NesConfig defaults to Random), and an SMS/GG pack's VDP ``<br>`` // starts at scanline 0 (SmsConfig::RandomizeVdpStartScanline, a field that pack adds to its vendored core). `` |

**packages/testing/native/src/LinkRomModel.hpp** (the SDK's test-helper library)

| lines | old | new |
|---|---|---|
| 6-7 | `` // other side is the Mesen package's (system/mesen/roles/NesN8FifoRole.hpp), so the model lives here, in the test helper ``<br>`` // library, and both test binaries link it: the N8 pack's and the Mesen package's. `` | `` // other side is a NES pack's FIFO role, so the model lives here, in the test helper library, where both test binaries ``<br>`` // can link it: the N8 pack's and a NES pack's. `` |

**packages/testing/native/src/testing/SettingsOracle.hpp**

| line | old | new |
|---|---|---|
| 10 | `` // "packages/mesen/ts/app.ts" or "src/systemSettings.ts" names the one listed source whose path, relative to the root, `` | `` // "packages/sameboy/ts/app.ts" or "src/systemSettings.ts" names the one listed source whose path, relative to the root, `` |

`packages/retroplug/testing/mockBackend.ts` is part 1's (its tasks 1 and 21), and `projectConfig.ts`'s frozen lines stay.

- [ ] **Step 2: Two code identifiers the grep matches.**
  - `packages/system/native/src/system/InputCapacity.hpp` line 42:
    `static_assert(kPressInput >= 256, "a Mesen press queue must cover every button value");` becomes
    `static_assert(kPressInput >= 256, "a console core's press queue must cover every button value");`
  - `packages/n8/native/src/n8/N8Node.cpp`: the member `volumeSent` (lines 63, 144, 169 and 171) becomes `sentVolume`
    (a case-insensitive `mesen` matches `volumeSent`); four edits, no other change.

- [ ] **Step 3: The build files' remaining comments.**
  - `cmake/toolchains/aarch64-cortex-a53.cmake` line 32: `the A53 in-order pipeline (esp. the SameBoy/Mesen cores)`
    becomes `the A53 in-order pipeline (esp. the emulator cores)`.
  - `packages/native/cmake/plugin.cmake` line 141: `# retroplug-plugin-packs: the VST3 on the plugin list (the same
    list, loading Mesen as a pack), which` becomes `# retroplug-plugin-packs: the VST3 on the plugin list (the same
    list, loading its consoles as packs), which` (line 142 unchanged).
  - `packages/native/cmake/tests.cmake` lines 7-12: `Eighteen Catch2 binaries` becomes `Seventeen Catch2 binaries`, and
    `the seven the packages declare (retroplug-sameboy-test and` / `# retroplug-mesen-test in the console packages,
    retroplug-midi-test,` becomes `the six the packages declare (retroplug-sameboy-test in` / `# the console package,
    retroplug-midi-test,` (rewrap the paragraph at 120 columns; nothing else changes). Lines 95-97: `# own audio cases
    are theirs (retroplug-sameboy-test, retroplug-mesen-test): a case that builds its core directly needs` becomes
    `# own audio cases are theirs (retroplug-sameboy-test, and a console pack's own binary in its repo): a case that
    builds its core directly needs` (rewrapped).
  - `packages/n8/native/CMakeLists.txt` lines 4-7 become:

```cmake
# (n8/desktop/). BlipToaster's reliable link (transport/N8ReliableLink.hpp) comes from the n8-wire package, which this
# pack declares: N8Link speaks it to the cart, and a NES pack's emulated cart FIFO speaks it from the cart's side.
# Added by retroplug_package(n8) (cmake/packages.cmake). Like any pack, it depends on the node SDK and on the wire it
# shares with a NES pack, and on nothing of the shell; nothing here links a packages/native target.
```

  - `packages/n8-wire/native/CMakeLists.txt` lines 4-8 become:

```cmake
# time, the Pico box's cart link (pico/n8-host's BoxCartLink) in its main loop's microseconds, a NES pack's emulated
# FIFO in emulated CPU time - and the expansion-volume range the emulated chip and the cart's master-volume register
# are both set from. Added by retroplug_package(n8-wire) (cmake/packages.cmake), and published in the pack SDK: `n8`
# lists it and a NES pack built against the SDK does, and neither lists the other, so the console and the cartridge
# meet at a package that is nobody's own.
```

  - `packages/testing/native/CMakeLists.txt` lines 9-11: `# both halves' test binaries (the N8 pack's and the Mesen
    package's), and a test that wants nothing else links this` becomes `# both halves' test binaries (the N8 pack's
    here, and a NES pack's through the SDK), and a test that wants nothing else links this`.

- [ ] **Step 4: Two test files with code that names Mesen** (left to this part by part 1).
  - `packages/native/test/packs/BoundaryRules.test.cpp`: line 37 `// The folders scanned: every
    packages/<name>/native/src but Mesen's, the shell's src, and its hosts.` becomes `// The folders scanned: every
    packages/<name>/native/src, the shell's src, and its hosts.`; line 42 `if (package.path().filename() != "mesen" &&
    fs::is_directory(src)) roots.push_back(src);` becomes `if (fs::is_directory(src)) roots.push_back(src);`; and in the
    header comment (line 7) drop the clause that names Mesen as the one package left out (keep the rest).
  - `packages/native/test/packs/PackState.test.cpp` lines 84 and 91: the opaque pack id `"mesen"` becomes
    `"consolefix"` (both places, the same case).

- [ ] **Step 5: The test files' comments.** List what is left:

```bash
git grep -l -i mesen -- packages tools .github cmake CMakeLists.txt package.json build.sh build.bat test.bat \
  .devcontainer packaging ':!*.md' ':!packages/retroplug/src/projectConfig.ts' \
  ':!packages/retroplug/test/source-literals/no-cart-literals.test.ts' \
  ':!packages/retroplug/test/source-literals/fixtures' ':!packages/retroplug/test/project/migrate-*.test.ts'
```

  For each file listed, reword every comment line that names Mesen by this rule, reading the whole comment first:
  - "Mesen's consoles / cases ... in the Mesen repo" (a pointer to where a NES case lives) becomes "a NES pack's repo"
    or "the console packs' own repos";
  - Mesen cited as the example of a core's behaviour (variable savestates, per-block SRAM, process statics, a press
    queue, a resampler) becomes "a console pack's core" or "a NES pack's core";
  - `rp.mesen.nes` as the node the N8 cart mirrors becomes "a NES pack's system node";
  - a path inside `packages/mesen/` is dropped (or becomes "a NES pack's ...");
  - an opaque test string `"mesen"` (a pack id, or a role kind used only as "some other role") becomes `"consolefix"`,
    and in the same case its display name `"Mesen"` becomes `"Console Fixture"` and its URL `.../mesen` becomes
    `.../consolefix`; every expected string or row the case derives from them changes with them (for one,
    `test/cli/pack-tool.test.ts`' listing row `mesen  0.1.0    installed ...` and `test/packs/pack-settings.test.ts`'
    `Mesen 0.1.0 - loaded`), keeping the columns' alignment the code under test produces (run the file and read its
    output if the padding is in doubt);
  - `MesenNode.cpp is the model` (console-fixture's sources) becomes `a console package's node source is the model`.
  At the time of writing this list holds (part 1 will have changed some):
  `packages/native/test/engine-graph/{Capabilities,EngineGraph,EngineJobs,SystemNode}.test.cpp`,
  `packages/native/test/engine-graph/GraphDocs.hpp`, `packages/native/test/audio/EngineSampleRate.test.cpp`,
  `packages/native/test/packs/console-fixture/{ConsoleFixture.cpp,ConsoleFixture.hpp,FixtureCart.hpp,README.md,
  ts/app.ts,tracker/ts/ui/index.ts}`, `packages/n8/native/test/N8ReliableLink.test.cpp`,
  `packages/native/node/test/emu-ops.mjs`, `tools/fixtures/ts-harness-sdk/tests/surface-3b.test.ts`, and the
  comment-only files under `packages/retroplug/test-native/` and `packages/retroplug/test-ui/` the command lists.
  Re-run the command until it prints nothing.

- [ ] **Step 6: Verify.**

```bash
cmake -S . -B build; echo "exit=$?"
cmake --build build -j$(nproc); echo "exit=$?"
pnpm typecheck; echo "exit=$?"
pnpm test; echo "exit=$?"
pnpm test:native; echo "exit=$?"
pnpm test:ui; echo "exit=$?"
pnpm test:plugin; echo "exit=$?"
pnpm test:n8; echo "exit=$?"
```

Expected: every `exit=0` (`test:n8` covers the `sentVolume` rename; `test:plugin` holds `BoundaryRules` and
`PackState`).

- [ ] **Step 7: Commit.** Stage every file steps 1 to 5 touched, by name (`git status --short` lists them), then:

```bash
git commit -m "chore: no code or build file names Mesen but the departed-console guard and the frozen migration table" \
  -m "Comments that cited Mesen as an example now say a console pack's core or a NES pack; the boundary scan has no
exclusion left; N8Node's volumeSent is sentVolume."
```

---

### Task 9: The gates

- [ ] **Step 1: The full local suites, from a fresh configure of the same build tree.**

```bash
cmake -S . -B build; echo "exit=$?"
cmake --build build -j$(nproc); echo "exit=$?"
pnpm typecheck; echo "exit=$?"
pnpm check:boundaries; echo "exit=$?"
pnpm check:docs; echo "exit=$?"
pnpm test; echo "exit=$?"
pnpm test:native; echo "exit=$?"
pnpm test:ui; echo "exit=$?"
pnpm test:plugin; echo "exit=$?"
pnpm test:native:packs; echo "exit=$?"
pnpm test:ui:packs; echo "exit=$?"
pnpm test:cli-ts; echo "exit=$?"
pnpm test:cli-ts:packs; echo "exit=$?"
pnpm sdl:smoke; echo "exit=$?"
```

Expected: `exit=0` fourteen times.

- [ ] **Step 2: The SDK proof, out of tree, on this tip.**

```bash
cmake --build build --target retroplug-sdk -j$(nproc); echo "exit=$?"
RETROPLUG_SDK_ARCHIVE="$PWD/build/sdk/retroplug-sdk-linux-x64.tar.gz" \
  templates/pack/tools/fetch-sdk.sh .superpowers/mesen-extraction/sdk linux-x64; echo "exit=$?"
packages/native/test/packs/console-fixture/tools/ci.sh .superpowers/mesen-extraction/sdk \
  .superpowers/mesen-extraction/consolefix-build; echo "exit=$?"
```

Expected: `exit=0` three times, the last after `ci: passed (linux-x64)`.

- [ ] **Step 3: The grep gate.** "Code, build files and CI" is every tracked file but Markdown, `docs/`, `spec/` and
  `.claude/` (the skills are docs):

```bash
git grep -l -i mesen -- . ':(exclude)*.md' ':(exclude)docs' ':(exclude)spec' ':(exclude).claude'
```

Expected output: only files from this list (a migration test whose frozen inputs part 1 moved wholly to `stubnes`
drops out of it):

```text
packages/retroplug/src/projectConfig.ts
packages/retroplug/test/project/migrate-core.test.ts
packages/retroplug/test/project/migrate-core-unclaimed.test.ts
packages/retroplug/test/project/migrate-role-rename.test.ts
packages/retroplug/test/project/migrate-string-enums.test.ts
packages/retroplug/test/project/migrate-v3-frozen.test.ts
packages/retroplug/test/source-literals/fixtures/literals/packages/retroplug/src/tables.ts
packages/retroplug/test/source-literals/no-cart-literals.test.ts
```

Then check the lines themselves:

```bash
git grep -n -i mesen -- packages/retroplug/src/projectConfig.ts
git grep -n -i mesen -- packages/retroplug/test/project packages/retroplug/test/source-literals
```

Expected: the first prints exactly the four frozen lines (`const V1_CORES: Record<string, string> = { gb: "sameboy",
nes: "mesen", gba: "mesen" };`, added by part 1's v1 fix 808cde689, `const V3_MESEN_REGIONS = ...`,
`const V3_MESEN_CHANNEL_EXPORTS = ...`, `  mesen: { region: V3_MESEN_REGIONS, channelExportMode:
V3_MESEN_CHANNEL_EXPORTS },`); in the second every hit is one of the allowed kinds below. The allowed exceptions, each
legitimately historical or a guard, and nothing else:

| File | What may name Mesen there |
|---|---|
| `packages/retroplug/src/projectConfig.ts` | the frozen `V1_CORES` line and the three frozen `V3_ROLE_ENUMS` lines above (design section 1: literal history the v1 to v2 and v2 to v3 steps need) |
| `packages/retroplug/test/source-literals/no-cart-literals.test.ts` | the departed-console freeze part 1 added (`DEPARTED_CONSOLES`: `mesen`, `rp.mesen.*`, and the `nes` / `.nes` it guards beside them), the `FROZEN_MIGRATION_KEYS` row `{ file: "packages/retroplug/src/projectConfig.ts", value: "mesen" }`, and the scanner self-test's expected row `{ file: "packages/retroplug/src/tables.ts", value: "mesen" }` |
| `packages/retroplug/test/source-literals/fixtures/literals/packages/retroplug/src/tables.ts` | its `nes: "mesen",` line: the literal the scanner self-test must find |
| `packages/retroplug/test/project/migrate-{core,core-unclaimed,role-rename,string-enums,v3-frozen}.test.ts` | a frozen project's input (a v1 to v3 `core: "mesen"` or `kind: "mesen"`), the `core: "mesen"` a v1 system is backfilled to (from the frozen `V1_CORES`), a read of `V3_ROLE_ENUMS.mesen`, and the comment that says why |

Any other file, or a line of an allowed file outside its row (a comment that cites Mesen as an example, say), is a
failure: fix it by task 8's rule in a new `chore:` commit, never by excluding it here. (`projectConfig.ts` and the
migration tests are allowed beyond the design's literal "only the guard": design section 1 keeps the frozen table,
which is literal history a migration needs.)

- [ ] **Step 4: Coverage review.** Before any push, an independent reviewer that wrote none of this maps every moved,
  retargeted or dropped assertion (design section 5) into `.superpowers/mesen-extraction/coverage-map.md`; for this
  part it adds: `mesen-downstream`'s SDK proofs to `sdk-fixture` (consolefix, template, approach C), the pack tiers'
  "a console loaded as a pack" to consolefix-at-launch, `retroplug_check_shipped` and `shipped-dev-only` to AGENTS.md's
  "every listed package ships" rule, and the compile-out proof to the Mesen repo's CI.

- [ ] **Step 5: STOP: the push is the user's.** Report to the user: the branch tip, the commit list
  (`git log --oneline e337fdcac..HEAD`), every gate above with its exit status, the carry file
  (`.superpowers/mesen-extraction/carry-to-other-repos.md`), and ask whether to push `feature/mesen-out` and dispatch
  `packs-ci` against it. Do nothing further until the user says so. When they do:

```bash
git push -u origin feature/mesen-out
```

- [ ] **Step 6: `build.yml` green on all four platforms and `sdk-fixture`.**

```bash
gh run list -R tommitytom/RetroPlug --branch feature/mesen-out --workflow build.yml --limit 1 \
  --json databaseId,headSha,status,conclusion
gh run watch <databaseId> -R tommitytom/RetroPlug --exit-status; echo "exit=$?"
gh run view <databaseId> -R tommitytom/RetroPlug --json jobs --jq '.jobs[] | "\(.name): \(.conclusion)"'
```

Expected: `headSha` is the pushed tip; `exit=0`; the jobs listed are exactly `linux`, `linux-arm64`, `windows`, `macos`
and `sdk-fixture`, each `success`. A Windows-only warning is fixed in our code (AGENTS.md), never quieted.

- [ ] **Step 7: `packs-ci` against this branch's SDK.** STOP first unless the user's answer in Step 5 included this
  dispatch: ask, and wait. This tip carries part 1's knob export, so the SDK it makes serves the Mesen repo's
  `console-knobs` whatever commit Mesen's `sdk.json` pins. On demand, with the input naming this tip (the input's name is
  whatever part 3 gave `packs-ci.yml`'s `workflow_dispatch`; read it with `gh workflow view packs-ci.yml -R
  tommitytom/retroplug-packs --yaml`):

```bash
gh workflow run packs-ci.yml -R tommitytom/retroplug-packs -f retroplug_commit="$(git rev-parse HEAD)"
gh run list -R tommitytom/retroplug-packs --workflow packs-ci.yml --limit 1 --json databaseId,status,conclusion
gh run watch <databaseId> -R tommitytom/retroplug-packs --exit-status; echo "exit=$?"
```

Expected: `exit=0`: Mesen, smsggdj and risa build and pass against this tip's SDK, and the live-index install passes.
Then design section 5's last row: the private dev packs' jobs, rerun by hand in their repos on the user's ask,
stay green (they fetch a released Mesen, so they should not move).

## Self-review against the design and the inventory

| Source | Item | Where |
|---|---|---|
| design 2.1 | submodule, `.gitmodules`, workspace, lockfile, `.pnpmfile.cjs` | task 7 steps 1-2; shell's declaration task 4 step 10 |
| design 2.2 | `mesen` off `dev`, `dev` folds into `desktop`, `retroplug_check_shipped`, list check, golden | task 4 |
| design 2.2 | `RETROPLUG_DEV_PACKS`, `retroplug-dev-packs`, staging, `EXCLUDE_FROM_ALL` block, pack hosts' deps | task 4 steps 2, 5; task 3 step 14 |
| design 2.2 | runners' `MODE.packs` and staged checks | task 3 steps 1-9 |
| design 2.2 | `RETROPLUG_MESEN_LTO`, `RETROPLUG_DEV_PACKS=OFF` in release.yml | task 4 step 12 |
| design 2.2 | `build-mesen-all-consoles.sh`, `build:mesen-all`, `mesen-history-filter.sh`, licence lines | task 5 step 3; task 7 steps 4, 8 |
| design 2.3 | `resources/roms/`, `__REPO_RESOURCES_DIR__` | task 7 step 5 (users checked in task 1 steps 4-5); `n8-load`'s default task 7 step 6 |
| design 2.4 | downstream jobs, pins, `pack-index-live.yml` | task 5 |
| design 2.4 | pack tiers load the fixture console | task 3 |
| design 2.4 | `sdk-fixture` (with the template and approach-C proofs kept) | task 2 |
| design 2.6 | AGENTS.md, spec, README, docs, skills | task 6 (and task 4 step 14) |
| design 4.5 / 5 | lands after 4.3 and 4.4 are green; gates | task 1 step 7; task 9 |
| part 1's hand-offs | BoundaryRules' exclusion, the registration golden, both runners' `MODE.packs`, comment-only edits; its `@rp-test-product` / `alsoFrom` machinery | task 8 step 4; task 4 step 11; task 3; task 8; task 4 step 8 |
| inventory 1a-1e | every build, script, runner and tool row | tasks 3, 4, 5, 7, 8 (rows part 1 handled, the Reaper legs, authors, params scripts' NES mode, leg 9 and the boundary fixtures' rename, are task 1's precondition) |
| inventory 6 | every CI row: submodule init (follows `.gitmodules`), compile-out step, `all` building Mesen (task 4), the pack-tier steps (task 3), CLI pack step (task 3), arm64/windows/macos tiers (follow the runners), artifact `build/bin/packs` (task 4), release flags and guards (task 4) | as listed |
| inventory 7 | every doc section, spec/07's Mesen entries | task 6 |
