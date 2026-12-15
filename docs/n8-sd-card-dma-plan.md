# The N8's SD card and DMA on the pack tree, and Files. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** [The design](n8-sd-card-dma-design.md), built: Mesen's emulated N8 backs `CMD_F_FRD_MEM` into PRG and models
the cartridge bus held during a transfer, counted through a new generic `getCoreCounters(id)`; a fourth capability,
`rp.system.storage/1`, presented by Mesen's NES (its emulated SD card, a host folder) and by the n8 pack's `rp.n8.nes`
(the physical card, at its menu); a third view placement, `side`; and the shell's Files side view, which browses and
manages any storage a system's nodes present, on a builder it shares with the in-app file picker. `RP_API_LEVEL` goes
from 5 to 6, Mesen 0.3.0 is released at it, and smsggdj and risa are re-released at it.

**Architecture:**
- **One API level bump carries three contract changes**, all in `SystemBase` and the capability table: a counters sink
  (`coreCountersInto`), the emulated storage's folder (`storageRootInto`, `storageLabel`), and the storage capability
  id. The engine answers an emulated system's storage jobs itself, at once on the control thread, through one shared
  host-folder implementation (`HostFolderStorage`); a device's node answers them through the existing device-job path,
  as `rom.upload` is. Paths are card-relative and checked once, by one C helper in `rp_jobs.h` both sides call.
- **Mesen changes land in its submodule first**, on a branch `api-6` of RetroPlug-mesen, and RetroPlug commits the
  `packages/mesen` pointer in the change that needs it (packages/mesen/AGENTS.md).
- **The UI is shell work over the views contract**: `SideView` (`placement: "side"`, `openFor` per system), grid cells
  that count side panels as the layout's places, `buildBrowseTree` split out of the file picker, and Files: a `Menu`
  in a side cell that takes input only while that cell holds focus.

