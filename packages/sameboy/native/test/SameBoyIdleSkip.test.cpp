// The Game Boy wait-loop skip (docs/handheld-perf-design.md section 5). The ROM is assembled from
// test/roms/idle-wait.asm at build time and never committed; $014F selects the loop. The positive loop waits on two
// WRAM flags in LSDj's shape while a timer interrupt writes NR12 / NR13 / NR14 and sets one flag; its exit path
// writes NR22 and returns. The negatives poll LY, write HRAM every iteration, or run with interrupts disabled, and
// the second positive loop's flag-set exit reads LY and writes NR22. The observer is the APU write log at skip Off;
// the detection, the skip and its counters are asserted by the cases below, and the last case is the real-song one,
// which reads the fixture tree and skips without it.
//
// Run via `pnpm test:plugin` (this binary is `retroplug-sameboy-test`).

#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <memory>
#include <utility>
#include <vector>

#include <catch2/catch_test_macros.hpp>

#include "system/SystemTypes.hpp"
#include "system/sameboy/InputTypes.hpp"  // GameboyButton
#include "system/sameboy/SameBoyConfig.hpp"
#include "system/sameboy/SameBoySystem.hpp"

namespace {

constexpr double kSampleRate = 48000.0;
constexpr std::uint32_t kBlockFrames = 512;

std::vector<std::uint8_t> readFile(const std::filesystem::path& path) {
    std::ifstream in(path, std::ios::binary);
    REQUIRE(in);
    in.seekg(0, std::ios::end);
    const std::streamoff size = in.tellg();
    in.seekg(0, std::ios::beg);
    std::vector<std::uint8_t> bytes(static_cast<std::size_t>(size));
    REQUIRE(in.read(reinterpret_cast<char*>(bytes.data()), size));
    return bytes;
}

// The wait-loop ROM the cases below drive. The build assembles it only when rgbfix was found at configure time, and it
// is a test-only ROM, so a box with rgbasm and rgblink but no rgbfix still configures and builds: these cases skip with
// the reason rather than the configure failing.
std::vector<std::uint8_t> idleRom() {
#ifdef RP_IDLE_ROM_PATH
    return readFile(RP_IDLE_ROM_PATH);
#else
    SKIP("the idle-wait test ROM is not built: rgbfix was not found at configure time");
    return {};
#endif
}

struct Options {
    std::uint8_t              testCase = 0;   // the byte at $014F
    double                    warmSeconds = 0.5;
    double                    seconds = 0.25;
    SameBoyIdleSkip           idleSkip = SameBoyIdleSkip::Off;
    std::vector<std::uint8_t> sram;
    // Queue a START press at the first measured block's start (its offset is 0 while the queue is empty) and its
    // release at this measured block's start, for the button cases.
    bool                      pressStart = false;
    std::uint32_t             releaseBlock = 0;
    // Push one serial byte at each of these offsets of each of the first `serialBlocks` measured blocks: one wake-up
    // apiece, so a serial-armed loop sees several bytes inside one block.
    std::uint32_t             serialBlocks = 0;
    std::vector<std::uint32_t> serialFrames = {100};
    // Read this address after the run (0 = read nothing): a WRAM counter the ROM keeps, for the progress cases.
    std::uint32_t             counterAddr = 0;
    // Split the measured run into windows of this many seconds and record each one's counters, for the cases that
    // hold the skip keeps engaging over a long run. 0 records no window.
    double                    windowSeconds = 0.0;
    // Set the header's CGB flag (and its checksum), so the cart runs in CGB mode and can switch speed. Off, it runs in
    // the DMG-compatible mode the image is built for.
    bool                      cgbMode = false;
};

struct Run {
    std::vector<SameBoySystem::ApuWrite> writes;
    std::uint64_t replayed = 0;
    std::uint64_t accepted = 0;
    std::uint64_t rejected = 0;
    std::uint64_t heads = 0;
    std::uint64_t steps = 0;
    std::uint64_t mismatches = 0;
    std::uint64_t replacements = 0;
    std::uint64_t backOffs = 0;
    std::uint64_t backOffSkips = 0;
    std::uint64_t oldestVerdictStamp = 0;
    std::uint8_t  counter = 0;
    // (replayed instructions, block steps) per measured window, in order: windowSeconds divides the measured block
    // run. Empty when the case did not ask for windows.
    std::vector<std::pair<std::uint64_t, std::uint64_t>> windows;
};

Run runRom(std::vector<std::uint8_t> rom, const Options& options) {
    REQUIRE(rom.size() > 0x14F);
    rom[0x14F] = options.testCase;
    if (options.cgbMode) {
        rom[0x143] = 0x80;
        std::uint8_t checksum = 0;
        for (std::size_t i = 0x134; i <= 0x14C; ++i) checksum = static_cast<std::uint8_t>(checksum - rom[i] - 1);
        rom[0x14D] = checksum;
    }
    SameBoyConfig cfg;
    cfg.model    = SameBoyModel::CgbC;
    cfg.fastBoot = true;
    cfg.idleSkip = options.idleSkip;
    cfg.sram     = options.sram;
    auto sys = std::make_unique<SameBoySystem>(1, cfg, std::move(rom));
    sys->onActivate(kSampleRate);

    AudioBlockInfo info{};
    info.frames     = kBlockFrames;
    info.sampleRate = kSampleRate;
    std::vector<float> left(kBlockFrames, 0.0f), right(kBlockFrames, 0.0f);
    float* outs[2] = {left.data(), right.data()};
    auto block = [&] {
        std::fill(left.begin(), left.end(), 0.0f);
        std::fill(right.begin(), right.end(), 0.0f);
        sys->prepareForBlock(info);
        while (sys->stepIfBelowTarget(info.frames)) {
        }
        sys->finishBlock(info, outs, 2);
    };

    const auto warmBlocks = static_cast<std::size_t>(options.warmSeconds * kSampleRate / kBlockFrames);
    for (std::size_t i = 0; i < warmBlocks; ++i) block();

    sys->beginApuWriteLog(1u << 20);
    const auto blocks = static_cast<std::size_t>(options.seconds * kSampleRate / kBlockFrames);
    // Even windows with no stub at the end: a 60 s run is 5625 blocks, so 6 windows of 10 s are 937.5 each and the
    // ceiling keeps the last one a full window's length rather than three blocks.
    const auto windowCount = options.windowSeconds > 0.0
        ? std::max<std::size_t>(1, static_cast<std::size_t>(options.seconds / options.windowSeconds + 0.5))
        : std::size_t(0);
    const auto windowBlocks = windowCount > 0 ? std::max<std::size_t>(1, (blocks + windowCount - 1) / windowCount)
                                              : blocks;
    std::vector<std::pair<std::uint64_t, std::uint64_t>> windows;
    std::uint64_t windowReplayed = sys->idleReplayed();
    std::uint64_t windowSteps = sys->idleSteps();
    for (std::size_t i = 0; i < blocks; ++i) {
        if (options.pressStart && i == 0)
            sys->pressButton(static_cast<std::uint8_t>(GameboyButton::Start), true);
        if (options.pressStart && i == options.releaseBlock)
            sys->pressButton(static_cast<std::uint8_t>(GameboyButton::Start), false);
        if (i < options.serialBlocks)
            for (const std::uint32_t frame : options.serialFrames) sys->pushSerialIn(frame, /*byte=*/0x5A);
        block();
        if (windowBlocks > 0 && ((i + 1) % windowBlocks == 0 || i + 1 == blocks)) {
            windows.emplace_back(sys->idleReplayed() - windowReplayed, sys->idleSteps() - windowSteps);
            windowReplayed = sys->idleReplayed();
            windowSteps = sys->idleSteps();
        }
    }
    sys->endApuWriteLog();

    std::uint8_t counter = 0;
    if (options.counterAddr != 0) counter = sys->readCpuByte(options.counterAddr).value_or(0);
    Run run{sys->apuWriteLog(), sys->idleReplayed(), sys->idleLoopsAccepted(), sys->idleLoopsRejected(),
            sys->idleHeads(), sys->idleSteps(), sys->idleEntryMismatches(), sys->idleReplacements(),
            sys->idleBackOffs(), sys->idleBackOffSkips(), sys->idleOldestVerdictStamp(), counter, std::move(windows)};
    return run;
}

} // namespace

