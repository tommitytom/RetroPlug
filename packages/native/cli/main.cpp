// retroplug-cli — a standalone txiki/QuickJS executable over a REAL `Backend`. No Node at runtime: the
// binary embeds the txiki host + the emulator cores and returns the session's exit code.
//
//   retroplug-cli <command> [args...]     run a baked-in command (render, …) via the TS dispatcher
//   retroplug-cli <session.js> [args...]  run a JavaScript session file by path
//
// This launcher is deliberately dumb about commands: it evals the compiled-in root dispatcher bundle
// (cli/cli.ts → rp_cli_bundle) for anything that isn't a `.js` file path, passing the FULL arg vector so
// the TS side owns command routing + all help text. A `.js` argument is slurped and evaled directly (the
// dispatcher is skipped). Both paths load the launch packs and register the cli set. Commands are added in TS
// (cli/tools.ts), never here.
//
// It binds the same JS surface the test host (src/main.cpp) and the plugin expose — the Backend over
// globalThis[Symbol.for("plugin")].__rpcSend and console.log -> stdout; a session ends through txiki's own
// globalThis.tjs.exit(code), which ends the process with the code.
// Deliberately a near-clone of src/main.cpp's host body; a shared host-run helper can be factored later.

#include <chrono>
#include <csignal>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

#include "dpfjs/host/TjsHostRuntime.hpp"  // shared txiki/QuickJS host (+ tjs.h/quickjs.h)

#include "host/engine/Engine.hpp"
#include "host/engine/EngineInvoker.hpp"
#include "host/rpc/BackendRpcRegistration.hpp"
#include "TypedRpcServer.h"
#include "codecs/QuickJSCodec.h"
#include "transports/QuickJSTransport.h"
#include "host/HostServices.hpp"
#include "host/js/SharedModules.hpp"
#include "host/packs/ProcessPacks.hpp"
#include "host/js/PackModules.hpp"
#include "host/js/ModulePath.hpp"
#include "host/SessionPump.hpp"
#include "host/QuickJsGlobals.hpp"
#include "host/devices/ProviderHost.hpp"  // the rp_device_host this product starts its providers with
#include "rp_product_providers.hpp"       // generated, in this product's own include dir: its providers and their facets

using BackendRpcServer = rpcpp::TypedRpcServer<rpcpp::Empty, rpcpp::QuickJSCodec>;

// The root CLI dispatcher, compiled into the binary (retroplug-modc bytecode of the cli set's `rp:cli`
// (cli/cli.ts), see packages/native/CMakeLists.txt). It owns command routing + all help; this launcher just evals it.
extern "C" {
extern const std::uint8_t  rp_cli_bundle[];
extern const std::uint32_t rp_cli_bundle_size;
// The CLI's shared module set: the contract modules the dispatcher imports by name.
extern const rp_js_module  rp_cli_modules[];
extern const std::uint32_t rp_cli_modules_count;
// The TypeScript type stripper (ts-blank-space + the TS parser), also compiled in but as GLOBAL CODE
// rather than a module, and loaded ON DEMAND — see jsLoadTsStripper below.
extern const std::uint8_t  rp_ts_stripper_bundle[];
extern const std::uint32_t rp_ts_stripper_bundle_size;
// The test SDK as MODULE bytecode, compiled under the module name `retroplug-cli` (tjsc -n). Registered
// before a session evaluates so `import ... from "retroplug-cli"` resolves from QuickJS's loaded-module
// table with no file on disk - see registerSdkModule below.
extern const std::uint8_t  rp_retroplug_cli[];
extern const std::uint32_t rp_retroplug_cli_size;
// The SDK's .d.ts as raw text. This one IS still written to disk, because editors and tsc read
// declarations from the filesystem; a bare specifier reaches it through a tsconfig `paths` entry.
extern const unsigned char rp_sdk_dts[];
extern const unsigned int  rp_sdk_dts_size;
extern const char          rp_sdk_hash[];  // content stamp, so the staleness check is O(1)
}

