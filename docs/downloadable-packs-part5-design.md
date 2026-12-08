# Downloadable packs, part 5: resolution

**Status (2026-12-09):** 5a is built ([its plan](downloadable-packs-part5a-plan.md)), and so are 5b ([its
plan](downloadable-packs-part5b-plan.md)) and 5c ([its plan](downloadable-packs-part5c-plan.md)). Where the build
differs from the text below, the section says so.

Part 5 of [the loading design](downloadable-packs-loading-design.md)'s road: RetroPlug finding the pack a file needs.
A ROM that no installed pack opens, a project naming packs that are not installed and a pack that needs another pack's
platform each lead to one offer: the packs to install, each with its licence and source, installed in order on one
confirm. Part 4 built the signed index and the installer behind it ([its design](downloadable-packs-part4-design.md));
this part gives the index the data to answer "which pack?" and puts the offer where the need is met. It is built in
three milestones: 5a (the data, the resolver, the CLI and the index repo's tools, against a test index), 5b (the
offers in the UI) and 5c (going live: Mesen republished with its rules, its index entry and the live proof).

## Where things stand (2026-12-08, after part 4)

- **A ROM no installed pack opens fails silently in the UI.** `classifyRom` (`src/consoles.ts`) answers `"unknown"`;
  the open dialog's filter lists only registered platforms' extensions, so a `.nes` with no Mesen is not offered;
  Load... drops the error (`menuDefs.ts`, "cancelled / error: nothing to apply"), Add and Replace discard theirs, a
  drop is ignored (`App.tsx`, `case "ignore"`), and `openRom` ignores a null `loadRom`. The CLI's sessions say
  `could not load ROM: <path>`. Nothing names a pack for a fresh ROM.
- **The Missing Packs notice** (`ui/app/projectModals.ts`, over `missingPacksOf` in `src/packs/needs.ts`) knows a
  pack's id only from the project's saved `provenance`; a file saved before M3 says "Needs a pack for the platform
  nes". Its one action is Install from File....
