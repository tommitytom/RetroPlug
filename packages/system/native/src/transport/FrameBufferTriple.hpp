#pragma once

#include <array>
#include <atomic>
#include <cstdint>
#include <cstring>
#include <vector>

#include "transport/SeqlockCopy.hpp"

// Lock-free triple-buffer of XRGB8888 frames sized at construction. One
// DSP-thread writer (the emulator's pixel-output callback) and one UI-thread
// reader.
//
// Correctness uses two atomics:
//
//   1. `seq` — a seqlock counter. Even (and past the first sequence) means "stable", odd
//      means "writer in progress". The reader takes a snapshot of seq
//      before and after its memcpy; if a publish() interleaved, the values
//      differ and the reader retries.
//
//   2. `readingHint` — the slot the reader most recently committed to.
//      The writer skips this slot when picking the next write slot. With
//      three slots there is always at least one slot that is neither the
//      just-published one nor the reader's; the writer picks that.
//
// Together these guarantee the reader never sees a torn frame: either the
// writer chose a different slot (so the reader's memcpy is on stable data),
// or the writer interleaved during the memcpy and the seqlock catches it.
class FrameBufferTriple {
public:
    // `firstSeq` is where the publish sequence starts (rounded up to even): a triple that replaces another for the same
    // system continues past the old one's versions, so a reader holding an old version never matches a new frame.
    FrameBufferTriple(std::uint32_t width, std::uint32_t height, std::uint64_t firstSeq = 0)
        : w(width), h(height), seq(firstSeq + (firstSeq & 1)), firstSeq_(firstSeq + (firstSeq & 1)) {
        const std::size_t pixels = static_cast<std::size_t>(width) * height;
        for (auto& slot : frames)
            slot.assign(pixels, 0u);
    }

    std::uint32_t width()  const { return w; }
    std::uint32_t height() const { return h; }

    // DSP-side: pointer to the slot the emulator should write into next.
    // Stable until publish() rotates the writing slot.
    std::uint32_t* writeSlot() { return frames[writing].data(); }

    // DSP-side: announce that the current writing slot is fully written and
    // pick a fresh one. Increments `seq` to bracket the rotation so readers
    // can detect interleaving.
    void publish() {
        const std::uint64_t s = seq.load(std::memory_order_relaxed);
        seq.store(s + 1, std::memory_order_release); // odd = writer in progress

        const std::uint32_t justWritten = writing;
        latest.store(justWritten, std::memory_order_release);

        // Skip the reader's slot when picking the next write slot. With
        // three slots there is always one that is neither just-published
        // nor reader-claimed.
        const std::uint32_t hint = readingHint.load(std::memory_order_acquire);
        for (std::uint32_t i = 0; i < 3; ++i) {
            if (i != justWritten && i != hint) {
                writing = i;
                break;
            }
        }

        seq.store(s + 2, std::memory_order_release); // even again, new value
    }

    // UI-side: copy the most recent published frame into `dst`. Returns
    // false if no frame has been published yet, `dst` is too small, or the
    // retry budget is exhausted (extremely rare in practice).
    bool readInto(std::uint32_t* dst, std::uint32_t dstCapacityPixels) {
        if (dstCapacityPixels < static_cast<std::uint32_t>(w) * h) return false;

        constexpr int kMaxRetries = 16;
        for (int attempt = 0; attempt < kMaxRetries; ++attempt) {
            const std::uint64_t before = seq.load(std::memory_order_acquire);
            if (before == firstSeq_) return false;  // never published
            if ((before & 1) != 0) continue;        // writer mid-publish

            const std::uint32_t idx = latest.load(std::memory_order_acquire);
            if (idx == kNone) return false;

            readingHint.store(idx, std::memory_order_release);

            rp::seqlockCopy(dst, frames[idx].data(),  // the slot read races the writer by design
                            static_cast<std::size_t>(w) * h * sizeof(std::uint32_t));

            // Order the memcpy's loads BEFORE the re-read of `seq`. An acquire
            // *load* only stops later ops hoisting above it — it does NOT stop
            // the preceding memcpy from sinking below it. Without this fence a
            // weakly-ordered CPU (arm64/Apple Silicon) can read `after`, observe
            // before == after, then finish the memcpy while the writer mutates
            // the slot → torn read. Invisible on x86 (loads are effectively
            // acquire). This is the canonical seqlock read barrier.
            std::atomic_thread_fence(std::memory_order_acquire);

            // If a publish() ran during our memcpy, `before != after` and
            // we retry. The published-then-reader-claimed protocol means
            // subsequent publishes will skip our slot, so retries converge.
            const std::uint64_t after = seq.load(std::memory_order_relaxed);
            if (before == after) return true;
        }
        return false;
    }

    // The publish sequence: it moves by two on every publish() and stays at the triple's first sequence (0 unless the
    // constructor was given one) until the first. A reader that keeps it can tell "nothing new since I last looked"
    // without copying a frame, which is most frames for a tracker's mostly still screen. Odd while a publish is in
    // progress on the writer's thread.
    std::uint64_t version() const { return seq.load(std::memory_order_acquire); }

    static constexpr std::uint32_t kNone = UINT32_MAX;

private:
    std::uint32_t w;
    std::uint32_t h;
    std::array<std::vector<std::uint32_t>, 3> frames;
    std::atomic<std::uint64_t> seq;               // firstSeq_ until the first publish; even/odd = stable/in-progress
    std::atomic<std::uint32_t> latest{kNone};
    std::atomic<std::uint32_t> readingHint{kNone};
    std::uint64_t firstSeq_ = 0;                  // the sequence of a triple that has not published
    std::uint32_t writing = 0;                    // DSP-thread only
};
