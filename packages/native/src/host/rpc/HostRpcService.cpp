#include "host/rpc/HostRpcService.hpp"

#include <atomic>
#include <chrono>
#include <cstddef>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <span>
#include <stdexcept>
#include <system_error>

#include "Version.hpp"
#include "host/rpc/FileWatcher.hpp"
#include "native/core/img/png/lodepng.h"
#include "util/FileSync.hpp"
#include "util/MinizZip.hpp"
#include "util/ProcessId.hpp"

namespace fs = std::filesystem;

// The per-OS config dir, and the only implementation of it - config is TS-owned, so this is the
// one place the native side decides WHERE. RETROPLUG_USER_CONFIG_DIR overrides it, which is what
// gives every test an isolated real directory.
fs::path resolveUserConfigDir() {
    if (const char* env = std::getenv("RETROPLUG_USER_CONFIG_DIR"); env && *env)
        return fs::path(env);
#if defined(_WIN32)
    if (const char* env = std::getenv("APPDATA"); env && *env) return fs::path(env) / "RetroPlug";
    return {};
#elif defined(__APPLE__)
    if (const char* home = std::getenv("HOME"); home && *home)
        return fs::path(home) / "Library" / "Application Support" / "RetroPlug";
    return {};
#else
    if (const char* xdg = std::getenv("XDG_CONFIG_HOME"); xdg && *xdg) return fs::path(xdg) / "retroplug";
    if (const char* home = std::getenv("HOME"); home && *home) return fs::path(home) / ".config" / "retroplug";
    return {};
#endif
}

namespace {

rfl::Bytestring toBytestring(const std::vector<std::uint8_t>& v) {
    const auto* p = reinterpret_cast<const std::byte*>(v.data());
    return rfl::Bytestring(p, p + v.size());
}

// A non-owning byte view over an rfl::Bytestring for APIs that take a span/pointer — lets miniz read
// straight from the wire buffer with no vector copy.
std::span<const std::uint8_t> byteSpan(const rfl::Bytestring& b) {
    return { reinterpret_cast<const std::uint8_t*>(b.data()), b.size() };
}

// Read a file's bytes (or the first `maxBytes`), or nullopt when it can't be opened.
std::optional<std::vector<std::uint8_t>> slurp(const std::string& path, std::size_t maxBytes) {
    std::ifstream in(path, std::ios::binary);
    if (!in) return std::nullopt;
    std::vector<std::uint8_t> buf(maxBytes);
    in.read(reinterpret_cast<char*>(buf.data()), static_cast<std::streamsize>(maxBytes));
    buf.resize(static_cast<std::size_t>(in.gcount()));
    return buf;
}

std::size_t fileSizeOr(const std::string& path, std::size_t fallback) {
    std::error_code ec;
    const auto n = fs::file_size(path, ec);
    return ec ? fallback : static_cast<std::size_t>(n);
}

} // namespace

// Out-of-line so the unique_ptr<FileWatcher> member sees the complete type (it's forward-declared in the header, which
// keeps the watcher and its library out of every HostRpcService includer).
HostRpcService::HostRpcService() = default;
HostRpcService::~HostRpcService() = default;

std::optional<rfl::Bytestring> HostRpcService::readFile(std::string path) {
    auto bytes = slurp(path, fileSizeOr(path, 0));
    if (!bytes) return std::nullopt;
    return toBytestring(*bytes);
}

std::optional<rfl::Bytestring> HostRpcService::readFilePrefix(std::string path, std::uint32_t length) {
    auto bytes = slurp(path, length);
    if (!bytes) return std::nullopt;
    return toBytestring(*bytes);
}

bool HostRpcService::writeFile(std::string path, rfl::Bytestring bytes) {
    // Create parent dirs on demand — the mock backend is dir-free, and the stores (e.g.
    // BindingsStore writing bindings/<name>.json) rely on that forgiving behaviour.
    std::error_code ec;
    if (const fs::path parent = fs::path(path).parent_path(); !parent.empty())
        fs::create_directories(parent, ec);
    std::ofstream f(path, std::ios::binary | std::ios::trunc);
    if (!f) return false;
    if (!bytes.empty())
        f.write(reinterpret_cast<const char*>(bytes.data()), static_cast<std::streamsize>(bytes.size()));
    // Close BEFORE asking: ~ofstream flushes, so `f.good()` on a still-open stream answers before the
    // bytes have reached the OS. A full disk fails at that flush, and reporting success there is how a
    // truncated file gets called a saved one.
    f.close();
    return f.good();
}

