#include "host/packs/PackInstall.hpp"

#include <atomic>
#include <vector>

#include "host/packs/FileLock.hpp"
#include "host/packs/PackState.hpp"

#if defined(_WIN32)
#include <process.h>
#define RP_GETPID _getpid
#else
#include <unistd.h>
#define RP_GETPID getpid
#endif

namespace fs = std::filesystem;

namespace rp::host::packs {

namespace {

// A '.'-prefixed name, so a settle leaves the folder alone (PackState.hpp).
constexpr const char* kStagingPrefix = ".install-";

bool refuse(std::string* why, std::string reason) {
    if (why) *why = std::move(reason);
    return false;
}

fs::path lockFileOf(const fs::path& staging) {
    fs::path lock = staging;
    lock += ".lock";
    return lock;
}

// Every staging folder under `packDir` whose installer is gone (its lock file can be taken: a crashed install's),
// removed with its lock file. Called within the exclusive state.lock hold; an install at work holds its own lock file.
void sweepAbandonedStaging(const fs::path& packDir) {
    std::error_code ec;
    std::vector<fs::path> staged;
    for (fs::directory_iterator it(packDir, ec); !ec && it != fs::directory_iterator(); it.increment(ec)) {
        std::error_code typeEc;
        if (displayPath(it->path().filename()).rfind(kStagingPrefix, 0) == 0 && it->is_directory(typeEc))
            staged.push_back(it->path());
    }
    for (const fs::path& dir : staged) {
        const fs::path lockFile = lockFileOf(dir);
        auto lock = FileLock::acquire(lockFile, FileLock::Mode::Exclusive, false, nullptr);
        if (!lock) continue;  // its installer is at work
        std::error_code removeEc;
        fs::remove_all(dir, removeEc);
        lock.reset();
        fs::remove(lockFile, removeEc);
    }
}

bool installedAlready(const PackState& state, const PackManifest& m) {
    const InstalledPack* e = state.find(m.id);
    return e && (e->active == m.version || e->pending == m.version);
}

}  // namespace

std::optional<InstallResult> installPack(const PackRoots& roots, const fs::path& archive, const PackTable& table,
                                         std::string* why, const InstallLimits& limits) {
    if (roots.data.empty()) {
        refuse(why, "there is no packs folder to install into (set RETROPLUG_PACKS_DIR, or HOME / LOCALAPPDATA)");
        return std::nullopt;
    }
    auto pack = PackArchive::open(archive, limits, why);
    if (!pack) return std::nullopt;
    const PackManifest& m = pack->manifest();
    const std::string again = "pack " + m.id + " " + m.version + " is installed already: a fix ships as a new version";
    {
        const auto state = readPackState(roots.data, why);
        if (!state) return std::nullopt;
        if (installedAlready(*state, m)) return refuse(why, again), std::nullopt;
    }

    const fs::path packDir = roots.data / m.id;
    static std::atomic<unsigned> serial{0};
    const fs::path staging = packDir / (std::string(kStagingPrefix) + std::to_string(RP_GETPID()) + "-" +
                                        std::to_string(serial.fetch_add(1)));
    std::error_code ec;
    fs::create_directories(packDir, ec);
    if (ec) return refuse(why, "cannot make " + displayPath(packDir) + ": " + ec.message()), std::nullopt;
    auto installing = FileLock::acquire(lockFileOf(staging), FileLock::Mode::Exclusive, false, why);
    if (!installing) return std::nullopt;
    // What every exit after this point undoes: the staging folder (gone already once it was moved) and its lock file.
    const auto cleanUp = [&] {
        std::error_code removeEc;
        fs::remove_all(staging, removeEc);
        installing.reset();
        fs::remove(lockFileOf(staging), removeEc);
        fs::remove(packDir, removeEc);  // only when empty: a folder this install made for nothing
    };
    // Holding the lock file proves no live installer owns this name, so a folder here is a crashed install's (a pid
    // can be reused, and the serial starts at 0 in every process).
    fs::remove_all(staging, ec);
    if (ec) {
        refuse(why, "cannot clear " + displayPath(staging) + ": " + ec.message());
        return cleanUp(), std::nullopt;
    }
    if (!pack->unpackTo(staging, why)) return cleanUp(), std::nullopt;

    auto hold = lockPackState(roots.data, FileLock::Mode::Exclusive, why);
    if (!hold) return cleanUp(), std::nullopt;
    sweepAbandonedStaging(packDir);
    const auto state = readPackState(roots.data, *hold, why);
    if (!state) return cleanUp(), std::nullopt;
    if (installedAlready(*state, m)) return refuse(why, again), cleanUp(), std::nullopt;
    const fs::path target = packDir / m.version;
    if (fs::exists(target, ec) && !deleteUnheldVersion(target, *hold)) {
        refuse(why, displayPath(target) + " is in use by a running RetroPlug, which loaded it before it was removed: "
                                          "quit it, then install again");
        return cleanUp(), std::nullopt;
    }
    fs::rename(staging, target, ec);
    if (ec) {
        refuse(why, "cannot move the unpacked pack to " + displayPath(target) + ": " + ec.message());
        return cleanUp(), std::nullopt;
    }

    InstallResult result{m.id, m.version, target, InstallResult::Effect::Now, {}};
    if (const LoadedPack* loaded = table.find(m.id)) {
        result.effect = InstallResult::Effect::Restart;
        result.loadedVersion = loaded->manifest.version;
    } else if (table.libraryOpened(m.id)) {
        result.effect = InstallResult::Effect::Restart;
    }
    const bool recorded = updatePackState(
        roots.data, *hold,
        [&](PackState& s) {
            InstalledPack* e = s.find(m.id);
            if (!e) {
                s.packs.push_back({m.id, m.version, "", false});
                return true;
            }
            e->remove = false;
            if (result.effect == InstallResult::Effect::Now) {
                e->active = m.version;
                e->pending.clear();
            } else {
                e->pending = m.version;
            }
            return true;
        },
        why);
    if (!recorded) {
        std::error_code removeEc;
        fs::remove_all(target, removeEc);
        return cleanUp(), std::nullopt;
    }
    cleanUp();  // the lock file; the staging folder is the version folder now
    return result;
}

bool removePack(const PackRoots& roots, const std::string& id, const PackTable& table, std::string* why) {
    if (roots.data.empty()) return refuse(why, "pack " + id + " is not installed");
    bool known = false;
    std::error_code existsEc;
    // No state.json, nothing installed: a refused remove must not create the data root or its lock file.
    const bool ok = !fs::exists(roots.data / "state.json", existsEc) || updatePackState(
        roots.data,
        [&](PackState& s) {
            InstalledPack* e = s.find(id);
            if (!e) return false;
            known = true;
            if (e->remove && e->pending.empty()) return false;
            e->remove = true;
            e->pending.clear();
            return true;
        },
        why);
    if (!ok) return false;
    if (known) return true;
    if (const LoadedPack* loaded = table.find(id); loaded && loaded->origin == PackOrigin::Development)
        return refuse(why, "pack " + id + " is a development pack (" + displayPath(loaded->dir) +
                               ", from --pack, RETROPLUG_PACK_PATH or Settings > Packs > Development Packs), not an "
                               "installed one: take it off the pack path or the Development Packs list");
    return refuse(why, "pack " + id + " is not installed");
}

bool keepPack(const PackRoots& roots, const std::string& id, std::string* why) {
    std::error_code existsEc;
    if (roots.data.empty() || !fs::exists(roots.data / "state.json", existsEc))
        return refuse(why, "pack " + id + " is not installed");
    enum class Found { No, NotMarked, Kept } found = Found::No;
    const bool ok = updatePackState(
        roots.data,
        [&](PackState& s) {
            InstalledPack* e = s.find(id);
            if (!e) return false;
            if (!e->remove) {
                found = Found::NotMarked;
                return false;
            }
            found = Found::Kept;
            e->remove = false;
            return true;
        },
        why);
    if (!ok) return false;
    if (found == Found::No) return refuse(why, "pack " + id + " is not installed");
    if (found == Found::NotMarked) return refuse(why, "pack " + id + " is not marked for removal");
    return true;
}

PackLoad loadInstalledNow(PackTable& table, const InstallResult& installed) {
    return table.load(PackCandidate{installed.dir, PackOrigin::Installed, false, nullptr, installed.id});
}

}  // namespace rp::host::packs
