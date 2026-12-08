# Downloadable packs part 5a: ROM rules, the index's new fields, the resolver and the CLI. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a pack declares `romRules` in its `pack.json` and its build checks them; the index carries each version's
`provides`, `requires` and `romRules`, checked against the archive by the index repo; a pure resolver answers "which
packs open this ROM" and "what does installing this pack take"; `retroplug-cli pack for-rom <file>` prints the answer,
`pack install <id>` installs a pack's whole set (asking first, or `--yes`), and a session that cannot open a ROM says
which pack would.

**Architecture:**
- **One grammar, three readers.** `src/packs/resolve/romRules.ts` holds the rule types, the limits and
  `ruleProblems()`, with no imports, so `tools/build-pack-halves.mjs` can transpile it with the esbuild it already has
  and check a pack's rules at its build. The client's `parseRomRules()` is lenient (it drops a rule it cannot read); the
  build and the index repo are strict (they refuse it). The index repo carries its own copy of the grammar, as it does
  the entry format, and both repos run one shared case list.
- **The resolver is pure** (`src/packs/resolve/resolve.ts`): it takes a verified index and a context (the host's pack
  platform, the platforms loaded now, the installed packs) and answers in data. `context.ts` builds the context from the
  live registries; the CLI and, in 5b, the UI call both.
- **Installing a set is `downloadPack` per member**, providers first, sharing one verified index (`downloadSet.ts`).
- **The could-not-load hint** reads the systems store's last unclassified ROM (`SystemsStore.unopenedRom()`, which 5b's
  offer also needs) in `runSession`'s failure path, through the cached index only.
- **No API-level bump**: native ignores an unknown `pack.json` member (`PackManifest.cpp:25`), the index's new fields
  are additive (`indexFormat.ts` ignores unknown fields), and no contract module changes.

**Tech Stack:** TypeScript (txiki), Bash, CMake, Node 22+ (the halves tool and the index repo).

---

## Where this sits

[The part 5 design](downloadable-packs-part5-design.md) sections 1, 2, 4, 5 and 6 (the pure, CLI and index-repo
tests). 5b (the offers in the UI) and 5c (Mesen's rules, its 0.1.1 release and index entry, the live workflow) are
later plans. The survey is `.superpowers/part5/survey.md` (write the subagent's report there at the start of Task 1).
Every file:line here was checked against the tree on 2026-12-08 (RetroPlug `845f7f22b`, index repo `610bdc0`).

**The user's decisions (2026-12-08):** resolution reads the cached index and fetches only on a button press (the CLI's
pack verbs fetch as they do now); a pack needing a missing platform is offered as one set, providers first, with every
licence shown, and the CLI asks or takes `--yes`; a ROM that opens but matches a cart pack gets a quiet hint (5b);
rules are declarative data in `pack.json`, carried by the index.

**Pushes:** the user allowed pushing `feature/modularize`, Mesen and index-repo branches for CI throughout part 5, and
5c's public steps, without asking again (2026-12-08). The user still merges index pull requests. Never force-push;
never touch RetroPlug `main`.

**The plan review** is `.superpowers/part5/plan-review.md` (0 blockers, 8 important, 13 minor); every finding is folded
in below.

## Decisions this plan makes

- **The rule grammar** (`romRules.ts`):

  ```ts
  export interface BytesTest { readonly at: number; readonly hex: string }
  export interface FindTest { readonly text?: string; readonly hex?: string; readonly within: readonly [number, number] }
  export interface RomRule {
    readonly platform?: string;            // a console rule; absent for a cart rule
    readonly extensions: readonly string[];
    readonly bytes?: readonly BytesTest[];
    readonly find?: FindTest;
  }
  export const ROM_RULE_LIMITS = {
    rules: 32, extensions: 8, bytes: 8, pattern: 64, head: 64 * 1024, window: 1024 * 1024, depth: 64 * 1024 * 1024,
  } as const;
  ```

  A rule's keys are exactly these (an unknown key is a problem: a newer rule shape may add a constraint, and ignoring it
  would match too much). `extensions`: 1 to 8, each `^\.[a-z0-9]{1,8}$`. `bytes`: 0 to 8, each `at` an integer with `at
  + hex bytes <= head`, `hex` lowercase, even, 2 to 128 characters. `find`: exactly one of `text` (1 to 64 printable
  ASCII characters, 0x20 to 0x7e) or `hex` (as above); `within` two integers, `0 <= start < end <= depth`, `end - start
  <= window`, and, only when the pattern and `within` are both good, the pattern no longer than the window (so a
  bad window is one problem, not two). `platform`: `^[a-z][a-z0-9-]{0,31}$`, and one of the pack's
  `provides.platforms` (the caller passes them). A rule with neither `bytes` nor `find` matches by extension alone,
  which is allowed. A list over 32 rules is a problem for the strict readers; the client keeps the first 32 good ones.
- **`ruleProblems(rule, platforms)`** returns `"<path>: <reason>"` strings, `[]` for a good rule;
  `romRulesProblems(list,
  platforms)` checks the list (not an array, too many) and each rule with `romRules[i]` paths; `parseRomRules(value,
  platforms)` returns the good rules (a non-array is `[]`). One function decides goodness for all three readers.
- **Matching** reads the file once for its head (`min(size, 64 KiB)`) and once per distinct `find` window, through
  `RomReader` (`read(offset, length): Promise<Uint8Array>`, short at end of file). Extensions compare lowercase on the
  text after the last `.` of the file name, with the dot, as `consoles.ts`'s `extensionLower` (:83) does, a dotfile
  (`.nes`) having none (`romRules.ts` has its own copy, since it imports nothing).