TEST_CASE("the wait-loop ROM boots to its two-flag loop and its timer writes APU registers", "[sameboy][idle]") {
    Options options;
    options.testCase = 0;
    const Run run = runRom(idleRom(), options);
    REQUIRE(run.writes.size() > 10);
    bool nr12 = false, nr13 = false, nr14 = false;
    std::uint64_t last = 0;
    for (const auto& write : run.writes) {
        nr12 = nr12 || write.addr == 0xFF12;
        nr13 = nr13 || write.addr == 0xFF13;
        nr14 = nr14 || write.addr == 0xFF14;
        CHECK(write.sample >= last);
        last = write.sample;
    }
    CHECK(nr12);
    CHECK(nr13);
    CHECK(nr14);
    CHECK(run.replayed == 0); // nothing skips yet, and the knob is Off
    CHECK(run.steps > 0);
}

TEST_CASE("idleSkip On finds the two-flag loop head and its Off run never looks", "[sameboy][idle]") {
    const auto rom = idleRom();
    Options options;
    options.testCase = 0;
    options.seconds  = 0.25;

    options.idleSkip = SameBoyIdleSkip::Off;
    const Run off = runRom(rom, options);
    CHECK(off.heads == 0);
    CHECK(off.replayed == 0);

    options.idleSkip = SameBoyIdleSkip::On;
    const Run on = runRom(rom, options);
    CHECK(on.heads > 0);
    CHECK(on.replayed > 0); // the accepted loop's recorded instructions are replayed
    CHECK(on.accepted >= 1); // the loop verifies as pure, so its heads are accepted rather than rejected
}

TEST_CASE("the verifier accepts the pure loop and rejects the IO and RAM-write loops", "[sameboy][idle]") {
    const auto rom = idleRom();
    Options options;
    options.seconds  = 0.25;
    options.idleSkip = SameBoyIdleSkip::On;

    // Every pc of a repeating loop with stable registers is a legitimate head, so a pure loop of N instructions is
    // accepted once per instruction it can start at: between 1 and N accepted variants. The detector stays off until
    // the boot ROM has finished, so no boot-ROM verdict is counted here.
    options.testCase = 0; // .wait, 8 instructions (0x01A4-0x01B3)
    const Run pure = runRom(rom, options);
    CHECK(pure.accepted >= 1);
    CHECK(pure.accepted <= 8);
    CHECK(pure.rejected == 0); // the flag-set exit path is never a seen head, so it is never verified
    CHECK(pure.replayed > 0);
    CHECK(pure.replacements == 0); // eight pcs, one accepted variant each: no pc reaches its cap

    // .poll, 3 instructions (0x01C8-0x01CC). The ldh reads rLY, which is IO, so every head rejects. The first
    // verdicts fill the pcs' budget, then every distinct rLY value is another variant of the xor a head (0x01CA),
    // replacing one of that head's rejected variants: nothing is accepted, yet the table keeps turning over instead of
    // freezing at the cap. The back-off is what keeps this cheap: the cheap variant lookup still runs on every head
    // visit, but a fresh verification runs only once per exponentially growing count of them. A loop that never skips
    // also sends the detector quiet after its first 32768 steps (one step in 64 looked at), which is why the counts
    // stop growing early (measured here: 142 rejections and 8616 head visits refused a verification in the whole run;
    // 922 and 58507 with the detector on every step).
    options.testCase = 1;
    const Run io = runRom(rom, options);
    CHECK(io.accepted == 0);
    CHECK(io.rejected >= 6); // one accepted-lookalike per pc at the start, then a new variant per rLY value
    CHECK(io.replacements > 0); // rejected variants make way rather than the pc going quiet
    CHECK(io.backOffs > 0);     // and the rejections cost a verification only once per back-off
    CHECK(io.backOffSkips > 0);

    // .write, 3 instructions (0x01D2-0x01D6), writes HRAM every iteration: one rejection per pc, three in all,
    // because no register changes and so no head acquires a second variant.
    options.testCase = 2;
    const Run write = runRom(rom, options);
    CHECK(write.accepted == 0);
    CHECK(write.rejected == 3);
    CHECK(write.replacements == 0); // no register changes, so no pc acquires a second variant to replace anything

    options.testCase = 3; // .disabled_wait, the same 8 instructions with IME clear
    const Run disabled = runRom(rom, options);
    // A boundary with interrupts off is one the replay cannot be left standing on: a replayed step executes nothing,
    // so `ime` would stay wherever the loop's own last `ei` or `di` left it, and the `di` of a critical section is
    // exactly where an early dispatch would happen. The boundary rule refuses the verdict, so this loop is rejected and
    // never skipped.
    CHECK(disabled.accepted == 0);
    CHECK(disabled.rejected >= 1);
    CHECK(disabled.replayed == 0);
}

