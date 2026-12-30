// retroplug-ui-test: a TypeScript-bundle runner for the headless UI harness.
//
// The counterpart of packages/native/test/ui/UiTsRunner.cpp, but wired to the test
// conventions (like retroplug-host): the TS harness self-reports TAP via console.log and sets
// the exit code through globalThis.tjs.exit — so this runner just boots the harness, installs the
// `retroplug-ui` (`ui.*`) namespace + the tjs.exit hook, evals the test bundle, and drives the JS job
// loop until the harness exits. The harness boots the React UI on a headless software LVGL
// display (RenderCore) driven by the backend RPC (UiHarness). Only the render-tree
// surface is exposed; system state is driven through the stores over the bound backend RPC.
//
//   retroplug-ui-test --test <bundle.js>

#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <memory>
#include <sstream>
#include <string>
#include <utility>
#include <vector>

#include "UiHarness.hpp"

extern "C" {
    #include <quickjs.h>   // JS_* (the runtime itself is owned by the harness's engine)
}

namespace {

// Owned via a raw pointer, NOT a static std::unique_ptr, and deliberately so.
// The harness signals completion with tjs.exit(code); txiki's native
// tjs.exit calls libc exit(), which runs static destructors. A static unique_ptr
// here would then tear the harness down — JS_FreeRuntime -> GC finalizers ->
// ~BasicComponent — *reentrantly*, while a JS call frame (the tjs.exit call
// itself) is still live on the stack inside uv_run. Freeing the runtime under
// its own live stack is a use-after-free (segfault on Windows; the tjs.exit hook
// below can't reliably shadow the native one because txiki re-creates the `tjs`
// global on every module evaluation). A raw pointer has no destructor for exit()
// to trigger, so native exit() cleanly terminates the process with the test's
// own code; the orderly fallback path (test never called exit) deletes it
// explicitly, when no JS is on the stack.
rpuigf::UiHarness* g_harness = nullptr;

// The exit code the harness reports through globalThis.tjs.exit(). One runner per process,
// single-threaded (mirrors retroplug-host's g_exit).
struct ExitState { int code = 0; bool set = false; };
ExitState g_exit;

JSValue jsExit(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    int code = 0;
    if (argc >= 1) JS_ToInt32(ctx, &code, argv[0]);
    g_exit.code = code;
    g_exit.set = true;
    return JS_UNDEFINED;
}

// Binary, so the bytes are the file's on every platform: Windows' text mode ends a read at a 0x1A byte, which a test
// bundle's string literal can hold raw (esbuild writes control characters unescaped; packs-rom-pick's ROM bytes did,
// Windows CI run 48227283670), and turns CRLF into LF.
std::string slurpText(const std::string& path) {
    std::ifstream in(path, std::ios::binary);
    if (!in) throw std::runtime_error("cannot open " + path);
    std::ostringstream ss;
    ss << in.rdbuf();
    return ss.str();
}

rpuigf::RenderCore& coreOrThrow() {
    if (!g_harness) throw std::runtime_error("ui.boot() must be called first");
    return g_harness->core();
}

JSValue widgetInfoToJs(JSContext* ctx, const rpuigf::WidgetInfo& wi) {
    if (!wi.found) return JS_NULL;
    JSValue o = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, o, "x",          JS_NewInt32(ctx, wi.x));
    JS_SetPropertyStr(ctx, o, "y",          JS_NewInt32(ctx, wi.y));
    JS_SetPropertyStr(ctx, o, "width",      JS_NewInt32(ctx, wi.width));
    JS_SetPropertyStr(ctx, o, "height",     JS_NewInt32(ctx, wi.height));
    JS_SetPropertyStr(ctx, o, "childCount", JS_NewUint32(ctx, wi.childCount));
    JS_SetPropertyStr(ctx, o, "state",      JS_NewUint32(ctx, wi.state));
    JS_SetPropertyStr(ctx, o, "text",       JS_NewStringLen(ctx, wi.text.data(), wi.text.size()));
    return o;
}

