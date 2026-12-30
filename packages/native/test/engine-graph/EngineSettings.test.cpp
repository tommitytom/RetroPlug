// The engine's side of a node's settings and params (docs/modular-graph-phase-c2-design.md section 4): a system node's
// settings carry its core's knobs beside the system it names; Engine::setParam reaches a param of the running plan at
// the next block, a system node's gain and a console's level among them, over the RPC as TS calls it; and the resources
// a document's settings name are put and released over the RPC.
//
// Run via `pnpm test:plugin engine-graph`.

#include <algorithm>
#include <filesystem>
#include <fstream>
#include <limits>
#include <optional>
#include <string>
#include <utility>
#include <vector>

#include <catch2/catch_test_macros.hpp>
#include <quickjs.h>

#include "ConsoleFixture.hpp"
#include "GraphDocs.hpp"
#include "NodeRig.hpp"
#include "TestDevices.hpp"
#include "TypedRpcServer.h"
#include "codecs/QuickJSCodec.h"
#include "graph/Packages.hpp"
#include "transport/FrameBufferTriple.hpp"
#include "transport/MidiTypes.hpp"
#include "host/HostServices.hpp"
#include "host/IdleReclaimProbe.hpp"
#include "host/engine/Engine.hpp"
#include "host/engine/EngineInvoker.hpp"
#include "host/rpc/BackendRpcRegistration.hpp"
#include "host/rpc/EngineRpcService.hpp"
#include "launchpad/harness/HarnessSurfaceLink.hpp"
#include "system/SystemBuild.hpp"
#include "system/SystemNode.hpp"
#include "system/sameboy/SameBoyConfig.hpp"
#include "system/sameboy/SameBoySystem.hpp"
#include "transports/QuickJSTransport.h"
#include "EngineGraphRig.hpp"

using rp::host::test::readFile;

using namespace engine_graph_rig;

// ---- knobs (docs/modular-graph-phase-c2-design.md section 4) -----------------------------------------------------

namespace {

// A pack of one node, knobs.level, whose param `level` (-1 to 1, 0 by default) it writes to every frame of its mono
// output from the frame each change lands at.
const char* const kLevelPack = R"JS(
(function () {
  var nodes = globalThis.__rp_scriptNodes = globalThis.__rp_scriptNodes || [];
  var ports = [{ id: "out", dir: "out", kind: "audio", channels: { count: 1, layout: "mono" } }];
  var params = [{ id: "level", name: "Level", type: "float", min: -1, max: 1, default: 0 }];
  nodes[nodes.length] = {
    id: "knobs.level",
    descriptor: function () { return { id: "knobs.level", ports: ports, params: params, settings: { type: "object" } }; },
    parseSettings: function (raw) { return raw === undefined ? {} : raw; },
    layout: function () { return { ports: ports, params: params }; },
    create: function () {
      return { process: function (b) {
        var level = b.control("level"), out = b.audio("out")[0], changes = level.changes, v = level.start, k = 0;
        for (var f = 0; f < b.frames; f++) {
          while (k < changes.length && changes[k].frame <= f) v = changes[k++].value;
          out[f] = v;
        }
      } };
    },
    reshapes: false,
    faultOnThrow: false,
  };
})();
)JS";

}  // namespace