namespace {

// The stream is compared index by index with no sample tolerance: the replay is supposed to be exact, and a 12-sample
// delta (0.25 ms) would hide a stop one instruction late, which is a couple of samples at most. A case that needs a
// tolerance has to say what legitimate source of jitter it is.
void expectSameStreams(const Run& exact, const Run& skip) {
    REQUIRE(exact.writes.size() == skip.writes.size());
    for (std::size_t i = 0; i < exact.writes.size(); ++i) {
        INFO("write " << i << " at $" << std::hex << exact.writes[i].addr);
        CHECK(skip.writes[i].addr == exact.writes[i].addr);
        CHECK(skip.writes[i].value == exact.writes[i].value);
        CHECK(skip.writes[i].sample == exact.writes[i].sample);
    }
}

} // namespace

// A head whose loop turns interrupts off is refused even when it writes nothing and reads only RAM: the `di` takes
// effect at once, so the boundary after it runs with interrupts off, and a replay that left `ime` set would dispatch
// the timer interrupt two instructions before hardware. Case 10's loop is `di; ld a,[hl]; ei; and a; jr z,head` with
// the timer ISR writing NR12 / NR13 / NR14 and an exit path writing NR22, so an early dispatch is audible as well as
// visible in the counters. Measured with the boundary rule removed: 5 accepted variants, 451015 instructions replayed,
// and the stream differs from write 23 on (1 sample early: 23926 against 23927) - inside the 12-sample tolerance the
// replay cases used to allow, which is why they now compare exact samples.
TEST_CASE("a loop that turns interrupts off inside it is never accepted", "[sameboy][idle]") {
    const auto rom = idleRom();
    Options options;
    options.testCase = 10; // .ime_wait
    options.seconds  = 0.5;
    options.idleSkip = SameBoyIdleSkip::Off;
    const Run exact = runRom(rom, options);
    options.idleSkip = SameBoyIdleSkip::On;
    const Run skip = runRom(rom, options);
    CHECK(skip.heads > 0);     // the detector reached the head, so nothing is refused for want of a detection
    CHECK(skip.accepted == 0); // the boundary rule, not a write or an IO read, is what refused it
    CHECK(skip.rejected > 0);
    CHECK(skip.replayed == 0);
    // With the boundary rule removed this loop verifies as pure (it writes nothing and reads only WRAM), its ISR writes
    // land early, and this comparison fails.
    expectSameStreams(exact, skip);
}

// A fresh verdict used to be inserted with stamp 0, so it was the eviction rule's first victim until its first match,
// and every rejection tied at 0, which made the lowest-index rejected entry the one replaced every time. A verdict is
// now stamped with the step counter it is inserted at, so the cache's oldest stamp is a real age as soon as anything is
// in it. Case 8 (the LY exit path) is the read that tells the two apart: each exit iteration's state is one
// the head never sees again, so its rejected verdict is never matched and never re-stamps. Before the fix those stamps
// stayed at 0 for the whole run and the eviction kept replacing them with more 0s; now the oldest surviving entry is
// always one inserted at some step counter the run had passed.
TEST_CASE("a fresh verdict is stamped with the step counter it was inserted at", "[sameboy][idle]") {
    const auto rom = idleRom();
    Options options;
    options.testCase = 8; // .variant_wait: a rejection per exit iteration, which is never matched again
    options.seconds  = 0.5;
    options.idleSkip = SameBoyIdleSkip::On;
    const Run run = runRom(rom, options);
    REQUIRE(run.rejected >= 3);    // the exit path's LY reads reached the verdict table
    REQUIRE(run.replacements > 0); // fresh verdicts landed and older ones made way
    CHECK(run.oldestVerdictStamp > 0);
}

TEST_CASE("the replayed skip keeps the timer interrupt's APU register stream identical", "[sameboy][idle]") {
    const auto rom = idleRom();
    Options options;
    options.testCase  = 0;
    options.seconds   = 0.5;
    options.idleSkip  = SameBoyIdleSkip::Off;
    const Run exact = runRom(rom, options);
    options.idleSkip = SameBoyIdleSkip::On;
    const Run skip = runRom(rom, options);
    CHECK(skip.replayed > 0);
    expectSameStreams(exact, skip);
    // Every pc of a repeating loop with stable registers is a legitimate head, so the pure 8-instruction .wait loop
    // accepts once per instruction it can start at: between 1 and 8 variants. The detector is inactive until the boot
    // ROM has finished, so no boot-ROM verdict is counted, and the flag-set exit path is never a seen head (the ISR's
    // ~24 block steps flush the 16-entry ring), so nothing is rejected.
    CHECK(skip.accepted >= 1);
    CHECK(skip.accepted <= 8);
    CHECK(skip.rejected == 0);
}

