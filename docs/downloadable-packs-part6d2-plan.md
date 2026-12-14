# Downloadable packs part 6d-2: risa moves to its own public repo. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** risa's RetroPlug pack lives in the public repo `tommitytom/RetroPlug-risa`, the pack at its root, built and
tested there on all four pack platforms against the RetroPlug SDK `sdk.json` pins and the Mesen release `mesen.json`
pins, released as `v0.1.0` (one `.rppack`), and listed in the pack index; nothing of risa itself (no ROM, save, kit,
font, theme, source file or song name) is in that repo, its history, its release, the index or RetroPlug's tracked
tree, and an automated scan proves it. RetroPlug deletes `packages/risa`, the Reaper `risa-sync` leg, its CLI tier's
section 9d and the in-tree cart routing; its `risa-downstream` job runs the cart's own CI against each run's SDK and
the Mesen pack `mesen-downstream` builds, at the commit `.github/downstream/risa.json` pins; the live workflow resolves
a risa ROM header to the cart and the set `mesen` + `risa` in a home of its own, installs it with
`pack install risa --yes`, and runs the cart's `roles` test on the installed pair. Part 6 is then built.

**Architecture:**
- **The cart repo is smsggdj's repo's shape with risa's halves and no ROM.** `CMakeLists.txt` calls
  `retroplug_pack(risa TS_HALVES)` against the SDK; `tools/ci.sh` typechecks `ts/` and the tests, builds the pack,
  checks what its halves import, runs `test/cli` and (deterministic, exact on target) `test/parity` on the SDK's CLI
  with the pinned Mesen and the built pack, and archives it. No risa ROM or save can be published, so CI runs the
  public set: each test file whose cases need risa's files skips exactly its count (the counts RetroPlug's CLI tier
  allows today), and any other skip fails. `RISA_RESOURCES=<tree> tools/ci.sh` is the full run, by hand, on the local
  resources tree, allowing no skip. `.github/workflows/ci.yml` runs the public set on four platforms; a `v*` tag
  releases the linux-x64 leg's archive, which the index lists under all four (the pack is TypeScript only).
- **Two pins in the cart, one in RetroPlug**, exactly as smsggdj's: `sdk.json`, `mesen.json` (`tools/fetch-mesen.sh`),
  and `.github/downstream/risa.json` read by `risa-downstream`.
- **The data rule is checked by a tool that cannot be published.** `.superpowers/part6/d2-data-scan.mjs` (untracked,
  this plan's appendix) reads the song names from an untracked names file and fails on any name outside a fixture's
  file name in a path (as a whole token, or glued into an identifier for a name of 4 or more characters, or spelled
  in escapes or character codes), any binary file no reviewed list allows, any file equal to a local risa file, and
  bytes shared with a fixture or with risa's ROMs, saves, kits and fonts, raw or encoded (base64 on a line or
  wrapped, hex in its common forms including an xxd dump, `0x` lists and signed or unsigned decimal lists). Its
  guarantee is precise: any copied run of 95 bytes or more whose 64-byte windows are not near-constant (8 or more
  distinct values) is found, and a file's total shared bytes are reported. It runs on the cart's tree and whole
  history before the first push, on the release asset and notes, on the index entry, its commit message and its PR
  body before the PR, on RetroPlug's tracked tree and on every blob and message RetroPlug's branch adds since
  `da95c4ad9`, before the push and in the gate.
- **Move, prove, then delete.** The cart repo is built, scanned, published, released and indexed first; RetroPlug's
  deletions, job, docs and live step land in one push after that, so no state of RetroPlug's branch leaves risa
  untested.

**Tech Stack:** Bash, CMake 3.27+, Ninja, Node 22 (the SDK's tools, the scan), TypeScript (the cart's tests), GitHub
Actions, `gh`, the pack index's tools (`/workspaces/retroplug-packs`, Node 20+). No Python anywhere.

---

## Open for the user (the controller fills each before the task that needs it)

Both are answered (the user, 2026-12-13) and written into Tasks 3 and 4 below:

1. **`CREDIT_LINE`**: risa's author is credited as "risa's author", with no name and no link. The README's permission
   sentence is the whole credit; the index entry's description (Task 6) names no author.
2. **`RISA_RELEASES_URL`**: none is given. The README and the release notes say "risa's own releases", with no link.

The verify greps in Tasks 3 and 4 for either placeholder stay: neither may appear in a committed file.

## Where this sits

[The part 6 design](downloadable-packs-part6-design.md) section 8, "Decided after the 6d survey"; this is 6d-2, the
last milestone of part 6. 6d-1 is built and pushed ([its plan](downloadable-packs-part6d1-plan.md), notes
`.superpowers/part6/d1-controller-notes.md`): `feature/modularize` at `da95c4ad9`, its `build.yml` run 48938804200
green. The template is [6c-2's plan](downloadable-packs-part6c2-plan.md), with the fixes its execution needed
(`.superpowers/part6/c2-controller-notes.md`) baked in. The survey is `.superpowers/part6/survey-6d.md` (sections 3, 5
and 7). Every RetroPlug file:line here was read at `da95c4ad9` on 2026-12-13.

**Verified by running (2026-12-13, scratch under `.superpowers/part6/d2-*`), not only by reading:**
- **The whole cart-repo CI, end to end, in a scratch copy of the planned layout** (`.superpowers/part6/d2-repo`:
  `git archive da95c4ad9 packages/risa`, the template's `fetch-sdk.sh`, smsggdj's `fetch-mesen.sh` and `mesen.json`,
  and the `package.json`, `tsconfig.json`, `CMakeLists.txt`, `sdk.json` and `tools/ci.sh` of Tasks 1 and 2):
  `tools/fetch-sdk.sh .retroplug-sdk` with `RETROPLUG_SDK_ARCHIVE` set to `build/sdk/retroplug-sdk-linux-x64.tar.gz`
  (built at `a0db5b717`, which differs from `da95c4ad9` by one shell test), then with the three `REQUIRE_TARGET`
  variables `tools/ci.sh .retroplug-sdk build-ci` exit 0: both typechecks with no edit to a test (6d-1 already
  typechecked them), the halves and import checks, `fetch-mesen.sh` downloading Mesen 0.2.0, `PASS: 42/42 test file(s)
  ok, 38 case(s) skipped`, `PASS: 4/4 test file(s) ok, 7 case(s) skipped`, the archive (`d2-rehearse-ci.log`). The
  same with `RISA_RESOURCES=/workspaces/resources`: `PASS: 42/42`, `PASS: 4/4`, nothing skipped, the goldens exact
  (`d2-rehearse-ci-full.log`, about a minute of tests). The coverage check (`d2-coverage.mjs`, the appendix) on the two
  logs against 6d-1's gate logs (`d1-leg-public`, `d1-leg-full`): `46 files, 209 passed and 45 skipped, as RetroPlug's
  public run` and `46 files, 254 passed and 0 skipped, as RetroPlug's full run`. Its refusals fire on copies: a
  `RISA_RESOURCES` with no `roms/risa` (`ci: FAILED: RISA_RESOURCES (...) holds no roms/risa`, exit 1, before any
  build), and `oracle=14` in place of `oracle=15` (`skipped: oracle.test.js (15)`, `ci: FAILED: the CLI tests`).
- **The data scan** (`d2-data-scan.mjs`, the appendix, revised after both plan reviews, with the names file
  `d2-risa-names.txt` and the binary allowlists of Appendix C), re-run on 2026-12-14:
  - **Clean** (exit 0, `208527 windows of 109 sources`): a copy of `packages/risa` with Task 1's `oracleJson` change
    and both archives (the in-tree `risa-0.1.0.rppack` and the rehearsal's; 124 files); the rehearsal cart's
    `ts/`, `test/` and `tools/` after the em dash sweep (107 files); `/workspaces/RetroPlug-smsggdj` in `--repo` mode
    with its three ROM fixtures allowed (75 files, 89 blobs, 7 messages); `packages/mesen` in `--tracked` mode with
    Appendix C's Mesen list (1532 files, 6 notes: BlipToaster's approved ROMs); both plan reviews' texts.
  - **Every deliberate bad input is a hit** (`.superpowers/part6/d2-rehearse/neg3`, 18 files, 29 hits): a byte copy of
    a fixture (whole-file hash, 1649 shared bytes, and "binary"); 600 bytes from the middle of a real battery as base64
    on one line, as base64 wrapped at 76 columns, as comma-separated hex without `0x`, and as a signed int8 JSON
    array, and 200 of them as a decimal list; 200 or 256 bytes of a released ROM as bare hex, as spaced hex, as a
    `0x` list, as a JSON array of quoted `"0x.."` strings and as an xxd dump; 256 raw bytes of a ROM and 256 of its
    CHR (a font) in non-binary-named files; a PNG; a name as a label, a fixture's stem bare (`oracleJson(s,
    "<stem>")`), the hyphenated name written with `_`, with a space and with no separator, the token the first review
    found, a name glued into three identifiers (lower-case start, after a lower-case prefix, before an upper-case
    suffix), and a name spelled as a `0x` list of character codes and as `\x` escapes. Each shared-bytes hit reports
    the run's full length (600, 256, 200), not one window. Left alone: "hour", "should", a fixture's stem inside a
    path or with its extension, a name's prefix alone, generic code that a fixture's generator script shares, and a
    `.ts` file holding a NUL separator (scanned as text).
  - **RetroPlug's tracked tree** (with Appendix C's RetroPlug list): 239 hits and 6 notes. 228 hits are in 12 `docs/`
    files (227 names and the embedded battery, below) and 11 in `packages/risa`'s bare `oracleJson` stems (the
    package leaves in Task 9; the cart's copy is fixed in Task 1). The notes are BlipToaster's six ROMs, approved
    exceptions that share 163684 to 167147 bytes each with risa's releases (Appendix C). Every other listed binary
    shares no byte (a share would be a hit).
  - **A range** (`--range . 7326ac443..da95c4ad9`, 6d-1's commits): 109 hits, none in a commit message: 91 names in
    the 6d-1 plan it added and 18 in intermediate `packages/risa` test blobs; the mode reads what a range adds and
    nothing older.
  - **False positives found and closed while revising**: Mesen's emulator tables matched an emulator core bundled in
    a risa source tree's web player (the window sources are now risa's data files only: ROMs, saves, kits, fonts,
    themes, songs); a plain substring rule for names would hit 30 places in Mesen's vendored Lua (so a name of 4 or
    more characters matches at an identifier's word boundary only, and a 3-character name as a whole token).
- **keepAlive is already where 6c-2 found it missing**: `test/cli/rig.ts`'s `cli()` (`:97`), `test/parity/run.ts`
  (`:48`), `test/parity/group.ts` (`:172`), and `kit-boot`, `kit-format` and `kit-parity` at top level. No test calls
  `tjs.spawn` or waits on real time outside those helpers (`grep -l 'tjs\.' test/cli/*.ts test/parity/*.ts` lists
  `rig.ts`, `group.ts` and `run.ts` only). Task 2 re-checks it; no change is planned.
- **The SDK pin**: run 48938804200 is green at `da95c4ad958e4daf424ceef88ca0f0466363b716` (6d-1's tip), which carries
  `compileKitFormat`, `offlineRun`, `render --role` and `--pull-ms` and the halves tool's TS-option pin.

**Found while planning (outside the brief's list, each handled here):**
- **RetroPlug's tracked docs carry risa data.** The scan of the index reports 227 song-name hits on 132 lines of 12
  files under `docs/` (old plans and designs that quote the shell's former tests; names by file, then lines:
  `downloadable-packs-part6d1-plan.md` 91 on 31, `modular-graph-phase-b2-plan.md` 15 on 8, `-b3a-plan.md` 11 on 10,
  `-c3-plan.md` 24 on 10, `-c5-plan.md` 6 on 5, `-d3-design.md` 2 on 2, `-d3-plan.md` 16 on 14, `-f1-plan.md` 49 on
  40, `-f4a-plan.md` 7 on 6, `-f4b-plan.md` 4 on 4, `-f5a-plan.md` 1 on 1, `risa-integration-plan.md` 1 on 1; 11 of
  the names are glued into identifiers), and **`docs/modular-graph-phase-f1-plan.md:29045` embeds the base64 of a real
  risa battery** (a diff of the former `fixtures.ts`, one of the f1 plan's 40 lines). The data rule covers RetroPlug,
  so Tasks 13a and 13b redact the tip and the gate scans it; git history keeps them, as the design decided (the
  user's call, after asking risa's author).
- **BlipToaster's ROMs hold risa's data.** Each of its six ROMs (`resources/roms/bliptoaster*.nes` in RetroPlug, the
  same six in `packages/mesen/test/roms`) shares 163684 to 167147 bytes with every risa release from 1.0.0 to 2.3.0:
  a contiguous block of risa's ROM code of about 131 KB, risa's DMC kits, its fonts and its default theme. The user
  decided (2026-12-14) that risa's author's permission covers BlipToaster's use of them, so the ROMs stay as
  RetroPlug's and RetroPlug-mesen's test ROMs: Appendix C lists them as approved exceptions (their shared bytes
  printed as notes), apart from the unrelated binaries, and Task 12 records the decision in the design doc.
- **6d-1 deferred an AGENTS.md rule to this milestone** (its "Not in 6d-1": who re-runs risa's ROM-gated goldens, and
  when): Task 7 adds it to the downstream-pin rule.
- **`RP_KIT_GOLDEN_REQUIRE_TARGET`**: risa's `test/parity/kit-parity` reads it, and smsggdj's `ci.yml` and
  `smsggdj-downstream` do not set it; the cart's linux-x64 leg and `risa-downstream` do.
- **The loading design's road still says "6b (BlipToaster) is next"** (`docs/downloadable-packs-loading-design.md:43`):
  Task 12 brings it to "part 6 is built".
- **No `tools/risa-pack.sh`**: the Reaper leg is deleted, so nothing in RetroPlug builds risa's pack any more.
- **The names file holds one more token than the brief's list** (the plan review found it in a demo battery the tests
  do not read): it is treated as a name, so the file holds thirteen.

## Not in 6d-2

- Rewriting RetroPlug's history, or cleaning `main`'s tip (it still carries the real saves under
  `packages/retroplug/test/risa/` until part 6 merges): the user's call after asking risa's author.
- A TS-only variant of `pack new`'s template, and the template's `.gitattributes` (spec/07's entry stays).
- Regenerating `ts/runtime/symbols.generated.ts`: the generator moves (Task 2), its output changes in line 1 only.
- A self-hosted runner for risa's ROM-gated goldens: they stay a by-hand run (Task 7's rule).
- The sweep of RetroPlug's own CLI tests for `keepAlive()` (spec/07's entry stays).
- The Windows Reaper wrappers' cart packs (spec/07's entry stays; its risa leg goes in Task 8).

## Global rules

Every implementer reads `.superpowers/part6/implementer-rules.md` first (Task 0 appends this plan's "6d-2 additions",
the last section here). Each task is one commit, made by the implementer, staging files by name, with the message the
task gives and no attribution, in the repo the task names. Comments and docs wrap at 120 columns, use no em dash, and
never say "step N" or "Task N". No Python. No `RP_API_LEVEL` change, no `packages/mesen` change, no submodule bump.
**Models:** every implementation task is Sonnet's; the plan review, R2, R3 and the coverage review (Task 15) are
Opus's, each an independent reviewer who did not implement what it reads.

**The two working trees:**
- **The cart: `/workspaces/RetroPlug-risa`**, a new git repo on `main` (Task 1 makes it); `C=/workspaces/RetroPlug-risa`
  below.
- **RetroPlug: `/workspaces/cuttlefish`**, branch `feature/modularize`.

**The data rule (the user's, hard).** Nothing of risa itself is published, in the cart repo, its history, its releases,
the index or RetroPlug's tracked tree: no file of risa's source snapshot, no ROM, kit, font or theme copied from it, no
real save bytes, and no song name a risa save holds. A song name may appear only as a local resources file's own name
in a path (a fixture a gated test reads), never as a label or a string literal compared against. Measured values (a
render length, the hff window) and the render golden's audio hashes may stay. The names are listed ONLY in
`.superpowers/part6/d2-risa-names.txt` (untracked); never write one into a tracked file, a commit message, a PR, a
release note or a report. The code ported from risa's source (the save codec, the generated RAM symbols, the ROM layout
constants) is allowed, with the permission of risa's author. One approved exception (the user, 2026-12-14):
BlipToaster's six ROMs, which RetroPlug and RetroPlug-mesen carry as test ROMs, hold risa's kits, fonts, theme and ROM
code (about 164 KB each), and risa's author's permission covers that use; Appendix C lists them as such, and no other
file may.

**The scan** (the appendix's tool; exit 0 prints one `clean:` line, exit 1 one `HIT` line per hit). The cart and its
pack hold no binary, so no allowlist is passed for them; RetroPlug's and Mesen's binaries are Appendix C's reviewed
lists, which Task 0 writes to `.superpowers/part6/d2-binary-allow-{retroplug,mesen}.txt`:

```bash
S=/workspaces/cuttlefish/.superpowers/part6
scan() {
	node "$S/d2-data-scan.mjs" --names "$S/d2-risa-names.txt" --fixtures /workspaces/resources/roms/risa/fixtures \
		--bytes-from /workspaces/resources/roms/risa --bytes-from /workspaces/risa-v2.2.1-source "$@"
}
RP_ALLOW=(--allow-binaries "$S/d2-binary-allow-retroplug.txt")
scan --tracked "$C"       # the cart's staged files (the blobs a commit will hold), before a commit
scan --repo "$C"          # the cart's files, every blob of every ref and every message, before a push
scan "${RP_ALLOW[@]}" --range /workspaces/cuttlefish da95c4ad9..HEAD   # all RetroPlug adds in 6d-2, before PR1
```

**Before every commit, in any repo** (an implementer's last step before `git commit`): the commit message is written to
`.superpowers/part6/d2-msg.txt` and `git commit -F` reads it from there; `scan --text .superpowers/part6/d2-msg.txt`
and `scan` with `--text <file>` for each staged added or modified text file (`git diff --cached --name-only
--diff-filter=AM`) print `clean:` (in the cart, `scan --tracked $C` does the files). A hit stops the commit. Before
Task 13b, RetroPlug's whole tree is not clean (`docs/`), so a RetroPlug task scans its own staged files only; a file a
task edits that already held a hit is Task 13a's or 13b's to clean, and is named in the report.

**The cart's CI by hand** (from Task 2 on), on an SDK of this RetroPlug tree:

```bash
cmake --build /workspaces/cuttlefish/build --target retroplug-sdk -j"$(nproc)"
archive=/workspaces/cuttlefish/build/sdk/retroplug-sdk-linux-x64.tar.gz
gates=(RP_PARITY_REQUIRE_TARGET=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1 RP_KIT_GOLDEN_REQUIRE_TARGET=1)
cd /workspaces/RetroPlug-risa
RETROPLUG_SDK_ARCHIVE="$archive" tools/fetch-sdk.sh .retroplug-sdk
env "${gates[@]}" tools/ci.sh .retroplug-sdk build-ci                                       # public: CI's run
env "${gates[@]}" RISA_RESOURCES=/workspaces/resources tools/ci.sh .retroplug-sdk build-ci-full   # full: no skip
```

`tools/fetch-sdk.sh .retroplug-sdk` without `RETROPLUG_SDK_ARCHIVE` fetches the pinned SDK through `gh` (CI's way).

## Decisions this plan makes

- **A byte copy, a fresh history**, from `git archive <P> packages/risa` (`<P>` the plan commit; the package is
  unchanged since `da95c4ad9`, which Task 1 checks). Its history is RetroPlug's, which stays public; the README's
  "Where it came from" names `<P>`.
- **What changes in the copy:** `pack.json`'s `source` becomes `https://github.com/tommitytom/RetroPlug-risa` (fixed
  from the first release on); `package.json` takes the template's shape (`retroplug-risa`, no `exports`,
  `dependencies`, `devDependencies` or `scripts`, the same `retroplug` member); `tsconfig.json` becomes the editor
  config over the SDK; `.gitignore` refuses risa's file types and every binary type; five comments that named
  RetroPlug's tree or its Reaper leg; the generator (Task 2); every em dash in the copied text (72 lines in 19 files,
  all comments but two error messages, whose words otherwise stay; Task 1b, and the generator's two in Task 2); and
  the oracle helper `oracleJson` takes a golden's file name with its `.json` (12 call sites), so a fixture's stem
  appears only inside a file name, as the data rule and the scan allow (Task 1). No assertion changes; no code in
  `ts/` changes but `risaRom.ts`'s error message. The version stays `0.1.0`.
- **The LICENSE is RetroPlug's MIT text** (already the package's, `packages/risa/LICENSE`). No `test/roms`, no binary:
  every image and save a public case needs is built in code (`test/cli/fixtures.ts`, `test/cli/saves.ts`).
- **CI runs the public set with RetroPlug's counts.** `tools/ci.sh`'s `CLI_SKIPS` and `PARITY_SKIPS` are
  `tools/run-cli-ts-tests.sh:1146-1147`'s `RISA_CLI_SKIPS` and `RISA_PARITY_SKIPS` at `<P>`, value for value (16 files,
  38 cases; 3 files, 7 cases). `RISA_RESOURCES=<dir>` hands `-- --resources <dir>` over and allows no skip.
- **The tests' typecheck is smsggdj's**: the SDK's `types/tsconfig.json` with `module`/`target` `ES2022`, over
  `test/cli`, `test/parity` and `types/test-env.d.ts` (already tracked in the package), written by `ci.sh`.
- **`mesen.json` is smsggdj's**, Mesen 0.2.0 and the index's four SHA-256s; `tools/fetch-mesen.sh` is smsggdj's with
  one comment word changed. **`sdk.json` pins `da95c4ad9`** (run 48938804200).
- **Four platforms, one archive.** The linux-x64 leg sets `RP_PARITY_REQUIRE_TARGET=1`,
  `RP_RENDER_GOLDEN_REQUIRE_TARGET=1` and `RP_KIT_GOLDEN_REQUIRE_TARGET=1`; elsewhere a golden case agrees with itself.
  The public goldens (kit parity, the render baseline's matrix case, each parity group's "the baseline holds only these
  cases") run there; the ROM-gated ones run only in the full run.
- **No canary in the cart**: `risa-downstream` runs it against every RetroPlug run.
- **The first push goes straight to `main`** of the new, empty repo, after the scan of its whole history is clean and R2
  approves; a fix is a plain follow-up commit; nothing is force-pushed; nothing is tagged until all four legs and
  `release` are green and the full run passes at the commit being tagged.
- **A platform failure in the cart's CI is a finding, not a skip.** The 46 files' SDK forms have run on linux-x64
  only; a red leg is root-caused (superpowers:systematic-debugging) and fixed where the fault is (the cart's test, or
  RetroPlug's CLI or SDK in a RetroPlug commit of its own, after which `sdk.json` moves to that commit's green run); a
  platform gate on a case needs the user's agreement.
- **The generator moves**: RetroPlug's `packages/retroplug/scripts/gen-risa-symbols.mjs` becomes the cart's
  `tools/gen-symbols.mjs`; `RISA_SRC` loses its dev-container default (risa's source is in no public place) and is
  required, and a missing label file is refused before anything is written.
- **The index entry**: `packs/risa.json`, name `risa`, description `NES (MMC5) music tracker: its songs and battery in
  the Songs menu, its themes, fonts and DMC kits, DAW transport sync, and the risa-rom and n8-sync tools` (no author
  named: the user's answer to `CREDIT_LINE`), `MIT`, the source above, version `0.1.0` at API level 5 with
  `fields.mjs`'s `requires` (`platforms: ["nes"], packs: []`) and `romRules` (the header bytes) and the one archive
  under all four platforms; no `provides` (it holds platforms only), no `roms`. The agent merges it on a green check
  (the user's standing approval).
- **RetroPlug's downstream pin** is `.github/downstream/risa.json` at the commit `v0.1.0` tags; AGENTS.md's pin rule
  names both carts and gains the ROM-gated goldens' by-hand run.
- **`risa-downstream` runs on the in-run Mesen** (`mesen-downstream-pack`), as `smsggdj-downstream` does.
- **The live workflow checks risa in a second fresh home**: smsggdj's set installs Mesen into the first, and once Mesen
  is installed a cart's set no longer lists it. The ROM is a 16-byte iNES header the step writes (a PAL release's
  header; the rule reads bytes 0 to 3, 6, 7 and 10 alone); then `pack install risa --yes`, both loaded, and the
  cart's `roles` test (fixture-free) on the installed pair.
- **The Reaper `risa-sync` leg is deleted** (the user's decision): its author, its bundle, RetroPlug's copy of the
  metronome builder, its Lua author, its suite entries (Linux and Windows) and its npm scripts. Its headless twins are
  the cart's `dsp-risa-sync-grid`, `dsp-risa-sync-locate`, `dsp-risa-sync` and the `risa` parity group.
- **The in-tree cart routing goes**: `cartTests.mjs`, the native and UI runners' routing, `_rp_cart_packages`,
  `test/_cartPackages.ts` and its three inert filters. `cart-tests.json` stays, `{"carts": {}, "mentions": [...]}`,
  with its guard (a shell test that starts riding a cart still fails). `no-cart-literals.test.ts` loses `CART_PACKS`
  and `CART_APPS` and freezes `risa: ["risa", "risa-assets", "risa-sync"]` in `DEPARTED_CARTS` (pack id = tracker
  integration id = kit format id, `ts/risaIntegration.ts:17`, `ts/kitFormat.ts:15`; the role kinds), its `rp.risa.`
  prefix guarded through the departed list.
- **The cart repo's README and release notes say RetroPlug's pack support is unreleased**, in smsggdj's words, and that
  risa itself is not included and where to get it.

## The public steps and the push plan

All are pre-approved for part 6 (creating the repo, its release, the index PR and its merge on a green check, pushing
`feature/modularize` for CI). The controller does each; an implementer pushes, tags and merges nothing.

| Id | Repo | What | When |
|---|---|---|---|
| PC1 | `tommitytom/RetroPlug-risa` | `gh repo create --public`, push `main` (Tasks 1 to 4) after the scan and R2, CI green on four legs and `release` | Task 5 |
| PR0 | `tommitytom/RetroPlug` | contingent: a RetroPlug fix a red cart leg needs (Task 5), alone on `feature/modularize` above `<P>`, `scan --range` clean, `build.yml` dispatched and green; the cart's `sdk.json` then moves to that run | Task 5 |
| PC2 | same as PC1 | tag `v0.1.0` on that `main`, push the tag; the release `v0.1.0` with `risa-0.1.0.rppack` | Task 5 |
| PI | `tommitytom/retroplug-packs` | branch `add-risa-0.1.0`, its commit message and PR body scanned, PR, `check` green, merge, `publish` green | Task 6 |
| PR1 | `tommitytom/RetroPlug` | `feature/modularize` (Tasks 7 to 13b), `scan --range` clean, `build.yml` dispatched and green, `pack-index-live` green | Task 16 |

PI comes after PC2 (the check downloads the release); PR1 after PI is published (the live workflow runs on the push of
its own file and needs the entry). PR0 happens only if Task 5 needs a RetroPlug fix, and it lands before any Task 7
commit, so the branch pushed holds the plan commit, the fix and nothing else. Never `--force`;
`git push origin main`, `git push origin v0.1.0`, `git push origin add-risa-0.1.0` and
`git push origin feature/modularize` only.

## File map

**The cart, `/workspaces/RetroPlug-risa`:**
- Copied from RetroPlug's `packages/risa` at `<P>` (bytes): `LICENSE`, `pack.json`, `package.json`, `tsconfig.json`,
  `ts/**`, `test/cli/**`, `test/parity/**`, `types/test-env.d.ts`.
- Rewritten whole: `package.json`, `tsconfig.json`, `.gitignore` (Task 1). Edited: `pack.json` (`source`),
  `test/cli/rig.ts:44-46` and the 12 `oracleJson` calls (Task 1); `ts/cli/risaRom.ts:1-3`,
  `ts/runtime/symbols.generated.ts:1`, `test/cli/rig.ts:27-28`, `test/cli/risaSyncSong.ts:8-9`,
  `test/cli/dsp-risa-sync-grid.test.ts:7-9` (Task 2); every em dash of the copied text, 18 files of `ts/` (Task 1b).
- Created: `.gitattributes`, `CMakeLists.txt` (Task 1); `sdk.json`, `mesen.json`, `tools/fetch-sdk.sh`,
  `tools/fetch-mesen.sh`, `tools/ci.sh`, `tools/gen-symbols.mjs` (Task 2); `README.md`, `AGENTS.md`, `CLAUDE.md`
  (Task 3); `.github/workflows/ci.yml` (Task 4).

**The index, `/workspaces/retroplug-packs`** (branch `add-risa-0.1.0`): `packs/risa.json` (Task 6).

**RetroPlug, `/workspaces/cuttlefish`:**
- Task 7: `.github/downstream/risa.json` (new), `.github/workflows/build.yml`, `AGENTS.md`.
- Task 8 (the Reaper leg): delete `tools/author-risa-rplg.js`, `tools/reaper-risa-author.lua`,
  `packages/retroplug/test-native/author-risa-rplg.ts`, `packages/retroplug/test-native/risaSyncSong.ts`; modify
  `package.json`, `tools/run-reaper-suite.sh`, `tools/run-reaper-suite.ps1`,
  `packages/retroplug/scripts/cart-tests.json`, comments in `tools/author-sms-rplg.js`, `tools/reaper-sms-author.lua`,
  `packages/retroplug/test-native/{author-sms-rplg.ts,smsSyncSong.ts}`,
  `packages/retroplug/scripts/lib/nativeBundle.mjs`; docs `spec/14-hosts-harnesses.md`,
  `spec/06-build-test.md:1691-1693`, `docs/lsdj.md:485-486`.
- Task 9 (the package): delete `packages/risa/`, `packages/retroplug/scripts/gen-risa-symbols.mjs`; modify
  `CMakeLists.txt`, `packages/native/CMakeLists.txt`, `package.json`, `packages/retroplug/package.json`,
  `pnpm-lock.yaml`, `tools/run-cli-ts-tests.sh`, `tools/check-contract-types.mjs`,
  `packages/retroplug/test/source-literals/{no-cart-literals.test.ts,cart-scan.mjs}`,
  `packages/retroplug/test/script/shared-modules.test.ts`, `.github/workflows/build.yml` (one comment), comment
  pointers (listed in the task), `packages/retroplug/README.md`, the doc links `check:docs` names (in `spec/` and
  `docs/nesflix-sync.md`).
- Task 10 (the routing): delete `packages/retroplug/scripts/lib/cartTests.mjs`,
  `packages/retroplug/test/_cartPackages.ts`; modify
  `packages/retroplug/scripts/{run-native-tests.mjs,run-ui-tests.mjs}`,
  `packages/retroplug/{test-native,test-ui}/_packsPrelude.ts`,
  `packages/retroplug/test/{graph/protocol-nodes.test.ts,system-settings/registry.test.ts,systems/store-graph.test.ts}`,
  comments in `packages/native/CMakeLists.txt`, `packages/native/cmake/plugin.cmake`, step names in
  `.github/workflows/build.yml`.
- Task 11: `.github/workflows/pack-index-live.yml`.
- Task 12: `spec/00`, `02`, `04`, `06`, `07`, `08`, `11`, `13`, `14`, `README.md`,
  `docs/downloadable-packs-part6-design.md`, `docs/downloadable-packs-loading-design.md`.
- Tasks 13a and 13b: the 12 `docs/` files the scan names (13a `docs/downloadable-packs-part6d1-plan.md`, 13b the
  other eleven).

**Local only (`.superpowers/part6/`, never tracked):** `d2-risa-names.txt`, `d2-data-scan.mjs`, `d2-coverage.mjs`
(written while planning), `d2-binary-allow-{retroplug,mesen}.txt` (Appendix C, Task 0), `d2-msg.txt` (each commit
message, scanned), `d2-baseline-{public,full}.log` (Task 0), `gate-d2.sh` and its outputs (Task 14),
`d2-coverage-review.txt` (Task 15), `d2-controller-notes.md`.

---

### Task 0: the plan, the rules and the baseline (controller)

- [ ] **The plan review** (Opus, independent): the plan against the brief, the tree and 6c-2's plan and notes; its
  findings applied before the plan commit (`.superpowers/part6/plan-review-6d2.md`).
- [ ] **The SDK pin is green**: `gh run view 48938804200 -R tommitytom/RetroPlug --json conclusion,headSha` is
  `success` at `da95c4ad958e4daf424ceef88ca0f0466363b716`.
- [ ] **Nothing exists yet**: `gh repo view tommitytom/RetroPlug-risa` fails; `/workspaces/RetroPlug-risa` does not
  exist; `git -C /workspaces/retroplug-packs fetch -q` then `git -C /workspaces/retroplug-packs ls-tree --name-only
  origin/main packs/` lists no `packs/risa.json`.
- [ ] **The local tools**: `.superpowers/part6/d2-risa-names.txt` holds thirteen names (the brief's twelve and the
  review's token), each with a stand-in (written while planning; read it against the brief), and `node --check` passes
  on `d2-data-scan.mjs` and `d2-coverage.mjs`, each byte-equal to its appendix (`diff` against the appendix's fenced
  text). `.superpowers/part6/d2-binary-allow-retroplug.txt` and `d2-binary-allow-mesen.txt` hold Appendix C's two
  lists (written while planning; `diff` them against it). The scan finds this plan clean:
  `scan --text docs/downloadable-packs-part6d2-plan.md` (the Global rules' function) prints `clean:`.
- [ ] **Commit the plan** (`docs/downloadable-packs-part6d2-plan.md`): `docs: the part 6d-2 plan: risa moves to its
  own public repo`. Its commit is `<P>` below.
- [ ] **Append** the "6d-2 additions" section (the last section here) to `.superpowers/part6/implementer-rules.md`.
- [ ] **The baselines**: RetroPlug's own run of both of risa's folders at `<P>`, public (no tree, the counted skips) and
  full (the tree, no skip, exact), the reference Tasks 2, 14 and 16 hold the moved tests to:

```bash
cd /workspaces/cuttlefish
./build.sh > .superpowers/part6/d2-t0-build.log 2>&1
cmake --build build --target retroplug-cli retroplug-risa-pack -j"$(nproc)"
s="$PWD/.superpowers/part6"
mesen="$PWD/build/bin/packs/mesen/$(node -p 'require("./packages/mesen/pack.json").version')"
rp="$PWD/build/packs/risa/$(node -p 'require("./packages/risa/pack.json").version')"
eval "$(grep -E '^RISA_(CLI|PARITY)_SKIPS=' tools/run-cli-ts-tests.sh)"
allow=(); for a in $RISA_CLI_SKIPS; do allow+=(--allow-skip "$a"); done
pallow=(); for a in $RISA_PARITY_SKIPS; do pallow+=(--allow-skip "$a"); done
res=(-- --resources /workspaces/resources)
gates=(RP_PARITY_REQUIRE_TARGET=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1 RP_KIT_GOLDEN_REQUIRE_TARGET=1)
# leg <home> <env...> -- <cli args...>: this tree's CLI from packages/risa, with Mesen and the in-tree risa pack named,
# in a fresh home holding nothing of the user's.
leg() {
	local home="$s/$1"; shift
	local envs=()
	while [ "$1" != -- ]; do envs+=("$1"); shift; done
	shift
	rm -rf "$home"; mkdir -p "$home"
	(cd packages/risa && env ${envs[@]+"${envs[@]}"} RETROPLUG_NO_BUNDLED_PACKS=1 RETROPLUG_PACKS_DIR="$home/packs" \
		RETROPLUG_PACKS_CACHE_DIR="$home/cache" RETROPLUG_USER_CONFIG_DIR="$home/config" \
		../../build/bin/retroplug-cli --pack "$mesen" --pack "$rp" "$@")
}
leg d2-bh-pc -- test test/cli --out "$s/d2-b-pc" --fail-on-skip "${allow[@]}" > "$s/d2-b-public-cli.log" 2>&1
leg d2-bh-pp RETROPLUG_DETERMINISTIC=1 "${gates[@]}" -- test test/parity --out "$s/d2-b-pp" --fail-on-skip \
	"${pallow[@]}" > "$s/d2-b-public-parity.log" 2>&1
leg d2-bh-fc -- test test/cli --out "$s/d2-b-fc" --fail-on-skip "${res[@]}" > "$s/d2-b-full-cli.log" 2>&1
leg d2-bh-fp RETROPLUG_DETERMINISTIC=1 "${gates[@]}" -- test test/parity --out "$s/d2-b-fp" --fail-on-skip \
	"${res[@]}" > "$s/d2-b-full-parity.log" 2>&1
grep -F 'PASS: 42/42 test file(s) ok, 38 case(s) skipped' "$s/d2-b-public-cli.log"
grep -F 'PASS: 4/4 test file(s) ok, 7 case(s) skipped' "$s/d2-b-public-parity.log"
grep -Fx 'PASS: 42/42 test file(s) ok' "$s/d2-b-full-cli.log"
grep -Fx 'PASS: 4/4 test file(s) ok' "$s/d2-b-full-parity.log"
cat "$s/d2-b-public-cli.log" "$s/d2-b-public-parity.log" > "$s/d2-baseline-public.log"
cat "$s/d2-b-full-cli.log" "$s/d2-b-full-parity.log" > "$s/d2-baseline-full.log"
node "$s/d2-coverage.mjs" "<P>" public "$s/d2-baseline-public.log" "$s/d2-baseline-public.log"
node "$s/d2-coverage.mjs" "<P>" full "$s/d2-baseline-full.log" "$s/d2-baseline-full.log"
```

  (The last two lines hold each baseline to itself: `46 files, 209 passed and 45 skipped` and `46 files, 254 passed
  and 0 skipped` were 6d-1's; a different count is recorded, not chased, unless a file fails.)
- [ ] **Record** in `.superpowers/part6/d2-controller-notes.md`: `<P>`, the four PASS lines, the two summaries.

### Task 1: the pack moves in (cart, Sonnet)

**Files** (all under `$C`): copied from RetroPlug: `LICENSE`, `pack.json`, `ts/**`, `test/cli/**`, `test/parity/**`,
`types/test-env.d.ts`; written whole: `package.json`, `tsconfig.json`, `.gitignore`, `.gitattributes`,
`CMakeLists.txt`; edited: `pack.json`, `test/cli/rig.ts` and the four test files that call `oracleJson`.

- [ ] **First**: `git -C /workspaces/cuttlefish diff --stat <P> HEAD -- packages/risa` prints nothing.
- [ ] **The copy** (byte copies, not edits; the package's untracked `test/sdk/` and `node_modules/` do not come):

```bash
mkdir -p /workspaces/RetroPlug-risa && cd /workspaces/RetroPlug-risa && git init -q -b main
git -C /workspaces/cuttlefish archive <P> packages/risa | tar -x -C . --strip-components=2
```

  Every later change to these files is made with the Edit or Write tool.
- [ ] **`pack.json`**: `"source": "https://github.com/tommitytom/RetroPlug"` becomes
  `"source": "https://github.com/tommitytom/RetroPlug-risa"`; nothing else changes.
- [ ] **`package.json`**, whole (the description is the copied one, verbatim, its `\"risa.debug-overlay\"` escape
  kept):

```json
{
  "name": "retroplug-risa",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "<the copied description, verbatim>",
  "retroplug": {
    "requires": ["@retroplug/core", "@retroplug/dsp", "@retroplug/n8", "@retroplug/tracker", "@retroplug/ui"],
    "app": "ts/app.ts",
    "ui": "ts/ui/index.ts",
    "views": "ts/ui/views.ts",
    "protocol": {
      "module": "ts/protocol.ts",
      "nodes": [{ "type": "rp.risa.sync", "midiIn": null, "writes": ["bytes"] }],
      "roles": { "risa-sync": "rp.risa.sync" }
    },
    "cli": "ts/cli/index.ts"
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

- [ ] **`.gitattributes`**, whole (smsggdj's, less its ROM lines: Windows runners check out with `core.autocrlf`, and a
  CRLF `tools/*.sh` fails at its first line in Git bash):

```
# Pin these as text: git's binary-file heuristic can trip on UTF-8 in a comment and hide the real diff.
*.ts    diff
*.js    diff
*.md    diff
# The scripts run in Git Bash on Windows runners, whose checkout converts line endings (core.autocrlf).
*.sh    text eol=lf
```

- [ ] **`.gitignore`**, whole:

```
# tools/fetch-sdk.sh's default folder, and tools/ci.sh's build folders as CI and a by-hand full run name them
.retroplug-sdk/
build-ci/
build-ci-full/
build/
# what retroplug-cli writes beside a test folder that imports its SDK (the declarations, for an editor)
test/sdk/
test/.rp-test-build/
# risa's own files never enter this repo: they stay in the local resources tree (README, risa's data); nor does any
# other binary (the repo holds none)
*.nes
*.sav
*.srm
*.bin
*.rkit
*.rit
*.rik
*.chr
*.risong
*.rplg
*.wav
*.png
*.gz
*.zip
*.rppack
```

- [ ] **`CMakeLists.txt`**:

```cmake
# risa's RetroPlug pack, built on its own against the pack SDK: tools/ci.sh configures this file with RetroPlugSDK_DIR
# set to the SDK's cmake/ folder. TypeScript only (its app, ui, views, cli and protocol halves), and it carries nothing
# of risa itself: risa's ROMs and files are its author's to publish. C and C++ are enabled because the SDK's config
# defines its testing libraries, though nothing of this pack compiles.
cmake_minimum_required(VERSION 3.27...3.31)  # 3.27: what RetroPlug's root requires; it also sets CMP0091 NEW

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type (Release, Debug, RelWithDebInfo, MinSizeRel)" FORCE)
endif()

project(retroplug-risa LANGUAGES C CXX)

find_package(RetroPlugSDK REQUIRED CONFIG)
retroplug_package(risa DIR "${CMAKE_CURRENT_SOURCE_DIR}")
retroplug_pack(risa TS_HALVES)
```

- [ ] **A fixture's stem only inside a file name** (in this task, not later: the first commit's blobs are in the
  history `scan --repo` reads before the first push). `test/cli/rig.ts:44-46` become:

```ts
/** A golden the oracle cases read (`roms/risa/fixtures/golden/<file>`, a file name with its `.json`), parsed. */
export const oracleJson = (s: Session, file: string): any =>
  JSON.parse(new TextDecoder().decode(oracleFile(s, `golden/${file}`)));
