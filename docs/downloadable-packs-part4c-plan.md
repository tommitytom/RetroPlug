# Downloadable packs part 4c: going live. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A RetroPlug built from this branch runs `retroplug-cli pack install mesen` (or Settings > Packs > Available >
Install) against the real, signed index at `https://tommitytom.github.io/retroplug-packs/index.json`, downloads Mesen
0.1.0 from its GitHub Release, verifies and installs it, and boots a NES through it, proven on four platforms.

**Architecture:**
- **Five public steps, each asked for when it comes** (creating the index repo and its Pages; setting the signing secret;
  pushing Mesen's release workflow; tagging Mesen v0.1.0; opening Mesen's index entry PR). The user merges index PRs.
  Pushing RetroPlug's existing branches for CI stays pre-approved (part 4).
- **The key** is generated locally with the index repo's `tools/keygen.mjs` into `/workspaces/.retroplug-index-signing-key`
  (mode 0600; `/workspaces` survives a container rebuild and is not a git repo; beside `/workspaces/.ha_token`). The
  secret is set from that file without printing it; the user keeps the file as their backup. Only the public half
  enters RetroPlug (`PACK_INDEX_KEYS`).
- **Built-in key means tests must never reach the real index**: every test runner points `RETROPLUG_PACK_INDEX` at an
  unreachable loopback URL by default, and cases that meant "no key" pass `keys: []` explicitly.
- **The live proof is its own workflow** (`pack-index-live.yml`, by hand and weekly), not part of `build.yml`: it needs
  the network and a published Mesen at RetroPlug's API level, which a future level bump breaks until Mesen republishes.

**Tech Stack:** GitHub Actions (Pages, Releases, environments), `gh`, Node (the index tools), TypeScript, Bash.

---

## Where this sits

[The part 4 design](downloadable-packs-part4-design.md) section 6. 4a (`dc583118c`) and 4b (`e1d607485`, CI run
47964408795) are built. The index repo is local at `/workspaces/retroplug-packs` (`b8979f7`, 39 tests). The Mesen repo
(`packages/mesen`, `tommitytom/RetroPlug-mesen` main `bd191b2`) has no release; its `ci.yml` builds each platform's
archive as `build-ci/packs/mesen-0.1.0.rppack` (the same name on every platform) and signs the macOS one when the
`MACOS_*` secrets are set (they are: run 47930591822).

**The user's decisions (2026-12-08):** a key backup file in `/workspaces`; the live proof in a separate workflow; the
user reviews and merges index PRs.

## Decisions this plan makes

- **Mesen's release is `ci.yml` on a `v*` tag**, not a second workflow: the build matrix stays one definition. On a tag,
  the macOS leg must sign (a tag with `HAS_SIGNING` false fails), the tag must equal `v<pack.json version>`, and a final
  `release` job (needs every leg; `permissions: contents: write`) downloads the four artifacts, renames each to
  `mesen-<version>-<platform>.rppack`, and runs `gh release create v<version> <files> --title "Mesen <version>"
  --notes-file <notes>` (notes: the licence, the RetroPlug API level, the SDK commit, the SHA-256 of each file).
  `workflow_dispatch` gains a `dry_run` input that runs the same renaming and uploads the renamed set as one artifact,
  creating no release: the workflow is proven before a tag exists.
- **Mesen's SDK pin moves to Gate B** (`e1d607485`, whose run 47964408795 has the SDK artifacts) before the release, so
  0.1.0 is built against current RetroPlug (same API level 4).
- **The index entry** `packs/mesen.json` lists 0.1.0 with the four release asset URLs
  (`https://github.com/tommitytom/RetroPlug-mesen/releases/download/v0.1.0/mesen-0.1.0-<platform>.rppack`), sizes and
  SHA-256s taken from the downloaded assets; `name` "Mesen", `license` "GPL-3.0-only", `source`
  `https://github.com/tommitytom/RetroPlug-mesen`, a one-line description.
- **The first publish** sets the repo variable `FIRST_PUBLISH=true` before the merge and deletes it right after the
  publish run succeeds.
- **The live proof** downloads the `retroplug-sdk-<platform>` artifact of the latest successful `build.yml` run on
  `feature/modularize` (its `retroplug-cli`), runs `pack install mesen` on fresh roots, then renders a second of
  `bliptoaster.nes` (MIT; fetched from the Mesen repo at the release tag) and checks the WAV is not silent.

## Tasks

### Task 1: the key (local)

- [ ] In `/workspaces/retroplug-packs`, run `node tools/keygen.mjs /workspaces/.retroplug-index-signing-key`; confirm the
  file is mode 0600 (`stat -c %a`), that `/workspaces` is not inside a git work tree, and record only the printed public
  half in `.superpowers/part4/index-public-key.txt`. Never cat, echo or log the private file.

### Task 2: RetroPlug trusts the key, and no test can reach the real index

