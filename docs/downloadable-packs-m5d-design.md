# Downloadable packs, M5d: the plugin's instances, concurrent installs and the sanitizer legs

Part 1 of [the loading design](downloadable-packs-loading-design.md) is built in milestones; this is M5d's design, the
last of part 1. M5a, M5b and M5c ([their plans](downloadable-packs-m5c-plan.md)) made Mesen and BlipToaster packs and
gave the test tiers a pack mode; M4a and M4b ([its design](downloadable-packs-m4b-design.md)) built the installer and
Settings > Packs. What the loading design's section 5 still asks for is the plugin's instances sharing a load, two
processes installing at once, and a live load under TSAN and ASAN. The Node addon leaves part 1 (below).

## Where things stand (2026-12-02)

- **Each plugin instance has its own context, and so its own module set.** `PluginDSP` owns a `PackHostRuntime`
  (`host_`), and the editor reuses its own instance's (`PluginUI`, `useExternalHost`). The pack table is the
  process's: `ensureAppLaunchPacks` loads it once, and every instance's Engine registers its packs.
- **A live load reaches only the calling instance's module set.** `loadPackNow` (and an install's `finishLiveLoad`)
  loads natively into the process's table, then runs this module set's `loadPacks` again. Another instance's Engine
  registers the native half at its next `setGraph` (`syncPacks`), but its TS loader never runs again, so its
  registries lack the pack's halves and its placeholders stay placeholders until a relaunch.
- **Control planes are main-thread only, and a plugin live load starts on the main thread** (an editor's Settings,
  which `uiIdle` drives). An instance whose editor is closed has no per-frame hook: `uiIdle` pumps only its own
  editor's context (`jsEngine.tick()`).
- **An install stages inside the id's folder.** `installPack` creates `<root>/<id>/`, then its
  `.install-<pid>-<n>` staging folder and lock file in it, and sweeps abandoned staging only under the `state.lock`
  hold of a later install of the same id. A launch's settle removes an empty `<id>/` (`settlePackState`), so another
  process's settle can remove the folder between an install's `create_directories` and its lock file, which fails that
  install (an M4a open item). `state.json` writes from forked processes are already tested (`PackState.test.cpp`).
- **The sanitizer script** (`tools/run-sanitizer.sh`) runs the native host's `dsp-threaded` and `dsp-lifecycle` slugs
  (audio on the driver thread) and `retroplug-packs-test` (a native load while one thread plans and another renders)
  in both modes. No leg loads a pack's TS halves while audio runs.
- **No plugin build loads a console pack.** The pack hosts are `retroplug-host-packs`, `retroplug-cli-packs` and
  `retroplug-ui-test-packs`, all on `packs-desktop` (the desktop's list without `mesen` and `bliptoaster`).
  `reaper:two-instances` and `reaper:two-instances-load` are the only multi-instance checks, by hand.

## Decisions (the user's, 2026-12-02)

| Question | Decision |
|---|---|
| The Node addon loading packs | Not in part 1: a spec/07 entry, and the loading design's "Each host" line says so |
| How a live load reaches the other instances | From any open editor's idle tick, which catches up every instance behind the table; each instance also catches itself up at its own entries |
| How the instances' leg is proved | A Catch2 case in CI over two real contexts, and a by-hand Reaper leg on a `packs-desktop` plugin |

## 1. A live load reaches every plugin instance

- **The table's revision.** `PackTable` keeps a revision that moves on every load and every refusal it records (a
  launch's, a live load's, an install's). `__rp_packTableRevision()` answers it on every txiki context.
- **`catchUpPacks()`** (`src/packs/loadPackNow.ts`): the loader half of `finishLiveLoad` with no native load. It runs
  `loadPacks` with the builders this module set has loaded with (`loadedBuilders() ?? APP_BUILDERS`), which loads only
  the halves of packs the table holds and this module set has not loaded; a commit schedules the re-resolve, and a
  catch-up that committed nothing calls `packStatusChanged()` (a refusal reaches the Settings page and the placeholders'
  status). Never rejects. The plugin's control plane binds it as `__rp_packCatchUp`.
- **The follower registry** (`host/packs/PackFollowers.hpp`, no DPF, so a Catch2 binary drives it): a process-wide list,
  under a mutex, of followers. A follower is the revision it last caught up to, its catch-up call (start
  `__rp_packCatchUp`, and say whether it has settled), its JS-loop pump, and what to run once it settles. `PluginDSP`
  registers once its control plane is ready and unregisters in its destructor; a follower being driven is not freed
  under the driver: the walk holds the mutex for its whole pass, so an unregister from another thread waits for it.
- **The driver, `followLiveLoads()`**, which every editor's `uiIdle` calls (the editor that loaded is open, so one is
  always ticking): for each follower behind the table's revision, it records the revision and starts the catch-up;
  for each catch-up in flight, it pumps that follower's loop once per tick until it settles, then runs the instance's
  parameter-map and latency polls, so the DAW hears of a CC map or latency a new pack moved. The calling instance is a
  follower too, and its catch-up after its own load loads nothing.