TEST_CASE("a flag-set exit path that writes an APU register is never skipped", "[sameboy][idle]") {
    const auto rom = idleRom();
    Options options;
    options.testCase  = 4;
    options.seconds   = 0.5;
    options.idleSkip  = SameBoyIdleSkip::Off;
    const Run exact = runRom(rom, options);
    options.idleSkip = SameBoyIdleSkip::On;
    const Run skip = runRom(rom, options);
    // This exit path leaves F2 set, and the ISR toggles F2, so the path recurs with a flag byte the accepted variant
    // never recorded. Under a once-per-pc cached verdict the skip would still match this head and swallow the NR22
    // writes; under the per-entry read check the F2 byte in the recorded reads mismatches, so the head is verified
    // again instead of skipped, and the new variant is refused. Both counters prove the check ran: `mismatches`
    // counts the refused skip entries, `rejected` the refusals the fresh verification then reached from the flag-set
    // path (it reads LY and writes NR22, both disqualifying). Measured: 13423 mismatches, 12 rejected, 2 accepted
    // variants of the pure .wait4 loop.
    CHECK(skip.mismatches >= 1);
    CHECK(skip.rejected >= 1);
    // The exit path spins writing NR22 for the ~16 ms F2 window, and the skip stops at the exact instruction boundary
    // an interrupt would be taken at, so its spin count is the exact mode's too: this case compares index by index
    // like the pure-loop one. (Under 32-cycle chunks the spin count followed the cycle alignment instead, which is why
    // it used to compare the collapsed per-register sequence: NR22 always $5A, and the ISR's NR12 / NR13 / NR14
    // cycling with the timer.)
    expectSameStreams(exact, skip);
    CHECK(skip.replayed > 0);
    CHECK(skip.accepted >= 1);
}

TEST_CASE("the IO, RAM-write and interrupts-off loops skip nothing", "[sameboy][idle]") {
    const auto rom = idleRom();
    Options options;
    options.seconds  = 0.5;
    options.idleSkip = SameBoyIdleSkip::On;
    // An int loop variable: MSVC's C4244 flags the narrowing `{1, 2, 3}` to std::uint8_t elements under /W4 /WX.
    for (const int testCase : {1, 2, 3}) {
        options.testCase = static_cast<std::uint8_t>(testCase);
        const Run run = runRom(rom, options);
        INFO("case " << testCase);
        CHECK(run.replayed == 0);
    }
}

// idle-wait.asm's case 8 is the shape that spends a head's variant budget while it holds an accepted variant: its
// exit path re-enters both heads with the LY value it just read in `a`, so every exit iteration is a state neither
// head has seen and verifies as a rejection (the LY read is IO). One accepted variant plus three rejected ones fill
// the four-variant budget of 0x02D0 `or [hl]` and 0x02D1 `jr z`, and a new state every 16 timer ticks keeps arriving.
// Under the old fixed table the next such state marked the pc exhausted for good; now a rejected variant makes way for
// it, so the budget spends and refills instead of freezing, and the pure state's accepted variant keeps its slot
// (replacement prefers a rejected one). Driving the blocks here rather than through runRom makes the two windows below
// both post-saturation, so no replay counted before it can stand in for one counted after.
TEST_CASE("a head whose exit keeps producing rejected variants keeps skipping after replacement", "[sameboy][idle]") {
    auto rom = idleRom();
    REQUIRE(rom.size() > 0x14F);
    rom[0x14F] = 8; // .variant_wait
    SameBoyConfig cfg;
    cfg.model    = SameBoyModel::CgbC;
    cfg.fastBoot = true;
    cfg.idleSkip = SameBoyIdleSkip::On;
    auto sys = std::make_unique<SameBoySystem>(1, cfg, std::move(rom));
    sys->onActivate(kSampleRate);

    AudioBlockInfo info{};
    info.frames     = kBlockFrames;
    info.sampleRate = kSampleRate;
    std::vector<float> left(kBlockFrames, 0.0f), right(kBlockFrames, 0.0f);
    float* outs[2] = {left.data(), right.data()};
    const auto blocks = [&](double seconds) {
        const auto count = static_cast<std::size_t>(seconds * kSampleRate / kBlockFrames);
        for (std::size_t i = 0; i < count; ++i) {
            sys->prepareForBlock(info);
            while (sys->stepIfBelowTarget(info.frames)) {
            }
            sys->finishBlock(info, outs, 2);
        }
    };

    blocks(0.5); // the boot ROM first: the detector is inactive until it has finished
    REQUIRE(sys->idleHeads() > 0);
    REQUIRE(sys->idleLoopsAccepted() >= 1);    // the pure variant at 0x02D0
    REQUIRE(sys->idleLoopsRejected() >= 3);    // the exit path's LY reads, and the pcs whose verification reaches them
    REQUIRE(sys->idleReplacements() > 0);      // the budget spent and refilled, not frozen at its cap

    const std::uint64_t afterBoot = sys->idleReplayed();
    blocks(0.25);
    const std::uint64_t quarter = sys->idleReplayed() - afterBoot;
    blocks(0.75);
    const std::uint64_t threeQuarters = sys->idleReplayed() - afterBoot - quarter;
    // Every instruction below is replayed after the head's budget has been spent and refilled several times over. The
    // windows are 1:3 in length, so the second must replay at a comparable rate rather than a decaying one; the bar is
    // the same 2:1 the fixed table's freeze needed to fail.
    // Measured: 4521 replacements, 25323 replayed in the 0.25 s window, 69658 in the 0.75 s one (under the fixed
    // table the later windows were zero), 4535 back-offs.
    CHECK(quarter > 0);
    CHECK(threeQuarters > quarter * 2);
}

// A window's skipped share: the instructions the skip replayed for the block steps that ran in it. (One step is one
// GB_run when nothing is skipped; when the skip stands in, one step replays a whole wait-loop iteration's worth.)
namespace {

double replayShare(const std::pair<std::uint64_t, std::uint64_t>& window) {
    if (window.second == 0) return 0.0;
    return static_cast<double>(window.first) / static_cast<double>(window.second);
}

bool shareKept(const std::pair<std::uint64_t, std::uint64_t>& first,
               const std::pair<std::uint64_t, std::uint64_t>& last) {
    // last share >= first share / 2, in exact integers: 2 * lastReplayed * firstSteps >= firstReplayed * lastSteps.
    return 2 * last.first * first.second >= first.first * last.second;
}

} // namespace

