// Guards the cart's storage, the SD card as rp.system.storage/1 (N8Host::submitCartJob over FakeN8): the card listed
// at once while a cart is linked, each op at the menu (list, write, read back, a folder made, both deleted), the
// refusal of every other op while a game runs, a path outside the root, a failed transfer's closed file, and the
// 4 MiB bound on a transfer.
//
// The jobs and the pause they run in are N8CartJobs.test.cpp's; the rig is CartRig.hpp's.
#include <catch2/catch_test_macros.hpp>

#include <cstdint>
#include <mutex>
#include <string>
#include <vector>

#include "CartRig.hpp"
#include "FakeJobs.hpp"
#include "N8TestUtil.hpp"
#include "n8/Edio.hpp"

using rp::n8::Edio;
using rp::n8::test::Job;
using rp::n8::test::JobRequest;
using Bytes = std::vector<std::uint8_t>;
using rp::n8::test::Rig;
using rp::n8::test::battery;
using rp::n8::test::request;
using rp::n8::test::waitUntil;

namespace {

JobRequest storage(const char* op, std::string name = "") {
    JobRequest r = request(RP_SYSTEM_STORAGE_INTERFACE, op);
    r.name = std::move(name);
    return r;
}

}  // namespace

TEST_CASE("the cart's storage answers info at once while a cart is linked, and not otherwise",
          "[n8][cart-jobs][storage]") {
    Rig rig;
    Job none;
    std::string why;
    CHECK_FALSE(rig.submit(storage("info"), none, &why));  // no cart linked: no storage to list
    CHECK(why == "not connected");
    rig.connect();
    Job job;
    REQUIRE(rig.submit(storage("info"), job));
    REQUIRE(job.finished());  // at once: it reads nothing of the card
    CHECK(std::string(job.result.begin(), job.result.end()) ==
          R"({"label":"N8 SD Card","free":null,"hostPath":null})");
}

TEST_CASE("at the menu the card is listed, written, read back, a folder made, and both deleted",
          "[n8][cart-jobs][storage]") {
    Rig rig;
    rig.connect();
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        rig.dev.files["nesvj/a.raw"] = Bytes{1, 2, 3};
        rig.dev.dirs.insert("nesvj");
    }
    const auto run = [&](JobRequest r) {
        Job job;
        REQUIRE(rig.submit(r, job));
        REQUIRE(waitUntil([&] { return job.finished(); }));
        INFO(job.error);
        REQUIRE(job.state.load() == Job::Done);
        return std::string(job.result.begin(), job.result.end());
    };
    CHECK(run(storage("list", "nesvj")) == R"([{"name":"a.raw","size":3,"isDir":false}])");
    auto write = storage("write", "nesvj/b.raw");
    write.bytes = Bytes{9, 8, 7, 6};
    {
        // A transfer reports its progress to its size, as the battery restore's does.
        Job job;
        REQUIRE(rig.submit(write, job));
        REQUIRE(waitUntil([&] { return job.finished(); }));
        REQUIRE(job.state.load() == Job::Done);
        CHECK(job.total.load() == 4);
        CHECK(job.progress.load() == 4);
    }
    {
        Job job;
        REQUIRE(rig.submit(storage("read", "nesvj/b.raw"), job));
        REQUIRE(waitUntil([&] { return job.finished(); }));
        REQUIRE(job.state.load() == Job::Done);
        CHECK(std::string(job.result.begin(), job.result.end()) == std::string("\x09\x08\x07\x06", 4));
        CHECK(job.total.load() == 4);
        CHECK(job.progress.load() == 4);
    }
    run(storage("mkdir", "clips"));
    // A nested folder makes each missing prefix, as the emulated card's does: the card's own mkdir needs its parent.
    run(storage("mkdir", "x/y"));
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        CHECK(rig.dev.dirs.count("x") == 1);
        CHECK(rig.dev.dirs.count("x/y") == 1);
    }
    run(storage("delete", "x/y"));
    run(storage("delete", "x"));
    {
        // A folder with files in it is not deleted, and the refusal says why.
        Job job;
        REQUIRE(rig.submit(storage("delete", "nesvj"), job));
        REQUIRE(waitUntil([&] { return job.finished(); }));
        CHECK(job.state.load() == Job::Failed);
        CHECK(job.error == "the folder nesvj is not empty");
    }
    run(storage("delete", "nesvj/b.raw"));
    run(storage("delete", "clips"));
    std::lock_guard<std::mutex> l(rig.dev.mu);
    CHECK(rig.dev.files.count("nesvj/b.raw") == 0);
    CHECK(rig.dev.dirs.count("clips") == 0);
}

