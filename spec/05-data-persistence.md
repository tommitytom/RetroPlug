# 05 — Data & Persistence

How RetroPlug turns a live session into bytes on disk and back:
the project model and the `.rplg` file, the plugin's DAW state chunk, the three
per-user config files, the persistence policy (version stamps + raw-JSON
migrations), the LSDj `.sav` codec, and the SRAM auto-save policy.

This doc is the concrete expression of the thesis (see
[01-architecture.md](01-architecture.md)): **TypeScript owns the framing —
the model, the JSON shape, path resolution, version policy — and native owns
only the bytes: compression (zip/unzip) and file I/O.** Native never decides what
a project *is*; it slurps resolved paths and compresses byte buffers TS hands it.
(The LSDj `.sav` codec was the one exception; it is now pure TS too — see below.)

## The project model

TS is the single source of truth for the project. It **builds** the config from
the live systems + settings, **serializes** it (rebasing asset paths portable),
and **parses** it back. The model lives in
[projectConfig.ts](../packages/retroplug/src/projectConfig.ts).

| Type | Fields | Notes |
|---|---|---|
| `ProjectConfig` | `schemaVersion: string`, `name?`, `settings`, `systems[]` | The root; `schemaVersion` is a *string* (`"1"`) for historical reasons. `name` is present ONLY when the user named the project (`Project` > `Name`); the display name a nameless project shows is derived from its systems at runtime and never written (see [03-ts-layer.md](03-ts-layer.md)) |
| `ProjectSettings` | `layout`, `midiRouting`, `audioRouting` (string enums; `layout`/`audioRouting` in [settingsEnums.ts](../packages/retroplug/src/settingsEnums.ts), `midiRouting` in [@retroplug/core's midiRouting.ts](../packages/core/ts/midiRouting.ts)), `zoom 0-6`, `sections` | Three string enums + a `zoom` magnitude (`0` = inherit the user default) and the package-contributed `sections`, each a block under its own key in the file. Native's numeric enums are recovered at the RPC boundary |
| `SystemThin` | `platform`, `romPath?`, `savPath?`, `savSuffix?`, `embeddedRom?`, `settings?`, `roles?` | One serialized system |

**"Thin"** means the model carries no binary blobs (ROM/SRAM/savestate/kit
bytes are never in the config) and omits any field sitting at its default —
`buildConfig` drops zero-gain, non-overridden savPath, and default settings so a
fresh/uncustomized project stays terse ([projectConfig.ts:290](../packages/retroplug/src/projectConfig.ts#L290)).
`core` is stored since v2; a v1 project's is derived once, by the v1 to v2 migration (`defaultCoreFor`): the core of
the console registered for that platform, `sameboy` for a Game Boy and the claiming pack's for any other (`mesen` for
the Mesen pack's NES and GBA), so a v1 NES project backfills its core only where a pack claiming `nes` is loaded.
Omitted rich fields restore to native
defaults via forward-tolerant reads (below), so a thin file round-trips
faithfully.

## The project file: THIN `.rplg` vs EXPORT `.rplg.zip`

A project comes in two on-disk shapes over **one** config model — a **thin**
`.rplg` (raw JSON) and an **exported** `.rplg.zip` (PKZIP). **Zip-based projects
always use the `.rplg.zip` extension; thin projects use `.rplg`.** Both are driven
by [projectStore.ts](../packages/retroplug/src/projectStore.ts); the
blob key contract is the pure module
[projectBinaries.ts](../packages/retroplug/src/projectBinaries.ts).

| Shape | Extension | On disk | Written by | Contents |
|---|---|---|---|---|
| **THIN** | `.rplg` | raw JSON, paths only | `save(path)` | `project.json` bytes, asset paths rebased **relative** to the file's folder (portable) |
| **EXPORT** | `.rplg.zip` | PKZIP archive | `export(path)` | the same `project.json` + one entry per live system's SRAM/savestate blob |

Blob entries are keyed by config **index**, not id: `systems/{i}/sram` and
`systems/{i}/state` ([projectBinaries.ts:18-19](../packages/retroplug/src/projectBinaries.ts#L18)),
plus `systems/{i}/song` ([projectBinaries.ts:21](../packages/retroplug/src/projectBinaries.ts#L21)) for a
system whose working song lives in work RAM (smsggdj): the live song, or the one a reset is still carrying
across its boot, encoded by `workingSongBlob.ts`. The savestate lags by up to 0.5 s while the battery, the
song and the tracked slot are current, so on load the song is parked to land once the cart is up and the
archive's battery is written over the savestate's own, live, once the engine places the system
(`SystemsStore.writeHeldBatteries`).
The store's `systems()` order matches `buildConfig`'s, so index `i` addresses
both alike. On export, TS gathers each blob through the snapshot read door
(`backend.readState` / `backend.readSram` — see [01-architecture.md](01-architecture.md)),
**frames every entry itself**, and hands the entry list to native's `zip`; native
only deflates (miniz). Import is the inverse: `unzip` → `partitionEntries` splits
`project.json` from a key→bytes blob map, and each blob seeds its system's
emulator at reconstruct time.

**Path portability.** Serialize rebases each `romPath`/`savPath` to a
forward-slash relative path when it sits at/under the file's folder, keeping it
absolute otherwise (no fragile `../` chains); load rebases back to absolute
([projectPaths.ts](../packages/retroplug/src/projectPaths.ts)). Native
supplies only `canonicalize` (`weakly_canonical`) for the realpath-hard
to-relative test.

**Load routing + lifecycle.** The Load / Locate file dialog offers both `*.rplg`
and `*.rplg.zip`; routing is by **extension**, not content — a `.rplg` is always
parsed as thin raw JSON (`loadThin`), a `.rplg.zip` as a PKZIP (`loadZip`)
([projectStore.ts](../packages/retroplug/src/projectStore.ts)). A `.rplg` is
**never** loaded as a zip: if its bytes aren't pure JSON (e.g. a zip masquerading
as `.rplg`, the reverted design) the load returns `{kind:"error"}` rather than
silently coercing to an empty project.
All paths converge on `beginLoad`, which: refuses a newer schema stamp (→
`{kind:"incompatible"}`), absolutizes paths, then runs a blob-aware
missing-files scan. A project with missing assets is held as `pendingLoad` for
`relink(item, newPath)` (which auto-finds folder-mates) before `commit` rebuilds
the systems. The outcome is one of:

```
LoadOutcome = loaded | incompatible | missing | error
```

## Plugin state: DPF getState/setState + autoload

The plugin has no editor-side persistence of its own — get/setState and the
headless autoload hook all bounce to JS project globals, so base64 and `.rplg`
framing happen entirely in TypeScript.

| DPF seam | JS global | Behaviour |
|---|---|---|
| `getState("project")` | `__rp_saveProjectB64()` | export the project as a base64 `.rplg` chunk |
| `setState("project", v)` | `__rp_loadProjectB64(v)` | load an in-memory chunk; **empty string = no-op** (don't wipe a seeded project) |
| `RETROPLUG_AUTOLOAD_PROJECT=path` | `__rp_loadProjectPath(path)` | headless seed (reaper `-renderproject`): load a project FILE from disk via `load()` — a thin `.rplg` or an export `.rplg.zip` |

State is a single `"project"` key, host-readable + host-writable
([PluginDSP.cpp:250](../packages/native/plugin/PluginDSP.cpp#L250)).
The C++ boundary stays **string-only**: base64 is done in JS
([pluginControlPlane.ts](../packages/retroplug/src/pluginControlPlane.ts))
because a DPF state chunk is NUL-terminated UTF-8 while the export archive it
carries is binary PKZIP. `exportBytes()` produces the chunk with paths left **absolute**
(`baseDir=""`) and none of the recents/currentPath/dirty side-effects a host
`save`/`export` has, so `loadBytes` round-trips it with no rebase
([projectStore.ts:616](../packages/retroplug/src/projectStore.ts#L616)).

**State-source decisions.** In a **DAW**, the host chunk is authoritative: the
DAW persists `getState()` in its project and replays it via `setState()` on
reload, so the chunk wins over anything on disk. In the **standalone** (the JACK
build) there is no host chunk, so the plugin starts **empty** unless
`RETROPLUG_AUTOLOAD_PROJECT` seeds it. A standalone that reopens the last-saved
project from disk on launch is *not yet built* (see below).

A DAW chunk keeps a placeholder: `getState` writes the project through the same save path, so a session saved while a
pack is missing carries the placeholder's JSON and entries and replays them when the pack is there
([the persistence policy](#persistence-policy-the-precise-statement)).

## Config models on disk

Three per-user, machine-global files live under `configDir()` (per-OS:
`XDG_CONFIG_HOME`/`~/.config/retroplug`, `%APPDATA%\RetroPlug`, or
`~/Library/Application Support/RetroPlug`; overridable via
`RETROPLUG_USER_CONFIG_DIR` —
[HostRpcService.cpp:23](../packages/native/src/host/rpc/HostRpcService.cpp#L23)).
Each on-disk shape is version-stamped and forward-tolerant, so an older config
still loads (migrated up if needed — see the version-stamp policy below).

| File | Model | Stamp const | Shape |
|---|---|---|---|
| `config.json` | `UserConfig` ([userConfig.ts](../packages/retroplug/src/userConfig.ts)) plus each package's section | `USER_CONFIG_SCHEMA = 3` | `{ schemaVersion, activeKeyboardBindings, activeGamepadBindings, defaultZoom 1-6, sramAutoSave, render, useNativeFileDialogs, packs? }` (`packs` is `{ development: string[], checkUpdatesAtLaunch?, dismissedHints?: string[] }`: Settings > Packs' Development packs, written only while it lists a folder and read by native at an app host's launch, and the SHA-256 hashes of the ROMs whose Suggested Pack row was dismissed, at most 256, the oldest dropped, written only when non-empty), then each package's ROOT-keyed section (`audio`, `controlSurface`, ...) |
| `bindings/<name>.json` | `BindingMap` ([bindingMap.ts](../packages/retroplug/src/bindingMap.ts)) | `BINDINGS_SCHEMA = 1` | `{ schemaVersion, name, keyboard, gamepad, keyboardActions, gamepadActions }` (one profile per file; the `*Actions` sections — Open Menu / Cycle Instances — seed to defaults when missing) |
| `recent.json` | `RecentEntry[]` ([recentList.ts](../packages/retroplug/src/recentList.ts)) | `RECENT_SCHEMA = 2` | `{ schemaVersion, entries: [{ path, name, song? }] }`, most-recent-first, capped at 10. Keyed by path + `song`, so one project holds a row per song it has had loaded. A songless row is the placeholder for a project that has had no song loaded: a song row supersedes it, and a songless add changes nothing once song rows exist, so the two never coexist for one path. `song` is printable ASCII; a persisted row whose song is anything else is skipped on read (the residue of a name read from a cart that had not finished booting). `name` is the project's name as of the last record: its own name when set, else its primary cart's `"<sav.ext> [<rom>]"` identity |

One deliberate rename: the TS layer's `sramAutoSave` field is native's
`sramMirror` key ("mirror" reads from the plugin's side; "auto save" fits both
plugin and standalone). The string enum values (`Off` / `OnProjectSave` /
`Continuous`) still match native's spellings. The three config **stores** and the
`__rp_*` UI seam are documented in [03-ts-layer.md](03-ts-layer.md); this doc
covers only their on-disk shapes.

## The user's roms folder

The one place RetroPlug writes ROM files: `<user data>/roms/<pack id>/`, where From Installed Packs
([spec/03](03-ts-layer.md#the-menu---screensmenu)) copies the ROM a pack carries before it opens the copy, so a project
never points into a pack's folder (an update replaces that). `<user data>` is the parent of the packs data root, so it
is `$XDG_DATA_HOME/retroplug` (`~/.local/share/retroplug`), `~/Library/Application Support/RetroPlug` or
`%LOCALAPPDATA%\RetroPlug`; every test runner points `RETROPLUG_PACKS_DIR` at a scratch folder, so its copies land
beside that and never in the user's. The copy rule
([`packRomCopy.ts`](../packages/retroplug/src/packs/roms/packRomCopy.ts)): the names tried are `<name><ext>`, then
`<name>-<version><ext>`, then `<name>-<version>-2<ext>` up to `-9`; a candidate whose bytes equal the pack's ROM is
used as it is, and only when none does is the first absent name written. A copy is never overwritten, so a project
keeps the ROM it was made with, a newer version's changed ROM lands under a versioned name, and a ROM the user patched
is left alone. Nine taken names refuse the pick. Nothing removes a copy
([spec/07](07-remaining-work.md#pack-rom-copies-are-never-removed)).

## How every root is written

All four JSON roots — the three files above **and** the project config (thin
`.rplg`, the `project.json` inside an export zip, and the DPF state chunk) —
serialize through `stringifyConfig`
([configSchema.ts](../packages/retroplug/src/configSchema.ts)): 2-space indent,
one field per line, trailing newline, with short primitive arrays kept inline
(`"A": ["Z", "z"]` rather than four lines). The files are meant to be read,
hand-edited and diffed. Reads are whitespace-indifferent, so a file written by an
older compact build still loads unchanged, and nothing depends on the exact
bytes (the dirty-check in `userConfigStore` / `recentStore` compares two
serializations, both from this function). RPC payloads — role config, the DSP
system struct, a render spec — are not files and stay compact `JSON.stringify`.

## Persistence policy (the precise statement)

Persistence is TS-owned (native does no version checking — the TS constants are the
single source of truth). Config forward-compat is **versioned migrations on the raw
JSON**, backed by two mechanisms:

1. **Version stamp + refuse-newer / migrate-older.** Every serialized JSON root carries
   a `schemaVersion`, checked on load against a TS constant:

| Root | TS const |
|---|---|
| `.rplg` / DAW chunk | `K_PROJECT = 4` ([projectConfig.ts](../packages/retroplug/src/projectConfig.ts)) |
| `config.json` | `USER_CONFIG_SCHEMA = 3` |
| `bindings/*.json` | `BINDINGS_SCHEMA = 1` |
| `recent.json` | `RECENT_SCHEMA = 2` |

   A file stamped **newer** than the build is **refused** (a format from the future
   can't be safely read); one stamped **older** is **migrated** up (below). Refusal
   differs by root: the project load returns `{kind:"incompatible"}` (the
   project-incompatible modal); config/bindings/recent return `null`/`[]` and the store
   **keeps its previous in-memory value** (also on malformed/non-object files).

   **Refusing to read a newer file is only half of it — the store must also stop
   WRITING that file.** Its "previous in-memory value" is the defaults, so a build that
   merely declines to read a newer root will happily persist its defaults over it at the
   next change, and the file is gone: one Settings press for `config.json`, one rebind
   for a profile, and for `recent.json` about half a second, since `add` runs on the
   song-watch timer. So a **newer** stamp latches that root **read-only** for the
   session and logs one line naming both versions
   ([warnStampedNewer](../packages/retroplug/src/migrate.ts)); the bindings latch is per
   profile name, since profiles are separate files. The project root needs no latch — it
   refuses by never adopting the path, so a refused project is never a write target.

   This is why refusal carries a **reason**
   ([parseVersionedRoot](../packages/retroplug/src/migrate.ts) returns `"newer"` vs
   `"malformed"`) rather than one null: a **malformed** root stays writable on purpose,
   so a corrupted file heals on the next change. Only "from the future" is protected.

2. **Migrations (raw-JSON, latest-schema-only).** Keep only the LATEST zod schema per root, never a per-version copy. On
   a breaking (non-additive) change, bump the root's version constant and add ONE raw `(obj) => obj` step to that root's
   migrations map, keyed by from-version, which sits beside the root's version constant: `PROJECT_MIGRATIONS` in
   [projectConfig.ts](../packages/retroplug/src/projectConfig.ts), `USER_CONFIG_MIGRATIONS` in
   [userConfigSerialization.ts](../packages/retroplug/src/userConfigSerialization.ts), `BINDINGS_MIGRATIONS` and
   `RECENT_MIGRATIONS` in [bindingSerialization.ts](../packages/retroplug/src/bindingSerialization.ts) and
   [recentSerialization.ts](../packages/retroplug/src/recentSerialization.ts)
   ([migrate.ts](../packages/retroplug/src/migrate.ts) holds the machinery they share). On load `migrateRaw` applies the
   ordered chain from the file's stamp up to current, on the RAW object, **before** the (latest) zod schema validates.
   Steps must be idempotent-safe (an unstamped file floors to current). The project **v1→v2** (`PROJECT_MIGRATIONS[1]`)
   backfills each system's `core` from `platform`: the core the v1 writer ran that platform on, from a frozen table
   (`V1_CORES`), so a v1 NES system names its writer's core whether or not a console claims `nes` today and is held as a
   placeholder when no package registers that core, or today's default core for a platform that writer did not know;
   **v2→v3** (`PROJECT_MIGRATIONS[2]`) rewrites the integer enum settings (the project
   `layout`/`midiRouting`/`audioRouting` and the per-system role-config enums
   (`model`/`highpass`/`region`/`channelExportMode`/lsdj `mode`)) to their string values (the label tuples in each
   package's `ts/enums.ts`, plus the project's own in [settingsEnums.ts](../packages/retroplug/src/settingsEnums.ts) and
   [midiRouting.ts](../packages/core/ts/midiRouting.ts)). **v3→v4** (`PROJECT_MIGRATIONS[3]`) renames the two role kinds
   the EverMIDI → BlipToaster rename moved: `evermidi` → `bliptoaster` and `evermidi-assets` → `bliptoaster-assets`.
   Role `kind` is persisted verbatim, so this is the case a rename of any role kind must follow: an exact-match map over
   `systems[].roles[].kind`, leaving each role's `config` untouched (the assets role's `overrides` list is the user's
   kit/font/theme replacements).

**Config sections are the same policy at config.json's root.** A non-core ROOT key of `config.json` is a package's
`ProjectSection` (`definePackage({ configSections })`, [configSections.ts](../packages/retroplug/src/configSections.ts),
the same shape and the same stamp rules as a project section; [sections.ts](../packages/retroplug/src/sections.ts) holds
those rules for both), reached through the generic `config` host group
(`section` / `setSection`). Three rules are config-file-specific and a pack author copying a project section must know
them. (1) **The shell's keys are the shell's**: `CORE_CONFIG_KEYS` is derived from `userConfigSchema`'s shape plus
`schemaVersion`, and the config sections registry's check refuses a contributor of one. (2) **An absent key is not invented**: a
section this product contributes but the file has never carried reads its contributor's defaults, and a write of the
file leaves it absent until `setSection` writes it - which is what lets a pre-section file round-trip byte for byte and
the plugin (which lists no audio package) write a standalone's `audio` block back instead of erasing it (a
pre-F5b PLUGIN build, whose root schema is strict, still drops a newer standalone's `audio` key at its next write of
the file: unavoidable, and the cost of releasing that plugin beside a newer standalone). (3) **A block
this session did not set is written back VERBATIM**: the store keeps each block as the file carried it beside its parsed
value, and only a key `setSection` set this session is serialized from its parsed form, so an additive field a newer
build wrote survives this one. A section write is computed inside the store's apply callback over the file AS IT IS ON
DISK (`syncFromDisk` first), so two processes sharing it cannot revert each other, and a block stamped newer than its
contributor is refused with one warning and written back byte-identical. `host.config`'s `setSection` answers whether
the file HOLDS the patch: true for one it now carries or, as this process last read it, already carried, and false for
a refusal (a newer build's file, read-only; a failed write; a block stamped newer than its contributor). It is bound to
`writeSection(...) !== "refused"` for exactly that reason, and the store's `writeSection` is the three-answer form. The
store's own boolean `setSection`, which no production code calls, is the narrower `writeSection(...) === "written"`: a
satisfied re-send answers false from it, the same answer a refusal gives, so it cannot answer "did the file take it". A
caller that changes something outside the file on the strength of a write - a device, a link - acts on the host
group's true and does nothing on its false.

**`packs.dismissedHints` is additive and needs no migration.** The Suggested Pack row's "Don't Suggest for This ROM"
([spec/03](03-ts-layer.md)) records the ROM's SHA-256 (lowercase hex) in `config.json`'s `packs.dismissedHints`:
each hash once (its last place), at most 256 with the oldest dropped, written only while non-empty, so a file that never
had one round-trips byte for byte. A malformed entry reads as absent. An older build's schema does not know the key, so
its next write of the file drops the list and the dismissed rows come back, as `packs.checkUpdatesAtLaunch` reverts to
off there.

**The files this phase stopped reading** (E1): `audio.json` (the standalone's device choice and clock tempo) and
`midi.json` (its one input and one output). They are neither imported nor deleted: the audio choice is `config.json`'s
`audio` section (backend, driver and device by names, rate, block, width), the clock tempo is the project's
`midi.clockBpm`, and a project's ports are its `midi` section. Settings therefore reset once for a user of the pre-F5b
standalone, which never shipped.

**Project sections have the same policy at their own scope.** A non-core key under `settings` is a package's
`ProjectSection` (or, with no contributor, a block the shell keeps verbatim: E5): its contributor may declare an
optional `version` and `migrations` (raw `(obj) => obj` steps keyed by FROM-version, applied to the block before its
`schema.parse`), a numeric `schemaVersion` inside the block, and an unstamped block reads as version 1 (so the first
versioned release declares 2 with one step keyed 1). A block stamped **newer** than its contributor is refused at
section scope: readers get the contributor's `defaults()`, `ProjectStore.setSection` refuses a patch with one warning
naming the key and both versions, and the writer keeps the raw block and writes it back byte-identical. A contributor's
`schema.parse`/`defaults()`, a project service's `poll`/`graphModel`/`state` and a placer's `place` that throw are
isolated with one warning per package and key and read as no section (its defaults), no model, no state or no
placement, so the rest of the project loads and publishes. No product's section declares a version today (the
controller's block is additive and unstamped; nor does the MIDI package's `midi` section, whose entries are objects -
`{ name }` with room for the per-device routing field a later change adds - so the parse keeps every field an entry
carries beside its name and a toggle keeps the entry objects).

An `*-assets` role config is not limited to `overrides`. BlipToaster's also carries `settings`,
the fields of the cart's baked 16-byte rig-settings block the project pins (default theme / font /
kit, base MIDI channel, PPU enabled at boot, velocity curve). Every field is **optional**, and that is
the semantic: an absent field means "leave the byte the `.nes` baked", so a project pins only what
the user changed. Additive with a `.default({})`, so it needed no migration step. Both kinds of
edit are folded onto the base ROM in memory by the one patcher (`applyConfigToRom`), which is also
what the menu's bake rows write out, so the image the cart runs and the image "Patch ROM in Place"
writes cannot drift apart. The block's format is in
`retroplug/ts/rom/settings.ts` in BlipToaster's repo; feature roles
and their construct hooks are [04-roles-protocol-nodes.md](04-roles-protocol-nodes.md).

Additive-only changes still need no step: the strict zod schemas fill a missing field from
its `.default()` and **clamp** out-of-range scalars (an unknown string enum falls to its default)
([configSchema.ts](../packages/retroplug/src/configSchema.ts)), so an old file that only
lacks a newly-added optional field validates as-is. The project `schemaVersion` is a
**string** (old `.rplg` carried `"1.0"`); `parseProjectVersion` takes its leading integer,
flooring empty/garbage to the baseline. The other three stamps are numbers (`readNumericVersion`).

**Loading parses a role's config.** A loaded feature role that has a protocol node has its stored config parsed
by its registered `RoleType` schema when the system is adopted (the schema's defaults fill, an out-of-range
integer or unknown enum value repairs, a config the schema refuses falls back to what the ROM's providers
suggest), and a repair is logged once. That parse drops a key this build's schema does not read, as an edit
already did, so the next save no longer carries it (a newer build's additive field in a role config survives a
load only in a build that reads it). The core's config role, roles with no node and kinds the registry does not
register stay as written. See [04-roles-protocol-nodes.md](04-roles-protocol-nodes.md).

**A system a missing pack provides is a placeholder**
([downloadable-packs-m3-design.md](../docs/downloadable-packs-m3-design.md)).
A system whose platform or core no registered console has, whose
embedded ROM no embed registry declares, whose ROM no detector claims, or whose platform has no default core, is not
dropped: the systems store holds it in a slot of its own with its JSON exactly as read (`raw`), its zip entries as
untouched bytes (`blobs`) and what it `needs` (`src/packs/needs.ts`: each need a `platform`, `core`, `embed`, `role` or
`rom`, with the pack the file names for it and whether that pack is missing or refused). It builds no core and the graph
places nothing for it; its only edit is Remove. A save writes its `raw` and its blobs back byte for byte, so a project
opened without a pack and saved again is the file it was, and a DAW's `getState` goes through the same path. A ROM no
detector reads under a platform that IS registered (a corrupt or replaced file), and a system whose build failed, are
held with a `"rom"` need, which names no pack and is not counted in `missingPacks`. A system that fails the parse for
any other reason (a malformed field) is still dropped, as is a v1 file's system on a platform that neither the v1
writer's frozen core table nor a registered console knows (no core is backfilled for it). `loaded` carries
`missingPacks` (the distinct packs the placeholders and the live systems' missing roles need, with their counts) when
there are any. When the pack arrives the project re-resolves and the placeholder is built from its kept JSON and entries
([03](03-ts-layer.md#placeholders-and-the-live-load)).

**`provenance`** is a member of each saved system: `platform` (the package that provided its platform and core), `embed`
(its embedded ROM's) and `roles` (each role kind's package), each `{ id, name, version? }`, written from the registries
at every save. A built-in package is named too (no `version`), so a project saved where a package is built in names
it when it opens where that package is a pack. It is additive and tolerant (a malformed member reads as absent, and
the system still
parses), so it needed no migration step; a file saved before it names the platform or role kind alone. A placeholder
keeps the provenance it was read with.

**Order and index.** A save writes each system's roles in the order the file held them (`SystemEntry.savedOrder`; a
known kind's config is still parsed, nothing moves). Zip entries are keyed by the SLOT index at save, and the load reads
them by the system's index in the FILE, which the parse keeps (`ProjectConfig.sources`): a system the parse dropped
keeps its entries to itself, and the system after it keeps its own SRAM rather than receiving the dropped one's.

Two things stay outside the JSON-migration model: the per-system **role-config** that
crosses to native is re-parsed there with reflect-cpp `rfl::DefaultIfMissing` (tolerant —
the one outlier), and the LSDj `.sav` is a binary codec with its own internal format
version (below).

## The LSDj `.sav` codec

RetroPlug has a hand-written, version-aware codec for the 128 KiB LSDj `.sav`
image (working-memory song at offset 0 + a 512-byte header at `0x8000` + the
RLE-compressed stored-project archive). It is **pure TypeScript**
([packages/lsdj/ts/](../packages/lsdj/ts/): `model.ts` is the
zod SSOT; `codec/{bits,regions,rle,song,sav}.ts` is the byte codec), supporting
every LSDj format version (fmt 0..22). The model — a zod schema mirroring the
reflect-cpp JSON contract exactly — is the single source of truth for the on-disk
shape, JSON, and TS types; the codec reads/writes the bytes. It runs in every
runtime with no native host (the pure-TS test tier, the plugin, a future web
build), and the model + decode are usable directly in TS.

**TS authoring.** `savFromJson(json)` (a function of the LSDj package's `ts/` codec,
published by [its index](../packages/lsdj/ts/index.ts); also on the `Backend` seam
for the load-time seed) encodes a `.sav` from a JSON `Sav` model. It decodes
**leniently** — every field has a default so a fixture specifies only the cells it
sets and everything else takes its model default. `savFromJson("{}")` yields a
valid 128 KiB image, letting a test boot LSDj straight into authored song/sync
state and skip the 12–15 s cartridge self-test. `decodeSav(bytes)` is the
inverse: a `.sav` read back into the model.

**Correctness rationale (frozen goldens + corpus byte-identity).**
Byte-identical round-tripping only proves *losslessness*, not that the old-format
decode branches interpret the bytes correctly. The decode semantics are pinned by
**frozen golden JSON** ([test/lsdj/golden/](../packages/lsdj/ts/test/golden/)):
one per liblsdj content sav spanning fmt 3..11 + 16 — which cover EVERY version-decode
branch (predicates sit at fmt 4/5/6/7/8/9/10/11/16; fmt12..15/17..22 share fmt11/16's
paths). Those goldens were certified against **liblsdj** (the known-correct reference
for song format versions ≤ 16) by a differential oracle, then frozen. The pure-TS codec
is asserted byte-for-byte against them ([test/lsdj/corpus.test.ts](../packages/lsdj/ts/test/corpus.test.ts))
and byte-identity round-trips all ~549 per-version corpus savs
([test-native/lsdj-codec-corpus.test.ts](../packages/retroplug/test-native/lsdj-codec-corpus.test.ts)).
The C++ codec + liblsdj were retired once the goldens were frozen — the shipping build
and the test suite both link no C++ sav codec.

## SRAM auto-save policy

Battery RAM is mirrored to the loose sibling `<rom>.sav` the way most Game Boy
emulators do. Native only reads SRAM (through the snapshot read door) and writes
a file; the whole policy is TS
([sramAutoSave.ts](../packages/retroplug/src/sramAutoSave.ts)).

The battery reaches disk at two moments regardless of the preference, because
both are the user acting rather than a background policy:

| Moment | Written by |
|---|---|
| Saving the project (menu Save / Save As, Save & Quit, the discard-guard's Save) | `flushDirtySram`, via `saveProjectInteractive` |
| **A cart's core being destroyed** — remove, replace, swap, reset, load SRAM / state, a ROM-watch reload, New/Load Project | `flushBatteryForTeardown`, from `SystemsStore` |

**A working song outside the battery** (smsggdj keeps its working song in work
RAM) is in neither the project nor the `.sav`, so neither moment above captures
it on its own. `saveProjectInteractive` therefore first saves each unsaved one
INTO its cart's live battery (`saveWorkingSong`, via the `writeSram` control-plane
write, which republishes the SRAM snapshot as it lands), and the battery flush
then carries it to disk. It has to be the LIVE battery: the teardown flush writes
`readSram`, so a file-only save would be overwritten by the very close it was made
for. Which slot it saves back over is the system's `workingSlot` (index + song fingerprint), an
additive field of the thin config. The unsaved-changes prompt lists such a song as its own row, and Reset, a
ROM-watch reload and a ROM swap carry it across the reboot
([`WorkingSongs.carry`](../packages/retroplug/src/workingSongs.ts)). See [docs/sms-support.md](../docs/sms-support.md).

The preference then chooses whether it *also* happens while you play:

| Mode | Behaviour |
|---|---|
| `OnProjectSave` (default) | the two moments above, and nothing else |
| `Continuous` | plus changed SRAM on a throttled idle tick (`pump`) |

There used to be a third mode, `Off`, documented as "never write the loose
`.sav`". It never did that: the save path was ungated and the one function that
honoured the preference at save time (`flushOnSave`) had no callers, so `Off`
and `OnProjectSave` were one behaviour under two labels. It was dropped rather
than made literal — a mode that lets a cart's battery be discarded on teardown is
a data-loss setting — and `USER_CONFIG_SCHEMA` 2→3 migrates it to
`OnProjectSave`.

The teardown flush has one exception, and it is load-bearing: a caller that has
just *written* a `.sav` and is cold-booting from it (a Songs-menu edit, a song
import) leaves the live battery holding the pre-edit bytes, so flushing there
would write the old song back over the new one. `loadSram`'s `path` argument names
that file and suppresses the flush for it.

A ROM swap boots the new ROM from the old one's live battery, so the next of those writes replaces the save the new ROM
already had. `swapRom` first copies a differing one to `<rom>.sav.swap.bak` (`backupSavForSwap`), kept apart from the
`<rom>.sav.bak` a battery edit leaves so that an edit after the swap cannot replace it.

`SramAutoSaver` reads live SRAM via `backend.readSram(id)`, resolves the target
with `resolveSavPath` (embedded-ROM systems have no sibling and are skipped), and
**seeds rather than rewrites** an identical file just loaded — the first
observation compares an FNV-1a hash of live SRAM against the on-disk bytes and
writes only on a genuine change. The hash is in-process dedup only, never
persisted. The idle cadence and change detection are driven from the control
plane; the file-watch side ("watcher = C++, policy = TS") is covered in
[03-ts-layer.md](03-ts-layer.md).

## Not yet built / deferred

- **Standalone disk-wins reopen.** The standalone starts empty (or from
  `RETROPLUG_AUTOLOAD_PROJECT`); reopening the last-saved project from disk on
  launch is not implemented. See [07-remaining-work.md](07-remaining-work.md#the-standalone-reopens-the-last-project).
- **Kit-patch persistence.** The thin config persists platform, paths, sav
  suffix/override, embedded-ROM marker, non-default universal settings, and
  roles; kit (sample-patch) state is not yet serialized.

## Key files

- [projectConfig.ts](../packages/retroplug/src/projectConfig.ts) — the config model, build/serialize/parse, schema-version helpers.
- [projectStore.ts](../packages/retroplug/src/projectStore.ts) — save/export/load, the missing-scan + relink lifecycle, `exportBytes`/`loadBytes`.
- [projectBinaries.ts](../packages/retroplug/src/projectBinaries.ts) / [projectPaths.ts](../packages/retroplug/src/projectPaths.ts) — blob-key contract; path rebasing.
- [pluginControlPlane.ts](../packages/retroplug/src/pluginControlPlane.ts) — the `__rp_saveProjectB64`/`__rp_loadProjectB64`/`__rp_loadProjectPath` surface + base64.
- [PluginDSP.cpp:250](../packages/native/plugin/PluginDSP.cpp#L250) - DPF `initState`/`getState`/`setState` +
  `RETROPLUG_AUTOLOAD_PROJECT`.
- [userConfig.ts](../packages/retroplug/src/userConfig.ts) / [userConfigSerialization.ts](../packages/retroplug/src/userConfigSerialization.ts), [recentSerialization.ts](../packages/retroplug/src/recentSerialization.ts), [bindingSerialization.ts](../packages/retroplug/src/bindingSerialization.ts) — the config models + on-disk codecs.
- [configSchema.ts](../packages/retroplug/src/configSchema.ts) — the clamp/default zod builders (TS forward-tolerance).
- [sections.ts](../packages/retroplug/src/sections.ts): a package section's block rules and the scope the project and `config.json` each build over their contributors.
- [migrate.ts](../packages/retroplug/src/migrate.ts) + [projectConfig.ts](../packages/retroplug/src/projectConfig.ts) — the raw-JSON migration framework + the version constants / `checkVersion` / `parseProjectVersion` (TS is the single source of truth; native does no version check).
- [HostRpcService.cpp](../packages/native/src/host/rpc/HostRpcService.cpp) — native file I/O, `zip`/`unzip`, `configDir`.
- [src/lsdj/](../packages/lsdj/ts/) — the pure-TS sav model (`model.ts`) + codec (`codec/`); [test/lsdj/](../packages/lsdj/ts/test/) holds the frozen goldens + branch-covering fixtures.
- [sramAutoSave.ts](../packages/retroplug/src/sramAutoSave.ts) — the loose-`.sav` auto-save policy (+ the LSDj semantic dirty signature).