**Tech Stack:** C++20 (Catch2, reflect-cpp RPC), TypeScript (the shell, the `@retroplug/testing` runner, the UI
harness, the CLI SDK's test runner), CMake/Ninja, the vendored Mesen core. No Python anywhere.

---

## Where this sits

The design is `docs/n8-sd-card-dma-design.md` at `3c3e2afb5` (sections 2 to 7), which records the plan review's
decisions (`.superpowers/n8sd/plan-review.md`). It is milestone A of three; B and C are nesvj's own (its private repo)
and are not in this plan. Every RetroPlug file:line here was read at `6fa8dd920` on 2026-12-15 (the commits since are
docs only); `packages/mesen` was at `52c52ae` ("Mesen 0.2.0", branch `api-5`, equal to its `origin/main`).

**Reference commits** (on `feature/nesvj-2`, not in this branch's history; read them with `git show <sha>`):
`5d1aeb683` (PRG backing), `01af81f96` (the bus model), `31ba64825` (the SD picker), `667c0e978` (side views and the
old SD file list). Their code is quoted in the tasks where it is reused; nothing is cherry-picked.

## Not in this plan

- nesvj's own work (merging its soundtrack, its pack): its repo, after this lands.
- Streamed copies past 256 MB, renaming and moving files, a storage beyond the two N8 cards.
- The rest of the capability split (spec/07, P7).
- `feature/nesvj-2` stays as it is.

## Global rules

Every implementer reads `.superpowers/n8sd/implementer-rules.md` first (Task 0 writes it). Each task is one commit,
made by the implementer, staging files by name, with the message the task gives and no attribution of any kind, in
the repo the task names. Comments and docs wrap at 120 columns, use no em dash, and never say "step N" or "Task N". No
Python. Never `rm -rf build`, never reset, stash or commit `deps/sameboy`, never a bare `git stash`. Every edit to a
tracked file is made with the Edit or Write tool (the recorded menu matrix is rewritten by its own update command).
**Models:** every implementation task is Sonnet's; the plan review, each task's review and the final review are
Opus's, each by a reviewer who did not implement what it reads.

**The two working trees:**
- **RetroPlug:** `R=/workspaces/cuttlefish`, branch `feature/modularize`.
- **Mesen:** `M=/workspaces/cuttlefish/packages/mesen`, the submodule, on branch `api-6` (made from `52c52ae` while
  planning). A Mesen task commits there; RetroPlug's pointer moves only in the tasks that say so.

**The commands** (from `$R` unless a task says otherwise):

```bash
# native: the engine's capability cases, the pack boundary, the n8 pack, Mesen's own native tests
node scripts/cmake-build.js retroplug-engine-graph-test && build/bin/retroplug-engine-graph-test "[capability]"
node scripts/cmake-build.js retroplug-packs-test && build/bin/retroplug-packs-test "[packs-boundary]"
pnpm test:n8
node scripts/cmake-build.js retroplug-mesen-test && build/bin/retroplug-mesen-test "[fifo]"
# TS: mock unit tests by slug, the native host's TS tests, the UI harness, the CLI tier (holds the SDK's surface)
pnpm test <slug>
pnpm test:native <slug>
pnpm test:ui <slug>
pnpm test:cli-ts
# Mesen's CLI tests, from its folder, on this tree's CLI and pack (packages/mesen/README.md, "The CLI tests")
cmake --build build --target retroplug-cli retroplug-mesen-pack -j"$(nproc)"
mesen_cli() { (cd packages/mesen && ../../build/bin/retroplug-cli \
	--pack "../../build/packs/mesen/$(node -p 'require("./packages/mesen/pack.json").version')" \
	test test/cli "$@" --fail-on-skip \
	--allow-skip app-cores=1 --allow-skip mesen-state-ceiling=1 --allow-skip risa-m0-spike=1); }
# the kit and render goldens, counted only with the fixtures present and no skip allowed (AGENTS.md); the runner
# takes one prefix filter, so two runs
RP_FAIL_ON_SKIP=1 pnpm test:native kit
RP_FAIL_ON_SKIP=1 pnpm test:native render
# the no-heap-across-the-boundary rule's runtime guard
node scripts/cmake-build.js retroplug-packs-heap-test && build/bin/retroplug-packs-heap-test
```

`mesen_cli` is a shell function: define it in the same shell call that uses it (each tool call is a fresh shell), and
pass a file's slug (`mesen_cli nes-core-bytes`) to run one file. The allowed skips are `packages/mesen/tools/ci.sh`'s.
A "tests pass" claim needs the command's exit 0 (AGENTS.md); a task's report quotes each command's last lines.

## Decisions this plan makes

- **`getCoreCounters` is a list on the wire, a record in TS.** The RPC returns `{ name, value }[]` (as
  `getCpuRegisters` returns its list; no RPC answers a string-keyed map today) and `realBackend` folds it into
  `Record<string, number>`.
- **The path rule is one C function** (`rp_storage_path_ok` in `rp_jobs.h`): `""` is the root; otherwise
  `/`-separated segments, none empty, none `.` or `..`, no leading or trailing `/`, no `\`, at most 1024 bytes. The
  engine checks it for every storage job before either path, and the n8 pack checks it again (its tests submit
  directly).
- **`RP_STORAGE_MAX_FILE` is 256 MiB**, refused by the engine on a write and by each storage on a read.
- **The emulated card's file work is the engine's**, in `HostFolderStorage`, given the root a core reports: `list`
  of a root that does not exist yet answers `[]`, `write` makes the parent folders, and every resolved path must stay
  under the root after `weakly_canonical` (a symlink out is refused).
- **`storage.info` answers `{ label, free, hostPath }`**: the emulated card's `free` is `std::filesystem::space`'s
  `available`, the real card's is `null` (it would need a USB transfer to know).
- **`systems.storages(systemId)`** asks `storage.info` of the system's own node (`sys-<id>`) and, when the system is
  the driven cart's, of the cart node (`drivenCart().nodeId`), and keeps what answers (design section 4.2). The real
  card's `info` refuses `not connected` while no cart is linked, so it is listed only with a cart there.
- **The Files view is the shell's own `SideView`**, appended to the package side views (`viewContributions.ts`), so
  it renders through the same cell code. Its row is a shell action, `Files...`, in the System submenu, shown for a
  system whose storages are known non-empty: the System submenu's `onOpen` asks `storages()` into a per-system cache
  (`filesState.ts`), and the menu rebuilds when the cache changes. The mock's systems present no storage unless a test
  gives one, so the recorded menu matrix does not move for Files.
- **Input focus**: a module signal `filesFocus` (`ui/views/files/filesState.ts`) holds the system id whose Files cell
  has the keyboard. `App` counts it as held only while it names a live system whose cell is open (`filesHeld`), and
  an effect clears a stale one (a project dropped, a system gone); while held, `App` keeps game input off, passes no
  key or pad press to its own actions and does not hand the keyboard group back to the tiles; the cell's `Menu` takes
  input (`inputActive`, its focus group claimed when it gains it), and its Esc (the menu's `onClose`) clears the
  focus.
- **A folder is deleted from inside it** (`Delete This Folder`), and a file's row is a submenu (`Copy to Computer...`,
  `Delete File`), as the design's section 4.4 says.
- **The UI test boots BlipToaster on Mesen** (`resources/roms/bliptoaster.nes`) and sets the card through Mesen's SD
  picker with the file dialog stubbed, as the old branch's test did; the engine's own storage cases use the fixture
  console, which gains a native `sdRoot` setting.
- **Public steps wait for the user's go** (Task 15): pushing `api-6` and `feature/modularize`, Mesen's release and
  index PR, smsggdj's and risa's releases, index PRs and downstream pins.

## File map

**RetroPlug (`$R`):**
- Task 1 (counters, the level): `packages/node-sdk/native/src/graph/rp_pack.h`,
  `packages/system/native/src/system/SystemBase.hpp`, `packages/native/src/host/rpc/DebugRpcService.{hpp,cpp}`,
  `packages/native/src/host/rpc/BackendRpcRegistration.hpp`, `packages/native/src/host/rpc/BackendTypes.hpp`,
  `packages/native/test/packs/BoundaryRules.test.cpp`,
  `packages/native/test/packs/console-fixture/ConsoleFixture.{hpp,cpp}`,
  `packages/retroplug/src/{backend.ts,realBackend.ts}`, `packages/retroplug/testing/mockBackend.ts`,
  `packages/retroplug/cli/{sdk-types.d.ts,sdkSurfaceCheck.ts}`, new
  `packages/retroplug/test-native/core-counters.test.ts`.
- Task 2 (storage, native): `packages/node-sdk/native/src/graph/rp_jobs.h`, `SystemBase.hpp`, new
  `packages/native/src/host/engine/HostFolderStorage.{hpp,cpp}`, `packages/native/src/host/engine/Engine.cpp`, the
  engine's source list (`packages/native/cmake/*.cmake`, wherever `Engine.cpp` is listed), the fixture console,
  `BoundaryRules.test.cpp`, new `packages/native/test/engine-graph/HostFolderStorage.test.cpp`,
  `packages/native/test/engine-graph/Capabilities.test.cpp`, `packages/native/cmake/tests.cmake`.
- Task 3 (storage, TS): `packages/core/ts/{capability.ts,host.ts}`, `packages/retroplug/src/capability.ts`, new
  `packages/retroplug/src/storages.ts`, `packages/retroplug/ui/host/uiHost.ts`, `mockBackend.ts`,
  `packages/lsdj/ts/test/{ui-views.test.ts,songImport.test.ts}`, new
  `packages/retroplug/test/capability/storage.test.ts`.
- Task 4 (the real card): `packages/n8/native/src/n8/N8Node.cpp`, `packages/n8/native/src/n8/desktop/N8Host.{hpp,cpp}`,
  `packages/n8/native/test/N8CartJobs.test.cpp`.
- Task 8b (the settings placement): `packages/retroplug/ui/screens/menu/menuDefs.ts`,
  `packages/retroplug/test/menu/leaves.test.ts`, `packages/retroplug/test/menu/recorded-matrix.json` (its update
  command), `packages/mesen` (the pointer).
- Task 9 (side views): `packages/ui/ts/contribution.ts`, `packages/retroplug/ui/contributions/uiRegistries.ts`,
  `packages/retroplug/ui/host/viewContributions.ts`, `packages/retroplug/ui/views/{viewSession.ts,PixelView.tsx}`,
  new `packages/retroplug/ui/views/SideViews.tsx`, `packages/retroplug/ui/screens/grid/{layout.ts,SystemGrid.tsx}`,
  `packages/retroplug/ui/App.tsx`,
  `packages/retroplug/test/packages/{packages-generator.test.ts,run-generator.mjs}`, new
  `packages/retroplug/test/ui/grid-cells.test.ts`.
- Task 10 (the shared builder): new `packages/retroplug/ui/screens/menu/browseTree.ts`,
  `packages/retroplug/ui/screens/menu/fileBrowserMenu.ts`, new `packages/retroplug/test/ui/browse-tree.test.ts`.
- Task 11 (Files): `packages/retroplug/ui/screens/menu/Menu.tsx`, new
  `packages/retroplug/ui/views/files/{filesState.ts,filesTree.ts,FilesView.tsx,filesView.ts}`, `viewContributions.ts`,
  `menuDefs.ts`, `App.tsx`, new `packages/retroplug/test/ui/files-tree.test.ts`, `recorded-matrix.json`.
- Task 12 (the UI test): new `packages/retroplug/test-ui/files.test.ts`.
- Task 13 (docs): `spec/02-native-host.md`, `spec/03-ts-layer.md`, `spec/04-roles-protocol-nodes.md`,
  `spec/06-build-test.md`, `spec/09-cli-debugging.md`, `.github/workflows/pack-index-live.yml` (its comment only).

**Mesen (`$M`, branch `api-6`):**
- Task 5 (PRG): `native/src/system/mesen/MesenNesSystem.cpp`, `native/src/system/mesen/NesEverdriveFifo.hpp`,
  `test/cli/nes-core-bytes.test.ts`.
- Task 6 (the bus): `deps/mesen/Core/NES/NesMemoryManager.{h,cpp}`, `NesEverdriveFifo.hpp`,
  `native/src/system/mesen/roles/NesN8FifoRole.{hpp,cpp}`, `MesenNesSystem.{hpp,cpp}`,
  `native/test/NesEverdriveFifo.test.cpp`, `test/cli/nes-core-bytes.test.ts`.
- Task 7 (the card's folder): `NesN8FifoRole.hpp`, `MesenNesSystem.{hpp,cpp}`, a native test file the task names.
- Task 8a (the picker): `ts/ui/index.ts`, `test/cli/ui.test.ts`.

**Local only (`.superpowers/n8sd/`, never tracked):** `implementer-rules.md`, `controller-notes.md`, the baseline and
gate logs, `msg.txt` (each commit message), the reviews.

---
### Task 0: the plan, the rules, the branch and the baseline (controller)

- [ ] **The plan review** (Opus, independent): this plan against the design, the tree and the four reference commits;
  its findings applied before the plan commit (`.superpowers/n8sd/plan-review.md`).
- [ ] **Commit the plan**: `docs: the plan for the N8's SD card and DMA on the pack tree, and Files`. Its commit is
  `<P>` below.
- [ ] **The rules**: `.superpowers/n8sd/implementer-rules.md`, written fresh for this plan (part 6's were
  risa-specific): its two working trees and the Global rules.
- [ ] **Mesen's branch**: `git -C packages/mesen status --short` is empty, its HEAD is `52c52ae...`, and `api-6` is
  checked out (made while planning; if it is absent, `git -C packages/mesen switch -c api-6`).
- [ ] **The baseline**, every suite this plan touches, at `<P>`, each to `.superpowers/n8sd/base-<name>.log`, each
  exit 0 (a failure here is recorded and raised with the user before Task 1, not fixed by this plan). The script is
  `.superpowers/n8sd/baseline.sh <prefix>` (the build, `pnpm test`, `test:native`, `test:ui`, `test:plugin`,
  `test:n8`, `test:cli-ts`, `retroplug-mesen-test`, Mesen's CLI tests with their allowed skips, Mesen's parity), then
  the Global rules' goldens (`kit` and `render` under `RP_FAIL_ON_SKIP=1`) and `retroplug-packs-heap-test`. Run
  while planning at `9a86d4522` (docs-only since): every suite exit 0; the counts are in `controller-notes.md`.
- [ ] **Record** in `.superpowers/n8sd/controller-notes.md`: `<P>`, each log's summary line.

### Task 1: the API level, and a core's counters (RetroPlug, Sonnet)

**Files:**
- Modify: `packages/node-sdk/native/src/graph/rp_pack.h:31-35`
- Modify: `packages/system/native/src/system/SystemBase.hpp` (beside `CoreTransportStats`, :28-38, and its virtual,
  :167)
- Modify: `packages/native/src/host/rpc/BackendTypes.hpp`, `DebugRpcService.hpp:50`, `DebugRpcService.cpp:94-98`,
  `BackendRpcRegistration.hpp:106`
- Modify: `packages/native/test/packs/BoundaryRules.test.cpp:314`
- Modify: `packages/native/test/packs/console-fixture/ConsoleFixture.hpp` (class `ToneSystem`, :139-210) and
  `ConsoleFixture.cpp`
- Modify: `packages/retroplug/src/backend.ts:375,500`, `packages/retroplug/src/realBackend.ts:211-213`,
  `packages/retroplug/testing/mockBackend.ts:966-970`, `packages/retroplug/cli/sdk-types.d.ts:374`,
  `packages/retroplug/cli/sdkSurfaceCheck.ts:326-328`
- Create: `packages/retroplug/test-native/core-counters.test.ts`

- [ ] **Write the failing test** `packages/retroplug/test-native/core-counters.test.ts`:

```ts
// getCoreCounters: the numbers a core keeps of itself under its own dotted names (SystemBase::coreCountersInto),
// which a pack's core reports without a contract change per number. The fixture console counts the blocks it renders;
// a core that counts nothing (mGB) answers an empty record, and a dead id the same, so a polling caller never guards.
// Mesen's NES counters (n8.dmcFetchesDuringDma, n8.cartReadsDuringDma) are held in the Mesen repo
// (test/cli/nes-core-bytes).
import { test, expect } from "@retroplug/testing";
import { bootSession } from "../cli/session";

declare const __CONSOLEFIX_ROMS__: string;

test("a core's counters come back by name, and grow as it runs", () => {
  const s = bootSession();
  const id = s.project.systems.addSystem(__CONSOLEFIX_ROMS__ + "/tone.rpfix");
  if (id == null) throw new Error("the fixture console did not boot");
  s.audio.renderAudio(20);
  const first = s.backend.getCoreCounters(id)["consolefix.blocks"];
  expect(first > 0).toBeTruthy();
  s.audio.renderAudio(20);
  expect(s.backend.getCoreCounters(id)["consolefix.blocks"] > first).toBeTruthy();
  s.project.systems.removeSystem(id);
});

test("a core that counts nothing, and a dead id, answer an empty record", () => {
  const s = bootSession();
  const id = s.project.systems.loadEmbedded("mgb");
  if (id == null) throw new Error("loadEmbedded failed");
  s.audio.renderAudio(20);
  expect(s.backend.getCoreCounters(id)).toEqual({});
  expect(s.backend.getCoreCounters(9999)).toEqual({});
  s.project.systems.removeSystem(id);
});
```

  If `bootSession()` carries no fixture pack in this runner, copy how `test-native/app-construct-edit.test.ts:60-75`
  builds its store over `createRealBackend()` instead, and say so in the report.
- [ ] **Run it, see it fail**: `pnpm test:native core-counters`. Expected: FAIL, `getCoreCounters is not a function`
  (or a typecheck error naming it).
- [ ] **The level** (`rp_pack.h`): `#define RP_API_LEVEL 6u`, and the History comment gains, after the level-5
  sentence: ` 6: SystemBase gained coreCountersInto, storageRootInto and storageLabel, and the capability jobs gained
  rp.system.storage/1, so a level-5 pack's core and a level-6 host disagree about SystemBase's vtable.` (wrapped at
  120 columns inside the comment).
- [ ] **The contract** (`SystemBase.hpp`), right after `struct CoreTransportStats { ... };`:

```cpp
// One number a core keeps of itself, under a dotted name of its own ("n8.dmcFetchesDuringDma"): what a test or a tool
// reads of a pack's core without a contract change per number (coreCountersInto). `name` has static storage (a
// literal), so the item crosses the pack boundary as two plain values.
struct CoreCounter {
    const char*   name  = "";
    std::uint64_t value = 0;
};
```

  and, right after `virtual CoreTransportStats coreTransportStats() { return {}; }`:

```cpp
    // [control] The core's own counters, each once, into `out`; nothing for a core that keeps none. Cumulative for the
    // core's life unless a counter's own doc says otherwise.
    virtual void coreCountersInto(rp::Sink<CoreCounter> /*out*/) const {}
    // coreCountersInto's items, in a vector of the caller's. Inline and not virtual, so the vector is the calling
    // module's.
    std::vector<CoreCounter> coreCounters() const {
        std::vector<CoreCounter> counters;
        coreCountersInto(rp::appendTo(counters));
        return counters;
    }
```

- [ ] **The boundary test** (`BoundaryRules.test.cpp:314`): `CHECK(publicVirtuals == 62);` (61 plus
  `coreCountersInto`); add `static_assert(std::is_trivially_copyable_v<CoreCounter>);` beside the
  `CoreTransportStats` one (:109).
- [ ] **The heap test** (`packages/native/test/packs/heap/PackHeap.test.cpp`, beside `getCpuRegisters` at :201-216):
  the fixture pack with a heap of its own answers its counters through the debug service, so the name its literal
  holds is read across the boundary into the host's copy:

```cpp
    const auto counters = debug.getCoreCounters(1);
    REQUIRE_FALSE(counters.empty());
    CHECK(counters[0].name == "consolefix.blocks");
```

  (Use the case's own service and system id names; read the case first.)
- [ ] **The RPC**: in `BackendTypes.hpp`, beside the other `Rpc*` structs:

```cpp
// One of a core's counters (SystemBase::coreCountersInto), by name; getCoreCounters answers a list of them, which the
// TS backend folds into a record.
struct RpcCoreCounter { std::string name; std::uint64_t value; };
```

  `DebugRpcService.hpp`, after `getCoreTransportStats`:

```cpp
    // A core's own counters by name (SystemBase::coreCountersInto): empty for a core that keeps none, or a gone id.
    std::vector<RpcCoreCounter>  getCoreCounters(std::uint32_t id);
```

  `DebugRpcService.cpp`, after `getCoreTransportStats`:

```cpp
std::vector<RpcCoreCounter> DebugRpcService::getCoreCounters(std::uint32_t id) {
    std::vector<RpcCoreCounter> out;
    SystemBase* sys = engine_.findSystem(id);
    if (!sys) return out;
    for (const CoreCounter& c : sys->coreCounters()) out.push_back({c.name ? c.name : "", c.value});
    return out;
}
```

  `BackendRpcRegistration.hpp`, after `getCoreTransportStats`'s line:
  `s.template addMethod<&DebugRpcService::getCoreCounters>(d);` (include `BackendTypes.hpp` in `DebugRpcService.hpp`
  if it does not already).
- [ ] **The fixture counts its blocks** (`ConsoleFixture.hpp`, class `ToneSystem`): a member
  `std::atomic<std::uint64_t> blocks_{0};` (`<atomic>` joins the header's includes, :9-19), incremented once in the
  method that renders a block (`onProcess` or `finishBlock`, whichever the class overrides; read it), and

```cpp
    void coreCountersInto(rp::Sink<CoreCounter> out) const override {
        out(CoreCounter{"consolefix.blocks", blocks_.load(std::memory_order_relaxed)});
    }
```

- [ ] **TS** (`backend.ts`): after `getCoreTransportStats` (:375), with a doc comment in its style:

```ts
  /** A core's own counters by name (SystemBase::coreCountersInto): `{}` for a core that keeps none, or a gone id.
   *  Cumulative, so sample and subtract. Mesen's NES: `n8.dmcFetchesDuringDma`, `n8.cartReadsDuringDma` (spec/09). */
  getCoreCounters(id: number): Record<string, number>;
```

  and `| "getCoreCounters"` in the `DebugBackend` pick list (:500). `realBackend.ts`, after `getCoreTransportStats`:

```ts
    getCoreCounters: (id) => {
      const list = call("getCoreCounters", id) as { name: string; value: number }[] | null | undefined;
      const out: Record<string, number> = {};
      for (const c of list ?? []) out[c.name] = c.value;
      return out;
    },
```

  `mockBackend.ts`, after `getCoreTransportStats`:

```ts
  getCoreCounters(_id: number): Record<string, number> {
    this.log.push("getCoreCounters");
    return {}; // no real core, so nothing counted
  }
```

  `sdk-types.d.ts`, after `getCoreTransportStats(id: number): CoreTransportStats;` (:374), the same declaration and
  doc as `backend.ts`. `sdkSurfaceCheck.ts`, after the transport readout (:328):

```ts
  const counters: Record<string, number> = s.backend.getCoreCounters(id);
  void counters;
```

- [ ] **Run the tests**: `pnpm test:native core-counters` PASS (2 cases);
  `node scripts/cmake-build.js retroplug-packs-test && build/bin/retroplug-packs-test "[packs-boundary]"` PASS;
  `node scripts/cmake-build.js retroplug-packs-heap-test && build/bin/retroplug-packs-heap-test` PASS;
  `pnpm test:cli-ts` PASS (the surface check); `pnpm test` PASS (the mock).
- [ ] **Commit**: `packs: API level 6, and a core's own counters by name (getCoreCounters)`.

### Task 2: the storage capability, native (RetroPlug, Sonnet)

**Files:**
- Modify: `packages/node-sdk/native/src/graph/rp_jobs.h` (ids :30-32, the op comment :46)
- Modify: `packages/system/native/src/system/SystemBase.hpp` (after `rom()`, :302-311)
- Create: `packages/native/src/host/engine/HostFolderStorage.hpp`, `HostFolderStorage.cpp`
- Modify: `packages/native/src/host/engine/Engine.cpp:1129-1260` (and its includes), and
  `packages/native/CMakeLists.txt:139` (the `retroplug-backend` source list `Engine.cpp` is in)
- Modify: the docs that still say three capabilities: `rp_jobs.h:28-29` and its `op`/`name` field comments (:45-48)
  and Versioning paragraph (:39-41), `packages/native/src/host/rpc/BackendTypes.hpp:115-120` (`RpcJobRequest`),
  `packages/native/src/host/engine/CapabilityJobs.hpp:51-62` (`JobRequest`): each names the storage ops and their
  `name`/`bytes` use
- Modify: `packages/native/test/packs/heap/PackHeap.test.cpp`
- Modify: the fixture console (`ConsoleFixture.hpp`/`.cpp`: settings, config, `ToneSystem`)
- Modify: `packages/native/test/packs/BoundaryRules.test.cpp:314`
- Create: `packages/native/test/engine-graph/HostFolderStorage.test.cpp`; modify `packages/native/cmake/tests.cmake`
  (the engine-graph test's sources, beside `Capabilities.test.cpp`)
- Modify: `packages/native/test/engine-graph/Capabilities.test.cpp`

- [ ] **The id, the rule and the bound** (`rp_jobs.h`), after `RP_SYSTEM_ROM_INTERFACE`:

```c
#define RP_SYSTEM_STORAGE_INTERFACE "rp.system.storage/1"

/* rp.system.storage/1: a file system a node reaches (an emulated cart's card, a real cart's). Ops: info (answers
 * {"label","free","hostPath"} as JSON; free and hostPath may be null), list (`name` a folder: a JSON array of
 * {"name","size","isDir"}), read (`name` a file: its bytes), write (`name`, `bytes`: the file written whole, its parent
 * folders made), mkdir (`name`; one that exists is done), delete (`name`: a file or an empty folder). A path is
 * relative to the storage's root (rp_storage_path_ok); a file past RP_STORAGE_MAX_FILE is refused either way. */
#define RP_STORAGE_MAX_FILE (256u * 1024u * 1024u)

/* Whether `p` is a storage path: "" (the root), or segments joined by '/', none empty, "." or "..", with no '\', no
 * leading or trailing '/', and at most 1024 bytes. Both sides check it: the host before a job reaches a node, and a
 * node before it touches a file. */
static inline bool rp_storage_path_ok(const char* p) {
    if (!p) return false;
    size_t n = 0;
    size_t seg = 0;   /* the current segment's length */
    int    dots = 0;  /* the current segment's leading dots, while it is all dots */
    for (; p[n] != '\0'; ++n) {
        if (n >= 1024) return false;
        const char c = p[n];
        if (c == '\\') return false;
        if (c == '/') {
            if (seg == 0 || (seg == (size_t)dots && dots <= 2)) return false;
            seg = 0;
            dots = 0;
            continue;
        }
        if (c == '.' && seg == (size_t)dots) ++dots;
        ++seg;
    }
    if (n == 0) return true;
    return seg != 0 && !(seg == (size_t)dots && dots <= 2);
}
```

  The op comment at :46 gains `; storage: info, list, read, write, mkdir, delete`.
- [ ] **The core's side** (`SystemBase.hpp`), after `rom()`:

```cpp
    // [control] The host folder an emulated storage maps to (an NES's emulated SD card), written whole into `out`;
    // nothing for a core with none. The engine serves rp.system.storage/1 over it (HostFolderStorage), so a core
    // reports a folder and no file work. The non-virtual storageRoot() gives the caller a string of its own.
    virtual void storageRootInto(rp::ByteSink /*out*/) const {}
    std::string storageRoot() const {
        std::vector<std::uint8_t> bytes;
        storageRootInto(rp::appendBytesTo(bytes));
        return std::string(bytes.begin(), bytes.end());
    }
    // [any] What the Files view titles that storage ("SD Card"): a string with static storage.
    virtual const char* storageLabel() const { return "Storage"; }
```

  (`<string>` joins `SystemBase.hpp`'s includes, :3-10.) `BoundaryRules.test.cpp:314`:
  `CHECK(publicVirtuals == 64);`. The heap test (`PackHeap.test.cpp`) gains a fixture built with an `sdRoot` (the
  fixture's settings member, below) whose `core->storageRoot()` is read across the boundary and equals it.
- [ ] **Write the failing tests**, `packages/native/test/engine-graph/HostFolderStorage.test.cpp` (add it to the
  engine-graph test's sources in `tests.cmake`):

```cpp
// HostFolderStorage: rp.system.storage/1 over a host folder, what the engine answers for an emulated card
// (docs/n8-sd-card-dma-design.md section 4.2). Each case works in a scratch folder of its own under the system's temp
// directory, removed after.
//
// Run via `pnpm test:plugin engine-graph`, or `build/bin/retroplug-engine-graph-test "[storage]"`.
#include <filesystem>
#include <fstream>
#include <string>
#include <vector>
#include <catch2/catch_test_macros.hpp>
#include "graph/rp_jobs.h"
#include "host/engine/HostFolderStorage.hpp"

namespace fs = std::filesystem;
using rp::host::hostFolderStorage;
using rp::host::StorageAnswer;

namespace {
struct Scratch {
    fs::path root;
    explicit Scratch(const char* tag) : root(fs::temp_directory_path() / (std::string("rp-hfs-") + tag)) {
        fs::remove_all(root);
        fs::create_directories(root);
    }
    ~Scratch() { std::error_code ec; fs::remove_all(root, ec); }
    void put(const std::string& rel, const std::string& text) const {
        fs::create_directories((root / rel).parent_path());
        std::ofstream(root / rel, std::ios::binary) << text;
    }
};
std::string text(const StorageAnswer& a) { return std::string(a.bytes.begin(), a.bytes.end()); }
std::vector<std::uint8_t> bytes(const std::string& s) { return {s.begin(), s.end()}; }
StorageAnswer run(const Scratch& s, const char* op, const std::string& name, const std::string& data = "") {
    const auto b = bytes(data);
    return hostFolderStorage(s.root.string(), "SD Card", op, name, b);
}
}  // namespace

TEST_CASE("the path rule takes the root and plain relative paths, and nothing else", "[engine-graph][storage]") {
    for (const char* ok : {"", "a", "a/b.raw", "nesvj/clip.raw", "...", "a..b", ".hidden"}) {
        INFO(ok);
        CHECK(rp_storage_path_ok(ok));
    }
    for (const char* bad : {"/", "/a", "a/", "a//b", ".", "..", "a/../b", "a/./b", "../a", "a\\b"}) {
        INFO(bad);
        CHECK_FALSE(rp_storage_path_ok(bad));
    }
    CHECK_FALSE(rp_storage_path_ok(std::string(1025, 'a').c_str()));
}

TEST_CASE("info names the storage, its folder and its free space", "[engine-graph][storage]") {
    Scratch s("info");
    const auto a = run(s, "info", "");
    REQUIRE(a.ok);
    const std::string json = text(a);
    CHECK(json.find("\"label\":\"SD Card\"") != std::string::npos);
    CHECK(json.find("\"hostPath\":\"") != std::string::npos);
    CHECK(json.find("\"free\":") != std::string::npos);
    CHECK(json.find("\"free\":null") == std::string::npos);
}

TEST_CASE("list answers the folder's entries, and an absent root lists empty", "[engine-graph][storage]") {
    Scratch s("list");
    s.put("nesvj/clip.raw", "12345");
    s.put("top.txt", "ab");
    const auto root = run(s, "list", "");
    REQUIRE(root.ok);
    const std::string json = text(root);
    CHECK(json.find(R"({"name":"nesvj","size":0,"isDir":true})") != std::string::npos);
    CHECK(json.find(R"({"name":"top.txt","size":2,"isDir":false})") != std::string::npos);
    const auto sub = run(s, "list", "nesvj");
    REQUIRE(sub.ok);
    CHECK(text(sub) == R"([{"name":"clip.raw","size":5,"isDir":false}])");
    fs::remove_all(s.root);
    const auto gone = run(s, "list", "");
    REQUIRE(gone.ok);
    CHECK(text(gone) == "[]");
}

TEST_CASE("write makes the parent folders, read answers the bytes, delete removes them", "[engine-graph][storage]") {
    Scratch s("rw");
    REQUIRE(run(s, "write", "nesvj/new.raw", "payload").ok);
    const auto back = run(s, "read", "nesvj/new.raw");
    REQUIRE(back.ok);
    CHECK(text(back) == "payload");
    REQUIRE(run(s, "delete", "nesvj/new.raw").ok);
    CHECK_FALSE(fs::exists(s.root / "nesvj/new.raw"));
    REQUIRE(run(s, "delete", "nesvj").ok);  // now empty
    CHECK_FALSE(fs::exists(s.root / "nesvj"));
}

TEST_CASE("mkdir makes a folder, and one that exists is done", "[engine-graph][storage]") {
    Scratch s("mkdir");
    REQUIRE(run(s, "mkdir", "a/b").ok);
    CHECK(fs::is_directory(s.root / "a/b"));
    REQUIRE(run(s, "mkdir", "a/b").ok);
}

TEST_CASE("what a storage refuses, with its reason", "[engine-graph][storage]") {
    Scratch s("refuse");
    s.put("full/x", "x");
    const auto notEmpty = run(s, "delete", "full");
    CHECK_FALSE(notEmpty.ok);
    CHECK(notEmpty.error == "the folder full is not empty");
    const auto missing = run(s, "read", "nope.raw");
    CHECK_FALSE(missing.ok);
    CHECK(missing.error == "no file nope.raw");
    const auto badPath = run(s, "read", "../x");
    CHECK_FALSE(badPath.ok);
    CHECK(badPath.error == "a storage path is relative to its root, with no '.' or '..' part: ../x");
    const auto noOp = run(s, "erase", "x");
    CHECK_FALSE(noOp.ok);
    CHECK(noOp.error == "rp.system.storage/1 has no operation 'erase'");
#ifndef _WIN32
    fs::create_directories(s.root.parent_path() / "rp-hfs-outside");
    fs::create_directory_symlink(s.root.parent_path() / "rp-hfs-outside", s.root / "link");
    const auto escape = run(s, "write", "link/x", "x");
    CHECK_FALSE(escape.ok);
    CHECK(escape.error == "link/x leaves the storage's folder");
    fs::remove_all(s.root.parent_path() / "rp-hfs-outside");
#endif
}
```

- [ ] **Run them, see them fail**: `node scripts/cmake-build.js retroplug-engine-graph-test` fails to compile
  (`HostFolderStorage.hpp` not found).
- [ ] **The implementation**, `packages/native/src/host/engine/HostFolderStorage.hpp`:

```cpp
// rp.system.storage/1 over a host folder: what the engine answers, at once on the control thread, for an emulated
// system whose core reports a folder (SystemBase::storageRootInto), so a core reports a folder and does no file work
// itself (docs/n8-sd-card-dma-design.md section 4.2). Paths are rp_storage_path_ok's; every one resolved stays under
// the root after weakly_canonical, so a symlink out of the folder is refused.
#pragma once
#include <cstdint>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace rp::host {

struct StorageAnswer {
    bool                      ok = false;
    std::vector<std::uint8_t> bytes;  // the result: JSON for info and list, the file for read, empty otherwise
    std::string               error;  // why, when !ok
};

// One operation (info, list, read, write, mkdir, delete) on `root`, whose label is `label`. `name` is the path the job
// names, `bytes` a write's content.
StorageAnswer hostFolderStorage(const std::string& root, std::string_view label, const std::string& op,
                                const std::string& name, std::span<const std::uint8_t> bytes);

}  // namespace rp::host
```

  `HostFolderStorage.cpp`:

```cpp
#include "host/engine/HostFolderStorage.hpp"

#include <filesystem>
#include <fstream>
#include <system_error>

#include "graph/rp_jobs.h"

namespace rp::host {
namespace {

namespace fs = std::filesystem;

StorageAnswer fail(std::string why) { return {false, {}, std::move(why)}; }
StorageAnswer done(std::string_view s = {}) { return {true, std::vector<std::uint8_t>(s.begin(), s.end()), {}}; }

// A JSON string literal for `s` (quotes, backslashes and control characters escaped; UTF-8 passed through).
std::string jsonString(std::string_view s) {
    std::string out = "\"";
    for (const char c : s) {
        if (c == '"' || c == '\\') { out += '\\'; out += c; }
        else if (static_cast<unsigned char>(c) < 0x20) {
            static const char* hex = "0123456789abcdef";
            out += "\\u00";
            out += hex[(c >> 4) & 0xf];
            out += hex[c & 0xf];
        } else {
            out += c;
        }
    }
    return out + "\"";
}

// UTF-8 text to a path and back, as the tree's pack code does (DevelopmentPacks.cpp:37, PackDirs.cpp:157-158): C++20's
// u8string is std::u8string, and fs::u8path is deprecated (C4996, an error under /WX).
fs::path utf8Path(const std::string& s) {
    return fs::path(std::u8string(reinterpret_cast<const char8_t*>(s.data()), s.size()));
}
std::string utf8Of(const fs::path& p) {
    const auto u = p.u8string();
    return std::string(u.begin(), u.end());
}

// `rel` under `root`, or an empty path when it would leave it (a symlink out): both sides weakly_canonical, compared
// part by part. The base drops a trailing separator (weakly_canonical keeps one on a root that does not exist yet,
// which would end its parts in an empty one), as PackDirs.cpp:166-170's normalisedDir does.
fs::path resolve(const fs::path& root, const std::string& rel) {
    std::error_code ec;
    fs::path base = fs::weakly_canonical(root, ec).lexically_normal();
    if (ec) return {};
    if (!base.has_filename() && base.has_parent_path()) base = base.parent_path();
    const fs::path full = rel.empty() ? base : fs::weakly_canonical(base / utf8Path(rel), ec);
    if (ec) return {};
    auto b = base.begin();
    auto f = full.begin();
    for (; b != base.end(); ++b, ++f)
        if (f == full.end() || *f != *b) return {};
    return full;
}

}  // namespace

StorageAnswer hostFolderStorage(const std::string& rootText, std::string_view label, const std::string& op,
                                const std::string& name, std::span<const std::uint8_t> bytes) {
    const fs::path root = utf8Path(rootText);
    std::error_code ec;
    if (op == "info") {
        const auto space = fs::space(root, ec);
        const std::string free = ec ? "null" : std::to_string(space.available);
        return done("{\"label\":" + jsonString(label) + ",\"free\":" + free + ",\"hostPath\":" + jsonString(rootText) +
                    "}");
    }
    if (op != "list" && op != "read" && op != "write" && op != "mkdir" && op != "delete")
        return fail(std::string(RP_SYSTEM_STORAGE_INTERFACE) + " has no operation '" + op + "'");
    if (!rp_storage_path_ok(name.c_str()))
        return fail("a storage path is relative to its root, with no '.' or '..' part: " + name);
    if (op == "list" && name.empty() && !fs::exists(root, ec)) return done("[]");
    const fs::path path = resolve(root, name);
    if (path.empty()) return fail(name + " leaves the storage's folder");

    if (op == "list") {
        if (!fs::is_directory(path, ec)) return fail("no folder " + (name.empty() ? std::string("at the root") : name));
        std::string json = "[";
        for (const auto& e : fs::directory_iterator(path, ec)) {
            const bool dir = e.is_directory(ec);
            const std::uintmax_t size = dir ? 0 : e.file_size(ec);
            if (json.size() > 1) json += ",";
            json += "{\"name\":" + jsonString(utf8Of(e.path().filename())) + ",\"size\":" +
                    std::to_string(ec ? 0 : size) + ",\"isDir\":" + (dir ? "true" : "false") + "}";
        }
        return done(json + "]");
    }
    if (op == "read") {
        if (!fs::is_regular_file(path, ec)) return fail("no file " + name);
        const std::uintmax_t size = fs::file_size(path, ec);
        if (ec) return fail("the size of " + name + " cannot be read");
        if (size > RP_STORAGE_MAX_FILE)
            return fail(name + " holds " + std::to_string(size) + " bytes, past the " +
                        std::to_string(RP_STORAGE_MAX_FILE) + " a copy takes");
        StorageAnswer a{true, std::vector<std::uint8_t>(static_cast<std::size_t>(size)), {}};
        std::ifstream in(path, std::ios::binary);
        if (!in.read(reinterpret_cast<char*>(a.bytes.data()), static_cast<std::streamsize>(size)))
            return fail(name + " cannot be read");
        return a;
    }
    if (op == "write") {
        if (name.empty()) return fail("a write names a file");
        if (bytes.size() > RP_STORAGE_MAX_FILE)
            return fail("a write takes at most " + std::to_string(RP_STORAGE_MAX_FILE) + " bytes");
        fs::create_directories(path.parent_path(), ec);
        if (ec) return fail("the folder for " + name + " cannot be made");
        std::ofstream out(path, std::ios::binary | std::ios::trunc);
        if (!out || !out.write(reinterpret_cast<const char*>(bytes.data()), static_cast<std::streamsize>(bytes.size())))
            return fail(name + " cannot be written");
        return done();
    }
    if (op == "mkdir") {
        if (name.empty()) return done();
        fs::create_directories(path, ec);
        return ec ? fail(name + " cannot be made") : done();
    }
    // delete
    if (name.empty()) return fail("the storage's root cannot be deleted");
    if (fs::is_directory(path, ec) && !fs::is_empty(path, ec)) return fail("the folder " + name + " is not empty");
    if (!fs::remove(path, ec) || ec) return fail("no file or folder " + name);
    return done();
}

}  // namespace rp::host
```

  Add `HostFolderStorage.cpp` to the same source list as `Engine.cpp` (`packages/native/CMakeLists.txt:139`), and
  `#include "host/engine/HostFolderStorage.hpp"` to `Engine.cpp`. The HostFolderStorage test gains one case for a
  root given with a trailing `/` that does not exist yet: `write` of `a/b.raw` under it succeeds.
- [ ] **The engine** (`Engine.cpp`): in `submitJob`, after `if (!graph_->host->node(r.nodeId)) return ...;` and
  before `publishedSystem`, the checks both paths share:

```cpp
    if (r.capability == RP_SYSTEM_STORAGE_INTERFACE) {
        if (r.name.find('\0') != std::string::npos || !rp_storage_path_ok(r.name.c_str()))
            return refuse("a storage path is relative to its root, with no '.' or '..' part: " + r.name);
        if (r.bytes.size() > RP_STORAGE_MAX_FILE)
            return refuse("a write takes at most " + std::to_string(RP_STORAGE_MAX_FILE) + " bytes");
    }
```

  (`r.bytes`: use the request's byte member as `JobRequest` names it, `CapabilityJobs.hpp:51-62`.) Then, in the
  system path, before the final `return refuse("unknown capability " + r.capability);`:

```cpp
    if (r.capability == RP_SYSTEM_STORAGE_INTERFACE) {
        const std::string root = core ? core->storageRoot() : std::string();
        if (root.empty()) return presentsNo();
        auto answer = rp::host::hostFolderStorage(root, core->storageLabel(), r.op, r.name, r.bytes);
        if (!answer.ok) return refuse(std::move(answer.error));
        return completeNow(std::move(answer.bytes));
    }
```

  and in `submitDeviceJob`'s allow-list, `&& r.capability != RP_SYSTEM_STORAGE_INTERFACE`.
- [ ] **The fixture reports a folder**: `ToneSettings` gains `std::optional<std::string> sdRoot;`, and its `Key`
  gains `std::optional<std::string> sdRoot;` (construct-time, as `layout`), filled in `key()`; `ToneConfig` gains
  `std::string sdRoot;`, set in `config()` (`if (s.sdRoot) c.sdRoot = *s.sdRoot;`); `ToneSystem` keeps it
  (`sdRoot_`, from the constructor's `config`) and overrides:

```cpp
    void storageRootInto(rp::ByteSink out) const override {
        out(reinterpret_cast<const std::uint8_t*>(sdRoot_.data()), sdRoot_.size());
    }
    const char* storageLabel() const override { return "Fixture Card"; }
```

  (an empty `sdRoot_` writes nothing, so a fixture with none presents no storage).
- [ ] **The engine's cases** (`Capabilities.test.cpp`): `Rig` gains, after `submit`,

```cpp
    // A storage job: `name` the card-relative path, `bytes` a write's content.
    rp::host::JobSubmit submitNamed(const std::string& node, const std::string& op, std::string name,
                                    std::vector<std::uint8_t> bytes = {}) {
        rp::host::JobRequest q;
        q.nodeId = node;
        q.capability = RP_SYSTEM_STORAGE_INTERFACE;
        q.op = op;
        q.name = std::move(name);
        q.bytes = std::move(bytes);
        return e.submitJob(std::move(q));
    }
```

  and a new case, after "a submission is refused ..." (:408):

```cpp
TEST_CASE("an emulated system's storage is its core's folder, answered at once; one with none presents none",
          "[engine-graph][capability][storage]") {
    namespace fs = std::filesystem;
    const fs::path card = fs::temp_directory_path() / "rp-capability-card";
    fs::remove_all(card);
    fs::create_directories(card / "clips");
    std::ofstream(card / "clips/a.raw", std::ios::binary) << "abc";

    Rig rig;
    rp::host::test::addFixture(rig.e);
    const auto rom = readFile(RP_CONSOLEFIX_ROMS_DIR "/tone.rpfix");
    DocSystem withCard{1, rp::host::test::kFixtureType};
    withCard.rom = rig.e.putResource("rom", rom);
    withCard.extra = "\"sdRoot\":\"" + card.generic_string() + "\"";
    DocSystem without{2, rp::host::test::kFixtureType};
    without.rom = rig.e.putResource("rom", rom);
    REQUIRE(rig.plan({withCard, without}));

    const auto listed = rig.now(rig.submitNamed("sys-1", "list", ""));
    CHECK(std::string(listed.begin(), listed.end()) == R"([{"name":"clips","size":0,"isDir":true}])");
    CHECK(rig.now(rig.submitNamed("sys-1", "list", "clips")) ==
          bytesOf(R"([{"name":"a.raw","size":3,"isDir":false}])"));
    CHECK(rig.now(rig.submitNamed("sys-1", "write", "clips/b.raw", bytesOf("xyz"))).empty());
    CHECK(rig.now(rig.submitNamed("sys-1", "read", "clips/b.raw")) == bytesOf("xyz"));
    const auto info = rig.now(rig.submitNamed("sys-1", "info", ""));
    CHECK(std::string(info.begin(), info.end()).find(R"("label":"Fixture Card")") != std::string::npos);

    const auto none = rig.submitNamed("sys-2", "list", "");
    CHECK(none.id == 0);
    CHECK(none.error == "node sys-2 presents no rp.system.storage/1");
    const auto escape = rig.submitNamed("sys-1", "read", "../x");
    CHECK(escape.id == 0);
    CHECK(escape.error == "a storage path is relative to its root, with no '.' or '..' part: ../x");
    CHECK(rig.e.jobsOutstanding() == 0);
    fs::remove_all(card);
}
```

  (`<filesystem>` and `<fstream>` join the includes.)
- [ ] **Run the tests**: `build/bin/retroplug-engine-graph-test "[storage]"` and `"[capability]"` PASS; `pnpm
  test:plugin` PASS (the whole native tier: the fixture's new setting must not move another case);
  `build/bin/retroplug-packs-test "[packs-boundary]"` PASS; `build/bin/retroplug-packs-heap-test` PASS (after
  `node scripts/cmake-build.js retroplug-packs-heap-test`).
- [ ] **Commit**: `engine: rp.system.storage/1, a core's emulated storage served over its host folder`.

### Task 3: the storage capability in TypeScript (RetroPlug, Sonnet)

**Files:**
- Modify: `packages/core/ts/capability.ts`, `packages/core/ts/host.ts:117-149`
- Modify: `packages/retroplug/src/capability.ts:62-76`
- Create: `packages/retroplug/src/storages.ts`
- Modify: `packages/retroplug/ui/host/uiHost.ts:134-163`
- Modify: `packages/retroplug/testing/mockBackend.ts` (`submitJob` :682-737, `submitCartJob` :743-799)
- Modify: `packages/lsdj/ts/test/ui-views.test.ts:76-78`, `packages/lsdj/ts/test/songImport.test.ts:60-62`
- Create: `packages/retroplug/test/capability/storage.test.ts`

- [ ] **The types** (`core/ts/capability.ts`): `CapabilityOp` gains `| "storage.info" | "storage.list" |
  "storage.read" | "storage.write" | "storage.mkdir" | "storage.delete"`; the args comment gains the storage line
  (`storage: name is the card-relative path, bytes a write's content`); new types:

```ts
/** What `storage.info` answers: the storage's title in the Files view, its free bytes (null when unknown: a real
 *  cart's would need a transfer), and the host folder behind it (null for a device's card). */
export interface StorageInfo {
  label: string;
  free: number | null;
  hostPath: string | null;
}
/** One entry `storage.list` answers. */
export interface StorageEntry {
  name: string;
  size: number;
  isDir: boolean;
}
/** A storage a system's nodes present, as `systems.storages` lists it. */
export interface StorageRef extends StorageInfo {
  nodeId: string;
}
```

  and `CapabilityResults` gains `"storage.info": StorageInfo; "storage.list": StorageEntry[]; "storage.read":
  Uint8Array; "storage.write": void; "storage.mkdir": void; "storage.delete": void;`.
- [ ] **The host** (`core/ts/host.ts`, `SystemsHost`), after `capability`:

```ts
  /** The storages system `systemId`'s nodes present (rp.system.storage/1): its own node's (an emulated card), then the
   *  driven cart's when this system drives one (the real card). Each is asked `storage.info`; one that refuses is
   *  left out. */
  storages(systemId: number): Promise<StorageRef[]>;
  /** The id `id` names now: a rebuild (a reset, an SD card pick) builds the replacement under a new id in the same
   *  slot. null when it is gone for good. */
  currentId(id: number): number | null;
```

  (import `StorageRef` beside the other capability types.)
- [ ] **Write the failing test** `packages/retroplug/test/capability/storage.test.ts`:

```ts
// rp.system.storage/1 in the shell: the job pump decodes each op, and systems.storages lists a system's own storage
// and its driven cart's (docs/n8-sd-card-dma-design.md section 4.2), over the mock backend's card folders.
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { listStorages } from "../../src/storages";

const NES = new Uint8Array([0x4e, 0x45, 0x53, 0x1a, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

test("each storage op is decoded: info and list as JSON, read as bytes, the rest as void", async () => {
  const be = new MockBackend("/cfg");
  be.seed("/roms/g.nes", NES);
  const id = be.addSystemForTest("/roms/g.nes");
  be.storageRoots.set(id, "/card");
  be.seed("/card/clips/a.raw", new Uint8Array([1, 2, 3]));
  const node = `sys-${id}`;
  expect(await be.capability(node, "storage.info", {})).toEqual({ label: "SD Card", free: null, hostPath: "/card" });
  expect(await be.capability(node, "storage.list", { name: "clips" })).toEqual([
    { name: "a.raw", size: 3, isDir: false },
  ]);
  await be.capability(node, "storage.write", { name: "clips/b.raw", bytes: new Uint8Array([9]) });
  expect(Array.from(await be.capability(node, "storage.read", { name: "clips/b.raw" }))).toEqual([9]);
  await be.capability(node, "storage.delete", { name: "clips/b.raw" });
  expect((await be.capability(node, "storage.list", { name: "clips" })).map((e) => e.name)).toEqual(["a.raw"]);
});

test("storages lists the system's own card, and the driven cart's when it drives one", async () => {
  const be = new MockBackend("/cfg");
  be.seed("/roms/g.nes", NES);
  const id = be.addSystemForTest("/roms/g.nes");
  be.storageRoots.set(id, "/card");
  const deps = {
    capability: be.capability.bind(be),
    drivenCart: () => ({ id, nodeId: `cart-${id}` }),
  };
  be.cartNodes.add(`cart-${id}`); // the mock's set of cart node ids (read mockBackend.ts:743-799 for its name)
  // No cart linked: the real card is not listed (its info refuses "not connected").
  be.cartConnected = false;
  expect((await listStorages(id, deps)).map((s) => s.nodeId)).toEqual([`sys-${id}`]);
  be.cartConnected = true;
  const both = await listStorages(id, deps);
  expect(both.map((s) => [s.nodeId, s.label])).toEqual([[`sys-${id}`, "SD Card"], [`cart-${id}`, "N8 SD Card"]]);
  const alone = await listStorages(id, { ...deps, drivenCart: () => null });
  expect(alone.map((s) => s.nodeId)).toEqual([`sys-${id}`]);
  be.storageRoots.delete(id);
  expect((await listStorages(id, { ...deps, drivenCart: () => null })).length).toBe(0);
});
```

  `addSystemForTest`, `storageRoots` and the cart-node set are the mock's: use what `mockBackend.ts` already offers
  for placing a system and a cart node (read it first; `test/capability/capability.test.ts` builds its jobs the same
  way) and adjust these lines to it, keeping every assertion.
- [ ] **Run it, see it fail**: `pnpm test capability/storage`. Expected: FAIL (`storages` module missing).
- [ ] **The pump** (`src/capability.ts`): `INTERFACES` gains `storage: "rp.system.storage/1"`; `decode` gains, first:

```ts
  if (op === "storage.info" || op === "storage.list") return JSON.parse(utf8(bytes)) as CapabilityResults[O];
  if (op === "storage.write" || op === "storage.mkdir" || op === "storage.delete")
    return undefined as CapabilityResults[O];
```

  (`storage.read` falls through to the bytes.) Re-export `StorageInfo`, `StorageEntry`, `StorageRef` with the other
  types (:21-29): the shell's `ui/` imports them from here (`../../../src/capability`), since `@retroplug/core/
  capability` is not on its `UI_IMPORTS` list (`scripts/lib/contracts.mjs:59-69`).
- [ ] **`src/storages.ts`**:

```ts
// The storages a system's nodes present (rp.system.storage/1): its own node's, then the driven cart's when the system
// drives one, each asked storage.info and kept when it answers (docs/n8-sd-card-dma-design.md section 4.2). The UI
// host's systems.storages is this over the backend; tests give it the mock's.
import type { CapabilityArgs, CapabilityOp, CapabilityResults, StorageRef } from "./capability";

export interface StorageDeps {
  capability<O extends CapabilityOp>(nodeId: string, op: O, args: CapabilityArgs): Promise<CapabilityResults[O]>;
  drivenCart(): { id: number; nodeId: string } | null;
}

export async function listStorages(systemId: number, deps: StorageDeps): Promise<StorageRef[]> {
  const nodes = [`sys-${systemId}`];
  const cart = deps.drivenCart();
  if (cart && cart.id === systemId) nodes.push(cart.nodeId);
  const out: StorageRef[] = [];
  for (const nodeId of nodes) {
    try {
      const info = await deps.capability(nodeId, "storage.info", {});
      out.push({ nodeId, ...info });
    } catch {
      // A node that presents no storage, or a cart not connected: no storage to list.
    }
  }
  return out;
}
```

  The `sys-` prefix is `systemNodeId` (`src/graph/buildGraph.ts:156`): import and use it rather than the literal.
- [ ] **The UI host** (`ui/host/uiHost.ts`, `systemsHost`): `storages: (id) => listStorages(id, { capability: (n, op,
  a) => backend.capability(n, op, a), drivenCart: () => <the object drivenCart answers> })` and `currentId: (id) =>
  systems.currentId(id)`. The lsdj stubs (`ui-views.test.ts`, `songImport.test.ts`) gain `storages: unused,
  currentId: unused` beside `drivenCart` and `capability`.
- [ ] **The mock**: `storageRoots = new Map<number, string>()` (a system id to its card folder); in `submitJob`, a
  `"rp.system.storage/1 <op>"` family for `sys-<id>` nodes whose id has a root, served over the mock's own file map
  (`seed`, `readFile`, `writeFile`, `deleteFile`, `listDir`, mapping `<root>/<name>`): `info` answers `{"label":"SD
  Card","free":null,"hostPath":<root>}`, `list` maps `listDir`'s entries (a trailing `/` is a folder, size 0; a
  file's size is its bytes' length), `mkdir` records the folder so `listDir` lists it (read how the mock models
  folders; add a `dirs` set only if it has none), and a node with no root refuses `node sys-<id> presents no
  rp.system.storage/1`. In `submitCartJob`, the same family over an in-memory map `cartCard: Map<string,
  Uint8Array>` for a connected cart: `info` answers `{"label":"N8 SD Card","free":null,"hostPath":null}` while the
  cart is connected (`cartConnected`, the mock's flag) and every op, `info` included, refuses `not connected` while
  it is not.
- [ ] **The docs that name the ops** (`core/ts/capability.ts:17-22`, the args comment): the storage line, as above.
- [ ] **Run the tests**: `pnpm test capability` PASS (both files); `pnpm test` PASS (the lsdj stubs typecheck).
- [ ] **Commit**: `shell: the storage capability's ops, and systems.storages and currentId on the UI host`.

### Task 4: the real card's storage (RetroPlug's n8 pack, Sonnet)

**Files:**
- Modify: `packages/n8/native/src/n8/N8Node.cpp:117-120`
- Modify: `packages/n8/native/src/n8/desktop/N8Host.cpp:411-701` (and `N8Host.hpp`'s op docs, :100-163)
- Modify: `packages/n8/native/test/N8CartJobs.test.cpp`

- [ ] **Write the failing tests** (`N8CartJobs.test.cpp`, after the restore case, :255-295), with the file's `Rig`,
  `request()` and `waitUntil`:

```cpp
JobRequest storage(const char* op, std::string name = "") {
    JobRequest r = request(RP_SYSTEM_STORAGE_INTERFACE, op);
    r.name = std::move(name);
    return r;
}

TEST_CASE("the cart's storage answers info at once while a cart is linked, and not otherwise",
          "[n8][cart-jobs][storage]") {
    Rig rig;
    Job none;
    std::string why;
    CHECK_FALSE(rig.submit(storage("info"), none, &why));  // no cart linked: no storage to list
    CHECK(why == "not connected");
    rig.connect();
    Job job;
    REQUIRE(rig.submit(storage("info"), job));
    REQUIRE(job.finished());  // at once: it reads nothing of the card
    CHECK(std::string(job.result.begin(), job.result.end()) ==
          R"({"label":"N8 SD Card","free":null,"hostPath":null})");
}

TEST_CASE("at the menu the card is listed, written, read back, a folder made, and both deleted",
          "[n8][cart-jobs][storage]") {
    Rig rig;
    rig.connect();
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        rig.dev.files["nesvj/a.raw"] = Bytes{1, 2, 3};
        rig.dev.dirs.insert("nesvj");
    }
    const auto run = [&](JobRequest r) {
        Job job;
        REQUIRE(rig.submit(r, job));
        REQUIRE(waitUntil([&] { return job.finished(); }));
        INFO(std::string(job.error.begin(), job.error.end()));
        REQUIRE(job.state.load() == Job::Done);
        return std::string(job.result.begin(), job.result.end());
    };
    CHECK(run(storage("list", "nesvj")) == R"([{"name":"a.raw","size":3,"isDir":false}])");
    auto write = storage("write", "nesvj/b.raw");
    write.bytes = Bytes{9, 8, 7, 6};
    {
        // A transfer reports its progress to its size, as the battery restore's does.
        Job job;
        REQUIRE(rig.submit(write, job));
        REQUIRE(waitUntil([&] { return job.finished(); }));
        REQUIRE(job.state.load() == Job::Done);
        CHECK(job.total.load() == 4);
        CHECK(job.progress.load() == 4);
    }
    CHECK(run(storage("read", "nesvj/b.raw")) == std::string("\x09\x08\x07\x06", 4));
    run(storage("mkdir", "clips"));
    {
        // A folder with files in it is not deleted, and the refusal says why.
        Job job;
        REQUIRE(rig.submit(storage("delete", "nesvj"), job));
        REQUIRE(waitUntil([&] { return job.finished(); }));
        CHECK(job.state.load() == Job::Failed);
        CHECK(std::string(job.error.begin(), job.error.end()) == "the folder nesvj is not empty");
    }
    run(storage("delete", "nesvj/b.raw"));
    run(storage("delete", "clips"));
    std::lock_guard<std::mutex> l(rig.dev.mu);
    CHECK(rig.dev.files.count("nesvj/b.raw") == 0);
    CHECK(rig.dev.dirs.count("clips") == 0);
}

TEST_CASE("a running game refuses every storage op but info; a bad path and a large write are refused",
          "[n8][cart-jobs][storage]") {
    Rig rig;
    rig.connect();
    {
        std::lock_guard<std::mutex> l(rig.dev.mu);
        rig.dev.menu = false;  // a game is running
    }
    Job job;
    std::string why;
    CHECK_FALSE(rig.submit(storage("list"), job, &why));
    CHECK(why == "the card can only be reached at the N8 menu: reset or power-cycle the console to it first");
    CHECK_FALSE(rig.submit(storage("read", "../x"), job, &why));
    CHECK(why == "a storage path is relative to its root, with no '.' or '..' part: ../x");
    CHECK_FALSE(rig.submit(storage("erase", "x"), job, &why));
    CHECK(why == "rp.system.storage/1 has no operation 'erase'");
}
```

  `Job`'s error member, `Bytes`, `dirs`, `menu` and `files` are the file's and `FakeN8.hpp`'s (read their real names;
  adjust these lines, never the assertions). `FakeN8`'s `CMD_F_DEL` must refuse a folder that still holds a file or a
  folder, with FatFs's `FR_DENIED` status (`0x07`), as the card does: if its handler erases any folder, make it refuse
  that one (in `FakeN8.hpp`, with a comment naming FatFs's rule).
- [ ] **Run them, see them fail**: `pnpm test:n8`. Expected: FAIL (`the cart presents no rp.system.storage/1`).
- [ ] **The node** (`N8Node.cpp:119`): `return want == RP_SYSTEM_SRAM_INTERFACE || want == RP_SYSTEM_ROM_INTERFACE ||
  want == RP_SYSTEM_STORAGE_INTERFACE ? &jobs : nullptr;`
- [ ] **The host** (`N8Host.cpp`), inside the existing structure, so the storage jobs share its probe, claim, pause and
  outcome:
  - a constant beside `kBatteryAtGame`:

```cpp
// Why a storage job refuses a running game: the host reaches the card through the menu's file API, as the battery
// jobs do, and a running game has no menu. (A running ROM lists the card itself, through its FIFO; the host's USB
// listing of a running game is unmeasured, docs/n8-sd-card-dma-design.md section 4.2.)
constexpr const char* kStorageAtGame =
    "the card can only be reached at the N8 menu: reset or power-cycle the console to it first";
```

  - `const bool storage = r.capability == RP_SYSTEM_STORAGE_INTERFACE;` beside `sram`/`rom`, and the first refusal
    becomes `if (!sram && !rom && !storage)`. The request struct `r` also keeps `bytes` (already) and `name`.
  - right after the rom header/title block, `info` answered at once while the link is connected, and refused
    `not connected` otherwise, so a system that drives no plugged-in cart lists no second storage:

```cpp
    if (storage && r.op == "info") {
        if (!link_.isConnected()) return refuse("not connected");
        static constexpr std::string_view kInfo = R"({"label":"N8 SD Card","free":null,"hostPath":null})";
        reports->succeed(job, reinterpret_cast<const std::uint8_t*>(kInfo.data()), kInfo.size());
        return true;
    }
```

  - the op check: `const bool list = storage && r.op == "list"`, and `read`, `write`, `mkdir`, `del` (`"delete"`)
    the same; `if (!dump && !restore && !upload && !list && !read && !write && !mkdir && !del)` keeps the existing
    refusal text. Then, for storage: `if (storage && !rp_storage_path_ok(r.name.c_str())) return refuse("a storage
    path is relative to its root, with no '.' or '..' part: " + r.name);` and `if (write && r.bytes.size() >
    RP_STORAGE_MAX_FILE) return refuse(...)` with the engine's text.
  - the at-game refusal: `if (menu != 1) return refuse(storage ? kStorageAtGame : dump || restore ? kBatteryAtGame :
    kUploadAtGame);`
  - the paused job, a branch `else if (storage)` beside `dump`/`restore`/upload, run on the serial thread with the
    same `edio` null check, `checkStop()`, and `if (!atMenu(*edio)) throw std::runtime_error(kStorageAtGame);`, then:
    - list: `edio->listDir(name, [&](const DirEntry& e) {...})` building `[{"name":...,"size":...,"isDir":...}]` with
      `jsonString` (N8Host.cpp:183-199); a failed status throws its text;
    - read: `rp::n8::readFile(*edio, name, <a FileSink that sizes outcome->bytes>, &size, progress)` (Ops.hpp:42),
      refusing a size past `RP_STORAGE_MAX_FILE` before the open; progress through `cartJob_.progress(done, total)` as
      the dump does;
    - write: `rp::n8::writeFile(*edio, name, <the copied bytes>, progress)` (Ops.hpp:51); the bytes copied into the
      lambda once, after every refusal, as the restore's are;
    - mkdir: `edio->dirMake(name)`; delete: `edio->fileDelete(name)`, and on a failure, `edio->listDir(name, ...)`:
      a folder that lists entries fails the job with `the folder <name> is not empty` (the design's refusal), anything
      else with the delete's own status text;
    - `outcome->ok = true` on success, `return AfterJob::Resume;` always (the stream resumes; nothing was booted).
  - `N8Host.hpp`'s op docs (:100-163) gain the six storage ops in the same style.
- [ ] **Run the tests**: `pnpm test:n8` PASS; `node scripts/cmake-build.js retroplug-engine-graph-test &&
  build/bin/retroplug-engine-graph-test "[n8]"` PASS (the engine's N8 node cases: their "unknown capability" loop
  names ids that stay unknown).
- [ ] **Commit**: `n8: the cart's SD card as rp.system.storage/1, at its menu`.

### Task 5: F_FRD_MEM backs PRG (Mesen, Sonnet)

The design's section 2.1. In `$M`, on `api-6`.

**Files:**
- Modify: `$M/native/src/system/mesen/MesenNesSystem.cpp:236-255` (the cart writer)
- Modify: `$M/native/src/system/mesen/NesEverdriveFifo.hpp:133-134` and `:379-381` (two comments)
- Modify: `$M/test/cli/nes-core-bytes.test.ts` (after the case ending :327, before `// --- FIFO fidelity`, :329)

- [ ] **Write the failing tests** (`nes-core-bytes.test.ts`), after "a DMA into a cart with no CHR-RAM is refused":

```ts
// PRG is the other backed window, verified on a real N8 Pro from a running game (a ROM DMA'd 128 bytes into its own
// fixed bank and read them back). A game's PRG sits flat from the PRG chip's base, so PI offset N is PRG offset N: on
// this 16 KB NROM that is CPU $C000 + N.
const MEM_PRG = 1; // rp::MemoryType::Rom, the PRG ROM without its iNES header
const PI_PRG_TAIL = 0x3f00; // CPU $FF00: past the program, short of the vectors

test("a ROM DMAs a file into its own PRG, where the CPU reads it", () => {
  // The DMC fetches its samples from $C000-$FFFF, so this is how a cart streams audio to it without the 6502 copying a
  // byte: the MCU writes the window the DMC plays from.
  const path = "/audio.bin";
  const payload = Uint8Array.from({ length: 64 }, (_, i) => (i ^ 0xc3) & 0xff);
  const s0 = bootSession();
  const sdRoot = s0.backend.configDir() + "/rp-corebytes-dma-prg-card";
  expect(s0.backend.writeFile(sdRoot + path, payload)).toBeTruthy();

  const { s, id } = bootWith(nromRom(dmaProgram(path, PI_PRG_TAIL, payload.length)), "rp-corebytes-dma-prg.nes",
                             sdRoot);
  s.audio.renderAudio(50);

  expect(Array.from(s.backend.drainCoreBytes(id))).toEqual([0x00, 0xa5]);
  const prg = s.backend.readMemory(id, MEM_PRG)!;
  expect(firstDiff(prg.slice(PI_PRG_TAIL, PI_PRG_TAIL + payload.length), payload)).toEqual(-1);
  // ...and the CPU's own view of it, through the mapper, is the same bytes.
  const cpu = Uint8Array.from({ length: payload.length }, (_, i) => s.backend.readCpu(id, 0xc000 + PI_PRG_TAIL + i)!);
  expect(firstDiff(cpu, payload)).toEqual(-1);

  s.project.systems.removeSystem(id);
  s.backend.deleteFile(sdRoot + path);
});

test("a PRG DMA that runs past the cart's PRG is refused whole, with nothing written", () => {
  // 32 bytes from 16 bytes short of the end of a 16 KB PRG. Clipping it would overwrite the vectors and still report
  // success, so the whole range is refused and the PRG left exactly as it was.
  const path = "/audio.bin";
  const payload = new Uint8Array(32).fill(0x5a);
  const at = 16 * 1024 - 16;
  const s0 = bootSession();
  const sdRoot = s0.backend.configDir() + "/rp-corebytes-dma-prg-over-card";
  expect(s0.backend.writeFile(sdRoot + path, payload)).toBeTruthy();

  const rom = nromRom(dmaProgram(path, at, payload.length));
  const { s, id } = bootWith(rom, "rp-corebytes-dma-prg-over.nes", sdRoot);
  s.audio.renderAudio(50);

  const got = Array.from(s.backend.drainCoreBytes(id));
  expect(got.length).toEqual(2);
  expect(got[0]).toBeGreaterThan(0);
  expect(got[1]).toEqual(0xa5);
  const prg = s.backend.readMemory(id, MEM_PRG)!;
  expect(firstDiff(prg.slice(at, 16 * 1024), rom.slice(16 + at, 16 + 16 * 1024))).toEqual(-1);

  s.project.systems.removeSystem(id);
  s.backend.deleteFile(sdRoot + path);
});
```

- [ ] **Run them, see them fail**: `mesen_cli nes-core-bytes` (the Global rules' function; build the pack first).
  Expected: the first FAILs (the drain answers an error status, the PRG window is refused).
- [ ] **The writer** (`MesenNesSystem.cpp`): the comment above `setCartWriter` and the lambda become:

```cpp
        // Where a CMD_F_FRD_MEM DMA lands: the MCU reads the open file straight into cartridge memory
        // over the PI bus, so an N8 address has to be resolved to a Mesen buffer. Two windows are
        // backed, both verified on a real N8 Pro from a RUNNING game: CHR-RAM ($C00000, byte-exact
        // against a dump off the cart) and PRG ($000000, read back by the running 6502 itself: a ROM
        // DMA'd 128 bytes into its own fixed bank). A game's PRG sits flat from the PRG chip's base, so
        // PI offset N is PRG offset N, whatever the mapper banks. SRAM ($1000000) and CHR-ROM are
        // legal PI targets on the device but have no verified counterpart here, so they are REFUSED: a
        // silent drop would be indistinguishable from a working DMA to the ROM.
        n8Role_->setCartWriter([emu = emu_.get()](std::uint32_t piAddr, const std::uint8_t* data,
                                                  std::size_t len) -> bool {
            ::MemoryType type;
            std::uint32_t base;
            if (piAddr >= rp::PI_ADDR_CHR_RAM) {
                type = ::MemoryType::NesChrRam;
                base = rp::PI_ADDR_CHR_RAM;
            } else if (piAddr < rp::PI_ADDR_CHR) {
                type = ::MemoryType::NesPrgRom;
                base = rp::PI_ADDR_PRG;
            } else {
                return false;  // CHR-ROM
            }
            ConsoleMemoryInfo info = emu->GetMemory(type);
            if (!info.Memory || info.Size == 0) return false;  // a CHR-ROM cart has no CHR-RAM window
            // Validated whole before a byte moves: <keep the existing sentence here verbatim>
            const std::uint64_t offset = piAddr - base;
            if (offset + len > static_cast<std::uint64_t>(info.Size)) return false;
            if (data == nullptr) return true;  // validation only: the range is backed, so write nothing
            std::memcpy(static_cast<std::uint8_t*>(info.Memory) + offset, data, len);
            return true;
        });
```

  (Keep the existing "Validated whole..." comment's full text where marked; the plan does not restate it.)
- [ ] **The two comments** (`NesEverdriveFifo.hpp`): at :133-134, `// The addresses CMD_F_FRD_MEM's first parameter is
  drawn from. The CHR-RAM and PRG windows are backed (MesenNesSystem's cart writer); see setCartWriter for why the
  others are refused rather than guessed at.`; at :379, `activate, mapping the CHR-RAM window (PI_ADDR_CHR_RAM) onto
  Mesen's NesChrRam and the PRG window (PI_ADDR_PRG) onto its NesPrgRom.`, and at :381 `PRG, SRAM and CHR-ROM` becomes
  `SRAM and CHR-ROM`.
- [ ] **Run the tests**: `cmake --build build --target retroplug-mesen-pack -j"$(nproc)" && mesen_cli nes-core-bytes`
  PASS (every case of the file, the two new ones included); `build/bin/retroplug-mesen-test "[dma]"` PASS (its
  `FakeCart` writer is the test's own, so nothing there moves).
- [ ] **Commit** (in `$M`): `F_FRD_MEM backs PRG, as a real N8 Pro does from a running game`.

### Task 6: the bus held during a transfer, and Mesen's counters (Mesen, Sonnet)

The design's section 2.2. In `$M`, on `api-6`. The core edit carries `RetroPlug:` markers (`$M/AGENTS.md`).

**Files:**
- Modify: `$M/deps/mesen/Core/NES/NesMemoryManager.h` (:14, :25-26, :55-57) and `NesMemoryManager.cpp` (:1-9,
  :125-136)
- Modify: `$M/native/src/system/mesen/NesEverdriveFifo.hpp` (:320-340, :443-454, :1283-1305, and a new public method)
- Modify: `$M/native/src/system/mesen/roles/NesN8FifoRole.hpp`, `NesN8FifoRole.cpp:14-33`
- Modify: `$M/native/src/system/mesen/MesenNesSystem.hpp:64` and `MesenNesSystem.cpp` (after `coreTransportStats`,
  :455-461)
- Modify: `$M/native/test/NesEverdriveFifo.test.cpp` (after :923), `$M/test/cli/nes-core-bytes.test.ts`

- [ ] **Write the failing native cases** (`NesEverdriveFifo.test.cpp`, after "the transfer holds the pending bit ..."),
  with the file's `ScratchCard`, `FakeCart`, `pattern`, `openForRead`, `writeDmaRequest`, `PI_CHR_RAM` and
  `PAL_CLOCK_HZ`:

```cpp
TEST_CASE("while a transfer holds the bus, a DMC fetch answers $00 and a cartridge read is counted",
          "[audio][nes][fifo][dma][bus]") {
    ScratchCard card;
    card.put("clip.bin", pattern(8192));
    FakeCart cart;
    rp::NesEverdriveFifo fifo;
    fifo.setSdRoot(card.root);
    fifo.setCartWriter(cart.writer());
    std::uint64_t cycles = 0;
    fifo.setCartClock([&cycles] { return cycles; }, PAL_CLOCK_HZ);
    openForRead(fifo, "/clip.bin");

    // Before a transfer: the hook passes every read through and counts nothing.
    CHECK(rp::NesEverdriveFifo::cartReadHook(&fifo, 0xC123, 0x42, true, true) == 0x42);
    CHECK(fifo.busCounters().dmcFetchesDuringDma == 0);

    writeDmaRequest(fifo, PI_CHR_RAM, 8192);
    cycles = 1;  // inside the window
    CHECK(rp::NesEverdriveFifo::cartReadHook(&fifo, 0xC123, 0x42, true, true) == 0x00);   // a DMC fetch
    CHECK(rp::NesEverdriveFifo::cartReadHook(&fifo, 0xC456, 0x77, false, false) == 0x77); // a CPU read, untouched
    CHECK(rp::NesEverdriveFifo::cartReadHook(&fifo, 0x40FF, 0x01, false, false) == 0x01); // the FIFO's own register
    CHECK(rp::NesEverdriveFifo::cartReadHook(&fifo, 0xC000, 0x10, false, true) == 0x10);  // another DMA (OAM)
    auto counted = fifo.busCounters();
    CHECK(counted.dmcFetchesDuringDma == 1);
    CHECK(counted.cartReadsDuringDma == 1);

    const auto window = static_cast<std::uint64_t>(
        8192.0 / rp::DMA_BYTES_PER_SECOND * static_cast<double>(PAL_CLOCK_HZ));
    cycles = window;  // the transfer is done
    CHECK(rp::NesEverdriveFifo::cartReadHook(&fifo, 0xC123, 0x42, true, true) == 0x42);
    counted = fifo.busCounters();
    CHECK(counted.dmcFetchesDuringDma == 1);
    CHECK(counted.cartReadsDuringDma == 1);
}

TEST_CASE("a transfer with no clock source holds no bus, so nothing is counted", "[audio][nes][fifo][dma][bus]") {
    ScratchCard card;
    card.put("clip.bin", pattern(512));
    FakeCart cart;
    rp::NesEverdriveFifo fifo;
    fifo.setSdRoot(card.root);
    fifo.setCartWriter(cart.writer());
    openForRead(fifo, "/clip.bin");
    writeDmaRequest(fifo, PI_CHR_RAM, 512);
    CHECK(rp::NesEverdriveFifo::cartReadHook(&fifo, 0xC123, 0x42, true, true) == 0x42);
    CHECK(fifo.busCounters().dmcFetchesDuringDma == 0);
}
```

- [ ] **Write the failing CLI cases** (`nes-core-bytes.test.ts`): `dmaProgram` gains the two optional parameters of the
  reference commit `01af81f96` (quoted in full here):

```ts
/** Open `path`, DMA `len` bytes of it to `piAddr`, wait for the MCU, and report the status. `before` runs first;
 *  `waitAndArm` replaces the inline arm, exec and wait (a RAM routine). */
function dmaProgram(path: string, piAddr: number, len: number, before: number[] = [], waitAndArm?: number[]): number[] {
  return parkAfter([
    ...before,
    // <the existing body from edioCmd(CMD_F_FOPN) through pushU32(len), unchanged>
    ...(waitAndArm ?? [
      ...armMstat(MSTAT_MCU_PEND),
      ...pushByte(0x00), // _ed_halt_exec: the write that actually starts the MCU routine
      ...WAIT_FOR_MCU,
    ]),
    ...REPORT_STATUS,
  ]);
}
```

  and, at the end of the file:

```ts
// --- The MCU holds the cartridge bus during a DMA ----------------------------------------------
//
// Measured on a real PAL console: while CMD_F_FRD_MEM runs, the APU's DMC sample fetches (which read PRG) get garbage,
// and a free-running DMC tone is damaged in proportion to the DMA rate; a DMC that is stopped across the DMA plays
// clean. The emulator answers such a fetch $00 (an assumption) and COUNTS it, and counts (without corrupting) every
// ordinary CPU read of cartridge space in the window: getCoreCounters' n8.dmcFetchesDuringDma, n8.cartReadsDuringDma.

/** Start a looping DMC sample over the start of PRG ($4010 = $4F: loop, fastest rate; $4012 = $C000; $4013 = 4081
 *  bytes). */
const START_DMC: number[] = [
  0xa9, 0x4f, 0x8d, 0x10, 0x40, // LDA #$4F, STA $4010
  0xa9, 0x00, 0x8d, 0x12, 0x40, // LDA #$00, STA $4012
  0xa9, 0xff, 0x8d, 0x13, 0x40, // LDA #$FF, STA $4013
  0xa9, 0x10, 0x8d, 0x15, 0x40, // LDA #$10, STA $4015
];
/** `LDA #$00`, `STA $4015`: stop the DMC. */
const STOP_DMC: number[] = [0xa9, 0x00, 0x8d, 0x15, 0x40];

/** Emit `routine` into RAM at $0200, then `JSR $0200`: what follows the JSR runs from PRG again. */
function runFromRam(routine: number[]): number[] {
  return [
    ...routine.flatMap((b, i) => [0xa9, b, 0x8d, i & 0xff, 0x02]), // LDA #b, STA $0200+i
    0x20, 0x00, 0x02, // JSR $0200
  ];
}

/** Boot a CHR-RAM ROM that DMAs 8 KB (~3.7 ms, a few dozen DMC fetches) and return its counters. */
function dmaCounters(tag: string, build: (path: string, len: number) => number[]): Record<string, number> {
  const path = "/clip.bin";
  const payload = new Uint8Array(8192).fill(0x55);
  const s0 = bootSession();
  const sdRoot = s0.backend.configDir() + `/rp-corebytes-bus-${tag}-card`;
  expect(s0.backend.writeFile(sdRoot + path, payload)).toBeTruthy();
  const { s, id } = bootWith(chrRamRom(build(path, payload.length)), `rp-corebytes-bus-${tag}.nes`, sdRoot);
  s.audio.renderAudio(100);
  // The ROM got through its wait loop and the DMA itself worked.
  expect(Array.from(s.backend.drainCoreBytes(id))).toEqual([0x00, 0xa5]);
  const counters = s.backend.getCoreCounters(id);
  s.project.systems.removeSystem(id);
  s.backend.deleteFile(sdRoot + path);
  return counters;
}

test("a DMC fetching while a DMA runs is counted", () => {
  const c = dmaCounters("dmc-live", (path, len) => dmaProgram(path, PI_CHR_RAM, len, START_DMC));
  expect(c["n8.dmcFetchesDuringDma"]).toBeGreaterThan(0);
});

test("a DMC stopped across the DMA is not counted", () => {
  const c = dmaCounters("dmc-stopped", (path, len) => dmaProgram(path, PI_CHR_RAM, len, [...START_DMC, ...STOP_DMC]));
  expect(c["n8.dmcFetchesDuringDma"]).toEqual(0);
});

test("a wait loop in PRG reads cartridge space during the DMA, and one in RAM does not", () => {
  const inPrg = dmaCounters("wait-prg", (path, len) => dmaProgram(path, PI_CHR_RAM, len));
  expect(inPrg["n8.cartReadsDuringDma"]).toBeGreaterThan(0);
  // The arm, the exec write and the wait all run from RAM, so not one instruction is fetched from PRG between the exec
  // and the loop's exit.
  const ramRoutine = [...armMstat(MSTAT_MCU_PEND), ...pushByte(0x00), ...WAIT_FOR_MCU, 0x60 /* RTS */];
  const inRam = dmaCounters("wait-ram", (path, len) => dmaProgram(path, PI_CHR_RAM, len, [], runFromRam(ramRoutine)));
  expect(inRam["n8.cartReadsDuringDma"]).toEqual(0);
  expect(inRam["n8.dmcFetchesDuringDma"]).toEqual(0);
});
```

  (`pushByte`, `MSTAT_MCU_PEND` and `CMD_F_FOPN` are the file's; if a name differs, use the file's.)
- [ ] **Run them, see them fail**: `node scripts/cmake-build.js retroplug-mesen-test` fails to compile
  (`cartReadHook`, `busCounters`); `mesen_cli nes-core-bytes` fails (`getCoreCounters(...)["n8..."]` undefined).
- [ ] **The core's hook** (`NesMemoryManager.h`): after `class NesConsole;` (:14):

```cpp
// RetroPlug: see NesMemoryManager::SetCartReadHook.
using CartReadHook = uint8_t (*)(void* ctx, uint16_t addr, uint8_t value, bool isDmcFetch, bool isDma);
```

  after `BaseMapper* _mapper = nullptr;` (:26):

```cpp
	// RetroPlug: an optional observer of cartridge-space reads ($4020-$FFFF), installed by the host. It sees
	// the value the mapper answered and may replace it; `isDmcFetch` marks the APU DMC sample fetch. Null by default
	// (one branch per read). The host owns what the hook means; Mesen knows nothing of it.
	CartReadHook _cartReadHook = nullptr;
	void* _cartReadHookCtx = nullptr;
```

  after `uint8_t* GetInternalRam();` (:55):

```cpp
	// RetroPlug: install (or clear, with null) the cartridge-space read observer.
	void SetCartReadHook(CartReadHook hook, void* ctx) { _cartReadHook = hook; _cartReadHookCtx = ctx; }
```

  `NesMemoryManager.cpp`: after `#include "NES/NesConsole.h"`,
  `#include "NES/NesCpu.h" // RetroPlug: the cart read hook asks the CPU whether a DMA read is the DMC's`, and in
  `Read`, right after `uint8_t value = _ramReadHandlers[addr]->ReadRam(addr);`:

```cpp
	if(_cartReadHook && addr >= 0x4020) {
		// RetroPlug: host observer of cartridge-space reads; may replace the value (see SetCartReadHook)
		bool isDma = operationType == MemoryOperationType::DmaRead;
		value = _cartReadHook(_cartReadHookCtx, addr, value, isDma && _console->GetCpu()->IsDmcDma(), isDma);
	}
```

- [ ] **The FIFO** (`NesEverdriveFifo.hpp`): after `uint64_t _dmaDoneAtCycle = 0;` (:340):

```cpp
		// The window the MCU holds the cartridge bus, as a cycle deadline the emulation thread reads WITHOUT the mutex
		// (a hook on every cartridge read cannot take it): 0 = closed. Open from the exec until _dmaDoneAtCycle, so a DMA
		// with no clock source (an instant one) opens none.
		std::atomic<uint64_t> _dmaBusHeldUntil{0};
		std::atomic<uint64_t> _dmcFetchesDuringDma{0};
		std::atomic<uint64_t> _cartReadsDuringDma{0};
```

  `clearDmaHandshake()` ends with `_dmaBusHeldUntil = 0;`; in the exec, after `_dmaDoneAtCycle = _cartCycles() + ...;`
  (:1287-1288), `_dmaBusHeldUntil = _dmaDoneAtCycle;`; in `retireDmaIfElapsed`, after `_dmaDoneAtCycle = 0;`,
  `_dmaBusHeldUntil = 0;`. And, as public members after `stats()`:

```cpp
		// The bus counters, lock-free (getCoreCounters reads them on the control thread while a block runs).
		struct BusCounters {
			uint64_t dmcFetchesDuringDma = 0;  // DMC sample fetches from cartridge space inside a DMA window (answered $00)
			uint64_t cartReadsDuringDma  = 0;  // CPU reads from cartridge space inside a DMA window (counted, not corrupted)
		};
		BusCounters busCounters() const {
			return BusCounters{ _dmcFetchesDuringDma.load(std::memory_order_relaxed),
				_cartReadsDuringDma.load(std::memory_order_relaxed) };
		}

		// RetroPlug: the cartridge-bus read observer (NesMemoryManager::SetCartReadHook). While a modelled
		// CMD_F_FRD_MEM transfer is in flight the MCU holds the cartridge's memory controller, so on a real N8 Pro a read
		// of cartridge space fails. Measured on a PAL console: the APU's DMC sample fetches, which read PRG at
		// $C000-$FFFF, return garbage, and a free-running DMC tone is damaged in proportion to the DMA rate; a stopped DMC
		// is clean.
		//  - A DMC fetch inside the window is answered $00 and COUNTED. $00 is an ASSUMPTION: the real value is
		//    unmeasured. The count is the reliable part.
		//  - An ordinary CPU read from cartridge space ($4020-$FFFF, not $40F0/$40F1/$40FF) inside the window is
		//    COUNTED and answered truthfully. It would fail on hardware too, but a test that waits on $40FF from a loop
		//    in PRG ROM must keep working, so it is an invariant to assert, not a corruption.
		// Other DMA reads (OAM DMA, the halt dummy read) are neither.
		static uint8_t cartReadHook(void* self, uint16_t addr, uint8_t value, bool isDmcFetch, bool isDma) {
			return static_cast<NesEverdriveFifo*>(self)->onCartRead(addr, value, isDmcFetch, isDma);
		}

		uint8_t onCartRead(uint16_t addr, uint8_t value, bool isDmcFetch, bool isDma) {
			const uint64_t until = _dmaBusHeldUntil.load(std::memory_order_relaxed);
			if (until == 0 || !_cartCycles || _cartCycles() >= until) return value;
			if (isDmcFetch) {
				_dmcFetchesDuringDma.fetch_add(1, std::memory_order_relaxed);
				return 0x00;
			}
			if (!isDma && addr != 0x40F0 && addr != 0x40F1 && addr != REG_MSTAT)
				_cartReadsDuringDma.fetch_add(1, std::memory_order_relaxed);
			return value;
		}
```

- [ ] **The role installs and clears it** (`NesN8FifoRole`): a member `NesMemoryManager* memMgr_ = nullptr;`; in
  `onAttach`, right after `memMgr->RegisterIODevice(&fifo_);`:

```cpp
    // RetroPlug: let the FIFO see cartridge-space reads, to model the MCU holding the bus during a DMA. Cleared in the
    // destructor, before the FIFO it points at goes.
    memMgr->SetCartReadHook(&rp::NesEverdriveFifo::cartReadHook, &fifo_);
    memMgr_ = memMgr;
```

  and the destructor (declared in the header, defined in the `.cpp`) does `if (memMgr_) memMgr_->SetCartReadHook(
  nullptr, nullptr);`. (`MesenNesSystem::onDeactivate` resets the role before the emulator, :293-300, so the memory
  manager is still alive there; say so in a comment.) A `busCounters()` pass-through beside `fifoStats()`.
- [ ] **The counters** (`MesenNesSystem`): `void coreCountersInto(rp::Sink<CoreCounter> out) const override;` beside
  `coreTransportStats` in the header, and after `coreTransportStats` in the `.cpp`:

```cpp
void MesenNesSystem::coreCountersInto(rp::Sink<CoreCounter> out) const {
    if (!n8Role_) return;
    const auto bus = n8Role_->busCounters();
    out(CoreCounter{"n8.dmcFetchesDuringDma", bus.dmcFetchesDuringDma});
    out(CoreCounter{"n8.cartReadsDuringDma", bus.cartReadsDuringDma});
}
```

- [ ] **Run the tests**: `build/bin/retroplug-mesen-test "[fifo]"` PASS; `mesen_cli nes-core-bytes` PASS; the whole of
  `build/bin/retroplug-mesen-test` and `mesen_cli` PASS with the baseline's skips; Mesen's parity, unchanged:
  `(cd packages/mesen && RETROPLUG_DETERMINISTIC=1 RP_PARITY_REQUIRE_TARGET=1 ../../build/bin/retroplug-cli --pack
  ../../build/packs/mesen/0.2.0 test test/parity --fail-on-skip --allow-skip gba=2)` PASS (no NES golden moves: no
  golden's cart runs an `F_FRD_MEM`).
- [ ] **The hook's cost**: every NES attaches the role, so every cartridge read now pays the hook's call. Before
  editing anything in this task, write `.superpowers/n8sd/bench-nes.ts`:

```ts
// The NES's render time, best of three: Task 6's before/after of the cart read hook.
import { bootSession } from "retroplug-cli";
const s = bootSession();
const id = s.project.systems.addSystem(s.backend.configDir() + "/../../packages/mesen/test/roms/bliptoaster.nes");
if (id == null) throw new Error("no NES");
let best = Infinity;
for (let i = 0; i < 3; ++i) {
  const t0 = Date.now();
  s.audio.renderAudio(30000);
  best = Math.min(best, Date.now() - t0);
}
console.log(`nes render 30 s: best ${best} ms`);
s.project.systems.removeSystem(id);
```

  (pass the ROM's absolute path if `configDir()` is not under the repo: `packages/mesen/test/roms/bliptoaster.nes`),
  run it with `build/bin/retroplug-cli --pack build/packs/mesen/0.2.0 run .superpowers/n8sd/bench-nes.ts` on the
  pack built before this task's edits and again after, and quote both lines. If the after is more than 1% slower, the
  FIFO installs the hook only while a transfer is in flight (the role hands the FIFO a switch it calls at the exec and
  at the retire, both on the emulation thread) instead of at attach, and the bench is run a third time.
- [ ] **Commit** (in `$M`): `a modelled F_FRD_MEM transfer holds the cartridge bus; its counters through
  coreCountersInto`.

### Task 7: the emulated card's folder (Mesen, Sonnet)

**Files:**
- Modify: `$M/native/src/system/mesen/roles/NesN8FifoRole.hpp` (beside `setSdRoot`, :47)
- Modify: `$M/native/src/system/mesen/MesenNesSystem.hpp` (beside `memory()`/`rom()`, :100-102) and `.cpp`
- Create: `$M/native/test/NesStorage.test.cpp`; modify `$M/native/CMakeLists.txt` (the test's sources, :92-125)

- [ ] **Write the failing test** `NesStorage.test.cpp`, built as `NesTeardown.test.cpp:50-56` builds its core:

```cpp
// The NES's emulated SD card as a storage (RetroPlug's docs/n8-sd-card-dma-design.md section 4.2): the core reports
// the folder its N8 FIFO's card maps to, and the engine serves rp.system.storage/1 over it.
//
// Run via `build/bin/retroplug-mesen-test "[storage]"`.
#include <filesystem>
#include <catch2/catch_test_macros.hpp>
#include "system/mesen/MesenNesSystem.hpp"
// <the includes and the readRom/kSampleRate helpers NesTeardown.test.cpp uses>

TEST_CASE("an NES reports its SD card's folder and label; a picked folder is the one reported", "[nes][storage]") {
    const std::filesystem::path picked = std::filesystem::temp_directory_path() / "rp-nes-storage-card";
    MesenNesConfig cfg;
    cfg.romPath = RP_BLIPTOASTER_ROM_PATH;
    cfg.sdRoot = picked.string();
    auto sys = std::make_unique<MesenNesSystem>(1, cfg, readRom());
    sys->onActivate(kSampleRate);
    CHECK(sys->storageRoot() == picked.string());
    CHECK(std::string(sys->storageLabel()) == "SD Card");

    MesenNesConfig scratch;
    scratch.romPath = RP_BLIPTOASTER_ROM_PATH;
    auto other = std::make_unique<MesenNesSystem>(2, scratch, readRom());
    other->onActivate(kSampleRate);
    CHECK_FALSE(other->storageRoot().empty());  // the per-process scratch card
    CHECK(other->storageRoot() != picked.string());
}
```

- [ ] **Run it, see it fail**: `node scripts/cmake-build.js retroplug-mesen-test && build/bin/retroplug-mesen-test
  "[storage]"`: FAIL (`storageRoot()` empty).
- [ ] **The role**: `std::filesystem::path cardRoot() { return fifo_.cardRoot(); }` beside `setSdRoot` (the FIFO's
  `cardRoot()`, :374-377, takes its mutex).
- [ ] **The system**:

```cpp
void MesenNesSystem::storageRootInto(rp::ByteSink out) const {
    if (!n8Role_) return;
    const std::u8string u = n8Role_->cardRoot().u8string();
    out(reinterpret_cast<const std::uint8_t*>(u.data()), u.size());
}
```

  and `const char* storageLabel() const override { return "SD Card"; }` in the header, beside `rom()`.
- [ ] **Run the tests**: `build/bin/retroplug-mesen-test "[storage]"` PASS; the whole `retroplug-mesen-test` PASS.
- [ ] **Commit** (in `$M`): `the NES's emulated SD card is its storage`.

### Task 8a: the SD card picker (Mesen, Sonnet)

The design's section 4.1. In `$M`.

**Files:**
- Modify: `$M/ts/ui/index.ts`
- Modify: `$M/test/cli/ui.test.ts`

- [ ] **Write the failing test** (`ui.test.ts`, at the end):

```ts
test("the SD card rows pick a folder for the NES's emulated card, and put the scratch card back", async () => {
  const { SD_CARD_MENU, sdRootOf } = await import("pack:mesen/ui");
  const calls: { id: number; kind: string; patch: unknown }[] = [];
  let browsed: { directory?: boolean; startDir?: string } | null = null;
  const host = {
    dialogs: { browse: async (opts: { directory?: boolean; startDir?: string }) => ((browsed = opts), "/cards/new") },
    systems: { setRoleConfig: (id: number, kind: string, patch: unknown) => void calls.push({ id, kind, patch }) },
  } as never;
  const sys = (sdRoot: string) =>
    ({ id: 7, platform: "nes", roles: [{ kind: "mesen", config: { sdRoot } }] }) as never;
  expect(sdRootOf(sys("/cards/a"))).toBe("/cards/a");

  const scratch = SD_CARD_MENU.build(host, sys(""), {} as never);
  expect(scratch.map((i: { id: string }) => i.id)).toEqual(["sys-nes-sdroot"]);
  expect(scratch[0].label).toBe("SD Card: Scratch");
  scratch[0].onSelect!();
  await Promise.resolve();
  await Promise.resolve();
  expect(browsed!.directory).toBe(true);
  expect(calls).toEqual([{ id: 7, kind: "mesen", patch: { sdRoot: "/cards/new" } }]);

  const picked = SD_CARD_MENU.build(host, sys("/cards/a"), {} as never);
  expect(picked.map((i: { id: string }) => i.id)).toEqual(["sys-nes-sdroot", "sys-nes-sdroot-clear"]);
  expect(picked[0].label).toBe("SD Card: /cards/a");
  picked[1].onSelect!();
  expect(calls[1]).toEqual({ id: 7, kind: "mesen", patch: { sdRoot: "" } });

  const gba = { id: 8, platform: "gba", roles: [{ kind: "mesen", config: {} }] } as never;
  expect(SD_CARD_MENU.build(host, gba, {} as never)).toEqual([]);
});
```

- [ ] **Run it, see it fail**: `mesen_cli ui`: FAIL (`SD_CARD_MENU` is undefined).
- [ ] **The rows** (`ts/ui/index.ts`), from the reference commit `31ba64825` with today's `MenuBuilder.build(host,
  sys, ctx)`: the header comment gains

```ts
//
// The NES SD card's folder is the one knob a row cannot hold (a path, picked through a dialog), so it is a builder at
// the system.settings placement instead, drawn right after the rows.
```

  the imports become

```ts
import type { SystemInfo } from "@retroplug/core/host";
import { shortenMiddle } from "@retroplug/core/path";
import { findRole } from "@retroplug/core/systemRoles";
import { defineUi, type MenuBuilder, type RoleRow, type UiHost } from "@retroplug/ui/contribution";
import { action, browseThen, type MenuItem } from "@retroplug/ui/menu";
import { REGION_VALUES } from "../enums";
```

  and the end of the file:

```ts
/** The longest path the SD Card row shows before it elides the middle: the row's label fits the menu's width at the
 *  default window size with the prefix. */
const SD_LABEL_MAX = 38;

/** The folder the emulated N8's SD card maps to, as the mesen role holds it ("" = the per-process scratch card). */
export function sdRootOf(sys: SystemInfo): string {
  const root = findRole(sys.roles, "mesen")?.config.sdRoot;
  return typeof root === "string" ? root : "";
}

/** The NES's SD card rows: the folder the card maps to, picked with the host's folder dialog, and a row that puts it
 *  back on the scratch card. `sdRoot` is construct-time, so a pick rebuilds the system (setRoleConfig does), carrying
 *  the battery: a ROM that reads its card at boot reads the new one. A builder rather than a row because a row is a
 *  cycler over fixed values, and this one is a path. */
export function sdCardRows(host: UiHost, sys: SystemInfo): MenuItem[] {
  const root = sdRootOf(sys);
  const prefix = "SD Card: ";
  const shown = root ? shortenMiddle(root, SD_LABEL_MAX - prefix.length) : "Scratch";
  const pick: MenuItem = {
    ...action("sys-nes-sdroot", `${prefix}${shown}`, () =>
      browseThen(host, { title: "SD Card Folder", patterns: [], directory: true, startDir: root }, (path) =>
        host.systems.setRoleConfig(sys.id, "mesen", { sdRoot: path }),
      ),
    ),
    keepOpen: true,
  };
  if (!root) return [pick];
  const clear = action("sys-nes-sdroot-clear", "Use Scratch SD Card", () =>
    host.systems.setRoleConfig(sys.id, "mesen", { sdRoot: "" }),
  );
  return [pick, { ...clear, keepOpen: true }];
}

export const SD_CARD_MENU: MenuBuilder = {
  placement: "system.settings",
  build: (host, sys) => (sys !== null && sys.platform === "nes" ? sdCardRows(host, sys) : []),
};

export default defineUi({ rows: MESEN_ROWS, menus: [SD_CARD_MENU] });
```

  (replacing the old `export default defineUi({ rows: MESEN_ROWS });`).
- [ ] **Run the tests**: `cmake --build build --target retroplug-mesen-pack -j"$(nproc)" && mesen_cli ui` PASS; the
  pack's typecheck (`packages/mesen/tools/ci.sh` runs it; or `pnpm exec tsc -p packages/mesen` if the repo's
  `tsconfig.json` builds it in-tree: read `$M/README.md`, "How it builds").
- [ ] **Commit** (in `$M`): `the NES's SD card folder is picked from the System submenu`.

### Task 8b: the settings placement is composed, and RetroPlug points at api-6 (RetroPlug, Sonnet)

**Files:**
- Modify: `packages/retroplug/ui/screens/menu/menuDefs.ts:470-474` (`systemChildren`)
- Modify: `packages/retroplug/test/menu/leaves.test.ts` (the NES case :71-101, and a new case)
- Modify: `packages/retroplug/test/menu/recorded-matrix.json` (by its update command only)
- Modify: `packages/ui/ts/contribution.ts:168-173` (the placement's doc comment)
- Commit: `packages/mesen` (the pointer, at `api-6`'s tip)

- [ ] **Write the failing tests** (`leaves.test.ts`): in "the System submenu shows NES core knobs ...", before its
  closing `});`:

```ts
  // The SD card is the mesen package's own row (a folder, which a cycler cannot hold): a NES has it, a GB does not.
  expect(findItem(nesSys, "sys-nes-sdroot")?.label).toBe("SD Card: Scratch");
  expect(findItem(gbSys, "sys-nes-sdroot")).toBe(undefined);
```

  and a new case after it:

```ts
test("SD Card picks the folder the NES's emulated N8 card maps to, and Use Scratch SD Card puts it back", async () => {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/g.nes", nesRom());
  stores.project.systems.addSystem("/roms/g.nes");
  // A construct-time edit rebuilds the system under a new id, so each read follows the one system there is.
  const current = () => stores.project.systems.view()[0].id;
  const menu = () => {
    const sys = stores.project.systems.view()[0];
    return submenuChildren(buildInstanceMenu({ ...ctxOf(stores), system: sys }).items, "inst-system");
  };
  expect(findItem(menu(), "sys-nes-sdroot-clear")).toBe(undefined); // nothing to clear on the scratch card

  be.queueBrowse("/cards/nesvj");
  const pick = findItem(menu(), "sys-nes-sdroot")!;
  expect(pick.keepOpen).toBe(true);
  pick.onSelect!();
  await flush();
  const opts = be.fileBrowserCalls[be.fileBrowserCalls.length - 1];
  expect(opts.directory).toBe(true);
  // sdRoot is construct-time, so the pick rebuilds the system with the card in its settings.
  expect(be.bootOf(current())!.settings.sdRoot).toBe("/cards/nesvj");
  expect(findItem(menu(), "sys-nes-sdroot")?.label).toBe("SD Card: /cards/nesvj");

  findItem(menu(), "sys-nes-sdroot-clear")!.onSelect!();
  expect(be.bootOf(current())!.settings.sdRoot).toBe("");
  expect(findItem(menu(), "sys-nes-sdroot")?.label).toBe("SD Card: Scratch");
});
```

- [ ] **Run them, see them fail**: `pnpm test menu/leaves`: FAIL (`sys-nes-sdroot` undefined: the placement is never
  composed).
- [ ] **Compose it** (`menuDefs.ts`, `systemChildren`), right after the `...roleRowItems(...)` spread:

```ts
    // Then the rows a package builds itself, where a cycler cannot say it (a folder picked through a dialog: the NES
    // SD card).
    ...menuPlacement("system.settings", hostOf(ctx), sys, buildContext(ctx)),
```

  and `contribution.ts`'s placement comment (:168-173) gains: `A builder at "system.settings" is drawn right after
  the rows, for rows a cycler cannot hold.`
- [ ] **Re-record the NES cases** of the recorded matrix (a deliberate change: the NES System submenu gains its SD
  row): run `pnpm test menu/recorded-trees`, read which cases fail, check each failure is only the new
  `sys-nes-sdroot` row, then `RP_MENU_MATRIX_UPDATE=<those cases> pnpm test menu/recorded-trees` and
  `pnpm test menu/recorded-trees` again: PASS. Quote the case list and the diff's size in the report.
- [ ] **The pointer**: `git -C packages/mesen log --oneline -4` shows Tasks 5, 6, 7 and 8a on `api-6`; stage
  `packages/mesen` with the rest.
- [ ] **Run the tests**: `pnpm test` PASS (the whole mock tier).
- [ ] **Commit**: `menu: the system.settings placement is composed, and Mesen's api-6 branch picks the SD card`.

### Task 9: side views (RetroPlug, Sonnet)

The design's section 4.3. Reference: `667c0e978` (its `gridCells`, `SideViews.tsx` and the `App`/`SystemGrid` edits,
quoted or described below); its `openFor` is kept, its generator-side checks now belong to the live registry.

**Files:**
- Modify: `packages/ui/ts/contribution.ts:109-130,316-319`
- Modify: `packages/retroplug/ui/contributions/uiRegistries.ts:147-184`
- Modify: `packages/retroplug/ui/host/viewContributions.ts`
- Modify: `packages/retroplug/ui/views/viewSession.ts:84-104`, `packages/retroplug/ui/views/PixelView.tsx:29,61`
- Create: `packages/retroplug/ui/views/SideViews.tsx`
- Modify: `packages/retroplug/ui/screens/grid/layout.ts` (append), `SystemGrid.tsx`, `packages/retroplug/ui/App.tsx`
  (:207-209, :278, :300-306)
- Modify: `packages/retroplug/test/packages/packages-generator.test.ts:237-243,283-288`,
  `packages/retroplug/test/packages/run-generator.mjs:41-43,774-787`
- Create: `packages/retroplug/test/ui/grid-cells.test.ts`

- [ ] **Write the failing tests**, `packages/retroplug/test/ui/grid-cells.test.ts`:

```ts
// The grid's cells: each system's tile, then the side views open beside it (docs/n8-sd-card-dma-design.md section
// 4.3). Every size and hit test is over the cells, so a side panel takes a place in the layout as a system does.
import { test, expect } from "@retroplug/testing";
import { gridCells, hitTestTile, gridContentSize, SystemLayout } from "../../ui/screens/grid/layout";

const AUTO = SystemLayout.Auto;

test("no side view open: one cell per system, in slot order", () => {
  const cells = gridCells(["a", "b"], () => []);
  expect(cells.map((c) => `${c.kind}:${c.system}:${c.index}`)).toEqual(["system:a:0", "system:b:1"]);
});

test("a side view open beside a system sits right after its tile, keyed by the system's index", () => {
  const cells = gridCells(["a", "b"], (s) => (s === "a" ? ["files"] : []));
  expect(cells.map((c) => (c.kind === "side" ? `side:${c.view}:${c.index}` : `system:${c.system}`))).toEqual([
    "system:a",
    "side:files:0",
    "system:b",
  ]);
  const two = gridCells(["a"], () => ["x", "y"]);
  expect(two.map((c) => c.kind)).toEqual(["system", "side", "side"]);
});

test("one system and its side panel lay out as two cells side by side, and each half hits its own cell", () => {
  const cells = gridCells(["a"], () => ["files"]);
  // count 2 -> 2x1; zoom 2 -> each cell 320x288, the grid 640x288.
  const size = gridContentSize(cells.length, AUTO, 2);
  expect(size.width).toBe(640);
  expect(size.height).toBe(288);
  const win = { width: 640, height: 288 };
  expect(hitTestTile(10, 10, cells.length, AUTO, 2, 2, win)).toBe(0);
  expect(hitTestTile(330, 10, cells.length, AUTO, 2, 2, win)).toBe(1);
});
```

  and in `packages-generator.test.ts`, the placement refusal (:237-243) expects `... (the placements are window, tile,
  side)`, the window-visible refusal (:283-288) expects `... which only a tile view has` unchanged, and a new mode
  `views-side-no-openfor` (its `run-generator.mjs` fixture: a views module declaring `{ id: "nope", label: "Nope",
  placement: "side", body: { kind: "readout", open: () => null } }`, a body the earlier checks pass, as
  `views-window-visible`'s is) expects
  `the package <pkg> declares the side view nope with no openFor, which says the systems it is open beside`. Mirror
  how `views-window-visible` is declared in both files (`run-generator.mjs:41-43` lists the modes, :774-787 builds
  one).
- [ ] **Run them, see them fail**: `pnpm test ui/grid-cells` (no `gridCells`); `pnpm test packages/packages-generator`
  (the messages).
- [ ] **The contract** (`contribution.ts`), after `TileView`:

```ts
/** A view in a grid cell of its own, right after the tile of each system it is open beside (the shell's Files). */
export interface SideView extends ViewBase {
  readonly placement: "side";
  /** The systems it is open beside, by the id each had when it was opened (the shell follows each through a rebuild,
   *  systems.currentId); a closed one takes no cell and opens no session. */
  readonly openFor: Readable<readonly number[]>;
}
```

  `export type ViewDef = WindowView | TileView | SideView;`, and `ViewsContribution`'s doc (:316) says "the window,
  tile and side views it draws".
- [ ] **The registry's checks** (`uiRegistries.ts`): `viewPlacements` gains `"side"`; the refusal's list reads
  `(the placements are window, tile, side)`; after the visible check, for `view.placement === "side"`:

```ts
      if (view.placement === "side" && (view as { readonly openFor?: unknown }).openFor === undefined) {
        throw new Error(`the package ${pkg} declares the side view ${view.id} with no openFor, which says the ` +
          `systems it is open beside`);
      }
```

- [ ] **The session guards** (`viewSession.ts`): `viewShown` and `subscribeViewShown` keep their `placement !==
  "tile"` guard (a side view's openness is the grid's, not a flag); add, after them:

```ts
/** The ids a side view is open beside, as its `openFor` says now: [] when the read throws (reported once). */
export function sideOpenFor(view: SideView): readonly number[] {
  try {
    return view.openFor.get();
  } catch (e) {
    reportOnce(view, "openFor", `[views] ${view.id}'s openFor threw: ${String(e)}`);
    return [];
  }
}
/** Subscribe to a side view's openness. */
export function subscribeSideOpenFor(view: SideView, onChange: () => void): () => void {
  return view.openFor.subscribe(onChange);
}
```

  (`reportOnce(owner, tag, text)`, viewSession.ts:57-68; `SideView` joins the file's contribution import.)
  `PixelView.tsx`: `placement: "window" | "tile" | "side"`;
  a side cell draws as a tile does (its `unsupported` note is the window's only).
- [ ] **The list** (`viewContributions.ts`): `SIDE_VIEWS`, as `TILE_VIEWS` is, over `placement === "side"`, and
  `export function sideViews(): readonly { pkg: string; view: SideView }[] { return SIDE_VIEWS(); }`;
  `windowViewOrReport`'s report says `is a ${entry.view.placement} view, which opens no window`.
- [ ] **The cells** (`layout.ts`), appended:

```ts
/** One cell of the grid: a system's tile, or a side view's panel right after the tile of the system it is open
 *  beside. `index` is the system's index in slot order either way, which a tile's test ids and its focus are keyed
 *  by. */
export type GridCell<S, V> =
  | { readonly kind: "system"; readonly system: S; readonly index: number }
  | { readonly kind: "side"; readonly system: S; readonly index: number; readonly view: V };

/** The grid's cells in order: each system's tile, then the side views open beside it in the order `sidesFor` gives
 *  them. Every size and hit test is over these, so a panel takes a place in the layout exactly as a system does. */
export function gridCells<S, V>(systems: readonly S[], sidesFor: (system: S) => readonly V[]): GridCell<S, V>[] {
  const cells: GridCell<S, V>[] = [];
  systems.forEach((system, index) => {
    cells.push({ kind: "system", system, index });
    for (const view of sidesFor(system)) cells.push({ kind: "side", system, index, view });
  });
  return cells;
}
```

- [ ] **`SideViews.tsx`** (new): the reference's file (`git show 667c0e978:packages/retroplug/ui/views/SideViews.tsx`,
  80 lines) with these changes: `sideViews()` returns `{ pkg, view }` entries as today's `viewContributions` does;
  `useGridCells` reads `systems.currentId` through `useStores()` as the reference does; the doc comment names the
  shell's Files as the example; and `SideCell`'s outer `Box` takes `testId` from its caller.
- [ ] **The grid** (`SystemGrid.tsx`): `const cells = useGridCells(systems);`; `displayZoom` and `shapeFor` take
  `cells.length`; rows are sliced from `cells`; each cell is one `StableSlot` keyed `cell-${ri}-${ci}`, holding the
  tile exactly as today (the `Menu`, `PlaceholderTile` or `EmulatorTile` branch, keyed and test-id'd by the cell's
  `index` as today: `tile-${index}`, `placeholder-${index}`, `dim-${index}`) for a `system` cell, and for a `side`
  cell `<SideCell key={`side-${cell.view.id}-${cell.system.id}`} testId={`side-${cell.view.id}-${cell.index}`}
  view={cell.view} host={host} system={cell.system} width={tw} height={th} onFocus={() =>
  stores.project.systems.setFocus(cell.system.id)} />`. The `StableSlot` per position is what keeps LVGL's append-only
  children in order (AGENTS.md, "lv_binding_js ignores insertChildBefore").
- [ ] **The app** (`App.tsx`): `const cells = useGridCells(systems);` beside `systems`; the window fit (:207-209)
  uses `cells.length` (and its deps); the right-click (:278) and the drop (:300-306) hit-test `cells.length` and map
  the index through `cells[idx]`: a right-click on a side cell anchors its system's menu
  (`cells[idx].system.id`); a drop onto a side cell counts as no tile (`onTile` false) and falls back to the focused
  tile, as a drop between tiles does; the drop's `count` stays `systems.length` (a ROM replaces a system, never a
  panel). `ui/main.tsx`'s first size stays `systems`' count: every side view starts closed.
- [ ] **Run the tests**: `pnpm test ui/grid-cells` PASS; `pnpm test packages` PASS; `pnpm test` PASS;
  `pnpm test:ui` PASS (nothing opens a side view yet, so every UI case lays out as before).
- [ ] **Commit**: `ui: side views, a panel in a grid cell of its own beside its system's tile`.

### Task 10: one browse builder for the file picker and Files (RetroPlug, Sonnet)

**Files:**
- Create: `packages/retroplug/ui/screens/menu/browseTree.ts`
- Modify: `packages/retroplug/ui/screens/menu/fileBrowserMenu.ts`
- Create: `packages/retroplug/test/ui/browse-tree.test.ts`

- [ ] **Write the failing test** `packages/retroplug/test/ui/browse-tree.test.ts`:

```ts
// buildBrowseTree: the listing the in-app file picker and the Files view share (docs/n8-sd-card-dma-design.md section
// 4.4): folders first, then files, each by name ignoring case; ".." up from below the root; a folder navigates; each
// caller decides a file's row and what heads the list.
import { test, expect } from "@retroplug/testing";
import { ABSOLUTE, RELATIVE, buildBrowseTree, type BrowseEntry } from "../../ui/screens/menu/browseTree";

const entries: BrowseEntry[] = [
  { name: "b.raw", isDir: false, size: 2 },
  { name: "Zed", isDir: true },
  { name: "A.raw", isDir: false, size: 1 },
  { name: "alpha", isDir: true },
];

test("folders first, then files, each by name ignoring case; '..' below the root", () => {
  let went = "";
  const tree = buildBrowseTree({
    idPrefix: "t",
    title: "T",
    dir: "clips",
    paths: RELATIVE,
    entries,
    onNavigate: (d) => (went = d),
    fileRow: (e, path) => ({ id: `t-f-${e.name}`, label: e.name, kind: "action", onSelect: () => (went = path) }),
    empty: "(empty)",
  });
  expect(tree.items.map((i) => i.id)).toEqual(["t-up", "t-d-alpha", "t-d-Zed", "t-f-A.raw", "t-f-b.raw"]);
  tree.items[0].onSelect!();
  expect(went).toBe("");
  tree.items[1].onSelect!();
  expect(went).toBe("clips/alpha");
  tree.items[3].onSelect!();
  expect(went).toBe("clips/A.raw");
});

test("the root has no '..', a filtered-out file has no row, and an empty list says so", () => {
  const tree = buildBrowseTree({
    idPrefix: "t", title: "T", dir: "", paths: RELATIVE, entries,
    onNavigate: () => {}, fileRow: () => null, empty: "(empty)",
  });
  expect(tree.items.map((i) => i.id)).toEqual(["t-d-alpha", "t-d-Zed"]);
  const none = buildBrowseTree({
    idPrefix: "t", title: "T", dir: "", paths: RELATIVE, entries: [],
    onNavigate: () => {}, fileRow: () => null, empty: "(empty)",
  });
  expect(none.items.map((i) => i.label)).toEqual(["(empty)"]);
});

test("the absolute paths the file picker uses join and climb as before", () => {
  expect(ABSOLUTE.join("/", "a")).toBe("/a");
  expect(ABSOLUTE.join("/roms/", "sub/")).toBe("/roms/sub");
  expect(ABSOLUTE.parent("/roms/sub")).toBe("/roms");
  expect(ABSOLUTE.parent("/roms")).toBe("/");
  expect(ABSOLUTE.isRoot("/")).toBe(true);
  expect(RELATIVE.join("", "a")).toBe("a");
  expect(RELATIVE.join("a", "b")).toBe("a/b");
  expect(RELATIVE.parent("a/b")).toBe("a");
  expect(RELATIVE.parent("a")).toBe("");
  expect(RELATIVE.isRoot("")).toBe(true);
});
```
- [ ] **Run it, see it fail**: `pnpm test ui/browse-tree`: FAIL (no module).
- [ ] **`browseTree.ts`**:

```ts
// The listing of one folder as a MenuTree: what the in-app file picker (fileBrowserMenu.ts) and the Files side view
// (views/files) share. Folders first, then files, each by name ignoring case; ".." goes up from below the root; a
// folder's row navigates; each caller says what a file's row is (a pick, a submenu of actions, or none, for a file
// its patterns leave out) and what heads the list (the picker's "[Choose this folder]", Files' actions).
import { button, infoRow, type MenuItem, type MenuTree } from "@retroplug/ui/menu";

export interface BrowseEntry {
  name: string;
  isDir: boolean;
  size?: number;
}

/** How a caller's paths join and climb: absolute host paths ("/" the root) or a storage's relative ones ("" the
 *  root). */
export interface PathKit {
  join(dir: string, name: string): string;
  parent(dir: string): string;
  isRoot(dir: string): boolean;
}

export const ABSOLUTE: PathKit = {
  join: (dir, name) => {
    const clean = name.endsWith("/") ? name.slice(0, -1) : name;
    return dir === "/" ? "/" + clean : dir.replace(/\/+$/, "") + "/" + clean;
  },
  parent: (dir) => {
    const norm = dir.replace(/\/+$/, "");
    const i = norm.lastIndexOf("/");
    return i <= 0 ? "/" : norm.slice(0, i);
  },
  isRoot: (dir) => dir === "/",
};

export const RELATIVE: PathKit = {
  join: (dir, name) => (dir ? `${dir}/${name}` : name),
  parent: (dir) => {
    const i = dir.lastIndexOf("/");
    return i < 0 ? "" : dir.slice(0, i);
  },
  isRoot: (dir) => dir === "",
};

export interface BrowseTreeSpec {
  /** The ids' prefix: "fb" for the picker (its ids are pinned by its tests), "files" for the Files view. */
  idPrefix: string;
  title: string;
  dir: string;
  paths: PathKit;
  entries: readonly BrowseEntry[];
  /** Rows above the listing. */
  head?: MenuItem[];
  onNavigate(dir: string): void;
  /** A file's row, or null to leave the file out. */
  fileRow(entry: BrowseEntry, path: string): MenuItem | null;
  /** The row when nothing is listed; null for none. */
  empty: string | null;
}

/** Folders first, then files, each by name ignoring case (ties by the exact name, so the order is total). */
export function sortEntries(entries: readonly BrowseEntry[]): BrowseEntry[] {
  const key = (e: BrowseEntry) => e.name.toLowerCase();
  return [...entries].sort((a, b) =>
    a.isDir !== b.isDir ? (a.isDir ? -1 : 1) : key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a.name < b.name ? -1 : 1,
  );
}

export function buildBrowseTree(spec: BrowseTreeSpec): MenuTree {
  const p = spec.idPrefix;
  const items: MenuItem[] = [...(spec.head ?? [])];
  if (!spec.paths.isRoot(spec.dir)) {
    items.push(button(`${p}-up`, "..", () => spec.onNavigate(spec.paths.parent(spec.dir))));
  }
  let listed = 0;
  for (const e of sortEntries(spec.entries)) {
    const path = spec.paths.join(spec.dir, e.name);
    if (e.isDir) {
      items.push(button(`${p}-d-${e.name}`, `${e.name}/`, () => spec.onNavigate(path)));
      ++listed;
      continue;
    }
    const row = spec.fileRow(e, path);
    if (row) {
      items.push(row);
      ++listed;
    }
  }
  if (listed === 0 && spec.empty !== null) items.push(infoRow(`${p}-empty`, spec.empty));
  return { title: spec.title, items };
}
```

- [ ] **The picker on it** (`fileBrowserMenu.ts`): `buildFileBrowserMenu` keeps its signature and its ids
  (`fb-choose-dir`, `fb-sep-dir`, `fb-saveas`, `fb-sep-save`, `fb-up`, `fb-d-<name>`, `fb-f-<name>`, `fb-empty`, the
  title `${opts.title}: ${dir}`) and becomes: the head rows it builds today (the folder pick and its separator, the
  save prompt and its separator), then `buildBrowseTree({ idPrefix: "fb", title, dir, paths: ABSOLUTE, entries:
  listDir(dir).map((e) => ({ name: e.endsWith("/") ? e.slice(0, -1) : e, isDir: e.endsWith("/") })), head, onNavigate:
  h.navigate, fileRow: (e, path) => opts.directory || !matchesPatterns(e.name, opts.patterns) ? null :
  button(`fb-f-${e.name}`, e.name, () => h.pick(path)), empty: opts.directory ? null : opts.saving ? "(empty)" :
  "(no matching files)" })`. Its local `joinPath`/`parentDir` go (the save prompt uses `ABSOLUTE.join`).
- [ ] **Run the tests**: `pnpm test ui/browse-tree` PASS; `pnpm test fileBrowser` PASS (the picker's four cases,
  unchanged); `pnpm test` PASS.
- [ ] **Commit**: `ui: one browse builder for the file picker and the Files view`.

### Task 11: Files (RetroPlug, Sonnet)

The design's section 4.4, with the Decisions' input focus.

**Files:**
- Modify: `packages/retroplug/ui/screens/menu/Menu.tsx:104-112` and its bus handlers
- Create: `packages/retroplug/ui/views/files/filesState.ts`, `filesTree.ts`, `FilesView.tsx`, `filesView.ts`
- Modify: `packages/retroplug/ui/host/viewContributions.ts` (`sideViews()` appends the Files view)
- Modify: `packages/retroplug/ui/screens/menu/menuDefs.ts` (`systemChildren` and the System submenu's `onOpen`),
  `packages/retroplug/ui/App.tsx`
- Create: `packages/retroplug/test/ui/files-tree.test.ts`, `packages/retroplug/test/ui/files-state.test.ts`
- Modify: `packages/retroplug/test/menu/leaves.test.ts` (a case for the row)

The shell's `ui/` imports only `UI_IMPORTS`' modules from outside the shell (`scripts/lib/contracts.mjs:59-69`): the
storage types come from `../../../src/capability` (Task 3's re-export), and a file name is taken with a local
`path.slice(path.lastIndexOf("/") + 1)`, not `@retroplug/core/path`. `pnpm check:boundaries` is this task's check.

- [ ] **Write the failing test** `packages/retroplug/test/ui/files-tree.test.ts`:

```ts
// The Files view's tree (docs/n8-sd-card-dma-design.md section 4.4): built from what the view knows (the storages, the
// one chosen, the folder, its listing, a job's status), every action a handler the view supplies. Pure, so every row
// is checked here; test-ui/files.test.ts drives the real thing.
import { test, expect } from "@retroplug/testing";
import { buildFilesTree, type FilesModel, type FilesHandlers } from "../../ui/views/files/filesTree";

const card = { nodeId: "sys-1", label: "SD Card", free: 2048, hostPath: "/cards/a" };
const real = { nodeId: "cart-1", label: "N8 SD Card", free: null, hostPath: null };

function handlers(log: string[]): FilesHandlers {
  return {
    chooseStorage: (i) => log.push(`storage ${i}`),
    backToStorages: () => log.push("storages"),
    navigate: (d) => log.push(`cd ${d}`),
    addFile: () => log.push("add"),
    mkdir: (name) => (log.push(`mkdir ${name}`), null),
    refresh: () => log.push("refresh"),
    openInFileManager: () => log.push("open"),
    copyOut: (path) => log.push(`copy ${path}`),
    remove: (path) => log.push(`rm ${path}`),
    close: () => log.push("close"),
  };
}
const ids = (m: FilesModel, log: string[] = []) => buildFilesTree(m, handlers(log)).items.map((i) => i.id);

test("while the storages load, and when there are none", () => {
  expect(ids({ storages: null, storage: null, dir: "", entries: null, status: "", busy: false })).toEqual([
    "files-loading",
    "files-close",
  ]);
  expect(ids({ storages: [], storage: null, dir: "", entries: null, status: "", busy: false })).toEqual([
    "files-none",
    "files-close",
  ]);
});

test("two storages start at a row per storage", () => {
  const log: string[] = [];
  const tree = buildFilesTree({ storages: [card, real], storage: null, dir: "", entries: null, status: "",
    busy: false }, handlers(log));
  expect(tree.items.map((i) => i.label)).toEqual(["SD Card", "N8 SD Card", "Close Files"]);
  tree.items[1].onSelect!();
  expect(log).toEqual(["storage 1"]);
});

test("a host folder's root: the actions, the free space, then the listing", () => {
  const log: string[] = [];
  const tree = buildFilesTree({
    storages: [card], storage: 0, dir: "", status: "", busy: false,
    entries: [{ name: "clip.raw", size: 1536, isDir: false }, { name: "nesvj", size: 0, isDir: true }],
  }, handlers(log));
  expect(tree.title).toBe("Files: SD Card: /");
  expect(tree.items.map((i) => i.id)).toEqual([
    "files-add", "files-mkdir", "files-refresh", "files-open", "files-free", "files-close", "files-sep",
    "files-d-nesvj", "files-f-clip.raw",
  ]);
  const byId = (id: string) => tree.items.find((i) => i.id === id)!;
  expect(byId("files-free").label).toBe("Free: 2.0 KB");
  expect(byId("files-f-clip.raw").label).toBe("clip.raw  1.5 KB");
  const file = byId("files-f-clip.raw");
  expect(file.kind).toBe("submenu");
  expect(file.children!.map((c) => c.id)).toEqual(["files-copy-clip.raw", "files-del-clip.raw"]);
  expect(file.children!.map((c) => c.label)).toEqual(["Copy to Computer...", "Delete File"]);
  file.children![0].onSelect!();
  expect(file.children![1].prompt!.confirm).toBe(true);
  expect(file.children![1].prompt!.onConfirm("")).toBe(null);
  byId("files-d-nesvj").onSelect!();
  expect(log).toEqual(["copy clip.raw", "rm clip.raw", "cd nesvj"]);
});

test("a device's card has no Open in File Manager and no free space; a folder below the root can be deleted", () => {
  const log: string[] = [];
  const tree = buildFilesTree({ storages: [real], storage: 0, dir: "nesvj", entries: [], status: "Copying 42%",
    busy: true }, handlers(log));
  const got = tree.items.map((i) => i.id);
  expect(got.includes("files-open")).toBe(false);
  expect(got.includes("files-free")).toBe(false);
  expect(got.includes("files-rmdir")).toBe(true);
  expect(got.includes("files-up")).toBe(true);
  expect(tree.items.find((i) => i.id === "files-status")!.label).toBe("Copying 42%");
  // A job in flight greys every action, so a second one cannot start on the same storage.
  expect(tree.items.find((i) => i.id === "files-add")!.disabled).toBe(true);
  expect(tree.title).toBe("Files: N8 SD Card: /nesvj");
});

test("New Folder refuses an empty name or one with a slash, and makes a plain one", () => {
  const log: string[] = [];
  const tree = buildFilesTree({ storages: [card], storage: 0, dir: "", entries: [], status: "", busy: false },
    handlers(log));
  const mk = tree.items.find((i) => i.id === "files-mkdir")!;
  expect(mk.prompt!.onConfirm("")).toBe("Enter a folder name.");
  expect(mk.prompt!.onConfirm("a/b")).toBe("A folder name has no '/'.");
  expect(mk.prompt!.onConfirm(" clips ")).toBe(null);
  expect(log).toEqual(["mkdir clips"]);
});
```

- [ ] **Run it, see it fail**: `pnpm test ui/files-tree`: FAIL (no module).
- [ ] **`filesTree.ts`**:

```ts
// The Files view's tree: what it shows of a system's storages as a MenuTree, built on the shared browse builder
// (screens/menu/browseTree.ts). Pure: the view (FilesView.tsx) holds the model and supplies the handlers.
import type { StorageEntry, StorageRef } from "../../../src/capability";
import { button, infoRow, separator, submenu, type MenuItem, type MenuTree } from "@retroplug/ui/menu";
import { buildBrowseTree, RELATIVE } from "../../screens/menu/browseTree";

export interface FilesModel {
  storages: StorageRef[] | null; // null while storages() runs
  storage: number | null; // the one chosen; null shows the choice (two or more)
  dir: string; // card-relative, "" the root
  entries: StorageEntry[] | null; // null while the folder lists
  status: string; // a job's progress, or the last refusal or failure
  busy: boolean; // a job in flight on the chosen storage
}

export interface FilesHandlers {
  chooseStorage(index: number): void;
  backToStorages(): void;
  navigate(dir: string): void;
  addFile(): void;
  /** Make `name` in the current folder; an error text keeps the prompt open. */
  mkdir(name: string): string | null;
  refresh(): void;
  openInFileManager(): void;
  copyOut(path: string, entry: StorageEntry): void;
  remove(path: string): void;
  close(): void;
}

/** A byte count as the rows show it: "512 B", "1.5 KB", "3.2 MB", "1.1 GB". */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    ++u;
  }
  return `${v.toFixed(1)} ${units[u]}`;
}

function confirmRow(id: string, label: string, title: string, run: () => void): MenuItem {
  return {
    id,
    label,
    kind: "prompt",
    keepOpen: true,
    prompt: { title, hint: "Enter to delete  |  Esc to cancel", confirm: true, onConfirm: () => (run(), null) },
  };
}

export function buildFilesTree(m: FilesModel, h: FilesHandlers): MenuTree {
  const close = button("files-close", "Close Files", () => h.close());
  if (m.storages === null) {
    return { title: "Files", items: [infoRow("files-loading", "Looking for storage..."), close] };
  }
  if (m.storages.length === 0) {
    return { title: "Files", items: [infoRow("files-none", "No storage on this system"), close] };
  }
  if (m.storage === null) {
    const rows = m.storages.map((s, i) => button(`files-storage-${i}`, s.label, () => h.chooseStorage(i)));
    return { title: "Files", items: [...rows, close] };
  }
  const s = m.storages[m.storage];
  const disabled = m.busy;
  const head: MenuItem[] = [
    { ...button("files-add", "Add File...", () => h.addFile()), disabled },
    {
      id: "files-mkdir",
      label: "New Folder...",
      kind: "prompt",
      keepOpen: true,
      disabled,
      prompt: {
        title: "New folder name:",
        onConfirm: (v: string) => {
          const name = v.trim();
          if (!name) return "Enter a folder name.";
          if (name.includes("/")) return "A folder name has no '/'.";
          return h.mkdir(name);
        },
      },
    },
    { ...button("files-refresh", "Refresh", () => h.refresh()), disabled },
  ];
  if (s.hostPath) head.push(button("files-open", "Open in File Manager", () => h.openInFileManager()));
  if (s.free !== null) head.push(infoRow("files-free", `Free: ${formatBytes(s.free)}`));
  if (m.status) head.push(infoRow("files-status", m.status));
  if (!RELATIVE.isRoot(m.dir)) {
    head.push({ ...confirmRow("files-rmdir", "Delete This Folder", `Delete the folder ${m.dir}?`, () =>
      h.remove(m.dir)), disabled });
  }
  if (m.storages.length > 1) head.push(button("files-storages", "Other Storage...", () => h.backToStorages()));
  head.push(close, separator("files-sep"));
  if (m.entries === null) head.push(infoRow("files-listing", "Listing..."));
  const tree = buildBrowseTree({
    idPrefix: "files",
    title: `Files: ${s.label}: /${m.dir}`,
    dir: m.dir,
    paths: RELATIVE,
    entries: m.entries ?? [],
    head,
    onNavigate: (d) => h.navigate(d),
    fileRow: (e, path) =>
      submenu(`files-f-${e.name}`, `${e.name}  ${formatBytes(e.size ?? 0)}`, [
        {
          ...button(`files-copy-${e.name}`, "Copy to Computer...", () => h.copyOut(path, e as StorageEntry)),
          disabled,
        },
        { ...confirmRow(`files-del-${e.name}`, "Delete File", `Delete ${e.name}?`, () => h.remove(path)), disabled },
      ]),
    empty: m.entries === null ? null : "(empty)",
  });
  return tree;
}
```

  The head's order (the actions, then the free space, the status, the folder's delete, the storage switch, Close and
  the separator) is the one the test pins; `buildBrowseTree` puts `files-up` after the head. `submenu`, `button`,
  `infoRow` and `separator` are `@retroplug/ui/menu`'s (`menuItems.ts`).
- [ ] **`filesState.ts`**:

```ts
// The Files view's session state (docs/n8-sd-card-dma-design.md section 4.4): the systems it is open beside, by the id
// each had when it was opened (the grid follows each through a rebuild), and the one whose cell has the keyboard. A
// project does not reopen it.
import { createSignal } from "@retroplug/ui/menu";

export const filesOpen = createSignal<readonly number[]>([]);
/** The system id whose Files cell takes the keyboard, or null: while set, App keeps game input and its own key
 *  actions off, and the cell's Menu takes them (Menu's inputActive). */
export const filesFocus = createSignal<number | null>(null);

export function openFiles(id: number): void {
  if (!filesOpen.get().includes(id)) filesOpen.set([...filesOpen.get(), id]);
  filesFocus.set(id);
}

/** Close the Files cell beside system `id` (an id it may have been opened under is followed to it). */
export function closeFiles(id: number, currentId: (id: number) => number | null): void {
  const live = (open: number): number => currentId(open) ?? open;
  filesOpen.set(filesOpen.get().filter((open) => live(open) !== id));
  const focused = filesFocus.get();
  if (focused !== null && live(focused) === id) filesFocus.set(null);
}

/** Whether the focus names a live system whose cell is open: what App counts as held. A focus that names a gone
 *  system, or one whose cell closed without clearing it (a project dropped on the window), is stale. */
export function filesHeld(currentId: (id: number) => number | null): boolean {
  const focused = filesFocus.get();
  if (focused === null) return false;
  const now = currentId(focused);
  return now !== null && filesOpen.get().some((open) => currentId(open) === now);
}

/** Drop what names a gone system, and a focus that is no longer held. App runs it whenever the systems change. */
export function pruneFiles(currentId: (id: number) => number | null): void {
  const live = filesOpen.get().filter((open) => currentId(open) !== null);
  if (live.length !== filesOpen.get().length) filesOpen.set(live);
  if (filesFocus.get() !== null && !filesHeld(currentId)) filesFocus.set(null);
}

/** Which systems have a storage, as the System submenu last asked (`systems.storages`): the `Files...` row shows for
 *  one whose list is non-empty. A menu builds synchronously, so the submenu's onOpen asks and the menu rebuilds when an
 *  answer changes this (App subscribes). Keyed by the id asked for; a rebuilt system is asked again as its submenu
 *  opens. */
export const storagesKnown = createSignal<ReadonlyMap<number, number>>(new Map());

export function noteStorages(id: number, count: number): void {
  if (storagesKnown.get().get(id) === count) return;
  const next = new Map(storagesKnown.get());
  next.set(id, count);
  storagesKnown.set(next);
}

export function hasStorage(id: number): boolean {
  return (storagesKnown.get().get(id) ?? 0) > 0;
}
```

  and `packages/retroplug/test/ui/files-state.test.ts`:

```ts
// The Files view's session state: open and close per system across a rebuild, a stale focus pruned, the storage cache.
import { test, expect } from "@retroplug/testing";
import {
  closeFiles, filesFocus, filesHeld, filesOpen, hasStorage, noteStorages, openFiles, pruneFiles, storagesKnown,
} from "../../ui/views/files/filesState";

const reset = () => {
  filesOpen.set([]);
  filesFocus.set(null);
  storagesKnown.set(new Map());
};

test("open focuses; a rebuild is followed; close drops the cell and its focus", () => {
  reset();
  openFiles(3);
  expect(filesOpen.get()).toEqual([3]);
  expect(filesFocus.get()).toBe(3);
  const rebuilt = (id: number) => (id === 3 ? 7 : id); // system 3 was rebuilt as 7
  expect(filesHeld(rebuilt)).toBe(true);
  closeFiles(7, rebuilt);
  expect(filesOpen.get()).toEqual([]);
  expect(filesFocus.get()).toBe(null);
});

test("a focus whose system is gone, or whose cell closed, is pruned", () => {
  reset();
  openFiles(3);
  const gone = (_id: number) => null;
  expect(filesHeld(gone)).toBe(false);
  pruneFiles(gone);
  expect(filesOpen.get()).toEqual([]);
  expect(filesFocus.get()).toBe(null);
  filesFocus.set(4); // a focus with no open cell
  pruneFiles((id) => id);
  expect(filesFocus.get()).toBe(null);
});

test("the storage cache says which systems offer Files", () => {
  reset();
  expect(hasStorage(1)).toBe(false);
  noteStorages(1, 2);
  noteStorages(2, 0);
  expect(hasStorage(1)).toBe(true);
  expect(hasStorage(2)).toBe(false);
});
```

- [ ] **`Menu.tsx`**: `MenuProps` gains `/** Whether this menu takes keys and pad input (default true). A side cell's
  menu (Files) takes it only while its cell has focus, so it never steals the game's keys. */ inputActive?:
  boolean;`. With it false, every `useNativeEvent` handler for `"key"`, `"gamepad-button"` and `"gamepad-axis"`
  returns at once, and the focus group is not made the keyboard's; when it turns true the menu claims the group
  (`useFocusGroup`'s deps include `inputActive`, so its layout effect re-runs then: read
  `ui/lvgl/useFocusGroup.ts:31-55` and add the flag with the smaller change). The `"frame"` handler still runs, so the rows render. A prompt opened in
  an active menu keeps `setMenuModalActive` as today.
- [ ] **`FilesView.tsx`** (`reactView(FilesView)` is the body): props `{ host, systemId, width, height }`
  (`ViewComponentProps`). It:
  - keeps a `FilesModel` in state, reset when `systemId` changes;
  - on mount and on `systemId` change, `host.systems.storages(systemId)` into `storages`, choosing `storage: 0` when
    there is exactly one;
  - lists `dir` on a change of storage or folder, through `host.systems.capability(nodeId, "storage.list", { name:
    dir })` into `entries` (a refusal into `status`, `entries: []`);
  - re-lists about once a second while the chosen storage has a `hostPath` and neither a job nor a listing is in
    flight (`useFrameDivider` from `@retroplug/ui-react`'s `useFramePoll.ts`, every 60 frames, firing the async
    list; `useFrameSampled`'s sample is synchronous and cannot wait on one); a device's card is never polled;
  - runs each action as one job, `busy` while it runs, its progress (`onProgress`) shown as `Copying 42%` /
    `Writing 42%`, then a re-list; a refusal or failure's message goes to `status`:
    - `addFile`: `host.dialogs.browse({ title: "Add File", patterns: [] })`, then `host.files.readFile(path)`, then
      `storage.write` to `RELATIVE.join(dir, path.slice(path.lastIndexOf("/") + 1))` (a local slice: `ui/` may not
      import `@retroplug/core/path`);
    - `copyOut`: `host.dialogs.browse({ title: "Copy to Computer", patterns: [], saving: true, defaultName:
      entry.name })`, then `storage.read`, then `host.files.writeFile(dest, bytes)`;
    - `mkdir`: `storage.mkdir`; `remove`: `storage.delete` (then, for the folder it was in, `navigate` to its
      parent);
    - `openInFileManager`: the shell's `openPath(hostPath)` (`ui/host/openPath.ts`);
    - `close`: `closeFiles(systemId, host.systems.currentId)`;
  - renders `<Box onClick={() => filesFocus.set(systemId)} style={{ width, height }}><Menu width={width}
    height={height} zoom={Math.max(1, Math.round(width / 160))} tree={buildFilesTree(model, handlers)} onClose={() =>
    filesFocus.set(null)} inputActive={focused} /></Box>`, where `focused` is `filesFocus` (read through
    `useSyncExternalStore`) equal to `systemId` or to an id `host.systems.currentId` maps to it.
- [ ] **`filesView.ts`**: `export const FILES_VIEW: SideView = { id: "files", label: "Files", placement: "side",
  openFor: filesOpen, body: reactView(FilesView) };` and `viewContributions.ts`'s `sideViews()` returns the
  registry's side views followed by `{ pkg: "retroplug", view: FILES_VIEW }`.
- [ ] **The System row** (`menuDefs.ts`): the System submenu (`submenu("inst-system", "System", systemChildren(ctx,
  sys))`, :1535) gains an `onOpen` (its fourth argument, menuTree.ts:51-53) that, for a live system, runs
  `hostOf(ctx).systems.storages(sys.id).then((list) => noteStorages(sys.id, list.length))`; and `systemChildren`,
  after the `system.settings` placement, for a live system (not a placeholder) with `hasStorage(sys.id)`, adds
  `action("sys-files", "Files...", () => { openFiles(sys.id); <close the instance menu> })`, closing the menu the way
  an action row that leaves the menu does (`keepOpen` absent: read how `menuDefs` closes on select). The cell then has
  the keyboard. A leaves case (`leaves.test.ts`): with a mock system given a storage root (`storageRoots`, Task 3),
  opening the System submenu (its `onOpen`) and flushing shows `Files...`, and a system with none never does. The mock
  systems of the recorded matrix present no storage, so the matrix does not move; if `pnpm test menu/recorded-trees`
  fails, read why before anything else.
- [ ] **The app** (`App.tsx`):
  - `useSyncExternalStore` over `filesFocus`, `filesOpen` and `storagesKnown` (the last so the menu rebuilds when a
    storage answer arrives);
  - `const held = filesHeld((id) => stores.project.systems.currentId(id));`;
  - `playing` (:137) gains `&& !held`;
  - the key handler (:253) and the pad handler return before `runResolved` while `held` (Esc included: the cell's Menu
    takes it and clears the focus);
  - the effect that hands the keyboard group back to the tiles (:199-201) gains `&& !held` in its condition and
    `held` in its deps, so it never takes the group from a focused Files menu;
  - an effect on `systems` runs `pruneFiles(...)`, so a project dropped on the window or a removed system leaves no
    stale focus that would swallow every key;
  - opening the instance menu (`toggleMenuCore` and the right-click) sets `filesFocus` to null first.
- [ ] **Run the tests**: `pnpm test ui/files-tree` PASS; `pnpm test ui/files-state` PASS; `pnpm test menu` PASS;
  `pnpm test` PASS; `pnpm test:ui` PASS; `pnpm check:boundaries` PASS.
- [ ] **Commit**: `ui: Files, a side panel over a system's storages that browses and manages them`.

### Task 12: Files end to end on the NES (RetroPlug, Sonnet)

**Files:**
- Create: `packages/retroplug/test-ui/files.test.ts`
- Modify: `packages/retroplug/scripts/run-ui-tests.mjs:291-311` (`runOne`: stage BlipToaster)

- [ ] **Write the test** (the whole path at once, after Tasks 9 to 11; its first run is the proof):

```ts
// Files end to end on the headless display (docs/n8-sd-card-dma-design.md section 4.4): an NES (BlipToaster on Mesen)
// whose emulated SD card is picked through System > SD Card (the file dialog answered by a stub), its card listed in
// the Files cell beside the tile, and every action run against the card, checked on disk. The cell has the keyboard
// while it is focused, and the pick's rebuild keeps it beside the same system.
import { test, expect, ui, navTo, Key } from "ui-harness";
import { createRealBackend } from "../src/realBackend";

test("Files lists the NES's SD card beside it, adds, copies out, makes a folder and deletes", () => {
  const be = createRealBackend();
  const card = be.configDir() + "/files-ui-card";
  const src = be.configDir() + "/files-ui-src.bin";
  const out = be.configDir() + "/files-ui-out.bin";
  for (const p of [card + "/nesvj/a.raw", card + "/nesvj/b.raw", card + "/clips", src, out]) be.deleteFile(p);
  expect(be.writeFile(card + "/nesvj/a.raw", new Uint8Array([1, 2, 3]))).toBeTruthy();
  expect(be.writeFile(src, new Uint8Array([9, 8, 7, 6]))).toBeTruthy();

  const g = globalThis as {
    __rp_openFileBrowser?: (t: string, p: string, s: boolean, d: string, sd: string, dir: boolean) => void;
    __rp_onFileBrowserResult?: (path: string | null) => void;
  };
  let answer = card;
  g.__rp_openFileBrowser = () => g.__rp_onFileBrowserResult?.(answer);

  expect(ui.boot()).toBeTruthy();
  ui.pump(30);
  ui.fileDrop(ui.romDir() + "/bliptoaster.nes", 0, 0);
  ui.pump(30);
  expect(ui.findByTestId("tile-0") != null).toBeTruthy();
  const openSystem = (): void => {
    ui.tapKey(Key.Esc);
    ui.pump(10);
    expect(navTo("System")).toBeTruthy();
    ui.tapKey(Key.Enter);
    ui.pump(10);
  };

  // Pick the card: the system rebuilds under a new id.
  openSystem();
  expect(navTo("SD Card: Scratch")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(30);

  // Files opens beside the tile and takes the keyboard.
  expect(navTo("Files...")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(30);
  const tile = ui.findByTestId("tile-0")!;
  const side = ui.findByTestId("side-files-0")!;
  expect(side != null).toBeTruthy();
  expect(side.x).toBe(tile.x + tile.width);
  expect(ui.findByTextContaining("Files: SD Card: /") != null).toBeTruthy();

  // Into nesvj/, then Add File: the stub answers the source file, which lands beside a.raw.
  expect(navTo("nesvj/")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(20);
  expect(ui.findByTextContaining("a.raw") != null).toBeTruthy();
  answer = src;
  expect(navTo("Add File...")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(30);
  expect(Array.from(be.readFile(card + "/nesvj/files-ui-src.bin") ?? [])).toEqual([9, 8, 7, 6]);

  // Copy a.raw out: the stub answers the destination.
  answer = out;
  expect(navTo("a.raw")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(10);
  expect(navTo("Copy to Computer...")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(30);
  expect(Array.from(be.readFile(out) ?? [])).toEqual([1, 2, 3]);

  // Delete a.raw, confirmed ("Delete File": the folder's own "Delete This Folder" is above it).
  expect(navTo("Delete File")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(5);
  ui.tapKey(Key.Enter);
  ui.pump(30);
  expect(be.fileExists(card + "/nesvj/a.raw")).toBe(false);

  // New Folder, typed through its prompt, then deleted from inside it.
  expect(navTo("New Folder...")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(5);
  for (const ch of "made") ui.tapKey(ch.charCodeAt(0));
  ui.tapKey(Key.Enter);
  ui.pump(30);
  expect(be.listDir(card + "/nesvj").includes("made/")).toBe(true);
  expect(navTo("made/")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(20);
  expect(navTo("Delete This Folder")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(5);
  ui.tapKey(Key.Enter);
  ui.pump(30);
  expect(be.listDir(card + "/nesvj").includes("made/")).toBe(false);
  expect(ui.findByTextContaining("Files: SD Card: /nesvj") != null).toBeTruthy(); // back in its parent

  // A file a host tool writes appears on its own (the emulated card is re-listed while shown).
  expect(be.writeFile(card + "/nesvj/dropped.raw", new Uint8Array([5]))).toBeTruthy();
  ui.pump(90);
  expect(ui.findByTextContaining("dropped.raw") != null).toBeTruthy();

  // Esc hands the keyboard back to play; the cell stays.
  ui.tapKey(Key.Esc);
  ui.pump(10);
  expect(ui.findByTestId("side-files-0") != null).toBeTruthy();

  // Another card: the pick rebuilds the system, and the cell stays beside it, listing the new card.
  const card2 = be.configDir() + "/files-ui-card2";
  be.deleteFile(card2 + "/other.raw");
  expect(be.writeFile(card2 + "/other.raw", new Uint8Array([4]))).toBeTruthy();
  answer = card2;
  openSystem();
  expect(navTo("SD Card: ")).toBeTruthy();
  ui.tapKey(Key.Enter);
  ui.pump(30);
  ui.tapKey(Key.Esc);
  ui.pump(30);
  const side2 = ui.findByTestId("side-files-0")!;
  expect(side2 != null).toBeTruthy();
  expect(side2.x).toBe(ui.findByTestId("tile-0")!.x + ui.findByTestId("tile-0")!.width);
  expect(ui.findByTextContaining("other.raw") != null).toBeTruthy();

  for (const p of [card + "/nesvj/files-ui-src.bin", card + "/nesvj/dropped.raw", card2 + "/other.raw", src, out]) {
    be.deleteFile(p);
  }
});
```

  The stale-focus prune (a project dropped while the cell has the keyboard) is held by `files-state.test.ts` and the
  App effect Task 11 adds; a drop is not driven here.
  `navTo`, `findByTextContaining`, `fileExists` and the stub's shape are the harness's and the backend's (read
  `test-ui/uiHarness.ts` and `src/backend.ts`); where a step needs a different key (a submenu opens on Right, not
  Enter; the escape out of a submenu is Left), use the harness's and say so in the report. Keep every on-disk
  assertion.
- [ ] **Stage BlipToaster for the UI runner** (the blocker the plan review found): `run-ui-tests.mjs`'s `runOne`
  (:291-311) stages `mGB.gb`, `tone.rpfix` and the trackfix ROMs into `romsDir` but no NES since Mesen became a pack;
  add, beside the mGB copy, `copyFileSync(join(REPO, "resources/roms/bliptoaster.nes"), join(romsDir,
  "bliptoaster.nes"));` with a comment naming Files' test as its reader (the file is tracked; Mesen is already on every
  desktop-mode pack path, :43-44, 258).
- [ ] **Run it**: `pnpm test:ui files` PASS, then the whole `pnpm test:ui` PASS.
- [ ] **Commit**: `test-ui: Files on an NES's emulated SD card, every action checked on disk`.

### Task 13: the specs (RetroPlug, Sonnet)

**Files:** `spec/02-native-host.md`, `spec/03-ts-layer.md`, `spec/04-roles-protocol-nodes.md`,
`spec/06-build-test.md`, `spec/07-remaining-work.md`, `spec/09-cli-debugging.md`.

- [ ] **spec/02**: the API level's parenthetical (:1397-1398) gains `level 6 adds SystemBase's coreCountersInto,
  storageRootInto and storageLabel and the storage capability, so a level-5 pack's core is refused`; "Device nodes,
  their links and capability jobs" (:455 on) names `rp.system.storage/1`: its six ops, the path rule
  (`rp_storage_path_ok`), the 256 MiB bound, that the engine serves an emulated system's from its core's folder
  (`HostFolderStorage`) and a device's through its node (the n8 pack's, at the cart's menu); the `submitJob` row
  (:168) names a storage job's at-once completion for an emulated card; the debug facet's list names
  `getCoreCounters`.
- [ ] **spec/03**: after the tile views (:518-523), the side views (`placement: "side"`, `openFor`, the grid's cells
  counting them, `SideViews.tsx`, one `StableSlot` per cell position), and Files (the shell's own side view: its
  System row, its focus rule and `Menu`'s `inputActive`, the tree over `buildBrowseTree`, its polling rule); the
  in-app file picker's paragraph names `buildBrowseTree`.
- [ ] **spec/04**: the `CMD_F_FRD_MEM` paragraph (:173-179) says the CHR-RAM and PRG windows are backed (PI offset N is
  PRG offset N; SRAM and CHR-ROM refused); a new paragraph after it, the bus held during a transfer (the reference
  commit `01af81f96`'s spec/04 paragraph, with `getCoreCounters`' `n8.dmcFetchesDuringDma` / `n8.cartReadsDuringDma`
  in place of the transport fields); the `mesen` role's `sdRoot` names the System submenu's `SD Card: <folder>` and
  `Use Scratch SD Card` rows and the NES's storage over it, and says the scratch card is the core's own: each build
  takes a fresh one, so a rebuild (a reset included) empties it, and a card worth keeping is a picked folder.
- [ ] **spec/06**: wherever the native and TS tiers list their files or tags, the new tests
  (`HostFolderStorage.test.cpp` `[storage]`, `test/capability/storage.test.ts`,
  `test/ui/{grid-cells,browse-tree,files-tree,files-state}.test.ts`, `test-native/core-counters.test.ts`,
  `test-ui/files.test.ts`, the n8 pack's `[storage]` cases), and that the UI runner stages BlipToaster.
- [ ] **spec/09**: the transport row (:311) points to `getCoreCounters(id)` for the bus counters; the core-bytes row
  (:310) says the DMA reads into CHR-RAM or PRG; a new **Built** row, `getCoreCounters(id): Record<string, number>`,
  a core's own counters by name (`SystemBase::coreCountersInto`), with Mesen's two.
- [ ] **spec/07**: a checklist line and a detail entry, "Files: streamed copies, rename and move": a copy past 256 MiB
  (a full-length clip) needs a streamed transfer through the storage capability; Files has no rename or move; the real
  card's menu-only rule waits on the gate's running-game measurement (Task 14 records what it found, here and in the
  design's section 4.2).
- [ ] **Check**: `pnpm check:docs` PASS; every edited line wraps at 120 columns.
- [ ] **Commit**: `docs: the storage capability, side views, Files, the PRG DMA and a core's counters in the specs`.

### Task 14: the gate (controller)

- [ ] **Every suite again**, as Task 0's baseline (`.superpowers/n8sd/baseline.sh gate`, then the goldens under
  `RP_FAIL_ON_SKIP=1` and `retroplug-packs-heap-test`), each exit 0, and each count at least the baseline's plus this
  plan's new cases; the kit and render goldens' counts unchanged with nothing skipped; `pnpm check:boundaries` and
  `pnpm check:docs` exit 0.
- [ ] **Mesen's own CI on this tree's SDK**, as `mesen-downstream` runs it:

```bash
cd /workspaces/cuttlefish
cmake --build build --target retroplug-sdk -j"$(nproc)"
sdk=/workspaces/cuttlefish/build/sdk/retroplug-sdk-linux-x64.tar.gz
(cd packages/mesen && RETROPLUG_SDK_ARCHIVE="$sdk" tools/fetch-sdk.sh "$PWD/../../.superpowers/n8sd/sdk" &&
	RP_PARITY_REQUIRE_TARGET=1 tools/ci.sh "$PWD/../../.superpowers/n8sd/sdk" "$PWD/../../.superpowers/n8sd/mesen-ci")
```

  exit 0, and `git -C packages/mesen status --short` empty after.
- [ ] **smsggdj's and risa's CI on this tree's SDK and Mesen**, without touching their tracked files (the SDK and
  build folders under `.superpowers/n8sd/`, passed by path; `RETROPLUG_MESEN_PACK` names the gate's Mesen build):
  smsggdj's `tools/ci.sh` and risa's public run, then risa's full run (`RISA_RESOURCES=/workspaces/resources`, the
  three `REQUIRE_TARGET` variables, on this `linux-x64-gnu13` box), each exit 0 with the counts their own CI reports;
  `git status --short` empty in both repos after.
- [ ] **The hardware check** (the `nes-hardware-lab` skill; BlipToaster, never `n8-midi.nes`; a known-good control
  first): the physical card's storage, through the app's own job path: a session script under `.superpowers/n8sd/`
  run by `build/bin/retroplug-cli run` that places an NES driving the real cart and calls the cart node's storage
  jobs through the session's backend (the CLI starts the product's providers, `packages/native/cli/main.cpp`, so it
  carries the N8 link; the design's section 6 makes this job path the gate, and the Files view's device rows are its
  unit tests'). The design's section 6 list:
  - at the menu: list the root; write a 64 KB file to `rp-gate/test.bin`, timed; read it back byte for byte, timed;
    `mkdir rp-gate/dir`; delete both and `rp-gate`; the rates recorded;
  - with BlipToaster running: every op but `info` refused with `kStorageAtGame`'s text; a video frame shows the game
    still running;
  - once, outside the app: `build/bin/retroplug-cli n8-load --ls /` with the game running, then a frame: whether it
    answers and the game survives. The finding goes into the design's section 4.2 and spec/07's Files entry (a docs
    commit); a listing that is safe there loses its refusal in a follow-up commit with a `[cart-jobs]` case, reviewed
    as a task.
- [ ] **The final review** (Opus, independent): the whole diff since `<P>` (RetroPlug) and since `52c52ae` (Mesen),
  against the design and this plan; findings fixed as tasks.

### Task 15: the public steps (controller, with the user's go)

Ask the user once, naming each step below, before the first. Each step's own CI must be green before the next.

- [ ] **Push** Mesen's `api-6` branch (`git -C packages/mesen push -u origin api-6`) and RetroPlug's
  `feature/modularize`; dispatch `build.yml`; every job green, `mesen-downstream`, `smsggdj-downstream` and
  `risa-downstream` included (the carts' pins are unchanged: their packs are stamped at level 6 by the run's SDK).
  Two runs are expected red, and say why in the notes: `pack-index-live`, until the three releases below are listed
  (its comment says so), and RetroPlug-mesen's own CI on `api-6`, which builds against the level-5 SDK its `sdk.json`
  pins until the Mesen step below moves it (packages/mesen/AGENTS.md; the green that counts for the branch is
  RetroPlug's `mesen-downstream`, which builds it on the run's SDK).
- [ ] **Mesen 0.3.0**: in `$M`, `sdk.json`'s commit becomes the green RetroPlug commit; merge `api-6` into `main`;
  `version` `0.3.0` in `pack.json` and `package.json`; commit `Mesen 0.3.0`; push `main`; its CI green; tag `v0.3.0` on
  `main`, push the tag; the release has four archives. RetroPlug's `packages/mesen` pointer moves to that commit (a
  RetroPlug commit, `mesen: 0.3.0, the release at API level 6`).
- [ ] **The index**: a PR to `tommitytom/retroplug-packs` adding Mesen 0.3.0 (`apiLevel` 6, the four archives, `node
  tools/fields.mjs` for the rest), merged on its green check.
- [ ] **smsggdj 0.1.1 and risa 0.1.1**, each: `sdk.json` to the green RetroPlug commit, `mesen.json` to 0.3.0 and its
  four SHA-256s, `version` 0.1.1 in `pack.json` and `package.json`; risa's full run by hand first (its README); CI
  green; tag; release; an index PR each, merged on green.
- [ ] **RetroPlug**: `.github/downstream/{smsggdj,risa}.json` to the release commits; `pack-index-live.yml`'s
  `MESEN_TAG`, `SMSGGDJ_TAG` and `RISA_TAG` to `v0.3.0`, `v0.1.1`, `v0.1.1`; one commit, pushed; `build.yml` and
  `pack-index-live` green.
- [ ] **Record** each run and release in `.superpowers/n8sd/controller-notes.md`, and the milestone in the memory's
  nesvj entry.

## Gate

- Every suite exit 0 at no fewer cases than the baseline; the NES parity, kit and render goldens unchanged.
- Mesen's, smsggdj's and risa's own CI pass on this tree's SDK, risa's full run included.
- The hardware check done and recorded in the design.
- After the public steps: `build.yml` and `pack-index-live` green at the final RetroPlug commit; Mesen 0.3.0, smsggdj
  0.1.1 and risa 0.1.1 released and listed at API level 6.

## Decisions for the controller to check

- **Task 1's runner**: whether `bootSession()` in `test-native` boots the fixture console (the consolefix pack on the
  runner's pack path); if not, the test builds its store as `app-construct-edit.test.ts` does.
- **Task 3's mock**: the names `MockBackend` really has for placing a system and a cart node; the test keeps its
  assertions and adopts the mock's names.
- **Task 6's teardown**: that `onDeactivate` resets the role before the emulator (MesenNesSystem.cpp:293-300) on the
  tree as the implementer finds it; if not, the role's destructor must not reach a freed memory manager.
- **Task 9's slot keys**: that one `StableSlot` per cell position keeps the LVGL child order when a side cell opens
  between two tiles (the UI suite and Task 12 exercise it; a re-keyed tile must not remount its emulator session).
- **Task 11's focus**: that no key reaches both the Files cell and the game or the app's actions in one press (Task
  12's Esc step and a key press while focused show it), and that a stale focus is pruned (`files-state.test.ts`).
- **Task 6's bench**: the hook's before/after; more than 1% slower moves the install to the transfer's window.