TEST_CASE("a system node's settings carry its knobs beside its system, and the engine places it",
          "[engine-graph][settings]") {
    Engine e(kRate);
    rp::host::test::addFixture(e);
    rp::host::test::Roms roms;
    auto r = request(e, roms, {{1, kGb, 0, R"("highpass":"off","serialOutCapture":"listen")"},
                         {2, kFixture, 0, R"("transpose":3)"}});
    REQUIRE(e.setGraph(r).ok);
    // Given as the nodes took their cores, before a block.
    const auto* gb = dynamic_cast<const SameBoySystem*>(e.findSystem(1));
    SystemBase* const fixture = e.findSystem(2);
    REQUIRE(gb);
    REQUIRE(fixture);
    // The fixture's work RAM holds the transpose its core applied, as byte 3.
    const auto transpose = [&] {
        const auto ram = fixture->getMemory(rp::MemoryType::Ram, rp::AccessType::ReadWrite);
        REQUIRE(ram.valid());
        return static_cast<int>(static_cast<std::int8_t>(ram.data()[3]));
    };
    CHECK(gb->config_.highpass == SameBoyHighpass::Off);
    CHECK(gb->serialOutCapture() == SerialOutCapture::Listen);
    CHECK(transpose() == 3);

    // Settings a node refuses refuse the document: the running plan keeps its knobs, and the core a new node would have
    // built is never built. The refused document names the two placed systems again (their ROM resources are unchanged,
    // so their nodes are reused) and moves a knob of sys-1's, which must not land.
    const auto refused = e.setGraph(request(e, roms, {{1, kGb, 0, R"("highpass":"removeDcOffset")"},
                                               {2, kFixture, 0, R"("transpose":3)"},
                                               {3, kGb, 0, R"("model":"cgb-c")"}}));
    CHECK_FALSE(refused.ok);
    REQUIRE(refused.errors.size() == 1);
    CHECK(refused.errors[0].code == "settings-invalid");
    CHECK(refused.errors[0].nodeId == "sys-3");
    CHECK_FALSE(e.coreLive(3));
    CHECK(e.systemCount() == 2);
    CHECK(e.findSystem(1) == static_cast<const SystemBase*>(gb));   // reused, and the same core
    CHECK(e.findSystem(2) == fixture);
    // A block runs the plan still published, whose knobs are untouched: the refused change is not among them.
    std::vector<float> left(256), right(256);
    float* outs[2] = {left.data(), right.data()};
    e.processBlock(256, outs, 2);
    CHECK(gb->config_.highpass == SameBoyHighpass::Off);
    CHECK(gb->serialOutCapture() == SerialOutCapture::Listen);
    CHECK(transpose() == 3);
}

TEST_CASE("a setting lands at the node's next prepare, after a host command sent behind its plan",
          "[engine-graph][settings]") {
    // A caller that must act on the restarted core renders a block first: a model change is only pending when a
    // quiescent writeRam follows it, so the write lands on the core the next block's prepare restarts, and the
    // restarted core never sees it. A knob applied in place leaves the write alone.
    Engine e(kRate);
    rp::host::test::Roms roms;
    auto systems = std::vector<DocSystem>{{1, kGb, 0, R"("model":"dmgB","highpass":"accurate")"}};
    withRoms(e, systems, roms);
    const auto plan = [&](const std::string& knobs) {
        systems[0].extra = knobs;
        return e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument(systems), {1}));
    };
    REQUIRE(plan(R"("model":"dmgB","highpass":"accurate")").ok);
    std::vector<float> l(256), r(256);
    float* outs[2] = {l.data(), r.data()};
    e.processBlock(256, outs, 2);
    const std::vector<std::uint8_t> written = {0xde, 0xad, 0xbe, 0xef, 0x01, 0x23, 0x45, 0x67};
    const auto ram = [&] {
        auto access = e.findSystem(1)->getMemory(rp::MemoryType::Ram, rp::AccessType::ReadWrite);
        REQUIRE(access.valid());
        return std::vector<std::uint8_t>(access.data(), access.data() + written.size());
    };
    QueuedInvoker invoker(e);
    // A highpass change is an in-place knob that restarts nothing: the write is on the core when the block starts,
    // and stays there.
    REQUIRE(plan(R"("model":"dmgB","highpass":"off")").ok);
    invoker.writeRam(1, 0, written);
    REQUIRE(ram() == written);
    e.processBlock(256, outs, 2);
    CHECK(ram() == written);
    const auto* gb = dynamic_cast<const SameBoySystem*>(e.findSystem(1));
    REQUIRE(gb);
    CHECK(gb->config_.highpass == SameBoyHighpass::Off);
    // A model change first, then the write: the write lands on the core the block's prepare replaces.
    REQUIRE(plan(R"("model":"mgb")").ok);
    invoker.writeRam(1, 0, written);
    REQUIRE(ram() == written);
    e.processBlock(256, outs, 2);
    // The restart keeps the instance (its key is the core id); the pointer is re-fetched defensively.
    const auto* restarted = dynamic_cast<const SameBoySystem*>(e.findSystem(1));
    REQUIRE(restarted);
    CHECK(restarted->config_.model == SameBoyModel::Mgb);
    CHECK(ram() != written);
}

