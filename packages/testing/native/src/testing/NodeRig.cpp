#include "testing/NodeRig.hpp"

#include <algorithm>
#include <cstdio>
#include <utility>

#include "graph/HostNodes.hpp"
#include "testing/TestNodes.hpp"

namespace rp::testing {

NodeRig::NodeRig(double sampleRate, std::uint32_t maxFrames, const std::vector<const rp_package*>& packages,
                 RomTable roms, Interfaces extra, rp::graph::Target target)
    : rate(sampleRate), romTable(std::move(roms)), extraInterfaces(std::move(extra)) {
    // The packages' own entries, as a product's generated registration calls them: the rig names no console.
    registry.addPackage(rp::graph::hostPackage());
    for (const rp_package* p : packages) registry.addPackage(p);
    registry.addPackage(testPackage());
    rp::graph::HostConfig config;
    config.sampleRate = sampleRate;
    config.maxFrames = maxFrames;
    config.target = target;
    config.interfaces = [](void* ctx, const char* id) -> const void* {
        auto* rig = static_cast<NodeRig*>(ctx);
        const std::string want(id);
        if (want == RP_HOST_SYSTEMS_INTERFACE) return &rig->systems;
        if (want == RP_ENGINE_SYNC_TRACE_INTERFACE) return &rig->trace;
        return rig->extraInterfaces ? rig->extraInterfaces(id) : nullptr;
    };
    config.interfacesCtx = this;
    host = std::make_unique<rp::graph::GraphHost>(registry, resources, config);
}

std::uint32_t NodeRig::put(const char* type, std::vector<std::uint8_t> bytes) {
    std::string why;
    const std::uint32_t id = resources.createBytes(type, std::move(bytes), &why);
    if (id == 0) throw std::runtime_error(why);
    return id;
}

std::string NodeRig::boot(const char* type, SystemId id, const std::string& extra, std::uint32_t rom) {
    if (rom == 0) {
        std::uint32_t& fixture = roms[type];
        if (fixture == 0) fixture = put("rom", romTable ? romTable(type) : std::vector<std::uint8_t>{});
        rom = fixture;
    }
    std::string settings = R"("system":)" + std::to_string(id) + R"(,"rom":"res:)" + std::to_string(rom) + "\"";
    if (!extra.empty()) settings += "," + extra;
    return settings;
}

SystemBase* NodeRig::builtCore(SystemId id) const {
    for (SystemBase* core : built)
        if (core->id() == id) return core;
    return nullptr;
}

SystemBase* NodeRig::buildSystem(void* ctx, std::uint64_t id, const SystemBuildRequest* request, rp_error* err) {
    auto& rig = *static_cast<NodeRig*>(ctx);
    if (id == 0) {
        std::snprintf(err->message, sizeof err->message, "0 is not a system id");
        return nullptr;
    }
    if (id > UINT32_MAX) {
        std::snprintf(err->message, sizeof err->message, "system %llu is beyond a system id",
                      static_cast<unsigned long long>(id));
        return nullptr;
    }
    if (request == nullptr) {
        std::snprintf(err->message, sizeof err->message, "the build names no request (rp.host.systems/3)");
        return nullptr;
    }
    if (!request->build) {
        std::snprintf(err->message, sizeof err->message, "the request names no build function (rp.host.systems/3)");
        return nullptr;
    }
    std::unique_ptr<SystemBase> core = request->build(static_cast<SystemId>(id), *request, rig.rate, err);
    if (!core) {
        if (err->message[0] == '\0') std::snprintf(err->message, sizeof err->message, "the core did not build");
        return nullptr;
    }
    rig.built.push_back(core.get());
    return core.release();
}

void NodeRig::destroySystem(void* ctx, SystemBase* core) {
    auto& rig = *static_cast<NodeRig*>(ctx);
    rig.released.push_back(core->id());
    // Erased before the delete: `built` is what a later builtCore() looks in, and a pointer to a freed core would be
    // handed to a dynamic_cast.
    std::erase(rig.built, core);
    delete core;
}

void NodeRig::recordTrace(void* ctx, std::uint32_t frame, const std::uint8_t* data, std::size_t size) {
    static_cast<NodeRig*>(ctx)->traced.push_back({frame, std::vector<std::uint8_t>(data, data + size)});
}

}  // namespace rp::testing
