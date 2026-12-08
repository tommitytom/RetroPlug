# Downloadable packs part 5c: going live. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mesen 0.1.1 publishes ROM rules for its four platforms, held by a test to agree with its own detectors; its
index entry carries the version with `provides` and `romRules`; the live workflow proves `pack for-rom` finds Mesen
for a `.nes` from the published index.

**Architecture:**
- **The SDK exports the matcher** (`parseRomRules`, `romRulesProblems`, `matchRules`, `memoryReader` and the rule
  types), so Mesen's test runs the code the offers run instead of a copy that can drift.
- **Mesen pins the SDK of that commit**, which also turns on the pack build's `romRules` check for its CI and its
  release build.
- **Mesen's staged folder follows `pack.json`'s version** (CMake reads it), so a release bumps `pack.json` and
  `package.json` only.
- **Then the public steps**, in order: Mesen's branch merges to `main`, `v0.1.1` is tagged and released, the index PR
  adds 0.1.1 (the user merges, CI signs and publishes), and RetroPlug moves its `packages/mesen` pointer and the live
  workflow to 0.1.1.

**Tech Stack:** TypeScript (the CLI's SDK, Mesen's `test/cli`), CMake, GitHub Actions, the index repo's Node tools.

---

## Where this sits

[The part 5 design](downloadable-packs-part5-design.md) sections 1 and 7, after 5a ([plan](downloadable-packs-part5a-plan.md))
and 5b ([plan](downloadable-packs-part5b-plan.md)). The survey is `.superpowers/part5/survey-5c.md` (RetroPlug
`0ee109565`, Mesen `6ca5d37` = `v0.1.0`). Part 4c's plan (`docs/downloadable-packs-part4c-plan.md`) is the precedent
for the release order.

**The user's decisions:** pushes for CI and 5c's public steps (the Mesen tag and release, opening the index PR) are
pre-approved; the user merges index PRs.

**Decisions this plan makes** (the design's text differs, and the design doc is updated to say so):
- **The GBA rule tests the 32 logo bytes at `0x04`**, the detector's own test, not the `0x96` at `0xB2` the design
  names: a rule stricter than the detector would miss a ROM Mesen opens, and the test holds them equal.
- **The SMS and Game Gear rules are their extensions alone.** A rule cannot read the header's region nibble that tells
  them apart, and both platforms are `extensionOnly`, so Mesen opens any `.sms` as sms and any `.gg` as gg when no
  header says otherwise. A `.gg` whose header says Master System opens as sms and is offered as gg: the same pack, a
  different label, recorded in spec/07.
- **The NES rule is `.nes` with the iNES magic.** The detector ignores the extension, so a `.bin` with the magic
  opens as nes but gets no offer; offers only ever see the pack's extensions (the dialogs' filter), so the test states
  agreement over files with one of the platforms' extensions.

## Global rules

Every implementer reads `.superpowers/part5/implementer-rules.md` first. In the Mesen repo (`packages/mesen`, its own
git repo) the same rules hold, plus its `AGENTS.md`: work on the branch `rom-rules` (create it from `origin/main`,
which is `6ca5d37`), tests import only `retroplug-cli` and `pack:mesen/*`, helpers sit flat in `test/cli`.

## File map

- RetroPlug `packages/retroplug/cli/sdk.ts`, `cli/sdk-types.d.ts`: the four exports and the rule types.
- RetroPlug `cli/sdkSurfaceCheck.ts`, `tools/fixtures/ts-harness-sdk/tests/rom-rules.test.ts` and its leg in
  `tools/run-cli-ts-tests.sh`.
