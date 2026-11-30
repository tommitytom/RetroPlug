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

// A stored entry for rawZip: its central record may state a size other than its data's, or carry a zip64 extra.
struct RawEntry {
    std::string name;
    std::string data;
    std::uint32_t statedSize = 0xFFFFFFFFu;  // the central directory's uncompressed size; the data's when left
    std::uint64_t zip64Size = 0;  // when non-zero, the central record states 0xFFFFFFFF, and this in a zip64 extra
};

// `entries` zipped by hand, stored, so a central record can carry what MinizWriter never writes.
inline std::vector<std::uint8_t> rawZip(const std::vector<RawEntry>& entries) {
    std::vector<std::uint8_t> local, central;
    const auto le = [](std::vector<std::uint8_t>& v, std::uint64_t x, int bytes) {
        for (int k = 0; k < bytes; ++k) v.push_back(static_cast<std::uint8_t>((x >> (8 * k)) & 0xff));
    };
    const auto bytesOf = [](std::vector<std::uint8_t>& v, const std::string& s) {
        v.insert(v.end(), s.begin(), s.end());
    };
    for (const RawEntry& e : entries) {
        const auto crc = static_cast<std::uint32_t>(
            mz_crc32(MZ_CRC32_INIT, reinterpret_cast<const unsigned char*>(e.data.data()), e.data.size()));
        const auto offset = static_cast<std::uint32_t>(local.size());
        const auto size = static_cast<std::uint32_t>(e.data.size());
        le(local, 0x04034b50, 4); le(local, 20, 2); le(local, 0, 2); le(local, 0, 2); le(local, 0, 4);
        le(local, crc, 4); le(local, size, 4); le(local, size, 4); le(local, e.name.size(), 2); le(local, 0, 2);
        bytesOf(local, e.name);
        bytesOf(local, e.data);
        std::vector<std::uint8_t> extra;
        std::uint32_t stated = e.statedSize == 0xFFFFFFFFu ? size : e.statedSize;
        if (e.zip64Size != 0) {
            stated = 0xFFFFFFFFu;
            le(extra, 1, 2); le(extra, 8, 2); le(extra, e.zip64Size, 8);
        }
        le(central, 0x02014b50, 4); le(central, 0x031e, 2); le(central, 20, 2); le(central, 0, 2); le(central, 0, 2);
        le(central, 0, 4); le(central, crc, 4); le(central, size, 4); le(central, stated, 4);
        le(central, e.name.size(), 2); le(central, extra.size(), 2); le(central, 0, 2); le(central, 0, 2);
        le(central, 0, 2); le(central, 0100644u << 16, 4); le(central, offset, 4);
        bytesOf(central, e.name);
        central.insert(central.end(), extra.begin(), extra.end());
    }
    std::vector<std::uint8_t> zip = local;
    zip.insert(zip.end(), central.begin(), central.end());
    le(zip, 0x06054b50, 4); le(zip, 0, 2); le(zip, 0, 2); le(zip, entries.size(), 2); le(zip, entries.size(), 2);
    le(zip, central.size(), 4); le(zip, local.size(), 4); le(zip, 0, 2);
    return zip;
}

// `name`'s general-purpose flags and method, and its external attributes, as the central directory states them.
inline void putFlags(std::vector<std::uint8_t>& zip, const std::string& name, std::uint16_t flags) {
    const std::size_t at = centralRecord(zip, name) + 8;
    zip[at] = static_cast<std::uint8_t>(flags & 0xff);
    zip[at + 1] = static_cast<std::uint8_t>(flags >> 8);
}
inline void putMethod(std::vector<std::uint8_t>& zip, const std::string& name, std::uint16_t method) {
    const std::size_t at = centralRecord(zip, name) + 10;
    zip[at] = static_cast<std::uint8_t>(method & 0xff);
    zip[at + 1] = static_cast<std::uint8_t>(method >> 8);
}
// `name` made by a Unix host with `externalAttr`.
inline void putAttrs(std::vector<std::uint8_t>& zip, const std::string& name, std::uint32_t externalAttr) {
    const std::size_t at = centralRecord(zip, name);
    zip[at + 5] = 3;
    put32(zip, at + 38, externalAttr);
}

inline std::filesystem::path writeArchive(const std::filesystem::path& file, const std::vector<std::uint8_t>& bytes) {
    std::filesystem::create_directories(file.parent_path());
    std::ofstream(file, std::ios::binary).write(reinterpret_cast<const char*>(bytes.data()),
                                                static_cast<std::streamsize>(bytes.size()));
    return file;
}

}  // namespace rp::host::packs::test
