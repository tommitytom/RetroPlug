// A system node builds its core from its settings (docs/modular-graph-phase-c3-design.md sections 3 and 5): from the
// ROM resource they name, giving it back at reclaim, through a build function the engine names no console for; a refused
// plan leaves nothing behind; and the snapshot registry publishes and claims what the built cores hold.
//
// Run via `pnpm test:plugin engine-graph`.

#include <algorithm>
#include <iterator>
#include <memory>
#include <optional>
#include <string>
#include <thread>
#include <utility>
#include <vector>

#include <catch2/catch_test_macros.hpp>

#include "ConsoleFixture.hpp"
#include "GraphDocs.hpp"
#include "NodeRig.hpp"
#include "TestDevices.hpp"
#include "graph/Packages.hpp"
#include "transport/FrameBufferTriple.hpp"
#include "transport/MidiTypes.hpp"
#include "host/HostServices.hpp"
#include "host/IdleReclaimProbe.hpp"
#include "host/engine/DspCommand.hpp"
#include "host/engine/Engine.hpp"
#include "host/engine/EngineInvoker.hpp"
#include "host/rpc/EngineRpcService.hpp"
#include "launchpad/harness/HarnessSurfaceLink.hpp"
#include "system/SystemBuild.hpp"
#include "system/SystemNode.hpp"
#include "system/sameboy/SameBoyBackend.hpp"
#include "system/sameboy/SameBoyConfig.hpp"
#include "system/sameboy/SameBoySystem.hpp"
#include "EngineGraphRig.hpp"

using rp::host::test::readFile;

using namespace engine_graph_rig;

// ---- a system node builds its core from its settings (docs/modular-graph-phase-c3-design.md sections 3 and 5) -------

namespace {

// A stereo document placing one system node that builds its own core: sys-<id> names `system` and its ROM resource,
// with whatever construct-time settings or params the case adds.
std::string builtDoc(SystemId id, const char* type, std::uint32_t rom, const std::string& extra = "",
                     const std::string& params = "") {
    const std::string node = "sys-" + std::to_string(id);
    const std::string settings = R"({"system":)" + std::to_string(id) + R"(,"rom":"res:)" + std::to_string(rom) + "\"" +
                                 (extra.empty() ? "" : "," + extra) + "}";
    return R"({"nodes":[{"id":")" + node + R"(","type":")" + type + R"(","settings":)" + settings +
           (params.empty() ? "" : R"(,"params":)" + params) +
           R"(},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
                "wires":[{"from":")" + node + R"(.mix","to":"out.out.1-2"}]})";
}

Engine::GraphRequest builtRequest(std::string document, std::vector<SystemId> slots) {
    return rp::host::test::graphRequest(std::move(document), std::move(slots));
}

// The one reason a refusal gives, as "node: code: message".
std::string refusal(const Engine::GraphResult& r) {
    if (r.ok || r.errors.size() != 1) return r.ok ? "ok" : std::to_string(r.errors.size()) + " errors";
    const auto& e = r.errors.front();
    return e.nodeId + ": " + e.code + ": " + e.message;
}

// A core that publishes nothing: claiming a snapshot slot for one costs no boot, so 64 of them can fill the pool.
class EmptyCore final : public SystemBase {
public:
    explicit EmptyCore(SystemId id) : SystemBase(id) {}
    void onActivate(double) override {}
    void onSampleRateChanged(double) override {}
};

// A console package the test owns (docs/modular-graph-phase-f2-design.md section 8): a type that declares category
// "system", on the system package's SystemNode template, over a stub core and a build function of its own. Nothing in
// the engine names it; what places it is the descriptor, and what builds its core is the function its own request
// carries.

// What that console's build function reads from the request: the node's `tag` knob, so a case can hold that the config
// its settings made reached its own build.
struct FixtureConfig {
    int tag = 0;
};

// The stub core: silence, and one stereo stream. The node zeroes the lanes before finishBlock, so this writes nothing,
// and counts what it was asked so a case can hold that its triad ran.
class StubCore final : public SystemBase {
public:
    StubCore(SystemId id, int tag) : SystemBase(id), tag_(tag) { ++live; }
    ~StubCore() override { --live; }

    void onActivate(double) override { activated_ = true; }
    void onSampleRateChanged(double) override {}
    void channelLayoutInto(rp::Sink<ChannelStream> out) const override { out(ChannelStream{"Mix", true}); }
    void finishBlock(const AudioBlockInfo&, float* const*, std::size_t) override { ++blocks_; }

    int  tag() const { return tag_; }
    bool activated() const { return activated_; }
    int  blocks() const { return blocks_; }

    // How many stub cores exist: a case holds that the host destroyed the one it built when its plan went.
    static inline int live = 0;

private:
    int  tag_;
    bool activated_ = false;
    int  blocks_ = 0;
};

// The console's build: what every console's does, in a few lines. It reads its config, builds the core from it and
// activates the core at the plan's rate, so the host gets the core exactly as an activated one is (SystemBuild.hpp).
std::unique_ptr<SystemBase> buildFixtureCore(SystemId id, const SystemBuildRequest& request, double sampleRate,
                                             rp_error*) {
    const auto* cfg = static_cast<const FixtureConfig*>(request.config);
    auto core = std::make_unique<StubCore>(id, cfg ? cfg->tag : -1);
    core->onActivate(sampleRate);
    return core;
}

// The fixture console's settings: the shared fields a system node has, and the console's one construct-time knob.
struct FixtureSettings {
    std::uint64_t              system = 0;
    rp::resource_ref<"rom">    rom;
    rp::resource_ref<"sram">   sram;
    rp::resource_ref<"state">  state;
    std::optional<std::string> romName;
    std::optional<int>         tag;

    struct Key {
        std::uint64_t              system = 0;
        std::optional<std::string> romName;
        std::optional<int>         tag;
        bool operator==(const Key&) const = default;
    };
    Key key() const { return {system, romName, tag}; }

    struct Applied {};
    Applied liveKnobs() const { return {}; }
};