// idle-wait.asm's case 9: the pure wait's exit advances a context counter in DE, so every context is a head state the
// cache has not seen and the per-pc cap (4) is passed after four of them. Replacement is what keeps the skip: at the
// cap the new context replaces the least recently matched accepted variant of that pc, is accepted in its turn, and
// the skip re-engages. Under the old rule the pc was exhausted at the cap and every later context ran exact forever,
// so a late window replayed nothing. This is the unit-level counterpart of the real-song case.
TEST_CASE("a head taking more contexts than the per-pc cap keeps skipping after replacement", "[sameboy][idle]") {
    const auto rom = idleRom();
    Options options;
    options.testCase      = 9; // .context_wait: pure wait, exit advances DE
    options.warmSeconds   = 0.5;
    options.seconds       = 2.0;
    options.windowSeconds = 0.5; // four windows, the first two long past the four-context cap

    options.idleSkip = SameBoyIdleSkip::Off;
    const Run off = runRom(rom, options);
    CHECK(off.replayed == 0);

    options.idleSkip = SameBoyIdleSkip::On;
    const Run on = runRom(rom, options);
    REQUIRE(on.windows.size() >= 4);
    // Four contexts saturate the cap and every further one needs a replacement, so this is not a small count.
    CHECK(on.replacements > 4);
    // Nothing is ever banned: the skip engages in every window, and the last one's share holds at least half the
    // first's rather than decaying to zero.
    for (const auto& window : on.windows) CHECK(window.first > 0);
    CHECK(shareKept(on.windows.front(), on.windows.back()));
    // Measured: 432 accepted (three head pcs times the ~144 contexts the run passes through), 0 rejected, 420
    // replacements, and a skipped share of 16.5 in every window: each block step replays about sixteen instructions.
}

// idle-wait.asm's case 6 keeps its wake count here (W_WAKES).
constexpr std::uint32_t kWakes = 0xC010;

TEST_CASE("a halt loop keeps counting its wake-ups with idleSkip On", "[sameboy][idle]") {
    const auto rom = idleRom();
    Options options;
    options.testCase     = 6; // .halt_loop: halt, read the ISR's flag, count the wake, halt again
    options.seconds      = 0.3;
    options.serialBlocks = 20; // one byte a block, so twenty wake-ups
    options.counterAddr  = kWakes;

    options.idleSkip = SameBoyIdleSkip::Off;
    const Run off = runRom(rom, options);
    REQUIRE(off.counter == 20); // one wake per byte, with nothing skipping

    options.idleSkip = SameBoyIdleSkip::On;
    const Run on = runRom(rom, options);
    // A halted CPU's GB_run reads nothing, writes nothing and changes no register (sm83_cpu.c's GB_cpu_run), so a
    // verdict taken from that state has no read to check and matches every later visit: the skip would run from the
    // resume pc to the next interrupt forever and the wake path would never run. The count must match the knob-Off
    // run, no verdict may be accepted for these pcs, and nothing may skip. With the halted guard and the zero-read
    // refusal both removed the count is 8 of 20 (a verdict accepted, 27647 instructions replayed).
    CHECK(on.counter == off.counter);
    CHECK(on.accepted == 0);
    CHECK(on.replayed == 0);
}

namespace {

// idle-wait.asm's case 7 publishes the pad's button group to NR21, $F7 while START is down and $FF once the poll loop
// has read it up: the APU log is where the ROM's two observations of the press land.
struct Nr21Write {
    std::uint8_t  value;
    std::uint64_t sample;
};

std::vector<Nr21Write> nr21Writes(const Run& run) {
    std::vector<Nr21Write> out;
    for (const SameBoySystem::ApuWrite& write : run.writes)
        if (write.addr == 0xFF16) out.push_back({write.value, write.sample});
    return out;
}

// The serial ISR's NR23 write marks the offset the pump delivered a host byte at, so it is how a test reads a byte's
// timing (idle-wait.asm's SerialIsr).
struct Nr23Write {
    std::uint8_t  value;
    std::uint64_t sample;
};

std::vector<Nr23Write> nr23Writes(const Run& run) {
    std::vector<Nr23Write> out;
    for (const SameBoySystem::ApuWrite& write : run.writes)
        if (write.addr == 0xFF18) out.push_back({write.value, write.sample});
    return out;
}

} // namespace

TEST_CASE("a button press the skip could run past still lands at its offset", "[sameboy][idle]") {
    const auto rom = idleRom();
    Options options;
    options.testCase     = 7; // .button_loop: a pure wait whose only interrupt is the pad's
    options.seconds      = 0.4;
    options.pressStart   = true; // offset 0 of the first measured block, the case the clamp used to skip past
    options.releaseBlock = 20;   // ... and its release 20 blocks on, so the ROM observes both edges

    options.idleSkip = SameBoyIdleSkip::Off;
    const Run off = runRom(rom, options);
    const auto offWrites = nr21Writes(off);
    REQUIRE(offWrites.size() == 2); // the pad ISR's down, then the poll loop's up
    CHECK(offWrites[0].value == 0xF7);
    CHECK(offWrites[1].value == 0xFF);

    options.idleSkip = SameBoyIdleSkip::On;
    const Run on = runRom(rom, options);
    const auto onWrites = nr21Writes(on);
    // A press whose offset the frame count has already reached is not skipped past: the skip stops short, this step
    // falls through to the drain and a normal GB_run, and the pad's interrupt fires where the queue put it. With the
    // clamp missing the skip runs to the block's end before the drain, the entry stays at offset 0 for every later
    // block, and the ROM never wakes at all: 0 writes here instead of 2.
    REQUIRE(onWrites.size() == offWrites.size());
    CHECK(onWrites[0].value == offWrites[0].value);
    CHECK(onWrites[1].value == offWrites[1].value);
    // The press is exact: its interrupt is raised by the drain that applies it, with no bounce to speak of. The
    // release is read by the ROM's own poll loop after SameBoy's bounce emulation has stopped randomising that pad's
    // reads (about 2 ms after the edge), so its sample is bounded by that window rather than by the skip.
    const std::uint64_t pressDelta = onWrites[0].sample > offWrites[0].sample
        ? onWrites[0].sample - offWrites[0].sample : offWrites[0].sample - onWrites[0].sample;
    const std::uint64_t releaseDelta = onWrites[1].sample > offWrites[1].sample
        ? onWrites[1].sample - offWrites[1].sample : offWrites[1].sample - onWrites[1].sample;
    CHECK(pressDelta <= 12);   // 0.25 ms at 48 kHz
    CHECK(releaseDelta <= 120); // 2.5 ms: the bounce window, not the skip
    CHECK(on.replayed > 0);    // the skip did engage in this run, once the pad had gone quiet
}

