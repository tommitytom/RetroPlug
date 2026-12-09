# Downloadable packs part 6a-2: pack-carried ROMs. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a pack's `pack.json` may list the ROMs it carries (`roms`: `{ file, name, license, licenseFile }`); a pack
build stages ROMs its repo built into `roms/` and refuses a listed ROM it did not build, a path outside the pack, a
missing licence file and a file over 4 MiB; the index repo's check repeats those on the archive and an index version
carries its ROMs' names and licences, which the install confirm shows beside the pack's; Load..., Add Instance and
Replace Instance gain a "From Installed Packs" submenu beside them, which copies the picked ROM into
`<user data>/roms/<pack id>/` (never over an existing copy) and loads the copy; `retroplug-cli pack roms [<id>]` lists
them; `retroplug-cli pack new` scaffolds into `retroplug/` inside an existing repo. Nothing binary is committed: the
fixture ROMs are generated at build time.

**Architecture:**
- **One grammar, three readers, as `romRules` has.** `packages/retroplug/src/packs/packRoms.ts` has no imports: the pack
  build's staging tool transpiles it (as `build-pack-halves.mjs` does `romRules.ts`), the client parses with it, and
  the index repo keeps a JS copy (`tools/lib/packRoms.mjs`), both held to one case file
  (`tools/fixtures/pack-roms/cases.json` here, `test/fixtures/pack-roms-cases.json` there, byte copies).
- **Native learns nothing.** `parsePackManifest` ignores unknown top-level members (`PackManifest.cpp:24-28`), the
  nesting limit is 32 (`:116`) and `roms` is two deep, `PackArchive` unpacks every entry as a file (`:229-251`) within
  20000 entries and 1 GiB (`PackArchive.hpp:28-32`), and the archive is the version folder whole
  (`cmake/pack-archive.cmake`), so `roms/` rides every route already. No API level change.
- **The pack build stages.** `retroplug_pack_module(... ROMS <file>...)` (and `retroplug_pack(... ROMS ...)`) defines
  `<target>-roms`, a target that runs `tools/stage-pack-roms.mjs` on every build: it holds the stamped template's
  `roms` to the grammar and to the given files, copies them into `<version dir>/roms/` by file name, removes what no
  entry names, then checks the folder (each file present, non-empty, at most 4 MiB; each licence file present). The
  halves build and the module depend on it, so the archive never holds a refused set.
- **The client reads the pack's own `pack.json`.** The loaded packs and their folders come from `__rp_packState`
  (`packListing()` rows, `status: "loaded"`, `dir`); `src/packs/roms/packRomList.ts` reads each folder's `pack.json`
  through the backend and keeps the good entries whose files exist. The menu and `pack roms` share it.
- **The index carries what the confirm shows.** An index version gains `roms: [{ name, license }]`, equal to the
  archive's `pack.json` projected (the index check holds it), so the install confirm can show a ROM's licence before
  anything downloads.

**Tech Stack:** TypeScript (txiki, the pure tier, test-ui), Node 22+ (the staging tool, the index repo with Node 20+),
CMake, Bash (`tools/run-cli-ts-tests.sh`), GitHub Actions.

---

## Where this sits

[The part 6 design](downloadable-packs-part6-design.md) section 3 ("Pack-carried ROMs", the template's `retroplug/`
convention included) and its share of section 9's 6a gate ("pack ROMs (the build and index checks' refusals, a UI test
that picks a pack ROM and loads a copy while the pack folder is untouched, `pack roms`)"). 6a-1 is built
([its plan](downloadable-packs-part6a1-plan.md); tip `29e1a7ba4`, its CI running). Section 4 (the fixture tracker cart
and the shell's tests that ride a cart) is 6a-3's, though 6a-1's plan grouped it with section 3; 6a-3 also carries
section 5 (the carts leave the products, Mesen 0.2.0). Every file:line here was read at `29e1a7ba4` on 2026-12-09.

**What is 6b's, not this plan's:** BlipToaster's `retroplug/` folder and its six ROMs (base, VRC6, VRC7, S5B, N163,
MMC5), its CI building and staging them (`retroplug_pack(bliptoaster TS_HALVES ROMS ...)` against the SDK), the release
attaching the ROMs as plain assets, and its index entry. 6a-2 proves the whole path with fixture packs only: the
console fixture's cart (`consolefix-cart`) in the tree, and the out-of-tree `approach-c` fixture through the SDK.

**Two repos.** RetroPlug (`/workspaces/cuttlefish`, `feature/modularize`) and the index repo
(`/workspaces/retroplug-packs`, a branch `pack-roms` off `origin/main`, a PR the agent merges once its check is green,
pre-approved by the user). The index's format change lands in both (the index repo's AGENTS.md): RetroPlug's client
parses `roms` tolerantly, so either may land first; Task 9 opens the PR after RetroPlug's grammar and client exist.

**Pushes:** the gate pushes `feature/modularize` and dispatches `build.yml` (pre-approved). Never force-push; never
touch `main` of either repo directly; never edit `.github/workflows/pack-index-live.yml`.

## Global rules

Every implementer reads `.superpowers/part6/implementer-rules.md` first (Task 0 extends it for the index repo). Each
task is one commit, made by the implementer, staging files by name, with the commit message the task gives and no
attribution. Comments and docs wrap at 120 columns, use no em dash, and never say "step N". No Python.

## Decisions this plan makes

- **The grammar** (`packRoms.ts`, held by the case file):
  - `roms` is an array of at most 32 entries, each an object with exactly `file`, `name`, `license` and `licenseFile`,
    all strings.
  - `file` is `roms/` and a file name: 1 to 64 of `A-Z a-z 0-9 . _ -`, not starting with a dot. A ROM lives in
    `roms/` only, by name, so staging is a copy by file name and no entry reaches a subfolder.
  - `licenseFile` is a relative path inside the pack: 1 to 4 segments joined by `/`, each 1 to 64 of
    `A-Z a-z 0-9 . _ -` and not starting with a dot, 128 characters at most. So `..`, `.`, an empty segment, a leading
    `/`, a drive letter and a backslash are all refused ("a path outside the pack"). It may be `roms/LICENSE` (staged
    with the ROMs) or the pack's root `LICENSE` (staged by `retroplug_pack`'s `LICENSE`).
  - A path segment (the ROM's file name, each licence path part) is also refused when it ends in `.`, or when its
    lowercased stem (the text before its first `.`) is a Windows device name: native's `windowsAlias` set
    (`PackArchive.cpp:34-45`: `con prn aux nul com0-9 lpt0-9 conin$ conout$`; the superscript forms cannot pass the
    ASCII pattern). Native's archive reader refuses those on every platform, so a pack holding one would pass the
    build and the index and then fail every install.
  - `name` and `license` are 1 to 64 printable ASCII characters.
  - Two entries naming one `file`, or a `file` naming any entry's `licenseFile`, compared lowercased (native refuses
    a case-fold clash, `PackArchive.cpp:159`), is a problem: a ROM `roms/license` beside a licence `roms/LICENSE` is
    refused. Entries sharing one `licenseFile` are fine.
  - The file checks (pack build and index check): each `file` present, non-empty and at most 4194304 bytes; each
    `licenseFile` present.
  - The index's projection, `roms: [{ name, license }]`, has its own small grammar in the same file (at most 32, the
    same text rules).
  - **Closed for the checks, open for the client.** The `*Problems` functions (the pack build, the index check)
    refuse an unknown key in an entry; the client's `parse*` functions keep the known keys and ignore the rest, as
    `indexFormat.ts:1-4` promises for the index, so a later additive key (a `size`, a `platform`) hides no ROM from
    today's From Installed Packs, `pack roms` or install confirm.