- RetroPlug spec/09 (the SDK's surface), if it lists exports.
- Mesen `sdk.json`, `native/CMakeLists.txt`, `pack.json`, `package.json`, `test/cli/rom-rules.test.ts`, `README.md`.
- RetroPlug `packages/mesen` pointer, `.github/workflows/pack-index-live.yml`, spec/06, spec/07, the part 5 design's
  status and section 7, the loading design's road.
- Index repo `/workspaces/retroplug-packs` `packs/mesen.json` (branch `add-mesen-0.1.1` from `origin/main`).

---

### Task 1: the SDK exports the ROM rule matcher (RetroPlug)

**Files:** `packages/retroplug/cli/sdk.ts`, `packages/retroplug/cli/sdk-types.d.ts`, a CLI-tier test, spec/09 if it
lists the SDK's exports.

- [ ] **Read** `cli/sdk.ts` (the barrel), `cli/sdk-types.d.ts` (hand-curated declarations the SDK ships),
  `cli/sdkSurfaceCheck.ts` (the surface test: "Add a line here whenever you add to the SDK surface"; its two-way name
  check covers values only, so types and signatures need `Exact` lines, as `connectN8` and `keepAlive` have), and
  `tools/run-cli-ts-tests.sh` sections 5 and 5c.
- [ ] **Write the failing test** `tools/fixtures/ts-harness-sdk/tests/rom-rules.test.ts` (beside `sdk.test.ts` and
  `surface-3b.test.ts`), and give it a leg of its own in `tools/run-cli-ts-tests.sh` modelled on section 5c (a temp
  project folder, the file copied by name, `"$CLI" test ...`, `check ... 0 $?`, `contains ... "# 1 passed, 0 skipped,
  0 failed"` with the real count). The test imports `{ test, expect, parseRomRules, romRulesProblems, matchRules,
  memoryReader }` from `"retroplug-cli"`. **Both grammar functions take a second, required argument**, the pack's
  platforms (`romRules.ts:127,152`: `(list: unknown, platforms: readonly string[])`), as the halves tool passes
  `provides.platforms`. Cases: `parseRomRules([{ platform: "nes", extensions: [".nes"], bytes: [{ at: 0, hex:
  "4e45531a" }] }], ["nes"])` gives one rule and `romRulesProblems` of the same gives `[]`; `await matchRules(rules,
  "a.nes", memoryReader(new Uint8Array([0x4e, 0x45, 0x53, 0x1a])))` equals `[0]` and the same bytes as `a.gba` equal
  `[]`; `romRulesProblems([{ extensions: [] }], [])` is non-empty; a rule naming a platform not in the list is a
  problem. Write the platform ids in the test file only (`test/source-literals` scans `cli/`).
- [ ] **Run it** (`pnpm test:cli-ts`); it fails (no export).
- [ ] **Export** from `cli/sdk.ts`:
  ```ts
  // A pack's ROM rules (pack.json's romRules, docs/downloadable-packs-part5-design.md section 1): the grammar and the
  // matcher the offers run, so a pack's own test can hold its rules to its detectors.
  export { parseRomRules, romRulesProblems } from "../src/packs/resolve/romRules";
  export type { RomRule, BytesTest, FindTest } from "../src/packs/resolve/romRules";
  export { matchRules, memoryReader } from "../src/packs/resolve/matchRom";
  export type { RomReader } from "../src/packs/resolve/matchRom";
  ```
  Declare the same in `sdk-types.d.ts` in that file's style, with the types spelled out (it cannot import from `src`):
  `parseRomRules(list: unknown, platforms: readonly string[]): RomRule[]`, `romRulesProblems(list: unknown, platforms:
  readonly string[]): string[]` (check the real return types). Add `Exact` lines to `cli/sdkSurfaceCheck.ts` for the
  four types and for `typeof` each of the four functions; spell no platform id or extension there.
- [ ] **Run** `pnpm test:cli-ts`, `pnpm typecheck`, `pnpm check:boundaries` and `pnpm test source-literals`
  (exit 0 each).
- [ ] **Docs:** where spec/09 lists the SDK's exports, add these four in one line.
- [ ] **Commit:** `cli: the SDK exports the ROM rule grammar and matcher`

**Then (controller):** push `feature/modularize`, `gh workflow run build.yml --ref feature/modularize`, wait for green
on all five jobs; that commit is Mesen's new SDK pin.

### Task 2: Mesen's rules, their test, the SDK pin and 0.1.1 (Mesen repo, branch `rom-rules`)

**Files:** `sdk.json`, `native/CMakeLists.txt`, `pack.json`, `package.json`, `test/cli/rom-rules.test.ts`, `README.md`.

- [ ] **Branch:** in `packages/mesen`, `git fetch origin && git switch -c rom-rules origin/main`.
- [ ] **Pin:** `sdk.json`'s `commit` becomes the full hash of Task 1's commit (the controller gives it), the one whose
  `build.yml` run is green.
- [ ] **The staged folder follows `pack.json`:** in `native/CMakeLists.txt`, `RP_MESEN_PACK_DIR` (`:124`, inside
  `retroplug_add_test_binary`, which comes before `retroplug_pack(mesen TS_HALVES)`) becomes
  `RP_MESEN_PACK_DIR="$<TARGET_PROPERTY:retroplug-mesen-pack,RP_PACK_DIR>"` (the pack target's staged folder,
  `cmake/packs.cmake:326`; RetroPlug's `packages/native/CMakeLists.txt:475` reads it the same way; a generator
  expression resolves at generate time, so the order does not matter). Check the property holds the version folder
  and the define keeps its quoting. The comment at `:128` stops naming `0.1.0` (`build/packs/mesen/<version>/`).
  No `CONFIGURE_DEPENDS` is needed: `retroplug_pack_module` already adds the manifest (`cmake/packs.cmake:128`).
- [ ] **Write the failing test** `test/cli/rom-rules.test.ts`. It runs from the repo root (as `pack.test.ts` does):
  ```ts
  // The ROM rules pack.json publishes (RetroPlug's docs/downloadable-packs-part5-design.md section 1) agree with this
  // pack's own detectors: a file with one of the platforms' extensions matches exactly the rule of the platform the
  // detectors place it on, and none when they place it nowhere. The index offers Mesen by the rules; Mesen opens a
  // ROM by the detectors.
  import { test, expect, bootSession, parseRomRules, romRulesProblems, matchRules, memoryReader } from "retroplug-cli";
  ```
  - Read `pack.json` with the backend's file read (as `rom-bytes.test.ts` reads bytes; decode as UTF-8 and
    `JSON.parse`). Expect `romRulesProblems(pack.romRules, pack.provides.platforms)` to equal `[]` and
    `parseRomRules(pack.romRules, pack.provides.platforms).length` to equal `pack.romRules.length` (both take the
    pack's platforms as a required second argument; nothing typechecks the tests, so a missing one throws at run time).
  - `classify(bytes, ext)`: the descriptors of `(await import("pack:mesen/consoles")).default.consoles`, sorted by
    `detect.rank`, each run on `bytes.subarray(0, detect.prefixBytes)` with `ext`, the first non-null answer wins;
    with none, the platform whose `extensionOnly` is set and whose `extensions` include `ext`; else `null`. This is
    RetroPlug's `classifyRom` for a whole buffer (its `detectAt` passes the extension only to the deepest tier, which
    is the Sega detector, the only one that reads it).
  - `matched(bytes, name)`: the `platform` of each rule index `matchRules(rules, name, memoryReader(bytes))` returns.
  - **Cases**, each asserting `matched` equals `classify` (as a one-element list, or `[]` for null):
    1. every tracked ROM in `test/roms` (`bliptoaster*.nes` x6, `smsggdj_v0_45.sms`, `smsggdj_v0_45.gg`), read whole;
       also assert the expected platform (nes x6, sms, gg), so a detector change cannot make both sides agree on null;
    2. a synthetic GBA: `0xC0` bytes, the logo (copy the 32 bytes from `ts/consoles.ts`'s `GBA_LOGO`) at `0x04`, as
       `x.gba` (gba);
    3. the same bytes with the logo's last byte changed, as `x.gba` (null);
    4. 16 KiB of zeros as `x.nes` (null); `nesRom()` from `./fixtures.js` as `x.nes` (nes);
    5. 32 KiB of zeros as `x.sms` (sms, the extension-only fallback) and as `x.gg` (gg);
    6. the `.nes` fixture's bytes named `x.txt`: `matched` is `[]` (no rule lists `.txt`). This case does not compare
       with `classify`, which places it on nes: the rules speak only for the platforms' extensions.
  - Also assert each rule's `extensions` equal its platform's `extensions` in the consoles half, and every platform
    in `pack.json`'s `provides.platforms` has exactly one rule.
- [ ] **Run it** with the local SDK (below); it fails (no `romRules`).
- [ ] **Add the rules** to `pack.json`, after `provides`:
  ```json
  "romRules": [
    { "platform": "nes", "extensions": [".nes"], "bytes": [{ "at": 0, "hex": "4e45531a" }] },
    { "platform": "gba", "extensions": [".gba"],
      "bytes": [{ "at": 4, "hex": "24ffae51699aa2213d84820a84e409ad11248b98c0817f21a352be199309ce20" }] },
    { "platform": "sms", "extensions": [".sms"] },
    { "platform": "gg", "extensions": [".gg"] }
  ],
  ```
  (Check the 64 hex digits against `GBA_LOGO` byte by byte.)
- [ ] **Version:** `pack.json` and `package.json` `version` become `0.1.1`. README's "Cutting a release" keeps saying
  bump `pack.json`; add "and `package.json`" if it does not, and drop any mention of the CMake path.
- [ ] **Verify locally:** the SDK from RetroPlug's own build of Task 1's commit: in `/workspaces/cuttlefish`,
  `cmake --build build --target retroplug-sdk -j$(nproc)` (the archive is `build/sdk/retroplug-sdk-linux-x64.tar.gz`),
  then in `packages/mesen`: `RETROPLUG_SDK_ARCHIVE=/workspaces/cuttlefish/build/sdk/retroplug-sdk-linux-x64.tar.gz
  tools/fetch-sdk.sh /workspaces/cuttlefish/.superpowers/part5/sdk-5c` and
  `CC=gcc-13 CXX=g++-13 RP_PARITY_REQUIRE_TARGET=1 tools/ci.sh /workspaces/cuttlefish/.superpowers/part5/sdk-5c
  /workspaces/cuttlefish/.superpowers/part5/mesen-build-5c` (exit 0; the halves tool's rule check runs in it; the
  new test is in `test/cli`). Also make the check refuse a bad rule once by hand (`"hex": "4e4"`), see the build
  fail with `pack.json's romRules`, and restore.
- [ ] **Commits** (Mesen repo, by name): `Pin the SDK of RetroPlug's part 5c, which exports the ROM rule matcher`
  (sdk.json); `The staged pack folder follows pack.json's version` (CMakeLists.txt, README); `ROM rules for the four
  platforms, held to the detectors by a test` (pack.json rules, the test); `Mesen 0.1.1` (the two versions).
- [ ] **Do not push.** Report the four hashes.

**Then (controller):** push `rom-rules` (a branch push runs no Mesen CI); `gh workflow run ci.yml -R
tommitytom/RetroPlug-mesen --ref rom-rules -f dry_run=true` green (all four `pack` legs with LTO, signing, the
`release` job's four archives; one dispatch only, since two on one ref cancel each other); `git push origin
rom-rules:main` (a fast-forward; the local `main` is stale) and its push run green; tag `v0.1.1` on that commit and push the tag; the release run publishes "Mesen 0.1.1"
with four archives. Record the run ids and the asset sizes and hashes in `.superpowers/part5/mesen-0.1.1-assets.txt`.

### Task 3: the index entry (index repo, controller)

- [ ] `git -C /workspaces/retroplug-packs fetch && git -C /workspaces/retroplug-packs switch -c add-mesen-0.1.1
  origin/main`.
- [ ] Download the four release archives into a new empty folder under `.superpowers/part5/mesen-0.1.1/`;
  `node tools/fields.mjs <linux-x64 archive>` prints `provides` and `romRules`; run it on all four and check they
  print the same.
- [ ] Add the version `0.1.1` to `packs/mesen.json` after `0.1.0` (unchanged), shaped as 0.1.0 is (`apiLevel` 4, the
  four `archives` with `url`, `sha256`, `size`), plus the printed fields.
- [ ] `npm test` and `node tools/check.mjs <origin/main's packs, extracted> packs` (exit 0 each; the check downloads
  and compares).
- [ ] Commit `Mesen 0.1.1: its ROM rules and platforms`, push the branch, open PR "Mesen 0.1.1" whose body says what
  changed and that the check compares the fields with the archives (no attribution line, as PRs #1 and #3); wait for
  its check to go green; tell the user it is ready to merge. Wait for the merge and the publish run.

### Task 4: RetroPlug follows (RetroPlug)

**Files:** `packages/mesen` pointer, `.github/workflows/pack-index-live.yml`, spec/06, spec/07, the part 5 design,
the loading design's road.

- [ ] **Pointer (controller, not the implementer: the implementer rules forbid pointer bumps):** `packages/mesen`
  moves to the `v0.1.1` commit (check `git -C packages/mesen log 6ca5d37..v0.1.1` is exactly Task 2's four commits).
  The in-tree build follows the version (RetroPlug's runners read `packages/mesen/pack.json`); build
  `retroplug-mesen-pack` and run `pnpm test:native:packs`, `pnpm test:ui:packs` and `pnpm test:cli-ts:packs`
  (exit 0 each). Commit `mesen: the pointer moves to v0.1.1, with its ROM rules`. A reused build folder may hold a
  stale `packs/mesen/0.1.0/`; `tools/build-mesen-all-consoles.sh:84` takes the first folder it finds, so check it.
- [ ] **The live workflow:** `MESEN_TAG: v0.1.1`; the install grep becomes `mesen 0.1.1 installed`; between the `pack
  search` lines and `pack install mesen` (`pack-index-live.yml:104-105`):
  ```sh
  # The index's ROM rules name Mesen for a .nes before it is installed (part 5c); for-rom exits 0 with or without a
  # match, so the grep is the proof.
  "$cli" pack for-rom mesen/test/roms/bliptoaster.nes | tee "$home/for-rom.txt"
  grep -q "mesen opens .* as nes" "$home/for-rom.txt"
  ```
- [ ] **Docs:** spec/06's live-index text names 0.1.1 and the `for-rom` check; `build/packs/mesen/0.1.0` becomes
  `build/packs/mesen/<version>` in `spec/02-native-host.md:1814`, `spec/06-build-test.md:1471` and
  `spec/14-hosts-harnesses.md:174`; spec/07 drops "5c remains" and the
  stale "`rom-rules` branch is unpushed" clause, keeps the rule-vs-detector line reworded to say Mesen's test holds
  them, and adds: an `.sms`/`.gg` whose header names the other machine is offered under its extension's platform; an
  installed Mesen 0.1.0 provides nothing in the index's eyes until it updates. The part 5 design's status line says 5c
  is built, and sections 1 and 7 say what the build did differently (the GBA logo, the Sega extensions). The loading
  design's road marks part 5 done.
- [ ] **Commits (the implementer):** `ci: the live index proof runs pack for-rom on 0.1.1`; `docs: part 5c is built:
  Mesen's rules are live`.

**Then (controller):** push; `gh workflow run build.yml --ref feature/modularize` green; the live workflow (its push trigger) green on all four platforms.
Record in `.superpowers/part5/gate-c-ci.txt`.

## Gate C

- RetroPlug `build.yml` green on Task 1's commit and on Task 4's tip.
- Mesen's dry run green on `rom-rules`, its `main` push run green, the `v0.1.1` release run green with four archives.
- The index PR's check green; after the merge, the publish run green.
- `pack-index-live.yml` green on all four platforms with the `for-rom` grep.
