// The installer (docs/downloadable-packs-m4a-design.md section 2): an archive unpacked beside the versions, moved into
// place and recorded in one exclusive hold of state.lock; active when this process has not loaded the pack, pending
// when it has; a refusal leaves the data root as it was; a remove waits for the next launch.
//
// Run via `build/bin/retroplug-packs-test "[packs-install]"`.

#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_string.hpp>

#include <algorithm>
#include <chrono>
#include <filesystem>
#include <functional>
#include <fstream>
#include <iterator>
#include <map>
#include <optional>
#include <string>

#include "BareRuntime.hpp"
#include "PackArchives.hpp"
#include "PackTestSupport.hpp"
#include "graph/Packages.hpp"
#include "host/js/PackLoaderCore.hpp"
#include "host/packs/FileLock.hpp"
#include "host/packs/PackDirs.hpp"
#include "host/packs/PackInstall.hpp"
#include "host/packs/PackState.hpp"
#include "host/packs/PackTable.hpp"
#include "host/packs/ProtocolTrial.hpp"

#if !defined(_WIN32)
#include <fcntl.h>
#include <sys/wait.h>
#include <unistd.h>
#endif

namespace fs = std::filesystem;
using Catch::Matchers::ContainsSubstring;
using namespace rp::host::packs;
using namespace rp::host::packs::test;

namespace {

std::string readText(const fs::path& file) {
    std::ifstream in(file, std::ios::binary);
    return std::string(std::istreambuf_iterator<char>(in), {});
}

// Every path under `root` with its bytes ("<dir>" for a folder): the data root byte for byte.
std::map<std::string, std::string> snapshot(const fs::path& root) {
    std::map<std::string, std::string> out;
    std::error_code ec;
    if (!fs::exists(root, ec)) return out;
    for (auto it = fs::recursive_directory_iterator(root, ec); !ec && it != fs::recursive_directory_iterator();
         it.increment(ec))
        out[fs::relative(it->path(), root).generic_string()] = it->is_directory() ? "<dir>" : readText(it->path());
    return out;
}

fs::path archiveOf(const TempDir& tmp, const std::string& id, const std::string& version) {
    return writeArchive(tmp.path() / "in" / (id + "-" + version + ".rppack"), zipOf(packEntries(id, version)));
}

std::optional<InstalledPack> entryOf(const fs::path& root, const std::string& id) {
    std::string why;
    const auto state = readPackState(root, &why);
    REQUIRE(state);
    const InstalledPack* e = state->find(id);
    return e ? std::optional<InstalledPack>(*e) : std::nullopt;
}

}  // namespace

TEST_CASE("a fresh install is active, takes effect now, and its folder is the archive's", "[packs-install]") {
    TempDir tmp;
    PackTable table({}, tmp.roots().data);
    std::string why;
    const auto r = installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why);
    INFO(why);
    REQUIRE(r);
    CHECK(r->id == "instfix");
    CHECK(r->version == "1.0.0");
    CHECK(r->effect == InstallResult::Effect::Now);
    CHECK(r->dir == tmp.roots().data / "instfix" / "1.0.0");
    CHECK(readText(r->dir / "js" / "app.js") == "export default {};\n");
    const auto e = entryOf(tmp.roots().data, "instfix");
    REQUIRE(e);
    CHECK(e->active == "1.0.0");
    CHECK(e->pending.empty());
    // Nothing of the staging is left: no .install/ entry or lock file.
    for (const auto& [path, bytes] : snapshot(tmp.roots().data))
        CHECK((path.find(".install-") == std::string::npos && path.rfind(".install/", 0) != 0));

    // Loaded now, as an installed pack.
    const PackLoad load = loadInstalledNow(table, *r);
    INFO(load.error);
    REQUIRE(load);
    CHECK(load.pack->origin == PackOrigin::Installed);
}

