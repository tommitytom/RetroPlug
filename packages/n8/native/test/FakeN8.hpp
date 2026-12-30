#pragma once

// A model of the Everdrive N8 Pro's USB side, enough for the cart's link, its jobs and the node that drives them: it
// parses Edio's command frames as they are written (status, memory reads and writes, the SD directory and file API,
// with a failure it can inject into a directory load, a file write, a file read or an expansion-volume write), counts
// the files open on the card, keeps a 64 KB battery (logged if anything touches it) and the FPGA config block (map_idx
// 255 while a menu reached by power-on shows; a menu the console's RESET reached leaves it at the game's mapper, as the
// real cart does), answers the menu's '*' commands while the menu is showing (skipping every byte that is not a '*', so
// a '*t' wrapped in a SysEx is answered too, and stopping at ERROR:40 when a '*' is followed by a byte that is not a
// command, after which it still answers '*t' and nothing else; an optional model of the booting OS after a RESET, off
// by default: a note byte in a window about a third of a second in sends it to ERROR:40, and it can be silent for a
// boot time), and a game started from the cart's own browser (startFromBrowser: the config block reads zero while the
// OS loads it, and a FIFO byte arriving then is read as one of the OS's MCU status replies, ERROR:40, and the game
// never starts), and plays BlipToaster's end of the reliable link while a game that speaks it runs (its acks late, a connect's
// sync's among them, never, or reporting every frame damaged, when a case asks, and an ack for bytes that came unframed, as the ROM writes one).
// Every event (a FIFO write, a battery read, a file block) lands in one ordered log, and every byte a port took is kept
// as it came (wire()), but a refused expansion-volume write's, which never reached the cart.
//
// Shared by retroplug-n8-test (Ops.test.cpp: the menu and the operations; N8MenuGuard.test.cpp and
// N8Provider.test.cpp; N8Host.test.cpp and N8CartLink.test.cpp: the host and the cart's device link; through
// CartRig.hpp N8CartJobs, N8CartStorage, N8CartRelease, N8CartMenuGuard and N8CartLateSync: the jobs, the pause, the
// menu guard and a link framed late,
// against N8Host with no engine; FakeN8.test.cpp: the model itself),
// retroplug-engine-graph-test (N8Adapters.test.cpp: the production adapters behind a real Engine) and the test host, retroplug-host (a
// test:native session through the real facet, packages/native/src/main.cpp), so all of them drive one model of the
// cart rather than several that could drift. No `serial` lib, no hardware.
//
// A port that fails does as the desktop's SerialTransport does with a deps/serial exception: it answers short (a write
// that took nothing) or not at all, and keeps the text as failure(), which the link and the jobs report.

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <deque>
#include <initializer_list>
#include <map>
#include <memory>
#include <mutex>
#include <set>
#include <stdexcept>
#include <string>
#include <thread>
#include <utility>
#include <vector>

#include "n8/Edio.hpp"
#include "n8/desktop/N8Link.hpp"
#include "n8/desktop/PortTransport.hpp"