- **The index's new fields**, per version, all optional: `provides: { platforms: string[] }`, `requires: { platforms:
  string[], packs: string[] }`, `romRules: RomRule[]`. Absent reads as empty. In the client a malformed `provides` or
  `requires` (not an object, a member not an array of pack ids or platform ids) drops that version; a malformed
  `romRules` keeps the version with the good rules only (`parseRomRules`, which also drops a console rule naming a
  platform outside the version's `provides.platforms`). The index repo is strict about all three, and its check requires
  each new version's three fields to equal its archive's `pack.json` (`provides.platforms`, `requires.platforms`,
  `requires.packs`, `romRules`, absent equal to empty, order kept).
- **The resolver's context:**

  ```ts
  export interface ResolveContext {
    readonly platform: string;                       // the host's pack platform (packHostInfo().platform)
    readonly loadedPlatforms: ReadonlySet<string>;   // registeredPlatforms() ids: built in and loaded packs
    readonly installed: readonly { id: string; version: string }[]; // installedVersions(packListing().rows)
  }
  ```

  A platform counts as provided when it is loaded, or when an installed pack's index entry (the installed version, else
  the chosen one) lists it in `provides.platforms` (installed and waiting for the next launch still counts: installing
  it again would be refused anyway).
- **`installSet` answers** `{ members }` (providers first, the asked pack last), `{ refused }`, or `{ choice: {
  platform, packs } }` when two or more index packs provide a needed platform and `opts.providers` does not pick one.
  Members already installed are skipped. A provider's own needs are resolved the same way, depth first; a pack met
  twice on one path is a cycle (`<a> and <b> require each other`); a needed platform no index pack provides refuses
  (`<id> needs a pack providing <platform>, and the index has none`); a member with no fitting version refuses with
  `chooseVersion`'s reason.
- **`packsForRom` answers** `{ consoles, carts }`, each a list of `{ id, platform?, set }` where `set` is that pack's
  `installSet` answer. A console match is a fitting version's console rule matching, for a platform not provided (in the
  sense above); a cart match is a cart rule matching in a pack not installed. `packsForRom` sorts the entries by id
  itself
  (the client keeps the document's order, and a test index need not be sorted), so the answer is stable.
- **`missingPackOffers(missing)`** maps each `MissingPack` (`needs.ts:61`) to `{ missing, offer }`, the offer being the
  `installSet` of the pack named by its id, or, for an id of the form `platform:<key>` (a file saved before M3), the
  index packs providing `<key>` (one: its set; several: a choice; none: undefined). Other `<what>:<key>` ids (`core:`,
  `embed:`, `role:`) get no offer.
- **`downloadSet(members, opts)`** runs `downloadPack(m.id, m.version, { ...opts, index })` in order with one index,
  stops at the first refusal, and treats an install whose live load was refused as a refusal for what follows (a
  provider that did not load leaves its dependants unloadable). It answers `{ installed, refused? }`, `installed` being
  each member's install result in order.
- **The CLI.** `pack for-rom <file>` fetches as `search` does (falling back to the cache). `pack install <id> [--yes]`:
  a set of one is today's install; a longer set prints the set and, without `--yes`, asks `Install these N packs?
  [y/N] ` when stdin is a terminal (`tjs.stdin.isTerminal`) or refuses with exit 1 and `pack install: <id> needs more
  packs; run again with --yes to install them all` when it is not. A choice refuses with `setLines`'s choice line,
  `<platform> is provided by <a> and <b>; install one of them first: retroplug-cli pack install <a>` (the providers
  joined with `, ` and a last ` and `), prefixed `pack install: `.
- **The hint.** `SystemsStore` records the path of the last ROM whose bytes it read but could not classify
  (`classifyRom` answered `"unknown"` and `readFilePrefix` returned bytes), cleared by the next successful build;
  `unopenedRom()` reads it. `runSession`'s `fail` prints the error, then, when the session's store has one, awaits
  `romPackHint(path)` (2 s at most; a hint that does not settle is left out) and prints its line before exiting 1.

## File structure

RetroPlug:

| File | Responsibility |
|---|---|
| `packages/retroplug/src/packs/resolve/romRules.ts` | the grammar, `ROM_RULE_LIMITS`, `ruleProblems`, `romRulesProblems`, `parseRomRules`, `romExtension`; no imports |
| `packages/retroplug/src/packs/resolve/matchRom.ts` | `RomReader`, `memoryReader`, `matchRules` |
| `packages/retroplug/src/packs/resolve/fileReader.ts` | `fileRangeReader(path)` over `tjs.open` |
| `packages/retroplug/src/packs/resolve/resolve.ts` | `ResolveContext`, `installSet`, `packsForRom`, `missingPackOffers`, the answer types |
| `packages/retroplug/src/packs/resolve/context.ts` | `resolveContext()` from the live registries |
| `packages/retroplug/src/packs/resolve/romHint.ts` | `romPackHint(path, opts?)` |
| `packages/retroplug/src/packs/resolve/setText.ts` | `setLines(answer)`, the set as text (CLI now, 5b's confirm later) |
| `packages/retroplug/src/packs/index/indexFormat.ts` | the three fields on `IndexVersion` |
| `packages/retroplug/src/packs/index/downloadSet.ts` | `downloadSet(members, opts)` |
| `packages/retroplug/src/systemsStore.ts` | `unopenedRom()` |
| `packages/retroplug/cli/session.ts` | the hint in `runSession`'s failure path |
| `packages/retroplug/cli/sessions/pack.ts` | `for-rom`, the set install, `--yes`, the help |
| `tools/build-pack-halves.mjs`, `cmake/packs.cmake` (:220-227) | refuse a pack whose `romRules` has problems; `romRules.ts` in the command's `DEPENDS` |
| `packages/retroplug/test/script/build-pack-halves.test.ts` | the halves tool's rule cases |
| `cmake/sdk/stage-sdk.cmake` | stage `romRules.ts` beside the halves tool |
| `packages/native/test/packs/console-fixture/pack.json`, `cart/pack.json` | fixture rules |
| `tools/fixtures/pack-index/make-index.js` | copy the three fields from `<archive>.pack.json` when present |
| `tools/fixtures/rom-rules/cases.json` | the shared good and bad rules |
| `tools/run-cli-ts-tests.sh` | section 10c |
| `package.json` (root) | `test:cli-ts` and `test:cli-ts:packs` build `retroplug-consolefix-cart-pack` |
| `packages/retroplug/test/packs/{rom-rules,match-rom,index-fields,resolve,download-set,rom-hint}.test.ts` | the tests |
| `packages/retroplug/test/cli/pack-tool.test.ts`, `test/cli/recorded-help.json` | the parser and the help |

The index repo, `/workspaces/retroplug-packs` (a branch `rom-rules`, committed locally; 5c opens its pull request):

| File | Responsibility |
|---|---|
| `tools/lib/romRules.mjs` | the grammar, a copy of `romRules.ts`'s checks |
| `tools/lib/format.mjs` | the three fields in `validateEntry` |
| `tools/check.mjs` | the fields equal the archive's `pack.json` |
| `tools/fields.mjs` | `fields.mjs <archive.rppack>` prints a version's three fields, to paste into an entry |
| `test/fixtures/rom-rules-cases.json` | a copy of RetroPlug's `tools/fixtures/rom-rules/cases.json` |
| `test/{format,check,rom-rules}.test.mjs` | the tests |
| `README.md`, `AGENTS.md` | the fields; the grammar lives in both repos |

---

### Task 1: the rule grammar and its shared cases

**Files:**
- Create: `packages/retroplug/src/packs/resolve/romRules.ts`, `tools/fixtures/rom-rules/cases.json`,
  `packages/retroplug/test/packs/rom-rules.test.ts`

- [ ] **Step 1: The case list.** `tools/fixtures/rom-rules/cases.json`:

```json
{
  "platforms": ["nes", "fixture"],
  "good": [
    { "platform": "nes", "extensions": [".nes"], "bytes": [{ "at": 0, "hex": "4e45531a" }] },
    { "extensions": [".nes"], "find": { "text": "RISA V", "within": [16, 1048592] } },
    { "extensions": [".rpfix", ".bin"] },
    { "extensions": [".gba"], "bytes": [{ "at": 178, "hex": "96" }], "find": { "hex": "00ff", "within": [0, 4096] } },
    { "extensions": [".x"], "bytes": [{ "at": 65532, "hex": "01020304" }] }
  ],
  "bad": [
    { "rule": { "platform": "snes", "extensions": [".sfc"] }, "problem": "romRules[0].platform: snes is not one of the pack's provides.platforms" },
    { "rule": { "extensions": [] }, "problem": "romRules[0].extensions: must hold 1 to 8 extensions" },
    { "rule": { "extensions": ["nes"] }, "problem": "romRules[0].extensions[0]: must be a dot and 1 to 8 of a-z and 0-9" },
    { "rule": { "extensions": [".NES"] }, "problem": "romRules[0].extensions[0]: must be a dot and 1 to 8 of a-z and 0-9" },
    { "rule": { "extensions": [".nes"], "bytes": [{ "at": 0, "hex": "4E45" }] }, "problem": "romRules[0].bytes[0].hex: must be 2 to 128 lowercase hex digits, an even count" },
    { "rule": { "extensions": [".nes"], "bytes": [{ "at": 0, "hex": "4e4" }] }, "problem": "romRules[0].bytes[0].hex: must be 2 to 128 lowercase hex digits, an even count" },
    { "rule": { "extensions": [".nes"], "bytes": [{ "at": 65535, "hex": "0102" }] }, "problem": "romRules[0].bytes[0].at: must be an integer with at plus the bytes inside the first 65536" },
    { "rule": { "extensions": [".nes"], "bytes": [{ "at": -1, "hex": "01" }] }, "problem": "romRules[0].bytes[0].at: must be an integer with at plus the bytes inside the first 65536" },
    { "rule": { "extensions": [".nes"], "find": { "text": "A", "hex": "41", "within": [0, 16] } }, "problem": "romRules[0].find: must have exactly one of text and hex" },
    { "rule": { "extensions": [".nes"], "find": { "text": "caf\u00e9", "within": [0, 16] } }, "problem": "romRules[0].find.text: must be 1 to 64 printable ASCII characters" },
    { "rule": { "extensions": [".nes"], "find": { "text": "A", "within": [16, 16] } }, "problem": "romRules[0].find.within: must be [start, end] with 0 <= start < end <= 67108864 and end - start <= 1048576" },
    { "rule": { "extensions": [".nes"], "find": { "text": "A", "within": [0, 1048577] } }, "problem": "romRules[0].find.within: must be [start, end] with 0 <= start < end <= 67108864 and end - start <= 1048576" },
    { "rule": { "extensions": [".nes"], "find": { "text": "ABCD", "within": [0, 2] } }, "problem": "romRules[0].find: the pattern is longer than its window" },
    { "rule": { "extensions": [".nes"], "match": "x" }, "problem": "romRules[0].match: unknown key" },
    { "rule": "x", "problem": "romRules[0]: must be an object" }
  ]
}
```

`platforms` is the `provides.platforms` the cases run against. Each `bad` rule has exactly one problem, and its path is
the rule's at index 0 of a one-rule list.

- [ ] **Step 2: Failing tests** (`test/packs/rom-rules.test.ts`). It imports the case file at bundle time, as
`test/graph/canonical-json.test.ts:5` imports its JSON (`import cases from
"../../../../tools/fixtures/rom-rules/cases.json"`, `resolveJsonModule` being on): the pure runner's
`__RESOURCES_DIR__` is the resources tree outside the repo, absent in CI. Then:
  - `romRulesProblems(cases.good, cases.platforms)` is `[]`, and `parseRomRules(cases.good, ...)` returns all five;
  - each bad case: `romRulesProblems([c.rule], cases.platforms)` equals `[c.problem]`, and `parseRomRules([c.rule],
    ...)` is `[]`;
  - a list of the five good rules with a bad one in the middle: `parseRomRules` returns the five, in order;
  - 33 copies of a good rule: `romRulesProblems` is `["romRules: must hold at most 32 rules"]`, `parseRomRules`
    returns 32;
  - `romRulesProblems("x", [])` is `["romRules: must be an array"]`, `parseRomRules("x", [])` is `[]`, and
    `parseRomRules(undefined, [])` is `[]`;
  - `romExtension("a/b/Game.NES")` is `".nes"`, `romExtension("a.b/noext")` is `""`, `romExtension("C:\\x\\y.Gb")` is
    `".gb"`, `romExtension("dir/.nes")` is `""` (a dotfile has no extension, as `extensionLower` says).

Run `pnpm test packs/rom-rules`: fails (no module).

- [ ] **Step 3: Implement** `romRules.ts` to the grammar above, with these exports:

```ts
// The ROM rules a pack declares in pack.json (docs/downloadable-packs-part5-design.md section 1): which files are its
// platform's (a console rule) or its cart (a cart rule). One grammar for three readers: the client keeps the good rules
// (parseRomRules), the halves tool and the index repo refuse a pack or an entry with any problem (romRulesProblems).
// No imports: tools/build-pack-halves.mjs transpiles this file on its own. The index repo's tools/lib/romRules.mjs is
// a copy; tools/fixtures/rom-rules/cases.json holds both to the same answers.
export interface BytesTest { readonly at: number; readonly hex: string }
export interface FindTest { readonly text?: string; readonly hex?: string; readonly within: readonly [number, number] }
export interface RomRule {
  readonly platform?: string;
  readonly extensions: readonly string[];
  readonly bytes?: readonly BytesTest[];
  readonly find?: FindTest;
}
export const ROM_RULE_LIMITS = { rules: 32, extensions: 8, bytes: 8, pattern: 64, head: 65536, window: 1048576,
  depth: 67108864 } as const;