struct FixturePorts {
    struct {
        rp::bytes_in  serialIn;
        rp::events_in midi;
        rp::bytes_in  bytes;
        rp::events_in buttons;
    } inputs;
    struct { rp::audio_out<rp::stereo> mix; } outputs;
    struct { rp::host::GainParam gain; } params;
};

// One node type per build function the package offers: the console's, and one that names none, which is the request the
// host refuses before a build.
template <SystemBuildFn Build>
struct FixtureConsole : rp::host::SystemNode<FixtureConsole<Build>, StubCore, FixtureSettings>, FixturePorts {
    static constexpr const char* id = Build ? "rp.test.fixture-console" : "rp.test.fixture-console-no-build";
    static constexpr const char* name = Build ? "Fixture console" : "Fixture console with no build";
    static constexpr const char* category = "system";
    static constexpr SystemBuildFn kBuild = Build;

    // The console has one stream: the mix, as lanes 0 and 1.
    std::size_t lanes(const rp::Block& b, std::array<float*, 2 * rp::host::kMaxOutputs>& out) const {
        out[0] = b.output(0).u.audio.channels[0];
        out[1] = b.output(0).u.audio.channels[1];
        return 2;
    }
    static FixtureConfig config(const FixtureSettings& s) { return FixtureConfig{s.tag.value_or(0)}; }
};

// A node type that declares category "system" and builds nothing. The category is the promise the engine trusts (it
// recognizes a system node by it and reads its core back from the plan's slot), so a type that never calls
// rp.host.systems/3 is the promise broken, and the engine refuses the document rather than publish a plan whose slot for
// it is null.
struct NoCorePorts {
    struct {} inputs;
    struct { rp::audio_out<rp::stereo> mix; } outputs;
    struct {} params;
};

struct FixtureConsoleWithoutCore : NoCorePorts {
    struct Settings { std::uint64_t system = 0; };

    static constexpr const char* id = "rp.test.fixture-console-no-core";
    static constexpr const char* name = "Fixture console that builds nothing";
    static constexpr const char* category = "system";
    static constexpr const char* version = "1.0.0";

    void process(const rp::Block&) noexcept {}
};

// A node type that builds a core but declares no category: a third party's own node, written without SystemNode<> (whose
// compile-time check refuses the omission). The engine recognizes a system node by the category its descriptor declares,
// so a core built by a type that omits it has no slot in the plan's table: the engine refuses such a document, naming
// the type, rather than publish a plan whose table cannot reach the core the node built.
struct FixtureConsoleWithoutCategory : NoCorePorts {
    struct Settings { std::uint64_t system = 0; };

    static constexpr const char* id = "rp.test.fixture-console-no-category";
    static constexpr const char* name = "Fixture console with no category";
    static constexpr const char* version = "1.0.0";
    static constexpr SystemBuildFn kBuild = buildFixtureCore;

    const rp::host::HostSystems* systems = nullptr;
    std::uint64_t                system = 0;

    void bind_host(const rp_host* h) noexcept {
        systems = static_cast<const rp::host::HostSystems*>(h->get_interface(h, RP_HOST_SYSTEMS_INTERFACE));
    }
    void on_settings(const Settings& s) noexcept { system = s.system; }
    void activate(double, std::uint32_t) {
        SystemBuildRequest request;
        request.build = kBuild;
        request.nodeType = id;
        rp_error err{};
        if (!systems->build(systems->ctx, system, &request, &err))
            throw std::runtime_error(err.message[0] ? std::string(err.message) : std::string("the core did not build"));
    }
    void process(const rp::Block&) noexcept {}
};

const rp_package* fixtureConsolePackage() {
    static const rp_node_type* const kTypes[] = {rp::node_type<FixtureConsole<buildFixtureCore>>(),
                                                 rp::node_type<FixtureConsole<nullptr>>(),
                                                 rp::node_type<FixtureConsoleWithoutCore>(),
                                                 rp::node_type<FixtureConsoleWithoutCategory>()};
    static const rp_package kPackage{RP_ABI_VERSION, R"({"id":"rp.test.fixture","version":"1.0.0"})",
                                     static_cast<std::uint32_t>(std::size(kTypes)), kTypes};
    return &kPackage;
}

// A core whose savestate is `size` bytes, changed at every capture: all a snapshot claim sizes from and a publish
// copies, with no emulation and nothing else in it, so two threads driving the registry meet only where it has them
// meet.
class StateCore final : public SystemBase {
public:
    StateCore(SystemId id, std::size_t size) : SystemBase(id), state_(size, 0) {}
    void onActivate(double) override {}
    void onSampleRateChanged(double) override {}
    void saveStateInto(rp::ByteSink out) const override { out(state_.data(), state_.size()); }

protected:
    std::size_t stateSnapshotSize() const override { return state_.size(); }
    bool captureStateSnapshot(std::vector<std::uint8_t>& dst) override {
        ++state_[0];
        dst.assign(state_.begin(), state_.end());
        return true;
    }

private:
    std::vector<std::uint8_t> state_;
};

}  // namespace

TEST_CASE("a system node builds its core from its system and ROM resource, and gives it all back at reclaim",
          "[engine-graph][b2][systems]") {
    Engine e(kRate);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    CHECK(e.setGraph(builtRequest(builtDoc(1, rp::host::test::kGbType, rom), {1})).ok);
    CHECK(e.findSystem(1) != nullptr);
    CHECK(dynamic_cast<SameBoySystem*>(e.findSystem(1)) != nullptr);
    CHECK(e.coreLive(1));
    CHECK(e.liveSystemCount() == 1);
    CHECK(e.registry().liveCount() == 1);
    CHECK(e.resourcePinCount(rom) == 1);  // the node's instance
    CHECK(e.ramSize(1) > 0);              // its snapshot slot is claimed and seeded by the build

    std::vector<float> lanes(2 * 256, 0.0f);
    float* outs[2] = {&lanes[0], &lanes[256]};
    e.processBlock(256, outs, 2);

    // The empty document takes it out: the plan it ran in is reclaimed, and with it the core, its slot and its pins.
    REQUIRE(e.setGraph(builtRequest(rp::host::test::stereoDocument({}), {})).ok);
    e.reclaim();
    CHECK_FALSE(e.coreLive(1));
    CHECK(e.liveSystemCount() == 0);
    CHECK(e.registry().liveCount() == 0);
    CHECK(e.resourcePinCount(rom) == 0);
}

