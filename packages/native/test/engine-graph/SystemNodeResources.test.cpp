// A system node that builds its own core (docs/modular-graph-phase-c3-design.md sections 3 and 5): from its ROM and
// seed resources it renders what a core built from the same bytes renders, and a hidden bench times what a boot costs
// (section 9).
//
// The LSDj case leaves early on a run without the resources tree (as CI's) rather than failing.
//
// Run via `pnpm test:plugin`.

#include <algorithm>
#include <cctype>
#include <chrono>
#include <cstdint>
#include <cstdlib>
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
#include "host/engine/EngineInvoker.hpp"
#include "system/SystemBuild.hpp"
#include "system/InputCapacity.hpp"
#include "system/sameboy/SameBoyBackend.hpp"
#include "system/sameboy/SameBoyConfig.hpp"
#include "system/sameboy/SameBoySystem.hpp"
#include "transport/MidiTypes.hpp"
#include "SystemNodeRig.hpp"

using rp::host::test::NodeRig;
using rp::host::test::readFile;

using namespace system_node_rig;

// ---- a node that builds its own core (docs/modular-graph-phase-c3-design.md sections 3 and 5) ---------------------

namespace {

// The resource id a byte block goes in as.
std::uint32_t resource(NodeRig& rig, const char* type, std::vector<std::uint8_t> bytes) {
    return rig.put(type, std::move(bytes));
}

// The bytes of a fixture the resources tree holds, or empty when it is not there (as CI runs): the LSDj ROM is not in
// the repository.
std::vector<std::uint8_t> resourceFixture(const char* relative) {
    const char* root = std::getenv("RETROPLUG_RESOURCES_DIR");
    if (!root) return {};
    return readFile((std::string(root) + relative).c_str());
}

// Run `core` directly for `blocks` blocks of 512 frames, as the engine's triad would, and return the savestate it then
// has: the seed a later core restores, as a duplicate's or a saved state's.
std::vector<std::uint8_t> stateAfter(SystemBase& core, int blocks) {
    Direct d({&core}, 2, {{0, 1}});
    for (int b = 0; b < blocks; ++b) d.block(512);
    return core.saveStateBytes();
}

}  // namespace

TEST_CASE("a Game Boy node built from its ROM resource renders what a core built from the same bytes renders",
          "[engine-graph][system-node][resources]") {
    const auto rom = readFile(RP_MGB_ROM_PATH);
    SECTION("no seed") {
        NodeRig rig(kRate);
        auto direct = mgb(1);
        const auto romId = resource(rig, "rom", rom);
        REQUIRE(rig.set(R"({"nodes":[{"id":"sys-1","type":"rp.sameboy.gb","settings":{)" +
                        rig.boot("rp.sameboy.gb", 1, R"("model":"dmgB","fastBoot":false)", romId) +
                        R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
                            "wires":[{"from":"sys-1.mix","to":"out.out.1-2"}]})").ok);
        Direct d({direct.get()}, 2, {{0, 1}});
        CHECK(compare(rig, d, 2.0) == "");
        CHECK(sounds(d));
    }
    SECTION("an sram seed") {
        NodeRig rig(kRate);
        SameBoyConfig cfg;
        cfg.model = SameBoyModel::DmgB;
        cfg.fastBoot = false;
        cfg.sram.assign(8 * 1024, 0x5a);
        auto direct = std::make_unique<SameBoySystem>(1, cfg, rom);
        direct->onActivate(kRate);
        const auto romId = resource(rig, "rom", rom);
        const auto sramId = resource(rig, "sram", cfg.sram);
        REQUIRE(rig.set(R"({"nodes":[{"id":"sys-1","type":"rp.sameboy.gb","settings":{)" +
                        rig.boot("rp.sameboy.gb", 1,
                                 R"("model":"dmgB","fastBoot":false,"sram":"res:)" + std::to_string(sramId) + "\"",
                                 romId) +
                        R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
                            "wires":[{"from":"sys-1.mix","to":"out.out.1-2"}]})").ok);
        Direct d({direct.get()}, 2, {{0, 1}});
        CHECK(compare(rig, d, 2.0) == "");
        CHECK(sounds(d));
    }
    SECTION("a state seed") {
        NodeRig rig(kRate);
        auto source = mgb(9);
        const auto state = stateAfter(*source, 24);
        REQUIRE(!state.empty());
        SameBoyConfig cfg;
        cfg.model = SameBoyModel::DmgB;
        cfg.fastBoot = false;
        cfg.savestate = state;
        auto direct = std::make_unique<SameBoySystem>(1, cfg, rom);
        direct->onActivate(kRate);
        const auto romId = resource(rig, "rom", rom);
        const auto stateId = resource(rig, "state", state);
        REQUIRE(rig.set(R"({"nodes":[{"id":"sys-1","type":"rp.sameboy.gb","settings":{)" +
                        rig.boot("rp.sameboy.gb", 1,
                                 R"("model":"dmgB","fastBoot":false,"state":"res:)" + std::to_string(stateId) + "\"",
                                 romId) +
                        R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
                            "wires":[{"from":"sys-1.mix","to":"out.out.1-2"}]})").ok);
        Direct d({direct.get()}, 2, {{0, 1}});
        CHECK(compare(rig, d, 2.0) == "");
        CHECK(sounds(d));  // the seed's window is inside the boot chime
    }
}