export function ruleProblems(rule: unknown, platforms: readonly string[], path: string): string[];
export function romRulesProblems(list: unknown, platforms: readonly string[]): string[];
export function parseRomRules(list: unknown, platforms: readonly string[]): RomRule[];
export function romExtension(path: string): string;
```

The problem texts are exactly the case file's. `parseRomRules` copies each kept rule into a fresh object of the known
keys (so a caller never holds a JSON object with a `__proto__` key). Erasable TypeScript only (no `enum`, no
parameter properties, no namespaces).

- [ ] **Step 4: Run** `pnpm test packs/rom-rules` and `pnpm typecheck`: exit 0. **Commit** `packs: the ROM rule
      grammar`.

### Task 2: matching a file against rules

**Files:**
- Create: `src/packs/resolve/matchRom.ts`, `src/packs/resolve/fileReader.ts`, `test/packs/match-rom.test.ts`

- [ ] **Step 1: Failing tests.** With `memoryReader(bytes)`:
  - an iNES head (`4e 45 53 1a` then zeros, 40 KiB) named `Game.NES`: the NES rule matches; named `game.sfc`, it does
    not; with byte 3 changed, it does not;
  - `RISA V` at offset 300000 of a 600 KiB file named `x.nes`: the find rule (`within [16, 1048592]`) matches; at
    offset 20 with `within [32, 64]`, it does not; the text straddling the window's end (starts 2 bytes before `end`)
    does not match, one ending exactly at `end` does;
  - a file shorter than a `bytes` test's end does not match that rule, and does not throw;
  - an extension-only rule matches any content;
  - reads: a counting reader sees one read of `[0, min(size, 65536))` for any number of `bytes` rules, and one read
    per distinct `within` (two rules with the same window share it);
  - `matchRules(rules, path, reader)` answers the indexes of the matching rules, in order.

  With `fileRangeReader`: write a 100 KiB file into a `scratchDir("match-rom")` (from `indexFixture.ts`), read `[90000,
  90016)`: the 16 bytes written there; a read past the end is short; a missing file throws a refusal-shaped error the
  caller can print (`could not read <path>: <reason>`).

Run `pnpm test packs/match-rom`: fails.

- [ ] **Step 2: Implement:**

```ts
export interface RomReader {
  /** Up to `length` bytes from `offset`; fewer at the end of the file. */
  read(offset: number, length: number): Promise<Uint8Array>;
}
export function memoryReader(bytes: Uint8Array): RomReader;
/** The indexes of the rules that match the file at `path` (its name gives the extension; the reader its bytes). */
export function matchRules(rules: readonly RomRule[], path: string, reader: RomReader): Promise<number[]>;
```

`fileRangeReader(path): RomReader & { close(): Promise<void> }` opens with `tjs.open(path, "r")` on the first read and
reads with `file.read(buffer, offset)`, looping until `length` bytes arrived or a read returns `null` or 0 (one
call may return fewer; `txikijs.d.ts:336`) (declare the txiki calls it uses locally, as `pack.ts` does). Callers close
it
in a `finally`.

- [ ] **Step 3: Run** `pnpm test packs/match-rom`: pass. **Commit** `packs: match a ROM against pack rules`.

### Task 3: the index's new fields

**Files:**
- Modify: `src/packs/index/indexFormat.ts` (`IndexVersion` :15-19, `version()` :75-91)
- Create: `test/packs/index-fields.test.ts`

- [ ] **Step 1: Failing tests** through `parseVerifiedIndex` (the parse is reached only through verified bytes, but
the test may call it directly, as `index-trust.test.ts` does for the parse):
  - a version with no new fields reads `provides: { platforms: [] }`, `requires: { platforms: [], packs: [] }`,
    `romRules: []`;
  - a version with all three reads them back;
  - `provides: "x"`, `provides: { platforms: [1] }`, `requires: { packs: ["Bad Id"] }`: that version is dropped and the
    entry's other versions stay; an entry whose every version drops is dropped from `packs` (the index is still read);
  - `romRules` with one bad rule among good ones: the good ones stay; a console rule whose platform the version's
    `provides.platforms` does not list is dropped;
  - an unknown member inside `provides` (`provides: { platforms: [], nodeTypes: ["x"] }`) is ignored, not a drop (the
    index carries only `platforms` today; a future member must not hide the version from this client).

Run `pnpm test packs/index-fields`: fails.

- [ ] **Step 2: Implement.** `IndexVersion` gains `readonly provides: { readonly platforms: readonly string[] }`,
`readonly requires: { readonly platforms: readonly string[]; readonly packs: readonly string[] }` and `readonly
romRules: readonly RomRule[]`. A platform id is `^[a-z][a-z0-9-]{0,31}$`, a pack id `isIndexPackId`. A malformed
`provides` or `requires` throws a private `DropVersion` caught in `entry()`, which skips the version; an entry left with
none is skipped by `parseVerifiedIndex` (not `Malformed`: a newer index must not blank this client's whole index).
The required fields break `pnpm typecheck` in the three tests that build typed `IndexVersion` literals:
`test/packs/choose-version.test.ts:17-24`, `test/packs/pack-index-page.test.ts:16` and
`test/menu/packs-menu.test.ts:253`;
give each the empty values (not optional types).

- [ ] **Step 3: Run** `pnpm test packs/`, `pnpm typecheck`: exit 0. **Commit** `packs: the index carries provides,
requires and ROM rules per version`.

### Task 4: the resolver

**Files:**
- Create: `src/packs/resolve/resolve.ts`, `test/packs/resolve.test.ts`

- [ ] **Step 1: Failing tests** over hand-built `PackIndex` values (a helper `v(id, version, fields)` building one
fitting version at `API_LEVEL` with a `linux-x64` archive) and a context `{ platform: "linux-x64", loadedPlatforms:
new Set(["gb"]), installed: [] }`:
  - **installSet:** `console` (provides `fixture`) and `cart` (requires platform `fixture`): `installSet(index, ctx,
    "cart")` is `{ members: [console 1.0.0, cart 1.0.0] }`, each member carrying `id, name, version, license, source`;
    with `fixture` loaded: `[cart]`; with `console` installed: `[cart]`;
  - two levels: `cart` requires pack `lib`, `lib` requires platform `fixture`: `[console, lib, cart]`;
  - a choice: `console` and `console2` both provide `fixture`: `{ choice: { platform: "fixture", packs: ["console",
    "console2"] } }`; with `opts.providers = { fixture: "console2" }`: `[console2, cart]`;
  - a cycle: `a` requires pack `b`, `b` requires pack `a`: `{ refused: "a and b require each other" }`;
  - no provider: `{ refused: "cart needs a pack providing fixture, and the index has none" }`;
  - an unfit member: `console`'s only version at `API_LEVEL + 1`: refused with `chooseVersion`'s text for `console`;
  - an id not in the index: `{ refused: "the index has no pack named nope" }`;
  - `want`: `installSet(index, ctx, "cart", "1.0.0")` picks that version (and refuses an absent one as
    `chooseVersion` does).
  - **packsForRom** (with `memoryReader`): `console`'s rule `{ platform: "fixture", extensions: [".rpfix"], bytes:
    [{ at: 0, hex: "525046581a" }] }`, `cart`'s `{ extensions: [".rpfix"], find: { text: "CARTFIX", within: [8, 16] }
    }`:
    - a `RPFX\x1a...CARTFIX ` file named `c.rpfix`, nothing loaded: `consoles` is `[{ id: "console", platform:
      "fixture", set: [console] }]`, `carts` is `[{ id: "cart", set: [console, cart] }]`;
    - the same with `fixture` loaded: no console match, the cart still matches with set `[cart]`;
    - with `cart` installed: no cart match;
    - a `RPFX\x1a...TONE    ` file: the console match only;
    - a `.nes` file: nothing;
    - matching uses the chosen version's rules: `console` 1.0.0 has the rule, 1.1.0 (newest, fitting) has none: no
      match.
  - **missingPackOffers:** a `MissingPack` with id `cart` gets `cart`'s set; one with id `platform:fixture` gets
    `console`'s set; with two providers, a choice; `core:x` gets none; an id the index lacks gets none.

Run `pnpm test packs/resolve`: fails.

- [ ] **Step 2: Implement:**

```ts
export interface SetMember {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly source: string;
}
export type SetAnswer =
  | { readonly members: readonly SetMember[] }
  | { readonly refused: string }
  | { readonly choice: { readonly platform: string; readonly packs: readonly string[] } };
