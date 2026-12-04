# Downloadable packs part 2b: Mesen's own repo. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mesen's code (the `packages/mesen` package and the `deps/mesen` core) lives in a public repo of its own,
`tommitytom/RetroPlug-mesen`, with its history, and RetroPlug mounts it at `packages/mesen` as a submodule. Every build
and test path that names `packages/mesen` is unchanged, and the build is byte for byte what it was.

**Architecture:**
- **Stage the package as one folder first, inside RetroPlug.**
  - `deps/mesen` moves to `packages/mesen/deps/mesen` (`git mv`).
  - The package's `native/CMakeLists.txt` adds `../deps/mesen`, with the console switches and the LTO option that the
    root carried until now.
  - The Mesen repo's own files (`AGENTS.md`, `CLAUDE.md`, `README.md`, `.gitignore`, `.gitattributes`) are written in
    place.
  - The whole suite and CI prove this commit before anything leaves the repo.
- **The cut is a mechanical rewrite of a scratch clone.**
  - `tools/mesen-history-filter.sh` runs `git filter-branch` with an index filter. It maps three prefixes to the Mesen
    repo's layout:
    - `packages/mesen/` to the root;
    - `deps/mesen/` to itself;
    - `packages/native/src/system/mesen/` (the code's earlier home) to `native/src/system/mesen/`.
  - A parent filter drops a merge parent that is an ancestor of another, so a merge whose side touched no Mesen file
    does not survive as an empty merge.
  - Every rewritten commit gets a `RetroPlug-commit: <sha>` trailer.
  - The result's tree must equal RetroPlug's `packages/mesen` tree exactly.
- **The swap.** RetroPlug removes `packages/mesen` from its index and adds the scratch repo back at the same path as a
  submodule, whose URL is the GitHub repo. The tree under `packages/mesen` is unchanged, so no build input moves.
- **Two outward gates.** Each needs the user's explicit go-ahead:
  1. Push the staging commit and run CI on it (the cut is taken only from a CI-green commit).
  2. Create the public repo, push its `main`, push RetroPlug's branch, and run CI.

**Tech Stack:**
- Git: `filter-branch`, `interpret-trailers`, `submodule`. Not `filter-repo`, which is Python.
- Bash: `tools/mesen-history-filter.sh`.
- CMake: the root `CMakeLists.txt`, `packages/mesen/native/CMakeLists.txt`, `packages/mesen/deps/mesen/CMakeLists.txt`.
- GitHub: `gh repo create`, `build.yml`.

---

## Where this sits

[The part 2 design](downloadable-packs-part2-design.md) section 4 is this milestone. Part 2a
([its plan](downloadable-packs-part2a-plan.md)) made every shipped binary run without Mesen, which got it from a pack
staged beside the binary. It was pushed at `4a0a4b4a6`, and CI run 47250300663 covers it.

**The user's decisions (2026-12-03), from the design:**
- The repo keeps today's layout: the package at the root, the core under `deps/mesen/`.
- History is carried over with `git filter-branch`, so blame survives.
- The repo is public, named `tommitytom/RetroPlug-mesen`.
- RetroPlug mounts it at `packages/mesen`, so pnpm's workspace and every path stay as they are.
- The package's rules (the `RetroPlug:` markers, the merge recipe, `build:mesen-all`'s two modes, LTO) move to its own
  `AGENTS.md`. RetroPlug's `AGENTS.md` keeps one pointer line.
- It builds only inside RetroPlug's configure until part 3.