TEST_CASE("a request that names no build function is refused with its own reason, claiming nothing",
          "[engine-graph][b2][systems]") {
    // The host builds what the request names, and a request that names no build function names no console: refused
    // before the build, so the refusal costs no snapshot slot, no live id and no core
    // (docs/modular-graph-phase-f2-design.md section 3). The fixture package's second type carries no build function,
    // which is the one way a request reaches the host without one: only a node's activation calls buildSystem.
    Engine e(kRate);
    REQUIRE(e.addNodePackage(fixtureConsolePackage()));
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, rp::host::test::kGbType, rom), {1})).ok);
    SystemBase* running = e.findSystem(1);
    REQUIRE(running != nullptr);
    const std::size_t cores = e.liveSystemCount(), slots = e.registry().liveCount();

    const auto r = e.setGraph(builtRequest(builtDoc(2, "rp.test.fixture-console-no-build", rom), {2}));
    CHECK(refusal(r) == "sys-2: activate-failed: the request names no build function (rp.host.systems/3)");
    CHECK_FALSE(e.coreLive(2));
    CHECK(e.findSystem(1) == running);
    CHECK(e.liveSystemCount() == cores);
    CHECK(e.registry().liveCount() == slots);
    CHECK(e.resourcePinCount(rom) == 1);  // the running plan's own node still holds it
}

TEST_CASE("a console package the engine has never heard of plans, builds, runs and frees its core",
          "[engine-graph][b2][systems]") {
    // The category is the whole of what the engine knows about a system node (docs/modular-graph-phase-f2-design.md
    // section 3): the fixture package is placed through the harness seam, its document names sys-<id> like any other
    // system node, and the engine builds, slots, runs and frees the core with no engine edit naming the console.
    Engine e(kRate);
    REQUIRE(e.addNodePackage(fixtureConsolePackage()));
    REQUIRE(StubCore::live == 0);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, "rp.test.fixture-console", rom, R"("tag":7)"), {1})).ok);

    auto* core = dynamic_cast<StubCore*>(e.findSystem(1));
    REQUIRE(core != nullptr);
    CHECK(core->tag() == 7);     // the config its settings made reached its own build function
    CHECK(core->activated());    // and the build activated it, as the contract says
    CHECK(StubCore::live == 1);
    CHECK(e.coreLive(1));
    CHECK(e.registry().liveCount() == 1);

    // A block runs it: the node's triad and finish reach the stub, and the lanes come back zeroed.
    std::vector<float> lanes(2 * 256, 1.0f);
    float* outs[2] = {&lanes[0], &lanes[256]};
    e.processBlock(256, outs, 2);
    CHECK(core->blocks() == 1);
    CHECK(std::all_of(lanes.begin(), lanes.end(), [](float f) { return f == 0.0f; }));

    // The reclaim frees it through the contract: the plan it ran in went with the empty document.
    REQUIRE(e.setGraph(builtRequest(rp::host::test::stereoDocument({}), {})).ok);
    e.reclaim();
    CHECK_FALSE(e.coreLive(1));
    CHECK(e.liveSystemCount() == 0);
    CHECK(e.registry().liveCount() == 0);
    CHECK(StubCore::live == 0);
    CHECK(e.resourcePinCount(rom) == 0);
}

TEST_CASE("a type that declares category \"system\" and builds no core refuses the document, publishing nothing",
          "[engine-graph][b2][systems]") {
    // The promise the category signs (docs/modular-graph-phase-f2-design.md section 3): a system node builds its core
    // through rp.host.systems/3 in its first activation, and the plan's slot for it is what the audio thread reads. A
    // document that places a type which builds nothing is refused before the plan is published, unwinding what its
    // nodes' activations built, and the plan already running is untouched. The document places a fixture console beside
    // the broken type, so the sibling's core, slot and pin are what the refusal has to give back: a single no-core node
    // would prove only that nothing was built.
    Engine e(kRate);
    REQUIRE(e.addNodePackage(fixtureConsolePackage()));
    REQUIRE(StubCore::live == 0);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, rp::host::test::kGbType, rom), {1})).ok);
    SystemBase* running = e.findSystem(1);
    REQUIRE(running != nullptr);
    const std::size_t cores = e.liveSystemCount(), slots = e.registry().liveCount();

    const std::string res = "res:" + std::to_string(rom);
    const std::string document =
        R"({"nodes":[{"id":"sys-2","type":"rp.test.fixture-console","settings":{"system":2,"rom":")" + res +
        R"("}},{"id":"sys-3","type":"rp.test.fixture-console-no-core","settings":{"system":3,"rom":")" + res +
        R"("}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
           "wires":[{"from":"sys-2.mix","to":"out.out.1-2"}]})";
    const auto r = e.setGraph(builtRequest(document, {2, 3}));
    CHECK(refusal(r) == "sys-3: no-core: declares category \"system\" and built no core: a system node builds its "
                        "core through rp.host.systems/3 in its first activation");
    // The sibling built, and the refusal unwound it: no core, no slot, no pin of its own.
    CHECK_FALSE(e.coreLive(2));
    CHECK(StubCore::live == 0);
    CHECK_FALSE(e.coreLive(3));
    CHECK(e.findSystem(1) == running);       // nothing of the refused plan was published
    CHECK(e.liveSystemCount() == cores);
    CHECK(e.registry().liveCount() == slots);  // nor did either node keep a snapshot slot
    CHECK(e.resourcePinCount(rom) == 1);       // the running plan's node still holds its ROM

    // The running plan runs a block, as it did.
    std::vector<float> lanes(2 * 256, 0.0f);
    float* outs[2] = {&lanes[0], &lanes[256]};
    e.processBlock(256, outs, 2);
}