- **Staging is by file name, from a `ROMS` list of files.** A cart repo's CI builds its ROMs first (BlipToaster's
  `make all-mappers`) and passes the outputs: `retroplug_pack(bliptoaster TS_HALVES ROMS <files>)`. A ROM built by a
  target of the same CMake project is ordered by `add_dependencies(<pack target>-roms <its target>)`. The tool refuses,
  each naming the pack: a listed `file` no `ROMS` entry is named after ("pack.json lists roms/x.nes, which ROMS does
  not name"), a `ROMS` file that does not exist ("roms/x.nes was not built: <path> does not exist"), a `ROMS` file no
  entry's `file` or `licenseFile` names, two `ROMS` files of one name, `ROMS` given with no `roms` member, and every
  grammar and file problem. A failed check removes `roms/`, so no later step archives a partial set.
- **The staging target always runs** (an `add_custom_target` without OUTPUT), copying only a file whose bytes differ,
  so a ROM rebuilt outside CMake is picked up and the tool's own message, not Ninja's "missing and no known rule",
  reports a ROM that was not built.
- **Native is unchanged.** The installer does not hold the `roms` list: the index check refuses a bad one before it is
  published, and the client drops a bad entry and an entry whose file is missing. spec/07 records the installer gap.
- **The fixture ROMs are generated.** `consolefix-cart` carries `cartfix.rpfix` (`RPFX\x1a\x01\x00\x00CARTFIX `) and
  `cartfix-battery.rpfix` (`RPFX\x1a\x01\x01\x00CARTFIXB`, the battery flag so a test can save SRAM beside the copy),
  written at build time by `packages/native/test/packs/console-fixture/cart/tools/make-rom.mjs` (CMake cannot write a
  NUL byte), with the fixture's `LICENSE` staged as `roms/LICENSE`. Both match the cart's own rule (`CARTFIX` within
  bytes 8 to 16), so the cart's ROMs are its carts. `approach-c` carries one generated file through the SDK, with its
  root `LICENSE` as the licence file.
- **Where the copies go.** `<user data>/roms/<pack id>/`, where `<user data>` is the parent of the packs data root
  `__rp_packHost` reports (`PackDirs.cpp:87-114`): `$XDG_DATA_HOME/retroplug/roms` (`~/.local/share/retroplug/roms`),
  `~/Library/Application Support/RetroPlug/roms`, `%LOCALAPPDATA%\RetroPlug\roms`. Every test runner sets
  `RETROPLUG_PACKS_DIR` to `<scratch>/packs` (`run-ui-tests.mjs:363`, `run-tests.mjs:41`, `run-native-tests.mjs:293`,
  `run-cli-ts-tests.sh:121`), so a test's copies land in `<scratch>/roms` and never in the user's folder. Computed in
  TS from `packHostInfo().data` (trailing separators stripped first); no native change and no new variable. An empty
  data root (no HOME or LOCALAPPDATA) refuses the pick with a notice.
- **The copy rule** (`copyPackRom`): candidates `<root>/<id>/<name><ext>`, then `<name>-<version><ext>`, then
  `<name>-<version>-2<ext>` up to `-9`. All nine are scanned for one whose bytes equal the pack's ROM, which is used
  as it is; only when none matches is the first absent one written (`writeFileAtomic`) and used (so a deleted
  `-1.0.0` beside an equal `-1.0.0-2` writes no duplicate); a candidate holding other bytes is never written. Nine
  taken names refuse the pick. The pack's file is re-checked (present, 1 to 4194304 bytes) before anything is written.
  So a project keeps the ROM it was made with, a changed ROM from a newer version lands as
  `bliptoaster-vrc6-0.2.0.nes`, and a copy the user changed (a patched ROM) is left alone.
- **The rows sit beside Load..., Add Instance and Replace Instance, not inside them.** Each of the three stays the
  one-press action it is today, so the recorded menu trees and every test that presses `Load...` keep working; a
  submenu row follows it when some loaded pack carries a ROM: `Load From Installed Packs` (start and instance menus),
  `Add From Installed Packs`, `Replace From Installed Packs` (only where Replace Instance shows, each ROM row behind the
  same song guard). Inside: per pack, a read-only header `<pack name> <version>`, then one row per ROM `<name> -
  <license>`, packs fenced by separators, in load order. The design's "gain a submenu" is read as this; the menu
  re-keys on its visible ids (`Menu.tsx:201,592`), so a row that appears after a live install remounts cleanly (no
  `StableSlot` needed; AGENTS.md's `insertChildBefore` gotcha).
- **"Installed" means loaded by this process**, installed or development: a development pack's ROMs are how an author
  tries them, and a ROM of a pack that did not load is not offered (the pack's roles would be missing).
- **Picking runs the same path as browsing.** `FileSelection` gains `resolvePath`, `addPath` and `replacePath`, the
  halves of `resolveLoad`, `browseAdd` and `browseReplace` after the dialog, which the browse methods now call. So a
  copy with a `<copy>.rplg` beside it loads that project, a ROM nothing opens offers its pack (`offerRom`), and Add
  inherits the link group.
- **The confirm's ROM lines.** `SetMember` gains `roms?` (only when non-empty, so existing equality tests hold);
  `memberRows` adds `ROM: <name> (<license>)` per ROM after the pack's Source line (the offer modal and Suggested
  Pack); `setLines` adds `  ROM: <name> (<license>)` under its member's line (`pack install <id>`'s confirm,
  `for-rom`); Settings > Packs > Available's details add the same lines for the version Install would install.
  `IndexVersion.roms` is optional likewise.
- **`pack roms [<id>]`** prints, per loaded pack carrying a ROM, `<id> <version> (<name>)` then one row per ROM,
  `  <name>  <license>  <path>` (name and licence padded to the group's widest; the path is the file in the pack's
  folder). With an id: a pack this process did not load exits 1 (`pack roms: <id> is not loaded`), a loaded pack with
  none prints `<id> carries no ROM` and exits 0. None at all: `no loaded pack carries a ROM`. No `--json` (nothing
  needs it yet).
- **`pack new`'s layout.** With no `[dir]`: inside a git work tree (a `.git` entry, folder or file, at the
  working directory or above, the user's home never counting as a root), the target is `<that root>/retroplug`;
  outside one, `./<id>` as today. The in-repo layout is used whenever the target lies below a `.git` that is not
  the target itself (an explicit dir included): everything but the template's top-level `.github/` (GitHub reads
  only the repo root's), and the output says to add a job with `working-directory: retroplug` running
  `tools/fetch-sdk.sh` and `tools/ci.sh`, modelled on the template's workflow. A dedicated pack repo gets the whole
  template at its root: a folder outside any work tree, or the root of an empty clone (`pack new <id> .`, where a lone
  `.git` does not make the folder non-empty).
- **The index repo's size check** reads an entry with `unzip -p <archive> <path>` under a `maxBuffer` of 4 MiB + 1;
  `execFileSync` throws `ENOBUFS` past it, which reads as over the limit (output of exactly 4 MiB + 1 bytes reads
  cleanly and is over the limit too). The grammar admits no wildcard character (`*?[`), so `unzip`'s pattern
  matching cannot widen a path.

## File map

| Area | Files |
|---|---|
| grammar | `packages/retroplug/src/packs/packRoms.ts` (new), `tools/fixtures/pack-roms/cases.json` (new), `packages/retroplug/test/packs/pack-roms.test.ts` (new) |
| pack build | `tools/stage-pack-roms.mjs` (new), `cmake/packs.cmake`, `cmake/sdk/stage-sdk.cmake`, `packages/native/test/packs/console-fixture/{CMakeLists.txt,README.md,cart/pack.json,cart/tools/make-rom.mjs (new)}`, `packages/retroplug/test/script/stage-pack-roms.test.ts` (new) |
| index client and confirm | `packages/retroplug/src/packs/index/indexFormat.ts`, `src/packs/resolve/{resolve.ts,offerText.ts,setText.ts}`, `src/packs/packIndexPage.ts`, `tools/fixtures/pack-index/make-index.js`, `test-ui/_packIndexFixture.ts`, `test/packs/{index-fields,offer-text,resolve,pack-index-page}.test.ts`, `test-ui/packs-set-confirm.test.ts`, `tools/run-cli-ts-tests.sh` |
| listing and CLI | `packages/retroplug/src/packs/roms/packRomList.ts` (new), `cli/sessions/pack.ts`, `test/packs/pack-rom-list.test.ts` (new), `test/cli/{pack-tool.test.ts,recorded-help.json}`, `tools/run-cli-ts-tests.sh` |
| copy and menu | `packages/retroplug/src/packs/roms/packRomCopy.ts` (new), `src/fileSelection.ts`, `ui/app/packRoms.ts` (new), `ui/screens/menu/menuDefs.ts`, `ui/App.tsx`, `test/packs/pack-rom-copy.test.ts` (new), `test/menu/pack-roms.test.ts` (new) |
| UI proof | `packages/retroplug/test-ui/packs-rom-pick.test.ts` (new), `scripts/run-ui-tests.mjs` |
| SDK proof | `tools/fixtures/approach-c-pack/{CMakeLists.txt,pack.json,tools/ci.sh,README.md}` |
| pack new | `packages/retroplug/cli/sessions/pack.ts`, `test/cli/{pack-tool.test.ts,recorded-help.json}`, `templates/pack/README.md`, `tools/run-cli-ts-tests.sh` |
| index repo | `/workspaces/retroplug-packs/{tools/lib/packRoms.mjs (new),tools/lib/format.mjs,tools/lib/fields.mjs,tools/lib/archive.mjs,tools/check.mjs,tools/fields.mjs,testlib/helpers.mjs,test/pack-roms.test.mjs (new),test/fixtures/pack-roms-cases.json (new),test/check.test.mjs,test/format.test.mjs,README.md}` |
| docs | spec/02, 03, 05, 06, 07, 09; the part 6 design's status and section 3 |

---

### Task 0: the plan and the rules (controller)

- [ ] **Commit this plan:** `git add docs/downloadable-packs-part6a2-plan.md && git commit -m "docs: part 6a-2's
  plan"`.
- [ ] Append to `.superpowers/part6/implementer-rules.md` (gitignored):

```markdown
## 6a-2 additions

- The index repo is /workspaces/retroplug-packs. Work on the branch `pack-roms`, made from `origin/main`
  (`git -C /workspaces/retroplug-packs fetch origin && git -C /workspaces/retroplug-packs switch -c pack-roms
  origin/main`). Node built-ins only, no npm dependencies, Node 20 floor, `npm test` to verify. Its AGENTS.md binds.
- Push the index branch and open its PR only in the task that says so; merge it only once its `check` workflow is
  green, with `gh pr merge --merge`. Never push to its `main`.
- `INDEX_SIGNING_KEY` and /workspaces/.retroplug-index-key/ are never read, echoed or touched.
- A ROM, a .rpfix or any binary is never committed: fixture ROMs are generated by the build or by a test.
```

### Task 1: the `roms` grammar, held to a shared case file

**Files:** create `packages/retroplug/src/packs/packRoms.ts`, `tools/fixtures/pack-roms/cases.json`,
`packages/retroplug/test/packs/pack-roms.test.ts`.

- [ ] **The module.** No imports (the staging tool transpiles it alone, `build-pack-halves.mjs:43-50` shows how), its
  header modelled on `romRules.ts:1-5` (one grammar for three readers; the index repo's `tools/lib/packRoms.mjs` is a
  copy held to the same cases). Exports:

```ts
export interface PackRom {
  readonly file: string;        // roms/<name>
  readonly name: string;
  readonly license: string;
  readonly licenseFile: string; // a path inside the pack
}
/** What an index version carries of each ROM: what the install confirm shows. */
export interface RomLicence { readonly name: string; readonly license: string }
export const PACK_ROM_LIMITS = { roms: 32, bytes: 4194304, text: 64, path: 128 } as const;

/** The problems of a whole `roms` list, each "roms...: <reason>"; [] for a good one. */
export function packRomsProblems(list: unknown): string[];
/** The good entries in order (each a fresh object of the four keys), at most 32; a non-array is []. An unknown key
 *  in an entry is ignored (only packRomsProblems refuses it). A list with a duplicate keeps the first entry of a
 *  file. */
export function parsePackRoms(list: unknown): PackRom[];
/** The problems of a good list against the folder or archive it describes: `sizeOf(path)` is the file's size, or
 *  undefined when there is none. Each "roms[i].file: ..." or "roms[i].licenseFile: ...". */
export function packRomFileProblems(roms: readonly PackRom[], sizeOf: (path: string) => number | undefined): string[];
/** The index's projection of a list. */
export function romLicencesOf(roms: readonly PackRom[]): RomLicence[];
/** The problems of an index version's `roms`, each "roms...: <reason>". */
export function romLicencesProblems(list: unknown): string[];
/** The good entries of an index version's `roms`; a non-array is []. */
export function parseRomLicences(list: unknown): RomLicence[];
```

  The patterns: `const NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}$/;` a file is `"roms/" + NAME`; a licence path is
  1 to 4 `NAME` segments joined by `/`, at most 128 characters; every segment also passes `reservedSegment` (ends in
  `.`, or its lowercased stem before the first `.` is in `WINDOWS_DEVICES`, a copy of native's set in
  `PackArchive.cpp:34-45` with a comment naming it); text is `/^[\x20-\x7e]{1,64}$/`. The reasons, exactly (the case
  file holds them):
  - `roms: must be an array`; `roms: must hold at most 32 ROMs`
  - `roms[i]: must be an object`; `roms[i].<key>: unknown key` (the problems only: the parse ignores the key)
  - `roms[i].file: must be roms/ and a file name of 1 to 64 of A-Z, a-z, 0-9, ., _ and -, not starting with a dot`
  - `roms[i].licenseFile: must be a path inside the pack: 1 to 4 parts of 1 to 64 of A-Z, a-z, 0-9, ., _ and -, none
    starting with a dot, joined by /, at most 128 characters`
  - `roms[i].file: <file> is a name Windows reserves (a device name, or a trailing .)` (and the same for
    `licenseFile`)
  - `roms[i].name: must be 1 to 64 printable ASCII characters` (and the same for `license`)
  - `roms[j].file: <file> is listed twice` (the later entry); `roms[j].file: <file> clashes with roms[i]'s licence
    file <path>` (compared lowercased)
  - file problems: `roms[i].file: <file> is not in the pack`, `roms[i].file: <file> is empty`,
    `roms[i].file: <file> is <n> bytes, over the limit of 4194304`, `roms[i].licenseFile: <path> is not in the pack`
  - the projection: the same `roms`, `roms[i]` and text reasons, its known keys `name` and `license`.
- [ ] **The case file** `tools/fixtures/pack-roms/cases.json`: `{ "good": [...], "bad": [{ "rom": ..., "problem":
  "roms[0]...." }], "licencesGood": [...], "licencesBad": [{ "entry": ..., "problem": ... }] }`. `good` holds at
  least 4 entries (a licence in `roms/`, the root `LICENSE`, a three-part licence path, a name with spaces and
  parentheses). `bad` holds at least 16 single-entry cases, among them: an unknown key; each of the four keys missing
  and non-string; `file` of `x.nes`, `roms/a/b.nes`, `roms/../pack.json`, `/etc/passwd`, `roms\\x.nes`, `roms/.x`,
  `roms/` plus 65 characters, `roms/a*.nes`, `roms/con.nes`, `roms/aux`, `roms/x.`, `roms/LPT1.bin`; `licenseFile` of
  `../LICENSE`, `/LICENSE`, `a//b`, `C:/x`, `.git/x`, `nul/x`, `roms/x.`, five parts; a `name` with a control
  character and one of 65 characters; an empty `license`. Each bad case carries `"kept": true|false`: whether the
  client's parse still keeps the entry (true only for an unknown key, whose entry the parse keeps with its four
  known keys). `licencesBad` at least 6, an unknown-key case among them marked `kept`.
