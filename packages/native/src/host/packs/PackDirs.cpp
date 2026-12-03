#include "host/packs/PackDirs.hpp"

#include <algorithm>
#include <cstdlib>
#include <fstream>
#include <iterator>
#include <system_error>

#include "host/packs/PackManifest.hpp"

#if defined(_WIN32)
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#else
#include <dlfcn.h>
#if defined(__linux__)
#include <link.h>
#endif
#endif

namespace fs = std::filesystem;

namespace rp::host::packs {

namespace {

// An environment variable as a path, empty when it is unset or empty. Windows reads the wide form, so a profile path
// outside the ANSI code page survives.
fs::path envPath(const char* name) {
#if defined(_WIN32)
    const std::wstring wide(name, name + std::char_traits<char>::length(name));
    const wchar_t* value = _wgetenv(wide.c_str());
    if (value == nullptr || *value == L'\0') return {};
    return fs::path(value);
#else
    const char* value = std::getenv(name);
    if (value == nullptr || *value == '\0') return {};
    return fs::path(value);
#endif
}

// `value` split at `separator`, empty entries dropped: one loop for the narrow and the wide path list.
template <typename Char>
std::vector<fs::path> splitAt(std::basic_string_view<Char> value, Char separator) {
    std::vector<fs::path> out;
    std::size_t at = 0;
    while (at <= value.size()) {
        std::size_t end = value.find(separator, at);
        if (end == std::basic_string_view<Char>::npos) end = value.size();
        if (end > at) out.emplace_back(std::basic_string<Char>(value.substr(at, end - at)));
        at = end + 1;
    }
    return out;
}

// An XDG base directory, empty when it is unset or relative: the XDG spec says a relative one is invalid and ignored.
[[maybe_unused]] fs::path xdgPath(const char* name) {
    fs::path p = envPath(name);
    return p.is_absolute() ? p : fs::path();
}

// An address inside this binary, for the loader to name the file it was mapped from (data, not a function: a cast from
// a function pointer to an object pointer is only conditionally supported).
const char kModuleAnchor = 0;

// The folders directly under `dir` whose names do not start with '.', sorted. None when `dir` is not a folder.
std::vector<fs::path> subfolders(const fs::path& dir) {
    std::vector<fs::path> out;
    std::error_code ec;
    if (!fs::is_directory(dir, ec)) return out;
    for (fs::directory_iterator it(dir, ec), end; !ec && it != end; it.increment(ec)) {
        const fs::path name = it->path().filename();
        std::error_code kind;
        if (name.empty() || name.native()[0] == '.' || !it->is_directory(kind)) continue;
        out.push_back(it->path());
    }
    std::sort(out.begin(), out.end());
    return out;
}
}  // namespace

PackRoots defaultPackRoots() {
    PackRoots roots;
    roots.data = envPath("RETROPLUG_PACKS_DIR");
    roots.cache = envPath("RETROPLUG_PACKS_CACHE_DIR");
#if defined(_WIN32)
    // The local profile, not the roaming %APPDATA%: a domain copies the roaming one between machines at each logon, and
    // a pack's native libraries are large and machine-specific.
    const fs::path local = envPath("LOCALAPPDATA");
    if (roots.data.empty() && !local.empty()) roots.data = local / "RetroPlug" / "packs";
    if (roots.cache.empty() && !local.empty()) roots.cache = local / "RetroPlug" / "cache" / "packs";
#elif defined(__APPLE__)
    const fs::path home = envPath("HOME");
    if (roots.data.empty() && !home.empty())
        roots.data = home / "Library" / "Application Support" / "RetroPlug" / "packs";
    if (roots.cache.empty() && !home.empty()) roots.cache = home / "Library" / "Caches" / "RetroPlug" / "packs";
#else
    const fs::path home = envPath("HOME");
    if (roots.data.empty()) {
        const fs::path xdg = xdgPath("XDG_DATA_HOME");
        if (!xdg.empty()) roots.data = xdg / "retroplug" / "packs";
        else if (!home.empty()) roots.data = home / ".local" / "share" / "retroplug" / "packs";
    }
    if (roots.cache.empty()) {
        const fs::path xdg = xdgPath("XDG_CACHE_HOME");
        if (!xdg.empty()) roots.cache = xdg / "retroplug" / "packs";
        else if (!home.empty()) roots.cache = home / ".cache" / "retroplug" / "packs";
    }
#endif
    return roots;
}

std::string_view currentPlatform() {
#if defined(_WIN32) && (defined(_M_X64) || defined(__x86_64__))
    return "windows-x64";
#elif defined(__APPLE__)
    return "macos-universal";
#elif defined(__linux__) && defined(__x86_64__)
    return "linux-x64";
#elif defined(__linux__) && defined(__aarch64__)
    return "linux-arm64";
#else
    return {};
#endif
}

std::string libraryFileName(std::string_view name) {
#if defined(_WIN32)
    return std::string(name) + ".dll";
#elif defined(__APPLE__)
    return std::string(name) + ".dylib";
#else
    return std::string(name) + ".so";
#endif
}

std::vector<fs::path> splitPackPath(std::string_view value) {
#if defined(_WIN32)
    return splitAt<char>(value, ';');
#else
    return splitAt<char>(value, ':');
#endif
}

#if defined(_WIN32)
std::vector<fs::path> splitPackPath(std::wstring_view value) { return splitAt<wchar_t>(value, L';'); }
#endif

std::string displayPath(const fs::path& p) {
#if defined(_WIN32)
    try {
        const std::u8string utf8 = p.u8string();
        return std::string(utf8.begin(), utf8.end());
    } catch (...) {
        return "<a path that is not valid UTF-16>";
    }
#else
    return p.string();
#endif
}

fs::path normalisedDir(const fs::path& dir) {
    fs::path p = dir.lexically_normal();
    if (!p.has_filename() && p.has_parent_path()) p = p.parent_path();
    return p;
}

fs::path canonicalOr(const fs::path& p) {
    std::error_code ec;
    fs::path c = fs::weakly_canonical(p, ec);
    return ec ? p : c;
}

bool isUnder(const fs::path& dir, const fs::path& root) {
    std::error_code ec;
    const fs::path d = fs::weakly_canonical(dir, ec);
    if (ec) return false;
    const fs::path r = fs::weakly_canonical(root, ec);
    if (ec) return false;
    const fs::path rel = d.lexically_relative(r);
    return !rel.empty() && *rel.begin() != ".." && *rel.begin() != ".";
}

std::vector<fs::path> packPathFromEnv() {
    const fs::path value = envPath("RETROPLUG_PACK_PATH");
    if (value.empty()) return {};
#if defined(_WIN32)
    return splitPackPath(std::wstring_view(value.native()));
#else
    return splitPackPath(value.string());
#endif
}

fs::path moduleDir() {
#if defined(_WIN32)
    HMODULE module = nullptr;
    if (!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                            reinterpret_cast<LPCWSTR>(&kModuleAnchor), &module))
        return {};
    std::wstring name(MAX_PATH, L'\0');
    for (;;) {
        const DWORD n = GetModuleFileNameW(module, name.data(), static_cast<DWORD>(name.size()));
        if (n == 0) return {};
        if (n < name.size()) {
            name.resize(n);
            break;
        }
        name.resize(name.size() * 2);  // truncated: a longer path than the buffer
    }
    return fs::path(name).parent_path();
#elif defined(__linux__)
    Dl_info info{};
    link_map* map = nullptr;
    if (dladdr1(&kModuleAnchor, &info, reinterpret_cast<void**>(&map), RTLD_DL_LINKMAP) == 0) return {};
    // The main program's link map has an empty name, and dladdr names it by argv[0], which may be relative or a bare
    // name found on PATH: the kernel's link names the file itself.
    if (map == nullptr || map->l_name == nullptr || map->l_name[0] == '\0') {
        std::error_code ec;
        const fs::path exe = fs::read_symlink("/proc/self/exe", ec);
        return ec ? fs::path{} : exe.parent_path();
    }
    std::error_code ec;
    // The dlopen path may run through a symlink (a plugin linked into ~/.clap): name the real file, as /proc/self/exe
    // does for the main program.
    const fs::path file = fs::canonical(fs::path(map->l_name), ec);
    return ec ? fs::path{} : file.parent_path();
#else
    Dl_info info{};
    if (dladdr(&kModuleAnchor, &info) == 0 || info.dli_fname == nullptr) return {};
    // The real file, symlinks resolved, as the Linux branch names it.
    std::error_code ec;
    const fs::path file = fs::canonical(fs::path(info.dli_fname), ec);
    return ec ? fs::path{} : file.parent_path();
#endif
}

std::vector<fs::path> packsBeside(const fs::path& dir) {
    std::vector<fs::path> out;
    if (dir.empty()) return out;
    for (const fs::path& id : subfolders(dir / "packs"))
        for (const fs::path& version : subfolders(id)) out.push_back(version);
    return out;
}

std::vector<fs::path> bundledPackDirs(const fs::path& binaryDir) {
    if (envPath("RETROPLUG_NO_BUNDLED_PACKS") == fs::path("1")) return {};
    return packsBeside(binaryDir);
}

std::vector<fs::path> bundledPackDirs() { return bundledPackDirs(moduleDir()); }

std::optional<std::string> readTextFile(const fs::path& file, std::string* why) {
    std::ifstream in(file, std::ios::binary);
    if (!in) {
        if (why) *why = "cannot read " + displayPath(file);
        return std::nullopt;
    }
    return std::string((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
}

std::string packFolderId(const fs::path& dir, bool installed) {
    const bool byVersion = dir.has_parent_path() && (installed || isPackVersion(dir.filename().generic_string()));
    return displayPath(byVersion ? dir.parent_path().filename() : dir.filename());
}

}  // namespace rp::host::packs
