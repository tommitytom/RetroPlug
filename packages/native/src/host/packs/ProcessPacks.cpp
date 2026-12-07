#include "host/packs/ProcessPacks.hpp"

#include <cstdio>
#include <cstdlib>
#include <exception>
#include <fstream>
#include <iterator>
#include <mutex>
#include <string>

#include "graph/Packages.hpp"
#include "host/packs/PackDirs.hpp"
#include "host/packs/PackDiscovery.hpp"
#include "host/packs/KindsTrial.hpp"
#include "host/packs/ProtocolTrial.hpp"
#include "host/packs/DevelopmentPacks.hpp"
#include "host/rpc/HostRpcService.hpp"

namespace rp::host::packs {

PackTable& processPacks() {
    // A function-local static: built once, under the guard the language gives it, by whichever thread asks first.
    // The data root is the user's, so a development folder inside it is held like an installed one. The protocol and
    // kinds trials are the backend's, which this file is in and the table's library cannot reach. Never destroyed: the
    // packs it loaded stay loaded for the process's life (native code is never unloaded), and an engine on another
    // thread may still read it while exit runs the static destructors.
    static PackTable& table = *new PackTable(rp::graph::productPackages(), defaultPackRoots().data);
    static const bool trialSet = (table.setProtocolTrial(protocolTrial()), table.setKindsTrial(kindsTrial()), true);
    (void)trialSet;
    return table;
}

void ensureLaunchPacks(const std::vector<std::filesystem::path>& devDirs) {
    static std::once_flag once;
    std::call_once(once, [&devDirs] {
        try {
            for (const PackRefusal& refusal :
                 loadLaunchPacks(processPacks(), defaultPackRoots(), devDirs, bundledPackDirs()))
                std::fprintf(stderr, "[packs] %s\n", refusal.reason.c_str());
            // Which folder each pack came from, for a run that must show a pack beside the binary was found (the SDL
            // smoke, a consumer's synced CLI).
            if (const char* verbose = std::getenv("RETROPLUG_PACKS_VERBOSE"); verbose && std::string(verbose) == "1")
                for (const LoadedPack* pack : processPacks().loadedFrom(0))
                    std::fprintf(stderr, "[packs] loaded %s %s from %s\n", pack->manifest.id.c_str(),
                                 pack->manifest.version.c_str(), displayPath(pack->dir).c_str());
        } catch (const std::exception& e) {
            // Reported once and never thrown: this runs inside a plugin's constructor.
            std::fprintf(stderr, "[packs] the launch load failed: %s\n", e.what());
        }
    });
}

std::vector<std::filesystem::path> settingsDevelopmentPacks() {
    const std::filesystem::path dir = resolveUserConfigDir();
    if (dir.empty()) return {};
    std::ifstream in(dir / "config.json", std::ios::binary);
    if (!in) return {};
    const std::string text((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    std::vector<std::string> skipped;
    std::vector<std::filesystem::path> out = developmentPacksFrom(text, &skipped);
    for (const std::string& why : skipped)
        std::fprintf(stderr, "[packs] %s: %s\n", displayPath(dir / "config.json").c_str(), why.c_str());
    return out;
}

void ensureAppLaunchPacks() {
    static std::once_flag once;
    std::call_once(once, [] {
        // Reported once and never thrown: this runs inside a plugin's constructor.
        std::vector<std::filesystem::path> dirs;
        try {
            dirs = settingsDevelopmentPacks();
        } catch (const std::exception& e) {
            std::fprintf(stderr, "[packs] reading Settings' Development packs failed: %s\n", e.what());
        } catch (...) {
            std::fprintf(stderr, "[packs] reading Settings' Development packs failed: unknown error\n");
        }
        ensureLaunchPacks(dirs);
    });
}

}  // namespace rp::host::packs