TEST_CASE("a failed read or write leaves no file open on the card, and a write that failed says the file is incomplete",
          "[n8][cart-jobs][storage]") {
    Rig rig;
    rig.connect();
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        rig.dev.files["d/f.raw"] = Bytes(2000, 5);
        rig.dev.dirs.insert("d");
        rig.dev.failNextRead = true;
    }
    Job read;
    REQUIRE(rig.submit(storage("read", "d/f.raw"), read));
    REQUIRE(waitUntil([&] { return read.finished(); }));
    CHECK(read.state.load() == Job::Failed);
    CHECK(read.error == "Edio: file read error 0x01");  // it reached the open file, and the text survives the close
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        CHECK_FALSE(rig.dev.failNextRead);
        CHECK(rig.dev.filesOpen == 0);
        rig.dev.failNextWrite = true;
    }
    auto w = storage("write", "g.raw");
    w.bytes = Bytes(2000, 6);
    Job write;
    REQUIRE(rig.submit(w, write));
    REQUIRE(waitUntil([&] { return write.finished(); }));
    CHECK(write.state.load() == Job::Failed);
    CHECK(write.error.find("g.raw was replaced and is incomplete: write it again (") == 0);
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        CHECK(rig.dev.filesOpen == 0);
    }
    // Nothing holds the file: a delete of it goes through.
    Job del;
    REQUIRE(rig.submit(storage("delete", "g.raw"), del));
    REQUIRE(waitUntil([&] { return del.finished(); }));
    CHECK(del.state.load() == Job::Done);
}

TEST_CASE("the card stays listed while a transfer holds the link", "[n8][cart-jobs][storage]") {
    Rig rig;
    rig.connect();
    rig.dev.fileDelayMs = 40;  // each block of the write takes a while
    auto w = storage("write", "slow.raw");
    w.bytes = Bytes(4096, 3);
    Job slow;
    REQUIRE(rig.submit(w, slow));
    // The link reads disconnected for the whole paused job, and the card is still the cart's.
    REQUIRE(waitUntil([&] { return !rig.host.link().isConnected() || slow.finished(); }));
    REQUIRE_FALSE(slow.finished());
    Job info;
    REQUIRE(rig.submit(storage("info"), info));
    CHECK(info.finished());
    CHECK(std::string(info.result.begin(), info.result.end()) ==
          R"({"label":"N8 SD Card","free":null,"hostPath":null})");
    REQUIRE(waitUntil([&] { return slow.finished(); }));
    CHECK(slow.state.load() == Job::Done);
}

TEST_CASE("the card's transfers stop at 4 MiB: a write is refused at submission, a read before its open",
          "[n8][cart-jobs][storage]") {
    Rig rig;
    rig.connect();
    const std::string cap = "the N8's card moves at most 4194304 bytes a transfer (about an hour at the menu's "
                            "measured rate of about 1 KB/s)";
    auto big = storage("write", "big.raw");
    big.bytes.resize((4u << 20) + 1);
    Job none;
    std::string why;
    CHECK_FALSE(rig.submit(big, none, &why));
    CHECK(why == cap);
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        rig.dev.files["d/huge.raw"] = Bytes((4u << 20) + 1, 1);
        rig.dev.dirs.insert("d");
    }
    Job job;
    REQUIRE(rig.submit(storage("read", "d/huge.raw"), job));
    REQUIRE(waitUntil([&] { return job.finished(); }));
    CHECK(job.state.load() == Job::Failed);
    CHECK(job.error.find(cap) != std::string::npos);
    std::lock_guard<std::mutex> l(rig.dev.mu);
    CHECK(rig.dev.filesOpen == 0);  // refused by the listing's size: nothing was opened
}

TEST_CASE("a running game lists the card, and refuses every other storage op; a bad path is refused",
          "[n8][cart-jobs][storage]") {
    Rig rig;
    rig.connect();
    Job job;
    std::string why;
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        rig.dev.files["d/a.raw"] = Bytes{1, 2, 3};
        rig.dev.dirs.insert("d");
        rig.dev.menu = false;  // a game is running
    }
    // A listing answers with a game running, measured on the real card: it asks nothing of the game's FIFO.
    Job listed;
    REQUIRE(rig.submit(storage("list", "d"), listed));
    REQUIRE(waitUntil([&] { return listed.finished(); }));
    CHECK(listed.state.load() == Job::Done);
    CHECK(std::string(listed.result.begin(), listed.result.end()) == R"([{"name":"a.raw","size":3,"isDir":false}])");
    const std::string atGame =
        "the card can only be reached at the N8 menu: reset or power-cycle the console to it first";
    for (const char* op : {"read", "mkdir", "delete"}) {
        CHECK_FALSE(rig.submit(storage(op, "d/a.raw"), job, &why));
        CHECK(why == atGame);
    }
    auto w = storage("write", "d/b.raw");
    w.bytes = Bytes{1};
    CHECK_FALSE(rig.submit(w, job, &why));
    CHECK(why == atGame);
    CHECK_FALSE(rig.submit(storage("read", "../x"), job, &why));
    CHECK(why == std::string(RP_STORAGE_PATH_REFUSAL) + "../x");
    CHECK_FALSE(rig.submit(storage("erase", "x"), job, &why));
    CHECK(why == "rp.system.storage/1 has no operation 'erase'");
}
