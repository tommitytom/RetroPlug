// The follower registry (docs/downloadable-packs-m5d-design.md section 1): the contexts that follow the process's live
// loads, driven one pass at a time from an editor's idle. Fake followers stand in for control planes here; the
// two-context case is test/plugin/PackModules.test.cpp's.
//
// Run via `build/bin/retroplug-packs-test "[pack-followers]"`.

#include <catch2/catch_test_macros.hpp>

#include <atomic>
#include <chrono>
#include <thread>

#include "host/packs/PackFollowers.hpp"

using namespace rp::host::packs;

namespace {

// A follower whose catch-up settles after `pumpsToSettle` pumps, counting every call.
struct Fake {
    std::atomic<int>* total = nullptr;  // when set, counts every start (the cross-thread case)
    int  pumpsToSettle = 2;
    int  starts = 0;
    int  pumps = 0;
    int  finishes = 0;
    int  left = 0;
    PackFollower follower() {
        return PackFollower{
            [this] {
                ++starts;
                left = pumpsToSettle;
                if (total) ++*total;
            },
            [this] { return left == 0; },
            [this] { if (left > 0) --left; ++pumps; },
            [this] { ++finishes; }};
    }
};

// Passes until nothing is left to do, or 100. A pass that leaves a follower with an open editor behind counts it busy,
// so the cap is what ends a drive from another editor.
std::size_t driveUntilQuiet(PackFollowers& f, std::uint64_t revision, PackFollowers::Id self = 0) {
    std::size_t passes = 0;
    while (f.drive(revision, self) > 0 && passes < 100) ++passes;
    return passes;
}

}  // namespace

TEST_CASE("a follower behind the table starts one catch-up, is pumped until it settles, then is finished once",
          "[pack-followers]") {
    PackFollowers f;
    Fake a;
    f.add(a.follower(), 3);
    CHECK(f.drive(3) == 0);  // caught up: nothing starts
    CHECK(a.starts == 0);
    CHECK(f.drive(4) == 1);  // behind: it starts and is pumped once
    CHECK(a.starts == 1);
    CHECK(a.pumps == 1);
    CHECK(f.drive(4) == 0);  // the second pump settles it, and it is finished in the same pass
    CHECK(a.pumps == 2);
    CHECK(a.finishes == 1);
    CHECK(f.idle(4));
    CHECK(f.drive(4) == 0);
    CHECK(a.starts == 1);
    CHECK(a.finishes == 1);
}

TEST_CASE("the table moving while a catch-up is in flight starts another once it settles", "[pack-followers]") {
    PackFollowers f;
    Fake a;
    f.add(a.follower(), 0);
    CHECK(f.drive(1) == 1);
    CHECK(f.drive(2) == 1);  // settled at 1, which is behind 2: it starts again in the same pass
    CHECK(a.finishes == 1);
    CHECK(a.starts == 2);
    driveUntilQuiet(f, 2);
    CHECK(a.finishes == 2);
    CHECK(f.idle(2));
}

TEST_CASE("a follower removed between passes is never pumped or finished again", "[pack-followers]") {
    PackFollowers f;
    Fake a;
    Fake b;
    const auto idA = f.add(a.follower(), 0);
    f.add(b.follower(), 0);
    CHECK(f.drive(1) == 2);
    f.remove(idA);
    CHECK(f.size() == 1);
    driveUntilQuiet(f, 1);
    CHECK(a.pumps == 1);
    CHECK(a.finishes == 0);
    CHECK(b.finishes == 1);
}

