// A pack.json's lists cost time in proportion to their length. The file comes from a folder anyone can write and is
// read at every launch, up to 1 MiB of it, so a list checked against a list item by item would stall the launch for
// seconds.
// Each case times one list at a size and at four times it and holds the growth: linear work grows about four times,
// quadratic about sixteen. A ratio, not a time limit, so a slow or loaded machine changes nothing.
//
// Run via `pnpm test:plugin packs-test` or `build/bin/retroplug-packs-test "[packs-scale]"`.

#include <catch2/catch_test_macros.hpp>

#include <algorithm>
#include <chrono>
#include <cstddef>
#include <filesystem>
#include <fstream>
#include <functional>
#include <string>
#include <vector>

#include "PackTestSupport.hpp"
#include "graph/rp_pack.h"
#include "host/packs/PackManifest.hpp"
#include "host/packs/PackTable.hpp"

using namespace rp::host::packs;
using rp::host::packs::test::TempDir;

namespace {

// The quickest of three runs, in ms: what the work costs, less what the machine was doing besides.
double quickest(const std::function<void()>& run) {
    double best = 0;
    for (int i = 0; i < 3; ++i) {
        const auto start = std::chrono::steady_clock::now();
        run();
        const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
        best = i == 0 ? ms : std::min(best, ms);
    }
    return best;
}

// The manifest `make` gives for `n` items parses, and four times the items cost under ten times as much.
void checkGrowth(std::size_t n, const std::function<std::string(std::size_t)>& make) {
    const auto time = [&](std::size_t count) {
        const std::string json = make(count);
        std::string why;
        bool parsed = false;
        const double ms = quickest([&] { parsed = parsePackManifest(json, &why, RP_API_LEVEL).has_value(); });
        INFO(why);
        REQUIRE(parsed);
        return ms;
    };
    const double small = time(n);
    const double large = time(4 * n);
    INFO(n << " items: " << small << " ms, " << 4 * n << " items: " << large << " ms");
    CHECK(large < 10 * small + 20);
}

std::string quoted(const std::string& s) { return "\"" + s + "\""; }
std::string name(std::size_t i) { return "k" + std::to_string(i); }
std::string type(std::size_t i) { return "rp.demo." + name(i); }

// `item(0)` to `item(n - 1)`, comma separated.
std::string list(std::size_t n, const std::function<std::string(std::size_t)>& item) {
    std::string out;
    for (std::size_t i = 0; i < n; ++i) out += (i ? "," : "") + item(i);
    return out;
}

// A manifest holding `parts` and then `members`.
std::string manifest(const std::string& parts, const std::string& members) {
    return "{\"id\":\"demo\",\"name\":\"n\",\"version\":\"1.0.0\",\"apiLevel\":" + std::to_string(RP_API_LEVEL) +
           ",\"license\":\"MIT\",\"source\":\"s\",\"parts\":{" + parts + "}," + members + "}";
}

const std::string kApp = R"("app":"a.js")";
const std::string kNative = R"("native":"rp-demo")";
const std::string kScript = R"("script":"s.js")";
const std::string kProtocol = R"("protocol":"p.js")";
const std::string kKinds = R"("kinds":"k.js")";

std::string types(std::size_t n) { return list(n, [](std::size_t i) { return quoted(type(i)); }); }
std::string names(std::size_t n) { return list(n, [](std::size_t i) { return quoted(name(i)); }); }
std::string nodes(std::size_t n) {
    return list(n, [](std::size_t i) { return "{\"type\":" + quoted(type(i)) + "}"; });
}

// A pack folder `id` with an app part, its requires and provides.platforms as given.
std::filesystem::path pack(const TempDir& tmp, const std::string& id, const std::string& needs,
                           const std::string& platforms) {
    const auto dir = tmp.path() / id;
    std::filesystem::create_directories(dir / "js");
    std::ofstream(dir / "js" / "app.js") << "export default {};\n";
    std::ofstream(dir / "pack.json")
        << "{\"id\":\"" << id << "\",\"name\":\"n\",\"version\":\"1.0.0\",\"apiLevel\":" << RP_API_LEVEL
        << ",\"license\":\"MIT\",\"source\":\"s\",\"parts\":{\"app\":\"js/app.js\"},\"requires\":{" << needs
        << "},\"provides\":{\"platforms\":[" << platforms << "]}}";
    return dir;
}

// Loading what `make` writes for `n` items loads `loads` packs, and four times the items cost under ten times as much.
void checkLaunchGrowth(std::size_t n, std::size_t loads,
                       const std::function<std::vector<std::filesystem::path>(const TempDir&, std::size_t)>& make) {
    const auto time = [&](std::size_t count) {
        TempDir tmp;
        std::vector<PackCandidate> candidates;
        for (const auto& dir : make(tmp, count)) candidates.push_back(PackCandidate{dir});
        std::size_t loaded = 0;
        const double ms = quickest([&] {
            PackTable table;
            loaded = table.loadAll(candidates).loaded.size();
        });
        REQUIRE(loaded == loads);
        return ms;
    };
    const double small = time(n);
    const double large = time(4 * n);
    INFO(n << " items: " << small << " ms, " << 4 * n << " items: " << large << " ms");
    CHECK(large < 10 * small + 20);
}

}  // namespace