- [ ] **The test** `test/packs/pack-roms.test.ts`, modelled on `test/packs/rom-rules.test.ts` (the case file imported
  at bundle time): every good list has no problem and is kept whole; every bad case has exactly its problem and is
  dropped, or kept without the unknown key when its case says `kept`; a bad entry among good ones is dropped and the
  order kept; a ROM `roms/license` beside a licence `roms/LICENSE` is the clash problem; 33 entries is the one list
  problem and 32 are
  kept; a non-array is one problem and `[]`; a duplicate file (`roms/A.nes` after `roms/a.nes`) is
  `roms[1].file: roms/A.nes is listed twice` and the first is kept; `packRomFileProblems` over a fake `sizeOf` gives
  each of the four file reasons, and nothing for 1 and 4194304 bytes; `romLicencesOf` projects; the projection's cases.
- [ ] **Verify** (exit 0 each): `pnpm test packs/pack-roms`, `pnpm typecheck`, `pnpm check:boundaries`,
  `pnpm test source-literals`.
- [ ] **Commit:** `packs: the grammar of a pack's roms list, held to a shared case file`

### Task 2: the pack build stages a pack's ROMs, and the console fixture's cart carries two

**Files:** create `tools/stage-pack-roms.mjs`, `packages/native/test/packs/console-fixture/cart/tools/make-rom.mjs`,
`packages/retroplug/test/script/stage-pack-roms.test.ts`; modify `cmake/packs.cmake`, `cmake/sdk/stage-sdk.cmake`,
`packages/native/test/packs/console-fixture/{CMakeLists.txt,README.md,cart/pack.json}`.