TEST_CASE("a remove or an add inside a pass takes effect after it", "[pack-followers]") {
    PackFollowers f;
    Fake b;
    Fake c;
    PackFollowers::Id idB = 0;
    bool added = false;
    // a's finish removes b and adds c, as a host called back from a parameter re-read might.
    PackFollower a{[] {}, [] { return true; }, [] {},
                   [&] {
                       f.remove(idB);
                       if (!added) {
                           f.add(c.follower(), 0);
                           added = true;
                       }
                   }};
    f.add(std::move(a), 0);
    idB = f.add(b.follower(), 0);
    CHECK(f.drive(1) == 1);  // c was added during the pass and is behind: counted, though not started
    CHECK(c.starts == 0);
    CHECK(b.starts == 0);  // dead before its turn in the same pass
    CHECK(f.size() == 2);  // a and c
    driveUntilQuiet(f, 1);
    CHECK(c.finishes == 1);
}

TEST_CASE("catchUp pumps one follower until it settles, and gives up at the deadline", "[pack-followers]") {
    PackFollowers f;
    Fake quick;
    Fake never;
    never.pumpsToSettle = 1 << 30;
    const auto q = f.add(quick.follower(), 0);
    const auto n = f.add(never.follower(), 0);
    const auto soon = std::chrono::steady_clock::now() + std::chrono::milliseconds(50);
    CHECK(f.catchUp(q, 1, std::chrono::steady_clock::now() + std::chrono::seconds(5)));
    CHECK(quick.finishes == 1);
    CHECK_FALSE(f.catchUp(n, 1, soon));
    CHECK(never.finishes == 0);
    CHECK(f.catchUp(q, 1, soon));  // caught up already: nothing runs
    CHECK(quick.starts == 1);
}

TEST_CASE("a follower whose own editor is open is left to that editor's pass", "[pack-followers]") {
    PackFollowers f;
    Fake mine;
    Fake other;
    bool otherEditorOpen = true;
    PackFollower o = other.follower();
    o.editorOpen = [&] { return otherEditorOpen; };
    const auto me = f.add(mine.follower(), 0);
    const auto them = f.add(std::move(o), 0);
    // My editor's pass steps me and leaves the other alone: pumping its context here would run its React jobs against
    // my editor's LVGL instance.
    driveUntilQuiet(f, 1, me);
    CHECK(mine.finishes == 1);
    CHECK(other.starts == 0);
    CHECK_FALSE(f.idle(1));
    // Its own editor's pass steps it.
    driveUntilQuiet(f, 1, them);
    CHECK(other.finishes == 1);
    // Closed, any pass reaches it.
    otherEditorOpen = false;
    driveUntilQuiet(f, 2, me);
    CHECK(other.finishes == 2);
}

TEST_CASE("a remove from another thread waits for the pass", "[pack-followers]") {
    PackFollowers f;
    std::atomic<bool> stop{false};
    std::atomic<int>  started{0};
    std::thread driver([&] {
        std::uint64_t r = 0;
        while (!stop.load()) f.drive(++r);
    });
    for (int i = 0; i < 2000; ++i) {
        Fake* fake = new Fake;
        fake->total = &started;
        const auto seen = started.load();
        const auto id = f.add(fake->follower(), 0);
        // Let the driver reach it at least once (bounded) so the remove really races a pass.
        const auto until = std::chrono::steady_clock::now() + std::chrono::milliseconds(20);
        while (started.load() == seen && std::chrono::steady_clock::now() < until) std::this_thread::yield();
        f.remove(id);
        delete fake;  // after remove returns, no pass may touch it (ASan and TSan check this one)
    }
    stop = true;
    driver.join();
    CHECK(f.size() == 0);
    CHECK(started.load() > 0);
}

TEST_CASE("a follower's finished calling catchUp on itself does not re-enter it", "[pack-followers]") {
    PackFollowers f;
    Fake a;
    PackFollowers::Id id = 0;
    bool nestedAnswer = true;
    PackFollower p = a.follower();
    p.finished = [&] {
        ++a.finishes;
        nestedAnswer = f.catchUp(id, 2, std::chrono::steady_clock::now() + std::chrono::seconds(1));
    };
    id = f.add(std::move(p), 0);
    f.drive(1);
    f.drive(1);
    CHECK_FALSE(nestedAnswer);
    CHECK(a.starts == 1);
    CHECK(a.finishes == 1);
}
