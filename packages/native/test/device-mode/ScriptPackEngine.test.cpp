// The MicroQuickJS engine's own fixes as a device script pack meets them (script/rp_mqjs_engine.c,
// cmake/mquickjs.cmake's header): a loaded pack's names stay the engine's after a collection, running out of memory in
// a regular expression leaves the context's roots as they were, a global match of nothing moves on, and the pack check
// runs the same in the DEBUG_GC build.

#include <catch2/catch_test_macros.hpp>

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <iterator>
#include <string>
#include <vector>

#include "DeviceModeEntries.hpp"
#include "DeviceTestSupport.hpp"
#include "graph/NodeRegistry.hpp"
#include "graph/PackageMemory.hpp"
#include "graph/PlanExport.hpp"
#include "graph/PlanLoader.hpp"
#include "graph/noinline.hpp"
#include "graph/Queue.hpp"
#include "graph/node_desc.hpp"
#include "graph/rp_device.h"
#include "script/MqjsHost.hpp"
#include "script/rp_mqjs.h"
#include "ScriptPackRig.hpp"

using namespace script_pack_rig;

// ---- the engine's two fixes (script/rp_mqjs_engine.c, cmake/mquickjs.cmake's header) --------------------------------

TEST_CASE("a loaded pack's names stay the engine's after a collection: its definitions are found from C",
          "[device-mode][script-pack][debug-gc]") {
    // The pack's bytecode loaded as the host loads it, into a context of its own: relocated, its strings kept
    // (rp_mqjs_keep_bytecode_names), run. Its definitions are under a name of the bytecode's own,
    // `__rp_scriptNodes`, which the code used as a property name and so made unique where it lies; a collection then
    // runs, and a lookup from C makes the same name again. Without the strings kept, the collection drops the
    // bytecode's string from the engine's weak table of names, the lookup makes a second string of that text, and
    // finds nothing.
    const rp_mqjs_pack_source& source = rp_script_devtest;
    std::vector<std::uint64_t> memory((std::size_t{1} << 20) / sizeof(std::uint64_t));
    std::vector<std::uint64_t> code(source.bytecode_size / sizeof(std::uint64_t) + 1);
    std::memcpy(code.data(), source.bytecode, source.bytecode_size);
    auto* bytes = reinterpret_cast<std::uint8_t*>(code.data());
    JSContext* ctx = JS_NewContext(memory.data(), memory.size() * sizeof(std::uint64_t), &rp_mqjs_stdlib);
    REQUIRE(ctx);
    REQUIRE(JS_RelocateBytecode(ctx, bytes, source.bytecode_size) == 0);
    rp_mqjs_keep_bytecode_names(bytes, source.bytecode_size);
    const JSValue main = JS_LoadBytecode(ctx, bytes);
    REQUIRE_FALSE(JS_IsException(main));
    REQUIRE_FALSE(JS_IsException(JS_Run(ctx, main)));
    JS_GC(ctx);
    const JSValue defs = JS_GetPropertyStr(ctx, JS_GetGlobalObject(ctx), "__rp_scriptNodes");
    CHECK(JS_IsArray(ctx, defs));
    JS_FreeContext(ctx);
}

namespace {

// A stack's worth of a pattern no root holds, below the caller's frame: where the next function the caller calls keeps
// its locals.
RP_NOINLINE void paintStack() {
    volatile unsigned char bytes[4096];
    for (std::size_t i = 0; i < sizeof bytes; ++i) bytes[i] = 0xA5;
}

}  // namespace

