// pack.json (docs/downloadable-packs-loading-design.md section 1): a manifest parses whole, the staged fixture's
// included, and each malformed member is refused with a reason that names it.
//
// Run via `pnpm test:plugin packs-test` or `build/bin/retroplug-packs-test "[packs-folders]"`.

#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_string.hpp>

#include <filesystem>
#include <fstream>
#include <string>
#include <utility>
#include <vector>

#include "PackTestSupport.hpp"
#include "graph/rp_pack.h"
#include "host/packs/PackManifest.hpp"

using Catch::Matchers::ContainsSubstring;
using namespace rp::host::packs;

namespace {

// A manifest's text with one member's value replaced (or the member dropped, for an empty value).
std::string manifestWith(const std::string& member, const std::string& value) {
    std::string out = "{";
    const std::vector<std::pair<std::string, std::string>> base = {
        {"id", R"("demo")"},
        {"name", R"("Demo")"},
        {"version", R"("1.2.0")"},
        {"apiLevel", std::to_string(RP_API_LEVEL)},
        {"license", R"("MIT")"},
        {"source", R"("https://example.invalid/demo")"},
        {"requires", R"({"packs":[],"platforms":[]})"},
        {"provides", R"({"platforms":[],"nodeTypes":["rp.demo.tone"],"roles":[]})"},
        {"halves", R"({"native":"rp-demo"})"},
    };
    bool first = true;
    for (const auto& [key, v] : base) {
        const std::string& text = key == member ? value : v;
        if (text.empty()) continue;
        out += (first ? "\"" : ",\"") + key + "\":" + text;
        first = false;
    }
    return out + "}";
}

}  // namespace

TEST_CASE("a half's path is printable ASCII and a name Windows can hold", "[packs-folders]") {
    const auto parses = [](const std::string& halves) {
        std::string why;
        return parsePackManifest(manifestWith("halves", halves), &why, std::nullopt).has_value();
    };
    // views is a half of its own (docs/downloadable-packs-m2c-plan.md).
    CHECK(parses(R"({"native":"rp-demo","views":"js/views.js"})"));
    for (const char* bad : {"js/con.js", "js/CON", "js/aux.txt", "js/nul", "js/com1.js", "js/LPT9", "js/app.js.",
                            "js/app.js ", R"(js/app\u0001.js)", R"(js/é.js)", "js/a?.js", "js/a<b.js",
                            "js/a|b.js", "js/a*.js", "js/com0.js", "js/LPT0", "js/con .txt", "js/conin$.js",
                            "js/CONOUT$"}) {
        INFO(bad);
        CHECK_FALSE(parses(std::string(R"({"native":"rp-demo","app":")") + bad + "\"}"));
    }
    CHECK(parses(R"({"native":"rp-demo","app":"js/console.js"})"));  // a prefix of a reserved name is a name
    CHECK(parses(R"({"native":"rp-demo","app":"js/com10.js"})"));
}

TEST_CASE("a pack's node types carry its id", "[packs-manifest]") {
    std::string why;
    const auto provides = [](const std::string& types) {
        return manifestWith("provides", R"({"platforms":[],"nodeTypes":)" + types + R"(,"roles":[]})");
    };
    const std::string tail = ", which does not begin rp.demo. (a pack's node types carry its id)";
    for (const auto& [types, type] : std::vector<std::pair<std::string, std::string>>{
             {R"(["rp.demo.tone","rp.other.x"])", "rp.other.x"},
             {R"(["rp.demo"])", "rp.demo"},
             {R"(["rp.demo."])", "rp.demo."},
             {R"(["rp.demox.a"])", "rp.demox.a"},
             {R"(["demo.tone"])", "demo.tone"}}) {
        INFO(types);
        why.clear();
        CHECK_FALSE(parsePackManifest(provides(types), &why, std::nullopt));
        CHECK_THAT(why, ContainsSubstring("pack.json: provides.nodeTypes names " + type + tail));
    }
    CHECK(parsePackManifest(provides(R"(["rp.demo.tone"])"), &why, std::nullopt).has_value());
    // A malformed list keeps its own refusal, and a pack of another level is refused for its level.
    why.clear();
    CHECK_FALSE(parsePackManifest(provides(R"(["a","a"])"), &why, std::nullopt));
    CHECK_THAT(why, ContainsSubstring("names \"a\" twice"));
    why.clear();
    const std::string newer = R"({"id":"demo","name":"Demo","version":"1.2.0","apiLevel":)" +
                              std::to_string(RP_API_LEVEL + 1) + R"(,"license":"MIT","source":"x",)" +
                              R"("requires":{"packs":[],"platforms":[]},)" +
                              R"("provides":{"platforms":[],"nodeTypes":["rp.other.x"],"roles":[]},)" +
                              R"("halves":{"native":"rp-demo"}})";
    // The level peek answers first: the manifest comes back with its level only, for the caller to refuse by it.
    const auto other = parsePackManifest(newer, &why, RP_API_LEVEL);
    REQUIRE(other.has_value());
    CHECK(other->apiLevel == RP_API_LEVEL + 1);
    CHECK(other->providesNodeTypes.empty());
}

TEST_CASE("pack.json parses whole, and each malformed member or file is refused by name", "[packs-folders]") {
    std::string why;
    const auto good = parsePackManifest(manifestWith("", ""), &why, std::nullopt);
    INFO(why);
    REQUIRE(good);
    CHECK(good->id == "demo");
    CHECK(good->version == "1.2.0");
    CHECK(good->apiLevel == RP_API_LEVEL);
    CHECK(good->nativeHalf() == "rp-demo");
    CHECK(good->providesNodeTypes == std::vector<std::string>{"rp.demo.tone"});

    // The staged fixture's manifest, stamped by cmake/packs.cmake, is one too.
    const auto staged = readPackManifest(rp::host::packs::test::fixture("packfixture"), &why, std::nullopt);
    INFO(why);
    REQUIRE(staged);
    CHECK(staged->apiLevel == RP_API_LEVEL);
    CHECK(staged->nativeHalf() == "rp-packfixture");

    const std::vector<std::pair<std::string, std::string>> refused = {
        {manifestWith("id", ""), "id is required"},
        {manifestWith("id", R"("Demo")"), "is not a pack id"},
        {manifestWith("version", R"("1.2")"), "is not MAJOR.MINOR.PATCH"},
        {manifestWith("version", R"("01.2.0")"), "is not MAJOR.MINOR.PATCH"},
        {manifestWith("apiLevel", ""), "apiLevel is required"},
        {manifestWith("apiLevel", "-1"), "apiLevel is -1, outside 0..4294967295"},
        {manifestWith("apiLevel", "4294967296"), "apiLevel is 4294967296, outside 0..4294967295"},
        {manifestWith("apiLevel", R"("4")"), "not a manifest"},
        {manifestWith("name", ""), "name is required"},
        {manifestWith("source", ""), "source is required"},
        {manifestWith("name", R"("a\u0000b")"), "name holds a control character"},
        {manifestWith("license", R"("a\u001bb")"), "license holds a control character"},
        {manifestWith("source", "\"" + std::string(257, 'x') + "\""), "source is longer than 256 characters"},
        {manifestWith("requires", R"({"packs":["ok"],"platforms":["a b"]})"), "requires.platforms holds"},
        {manifestWith("requires", R"({"pack":["other"]})"), "requires holds \"pack\""},
        {manifestWith("provides", R"({"nodeTypes":["a"],"nodeType":["b"]})"), "provides holds \"nodeType\""},
        {manifestWith("provides", R"({"nodeTypes":["a"],"platforms":["a\"b"]})"), "provides.platforms holds"},
        {manifestWith("provides", R"({"nodeTypes":["a"],"roles":[""]})"), "provides.roles holds"},
        {manifestWith("provides", R"({"nodeTypes":"a"})"), "not a manifest"},
        {manifestWith("id", R"("zzz","id":"demo")"), "the member \"id\" appears twice"},
        {manifestWith("requires", R"({"packs":[],"packs":["x"]})"), "the member \"packs\" appears twice"},
        {manifestWith("name", R"("x","\u006eame":"y")"), "the member \"name\" appears twice"},
        {manifestWith("license", ""), "license is required"},
        {manifestWith("requires", R"({"packs":["demo"]})"), "names the pack itself"},
        {manifestWith("requires", R"({"packs":["Not An Id"]})"), "which is not a pack id"},
        {manifestWith("provides", R"({"nodeTypes":["a","a"]})"), "names \"a\" twice"},
        {manifestWith("provides", R"({"nodeTypes":[]})"), "provides.nodeTypes is empty"},
        {manifestWith("halves", R"({"native":"rp-demo","wasm":"x.wasm"})"), "halves.wasm is no half"},
        {manifestWith("halves", R"({"native":"../rp-demo"})"), "named after its id: rp-demo"},
        {manifestWith("halves", R"({"native":"rp-other"})"), "named after its id: rp-demo"},
        {manifestWith("halves", R"({"native":"rp-demo","app":"../app.js"})"), "not a path inside the pack"},
        {manifestWith("halves", R"({})"), "names no half"},
        {"[1, 2]", "not a manifest"},
    };
    for (const auto& [text, reason] : refused) {
        INFO(text);
        why.clear();
        CHECK_FALSE(parsePackManifest(text, &why, std::nullopt));
        CHECK_THAT(why, ContainsSubstring("pack.json: ") && ContainsSubstring(reason));
    }

