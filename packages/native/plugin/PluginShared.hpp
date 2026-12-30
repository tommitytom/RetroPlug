#pragma once

// In-process handoff from the DSP plugin to its DPF editor.
//
// The plugin owns a plugin-lifetime TjsHostRuntime with __rpcSend already bound to the backend services
// (bootControlPlane). The editor reaches it via getPluginInstancePointer() → getSharedDSP(),
// then attaches its LVGL display layer to that host (LvglJsEngine::useExternalHost) so the React UI runs
// on the SAME context as the control plane: the backend is reachable through the existing
// Symbol.for("plugin").__rpcSend, no separate RPC bridge needed.
//
// The plugin ships no separate-binary UI format (clap/vst3/jack all link DSP+UI into one binary), so
// there is no LV2-style null fallback to handle. Include this AFTER DistrhoPlugin.hpp / DistrhoUI.hpp so
// START_NAMESPACE_DISTRHO is defined.

#include <atomic>
#include <cstddef>
#include <functional>

class TjsHostRuntime;

START_NAMESPACE_DISTRHO

struct SharedDSP {
    TjsHostRuntime* host = nullptr; // the plugin's control-plane host (useExternalHost target)
    // Re-read the per-ROM DAW parameter map and re-label the plugin's CC slots if it moved
    // (spec/12-dynamic-parameters.md). The editor drives this from uiIdle because a ROM loaded through
    // the UI changes what the parameters mean without ever passing through DPF's setState. Cheap when
    // nothing changed (one JS call + a string compare), and main-thread only, which uiIdle is.
    std::function<void()> pollParameterMap;
    // The editor's idle poll's latency re-read (updateLatency): a pack loaded live from the editor can change the sync
    // latency without a load or an activation, which are the other places it is read. Main thread only.
    std::function<void()> pollLatency;
    // Free the plans the audio thread has handed back (HostServices::reclaimOnIdle), on the main thread, which is
    // the control thread setGraph runs on. The editor calls it every idle: the plugin has no idle of its own, and
    // without it a plan an edit replaced while the DAW plays waits for the next graph publish or deactivate, the nodes
    // it alone held (a cart node and the notes it still holds on the cart, a core, the resources they pin) with it.
    // Cheap when nothing came back: no allocation, and no lock the audio thread takes. Returns how many plans it freed.
    std::function<std::size_t()> reclaimReleased;
    // The editor is closing and has made its last reclaimReleased call: an engine its ticks suspended goes where the
    // host's next activate can resume it with no tick to come (LifecycleHandoff::editorClosed). Main thread only.
    std::function<void()> editorClosed;
    // One pass over the process's pack followers (host/packs/PackFollowers): every plugin instance whose control plane
    // has not caught up with a live load another instance made loads the new pack's parts, its context pumped here
    // until the catch-up settles, then re-reads its parameter map and latency. Every editor calls it every idle, the
    // one that loaded included, so an instance whose editor is closed follows within a few frames. Main thread only.
    std::function<void()> followLiveLoads;
    // Whether this instance's editor is open (PluginUI sets it while it lives): another editor's pass then leaves this
    // instance's context to this editor, which owns its LVGL instance and pumps it (PackFollower::editorOpen).
    std::atomic<bool> editorOpen{false};
};

// Defined in PluginDSP.cpp; returns the plugin instance's shared struct.
SharedDSP* getSharedDSP(void* pluginPtr);

END_NAMESPACE_DISTRHO
