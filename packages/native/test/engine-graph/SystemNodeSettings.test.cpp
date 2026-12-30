// A system node's settings and params (docs/modular-graph-phase-c2-design.md sections 3 and 4): each knob must reach
// the core as the core's own setter, called directly at the start of the block of the plan that carries it, or at
// activation, renders it, and the descriptors must spell the labels the role configs do; each param value must reach
// the core as its setter, called directly before the core's first block or at the start of the block a change lands
// in, renders it.
//
// Run via `pnpm test:plugin`.

#include <atomic>
#include <cctype>
#include <chrono>
#include <cstdint>
#include <cstring>
#include <memory>
#include <string>
#include <thread>
#include <vector>

#include <catch2/catch_test_macros.hpp>

#include "ConsoleFixture.hpp"
#include "graph/CountingAllocator.hpp"
#include "graph/Packages.hpp"
#include "GraphDocs.hpp"
#include "NodeRig.hpp"
#include "graph/CanonicalJson.hpp"
#include "testing/SettingsOracle.hpp"
#include "testing/SystemTwin.hpp"
#include "host/engine/EngineInvoker.hpp"
#include "system/SystemBuild.hpp"
#include "system/InputCapacity.hpp"
#include "system/sameboy/SameBoyConfig.hpp"
#include "system/sameboy/SameBoySystem.hpp"
#include "transport/MidiTypes.hpp"
#include "SystemNodeRig.hpp"

using rp::host::test::NodeRig;
using rp::host::test::readFile;

using namespace system_node_rig;

namespace {

// kGbDmg plus further settings members, which must not repeat one it has.
std::string gbDmg(const std::string& extra) { return extra.empty() ? std::string(kGbDmg) : std::string(kGbDmg) + "," + extra; }

}  // namespace

// ---- settings ----------------------------------------------------------------------------------------------------
// A system node's knobs (docs/modular-graph-phase-c2-design.md sections 3 and 4) are its settings beside the `system`
// it names: each reaches the core at the start of the first block of the plan that carries it, as the call the command
// ring made (the core's own value-guarded setter), and everything present at activation, before the core first runs. A
// knob absent leaves the core as it was. Compared, where the knob is audible, against an identical core given the same
// call directly at the same block: bit for bit, so the knob landed in that block and restarted nothing the direct call
// did not.

namespace {

std::string codes(const rp::graph::SetGraphResult& r) {
    std::string s;
    for (const auto& e : r.errors) s += (s.empty() ? "" : ",") + e.code;
    return s;
}

// The TS settings oracle (testing/SettingsOracle.hpp, the SDK's) over the sources the configure lists
// (packages/native/cmake/tests.cmake) and the repo root their names resolve against.
const rp::testing::SettingsOracle& oracle() {
    static const rp::testing::SettingsOracle instance(RP_SETTINGS_TS_LIST, RP_SETTINGS_TS_ROOT);
    return instance;
}

std::vector<std::string> tsValues(const std::string& name) { return oracle().tsValues(name); }

std::vector<double> tsRange(const std::string& where, const std::string& entry) {
    return oracle().tsRange(where, entry);
}

double tsConstant(const std::string& where, const std::string& name) { return oracle().tsConstant(where, name); }

std::string descriptorSource(const std::string& type) { return oracle().descriptorSource(type); }

using rp::testing::knobSchema;

using rp::testing::labelsOf;

using rp::testing::settingsSchema;

}  // namespace

TEST_CASE("every system node prepares statelessly and rebuilds only for a new core, so setGraph never waits on one",
          "[engine-graph][system-node][settings]") {
    NodeRig rig(kRate);
    for (const char* type : {"rp.sameboy.gb", "rp.consolefix.tone"}) {
        INFO(type);
        CHECK(rig.registry.find(type)->type->flags == RP_TYPE_STATELESS_PREPARE);
    }
    REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, kGbDmg))).ok);
    const auto* const gb = dynamic_cast<const SameBoySystem*>(rig.builtCore(1));
    REQUIRE(gb != nullptr);
    run(rig);
    rp_node* const before = rig.host->node("sys");
    rig.host->setAudioThreadOwns(true);  // and no block runs until the end, so nothing is adopted
    // Two edits, the second planned while the first is unadopted: neither waits (the adoption timeout is 2 s).
    const auto start = std::chrono::steady_clock::now();
    REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, gbDmg(R"("dmgPalette":"dmg")")))).ok);
    REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, gbDmg(R"("dmgPalette":"gbl","highpass":"off")")))).ok);
    CHECK(std::chrono::steady_clock::now() - start < std::chrono::milliseconds(500));
    CHECK(rig.host->node("sys") == before);
    run(rig);  // adopts both, in order, and the node applies the last
    CHECK(gb->config_.dmgPalette == SameBoyDmgPalette::Gbl);
    CHECK(gb->config_.highpass == SameBoyHighpass::Off);
    rig.host->setAudioThreadOwns(false);
}

