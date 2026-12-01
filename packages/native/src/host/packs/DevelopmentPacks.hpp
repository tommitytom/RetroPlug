#pragma once

#include <filesystem>
#include <string>
#include <string_view>
#include <vector>

// Settings > Packs' saved Development packs (docs/downloadable-packs-m4b-design.md section 1): config.json's
// packs.development, the absolute version folders the shell (src/userConfig.ts) writes, which an app host's launch
// loads ahead of RETROPLUG_PACK_PATH's (ProcessPacks.hpp, ensureAppLaunchPacks). config.json is TS-owned: native reads
// this one field, whatever the file's schemaVersion, so a shape a newer RetroPlug writes fails the checks below and
// reads as no folders.
namespace rp::host::packs {

// The folders `configJson` lists, in order. Text that does not parse, or a `packs` or `development` that is not an
// object or a list, answers none; an entry that is not a string or not an absolute path is skipped, and why is added to
// *skipped when given.
std::vector<std::filesystem::path> developmentPacksFrom(std::string_view configJson, std::vector<std::string>* skipped);

}  // namespace rp::host::packs