TEST_CASE("a refused archive, or a version installed already, leaves the data root byte for byte", "[packs-install]") {
    TempDir tmp;
    PackTable table({}, tmp.roots().data);
    std::string why;
    REQUIRE(installPack(tmp.roots(), archiveOf(tmp, "keep", "1.0.0"), table, &why));
    const auto before = snapshot(tmp.roots().data);

    auto symlinked = packEntries("instfix", "1.0.0");
    symlinked.push_back({"js/link.js", "/etc/passwd"});
    auto link = zipOf(symlinked);
    markSymlink(link, "js/link.js");
    auto bomb = zipOf(packEntries("instfix", "1.0.0"));
    stateSize(bomb, "js/app.js", 4);
    const std::vector<std::vector<std::uint8_t>> refused = {link, bomb, zipOf({{"js/app.js", "x"}})};
    for (std::size_t i = 0; i < refused.size(); ++i) {
        INFO("archive " << i);
        CHECK_FALSE(installPack(tmp.roots(), writeArchive(tmp.path() / "bad.rppack", refused[i]), table, &why));
        CHECK(snapshot(tmp.roots().data) == before);
    }
    CHECK_FALSE(installPack(tmp.roots(), archiveOf(tmp, "keep", "1.0.0"), table, &why));
    CHECK_THAT(why, ContainsSubstring("pack keep 1.0.0 is installed already: a fix ships as a new version"));
    CHECK(snapshot(tmp.roots().data) == before);
}

TEST_CASE("an install over a loaded pack is pending until the next launch, and a later one replaces it",
          "[packs-install]") {
    TempDir tmp;
    PackTable table({}, tmp.roots().data);
    std::string why;
    const auto first = installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why);
    REQUIRE(first);
    REQUIRE(loadInstalledNow(table, *first));

    const auto second = installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.1"), table, &why);
    INFO(why);
    REQUIRE(second);
    CHECK(second->effect == InstallResult::Effect::Restart);
    CHECK(second->loadedVersion == "1.0.0");
    CHECK(entryOf(tmp.roots().data, "instfix")->pending == "1.0.1");

    const auto third = installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.2"), table, &why);
    REQUIRE(third);
    CHECK(third->effect == InstallResult::Effect::Restart);
    const auto e = entryOf(tmp.roots().data, "instfix");
    CHECK(e->active == "1.0.0");
    CHECK(e->pending == "1.0.2");

    // The next launch's settle switches to it and deletes 1.0.1, which no entry names and nobody holds.
    REQUIRE(settlePackState(tmp.roots().data, &why));
    CHECK(entryOf(tmp.roots().data, "instfix")->active == "1.0.2");
    CHECK_FALSE(fs::exists(tmp.roots().data / "instfix" / "1.0.1"));
}

TEST_CASE("an install over a pack this process never loaded is active now, replacing it", "[packs-install]") {
    TempDir tmp;
    std::string why;
    {
        PackTable other({}, tmp.roots().data);  // another process's install
        REQUIRE(installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), other, &why));
    }
    PackTable table({}, tmp.roots().data);
    const auto r = installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.1"), table, &why);
    REQUIRE(r);
    CHECK(r->effect == InstallResult::Effect::Now);
    const auto e = entryOf(tmp.roots().data, "instfix");
    CHECK(e->active == "1.0.1");
    CHECK(e->pending.empty());
}

TEST_CASE("an install over a pack whose library opened and was refused waits for the next launch", "[packs-install]") {
    TempDir tmp;
    PackTable table(rp::graph::productPackages(), tmp.roots().data);
    REQUIRE_FALSE(table.load(fixture("packfixture-undeclared")));
    std::string why;
    const auto r = installPack(tmp.roots(), archiveOf(tmp, "packfixture-undeclared", "2.0.0"), table, &why);
    INFO(why);
    REQUIRE(r);
    CHECK(r->effect == InstallResult::Effect::Restart);
    CHECK(r->loadedVersion.empty());
}

