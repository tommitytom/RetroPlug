#pragma once

// What the engine-job tests share for counting threads and setting the floating-point environment: the process's
// thread count from /proc (-1 off Linux) and its steady, baseline and settled forms, which the joined-workers checks
// compare, and flush-to-zero on the calling thread. Used by retroplug-engine-graph-test's EngineJobs and OfflineJobs
// tests.

#include <chrono>
#include <cstdint>
#include <filesystem>
#include <thread>

#if defined(__x86_64__) || defined(_M_X64) || defined(__i386__) || defined(_M_IX86)
#include <xmmintrin.h>
#endif

namespace rp::host::test {

inline int threadCount() {
#if defined(__linux__)
    int n = 0;
    for ([[maybe_unused]] const auto& e : std::filesystem::directory_iterator("/proc/self/task")) ++n;
    return n;
#else
    return -1;
#endif
}

// The thread count once it holds still: the same on every read for 50 ms, or the last read at `deadline`. Two
// things make one read wrong while threads come and go. A thread pthread_join has returned for can be listed a moment
// longer (the kernel wakes the joiner as the exiting thread clears its id, before its task is released), and a listing
// taken while a thread exits can skip one that is still there (/proc's task listing walks by position). On a loaded
// machine either is long enough to count, so a count is taken only once nothing changes.
inline int threadCountSteady(std::chrono::steady_clock::time_point deadline) {
    int  n = threadCount();
    auto since = std::chrono::steady_clock::now();
    while (std::chrono::steady_clock::now() < deadline) {
        std::this_thread::sleep_for(std::chrono::milliseconds(1));
        const int m = threadCount();
        if (m != n) {
            n = m;
            since = std::chrono::steady_clock::now();
        } else if (std::chrono::steady_clock::now() - since >= std::chrono::milliseconds(50)) {
            break;
        }
    }
    return n;
}

// The same, given ten seconds.
inline int threadCountSteady() {
    return threadCountSteady(std::chrono::steady_clock::now() + std::chrono::seconds(10));
}

// The count a joined-workers check starts from. A thread is started and joined first: a runtime that starts a helper
// thread of its own at the process's first thread (ThreadSanitizer's background thread) then has it before the count,
// rather than during the case, where it would read as a worker never joined.
inline int threadCountBaseline() {
    std::thread([] {}).join();
    return threadCountSteady();
}

// The steady count once it is no more than `atMost`, or what it reads at ten seconds, the steady reads sharing that
// deadline (so ten seconds is the most it takes): a thread still running stays counted past it.
inline int threadCountSettled(int atMost) {
    const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(10);
    int        n = threadCountSteady(deadline);
    while (n > atMost && std::chrono::steady_clock::now() < deadline) n = threadCountSteady(deadline);
    return n;
}

// Turns on flush-to-zero (and denormals-are-zero) on this thread; false on a target this test cannot set it on.
inline bool setFlushToZero() {
#if defined(__x86_64__) || defined(_M_X64) || defined(__i386__) || defined(_M_IX86)
    _mm_setcsr(_mm_getcsr() | 0x8040u);  // MXCSR FTZ (bit 15) and DAZ (bit 6)
    return true;
#elif defined(__aarch64__) && (defined(__GNUC__) || defined(__clang__))
    std::uint64_t fpcr = 0;
    asm volatile("mrs %0, fpcr" : "=r"(fpcr));
    fpcr |= std::uint64_t(1) << 24;  // FPCR.FZ
    asm volatile("msr fpcr, %0" : : "r"(fpcr));
    return true;
#else
    return false;
#endif
}

}  // namespace rp::host::test
