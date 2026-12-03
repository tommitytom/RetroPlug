#pragma once

#include <filesystem>
#include <vector>

#include "host/packs/PackTable.hpp"

namespace rp::host::packs {

// The process's one pack table, seeded with the product's built-in packages (rp_register_packages): every Engine built
// with no table of its own reads it, so every plugin instance, engine job (render) and standalone engine in the process
// shares each load (an offline graph job builds a bare registry and registers no pack). Made at the first call, which
// any thread may make. It starts empty: a host's launch fills it (ensureLaunchPacks) and a live install adds to it (M4a's installer);
// nothing here scans a folder until a host asks, so a binary that never does reads no user directory.
PackTable& processPacks();

// The launch's load into processPacks(), once per process whoever asks first (every plugin instance's construction,
// the standalone's start, the CLI dispatcher's, the UI test harness's boot): the installed packs, `devDirs` (the CLI's
// --pack folders, or an app host's saved Development packs: ensureAppLaunchPacks) and RETROPLUG_PACK_PATH's
// development folders (loadLaunchPacks) and the packs beside this binary (bundledPackDirs, after the rest), each
// refusal printed to stderr. RETROPLUG_PACKS_VERBOSE=1 prints each pack the launch loaded, as `[packs] loaded <id>
// <version> from <folder>`. Only the first call's `devDirs` are used. A test points RETROPLUG_PACKS_DIR at a scratch
// folder, so no test reads the user's packs.
void ensureLaunchPacks(const std::vector<std::filesystem::path>& devDirs = {});

// Settings > Packs' saved Development packs: config.json's packs.development in the user config folder
// (resolveUserConfigDir; RETROPLUG_USER_CONFIG_DIR in a test), each entry it skips printed to stderr. No folder, no
// file or no usable list answers none.
std::vector<std::filesystem::path> settingsDevelopmentPacks();

// An app host's launch (the plugin, the standalone, retroplug-sdl, the UI test harness): ensureLaunchPacks with
// settingsDevelopmentPacks(), config.json read once a process. The CLI calls ensureLaunchPacks with its --pack folders
// instead, so a consumer's test run never loads the folders a developer saved in Settings. If ensureLaunchPacks
// already ran in this process, the saved list is not loaded: only the first launch call's folders count.
void ensureAppLaunchPacks();

}  // namespace rp::host::packs