TEST_CASE("an emptied version folder in the way is cleared, and one a process holds refuses the install",
          "[packs-install]") {
    TempDir tmp;
    PackTable table({}, tmp.roots().data);
    std::string why;
    const fs::path emptied = tmp.roots().data / "instfix" / "1.0.0";
    fs::create_directories(emptied);
    std::ofstream(emptied / "pack.lock").close();
    REQUIRE(installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why));
    CHECK(fs::exists(emptied / "pack.json"));

    const fs::path held = tmp.roots().data / "instfix" / "1.0.1";
    fs::create_directories(held);
    std::ofstream(held / "pack.json").close();
    auto hold = holdVersion(held, &why);
    REQUIRE(hold);
    const auto before = snapshot(tmp.roots().data);
    CHECK_FALSE(installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.1"), table, &why));
    CHECK_THAT(why, ContainsSubstring("is in use by a running RetroPlug"));
    CHECK(snapshot(tmp.roots().data) == before);
    CHECK(entryOf(tmp.roots().data, "instfix")->pending.empty());
}

TEST_CASE("a staging folder a crashed install left is swept by the next install", "[packs-install]") {
    TempDir tmp;
    PackTable table({}, tmp.roots().data);
    const fs::path stale = tmp.roots().data / ".install" / "instfix-999999-0";
    fs::create_directories(stale / "js");
    std::ofstream(tmp.roots().data / ".install" / "instfix-999999-0.lock").close();
    std::string why;
    REQUIRE(installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why));
    CHECK_FALSE(fs::exists(stale));
    CHECK_FALSE(fs::exists(tmp.roots().data / ".install" / "instfix-999999-0.lock"));
}

TEST_CASE("a remove waits for the next launch, and an id that is not installed is refused", "[packs-install]") {
    TempDir tmp;
    PackTable table(rp::graph::productPackages(), tmp.roots().data);
    std::string why;
    const auto first = installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why);
    REQUIRE(first);
    REQUIRE(loadInstalledNow(table, *first));
    REQUIRE(installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.1"), table, &why));

    REQUIRE(removePack(tmp.roots(), "instfix", table, &why));
    const auto e = entryOf(tmp.roots().data, "instfix");
    CHECK(e->remove);
    CHECK(e->pending.empty());

    CHECK_FALSE(removePack(tmp.roots(), "nothere", table, &why));
    CHECK(why == "pack nothere is not installed");
    TempDir fresh;
    CHECK_FALSE(removePack(fresh.roots(), "nothere", table, &why));
    CHECK_FALSE(fs::exists(fresh.roots().data));
    REQUIRE(table.load(fixture("packfixture")));
    CHECK_FALSE(removePack(tmp.roots(), "packfixture", table, &why));
    CHECK_THAT(why, ContainsSubstring("is a development pack"));
    CHECK_THAT(why, ContainsSubstring("--pack, RETROPLUG_PACK_PATH or Settings > Packs > Development Packs"));
}

TEST_CASE("a removed pack's folder goes at the next launch once nobody holds it", "[packs-install]") {
    TempDir tmp;
    std::string why;
    {
        PackTable table({}, tmp.roots().data);
        REQUIRE(installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why));
        REQUIRE(removePack(tmp.roots(), "instfix", table, &why));
    }
    REQUIRE(settlePackState(tmp.roots().data, &why));
    CHECK_FALSE(entryOf(tmp.roots().data, "instfix"));
    CHECK_FALSE(fs::exists(tmp.roots().data / "instfix"));
}

TEST_CASE("a keep cancels a remove, and refuses an unmarked, an unknown or an uninstalled id", "[packs-install]") {
    TempDir tmp;
    PackTable table(rp::graph::productPackages(), tmp.roots().data);
    std::string why;
    REQUIRE(installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why));
    CHECK_FALSE(keepPack(tmp.roots(), "instfix", &why));
    CHECK(why == "pack instfix is not marked for removal");

    REQUIRE(removePack(tmp.roots(), "instfix", table, &why));
    REQUIRE(keepPack(tmp.roots(), "instfix", &why));
    const auto e = entryOf(tmp.roots().data, "instfix");
    REQUIRE(e);
    CHECK_FALSE(e->remove);
    CHECK(e->active == "1.0.0");

    CHECK_FALSE(keepPack(tmp.roots(), "nothere", &why));
    CHECK(why == "pack nothere is not installed");
    TempDir fresh;
    CHECK_FALSE(keepPack(fresh.roots(), "nothere", &why));
    CHECK(why == "pack nothere is not installed");
    CHECK_FALSE(fs::exists(fresh.roots().data));  // a refused keep creates nothing
}