namespace retroplug::test {

using Bytes = std::vector<std::uint8_t>;
using rp::n8::Edio;

// The cart: what every port opened on it shares, under one lock (the serial thread drives it while the test reads).
struct FakeN8 {
    std::mutex               mu;
    Bytes                    sram = Bytes(Edio::SIZE_SRM_GAME, 0);
    Bytes                    cfg  = Bytes(Edio::SIZE_CFG, 0);
    std::map<std::string, Bytes> files;
    bool                     menu = true;           // the file browser is showing (it answers '*' commands)
    // ... reached by the console's RESET (resetToMenu), not a power-on: the config block keeps the game's mapper, since
    // the FPGA routes the OS mapper on a reset without the OS writing map_idx 255 (docs/n8-menu-guard-reset-design.md)
    bool                     resetMenu = false;
    // The menu read a '*' followed by a byte that is not one of its commands and stopped answering, as the N8 OS stops
    // on "ERROR:40 unexpected io status": what a stream carrying 0x2A does to it sooner or later
    bool                     error40 = false;
    // The OS boot window measured on a real N8 Pro (docs, spec/13): off by default, so no case moves. On, a byte below
    // 0xF8 (a note, not a clock tick) read between bootWindowFromMs and bootWindowToMs after a RESET sends the booting
    // OS to ERROR:40, and the menu answers no '*t' for the first bootMs after it (0: it answers at once)
    bool                     bootWindowModel = false;
    int                      bootWindowFromMs = 330, bootWindowToMs = 400;
    int                      bootMs = 0;
    std::chrono::steady_clock::time_point resetAt{};  // the last resetToMenu
    // A game started from the cart's own browser (startFromBrowser) and not yet running: the OS has cleared the config
    // block and loads the game until startUntil, then writes the game's block and jumps to it. The OS reads its MCU's
    // status replies from the FIFO the host writes (edn8-pro-pub edio/everdrive.c, ed_check_status), so a host byte
    // arriving meanwhile is taken for one: ERROR:40, and the game never starts.
    bool                                  startingFromBrowser = false;
    std::chrono::steady_clock::time_point startUntil{};
    std::uint16_t                         startMapIndex = 0;
    bool                     linkRom = false;       // the running game answers the reliable link (BlipToaster)
    bool                     linkDeaf = false;      // ... until it stops answering (it read no frame and acks nothing)
    int                      linkAckDelayMs = 0;    // how long the game takes to write a frame's ack back
    int                      lateSyncs = 0;         // the next N syncs find the game busy: it reads its FIFO, the sync
    int                      lateSyncMs = 0;        // ... and what follows it, only this long after, and acks it then
    bool                     linkDamaged = false;   // every frame reaches the game damaged, and it says so each time
    int                      chatterMs = 0;          // writes a byte on the back-channel this often (0: never)
    bool                     chatterGarbles = false; // ... left for the host's next read, as one said between reads is
    int                      refuseExpVolWrites = 0; // the next N expansion-volume writes fail in the port
    int                      expVolAttempts = 0;    // every expansion-volume write the host made
    int                      fileDelayMs = 0;       // likewise each SD file write
    int                      fileReadDelayMs = 0;   // likewise each SD file read block
    bool                     failNextWrite = false; // the next SD file write answers its first block with an error
    int                      failOnFlushInput = 0;  // the Nth flushInput from now fails, as a port that just died does
    bool                     failEveryFlush = false; // every flushInput fails from here on (the guard's reads flush too,
                                                     // so "the next one" can be a read's rather than the caller's)
    bool                     failFlushAtGame = false; // every flush after the cart booted fails (an upload's last)
    bool                     failNextRead = false;  // the next SD file read block answers an error
    bool                     failNextList = false;  // the next directory load answers a disk error
    std::uint8_t             failNextOpen = 0;      // the next file open makes its file, then answers this FatFs status
    bool                     failedOpenLands = false; // with failNextOpen: the open took, only its status was lost
    int                      filesOpen = 0;         // files opened on the card and not yet closed
    std::uint16_t            mapIndex = 69;         // what '*n' answers
    std::string              booted;                // the path '*s' started
    // "fifo:90 3C 7F", "srm-rd", "srm-wr", "file-wr", "file-rd", ..., in order
    std::vector<std::string> log;
    Bytes                    written;               // the wire: what wire() answers
    // Each DIR_GET's (start, amount), in order, beside the log so the cases that compare the log whole are untouched.
    std::vector<std::pair<std::size_t, std::size_t>> dirGets;
    std::vector<Bytes>       applied;               // messages the reliable link delivered to the game
    int                      syncs = 0;             // F4 syncs the game saw
    int                      syncAckLast = -1;      // the last header a sync's ack names (-1: the seq before its own)
    // The running game answers the menu's '*t' with a 'k' as the menu does: the fake's combination, never a real
    // cart's, which takes a job with a game's reliable link up. Like the menu it then acks nothing for the probe's
    // bytes, which the job's next read would take for its reply.
    bool                     gameAnswersProbe = false;
    std::vector<int>         frameSeqs;             // the seq of every intact frame it read
    int                      opens = 0, openNow = 0;
    int                      writes = 0;            // every write a port took a call for (one per frame, Edio.hpp)
    std::set<std::string>    dirs;                  // directories made on the card (a file's own are implied)
    Bytes                    sysInfo = Bytes(Edio::SIZE_SYS_INFO, 0);  // what CMD_SYS_INF answers
    Bytes                    vdc     = Bytes(Edio::SIZE_VDC, 0);       // what CMD_GET_VDC answers
    std::uint64_t            freeBytes = 0;         // what CMD_F_AVB answers
    Bytes                    vram    = Bytes(2048, 0), palette = Bytes(16, 0);  // what '*v' answers
    std::uint8_t             testReply = 'k';       // what '*t' answers
    int                      menuAnswerDelayMs = 0; // how long the menu takes to write that answer (0: at once); a
                                                     // write of the host's does not hurry it
    // A busy menu: the next '*t' it reads starts a stretch of `menuBusyNextMs` in which it reads nothing, and answers
    // every '*t' that came during it as it comes back to its loop, `menuBusyGapMs` apart. 0: no stretch pending.
    int                      menuBusyNextMs = 0;
    int                      menuBusyGapMs  = 20;
    int                      menuBusyStarts = 0;    // stretches begun
    bool                     readsWait = false;     // a read with nothing coming waits out its timeout, as a port does
    std::uint8_t             installStatus = 0;     // what '*n' answers first (0x44: the menu is out of memory)
    int                      resets = 0;            // '*r's the menu took
    int                      consoleResets = 0;     // RESET presses (resetToMenu): the cart's parsers start afresh

    // The console's RESET button with a game running: the menu shows again, with USB and the port still up, and the
    // config block left as the game had it, so only the menu's own answer to '*t' tells it from the game.
    void resetToMenu() {
        std::lock_guard<std::mutex> l(mu);
        menu      = true;
        resetMenu = true;
        error40   = false;  // the OS starts afresh, so a browser start in flight is cancelled too
        startingFromBrowser = false;
        resetAt   = std::chrono::steady_clock::now();
        ++consoleResets;
    }

    // The user picks a game in the cart's browser and presses Start Game: `startMs` of loading, then the game runs with
    // `mapIndex` in the config block.
    void startFromBrowser(std::uint16_t browserMapIndex, int startMs = 100) {
        std::lock_guard<std::mutex> l(mu);
        startingFromBrowser = true;
        startUntil          = std::chrono::steady_clock::now() + std::chrono::milliseconds(startMs);
        startMapIndex       = browserMapIndex;
    }