TEST_CASE("a battery seed reaches a battery-backed cart, and the built core is what saves it back",
          "[engine-graph][system-node][resources]") {
    // The Game Boy twins' mGB cart has no battery (GB_save_battery_size is 0), so both cores ignore an sram seed there
    // and nothing pins SameBoyBackend's copy. LSDj's cart has one: the seed a node names is what the built core saves.
    // The ROM is a sibling fixture, so the case leaves on a run without one (as CI's).
    const auto rom = resourceFixture("/roms/lsdj/lsdj9_4_1-develop.gb");
    if (rom.empty()) return;
    std::vector<std::uint8_t> sram(128 * 1024);  // LSDj 9.4.1's cart: a pattern no fresh battery holds
    for (std::size_t i = 0; i < sram.size(); ++i) sram[i] = static_cast<std::uint8_t>(i * 7 + 3);
    NodeRig rig(kRate);
    const auto romId = resource(rig, "rom", rom);
    const auto sramId = resource(rig, "sram", sram);
    REQUIRE(rig.set(R"({"nodes":[{"id":"sys-1","type":"rp.sameboy.gb","settings":{)" +
                    rig.boot("rp.sameboy.gb", 1, R"("sram":"res:)" + std::to_string(sramId) + "\"", romId) +
                    R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
                        "wires":[{"from":"sys-1.mix","to":"out.out.1-2"}]})").ok);
    auto* const built = dynamic_cast<SameBoySystem*>(rig.builtCore(1));
    REQUIRE(built != nullptr);
    CHECK(built->saveSramBytes() == sram);
}

TEST_CASE("a system node placed at a gain plays its first block at it, from the first sample",
          "[engine-graph][system-node][params]") {
    // The core's gain smoother starts at unity, so applyGain snaps a node's first value: a node placed at -12 dB never
    // plays a block at 0 dB. A node always builds its core fresh, so the block its gain first lands in is normally
    // silent; a `state` seed taken while the DMG boot chime sounds makes it audible, and a ramp down from unity would
    // show in it.
    const auto rom = readFile(RP_MGB_ROM_PATH);
    SameBoyConfig sourceCfg;
    sourceCfg.model = SameBoyModel::DmgB;
    sourceCfg.fastBoot = false;
    auto source = std::make_unique<SameBoySystem>(9, sourceCfg, rom);
    source->onActivate(kRate);
    Direct run({source.get()}, 2, {{0, 1}});
    // The seed is taken at a block boundary whose next 64 frames sound: the chime is a sequence of notes, so a
    // boundary inside a note is what makes the node's first block audible.
    std::vector<std::uint8_t> before = source->saveStateBytes(), state;
    for (int b = 0; b < 4000 && state.empty(); ++b) {
        run.sounded = false;
        run.block(64);
        if (run.sounded) state = before;
        else before = source->saveStateBytes();
    }
    REQUIRE(!state.empty());

    NodeRig rig(kRate);
    SameBoyConfig cfg = sourceCfg;
    cfg.savestate = state;
    auto direct = std::make_unique<SameBoySystem>(1, cfg, rom);
    direct->onActivate(kRate);
    direct->setGainDb(-12.0f, true);  // the snap the node makes at its first block
    const auto romId = resource(rig, "rom", rom);
    const auto stateId = resource(rig, "state", state);
    REQUIRE(rig.set(R"({"nodes":[{"id":"sys-1","type":"rp.sameboy.gb","settings":{)" +
                    rig.boot("rp.sameboy.gb", 1,
                             R"("model":"dmgB","fastBoot":false,"state":"res:)" + std::to_string(stateId) + "\"",
                             romId) +
                    R"(},"params":{"gain":-12}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
                        "wires":[{"from":"sys-1.mix","to":"out.out.1-2"}]})").ok);
    auto* const built = dynamic_cast<SameBoySystem*>(rig.builtCore(1));
    REQUIRE(built != nullptr);
    CHECK(built->config_.gainDb == 0.0f);  // the param lands at the first block, not at the build
    // The seed's first block carries signal, which is what makes the snap observable there.
    auto probe = std::make_unique<SameBoySystem>(1, cfg, rom);
    probe->onActivate(kRate);
    probe->setGainDb(-12.0f, true);
    Direct first({probe.get()}, 2, {{0, 1}});
    first.block(64);
    REQUIRE(sounds(first));
    // Bit for bit against a core snapped the same way: without the snap the node's first block sits at unity and ramps
    // down, which the comparison covers inside its first 20 ms.
    Direct d({direct.get()}, 2, {{0, 1}});
    CHECK(compare(rig, d, 0.05) == "");
    CHECK(sounds(d));
    CHECK(built->config_.gainDb == -12.0f);
}