TEST_CASE("a long list of names costs time in proportion to its length", "[packs-scale]") {
    checkGrowth(8000, [](std::size_t n) {
        return manifest(kApp, "\"requires\":{\"packs\":[" + names(n) + "]}");
    });
    checkGrowth(8000, [](std::size_t n) {
        return manifest(kApp, "\"requires\":{\"platforms\":[" + names(n) + "]}");
    });
}

TEST_CASE("script.nodeTypes costs time in proportion to its length", "[packs-scale]") {
    checkGrowth(5000, [](std::size_t n) {
        // Listed last to first, so each is far down provides.nodeTypes.
        const std::string reversed = list(n, [n](std::size_t i) { return quoted(type(n - 1 - i)); });
        return manifest(kScript, "\"provides\":{\"nodeTypes\":[" + types(n) +
                                     "]},\"script\":{\"runtime\":\"r\",\"heapBytes\":1,\"nodeTypes\":[" + reversed +
                                     "]}");
    });
}

TEST_CASE("protocol.nodes and protocol.roles cost time in proportion to their length", "[packs-scale]") {
    checkGrowth(5000, [](std::size_t n) {
        return manifest(kProtocol, "\"provides\":{\"nodeTypes\":[" + types(n) + "]},\"protocol\":{\"nodes\":[" +
                                       nodes(n) + "]}");
    });
    checkGrowth(3000, [](std::size_t n) {
        const std::string roles =
            list(n, [n](std::size_t i) { return quoted(name(i)) + ":" + quoted(type(n - 1)); });
        return manifest(kProtocol, "\"provides\":{\"nodeTypes\":[" + types(n) + "],\"roles\":[" + names(n) +
                                       "]},\"protocol\":{\"nodes\":[" + nodes(n) + "],\"roles\":{" + roles + "}}");
    });
}

TEST_CASE("inserts cost time in proportion to their number", "[packs-scale]") {
    checkGrowth(3000, [](std::size_t n) {
        const std::string inserts = list(n, [n](std::size_t i) {
            return quoted(name(i)) + ":{\"node\":" + quoted(type(n - 1)) + R"(,"input":"i","output":"o"})";
        });
        return manifest(kNative, "\"provides\":{\"nodeTypes\":[" + types(n) + "],\"roles\":[" + names(n) +
                                     "]},\"inserts\":{" + inserts + "}");
    });
}

// The protocol and kinds members are read a second time, by the graph's parseJson, which holds the whole manifest.
TEST_CASE("an object of many members costs time in proportion to their number", "[packs-scale]") {
    checkGrowth(20000, [](std::size_t n) {
        const std::string data = list(n, [](std::size_t i) { return quoted(name(i)) + ":1"; });
        return manifest(kKinds, "\"kinds\":{\"k\":[{\"id\":\"a\"," + data + "}]}");
    });
}

// PackTable::loadAll searches what is left for a requires cycle, and holds a pack back while another provides a
// platform it requires.
TEST_CASE("a launch orders packs in time proportional to their lists", "[packs-scale]") {
    checkLaunchGrowth(10000, 0, [](const TempDir& tmp, std::size_t n) {
        return std::vector{pack(tmp, "demo", "\"packs\":[" + names(n) + "]", "")};
    });
    checkLaunchGrowth(10000, 2, [](const TempDir& tmp, std::size_t n) {
        const std::string other = list(n, [](std::size_t i) { return quoted("z" + name(i)); });
        return std::vector{pack(tmp, "needs", "\"platforms\":[" + names(n) + "]", ""),
                           pack(tmp, "gives", "", other)};
    });
}