TEST_CASE("a kept pack's folder stays at the next launch", "[packs-install]") {
    TempDir tmp;
    std::string why;
    {
        PackTable table({}, tmp.roots().data);
        REQUIRE(installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why));
        REQUIRE(removePack(tmp.roots(), "instfix", table, &why));
        REQUIRE(keepPack(tmp.roots(), "instfix", &why));
    }
    REQUIRE(settlePackState(tmp.roots().data, &why));
    CHECK(entryOf(tmp.roots().data, "instfix"));
    CHECK(fs::exists(tmp.roots().data / "instfix" / "1.0.0" / "pack.json"));
}

TEST_CASE("the keep hook answers JSON, and the state hook carries each loaded pack's licence and source",
          "[packs-install]") {
    TempDir tmp;
    ScopedEnv data("RETROPLUG_PACKS_DIR", tmp.roots().data.string());
    ScopedEnv cache("RETROPLUG_PACKS_CACHE_DIR", tmp.roots().cache.string());
    PackTable table({}, tmp.roots().data);
    BareRuntime rt;
    rp::host::installPackGlobals(rt.ctx, table, nullptr, 0, true);
    const auto call = [&](const std::string& expr) {
        return rt.eval("globalThis.__pt = " + expr + ";", JS_EVAL_TYPE_GLOBAL);
    };
    const std::string file = archiveOf(tmp, "instfix", "1.0.0").generic_string();
    REQUIRE_THAT(call("__rp_packInstall('" + file + "')"), ContainsSubstring(R"("takesEffect":"now")"));
    CHECK_THAT(call("__rp_packState()"),
               ContainsSubstring(
                   R"("overridesInstalled":false,"license":"MIT",)"
                   R"("source":"packages/native/test/packs"})"));
    CHECK(call("__rp_packKeep('instfix')") == R"({"refused":"pack instfix is not marked for removal"})");
    CHECK(call("__rp_packRemove('instfix')") == R"({"removed":"instfix"})");
    CHECK(call("__rp_packKeep('instfix')") == R"({"kept":"instfix"})");
    CHECK_THAT(call("__rp_packState()"), ContainsSubstring(R"({"id":"instfix","active":"1.0.0"})"));
}

TEST_CASE("a root with no data folder refuses an install", "[packs-install]") {
    TempDir tmp;
    PackTable table;
    std::string why;
    CHECK_FALSE(installPack(PackRoots{}, archiveOf(tmp, "instfix", "1.0.0"), table, &why));
    CHECK_THAT(why, ContainsSubstring("there is no packs folder to install into"));
}

TEST_CASE("an install clears a staging folder a crashed install's name left behind", "[packs-install]") {
    TempDir tmp;
    PackTable table({}, tmp.roots().data);
    // The serial is process-wide, so every name this install can take holds a stale file.
    for (int k = 0; k < 256; ++k) {
        const std::string name = "instfix-" + std::to_string(rp::currentProcessId()) + "-" + std::to_string(k);
        const fs::path stale = tmp.roots().data / ".install" / name;
        fs::create_directories(stale / "js");
        std::ofstream(stale / "js" / "stale.js") << "stale";
    }
    std::string why;
    const auto r = installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why);
    INFO(why);
    REQUIRE(r);
    CHECK(fs::exists(r->dir / "js" / "app.js"));
    CHECK_FALSE(fs::exists(r->dir / "js" / "stale.js"));
}

TEST_CASE("the sweep spares a staging folder whose installer is at work", "[packs-install]") {
    TempDir tmp;
    PackTable table({}, tmp.roots().data);
    const fs::path live = tmp.roots().data / ".install" / "instfix-999998-0";
    fs::create_directories(live / "js");
    std::string why;
    auto lock = FileLock::acquire(tmp.roots().data / ".install" / "instfix-999998-0.lock", FileLock::Mode::Exclusive,
                                  false, &why);
    REQUIRE(lock);
    REQUIRE(installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why));
    CHECK(fs::exists(live));
    CHECK(fs::exists(tmp.roots().data / ".install" / "instfix-999998-0.lock"));
}

