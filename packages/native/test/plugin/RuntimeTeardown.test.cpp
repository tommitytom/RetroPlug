// A runtime freed while libuv requests are still in flight (txiki's TJS_FreeRuntime, deps/dpf.js ... txiki/src/vm.c):
// a file read on the thread pool, an Ed25519 verify on the thread pool and a fetch against a server whose body stalls
// all complete, or are cancelled, into a context that is still alive. Before the drain, the callbacks ran into a freed
// context and the process segfaulted (the CLI's Ctrl-C during `pack install`, a UI test that awaits crypto).
#include <chrono>
#include <cstdio>
#include <filesystem>
#include <string>

#include "dpfjs/host/TjsHostRuntime.hpp"

// txiki's utils.h defines a CHECK macro, which Catch2's would redefine (ClassIdReserve.test.cpp does the same).
#ifdef CHECK
#undef CHECK
#endif
#include <catch2/catch_test_macros.hpp>

namespace {

// Starts the three requests without awaiting their completion, and flags once all three are underway.
const char kModule[] = R"JS(
globalThis.__started = 0;
const server = tjs.serve({
    port: 0,
    fetch: () => new Response(new ReadableStream({
        start(c) { c.enqueue(new TextEncoder().encode('head')); },
        pull() { return new Promise(() => {}); },
    })),
});
const key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(7), 'Ed25519', true, ['verify']);
for (let i = 0; i < 300; ++i) {
    tjs.readFile(globalThis.__bigFile).catch(() => {});
    crypto.subtle.verify('Ed25519', key, new Uint8Array(64), new Uint8Array(1024)).catch(() => {});
}
fetch(`http://127.0.0.1:${server.port}/`).then((r) => r.text()).catch(() => {});
globalThis.__started = 1;
)JS";

}  // namespace

TEST_CASE("a runtime freed with a file read, a verify and a stalled fetch in flight does not crash", "[teardown]") {
    // A large file keeps the thread-pool read busy across the pumped turns.
    const std::string path = (std::filesystem::temp_directory_path() / "rp-teardown-big.bin").string();
    {
        std::FILE* f = std::fopen(path.c_str(), "wb");
        REQUIRE(f != nullptr);
        static char block[1 << 20] = {};
        for (int i = 0; i < 2; ++i)
            std::fwrite(block, 1, sizeof block, f);
        std::fclose(f);
    }

    {
        TjsHostRuntime host;
        REQUIRE(host.init());
        const std::string pre = "globalThis.__bigFile = " + std::string("\"") + path + "\";";
        JSValue r = JS_Eval(host.context(), pre.c_str(), pre.size(), "<pre>", JS_EVAL_TYPE_GLOBAL);
        JS_FreeValue(host.context(), r);
        REQUIRE(host.evalModuleBuffer(kModule, sizeof kModule - 1, "teardown.js") == 0);
        const auto until = std::chrono::steady_clock::now() + std::chrono::seconds(5);
        while (std::chrono::steady_clock::now() < until) {
            host.pump();
            JSValue v = JS_Eval(host.context(), "globalThis.__started", 20, "<p>", JS_EVAL_TYPE_GLOBAL);
            int32_t started = 0;
            JS_ToInt32(host.context(), &started, v);
            JS_FreeValue(host.context(), v);
            if (started)
                break;
        }
        host.pump();
        // The runtime is destroyed here with the three requests unfinished.
    }
    std::remove(path.c_str());
    SUCCEED();
}