    // Every byte that reached the cart, frames and all, in order.
    Bytes wire() {
        std::lock_guard<std::mutex> l(mu);
        return written;
    }

    std::size_t count(const std::string& prefix) {
        std::lock_guard<std::mutex> l(mu);
        return static_cast<std::size_t>(
            std::count_if(log.begin(), log.end(), [&](const std::string& e) { return e.rfind(prefix, 0) == 0; }));
    }

    // The log entries that are exactly `entry` (the menu probe's "fifo:F0 2A 74 F7", say, which a write that merely
    // starts with it is not), and the entries that hold `part` anywhere.
    std::size_t countExact(const std::string& entry) {
        std::lock_guard<std::mutex> l(mu);
        return static_cast<std::size_t>(std::count(log.begin(), log.end(), entry));
    }
    std::size_t countContaining(const std::string& part) {
        std::lock_guard<std::mutex> l(mu);
        return static_cast<std::size_t>(std::count_if(
            log.begin(), log.end(), [&](const std::string& e) { return e.find(part) != std::string::npos; }));
    }
};

inline std::string hex(const std::uint8_t* d, std::size_t n) {
    static const char* digits = "0123456789ABCDEF";
    std::string s;
    for (std::size_t i = 0; i < n; ++i) {
        if (i) s += ' ';
        s += digits[d[i] >> 4];
        s += digits[d[i] & 15];
    }
    return s;
}

// One open port on the cart: Edio's frames parsed as they arrive, the replies queued for the host's reads.
struct FakeN8Port : PortTransport {
    explicit FakeN8Port(FakeN8& dev) : dev_(dev) {
        std::lock_guard<std::mutex> l(dev_.mu);
        ++dev_.opens;
        ++dev_.openNow;
        resetsSeen_ = dev_.consoleResets;
    }
    ~FakeN8Port() override {
        std::lock_guard<std::mutex> l(dev_.mu);
        --dev_.openNow;
    }
    std::size_t write(const std::uint8_t* data, std::size_t n) override {
        int delayMs = 0;
        {
            std::lock_guard<std::mutex> l(dev_.mu);
            failure_.clear();
            ++dev_.writes;
            dev_.written.insert(dev_.written.end(), data, data + n);
            in_.insert(in_.end(), data, data + n);
            delayMs = parse();
        }
        if (delayMs) std::this_thread::sleep_for(std::chrono::milliseconds(delayMs));
        std::lock_guard<std::mutex> l(dev_.mu);
        return failure_.empty() ? n : 0;
    }
    std::size_t read(std::uint8_t* b, std::size_t n, std::uint32_t timeoutMs) override {
        std::unique_lock<std::mutex> l(dev_.mu);
        failure_.clear();
        catchUpReset();
        catchUpStart();
        releaseAcks(true);  // whatever the game has had time to write since the last read
        // A read that waits (a timeout) hears what falls due inside it, as a port does; one that finds nothing coming
        // answers short at once, which the fake has always done.
        if (out_.empty() && timeoutMs > 0 && !acks_.empty()) {
            const auto limit = std::chrono::steady_clock::now() + std::chrono::milliseconds(timeoutMs);
            const auto next  = std::min_element(acks_.begin(), acks_.end(),
                                               [](const PendingAck& a, const PendingAck& b) { return a.due < b.due; });
            if (next->due <= limit) {
                const auto due = next->due;
                l.unlock();
                std::this_thread::sleep_until(due);
                l.lock();
                releaseAcks(true);
            }
        }
        if (out_.empty() && timeoutMs > 0 && dev_.readsWait && acks_.empty()) {
            l.unlock();
            std::this_thread::sleep_for(std::chrono::milliseconds(timeoutMs));
            l.lock();
        }
        // A menu that never goes quiet: one byte whenever the cart owes the host no reply, which the link reads as it
        // having said something (its quiet rule stamps the last heard on ANY byte). It is handed back in this read, so
        // a reply the cart owes is never garbled by one - unless chatterGarbles, which leaves it in the input for the
        // next read instead, as a cart that talks while the host is not reading does: the reply is then behind it, and
        // a flush of the input is the only thing that gets it out of the way.
        if (dev_.chatterMs > 0 && !dev_.chatterGarbles && out_.empty()) {
            const auto now = std::chrono::steady_clock::now();
            if (now >= chatterDue_) {
                out_.push_back(0xB0);  // a status byte the ack parser skips
                chatterDue_ = now + std::chrono::milliseconds(dev_.chatterMs);
            }
        }
        std::size_t i = 0;
        while (i < n && !out_.empty()) {
            b[i++] = out_.front();
            out_.pop_front();
        }
        if (dev_.chatterMs > 0 && dev_.chatterGarbles) {
            const auto now = std::chrono::steady_clock::now();
            if (now >= chatterDue_) {
                out_.push_front(0xB0);  // said while the host was not reading: the next read meets it first
                chatterDue_ = now + std::chrono::milliseconds(dev_.chatterMs);
            }
        }
        return i;
    }
    void flushInput() override {
        std::lock_guard<std::mutex> l(dev_.mu);
        failure_.clear();
        out_.clear();
        if (dev_.failFlushAtGame && !dev_.booted.empty())
            failure_ = "fake port: flushInput failed";
        else if (dev_.failEveryFlush)
            failure_ = "fake port: flushInput failed";
        else if (dev_.failOnFlushInput > 0 && --dev_.failOnFlushInput == 0)
            failure_ = "fake port: flushInput failed";
    }
    std::string failure() const override {
        std::lock_guard<std::mutex> l(dev_.mu);
        return failure_;
    }

private:
    // Whether a file or a folder is made under `path` on the card.
    bool holdsEntries(const std::string& path) const {
        const std::string under = path + "/";
        for (const auto& [p, bytes] : dev_.files)
            if (p.rfind(under, 0) == 0) return true;
        for (const std::string& d : dev_.dirs)
            if (d.rfind(under, 0) == 0) return true;
        return false;
    }