- [ ] **The tool.** `node tools/stage-pack-roms.mjs <pack.json template> <version dir> [--rom <file>]...`, exporting
  `stagePackRoms({ template, outDir, roms })` for the test, its grammar loaded as `build-pack-halves.mjs:43-50` loads
  `romRules.ts` (esbuild from the tool's own `node_modules` resolution, so the SDK's copy works). Its header says what
  it is (the pack build's half of docs/downloadable-packs-part6-design.md section 3) and that it owns `roms/` alone. In
  order, every refusal an `Error` whose message lines each begin `<id>: `:
  1. Read the template; `roms` absent with no `--rom`: return (nothing to do). Absent with `--rom`: refuse
     `ROMS names <n> files, and pack.json lists no roms`.
  2. `packRomsProblems(roms)`: refuse each as `pack.json's <problem>`.
  3. Index the `--rom` files by base name; two of one name: refuse `ROMS names two files called <name>`.
  4. For each entry's `file` (`roms/<name>`): no `--rom` named `<name>`: refuse `pack.json lists roms/<name>, which
     ROMS does not name`; the source missing: `roms/<name> was not built: <source> does not exist`. A `--rom` whose
     name no entry's `file` nor `licenseFile` (`roms/<name>`) names: `ROMS names <source>, which pack.json's roms does
     not list`. Collect every problem of this step before refusing.
  5. Stage: `mkdirSync(<outDir>/roms)`, copy each named source whose bytes differ from the staged file (or which is
     absent), and remove every file in `roms/` that is not one of them.
  6. `packRomFileProblems(parsed, (p) => <size of outDir/p, or undefined>)`: any problem removes `<outDir>/roms` whole
     and refuses each as `<problem>` (so a licence outside `roms/`, such as the root `LICENSE`, must already be in the
     folder: `retroplug_pack_module`'s `LICENSE` copies it at configure).
  The CLI form prints the message and exits 1; usage errors exit 2, as the halves tool's do (`:504-523`).
- [ ] **CMake.** In `retroplug_pack_module` (`cmake/packs.cmake:119-120`) add `ROMS` to the multi-value keywords and
  document it in the header comment (`:98-118`): "ROMS names the files staged into the folder's roms/ by file name
  (tools/stage-pack-roms.mjs), checked against the manifest's roms member on every build; a ROM a target of the same
  project builds is ordered with add_dependencies(<target>-roms <that target>)". After the halves block (`:173-235`),
  before `if(M_NO_LIBRARY)` (`:237`):

```cmake
    # A pack's ROMs (docs/downloadable-packs-part6-design.md section 3): staged into roms/ by tools/stage-pack-roms.mjs,
    # which holds the manifest's roms member to the files given and the folder to the limits. It runs on every build and
    # rewrites a file only when its bytes change, so a ROM rebuilt outside CMake is picked up and a ROM that was not
    # built is reported by the tool rather than by the generator.
    string(JSON _roms_type ERROR_VARIABLE _roms_err TYPE "${_json}" roms)
    if(RP_PACK_PLATFORM AND (M_ROMS OR NOT _roms_err))
        if(M_NO_LIBRARY AND NOT M_TS_HALVES)
            message(FATAL_ERROR "retroplug_pack_module(${target}): a pack with ROMs needs a pack target (TS_HALVES or "
                                "a library)")
        endif()
        set(_rom_args "")
        foreach(_rom IN LISTS M_ROMS)
            get_filename_component(_rom "${_rom}" ABSOLUTE BASE_DIR "${CMAKE_CURRENT_SOURCE_DIR}")
            list(APPEND _rom_args --rom "${_rom}")
        endforeach()
        add_custom_target(${target}-roms
            COMMAND ${NODE_EXECUTABLE} "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/../tools/stage-pack-roms.mjs"
                    "${_work}/${target}.pack.json" "${_dir}" ${_rom_args}
            COMMENT "Staging ${target}'s ROMs into ${_dir}/roms"
            VERBATIM)
        if(TARGET ${target}-halves)
            add_dependencies(${target}-halves ${target}-roms)
        endif()
    elseif(EXISTS "${_dir}/roms")
        # A pack that dropped its ROMs: no staging target runs to clear roms/, so the configure does, and the archive
        # (the folder whole) carries no stale ROM.
        file(REMOVE_RECURSE "${_dir}/roms")
    endif()
```

  and after `add_library(${target} MODULE ...)` (next to `add_dependencies(${target} ${target}-halves)`): `if(TARGET
  ${target}-roms) add_dependencies(${target} ${target}-roms) endif()`. In `retroplug_pack` (`:378-427`): parse `ROMS`
  as a multi-value keyword, pass `ROMS ${P_ROMS}` (when given) to both `retroplug_pack_module` calls, and say so in its
  header comment (`:369-377`). The NO_LIBRARY wrapper target depends on `-halves`, which now depends on `-roms`.
- [ ] **The SDK.** `cmake/sdk/stage-sdk.cmake:58-66`: copy `tools/stage-pack-roms.mjs` beside the halves tool, and
  `packages/retroplug/src/packs/packRoms.ts` into `${OUT_DIR}/packages/retroplug/src/packs` (with the comment "The
  roms grammar the staging tool checks a pack's roms with").
- [ ] **The fixture ROMs.** `cart/tools/make-rom.mjs <out> <title> [--battery]` writes 16 bytes: `RPFX`, `0x1a`,
  version `1`, flags (`1` with `--battery`, else `0`), `0`, then the title, exactly 8 ASCII characters (refuse any
  other length), making the out folder. In `console-fixture/CMakeLists.txt`, before the cart's
  `retroplug_pack_module` (`:22-29`):

```cmake
# The cart's ROMs, generated (no ROM is committed): two carts of the fixture format the cart's own rule matches
# (CARTFIX within bytes 8..16), the second with the battery flag, as a cart repo's CI builds its ROMs before the pack.
set(_cart_roms "${CMAKE_CURRENT_BINARY_DIR}/cart-roms")
set(_make_rom "${CMAKE_CURRENT_SOURCE_DIR}/cart/tools/make-rom.mjs")
add_custom_command(
    OUTPUT "${_cart_roms}/cartfix.rpfix" "${_cart_roms}/cartfix-battery.rpfix"
    COMMAND ${NODE_EXECUTABLE} "${_make_rom}" "${_cart_roms}/cartfix.rpfix" "CARTFIX "
    COMMAND ${NODE_EXECUTABLE} "${_make_rom}" "${_cart_roms}/cartfix-battery.rpfix" "CARTFIXB" --battery
    DEPENDS "${_make_rom}"
    COMMENT "Writing the console fixture cart's ROMs"
    VERBATIM)
add_custom_target(retroplug-consolefix-cart-rom-files
    DEPENDS "${_cart_roms}/cartfix.rpfix" "${_cart_roms}/cartfix-battery.rpfix")
```

  and the cart's call gains `ROMS "${_cart_roms}/cartfix.rpfix" "${_cart_roms}/cartfix-battery.rpfix"
  "${CMAKE_CURRENT_SOURCE_DIR}/LICENSE"`, then `if(TARGET retroplug-consolefix-cart-pack-roms)
  add_dependencies(retroplug-consolefix-cart-pack-roms retroplug-consolefix-cart-rom-files) endif()`. The file's header
  comment says the cart carries two generated ROMs.
- [ ] **The cart's manifest** (`cart/pack.json`), after `romRules`:

```json
  "roms": [
    { "file": "roms/cartfix.rpfix", "name": "Cart fixture", "license": "MIT", "licenseFile": "roms/LICENSE" },
    { "file": "roms/cartfix-battery.rpfix", "name": "Cart fixture (battery)", "license": "MIT",
      "licenseFile": "roms/LICENSE" }
  ],
```

  The README's table row for `cart/` and a sentence under "The ROM": the cart's two ROMs are written at build time by
  `cart/tools/make-rom.mjs` (no ROM of the cart is committed).
- [ ] **The test** `test/script/stage-pack-roms.test.ts`, spawning node as `build-pack-halves.test.ts:40-44` does,
  each case in a fresh `mkdtemp` folder with a template and sources it writes (no fixture file): a good stage (two ROMs
  and `roms/LICENSE` staged, a stale `roms/old.nes` removed, an unchanged file's mtime kept on a second run); each
  refusal of the tool's list above, matched on its text: a listed ROM not named by ROMS, a ROMS file that does not
  exist, a ROMS file nothing lists, two ROMS files of one name, ROMS with no `roms` member, a grammar problem
  (`roms/../pack.json`, and `roms/con.nes`), a missing licence file (`licenseFile: "LICENSE"` with none in the
  folder), a 4194305-byte ROM (written with `Buffer.alloc`), an empty ROM; after a refused file check, `roms/` is
  gone.
- [ ] **Verify** (exit 0 each): `pnpm test script/stage-pack-roms`, `pnpm test script/build-pack-halves`;
  `cmake --build build --target retroplug-consolefix-cart-pack retroplug-consolefix-pack -j$(nproc)`, then
  `ls build/packs/consolefix-cart/1.0.0/roms` prints `LICENSE cartfix-battery.rpfix cartfix.rpfix` and
  `od -An -c build/packs/consolefix-cart/1.0.0/roms/cartfix-battery.rpfix` shows `R P F X 032 001 001 \0 C A R T F I X
  B`; the cart rides these suites, so run them: `pnpm test:native:packs`, `pnpm test:ui:packs`, `pnpm test:ui packs`
  (the runner's filter matches `packs` and its `packs-*` slugs; `packs-` matches none and exits 1),
  `pnpm test:cli-ts:packs`, `pnpm test:cli-ts`; `cmake --build build --target retroplug-sdk -j$(nproc)` and `tar tzf
  build/sdk/retroplug-sdk-linux-x64.tar.gz | grep -E 'tools/stage-pack-roms.mjs|src/packs/packRoms.ts'` prints both;
  `pnpm typecheck`, `pnpm check:boundaries`.
- [ ] **Commit:** `packs: a pack build stages the ROMs its repo built into roms/, and refuses a set it cannot hold`

### Task 3: an index version carries its ROMs' licences, and the install confirm shows them

**Files:** `packages/retroplug/src/packs/index/indexFormat.ts`, `src/packs/resolve/{resolve.ts,offerText.ts,
setText.ts}`, `src/packs/packIndexPage.ts`, `tools/fixtures/pack-index/make-index.js`,
`packages/retroplug/test-ui/{_packIndexFixture.ts,packs-set-confirm.test.ts}`,
`test/packs/{index-fields,offer-text,resolve,pack-index-page}.test.ts`, `tools/run-cli-ts-tests.sh`.

- [ ] **The format.** `IndexVersion` (`indexFormat.ts:15-22`) gains `readonly roms?: readonly RomLicence[]`;
  `version()` (`:97-117`) sets it from `parseRomLicences(v.roms)` only when that is non-empty. The header comment's
  "a field this client does not know is ignored" stays true; a malformed `roms` reads as none, as `romRules` does.
- [ ] **The set.** `SetMember` (`resolve.ts:21-27`) gains `readonly roms?: readonly RomLicence[]`, set at the member
  push (`:184-190`) from the chosen version's `roms` when non-empty.
- [ ] **The texts.** `memberRows` (`offerText.ts:37-39`): after Source, `ROM: ${plain(r.name)} (${plain(r.license)})`
  per ROM. `setLines` (`setText.ts:14-21`): each member's line followed by `  ROM: <name> (<license>)` per ROM (plain
  text, as the caller already passes each line through `plain`). `indexPage` (`packIndexPage.ts:96-107`): the details
  of a row with a chosen version gain the same `ROM: ...` lines from that version (look it up in `e.versions`).
- [ ] **The fixtures carry it.** `make-index.js:79-86`: `if (meta.roms) v.roms = meta.roms.map((r) => ({ name: r.name,
  license: r.license }));` and its header (`:10-12`) names `roms`. `_packIndexFixture.ts`'s `StagedManifest`
  (`:16-22`) gains `roms?: { name: string; license: string }[]` and the version (`:56-63`) carries the projection when
  present.
- [ ] **Tests.** `index-fields.test.ts`: a version's `roms` reads as written; a non-array reads as none and a bad entry
  (a 65-character name) is dropped; an entry with an unknown key is kept with its two known keys (the format's "a field
  this client does not know is ignored"); absent is `undefined`. `offer-text.test.ts`: `memberRows` and `setLines` with
  `roms` (exact lines). `resolve.test.ts`: a member's `roms` comes from its chosen version, and is absent with none.
  `pack-index-page.test.ts`: the Available row's details end with the ROM lines. `packs-set-confirm.test.ts` (it
  installs `consolefix-cart`'s set from a served index, whose manifest now lists two ROMs): the confirm shows `ROM: Cart
  fixture (MIT)` and `ROM: Cart fixture (battery) (MIT)`. `run-cli-ts-tests.sh` 10c (`:1275-1279`, the set install
  without `--yes`): `contains_line` on `$TMP/p5-noyes.out` for `  ROM: Cart fixture (MIT)` under the consolefix-cart
  line.
- [ ] **Verify** (exit 0 each): `pnpm test packs`, `pnpm test menu`, `pnpm test:ui packs-set-confirm`,
  `pnpm test:ui:packs packs-set-confirm`, `pnpm test:cli-ts`, `pnpm test:cli-ts:packs`, `pnpm typecheck`,
  `pnpm check:boundaries`.
- [ ] **Commit:** `packs: an index version carries its ROMs' licences, and the install confirm shows them`

### Task 4: the loaded packs' ROMs, and `retroplug-cli pack roms`

**Files:** create `packages/retroplug/src/packs/roms/packRomList.ts`, `test/packs/pack-rom-list.test.ts`; modify
`packages/retroplug/cli/sessions/pack.ts`, `test/cli/{pack-tool.test.ts,recorded-help.json}`,
`tools/run-cli-ts-tests.sh`.

- [ ] **The list.**

```ts
// The ROMs the loaded packs carry (docs/downloadable-packs-part6-design.md section 3): each loaded pack's own pack.json
// read from its folder, its roms member parsed (packRoms.ts), and an entry kept only when its file and its licence
// file are in the folder. Pure over the rows and the file calls; the menu (ui/app/packRoms.ts) and `pack roms` read it.
export interface PackRomEntry extends PackRom {
  /** The ROM in the pack's folder. */
  readonly path: string;
}
export interface PackRomGroup {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly dir: string;
  readonly roms: readonly PackRomEntry[];
}
export function packRomGroups(
  rows: readonly PackRow[],
  files: Pick<Backend, "readFile" | "fileExists">,
): PackRomGroup[];
```

  Rows with `status === "loaded"` and a `dir`, in their order; `pack.json` read with `files.readFile(joinPath(dir,
  "pack.json"))`, a read or parse failure skipping the pack; a group only when one entry survives; `name` is the row's
  name, else the id.
- [ ] **The verb.** `PackArgs` (`pack.ts:47-55`) gains `{ verb: "roms"; id?: string }`; `parsePackArgs`: `roms` with
  at most one operand, else `pack roms: expected at most one pack id`; `USAGE` (`:57-59`) names `roms [id]`. An
  exported pure `romLines(groups: readonly PackRomGroup[], id?: string, loaded?: boolean): string[]` formats the
  decisions' output. `run` (`:549-593`): `roms` reads `packRomGroups(packListing().rows, session.backend)`; an id not
  among the loaded rows throws `pack roms: <id> is not loaded`. HELP (`:297-330`) gains the usage line `retroplug-cli
  pack roms [id]` after `list` and a body entry: `roms     the ROMs the loaded packs carry (or <id>'s): each one's
  name, licence and file in the pack's folder. Load..., Add Instance and Replace Instance's From Installed Packs
  copies one into the user's roms folder and opens the copy`.
- [ ] **Recorded help.** Build the CLI (`cmake --build build --target retroplug-cli -j$(nproc)`), then set the `pack`
  entry's `help` in `test/cli/recorded-help.json` to `build/bin/retroplug-cli pack --help`'s output with a node
  one-liner (read the JSON, replace that one string, write it back with the file's own indentation); `git diff` shows
  only that string.
- [ ] **Tests.** `pack-rom-list.test.ts` (a `MockBackend` seeded with pack folders): a loaded pack's good entries in
  order with their paths; a bad entry and an entry whose file is missing are dropped; an entry whose licence file is
  missing is dropped; a refused or not-loaded row is ignored; an unreadable `pack.json` skips the pack; no ROMs, no
  group. `pack-tool.test.ts`: the parse cases above, and `romLines` for none, one group, two groups, a named pack with
  none and the padding. `run-cli-ts-tests.sh` 10c, after the set install (`:1292-1317`): `pki pack roms` exits 0 and
  holds `consolefix-cart 1.0.0 (Console fixture cart)` and a line holding `Cart fixture (battery)  MIT` and
  `$PK2/consolefix-cart/1.0.0/roms/cartfix-battery.rpfix`; `pki pack roms consolefix` prints `consolefix carries no
  ROM` and exits 0; `pki pack roms nope` exits 1 with `pack roms: nope is not loaded`.
- [ ] **Verify** (exit 0 each): `pnpm test packs/pack-rom-list`, `pnpm test cli`, `pnpm test:cli-ts`,
  `pnpm test:cli-ts:packs`, `pnpm typecheck`, `pnpm check:boundaries`.
- [ ] **Commit:** `cli: pack roms lists the ROMs the loaded packs carry`

### Task 5: From Installed Packs copies a pack's ROM and opens the copy

**Files:** create `packages/retroplug/src/packs/roms/packRomCopy.ts`, `ui/app/packRoms.ts`,
`test/packs/pack-rom-copy.test.ts`, `test/menu/pack-roms.test.ts`; modify `src/fileSelection.ts`,
`ui/screens/menu/menuDefs.ts`, `ui/App.tsx`.

- [ ] **The copy.**

```ts
/** The user's roms folder: beside the packs data root (<data>/../roms), or "" when there is none. */
export function romsRootOf(packsData: string): string;
/** romsRootOf(packHostInfo()?.data ?? ""). */
export function romsRoot(): string;
export type RomCopy = { readonly path: string; readonly copied: boolean } | { readonly refused: string };
/** The pack ROM's copy under <root>/<pack id>/: the first candidate (<name><ext>, <name>-<version><ext>, then
 *  <name>-<version>-2<ext> up to -9) holding the same bytes, else the first absent one, written. A candidate holding
 *  other bytes is never written. */
export function copyPackRom(
  files: Pick<Backend, "readFile" | "writeFileAtomic" | "fileExists">,
  root: string,
  pack: { readonly id: string; readonly version: string },
  rom: PackRomEntry,
): RomCopy;
```

  `romsRootOf` strips trailing `/` and `\` before `dirname`. Refusals (the notice body): `there is no user data folder
  to copy <name> into (HOME or LOCALAPPDATA is unset)`, `<path> cannot be read`, `<path> is empty`,
  `<path> is over 4194304 bytes`, `every copy name for <file name> in <folder> is taken`, `<candidate> cannot be
  written`. Names from `stem` and `extension` (`@retroplug/core/path` through `src/pathUtil`).
- [ ] **FileSelection** (`fileSelection.ts:85-125`): `resolvePath(path: string, explicitSav?: string): ResolvedLoad`
  (the sibling-project decision of `resolveLoad`, which now calls it after `pickRom`), `addPath(path, parentId?,
  explicitSav?): SelectionOutcome` (`browseAdd`'s body after the pick), `replacePath(id, path, explicitSav?):
  SelectionOutcome` (`browseReplace`'s). A path is classified first (`classifyKind`): a non-ROM is `{ kind: "error",
  path }`. The browse methods' behaviour does not change.
- [ ] **The UI's view.** `ui/app/packRoms.ts`: `export interface PackRomsView { readonly root: string; readonly groups:
  readonly PackRomGroup[] }` and `currentPackRoms(files)`, cached on the identity of `currentPackListing()`
  (`ui/app/packActions.ts:44-48`), whose cache already moves with the pack status and contributions revisions, so a
  menu build reads no file twice.
- [ ] **The menu.** `MenuContext` (`menuDefs.ts:79-125`) gains `packRoms?: () => PackRomsView` ("the ROMs the loaded
  packs carry, for From Installed Packs; a menu test's context leaves it out and no row shows"); `App.tsx:368-387`
  passes `packRoms: () => currentPackRoms(stores.backend)`. A builder:

```ts
/** "<Verb> From Installed Packs": a header row per loaded pack carrying a ROM, then a row per ROM ("<name> -
 *  <license>"); picking one copies it into the user's roms folder (packRomCopy.ts) and hands the copy to `open`.
 *  Absent when no loaded pack carries a ROM. `guard` wraps a ROM row (Replace's song guard). */
function fromPacksRows(ctx: MenuContext, id: string, label: string, open: (path: string) => void,
  guard?: (rowId: string, rowLabel: string, run: () => void) => MenuItem): MenuItem[]
```

  Rows: `submenu(id, label, children)` with, per group, `infoRow(`${id}-${g.id}`, `${plain(g.name)} ${g.version}`)`,
  each ROM `action(`${id}-${g.id}-${i}`, `${plain(r.name)} - ${plain(r.license)}`, pick)` (or `guard(...)`), and
  `separator(`${id}-${g.id}-sep`)` between groups. `pick` calls `copyPackRom`; a refusal calls `ctx.notify?.({ title:
  "ROM Not Copied", body })` (console when there is no notify); else `open(copy.path)`. The three `open`s, factored
  from today's handlers so both routes share them:
  - Load (`start-load-packs` after `start-load`, `menuDefs.ts:1523`; `inst-load-packs` after `inst-load`, `:1473`):
    `ctx.stores.fileSelection.resolvePath(p)`: project, `ctx.loadProject`; ROM, `ctx.loadRomAsProject`; error,
    `ctx.offerRom?.(p, retry, "pick")` with `runLoad`'s retry (`:240-245`).
  - Add (`inst-add-packs` after `inst-add`, `:1489`): `addPath(p, sys.id)`, an error handled as `browseAdd`'s is
    (`:254-268`, its retry factored into a function both call).
  - Replace (`inst-replace-packs` after `inst-replace`, `:1497`, only when `multi`): each ROM row through
    `songGuardedAction(ctx, sys, rowId, rowLabel, run)` (`:200-215`), which is the one song confirm; `run` copies,
    then calls `replacePath(id, p)` directly, as `FileSelection.browseReplace` replaces directly
    (`fileSelection.ts:113-120`). `ctx.guardSongReplace` is used only inside the error branch's `offerRom` retry, as
    `browseReplace`'s handler does (`menuDefs.ts:270-288`), so the song is never asked about twice.
- [ ] **Tests.** `pack-rom-copy.test.ts` (`MockBackend`): `romsRootOf("/d/retroplug/packs")` and with a trailing
  separator and a Windows path; first copy written; the same bytes again is reused with `copied: false` and no write;
  a changed copy leads to `<name>-<version><ext>` and the changed copy is untouched; that name taken by other bytes
  leads to `-2`; with `-1.0.0` absent and `-1.0.0-2` holding the same bytes, `-1.0.0-2` is used and nothing is
  written; nine taken names refuse; an empty root, a missing pack file, an empty one and one over 4194304 bytes
  refuse and write nothing. `test/menu/pack-roms.test.ts` (shaped as `suggested-pack.test.ts:21-47`, the pack ROM a
  Game Boy ROM from `../systems/fixtures` seeded in a pack folder, `packRoms` returning `{ root: "/data/roms", groups
  }`): no rows without `packRoms` or with no groups (the start and instance menus); the rows sit right after their
  verb's row, with the header and `<name> - <license>` labels; Load writes `/data/roms/<id>/<name>` and calls
  `loadRomAsProject` with it; a `<copy>.rplg` beside it calls `loadProject` instead; Add adds a system whose ROM is the
  copy; Replace shows only with two systems, and its ROM row replaces with no second song prompt (a context whose
  `guardSongReplace` records calls: none on the main path); a refused copy calls `notify` with `ROM Not Copied`; ids
  are unique (`assertUniqueMenuIds`). Run `test/menu/recorded-trees.test.ts` unchanged (its context has no
  `packRoms`). `test/file-selection/route.test.ts` gains direct cases for the three path methods: a non-ROM path is
  `error` for each; `resolvePath` gives `project` for a ROM with a sibling `.rplg`, `rom` without one, and `rom` with
  an `explicitSav` even when the sibling exists; `addPath` with a parent inherits its link group; `replacePath`
  replaces in place.
- [ ] **Verify** (exit 0 each): `pnpm test packs/pack-rom-copy`, `pnpm test file-selection`, `pnpm test menu`, `pnpm
  test packs`, `pnpm test systems`, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm test source-literals`, `pnpm
  test:ui` (the file selection refactor rides every load) and `cmake --build build -j$(nproc)` (the bare build: a UI
  change to the standalone, AGENTS.md).
- [ ] **Commit:** `ui: From Installed Packs copies a pack's ROM into the user's roms folder and opens the copy`

### Task 6: the UI test picks a pack ROM and finds the pack folder untouched

**Files:** create `packages/retroplug/test-ui/packs-rom-pick.test.ts`; modify `scripts/run-ui-tests.mjs`.

- [ ] **The runner** (`run-ui-tests.mjs:153-163`): `PACK_TESTS["packs-rom-pick"] = ["consolefix", "consolefix-cart"]`
  and the same in `MUST_LOAD`, with the comment that the cart's ROMs are its build's (`retroplug-consolefix-cart-pack`
  stages them, Task 2), so the test reads them from the pack's own folder. The cart loads at launch behind consolefix
  (`PackTable.cpp:199-226` holds back a pack whose platform another pending pack provides).
- [ ] **The test.** Header: what it proves (docs/downloadable-packs-part6-design.md section 3). Read the cart's folder
  from `__rp_packState()`'s `loaded` (`dir` of `consolefix-cart`) and the roms root as `romsRootOf(<__rp_packHost()'s
  data>)`; snapshot the cart's folder (every file's relative path and bytes, through `createRealBackend()`'s
  `listDir` and `readFile`, recursing into names ending `/`, leaving out `pack.lock` as `sameTree` does,
  `PackInstall.test.cpp:526-532`). A submenu row renders as `<label> >` or `<label> v` (`Menu.tsx:743`): find one with
  `ui.findByTextContaining` or reach it with `navTo`, never `findByText`; `navTo` goes Down only (`uiHarness.ts:
  159-168`), and a ROM row is named in full (`navTo("Cart fixture")` stops on `Cart fixture - MIT`).
  1. Boot; on the start menu a `Load From Installed Packs` row shows; open it: `Console fixture cart 1.0.0`, `Cart
     fixture - MIT` and `Cart fixture (battery) - MIT`. Press the battery row; `tile-0` shows; `<root>/consolefix-cart/
     cartfix-battery.rpfix` exists with the pack's bytes.
  2. Open the instance menu, then System > `Save SRAM` (the row sits in the System submenu, `menuDefs.ts:458`, under
     `inst-system`): `<root>/consolefix-cart/cartfix-battery.sav` exists, and no `.sav` appears in the cart's folder.
  3. Write other bytes into the copy (a 16-byte `RPFX` cart with the title `CHANGED `), then instance menu `Add From
     Installed Packs`, the battery row: `tile-1` shows; `<root>/consolefix-cart/cartfix-battery-1.0.0.rpfix` holds the
     pack's bytes; the changed copy still holds `CHANGED `.
  4. The cart's folder snapshot equals the first one.
  Each wait goes through `pumpUntil` (`_packIndexFixture.ts`) or `ui.pump`; menu presses as `packs-cart-hint.test.ts:
  14-30` does.
- [ ] **Verify** (exit 0 each): `pnpm test:ui packs-rom-pick`, `pnpm test:ui:packs packs-rom-pick`, `pnpm test:ui`,
  `pnpm test:ui:packs` (no skip added: `packages/retroplug/scripts/skip-baseline.json` unchanged).
- [ ] **Commit:** `test-ui: a pack ROM picked from the menu is copied and loaded, the pack folder untouched`

### Task 7: an out-of-tree pack carries a ROM through the SDK

**Files:** `tools/fixtures/approach-c-pack/{CMakeLists.txt,pack.json,tools/ci.sh,README.md}`.

- [ ] **The ROM.** `CMakeLists.txt`, before `retroplug_pack`:

```cmake
# A ROM the pack carries (docs/downloadable-packs-part6-design.md section 3), generated here as a cart repo's CI builds
# its own, so the SDK's ROMS staging is proven out of the tree.
set(_rom "${CMAKE_CURRENT_BINARY_DIR}/rom/approach-c.bin")
add_custom_command(OUTPUT "${_rom}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${CMAKE_CURRENT_BINARY_DIR}/rom"
    COMMAND ${NODE_EXECUTABLE} -e "require('fs').writeFileSync(process.argv[1], 'approach-c ROM\\n')" "${_rom}"
    VERBATIM)
add_custom_target(approach-c-rom DEPENDS "${_rom}")
```

  then `retroplug_pack(approach-c TS_HALVES ROMS "${_rom}")` and, guarded as the console fixture's is (the target is
  absent where `RP_PACK_PLATFORM` is unset), `if(TARGET retroplug-approach-c-pack-roms)
  add_dependencies(retroplug-approach-c-pack-roms approach-c-rom) endif()`. `pack.json` gains `"roms": [{ "file":
  "roms/approach-c.bin", "name": "approach-c test ROM", "license": "MIT", "licenseFile": "LICENSE" }]` (the root
  `LICENSE`, which `retroplug_pack` stages).
- [ ] **ci.sh**, after the halves' checks: `holds`-style checks that `$pack/roms/approach-c.bin` exists, and after the
  CLI tests: `clirun pack roms approach-c` holds `approach-c test ROM  MIT`; after the archive, `cmake -E tar tf
  "$build/packs/$id-$version.rppack"` lists `roms/approach-c.bin` (portable, no `unzip`). Each failure through `fail`.
  The README's list of what the fixture proves gains the ROM.
- [ ] **Verify** (exit 0 each): `cmake --build build --target retroplug-sdk -j$(nproc)`; `rm -rf
  .superpowers/part6/sdk-6a2 && RETROPLUG_SDK_ARCHIVE=$PWD/build/sdk/retroplug-sdk-linux-x64.tar.gz
  packages/mesen/tools/fetch-sdk.sh .superpowers/part6/sdk-6a2`; `tools/fixtures/approach-c-pack/tools/ci.sh
  .superpowers/part6/sdk-6a2 .superpowers/part6/approach-c-6a2`. Then prove the refusal reaches the SDK build: in a
  scratch copy of the fixture (`cp -r tools/fixtures/approach-c-pack .superpowers/part6/approach-c-norom`) whose
  `pack.json` lists a second ROM `roms/missing.bin`, the same `ci.sh` fails at the pack's build and its log holds
  `pack.json lists roms/missing.bin, which ROMS does not name`; delete the copy.
- [ ] **Commit:** `test: the out-of-tree approach-c pack carries a ROM staged through the SDK`

### Task 8: `pack new` scaffolds into `retroplug/` inside an existing repo

**Files:** `packages/retroplug/cli/sessions/pack.ts`, `test/cli/{pack-tool.test.ts,recorded-help.json}`,
`templates/pack/README.md`, `tools/run-cli-ts-tests.sh`.

- [ ] **The parse.** `{ verb: "new"; id; dir?: string }`: no dir is `undefined` now (the default needs the disk);
  update `pack-tool.test.ts:44` to expect no `dir`.
- [ ] **The layout**, pure and exported for the test:

```ts
/** The nearest folder at or above `from` holding a `.git` entry, a folder or a file (a worktree's or a submodule's),
 *  or undefined; the user's home (`home`, $HOME or %USERPROFILE%) is never taken as a root, so a dotfiles repo in
 *  the home does not capture every scaffold below it. `exists` is the caller's check, so the walk is testable. */
export async function enclosingRepo(
  from: string,
  home: string,
  exists: (path: string) => Promise<boolean>,
): Promise<string | undefined>;
/** Where `pack new` writes and in which layout: no dir inside a work tree is <root>/retroplug, outside one ./<id>; a
 *  target below a work tree's root takes the in-repo layout; a target that is the root itself (`pack new <id> .` in a
 *  fresh clone) takes the whole template, as a dedicated pack repo. */
export async function newPackTarget(id: string, dir: string | undefined, cwd: string, home: string,
  exists: (path: string) => Promise<boolean>): Promise<{ dir: string; inRepo: boolean; repoRoot: boolean }>;
```

  Paths are made absolute against `tjs.cwd` before the walk, and the walk stops at the filesystem root (`/`, or a
  drive's `X:/`); `home` is `tjs.env.HOME` (or `USERPROFILE` on Windows), compared after normalising. `requireEmpty`
  (`pack.ts:197-208`) takes `repoRoot`: at a work tree's root a lone `.git` entry does not count as content, so `pack
  new my-pack .` in an empty clone scaffolds the whole template at its root. `scaffold` takes `inRepo`:
  `copyTemplate` skips the template's top-level `.github` when it is set, and the output adds, before `next:`, `the
  template's CI workflow is not written inside another repo (GitHub reads only the root's .github): add a job with
  working-directory: <dir relative to the root> that runs tools/fetch-sdk.sh and tools/ci.sh, as
  <template>/.github/workflows/ci.yml does` (the working directory keeps `.retroplug-sdk/` and `build-ci/` under the
  scaffold's own `.gitignore`). HELP's `new` entry: `(default ./<id>, or retroplug/ at the root of the git work tree
  it runs in; pack new <id> . in an empty clone makes a dedicated pack repo)` and one sentence on the in-repo layout;
  re-record the help as in Task 4.
- [ ] **The template's README** (`templates/pack/README.md`, its Layout section): a pack in another project's repo
  lives in `retroplug/` (`retroplug-cli pack new <id>` run inside the repo scaffolds there, without `.github/`; its CI
  job runs with `working-directory: retroplug`), and a dedicated pack repo keeps it at its root (`retroplug-cli pack
  new <id> .` in an empty clone).
- [ ] **Tests.** `pack-tool.test.ts`: `enclosingRepo` over a fake `exists` (found at the start, found above, `.git`
  as a file, none, a `.git` in the home skipped); `newPackTarget` for no dir in a repo (`<root>/retroplug`,
  in-repo), no dir outside (`./<id>` resolved, not in-repo), no dir under a home that is a repo (`./<id>`), an
  explicit dir below a repo (in-repo), `.` at a repo's root (`repoRoot`, not in-repo), an explicit dir outside
  (not). `run-cli-ts-tests.sh` after the existing
  `pack new` legs (`:1412-1450`): `mkdir -p "$NEWD/repo/.git" "$NEWD/repo/sub"`, then `(cd "$NEWD/repo/sub" && env -u
  RP_TEMPLATE_DIR "$CLI" pack new my-pack)` exits 0; `$NEWD/repo/retroplug/pack.json` exists; `$NEWD/repo/retroplug/
  .github` does not; `$NEWD/repo/sub` is still empty; the output holds `working-directory: retroplug`. A dedicated
  clone: `mkdir -p "$NEWD/clone/.git"`, `(cd "$NEWD/clone" && env -u RP_TEMPLATE_DIR "$CLI" pack new my-pack .)`
  exits 0 and `$NEWD/clone/.github/workflows/ci.yml` exists. The existing legs (a scratch outside any repo) still find
  `.github/workflows/ci.yml`.
- [ ] **Verify** (exit 0 each): `pnpm test cli`, `pnpm test:cli-ts`, `pnpm typecheck`, `pnpm check:boundaries`; and
  the SDK's scaffold still builds: `cmake --build build --target retroplug-sdk -j$(nproc)`, a fresh fetch into
  `.superpowers/part6/sdk-6a2` as in Task 7, `rm -rf .superpowers/part6/example-6a2 && .superpowers/part6/sdk-6a2/bin/
  retroplug-cli pack new example .superpowers/part6/example-6a2` (below this repo's root: the in-repo layout, no
  `.github`), then `.superpowers/part6/example-6a2/tools/ci.sh .superpowers/part6/sdk-6a2
  .superpowers/part6/example-6a2-build`.
- [ ] **Commit:** `cli: pack new scaffolds into retroplug/ inside an existing repo`

### Task 9: the index repo checks a pack's ROMs (a PR)

**Repo:** `/workspaces/retroplug-packs`, branch `pack-roms` from `origin/main` (Task 0's rules). **Files:** create
`tools/lib/packRoms.mjs`, `test/pack-roms.test.mjs`, `test/fixtures/pack-roms-cases.json`; modify
`tools/lib/{format.mjs,fields.mjs,archive.mjs}`, `tools/check.mjs`, `tools/fields.mjs`, `testlib/helpers.mjs`,
`test/{check,format}.test.mjs`, `README.md`.

- [ ] **The copy.** `tools/lib/packRoms.mjs`: RetroPlug's `packRoms.ts` as plain JS (the same exports and reasons),
  its header saying it is a copy held to the case file, as `tools/lib/romRules.mjs` says. `cp
  /workspaces/cuttlefish/tools/fixtures/pack-roms/cases.json test/fixtures/pack-roms-cases.json` (a byte copy: `cmp`
  them). `test/pack-roms.test.mjs`, modelled on `test/rom-rules.test.mjs`: the good and bad cases, the projection's,
  the list limits and the duplicate; the `kept` marks hold its parse as they hold the client's.
- [ ] **The format** (`format.mjs:144`): `roms` is a known version key; when present,
  `for (const why of romLicencesProblems(ver.roms)) errors.push(`${vp}.${why}`)`. `format.test.mjs`: a good `roms`
  passes; an unknown key in an entry, a 65-character name and a non-array fail with their text.
- [ ] **The fields** (`fields.mjs`): `fieldsOf` adds `roms: romLicencesOf(parsePackRoms(manifest.roms))` when that
  projection is non-empty (a list of only bad entries prints no `roms: []`); `packRomsProblemsOf(manifest)` ([] when
  absent; each problem begins `roms`). `tools/fields.mjs` prints those problems and exits 1, as it does for `romRules`.
- [ ] **The archive's sizes** (`archive.mjs`): `entrySize(file, path, limit)`: `execFileSync("unzip", ["-p", file,
  path], { maxBuffer: limit + 1 }).length`, an error whose `code` is `ENOBUFS` (what `execFileSync` throws past
  `maxBuffer`; `ERR_CHILD_PROCESS_STDIO_MAXBUFFER` is the async form's, also mapped, harmlessly) answering
  `limit + 1`; any other error rethrows.
- [ ] **The check** (`check.mjs:41-85`, `checkArchive`), after the rules: the pack.json's `roms` problems
  (`the archive's pack.json <problem>`); `roms` joins the compared fields (`normal` is `v ?? []`; skipped when the
  archive's list has problems); then `packRomFileProblems(parsePackRoms(manifest.roms), (p) => entries.includes(p) ?
  entrySize(file, p, PACK_ROM_LIMITS.bytes) : undefined)` over `listEntries(file)`, each as `the archive's <problem>`.