TEST_CASE("Engine::setParam reaches a param of the running plan at the next block, clamped", "[engine-graph][settings]") {
    Engine e(kRate);
    rp::host::test::Roms roms;
    REQUIRE(e.loadScriptPack("knobs", kLevelPack).ok);
    auto systems = std::vector<DocSystem>{{1, kGb}};
    rp::host::test::withRoms(e, systems, roms);
    const rp::host::test::DocExtras extras{{rp::host::test::docNode("level", "knobs.level")},
                                           {rp::host::test::docWire("level.out", "out.out.2")}};
    // The Game Boy alone on channel 1, so channel 2 is the toy's.
    auto r = rp::host::test::graphRequest(rp::host::test::stereoDocument(systems, extras), {1});
    const auto split = r.document.find(R"({"from":"split-1.out2","to":"out.out.2"})");
    REQUIRE(split != std::string::npos);
    r.document.erase(split, std::string(R"({"from":"split-1.out2","to":"out.out.2"},)").size());
    REQUIRE(e.setGraph(r).ok);
    std::vector<float> l(256), right(256);
    const auto block = [&] {
        float* outs[2] = {l.data(), right.data()};
        e.processBlock(256, outs, 2);
        return std::pair{right.front(), right.back()};
    };
    CHECK(block() == std::pair{0.0f, 0.0f});

    // Refused: a node or a param the plan does not have, and a NaN.
    CHECK_FALSE(e.setParam("nope", "level", 0.5));
    CHECK_FALSE(e.setParam("level", "nope", 0.5));
    CHECK_FALSE(e.setParam("level", "level", std::numeric_limits<double>::quiet_NaN()));
    CHECK_FALSE(e.setParam("sys-1", "volume", 0.0));
    CHECK(block() == std::pair{0.0f, 0.0f});

    CHECK(e.setParam("level", "level", 0.5));
    CHECK(block() == std::pair{0.5f, 0.5f});  // from the first frame of the next block
    CHECK(e.setParam("level", "level", 5.0));  // clamped to the param's range
    CHECK(block() == std::pair{1.0f, 1.0f});
    CHECK(e.setParam("level", "level", -3.0));
    CHECK(block() == std::pair{-1.0f, -1.0f});
    CHECK(block() == std::pair{-1.0f, -1.0f});  // and held

    // A published document carrying the node again keeps the value it holds.
    REQUIRE(e.setGraph(r).ok);
    CHECK(block() == std::pair{-1.0f, -1.0f});
}

TEST_CASE("Engine::setParam sets a system node's gain and a console's level at the next block, clamped",
          "[engine-graph][settings][params]") {
    Engine e(kRate);
    rp::host::test::addFixture(e);
    rp::host::test::Roms roms;
    auto systems = std::vector<DocSystem>{{1, kGb}, {2, kFixture}};
    withRoms(e, systems, roms);
    REQUIRE(e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument(systems), {1, 2})).ok);
    const auto* gb = dynamic_cast<const SameBoySystem*>(e.findSystem(1));
    auto* const fixture = dynamic_cast<rp::consolefix::ToneSystem*>(e.findSystem(2));
    REQUIRE(gb);
    REQUIRE(fixture);
    // The level the fixture's core applied is its work RAM's byte 4.
    const auto level = [&] {
        const auto ram = fixture->getMemory(rp::MemoryType::Ram, rp::AccessType::ReadWrite);
        REQUIRE(ram.valid());
        return static_cast<int>(ram.data()[4]);
    };
    std::vector<float> l(256), r(256);
    const auto block = [&] {
        float* outs[2] = {l.data(), r.data()};
        e.processBlock(256, outs, 2);
    };
    block();
    CHECK(gb->config_.gainDb == 0.0f);
    CHECK(level() == 100);
    CHECK(e.setParam("sys-1", "gain", -6.0));
    CHECK(e.setParam("sys-2", "level", 40.0));
    CHECK(e.setParam("sys-2", "gain", 30.0));  // clamped to +12
    CHECK(gb->config_.gainDb == 0.0f);         // at the next block, not before
    block();
    CHECK(gb->config_.gainDb == -6.0f);
    CHECK(level() == 40);
    CHECK(fixture->gainDb() == 12.0f);
    CHECK_FALSE(e.setParam("sys-1", "level", 40.0));  // a console's alone: a Game Boy has none
    // A document carrying a value moves it; one dropping the param keeps the live value.
    systems[0].params = R"("gain":-20)";
    REQUIRE(e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument(systems), {1, 2})).ok);
    block();
    CHECK(gb->config_.gainDb == -20.0f);
    systems[0].params.clear();
    REQUIRE(e.setGraph(rp::host::test::graphRequest(rp::host::test::stereoDocument(systems), {1, 2})).ok);
    block();
    CHECK(gb->config_.gainDb == -20.0f);
    CHECK(level() == 40);
}