TEST_CASE("a system node's enum knobs take the labels the role configs spell, and its numbers their ranges",
          "[engine-graph][system-node][settings]") {
    NodeRig rig(kRate);
    const auto gb = settingsSchema(rig, "rp.sameboy.gb");
    CHECK(labelsOf(knobSchema(gb, "model")) == tsValues("MODEL_VALUES"));
    CHECK(labelsOf(knobSchema(gb, "highpass")) == tsValues("HIGHPASS_VALUES"));
    CHECK(labelsOf(knobSchema(gb, "colorCorrection")) == tsValues("COLOR_CORRECTION_VALUES"));
    CHECK(labelsOf(knobSchema(gb, "dmgPalette")) == tsValues("DMG_PALETTE_VALUES"));
    CHECK(labelsOf(knobSchema(gb, "serialOutCapture")) == std::vector<std::string>{"off", "listen", "drive"});
    CHECK(*knobSchema(gb, "fastBoot").get("type")->to_string() == "boolean");
    // The speed knob's node enum is the TS tuple without "auto", which the graph build resolves before a document
    // reaches the node.
    std::vector<std::string> idleSkipLabels = tsValues("IDLE_SKIP_VALUES");
    REQUIRE(!idleSkipLabels.empty());
    CHECK(idleSkipLabels.front() == "auto");
    idleSkipLabels.erase(idleSkipLabels.begin());
    CHECK(labelsOf(knobSchema(gb, "idleSkip")) == idleSkipLabels);
    CHECK(tsValues("MODEL_VALUES").size() == 14);  // the reader found them
    // A range's bounds, each its own allOf branch. (The numbers a role schema clamps are read from the console package
    // whose role declares the field.)
    const auto bounds = [](const rfl::Generic::Object& knob) {
        std::vector<double> b;
        const auto branches = knob.get("allOf")->to_array();
        REQUIRE(branches);
        for (const auto& branch : *branches)
            for (const char* key : {"minimum", "maximum"})
                if (const auto v = branch.to_object()->get(key)) b.push_back(*v->to_double());
        return b;
    };
    // Each range is TS's, in all three copies: the console descriptor's setting field, which picks a value for the
    // document, the role schema's clamped field, which a stored or edited config comes through, and the node's own
    // declaration.
    CHECK(bounds(knobSchema(gb, "lightTemperature")) == tsRange(descriptorSource("rp.sameboy.gb"), "lightTemperature:"));
    CHECK(bounds(knobSchema(gb, "lightTemperature")) == tsRange("packages/sameboy/ts/app.ts", "lightTemperature:"));
    CHECK(bounds(knobSchema(gb, "lightTemperature")) == std::vector<double>{-1.0, 1.0});
    // Every type's gain param holds the range systemSettings.ts spells, the one the store clamps a saved gain to.
    const std::vector<double> gainRange = {tsConstant("src/systemSettings.ts", "GAIN_MIN"),
                                           tsConstant("src/systemSettings.ts", "GAIN_MAX")};
    REQUIRE(gainRange == std::vector<double>{-90.0, 12.0});  // the reader found them
    for (const char* type : {"rp.sameboy.gb", "rp.consolefix.tone"}) {
        INFO(type);
        const auto typeDesc =
            rp::graph::parseJson(rig.registry.find(type)->type->descriptor(rig.registry.find(type)->type));
        REQUIRE(typeDesc);
        const auto typeParams = typeDesc->to_object()->get("params")->to_array();
        REQUIRE(typeParams);
        bool gain = false;
        for (const auto& p : *typeParams) {
            const auto o = *p.to_object();
            const auto id = o.get("id");
            REQUIRE(id);
            if (*id->to_string() != "gain") continue;
            gain = true;
            CHECK(*o.get("min")->to_double() == gainRange[0]);
            CHECK(*o.get("max")->to_double() == gainRange[1]);
        }
        REQUIRE(gain);
    }

    // Anything else is refused with the document, the core as it was: an ordinal, another spelling, a number out of
    // its range. Each refused document names a system of its own, so no field is spelt twice.
    REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, kGbDmg))).ok);
    run(rig);
    const auto* const core = dynamic_cast<const SameBoySystem*>(rig.builtCore(1));
    REQUIRE(core != nullptr);
    for (const char* refused : {R"("model":9)", R"("model":"CgbC")", R"("model":"cgb-c")", R"("highpass":"removeDCOffset")",
                                R"("lightTemperature":1.5)", R"("serialOutCapture":"loud")", R"("fastBoot":"yes")",
                                R"("idleSkip":"auto")"}) {
        INFO(refused);
        const auto r = rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 2, refused)));
        CHECK_FALSE(r.ok);
        CHECK(codes(r) == "settings-invalid");
    }
    CHECK(core->config_.model == SameBoyModel::DmgB);
    CHECK(core->config_.highpass == SameBoyHighpass::Accurate);
    // A knob a refused document leaked would land at the next block, so one runs before the core is read again: what
    // the refusals left unapplied is what they must not have applied.
    run(rig);
    CHECK(core->config_.model == SameBoyModel::DmgB);
    CHECK(core->config_.highpass == SameBoyHighpass::Accurate);
}

