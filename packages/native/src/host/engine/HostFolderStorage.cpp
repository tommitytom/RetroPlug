#include "host/engine/HostFolderStorage.hpp"

#include <filesystem>
#include <fstream>
#include <system_error>

#include "graph/rp_jobs.h"

namespace rp::host {
namespace {

namespace fs = std::filesystem;

StorageAnswer fail(std::string why) { return {false, {}, std::move(why)}; }
StorageAnswer done(std::string_view s = {}) { return {true, std::vector<std::uint8_t>(s.begin(), s.end()), {}}; }

// A JSON string literal for `s` (quotes, backslashes and control characters escaped; UTF-8 passed through).
std::string jsonString(std::string_view s) {
    std::string out = "\"";
    for (const char c : s) {
        if (c == '"' || c == '\\') { out += '\\'; out += c; }
        else if (static_cast<unsigned char>(c) < 0x20) {
            static const char* hex = "0123456789abcdef";
            out += "\\u00";
            out += hex[(c >> 4) & 0xf];
            out += hex[c & 0xf];
        } else {
            out += c;
        }
    }
    return out + "\"";
}

// UTF-8 text to a path and back, as the tree's pack code does (DevelopmentPacks.cpp:37, PackDirs.cpp:157-158): C++20's
// u8string is std::u8string, and fs::u8path is deprecated (C4996, an error under /WX).
fs::path utf8Path(const std::string& s) {
    return fs::path(std::u8string(reinterpret_cast<const char8_t*>(s.data()), s.size()));
}
std::string utf8Of(const fs::path& p) {
    const auto u = p.u8string();
    return std::string(u.begin(), u.end());
}

// `rel` under `root`, or an empty path when it would leave it (a symlink out): both sides weakly_canonical, compared
// part by part. The base drops a trailing separator (weakly_canonical keeps one on a root that does not exist yet,
// which would end its parts in an empty one), as PackDirs.cpp:166-170's normalisedDir does.
fs::path resolve(const fs::path& root, const std::string& rel) {
    std::error_code ec;
    fs::path base = fs::weakly_canonical(root, ec).lexically_normal();
    if (ec) return {};
    if (!base.has_filename() && base.has_parent_path()) base = base.parent_path();
    const fs::path full = rel.empty() ? base : fs::weakly_canonical(base / utf8Path(rel), ec);
    if (ec) return {};
    auto b = base.begin();
    auto f = full.begin();
    for (; b != base.end(); ++b, ++f)
        if (f == full.end() || *f != *b) return {};
    // weakly_canonical leaves a component that does not exist unresolved, and a symlink whose target is absent counts
    // as one: a write through it would create the target, wherever it points. So the first component the path reaches
    // that does not exist must not be a symlink.
    fs::path walked = base;
    for (const auto& part : utf8Path(rel)) {
        walked /= part;
        if (fs::exists(walked, ec)) continue;
        if (fs::is_symlink(fs::symlink_status(walked, ec))) return {};
        break;
    }
    return full;
}

}  // namespace

StorageAnswer hostFolderStorage(const std::string& rootText, std::string_view label, const std::string& op,
                                const std::string& name, std::span<const std::uint8_t> bytes) {
    const fs::path root = utf8Path(rootText);
    std::error_code ec;
    if (op == "info") {
        const auto space = fs::space(root, ec);
        const std::string free = ec ? "null" : std::to_string(space.available);
        return done("{\"label\":" + jsonString(label) + ",\"free\":" + free + ",\"hostPath\":" + jsonString(rootText) +
                    "}");
    }
    if (op != "list" && op != "read" && op != "write" && op != "mkdir" && op != "delete")
        return fail(std::string(RP_SYSTEM_STORAGE_INTERFACE) + " has no operation '" + op + "'");
    if (!rp_storage_path_ok(name.c_str()))
        return fail("a storage path is relative to its root, with no '.' or '..' part: " + name);
    if (op == "list" && name.empty() && !fs::exists(root, ec)) return done("[]");
    const fs::path path = resolve(root, name);
    if (path.empty()) return fail(name + " leaves the storage's folder");

    if (op == "list") {
        if (!fs::is_directory(path, ec)) return fail("no folder " + (name.empty() ? std::string("at the root") : name));
        std::string json = "[";
        // Iterated by hand: the range-for's increment throws on a read error, and this reports by error code.
        fs::directory_iterator it(path, ec);
        if (ec) return fail("the folder " + (name.empty() ? std::string("at the root") : name) + " cannot be listed");
        for (const fs::directory_iterator end; it != end; it.increment(ec)) {
            if (ec) break;
            const bool dir = it->is_directory(ec);
            const std::uintmax_t size = dir ? 0 : it->file_size(ec);
            if (json.size() > 1) json += ",";
            json += "{\"name\":" + jsonString(utf8Of(it->path().filename())) + ",\"size\":" +
                    std::to_string(ec ? 0 : size) + ",\"isDir\":" + (dir ? "true" : "false") + "}";
            ec.clear();
        }
        if (ec) return fail("the folder " + (name.empty() ? std::string("at the root") : name) + " cannot be listed");
        return done(json + "]");
    }
    if (op == "read") {
        if (!fs::is_regular_file(path, ec)) return fail("no file " + name);
        const std::uintmax_t size = fs::file_size(path, ec);
        if (ec) return fail("the size of " + name + " cannot be read");
        if (size > RP_STORAGE_MAX_FILE)
            return fail(name + " holds " + std::to_string(size) + " bytes, past the " +
                        std::to_string(RP_STORAGE_MAX_FILE) + " a copy takes");
        StorageAnswer a{true, std::vector<std::uint8_t>(static_cast<std::size_t>(size)), {}};
        std::ifstream in(path, std::ios::binary);
        if (!in.read(reinterpret_cast<char*>(a.bytes.data()), static_cast<std::streamsize>(size)))
            return fail(name + " cannot be read");
        return a;
    }
    if (op == "write") {
        if (name.empty()) return fail("a write names a file");
        if (bytes.size() > RP_STORAGE_MAX_FILE)
            return fail("a write takes at most " + std::to_string(RP_STORAGE_MAX_FILE) + " bytes");
        fs::create_directories(path.parent_path(), ec);
        if (ec) return fail("the folder for " + name + " cannot be made");
        std::ofstream out(path, std::ios::binary | std::ios::trunc);
        if (!out || !out.write(reinterpret_cast<const char*>(bytes.data()), static_cast<std::streamsize>(bytes.size())))
            return fail(name + " cannot be written");
        out.close();  // the flush is where a full disk shows
        if (!out) return fail(name + " cannot be written");
        return done();
    }
    if (op == "mkdir") {
        if (name.empty()) return done();
        fs::create_directories(path, ec);
        return ec ? fail(name + " cannot be made") : done();
    }
    // delete
    if (name.empty()) return fail("the storage's root cannot be deleted");
    if (fs::is_directory(path, ec) && !fs::is_empty(path, ec)) return fail("the folder " + name + " is not empty");
    if (!fs::remove(path, ec) || ec) return fail("no file or folder " + name);
    return done();
}

}  // namespace rp::host