    // The device addresses as the command frames carry them (32 bits, unsigned), so no comparison below mixes them with
    // Edio's signed constants.
    static constexpr std::uint32_t kSrm    = static_cast<std::uint32_t>(Edio::ADDR_SRM);
    static constexpr std::uint32_t kSrmEnd = kSrm + static_cast<std::uint32_t>(Edio::SIZE_SRM_GAME);
    static constexpr std::uint32_t kCfg    = static_cast<std::uint32_t>(Edio::ADDR_CFG);
    static constexpr std::uint32_t kCfgEnd = kCfg + static_cast<std::uint32_t>(Edio::SIZE_CFG);
    static constexpr std::uint32_t kExpVol = static_cast<std::uint32_t>(Edio::ADDR_EXP_VOL);
    static constexpr std::uint32_t kFifo   = static_cast<std::uint32_t>(Edio::ADDR_FIFO);

    static std::uint32_t le32(const Bytes& b, std::size_t at) {
        return b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (static_cast<std::uint32_t>(b[at + 3]) << 24);
    }
    void reply(std::initializer_list<std::uint8_t> bytes) { out_.insert(out_.end(), bytes); }

    // An ack the game still owes the link: it writes one when its FIFO runs empty after a frame, so the ack can be
    // in its own queue when the host's next command arrives, and the MCU puts it ahead of that command's reply.
    struct PendingAck {
        std::chrono::steady_clock::time_point due;
        std::deque<std::uint8_t>              bytes;
        bool                                  whenDue = false;  // a menu's answer: only once due, whatever is written
    };
    void replyAck(std::initializer_list<std::uint8_t> bytes) {
        if (std::chrono::steady_clock::now() < linkBusyUntil_)  // a late sync's game, which no write of the host's hurries
            acks_.push_back({linkBusyUntil_, std::deque<std::uint8_t>(bytes), true});
        else
            replyAfter(dev_.linkAckDelayMs, bytes);
    }
    // A reply the cart writes `delayMs` from now (0: at once), queued with what the game owes, as an ack is. `whenDue`
    // keeps a write of the host's from handing it over early (releaseAcks), as the menu's answer to '*t' is.
    void replyAfter(int delayMs, std::initializer_list<std::uint8_t> bytes, bool whenDue = false) {
        if (delayMs <= 0) {
            reply(bytes);
            return;
        }
        acks_.push_back({std::chrono::steady_clock::now() + std::chrono::milliseconds(delayMs),
                         std::deque<std::uint8_t>(bytes), whenDue});
    }
    // Hand the host the acks the game has written: only those now due, or everything it still owes - what a command
    // arriving first sees, since the cart answers it behind what its queue holds. Any write releases the game's acks, a
    // FIFO write included, which a real cart does not do (its ack waits for the game, not for the host): harmless where
    // an owed ack is all a case is after, but a case that measures a round trip across a write would measure a short
    // one. A menu's answer (`whenDue`) is the exception: how long the menu takes is what menuAnswerDelayMs sets.
    void releaseAcks(bool dueOnly) {
        const auto now = std::chrono::steady_clock::now();
        for (auto it = acks_.begin(); it != acks_.end();) {
            if (now >= it->due || (!dueOnly && !it->whenDue)) {
                out_.insert(out_.end(), it->bytes.begin(), it->bytes.end());
                it = acks_.erase(it);
            } else {
                ++it;
            }
        }
    }

    // A RESET since this port last looked: the menu and the next game read from a clean slate, and the game that is
    // gone writes nothing more, so what it still owed the link (its acks) is dropped. Caught up at the top of every
    // write and read, ahead of anything the port says, so no ack of the old game is handed over after the reset.
    void catchUpReset() {
        if (resetsSeen_ == dev_.consoleResets) return;
        resetsSeen_ = dev_.consoleResets;
        menu_.clear();
        msg_.clear();
        link_    = Idle;
        linkOn_  = false;
        ackOwed_ = false;
        acks_.clear();
    }

    // A browser start whose load time has passed: the game runs (its link parser fresh), or, with an error on the way,
    // the OS stays on ERROR:40 at the menu.
    void catchUpStart() {
        if (!dev_.startingFromBrowser || std::chrono::steady_clock::now() < dev_.startUntil) return;
        dev_.startingFromBrowser = false;
        if (dev_.error40) return;
        dev_.menu      = false;
        dev_.resetMenu = false;
        dev_.cfg[0]    = static_cast<std::uint8_t>(dev_.startMapIndex);
        dev_.cfg[2]    = static_cast<std::uint8_t>((dev_.startMapIndex >> 8) << 4);
        menu_.clear();
        msg_.clear();
        link_    = Idle;
        linkOn_  = false;
        ackOwed_ = false;
        acks_.clear();
    }