// idle-wait.asm's case 11 is a serial-armed wait whose exit advances a wake counter in DE, so every host byte is a head
// state the cache has not seen and every wake costs a fresh verification. Its wait iteration carries twelve nops, so
// one verification spans most of an audio sample, and bytes arrive one a sample: a byte therefore comes due inside a
// verification on purpose. The verifier used to stop only at the block's end (up to 64 instructions ahead), so the pump
// applied such a byte a sample or more late - and a MIDI slave's byte timing is what sync is made of. Verification now
// stops at the same target the skip does. Measured with that stop removed: bytes 123, 125 and 126 of 128 land one
// sample late (the comparison below reports them).
TEST_CASE("a serial byte due during a verification is still delivered at its own offset", "[sameboy][idle]") {
    const auto rom = idleRom();
    Options options;
    options.testCase     = 11; // .serial_context_loop
    options.seconds      = 0.2;
    options.serialBlocks = 8;
    options.serialFrames = {100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115};

    options.idleSkip = SameBoyIdleSkip::Off;
    const Run off = runRom(rom, options);
    const auto offMarks = nr23Writes(off);
    REQUIRE(offMarks.size() == options.serialBlocks * options.serialFrames.size()); // one marker per byte delivered

    options.idleSkip = SameBoyIdleSkip::On;
    const Run on = runRom(rom, options);
    // The detector reached this head and verified it, so Off and On cannot agree merely because nothing ran.
    CHECK(on.heads > 0);
    CHECK(on.accepted + on.rejected > 0);
    const auto onMarks = nr23Writes(on);
    REQUIRE(onMarks.size() == offMarks.size());
    for (std::size_t i = 0; i < offMarks.size(); ++i) {
        INFO("byte " << i);
        CHECK(onMarks[i].value == offMarks[i].value);
        // Exact, not a tolerance: with verification running on to the block's end instead, a byte that falls due inside
        // one is applied a sample late, and this is the read that shows it.
        CHECK(onMarks[i].sample == offMarks[i].sample);
    }
}

namespace {

// The CPU's registers at the end of every measured block, and the serial ISR's markers, for the block-boundary case.
struct BlockEnds {
    std::vector<std::vector<std::uint32_t>> registers;
    std::vector<Nr23Write>                  marks;
    std::uint64_t                           verified = 0;  // verdicts made, accepted or rejected
    std::uint64_t                           replayed = 0;
};

BlockEnds runBlockEnds(std::vector<std::uint8_t> rom, SameBoyIdleSkip mode, std::size_t blocks) {
    rom[0x14F] = 11; // .serial_context_loop: every wake is a fresh verification
    SameBoyConfig cfg;
    cfg.model    = SameBoyModel::CgbC;
    cfg.fastBoot = true;
    cfg.idleSkip = mode;
    auto sys = std::make_unique<SameBoySystem>(1, cfg, std::move(rom));
    sys->onActivate(kSampleRate);

    AudioBlockInfo info{};
    info.frames     = kBlockFrames;
    info.sampleRate = kSampleRate;
    std::vector<float> left(kBlockFrames, 0.0f), right(kBlockFrames, 0.0f);
    float* outs[2] = {left.data(), right.data()};
    auto block = [&] {
        sys->prepareForBlock(info);
        while (sys->stepIfBelowTarget(info.frames)) {
        }
        sys->finishBlock(info, outs, 2);
    };
    const auto warmBlocks = static_cast<std::size_t>(0.25 * kSampleRate / kBlockFrames);
    for (std::size_t i = 0; i < warmBlocks; ++i) block();

    BlockEnds out;
    sys->beginApuWriteLog(1u << 16);
    for (std::size_t i = 0; i < blocks; ++i) {
        // A byte at offset 0, applied by the block's first step, and one late in the block at an offset that moves
        // through the last sixteen samples, so the verification its wake starts runs across the block's end in some
        // blocks: the next block's offset-0 byte is then the input a step run past the end would apply late.
        sys->pushSerialIn(0, 0x5A);
        sys->pushSerialIn(kBlockFrames - 16 + static_cast<std::uint32_t>(i % 16), 0x5A);
        block();
        std::vector<rp::CpuRegister> registers;
        sys->cpuRegistersInto(rp::appendTo(registers));
        std::vector<std::uint32_t> values;
        for (const rp::CpuRegister& r : registers) values.push_back(r.value);
        out.registers.push_back(std::move(values));
    }
    block(); // the last block's late byte can reach the port on its final sample, so its ISR's marker lands in this one
    sys->endApuWriteLog();
    Run run;
    run.writes = sys->apuWriteLog();
    out.marks = nr23Writes(run);
    out.verified = sys->idleLoopsAccepted() + sys->idleLoopsRejected();
    out.replayed = sys->idleReplayed();
    return out;
}

} // namespace

// A verification can end on the block's last sample: its last GB_run is the one that brings the frame count to the
// block's size. The step must then return, as an Off run's loop does at that same boundary, and not go on to a GB_run
// of its own: that instruction would run past the block's end, so a host byte or button queued at offset 0 of the next
// block would reach the CPU one instruction late. Every block's end must leave the CPU at the Off run's boundary.
// Measured with that return removed: 6 of the 96 block ends stand one nop further on (pc + 1). An instruction is a
// small fraction of a sample, so the markers below did not move in that run; the registers are the read that shows it.
TEST_CASE("a verification that reaches the block's end runs nothing past it", "[sameboy][idle]") {
    const auto rom = idleRom();
    constexpr std::size_t kBlocks = 96;
    const BlockEnds off = runBlockEnds(rom, SameBoyIdleSkip::Off, kBlocks);
    const BlockEnds on = runBlockEnds(rom, SameBoyIdleSkip::On, kBlocks);
    CHECK(off.replayed == 0);
    CHECK(on.verified > 0);
    CHECK(on.replayed > 0);
    REQUIRE(off.registers.size() == kBlocks);
    REQUIRE(on.registers.size() == kBlocks);
    std::size_t differing = 0;
    for (std::size_t i = 0; i < kBlocks; ++i) {
        INFO("block " << i);
        CHECK(on.registers[i] == off.registers[i]);
        if (on.registers[i] != off.registers[i]) ++differing;
    }
    CHECK(differing == 0);
    REQUIRE(off.marks.size() == 2 * kBlocks); // one marker per byte delivered
    REQUIRE(on.marks.size() == off.marks.size());
    for (std::size_t i = 0; i < off.marks.size(); ++i) {
        INFO("byte " << i);
        CHECK(on.marks[i].sample == off.marks[i].sample);
    }
}