// -- ui trampolines (Symbol.for("retroplug-ui")) — the render-tree surface ----
JSValue jsUiBoot(JSContext* ctx, JSValueConst, int, JSValueConst*) {
    return JS_NewBool(ctx, g_harness != nullptr);  // booted by the runner before eval
}

JSValue jsUiPump(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    int iterations = 30;
    if (argc >= 1 && !JS_IsUndefined(argv[0])) JS_ToInt32(ctx, &iterations, argv[0]);
    try { coreOrThrow().pump(iterations); return JS_UNDEFINED; }
    catch (const std::exception& e) { return JS_ThrowTypeError(ctx, "ui.pump: %s", e.what()); }
}

JSValue jsUiReopen(JSContext* ctx, JSValueConst, int, JSValueConst*) {
    try { coreOrThrow().reopenEditor(); return JS_UNDEFINED; }
    catch (const std::exception& e) { return JS_ThrowTypeError(ctx, "ui.reopen: %s", e.what()); }
}

JSValue jsUiSnapshot(JSContext* ctx, JSValueConst, int, JSValueConst*) {
    try {
        const rpuigf::Snapshot s = coreOrThrow().snapshot();
        JSValue o = JS_NewObject(ctx);
        JS_SetPropertyStr(ctx, o, "width",  JS_NewUint32(ctx, s.width));
        JS_SetPropertyStr(ctx, o, "height", JS_NewUint32(ctx, s.height));
        JS_SetPropertyStr(ctx, o, "pixels", JS_NewArrayBufferCopy(ctx, s.argb.data(), s.argb.size()));
        return o;
    } catch (const std::exception& e) { return JS_ThrowTypeError(ctx, "ui.snapshot: %s", e.what()); }
}

JSValue jsUiSnapshotPng(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    if (argc < 1) return JS_ThrowTypeError(ctx, "ui.snapshotPng(path)");
    const char* path = JS_ToCString(ctx, argv[0]);
    if (!path) return JS_EXCEPTION;
    try {
        const bool ok = coreOrThrow().snapshotPng(path);
        JS_FreeCString(ctx, path);
        return JS_NewBool(ctx, ok);
    } catch (const std::exception& e) {
        JSValue err = JS_ThrowTypeError(ctx, "ui.snapshotPng: %s", e.what());
        JS_FreeCString(ctx, path);
        return err;
    }
}

JSValue jsUiWidgetCount(JSContext* ctx, JSValueConst, int, JSValueConst*) {
    try { return JS_NewInt64(ctx, (int64_t)coreOrThrow().widgetCount()); }
    catch (const std::exception& e) { return JS_ThrowTypeError(ctx, "ui.widgetCount: %s", e.what()); }
}

JSValue jsUiCountByType(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    int t = 0;
    if (argc >= 1) JS_ToInt32(ctx, &t, argv[0]);
    try { return JS_NewInt64(ctx, (int64_t)coreOrThrow().countByType(t)); }
    catch (const std::exception& e) { return JS_ThrowTypeError(ctx, "ui.countByType: %s", e.what()); }
}

JSValue jsUiFindByTestId(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    if (argc < 1) return JS_ThrowTypeError(ctx, "ui.findByTestId(name)");
    const char* name = JS_ToCString(ctx, argv[0]);
    if (!name) return JS_EXCEPTION;
    try {
        auto& c = coreOrThrow();
        JSValue r = widgetInfoToJs(ctx, c.widgetInfo(c.findByTestId(name)));
        JS_FreeCString(ctx, name);
        return r;
    } catch (const std::exception& e) {
        JSValue err = JS_ThrowTypeError(ctx, "ui.findByTestId: %s", e.what());
        JS_FreeCString(ctx, name);
        return err;
    }
}

