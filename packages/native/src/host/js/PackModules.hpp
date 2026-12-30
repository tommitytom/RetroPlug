// A pack's TS parts in a txiki context: the module loader that serves them by
// name, the guard that holds a pack module to the context's contracts, and the two globals the TS loader
// (src/packs/packHost.ts) reads.
#pragma once

#include <chrono>
#include <cstddef>
#include <cstdint>
#include <string>

#include "dpfjs/host/TjsHostRuntime.hpp"
#include "quickjs.h"

#include "host/js/PackLoaderCore.hpp"
#include "host/js/rp_js_module.h"

namespace rp::host {

/** How long a host waits for its entry to signal ready (or finish) while a pack's part evaluates. The wait pumps with
 *  no sleep for its first pumps, so an empty pack list costs nothing; after that it sleeps ~1 ms a pump up to this
 *  deadline. It is a backstop: the TS loader gives the packs' parts one budget of 5 s overall (loadPacks.ts) and
 *  refuses what has not settled in it, so a stuck pack is named, and this deadline also covers the composition. */
inline constexpr std::chrono::seconds kHostReadyDeadline{10};

/** Install the pack loader on `ctx`'s runtime, after registerSharedModules registered `contracts` there:
 *  - a module named `pack:<id>/<part>` is the file `parts.<part>` of the pack `id` in `table`, compiled the first time
 *    something imports the name (the native, script and kinds parts are no modules, a protocol part is served wrapped
 *    as a module of its definitions (PackLoaderCore.cpp's protocolModule), and a part the pack does not name is not
 *    found);
 *  - a module whose own name starts with `pack:` may import only a name of `contracts` that does not start with `rp:`
 *    (a contract module, or a host module's facade); anything else, relative names included, is refused, naming the
 *    pack module and the specifier, before txiki's import map is consulted. Every other module's imports go to txiki's
 *    normalizer and loader as before;
 *  - `globalThis.__rp_packList()` returns, as JSON, every pack of `table` with a part other than the native one: its
 *    id, name, version, part kinds, provides and requires, in load order;
 *  - `globalThis.__rp_packRefused(id, reason, skipLater)` records "pack <id> is refused: <reason>" in `table`'s
 *    refusals; with `skipLater` true the process also leaves the pack out of every later `__rp_packList` (a pack that ran
 *    past the load budget: the one refusal that costs time to repeat).
 *  - `globalThis.__rp_packRefusals()` returns, as JSON, the table's refusals: each pack's id and reason, its folder's
 *    version when the folder is `<id>/<version>`, and `needsUpdate` for a refusal of the API level;
 *  - `globalThis.__rp_packLoadNow(dir)` loads the pack whose version folder is `dir` into `table` now and returns, as
 *    JSON, `{"loaded": id}` or `{"refused": reason}`; a folder already loaded answers its load again. Every Engine
 *    registers it at its next setGraph; a kinds part waits for the next launch;
 *  The table is the process's (processPacks) in every host, and must outlive the runtime. Calling it again on a
 *  context is harmless. The table is process-wide: a later call with another table points every context's loader at
 *  that table. */
void installPackLoader(JSContext* ctx, packs::PackTable& table, const rp_js_module* contracts, std::size_t count);

/** A host's modules in `ctx`: registerSharedModules, then installPackLoader over the same modules. "" or why they did
 *  not register, and then the loader is not installed. */
std::string installModules(JSContext* ctx, packs::PackTable& table, const rp_js_module* modules, std::size_t count);

/** Evaluate a control plane's `bundle` on `host` and pump until it sets __rp_ready, which covers module eval and the
 *  packs' app parts: no sleep for the first 1000 pumps, then 1 ms each up to kHostReadyDeadline. A failed eval (a throw
 *  while composing) will never become ready, so it is not waited for. Whether the flag is set. */
bool evalUntilReady(TjsHostRuntime& host, const std::uint8_t* bundle, std::uint32_t size);

/** Make `host`'s runtime safe to free while a pack's part is still pending (a top-level await parked on a timer):
 *  destroys the runtime's timers and collects, so the pending module's callbacks are freed before QuickJS frees the
 *  module structs they point at. Idempotent; ~PackHostRuntime calls it. */
void settleForFree(TjsHostRuntime& host);

/** The TjsHostRuntime every host that loads packs owns: its destructor settles the runtime before it is freed. */
class PackHostRuntime : public TjsHostRuntime {
public:
    PackHostRuntime() = default;
    ~PackHostRuntime() { settleForFree(*this); }
    PackHostRuntime(const PackHostRuntime&) = delete;
    PackHostRuntime& operator=(const PackHostRuntime&) = delete;
};

}  // namespace rp::host