// A recorded step's cycle count is in units that halve in single speed, so a verdict replays only at the speed it was
// recorded at, and the cache tells verdicts apart by that speed as well as by head state and reads. Case 12's head is
// the same at both speeds, so a single-speed verdict matched the double-speed head; the skip then refused it on speed
// and nothing verified the head again. Measured with the speed left out of the match: 0 instructions replayed after
// the switch, and 8 verdicts accepted, all of them before it (16 with the speed in the match, 8 at each speed).
TEST_CASE("a verdict recorded at one clock speed is not matched at the other", "[sameboy][idle]") {
    const auto rom = idleRom();
    Options options;
    options.testCase      = 12;
    options.cgbMode       = true;
    options.warmSeconds   = 0.75;   // the eighth wake and its switch, at about 32 wakes a second, are behind this
    options.seconds       = 0.5;
    options.windowSeconds = 0.5;    // one window: what the measured run replayed, all of it in double speed
    options.counterAddr   = 0xFF4D; // KEY1, whose bit 7 is the speed the CPU runs at

    options.idleSkip = SameBoyIdleSkip::Off;
    const Run exact = runRom(rom, options);
    CHECK((exact.counter & 0x80) != 0); // the switch happened: the measured run is in double speed

    options.idleSkip = SameBoyIdleSkip::On;
    const Run skip = runRom(rom, options);
    CHECK((skip.counter & 0x80) != 0);
    expectSameStreams(exact, skip);
    CHECK(skip.accepted > 0);
    REQUIRE(skip.windows.size() == 1);
    CHECK(skip.windows.front().first > 0); // the skip still engages after the switch
}

TEST_CASE("a linked Game Boy is never detected or skipped through", "[sameboy][idle]") {
    auto rom = idleRom();
    rom[0x14F] = 0; // the pure two-flag wait
    SameBoyConfig cfg;
    cfg.model    = SameBoyModel::CgbC;
    cfg.fastBoot = true;
    cfg.idleSkip = SameBoyIdleSkip::On;
    auto a = std::make_unique<SameBoySystem>(1, cfg, rom);
    auto b = std::make_unique<SameBoySystem>(2, cfg, rom);
    a->linkPeers_ = {b.get()};
    b->linkPeers_ = {a.get()};
    a->onActivate(kSampleRate);
    b->onActivate(kSampleRate);

    AudioBlockInfo info{};
    info.frames     = kBlockFrames;
    info.sampleRate = kSampleRate;
    std::vector<float> left(kBlockFrames, 0.0f), right(kBlockFrames, 0.0f);
    float* outs[2] = {left.data(), right.data()};
    auto block = [&](SameBoySystem& sys) {
        sys.prepareForBlock(info);
        while (sys.stepIfBelowTarget(info.frames)) {
        }
        sys.finishBlock(info, outs, 2);
    };
    // The coupled group's own stepping: one GB_run apiece, alternating.
    const auto blocks = static_cast<std::size_t>(1.0 * kSampleRate / kBlockFrames);
    for (std::size_t i = 0; i < blocks; ++i) {
        block(*a);
        block(*b);
    }

    // Verification runs up to 64 GB_run calls inside one step, which would break a coupled group's round-robin and the
    // serial bits ferried between the members mid-block, so the detector stays off while a cable links the console.
    // Without that condition each console counts 1610 heads and replays 90595 instructions here.
    CHECK(a->idleHeads() == 0);
    CHECK(a->idleReplayed() == 0);
    CHECK(b->idleHeads() == 0);
    CHECK(b->idleReplayed() == 0);
}

TEST_CASE("an armed rewind buffer refuses the skip", "[sameboy][idle]") {
    auto rom = idleRom();
    rom[0x14F] = 0; // the pure two-flag wait, which the skip takes when no rewind buffer is armed
    SameBoyConfig cfg;
    cfg.model    = SameBoyModel::CgbC;
    cfg.fastBoot = true;
    cfg.idleSkip = SameBoyIdleSkip::On;
    auto sys = std::make_unique<SameBoySystem>(1, cfg, rom);
    sys->onActivate(kSampleRate);
    sys->armRewindForTest(0.1); // the only thing that arms a rewind buffer

    AudioBlockInfo info{};
    info.frames     = kBlockFrames;
    info.sampleRate = kSampleRate;
    std::vector<float> left(kBlockFrames, 0.0f), right(kBlockFrames, 0.0f);
    float* outs[2] = {left.data(), right.data()};
    const auto blocks = static_cast<std::size_t>(1.0 * kSampleRate / kBlockFrames);
    for (std::size_t i = 0; i < blocks; ++i) {
        sys->prepareForBlock(info);
        while (sys->stepIfBelowTarget(info.frames)) {
        }
        sys->finishBlock(info, outs, 2);
    }
    // A replayed instruction executes nothing, so a vblank inside one loses the GB_rewind_push a GB_run would make:
    // with a rewind buffer armed the detector still sees the loop's heads but nothing may be skipped. (Rewind is inert
    // in this build, whose only arming call is this test's seam.)
    CHECK(sys->idleHeads() > 0);
    CHECK(sys->idleLoopsAccepted() > 0); // the verdict is there: it is the skip that the buffer refuses
    CHECK(sys->idleReplayed() == 0);
}