export interface RomMatch { readonly id: string; readonly platform?: string; readonly set: SetAnswer }
export interface RomAnswer { readonly consoles: readonly RomMatch[]; readonly carts: readonly RomMatch[] }

export function installSet(index: PackIndex, ctx: ResolveContext, id: string, want?: string,
  opts?: { readonly providers?: Readonly<Record<string, string>> }): SetAnswer;
export function packsForRom(index: PackIndex, ctx: ResolveContext, path: string, reader: RomReader): Promise<RomAnswer>;
export function missingPackOffers(index: PackIndex, ctx: ResolveContext, missing: readonly MissingPack[]):
  { readonly missing: MissingPack; readonly offer?: SetAnswer }[];
```

`installSet` walks depth first from the asked pack (its chosen version's `requires.packs`, then each
`requires.platforms` entry not provided), appending a pack after its needs, skipping installed ones and ones already in
the set. `packsForRom` gathers every fitting entry's rules into one `matchRules` call per entry (the reader's reads are
cached by `matchRules` per call; pass one caching reader, `cachingReader(reader)`, across entries so the head is read
once for the whole index: add `cachingReader` to `matchRom.ts` with a test that two calls read the head once).

- [ ] **Step 3: Run** `pnpm test packs/resolve`: pass. **Commit** `packs: resolve a ROM, a pack's set and a project's
missing packs against the index`.

### Task 5: the context, the set's text and `downloadSet`

**Files:**
- Create: `src/packs/resolve/context.ts`, `src/packs/resolve/setText.ts`, `src/packs/index/downloadSet.ts`,
  `test/packs/download-set.test.ts`

- [ ] **Step 1: `context.ts`:**

```ts
/** The resolver's view of this process: its pack platform, the platforms registered now and the installed packs. */
export function resolveContext(): ResolveContext; // packHostInfo, registeredPlatforms, installedVersions(packListing().rows)
```

No test of its own (it reads globals); the CLI cases cover it.

- [ ] **Step 2: `setText.ts`:**

```ts
/** A set as lines: one per member, `<id> <version>  <license>  <source>`, columns padded; a refusal or a choice as one
 *  line each (`cannot install: <reason>`; `<platform> is provided by <a> and <b>; install one of them first: retroplug-cli pack install <a>`). */
