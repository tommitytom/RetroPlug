#pragma once

#include <filesystem>
#include <functional>
#include <optional>
#include <string>

#include "host/packs/PackArchive.hpp"
#include "host/packs/PackDirs.hpp"
#include "host/packs/PackTable.hpp"

// Installing and removing packs (docs/downloadable-packs-m4a-design.md section 2), on PackState.hpp's install contract.
// The archive is checked whole first (PackArchive::open), then unpacked into packs/.install/<id>-<pid>-<n>/ (held by
// the lock file beside it, so a later install or a settle can tell a crashed one's leftovers from one at work), then,
// within one exclusive hold of state.lock: the version is checked again, an unnamed folder in the way is deleted unless
// a process holds it, the id's folder is made, the staging folder is renamed to packs/<id>/<version>/ and state.json
// records it. A failure removes what the install made (an empty id folder it made included) and leaves state.json as
// it was. Staging outside the id's folder, and the id's folder made only within the hold, are what let installs and
// settles of several processes run at once (docs/downloadable-packs-m5d-design.md).
namespace rp::host::packs {

// What an index promised the archive is (docs/downloadable-packs-part4-design.md section 2): an archive naming another
// id or version is refused before anything is written.
struct InstallExpect {
    std::string id, version;
};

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
// With `expect`, an archive naming another id or version is refused before anything is written.
std::optional<InstallResult> installPack(const PackRoots& roots, const std::filesystem::path& archive,
                                         const PackTable& table, std::string* why, const InstallLimits& limits = {},
                                         const InstallExpect* expect = nullptr);

// `id` marked to be removed at the next launch, its pending version cleared. An id state.json does not name is refused;
// for a development pack `table` loaded, the refusal says where it came from.
bool removePack(const PackRoots& roots, const std::string& id, const PackTable& table, std::string* why);

// `id`'s removal at the next launch cancelled, as Settings > Packs' Keep does (docs/downloadable-packs-m4b-design.md
// section 1). An id state.json does not name, or one not marked for removal, is refused; with no state.json nothing is
// created. A pending version the remove cleared is not restored. Every launch settles, so a keep reaches a removal only
// in a process that has not launched since it was marked.
bool keepPack(const PackRoots& roots, const std::string& id, std::string* why);

// A test's seam: when set, installPack calls it on its own thread after the unpack and before it takes the state.lock
// hold, which is where another process's settle can run. Unset in every host.
std::function<void()>& installPauseForTest();

// A test's seam: when set, installPack calls it after the staging lock file is opened and before it is locked, which
// is where another process's settle can take the file for an orphan. Unset in every host.
std::function<void()>& installStagingLockOpenForTest();

// A Now install loaded into `table` as an installed pack (its folder held as an installed one is).
PackLoad loadInstalledNow(PackTable& table, const InstallResult& installed);

}  // namespace rp::host::packs