// A core that goes a long time without a skip samples its detector at a stride instead of running it every step (the
// knob's cost on code with no wait loop). The armed rewind buffer is what keeps this one from skipping for a second,
// which is far past the quiet threshold; once it is disarmed the sampled detector must still find the two-flag loop and
// skip it, which puts the detector back on every step. The APU write stream across the whole run must be the knob
// Off's: sampling decides only when the detector looks, never what a skip does.
TEST_CASE("a quiet detector still finds the loop and its skip keeps the APU stream", "[sameboy][idle]") {
    auto rom = idleRom();
    REQUIRE(rom.size() > 0x14F);
    rom[0x14F] = 0; // the pure two-flag wait
    const auto run = [&](SameBoyIdleSkip mode, bool& quietWhileArmed, bool& quietAfter, std::uint64_t& replayed) {
        SameBoyConfig cfg;
        cfg.model    = SameBoyModel::CgbC;
        cfg.fastBoot = true;
        cfg.idleSkip = mode;
        auto sys = std::make_unique<SameBoySystem>(1, cfg, rom);
        sys->onActivate(kSampleRate);
        AudioBlockInfo info{};
        info.frames     = kBlockFrames;
        info.sampleRate = kSampleRate;
        std::vector<float> left(kBlockFrames, 0.0f), right(kBlockFrames, 0.0f);
        float* outs[2] = {left.data(), right.data()};
        const auto blocks = [&](double seconds) {
            const auto count = static_cast<std::size_t>(seconds * kSampleRate / kBlockFrames);
            for (std::size_t i = 0; i < count; ++i) {
                sys->prepareForBlock(info);
                while (sys->stepIfBelowTarget(info.frames)) {
                }
                sys->finishBlock(info, outs, 2);
            }
        };
        sys->beginApuWriteLog(1u << 20);
        sys->armRewindForTest(0.1);
        blocks(1.0);
        quietWhileArmed = sys->idleQuiet();
        const std::uint64_t replayedArmed = sys->idleReplayed();
        sys->armRewindForTest(0.0); // disarmed: GB_idle_can_skip no longer refuses
        blocks(0.25);
        quietAfter = sys->idleQuiet();
        replayed = sys->idleReplayed() - replayedArmed;
        sys->endApuWriteLog();
        return sys->apuWriteLog();
    };

    bool quietArmed = false, quietAfter = false;
    std::uint64_t replayed = 0;
    const auto off = run(SameBoyIdleSkip::Off, quietArmed, quietAfter, replayed);
    CHECK_FALSE(quietArmed); // the knob Off never runs the detector, so it never goes quiet either
    CHECK(replayed == 0);

    const auto on = run(SameBoyIdleSkip::On, quietArmed, quietAfter, replayed);
    CHECK(quietArmed);       // a second with every skip refused is far past the quiet threshold
    CHECK(replayed > 0);     // the sampled detector found the loop once the skip was possible again
    CHECK_FALSE(quietAfter); // and the skip put it back on every step
    REQUIRE(on.size() == off.size());
    for (std::size_t i = 0; i < on.size(); ++i) {
        INFO("APU write " << i);
        CHECK(on[i].addr == off[i].addr);
        CHECK(on[i].value == off[i].value);
        CHECK(on[i].sample == off[i].sample);
    }
}

namespace {

std::filesystem::path resourcesRoot() {
    if (const char* env = std::getenv("RETROPLUG_RESOURCES_DIR")) return env;
    return {};
}

} // namespace

TEST_CASE("a real LSDj song keeps its APU register stream under idleSkip", "[sameboy][idle][local]") {
    const auto root = resourcesRoot();
    if (root.empty()) SKIP("RETROPLUG_RESOURCES_DIR is not set");
    const auto romPath = root / "retro" / "lsdj942bitbrigade_1.gb";
    const auto savPath = root / "retro" / "lsdj942bitbrigade_1.sav";
    if (!std::filesystem::exists(romPath) || !std::filesystem::exists(savPath))
        SKIP("no lsdj942bitbrigade fixture under " << root);
    const auto rom = readFile(romPath);
    const auto sav = readFile(savPath);

    // Sixty seconds of song, not eight. The wait loop's head carries a copy of the ROM's row counter in DE, so each
    // new row is a head state the cache has not seen; with a fixed table the per-pc variant budget (4) was spent
    // within about five seconds and the skip then never engaged again, which is why this case used to stop at 8 s.
    // With replacement the head re-verifies per row and keeps skipping, so the length is now bounded by this case's
    // wall time rather than by the cache.
    Options options;
    options.warmSeconds   = 6.0;   // the bench's warm-up, so the cart sits on the song screen
    options.seconds       = 60.0;
    options.windowSeconds = 10.0;  // the per-window shares the sustained-engagement bar is about
    options.pressStart    = true;  // the bench's START: the song plays
    options.sram          = sav;
    options.idleSkip      = SameBoyIdleSkip::Off;
    const Run exact = runRom(rom, options);
    options.idleSkip = SameBoyIdleSkip::On;
    const Run skip = runRom(rom, options);
    REQUIRE(exact.writes.size() > 100); // the song's own APU traffic, not just the boot
    expectSameStreams(exact, skip);
    CHECK(skip.accepted > 0);
    CHECK(skip.replacements > 0); // the head took more states than its per-pc cap allows at once
    // Not just "the loop was accepted": the skip must be moving the clock, so the instructions it replayed must be a
    // real share of the block steps it stood in for.
    CHECK(skip.steps > 0);
    CHECK(skip.replayed * 2 >= skip.steps);
    // And it must still be doing that at the end of the song, not just in the first seconds: the last 10 s window's
    // skipped share holds at least half of the first's. With the fixed table the skip was gone by 4.7 s, so the last
    // window replayed nothing at all.
    REQUIRE(skip.windows.size() >= 6);
    CHECK(shareKept(skip.windows.front(), skip.windows.back()));
    for (std::size_t i = 0; i < skip.windows.size(); ++i)
        std::printf("[idle-skip] bitbrigade window %zu (10 s): %.2f share (%llu replayed / %llu steps)\n", i,
                    replayShare(skip.windows[i]), static_cast<unsigned long long>(skip.windows[i].first),
                    static_cast<unsigned long long>(skip.windows[i].second));
    std::printf("[idle-skip] bitbrigade: %llu replayed, %llu steps, %llu accepted, %llu rejected, %llu replacements, "
                "%llu back-offs, %llu back-off skips\n",
                static_cast<unsigned long long>(skip.replayed),
                static_cast<unsigned long long>(skip.steps),
                static_cast<unsigned long long>(skip.accepted),
                static_cast<unsigned long long>(skip.rejected),
                static_cast<unsigned long long>(skip.replacements),
                static_cast<unsigned long long>(skip.backOffs),
                static_cast<unsigned long long>(skip.backOffSkips));
}