TEST_CASE("each knob reaches its core at the start of the next block of the plan that carries it",
          "[engine-graph][system-node][settings]") {
    SECTION("Game Boy") {
        NodeRig rig(kRate);
        REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, kGbDmg))).ok);
        const auto* const gb = dynamic_cast<const SameBoySystem*>(rig.builtCore(1));
        REQUIRE(gb != nullptr);
        run(rig);
        // The model's restart has its own case below; every other knob here, each off what mgb() built.
        REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot(
                                              "rp.sameboy.gb", 1,
                                              R"("model":"dmgB","fastBoot":true,"idleSkip":"on",)"
                                              R"("highpass":"removeDcOffset","colorCorrection":"modernBalanced",)"
                                              R"("dmgPalette":"mgb","lightTemperature":-0.5,"serialOutCapture":"listen")")))
                    .ok);
        // Adopted as it was published (the rig is quiescent), but applied as the next block starts.
        CHECK(gb->config_.highpass == SameBoyHighpass::Accurate);
        CHECK(gb->serialOutCapture() == SerialOutCapture::Off);
        CHECK(gb->idleSkip() == SameBoyIdleSkip::Off);
        run(rig);
        CHECK(gb->idleSkip() == SameBoyIdleSkip::On);
        CHECK(gb->config_.model == SameBoyModel::DmgB);
        CHECK(gb->config_.fastBoot == true);
        CHECK(gb->config_.highpass == SameBoyHighpass::RemoveDcOffset);
        CHECK(gb->config_.colorCorrection == SameBoyColorCorrection::ModernBalanced);
        CHECK(gb->config_.dmgPalette == SameBoyDmgPalette::Mgb);
        CHECK(gb->config_.lightTemperature == -0.5);
        CHECK(gb->serialOutCapture() == SerialOutCapture::Listen);
        REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, gbDmg(R"("serialOutCapture":"drive")")))).ok);
        run(rig);
        CHECK(gb->serialOutCapture() == SerialOutCapture::Drive);
    }
}

TEST_CASE("a knob restarts or resets its core only where the core's own setter does, in the block the plan lands",
          "[engine-graph][system-node][settings]") {
    // The graph core against a direct one given the same setter calls at the same block, bit for bit, and against a
    // control that hears none: where the knob is audible, the direct core differs from the control from that block on.
    std::uint64_t heard = kNever;

    SECTION("Game Boy: highpass and the display group apply in place") {
        NodeRig rig(kRate);
        auto direct = mgb(1), control = mgb(1);
        REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, kGbDmg))).ok);
        Direct d({direct.get()}, 2, {{0, 1}}), c({control.get()}, 2, {{0, 1}});
        // During the boot chime, so the filter is heard; a restart would replay the chime and break the match.
        CHECK(compare(rig, d, 3.0, once(0.3, [&] {
                  REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot(
                                                        "rp.sameboy.gb", 1,
                                                        R"("model":"dmgB","fastBoot":false,"highpass":"off","dmgPalette":"gbl",)"
                                                        R"("colorCorrection":"lowContrast","lightTemperature":0.25)")))
                              .ok);
                  direct->setHighpass(SameBoyHighpass::Off);
                  direct->setDmgPalette(SameBoyDmgPalette::Gbl);
                  direct->setColorCorrection(SameBoyColorCorrection::LowContrast);
                  direct->setLightTemperature(0.25);
              }), &c, &heard) == "");
        CHECK(heard >= static_cast<std::uint64_t>(0.3 * kRate));
        CHECK(heard != kNever);
    }
    SECTION("Game Boy: a palette alone changes no sample") {
        NodeRig rig(kRate);
        auto control = mgb(1);
        REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, kGbDmg))).ok);
        Direct c({control.get()}, 2, {{0, 1}});
        CHECK(compare(rig, c, 3.0, once(0.3, [&] {
                  REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, gbDmg(R"("dmgPalette":"dmg")")))).ok);
              })) == "");
        CHECK(sounds(c));
    }
    SECTION("Game Boy: a model change restarts the core") {
        NodeRig rig(kRate);
        auto direct = mgb(1), control = mgb(1);
        REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, kGbDmg))).ok);
        Direct d({direct.get()}, 2, {{0, 1}}), c({control.get()}, 2, {{0, 1}});
        CHECK(compare(rig, d, 4.0, once(2.0, [&] {
                  REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, R"("model":"mgb","fastBoot":false)"))).ok);
                  direct->setModel(SameBoyModel::Mgb);
              }), &c, &heard) == "");
        CHECK(heard >= static_cast<std::uint64_t>(2.0 * kRate));  // the chime again, from the block it landed in
        CHECK(heard != kNever);
    }
    SECTION("Game Boy: a fast boot edit and a model edit landing in one block restart it with the new fast boot") {
        // Two documents published before a block commit together; the restart reads the fast boot, so it applies
        // first, as the two edits made one block apart would. The other order is audible: off, the boot ROM chimes.
        const auto build = [] {
            SameBoyConfig cfg;
            cfg.model = SameBoyModel::DmgB;
            cfg.fastBoot = true;
            auto sys = std::make_unique<SameBoySystem>(1, cfg, readFile(RP_MGB_ROM_PATH));
            sys->onActivate(kRate);
            return sys;
        };
        NodeRig rig(kRate);
        auto direct = build(), control = build();
        REQUIRE(rig.set(knobbed("rp.sameboy.gb",
                                rig.boot("rp.sameboy.gb", 1, R"("model":"dmgB","fastBoot":true)"))).ok);
        Direct d({direct.get()}, 2, {{0, 1}}), c({control.get()}, 2, {{0, 1}});
        CHECK(compare(rig, d, 3.0, once(0.5, [&] {
                  REQUIRE(rig.set(knobbed("rp.sameboy.gb",
                                          rig.boot("rp.sameboy.gb", 1, R"("model":"dmgB","fastBoot":false)"))).ok);
                  REQUIRE(rig.set(knobbed("rp.sameboy.gb",
                                          rig.boot("rp.sameboy.gb", 1, R"("model":"mgb","fastBoot":false)"))).ok);
                  direct->setFastBoot(false);
                  direct->setModel(SameBoyModel::Mgb);
                  control->setModel(SameBoyModel::Mgb);
                  control->setFastBoot(false);
              }), &c, &heard) == "");
        CHECK(heard >= static_cast<std::uint64_t>(0.5 * kRate));
        CHECK(heard != kNever);
    }
}

