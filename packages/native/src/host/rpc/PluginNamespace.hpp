// The plugin namespace of a txiki host: realBackend.ts's `__rpcSend`, answered by a host's rpcpp server.
#pragma once

#include <utility>

#include "dpfjs/host/TjsHostRuntime.hpp"
#include "quickjs.h"

#include "host/QuickJsGlobals.hpp"

namespace rp::host {

/** A host with no namespace member of its own. */
struct NoNamespaceMembers {
    void operator()(JSValue) const {}
};

/** installPluginNamespace with __rpcSend answering through `server`, which must outlive the context's last call. The
 *  reply is materialized inside the call, and a notification (no reply) answers null. `extra(ns)` adds a host's own
 *  members. */
template <class Server, class Extra = NoNamespaceMembers>
void bindPluginNamespace(TjsHostRuntime& host, Server& server, Extra&& extra = {}) {
    installPluginNamespace(host.context(), [&](JSValue ns) {
        host.bindRpcSend(ns, [&server](JSContext* ctx, JSValueConst req) -> JSValue {
            auto out = server.processMessage(req);
            if (!out) return JS_NULL;
            return out->materialize(ctx);  // owned; handed back to JS
        });
        std::forward<Extra>(extra)(ns);
    });
}

}  // namespace rp::host