- **An instance's own entries.** An instance catches itself up at `setState`, while its editor is closed, before
  anything else reads its registries, so a project restored by the DAW meets every pack the process holds; the
  editor's own idle pass and each mount's `loadUiPacks` do the rest.
- **What stays.** A kinds half added live still waits for the next launch in every Engine (M2f), and an Engine's
  refusal is still its instance's alone. The standalone and `retroplug-sdl` hold one context and are unchanged.
- **The M5d items in spec/07.** "A live load re-runs `loadPacks` only in the calling instance's module set" is closed.
  "`liveStore` is per module set, so two plugin instances sharing one module set would take over each other's
  re-resolve" does not arise: each instance owns its context, and its editor shares only that one. Both are deleted.

## 2. Concurrent installs

- **Staging moves out of the id's folder**, to `<root>/.install/<id>-<pid>-<n>/` with its lock file beside it.
- **`<root>/<id>/` is created only under the exclusive `state.lock` hold**, just before the staging folder is renamed
  to `<id>/<version>`, so no settle can remove it in between (the M4a item is deleted).
- **The sweep** of abandoned staging (a folder whose lock file can be taken: its installer is gone) walks `.install/`,
  under the hold, and a launch's settle runs it too, so a crashed install's leftovers go at the next launch (the M4a
  item is deleted). A leftover `.install-*` folder inside an id's folder, from an earlier build, is swept as well.
- **The proof** (`PackInstall.test.cpp`, POSIX, forked children as the `state.json` cases are): children install at
  once, several versions of one id and several ids, while another child settles in a loop. Afterwards `state.json`
  reads valid and names what each child was told it installed, every child's answer is an install or a refusal with
  a reason (never an I/O failure), each named version folder holds its pack whole, and `.install/` is empty.

## 3. The sanitizer legs

- **A native-tier file** (`test-native/packless/`, run on `retroplug-host-packs`): a Game Boy system plays on the audio
  driver thread; the project also holds a NES system, a placeholder while Mesen is absent; `loadPackNow` loads the
  Mesen pack's version folder live; the re-resolve turns the placeholder into a running system; the test renders while
  the driver runs and checks the NES output is not silent. It is a case of the pack mode, which loads no Mesen at
  launch for it (the file stages its own scratch roots).
- **`run-sanitizer.sh`** builds `retroplug-host-packs` and the Mesen pack in `build-<san>/` and runs that slug in both
  modes, and runs the Catch2 binary holding the follower case (section 4) in both modes too.

## 4. Tests for the instances

- **Catch2 (CI, `test:plugin`):** two real txiki contexts with the pack-modules fixture's module set, each registered as
  a follower. A live load in the first is reached by the second through `followLiveLoads` (its `__rp_packStatus` names
  the pack loaded); a second drive does nothing (the revision); a follower unregistered while its catch-up is in flight
  is dropped cleanly; a refusal recorded by the table moves the revision and the follower's status hears of it.
- **`retroplug-plugin-packs`** (EXCLUDE_FROM_ALL): the VST3 on `packs-desktop`, with the same launch-pack loading.
- **`reaper:two-instances-pack`** (by hand, under the device guard, scratch packs and config roots): two instances of
  `retroplug-plugin-packs` in one Reaper project; the second's project holds a NES system, a placeholder at launch. A
  probe armed only by `RETROPLUG_LIVE_LOAD_TEST=<dir>` (inert otherwise, as `RETROPLUG_IDLE_RECLAIM_TEST` is) loads
  that folder from the first instance's editor idle once. The render shows the second instance's NES track silent
  before the load and sounding after it. spec/14 lists it with the other two.

## 5. Not in M5d

The Node addon loading packs (an entry in spec/07: its native launch load, a `module.register` hook resolving a pack's
halves to the shell's shared modules, and the PCM parity case). A kinds half added live, and an Engine taking back a
refusal. A watch on `state.json` (another process's install shows when the page opens). Windows' concurrent-install
proof (the case forks; the lock and rename code is shared).

## 6. Docs

spec/02 (the table's revision, the follower registry, staging under `.install/`), spec/03 (`catchUpPacks`), spec/06 (the
sanitizer slug, `retroplug-plugin-packs`), spec/14 (`reaper:two-instances-pack`), the loading design's "Built (M5d)"
notes and its "Each host" line, and spec/07: the packs entry says part 1 is built, M5d's item and the items this closes
are deleted, and M5d's own open questions and the Node entry are added.