export function setLines(answer: SetAnswer): string[];
```

Its cases go in `resolve.test.ts`: two members padded to the longer id and version; a refusal; a choice.

- [ ] **Step 3: Failing `download-set` tests**, with `downloadPack`'s `install` seam and a served index (as
`download-pack.test.ts` does: `serveFiles`, the stubbed `__rp_packHost`):
  - two members: both downloaded and installed in order; the test fetches the index once with `fetchIndex`, passes it as
    `opts.index`, and the server's hit count for `/index.json` is still 1 after both members;
  - the first refused: `{ installed: [], refused: "<the refusal>" }`, the second never requested;
  - the first installs but its load is refused (`takesEffect: "now"`, `load: { refused: "x" }`): `{ installed: [first],
    refused: "console 1.0.0 is installed, and did not load: x" }`, the second never requested;
  - an aborted signal before the second: the second never requested, `refused` is the download's cancellation text.

- [ ] **Step 4: Implement:**

```ts
export async function downloadSet(members: readonly SetMember[], opts: Parameters<typeof downloadPack>[2] & {
  readonly index: PackIndex;
  readonly onMember?: (member: SetMember, i: number) => void;
}): Promise<{ readonly installed: readonly InstallPackResult[]; readonly refused?: string }>;
```

- [ ] **Step 5: Run** `pnpm test packs/`, `pnpm typecheck`: exit 0. **Commit** `packs: install a resolved set in order`.

### Task 6: the systems store's unopened ROM and the hint

**Files:**
- Modify: `src/systemsStore.ts` (`adopt` :1596-1598, the build at :1768-1770, `addSystem` :697)
- Create: `src/packs/resolve/romHint.ts`, `test/packs/rom-hint.test.ts`
- Modify: `cli/session.ts` (`runSession` :39-66)

- [ ] **Step 1: The store.** A private `lastUnopened: string | undefined`, set where `classifyRom` answers `"unknown"`
in both places when `this.backend.readFilePrefix(romPath, 1)` returns at least one byte (a file that exists but no
detector reads), cleared when either path goes on to build; `unopenedRom(): string | undefined` returns it. A test in
the existing systems-store test file the pure tier has (find it: `test/**/systems*.test.ts`): `addSystem` on a 16-byte
file of zeros named `x.zzz` returns null and `unopenedRom()` is its path; on a missing file, `unopenedRom()` stays
undefined; a successful `addSystem` after it clears it.

- [ ] **Step 2: Failing `rom-hint` tests**, each with a scratch cache and a signed index written into the cache through
`fetchIndex` from a `file://` fixture (as `fetch-index.test.ts` does), then the hint read with `romPackHint(path, {
keys })`, which never fetches:
  - a fixture ROM a cached index's console rule matches: `` `Console fixture can open it: retroplug-cli pack install
    console` ``;
  - a ROM only a cart rule matches: `Console fixture cart can open it: retroplug-cli pack install cart`;
  - no cached index: `no installed pack opens x.rpfix; retroplug-cli pack for-rom x.rpfix looks it up in the pack
    index`;
  - a cached index with no match: `no installed pack opens x.rpfix, and the cached pack index has none that does`;
  - a server that counts requests sees none.

- [ ] **Step 3: Implement** `romPackHint(path: string, opts?: IndexOptions): Promise<string>`: `readCachedIndex(opts)`,
`resolveContext()`, `packsForRom` with a `fileRangeReader` (closed in a `finally`); the first cart match's set, else the
first console match's, names the pack (`<name> can open it: retroplug-cli pack install <id>`). It never rejects (an
error is the no-index line). The file name in the lines is the path as given.

- [ ] **Step 4: `runSession`.** Hold the booted session in a `let session: Session | undefined`; `fail` becomes:

```ts
const fail = async (e: unknown): Promise<void> => {
  const err = e as Error;
  console.error(`ERROR: ${err?.message ?? e}`);
  const rom = session?.project.systems.unopenedRom();
  if (rom !== undefined) {
    const hint = await Promise.race([romPackHint(rom), new Promise<undefined>((r) => setTimeout(() => r(undefined), 2000))]);
    if (hint) console.error(hint);
  }
  tjs.exit(1);
};
```

and the two callers `void fail(e)`. The same in `runLongSession`'s failure paths (:93, :100) if they hold a session.
Leave the error text itself unchanged (tests and consumers grep it).

- [ ] **Step 5: Run** `pnpm test packs/` and the systems-store file, `pnpm typecheck`, `pnpm check:boundaries`: exit 0.
**Commit** `packs: a session that cannot open a ROM names the pack that would`.

### Task 7: the CLI's `for-rom`, the set install and `--yes`

**Files:**
- Modify: `cli/sessions/pack.ts` (`PackArgs` :34-40, `USAGE` :42-44, `parsePackArgs` :51-81, `HELP` :271-300, `run`
  :409-450), `test/cli/pack-tool.test.ts`, `test/cli/recorded-help.json` (the `pack` help)

- [ ] **Step 1: Failing parser tests:** `parsePackArgs(["for-rom", "a.nes"])` is `{ verb: "for-rom", file: "a.nes" }`;
`["for-rom"]` and `["for-rom", "a", "b"]` throw `pack for-rom: expected one ROM file`; `["install", "x", "--yes"]`
and `["install", "--yes", "x"]` are `{ verb: "install", arg: "x", yes: true }`; `["install", "x"]` stays `{ verb:
"install", arg: "x" }` (`yes` is set only when true, so the existing
cases at `pack-tool.test.ts:14,23` hold);
`["install", "x", "--no"]` throws `pack install: unknown option --no`; `-y` is `--yes`.

- [ ] **Step 2: Implement.**
  - `for-rom`: under `networked("pack for-rom", ...)`: `fetchIndex()` (the offline note as `search` prints it);
    `classifyRom(backend, file)` through the session's backend: when it is not `"unknown"`, print `<file> opens now as
    <platform label>` first; then `packsForRom` over a `fileRangeReader`. Cart matches first (the design's
    section 5: a cart pack's set carries its console's pack, so it leads), each `<id> matches <file> as its cart`, then
    `setLines(set)` indented two spaces, then `  install: retroplug-cli pack install <id>` (left out for a refusal or a
    choice); then each console match, `<id> opens <file> as <platform>`, then the same. With no match:
    `no pack in the index opens <file>` (when it opens now, `and no pack in the index adds to it`). Exit 0; a refused
    index exits 1 as `search` does. A file that cannot be read exits 1 with `pack for-rom: could not read <file>:
    <reason>`.
  - `install <id>`: before `downloadPack`, `installSet(fetched.index, resolveContext(), id, version)`: a refusal throws
    `pack install: <reason>`; a choice throws `pack install: ` and `setLines`'s choice line; a set of one (the asked
    pack) installs as today; a longer set prints
    `installing <id> needs:` and `setLines` to stdout, then without `--yes` asks or refuses (Decisions), then
    `downloadSet` with `onMember` printing `downloading <id> <version>...` to stderr and each member's `installLines`;
    a refusal after some installed prints them and throws `pack install: <refusal> (<a> <v> stayed installed)`.
    The index is fetched once (`fetchIndex()`), and both `installSet` and `downloadSet` use it.
  - The terminal prompt writes the question to stdout without a newline, reads stdin to the first newline (or end of
    input), and treats `y` or `yes` (any case, trimmed) as yes.
  - `HELP` gains `retroplug-cli pack for-rom <file>` and `pack install <file.rppack|id[@version]> [--yes]`, with:
    `for-rom   the packs in the index that open the file (its console's pack) or add to it (a cart pack), and what
    installing each takes`, and to `install`: `A pack that needs others (a cart pack needing its console's) lists
    them all with their licences and asks first; --yes installs them without asking.`
  - `USAGE` (:42-44) names `for-rom` too. Edit the `pack` entry's `help` in `recorded-help.json` by hand: it has no
    re-record switch (`test/cli/cli.test.ts:50-61` compares it as written). `recorded-index.json` changes only if
    the summary line does.

- [ ] **Step 3: Run** `pnpm test cli/pack-tool` and the recorded-help test, `pnpm typecheck`: exit 0. **Commit**
`cli: pack for-rom, and pack install installs a pack's whole set`.

### Task 8: the halves tool checks a pack's rules, and the SDK carries the grammar

**Files:**
- Modify: `tools/build-pack-halves.mjs` (where it writes `pack.json`), `cmake/sdk/stage-sdk.cmake` (:53)
- Modify: `packages/native/test/packs/console-fixture/pack.json`,
  `packages/native/test/packs/console-fixture/cart/pack.json`

- [ ] **Step 1: The fixture rules.** `consolefix`'s `pack.json` gains `"romRules": [{ "platform": "fixture",
"extensions": [".rpfix"], "bytes": [{ "at": 0, "hex": "525046581a" }] }]`; `consolefix-cart`'s gains `"romRules":
[{ "extensions": [".rpfix"], "find": { "text": "CARTFIX", "within": [8, 16] } }]`.

- [ ] **Step 2: The check.** In `build-pack-halves.mjs`, before it writes `pack.json`: load the grammar once with

```js
const romRulesUrl = new URL("../packages/retroplug/src/packs/resolve/romRules.ts", import.meta.url);
const { code } = esbuild.transformSync(readFileSync(romRulesUrl, "utf8"), { loader: "ts", format: "esm" });
const { romRulesProblems } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
```

and when the template has `romRules`, fail the build (the tool's usual error path and exit code) with `<pack id>:
pack.json's romRules: <problem>` per problem, against the template's `provides.platforms`. Check that the written
`pack.json` carries `romRules` through unchanged (the tool writes "the template's members"; confirm, and add it if a
member list filters it out).