    // Nesting is refused before any parse recurses, wherever it sits and however deep: a 100k-level array under an
    // unknown member of requires, or at the top level, must come back as a refusal, not a stack overflow.
    const std::string deep = std::string(100000, '[') + std::string(100000, ']');
    const std::vector<std::string> deepTexts = {manifestWith("requires", R"({"zzz":)" + deep + "}"),
                                                manifestWith("name", deep), "{\"x\":" + deep + "}", deep};
    for (const std::string& text : deepTexts) {
        why.clear();
        CHECK_FALSE(parsePackManifest(text, &why, std::nullopt));
        CHECK_THAT(why, ContainsSubstring("pack.json: nested deeper than 32 levels"));
    }

    // Deep nesting does not switch the duplicate check off: past the limit it is refused whole, within it the repeat
    // after the nesting is still found.
    for (const auto& [levels, reason] : std::vector<std::pair<int, std::string>>{
             {70, "nested deeper than 32 levels"}, {20, "the member \"id\" appears twice"}}) {
        why.clear();
        CHECK_FALSE(parsePackManifest(R"({"x":)" + std::string(levels, '[') + std::string(levels, ']') +
                                          R"(,"id":"zzz","id":"demo"})",
                                      &why, std::nullopt));
        CHECK_THAT(why, ContainsSubstring(reason));
    }

