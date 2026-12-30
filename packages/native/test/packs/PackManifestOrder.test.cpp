// parsePackManifest's refusals, each held to its whole message, and which one a manifest with two faults gets: the
// checks run in one order, and the first fault in it is the one reported.
//
// Run via `pnpm test:plugin packs-test` or `build/bin/retroplug-packs-test "[packs-manifest]"`.

#include <catch2/catch_test_macros.hpp>

#include <string>
#include <utility>
#include <vector>

#include "graph/rp_pack.h"
#include "host/packs/PackManifest.hpp"

using namespace rp::host::packs;

namespace {

using Members = std::vector<std::pair<std::string, std::string>>;

// A good manifest (id demo, two node types, the roles fx and pp, a native part) with `changes` applied in order: a
// member the base has is replaced in place (dropped, for an empty value), any other is appended.
std::string manifest(const Members& changes = {}) {
    Members members = {
        {"id", R"("demo")"},
        {"name", R"("Demo")"},
        {"version", R"("1.2.0")"},
        {"apiLevel", std::to_string(RP_API_LEVEL)},
        {"license", R"("MIT")"},
        {"source", R"("s")"},
        {"requires", ""},
        {"provides", R"({"nodeTypes":["rp.demo.tone","rp.demo.fx"],"roles":["fx","pp"]})"},
        {"parts", R"({"native":"rp-demo"})"},
    };
    for (const auto& [key, value] : changes) {
        bool found = false;
        for (auto& member : members)
            if (member.first == key) member.second = value, found = true;
        if (!found) members.emplace_back(key, value);
    }
    std::string out = "{";
    for (const auto& [key, value] : members)
        if (!value.empty()) out += (out.size() > 1 ? ",\"" : "\"") + key + "\":" + value;
    return out + "}";
}

std::string answer(const std::string& json) {
    std::string why;
    return parsePackManifest(json, &why, RP_API_LEVEL) ? std::string("<parsed>") : why;
}

struct Case {
    std::string json;
    std::string message;  // without the "pack.json: " every refusal starts with
};

void checkAll(const std::vector<Case>& cases) {
    for (const auto& c : cases) {
        INFO(c.json);
        CHECK(answer(c.json) == "pack.json: " + c.message);
    }
}

const std::string kDeep = std::string(40, '[') + std::string(40, ']');
const std::string kScriptPart = R"({"native":"rp-demo","script":"js/s.js"})";
const std::string kProtocolPart = R"({"native":"rp-demo","protocol":"js/p.js"})";
const std::string kKindsPart = R"({"native":"rp-demo","kinds":"js/k.js"})";

// A manifest with a script part and this script member.
std::string script(const std::string& member, const Members& more = {}) {
    Members changes = {{"parts", kScriptPart}, {"script", member}};
    changes.insert(changes.end(), more.begin(), more.end());
    return manifest(changes);
}
std::string protocol(const std::string& member, const Members& more = {}) {
    Members changes = {{"parts", kProtocolPart}, {"protocol", member}};
    changes.insert(changes.end(), more.begin(), more.end());
    return manifest(changes);
}
std::string kinds(const std::string& member, const Members& more = {}) {
    Members changes = {{"parts", kKindsPart}, {"kinds", member}};
    changes.insert(changes.end(), more.begin(), more.end());
    return manifest(changes);
}
std::string inserts(const std::string& member, const Members& more = {}) {
    Members changes = {{"inserts", member}};
    changes.insert(changes.end(), more.begin(), more.end());
    return manifest(changes);
}

const std::string kGoodScript = R"({"runtime":"js/r.js","heapBytes":1,"nodeTypes":["rp.demo.tone"]})";
const std::string kGoodProtocol = R"({"nodes":[{"type":"rp.demo.tone"}]})";
const std::string kPorts = R"("input":"in","output":"out")";
const std::string kFx = R"("node":"rp.demo.fx",)" + kPorts;

std::string notPackId(const std::string& id) {
    return "id \"" + id + "\" is not a pack id (lowercase letters, digits and '-', starting with a letter)";
}
std::string outsideDemo(const std::string& type) {
    return "provides.nodeTypes names " + type + ", which does not begin rp.demo. (a pack's node types carry its id)";
}

const std::string kTooDeep = "nested deeper than 32 levels";
const std::string kNoScriptMember = "parts.script needs the script member (its runtime, heapBytes and nodeTypes)";
const std::string kNoProtocolMember = "parts.protocol needs the protocol member (its nodes and roles)";
const std::string kNoKindsMember = "parts.kinds needs the kinds member (each kind's items)";
const std::string kNoNodes = "protocol.nodes is empty: a protocol part registers node types";
const std::string kNoKinds = "kinds names no kind: a kinds part registers items";
const std::string kNoInserts = "inserts names no kind: leave the member out for a pack with none";
const std::string kNoNative = "inserts is set, and parts names no native part: an insert is a node the native part registers";
const std::string kNotInsert = "inserts.fx is not an insert: node, input and output are strings, params a list of strings";
const std::string kNoPart = "parts names no part: the pack would load nothing";
const std::string kNoTypes = "parts.native is set but provides.nodeTypes is empty: a native part registers node types";

}  // namespace