TEST_CASE("a type that builds a core but declares no category is refused, naming the type",
          "[engine-graph][b2][systems]") {
    // The category is the promise the engine reads a system node by (docs/modular-graph-phase-f2-design.md section 3):
    // a type that builds through rp.host.systems/3 without declaring it builds a core that no slot of the plan's table
    // names. The SystemNode template refuses the omission at compile time; a third party's own node can still make it,
    // which is what this case drives. Refused at the activation that built the core, naming the type, with what the
    // build claimed given back: the plan already running is untouched.
    Engine e(kRate);
    REQUIRE(e.addNodePackage(fixtureConsolePackage()));
    REQUIRE(StubCore::live == 0);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, rp::host::test::kGbType, rom), {1})).ok);
    SystemBase* running = e.findSystem(1);
    REQUIRE(running != nullptr);
    const std::size_t cores = e.liveSystemCount(), slots = e.registry().liveCount();

    const std::string document =
        R"({"nodes":[{"id":"console","type":"rp.test.fixture-console-no-category",)"
        R"("settings":{"system":2}}],"wires":[]})";
    const auto r = e.setGraph(builtRequest(document, {}));
    CHECK(refusal(r) == "console: activate-failed: node type \"rp.test.fixture-console-no-category\" builds a core "
                        "but its descriptor does not declare category \"system\"");
    // The core the build made, the slot it claimed and the live id it took are given back.
    CHECK_FALSE(e.coreLive(2));
    CHECK(StubCore::live == 0);
    CHECK(e.findSystem(1) == running);
    CHECK(e.liveSystemCount() == cores);
    CHECK(e.registry().liveCount() == slots);
    CHECK(e.resourcePinCount(rom) == 1);  // the running plan's own node still holds it

    std::vector<float> lanes(2 * 256, 0.0f);
    float* outs[2] = {&lanes[0], &lanes[256]};
    e.processBlock(256, outs, 2);
}

TEST_CASE("a build that fails refuses the document and leaves the running plan, the pins and the slots as they were",
          "[engine-graph][b2][systems]") {
    Engine e(kRate);
    rp::host::test::addFixture(e);
    const std::uint32_t mgbRom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    const std::uint32_t foreignRom = e.putResource("rom", readFile(RP_CONSOLEFIX_ROM_PATH));
    REQUIRE(mgbRom != 0);
    REQUIRE(foreignRom != 0);
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, rp::host::test::kGbType, mgbRom), {1})).ok);
    const std::size_t cores = e.liveSystemCount(), slots = e.registry().liveCount();

    SECTION("a ROM the console's gate refuses") {
        const auto r = e.setGraph(builtRequest(builtDoc(2, rp::host::test::kGbType, foreignRom), {2}));
        CHECK_FALSE(r.ok);
        CHECK(refusal(r) == "sys-2: activate-failed: the ROM is not a Game Boy ROM");
        CHECK_FALSE(e.coreLive(2));
        CHECK(e.resourcePinCount(foreignRom) == 0);  // pinned at create, dropped as the refused plan unwinds
    }
    SECTION("an id a live core still holds") {
        // The fixture console under the Game Boy's id is a different node, so it is a fresh instance that builds: the
        // id the older instance still holds refuses the build rather than sharing the core. The refused core is the
        // fixture's, whose 16-byte work RAM is far below the Game Boy's, so a slot answered by the wrong core changes
        // the size the registry publishes.
        const std::uint32_t otherRom = e.putResource("rom", readFile(RP_CONSOLEFIX_ROM_PATH));
        const std::uint32_t ram = e.ramSize(1);
        REQUIRE(ram > 0);
        const auto r = e.setGraph(builtRequest(builtDoc(1, rp::host::test::kFixtureType, otherRom), {1}));
        CHECK_FALSE(r.ok);
        CHECK(refusal(r) == "sys-1: activate-failed: system 1 is live");
        CHECK(e.ramSize(1) == ram);  // the live core's slot, not one a released second claim freed for the fixture
        CHECK(e.resourcePinCount(otherRom) == 0);
    }
    SECTION("two nodes naming one system") {
        // Both would have to be sys-2, so the node ids repeat; naming one system twice is what the document is refused
        // for, before the planner reaches the repeated id.
        const std::string settings = R"({"system":2,"rom":"res:)" + std::to_string(mgbRom) + R"("})";
        const std::string document =
            R"({"nodes":[{"id":"sys-2","type":"rp.sameboy.gb","settings":)" + settings + "}," +
            R"({"id":"sys-2","type":"rp.sameboy.gb","settings":)" + settings + R"(}],"wires":[]})";
        const auto r = e.setGraph(builtRequest(document, {2}));
        CHECK_FALSE(r.ok);
        CHECK(refusal(r) == ": slots: two system nodes name system 2");
    }
    SECTION("a node naming no system, and a system that is not an id") {
        const auto neither = e.setGraph(builtRequest(
            R"({"nodes":[{"id":"sys-2","type":"rp.sameboy.gb","settings":{}}],"wires":[]})", {2}));
        CHECK(refusal(neither) ==
              "sys-2: settings-invalid: a system node names the system it builds ({\"system\": <id>, \"rom\": \"res:N\"})");
        // A `system` field that is not a system id is the document's mistake, said by the slots check.
        const auto outOfRange = e.setGraph(builtRequest(
            R"({"nodes":[{"id":"sys-2","type":"rp.sameboy.gb","settings":{"system":99999999999,"rom":"res:)" +
                std::to_string(mgbRom) + R"("}}],"wires":[]})", {2}));
        CHECK(refusal(outOfRange) == "sys-2: slots: a system node's system is a system id, 1 to 4294967295");
    }

    // Every section: the running plan, its core, its slot and the pins are exactly what they were.
    CHECK(e.coreLive(1));
    CHECK(e.findSystem(1) != nullptr);
    CHECK(e.liveSystemCount() == cores);
    CHECK(e.registry().liveCount() == slots);
    CHECK(e.resourcePinCount(mgbRom) == 1);
}