    // A 1 MiB object of distinct keys is refused or parsed, without a quadratic key check.
    {
        std::string wide = "{";
        for (int i = 0; wide.size() < 1000000; ++i) wide += "\"k" + std::to_string(i) + "\":1,";
        wide += "\"id\":\"demo\"}";
        why.clear();
        CHECK_FALSE(parsePackManifest(wide, &why, std::nullopt));
    }

    // A cause from the parser is echoed longer than an input value, and neither is cut inside a UTF-8 sequence.
    why.clear();
    CHECK_FALSE(parsePackManifest(manifestWith("version", "\"" + std::string(63, 'a') + "\xc3\xa9\xc3\xa9\""), &why,
                                  std::nullopt));
    CHECK_THAT(why, ContainsSubstring(std::string(63, 'a') + "..."));

    // Hostile input is echoed escaped and bounded, never raw.
    why.clear();
    CHECK_FALSE(parsePackManifest(manifestWith("version", "\"1\\u001b[31m" + std::string(200, 'z') + "\""), &why,
                                  std::nullopt));
    CHECK(why.find('\x1b') == std::string::npos);
    CHECK(why.size() < 200);
    CHECK_THAT(why, ContainsSubstring("\\x1b"));

    // And it is read only as a bounded regular file.
    rp::host::packs::test::TempDir dir;

    // A directory named pack.json is unreadable, not an empty manifest.
    std::filesystem::create_directory(dir.path() / "pack.json");
    CHECK_FALSE(readPackManifest(dir.path(), &why, std::nullopt));
    CHECK_THAT(why, ContainsSubstring("cannot read"));