namespace {

// True when `s` ends with `.js` — the launcher treats such an argv[1] as a session file path to eval
// directly (skipping the dispatcher). Everything else is a command for the dispatcher.
bool endsWithJs(const char* s) {
    const std::size_t n = std::strlen(s);
    return n >= 3 && std::strcmp(s + n - 3, ".js") == 0;
}

// A long-running session opts out of the bounded batch pump: a live MIDI bridge calls globalThis.__rp_keepAlive()
// during setup, and a test file's harness calls __rp_holdTestFile() at its first test(). The launcher then pumps
// until tjs.exit or Ctrl-C, so a bridge can react to MIDI indefinitely and a test file can run as long as its cases
// take. Set on the single JS thread; read by the pump loop.
bool g_keepAlive = false;
JSValue jsKeepAlive(JSContext*, JSValueConst, int, JSValueConst*) {
    g_keepAlive = true;
    return JS_UNDEFINED;
}

// globalThis.__rp_onInterrupt(fn) - a session asks to hear Ctrl-C instead of being stopped by it. Only the unbounded
// (keepAlive) loop honours it: the FIRST SIGINT calls fn on the JS thread, restores the default disposition so a
// second one kills the process (a job wedged in native would otherwise hang the exit), and the loop carries on until
// the session calls tjs.exit. A batch export uses it to cancel its job and exit non-zero; a bridge, whose normal end is
// Ctrl-C, registers nothing and keeps the clean exit 0.
JSValue g_onInterrupt = JS_UNDEFINED;
JSValue jsOnInterrupt(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    JS_FreeValue(ctx, g_onInterrupt);
    g_onInterrupt = (argc >= 1 && JS_IsFunction(ctx, argv[0])) ? JS_DupValue(ctx, argv[0]) : JS_UNDEFINED;
    return JS_UNDEFINED;
}

// globalThis.__rp_loadTsStripper() — evaluate the compiled-in type stripper into this context, defining
// globalThis.__stripTypes(source, filename). Called ONCE, lazily, by cli/tsStrip.ts when a `test` / `run`
// command actually has TypeScript to strip; every other command never pays the ~4 MB. Global-code
// bytecode (tjsc without -m), so it loads exactly the way RenderHost loads the render worker.
JSValue jsLoadTsStripper(JSContext* ctx, JSValueConst, int, JSValueConst*) {
    JSValue obj = JS_ReadObject(ctx, rp_ts_stripper_bundle, rp_ts_stripper_bundle_size, JS_READ_OBJ_BYTECODE);
    if (JS_IsException(obj)) return obj;
    JSValue res = JS_EvalFunction(ctx, obj);  // consumes obj
    if (JS_IsException(res)) return res;
    JS_FreeValue(ctx, res);
    return JS_UNDEFINED;
}

// Register the embedded SDK under its module name, WITHOUT evaluating it. JS_ReadObject alone is enough:
// deserializing module bytecode creates the JSModuleDef, which enters ctx->loaded_modules, and
// js_host_resolve_imported_module checks that table before ever calling the module loader. So a session's
// `import ... from "retroplug-cli"` links against this and no file is ever looked for.
//
// Not evaluated here: the module body runs lazily when something actually imports it, so a session that
// does not use the SDK pays only the deserialize.
void registerSdkModule(JSContext* ctx) {
    JSValue mod = JS_ReadObject(ctx, rp_retroplug_cli, rp_retroplug_cli_size, JS_READ_OBJ_BYTECODE);
    if (JS_IsException(mod)) {
        // Non-fatal here: the session's import of it then fails with its own error.
        std::fprintf(stderr, "retroplug-cli: the SDK module did not load\n");
        tjs_dump_error(ctx);
        return;
    }
    if (JS_VALUE_GET_TAG(mod) == JS_TAG_MODULE && JS_ResolveModule(ctx, mod) < 0) {
        std::fprintf(stderr, "retroplug-cli: the SDK module did not load\n");
        tjs_dump_error(ctx);
    }
    JS_FreeValue(ctx, mod);
}

// globalThis.__rp_sdkAsset(name) -> string. "d.ts" hands back the embedded SDK's declarations, "hash" its
// content stamp. Read by cli/sdkAssets.ts when it materializes the SDK for a consumer's tests; nothing
// is decoded here, the arrays are plain UTF-8.
JSValue jsSdkAsset(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    if (argc < 1) return JS_NULL;
    const char* name = JS_ToCString(ctx, argv[0]);
    if (!name) return JS_NULL;
    JSValue out = JS_NULL;
    if (std::strcmp(name, "d.ts") == 0)
        out = JS_NewStringLen(ctx, reinterpret_cast<const char*>(rp_sdk_dts), rp_sdk_dts_size);
    else if (std::strcmp(name, "hash") == 0)
        out = JS_NewString(ctx, rp_sdk_hash);
    JS_FreeCString(ctx, name);
    return out;
}

// Ctrl-C stops a long-running session (and any batch command). The handler must be async-signal-safe, so it
// only flips a sig_atomic_t; the pump loop checks it and exits 0, or hands it to a session that asked to hear it
// (jsOnInterrupt), which then ends the process itself.
volatile std::sig_atomic_t g_sigint = 0;
void onSigint(int) { g_sigint = 1; }

// Binary, so the bytes are the file's on every platform: Windows' text mode ends a read at a 0x1A byte, which a bundle's
// string literal can hold raw (esbuild writes control characters unescaped), and turns CRLF into LF.
std::string slurp(const std::string& path) {
    std::ifstream in(path, std::ios::binary);
    if (!in) throw std::runtime_error("cannot open " + path);
    std::ostringstream ss;
    ss << in.rdbuf();
    return ss.str();
}

// The leading `--pack <dir>` pairs (docs/downloadable-packs-m4a-design.md section 4): development pack folders for this
// run, taken off the arguments before anything reads them. Only before the command or session file, so a tool's own
// arguments are never read as one. Each folder is made absolute, so a session child running elsewhere names the same
// one.
struct LaunchArgs {
    std::vector<char*>                 argv;  // argv[0] and everything after the pairs
    std::vector<std::filesystem::path> packDirs;
    std::string                        error;
};

LaunchArgs takePackArgs(int argc, char** argv) {
    LaunchArgs out;
    out.argv.push_back(argv[0]);
    int i = 1;
    while (i < argc && std::strcmp(argv[i], "--pack") == 0) {
        if (i + 1 >= argc) {
            out.error = "--pack needs a pack's version folder";
            return out;
        }
        std::error_code             ec;  // absolute() with it does not throw; a failure keeps the path as given
        const std::filesystem::path dir = std::filesystem::absolute(argv[i + 1], ec);
        out.packDirs.push_back(ec ? std::filesystem::path(argv[i + 1]) : dir);
        i += 2;
    }
    for (; i < argc; ++i) out.argv.push_back(argv[i]);
    out.argv.push_back(nullptr);  // argv[argc] is null
    return out;
}

// `dirs` put at the front of RETROPLUG_PACK_PATH, so the session children the dispatcher starts (they inherit the
// environment, cli/childSession.ts) load the same development packs. The launch load reads them twice, from devDirs and
// from the variable, and discovery counts the same folder once. On Windows `string()` converts through the ANSI code
// page, which is what the paths came in as (argv); a working directory outside that code page, which absolute() adds,
// throws there, and main reports it as an error.
void prependPackPath(const std::vector<std::filesystem::path>& dirs) {
    if (dirs.empty()) return;
#if defined(_WIN32)
    const char separator = ';';
#else
    const char separator = ':';
#endif
    std::string value;
    for (const auto& dir : dirs) value += (value.empty() ? "" : std::string(1, separator)) + dir.string();
    if (const char* old = std::getenv("RETROPLUG_PACK_PATH"); old && *old) value += separator + std::string(old);
#if defined(_WIN32)
    _putenv_s("RETROPLUG_PACK_PATH", value.c_str());
#else
    setenv("RETROPLUG_PACK_PATH", value.c_str(), 1);
#endif
}

// The product's calls, for a host with no shared MIDI stream and nothing to hold (see the ProviderHost below).
bool reserveNothing(void*, const std::string&, const std::string&) { return true; }
void noInputsToGiveUp(void*, bool) {}
void alreadyRestored(void*) {}

} // namespace