bool HostRpcService::writeFileAtomic(std::string path, rfl::Bytestring bytes) {
    // The temp name carries pid + a process-local counter, because a fixed "<path>.tmp" is shared
    // state: two plugin instances in one DAW saving the same config.json, or two hosts on one machine,
    // each write their own bytes to that one name and then rename whatever is there into place -
    // so one instance's half-written temp becomes the other's "saved" file. The suffix deliberately
    // does not end in .json: BindingsStore lists profiles by extension, and a stray match would
    // surface as a phantom profile.
    static std::atomic<unsigned long long> tmpCounter{0};
    const std::string tmp = path + ".tmp." + std::to_string(rp::currentProcessId()) + "." +
                            std::to_string(tmpCounter.fetch_add(1, std::memory_order_relaxed));
    std::error_code ec;
    if (!writeFile(tmp, std::move(bytes))) {
        // Drop the partial temp. Mandatory now that the name is unique: a fixed "<path>.tmp" was at
        // least reused by the next attempt, whereas leaving these behind means a disk that is full
        // (the very reason the write failed) collects one more stray per retry.
        fs::remove(tmp, ec);
        return false;
    }
    // Flush the temp's contents to the device BEFORE publishing it. The rename is atomic with respect
    // to the directory, not to the data: without this a crash can leave the new name in place over
    // contents that never landed, i.e. an empty file where the old one used to be.
    if (!rp::fsyncPath(tmp)) {
        fs::remove(tmp, ec);
        return false;
    }
    fs::rename(tmp, path, ec);
    if (ec) {
        fs::remove(tmp, ec);
        return false;
    }
    return true;
}

bool HostRpcService::appendFile(std::string path, rfl::Bytestring bytes) {
    // Mirror writeFile's on-demand parent-dir creation; ios::app creates the file if absent and never
    // truncates, so repeated calls stream to the end.
    std::error_code ec;
    if (const fs::path parent = fs::path(path).parent_path(); !parent.empty())
        fs::create_directories(parent, ec);
    std::ofstream f(path, std::ios::binary | std::ios::app);
    if (!f) return false;
    if (!bytes.empty())
        f.write(reinterpret_cast<const char*>(bytes.data()), static_cast<std::streamsize>(bytes.size()));
    f.close(); // see writeFile: the flush is where a full disk fails
    return f.good();
}

bool HostRpcService::writeFileAt(std::string path, std::uint32_t offset, rfl::Bytestring bytes) {
    // in|out (no trunc) overwrites in place at `offset` — the file must already exist (the WAV writer
    // creates it with the placeholder header via writeFile before patching).
    std::fstream f(path, std::ios::binary | std::ios::in | std::ios::out);
    if (!f) return false;
    f.seekp(static_cast<std::streamoff>(offset));
    if (!bytes.empty())
        f.write(reinterpret_cast<const char*>(bytes.data()), static_cast<std::streamsize>(bytes.size()));
    f.close(); // see writeFile: the flush is where a full disk fails
    return f.good();
}

bool HostRpcService::fileExists(std::string path) {
    std::error_code ec;
    return fs::exists(path, ec);
}

bool HostRpcService::rename(std::string from, std::string to) {
    std::error_code ec;
    fs::rename(from, to, ec);
    return !ec;
}

bool HostRpcService::syncFile(std::string path) {
    return rp::fsyncPath(path);
}