    std::filesystem::remove(dir.path() / "pack.json");
    {
        std::ofstream out(dir.path() / "pack.json", std::ios::binary);
        out << manifestWith("", "") << std::string(1024 * 1024 + 1, ' ');
    }
    why.clear();
    CHECK_FALSE(readPackManifest(dir.path(), &why, std::nullopt));
    CHECK_THAT(why, ContainsSubstring("too large"));
}

namespace {

// The good manifest (manifestWith's base, rp.demo.tone declared) with `halves` replaced and a `script` member added
// (none for an empty one).
std::string scriptManifest(const std::string& halves, const std::string& script) {
    std::string m = manifestWith("halves", halves);
    m.pop_back();  // the closing brace
    if (!script.empty()) m += R"(,"script":)" + script;
    return m + "}";
}

std::string refusedFor(const std::string& manifest) {
    std::string why;
    const auto m = parsePackManifest(manifest, &why, std::nullopt);
    return m ? std::string("<parsed>") : why;
}

}  // namespace

TEST_CASE("a script half names its runtime, its heap and its types, each declared", "[packs-folders]") {
    const std::string half = R"({"script":"js/script.js"})";
    const std::string member = R"({"runtime":"js/script.device.js","heapBytes":24576,"nodeTypes":["rp.demo.tone"]})";
    std::string why;
    const auto good = parsePackManifest(scriptManifest(half, member), &why, std::nullopt);
    INFO(why);
    REQUIRE(good);
    REQUIRE(good->script);
    CHECK(good->script->runtime == "js/script.device.js");
    CHECK(good->script->heapBytes == 24576u);
    CHECK(good->script->nodeTypes == std::vector<std::string>{"rp.demo.tone"});
    CHECK(good->halves.at("script") == "js/script.js");

    CHECK_THAT(refusedFor(scriptManifest(half, "")),
               ContainsSubstring("halves.script needs the script member"));
    CHECK_THAT(refusedFor(scriptManifest(R"({"native":"rp-demo"})", member)),
               ContainsSubstring("script is set, and halves names no script half"));
    CHECK_THAT(refusedFor(scriptManifest(half, R"({"heapBytes":24576,"nodeTypes":["rp.demo.tone"]})")),
               ContainsSubstring("script.runtime is required"));
    CHECK_THAT(refusedFor(scriptManifest(half, R"({"runtime":"../x.js","heapBytes":24576,"nodeTypes":["rp.demo.tone"]})")),
               ContainsSubstring("script.runtime is \"../x.js\", which is not a path inside the pack"));
    CHECK_THAT(refusedFor(scriptManifest(half, R"({"runtime":"js/r.js","nodeTypes":["rp.demo.tone"]})")),
               ContainsSubstring("script.heapBytes is required"));
    CHECK_THAT(refusedFor(scriptManifest(half, R"({"runtime":"js/r.js","heapBytes":0,"nodeTypes":["rp.demo.tone"]})")),
               ContainsSubstring("script.heapBytes is 0"));
    CHECK_THAT(refusedFor(scriptManifest(half, R"({"runtime":"js/r.js","heapBytes":24576,"nodeTypes":[]})")),
               ContainsSubstring("script.nodeTypes is empty"));
    CHECK_THAT(refusedFor(scriptManifest(half, R"({"runtime":"js/r.js","heapBytes":24576,"nodeTypes":["rp.demo.other"]})")),
               ContainsSubstring("script.nodeTypes names rp.demo.other, which provides.nodeTypes does not declare"));
    CHECK_THAT(refusedFor(scriptManifest(half, R"({"runtime":"js/r.js","heapBytes":24576,"nodeTypes":["rp.demo.tone"],"heap":1})")),
               ContainsSubstring("script holds \"heap\", which is no member of it"));
}

namespace {

// A manifest declaring two node types (rp.pp.echo, rp.pp.idle) and the role pp, with `halves` and a `protocol`
// member (none for an empty one) as given.
std::string protocolManifest(const std::string& protocol,
                             const std::string& halves = R"({"protocol":"js/protocol.js"})") {
    std::string m = R"({"id":"pp","name":"P","version":"1.0.0","apiLevel":)" + std::to_string(RP_API_LEVEL) +
                    R"(,"license":"MIT","source":"s","provides":{"platforms":[],"nodeTypes":["rp.pp.echo","rp.pp.idle"],)"
                    R"("roles":["pp"]},"halves":)" + halves;
    if (!protocol.empty()) m += R"(,"protocol":)" + protocol;
    return m + "}";
}

}  // namespace

