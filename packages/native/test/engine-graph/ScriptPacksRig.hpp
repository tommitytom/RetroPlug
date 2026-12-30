#pragma once

// What the script pack cases over an Engine share: the toy packs' block size and sources, and the documents and blocks
// that run their nodes. Each file says `using namespace script_packs_rig`.

#include <cstdint>
#include <string>
#include <vector>

#include <catch2/catch_test_macros.hpp>

#include "GraphDocs.hpp"
#include "host/engine/Engine.hpp"

namespace script_packs_rig {

using rp::host::ScriptHost;
using rp::host::test::DocExtras;
using rp::host::test::docNode;
using rp::host::test::docWire;
using rp::host::test::graphRequest;
using rp::host::test::stereoDocument;

constexpr double        kRate = 48000.0;
constexpr std::uint32_t kFrames = 256;

// What every toy pack's source starts with. The production bundle, which is every Engine's built-in pack, carries no
// authoring layer, so a toy defines its nodes as plain objects in the shape defineNode makes
// (packages/core/ts/defineNode.ts: id, descriptor(), parseSettings, layout, create and the flags) and
// appends them to the global the script host reads (packages/core/ts/register.ts). A node's ports are its
// layout whatever its settings.
const std::string kToy = R"JS(
var toy = (function () {
  var nodes = globalThis.__rp_scriptNodes = globalThis.__rp_scriptNodes || [];
  return {
    define: function (id, ports, create) {
      var layout = { ports: ports, params: [] };
      nodes[nodes.length] = {  // not a push: a pack may replace Array.prototype.push
        id: id,
        descriptor: function () { return { id: id, ports: ports, params: [], settings: { type: "object" } }; },
        parseSettings: function (raw) { return raw === undefined ? {} : raw; },
        layout: function () { return layout; },
        create: create,
        reshapes: false,
        faultOnThrow: false,
      };
    },
    input: function (id) { return { id: id, dir: "in", kind: "events" }; },
    output: function (id) { return { id: id, dir: "out", kind: "events" }; },
  };
})();
)JS";

// A toy pack's source: kToy, then `body`.
inline std::string toys(const std::string& body) { return kToy + body; }

// A node, `id`, that sends each message it gets on with its second byte moved by `by`.
inline std::string transposer(const std::string& id, int by) {
    return "toy.define('" + id + "', [toy.input('in'), toy.output('out')], function () {\n"
           "  return { process: function (b) {\n"
           "    var ms = b.messages('in');\n"
           "    for (var i = 0; i < ms.length; i++) {\n"
           "      var d = ms[i].data;\n"
           "      b.send('out', ms[i].frame, [d[0], d[1] + (" + std::to_string(by) + "), d[2]]);\n"
           "    }\n"
           "  } };\n"
           "});\n";
}

// A document of `nodes` and `wires` beside the host's stereo pair, placing no system.
inline Engine::GraphRequest document(std::vector<std::string> nodes, std::vector<std::string> wires) {
    return graphRequest(stereoDocument({}, DocExtras{std::move(nodes), std::move(wires)}), {});
}

// rp.host.midi-out with an input per system in `systems`, in1 up, each sending under its system.
inline std::string midiOut(const std::string& systems) {
    return docNode("midi-out", "rp.host.midi-out", R"({"systems":[)" + systems + "]}");
}

// The built-in pack's MIDI routing, in `mode`, with an output per system in `systems` (sys-<id>).
inline std::string routing(const std::string& mode, const std::string& systems) {
    return docNode("routing", "rp.midi.route", R"({"mode":")" + mode + R"(","systems":[)" + systems + "]}");
}

struct Out {
    std::uint32_t             system = 0, frame = 0;
    std::vector<std::uint8_t> data;
    auto operator<=>(const Out&) const = default;
};

using Staged = std::vector<std::pair<std::uint32_t, std::vector<std::uint8_t>>>;

// One block, `staged` its host MIDI: what the plan sent out, sorted (rp.host.midi-out merges by frame; within one, the
// order is not what these cases hold).
inline std::vector<Out> block(Engine& e, const Staged& staged = {}) {
    for (const auto& [frame, data] : staged) e.stageMidi(frame, data);
    std::vector<float> l(kFrames), r(kFrames);
    e.processBlock(kFrames, l.data(), r.data());
    std::vector<Out> out;
    for (const auto& m : e.midiOut()) out.push_back({m.system, m.frame, m.data});
    std::sort(out.begin(), out.end());
    return out;
}

inline std::vector<Out> sorted(std::vector<Out> v) {
    std::sort(v.begin(), v.end());
    return v;
}

// `id` loaded from `source`, required to load (and why not said when it does not).
inline Engine::ScriptPackResult load(Engine& e, const std::string& id, const std::string& source,
                                     std::size_t memoryLimit = 0) {
    auto r = e.loadScriptPack(id, source, memoryLimit);
    UNSCOPED_INFO("loading " << id << ": " << r.error);
    REQUIRE(r.ok);
    return r;
}

// `request` placed, required to plan (and the planner's errors said when it does not).
inline void place(Engine& e, const Engine::GraphRequest& request) {
    const auto r = e.setGraph(request);
    for (const auto& err : r.errors)
        UNSCOPED_INFO(err.code << " at " << err.nodeId << "." << err.port << ": " << err.message);
    REQUIRE(r.ok);
}

// The engine's packs, each as "<id>#<generation>".
inline std::vector<std::string> packIds(const Engine& e) {
    std::vector<std::string> ids;
    for (const auto& p : e.scriptPacks()) ids.push_back(p.id + "#" + std::to_string(p.generation));
    return ids;
}

const std::vector<std::uint8_t> kNote{0x90, 60, 100};

// `id` from `source` refused, `why` in the error, changing nothing: no pack added, the registry as it was, and a
// document naming `type` (one the source defines, or would) refused as naming no type.
inline void refused(Engine& e, const std::string& id, const std::string& source, const std::string& why,
                    const std::string& type) {
    const auto packsBefore = packIds(e);
    const std::size_t typesBefore = e.nodeTypeCount();
    const auto r = e.loadScriptPack(id, source);
    INFO(id << ": " << r.error);
    CHECK_FALSE(r.ok);
    CHECK(r.error.find(why) != std::string::npos);
    CHECK(r.types.empty());
    CHECK(r.errors.empty());
    CHECK(packIds(e) == packsBefore);
    CHECK(e.nodeTypeCount() == typesBefore);
    if (type.empty()) return;
    const auto placed = e.setGraph(document({docNode("n", type)}, {}));
    CHECK_FALSE(placed.ok);
    REQUIRE_FALSE(placed.errors.empty());
    CHECK(placed.errors[0].code == "unknown-type");
}

// JS that queues a chain of `jobs` promise jobs, one link each, the first from where it runs; 0, a chain that never
// ends.
inline std::string jobChain(int jobs) {
    return "(function () { var n = 0, link = function () { if (" + std::to_string(jobs) +
           " === 0 || ++n < " + std::to_string(jobs) + ") Promise.resolve().then(link); };\n"
           "  Promise.resolve().then(link); })();\n";
}

}  // namespace script_packs_rig