TEST_CASE("a settle between an install's unpack and its hold cannot take the id's folder from under it",
          "[packs-install]") {
    TempDir tmp;
    PackTable table({}, tmp.roots().data);
    std::string why;
    REQUIRE(writePackState(tmp.roots().data, PackState{}, &why));
    bool paused = false;
    // The old window (between mkdir of the id and the staging lock's open) is before the unpack, so a seam after the
    // unpack cannot reach it; this holds the structural property instead: nothing of the id exists outside the hold.
    bool idFolderBeforeHold = true;
    bool stagedUnderInstall = false;
    struct Unhook {
        ~Unhook() { installPauseForTest() = nullptr; }
    } unhook;
    // Where another process's launch can settle: after the unpack, before the install's state.lock hold.
    installPauseForTest() = [&] {
        paused = true;
        idFolderBeforeHold = fs::exists(tmp.roots().data / "instfix");
        std::error_code ec;
        for (fs::directory_iterator it(tmp.roots().data / ".install", ec); !ec && it != fs::directory_iterator();
             it.increment(ec))
            if (it->is_directory() && fs::exists(it->path() / "pack.json")) stagedUnderInstall = true;
        std::string w;
        CHECK(settlePackState(tmp.roots().data, &w));
    };
    const auto r = installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why);
    INFO(why);
    CHECK(paused);
    CHECK_FALSE(idFolderBeforeHold);  // nothing of the id exists outside the hold, so a settle can remove nothing of it
    CHECK(stagedUnderInstall);
    REQUIRE(r);
    CHECK(fs::exists(tmp.roots().data / "instfix" / "1.0.0" / "pack.json"));
}

TEST_CASE("a settle that sweeps a staging lock file the installer has opened but not locked does not fail the install",
          "[packs-install]") {
    TempDir tmp;
    PackTable table({}, tmp.roots().data);
    std::string why;
    int fired = 0;
    struct Unhook {
        ~Unhook() { installStagingLockOpenForTest() = nullptr; }
    } unhook;
    installStagingLockOpenForTest() = [&] {
        if (fired++ == 0) sweepAbandonedStaging(tmp.roots().data);
    };
    const auto r = installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why);
    INFO(why);
    REQUIRE(r);
    CHECK(fired >= 1);
    CHECK(fs::exists(tmp.roots().data / "instfix" / "1.0.0" / "pack.json"));
    std::error_code ec;
    CHECK(fs::directory_iterator(tmp.roots().data / ".install", ec) == fs::directory_iterator());
}

TEST_CASE("a staging lock file held by a sweep when the installer locks it does not fail the install",
          "[packs-install]") {
    TempDir tmp;
    PackTable table({}, tmp.roots().data);
    std::string why;
    int fired = 0;
    std::optional<FileLock> sweeping;
    struct Unhook {
        ~Unhook() { installStagingLockOpenForTest() = nullptr; }
    } unhook;
    installStagingLockOpenForTest() = [&] {
        if (fired++ != 0) return;
        std::error_code ec;
        for (fs::directory_iterator it(tmp.roots().data / ".install", ec); !ec && it != fs::directory_iterator();
             it.increment(ec))
            if (it->path().extension() == ".lock")
                sweeping = FileLock::acquire(it->path(), FileLock::Mode::Exclusive, false, nullptr);
    };
    const auto r = installPack(tmp.roots(), archiveOf(tmp, "instfix", "1.0.0"), table, &why);
    sweeping.reset();
    INFO(why);
    REQUIRE(r);
    CHECK(fired >= 1);
    CHECK(fs::exists(tmp.roots().data / "instfix" / "1.0.0" / "pack.json"));
    std::error_code ec;
    CHECK(fs::directory_iterator(tmp.roots().data / ".install", ec) == fs::directory_iterator());
}

