#pragma once

#include <filesystem>
#include <optional>
#include <string>

#include "host/packs/PackArchive.hpp"
#include "host/packs/PackDirs.hpp"
#include "host/packs/PackTable.hpp"

// Installing and removing packs (docs/downloadable-packs-m4a-design.md section 2), on PackState.hpp's install contract.
// The archive is checked whole first (PackArchive::open), then unpacked into packs/<id>/.install-<pid>-<n>/ (held by
// the lock file beside it, so a later install can tell a crashed one's leftovers from one at work), then, within one
// exclusive hold of state.lock: the version is checked again, an unnamed folder in the way is deleted unless a process
// holds it, the staging folder is renamed to packs/<id>/<version>/ and state.json records it. A failure removes what
// the install made and leaves state.json as it was. Two processes installing at once are M5d's.
namespace rp::host::packs {

struct InstallResult {
    std::string           id, version;
    std::filesystem::path dir;  // packs/<id>/<version>/
    // Now: recorded active, since this process never loaded the id; the caller loads it (loadInstalledNow). Restart:
    // recorded pending (active when state.json has no entry for the id), since this process loaded the id or opened a
    // library of it (native code is never unloaded, and a JS context caches a pack's halves by name), so the next
    // launch switches to it.
    enum class Effect { Now, Restart } effect = Effect::Now;
    std::string           loadedVersion;  // for Restart, the version this process loaded (empty when it loaded none)
};

// The archive installed under roots.data; nothing, with the reason in *why, for a refusal (PackState.hpp's convention).
// `table` is this process's (what it has loaded decides Now or Restart). The same version, active or pending, is
// refused: a running process may hold its folder, so a fix ships as a new version.
std::optional<InstallResult> installPack(const PackRoots& roots, const std::filesystem::path& archive,
                                         const PackTable& table, std::string* why, const InstallLimits& limits = {});

// `id` marked to be removed at the next launch, its pending version cleared. An id state.json does not name is refused;
// for a development pack `table` loaded, the refusal says where it came from.
bool removePack(const PackRoots& roots, const std::string& id, const PackTable& table, std::string* why);

// `id`'s removal at the next launch cancelled, as Settings > Packs' Keep does (docs/downloadable-packs-m4b-design.md
// section 1). An id state.json does not name, or one not marked for removal, is refused; with no state.json nothing is
// created. A pending version the remove cleared is not restored. Every launch settles, so a keep reaches a removal only
// in a process that has not launched since it was marked.
bool keepPack(const PackRoots& roots, const std::string& id, std::string* why);

// A Now install loaded into `table` as an installed pack (its folder held as an installed one is).
PackLoad loadInstalledNow(PackTable& table, const InstallResult& installed);

}  // namespace rp::host::packs
