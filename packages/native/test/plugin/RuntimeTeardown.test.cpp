// A runtime freed while libuv requests are still in flight (txiki's TJS_FreeRuntime, deps/dpf.js ... txiki/src/vm.c):
// file reads and Ed25519 verifies on the thread pool, and a fetch against a server whose body stalls. The requests
// complete into a context that is still alive and no JS runs meanwhile; before the drain, the callbacks ran into a
// freed context and the process segfaulted (the CLI's Ctrl-C during `pack install`, a UI test that awaits crypto).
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

#ifdef _WIN32
#include <process.h>
#define RP_GETPID _getpid
#else
#include <unistd.h>
#define RP_GETPID getpid
#endif

namespace {

// Starts the requests without awaiting their completion, and flags once all are underway. Nothing cancels them: the
// fetch's socket is torn down synchronously by the free, the reads and verifies finish in the drain.
const char kModule[] = R"JS(
globalThis.__started = 0;
const server = tjs.serve({
    listenIp: '127.0.0.1',
    port: 0,
    fetch: () => new Response(new ReadableStream({
        start(c) { c.enqueue(new TextEncoder().encode('head')); },
        pull() { return new Promise(() => {}); },
    })),
});
const key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(7), 'Ed25519', true, ['verify']);
for (let i = 0; i < 300; ++i) {
    tjs.readFile(globalThis.__bigFile).then(() => globalThis.__touch()).catch(() => {});
    crypto.subtle.verify('Ed25519', key, new Uint8Array(64), new Uint8Array(1024)).catch(() => {});
}
fetch(`http://127.0.0.1:${server.port}/`).then((r) => r.text()).catch(() => {});
globalThis.__started = 1;
)JS";

int g_touched = 0;

// What a continuation calls: JS that ran. The free must run none, so the count does not move once it begins.
JSValue touch(JSContext*, JSValueConst, int, JSValueConst*) {
    ++g_touched;
    return JS_UNDEFINED;
}

// Removes the file when the case ends, however it ends.
struct TempFile {
    std::string path;
    ~TempFile() { std::remove(path.c_str()); }
};

}  // namespace

TEST_CASE("a runtime freed with file reads, verifies and a stalled fetch in flight does not crash", "[teardown]") {
    // A file of a couple of megabytes: reads that finish inside the free's drain, not before it.
    const auto name = "rp-teardown-" + std::to_string(RP_GETPID()) + ".bin";
    TempFile file{(std::filesystem::temp_directory_path() / name).string()};
    {
        std::FILE* f = std::fopen(file.path.c_str(), "wb");
        REQUIRE(f != nullptr);
        static char block[1 << 20] = {};
        for (int i = 0; i < 2; ++i)
            std::fwrite(block, 1, sizeof block, f);
        std::fclose(f);
    }

    g_touched = 0;
    int touchedBeforeFree = 0;
    int32_t started = 0;
    {
        TjsHostRuntime host;
        REQUIRE(host.init());
        JSContext* ctx = host.context();
        JSValue global = JS_GetGlobalObject(ctx);
        JS_SetPropertyStr(ctx, global, "__touch", JS_NewCFunction(ctx, touch, "__touch", 0));
        JS_SetPropertyStr(ctx, global, "__bigFile", JS_NewString(ctx, file.path.c_str()));
        JS_FreeValue(ctx, global);
        REQUIRE(host.evalModuleBuffer(kModule, sizeof kModule - 1, "teardown.js") == 0);
        const auto until = std::chrono::steady_clock::now() + std::chrono::seconds(5);
        while (started == 0 && std::chrono::steady_clock::now() < until) {
            host.pump();
            JSValue v = JS_Eval(ctx, "globalThis.__started", 20, "<p>", JS_EVAL_TYPE_GLOBAL);
            JS_ToInt32(ctx, &started, v);
            JS_FreeValue(ctx, v);
        }
        REQUIRE(started == 1);
        host.pump();
        touchedBeforeFree = g_touched;
        // The runtime is destroyed here with the requests unfinished.
    }
    CHECK(g_touched == touchedBeforeFree);
}