**What exists (read before starting):**
- `deps/mesen/`:
  - 1364 tracked files: `CMakeLists.txt` (RetroPlug's own; upstream has no CMake), `Core/`, `Lua/`, `SevenZip/`,
    `Utilities/`, `LICENSE`.
  - SourMesen/Mesen2 at `b9fa69d`, with no `.git` of its own. 46 files carry `RetroPlug:` markers.
  - First added in `f54ca10bc` (v0.7.2, 2026-07-16).
- **The root `CMakeLists.txt`:**
  - Lines 70-81 hold the LTO comment and `option(RETROPLUG_MESEN_LTO ...)`. Only `deps/mesen/CMakeLists.txt` reads the
    option, and `release.yml` passes it with `-D`.
  - Line 138 has a comment naming `deps/mesen/CMakeLists.txt`.
  - Lines 238-246 hold the Mesen block: the comment, three `set(MESEN_ENABLE_* OFF CACHE BOOL ...)`, and
    `add_subdirectory(deps/mesen)`.
  - Line 461 has the `RETROPLUG_DEV_PACKS=OFF` loop that sets `mesen` and `retroplug-mesen` to `EXCLUDE_FROM_ALL`. It
    names targets, so it is unaffected.
- **`cmake/packages.cmake`:**
  - `retroplug_package(name)` (line 68) adds `packages/<name>/native` with the binary dir `build/packages/<name>` from
    inside the function. A package CMakeLists runs in that function's variable scope, so it communicates through
    targets and cache entries, never through `set()` variables.
  - `retroplug_check_package_boundaries` (around line 964) gives each target to the package whose folder holds its
    `SOURCE_DIR`. After the move, the `mesen` target's folder is `packages/mesen/deps/mesen`, so the check judges it as
    the `mesen` package's.
- **`packages/mesen/native/CMakeLists.txt`:** `retroplug-mesen` links `mesen` (line 34); `retroplug_pack(mesen
  TS_HALVES)` is at line 67.
- **`packages/native/cmake/warnings.cmake`:** `/W4 /WX` applies to a NAMED target list (`_rp_werror_targets`).
  `mesen` is not on it, and the move does not add it.
- **`packages/graph-runtime/device-check/CMakeLists.txt`:** the device build's own root. It never calls
  `retroplug_package(mesen)`.
- **`tools/build-mesen-all-consoles.sh:95`:** reads `$dir/deps/mesen/libmesen.a`, the binary dir of the root's
  `add_subdirectory`. The move keeps that binary dir (`${CMAKE_BINARY_DIR}/deps/mesen`).
- **`tools/check-doc-links.mjs`:**
  - Checks every tracked `*.md` outside `deps/`. A link target must exist and be tracked, or lie inside a submodule (a
    `160000` entry).
  - While `packages/mesen` is tracked, its new `.md` files are checked. Once it is a submodule they are not, because
    `git ls-files` does not list them.
- **CI** (`build.yml`, `release.yml`): `submodules: false`, then `git submodule update --init --recursive` after
  rewriting `git@github.com:` to HTTPS.
- **Path history of the package code:**
  - `packages/native/src/system/mesen/` (339 path-commits), from the squashed v0.7.2 import (`f54ca10bc`). The
    older `src/system/mesen/` exists only on branches that predate it (arch/rework, feature1-4).
  - Then `packages/mesen/native/src/system/mesen/`, from `827d5b295` (2026-11-08), which also deletes the old folder,
    so no tree holds both.
  - `packages/mesen/` itself dates from `06b71f539` (2026-11-07).
- **The machine:** git 2.51. `awk` is mawk (no NUL record separator, so the filter refuses any path git quotes rather
  than parse `-z`).
- **Branches with their own Mesen commits** (not on `feature/modularize`): `feature/handheld-perf-modular` (19),
  `feature/snes` (18), `feature/wonderswan` (10), `feature/nesvj-2` (4), `feature/megadrive` (2), `feature/m8`,
  `feature/web` and more. They port later (design section 5). The filter is deterministic, so their shared ancestors
  rewrite to the same commits ("After the reviews").

## Decisions this plan makes

1. **The package is staged as one folder before the cut.**
   - Moving `deps/mesen` under `packages/mesen` inside RetroPlug first puts the CMake change, its Windows and macOS
     proof, and the Mesen repo's own files in an ordinary reviewed commit that CI tests.
   - The cut then only rewrites history, and the swap changes no build input.
   - The end state is the design's: `packages/mesen/native/CMakeLists.txt` adds `../deps/mesen`, and RetroPlug has no
     `deps/mesen`.
2. **The binary dir stays `build/deps/mesen`.** `add_subdirectory(<../deps/mesen> ${CMAKE_BINARY_DIR}/deps/mesen)`
   leaves `libmesen.a` where `build-mesen-all-consoles.sh` and every existing build tree expect it.
3. **The filter maps the code's earlier home too.**
   - The design names two paths, but the systems' blame mostly lives in `packages/native/src/system/mesen/`, which
     held only Mesen code. (The older `src/system/mesen/` is not in this branch's history: the code arrived at
     `packages/native/` in one squashed commit, v0.7.2 `f54ca10bc`, where the published history starts.)
   - When one tree holds two prefixes that map to the same path, the newer layout wins:
     `packages/mesen/` > `deps/mesen/` > `packages/native/src/system/mesen/`.
   - Other code that moved into the package (its tests, its TS halves) keeps blame only from 2026-11-07. Mapping each
     moved file is more than blame is worth.
4. **Every rewritten commit carries `RetroPlug-commit: <original sha>`**, and an empty commit after the cut names the
   RetroPlug commit it was cut from. The tree right after the cut therefore equals RetroPlug's `packages/mesen` exactly.
5. **The filter is committed as `tools/mesen-history-filter.sh`.**
   - A branch's Mesen commits port by running the same filter over the branch.
   - The script refuses a repo with more than one branch, so it can never rewrite a working checkout.
   - Its `--self-test` builds a small repo that covers every mapping, the precedence and pruning.
6. **The Mesen repo's docs link only inside themselves or by absolute URL**, because they must read correctly in both
   repos.
7. **RetroPlug's specs keep relative links into `packages/mesen/deps/mesen/...`.**
   - They resolve in any recursive checkout, which is where agents and editors read them, and `check-doc-links`
     accepts a target inside a submodule.
   - GitHub's web view does not follow a link into a submodule (design question 2).
8. **The submodule URL is HTTPS** (`https://github.com/tommitytom/RetroPlug-mesen.git`), as every other submodule but
   `dpf.js` uses. `.gitmodules` says `branch = main`.

## File structure

| File | Change |
|---|---|
| `deps/mesen/**` | moves to `packages/mesen/deps/mesen/**` (Task 1), then leaves RetroPlug's index with the swap (Task 4) |
| `CMakeLists.txt` | the Mesen block and the LTO option leave; comments that name `deps/mesen` point to the new place |
| `packages/mesen/native/CMakeLists.txt` | adds `../deps/mesen` with the console switches and `RETROPLUG_MESEN_LTO` |
| `packages/mesen/deps/mesen/CMakeLists.txt` | the stale LTO comment (around lines 155-159) is corrected |
| `packages/mesen/{AGENTS.md,CLAUDE.md,README.md,.gitignore,.gitattributes}` | new: the Mesen repo's own files |
| `tools/mesen-history-filter.sh` | new: the cut, with `--self-test` |
| `.gitmodules` | `packages/mesen` (Task 4) |
| `AGENTS.md`, `README.md`, spec/00, 02, 06, 07, 09, 10, 14, `.claude/skills/{cli-debug,feature-dev}/SKILL.md`, the loading and part 2 designs | the paths (Task 1), then the submodule (Task 5) |
| `packages/system/native/src/system/DebugTarget.hpp`, `packages/native/test/packs/MesenPack.test.cpp` | comments naming `deps/mesen` |

Comments inside `packages/mesen` that say `deps/mesen/Core/...` stay as they are. That path is right from the Mesen
repo's root, and the package will live there.

---

### Task 1: The package is one folder (in RetroPlug)

**Files:**
- Move: `deps/mesen` to `packages/mesen/deps/mesen`.
- Modify: `CMakeLists.txt`, `packages/mesen/native/CMakeLists.txt`, `packages/mesen/deps/mesen/CMakeLists.txt`.
- Modify (paths only): `spec/02-native-host.md`, `spec/06-build-test.md`, `spec/09-cli-debugging.md`,
  `spec/10-multichannel-audio-out.md`, `AGENTS.md`, `.claude/skills/cli-debug/SKILL.md`,
  `.claude/skills/feature-dev/SKILL.md`, `packages/system/native/src/system/DebugTarget.hpp`,
  `packages/native/test/packs/MesenPack.test.cpp`, `tools/build-mesen-all-consoles.sh` (comments only, if any name the
  source path).

- [ ] **Step 1: Look before moving.** Run:

```bash
git status --short deps/mesen            # expect nothing
git ls-files --others deps/mesen | head  # expect nothing: no untracked file would be left behind
ls packages/mesen                        # examples LICENSE native node_modules package.json pack.json ts tsconfig.json
```

- [ ] **Step 2: Move it.**

```bash
git mv deps/mesen packages/mesen/deps/mesen
test ! -e deps/mesen && test -f packages/mesen/deps/mesen/CMakeLists.txt && echo moved
```

- [ ] **Step 3: The package adds its core.** In `packages/mesen/native/CMakeLists.txt`, insert this before
  `retroplug_package_library(retroplug-mesen` (after the file's header comment):

```cmake
# --- mesen: the emulator, ../deps/mesen (SourMesen/Mesen2 with RetroPlug's marked edits; ../AGENTS.md). Its binary dir
# is build/deps/mesen, where it was when the root added it (tools/build-mesen-all-consoles.sh reads libmesen.a there).
# This file runs inside retroplug_package()'s variable scope (cmake/packages.cmake), so what the core reads is a cache
# entry: the switches below reach the subdirectory and a -D still overrides them.
#
# The consoles RetroPlug never runs are compiled out (../deps/mesen/CMakeLists.txt): the Super Nintendo with the Game
# Boy (Super Game Boy couples them), the PC Engine and the WonderSwan. These are cache defaults, so only a configure that
# passes -D...=ON builds the rest (tools/build-mesen-all-consoles.sh, which proves that side). NES, GBA and SMS are always
# built.
set(MESEN_ENABLE_SNES OFF CACHE BOOL "Build Mesen's Super Nintendo and Game Boy cores")
set(MESEN_ENABLE_PCE OFF CACHE BOOL "Build Mesen's PC Engine core")
set(MESEN_ENABLE_WS OFF CACHE BOOL "Build Mesen's WonderSwan core")
# LTO on the core: about 10% faster on the Cortex-A53 handheld, but every binary that links the static library (the
# pack's module, the dev list's test binaries, the opt-in Node addon) re-runs codegen over all its objects at every
# link, so it is off in the dev loop and release.yml passes -DRETROPLUG_MESEN_LTO=ON for the pack's build
# (../deps/mesen/CMakeLists.txt applies it; ../AGENTS.md has the rule).
option(RETROPLUG_MESEN_LTO "LTO the Mesen core (~10% faster, much slower links; on for releases)" OFF)
add_subdirectory(${CMAKE_CURRENT_SOURCE_DIR}/../deps/mesen ${CMAKE_BINARY_DIR}/deps/mesen)
```

  Keep the root's measured figures (1m05s wall, 26m51s CPU, 2 s / ~9 s, 32 threads) in that comment if the root's
  comment carries them; they are the reason for the default.

- [ ] **Step 4: The root lets go.** In the root `CMakeLists.txt`:
  - Delete the Mesen block at lines 238-246: the `# --- Mesen: ...` comment, the three `set(MESEN_ENABLE_* ...)` lines
    and `add_subdirectory(deps/mesen)`.
  - Delete the LTO comment and `option(RETROPLUG_MESEN_LTO ...)` at lines 70-81.
  - At line 138, the comment's `Mesen: deps/mesen/CMakeLists.txt` becomes `Mesen: packages/mesen/deps/mesen/CMakeLists.txt`.
  - Before deleting anything, check that nothing between the old block and `retroplug_package(mesen)` needs the `mesen`
    target at configure time:

```bash
git grep -n "TARGET mesen\b\|TARGET mesen)" -- CMakeLists.txt cmake packages/*/native packages/native/cmake
```

  Expected: no match (a `target_link_libraries(... mesen)` is resolved at generate time and is fine).

- [ ] **Step 5: The core's stale LTO comment.** In `packages/mesen/deps/mesen/CMakeLists.txt` around lines 155-159, the
  comment says which binaries link `mesen` and where the option is declared. Make it say what is now true:
  - The option is declared in `../../native/CMakeLists.txt` (the package's).
  - It is linked by the Mesen pack's module, the `dev` list's test binaries and the opt-in Node addon; no shipped
    product links it.

  This file is RetroPlug's own, not upstream's, so it needs no `RetroPlug:` marker.

- [ ] **Step 6: The paths elsewhere.**
  - Replace every `deps/mesen` path in the files this task lists with `packages/mesen/deps/mesen`.
  - In links, `../deps/mesen/...` from `spec/` becomes `../packages/mesen/deps/mesen/...`.
  - In prose, use the plain path. This task does not rewrite prose that says "vendored, not a submodule"; Task 5 does.
  - Leave `docs/*-design.md`, `docs/*-plan.md` and `docs/sms-support.md` alone: they are records.
  - Then run:

```bash
git grep -n "deps/mesen" -- ':!packages/mesen' ':!docs' | grep -v "packages/mesen/deps/mesen"
```

  Expected: no output.

- [ ] **Step 7: Configure and build.**

```bash
cmake -S . -B build 2>&1 | tail -5
cmake --build build -j$(nproc) 2>&1 | tail -3
ls -la build/deps/mesen/libmesen.a build/bin/packs/mesen/*/native/*/
```

  Expected:
  - The configure succeeds. If `retroplug_check_package_boundaries` refuses the `mesen` target (it now judges it as the
    `mesen` package's), STOP and report the exact message: do not add `RP_BOUNDARY_SKIP` or any other voucher without
    review.
  - The build succeeds, `libmesen.a` is fresh, and the staged pack is present.

- [ ] **Step 8: The checks and the tiers.** Run each and record the exit code:

```bash
pnpm check:boundaries; echo "rc=$?"
node tools/check-doc-links.mjs; echo "rc=$?"
pnpm test:native; echo "rc=$?"
pnpm test:native:packs; echo "rc=$?"
pnpm test:ui; echo "rc=$?"
pnpm test:cli-ts; echo "rc=$?"
pnpm test:plugin; echo "rc=$?"
pnpm build:mesen-all; echo "rc=$?"
tools/build-mesen-all-consoles.sh --off; echo "rc=$?"
```

  Expected:
  - Every one exits 0, except the known machine-local `app-cores` GBA BIOS case in `test:native`.
  - The parity, kit and render goldens are unchanged. A golden change is never noise: if one moves, STOP.
  - `build:mesen-all` counts the same consoles as part 2a's run (SnesPpu 200, GbPpu 55, PceVdc 40, WsPpu 52 ON; 0
    OFF).

- [ ] **Step 9: Commit.**

```bash
git add -A packages/mesen/deps/mesen deps/mesen
git add CMakeLists.txt packages/mesen/native/CMakeLists.txt spec/02-native-host.md spec/06-build-test.md \
  spec/09-cli-debugging.md spec/10-multichannel-audio-out.md AGENTS.md .claude/skills/cli-debug/SKILL.md \
  .claude/skills/feature-dev/SKILL.md packages/system/native/src/system/DebugTarget.hpp \
  packages/native/test/packs/MesenPack.test.cpp packages/mesen/deps/mesen/CMakeLists.txt
git add tools/build-mesen-all-consoles.sh   # only if Step 6 changed it
git status --short   # only deps/sameboy left unstaged
git commit -m "mesen: the core lives in the package, which adds it; the root no longer knows Mesen's switches"
```

  No `Co-Authored-By` and no attribution line.

### Task 2: The Mesen repo's own files, and the filter

**Files:**
- Create: `packages/mesen/AGENTS.md`, `packages/mesen/CLAUDE.md`, `packages/mesen/README.md`,
  `packages/mesen/.gitignore`, `packages/mesen/.gitattributes`, `tools/mesen-history-filter.sh`.

- [ ] **Step 1: `packages/mesen/CLAUDE.md`**, one line, as RetroPlug's is:

```markdown
@AGENTS.md
```

- [ ] **Step 2: `packages/mesen/.gitignore`:**

```gitignore
# pnpm's links, made by RetroPlug's workspace install
node_modules/
```

- [ ] **Step 3: `packages/mesen/.gitattributes`**, the diff pins RetroPlug's root carries for these file types (a
  submodule does not inherit its parent's):

```gitattributes
# Pin these as text: git's binary-file heuristic can trip on UTF-8 in a comment and hide the real diff.
*.ts    diff
*.js    diff
*.cpp   diff
*.hpp   diff
*.h     diff
*.md    diff
```

- [ ] **Step 4: `packages/mesen/README.md`.** It covers these, with no links outside the repo but absolute
  `https://github.com/tommitytom/RetroPlug...` URLs:
  - **What it is.** RetroPlug's Mesen pack: the NES, GBA, SMS and Game Gear consoles over SourMesen/Mesen2.
  - **Licence.** `GPL-3.0-only` (`LICENSE`; `deps/mesen/LICENSE` is upstream's).
  - **Layout.**
    - `package.json`, `pack.json`;
    - `native/`: the `retroplug-mesen` library, its roles, the `rp.mesen.*` nodes, and `retroplug-mesen-test`;
    - `ts/`: the app, UI and consoles halves;
    - `examples/`;
    - `deps/mesen/`: the core, at upstream `b9fa69d` with RetroPlug's marked edits.
  - **How it builds.**
    - Only inside a RetroPlug checkout, which mounts it at `packages/mesen` (`git clone --recursive`, then RetroPlug's
      `./build.sh`). Its `workspace:*` dependencies resolve only in RetroPlug's pnpm workspace.
    - The build makes the pack at `build/packs/mesen/<version>/` and stages it beside the dev binaries.
    - A standalone build is part 3's.
  - **Where it came from.** Cut from RetroPlug's `feature/modularize`; each commit carries a `RetroPlug-commit:`
    trailer with the RetroPlug commit it was cut from.

- [ ] **Step 5: `packages/mesen/AGENTS.md`.**
  - It takes the rules the design moves here, written as rules. The facts come from spec/06's "`deps/mesen` is vendored,
    and its fixes are marked" and "Mesen LTO is opt-in" bullets and AGENTS.md's two Mesen lines.
  - Like the README, it links nothing outside the repo but by absolute URL.
  - Keep it under 60 lines. Content:

```markdown
# Agent guide: RetroPlug's Mesen pack

Rules only. How the pack loads, the hosts and the test tiers are RetroPlug's docs
(https://github.com/tommitytom/RetroPlug, `spec/`); this repo is mounted there at `packages/mesen` and builds only in
that checkout.

## Workflow

- **Don't push or open PRs without an explicit ask**, and commits carry no `Co-Authored-By` trailer and no attribution.
- **A change lands here first, then RetroPlug bumps its pointer**: commit on a branch here, push it, and commit the new
  `packages/mesen` pointer in RetroPlug in the change that needs it. RetroPlug never bumps the pointer without checking
  what it pulls in.
- **A commit that breaks the pack contract is RetroPlug's to version** (`RP_API_LEVEL`); the pack follows it.

## The core (`deps/mesen`)

- **It is SourMesen/Mesen2 at `b9fa69d`, trimmed to Core, Lua, SevenZip and Utilities, with no `.git` of its own.**
  `deps/mesen/CMakeLists.txt` is ours; everything else is upstream's.
- **Every edit to an upstream file carries a `RetroPlug:` comment** (`//`, or `/* */` where the file is C-style);
  `grep -rl RetroPlug: deps/mesen` lists them.
- **An upstream merge re-applies the marked edits over the new snapshot, then runs both modes of RetroPlug's
  `tools/build-mesen-all-consoles.sh`** (from the RetroPlug checkout): the default ON mode builds every console, and
  `--off` catches a `#if MESEN_ENABLE_*` guard the merge dropped, which a Release link would otherwise fold away.
- **The consoles RetroPlug never runs are compiled out** (`MESEN_ENABLE_SNES` (with the Game Boy), `-PCE`, `-WS`, OFF
  by default in `native/CMakeLists.txt`). A call site into a dropped console is guarded `#if MESEN_ENABLE_*` with a
  `// RetroPlug:` marker.
- **LTO (`RETROPLUG_MESEN_LTO`) stays off in the dev loop and on in a release's pack build**: it makes every link of
  the static library re-run codegen over its objects.

## The package

- **The native half is the pack's, never a shipped binary's**: RetroPlug's shipped products do not list `mesen`, and a
  configure check refuses one that does.
- **No heap ownership crosses the pack's boundary**: a virtual the pack implements returns no owning type and takes one
  only by const reference (RetroPlug's `[packs-boundary]` tests hold it).
- **Comments never say "step N" or "Task N"**, wrap at 120 columns, and never use the em dash character.
```

- [ ] **Step 6: `tools/mesen-history-filter.sh`.** Create it executable (`chmod +x`), with exactly this content:
  (The review of this task hardened the committed script beyond this snippet: a parent filter that drops empty merges,
  a byte-for-byte message filter, a refusal of any ref but the branch or any remote, a refusal of the swapped gitlink,
  and the `src/system/mesen/` mapping removed. The committed `tools/mesen-history-filter.sh` is the reference.)

```bash
#!/usr/bin/env bash
# Rewrites a branch of a SCRATCH clone of RetroPlug into the Mesen repo's layout (docs/downloadable-packs-part2b-plan.md):
#   packages/mesen/...                  -> ...                        (the package at the root)
#   deps/mesen/...                      -> deps/mesen/...             (the core, before it moved into the package)
#   packages/native/src/system/mesen/...-> native/src/system/mesen/... (the package code's two earlier homes)
#   src/system/mesen/...                -> native/src/system/mesen/...
# Everything else is dropped, a commit left with nothing to change is pruned, and each commit gains a
# `RetroPlug-commit: <its RetroPlug sha>` trailer. When one tree holds two prefixes that land on the same path, the newer
# layout wins (the order above). The rewrite is deterministic, so a branch that shares history with an earlier cut
# rewrites its shared commits to the same ones, and its own commits port onto the Mesen repo.
#
#   tools/mesen-history-filter.sh <scratch-repo> <branch>   rewrite <branch> in place (refs/original/ keeps the old)
#   tools/mesen-history-filter.sh --self-test               prove the mapping on a repo it builds in a temp folder
#
# It refuses a repo with more than one local branch: a fresh `git clone --single-branch` has one, and a working
# checkout never does, so it cannot rewrite one. Linux only (bash, mawk or gawk).
set -euo pipefail

self="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"

# The index filter: runs once per commit inside filter-branch, with GIT_INDEX_FILE set to that commit's index.
map_index() {
    local listing mapped
    listing="$(git -c core.quotepath=off ls-files -s)"
    # A path git still quotes (a tab, a newline or a quote in it) cannot be mapped by a line parser: refuse it.
    if printf '%s\n' "$listing" | grep -q "$(printf '\t')\""; then
        echo "mesen-history-filter: a path git quotes is in commit $GIT_COMMIT; map it by hand" >&2
        exit 1
    fi
    mapped="$GIT_INDEX_FILE.mesen"
    printf '%s\n' "$listing" | awk -F'\t' '
        $2 == "" { next }
        {
            path = $2; t = ""; p = 0
            if (index(path, "packages/mesen/") == 1)                        { t = substr(path, 16); p = 4 }
            else if (index(path, "deps/mesen/") == 1)                       { t = path; p = 3 }
            else if (index(path, "packages/native/src/system/mesen/") == 1) { t = "native/src/system/mesen/" substr(path, 34); p = 2 }
            else if (index(path, "src/system/mesen/") == 1)                 { t = "native/src/system/mesen/" substr(path, 18); p = 1 }
            if (p > best[t] + 0) { best[t] = p; line[t] = $1 "\t" t }
        }
        END { for (t in line) print line[t] }' >"$mapped"
    rm -f "$GIT_INDEX_FILE"
    git update-index --index-info <"$mapped"
    rm -f "$mapped"
}

rewrite() {
    local repo="$1" branch="$2" heads
    heads="$(git -C "$repo" for-each-ref --format='%(refname)' refs/heads | wc -l)"
    if [ "$heads" -ne 1 ]; then
        echo "mesen-history-filter: $repo has $heads local branches; run it on a fresh single-branch clone" >&2
        exit 1
    fi
    git -C "$repo" rev-parse --verify --quiet "refs/heads/$branch" >/dev/null ||
        { echo "mesen-history-filter: no branch $branch in $repo" >&2; exit 1; }
    FILTER_BRANCH_SQUELCH_WARNING=1 git -C "$repo" filter-branch --prune-empty \
        --index-filter "\"$self\" --map-index" \
        --msg-filter 'git interpret-trailers --trailer "RetroPlug-commit: $GIT_COMMIT"' \
        -- "$branch"
}

self_test() {
    local t; t="$(mktemp -d)"
    trap 'rm -rf "$t"' RETURN
    git init -q -b main "$t/r"
    cd "$t/r"
    git config user.name test; git config user.email test@example.invalid
    put() { mkdir -p "$(dirname "$1")"; printf '%s\n' "$2" >"$1"; }
    # c1: the old root layout, beside a file that is not Mesen's
    put src/system/mesen/A.cpp a1; put other/x.txt x1
    git add -A; git commit -qm c1
    # c2: the shell moved under packages/native; the core arrives
    git mv src/system/mesen packages/native/src/system/mesen 2>/dev/null || { mkdir -p packages/native/src/system; git mv src/system/mesen packages/native/src/system/mesen; }
    put packages/native/src/system/mesen/A.cpp a2; put deps/mesen/Core/B.cpp b1
    git add -A; git commit -qm c2
    # c3: the package exists while the old folder still does: the package's copy must win
    put packages/mesen/native/src/system/mesen/A.cpp new; put packages/mesen/package.json '{}'
    git add -A; git commit -qm c3
    # c4: the core moves into the package and the old folder goes: same mapped tree, so pruned
    git rm -rq packages/native/src/system/mesen
    mkdir -p packages/mesen/deps; git mv deps/mesen packages/mesen/deps/mesen
    git commit -qm c4
    # c5: touches nothing of Mesen's: pruned
    put other/x.txt x2; git add -A; git commit -qm c5
    local cut; cut="$(git rev-parse HEAD)"
    rewrite "$t/r" main
    local fail=0
    check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: got [$2] want [$3]"; fail=1; fi; }
    check "tree equals the package's"  "$(git rev-parse 'main^{tree}')" "$(git rev-parse "$cut:packages/mesen")"
    check "three commits kept"         "$(git rev-list --count main)" 3
    check "c1 mapped the root layout"  "$(git show main~2:native/src/system/mesen/A.cpp)" a1
    check "c2 mapped packages/native"  "$(git show main~1:native/src/system/mesen/A.cpp)" a2
    check "c2 kept the core's path"    "$(git show main~1:deps/mesen/Core/B.cpp)" b1
    check "c3 preferred the package"   "$(git show main:native/src/system/mesen/A.cpp)" new
    check "nothing else came across"   "$(git ls-tree -r --name-only main~2 | tr '\n' ' ')" "native/src/system/mesen/A.cpp "
    check "every commit has a trailer" "$(git log --format=%B main | grep -c '^RetroPlug-commit: [0-9a-f]\{40\}$')" 3
    cd - >/dev/null
    return "$fail"
}

case "${1:-}" in
    --map-index) map_index ;;
    --self-test) self_test ;;
    "" | -h | --help) sed -n '2,16p' "$self" ;;
    *) [ $# -eq 2 ] || { echo "usage: $0 <scratch-repo> <branch> | --self-test" >&2; exit 2; }; rewrite "$1" "$2" ;;
esac
```

  Notes for the implementer:
  - `filter-branch` evaluates the index filter with `GIT_INDEX_FILE` and `GIT_COMMIT` exported, so `--map-index`
    sees both.
  - `update-index --index-info` creates a fresh index from its input, and an empty input leaves an empty index, which
    writes the empty tree.
  - The `git mv src/system/mesen ...` line in c2 must leave `packages/native/src/system/mesen/A.cpp`. If git needs the
    parent folder first, the fallback after `||` makes it.

- [ ] **Step 7: Run the self-test.**

```bash
tools/mesen-history-filter.sh --self-test; echo "rc=$?"
```

  Expected: eight `ok` lines, and `rc=0`. Then prove the tree check can fail: change the awk's
  `t = substr(path, 16)` to `t = substr(path, 15)`, run it again, and expect a non-zero rc
  (a `FAIL` line, or `update-index` refusing the leading `/` it leaves).
  Restore the line.

- [ ] **Step 8: Prove the refusal.** Running it on this checkout (which has many branches) must refuse and change
  nothing:

```bash
before=$(git rev-parse HEAD); tools/mesen-history-filter.sh "$PWD" feature/modularize; echo "rc=$?"; test "$(git rev-parse HEAD)" = "$before" && echo unchanged
```

  Expected: "has N local branches", a non-zero rc, then `unchanged`.

- [ ] **Step 9: Docs check, then commit.**

```bash
node tools/check-doc-links.mjs; echo "rc=$?"     # the new .md files are tracked here, so they are checked
git add packages/mesen/AGENTS.md packages/mesen/CLAUDE.md packages/mesen/README.md packages/mesen/.gitignore \
  packages/mesen/.gitattributes tools/mesen-history-filter.sh
git commit -m "mesen: the package's own repo files, and the filter that cuts its history out"
```

### Task 3: Gate A, the staging commit on CI (needs the user)

- [ ] **Step 1: Ask the user.** Ask: "Push `feature/modularize` (Tasks 1 and 2) and run `build.yml`, so the cut is taken
  from a CI-green commit?" Do nothing until they say yes.
- [ ] **Step 2: Push and run.**

```bash
git push origin feature/modularize
gh workflow run build.yml --ref feature/modularize
```

  Wait in a background command that exits when the run completes, and write each job's conclusion to
  `.superpowers/part2b/ci-<run>.txt`.
- [ ] **Step 3: Read every job** (linux, windows, macos, linux-arm64). A red job is fixed in RetroPlug before the cut,
  with the same gate again. Record the green commit's sha: it is `<cut>` below.

### Task 4: The cut and the swap (local only)

**Files:** `.superpowers/part2b/mesen-cut/` (scratch, gitignored); `.gitmodules`; `packages/mesen` (becomes a gitlink).

- [ ] **Step 1: A scratch single-branch clone at `<cut>`.**

```bash
mkdir -p .superpowers/part2b
git clone --no-local --single-branch --no-tags --branch feature/modularize "$PWD" .superpowers/part2b/mesen-cut
cd .superpowers/part2b/mesen-cut && test "$(git rev-parse HEAD)" = "<cut>" && git remote remove origin && cd -
```

- [ ] **Step 2: Rewrite it.** It runs over about 2600 commits. Run it in a background command that notifies when it
  exits, and log to `.superpowers/part2b/filter.log`:

```bash
tools/mesen-history-filter.sh .superpowers/part2b/mesen-cut feature/modularize >.superpowers/part2b/filter.log 2>&1; echo "rc=$?" >>.superpowers/part2b/filter.log
```

- [ ] **Step 3: Verify the cut.** Run in the scratch repo and record every output in `.superpowers/part2b/cut-checks.txt`:

```bash
cd .superpowers/part2b/mesen-cut
# 1. The tree is RetroPlug's packages/mesen exactly.
test "$(git rev-parse 'feature/modularize^{tree}')" = "$(git -C ../../.. rev-parse '<cut>:packages/mesen')" && echo "tree ok"
# 2. The top level is the package's and nothing else.
git ls-tree --name-only feature/modularize
#    expect: .gitattributes .gitignore AGENTS.md CLAUDE.md LICENSE README.md deps examples native pack.json package.json ts tsconfig.json
# 3. Blame reaches back past the package's creation (2026-11-07) for the systems and the core.
git log --reverse --format='%ad %s' --date=short -- native/src/system/mesen/MesenNesSystem.cpp | head -1
git log --reverse --format='%ad %s' --date=short -- deps/mesen/Core/NES/NesSoundMixer.cpp | head -1
#    expect: dates before 2026-11-07 (the core's from 2026-07-16)
# 4. Every commit has its trailer; the root commit is not empty.
git rev-list --count feature/modularize
git log --format=%B feature/modularize | grep -c '^RetroPlug-commit: [0-9a-f]\{40\}$'
git ls-tree -r --name-only "$(git rev-list --max-parents=0 feature/modularize | tail -1)" | head -3
# 4b. No merge whose parent is an ancestor of another (an empty merge), and no ref but the branch.
git rev-list --merges feature/modularize | while read m; do set -- $(git rev-list --parents -1 "$m"); git merge-base --is-ancestor "$2" "$3" && echo "empty merge $m"; git merge-base --is-ancestor "$3" "$2" && echo "empty merge $m"; done; true
git for-each-ref --format='%(refname)' | grep -Ev "^refs/heads/feature/modularize$|^refs/original/"
# 5. No blob GitHub refuses (over 100 MB), and the repo's size.
git rev-list --objects feature/modularize | git cat-file --batch-check='%(objectsize) %(rest)' | sort -n | tail -3
git for-each-ref --format='%(refname)' refs/original | xargs -r -n1 git update-ref -d
git reflog expire --expire=now --all && git gc -q --prune=now && git count-objects -vH | grep size-pack
cd -
```

  Expected:
  - Check 1 prints `tree ok`.
  - Check 2 lists exactly the names shown.
  - Check 3's dates are before 2026-11-07.
  - Check 4's two counts are equal, and the root commit lists files.
  - Check 4b prints nothing.
  - Check 5's largest object is under 100 MB.

  If any check fails, STOP and report: do not hand-edit the rewritten history.
- [ ] **Step 4: The naming commit and `main`.**

```bash
cd .superpowers/part2b/mesen-cut
git branch -m feature/modularize main
git commit --allow-empty -m "Cut from RetroPlug (https://github.com/tommitytom/RetroPlug) feature/modularize at <cut>

The history before this commit is RetroPlug's, filtered by its tools/mesen-history-filter.sh: each commit's
RetroPlug-commit trailer names the RetroPlug commit it came from."
cd -
```

- [ ] **Step 5: The swap.**
  - Look before removing: after `git rm`, the folder must hold only the untracked `node_modules`.
  - Move that aside; do not delete it.

```bash
git rm -r -q packages/mesen
ls -A packages/mesen                     # expect: node_modules (and nothing else)
mv packages/mesen/node_modules .superpowers/part2b/mesen-node_modules
rmdir packages/mesen
git clone -q .superpowers/part2b/mesen-cut packages/mesen
git -C packages/mesen remote set-url origin https://github.com/tommitytom/RetroPlug-mesen.git
git submodule add -b main https://github.com/tommitytom/RetroPlug-mesen.git packages/mesen
git submodule absorbgitdirs packages/mesen
cat .gitmodules | tail -4
```

  - Expected: `git submodule add` reports "Adding existing repo at 'packages/mesen' to the index" and contacts no
    network.
  - `.gitmodules` ends with `[submodule "packages/mesen"]`, `path = packages/mesen`, the HTTPS URL and
    `branch = main`.
  - If `submodule add` insists on fetching, stop and report rather than pointing it elsewhere.
- [ ] **Step 6: The tree is unchanged.**

```bash
test "$(git -C packages/mesen rev-parse 'HEAD^{tree}')" = "$(git rev-parse '<cut>:packages/mesen')" && echo "same tree"
git diff --cached --stat | tail -2       # 1365+ deletions under packages/mesen, a gitlink and .gitmodules added
pnpm install --frozen-lockfile; echo "rc=$?"
ls packages/mesen/node_modules | head -3
```

- [ ] **Step 7: Build and the quick tiers.**

```bash
cmake --build build -j$(nproc) 2>&1 | tail -3
pnpm check:boundaries; echo "rc=$?"
node tools/check-doc-links.mjs; echo "rc=$?"
pnpm test:native; echo "rc=$?"
pnpm test:ui; echo "rc=$?"
pnpm test:plugin; echo "rc=$?"
```

  - Expected: all exit 0, except the known `app-cores` GBA BIOS case.
  - A rebuild after the swap should compile almost nothing, because the sources are byte-identical. A full recompile
    of `mesen` is fine (the paths' mtimes changed); a changed golden is not.
- [ ] **Step 8: Commit.**

```bash
git add .gitmodules packages/mesen
git status --short   # only deps/sameboy left
git commit -m "packages/mesen is its own repo (RetroPlug-mesen), mounted here as a submodule"
```

### Task 5: Docs say it is a submodule

**Files:**
- `AGENTS.md`, `README.md`.
- `spec/00-overview.md`, `spec/01-architecture.md` (if it says vendored), `spec/02-native-host.md`,
  `spec/06-build-test.md`, `spec/07-remaining-work.md`, `spec/09-cli-debugging.md`, `spec/14-hosts-harnesses.md`.
- `.claude/skills/cli-debug/SKILL.md`, `.claude/skills/feature-dev/SKILL.md`.
- `docs/downloadable-packs-loading-design.md`, `docs/downloadable-packs-part2-design.md`.

- [ ] **Step 1: AGENTS.md.**
  - Replace the Mesen marker rule and the Mesen LTO rule with ONE line:

```markdown
- **Mesen is the `packages/mesen` submodule (RetroPlug-mesen)**: its rules (the `RetroPlug:` markers, the upstream merge and `build:mesen-all`'s two modes, LTO) are [its AGENTS.md](packages/mesen/AGENTS.md), and its pointer is bumped like any submodule's ([spec/06](spec/06-build-test.md#build-gotchas)).
```

  - The file must stay under 200 lines.
- [ ] **Step 2: spec/06.**
  - The `mesen` row in the targets table gives the new path.
  - The vendored bullet becomes a short pointer: the core is in the Mesen repo under `deps/mesen`, at upstream
    `b9fa69d`; the rules are its `AGENTS.md`; RetroPlug's `tools/build-mesen-all-consoles.sh` is the merge's proof.
  - The LTO bullet keeps RetroPlug's facts (`release.yml` passes it, which binaries link `mesen`) and names
    `packages/mesen/native/CMakeLists.txt` as the option's home.
  - The submodule list and the clone note gain `packages/mesen`.
- [ ] **Step 3: spec/02.**
  - "Mesen is vendored in-tree (`deps/mesen`, not a submodule)" becomes: Mesen's core is in the Mesen repo, mounted at
    `packages/mesen`, under `deps/mesen`.
  - RetroPlug's edits are commits there, each marked `// RetroPlug:`.
  - The SimpleLock and compile-out text stays.
- [ ] **Step 4: spec/00, spec/01, spec/09, spec/14, README.**
  - **spec/00's package layout:** `packages/mesen` is a submodule.
  - **spec/09's "Patched vendor tree":** points to the submodule.
  - **spec/14:** a by-hand leg that edits Mesen commits in the submodule.
  - **README:** the layout and the clone line (`--recursive` already covers it).
  - Grep for the phrase "vendored" next to Mesen and fix each one:
    `git grep -n -i "vendored" -- spec README.md AGENTS.md | grep -i mesen`.
- [ ] **Step 5: The skills.** In `cli-debug` and `feature-dev`, "`deps/mesen` (vendored, edit directly)" becomes:
  `packages/mesen/deps/mesen`, in the Mesen submodule. Edit it there, commit on a branch in the submodule, and bump
  RetroPlug's pointer. Revert temporary instrumentation in the submodule before committing either.
- [ ] **Step 6: spec/07 and the designs.**
  - **spec/07:** delete the part 2 item's checklist line and its detail entry. The "Open from part 2a" items that are
    still open move to their own entries (the Node addon's is already one). The Mesen LTO comment was fixed in Task 1.
    The Python Reaper analyzers and the stale `.rpp` paths are not part 2's; leave them if spec/07 already lists them,
    and do not add them.
  - **The loading design's road:** part 2 is "Built" with this plan's link.
  - **The part 2 design:** a status line saying 2b is built.
- [ ] **Step 7: Check and commit.**

```bash
node tools/check-doc-links.mjs; echo "rc=$?"
wc -l AGENTS.md                      # under 200
grep -rn "$(printf "\342\200\224")" AGENTS.md README.md spec .claude/skills | head   # expect nothing new from this task
git add AGENTS.md README.md spec/00-overview.md spec/02-native-host.md spec/06-build-test.md spec/07-remaining-work.md \
  spec/09-cli-debugging.md spec/14-hosts-harnesses.md .claude/skills/cli-debug/SKILL.md \
  .claude/skills/feature-dev/SKILL.md docs/downloadable-packs-loading-design.md docs/downloadable-packs-part2-design.md
git commit -m "docs: Mesen is the RetroPlug-mesen submodule, and its rules are its own"
```

  Add `spec/01-architecture.md` only if Step 4 changed it.

### Task 6: Gate B, publish (needs the user)

- [ ] **Step 1: Ask the user.** One question, naming all four actions:
  1. Create the PUBLIC GitHub repo `tommitytom/RetroPlug-mesen`.
  2. Push its `main` (the rewritten history and the naming commit).
  3. Push RetroPlug's `feature/modularize` (Tasks 4 and 5).
  4. Run `build.yml`.

  Do nothing until they say yes.
- [ ] **Step 2: Publish the Mesen repo.**

```bash
gh repo create tommitytom/RetroPlug-mesen --public --description "RetroPlug's Mesen pack: NES, GBA, SMS and Game Gear over Mesen2"
git -C packages/mesen push -u origin main
git -C packages/mesen ls-remote origin main   # the sha RetroPlug's gitlink names
git ls-tree HEAD packages/mesen
```

- [ ] **Step 3: Push RetroPlug, then prove a fresh clone from GitHub populates the submodule.**

```bash
git push origin feature/modularize
git clone -q --recursive --branch feature/modularize https://github.com/tommitytom/RetroPlug.git .superpowers/part2b/fresh
test -f .superpowers/part2b/fresh/packages/mesen/deps/mesen/CMakeLists.txt && echo "submodule populated"
```

- [ ] **Step 4: CI.**

```bash
gh workflow run build.yml --ref feature/modularize
```

  - Wait in a background command that exits when the run completes, and write each job's conclusion to
    `.superpowers/part2b/ci-<run>.txt`.
  - Read every job. A red job is fixed in the right repo:
    - in the Mesen repo (then bump the pointer) when the fault is in the package;
    - in RetroPlug otherwise.
- [ ] **Step 5: Memory.** Update `project_downloadable_packs_direction.md` and its `MEMORY.md` line: part 2 DONE, the
  repo's URL, the cut sha, the CI run.

## After the reviews

- **Porting a branch's Mesen commits** (design section 5):
  1. Make a single-branch scratch clone of the branch and run `tools/mesen-history-filter.sh` on it.
  2. Commits the branch shares with `<cut>`'s history rewrite to the same shas as the Mesen repo's.
  3. Fetch the result into the Mesen repo and merge or rebase its own commits onto `main`.
  4. Then the branch drops its Mesen paths and bumps the pointer.
- **Old worktrees.** Switching a worktree between a branch from before the swap and one after it collides on
  `packages/mesen`:
  - Going to the submodule side, remove the tracked folder's leftovers first.
  - Coming back, run `git submodule deinit packages/mesen`.
  - A worktree that never switches is unaffected.
- **Not in 2b:** a standalone build of the Mesen repo and its own CI (part 3), moving tests (part 3), the Node addon's
  pack loading (spec/07), and the web build (which bakes Mesen in from the submodule at its merge).

## Design questions this plan found

1. **The earlier home.** The design names `packages/mesen/` and `deps/mesen/`. This plan also maps
   `packages/native/src/system/mesen/`, so the systems' blame survives (decision 3). Without
   it, every system file's history starts on 2026-11-07.
2. **Links into the submodule.**
   - spec/ links into `packages/mesen/deps/mesen/...` resolve in a checkout, but not on GitHub's web view.
   - The alternative is absolute URLs pinned to a Mesen commit, which go stale with every pointer bump.
   - This plan keeps relative links (decision 7).
3. **A staging gate.** Gate A spends one CI run before the cut, so the history that goes public ends on a commit CI
   has proved. Skipping it saves a run, but a red Windows job would then be fixed by a commit in the public repo.