TEST_CASE("a non-default model reaches a Game Boy core before it boots, so a savestate seed is not lost to a restart",
          "[engine-graph][system-node][resources]") {
    // The state is taken from a core running as the model the document names: the node built at the default model and
    // restarted into CGB would lose exactly this. SameBoy's own restart discards the savestate it just restored. The
    // model is dmgB (SameBoyConfig's default is cgbC) and the state is taken inside the boot chime, so the seed's next
    // block sounds and a restart into another model is heard as well as compared.
    const auto rom = readFile(RP_MGB_ROM_PATH);
    SameBoyConfig sourceCfg;
    sourceCfg.model = SameBoyModel::DmgB;
    sourceCfg.fastBoot = false;
    auto source = std::make_unique<SameBoySystem>(9, sourceCfg, rom);
    source->onActivate(kRate);
    const auto state = stateAfter(*source, 100);  // about 1.07 s in: the boot chime is still playing
    REQUIRE(!state.empty());

    NodeRig rig(kRate);
    SameBoyConfig cfg = sourceCfg;
    cfg.savestate = state;
    auto direct = std::make_unique<SameBoySystem>(1, cfg, rom);
    direct->onActivate(kRate);
    const auto romId = resource(rig, "rom", rom);
    const auto stateId = resource(rig, "state", state);
    REQUIRE(rig.set(R"({"nodes":[{"id":"sys-1","type":"rp.sameboy.gb","settings":{)" +
                    rig.boot("rp.sameboy.gb", 1,
                             R"("model":"dmgB","fastBoot":false,"state":"res:)" + std::to_string(stateId) + "\"",
                             romId) +
                    R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
                        "wires":[{"from":"sys-1.mix","to":"out.out.1-2"}]})").ok);
    // The core the node built is the model the document carried; it never restarted into anything.
    auto* built = dynamic_cast<SameBoySystem*>(rig.builtCore(1));
    REQUIRE(built != nullptr);
    CHECK(built->config_.model == SameBoyModel::DmgB);
    Direct d({direct.get()}, 2, {{0, 1}});
    CHECK(compare(rig, d, 2.0) == "");
    CHECK(sounds(d));
}

TEST_CASE("an LSDj node built from its ROM resource renders what a core built from the same bytes renders",
          "[engine-graph][system-node][resources]") {
    // A 1 MiB Game Boy ROM whose banking exercises more of the typed SameBoy path than the embedded mGB image does. The
    // ROM is a sibling fixture, so the case leaves on a run without one (as CI's).
    const auto rom = resourceFixture("/roms/lsdj/lsdj9_4_1-develop.gb");
    if (rom.empty()) return;
    NodeRig rig(kRate);
    auto direct = std::make_unique<SameBoySystem>(1, SameBoyConfig{}, rom);
    direct->onActivate(kRate);
    const auto romId = resource(rig, "rom", rom);
    REQUIRE(rig.set(R"({"nodes":[{"id":"sys-1","type":"rp.sameboy.gb","settings":{)" +
                    rig.boot("rp.sameboy.gb", 1, "", romId) +
                    R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
                        "wires":[{"from":"sys-1.mix","to":"out.out.1-2"}]})").ok);
    auto* built = rig.builtCore(1);
    REQUIRE(built != nullptr);
    CHECK(dynamic_cast<SameBoySystem*>(built) != nullptr);
    Direct d({direct.get()}, 2, {{0, 1}});
    CHECK(compare(rig, d, 2.0) == "");
    CHECK(d.sounded);
}

