// The name a file is evaluated under as a module. txiki's module normalizer converts a relative import's '/' to '\' on
// Windows and then finds the importing module's folder with strrchr(name, '\\') alone, so a module named with forward
// slashes has no folder and its `./sibling.js` resolves against the working directory. A file the launcher evaluates
// by the path it was given (retroplug-cli <file.js>, which `retroplug-cli test` spawns with forward slashes) is
// therefore named with native separators on Windows.
#pragma once

#include <string>
#include <string_view>

namespace rp::host {

/** `path` with its separators made the ones txiki's normalizer splits on: '/' becomes '\' when `windows`, and the path is
 *  returned unchanged otherwise. An already-native path is unchanged either way. */
inline std::string nativeModulePath(std::string_view path, bool windows) {
    std::string out(path);
    if (windows) {
        for (char& c : out) {
            if (c == '/') {
                c = '\\';
            }
        }
    }
    return out;
}

/** `nativeModulePath` for the platform this is built for. */
inline std::string nativeModulePath(std::string_view path) {
#ifdef _WIN32
    return nativeModulePath(path, true);
#else
    return nativeModulePath(path, false);
#endif
}

}  // namespace rp::host