TEST_CASE("a frame triple's version moves by two on each publish, and a seeded one starts past its seed",
          "[engine-graph][systems]") {
    std::vector<std::uint32_t> px(8);
    FrameBufferTriple fresh(4, 2);
    CHECK(fresh.version() == 0);
    CHECK_FALSE(fresh.readInto(px.data(), 8));  // never published
    fresh.publish();
    CHECK(fresh.version() == 2);
    CHECK(fresh.readInto(px.data(), 8));
    fresh.publish();
    CHECK(fresh.version() == 4);

    // A replacement triple for the same system continues past the old one's versions; an odd seed rounds up.
    FrameBufferTriple seeded(4, 2, 7);
    CHECK(seeded.version() == 8);
    CHECK_FALSE(seeded.readInto(px.data(), 8));  // still never published, whatever its seed
    seeded.publish();
    CHECK(seeded.version() == 10);
    CHECK(seeded.readInto(px.data(), 8));
}

// A core with a framebuffer and nothing else: a case publishes its frames by hand.
class FrameCore final : public SystemBase {
public:
    explicit FrameCore(SystemId id) : SystemBase(id), frames_(4, 2) {}
    void onActivate(double) override {}
    void onSampleRateChanged(double) override {}
    FrameBufferTriple* framebuffer() override { return &frames_; }
    void publishFrame() { frames_.publish(); }

private:
    FrameBufferTriple frames_;
};

TEST_CASE("the registry copies a core frame only when the core published a new one", "[engine-graph][systems]") {
    SnapshotRegistry registry;
    FrameCore core(7);
    REQUIRE(registry.claim(7, core));
    registry.publishSystem(core, 64, kRate);
    CHECK_FALSE(registry.readFrame(7).published);  // the core has drawn nothing, so nothing was copied
    core.publishFrame();
    registry.publishSystem(core, 64, kRate);
    const SnapshotRegistry::Frame first = registry.readFrame(7);
    REQUIRE(first.published);
    CHECK(first.version != 0);
    CHECK(first.data.size() == 4u * 2u * 4u);

    // Blocks with no new core frame leave the owned copy, and its version, where they were.
    for (int i = 0; i < 3; ++i) registry.publishSystem(core, 64, kRate);
    const SnapshotRegistry::Frame still = registry.readFrameIfChanged(7, first.version);
    CHECK(still.published);
    CHECK(still.unchanged);
    CHECK(still.data.empty());
    CHECK(still.version == first.version);

    // A new core frame moves it, and version 0 always copies.
    core.publishFrame();
    registry.publishSystem(core, 64, kRate);
    const SnapshotRegistry::Frame next = registry.readFrameIfChanged(7, first.version);
    CHECK_FALSE(next.unchanged);
    CHECK(next.version > first.version);
    CHECK(next.data.size() == 4u * 2u * 4u);
    CHECK(registry.readFrameIfChanged(7, 0).data.size() == 4u * 2u * 4u);
    registry.release(7);
}

TEST_CASE("a system rebuilt under the same id continues its frame versions past the old core's",
          "[engine-graph][systems]") {
    // A rebuild releases the slot and claims a new one for the same id, and a new owned triple counting from 0 again
    // would let a reader holding the old core's version be told "unchanged" about the new core's picture.
    SnapshotRegistry registry;
    auto old = std::make_unique<FrameCore>(7);
    REQUIRE(registry.claim(7, *old));
    for (int i = 0; i < 20; ++i) {
        old->publishFrame();
        registry.publishSystem(*old, 64, kRate);
    }
    const SnapshotRegistry::Frame before = registry.readFrame(7);
    REQUIRE(before.published);
    registry.release(7);
    old.reset();

    FrameCore rebuilt(7);
    REQUIRE(registry.claim(7, rebuilt));
    // Claimed but not yet rendered: no pixels, so no version a caller could hold.
    const SnapshotRegistry::Frame cold = registry.readFrame(7);
    CHECK_FALSE(cold.published);
    CHECK(cold.version == 0);
    rebuilt.publishFrame();
    registry.publishSystem(rebuilt, 64, kRate);
    const SnapshotRegistry::Frame after = registry.readFrameIfChanged(7, before.version);
    CHECK(after.published);
    CHECK_FALSE(after.unchanged);
    CHECK(after.data.size() == 4u * 2u * 4u);
    CHECK(after.version > before.version);
    registry.release(7);
}

TEST_CASE("a reused slot copies the new core's first frame even when its version equals the old core's last",
          "[engine-graph][systems]") {
    SnapshotRegistry registry;
    auto old = std::make_unique<FrameCore>(7);
    REQUIRE(registry.claim(7, *old));
    for (int i = 0; i < 5; ++i) old->publishFrame();
    registry.publishSystem(*old, 64, kRate);
    REQUIRE(registry.readFrame(7).published);
    const std::uint64_t oldVersion = old->framebuffer()->version();
    registry.release(7);
    old.reset();

    // The new core reaches the very version the old one stopped at before its first block publishes.
    FrameCore rebuilt(7);
    REQUIRE(registry.claim(7, rebuilt));
    for (int i = 0; i < 5; ++i) rebuilt.publishFrame();
    REQUIRE(rebuilt.framebuffer()->version() == oldVersion);
    registry.publishSystem(rebuilt, 64, kRate);
    CHECK(registry.readFrame(7).published);
    registry.release(7);
}

TEST_CASE("a full snapshot pool refuses the build, and the core it built is dropped", "[engine-graph][b2][systems]") {
    Engine e(kRate);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    std::vector<std::unique_ptr<EmptyCore>> stubs;
    for (std::uint32_t i = 0; i < SnapshotRegistry::kSlotCount; ++i) {
        stubs.push_back(std::make_unique<EmptyCore>(1000 + i));
        REQUIRE(e.registry().claim(1000 + i, *stubs.back()));
    }
    const auto r = e.setGraph(builtRequest(builtDoc(3, rp::host::test::kGbType, rom), {3}));
    CHECK(refusal(r) == "sys-3: activate-failed: the snapshot pool is full");
    CHECK_FALSE(e.coreLive(3));
    CHECK(e.liveSystemCount() == 0);
    CHECK(e.registry().liveCount() == SnapshotRegistry::kSlotCount);
    CHECK(e.resourcePinCount(rom) == 0);
    for (std::uint32_t i = 0; i < SnapshotRegistry::kSlotCount; ++i) e.registry().release(1000 + i);
    stubs.clear();
    CHECK(e.registry().liveCount() == 0);
    // The pool has room again: the same document builds.
    CHECK(e.setGraph(builtRequest(builtDoc(3, rp::host::test::kGbType, rom), {3})).ok);
    CHECK(e.coreLive(3));
}

