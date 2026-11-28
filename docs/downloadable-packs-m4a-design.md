# Downloadable packs, M4a: archives, the installer and the CLI's pack commands

Part 1 of [the loading design](downloadable-packs-loading-design.md) is built in milestones; this is M4a's design. M4 is
split in two: M4a is the engine side (a `.rppack` archive, installing one, the CLI's `pack install`, `list`, `remove`
and `--pack`, and the plugin's re-reads after a live load), M4b is Settings > Packs and its saved Development packs
list, built on M4a's functions. M1, M2a to M2f, M3, M5a to M5c and the CLI milestone are done; M5d (the plugin's two
instances, Node, concurrency, sanitizers) comes after M4b.

## Where things stand (2026-11-28)

- **The folders and their state are built (M1).** `PackDirs` gives the data and cache roots (`RETROPLUG_PACKS_DIR` and
  `RETROPLUG_PACKS_CACHE_DIR` override them) and splits `RETROPLUG_PACK_PATH`; `PackState` reads and writes
  `state.json` atomically under `state.lock`, and `settlePackState` switches pending versions, drops removals and deletes
  unheld folders at a launch. `PackState.hpp` already writes the install contract: unpack into a `.`-prefixed folder,
  then move it into `packs/<id>/<version>/` and record it within one exclusive hold (`updatePackState`'s `held`
  overload), settling first when an emptied version folder holding only `pack.lock` is in the way.
- **The launch load is built.** `ensureLaunchPacks` calls `loadLaunchPacks(processPacks(), defaultPackRoots(), {})`:
  its third argument, the development folders, is always empty. `--pack` is not parsed anywhere.
- **The live load is built (M3).** `__rp_packLoadNow(dir)` loads a version folder into the process's table, and the TS
  `loadPackNow(dir)` then runs this module set's loader and re-resolves the open project. No host calls it except the
  tests, the CLI SDK and the plugin's control-plane hook.
- **Nothing makes or reads an archive.** `retroplug_pack()` (cmake/packs.cmake) builds a version folder under
  `build/packs/<id>/`; the native library links txiki's miniz (`util/MinizZip.hpp`, in-memory only, `MINIZ_NO_STDIO`).
- **The plugin re-reads the parameter map in the editor's idle poll** (`PluginUI::uiIdle`, every 15th tick, through
  `pollParameterMap`), and the latency only after a load (`updateLatency`), which a live load does not reach.

## Decisions (the user's, 2026-11-28)

| Question | Decision |
|---|---|
| One milestone or two | Two: M4a (this) and M4b (Settings > Packs, the Development packs list) |
| An install over a pack this process has loaded | Recorded as pending; the answer says it takes effect at the next launch and names the loaded version |
| The same version installed again | Refused: a running process may hold the folder, so a fix ships as a new version |
| A pack that installs and is then refused at its load | Stays installed and shows refused with its reason; no rollback (this process's own lock holds the folder) |

## 1. The archive

A `.rppack` is a zip of one version folder: `pack.json` at the archive's root, beside `native/`, `js/`, `assets/` and
`LICENSE` as the folder has them. `retroplug_pack()` adds a step after the folder's build that writes
`build/packs/<id>-<version>.rppack` with `cmake -E tar cf <file> --format=zip` run in the version folder, so no new
tool is built; the fixture packs, Mesen and BlipToaster each get one, and the tests and CI install those. The version
and id come from the manifest the folder is built from. Part 3's SDK packaging step makes the same archive outside this
tree.

## 2. The installer (native)

`host/packs/PackInstall.{hpp,cpp}`:

```cpp
struct InstallResult {
    std::string id, version;
    std::filesystem::path dir;  // packs/<id>/<version>/
    enum class Effect { Now, Restart } effect;
    std::string loadedVersion;  // the version this process has loaded, for Restart
};
// Nothing, with the reason in *why, for a refusal (PackState.hpp's convention).
std::optional<InstallResult> installPack(const PackRoots& roots, const std::filesystem::path& archive,
                                         const PackTable& table, std::string* why);
bool removePack(const PackRoots& roots, const std::string& id, const PackTable& table, std::string* why);
```

**Read before writing.** The archive is read whole into memory (`MinizReader`; a cap on the file's size) and every
check runs before anything touches the data root:

- each entry's name is relative, uses `/`, has no `.` or `..` component, no drive letter, no backslash and no NUL, and
  is not a symlink (its external attributes); no two entries name the same path once case is folded (a Windows or macOS
  disk would merge them);
- the entries' uncompressed sizes sum to under a cap (a zip bomb is refused by its directory, then each entry's
  inflated size is held to what the directory said);
- `pack.json` is at the root and passes the manifest checks the loader runs (`PackManifest`): a well-formed id and
  `MAJOR.MINOR.PATCH` version, and the API level equal to this build's (refused with which side is out of date);
- a manifest with a native half has its library for this platform (`native/<currentPlatform()>/<libraryFileName>`);
- `packs/<id>/<version>/` is not already installed (`state.json` names it as active or pending): refused, "a fix ships
  as a new version".

**Unpack, then move and record.** The entries are written under `packs/<id>/.install-<pid>-<n>/` (the settle leaves a
`.`-prefixed folder alone), each file flushed. Then, within one exclusive `state.lock` hold: an emptied
`packs/<id>/<version>/` holding only `pack.lock` is settled away (or the install is refused if it is held), the staging
folder is renamed to `packs/<id>/<version>/`, and `state.json` is updated through the `held` overload. A failure at any
point removes the staging folder and leaves `state.json` as it was.

**Now or at the next launch.**

- This process's table has not loaded a pack with that id: the version is recorded as `active` (replacing an entry
  whose pack this process never loaded, a refused one say; the old folder is the next launch's settle's to delete once
  no process holds it), and the answer is `Now`. The caller loads it live.