    // Consume every complete command in in_; the delay a battery read asks for, applied outside the lock.
    int parse() {
        catchUpStart();
        catchUpReset();
        releaseAcks(false);  // ahead of any reply below: what the game owes a frame is written first
        int delay = 0;
        for (;;) {
            if (fileLeft_ > 0) {  // the data of a file write, a 1 KB block after each ack
                const std::size_t take = std::min<std::size_t>({in_.size(), fileLeft_, blockLeft_});
                if (take == 0) return delay;
                file_.insert(file_.end(), in_.begin(), in_.begin() + static_cast<std::ptrdiff_t>(take));
                in_.erase(in_.begin(), in_.begin() + static_cast<std::ptrdiff_t>(take));
                fileLeft_ -= take;
                blockLeft_ -= take;
                if (blockLeft_ == 0 && fileLeft_ > 0) {
                    blockLeft_ = Edio::ACK_BLOCK_SIZE;
                    reply({0});
                }
                if (fileLeft_ == 0) {
                    Bytes& f = dev_.files[filePath_];
                    f.insert(f.end(), file_.begin(), file_.end());
                }
                continue;
            }
            if (in_.size() < 4) return delay;
            const std::uint8_t cmd = in_[2];
            std::size_t need = 4;
            if (cmd == Edio::CMD_MEM_RD) need = 13;
            if (cmd == Edio::CMD_MEM_WR) need = in_.size() >= 13 ? 13 + le32(in_, 8) : 13;
            if (cmd == Edio::CMD_F_FOPN) need = in_.size() >= 7 ? 7 + (in_[5] | (in_[6] << 8)) : 7;
            if (cmd == Edio::CMD_F_FWR) need = 8;
            if (cmd == Edio::CMD_F_DEL) need = in_.size() >= 6 ? 6 + (in_[4] | (in_[5] << 8)) : 6;
            if (cmd == Edio::CMD_F_DIR_MK) need = in_.size() >= 6 ? 6 + (in_[4] | (in_[5] << 8)) : 6;
            if (cmd == Edio::CMD_F_DIR_LD) need = in_.size() >= 7 ? 7 + (in_[5] | (in_[6] << 8)) : 7;
            if (cmd == Edio::CMD_F_DIR_GET) need = 10;
            if (cmd == Edio::CMD_F_FRD) need = 8;
            if (in_.size() < need) return delay;
            const Bytes c(in_.begin(), in_.begin() + static_cast<std::ptrdiff_t>(need));
            in_.erase(in_.begin(), in_.begin() + static_cast<std::ptrdiff_t>(need));
            // A menu stopped on its ERROR:40 serves nothing: the SD card's file API is the menu's, so its commands go
            // unanswered, as they would to a cart whose OS has halted.
            if (dev_.menu && dev_.error40 && cmd >= Edio::CMD_F_DIR_LD && cmd <= Edio::CMD_F_AVB) continue;
            if (cmd == Edio::CMD_STATUS) {
                reply({status_, 0xA5});
                status_ = 0;
            } else if (cmd == Edio::CMD_SYS_INF) {
                out_.insert(out_.end(), dev_.sysInfo.begin(), dev_.sysInfo.end());
            } else if (cmd == Edio::CMD_GET_VDC) {
                out_.insert(out_.end(), dev_.vdc.begin(), dev_.vdc.end());
            } else if (cmd == Edio::CMD_F_AVB) {  // two u32, high then low
                for (int shift : {32, 40, 48, 56, 0, 8, 16, 24})
                    out_.push_back(static_cast<std::uint8_t>(dev_.freeBytes >> shift));
            } else if (cmd == Edio::CMD_F_DIR_MK) {
                const std::string path(c.begin() + 6, c.end());
                if (!dev_.dirs.insert(path).second) status_ = 0x08;  // FR_EXIST
                dev_.log.push_back("mkdir:" + path);
            } else if (cmd == Edio::CMD_F_DIR_LD) {
                const std::string name = std::string(c.begin() + 7, c.end());
                const std::string dir  = name + "/";
                dirList_.clear();
                // The directories made directly under it (a file's own folders are not listed: what a case reads is
                // the files), then its files.
                for (const std::string& d : dev_.dirs)
                    if (d.rfind(dir, 0) == 0 && d.find('/', dir.size()) == std::string::npos)
                        dirList_.push_back({d.substr(dir.size()), 0, true});
                for (const auto& [path, bytes] : dev_.files)
                    if (path.rfind(dir, 0) == 0 && path.find('/', dir.size()) == std::string::npos)
                        dirList_.push_back({path.substr(dir.size()), bytes.size(), false});
                if (dirList_.empty() && !dev_.dirs.count(name)) status_ = 0x05;  // FR_NO_PATH
                if (dev_.failNextList) {
                    dev_.failNextList = false;
                    dirList_.clear();
                    status_ = 0x01;  // FR_DISK_ERR
                }
            } else if (cmd == Edio::CMD_F_DIR_SIZE) {
                const auto n = static_cast<std::uint16_t>(dirList_.size());
                reply({static_cast<std::uint8_t>(n), static_cast<std::uint8_t>(n >> 8)});
            } else if (cmd == Edio::CMD_F_DIR_GET) {
                // The records asked for, `amount` of them from `start`: a listing comes a page at a time
                // (Edio::listDir), and a page answered with more than it asked for misframes the command after it.
                const std::size_t start  = c[4] | (c[5] << 8);
                const std::size_t amount = c[6] | (c[7] << 8);
                dev_.dirGets.emplace_back(start, amount);
                const std::size_t end    = std::min(dirList_.size(), start + amount);
                for (std::size_t i = std::min(start, end); i < end; ++i) {
                    const auto& [name, size, isDir] = dirList_[i];
                    const auto s = static_cast<std::uint32_t>(size);
                    reply({0, static_cast<std::uint8_t>(s), static_cast<std::uint8_t>(s >> 8),
                           static_cast<std::uint8_t>(s >> 16), static_cast<std::uint8_t>(s >> 24), 0, 0, 0, 0,
                           static_cast<std::uint8_t>(isDir ? 0x10 : 0x20),  // FatFs AM_DIR, AM_ARC
                           static_cast<std::uint8_t>(name.size()), static_cast<std::uint8_t>(name.size() >> 8)});
                    out_.insert(out_.end(), name.begin(), name.end());
                }
            } else if (cmd == Edio::CMD_F_FRD && dev_.failNextRead) {
                dev_.failNextRead = false;
                reply({0x01});  // FR_DISK_ERR: no data follows
                dev_.log.push_back("file-rd-fail");
            } else if (cmd == Edio::CMD_F_FRD) {
                const std::uint32_t block = le32(c, 4);
                const Bytes& file = dev_.files[filePath_];
                reply({0});
                for (std::uint32_t i = 0; i < block; ++i)
                    out_.push_back(readPos_ + i < file.size() ? file[readPos_ + i] : std::uint8_t{0});
                readPos_ += block;
                dev_.log.push_back("file-rd");
                delay = dev_.fileReadDelayMs;
            } else if (cmd == Edio::CMD_MEM_RD) {
                const std::uint32_t addr = le32(c, 4), size = le32(c, 8);
                for (std::uint32_t i = 0; i < size; ++i) out_.push_back(peek(addr + i));
                if (addr >= kSrm && addr < kSrmEnd) dev_.log.push_back("srm-rd");
            } else if (cmd == Edio::CMD_MEM_WR) {
                const std::uint32_t addr = le32(c, 4), size = le32(c, 8);
                const std::uint8_t* data = c.data() + 13;
                if (addr == kExpVol) {
                    ++dev_.expVolAttempts;
                    if (dev_.refuseExpVolWrites > 0) {
                        --dev_.refuseExpVolWrites;
                        dev_.written.erase(dev_.written.end() - static_cast<std::ptrdiff_t>(c.size()), dev_.written.end());
                        failure_ = "fake port: the config write was refused";
                        continue;
                    }
                }
                if (addr == kFifo) {
                    dev_.log.push_back("fifo:" + hex(data, size));
                    for (std::uint32_t i = 0; i < size; ++i) fifoByte(data[i]);
                    if (ackOwed_ && dev_.gameAnswersProbe) ackOwed_ = false;
                    if (ackOwed_) {  // what the game says about unframed bytes, once its FIFO has run empty
                        ackOwed_ = false;
                        replyAck({0xF5, next_, next_});
                    }
                } else {
                    for (std::uint32_t i = 0; i < size; ++i) poke(addr + i, data[i]);
                    if (addr >= kSrm && addr < kSrmEnd) dev_.log.push_back("srm-wr");
                }
            } else if (cmd == Edio::CMD_F_DEL) {
                const std::string path(c.begin() + 6, c.end());
                if (!heldPath_.empty() && path == heldPath_) {  // FatFs refuses a file that is still open
                    status_ = 0x10;                             // FR_LOCKED
                    dev_.log.push_back("file-del-locked:" + path);
                } else if (holdsEntries(path)) {  // FatFs's f_unlink refuses a folder that still holds an entry
                    status_ = 0x07;               // FR_DENIED
                    dev_.log.push_back("dir-del-denied:" + path);
                } else {
                    if (dev_.files.erase(path) + dev_.dirs.erase(path) == 0) status_ = 0x04;  // FR_NO_FILE
                    dev_.log.push_back("file-del:" + path);
                }
            } else if (cmd == Edio::CMD_F_FOPN) {
                filePath_ = std::string(c.begin() + 7, c.end());
                readPos_ = 0;
                if (c[4] & Edio::FA_WRITE) dev_.files[filePath_].clear();
                else if (!dev_.files.count(filePath_)) status_ = 0x04;  // FR_NO_FILE
                bool landed = status_ == 0;
                if (dev_.failNextOpen != 0 && status_ == 0) {
                    status_           = dev_.failNextOpen;
                    dev_.failNextOpen = 0;
                    landed            = dev_.failedOpenLands;
                }
                if (landed) {
                    ++dev_.filesOpen;
                    heldPath_ = filePath_;
                }
            } else if (cmd == Edio::CMD_F_FCLOSE) {
                heldPath_.clear();
                if (dev_.filesOpen > 0) --dev_.filesOpen;
            } else if (cmd == Edio::CMD_F_FWR) {
                dev_.log.push_back("file-wr");
                delay = dev_.fileDelayMs;
                fileLeft_ = le32(c, 4);
                blockLeft_ = Edio::ACK_BLOCK_SIZE;
                file_.clear();
                if (dev_.failNextWrite && fileLeft_ > 0) {  // the block is refused: no data follows
                    dev_.failNextWrite = false;
                    fileLeft_ = 0;
                    reply({0x01});
                } else if (fileLeft_ > 0) {
                    reply({0});
                }
            }
        }
    }
    std::uint8_t peek(std::uint32_t addr) {
        if (addr >= kSrm && addr < kSrmEnd) return dev_.sram[addr - kSrm];
        if (dev_.startingFromBrowser && addr >= kCfg && addr < kCfgEnd) return 0;  // cleared while the OS loads
        // A menu reached by power-on runs on the OS's own mapper, 255; one a reset reached reads as the game left it.
        if (dev_.menu && !dev_.resetMenu && addr == kCfg) return 0xFF;
        if (dev_.menu && !dev_.resetMenu && addr == kCfg + 2) return 0;
        if (addr >= kCfg && addr < kCfgEnd) return dev_.cfg[addr - kCfg];
        return 0;
    }
    void poke(std::uint32_t addr, std::uint8_t v) {
        if (addr >= kSrm && addr < kSrmEnd) dev_.sram[addr - kSrm] = v;
        if (addr >= kCfg && addr < kCfgEnd) dev_.cfg[addr - kCfg] = v;
    }