TEST_CASE("a document that re-carries an unchanged model beside a highpass that moves applies only the highpass",
          "[engine-graph][system-node][settings]") {
    // The node's own guard (moved) is the one that decides, which the core's setter cannot stand in for once another
    // path has moved the core: a document still carrying the model the node applied last leaves that model alone.
    NodeRig rig(kRate);
    auto direct = mgb(1);
    REQUIRE(rig.set(knobbed("rp.sameboy.gb",
                            rig.boot("rp.sameboy.gb", 1, R"("model":"mgb","fastBoot":false,"highpass":"accurate")")))
                    .ok);
    auto* const gb = dynamic_cast<SameBoySystem*>(rig.builtCore(1));
    REQUIRE(gb != nullptr);
    direct->setModel(SameBoyModel::Mgb);
    direct->setHighpass(SameBoyHighpass::Accurate);
    Direct d({direct.get()}, 2, {{0, 1}});
    // Both cores are moved to another model by a path of their own, so a re-applied mgb would restart the node's.
    auto elsewhere = once(0.5, [&] {
        gb->setModel(SameBoyModel::DmgB);
        direct->setModel(SameBoyModel::DmgB);
    });
    // The next document re-carries mgb, unchanged since the one before, beside a highpass that moves.
    auto moved = once(1.0, [&] {
        REQUIRE(rig.set(knobbed("rp.sameboy.gb",
                                rig.boot("rp.sameboy.gb", 1, R"("model":"mgb","fastBoot":false,"highpass":"off")")))
                        .ok);
        direct->setHighpass(SameBoyHighpass::Off);
    });
    CHECK(compare(rig, d, 2.0, [&](std::uint64_t at) { elsewhere(at); moved(at); }) == "");
    CHECK(gb->config_.model == SameBoyModel::DmgB);  // the document's mgb was not applied again
    CHECK(gb->config_.highpass == SameBoyHighpass::Off);
}

TEST_CASE("a system node gives its core every knob its settings carry as it builds it, before the core first runs",
          "[engine-graph][system-node][settings]") {
    SECTION("Game Boy, its capture included") {
        NodeRig rig(kRate);
        auto direct = mgb(1);
        REQUIRE(rig.set(knobbed("rp.sameboy.gb",
                                rig.boot("rp.sameboy.gb", 1,
                                         R"("model":"mgb","fastBoot":false,"idleSkip":"on","highpass":"off",)"
                                         R"("serialOutCapture":"drive")")))
                        .ok);
        auto* const gb = dynamic_cast<SameBoySystem*>(rig.builtCore(1));
        REQUIRE(gb != nullptr);
        // Activated as it was planned: no block has run.
        CHECK(gb->config_.model == SameBoyModel::Mgb);
        CHECK(gb->config_.highpass == SameBoyHighpass::Off);
        CHECK(gb->idleSkip() == SameBoyIdleSkip::On);
        direct->setIdleSkip(SameBoyIdleSkip::On);
        CHECK(gb->serialOutCapture() == SerialOutCapture::Drive);
        direct->setModel(SameBoyModel::Mgb);
        direct->setHighpass(SameBoyHighpass::Off);
        direct->setSerialOutCapture(SerialOutCapture::Drive);
        // From the first block on, the graph core renders and captures what the direct one, given the same calls
        // before its first block, does: mGB opens its port once the boot ROM has run, about 2.5 s in.
        Direct d({direct.get()}, 2, {{0, 1}});
        Lanes graph(2);
        const rp_transport t{kRate, 120.0, 0.0, 0};
        std::size_t captured = 0;
        for (int b = 0; b < 160; ++b) {
            rig.host->processBlock(1024, t, graph.ptrs.data(), 2);
            d.block(1024);
            INFO("block " << b);
            REQUIRE(std::memcmp(graph.data[0].data(), d.out.data[0].data(), 1024 * sizeof(float)) == 0);
            std::vector<std::uint8_t> carried, logged;
            for (const auto& m : rig.node<Probe>("probe").bytes) carried.insert(carried.end(), m.data.begin(), m.data.end());
            for (const auto& entry : direct->serialOutLog_) logged.push_back(entry.second);
            REQUIRE(carried == logged);
            captured += carried.size();
        }
        CHECK(captured > 0);
        CHECK(sounds(d));
    }
}