TEST_CASE("a construct-time field is applied by building a new core, which an id an older one holds refuses",
          "[engine-graph][b2][systems]") {
    Engine e(kRate);
    rp::host::test::addFixture(e);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_CONSOLEFIX_ROM_PATH));
    const char* const fixture = rp::host::test::kFixtureType;
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, fixture, rom, R"("layout":"mix")"), {1})).ok);
    auto* first = dynamic_cast<rp::consolefix::ToneSystem*>(e.findSystem(1));
    REQUIRE(first != nullptr);
    CHECK(first->exportMode() == 0);
    const std::size_t cores = e.liveSystemCount(), slots = e.registry().liveCount();

    // The same id: the older instance still holds it, so the build refuses rather than sharing the core.
    const auto sameId = e.setGraph(builtRequest(builtDoc(1, fixture, rom, R"("layout":"voices")"), {1}));
    CHECK(refusal(sameId) == "sys-1: activate-failed: system 1 is live");
    CHECK(e.findSystem(1) == first);  // the running plan still runs the same core
    CHECK(first->exportMode() == 0);

    // A new id, as TS rebuilds: the new core is built with the new field.
    REQUIRE(e.setGraph(builtRequest(builtDoc(2, fixture, rom, R"("layout":"voices")"), {2})).ok);
    auto* second = dynamic_cast<rp::consolefix::ToneSystem*>(e.findSystem(2));
    REQUIRE(second != nullptr);
    CHECK(second->exportMode() == 3);
    // Quiescent, so publishing the new plan freed the old one with it: one core and one slot, as before the rebuild,
    // and the ROM pinned once (the new plan's node, and only it).
    CHECK(e.liveSystemCount() == cores);
    CHECK(e.registry().liveCount() == slots);
    CHECK(e.resourcePinCount(rom) == 1);
    CHECK_FALSE(e.coreLive(1));
}

TEST_CASE("a refused plan destroys the core its earlier node built, down to the last slot and pin",
          "[engine-graph][b2][systems]") {
    Engine e(kRate);
    const std::uint32_t mgbRom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    const std::uint32_t foreignRom = e.putResource("rom", readFile(RP_CONSOLEFIX_ROM_PATH));
    REQUIRE(mgbRom != 0);
    REQUIRE(foreignRom != 0);
    const std::size_t cores = e.liveSystemCount(), slots = e.registry().liveCount();

    // sys-1 builds a real core first, claimed and in the plan's table; sys-2 then finds bytes that are no Game Boy ROM
    // under a Game Boy node, so the plan is refused while sys-1's core is built. The unwind destroys it (the design's
    // section 5 cleanup), which is the only place destroySystem runs before a published plan owns the core.
    const std::string document =
        R"({"nodes":[{"id":"sys-1","type":"rp.sameboy.gb","settings":{"system":1,"rom":"res:)" +
        std::to_string(mgbRom) + R"("}},{"id":"sys-2","type":"rp.sameboy.gb","settings":{"system":2,"rom":"res:)" +
        std::to_string(foreignRom) + R"("}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2]}}],
            "wires":[{"from":"sys-1.mix","to":"out.out.1-2"}]})";
    const auto refused = e.setGraph(builtRequest(document, {1, 2}));
    CHECK(refusal(refused) == "sys-2: activate-failed: the ROM is not a Game Boy ROM");
    CHECK_FALSE(e.coreLive(1));
    CHECK(e.findSystem(1) == nullptr);
    CHECK(e.liveSystemCount() == cores);
    CHECK(e.registry().liveCount() == slots);
    CHECK(e.resourcePinCount(mgbRom) == 0);
    CHECK(e.resourcePinCount(foreignRom) == 0);

    // The id and its slot went back: the same document without its bad node builds system 1 again. A slot left claimed
    // by the unwound core would refuse this with "the snapshot pool is full", and a live-core map entry it left would
    // refuse every later document naming system 1.
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, rp::host::test::kGbType, mgbRom), {1})).ok);
    CHECK(e.coreLive(1));
}

TEST_CASE("a plan refused for a busy ring destroys the core its node built", "[engine-graph][b2][systems]") {
    Engine e(kRate);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    const std::size_t cores = e.liveSystemCount(), slots = e.registry().liveCount();
    // The test thread is the audio thread from here: a push only queues, so the ring fills and the plan's swap finds
    // no room after its node built and claimed its core.
    e.setAudioThreadOwns(true);
    DspCommand bpm;
    bpm.kind = DspCommand::Kind::SetBpm;
    bpm.setBpm = {120.0};
    while (e.pushCommand(bpm)) {
    }
    const auto refused = e.setGraph(builtRequest(builtDoc(1, rp::host::test::kGbType, rom), {1}));
    CHECK_FALSE(refused.ok);
    REQUIRE(refused.errors.size() == 1);
    CHECK(refused.errors[0].code == "busy");
    CHECK_FALSE(e.coreLive(1));
    CHECK(e.liveSystemCount() == cores);
    CHECK(e.registry().liveCount() == slots);
    CHECK(e.resourcePinCount(rom) == 0);

    // With the ring drained, the same document builds and keeps its core.
    e.drainCommands();
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, rp::host::test::kGbType, rom), {1})).ok);
    e.drainCommands();
    CHECK(e.coreLive(1));
    e.setAudioThreadOwns(false);
}

