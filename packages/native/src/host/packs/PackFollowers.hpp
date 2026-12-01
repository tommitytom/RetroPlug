// The contexts that follow the process's live loads (docs/downloadable-packs-m5d-design.md section 1). Each plugin
// instance's control plane is a context of its own with its own module set, while the pack table is the process's: a
// live load in one instance loads the native half for all, and its TS halves only where the loader runs again. Each
// instance joins this registry, and every open editor's idle drives it, so an instance whose editor is closed still
// loads the new pack's halves and brings its placeholders up within a few frames.
#pragma once

#include <chrono>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <list>
#include <mutex>

namespace rp::host::packs {

// One context. Every call is made on the thread driving the registry, which for the plugin is the main thread its
// control plane is confined to.
struct PackFollower {
    std::function<void()> start;     // start a catch-up (the control plane's __rp_packCatchUp)
    std::function<bool()> settled;   // whether the catch-up last started has settled (__rp_packCatchUpSettled)
    std::function<void()> pump;      // run the context's job loop once
    std::function<void()> finished;  // after a catch-up settled: the DAW's parameter map and latency read again
    // Whether the context's own editor is open (null: it has none). An open editor runs React on the context and owns
    // an LVGL instance, so only that editor's own pass steps it; another editor's pass would run its jobs against the
    // wrong LVGL instance (the two-instance LVGL hazard).
    std::function<bool()> editorOpen;
};

class PackFollowers {
public:
    using Id = std::uint64_t;

    // `caughtUp` is the table revision whose packs the context has loaded already (read before its launch load).
    Id add(PackFollower follower, std::uint64_t caughtUp);
    // Gone at once, or, from inside a pass on this thread, when the pass ends; a remove from another thread waits for
    // the pass. After it returns no pass calls the follower again.
    void remove(Id id);
    // One pass: each follower behind `revision` starts a catch-up, each one in flight is pumped once, and each that
    // settled is finished and marked caught up to the revision its catch-up started at (so one started before the
    // table moved again starts again). `self` is the follower whose editor runs the pass (0 for none): a follower with
    // its own editor open is stepped only by its own pass. Answers how many are behind or in flight afterwards, a
    // skipped one included.
    std::size_t drive(std::uint64_t revision, Id self = 0);
    // `id` caught up now, pumped until it settles or `deadline` passes: an instance's own entry (setState). True when
    // it is caught up to `revision` afterwards; an unknown id answers true (nothing to wait for), and so does an entry
    // removed during its own catch-up. The deadline loop pumps without yielding, bounded by the deadline. An entry that
    // is already being stepped further up this thread's stack (a `finished` calling back in) answers false untouched.
    bool catchUp(Id id, std::uint64_t revision, std::chrono::steady_clock::time_point deadline);
    // Every follower caught up to `revision`, nothing in flight.
    bool idle(std::uint64_t revision) const;
    std::size_t size() const;

private:
    struct Entry {
        Id            id;
        PackFollower  follower;
        std::uint64_t caughtUp;
        std::uint64_t startedAt = 0;  // the revision the catch-up in flight started at
        bool          inFlight = false;
        bool          dead = false;  // removed during a pass; erased when the outermost one ends
        bool          stepping = false;  // a step is running on it up this stack: a nested call leaves it alone
    };
    // One follower's share of a pass; false when it is still behind or in flight afterwards.
    bool step(Entry& e, std::uint64_t revision);
    void eraseDead();
    // Raises depth_ for a scope and erases the dead entries when the outermost scope ends, even by a throw.
    struct PassScope {
        explicit PassScope(PackFollowers& o) : owner(o) { ++owner.depth_; }
        ~PassScope() {
            if (--owner.depth_ == 0) owner.eraseDead();
        }
        PassScope(const PassScope&) = delete;
        PassScope& operator=(const PassScope&) = delete;
        PackFollowers& owner;
    };
    // step() with the entry marked as stepping for its duration.
    bool run(Entry& e, std::uint64_t revision);

    // Recursive: a follower's `finished` reaches the DAW, which may call back into this thread's registry (another
    // instance's setState, an instance made or destroyed) in the middle of a pass.
    mutable std::recursive_mutex mutex_;
    std::list<Entry>             entries_;  // a list: an add during a pass moves no entry the pass is holding
    Id                           next_ = 1;
    int                          depth_ = 0;  // passes in progress on the thread holding mutex_
};

// The process's registry, which every plugin instance joins.
PackFollowers& processFollowers();

}  // namespace rp::host::packs