TEST_CASE("a node's build carries every knob of its type, checked field by field on the core it built",
          "[engine-graph][system-node][settings]") {
    // A field a type's config() forgets is seeded as applied and never reaches the core, which no twin at the defaults
    // catches: every knob here is away from its default, and each is read back off the built core. The Game Boy's
    // highpass is audible, so its section also compares the core bit for bit against one built from the same config.
    SECTION("Game Boy") {
        const auto build = [] {
            SameBoyConfig cfg;
            cfg.model = SameBoyModel::DmgB;
            cfg.fastBoot = false;
            cfg.highpass = SameBoyHighpass::RemoveDcOffset;
            cfg.colorCorrection = SameBoyColorCorrection::ReduceContrast;
            cfg.dmgPalette = SameBoyDmgPalette::Gbl;
            cfg.lightTemperature = 0.75;
            cfg.idleSkip = SameBoyIdleSkip::On;
            auto sys = std::make_unique<SameBoySystem>(1, cfg, readFile(RP_MGB_ROM_PATH));
            sys->onActivate(kRate);
            return sys;
        };
        NodeRig rig(kRate);
        auto direct = build();
        REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot(
                                              "rp.sameboy.gb", 1,
                                              R"("model":"dmgB","fastBoot":false,"idleSkip":"on",)"
                                              R"("highpass":"removeDcOffset",)"
                                              R"("colorCorrection":"reduceContrast","dmgPalette":"gbl",)"
                                              R"("lightTemperature":0.75)")))
                        .ok);
        auto* const gb = dynamic_cast<SameBoySystem*>(rig.builtCore(1));
        REQUIRE(gb != nullptr);
        CHECK(gb->config_.model == SameBoyModel::DmgB);
        CHECK(gb->config_.fastBoot == false);
        CHECK(gb->config_.highpass == SameBoyHighpass::RemoveDcOffset);
        CHECK(gb->config_.colorCorrection == SameBoyColorCorrection::ReduceContrast);
        CHECK(gb->config_.dmgPalette == SameBoyDmgPalette::Gbl);
        CHECK(gb->config_.lightTemperature == 0.75);
        CHECK(gb->config_.idleSkip == SameBoyIdleSkip::On);
        // The highpass twin: the built core filters what a core built from the same config filters, bit for bit.
        Direct d({direct.get()}, 2, {{0, 1}});
        CHECK(compare(rig, d, 2.0) == "");
        CHECK(sounds(d));
    }
}

TEST_CASE("a knob absent from a system node's settings leaves its core as it was built, or as the last document left it",
          "[engine-graph][system-node][settings]") {
    SECTION("Game Boy") {
        // Every knob built away from SameBoyConfig's defaults, and the capture armed on the core directly.
        const auto build = [] {
            SameBoyConfig cfg;
            cfg.model = SameBoyModel::Mgb;
            cfg.fastBoot = false;
            cfg.highpass = SameBoyHighpass::RemoveDcOffset;
            cfg.colorCorrection = SameBoyColorCorrection::ReduceContrast;
            cfg.dmgPalette = SameBoyDmgPalette::Gbl;
            cfg.lightTemperature = 0.75;
            cfg.idleSkip = SameBoyIdleSkip::On;
            auto sys = std::make_unique<SameBoySystem>(1, cfg, readFile(RP_MGB_ROM_PATH));
            sys->onActivate(kRate);
            sys->setSerialOutCapture(SerialOutCapture::Drive);
            return sys;
        };
        NodeRig rig(kRate);
        auto direct = build();
        REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot(
                                              "rp.sameboy.gb", 1,
                                              R"("model":"mgb","fastBoot":false,"idleSkip":"on",)"
                                              R"("highpass":"removeDcOffset",)"
                                              R"("colorCorrection":"reduceContrast","dmgPalette":"gbl","lightTemperature":0.75,)"
                                              R"("serialOutCapture":"drive")")))
                        .ok);
        auto* const gb = dynamic_cast<SameBoySystem*>(rig.builtCore(1));
        REQUIRE(gb != nullptr);
        Direct d({direct.get()}, 2, {{0, 1}});
        CHECK(compare(rig, d, 2.0) == "");  // nothing restarted, nothing re-filtered
        CHECK(gb->config_.model == SameBoyModel::Mgb);
        CHECK(gb->config_.fastBoot == false);
        CHECK(gb->config_.highpass == SameBoyHighpass::RemoveDcOffset);
        CHECK(gb->config_.colorCorrection == SameBoyColorCorrection::ReduceContrast);
        CHECK(gb->config_.dmgPalette == SameBoyDmgPalette::Gbl);
        CHECK(gb->config_.lightTemperature == 0.75);
        CHECK(gb->config_.idleSkip == SameBoyIdleSkip::On);
        CHECK(gb->serialOutCapture() == SerialOutCapture::Drive);

        // Present, then dropped: the core keeps what the last document carrying it gave it.
        REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot(
                                              "rp.sameboy.gb", 1,
                                              R"("model":"mgb","fastBoot":false,"highpass":"off","serialOutCapture":"listen")")))
                        .ok);
        run(rig);
        REQUIRE(gb->config_.highpass == SameBoyHighpass::Off);
        REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, R"("model":"mgb","fastBoot":false)"))).ok);
        run(rig, 512, 4);
        CHECK(gb->config_.highpass == SameBoyHighpass::Off);
        CHECK(gb->config_.idleSkip == SameBoyIdleSkip::On);  // dropped by the last document: as the first one left it
        CHECK(gb->serialOutCapture() == SerialOutCapture::Listen);
    }
}