TEST_CASE("a document changing only a param or a live knob keeps a system node's core",
          "[engine-graph][b2][systems]") {
    Engine e(kRate);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    const char* gb = rp::host::test::kGbType;
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, gb, rom), {1})).ok);
    auto* core = e.findSystem(1);
    REQUIRE(core != nullptr);
    CHECK(e.liveSystemCount() == 1);

    // Only the params: the store republishes the document for every edit, and the node's rebuild_key is unchanged, so the
    // instance is reused and its core never rebuilds (a rebuild under the same id would refuse "system 1 is live").
    CHECK(e.setGraph(builtRequest(builtDoc(1, gb, rom, "", R"({"gain":-6})"), {1})).ok);
    CHECK(e.findSystem(1) == core);
    CHECK(e.liveSystemCount() == 1);

    // Only a live knob: applied to the same core at its next block.
    CHECK(e.setGraph(builtRequest(builtDoc(1, gb, rom, R"("highpass":"off")"), {1})).ok);
    CHECK(e.findSystem(1) == core);
    CHECK(e.liveSystemCount() == 1);

    // The identical document again: nothing changed, nothing built.
    CHECK(e.setGraph(builtRequest(builtDoc(1, gb, rom, R"("highpass":"off")"), {1})).ok);
    CHECK(e.findSystem(1) == core);
    CHECK(e.liveSystemCount() == 1);
    CHECK(e.resourcePinCount(rom) == 1);

    // A second system building from the same ROM resource: its own node, its own core, the ROM pinned by both.
    const std::string two =
        R"({"nodes":[{"id":"sys-1","type":"rp.sameboy.gb","settings":{"system":1,"rom":"res:)" +
        std::to_string(rom) + R"("}},{"id":"sys-2","type":"rp.sameboy.gb","settings":{"system":2,"rom":"res:)" +
        std::to_string(rom) + R"("}},{"id":"out","type":"rp.host.audio-out","settings":{"buses":[2,2]}}],
            "wires":[{"from":"sys-1.mix","to":"out.out.1-2"},{"from":"sys-2.mix","to":"out.out.3-4"}]})";
    const auto twoSystems = e.setGraph(builtRequest(two, {1, 2}));
    CHECK(twoSystems.ok);
    CHECK(e.findSystem(1) == core);
    CHECK(e.findSystem(2) != nullptr);
    CHECK(e.liveSystemCount() == 2);
    CHECK(e.registry().liveCount() == 2);
    CHECK(e.resourcePinCount(rom) == 2);
}

TEST_CASE("a reused system node's core is in the new plan's table without its node building again",
          "[engine-graph][b2][systems]") {
    // A node whose rebuild_key is unchanged is reused across a republish: it returns from activate without calling
    // buildSystem, so its core reaches the new plan's table only from the engine's live cores (the pre-fill
    // publishGraph makes from them). The slot is read straight off the table, and a block run: a null entry would be
    // dereferenced by that block.
    Engine e(kRate);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    const char* gb = rp::host::test::kGbType;
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, gb, rom), {1})).ok);
    SystemBase* core = e.findSystem(1);
    REQUIRE(core != nullptr);
    REQUIRE(e.setGraph(builtRequest(builtDoc(1, gb, rom), {1})).ok);
    CHECK(e.findSystem(1) == core);  // before a block, the reused node has built nothing, so this is the pre-fill
    std::vector<float> left(512), right(512);
    float* outs[2] = {left.data(), right.data()};
    e.processBlock(512, outs, 2);
    CHECK(e.findSystem(1) == core);
    CHECK(e.coreLive(1));
}

TEST_CASE("a build outside the setGraph that activates it is refused rather than joining the live cores",
          "[engine-graph][b2][systems]") {
    Engine e(kRate);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    SameBoyConfig config;
    const std::vector<std::uint8_t> romBytes = readFile(RP_MGB_ROM_PATH);
    SystemBuildRequest request;
    request.rom = romBytes;
    request.build = rp::sameboy::buildCore;
    request.config = &config;
    std::string why;
    CHECK(e.buildSystem(1, request, &why) == nullptr);
    CHECK(why.find("setGraph") != std::string::npos);
    CHECK_FALSE(e.coreLive(1));
    CHECK(e.liveSystemCount() == 0);
    CHECK(e.registry().liveCount() == 0);
    CHECK(e.resourcePinCount(rom) == 0);
}

TEST_CASE("a system built from resources joins and leaves while an audio thread runs its blocks",
          "[engine-graph][b2][systems][sanitizer]") {
    Engine e(kRate);
    const std::uint32_t rom = e.putResource("rom", readFile(RP_MGB_ROM_PATH));
    REQUIRE(rom != 0);
    e.setAudioThreadOwns(true);
    std::atomic<bool> running{true};
    std::atomic<int>  blocks{0};
    std::thread       audio([&] {
        std::vector<std::vector<float>> lanes(2, std::vector<float>(512, 0.0f));
        float* outs[2] = {lanes[0].data(), lanes[1].data()};
        while (running.load(std::memory_order_acquire)) {
            e.drainCommands();
            e.processBlock(512, outs, 2);
            blocks.fetch_add(1, std::memory_order_release);
        }
    });
    auto waitBlocks = [&](int n) {
        const int seen = blocks.load(std::memory_order_acquire);
        while (blocks.load(std::memory_order_acquire) < seen + n) std::this_thread::yield();
    };
    for (SystemId id = 1; id <= 3; ++id) {
        REQUIRE(e.setGraph(builtRequest(builtDoc(id, rp::host::test::kGbType, rom), {id})).ok);
        // The plan the audio thread adopts is the block thread's view, so the control thread watches the live cores
        // instead: the build put this one there before the plan was published.
        CHECK(e.coreLive(id));
        waitBlocks(2);
        REQUIRE(e.setGraph(builtRequest(rp::host::test::stereoDocument({}), {})).ok);
        // The audio thread hands the old plan back on its next block; the core leaves with it.
        const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(10);
        while (e.coreLive(id) && std::chrono::steady_clock::now() < deadline) {
            e.reclaim();
            std::this_thread::sleep_for(std::chrono::milliseconds(1));
        }
        CHECK_FALSE(e.coreLive(id));
        waitBlocks(2);
    }
    running.store(false, std::memory_order_release);
    audio.join();
    e.setAudioThreadOwns(false);
    e.reclaim();
    CHECK(e.liveSystemCount() == 0);
    CHECK(e.registry().liveCount() == 0);
    CHECK(e.resourcePinCount(rom) == 0);
}