- [ ] **The helper** (`testlib/helpers.mjs:22-33`): `makeArchive`'s `files` takes a path (an empty file, as now) or a
  `[path, contents]` pair. `check.test.mjs` cases: a version with ROMs whose archive carries them passes; the archive
  missing a listed ROM; a ROM of 4194305 bytes (read whole: exactly the buffer) and one of 5 MiB (past it: the `ENOBUFS`
  path), both reported as `over the limit of 4194304`, never a stack trace; a missing licence file; a `file` of
  `roms/../x` in the archive's pack.json; the index's `roms` differing from the archive's (a name changed); a version
  with no `roms` over an archive that lists some (`roms differ from the archive's pack.json`). Each failure matched on
  its text.
- [ ] **README** ("Provides, requires and ROM rules", `:34-60`): a version's `roms` (`{ name, license }`, at most 32,
  equal to the archive's `pack.json` `roms` projected, which `tools/fields.mjs` prints), and what the check refuses in
  an archive's `roms` (the grammar, a listed file it does not hold, an empty file or one over 4 MiB, a missing licence
  file). The grammar's home is RetroPlug's `packages/retroplug/src/packs/packRoms.ts`, and AGENTS.md's case-file
  bullet names both case files.
- [ ] **Verify:** `npm test` (exit 0); `mkdir -p /workspaces/cuttlefish/.superpowers/part6/index-empty-base && node
  tools/check.mjs /workspaces/cuttlefish/.superpowers/part6/index-empty-base packs` (exit 0: every published entry
  still passes the new format and checks, its archives downloaded from their releases; the Mesen versions have no
  `roms`).