    // What the cart's side of the FIFO makes of a byte: the menu's commands, or the game's reliable link.
    void fifoByte(std::uint8_t b) {
        if (dev_.menu && dev_.startingFromBrowser) {  // taken for an MCU status reply mid-start
            dev_.error40 = true;
            return;
        }
        if (dev_.menu) {
            const auto since = std::chrono::steady_clock::now() - dev_.resetAt;
            const auto sinceMs = std::chrono::duration_cast<std::chrono::milliseconds>(since).count();
            if (dev_.bootWindowModel && dev_.resetMenu && b < 0xF8 && sinceMs >= dev_.bootWindowFromMs &&
                sinceMs < dev_.bootWindowToMs)
                dev_.error40 = true;  // a note byte while the OS boots
            if (dev_.error40) {
                // The OS has stopped on its error; its loop still answers '*t' with a 'k' (measured), and nothing else
                menu_.push_back(b);
                if (menu_[0] != '*' || (menu_.size() > 1 && menu_[1] != 't')) menu_.clear();
                else if (menu_.size() == 2) {
                    replyAfter(dev_.menuAnswerDelayMs, {dev_.testReply}, true);
                    menu_.clear();
                }
                return;
            }
            menu_.push_back(b);
            if (menu_[0] != '*') { menu_.clear(); return; }      // not a command: the menu skips it
            if (menu_.size() < 2) return;
            if (menu_[1] == 't') {
                const auto now = std::chrono::steady_clock::now();
                if (dev_.menuBusyNextMs > 0 && now >= busyUntil_) {
                    busyUntil_ = now + std::chrono::milliseconds(dev_.menuBusyNextMs);
                    busyAnswers_ = 0;
                    dev_.menuBusyNextMs = 0;
                    ++dev_.menuBusyStarts;
                }
                if (dev_.bootMs > 0 && dev_.resetMenu && sinceMs < dev_.bootMs) {  // the OS is not up yet
                    menu_.clear();
                    return;
                }
                int delayMs = dev_.menuAnswerDelayMs;
                if (now < busyUntil_) {
                    const auto left = std::chrono::duration_cast<std::chrono::milliseconds>(busyUntil_ - now);
                    delayMs         = static_cast<int>(left.count()) + dev_.menuBusyGapMs * busyAnswers_++;
                }
                replyAfter(delayMs, {dev_.testReply}, true);
                menu_.clear();
                return;
            }
            if (menu_[1] == 'v') {  // the screen: 2048 VRAM bytes, then 16 palette bytes
                out_.insert(out_.end(), dev_.vram.begin(), dev_.vram.end());
                out_.insert(out_.end(), dev_.palette.begin(), dev_.palette.end());
                menu_.clear();
                return;
            }
            if (menu_[1] == 'r') { ++dev_.resets; menu_.clear(); return; }  // no ack: the console reboots
            if (menu_[1] == 's') {  // the game boots, and the FPGA's config block names its mapper
                dev_.menu = false;
                dev_.resetMenu = false;
                dev_.booted = menuPath_;
                dev_.cfg[0] = static_cast<std::uint8_t>(dev_.mapIndex);
                dev_.cfg[2] = static_cast<std::uint8_t>((dev_.mapIndex >> 8) << 4);
                menu_.clear();
                return;
            }
            if (menu_[1] == 'n') {                                // '*n', then a length-prefixed path
                if (menu_.size() < 4) return;
                const std::size_t len = menu_[2] | (menu_[3] << 8);
                if (menu_.size() < 4 + len) return;
                menuPath_ = std::string(menu_.begin() + 4, menu_.end());
                if (dev_.installStatus != 0) reply({dev_.installStatus});  // refused: no map index follows
                else reply({0x00, static_cast<std::uint8_t>(dev_.mapIndex),
                            static_cast<std::uint8_t>(dev_.mapIndex >> 8)});
                menu_.clear();
                return;
            }
            dev_.error40 = true;  // a '*' and then no command: "ERROR:40 unexpected io status"
            menu_.clear();
            return;
        }
        if (dev_.gameAnswersProbe) {  // a '*t' anywhere in what the game reads, the probe's SysEx included
            if (gameStar_ && b == 't') reply({dev_.testReply});
            gameStar_ = b == '*';
        }
        if (!dev_.linkRom || dev_.linkDeaf) return;
        // BlipToaster's end of the link, for intact traffic: a sync sets the next seq, a frame carrying it is applied,
        // and each is acknowledged with F5 <next expected> <last header read>. Once a sync has turned the link on, a
        // byte outside a frame is dropped and said so: the ROM marks its ack due with <last> at <next> (bliptoaster
        // src/midi/parse_asm.s, _midiRead), so a write of unframed bytes is answered F5 <next> <next>.
        switch (link_) {
            case Idle:
                if (b == 0xF4) link_ = WantSync;
                else if (b == 0xF5) link_ = WantSeq;
                else if (linkOn_ && b < 0xF8) ackOwed_ = true;  // real-time bytes are skipped, never acknowledged
                return;
            case WantSync:
                next_ = b;
                linkOn_ = true;
                ++dev_.syncs;
                if (dev_.lateSyncs > 0) {
                    --dev_.lateSyncs;
                    linkBusyUntil_ = std::chrono::steady_clock::now() + std::chrono::milliseconds(dev_.lateSyncMs);
                }
                replyAck({0xF5, next_,
                          static_cast<std::uint8_t>(dev_.syncAckLast >= 0 ? dev_.syncAckLast : (next_ - 1) & 0x7F)});
                link_ = Idle;
                return;
            case WantSeq:
                linkOn_ = true;  // a frame header turns the link on, as a sync does
                seq_ = b;
                msg_.clear();
                link_ = InMsg;
                return;
            case InMsg: {
                msg_.push_back(b);
                // A frame carries one whole message: a SysEx runs to its F7, and a channel message is 3 bytes (2 for
                // programme and channel pressure, as the ROM reads it).
                const std::size_t len = (msg_[0] & 0xE0) == 0xC0 ? 2 : 3;
                if ((msg_[0] == 0xF0 && b == 0xF7) || (msg_[0] != 0xF0 && msg_.size() == len)) link_ = WantSum;
                return;
            }
            case WantSum: {
                unsigned sum = seq_;
                for (auto m : msg_) sum += m;
                link_ = Idle;
                if (dev_.linkDamaged) {  // a damaged frame is reported as the one the game expected, which it was not
                    replyAck({0xF5, next_, next_});
                    return;
                }
                if (static_cast<unsigned>(b) != (sum & 0x7F)) return;
                dev_.frameSeqs.push_back(seq_);
                if (seq_ == next_) {
                    dev_.applied.push_back(msg_);
                    next_ = static_cast<std::uint8_t>((next_ + 1) & 0x7F);
                }
                replyAck({0xF5, next_, seq_});
                return;
            }
        }
    }