JSValue jsUiFindByText(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    if (argc < 1) return JS_ThrowTypeError(ctx, "ui.findByText(text)");
    const char* text = JS_ToCString(ctx, argv[0]);
    if (!text) return JS_EXCEPTION;
    try {
        auto& c = coreOrThrow();
        JSValue r = widgetInfoToJs(ctx, c.widgetInfo(c.findByText(text)));
        JS_FreeCString(ctx, text);
        return r;
    } catch (const std::exception& e) {
        JSValue err = JS_ThrowTypeError(ctx, "ui.findByText: %s", e.what());
        JS_FreeCString(ctx, text);
        return err;
    }
}

JSValue jsUiFindByTextContaining(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    if (argc < 1) return JS_ThrowTypeError(ctx, "ui.findByTextContaining(substr)");
    const char* s = JS_ToCString(ctx, argv[0]);
    if (!s) return JS_EXCEPTION;
    try {
        auto& c = coreOrThrow();
        JSValue r = widgetInfoToJs(ctx, c.widgetInfo(c.findByTextContaining(s)));
        JS_FreeCString(ctx, s);
        return r;
    } catch (const std::exception& e) {
        JSValue err = JS_ThrowTypeError(ctx, "ui.findByTextContaining: %s", e.what());
        JS_FreeCString(ctx, s);
        return err;
    }
}

JSValue jsUiFindFirstByType(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    int t = 0;
    if (argc >= 1) JS_ToInt32(ctx, &t, argv[0]);
    try {
        auto& c = coreOrThrow();
        return widgetInfoToJs(ctx, c.widgetInfo(c.findFirstByType(t)));
    } catch (const std::exception& e) { return JS_ThrowTypeError(ctx, "ui.findFirstByType: %s", e.what()); }
}

JSValue jsUiFocused(JSContext* ctx, JSValueConst, int, JSValueConst*) {
    try {
        auto& c = coreOrThrow();
        return widgetInfoToJs(ctx, c.widgetInfo(c.focusedObject()));
    } catch (const std::exception& e) { return JS_ThrowTypeError(ctx, "ui.focused: %s", e.what()); }
}

JSValue jsUiTapKey(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    int key = 0;
    if (argc < 1 || JS_ToInt32(ctx, &key, argv[0]) < 0) return JS_EXCEPTION;
    int mod = 0; // optional DPF modifier mask (Shift=1) — lets a test type an uppercase char
    if (argc >= 2 && JS_ToInt32(ctx, &mod, argv[1]) < 0) return JS_EXCEPTION;
    try { coreOrThrow().tapKey(static_cast<std::uint32_t>(key), static_cast<std::uint32_t>(mod)); return JS_UNDEFINED; }
    catch (const std::exception& e) { return JS_ThrowTypeError(ctx, "ui.tapKey: %s", e.what()); }
}

JSValue jsUiClickAt(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    int x = 0, y = 0;
    if (argc < 2) return JS_ThrowTypeError(ctx, "ui.clickAt(x, y)");
    if (JS_ToInt32(ctx, &x, argv[0]) < 0 || JS_ToInt32(ctx, &y, argv[1]) < 0) return JS_EXCEPTION;
    try { coreOrThrow().clickAt(x, y); return JS_UNDEFINED; }
    catch (const std::exception& e) { return JS_ThrowTypeError(ctx, "ui.clickAt: %s", e.what()); }
}

JSValue jsUiMoveMouse(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    int x = 0, y = 0;
    if (argc < 2) return JS_ThrowTypeError(ctx, "ui.moveMouse(x, y)");
    if (JS_ToInt32(ctx, &x, argv[0]) < 0 || JS_ToInt32(ctx, &y, argv[1]) < 0) return JS_EXCEPTION;
    try { coreOrThrow().moveMouse(x, y); return JS_UNDEFINED; }
    catch (const std::exception& e) { return JS_ThrowTypeError(ctx, "ui.moveMouse: %s", e.what()); }
}

