#pragma once

// What the engine-graph cases over documents, settings and built cores share: the rate, the type ids and the request
// that places a document's systems with their ROMs. Each file says `using namespace engine_graph_rig`.

#include <vector>

#include "GraphDocs.hpp"
#include "host/engine/Engine.hpp"

namespace engine_graph_rig {

constexpr double kRate = 48000.0;

using rp::host::test::DocSystem;

// `systems` as a stereo document at `channels` host channels, each system's ROM put in `e` first: a node builds its
// core from the resources its settings name.
inline Engine::GraphRequest request(Engine& e, rp::host::test::Roms& roms, std::vector<DocSystem> systems,
                                    std::uint32_t channels = 2) {
    std::vector<SystemId> slots;
    for (const DocSystem& s : systems) slots.push_back(s.id);
    rp::host::test::withRoms(e, systems, roms);
    return rp::host::test::graphRequest(rp::host::test::stereoDocument(systems, channels), slots);
}

const char* const kGb = rp::host::test::kGbType;

const char* const kFixture = rp::host::test::kFixtureType;

}  // namespace engine_graph_rig
