// HostFolderStorage: rp.system.storage/1 over a host folder, what the engine answers for an emulated card
// (docs/n8-sd-card-dma-design.md section 4.2). Each case works in a scratch folder of its own under the system's temp
// directory, removed after.
//
// Run via `pnpm test:plugin engine-graph`, or `build/bin/retroplug-engine-graph-test "[storage]"`.
#include <filesystem>
#include <fstream>
#include <random>
#include <string>
#include <vector>
#include <catch2/catch_test_macros.hpp>
#include "graph/rp_jobs.h"
#include "host/engine/HostFolderStorage.hpp"

namespace fs = std::filesystem;
using rp::host::hostFolderStorage;
using rp::host::StorageAnswer;

namespace {
struct Scratch {
    fs::path root;
    explicit Scratch(const char* tag)
        : root(fs::temp_directory_path() /
               (std::string("rp-hfs-") + tag + "-" + std::to_string(std::random_device{}()))) {
        fs::remove_all(root);
        fs::create_directories(root);
    }
    ~Scratch() { std::error_code ec; fs::remove_all(root, ec); }
    void put(const std::string& rel, const std::string& text) const {
        fs::create_directories((root / rel).parent_path());
        std::ofstream(root / rel, std::ios::binary) << text;
    }
};
std::string text(const StorageAnswer& a) { return std::string(a.bytes.begin(), a.bytes.end()); }
std::vector<std::uint8_t> bytes(const std::string& s) { return {s.begin(), s.end()}; }
StorageAnswer run(const Scratch& s, const char* op, const std::string& name, const std::string& data = "") {
    const auto b = bytes(data);
    return hostFolderStorage(s.root.string(), "SD Card", op, name, b);
}
}  // namespace

TEST_CASE("the path rule takes the root and plain relative paths, and nothing else", "[engine-graph][storage]") {
    for (const char* ok : {"", "a", "a/b.raw", "nesvj/clip.raw", "a..b", ".hidden", "console.raw", "com10", "com0",
                           "lpt", "nu", "a b", "x/auxiliary", "con-1", "a.b", "a/b/c.d"}) {
        INFO(ok);
        CHECK(rp_storage_path_ok(ok));
    }
    for (const char* bad : {"/", "/a", "a/", "a//b", ".", "..", "a/../b", "a/./b", "../a", "a\\b",
                            // a colon (a drive, an NTFS stream), a control character
                            "a:b", "C:x", "a/b:s", "a\x01" "b", "a\tb", "a\x1f",
                            // a segment ending in a dot or a space, which Windows strips
                            "...", "a.", "a/b.", "a /b", "a/b ",
                            // a device name alone or before a dot, in any case
                            "CON", "nul", "a/Prn.txt", "aux.x.y", "COM1", "com9.raw", "LPT5", "lpt1 .txt"}) {
        INFO(bad);
        CHECK_FALSE(rp_storage_path_ok(bad));
    }
    CHECK_FALSE(rp_storage_path_ok(std::string(1025, 'a').c_str()));
}

TEST_CASE("info names the storage, its folder and its free space", "[engine-graph][storage]") {
    Scratch s("info");
    const auto a = run(s, "info", "");
    REQUIRE(a.ok);
    const std::string json = text(a);
    CHECK(json.find("\"label\":\"SD Card\"") != std::string::npos);
    CHECK(json.find("\"hostPath\":\"") != std::string::npos);
    CHECK(json.find("\"free\":") != std::string::npos);
    CHECK(json.find("\"free\":null") == std::string::npos);
}

TEST_CASE("list answers the folder's entries, and an absent root lists empty", "[engine-graph][storage]") {
    Scratch s("list");
    s.put("nesvj/clip.raw", "12345");
    s.put("top.txt", "ab");
    const auto root = run(s, "list", "");
    REQUIRE(root.ok);
    const std::string json = text(root);
    CHECK(json.find(R"({"name":"nesvj","size":0,"isDir":true})") != std::string::npos);
    CHECK(json.find(R"({"name":"top.txt","size":2,"isDir":false})") != std::string::npos);
    const auto sub = run(s, "list", "nesvj");
    REQUIRE(sub.ok);
    CHECK(text(sub) == R"([{"name":"clip.raw","size":5,"isDir":false}])");
    fs::remove_all(s.root);
    const auto gone = run(s, "list", "");
    REQUIRE(gone.ok);
    CHECK(text(gone) == "[]");
}