// Turn the wheel at (x, y): ui.scrollAt(x, y, notchesY[, notchesX]). Vertical first — it's the axis every
// real wheel has (and the one the menu scrolls on).
JSValue jsUiScrollAt(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    int x = 0, y = 0;
    double notchesY = 0.0, notchesX = 0.0;
    if (argc < 3) return JS_ThrowTypeError(ctx, "ui.scrollAt(x, y, notchesY[, notchesX])");
    if (JS_ToInt32(ctx, &x, argv[0]) < 0 || JS_ToInt32(ctx, &y, argv[1]) < 0) return JS_EXCEPTION;
    if (JS_ToFloat64(ctx, &notchesY, argv[2]) < 0) return JS_EXCEPTION;
    if (argc >= 4 && JS_ToFloat64(ctx, &notchesX, argv[3]) < 0) return JS_EXCEPTION;
    try {
        coreOrThrow().scrollAt(x, y, static_cast<float>(notchesX), static_cast<float>(notchesY));
        return JS_UNDEFINED;
    } catch (const std::exception& e) { return JS_ThrowTypeError(ctx, "ui.scrollAt: %s", e.what()); }
}

JSValue jsUiRightClick(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    int x = 0, y = 0;
    if (argc < 2) return JS_ThrowTypeError(ctx, "ui.rightClick(x, y)");
    if (JS_ToInt32(ctx, &x, argv[0]) < 0 || JS_ToInt32(ctx, &y, argv[1]) < 0) return JS_EXCEPTION;
    try { coreOrThrow().rightClickAt(x, y); return JS_UNDEFINED; }
    catch (const std::exception& e) { return JS_ThrowTypeError(ctx, "ui.rightClick: %s", e.what()); }
}

// Inject the native gamepad buses. JS arg order is caller-friendly (name, press[, pad]); the core reorders
// to the bus shape (pad, name, press). pad defaults to 0 (a single virtual controller).
JSValue jsUiGamepadButton(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    if (argc < 2) return JS_ThrowTypeError(ctx, "ui.gamepadButton(name, press[, pad])");
    const char* name = JS_ToCString(ctx, argv[0]);
    if (!name) return JS_EXCEPTION;
    const bool press = JS_ToBool(ctx, argv[1]) != 0;
    int pad = 0;
    if (argc >= 3 && !JS_IsUndefined(argv[2])) JS_ToInt32(ctx, &pad, argv[2]);
    try { coreOrThrow().gamepadButton(pad, name, press); JS_FreeCString(ctx, name); return JS_UNDEFINED; }
    catch (const std::exception& e) { JSValue err = JS_ThrowTypeError(ctx, "ui.gamepadButton: %s", e.what()); JS_FreeCString(ctx, name); return err; }
}

JSValue jsUiHoldKey(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    std::uint32_t lvKey = 0;
    if (argc < 2) return JS_ThrowTypeError(ctx, "ui.holdKey(lvKey, press)");
    if (JS_ToUint32(ctx, &lvKey, argv[0]) < 0) return JS_EXCEPTION;
    const bool press = JS_ToBool(ctx, argv[1]) != 0;
    try { coreOrThrow().holdKey(lvKey, press); return JS_UNDEFINED; }
    catch (const std::exception& e) { return JS_ThrowTypeError(ctx, "ui.holdKey: %s", e.what()); }
}

JSValue jsUiGamepadAxis(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    if (argc < 2) return JS_ThrowTypeError(ctx, "ui.gamepadAxis(axis, value[, pad])");
    const char* name = JS_ToCString(ctx, argv[0]);
    if (!name) return JS_EXCEPTION;
    double value = 0;
    if (JS_ToFloat64(ctx, &value, argv[1]) < 0) { JS_FreeCString(ctx, name); return JS_EXCEPTION; }
    int pad = 0;
    if (argc >= 3 && !JS_IsUndefined(argv[2])) JS_ToInt32(ctx, &pad, argv[2]);
    try { coreOrThrow().gamepadAxis(pad, name, value); JS_FreeCString(ctx, name); return JS_UNDEFINED; }
    catch (const std::exception& e) { JSValue err = JS_ThrowTypeError(ctx, "ui.gamepadAxis: %s", e.what()); JS_FreeCString(ctx, name); return err; }
}