TEST_CASE("a larger core joins and leaves beside a running Game Boy while the audio thread publishes its state",
          "[engine-graph][b2][systems][sanitizer]") {
    // The snapshot registry's claim runs on the control thread, inside the setGraph that builds a core, while the
    // audio thread runs the old plan and republishes each of its systems' state. A claim may touch nothing that
    // publish reads or writes. The fixture console's state ceiling (512 KiB) is larger than a Game Boy's, so its
    // claim is the largest a round's fresh registry has seen: the one that would grow a buffer the publishes shared.
    // Blocks of half a second make every block a state publish, so the block in flight while the fixture is claimed
    // publishes the Game Boy's state after the claim and before the new plan is adopted.
    //
    // This is the whole path, the join and the leave beside a publishing plan and the running core's state reading
    // whole after both: a smoke run of it, not the case that catches a claim touching the publish's memory. Against a
    // registry that shared one buffer across slots it reported nothing in three runs under the thread sanitizer and
    // three under the address sanitizer (why is open: spec/07's "Threaded engine cases are smoke runs"), while ad hoc
    // runs at 256-frame blocks did catch the block thread writing through a stale pointer. The next case drives the
    // registry alone and fails on it.
    {
        Engine quiet(kRate);
        rp::host::test::addFixture(quiet);
        rp::host::test::Roms roms;
        REQUIRE(quiet.setGraph(request(quiet, roms, {{1, kGb}, {2, kFixture}})).ok);
        REQUIRE(quiet.findSystem(2)->stateSnapshotCapacity() > quiet.findSystem(1)->stateSnapshotCapacity());
    }
    constexpr std::uint32_t kFrames = static_cast<std::uint32_t>(kRate / 2);  // the registry's publish interval
    for (int round = 0; round < 4; ++round) {
        Engine e(kRate);
        rp::host::test::addFixture(e);
        e.setMaxBlockFrames(kFrames);
        rp::host::test::Roms roms;
        REQUIRE(e.setGraph(request(e, roms, {{1, kGb}})).ok);
        e.setAudioThreadOwns(true);
        std::atomic<bool> running{true};
        std::atomic<int>  blocks{0};
        std::thread       audio([&] {
            std::vector<std::vector<float>> lanes(2, std::vector<float>(kFrames, 0.0f));
            float* outs[2] = {lanes[0].data(), lanes[1].data()};
            while (running.load(std::memory_order_acquire)) {
                e.drainCommands();
                e.processBlock(kFrames, outs, 2);
                blocks.fetch_add(1, std::memory_order_relaxed);
            }
        });
        // Followed through a relaxed counter only, so waiting on it orders nothing.
        auto waitBlocks = [&](int n) {
            const int seen = blocks.load(std::memory_order_relaxed);
            while (blocks.load(std::memory_order_relaxed) < seen + n) std::this_thread::yield();
        };
        waitBlocks(2);
        REQUIRE(e.setGraph(request(e, roms, {{1, kGb}, {2, kFixture}})).ok);
        CHECK(e.coreLive(2));
        waitBlocks(2);
        REQUIRE(e.setGraph(request(e, roms, {{1, kGb}})).ok);
        const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(10);
        while (e.coreLive(2) && std::chrono::steady_clock::now() < deadline) {
            e.reclaim();
            std::this_thread::sleep_for(std::chrono::milliseconds(1));
        }
        CHECK_FALSE(e.coreLive(2));
        running.store(false, std::memory_order_release);
        audio.join();
        e.setAudioThreadOwns(false);
        e.reclaim();
        CHECK(e.coreLive(1));
        CHECK(e.registry().liveCount() == 1);
        // The Game Boy's state still reads whole after the claim and the release beside it.
        const auto state = e.registry().readState(1);
        REQUIRE(state.has_value());
        CHECK(state->size() > 0);
    }
}

TEST_CASE("a snapshot claim touches nothing the block thread's state publish writes",
          "[engine-graph][systems][sanitizer]") {
    // The registry half of the case above, without an engine around it: a thread publishes a small core's state at
    // every call, as a block thread does every half second, while this thread claims a slot for a larger core beside
    // it, as a setGraph that builds one does. The two follow each other through a relaxed counter only, so nothing
    // orders a publish against the claim: a buffer both touch is a race the thread sanitizer reports, the slot bytes
    // the publish copies into included (the seqlock's copy records its destination write, transport/SeqlockCopy.hpp),
    // and one the claim frees under the publish is a use-after-free. A fresh registry per round, so each round's larger
    // claim is the largest that registry has seen.
    constexpr std::uint32_t kFrames = static_cast<std::uint32_t>(kRate / 2);  // the registry's publish interval
    constexpr std::size_t   kSmall = 32 * 1024, kLarge = 256 * 1024;
    for (int round = 0; round < 8; ++round) {
        auto registry = std::make_unique<SnapshotRegistry>();
        StateCore small(1, kSmall), large(2, kLarge);
        REQUIRE(small.enableStateSnapshot());
        REQUIRE(large.enableStateSnapshot());
        REQUIRE(registry->claim(1, small));
        std::atomic<bool> running{true};
        std::atomic<int>  publishes{0};
        std::thread       block([&] {
            while (running.load(std::memory_order_acquire)) {
                small.publishStateSnapshot(kFrames, kRate);
                registry->publishSystem(small, kFrames, kRate);
                publishes.fetch_add(1, std::memory_order_relaxed);
            }
        });
        auto waitPublishes = [&](int n) {
            const int seen = publishes.load(std::memory_order_relaxed);
            while (publishes.load(std::memory_order_relaxed) < seen + n) std::this_thread::yield();
        };
        waitPublishes(4);
        REQUIRE(registry->claim(2, large));
        waitPublishes(4);
        running.store(false, std::memory_order_release);
        block.join();
        const auto smallState = registry->readState(1), largeState = registry->readState(2);
        REQUIRE(smallState.has_value());
        REQUIRE(largeState.has_value());
        CHECK(smallState->size() == kSmall);
        CHECK(largeState->size() == kLarge);
        registry->release(2);
        registry->release(1);
        CHECK(registry->liveCount() == 0);
    }
}