std::vector<std::string> HostRpcService::listDir(std::string dir) {
    std::vector<std::string> out;
    std::error_code ec;
    for (const auto& entry : fs::directory_iterator(dir, ec)) {
        if (ec) break;
        // On Windows a path's string() is in the process's ANSI code page, and MSVC's conversion throws for a name it
        // cannot represent there, which took the whole listing with it (the file browser's, and a "rename" render's
        // look for other renders' .part files). Such an entry is left out: no path this backend is handed can name
        // it either, as every one is read in that code page. Elsewhere string() is the native name and never throws.
        std::string name;
        try {
            name = entry.path().filename().string();
        } catch (const std::system_error&) {
            continue;
        }
        // Mark directories with a trailing '/' so callers can distinguish them without a second stat (the
        // file browser needs this). std::error_code overload → a broken symlink just reads as a file.
        std::error_code dec;
        if (entry.is_directory(dec) && !dec) name += '/';
        out.push_back(std::move(name));
    }
    return out;
}

bool HostRpcService::deleteFile(std::string path) {
    std::error_code ec;
    const bool removed = fs::remove(path, ec);
    return removed && !ec;
}

std::optional<double> HostRpcService::fileAgeMs(std::string path) {
    std::error_code ec;
    const fs::file_time_type written = fs::last_write_time(path, ec);
    if (ec) return std::nullopt;
    const std::chrono::duration<double, std::milli> age = fs::file_time_type::clock::now() - written;
    return age.count();
}

std::vector<std::string> HostRpcService::drainChangedPaths() {
    return watcher_ ? watcher_->drainChangedPaths() : std::vector<std::string>{};
}

bool HostRpcService::setWatchedRoms(std::vector<std::string> paths) {
    if (!watcher_) return false;
    watcher_->setWatchedRoms(paths);
    return true;
}

void HostRpcService::enableWatching(std::unique_ptr<FileWatcher> watcher) {
    if (watcher_) return;  // idempotent: the first watcher is the service's
    watcher_ = std::move(watcher);
}

std::string HostRpcService::canonicalize(std::string path) {
    std::error_code ec;
    const fs::path c = fs::weakly_canonical(path, ec);
    return ec ? path : c.string();
}

std::string HostRpcService::configDir() {
    return resolveUserConfigDir().string();
}

std::string HostRpcService::version() {
    return RETROPLUG_VERSION_STRING;
}

rfl::Bytestring HostRpcService::zip(std::vector<BackendZipInput> entries) {
    MinizWriter w;
    for (const auto& e : entries)
        if (!w.add(e.name, e.bytes.data(), e.bytes.size())) return {};  // void*+size overload — no copy
    return toBytestring(w.finish());
}

std::vector<BackendZipEntry> HostRpcService::unzip(rfl::Bytestring bytes) {
    std::vector<BackendZipEntry> out;
    MinizReader r(byteSpan(bytes));
    if (!r.valid()) return out;
    for (const auto& name : r.names())
        out.push_back({ name, toBytestring(r.read(name)) });
    return out;
}

rfl::Bytestring HostRpcService::pngEncode(PngImage image) {
    const std::size_t need = static_cast<std::size_t>(image.width) * image.height * 4;
    if (image.rgba.size() < need) return {};  // caller passed too few bytes — refuse rather than read OOB
    unsigned char* png = nullptr;
    std::size_t pngSize = 0;
    const unsigned err = lodepng_encode32(&png, &pngSize,
                                          reinterpret_cast<const unsigned char*>(image.rgba.data()),
                                          image.width, image.height);
    rfl::Bytestring out;
    if (err == 0 && png != nullptr) {
        const auto* p = reinterpret_cast<const std::byte*>(png);
        out = rfl::Bytestring(p, p + pngSize);
    }
    std::free(png);  // lodepng malloc's the buffer regardless of our copy
    return out;
}

std::optional<PngImage> HostRpcService::pngDecode(rfl::Bytestring bytes) {
    unsigned char* rgba = nullptr;
    unsigned w = 0, h = 0;
    const unsigned err = lodepng_decode32(&rgba, &w, &h,
                                          reinterpret_cast<const unsigned char*>(bytes.data()), bytes.size());
    if (err != 0 || rgba == nullptr) { std::free(rgba); return std::nullopt; }
    const auto* p = reinterpret_cast<const std::byte*>(rgba);
    PngImage img{ w, h, rfl::Bytestring(p, p + static_cast<std::size_t>(w) * h * 4) };
    std::free(rgba);
    return img;
}