TEST_CASE("a Game Boy node's settings commit, and every knob it applies in place, allocate nothing on the block thread",
          "[engine-graph][system-node][settings]") {
    // Only a model's restart allocates, as it did through the command ring. (A pack core's region reset allocates
    // too; its own cases hold that, in the pack's repo.)
    NodeRig rig(kRate);
    REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, kGbDmg))).ok);
    const auto* const gb = dynamic_cast<const SameBoySystem*>(rig.builtCore(1));
    REQUIRE(gb != nullptr);
    Lanes out(2);
    const rp_transport t{kRate, 120.0, 0.0, 0};
    for (int b = 0; b < 8; ++b) rig.host->processBlock(512, t, out.ptrs.data(), 2);
    rig.host->setAudioThreadOwns(true);  // so the commit happens in a block, as it does under an audio thread
    REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot(
                                              "rp.sameboy.gb", 1,
                                              R"("model":"dmgB","fastBoot":true,"highpass":"off",)"
                                              R"("colorCorrection":"modernAccurate","dmgPalette":"gbl",)"
                                              R"("lightTemperature":0.5,"serialOutCapture":"listen")")))
                .ok);
    rp::test::beginCountingAllocations();
    for (int b = 0; b < 2; ++b) rig.host->processBlock(512, t, out.ptrs.data(), 2);
    const auto counted = rp::test::endCountingAllocations();
    rig.host->setAudioThreadOwns(false);
    CHECK(counted.allocations == 0);
    CHECK(counted.frees == 0);
    CHECK(gb->config_.highpass == SameBoyHighpass::Off);
    CHECK(gb->config_.dmgPalette == SameBoyDmgPalette::Gbl);
    CHECK(gb->serialOutCapture() == SerialOutCapture::Listen);
}

TEST_CASE("a Game Boy node takes knob edits published while an audio thread runs its blocks", "[engine-graph][system-node][settings]") {
    // The race check for the settings path under ThreadSanitizer (build-tsan/): each edit is planned on this thread,
    // never waiting, while the audio thread commits the last one and applies it, and the plans it hands back are freed
    // here with the settings they held.
    NodeRig rig(kRate);
    REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, kGbDmg))).ok);
    const auto* const gb = dynamic_cast<const SameBoySystem*>(rig.builtCore(1));
    REQUIRE(gb != nullptr);
    const char* const palettes[] = {"grey", "dmg", "mgb", "gbl"};
    const char* const captures[] = {"off", "listen", "drive"};
    const auto edit = [&](int i) {
        return knobbed("rp.sameboy.gb",
                       rig.boot("rp.sameboy.gb", 1,
                                gbDmg(std::string(R"("dmgPalette":")") + palettes[i % 4] + R"(","serialOutCapture":")" +
                                      captures[i % 3] + R"(","highpass":")" + (i % 2 ? "off" : "accurate") +
                                      R"(","lightTemperature":)" + std::to_string((i % 5) * 0.25 - 0.5))));
    };
    std::atomic<bool> running{true};
    std::atomic<int>  blocks{0};
    rig.host->setAudioThreadOwns(true);
    std::thread audio([&] {
        Lanes out(2);
        const rp_transport t{kRate, 120.0, 0.0, 0};
        while (running.load(std::memory_order_acquire)) {
            rig.host->processBlock(256, t, out.ptrs.data(), 2);
            blocks.fetch_add(1, std::memory_order_release);
        }
    });
    int accepted = 0;
    constexpr int kEdits = 60;
    for (int i = 0; i < kEdits; ++i) {
        accepted += rig.set(edit(i)).ok ? 1 : 0;
        rig.host->reclaim();
        const int seen = blocks.load(std::memory_order_acquire);
        while (blocks.load(std::memory_order_acquire) < seen + 2) std::this_thread::yield();  // let a block or two run
    }
    running.store(false, std::memory_order_release);
    audio.join();
    rig.host->setAudioThreadOwns(false);
    CHECK(accepted == kEdits);
    run(rig);  // whatever the audio thread left unapplied
    CHECK(gb->config_.dmgPalette == SameBoyDmgPalette::Gbl);  // the last edit's, 59
    CHECK(gb->serialOutCapture() == SerialOutCapture::Drive);
    CHECK(gb->config_.highpass == SameBoyHighpass::Off);
    CHECK(gb->config_.lightTemperature == 0.5);
}

// ---- params -----------------------------------------------------------------------------------------------------
//
// A system node's params (docs/modular-graph-phase-c2-design.md sections 3 and 4): every type's gain, and the
// fixture console's level. The document's value reaches the core before its first block, and each change (setParam, or a
// document carrying another value) at the start of the block it lands in, as the core's own setter called directly
// there renders it, bit for bit; a value the core already has calls nothing.

namespace {

// Each param a registered type declares, as "<id> <type> <min>..<max> <default> <unit>".
std::vector<std::string> declaredParams(NodeRig& rig, const char* type) {
    const auto descriptor = rp::graph::parseJson(rig.registry.find(type)->type->descriptor(rig.registry.find(type)->type));
    REQUIRE(descriptor);
    const auto params = descriptor->to_object()->get("params")->to_array();
    REQUIRE(params);
    std::vector<std::string> out;
    for (const auto& p : *params) {
        const auto o = *p.to_object();
        const auto num = [&](const char* key) { return rp::graph::jsNumber(*o.get(key)->to_double()); };
        out.push_back(*o.get("id")->to_string() + " " + *o.get("type")->to_string() + " " + num("min") + ".." + num("max") +
                      " " + num("default") + " " + *o.get("unit")->to_string());
    }
    return out;
}

}  // namespace

TEST_CASE("every system node takes its gain as a param, and the fixture console its level and expansion volume",
          "[engine-graph][system-node][params]") {
    NodeRig rig(kRate);
    CHECK(declaredParams(rig, "rp.sameboy.gb") == std::vector<std::string>{"gain float -90..12 0 dB"});
    CHECK(declaredParams(rig, "rp.consolefix.tone") ==
          std::vector<std::string>{"gain float -90..12 0 dB", "level int 0..200 100 %",
                                   "expansionVolume int 0..200 100 %"});
}

TEST_CASE("a system node gives its core the document's params before the core's first block, and each change at the "
          "start of the block it lands in",
          "[engine-graph][system-node][params]") {
    std::uint64_t heard = kNever;

    SECTION("Game Boy") {
        NodeRig rig(kRate);
        auto direct = mgb(1), control = mgb(1);
        REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, kGbDmg), R"("gain":-12)")).ok);
        const auto* const gb = dynamic_cast<const SameBoySystem*>(rig.builtCore(1));
        REQUIRE(gb != nullptr);
        // Planned and activated, but a node reads its params in a block: the core has the value as that block starts.
        CHECK(gb->config_.gainDb == 0.0f);
        direct->setGainDb(-12.0f, true);  // the node snaps its first value in
        Direct d({direct.get()}, 2, {{0, 1}}), c({control.get()}, 2, {{0, 1}});
        CHECK(compare(rig, d, 3.0, once(1.0, [&] {
                  REQUIRE(rig.host->setParam("sys", "gain", -3.0));
                  direct->setGainDb(-3.0f);
              }), &c, &heard) == "");
        CHECK(heard < static_cast<std::uint64_t>(1.0 * kRate));  // the document's gain, on the boot chime
        CHECK(gb->config_.gainDb == -3.0f);
        CHECK(sounds(d));
    }
    SECTION("fixture console, its level in whole percent") {
        NodeRig rig(kRate);
        auto direct = tone(1);
        REQUIRE(rig.set(knobbed("rp.consolefix.tone", rig.boot("rp.consolefix.tone", 1), R"("gain":-6,"level":40)")).ok);
        auto* const core = dynamic_cast<rp::consolefix::ToneSystem*>(rig.builtCore(1));
        REQUIRE(core != nullptr);
        direct->setGainDb(-6.0f, true);  // the node snaps its first value in
        direct->setLevel(40);
        Direct d({direct.get()}, 2, {{0, 1}});
        auto edit = once(0.5, [&] {
            REQUIRE(rig.host->setParam("sys", "level", 150.6));  // rounded up, not truncated, as an int param's value is
            REQUIRE(rig.host->setParam("sys", "gain", 3.0));
            direct->setLevel(151);
            direct->setGainDb(3.0f, false);
        });
        auto note = afterBoot(*direct, *core, 0.1);
        CHECK(compare(rig, d, 1.0, [&](std::uint64_t at) { note(at); edit(at); }) == "");
        CHECK(core->gainDb() == 3.0f);
        CHECK(ramByte(*core, rp::consolefix::kRamLevel) == 151);  // not 40, not 100, and not the truncated 150
        CHECK(ramByte(*core, rp::consolefix::kRamGainDb) == 3);
        CHECK(sounds(d));
    }
}