- [ ] **Step 3: The SDK.** `stage-sdk.cmake` copies `packages/retroplug/src/packs/resolve/romRules.ts` to the same
relative path in the SDK folder, so the staged halves tool finds it; follow how the file's line 53 copies the tool's
other inputs. Check `RetroPlugSDKConfig.cmake` needs nothing more.

- [ ] **Step 4: The tool's cases.** In `test/script/build-pack-halves.test.ts`, which already runs the tool on scratch
templates and has refusal cases (the inserts one at :585): a template with `"romRules": [{ "extensions": ["nes"] }]`
is refused with `<id>: pack.json's romRules: romRules[0].extensions[0]: must be a dot and 1 to 8 of a-z and 0-9`; a
template with a good rule writes a `pack.json` whose `romRules` equal the template's. Add `romRules.ts` to the halves
command's `DEPENDS` (`cmake/packs.cmake:220-227`, beside `contracts.mjs`), so editing the grammar rebuilds the packs.

- [ ] **Step 5: Run** `node scripts/cmake-build.js retroplug-consolefix-pack retroplug-consolefix-cart-pack`, then
confirm `build/packs/consolefix/1.0.0/pack.json` and `consolefix-cart`'s carry `romRules`; `pnpm test:native` (the
consolefix packs load with the new member): exit 0. **Commit** `packs: a pack's build checks its ROM rules; the
fixture packs declare theirs`.

