#pragma once

// A GraphHost for a package's node-level tests: the packages a test registers (plus rp.host.audio-out and the test
// nodes, TestNodes.hpp), with stand-ins for the engine's services a system node binds. A node naming a `system` and a
// `rom` resource builds its core through the build function its own package carries and the rig's resource table, as
// the Engine's rp.host.systems/3 and putResource would, and the bytes its `bytes` input feeds the core are recorded as
// the engine's sync trace would take them (`traced`). A host with more services (RetroPlug's device links, host I/O and
// job reports) answers them through the `interfaces` hook, so the rig is composed into its own rig rather than derived
// from, and the host-side objects those services point at are declared before it.

#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

#include "graph/GraphHost.hpp"
#include "graph/NodeRegistry.hpp"
#include "graph/ResourceTable.hpp"
#include "graph/node.hpp"
#include "system/HostSystems.hpp"
#include "system/SystemBase.hpp"
#include "system/SystemBuild.hpp"

namespace rp::testing {

// One call a node made on the engine's sync trace.
struct HostCall {
    std::uint32_t             frame = 0;
    std::vector<std::uint8_t> data;
};

struct NodeRig {
    // The ROM bytes a system node of `nodeType` boots, empty for a type with no fixture (what `boot` puts as the `rom`
    // resource).
    using RomTable = std::function<std::vector<std::uint8_t>(const std::string& nodeType)>;
    // The host service named `name` (rp_host.get_interface's id), or null: consulted for each name the rig does not
    // answer itself (rp.host.systems/3 and rp.engine.sync-trace/1), when a node binds it.
    using Interfaces = std::function<const void*(const char* name)>;

    rp::graph::NodeRegistry      registry;
    rp::graph::ResourceTable     resources;
    double                       rate = 48000.0;
    std::vector<SystemId>        released;  // ids whose node gave its core up
    // The cores nodes built, alive with the plans that hold them: a test that has to feed one input (a note-on, a RAM
    // poke) reads the core the node built.
    std::vector<SystemBase*>     built;
    rp::host::HostSystems        systems{this, &buildSystem, &destroySystem};
    std::vector<HostCall>        traced;
    rp::host::EngineSyncTrace    trace{this, &recordTrace};
    // The `rom` resource each console's fixture was put under, by node type: one per rig, as one per Engine.
    std::map<std::string, std::uint32_t> roms;
    RomTable                     romTable;
    Interfaces                   extraInterfaces;
    // Last, so it is destroyed first: its nodes free their cores through the host's destroySystem into `released`, and
    // unbind from whatever `extraInterfaces` answered.
    std::unique_ptr<rp::graph::GraphHost> host;

    // `packages` are registered after rp.host.audio-out and before the test nodes. `maxFrames` is the plan's maximum
    // block, as an Engine's is: a node builds its core for it, so a rig can hold what a small host block sizes a core
    // to.
    NodeRig(double sampleRate, std::uint32_t maxFrames, const std::vector<const rp_package*>& packages,
            RomTable romTable = {}, Interfaces extraInterfaces = {},
            rp::graph::Target target = rp::graph::Target::Desktop);
    NodeRig(const NodeRig&) = delete;
    NodeRig& operator=(const NodeRig&) = delete;

    // An immutable byte resource a document names as "res:<id>", as Engine::putResource makes one.
    std::uint32_t put(const char* type, std::vector<std::uint8_t> bytes);

    // The settings members of a system node that builds its core (`type`'s node) as system `id`: its `system` and the
    // `rom` resource its type's fixture was put under (put on first use, so two systems of one console share the
    // bytes), then `extra`. A `rom` id given names that resource instead, for a case that put its own (another
    // console's fixture, or two systems off one put). What Engine::putResource plus a document's {"system","rom"}
    // are, on the rig's table.
    std::string boot(const char* type, SystemId id, const std::string& extra = "", std::uint32_t rom = 0);

    rp::graph::SetGraphResult set(const std::string& json) { return host->setGraph(json); }

    SystemBase* builtCore(SystemId id) const;

    template <class T>
    T& node(const std::string& id) {
        T* t = rp::peer_as<T>(host->node(id));
        if (!t) throw std::runtime_error("no node " + id + " of that type");
        return *t;
    }

    // rp.host.systems/3: the build function the node's own package carries builds the core, as the engine's runs it,
    // and the node owns the core until its destructor, which the rig records (the core's id in `released`) and
    // deletes. No snapshot slot to claim here and no live-id check: those are the engine's, and the refusals they add
    // are its own tests'. A request that names no build function is refused here as the engine refuses it, so a case
    // that places a type without one reports rather than calling through null.
    static SystemBase* buildSystem(void* ctx, std::uint64_t id, const SystemBuildRequest* request, rp_error* err);
    static void        destroySystem(void* ctx, SystemBase* core);
    static void        recordTrace(void* ctx, std::uint32_t frame, const std::uint8_t* data, std::size_t size);
};

}  // namespace rp::testing
