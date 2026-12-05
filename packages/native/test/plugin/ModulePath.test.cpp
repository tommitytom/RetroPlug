// The name a session file is evaluated under (host/js/ModulePath.hpp): on Windows its separators are native, so txiki's
// module normalizer, which looks for the folder with strrchr(name, '\\'), finds the file's own folder for `./sibling`.
#include <catch2/catch_test_macros.hpp>

#include <string>

#include "host/js/ModulePath.hpp"

using rp::host::nativeModulePath;

TEST_CASE("forward slashes become backslashes for Windows", "[modulepath]") {
    CHECK(nativeModulePath("test/cli/a.test.js", true) == "test\\cli\\a.test.js");
    CHECK(nativeModulePath("C:/out/test/a.js", true) == "C:\\out\\test\\a.js");
    CHECK(nativeModulePath("a.js", true) == "a.js");
}

TEST_CASE("an already native path is unchanged", "[modulepath]") {
    CHECK(nativeModulePath("test\\cli\\a.js", true) == "test\\cli\\a.js");
    CHECK(nativeModulePath("test\\cli/a.js", true) == "test\\cli\\a.js");
}

TEST_CASE("off Windows the path is left alone", "[modulepath]") {
    CHECK(nativeModulePath("test/cli/a.js", false) == "test/cli/a.js");
}

TEST_CASE("the last separator is the folder boundary txiki looks for", "[modulepath]") {
    const std::string name = nativeModulePath("out/test/a.test.js", true);
    const std::size_t at = name.rfind('\\');
    REQUIRE(at != std::string::npos);
    CHECK(name.substr(0, at) == "out\\test");
    CHECK(name.substr(at + 1) == "a.test.js");
}

TEST_CASE("the platform overload agrees with the flag", "[modulepath]") {
#ifdef _WIN32
    CHECK(nativeModulePath("a/b.js") == "a\\b.js");
#else
    CHECK(nativeModulePath("a/b.js") == "a/b.js");
#endif
}
