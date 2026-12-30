#pragma once

// What the script-node runtime cases share: the toy nodes' sources more than one file runs, and the documents that
// place them. Each file says `using namespace script_nodes_rig`.

#include <cstdint>
#include <string>
#include <vector>

#include "GraphDocs.hpp"
#include "NodeRig.hpp"
#include "ScriptRig.hpp"
#include "host/engine/Engine.hpp"

namespace script_nodes_rig {

using rp::host::ScriptHost;
using rp::host::test::Feed;
using rp::host::test::Probe;
using rp::host::test::ScriptRig;
namespace gt = rp::graph::test;

inline std::string doc(const std::string& nodes, const std::string& wires) {
    return R"({"nodes":[)" + nodes + R"(],"wires":[)" + wires + "]}";
}

inline std::string node(const std::string& id, const std::string& type, const std::string& settings = "",
                        const std::string& params = "") {
    return R"({"id":")" + id + R"(","type":")" + type + "\"" + (settings.empty() ? "" : R"(,"settings":)" + settings) +
           (params.empty() ? "" : R"(,"params":)" + params) + "}";
}

inline std::string wire(const std::string& from, const std::string& to) {
    return R"({"from":")" + from + R"(","to":")" + to + "\"}";
}

inline std::vector<std::uint8_t> bytes(std::initializer_list<int> b) {
    std::vector<std::uint8_t> v;
    for (int x : b) v.push_back(static_cast<std::uint8_t>(x));
    return v;
}

}  // namespace script_nodes_rig