**Files:** `packages/retroplug/src/packs/index/indexKeys.ts`; the four runners (`scripts/run-tests.mjs`,
`scripts/run-native-tests.mjs`, `scripts/run-ui-tests.mjs`, `tools/run-cli-ts-tests.sh`); tests that assumed an empty
built-in list (grep for `NO_KEY_REFUSAL` and `trusts no index key` in `test/`, `test-ui/`, `test-native/`, `tools/`);
`test/packs/index-keys.test.ts` (new).

- [ ] **Step 1:** every runner sets `RETROPLUG_PACK_INDEX=http://127.0.0.1:9/index.json` (port 9, discard: refused at
  once) for its children unless a test sets its own; cases that assert the no-key refusal pass `keys: []` (or set the
  env key to empty where the CLI is under test: decide per case and keep each case's meaning); `packs-launch-check`
  now asserts the fetch failure text (`Index: the index could not be fetched (...)`), which its header already
  anticipates; the CLI e2e "no `RETROPLUG_PACK_INDEX_KEY`" case becomes "the built-in key does not verify a test index"
  (`the index's signature does not verify`).
- [ ] **Step 2:** `PACK_INDEX_KEYS = ["<public half>"]` with a comment naming the index repo and the rotation rule;
  `index-keys.test.ts` checks every built-in key decodes to 32 bytes, imports as Ed25519, and is not a small-order
  encoding (not all zero, not the identity `01 00..00`).
- [ ] **Step 3:** the whole local verify set (`.superpowers/part4/gate-b-verify.sh` copied to `gate-c-verify.sh`) exits
  0, and a grep of every test log for `tommitytom.github.io` finds nothing (no test touched the real index). Commit
  `packs: RetroPlug trusts the index key; no test reaches the real index`.

### Task 3: Mesen's release workflow (Mesen repo)

**Files:** `packages/mesen/.github/workflows/ci.yml`, `packages/mesen/sdk.json`, `packages/mesen/README.md`.

- [ ] Bump `sdk.json`'s pin to `e1d607485…` (full hash), the tag trigger, the tag/version check, the on-tag signing
  requirement, the `release` job and the `dry_run` input as Decisions describe. README: how a release is cut (bump
  `pack.json`'s version, tag `v<version>`, push the tag).
- [ ] **Ask the user** to push Mesen `main` (a new commit on an existing branch). Then dispatch `ci.yml` with
  `dry_run=true`, watch it, and check the artifact holds four files named `mesen-0.1.0-<platform>.rppack`, the macOS one
  signed (the leg's log shows notarization Accepted). Record in `.superpowers/part4/gate-c-mesen-dry.txt`.

### Task 4: the index repo goes public

- [ ] **Ask the user**, then: `gh repo create tommitytom/retroplug-packs --public --source /workspaces/retroplug-packs
  --push`; enable Pages with the Actions build type (`gh api -X POST repos/tommitytom/retroplug-packs/pages -f
  build_type=workflow`); create the `github-pages` environment with a deployment-branch policy of `main` only; set the
  environment secret `INDEX_SIGNING_KEY` from the key file (`gh secret set INDEX_SIGNING_KEY --env github-pages --repo
  tommitytom/retroplug-packs < /workspaces/.retroplug-index-signing-key`); set the variable `FIRST_PUBLISH=true`. Check
  with `gh api` that each exists (names only) and that `check.yml` and `publish.yml` are present. The repo's first
  push to `main` triggers `publish.yml`: it is expected to publish an index with no packs (or to be skipped if
  `packs/` is empty: check what the workflow does, and if it publishes an empty index, that is the first publish:
  delete `FIRST_PUBLISH` after it succeeds).

### Task 5: Mesen v0.1.0

- [ ] **Ask the user**, then tag `v0.1.0` on Mesen `main` and push the tag. Watch `ci.yml`; on success the release
  exists with four assets. Download them into a scratch folder, check each opens (`unzip -l`), its `pack.json` says
  `mesen` `0.1.0`, and record sizes and SHA-256s in `.superpowers/part4/mesen-0.1.0-assets.txt`.

### Task 6: Mesen's index entry

- [ ] **Ask the user**, then on a branch of the index repo add `packs/mesen.json` (Decisions), run `npm test` and
  `node tools/check.mjs` against `main`'s `packs/` locally, push the branch and open the PR. Watch `check.yml` until
  green. **The user reviews and merges.** After the merge, watch `publish.yml`; delete `FIRST_PUBLISH` if it is still
  set; fetch `index.json` and `index.json.sig` from Pages and verify them with the RetroPlug CLI built in Task 2
  (`retroplug-cli pack search mesen` with no index env: the built-in key and the real index) on fresh roots: it lists
  `mesen 0.1.0`.

### Task 7: the live proof

**Files:** `.github/workflows/pack-index-live.yml` (RetroPlug).

- [ ] The workflow: `workflow_dispatch` and a weekly `schedule`; a four-platform matrix on the same runners as
  `build.yml`; downloads the latest successful `build.yml` run's `retroplug-sdk-<platform>` on `feature/modularize`
  (`gh run download`, `GH_TOKEN: ${{ github.token }}`, `actions: read`); fresh `RETROPLUG_PACKS_DIR` and
  `RETROPLUG_PACKS_CACHE_DIR`; `retroplug-cli pack install mesen` (exit 0, `mesen 0.1.0 installed`); `pack list` shows
  it loaded; fetch `bliptoaster.nes` from the Mesen repo at `v0.1.0`; `retroplug-cli render` one second of it to a WAV
  and check the WAV is not silent (the CLI's own `analyze-capture` level, above its floor). No secrets.
- [ ] Locally: the same commands by hand against the live index on Linux x64 (record in
  `.superpowers/part4/live-local.txt`). Push RetroPlug (pre-approved), dispatch `build.yml` (Gate C) and then
  `pack-index-live.yml`; both green on all platforms. Record in `.superpowers/part4/gate-c-ci.txt`.

### Task 8: docs and memory

- [ ] spec/06 (the live workflow; the runners' default unreachable index; the key and its rotation), spec/07 (part 4
  done: delete the 4c clauses and the "a release cut before part 4 has no NES ... no way yet to get the pack" clause;
  add any open items found), AGENTS.md if the key-backup location needs a line (it is the user's secret: never read,
  printed or moved by an agent), the part 4 design's status (built) and section 6 as it happened, the loading design's
  road (part 4 built), the index repo's README (the live URL, the publish history). Commit; push (pre-approved);
  update memory.

## Open questions

- A future `RP_API_LEVEL` bump makes the live workflow fail until Mesen republishes at the new level; that failure is
  the reminder, not noise.
- The SDK pin in Mesen moves forward only when someone bumps it; a release is built against the pin.

## Changes from the plan review

The review is `.superpowers/part4/plan-review-4c.md`; where this section and a task differ, this section wins. The
user pre-approved every public step of this plan (2026-12-08); they still merge index PRs.

- **Task 1 (M1):** the key file goes in a 0700 folder: `/workspaces/.retroplug-index-key/signing-key` (0600).
- **Task 2 (I4, I5, I6, M4):** the runners' default `RETROPLUG_PACK_INDEX` is a missing file under each run's scratch
  folder (fails at once everywhere, no network), not port 9; `fetch-index.test.ts`'s default-location case saves,
  clears and restores the env, and a new case asserts the runner default is in force; no case relies on an empty
  `RETROPLUG_PACK_INDEX_KEY` (it falls back to the built-in key): "no key" cases pass `keys: []`; `packs-launch-check`
  waits with `pumpUntil` and asserts the fetch failure; `NO_KEY_REFUSAL` drops "yet" (and its tests follow).
- **Task 3 (I2, I7, I8):** work on a branch of the Mesen repo (its AGENTS.md), merged to `main` before tagging; a
  `RETROPLUG_MESEN_LTO` knob in `tools/ci.sh`, on for tag and `dry_run` builds; the `release` job sets `GH_TOKEN:
  ${{ github.token }}` on itself, uses `gh release create --verify-tag --repo`, and asserts exactly four archives
  before renaming; signing is required on `dry_run` too; every leg checks the tag (or the dry run's version) against
  `pack.json` early; mind that a dispatch on `main` and a push run there share a concurrency group.
- **Task 4 (I1, I9, I11, M5, M8):** commit `packs/.gitkeep` (build-index reads the folder) and make an empty `packs/`
  build an empty index; check the Pages action versions exist (`gh api repos/actions/<name>/releases`); create the repo
  WITHOUT `--push`, then Pages (workflow build type), the `github-pages` environment with a `main`-only branch policy,
  the secret, `FIRST_PUBLISH=true`, and only then push; confirm the Pages URL has no custom domain; after the first
  publish, `retroplug-cli pack search` (Task 2's build, no index env) on fresh roots exits 0 with `no packs match`,
  which proves the secret matches the committed public key; then delete `FIRST_PUBLISH`.
- **Task 5 (I3, M6, M7):** right after the release, probe a download of each asset through txiki's fetch on all four
  CI platforms (GitHub redirects to a long signed URL; `httpclient.c` copies the path into a `PATH_MAX` buffer, 1024 on
  macOS): the live workflow's first run is that probe, and a failure there is fixed in txiki before the entry PR merges;
  record each archive's `apiLevel`; leave releases mutable (immutable releases are a repo setting the user can turn on).
- **Task 7 (B1, B2, I10):** the proof is behaviour, not a render: check out `tommitytom/RetroPlug-mesen` at `v0.1.0` and
  run its `test/cli` `app-play-nes` case (it drives MIDI into BlipToaster and checks the level) with the CLI and the
  installed pack (no `--pack`); the workflow has `workflow_dispatch`, `schedule` (effective once the branch lands on the
  default branch) and a `push` trigger on its own path, so the push that adds it runs it on this branch; the branch to
  take the SDK from is an input defaulting to the pushing ref; Linux legs install `libasound2t64` and `libffi8`;
  Windows runs under bash with `fetch-sdk.sh`'s relative-name tar handling; pick the newest successful `build.yml` run
  whose artifacts have not expired.
- **Task 8 (I7):** bump RetroPlug's `packages/mesen` pointer to the tagged commit; spec/07 notes the live workflow's
  schedule waits for the default branch.
