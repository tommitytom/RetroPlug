#pragma once

#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <optional>
#include <string>
#include <vector>

#include "host/packs/PackManifest.hpp"

// A .rppack (docs/downloadable-packs-m4a-design.md section 1): a zip of one version folder, pack.json at its root. open
// reads the file whole and holds it to every rule before the installer writes anything, so a hostile or broken archive
// leaves no byte behind:
//   - each name is a relative path in '/' with no empty, '.' or '..' component, no ':' (a drive letter, an NTFS
//     stream), no backslash, no NUL or control character, and no component Windows reads as another name (a
//     device name such as nul or com1, or one ending in '.' or a space); a folder's name ends in '/';
//   - no two names are one path once ASCII case is folded, and no path is a file in one entry and a folder in another;
//   - every entry is a file or a folder (a symlink, a device, a FIFO are refused), not encrypted, in a method miniz
//     reads;
//   - the archive, its entries' count and their total uncompressed size are within InstallLimits, and every file entry
//     inflates to exactly the size the central directory states with its CRC (inflated once here, and dropped);
//   - pack.json is at the root and is a manifest at this build's API level;
//   - each half's file and a script half's runtime are in the archive, and a native half has its library for this
//     platform (native/<currentPlatform()>/<libraryFileName(stem)>).
namespace rp::host::packs {

struct InstallLimits {
    std::uint64_t archiveBytes = 256ull << 20;   // the .rppack file itself
    std::uint64_t unpackedBytes = 1ull << 30;    // every entry's uncompressed size, summed
    std::size_t   entries = 20000;
};

struct PackArchiveEntry {
    std::string   path;               // relative, in '/', with no trailing '/'
    bool          directory = false;
    std::uint32_t index = 0;          // its place in the zip's central directory
};

class PackArchive {
public:
    // The archive at `file`, checked; nothing, with the reason in *why, for a refusal.
    static std::optional<PackArchive> open(const std::filesystem::path& file, const InstallLimits& limits,
                                           std::string* why);

    const PackManifest&                  manifest() const { return manifest_; }
    const std::vector<PackArchiveEntry>& entries() const { return entries_; }

    // Every entry written under `dir` (made if missing), each file flushed to the disk; false, with the reason, on a
    // write that fails (the caller removes `dir`).
    bool unpackTo(const std::filesystem::path& dir, std::string* why) const;

private:
    std::vector<std::uint8_t>     bytes_;
    PackManifest                  manifest_;
    std::vector<PackArchiveEntry> entries_;
};

}  // namespace rp::host::packs
