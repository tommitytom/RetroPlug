#pragma once

// The archives retroplug-packs-test builds (docs/downloadable-packs-m4a-design.md section 6): a .rppack's entries
// zipped in memory, a manifest for a pack with one TS half, and the central-directory edits a hostile archive needs
// (a name MinizWriter refuses to write, an entry's external attributes, its stated size), which no writer makes on
// purpose.

#include <catch2/catch_test_macros.hpp>

#include <cstdint>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <string>
#include <vector>

#include "graph/rp_pack.h"
#include "util/MinizZip.hpp"

namespace rp::host::packs::test {

struct ArchiveEntry {
    std::string name;
    std::string data;
};

// pack.json for `id` at `version`: one app half, js/app.js, unless `halves` says otherwise.
inline std::string manifestJson(const std::string& id, const std::string& version,
                                std::uint32_t apiLevel = RP_API_LEVEL,
                                const std::string& halves = R"({"app":"js/app.js"})") {
    return R"({"id":")" + id + R"(","name":")" + id + R"(","version":")" + version + R"(","apiLevel":)" +
           std::to_string(apiLevel) +
           R"(,"license":"MIT","source":"packages/native/test/packs","requires":{"packs":[],"platforms":[]},)"
           R"("provides":{"platforms":[],"nodeTypes":[],"roles":[]},"halves":)" + halves + "}";
}

// A good pack's entries: pack.json, js/ and its app half.
inline std::vector<ArchiveEntry> packEntries(const std::string& id, const std::string& version) {
    return {{"pack.json", manifestJson(id, version)}, {"js/", ""}, {"js/app.js", "export default {};\n"}};
}

inline std::vector<std::uint8_t> zipOf(const std::vector<ArchiveEntry>& entries) {
    MinizWriter w;
    for (const auto& e : entries) REQUIRE(w.add(e.name, std::string_view(e.data)));
    std::vector<std::uint8_t> bytes = w.finish();
    REQUIRE_FALSE(bytes.empty());
    return bytes;
}

// The offset of `name`'s central-directory record in `zip`.
inline std::size_t centralRecord(const std::vector<std::uint8_t>& zip, const std::string& name) {
    for (std::size_t i = 0; i + 46 <= zip.size(); ++i) {
        if (zip[i] != 0x50 || zip[i + 1] != 0x4b || zip[i + 2] != 0x01 || zip[i + 3] != 0x02) continue;
        const std::size_t len = static_cast<std::size_t>(zip[i + 28] | (zip[i + 29] << 8));
        if (len == name.size() && i + 46 + len <= zip.size() && std::memcmp(&zip[i + 46], name.data(), len) == 0)
            return i;
    }
    FAIL("no central-directory record for " << name);
    return 0;
}

inline void put32(std::vector<std::uint8_t>& zip, std::size_t at, std::uint32_t v) {
    for (int k = 0; k < 4; ++k)
        zip[at + static_cast<std::size_t>(k)] = static_cast<std::uint8_t>((v >> (8 * k)) & 0xff);
}

// `from` renamed `to` in the central directory, which the reader reads names from: the same length, so nothing moves.
inline void renameEntry(std::vector<std::uint8_t>& zip, const std::string& from, const std::string& to) {
    REQUIRE(from.size() == to.size());
    const std::size_t at = centralRecord(zip, from);
    std::memcpy(&zip[at + 46], to.data(), to.size());
}

// `name` made a symlink: made by a Unix host, its mode S_IFLNK.
inline void markSymlink(std::vector<std::uint8_t>& zip, const std::string& name) {
    const std::size_t at = centralRecord(zip, name);
    zip[at + 5] = 3;  // version made by, high byte: the host, 3 for Unix
    put32(zip, at + 38, 0120777u << 16);
}

// `name`'s uncompressed size as the central directory states it.
inline void stateSize(std::vector<std::uint8_t>& zip, const std::string& name, std::uint32_t size) {
    put32(zip, centralRecord(zip, name) + 24, size);
}

inline std::filesystem::path writeArchive(const std::filesystem::path& file, const std::vector<std::uint8_t>& bytes) {
    std::filesystem::create_directories(file.parent_path());
    std::ofstream(file, std::ios::binary).write(reinterpret_cast<const char*>(bytes.data()),
                                                static_cast<std::streamsize>(bytes.size()));
    return file;
}

}  // namespace rp::host::packs::test