TEST_CASE("pack.json's protocol member: its nodes and roles, held to provides", "[packs-manifest]") {
    const std::string good =
        R"({"nodes":[{"type":"rp.pp.echo","midiIn":"in","writes":[],"midiOut":true},{"type":"rp.pp.idle"}],)"
        R"("roles":{"pp":"rp.pp.echo"}})";
    std::string why;
    const auto m = parsePackManifest(protocolManifest(good), &why, RP_API_LEVEL);
    INFO(why);
    REQUIRE(m);
    REQUIRE(m->protocol);
    CHECK(m->protocol->nodeTypes == std::vector<std::string>{"rp.pp.echo", "rp.pp.idle"});
    CHECK(m->protocol->roles == std::map<std::string, std::string>{{"pp", "rp.pp.echo"}});
    // The nodes as canonical JSON: keys sorted, no space, what the TS loader reads.
    CHECK(m->protocol->nodesJson ==
          R"([{"midiIn":"in","midiOut":true,"type":"rp.pp.echo","writes":[]},{"type":"rp.pp.idle"}])");

    // An integer above INT64_MAX is spelled as JS spells the double, not wrapped negative by the reader.
    const auto big = parsePackManifest(
        protocolManifest(R"({"nodes":[{"type":"rp.pp.echo","big":18446744073709551615}],"roles":{}})"), &why, RP_API_LEVEL);
    INFO(why);
    REQUIRE(big);
    REQUIRE(big->protocol);
    CHECK(big->protocol->nodesJson.find("-1") == std::string::npos);
    CHECK(big->protocol->nodesJson == R"([{"big":18446744073709552000,"type":"rp.pp.echo"}])");

    const auto refused = [](const std::string& json, const std::string& reason) {
        std::string w;
        CHECK_FALSE(parsePackManifest(json, &w, RP_API_LEVEL));
        CHECK(w == "pack.json: " + reason);
    };
    refused(protocolManifest(""), "halves.protocol needs the protocol member (its nodes and roles)");
    refused(protocolManifest(good, R"({"app":"js/app.js"})"), "protocol is set, and halves names no protocol half");
    refused(protocolManifest(R"({"nodes":[],"roles":{}})"),
            "protocol.nodes is empty: a protocol half registers node types");
    refused(protocolManifest(R"({"nodes":[{"midiIn":null}],"roles":{}})"), R"(protocol.nodes[0] has no "type")");
    refused(protocolManifest(R"({"nodes":[{"type":"rp.pp.echo","label":16}],"roles":{}})"),
            "protocol.nodes gives rp.pp.echo a label: a pack's script nodes take their span labels at load");
    refused(protocolManifest(R"({"nodes":[{"type":"rp.pp.echo"},{"type":"rp.pp.echo"}],"roles":{}})"),
            "protocol.nodes names rp.pp.echo twice");
    refused(protocolManifest(R"({"nodes":[{"type":"rp.pp.other"}],"roles":{}})"),
            "protocol.nodes names rp.pp.other, which provides.nodeTypes does not declare");
    refused(protocolManifest(R"({"nodes":[{"type":"rp.pp.echo"}],"roles":{"pp":"rp.pp.gone"}})"),
            "protocol.roles places pp as rp.pp.gone, which protocol.nodes does not declare");
    refused(protocolManifest(R"({"nodes":[{"type":"rp.pp.echo"}],"roles":{"qq":"rp.pp.echo"}})"),
            "protocol.roles names qq, which provides.roles does not declare");
    refused(protocolManifest(R"({"nodes":[{"type":"rp.pp.echo"}],"roles":{},"kinds":{"controllerApps":[]}})"),
            "protocol.kinds: a pack's kind items are its top-level kinds member");
    refused(protocolManifest(R"({"nodes":[{"type":"rp.pp.echo"}],"roles":{},"placer":"js/p.js"})"),
            "protocol holds \"placer\", which is no member of it");
}