TEST_CASE("a published param value the core already has changes nothing, and another value lands at the start of its "
          "plan's first block",
          "[engine-graph][system-node][params]") {
    NodeRig rig(kRate);
    auto direct = mgb(1);
    REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, kGbDmg))).ok);
    Direct d({direct.get()}, 2, {{0, 1}});
    auto live = once(0.3, [&] {
        REQUIRE(rig.host->setParam("sys", "gain", -12.0));
        direct->setGainDb(-12.0f);
    });
    // The store's next publish, for whatever reason, carries the value it set live: nothing moves.
    auto same = once(0.6, [&] {
        REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, gbDmg(R"("dmgPalette":"dmg")")), R"("gain":-12)"))
                    .ok);
    });
    // A document dropping the param leaves the stream, and the core, where they were.
    auto dropped = once(0.9, [&] {
        REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, gbDmg(R"("dmgPalette":"dmg")")))).ok);
    });
    auto other = once(1.2, [&] {
        REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, kGbDmg), R"("gain":-1.5)")).ok);
        direct->setGainDb(-1.5f);
    });
    CHECK(compare(rig, d, 2.0, [&](std::uint64_t at) { live(at); same(at); dropped(at); other(at); }) == "");
    CHECK(sounds(d));
}

TEST_CASE("a param edit, live or published, allocates nothing on the block thread", "[engine-graph][system-node][params]") {
    NodeRig rig(kRate);
    REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, kGbDmg))).ok);
    const auto* const gb = dynamic_cast<const SameBoySystem*>(rig.builtCore(1));
    REQUIRE(gb != nullptr);
    Lanes out(2);
    const rp_transport t{kRate, 120.0, 0.0, 0};
    for (int b = 0; b < 8; ++b) rig.host->processBlock(512, t, out.ptrs.data(), 2);
    rig.host->setAudioThreadOwns(true);  // so each edit lands in a block, as it does under an audio thread
    REQUIRE(rig.host->setParam("sys", "gain", -6.0));
    rp::test::beginCountingAllocations();
    for (int b = 0; b < 2; ++b) rig.host->processBlock(512, t, out.ptrs.data(), 2);
    auto counted = rp::test::endCountingAllocations();
    CHECK(counted.allocations == 0);
    CHECK(counted.frees == 0);
    CHECK(gb->config_.gainDb == -6.0f);
    REQUIRE(rig.set(knobbed("rp.sameboy.gb", rig.boot("rp.sameboy.gb", 1, kGbDmg), R"("gain":-3)")).ok);
    rp::test::beginCountingAllocations();
    for (int b = 0; b < 2; ++b) rig.host->processBlock(512, t, out.ptrs.data(), 2);
    counted = rp::test::endCountingAllocations();
    rig.host->setAudioThreadOwns(false);
    CHECK(counted.allocations == 0);
    CHECK(counted.frees == 0);
    CHECK(gb->config_.gainDb == -3.0f);
}