### Task 9: the CLI's end-to-end cases

**Files:**
- Modify: `tools/fixtures/pack-index/make-index.js`, `tools/run-cli-ts-tests.sh` (a section 10c inside 10b's lifetime:
  before `unset RETROPLUG_PACK_INDEX_KEY` and `kill "$SRV"` at :1210-1214, which end 10b's key and server), the root
  `package.json` (`test:cli-ts` and `test:cli-ts:packs` build `retroplug-consolefix-cart-pack`)

- [ ] **Step 1: `make-index.js`:** for each `<archive>`, when `<archive>.pack.json` exists, copy its
`provides.platforms`, `requires.platforms`, `requires.packs` and `romRules` into the version (absent stays absent);
the header comment says so. The entry's `name` stays the id unless that file has a `name`, which it then takes (the
hint text names the pack).

- [ ] **Step 2: The cases** (10c), on fresh roots with the 10b helpers (`fresh`, `pki`, `mkindex`, the same server):
  - archives: `mkpack "$PACKS/consolefix/1.0.0" "$AR/consolefix-1.0.0.rppack"`, the same for `consolefix-cart`, each
    with its `pack.json` copied to `<archive>.pack.json`; an index `idx5c` over both;
  - ROMs written with `printf`: `cart.rpfix` (`RPFX\032\001\000\000CARTFIX `) and `tone.rpfix` (the fixture's own
    `roms/tone.rpfix`), and `x.zzz` (16 zero bytes);
  - `pack for-rom cart.rpfix`: exit 0, lines `consolefix opens .../cart.rpfix as fixture`, `consolefix-cart matches
    .../cart.rpfix as its cart`, and `install: retroplug-cli pack install consolefix-cart`;
  - `pack for-rom x.zzz`: exit 0, `no pack in the index opens`;
  - `pack install consolefix-cart` with stdin from `/dev/null`: exit 1, `needs more packs; run again with --yes`, the
    data root's `find | sort` unchanged, the snapshot taken after a first `pki pack list` (the first launch writes the
    root's lock file; 10b's `refused()` does the same at :1162-1163);
  - the order: in `pack for-rom cart.rpfix`'s output the `consolefix-cart matches` line comes before `consolefix opens`;
  - `pack install consolefix-cart --yes`: exit 0, `consolefix 1.0.0 installed` before `consolefix-cart 1.0.0
    installed`, both `loaded`; `pack list` shows both `loaded`;
  - then `pack for-rom cart.rpfix`: `opens now as Fixture Console` and no match lines (both installed);
  - the hint: on a fresh root with `idx5c` cached by a `pack search`, `RETROPLUG_PACK_INDEX="$AR/idx5c/index.json" pki
    run "$TMP/hint-session.ts"` (through `pki`, so the root is the fresh one: in `--packs` mode the script-wide root
    already has consolefix installed and `cart.rpfix` would open; and the same `RETROPLUG_PACK_INDEX`, so the cache read
    allows the local URLs) where the session is `import { runSession } from "retroplug-cli"; runSession((s) => { if
    (s.project.systems.addSystem(<cart.rpfix>) == null) throw new Error("could not load ROM"); });` written under
    `$TMP`, exits 1 with `ERROR:` and then `Console fixture cart can open it: retroplug-cli pack install
    consolefix-cart`; with no cached index, the `pack for-rom` line;
  - Linux only (`uname -s` is `Linux` and `script` exists): `printf 'y\n' | script -qec "RETROPLUG_PACKS_DIR=...
    RETROPLUG_PACKS_CACHE_DIR=... RETROPLUG_PACK_PATH=
    RETROPLUG_NO_BUNDLED_PACKS=1 RETROPLUG_PACK_INDEX=... RETROPLUG_PACK_INDEX_KEY=... '$CLI' pack install
    consolefix-cart" /dev/null` (the env written out: `script -c` runs a new shell, which has no `pki`) installs both
    (the terminal prompt answered yes); with `n`, exit 1 and nothing
    installed.