namespace {

// A manifest with halves and a `kinds` member (none for an empty one) as given.
std::string kindsManifest(const std::string& kinds, const std::string& halves = R"({"kinds":"js/kinds.js"})") {
    std::string m = R"({"id":"pk","name":"P","version":"1.0.0","apiLevel":)" + std::to_string(RP_API_LEVEL) +
                    R"(,"license":"MIT","source":"s","halves":)" + halves;
    if (!kinds.empty()) m += R"(,"kinds":)" + kinds;
    return m + "}";
}

}  // namespace

TEST_CASE("pack.json's kinds member: each kind's items, held to their half", "[packs-manifest]") {
    const std::string good = R"({"controllerApps":[{"id":"pk-app","syncOverride":{"node":"rp.x.sync"}}]})";
    std::string       why;
    const auto        m = parsePackManifest(kindsManifest(good), &why, RP_API_LEVEL);
    INFO(why);
    REQUIRE(m);
    REQUIRE(m->kinds);
    CHECK(m->kinds->kindsJson == good);
    CHECK(m->kinds->ids == std::map<std::string, std::vector<std::string>>{{"controllerApps", {"pk-app"}}});
    CHECK(m->halves.at("kinds") == "js/kinds.js");

    const auto big = parsePackManifest(kindsManifest(R"({"k":[{"id":"a","big":18446744073709551615}]})"), &why, RP_API_LEVEL);
    INFO(why);
    REQUIRE(big);
    CHECK(big->kinds->kindsJson.find("-1") == std::string::npos);
    CHECK(big->kinds->kindsJson == R"({"k":[{"big":18446744073709552000,"id":"a"}]})");

    const auto refused = [](const std::string& json, const std::string& reason) {
        std::string w;
        CHECK_FALSE(parsePackManifest(json, &w, RP_API_LEVEL));
        CHECK(w == "pack.json: " + reason);
    };
    refused(kindsManifest(""), "halves.kinds needs the kinds member (each kind's items)");
    refused(kindsManifest(good, R"({"app":"js/app.js"})"), "kinds is set, and halves names no kinds half");
    refused(kindsManifest("{}"), "kinds names no kind: a kinds half registers items");
    refused(kindsManifest(R"({"controllerApps":[]})"), "kinds.controllerApps is empty");
    refused(kindsManifest(R"({"controllerApps":[{"syncOverride":{}}]})"), R"(kinds.controllerApps[0] has no "id")");
    refused(kindsManifest(R"({"controllerApps":[{"id":""}]})"), R"(kinds.controllerApps[0] has no "id")");
    refused(kindsManifest(R"({"controllerApps":[{"id":"pk-app"},{"id":"pk-app"}]})"),
            "kinds.controllerApps names pk-app twice");
    refused(kindsManifest(R"({"controllerApps":[7]})"), "kinds.controllerApps[0] is not an object");
    refused(kindsManifest(R"({"":[{"id":"a"}]})"), R"(kinds holds "", which is not a kind name)");
    refused(kindsManifest(R"({"__proto__":[{"id":"a"}]})"), R"(kinds holds "__proto__", which is not a kind name)");
    refused(kindsManifest(R"({"1k":[{"id":"a"}]})"), R"(kinds holds "1k", which is not a kind name)");
    refused(kindsManifest(R"({"controllerApps":[{"id":"a b"}]})"), "kinds.controllerApps[0] has an id that is not an id");
    refused(kindsManifest(R"({"controllerApps":[{"id":"a\u0001b"}]})"),
            "kinds.controllerApps[0] has an id that is not an id");
    refused(kindsManifest(R"({"controllerApps":[{"id":7}]})"), R"(kinds.controllerApps[0] has no "id")");
    refused(kindsManifest(R"({"controllerApps":[{"id":"a","module":"m"}]})"),
            R"(kinds.controllerApps[0] has "module": a pack's item runtimes are its kinds half)");
    {
        std::string w;
        CHECK_FALSE(parsePackManifest(kindsManifest(R"([{"id":"a"}])"), &w, RP_API_LEVEL));
        CHECK_THAT(w, ContainsSubstring("pack.json: "));
    }
    {
        // Both a protocol and a kinds half, each re-read with parseJson.
        const std::string both =
            R"({"id":"pp","name":"P","version":"1.0.0","apiLevel":)" + std::to_string(RP_API_LEVEL) +
            R"(,"license":"MIT","source":"s","provides":{"platforms":[],"nodeTypes":["rp.pp.echo"],"roles":[]},)"
            R"("halves":{"protocol":"js/protocol.js","kinds":"js/kinds.js"},)"
            R"("protocol":{"nodes":[{"type":"rp.pp.echo"}],"roles":{}},"kinds":)" + good + "}";
        std::string w;
        const auto  b = parsePackManifest(both, &w, RP_API_LEVEL);
        INFO(w);
        REQUIRE(b);
        REQUIRE(b->protocol);
        REQUIRE(b->kinds);
        CHECK(b->protocol->nodesJson == R"([{"type":"rp.pp.echo"}])");
        CHECK(b->kinds->kindsJson == good);
    }
    {
        // A kind that is not a list is the reader's own refusal.
        std::string w;
        CHECK_FALSE(parsePackManifest(kindsManifest(R"({"controllerApps":{"id":"a"}})"), &w, RP_API_LEVEL));
        CHECK_THAT(w, ContainsSubstring("pack.json: "));
    }
}