    FakeN8&                  dev_;
    Bytes                    in_;
    std::deque<std::uint8_t> out_;
    std::string              filePath_;
    std::string              heldPath_;  // the file an open left held, until its close
    std::size_t              readPos_ = 0;
    std::uint8_t             status_ = 0;  // what the next CMD_STATUS answers (a FatFs error, or 0)
    struct Listed {
        std::string name;
        std::size_t size  = 0;
        bool        isDir = false;
    };
    std::vector<Listed>      dirList_;
    std::string              failure_;  // what the port's last call failed with (PortTransport::failure)
    Bytes                    file_;
    std::size_t              fileLeft_ = 0, blockLeft_ = 0;
    Bytes                    menu_;
    bool                     gameStar_ = false;  // the game's last byte was a '*' (gameAnswersProbe)
    std::deque<PendingAck>   acks_;  // what the game owes the link, in the order it will write it
    std::chrono::steady_clock::time_point chatterDue_{};  // the next unsolicited back-channel byte
    std::string              menuPath_;
    std::chrono::steady_clock::time_point busyUntil_{};  // the end of the menu's busy stretch (menuBusyNextMs)
    int                      busyAnswers_ = 0;   // the '*t's that stretch has answered
    int                      resetsSeen_ = 0;    // the dev's consoleResets this port's parsers have caught up with
    bool                     linkOn_ = false;    // a sync has turned the game's link on
    std::chrono::steady_clock::time_point linkBusyUntil_{};  // a late sync's game reads its FIFO again (lateSyncs)
    bool                     ackOwed_ = false;   // an unframed byte arrived with the link on: an ack is due
    enum { Idle, WantSync, WantSeq, InMsg, WantSum } link_ = Idle;
    std::uint8_t             next_ = 0, seq_ = 0;
    Bytes                    msg_;
};

inline N8Link::PortFactory factoryFor(FakeN8& dev) {
    return [&dev](const std::string&) -> std::unique_ptr<PortTransport> { return std::make_unique<FakeN8Port>(dev); };
}

}  // namespace retroplug::test
