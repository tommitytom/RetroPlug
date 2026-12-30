#include "RenderCore.hpp"

#include <cstdlib>
#include <cstring>
#include <fstream>
#include <unordered_set>

// LVGL is built in custom-global mode (LV_GLOBAL_CUSTOM): the application must provide
// lv_global_default(). In the plugin DPF's LVGLWidget supplies a per-instance one
// (deps/dpf-widgets/generic/LVGL.cpp); headless we need a single process-wide instance.
// Zero-initialized like DPF's calloc; lv_init() populates it. Leaked intentionally
// (process-lifetime singleton).
extern "C" lv_global_t* lv_global_default(void) {
    static lv_global_t* g = static_cast<lv_global_t*>(std::calloc(1, sizeof(lv_global_t)));
    return g;
}

extern "C" {
    #include <quickjs.h>
}

#include "host/ui/LvglWheelScroll.hpp"           // shared wheel -> hit-tested scroll (plugin + SDL host)

// lv_binding_js internals (global widget registry + root window + PNG encoder).
#include "native/core/basic/comp.hpp"          // comp_map, BasicComponent, ECOMP_TYPE
#include "native/components/component.hpp"      // GetWindowInstance()
#include "native/core/img/png/lodepng.h"

namespace rpuigf {

namespace {

// The active render core, for the static JS testId trampoline (single runtime, single-threaded, one
// core at a time — same recovery pattern as the legacy harness's g_active).
RenderCore* g_active = nullptr;

// Simulated millisecond clock. Advanced by pump() so LVGL timers fire deterministically without
// wall-clock dependence.
std::uint32_t g_tickMs = 0;
std::uint32_t tickCb() { return g_tickMs; }

// No-op flush: the draw buffer already holds the rendered pixels; there's no GL texture / window to
// push to. Just acknowledge so LVGL continues. (The indev read callbacks + display/group scaffold are
// shared with the SDL host — see host/ui/SoftwareLvglDisplay.hpp.)
void flushCb(lv_display_t* disp, const lv_area_t*, uint8_t*) {
    lv_display_flush_ready(disp);
}

// Collect every live lv_obj under `o` (depth-first). The QUERIES below walk the live tree rather than
// the global comp_map: lv_binding_js can leave a freed component in comp_map after an unmount, and
// dereferencing its dangling instance crashes. The tree only holds live objects.
void collectTree(lv_obj_t* o, std::vector<lv_obj_t*>& out) {
    if (!o) return;
    out.push_back(o);
    const std::uint32_t n = lv_obj_get_child_count(o);
    for (std::uint32_t i = 0; i < n; ++i) collectTree(lv_obj_get_child(o, i), out);
}

// Live lv_binding_js components: the set of comp_map instances still present (so non-component LVGL
// objects + freed entries are both excluded from the queries).
std::unordered_set<BasicComponent*> validComponentSet() {
    std::unordered_set<BasicComponent*> valid;
    for (const auto& [uid, bc] : comp_map) if (bc) valid.insert(bc);
    return valid;
}

// globalThis.__rp_tagTestId(uid, name): the UI calls this from a ref so we can map a stable name to the
// rendered lv_obj. uid is lv_binding_js's component id (a string); comp_map resolves it to the native
// instance. Inert in the real plugin (the function isn't installed there — the UI uses optional
// chaining).
JSValue jsTagTestId(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    if (!g_active || argc < 2) return JS_UNDEFINED;
    const char* uid  = JS_ToCString(ctx, argv[0]);
    const char* name = JS_ToCString(ctx, argv[1]);
    if (uid && name) {
        auto it = comp_map.find(uid);
        if (it != comp_map.end() && it->second)
            g_active->recordTestId(name, it->second->instance);
    }
    if (uid)  JS_FreeCString(ctx, uid);
    if (name) JS_FreeCString(ctx, name);
    return JS_UNDEFINED;
}

} // namespace

bool Snapshot::isFlat() const {
    if (argb.size() < 8) return true;
    const std::uint32_t first = *reinterpret_cast<const std::uint32_t*>(argb.data());
    for (std::size_t i = 4; i + 4 <= argb.size(); i += 4)
        if (*reinterpret_cast<const std::uint32_t*>(argb.data() + i) != first)
            return false;
    return true;
}

RenderCore::RenderCore(std::uint32_t width, std::uint32_t height)
    : width_(width), height_(height) {}

RenderCore::~RenderCore() {
    // Disable display invalidation before tearing anything down. Deleting a widget tree that has grouped
    // objects makes LVGL refocus to a sibling and invalidate its style on the way out; that style walk is
    // a use-after-free (SIGSEGV) once memory starts being freed. lv_obj_invalidate() early-outs when its
    // display has invalidation disabled, so this skips those doomed walks entirely. Probability scaled
    // with menu depth, which is why a taller menu surfaced it.
    if (display_) lv_display_enable_invalidation(display_, false);
    // Clean the widget tree while the JS context is still alive (so delete events drain safely), then
    // shut the engine and tear down the LVGL display.
    if (lv_obj_t* scr = lv_screen_active()) lv_obj_clean(scr);
    engine_.shutdown();
    if (keypad_)  lv_indev_delete(keypad_);
    if (pointer_) lv_indev_delete(pointer_);
    if (display_) lv_display_delete(display_);
    if (group_)   lv_group_delete(group_);
    if (g_active == this) g_active = nullptr;
}

bool RenderCore::init() {
    if (booted_) return true;
    g_active = this;

    // --- LVGL: the cheap, non-GL subset of LVGLWidget::init ----------------
    lv_init(); // idempotent in v9
    lv_tick_set_cb(tickCb);

    // Display + indevs: the shared software-LVGL scaffold (host/ui/SoftwareLvglDisplay.hpp), also used by
    // the SDL host. Test-side flush is a no-op (we snapshot on demand).
    auto sd = retroplug::ui::createSoftwareDisplay(width_, height_, drawBuf_, flushCb, &input_);
    if (!sd.display) return false;
    display_ = sd.display;
    group_   = sd.group;
    keypad_  = sd.keypad;
    pointer_ = sd.pointer;

    // --- JS engine ----------------------------------------------------------
    if (!engine_.init()) return false;

    // Match PluginUI: black screen, stripped chrome, root pinned to 100% — so the headless snapshot is
    // chrome-free the same way the plugin's window is.
    retroplug::ui::applyChromelessScreen();

    engine_.setParamWriteCallback([](uint32_t, float) {});
    engine_.registerParameter(0, "gain");

    installTestIdHook();

    booted_ = true;
    return true;
}

void RenderCore::installTestIdHook() {
    JSContext* ctx = engine_.getContext();
    if (!ctx) return;
    JSValue g = JS_GetGlobalObject(ctx);
    JS_SetPropertyStr(ctx, g, "__rp_tagTestId",
                      JS_NewCFunction(ctx, jsTagTestId, "__rp_tagTestId", 2));
    JS_FreeValue(ctx, g);
}

void RenderCore::reopenEditor() {
    engine_.detachDisplay();
    pump(10);                 // flush LVGL async deletes from the unmount
    engine_.attachDisplay();
    pump(30);                 // let the re-mounted React tree settle
}

void RenderCore::pump(int iterations) {
    for (int i = 0; i < iterations; ++i) {
        g_tickMs += 23; // keep the UI tick roughly in step with an audio block
        if (JSContext* ctx = engine_.getContext()) {
            // arg0 = the simulated tick (ms) — mirrors the plugin/SDL hosts, which pass lv_tick_get();
            // the UI's hold-to-repeat timing reads it off the "frame" event.
            JSValue tickMs = JS_NewUint32(ctx, g_tickMs);
            engine_.emit("frame", 1, &tickMs);
            JS_FreeValue(ctx, tickMs);
        }
        engine_.tick();
        lv_timer_handler();
    }
}

Snapshot RenderCore::snapshot() {
    Snapshot out;
    lv_obj_t* scr = lv_screen_active();
    if (!scr) return out;
    lv_draw_buf_t* snap = lv_snapshot_take(scr, LV_COLOR_FORMAT_ARGB8888);
    if (!snap) return out;
    out.width  = snap->header.w;
    out.height = snap->header.h;
    const std::size_t bytes = static_cast<std::size_t>(out.width) * out.height * 4;
    out.argb.assign(snap->data, snap->data + bytes);
    lv_draw_buf_destroy(snap);
    return out;
}

bool RenderCore::snapshotPng(const std::string& path) {
    Snapshot s = snapshot();
    if (s.argb.empty()) return false;
    std::vector<unsigned char> rgb(static_cast<std::size_t>(s.width) * s.height * 3);
    for (std::size_t i = 0, n = static_cast<std::size_t>(s.width) * s.height; i < n; ++i) {
        rgb[i * 3 + 0] = s.argb[i * 4 + 2]; // B,G,R,A -> R,G,B
        rgb[i * 3 + 1] = s.argb[i * 4 + 1];
        rgb[i * 3 + 2] = s.argb[i * 4 + 0];
    }
    return lodepng_encode24_file(path.c_str(), rgb.data(), s.width, s.height) == 0;
}

std::size_t RenderCore::widgetCount() const {
    const auto valid = validComponentSet();
    std::vector<lv_obj_t*> objs;
    collectTree(lv_screen_active(), objs);
    std::size_t n = 0;
    for (lv_obj_t* o : objs) {
        auto* bc = static_cast<BasicComponent*>(lv_obj_get_user_data(o));
        if (bc && valid.count(bc)) ++n;
    }
    return n;
}

std::size_t RenderCore::countByType(int compType) const {
    const auto valid = validComponentSet();
    std::vector<lv_obj_t*> objs;
    collectTree(lv_screen_active(), objs);
    std::size_t n = 0;
    for (lv_obj_t* o : objs) {
        auto* bc = static_cast<BasicComponent*>(lv_obj_get_user_data(o));
        if (bc && valid.count(bc) && static_cast<int>(bc->type) == compType) ++n;
    }
    return n;
}

lv_obj_t* RenderCore::findFirstByType(int compType) const {
    const auto valid = validComponentSet();
    std::vector<lv_obj_t*> objs;
    collectTree(lv_screen_active(), objs);
    for (lv_obj_t* o : objs) {
        auto* bc = static_cast<BasicComponent*>(lv_obj_get_user_data(o));
        if (bc && valid.count(bc) && static_cast<int>(bc->type) == compType) return o;
    }
    return nullptr;
}

lv_obj_t* RenderCore::findByText(const std::string& text) const {
    std::vector<lv_obj_t*> objs;
    collectTree(lv_screen_active(), objs);
    for (lv_obj_t* o : objs) {
        if (!lv_obj_check_type(o, &lv_label_class)) continue; // live label: safe to read
        const char* t = lv_label_get_text(o);
        if (t && text == t) return o;
    }
    return nullptr;
}

lv_obj_t* RenderCore::findByTextContaining(const std::string& substr) const {
    std::vector<lv_obj_t*> objs;
    collectTree(lv_screen_active(), objs);
    for (lv_obj_t* o : objs) {
        if (!lv_obj_check_type(o, &lv_label_class)) continue;
        const char* t = lv_label_get_text(o);
        if (t && std::string(t).find(substr) != std::string::npos) return o;
    }
    return nullptr;
}

// A tag must die with its widget. findByTestId only checks that the recorded POINTER is in the live tree, and
// LVGL hands a freed object's memory to the next widget it creates - so an unmounted tile's id answered for
// whatever reused the address (on Windows' heap: the start menu's 1px separator, and new-project-guard failed).
// Re-tagging the same widget replaces its callback rather than stacking another.
void RenderCore::recordTestId(const std::string& name, lv_obj_t* obj) {
    testIds_[name] = obj;
    lv_obj_remove_event_cb_with_user_data(obj, onTaggedDelete, this);
    lv_obj_add_event_cb(obj, onTaggedDelete, LV_EVENT_DELETE, this);
}

void RenderCore::onTaggedDelete(lv_event_t* e) {
    auto*     self = static_cast<RenderCore*>(lv_event_get_user_data(e));
    lv_obj_t* obj  = lv_event_get_target_obj(e);
    // Only the entries still naming THIS object: the id may already have moved to a remounted widget.
    std::erase_if(self->testIds_, [obj](const auto& kv) { return kv.second == obj; });
}

lv_obj_t* RenderCore::findByTestId(const std::string& name) const {
    auto it = testIds_.find(name);
    if (it == testIds_.end()) return nullptr;
    // Only return it if still live (its slot may have unmounted).
    std::vector<lv_obj_t*> objs;
    collectTree(lv_screen_active(), objs);
    for (lv_obj_t* o : objs) if (o == it->second) return o;
    return nullptr;
}

lv_obj_t* RenderCore::focusedObject() const {
    if (!keypad_) return nullptr;
    lv_group_t* g = lv_indev_get_group(keypad_); // the menu's group once claimed
    return g ? lv_group_get_focused(g) : nullptr;
}

// The text a non-label object "reads as": its descendant labels, in tree order, space-joined. A menu row is
// usually a single lv_label and widgetInfo reads it straight; a row that composes several labels to lay out
// columns (the action-cycler row's `name  <  verb  >`, which needs real widgets because the font is
// proportional) would otherwise report no text at all, and navTo() — which steps until focused().text
// matches — would step straight past it. Composing keeps every text-driven query working on either shape.
static void collectLabelText(lv_obj_t* obj, std::string& out) {
    if (lv_obj_check_type(obj, &lv_label_class)) {
        const char* t = lv_label_get_text(obj);
        if (t && *t) {
            if (!out.empty()) out += ' ';
            out += t;
        }
        return; // a label's children (if any) are not its text
    }
    const std::uint32_t n = lv_obj_get_child_count(obj);
    for (std::uint32_t i = 0; i < n; ++i) collectLabelText(lv_obj_get_child(obj, i), out);
}

WidgetInfo RenderCore::widgetInfo(lv_obj_t* obj) const {
    WidgetInfo wi;
    if (!obj) return wi;
    wi.found = true;
    lv_area_t a;
    lv_obj_get_coords(obj, &a); // absolute (screen) coordinates
    wi.x = a.x1;
    wi.y = a.y1;
    wi.width  = lv_area_get_width(&a);
    wi.height = lv_area_get_height(&a);
    wi.childCount = lv_obj_get_child_count(obj);
    wi.state = lv_obj_get_state(obj); // LV_STATE_* bitmask (FOCUSED/HOVERED/PRESSED/…)
    if (lv_obj_check_type(obj, &lv_label_class)) {
        if (const char* t = lv_label_get_text(obj)) wi.text = t;
    } else {
        collectLabelText(obj, wi.text); // a multi-label row still reports the text it reads as
    }
    return wi;
}

// The DPF key code (the value input.ts expects) for an LVGL one.
static std::uint32_t dpfKey(std::uint32_t lvKey) {
    switch (lvKey) {
        case LV_KEY_UP:    return 0xE036;
        case LV_KEY_DOWN:  return 0xE038;
        case LV_KEY_RIGHT: return 0xE037;
        case LV_KEY_LEFT:  return 0xE035;
        case LV_KEY_ENTER: return 0x0D;
        case LV_KEY_ESC:   return 0x1B;
        default:           return lvKey;
    }
}

void RenderCore::emitKey(std::uint32_t lvKey, bool press, std::uint32_t mod) {
    JSContext* ctx = engine_.getContext();
    if (!ctx) return;
    JSValue args[3] = { JS_NewUint32(ctx, dpfKey(lvKey)), JS_NewBool(ctx, press), JS_NewUint32(ctx, mod) };
    engine_.emit("key", 3, args);
    for (JSValue& v : args) JS_FreeValue(ctx, v);
}

void RenderCore::tapKey(std::uint32_t lvKey, std::uint32_t mod) {
    input_.keyQueue.push_back(lvKey);
    // Mirror PluginUI: also fire the JS "key" channel (press then release) for handlers that live there
    // (prompt/capture/Esc/game input).
    emitKey(lvKey, true, mod);
    pump(2);  // keypad indev: PRESSED then RELEASED through lv_timer_handler
    emitKey(lvKey, false, mod);
    pump(1);
}

// A press reaches the keypad indev as tapKey's does (a second press without a release is the OS's key repeat); a
// release reaches only the "key" channel, the indev's having gone with its press.
void RenderCore::holdKey(std::uint32_t lvKey, bool press) {
    if (press) input_.keyQueue.push_back(lvKey);
    emitKey(lvKey, press, 0);
    pump(2);
}

void RenderCore::clickAt(std::int32_t x, std::int32_t y) {
    JSContext* ctx = engine_.getContext();
    auto emitMouse = [&](bool press) {
        if (!ctx) return;
        JSValue args[4] = { JS_NewUint32(ctx, 0), JS_NewBool(ctx, press),
                            JS_NewFloat64(ctx, x), JS_NewFloat64(ctx, y) };
        engine_.emit("mouse", 4, args);
        for (JSValue& v : args) JS_FreeValue(ctx, v);
    };
    input_.mousePos  = { x, y };
    input_.mouseDown = true;
    emitMouse(true);
    pump(2);  // register the press at (x,y)
    input_.mouseDown = false;
    emitMouse(false);
    pump(2);  // release -> LVGL fires CLICKED -> onClick
}

// Emit a RIGHT-button press+release on the "mouse" bus at (x,y) — the seam the App's right-click "open the
// instance menu" handler reads. Deliberately does NOT drive the LVGL pointer (no mouseDown_): a right click
// isn't the primary click, so it must not fire a tile's LVGL onClick — only the bus event matters here.
void RenderCore::rightClickAt(std::int32_t x, std::int32_t y) {
    JSContext* ctx = engine_.getContext();
    if (!ctx) return;
    auto emitMouse = [&](bool press) {
        JSValue args[4] = { JS_NewUint32(ctx, 2 /* DPF kMouseButtonRight */), JS_NewBool(ctx, press),
                            JS_NewFloat64(ctx, x), JS_NewFloat64(ctx, y) };
        engine_.emit("mouse", 4, args);
        for (JSValue& v : args) JS_FreeValue(ctx, v);
    };
    emitMouse(true);
    pump(2);  // let the App handler open + React re-render the menu
    emitMouse(false);
    pump(2);
}

// Move the (unpressed) pointer to (x,y). The pointer indev reads the released cursor at the new position,
// so LVGL fires LV_EVENT_HOVER_LEAVE on the old object + LV_EVENT_HOVER_OVER on the new → LV_STATE_HOVERED
// toggles + any onHoveredStyle applies. Mirrors the real plugin's onMotion path; no "mouse" button event.
void RenderCore::moveMouse(std::int32_t x, std::int32_t y) {
    input_.mouseDown = false;
    input_.mousePos  = { x, y };
    pump(2);  // let the indev read + LVGL hover-process the new released position
}

// Turn the wheel at (x,y). No JS bus event: neither the plugin nor the SDL host emits one — the wheel is
// swallowed into the LVGL scroll — so this is purely the shared scrollAtPoint the hosts call.
void RenderCore::scrollAt(std::int32_t x, std::int32_t y, float notchesX, float notchesY) {
    input_.mousePos = { x, y };  // the hosts scroll under the live cursor; keep hover consistent with it
    retroplug::ui::scrollAtPoint(x, y, notchesX, notchesY);
    pump(2);  // let LVGL re-layout + redraw at the new scroll offset
}

void RenderCore::gamepadButton(int pad, const std::string& name, bool press) {
    JSContext* ctx = engine_.getContext();
    if (!ctx) return;
    JSValue args[3] = { JS_NewInt32(ctx, pad),
                        JS_NewStringLen(ctx, name.data(), name.size()),
                        JS_NewBool(ctx, press) };
    engine_.emit("gamepad-button", 3, args);
    for (JSValue& v : args) JS_FreeValue(ctx, v);
    pump(2);  // let the React handler + any LVGL focus move settle
}

void RenderCore::gamepadAxis(int pad, const std::string& name, double value) {
    JSContext* ctx = engine_.getContext();
    if (!ctx) return;
    JSValue args[3] = { JS_NewInt32(ctx, pad),
                        JS_NewStringLen(ctx, name.data(), name.size()),
                        JS_NewFloat64(ctx, value) };
    engine_.emit("gamepad-axis", 3, args);
    for (JSValue& v : args) JS_FreeValue(ctx, v);
    pump(2);
}

void RenderCore::fileDropped(const std::string& paths, std::int32_t x, std::int32_t y) {
    JSContext* ctx = engine_.getContext();
    if (!ctx) return;
    JSValue args[3] = { JS_NewStringLen(ctx, paths.data(), paths.size()),
                        JS_NewInt32(ctx, x),
                        JS_NewInt32(ctx, y) };
    engine_.emit("file-drop", 3, args);
    for (JSValue& v : args) JS_FreeValue(ctx, v);
    pump(4);  // let the React handler + the store mutation (construct/replace over RPC) settle + re-render
}

} // namespace rpuigf
