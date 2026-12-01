#include "host/packs/PackFollowers.hpp"

#include <algorithm>

namespace rp::host::packs {

PackFollowers::Id PackFollowers::add(PackFollower follower, std::uint64_t caughtUp) {
    std::lock_guard<std::recursive_mutex> hold(mutex_);
    const Id id = next_++;
    entries_.push_back(Entry{id, std::move(follower), caughtUp});
    return id;
}

void PackFollowers::remove(Id id) {
    std::lock_guard<std::recursive_mutex> hold(mutex_);
    for (auto it = entries_.begin(); it != entries_.end(); ++it) {
        if (it->id != id) continue;
        if (depth_ > 0) it->dead = true;
        else entries_.erase(it);
        return;
    }
}

bool PackFollowers::step(Entry& e, std::uint64_t revision) {
    if (e.dead) return true;
    if (!e.inFlight) {
        if (e.caughtUp >= revision) return true;
        e.inFlight = true;
        e.startedAt = revision;
        e.follower.start();
        if (e.dead) return true;
    }
    e.follower.pump();
    if (e.dead || !e.follower.settled()) return e.dead;
    e.inFlight = false;
    e.caughtUp = e.startedAt;
    e.follower.finished();
    if (e.dead) return true;
    if (e.caughtUp < revision) return step(e, revision);  // the table moved during it: once more
    return true;
}

bool PackFollowers::run(Entry& e, std::uint64_t revision) {
    struct Mark {
        explicit Mark(Entry& x) : e(x) { e.stepping = true; }
        ~Mark() { e.stepping = false; }
        Entry& e;
    } mark(e);
    return step(e, revision);
}

void PackFollowers::eraseDead() {
    entries_.remove_if([](const Entry& e) { return e.dead; });
}

std::size_t PackFollowers::drive(std::uint64_t revision, Id self) {
    std::lock_guard<std::recursive_mutex> hold(mutex_);
    PassScope scope(*this);
    std::size_t busy = 0;
    // Only the entries there when the pass began: one added during it is appended (a list moves no other entry) and
    // waits for the next pass.
    const std::size_t count = entries_.size();
    auto it = entries_.begin();
    for (std::size_t i = 0; i < count; ++i, ++it) {
        Entry& e = *it;
        if (e.dead) continue;
        if (e.stepping) {
            ++busy;  // a nested pass from inside its own callback: left to the pass that is stepping it
            continue;
        }
        const bool ownEditor = e.follower.editorOpen && e.follower.editorOpen();
        if (ownEditor && e.id != self) {
            if (e.inFlight || e.caughtUp < revision) ++busy;  // left for its own editor's pass
            continue;
        }
        if (!run(e, revision)) ++busy;
    }
    // Entries appended during the pass wait for the next one, and are behind or in flight.
    for (; it != entries_.end(); ++it) {
        if (!it->dead && (it->inFlight || it->caughtUp < revision)) ++busy;
    }
    return busy;
}

bool PackFollowers::catchUp(Id id, std::uint64_t revision, std::chrono::steady_clock::time_point deadline) {
    std::lock_guard<std::recursive_mutex> hold(mutex_);
    auto it = std::find_if(entries_.begin(), entries_.end(), [id](const Entry& e) { return e.id == id && !e.dead; });
    if (it == entries_.end()) return true;
    if (it->stepping) return false;
    PassScope scope(*this);
    bool done = run(*it, revision);
    while (!done && std::chrono::steady_clock::now() < deadline) done = run(*it, revision);
    return done;
}

bool PackFollowers::idle(std::uint64_t revision) const {
    std::lock_guard<std::recursive_mutex> hold(mutex_);
    return std::all_of(entries_.begin(), entries_.end(),
                       [revision](const Entry& e) { return e.dead || (!e.inFlight && e.caughtUp >= revision); });
}

std::size_t PackFollowers::size() const {
    std::lock_guard<std::recursive_mutex> hold(mutex_);
    return static_cast<std::size_t>(
        std::count_if(entries_.begin(), entries_.end(), [](const Entry& e) { return !e.dead; }));
}

PackFollowers& processFollowers() {
    static PackFollowers followers;
    return followers;
}

}  // namespace rp::host::packs
