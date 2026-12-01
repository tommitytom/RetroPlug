#pragma once

#include <cstdint>
#include <filesystem>
#include <memory>
#include <optional>
#include <string>
#include <vector>

#include <rfl/Bytestring.hpp>

#include "host/rpc/BackendTypes.hpp"

class FileWatcher;

// The fs / config / codec half of the Backend: std::filesystem + miniz + config-dir
// resolution + LSDJ sav authoring. Stateless and thread-free by default - reusable verbatim across
// hosts - UNLESS a host hands it a FileWatcher (enableWatching), which makes drainChangedPaths /
// setWatchedRoms live (the plugin does this, with the shell's NativeFileWatcher; the test host + CLI don't).
class HostRpcService {
public:
    HostRpcService();
    ~HostRpcService();

    // --- filesystem ---
    std::optional<rfl::Bytestring> readFile(std::string path);
    bool writeFile(std::string path, rfl::Bytestring bytes);
    bool writeFileAtomic(std::string path, rfl::Bytestring bytes);
    // Streaming write pair for the CLI WAV renderer (write bytes as they render, no whole-file buffer):
    // appendFile adds to the end (creating the file if absent); writeFileAt overwrites at a byte offset
    // (the file must already exist). Used to write a placeholder WAV header, append PCM, then patch the
    // header's two length fields at offset 0. u32 offset is enough — RIFF caps a WAV at ~4 GiB.
    bool appendFile(std::string path, rfl::Bytestring bytes);
    bool writeFileAt(std::string path, std::uint32_t offset, rfl::Bytestring bytes);
    bool fileExists(std::string path);
    bool rename(std::string from, std::string to);
    // Force `path`'s written contents to the storage device (rp::fsyncPath): a streamed file synced before it is
    // renamed over another cannot be found short or empty there after a power loss. False if it cannot be opened or
    // the flush fails.
    bool syncFile(std::string path);
    std::vector<std::string> listDir(std::string dir);
    bool deleteFile(std::string path);
    // How long ago `path` was written, in milliseconds, or nothing when it is missing or cannot be read. Measured on
    // the file clock itself (file_time_type::clock::now() minus last_write_time): all a caller wants is an age, and
    // C++20's clock_cast between the file clock and the system clock is not implemented the same way by libc++ and
    // MSVC. The UI's startup sweep ages a crashed render's snapshots with it (spec/11).
    std::optional<double> fileAgeMs(std::string path);
    // The native side of the file watcher (spec/02). drainChangedPaths pulls the paths the efsw watcher
    // saw since the last call (empty when watching isn't enabled); setWatchedRoms tells it which ROM
    // files to watch (their parent dirs), recomputed by TS whenever the systems list changes.
    std::vector<std::string> drainChangedPaths();
    bool setWatchedRoms(std::vector<std::string> paths);

    // --- paths / config ---
    std::string canonicalize(std::string path);
    std::optional<rfl::Bytestring> readFilePrefix(std::string path, std::uint32_t length);
    std::string configDir();
    std::string version();  // the app version string (Version.hpp) — surfaced to the UI menu title

    // --- codec (miniz) ---
    rfl::Bytestring zip(std::vector<BackendZipInput> entries);
    std::vector<BackendZipEntry> unzip(rfl::Bytestring bytes);

    // --- codec (lodepng) --- generic PNG encode/decode over RGBA8888, so the TS asset layer (fonts) can
    // round-trip .png files from both the CLI and the plugin UI. pngDecode returns nullopt on any decode
    // failure (not a PNG, unsupported, truncated).
    rfl::Bytestring pngEncode(PngImage image);
    std::optional<PngImage> pngDecode(rfl::Bytestring bytes);

    // Host opt-in: take `watcher` (the host builds the one it wants, over the directory it wants). Idempotent: a
    // second call is ignored, and a null watcher changes nothing. Until one is handed over, drainChangedPaths returns
    // {} and setWatchedRoms answers false, exactly as watching off always did.
    void enableWatching(std::unique_ptr<FileWatcher> watcher);

private:
    // The service owns the watcher a host handed over, and the watcher never calls back into the service (its calls
    // are pull: drainChangedPaths and setWatchedRoms), so no member order here joins a thread. The order that matters
    // is NativeFileWatcher's own, whose efsw member is last.
    std::unique_ptr<FileWatcher> watcher_;  // null unless a host handed one over
};

// The per-OS user config folder (config.json, bindings/), the only implementation of it: RETROPLUG_USER_CONFIG_DIR
// overrides it, which gives every test an isolated real folder. Empty when none resolves. HostRpcService::configDir
// answers it, and an app host's launch reads Settings' Development packs from it (host/packs/ProcessPacks).
std::filesystem::path resolveUserConfigDir();