- [ ] **Commit** (in the index repo): `index: a version carries its ROMs' names and licences, checked against the
  archive`. Then `git push -u origin pack-roms`, `gh pr create --base main --title "Pack-carried ROMs: the roms
  member" --body <what changed, and that RetroPlug's client reads it from feature/modularize <commit of Task 3>>`
  (no attribution line), watch its `check` workflow in the background (`gh pr checks <n> --watch`, run with
  `run_in_background`), and once it is green `gh pr merge <n> --merge` (the user approved merging the index PRs).
  The merge runs `publish.yml`, which re-signs and republishes the live index with the repository's own secret: its
  entries are unchanged and only its `sequence` moves. Watch that run too and record its conclusion. Record the PR
  number, its checks, the merge commit and the publish run in `.superpowers/part6/index-pr-6a2.txt`.

### Task 10: docs

**Files:** spec/02, spec/03, spec/05, spec/06, spec/07, spec/09; `docs/downloadable-packs-part6-design.md`.

- [ ] **spec/02** (the packs section, beside the manifest's members): `roms`, what native does with it (nothing: an
  unknown member, the archive's files), where the grammar lives, the client's reading (`packRomList.ts`) and copying
  (`packRomCopy.ts`, the copy rule).
- [ ] **spec/03** (the menu, `:698-742`): the three From Installed Packs rows, where they sit, when they show, what a
  pick does; `MenuContext.packRoms`; `FileSelection`'s path methods.
- [ ] **spec/05** (beside "Config models on disk", `:125-135`): the user's roms folder (per OS, beside the packs data
  root, under the test runners' scratch), its copies never overwritten, the versioned names.
- [ ] **spec/06**: `retroplug_pack(... ROMS ...)` and `tools/stage-pack-roms.mjs` with its refusals; the SDK's two new
  files; the shared case file; the console fixture cart's generated ROMs; the approach-c ROM; the template's
  `retroplug/` convention (`:501-506`); the index's `roms`; the new tests (`stage-pack-roms`, `pack-roms`,
  `pack-rom-list`, `pack-rom-copy`, `menu/pack-roms`, `packs-rom-pick`, the CLI legs). Correct the sentence at `:139`
  ("a pack cannot bake a ROM into the binary yet"): an app half's `embeds` stay refused, and a pack carries ROMs as
  files (`roms`).