TEST_CASE("pack.json's placer half is a half like the others", "[packs-manifest]") {
    const std::string json = R"({"id":"pl","name":"P","version":"1.0.0","apiLevel":)" + std::to_string(RP_API_LEVEL) +
                             R"(,"license":"MIT","source":"s","halves":{"placer":"js/placer.js"}})";
    std::string why;
    const auto m = parsePackManifest(json, &why, RP_API_LEVEL);
    INFO(why);
    REQUIRE(m);
    CHECK(m->halves.at("placer") == "js/placer.js");
}

TEST_CASE("a node type is one half's", "[packs-manifest]") {
    // script.nodeTypes and protocol.nodes naming one type: two halves would register it.
    const std::string json =
        R"({"id":"pp","name":"P","version":"1.0.0","apiLevel":)" + std::to_string(RP_API_LEVEL) +
        R"(,"license":"MIT","source":"s","provides":{"platforms":[],"nodeTypes":["rp.pp.echo"],"roles":[]},)"
        R"("halves":{"script":"js/script.js","protocol":"js/protocol.js"},)"
        R"("script":{"runtime":"js/script.device.js","heapBytes":24576,"nodeTypes":["rp.pp.echo"]},)"
        R"("protocol":{"nodes":[{"type":"rp.pp.echo"}],"roles":{}}})";
    std::string why;
    CHECK_FALSE(parsePackManifest(json, &why, RP_API_LEVEL));
    CHECK(why == "pack.json: protocol.nodes names rp.pp.echo, which script.nodeTypes names too");
}

namespace {

// A manifest providing the node types rp.in.fx and rp.in.echo and the roles fx and other, with a native half, the
// `inserts` member given (none for an empty one), and an optional protocol member placing fx as rp.in.echo.
std::string insertsManifest(const std::string& inserts, bool protocolRole = false, bool nativeHalf = true) {
    std::string m = R"({"id":"in","name":"I","version":"1.0.0","apiLevel":)" + std::to_string(RP_API_LEVEL) +
                    R"(,"license":"MIT","source":"s","provides":{"platforms":[],"nodeTypes":["rp.in.fx","rp.in.echo"],)"
                    R"("roles":["fx","other"]},"halves":{)";
    m += nativeHalf ? R"("native":"rp-in")" : "";
    if (protocolRole) m += std::string(nativeHalf ? "," : "") + R"("protocol":"js/protocol.js")";
    m += "}";
    if (protocolRole) m += R"(,"protocol":{"nodes":[{"type":"rp.in.echo"}],"roles":{"fx":"rp.in.echo"}})";
    if (!inserts.empty()) m += R"(,"inserts":)" + inserts;
    return m + "}";
}

}  // namespace