TEST_CASE("setParam over the RPC layer takes the node, the param and the value as realBackend sends them", "[engine-graph][params]") {
    struct Js {
        JSRuntime* rt  = JS_NewRuntime();
        JSContext* ctx = JS_NewContext(rt);
        ~Js() {
            JS_FreeContext(ctx);
            JS_FreeRuntime(rt);
        }
    } js;  // first, so it outlives the server holding its context

    Engine           e(kRate);
    rp::host::test::addFixture(e);
    rp::host::test::Roms roms;
    QueuedInvoker    invoker(e);
    EngineRpcService rpc(e, invoker);
    rpcpp::QuickJSTransport                                   transport(js.ctx, [](JSContext*, JSValue) {});
    rpcpp::TypedRpcServer<rpcpp::Empty, rpcpp::QuickJSCodec> server(transport, rpcpp::QuickJSCodec{js.ctx});
    registerEmulatorRpc(server, rpc);
    REQUIRE(e.setGraph(request(e, roms, {{1, kGb}, {2, kFixture}})).ok);

    // The call createEmulatorClient makes: true when the engine took it.
    const auto setParam = [&](const std::string& params) {
        const std::string src = "({jsonrpc: '2.0', id: 1, method: 'setParam', params: [" + params + "]})";
        JSValue message = JS_Eval(js.ctx, src.c_str(), src.size(), "<setParam>", JS_EVAL_TYPE_GLOBAL);
        std::optional<rpcpp::QuickJSOut> reply;
        if (!JS_IsException(message)) reply = server.processMessage(message);
        JS_FreeValue(js.ctx, message);
        if (!reply) return false;
        JSValue answer = reply->materialize(js.ctx);
        JSValue result = JS_GetPropertyStr(js.ctx, answer, "result");
        const bool accepted = JS_IsBool(result) && JS_ToBool(js.ctx, result);
        JS_FreeValue(js.ctx, result);
        JS_FreeValue(js.ctx, answer);
        return accepted;
    };
    CHECK(setParam("'sys-1', 'gain', -6.5"));
    // An integer: a whole-percent param, decoded to the double the engine takes rather than refused.
    CHECK(setParam("'sys-2', 'level', 40"));
    CHECK_FALSE(setParam("'sys-1', 'nope', 0"));
    CHECK_FALSE(setParam("'sys-9', 'gain', 0"));
    std::vector<float> l(256), r(256);
    float* outs[2] = {l.data(), r.data()};
    e.processBlock(256, outs, 2);
    const auto* gb = dynamic_cast<const SameBoySystem*>(e.findSystem(1));
    SystemBase* const fixture = e.findSystem(2);
    REQUIRE(gb);
    REQUIRE(fixture);
    CHECK(gb->config_.gainDb == -6.5f);
    const auto ram = fixture->getMemory(rp::MemoryType::Ram, rp::AccessType::ReadWrite);
    REQUIRE(ram.valid());
    CHECK(ram.data()[4] == 40);  // the level, as the core applied it
}

