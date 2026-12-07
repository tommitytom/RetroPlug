#pragma once

// A GraphHost carrying the system node packages, the host I/O nodes and the test nodes (TestNodes.hpp), with
// stand-ins for the engine's services: a node naming a `system` and a `rom` resource builds its core through the build
// function its own package carries, and the rig's resource table, as the Engine's rp.host.systems/3 and putResource
// would; what the host MIDI out and the sync trace would hand the engine is recorded instead; the device links are the
// ones a case installs.
//
// The GraphHost, its system and sync-trace stand-ins and the resource helpers are the SDK's rig (rp::testing::NodeRig,
// packages/testing), which a pack's node-level tests run on; this one composes it rather than deriving from it, and
// adds what only RetroPlug's engine has: the device links, the host I/O, the host MIDI out and the job reports. The
// SDK rig is its LAST member, so its GraphHost and the nodes it holds die before the registry, the host I/O and the
// links those nodes unbind from. The names below it forward to the SDK's, so a case reads them as it always has.

#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include <utility>
#include <vector>

#include "GraphDocs.hpp"
#include "TestDevices.hpp"
#include "TestNodes.hpp"
#include "graph/GraphHost.hpp"
#include "graph/HostNodes.hpp"
#include "graph/nodes/CoreNodes.hpp"
#include "host/devices/DeviceRegistry.hpp"
#include "host/engine/CapabilityJobs.hpp"  // jobReports
#include "host/graph/HostIoNodes.hpp"
#include "launchpad/SurfaceNodes.hpp"
#include "host/graph/HostServices.hpp"
#include "launchpad/SurfaceLink.hpp"
#include "n8/CartLink.hpp"
#include "n8/N8Node.hpp"
#include "system/HostSystems.hpp"
#if defined(RP_TEST_MESEN_ROWS) && RP_TEST_MESEN_ROWS
#include "system/mesen/MesenNode.hpp"  // rp_mesen_package
#endif
#include "system/sameboy/SameBoyNode.hpp"
#include "system/SystemBase.hpp"
#include "system/SystemBuild.hpp"
#include "testing/NodeRig.hpp"

namespace rp::host::test {

using HostCall = rp::testing::HostCall;

// One message a node appended to the host MIDI out, as the system it names.
struct HostMidiOut {
    std::uint32_t             system = 0, frame = 0;
    std::vector<std::uint8_t> data;
    bool operator==(const HostMidiOut&) const = default;
};

struct NodeRig {
    // The host I/O stand-in: nothing is ever staged, and what the host MIDI out hands the engine is recorded.
    std::vector<HostMidiOut>                             midiOut;
    EngineHostIo                                         hostIo{this, &takeNothing, &recordMidiOut};
    // rp.host.devices/2: the links a case installs (installCart, installSurface), a name with none answering null, as
    // an Engine's registry does; and rp.host.jobs/1, an Engine's job reports.
    DeviceRegistry                                       devices;
    // False: the rig offers no rp.host.jobs/1, as a host that takes no device jobs (read when a node binds).
    bool                                                 offerJobReports = true;
    // Last, so it is destroyed first: its nodes free their cores through the host's destroySystem into `released`, and
    // unbind from the links, the host I/O and the registry above.
    rp::testing::NodeRig                                 sdk;

    // The SDK rig's members, under the names the cases use.
    rp::graph::NodeRegistry&                             registry = sdk.registry;
    rp::graph::ResourceTable&                            resources = sdk.resources;
    double&                                              rate = sdk.rate;
    std::vector<SystemId>&                               released = sdk.released;  // ids whose node gave its core up
    // The cores nodes built, alive with the plans that hold them: a test that has to feed one input (a note-on, a RAM
    // poke) reads the core the node built.
    std::vector<SystemBase*>&                            built = sdk.built;
    std::vector<HostCall>&                               traced = sdk.traced;
    // The `rom` resource each console's fixture was put under, by node type: one per rig, as one per Engine.
    std::map<std::string, std::uint32_t>&                roms = sdk.roms;
    std::unique_ptr<rp::graph::GraphHost>&               host = sdk.host;

    // The packages' own entries, as a product's generated registration calls them: the rig names no console. Mesen's is
    // among them only in the binary that holds the part 6 rows (RP_TEST_MESEN_ROWS), the one binary that loads it.
    static std::vector<const rp_package*> packages() {
        std::vector<const rp_package*> all{rp::graph::corePackage(), rp_sameboy_package(), rp_consolefix_package(),
                                           rp_host_io_package(),     rp::n8::n8Package(),
                                           rp::launchpad::launchpadPackage()};
#if defined(RP_TEST_MESEN_ROWS) && RP_TEST_MESEN_ROWS
        all.push_back(rp_mesen_package());
#endif
        return all;
    }

    // `maxFrames` is the plan's maximum block, as an Engine's is: a node builds its core for it, so a rig can hold what
    // a small host block sizes a core to.
    explicit NodeRig(double sampleRate, std::uint32_t maxFrames = 8192,
                     rp::graph::Target target = rp::graph::Target::Desktop)
        : sdk(sampleRate, maxFrames,
              packages(),
              [](const std::string& type) { return romFor(type); },
              [this](const char* name) -> const void* {
                  const std::string want(name);
                  if (want == RP_ENGINE_HOST_IO_INTERFACE) return &hostIo;
                  if (want == RP_HOST_DEVICES_INTERFACE) return devices.api();
                  if (want == RP_HOST_JOBS_INTERFACE) return offerJobReports ? jobReports() : nullptr;
                  return nullptr;
              },
              target) {}

    // A case's cart and surface links, installed as a host installs them (Engine::installLink).
    template <class Link>
    void installCart(Link& link) {
        installOn<rp::n8::CartLink>(devices, rp::n8::kDeviceName, rp::n8::kCartLinkInterface, link);
    }
    template <class Link>
    void installSurface(Link& link) {
        installOn<rp::launchpad::SurfaceLink>(devices, rp::launchpad::kDeviceName, rp::launchpad::kSurfaceLinkInterface,
                                              link);
    }

    std::uint32_t put(const char* type, std::vector<std::uint8_t> bytes) { return sdk.put(type, std::move(bytes)); }
    std::string   boot(const char* type, SystemId id, const std::string& extra = "", std::uint32_t rom = 0) {
        return sdk.boot(type, id, extra, rom);
    }
    rp::graph::SetGraphResult set(const std::string& json) { return sdk.set(json); }
    SystemBase*               builtCore(SystemId id) const { return sdk.builtCore(id); }

    template <class T>
    T& node(const std::string& id) {
        return sdk.node<T>(id);
    }

    static std::vector<std::uint8_t> bytesOf(const std::uint8_t* data, std::size_t size) { return {data, data + size}; }
    static void takeNothing(void*, rp_queue*) {}
    static void recordMidiOut(void* ctx, std::uint32_t system, std::uint32_t frame, const std::uint8_t* data,
                              std::size_t size) {
        static_cast<NodeRig*>(ctx)->midiOut.push_back({system, frame, bytesOf(data, size)});
    }
};

}  // namespace rp::host::test