TEST_CASE("write makes the parent folders, read answers the bytes, delete removes them", "[engine-graph][storage]") {
    Scratch s("rw");
    REQUIRE(run(s, "write", "nesvj/new.raw", "payload").ok);
    const auto back = run(s, "read", "nesvj/new.raw");
    REQUIRE(back.ok);
    CHECK(text(back) == "payload");
    REQUIRE(run(s, "delete", "nesvj/new.raw").ok);
    CHECK_FALSE(fs::exists(s.root / "nesvj/new.raw"));
    REQUIRE(run(s, "delete", "nesvj").ok);  // now empty
    CHECK_FALSE(fs::exists(s.root / "nesvj"));
}

TEST_CASE("mkdir makes a folder, and one that exists is done", "[engine-graph][storage]") {
    Scratch s("mkdir");
    REQUIRE(run(s, "mkdir", "a/b").ok);
    CHECK(fs::is_directory(s.root / "a/b"));
    REQUIRE(run(s, "mkdir", "a/b").ok);
}

TEST_CASE("a root given with a trailing slash that does not exist yet takes a write", "[engine-graph][storage]") {
    Scratch s("trailing");
    fs::remove_all(s.root);
    const auto b = bytes("x");
    const auto a = hostFolderStorage(s.root.string() + "/", "SD Card", "write", "a/b.raw", b);
    INFO(a.error);
    REQUIRE(a.ok);
    CHECK(fs::is_regular_file(s.root / "a/b.raw"));
}

TEST_CASE("what a storage refuses, with its reason", "[engine-graph][storage]") {
    Scratch s("refuse");
    s.put("full/x", "x");
    const auto notEmpty = run(s, "delete", "full");
    CHECK_FALSE(notEmpty.ok);
    CHECK(notEmpty.error == "the folder full is not empty");
    const auto missing = run(s, "read", "nope.raw");
    CHECK_FALSE(missing.ok);
    CHECK(missing.error == "no file nope.raw");
    const auto badPath = run(s, "read", "../x");
    CHECK_FALSE(badPath.ok);
    // The wording itself is pinned here, once; the engine's, the n8 pack's and the mock's share it.
    CHECK(badPath.error ==
          "a storage path is relative to its root: no '.' or '..' part, no '\\', ':' or control character, no segment "
          "ending in '.' or a space, no Windows device name: ../x");
    const auto noOp = run(s, "erase", "x");
    CHECK_FALSE(noOp.ok);
    CHECK(noOp.error == "rp.system.storage/1 has no operation 'erase'");
#ifndef _WIN32
    Scratch outside("outside");
    fs::create_directory_symlink(outside.root, s.root / "link");
    const auto escape = run(s, "write", "link/x", "x");
    CHECK_FALSE(escape.ok);
    CHECK(escape.error == "link/x leaves the storage's folder");
    CHECK_FALSE(fs::exists(outside.root / "x"));
    // A link whose target does not exist yet would be created through by a write.
    fs::create_symlink(outside.root / "escaped.txt", s.root / "dangle");
    const auto dangling = run(s, "write", "dangle", "x");
    CHECK_FALSE(dangling.ok);
    CHECK(dangling.error == "dangle leaves the storage's folder");
    CHECK_FALSE(fs::exists(outside.root / "escaped.txt"));
    // The same link as a middle component.
    fs::create_directory_symlink(outside.root / "later", s.root / "dangle2");
    const auto middle = run(s, "write", "dangle2/x", "x");
    CHECK_FALSE(middle.ok);
    CHECK(middle.error == "dangle2/x leaves the storage's folder");
    CHECK_FALSE(fs::exists(outside.root / "later"));
#endif
}