TEST_CASE("a regular expression run out of memory leaves the context's roots as they were",
          "[device-mode][script-pack]") {
    // RegExp.prototype.exec (and test, and String.prototype.search, which run it), called with the context's heap so
    // full that the capture array exec makes first cannot be made: MicroQuickJS jumped from there past its push of the
    // array's root to the pop of it, which set the context's list of roots to whatever its stack word held, and a
    // collection then walked it. Each is called here directly, on a stack painted with a pattern no root holds, with
    // the heap filled with a chain of arrays, each as large as still fits after a collection; the out-of-memory is
    // thrown, and the list of roots must end where it began, so the context collects and allocates again once the chain
    // goes.
    for (int call = 0; call < 3; ++call) {
        INFO(call);
        std::vector<std::uint64_t> memory(65536 / sizeof(std::uint64_t));
        JSContext* ctx = JS_NewContext(memory.data(), memory.size() * sizeof(std::uint64_t), &rp_mqjs_stdlib);
        REQUIRE(ctx);
        const std::string setup = "var re = /(a)(b)(c)(d)(e)(f)(g)(h)(i)(j)(k)(l)(m)(n)(o)(p)/, x = 'x';";
        REQUIRE_FALSE(JS_IsException(JS_Eval(ctx, setup.c_str(), setup.size(), "<setup>", 0)));
        JSGCRef re{}, x{}, chain{}, link{};
        *JS_PushGCRef(ctx, &re) = JS_GetPropertyStr(ctx, JS_GetGlobalObject(ctx), "re");
        *JS_PushGCRef(ctx, &x) = JS_GetPropertyStr(ctx, JS_GetGlobalObject(ctx), "x");
        *JS_PushGCRef(ctx, &chain) = JS_NULL;
        *JS_PushGCRef(ctx, &link) = JS_NULL;
        for (int size = 4096; size >= 0; size = size ? size / 2 : -1) {
            for (;;) {
                link.val = JS_NewArray(ctx, 2);
                if (JS_IsException(link.val)) break;
                JS_SetPropertyUint32(ctx, link.val, 0, chain.val);
                const JSValue pad = JS_NewArray(ctx, size);
                if (JS_IsException(pad)) break;
                JS_SetPropertyUint32(ctx, link.val, 1, pad);
                chain.val = link.val;
            }
            JS_GetException(ctx);
        }
        link.val = JS_NULL;
        paintStack();
        JSValue result;
        if (call == 2) {
            result = js_string_search(ctx, &x.val, 1, &re.val);
        } else {
            result = js_regexp_exec(ctx, &re.val, 1, &x.val, call);  // 0: exec, 1: test
        }
        JSGCRef top{};
        JS_PushGCRef(ctx, &top);
        JS_PopGCRef(ctx, &top);
        const bool kept = top.prev == &link;
        CHECK(kept);
        if (!kept) {  // set the list right again, so the context can be freed
            JSGCRef mend{};
            mend.prev = &link;
            JS_PopGCRef(ctx, &mend);
        }
        CHECK(JS_IsException(result));
        JS_GetException(ctx);
        // The chain gone, the context collects and makes what it could not.
        chain.val = JS_NULL;
        const std::string again = "var again = []; for (var i = 0; i < 400; i++) again.push({ v: i }); again.length";
        const JSValue length = JS_Eval(ctx, again.c_str(), again.size(), "<again>", JS_EVAL_RETVAL);
        int32_t n = 0;
        CHECK(JS_ToInt32(ctx, &n, length) == 0);
        CHECK(n == 400);
        JS_PopGCRef(ctx, &link);
        JS_PopGCRef(ctx, &chain);
        JS_PopGCRef(ctx, &x);
        JS_PopGCRef(ctx, &re);
        JS_FreeContext(ctx);
    }
}

TEST_CASE("String.prototype.match with a global expression that matches nothing moves on, and ends",
          "[device-mode][script-pack]") {
    // MicroQuickJS's own match does not move past an empty match, so a global expression that can match nothing would
    // add the same empty match until the heap ran out. Each empty match moves the next search on a code point, as
    // replace does: a match at each place between the characters, and one at the end.
    struct Case {
        const char* script;
        const char* want;
    };
    static constexpr Case kCases[] = {
        {"JSON.stringify('abc'.match(/x*/g))", R"(["","","",""])"},
        {"JSON.stringify('x'.match(/(?:)/g))", R"(["",""])"},
        {"JSON.stringify('aab'.match(/a*/g))", R"(["aa","",""])"},
        {"'\\ud83d\\ude00'.match(/(?:)/g).length", "2"},
        {"JSON.stringify('abc'.match(/b/g))", R"(["b"])"},
        {"String('abc'.match(/x/g))", "null"},
        {"var r = /x*/g; 'abc'.match(r); String(r.lastIndex)", "0"},
    };
    std::vector<std::uint64_t> memory(65536 / sizeof(std::uint64_t));
    JSContext* ctx = JS_NewContext(memory.data(), memory.size() * sizeof(std::uint64_t), &rp_mqjs_stdlib);
    REQUIRE(ctx);
    for (const Case& c : kCases) {
        INFO(c.script);
        const JSValue v = JS_Eval(ctx, c.script, std::strlen(c.script), "<match>", JS_EVAL_RETVAL);
        REQUIRE_FALSE(JS_IsException(v));
        JSCStringBuf buf;
        std::size_t  n = 0;
        const char*  text = JS_ToCStringLen(ctx, &n, v, &buf);
        REQUIRE(text);
        CHECK(std::string(text, n) == c.want);
    }
    JS_FreeContext(ctx);
}