#if !defined(_WIN32)
TEST_CASE("processes installing into one packs folder at once while another settles leave a valid state.json",
          "[packs-install]") {
    TempDir tmp;
    const fs::path root = tmp.roots().data;
    std::string why;
    REQUIRE(writePackState(root, PackState{}, &why));
    // Archives first, in the parent: two versions of one id, and ten ids for each of two children.
    const fs::path one = archiveOf(tmp, "concfix", "1.0.0");
    const fs::path two = archiveOf(tmp, "concfix", "1.1.0");
    std::vector<fs::path> many[2];
    for (int c = 0; c < 2; ++c)
        for (int j = 0; j < 10; ++j)
            many[c].push_back(archiveOf(tmp, "conc" + std::to_string(c) + "x" + std::to_string(j), "1.0.0"));
    // fork carries PackState.test.cpp's single-threaded assumption: no other thread runs in this process here.
    std::vector<pid_t> children;
    const auto spawn = [&](auto&& body) {
        const pid_t pid = fork();
        REQUIRE(pid >= 0);
        if (pid == 0) _exit(body() ? 0 : 1);
        children.push_back(pid);
    };
    const auto installAll = [&](const std::vector<fs::path>& archives) {
        PackTable table({}, root);
        for (const fs::path& a : archives) {
            std::string w;
            if (!installPack(tmp.roots(), a, table, &w)) return false;
        }
        return true;
    };
    // The settler runs first and until the parent has reaped every installer, so its settles overlap the installs.
    int done[2];
    REQUIRE(pipe(done) == 0);
    spawn([&] {
        fcntl(done[0], F_SETFL, O_NONBLOCK);
        const auto start = std::chrono::steady_clock::now();
        char byte = 0;
        do {
            std::string w;
            if (!settlePackState(root, &w)) return false;
            usleep(200);
        } while (read(done[0], &byte, 1) != 1 && std::chrono::steady_clock::now() - start < std::chrono::seconds(60));
        return true;
    });
    spawn([&] { return installAll({one}); });
    spawn([&] { return installAll({two}); });
    spawn([&] { return installAll(many[0]); });
    spawn([&] { return installAll(many[1]); });
    // The installers (children 1 to 4) are reaped first; then the settler is told to finish and reaped.
    const auto reap = [&](std::size_t i) {
        int status = 0;
        REQUIRE(waitpid(children[i], &status, 0) == children[i]);
        CHECK((WIFEXITED(status) && WEXITSTATUS(status) == 0));
    };
    for (std::size_t i = 1; i < children.size(); ++i) reap(i);
    const char byte = 1;
    REQUIRE(write(done[1], &byte, 1) == 1);
    reap(0);
    close(done[0]);
    close(done[1]);
    const auto state = readPackState(root, &why);
    INFO(why);
    REQUIRE(state);
    CHECK(state->packs.size() == 21);
    for (const InstalledPack& p : state->packs) {
        INFO(p.id);
        CHECK(fs::exists(root / p.id / p.active / "pack.json"));
        CHECK(fs::exists(root / p.id / p.active / "js" / "app.js"));
    }
    const InstalledPack* conc = state->find("concfix");
    REQUIRE(conc);
    CHECK((conc->active == "1.0.0" || conc->active == "1.1.0"));
    std::error_code ec;
    CHECK((!fs::exists(root / ".install", ec) || fs::is_empty(root / ".install", ec)));
}
#endif

namespace {

// The <id>-<version>.rppack retroplug_pack() wrote under build/packs/.
fs::path builtArchive(const std::string& id, const std::string& version) {
    const fs::path file = fs::path(RP_PACKS_BUILD_DIR) / (id + "-" + version + ".rppack");
    REQUIRE(fs::is_regular_file(file));
    return file;
}

// Whether `a` and `b` hold the same files with the same bytes (a process's pack.lock aside).
bool sameTree(const fs::path& a, const fs::path& b) {
    auto files = [](const fs::path& root) {
        auto all = snapshot(root);
        all.erase("pack.lock");
        return all;
    };
    return files(a) == files(b);
}

}  // namespace

