#include "host/packs/PackArchive.hpp"

#include <algorithm>
#include <cctype>
#include <fstream>
#include <iterator>
#include <map>
#include <set>
#include <string_view>

#include "graph/rp_pack.h"
#include "host/packs/PackDirs.hpp"
#include "util/FileSync.hpp"
#include "util/MinizZip.hpp"

namespace fs = std::filesystem;

namespace rp::host::packs {

namespace {

bool refuse(std::string* why, std::string reason) {
    if (why) *why = std::move(reason);
    return false;
}

std::string lowered(std::string_view s) {
    std::string out(s);
    for (char& c : out) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    return out;
}

// A component Windows reads as another name: a device whatever its extension, or a name it strips a '.' or ' ' from.
bool windowsAlias(std::string_view c) {
    if (c.back() == '.' || c.back() == ' ') return true;
    const std::string stem = lowered(c.substr(0, c.find('.')));
    static const std::set<std::string> devices = {"con",  "prn",  "aux",  "nul",  "com1", "com2", "com3", "com4",
                                                  "com5", "com6", "com7", "com8", "com9", "lpt1", "lpt2", "lpt3",
                                                  "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9", "com0", "lpt0",
                                                  "conin$", "conout$",
                                                  // the superscript digits, in UTF-8
                                                  "com\xc2\xb9", "com\xc2\xb2", "com\xc2\xb3", "lpt\xc2\xb9",
                                                  "lpt\xc2\xb2", "lpt\xc2\xb3"};
    return devices.count(stem) > 0;
}

// Whether `s` is well-formed UTF-8: no overlong form, no surrogate, nothing above U+10FFFF, no truncated sequence.
bool validUtf8(std::string_view s) {
    for (std::size_t i = 0; i < s.size();) {
        const auto b = [&](std::size_t k) { return static_cast<unsigned char>(s[i + k]); };
        const unsigned char lead = b(0);
        std::size_t len = 1;
        unsigned char lo = 0x80, hi = 0xBF;  // the range of the second byte
        if (lead < 0x80) {
            ++i;
            continue;
        } else if (lead >= 0xC2 && lead <= 0xDF) {
            len = 2;
        } else if (lead >= 0xE0 && lead <= 0xEF) {
            len = 3;
            if (lead == 0xE0) lo = 0xA0;
            if (lead == 0xED) hi = 0x9F;
        } else if (lead >= 0xF0 && lead <= 0xF4) {
            len = 4;
            if (lead == 0xF0) lo = 0x90;
            if (lead == 0xF4) hi = 0x8F;
        } else {
            return false;
        }
        if (i + len > s.size() || b(1) < lo || b(1) > hi) return false;
        for (std::size_t k = 2; k < len; ++k)
            if (b(k) < 0x80 || b(k) > 0xBF) return false;
        i += len;
    }
    return true;
}

// Why `name` cannot be a path inside a version folder, or empty when it can.
std::string badName(const std::string& name) {
    if (name.empty()) return "an entry has no name";
    const std::string shown = name.c_str();  // up to a NUL, for the message
    if (name.find('\0') != std::string::npos) return "the entry " + shown + "... holds a NUL in its name";
    for (const char ch : name)
        if (static_cast<unsigned char>(ch) < 0x20 || ch == 0x7f)
            return "the entry " + shown + " has a control character in its name";
    if (!validUtf8(name)) return "the entry " + name + " is not UTF-8";
    if (name.find('\\') != std::string::npos) return "the entry " + name + " uses a backslash";
    if (name.find(':') != std::string::npos) return "the entry " + name + " names a drive or a stream (':')";
    if (name.front() == '/') return "the entry " + name + " is an absolute path";
    std::string_view rest(name);
    if (rest.back() == '/') rest.remove_suffix(1);
    for (std::size_t start = 0; start <= rest.size();) {
        const std::size_t end = std::min(rest.find('/', start), rest.size());
        const std::string_view c = rest.substr(start, end - start);
        if (c.empty()) return "the entry " + name + " has an empty component";
        if (c == "..") return "the entry " + name + " climbs out of its folder ('..')";
        if (c == ".") return "the entry " + name + " has a '.' component";
        if (windowsAlias(c)) return "the entry " + name + " is a name Windows reserves";
        start = end + 1;
    }
    return {};
}

constexpr std::uint32_t kTypeMask = 0170000, kRegular = 0100000, kFolder = 0040000, kSymlink = 0120000;

}  // namespace

std::optional<PackArchive> PackArchive::open(const fs::path& file, const InstallLimits& limits, std::string* why) {
    const std::string shown = displayPath(file);
    std::error_code ec;
    const std::uintmax_t size = fs::file_size(file, ec);
    if (ec) return refuse(why, "cannot read " + shown + ": " + ec.message()), std::nullopt;
    if (size > limits.archiveBytes)
        return refuse(why, shown + " is " + std::to_string(size) + " bytes, over the limit of " +
                               std::to_string(limits.archiveBytes)),
               std::nullopt;
    PackArchive pack;
    {
        std::ifstream in(file, std::ios::binary);
        if (!in) return refuse(why, "cannot read " + shown), std::nullopt;
        pack.bytes_.assign(std::istreambuf_iterator<char>(in), {});
        if (pack.bytes_.size() != size) return refuse(why, "cannot read " + shown + " whole"), std::nullopt;
    }
    const MinizReader zip(pack.bytes_);
    if (!zip.valid()) return refuse(why, shown + " is not a zip archive"), std::nullopt;
    const std::size_t count = zip.count();
    if (count > limits.entries)
        return refuse(why, shown + " holds " + std::to_string(count) + " entries, over the limit of " +
                               std::to_string(limits.entries)),
               std::nullopt;

    // The names, the types and the sizes, from the central directory alone.
    std::map<std::string, std::string> folded;  // lowercased path -> the entry's own
    std::set<std::string>              files;   // lowercased paths of the file entries
    std::set<std::string>              exactFiles;  // the file entries' paths as written
    std::uint64_t                      total = 0;
    std::string                        manifestJson;
    bool                               hasManifest = false;
    std::string                        nested;  // a pack.json not at the root, for the message
    for (std::size_t i = 0; i < count; ++i) {
        mz_zip_archive_file_stat st{};
        const auto name = zip.name(i);
        if (!name || !zip.stat(i, st)) return refuse(why, shown + ": entry " + std::to_string(i) + " does not read"),
                                              std::nullopt;
        if (const std::string bad = badName(*name); !bad.empty()) return refuse(why, bad), std::nullopt;
        const bool directory = name->back() == '/';
        const std::string path = directory ? name->substr(0, name->size() - 1) : *name;
        const std::uint32_t mode = (st.m_external_attr >> 16) & kTypeMask;
        if (mode == kSymlink) return refuse(why, "the entry " + path + " is a symlink"), std::nullopt;
        if (mode != 0 && mode != kRegular && mode != kFolder)
            return refuse(why, "the entry " + path + " is not a file or a folder"), std::nullopt;
        if ((st.m_is_directory != 0) != directory || (directory && st.m_uncomp_size != 0))
            return refuse(why, "the entry " + path + " is a folder and a file at once"), std::nullopt;
        if (st.m_is_encrypted) return refuse(why, "the entry " + path + " is encrypted"), std::nullopt;
        if (!st.m_is_supported)
            return refuse(why, "the entry " + path + " uses a method this RetroPlug cannot read"), std::nullopt;
        const std::string key = lowered(path);
        if (const auto [it, fresh] = folded.emplace(key, path); !fresh)
            return refuse(why, "the entries " + it->second + " and " + path +
                                   " are one path on a disk that ignores case"),
                   std::nullopt;
        if (!directory) {
            files.insert(key);
            exactFiles.insert(path);
        }
        if (st.m_uncomp_size > limits.unpackedBytes - total)
            return refuse(why, shown + " unpacks to more than " + std::to_string(limits.unpackedBytes) +
                                   " bytes, over the limit of " + std::to_string(limits.unpackedBytes)),
                   std::nullopt;
        total += st.m_uncomp_size;
        if (path == "pack.json" && !directory) hasManifest = true;
        else if (!directory && path.size() > 10 && path.compare(path.size() - 10, 10, "/pack.json") == 0)
            nested = path;
        pack.entries_.push_back({path, directory, static_cast<std::uint32_t>(i)});
    }
    // A path that is a file and also holds another entry.
    for (const auto& [key, path] : folded)
        for (std::size_t slash = key.find('/'); slash != std::string::npos; slash = key.find('/', slash + 1))
            if (files.count(key.substr(0, slash)))
                return refuse(why, "the entry " + folded[key.substr(0, slash)] + " is a file and a folder"),
                       std::nullopt;

    // Every file inflated once, to the size its directory states.
    std::vector<std::uint8_t> out;
    for (const PackArchiveEntry& e : pack.entries_) {
        if (e.directory) continue;
        if (!zip.extract(e.index, out))
            return refuse(why, "the entry " + e.path + " does not inflate to the size its directory states"),
                   std::nullopt;
        if (e.path == "pack.json") manifestJson.assign(out.begin(), out.end());
    }

    if (!hasManifest) {
        if (!nested.empty())
            return refuse(why, shown + ": pack.json is not at its root (" + nested +
                                   "): a .rppack zips a version folder's contents, not the folder"),
                   std::nullopt;
        return refuse(why, shown + " has no pack.json at its root"), std::nullopt;
    }
    std::string manifestWhy;
    auto manifest = parsePackManifest(manifestJson, &manifestWhy, RP_API_LEVEL);
    if (!manifest) return refuse(why, manifestWhy), std::nullopt;
    if (manifest->apiLevel != RP_API_LEVEL)
        return refuse(why, apiLevelRefusal(manifest->id, manifest->apiLevel, RP_API_LEVEL)), std::nullopt;
    const std::string label = "pack " + manifest->id;
    for (const auto& [kind, rel] : manifest->halves) {
        if (kind == "native") continue;
        if (!exactFiles.count(rel))
            return refuse(why, label + "'s pack.json names " + rel + " for its " + kind +
                                   " half, which the archive does not hold"),
                   std::nullopt;
    }
    if (manifest->script && !exactFiles.count(manifest->script->runtime))
        return refuse(why, label + "'s pack.json names " + manifest->script->runtime +
                               " for its script runtime, which the archive does not hold"),
               std::nullopt;
    if (const std::string stem = manifest->nativeHalf(); !stem.empty()) {
        const std::string_view platform = currentPlatform();
        if (platform.empty())
            return refuse(why, label + " has a native half, and this platform has none"), std::nullopt;
        const std::string rel = "native/" + std::string(platform) + "/" + libraryFileName(stem);
        if (!exactFiles.count(rel))
            return refuse(why, label + " has no library for " + std::string(platform) + " (" + rel + ")"),
                   std::nullopt;
    }
    pack.manifest_ = std::move(*manifest);
    return pack;
}

bool PackArchive::unpackTo(const fs::path& dir, std::string* why) const {
    const MinizReader zip(bytes_);
    std::error_code ec;
    fs::create_directories(dir, ec);
    if (ec) return refuse(why, "cannot make " + displayPath(dir) + ": " + ec.message());
    std::vector<std::uint8_t> out;
    for (const PackArchiveEntry& e : entries_) {
        const fs::path to =
            dir / fs::path(std::u8string(reinterpret_cast<const char8_t*>(e.path.data()), e.path.size()));
        fs::create_directories(e.directory ? to : to.parent_path(), ec);
        if (ec) return refuse(why, "cannot make " + displayPath(to) + ": " + ec.message());
        if (e.directory) continue;
        if (!zip.extract(e.index, out)) return refuse(why, "the entry " + e.path + " did not inflate");
        {
            std::ofstream file(to, std::ios::binary | std::ios::trunc);
            file.write(reinterpret_cast<const char*>(out.data()), static_cast<std::streamsize>(out.size()));
            if (!file) return refuse(why, "cannot write " + displayPath(to));
        }
        if (!rp::fsyncPath(to)) return refuse(why, "cannot flush " + displayPath(to));
    }
    return true;
}

}  // namespace rp::host::packs