namespace {

// A runner's line for one pack (retroplug-mqjs-run pack: its nodes from the device's runtime, registered from the whole
// pack), or the run's exit status when it failed.
std::string runnerLine(const std::string& runner, const std::string& dir, const rp_mqjs_pack_source& source,
                       std::uint32_t heapBytes, std::uint32_t blocks) {
    std::string types;
    for (std::uint32_t i = 0; i < source.type_count; ++i) types += (i ? "," : "") + std::string(source.type_ids[i]);
    const std::string name = source.name;
    const std::string out = dir + "/." + name + ".runner-" + std::to_string(heapBytes) + ".txt";
    std::string command = "\"" + runner + "\" pack \"" + dir + "/" + name + ".device64.bin\" --control \"" + dir + "/" +
                          name + ".mqjs64.bin\" --name " + name + " --heap-bytes " + std::to_string(heapBytes) +
                          " --types " + types + " --blocks " + std::to_string(blocks) +
                          " --least no --deadline-us 3000000 --control-deadline-us 60000000 > \"" + out + "\" 2>&1";
#ifdef _WIN32
    command = "\"" + command + "\"";  // cmd /c drops a command line's outer quotes when it starts with one
#endif
    const int status = std::system(command.c_str());
    std::ifstream in(out, std::ios::binary);
    const std::string text((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    std::remove(out.c_str());
    if (status != 0) return "exit " + std::to_string(status) + ": " + text;
    const std::size_t at = text.find("ok least=");
    return at == std::string::npos ? text : text.substr(at);
}

std::string digestOf(const std::string& line) {
    const std::size_t at = line.find("digest=");
    return at == std::string::npos ? line : line.substr(at);
}

}  // namespace

TEST_CASE("the pack check runs the same in the engine's DEBUG_GC build, a collection at every allocation",
          "[device-mode][script-pack][debug-gc]") {
    // retroplug-mqjs-run-gc is the toolchain's runner over the engine built with DEBUG_GC (graph-runtime's CMakeLists):
    // every allocation collects first, and every collection moves what it keeps. Each pack's check, its nodes run from
    // the device's runtime over the runner's whole stimulus, must digest to what the ordinary runner's does (the
    // declared heap's run alone: the debug build's runs are slow). The debug build keeps a block of up to half the
    // context aside to move the heap's addresses, so it runs at twice the declared heap. A bytecode string dropped from
    // the weak table of names (the second fix, reverted) fails here at registration, and scripttest's sends node (data
    // that is no Uint8Array, whose every read can collect) holds the host to reading its data through a slot the
    // collector updates: a copy of the value, held across those reads, sends what the collector moved away.
    // Each pack's run: the runner's 16 blocks, scripttest's one cycle of five (a block of each kind, its sends node's
    // among them), as its many nodes make the debug build's run long. Both runners give a call 3 s by the wall
    // clock, so a slow build's node (a sanitizer's, under DEBUG_GC) meets the deadline only where an ordinary one does,
    // and the pack's control context 60 s (loading scripttest's whole pack there takes seconds under ThreadSanitizer).
    struct Pack {
        const rp_mqjs_pack_source* source;
        std::string                dir;
        std::uint32_t              blocks;
    };
    const std::string build = RP_BUILD_DIR;
    for (const Pack& p : {Pack{&rp_script_n8, build + "/packages/n8/script", 16},
                          Pack{&rp_script_devtest, build + "/packages/devtest/script", 16},
                          Pack{&rp_script_hog, build + "/device-mode/script-packs/hog", 16},
                          Pack{&rp_script_scripttest, build + "/device-mode/script-packs/scripttest", 5}}) {
        INFO(p.source->name);
        const std::string plain = runnerLine(RP_MQJS_RUN, p.dir, *p.source, p.source->heap_bytes, p.blocks);
        const std::string gc = runnerLine(RP_MQJS_RUN_GC, p.dir, *p.source, 2 * p.source->heap_bytes, p.blocks);
        INFO(plain);
        INFO(gc);
        REQUIRE(plain.starts_with("ok least=none"));
        REQUIRE(gc.starts_with("ok least=none"));
        CHECK(digestOf(gc) == digestOf(plain));
    }
}