TEST_CASE("the .rppack retroplug_pack() writes installs as its folder, and the fixture one loads", "[packs-install]") {
    if (currentPlatform().empty()) SKIP("this platform builds no pack folder, so no archive");
    TempDir tmp;
    PackTable table(rp::graph::productPackages(), tmp.roots().data);
    table.setProtocolTrial(rp::host::packs::protocolTrial());  // consolefix has a protocol half
    std::string why;
    for (const auto& [id, version] : {std::pair<std::string, std::string>{"trackfix", "1.0.0"},
                                      std::pair<std::string, std::string>{"consolefix", "1.0.0"}}) {
        INFO(id);
        const auto r = installPack(tmp.roots(), builtArchive(id, version), table, &why);
        INFO(why);
        REQUIRE(r);
        CHECK(r->version == version);
        CHECK(r->effect == InstallResult::Effect::Now);
        CHECK(sameTree(r->dir, fs::path(RP_PACKS_BUILD_DIR) / id / r->version));
        if (id == "trackfix") {
            CHECK(fs::exists(r->dir / "roms" / "trackfix.rpfix"));
            CHECK(fs::exists(r->dir / "roms" / "trackfix-2.rpfix"));
        }
    }
    const auto fixture = entryOf(tmp.roots().data, "consolefix");
    REQUIRE(fixture);
    InstallResult installed{"consolefix", fixture->active, tmp.roots().data / "consolefix" / fixture->active,
                            InstallResult::Effect::Now, {}};
    const PackLoad load = loadInstalledNow(table, installed);
    INFO(load.error);
    REQUIRE(load);
    CHECK(load.pack->origin == PackOrigin::Installed);
    const auto& platforms = load.pack->manifest.providesPlatforms;
    CHECK(std::find(platforms.begin(), platforms.end(), "fixture") != platforms.end());
}