- [ ] **spec/09** (`:141-160`): `pack roms [id]` and `pack new`'s in-repo default.
- [ ] **spec/07**: delete "A pack-carried ROM" (its checklist line and its entry: this milestone finishes it; the docs
  commit deletes it, as 6a-1's did, since no one feature commit finishes it alone). Add, as found: "Pack ROM copies are
  never removed" (the user's roms folder only grows; nothing lists or removes a copy) and, in "Pack checks still
  missing", a clause: the installer does not hold a pack's `roms` (the index check and the client's parse do). `git grep
  -n "carry a ROM\|pack-carried ROM" -- spec docs/downloadable-packs-part6-design.md` finds no stale claim.
- [ ] **The part 6 design:** the status line says 6a-2 is built, with this plan; section 3 says where the build
  differs: the rows sit beside Load..., Add Instance and Replace Instance; the copies' folder is the packs data root's
  sibling; an index version carries `roms` (`{ name, license }`); `pack new`'s in-repo layout omits `.github/`.
- [ ] **Verify:** `pnpm check:docs` (exit 0).
- [ ] **Commit:** `docs: part 6a-2 is built: packs carry ROMs, From Installed Packs, pack roms, pack new in a repo`

## Gate A6-2

- [ ] **The index checkout first:** with Task 9's PR merged, `git -C /workspaces/retroplug-packs switch main && git -C
  /workspaces/retroplug-packs pull --ff-only`, so the gate's index lines run the merged code.
- [ ] **The local set:** `.superpowers/part6/gate-a2.sh`, each command's exit code in
  `.superpowers/part6/gate-a2-local.txt` and its log beside it:

```bash
#!/usr/bin/env bash
# Gate A6-2's local verify set: each command's exit code into gate-a2-local.txt, logs beside it.
cd /workspaces/cuttlefish
out=.superpowers/part6/gate-a2-local.txt
logs=.superpowers/part6/gate-a2-logs
sdk=.superpowers/part6/sdk-gate2
mkdir -p "$logs"
echo "Gate A6-2 local, $(date -u +%FT%TZ), RetroPlug $(git rev-parse --short HEAD)," \
	"index $(git -C /workspaces/retroplug-packs rev-parse --short HEAD)" > "$out"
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
dev="env PICO_SDK_PATH=/workspaces/pico-sdk RP_DEVICE_BUILD_DIR=/workspaces/cuttlefish/.superpowers/part6/build-device"
run device-check $dev pnpm device:check
run device-box $dev pnpm device:box
run sdk cmake --build build --target retroplug-sdk -j"$(nproc)"
rm -rf "$sdk"
run sdk-fetch env RETROPLUG_SDK_ARCHIVE="$PWD/build/sdk/retroplug-sdk-linux-x64.tar.gz" \
	packages/mesen/tools/fetch-sdk.sh "$sdk"
run mesen-downstream env CC=gcc-13 CXX=g++-13 RP_PARITY_REQUIRE_TARGET=1 \
	packages/mesen/tools/ci.sh "$sdk" .superpowers/part6/gate2-mesen-build
rm -rf .superpowers/part6/gate2-example
run template-new "$sdk/bin/retroplug-cli" pack new example .superpowers/part6/gate2-example
run template-ci .superpowers/part6/gate2-example/tools/ci.sh "$sdk" .superpowers/part6/gate2-example-build
run approach-c tools/fixtures/approach-c-pack/tools/ci.sh "$sdk" .superpowers/part6/gate2-approach-c-build
run index-test bash -c 'cd /workspaces/retroplug-packs && npm test'
base=/workspaces/cuttlefish/.superpowers/part6/index-empty-base
rm -rf "$base" && mkdir -p "$base"
run index-check bash -c "cd /workspaces/retroplug-packs && node tools/check.mjs '$base' packs"
echo done >> "$out"
```

  (The scaffold lies below this repo's root, so it takes the in-repo layout without `.github/`, which `ci.sh` does not
  read; the whole template with its `.github/` is proven by `tools/run-cli-ts-tests.sh`'s scratch outside any repo and
  by `build.yml`'s scaffold into `$RUNNER_TEMP`.) Every line reads `0`. Also: `git status --porcelain` shows nothing but
  `deps/sameboy`; `git -C packages/mesen status --porcelain` is empty and its pointer unchanged since `29e1a7ba4`;
  `git diff 29e1a7ba4 -- .github/workflows/pack-index-live.yml` is empty; `git -C /workspaces/retroplug-packs fetch
  origin && git -C /workspaces/retroplug-packs merge-base --is-ancestor <Task 9's PR head> origin/main` exits 0 (the
  PR is merged); `git ls-files | grep -E '\.(rpfix|nes|gb|bin)$'` lists no file this plan added (`git diff --stat
  29e1a7ba4 -- '*.rpfix' '*.bin'` is empty).
- [ ] **CI** (pre-approved): once every local line reads `0`, `git push origin feature/modularize` and `gh workflow run
  build.yml --ref feature/modularize`; watch it in the background (`gh run watch <id> --exit-status`, run with
  `run_in_background`) and record the run id and each job's conclusion (linux, linux-arm64, windows, macos,
  `mesen-downstream` with its approach-C step, which now stages a ROM) in `.superpowers/part6/gate-a2-ci.txt`. A
  failure is diagnosed and fixed, never re-run away without a reason. The live workflow is not run (red against level
  5 until 6a-3, spec/07).

## Open questions

None. The controller accepted (2026-12-09) the rows beside Load..., Add Instance and Replace Instance, the copies'
folder as the packs data root's sibling (`%LOCALAPPDATA%` on Windows), and the fixture tracker cart as 6a-3's; the
user approved merging the index PR.