// Synthesize the native file-drop bus (the editor's PluginUI::uiFileDropped seam): newline-joined paths +
// window-space drop coords. Drives the App's useNativeEvent("file-drop") routing end to end.
JSValue jsUiFileDrop(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    if (argc < 1) return JS_ThrowTypeError(ctx, "ui.fileDrop(paths[, x, y])");
    const char* paths = JS_ToCString(ctx, argv[0]);
    if (!paths) return JS_EXCEPTION;
    int x = 0, y = 0;
    if (argc >= 2 && !JS_IsUndefined(argv[1])) JS_ToInt32(ctx, &x, argv[1]);
    if (argc >= 3 && !JS_IsUndefined(argv[2])) JS_ToInt32(ctx, &y, argv[2]);
    try { coreOrThrow().fileDropped(paths, x, y); JS_FreeCString(ctx, paths); return JS_UNDEFINED; }
    catch (const std::exception& e) { JSValue err = JS_ThrowTypeError(ctx, "ui.fileDrop: %s", e.what()); JS_FreeCString(ctx, paths); return err; }
}

// The staged ROMs directory (RETROPLUG_UI_TEST_ROMS, set by run-ui-tests.mjs) so a test can drop a
// real, bootable ROM by absolute path. Empty when unset.
JSValue jsUiRomDir(JSContext* ctx, JSValueConst, int, JSValueConst*) {
    const char* dir = std::getenv("RETROPLUG_UI_TEST_ROMS");
    return JS_NewString(ctx, dir ? dir : "");
}

// Advance the emulator so tiles get live frames (the plugin's audio thread does this; pump() only ticks
// LVGL). Drives the backend the UI reads over RPC.
JSValue jsUiAdvance(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    double ms = 0;
    if (argc >= 1) JS_ToFloat64(ctx, &ms, argv[0]);
    if (!g_harness) return JS_ThrowTypeError(ctx, "ui.advance: boot first");
    try { g_harness->advance(ms); return JS_UNDEFINED; }
    catch (const std::exception& e) { return JS_ThrowTypeError(ctx, "ui.advance: %s", e.what()); }
}

void installUiNamespace(JSContext* ctx) {
    const std::vector<std::pair<const char*, std::pair<JSCFunction*, int>>> fns = {
        { "boot",                 { jsUiBoot,                 0 } },
        { "pump",                 { jsUiPump,                 1 } },
        { "reopen",               { jsUiReopen,               0 } },
        { "snapshot",             { jsUiSnapshot,             0 } },
        { "snapshotPng",          { jsUiSnapshotPng,          1 } },
        { "widgetCount",          { jsUiWidgetCount,          0 } },
        { "countByType",          { jsUiCountByType,          1 } },
        { "findByTestId",         { jsUiFindByTestId,         1 } },
        { "findByText",           { jsUiFindByText,           1 } },
        { "findByTextContaining", { jsUiFindByTextContaining, 1 } },
        { "findFirstByType",      { jsUiFindFirstByType,      1 } },
        { "focused",              { jsUiFocused,              0 } },
        { "tapKey",               { jsUiTapKey,               2 } },
        { "holdKey",              { jsUiHoldKey,              2 } },
        { "clickAt",              { jsUiClickAt,              2 } },
        { "rightClick",           { jsUiRightClick,           2 } },
        { "moveMouse",            { jsUiMoveMouse,            2 } },
        { "scrollAt",             { jsUiScrollAt,             3 } },
        { "gamepadButton",        { jsUiGamepadButton,        2 } },
        { "gamepadAxis",          { jsUiGamepadAxis,          2 } },
        { "fileDrop",             { jsUiFileDrop,             3 } },
        { "romDir",               { jsUiRomDir,               0 } },
        { "advance",              { jsUiAdvance,              1 } },
    };
    JSValue global = JS_GetGlobalObject(ctx);
    JSValue sym    = JS_NewSymbol(ctx, "retroplug-ui", /*is_global*/ true);
    JSAtom atom    = JS_ValueToAtom(ctx, sym);
    JSValue ns     = JS_NewObjectProto(ctx, JS_NULL);
    for (const auto& [name, fnArgc] : fns)
        JS_SetPropertyStr(ctx, ns, name, JS_NewCFunction(ctx, fnArgc.first, name, fnArgc.second));
    JS_DefinePropertyValue(ctx, global, atom, ns, JS_PROP_C_W_E);
    JS_FreeAtom(ctx, atom);
    JS_FreeValue(ctx, sym);
    JS_FreeValue(ctx, global);
}

