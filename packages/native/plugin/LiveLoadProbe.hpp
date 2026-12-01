// The harness hook behind RETROPLUG_LIVE_LOAD_TEST (tools/run-reaper-two-instances-pack.sh): a live load in one
// plugin instance reaching another in the same process (docs/downloadable-packs-m5d-design.md section 4). Inert, one
// branch per idle and per block, without the variable.
//
// RETROPLUG_LIVE_LOAD_TEST lists version folders (the platform's path-list separator). The first instance whose
// editor idles claims the probe for the process; after kArmAfter idles it loads the first folder live
// (__rp_loadPackNow) and each next one once the table moved and every follower caught up. Then it writes
// RETROPLUG_LIVE_LOAD_SIGNAL (a file the Lua side waits on) and, every kReportEvery idles, prints one line per
// instance:
//   [live-load-test] instance <n> <__rp_packReport JSON> peak=<max |sample| since the last line> editor=<0|1>
// editor=1 once the instance's own editor idled. Numbered in construction order. The peak is the instance's output,
// kept by its run().
#pragma once

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <functional>
#include <mutex>
#include <string>
#include <utility>
#include <vector>

namespace retroplug {

class LiveLoadProbe {
public:
    // One per plugin instance. `report` answers the instance's __rp_packReport (main thread only).
    explicit LiveLoadProbe(std::function<std::string()> report) : report_(std::move(report)) {
        const char* list = std::getenv("RETROPLUG_LIVE_LOAD_TEST");
        if (list == nullptr || *list == '\0') return;
        armed_.store(true, std::memory_order_relaxed);
        Registry& r = registry();
        std::lock_guard<std::recursive_mutex> lock(r.mutex);
        if (r.folders.empty()) r.folders = split(list);
        number_ = ++r.lastNumber;
        r.instances.emplace_back(this);
    }

    ~LiveLoadProbe() { leave(); }

    // Out of the registry: no probe pass reads this instance afterwards. PluginDSP calls it first thing in its
    // destructor, before the members go; the destructor calls it again, a no-op then.
    void leave() {
        if (!armed_.load(std::memory_order_relaxed)) return;
        Registry& r = registry();
        std::lock_guard<std::recursive_mutex> lock(r.mutex);
        r.instances.erase(std::remove(r.instances.begin(), r.instances.end(), this), r.instances.end());
        armed_.store(false, std::memory_order_relaxed);
        if (r.claimer == this) r.claimer = nullptr;
    }
    LiveLoadProbe(const LiveLoadProbe&) = delete;
    LiveLoadProbe& operator=(const LiveLoadProbe&) = delete;

    bool armed() const { return armed_.load(std::memory_order_relaxed); }

    // The audio thread, after the block is rendered: the block's peak, kept as a maximum. No lock, no allocation.
    static_assert(std::atomic<float>::is_always_lock_free, "the audio thread's peak must not take a lock");
    void block(float* const* outputs, unsigned channels, unsigned frames) {
        float blockPeak = 0.0f;
        for (unsigned c = 0; c < channels; ++c)
            for (unsigned i = 0; i < frames; ++i) blockPeak = std::max(blockPeak, std::fabs(outputs[c][i]));
        float seen = peak_.load(std::memory_order_relaxed);
        while (blockPeak > seen && !peak_.compare_exchange_weak(seen, blockPeak, std::memory_order_relaxed)) {
        }
    }