TEST_CASE("every refusal of a manifest is this message", "[packs-manifest]") {
    CHECK(answer(manifest()) == "<parsed>");
    CHECK(answer(script(kGoodScript)) == "<parsed>");
    CHECK(answer(protocol(kGoodProtocol)) == "<parsed>");
    CHECK(answer(inserts(R"({"fx":{)" + kFx + "}}")) == "<parsed>");

    checkAll({
        {manifest({{"extra", kDeep}}), kTooDeep},
        {manifest({{"extra", R"({"a":1,"a":2})"}}), "the member \"a\" appears twice in one object"},

        {manifest({{"id", ""}}), "id is required (a non-empty string)"},
        {manifest({{"name", R"("")"}}), "name is required (a non-empty string)"},
        {manifest({{"version", ""}}), "version is required (a non-empty string)"},
        {manifest({{"license", ""}}), "license is required (a non-empty string)"},
        {manifest({{"source", ""}}), "source is required (a non-empty string)"},
        {manifest({{"name", R"("a\u0007")"}}), "name holds a control character"},
        {manifest({{"license", R"("a\u007f")"}}), "license holds a control character"},
        {manifest({{"source", "\"" + std::string(257, 'x') + "\""}}), "source is longer than 256 characters"},
        {manifest({{"id", R"("Demo")"}}), notPackId("Demo")},
        {manifest({{"version", R"("1")"}}), "version \"1\" is not MAJOR.MINOR.PATCH"},
        {manifest({{"apiLevel", ""}}), "apiLevel is required (a whole number)"},
        {manifest({{"apiLevel", "-2"}}), "apiLevel is -2, outside 0..4294967295"},

        {manifest({{"requires", R"({"pack":[]})"}}), "requires holds \"pack\", which is no member of it"},
        {manifest({{"requires", R"({"packs":["A"]})"}}), "requires.packs holds \"A\", which is not a pack id"},
        {manifest({{"requires", R"({"packs":["a","a"]})"}}), "requires.packs names \"a\" twice"},
        {manifest({{"requires", R"({"platforms":["a b"]})"}}), "requires.platforms holds \"a b\", which is not an id"},
        {manifest({{"requires", R"({"platforms":["p","p"]})"}}), "requires.platforms names \"p\" twice"},
        {manifest({{"requires", R"({"packs":["demo"]})"}}), "requires.packs names the pack itself"},

        {manifest({{"provides", R"({"role":[]})"}}), "provides holds \"role\", which is no member of it"},
        {manifest({{"provides", R"({"platforms":[""]})"}}), "provides.platforms holds \"\", which is not an id"},
        {manifest({{"provides", R"({"nodeTypes":["a","a"]})"}}), "provides.nodeTypes names \"a\" twice"},
        {manifest({{"provides", R"({"roles":["a b"]})"}}), "provides.roles holds \"a b\", which is not an id"},
        {manifest({{"provides", R"({"nodeTypes":["x.y"]})"}}), outsideDemo("x.y")},

        {manifest({{"parts", R"({"wasm":"w"})"}}), "parts.wasm is no part this RetroPlug loads"},
        {manifest({{"parts", R"({"native":"rp-x"})"}}),
         "parts.native is \"rp-x\", and a pack's library is named after its id: rp-demo"},
        {manifest({{"parts", R"({"app":"../a"})"}}), "parts.app is \"../a\", which is not a path inside the pack"},

        {manifest({{"script", kGoodScript}}), "script is set, and parts names no script part"},
        {script(R"({"heap":1})"), "script holds \"heap\", which is no member of it"},
        {script("{}"), "script.runtime is required (the device runtime's file)"},
        {script(R"({"runtime":""})"), "script.runtime is required (the device runtime's file)"},
        {script(R"({"runtime":"/r"})"), "script.runtime is \"/r\", which is not a path inside the pack"},
        {script(R"({"runtime":"r"})"), "script.heapBytes is required (the box's context, in bytes)"},
        {script(R"({"runtime":"r","heapBytes":262145})"), "script.heapBytes is 262145, outside 1..262144"},
        {script(R"({"runtime":"r","heapBytes":1,"nodeTypes":["a b"]})"),
         "script.nodeTypes holds \"a b\", which is not an id"},
        {script(R"({"runtime":"r","heapBytes":1,"nodeTypes":["a","a"]})"), "script.nodeTypes names \"a\" twice"},
        {script(R"({"runtime":"r","heapBytes":1})"), "script.nodeTypes is empty: a script part registers node types"},
        {script(R"({"runtime":"r","heapBytes":1,"nodeTypes":["rp.demo.no"]})"),
         "script.nodeTypes names rp.demo.no, which provides.nodeTypes does not declare"},
        {manifest({{"parts", kScriptPart}}), kNoScriptMember},

        {manifest({{"protocol", kGoodProtocol}}), "protocol is set, and parts names no protocol part"},
        {protocol(R"({"kinds":{}})"), "protocol.kinds: a pack's kind items are its top-level kinds member"},
        {protocol(R"({"placer":"p"})"), "protocol holds \"placer\", which is no member of it"},
        {protocol("{}"), kNoNodes},
        {protocol(R"({"nodes":[]})"), kNoNodes},
        {protocol(R"({"nodes":[7]})"), "protocol.nodes[0] has no \"type\""},
        {protocol(R"({"nodes":[{"type":"rp.demo.tone"},{"type":""}]})"), "protocol.nodes[1] has no \"type\""},
        {protocol(R"({"nodes":[{"type":"rp.demo.tone","label":1}]})"),
         "protocol.nodes gives rp.demo.tone a label: a pack's script nodes take their span labels at load"},
        {protocol(R"({"nodes":[{"type":"rp.demo.tone"},{"type":"rp.demo.tone"}]})"),
         "protocol.nodes names rp.demo.tone twice"},
        {protocol(R"({"nodes":[{"type":"rp.demo.no"}]})"),
         "protocol.nodes names rp.demo.no, which provides.nodeTypes does not declare"},
        {manifest({{"parts", R"({"script":"s","protocol":"p"})"}, {"script", kGoodScript}, {"protocol", kGoodProtocol}}),
         "protocol.nodes names rp.demo.tone, which script.nodeTypes names too"},
        {protocol(R"({"nodes":[{"type":"rp.demo.tone"}],"roles":{"qq":"rp.demo.tone"}})"),
         "protocol.roles names qq, which provides.roles does not declare"},
        {protocol(R"({"nodes":[{"type":"rp.demo.tone"}],"roles":{"pp":"rp.demo.fx"}})"),
         "protocol.roles places pp as rp.demo.fx, which protocol.nodes does not declare"},
        {manifest({{"parts", kProtocolPart}}), kNoProtocolMember},

        {manifest({{"kinds", R"({"k":[{"id":"a"}]})"}}), "kinds is set, and parts names no kinds part"},
        {kinds("{}"), kNoKinds},
        {kinds(R"({"a-b":[]})"), "kinds holds \"a-b\", which is not a kind name"},
        {kinds(R"({"k":[]})"), "kinds.k is empty"},
        {kinds(R"({"k":["a"]})"), "kinds.k[0] is not an object"},
        {kinds(R"({"k":[{"id":1}]})"), "kinds.k[0] has no \"id\""},
        {kinds(R"({"k":[{}]})"), "kinds.k[0] has no \"id\""},
        {kinds(R"({"k":[{"id":"a b"}]})"), "kinds.k[0] has an id that is not an id"},
        {kinds(R"({"k":[{"id":"a","module":1}]})"), "kinds.k[0] has \"module\": a pack's item runtimes are its kinds part"},
        {kinds(R"({"k":[{"id":"a"},{"id":"a"}]})"), "kinds.k names a twice"},
        {manifest({{"parts", kKindsPart}}), kNoKindsMember},

        {inserts("{}"), kNoInserts},
        {inserts(R"({"fx":{}})", {{"parts", R"({"app":"a"})"}}), kNoNative},
        {inserts(R"({"zz":{}})"), "inserts names zz, which provides.roles does not declare"},
        {protocol(R"({"nodes":[{"type":"rp.demo.tone"}],"roles":{"fx":"rp.demo.tone"}})", {{"inserts", R"({"fx":{}})"}}),
         "inserts names fx, which protocol.roles places too: a role kind is one node"},
        {inserts(R"({"fx":7})"), kNotInsert},
        {inserts(R"({"fx":{"mix":1}})"), "inserts.fx holds \"mix\", which is no member of it"},
        {inserts(R"({"fx":{}})"), "inserts.fx has no \"node\""},
        {inserts(R"({"fx":{"node":"n"}})"), "inserts.fx has no \"input\""},
        {inserts(R"({"fx":{"node":"n","input":"i","output":""}})"), "inserts.fx has no \"output\""},
        {inserts(R"({"fx":{)" + kFx + R"(,"enable":""}})"),
         "inserts.fx.enable is empty: name a role config field, or leave it out"},
        {inserts(R"({"fx":{"node":"rp.demo.no",)" + kPorts + "}}"),
         "inserts.fx names node rp.demo.no, which provides.nodeTypes does not declare"},
        {protocol(kGoodProtocol, {{"inserts", R"({"fx":{"node":"rp.demo.tone",)" + kPorts + "}}"}}),
         "inserts.fx names node rp.demo.tone, which a script or protocol part defines: an insert is a native node"},
        {script(kGoodScript, {{"inserts", R"({"fx":{"node":"rp.demo.tone",)" + kPorts + "}}"}}),
         "inserts.fx names node rp.demo.tone, which a script or protocol part defines: an insert is a native node"},
        {inserts(R"({"fx":{)" + kFx + R"(,"params":["a",""]}})"), "inserts.fx.params holds an empty name"},

        {manifest({{"parts", ""}}), kNoPart},
        {manifest({{"provides", ""}}), kNoTypes},
    });

    // The reader's own refusal, whose cause is the JSON library's text.
    CHECK(answer(manifest({{"name", "7"}})).rfind("pack.json: not a manifest: ", 0) == 0);
}

