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
#include <functional>
#include <string>

#include "graph/rp_pack.h"
#include "host/packs/PackManifest.hpp"

using namespace rp::host::packs;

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

const std::string kKinds = R"("kinds":"k.js")";

}  // namespace

// The protocol and kinds members are read a second time, by the graph's parseJson, which holds the whole manifest.
TEST_CASE("an object of many members costs time in proportion to their number", "[packs-scale]") {
    checkGrowth(20000, [](std::size_t n) {
        const std::string data = list(n, [](std::size_t i) { return quoted(name(i)) + ":1"; });
        return manifest(kKinds, "\"kinds\":{\"k\":[{\"id\":\"a\"," + data + "}]}");
    });
}