TEST_CASE("a wire's value reaches the fixture console's params clamped to their ranges",
          "[engine-graph][system-node][params]") {
    // The same as the case above on a console with a whole-percent param: the gain and the level, each driven by a
    // wire of its own, land at the range's end for a value past it, an infinity included. The core's defaults (0 dB,
    // 100 %) are inside both ranges, so each result is a value a wire moved.
    const auto driven = [](bool infinite, double level) {
        NodeRig rig(kRate);
        const std::string value = R"({"level":)" + rp::graph::jsNumber(level) +
                                  (infinite ? R"(,"infinite":true)" : "") + "}";
        const std::string doc = R"({"nodes":[{"id":"gain","type":"rp.test.level","settings":)" + value +
                                R"(},{"id":"pct","type":"rp.test.level","settings":)" + value +
                                R"(},{"id":"sys","type":"rp.consolefix.tone","settings":{)" +
                                rig.boot("rp.consolefix.tone", 1) +
                                R"(}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],)" +
                                R"("wires":[{"from":"gain.out","to":"sys.gain"},{"from":"pct.out","to":"sys.level"},)" +
                                R"({"from":"sys.mix","to":"out.out.1-2"}]})";
        REQUIRE(rig.set(doc).ok);
        auto* const core = dynamic_cast<rp::consolefix::ToneSystem*>(rig.builtCore(1));
        REQUIRE(core != nullptr);
        Lanes out(2);
        const rp_transport t{kRate, 120.0, 0.0, 0};
        for (int b = 0; b < 3; ++b) rig.host->processBlock(256, t, out.ptrs.data(), 2);
        return std::pair{core->gainDb(), static_cast<unsigned>(ramByte(*core, rp::consolefix::kRamLevel))};
    };
    CHECK(driven(false, 1e9) == std::pair{12.0f, 200u});
    CHECK(driven(false, -1e9) == std::pair{-90.0f, 0u});
    CHECK(driven(true, 1.0) == std::pair{12.0f, 200u});
    CHECK(driven(true, -1.0) == std::pair{-90.0f, 0u});
}

TEST_CASE("a system node takes param edits made while an audio thread runs its blocks",
          "[engine-graph][system-node][params][sanitizer]") {
    // The race check for the params path under ThreadSanitizer (build-tsan/): live edits and documents carrying a value
    // from this thread, while the audio thread drains them and the node applies the latest. The fixture console has
    // two params (its gain and its whole-percent level), each applied from the audio thread's block.
    NodeRig rig(kRate);
    REQUIRE(rig.set(knobbed("rp.consolefix.tone", rig.boot("rp.consolefix.tone", 1))).ok);
    auto* const core = dynamic_cast<rp::consolefix::ToneSystem*>(rig.builtCore(1));
    REQUIRE(core != nullptr);
    std::atomic<bool> running{true};
    std::atomic<int>  blocks{0};
    rig.host->setAudioThreadOwns(true);
    std::thread audio([&] {
        Lanes out(2);
        const rp_transport t{kRate, 120.0, 0.0, 0};
        while (running.load(std::memory_order_acquire)) {
            rig.host->processBlock(256, t, out.ptrs.data(), 2);
            blocks.fetch_add(1, std::memory_order_release);
        }
    });
    int accepted = 0;
    constexpr int kEdits = 60;
    for (int i = 0; i < kEdits; ++i) {
        const double gain = -(i % 30), percent = 100 + i;
        const std::string values = R"("gain":)" + rp::graph::jsNumber(gain) + R"(,"level":)" + rp::graph::jsNumber(percent);
        const bool ok = i % 10 == 9 ? rig.set(knobbed("rp.consolefix.tone", rig.boot("rp.consolefix.tone", 1), values)).ok
                                    : rig.host->setParam("sys", "gain", gain) && rig.host->setParam("sys", "level", percent);
        accepted += ok ? 1 : 0;
        rig.host->reclaim();
        const int seen = blocks.load(std::memory_order_acquire);
        while (blocks.load(std::memory_order_acquire) < seen + 2) std::this_thread::yield();
    }
    running.store(false, std::memory_order_release);
    audio.join();
    rig.host->setAudioThreadOwns(false);
    CHECK(accepted == kEdits);
    run(rig);
    CHECK(core->gainDb() == -29.0f);  // the last edit's, 59
    CHECK(ramByte(*core, rp::consolefix::kRamLevel) == 159);
}