TEST_CASE("of two faults in a manifest, the earlier check's is reported", "[packs-manifest]") {
    const std::string otherLevel = std::to_string(RP_API_LEVEL + 1);

    checkAll({
        // The scan of the text comes first, and reports whichever of its two it reaches first.
        {manifest({{"x", kDeep}, {"y", R"({"a":1,"a":2})"}}), kTooDeep},
        {manifest({{"x", R"({"a":1,"a":2})"}, {"y", kDeep}}), "the member \"a\" appears twice in one object"},
        {manifest({{"apiLevel", otherLevel}, {"x", kDeep}}), kTooDeep},
    });

    // A pack of another level is judged by its id and level alone, before the rest of it is read.
    for (const std::string& json : {manifest({{"apiLevel", otherLevel}, {"name", "7"}}),
                                    manifest({{"apiLevel", otherLevel}, {"name", ""}, {"parts", ""}})}) {
        INFO(json);
        std::string why;
        const auto  other = parsePackManifest(json, &why, RP_API_LEVEL);
        REQUIRE(other);
        CHECK(other->id == "demo");
        CHECK(other->apiLevel == RP_API_LEVEL + 1);
        CHECK(other->name.empty());
    }
    // Without an id of the right form or a level in range it is read as any other.
    checkAll({
        {manifest({{"apiLevel", otherLevel}, {"id", R"("Demo")"}}), notPackId("Demo")},
        {manifest({{"apiLevel", "-1"}, {"name", ""}}), "name is required (a non-empty string)"},
    });

    CHECK(answer(manifest({{"id", ""}, {"apiLevel", R"("x")"}})).rfind("pack.json: not a manifest: ", 0) == 0);

    checkAll({
        // Identity: every required text, then their characters, then the id, version and level.
        {manifest({{"id", ""}, {"name", ""}}), "id is required (a non-empty string)"},
        {manifest({{"name", ""}, {"version", ""}}), "name is required (a non-empty string)"},
        {manifest({{"version", ""}, {"license", ""}}), "version is required (a non-empty string)"},
        {manifest({{"license", ""}, {"source", ""}}), "license is required (a non-empty string)"},
        {manifest({{"name", R"("\u0001")"}, {"source", ""}}), "source is required (a non-empty string)"},
        {manifest({{"name", R"("\u0001")"}, {"license", R"("\u0001")"}}), "name holds a control character"},
        {manifest({{"license", R"("\u0001")"}, {"source", R"("\u0001")"}}), "license holds a control character"},
        {manifest({{"source", R"("\u0001")"}, {"id", R"("Demo")"}}), "source holds a control character"},
        {manifest({{"id", R"("Demo")"}, {"version", R"("1")"}}), notPackId("Demo")},
        {manifest({{"version", R"("1")"}, {"apiLevel", ""}}), "version \"1\" is not MAJOR.MINOR.PATCH"},
        {manifest({{"apiLevel", ""}, {"requires", R"({"x":1})"}}), "apiLevel is required (a whole number)"},
        {manifest({{"apiLevel", "-1"}, {"requires", R"({"x":1})"}}), "apiLevel is -1, outside 0..4294967295"},

        // requires: its members, the two lists, then the pack itself.
        {manifest({{"requires", R"({"packs":["A"],"x":1})"}}), "requires holds \"x\", which is no member of it"},
        {manifest({{"requires", R"({"platforms":["a b"],"packs":["A"]})"}}),
         "requires.packs holds \"A\", which is not a pack id"},
        {manifest({{"requires", R"({"packs":["a","a","B"]})"}}), "requires.packs names \"a\" twice"},
        {manifest({{"requires", R"({"packs":["demo"],"platforms":["a b"]})"}}),
         "requires.platforms holds \"a b\", which is not an id"},
        {manifest({{"requires", R"({"packs":["demo"]})"}, {"provides", R"({"x":1})"}}),
         "requires.packs names the pack itself"},

        // provides: its members, the three lists, then the node types' prefix.
        {manifest({{"provides", R"({"platforms":[""],"x":1})"}}), "provides holds \"x\", which is no member of it"},
        {manifest({{"provides", R"({"nodeTypes":["a","a"],"platforms":[""]})"}}),
         "provides.platforms holds \"\", which is not an id"},
        {manifest({{"provides", R"({"roles":[""],"nodeTypes":["a","a"]})"}}), "provides.nodeTypes names \"a\" twice"},
        {manifest({{"provides", R"({"nodeTypes":["x.y"],"roles":[""]})"}}), "provides.roles holds \"\", which is not an id"},
        {manifest({{"provides", R"({"nodeTypes":["x.y"]})"}, {"parts", R"({"wasm":"w"})"}}), outsideDemo("x.y")},

        // parts: by kind, in the kinds' alphabetical order.
        {manifest({{"parts", R"({"wasm":"w","app":"../a"})"}}), "parts.app is \"../a\", which is not a path inside the pack"},
        {manifest({{"parts", R"({"native":"rp-x","abc":"w"})"}}), "parts.abc is no part this RetroPlug loads"},
        {manifest({{"parts", R"({"wasm":"w"})"}, {"script", kGoodScript}}), "parts.wasm is no part this RetroPlug loads"},

        // script.
        {manifest({{"script", R"({"x":1})"}}), "script is set, and parts names no script part"},
        {script(R"({"x":1})"), "script holds \"x\", which is no member of it"},
        {script(R"({"heapBytes":0})"), "script.runtime is required (the device runtime's file)"},
        {script(R"({"runtime":"/r"})"), "script.runtime is \"/r\", which is not a path inside the pack"},
        {script(R"({"runtime":"r","nodeTypes":["a b"]})"), "script.heapBytes is required (the box's context, in bytes)"},
        {script(R"({"runtime":"r","heapBytes":0,"nodeTypes":["a b"]})"), "script.heapBytes is 0, outside 1..262144"},
        {script(R"({"runtime":"r","heapBytes":1,"nodeTypes":["rp.demo.no","a b"]})"),
         "script.nodeTypes holds \"a b\", which is not an id"},
        {script("{}", {{"protocol", kGoodProtocol}}), "script.runtime is required (the device runtime's file)"},
        {manifest({{"parts", kScriptPart}, {"protocol", kGoodProtocol}}), kNoScriptMember},

        // protocol: its members, then each node in turn, then the roles.
        {manifest({{"protocol", R"({"x":1})"}}), "protocol is set, and parts names no protocol part"},
        {protocol(R"({"x":1,"nodes":[]})"), "protocol holds \"x\", which is no member of it"},
        {protocol(R"({"x":1,"kinds":1})"), "protocol holds \"x\", which is no member of it"},
        {protocol(R"({"kinds":1,"x":1})"), "protocol.kinds: a pack's kind items are its top-level kinds member"},
        {protocol(R"({"nodes":[],"roles":{"qq":"n"}})"), kNoNodes},
        {protocol(R"({"nodes":[{"label":1}]})"), "protocol.nodes[0] has no \"type\""},
        {protocol(R"({"nodes":[{"type":"rp.demo.no","label":1}]})"),
         "protocol.nodes gives rp.demo.no a label: a pack's script nodes take their span labels at load"},
        {protocol(R"({"nodes":[{"type":"rp.demo.tone"},{"type":"rp.demo.tone","label":1}]})"),
         "protocol.nodes gives rp.demo.tone a label: a pack's script nodes take their span labels at load"},
        {protocol(R"({"nodes":[{"type":"rp.demo.no"},{"type":"rp.demo.no"}]})"),
         "protocol.nodes names rp.demo.no, which provides.nodeTypes does not declare"},
        {protocol(R"({"nodes":[{"type":"rp.demo.no"},{}]})"),
         "protocol.nodes names rp.demo.no, which provides.nodeTypes does not declare"},
        {protocol(R"({"nodes":[{"type":"rp.demo.no"}],"roles":{"qq":"n"}})"),
         "protocol.nodes names rp.demo.no, which provides.nodeTypes does not declare"},
        {protocol(R"({"nodes":[{"type":"rp.demo.tone"}],"roles":{"qq":"n"}})"),
         "protocol.roles names qq, which provides.roles does not declare"},
        {protocol(R"({"nodes":[{"type":"rp.demo.tone"}],"roles":{"pp":"n","fx":"m"}})"),
         "protocol.roles places fx as m, which protocol.nodes does not declare"},
        {protocol("{}", {{"kinds", "{}"}}), kNoNodes},
        {manifest({{"parts", kProtocolPart}, {"kinds", "{}"}}), kNoProtocolMember},

        // kinds: each kind in the kinds' alphabetical order, each item in turn.
        {manifest({{"kinds", "{}"}}), "kinds is set, and parts names no kinds part"},
        {kinds(R"({"z":[],"a-b":[]})"), "kinds holds \"a-b\", which is not a kind name"},
        {kinds(R"({"b":[],"a":[{}]})"), "kinds.a[0] has no \"id\""},
        {kinds(R"({"k":[{"module":1}]})"), "kinds.k[0] has no \"id\""},
        {kinds(R"({"k":[{"id":"a b","module":1}]})"), "kinds.k[0] has an id that is not an id"},
        {kinds(R"({"k":[{"id":"a"},{"id":"a","module":1}]})"),
         "kinds.k[1] has \"module\": a pack's item runtimes are its kinds part"},
        {kinds(R"({"k":[{"id":"a"},{"id":"a"},{}]})"), "kinds.k names a twice"},
        {kinds("{}", {{"inserts", "{}"}}), kNoKinds},
        {manifest({{"parts", kKindsPart}, {"inserts", "{}"}}), kNoKindsMember},

        // inserts: each role kind in alphabetical order; then the whole manifest.
        {inserts("{}", {{"parts", R"({"app":"a"})"}}), kNoInserts},
        {inserts(R"({"zz":{}})", {{"parts", ""}}), kNoNative},
        {inserts(R"({"zz":{},"aa":{}})"), "inserts names aa, which provides.roles does not declare"},
        {protocol(R"({"nodes":[{"type":"rp.demo.tone"}],"roles":{"fx":"rp.demo.tone"}})", {{"inserts", R"({"fx":7})"}}),
         "inserts names fx, which protocol.roles places too: a role kind is one node"},
        {inserts(R"({"fx":{"mix":1,"params":7}})"), kNotInsert},
        {inserts(R"({"fx":{"mix":1}})"), "inserts.fx holds \"mix\", which is no member of it"},
        {inserts(R"({"fx":{"enable":""}})"), "inserts.fx has no \"node\""},
        {inserts(R"({"fx":{"node":"n","enable":""}})"), "inserts.fx has no \"input\""},
        {inserts(R"({"fx":{"node":"n","input":"i","enable":""}})"), "inserts.fx has no \"output\""},
        {inserts(R"({"fx":{"node":"rp.demo.no",)" + kPorts + R"(,"enable":""}})"),
         "inserts.fx.enable is empty: name a role config field, or leave it out"},
        {inserts(R"({"fx":{"node":"rp.demo.no",)" + kPorts + R"(,"params":[""]}})"),
         "inserts.fx names node rp.demo.no, which provides.nodeTypes does not declare"},
        {protocol(kGoodProtocol, {{"inserts", R"({"fx":{"node":"rp.demo.tone",)" + kPorts + R"(,"params":[""]}})"}}),
         "inserts.fx names node rp.demo.tone, which a script or protocol part defines: an insert is a native node"},
        {inserts(R"({"fx":{)" + kFx + R"(,"params":[""]}})", {{"provides", R"({"roles":["fx"]})"}}),
         "inserts.fx names node rp.demo.fx, which provides.nodeTypes does not declare"},
    });
}