- [ ] **Step 3: Run** `pnpm test:cli-ts`: exit 0, the new `ok` lines present. **Commit** `test: pack for-rom, a set
install and the could-not-load hint end to end`.

### Task 10: the index repo

**Files:** `/workspaces/retroplug-packs`, on a new local branch `rom-rules` from `main` (`610bdc0`). Not pushed.

- [ ] **Step 1: Tests first.**
  - `test/fixtures/rom-rules-cases.json`: a byte copy of RetroPlug's `tools/fixtures/rom-rules/cases.json`.
  - `test/rom-rules.test.mjs`: the same assertions as RetroPlug's `rom-rules.test.ts` for the strict half (every good
    rule passes, each bad one gives exactly its problem, 33 rules, a non-array).
  - `test/format.test.mjs`: an entry whose version carries good `provides`, `requires` and `romRules` passes; each
    malformed (`provides: []`, `provides: { platforms: ["Bad"] }`, `provides: { platforms: [], nodeTypes: [] }` (an
    unknown key is refused here: the repo is strict), `requires: { packs: [1] }`, a bad rule) fails with its path; a
    console rule naming a platform its own `provides.platforms` lacks fails.
  - `test/check.test.mjs`: a new version whose fields equal its archive's `pack.json` passes; one whose `romRules`
    differ fails with `versions <v> archives.<platform>: romRules differ from the archive's pack.json`; one whose
    `requires.platforms` differ, the same for `requires`; one whose archive declares rules the entry omits fails; an
    archive and entry both without the fields pass.
  - `fields.mjs <archive>` prints `{ "provides": ..., "requires": ..., "romRules": ... }` for an archive with them,
    and `{}` for one without.

- [ ] **Step 2: Implement** `tools/lib/romRules.mjs` (the strict functions of `romRules.ts`, in JavaScript, its header
naming RetroPlug's file as the other copy), the format's new keys (`unknownKeys` for a version gains `provides`,
`requires`, `romRules`), the check's comparison in `checkArchive` (from the archive's `pack.json`: `provides.platforms`,
`requires.platforms`, `requires.packs`, `romRules`, each absent as empty), and `tools/fields.mjs`.

- [ ] **Step 3: Docs.** `README.md`: the three fields, that they equal the archive's `pack.json`, `node tools/fields.mjs
<archive>` to produce them, and an example version with them. `AGENTS.md`: the rule grammar is RetroPlug's
`src/packs/resolve/romRules.ts` too, with one case file in both repos; change them together.

- [ ] **Step 4: Run** `npm test`: exit 0. Commit on `rom-rules` (`index: versions carry provides, requires and ROM
rules, equal to the archive's pack.json`); record the commit in `.superpowers/part5/index-repo.txt`.

### Task 11: docs and Gate A

**Files:** `spec/02-native-host.md` (`pack.json`'s `romRules`), `spec/06-build-test.md` (the index's fields and check,
the halves tool's rule check, the shared case file, the new tests), `spec/09-cli-debugging.md` (`pack for-rom`,
`--yes`, the hint), `spec/07-remaining-work.md` (5a built; the open items below; and M4a's open question "should a live
load wait
for a platform's pack?" rewritten: answered for installs made as a set, still open for a single install), the loading
design's road and
`docs/downloadable-packs-part5-design.md` (status: 5a built, and any place the build differs).

- [ ] **Step 1:** Write them. Docs and comments wrap at 120 columns, no em dashes, no "step N".
- [ ] **Step 2: Commit** `docs: part 5a is built: ROM rules, the index's fields, the resolver and the CLI`.
- [ ] **Step 3: The local verify set**, each command's exit code in `.superpowers/part5/gate-a-local.txt`:
`./build.sh`, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm test`, `pnpm test:native`, `pnpm test:native:packs`,
`pnpm test:plugin`, `pnpm test:ui`, `pnpm test:ui:packs`, `pnpm test:cli-ts`, `pnpm test:cli-ts:packs`, and `npm test`
in the index repo. All exit 0.
- [ ] **Step 4: Push** `feature/modularize` only once the user has said yes, watch `build.yml` in the background, and
record the run and each job's conclusion in `.superpowers/part5/gate-a-ci.txt`. A failure is diagnosed and fixed, never
re-run away without a reason.

## Open questions this plan leaves (to spec/07 when found true)

- The rule grammar is written twice (`romRules.ts`, the index repo's `romRules.mjs`), held together by one case file
  copied into both repos; a change to one without the other passes each repo's own tests until the copies differ.
- A pack with no TS halves never runs the halves tool, so its build does not check its rules; the index repo's check
  still does.
- A rule matches what a pack declares, not what its detectors do: a pack's rules can disagree with its consoles half
  (5c's Mesen test holds Mesen's to agree).
- The terminal prompt is proven on Linux only (`script`); macOS and Windows terminals are untested.
- `pack for-rom` lists a console match only for a platform not provided; a ROM some installed pack opens wrongly (a
  detector misfire) gets no offer.
- The hint names one pack (the first cart match, else the first console match); a ROM two packs match names the first.
- The hint's wait (2 s at most) counts against the bounded pump's 10 s backstop (`cli/main.cpp:409-416`): a session
  failing near the deadline may also print "session did not complete".
- `retroplug-cli render` loads its ROM in an engine job's own store (`cli/sessions/render.ts:44`,
  `src/render/render.ts:258`), so its "could not load ROM" gets no hint; spec/09 must not say every one does.