TEST_CASE("the install, remove and state hooks answer JSON over this process's table", "[packs-install]") {
    TempDir tmp;
    ScopedEnv data("RETROPLUG_PACKS_DIR", tmp.roots().data.string());
    ScopedEnv cache("RETROPLUG_PACKS_CACHE_DIR", tmp.roots().cache.string());
    PackTable table({}, tmp.roots().data);
    BareRuntime rt;
    rp::host::installPackGlobals(rt.ctx, table, nullptr, 0, true);
    const auto call = [&](const std::string& expr) {
        return rt.eval("globalThis.__pt = " + expr + ";", JS_EVAL_TYPE_GLOBAL);
    };
    const std::string first = archiveOf(tmp, "instfix", "1.0.0").generic_string();
    // The answer spells dir as displayPath does, JSON-escaped (a Windows path carries backslashes).
    std::string dir;
    for (const char c : displayPath(tmp.roots().data / "instfix" / "1.0.0")) {
        if (c == '\\' || c == '"') dir += '\\';
        dir += c;
    }

    CHECK(call("__rp_packInstall('" + first + "')") ==
          R"({"id":"instfix","version":"1.0.0","dir":")" + dir +
              R"(","takesEffect":"now","load":{"loaded":"instfix"}})");
    CHECK(table.find("instfix") != nullptr);
    const std::string second = archiveOf(tmp, "instfix", "1.0.1").generic_string();
    CHECK_THAT(call("__rp_packInstall('" + second + "')"),
               ContainsSubstring(R"("takesEffect":"restart","loadedVersion":"1.0.0"})"));
    CHECK_THAT(call("__rp_packInstall('" + second + "')"), ContainsSubstring(R"({"refused":"pack instfix 1.0.1 is)"));

    const std::string state = call("__rp_packState()");
    CHECK_THAT(state, ContainsSubstring(R"("installed":[{"id":"instfix","active":"1.0.0","pending":"1.0.1"}])"));
    CHECK_THAT(state, ContainsSubstring(R"("loaded":[{"id":"instfix","name":"instfix","version":"1.0.0","dir":")"));
    CHECK_THAT(state, ContainsSubstring(R"("origin":"installed","overridesInstalled":false,)"));

    CHECK(call("__rp_packRemove('instfix')") == R"({"removed":"instfix"})");
    CHECK(call("__rp_packRemove('nothere')") == R"({"refused":"pack nothere is not installed"})");
    CHECK_THAT(call("__rp_packState()"), ContainsSubstring(R"({"id":"instfix","active":"1.0.0","remove":true})"));
}

TEST_CASE("an expected id and version install an archive that is that and refuse any other", "[packs-install]") {
    TempDir tmp;
    PackTable table({}, tmp.roots().data);
    std::string why;
    const fs::path archive = archiveOf(tmp, "instfix", "1.0.0");

    SECTION("the archive the index named installs") {
        const InstallExpect expect{"instfix", "1.0.0"};
        const auto r = installPack(tmp.roots(), archive, table, &why, {}, &expect);
        INFO(why);
        REQUIRE(r);
        CHECK(r->effect == InstallResult::Effect::Now);
        CHECK(fs::exists(tmp.roots().data / "instfix" / "1.0.0" / "pack.json"));
    }
    SECTION("another version is refused before anything is written") {
        const auto before = snapshot(tmp.roots().data);
        const InstallExpect expect{"instfix", "1.0.1"};
        CHECK_FALSE(installPack(tmp.roots(), archive, table, &why, {}, &expect));
        CHECK(why == "the archive is instfix 1.0.0, not the instfix 1.0.1 the index named");
        CHECK(snapshot(tmp.roots().data) == before);
        CHECK_FALSE(fs::exists(tmp.roots().data / ".install"));
    }
    SECTION("another id is refused before anything is written") {
        const auto before = snapshot(tmp.roots().data);
        const InstallExpect expect{"other", "1.0.0"};
        CHECK_FALSE(installPack(tmp.roots(), archive, table, &why, {}, &expect));
        CHECK(why == "the archive is instfix 1.0.0, not the other 1.0.0 the index named");
        CHECK(snapshot(tmp.roots().data) == before);
        CHECK_FALSE(fs::exists(tmp.roots().data / ".install"));
    }
}

TEST_CASE("the install hook takes an id and version together, and __rp_packHost names the platform and roots",
          "[packs-install]") {
    TempDir tmp;
    ScopedEnv data("RETROPLUG_PACKS_DIR", tmp.roots().data.string());
    ScopedEnv cache("RETROPLUG_PACKS_CACHE_DIR", tmp.roots().cache.string());
    PackTable table({}, tmp.roots().data);
    BareRuntime rt;
    rp::host::installPackGlobals(rt.ctx, table, nullptr, 0, true);
    const auto call = [&](const std::string& expr) {
        return rt.eval("globalThis.__pt = " + expr + ";", JS_EVAL_TYPE_GLOBAL);
    };
    const auto caught = [&](const std::string& args) {
        return call("(() => { try { return __rp_packInstall(" + args + "); } catch (e) { return e.name + ': ' + "
                    "e.message; } })()");
    };
    const std::string file = archiveOf(tmp, "instfix", "1.0.0").generic_string();
    const std::string quoted = "'" + file + "'";
    const std::string usage = "TypeError: __rp_packInstall(file, id, version) takes the id and version together, as "
                              "strings";

    CHECK(caught(quoted + ", 'instfix', '1.0.1'") ==
          R"({"refused":"the archive is instfix 1.0.0, not the instfix 1.0.1 the index named"})");
    CHECK(caught(quoted + ", 'other', '1.0.0'") ==
          R"({"refused":"the archive is instfix 1.0.0, not the other 1.0.0 the index named"})");
    CHECK(caught(quoted + ", 'instfix'") == usage);
    CHECK(caught(quoted + ", 'instfix', 7") == usage);
    CHECK(caught(quoted + ", undefined") == usage);
    CHECK_FALSE(fs::exists(tmp.roots().data / "instfix"));
    CHECK_THAT(caught(quoted + ", 'instfix', '1.0.0'"), ContainsSubstring(R"("takesEffect":"now")"));

    const std::string host = call("__rp_packHost()");
    const auto escaped = [](const std::string& s) {
        std::string out;
        for (const char c : s) {
            if (c == '\\' || c == '"') out += '\\';
            out += c;
        }
        return out;
    };
    CHECK(host == R"({"platform":")" + std::string(currentPlatform()) + R"(","data":")" +
                      escaped(displayPath(tmp.roots().data)) + R"(","cache":")" +
                      escaped(displayPath(tmp.roots().cache)) + R"("})");
}