    // An editor's idle, after the followers' pass. `loadNow` calls __rp_loadPackNow(dir) on this instance's context;
    // `revision` and `followersIdle` read the process's table and followers.
    void idle(const std::function<void(const std::string&)>& loadNow, const std::function<std::uint64_t()>& revision,
              const std::function<bool(std::uint64_t)>& followersIdle) {
        Registry& r = registry();
        std::lock_guard<std::recursive_mutex> lock(r.mutex);
        editorSeen_ = true;  // idle runs only from this instance's own editor
        if (r.claimer == nullptr) r.claimer = this;
        if (r.claimer != this) return;
        ++r.idles;

        switch (r.phase) {
        case Phase::Arming:
            if (r.idles < kArmAfter) return;
            printRound(r);
            if (r.folders.empty()) {
                finish(r);
                return;
            }
            startLoad(r, loadNow, revision);
            return;
        case Phase::Loading: {
            ++r.waited;
            bool go = revision() > r.revisionBefore && followersIdle(revision());
            if (!go && r.waited > kGiveUpAfter) {
                std::fprintf(stderr, "[live-load-test] the followers never caught up\n");
                std::fflush(stderr);
                go = true;
            }
            if (!go) return;
            if (r.next < r.folders.size()) startLoad(r, loadNow, revision);
            else finish(r);
            return;
        }
        case Phase::Reporting:
            if (++r.sinceReport >= kReportEvery) {
                r.sinceReport = 0;
                printRound(r);
            }
            return;
        }
    }

private:
    static constexpr unsigned kArmAfter = 60;      // idles before the first load: the editor and both projects are up
    static constexpr unsigned kReportEvery = 60;   // idles between report rounds once the loads are done
    static constexpr unsigned kGiveUpAfter = 600;  // idles to wait for the followers after a load before going on

    enum class Phase { Arming, Loading, Reporting };

    // The process's probe state; the instances and the claimer are raw pointers a probe removes itself from.
    struct Registry {
        std::recursive_mutex          mutex;
        std::vector<LiveLoadProbe*>   instances;  // in construction order
        LiveLoadProbe*                claimer = nullptr;
        std::vector<std::string>      folders;
        std::size_t                   next = 0;  // the folder to load next
        std::uint64_t                 revisionBefore = 0;  // the table's revision when the last load started
        unsigned                      lastNumber = 0;  // monotonic: a number is never reused
        unsigned                      idles = 0;
        unsigned                      waited = 0;
        unsigned                      sinceReport = 0;
        bool                          signalled = false;
        Phase                         phase = Phase::Arming;
    };

    static Registry& registry() {
        static Registry r;
        return r;
    }

    static std::vector<std::string> split(const std::string& list) {
#ifdef _WIN32
        constexpr char sep = ';';
#else
        constexpr char sep = ':';
#endif
        std::vector<std::string> out;
        std::string              cur;
        for (const char ch : list) {
            if (ch == sep) {
                if (!cur.empty()) out.push_back(cur);
                cur.clear();
            } else {
                cur += ch;
            }
        }
        if (!cur.empty()) out.push_back(cur);
        return out;
    }

    static void startLoad(Registry& r, const std::function<void(const std::string&)>& loadNow,
                          const std::function<std::uint64_t()>& revision) {
        r.revisionBefore = revision();
        r.waited = 0;
        r.phase = Phase::Loading;
        loadNow(r.folders[r.next++]);
    }

    static void finish(Registry& r) {
        printRound(r);
        if (!r.signalled) {
            const char* path = std::getenv("RETROPLUG_LIVE_LOAD_SIGNAL");
            std::ofstream out(path != nullptr && *path != '\0' ? path : "/tmp/rp-live-load-signal");
            out << "done\n";
            r.signalled = true;
        }
        r.sinceReport = 0;
        r.phase = Phase::Reporting;
    }

    // One line per instance; each peak is read and reset.
    static void printRound(Registry& r) {
        for (LiveLoadProbe* p : r.instances) {
            const std::string report = p->report_ ? p->report_() : std::string("{}");
            std::fprintf(stderr, "[live-load-test] instance %u %s peak=%.6f editor=%d\n", p->number_, report.c_str(),
                         static_cast<double>(p->peak_.exchange(0.0f, std::memory_order_relaxed)),
                         p->editorSeen_ ? 1 : 0);
        }
        std::fflush(stderr);
    }

    std::atomic<bool>            armed_{false};
    bool                         editorSeen_ = false;  // this instance's own editor has idled
    unsigned                     number_ = 0;
    std::function<std::string()> report_;
    std::atomic<float>           peak_{0.0f};
};

}  // namespace retroplug