- This process's table has loaded that id (installed or development): the version is recorded as `pending`, replacing
  an earlier pending one, and the answer is `Restart` with the loaded version. Native code is never unloaded, and a
  QuickJS context caches a pack's halves by import name (M3's limits), so nothing less than a launch picks it up.

A pack the live load then refuses stays installed: the table records the refusal, and `pack list` and Settings show it.

**Remove.** `removePack` marks the id `remove` in `state.json` and clears its pending version; the folder goes at the
next launch's settle. An id `state.json` does not name is refused: a development pack says where it came from (`--pack`,
`RETROPLUG_PACK_PATH`), and an unknown id says so.

## 3. The JS surface

Three hooks join `__rp_packList`, `__rp_packRefusals` and `__rp_packLoadNow` in `PackLoaderCore` (every txiki host:
the CLI, the standalone, the plugin, SDL, the test hosts), each returning JSON:

- `__rp_packInstall(file)`: `{id, version, dir, takesEffect: "now" | "restart", loadedVersion?}` or `{refused}`.
- `__rp_packRemove(id)`: `{removed}` or `{refused}`.
- `__rp_packState()`: `state.json`'s entries (`{id, active, pending?, remove?}`), or `{refused}` for a file that will not
  read.

`src/packs/installPack.ts`:

- `installPack(file)`: the hook, then `loadPackNow(dir)` when it takes effect now; the answer carries the load's
  `loaded` or `refused`.
- `removePack(id)`.
- `packListing()`: one row per pack id from `__rp_packList` (loaded, with its origin and whether it overrides an
  installed one), the refusals (native and TS) and `__rp_packState()` (installed, pending, removal): its name, version,
  origin, status (`loaded`, `refused` with the reason, `not loaded`), and a pending version or removal. `pack list`
  prints it now, and Settings > Packs draws it in M4b.

## 4. The CLI

**`pack` is a built-in tool** in the dispatcher, the one reserved noun the loading design names (the existing collision
check refuses a pack's tool named `pack`):

- `pack install <file.rppack>`: prints `<id> <version> installed` and either `loaded` or, for `Restart`, `takes effect at
  the next launch (<loaded> is loaded)`; a refusal exits 1 with its reason. In the CLI's own process a pack installed
  before is always loaded (`ensureLaunchPacks` ran first), so a second version is always `Restart`.
- `pack list [--json]`: the `packListing()` rows, as a table or as JSON.
- `pack remove <id>`: prints `<id> is removed at the next launch`.

**`--pack <dir>`**, repeatable, before the command or session file: the native `main` strips each pair from argv
before it decides whether `argv[1]` is a session file, hands the folders to the launch load as its development folders
(ahead of `RETROPLUG_PACK_PATH`'s; a development pack overrides an installed one with the same id, as discovery already
does), and puts them at the front of `RETROPLUG_PACK_PATH` in the environment, so the session children the dispatcher
starts load the same packs. `ensureLaunchPacks` gains the development folders as a parameter (the first call's are the
ones used, as the rest of its once-only load).

## 5. The plugin

The editor's idle poll that re-reads `__rp_parameterMapJson` re-reads `__rp_syncLatencyMs` beside it, and calls
`setLatency` only when the frames changed (`updateLatency` compares). That covers a live load from the editor, the
only place a plugin can install or load a pack (M4b's Settings > Packs; the control plane's `__rp_loadPackNow` hook
stays a test's). With the editor closed nothing in the plugin loads a pack: a CLI install in another process is
recorded in `state.json` and reaches the plugin at its next launch. A `Restart` answer says so wherever it is shown.

## 6. Tests

- **Native, `[packs-install]`** (`test/packs/PackInstall.test.cpp`, archives built in the test with `MinizWriter`):
  each refusal (an absolute path, `..`, a drive letter, a backslash, a symlink, a case-folded duplicate, a bomb by the
  directory and by an entry that inflates past its stated size, no `pack.json`, a bad manifest, the wrong API level, no
  library for this platform, a version already installed) leaves the data root byte for byte as it was; a fresh install
  is active and its folder matches the archive; an install over a loaded id is pending and a second replaces it; an
  install over a refused id is active; a stale emptied version folder is settled before the move; a remove marks the
  entry and clears the pending version, and the next settle deletes the folder; the `.rppack` that `retroplug_pack()`
  writes installs.
- **`test:cli-ts`**, against a scratch `RETROPLUG_PACKS_DIR`: `pack install` of the fixture pack's archive, then `pack
  list --json` shows it loaded; a second version is `Restart`; `pack remove` and the next launch's list; a refused
  archive exits 1 and leaves no folder; `--pack <dir>` loads a development folder, overrides an installed one with the
  same id, and reaches a session child.
- **Pack mode:** the Mesen and BlipToaster `.rppack`s installed into a scratch data root, and the CLI's pack-mode leg's
  smsggdj render golden holds on `retroplug-cli-packs` loading them from there.
- **The plugin:** a plugin-tier case that a live load changing the latency reaches `setLatency` through the editor's
  poll, if the plugin test host can drive `uiIdle` headlessly; the plan settles which.

## 7. Not in M4a

Settings > Packs and the Development packs list in `config.json`, read by the launch (M4b). Two processes installing at
once, a live load reaching every plugin instance in a module set, and the sanitizer legs (M5d). Downloads, signing and
`pack update` (part 4).

## 8. Docs

spec/02's packs section (the installer, the archive), spec/09 (the `pack` verbs and `--pack`), spec/06 (the `.rppack`
build step), spec/12 (the latency re-read), the loading design's sections 1 and 4 ("Built (M4a)"), and spec/07's
Downloadable packs entry.
