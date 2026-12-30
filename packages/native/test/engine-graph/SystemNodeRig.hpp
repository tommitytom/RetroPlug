#pragma once

// What the SystemNode<T> cases share: a system node run through its graph node beside an identical core driven
// directly. Each file says `using namespace system_node_rig`.

#include <cctype>
#include <cstdint>
#include <cstring>
#include <functional>
#include <memory>
#include <string>
#include <vector>

#include <catch2/catch_test_macros.hpp>

#include "ConsoleFixture.hpp"
#include "graph/Packages.hpp"
#include "GraphDocs.hpp"
#include "NodeRig.hpp"
#include "testing/SettingsOracle.hpp"
#include "testing/SystemTwin.hpp"
#include "system/SystemBuild.hpp"
#include "system/sameboy/SameBoyConfig.hpp"
#include "system/sameboy/SameBoySystem.hpp"
#include "transport/MidiTypes.hpp"

namespace system_node_rig {

using rp::host::test::NodeRig;
using rp::host::test::readFile;

constexpr double kRate = 48000.0;

// These `direct` helpers construct their core classes rather than going through the backend's typed build, on purpose:
// a node's core crosses the backend (ROM gate, seeds, onActivate, the state snapshot) while one built here takes the same
// config straight to the class, so a twin holds both to account, and it is what the twins have always compared against.
inline std::unique_ptr<SameBoySystem> mgb(SystemId id) {
    SameBoyConfig cfg;
    cfg.model = SameBoyModel::DmgB;  // the DMG boot ROM plays its chime: real signal without MIDI
    cfg.fastBoot = false;
    auto sys = std::make_unique<SameBoySystem>(id, cfg, readFile(RP_MGB_ROM_PATH));
    sys->onActivate(kRate);
    return sys;
}

// The fixture console as a node builds it: the tap mode it is built at (0 mix, 1 split, 2 splitRef, 3 voices), a
// ROM it takes whole, nothing else to set up.
inline std::unique_ptr<rp::consolefix::ToneSystem> tone(SystemId id, std::uint32_t layout = 0) {
    rp::consolefix::ToneConfig cfg;
    cfg.layout = layout;
    auto sys = std::make_unique<rp::consolefix::ToneSystem>(id, cfg, readFile(RP_CONSOLEFIX_ROM_PATH));
    sys->onActivate(kRate);
    return sys;
}

// The fixture's tap mode, as the label its node reads.
inline const char* toneLayout(std::uint32_t mode) {
    switch (mode) {
        case 1: return R"("layout":"split")";
        case 2: return R"("layout":"splitRef")";
        case 3: return R"("layout":"voices")";
        default: return "";
    }
}

// One byte of a core's work RAM (the fixture's RamByte), read through the same accessor a debugger uses.
inline std::uint8_t ramByte(SystemBase& core, rp::consolefix::RamByte at) {
    const auto ram = core.getMemory(rp::MemoryType::Ram, rp::AccessType::Read);
    REQUIRE(ram.valid());
    return ram.data()[at];
}

// The settings a node needs to build what each `direct` helper builds. mgb() is a DMG with no fast boot: the boot chime
// is the signal these cases compare, so a node that must match it names both.
constexpr const char* kGbDmg = R"("model":"dmgB","fastBoot":false)";

// A note-on a console hears through its MIDI door, so the fixture's mix and every voice it plays carry signal.
inline void noteOn(SystemBase& sys, std::uint8_t channel, std::uint8_t key) {
    MidiEvent ev;
    ev.size = 3;
    ev.data[0] = static_cast<std::uint8_t>(0x90 | channel);
    ev.data[1] = key;
    ev.data[2] = 100;
    sys.onMidi(&ev, 1);
}

// Send both cores the same note once `seconds` have rendered (a console that takes MIDI at once passes a short wait).
inline std::function<void(std::uint64_t)> afterBoot(SystemBase& a, SystemBase& b, double seconds) {
    // The cores by pointer: a lambda that captured the references themselves would keep the stack slots of this call,
    // not the cores.
    return [a = &a, b = &b, seconds, sent = false](std::uint64_t at) mutable {
        if (sent || at < static_cast<std::uint64_t>(seconds * kRate)) return;
        noteOn(*a, 0, 60);
        noteOn(*b, 0, 60);
        sent = true;
    };
}

// A note-on as raw MIDI bytes on every core's serial port once `seconds` have rendered: how mGB hears MIDI
// (a bare core has no MIDI role, so onMidi would go nowhere). Frame 0 is already due.
inline std::function<void(std::uint64_t)> sendAt(std::vector<SystemBase*> all, double seconds) {
    return [all = std::move(all), seconds, sent = false](std::uint64_t at) mutable {
        if (sent || at < static_cast<std::uint64_t>(seconds * kRate)) return;
        for (SystemBase* s : all)
            for (std::uint8_t byte : {0x90, 60, 100}) s->pushSerialIn(0, byte);
        sent = true;
    };
}

// The twin helpers are the SDK's (testing/SystemTwin.hpp): a core held against its graph node.
using rp::testing::compare;

using rp::testing::Direct;

using rp::testing::kNever;

using rp::testing::Lanes;

inline bool sounds(const Direct& d) { return d.sounded; }

using rp::host::test::Probe;

// `send` once, ahead of the first block at or past `seconds`.
inline std::function<void(std::uint64_t)> once(double seconds, std::function<void()> send) {
    return rp::testing::once(seconds, std::move(send), kRate);
}

// A system node "sys" of `type`, its `settings` members (what rig.boot answers, the system and ROM included), its param
// values (JSON members, or none), its mix on a stereo host pair; a Game Boy's serialOut on a probe.
inline std::string knobbed(const char* type, const std::string& settings, const std::string& params = "") {
    const bool gb = std::string(type) == "rp.sameboy.gb";
    return R"({"nodes":[{"id":"sys","type":")" + std::string(type) + R"(","settings":{)" + settings +
           "}" + (params.empty() ? "" : R"(,"params":{)" + params + "}") + "}," +
           (gb ? R"({"id":"probe","type":"rp.test.probe"},)" : "") +
           R"({"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],"wires":[{"from":"sys.mix","to":"out.out.1-2"})" +
           (gb ? R"(,{"from":"sys.serialOut","to":"probe.bytes"})" : "") + "]}";
}

inline void run(NodeRig& rig, std::uint32_t frames = 512, int blocks = 1) {
    Lanes out(2);
    const rp_transport t{kRate, 120.0, 0.0, 0};
    for (int b = 0; b < blocks; ++b) rig.host->processBlock(frames, t, out.ptrs.data(), 2);
}

}  // namespace system_node_rig