TEST_CASE("putResource and releaseResource over the RPC layer", "[engine-graph][resource]") {
    // The two calls createEmulatorClient makes for a resource (docs/modular-graph-phase-c3-design.md section 4): the
    // answer realBackend turns into {id} or {error}, and the drop. Driven through the QuickJS codec, because the
    // optional fields are the wire shape: `id` a number when a resource was created, `error` a string when none was.
    struct Js {
        JSRuntime* rt  = JS_NewRuntime();
        JSContext* ctx = JS_NewContext(rt);
        ~Js() {
            JS_FreeContext(ctx);
            JS_FreeRuntime(rt);
        }
    } js;  // first, so it outlives the server holding its context

    Engine           e(kRate);
    QueuedInvoker    invoker(e);
    EngineRpcService rpc(e, invoker);
    rpcpp::QuickJSTransport                                   transport(js.ctx, [](JSContext*, JSValue) {});
    rpcpp::TypedRpcServer<rpcpp::Empty, rpcpp::QuickJSCodec> server(transport, rpcpp::QuickJSCodec{js.ctx});
    registerEmulatorRpc(server, rpc);

    // One call, answering its `result` (owned by the caller).
    const auto call = [&](const char* method, const std::string& params) -> JSValue {
        const std::string src =
            std::string("({jsonrpc: '2.0', id: 1, method: '") + method + "', params: [" + params + "]})";
        JSValue message = JS_Eval(js.ctx, src.c_str(), src.size(), "<rpc>", JS_EVAL_TYPE_GLOBAL);
        if (JS_IsException(message)) {
            JS_FreeValue(js.ctx, message);
            return JS_UNDEFINED;
        }
        std::optional<rpcpp::QuickJSOut> reply = server.processMessage(message);
        JS_FreeValue(js.ctx, message);
        if (!reply) return JS_UNDEFINED;
        JSValue answer = reply->materialize(js.ctx);
        JSValue result = JS_GetPropertyStr(js.ctx, answer, "result");
        JS_FreeValue(js.ctx, answer);
        return result;
    };
    struct Answer {
        std::uint32_t id = 0;  // 0: absent
        std::string   error;   // empty: absent
    };
    const auto put = [&](const std::string& params) {
        Answer a;
        JSValue result = call("putResource", params);
        JSValue id = JS_GetPropertyStr(js.ctx, result, "id");
        if (JS_IsNumber(id)) {
            double value = 0.0;
            JS_ToFloat64(js.ctx, &value, id);
            a.id = static_cast<std::uint32_t>(value);
        }
        JS_FreeValue(js.ctx, id);
        JSValue error = JS_GetPropertyStr(js.ctx, result, "error");
        if (JS_IsString(error)) {
            if (const char* text = JS_ToCString(js.ctx, error)) {
                a.error = text;
                JS_FreeCString(js.ctx, text);
            }
        }
        JS_FreeValue(js.ctx, error);
        JS_FreeValue(js.ctx, result);
        return a;
    };

    // The bytes themselves: an immutable resource of the type the spec gave, owned and pinned by nobody yet.
    const Answer byBytes = put("{type: 'rom', bytes: new Uint8Array([1, 2, 3, 4])}");
    REQUIRE(byBytes.error.empty());
    CHECK(byBytes.id != 0);
    const rp_resource* bytesRom = e.resource(byBytes.id);
    REQUIRE(bytesRom);
    CHECK(std::string(bytesRom->type) == "rom");
    const auto* payload = static_cast<const rp_bytes*>(bytesRom->payload);
    REQUIRE(payload);
    CHECK(payload->size == 4);
    CHECK(payload->data[2] == 3);
    CHECK(e.resourcePinCount(byBytes.id) == 0);

    // A path: native reads the file, so a battery or a 32 MB ROM never crosses the bridge. The file is opaque bytes to
    // the engine: the fixture console's battery ROM is one the tree already carries.
    const std::string batteryPath = std::string(RP_CONSOLEFIX_ROMS_DIR) + "/tone-battery.rpfix";
    const Answer byPath = put(std::string("{type: 'sram', path: '") + batteryPath + "'}");
    REQUIRE(byPath.error.empty());
    const rp_resource* sram = e.resource(byPath.id);
    REQUIRE(sram);
    CHECK(std::string(sram->type) == "sram");
    CHECK(static_cast<const rp_bytes*>(sram->payload)->size == std::filesystem::file_size(batteryPath));

    // An embedded ROM, by its marker: the product's table holds the bytes the mgb package's manifest embeds, so the
    // resource a document's `embedded: "mgb"` makes is the ROM's file, byte for byte.
    const Answer byMarker = put("{type: 'rom', embedded: 'mgb'}");
    REQUIRE(byMarker.error.empty());
    REQUIRE(e.resource(byMarker.id));
    const auto* markerPayload = static_cast<const rp_bytes*>(e.resource(byMarker.id)->payload);
    REQUIRE(markerPayload);
    const std::vector<std::uint8_t> mgbFile = readFile(RP_MGB_ROM_PATH);
    REQUIRE(markerPayload->size == mgbFile.size());
    CHECK(std::equal(mgbFile.begin(), mgbFile.end(), markerPayload->data));

    // Every refusal answers `error` and creates nothing: a type no node reads, a file that is not there, a marker the
    // binary does not carry, and a spec with no source or two.
    for (const auto& refused : {
             put("{type: 'kit', bytes: new Uint8Array([1])}"),
             put("{type: 'sram', path: '/nonexistent/rp-resource.sav'}"),
             put("{type: 'rom', embedded: 'nope'}"),
             put("{type: 'rom'}"),
             put("{type: 'rom', bytes: new Uint8Array([1]), embedded: 'mgb'}"),
             put("{type: 'rom', bytes: new Uint8Array(0)}"),
         }) {
        CHECK(refused.id == 0);
        CHECK_FALSE(refused.error.empty());
    }
    // An empty byte block is a resource for a seed (a blank battery), but never for a rom. Its payload carries a valid
    // data pointer at size 0: a node forms its vector from (data, data + size), which is undefined on a null pointer.
    const Answer blank = put("{type: 'sram', bytes: new Uint8Array(0)}");
    REQUIRE(blank.error.empty());
    const auto* blankPayload = static_cast<const rp_bytes*>(e.resource(blank.id)->payload);
    REQUIRE(blankPayload);
    CHECK(blankPayload->size == 0);
    CHECK(blankPayload->data != nullptr);
    // A file that opens and is empty is such a resource too: a zero-byte `.sav` beside a ROM is a fresh cartridge.
    // Only a file that cannot be opened is refused, and a zero-byte ROM with it.
    const std::string emptyPath =
        (std::filesystem::temp_directory_path() / "rp-empty-resource.sav").generic_string();
    std::ofstream(emptyPath, std::ios::binary).close();
    const Answer emptySeed = put(std::string("{type: 'sram', path: '") + emptyPath + "'}");
    REQUIRE(emptySeed.error.empty());
    const auto* emptySeedPayload = static_cast<const rp_bytes*>(e.resource(emptySeed.id)->payload);
    REQUIRE(emptySeedPayload);
    CHECK(emptySeedPayload->size == 0);
    CHECK(emptySeedPayload->data != nullptr);
    CHECK(put(std::string("{type: 'rom', path: '") + emptyPath + "'}").error ==
          "a rom resource cannot be empty: a zero-length ROM cannot boot");
    std::filesystem::remove(emptyPath);
    CHECK(put("{type: 'kit', bytes: new Uint8Array([1])}").error.find("\"rom\", \"sram\" or \"state\"") !=
          std::string::npos);
    // A caller-supplied path and marker are quoted the way the graph layer quotes a settings field, so a name carrying
    // a quote cannot forge or break the diagnostic a caller logs or parses.
    CHECK(put(R"({type: 'sram', path: '/nonexistent/a"b.sav'})").error ==
          R"(could not read "/nonexistent/a\"b.sav": the file is absent or unreadable)");
    CHECK(put("{type: 'rom', embedded: 'nope'}").error == R"("nope" is not an embedded ROM)");
    CHECK(put(R"({type: 'rom', embedded: 'mg"b'})").error == R"("mg\"b" is not an embedded ROM)");
    CHECK(e.resource(byBytes.id) != nullptr);  // the refusals left what was there alone

    // A directory opens and cannot be read: the read is what fails, which the RPC answers as an unreadable file
    // rather than throwing out of the call or answering an empty payload. The seed is the one that matters: a blank
    // battery read off a path that would not read is a save the core overwrites. Matched by its tail, as the path in
    // the head is quoted.
    const std::string tempDir = std::filesystem::temp_directory_path().generic_string();
    for (const char* type : {"rom", "sram"}) {
        const Answer aDirectory = put(std::string("{type: '") + type + "', path: '" + tempDir + "'}");
        CHECK(aDirectory.id == 0);
        CHECK(aDirectory.error.find("the file is absent or unreadable") != std::string::npos);
    }

    // The owner's drop: idempotent, answered as a boolean, and the id stays dead.
    const auto release = [&](std::uint32_t id) {
        JSValue result = call("releaseResource", std::to_string(id));
        const bool dropped = JS_IsBool(result) && JS_ToBool(js.ctx, result);
        JS_FreeValue(js.ctx, result);
        return dropped;
    };
    CHECK(release(byBytes.id));
    CHECK_FALSE(release(byBytes.id));
    CHECK(e.resource(byBytes.id) == nullptr);
    CHECK_FALSE(release(9999));
    // Something the running plan pins would stay alive here instead; nothing pins these, so a drop frees them.
    CHECK(release(byMarker.id));
    const Answer later = put("{type: 'rom', bytes: new Uint8Array([9])}");
    REQUIRE(later.error.empty());
    CHECK(later.id > byMarker.id);  // ids are never reused
}