TEST_CASE("pack.json's inserts member: a role kind's native effect node, held to provides", "[packs-manifest]") {
    const std::string good = R"({"fx":{"node":"rp.in.fx","input":"in","output":"out","enable":"on","params":["freq"]}})";
    std::string       why;
    const auto        m = parsePackManifest(insertsManifest(good), &why, RP_API_LEVEL);
    INFO(why);
    REQUIRE(m);
    REQUIRE(m->inserts.size() == 1);
    const InsertSpec& spec = m->inserts.at("fx");
    CHECK(spec.node == "rp.in.fx");
    CHECK(spec.input == "in");
    CHECK(spec.output == "out");
    CHECK(spec.enable == "on");
    CHECK(spec.params == std::vector<std::string>{"freq"});

    // enable and params are optional; a pack with no inserts has none.
    const auto bare = parsePackManifest(
        insertsManifest(R"({"fx":{"node":"rp.in.fx","input":"in","output":"out"}})"), &why, RP_API_LEVEL);
    REQUIRE(bare);
    CHECK(bare->inserts.at("fx").enable.empty());
    CHECK(bare->inserts.at("fx").params.empty());
    const auto none = parsePackManifest(insertsManifest(""), &why, RP_API_LEVEL);
    REQUIRE(none);
    CHECK(none->inserts.empty());

    const auto refused = [](const std::string& json, const std::string& reason) {
        std::string w;
        CHECK_FALSE(parsePackManifest(json, &w, RP_API_LEVEL));
        CHECK(w == "pack.json: " + reason);
    };
    const auto one = [](const std::string& body, const std::string& kind = "fx") {
        return R"({")" + kind + R"(":{)" + body + "}}";
    };
    const std::string ports = R"("input":"in","output":"out")";
    refused(insertsManifest("{}"), "inserts names no kind: leave the member out for a pack with none");
    refused(insertsManifest(one(R"("node":"rp.in.fx",)" + ports, "gone")),
            "inserts names gone, which provides.roles does not declare");
    refused(insertsManifest(one(R"("node":"rp.in.other",)" + ports)),
            "inserts.fx names node rp.in.other, which provides.nodeTypes does not declare");
    refused(insertsManifest(one(R"("node":"rp.in.fx",)" + ports), false, false),
            "inserts is set, and halves names no native half: an insert is a node the native half registers");
    refused(insertsManifest(one(R"("node":"rp.in.echo",)" + ports), true),
            "inserts names fx, which protocol.roles places too: a role kind is one node");
    // A node a protocol half defines, under a kind the protocol does not place; and one a script half defines.
    const std::string echo = R"("node":"rp.in.echo",)" + ports;
    refused(insertsManifest(one(echo, "other"), true),
            "inserts.other names node rp.in.echo, which a script or protocol half defines: an insert is a native node");
    std::string script = insertsManifest(one(echo));
    script.pop_back();  // the closing brace
    script += R"(,"script":{"runtime":"js/r.js","heapBytes":24576,"nodeTypes":["rp.in.echo"]}})";
    script.replace(script.find(R"("native":"rp-in")"), 16, R"("native":"rp-in","script":"js/s.js")");
    refused(script, "inserts.fx names node rp.in.echo, which a script or protocol half defines: an insert is a native node");
    refused(insertsManifest(one(R"("input":"in","output":"out")")), R"(inserts.fx has no "node")");
    refused(insertsManifest(one(R"("node":"rp.in.fx","output":"out")")), R"(inserts.fx has no "input")");
    refused(insertsManifest(one(R"("node":"rp.in.fx","input":"in")")), R"(inserts.fx has no "output")");
    refused(insertsManifest(one(R"("node":"rp.in.fx",)" + ports + R"(,"mix":"x")")),
            "inserts.fx holds \"mix\", which is no member of it");
    refused(insertsManifest(one(R"("node":"rp.in.fx",)" + ports + R"(,"enable":"")")),
            "inserts.fx.enable is empty: name a role config field, or leave it out");
    refused(insertsManifest(one(R"("node":"rp.in.fx",)" + ports + R"(,"params":[""])")),
            "inserts.fx.params holds an empty name");
    refused(insertsManifest(one(R"("node":"rp.in.fx",)" + ports + R"(,"params":[1])")),
            "inserts.fx is not an insert: node, input and output are strings, params a list of strings");
}
