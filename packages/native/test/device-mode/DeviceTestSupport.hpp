#pragma once

// The scaffolding retroplug-device-mode-test's files share (the plan, device check, script pack, box host and MIDI
// policy cases): a log sink, a host that offers a devices interface with no device behind it, an aligned arena for
// the plan loader, a binary file reader, a node type lookup, and the hex dump and header read of a plan blob. Used by
// DeviceIo, N8MidiPolicy, DevicePlan, DeviceCheck, BoxHost and ScriptPack tests.

#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <span>
#include <string>
#include <string_view>
#include <vector>

#include "graph/PlanBlob.hpp"
#include "graph/rp_device.h"
#include "graph/rp_node.h"

namespace rp::graph::test {

inline void ignoreLog(void*, int, const char*) {}

// What a device host gives the nodes it loads: a devices interface with no device behind it, and nothing else.
inline void* acquireNoDevice(void*, const char*, const char*) { return nullptr; }
inline void  releaseNoDevice(void*, void*) {}
inline const rp_host_devices kDevices{nullptr, &acquireNoDevice, &releaseNoDevice};
inline const void*           deviceInterface(const rp_host*, const char* id) {
    return std::strcmp(id, RP_HOST_DEVICES_INTERFACE) == 0 ? &kDevices : nullptr;
}
inline const rp_host kDeviceHost{RP_ABI_VERSION, nullptr, nullptr, nullptr, &ignoreLog, &deviceInterface};

// An arena of `bytes`, aligned as the loader asks.
struct Arena {
    std::vector<std::max_align_t> storage;
    explicit Arena(std::size_t bytes) : storage(bytes / sizeof(std::max_align_t) + 1) {}
    std::span<std::byte> span(std::size_t bytes) { return {reinterpret_cast<std::byte*>(storage.data()), bytes}; }
};

inline std::string readFile(const std::filesystem::path& p) {
    std::ifstream in(p, std::ios::binary);
    return std::string((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
}

inline const rp_node_type* typeOf(const rp_package* p, std::string_view id) {
    for (std::uint32_t i = 0; i < p->node_type_count; ++i)
        if (id == p->node_types[i]->id) return p->node_types[i];
    return nullptr;
}

inline std::string hexOf(const std::vector<std::uint8_t>& bytes) {
    std::string out;
    char        digits[3];
    for (std::size_t i = 0; i < bytes.size(); ++i) {
        std::snprintf(digits, sizeof digits, "%02x", bytes[i]);
        out += digits;
        out += (i % 32 == 31 || i + 1 == bytes.size()) ? '\n' : ' ';
    }
    return out;
}

inline rp::graph::blob::Header headerOf(const std::vector<std::uint8_t>& blob) {
    rp::graph::blob::Header h;
    std::memcpy(&h, blob.data(), sizeof h);
    return h;
}

}  // namespace rp::graph::test