int main(int argc, char** argv) try {
    // The `--pack` pairs come off first; argc and argv are then the stripped vector, which `launch` keeps alive.
    const LaunchArgs launch = takePackArgs(argc, argv);
    if (!launch.error.empty()) {
        std::fprintf(stderr, "retroplug-cli: %s\n", launch.error.c_str());
        return 2;
    }
    prependPackPath(launch.packDirs);  // before the runtime starts, so its environment and its children's carry them
    argc = static_cast<int>(launch.argv.size() - 1);
    argv = const_cast<char**>(launch.argv.data());

    // n8-load / n8-play / n8-bridge / n8-sync are TS tools (packages/n8/ts/cli/n8*.ts; n8-sync is risa's pack's,
    // its repo's ts/cli/n8Sync.ts) over the N8 pack's facet and the MIDI facet: n8-load is a linear script, and the two
    // bridges opt into the launcher's long-running pump (globalThis.__rp_keepAlive) so they ride it instead of a
    // native loop. Nothing to intercept here - they route through the dispatcher below.

    // A `.js` argv[1] is a session file we eval directly; anything else (incl. no args) goes to the
    // compiled-in dispatcher, which prints help and routes commands. The args exposed to JS start after
    // the file path (argv[2..]) for a file, or include the command (argv[1..]) for the dispatcher.
    const bool runFile = argc >= 2 && endsWithJs(argv[1]);
    const int  argStart = runFile ? 2 : 1;

    rp::host::PackHostRuntime host;
    if (!host.init()) {
        std::fprintf(stderr, "TjsHostRuntime init failed\n");
        return 1;
    }
    JSContext* ctx = host.context();

    // The backend service graph (see host/HostServices.hpp). The CLI exposes the whole surface (incl. the
    // debug facet), so it mounts every facet.
    // The launch packs load before the Engine in svc is built, for the dispatcher and a session file alike: a pack's kind
    // items' runtimes join an Engine only at its construction, and a session's SDK
    // commits the packs' TS parts before its body runs.
    rp::host::packs::ensureLaunchPacks(launch.packDirs);
    HostServices svc;
    // The providers of the packages this product names in its PROVIDERS list (the N8 pack's, the Launchpad pack's and the
    // midi package's facet: docs/modular-graph-phase-f3-design.md sections 2 and 3,
    // docs/modular-graph-phase-f5b-design.md section 4), started after the engine and before a session can publish a
    // graph, and their facets mounted below beside the CLI's own through the generated rp_register_package_rpc: every
    // product registers its packs one way, and the N8 sessions, the Launchpad probe and the live-MIDI bridges a CLI
    // script opens arrive in the same facets. Never restored: a provider's persisted state is the UI's (n8.cfg's
    // streaming link, left enabled in the standalone or the plugin), and restoring it here would claim the serial port
    // the CLI's own N8 sessions open. For the same reason the facet's link half
    // (n8LinkConfig, n8SetPort, n8Connect, n8SetLookahead) is the UI's, which persists the n8.cfg the standalone and
    // the plugin share with this config dir: a CLI session uses the session half, never the link half. At every exit
    // the plans are reclaimed first, while the links the providers installed are alive (a node may use its handle in
    // destroy), then the providers stop; `teardown` is declared before `driver` so that ~AudioDriverRpcService has
    // stopped any audio thread by then.
    //
    // The product's own calls are no-ops: the CLI owns no shared MIDI stream, so a claimed pair is kept out of nothing, a
    // scan has no inputs to give up and the rendezvous ends at once. Said rather than left to ProviderHost's record,
    // which the CLI has no reader for (the harness facet's drainProductCalls is the test hosts'): a record nothing
    // drains would grow a line per claim and per scan edge for the life of the process.
    rp::host::ProviderHost deviceHost{svc.engine, svc.host.configDir(),
                                      rp::host::ProviderHost::Calls{nullptr, &reserveNothing, &noInputsToGiveUp,
                                                                    &alreadyRestored}};
    rp::Providers          providers = rp_start_providers(deviceHost.get());
    struct Teardown {
        Engine&        engine;
        rp::Providers& providers;
        ~Teardown() {
            engine.clearGraph();
            rp_stop_providers(providers);
            // RETROPLUG_TEARDOWN_TRACE: say the exit ran. Before the exit hook below, this line was never reached on a
            // normal exit - tjs.exit() ended the process from inside the JS call, so main's frame never unwound - and a
            // claimed Launchpad kept its Programmer mode. tools/run-cli-ts-tests.sh's section 6h asserts it.
            if (std::getenv("RETROPLUG_TEARDOWN_TRACE") != nullptr)
                std::fprintf(stderr, "teardown: graph cleared, providers stopped\n");
        }
    } teardown{svc.engine, providers};
    // The two facets the plugin and the SDL standalone deliberately do NOT mount, so they are not
    // in HostServices: ~AudioDriverRpcService has teardown side effects a host that never uses the
    // facet should not inherit.
    DebugRpcService       debugSvc{svc.engine};
    AudioDriverRpcService driver{svc.engine, svc.invoker};

    // rpcpp server over the QuickJS object codec (marshals request/response as live JS objects against
    // ctx — nothing serialized). No primary object: every facet is mounted cross-object. Async sink unused.
    rpcpp::QuickJSTransport transport(ctx, [](JSContext*, JSValue) {});
    BackendRpcServer server(transport, rpcpp::QuickJSCodec{ctx});
    registerAllBackendRpc(server, svc.host, svc.engineSvc, debugSvc, driver);
    rp_register_package_rpc(server, providers);

    JSValue global = JS_GetGlobalObject(ctx);

    // globalThis[Symbol.for("plugin")] = { __rpcSend }
    installPluginNamespace(ctx, [&](JSValue ns) {
        host.bindRpcSend(ns, [&server](JSContext* sctx, JSValueConst req) -> JSValue {
            auto out = server.processMessage(req);
            if (!out) return JS_NULL;        // notification / no reply
            return out->materialize(sctx);   // owned; handed back to JS
        });
        // .args — the session's argument vector (argv[2..]; argv[1] is the session .js). Read by
        // cli/session.ts's hostArgs(). Hung off our own namespace object because txiki already defines
        // tjs.args as a read-only accessor.
        JSValue args = JS_NewArray(ctx);
        for (int i = argStart, j = 0; i < argc; ++i, ++j)
            JS_SetPropertyUint32(ctx, args, static_cast<uint32_t>(j), JS_NewString(ctx, argv[i]));
        JS_SetPropertyStr(ctx, ns, "args", args);
    });

    // globalThis.tjs.exit is txiki's own, and this launcher installs nothing over it: txiki freezes `tjs` before an
    // embedder can wrap it, and the refused set was a TypeError left pending for the whole run. A session's exit reaches
    // main through txiki's exit HOOK, which the session pump installs below (host/SessionPump.hpp): the status is
    // recorded and the JS stack unwinds instead of the process ending inside the call, so the Teardown above - the graph,
    // the providers, the runtimes - runs on a NORMAL exit as it already did for a thrown session and for Ctrl-C.

    // globalThis.__rp_keepAlive — a long-running session (MIDI bridge) calls it to switch the pump from the
    // bounded batch backstop to run-until-exit (see the pump loop below).
    JS_SetPropertyStr(ctx, global, "__rp_keepAlive", JS_NewCFunction(ctx, jsKeepAlive, "__rp_keepAlive", 0));

    // globalThis.__rp_holdTestFile: the test harness (packages/testing/ts/harness.ts) holds a test file open from its
    // first test() to its own exit, the same way. Its own name, since the harness also runs under hosts whose
    // __rp_keepAlive carries another bound, and only this launcher holds a test file open for it.
    JS_SetPropertyStr(ctx, global, "__rp_holdTestFile",
                      JS_NewCFunction(ctx, jsKeepAlive, "__rp_holdTestFile", 0));

    // globalThis.__rp_onInterrupt: a session hears the first Ctrl-C (see jsOnInterrupt).
    JS_SetPropertyStr(ctx, global, "__rp_onInterrupt", JS_NewCFunction(ctx, jsOnInterrupt, "__rp_onInterrupt", 1));

    // globalThis.__rp_loadTsStripper — cli/tsStrip.ts calls it lazily to install __stripTypes.
    JS_SetPropertyStr(ctx, global, "__rp_loadTsStripper",
                      JS_NewCFunction(ctx, jsLoadTsStripper, "__rp_loadTsStripper", 0));

    // globalThis.__rp_sdkAsset — cli/sdkAssets.ts reads the embedded SDK text through it.
    JS_SetPropertyStr(ctx, global, "__rp_sdkAsset", JS_NewCFunction(ctx, jsSdkAsset, "__rp_sdkAsset", 1));

    JS_FreeValue(ctx, global);

    // The session pump, BEFORE any session code runs: a `.js` file's body is evaluated below and may call tjs.exit on its
    // very first line, and the exit HOOK it takes (host/SessionPump.hpp, tjs.h) has to be installed by then. It also
    // clears a refused `tjs.exit` override's pending TypeError and takes over the loop's stop request.
    //
    // Its pumpOnce is one turn of the loop, and the session's end when something threw that nothing caught. txiki turns
    // such an error (a throw in an async module body, a rejection nothing cancelled, a throw in a timer or another
    // callback it invoked) into a pending exception and a request to stop ITS loop; this launcher drives the loop itself,
    // so unless it looks the error is dropped: a plain session would say only that it did not complete, a kept-alive one
    // would pump for ever (a test file until `retroplug-cli test` timed it out), and a timer's throw would be lost. A
    // test file's rejections and timer throws reach its harness first (packages/testing/ts/harness.ts records them and
    // fails the case); anything else (a throw in a queueMicrotask job, say) ends the file here, with no TAP, and the
    // runner fails it. This launcher keeps its own SIGINT and keep-alive handling around it.
    rp::host::SessionPump pump(host);
    // A Ctrl-C handed to the session's own __rp_onInterrupt hook can throw. tjs_dump_error has already taken that
    // exception (so the pump sees none pending), and this flag carries the verdict: a hook that throws ends the session,
    // as an async one that rejects does.
    bool hookThrew = false;

    // The cli set's contract modules first, on both paths: the dispatcher and the SDK import them by name, and the pack
    // loader links a pack's TS parts to the same ones. A `.js` path is then slurped + evaled; otherwise the compiled-in
    // dispatcher runs (it reads the command from the args we exposed above and prints help / routes it).
    int rc;
    const std::string why = rp::host::registerSharedModules(ctx, rp_cli_modules, rp_cli_modules_count);
    if (!why.empty()) {
        std::fprintf(stderr, "retroplug-cli: %s\n", why.c_str());
        rc = 1;
    } else {
        rp::host::installPackLoader(ctx, rp::host::packs::processPacks(), rp_cli_modules, rp_cli_modules_count);
        if (runFile) {
            // Only a session file imports the SDK, so only it pays the deserialize; `render` / `n8-bridge` / help never
            // touch it. The SDK's imports resolve to the modules registered above.
            registerSdkModule(ctx);
            const std::string code = slurp(argv[1]);
            // Named with native separators: on Windows txiki finds the file's folder by its last '\' alone, so a
            // forward-slash name would resolve `./sibling.js` against the working directory.
            const std::string moduleName = rp::host::nativeModulePath(argv[1]);
            rc = host.evalModuleBuffer(code.data(), code.size(), moduleName.c_str());
        } else {
            rc = host.evalModuleBytecode(rp_cli_bundle, rp_cli_bundle_size);
        }
    }
    // A session that took its exit through the hook has already unwound: an evaluation path that still reports a
    // failure for it (one this launcher does not know about) must not print "session eval failed" over a clean exit.
    if (rc != 0 && !pump.exitTaken()) {
        std::fprintf(stderr, "session eval failed\n");
        return 1;
    }

    std::signal(SIGINT, onSigint);

    // Drive the job loop. ES modules evaluate async in QuickJS, so the module body (the dispatcher + the tool)
    // runs during these pumps. Every session's first kFastPumps pumps run back to back, so one that takes many
    // event-loop turns is not paced by a sleep. A normal command runs to completion + calls tjs.exit within the bounded
    // backstop; a long-running session calls __rp_keepAlive() during setup, and a test file is held open by its
    // harness (__rp_holdTestFile): either drops us into the unbounded loop below, which runs until tjs.exit or Ctrl-C.
    // Past the fast pumps a bounded session is waited for at ~1 ms a pump, up to a 10 s wall-clock backstop (a pack's
    // part still evaluating, a top-level await, is the case it exists for).
    constexpr int kFastPumps      = 20000;
    int           pumps           = 0;
    const auto    sessionDeadline = std::chrono::steady_clock::now() + rp::host::kHostReadyDeadline;
    for (; !pump.exitTaken() && !g_sigint && !g_keepAlive && !pump.threw(); ++pumps) {
        if (pumps >= kFastPumps) {
            if (std::chrono::steady_clock::now() >= sessionDeadline) break;
            std::this_thread::sleep_for(std::chrono::milliseconds(1));
        }
        pump.pumpOnce();
    }

    if (g_keepAlive && !pump.threw()) {
        // Long-running session (a live MIDI bridge, a test file): pump until it exits, throws or Ctrl-C. Past the fast
        // pumps the 250us cadence matches the native bridge loop; the session's own setInterval poll fires as the loop
        // pumps.
        while (!pump.exitTaken() && !pump.threw() && !hookThrew) {
            if (g_sigint) {
                if (JS_IsUndefined(g_onInterrupt)) break;
                // Hand the first Ctrl-C to the session; a second one gets the default action.
                g_sigint = 0;
                std::signal(SIGINT, SIG_DFL);
                JSValue r = JS_Call(ctx, g_onInterrupt, JS_UNDEFINED, 0, nullptr);
                if (JS_IsException(r)) {
                    // The hook may have ENDED the session itself (a live bridge that releases its devices and then
                    // calls tjs.exit(130), say): the exception is then the exit hook's uncatchable marker - the
                    // unwinding, not an error - so it is cleared, no marker is printed, and the process ends with the
                    // hook's own code. Anything else out of the hook is a throw, and ends the session as one.
                    if (pump.exitTaken()) {
                        JS_FreeValue(ctx, JS_GetException(ctx));
                    } else {
                        tjs_dump_error(ctx);
                        hookThrew = true;
                    }
                }
                JS_FreeValue(ctx, r);
                JS_FreeValue(ctx, g_onInterrupt);
                g_onInterrupt = JS_UNDEFINED;
            }
            pump.pumpOnce();
            if (pumps < kFastPumps)
                ++pumps;
            else
                std::this_thread::sleep_for(std::chrono::microseconds(250));
        }
    } else if (!pump.threw() && !hookThrew && !pump.exitTaken() && !g_sigint) {
        std::fprintf(stderr, "session did not complete (tjs.exit never called)\n");
        return 1;
    }
    JS_FreeValue(ctx, g_onInterrupt);
    g_onInterrupt = JS_UNDEFINED;
    // A session that threw has said what (pumpOnce) and fails, kept alive or not.
    if (pump.threw() || hookThrew) return 1;
    // A Ctrl-C (g_sigint) without tjs.exit is a clean exit 0 for a session that registered no interrupt hook; one
    // that did ends the process itself (the render tool exits 1).
    return pump.exitTaken() ? pump.exitCode() : 0;
} catch (const std::exception& e) {
    std::fprintf(stderr, "error: %s\n", e.what());
    return 1;
}