```

  and each of the 12 calls `oracleJson(s, "<stem>")` (in `test/cli/oracle.test.ts`, `live-load.test.ts`,
  `render.test.ts`, `songs-live.test.ts`; `grep -n 'oracleJson(s, "' test/cli/*.ts`) becomes `oracleJson(s,
  "<stem>.json")`, one Edit each. Nothing else in a test changes; Task 2's full run and coverage check prove it.
- [ ] **Verify** (exit 0 each): `cmake --build /workspaces/cuttlefish/build --target retroplug-sdk retroplug-risa-pack
  -j"$(nproc)"`; `RETROPLUG_SDK_ARCHIVE=/workspaces/cuttlefish/build/sdk/retroplug-sdk-linux-x64.tar.gz
  /workspaces/cuttlefish/templates/pack/tools/fetch-sdk.sh /workspaces/cuttlefish/.superpowers/part6/d2-t1-sdk`;
  `cmake -S $C -B /workspaces/cuttlefish/.superpowers/part6/d2-t1-build -G Ninja
  -DRetroPlugSDK_DIR=/workspaces/cuttlefish/.superpowers/part6/d2-t1-sdk/cmake` and `cmake --build ... --target
  retroplug-risa-pack-archive`; `node /workspaces/retroplug-packs/tools/fields.mjs <the .rppack>` prints
  `requires` (`platforms: ["nes"], packs: []`) and the `romRules` of the header bytes;
  `diff -r -I '^ *// [^ ]*\.[jt]s$' <the built version folder> /workspaces/cuttlefish/build/packs/risa/0.1.0`
  (esbuild's module-path comments ignored, which differ out of tree) shows only `pack.json`'s `source` line (checked
  while revising: the rehearsal's build, with the old `source`, differs from the in-tree one in nothing);
  `git -C $C status --short` lists only the files above (no `build/`, `.retroplug-sdk/`, `test/sdk/`).
- [ ] **The scan**: `git -C $C add` of each path above by name (`.gitattributes .gitignore CMakeLists.txt LICENSE
  pack.json package.json tsconfig.json ts test types`), then `scan --tracked $C` prints `clean:`. A hit stops the task:
  report it (the line and the file), commit nothing.
- [ ] **Commit** (in `$C`): `risa's RetroPlug pack moves here from RetroPlug's packages/risa (at <P>)`, with `<P>` the
  full hash.

### Task 1b: no em dash in the copied text (cart, Sonnet)

The cart's AGENTS.md rule, which Task 2's `tools/ci.sh` enforces on every leg; a commit of its own, so the sweep is
reviewed apart from Task 2's new files. **Files:** the 18 files of `$C/ts/` that hold an em dash.

- [ ] **The sweep**: 70 lines in 18 files (`git -C $C grep -c -P '\x{2014}'` lists them: `ts/cli/risaRom.ts` 3,
  `ts/codec/{constants 4, record 3, sav 13, working 6}.ts`, `ts/risaAssetCatalog.ts` 1, `ts/risaAssetsRole.ts` 4,
  `ts/risaSav.ts` 1, `ts/risaSongCatalog.ts` 1, `ts/risaSongOps.ts` 10, `ts/risaSync.ts` 4, `ts/rom/{kit 1, rom
  7}.ts`, `ts/romDetect.ts` 2, `ts/runtime/{identify 1, layout 5, reader 1, types 3}.ts`). In each file, with the Edit
  tool: a spaced em dash in the middle of a line becomes ` - ` (`replace_all` of the three characters space, em dash,
  space is safe: no other text holds them); one at a line's end (`ts/codec/working.ts:96`, `:196`,
  `ts/rom/kit.ts:18`) becomes `:`; and the one in a string, the error at `ts/cli/risaRom.ts:290`, becomes `"kit is
  full (16 samples): target a slot with --slot N"` (no test reads it; make this Edit before that file's
  `replace_all`). All the others are comments (`risaRom.ts:1`'s too, which Task 2 rewrites).
- [ ] **Verify**: `git -C $C grep -c -P '\x{2014}'` prints nothing; `git -C $C diff --stat` names only the 18 files,
  70 lines changed; `git -C $C diff -U0 | grep '^+' | grep -v '^+++'` shows only the replacements (read it whole).
  The CI by hand needs Task 2's files, so the proof that nothing moved is Task 2's public and full runs (rehearsed on
  the scratch copy: both stay green with the same counts, `d2-rehearse-em-public.log`, `d2-rehearse-em-full.log`).
- [ ] **The scan**: `scan --tracked $C` after staging prints `clean:`.
- [ ] **Commit:** `comments: no em dash in the pack's text`

### Task 2: the pins, the CI script, the generator and five comments (cart, Sonnet)

**Files:** create `$C/{sdk.json,mesen.json,tools/fetch-sdk.sh,tools/fetch-mesen.sh,tools/ci.sh,tools/gen-symbols.mjs}`;
modify `$C/ts/cli/risaRom.ts`, `$C/ts/runtime/symbols.generated.ts`, `$C/test/cli/rig.ts`,
`$C/test/cli/risaSyncSong.ts`, `$C/test/cli/dsp-risa-sync-grid.test.ts`.

The rehearsed copy of `tools/ci.sh` is `.superpowers/part6/d2-repo/tools/ci.sh` (its green runs, with Task 1b's em
dash sweep and Task 1's `oracleJson` change applied, are `d2-rehearse-em-public.log` and `d2-rehearse-em-full.log`);
write the file with the Write tool from the text below, which is that file's.

- [ ] **`sdk.json`**:

```json
{
  "repo": "tommitytom/RetroPlug",
  "commit": "da95c4ad958e4daf424ceef88ca0f0466363b716"
}
```

- [ ] **`mesen.json`**: a byte copy of `/workspaces/RetroPlug-smsggdj/mesen.json` (`cp`; Mesen 0.2.0 and the index's
  four SHA-256s, `95b01b4a...c926`, `31f1e380...59fe`, `776b688f...e3d4`, `8afd8e47...a1dd`).
- [ ] **`tools/fetch-sdk.sh`**: a byte copy of RetroPlug's `templates/pack/tools/fetch-sdk.sh` (`cp`, then
  `chmod +x`).
- [ ] **`tools/fetch-mesen.sh`**: a copy of `/workspaces/RetroPlug-smsggdj/tools/fetch-mesen.sh` (`cp`, `chmod +x`),
  then one Edit of its line 2: `# Fetches the Mesen pack smsggdj's tests run on:` becomes `# Fetches the Mesen pack
  risa's tests run on:` (the rest of the line unchanged).
- [ ] **`tools/ci.sh`** (`chmod +x`):

```bash
#!/usr/bin/env bash
# Builds and tests risa's RetroPlug pack on its own against a RetroPlug pack SDK (tools/fetch-sdk.sh): the typecheck of
# ts/ and of the tests (test/cli, test/parity) against the SDK's declarations, the pack (its TS halves), checks on what
# it carries and imports, then the CLI tests (test/cli) and the exact goldens (test/parity, deterministic) on the SDK's
# retroplug-cli with the Mesen release mesen.json pins and the built pack, and last the .rppack. The repo's CI runs it
# on every pack platform against the SDK sdk.json pins and mesen.json's Mesen, and RetroPlug's CI against the SDK and
# the Mesen pack each of its own runs makes (its risa-downstream job, through RETROPLUG_MESEN_PACK).
#
#   tools/ci.sh <sdk dir> <build dir>
#
# Nothing of risa itself is in this repo. The cases that need it (its released ROMs, its demo batteries, the saves its
# own tools wrote) read a local resources tree, handed to the tests as `-- --resources <dir>` (<dir>/roms/risa). With
# RISA_RESOURCES unset (CI) each file whose cases need the tree may skip exactly its count (CLI_SKIPS, PARITY_SKIPS
# below) and any other skip fails; RISA_RESOURCES=<dir> hands the tree over and allows no skip (the full run, by hand).
# RETROPLUG_MESEN_PACK, when set, names a Mesen version folder to test on instead of fetching mesen.json's
# (tools/fetch-mesen.sh). The goldens in test/parity are exact bytes on linux-x64-gnu13 only:
# RP_PARITY_REQUIRE_TARGET=1, RP_RENDER_GOLDEN_REQUIRE_TARGET=1 and RP_KIT_GOLDEN_REQUIRE_TARGET=1 (the repo's
# linux-x64 leg) fail a case off that target rather than let it hold only its self-agreement. Needs CMake 3.27+, Ninja,
# a C and C++ compiler (the MSVC environment on Windows), Node and curl. Fails on the first check that does not hold,
# naming it.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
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

# The files whose cases need the resources tree, each with the count of its cases that skip without it (a file
# named here may skip at most that many; one not named may skip none).
CLI_SKIPS="rom-rules=1 oracle=15 dsp-risa-sync=2 dsp-risa-sync-grid=1 dsp-risa-sync-locate=2 layout-220=1 layout-230=1
	kit-boot=2 live-load=1 overlay-live=1 render=5 rom-boot=1 rom-tool-release=2 runtime-live=1 songs-live=1
	working-dirty=1"
PARITY_SKIPS="risa=2 blocks-tiny-risa=3 render-baseline=2"

[ -f "$sdk/retroplug-sdk.json" ] || { echo "ci: $sdk is not a RetroPlug SDK (no retroplug-sdk.json)" >&2; exit 2; }
platform="$(json "$sdk/retroplug-sdk.json" platform)"
echo "ci: RetroPlug SDK $platform at $(json "$sdk/retroplug-sdk.json" commit)"
id="$(json "$here/pack.json" id)"
version="$(json "$here/pack.json" version)"

allow=()
pallow=()
res=()
if [ -n "${RISA_RESOURCES:-}" ]; then
	[ -d "$RISA_RESOURCES/roms/risa" ] || fail "RISA_RESOURCES ($RISA_RESOURCES) holds no roms/risa"
	res=(-- --resources "$(cd "$RISA_RESOURCES" && pwd)")
	echo "ci: the resources tree $RISA_RESOURCES: every case runs, no skip allowed"
else
	for a in $CLI_SKIPS; do allow+=(--allow-skip "$a"); done
	for a in $PARITY_SKIPS; do pallow+=(--allow-skip "$a"); done
	echo "ci: no resources tree (RISA_RESOURCES unset): the public set, each gated file its count of skips"
fi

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
# No em dash in the repo's own text (its AGENTS.md rule), held on every leg: every file outside .git, the SDK, the
# build folders and what the CLI writes beside the tests.
node -e 'const fs = require("fs"), p = require("path"), root = process.argv[1], bad = [];
const skip = (n) => [".git", ".retroplug-sdk", "node_modules", "sdk", ".rp-test-build"].includes(n) || /^build/.test(n);
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = p.join(d, e.name);
    if (skip(e.name)) continue;
    if (e.isDirectory()) walk(f);
    else fs.readFileSync(f, "utf8").split("\n").forEach((l, i) => l.includes("\u2014") && bad.push(`${f}:${i + 1}`));
  }
};
walk(root);
if (bad.length) { console.error(bad.join("\n")); process.exit(1); }' "$here" || fail "an em dash in the repo's text"
echo "ci: no em dash in the repo's text"

args=(-S "$here" -B "$build" -G Ninja -DCMAKE_BUILD_TYPE=Release "-DRetroPlugSDK_DIR=$sdk/cmake")
if [ "$platform" = macos-universal ]; then args+=("-DCMAKE_OSX_ARCHITECTURES=arm64;x86_64"); fi
cmake "${args[@]}" || fail "the configure"
jobs="${NUMBER_OF_PROCESSORS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu)}"
cmake --build "$build" --target "retroplug-$id-pack" -j "$jobs" || fail "the pack's build"

pack="$build/packs/$id/$version"
node -e '
const h = Object.keys(require(process.argv[1]).halves).sort().join(",");
if (h !== "app,cli,protocol,ui,views") { console.error("halves are " + h); process.exit(1); }' "$pack/pack.json" ||
	fail "pack.json's halves are not app, cli, protocol, ui and views"
cmp -s "$here/LICENSE" "$pack/LICENSE" || fail "the pack's LICENSE was not staged"
# What the halves import and what they bundle: the host's kit jobs, kit chain and N8 bridge are imported (the modules
# the host provides a pack); dsp's packing and tracker's NES font are bundled; the protocol half is import-free and
# registers its one node.
holds() { grep -Eq "$2" "$pack/js/$1" || fail "js/$1 does not hold $3"; }
lacks() { if grep -Eq "$2" "$pack/js/$1"; then fail "js/$1 holds $3"; fi; }
holds app.js 'from ?"@retroplug/dsp/kitJobs"' "an import of @retroplug/dsp/kitJobs"
holds app.js 'from ?"@retroplug/dsp/chain"' "an import of @retroplug/dsp/chain"
lacks app.js 'from ?"@retroplug/dsp/pack"' "an import of @retroplug/dsp/pack (the halves bundle it)"
lacks app.js 'from ?"@retroplug/tracker/nes/font"' "an import of @retroplug/tracker/nes/font (the halves bundle it)"
holds cli.js 'from ?"@retroplug/n8/bridge"' "an import of @retroplug/n8/bridge"
lacks protocol.js '(^|[^A-Za-z_])import[ {"(]' "an import"
holds protocol.js 'rp\.risa\.sync' "the node type rp.risa.sync"
echo "ci: the halves and the LICENSE are staged, and the halves import what the host provides"

mesen="${RETROPLUG_MESEN_PACK:-}"
if [ -z "$mesen" ]; then
	"$here/tools/fetch-mesen.sh" "$build/mesen" "$platform"
	mesen="$build/mesen/$(json "$here/mesen.json" version)"
fi
mesen="$(cd "$mesen" && pwd)"
echo "ci: Mesen $(json "$mesen/pack.json" version) from $mesen"

exe=""
if [ "$platform" = windows-x64 ]; then exe=".exe"; fi
# The CLI runs from the repo's root (a test reads pack.json, package.json and its records there) with Mesen and the
# built version folder as its packs and nothing of the user's: no packs beside the CLI, an empty installed-packs root,
# no settings.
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
clirun test test/cli --out "$build/cli-test" --fail-on-skip ${allow[@]+"${allow[@]}"} ${res[@]+"${res[@]}"} ||
	fail "the CLI tests"
# The goldens hash exact output, so their cores power on in a fixed state: the CLI hands every file its parent's
# environment, so the variable is set for this whole invocation.
RETROPLUG_DETERMINISTIC=1 clirun test test/parity --out "$build/parity-test" --fail-on-skip \
	${pallow[@]+"${pallow[@]}"} ${res[@]+"${res[@]}"} || fail "the goldens (test/parity)"

# Last, so the archive holds what was tested.
cmake "-DDIR=$pack" "-DOUT=$build/packs/$id-$version.rppack" -P "$sdk/cmake/pack-archive.cmake" || fail "the archive"
entries="$(cmake -E tar tf "$build/packs/$id-$version.rppack")"
for entry in pack.json LICENSE js/app.js js/cli.js js/protocol.js js/ui.js js/views.js; do
	echo "$entries" | grep -Fxq "$entry" || fail "the archive does not list $entry"
done
echo "ci: passed ($platform)"
```

- [ ] **`CLI_SKIPS` and `PARITY_SKIPS` equal RetroPlug's**: `eval "$(grep -E '^RISA_(CLI|PARITY)_SKIPS='
  /workspaces/cuttlefish/tools/run-cli-ts-tests.sh)"`, then the sorted words of `$RISA_CLI_SKIPS` equal those of the
  cart's `CLI_SKIPS` and `$RISA_PARITY_SKIPS` those of `PARITY_SKIPS` (`tr ' \t\n' '\n\n\n' | sort` of each, `diff`
  empty; the cart's two read with `bash -c 'source <(sed -n "/^CLI_SKIPS=/,/^PARITY_SKIPS=/p" tools/ci.sh); ...'`).
- [ ] **`tools/gen-symbols.mjs`**: a copy of RetroPlug's `packages/retroplug/scripts/gen-risa-symbols.mjs` (`cp`), then
  these Edits (nothing else changes):
  - line 1 `// Generate packages/risa/ts/runtime/symbols.generated.ts from risa's cc65/VICE label files.` becomes
    `// Generate ts/runtime/symbols.generated.ts from risa's cc65/VICE label files.`;
  - lines 7-8 become:

```
// Usage: RISA_SRC=<a built risa source tree> RISA_VERSION=2.3.0 node tools/gen-symbols.mjs
// (RISA_SRC has no default: risa's source is in no public place; RISA_VERSION defaults to its src/app_version.h).
```

  - line 15's `see packages/risa/test/cli/layout-230.test.ts, which` becomes `see test/cli/layout-230.test.ts, which`;
  - lines 19-20 (`const RISA_SRC = ... "/workspaces/risa-v2.2.1-source";` and `const OUT = new
    URL("../../risa/ts/runtime/symbols.generated.ts", import.meta.url);`) become:

```js
const RISA_SRC = process.env.RISA_SRC;
if (!RISA_SRC) {
  console.error("gen-symbols: set RISA_SRC to a built risa source tree (it reads build/risa-pal.lbl there)");
  process.exit(1);
}
if (!existsSync(`${RISA_SRC}/build/risa-pal.lbl`)) {
  console.error(`gen-symbols: no label file at ${RISA_SRC}/build/risa-pal.lbl (build risa first)`);
  process.exit(1);
}
const OUT = new URL("../ts/runtime/symbols.generated.ts", import.meta.url);
```

  - the template line `let ts = \`// GENERATED by scripts/gen-risa-symbols.mjs - do not hand-edit. ...` names
    `tools/gen-symbols.mjs` in place of `scripts/gen-risa-symbols.mjs`;
  - its two em dashes (the header's line 3 and the PAL/NTSC error message) become ` - `, as Task 1b's do.
- [ ] **`ts/runtime/symbols.generated.ts:1`**: `scripts/gen-risa-symbols.mjs` becomes `tools/gen-symbols.mjs` (one Edit;
  no address changes).
- [ ] **The five comments** (no code changes):
  - `ts/cli/risaRom.ts:1-3` become (the first line's em dash goes too):

```
// `retroplug-cli risa-rom`: inspect, extract and edit the static assets (DPCM sample kits, themes, fonts)
// inside a risa (NES/MMC5) `.nes` ROM, headlessly. The risa twin of RetroPlug's lsdj-rom tool, backed by this pack's
// pure-TS rom module (ts/rom/); this is just the CLI surface (arg parsing + file I/O + WAV/JSON output). Kit compile
```

  - `test/cli/rig.ts:27-28`'s `the CLI\n *  tier and the cart's CI allow each such file its count (--allow-skip), and a
    full run allows none. */` becomes `tools/ci.sh\n *  allows each such file its count (--allow-skip, CLI_SKIPS), and a
    full run (RISA_RESOURCES) allows none. */` (the line break where it falls under 120 columns).
  - `test/cli/risaSyncSong.ts:8-9` become `// Shared by the grid and locate tests here. RetroPlug's real-Reaper
    risa-sync leg rendered the same song through a DAW\n// until the pack moved to this repo.` (two lines).
  - `test/cli/dsp-risa-sync-grid.test.ts:7-9` become:

```
// RetroPlug's real-Reaper `reaper:risa-sync` leg, which rendered the SAME song through an actual DAW transport and
// paired each onset to a ReaSynth click, was its DAW twin until the pack moved here. Needs the released 2.3.0 ROM of
// the resources tree (run with `-- --resources <dir>`); skips, counted, without it.
```

- [ ] **keepAlive** (no edit expected): `grep -n 'keepAlive()' $C/test/cli/rig.ts $C/test/parity/run.ts
  $C/test/parity/group.ts $C/test/cli/kit-boot.test.ts $C/test/cli/kit-format.test.ts $C/test/parity/kit-parity.test.ts`
  finds a call in each; `grep -l 'tjs\.' $C/test/cli/*.ts $C/test/parity/*.ts` lists `rig.ts`, `group.ts` and
  `run.ts` only. A file that waits on a child or real time outside them is a finding: add `keepAlive()` as 6c-2's
  `8e86833` did, and report it.
- [ ] **Verify** (exit 0 each, from `$C`): the cart's CI by hand (Global rules), public then full, their logs saved as
  `.superpowers/part6/d2-t2-public.log` and `d2-t2-full.log`, holding `ci: typecheck passed (ts/, test/cli,
  test/parity)`, `ci: no em dash in the repo's text`, `ci: the halves and the LICENSE are staged, and the halves import
  what the host provides`, `ci: Mesen
  0.2.0 from .../mesen/0.2.0`, `PASS: 42/42 test file(s) ok`, `PASS: 4/4 test file(s) ok` and `ci: passed
  (linux-x64)`; then from `/workspaces/cuttlefish`, `node .superpowers/part6/d2-coverage.mjs <P> public
  .superpowers/part6/d2-baseline-public.log .superpowers/part6/d2-t2-public.log` and the same with `full`, each
  `46 files, ... as RetroPlug's <mode> run`. `tools/fetch-sdk.sh /workspaces/cuttlefish/.superpowers/part6/d2-t2-pinned`
  from `$C` with no `RETROPLUG_SDK_ARCHIVE` (the pin resolves through `gh` to run 48938804200's artifact).
  `node --check tools/gen-symbols.mjs`; with `RISA_SRC` unset, and with `RISA_SRC=/nonexistent`, it exits 1 with its
  message and writes nothing (`git -C $C status --short` shows only this task's files).
- [ ] **The refusals**, each on a scratch copy (`rsync -a --exclude .git --exclude 'build-ci*' $C/
  /workspaces/cuttlefish/.superpowers/part6/d2-t2-neg-<n>/`, never `$C`), each expected to exit 1 with its
  `ci: FAILED:` line: (1) `RISA_RESOURCES` naming an empty folder (`holds no roms/risa`, before any build); (2)
  `oracle=15` edited to `oracle=14` in the copy's `tools/ci.sh` (`the CLI tests`, the log naming `oracle.test.js
  (15)`); (3) `const broken: number = "x";` appended to the copy's `test/parity/rig.ts` (`the typecheck of the
  tests`); (4) one hex digit of the copy's `mesen.json` linux-x64 hash changed (`fetch-mesen: ... and mesen.json pins
  ...`); (5) an em dash added to a comment of the copy's `ts/app.ts` (`an em dash in the repo's text`, the file and
  line printed; rehearsed: on the unswept copy it printed all 70 lines).
- [ ] **The scan**: stage this task's files by name, `scan --tracked $C` prints `clean:`.
- [ ] **Commit:** `tools/ci.sh builds and tests the pack against the pinned SDK and Mesen, risa's own files read from a
  local tree`

### Task 3: the README and the agent guide (cart, Sonnet)

**Files:** create `$C/README.md`, `$C/AGENTS.md`, `$C/CLAUDE.md` (`@AGENTS.md`, one line).

The README text below already carries the user's answers to `CREDIT_LINE` and `RISA_RELEASES_URL` (Open for the
user): no author name, no link.

- [ ] **`README.md`** (the fenced commands inside are indented four spaces in the file, so the README's own fence is
  not closed by them):

```markdown
# RetroPlug risa pack

RetroPlug's pack for risa, a music tracker for the NES (MMC5, with a battery): its songs and battery in RetroPlug's
Songs menu, its themes, fonts and DMC sample kits in the Assets menus (patched into the ROM in memory, or into the file
with Patch ROM), DAW transport sync over the emulated EverDrive N8's FIFO for a build that carries risa's host-sync
marker (the `risa-sync` role, node `rp.risa.sync`), a debug readout over its tile, the `risa-rom` and `n8-sync`
command-line tools, and the ROM rule RetroPlug matches a risa ROM by, so it offers this pack when one is opened. It is
a downloadable pack of [RetroPlug](https://github.com/tommitytom/RetroPlug), TypeScript only, and needs the Mesen pack
for the NES.

> RetroPlug's pack support (the pack index, Mesen as a pack, this pack) is in RetroPlug's development branch and not
> in a RetroPlug release yet.

## Install

`retroplug-cli pack install risa` installs it with Mesen; in RetroPlug, opening a risa ROM offers it (the system menu's
Suggested Pack row). **risa itself is not included**: this repo, its releases and the pack carry no risa ROM, save,
kit, font, theme or source file. Get risa from risa's own releases.

## Licence

MIT (`LICENSE`). The pack's save codec, its ROM layout constants and its RAM symbols are ported from risa's own tools
and source, and are used with the permission of risa's author.

## risa's data

Nothing of risa itself is in this repo, its history or its releases: every risa image and save a public test uses is
built in code (`test/cli/fixtures.ts`, `test/cli/saves.ts`: synthetic images, and saves the pack's own codec writes,
with invented song names). The cases that need risa itself (its released ROMs, its demo songs as batteries, and the
saves its own tools wrote, which some cases hold the codec to byte for byte) read them from a local resources tree
that is in no repo: `<dir>/roms/risa/risa-v<version>/risa-<version>-{pal,ntsc}.nes` (risa's releases as published),
batteries beside them, and `<dir>/roms/risa/fixtures/` (the saves and the goldens recorded from them).

## How it builds

`tools/fetch-sdk.sh .retroplug-sdk` fetches the RetroPlug pack SDK `sdk.json` pins (`gh` signed in; or
`RETROPLUG_SDK_ARCHIVE=<archive>` for a local one), then `tools/ci.sh .retroplug-sdk build-ci` does what CI does: the
typecheck of `ts/` and of the tests, the pack and what its halves import, the CLI tests and the goldens on the Mesen
release `mesen.json` pins (`tools/fetch-mesen.sh`; `RETROPLUG_MESEN_PACK=<folder>` tests on another Mesen), and
`build-ci/packs/risa-<version>.rppack`. It needs CMake 3.27+, Ninja, Node 22, curl and a C and C++ compiler (the
SDK's CMake config wants one, though the pack compiles nothing; on Windows run it from the MSVC environment).

## The pins

- `sdk.json`: `{ repo, commit }`, a RetroPlug commit whose `build.yml` run is green; its SDK artifacts last 90 days.
- `mesen.json`: `{ repo, version, sha256: { <platform>: <hex> } }`, a Mesen release and the SHA-256 of each platform's
  archive (the pack index's values). A pack loads only at exactly RetroPlug's API level, so an SDK past the pinned
  Mesen's level waits for a Mesen release at the new level.

RetroPlug's own CI builds this repo at the commit its `.github/downstream/risa.json` pins (its `risa-downstream` job),
against each run's SDK and the Mesen that run builds.

## The tests

`test/cli` holds the CLI tests (42 files), `test/parity` the goldens (4: the `risa` and `blocks-tiny-risa` sync parity
groups, in `baseline/`; the render baseline and the kit parity, in `golden/`). They import only the SDK
(`retroplug-cli`, `pack:risa/*`) and their flat siblings, and run from this repo's root. Without a resources tree the
cases that need one skip, and `tools/ci.sh` allows each such file exactly its count (`CLI_SKIPS`, `PARITY_SKIPS`), so
CI runs the public set and any other skip fails. The full run hands the tree over and allows no skip; it is a Linux
run (`tools/ci.sh` hands the CLI the tree's path as the shell spells it, which a Windows CLI cannot read):

    RISA_RESOURCES=<dir> tools/ci.sh .retroplug-sdk build-ci-full

or, by hand:

    retroplug-cli --pack <mesen folder> --pack <built pack folder> test test/cli --fail-on-skip -- --resources <dir>
    RETROPLUG_DETERMINISTIC=1 retroplug-cli --pack <mesen folder> --pack <built pack folder> \
        test test/parity --fail-on-skip -- --resources <dir>

The goldens are one target's bytes (`linux-x64-gnu13`): elsewhere a case must agree with itself, and with
`RP_PARITY_REQUIRE_TARGET=1`, `RP_RENDER_GOLDEN_REQUIRE_TARGET=1` and `RP_KIT_GOLDEN_REQUIRE_TARGET=1` (the linux-x64
CI leg) every case must match on target. The parity groups and the render baseline's renders need the resources tree,
so no CI checks them: the full run on `linux-x64-gnu13` does, before a release and whenever RetroPlug or Mesen changes
NES audio. A mismatch is a real change to the audio, never noise; an intentional one re-records on the target with
`RP_PARITY_UPDATE=1` or `RP_RENDER_GOLDEN_UPDATE=1`.

## Cutting a release

Bump `version` in `pack.json` and `package.json`, run the full set on `linux-x64-gnu13` with the three
`REQUIRE_TARGET` variables, merge to `main`, tag `v<version>` on `main` and push the tag. Every leg checks the tag
against `pack.json`; the `release` job publishes the linux-x64 leg's `risa-<version>.rppack` (one archive serves every
platform) with the licence, API level, SDK commit, Mesen version and SHA-256 in the notes. Then a pull request to
[the pack index](https://github.com/tommitytom/retroplug-packs) adds the version (`node tools/fields.mjs <archive>`,
run in the index repo, prints its fields).

## The symbols

`ts/runtime/symbols.generated.ts` holds the work-RAM addresses of each risa version, written by `tools/gen-symbols.mjs`
from a built risa source tree's label files (its header says how). A local build is not byte-identical to the released
ROM, so a new version's addresses are certified on the released ROM by `test/cli/layout-230.test.ts` (and
`layout-220.test.ts` proves an alias), in the full run.

## Where it came from

RetroPlug's `packages/risa`, moved here at RetroPlug commit `<P>`; its history before that is RetroPlug's.
```

  (`<P>` is the full hash.)
- [ ] **`AGENTS.md`**:

```markdown
# Agent guide: risa's RetroPlug pack

Rules only. How packs load, the hosts and the test tiers are RetroPlug's docs
(https://github.com/tommitytom/RetroPlug, `spec/`); this repo builds on its own against RetroPlug's pack SDK (README,
How it builds), and RetroPlug's CI builds it too, at the commit RetroPlug's `.github/downstream/risa.json` pins.

## Workflow

- **Don't push or open PRs without an explicit ask**, and commits carry no `Co-Authored-By` trailer and no attribution.
- **`sdk.json` pins the RetroPlug commit whose CI built the SDK this repo builds against**: bump it deliberately, only
  to a commit with a green `build.yml` run (its artifacts last 90 days; an expired pin is re-run there or bumped).
  **`mesen.json` pins the Mesen release the tests run on**, with the index's four SHA-256s; bump both together.
- **`tools/ci.sh` is what CI runs**; run it before pushing, and the full run (README, The tests) before a release.
- **A published version never changes and `pack.json`'s `source` never changes**: a fix is a new version, released
  from a `v<version>` tag and added to the pack index.
- **Comments never say "step N" or "Task N"**, wrap at 120 columns, and never use the em dash character. No Python.

## risa's data

- **Nothing of risa itself is committed here, ever**: no ROM, save, kit, font, theme or source file of risa's, no byte
  copied out of one, and no song name a risa save holds, in a file, a commit message or a release note. A case that
  needs one reads it from the local resources tree at run time and states no song name (it reads one from the file);
  a fixture's own file name in a path is the one exception. `.gitignore` refuses risa's file types. Before a push, a
  change is checked against the local tree's song names and files (a check that cannot live here, since it would have
  to name them).
- **Every image and save a public case uses is built in code** (`test/cli/fixtures.ts`, `test/cli/saves.ts`), with
  invented song names. A value measured on risa's real files (a render length, a hash) may be a literal in a gated
  case.
- **The code ported from risa's own tools and source** (the save codec, `ts/runtime/symbols.generated.ts`, the ROM
  layout constants) is here with the permission of risa's author.

## The pack

- **TypeScript only**: the app, ui, views, cli and protocol halves import only RetroPlug's contract modules
  (`retroplug.requires`: core, dsp, n8, tracker, ui) and zod; its node types are `rp.risa.*`. `tools/ci.sh` holds which
  host modules the halves import and which they bundle.
- **`pack.json`'s cart rule is held to `isRisaRomHeader` by `test/cli/rom-rules.test.ts`**: change them together.
- **`ts/runtime/symbols.generated.ts` is `tools/gen-symbols.mjs`'s**: never hand-edit an address; a new risa version's
  are certified on its released ROM (`test/cli/layout-230.test.ts`), in the full run.

## The tests

- **`test/cli` and `test/parity` are flat and hold their helpers beside the tests**: `retroplug-cli test` strips only
  the folder's own files, so a relative import is `./name.js` and a helper never lives in a subfolder.
- **A test imports only the SDK** (`retroplug-cli`, `pack:risa/*`) and its flat siblings: no `@retroplug/*`, no path
  into RetroPlug's tree. `tools/ci.sh` typechecks both folders against the SDK.
- **risa's own files come from `-- --resources <dir>`**, through `test/cli/rig.ts`'s `resource()`, `releasedRom()` and
  `oracleFile()` (or `test/parity/resources.ts`), which skip, counted, without it. A new such case raises its file's
  count in `tools/ci.sh` (`CLI_SKIPS`, `PARITY_SKIPS`) in the same commit; no other skip is allowed. Every system a
  case builds is removed once its state is read.
- **A test that waits on a child or on real time calls `keepAlive()` first** (the helpers do): otherwise the CLI's
  bounded pump ends its session after about 10 s ("session did not complete"), which a slow host reaches.
- **A golden mismatch is a real change to the audio, never noise.** `test/parity` runs as its own invocation with
  `RETROPLUG_DETERMINISTIC=1`. The goldens are `linux-x64-gnu13`'s bytes: under `RP_PARITY_REQUIRE_TARGET=1`,
  `RP_RENDER_GOLDEN_REQUIRE_TARGET=1` and `RP_KIT_GOLDEN_REQUIRE_TARGET=1` (the linux-x64 leg here, and RetroPlug's
  `risa-downstream`) every case must match on target; elsewhere a case must agree with itself. The ROM-gated goldens
  run only in the full run, on that target. A change of this repo's own that moves a golden re-records it on the
  target in the same commit.
- **The goldens ride RetroPlug's CLI and Mesen.** A RetroPlug or Mesen change that moves them is re-recorded on a branch
  here against the SDK (and the Mesen) built from that change, in the full run; RetroPlug points
  `.github/downstream/risa.json` at the branch commit, so its `risa-downstream` job proves the public ones; once
  RetroPlug's run is green and a Mesen release carries any Mesen change, the branch bumps `sdk.json` (and `mesen.json`)
  and merges to `main`. `main` never holds a golden no run has proved.
```

- [ ] **Verify**: `awk 'length > 120' README.md AGENTS.md` prints nothing; `grep -nP '\x{2014}' README.md AGENTS.md`
  prints nothing; `grep -n 'CREDIT_LINE\|RISA_RELEASES_URL' README.md AGENTS.md` prints nothing; every relative path
  either file names exists in `$C` (read them); `scan --tracked $C` after staging prints `clean:`.
- [ ] **Commit:** `README and agent guide: what the pack is, what it never carries, how it builds and tests, the pins
  and the release`

### Task 4: the workflow builds, tests and releases the pack (cart, Sonnet)

**Files:** create `$C/.github/workflows/ci.yml`. The notes below already carry the user's answer to
`RISA_RELEASES_URL` (no link).

- [ ] **`ci.yml`**: smsggdj's `/workspaces/RetroPlug-smsggdj/.github/workflows/ci.yml`, written whole with these
  differences and no other (read the two side by side after writing):
  - the header's last paragraph is unchanged; nothing in it names smsggdj;
  - `Hold the goldens exact (Linux x64)` also writes `echo "RP_KIT_GOLDEN_REQUIRE_TARGET=1" >> "$GITHUB_ENV"`;
  - the leg's artifact is `name: risa-pack-${{ matrix.platform }}`; `release` downloads `risa-pack-linux-x64`, copies
    `"pack-in/risa-$version.rppack"`, reads `api` from `"out/risa-$version.rppack"`, and titles the release
    `--title "risa $version"`;
  - the notes block is exactly:

```yaml
          {
            echo "risa $version: the risa pack for RetroPlug (NES, MMC5)."
            echo
            echo "- Licence: MIT. Its save codec, ROM layout and RAM symbols are ported from risa's own tools and"
            echo "  source, and are used with the permission of risa's author."
            echo "- \`risa-$version.rppack\` is TypeScript only (one archive for every platform), RetroPlug API"
            echo "  level $api, built against the RetroPlug SDK at commit \`$sdk\` and tested on Mesen $mesen on"
            echo "  all four platforms (its public set; the cases that need risa's own files run by hand). It needs"
            echo "  the Mesen pack: \`retroplug-cli pack install risa\` installs both, and RetroPlug offers it when"
            echo "  a risa ROM is opened."
            echo "- risa itself is not included (no ROM, save, kit, font or theme of risa's): get it from"
            echo "  risa's own releases."
            echo "- RetroPlug's pack support is in RetroPlug's development branch and not in a RetroPlug release yet."
            echo
            echo "SHA-256:"
            echo
            echo '```'
            (cd out && sha256sum -- *)
            echo '```'
          } > notes.md
```

- [ ] **Verify** locally: `diff <(sed 's/smsggdj/risa/g' /workspaces/RetroPlug-smsggdj/.github/workflows/ci.yml)
  .github/workflows/ci.yml` shows only the kit-golden line and the notes block (the `sed` already makes the title
  `risa $version`); `grep -n -e smsggdj -e RISA_RELEASES_URL .github/workflows/ci.yml` prints nothing;
  `scan --tracked $C` after staging prints `clean:`. CI is the check of the YAML itself, at PC1.
- [ ] **Commit:** `ci: build and test the pack on four platforms, and release it from a v* tag`

### R2: the cart repo before it goes public (Opus, independent)

- [ ] An Opus reviewer who implemented none of Tasks 1 to 4 reads every tracked file of `$C` and its four commits, and
  reports in `.superpowers/part6/review-d2-r2.md`: `scan --repo $C` (clean, with the files, blobs and messages it
  counted); no `/workspaces/`, `/home/` or other dev-machine path, no private repo's name or URL, no placeholder left;
  the README's and AGENTS.md's claims true of the tree (each path, script and variable exists; the counts are
  `ci.sh`'s); `ci.sh` against the rehearsed copy (`.superpowers/part6/d2-repo/tools/ci.sh`, `diff` empty); `ci.yml`
  against smsggdj's (the listed differences only); the copied files byte-equal to `<P>`'s but the edits Tasks 1 and 2
  name (`git -C /workspaces/cuttlefish archive <P> packages/risa` into a scratch folder, `diff -r`); no em dash
  (`git -C $C grep -c -P '\x{2014}'` prints nothing). The review cites a full-run log by file and line number and never
  quotes one (a full run's output can print a name read from a real save), and `scan --text
  .superpowers/part6/review-d2-r2.md` prints `clean:` before the review is relayed. A finding is fixed by a follow-up
  commit in `$C` (implementer) before PC1.

### Task 5: the repo goes public, CI, the release (controller)

- [ ] **The scan before the first push**: `scan --repo $C` prints `clean:` (every file, every blob of every ref, every
  commit message). Anything else stops PC1.
- [ ] **PC1**: `gh repo create tommitytom/RetroPlug-risa --public --description "risa's pack for RetroPlug: NES (MMC5)
  songs, battery, assets and DAW sync"`; `git -C $C remote add origin https://github.com/tommitytom/RetroPlug-risa.git`;
  `git -C $C push -u origin main`. Watch `gh run list -R tommitytom/RetroPlug-risa`: `pack` green on all four legs and
  `release` green. A 403 at `Fetch the pinned SDK` means the token cannot read RetroPlug's artifacts; stop and ask the
  user for the `RETROPLUG_SDK_TOKEN` secret.
- [ ] **A red leg** (see "A platform failure" in the decisions): read its log, root-cause it, and fix it in a task of
  its own (a cart commit pushed to `main`, scanned with `scan --repo $C` before the push; or a RetroPlug commit, pushed
  as PR0 of the push table, after which `sdk.json` moves to that commit's green run); re-run until all four and
  `release` are green. A RetroPlug fix lands before any Task 7 commit: `feature/modularize` then holds `<P>` and the
  fix alone, `scan "${RP_ALLOW[@]}" --range /workspaces/cuttlefish da95c4ad9..HEAD` prints `clean:` before the push,
  and `gh workflow run build.yml -R tommitytom/RetroPlug --ref feature/modularize` must go green. Record each finding in
  `.superpowers/part6/d2-controller-notes.md`.
- [ ] **The gathered files**: `gh run download <run> -R tommitytom/RetroPlug-risa -n release-files -D
  .superpowers/part6/d2-release-files`: `out/risa-0.1.0.rppack` and `notes.md`; `node
  /workspaces/retroplug-packs/tools/fields.mjs` on the archive prints Task 1's `requires` and `romRules`;
  `scan --rppack .superpowers/part6/d2-release-files/out/risa-0.1.0.rppack --text
  .superpowers/part6/d2-release-files/notes.md` prints `clean:`.
- [ ] **The full run at the commit to tag**: `$C` at `origin/main`'s tip, the full run of the Global rules (with the
  three `REQUIRE_TARGET` variables) exit 0, `PASS: 42/42` and `PASS: 4/4` with no skip.
- [ ] **PC2**: `git -C $C tag v0.1.0 && git -C $C push origin v0.1.0`; the tag's run green on four legs and `release`;
  `gh release view v0.1.0 -R tommitytom/RetroPlug-risa --json assets` lists `risa-0.1.0.rppack` alone.
- [ ] **The release itself is scanned**: `curl -fsSL` the asset (public, no token) into `.superpowers/part6/d2-v010/`
  and `gh release view v0.1.0 -R tommitytom/RetroPlug-risa --json body -q .body > .superpowers/part6/d2-v010/notes.md`;
  `scan --rppack .superpowers/part6/d2-v010/risa-0.1.0.rppack --text .superpowers/part6/d2-v010/notes.md` prints
  `clean:`.
- [ ] **Installed from its file** (this tree's CLI, a fresh home under `.superpowers/part6/d2-v010/home`, no index:
  `RETROPLUG_PACK_INDEX` names a missing file there, as the test runners do):
  `build/bin/retroplug-cli pack install .superpowers/part6/d2-v010/risa-0.1.0.rppack` prints `risa 0.1.0 installed`,
  and `pack list` shows risa (and the bundled Mesen beside the CLI) loaded.
- [ ] **Record** the runs (branch `main`, tag `v0.1.0`), the tag's commit `<T>` and the asset's SHA-256 and size in
  `.superpowers/part6/gate-d2-ci.txt`.

### Task 6: the index entry (controller)

**Files** (in `/workspaces/retroplug-packs`, on a new branch `add-risa-0.1.0` from `origin/main`): create
`packs/risa.json`.

- [ ] `git -C /workspaces/retroplug-packs status --short` prints nothing (it is on the local `add-smsggdj-0.1.0`
  branch today, clean); `git -C /workspaces/retroplug-packs fetch -q && git -C /workspaces/retroplug-packs switch -c
  add-risa-0.1.0 origin/main`.
- [ ] **`packs/risa.json`**, written with the Write tool in `packs/smsggdj.json`'s layout (one member per line, the URL
  spelled out four times, `archives` before `requires` and `romRules`), `<sha256>` and `<size>` the release asset's:

```json
{
  "id": "risa",
  "name": "risa",
  "description": "NES (MMC5) music tracker: its songs and battery in the Songs menu, its themes, fonts and DMC kits, DAW transport sync, and the risa-rom and n8-sync tools",
  "license": "MIT",
  "source": "https://github.com/tommitytom/RetroPlug-risa",
  "versions": [
    {
      "version": "0.1.0",
      "apiLevel": 5,
      "archives": {
        "linux-x64": {
          "url": "https://github.com/tommitytom/RetroPlug-risa/releases/download/v0.1.0/risa-0.1.0.rppack",
          "sha256": "<sha256>",
          "size": <size>
        },
        "linux-arm64": { "...": "the same three members" },
        "macos-universal": { "...": "the same three members" },
        "windows-x64": { "...": "the same three members" }
      },
      "requires": {
        "platforms": [
          "nes"
        ],
        "packs": []
      },
      "romRules": [
        {
          "extensions": [
            ".nes"
          ],
          "bytes": [
            { "at": 0, "hex": "4e45531a" },
            { "at": 6, "hex": "5308" },
            { "at": 10, "hex": "a0" }
          ]
        }
      ]
    }
  ]
}
```

  (The three `"...": "the same three members"` lines are written out in full, as `linux-x64`'s; `requires` and
  `romRules` are exactly `fields.mjs`'s output on the archive, member for member, in smsggdj's one-value-per-line
  layout; `provides` and `roms` are absent.)
- [ ] **Verify** (exit 0): with `B=/workspaces/cuttlefish/.superpowers/part6/d2-index-base`, `mkdir -p "$B"`,
  `git -C /workspaces/retroplug-packs archive origin/main packs | tar -x -C "$B"`, then, in the index repo,
  `node tools/check.mjs "$B/packs" packs/` (it downloads the asset and holds the entry to
  its `pack.json`); `npm test` unchanged and green; `scan --text /workspaces/retroplug-packs/packs/risa.json` prints
  `clean:`.
- [ ] **PI**: commit `risa 0.1.0: RetroPlug API level 5` (no attribution) from `.superpowers/part6/d2-msg.txt`
  (`git commit -F`); write the PR body (what it adds; the release URL; the check's local run; no "Generated with" line,
  no song name) to `.superpowers/part6/d2-index-pr.md`; then, before anything is pushed, `scan --text
  .superpowers/part6/d2-index-pr.md --text .superpowers/part6/d2-msg.txt` and `scan --range /workspaces/retroplug-packs
  origin/main..add-risa-0.1.0` (the branch's blobs and its message) print `clean:`; `git push -u origin
  add-risa-0.1.0`; `gh pr create -R tommitytom/retroplug-packs --title "risa 0.1.0" --body-file
  .superpowers/part6/d2-index-pr.md`; wait for `check` green on both Node versions; `gh pr merge <n>
  -R tommitytom/retroplug-packs --merge`; wait for `publish.yml` green; then
  `curl -fsSL https://tommitytom.github.io/retroplug-packs/index.json` lists `risa`.
- [ ] **The live index, locally** (this tree's CLI, a fresh home, the built-in index URL and key, no bundled packs):
  the header file, after `mkdir -p .superpowers/part6/d2-live`, `node -e 'require("fs").writeFileSync(process.argv[1],
  Buffer.from("4e45531a200453080000a00001000000", "hex"))' .superpowers/part6/d2-live/risa-header.nes`;
  `pack search risa` lists it; `pack for-rom .superpowers/part6/d2-live/risa-header.nes` prints
  `risa matches ... as its cart`, then the set lines `  mesen 0.2.0 ...` and `  risa 0.1.0 ...` and
  `  install: retroplug-cli pack install risa`; `pack install risa --yes` prints `installing risa needs:`,
  `mesen 0.2.0 installed` and `risa 0.1.0 installed`; `pack list` shows both loaded; from `$C`, with that home and no
  `--pack`, `retroplug-cli test test/cli roles --out <scratch> --fail-on-skip` passes. Record the PR, its merge and
  the publish run in `gate-d2-ci.txt`.

### Task 7: RetroPlug pins the cart and `risa-downstream` builds it (RetroPlug, Sonnet)

**Files:** create `.github/downstream/risa.json`; modify `.github/workflows/build.yml`, `AGENTS.md`.

- [ ] **`.github/downstream/risa.json`** (`<T>` from Task 5, the full hash):

```json
{
  "repo": "tommitytom/RetroPlug-risa",
  "commit": "<T>"
}
```

- [ ] **`build.yml:643-644`**, the upload's comment, becomes: `# The Mesen pack this run's packages/mesen builds,
  for the cart downstream jobs (smsggdj's, risa's): a cart's goldens ride the Mesen its RetroPlug commit points at, not
  the release its own repo pins.` (wrapped at 120).
- [ ] **The new job**, after `smsggdj-downstream` (the file's end):

```yaml
  # risa's pack, from its own repo at the commit .github/downstream/risa.json pins, built and tested by its own
  # tools/ci.sh against this run's SDK and the Mesen pack mesen-downstream built, with its goldens exact: a RetroPlug
  # change that breaks the cart, or moves its public goldens, fails here (AGENTS.md says how the pin moves). No CI holds
  # a risa ROM or save, so this runs the cart's public set, each file that needs them allowed its count of skips; the
  # ROM-gated cases and goldens run in the cart's full run, by hand. A failed mesen-downstream skips this job rather
  # than failing it: the run is red either way, but its cart result is missing.
  risa-downstream:
    needs: [linux, mesen-downstream]
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v7
        with:
          submodules: false

      - name: Read the pin
        id: pin
        run: |
          echo "repo=$(jq -r .repo .github/downstream/risa.json)" >> "$GITHUB_OUTPUT"
          echo "commit=$(jq -r .commit .github/downstream/risa.json)" >> "$GITHUB_OUTPUT"

      - uses: actions/checkout@v7
        with:
          repository: ${{ steps.pin.outputs.repo }}
          ref: ${{ steps.pin.outputs.commit }}
          path: risa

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

      - name: risa, at its pin, against this run's SDK and Mesen
        env:
          RETROPLUG_SDK_ARCHIVE: ${{ runner.temp }}/sdk-archive/retroplug-sdk-linux-x64.tar.gz
          RP_PARITY_REQUIRE_TARGET: "1"
          RP_RENDER_GOLDEN_REQUIRE_TARGET: "1"
          RP_KIT_GOLDEN_REQUIRE_TARGET: "1"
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
          risa/tools/fetch-sdk.sh "$RUNNER_TEMP/retroplug-sdk" linux-x64
          RETROPLUG_MESEN_PACK="$RUNNER_TEMP/mesen/$version" \
            risa/tools/ci.sh "$RUNNER_TEMP/retroplug-sdk" "$RUNNER_TEMP/risa-build"
```

- [ ] **`AGENTS.md:35-38`**, the downstream-pin bullet, becomes (the file stays under 200 lines):

```markdown
- **`.github/downstream/<cart>.json` pins the commit of a public cart's repo that `build.yml`'s `<cart>-downstream`
  job builds** (smsggdj's and risa's): bump it as a submodule pointer is, only to a commit whose own CI is green; a
  RetroPlug change that moves a cart's goldens points it at a cart branch re-recorded against that change, which merges
  once RetroPlug's run is green. **risa's ROM-gated cases and goldens run in no CI**: a change that moves Mesen's NES
  goldens, or touches the shell's sync, render or kit path risa rides, is also run on risa's repo by hand with the
  local resources tree (its README's full run, on `linux-x64-gnu13`) before its pin moves
  ([The pack SDK](spec/06-build-test.md#the-pack-sdk)).
```

- [ ] **Verify** (exit 0 each): `node -e` of the pin (`require("./.github/downstream/risa.json")` has `repo`
  `tommitytom/RetroPlug-risa` and a 40-hex `commit`); a by-hand run of the new step's script on this machine, with
  `RUNNER_TEMP` a scratch folder `.superpowers/part6/d2-t7/`, `build/sdk/retroplug-sdk-linux-x64.tar.gz` copied to its
  `sdk-archive/`, the Mesen archive from `CC=gcc-13 CXX=g++-13 RP_PARITY_REQUIRE_TARGET=1 packages/mesen/tools/ci.sh
  .superpowers/part6/d2-t7/sdk .superpowers/part6/d2-t7/mesen-build` (that SDK folder fetched first with
  `RETROPLUG_SDK_ARCHIVE=build/sdk/retroplug-sdk-linux-x64.tar.gz packages/mesen/tools/fetch-sdk.sh
  .superpowers/part6/d2-t7/sdk`) copied to its `mesen-archive/`, and `risa/` a clone of `/workspaces/RetroPlug-risa` at
  `<T>`, its output saved to `.superpowers/part6/d2-t7-downstream.log` (Task 15 cites it): `ci: passed (linux-x64)`;
  `wc -l AGENTS.md` under 200; `pnpm check:docs`.
- [ ] **Commit:** `ci: risa-downstream builds and tests the cart at its pin against each run's SDK and Mesen`

### Task 8: the Reaper `risa-sync` leg leaves (RetroPlug, Sonnet)

The user's decision (design section 8): a cart's legs leave with the cart. **Files:** delete
`tools/author-risa-rplg.js`, `tools/reaper-risa-author.lua`, `packages/retroplug/test-native/author-risa-rplg.ts`,
`packages/retroplug/test-native/risaSyncSong.ts`; modify the files below.

- [ ] **`git rm`** the four files.
- [ ] **`package.json:62-63`**: `reaper:risa-sync-author` and `reaper:risa-sync` go.
- [ ] **`tools/run-reaper-suite.sh`**: the header's `all fifteen\n# checks (9 audio renders + 6 editor/host checks)`
  (`:3-4`) becomes `all fourteen\n# checks (8 audio renders + 6 editor/host checks)`, and `:13`'s `run all 15` becomes
  `run all 14`; `CART_PACKS[risa-sync]=...` (`:82`) goes, and the `CART_PACKS` comment (`:79-80`) says the array is
  filled by the build block; `risa-sync` leaves `RENDER_SCENARIOS` (`:84`); the risa block (`:131-139`, its comment
  and six assignments) goes; `:141`'s `like risa-sync, no MIDI item` becomes `no MIDI item`; the build line (`:246`)
  loses `retroplug-risa-pack`; the risa author lines (`:270-271`) go. `grep -n risa tools/run-reaper-suite.sh` then
  prints nothing.
- [ ] **`tools/run-reaper-suite.ps1`**: the `risa-sync` scenario (`:94-97`, and the blank line before it) goes; `:131`'s
  `(risa, and any LSDj build the` becomes `(any LSDj build the`, the comment re-wrapped. Read the file back: the
  `$scenarios` array still closes with `)` after the `gg-sync` entry. (No pwsh here: the edit is checked by reading.)
- [ ] **`packages/retroplug/scripts/cart-tests.json`**: `carts.risa` goes, leaving `"carts": {}` and `mentions`
  unchanged.
- [ ] **Comments that named the risa author or song**: `packages/retroplug/test-native/author-sms-rplg.ts:3`,
  `packages/retroplug/test-native/smsSyncSong.ts:2` (`The SMS twin of risaSyncSong.ts` becomes `The SMS twin of risa's
  metronome song (in its repo's test/cli)`: no file name, which the gate's grep would catch),
  `tools/author-sms-rplg.js:4` (the risa author goes from the list) and `:13` (`the risa/LSDj ROMs` becomes `the LSDj
  ROMs`), `tools/reaper-sms-author.lua:8` and `:13` (`reaper-risa-author.lua, and structurally identical to it`
  becomes a sentence that names `reaper-lsdj-author.lua` alone; `as the LSDj and risa renders use` becomes `as the
  LSDj renders use`), and
  `packages/retroplug/scripts/lib/nativeBundle.mjs:3` (`(tools/author-sms-rplg.js, tools/author-risa-rplg.js) both
  build` becomes `(tools/author-sms-rplg.js) builds`). Read each sentence whole after the edit.
- [ ] **Docs of the leg** (in this commit: `spec/14:95` links the deleted Lua file):
  - `spec/14-hosts-harnesses.md`: the paragraph **risa's sync render.** (`:92-95`) goes; `:22-24` no longer name risa
    (`No product links BlipToaster or smsggdj, so a leg that rides one ...`, the in-tree-pack clause and
    `reaper:risa-sync (risa)` gone); `:34-35` (`each in-tree cart's npm entry builds ...`) goes and the authors list
    names `tools/author-sms-rplg.js` alone; `:38`'s `(6b to 6d)` stays (history); `:114`'s `A scenario whose ROM is
    absent (risa) reports SKIP` becomes `A scenario whose ROM is absent (an LSDj build) reports SKIP`.
  - `spec/06-build-test.md:1691-1693`: `fans all fifteen out concurrently - the 9 render scenarios` becomes `fourteen`
    and `8`, and `risa-sync` leaves the list (the line's existing dash is left as it is).
  - `docs/lsdj.md:485-486`: `; the risa author script reads\nthe variable the same way for its ROM` goes (the sentence
    ends at `authors its three fixtures from that tree.`).
  - `spec/13-subsystems.md:62-63`: the `pnpm reaper:risa-sync` clause ("then `pnpm reaper:risa-sync` for the real-DAW
    drift render (not in CI)") goes; the rest of the risa entry is Task 12's.
- [ ] **Left as it is**: `tools/reaper-timing-analyze.py:15-16` names `reaper-risa-sync` among the stems its labels
  served. It is a comment in a Python file, which no 6d-2 task edits (no Python is written or run here); spec/07's
  dead-code entry is not the place for it either, so the report names it and it stays until that file is next edited.
- [ ] **Verify** (exit 0 each): `bash -n tools/run-reaper-suite.sh`; `pnpm typecheck` (two `test-native` files are
  gone); `pnpm test source-literals` (the emptied `carts`, the guard's probe and the mentions); `pnpm check:docs`;
  `git grep -n -E 'author-risa-rplg|reaper-risa-author|risaSyncSong|reaper:risa-sync' -- ':!docs'` prints only
  `packages/risa/test/cli/...` lines (the cart's own copy, which leaves in Task 9) and nothing else.
- [ ] **Commit:** `tools: the Reaper risa-sync leg leaves with the cart; its headless twins are the cart's sync tests`

### Task 9: `packages/risa` leaves RetroPlug (RetroPlug, Sonnet)

**Files:** delete `packages/risa/`, `packages/retroplug/scripts/gen-risa-symbols.mjs`; modify the files below.

- [ ] **First**: `git diff --stat <P> HEAD -- packages/risa` prints nothing (nothing changed here after Task 1's copy).
  If it does, port the change to the cart repo first (a cart commit, scanned, pushed by the controller).
- [ ] **The package**: `git rm -r packages/risa` (its untracked `test/sdk/` and `node_modules/` go with `rm -rf
  packages/risa` after); `git rm packages/retroplug/scripts/gen-risa-symbols.mjs`.
- [ ] **The build**:
  - `CMakeLists.txt:403-405`: `set(_rp_cart_packages risa) ...` goes and the `foreach` reads `foreach(_rp_package IN
    LISTS _rp_first_packages _rp_test_packages RP_DEV_PACKAGES _rp_last_packages)` on one line; `:419-423` (the
    comment on the packages built as packs with no `native/` folder and `retroplug_pack(risa TS_HALVES)`) go whole.
  - `packages/native/CMakeLists.txt:295`: `foreach(_pack retroplug-mesen-pack retroplug-risa-pack)` becomes
    `foreach(_pack retroplug-mesen-pack)`.
  - `package.json:28-29`: `test:cli-ts` loses `retroplug-risa-pack`, `test:cli-ts:packs` loses `retroplug-risa-pack`
    and `retroplug-risa-pack-archive`.
  - `packages/retroplug/package.json:31`: the `@retroplug/risa` devDependency goes; `pnpm install`; `pnpm-lock.yaml`
    loses the importer and the link (stage it).
- [ ] **`tools/run-cli-ts-tests.sh`**: section 9d (`:1139-1184`, from its comment through `contains "risa: ...every
  parity file ran"`) goes whole; `:24-25` become `# Mesen's own tests (packages/mesen/test/cli) run from its folder, as
  its repo does; smsggdj's and risa's tests run in\n# their own repos' CI and in build.yml's smsggdj-downstream and
  risa-downstream.`; `:966-967`'s `(the pack mode's binary\n# links no cart (_rp_cart_packages in CMakeLists.txt), so
  its carts' tools are absent the same way)` becomes `(the pack mode's binary\n# links no cart, so a cart's tools are
  absent the same way)`. `bash -n` and the suite hold it.
- [ ] **`no-cart-literals.test.ts`** (`packages/retroplug/test/source-literals/`): the two risa imports (`:25-26`) go;
  `CART_PACKS` and `CART_APPS` (`:28-35`, with `CART_PACKS`' doc comment) and `CART_LIST`, `cartApp` and
  `CART_NODE_TYPES` (`:44-46`) go, `DEPARTED_CARTS` (`:36-43`) staying; `DEPARTED_CARTS` gains
  `risa: ["risa", "risa-assets", "risa-sync"],` and its doc comment ends `...; smsggdj's pack is its own public
  repo's since part 6c-2, and risa's since part 6d-2.`; `CART_KNOWLEDGE` becomes
  `const CART_KNOWLEDGE = Object.values(DEPARTED_CARTS).flat();`; `NODE_TYPES` loses `.concat(CART_NODE_TYPES)`;
  `NODE_PREFIXES` concatenates `Object.keys(DEPARTED_CARTS)` alone (its comment already says the departed carts'
  prefixes are guarded through `DEPARTED_CARTS`). `rp.risa.sync` is then held by the `rp.risa.` prefix.
- [ ] **`cart-scan.mjs:2-7`** (the header): `Finds the test files that ride a cart (BlipToaster, smsggdj or risa)`; the
  three carts' tests left the shell (6b-1, 6c-1, 6d-1) and their packages (6b-2, 6c-2, 6d-2) for their own repos; the
  scan still knows all three names, so a shell test that starts riding one fails as unlisted. Its rules and the probe
  stay.
- [ ] **`shared-modules.test.ts:141`**: the risa line goes.
- [ ] **`tools/check-contract-types.mjs`**: `:13-14` (the risa halves in the list) go, and the header gains `risa's ts/
  is typechecked by its repo's tools/ci.sh, which build.yml's risa-downstream runs against each run's SDK.` beside
  smsggdj's sentence; `:67` (`...sources("packages/risa/ts")...`) goes, and with it `sources()` (`:38-47`) and
  `readdirSync` from the `node:fs` import if nothing else uses them (`grep` each).
- [ ] **`build.yml:142-144`**: the comment ends `...instead of skipping.` (the clause `(the kit golden's too, which
  risa's pack tests compare its DMC bank to)` goes; the variable stays: harmless, and no check is loosened).
- [ ] **Comments that pointed at `packages/risa/...`** now say "risa's repo (`<path>`)" with the path inside that repo:
  `packages/native/cli/main.cpp:242-243` (`n8-sync in\n// packages/risa/ts/cli` becomes `n8-sync is risa's pack's,
  its repo's ts/cli/n8Sync.ts`), `packages/tracker/ts/nes/kitBank.ts:5` (`(@retroplug/risa/rom/kit)` becomes `(its
  repo's ts/rom/kit.ts)`), `packages/native/test/packs/console-fixture/tracker/ts/ui/debugOverlay.ts:2` and `:8-9` (the
  stale `(risa, linked into the product, shares one module and needs none of this.)` becomes `(A package linked into
  the product shares one module and needs none of this.)`), `.../tracker/ts/ui/overlay.ts:3`, `.../tracker/ts/ui/
  views.ts:3`, and under `packages/retroplug/`: `test-native/parity/scenes.ts:3`,
  `test/hosts/battery-listing.test.ts:6`, `test/menu/asset-file-actions.test.ts:9`,
  `test/menu/recorded-trees.test.ts:9`, `test/system-settings/registry.test.ts:6`,
  `test/systems/store-graph.test.ts:92`, `test/tracker/romName.test.ts:3`, `test/tracker/saveWorking.test.ts:8`,
  `test/tracker/songCatalog.test.ts:3`, `test/tracker/workingSongDirty.test.ts:11`; `packages/retroplug/README.md:47`
  drops `@retroplug/risa`.
- [ ] **Doc links** into the deleted folder (`pnpm check:docs` names each) become links to the same file in the public
  repo (`https://github.com/tommitytom/RetroPlug-risa/blob/main/<path>`): `spec/00-overview.md:105`,
  `spec/04-roles-protocol-nodes.md:191`, `:587`, `:590`, `spec/06-build-test.md:878`, `:1469`, `:1494`,
  `spec/08-profiling.md:58`, and `docs/nesflix-sync.md:61`, `:62`, `:257`, `:269` (a design sketch, not a plan record,
  so `check:docs` errors on it: `ts/risaSync.ts`, `ts/risaRole.ts`, `ts/app.ts`, `ts/index.ts`). (The prose around
  them is Task 12's; nesflix's stays as it is.)
- [ ] **The grep gate** prints nothing (`cart-scan.mjs` keeps `@retroplug/risa` and `__RISA_SRC__` on purpose; `docs/`
  is history; `spec/` text is Task 12's):

```bash
git grep -n -E 'packages/risa|@retroplug/risa|retroplug-risa-pack|_rp_cart_packages|gen-risa-symbols|RISA_CLI_SKIPS|RISA_PARITY_SKIPS' \
	-- ':!docs' ':!spec' ':!packages/retroplug/test/source-literals/cart-scan.mjs'
```

- [ ] **Stale build outputs out of the way** first, so a local run cannot pass on a pack CI could not build: `mkdir -p
  .superpowers/part6/d2-stale && mv build/packs/risa build/packs/risa-0.1.0.rppack .superpowers/part6/d2-stale/`
  (whichever exist; never `rm -rf build`).
- [ ] **The departed guard, red then green**: write an untracked `packages/retroplug/src/zz-departed-probe.ts` holding
  `export const probe = ["risa", "risa-assets", "risa-sync", "rp.risa.sync"];` with the Write tool; `pnpm test
  source-literals` fails, its output naming each of the four in that file; delete the probe; the same run passes. The
  probe is never staged.
- [ ] **Verify** (exit 0 each): `./build.sh`; `pnpm typecheck`; `pnpm check:boundaries`; `pnpm check:docs`;
  `pnpm test`; `pnpm test source-literals`; `pnpm test:native`; `pnpm test:native:packs`; `pnpm test:ui`;
  `pnpm test:ui:packs`; `RP_RENDER_GOLDEN_REQUIRE_TARGET=1 RP_PARITY_REQUIRE_TARGET=1 RP_KIT_GOLDEN_REQUIRE_TARGET=1
  pnpm test:cli-ts`; the same for `pnpm test:cli-ts:packs`.
- [ ] **Commit:** `risa: the package leaves for its own repo; nothing here builds or reads it`

### Task 10: the in-tree cart routing goes (RetroPlug, Sonnet)

No cart is in the tree, so the routing that gave a cart test its in-tree pack is dead (`cart-tests.json`'s `carts` is
empty since Task 8). **Files:** delete `packages/retroplug/scripts/lib/cartTests.mjs`,
`packages/retroplug/test/_cartPackages.ts`; modify the files below.

- [ ] **`run-native-tests.mjs`** (`packages/retroplug/scripts/`): the `cartTests.mjs` import (`:26`) goes; the default
  mode's comment (`:37-39`) ends `no cart is linked (each is a pack of its own repo).` and the pack mode's (`:40-42`)
  loses `a cart test's cart from the path`; `cartIds` and `cartDirs` with their comment (`:102-106`) go; the loop that
  checks a ridden cart's pack is built (`:230-240`) goes; `modePacks` (`:259`) is `[...new Set([...MODE.packs,
  ...fixtureIds])]`; in the pack mode the path is `[...new Set([MESEN_PACK, ...fixtureDirs(slug)])].join(SEP)` and its
  comment (`:320-321`) goes; the default mode's `if (fixture || cartIds(slug).length)` becomes `if (fixture)` and its
  path `fixtureDirs(slug).join(SEP)`. `relative` and the other imports stay only if still used (`grep`).
- [ ] **`run-ui-tests.mjs`**: the import (`:24`) goes; the comment at `:39` likewise; `cartIds`, `packDir` and their
  comment (`:260-265`) go and `packPath` is `const packPath = (slug) => [...new Set([...(PACKS ? [MESEN_PACK] : []),
  ...(PACK_TESTS[slug] ?? []).map(fixtureFolder)])].join(SEP);`; the built-pack loop (`:300-310`) goes; `__MODE_PACKS__`
  (`:376`) is `[...new Set([...MODE.packs, ...(MUST_LOAD[slug] ?? [])])]`; the path condition (`:404`) is `PACKS ||
  PACK_TESTS[slug]`.
- [ ] **`test-native/_packsPrelude.ts:8-9` and `test-ui/_packsPrelude.ts:11-12`**: `Mesen alone; a cart test's cart
  joins it through\n// the routing (scripts/lib/cartTests.mjs).` becomes `Mesen alone, and a fixture file's fixture
  packs.`
- [ ] **`_cartPackages.ts`'s three users** drop the filter, which is a no-op with no cart listed:
  `test/graph/protocol-nodes.test.ts` (`:21` the import; `:35-39` `const ownTypes = new
  Set(protocolNodesRegistry.entries().map((e) => e.item.type));`, its comment `The nodes this file reads: every
  package's, so a package added later is checked too.`), `test/system-settings/registry.test.ts` (`:13`; `:23-25`
  likewise for `ownKinds`; `:5-6`'s `(risa's: packages/risa/test/cli/roles.test.ts)` was Task 9's repoint, kept), and
  `test/systems/store-graph.test.ts` (`:48`; `:91-92`'s comment says the cases cover every package's protocol roles,
  the carts' being their own repos'; `:1029` `const own = roleNodesRegistry.entries().map((e) => e.item.kind);`).
- [ ] **Comments on "the carts loaded as packs"**: `packages/native/CMakeLists.txt:221`, `:290-291` and `:445`, and
  `packages/native/cmake/plugin.cmake:141`, say "Mesen loaded as a pack" (no cart is a pack of this tree);
  `.github/workflows/build.yml`'s three step names (`:123`, `:130`, `:151`) become `Native tier with Mesen loaded as a
  pack`, `UI tier with Mesen loaded as a pack` and `CLI TypeScript harness with Mesen loaded as a pack`, and their
  comments (`:120-121`, `:152-153`) drop the cart clauses.
- [ ] **Verify** (exit 0 each): `node --check` on both runners; `git grep -n -E
  'cartTests|cartPacksFor|cartPackDir|_cartPackages|isNotCart|CART_PACKAGES|carts loaded as packs|the carts as packs'
  -- ':!docs' ':!spec'` prints nothing; `./build.sh`; `pnpm typecheck`; `pnpm check:boundaries`; `pnpm test`;
  `pnpm test source-literals`; `pnpm test:native`; `pnpm test:native:packs`; `pnpm test:ui`; `pnpm test:ui:packs`.
- [ ] **Commit:** `test: the in-tree cart routing goes; no cart is a pack of this tree, and cart-tests.json still guards
  the shell`

### Task 11: the live workflow resolves and installs the risa set (RetroPlug, Sonnet)

**Files:** modify `.github/workflows/pack-index-live.yml`.

- [ ] **The header** (`:1-14`): the first paragraph adds `then, in a second fresh home, it resolves a risa ROM header
  to risa's set, installs it and runs risa's roles test there`; the third says `then pack install <cart> --yes` and
  `each cart's roles test`, and ends: `No risa ROM can be published, so risa's for-rom reads a 16-byte iNES header the
  job writes (a PAL release's header; the rule reads bytes 0 to 3, 6, 7 and 10 alone); risa's set gets a home of its own
  because once Mesen is installed (smsggdj's set brings it) a cart's set no longer lists it.` (wrapped at 120).
- [ ] **`env`**: `RISA_TAG: v0.1.0` after `SMSGGDJ_TAG` (`:53`).
- [ ] **A checkout** after smsggdj's (`:88-93`):

```yaml
      - name: Check out risa at the release tag
        uses: actions/checkout@v4
        with:
          repository: tommitytom/RetroPlug-risa
          ref: ${{ env.RISA_TAG }}
          path: risa
```

- [ ] **Two last steps**, after smsggdj's roles step:

```yaml
      - name: Resolve and install the risa set from the live index, in a home of its own
        run: |
          exe=""
          if [ "${{ matrix.platform }}" = windows-x64 ]; then exe=".exe"; fi
          cli="$RUNNER_TEMP/sdk/bin/retroplug-cli$exe"
          # A second fresh home: smsggdj's set installed Mesen in the first, and once Mesen is installed a cart's set
          # no longer lists it.
          home="$RUNNER_TEMP/live-home-risa"
          rm -rf "$home"
          mkdir -p "$home"
          export RETROPLUG_PACKS_DIR="$home/packs" RETROPLUG_PACKS_CACHE_DIR="$home/packs-cache"
          export RETROPLUG_USER_CONFIG_DIR="$home/config" RETROPLUG_NO_BUNDLED_PACKS=1
          risa_ver="${RISA_TAG#v}"
          mesen_ver="${MESEN_TAG#v}"
          # No risa ROM can be published: a PAL release's 16-byte header (iNES 2.0, mapper 5 with its battery, 64 KB of
          # PRG-NVRAM; the rule reads bytes 0 to 3, 6, 7 and 10 alone), written by a relative name every platform's
          # CLI reads.
          node -e 'require("fs").writeFileSync("risa-header.nes", Buffer.from("4e45531a200453080000a00001000000", "hex"))'
          "$cli" pack for-rom risa-header.nes | tee "$home/for-rom-risa.txt"
          # The cart's own block alone, from its head to its install line (Mesen's console block lists Mesen too).
          awk '/^risa matches .* as its cart$/ { f = 1 } f { print } f && /^  install: / { exit }' \
            "$home/for-rom-risa.txt" > "$home/cart-block.txt"
          grep -q "risa matches .* as its cart" "$home/cart-block.txt"
          grep -Eq "^  mesen $mesen_ver " "$home/cart-block.txt"
          grep -Eq "^  risa $risa_ver " "$home/cart-block.txt"
          grep -qx "  install: retroplug-cli pack install risa" "$home/cart-block.txt"
          "$cli" pack install risa --yes | tee "$home/install.txt"
          grep -q "installing risa needs:" "$home/install.txt"
          grep -q "mesen $mesen_ver installed" "$home/install.txt"
          grep -q "risa $risa_ver installed" "$home/install.txt"
          "$cli" pack list | tee "$home/list.txt"
          grep -i mesen "$home/list.txt" | grep -qi loaded
          grep -i risa "$home/list.txt" | grep -qi loaded

      - name: risa's roles on the installed pair (the cart's own test)
        working-directory: risa
        run: |
          exe=""
          if [ "${{ matrix.platform }}" = windows-x64 ]; then exe=".exe"; fi
          home="$RUNNER_TEMP/live-home-risa"
          # No --pack: risa and Mesen are the ones the set install put in risa's home (set here, over the first
          # home's variables the smsggdj step exported for the job).
          RETROPLUG_PACKS_DIR="$home/packs" RETROPLUG_PACKS_CACHE_DIR="$home/packs-cache" \
            RETROPLUG_USER_CONFIG_DIR="$home/config" RETROPLUG_NO_BUNDLED_PACKS=1 \
            "$RUNNER_TEMP/sdk/bin/retroplug-cli$exe" test test/cli roles --out "$RUNNER_TEMP/risa-roles-out" \
            --fail-on-skip
```

- [ ] **Verify**: the install step's script by hand on this machine (`cli=build/bin/retroplug-cli`, `RUNNER_TEMP` a
  scratch folder, `RISA_TAG=v0.1.0 MESEN_TAG=v0.2.0`, run from a scratch working directory): every `grep` holds (Task
  6's local live check is the same run); then the roles step from `$C` with that home: `PASS`. The workflow itself is
  checked at PR1 (its push runs it).
- [ ] **Commit:** `ci: the live proof resolves a risa header to its set in a home of its own and installs it with
  --yes`

### Task 12: docs (RetroPlug, Sonnet)

**Files:** `spec/00`, `02`, `04`, `06`, `07`, `08`, `11`, `13`, `14`, `README.md`,
`docs/downloadable-packs-part6-design.md`, `docs/downloadable-packs-loading-design.md`. No sentence written here names
a song; none keeps `packages/risa`, `@retroplug/risa` or `retroplug-risa-pack` except as "risa's former in-tree
package".

- [ ] **spec/00** (`:105`): the carts row is `packages/lsdj/` and `packages/mgb/`, its text the two carts' (`rp.lsdj.*`,
  `rp.mgb.midi`; the tracker LSDj), with no `_rp_cart_packages` clause left in it; smsggdj's paragraph after the
  table (`:114-115`) becomes one for both: `smsggdj's pack (the sms-sync role, its catalogs and its node) and
  risa's (the risa, risa-assets and risa-sync roles, its codec, catalogs, asset views, node and the risa-rom and
  n8-sync tools) are public packs in their own repos ([smsggdj's](...),
  [risa's](https://github.com/tommitytom/RetroPlug-risa)), in the pack index.`
- [ ] **spec/02**: `:1834`'s `(and build/packs/risa/0.1.0, the cart pack)` goes; `:1839-1843` say a pack with no native
  half is `retroplug_pack(<package> TS_HALVES)`, built in this tree for the fixture packs and out of tree, each in its
  own repo, for BlipToaster's, smsggdj's and risa's (risa's with views, cli and protocol halves); `:1849-1850`'s
  `which risa's and BlipToaster's asset views and patchers share` and `which risa's halves reach` say the NES carts'
  packs (BlipToaster's, risa's), out of tree. `:287`, `:1705`, `:1960` stay (behaviour of a cart that still exists).
- [ ] **spec/04**: `:191`'s `risa-sync in [@retroplug/risa](...)` becomes `risa-sync in risa's pack ([its
  repo](https://github.com/tommitytom/RetroPlug-risa/blob/main/ts/app.ts))`, as smsggdj's reads; the other rows stay.
- [ ] **spec/06**:
  - `:65`: the examples are `retroplug-mesen-pack` and `retroplug-trackfix-pack`; the sentence about risa's TS-only
    pack declared from the root goes (no package is declared from the root now).
  - `:75`: `it depends on the Mesen and risa packs` becomes `it depends on the Mesen pack`.
  - `:214`: `retroplug-risa-pack-archive` becomes `retroplug-trackfix-pack-archive`.
  - `:746` (the `dev` list's paragraph): `risa is built only as the in-tree pack the tests load (_rp_cart_packages),
    the other two live in repos of their own` becomes `all three live in repos of their own`; no cart package is in
    this tree.
  - `:1677` (the `test:cli-ts` row): the sentence `Section 9d runs risa's own tests from its pack's folder (above).`
    goes.
  - `:508-515` (**A public cart.**): `(smsggdj's, tommitytom/RetroPlug-smsggdj, and risa's, tommitytom/RetroPlug-risa)`;
    add: a cart whose tests need files no repo may carry (risa's ROMs and saves) reads them from a local resources tree
    through `-- --resources`, its `tools/ci.sh` allowing each such file its count of skips, so CI and the downstream
    job run its public set and the full run is by hand (AGENTS.md's rule says when).
  - `:815`: the example `@retroplug/risa/risaIntegration` becomes `@retroplug/lsdj/lsdjIntegration`.
  - `:877-879`: `risa's tests are its pack's, in packages/risa/test` becomes `risa's and smsggdj's tests are their
    repos', run by their CI and by risa-downstream and smsggdj-downstream`.
  - `:1213-1225` (the cart-tests data rule): `cart-tests.json` lists no cart today (`"carts": {}`): every cart's tests
    left with its package, and the file's guard still fails a shell test that rides a departed cart; the routing
    paragraph (`A listed file gets its cart's in-tree pack ...`, through `until 6d.`) goes, replaced by one sentence:
    a dev standalone gets a cart's pack from the index (or Settings > Packs > Install from File).
  - `:1252-1256`: `__RISA_SRC__` (gone from the runners in 6d-1) leaves both sentences.
  - `:1296-1297`: `risa` and `blocks-tiny-risa` are risa's repo's goldens (`test/parity`), proved in RetroPlug by
    `risa-downstream` (the structural cases) and by its full run (the ROM cases).
  - `:1468-1474` (the SDK's kit compile): `risa's kit-parity.test.ts` is its repo's (the Task 9 link), and the closing
    `(RP_KIT_GOLDEN_REQUIRE_TARGET=1 in both CLI-tier CI steps)` becomes `(RP_KIT_GOLDEN_REQUIRE_TARGET=1 on its
    repo's linux-x64 leg and in risa-downstream)`.
  - `:1493-1496`: risa's renders are its repo's (`test/parity/render-baseline.test.ts`), the ROM cases in its full run.
  - `:1518` and `:1525`: `risa's pins are its pack's render-baseline` becomes `its repo's`; `without risa` stays.
  - `:1549-1565` (**What still loads Mesen.**): only Mesen's own pack tiers load it in this tree; BlipToaster's,
    smsggdj's and risa's tests are their repos'. risa's paragraph says: its 46 files run in its repo's CI on all four
    platforms (the public set, each gated file its count of skips) and in `risa-downstream`, the ROM cases and the
    goldens that need them in the full run by hand with the resources tree on `linux-x64-gnu13`; the interim
    platform gap (6d-1's) is closed. The local-cost sentence about `pnpm test:cli-ts` with the tree goes (the tier no
    longer runs risa).
- [ ] **spec/07**:
  - **Part 6 is built**: the checklist line `Part 6: cart code moves out` (`:22`) and its entry (`:210-225`, through
    its M2e-plan citation) go (the AGENTS.md rule: a finished item is deleted, not ticked).
  - `The cart repos say RetroPlug's pack support is unreleased` (`:23`, `:227-232`): the entry names risa's README and
    release notes beside BlipToaster's and smsggdj's.
  - `The Node addon loads no pack` (`:516-521`): `risa's in-tree one, ` goes.
  - `:692-694`: `risa's test/cli/dsp-risa-sync in its pack` becomes `in its repo`.
  - Nothing new is added (no question dumps): the ROM-gated goldens are a known limit, in spec/06 and AGENTS.md.
- [ ] **spec/08** (`:58`): the link is Task 9's; the row stays.
- [ ] **spec/11** (`:184-185`): `risa's pack's render.test.ts (test/cli, gated on the local resources tree, section 9d
  of the CLI tier)` becomes `risa's repo's render.test.ts (test/cli, in its full run on the local resources tree)`.
- [ ] **spec/13** (`:18`, `:54-64`): `Code:` is its repo's (`ts/`: the codec, ROM and runtime, `risaRole.ts`,
  `risaSync.ts`, `risaSongCatalog.ts`, `risaAssetCatalog.ts`), a public pack in the index; **Prove a change:** the
  cart's `tools/ci.sh` (the public set) and its full run (`RISA_RESOURCES=<tree>`, no skip, the goldens exact on
  `linux-x64-gnu13`), then `risa-downstream` here (the `pnpm reaper:risa-sync` clause went in Task 8).
- [ ] **spec/14** (`:188-197`): `then the in-tree pack of each cart the file under test rides (build/packs/<id>/
  <version>)` goes, and `and the carts' retroplug-<cart>-pack` goes; `:239-243` (section 9d) go, the sentence ending
  `smsggdj's and risa's tests are their repos', run by their CI and by smsggdj-downstream and risa-downstream`.
- [ ] **README.md**: after smsggdj's paragraph (`:150-151`), `risa's support is a pack (risa) from the pack index:
  RetroPlug offers it when a risa ROM is opened, or retroplug-cli pack install risa. risa itself is not included; get
  it from its own releases.`; the CLI table's `risa-rom` and `n8-sync` rows (`:286-287`) end `(the risa pack's)`, as
  `bliptoaster-rom`'s ends `(the BlipToaster pack's)`.
- [ ] **The design doc** (`docs/downloadable-packs-part6-design.md`): the status line ends `6d-2 (risa in its own
  public repo, in the index, section 8; [its plan](downloadable-packs-part6d2-plan.md)) is built: part 6 is built.`;
  section 8 gains, after 6d-1's paragraph, the **Built (6d-2)** paragraph below (the controller corrects any number the
  run changed); section 8's licence paragraph ("Decided (the user, 2026-12-11): the licence.") gains one sentence:
  `Decided (the user, 2026-12-14): risa's author's permission also covers BlipToaster's use of risa's kits, fonts,
  theme and ROM code in its ROMs, which RetroPlug and RetroPlug-mesen carry as test ROMs.`; section 10 becomes `None:
  the three index PRs (Mesen 0.2.0, smsggdj 0.1.0, risa 0.1.0) are merged.` Section 9 stays.

```markdown
*Built (6d-2):* risa's pack is the public repo `tommitytom/RetroPlug-risa`, a byte copy of the package at its root with
a fresh history, carrying nothing of risa itself: a scan of its tree, its history, its release and its index entry for
the song names risa's saves hold and for the local fixtures' bytes is clean. Its CI (`ci.yml`, `tools/ci.sh`)
typechecks `ts/` and the tests against the SDK its `sdk.json` pins, builds the pack, checks what its halves import
(the kit jobs, kit chain and N8 bridge the host provides) and runs its 46 test files on the pinned Mesen release on all
four platforms: the public set, each file whose cases need risa's ROMs or saves allowed exactly its count of skips
(the counts RetroPlug's CLI tier allowed), so 6d-1's interim platform gap is closed. `RISA_RESOURCES=<tree>
tools/ci.sh` is the full run: no skip, the goldens exact on `linux-x64-gnu13`. `v0.1.0` is released (one `.rppack`,
listed under every platform) and in the index (`packs/risa.json`, API level 5, the header-bytes rule). RetroPlug pins
the cart's commit in `.github/downstream/risa.json`, `risa-downstream` runs its `tools/ci.sh` against each run's SDK
and Mesen with its public goldens exact, and AGENTS.md's pin rule names the ROM-gated goldens' by-hand run. The live
workflow resolves a 16-byte risa header to the set `mesen` + `risa` in a home of its own, installs it and runs risa's
`roles` test on the installed pair. `packages/risa`, the Reaper `risa-sync` leg (its headless twins are the cart's
`dsp-risa-sync`, `dsp-risa-sync-grid` and `dsp-risa-sync-locate` and its `risa` parity group), the CLI tier's section
9d and the in-tree cart routing (`cartTests.mjs`, `_rp_cart_packages`, `_cartPackages.ts`) are gone; `cart-tests.json`
lists no cart and still guards the shell, and risa's ids are frozen in `DEPARTED_CARTS`. RetroPlug's tracked docs no
longer spell a song name of risa's saves nor embed one (git history keeps them, as decided). Nothing that needs a risa
ROM or save runs in any CI: its full run is by hand.
```

- [ ] **The loading design** (`docs/downloadable-packs-loading-design.md:37-45`, the road's item 6): its status
  sentence says 6a to 6d are built (BlipToaster a private dev pack, smsggdj and risa public packs in the index, with
  links to the 6b-1, 6c-1, 6c-2, 6d-1 and 6d-2 plans): part 6 is built.
- [ ] **Verify** (exit 0): `pnpm check:docs`; `awk 'length > 120'` over each edited file prints nothing in a line this
  task touched; no em dash in an added line (`git diff -U0 | grep '^+' | grep -cP '\x{2014}'` is 0); the gate's own
  `no-risa-refs` grep (Task 14's pattern) restricted to `-- spec README.md` prints nothing once lines linking into
  `github.com/tommitytom/RetroPlug-risa` are set aside, and `git grep -n -i 'section 9d' -- spec` prints nothing;
  `scan --text` on each edited file prints `clean:`.
- [ ] **Commit:** `docs: part 6d-2 is built: risa's pack is a public pack in its own repo and the index; part 6 is
  built`

### Tasks 13a and 13b: RetroPlug's docs name no song of risa's saves and embed none (RetroPlug, Sonnet)

The data rule covers RetroPlug's tracked tree; the scan finds 228 hits on 132 lines of 12 `docs/` files (227 names,
11 of them glued into identifiers, and the embedded battery; Found while planning) once Task 9 has removed
`packages/risa`. Git history keeps them (the design's decision); this is the tip. The work is split so each report is
reviewable: **13a** is `docs/downloadable-packs-part6d1-plan.md` (91 hits on 31 lines), **13b** the other eleven
files (137 hits on 101 lines, the embedded battery among them). Each is one commit, and each runs the same steps on
its own files, which the steps write out literally (no shell variable holds a file list: the dev box's shell is zsh,
which does not split an unquoted one):

- [ ] **The hits**: `scan "${RP_ALLOW[@]}" --tracked /workspaces/cuttlefish > .superpowers/part6/d2-t13<x>-before.log`
  (`<x>` is `a` or `b`); every hit is in a `docs/` file of the list under "Found while planning", and this task
  takes those of its own files. Then the hit lines, as `file:line`:
  `grep '^HIT docs/' .superpowers/part6/d2-t13<x>-before.log | sed -E 's/^HIT ([^:]*): .*line ([0-9]+).*/\1:\2/' | grep
  <this task's files> | sort -u > .superpowers/part6/d2-t13<x>-hit-lines.txt` (13a: 31 lines; 13b: 101).
- [ ] **Each name hit** is replaced, with the Edit tool, by its stand-in from `.superpowers/part6/d2-risa-names.txt`
  (the second column), in context (an Edit's `old_string` takes enough of the line to be unique; never `replace_all`
  on a short name, which would also hit other words). A name standing alone takes the stand-in in the same case. A name
  inside a longer token is replaced inside it, the rest of the token kept: in an identifier (`<name>Sav`,
  `gold<Name>`, `<Name>Record`) the stand-in takes the name's own casing (lower, upper, or capitalised), so the
  identifier stays one (`<standin>Sav`); a fixture's stem written bare (an old test's `savBytes("<stem>")` key)
  keeps its prefix and suffix and takes the stand-in, lower case; a name in a file name in a path (an SD card ROM's
  name in `modular-graph-phase-c5-plan.md`) likewise. Nothing else on the line changes.
- [ ] **The embedded battery** (13b): in `docs/modular-graph-phase-f1-plan.md` (the diff line at `:29045`), the base64
  string between the quotes becomes `<a risa battery's base64, removed in part 6d-2>`; the key and the rest of the
  diff stay.
- [ ] **Verify** (exit 0 each): `scan "${RP_ALLOW[@]}" --tracked /workspaces/cuttlefish` holds no hit in this task's
  files (after 13b it prints `clean:`, with BlipToaster's six notes); `git diff --stat HEAD` names only this task's
  files; every hit line changed and no other line did, compared against `HEAD` so a staged file reads the same:

```bash
git diff -U0 HEAD -- <this task's files, written out> | awk '/^--- a\//{f = substr($2, 3)} /^@@/{split($2, a, ",");
	s = substr(a[1], 2); n = (a[2] == "" ? 1 : a[2]); for (i = 0; i < n; i++) print f ":" s + i}' | sort -u |
	diff .superpowers/part6/d2-t13<x>-hit-lines.txt -
```

  prints nothing; `pnpm check:docs`; no em dash in an added line. The commit message and the report name no song.
- [ ] **Commit:** 13a `docs: the part 6d-1 plan names no song of risa's saves`; 13b `docs: the old plans and designs
  name no song of risa's saves and embed none of their bytes`

### R3: RetroPlug's changes before the gate (Opus, independent)

- [ ] An Opus reviewer who implemented none of Tasks 7 to 13b reads their eight commits whole against this plan and the
  tree, and reports in `.superpowers/part6/review-d2-r3.md`: every deletion's references gone (the Task 9 and 10 greps,
  re-run), nothing loosened (no check, variable or guard removed but the dead ones the plan names), the guard's
  departed list and its red proof, the workflow YAML read line by line against smsggdj's twins, the docs true of the
  tree, and `scan "${RP_ALLOW[@]}" --range /workspaces/cuttlefish da95c4ad9..HEAD` clean. The review names no song and
  quotes no full-run line, and `scan --text .superpowers/part6/review-d2-r3.md` prints `clean:` before it is relayed. A
  finding is a follow-up commit (implementer) before the gate.

### Task 14: the gate (controller)

- [ ] Write `.superpowers/part6/gate-d2.sh` (below, `<P>` written in as the full hash) and run it; every line of
  `gate-d2-local.txt` starts with `0`. A non-zero line is fixed in a task of its own before PR1.

```bash
#!/usr/bin/env bash
# Gate D6-2's local verify set: each command's exit code into gate-d2-local.txt, logs beside it.
cd /workspaces/cuttlefish
S=.superpowers/part6
out=$S/gate-d2-local.txt
logs=$S/gate-d2-logs
sdk=$S/sdk-gated2
mkdir -p "$logs"
echo "Gate D6-2 local, $(date -u +%FT%TZ), RetroPlug $(git rev-parse --short HEAD)" > "$out"
run() {
	local name=$1; shift
	"$@" > "$logs/$name.log" 2>&1
	echo "$? $name: $*" >> "$out"
}
gates=(RP_PARITY_REQUIRE_TARGET=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1 RP_KIT_GOLDEN_REQUIRE_TARGET=1)
scan=(node $S/d2-data-scan.mjs --names $S/d2-risa-names.txt --fixtures /workspaces/resources/roms/risa/fixtures
	--bytes-from /workspaces/resources/roms/risa --bytes-from /workspaces/risa-v2.2.1-source)
run build ./build.sh
run typecheck pnpm typecheck
run boundaries pnpm check:boundaries
run docs pnpm check:docs
run test pnpm test
run source-literals pnpm test source-literals
run native pnpm test:native
run native-packs pnpm test:native:packs
run plugin pnpm test:plugin
run ui pnpm test:ui
run ui-packs pnpm test:ui:packs
run cli-ts env "${gates[@]}" pnpm test:cli-ts
run cli-ts-packs env "${gates[@]}" pnpm test:cli-ts:packs
run node pnpm test:node
run sdl-smoke pnpm sdl:smoke
run reaper-suite-syntax bash -n tools/run-reaper-suite.sh
# The package, its Reaper leg and the routing are gone, and nothing outside docs/ names them, spec/ included.
run no-risa-package test ! -e packages/risa
# A link into the public repo is cut out of its line first, so a stale path beside it on the same line still fails.
refs="packages/risa|@retroplug/risa|retroplug-risa-pack|_rp_cart_packages|gen-risa-symbols|RISA_CLI_SKIPS|RISA_PARITY_SKIPS|author-risa-rplg|reaper-risa-author|risaSyncSong|reaper:risa-sync|cartTests|cartPacksFor|cartPackDir|_cartPackages|isNotCart"
run no-risa-refs bash -c '! git grep -n -E "$0" -- ":!docs" ":!packages/retroplug/test/source-literals/cart-scan.mjs" |
	sed "s#https://github.com/tommitytom/RetroPlug-risa[^) ]*##g" | grep -E "$0"' "$refs"
run no-carts node -e 'if (Object.keys(require("./packages/retroplug/scripts/cart-tests.json").carts).length) process.exit(1)'
run pin node -e 'const p = require("./.github/downstream/risa.json");
if (p.repo !== "tommitytom/RetroPlug-risa" || !/^[0-9a-f]{40}$/.test(p.commit)) process.exit(1)'
# The data rule: RetroPlug's tracked tree and its Mesen submodule (their binaries the reviewed lists of Appendix C),
# every blob and message RetroPlug's branch added in 6d-2, then the cart at its pin (tree, history, messages), its
# release and notes, and the index entry with every blob and message the index added since smsggdj's entry.
run data-retroplug "${scan[@]}" --allow-binaries $S/d2-binary-allow-retroplug.txt --tracked .
run data-mesen "${scan[@]}" --allow-binaries $S/d2-binary-allow-mesen.txt --tracked packages/mesen
run data-range-nonempty test "$(git rev-list --count da95c4ad9..HEAD)" -ge 2
run data-range "${scan[@]}" --allow-binaries $S/d2-binary-allow-retroplug.txt --range . da95c4ad9..HEAD
# The index's range is read after a fetch (nothing else fetches it since Task 6), and must hold the entry's commit and
# its merge.
run index-fetch git -C /workspaces/retroplug-packs fetch -q
run data-index-nonempty test "$(git -C /workspaces/retroplug-packs rev-list --count ede801c..origin/main)" -ge 2
run data-index "${scan[@]}" --range /workspaces/retroplug-packs ede801c..origin/main
rs=$S/gated2-risa
rm -rf "$rs"
run risa-clone bash -c 'git clone -q https://github.com/tommitytom/RetroPlug-risa.git "$0" &&
	git -C "$0" checkout -q "$(node -p "require(\"./.github/downstream/risa.json\").commit")"' "$rs"
run data-cart "${scan[@]}" --repo "$rs"
rel=$S/gated2-release
rm -rf "$rel"
mkdir -p "$rel"
run release-fetch bash -c 'curl -fsSL -o "$0/risa-0.1.0.rppack" \
	https://github.com/tommitytom/RetroPlug-risa/releases/download/v0.1.0/risa-0.1.0.rppack &&
	gh release view v0.1.0 -R tommitytom/RetroPlug-risa --json body -q .body > "$0/notes.md" &&
	git -C /workspaces/retroplug-packs fetch -q &&
	git -C /workspaces/retroplug-packs show origin/main:packs/risa.json > "$0/risa.json"' "$rel"
run data-release "${scan[@]}" --rppack "$rel/risa-0.1.0.rppack" --text "$rel/notes.md" --text "$rel/risa.json"
# The cart at its pin, four ways: this tree's SDK and Mesen (what risa-downstream does), public and full; this tree's
# SDK and the Mesen release its mesen.json pins; the SDK its sdk.json pins, public and full.
run sdk cmake --build build --target retroplug-sdk -j"$(nproc)"
rm -rf "$sdk"
run risa-sdk env RETROPLUG_SDK_ARCHIVE="$PWD/build/sdk/retroplug-sdk-linux-x64.tar.gz" "$rs/tools/fetch-sdk.sh" "$sdk"
run mesen-downstream env CC=gcc-13 CXX=g++-13 RP_PARITY_REQUIRE_TARGET=1 \
	packages/mesen/tools/ci.sh "$sdk" $S/gated2-mesen-build
mesen="$PWD/$S/gated2-mesen-build/packs/mesen/$(node -p 'require("./packages/mesen/pack.json").version')"
run risa-this-tree env RETROPLUG_MESEN_PACK="$mesen" "${gates[@]}" "$rs/tools/ci.sh" "$sdk" $S/gated2-r-build
run risa-this-tree-full env RETROPLUG_MESEN_PACK="$mesen" RISA_RESOURCES=/workspaces/resources "${gates[@]}" \
	"$rs/tools/ci.sh" "$sdk" $S/gated2-r-full-build
run risa-pinned-mesen env "${gates[@]}" "$rs/tools/ci.sh" "$sdk" $S/gated2-r-pinned-mesen-build
rm -rf $S/sdk-gated2-pinned
run risa-pinned-sdk bash -c 'cd "$0" && tools/fetch-sdk.sh "$1"' "$rs" "$PWD/$S/sdk-gated2-pinned"
run risa-pinned env "${gates[@]}" "$rs/tools/ci.sh" $S/sdk-gated2-pinned $S/gated2-r-pinned-build
run risa-pinned-full env RISA_RESOURCES=/workspaces/resources "${gates[@]}" \
	"$rs/tools/ci.sh" $S/sdk-gated2-pinned $S/gated2-r-pinned-full-build
run approach-c tools/fixtures/approach-c-pack/tools/ci.sh "$sdk" $S/gated2-approach-c-build
# Every test file that left RetroPlug runs, with RetroPlug's case counts, in each of the cart's ways.
run coverage-public node $S/d2-coverage.mjs <P> public $S/d2-baseline-public.log \
	"$logs/risa-this-tree.log" "$logs/risa-pinned-mesen.log" "$logs/risa-pinned.log"
run coverage-full node $S/d2-coverage.mjs <P> full $S/d2-baseline-full.log \
	"$logs/risa-this-tree-full.log" "$logs/risa-pinned-full.log"
echo done >> "$out"
```

  (`ci.sh`'s CLI runs print into the logs `run` captures, so the coverage check reads them. The `no-risa-refs` grep
  lets a line through only when it is a link into the public repo; the cart-scan file keeps its rules by name.)

### Task 15: the whole-milestone coverage review (controller dispatches; an independent Opus reviewer)

This is a test-migration milestone: before PR1, an Opus reviewer who implemented nothing here maps every assertion
6d-2 moves or deletes to a case that still runs, and writes `.superpowers/part6/d2-coverage-review.txt` (no song name
in it), one line per item: the item, its new home (repo, file, case title), where it runs (the cart's CI on four
platforms, `risa-downstream`, the cart's full run by hand, or a recorded user-approved deletion), the evidence (a log
and its line number: a full-run log is cited by line, never quoted, since it can print a name read from a real save),
and a verdict, `held`, `weaker` or `lost`. `scan --text .superpowers/part6/d2-coverage-review.txt` prints `clean:`
before the review is relayed.

- [ ] **Every case of `packages/risa/test` at `<P>`** (42 files in `test/cli`, 4 in `test/parity`; every `test(`
  title, and each `runGroup` group's cases): the same file and title at the cart's pin (`git -C <clone> grep -F`), and
  the runs it passed in: the four legs of the `v0.1.0` tag run (public); before PR1, what `risa-downstream` runs is
  proved by the two runs of the same script on this tree's SDK and Mesen, the gate's `risa-this-tree` and Task 7's
  by-hand run of the job's step (public); the gate's `risa-this-tree-full` and `risa-pinned-full` (full). The job's
  own log joins the review in Task 16, after PR1's run. `d2-coverage.mjs`'s summaries are the count-level proof; the
  review checks the titles too (a renamed case is a finding).
- [ ] **The CLI modes**: section 9d ran in both CLI modes (Mesen beside the default CLI, and installed for
  `retroplug-cli-packs`); the cart runs the SDK's CLI with `--pack` alone. The beside-the-CLI and installed paths are
  pack-loading paths no cart owns, held by the CLI tier's legs that run in both modes (its console sections, which
  load Mesen beside the CLI and installed; Mesen's own tests run in `mesen-downstream` with `--pack`), and the
  installed path for risa itself by the live workflow's roles step; recorded as such, not as a loss.
- [ ] **The local full run** (a recorded change, not `held`): at `<P>` every local `pnpm test:cli-ts` on a machine whose
  `../resources` holds `roms/risa` ran risa's ROM-gated cases (`tools/run-cli-ts-tests.sh:1150-1152`). After 6d-2 they
  run only in the cart's full run, which AGENTS.md's new rule (Task 7) requires before the pin moves and the cart's
  AGENTS.md before a release; the line names that rule as the replacement.
- [ ] **RetroPlug's section 9d at `<P>`** (`tools/run-cli-ts-tests.sh:1139-1184`): each `check` and `contains` line.
  The two folder runs and their `PASS: 42/42` and `PASS: 4/4` map to `ci.sh`'s two `clirun test` lines and
  `d2-coverage.mjs`'s two-PASS-line rule; the seven `js/*.js` greps map one to one onto `ci.sh`'s `holds`/`lacks`
  lines (in every leg and in `risa-downstream`); the counted skips map onto `CLI_SKIPS`/`PARITY_SKIPS` (Task 2's
  equality check).
- [ ] **The Reaper `risa-sync` leg** (`tools/author-risa-rplg.js`, `test-native/author-risa-rplg.ts`,
  `test-native/risaSyncSong.ts`, `tools/reaper-risa-author.lua`, the suite entries, the npm scripts): each assertion
  (the author skips without the 2.3.0 ROM, adopts it with the metronome battery and exports; the render runs through
  the VST3 on the DAW transport alone; `--drift` pairs every beat's onset to the click) is a **recorded user-approved
  deletion** (design section 8, 2026-12-12). Its headless twins, all in the cart's full run: `test/cli/dsp-risa-sync-
  grid.test.ts` ("host sync puts one risa hit on every DAW beat, at the DAW's tempo", on the same metronome song from
  `test/cli/risaSyncSong.ts`), `test/cli/dsp-risa-sync-locate.test.ts` ("a stop, a rewind and a mid-song jump each land
  risa on the row the arm named", "the beat grid still holds on a run that follows a stop and rewind"),
  `test/cli/dsp-risa-sync.test.ts` ("the risa-sync role in the DSP kernel is the sole clock that makes risa 2.3.0 play",
  "stopping the transport stops risa, and restarting it plays again") and `test/parity/risa.test.ts` (the sync
  lanes, block-size independent). The DAW-transport-to-VST3 path a transport-driven cart rides stays held in RetroPlug
  by `reaper:sms-sync` and `reaper:gg-sync`. Name what no twin holds (a real DAW's transport driving risa's FIFO
  stream): that is the approved loss.
- [ ] **RetroPlug assertions removed or re-based**: `shared-modules.test.ts:141` (vacuous once no risa source exists in
  this tree: deleted); the three `isNotCart` filters (no-ops on an empty list: no assertion changes); `no-cart-literals`
  re-based on `DEPARTED_CARTS` (Task 9's red proof names all four literals); `check-contract-types`' risa halves (the
  cart's `ci.sh` typecheck, in `risa-downstream` against each run's SDK); the PACK_IMPORTS externals in a real built
  half (`n8/bridge`, `kitJobs`, `chain`: the cart's `holds` lines in `risa-downstream`, and approach C in
  `mesen-downstream`).
- [ ] **A `weaker` or `lost` line** (other than the approved Reaper loss) stops PR1: it is fixed (a cart or RetroPlug
  commit) or put to the user, and the review is re-run on the fix. The review's result goes into
  `d2-controller-notes.md`.

### Task 16: the CI coverage check, the push and the live proof (controller)

- [ ] **The cart's own CI**: for each of the `v0.1.0` tag run's four `pack` legs, `gh run view --job <id> -R
  tommitytom/RetroPlug-risa --log > .superpowers/part6/d2-ci-<platform>.log`, then from `/workspaces/cuttlefish`
  `node .superpowers/part6/d2-coverage.mjs <P> public .superpowers/part6/d2-baseline-public.log <the four logs>`: each
  `46 files, ... as RetroPlug's public run`. A file that did not run, or ran with other counts, stops the milestone.
  This closes 6d-1's interim gap: risa's public cases run on four platforms again.
- [ ] **PR1** (only after PI is published and Task 15 is clean): first `scan "${RP_ALLOW[@]}" --range
  /workspaces/cuttlefish origin/feature/modularize..HEAD` prints `clean:` (every blob and message the push publishes;
  the gate's `data-range` holds the same from `da95c4ad9`); `git push origin feature/modularize`; `gh workflow run
  build.yml -R tommitytom/RetroPlug --ref feature/modularize`; every job green, `risa-downstream` among them; its log
  (`gh run view --job <id> --log`) through `d2-coverage.mjs <P> public` as above, then added to the coverage review's
  lines for `risa-downstream` (Task 15), re-checked before the gate is called met. The push also runs
  `pack-index-live.yml` (its own file changed): green on all four platforms, each leg's log holding
  `risa matches risa-header.nes as its cart`, `risa 0.1.0 installed` and the risa roles test's `PASS`, and smsggdj's
  lines as before. That push-triggered run starts before PR1's `build.yml` run finishes, so it takes an older green
  run's SDK: once PR1's `build.yml` run is green, dispatch `gh workflow run pack-index-live.yml -R tommitytom/RetroPlug
  --ref feature/modularize` again and check each leg's `SDK from build.yml run <id>` line names PR1's run. Both runs
  green. Record every run id in `gate-d2-ci.txt`.
- [ ] **At the end**: the memory direction file and `MEMORY.md` say 6d-2 is done and part 6 is built;
  `.superpowers/part6/d2-controller-notes.md` holds anything found on the way.

## Gate D6-2

Every line of `gate-d2-local.txt` exits 0 (the data scans of RetroPlug's tree, its Mesen submodule and every blob and
message its branch added since `da95c4ad9`, the cart's tree and history, its release and notes, and the index's entry,
blobs and messages among them); the cart repo's CI green on `main` and on `v0.1.0` on all four legs, with
the release holding `risa-0.1.0.rppack`; the index entry merged and published; RetroPlug's `build.yml` green on PR1's
tip, `risa-downstream` included; `pack-index-live` green on all four platforms, its risa steps included; the coverage
check green on the gate's five logs, the tag's four legs and `risa-downstream`; the coverage review with no `weaker`
or `lost` line but the approved Reaper loss.

## Decisions for the controller to check

- **The cart repo's history starts at the copy** (no history filter): RetroPlug's history of the package holds the real
  saves 6d-1 removed, so carrying it would publish them a second time.
- **BlipToaster's ROMs are an approved exception** (the user, 2026-12-14), not an unrelated binary: Appendix C lists
  them under `approved`, the scan prints their shared bytes as notes, and a new ROM of BlipToaster's in either tree
  joins that list only with the same review. Any other binary that shares a byte with risa's data is a hit.
- **The names file is the only list of the names**, local and untracked. A scan hit is fixed by removing the name or
  the bytes, never by adding to the scan's exceptions; a false positive (a word that is not a song name) is the
  controller's call, recorded in the notes, and the word is still reworded if it can be.
- **Tasks 13a and 13b edit old plans** (history docs) to satisfy the data rule at RetroPlug's tip. If the user prefers
  those docs deleted or left, that is a change to these tasks, not to the rule.
- **The index entry's description and the repo's description** are this plan's words; the user may reword either.
- **`risa-downstream` runs only the public set**: a change that moves risa's ROM-gated goldens is caught by the cart's
  full run by hand, which AGENTS.md now requires before the pin moves.
- **The live workflow's risa home** is a second fresh home, so the smsggdj proof and the risa proof each prove a
  whole set install.

## 6d-2 additions (for `.superpowers/part6/implementer-rules.md`)

```markdown
## 6d-2 additions

- The cart's work happens in /workspaces/RetroPlug-risa (branch main), RetroPlug's in /workspaces/cuttlefish, the
  index's in /workspaces/retroplug-packs. In the cart and the index an implementer pushes nothing, tags nothing and
  creates no release or PR; the controller does each. The cart's AGENTS.md binds there once Task 3 writes it.
- THE DATA RULE (the user's, hard): nothing of risa itself in the cart repo, its history, its release, the index or
  RetroPlug's tracked tree: no ROM, save, kit, font, theme or source file of risa's, no byte copied from one, and no
  song name a risa save holds. The names are listed ONLY in .superpowers/part6/d2-risa-names.txt: never write one
  into a tracked file, a commit message, a report or a review. A fixture's own file name in a path is allowed.
  Before any commit in any repo, write the message to .superpowers/part6/d2-msg.txt (`git commit -F` it), stage
  the files by name, and run the plan's scan on the message and the staged files (`scan --tracked` in the cart,
  `scan --text` per staged file in RetroPlug and the index); a hit stops the task. A review or report that cites a
  full-run log cites its line number and never quotes it.
- No binary is committed in the cart (its .gitignore refuses risa's file types and every binary type; the scan fails
  on one); every image and save a test needs is built in code. No em dash in the cart either (its tools/ci.sh fails
  on one).
- A test in the cart's test/cli or test/parity imports only `retroplug-cli`, `pack:risa/*` and its flat siblings; the
  cart's CI by hand (public and full) is the verify for any change there. A golden is never re-recorded: a mismatch is
  a finding to report. A skip count in tools/ci.sh is never raised to make a run pass.
- RetroPlug's .github/workflows/build.yml is edited in Tasks 7, 9 (one comment) and 10 (step names and comments) only,
  pack-index-live.yml in Task 11 only, and .github/downstream/risa.json is written in Task 7 only, at the commit the
  plan names.
- Never run tools/reaper-timing-analyze.py or any Python.
- Every edit to a tracked file, in any repo, is made with the Edit or Write tool (the byte copies the plan names,
  `git archive` and `cp`, and the lockfile `pnpm install` rewrites in Task 9, are the exceptions); no heredoc, no sed -i, no node script writing a tracked file. Never
  `pkill`/`killall` by pattern. Never `rm -rf build`.
```

## Self-review against the brief

- **The repo**: fresh history, a byte copy minus `node_modules` (Task 1, `git archive`); `sdk.json`, `mesen.json`,
  `tools/fetch-mesen.sh`, `tools/ci.sh` (typecheck, the pack's own tests, CLI tests and parity with RetroPlug 9d's
  counts, `RETROPLUG_DETERMINISTIC=1` for parity), `ci.yml` on linux x64, linux arm64, macOS and Windows (the MSVC
  environment), `.gitattributes` `*.sh text eol=lf`, keepAlive checked (already present), README, AGENTS.md,
  CLAUDE.md (Tasks 1 to 4); goldens exact on `linux-x64-gnu13`, self-agreeing elsewhere (the three `REQUIRE_TARGET`
  variables on the linux-x64 leg).
- **Release and index**: `v0.1.0`, one archive under four platforms (no native half: `halves: {}`, TS halves only);
  `requires` `platforms: ["nes"], packs: []` (pack.json's, which `retroplug.requires` does not change: those are
  RetroPlug packages, not packs); the header-bytes `romRules`; the agent merges on a green check (Tasks 5, 6).
- **Downstream**: `.github/downstream/risa.json`, `risa-downstream` (`needs: [linux, mesen-downstream]`,
  `mesen-downstream-pack` as `RETROPLUG_MESEN_PACK`), AGENTS.md's "(smsggdj's today)" generalised (Task 7).
- **Live workflow**: the for-rom check on a header written at run time, a second fresh home, `pack install risa
  --yes`, the roles test (Task 11).
- **Deleting from RetroPlug**: `packages/risa`, the routing (`cartTests.mjs`, the runners, `_rp_cart_packages`,
  `_cartPackages.ts`; `cart-tests.json` kept, empty), section 9d, the Reaper leg (author, bundle, metronome copy, Lua,
  both suites, npm scripts), `DEPARTED_CARTS` `risa: ["risa", "risa-assets", "risa-sync"]` as `d9b1f91c6` added
  smsggdj's, the lockfile and workspace, `pack.json`'s `source` in the cart (Tasks 1, 8, 9, 10).
- **Docs**: spec/00, 02, 04, 06, 07 (Part 6's entry deleted, the platform gap closed), 08, 11, 13, 14, README, the
  design doc's Built paragraph, the loading design's road (Task 12).
- **Gate**: the local script and the CI gates of design section 9 (cart CI, release, downstream, index, live for-rom)
  (Tasks 14, 16).
- **Coverage**: every case of `packages/risa/test`, 9d's checks and the Reaper leg's assertions mapped, the Reaper
  deletion recorded as user-approved with its twins named (Task 15), and the count-level check on every run.
- **The data rule**: the scan on the cart's tree, history and messages before the first push (Task 5) and in the gate,
  on every file of the built and the released `.rppack`, the release notes, the index entry, its commit message and its
  PR body (Task 6), every commit message an implementer writes, RetroPlug's tracked tree and Mesen's, and every blob
  and message RetroPlug's branch adds from `da95c4ad9` (before PR1 and in the gate); exact-file SHA-256 against the
  local fixtures and risa trees, runs of risa's data of 95 bytes or more at any offset, raw or decoded from base64
  (on a line or wrapped), hex (bare, separated, quoted, xxd), `0x` and signed decimal lists, with each file's total
  reported, names glued into identifiers or spelled in escapes and character codes, and any binary no reviewed list
  allows, BlipToaster's ROMs listed as the user's approved exception; the README's not-included sentence,
  permission sentence and unreleased note; `CREDIT_LINE` and `RISA_RELEASES_URL` answered (no name, no link). This
  plan spells no song name.
- **Where the brief was incomplete**: RetroPlug's docs carry names and an embedded battery (Tasks 13a, 13b); 6d-1
  deferred an AGENTS.md rule here (Task 7); the kit golden's target variable (Tasks 4, 7); the loading design's stale
  road (Task 12). The brief's `retroplug.requires` question has its answer above (no `packs`); risa has no native half.
- **The plan reviews** (`.superpowers/part6/plan-review-6d2.md`, `plan-review-6d2-r2.md`): round one's I1 to I7 and
  every Minor applied, M13 by a recorded decision (Task 8 leaves the Python file's comment); round two's C1, C2 (the
  user's decision on BlipToaster's ROMs), I1 to I3 and M1 to M11 applied, M10 by decoding escapes and character codes.

## Appendix A: `.superpowers/part6/d2-data-scan.mjs` (written and rehearsed while planning, revised after both reviews)

```js
#!/usr/bin/env node
// 6d-2's check of the risa data rule: nothing of risa itself in what part 6d-2 publishes. It fails (exit 1, one line
// per hit) on
//   - a song name risa's real saves hold, read from the untracked names file (this script spells none), matched
//     case-blind in a text file's content and in any path, commit message or tag message, and in the text a run of
//     `\x`/`\u` escapes or a list of 4 or more printable character codes spells. A name of 3 characters matches as a
//     whole token (no letter or digit on either side); a longer one also at an identifier's word boundary (it starts
//     after a non-letter, or after a lower-case letter or digit when its first letter is upper-case, and ends before a
//     non-letter, or before an upper-case letter when its last letter is lower-case), so a name glued into an
//     identifier is found. A name's own separator, such as a hyphen, also matches `_`, a space or nothing. The one
//     exception is a fixture's own file name inside a path: the stem of a file of the local fixtures folder, blanked
//     only where it sits in a path-like token (one holding a `/`, or ending in a file extension);
//   - a binary file (a binary extension, or a NUL in its first 8000 bytes in a file whose extension is not a text
//     one) that no `--allow-binaries` list names: the cart repo and its pack hold none;
//   - a file whose bytes equal a file of the local fixtures folder (any size above zero) or of another local risa tree
//     (64 bytes or more), by SHA-256;
//   - bytes shared with a fixture (but its tools/ folder) or with a risa data file of another local risa tree (its
//     ROMs, saves, kits, fonts, themes, songs), in a file's bytes or in the bytes a run in its text decodes to: base64
//     (on one line or wrapped over several, standard or URL-safe, at any alignment), hex (bare, spaced, comma- or
//     colon-separated, `0x`-prefixed or quoted, or an xxd dump) and decimal lists (signed or not). The sources are
//     indexed by 64-byte windows at a 32-byte stride, the windows of 8 or more distinct byte values, so the guarantee
//     is: a copied run of 95 bytes or more whose bytes are not near-constant is found. Each match is extended both
//     ways, and the file's total shared bytes are reported. A source tree's text files (risa's source) are held by the
//     whole-file hash only: the pack's code is ported from them with permission.
// An allowed binary is held to all of it but the binary rule: one a list names plainly must share no byte (any share
// is a hit); one a list names `approved` is an exception the user approved, its shared bytes printed as a NOTE.
//
//   node d2-data-scan.mjs --names <file> --fixtures <dir> [--bytes-from <dir>]... [--allow-binaries <list file>]...
//        (--repo <dir> | --tracked <dir> | --range <dir> <base>..<tip> | --dir <dir> | --rppack <file> |
//         --text <file>)...
//
// --repo: the files the index lists (their staged blobs), every blob reachable from any ref and every commit and tag
// message (a repo with a fresh history, the cart's); --tracked: the staged blobs alone (RetroPlug, whose history keeps
// what 6d-1 removed, by the user's decision); --range: every blob and every commit message `<base>..<tip>` adds;
// --dir: every file under a folder; --rppack: an archive's entries, unpacked with `cmake -E tar xf`; --text: one file.
// An --allow-binaries list holds one path per line (relative to the scanned tree), or `approved <path>`; `#` starts a
// comment. Exit 0 prints one `clean:` line; exit 2 is a usage error.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";

const usage = () => {
  console.error("usage: node d2-data-scan.mjs --names <file> --fixtures <dir> [--bytes-from <dir>]... " +
    "[--allow-binaries <list>]... (--repo <dir> | --tracked <dir> | --range <dir> <base>..<tip> | --dir <dir> | " +
    "--rppack <file> | --text <file>)...");
  process.exit(2);
};
const argv = process.argv.slice(2);
const opts = { names: null, fixtures: null, bytesFrom: [], allow: new Set(), approved: new Set(), targets: [] };
for (let i = 0; i < argv.length; ) {
  const flag = argv[i++];
  const value = argv[i++];
  if (value === undefined) usage();
  if (flag === "--names") opts.names = value;
  else if (flag === "--fixtures") opts.fixtures = value;
  else if (flag === "--bytes-from") opts.bytesFrom.push(value);
  else if (flag === "--allow-binaries") {
    for (const raw of readFileSync(value, "utf8").split(/\r?\n/)) {
      const l = raw.replace(/#.*$/, "").trim();
      if (!l) continue;
      if (l.startsWith("approved ")) opts.approved.add(l.slice(9).trim());
      else opts.allow.add(l);
    }
  } else if (flag === "--range") {
    const range = argv[i++];
    if (range === undefined || !range.includes("..")) usage();
    opts.targets.push([flag, value, range]);
  } else if (["--repo", "--tracked", "--dir", "--rppack", "--text"].includes(flag)) opts.targets.push([flag, value]);
  else usage();
}
if (!opts.names || !opts.fixtures || opts.targets.length === 0) usage();

/** Every regular file under `dir` (no symlinks, no folders), recursively. */
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? walk(p) : e.isFile() ? [p] : [];
  });
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\\-]/g, "\\$&");
const BINARY_EXT = new RegExp("\\.(bin|nes|srm|sav|wav|png|gz|zip|rppack|chr|rkit|rit|rik|risong|rplg|jpe?g|gif|ogg|" +
  "mp3|flac|7z|tar|sfc|smc|gbc?|gba|sms|gg|ttf|otf|woff2?|ico|pdf|exe|dll|so|dylib|o|a|wasm|rpfix)$", "i");
// A source file may hold a NUL as a separator (RetroPlug's recentList.ts does): a text extension stays text.
const TEXT_EXT = /\.(m?[jt]sx?|c[jt]s|json|md|txt|sh|ps1|lua|cmake|c|cc|cpp|h|hpp|ya?ml|toml|ini|css|html?)$/i;
const isBinary = (path, bytes) =>
  BINARY_EXT.test(path) || (!TEXT_EXT.test(path) && bytes.subarray(0, 8000).includes(0));
// The files of a source tree whose bytes are risa's data (its ROMs, saves, kits, fonts, themes, songs, audio), indexed
// by window. Not a tree's other binaries: a risa source tree also carries third-party ones (an emulator core for its
// web player) whose tables other emulators share.
const RISA_DATA_EXT = /\.(nes|srm|sav|bin|rik|rkit|rit|chr|risong|dmc|wav)$/i;

// The names: the first field of each line that is not blank or a comment. Longest first, so an alternation prefers
// the longer of two names sharing a prefix; a separator inside a name matches `-`, `_`, a space or nothing.
const names = readFileSync(opts.names, "utf8").split(/\r?\n/).map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#")).map((l) => l.split(/\s+/)[0]).sort((a, b) => b.length - a.length);
if (names.length === 0) { console.error("d2-data-scan: the names file names nothing"); process.exit(2); }
const namePattern = (n) => n.split(/([^A-Za-z0-9])/).map((p, i) => (i % 2 ? "[-_ ]?" : escape(p))).join("");
const isLong = (n) => n.replace(/[^A-Za-z0-9]/g, "").length >= 4;
const shortNames = names.filter((n) => !isLong(n));
const longNames = names.filter(isLong);
const SHORT = shortNames.length
  ? new RegExp(`(?<![A-Za-z0-9])(?:${shortNames.map(namePattern).join("|")})(?![A-Za-z0-9])`, "gi") : null;
const LONG = longNames.length ? new RegExp(`(?:${longNames.map(namePattern).join("|")})`, "gi") : null;
const letter = (c) => /[A-Za-z]/.test(c ?? "");
const upper = (c) => /[A-Z]/.test(c ?? "");
const lower = (c) => /[a-z]/.test(c ?? "");
/** The names `text` holds, as { at, name }: a short name as a whole token, a long one at a word boundary. */
function findNames(text) {
  const out = [];
  if (SHORT) for (const m of text.matchAll(SHORT)) out.push({ at: m.index, name: m[0] });
  if (LONG) {
    for (const m of text.matchAll(LONG)) {
      const at = m.index;
      const end = at + m[0].length;
      const before = text[at - 1];
      const after = text[end];
      const starts = !letter(before) || ((lower(before) || /[0-9]/.test(before)) && upper(text[at]));
      const ends = !letter(after) || (lower(text[end - 1]) && upper(after));
      if (starts && ends) out.push({ at, name: m[0] });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

// The byte sources: whole-file hashes, and 64-byte windows (rolling hash -> where) of the fixtures and of the risa
// data files of the other trees.
const W = 64;
const STRIDE = 32;
const B1 = 0x01000193;
const B2 = 0x5bd1e995;
let P1 = 1;
let P2 = 1;
for (let i = 0; i < W - 1; i++) { P1 = Math.imul(P1, B1); P2 = Math.imul(P2, B2); }
const key = (h1, h2) => (h1 >>> 0) * 2097152 + ((h2 >>> 11) & 0x1fffff);
const hashes = new Map();
const sources = [];
const windows = new Map();
const marks = new Uint32Array(256);
let generation = 0;
/** The rolling hash of `bytes[o, o + W)`. */
function hashAt(bytes, o) {
  let h1 = 0;
  let h2 = 0;
  for (let i = o; i < o + W; i++) {
    h1 = (Math.imul(h1, B1) + bytes[i] + 1) | 0;
    h2 = (Math.imul(h2, B2) + bytes[i] + 1) | 0;
  }
  return [h1, h2];
}
function index(file, bytes) {
  const at = sources.push({ file, bytes }) - 1;
  for (let o = 0; o + W <= bytes.length; o += STRIDE) {
    generation++;
    let distinct = 0;
    for (let i = o; i < o + W; i++) if (marks[bytes[i]] !== generation) { marks[bytes[i]] = generation; distinct++; }
    if (distinct < 8) continue;
    const k = key(...hashAt(bytes, o));
    if (!windows.has(k)) windows.set(k, at * 2 ** 27 + o);
  }
}
const fixtureFiles = walk(opts.fixtures);
if (fixtureFiles.length === 0) { console.error(`d2-data-scan: ${opts.fixtures} holds no file`); process.exit(2); }
const stems = new Set();
for (const f of fixtureFiles) {
  const bytes = readFileSync(f);
  if (bytes.length > 0) hashes.set(sha(bytes), f);
  // tools/ is RetroPlug's own generator, kept beside its outputs: its whole-file hash holds it; its windows are not
  // risa's bytes.
  if (!relative(opts.fixtures, f).split(/[\\/]/).includes("tools")) index(f, bytes);
  const base = basename(f).toLowerCase();
  for (const stem of [base, base.replace(/\.[^.]*$/, "")]) if (findNames(stem).length) stems.add(stem);
}
for (const dir of opts.bytesFrom) {
  for (const f of walk(dir)) {
    const bytes = readFileSync(f);
    if (bytes.length >= 64 && !hashes.has(sha(bytes))) hashes.set(sha(bytes), f);
    if (RISA_DATA_EXT.test(f)) index(f, bytes);
  }
}
const STEM = stems.size
  ? new RegExp(`(?<![A-Za-z0-9_])(?:${[...stems].sort((a, b) => b.length - a.length).map(escape).join("|")})` +
    "(?![A-Za-z0-9_])", "gi")
  : null;

/** The bytes `bytes` shares with the sources: each verified window match extended both ways, the runs merged.
 *  { total, first } with `first` naming the first run's source, or { total: 0 }. */
function shared(bytes) {
  let total = 0;
  let first = null;
  let covered = 0;
  if (bytes.length < W) return { total };
  let o = 0;
  let [h1, h2] = hashAt(bytes, 0);
  for (;;) {
    const ref = windows.get(key(h1, h2));
    if (ref !== undefined) {
      const src = sources[Math.floor(ref / 2 ** 27)].bytes;
      const so = ref % 2 ** 27;
      let same = true;
      for (let i = 0; i < W && same; i++) same = bytes[o + i] === src[so + i];
      if (same) {
        let s = o;
        let ss = so;
        while (s > 0 && ss > 0 && bytes[s - 1] === src[ss - 1]) { s--; ss--; }
        let e = o + W;
        let se = so + W;
        while (e < bytes.length && se < src.length && bytes[e] === src[se]) { e++; se++; }
        const from = Math.max(s, covered);
        if (e > from) total += e - from;
        covered = Math.max(covered, e);
        first ??= `${sources[Math.floor(ref / 2 ** 27)].file} at ${ss}`;
        const next = Math.max(o + 1, e - W + 1);
        if (next + W > bytes.length) break;
        o = next;
        [h1, h2] = hashAt(bytes, o);
        continue;
      }
    }
    if (o + W >= bytes.length) break;
    const out = bytes[o] + 1;
    const into = bytes[o + W] + 1;
    h1 = (Math.imul((h1 - Math.imul(out, P1)) | 0, B1) + into) | 0;
    h2 = (Math.imul((h2 - Math.imul(out, P2)) | 0, B2) + into) | 0;
    o++;
  }
  return { total, first };
}

/** The byte runs a text spells (64 bytes or more): base64 on a line or wrapped, hex in its forms, decimal lists. */
function decodedRuns(text) {
  const runs = [];
  const lineOf = (at) => text.slice(0, at).split("\n").length;
  const add = (what, at, buf) => { if (buf.length >= W) runs.push([`${what} at line ${lineOf(at)}`, buf]); };
  const b64 = (s) => Buffer.from(s.replace(/\\\//g, "/").replace(/-/g, "+").replace(/_/g, "/"), "base64");
  const b64All = (what, at, s) => { for (let k = 0; k < 4; k++) add(what, at, b64(s.slice(k))); };
  for (const m of text.matchAll(/(?:[A-Za-z0-9+/_-]|\\\/){86,}={0,2}/g)) b64All("base64", m.index, m[0]);
  // Base64 wrapped over lines (a tool's 76 columns, a string per line): lines holding a run and nothing but quotes,
  // indentation, a comma, a `+` or a backslash, joined.
  const lineRe = /^\s*["'`]?((?:[A-Za-z0-9+/_-]|\\\/){16,}={0,2})["'`]?\s*[,+;\\]?\s*$/;
  let joined = "";
  let joinedAt = 0;
  let at = 0;
  const flush = () => { if (joined.length >= 86) b64All("wrapped base64", joinedAt, joined); joined = ""; };
  for (const l of text.split("\n")) {
    const m = l.match(lineRe);
    if (m) { if (!joined) joinedAt = at; joined += m[1]; } else flush();
    at += l.length + 1;
  }
  flush();
  const hexAll = (what, at, digits) => {
    add(what, at, Buffer.from(digits.slice(0, digits.length & ~1), "hex"));
    add(what, at, Buffer.from(digits.slice(1, 1 + ((digits.length - 1) & ~1)), "hex"));
  };
  for (const m of text.matchAll(/[0-9a-fA-F]{128,}/g)) hexAll("hex", m.index, m[0]);
  for (const m of text.matchAll(/(?<![0-9a-fA-F])(?:(?:0x)?[0-9a-fA-F]{2}(?![0-9a-fA-F])[\s,;:"']*){64,}/g)) {
    add("separated hex", m.index, Buffer.from(m[0].match(/(?:0x)?([0-9a-fA-F]{2})(?![0-9a-fA-F])/g)
      .map((h) => parseInt(h.slice(-2), 16))));
  }
  for (const m of text.matchAll(/(?:0x[0-9a-fA-F]{1,2}\s*,\s*){63,}0x[0-9a-fA-F]{1,2}/g)) {
    add("0x list", m.index, Buffer.from(m[0].match(/0x[0-9a-fA-F]{1,2}/g).map((h) => parseInt(h, 16))));
  }
  // An xxd dump: the hex columns of consecutive `<offset>: ...` lines, joined.
  let dump = "";
  let dumpAt = 0;
  at = 0;
  for (const l of text.split("\n")) {
    const m = l.match(/^\s*[0-9a-fA-F]{4,8}:\s+((?:[0-9a-fA-F]{2,4} ?)+)/);
    if (m) { if (!dump) dumpAt = at; dump += m[1].replace(/\s/g, ""); }
    else if (dump) { hexAll("xxd dump", dumpAt, dump); dump = ""; }
    at += l.length + 1;
  }
  if (dump) hexAll("xxd dump", dumpAt, dump);
  for (const m of text.matchAll(/(?<![\w.])(?:-?\d{1,3}\s*,\s*){63,}-?\d{1,3}(?![\w.])/g)) {
    const v = m[0].split(/\s*,\s*/).map(Number);
    if (v.every((x) => x >= -128 && x < 256)) add("decimal list", m.index, Buffer.from(v.map((x) => x & 255)));
  }
  return runs;
}
/** The text a run of escapes, or a list of 4 or more printable character codes, spells: [what, at, text]. */
function spelledTexts(text) {
  const out = [];
  for (const m of text.matchAll(/(?:\\x[0-9a-fA-F]{2}|\\u[0-9a-fA-F]{4}){4,}/g)) {
    out.push(["escapes", m.index, m[0].match(/\\(?:x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4})/g)
      .map((e) => String.fromCharCode(parseInt(e.slice(2), 16))).join("")]);
  }
  const codes = /(?<![\w.])(?:(?:0x[0-9a-fA-F]{2}|\d{2,3})\s*,\s*){3,}(?:0x[0-9a-fA-F]{2}|\d{2,3})(?![\w.])/g;
  for (const m of text.matchAll(codes)) {
    const v = m[0].split(/\s*,\s*/).map((s) => (s.startsWith("0x") ? parseInt(s, 16) : Number(s)));
    if (v.every((x) => x >= 32 && x < 127)) out.push(["character codes", m.index, String.fromCharCode(...v)]);
  }
  return out;
}

let hits = 0;
let notes = 0;
let files = 0;
let blobs = 0;
let messages = 0;
const hit = (where, what) => { console.log(`HIT ${where}: ${what}`); hits++; };
const note = (where, what) => { console.log(`NOTE ${where}: ${what}`); notes++; };

/** The names `text` holds, as `line N: <match>`, a fixture's stem blanked only inside a path-like token. */
function namesIn(text) {
  let masked = text;
  if (STEM) {
    masked = text.replace(STEM, (m, at) => {
      let l = at;
      let r = at + m.length;
      while (l > 0 && /[A-Za-z0-9_.\/-]/.test(text[l - 1])) l--;
      while (r < text.length && /[A-Za-z0-9_.\/-]/.test(text[r])) r++;
      const token = text.slice(l, r);
      return token.includes("/") || /\.[A-Za-z0-9]{1,8}$/.test(token) ? " ".repeat(m.length) : m;
    });
  }
  return findNames(masked).map((f) => `line ${masked.slice(0, f.at).split("\n").length}: ${f.name}`);
}
/** Every check on one file's (or blob's) bytes, and its path. */
function scanBytes(label, path, bytes) {
  for (const n of namesIn(path)) hit(label, `the path names a song (${n})`);
  const binary = isBinary(path, bytes);
  const approved = opts.approved.has(path);
  if (binary && !approved && !opts.allow.has(path)) hit(label, "a binary file no reviewed list allows");
  if (bytes.length > 0 && hashes.has(sha(bytes))) hit(label, `its bytes equal ${hashes.get(sha(bytes))}`);
  const raw = shared(bytes);
  if (raw.total && approved) note(label, `an approved exception: it shares ${raw.total} bytes (first: ${raw.first})`);
  else if (raw.total) hit(label, `it shares ${raw.total} bytes with risa's data (first: ${raw.first})`);
  if (binary) return;
  const text = bytes.toString("latin1");
  for (const [what, run] of decodedRuns(text)) {
    const s = shared(run);
    if (s.total) hit(label, `its ${what} decodes to ${s.total} bytes of risa's data (first: ${s.first})`);
  }
  for (const n of namesIn(text)) hit(label, `it names a song (${n})`);
  for (const [what, at, spelled] of spelledTexts(text)) {
    const line = text.slice(0, at).split("\n").length;
    for (const f of findNames(spelled)) hit(label, `its ${what} at line ${line} spell a song (${f.name})`);
  }
}
const scanMessage = (label, text) => {
  messages++;
  for (const n of namesIn(text)) hit(label, `it names a song (${n})`);
};
const git = (dir, args, input) =>
  execFileSync("git", ["-C", dir, ...args], { maxBuffer: 2 ** 31, ...(input === undefined ? {} : { input }) });

/** The objects `ids` name, read with one `git cat-file --batch` per 500: { id, type, bytes }. */
function objects(dir, ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 500) {
    const buf = git(dir, ["cat-file", "--batch"], ids.slice(i, i + 500).join("\n") + "\n");
    for (let at = 0; at < buf.length; ) {
      const nl = buf.indexOf(10, at);
      const [id, type, size] = buf.subarray(at, nl).toString("utf8").split(" ");
      if (type === "missing") { at = nl + 1; continue; }
      const n = Number(size);
      out.push({ id, type, bytes: buf.subarray(nl + 1, nl + 1 + n) });
      at = nl + 1 + n + 1;
    }
  }
  return out;
}
/** The staged blobs of the index (no gitlink, no symlink), each with its path. */
function scanStaged(dir) {
  const entries = git(dir, ["ls-files", "-s", "-z"]).toString("utf8").split("\0").filter(Boolean).map((e) => {
    const [meta, path] = e.split("\t");
    const [mode, id] = meta.split(" ");
    return { mode, id, path };
  }).filter((e) => e.mode !== "160000" && e.mode !== "120000");
  const read = objects(dir, entries.map((e) => e.id));
  const byId = new Map(read.map((o) => [o.id, o.bytes]));
  for (const e of entries) { files++; scanBytes(e.path, e.path, byId.get(e.id)); }
}
/** Every blob (and tree path) `revs` lists, and every commit message `logRevs` lists. */
function scanHistory(dir, revs, logRevs) {
  const listed = git(dir, ["rev-list", "--objects", ...revs]).toString("utf8").split("\n").filter(Boolean)
    .map((l) => {
      const s = l.indexOf(" ");
      return s < 0 ? { id: l, path: "" } : { id: l.slice(0, s), path: l.slice(s + 1) };
    });
  const pathOf = new Map(listed.map((o) => [o.id, o.path]));
  for (const o of objects(dir, listed.map((x) => x.id))) {
    const path = pathOf.get(o.id) ?? "";
    if (o.type === "tree") {
      if (path) for (const n of namesIn(path)) hit(`tree ${o.id.slice(0, 12)}`, `the path names a song (${n})`);
    } else if (o.type === "blob") {
      blobs++;
      scanBytes(`blob ${o.id.slice(0, 12)} (${path})`, path, o.bytes);
    }
  }
  const log = git(dir, ["log", "--format=%H%x00%B%x00", ...logRevs]).toString("utf8").split("\0");
  for (let i = 0; i + 1 < log.length; i += 2) scanMessage(`commit ${log[i].trim().slice(0, 12)}`, log[i + 1]);
}

for (const [flag, value, range] of opts.targets) {
  if (flag === "--repo" || flag === "--tracked") {
    const dir = resolve(value);
    scanStaged(dir);
    if (flag === "--tracked") continue;
    scanHistory(dir, ["--all"], ["--all"]);
    const t = git(dir, ["for-each-ref", "refs/tags", "--format=%(refname)%00%(contents)%00"]).toString("utf8")
      .split("\0");
    for (let i = 0; i + 1 < t.length; i += 2) scanMessage(`tag ${t[i].trim()}`, t[i + 1]);
  } else if (flag === "--range") {
    scanHistory(resolve(value), [range], [range]);
  } else if (flag === "--dir") {
    for (const f of walk(value)) { files++; scanBytes(relative(value, f), relative(value, f), readFileSync(f)); }
  } else if (flag === "--rppack") {
    const out = mkdtempSync(join(tmpdir(), "d2-scan-"));
    try {
      execFileSync("cmake", ["-E", "tar", "xf", resolve(value)], { cwd: out });
      for (const f of walk(out)) {
        files++;
        scanBytes(`${basename(value)}:${relative(out, f)}`, relative(out, f), readFileSync(f));
      }
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  } else {
    files++;
    scanBytes(value, basename(value), readFileSync(value));
  }
}
if (hits) {
  console.log(`d2-data-scan: ${hits} hit(s), ${notes} note(s)`);
  process.exit(1);
}
console.log(`clean: ${files} files, ${blobs} blobs, ${messages} messages, ${notes} note(s); ${names.length} names, ` +
  `${hashes.size} hashes, ${windows.size} windows of ${sources.length} sources, ${stems.size} fixture stems, ` +
  `${opts.allow.size} allowed and ${opts.approved.size} approved binaries`);
```

The names file's format (`.superpowers/part6/d2-risa-names.txt`, local): `#` comments, then one line per name, the
real name and its stand-in separated by a space. The stand-ins are 6d-1's where it had one (the legacy catalog's five
in order `ALPHA` to `ECHO`, the current battery's `MYSONG`, the lone legacy record's `EXTRA`), and otherwise
`FOXTROT`, `RECORD`, `GOLF`, `HOTEL`, `INDIA` and, for the token the review found, `JULIETT`.

## Appendix B: `.superpowers/part6/d2-coverage.mjs` (written and rehearsed while planning)

```js
#!/usr/bin/env node
// 6d-2's coverage check: every risa test file that left RetroPlug runs where the tests now live, each with the cases it
// had here. The files are those of packages/risa/test/cli and test/parity at <commit> (the last RetroPlug commit
// holding the package). A run is `public` (no resources tree: each file passes and skips exactly what it did in
// RetroPlug's public run, and fails nothing) or `full` (the resources tree: each file passes what it did in RetroPlug's
// full run and skips nothing). The baseline is RetroPlug's own run of both folders at <commit> in the same mode (one
// log, or two concatenated); each further log is one run of both folders of the moved tests (the gate's runs, one leg
// of the cart repo's CI, RetroPlug's risa-downstream job) and must hold both folders' PASS lines.
//
//   node d2-coverage.mjs <commit> public|full <baseline log> <log>...
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const [commit, mode, baseline, ...logs] = process.argv.slice(2);
if (!commit || !["public", "full"].includes(mode) || !baseline || logs.length === 0) {
  console.error("usage: node d2-coverage.mjs <commit> public|full <baseline log> <log>...");
  process.exit(2);
}
const filesOf = (dir) =>
  execFileSync("git", ["ls-tree", "--full-tree", "--name-only", `${commit}:packages/risa/test/${dir}`],
    { encoding: "utf8" })
    .split("\n").filter((n) => n.endsWith(".test.ts")).map((n) => n.replace(/\.ts$/, ".js")).sort();
const left = [...filesOf("cli"), ...filesOf("parity")].sort();

/** file -> { passed, skipped, failed }, from retroplug-cli test's per-file lines (`# x.test.js`, then its counts). */
function counts(path) {
  const out = new Map();
  let file = null;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const f = line.match(/# ([\w.-]+\.test\.js)\s*$/);
    if (f) { file = f[1]; continue; }
    const c = line.match(/# (\d+) passed, (\d+) skipped, (\d+) failed/);
    if (c && file) { out.set(file, { passed: +c[1], skipped: +c[2], failed: +c[3] }); file = null; }
  }
  return out;
}

let bad = 0;
const fail = (why) => { console.log(`FAIL ${why}`); bad++; };
const base = counts(baseline);
if ([...base.keys()].sort().join() !== left.join()) {
  fail(`the baseline ran ${[...base.keys()].sort().join(", ")}; ${commit} held ${left.join(", ")}`);
}
for (const [f, b] of base) {
  if (b.failed) fail(`the baseline: ${f} failed ${b.failed}`);
  if (mode === "full" && b.skipped) fail(`the full baseline: ${f} skipped ${b.skipped}`);
}
for (const log of logs) {
  const got = counts(log);
  const text = readFileSync(log, "utf8");
  let passed = 0;
  let skipped = 0;
  for (const f of left) {
    const b = base.get(f), g = got.get(f);
    if (!g) fail(`${log}: ${f} did not run`);
    else if (g.failed) fail(`${log}: ${f} failed ${g.failed}`);
    else if (b && (g.passed !== b.passed || g.skipped !== b.skipped)) {
      fail(`${log}: ${f} passed ${g.passed} and skipped ${g.skipped}; RetroPlug's ${mode} run passed ${b.passed} ` +
        `and skipped ${b.skipped}`);
    } else {
      passed += g.passed;
      skipped += g.skipped;
    }
  }
  const extra = [...got.keys()].filter((f) => !left.includes(f));
  if (extra.length) console.log(`note ${log}: also ran ${extra.join(", ")} (new since the move)`);
  // One PASS line per folder, together covering every file the log ran.
  const passes = [...text.matchAll(/PASS: (\d+)\/(\d+) test file\(s\) ok/g)].filter((m) => m[1] === m[2]);
  const total = passes.reduce((sum, m) => sum + Number(m[1]), 0);
  if (passes.length !== 2 || total !== got.size) {
    fail(`${log}: ${passes.length} PASS line(s) covering ${total} files; expected two covering ${got.size}`);
  }
  console.log(`${log}: ${left.length} files, ${passed} passed and ${skipped} skipped, as RetroPlug's ${mode} run`);
}
process.exit(bad ? 1 : 0);
```

## Appendix C: the reviewed binary allowlists (written while planning)

The scan fails on any binary file no list names. The cart repo and its pack hold none, so they get no list. RetroPlug's
tracked tree and its Mesen submodule hold two kinds, kept apart:

- **Approved exceptions** (`approved <path>`): BlipToaster's six ROMs in each tree. They hold risa's data: each shares
  163684 to 167147 bytes with every risa release from 1.0.0 to 2.3.0 (measured with the scan's full byte count: a
  contiguous block of risa's ROM code of about 131 KB, risa's DMC kits, its fonts and its default theme). The user
  decided (2026-12-14) that risa's author's permission covers BlipToaster's use of them, so RetroPlug and
  RetroPlug-mesen keep them as test ROMs. The scan prints each one's shared bytes as a NOTE, never a hit.
- **Unrelated binaries** (a bare path): RetroPlug's own fixtures and ROMs (LSDj's test saves, mGB, the embed tests'
  ROMs, the fixture console's ROMs), smsggdj's ROMs and battery, and a font. Each was measured with the full byte count
  and shares no byte with risa's data (smsggdj's two ROMs share one 47-byte run, a coincidence under the window);
  the scan holds every one to that, any shared run being a hit.

A text file holding a NUL (RetroPlug's `packages/retroplug/src/recentList.ts` uses one as a separator) is not a binary:
the scan treats a text extension as text, so it needs no entry and gets every name check. A new binary in either tree
is added to a list only after a review says what it is; Task 0 checks the two local files equal these.

`.superpowers/part6/d2-binary-allow-retroplug.txt` (6 approved, 31 unrelated):

```
# RetroPlug's tracked binaries, reviewed for 6d-2 (Appendix C of the plan).
#
# Approved exceptions: BlipToaster's ROMs hold risa's data (its DMC kits, fonts, default theme and ROM code).
# The user, 2026-12-14: risa's author's permission covers BlipToaster's use of them, so RetroPlug carries these
# ROMs as test ROMs. The scan prints their shared bytes as a NOTE.
approved resources/roms/bliptoaster-mmc5.nes
approved resources/roms/bliptoaster-n163.nes
approved resources/roms/bliptoaster-s5b.nes
approved resources/roms/bliptoaster-vrc6.nes
approved resources/roms/bliptoaster-vrc7.nes
approved resources/roms/bliptoaster.nes
#
# Unrelated: RetroPlug's own fixtures and ROMs (LSDj test saves, mGB, the embed tests' ROMs, the fixture console's
# ROMs, smsggdj's ROMs with their licence) and a font. Each must share no byte with risa's data (any share is a hit).
packages/lsdj/ts/test/savs/all.sav
packages/lsdj/ts/test/savs/happy_birthday.sav
packages/lsdj/ts/test/savs/lsdj499.sav
packages/lsdj/ts/test/savs/lsdj620.sav
packages/lsdj/ts/test/savs/lsdj668.sav
packages/lsdj/ts/test/savs/lsdj671.sav
packages/lsdj/ts/test/savs/lsdj690.sav
packages/lsdj/ts/test/savs/lsdj732.sav
packages/lsdj/ts/test/savs/lsdj790.sav
packages/lsdj/ts/test/savs/lsdj798.sav
packages/lsdj/ts/test/savs/lsdj834.sav
packages/lsdj/ts/test/savs/lsdj888.sav
packages/mgb/rom/mGB.gb
packages/native/test/packages/embeds/distinct/alpha/rom.gb
packages/native/test/packages/embeds/distinct/beta/rom.gb
packages/native/test/packages/embeds/duplicate/alpha/rom.gb
packages/native/test/packages/embeds/duplicate/beta/rom.gb
packages/native/test/packages/embeds/len/alpha/rom.gb
packages/native/test/packages/embeds/len/alpha_rom/rom.gb
packages/native/test/packages/embeds/symbol/lsdj-launchpad/rom.gb
packages/native/test/packages/embeds/symbol/lsdj/rom.gb
packages/native/test/packages/read/embeds.bin
packages/native/test/packages/refused/Empty.bin
packages/native/test/packs/console-fixture/roms/refused.rpfix
packages/native/test/packs/console-fixture/roms/tone-battery.rpfix
packages/native/test/packs/console-fixture/roms/tone-ring.rpfix
packages/native/test/packs/console-fixture/roms/tone.rpfix
resources/roms/smsggdj_v0_45.gg
resources/roms/smsggdj_v0_45.sav
resources/roms/smsggdj_v0_45.sms
tools/fonts/DejaVuSansMono.ttf
```

`.superpowers/part6/d2-binary-allow-mesen.txt` (6 approved, 3 unrelated; paths relative to `packages/mesen`):

```
# RetroPlug-mesen's tracked binaries (packages/mesen), reviewed for 6d-2 (Appendix C of the plan).
#
# Approved exceptions: BlipToaster's test ROMs, the same six as RetroPlug's, for the same reason (the user,
# 2026-12-14). The scan prints their shared bytes as a NOTE.
approved test/roms/bliptoaster-mmc5.nes
approved test/roms/bliptoaster-n163.nes
approved test/roms/bliptoaster-s5b.nes
approved test/roms/bliptoaster-vrc6.nes
approved test/roms/bliptoaster-vrc7.nes
approved test/roms/bliptoaster.nes
#
# Unrelated: smsggdj's test ROMs and battery. Each must share no byte with risa's data.
test/roms/smsggdj_v0_45.gg
test/roms/smsggdj_v0_45.sav
test/roms/smsggdj_v0_45.sms
```