- **`provides` and `requires`** are parsed from `pack.json` natively (`PackManifest`) and handed to TS (`PackInfo`).
  A launch orders packs by them (`PackTable::loadAll`); a live load sees only what it has loaded, so a cart pack
  installed before the console pack it needs installs and is refused ("it requires the platform nes, which no loaded
  console provides").
- **The index carries no resolution data.** An entry is `id`, `name`, `description`, `license`, `source` and
  `versions` (`version`, `apiLevel`, `archives`); the index repo's format tool refuses any other key, and its check
  reads an archive's `pack.json` for `id`, `version`, `apiLevel` and the native library only.
- **Nothing installs a dependency.** `downloadPack` installs the one pack it is given.
- **`pack.json` is open to new members**: native ignores an unknown top-level member, so a field added at the same API
  level loads on every RetroPlug at that level.

## Decisions (the user's, 2026-12-08)

| Question | Decision |
|---|---|
| Whether resolution goes online | The cached index answers at once, with no network. With no cached answer the offer shows **Look Up Online...**, which fetches only when pressed. Part 4's rule stands: the index is fetched by a pack command, the Available browser's Check Now, the opt-in launch check or now this button |
| A pack needing a platform no installed pack provides | The provider is resolved from the index and one confirm lists the whole set, each pack with its licence and source; Install installs them all, providers first. The CLI prints the set and asks, and takes `--yes` |
| A ROM that opens but matches a cart pack | A quiet, dismissible hint after it opens ("the risa pack adds..."), with Install... and Don't Suggest for This ROM. It never blocks and never fetches |
| Where the rules live | Declarative rules in the pack's `pack.json`, carried per version by the index, which checks them against the archive. Nothing from the index runs as code |

Rejected: detector code shipped in the index (it runs a pack's code before the user chose to install it) and
platform-only resolution by extension (it cannot find a cart pack, which the hint needs).

## 1. The data

**`pack.json` gains `romRules`**, a list of rules:

```json
"romRules": [
  { "platform": "nes", "extensions": [".nes"], "bytes": [{ "at": 0, "hex": "4e45531a" }] },
  { "extensions": [".nes"], "find": { "text": "RISA V", "within": [16, 1048592] } }
]
```

- A rule matches a file when its extension is one of `extensions` (compared lowercase) and every test passes: each
  `bytes` entry's `hex` equals the file's bytes at `at`, and a `find`'s `text` (ASCII) or `hex` occurs inside the
  half-open byte range `within`.
- **A console rule** names a `platform`, which must be one of the pack's `provides.platforms`: the file is that
  platform's. **A cart rule** has no `platform`: the file is this pack's cart, and the pack's `requires.platforms` say
  which console runs it.
- **Bounds**: at most 32 rules per pack, 8 extensions and 8 `bytes` tests per rule, a `hex` of at most 64 bytes, a
  `find` of at most 64 bytes, a `bytes` test's `at` inside the first 64 KiB, and a `within` ending at most 1 MiB past
  its start and at most 64 MiB into the file. So a match never reads more than the first 64 KiB plus one 1 MiB window
  per `find` rule.
- **The pack's build checks its rules** (the schema and the bounds, and a console rule's platform among `provides`),
  so a pack cannot ship rules the index would refuse. Native loads ignore the field. *Built:* the halves tool does it,
  before it bundles, so a pack with no TS halves is checked only by the index repo. A rule's keys are exactly those
  above (an unknown key is a problem), and the good rules and every bad one with its problem text are a shared file,
  `tools/fixtures/rom-rules/cases.json`, copied byte for byte into the index repo.

**The index carries, per version**, `provides` (`platforms` only), `requires` (`platforms`, `packs`) and `romRules`,
copied from that version's `pack.json`. They are per version because a pack's needs change between versions.

- **Schema stays 1**: the fields are additive and a client ignores fields it does not know, so part 4's RetroPlugs
  read an index carrying them. Absent fields read as empty.
- **The index repo's format tool** accepts the three fields with the same schema and bounds, and **its check**
  requires each new version's fields to equal its archive's `pack.json` exactly on every platform the version lists
  (absent equals empty), so an entry cannot claim what its pack does not.
- **The client** (`indexFormat.ts`) parses the fields. A malformed rule is dropped with the rest of the entry kept,
  since an index from a newer repo may carry a rule shape this client does not know; a malformed `provides` or
  `requires` drops the version, since a wrong dependency would install a set that does not load. *Built:* the index
  repo's check also refuses an archive whose `romRules` is malformed, and its format tool refuses a duplicate id
  inside `provides` or `requires`; `tools/fields.mjs` prints the fields to paste.
- **Trust is unchanged**: the fields are read only from a verified index.

**Mesen gains rules** for its four platforms: the NES by `.nes` and the iNES magic, the SMS and Game Gear by `.sms` and
`.gg` with the `TMR SEGA` header where present, the GBA by `.gba` and its fixed header byte. A test in the Mesen repo
holds the rules to agree with its consoles half's own detectors on its fixture ROMs: each fixture the detectors place on
a platform matches that platform's rule. Mesen publishes 0.1.1 with them (5c). *Built:* the GBA rule tests the 32 logo
bytes at 0x04 (the detector's own test), not 0x96 at 0xB2; the SMS and Game Gear rules are their extensions alone (a
rule cannot read the region nibble, and both platforms open a headerless file by extension); and the SDK exports the
matcher, so Mesen's test runs the offers' own code.

## 2. The resolver

A pure TS module, `src/packs/resolve/`, with no I/O: it is given a verified index, the installed and loaded packs
(`__rp_packList`), the host's pack platform and its API level, and answers in data the CLI and the UI print.

- **`matchRom(rules, path, read)`** runs one pack's rules against a file through a bounded reader and says which
  matched. *Built:* the reader is `fileRangeReader` (opened on its first read, closed by the caller) and
  `cachingReader` shares one head across packs.
- **`packsForRom(path, read)`** answers two lists:
  - **console matches**: packs whose console rule matches and whose platform no loaded pack provides. They are the
    offer when the ROM cannot open.
  - **cart matches**: packs not installed whose cart rule matches. They are the hint when it opens, and lead the offer
    when it cannot.
- **`installSet(id, want?)`** is the pack and what it needs, ordered providers first:
  - each `requires.platforms` entry no loaded or installed pack provides resolves to the index pack providing it; when
    two do, the answer is a choice the caller shows;
  - each `requires.packs` id not installed resolves by id;
  - each member's version is `chooseVersion`'s for this host;
  - a cycle, a platform no index pack provides, or a member with no fitting version makes the set unfit, with the
    reason. *Built:* the reasons are `requires itself`, a cycle's path, `<cart> needs <lib>, and the index has no pack
    named <lib>`, an unfit provider's own reason, and `update <provider> first` for a stale installed provider; a pack
    the host refused natively does not count as installed. The built names are `matchRules`,
  `installSet(index, ctx, id, want?, opts?)` and `packsForRom(index, ctx, path, reader)`; a refused installed pack
  (any kind of refusal) provides nothing and is not installed again at the same version (the answer's `installedAsked`
  names the asked pack left out, and `<id> <v> is installed already` answers a set with nothing left).
- **`missingPackOffers(missingPacks)`** finds each Missing Packs entry in the index: by the provenance id, or, for a
  file that names only a platform (saved before M3), by `provides.platforms`.

**Installing a set** runs `downloadPack` for each member in order. Each member loads live as it installs, and the
providers go first, so a cart pack's live load finds its platform loaded (which answers spec/07's question of a live
load waiting for a platform's pack, for installs made as a set). A member's refusal stops the rest and is reported
with the members already installed. *Built:* `downloadSet` calls `onInstalled` as each member lands, and a member whose
live load was refused stops the rest.

## 3. The offers in the UI (5b)

Every offer is the same shape: the cached index's answer, or **Look Up Online...** when nothing is cached or the cache
has no answer (it fetches, then shows the answer); then a confirm listing the set, one row per pack with its name,
version, licence and source; then **Install**, which shows progress as Available's downloads do and answers with the
install notice.

- **The Missing Packs notice** gains an Install row for each missing pack the index has, beside Install from File....
  The placeholders come alive through M3's live load.
- **A ROM nothing opens** stops failing silently, from Load..., Add, Replace, a drop and the open dialog: "No installed
  pack opens game.nes" with the offer (Mesen 0.1.1, GPL-3.0-only), or "No pack in the index opens this file" when
  the index has none. After an install the action that was refused runs again, so the ROM opens. The open dialog's
  filter adds the extensions of the cached index's console rules.
- **The cart hint**: a cart match in the cached index for a ROM that is open is a row in that system's own menu, by the
  user's choice and not a notice: **Suggested Pack: <name>**, above Exit, holding the set's rows, Install... and
  **Don't Suggest for This ROM**, which records the ROM's SHA-256 in `config.json`'s `packs.dismissedHints` (at most
  256 entries, the oldest dropped). The field is additive, so no migration. *Built* as that row; the ROM is hashed
  only when a cart rule matches.
- **Settings > Available**: Install goes through the confirm when the set holds more than the one pack; a pack that
  needs nothing installs as it does today.

The plugin shows the same offers in its editor; an editor-less instance shows none.

## 4. The CLI (5a)

- **`pack for-rom <file>`** prints the console and cart matches, each with its install set and licences, or that no
  pack in the index opens the file. Like the other pack verbs it uses the cached index or fetches one.
- **`pack install <id>`** resolves the set. When it holds more than the one pack, it prints the set with licences and
  asks y/N on a terminal; off a terminal it needs `--yes`, or it refuses and prints the set. `pack install <file>` is
  unchanged.
- **A session's "could not load ROM"** adds the cached index's answer (`Mesen can open it: retroplug-cli pack install
  mesen`); it never fetches. *Built:* in `runSession` and `runLongSession`, from `SystemsStore.unopenedRom()`, waiting
  2 s at most; `retroplug-cli render` gets none (its ROM loads in an engine job's own store). `pack install <id>` takes
  `--yes` or `-y`, which is refused for a file, and asks on a terminal.

## 5. Errors

- A rule the index or the pack's build would refuse never reaches a match; the matcher reads only within the bounds.
- **Ambiguity is shown, not guessed**: two packs providing one platform are a choice, two cart matches are both
  listed, and a ROM matching both a console rule and a cart rule while it cannot open lists the cart pack's set (which
  carries the console pack) first and the console pack alone second.
- **No unasked network**: the GUI fetches only from Look Up Online..., Check Now, an Install or the opt-in launch check;
  the CLI only for a pack verb.
- A set whose member is refused after earlier members installed leaves those installed and loaded, and says so.

## 6. Tests

- **The resolver**: pure tests against fixture indexes: console and cart matches, a set two levels deep, a choice
  between two providers, a cycle, an unfit member, a platform-only need, the `find` bound, and a malformed rule
  dropped with its entry kept.
- **The CLI**: in `tools/run-cli-ts-tests.sh`'s pack section against the local fixture server: `pack for-rom`,
  `pack install <cart>` pulling in its provider with `--yes` and refusing without it off a terminal, and a session's
  hint line.
- **The UI tier**: the Missing Packs offer installs a set and the placeholders come alive; an unknown ROM's offer
  installs and then the ROM opens; the cart hint shows, is dismissed and stays dismissed; Look Up Online... fetches;
  Available's confirm appears for a set.
- **The index repo**: fixtures for fields that differ from the archive's `pack.json` and for malformed rules.
- **Mesen**: its rules agree with its detectors on its fixture ROMs.
- **Live**: `pack-index-live.yml` adds `pack for-rom` on a fixture `.nes` and expects Mesen.

## 7. Going live (5c)

Mesen 0.1.1 with its rules is tagged and released from its repo; its index entry gains the version with the three
fields, as a pull request the user merges; the live workflow moves to 0.1.1 and runs `pack for-rom`. *Built:* as
planned, with the differences in section 1; Mesen's SDK pin moved to `ad015c894`, the commit that exports the matcher,
and the live workflow's `pack for-rom` check runs before the install, on Mesen's own `bliptoaster.nes`.

## 8. Docs

spec/02 (`romRules`), spec/03 (the offers), spec/06 (the index's fields and the check), spec/09 (`pack for-rom`,
`--yes`), spec/07 (part 5's open items as they are found) and the loading design's road.
