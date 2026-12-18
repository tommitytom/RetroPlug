// state.json and the version locks (docs/downloadable-packs-loading-design.md section 1): the state round-trips and is
// replaced atomically, a newer one is left alone, concurrent writers each land, a version folder is in use while a
// process holds it, and a launch settles pending updates and removals. Every case runs on a TempDir.
//
// Run via `pnpm test:plugin packs-test` or `build/bin/retroplug-packs-test "[packs-folders]"`.

#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_string.hpp>

#include <algorithm>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <string>
#include <thread>
#include <vector>

#include "PackTestSupport.hpp"
#include "host/packs/FileLock.hpp"
#include "host/packs/PackState.hpp"

#if defined(_WIN32)
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#endif
#if !defined(_WIN32)
#include <csignal>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>
#endif

namespace fs = std::filesystem;
using Catch::Matchers::ContainsSubstring;
using namespace rp::host::packs;
using rp::host::packs::test::TempDir;

namespace {

void writeText(const fs::path& file, const std::string& text) {
    fs::create_directories(file.parent_path());
    std::ofstream(file, std::ios::binary) << text;
}

std::string readText(const fs::path& file) {
    std::ifstream in(file, std::ios::binary);
    return std::string((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
}

// The file's identity, which a rewrite (a temporary renamed over it) changes and an untouched file keeps. A timestamp
// would not do: it can match across two writes inside the file system's granularity.
#if defined(_WIN32)
std::string fileIdentity(const fs::path& file) {
    HANDLE h = CreateFileW(file.c_str(), 0, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr,
                           OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return {};
    FILE_ID_INFO id{};
    const bool ok = GetFileInformationByHandleEx(h, FileIdInfo, &id, sizeof id) != 0;
    CloseHandle(h);
    return ok ? std::string(reinterpret_cast<const char*>(&id), sizeof id) : std::string();
}
#else
std::string fileIdentity(const fs::path& file) {
    struct stat st {};
    return ::stat(file.c_str(), &st) == 0 ? std::to_string(st.st_ino) : std::string();
}
#endif

}  // namespace

TEST_CASE("state.json round-trips, is replaced atomically, and a newer one is left alone", "[packs-folders]") {
    TempDir tmp;
    const fs::path root = tmp.roots().data;
    std::string why;
    // No file is an empty state.
    auto empty = readPackState(root, &why);
    REQUIRE(empty);
    CHECK(empty->packs.empty());

    PackState state;
    state.packs.push_back({"consolefix", "1.2.0", "1.3.0", false});
    state.packs.push_back({"risa", "2.3.0", "", true});
    REQUIRE(writePackState(root, state, &why));
    const auto back = readPackState(root, &why);
    INFO(why);
    REQUIRE(back);
    REQUIRE(back->packs.size() == 2);
    CHECK(back->find("consolefix")->pending == "1.3.0");
    CHECK(back->find("risa")->remove);
    // Nothing but state.json and the lock every access holds is left beside it: the temporary file was renamed over it.
    std::vector<std::string> names;
    for (const auto& e : fs::directory_iterator(root)) names.push_back(e.path().filename().string());
    std::sort(names.begin(), names.end());
    CHECK(names == std::vector<std::string>{"state.json", "state.lock"});

    // A newer RetroPlug's file is refused and never overwritten.
    const std::string newer = R"({"version": 99, "packs": []})";
    writeText(root / "state.json", newer);
    CHECK_FALSE(readPackState(root, &why));
    CHECK_THAT(why, ContainsSubstring("newer RetroPlug"));
    CHECK_FALSE(updatePackState(root, [](PackState&) { return true; }, &why));
    CHECK(readText(root / "state.json") == newer);
    // Read for its version first: a newer schema that does not parse as this one is still newer, not malformed.
    writeText(root / "state.json", R"({"version": 2, "packs": "a newer shape"})");
    CHECK_FALSE(readPackState(root, &why));
    CHECK_THAT(why, ContainsSubstring("newer RetroPlug"));

    // And a malformed entry is refused, naming it.
    writeText(root / "state.json", R"({"version": 1, "packs": [{"id": "Bad Id", "active": "1.0.0"}]})");
    CHECK_FALSE(readPackState(root, &why));
    CHECK_THAT(why, ContainsSubstring("is not a pack id"));
}

TEST_CASE("updatePackState serialises writers: every change lands", "[packs-folders]") {
    // Each thread takes the exclusive lock on its own open of state.lock, as a second process would, so none of the
    // read-modify-writes overwrites another's. Catch's assertions are not thread safe, so each thread records its
    // outcomes and the checks run here.
    TempDir tmp;
    const fs::path root = tmp.roots().data;
    constexpr int kThreads = 8;
    constexpr int kEach = 25;
    std::vector<std::string> failures(kThreads);
    std::vector<std::thread> writers;
    for (int i = 0; i < kThreads; ++i)
        writers.emplace_back([&root, &failures, i] {
            for (int j = 0; j < kEach; ++j) {
                std::string why;
                const std::string id = "pack-" + std::to_string(i) + "-" + std::to_string(j);
                const bool ok = updatePackState(
                    root,
                    [&id](PackState& s) {
                        s.packs.push_back({id, "1.0.0", "", false});
                        return true;
                    },
                    &why);
                if (!ok || !why.empty()) failures[static_cast<std::size_t>(i)] += id + ": " + why + "; ";
            }
        });
    for (auto& t : writers) t.join();
    for (const auto& f : failures) CHECK(f.empty());
    std::string why;
    const auto state = readPackState(root, &why);
    REQUIRE(state);
    CHECK(state->packs.size() == static_cast<std::size_t>(kThreads * kEach));
}

TEST_CASE("a version folder is in use while a process holds it", "[packs-folders]") {
    TempDir tmp;
    const fs::path version = rp::host::packs::test::install(tmp.roots().data, "packfixture");
    CHECK_FALSE(versionInUse(version));  // no lock file yet: nobody has loaded it
    std::string why;
    {
        auto held = holdVersion(version, &why);
        INFO(why);
        REQUIRE(held);
        CHECK(versionInUse(version));
        auto second = holdVersion(version, &why);  // a second process loading the same version shares it
        CHECK(second);
    }
    CHECK_FALSE(versionInUse(version));
}

TEST_CASE("a launch settles state.json: pending versions switch, removals go, unheld old folders are deleted",
          "[packs-folders]") {
    TempDir tmp;
    const fs::path root = tmp.roots().data;
    const fs::path oldA = rp::host::packs::test::install(root, "packfixture", "1.0.0");
    const fs::path newA = rp::host::packs::test::install(root, "packfixture", "1.1.0");
    const fs::path oldB = rp::host::packs::test::install(root, "packfixture-dependent", "1.0.0");
    const fs::path heldC = rp::host::packs::test::install(root, "packfixture-clone", "1.0.0");
    std::string why;
    PackState state;
    state.packs.push_back({"packfixture", "1.0.0", "1.1.0", false});
    state.packs.push_back({"packfixture-dependent", "1.0.0", "", true});
    state.packs.push_back({"packfixture-clone", "1.0.0", "", true});
    REQUIRE(writePackState(root, state, &why));
    // Another process still runs the clone's version.
    auto held = holdVersion(heldC, &why);
    REQUIRE(held);

    REQUIRE(settlePackState(root, &why));
    const auto settled = readPackState(root, &why);
    REQUIRE(settled);
    REQUIRE(settled->packs.size() == 1);
    CHECK(settled->packs[0].id == "packfixture");
    CHECK(settled->packs[0].active == "1.1.0");
    CHECK(settled->packs[0].pending.empty());
    CHECK_FALSE(fs::exists(oldA));
    CHECK(fs::exists(newA));
    CHECK_FALSE(fs::exists(oldB.parent_path()));  // the removed pack's folder, emptied, goes too
    CHECK(fs::exists(heldC));                    // held: left for a later launch

    held.reset();
    REQUIRE(settlePackState(root, &why));
    CHECK_FALSE(fs::exists(heldC));

    // A promotion alone (no removal beside it) is written too: the changed test compares against the state as read.
    const fs::path newer = rp::host::packs::test::install(root, "packfixture", "1.2.0");
    REQUIRE(updatePackState(root, [](PackState& s) { s.find("packfixture")->pending = "1.2.0"; return true; }, &why));
    REQUIRE(settlePackState(root, &why));
    const auto promoted = readPackState(root, &why);
    REQUIRE(promoted);
    CHECK(promoted->find("packfixture")->active == "1.2.0");
    CHECK(promoted->find("packfixture")->pending.empty());
    CHECK(fs::exists(newer));
}

TEST_CASE("a lock on a file that was replaced while it was taken is refused", "[packs-folders]") {
    // The settle deletes a version folder while it holds the exclusive lock; a hold that opened the lock file before
    // that must not "hold" a file that is no longer the folder's.
    TempDir tmp;
    const fs::path version = rp::host::packs::test::install(tmp.roots().data, "packfixture");
    const fs::path lockFile = version / kVersionLockFile;
    std::string why;
    FileLock::Failure failure = FileLock::Failure::None;
    auto held = FileLock::acquire(
        lockFile, FileLock::Mode::Shared, true, &why, &failure, [&] {
            std::error_code ec;
            fs::remove(lockFile, ec);
            std::ofstream(lockFile) << "";
        });
    CHECK_FALSE(held);
    CHECK(failure == FileLock::Failure::Replaced);
    CHECK_THAT(why, ContainsSubstring("being deleted"));
    // The next hold, on the file now there, is ordinary.
    CHECK(holdVersion(version, &why));
}

TEST_CASE("a launch with no state.json sweeps nothing, and a settle that changes nothing writes nothing",
          "[packs-folders]") {
    TempDir tmp;
    const fs::path root = tmp.roots().data;
    const fs::path version = rp::host::packs::test::install(root, "packfixture");
    std::string why;
    REQUIRE(settlePackState(root, &why));
    CHECK(fs::exists(version));
    CHECK_FALSE(fs::exists(root / "state.json"));  // nothing recorded, nothing written

    REQUIRE(writePackState(root, PackState{{{"packfixture", "1.0.0", "", false}}}, &why));
    const auto before = fileIdentity(root / "state.json");
    // Leftovers a crash made: a writer's temporary, and a deletion's trash.
    writeText(root / "state.json.tmp-1-0", "x");
    writeText(version.parent_path() / ".0.9.0.deleting-1-0" / "pack.json", "{}");
    REQUIRE(settlePackState(root, &why));
    CHECK(fileIdentity(root / "state.json") == before);  // a rewrite renames a new file over it: a new inode
    CHECK(fs::exists(version));
    CHECK_FALSE(fs::exists(root / "state.json.tmp-1-0"));
    CHECK_FALSE(fs::exists(version.parent_path() / ".0.9.0.deleting-1-0"));
}

TEST_CASE("state.json version 0 is malformed", "[packs-folders]") {
    TempDir tmp;
    const fs::path root = tmp.roots().data;
    writeText(root / "state.json", R"({"version": 0, "packs": []})");
    std::string why;
    CHECK_FALSE(readPackState(root, &why));
    CHECK_THAT(why, ContainsSubstring("is not a version"));
}

TEST_CASE("an unnamed version folder is deleted for an installer unless a process holds it", "[packs-folders]") {
    TempDir tmp;
    const fs::path root = tmp.roots().data;
    std::string why;
    auto held = lockPackState(root, FileLock::Mode::Exclusive, &why);
    INFO(why);
    REQUIRE(held);

    // An emptied folder holding only its lock file, as a settle cut short by a racing hold leaves one.
    const fs::path emptied = root / "instfix" / "1.0.0";
    fs::create_directories(emptied);
    writeText(emptied / "pack.lock", "");
    CHECK(deleteUnheldVersion(emptied, *held));
    CHECK_FALSE(fs::exists(emptied));

    // A folder a process holds stays.
    const fs::path busy = root / "instfix" / "1.0.1";
    writeText(busy / "pack.json", "{}");
    auto hold = holdVersion(busy, &why);
    REQUIRE(hold);
    CHECK_FALSE(deleteUnheldVersion(busy, *held));
    CHECK(fs::exists(busy / "pack.json"));
    hold.reset();
    CHECK(deleteUnheldVersion(busy, *held));
    CHECK_FALSE(fs::exists(busy));

    // A shared hold of state.lock is not the installer's: nothing is deleted.
    held.reset();
    writeText(emptied / "pack.lock", "");
    auto shared = lockPackState(root, FileLock::Mode::Shared, &why);
    REQUIRE(shared);
    CHECK_FALSE(deleteUnheldVersion(emptied, *shared));
    CHECK(fs::exists(emptied));
}

TEST_CASE("a settle sweeps an orphan staging lock file unless an installer holds it", "[packs-folders]") {
    TempDir tmp;
    const fs::path root = tmp.roots().data;
    writeText(root / "state.json", R"({"version": 1, "packs": []})");
    std::string why;

    // A crash before the folder was made, or after it was moved, leaves a lock file and no folder.
    const fs::path orphan = root / ".install" / "x-999999-0.lock";
    writeText(orphan, "");
    // An installer between taking its lock and making its folder holds an orphan-looking one.
    const fs::path live = root / ".install" / "y-999999-1.lock";
    auto installing = FileLock::acquire(live, FileLock::Mode::Exclusive, false, &why);
    INFO(why);
    REQUIRE(installing);

    CHECK(settlePackState(root, &why));
    CHECK_FALSE(fs::exists(orphan));
    CHECK(fs::exists(live));

    installing.reset();
    CHECK(settlePackState(root, &why));
    CHECK_FALSE(fs::exists(live));
}

#if !defined(_WIN32)
TEST_CASE("updatePackState serialises writers across processes", "[packs-folders]") {
    TempDir tmp;
    const fs::path root = tmp.roots().data;
    constexpr int kChildren = 4;
    constexpr int kEach = 50;
    // fork in a process with other threads running copies only the calling one, and a lock or allocator another held is
    // held forever in the child: this case relies on no other thread existing here (the sanitizer legs run it too).
    std::vector<pid_t> children;
    for (int c = 0; c < kChildren; ++c) {
        const pid_t pid = fork();
        REQUIRE(pid >= 0);
        if (pid == 0) {
            // The child only calls what it needs and leaves with _exit, never touching the parent's Catch state.
            int bad = 0;
            for (int j = 0; j < kEach; ++j) {
                std::string why;
                const std::string id = "child-" + std::to_string(c) + "-" + std::to_string(j);
                const bool ok = updatePackState(
                    root,
                    [&id](PackState& s) {
                        s.packs.push_back({id, "1.0.0", "", false});
                        return true;
                    },
                    &why);
                if (!ok) ++bad;
            }
            _exit(bad == 0 ? 0 : 1);
        }
        children.push_back(pid);
    }
    for (const pid_t pid : children) {
        int status = 0;
        REQUIRE(waitpid(pid, &status, 0) == pid);
        CHECK((WIFEXITED(status) && WEXITSTATUS(status) == 0));
    }
    std::string why;
    const auto state = readPackState(root, &why);
    INFO(why);
    REQUIRE(state);
    CHECK(state->packs.size() == static_cast<std::size_t>(kChildren * kEach));
}

TEST_CASE("a process killed while it holds a version leaves no lock behind", "[packs-folders]") {
    TempDir tmp;
    const fs::path root = tmp.roots().data;
    const fs::path version = rp::host::packs::test::install(root, "packfixture");
    std::string why;
    REQUIRE(writePackState(root, PackState{}, &why));
    int ready[2];
    REQUIRE(pipe(ready) == 0);
    // fork carries the same single-threaded assumption as the case above.
    const pid_t pid = fork();
    REQUIRE(pid >= 0);
    // Whatever fails below, the child must not outlive the case, or it would hold the lock and a pipe for good.
    struct Reap {
        pid_t pid;
        bool  done = false;  // set once the case has reaped the child itself, so a recycled pid is never signalled
        ~Reap() {
            if (done) return;
            kill(pid, SIGKILL);
            int status = 0;
            waitpid(pid, &status, 0);
        }
    } reap{pid};
    if (pid == 0) {
        auto held = holdVersion(version, nullptr);
        const char byte = held ? 1 : 0;
        (void)!write(ready[1], &byte, 1);
        for (;;) pause();
    }
    char byte = 0;
    REQUIRE(read(ready[0], &byte, 1) == 1);
    REQUIRE(byte == 1);
    CHECK(versionInUse(version));
    REQUIRE(settlePackState(root, &why));
    CHECK(fs::exists(version));  // held by the child, so the settle leaves it
    kill(pid, SIGKILL);
    int status = 0;
    const pid_t waited = waitpid(pid, &status, 0);
    reap.done = waited == pid;
    REQUIRE(waited == pid);
    close(ready[0]);
    close(ready[1]);
    CHECK_FALSE(versionInUse(version));
    REQUIRE(settlePackState(root, &why));
    CHECK_FALSE(fs::exists(version));
}
#endif

#if !defined(_WIN32)
TEST_CASE("a data root this process cannot write is read without a lock", "[packs-folders]") {
    // A read-only profile or a shared install: no state.lock can be made there, and nothing can write state.json
    // there either, so the read goes ahead unheld rather than failing.
    if (geteuid() == 0) SKIP("root writes through any permission, so a read-only folder cannot be made");
    TempDir tmp;
    const fs::path root = tmp.roots().data;
    std::string why;
    REQUIRE(writePackState(root, PackState{{{"packfixture", "1.0.0", "", false}}}, &why));
    fs::remove(root / kStateLockFile);
    fs::permissions(root, fs::perms::owner_write | fs::perms::group_write | fs::perms::others_write,
                    fs::perm_options::remove);
    const auto state = readPackState(root, &why);
    fs::permissions(root, fs::perms::owner_write, fs::perm_options::add);  // so the TempDir can go
    INFO(why);
    REQUIRE(state);
    CHECK(state->find("packfixture") != nullptr);
    CHECK_FALSE(fs::exists(root / kStateLockFile));
}

TEST_CASE("a settle keeps a pending version it cannot look for, and promotes it once it can", "[packs-folders]") {
    if (geteuid() == 0) SKIP("root reads through any permission, so an unreadable folder cannot be made");
    TempDir tmp;
    const fs::path root = tmp.roots().data;
    rp::host::packs::test::install(root, "packfixture", "1.0.0");
    rp::host::packs::test::install(root, "packfixture", "1.1.0");
    std::string why;
    REQUIRE(writePackState(root, PackState{{{"packfixture", "1.0.0", "1.1.0", false}}}, &why));
    // The pack's folder cannot be searched: that the manifest is not there is not known, so the pending version is not
    // forgotten (the listing failure is reported, as it is for any folder the settle cannot read).
    const fs::path packDir = root / "packfixture";
    fs::permissions(packDir, fs::perms::owner_all, fs::perm_options::remove);
    const bool unreadable = settlePackState(root, &why);
    fs::permissions(packDir, fs::perms::owner_all, fs::perm_options::add);
    CHECK_FALSE(unreadable);
    auto state = readPackState(root, &why);
    REQUIRE(state);
    CHECK(state->find("packfixture")->active == "1.0.0");
    CHECK(state->find("packfixture")->pending == "1.1.0");
    REQUIRE(settlePackState(root, &why));
    state = readPackState(root, &why);
    REQUIRE(state);
    CHECK(state->find("packfixture")->active == "1.1.0");
    CHECK(state->find("packfixture")->pending.empty());
}
#endif

TEST_CASE("a settle sweeps the staging an install left behind, and spares one at work", "[packs-folders]") {
    TempDir tmp;
    const fs::path root = tmp.roots().data;
    const fs::path stale = root / ".install" / "instfix-999999-0";
    const fs::path live = root / ".install" / "instfix-999998-0";
    const fs::path legacy = root / "instfix" / ".install-999997-0";  // an older build's place for it
    for (const fs::path& d : {stale, live, legacy}) fs::create_directories(d / "js");
    std::ofstream(root / ".install" / "instfix-999999-0.lock").close();
    std::ofstream(root / "instfix" / ".install-999997-0.lock").close();
    std::string why;
    auto lock = FileLock::acquire(root / ".install" / "instfix-999998-0.lock", FileLock::Mode::Exclusive, false, &why);
    REQUIRE(lock);
    // No state.json: staging is swept all the same (it is no installed pack).
    REQUIRE(settlePackState(root, &why));
    CHECK_FALSE(fs::exists(stale));
    CHECK_FALSE(fs::exists(root / ".install" / "instfix-999999-0.lock"));
    CHECK_FALSE(fs::exists(legacy));
    CHECK(fs::exists(live));
}