// ---- what a boot costs (docs/modular-graph-phase-c3-design.md section 9) --------------------------------------------

TEST_CASE("a boot's cost per console, through the build a system node makes", "[.][bench]") {
    using Clock = std::chrono::steady_clock;
    auto micros = [](Clock::time_point t0) { return std::chrono::duration<double, std::micro>(Clock::now() - t0).count(); };
    constexpr int kRuns = 5;

    NodeRig rig(kRate);
    const auto embedded = rp::graph::embeddedResource("mgb");
    // A console's boot as its node makes one: the package's build function, and a config of its own type alive for the
    // call (docs/modular-graph-phase-f2-design.md section 3). The request views the boot's ROM, which the build copies
    // into the core: what is timed is the console's build, that copy included, as a node's build pays it.
    struct Boot {
        const char*                                          name;
        const char*                                          type;
        std::vector<std::uint8_t>                            rom;
        std::function<std::unique_ptr<SystemBase>(SystemBuildRequest)> build;
    };
    std::vector<Boot> boots;
    const auto gameBoy = [](SystemBuildRequest request) {
        SameBoyConfig cfg;
        request.build = rp::sameboy::buildCore;
        request.config = &cfg;
        return request.build(1, request, kRate, nullptr);
    };
    boots.push_back({"mGB (embedded)", "rp.sameboy.gb", {embedded.begin(), embedded.end()}, gameBoy});
    if (auto lsdj = resourceFixture("/roms/lsdj/lsdj9_4_1-develop.gb"); !lsdj.empty())
        boots.push_back({"LSDj", "rp.sameboy.gb", std::move(lsdj), gameBoy});

    std::printf("\nboot through rp.host.systems/3's build at %.1f kHz: construct, onActivate (ROM, battery, savestate), the "
                "state snapshot, and the same build through setGraph (slot claim and one plan with it); median of %d runs\n",
                kRate / 1000.0, kRuns);
    for (auto& boot : boots) {
        std::vector<double> built, planned;
        for (int run = 0; run < kRuns; ++run) {
            SystemBuildRequest request;
            request.rom = boot.rom;
            const auto t0 = Clock::now();
            std::unique_ptr<SystemBase> core = boot.build(request);
            built.push_back(micros(t0));
            REQUIRE(core);
        }
        // The same boot where it happens in the engine: a plan with one system node, published on a quiescent engine.
        Engine engine(kRate);
        const std::string type = boot.type;
        for (int run = 0; run < kRuns; ++run) {
            const std::uint32_t romId = engine.putResource("rom", boot.rom);
            REQUIRE(romId != 0);
            const auto t0 = Clock::now();
            const auto placed = engine.setGraph(rp::host::test::graphRequest(
                R"({"nodes":[{"id":"sys-1","type":")" + type + R"(","settings":{"system":1,"rom":"res:)" +
                    std::to_string(romId) + R"("}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
                        "wires":[{"from":"sys-1.mix","to":"out.out.1-2"}]})",
                {1}));
            planned.push_back(micros(t0));
            REQUIRE(placed.ok);
            REQUIRE(engine.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument({}), {})).ok);
            engine.reclaim();
        }
        std::sort(built.begin(), built.end());
        std::sort(planned.begin(), planned.end());
        std::printf("  %-16s boot %7.1f ms   through setGraph %7.1f ms   (%zu KiB of ROM)\n", boot.name,
                    built[built.size() / 2] / 1000.0, planned[planned.size() / 2] / 1000.0, boot.rom.size() / 1024);
    }
}

// The block thread's allocation promise (docs/modular-graph-phase-c4-design.md section 4): a warmed core's block
// allocates and frees nothing, emulation included.
//
// The WHOLE-BLOCK case runs the node's whole triad inside the window - prepare, step, finish - so it holds what a real
// block carries: SameBoy's per-frame work, a block's host input and the fixture's. A NES pack's own audio path, its
// frame plumbing and its tap are held the same way by the cases in its repo.