// globalThis.tjs.exit — the harness sets the exit code through it (mirrors
// retroplug-host). Override any txiki-provided exit so we record the code and return it.
void installExitHook(JSContext* ctx) {
    JSValue global = JS_GetGlobalObject(ctx);
    JSValue tjsObj = JS_GetPropertyStr(ctx, global, "tjs");
    if (JS_IsUndefined(tjsObj) || JS_IsNull(tjsObj)) {
        JS_FreeValue(ctx, tjsObj);
        tjsObj = JS_NewObject(ctx);
        JS_SetPropertyStr(ctx, global, "tjs", JS_DupValue(ctx, tjsObj));
    }
    JS_SetPropertyStr(ctx, tjsObj, "exit", JS_NewCFunction(ctx, jsExit, "exit", 1));
    JS_FreeValue(ctx, tjsObj);
    JS_FreeValue(ctx, global);
}

int runUiTestFile(const std::string& jsPath) {
    // Boot the harness FIRST: it owns the single JS runtime (LvglJsEngine) + the headless display +
    // the backend RPC bridge + the UI bundle. The test bundle runs IN this runtime.
    try {
        g_harness = new rpuigf::UiHarness();
        if (!g_harness->boot()) { std::fprintf(stderr, "UI harness boot failed\n"); return 1; }
    } catch (const std::exception& e) {
        std::fprintf(stderr, "UI harness boot: %s\n", e.what());
        return 1;
    }

    JSContext* ctx = g_harness->core().engineContext();
    if (!ctx) { std::fprintf(stderr, "no engine context\n"); return 1; }

    installUiNamespace(ctx);
    installExitHook(ctx);

    std::string code;
    try { code = slurpText(jsPath); }
    catch (const std::exception& e) { std::fprintf(stderr, "%s\n", e.what()); return 1; }

    const int rc = g_harness->core().evalTestModule(code.data(), code.size(), jsPath.c_str());
    if (rc != 0) { std::fprintf(stderr, "test module evaluation failed\n"); return 1; }

    // Drive the JS job loop until the harness's microtask + tests run and call tjs.exit (ES modules
    // evaluate async in QuickJS, so the module body runs here). The tests render via ui.pump() (which
    // drives LVGL). Bounded.
    for (int i = 0; i < 20000 && !g_exit.set; ++i) g_harness->core().engine().host().pump();

    // Orderly teardown ONLY on the fallback path where the test finished without
    // calling tjs.exit() (so we're here with no JS on the stack). The common path
    // is that tjs.exit() already terminated the process via libc exit(); see the
    // g_harness declaration for why we must not let exit() do this teardown.
    delete g_harness;
    g_harness = nullptr;

    if (!g_exit.set) {
        std::fprintf(stderr, "tests did not complete (tjs.exit never called)\n");
        return 1;
    }
    return g_exit.code;
}

} // namespace

int main(int argc, char** argv) {
    for (int i = 1; i < argc; ++i) {
        if (std::strcmp(argv[i], "--test") == 0) {
            if (i + 1 >= argc) {
                std::fprintf(stderr, "--test requires a JS file argument\n");
                return 2;
            }
            return runUiTestFile(argv[i + 1]);
        }
    }
    std::fprintf(stderr, "usage: %s --test <bundle.js>\n", argv[0]);
    return 2;
}
